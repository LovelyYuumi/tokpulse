import assert from "node:assert/strict";
import { test } from "node:test";
import { extractHudTools } from "../src/hud/hudMetrics.ts";
import { extractPopoverTools, orderedQuotaWindows, quotaResetElapsed, selectQuotaFocus } from "../src/lib/quotaFocus.ts";

const now = 1_800_000_000_000;
const unix = now / 1000;
const tokenRanges = { today: { out: 100 } };

test("the focus meter pairs the lowest current window with its own reset", () => {
  const tools = extractHudTools({
    claude: { ranges: tokenRanges, q5: 85, q5_reset: unix + 600, q7: 20, q7_reset: unix + 4_000 },
    codex: { ranges: tokenRanges, p5: 95, r5: unix + 300, p5_stale: true, pw: 45, rw: unix + 6_000 },
  }, 20, "today", now);
  const result = selectQuotaFocus(tools, now);
  assert.equal(result.lowest.tool.id, "claude");
  assert.equal(result.lowest.window.id, "claude-5h");
  assert.equal(result.lowest.window.remainingPct, 15);
  assert.equal(result.lowest.window.reset, unix + 600);
  assert.equal(result.staleCount, 1);
  assert.deepEqual(orderedQuotaWindows(tools.find(({ id }) => id === "codex"), now).map(({ id }) => id), ["codex-week", "codex-5h"]);
});

test("a reset passing between refreshes cannot produce a live focus reading", () => {
  const tools = extractHudTools({ codex: { ranges: tokenRanges, p5: 95, r5: unix + 1 } }, 20, "today", now);
  assert.equal(selectQuotaFocus(tools, now).lowest.window.remainingPct, 5);
  assert.deepEqual(selectQuotaFocus(tools, now + 1_000), { lowest: null, staleCount: 1 });
});

test("no readings and expired readings produce different focus states", () => {
  const tools = extractHudTools({ codex: { ranges: tokenRanges, p5: 95, p5_stale: true, r5: unix - 1 } }, 20, "today", now);
  assert.deepEqual(selectQuotaFocus(tools, now), { lowest: null, staleCount: 1 });
  assert.deepEqual(selectQuotaFocus([], now), { lowest: null, staleCount: 0 });
});

test("popup keeps expired labels even for quota-only tools omitted by HUD", () => {
  const usage = {
    codex: { p5: 95, p5_stale: true, r5: unix - 1, pw: 45, rw: unix + 600 },
    cursor: { available: true, windows: [{ id: "cursor-month", title: "Month", used_pct: 95, reset: unix - 10 }] },
  };
  const hud = extractHudTools(usage, 20, "today", now);
  assert.equal(hud.some(({ id }) => id === "cursor"), false);
  const tools = extractPopoverTools(usage, 20, "today");
  assert.deepEqual(orderedQuotaWindows(tools.find(({ id }) => id === "codex"), now).map(({ id }) => id), ["codex-week", "codex-5h"]);
  assert.equal(tools.find(({ id }) => id === "cursor").windows[0].label, "Month");
  const { lowest, staleCount } = selectQuotaFocus(tools, now);
  assert.equal(lowest.window.id, "codex-week");
  assert.equal(staleCount, 2);
});

test("scheduled reset elapsed is independent of the source stale flag", () => {
  assert.equal(quotaResetElapsed(unix, now), true);
  assert.equal(quotaResetElapsed(unix + 1, now), false);
  assert.equal(quotaResetElapsed(null, now), false);
});

test("a true zero remaining is valid and ties prefer a known earlier reset", () => {
  const tools = extractHudTools({
    claude: { ranges: tokenRanges, q5: 100, q5_reset: unix + 1_200 },
    codex: { ranges: tokenRanges, p5: 100, r5: unix + 120, pw: 100 },
  }, 20, "today", now);
  const result = selectQuotaFocus(tools, now);
  assert.equal(result.lowest.tool.id, "codex");
  assert.equal(result.lowest.window.remainingPct, 0);
  assert.equal(result.lowest.window.reset, unix + 120);
});
