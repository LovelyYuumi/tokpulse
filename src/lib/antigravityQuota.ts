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

export function formatRemainingPctInt(usedPct: number): number {
  return Math.round(clampRemainingPct(usedPct));
}

export function orderTrayQuotaItems<T extends { value: string }>(items: T[]): T[] {
  return items
    .map((item, idx) => {
      const n = Number(item.value);
      return { item, idx, valid: item.value !== "—" && Number.isFinite(n), n };
    })
    .sort((a, b) => {
      if (a.valid !== b.valid) return a.valid ? -1 : 1;
      if (a.valid && b.valid && a.n !== b.n) return a.n - b.n;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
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
