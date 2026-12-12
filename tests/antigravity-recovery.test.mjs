import assert from "node:assert/strict";
import test from "node:test";
import { antigravityRecovery } from "../src/popover/antigravity.ts";
import { quotaOverview } from "../src/popover/brief.ts";
import { extractPopoverTools } from "../src/lib/quotaFocus.ts";

const now = 1800000000;
const id = "antigravity-gemini-weekly";
const pin = "fixed:gemini:" + id;
const window = { id, title: "Gemini", usage_known: true, used_pct: 86, reset: now + 120 };
const stale = { available: true, stale: true, updated: now - 302, windows: [window], account_verified: true };

test("verified previous quotas are selectable but excluded from live alerts and forecasts", () => {
  const current = antigravityRecovery(stale, now * 1000);
  assert.deepEqual(current.windows.get(pin), { remaining: 14, minutes: 5 });
  const tools = extractPopoverTools({ antigravity: stale }, 20, "today");
  assert.equal(tools[0].health, "neutral");
  assert.deepEqual(quotaOverview(tools, {}, now * 1000), []);
});

test("missing, unverified, expired, future, and cross-reset data never expose numbers", () => {
  for (const item of [
    { failure: "waiting", known_windows: [id] }, { ...stale, account_verified: false },
    { ...stale, updated: now - 3601 }, { ...stale, updated: now + 1 },
    { ...stale, windows: [{ ...window, reset: now }] },
  ]) assert.equal(antigravityRecovery(item, now * 1000).windows.get(pin), null);
  assert.equal(antigravityRecovery({}, now * 1000), null);
  assert.equal(antigravityRecovery({ ...stale, stale: false }, now * 1000), null);
});
