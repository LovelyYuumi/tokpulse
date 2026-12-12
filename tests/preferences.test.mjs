import assert from "node:assert/strict";
import { test } from "node:test";

test("scalar reads are cached until local writes and remote preference changes, objects stay independent", async () => {
  const values = new Map();
  let reads = 0;
  const listeners = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem(key) { reads++; return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
  } });
  globalThis.window = { addEventListener: (name, listener) => listeners.set(name, listener) };
  try {
    const { getPref, setPref } = await import("../src/lib/prefs.ts");
    assert.equal(getPref("size", "small"), "small");
    assert.equal(getPref("size", "large"), "large");
    assert.equal(reads, 1);
    setPref("size", "small");
    assert.equal(getPref("size", "large"), "small");
    values.set("size", '"large"');
    listeners.get("storage")({ key: "size" });
    assert.equal(getPref("size", "small"), "large");
    setPref("pins", ["pi"]);
    getPref("pins", []).push("codex");
    assert.deepEqual(getPref("pins", []), ["pi"]);
    values.clear();
    listeners.get("storage")({ key: null });
    assert.equal(getPref("size", "small"), "small");
  } finally {
    delete globalThis.window;
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});
