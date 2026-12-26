import assert from "node:assert/strict";
import test from "node:test";
import { attentionChoice, recentLimit, resolveAttention, toggleAttention, trackActivity, visibleAttention } from "../src/popover/attention.ts";
import { quotaOverview } from "../src/popover/brief.ts";

const time = new Date(2026, 11, 12, 12).getTime();
const reset = time / 1000 + 32000;
const quota = (id, left, end = reset) => ({ id, remainingPct: left, reset: end, stale: false,
  health: left < 20 ? "critical" : "healthy" });
const tools = (tokens = 100, weekly = 13.6, short = 99.5, end = reset) => [
  { id: "codex", todayTokens: 8000, windows: [quota("week", 93)] },
  { id: "gemini", todayTokens: tokens, windows: [quota("week", weekly, end), quota("5h", short)] },
];
const limits = quotaOverview(tools(), {}, time);

test("smart is the default and only valid preferences survive", () => {
  for (const raw of [null, "bad", [], {}, "fixed:", "fixed:gemini"]) assert.equal(attentionChoice(raw), "smart");
  for (const raw of ["smart", "recent", "fixed:gemini:5h"]) assert.equal(attentionChoice(raw), raw);
  assert.equal(resolveAttention(limits, "smart", null, "").current.key, "gemini:week");
});

test("pin follows a stable tool and window id across reorder, loss and restoration", () => {
  const pin = "fixed:gemini:5h";
  const chosen = resolveAttention(limits, pin, null, "");
  assert.equal(chosen.current.key, "gemini:5h");
  assert.equal(chosen.others[0].key, "gemini:week");
  const fallback = resolveAttention(limits.slice(0, 2), pin, null, "");
  assert.equal(fallback.preferred, undefined);
  assert.equal(fallback.current.key, "gemini:week");
  assert.equal(resolveAttention(limits.toReversed(), pin, null, "").current.key, "gemini:5h");
});

test("preview does not replace a pin or jump to a stale alert", () => {
  const pin = "fixed:codex:week";
  const preview = resolveAttention(limits, pin, null, "gemini:week");
  assert.equal(preview.current.key, "gemini:week");
  assert.equal(preview.preferred.key, "codex:week");
  assert.equal(resolveAttention(limits, pin, null, "missing").current.key, "codex:week");
  assert.equal(resolveAttention(limits, pin, null, "").current.key, "codex:week");
});

test("recent usage uses changes in the current day, never all-day totals or a reset jump", () => {
  const first = trackActivity(null, tools(), time);
  assert.equal(recentLimit(limits, first), undefined);
  assert.equal(resolveAttention(limits, "recent", first, "").current, limits[0]);
  const switched = trackActivity(first, tools(100, 1, 99.5, reset + 5000), time + 1000);
  assert.equal(recentLimit(limits, switched), undefined);
  const used = trackActivity(first, tools(101), time + 2000);
  assert.equal(recentLimit(limits, used).tool.id, "gemini");
  assert.equal(trackActivity(used, tools(), time), used);
  const next = tools(101);
  next[0].todayTokens++;
  const more = trackActivity(used, next, time + 3000);
  assert.equal(recentLimit(limits, more).tool.id, "codex");
  assert.equal(recentLimit(limits, trackActivity(more, tools(200), time + 86400000)), undefined);
});

test("a same-cycle quota drop identifies the window even if the token count is unchanged", () => {
  const first = trackActivity(null, tools(), time);
  const short = trackActivity(first, tools(100, 13.6, 96), time + 1000);
  assert.equal(recentLimit(limits, short).key, "gemini:5h");
  const weekly = trackActivity(short, tools(100, 13, 96, reset + 2), time + 2000);
  assert.equal(recentLimit(limits, weekly).key, "gemini:week");
});

test("only low or imminent competing quotas raise an inline warning", () => {
  const others = limits.map((item) => ({ ...item, window: { ...item.window, health: "healthy" } }));
  assert.equal(resolveAttention(others, "smart", null, "").others.length, 0);
  others[2].deadline = 1800;
  assert.deepEqual(resolveAttention(others, "smart", null, "").others.map((item) => item.key), ["gemini:5h"]);
});

test("toggle accepts old single pins, preserves selection order and falls back to smart on last removal", () => {
  const first = "fixed:codex:week", second = "fixed:gemini:week";
  const pins = toggleAttention(first, second);
  assert.deepEqual(pins, [first, second]);
  assert.deepEqual(attentionChoice([first, "recent", null, second, first, {}, "fixed:"]), pins);
  assert.equal(toggleAttention(pins, first), second);
  assert.equal(toggleAttention(second, second), "smart");
  assert.equal(toggleAttention(pins, "recent"), "recent");
  assert.equal(toggleAttention("smart", first), first);
});

test("pinned limits do not duplicate alerts and preview always returns to all available pins", () => {
  const pins = ["fixed:codex:week", "fixed:gemini:week", "fixed:gemini:5h"];
  const pick = (list, key = "") => resolveAttention(list, pins, null, key);
  const all = pick(limits);
  assert.deepEqual(all.slots.map(slot => slot.limit.key), ["codex:week", "gemini:week", "gemini:5h"]);
  assert.equal(all.multiple, true);
  assert.deepEqual(all.others, []);
  const preview = pick(limits, "gemini:5h");
  assert.equal(preview.multiple, false);
  assert.equal(preview.current.key, "gemini:5h");
  const partial = pick(limits.filter(item => item.tool.id === "codex"));
  assert.equal(partial.multiple, true);
  assert.deepEqual(partial.slots.map(slot => slot.limit?.key), ["codex:week", undefined, undefined]);
  assert.deepEqual(partial.missing, pins.slice(1));
  assert.deepEqual(pick(limits.toReversed()).slots, all.slots);
});

test("unavailable Antigravity pins keep their place without stale alerts or changing hidden tools", () => {
  const pins = ["fixed:gemini:antigravity-gemini-weekly", "fixed:codex:codex-week"];
  const visible = new Set(["gemini", "codex"]);
  const pick = (items) => resolveAttention(quotaOverview(items, {}, time), visibleAttention(pins, visible), null, "");
  const gemini = { id: "gemini", windows: [quota("antigravity-gemini-weekly", 13.6)] };
  const codex = { id: "codex", windows: [quota("codex-week", 63)] };
  const before = pick([gemini, codex]);
  for (const window of [[], [{ ...gemini.windows[0], stale: true }], [quota("antigravity-gemini-weekly", 0, time / 1000)]]) {
    const partial = pick([{ ...gemini, windows: window }, codex]);
    assert.deepEqual(partial.slots.map(slot => slot.value), pins);
    assert.equal(partial.slots[0].limit, undefined);
    assert.equal(partial.current.tool.id, "codex");
    assert.deepEqual(partial.others, []);
  }
  assert.deepEqual(pick([]).missing, pins);
  visible.delete("gemini");
  assert.deepEqual(pick([codex]).missing, []);
  assert.equal(pick([codex]).multiple, false);
  visible.add("gemini");
  assert.deepEqual(pick([codex, gemini]), before);
});

test("trackActivity ignores replica ping-pong above low-water mark so Recent spotlight is not hijacked", () => {
  const s1 = trackActivity(null, tools(100, 65.91, 99.5), time);
  const s2 = trackActivity(s1, tools(100, 66.65, 99.5), time + 1000); // bounce up
  assert.equal(recentLimit(limits, s2), undefined);
  const s3 = trackActivity(s2, tools(100, 65.91, 99.5), time + 2000); // back to prior low-water
  assert.equal(recentLimit(limits, s3), undefined);
  const s4 = trackActivity(s3, tools(100, 65.20, 99.5), time + 3000); // genuine new low
  assert.equal(recentLimit(limits, s4).key, "gemini:week");
});
