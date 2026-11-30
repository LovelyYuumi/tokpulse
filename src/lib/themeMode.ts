import { getPref, onPrefChanged, setPref } from "./prefs";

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
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

export function setThemeMode(mode: ThemeMode) {
  setPref(THEME_MODE_KEY, mode);
  applyTheme(mode);
}

export function initThemeListener() {
  applyTheme();
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia?.("(prefers-color-scheme: light)");
  const onChange = () => applyTheme();
  mq?.addEventListener?.("change", onChange);
  const offPref = onPrefChanged((key) => {
    if (key === null || key === THEME_MODE_KEY) applyTheme();
  });
  return () => {
    mq?.removeEventListener?.("change", onChange);
    offPref();
  };
}
