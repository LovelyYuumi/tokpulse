import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

test("codex tier helpers sort tiers, mark estimates, format shares, and clamp popover placement", async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { tierKey, tierRows, tierShare, placeTierCard } = await server.ssrLoadModule("/src/lib/codexTiers.ts");

  const model = {
    id: "gpt-5",
    name: "GPT-5",
    serviceTiers: [
      { tier: "ultrafast", long_context: false, fallback: false, requests: 2, pin: 4, pout: 16, pcr: 1, cost: 0.4, threshold: null },
      { tier: "unknown", long_context: false, fallback: false, requests: 1, pin: 2, pout: 10, pcr: 0.5, cost: 0.1, threshold: null },
      { tier: "standard", long_context: true, fallback: false, requests: 3, pin: 2, pout: 8, pcr: 0.5, cost: 0.3, threshold: 272000 },
      { tier: "fast", long_context: false, fallback: true, requests: 2, pin: 3, pout: 12, pcr: 0.75, cost: 0.2, threshold: null },
      { tier: "standard", long_context: false, fallback: false, requests: 2, pin: 1.5, pout: 6, pcr: 0.4, cost: 0.2, threshold: null },
    ],
  };

  const rows = tierRows(model);
  assert.deepEqual(
    rows.map((r) => [r.source.tier, r.source.long_context]),
    [
      ["standard", false],
      ["standard", true],
      ["fast", false],
      ["ultrafast", false],
      ["unknown", false],
    ],
  );
  assert.equal(rows[0].estimated, false);
  assert.equal(rows[2].estimated, true);
  assert.ok(rows[2].cost.startsWith("≈"));
  assert.equal(rows[4].estimated, true);
  assert.ok(rows[1].notes.some((note) => note.includes("272K")));

  const priceRefRows = tierRows({
    id: "gpt-5-mini",
    name: "GPT-5 Mini",
    priceRef: "gpt-5",
    serviceTiers: [{ tier: "standard", long_context: false, fallback: false, requests: 0, pin: 1, pout: 2, pcr: 0, cost: 0, threshold: null }],
  });
  assert.equal(priceRefRows[0].estimated, true);
  assert.equal(priceRefRows[0].requests, "—");
  assert.ok(priceRefRows[0].notes.some((note) => note.includes("gpt-5")));

  const singleShare = tierShare([rows[0]], rows[0]);
  assert.match(singleShare, /2/);
  const multiShare = tierShare(rows, rows[0]);
  assert.match(multiShare, /2/);
  assert.match(multiShare, /10/);
  assert.ok(!multiShare.includes("NaN"));

  const zeroShare = tierShare(
    [
      { ...rows[0], source: { ...rows[0].source, requests: 0, cost: 0 } },
      { ...rows[1], source: { ...rows[1].source, requests: 0, cost: 0 } },
    ],
    { ...rows[0], source: { ...rows[0].source, requests: 0, cost: 0 } },
  );
  assert.ok(!zeroShare.includes("NaN"));

  assert.notEqual(tierKey("gpt-5", rows[0].source), tierKey("gpt-5", rows[1].source));
  assert.notEqual(tierKey("gpt-5", rows[0].source), tierKey("gpt-5-mini", rows[0].source));

  const card = { width: 280, height: 140 };
  const viewport = { width: 1200, height: 800 };
  const placedRight = placeTierCard(
    { left: 100, right: 200, top: 200, bottom: 230 },
    { left: 80, right: 240, top: 180, bottom: 280 },
    card,
    viewport,
  );
  assert.equal(placedRight.side, "right");
  assert.ok(placedRight.x >= 8 && placedRight.x + card.width <= viewport.width - 8);
  assert.ok(placedRight.y >= 8 && placedRight.y + card.height <= viewport.height - 8);

  const placedLeft = placeTierCard(
    { left: 1050, right: 1160, top: 760, bottom: 780 },
    { left: 1000, right: 1180, top: 700, bottom: 790 },
    card,
    viewport,
  );
  assert.equal(placedLeft.side, "left");
  assert.ok(placedLeft.x >= 8 && placedLeft.x + card.width <= viewport.width - 8);
  assert.ok(placedLeft.y >= 8 && placedLeft.y + card.height <= viewport.height - 8);
});
