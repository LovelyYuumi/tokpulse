import test from "node:test";
import assert from "node:assert/strict";
import { createEmptyQuotaAlertTracker, evaluateQuotaAlerts } from "../src/lib/quotaAlertLogic.ts";

function makeItem(overrides = {}) {
  return {
    key: "claude:q5",
    toolId: "claude",
    toolName: "Claude Code",
    windowLabel: "5h",
    remainingPct: 50,
    reset: 1_800_000_000,
    stale: false,
    todayTokens: 1000,
    todayCost: 1.2,
    tps: 40,
    modelTps: [],
    health: "healthy",
    ...overrides,
  };
}

test("evaluateQuotaAlerts seeds silently on first snapshot and avoids duplicate alerts", () => {
  const t0 = createEmptyQuotaAlertTracker();
  const lowItem = makeItem({ remainingPct: 12, reset: 1_800_000_000 });
  const seed = evaluateQuotaAlerts(t0, [lowItem], {
    lowEnabled: true,
    resetEnabled: true,
    threshold: 20,
    nowMs: 1000,
  });
  assert.equal(seed.events.length, 0);
  assert.equal(seed.next.initialized, true);

  // Next poll in same reset window (even with minor +/- 30s jitter) must NOT repeat alert.
  const sameWindow = evaluateQuotaAlerts(
    seed.next,
    [makeItem({ remainingPct: 8, reset: 1_800_000_030 })],
    { lowEnabled: true, resetEnabled: true, threshold: 20, nowMs: 20_000 },
  );
  assert.equal(sameWindow.events.length, 0);

  // New reset cycle that drops below threshold fires once.
  const nextCycle = evaluateQuotaAlerts(
    sameWindow.next,
    [makeItem({ remainingPct: 15, reset: 1_800_018_000 })],
    { lowEnabled: true, resetEnabled: true, threshold: 20, nowMs: 40_000 },
  );
  assert.equal(nextCycle.events.length, 1);
  assert.equal(nextCycle.events[0].kind, "low");
});

test("evaluateQuotaAlerts triggers reset-ready only after a previously low/exhausted window", () => {
  let tracker = createEmptyQuotaAlertTracker();
  tracker = evaluateQuotaAlerts(tracker, [makeItem({ remainingPct: 80 })], {
    lowEnabled: true,
    resetEnabled: true,
    threshold: 20,
    nowMs: 1000,
  }).next;

  // Drops below threshold -> low alert
  const drop = evaluateQuotaAlerts(tracker, [makeItem({ remainingPct: 10, reset: 1_800_000_000 })], {
    lowEnabled: true,
    resetEnabled: true,
    threshold: 20,
    nowMs: 2000,
  });
  assert.equal(drop.events.length, 1);
  assert.equal(drop.events[0].kind, "low");

  // Window resets back to 100% -> reset alert
  const recovered = evaluateQuotaAlerts(drop.next, [makeItem({ remainingPct: 100, reset: 1_800_018_000 })], {
    lowEnabled: true,
    resetEnabled: true,
    threshold: 20,
    nowMs: 3000,
  });
  assert.equal(recovered.events.length, 1);
  assert.equal(recovered.events[0].kind, "reset");

  // Healthy window resetting (85% -> 100%) must NOT fire reset-ready notification.
  const healthyReset = evaluateQuotaAlerts(
    recovered.next,
    [makeItem({ key: "codex:pw", toolId: "codex", toolName: "Codex", remainingPct: 85 })],
    { lowEnabled: true, resetEnabled: true, threshold: 20, nowMs: 4000 },
  );
  assert.equal(healthyReset.events.length, 0);
  const healthyAfter = evaluateQuotaAlerts(
    healthyReset.next,
    [makeItem({ key: "codex:pw", toolId: "codex", toolName: "Codex", remainingPct: 100 })],
    { lowEnabled: true, resetEnabled: true, threshold: 20, nowMs: 5000 },
  );
  assert.equal(healthyAfter.events.length, 0);
});

test("evaluateQuotaAlerts respects disabled toggles", () => {
  let tracker = createEmptyQuotaAlertTracker();
  tracker = evaluateQuotaAlerts(tracker, [makeItem({ remainingPct: 60 })], {
    lowEnabled: false,
    resetEnabled: false,
    threshold: 20,
    nowMs: 1000,
  }).next;

  const low = evaluateQuotaAlerts(tracker, [makeItem({ remainingPct: 5 })], {
    lowEnabled: false,
    resetEnabled: false,
    threshold: 20,
    nowMs: 2000,
  });
  assert.equal(low.events.length, 0);

  const reset = evaluateQuotaAlerts(low.next, [makeItem({ remainingPct: 100 })], {
    lowEnabled: false,
    resetEnabled: false,
    threshold: 20,
    nowMs: 3000,
  });
  assert.equal(reset.events.length, 0);
});

test("sortedUsageCards pins starred tools to the front in pinned order", async () => {
  // Verify pure pinning logic in cardOrder once updated
  const { sortedUsageCards } = await import("../src/lib/cardOrder.ts");
  const usage = {
    claude: { ranges: { today: { in: 5000, out: 1000, cr: 0, cw: 0 } } },
    codex: { ranges: { today: { in: 100, cached: 0, out: 50 } } },
    gemini: { ranges: { today: { in: 10, cached: 0, out: 10, thoughts: 0 } } },
  };

  const cards = [{ id: "claude" }, { id: "codex" }, { id: "gemini" }];
  const ordered = sortedUsageCards(cards, usage, "today", ["gemini", "codex"]);
  assert.deepEqual(ordered.map((c) => c.id), ["gemini", "codex", "claude"]);
});

test("readAntigravityQuotaWindow extracts weekly and 5h windows cleanly", async () => {
  const { clampRemainingPct, orderTrayQuotaItems, readAntigravityQuotaWindow } = await import("../src/lib/antigravityQuota.ts");
  const nowMs = 1_800_000_000_000;
  const usage = {
    antigravity: {
      available: true,
      stale: false,
      windows: [
        { id: "antigravity-gemini-weekly", used_pct: 48, reset: 1800001000, usage_known: true },
        { id: "antigravity-gemini-5h", used_pct: 53, reset: 1800000200, usage_known: true },
        { id: "3p-weekly", used_pct: 50, reset: 1800003000, usage_known: true },
        { id: "antigravity-3p-5h", used_pct: 10, reset: null, usage_known: false },
      ],
    },
  };

  assert.deepEqual(readAntigravityQuotaWindow(usage, "gemini-weekly", nowMs), {
    value: 48,
    stale: false,
    reset: 1800001000,
  });
  assert.deepEqual(readAntigravityQuotaWindow(usage, "gemini-5h", nowMs), {
    value: 53,
    stale: false,
    reset: 1800000200,
  });
  assert.deepEqual(readAntigravityQuotaWindow(usage, "3p-weekly", nowMs), {
    value: 50,
    stale: false,
    reset: 1800003000,
  });
  assert.deepEqual(readAntigravityQuotaWindow(usage, "3p-5h", nowMs), {
    value: null,
    stale: false,
    reset: null,
  });
  assert.deepEqual(
    readAntigravityQuotaWindow({ antigravity: { available: false, windows: [{ id: "antigravity-gemini-5h", used_pct: 12 }] } }, "gemini-5h", nowMs),
    { value: null, stale: false, reset: null },
  );

  // Expired reset marks window stale even if antigravity.stale is false
  assert.deepEqual(
    readAntigravityQuotaWindow(usage, "gemini-5h", 1_800_000_250_000),
    { value: 53, stale: true, reset: 1800000200 },
  );

  assert.equal(clampRemainingPct(-5), 100);
  assert.equal(clampRemainingPct(120), 0);
  assert.deepEqual(
    orderTrayQuotaItems([
      { id: "codexWeek", value: 39 },
      { id: "claude5h", value: null },
      { id: "antigravityWeek", value: 38 },
      { id: "codex5h", value: 39 },
      { id: "tiny", value: 0.03 },
      { id: "empty", value: 0 },
    ]).map((x) => x.id),
    ["empty", "tiny", "antigravityWeek", "codexWeek", "codex5h", "claude5h"],
  );
});

test("quota labels preserve positive remainders and never round up to full", async () => {
  const { quotaPercent } = await import("../src/lib/quotaPercent.ts");
  for (const [value, label] of [
    [0, "0%"], [0.001, "<0.1%"], [100 - 99.9, "0.1%"], [100 - 99.6, "0.4%"],
    [0.5, "0.5%"], [13.571788, "13.6%"], [40, "40%"], [99.99, ">99.9%"],
    [100, "100%"], [NaN, "—"], [null, "—"], [undefined, "—"],
  ]) assert.equal(quotaPercent(value), label);
});

test("resolveTrayColors and trayIconSignature handle macOS/Windows auto, health, and ring bucketing", async () => {
  const { DEFAULT_TRAY_ICON_COLOR, resolveTrayColors, trayIconSignature } = await import("../src/lib/trayIconLogic.ts");

  assert.equal(DEFAULT_TRAY_ICON_COLOR, "cyan");
  assert.deepEqual(resolveTrayColors(DEFAULT_TRAY_ICON_COLOR, "healthy", false, true), {
    primary: "#2DD4BF",
    secondary: "#38BDF8",
    isTemplate: false,
  });
  assert.equal(resolveTrayColors("auto", "healthy", false, true).isTemplate, true);
  assert.deepEqual(resolveTrayColors("auto", "healthy", true, false), {
    primary: "#111827",
    secondary: "#1E293B",
    isTemplate: false,
  });
  assert.equal(resolveTrayColors("health", "critical", false, true).primary, "#EF4444");
  assert.equal(resolveTrayColors("health", "warn", false, true).primary, "#F59E0B");
  assert.equal(resolveTrayColors("gemini", "healthy", false, true).primary, "#8B5CF6");

  // Ring style quantizes into 5% steps; non-ring styles ignore small percentage jitter
  assert.equal(
    trayIconSignature("ring", "auto", 48, "healthy", false, true),
    trayIconSignature("ring", "auto", 51, "healthy", false, true),
  );
  assert.notEqual(
    trayIconSignature("ring", "auto", 48, "healthy", false, true),
    trayIconSignature("ring", "auto", 42, "healthy", false, true),
  );
  assert.equal(
    trayIconSignature("pulse", "cyan", 12, "critical", false, true),
    trayIconSignature("pulse", "cyan", 92, "healthy", false, true),
  );
});

test("formatShortcutLabel and withShortcutTooltip format macOS/Windows shortcuts and enforce 127-char tray cap", async () => {
  const { formatShortcutLabel, withShortcutTooltip } = await import("../src/lib/shortcutFormat.ts");

  assert.equal(formatShortcutLabel("CommandOrControl+P", true), "⌘P");
  assert.equal(formatShortcutLabel("CommandOrControl+P", false), "Ctrl+P");
  assert.equal(formatShortcutLabel("CommandOrControl+Shift+H", true), "⌘⇧H");
  assert.equal(formatShortcutLabel("CommandOrControl+Shift+H", false), "Ctrl+Shift+H");
  assert.equal(formatShortcutLabel("Alt+Space", true), "⌥Space");
  assert.equal(formatShortcutLabel("Alt+Space", false), "Alt+Space");
  assert.equal(formatShortcutLabel("   ", true), "");
  assert.equal(formatShortcutLabel(null, false), "");

  assert.equal(withShortcutTooltip("TokPulse · Claude 5h 82%", "⌘P"), "TokPulse (⌘P) · Claude 5h 82%");
  assert.equal(withShortcutTooltip("TokPulse", "Ctrl+P"), "TokPulse (Ctrl+P)");
  assert.equal(withShortcutTooltip("Custom", "⌘P"), "Custom (⌘P)");
  assert.equal(withShortcutTooltip("TokPulse · Claude 5h 82%", ""), "TokPulse · Claude 5h 82%");

  const nearLimitBase = "TokPulse · " + "A".repeat(114); // length = 125
  assert.equal(nearLimitBase.length, 125);
  assert.equal(withShortcutTooltip(nearLimitBase, "⌘P"), nearLimitBase);
});

