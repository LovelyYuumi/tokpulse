// 界面偏好（Mac 版的 @AppStorage）：存在 WebView 的 localStorage 里，键名与 Mac 版一致，
// 改动广播给所有订阅者，并在 Tauri 多窗口（panel / hud / popover）间实时同步。
import { useCallback, useSyncExternalStore } from "react";

type Listener = () => void;
type KeyListener = (key: string | null, fromRemote: boolean) => void;
const listeners = new Set<Listener>();
const keyListeners = new Set<KeyListener>();
let version = 0;

const SOURCE_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

interface PrefSyncPayload {
  key?: string;
  value?: unknown;
  source?: string;
}

// Font and language are read for every label. Cache only immutable values between preference events.
const scalarPrefs = new Map<string, unknown>();

function read(key: string): unknown {
  try {
    if (scalarPrefs.has(key)) return scalarPrefs.get(key);
    const raw = localStorage.getItem(key);
    const value: unknown = raw === null ? undefined : JSON.parse(raw);
    if (typeof value !== "object" || value === null) scalarPrefs.set(key, value);
    return value;
  } catch {
    return undefined;
  }
}

function notifyPrefKey(key: string | null, fromRemote: boolean) {
  keyListeners.forEach((listener) => listener(key, fromRemote));
}

export function onPrefChanged(listener: KeyListener): () => void {
  keyListeners.add(listener);
  return () => {
    keyListeners.delete(listener);
  };
}

export function getPref<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  const value = read(key);
  return value === undefined ? fallback : (value as T);
}

export function setPref<T>(key: string, value: T) {
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // 存不下就只在本次会话生效
    }
  }
  invalidatePrefs();
  notifyPrefKey(key, false);

  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    void import("@tauri-apps/api/event")
      .then(({ emit }) => emit("tokpulse://pref-changed", { key, value, source: SOURCE_ID }))
      .catch(() => {});
  }
}

/** Refresh derived preferences after a local dependency (such as a language table) finishes loading. */
export function invalidatePrefs() {
  scalarPrefs.clear();
  version++;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 任一偏好变化都会让订阅的组件重渲染（换语言、字号时整块界面都要重算）。 */
export function usePrefsVersion(): number {
  return useSyncExternalStore(subscribe, () => version);
}

export function usePref<T>(key: string, fallback: T): [T, (value: T) => void] {
  usePrefsVersion();
  const value = getPref(key, fallback);
  const update = useCallback((next: T) => setPref(key, next), [key]);
  return [value, update];
}

// 其他窗口（panel / hud / popover）改了偏好，通过 storage + Tauri 事件双路实时同步过来。
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    invalidatePrefs();
    notifyPrefKey(event.key, true);
  });

  if ("__TAURI_INTERNALS__" in window) {
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<PrefSyncPayload>("tokpulse://pref-changed", (event) => {
          const payload = event.payload;
          if (!payload?.key || payload.source === SOURCE_ID) return;
          if (typeof localStorage !== "undefined") {
            try {
              localStorage.setItem(payload.key, JSON.stringify(payload.value));
            } catch {
              // ignore storage write failures
            }
          }
          invalidatePrefs();
          notifyPrefKey(payload.key, true);
        }),
      )
      .catch(() => {});
  }
}
