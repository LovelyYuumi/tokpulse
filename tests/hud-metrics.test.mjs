import assert from "node:assert/strict";
import { test } from "node:test";
import { appendPulseSample, classifyHealth, extractHudTools, summarizeTelemetry } from "../src/hud/hudMetrics.ts";

test("classifyHealth handles healthy, warn, critical, and stale", () => {
  assert.equal(classifyHealth(82, false, 20), "healthy");
  assert.equal(classifyHealth(35, false, 20), "warn");
  assert.equal(classifyHealth(15, false, 20), "critical");
  assert.equal(classifyHealth(10, true, 20), "neutral");
  assert.equal(classifyHealth(null, false, 20), "neutral");
});

test("extractHudTools sorts critical quota alerts first and aggregates today totals", () => {
  const nowMs = Date.now();
  const futureReset = Math.floor(nowMs / 1000) + 3600;
  const pastReset = Math.floor(nowMs / 1000) - 60;

  const usage = {
    claude: {
      q5: 88, // 12% remaining -> critical
      q5_reset: futureReset,
      q5_stale: false,
      q7: 40,
      q7_reset: futureReset,
      q7_stale: false,
      ranges: {
        today: { in: 1000, out: 500, cr: 2000, cw: 500, cost: 1.25, sessions: 3, perf: { tps: 68.4, n: 5 } },
      },
    },
    codex: {
      p5: 90,
      r5: pastReset,
      p5_stale: true, // expired since reset, ignored
      pw: 25, // 75% remaining -> healthy
      rw: futureReset,
      pw_stale: false,
      ranges: {
        today: { in: 5000, cached: 4000, out: 1000, reason: 200, cost: 0.85, sessions: 2, perf: { tps: 112, n: 4 } },
      },
    },
    opencode: {
      ranges: {
        today: { in: 200, out: 100, cr: 0, cw: 0, cost: 0.05, sessions: 1 },
      },
    },
  };

  const summary = summarizeTelemetry(usage, 20, "today", nowMs);
  assert.equal(summary.tools.length, 3);
  assert.equal(summary.tools[0].id, "claude");
  assert.equal(summary.tools[0].health, "critical");
  assert.equal(summary.tools[0].remainingPct, 12);

  assert.equal(summary.tools[1].id, "codex");
  assert.equal(summary.tools[1].health, "healthy");
  assert.equal(summary.tools[1].remainingPct, 75);

  assert.equal(summary.totalTodayTokens, 4000 + 10000 + 300);
  assert.ok(Math.abs(summary.totalTodayCost - 2.15) < 1e-6);
  assert.equal(summary.activeTps, 112);
  assert.equal(summary.activeTpsTool, "Codex");
  assert.equal(summary.alertTools.length, 1);
  assert.equal(summary.lowestQuota?.id, "claude");
});

test("appendPulseSample caps buffer length", () => {
  let buf = [];
  for (let i = 1; i <= 20; i++) buf = appendPulseSample(buf, i, 16);
  assert.equal(buf.length, 16);
  assert.equal(buf[0], 5);
  assert.equal(buf[15], 20);
});
