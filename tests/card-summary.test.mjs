import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeCards, tokenShares } from "../src/lib/cardSummary.ts";
import { buildHudCycleItems, extractHudTools, initialHudIndex } from "../src/hud/hudMetrics.ts";

const stat = (tokens) => ({ ranges: { today: { in: tokens } } });
const specs = (...ids) => ids.map((id) => ({ id }));

test("visible local cards include reserve tokens and exclude hidden tools and account totals", () => {
  const usage = {
    codex: { ...stat(60), reserve_ranges: stat(5).ranges },
    qoder: stat(35),
    pi: stat(990),
    cursor: { usage: stat(150) },
    zai: { usage: stat(30) },
    grok_bot: { quota: { usage: stat(40) } },
  };
  const summary = summarizeCards(specs("qoder", "codex", "cursor", "zai", "grok-bot"), usage, "today", [
    { id: "pi", tps: 600, todayCost: 99 }, { id: "codex", tps: 35, todayCost: 12 },
  ]);
  assert.equal(summary.localTokens, 100);
  assert.equal(summary.accountTokens, 220);
  assert.equal(summary.cards.find(({ spec }) => spec.id === "codex").metric.tps, 35);
  assert.equal(summary.cost, 12);
  const { segments } = tokenShares(summary);
  assert.deepEqual(segments.map((item) => [item.spec.id, item.offset, item.share]), [["codex", 0, 65], ["qoder", 65, 35]]);
  assert.equal(summary.cards[0].spec.id, "qoder");
});

test("account-only ranges keep their label, and empty ranges never draw a fabricated share", () => {
  const usage = { cursor: { usage: stat(30) } };
  const today = tokenShares(summarizeCards(specs("cursor"), usage, "today", []));
  assert.equal(today.accountOnly, true);
  assert.equal(today.segments[0].share, 100);
  const yesterday = tokenShares(summarizeCards(specs("cursor"), usage, "yesterday", []));
  assert.deepEqual(yesterday.segments, []);
  assert.equal(yesterday.total, 0);
});

test("the fourth row covers all remaining tools when there are more than four", () => {
  const usage = { pi: stat(40), qoder: stat(30), claude: stat(15), opencode: stat(10), hermes: stat(5) };
  const summary = summarizeCards(specs(...Object.keys(usage)), usage, "today", []);
  assert.deepEqual(tokenShares(summary).segments.at(-1), { spec: null, tokens: 15, share: 15, offset: 85 });
});

test("HUD starts at the limiting current window without reordering paging", () => {
  const now = 1_800_000_000;
  const usage = { claude: { q5: 47, q5_reset: now + 1, q7: 82, q7_reset: now + 2 }, codex: { p5: 100, r5: now } };
  const items = buildHudCycleItems(extractHudTools(usage, 20, "today", now * 1000));
  assert.equal(items.length, 2);
  assert.equal(initialHudIndex(items), 1);
  assert.equal(items[1].remainingPct, 18);
  assert.equal(initialHudIndex([]), 0);
});

test("account costs never enter local CNY totals and tool currencies stay separate", () => {
  const usage = { opencode: { ranges: { today: { in: 600, cost_cny: 8.52 } } }, cursor: { ...stat(10), ranges: { today: { cost_cny: 199 } } } };
  const summary = summarizeCards(specs("opencode", "cursor"), usage, "today", [{ id: "opencode", todayCost: 2.43 }]);
  assert.equal(summary.costCny, 8.52);
  assert.equal(summary.cost, 2.43);
});
