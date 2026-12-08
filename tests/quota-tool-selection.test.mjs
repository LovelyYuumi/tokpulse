import assert from "node:assert/strict";
import { test } from "node:test";
import { pickQuotaTool, toolHasQuotaReadings } from "../src/pages/quotaHistory/projection.ts";

const TOOLS = ["Claude Code", "Codex", "Antigravity"];

test("pickQuotaTool keeps the remembered tool when it is still available", () => {
  assert.equal(pickQuotaTool(TOOLS, "Codex", () => false), "Codex");
});

test("pickQuotaTool drops a remembered tool that was disabled in settings", () => {
  const enabled = ["Codex", "Antigravity"];
  assert.equal(pickQuotaTool(enabled, "Claude Code", () => false), "Codex");
});

test("pickQuotaTool prefers a tool that actually has readings", () => {
  const enabled = ["Claude Code", "Codex", "Antigravity"];
  assert.equal(pickQuotaTool(enabled, null, (tool) => tool === "Codex"), "Codex");
  assert.equal(pickQuotaTool(enabled, undefined, (tool) => tool === "Antigravity"), "Antigravity");
});

test("pickQuotaTool falls back to the first candidate when nothing has readings", () => {
  assert.equal(pickQuotaTool(TOOLS, null, () => false), "Claude Code");
  assert.equal(pickQuotaTool(["Codex", "Antigravity"], null, () => false), "Codex");
});

test("pickQuotaTool returns null when every tool is hidden", () => {
  assert.equal(pickQuotaTool([], "Codex", () => true), null);
});

test("toolHasQuotaReadings only counts readings for the requested tool", () => {
  const points = [{ timestamp: 1, claudeWeekRemaining: 62, claudeActivity: [], codexActivity: [] }];
  assert.equal(toolHasQuotaReadings(points, "Claude Code"), true);
  assert.equal(toolHasQuotaReadings(points, "Codex"), false);
  assert.equal(toolHasQuotaReadings(points, "Antigravity"), false);
});

test("toolHasQuotaReadings accepts antigravity snapshots and ignores out-of-range values", () => {
  const points = [
    { timestamp: 1, claudeActivity: [], codexActivity: [], antigravityRemaining: { "antigravity-gemini-weekly": 41 } },
    { timestamp: 2, claudeActivity: [], codexActivity: [], antigravityRemaining: { "antigravity-gemini-weekly": 130 } },
  ];
  assert.equal(toolHasQuotaReadings(points, "Antigravity"), true);

  const onlyInvalid = [points[1]];
  assert.equal(toolHasQuotaReadings(onlyInvalid, "Antigravity"), false);
});

test("toolHasQuotaReadings handles an empty history", () => {
  assert.equal(toolHasQuotaReadings([], "Claude Code"), false);
});
// ---------- buildQuotaDailySummary：弹层每日额度摘要 ----------

import { buildQuotaDailySummary } from "../src/pages/quotaHistory/projection.ts";

const HOUR = 3600;
const DAY = 24 * HOUR;
// 2026-12-07 00:00 本地时间附近的整点时间戳（用本地时区构造，避免测试跨时区漂移）
const dayStart = Math.floor(new Date(2026, 11, 7, 0, 0, 0).getTime() / 1000);

function point(t, fields) {
  return { timestamp: t, claudeActivity: [], codexActivity: [], ...fields };
}

test("buildQuotaDailySummary groups daily consumption per tool and window", () => {
  const points = [
    point(dayStart + HOUR, { codexWeekRemaining: 90 }),
    point(dayStart + 2 * HOUR, { codexWeekRemaining: 78 }),
    point(dayStart + DAY + HOUR, { codexWeekRemaining: 70 }),
  ];
  const summary = buildQuotaDailySummary(points, dayStart + DAY + 2 * HOUR);
  assert.equal(summary.tools.length, 1);
  const codex = summary.tools[0];
  assert.equal(codex.tool, "Codex");
  assert.equal(codex.windows.length, 1);
  const days = codex.windows[0].days;
  assert.equal(days.length, 2);
  // 新 → 旧：第二天掉 8，第一天掉 12
  assert.equal(days[0].consumed, 8);
  assert.equal(days[1].consumed, 12);
});

test("buildQuotaDailySummary downsamples spark to one point per hour", () => {
  const points = [
    point(dayStart + 60, { codexWeekRemaining: 90 }),
    point(dayStart + 120, { codexWeekRemaining: 85 }),
    point(dayStart + HOUR + 60, { codexWeekRemaining: 80 }),
  ];
  const summary = buildQuotaDailySummary(points, dayStart + 2 * HOUR);
  const spark = summary.tools[0].windows[0].spark;
  assert.equal(spark.length, 2);
  assert.equal(spark[0].v, 85); // 同一小时留最后一个读数
  assert.equal(spark[1].v, 80);
  assert.ok(spark[0].t < spark[1].t);
});

test("buildQuotaDailySummary keeps antigravity windows separate and skips empty tools", () => {
  const points = [
    point(dayStart + HOUR, { antigravityRemaining: { "antigravity-gemini-weekly": 60 } }),
    point(dayStart + 2 * HOUR, { antigravityRemaining: { "antigravity-gemini-weekly": 55, "antigravity-3p-weekly": 90 } }),
  ];
  const summary = buildQuotaDailySummary(points, dayStart + 3 * HOUR);
  assert.equal(summary.tools.length, 1);
  const antigravity = summary.tools[0];
  assert.equal(antigravity.tool, "Antigravity");
  assert.equal(antigravity.windows.length, 2);
  assert.deepEqual(antigravity.windows.map(w => w.window), ["Gemini 周", "Claude/GPT 周"]);
});

test("buildQuotaDailySummary returns empty tools for an empty history", () => {
  const summary = buildQuotaDailySummary([], dayStart);
  assert.deepEqual(summary.tools, []);
  assert.equal(summary.generatedAt, dayStart);
});
