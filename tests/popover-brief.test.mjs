import assert from "node:assert/strict";
import { test } from "node:test";
import { quotaPaces } from "../src/lib/quotaForecast.ts";
import { quotaOverview, startView, popoverHeight, topContributors, usageChange, usageReading } from "../src/popover/brief.ts";

const now = 1_800_000_000;
const windowAt = (id, remainingPct, reset = now + 3600) => ({ id, remainingPct, reset, stale: false });
const pace = (remaining, perHour) => ({ remaining, perHour, at: now, minutes: 30 });
const tools = (windows) => [{ id: "cli", windows }];

test("popover details grow to the next grid row, cap long lists, and shrink after collapse", () => {
  const frame = 182;
  assert.equal(popoverHeight(frame, 408), 590);
  assert.equal(popoverHeight(frame, 548), 736);
  assert.equal(popoverHeight(frame, 554), 736);
  assert.equal(popoverHeight(frame, 555), 744);
  assert.equal(popoverHeight(frame, 3000), 752);
  assert.equal(popoverHeight(frame, 240), 590);
});

test("empty and soonest depletion lead, and a near reset wins over extrapolation", () => {
  const limits = quotaOverview(tools([
    windowAt("safe", 9, now + 60), windowAt("slow", 12), windowAt("fast", 40),
    windowAt("unknown", 22), windowAt("empty", 0),
  ]), { "cli:safe": pace(9, 40), "cli:slow": pace(12, 15), "cli:fast": pace(40, 80) }, now * 1000);
  assert.deepEqual(limits.map((item) => item.window.id), ["empty", "fast", "slow", "safe", "unknown"]);
  assert.equal(limits[3].estimate.kind, "reset");
  assert.equal(limits[4].estimate, null);
});

test("expired, invalid and stale quotas are omitted, mismatched history never produces a chart", () => {
  const limits = quotaOverview(tools([
    windowAt("past", 3, now - 1), { ...windowAt("old", 2), stale: true },
    windowAt("invalid", NaN), windowAt("new", 52), windowAt("low", 23),
  ]), { "cli:low": pace(24, 10), "cli:new": { ...pace(52, 30), at: now - 301 } }, now * 1000);
  assert.deepEqual(limits.map((item) => item.window.id), ["low", "new"]);
  assert.ok(limits.every(({ pace, estimate }) => !pace && !estimate));
});

test("samples are bounded, chronological and preserve measured endpoints", () => {
  const points = Array.from({ length: 180 }, (_, i) => ({
    timestamp: now - (179 - i) * 60, claudeWeekRemaining: 100 - i / 2,
  }));
  const { trend } = quotaPaces(points, now)["claude:claude-week"];
  assert.ok(trend.length <= 38);
  assert.deepEqual(trend[0], [points[0].timestamp, 100]);
  assert.deepEqual(trend.at(-1), [now, 10.5]);
  assert.ok(trend.every(([t, v], i) => (i === 0 || t > trend[i - 1][0]) &&
    points.some((p) => p.timestamp === t && p.claudeWeekRemaining === v)));
});

test("recent trends stop at refills, reset changes and missing stretches", () => {
  const point = (age, value, reset = now + 1000) => ({
    timestamp: now - age * 60, codexWeekRemaining: value, quotaResets: { "codex:codex-week": reset },
  });
  for (const prior of [point(10, 20), point(10, 95, now + 3000), point(23, 100)]) {
    const { trend } = quotaPaces([prior, point(6, 80), point(0, 76)], now)["codex:codex-week"];
    assert.deepEqual(trend, [[now - 360, 80], [now, 76]]);
  }
});

const noon = new Date(2026, 11, 10, 12).getTime();
const card = (id, tokens, account = false) => ({ spec: { id }, tokens, account });
function summary(a, b, account = 0) {
  return { cards: [card("one", a), card("two", b), card("remote", account, true)], localTokens: a + b, accountTokens: account };
}
test("local change ignores account overlap and tool ordering, and never spans midnight or a counter reset", () => {
  const before = usageReading(summary(90, 20, 500), noon);
  const next = summary(100, 30, 2000);
  next.cards.reverse();
  assert.equal(usageChange(before, usageReading(next, noon + 5000)), 20);
  assert.equal(usageChange(before, before), 0);
  assert.equal(usageChange(null, before), null);
  assert.equal(usageChange(before, usageReading(next, noon - 1)), null);
  assert.equal(usageChange(before, usageReading(next, noon + 86400000)), null);
  assert.equal(usageChange(before, usageReading(summary(89, 45), noon + 1)), null);
  assert.equal(usageChange(before, usageReading(summary(0, 0, 1000), noon + 1)), null);
  next.cards[1].spec.id = "other";
  assert.equal(usageChange(before, usageReading(next, noon + 1)), null);
});
test("rankings and deltas use the same local or account scope, without reordering cards", () => {
  const mixed = summary(20, 80, 3000);
  assert.deepEqual(topContributors(mixed).map((row) => row.share), [80, 20]);
  assert.equal(mixed.cards[0].spec.id, "one");
  assert.deepEqual(topContributors(summary(0, 0, 12)).map((row) => row.share), [100]);
  assert.deepEqual(topContributors(summary(0, 0)), []);
});
test("unknown landing pages fall back to the brief", () => {
  for (const name of ["brief", "tools", "history"]) assert.equal(startView(name), name);
  for (const invalid of [null, {}, "unknown"]) assert.equal(startView(invalid), "brief");
});
