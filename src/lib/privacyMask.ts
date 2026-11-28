import { getPref, setPref } from "./prefs";

export const PRIVACY_MASK_KEY = "privacyMask";

export function privacyMaskEnabled(): boolean {
  return getPref<boolean>(PRIVACY_MASK_KEY, false);
}

export function applyPrivacyMaskAttr(on = privacyMaskEnabled()) {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.privacy = on ? "mask" : "";
  }
}

export function setPrivacyMask(on: boolean) {
  setPref(PRIVACY_MASK_KEY, on);
  applyPrivacyMaskAttr(on);
}

export function maskAccountLabel(text: string, masked: boolean): string {
  if (!masked) return text;
  const trimmed = text.trim();
  const at = trimmed.indexOf("@");
  if (at > 0) {
    const local = trimmed.slice(0, at);
    const domain = trimmed.slice(at + 1);
    const dot = domain.lastIndexOf(".");
    const tld = dot >= 0 ? domain.slice(dot) : "";
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***@***${tld}`;
  }
  if (trimmed.length <= 4) return "****";
  return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
}
