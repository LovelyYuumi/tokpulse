import { call, inTauri } from "./collector";
import type { RangeKey } from "./types";

const rawSurface = new URLSearchParams(window.location.search).get("surface");
export const surfaceMode: "hud" | "popover" | "panel" =
  rawSurface === "hud" ? "hud" : rawSurface === "popover" ? "popover" : "panel";

export const isHudSurface = surfaceMode === "hud";
export const isPopoverSurface = surfaceMode === "popover";

export function openMainWindow(range: RangeKey = "today") {
  if (inTauri) return call("open_main_window", { range });
  window.location.assign(`/?range=${encodeURIComponent(range)}`);
}

export function hideMainWindow() {
  return call("hide_main_window");
}

export function hidePopover() {
  return call("hide_popover");
}

export function openSettingsWindow(tab?: string) {
  return call("open_settings_window", tab ? { tab } : undefined);
}
