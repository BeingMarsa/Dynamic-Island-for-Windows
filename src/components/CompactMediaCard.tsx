import React, { useEffect, useRef, useState } from "react";
import { Globe, Music } from "lucide-react";
import { BrowserTab, MediaInfo, UiTheme } from "../types";
import {
  BLACK_GLASS_PILL,
  BLACK_GLASS_SHEEN,
  BLACK_GLASS_SHELL,
  isBlackGlass,
} from "../theme";

export interface CompactMediaCardProps {
  media: MediaInfo;
  matchedTab?: BrowserTab;
  sessionCount?: number;
  theme?: UiTheme;
  onDragStart?: (e: React.MouseEvent) => void;
  onTogglePlay?: (media: MediaInfo) => void;
  onFocusMedia?: (media: MediaInfo) => void;
}

const WAVE_PROFILE = [
  0.55, 0.92, 0.76, 0.44, 0.34, 0.64, 0.88, 0.50, 0.96, 0.62, 0.84, 0.36, 0.54,
];
const RESTING_HEIGHTS = [5, 7, 6, 4, 4, 6, 7, 5, 7, 6, 6, 4, 5];

export const CompactMediaCard: React.FC<CompactMediaCardProps> = ({
  media,
  matchedTab,
  sessionCount = 1,
  theme = "black-glass",
  onDragStart,
  onTogglePlay,
  onFocusMedia,
}) => {
  const glass = isBlackGlass(theme);
  const [barHeights, setBarHeights] = useState<number[]>(() => [...RESTING_HEIGHTS]);
  const liveRef = useRef({
    isPlaying: media.isPlaying,
    audioPeak: media.audioPeak,
    volume: media.volume,
  });
  const currentHeightsRef = useRef<number[]>([...RESTING_HEIGHTS]);

  liveRef.current = {
    isPlaying: media.isPlaying,
    audioPeak: media.audioPeak,
    volume: media.volume,
  };

  useEffect(() => {
    let rafId = 0;
    let lastTick = 0;

    const step = (time: number) => {
      if (time - lastTick >= 33) {
        lastTick = time;
        const { isPlaying, audioPeak, volume } = liveRef.current;
        const clampedVol = Math.max(0, Math.min(1, volume ?? 1));
        const clampedPeak = Math.max(0, Math.min(1, audioPeak ?? 0));
        const perceptualVol = clampedVol <= 0.01 ? 0 : Math.pow(clampedVol, 0.55);
        const perceptualPeak = Math.pow(clampedPeak, 0.42);
        const energy = isPlaying
          ? clampedVol <= 0.01
            ? 0.06
            : Math.min(1.05, perceptualVol * (0.58 + 0.52 * perceptualPeak))
          : 0;
        const t = time * 0.001;
        const beatMod = 0.85 + 0.35 * Math.sin(t * 7.2);

        let changed = false;
        const next = currentHeightsRef.current.map((cur, idx) => {
          let target = RESTING_HEIGHTS[idx];
          if (isPlaying) {
            const harmonic =
              0.5 +
              0.5 *
                Math.sin(t * (7.8 + idx * 1.15) + idx * 1.45) *
                Math.cos(t * 3.7 - idx * 0.85);
            const pulse = 0.5 + 0.5 * Math.sin(t * 11.4 - idx * 1.15);
            const wave = 0.16 + 0.96 * (0.62 * harmonic + 0.38 * pulse);
            const profile = 0.45 + 0.55 * WAVE_PROFILE[idx];
            target = Math.max(
              3,
              Math.min(28, 3 + 25 * profile * energy * wave * beatMod)
            );
          }
          const lerped = cur + (target - cur) * (isPlaying ? 0.48 : 0.22);
          if (Math.abs(lerped - cur) > 0.06) changed = true;
          return lerped;
        });

        currentHeightsRef.current = next;
        if (changed || isPlaying) {
          setBarHeights(next);
        } else {
          return;
        }
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [media.isPlaying]);

  const handleRootMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest("button") ||
      target.closest("input") ||
      target.closest("[data-no-drag='true']")
    ) {
      return;
    }
    onDragStart?.(e);
  };

  const artNode = (
    <div
      style={{
        position: "relative",
        width: 34,
        height: 34,
        flexShrink: 0,
      }}
    >
      {media.thumbnailDataUrl ? (
        <img
          src={media.thumbnailDataUrl}
          alt={media.title || "Album art"}
          style={{
            width: 34,
            height: 34,
            borderRadius: 11,
            objectFit: "cover",
            display: "block",
            boxShadow: "0 2px 8px rgba(0, 0, 0, 0.45)",
          }}
        />
      ) : (
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 11,
            background: "rgba(255, 255, 255, 0.12)",
            border: "1px solid rgba(255, 255, 255, 0.16)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Music size={15} color={glass ? "#E2E8F0" : "#FFD9D9"} />
        </div>
      )}

      {media.isBrowser && (
        <div
          style={{
            position: "absolute",
            right: -3,
            bottom: -3,
            width: 13,
            height: 13,
            borderRadius: 4,
            background: glass ? "rgba(12, 14, 20, 0.92)" : "#260202",
            border: "1px solid rgba(255, 255, 255, 0.28)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
          }}
        >
          {matchedTab?.favIconUrl ? (
            <img
              src={matchedTab.favIconUrl}
              alt="Site icon"
              style={{ width: 10, height: 10, objectFit: "cover", display: "block" }}
            />
          ) : (
            <Globe size={8} color={glass ? "#CBD5E1" : "#FDA4AF"} />
          )}
        </div>
      )}
    </div>
  );

  const waveNode = (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-end",
        gap: 2.5,
        height: 28,
        flexShrink: 0,
        opacity: media.isPlaying ? 0.96 : 0.55,
        transition: "opacity 0.22s ease",
      }}
      title={media.isPlaying ? "Playing" : "Paused"}
    >
      {barHeights.map((h, idx) => (
        <span
          key={idx}
          style={{
            width: 2.8,
            height: `${h.toFixed(1)}px`,
            borderRadius: 999,
            background: "#D9DBCF",
            display: "block",
            boxShadow: media.isPlaying
              ? "0 0 5px rgba(217, 219, 207, 0.25)"
              : "none",
          }}
        />
      ))}
    </div>
  );

  return (
    <div
      onMouseDown={handleRootMouseDown}
      style={{
        width: 363,
        height: 57,
        borderRadius: 23,
        ...(glass
          ? BLACK_GLASS_SHELL
          : {
              background:
                "linear-gradient(135deg, #7C0707 0%, #690000 54%, #4D0000 100%)",
              border: "1px solid rgba(255, 255, 255, 0.14)",
              boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.16)",
            }),
        position: "relative",
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 14px 0 11px",
        gap: 10,
        cursor: "grab",
        userSelect: "none",
      }}
    >
      {/* Subtle top sheen */}
      <div
        style={
          glass
            ? BLACK_GLASS_SHEEN
            : {
                position: "absolute",
                inset: 0,
                background:
                  "linear-gradient(180deg, rgba(255, 255, 255, 0.11) 0%, rgba(255, 255, 255, 0) 48%)",
                pointerEvents: "none",
              }
        }
      />
      {glass && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: -18,
            top: -18,
            width: 110,
            height: 90,
            borderRadius: "999px",
            background:
              "radial-gradient(circle, rgba(255, 255, 255, 0.08) 0%, transparent 70%)",
            pointerEvents: "none",
          }}
        />
      )}

      {/* Left: Album thumbnail + Title / Singer */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          minWidth: 0,
          flex: 1,
          position: "relative",
          zIndex: 1,
        }}
      >
        {onFocusMedia ? (
          <button
            type="button"
            aria-label="Focus media source"
            title="Jump to media source"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onFocusMedia(media);
            }}
            style={{
              background: "transparent",
              border: "none",
              padding: 0,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              flexShrink: 0,
            }}
          >
            {artNode}
          </button>
        ) : (
          artNode
        )}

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
              display: "flex",
              alignItems: "baseline",
              gap: 5,
              minWidth: 0,
            }}
          >
            <div
              style={{
                fontFamily: "'Mansalva', cursive, sans-serif",
                fontSize: 19,
                lineHeight: 1.12,
                color: "#FFFFFF",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                textShadow: "0 1px 4px rgba(0, 0, 0, 0.35)",
              }}
              title={media.title}
            >
              {media.title || "Unknown Title"}
            </div>
            {sessionCount > 1 && (
              <span
                style={{
                  fontSize: 8.5,
                  fontWeight: 700,
                  color: glass ? "#E2E8F0" : "#FECACA",
                  ...(glass
                    ? BLACK_GLASS_PILL
                    : {
                        background: "rgba(255, 255, 255, 0.14)",
                      }),
                  borderRadius: 999,
                  padding: "0 4px",
                  lineHeight: "13px",
                  flexShrink: 0,
                }}
              >
                +{sessionCount - 1}
              </span>
            )}
          </div>
          <div
            style={{
              fontFamily: "'Mansalva', cursive, sans-serif",
              fontSize: 9,
              lineHeight: 1.15,
              color: "rgba(255, 255, 255, 0.8)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              marginTop: 1,
            }}
            title={media.artist || media.sourceAppName}
          >
            {media.artist || media.sourceAppName || "Unknown Artist"}
          </div>
        </div>
      </div>

      {/* Right: Live animated audio waveform */}
      <div style={{ position: "relative", zIndex: 1, flexShrink: 0 }}>
        {onTogglePlay ? (
          <button
            type="button"
            aria-label={media.isPlaying ? "Pause" : "Play"}
            title={media.isPlaying ? "Pause" : "Play"}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onTogglePlay(media);
            }}
            style={{
              background: "transparent",
              border: "none",
              padding: "2px 0",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
            }}
          >
            {waveNode}
          </button>
        ) : (
          waveNode
        )}
      </div>
    </div>
  );
};

export default CompactMediaCard;
