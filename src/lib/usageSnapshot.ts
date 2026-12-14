import type { Usage } from "./types";
import type { QuotaDailySummary } from "../pages/quotaHistory/projection";

export interface SharedUsageState {
  usage: Usage | null;
  error: string | null;
  updated_at: number | null;
  refreshing: boolean;
  source?: "cache" | "local" | "live";
  /** panel 算好的每日额度消耗摘要（弹层直接渲染，不读文件）。 */
  quota_daily?: QuotaDailySummary | null;
}

export interface UsageSnapshot {
  revision: number;
  state: SharedUsageState;
}

const POPOVER_FRESH_MS = 20_000;
export const QUOTA_MAX_AGE_MS = 120_000;
export const QUOTA_REFERENCE_MS = 3_600_000;

// Collector timestamps are seconds. A successful scan can contain an older quota.
export function quotaObservedAt(usage: Usage, tool: string): number | null {
  const stamp = tool === "codex" ? usage.codex?.q_updated : tool === "gemini" ? usage.antigravity?.updated : null;
  return typeof stamp === "number" && Number.isFinite(stamp) ? stamp * 1000 : null;
}

export function expiredObservation(at: number | null | undefined, now: number) {
  return at != null && Number.isFinite(now) && (at > now || now - at >= QUOTA_MAX_AGE_MS);
}

export function quotaRefreshBaseline(usage: Usage, completed: number, lastRequested: number) {
  const oldest = Math.min(completed, quotaObservedAt(usage, "codex") ?? completed,
    quotaObservedAt(usage, "gemini") ?? completed);
  return Math.max(oldest, lastRequested);
}

// Only an in-memory full scan may bridge a pause. Startup previews contain no verified quotas.
export function popoverReading(source: SharedUsageState["source"], updatedAt: number | null, error: string | null, now: number) {
  if (source !== "live" || updatedAt == null || !Number.isFinite(updatedAt)) return "unavailable";
  const age = now - updatedAt;
  if (age < 0 || age > QUOTA_REFERENCE_MS) return "unavailable";
  return error || age >= QUOTA_MAX_AGE_MS ? "previous" : "live";
}

// A fresh scan may still contain an old provider reading. References require a known, active cycle.
export function quotaReadingMode(observedAt: number | null | undefined, reset: number | null | undefined,
  now: number, previousSnapshot: number | null) {
  if (reset != null && (!Number.isFinite(reset) || reset * 1000 <= now)) return "unavailable";
  if (previousSnapshot == null && !expiredObservation(observedAt, now)) return "live";
  const at = observedAt ?? previousSnapshot;
  if (at == null || !Number.isFinite(at) || at > now || now - at > QUOTA_REFERENCE_MS || reset == null) return "unavailable";
  return "previous";
}

export function shouldRefreshOnPopoverOpen(lastFullRefresh: number | null, alreadyRefreshing: boolean, now: number): boolean {
  return !alreadyRefreshing && (lastFullRefresh == null || lastFullRefresh > now || now - lastFullRefresh >= POPOVER_FRESH_MS);
}

export function shouldSyncPopoverSnapshot(state: SharedUsageState | undefined, now: number) {
  return !state?.usage || state.source !== "live" || !!state.error ||
    shouldRefreshOnPopoverOpen(state.updated_at, false, now);
}

/** 先订阅事件再读初始快照时，忽略晚到的旧响应。 */
export function newerSnapshot(current: UsageSnapshot | null, next: UsageSnapshot): UsageSnapshot {
  return !current || next.revision > current.revision ? next : current;
}
