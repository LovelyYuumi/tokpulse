import type { ProviderQuotaStat } from "../cards/providerQuota.tsx";

type Reading = ProviderQuotaStat & {
  account_verified?: boolean;
  known_windows?: string[];
  retry_after?: number;
  failure?: string;
};

export type LastReading = { remaining: number; minutes: number };
export type Recovery = {
  windows: Map<string, LastReading | null>;
  retry: boolean;
};

// Unavailable windows remain selectable but never enter the live risk or forecast lists.
export function antigravityRecovery(quota: Reading | undefined, nowMs: number): Recovery | null {
  if (!quota || !(quota.stale || quota.failure)) return null;
  const windows = new Map<string, LastReading | null>();
  const key = (id: string) => "fixed:gemini:" + id;
  for (const id of quota.known_windows ?? []) {
    if (id.startsWith("antigravity-")) windows.set(key(id), null);
  }
  const now = nowMs / 1000;
  const age = now - (quota.updated ?? 0);
  for (const row of quota.windows ?? []) {
    if (!row.id?.startsWith("antigravity-") || row.usage_known === false) continue;
    const used = row.used_pct;
    const verified = quota.account_verified && quota.stale && age >= 0 && age <= 3600 &&
      (row.reset == null || row.reset > now);
    windows.set(key(row.id), verified && typeof used === "number" && used >= 0 && used <= 100
      ? { remaining: 100 - used, minutes: Math.floor(age / 60) } : null);
  }
  return windows.size ? { windows, retry: Boolean(quota.retry_after) } : null;
}
