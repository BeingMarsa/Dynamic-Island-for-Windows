import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AnimatePresence, motion } from "framer-motion";
import { GripHorizontal, RotateCcw, Settings as SettingsIcon, X } from "lucide-react";
import { IdleCard, QuickJumpCard } from "./components/IdleCard";
import { CompactMediaCard } from "./components/CompactMediaCard";
import { MediaCard } from "./components/MediaCard";
import { ClipboardCard } from "./components/ClipboardCard";
import { DownloadsCard } from "./components/DownloadsCard";
import { HardwareCard } from "./components/HardwareCard";
import { DeveloperCredit } from "./components/DeveloperCredit";
import {
  AppSettings,
  BrowserTab,
  IslandPayload,
  MediaInfo,
  NotificationItem,
  UiTheme,
} from "./types";

type CardId = QuickJumpCard;

const SIZE_IDLE = { width: 397, height: 68 };
const SIZE_COMPACT_MEDIA = { width: 363, height: 57 };
const SIZE_EXPANDED_STD = { width: 394, height: 136 };
const SIZE_EXPANDED_CLIPBOARD = { width: 394, height: 193 };
const SIZE_SETTINGS = { width: 394, height: 266 };

const DEFAULT_SETTINGS: AppSettings = {
  posX: null,
  posY: null,
  excludedApps: ["vlc.exe"],
  hideInFullscreen: true,
  enableTimerWidget: true,
  enableStatsWidget: true,
  enableClipboardWidget: true,
  launchAtStartup: false,
    idleOpacity: 0.48,
  planetRotationSpeed: 1.0,
  ringTiltDeg: -38,
  uiTheme: "black-glass",
};

function matchTabForMedia(
  media: MediaInfo,
  tabs: BrowserTab[]
): BrowserTab | undefined {
  if (!media.isBrowser || tabs.length === 0) return undefined;
  const titleNeedle = media.title.toLowerCase();
  const artistNeedle = media.artist.toLowerCase();
  return (
    tabs.find((t) => {
      const tt = t.title.toLowerCase();
      return (
        (titleNeedle && (tt.includes(titleNeedle) || titleNeedle.includes(tt))) ||
        (artistNeedle && tt.includes(artistNeedle))
      );
    }) ?? tabs.find((t) => t.audible)
  );
}

const CARD_LABELS: Record<CardId, string> = {
  media: "Media",
  clipboard: "Clipboard",
  downloads: "Downloads",
  hardware: "Hardware Monitor",
};

export default function App() {
  const [expanded, setExpanded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [excludedInput, setExcludedInput] = useState("vlc.exe");
  const [payload, setPayload] = useState<IslandPayload>({
    mediaSessions: [],
    notifications: { accessStatus: "Unspecified", items: [] },
    clipboardItems: [],
    downloads: [],
    totalDownloadMbps: 0,
    stats: null,
    browserConnected: false,
    browserDownloadsEnabled: false,
    browserTabs: [],
    inOtherApp: false,
  });

  // Remembered / pinned card across hover-leave and re-hover until user changes it or restarts
  const [pinnedCard, setPinnedCard] = useState<CardId | null>(null);
  const [activeMediaSessionIdx, setActiveMediaSessionIdx] = useState(0);

  // Brief grace period after a download finishes so user sees "Done" before Downloads hides
  const [downloadGraceUntil, setDownloadGraceUntil] = useState(0);

  // One-shot Notification Banner for Idle View
  const [activeToast, setActiveToast] = useState<NotificationItem | null>(null);
  const seenNotifIdsRef = useRef<Set<number>>(new Set());
  const initialNotifLoadRef = useRef(true);
  const toastTimerRef = useRef<number | null>(null);

  const hoverTimerRef = useRef<number | null>(null);
  const collapseTimerRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const lastWheelAtRef = useRef(0);
  const lastSentSizeRef = useRef<{ width: number; height: number } | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    invoke<AppSettings>("get_settings")
      .then((s) => {
        setSettings({
          ...s,
          uiTheme: s.uiTheme === "classic" ? "classic" : "black-glass",
        });
        setExcludedInput(s.excludedApps.join(", "));
      })
      .catch(() => {});

    const unlistenState = listen<IslandPayload>("island://state", (event) => {
      const next = event.payload;
      setPayload(next);

      if (next.downloads.some((d) => d.state === "in_progress")) {
        setDownloadGraceUntil(Date.now() + 4500);
      }

      const items = next.notifications.items;
      if (initialNotifLoadRef.current) {
        items.forEach((n) => seenNotifIdsRef.current.add(n.id));
        initialNotifLoadRef.current = false;
      } else {
        const newest = items.find((n) => !seenNotifIdsRef.current.has(n.id));
        items.forEach((n) => seenNotifIdsRef.current.add(n.id));
        if (newest) {
          setActiveToast(newest);
          if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
          toastTimerRef.current = window.setTimeout(() => {
            setActiveToast(null);
            toastTimerRef.current = null;
          }, 4000);
        }
      }
    });

    const unlistenSettings = listen("island://open-settings", () => {
      setSettingsOpen(true);
      setExpanded(true);
    });

    const unlistenSettingsUpdated = listen<AppSettings>(
      "island://settings-updated",
      (event) => {
        const s = event.payload;
        setSettings({
          ...s,
          uiTheme: s.uiTheme === "classic" ? "classic" : "black-glass",
        });
      }
    );

    return () => {
      unlistenState.then((fn) => fn());
      unlistenSettings.then((fn) => fn());
      unlistenSettingsUpdated.then((fn) => fn());
    };
  }, []);

  const hasMedia = payload.mediaSessions.length > 0;
  const hasActiveDownload = useMemo(() => {
    if (payload.downloads.some((d) => d.state === "in_progress")) return true;
    return payload.downloads.length > 0 && Date.now() < downloadGraceUntil;
  }, [payload.downloads, downloadGraceUntil]);

  // Build ordered list of currently available cards (Clipboard always present)
  const availableCards = useMemo<CardId[]>(() => {
    const cards: CardId[] = [];
    if (hasMedia) cards.push("media");
    cards.push("clipboard");
    if (hasActiveDownload) cards.push("downloads");
    if (settings.enableStatsWidget) cards.push("hardware");
    return cards;
  }, [hasMedia, hasActiveDownload, settings.enableStatsWidget]);

  // Resolve which expanded card should be shown right now
  const activeCard: CardId = useMemo(() => {
    if (pinnedCard && availableCards.includes(pinnedCard)) {
      return pinnedCard;
    }
    return availableCards[0] ?? "clipboard";
  }, [pinnedCard, availableCards]);

  // Clamp media session index when sessions change
  useEffect(() => {
    if (activeMediaSessionIdx >= payload.mediaSessions.length) {
      setActiveMediaSessionIdx(0);
    }
  }, [payload.mediaSessions.length, activeMediaSessionIdx]);

  // Synchronize native window size with current view state
  const targetSize = useMemo(() => {
    if (settingsOpen) return SIZE_SETTINGS;
    if (expanded) {
      return activeCard === "clipboard"
        ? SIZE_EXPANDED_CLIPBOARD
        : SIZE_EXPANDED_STD;
    }
    if (hasMedia && !activeToast) {
      return SIZE_COMPACT_MEDIA;
    }
    return SIZE_IDLE;
  }, [settingsOpen, expanded, activeCard, hasMedia, activeToast]);

  useEffect(() => {
    const prev = lastSentSizeRef.current;
    if (
      prev &&
      prev.width === targetSize.width &&
      prev.height === targetSize.height
    ) {
      return;
    }
    lastSentSizeRef.current = targetSize;
    invoke("resize_island", {
      width: targetSize.width,
      height: targetSize.height,
    }).catch(() => {});
  }, [targetSize]);

  const handleMouseEnter = () => {
    setIsHovered(true);
    if (collapseTimerRef.current) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    if (!expanded && !isDraggingRef.current) {
      hoverTimerRef.current = window.setTimeout(() => {
        setExpanded(true);
      }, 110);
    }
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (!isDraggingRef.current) {
      collapseTimerRef.current = window.setTimeout(() => {
        setSettingsOpen(false);
        setExpanded(false);
      }, 180);
    }
  };

  const handleJumpToCard = useCallback((card: CardId) => {
    if (collapseTimerRef.current) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setSettingsOpen(false);
    setPinnedCard(card);
    setExpanded(true);
  }, []);

  // Scroll between cards only when cursor is >= 30% down from the top edge
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (settingsOpen) return;
    if (Math.abs(e.deltaY) < 4) return;

    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.height <= 0) return;
    const relY = (e.clientY - rect.top) / rect.height;
    if (relY < 0.3) return;

    const nowMs = Date.now();
    if (nowMs - lastWheelAtRef.current < 240) return;
    lastWheelAtRef.current = nowMs;

    if (!expanded) {
      // Scrolling from Idle / Compact opens the next card cleanly
      const idx = availableCards.indexOf(activeCard);
      const nextCard =
        e.deltaY > 0
          ? availableCards[(idx + 1) % availableCards.length]
          : activeCard;
      setPinnedCard(nextCard);
      setExpanded(true);
      return;
    }

    if (availableCards.length <= 1) return;
    const curIdx = availableCards.indexOf(activeCard);
    const delta = e.deltaY > 0 ? 1 : -1;
    const nextIdx =
      (curIdx + delta + availableCards.length) % availableCards.length;
    setPinnedCard(availableCards[nextIdx]);
  };

  const handleDragStart = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest("button") ||
      target.closest("input") ||
      target.closest("[data-no-drag='true']")
    ) {
      return;
    }

    const startX = e.clientX;
    const startY = e.clientY;
    let started = false;

    const cleanup = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    const onMove = (ev: MouseEvent) => {
      if (started) return;
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
      started = true;
      cleanup();

      if (hoverTimerRef.current) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      isDraggingRef.current = true;

      getCurrentWindow()
        .startDragging()
        .catch(() => {})
        .finally(() => {
          window.setTimeout(() => {
            isDraggingRef.current = false;
            invoke("save_current_position").catch(() => {});
          }, 250);
        });
    };

    const onUp = () => {
      cleanup();
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const saveSettingsUpdate = (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    invoke("update_settings", { newSettings: next }).catch(() => {});
  };

  const handleFocusMedia = (m: MediaInfo) => {
    invoke("focus_source", {
      appId: m.sourceAppId,
      appName: m.sourceAppName,
      titleHint: m.title,
      bodyHint: m.artist,
      isBrowser: m.isBrowser,
    }).catch(() => {});
  };

  const handleNotificationClick = (item: NotificationItem) => {
    invoke("focus_source", {
      appId: item.appId,
      appName: item.appName,
      titleHint: item.title,
      bodyHint: item.body,
      isBrowser: item.isBrowser,
    }).catch(() => {});
    setActiveToast(null);
  };

  const primaryMedia = payload.mediaSessions[0] ?? null;
  const primaryMatchedTab = useMemo(
    () =>
      primaryMedia ? matchTabForMedia(primaryMedia, payload.browserTabs) : undefined,
    [primaryMedia, payload.browserTabs]
  );

  const activeMedia =
    payload.mediaSessions[activeMediaSessionIdx] ?? payload.mediaSessions[0];
  const activeMediaMatchedTab = useMemo(
    () =>
      activeMedia ? matchTabForMedia(activeMedia, payload.browserTabs) : undefined,
    [activeMedia, payload.browserTabs]
  );

  const activeTheme: UiTheme =
    settings.uiTheme === "classic" ? "classic" : "black-glass";

  // Lower visibility when working inside another app
  const shellOpacity =
    expanded || isHovered || settingsOpen || activeToast
      ? 1
      : payload.inOtherApp
      ? settings.idleOpacity
      : Math.max(settings.idleOpacity, 0.88);

  return (
    <div
      className="island-viewport"
      data-theme={activeTheme}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onWheel={handleWheel}
      onContextMenu={(e) => {
        e.preventDefault();
        setSettingsOpen((prev) => !prev);
        setExpanded(true);
      }}
    >
      <motion.div
        className="island-shell"
        initial={false}
        animate={{
          width: targetSize.width,
          height: targetSize.height,
          opacity: shellOpacity,
        }}
        transition={{
          type: "spring",
          stiffness: 350,
          damping: 32,
          mass: 0.82,
          opacity: { duration: 0.24, ease: "easeOut" },
        }}
      >
        <AnimatePresence mode="wait" initial={false}>
          {settingsOpen ? (
            <motion.div
              key="settings-panel"
              className="settings-panel"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
            >
              <div className="settings-header">
                <div className="settings-title" onMouseDown={handleDragStart}>
                  <GripHorizontal size={13} color="#94a3b8" />
                  <SettingsIcon size={13} color="#00e4e0" />
                  <span>Island Settings</span>
                </div>
                <button
                  type="button"
                  className="small-btn"
                  onClick={() => setSettingsOpen(false)}
                >
                  <X size={11} />
                </button>
              </div>

              <div className="settings-body">
                <div className="setting-row">
                  <span>UI Theme</span>
                  <div className="theme-segmented" role="group" aria-label="UI Theme">
                    <button
                      type="button"
                      className={`theme-seg-btn ${
                        activeTheme === "black-glass" ? "active" : ""
                      }`}
                      onClick={() => saveSettingsUpdate({ uiTheme: "black-glass" })}
                    >
                      Black Glass
                    </button>
                    <button
                      type="button"
                      className={`theme-seg-btn ${
                        activeTheme === "classic" ? "active" : ""
                      }`}
                      onClick={() => saveSettingsUpdate({ uiTheme: "classic" })}
                    >
                      Classic
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <span>
                    In-app opacity ({Math.round(settings.idleOpacity * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.05}
                    value={settings.idleOpacity}
                    onChange={(e) =>
                      saveSettingsUpdate({
                        idleOpacity: parseFloat(e.target.value),
                      })
                    }
                    style={{ width: 95 }}
                  />
                </div>

                <div className="setting-row">
                  <span>
                    Planet rotation speed (
                    {(settings.planetRotationSpeed ?? 1).toFixed(1)}x)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    step={0.1}
                    value={settings.planetRotationSpeed ?? 1}
                    onChange={(e) =>
                      saveSettingsUpdate({
                        planetRotationSpeed: parseFloat(e.target.value),
                      })
                    }
                    style={{ width: 95 }}
                  />
                </div>

                <div className="setting-row">
                  <span>Ring tilt ({settings.ringTiltDeg ?? -38}°)</span>
                  <input
                    type="range"
                    min={-65}
                    max={65}
                    step={1}
                    value={settings.ringTiltDeg ?? -38}
                    onChange={(e) =>
                      saveSettingsUpdate({
                        ringTiltDeg: parseInt(e.target.value, 10),
                      })
                    }
                    style={{ width: 95 }}
                  />
                </div>

                <div className="setting-row">
                  <span>Hide in Fullscreen</span>
                  <button
                    type="button"
                    className={`toggle-switch ${
                      settings.hideInFullscreen ? "on" : ""
                    }`}
                    onClick={() =>
                      saveSettingsUpdate({
                        hideInFullscreen: !settings.hideInFullscreen,
                      })
                    }
                  >
                    <span className="toggle-knob" />
                  </button>
                </div>

                <div className="setting-row">
                  <span>Hardware Monitor Card</span>
                  <button
                    type="button"
                    className={`toggle-switch ${
                      settings.enableStatsWidget ? "on" : ""
                    }`}
                    onClick={() =>
                      saveSettingsUpdate({
                        enableStatsWidget: !settings.enableStatsWidget,
                      })
                    }
                  >
                    <span className="toggle-knob" />
                  </button>
                </div>

                <div className="setting-row">
                  <span>Launch at Windows Startup</span>
                  <button
                    type="button"
                    className={`toggle-switch ${
                      settings.launchAtStartup ? "on" : ""
                    }`}
                    onClick={() =>
                      saveSettingsUpdate({
                        launchAtStartup: !settings.launchAtStartup,
                      })
                    }
                  >
                    <span className="toggle-knob" />
                  </button>
                </div>

                <div
                  className="setting-row"
                  style={{ flexDirection: "column", alignItems: "stretch" }}
                >
                  <span>Auto-hide apps (comma-separated):</span>
                  <div style={{ display: "flex", gap: 5 }}>
                    <input
                      className="input-dark"
                      value={excludedInput}
                      onChange={(e) => setExcludedInput(e.target.value)}
                      placeholder="vlc.exe"
                    />
                    <button
                      type="button"
                      className="small-btn"
                      onClick={() =>
                        saveSettingsUpdate({
                          excludedApps: excludedInput
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                    >
                      Save
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <span>
                    Extension:{" "}
                    <strong
                      style={{
                        color: payload.browserConnected ? "#4ade80" : "#facc15",
                      }}
                    >
                      {payload.browserConnected
                        ? payload.browserDownloadsEnabled
                          ? "Connected"
                          : "Reload Ext"
                        : "Waiting"}
                    </strong>
                  </span>
                  <div style={{ display: "flex", gap: 5 }}>
                    <button
                      type="button"
                      className="small-btn"
                      onClick={() => invoke("open_notification_settings")}
                    >
                      Notif Access
                    </button>
                    <button
                      type="button"
                      className="small-btn"
                      onClick={() => invoke("reset_position")}
                    >
                      <RotateCcw size={10} />
                      Reset Pos
                    </button>
                  </div>
                </div>
              </div>

              <DeveloperCredit />
            </motion.div>
          ) : !expanded ? (
            hasMedia && primaryMedia && !activeToast ? (
              <motion.div
                key="compact-media"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
              >
                <CompactMediaCard
                  media={primaryMedia}
                  matchedTab={primaryMatchedTab}
                  sessionCount={payload.mediaSessions.length}
                  theme={activeTheme}
                  onDragStart={handleDragStart}
                  onTogglePlay={(m) =>
                    invoke("media_action", {
                      action: "toggle",
                      sourceAppId: m.sourceAppId,
                    })
                  }
                  onFocusMedia={handleFocusMedia}
                />
              </motion.div>
            ) : (
              <motion.div
                key="idle"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
              >
                <IdleCard
                  now={now}
                  hasMedia={hasMedia}
                  hasDownloads={hasActiveDownload}
                  clipboardCount={payload.clipboardItems.length}
                  planetRotationSpeed={settings.planetRotationSpeed}
                  ringTiltDeg={settings.ringTiltDeg}
                  theme={activeTheme}
                  activeToast={activeToast}
                  onNotificationClick={handleNotificationClick}
                  onDismissToast={() => setActiveToast(null)}
                  onJumpToCard={handleJumpToCard}
                  onDragStart={handleDragStart}
                />
              </motion.div>
            )
          ) : (
            <motion.div
              key={`card-${activeCard}`}
              style={{ position: "relative", width: "100%", height: "100%" }}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              onMouseDown={handleDragStart}
            >
              {activeCard === "media" && (
                <MediaCard
                  sessions={payload.mediaSessions}
                  browserTabs={payload.browserTabs}
                  matchedTab={activeMediaMatchedTab}
                  activeIndex={activeMediaSessionIdx}
                  theme={activeTheme}
                  onSelectSession={setActiveMediaSessionIdx}
                  onFocusMedia={handleFocusMedia}
                  onMediaAction={(m, action) =>
                    invoke("media_action", {
                      action,
                      sourceAppId: m.sourceAppId,
                    })
                  }
                  onSeek={(m, newPosSec) =>
                    invoke("seek_media", {
                      positionSec: newPosSec,
                      sourceAppId: m.sourceAppId,
                    })
                  }
                  onVolumeChange={(m, volume) =>
                    invoke("set_media_volume", {
                      volume,
                      sourceAppId: m.sourceAppId,
                    })
                  }
                  onDragStart={handleDragStart}
                />
              )}

              {activeCard === "clipboard" && (
                <ClipboardCard
                  items={payload.clipboardItems}
                  theme={activeTheme}
                  onCopyItem={(id) =>
                    invoke<boolean>("copy_clipboard_item", { id })
                  }
                  onDeleteItem={(id) =>
                    invoke("delete_clipboard_item", { id })
                  }
                  onClearAll={() => invoke("clear_clipboard_history")}
                  onDragStart={handleDragStart}
                />
              )}

              {activeCard === "downloads" && (
                <DownloadsCard
                  downloads={payload.downloads}
                  totalDownloadMbps={payload.totalDownloadMbps}
                  browserConnected={payload.browserConnected}
                  browserDownloadsEnabled={payload.browserDownloadsEnabled}
                  theme={activeTheme}
                  onOpenDownloads={() => invoke("open_downloads")}
                />
              )}

              {activeCard === "hardware" && (
                <HardwareCard stats={payload.stats} theme={activeTheme} />
              )}

              {/* Figma Side Bar Indicator (4 dots / active pill) */}
              <div className="island-sidebar" data-no-drag="true">
                {availableCards.map((cid) => (
                  <button
                    key={cid}
                    type="button"
                    aria-label={CARD_LABELS[cid]}
                    title={CARD_LABELS[cid]}
                    className={`sidebar-dot ${activeCard === cid ? "active" : ""}`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleJumpToCard(cid);
                    }}
                  />
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
