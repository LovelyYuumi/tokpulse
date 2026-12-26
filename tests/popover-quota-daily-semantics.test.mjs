import assert from "node:assert/strict";
import { test } from "node:test";
import { buildQuotaDailySummary } from "../src/pages/quotaHistory/projection.ts";

const timestamp = (day, hour) => new Date(2026, 11, day, hour).getTime() / 1000;

function codexDays(readings, now = timestamp(7, 12)) {
  const points = readings.map(([time, remaining]) => ({
    timestamp: time,
    codexWeekRemaining: remaining,
    claudeActivity: [],
    codexActivity: [],
  }));
  return buildQuotaDailySummary(points, now).tools[0].windows[0].days;
}

test("daily summary distinguishes a snapshot with no observed drop from a day with no snapshots", () => {
  const days = codexDays([[timestamp(6, 1), 75]]);
  assert.deepEqual(days.map(({ dayStart, consumed }) => [dayStart, consumed]), [[timestamp(6, 0), 0]]);
});

test("daily summary counts observed rises of at least ten points without requiring a full refill", () => {
  const [day] = codexDays([
    [timestamp(7, 1), 45],
    [timestamp(7, 2), 54], // +9: not counted
    [timestamp(7, 3), 64], // +10: counted below full
    [timestamp(7, 4), 76], // +12: counted below full
  ]);
  assert.equal(day.refills, 2);
  assert.equal(day.consumed, 0);
});

test("daily summary sums sampled drops without offsetting them by rises", () => {
  const [day] = codexDays([
    [timestamp(7, 1), 80],
    [timestamp(7, 2), 60],
    [timestamp(7, 3), 90],
    [timestamp(7, 4), 80],
  ]);
  assert.equal(day.consumed, 30);
  assert.equal(day.refills, 1);
});

const minute = (day, hour, min = 0) => timestamp(day, hour) + 60 * min;
const previousReset = minute(17, 16, 39);
const newReset = minute(19, 11, 59);

function reading(time, remaining, reset) {
  return {
    timestamp: time, codexWeekRemaining: remaining,
    quotaResets: reset == null ? undefined : { "codex:codex-week": reset },
    claudeActivity: [], codexActivity: [],
  };
}

test("Codex alternating reset anchors never turn a switch into 43 points of usage", async () => {
  const { dailyConsumption, projectQuotaHistory } = await import("../src/pages/quotaHistory/projection.ts");
  const rows = [
    reading(minute(11, 18, 15), 88),
    reading(minute(12, 3, 45), 86),
    reading(minute(12, 11, 15), 70),
    reading(minute(12, 11, 19), 70, previousReset),
    reading(minute(12, 11, 58), 57, previousReset + 1),
    reading(minute(12, 11, 59), 100, newReset),
    reading(minute(12, 12), 57, previousReset),
    reading(minute(12, 12, 1), 100, newReset),
    reading(minute(12, 12, 2), 99, newReset - 1),
    reading(minute(12, 12, 5), 98, newReset - 1),
    reading(minute(12, 12, 9), 97, newReset - 1),
  ];
  const summary = buildQuotaDailySummary(rows, minute(12, 12, 9));
  const { days, spark } = summary.tools[0].windows[0];
  assert.deepEqual(days, dailyConsumption(rows, "Codex"));
  assert.equal(days[0].consumed, 32);
  assert.deepEqual(days[0].parts, [29, 3]);
  assert.equal(days[0].unassigned, 2);
  assert.equal(days[0].refills, 0);
  assert.equal(days[0].isComplete, false);
  assert.ok(spark.some((p) => p.breakBefore));
  const projection = projectQuotaHistory(rows, "Codex");
  assert.equal(projection.lineData.filter((datum) => datum.breakBefore).length, 3);
  assert.ok(projection.dropEvents.every((event) => event.drop !== 43));
  assert.equal(projection.latestValues.get("周"), 97);
});

test("revisiting a reset uses its own baseline, with seconds of timestamp jitter tolerated", () => {
  const rows = [
    reading(minute(12, 10), 36, previousReset),
    reading(minute(12, 10, 1), 95, newReset),
    reading(minute(12, 10, 2), 34, previousReset + 1),
    reading(minute(12, 10, 3), 94, newReset - 1),
  ];
  const day = buildQuotaDailySummary(rows, minute(12, 11)).tools[0].windows[0].days[0];
  assert.equal(day.consumed, 3);
  assert.equal(day.refills, 0);
  assert.deepEqual(day.parts, [2, 1]);
});

test("scheduled rollover counts one rise and never subtracts two different cycles", () => {
  const rows = [
    reading(minute(12, 10), 20, minute(12, 11)),
    reading(minute(12, 10, 5), 17, minute(12, 11)),
    reading(minute(12, 11, 1), 100, newReset),
    reading(minute(12, 11, 2), 96, newReset),
  ];
  const day = buildQuotaDailySummary(rows, minute(12, 12)).tools[0].windows[0].days[0];
  assert.equal(day.consumed, 7);
  assert.equal(day.refills, 1);
});

test("calendar boundaries distinguish close readings, long gaps, and whole missing days", () => {
  const close = codexDays([[minute(6, 23, 59), 70], [minute(7, 0, 1), 68]]);
  assert.equal(close[0].consumed, 2);
  assert.equal(close[0].unassigned, undefined);
  for (const before of [minute(6, 16), minute(5, 23)]) {
    const [day] = codexDays([[before, 70], [minute(7, 4), 64]]);
    assert.equal(day.consumed, 0);
    assert.equal(day.unassigned, 6);
    assert.equal(day.isComplete, false);
  }
});

test("reset boundaries remain isolated per Claude and Antigravity window", () => {
  const rows = [0, 1].map((i) => ({
    timestamp: minute(12, 10, i),
    claudeWeekRemaining: 60 - 30 * i, claudeFiveHourRemaining: 75 - 3 * i,
    antigravityRemaining: { "antigravity-gemini-weekly": 80 - 42 * i },
    quotaResets: {
      "claude:claude-week": i ? newReset : previousReset,
      "claude:claude-5h": minute(12, 14),
      "gemini:antigravity-gemini-weekly": i ? newReset : previousReset,
    },
    claudeActivity: [], codexActivity: [],
  }));
  const tools = buildQuotaDailySummary(rows, minute(12, 11)).tools;
  assert.deepEqual(tools[0].windows.map((w) => w.days[0].consumed), [3, 0]);
  assert.equal(tools[1].windows[0].days[0].consumed, 0);
});

test("Antigravity replica oscillation never double-counts daily usage, phantom drops, or zero-drop split cycles", async () => {
  const { dailyConsumption, projectQuotaHistory } = await import("../src/pages/quotaHistory/projection.ts");
  const rows = [
    [0, 68.66, previousReset],
    [10, 65.91, previousReset],
    [15, 66.65, previousReset], // replica bounce +0.74
    [20, 65.91, previousReset], // return to low-water: 0 new drop
    [25, 66.65, previousReset], // replica bounce +0.74
    [30, 65.91, previousReset], // return to low-water: 0 new drop
    [35, 100.0, newReset],      // single-point transient glitch cycle (0 consumption)
    [40, 64.02, previousReset], // genuine new low: -1.89
  ].map(([min, rem, rst]) => ({
    timestamp: minute(12, 10, min),
    antigravityRemaining: { "antigravity-gemini-weekly": rem },
    quotaResets: { "gemini:antigravity-gemini-weekly": rst },
    claudeActivity: [],
    codexActivity: [],
  }));
  const [day] = dailyConsumption(rows, "Antigravity");
  assert.ok(Math.abs(day.consumed - (68.66 - 64.02)) < 0.001, `expected 4.64, got ${day.consumed}`);
  assert.equal(day.parts, undefined);
  assert.equal(day.refills, 0);

  const proj = projectQuotaHistory(rows, "Antigravity");
  assert.equal(proj.dropEvents.length, 2);
  assert.ok(Math.abs(proj.dropEvents[0].drop - (65.91 - 64.02)) < 0.001);
  assert.ok(Math.abs(proj.dropEvents[1].drop - (68.66 - 65.91)) < 0.001);
});
