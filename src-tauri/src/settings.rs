use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use winreg::enums::*;
use winreg::RegKey;

fn default_idle_opacity() -> f32 {
    0.48
}

fn default_true() -> bool {
    true
}

fn default_planet_rotation_speed() -> f32 {
    1.0
}

fn default_ring_tilt_deg() -> i32 {
    -38
}

fn default_ui_theme() -> String {
    "black-glass".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub pos_x: Option<i32>,
    pub pos_y: Option<i32>,
    pub excluded_apps: Vec<String>,
    pub hide_in_fullscreen: bool,
    pub enable_timer_widget: bool,
    pub enable_stats_widget: bool,
    #[serde(default = "default_true")]
    pub enable_clipboard_widget: bool,
    pub launch_at_startup: bool,
    #[serde(default = "default_idle_opacity")]
    pub idle_opacity: f32,
    #[serde(default = "default_planet_rotation_speed")]
    pub planet_rotation_speed: f32,
    #[serde(default = "default_ring_tilt_deg")]
    pub ring_tilt_deg: i32,
    #[serde(default = "default_ui_theme")]
    pub ui_theme: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            pos_x: None,
            pos_y: None,
            excluded_apps: vec!["vlc.exe".to_string()],
            hide_in_fullscreen: true,
            enable_timer_widget: true,
            enable_stats_widget: true,
            enable_clipboard_widget: true,
            launch_at_startup: false,
            idle_opacity: default_idle_opacity(),
            planet_rotation_speed: default_planet_rotation_speed(),
            ring_tilt_deg: default_ring_tilt_deg(),
            ui_theme: default_ui_theme(),
        }
    }
}

fn settings_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    base.join("dynamic-island-pc").join("settings.json")
}

pub fn load_settings() -> AppSettings {
    let path = settings_path();
    if let Ok(content) = fs::read_to_string(&path) {
        if let Ok(parsed) = serde_json::from_str::<AppSettings>(&content) {
            return parsed;
        }
    }
    AppSettings::default()
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    let path = settings_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())?;
    apply_startup_registry(settings.launch_at_startup);
    Ok(())
}

pub fn apply_startup_registry(enabled: bool) {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let path = r"Software\Microsoft\Windows\CurrentVersion\Run";
    if let Ok((key, _)) = hkcu.create_subkey(path) {
        if enabled {
            if let Ok(exe) = std::env::current_exe() {
                let exe_str = format!("\"{}\"", exe.to_string_lossy());
                let _ = key.set_value("DynamicIslandPC", &exe_str);
            }
        } else {
            let _ = key.delete_value("DynamicIslandPC");
        }
    }
}
