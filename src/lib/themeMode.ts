import { FONT_SIZE_KEY, fontScale } from "../ui/theme.ts";
import { applyAppearance, effectKeys } from "../themes/appearance.ts";
import { getPref, onPrefChanged, setPref } from "./prefs.ts";

export type ThemeMode = "dark" | "light" | "system";
export const THEME_MODE_KEY = "tokpulseThemeMode";

export function selectedThemeMode(): ThemeMode {
  const raw = getPref<string>(THEME_MODE_KEY, "system");
  return raw === "dark" || raw === "light" || raw === "system" ? raw : "system";
}

export function resolvedTheme(mode: ThemeMode = selectedThemeMode()): "dark" | "light" {
  if (mode !== "system") return mode;
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches) {
    return "light";
  }
  return "dark";
}

export function applyTheme(mode: ThemeMode = selectedThemeMode()) {
  if (typeof document === "undefined") return;
  const resolved = resolvedTheme(mode);
  const root = document.documentElement;
  if (root.dataset.theme !== resolved) {
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
  }
  const scale = fontScale();
  if (scale === 1) root.style.removeProperty("--ui-scale");
  else root.style.setProperty("--ui-scale", String(scale));
  applyAppearance(resolved);
}

export function setThemeMode(mode: ThemeMode) {
  setPref(THEME_MODE_KEY, mode);
}

export function initThemeListener() {
  applyTheme();
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia?.("(prefers-color-scheme: light)");
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const onChange = () => applyTheme();
  const popover = document.documentElement.dataset.surface === "popover";
  if (popover) document.addEventListener("visibilitychange", onChange);
  reduced?.addEventListener?.("change", onChange);
  mq?.addEventListener?.("change", onChange);
  const offPref = onPrefChanged((key) => {
    if (key === FONT_SIZE_KEY || key === null || key === THEME_MODE_KEY || effectKeys.includes(key)) applyTheme();
  });
  return () => {
    if (popover) document.removeEventListener("visibilitychange", onChange);
    mq?.removeEventListener?.("change", onChange);
    reduced?.removeEventListener?.("change", onChange);
    offPref();
  };
}
