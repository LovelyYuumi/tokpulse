import type { DashboardPayload, DailyCost, WrappedProject, ModelCost } from "./types.ts";

export type Currency = "USD" | "CNY";

export function amount(row: { cost?: number; cost_cny?: number | null }, currency: Currency) {
  const value = currency === "CNY" ? row.cost_cny : row.cost;
  return value != null && Number.isFinite(value) && value > 0 ? value : 0;
}

function rank<T extends ModelCost | WrappedProject>(rows: T[], currency: Currency) {
  return rows.filter((row) => amount(row, currency) > 0)
    .sort((a, b) => amount(b, currency) - amount(a, currency)).slice(0, 8);
}

export function costInsights({ daily, wrapped, models }: DashboardPayload, currency: Currency) {
  const previous: number[] = [];
  const days = [...daily].sort((a, b) => a.date.localeCompare(b.date)).map((day) => {
    const cost = amount({ cost: day.total, cost_cny: day.cost_cny }, currency);
    const sorted = previous.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length >= 3 ? (sorted[mid] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2 : null;
    if (cost > 0) {
      previous.push(cost);
      if (previous.length > 7) previous.shift();
    }
    return { day, cost, median, spike: median != null && cost >= 2 * median };
  });
  const priced = days.filter((d) => d.cost > 0);
  const spikes = priced.filter((d) => d.spike);
  const total = amount({ cost: wrapped.total_cost, cost_cny: wrapped.cost_cny }, currency);
  return {
    days, spikes, total,
    average: priced.length ? priced.reduce((sum, d) => sum + d.cost, 0) / priced.length : 0,
    models: rank(models.filter((m) => m.tool !== "grok_bot"), currency),
    projects: rank(wrapped.cost_projects ?? wrapped.projects, currency),
  };
}

const costTools = [
  "claude", "codex", "codex_reserve", "gemini", "grok", "hermes", "openclaw", "zcode", "mimocode", "deveco",
  "devin", "minimax", "pi", "prime_agent", "workbuddy", "workbuddy_ai", "codebuddy", "deepseek_harness",
  "opencode", "qwencode", "kimicode", "musecode", "cmdcode", "copilot",
] as const;

export function dayLeaders(day: DailyCost, currency: Currency) {
  const entries = currency === "CNY" ? Object.entries(day.cny_by_tool ?? {}) :
    costTools.map((key) => [key, day[key] ?? 0] as const);
  return entries.filter(([, value]) => Number.isFinite(value) && value > 0).sort((a, b) => b[1] - a[1]);
}

const DAY = 86_400_000;

export function annualDays({ daily, wrapped }: DashboardPayload, today: string) {
  const source = wrapped.daily_tokens ?? Object.fromEntries(daily.map((d) => [d.date, d.tokens ?? 0]));
  const years = new Map<number, number[]>();
  for (const [key, value] of Object.entries(source)) {
    if (!Number.isFinite(value) || value <= 0 || key > today || !/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    const stamp = Date.parse(key);
    if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== key) continue;
    const year = Number(key.slice(0, 4));
    const start = Date.UTC(year, 0, 1);
    if (!years.has(year)) years.set(year, Array((Date.UTC(year + 1, 0, 1) - start) / DAY).fill(0));
    years.get(year)![(stamp - start) / DAY] = value;
  }
  return years;
}

export function annualStats(year: number, days: number[]) {
  const months: number[] = Array(12).fill(0);
  const week: number[] = Array(7).fill(0);
  const start = Date.UTC(year, 0, 1);
  let active = 0, total = 0, streak = 0, run = 0, peak = 0;
  days.forEach((tokens, i) => {
    const date = new Date(start + i * DAY);
    months[date.getUTCMonth()] += tokens;
    week[(date.getUTCDay() + 6) % 7] += tokens;
    total += tokens;
    if (tokens > 0) active++;
    run = tokens > 0 ? run + 1 : 0;
    streak = Math.max(run, streak);
    if (tokens > days[peak]) peak = i;
  });
  const peakDate = new Date(start + peak * DAY).toISOString().slice(0, 10);
  return { year, days, months, week, total, active, streak, peakDate, peakTokens: days[peak] };
}

export type AnnualStats = ReturnType<typeof annualStats>;

export interface AnnualToolShare {
  id: string;
  tokens: number;
  share: number;
}

export function annualToolRanking(payload: DashboardPayload | null | undefined, limit = 6): AnnualToolShare[] {
  const counts = payload?.tool_tokens ?? {};
  const entries = Object.entries(counts)
    .filter(([, tokens]) => typeof tokens === "number" && Number.isFinite(tokens) && tokens > 0)
    .sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, tokens]) => sum + tokens, 0);
  if (total <= 0) return [];
  return entries.slice(0, limit).map(([id, tokens]) => ({
    id,
    tokens,
    share: Math.round((tokens / total) * 1000) / 10,
  }));
}

export function annualYoYDelta(
  currentTokens: number,
  previousYear?: { year: number; tokens: number; tokens_to_date?: number } | null,
  isCurrentYear = false,
): { year: number; percent: number } | null {
  if (!previousYear || currentTokens <= 0) return null;
  const baseline = isCurrentYear && (previousYear.tokens_to_date ?? 0) > 0
    ? previousYear.tokens_to_date!
    : previousYear.tokens;
  if (!Number.isFinite(baseline) || baseline <= 0) return null;
  const percent = Math.round(((currentTokens - baseline) / baseline) * 100);
  return { year: previousYear.year, percent };
}
