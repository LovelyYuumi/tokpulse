import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createServer } from "vite";
import { extractPopoverTools } from "../src/lib/quotaFocus.ts";
import { quotaOverview } from "../src/popover/brief.ts";

const now = new Date(2026, 11, 14, 10, 30).getTime();
const reset = now / 1000 + 7200;
const codex = { pw: 10, rw: reset, q_updated: now / 1000 };
const antigravity = { available: true, updated: now / 1000, windows: [
  { id: "antigravity-gemini-weekly", used_pct: 3.7, reset },
] };
const snapshot = { usage: { codex }, updatedAt: now, source: "live", error: null };

let server, tray, setPref;
before(async () => {
  server = await createServer({
    configFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  ({ trayPresentation: tray } = await server.ssrLoadModule("/src/lib/trayQuota.ts"));
  ({ setPref } = await server.ssrLoadModule("/src/lib/prefs.ts"));
});
after(() => server.close());
beforeEach(t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const data = new Map();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v),
  } });
  setPref("appLanguage", "zh");
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  });
});

test("tray and popover agree when only Codex is delayed, then return to live values", () => {
  const usage = { codex: { ...codex, q_updated: now / 1000 - 125 }, antigravity };
  const delayed = tray({ ...snapshot, usage }, null, now);
  const popover = quotaOverview(extractPopoverTools(usage, 20, "today"), {}, now);
  assert.deepEqual(popover.map(x => [x.tool.id, x.previousAt]), [["gemini", null], ["codex", now - 125000]]);
  assert.equal(delayed.title, "96.3% · 90%*");
  assert.match(delayed.tooltip, /Codex 周 90%\* \(上次读数 10:27\)/);
  assert.equal(delayed.remainingPct, 96.3);
  const recovered = tray({ ...snapshot, usage: { codex, antigravity } }, null, now);
  assert.equal(recovered.title, "90% · 96.3%");
  assert.equal(recovered.remainingPct, 90);
  setPref("trayDensity", "single");
  assert.equal(tray({ ...snapshot, usage }, null, now).title, "96.3%");
  setPref("trayDensity", "icon");
  assert.equal(tray({ ...snapshot, usage }, null, now).title, "");
});

test("Codex references expire without a new scan and cannot supply the live ring", () => {
  const first = tray(snapshot, null, now);
  assert.equal(first.deadline, now + 120000);
  assert.equal(tray(snapshot, null, first.deadline - 1).title, "90%");
  const previous = tray(snapshot, null, first.deadline);
  assert.equal(previous.title, "90%*");
  assert.equal(previous.remainingPct, null);
  assert.equal(previous.deadline, now + 3600001);
  assert.equal(tray(snapshot, null, previous.deadline).title, "—");
  assert.equal(tray({ ...snapshot, error: "offline" }, null, now).title, "90%*");
  const short = { ...snapshot, usage: { codex: { ...codex, rw: now / 1000 + 160 } } };
  assert.equal(tray(short, null, first.deadline).deadline, now + 160000);
  assert.equal(tray(short, null, now + 160000).title, "—");
});

test("untrusted or invalid readings never become references; a confirmed zero survives", () => {
  for (const source of ["local", "cache", undefined]) {
    assert.equal(tray({ ...snapshot, source }, null, now).title, "—");
  }
  for (const patch of [{ pw_stale: true }, { rw: null }, { rw: NaN }, { rw: now / 1000 },
    { q_updated: now / 1000 - 3601 }, { q_updated: now / 1000 + 999 }, { pw: NaN }]) {
    const usage = { codex: { ...codex, ...patch } };
    assert.equal(tray({ ...snapshot, usage }, null, now + 120000).title, "—");
  }
  const zero = { ...snapshot, usage: { codex: { ...codex, pw: 100 } } };
  assert.equal(tray(zero, null, now).title, "0%");
  assert.equal(tray(zero, null, now + 120000).title, "0%*");
  setPref("menuBarQuotaCodex", false);
  const usage = { codex: { p5: 17, r5: reset, q_updated: now / 1000 } };
  setPref("menuBarQuotaCodex5h", true);
  assert.equal(tray({ ...snapshot, usage }, null, now + 120000).title, "83%*");
});

test("quota expiry does not replace token totals with quota labels", () => {
  setPref("menuBarContent", "tokens");
  setPref("menuBarTokenClaude", false);
  const usage = { codex: { ...codex, ranges: { today: { in: 72, out: 18 } } } };
  assert.equal(tray({ ...snapshot, usage }, null, now + 120000).title, "90");
});
