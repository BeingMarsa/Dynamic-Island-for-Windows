import React, { useMemo } from "react";
import { motion } from "framer-motion";
import { DownloadItem, UiTheme } from "../types";
import {
  BLACK_GLASS_PILL,
  BLACK_GLASS_SHEEN,
  BLACK_GLASS_SHELL,
  isBlackGlass,
} from "../theme";

const DL_ARROW_URL = new URL("../assets/figma/dl_arrow.svg", import.meta.url).href;

export interface DownloadsCardProps {
  downloads: DownloadItem[];
  totalDownloadMbps: number;
  browserConnected?: boolean;
  browserDownloadsEnabled?: boolean;
  theme?: UiTheme;
  onOpenDownloads?: () => void;
}

interface BubbleSpec {
  leftPct: number;
  size: number;
  duration: number;
  delay: number;
  driftX: number;
}

const PRIMARY_BUBBLES: BubbleSpec[] = [
  { leftPct: 20, size: 3.5, duration: 2.1, delay: 0.0, driftX: 2.5 },
  { leftPct: 48, size: 2.5, duration: 1.8, delay: 0.55, driftX: -2 },
  { leftPct: 72, size: 4, duration: 2.4, delay: 1.1, driftX: 1.5 },
  { leftPct: 34, size: 2, duration: 1.65, delay: 1.5, driftX: -1.5 },
  { leftPct: 62, size: 3, duration: 2.25, delay: 0.85, driftX: 2 },
];

const MINI_BUBBLES: BubbleSpec[] = [
  { leftPct: 26, size: 2.5, duration: 1.9, delay: 0.1, driftX: 1.5 },
  { leftPct: 66, size: 2, duration: 2.2, delay: 0.8, driftX: -1.5 },
  { leftPct: 46, size: 2.5, duration: 1.7, delay: 1.3, driftX: 1 },
];

function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.max(0, Math.min(1, progress));
}

function formatExtension(extension: string, filename: string): string {
  const cleaned = extension.replace(/^\./, "").trim().toUpperCase();
  if (cleaned) return cleaned;
  const dotIdx = filename.lastIndexOf(".");
  if (dotIdx > 0 && dotIdx < filename.length - 1) {
    const inferred = filename.slice(dotIdx + 1).trim().toUpperCase();
    if (inferred.length <= 6) return inferred;
  }
  return "FILE";
}

function formatEta(etaSeconds: number | null, state: string, totalBytes: number): string {
  if (state === "complete") return "Done";
  if (state === "paused" || state === "interrupted") return "Paused";
  if (etaSeconds == null || !Number.isFinite(etaSeconds) || etaSeconds < 0) {
    return totalBytes <= 0 ? "Streaming" : "Calculating...";
  }
  const total = Math.ceil(etaSeconds);
  if (total < 60) return `${total}s left`;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins < 60) return `${mins}m ${secs}s left`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m left`;
}

function formatBytesMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0.0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface LiquidContainerProps {
  width: number;
  height: number;
  borderRadius: number;
  progress: number;
  extension: string;
  topColor: string;
  bottomColor: string;
  backWaveColor: string;
  isActive: boolean;
  mini?: boolean;
  glass?: boolean;
  title?: string;
  onClick?: (e: React.MouseEvent) => void;
}

function LiquidContainer({
  width,
  height,
  borderRadius,
  progress,
  extension,
  topColor,
  bottomColor,
  backWaveColor,
  isActive,
  mini = false,
  glass = true,
  title,
  onClick,
}: LiquidContainerProps) {
  const pct = clampProgress(progress) * 100;
  const bubbles = mini ? MINI_BUBBLES : PRIMARY_BUBBLES;
  const submerged = pct >= 24;
  const extFontSize = mini
    ? extension.length >= 4
      ? 6
      : 7
    : extension.length >= 5
      ? 7.5
      : extension.length === 4
        ? 8.5
        : 9.5;

  return (
    <div
      title={title}
      onClick={onClick}
      onMouseDown={(e) => {
        if (onClick) e.stopPropagation();
      }}
      style={{
        width,
        height,
        borderRadius,
        backgroundColor: glass ? "rgba(255, 255, 255, 0.08)" : "#d0cdcd",
        border: glass
          ? "1px solid rgba(255, 255, 255, 0.22)"
          : "1px solid #9b9b9b",
        backdropFilter: glass ? "blur(8px)" : undefined,
        position: "relative",
        overflow: "hidden",
        flexShrink: 0,
        boxShadow: glass
          ? "inset 0 1px 4px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.16)"
          : "inset 0 1px 3px rgba(0, 0, 0, 0.2)",
        cursor: onClick ? "pointer" : "default",
      }}
    >
      {/* Animated rising liquid fill */}
      <motion.div
        initial={false}
        animate={{ height: `${pct}%` }}
        transition={{ type: "spring", stiffness: 110, damping: 20, mass: 0.8 }}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          background: `linear-gradient(180deg, ${topColor} 0%, ${bottomColor} 100%)`,
        }}
      >
        {/* Wavy SVG meniscus at top edge */}
        {pct > 1 && pct < 99.5 && (
          <div
            style={{
              position: "absolute",
              top: mini ? -4 : -5,
              left: 0,
              width: "100%",
              height: mini ? 6 : 8,
              overflow: "hidden",
              pointerEvents: "none",
            }}
          >
            {/* Secondary subtle back wave */}
            <motion.svg
              width={width * 2}
              height={mini ? 6 : 8}
              viewBox="0 0 86 10"
              preserveAspectRatio="none"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                display: "block",
                opacity: 0.55,
              }}
              animate={{ x: [-width, 0] }}
              transition={{
                duration: isActive ? 2.8 : 4.5,
                repeat: Infinity,
                ease: "linear",
              }}
            >
              <path
                d="M 0 5 Q 10.75 0, 21.5 5 T 43 5 Q 53.75 0, 64.5 5 T 86 5 L 86 10 L 0 10 Z"
                fill={backWaveColor}
              />
            </motion.svg>

            {/* Primary foreground meniscus wave */}
            <motion.svg
              width={width * 2}
              height={mini ? 6 : 8}
              viewBox="0 0 86 10"
              preserveAspectRatio="none"
              style={{
                position: "absolute",
                top: 1,
                left: 0,
                display: "block",
              }}
              animate={{ x: [0, -width] }}
              transition={{
                duration: isActive ? 1.9 : 3.4,
                repeat: Infinity,
                ease: "linear",
              }}
            >
              <path
                d="M 0 5 Q 10.75 0, 21.5 5 T 43 5 Q 53.75 0, 64.5 5 T 86 5 L 86 10 L 0 10 Z"
                fill={topColor}
              />
            </motion.svg>
          </div>
        )}

        {/* Rising bubbles clipped inside the liquid */}
        {pct > 6 && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              overflow: "hidden",
              pointerEvents: "none",
            }}
          >
            {bubbles.map((b, idx) => (
              <motion.span
                key={idx}
                style={{
                  position: "absolute",
                  left: `${b.leftPct}%`,
                  bottom: -6,
                  width: b.size,
                  height: b.size,
                  borderRadius: "999px",
                  background: "rgba(255, 255, 255, 0.58)",
                  boxShadow: "0 0 2px rgba(255, 255, 255, 0.45)",
                }}
                animate={{
                  y: [0, -(height * (pct / 100) + 6)],
                  x: [0, b.driftX, -b.driftX * 0.5, 0],
                  opacity: isActive ? [0, 0.78, 0.7, 0] : [0, 0.35, 0.3, 0],
                  scale: [0.75, 1, 0.9],
                }}
                transition={{
                  duration: isActive ? b.duration : b.duration * 1.8,
                  delay: b.delay,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
              />
            ))}
          </div>
        )}
      </motion.div>

      {/* Subtle glass sheen */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(105deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 42%)",
          pointerEvents: "none",
        }}
      />

      {/* Dynamic uppercase file extension label */}
      <span
        style={{
          position: "absolute",
          left: mini ? 3 : 4,
          bottom: mini ? 2 : 3,
          right: mini ? 2 : 3,
          zIndex: 3,
          fontFamily: "'JetBrains Mono', monospace",
          fontWeight: 700,
          fontSize: extFontSize,
          lineHeight: 1,
          letterSpacing: "0.02em",
          textTransform: "uppercase",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          color: submerged ? "#ffffff" : glass ? "rgba(255, 255, 255, 0.85)" : "#18181b",
          textShadow: submerged || glass
            ? "0 1px 2px rgba(0, 0, 0, 0.75)"
            : "0 1px 1px rgba(255, 255, 255, 0.4)",
          transition: "color 0.25s ease, text-shadow 0.25s ease",
          pointerEvents: "none",
        }}
      >
        {extension}
      </span>
    </div>
  );
}

export function DownloadsCard({
  downloads,
  totalDownloadMbps,
  browserConnected = false,
  browserDownloadsEnabled = true,
  theme = "black-glass",
  onOpenDownloads,
}: DownloadsCardProps) {
  const glass = isBlackGlass(theme);
  const ordered = useMemo(() => {
    const active = downloads.filter((d) => d.state === "in_progress");
    const pausedOrStopped = downloads.filter(
      (d) => d.state === "paused" || d.state === "interrupted"
    );
    const complete = downloads.filter(
      (d) =>
        d.state !== "in_progress" &&
        d.state !== "paused" &&
        d.state !== "interrupted"
    );
    return [...active, ...pausedOrStopped, ...complete];
  }, [downloads]);

  const primary = ordered[0] ?? null;
  const secondary = ordered[1] ?? null;
  const tertiary = ordered[2] ?? null;
  const extraCount = Math.max(0, ordered.length - 3);

  const primaryProgress = primary
    ? primary.totalBytes > 0
      ? clampProgress(primary.progress)
      : primary.state === "in_progress"
        ? 0.34
        : clampProgress(primary.progress)
    : 0;
  const primaryExt = primary
    ? formatExtension(primary.extension, primary.filename)
    : "";
  const primaryEta = primary
    ? formatEta(primary.etaSeconds, primary.state, primary.totalBytes)
    : "--";

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    onOpenDownloads?.();
  };

  return (
    <div
      style={{
        width: 394,
        height: 136,
        borderRadius: 23,
        position: "relative",
        overflow: "hidden",
        ...(glass
          ? BLACK_GLASS_SHELL
          : {
              background:
                "linear-gradient(128deg, #000000 0%, rgba(16, 11, 2, 0.98) 22%, rgb(159, 101, 0) 64%, rgb(255, 161, 0) 100%)",
              border: "1px solid rgba(255, 200, 100, 0.22)",
              boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.14)",
            }),
        padding: "10px 14px 12px 14px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        color: "#ffffff",
      }}
    >
      {glass && <div aria-hidden="true" style={BLACK_GLASS_SHEEN} />}
      {/* Subtle warm radial glow matching Figma amber highlight */}
      <div
        style={{
          position: "absolute",
          right: -30,
          bottom: -40,
          width: 190,
          height: 140,
          borderRadius: "999px",
          background: glass
            ? "radial-gradient(circle, rgba(245, 158, 11, 0.14) 0%, rgba(245, 158, 11, 0) 70%)"
            : "radial-gradient(circle, rgba(255, 180, 40, 0.28) 0%, rgba(255, 161, 0, 0) 70%)",
          pointerEvents: "none",
        }}
      />

      {/* Top row: Overall download speed */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          position: "relative",
          zIndex: 2,
          height: 14,
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: 9,
            fontWeight: 700,
            color: "rgba(255, 255, 255, 0.92)",
            letterSpacing: "0.02em",
          }}
        >
          <img
            src={DL_ARROW_URL}
            alt=""
            width={7}
            height={11.5}
            draggable={false}
            style={{ display: "block", flexShrink: 0 }}
          />
          <span>{totalDownloadMbps.toFixed(1)} Mb/s</span>
        </div>

        {extraCount > 0 ? (
          <span
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 8.5,
              fontWeight: 700,
              color: "rgba(255, 255, 255, 0.85)",
              ...(glass
                ? BLACK_GLASS_PILL
                : {
                    background: "rgba(0, 0, 0, 0.28)",
                    border: "1px solid rgba(255, 255, 255, 0.16)",
                  }),
              padding: "1px 6px",
              borderRadius: 999,
            }}
          >
            +{extraCount} more
          </span>
        ) : browserConnected && !browserDownloadsEnabled ? (
          <span
            title="Reload the Dynamic Island extension in chrome://extensions for live progress & MIME type"
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 8,
              fontWeight: 700,
              color: "#FDE68A",
              ...(glass
                ? BLACK_GLASS_PILL
                : {
                    background: "rgba(0, 0, 0, 0.32)",
                    border: "1px solid rgba(253, 230, 138, 0.3)",
                  }),
              padding: "1px 6px",
              borderRadius: 999,
            }}
          >
            Reload ext for %
          </span>
        ) : null}
      </div>

      {/* Main body */}
      {primary ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 11,
            position: "relative",
            zIndex: 2,
            flex: 1,
            minHeight: 0,
            paddingTop: 2,
          }}
        >
          {/* Primary download liquid container + details */}
          <div
            onClick={handleOpen}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              flex: 1,
              minWidth: 0,
              cursor: onOpenDownloads ? "pointer" : "default",
            }}
          >
            <LiquidContainer
              width={43}
              height={71}
              borderRadius={6}
              progress={primaryProgress}
              extension={primaryExt}
              topColor="#FFAD1F"
              bottomColor="#C96A00"
              backWaveColor="#FFD166"
              isActive={primary.state === "in_progress"}
              glass={glass}
              title={primary.filename}
            />

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                flex: 1,
                minWidth: 0,
                gap: 2,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  gap: 6,
                }}
              >
                <span
                  style={{
                    fontFamily: "'Jockey One', sans-serif",
                    fontSize: 14,
                    lineHeight: 1.1,
                    color: "#ffffff",
                    letterSpacing: "0.02em",
                    textShadow: "0 1px 3px rgba(0, 0, 0, 0.45)",
                  }}
                >
                  {primary.browserName || "Browser"}
                </span>
                <span
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: 9,
                    fontWeight: 700,
                    color: "rgba(255, 255, 255, 0.86)",
                    flexShrink: 0,
                  }}
                >
                  {primary.totalBytes > 0
                    ? `${Math.round(primaryProgress * 100)}%`
                    : formatBytesMb(primary.bytesReceived)}
                </span>
              </div>

              <div
                title={primary.filename}
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 12,
                  fontWeight: 700,
                  lineHeight: 1.25,
                  color: "#ffffff",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  textShadow: "0 1px 3px rgba(0, 0, 0, 0.45)",
                }}
              >
                {primary.filename}
              </div>

              <div
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 10,
                  fontWeight: 400,
                  lineHeight: 1.2,
                  color: "rgba(255, 255, 255, 0.92)",
                  textShadow: "0 1px 2px rgba(0, 0, 0, 0.4)",
                }}
              >
                {primary.speedMbps.toFixed(1)} Mb/s
              </div>

              <div
                style={{
                  fontFamily: "'Jost', sans-serif",
                  fontSize: 10,
                  fontWeight: 500,
                  lineHeight: 1.2,
                  color: "rgba(255, 255, 255, 0.88)",
                  textShadow: "0 1px 2px rgba(0, 0, 0, 0.4)",
                  marginBottom: 2,
                }}
              >
                Time remaining [{primaryEta}]
              </div>

              {/* Horizontal progress bar */}
              <div
                style={{
                  width: "100%",
                  height: 4,
                  borderRadius: 999,
                  background: glass
                    ? "rgba(255, 255, 255, 0.14)"
                    : "rgba(255, 255, 255, 0.24)",
                  overflow: "hidden",
                  boxShadow: "inset 0 1px 1px rgba(0, 0, 0, 0.25)",
                }}
              >
                <motion.div
                  initial={false}
                  animate={{ width: `${primaryProgress * 100}%` }}
                  transition={{ type: "spring", stiffness: 120, damping: 22 }}
                  style={{
                    height: "100%",
                    borderRadius: 999,
                    background:
                      "linear-gradient(90deg, #FFF3CC 0%, #FFFFFF 100%)",
                    boxShadow: "0 0 6px rgba(255, 255, 255, 0.55)",
                  }}
                />
              </div>
            </div>
          </div>

          {/* Secondary & Tertiary Downloads */}
          {ordered.length > 1 && (
            <div
              style={{
                display: "flex",
                alignItems: "flex-end",
                gap: 7,
                flexShrink: 0,
                paddingLeft: 4,
                borderLeft: "1px solid rgba(255, 255, 255, 0.16)",
              }}
            >
              {secondary && (
                <div
                  onClick={handleOpen}
                  onMouseDown={(e) => e.stopPropagation()}
                  title={secondary.filename}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 4,
                    width: 45,
                    cursor: onOpenDownloads ? "pointer" : "default",
                  }}
                >
                  <LiquidContainer
                    width={26}
                    height={43}
                    borderRadius={5}
                    progress={secondary.progress}
                    extension={formatExtension(
                      secondary.extension,
                      secondary.filename
                    )}
                    topColor="#00E5CC"
                    bottomColor="#009E8E"
                    backWaveColor="#7AF5E8"
                    isActive={secondary.state === "in_progress"}
                    mini
                    glass={glass}
                    title={secondary.filename}
                  />
                  <span
                    style={{
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: 7.5,
                      fontWeight: 700,
                      lineHeight: 1,
                      color:
                        secondary.state === "paused" ||
                        secondary.state === "interrupted"
                          ? "#FDE68A"
                          : "#ffffff",
                      whiteSpace: "nowrap",
                      textShadow: "0 1px 2px rgba(0, 0, 0, 0.55)",
                    }}
                  >
                    {secondary.state === "paused" ||
                    secondary.state === "interrupted"
                      ? "Paused"
                      : `${secondary.speedMbps.toFixed(1)} Mb/s`}
                  </span>
                </div>
              )}

              {tertiary && (
                <div
                  onClick={handleOpen}
                  onMouseDown={(e) => e.stopPropagation()}
                  title={tertiary.filename}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 4,
                    width: 45,
                    cursor: onOpenDownloads ? "pointer" : "default",
                  }}
                >
                  <LiquidContainer
                    width={26}
                    height={43}
                    borderRadius={5}
                    progress={tertiary.progress}
                    extension={formatExtension(
                      tertiary.extension,
                      tertiary.filename
                    )}
                    topColor="#EF4444"
                    bottomColor="#B91C1C"
                    backWaveColor="#FCA5A5"
                    isActive={tertiary.state === "in_progress"}
                    mini
                    glass={glass}
                    title={tertiary.filename}
                  />
                  <span
                    style={{
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: 7.5,
                      fontWeight: 700,
                      lineHeight: 1,
                      color:
                        tertiary.state === "paused" ||
                        tertiary.state === "interrupted"
                          ? "#FDE68A"
                          : "#ffffff",
                      whiteSpace: "nowrap",
                      textShadow: "0 1px 2px rgba(0, 0, 0, 0.55)",
                    }}
                  >
                    {tertiary.state === "paused" ||
                    tertiary.state === "interrupted"
                      ? "Paused"
                      : `${tertiary.speedMbps.toFixed(1)} Mb/s`}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div
          onClick={handleOpen}
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            position: "relative",
            zIndex: 2,
            cursor: onOpenDownloads ? "pointer" : "default",
          }}
        >
          <span
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 11,
              color: "rgba(255, 255, 255, 0.78)",
              textShadow: "0 1px 2px rgba(0, 0, 0, 0.45)",
            }}
          >
            No active browser downloads
          </span>
        </div>
      )}
    </div>
  );
}

export default DownloadsCard;
