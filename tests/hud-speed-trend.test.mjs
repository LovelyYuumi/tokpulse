import assert from "node:assert/strict";
import { test } from "node:test";
import { buildHudCycleItems, extractHudTools } from "../src/hud/hudMetrics.ts";
import { sampleSpeeds, speedTrend } from "../src/hud/speedTrend.ts";

const start = new Date(2026, 11, 12, 12).getTime();
const stat = (o, g, n) => ({ o, g, n, tps: Math.round((o / g) * 10) / 10 });
const tool = (perf) => ({ ranges: { today: { out: perf.o || 1, perf } } });
const items = (usage) => buildHudCycleItems(extractHudTools(usage));
const codex = (o, g, n) => items({ codex: tool(stat(o, g, n)) });

test("a faster idle tool cannot flatten Codex, even when switching quota windows", () => {
  let history = null;
  const samples = [[55000, 1000, 100], [55040, 1001, 101], [55280, 1004, 103], [55340, 1005, 104]];
  for (const [i, counters] of samples.entries()) {
    const rows = items({
      codex: { ...tool(stat(...counters)), pw: 63, p5: 18 },
      gemini: tool(stat(9100, 100, 10)),
    });
    history = sampleSpeeds(history, i % 2 ? rows.reverse() : rows, start + i * 20_000);
    if (i < 3) assert.equal(speedTrend(history, "codex:codex-week"), null);
  }
  const expected = { rates: [40, 80, 60], min: 40, max: 80, average: 68 };
  assert.deepEqual(speedTrend(history, "codex:codex-week"), expected);
  assert.deepEqual(speedTrend(history, "codex:codex-5h"), expected);
  assert.equal(speedTrend(history, "gemini"), null);
  assert.equal(history.series.get("gemini").points.length, 0);
});

test("Antigravity samples only the matching model pool and skips missing counters", () => {
  let history = null;
  const windows = ["gemini", "argon", "3p"].map((id) => ({ id, used_pct: 10 }));
  for (const [i, o] of [100, 160, 260, 300].entries()) {
    const models = {
      "Gemini Pro": stat(o, 2 + i, 2 + i),
      "Gemini Flash": stat(60, 1, 1),
      "Gemini Argon": stat(115, 1, 1),
      "Claude Sonnet": stat(500 + i * 70, 5 + i, 5 + i),
    };
    const rows = items({
      gemini: tool({ ...stat(775 + o + i * 70, 9 + 2 * i, 9 + 2 * i), models }),
      antigravity: { available: true, windows },
    });
    history = sampleSpeeds(history, rows, start + i * 1000);
  }
  assert.deepEqual(speedTrend(history, "gemini:gemini").rates, [60, 100, 40]);
  assert.equal(history.series.get("gemini:argon").points.length, 0);
  assert.equal(speedTrend(history, "gemini:3p"), null);
  assert.equal(history.series.get("gemini:3p").points.length, 3);
  const legacy = items({ gemini: tool(stat(1100, 10, 10)), antigravity: { available: true, windows } });
  assert.equal(sampleSpeeds(history, legacy, start + 5000).series.size, 0);
});

test("duplicate, idle and out-of-order snapshots do not manufacture samples", () => {
  const first = sampleSpeeds(null, codex(500, 10, 5), start);
  assert.equal(sampleSpeeds(first, codex(900, 11, 6), start), first);
  assert.equal(sampleSpeeds(first, codex(900, 11, 6), start - 10), first);
  const idle = sampleSpeeds(first, codex(500, 10, 5), start + 60_000);
  const last = sampleSpeeds(idle, codex(580, 10.8, 6), start + 120_000);
  assert.deepEqual(last.series.get("codex").points, [{ at: start + 120_000, output: 80, seconds: 0.8 }]);
  assert.equal(sampleSpeeds(last, [], start + 130_000).series.size, 0);
  assert.equal(sampleSpeeds(last, items({ codex: tool({ tps: 55, n: 8 }) }), start + 130_000).series.size, 0);
});

test("counter rollbacks, corrections, impossible speeds, sleep and local midnight rebase", () => {
  const midnight = new Date(2026, 11, 13).getTime();
  const first = sampleSpeeds(null, codex(500, 10, 5), midnight - 3000);
  const prev = sampleSpeeds(first, codex(600, 11, 6), midnight - 2000);
  for (const counters of [[50, 1, 1], [700, 12, 6], [700, 11, 7], [6000, 12, 7]]) {
    const next = sampleSpeeds(prev, codex(...counters), midnight - 1000);
    assert.equal(next.series.get("codex").points.length, 0);
  }
  assert.equal(sampleSpeeds(prev, codex(700, 12, 7), midnight).series.get("codex").points.length, 0);
  const day = sampleSpeeds(null, codex(100, 1, 1), start);
  assert.equal(sampleSpeeds(day, codex(200, 2, 2), start + 901_000).series.get("codex").points.length, 0);
});

test("keep at most 16 recent intervals and hide tiny variations or expired samples", () => {
  let history = null;
  let output = 0;
  for (let i = 1; i <= 20; i++) {
    output += 100 + (i % 2);
    history = sampleSpeeds(history, codex(output, i, i), start + i * 1000);
  }
  const points = history.series.get("codex").points;
  assert.equal(points.length, 16);
  assert.equal(points[0].at, start + 5000);
  assert.equal(speedTrend(history, "codex"), null);
  const idle = sampleSpeeds(history, codex(output, 20, 20), start + 919_000);
  assert.equal(idle.series.get("codex").points.length, 2);
});
