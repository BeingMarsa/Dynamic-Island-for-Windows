use std::path::Path;
use windows::core::w;
use windows::Win32::Foundation::{
    CloseHandle, GetLastError, BOOL, ERROR_ALREADY_EXISTS, HANDLE, HWND, LPARAM, RECT,
};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
use windows::Win32::System::Threading::{
    CreateMutexW, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Shell::{
    SHQueryUserNotificationState, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN,
};
use windows::Win32::UI::WindowsAndMessaging::{
    AllowSetForegroundWindow, EnumWindows, FindWindowW, GetForegroundWindow, GetWindowLongW,
    GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed,
    SetForegroundWindow, SetWindowLongW, SetWindowPos, ShowWindow, ASFW_ANY, GWL_EXSTYLE,
    GWL_STYLE, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_RESTORE, SW_SHOW,
    WS_CAPTION, WS_EX_TOOLWINDOW, WS_THICKFRAME,
};

pub struct SingleInstanceGuard(HANDLE);

impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

pub fn acquire_single_instance() -> Option<SingleInstanceGuard> {
    unsafe {
        let Ok(handle) = CreateMutexW(None, false, w!("Local\\DynamicIslandPC_SingleInstance_v1"))
        else {
            return None;
        };
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let _ = CloseHandle(handle);
            if let Ok(hwnd) = FindWindowW(None, w!("Dynamic Island")) {
                if !hwnd.0.is_null() {
                    let _ = ShowWindow(hwnd, SW_SHOW);
                    let _ = SetWindowPos(
                        hwnd,
                        HWND_TOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                }
            }
            return None;
        }
        Some(SingleInstanceGuard(handle))
    }
}

#[derive(Debug, Clone)]
pub struct VisibilityCheck {
    pub should_hide: bool,
    pub in_other_app: bool,
}

pub fn make_tool_window(hwnd_raw: isize) {
    let hwnd = HWND(hwnd_raw as *mut _);
    unsafe {
        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE);
        SetWindowLongW(hwnd, GWL_EXSTYLE, ex_style | (WS_EX_TOOLWINDOW.0 as i32));
        let _ = SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        );
    }
}

pub fn ensure_topmost(hwnd_raw: isize) {
    let hwnd = HWND(hwnd_raw as *mut _);
    unsafe {
        let _ = SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        );
    }
}

fn get_process_exe_name(hwnd: HWND) -> Option<String> {
    unsafe {
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return None;
        }
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(buf.as_mut_ptr()),
            &mut len,
        );
        let _ = windows::Win32::Foundation::CloseHandle(handle);
        if ok.is_ok() && len > 0 {
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            return Path::new(&full)
                .file_name()
                .map(|n| n.to_string_lossy().to_lowercase());
        }
        None
    }
}

fn get_window_title(hwnd: HWND) -> String {
    unsafe {
        let mut buf = [0u16; 256];
        let len = GetWindowTextW(hwnd, &mut buf);
        if len > 0 {
            String::from_utf16_lossy(&buf[..len as usize])
        } else {
            String::new()
        }
    }
}

fn is_browser_exe(exe_name: &str) -> bool {
    matches!(
        exe_name,
        "chrome.exe" | "msedge.exe" | "brave.exe" | "firefox.exe" | "opera.exe" | "vivaldi.exe"
    )
}

pub fn check_auto_hide(
    own_hwnd_raw: isize,
    excluded_apps: &[String],
    hide_in_fullscreen: bool,
    browser_fullscreen: bool,
) -> VisibilityCheck {
    unsafe {
        let fg = GetForegroundWindow();
        if fg.0.is_null() {
            return VisibilityCheck {
                should_hide: false,
                in_other_app: true,
            };
        }

        let own_hwnd = HWND(own_hwnd_raw as *mut _);
        if fg == own_hwnd {
            return VisibilityCheck {
                should_hide: false,
                in_other_app: false,
            };
        }

        let exe_name = get_process_exe_name(fg).unwrap_or_default();
        let in_other_app = exe_name != "explorer.exe"
            && exe_name != "shellexperiencehost.exe"
            && !exe_name.is_empty();

        // Check excluded apps (e.g., vlc.exe) whenever they are the active/focused window
        if !exe_name.is_empty()
            && excluded_apps
                .iter()
                .any(|app| app.trim().eq_ignore_ascii_case(&exe_name))
        {
            return VisibilityCheck {
                should_hide: true,
                in_other_app,
            };
        }

        if hide_in_fullscreen {
            if let Ok(state) = SHQueryUserNotificationState() {
                if state == QUNS_RUNNING_D3D_FULL_SCREEN || state == QUNS_PRESENTATION_MODE {
                    return VisibilityCheck {
                        should_hide: true,
                        in_other_app,
                    };
                }
            }

            if browser_fullscreen && is_browser_exe(&exe_name) {
                return VisibilityCheck {
                    should_hide: true,
                    in_other_app,
                };
            }

            // Detect true borderless fullscreen (video players, F11 browsers, games),
            // without falsely hiding on normal maximized windows when Windows taskbar is auto-hidden.
            if exe_name != "explorer.exe"
                && exe_name != "shellexperiencehost.exe"
                && exe_name != "lockapp.exe"
                && exe_name != "logonui.exe"
            {
                let mut win_rect = RECT::default();
                if GetWindowRect(fg, &mut win_rect).is_ok() {
                    let monitor = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
                    let mut mon_info = MONITORINFO {
                        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                        ..Default::default()
                    };
                    if GetMonitorInfoW(monitor, &mut mon_info).as_bool() {
                        let m = mon_info.rcMonitor;
                        let covers_monitor = !IsIconic(fg).as_bool()
                            && win_rect.left <= m.left + 2
                            && win_rect.top <= m.top + 2
                            && win_rect.right >= m.right - 2
                            && win_rect.bottom >= m.bottom - 2;

                        if covers_monitor {
                            let style = GetWindowLongW(fg, GWL_STYLE) as u32;
                            let is_zoomed = IsZoomed(fg).as_bool();
                            let has_chrome_frame = (style & WS_CAPTION.0) == WS_CAPTION.0
                                && (style & WS_THICKFRAME.0) != 0;
                            let is_normal_maximized = is_zoomed && has_chrome_frame;

                            if !is_normal_maximized {
                                return VisibilityCheck {
                                    should_hide: true,
                                    in_other_app,
                                };
                            }
                        }
                    }
                }
            }
        }

        VisibilityCheck {
            should_hide: false,
            in_other_app,
        }
    }
}

struct FocusSearch {
    app_hint: String,
    title_hint: String,
    best_score: i32,
    matched_hwnd: Option<HWND>,
}

unsafe extern "system" fn enum_windows_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
    if !IsWindowVisible(hwnd).as_bool() {
        return BOOL(1);
    }
    let state = &mut *(lparam.0 as *mut FocusSearch);
    let exe = get_process_exe_name(hwnd).unwrap_or_default();
    let title = get_window_title(hwnd);
    if title.is_empty() {
        return BOOL(1);
    }

    let exe_stem = exe.trim_end_matches(".exe");
    let app_lower = state.app_hint.to_lowercase();
    let title_lower = title.to_lowercase();

    let app_matches = !app_lower.is_empty()
        && !exe_stem.is_empty()
        && (app_lower.contains(exe_stem)
            || exe_stem.contains(&app_lower)
            || (app_lower.contains("chrome") && exe == "chrome.exe")
            || (app_lower.contains("edge") && exe == "msedge.exe")
            || (app_lower.contains("brave") && exe == "brave.exe")
            || (app_lower.contains("firefox") && exe == "firefox.exe")
            || (app_lower.contains("spotify") && exe == "spotify.exe")
            || (app_lower.contains("discord") && exe == "discord.exe")
            || (app_lower.contains("whatsapp") && exe.contains("whatsapp")));

    let title_matches = !state.title_hint.is_empty() && title_lower.contains(&state.title_hint);

    let mut score = 0;
    if app_matches {
        score += 10;
    }
    if title_matches {
        score += 50;
    }

    if score > state.best_score {
        state.best_score = score;
        state.matched_hwnd = Some(hwnd);
    }

    BOOL(1)
}

pub fn allow_foreground_switch() {
    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }
}

pub fn focus_app_window(app_hint: &str, title_hint: Option<&str>) -> bool {
    let mut search = FocusSearch {
        app_hint: app_hint.to_lowercase(),
        title_hint: title_hint.unwrap_or("").to_lowercase(),
        best_score: 0,
        matched_hwnd: None,
    };

    unsafe {
        let _ = EnumWindows(
            Some(enum_windows_cb),
            LPARAM(&mut search as *mut FocusSearch as isize),
        );

        if let Some(hwnd) = search.matched_hwnd {
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            let _ = SetForegroundWindow(hwnd);
            return true;
        }
    }
    false
}
