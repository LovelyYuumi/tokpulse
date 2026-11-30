import { call, inTauri } from "./collector";
import { getPref, setPref } from "./prefs";
export {
  createEmptyQuotaAlertTracker,
  evaluateQuotaAlerts,
  type EvaluateQuotaAlertOptions,
  type QuotaAlertEvent,
  type QuotaAlertTracker,
  type TrackedQuotaWindow,
} from "./quotaAlertLogic";

export const NOTIFY_LOW_QUOTA_KEY = "notifyLowQuota";
export const NOTIFY_QUOTA_RESET_KEY = "notifyQuotaReset";

export function notifyLowQuotaEnabled(): boolean {
  return getPref<boolean>(NOTIFY_LOW_QUOTA_KEY, true);
}

export function setNotifyLowQuotaEnabled(on: boolean): void {
  setPref(NOTIFY_LOW_QUOTA_KEY, on);
}

export function notifyQuotaResetEnabled(): boolean {
  return getPref<boolean>(NOTIFY_QUOTA_RESET_KEY, true);
}

export function setNotifyQuotaResetEnabled(on: boolean): void {
  setPref(NOTIFY_QUOTA_RESET_KEY, on);
}

export async function sendOsNotification(title: string, body: string): Promise<void> {
  if (!inTauri) return;
  await call("send_os_notification", { title, body }).catch(() => {});
}
