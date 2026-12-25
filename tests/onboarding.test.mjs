import test from "node:test";
import assert from "node:assert/strict";
import {
  ONBOARDING_STEPS,
  ONBOARDING_STORAGE_KEY,
  isFirstOnboardingStep,
  isLastOnboardingStep,
  nextOnboardingStep,
  onboardingStepIndex,
  prevOnboardingStep,
  readBrowserOnboardingDone,
  writeBrowserOnboardingDone,
} from "../src/onboarding/onboardingState.ts";

test("onboarding state machine steps through welcome -> theme -> workflow -> ready with clamping", () => {
  assert.deepEqual([...ONBOARDING_STEPS], ["welcome", "theme", "workflow", "ready"]);
  assert.equal(onboardingStepIndex("welcome"), 0);
  assert.equal(isFirstOnboardingStep("welcome"), true);
  assert.equal(isLastOnboardingStep("welcome"), false);
  assert.equal(prevOnboardingStep("welcome"), "welcome");
  assert.equal(nextOnboardingStep("welcome"), "theme");
  assert.equal(nextOnboardingStep("theme"), "workflow");
  assert.equal(nextOnboardingStep("workflow"), "ready");
  assert.equal(nextOnboardingStep("ready"), "ready");
  assert.equal(isLastOnboardingStep("ready"), true);
  assert.equal(prevOnboardingStep("ready"), "workflow");
});

test("browser onboarding fallback handles storage read/write and thrown errors safely", () => {
  const map = new Map();
  const storage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
  };
  assert.equal(readBrowserOnboardingDone(storage), false);
  writeBrowserOnboardingDone(storage);
  assert.equal(map.get(ONBOARDING_STORAGE_KEY), "1");
  assert.equal(readBrowserOnboardingDone(storage), true);

  const broken = {
    getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("blocked"); },
  };
  assert.equal(readBrowserOnboardingDone(broken), false);
  assert.doesNotThrow(() => writeBrowserOnboardingDone(broken));
});
