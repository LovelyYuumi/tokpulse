import assert from "node:assert/strict";
import { test } from "node:test";
import { geminiModelSelection, geminiReading, parseGeminiLimits, selectedGeminiModel } from "../src/lib/geminiApp.ts";
import { summarizeCards } from "../src/lib/cardSummary.ts";
import { extractHudTools } from "../src/hud/hudMetrics.ts";
import { quotaOverview, topContributors } from "../src/popover/brief.ts";
import { previewUsage } from "../src/lib/usagePreview.ts";

const at = new Date(2026, 11, 29, 22, 8).getTime();
const text = "更新时间：刚刚 当前用量 已使用 23% 重置时间：02:04 每周限额 已使用 4% 重置时间：1月4日01:04 使用 AI 点数 剩余点数：0";
const quota = parseGeminiLimits(text, at);

test("model preference is independent of window permission and never implies usage", () => {
  const preferences = { model: "Carbon", automatic: true };
  const app = { preferences, ...geminiReading({ status: "open", selector: "Neon 高，选择模型" }, undefined, at) };
  assert.deepEqual(geminiModelSelection(app, true), { source: "window", model: "Neon" });
  assert.deepEqual(geminiModelSelection(app, false), { source: "preferences", ...preferences });
  assert.deepEqual(geminiModelSelection({ ...app, status: "closed" }, true), { source: "preferences", ...preferences });
  assert.equal(geminiModelSelection({ selected: "Neon" }, false), undefined);
  assert.equal(selectedGeminiModel("Carbon 低，选择模型"), "Carbon");
  assert.equal(app.quota, undefined);
  assert.deepEqual(extractHudTools({ gemini_app: app }), []);
  assert.equal(previewUsage({ gemini_app: app }).gemini_app, undefined);
});

test("official usage windows parse local reset clocks across midnight and year boundaries", () => {
  assert.deepEqual(quota.windows, [
    { id: "5h", used: 23, reset: new Date(2026, 11, 30, 2, 4).getTime() / 1000 },
    { id: "week", used: 4, reset: new Date(2027, 0, 4, 1, 4).getTime() / 1000 },
  ]);
  assert.equal(quota.credits, 0);
  const en = parseGeminiLimits("Updated 2 min ago Current usage 23% used Resets at 2:04 AM Weekly limit 4% used Resets Jan 4 at 1:04 AM 200 credits remaining", at);
  assert.deepEqual(en.windows, quota.windows);
  assert.equal(en.at, at - 120000);
  assert.equal(en.credits, 200);
});

test("Gemini localised reset clocks preserve the same official readings", () => {
  const hk = "剛剛更新 目前用量 使用了 23% 將於上午2:04重設 每週上限 使用了 4% 於 1月4日上午1:04重設 尚餘 1,024 點數";
  assert.deepEqual(parseGeminiLimits(hk, at), { ...quota, credits: 1024 });
  assert.equal(parseGeminiLimits(hk.replace("剛剛更新", "上次更新時間：6 分鐘前"), at), undefined);
  for (const date of ["4 Jan", "January 4"]) {
    const uk = `Updated just now 5-hour limit 23% used Resets at 02:04 Weekly limit 4% used Resets on ${date} at 01:04`;
    assert.deepEqual(parseGeminiLimits(uk, at).windows, quota.windows);
  }
});

test("explicitly expired or invalid clocks never turn into live Gemini quotas", () => {
  for (const invalid of ["22:08", "22:07", "12:99", "unknown"]) {
    const reading = parseGeminiLimits(text.replace("02:04", invalid), at);
    assert.deepEqual(reading.windows, [quota.windows[1]]);
  }
  const expired = text.replace("刚刚", "3 分钟前").replace("02:04", "22:07").replace("1月4日01:04", "12月29日22:06");
  assert.equal(parseGeminiLimits(expired, at), undefined);
  assert.equal(parseGeminiLimits(text.replace("02:04", "22:07").replace("1月4日01:04", "12月29日22:07"), at), undefined);
  assert.deepEqual(parseGeminiLimits(text.replace("重置时间：02:04", ""), at).windows[0], { id: "5h", used: 23, reset: null });
});

test("a closed settings page cannot generate a fresh reading, alerts or stale percentages", () => {
  const cached = geminiReading({ status: "open", selector: "Carbon，选择模型" }, quota, at + 20_000);
  assert.equal(cached.selected, "Carbon");
  assert.equal(cached.quota, undefined);
  assert.deepEqual(cached.lastQuota, quota);
  assert.deepEqual(extractHudTools({ gemini_app: cached }), []);
  assert.equal(geminiReading({ status: "open" }, quota, at + 901_000).lastQuota, undefined);
  assert.equal(geminiReading({ status: "permission" }, quota, at).lastQuota, undefined);
  assert.equal(selectedGeminiModel("not a selector"), undefined);
  assert.equal(parseGeminiLimits(text.replace("刚刚", "7 分钟前"), at), undefined);
  assert.equal(parseGeminiLimits("当前用量 已使用 23%", at), undefined);
  assert.equal(parseGeminiLimits(text.replace("23%", "101%"), at).windows.length, 1);
});

test("Gemini App and Antigravity have distinct window IDs and only logged tokens contribute to totals", () => {
  const usage = {
    gemini: { ranges: { today: { in: 100, out: 20, origins: ["antigravity"] } } },
    antigravity: { available: true, windows: [{ id: "antigravity-gemini-weekly", title: "Gemini", used_pct: 28 }] },
    gemini_app: { ranges: { today: { sessions: 5, sent: 42, replies: 41 } }, quota },
  };
  const tools = extractHudTools(usage, 20, "today", at);
  const limits = quotaOverview(tools, undefined, at);
  assert.deepEqual(limits.map(l => [l.key, l.window.remainingPct]), [
    ["gemini:antigravity-gemini-weekly", 72], ["gemini_app:5h", 77], ["gemini_app:week", 96],
  ]);
  const summary = summarizeCards([{ id: "gemini" }, { id: "gemini_app" }], usage, "today", tools);
  assert.equal(quotaOverview(tools, undefined, at + 301000).length, 1);
  assert.equal(summary.localTokens, 120);
  assert.equal(summary.cards[1].appMessages.replies, 41);
  assert.equal(topContributors(summary).length, 1);
  assert.equal(topContributors(summary)[0].geminiSource, "Antigravity");
  assert.equal(previewUsage(usage).gemini_app, undefined);
  assert.equal(extractHudTools(usage, 20, "today", at + 301000).length, 1);
});

import { buildQuotaDailySummary, projectQuotaHistory } from "../src/pages/quotaHistory/projection.ts";
test("Gemini App history uses its own windows, with no Codex activity or inferred reset consumption", () => {
  const t = at / 1000;
  const points = [80, 75, 95, 92].map((left, i) => ({
    timestamp: t + 60 * i,
    otherRemaining: { "gemini_app:5h": left, "gemini_app:week": 98 },
    quotaResets: { "gemini_app:5h": i < 2 ? t + 120 : t + 18000 },
    codexWeekRemaining: 31, codexActivity: [{ model: "GPT", tokens: 900 }],
  }));
  const projection = projectQuotaHistory(points, "Gemini App");
  assert.equal(projection.activityEvents.length, 0);
  assert.deepEqual([...projection.latestValues.values()].sort(), [92, 98]);
  const series = buildQuotaDailySummary(points, t + 240).tools.find(row => row.tool === "Gemini App");
  assert.equal(series.windows.length, 2);
  assert.equal(series.windows[0].days[0].consumed, 8);
});
