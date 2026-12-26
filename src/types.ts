export interface MediaInfo {
  hasMedia: boolean;
  title: string;
  artist: string;
  album: string;
  isPlaying: boolean;
  sourceAppId: string;
  sourceAppName: string;
  isBrowser: boolean;
  thumbnailDataUrl: string | null;
  positionSec: number;
  durationSec: number;
  volume: number; // 0.0 to 1.0
  audioPeak: number; // 0.0 to 1.0 live audio meter level
}

export interface NotificationItem {
  id: number;
  appName: string;
  appId: string;
  title: string;
  body: string;
  timestampMs: number;
  isBrowser: boolean;
  appIconDataUrl: string | null;
}

export interface NotificationsSnapshot {
  accessStatus: string;
  items: NotificationItem[];
}

export interface DownloadItem {
  id: number;
  filename: string;
  extension: string; // e.g. "ZIP", "MKV", "JPG"
  browserName: string; // e.g. "Chrome", "Edge"
  bytesReceived: number;
  totalBytes: number;
  progress: number; // 0.0 to 1.0
  speedMbps: number; // Mb/s
  etaSeconds: number | null;
  state: string; // "in_progress" | "interrupted" | "complete"
}

export interface SystemStats {
  cpuPercent: number;
  ramPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  storagePercent: number;
  gpuPercent: number;
  networkMbps: number;
  batteryPercent: number | null;
  isCharging: boolean;
}

export interface BrowserTab {
  tabId: number;
  windowId: number;
  title: string;
  url: string;
  favIconUrl: string;
  audible: boolean;
  active: boolean;
}

export interface ClipboardItem {
  id: number;
  text: string;
  copiedAtMs: number;
}

export interface IslandPayload {
  mediaSessions: MediaInfo[];
  notifications: NotificationsSnapshot;
  clipboardItems: ClipboardItem[];
  downloads: DownloadItem[];
  totalDownloadMbps: number;
  stats: SystemStats | null;
  browserConnected: boolean;
  browserDownloadsEnabled?: boolean;
  browserTabs: BrowserTab[];
  inOtherApp: boolean;
}

export type UiTheme = "black-glass" | "classic";

export interface AppSettings {
  posX: number | null;
  posY: number | null;
  excludedApps: string[];
  hideInFullscreen: boolean;
  enableTimerWidget: boolean;
  enableStatsWidget: boolean;
  enableClipboardWidget: boolean;
  launchAtStartup: boolean;
  idleOpacity: number;
  planetRotationSpeed: number;
  ringTiltDeg: number;
  uiTheme: UiTheme;
}
