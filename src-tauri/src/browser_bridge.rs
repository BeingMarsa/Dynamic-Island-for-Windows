use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tokio::net::TcpListener;
use tokio::sync::broadcast;
use tokio_tungstenite::accept_async;
use tokio_tungstenite::tungstenite::Message;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserTab {
    pub tab_id: i64,
    pub window_id: i64,
    pub title: String,
    pub url: String,
    #[serde(default)]
    pub fav_icon_url: String,
    pub audible: bool,
    pub active: bool,
}

fn deserialize_u64_flex<'de, D>(deserializer: D) -> Result<u64, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let val = serde_json::Value::deserialize(deserializer)?;
    Ok(match val {
        serde_json::Value::Number(n) => n
            .as_u64()
            .or_else(|| n.as_i64().map(|i| i.max(0) as u64))
            .or_else(|| n.as_f64().map(|f| if f.is_finite() && f > 0.0 { f.round() as u64 } else { 0 }))
            .unwrap_or(0),
        _ => 0,
    })
}

fn deserialize_opt_u64_flex<'de, D>(deserializer: D) -> Result<Option<u64>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let val = serde_json::Value::deserialize(deserializer)?;
    Ok(match val {
        serde_json::Value::Null => None,
        serde_json::Value::Number(n) => n
            .as_u64()
            .or_else(|| n.as_i64().and_then(|i| if i >= 0 { Some(i as u64) } else { None }))
            .or_else(|| n.as_f64().and_then(|f| if f.is_finite() && f >= 0.0 { Some(f.round() as u64) } else { None })),
        _ => None,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadItem {
    pub id: i64,
    #[serde(default)]
    pub filename: String,
    #[serde(default)]
    pub extension: String,
    #[serde(default)]
    pub browser_name: String,
    #[serde(default, deserialize_with = "deserialize_u64_flex")]
    pub bytes_received: u64,
    #[serde(default, deserialize_with = "deserialize_u64_flex")]
    pub total_bytes: u64,
    #[serde(default)]
    pub progress: f64,
    #[serde(default)]
    pub speed_mbps: f64,
    #[serde(default, deserialize_with = "deserialize_opt_u64_flex")]
    pub eta_seconds: Option<u64>,
    #[serde(default)]
    pub state: String,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum IncomingMsg {
    Hello {
        #[serde(default, rename = "hasDownloads")]
        has_downloads: bool,
        #[serde(default)]
        version: u32,
    },
    WindowState {
        #[serde(default, rename = "hasFullscreenWindow")]
        has_fullscreen_window: bool,
    },
    TabsSnapshot { tabs: Vec<BrowserTab> },
    DownloadsSnapshot { downloads: Vec<DownloadItem> },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FocusTabMsg {
    #[serde(rename = "type")]
    msg_type: String,
    tab_id: Option<i64>,
    window_id: Option<i64>,
    title_hint: String,
    url_hint: Option<String>,
}

#[derive(Clone)]
pub struct BrowserBridge {
    tabs: Arc<Mutex<Vec<BrowserTab>>>,
    downloads: Arc<Mutex<Vec<DownloadItem>>>,
    tx: broadcast::Sender<String>,
    connected_count: Arc<Mutex<usize>>,
    dirty: Arc<AtomicBool>,
    has_downloads_permission: Arc<AtomicBool>,
    has_fullscreen_window: Arc<AtomicBool>,
}

impl BrowserBridge {
    pub fn new() -> Self {
        let (tx, _) = broadcast::channel(32);
        Self {
            tabs: Arc::new(Mutex::new(Vec::new())),
            downloads: Arc::new(Mutex::new(Vec::new())),
            tx,
            connected_count: Arc::new(Mutex::new(0)),
            dirty: Arc::new(AtomicBool::new(false)),
            has_downloads_permission: Arc::new(AtomicBool::new(false)),
            has_fullscreen_window: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn is_connected(&self) -> bool {
        *self.connected_count.lock().unwrap() > 0
    }

    pub fn has_downloads_permission(&self) -> bool {
        self.has_downloads_permission.load(Ordering::SeqCst)
    }

    pub fn has_fullscreen_window(&self) -> bool {
        self.has_fullscreen_window.load(Ordering::SeqCst)
    }

    pub fn get_tabs(&self) -> Vec<BrowserTab> {
        self.tabs.lock().unwrap().clone()
    }

    pub fn get_downloads(&self) -> Vec<DownloadItem> {
        self.downloads.lock().unwrap().clone()
    }

    pub fn total_download_mbps(&self) -> f64 {
        self.downloads
            .lock()
            .unwrap()
            .iter()
            .filter(|d| d.state == "in_progress")
            .map(|d| d.speed_mbps.max(0.0))
            .sum()
    }

    pub fn take_dirty(&self) -> bool {
        self.dirty.swap(false, Ordering::SeqCst)
    }

    pub fn open_downloads(&self) -> bool {
        let msg = serde_json::json!({ "type": "openDownloads" }).to_string();
        let _ = self.tx.send(msg);
        self.is_connected()
    }

    pub fn focus_matching_tab(&self, title_hint: &str, body_hint: &str) -> bool {
        let tabs = self.tabs.lock().unwrap().clone();
        let needle = title_hint.to_lowercase();
        let body_needle = body_hint.to_lowercase();

        let mut best: Option<(i32, &BrowserTab)> = None;
        for t in &tabs {
            let t_title = t.title.to_lowercase();
            let t_url = t.url.to_lowercase();
            let mut score = 0;

            if !needle.is_empty() {
                if t_title == needle {
                    score += 100;
                } else if t_title.contains(&needle) || needle.contains(&t_title) {
                    score += 60;
                } else {
                    let words: Vec<&str> = needle.split_whitespace().filter(|w| w.len() > 2).collect();
                    let hits = words.iter().filter(|w| t_title.contains(**w)).count();
                    if hits > 0 {
                        score += (hits as i32) * 15;
                    }
                    if t_url.contains(&needle.replace(' ', "")) {
                        score += 25;
                    }
                }
            }
            if !body_needle.is_empty() && t_title.contains(&body_needle) {
                score += 30;
            }
            if t.audible {
                score += 10;
            }

            if score > 0 && best.map_or(true, |(b_score, _)| score > b_score) {
                best = Some((score, t));
            }
        }

        let matched = best.map(|(_, t)| t);

        let msg = if let Some(tab) = matched {
            FocusTabMsg {
                msg_type: "focusTab".to_string(),
                tab_id: Some(tab.tab_id),
                window_id: Some(tab.window_id),
                title_hint: title_hint.to_string(),
                url_hint: Some(tab.url.clone()),
            }
        } else {
            FocusTabMsg {
                msg_type: "focusTab".to_string(),
                tab_id: None,
                window_id: None,
                title_hint: title_hint.to_string(),
                url_hint: None,
            }
        };

        if let Ok(json) = serde_json::to_string(&msg) {
            let _ = self.tx.send(json);
            return matched.is_some() || self.is_connected();
        }
        false
    }

    pub fn start_server(&self) {
        let bridge = self.clone();
        tauri::async_runtime::spawn(async move {
            let listener = match TcpListener::bind("127.0.0.1:47832").await {
                Ok(l) => l,
                Err(_) => return,
            };

            while let Ok((stream, _)) = listener.accept().await {
                let b = bridge.clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(ws_stream) = accept_async(stream).await {
                        {
                            let mut c = b.connected_count.lock().unwrap();
                            *c += 1;
                        }
                        let (mut write, mut read) = ws_stream.split();
                        let mut rx = b.tx.subscribe();

                        let write_task = tauri::async_runtime::spawn(async move {
                            while let Ok(msg) = rx.recv().await {
                                if write.send(Message::Text(msg.into())).await.is_err() {
                                    break;
                                }
                            }
                        });

                        while let Some(Ok(msg)) = read.next().await {
                            if let Message::Text(text) = msg {
                                if let Ok(parsed) = serde_json::from_str::<IncomingMsg>(&text) {
                                    match parsed {
                                        IncomingMsg::Hello {
                                            has_downloads,
                                            version,
                                        } => {
                                            b.has_downloads_permission
                                                .store(has_downloads && version >= 2, Ordering::SeqCst);
                                            b.dirty.store(true, Ordering::SeqCst);
                                        }
                                        IncomingMsg::WindowState {
                                            has_fullscreen_window,
                                        } => {
                                            b.has_fullscreen_window
                                                .store(has_fullscreen_window, Ordering::SeqCst);
                                        }
                                        IncomingMsg::TabsSnapshot { tabs } => {
                                            *b.tabs.lock().unwrap() = tabs;
                                            b.dirty.store(true, Ordering::SeqCst);
                                        }
                                        IncomingMsg::DownloadsSnapshot { downloads } => {
                                            b.has_downloads_permission
                                                .store(true, Ordering::SeqCst);
                                            *b.downloads.lock().unwrap() = downloads;
                                            b.dirty.store(true, Ordering::SeqCst);
                                        }
                                    }
                                }
                            }
                        }

                        write_task.abort();
                        let mut c = b.connected_count.lock().unwrap();
                        *c = c.saturating_sub(1);
                        if *c == 0 {
                            b.tabs.lock().unwrap().clear();
                            b.downloads.lock().unwrap().clear();
                            b.has_downloads_permission.store(false, Ordering::SeqCst);
                            b.has_fullscreen_window.store(false, Ordering::SeqCst);
                            b.dirty.store(true, Ordering::SeqCst);
                        }
                    }
                });
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_extension_messages() {
        let hello = r#"{"type":"hello","version":3,"hasDownloads":true}"#;
        match serde_json::from_str::<IncomingMsg>(hello).unwrap() {
            IncomingMsg::Hello {
                has_downloads,
                version,
            } => {
                assert!(has_downloads);
                assert_eq!(version, 3);
            }
            _ => panic!("expected Hello"),
        }

        let win = r#"{"type":"windowState","hasFullscreenWindow":true}"#;
        match serde_json::from_str::<IncomingMsg>(win).unwrap() {
            IncomingMsg::WindowState {
                has_fullscreen_window,
            } => assert!(has_fullscreen_window),
            _ => panic!("expected WindowState"),
        }

        let dl = r#"{"type":"downloadsSnapshot","downloads":[{"id":7,"filename":"archive.zip","extension":"ZIP","browserName":"Chrome","bytesReceived":5242880.0,"totalBytes":10485760,"progress":0.5,"speedMbps":64.2,"etaSeconds":25,"state":"in_progress"},{"id":8,"filename":"stream.mkv","extension":"MKV","browserName":"Chrome","bytesReceived":1024,"totalBytes":0,"progress":0,"speedMbps":1.2,"etaSeconds":null,"state":"in_progress"}]}"#;
        match serde_json::from_str::<IncomingMsg>(dl).unwrap() {
            IncomingMsg::DownloadsSnapshot { downloads } => {
                assert_eq!(downloads.len(), 2);
                assert_eq!(downloads[0].filename, "archive.zip");
                assert_eq!(downloads[0].extension, "ZIP");
                assert_eq!(downloads[0].bytes_received, 5242880);
                assert_eq!(downloads[0].eta_seconds, Some(25));
                assert_eq!(downloads[1].eta_seconds, None);
            }
            _ => panic!("expected DownloadsSnapshot"),
        }
    }
}
