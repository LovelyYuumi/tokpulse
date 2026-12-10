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
