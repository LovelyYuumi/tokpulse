import type { HudCycleItem, SpeedTotals } from "./hudMetrics.ts";

const MAX_AGE = 15 * 60_000;
const MAX_POINTS = 16;

interface SpeedPoint {
  at: number;
  output: number;
  seconds: number;
}

interface Series {
  baseline: SpeedTotals;
  points: SpeedPoint[];
}

export interface SpeedHistory {
  at: number;
  series: Map<string, Series>;
}

// A refresh can include multiple completed requests. Use their measured generation
// time, never the time between refreshes, which includes idle time.
function nextPoints(previous: Series, totals: SpeedTotals, at: number): SpeedPoint[] {
  const { baseline, points } = previous;
  const count = totals.count - baseline.count;
  const output = totals.output - baseline.output;
  const seconds = Math.round((totals.seconds - baseline.seconds) * 1000) / 1000;
  const recent = points.filter((p) => at - p.at <= MAX_AGE);
  if (count === 0 && output === 0 && seconds === 0) return recent;

  // Counter resets and corrections must not turn into spikes. Match _perf_add's bounds.
  if (count <= 0 || output < 20 * count || seconds < 0.2 * count ||
      seconds > 1800 * count || output / seconds > 3000) return [];
  return [...recent, { at, output, seconds }].slice(-MAX_POINTS);
}

export function sampleSpeeds(previous: SpeedHistory | null, items: HudCycleItem[], at: number): SpeedHistory {
  if (previous && at <= previous.at) return previous;
  const contiguous = previous && at - previous.at <= MAX_AGE &&
    new Date(at).toDateString() === new Date(previous.at).toDateString();
  const series = new Map<string, Series>();
  for (const { key, totals, tps } of items) {
    if (!totals || tps == null) continue;
    const last = contiguous ? previous.series.get(key) : undefined;
    series.set(key, { baseline: totals, points: last ? nextPoints(last, totals, at) : [] });
  }
  return { at, series };
}

export function speedTrend(history: SpeedHistory | null, key: string) {
  const points = history?.series.get(key)?.points;
  if (!points || points.length < 3) return null;
  const rates = points.map((p) => p.output / p.seconds);
  const min = Math.min(...rates);
  const max = Math.max(...rates);
  // Don't magnify rounding noise into a dramatic swing in a tiny chart.
  if (max - min < Math.max(0.1, max * 0.03)) return null;
  const output = points.reduce((sum, p) => sum + p.output, 0);
  const seconds = points.reduce((sum, p) => sum + p.seconds, 0);
  return { rates, min, max, average: output / seconds };
}
