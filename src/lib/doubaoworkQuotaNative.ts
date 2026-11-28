import { call, inTauri } from "./collector";
import type { RangeKey } from "./types";

export const DOUBAO_QUOTA_PREF = "doubaoWorkQuotaEnabled";
export const DOUBAO_QUOTA_CONFIG = "doubaowork_quota_enabled";
export interface DoubaoQuotaConnection {
  enabled: boolean;
  status: "connected" | "login_required" | "unavailable" | "refreshing";
}

export async function doubaoQuotaConnection(): Promise<DoubaoQuotaConnection> {
  return { enabled: false, status: "unavailable" };
}

export async function requestDoubaoQuotaConnection(range: RangeKey): Promise<DoubaoQuotaConnection | undefined> {
  if (!inTauri) throw new Error("Doubao account connection requires the desktop app");
  const { isHudSurface, openMainWindow } = await import("./surface");
  if (isHudSurface) {
    await openMainWindow(range);
  }
  void call("request_usage_refresh").catch(() => {});
  return undefined;
}
