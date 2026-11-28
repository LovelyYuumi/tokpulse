import { call, inTauri } from "./collector";
import type { RangeKey } from "./types";

export const isHudSurface = new URLSearchParams(window.location.search).get("surface") === "hud";

export function openMainWindow(range: RangeKey = "today") {
  if (inTauri) return call("open_main_window", { range });
  window.location.assign(`/?range=${encodeURIComponent(range)}`);
}

export function hideMainWindow() {
  return call("hide_main_window");
}
