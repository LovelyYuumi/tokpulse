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

test("extractHudTools sorts critical quota alerts first and pairs reset with bottleneck window", () => {
  const nowMs = Date.now();
  const reset5h = Math.floor(nowMs / 1000) + 3600;
  const resetWeek = Math.floor(nowMs / 1000) + 86400;
  const pastReset = Math.floor(nowMs / 1000) - 60;

  const usage = {
    claude: {
      q5: 88, // 12% remaining -> critical (should pick 5h reset)
      q5_reset: reset5h,
      q5_stale: false,
      q7: 40, // 60% remaining
      q7_reset: resetWeek,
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
      rw: resetWeek,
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
  assert.equal(summary.tools[0].reset, reset5h);
  assert.equal(summary.tools[0].quotaLabel, "5h");

  assert.equal(summary.tools[1].id, "codex");
  assert.equal(summary.tools[1].health, "healthy");
  assert.equal(summary.tools[1].remainingPct, 75);
  assert.equal(summary.tools[1].reset, resetWeek);
  assert.equal(summary.tools[1].quotaLabel, "week");

  assert.equal(summary.totalTodayTokens, 4000 + 10000 + 300);
  assert.ok(Math.abs(summary.totalTodayCost - 2.15) < 1e-6);
  assert.equal(summary.activeTps, 112);
  assert.equal(summary.activeTpsTool, "Codex");
  assert.equal(summary.alertTools.length, 1);
  assert.equal(summary.lowestQuota?.id, "claude");
});

test("Antigravity pairs lowest pool percentage with that pool's own reset even when today tokens are 0", () => {
  const nowMs = Date.now();
  const geminiWeekReset = Math.floor(nowMs / 1000) + 111 * 3600;
  const gemini5hReset = Math.floor(nowMs / 1000) + 4 * 3600;
  const claudeGptWeekReset = Math.floor(nowMs / 1000) + 162 * 3600;

  const usage = {
    gemini: {
      ranges: {
        today: { in: 0, out: 0, cached: 0, thoughts: 0, cost: 0, sessions: 0 },
      },
    },
    antigravity: {
      available: true,
      stale: false,
      windows: [
        { id: "gemini-weekly", title: "Gemini 周", used_pct: 29, usage_known: true, reset: geminiWeekReset },
        { id: "gemini-5h", title: "Gemini 5h", used_pct: 6, usage_known: true, reset: gemini5hReset },
        { id: "3p-weekly", title: "Claude/GPT 周", used_pct: 50, usage_known: true, reset: claudeGptWeekReset },
        { id: "3p-5h", title: "Claude/GPT 5h", used_pct: 0, usage_known: true, reset: null },
      ],
    },
  };

  const tools = extractHudTools(usage, 20, "today", nowMs);
  assert.equal(tools.length, 1);
  const entry = tools[0];
  assert.equal(entry.id, "gemini");
  assert.equal(entry.name, "Gemini / Antigravity");
  assert.equal(entry.remainingPct, 50);
  assert.equal(entry.quotaLabel, "Claude/GPT 周");
  assert.equal(entry.reset, claudeGptWeekReset);
  assert.equal(entry.windows.length, 4);
  assert.equal(entry.windows[0].label, "Gemini 周");
  assert.equal(entry.windows[0].remainingPct, 71);
  assert.equal(entry.windows[0].reset, geminiWeekReset);
  assert.equal(entry.windows[2].label, "Claude/GPT 周");
  assert.equal(entry.windows[2].remainingPct, 50);
  assert.equal(entry.windows[2].reset, claudeGptWeekReset);
});

test("Provider quota tools (Cursor) appear with exact paired window reset", () => {
  const nowMs = Date.now();
  const resetA = Math.floor(nowMs / 1000) + 7200;
  const resetB = Math.floor(nowMs / 1000) + 90000;
  const tools = extractHudTools(
    {
      cursor: {
        available: true,
        stale: false,
        windows: [
          { id: "fast", title: "Fast", used_pct: 20, reset: resetA },
          { id: "monthly", title: "Monthly", used_pct: 85, reset: resetB },
        ],
      },
    },
    20,
    "today",
    nowMs,
  );
  assert.equal(tools.length, 1);
  assert.equal(tools[0].id, "cursor");
  assert.equal(tools[0].remainingPct, 15);
  assert.equal(tools[0].health, "critical");
  assert.equal(tools[0].quotaLabel, "Monthly");
  assert.equal(tools[0].reset, resetB);
});

test("appendPulseSample caps buffer length", () => {
  let buf = [];
  for (let i = 1; i <= 20; i++) buf = appendPulseSample(buf, i, 16);
  assert.equal(buf.length, 16);
  assert.equal(buf[0], 5);
  assert.equal(buf[15], 20);
});
