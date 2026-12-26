use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};
use windows::core::RuntimeType;
use windows::Foundation::{AsyncStatus, IAsyncOperation, Size};
use windows::Storage::Streams::{DataReader, InputStreamOptions};
use windows::UI::Notifications::Management::{
    UserNotificationListener, UserNotificationListenerAccessStatus,
};
use windows::UI::Notifications::{KnownNotificationBindings, NotificationKinds};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};

fn await_op<T: RuntimeType>(op: IAsyncOperation<T>, timeout_ms: u64) -> Option<T> {
    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    loop {
        match op.Status() {
            Ok(AsyncStatus::Completed) => return op.GetResults().ok(),
            Ok(AsyncStatus::Error) | Ok(AsyncStatus::Canceled) => return None,
            Ok(AsyncStatus::Started) => {
                if Instant::now() >= deadline {
                    let _ = op.Cancel();
                    return None;
                }
                std::thread::sleep(Duration::from_millis(12));
            }
            Err(_) => return None,
            _ => return None,
        }
    }
}

struct ComGuard {
    should_uninit: bool,
}

impl ComGuard {
    fn init() -> Self {
        unsafe {
            let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
            Self {
                should_uninit: hr.is_ok(),
            }
        }
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.should_uninit {
            unsafe {
                CoUninitialize();
            }
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationItem {
    pub id: u32,
    pub app_name: String,
    pub app_id: String,
    pub title: String,
    pub body: String,
    pub timestamp_ms: i64,
    pub is_browser: bool,
    pub app_icon_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationsSnapshot {
    pub access_status: String,
    pub items: Vec<NotificationItem>,
}

pub struct NotificationStore {
    history: HashMap<u32, NotificationItem>,
    dismissed_ids: HashSet<u32>,
    icon_cache: HashMap<String, Option<String>>,
    last_access_status: String,
    requested_access_once: bool,
}

impl NotificationStore {
    pub fn new() -> Self {
        Self {
            history: HashMap::new(),
            dismissed_ids: HashSet::new(),
            icon_cache: HashMap::new(),
            last_access_status: "Unspecified".to_string(),
            requested_access_once: false,
        }
    }

    pub fn snapshot(&self) -> NotificationsSnapshot {
        NotificationsSnapshot {
            access_status: self.last_access_status.clone(),
            items: self.sorted_items(),
        }
    }

    pub fn poll(&mut self) -> NotificationsSnapshot {
        let _com = ComGuard::init();

        let listener = match UserNotificationListener::Current() {
            Ok(l) => l,
            Err(_) => {
                self.last_access_status = "Unavailable".to_string();
                return self.snapshot();
            }
        };

        let mut access = match listener.GetAccessStatus() {
            Ok(s) => s,
            Err(_) => {
                self.last_access_status = "Error".to_string();
                return self.snapshot();
            }
        };

        if access == UserNotificationListenerAccessStatus::Unspecified && !self.requested_access_once
        {
            self.requested_access_once = true;
            if let Ok(op) = listener.RequestAccessAsync() {
                if let Some(s) = await_op(op, 450) {
                    access = s;
                }
            }
        }

        let status_str = match access {
            UserNotificationListenerAccessStatus::Allowed => "Allowed",
            UserNotificationListenerAccessStatus::Denied => "Denied",
            UserNotificationListenerAccessStatus::Unspecified => "Unspecified",
            _ => "Unknown",
        }
        .to_string();
        self.last_access_status = status_str;

        if access != UserNotificationListenerAccessStatus::Allowed {
            return self.snapshot();
        }

        if let Some(notifs) = listener
            .GetNotificationsAsync(NotificationKinds::Toast)
            .ok()
            .and_then(|op| await_op(op, 600))
        {
            let count = notifs.Size().unwrap_or(0);
            for i in 0..count {
                if let Ok(n) = notifs.GetAt(i) {
                    let id = n.Id().unwrap_or(0);
                    if self.dismissed_ids.contains(&id) {
                        continue;
                    }

                    let app_info = n.AppInfo().ok();
                    let app_name = app_info
                        .as_ref()
                        .and_then(|ai| ai.DisplayInfo().ok())
                        .and_then(|di| di.DisplayName().ok())
                        .map(|s| s.to_string_lossy())
                        .unwrap_or_else(|| "App".to_string());
                    let app_id = app_info
                        .as_ref()
                        .and_then(|ai| ai.AppUserModelId().ok())
                        .map(|s| s.to_string_lossy())
                        .unwrap_or_default();

                    let icon_key = if !app_id.is_empty() {
                        app_id.clone()
                    } else {
                        app_name.clone()
                    };

                    let app_icon_data_url = if let Some(cached) = self.icon_cache.get(&icon_key) {
                        cached.clone()
                    } else {
                        let fetched = app_info.as_ref().and_then(|ai| {
                            let display = ai.DisplayInfo().ok()?;
                            let logo_ref = display
                                .GetLogo(Size {
                                    Width: 64.0,
                                    Height: 64.0,
                                })
                                .ok()?;
                            let stream = logo_ref.OpenReadAsync().ok().and_then(|op| await_op(op, 400))?;
                            let size = stream.Size().ok()? as u32;
                            if size == 0 || size > 500_000 {
                                return None;
                            }
                            let reader = DataReader::CreateDataReader(&stream).ok()?;
                            reader.SetInputStreamOptions(InputStreamOptions::ReadAhead).ok()?;
                            reader.LoadAsync(size).ok()?.get().ok()?;
                            let mut buf = vec![0u8; size as usize];
                            reader.ReadBytes(&mut buf).ok()?;
                            let content_type = stream
                                .ContentType()
                                .map(|s| s.to_string_lossy())
                                .unwrap_or_else(|_| "image/png".to_string());
                            let mime = if content_type.is_empty() {
                                "image/png".to_string()
                            } else {
                                content_type
                            };
                            Some(format!("data:{};base64,{}", mime, STANDARD.encode(&buf)))
                        });
                        self.icon_cache.insert(icon_key, fetched.clone());
                        fetched
                    };

                    let mut title = String::new();
                    let mut body_parts: Vec<String> = Vec::new();

                    if let Ok(notif) = n.Notification() {
                        if let Ok(visual) = notif.Visual() {
                            if let Ok(template) = KnownNotificationBindings::ToastGeneric() {
                                if let Ok(binding) = visual.GetBinding(&template) {
                                    if let Ok(texts) = binding.GetTextElements() {
                                        let t_count = texts.Size().unwrap_or(0);
                                        for j in 0..t_count {
                                            if let Ok(el) = texts.GetAt(j) {
                                                let txt = el
                                                    .Text()
                                                    .map(|s| s.to_string_lossy())
                                                    .unwrap_or_default();
                                                if !txt.trim().is_empty() {
                                                    if j == 0 {
                                                        title = txt;
                                                    } else {
                                                        body_parts.push(txt);
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if title.is_empty() && body_parts.is_empty() {
                        continue;
                    }

                    let lower_app = format!("{} {}", app_name, app_id).to_lowercase();
                    let is_browser = lower_app.contains("chrome")
                        || lower_app.contains("edge")
                        || lower_app.contains("brave")
                        || lower_app.contains("firefox")
                        || lower_app.contains("opera");

                    let now_ms = chrono::Utc::now().timestamp_millis();
                    self.history.entry(id).or_insert(NotificationItem {
                        id,
                        app_name,
                        app_id,
                        title,
                        body: body_parts.join(" · "),
                        timestamp_ms: now_ms,
                        is_browser,
                        app_icon_data_url,
                    });
                }
            }
        }

        // Keep most recent 20 notifications
        let mut items = self.sorted_items();
        if items.len() > 20 {
            items.truncate(20);
            let keep_ids: HashSet<u32> = items.iter().map(|i| i.id).collect();
            self.history.retain(|k, _| keep_ids.contains(k));
        }

        NotificationsSnapshot {
            access_status: self.last_access_status.clone(),
            items,
        }
    }

    pub fn dismiss(&mut self, id: u32) {
        self.dismissed_ids.insert(id);
        self.history.remove(&id);
        if let Ok(listener) = UserNotificationListener::Current() {
            let _ = listener.RemoveNotification(id);
        }
    }

    pub fn clear_all(&mut self) {
        let ids: Vec<u32> = self.history.keys().copied().collect();
        for id in ids {
            self.dismissed_ids.insert(id);
        }
        self.history.clear();
        if let Ok(listener) = UserNotificationListener::Current() {
            let _ = listener.ClearNotifications();
        }
    }

    fn sorted_items(&self) -> Vec<NotificationItem> {
        let mut list: Vec<NotificationItem> = self.history.values().cloned().collect();
        list.sort_by(|a, b| b.timestamp_ms.cmp(&a.timestamp_ms));
        list
    }
}
