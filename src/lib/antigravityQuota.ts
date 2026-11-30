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

export function readAntigravityQuotaWindow(
  usage: unknown,
  suffix: string,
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
  return {
    value: win.used_pct,
    stale: ag.stale === true,
    reset: typeof win.reset === "number" && Number.isFinite(win.reset) ? win.reset : null,
  };
}
