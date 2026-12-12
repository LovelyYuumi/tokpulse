import { useSyncExternalStore } from "react";
import { getPref } from "../lib/prefs.ts";
import { effectiveMotion, findTheme, motionMode, themeTokens, type Scheme } from "./registry.ts";

export const THEME_ID = "tokpulsePalette";
export const MOTION = "tokpulseMotion";
export const PARTICLES = "tokpulseParticles";
export const POINTER = "tokpulsePointer";
export const LITE_EFFECTS_KEY = "popoverLiteEffects";
export const effectKeys = [THEME_ID, MOTION, PARTICLES, POINTER, LITE_EFFECTS_KEY];

let nativeVisible = true;

export function setSurfaceVisible(visible: boolean) {
  if (nativeVisible === visible) return;
  nativeVisible = visible;
  applyAppearance(current.scheme);
}

function readAppearance(scheme: Scheme) {
  const theme = findTheme(getPref<unknown>(THEME_ID, null));
  const motion = motionMode(getPref<unknown>(MOTION, null));
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const popover = document.documentElement.dataset.surface === "popover";
  const surfaceVisible = nativeVisible && !(popover && document.hidden);
  const lite = popover && getPref<boolean>(LITE_EFFECTS_KEY, false) === true;
  return {
    theme, scheme, motion, reduced, lite, surfaceVisible, popover,
    level: effectiveMotion(motion, reduced, lite || !surfaceVisible),
    particles: getPref<boolean>(PARTICLES, true) !== false,
    pointer: getPref<boolean>(POINTER, true) !== false,
  };
}

type Appearance = ReturnType<typeof readAppearance>;
let current: Appearance;
let applied: string[] = [];
const listeners = new Set<() => void>();

export function applyAppearance(scheme: Scheme) {
  const next = readAppearance(scheme);
  const root = document.documentElement;
  if (current?.theme !== next.theme || current?.scheme !== scheme) {
    const vars = themeTokens(next.theme, scheme);
    for (const key of applied) if (!(key in vars)) root.style.removeProperty(key);
    for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value);
    applied = Object.keys(vars);
    root.dataset.palette = next.theme.id;
  }
  root.dataset.motion = next.level;
  current = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, () => current);
}
