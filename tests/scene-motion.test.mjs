import assert from "node:assert/strict";
import { test } from "node:test";
import { sceneFPS, popoverParticles, playScene } from "../src/themes/sceneMotion.ts";
import { themes } from "../src/themes/registry.ts";

test("popover artwork keeps its own animation budget without throttling the main panel", () => {
  for (const { id } of themes) {
    assert.equal(sceneFPS(id, "still", true), 0);
    assert.equal(sceneFPS(id, "vivid", false), id === "classic" ? 0 : 30);
    const once = ["classic", "aurora", "sakura"].includes(id);
    assert.equal(sceneFPS(id, "vivid", true), once ? 0 : id === "matrix" ? 12 : 20);
    assert.equal(sceneFPS(id, "gentle", true), once ? 0 : id === "matrix" ? 8 : 12);
  }
  assert.deepEqual(["still", "gentle", "vivid"].map(popoverParticles), [0, 5, 10]);
});

test("scene sleeps without polling, wakes once and releases pending callbacks on hide or teardown", (t) => {
  const raf = new Map(), timers = new Map();
  let id = 0, intersect;
  const queue = (map) => (fn) => { map.set(++id, fn); return id; };
  const run = (map, now) => {
    assert.equal(map.size, 1);
    const [[key, callback]] = map;
    map.delete(key);
    callback(now);
  };
  const fake = {
    IntersectionObserver: class {
      constructor(callback) { intersect = (isIntersecting) => callback([{ isIntersecting }]); }
      observe() { intersect(true); }
      disconnect() { intersect = undefined; }
    },
    document: Object.assign(new EventTarget(), { hidden: false }),
    window: Object.assign(new EventTarget(), { setTimeout: queue(timers) }),
    clearTimeout: (key) => timers.delete(key),
    requestAnimationFrame: queue(raf),
    cancelAnimationFrame: (key) => raf.delete(key),
  };
  for (const [key, value] of Object.entries(fake)) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => prev ? Object.defineProperty(globalThis, key, prev) : delete globalThis[key]);
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  let painted = 0;
  const stop = playScene({}, 20, true, () => painted++);
  const start = performance.now();
  run(raf, start);
  run(timers);
  run(raf, start + 50);
  assert.equal(painted, 1);
  run(timers);
  run(raf, start + 6100);
  assert.equal(raf.size + timers.size, 0);
  window.dispatchEvent(new Event("pointermove"));
  assert.equal(raf.size, 0);
  window.dispatchEvent(new Event("pointerdown"));
  window.dispatchEvent(new Event("keydown"));
  run(raf, performance.now());
  assert.equal(painted, 1);
  assert.equal(timers.size, 1);
  intersect(false);
  assert.equal(timers.size, 0);
  intersect(true);
  assert.equal(raf.size, 1);
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(raf.size, 0);
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(raf.size, 1);
  stop();
  window.dispatchEvent(new Event("pointerdown"));
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(intersect, undefined);
  assert.equal(raf.size + timers.size, 0);
});
