/// <reference types="vite/client" />
import React from "react";
import { motion } from "framer-motion";
import type { SystemStats, UiTheme } from "../types";
import {
  BLACK_GLASS_SHEEN,
  BLACK_GLASS_SHELL,
  BLACK_GLASS_TILE,
  isBlackGlass,
} from "../theme";
import hwCpuIcon from "../assets/figma/hw_cpu.svg";
import hwRamIcon from "../assets/figma/hw_ram.svg";
import hwStorageIcon from "../assets/figma/hw_storage.svg";
import hwBatteryIcon from "../assets/figma/hw_battery.svg";
import hwGpuIcon from "../assets/figma/hw_gpu.svg";
import hwEthernetIcon from "../assets/figma/hw_ethernet.svg";

export interface HardwareCardProps {
  stats: SystemStats | null;
  theme?: UiTheme;
  onMouseDown?: React.MouseEventHandler<HTMLDivElement>;
  className?: string;
}

interface MetricPillProps {
  icon: string;
  label: string;
  value: string;
  sublabel?: string;
  sublabelColor?: string;
  barPercent: number;
  barColor: string;
  pulseActive?: boolean;
  glass?: boolean;
}

const FALLBACK_STATS: SystemStats = {
  cpuPercent: 0,
  ramPercent: 0,
  ramUsedGb: 0,
  ramTotalGb: 0,
  storagePercent: 0,
  gpuPercent: 0,
  networkMbps: 0,
  batteryPercent: null,
  isCharging: false,
};

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function getUsageBarColor(percent: number, glass: boolean): string {
  const clamped = clampPercent(percent);
  if (clamped >= 80) return glass ? "#ef4444" : "#991b1b";
  if (clamped >= 50) return glass ? "#f59e0b" : "#d97706";
  return glass ? "#22c55e" : "#15803d";
}

function getBatteryBarColor(
  batteryPercent: number | null,
  isCharging: boolean,
  glass: boolean
): string {
  if (isCharging) return glass ? "#2dd4bf" : "#0d9488";
  if (batteryPercent == null) return glass ? "#22c55e" : "#15803d";
  if (batteryPercent <= 20) return glass ? "#ef4444" : "#991b1b";
  if (batteryPercent <= 45) return glass ? "#f59e0b" : "#d97706";
  return glass ? "#22c55e" : "#15803d";
}

function getNetworkActivityPercent(networkMbps: number): number {
  if (!Number.isFinite(networkMbps) || networkMbps <= 0.05) return 0;
  return clampPercent(
    Math.max(8, (Math.log10(networkMbps + 1) / Math.log10(101)) * 100)
  );
}

function getNetworkBarColor(networkMbps: number, glass: boolean): string {
  if (networkMbps >= 75) return glass ? "#ef4444" : "#991b1b";
  if (networkMbps >= 25) return glass ? "#f59e0b" : "#d97706";
  return glass ? "#2dd4bf" : "#0f766e";
}

function MetricPill({
  icon,
  label,
  value,
  sublabel,
  sublabelColor,
  barPercent,
  barColor,
  pulseActive = false,
  glass = true,
}: MetricPillProps) {
  const clamped = clampPercent(barPercent);

  return (
    <div
      style={{
        width: 129,
        height: 24,
        ...(glass
          ? {
              ...BLACK_GLASS_TILE,
              borderRadius: 6,
            }
          : {
              backgroundColor: "#c4c4c4",
              borderRadius: 3,
              boxShadow: "0 1px 2px rgba(0, 0, 0, 0.28)",
            }),
        position: "relative",
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        padding: "1px 5px 4px 5px",
        gap: 4,
      }}
      title={sublabel ? `${label}: ${value} (${sublabel})` : `${label}: ${value}`}
    >
      <img
        src={icon}
        alt={label}
        draggable={false}
        style={{
          width: 13,
          height: 13,
          objectFit: "contain",
          flexShrink: 0,
          filter: glass ? "brightness(0) invert(0.95)" : undefined,
        }}
      />

      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 3,
            lineHeight: 1,
          }}
        >
          <span
            style={{
              fontSize: 8.5,
              fontWeight: 700,
              color: glass ? "rgba(241, 245, 249, 0.85)" : "#000000",
              letterSpacing: "-0.01em",
              whiteSpace: "nowrap",
            }}
          >
            {label}
          </span>
          <span
            style={{
              fontSize: 8.5,
              fontWeight: 700,
              color: glass ? "#ffffff" : "#000000",
              fontVariantNumeric: "tabular-nums",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {value}
          </span>
        </div>

        {sublabel && (
          <div
            style={{
              fontSize: 6.5,
              fontWeight: 700,
              lineHeight: 1,
              marginTop: 1,
              color: sublabelColor ?? (glass ? "#94a3b8" : "#27272a"),
              textAlign: "right",
              whiteSpace: "nowrap",
            }}
          >
            {sublabel}
          </div>
        )}
      </div>

      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: 3,
          backgroundColor: glass ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.16)",
        }}
      >
        <motion.div
          initial={false}
          animate={{
            width: `${clamped}%`,
            backgroundColor: barColor,
            opacity: pulseActive ? [0.85, 1, 0.85] : 1,
          }}
          transition={{
            width: { duration: 0.45, ease: [0.22, 1, 0.36, 1] },
            backgroundColor: { duration: 0.35, ease: "easeOut" },
            opacity: pulseActive
              ? { duration: 1.4, repeat: Infinity, ease: "easeInOut" }
              : { duration: 0.2 },
          }}
          style={{
            height: "100%",
            borderRadius: clamped >= 99 ? 0 : "0 2px 2px 0",
          }}
        />
      </div>
    </div>
  );
}

export function HardwareCard({
  stats,
  theme = "black-glass",
  onMouseDown,
  className = "",
}: HardwareCardProps) {
  const glass = isBlackGlass(theme);
  const s = stats ?? FALLBACK_STATS;

  const cpuPct = clampPercent(s.cpuPercent);
  const ramPct = clampPercent(s.ramPercent);
  const storagePct = clampPercent(s.storagePercent);
  const gpuPct = clampPercent(s.gpuPercent);
  const batteryBarPct =
    s.batteryPercent != null ? clampPercent(s.batteryPercent) : 100;
  const networkPct = getNetworkActivityPercent(s.networkMbps);

  return (
    <div
      onMouseDown={onMouseDown}
      className={className}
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
                "radial-gradient(115% 125% at 16% 18%, rgba(68, 68, 0, 0.82) 0%, rgba(28, 66, 26, 0.92) 48%, rgb(0, 63, 47) 100%), rgb(0, 42, 32)",
              boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.14)",
              border: "1px solid rgba(255, 255, 255, 0.12)",
            }),
        padding: "10px 20px 12px 20px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        fontFamily: "'Space Grotesk', -apple-system, BlinkMacSystemFont, sans-serif",
      }}
    >
      {glass && <div aria-hidden="true" style={BLACK_GLASS_SHEEN} />}
      {glass && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            right: -35,
            bottom: -45,
            width: 210,
            height: 130,
            borderRadius: "999px",
            background:
              "radial-gradient(circle, rgba(16, 185, 129, 0.12) 0%, transparent 70%)",
            pointerEvents: "none",
          }}
        />
      )}
      <div
        style={{
          fontFamily: "'Love Ya Like A Sister', cursive",
          fontSize: 14,
          fontWeight: 400,
          lineHeight: "17px",
          color: "#ffffff",
          letterSpacing: "0.02em",
          textShadow: "0 1px 3px rgba(0, 0, 0, 0.4)",
          paddingLeft: 2,
          position: "relative",
          zIndex: 1,
        }}
      >
        Hardware Monitor
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "129px 129px",
          gridTemplateRows: "repeat(3, 24px)",
          gridAutoFlow: "column",
          justifyContent: "space-evenly",
          rowGap: 7,
          position: "relative",
          zIndex: 1,
        }}
      >
        {/* Left column */}
        <MetricPill
          icon={hwCpuIcon}
          label="CPU"
          value={`${s.cpuPercent.toFixed(0)}%`}
          barPercent={cpuPct}
          barColor={getUsageBarColor(cpuPct, glass)}
          glass={glass}
        />
        <MetricPill
          icon={hwRamIcon}
          label="RAM"
          value={`${s.ramUsedGb.toFixed(1)} / ${s.ramTotalGb.toFixed(0)} GB`}
          barPercent={ramPct}
          barColor={getUsageBarColor(ramPct, glass)}
          glass={glass}
        />
        <MetricPill
          icon={hwStorageIcon}
          label="Storage"
          value={`${s.storagePercent.toFixed(0)}%`}
          barPercent={storagePct}
          barColor={getUsageBarColor(storagePct, glass)}
          glass={glass}
        />

        {/* Right column */}
        <MetricPill
          icon={hwBatteryIcon}
          label="Battery"
          value={s.batteryPercent != null ? `${s.batteryPercent}%` : "AC"}
          sublabel={s.isCharging ? "Charging" : "On Battery"}
          sublabelColor={
            glass
              ? s.isCharging
                ? "#34d399"
                : "#94a3b8"
              : s.isCharging
              ? "#065f46"
              : "#3f3f46"
          }
          barPercent={batteryBarPct}
          barColor={getBatteryBarColor(s.batteryPercent, s.isCharging, glass)}
          pulseActive={s.isCharging}
          glass={glass}
        />
        <MetricPill
          icon={hwGpuIcon}
          label="GPU"
          value={`${s.gpuPercent.toFixed(0)}%`}
          barPercent={gpuPct}
          barColor={getUsageBarColor(gpuPct, glass)}
          glass={glass}
        />
        <MetricPill
          icon={hwEthernetIcon}
          label="Ethernet"
          value={`${s.networkMbps.toFixed(1)} Mb/s`}
          barPercent={networkPct}
          barColor={getNetworkBarColor(s.networkMbps, glass)}
          pulseActive={s.networkMbps > 0.2}
          glass={glass}
        />
      </div>
    </div>
  );
}

export default HardwareCard;
