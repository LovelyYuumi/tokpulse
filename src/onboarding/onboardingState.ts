export const ONBOARDING_STEPS = ["welcome", "theme", "workflow", "ready"] as const;
export type OnboardingStep = typeof ONBOARDING_STEPS[number];

export const ONBOARDING_STORAGE_KEY = "tokpulseOnboardingCompleted";

export function onboardingStepIndex(step: OnboardingStep): number {
  return ONBOARDING_STEPS.indexOf(step);
}

export function nextOnboardingStep(step: OnboardingStep): OnboardingStep {
  const index = onboardingStepIndex(step);
  return ONBOARDING_STEPS[Math.min(index + 1, ONBOARDING_STEPS.length - 1)];
}

export function prevOnboardingStep(step: OnboardingStep): OnboardingStep {
  const index = onboardingStepIndex(step);
  return ONBOARDING_STEPS[Math.max(index - 1, 0)];
}

export function isFirstOnboardingStep(step: OnboardingStep): boolean {
  return step === ONBOARDING_STEPS[0];
}

export function isLastOnboardingStep(step: OnboardingStep): boolean {
  return step === ONBOARDING_STEPS[ONBOARDING_STEPS.length - 1];
}

export function readBrowserOnboardingDone(storage: Pick<Storage, "getItem"> | null | undefined): boolean {
  try {
    return storage?.getItem(ONBOARDING_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeBrowserOnboardingDone(storage: Pick<Storage, "setItem"> | null | undefined): void {
  try {
    storage?.setItem(ONBOARDING_STORAGE_KEY, "1");
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}
