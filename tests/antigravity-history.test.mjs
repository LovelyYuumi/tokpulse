import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

test("Antigravity retry merges into history without replaying other sources or altering token baselines", async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [{
      name: "isolated-history",
      enforce: "pre",
      resolveId(id) { if (id === "./native") return "\0mock-native"; },
      load(id) {
        if (id === "\0mock-native") return "export const readTokeiFile = async () => null, writeTokeiFile = async () => {}";
      },
    }],
  });
  t.after(() => server.close());
  const { recordQuotaHistory, recordAntigravityRetry, quotaHistoryPoints } = await server.ssrLoadModule("/src/lib/quotaHistory.ts");
  const start = new Date(2026, 11, 13, 12, 28, 30).getTime();
  t.mock.timers.enable({ apis: ["Date"], now: start });
  const week = "antigravity-gemini-weekly", short = "antigravity-gemini-5h";
  const reset = start / 1000 + 600;
  const quota = { available: true, updated: start / 1000, windows: [
    { id: week, reset, used_pct: 10 }, { id: short, reset, used_pct: 20 },
    { id: "antigravity-3p-weekly", reset, used_pct: 100, usage_known: false },
  ] };
  const scan = n => ({ codex: { pw: 15, rw: reset, ranges: { today: { models: [{ name: "m", out: n }] } } } });
  await recordQuotaHistory(scan(10));
  await recordAntigravityRetry(quota);
  const [first] = quotaHistoryPoints();
  assert.equal(first.codexWeekRemaining, 85);
  assert.deepEqual(first.antigravityRemaining, { [week]: 90 });
  assert.equal(first.otherRemaining["gemini:" + short], 80);
  assert.equal(first.quotaResets["gemini:" + week], reset);
  t.mock.timers.tick(60_000);
  await recordAntigravityRetry({ ...quota, stale: true });
  await recordAntigravityRetry({ ...quota, available: false });
  assert.equal(quotaHistoryPoints().length, 1);
  await recordAntigravityRetry(quota);
  const second = quotaHistoryPoints()[1];
  assert.equal(second.codexWeekRemaining, undefined);
  assert.deepEqual(second.codexActivity, []);
  assert.deepEqual(second.antigravityRemaining, { [week]: 90 });
  await recordQuotaHistory(scan(13));
  assert.deepEqual(quotaHistoryPoints()[1].codexActivity, [{ model: "m", tokenDelta: 3 }]);
  assert.deepEqual(quotaHistoryPoints()[1].antigravityRemaining, { [week]: 90 });
});
