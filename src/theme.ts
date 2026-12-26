import type { CSSProperties } from "react";
import type { UiTheme } from "./types";

export const BLACK_GLASS_SHELL = {
  background:
    "linear-gradient(156deg, rgba(24, 26, 33, 0.78) 0%, rgba(10, 11, 15, 0.85) 54%, rgba(4, 5, 8, 0.90) 100%)",
  border: "1px solid rgba(255, 255, 255, 0.14)",
  boxShadow:
    "inset 0 1px 0 rgba(255, 255, 255, 0.22), inset 0 -1px 0 rgba(255, 255, 255, 0.04)",
  backdropFilter: "blur(22px) saturate(145%)",
  WebkitBackdropFilter: "blur(22px) saturate(145%)",
} as const satisfies CSSProperties;

export const BLACK_GLASS_SHEEN = {
  position: "absolute",
  inset: 0,
  background: [
    "linear-gradient(135deg, rgba(255, 255, 255, 0.10) 0%, rgba(255, 255, 255, 0.025) 28%, rgba(255, 255, 255, 0) 56%)",
    "radial-gradient(110% 60% at 85% 110%, rgba(255, 255, 255, 0.04) 0%, rgba(255, 255, 255, 0) 62%)",
  ].join(", "),
  pointerEvents: "none",
} as const satisfies CSSProperties;

export const BLACK_GLASS_TILE = {
  backgroundColor: "rgba(255, 255, 255, 0.075)",
  border: "1px solid rgba(255, 255, 255, 0.14)",
  boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.12)",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
} as const satisfies CSSProperties;

export const BLACK_GLASS_PILL = {
  backgroundColor: "rgba(255, 255, 255, 0.09)",
  border: "1px solid rgba(255, 255, 255, 0.18)",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
} as const satisfies CSSProperties;

export function isBlackGlass(theme?: UiTheme): boolean {
  return theme !== "classic";
}
