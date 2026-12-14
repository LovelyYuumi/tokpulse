import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

test("a missing Codex pin distinguishes sign-in, network, and a different quota window", async t => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { codexQuotaHint } = await server.ssrLoadModule("/src/lib/codexQuota.ts");
  const week = "fixed:codex:codex-week";
  assert.match(codexQuotaHint({ quota_failure: "api_key" }, week), /API Key/);
  assert.match(codexQuotaHint({ quota_failure: "auth_rejected" }, week), /重新登录/);
  assert.match(codexQuotaHint({ quota_failure: "network" }, week), /网络/);
  assert.match(codexQuotaHint({ quota_failure: "rate_limited" }, week), /受限/);
  assert.match(codexQuotaHint({ p5: 0 }, week), /5 小时/);
  assert.match(codexQuotaHint({ pw: 0 }, "fixed:codex:codex-5h"), /周额度/);
  assert.equal(codexQuotaHint({}), null);
  assert.equal(codexQuotaHint({ quota_failure: "untrusted raw value" }, week), null);
});
