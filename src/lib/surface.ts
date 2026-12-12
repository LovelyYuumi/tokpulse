import { call, inTauri } from "./collector";
import type { RangeKey } from "./types";

const rawSurface = new URLSearchParams(window.location.search).get("surface");
export const surfaceMode: "hud" | "popover" | "panel" =
  rawSurface === "hud" ? "hud" : rawSurface === "popover" ? "popover" : "panel";

export const isHudSurface = surfaceMode === "hud";
export const isPopoverSurface = surfaceMode === "popover";

export function openMainWindow(range: RangeKey = "today", page?: "quotaHistory" | "dashboard") {
  if (inTauri) return call("open_main_window", page ? { range, page } : { range });
  const params = new URLSearchParams({ range });
  if (page) params.set("page", page);
  window.location.assign(`/?${params.toString()}`);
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
