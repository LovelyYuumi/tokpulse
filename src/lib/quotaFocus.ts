import { extractHudTools, type HudQuotaWindow, type HudToolEntry } from "../hud/hudMetrics.ts";
import type { RangeKey, Usage } from "./types.ts";
import { expiredObservation } from "./usageSnapshot.ts";

export function extractPopoverTools(usage: Usage | null, threshold: number, range: RangeKey): HudToolEntry[] {
  // Keep window labels and source stale flags; unlike the HUD, the popover shows
  // elapsed windows alongside active ones and evaluates them against its own clock.
  return extractHudTools(usage, threshold, range, -Infinity);
}

export function quotaResetElapsed(reset: number | null | undefined, nowMs: number): boolean {
  return reset != null && Number.isFinite(reset) && reset * 1000 <= nowMs;
}

export function quotaWindowIsStale(window: HudQuotaWindow, nowMs: number, observedAt?: number | null): boolean {
  return window.stale || expiredObservation(observedAt, nowMs) ||
    (window.expiresAt != null && nowMs > window.expiresAt) || quotaResetElapsed(window.reset, nowMs);
}

export function orderedQuotaWindows(tool: HudToolEntry, nowMs: number): HudQuotaWindow[] {
  return tool.windows
    .filter((window) => Number.isFinite(window.remainingPct))
    .sort((a, b) =>
      Number(quotaWindowIsStale(a, nowMs)) - Number(quotaWindowIsStale(b, nowMs)) ||
      a.remainingPct - b.remainingPct ||
      (a.reset ?? Infinity) - (b.reset ?? Infinity),
    );
}

export function selectQuotaFocus(tools: HudToolEntry[], nowMs: number) {
  let lowest: { tool: HudToolEntry; window: HudQuotaWindow } | null = null;
  let staleCount = 0;
  for (const tool of tools) {
    if (tool.windows.length === 0 && tool.stale) staleCount++;
    for (const window of tool.windows) {
      if (!Number.isFinite(window.remainingPct)) continue;
      if (quotaWindowIsStale(window, nowMs, tool.observedAt)) {
        staleCount++;
        continue;
      }
      if (
        !lowest || window.remainingPct < lowest.window.remainingPct ||
        (window.remainingPct === lowest.window.remainingPct && (window.reset ?? Infinity) < (lowest.window.reset ?? Infinity))
      ) {
        lowest = { tool, window };
      }
    }
  }
  return { lowest, staleCount };
}
