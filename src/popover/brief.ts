import type { HudToolEntry } from "../hud/hudMetrics.ts";
import type { CardSummary } from "../lib/cardSummary.ts";
import { forecastQuota, matchingPace, quotaKey, type QuotaPaces } from "../lib/quotaForecast.ts";
import { quotaWindowIsStale } from "../lib/quotaFocus.ts";
import { expiredObservation } from "../lib/usageSnapshot.ts";

export const VIEWS = ["brief", "tools", "history"] as const;
export type View = (typeof VIEWS)[number];
export const START_VIEW = "popoverStartView";
export const BASE_HEIGHT = 590;

// Match the 8px grid rows and stop requesting resizes once the native cap is reached.
export function popoverHeight(frame: number, content: number) {
  const required = frame + content;
  return required <= BASE_HEIGHT ? BASE_HEIGHT : Math.min(752, Math.ceil(required / 8) * 8);
}

export function startView(raw: unknown): View {
  return VIEWS.find((key) => key === raw) ?? "brief";
}

export function quotaOverview(tools: HudToolEntry[], paces: QuotaPaces | undefined, nowMs: number, previousSnapshot: number | null = null) {
  const now = nowMs / 1000;
  const windows = tools.flatMap((tool) => tool.windows.flatMap((window) => {
    if (!Number.isFinite(window.remainingPct) || quotaWindowIsStale(window, nowMs)) return [];
    const observedAt = tool.observedAt ?? previousSnapshot;
    const previousAt = previousSnapshot != null || expiredObservation(observedAt, nowMs) ? observedAt : null;
    // Reference readings require a known, unexpired cycle and cannot raise alerts, even at 0%.
    if (previousAt != null && (!Number.isFinite(window.reset) || previousAt > nowMs || nowMs - previousAt > 3_600_000)) return [];
    const estimate = previousAt == null ? forecastQuota(tool.id, window, paces, now) : null;
    const pace = previousAt == null ? matchingPace(tool.id, window, paces, now) : null;
    const deadline = estimate?.kind === "empty" ? 0 : estimate?.kind === "depletion" ? estimate.seconds : Infinity;
    const display = previousAt == null ? window : { ...window, health: "neutral" as const };
    return [{ key: quotaKey(tool.id, window.id), tool, window: display, estimate, pace, deadline, previousAt }];
  }));
  // A higher percentage can run out first. Rank forecasts only if depletion precedes reset.
  return windows.sort((a, b) => {
    if ((a.previousAt == null) !== (b.previousAt == null)) return a.previousAt == null ? -1 : 1;
    if (a.deadline !== b.deadline) return a.deadline - b.deadline;
    return a.window.remainingPct - b.window.remainingPct ||
      (a.window.reset ?? Number.MAX_VALUE) - (b.window.reset ?? Number.MAX_VALUE);
  });
}
export type Limit = ReturnType<typeof quotaOverview>[number];

export function usageReading(summary: CardSummary, updatedAt: number) {
  const account = !summary.localTokens && summary.accountTokens > 0;
  const rows = summary.cards.filter((card) => card.account === account && card.spec.id !== "gemini_app");
  const total = account ? summary.accountTokens : summary.localTokens;
  return {
    updatedAt, account, total,
    counts: new Map(rows.map(({ spec, tokens }) => [spec.id, tokens])),
  };
}
export type Reading = ReturnType<typeof usageReading>;

export function usageChange(before: Reading | null, after: Reading) {
  if (!before || before.account !== after.account || after.updatedAt < before.updatedAt ||
      before.counts.size !== after.counts.size ||
      new Date(before.updatedAt).toDateString() !== new Date(after.updatedAt).toDateString()) return null;
  for (const [id, tokens] of before.counts) {
    const next = after.counts.get(id);
    if (next == null || next < tokens) return null;
  }
  return after.total - before.total;
}

export function topContributors(summary: CardSummary) {
  const account = !summary.localTokens && summary.accountTokens > 0;
  const total = account ? summary.accountTokens : summary.localTokens;
  if (!total) return [];
  return summary.cards.filter((card) => card.account === account && card.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens).slice(0, 3)
    .map((card) => ({ ...card, share: card.tokens / total * 100 }));
}
