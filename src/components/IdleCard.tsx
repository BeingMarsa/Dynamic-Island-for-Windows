import React, { useEffect, useId, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, Clipboard, Cpu, Download, Music, X } from "lucide-react";
import { NotificationItem, UiTheme } from "../types";
import {
  BLACK_GLASS_PILL,
  BLACK_GLASS_SHEEN,
  BLACK_GLASS_SHELL,
  isBlackGlass,
} from "../theme";

export type QuickJumpCard = "media" | "clipboard" | "downloads" | "hardware";

export interface IdleCardProps {
  now?: Date;
  hasMedia?: boolean;
  hasDownloads?: boolean;
  clipboardCount?: number;
  planetRotationSpeed?: number;
  ringTiltDeg?: number;
  theme?: UiTheme;
  activeToast?: NotificationItem | null;
  onNotificationClick?: (item: NotificationItem) => void;
  onDismissToast?: () => void;
  onJumpToCard?: (card: QuickJumpCard) => void;
  onDragStart?: (e: React.MouseEvent) => void;
}

interface StarSpec {
  x: number;
  y: number;
  size: number;
  delay: number;
  duration: number;
  sparkle?: boolean;
}

const SKY_STARS: StarSpec[] = [
  { x: 18, y: 9, size: 6.5, delay: 0.1, duration: 2.8, sparkle: true },
  { x: 46, y: 20, size: 2, delay: 0.9, duration: 3.1 },
  { x: 88, y: 7, size: 2.2, delay: 1.4, duration: 2.5 },
  { x: 128, y: 14, size: 6, delay: 0.4, duration: 3.4, sparkle: true },
  { x: 162, y: 8, size: 2, delay: 1.8, duration: 2.9 },
  { x: 190, y: 22, size: 6.5, delay: 0.7, duration: 2.6, sparkle: true },
  { x: 214, y: 10, size: 2.2, delay: 2.1, duration: 3.2 },
  { x: 240, y: 18, size: 1.8, delay: 0.3, duration: 2.4 },
  { x: 266, y: 8, size: 7.5, delay: 1.1, duration: 3.0, sparkle: true },
  { x: 288, y: 25, size: 2, delay: 1.6, duration: 3.6 },
  { x: 304, y: 12, size: 2.2, delay: 0.5, duration: 2.7 },
  { x: 372, y: 11, size: 6, delay: 1.3, duration: 3.3, sparkle: true },
  { x: 382, y: 28, size: 2, delay: 0.2, duration: 2.8 },
];

function formatClock24(date: Date): string {
  const h = String(date.getHours()).padStart(2, "0");
  const m = String(date.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

function formatLongDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export const IdleCard: React.FC<IdleCardProps> = ({
  now,
  hasMedia = false,
  hasDownloads = false,
  clipboardCount = 0,
  planetRotationSpeed = 1,
  ringTiltDeg = -38,
  theme = "black-glass",
  activeToast = null,
  onNotificationClick,
  onDismissToast,
  onJumpToCard,
  onDragStart,
}) => {
  const glass = isBlackGlass(theme);
  const [internalNow, setInternalNow] = useState<Date>(() => new Date());
  const [controlsHovered, setControlsHovered] = useState(false);
  const uid = useId().replace(/:/g, "");

  useEffect(() => {
    if (now) return;
    const timer = window.setInterval(() => setInternalNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [now]);

  const currentNow = now ?? internalNow;
  const clockText = formatClock24(currentNow);
  const dateText = formatLongDate(currentNow);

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

  const quickButtons: Array<{
    id: QuickJumpCard;
    label: string;
    icon: React.ReactNode;
    accent: string;
    badge?: number;
  }> = [
    ...(hasMedia
      ? [
          {
            id: "media" as const,
            label: "Media",
            icon: <Music size={10} />,
            accent: "rgba(244, 63, 94, 0.35)",
          },
        ]
      : []),
    {
      id: "clipboard" as const,
      label: "Clipboard",
      icon: <Clipboard size={10} />,
      accent: "rgba(227, 53, 207, 0.32)",
      badge: clipboardCount > 0 ? clipboardCount : undefined,
    },
    ...(hasDownloads
      ? [
          {
            id: "downloads" as const,
            label: "Downloads",
            icon: <Download size={10} />,
            accent: "rgba(255, 161, 0, 0.35)",
          },
        ]
      : []),
    {
      id: "hardware" as const,
      label: "Hardware Monitor",
      icon: <Cpu size={10} />,
      accent: "rgba(0, 228, 224, 0.3)",
    },
  ];

  const safeSpeed = Number.isFinite(planetRotationSpeed)
    ? Math.max(0, Math.min(3, planetRotationSpeed))
    : 1;
  const isRotating = safeSpeed > 0.04;
  const speedKey = Math.round(safeSpeed * 10);
  const planetDur = isRotating ? 9 / safeSpeed : 9;
  const ringDur = isRotating ? 2.6 / safeSpeed : 2.6;
  const innerRingDur = isRotating ? 1.9 / safeSpeed : 1.9;
  const safeTilt = Number.isFinite(ringTiltDeg)
    ? Math.max(-65, Math.min(65, ringTiltDeg))
    : -38;

  const sphereGradId = `planet-sphere-${uid}`;
  const clipId = `planet-clip-${uid}`;
  const ringBackId = `planet-ring-back-${uid}`;
  const ringFrontId = `planet-ring-front-${uid}`;
  const glowId = `planet-glow-${uid}`;

  return (
    <div
      onMouseDown={handleRootMouseDown}
      style={{
        width: 397,
        height: 68,
        borderRadius: 23,
        ...(glass
          ? BLACK_GLASS_SHELL
          : {
              background:
                "linear-gradient(180deg, #06070a 0%, #101218 54%, #030305 100%)",
              border: "1px solid rgba(255, 255, 255, 0.14)",
              boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.12)",
            }),
        position: "relative",
        overflow: "hidden",
        cursor: "grab",
        userSelect: "none",
      }}
    >
      {glass && <div aria-hidden="true" style={BLACK_GLASS_SHEEN} />}
      {/* Twinkling sky stars */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          zIndex: 0,
        }}
      >
        {SKY_STARS.map((star, idx) =>
          star.sparkle ? (
            <motion.svg
              key={idx}
              width={star.size}
              height={star.size}
              viewBox="0 0 10 10"
              style={{
                position: "absolute",
                left: star.x,
                top: star.y,
                filter: "drop-shadow(0 0 3px rgba(255,255,255,0.85))",
              }}
              animate={{
                opacity: [0.25, 0.95, 0.25],
                scale: [0.75, 1.18, 0.75],
              }}
              transition={{
                duration: star.duration,
                delay: star.delay,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            >
              <path
                d="M5 0L6.1 3.9L10 5L6.1 6.1L5 10L3.9 6.1L0 5L3.9 3.9L5 0Z"
                fill="#FFFFFF"
              />
            </motion.svg>
          ) : (
            <motion.span
              key={idx}
              style={{
                position: "absolute",
                left: star.x,
                top: star.y,
                width: star.size,
                height: star.size,
                borderRadius: 999,
                background: "#FFFFFF",
                boxShadow: "0 0 4px rgba(255,255,255,0.8)",
              }}
              animate={{
                opacity: [0.2, 0.92, 0.2],
                scale: [0.8, 1.25, 0.8],
              }}
              transition={{
                duration: star.duration,
                delay: star.delay,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            />
          )
        )}
      </div>

      {/* Layered mountain silhouette along bottom */}
      <svg
        preserveAspectRatio="none"
        width="397"
        height="34"
        viewBox="0 0 396.842 42.1021"
        fill="none"
        style={{
          position: "absolute",
          left: 0,
          bottom: -1,
          width: "100%",
          height: 34,
          zIndex: 1,
          pointerEvents: "none",
          display: "block",
        }}
      >
        <path
          d="M391.5 30.4474L394.581 18.8875L372.501 12.9751L363.062 24.8L337.106 0.657618L306.43 24.8L294.631 10.0189L280.136 17.4094L256.202 0.657618L225.863 24.8L212.042 17.4094L195.187 7.06273C195.187 7.06273 183.026 17.0604 184.063 21.8437C185.099 26.6271 191.584 24.9591 194.176 28.2489C196.768 31.5387 212.716 29.2343 216.982 30.2197C219.788 30.8678 321.922 30.6633 391.5 30.4474Z"
          fill={glass ? "rgba(255, 255, 255, 0.045)" : "#844242"}
          stroke={glass ? "rgba(255, 255, 255, 0.14)" : "#844242"}
        />
        <path
          d="M13 38.7239L8 35.1576L3 28.6576L0.5 21.6576V12.6576L45.5 33.1576L111 21.1576L125 33.1576L163.5 8.65762L209 33.1576L226.5 18.1576L248 25.6576L283.5 8.65762L328.5 33.1576L349 25.6576L374 15.1576C374 15.1576 392.037 25.3034 390.5 30.1576C388.963 35.0118 379.345 33.3191 375.5 36.6576C371.655 39.9962 348 37.6576 341.672 38.6576C336.372 39.4952 92.1769 38.9297 13 38.7239Z"
          fill={glass ? "rgba(255, 255, 255, 0.07)" : "#612424"}
          stroke={glass ? "rgba(255, 255, 255, 0.17)" : "#612424"}
        />
        <path
          d="M40 23.6576L9 36.1576C9 36.1576 12.5 38.6576 15 39.6576C17.5 40.6576 22.5 41.1576 22.5 41.1576C22.5 41.1576 369.344 42.1576 375.672 41.1576C382 40.1576 384.655 38.9962 388.5 35.6576C392.345 32.3191 393.963 29.5118 395.5 24.6576C397.037 19.8034 396 11.1576 396 11.1576L383 28.1576L362.5 35.6576L317.5 11.1576L282 28.1576L260.5 20.6576L243 35.6576L197.5 11.1576L159 35.6576L145 23.6576L79.5 35.6576L40 23.6576Z"
          fill={glass ? "rgba(8, 10, 14, 0.72)" : "#441818"}
          stroke={glass ? "rgba(255, 255, 255, 0.2)" : "#441818"}
        />
      </svg>

      {/* Left: Live Clock + Date */}
      <div
        style={{
          position: "absolute",
          left: 19,
          top: 5,
          zIndex: 3,
          pointerEvents: "none",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 38,
            fontWeight: 700,
            lineHeight: 0.92,
            letterSpacing: "-0.045em",
            fontVariantNumeric: "tabular-nums",
            color: "#FFFFFF",
            textShadow: "0 2px 10px rgba(0, 0, 0, 0.55)",
          }}
        >
          {clockText}
        </div>
        <div
          style={{
            fontFamily: "'Space Grotesk', 'Jost', sans-serif",
            fontSize: 12.5,
            fontWeight: 700,
            lineHeight: 1.15,
            marginTop: 2,
            color: "#F8FAFC",
            textShadow: "0 1px 6px rgba(0, 0, 0, 0.85)",
          }}
        >
          {dateText}
        </div>
      </div>

      {/* Right: Custom 3D Textured Cyan/Teal Planet (rotates left->right) + Tilted Ring (rotates right->left) */}
      <div
        style={{
          position: "absolute",
          right: 22,
          top: 2,
          width: 44,
          height: 44,
          zIndex: 2,
          pointerEvents: "none",
          filter: "drop-shadow(0 0 7px rgba(0, 228, 224, 0.42))",
        }}
      >
        <svg
          width="44"
          height="44"
          viewBox="0 0 54 54"
          fill="none"
          style={{ overflow: "visible", display: "block" }}
        >
          <defs>
            <radialGradient id={sphereGradId} cx="34%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#B8FFFA" />
              <stop offset="32%" stopColor="#00E4E0" />
              <stop offset="72%" stopColor="#00898B" />
              <stop offset="100%" stopColor="#00353A" />
            </radialGradient>
            <linearGradient id={ringBackId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#009E9B" stopOpacity="0.25" />
              <stop offset="50%" stopColor="#00E4E0" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#009E9B" stopOpacity="0.25" />
            </linearGradient>
            <linearGradient id={ringFrontId} x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#99FFF9" stopOpacity="0.96" />
              <stop offset="50%" stopColor="#00E4E0" stopOpacity="1" />
              <stop offset="100%" stopColor="#5CF7F2" stopOpacity="0.88" />
            </linearGradient>
            <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
              <stop offset="60%" stopColor="#00E4E0" stopOpacity="0" />
              <stop offset="88%" stopColor="#00E4E0" stopOpacity="0.26" />
              <stop offset="100%" stopColor="#00E4E0" stopOpacity="0" />
            </radialGradient>
            <clipPath id={clipId}>
              <circle cx="27" cy="27" r="15.5" />
            </clipPath>
          </defs>

          {/* Subtle atmospheric aura */}
          <circle cx="27" cy="27" r="21" fill={`url(#${glowId})`} />

          {/* Back arc of tilted ring (left -> right behind planet, matching right -> left front) */}
          <g transform={`rotate(${safeTilt} 27 27)`}>
            <path
              d="M 2.5 27 A 24.5 6.8 0 0 1 51.5 27"
              stroke={`url(#${ringBackId})`}
              strokeWidth="3.2"
              strokeLinecap="round"
              fill="none"
            />
            <motion.path
              key={`ring-back-${speedKey}`}
              d="M 2.5 27 A 24.5 6.8 0 0 1 51.5 27"
              stroke="#B2FFFC"
              strokeOpacity="0.45"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeDasharray="6 14"
              fill="none"
              animate={isRotating ? { strokeDashoffset: [0, -20] } : undefined}
              transition={
                isRotating
                  ? { duration: ringDur, repeat: Infinity, ease: "linear" }
                  : undefined
              }
            />
          </g>

          {/* Planet base sphere */}
          <circle cx="27" cy="27" r="15.5" fill={`url(#${sphereGradId})`} />

          {/* Surface craters & atmospheric bands rotating left -> right */}
          <g clipPath={`url(#${clipId})`}>
            <motion.g
              key={`planet-surf-${speedKey}`}
              animate={isRotating ? { x: [-34, 0] } : { x: -12 }}
              transition={
                isRotating
                  ? {
                      duration: planetDur,
                      repeat: Infinity,
                      ease: "linear",
                    }
                  : undefined
              }
            >
              {[0, 34].map((offset) => (
                <g key={offset} transform={`translate(${offset}, 0)`}>
                  <path
                    d="M8 19.5 Q25 17.5 42 20"
                    stroke="#A6FFFA"
                    strokeOpacity="0.34"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    fill="none"
                  />
                  <path
                    d="M6 26.5 Q25 29 44 25.5"
                    stroke="#006164"
                    strokeOpacity="0.45"
                    strokeWidth="3"
                    strokeLinecap="round"
                    fill="none"
                  />
                  <path
                    d="M9 34 Q25 32 42 35"
                    stroke="#52FFF8"
                    strokeOpacity="0.26"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    fill="none"
                  />
                  <circle cx="19" cy="22" r="2.2" fill="#007375" fillOpacity="0.45" />
                  <circle cx="31" cy="30" r="2.8" fill="#005559" fillOpacity="0.42" />
                  <circle cx="25" cy="17" r="1.4" fill="#B2FFFC" fillOpacity="0.4" />
                  <circle cx="15" cy="31" r="1.6" fill="#006D70" fillOpacity="0.48" />
                </g>
              ))}
            </motion.g>

            {/* 3D crescent shading & specular rim */}
            <circle
              cx="27"
              cy="27"
              r="15.5"
              fill="none"
              stroke="rgba(255, 255, 255, 0.3)"
              strokeWidth="0.9"
            />
          </g>

          {/* Front arc of tilted planetary ring rotating right -> left */}
          <g transform={`rotate(${safeTilt} 27 27)`}>
            <path
              d="M 51.5 27 A 24.5 6.8 0 0 1 2.5 27"
              stroke={`url(#${ringFrontId})`}
              strokeWidth="3.4"
              strokeLinecap="round"
              fill="none"
            />
            <motion.path
              key={`ring-front-${speedKey}`}
              d="M 51.5 27 A 24.5 6.8 0 0 1 2.5 27"
              stroke="#FFFFFF"
              strokeOpacity="0.72"
              strokeWidth="1.45"
              strokeLinecap="round"
              strokeDasharray="7 13"
              fill="none"
              animate={isRotating ? { strokeDashoffset: [0, -20] } : undefined}
              transition={
                isRotating
                  ? { duration: ringDur, repeat: Infinity, ease: "linear" }
                  : undefined
              }
            />
            <motion.path
              key={`ring-inner-${speedKey}`}
              d="M 49.5 27.3 A 22.5 5.4 0 0 1 4.5 27.3"
              stroke="#E6FFFF"
              strokeOpacity="0.55"
              strokeWidth="0.9"
              strokeLinecap="round"
              strokeDasharray="4 10"
              fill="none"
              animate={isRotating ? { strokeDashoffset: [0, -14] } : undefined}
              transition={
                isRotating
                  ? { duration: innerRingDur, repeat: Infinity, ease: "linear" }
                  : undefined
              }
            />
          </g>
        </svg>
      </div>

      {/* Bottom-right subtle quick-jump buttons */}
      <div
        data-no-drag="true"
        onMouseEnter={() => setControlsHovered(true)}
        onMouseLeave={() => setControlsHovered(false)}
        style={{
          position: "absolute",
          right: 11,
          bottom: 4,
          zIndex: 6,
          display: "flex",
          alignItems: "center",
          gap: 4,
          opacity: controlsHovered ? 0.95 : 0.42,
          transition: "opacity 0.18s ease",
        }}
      >
        {quickButtons.map((btn) => (
          <motion.button
            key={btn.id}
            type="button"
            title={`Jump to ${btn.label}`}
            aria-label={`Jump to ${btn.label}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onJumpToCard?.(btn.id);
            }}
            whileHover={{ scale: 1.08, backgroundColor: btn.accent }}
            whileTap={{ scale: 0.94 }}
            style={{
              height: 17,
              minWidth: 20,
              padding: btn.badge ? "0 5px" : "0 5px",
              borderRadius: 999,
              ...(glass
                ? BLACK_GLASS_PILL
                : {
                    border: "1px solid rgba(255, 255, 255, 0.18)",
                    background: "rgba(12, 14, 18, 0.72)",
                    backdropFilter: "blur(6px)",
                  }),
              color: "#F8FAFC",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 3,
              cursor: "pointer",
              fontSize: 9,
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              outline: "none",
            }}
          >
            {btn.icon}
            {btn.badge !== undefined && <span>{btn.badge}</span>}
          </motion.button>
        ))}
      </div>

      {/* One-shot Notification Banner overlay */}
      <AnimatePresence>
        {activeToast && (
          <motion.div
            key={activeToast.id}
            data-no-drag="true"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onNotificationClick?.(activeToast);
            }}
            initial={{ opacity: 0, y: -14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.97 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 20,
              borderRadius: 23,
              background: glass
                ? "linear-gradient(135deg, rgba(24, 27, 36, 0.88) 0%, rgba(8, 10, 14, 0.94) 100%)"
                : "linear-gradient(135deg, rgba(16, 22, 34, 0.97) 0%, rgba(9, 11, 16, 0.98) 100%)",
              border: glass
                ? "1px solid rgba(255, 255, 255, 0.18)"
                : "1px solid rgba(0, 228, 224, 0.38)",
              boxShadow: glass
                ? "inset 0 1px 0 rgba(255, 255, 255, 0.22)"
                : "inset 0 1px 0 rgba(255, 255, 255, 0.12)",
              backdropFilter: glass ? "blur(20px)" : undefined,
              padding: "8px 14px",
              display: "flex",
              alignItems: "center",
              gap: 10,
              cursor: "pointer",
              overflow: "hidden",
            }}
          >
            {activeToast.appIconDataUrl ? (
              <img
                src={activeToast.appIconDataUrl}
                alt={activeToast.appName}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  objectFit: "cover",
                  flexShrink: 0,
                  border: "1px solid rgba(255,255,255,0.14)",
                }}
              />
            ) : (
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  background:
                    "linear-gradient(135deg, rgba(0, 228, 224, 0.24), rgba(56, 189, 248, 0.14))",
                  border: "1px solid rgba(0, 228, 224, 0.35)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <Bell size={16} color="#00E4E0" />
              </div>
            )}

            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: 9,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  color: "#00E4E0",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {activeToast.appName || "Notification"}
                {activeToast.isBrowser ? " · Browser" : ""}
              </div>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  color: "#F8FAFC",
                  lineHeight: 1.25,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  marginTop: 1,
                }}
              >
                {activeToast.title || activeToast.appName}
              </div>
              {activeToast.body && (
                <div
                  style={{
                    fontSize: 11,
                    color: "#CBD5E1",
                    lineHeight: 1.25,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    marginTop: 1,
                  }}
                >
                  {activeToast.body}
                </div>
              )}
            </div>

            {onDismissToast && (
              <button
                type="button"
                aria-label="Dismiss notification"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onDismissToast();
                }}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 999,
                  border: "none",
                  background: "rgba(255, 255, 255, 0.1)",
                  color: "#CBD5E1",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                <X size={11} />
              </button>
            )}

            {/* 4s expiry progress line */}
            <motion.div
              key={`toast-bar-${activeToast.id}`}
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: 4, ease: "linear" }}
              style={{
                position: "absolute",
                left: 16,
                right: 16,
                bottom: 0,
                height: 2,
                transformOrigin: "left",
                borderRadius: 2,
                background: "linear-gradient(90deg, #00E4E0, #38BDF8)",
                opacity: 0.85,
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default IdleCard;
