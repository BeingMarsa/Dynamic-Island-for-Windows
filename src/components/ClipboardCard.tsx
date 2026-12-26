import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Clipboard as ClipboardIcon } from "lucide-react";
import { ClipboardItem, UiTheme } from "../types";
import {
  BLACK_GLASS_PILL,
  BLACK_GLASS_SHEEN,
  BLACK_GLASS_SHELL,
  isBlackGlass,
} from "../theme";

export interface ClipboardCardProps {
  items: ClipboardItem[];
  theme?: UiTheme;
  onCopyItem: (id: number) => void | boolean | Promise<boolean | void>;
  onDeleteItem: (id: number) => void;
  onClearAll: () => void;
  onDragStart?: (e: React.MouseEvent) => void;
}

const MAX_STACK_ITEMS = 7;

export const ClipboardCard: React.FC<ClipboardCardProps> = ({
  items,
  theme = "black-glass",
  onCopyItem,
  onDeleteItem,
  onClearAll,
  onDragStart,
}) => {
  const glass = isBlackGlass(theme);
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const visibleItems = items.slice(0, MAX_STACK_ITEMS);

  const triggerCopiedFeedback = (id: number) => {
    setCopiedId(id);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedId((cur) => (cur === id ? null : cur));
      copiedTimerRef.current = null;
    }, 1200);
  };

  const handleRowClick = async (id: number) => {
    try {
      const result = await onCopyItem(id);
      if (result !== false) {
        triggerCopiedFeedback(id);
      }
    } catch {
      // ignore clipboard copy errors
    }
  };

  return (
    <div
      onMouseDown={onDragStart}
      style={{
        width: 394,
        height: 193,
        borderRadius: 23,
        ...(glass
          ? BLACK_GLASS_SHELL
          : {
              background:
                "linear-gradient(142deg, rgb(98, 7, 9) 0%, rgb(162, 30, 108) 52%, rgb(227, 53, 207) 100%)",
              border: "1px solid rgba(255, 255, 255, 0.16)",
              boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.22)",
            }),
        padding: "10px 15px 11px 15px",
        display: "flex",
        flexDirection: "column",
        position: "relative",
        overflow: "hidden",
        userSelect: "none",
      }}
    >
      {/* Subtle top specular highlight */}
      <div
        aria-hidden="true"
        style={
          glass
            ? BLACK_GLASS_SHEEN
            : {
                position: "absolute",
                inset: 0,
                background:
                  "radial-gradient(120% 70% at 15% 0%, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0) 60%)",
                pointerEvents: "none",
              }
        }
      />
      {glass && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            right: -30,
            bottom: -35,
            width: 190,
            height: 130,
            borderRadius: "999px",
            background:
              "radial-gradient(circle, rgba(168, 85, 247, 0.12) 0%, transparent 70%)",
            pointerEvents: "none",
          }}
        />
      )}

      {/* Header Row */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 6,
          position: "relative",
          zIndex: 40,
          flexShrink: 0,
        }}
      >
        <span
          style={{
            fontFamily: "'Jim Nightshade', cursive",
            fontSize: 24,
            lineHeight: "24px",
            color: "#ffffff",
            letterSpacing: "0.02em",
            textShadow: "0 2px 6px rgba(0, 0, 0, 0.35)",
            paddingLeft: 3,
          }}
        >
          Clipboard
        </span>

        <motion.button
          type="button"
          disabled={visibleItems.length === 0}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (visibleItems.length > 0) {
              onClearAll();
            }
          }}
          whileHover={
            visibleItems.length > 0
              ? {
                  scale: 1.04,
                  backgroundColor: glass
                    ? "rgba(255, 255, 255, 0.18)"
                    : "rgba(255, 255, 255, 0.28)",
                }
              : undefined
          }
          whileTap={visibleItems.length > 0 ? { scale: 0.95 } : undefined}
          style={{
            ...(glass
              ? BLACK_GLASS_PILL
              : {
                  border: "1px solid rgba(255, 255, 255, 0.32)",
                  backgroundColor: "rgba(255, 255, 255, 0.15)",
                  backdropFilter: "blur(6px)",
                }),
            color: "#ffffff",
            fontFamily: "'Jost', sans-serif",
            fontSize: 10,
            fontWeight: 500,
            letterSpacing: "0.02em",
            padding: "3px 10px",
            borderRadius: 999,
            cursor: visibleItems.length > 0 ? "pointer" : "default",
            opacity: visibleItems.length > 0 ? 1 : 0.42,
            lineHeight: 1.2,
          }}
          title={
            visibleItems.length > 0
              ? "Clear all clipboard items"
              : "Clipboard is empty"
          }
        >
          Clear All
        </motion.button>
      </div>

      {/* Body: Empty State or LIFO Stack */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: visibleItems.length === 0 ? "center" : "flex-start",
          position: "relative",
          zIndex: 10,
          paddingTop: 2,
        }}
      >
        {visibleItems.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              padding: "14px 18px",
              borderRadius: 14,
              background: "rgba(0, 0, 0, 0.2)",
              border: "1px dashed rgba(255, 255, 255, 0.28)",
              textAlign: "center",
              width: "92%",
            }}
          >
            <ClipboardIcon size={18} color="rgba(255, 255, 255, 0.85)" />
            <div
              style={{
                fontFamily: "'Jost', sans-serif",
                fontSize: 12,
                fontWeight: 500,
                color: "#ffffff",
              }}
            >
              No copied items yet
            </div>
            <div
              style={{
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: 9.5,
                color: "rgba(255, 255, 255, 0.72)",
              }}
            >
              Copy text anywhere to build your 7-item stack
            </div>
          </motion.div>
        ) : (
          <AnimatePresence initial={false} mode="popLayout">
            {visibleItems.map((item, idx) => {
              const isHovered = hoveredId === item.id;
              const isCopied = copiedId === item.id;
              const baseZIndex = MAX_STACK_ITEMS - idx;
              const previewText = item.text.replace(/\s+/g, " ").trim() || "(empty)";

              return (
                <motion.div
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: -8, scale: 0.96 }}
                  animate={{
                    opacity: 1,
                    y: isHovered ? -2 : 0,
                    scale: isHovered ? 1.03 : 1,
                    zIndex: isHovered ? 35 : baseZIndex,
                    boxShadow: isHovered
                      ? glass
                        ? "0 6px 18px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255, 255, 255, 0.28)"
                        : "0 6px 16px rgba(163, 0, 0, 0.45), 0 0 10px rgba(255, 110, 110, 0.45)"
                      : glass
                      ? "0 2px 8px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.12)"
                      : "0 2px 5px rgba(0, 0, 0, 0.28)",
                  }}
                  exit={{ opacity: 0, x: 18, scale: 0.92 }}
                  transition={{
                    type: "spring",
                    stiffness: 480,
                    damping: 30,
                    mass: 0.7,
                  }}
                  onMouseEnter={() => setHoveredId(item.id)}
                  onMouseLeave={() =>
                    setHoveredId((cur) => (cur === item.id ? null : cur))
                  }
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRowClick(item.id);
                  }}
                  title={item.text}
                  style={{
                    width: `calc(100% - ${idx * 8}px)`,
                    height: 23,
                    marginTop: idx === 0 ? 0 : -4,
                    paddingTop: idx === 0 ? 0 : 2.5,
                    paddingLeft: 4,
                    paddingRight: 4,
                    borderRadius: 7,
                    backgroundColor: glass
                      ? isHovered
                        ? "rgba(38, 42, 52, 0.92)"
                        : "rgba(22, 24, 31, 0.88)"
                      : isHovered
                      ? "#ececec"
                      : "#d9d9d9",
                    backdropFilter: glass ? "blur(12px)" : undefined,
                    border: glass
                      ? isHovered
                        ? "1px solid rgba(255, 255, 255, 0.42)"
                        : "1px solid rgba(255, 255, 255, 0.14)"
                      : isHovered
                      ? "1.5px solid #a30000"
                      : "1.5px solid rgba(255, 255, 255, 0.36)",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    cursor: "pointer",
                    position: "relative",
                    flexShrink: 0,
                    transition: "background-color 0.14s ease, border-color 0.14s ease",
                  }}
                >
                  {/* Number Badge 1..7 */}
                  <span
                    style={{
                      width: 15,
                      height: 15,
                      borderRadius: 4,
                      backgroundColor: glass
                        ? isCopied
                          ? "rgba(34, 197, 94, 0.28)"
                          : "rgba(255, 255, 255, 0.14)"
                        : isCopied
                        ? "#dcfce7"
                        : "#ffffff",
                      color: glass
                        ? isCopied
                          ? "#86efac"
                          : "#f8fafc"
                        : isCopied
                        ? "#15803d"
                        : "#000000",
                      fontFamily: "'Jersey 25', sans-serif",
                      fontSize: 12,
                      lineHeight: "15px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      boxShadow: "0 1px 2px rgba(0, 0, 0, 0.12)",
                    }}
                  >
                    {isCopied ? <Check size={10} strokeWidth={3} /> : idx + 1}
                  </span>

                  {/* Copied Text Preview */}
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: 10,
                      fontWeight: 400,
                      color: glass ? "#f8fafc" : "#000000",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      lineHeight: 1.2,
                    }}
                  >
                    {previewText}
                  </span>

                  {/* Quick "Copied!" Micro-feedback */}
                  <AnimatePresence>
                    {isCopied && (
                      <motion.span
                        initial={{ opacity: 0, scale: 0.85 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.85 }}
                        transition={{ duration: 0.15 }}
                        style={{
                          fontFamily: "'JetBrains Mono', monospace",
                          fontSize: 8.5,
                          fontWeight: 700,
                          color: glass ? "#86efac" : "#15803d",
                          backgroundColor: glass
                            ? "rgba(22, 163, 74, 0.28)"
                            : "#dcfce7",
                          border: glass
                            ? "1px solid rgba(134, 239, 172, 0.42)"
                            : "1px solid #86efac",
                          borderRadius: 4,
                          padding: "1px 4px",
                          lineHeight: 1.1,
                          flexShrink: 0,
                        }}
                      >
                        Copied!
                      </motion.span>
                    )}
                  </AnimatePresence>

                  {/* Remove (×) Button */}
                  <motion.button
                    type="button"
                    aria-label={`Remove clipboard item ${idx + 1}`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteItem(item.id);
                    }}
                    whileHover={{
                      scale: 1.1,
                      backgroundColor: glass
                        ? "rgba(239, 68, 68, 0.35)"
                        : "#fee2e2",
                    }}
                    whileTap={{ scale: 0.9 }}
                    style={{
                      width: 15,
                      height: 15,
                      borderRadius: 4,
                      backgroundColor: glass
                        ? "rgba(255, 255, 255, 0.13)"
                        : "#ffffff",
                      border: "none",
                      padding: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      flexShrink: 0,
                      boxShadow: "0 1px 2px rgba(0, 0, 0, 0.12)",
                    }}
                    title="Remove from stack"
                  >
                    <svg
                      width="8"
                      height="8"
                      viewBox="0 0 9.34799 9.46899"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      aria-hidden="true"
                    >
                      <line
                        x1="1.0607"
                        y1="8.28729"
                        x2="8.28733"
                        y2="1.06066"
                        stroke={glass ? "#f8fafc" : "#000000"}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      <line
                        x1="8.28675"
                        y1="8.40835"
                        x2="1.06068"
                        y2="1.18203"
                        stroke={glass ? "#f8fafc" : "#000000"}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </motion.button>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
};

export default ClipboardCard;
