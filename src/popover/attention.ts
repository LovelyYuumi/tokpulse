import type { HudToolEntry } from "../hud/hudMetrics.ts";
import { differentReset } from "../lib/quotaForecast.ts";
import { quotaWindowIsStale } from "../lib/quotaFocus.ts";
import type { Limit } from "./brief.ts";

export const ATTENTION_KEY = "popoverQuotaAttention";
export const SMART = "smart";
export const RECENT = "recent";

export type AttentionChoice = string | string[];

function isPin(value: unknown): value is string {
  return typeof value === "string" && /^fixed:[^:]+:.+$/.test(value);
}

export function attentionChoice(raw: unknown): AttentionChoice {
  if (!Array.isArray(raw)) return raw === RECENT || isPin(raw) ? raw : SMART;
  const pins = [...new Set(raw.filter(isPin))];
  return pins.length > 1 ? pins : pins[0] ?? SMART;
}

export function pinnedValues(choice: AttentionChoice) {
  return Array.isArray(choice) ? choice : isPin(choice) ? [choice] : [];
}

// Hiding a tool suppresses its slot without deleting the saved pin.
export function visibleAttention(choice: AttentionChoice, visibleIds: ReadonlySet<string>): AttentionChoice {
  const pins = pinnedValues(choice);
  return pins.length ? attentionChoice(pins.filter((pin) => visibleIds.has(pin.split(":")[1]))) : choice;
}

export function toggleAttention(choice: AttentionChoice, next: string): AttentionChoice {
  if (!isPin(next)) return attentionChoice(next);
  const pins = pinnedValues(choice);
  return attentionChoice(pins.includes(next) ? pins.filter((pin) => pin !== next) : [...pins, next]);
}

type Sample = {
  tokens: number;
  usedAt: number;
  windows: Map<string, { left: number; lowWater: number; reset: number | null; changedAt: number }>;
};

export type Activity = { at: number; tools: Map<string, Sample> };

// Only live, completed refreshes advance these baselines. Never compare two selected ranges.
export function trackActivity(previous: Activity | null, tools: HudToolEntry[], at: number): Activity {
  if (previous && previous.at >= at) return previous;
  const sameDay = previous && new Date(previous.at).toDateString() === new Date(at).toDateString();
  const samples = new Map<string, Sample>();
  for (const tool of tools) {
    const before = sameDay ? previous.tools.get(tool.id) : undefined;
    const windows: Sample["windows"] = new Map();
    let usedAt = before?.usedAt ?? 0;
    if (before && tool.todayTokens > before.tokens) usedAt = at;
    for (const window of tool.windows) {
      if (quotaWindowIsStale(window, at, tool.observedAt)) continue;
      const prior = before?.windows.get(window.id);
      const sameCycle = prior && (prior.reset === window.reset ||
        (prior.reset != null && window.reset != null && !differentReset(prior.reset, window.reset)));
      let changedAt = sameCycle ? prior.changedAt : 0;
      let lowWater = window.remainingPct;
      if (sameCycle) {
        const refilled = window.remainingPct - prior.left >= 10;
        lowWater = refilled ? window.remainingPct : Math.min(prior.lowWater, window.remainingPct);
        // Only treat drops below the cycle's low-water mark as new usage to avoid replica ping-pong hijacking "Recent".
        if (!refilled && window.remainingPct < prior.lowWater - 0.01) {
          changedAt = at;
          usedAt = at;
        }
      }
      windows.set(window.id, { left: window.remainingPct, lowWater, reset: window.reset, changedAt });
    }
    samples.set(tool.id, { tokens: tool.todayTokens, usedAt, windows });
  }
  return { at, tools: samples };
}

// Limits already have the risk order. Simultaneous activity keeps that order as a tie-breaker.
export function recentLimit(limits: Limit[], activity: Activity | null) {
  if (!activity) return undefined;
  let best: Limit | undefined;
  let lastUse = 0, lastChange = 0;
  for (const item of limits) {
    if (item.previousAt != null) continue;
    const sample = activity.tools.get(item.tool.id);
    if (!sample?.usedAt) continue;
    const changed = sample.windows.get(item.window.id)?.changedAt ?? 0;
    if (sample.usedAt > lastUse || (sample.usedAt === lastUse && changed > lastChange)) {
      best = item;
      lastUse = sample.usedAt;
      lastChange = changed;
    }
  }
  return best;
}

export function resolveAttention(limits: Limit[], preference: AttentionChoice, activity: Activity | null, preview: string) {
  const temporary = limits.find((item) => item.key === preview);
  const pins = pinnedValues(preference);
  const fixed = pins.length > 0;
  const byPin = new Map(limits.map((item) => ["fixed:" + item.key, item]));
  const slots = pins.map((value) => ({ value, limit: byPin.get(value) }));
  const pinned = slots.flatMap(({ limit }) => limit ? [limit] : []);
  const missing = pins.filter((key) => !byPin.has(key));
  const preferred = fixed ? pinned[0] : preference === RECENT ? recentLimit(limits, activity) : limits[0];
  const current = temporary ?? preferred ?? limits[0];
  const multiple = !temporary && slots.length > 1;
  const others = limits.filter((item) => item !== current && !(multiple && pinned.includes(item)) &&
    (item.window.health === "critical" || item.deadline <= 3600));
  return { current, preferred, temporary, others, fixed, slots, missing, multiple };
}
