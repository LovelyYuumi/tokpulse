import assert from "node:assert/strict";
import { test } from "node:test";
import { effectiveMotion, findTheme, motionMode, themes, themeTokens } from "../src/themes/registry.ts";

test("theme IDs stay unique and missing selections keep the original styles", () => {
  assert.equal(new Set(themes.map(({ id }) => id)).size, themes.length);
  assert.equal(findTheme("prism").id, "prism");
  for (const raw of [undefined, null, {}, "missing", 42]) {
    assert.equal(findTheme(raw).id, "classic");
    assert.deepEqual(themeTokens(findTheme(raw), "light"), {});
  }
});

test("reduced motion and lite mode take precedence over the stored motion level", () => {
  for (const motion of ["vivid", "gentle", "still"]) {
    assert.equal(motionMode(motion), motion);
    assert.equal(effectiveMotion(motion, false, false), motion);
    assert.equal(effectiveMotion(motion, true, false), "still");
    assert.equal(effectiveMotion(motion, false, true), "still");
  }
  assert.equal(motionMode({}), "vivid");
});

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const [r, g, b] = hex.slice(1).match(/../g).map((channel) => {
    const n = parseInt(channel, 16) / 255;
    return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}

function contrast(a, b) {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + .05) / (dark + .05);
}

test("every effect palette keeps text and accent legible on both base and card colors", () => {
  for (const theme of themes) {
    if (theme.id === "classic") continue;
    for (const scheme of ["light", "dark"]) {
      const vars = themeTokens(theme, scheme);
      for (const key of ["--text-primary", "--text-secondary", "--text-tertiary", "--accent"]) {
        for (const bg of ["--bg-root", "--bg-panel", "--bg-panel-inset"]) {
          const ratio = contrast(vars[key], vars[bg]);
          assert.ok(ratio >= 4.5, [theme.id, scheme, key, bg, ratio].join(" "));
        }
      }
    }
  }
});

test("the logo endpoint stays distinguishable from the inset plate in every effect theme", () => {
  for (const theme of themes) {
    if (theme.id === "classic") continue;
    for (const scheme of ["light", "dark"]) {
      const vars = themeTokens(theme, scheme);
      const ratio = contrast(vars["--fx-third"], vars["--bg-panel-inset"]);
      assert.ok(ratio >= 3, [theme.id, scheme, ratio].join(" "));
    }
  }
});

test("remote changes, popover lite and system motion restore without stale CSS tokens", async (t) => {
  const values = new Map(), styles = new Map(), events = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const dataset = { surface: "panel" };
  const reduced = { matches: false, addEventListener(_, callback) { this.changed = callback; }, removeEventListener() {} };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  } });
  globalThis.window = {
    matchMedia: (query) => query.includes("reduced-motion") ? reduced : { matches: false },
    addEventListener: (name, callback) => events.set(name, callback),
  };
  globalThis.document = { documentElement: {
    dataset, style: { setProperty: (key, value) => styles.set(key, value), removeProperty: (key) => styles.delete(key) },
  } };
  const { initThemeListener, setThemeMode } = await import("../src/lib/themeMode.ts");
  const { setPref } = await import("../src/lib/prefs.ts");
  const { THEME_ID, MOTION, LITE_EFFECTS_KEY, setSurfaceVisible } = await import("../src/themes/appearance.ts");
  const stop = initThemeListener();
  assert.equal(dataset.palette, "classic");
  setPref("panelFontSize", "large");
  assert.equal(styles.get("--ui-scale"), "1.12");
  setPref(THEME_ID, "prism");
  assert.equal(styles.get("--ui-scale"), "1.12");
  values.set("panelFontSize", '"small"');
  events.get("storage")({ key: "panelFontSize" });
  assert.equal(styles.has("--ui-scale"), false);
  setThemeMode("light");
  assert.equal(styles.get("--accent"), findTheme("prism").light[1]);
  setPref(MOTION, "gentle");
  setPref(LITE_EFFECTS_KEY, true);
  assert.equal(dataset.motion, "gentle");
  setSurfaceVisible(false);
  setPref(THEME_ID, "sakura");
  assert.equal(dataset.motion, "still");
  setSurfaceVisible(true);
  assert.equal(dataset.motion, "gentle");
  dataset.surface = "popover";
  events.get("storage")({ key: LITE_EFFECTS_KEY });
  assert.equal(dataset.motion, "still");
  setPref(LITE_EFFECTS_KEY, false);
  reduced.matches = true;
  reduced.changed();
  assert.equal(dataset.motion, "still");
  reduced.matches = false;
  reduced.changed();
  assert.equal(dataset.motion, "gentle");
  values.clear();
  events.get("storage")({ key: null });
  assert.equal(dataset.palette, "classic");
  assert.equal(styles.size, 0);
  stop();
});
