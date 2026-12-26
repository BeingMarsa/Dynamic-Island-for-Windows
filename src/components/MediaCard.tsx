import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Globe, Music } from "lucide-react";
import { BrowserTab, MediaInfo, UiTheme } from "../types";
import {
  BLACK_GLASS_PILL,
  BLACK_GLASS_SHEEN,
  BLACK_GLASS_SHELL,
  isBlackGlass,
} from "../theme";

const prevIconUrl = new URL("../assets/figma/prev.svg", import.meta.url).href;
const playPauseIconUrl = new URL("../assets/figma/play_pause.svg", import.meta.url).href;
const nextIconUrl = new URL("../assets/figma/next.svg", import.meta.url).href;
const volLowIconUrl = new URL("../assets/figma/vol_low.svg", import.meta.url).href;
const volMedIconUrl = new URL("../assets/figma/vol_med.svg", import.meta.url).href;
const volHighIconUrl = new URL("../assets/figma/vol_high.svg", import.meta.url).href;

export interface MediaCardProps {
  sessions: MediaInfo[];
  browserTabs?: BrowserTab[];
  matchedTab?: BrowserTab;
  activeIndex?: number;
  theme?: UiTheme;
  onSelectSession?: (index: number) => void;
  onFocusMedia: (media: MediaInfo) => void;
  onMediaAction: (media: MediaInfo, action: "prev" | "toggle" | "next") => void;
  onSeek: (media: MediaInfo, newPosSec: number) => void;
  onVolumeChange: (media: MediaInfo, volume: number) => void;
  onDragStart?: (e: React.MouseEvent) => void;
}

// Heights matching src/assets/figma/wave.svg (13 rounded bars)
const WAVE_BASE_HEIGHTS = [15.5, 25, 21, 12, 8, 16, 22, 14, 25, 16, 22, 8, 14];

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function formatTime(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 0) return "0:00";
  const rounded = Math.floor(totalSec);
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function findMatchedTab(media: MediaInfo, tabs: BrowserTab[]): BrowserTab | undefined {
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

function MutedSpeakerIcon() {
  return (
    <svg
      width="17.5"
      height="16"
      viewBox="0 0 17.5 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: "block" }}
    >
      <path
        d="M3.61339 5H1.5C0.947715 5 0.5 5.44772 0.5 6V10C0.5 10.5523 0.947715 11 1.5 11H3.61339C3.86216 11 4.10199 11.0927 4.28607 11.2601L7.82733 14.4794C8.4697 15.0634 9.5 14.6076 9.5 13.7394V2.26055C9.5 1.39241 8.4697 0.936637 7.82733 1.52061L4.28607 4.73994C4.10199 4.90728 3.86216 5 3.61339 5Z"
        fill="#D0E3E0"
        fillOpacity="0.65"
        stroke="#D0E3E0"
        strokeOpacity="0.65"
      />
      <path
        d="M12 5.5L16 9.5M16 5.5L12 9.5"
        stroke="#D0E3E0"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PlayCircleIcon() {
  return (
    <svg
      width="25"
      height="25"
      viewBox="0 0 25 25"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: "block" }}
    >
      <circle cx="12.5" cy="12.5" r="12.5" fill="#819196" />
      <path
        d="M10.1 7.6C9.433 7.215 8.6 7.696 8.6 8.466V16.534C8.6 17.304 9.433 17.785 10.1 17.4L17.1 13.366C17.767 12.981 17.767 12.019 17.1 11.634L10.1 7.6Z"
        fill="#FDFDFD"
      />
    </svg>
  );
}

export function MediaCard({
  sessions,
  browserTabs = [],
  matchedTab: matchedTabProp,
  activeIndex: controlledIndex,
  theme = "black-glass",
  onSelectSession,
  onFocusMedia,
  onMediaAction,
  onSeek,
  onVolumeChange,
  onDragStart,
}: MediaCardProps) {
  const glass = isBlackGlass(theme);
  const [internalIndex, setInternalIndex] = useState(0);
  const [faviconError, setFaviconError] = useState(false);

  // Seek scrub preview state
  const [isSeeking, setIsSeeking] = useState(false);
  const [scrubSec, setScrubSec] = useState<number | null>(null);
  const seekTrackRef = useRef<HTMLDivElement | null>(null);
  const lastSeekEmitRef = useRef(0);

  // Volume drag preview & mute restore state
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const lastNonZeroVolRef = useRef(0.6);

  // Waveform animation phase when playing
  const [wavePhase, setWavePhase] = useState(0);

  const safeIndex =
    sessions.length === 0
      ? 0
      : Math.max(0, Math.min(controlledIndex ?? internalIndex, sessions.length - 1));

  const media = sessions[safeIndex] ?? null;

  useEffect(() => {
    setFaviconError(false);
    setScrubSec(null);
    setIsSeeking(false);
    setDragVolume(null);
  }, [media?.sourceAppId, media?.title]);

  const effectiveVolume = useMemo(() => {
    if (!media) return 0;
    const raw = dragVolume ?? media.volume;
    return clamp01(Number.isFinite(raw) ? raw : 1);
  }, [dragVolume, media]);

  useEffect(() => {
    if (effectiveVolume > 0.02) {
      lastNonZeroVolRef.current = effectiveVolume;
    }
  }, [effectiveVolume]);

  useEffect(() => {
    if (!media?.isPlaying) return;
    let rafId = 0;
    let lastTime = performance.now();
    const tick = (now: number) => {
      if (now - lastTime >= 32) {
        lastTime = now;
        setWavePhase(now * 0.001);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [media?.isPlaying]);

  const matchedTab = useMemo(() => {
    if (!media) return undefined;
    return matchedTabProp ?? findMatchedTab(media, browserTabs);
  }, [matchedTabProp, media, browserTabs]);

  const switchSession = (delta: number) => {
    if (sessions.length <= 1) return;
    const next = (safeIndex + delta + sessions.length) % sessions.length;
    if (onSelectSession) {
      onSelectSession(next);
    } else {
      setInternalIndex(next);
    }
  };

  const stopAll = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  if (!media || !media.hasMedia) {
    return (
      <div
        onMouseDown={onDragStart}
        style={{
          width: 394,
          height: 136,
          borderRadius: 23,
          position: "relative",
          overflow: "hidden",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 10,
          background:
            "linear-gradient(180deg, rgba(10,12,18,0.28) 0%, rgba(8,10,16,0.46) 100%), conic-gradient(from 210deg at 52% 48%, rgba(15,149,152,0.92) 0deg, rgb(200,100,100) 125deg, rgb(50,52,203) 245deg, rgba(15,149,152,0.92) 360deg)",
          border: "1px solid rgba(255, 255, 255, 0.14)",
          boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.18)",
          color: "rgba(255, 255, 255, 0.78)",
          fontSize: 12,
          fontWeight: 500,
        }}
      >
        <Music size={16} color="#D0E3E0" />
        <span>No active media playing</span>
      </div>
    );
  }

  const durationSec =
    Number.isFinite(media.durationSec) && media.durationSec > 0 ? media.durationSec : 0;
  const rawPosSec = Number.isFinite(media.positionSec) ? Math.max(0, media.positionSec) : 0;
  const displayPosSec =
    scrubSec !== null
      ? scrubSec
      : durationSec > 0
      ? Math.min(durationSec, rawPosSec)
      : rawPosSec;
  const progressRatio = durationSec > 0 ? clamp01(displayPosSec / durationSec) : 0;

  const audioPeak = clamp01(Number.isFinite(media.audioPeak) ? media.audioPeak : 0);
  const perceptualVol =
    effectiveVolume <= 0.01 ? 0 : Math.pow(effectiveVolume, 0.55);
  const perceptualPeak = Math.pow(audioPeak, 0.42);
  const reactiveFactor = media.isPlaying
    ? effectiveVolume <= 0.01
      ? 0.06
      : clamp01(perceptualVol * (0.62 + 0.48 * perceptualPeak))
    : 0;

  const computeSeekPos = (clientX: number): number => {
    const el = seekTrackRef.current;
    if (!el || durationSec <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = clamp01((clientX - rect.left) / Math.max(1, rect.width));
    return ratio * durationSec;
  };

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (durationSec <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsSeeking(true);
    const nextPos = computeSeekPos(e.clientX);
    setScrubSec(nextPos);
    lastSeekEmitRef.current = performance.now();
    onSeek(media, nextPos);
  };

  const handleSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!isSeeking || durationSec <= 0) return;
    const nextPos = computeSeekPos(e.clientX);
    setScrubSec(nextPos);
    const now = performance.now();
    if (now - lastSeekEmitRef.current >= 90) {
      lastSeekEmitRef.current = now;
      onSeek(media, nextPos);
    }
  };

  const handleSeekPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!isSeeking) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const finalPos = computeSeekPos(e.clientX);
    setIsSeeking(false);
    setScrubSec(null);
    if (durationSec > 0) {
      onSeek(media, finalPos);
    }
  };

  const handleVolumeSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const val = clamp01(parseFloat(e.target.value));
    setDragVolume(val);
    onVolumeChange(media, val);
  };

  const handleToggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextVol = effectiveVolume > 0.01 ? 0 : Math.max(0.2, lastNonZeroVolRef.current);
    setDragVolume(nextVol);
    onVolumeChange(media, nextVol);
  };

  const speakerLevel: "mute" | "low" | "med" | "high" =
    effectiveVolume <= 0.01
      ? "mute"
      : effectiveVolume <= 0.35
      ? "low"
      : effectiveVolume <= 0.7
      ? "med"
      : "high";

  const speakerUrl =
    speakerLevel === "low"
      ? volLowIconUrl
      : speakerLevel === "med"
      ? volMedIconUrl
      : volHighIconUrl;

  const waveHeightScale = sessions.length > 1 ? 0.76 : 1;

  return (
    <motion.div
      role="button"
      tabIndex={0}
      onClick={() => onFocusMedia(media)}
      onMouseDown={onDragStart}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onFocusMedia(media);
        }
      }}
      title="Click card to focus media app or browser tab"
      whileTap={{ scale: 0.992 }}
      style={{
        width: 394,
        height: 136,
        borderRadius: 23,
        position: "relative",
        overflow: "hidden",
        boxSizing: "border-box",
        padding: "12px 16px 11px 16px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        cursor: "pointer",
        ...(glass
          ? BLACK_GLASS_SHELL
          : {
              background: [
                "linear-gradient(180deg, rgba(10, 12, 18, 0.22) 0%, rgba(8, 10, 16, 0.44) 100%)",
                "radial-gradient(circle at 14% 20%, rgba(15, 149, 152, 0.52), transparent 55%)",
                "radial-gradient(circle at 52% 86%, rgba(200, 100, 100, 0.45), transparent 58%)",
                "radial-gradient(circle at 90% 24%, rgba(50, 52, 203, 0.58), transparent 55%)",
                "conic-gradient(from 210deg at 52% 48%, rgba(15, 149, 152, 0.95) 0deg, rgb(200, 100, 100) 128deg, rgb(50, 52, 203) 248deg, rgba(15, 149, 152, 0.95) 360deg)",
              ].join(", "),
              border: "1px solid rgba(255, 255, 255, 0.16)",
              boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.2)",
            }),
      }}
    >
      {glass && <div aria-hidden="true" style={{ ...BLACK_GLASS_SHEEN, zIndex: 0 }} />}
      {glass && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 0,
            pointerEvents: "none",
            background: [
              "radial-gradient(circle at 14% 22%, rgba(56, 189, 248, 0.12), transparent 50%)",
              "radial-gradient(circle at 86% 80%, rgba(255, 255, 255, 0.05), transparent 54%)",
            ].join(", "),
          }}
        />
      )}
      {/* Top Row: Album Art + Track Metadata + Session Switcher + Reactive Waveform */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          minHeight: 52,
          position: "relative",
          zIndex: 1,
        }}
      >
        {/* Top-Left: Art + Metadata */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 11,
            minWidth: 0,
            flex: 1,
          }}
        >
          <div
            style={{
              position: "relative",
              width: 52,
              height: 52,
              flexShrink: 0,
            }}
          >
            {media.thumbnailDataUrl ? (
              <img
                src={media.thumbnailDataUrl}
                alt={media.title || "Album Art"}
                draggable={false}
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 11,
                  objectFit: "cover",
                  display: "block",
                  border: "1px solid rgba(255, 255, 255, 0.18)",
                  boxShadow: "0 4px 12px rgba(0, 0, 0, 0.36)",
                }}
              />
            ) : (
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 11,
                  background: "rgba(15, 23, 42, 0.55)",
                  border: "1px solid rgba(255, 255, 255, 0.18)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 4px 12px rgba(0, 0, 0, 0.3)",
                }}
              >
                <Music size={20} color="#D0E3E0" />
              </div>
            )}

            {/* Website favicon badge or Globe for browser sessions */}
            {matchedTab?.favIconUrl && !faviconError ? (
              <img
                src={matchedTab.favIconUrl}
                alt="Site icon"
                draggable={false}
                onError={() => setFaviconError(true)}
                style={{
                  position: "absolute",
                  right: -4,
                  bottom: -4,
                  width: 18,
                  height: 18,
                  borderRadius: 6,
                  background: "#0f172a",
                  border: "1.5px solid rgba(255, 255, 255, 0.3)",
                  objectFit: "cover",
                  padding: 1,
                }}
              />
            ) : media.isBrowser ? (
              <div
                style={{
                  position: "absolute",
                  right: -4,
                  bottom: -4,
                  width: 18,
                  height: 18,
                  borderRadius: 6,
                  background: "#0f172a",
                  border: "1.5px solid rgba(255, 255, 255, 0.3)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Globe size={11} color="#7CC4DA" />
              </div>
            ) : null}
          </div>

          <div
            style={{
              minWidth: 0,
              flex: 1,
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                fontFamily: "'Mansalva', cursive, sans-serif",
                fontSize: 24,
                lineHeight: 1.08,
                color: "#ffffff",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                textShadow: "0 1px 4px rgba(0, 0, 0, 0.35)",
              }}
              title={media.title}
            >
              {media.title || "Unknown Track"}
            </div>
            <div
              style={{
                fontSize: 10,
                lineHeight: 1.25,
                fontWeight: 500,
                color: "rgba(255, 255, 255, 0.88)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                marginTop: 2,
              }}
              title={media.artist}
            >
              {media.artist || "Unknown Artist"}
            </div>
            <div
              style={{
                fontSize: 8,
                lineHeight: 1.2,
                fontWeight: 600,
                letterSpacing: "0.03em",
                color: "rgba(208, 227, 224, 0.84)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                marginTop: 2,
              }}
            >
              {media.sourceAppName || (media.isBrowser ? "Browser" : "Media Player")}
            </div>
          </div>
        </div>

        {/* Top-Right: Optional Session Switcher + Audio-Reactive Waveform */}
        <div
          style={{
            flexShrink: 0,
            height: 52,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-end",
            justifyContent: sessions.length > 1 ? "space-between" : "center",
          }}
        >
          {sessions.length > 1 && (
            <div
              onClick={stopAll}
              onMouseDown={stopAll}
              onPointerDown={stopAll}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                ...(glass
                  ? BLACK_GLASS_PILL
                  : {
                      background: "rgba(10, 14, 22, 0.45)",
                      border: "1px solid rgba(255, 255, 255, 0.18)",
                    }),
                borderRadius: 999,
                padding: "1px 5px",
                height: 17,
              }}
            >
              <button
                type="button"
                aria-label="Previous media session"
                onClick={(e) => {
                  e.stopPropagation();
                  switchSession(-1);
                }}
                onMouseDown={stopAll}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "#e2e8f0",
                  padding: 0,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                }}
              >
                <ChevronLeft size={11} />
              </button>
              <span
                style={{
                  fontSize: 9,
                  fontWeight: 700,
                  color: "#f8fafc",
                  fontVariantNumeric: "tabular-nums",
                  lineHeight: 1,
                }}
              >
                {safeIndex + 1}/{sessions.length}
              </span>
              <button
                type="button"
                aria-label="Next media session"
                onClick={(e) => {
                  e.stopPropagation();
                  switchSession(1);
                }}
                onMouseDown={stopAll}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "#e2e8f0",
                  padding: 0,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                }}
              >
                <ChevronRight size={11} />
              </button>
            </div>
          )}

          {/* Audio-reactive waveform matching wave.svg */}
          <div
            aria-hidden="true"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: 3,
              height: Math.round(30 * waveHeightScale),
              opacity: media.isPlaying ? 0.96 : 0.45,
              transition: "opacity 0.2s ease",
            }}
          >
            {WAVE_BASE_HEIGHTS.map((baseH, idx) => {
              const t = wavePhase;
              const harmonic =
                0.5 +
                0.5 *
                  Math.sin(t * (7.6 + idx * 1.1) + idx * 1.38) *
                  Math.cos(t * 3.5 - idx * 0.82);
              const pulse = 0.5 + 0.5 * Math.sin(t * 11.2 - idx * 1.05);
              const shimmer = media.isPlaying
                ? 0.16 + 0.96 * (0.62 * harmonic + 0.38 * pulse)
                : 1;
              const beatMod = media.isPlaying
                ? 0.86 + 0.32 * Math.sin(t * 7.0)
                : 1;
              const scaledBase = (0.45 * baseH + 0.55 * 26) * waveHeightScale;
              const maxH = 29 * waveHeightScale;
              const targetH = media.isPlaying
                ? Math.min(
                    maxH,
                    Math.max(
                      3.5,
                      3 + scaledBase * (0.08 + 1.02 * reactiveFactor) * shimmer * beatMod
                    )
                  )
                : Math.max(3, baseH * waveHeightScale * 0.26);
              return (
                <span
                  key={idx}
                  style={{
                    width: 3,
                    height: `${targetH.toFixed(1)}px`,
                    borderRadius: 999,
                    background: "#D9DBCF",
                    display: "block",
                    transition: "height 38ms ease-out",
                  }}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* Middle Row: Interactive Seek / Progress Slider */}
      <div
        onClick={stopAll}
        onMouseDown={stopAll}
        onPointerDown={stopAll}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 5,
          height: 16,
          width: "100%",
          position: "relative",
          zIndex: 1,
        }}
      >
        <span
          style={{
            fontSize: 9,
            fontWeight: 600,
            color: "rgba(255, 255, 255, 0.82)",
            fontVariantNumeric: "tabular-nums",
            minWidth: 26,
            textAlign: "right",
            lineHeight: 1,
          }}
        >
          {formatTime(displayPosSec)}
        </span>

        <div
          ref={seekTrackRef}
          role="slider"
          aria-label="Seek media position"
          aria-valuemin={0}
          aria-valuemax={durationSec}
          aria-valuenow={displayPosSec}
          onPointerDown={handleSeekPointerDown}
          onPointerMove={handleSeekPointerMove}
          onPointerUp={handleSeekPointerUp}
          onPointerCancel={handleSeekPointerUp}
          style={{
            position: "relative",
            width: 210,
            flexShrink: 0,
            height: 14,
            display: "flex",
            alignItems: "center",
            cursor: durationSec > 0 ? "pointer" : "default",
            touchAction: "none",
          }}
        >
          <div
            style={{
              width: "100%",
              height: 4,
              borderRadius: 999,
              background: glass
                ? "rgba(255, 255, 255, 0.14)"
                : "rgba(255, 255, 255, 0.24)",
              overflow: "hidden",
              position: "relative",
            }}
          >
            <div
              style={{
                width: `${(progressRatio * 100).toFixed(2)}%`,
                height: "100%",
                borderRadius: 999,
                background: glass
                  ? "linear-gradient(90deg, rgba(255, 255, 255, 0.6) 0%, #FFFFFF 100%)"
                  : "linear-gradient(90deg, #7CC4DA 0%, #FDFDFD 100%)",
                transition: isSeeking ? "none" : "width 0.14s linear",
              }}
            />
          </div>
          {durationSec > 0 && (
            <div
              style={{
                position: "absolute",
                left: `calc(${(progressRatio * 100).toFixed(2)}% - 5px)`,
                width: 10,
                height: 10,
                borderRadius: 999,
                background: "#FDFDFD",
                boxShadow: "0 1px 4px rgba(0, 0, 0, 0.45)",
                pointerEvents: "none",
                transform: isSeeking ? "scale(1.18)" : "scale(1)",
                transition: isSeeking ? "transform 0.08s ease" : "left 0.14s linear, transform 0.12s ease",
              }}
            />
          )}
        </div>

        <span
          style={{
            fontSize: 9,
            fontWeight: 600,
            color: "rgba(255, 255, 255, 0.72)",
            fontVariantNumeric: "tabular-nums",
            minWidth: 26,
            textAlign: "left",
            lineHeight: 1,
          }}
        >
          {formatTime(durationSec)}
        </span>
      </div>

      {/* Bottom Row: Center-Left Playback Controls + Bottom-Right Volume Control */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: 28,
          position: "relative",
          zIndex: 1,
        }}
      >
        {/* Center-Left Playback Controls */}
        <div
          onClick={stopAll}
          onMouseDown={stopAll}
          onPointerDown={stopAll}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            marginLeft: 48,
          }}
        >
          <motion.button
            type="button"
            aria-label="Previous track"
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.92 }}
            onClick={(e) => {
              e.stopPropagation();
              onMediaAction(media, "prev");
            }}
            onMouseDown={stopAll}
            style={{
              border: "none",
              background: "transparent",
              padding: 2,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <img
              src={prevIconUrl}
              alt="Previous"
              draggable={false}
              style={{ width: 19, height: 17, display: "block" }}
            />
          </motion.button>

          <motion.button
            type="button"
            aria-label={media.isPlaying ? "Pause" : "Play"}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            onClick={(e) => {
              e.stopPropagation();
              onMediaAction(media, "toggle");
            }}
            onMouseDown={stopAll}
            style={{
              border: "none",
              background: "transparent",
              padding: 0,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {media.isPlaying ? (
              <img
                src={playPauseIconUrl}
                alt="Pause"
                draggable={false}
                style={{ width: 25, height: 25, display: "block" }}
              />
            ) : (
              <PlayCircleIcon />
            )}
          </motion.button>

          <motion.button
            type="button"
            aria-label="Next track"
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.92 }}
            onClick={(e) => {
              e.stopPropagation();
              onMediaAction(media, "next");
            }}
            onMouseDown={stopAll}
            style={{
              border: "none",
              background: "transparent",
              padding: 2,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <img
              src={nextIconUrl}
              alt="Next"
              draggable={false}
              style={{
                width: 19,
                height: 17,
                display: "block",
                transform: "scaleX(-1)",
              }}
            />
          </motion.button>
        </div>

        {/* Bottom-Right Volume Control */}
        <div
          onClick={stopAll}
          onMouseDown={stopAll}
          onPointerDown={stopAll}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 7,
          }}
        >
          <motion.button
            type="button"
            aria-label={effectiveVolume <= 0.01 ? "Unmute" : "Mute"}
            whileTap={{ scale: 0.9 }}
            onClick={handleToggleMute}
            onMouseDown={stopAll}
            style={{
              border: "none",
              background: "transparent",
              padding: 2,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 22,
              height: 20,
            }}
          >
            <motion.div
              key={speakerLevel}
              initial={{ opacity: 0.55, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.14 }}
              style={{ display: "flex", alignItems: "center", justifyContent: "center" }}
            >
              {speakerLevel === "mute" ? (
                <MutedSpeakerIcon />
              ) : (
                <img
                  src={speakerUrl}
                  alt="Volume"
                  draggable={false}
                  style={{ width: 17.5, height: 16, display: "block" }}
                />
              )}
            </motion.div>
          </motion.button>

          <style>{`
            .media-vol-slider::-webkit-slider-thumb {
              -webkit-appearance: none;
              appearance: none;
              width: 10px;
              height: 10px;
              border-radius: 999px;
              background: #FDFDFD;
              box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
              cursor: pointer;
              border: none;
            }
            .media-vol-slider::-moz-range-thumb {
              width: 10px;
              height: 10px;
              border-radius: 999px;
              background: #FDFDFD;
              box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
              cursor: pointer;
              border: none;
            }
          `}</style>
          <input
            type="range"
            className="media-vol-slider"
            aria-label="Volume"
            min={0}
            max={1}
            step={0.01}
            value={effectiveVolume}
            onChange={handleVolumeSliderChange}
            onPointerUp={() => setDragVolume(null)}
            onClick={stopAll}
            onMouseDown={stopAll}
            onPointerDown={stopAll}
            style={{
              width: 82,
              height: 4,
              borderRadius: 999,
              appearance: "none",
              WebkitAppearance: "none",
              outline: "none",
              cursor: "pointer",
              accentColor: glass ? "#FFFFFF" : "#D0E3E0",
              background: `linear-gradient(90deg, ${
                glass ? "rgba(255, 255, 255, 0.88)" : "#D0E3E0"
              } 0%, ${
                glass ? "rgba(255, 255, 255, 0.88)" : "#D0E3E0"
              } ${(effectiveVolume * 100).toFixed(0)}%, ${
                glass ? "rgba(255, 255, 255, 0.14)" : "rgba(255, 255, 255, 0.24)"
              } ${(effectiveVolume * 100).toFixed(0)}%, ${
                glass ? "rgba(255, 255, 255, 0.14)" : "rgba(255, 255, 255, 0.24)"
              } 100%)`,
            }}
          />
        </div>
      </div>
    </motion.div>
  );
}

export default MediaCard;
