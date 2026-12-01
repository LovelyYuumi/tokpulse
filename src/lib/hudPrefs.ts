import { call, inTauri } from "./collector";
import { getPref, setPref } from "./prefs";

export type DockEdge = "none" | "left" | "right" | "top";

export interface HudConfig {
  visible: boolean;
  expanded: boolean;
  dock_edge: DockEdge;
  x: number | null;
  y: number | null;
  auto_hide_docked: boolean;
  auto_dock: boolean;
  locked: boolean;
  global_shortcut: string;
  hud_shortcut: string;
}

export type HudCompactMetric = "both" | "tokens" | "cost";
export type HudStyle = "minimal" | "detailed";

export const HUD_OPACITY_KEY = "hudOpacity";
export const HUD_ALERT_THRESHOLD_KEY = "hudAlertThreshold";
export const HUD_AUTO_CYCLE_KEY = "hudAutoCycle";
export const HUD_CYCLE_SECONDS_KEY = "hudCycleSeconds";
export const HUD_COMPACT_METRIC_KEY = "hudCompactMetric";
export const HUD_SKIP_FULL_KEY = "hudSkipFullWindows";
export const HUD_STYLE_KEY = "hudStyle";

export const DEFAULT_HUD_CONFIG: HudConfig = {
  visible: true,
  expanded: false,
  dock_edge: "none",
  x: null,
  y: null,
  auto_hide_docked: true,
  auto_dock: true,
  locked: false,
  global_shortcut: "CommandOrControl+P",
  hud_shortcut: "CommandOrControl+Shift+H",
};

export function hudOpacity(): number {
  const val = getPref<number>(HUD_OPACITY_KEY, 0.90);
  return Number.isFinite(val) ? Math.min(1, Math.max(0.55, val)) : 0.90;
}

export function hudStyle(): HudStyle {
  const val = getPref<string>(HUD_STYLE_KEY, "minimal");
  return val === "detailed" ? "detailed" : "minimal";
}

export function setHudStyle(style: HudStyle) {
  setPref(HUD_STYLE_KEY, style);
}

export function hudSkipFullWindows(): boolean {
  return getPref<boolean>(HUD_SKIP_FULL_KEY, false);
}

export function hudAlertThreshold(): number {
  const val = getPref<number>(HUD_ALERT_THRESHOLD_KEY, 20);
  return Number.isFinite(val) ? Math.min(50, Math.max(5, Math.round(val))) : 20;
}

export function hudAutoCycle(): boolean {
  return getPref<boolean>(HUD_AUTO_CYCLE_KEY, false);
}

export function hudCycleSeconds(): number {
  const val = getPref<number>(HUD_CYCLE_SECONDS_KEY, 12);
  return Number.isFinite(val) ? Math.min(60, Math.max(4, Math.round(val))) : 12;
}

export function hudCompactMetric(): HudCompactMetric {
  const val = getPref<string>(HUD_COMPACT_METRIC_KEY, "both");
  if (val === "tokens" || val === "cost" || val === "both") return val;
  return "both";
}

export function setHudCompactMetric(metric: HudCompactMetric) {
  setPref(HUD_COMPACT_METRIC_KEY, metric);
}

export async function fetchHudState(): Promise<HudConfig> {
  if (!inTauri) return DEFAULT_HUD_CONFIG;
  return (await call<HudConfig>("hud_get_state")) ?? DEFAULT_HUD_CONFIG;
}

export async function setHudVisible(visible: boolean): Promise<HudConfig> {
  if (!inTauri) return { ...DEFAULT_HUD_CONFIG, visible };
  return (await call<HudConfig>("hud_set_visible", { visible })) ?? DEFAULT_HUD_CONFIG;
}

export async function setHudSize(expanded: boolean, width: number, height: number): Promise<HudConfig | undefined> {
  return call<HudConfig>("hud_set_size", { expanded, width, height });
}

export async function snapHudToEdge(autoDock?: boolean): Promise<HudConfig | undefined> {
  return call<HudConfig>("hud_snap_to_edge", { autoDock });
}

export async function undockHud(): Promise<HudConfig | undefined> {
  return call<HudConfig>("hud_undock");
}

export async function updateHudNativePrefs(patch: {
  auto_dock?: boolean;
  auto_hide_docked?: boolean;
  locked?: boolean;
}): Promise<HudConfig | undefined> {
  return call<HudConfig>("hud_update_prefs", {
    autoDock: patch.auto_dock,
    autoHideDocked: patch.auto_hide_docked,
    locked: patch.locked,
  });
}

export async function saveGlobalShortcuts(globalShortcut: string, hudShortcut: string): Promise<HudConfig> {
  if (!inTauri) {
    return { ...DEFAULT_HUD_CONFIG, global_shortcut: globalShortcut, hud_shortcut: hudShortcut };
  }
  const updated = await call<HudConfig>("set_global_shortcuts", {
    globalShortcut,
    hudShortcut,
  });
  return updated ?? DEFAULT_HUD_CONFIG;
}

export interface HudContextLabels {
  switch_mode: string;
  toggle_lock: string;
  toggle_expand: string;
  open_popover: string;
  open_panel: string;
  hide_hud: string;
}

export async function showHudContextMenu(labels: HudContextLabels): Promise<void> {
  if (!inTauri) return;
  await call("hud_show_context_menu", { labels });
}

export async function isHudCursorInside(): Promise<boolean> {
  if (!inTauri) return true;
  const inside = await call<boolean>("hud_is_cursor_inside");
  return inside ?? true;
}
