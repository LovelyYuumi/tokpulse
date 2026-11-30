// Pure quota alert state machine (zero DOM/Tauri dependencies for unit testing).
import type { HudCycleItem } from "../hud/hudMetrics.ts";

export interface TrackedQuotaWindow {
  lastRemainingPct: number;
  wasLowOrExhausted: boolean;
  lastLowAlertBucket: string | null;
  lastLowAlertAt: number | null;
}

export interface QuotaAlertTracker {
  initialized: boolean;
  windows: Record<string, TrackedQuotaWindow>;
}

export interface QuotaAlertEvent {
  kind: "low" | "reset";
  key: string;
  toolName: string;
  windowLabel: string | null;
  remainingPct: number;
  reset: number | null;
}

export interface EvaluateQuotaAlertOptions {
  lowEnabled: boolean;
  resetEnabled: boolean;
  threshold: number;
  nowMs?: number;
}

const NO_RESET_COOLDOWN_MS = 4 * 60 * 60 * 1000;

export function createEmptyQuotaAlertTracker(): QuotaAlertTracker {
  return { initialized: false, windows: {} };
}

function resetBucket(reset: number | null): string {
  return reset != null && Number.isFinite(reset) ? String(Math.round(reset / 300)) : "no-reset";
}

export function evaluateQuotaAlerts(
  prev: QuotaAlertTracker,
  items: HudCycleItem[],
  opts: EvaluateQuotaAlertOptions,
): { next: QuotaAlertTracker; events: QuotaAlertEvent[] } {
  const nowMs = opts.nowMs ?? Date.now();
  const threshold = Number.isFinite(opts.threshold) ? opts.threshold : 20;
  const nextWindows: Record<string, TrackedQuotaWindow> = { ...prev.windows };
  const events: QuotaAlertEvent[] = [];

  for (const item of items) {
    if (item.stale || item.remainingPct == null || !Number.isFinite(item.remainingPct)) continue;
    const pct = item.remainingPct;
    const bucket = resetBucket(item.reset);
    const existing = nextWindows[item.key];

    // Seed on first live snapshot so app startup never replays notifications for pre-existing low quotas.
    if (!prev.initialized || !existing) {
      const isLow = pct <= threshold;
      nextWindows[item.key] = {
        lastRemainingPct: pct,
        wasLowOrExhausted: isLow,
        lastLowAlertBucket: isLow ? bucket : null,
        lastLowAlertAt: isLow ? nowMs : null,
      };
      continue;
    }

    let wasLowOrExhausted = existing.wasLowOrExhausted;
    let lastLowAlertBucket = existing.lastLowAlertBucket;
    let lastLowAlertAt = existing.lastLowAlertAt;

    if (pct <= threshold) {
      wasLowOrExhausted = true;
      const shouldNotifyLow =
        opts.lowEnabled &&
        (bucket !== "no-reset"
          ? lastLowAlertBucket !== bucket
          : lastLowAlertAt == null || nowMs - lastLowAlertAt >= NO_RESET_COOLDOWN_MS);
      if (shouldNotifyLow) {
        events.push({
          kind: "low",
          key: item.key,
          toolName: item.toolName,
          windowLabel: item.windowLabel,
          remainingPct: pct,
          reset: item.reset,
        });
        lastLowAlertBucket = bucket;
        lastLowAlertAt = nowMs;
      }
    } else if (pct >= 95) {
      if (opts.resetEnabled && wasLowOrExhausted && existing.lastRemainingPct <= Math.max(threshold, 25)) {
        events.push({
          kind: "reset",
          key: item.key,
          toolName: item.toolName,
          windowLabel: item.windowLabel,
          remainingPct: pct,
          reset: item.reset,
        });
      }
      wasLowOrExhausted = false;
      lastLowAlertBucket = null;
    }

    nextWindows[item.key] = {
      lastRemainingPct: pct,
      wasLowOrExhausted,
      lastLowAlertBucket,
      lastLowAlertAt,
    };
  }

  return {
    next: { initialized: true, windows: nextWindows },
    events,
  };
}
