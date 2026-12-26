mod browser_bridge;
mod clipboard;
mod downloads_fallback;
mod media;
mod notifications;
mod settings;
mod stats;
mod win_monitor;

use browser_bridge::{BrowserBridge, BrowserTab, DownloadItem};
use clipboard::{ClipboardItem, ClipboardStore};
use downloads_fallback::DownloadsFolderMonitor;
use media::MediaInfo;
use notifications::NotificationsSnapshot;
use serde::Serialize;
use settings::{load_settings, save_settings, AppSettings};
use stats::{StatsCollector, SystemStats};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow, WindowEvent,
};

const IDLE_W: i32 = 397;
const IDLE_H: i32 = 68;
const COMPACT_MEDIA_W: i32 = 363;
const COMPACT_MEDIA_H: i32 = 57;
const EXPANDED_W: i32 = 394;
const EXPANDED_H: i32 = 136;
const CLIPBOARD_W: i32 = 394;
const CLIPBOARD_H: i32 = 193;

struct AppState {
    settings: Mutex<AppSettings>,
    notif_store: Mutex<notifications::NotificationStore>,
    clipboard_store: Mutex<ClipboardStore>,
    downloads_monitor: Mutex<DownloadsFolderMonitor>,
    stats: Mutex<StatsCollector>,
    browser_bridge: BrowserBridge,
    manual_hidden: Mutex<bool>,
    is_expanded: Mutex<bool>,
    is_programmatic_move: AtomicBool,
    compact_pos: Mutex<Option<(i32, i32)>>,
    current_size: Mutex<(i32, i32)>,
    latest_sessions: Mutex<Vec<MediaInfo>>,
    latest_fallback_downloads: Mutex<Vec<DownloadItem>>,
    latest_stats: Mutex<Option<SystemStats>>,
    in_other_app: Mutex<bool>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct IslandPayload {
    media_sessions: Vec<MediaInfo>,
    notifications: NotificationsSnapshot,
    clipboard_items: Vec<ClipboardItem>,
    downloads: Vec<DownloadItem>,
    total_download_mbps: f64,
    stats: Option<SystemStats>,
    browser_connected: bool,
    browser_downloads_enabled: bool,
    browser_tabs: Vec<BrowserTab>,
    in_other_app: bool,
}

fn emit_state_snapshot(app: &AppHandle) {
    let state = app.state::<AppState>();
    let bridge_downloads = state.browser_bridge.get_downloads();
    let has_bridge_active = bridge_downloads.iter().any(|d| d.state == "in_progress");
    let fb = state.latest_fallback_downloads.lock().unwrap().clone();
    let (downloads, total_download_mbps) =
        if has_bridge_active || (!bridge_downloads.is_empty() && fb.is_empty()) {
            (bridge_downloads, state.browser_bridge.total_download_mbps())
        } else {
            let total = fb
                .iter()
                .filter(|d| d.state == "in_progress")
                .map(|d| d.speed_mbps.max(0.0))
                .sum();
            (fb, total)
        };

    let payload = IslandPayload {
        media_sessions: state.latest_sessions.lock().unwrap().clone(),
        notifications: state.notif_store.lock().unwrap().snapshot(),
        clipboard_items: state.clipboard_store.lock().unwrap().items(),
        downloads,
        total_download_mbps,
        stats: state.latest_stats.lock().unwrap().clone(),
        browser_connected: state.browser_bridge.is_connected(),
        browser_downloads_enabled: state.browser_bridge.has_downloads_permission(),
        browser_tabs: state.browser_bridge.get_tabs(),
        in_other_app: *state.in_other_app.lock().unwrap(),
    };
    let _ = app.emit("island://state", payload);
}

#[tauri::command]
fn get_settings(state: State<AppState>) -> AppSettings {
    state.settings.lock().unwrap().clone()
}

#[tauri::command]
fn update_settings(state: State<AppState>, new_settings: AppSettings) -> Result<(), String> {
    save_settings(&new_settings)?;
    *state.settings.lock().unwrap() = new_settings;
    Ok(())
}

#[tauri::command]
async fn media_action(action: String, source_app_id: Option<String>) -> bool {
    tokio::task::spawn_blocking(move || media::control_media(&action, source_app_id.as_deref()))
        .await
        .unwrap_or(false)
}

#[tauri::command]
async fn seek_media(
    app: AppHandle,
    position_sec: f64,
    source_app_id: Option<String>,
) -> bool {
    let ok = tokio::task::spawn_blocking(move || {
        media::seek_media(position_sec, source_app_id.as_deref())
    })
    .await
    .unwrap_or(false);
    if ok {
        let sessions = tokio::task::spawn_blocking(media::get_all_media_sessions)
            .await
            .unwrap_or_default();
        *app.state::<AppState>().latest_sessions.lock().unwrap() = sessions;
        emit_state_snapshot(&app);
    }
    ok
}

#[tauri::command]
async fn set_media_volume(
    app: AppHandle,
    volume: f32,
    source_app_id: Option<String>,
) -> bool {
    let ok = tokio::task::spawn_blocking(move || {
        media::set_media_volume(volume, source_app_id.as_deref())
    })
    .await
    .unwrap_or(false);
    if ok {
        let sessions = tokio::task::spawn_blocking(media::get_all_media_sessions)
            .await
            .unwrap_or_default();
        *app.state::<AppState>().latest_sessions.lock().unwrap() = sessions;
        emit_state_snapshot(&app);
    }
    ok
}

#[tauri::command]
async fn focus_source(
    app: AppHandle,
    app_id: String,
    app_name: String,
    title_hint: String,
    body_hint: String,
    is_browser: bool,
) -> bool {
    win_monitor::allow_foreground_switch();

    let (browser_handled, matched_tab_title) = {
        let state = app.state::<AppState>();
        let mut handled = false;
        let mut tab_title: Option<String> = None;
        if is_browser || state.browser_bridge.is_connected() {
            let tabs = state.browser_bridge.get_tabs();
            let needle = title_hint.to_lowercase();
            let body_needle = body_hint.to_lowercase();
            tab_title = tabs
                .iter()
                .find(|t| {
                    let tt = t.title.to_lowercase();
                    (!needle.is_empty() && (tt.contains(&needle) || needle.contains(&tt)))
                        || (!body_needle.is_empty() && tt.contains(&body_needle))
                })
                .map(|t| t.title.clone());

            if state.browser_bridge.focus_matching_tab(&title_hint, &body_hint) {
                handled = true;
            }
        }
        (handled, tab_title)
    };

    if browser_handled {
        tokio::time::sleep(Duration::from_millis(65)).await;
    }

    let hint = if !app_name.is_empty() {
        app_name
    } else {
        app_id
    };
    let focus_title = matched_tab_title.unwrap_or(title_hint);
    let win_focused =
        tokio::task::spawn_blocking(move || win_monitor::focus_app_window(&hint, Some(&focus_title)))
            .await
            .unwrap_or(false);
    browser_handled || win_focused
}

#[tauri::command]
fn open_downloads(state: State<AppState>) -> bool {
    let bridge_ok = state.browser_bridge.open_downloads();
    let win_ok = win_monitor::focus_app_window("chrome", None)
        || win_monitor::focus_app_window("edge", None);
    bridge_ok || win_ok
}

#[tauri::command]
fn dismiss_notification(app: AppHandle, state: State<AppState>, id: u32) {
    state.notif_store.lock().unwrap().dismiss(id);
    emit_state_snapshot(&app);
}

#[tauri::command]
fn clear_notifications(app: AppHandle, state: State<AppState>) {
    state.notif_store.lock().unwrap().clear_all();
    emit_state_snapshot(&app);
}

#[tauri::command]
fn copy_clipboard_item(app: AppHandle, state: State<AppState>, id: u64) -> bool {
    let ok = state.clipboard_store.lock().unwrap().copy_item(id);
    if ok {
        emit_state_snapshot(&app);
    }
    ok
}

#[tauri::command]
fn delete_clipboard_item(app: AppHandle, state: State<AppState>, id: u64) {
    state.clipboard_store.lock().unwrap().delete_item(id);
    emit_state_snapshot(&app);
}

#[tauri::command]
fn clear_clipboard_history(app: AppHandle, state: State<AppState>) {
    state.clipboard_store.lock().unwrap().clear();
    emit_state_snapshot(&app);
}

#[tauri::command]
fn open_notification_settings() {
    let _ = std::process::Command::new("cmd")
        .args(["/C", "start", "ms-settings:privacy-notifications"])
        .spawn();
}

#[tauri::command]
fn open_external_url(url: String) -> bool {
    if !url.starts_with("https://") || url.chars().any(char::is_whitespace) {
        return false;
    }
    std::process::Command::new("explorer.exe")
        .arg(&url)
        .spawn()
        .is_ok()
}

fn compute_idle_anchor(
    scale: f64,
    outer_width: Option<u32>,
    state: &AppState,
    pos: PhysicalPosition<i32>,
) -> (i32, i32) {
    let idle_w_phys = (IDLE_W as f64 * scale).round() as i32;
    let cur_w_phys = outer_width
        .map(|w| w as i32)
        .unwrap_or_else(|| (state.current_size.lock().unwrap().0 as f64 * scale).round() as i32);
    let center_x = pos.x + cur_w_phys / 2;
    let base_x = center_x - idle_w_phys / 2;
    (base_x, pos.y)
}

#[tauri::command]
fn save_current_position(window: WebviewWindow, state: State<AppState>) {
    if let Ok(pos) = window.outer_position() {
        let scale = window.scale_factor().unwrap_or(1.0);
        let outer_w = window.outer_size().ok().map(|s| s.width);
        let (base_x, base_y) = compute_idle_anchor(scale, outer_w, &state, pos);
        *state.compact_pos.lock().unwrap() = Some((base_x, base_y));
        let mut s = state.settings.lock().unwrap();
        s.pos_x = Some(base_x);
        s.pos_y = Some(base_y);
        let _ = save_settings(&s);
    }
}

#[tauri::command]
fn reset_position(window: WebviewWindow, state: State<AppState>) {
    if let Ok(Some(monitor)) = window.primary_monitor() {
        let m_pos = monitor.position();
        let size = monitor.size();
        let scale = window.scale_factor().unwrap_or(1.0);
        let idle_w_phys = (IDLE_W as f64 * scale).round() as i32;
        let base_x = m_pos.x + ((size.width as i32) - idle_w_phys) / 2;
        let base_y = m_pos.y + (10.0 * scale).round() as i32;

        let cur_w_phys = window
            .outer_size()
            .map(|s| s.width as i32)
            .unwrap_or(idle_w_phys);
        let cur_x = base_x + (idle_w_phys - cur_w_phys) / 2;

        state.is_programmatic_move.store(true, Ordering::SeqCst);
        *state.compact_pos.lock().unwrap() = Some((base_x, base_y));
        let _ = window.set_position(PhysicalPosition::new(cur_x, base_y));
        state.is_programmatic_move.store(false, Ordering::SeqCst);

        let mut s = state.settings.lock().unwrap();
        s.pos_x = Some(base_x);
        s.pos_y = Some(base_y);
        let _ = save_settings(&s);
    }
}

fn resize_island_inner(window: &WebviewWindow, state: &AppState, width: f64, height: f64) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let logical_w = width.max(100.0).round() as i32;
    let logical_h = height.max(30.0).round() as i32;
    let target_w = (logical_w as f64 * scale).round() as i32;
    let target_h = (logical_h as f64 * scale).round() as i32;

    if let Ok(cur_size) = window.outer_size() {
        if cur_size.width as i32 == target_w && cur_size.height as i32 == target_h {
            *state.current_size.lock().unwrap() = (logical_w, logical_h);
            return;
        }
    }

    let (base_x, base_y) = state.compact_pos.lock().unwrap().unwrap_or((500, 10));
    let idle_w_phys = (IDLE_W as f64 * scale).round() as i32;
    let center_x = base_x + idle_w_phys / 2;

    let mut new_x = center_x - target_w / 2;
    let mut new_y = base_y;

    if let Ok(Some(monitor)) = window.current_monitor() {
        let m_pos = monitor.position();
        let m_size = monitor.size();
        let min_x = m_pos.x + 8;
        let max_x = m_pos.x + m_size.width as i32 - target_w - 8;
        let min_y = m_pos.y + 4;
        let max_y = m_pos.y + m_size.height as i32 - target_h - 8;
        new_x = new_x.clamp(min_x, max_x.max(min_x));
        new_y = new_y.clamp(min_y, max_y.max(min_y));
    }

    state.is_programmatic_move.store(true, Ordering::SeqCst);
    *state.current_size.lock().unwrap() = (logical_w, logical_h);
    let _ = window.set_size(PhysicalSize::new(target_w, target_h));
    let _ = window.set_position(PhysicalPosition::new(new_x, new_y));
    state.is_programmatic_move.store(false, Ordering::SeqCst);
}

#[tauri::command]
fn resize_island(window: WebviewWindow, state: State<AppState>, width: f64, height: f64) {
    *state.is_expanded.lock().unwrap() = height.round() as i32 > IDLE_H;
    resize_island_inner(&window, &state, width, height);
}

#[tauri::command]
fn set_island_expanded(
    window: WebviewWindow,
    state: State<AppState>,
    expanded: bool,
    width: f64,
    height: f64,
) {
    *state.is_expanded.lock().unwrap() = expanded;
    let target_w = if width > 0.0 {
        width
    } else if expanded {
        EXPANDED_W as f64
    } else {
        IDLE_W as f64
    };
    let target_h = if height > 0.0 {
        height
    } else if expanded {
        EXPANDED_H as f64
    } else {
        IDLE_H as f64
    };
    resize_island_inner(&window, &state, target_w, target_h);
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let toggle_i = MenuItem::with_id(app, "toggle", "Show / Hide Island", true, None::<&str>)?;
    let theme_i = MenuItem::with_id(
        app,
        "toggle-theme",
        "Switch Theme (Black Glass / Classic)",
        true,
        None::<&str>,
    )?;
    let reset_i = MenuItem::with_id(app, "reset", "Reset Position", true, None::<&str>)?;
    let settings_i = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
    let quit_i = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&toggle_i, &theme_i, &reset_i, &settings_i, &quit_i])?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("Dynamic Island PC")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle" => {
                let state = app.state::<AppState>();
                let mut hidden = state.manual_hidden.lock().unwrap();
                *hidden = !*hidden;
                if let Some(win) = app.get_webview_window("main") {
                    if *hidden {
                        let _ = win.hide();
                    } else {
                        let _ = win.show();
                    }
                }
            }
            "toggle-theme" => {
                let state = app.state::<AppState>();
                let updated = {
                    let mut s = state.settings.lock().unwrap();
                    s.ui_theme = if s.ui_theme == "classic" {
                        "black-glass".to_string()
                    } else {
                        "classic".to_string()
                    };
                    let _ = save_settings(&s);
                    s.clone()
                };
                let _ = app.emit("island://settings-updated", updated);
            }
            "reset" => {
                if let Some(win) = app.get_webview_window("main") {
                    let state = app.state::<AppState>();
                    reset_position(win, state);
                }
            }
            "settings" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = app.emit("island://open-settings", ());
                }
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let Some(_single_instance) = win_monitor::acquire_single_instance() else {
        return;
    };
    let _ = (COMPACT_MEDIA_W, COMPACT_MEDIA_H, CLIPBOARD_W, CLIPBOARD_H);
    let initial_settings = load_settings();
    let bridge = BrowserBridge::new();
    bridge.start_server();

    let initial_pos = match (initial_settings.pos_x, initial_settings.pos_y) {
        (Some(x), Some(y)) => Some((x, y)),
        _ => None,
    };

    tauri::Builder::default()
        .manage(AppState {
            settings: Mutex::new(initial_settings),
            notif_store: Mutex::new(notifications::NotificationStore::new()),
            clipboard_store: Mutex::new(ClipboardStore::new()),
            downloads_monitor: Mutex::new(DownloadsFolderMonitor::new()),
            stats: Mutex::new(StatsCollector::new()),
            browser_bridge: bridge,
            manual_hidden: Mutex::new(false),
            is_expanded: Mutex::new(false),
            is_programmatic_move: AtomicBool::new(false),
            compact_pos: Mutex::new(initial_pos),
            current_size: Mutex::new((IDLE_W, IDLE_H)),
            latest_sessions: Mutex::new(Vec::new()),
            latest_fallback_downloads: Mutex::new(Vec::new()),
            latest_stats: Mutex::new(None),
            in_other_app: Mutex::new(false),
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Moved(pos) = event {
                let app = window.app_handle();
                let state = app.state::<AppState>();
                if state.is_programmatic_move.load(Ordering::SeqCst) {
                    return;
                }
                let scale = window.scale_factor().unwrap_or(1.0);
                let outer_w = window.outer_size().ok().map(|s| s.width);
                let (base_x, base_y) = compute_idle_anchor(scale, outer_w, &state, *pos);
                *state.compact_pos.lock().unwrap() = Some((base_x, base_y));
                let mut s = state.settings.lock().unwrap();
                s.pos_x = Some(base_x);
                s.pos_y = Some(base_y);
                let _ = save_settings(&s);
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            update_settings,
            media_action,
            seek_media,
            set_media_volume,
            focus_source,
            open_downloads,
            dismiss_notification,
            clear_notifications,
            copy_clipboard_item,
            delete_clipboard_item,
            clear_clipboard_history,
            open_notification_settings,
            open_external_url,
            save_current_position,
            reset_position,
            set_island_expanded,
            resize_island,
        ])
        .setup(|app| {
            setup_tray(app.handle())?;

            if let Some(window) = app.get_webview_window("main") {
                if let Ok(hwnd) = window.hwnd() {
                    win_monitor::make_tool_window(hwnd.0 as isize);
                }

                let state = app.state::<AppState>();
                let saved_pos = *state.compact_pos.lock().unwrap();
                if let Some((x, y)) = saved_pos {
                    state.is_programmatic_move.store(true, Ordering::SeqCst);
                    let _ = window.set_position(PhysicalPosition::new(x, y));
                    state.is_programmatic_move.store(false, Ordering::SeqCst);
                } else {
                    reset_position(window.clone(), state);
                }
            }

            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut tick: u64 = 0;
                let mut auto_hidden = false;

                loop {
                    tokio::time::sleep(Duration::from_millis(300)).await;
                    tick += 1;

                    let state = app_handle.state::<AppState>();
                    let manual_hidden = *state.manual_hidden.lock().unwrap();
                    let cfg = state.settings.lock().unwrap().clone();

                    if let Some(win) = app_handle.get_webview_window("main") {
                        if let Ok(hwnd) = win.hwnd() {
                            let hwnd_raw = hwnd.0 as isize;
                            if manual_hidden {
                                let _ = win.hide();
                            } else {
                                let vis = win_monitor::check_auto_hide(
                                    hwnd_raw,
                                    &cfg.excluded_apps,
                                    cfg.hide_in_fullscreen,
                                    state.browser_bridge.has_fullscreen_window(),
                                );
                                *state.in_other_app.lock().unwrap() = vis.in_other_app;

                                if vis.should_hide {
                                    if !auto_hidden || win.is_visible().unwrap_or(false) {
                                        auto_hidden = true;
                                        let _ = win.hide();
                                    }
                                } else if auto_hidden {
                                    auto_hidden = false;
                                    let _ = win.show();
                                    win_monitor::ensure_topmost(hwnd_raw);
                                } else {
                                    win_monitor::ensure_topmost(hwnd_raw);
                                }
                            }
                        }
                    }

                    let clipboard_changed = if cfg.enable_clipboard_widget {
                        state.clipboard_store.lock().unwrap().poll()
                    } else {
                        false
                    };
                    let bridge_dirty = state.browser_bridge.take_dirty();
                    let mut should_emit = clipboard_changed || bridge_dirty;

                    // Poll media sessions immediately at tick 1, then every ~600ms
                    if tick == 1 || tick % 2 == 0 {
                        let sessions = tokio::task::spawn_blocking(media::get_all_media_sessions)
                            .await
                            .unwrap_or_default();
                        *state.latest_sessions.lock().unwrap() = sessions;
                        should_emit = true;
                    }

                    // Poll hardware stats, downloads fallback, and notifications immediately at tick 1, then every ~900ms
                    if tick == 1 || tick % 3 == 0 {
                        let stats_res = if cfg.enable_stats_widget {
                            let mut sc = state.stats.lock().unwrap();
                            Some(sc.collect())
                        } else {
                            None
                        };
                        *state.latest_stats.lock().unwrap() = stats_res;

                        let fb_downloads = {
                            let mut dm = state.downloads_monitor.lock().unwrap();
                            dm.scan_active()
                        };
                        *state.latest_fallback_downloads.lock().unwrap() = fb_downloads;

                        let app_notif = app_handle.clone();
                        let _ = tokio::time::timeout(
                            Duration::from_millis(800),
                            tokio::task::spawn_blocking(move || {
                                let st = app_notif.state::<AppState>();
                                let mut store = st.notif_store.lock().unwrap();
                                store.poll();
                            }),
                        )
                        .await;

                        should_emit = true;
                    }

                    if should_emit {
                        emit_state_snapshot(&app_handle);
                    }
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn poll_components_do_not_hang() {
        let mut sc = StatsCollector::new();
        std::thread::sleep(Duration::from_millis(200));
        let st = sc.collect();
        assert!(st.ram_total_gb > 0.0);

        let _ = media::get_all_media_sessions();

        let mut ns = notifications::NotificationStore::new();
        let snap = ns.poll();
        assert!(!snap.access_status.is_empty());
    }
}
