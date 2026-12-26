use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::path::Path;
use windows::core::Interface;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession,
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
};
use windows::Storage::Streams::{DataReader, InputStreamOptions};
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::Media::Audio::Endpoints::{IAudioEndpointVolume, IAudioMeterInformation};
use windows::Win32::Media::Audio::{
    eMultimedia, eRender, AudioSessionStateActive, IAudioSessionControl2, IAudioSessionManager2,
    IMMDevice, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
    COINIT_MULTITHREADED,
};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};

const TICKS_PER_SEC: f64 = 10_000_000.0;
const UNIX_EPOCH_FILETIME_TICKS: i64 = 116_444_736_000_000_000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    pub has_media: bool,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub is_playing: bool,
    pub source_app_id: String,
    pub source_app_name: String,
    pub is_browser: bool,
    pub thumbnail_data_url: Option<String>,
    pub position_sec: f64,
    pub duration_sec: f64,
    pub volume: f32,
    pub audio_peak: f32,
}

impl Default for MediaInfo {
    fn default() -> Self {
        Self {
            has_media: false,
            title: String::new(),
            artist: String::new(),
            album: String::new(),
            is_playing: false,
            source_app_id: String::new(),
            source_app_name: String::new(),
            is_browser: false,
            thumbnail_data_url: None,
            position_sec: 0.0,
            duration_sec: 0.0,
            volume: 1.0,
            audio_peak: 0.0,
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

struct AudioSessionEntry {
    exe_name: String,
    session_id: String,
    is_active: bool,
    volume: f32,
    muted: bool,
    peak: f32,
    simple_vol: ISimpleAudioVolume,
}

struct CoreAudioSnapshot {
    master_volume: f32,
    master_muted: bool,
    endpoint_peak: f32,
    endpoint_vol: Option<IAudioEndpointVolume>,
    sessions: Vec<AudioSessionEntry>,
}

fn get_process_exe_name_by_pid(pid: u32) -> String {
    if pid == 0 {
        return String::new();
    }
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return String::new();
        };
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(buf.as_mut_ptr()),
            &mut len,
        );
        let _ = CloseHandle(handle);
        if ok.is_ok() && len > 0 {
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            return Path::new(&full)
                .file_name()
                .map(|n| n.to_string_lossy().to_lowercase())
                .unwrap_or_default();
        }
        String::new()
    }
}

fn default_render_device() -> Option<IMMDevice> {
    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia).ok()
    }
}

fn collect_core_audio() -> Option<CoreAudioSnapshot> {
    unsafe {
        let device = default_render_device()?;

        let endpoint_vol: Option<IAudioEndpointVolume> = device.Activate(CLSCTX_ALL, None).ok();
        let (master_volume, master_muted) = if let Some(ref ev) = endpoint_vol {
            let v = ev.GetMasterVolumeLevelScalar().unwrap_or(1.0).clamp(0.0, 1.0);
            let m = ev.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            (v, m)
        } else {
            (1.0, false)
        };

        let endpoint_peak = device
            .Activate::<IAudioMeterInformation>(CLSCTX_ALL, None)
            .ok()
            .and_then(|meter| meter.GetPeakValue().ok())
            .unwrap_or(0.0)
            .clamp(0.0, 1.0);

        let mut sessions = Vec::new();
        if let Ok(mgr) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) {
            if let Ok(enumerator) = mgr.GetSessionEnumerator() {
                let count = enumerator.GetCount().unwrap_or(0);
                for i in 0..count {
                    let Ok(ctrl) = enumerator.GetSession(i) else {
                        continue;
                    };
                    let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() else {
                        continue;
                    };
                    let Ok(simple_vol) = ctrl.cast::<ISimpleAudioVolume>() else {
                        continue;
                    };

                    let pid = ctrl2.GetProcessId().unwrap_or(0);
                    let exe_name = get_process_exe_name_by_pid(pid);

                    let session_id = match ctrl2.GetSessionIdentifier() {
                        Ok(pwstr) if !pwstr.0.is_null() => {
                            let s = pwstr.to_string().unwrap_or_default().to_lowercase();
                            CoTaskMemFree(Some(pwstr.0 as *const _));
                            s
                        }
                        _ => String::new(),
                    };

                    let is_active = ctrl
                        .GetState()
                        .map(|s| s == AudioSessionStateActive)
                        .unwrap_or(false);
                    let volume = simple_vol.GetMasterVolume().unwrap_or(1.0).clamp(0.0, 1.0);
                    let muted = simple_vol
                        .GetMute()
                        .map(|b| b.as_bool())
                        .unwrap_or(false);
                    let peak = ctrl
                        .cast::<IAudioMeterInformation>()
                        .ok()
                        .and_then(|m| m.GetPeakValue().ok())
                        .unwrap_or(0.0)
                        .clamp(0.0, 1.0);

                    sessions.push(AudioSessionEntry {
                        exe_name,
                        session_id,
                        is_active,
                        volume,
                        muted,
                        peak,
                        simple_vol,
                    });
                }
            }
        }

        Some(CoreAudioSnapshot {
            master_volume,
            master_muted,
            endpoint_peak,
            endpoint_vol,
            sessions,
        })
    }
}

fn session_matches_app(
    source_app_id: &str,
    source_app_name: &str,
    exe_name: &str,
    session_id: &str,
) -> bool {
    let app_id = source_app_id.to_lowercase();
    let app_name = source_app_name.to_lowercase();
    let exe_stem = exe_name.strip_suffix(".exe").unwrap_or(exe_name);

    if !app_id.is_empty() && !session_id.is_empty() && session_id.contains(&app_id) {
        return true;
    }

    if exe_stem.is_empty() {
        return false;
    }

    if (app_id.contains("spotify") || app_name.contains("spotify")) && exe_stem.contains("spotify")
    {
        return true;
    }
    if (app_id.contains("chrome") || app_name.contains("chrome")) && exe_stem == "chrome" {
        return true;
    }
    if (app_id.contains("msedge") || app_id.contains("edge") || app_name.contains("edge"))
        && exe_stem == "msedge"
    {
        return true;
    }
    if (app_id.contains("brave") || app_name.contains("brave")) && exe_stem == "brave" {
        return true;
    }
    if (app_id.contains("firefox") || app_name.contains("firefox")) && exe_stem == "firefox" {
        return true;
    }
    if (app_id.contains("opera") || app_name.contains("opera")) && exe_stem.contains("opera") {
        return true;
    }
    if (app_id.contains("vlc") || app_name.contains("vlc")) && exe_stem == "vlc" {
        return true;
    }
    if (app_id.contains("applemusic")
        || app_id.contains("itunes")
        || app_name.contains("apple music"))
        && (exe_stem.contains("applemusic") || exe_stem.contains("itunes"))
    {
        return true;
    }

    (!app_id.is_empty() && app_id.contains(exe_stem))
        || (!app_name.is_empty()
            && (app_name.contains(exe_stem) || exe_stem.contains(&app_name)))
}

fn current_filetime_ticks() -> i64 {
    chrono::Utc::now().timestamp_micros() * 10 + UNIX_EPOCH_FILETIME_TICKS
}

fn friendly_app_name(app_id: &str) -> (String, bool) {
    let lower = app_id.to_lowercase();
    if lower.contains("spotify") {
        ("Spotify".to_string(), false)
    } else if lower.contains("chrome") {
        ("Chrome".to_string(), true)
    } else if lower.contains("msedge") || lower.contains("edge") {
        ("Edge".to_string(), true)
    } else if lower.contains("brave") {
        ("Brave".to_string(), true)
    } else if lower.contains("firefox") {
        ("Firefox".to_string(), true)
    } else if lower.contains("opera") {
        ("Opera".to_string(), true)
    } else if lower.contains("applemusic") || lower.contains("itunes") {
        ("Apple Music".to_string(), false)
    } else if lower.contains("vlc") {
        ("VLC".to_string(), false)
    } else {
        let name = app_id
            .split('!')
            .next()
            .unwrap_or(app_id)
            .split('.')
            .last()
            .unwrap_or("Media")
            .to_string();
        (name, false)
    }
}

fn extract_timeline(
    session: &GlobalSystemMediaTransportControlsSession,
    is_playing: bool,
    playback_rate: f64,
) -> (f64, f64) {
    let Ok(timeline) = session.GetTimelineProperties() else {
        return (0.0, 0.0);
    };
    let start_ticks = timeline.StartTime().map(|t| t.Duration).unwrap_or(0);
    let end_ticks = timeline.EndTime().map(|t| t.Duration).unwrap_or(0);
    let pos_ticks = timeline.Position().map(|t| t.Duration).unwrap_or(0);

    let duration_sec = ((end_ticks - start_ticks).max(0) as f64) / TICKS_PER_SEC;
    let mut position_sec = ((pos_ticks - start_ticks).max(0) as f64) / TICKS_PER_SEC;

    if is_playing && duration_sec > 0.0 {
        if let Ok(last_updated) = timeline.LastUpdatedTime() {
            let updated_ticks = last_updated.UniversalTime;
            if updated_ticks > UNIX_EPOCH_FILETIME_TICKS {
                let now_ticks = current_filetime_ticks();
                let elapsed_sec = ((now_ticks - updated_ticks) as f64) / TICKS_PER_SEC;
                if elapsed_sec > 0.0 && elapsed_sec < 86_400.0 {
                    let rate = if playback_rate > 0.0 {
                        playback_rate
                    } else {
                        1.0
                    };
                    position_sec += elapsed_sec * rate;
                }
            }
        }
        position_sec = position_sec.clamp(0.0, duration_sec);
    }

    (position_sec, duration_sec)
}

fn extract_session_info(
    session: &GlobalSystemMediaTransportControlsSession,
    audio: Option<&CoreAudioSnapshot>,
) -> Option<MediaInfo> {
    let source_app_id = session
        .SourceAppUserModelId()
        .map(|s| s.to_string_lossy())
        .unwrap_or_default();

    let (source_app_name, is_browser) = friendly_app_name(&source_app_id);

    let playback_info = session.GetPlaybackInfo().ok();
    let is_playing = playback_info
        .as_ref()
        .and_then(|info| info.PlaybackStatus().ok())
        .map(|status| status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
        .unwrap_or(false);
    let playback_rate = playback_info
        .as_ref()
        .and_then(|info| info.PlaybackRate().ok())
        .and_then(|r| r.Value().ok())
        .unwrap_or(1.0);

    let props = session.TryGetMediaPropertiesAsync().ok()?.get().ok()?;

    let title = props.Title().map(|s| s.to_string_lossy()).unwrap_or_default();
    let artist = props.Artist().map(|s| s.to_string_lossy()).unwrap_or_default();
    let album = props
        .AlbumTitle()
        .map(|s| s.to_string_lossy())
        .unwrap_or_default();

    if title.is_empty() && artist.is_empty() {
        return None;
    }

    let (position_sec, duration_sec) = extract_timeline(session, is_playing, playback_rate);

    let thumbnail_data_url = props.Thumbnail().ok().and_then(|thumb_ref| {
        let stream = thumb_ref.OpenReadAsync().ok()?.get().ok()?;
        let size = stream.Size().ok()? as u32;
        if size == 0 || size > 2_000_000 {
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

    let (volume, audio_peak) = if let Some(audio) = audio {
        let matching: Vec<&AudioSessionEntry> = audio
            .sessions
            .iter()
            .filter(|s| session_matches_app(&source_app_id, &source_app_name, &s.exe_name, &s.session_id))
            .collect();

        if !matching.is_empty() {
            let preferred = matching
                .iter()
                .copied()
                .find(|s| s.is_active && s.peak > 0.001)
                .or_else(|| matching.iter().copied().find(|s| s.is_active))
                .unwrap_or(matching[0]);

            let app_vol = if preferred.muted { 0.0 } else { preferred.volume };
            let raw_session_peak = matching
                .iter()
                .filter(|s| !s.muted)
                .map(|s| s.peak)
                .fold(0.0f32, f32::max);

            let effective_vol = app_vol.clamp(0.0, 1.0);
            let peak = if !is_playing || audio.master_muted || effective_vol <= 0.001 {
                0.0
            } else if raw_session_peak > 0.0005 {
                (raw_session_peak * effective_vol).clamp(0.0, 1.0)
            } else {
                (audio.endpoint_peak * effective_vol).clamp(0.0, 1.0)
            };

            (effective_vol, peak)
        } else {
            let master_vol = if audio.master_muted {
                0.0
            } else {
                audio.master_volume
            };
            let peak = if is_playing && !audio.master_muted {
                (audio.endpoint_peak * master_vol).clamp(0.0, 1.0)
            } else {
                0.0
            };
            (master_vol, peak)
        }
    } else {
        (1.0, 0.0)
    };

    Some(MediaInfo {
        has_media: true,
        title,
        artist,
        album,
        is_playing,
        source_app_id,
        source_app_name,
        is_browser,
        thumbnail_data_url,
        position_sec,
        duration_sec,
        volume,
        audio_peak,
    })
}

pub fn get_all_media_sessions() -> Vec<MediaInfo> {
    let _com = ComGuard::init();
    let audio = collect_core_audio();

    let manager = match GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .and_then(|op| op.get())
    {
        Ok(m) => m,
        Err(_) => return Vec::new(),
    };

    let mut list = Vec::new();
    if let Ok(sessions) = manager.GetSessions() {
        let count = sessions.Size().unwrap_or(0);
        for i in 0..count {
            if let Ok(session) = sessions.GetAt(i) {
                if let Some(info) = extract_session_info(&session, audio.as_ref()) {
                    list.push(info);
                }
            }
        }
    }

    if list.is_empty() {
        if let Ok(current) = manager.GetCurrentSession() {
            if let Some(info) = extract_session_info(&current, audio.as_ref()) {
                list.push(info);
            }
        }
    }

    // Put actively playing sessions first
    list.sort_by(|a, b| b.is_playing.cmp(&a.is_playing));
    list
}

fn find_smtc_session(
    manager: &GlobalSystemMediaTransportControlsSessionManager,
    source_app_id: Option<&str>,
) -> Option<GlobalSystemMediaTransportControlsSession> {
    let mut target_session = None;
    if let Some(target_id) = source_app_id {
        if !target_id.is_empty() {
            if let Ok(sessions) = manager.GetSessions() {
                let count = sessions.Size().unwrap_or(0);
                for i in 0..count {
                    if let Ok(s) = sessions.GetAt(i) {
                        let sid = s
                            .SourceAppUserModelId()
                            .map(|x| x.to_string_lossy())
                            .unwrap_or_default();
                        if sid == target_id {
                            target_session = Some(s);
                            break;
                        }
                    }
                }
            }
        }
    }

    target_session.or_else(|| manager.GetCurrentSession().ok())
}

pub fn control_media(action: &str, source_app_id: Option<&str>) -> bool {
    let manager = match GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .and_then(|op| op.get())
    {
        Ok(m) => m,
        Err(_) => return false,
    };

    let Some(session) = find_smtc_session(&manager, source_app_id) else {
        return false;
    };

    match action {
        "toggle" => session
            .TryTogglePlayPauseAsync()
            .and_then(|op| op.get())
            .unwrap_or(false),
        "next" => session
            .TrySkipNextAsync()
            .and_then(|op| op.get())
            .unwrap_or(false),
        "prev" => session
            .TrySkipPreviousAsync()
            .and_then(|op| op.get())
            .unwrap_or(false),
        _ => false,
    }
}

pub fn seek_media(position_sec: f64, source_app_id: Option<&str>) -> bool {
    let manager = match GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .and_then(|op| op.get())
    {
        Ok(m) => m,
        Err(_) => return false,
    };

    let Some(session) = find_smtc_session(&manager, source_app_id) else {
        return false;
    };

    let start_ticks = session
        .GetTimelineProperties()
        .ok()
        .and_then(|tl| tl.StartTime().ok())
        .map(|t| t.Duration)
        .unwrap_or(0);

    let target_ticks = start_ticks + ((position_sec.max(0.0) * TICKS_PER_SEC).round() as i64);

    session
        .TryChangePlaybackPositionAsync(target_ticks)
        .and_then(|op| op.get())
        .unwrap_or(false)
}

pub fn set_media_volume(volume: f32, source_app_id: Option<&str>) -> bool {
    let _com = ComGuard::init();
    let Some(audio) = collect_core_audio() else {
        return false;
    };

    let clamped = volume.clamp(0.0, 1.0);
    let app_id = source_app_id.unwrap_or("");
    let (app_name, _) = friendly_app_name(app_id);

    let mut matched_any = false;
    if !app_id.is_empty() {
        for entry in &audio.sessions {
            if session_matches_app(app_id, &app_name, &entry.exe_name, &entry.session_id) {
                unsafe {
                    if entry.simple_vol.SetMasterVolume(clamped, std::ptr::null()).is_ok() {
                        let _ = entry.simple_vol.SetMute(clamped <= 0.0001, std::ptr::null());
                        matched_any = true;
                    }
                }
            }
        }
    }

    if matched_any {
        return true;
    }

    if let Some(ref endpoint_vol) = audio.endpoint_vol {
        unsafe {
            if endpoint_vol
                .SetMasterVolumeLevelScalar(clamped, std::ptr::null())
                .is_ok()
            {
                let _ = endpoint_vol.SetMute(clamped <= 0.0001, std::ptr::null());
                return true;
            }
        }
    }

    false
}
