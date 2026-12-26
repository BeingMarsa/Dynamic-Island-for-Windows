# Dynamic Island PC

A floating **Dynamic Island** desktop companion for Windows built with **Tauri v2**, **React + TypeScript**, **Framer Motion**, and a native **Rust / Win32 / WinRT** backend, paired with a Chrome/Edge **Manifest V3** browser bridge extension.

---

## Features

### Cards & Compact States
- **Idle Pill (`397 × 68`)**
  - Live 24-hour clock and formatted date over a twinkling starfield, layered mountains, and an animated 3D ringed planet (planet rotates left-to-right; tilted ring rotates right-to-left).
  - Bottom-right subtle quick-jump pills to jump straight to **Media**, **Clipboard**, **Downloads**, or **Hardware Monitor**.
  - Incoming **Windows toast notification banners** slide across the idle view with app icon, title/body, click-to-focus source app or browser tab, dismiss control, and a 4-second expiry bar.
- **Compact Media Pill (`363 × 57`)**
  - Automatically appears when media is playing or active, displaying album art, browser favicon badge, track title/artist, multi-session badge, and a volume/peak-reactive 13-bar audio waveform.
  - Click track artwork/info to focus the media app or browser tab; click the waveform to toggle play/pause.
- **Expanded Media Card (`394 × 136`)**
  - Windows **SMTC** (System Media Transport Controls) integration supporting multiple simultaneous sessions with a session switcher (`prev / next`).
  - Centered interactive seek bar (`210px`) with snug elapsed/total timestamps, Play/Pause/Prev/Next controls, per-app volume slider & mute toggle (with dynamic speaker level icons), audio-reactive waveform, and click-anywhere-on-card focus redirection.
- **Clipboard LIFO Stack (`394 × 193`)**
  - Automatically captures copied text (`CF_UNICODETEXT`) into an up-to-7 item LIFO stack (`Clear All` button, per-item remove `×`, hover lift/highlight, and click-to-re-copy with `"Copied!"` feedback). Always stays available in the card rotation.
- **Liquid-Fill Downloads Tracker (`394 × 136`)**
  - Tracks active, paused, and recently completed downloads from **Chrome / Edge** (via the companion extension) plus a native **Windows Downloads folder fallback** with magic-byte file-type detection (`ZIP`, `RAR`, `7Z`, `PDF`, `EXE`, `MSI`, `MKV`, `MP4`, `JPG`, `PNG`, etc.).
  - Animated rising liquid-fill vessels with meniscus waves and rising bubbles, speed (`Mb/s`), dynamic extension badges, ETA readout, secondary/tertiary mini vessels, and automatic promotion of the next active download when the top download is paused/interrupted.
- **Hardware Monitor (`394 × 136`)**
  - Live telemetry tiles with animated fill bars for **CPU %**, **RAM (used / total GB)**, **Storage %**, **GPU %** (Windows PDH counters), **Battery % / Charging status**, and **Network throughput (`Mb/s`)**.

### UI Themes & Instant Revert
- **Black Glassmorphism (Default):** Smoked obsidian translucent surfaces, hairline `1px` light-catching rims, diagonal frosted specular highlights, and dark glass tiles across every card and the Settings panel.
- **Classic (Original):** Preserves all original color gradients and card styles. Switch back and forth with one click without rebuilding via:
  1. **Right-click the Island** (or open **Settings** from the System Tray) → select **Black Glass** or **Classic** under **UI Theme**.
  2. **Right-click the System Tray icon** → **Switch Theme (Black Glass / Classic)**.

### Navigation & Window Behavior
- **Hover to Expand / Leave to Collapse:** Smoothly resizes the native frameless transparent window to match the active card so inactive areas don't block underlying apps.
- **Scroll-Zone Switching:** Hover in the **lower 70%** of the island (`>= 30%` down from the top edge) and scroll the mouse wheel to cycle through active cards. Selected cards stay pinned until changed or restarted.
- **Draggable & Anchored:** Drag the island anywhere on screen; position anchors by its center (`posX`, `posY`) and saves automatically.
- **Smart Auto-Hide & Topmost:**
  - Lowers idle opacity when working inside other apps (configurable in Settings).
  - Automatically hides during native fullscreen / D3D apps, presentation mode, browser fullscreen tabs, or excluded apps such as `vlc.exe`.
  - Runs as a single instance (`Local\DynamicIslandPC_SingleInstance_v1`) hidden from the taskbar and `Alt+Tab`.

---

## Settings

Right-click the island directly or open **Settings** from the Windows System Tray (`Show / Hide Island`, `Switch Theme (Black Glass / Classic)`, `Reset Position`, `Settings`, `Quit`). Preferences are stored at:

```text
%APPDATA%\dynamic-island-pc\settings.json
```

Available settings:
- **UI Theme** (`Black Glass` / `Classic`)
- **In-app opacity** (`15%`–`100%`)
- **Planet rotation speed** (`0.0x`–`3.0x`)
- **Ring tilt** (`-65°` to `+65°`)
- **Hide in Fullscreen**
- **Hardware Monitor Card** toggle
- **Launch at Windows Startup** (HKCU Run registry key)
- **Auto-hide apps** (comma-separated executable names, e.g. `vlc.exe`)
- **Browser Extension status**, **Windows Notification Access** shortcut, and **Reset Pos**

---

## Browser Companion Extension (Chrome / Edge)

The Manifest V3 extension in `browser-extension/` connects over local WebSocket (`ws://127.0.0.1:47832`) to stream active tab favicons, exact tab matching/focusing, fullscreen browser state, and precise browser download progress, MIME extensions, speeds, and ETAs.

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `browser-extension/` folder.
4. Once connected, Settings shows `Extension: Connected`.

---

## Windows Notification Access

To display incoming Windows toast notifications on the island, ensure **Notifications** permission is enabled in **Windows Settings → Privacy & security → Notifications** (accessible directly via the **Notif Access** button in Settings).

---

## Project Structure

```text
.
├── browser-extension/             # Chrome / Edge MV3 extension (ws://127.0.0.1:47832)
│   ├── manifest.json
│   └── background.js
├── src/                           # React 18 + TypeScript + Framer Motion frontend
│   ├── assets/figma/              # SVG icons & artwork assets
│   ├── components/
│   │   ├── IdleCard.tsx           # Clock, planet/stars idle pill & notification toast
│   │   ├── CompactMediaCard.tsx   # Compact media pill with audio-reactive waveform
│   │   ├── MediaCard.tsx          # Expanded SMTC player, seek bar & volume controls
│   │   ├── ClipboardCard.tsx      # 7-item LIFO clipboard stack
│   │   ├── DownloadsCard.tsx      # Liquid-fill download progress vessels
│   │   ├── HardwareCard.tsx       # CPU/RAM/Storage/GPU/Battery/Network pills
│   │   └── DeveloperCredit.tsx    # Settings footer credit (@BeingMarsa)
│   ├── App.tsx                    # State sync, theme/pin routing, wheel & drag logic
│   ├── theme.ts                   # Black Glassmorphism shared style tokens
│   ├── styles.css                 # Theme overrides, settings panel & sidebar indicators
│   └── types.ts                   # Shared TypeScript interfaces
└── src-tauri/                     # Rust + Tauri v2 Windows backend
    ├── src/
    │   ├── lib.rs                 # App state, tray menu, commands & background polling loop
    │   ├── media.rs               # Windows SMTC sessions & WASAPI audio meter/volume
    │   ├── notifications.rs       # UserNotificationListener capture & app icon extraction
    │   ├── clipboard.rs           # Native Win32 clipboard sequence polling & LIFO history
    │   ├── browser_bridge.rs      # Local WebSocket bridge server for browser extension
    │   ├── downloads_fallback.rs  # Windows Downloads folder & magic-byte fallback monitor
    │   ├── stats.rs               # sysinfo + Win32 PDH GPU & battery telemetry
    │   ├── win_monitor.rs         # Single-instance mutex, topmost, focus & fullscreen check
    │   └── settings.rs            # Persistent JSON settings & startup registry integration
    ├── Cargo.toml
    └── tauri.conf.json
```

---

## Development & Building (Windows)

### Prerequisites
- **Node.js** & `npm`
- **Rust** (`rustup` / `cargo`)
- **Microsoft Visual Studio 2022 C++ Build Tools** (MSVC v143 + Windows 11 SDK):
  ```powershell
  winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
  ```

### Commands

```powershell
# Install frontend dependencies
npm.cmd install

# Run in development mode
npm.cmd run tauri dev

# Type-check & build frontend assets
npm.cmd run build

# Run Rust backend unit tests
cargo test --manifest-path src-tauri\Cargo.toml

# Build optimized release .exe, MSI, and NSIS setup installers
npm.cmd run tauri build
```

Release artifacts are output under `src-tauri\target\release\`:
- `dynamic-island-pc.exe`
- `bundle\nsis\Dynamic Island_0.1.0_x64-setup.exe`
- `bundle\msi\Dynamic Island_0.1.0_x64_en-US.msi`

---

## Developer

Created by **@BeingMarsa** (GitHub · X · Instagram · YouTube · Figma — also linked directly at the bottom of the Settings panel).

