import type { HudQuotaWindow } from "../hud/hudMetrics.ts";
import type { QuotaHistoryPoint } from "./quotaHistory.ts";

export interface QuotaPace {
  at: number;
  remaining: number;
  reset?: number;
  minutes: number;
  perHour: number | null;
  /** Actual samples in the same uninterrupted interval as the rate, oldest first. */
  trend?: [timestamp: number, remaining: number][];
}

export type QuotaPaces = Record<string, QuotaPace>;

// Reset timestamps computed from a countdown can drift by a few seconds.
export const differentReset = (a: number, b: number) => Math.abs(a - b) > 120;

export const quotaKey = (toolId: string, windowId: string) => `${toolId}:${windowId}`;

// Legacy history contains these windows but no cycle anchors.
function readings(point: QuotaHistoryPoint) {
  const result: Record<string, number | undefined> = {
    "claude:claude-5h": point.claudeFiveHourRemaining,
    "claude:claude-week": point.claudeWeekRemaining,
    "claude:claude-fable": point.claudeFableWeekRemaining,
    "codex:codex-week": point.codexWeekRemaining,
    ...point.otherRemaining,
  };
  for (const [id, value] of Object.entries(point.antigravityRemaining ?? {})) result[quotaKey("gemini", id)] = value;
  return result;
}

/** Only use contiguous observations since the most recent refill or cycle change. Times in seconds. */
export function quotaPaces(points: QuotaHistoryPoint[], now: number): QuotaPaces {
  const groups = new Map<string, { first: number; highWater: number; start: number; last: number; end: number; reset?: number; drops: number; closed: boolean; trend: [number, number][] }>();
  for (let i = points.length - 1; i >= 0; i--) {
    const point = points[i];
    if (point.timestamp < now - 3 * 3600) break;
    if (point.timestamp > now) continue;
    for (const [id, value] of Object.entries(readings(point))) {
      if (value == null || !Number.isFinite(value) || value < 0 || value > 100) continue;
      const reset = point.quotaResets?.[id];
      const group = groups.get(id);
      if (!group) {
        groups.set(id, { first: value, highWater: value, last: value, start: point.timestamp, end: point.timestamp, reset, drops: 0, closed: false, trend: [[point.timestamp, value]] });
        continue;
      }
      if (group.closed || point.timestamp >= group.start) continue;
      if (group.start - point.timestamp > 15 * 60 ||
        (reset != null && group.reset != null && differentReset(reset, group.reset))) {
        group.closed = true;
        continue;
      }
      // Antigravity endpoints can oscillate by ~0.2-1.0% between replicas; treat small dips walking backwards as jitter, not refills.
      const jitterTolerance = id.startsWith("gemini:antigravity-") ? 1.5 : 0;
      if (value < group.highWater) {
        if (group.highWater - value > jitterTolerance) {
          group.closed = true;
          continue;
        }
        group.start = point.timestamp;
        continue;
      }
      if (value > group.highWater) {
        group.drops++;
        group.highWater = value;
        group.first = value;
      }
      group.start = point.timestamp;
      // Keep one observation every five minutes plus the two endpoints (at most 38 samples).
      if (group.trend[group.trend.length - 1][0] - point.timestamp >= 300) group.trend.push([point.timestamp, value]);
    }
  }
  const result: QuotaPaces = {};
  for (const [key, group] of groups) {
    if (now - group.end > 5 * 60) continue;
    const minutes = (group.end - group.start) / 60;
    const perHour = minutes >= 15 && group.drops >= 2 && group.first - group.last >= 0.5
      ? (group.first - group.last) * 60 / minutes : null;
    const trend = group.trend.reverse();
    if (trend[0][0] !== group.start) trend.unshift([group.start, group.first]);
    result[key] = { at: group.end, remaining: group.last, reset: group.reset, minutes, perHour, trend };
  }
  return result;
}

export function matchingPace(toolId: string, window: HudQuotaWindow, paces: QuotaPaces | undefined, now: number) {
  const { remainingPct, reset, stale } = window;
  if (stale || !Number.isFinite(remainingPct) || (reset != null && reset <= now)) return null;
  const pace = paces?.[quotaKey(toolId, window.id)];
  if (!pace || pace.at > now || now - pace.at > 300 || Math.abs(pace.remaining - remainingPct) > 0.01 ||
    (pace.reset != null && reset != null && differentReset(reset, pace.reset))) return null;
  return pace;
}

export function forecastQuota(toolId: string, window: HudQuotaWindow, paces: QuotaPaces | undefined, now: number) {
  const { remainingPct, reset } = window;
  if (remainingPct === 0 && !window.stale && (reset == null || reset > now)) return { kind: "empty" } as const;
  const pace = matchingPace(toolId, window, paces, now);
  if (!pace) return null;
  if (!pace.perHour) return { kind: "learning" } as const;
  const seconds = remainingPct * 3600 / pace.perHour;
  const kind = reset != null && seconds >= reset - now ? "reset" : "depletion";
  return { kind, seconds, pace } as const;
}
