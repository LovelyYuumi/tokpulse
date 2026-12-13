import assert from "node:assert/strict";
import { test } from "node:test";
import { newerSnapshot, popoverReading, quotaRefreshBaseline, shouldRefreshOnPopoverOpen, shouldSyncPopoverSnapshot } from "../src/lib/usageSnapshot.ts";
import { currentTrayValue } from "../src/lib/antigravityQuota.ts";
import { extractHudTools } from "../src/hud/hudMetrics.ts";
import { extractPopoverTools, selectQuotaFocus } from "../src/lib/quotaFocus.ts";
import { quotaOverview } from "../src/popover/brief.ts";
import { resolveAttention } from "../src/popover/attention.ts";

const last = 1_800_000_000_000;

test("reopening several times within a fresh window does not queue a new full scan", () => {
  for (let second = 0; second < 20; second++) {
    assert.equal(shouldRefreshOnPopoverOpen(last, false, last + second * 1_000), false);
  }
  assert.equal(shouldRefreshOnPopoverOpen(last, false, last + 20_000), true);
});

test("the first open or a backwards clock can refresh when idle, but not during active collection", () => {
  assert.equal(shouldRefreshOnPopoverOpen(null, false, last), true);
  assert.equal(shouldRefreshOnPopoverOpen(last, false, last - 1), true);
  assert.equal(shouldRefreshOnPopoverOpen(null, true, last), false);
  assert.equal(shouldRefreshOnPopoverOpen(last, true, last + 60_000), false);
});

test("a suspended popover can catch up from memory without regressing a newer broadcast", () => {
  const state = { usage: {}, source: "live", updated_at: last, refreshing: false, error: null };
  assert.equal(shouldSyncPopoverSnapshot(undefined, last), true);
  assert.equal(shouldSyncPopoverSnapshot(state, last + 5000), false);
  assert.equal(shouldSyncPopoverSnapshot({ ...state, source: "cache" }, last), true);
  const now = last + 15 * 60_000;
  assert.equal(shouldSyncPopoverSnapshot({ ...state, refreshing: true }, now), true);
  assert.equal(shouldRefreshOnPopoverOpen(last, true, now), false);
  const broadcast = { revision: 10, state: { ...state, updated_at: now } };
  assert.equal(newerSnapshot(broadcast, { revision: 9, state }), broadcast);
});

test("only a recent full snapshot can supply a previous reading", () => {
  assert.equal(popoverReading("live", last, null, last + 119_999), "live");
  assert.equal(popoverReading("live", last, null, last + 120_000), "previous");
  assert.equal(popoverReading("live", last, "offline", last + 2000), "previous");
  assert.equal(popoverReading("live", last, null, last + 3_600_001), "unavailable");
  assert.equal(popoverReading("live", last, null, last - 1000), "unavailable");
  assert.equal(popoverReading("live", null, null, last), "unavailable");
  for (const source of ["local", "cache", undefined]) {
    assert.equal(popoverReading(source, last, null, last), "unavailable");
  }
});

test("a recent file scan cannot hide an older provider reading, repeated opens coalesce", () => {
  const usage = { codex: { q_updated: last / 1000 }, antigravity: { updated: last / 1000 - 40 } };
  const baseline = quotaRefreshBaseline(usage, last, last - 60_000);
  assert.equal(shouldRefreshOnPopoverOpen(baseline, false, last), true);
  const retried = quotaRefreshBaseline(usage, last + 2_000, last);
  assert.equal(shouldRefreshOnPopoverOpen(retried, false, last + 5_000), false);
  assert.equal(shouldRefreshOnPopoverOpen(retried, true, last + 60_000), false);
});

test("the tray hides stale or expired percentages but keeps a confirmed zero", () => {
  const reading = { value: 100, reset: last / 1000 + 600, stale: false };
  assert.equal(currentTrayValue(reading, last, last), 0);
  assert.equal(currentTrayValue({ ...reading, stale: true }, last, last), null);
  assert.equal(currentTrayValue({ ...reading, reset: last / 1000 }, last, last), null);
  assert.equal(currentTrayValue(reading, last - 120_000, last), null);
  assert.equal(currentTrayValue(reading, last + 100, last), null);
  assert.equal(currentTrayValue({ ...reading, value: 2.9 }, last, last), 97.1);
});

test("an old source does not become live on a new scan or displace a fresh provider", () => {
  const now = last + 240_000;
  const reset = now / 1000 + 3000;
  const usage = {
    codex: { pw: 99, rw: reset, q_updated: last / 1000 },
    antigravity: { available: true, updated: now / 1000, windows: [
      { id: "antigravity-gemini-weekly", title: "Gemini", used_pct: 12, reset },
    ] },
  };
  const tools = extractPopoverTools(usage, 20, "today");
  const limits = quotaOverview(tools, {}, now);
  assert.deepEqual(limits.map(x => [x.tool.id, x.previousAt]), [["gemini", null], ["codex", last]]);
  assert.equal(limits[1].window.health, "neutral");
  assert.equal(selectQuotaFocus(tools, now).lowest.tool.id, "gemini");
  const activity = { tools: new Map([["codex", { usedAt: now, windows: new Map() }]]) };
  assert.equal(resolveAttention(limits, "recent", activity, "").current.tool.id, "gemini");
  assert.equal(resolveAttention(limits, "smart", null, "").others.length, 0);
  const hud = extractHudTools(usage, 20, "today", now);
  assert.equal(hud.find(t => t.id === "codex").windows[0].stale, true);
  assert.equal(hud.find(t => t.id === "gemini").windows[0].stale, false);
  assert.equal(quotaOverview(tools, {}, last + 3_600_001).length, 0);
});

test("reopening after 15 minutes keeps both pins without stale forecasts or alerts", () => {
  const now = last + 15 * 60_000;
  const reset = now / 1000 + 6 * 86400;
  const id = "antigravity-gemini-weekly";
  const pins = ["fixed:codex:codex-week", "fixed:gemini:" + id];
  const usage = {
    codex: { pw: 4, rw: reset },
    antigravity: { available: true, windows: [{ id, title: "Gemini", used_pct: 2.9, reset: reset + 2316 }] },
  };
  const tools = extractPopoverTools(usage, 20, "today");
  const paces = { "codex:codex-week": { at: now / 1000, remaining: 96, perHour: 120 } };
  const previous = quotaOverview(tools, paces, now, last);
  const pinned = resolveAttention(previous, pins, null, "");
  assert.deepEqual(pinned.slots.map(s => s.limit.window.remainingPct), [96, 97.1]);
  assert.deepEqual(pinned.slots.map(s => s.limit.window.reset), [reset, reset + 2316]);
  assert.ok(previous.every(x => x.previousAt === last && x.window.health === "neutral" &&
    !x.estimate && !x.pace && x.deadline === Infinity));
  const fresh = quotaOverview(tools, paces, now);
  assert.equal(fresh[0].estimate.kind, "depletion");
  assert.equal(fresh[0].window.health, "healthy");
  assert.equal(fresh[0].previousAt, null);
});

test("reference quotas cannot cross resets, revive expired app limits, or trigger zero alerts", () => {
  const now = last + 900_000;
  const tools = extractPopoverTools({
    codex: { pw: 100, rw: now / 1000 + 1, p5: 10, r5: now / 1000 },
    claude: { q5: 22, q7: 11, q7_stale: true, q7_reset: now / 1000 + 99 },
    gemini_app: { quota: { at: last, windows: [{ id: "week", used: 21, reset: now / 1000 + 500 }] } },
  }, 20, "today");
  const previous = quotaOverview(tools, {}, now, last);
  assert.deepEqual(previous.map(x => x.key), ["codex:codex-week"]);
  assert.equal(previous[0].window.remainingPct, 0);
  assert.equal(previous[0].estimate, null);
  assert.equal(previous[0].window.health, "neutral");
  assert.deepEqual(quotaOverview(tools, {}, now + 1000, last), []);
});
