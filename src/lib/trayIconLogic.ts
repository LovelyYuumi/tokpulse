export type TrayIconStyle = "pulse" | "ring" | "capsule" | "bars" | "spark" | "dot";
export type TrayIconColor = "auto" | "health" | "cyan" | "gemini" | "claude" | "amber";
export const DEFAULT_TRAY_ICON_COLOR: TrayIconColor = "cyan";
export type TrayDensity = "dual" | "single" | "icon";
export type TrayHealth = "healthy" | "warn" | "critical" | "neutral";

export interface TrayColorSpec {
  primary: string;
  secondary: string;
  isTemplate: boolean;
}

export function resolveTrayColors(
  color: TrayIconColor,
  health: TrayHealth,
  isLightOs: boolean,
  isMac: boolean,
): TrayColorSpec {
  switch (color) {
    case "health":
      if (health === "critical") return { primary: "#EF4444", secondary: "#F87171", isTemplate: false };
      if (health === "warn") return { primary: "#F59E0B", secondary: "#FBBF24", isTemplate: false };
      if (health === "healthy") return { primary: "#10B981", secondary: "#34D399", isTemplate: false };
      return { primary: "#2DD4BF", secondary: "#38BDF8", isTemplate: false };
    case "cyan":
      return { primary: "#2DD4BF", secondary: "#38BDF8", isTemplate: false };
    case "gemini":
      return { primary: "#8B5CF6", secondary: "#A78BFA", isTemplate: false };
    case "claude":
      return { primary: "#EB8566", secondary: "#F59E0B", isTemplate: false };
    case "amber":
      return { primary: "#F59E0B", secondary: "#FDE047", isTemplate: false };
    case "auto":
    default:
      if (isMac) {
        return { primary: "#FFFFFF", secondary: "#FFFFFF", isTemplate: true };
      }
      return isLightOs
        ? { primary: "#111827", secondary: "#1E293B", isTemplate: false }
        : { primary: "#F8FAFC", secondary: "#CBD5E1", isTemplate: false };
  }
}

export function quantizeRemainingPct(pct: number | null | undefined): number {
  if (pct == null || !Number.isFinite(pct)) return -1;
  const clamped = Math.min(100, Math.max(0, pct));
  return Math.round(clamped / 5) * 5;
}

export function trayIconSignature(
  style: TrayIconStyle,
  color: TrayIconColor,
  remainingPct: number | null | undefined,
  health: TrayHealth,
  isLightOs: boolean,
  isMac: boolean,
): string {
  const pctBucket = style === "ring" ? quantizeRemainingPct(remainingPct) : -1;
  const healthPart = color === "health" ? health : "-";
  const themePart = !isMac && color === "auto" ? (isLightOs ? "L" : "D") : "-";
  return `${style}:${color}:${pctBucket}:${healthPart}:${themePart}:${isMac ? "M" : "W"}`;
}
