import assert from "node:assert/strict";
import { test } from "node:test";
import { collapsedTools, homeView, setToolsOpen } from "../src/lib/toolDisplay.ts";

test("new users start in list view and explicit view choices survive", () => {
  for (const value of [undefined, null, "signals", "unknown", true]) assert.equal(homeView(value), "signals");
  assert.equal(homeView("cards"), "cards");
});

test("a missing popover preference differs from intentionally expanding all tools", () => {
  const all = ["codex", "claude", "pi"];
  assert.deepEqual(collapsedTools(null, all), all);
  assert.deepEqual(collapsedTools([33], all), all);
  assert.deepEqual(collapsedTools([], all), []);
  assert.deepEqual(collapsedTools(["pi", "pi"], all), ["pi"]);
});

test("changing the visible cards together keeps hidden tools and avoids duplicate IDs", () => {
  const original = ["pi", "codex"];
  assert.deepEqual(setToolsOpen(original, ["codex", "claude"], true), ["pi"]);
  assert.deepEqual(setToolsOpen(original, ["codex", "claude"], false), ["pi", "codex", "claude"]);
  assert.deepEqual(original, ["pi", "codex"]);
});
