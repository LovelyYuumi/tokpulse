import test from "node:test";
import assert from "node:assert/strict";
import { quotaPaces, forecastQuota } from "../src/lib/quotaForecast.ts";
import { buildQuotaDailySummary } from "../src/pages/quotaHistory/projection.ts";
import { annualDays, annualStats, annualToolRanking, annualYoYDelta, costInsights, dayLeaders } from "../src/pages/dashboard/insights.ts";

const now = 1_800_000_000;
const key = "claude:claude-week";
const sample = (minutesAgo, value, reset = now + 3600) => ({
  timestamp: now - minutesAgo * 60,
  claudeWeekRemaining: value,
  quotaResets: { [key]: reset },
  claudeActivity: [], codexActivity: [],
});
const live = { id: "claude-week", remainingPct: 10, stale: false, reset: now + 3600 };
const points = [sample(30, 20), sample(15, 16), sample(0, 10)];

test("daily summary forecasts the matching window and retains real zero", () => {
  const { paces } = buildQuotaDailySummary(points, now);
  const result = forecastQuota("claude", live, paces, now);
  assert.equal(result.kind, "depletion");
  assert.equal(result.seconds, 1800);
  assert.equal(result.pace.perHour, 20);
  assert.equal(forecastQuota("claude", { ...live, remainingPct: 0 }, paces, now).kind, "empty");
  assert.equal(forecastQuota("codex", live, paces, now), null);
  assert.equal(forecastQuota("claude", { ...live, remainingPct: 9 }, paces, now), null);
  assert.equal(forecastQuota("claude", { ...live, reset: now + 7200 }, paces, now), null);
});

test("when a reset comes first do not predict exhaustion", () => {
  const reset = now + 600;
  const paces = quotaPaces([sample(30, 20, reset), sample(15, 15, reset), sample(0, 10, reset)], now);
  assert.equal(forecastQuota("claude", { ...live, reset }, paces, now).kind, "reset");
});

test("do not extrapolate stale, expired, future or delayed readings", () => {
  const paces = quotaPaces(points, now);
  assert.equal(forecastQuota("claude", { ...live, stale: true }, paces, now), null);
  assert.equal(forecastQuota("claude", { ...live, reset: now }, paces, now), null);
  assert.equal(forecastQuota("claude", live, paces, now - 1), null);
  assert.equal(forecastQuota("claude", live, paces, now + 301), null);
  assert.deepEqual(quotaPaces(points, now + 301), {});
});

test("gaps, refills, reset changes, brief observations and one-off drops require fresh samples", () => {
  for (const sequence of [
    [sample(40, 30), sample(25, 20), sample(0, 10)],
    [sample(30, 15), sample(15, 5), sample(0, 10)],
    [sample(30, 30, now + 900), sample(15, 20), sample(0, 10)],
    [sample(5, 30), sample(3, 20), sample(0, 10)],
    [sample(30, 30), sample(15, 10), sample(0, 10)],
    [sample(20, 10.4), sample(10, 10.2), sample(0, 10)],
  ]) {
    assert.equal(forecastQuota("claude", live, quotaPaces(sequence, now), now).kind, "learning");
  }
});

test("legacy snapshots and additional windows remain separate", () => {
  const samples = [30, 15, 0].map((m) => ({
    timestamp: now - m * 60, codexWeekRemaining: 10 + m, otherRemaining: { "codex:codex-5h": 20 + m / 2 },
    antigravityRemaining: { "antigravity-gemini-weekly": 40 + m / 4 },
  }));
  const result = quotaPaces(samples, now);
  assert.equal(result["codex:codex-week"].perHour, 60);
  assert.equal(result["codex:codex-5h"].perHour, 30);
  assert.equal(result["gemini:antigravity-gemini-weekly"].perHour, 15);
});

const daily = [0, 10, 10, 0, 20, 20, 60].map((total, index) => ({
  date: "2026-03-0" + (index + 1), total, cost_cny: 3, codex: total, cny_by_tool: { pi: 3 },
}));
const payload = {
  daily: daily.slice().reverse(),
  wrapped: { total_cost: 120, cost_cny: 21, projects: [{ name: "token leader", cost: 12 }],
    cost_projects: [{ name: "A", cost: 30 }, { name: "B", cost: 55, cost_cny: 4 }] },
  models: [{ tool: "grok_bot", cost: 500 }, { tool: "codex", cost: 40 }, { tool: "pi", cost_cny: 20 }],
};

test("cost spikes use earlier priced days only and rank by amount, excluding provider accounts", () => {
  const usd = costInsights(payload, "USD");
  assert.equal(usd.average, 24);
  assert.equal(usd.total, 120);
  assert.equal(usd.spikes.length, 2);
  assert.equal(usd.spikes[0].median, 10);
  assert.equal(usd.spikes[1].median, 15);
  assert.equal(usd.projects[0].name, "B");
  assert.deepEqual(usd.models.map(m => m.tool), ["codex"]);
  assert.deepEqual(dayLeaders(daily[1], "USD"), [["codex", 10]]);
  assert.equal(payload.daily[0].total, 60);
});

test("CNY uses native project, daily and model costs without FX", () => {
  const cny = costInsights(payload, "CNY");
  assert.equal(cny.total, 21);
  assert.equal(cny.average, 3);
  assert.equal(cny.spikes.length, 0);
  assert.deepEqual(cny.models.map(m => m.tool), ["pi"]);
  assert.deepEqual(dayLeaders(daily[2], "CNY"), [["pi", 3]]);
});

test("calendar years include leap days, break streaks at gaps and omit invalid or future days", () => {
  const years = annualDays({ wrapped: { daily_tokens: {
    "2024-02-28": 5, "2024-02-29": 10, "2024-03-01": 6, "2024-03-03": 11,
    "2024-12-31": 0, "2025-02-29": 110, "2025-01-01": 100, "2026-07-01": 200,
  } } }, "2025-12-31");
  assert.equal(years.size, 2);
  const result = annualStats(2024, years.get(2024));
  assert.equal(result.days.length, 366);
  assert.equal(result.total, 32);
  assert.equal(result.streak, 3);
  assert.equal(result.active, 4);
  assert.equal(result.peakDate, "2024-03-03");
  assert.equal(result.week[6], 11);
  assert.equal(result.months[1], 15);
  assert.equal(years.get(2025).length, 365);
  assert.equal(annualStats(2025, years.get(2025)).total, 100);
});

test("legacy daily data can generate a report and empty years are not invented", () => {
  assert.equal(annualDays(payload, "2026-12-12").size, 0);
  const years = annualDays({ wrapped: {}, daily: [{ date: "2025-01-01", tokens: 2 }] }, "2026-12-12");
  assert.equal(years.get(2025)[0], 2);
});

test("annualToolRanking sorts descending, limits results, and calculates shares", () => {
  const ranked = annualToolRanking({
    tool_tokens: { codex: 500, claude: 300, gemini: 200, deveco: 0, empty: -10 },
  }, 2);
  assert.deepEqual(ranked, [
    { id: "codex", tokens: 500, share: 50 },
    { id: "claude", tokens: 300, share: 30 },
  ]);
  assert.deepEqual(annualToolRanking(null), []);
});

test("annualYoYDelta compares against previous full year or to-date baseline", () => {
  const prev = { year: 2025, tokens: 1000, tokens_to_date: 400 };
  assert.deepEqual(annualYoYDelta(1250, prev, false), { year: 2025, percent: 25 });
  assert.deepEqual(annualYoYDelta(600, prev, true), { year: 2025, percent: 50 });
  assert.equal(annualYoYDelta(0, prev, false), null);
  assert.equal(annualYoYDelta(500, { year: 2025, tokens: 0 }, false), null);
});

test("quotaPaces tolerates small Antigravity replica jitter during active burn but never forecasts idle ping-pong", () => {
  const agKey = "gemini:antigravity-gemini-weekly";
  const agReset = now + 86400;
  const pt = (minAgo, rem) => ({
    timestamp: now - minAgo * 60,
    antigravityRemaining: { "antigravity-gemini-weekly": rem },
    quotaResets: { [agKey]: agReset },
    claudeActivity: [],
    codexActivity: [],
  });
  const activeWithBounce = [
    pt(30, 67.0),
    pt(20, 65.5),
    pt(10, 64.0),
    pt(5, 64.7), // +0.7% replica bounce
    pt(0, 64.0),
  ];
  const activePace = quotaPaces(activeWithBounce, now)[agKey];
  assert.ok(activePace.perHour != null && Math.abs(activePace.perHour - 6) < 0.01, `expected 6%/h, got ${activePace.perHour}`);
  const activeForecast = forecastQuota("gemini", { id: "antigravity-gemini-weekly", remainingPct: 64.0, stale: false, reset: agReset }, { [agKey]: activePace }, now);
  assert.equal(activeForecast.kind, "depletion");

  const idlePingPong = [
    pt(30, 66.65),
    pt(25, 65.91),
    pt(20, 66.65),
    pt(15, 65.91),
    pt(10, 66.65),
    pt(0, 65.91),
  ];
  const idlePace = quotaPaces(idlePingPong, now)[agKey];
  assert.equal(idlePace.perHour, null);
  assert.equal(forecastQuota("gemini", { id: "antigravity-gemini-weekly", remainingPct: 65.91, stale: false, reset: agReset }, { [agKey]: idlePace }, now).kind, "learning");
});
