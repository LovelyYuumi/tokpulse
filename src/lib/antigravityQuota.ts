import { expiredObservation } from "./usageSnapshot.ts";

export interface QuotaWindowReading {
  value: number | null | undefined;
  stale: boolean;
  reset: number | null | undefined;
}

interface AntigravityLike {
  available?: boolean;
  stale?: boolean;
  windows?: Array<{
    id?: string;
    used_pct?: number | null;
    usage_known?: boolean;
    reset?: number | null;
  }>;
}

export function clampRemainingPct(usedPct: number): number {
  return Math.max(0, Math.min(100, 100 - usedPct));
}

export function currentTrayValue(reading: QuotaWindowReading, observedAt: number | null, now: number): number | null {
  const { value, reset, stale } = reading;
  if (value == null || !Number.isFinite(value) || stale || expiredObservation(observedAt, now)) return null;
  if (reset != null && (!Number.isFinite(reset) || reset * 1000 <= now)) return null;
  return clampRemainingPct(value);
}

export function orderTrayQuotaItems<T extends { value: number | null; previous?: boolean }>(items: T[]): T[] {
  const priority = (item: T) => item.value == null || !Number.isFinite(item.value) ? 2 : item.previous ? 1 : 0;
  return [...items].sort((a, b) => priority(a) - priority(b) || (a.value ?? 0) - (b.value ?? 0));
}

export function readAntigravityQuotaWindow(
  usage: unknown,
  suffix: string,
  nowMs = Date.now(),
): QuotaWindowReading {
  const ag = (usage as { antigravity?: AntigravityLike } | null | undefined)?.antigravity;
  if (!ag?.available || !Array.isArray(ag.windows)) {
    return { value: null, stale: false, reset: null };
  }
  const prefixed = `antigravity-${suffix}`;
  const win = ag.windows.find(
    (w) =>
      (w.id === prefixed || w.id === suffix) &&
      w.usage_known !== false &&
      typeof w.used_pct === "number" &&
      Number.isFinite(w.used_pct),
  );
  if (!win) return { value: null, stale: false, reset: null };
  const reset = typeof win.reset === "number" && Number.isFinite(win.reset) ? win.reset : null;
  const expired = reset != null && reset * 1000 <= nowMs;
  return {
    value: win.used_pct,
    stale: ag.stale === true || expired,
    reset,
  };
}
