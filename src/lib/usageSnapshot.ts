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

export function shouldRefreshOnPopoverOpen(lastFullRefresh: number | null, alreadyRefreshing: boolean, now: number): boolean {
  return !alreadyRefreshing && (lastFullRefresh == null || lastFullRefresh > now || now - lastFullRefresh >= POPOVER_FRESH_MS);
}

/** 先订阅事件再读初始快照时，忽略晚到的旧响应。 */
export function newerSnapshot(current: UsageSnapshot | null, next: UsageSnapshot): UsageSnapshot {
  return !current || next.revision > current.revision ? next : current;
}
