import assert from "node:assert/strict";
import { test } from "node:test";
import { appendPulseSample, buildHudCycleItems, classifyHealth, extractHudTools, summarizeTelemetry } from "../src/hud/hudMetrics.ts";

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

test("buildHudCycleItems expands every quota window across tools and filters 100% when skipFull=true", () => {
  const nowMs = Date.now();
  const r1 = Math.floor(nowMs / 1000) + 3600;
  const r2 = Math.floor(nowMs / 1000) + 7200;
  const r3 = Math.floor(nowMs / 1000) + 86400;

  const tools = extractHudTools(
    {
      codex: {
        p5: 0, // 100% remaining
        r5: r1,
        pw: 54, // 46% remaining
        rw: r3,
        ranges: { today: { in: 1000, cached: 500, out: 200, cost: 0.4, perf: { tps: 90, n: 2 } } },
      },
      gemini: {
        ranges: { today: { in: 5000, out: 1000, cached: 2000, cost: 2.5, perf: { tps: 140, n: 4 } } },
      },
      antigravity: {
        available: true,
        stale: false,
        windows: [
          { id: "g7", title: "Gemini Week", used_pct: 30, usage_known: true, reset: r3 },
          { id: "c7", title: "Claude/GPT Week", used_pct: 50, usage_known: true, reset: r2 },
          { id: "c5", title: "Claude/GPT 5h", used_pct: 0, usage_known: true, reset: r1 },
        ],
      },
      opencode: {
        ranges: { today: { in: 300, out: 100, cost: 0.1, perf: { tps: 45, n: 1 } } },
      },
    },
    20,
    "today",
    nowMs,
  );

  const allItems = buildHudCycleItems(tools, false);
  // Gemini/Antigravity (3 windows) + Codex (2 windows) + OpenCode (1 token-only) = 6 cycle entries
  assert.equal(allItems.length, 6);
  assert.deepEqual(
    allItems.map((x) => `${x.toolId}:${x.windowLabel ?? ""}:${Math.round(x.remainingPct ?? -1)}`),
    [
      "gemini:Gemini Week:70",
      "gemini:Claude/GPT Week:50",
      "gemini:Claude/GPT 5h:100",
      "codex:5h:100",
      "codex:week:46",
      "opencode::-1",
    ],
  );

  const nonFullItems = buildHudCycleItems(tools, true);
  assert.equal(nonFullItems.length, 4);
  assert.ok(nonFullItems.every((x) => x.remainingPct == null || x.remainingPct < 99.5));

  // Fallback: if all windows are 100%, skipFull must not return empty
  const allFull = buildHudCycleItems(
    [
      {
        id: "claude",
        name: "Claude",
        remainingPct: 100,
        reset: r1,
        stale: false,
        quotaLabel: "5h",
        windows: [{ id: "5h", label: "5h", remainingPct: 100, reset: r1, stale: false, health: "healthy", tps: null, modelTps: [] }],
        todayTokens: 0,
        todayCost: 0,
        tps: null,
        modelTps: [],
        health: "healthy",
      },
    ],
    true,
  );
  assert.equal(allFull.length, 1);
});

test("per-window and per-model-family TPS isolation for Antigravity and inactive tools", () => {
  const nowMs = Date.now();
  const r1 = Math.floor(nowMs / 1000) + 3600;
  const r2 = Math.floor(nowMs / 1000) + 86400;

  const baseUsage = {
    gemini: {
      ranges: {
        today: {
          in: 10000,
          out: 165810,
          cached: 20000,
          thoughts: 5000,
          cost: 3.2,
          perf: {
            tps: 126.1,
            n: 120,
            o: 165810,
            g: 1315.005,
            models: {
              "Gemini 4 Hydrogen": { tps: 215.8, n: 76, o: 136097, g: 630.629 },
              "Gemini 4 Neon": { tps: 43.4, n: 44, o: 29713, g: 684.376 },
            },
          },
        },
      },
    },
    antigravity: {
      available: true,
      stale: false,
      windows: [
        { id: "antigravity-gemini-weekly", title: "Gemini 周", used_pct: 30, usage_known: true, reset: r2 },
        { id: "antigravity-gemini-5h", title: "Gemini 5h", used_pct: 6, usage_known: true, reset: r1 },
        { id: "antigravity-3p-weekly", title: "Claude/GPT 周", used_pct: 50, usage_known: true, reset: r2 },
        { id: "antigravity-3p-5h", title: "Claude/GPT 5h", used_pct: 0, usage_known: true, reset: r1 },
      ],
    },
    codex: {
      pw: 54,
      rw: r2,
      ranges: { today: { in: 0, cached: 0, out: 0, cost: 0, perf: null } },
    },
  };

  const tools = extractHudTools(baseUsage, 20, "today", nowMs);
  const items = buildHudCycleItems(tools, false);
  const byKey = new Map(items.map((x) => [x.key, x]));

  const gemWeek = byKey.get("gemini:antigravity-gemini-weekly");
  const gem5h = byKey.get("gemini:antigravity-gemini-5h");
  const thirdWeek = byKey.get("gemini:antigravity-3p-weekly");
  const third5h = byKey.get("gemini:antigravity-3p-5h");
  const codexWeek = byKey.get("codex:codex-week");

  assert.ok(gemWeek && Math.abs((gemWeek.tps ?? 0) - 126.09) < 0.2);
  assert.ok(gem5h && Math.abs((gem5h.tps ?? 0) - 126.09) < 0.2);
  assert.deepEqual(
    gemWeek.modelTps.map((m) => m.name),
    ["Gemini 4 Hydrogen", "Gemini 4 Neon"],
  );
  // Unused model pools must NOT inherit Gemini's TPS
  assert.equal(thirdWeek?.tps, null);
  assert.equal(third5h?.tps, null);
  assert.deepEqual(third5h?.modelTps, []);
  assert.equal(codexWeek?.tps, null);

  // When a Claude/GPT model runs under Antigravity, its 3p pool gets only its own TPS
  const withClaudeUsage = structuredClone(baseUsage);
  withClaudeUsage.gemini.ranges.today.perf.models["Claude Sonnet 4"] = { tps: 78.5, n: 10, o: 7850, g: 100 };
  const updatedItems = buildHudCycleItems(extractHudTools(withClaudeUsage, 20, "today", nowMs), false);
  const updatedByKey = new Map(updatedItems.map((x) => [x.key, x]));

  assert.ok(Math.abs((updatedByKey.get("gemini:antigravity-gemini-weekly")?.tps ?? 0) - 126.09) < 0.2);
  assert.ok(Math.abs((updatedByKey.get("gemini:antigravity-3p-5h")?.tps ?? 0) - 78.5) < 0.1);
  assert.deepEqual(
    updatedByKey.get("gemini:antigravity-3p-5h")?.modelTps.map((m) => m.name),
    ["Claude Sonnet 4"],
  );
});

test("Antigravity filters out windows whose reset timestamp is already in the past", () => {
  const nowMs = 1_800_000_000_000;
  const expiredReset = Math.floor((nowMs - 60_000) / 1000);
  const activeReset = Math.floor((nowMs + 3_600_000) / 1000);

  const tools = extractHudTools(
    {
      antigravity: {
        available: true,
        stale: false,
        windows: [
          { id: "antigravity-gemini-5h", title: "Gemini 5h", used_pct: 80, usage_known: true, reset: expiredReset },
          { id: "antigravity-gemini-weekly", title: "Gemini 周", used_pct: 61.667, usage_known: true, reset: activeReset },
        ],
      },
    },
    20,
    "today",
    nowMs,
  );

  assert.equal(tools.length, 1);
  assert.equal(tools[0].windows.length, 1);
  assert.equal(tools[0].windows[0].id, "antigravity-gemini-weekly");
  assert.equal(tools[0].quotaLabel, "Gemini 周");
  assert.equal(Math.round(tools[0].remainingPct ?? 0), 38);
});
