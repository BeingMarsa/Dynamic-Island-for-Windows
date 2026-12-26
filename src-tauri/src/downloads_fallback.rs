use crate::browser_bridge::DownloadItem;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime};

struct Sample {
    bytes: u64,
    time: Instant,
    speed_mbps: f64,
}

pub struct DownloadsFolderMonitor {
    dir: Option<PathBuf>,
    samples: HashMap<String, Sample>,
}

fn detect_extension_from_magic_bytes(path: &Path) -> Option<&'static str> {
    let mut file = File::open(path).ok()?;
    let mut buf = [0u8; 32];
    let n = file.read(&mut buf).ok()?;
    let b = &buf[..n];
    if b.len() < 4 {
        return None;
    }

    if b.starts_with(b"PK\x03\x04") || b.starts_with(b"PK\x05\x06") {
        return Some("ZIP");
    }
    if b.starts_with(b"%PDF") {
        return Some("PDF");
    }
    if b.starts_with(b"MZ") {
        return Some("EXE");
    }
    if b.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some("PNG");
    }
    if b.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("JPG");
    }
    if b.starts_with(b"GIF87a") || b.starts_with(b"GIF89a") {
        return Some("GIF");
    }
    if b.starts_with(b"Rar!") {
        return Some("RAR");
    }
    if b.starts_with(&[0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C]) {
        return Some("7Z");
    }
    if b.starts_with(&[0x1F, 0x8B, 0x08]) {
        return Some("GZ");
    }
    if b.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        if b.windows(4).any(|w| w == b"webm") {
            return Some("WEBM");
        }
        return Some("MKV");
    }
    if b.len() >= 12 && &b[4..8] == b"ftyp" {
        return Some("MP4");
    }
    if b.len() >= 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        return Some("WEBP");
    }
    if b.len() >= 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WAVE" {
        return Some("WAV");
    }
    if b.len() >= 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"AVI " {
        return Some("AVI");
    }
    if b.starts_with(b"ID3") || (b[0] == 0xFF && (b[1] & 0xE0) == 0xE0) {
        return Some("MP3");
    }
    if b.starts_with(b"fLaC") {
        return Some("FLAC");
    }
    if b.starts_with(b"OggS") {
        return Some("OGG");
    }
    if b.starts_with(&[0xD0, 0xCF, 0x11, 0xE0]) {
        return Some("MSI");
    }
    if b.starts_with(b"<svg") || b.starts_with(b"<?xml") {
        return Some("SVG");
    }

    None
}

impl DownloadsFolderMonitor {
    pub fn new() -> Self {
        let dir = std::env::var("USERPROFILE")
            .ok()
            .map(|home| PathBuf::from(home).join("Downloads"))
            .filter(|p| p.is_dir());
        Self {
            dir,
            samples: HashMap::new(),
        }
    }

    pub fn scan_active(&mut self) -> Vec<DownloadItem> {
        let Some(ref dir) = self.dir else {
            return Vec::new();
        };
        let Ok(entries) = fs::read_dir(dir) else {
            return Vec::new();
        };

        let now_sys = SystemTime::now();
        let now_inst = Instant::now();
        let mut seen_keys = Vec::new();
        let mut out = Vec::new();

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(raw_name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let lower = raw_name.to_lowercase();

            let (browser_name, stripped) = if lower.ends_with(".crdownload") {
                ("Chrome", &raw_name[..raw_name.len() - ".crdownload".len()])
            } else if lower.ends_with(".part") {
                ("Firefox", &raw_name[..raw_name.len() - ".part".len()])
            } else if lower.ends_with(".opdownload") {
                ("Opera", &raw_name[..raw_name.len() - ".opdownload".len()])
            } else {
                continue;
            };

            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let modified_recently = meta
                .modified()
                .ok()
                .and_then(|m| now_sys.duration_since(m).ok())
                .map(|d| d.as_secs() <= 15)
                .unwrap_or(false);
            if !modified_recently {
                continue;
            }

            let bytes = meta.len();
            let key = raw_name.to_string();
            seen_keys.push(key.clone());

            let speed_mbps = if let Some(prev) = self.samples.get_mut(&key) {
                let dt = now_inst.duration_since(prev.time).as_secs_f64();
                if dt >= 0.2 {
                    let d_bytes = bytes.saturating_sub(prev.bytes);
                    let inst_mbps = (d_bytes as f64 * 8.0) / (dt * 1_000_000.0);
                    let smoothed = if prev.speed_mbps > 0.0 {
                        prev.speed_mbps * 0.35 + inst_mbps * 0.65
                    } else {
                        inst_mbps
                    };
                    prev.bytes = bytes;
                    prev.time = now_inst;
                    prev.speed_mbps = smoothed;
                    smoothed
                } else {
                    prev.speed_mbps
                }
            } else {
                self.samples.insert(
                    key.clone(),
                    Sample {
                        bytes,
                        time: now_inst,
                        speed_mbps: 0.0,
                    },
                );
                0.0
            };

            let display_name = if stripped.trim().is_empty() {
                raw_name.to_string()
            } else {
                stripped.to_string()
            };
            let extension = display_name
                .rsplit_once('.')
                .map(|(_, ext)| ext.trim().to_uppercase())
                .filter(|ext| !ext.is_empty() && ext.len() <= 6)
                .or_else(|| detect_extension_from_magic_bytes(&path).map(|s| s.to_string()))
                .unwrap_or_else(|| "FILE".to_string());

            let id = key
                .bytes()
                .fold(100_000i64, |acc, b| acc.wrapping_mul(31).wrapping_add(b as i64))
                .abs();

            out.push(DownloadItem {
                id,
                filename: display_name,
                extension,
                browser_name: browser_name.to_string(),
                bytes_received: bytes,
                total_bytes: 0,
                progress: 0.0,
                speed_mbps: (speed_mbps * 100.0).round() / 100.0,
                eta_seconds: None,
                state: "in_progress".to_string(),
            });
        }

        self.samples.retain(|k, _| seen_keys.contains(k));
        out
    }
}
