import type { Update } from "@tauri-apps/plugin-updater";
import { version as packageVersion } from "../../package.json";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { call, inTauri } from "./collector";
import { installSignedUpdate } from "./installUpdate";
import { fetchPlatformInfo, openExternal } from "./native";
import { getPref, setPref } from "./prefs";
import { UpdateSchedule } from "./updateSchedule";
import { compareSemver, selectReleaseAssetUrl, type ReleaseAsset } from "./semver";

export const AUTO_UPDATE_CHECK_KEY = "autoCheckUpdates";
export const DISMISSED_UPDATE_KEY = "dismissedUpdateVersion";
export const LAST_UPDATE_CHECK_KEY = "lastUpdateCheckAt";

const RELEASES_API = "https://api.github.com/repos/LovelyYuumi/tokpulse/releases/latest";
const RELEASES_PAGE = "https://github.com/LovelyYuumi/tokpulse/releases";
// 静态清单不消耗 GitHub API 的 60 次/小时匿名配额，避免 HTTP 403。
const LATEST_MANIFEST_URL = "https://github.com/LovelyYuumi/tokpulse/releases/latest/download/latest.json";

interface LatestManifest {
  version?: string;
  notes?: string;
  pub_date?: string;
  platforms?: Record<string, { signature?: string; url?: string }>;
}

interface ReleaseFallbackInfo {
  version: string;
  notes: string;
  pub_date: string | null;
  download_url: string | null;
  release_url: string;
  platform_in_manifest: boolean;
}

export interface SharedUpdateState {
  status: UpdateStatus;
  current_version: string;
  available_version: string | null;
  notes: string;
  mode: "native" | "release" | null;
  progress: number | null;
}

export async function fetchSharedUpdateState(): Promise<SharedUpdateState | null> {
  if (!inTauri) return null;
  return (await call<SharedUpdateState>("get_update_state")) ?? null;
}

export async function requestUpdateAction(action: "check" | "install"): Promise<void> {
  if (!inTauri) return;
  await call("request_update_action", { action });
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchLatestManifest(): Promise<LatestManifest> {
  const resp = await fetchWithTimeout(LATEST_MANIFEST_URL, {}, 8000);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return (await resp.json()) as LatestManifest;
}

/** 直装包资产列表仅是锦上添花；API 限流或失败时静默降级，不影响更新检测本身。 */
async function fetchReleaseAssetsQuietly(): Promise<ReleaseAsset[] | null> {
  try {
    const resp = await fetchWithTimeout(RELEASES_API, { headers: { Accept: "application/vnd.github+json" } }, 6000);
    if (!resp.ok) return null;
    const release = (await resp.json()) as { assets?: ReleaseAsset[] };
    return release.assets ?? null;
  } catch {
    return null;
  }
}

export type UpdateStatus = "idle" | "checking" | "available" | "upToDate" | "downloading" | "ready" | "restartRequired" | "error";

export type AvailableUpdate = {
  version: string;
  notes: string;
  date: string | null;
  releaseUrl: string;
} & (
  | { mode: "native"; update: Update; downloadUrl: null }
  | { mode: "release"; downloadUrl: string | null }
);

function releaseVersion(value?: string): string {
  const version = value?.trim().replace(/^v/i, "");
  if (!version || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/.test(version)) {
    throw new Error("Invalid release version");
  }
  return version;
}

async function findUpdate(current: string): Promise<AvailableUpdate | null> {
  if (inTauri) {
    try {
      const { check } = await import("@tauri-apps/plugin-updater");
      const update = await check({ timeout: 10_000 });
      if (!update) return null;
      const version = update.version.replace(/^v/i, "");
      return {
        version, mode: "native", update, downloadUrl: null,
        notes: update.body ?? "", date: update.date ?? null,
        releaseUrl: `${RELEASES_PAGE}/tag/v${version}`,
      };
    } catch {
      // Use the Rust fallback for unsigned releases and WebView CORS restrictions.
    }
    const info = await call<ReleaseFallbackInfo>("check_release_fallback");
    if (!info) throw new Error("Missing release data");
    const version = releaseVersion(info.version);
    if (compareSemver(version, current) <= 0) return null;
    return {
      version, mode: "release",
      notes: info.notes ?? "", date: info.pub_date ?? null,
      downloadUrl: info.download_url ?? null, releaseUrl: info.release_url || RELEASES_PAGE,
    };
  }

  const manifest = await fetchLatestManifest().catch(() => null);
  if (manifest?.version) {
    const version = releaseVersion(manifest.version);
    if (compareSemver(version, current) <= 0) return null;
    const [os, arch] = await fetchPlatformInfo();
    const assets = os === "macos" ? await fetchReleaseAssetsQuietly() : null;
    const downloadUrl = os === "windows" ? manifest.platforms?.[`windows-${arch}`]?.url ?? null :
      assets && selectReleaseAssetUrl(assets, os, arch);
    return {
      version, mode: "release", notes: manifest.notes ?? "", date: manifest.pub_date ?? null,
      downloadUrl, releaseUrl: `${RELEASES_PAGE}/tag/v${version}`,
    };
  }

  const resp = await fetchWithTimeout(RELEASES_API, { headers: { Accept: "application/vnd.github+json" } }, 8000);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const release = (await resp.json()) as {
    tag_name?: string; body?: string; published_at?: string; html_url?: string; assets?: ReleaseAsset[];
  };
  const version = releaseVersion(release.tag_name);
  if (compareSemver(version, current) <= 0) return null;
  const [os, arch] = await fetchPlatformInfo();
  return {
    version, mode: "release",
    notes: release.body ?? "", date: release.published_at ?? null,
    downloadUrl: selectReleaseAssetUrl(release.assets ?? [], os, arch),
    releaseUrl: release.html_url ?? RELEASES_PAGE,
  };
}

export interface UpdaterContextValue {
  status: UpdateStatus;
  currentVersion: string;
  available: AvailableUpdate | null;
  progress: number | null;
  error: string | null;
  dismissed: boolean;
  lastCheckedAt: number | null;
  autoCheck: boolean;
  setAutoCheck: (on: boolean) => void;
  checkForUpdate: (manual?: boolean) => Promise<void>;
  installUpdate: () => Promise<void>;
  dismissUpdate: () => void;
}

const UpdaterContext = createContext<UpdaterContextValue | null>(null);

export function useUpdater(): UpdaterContextValue {
  const ctx = useContext(UpdaterContext);
  if (!ctx) throw new Error("UpdateProvider missing");
  return ctx;
}

export function UpdateProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<UpdateStatus>("idle");
  const [currentVersion, setCurrentVersion] = useState(packageVersion);
  const [available, setAvailable] = useState<AvailableUpdate | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string>(() => getPref<string>(DISMISSED_UPDATE_KEY, ""));
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(() => {
    const val = getPref<number>(LAST_UPDATE_CHECK_KEY, 0);
    return val > 0 ? val : null;
  });
  const [autoCheck, setAutoCheckState] = useState<boolean>(() => getPref<boolean>(AUTO_UPDATE_CHECK_KEY, true));

  const nativeUpdate = available?.mode === "native" ? available.update : null;
  useEffect(() => () => { void nativeUpdate?.close().catch(() => {}); }, [nativeUpdate]);
  const installingRef = useRef(false);
  const installedRef = useRef(false);
  const [schedule] = useState(() => new UpdateSchedule());
  const currentVersionRef = useRef(currentVersion);
  currentVersionRef.current = currentVersion;

  useEffect(() => {
    if (!inTauri) return;
    void import("@tauri-apps/api/app")
      .then(({ getVersion }) => getVersion())
      .then((v) => {
        if (v) setCurrentVersion(v);
      })
      .catch(() => {});
  }, []);

  const setAutoCheck = useCallback((on: boolean) => {
    setAutoCheckState(on);
    setPref(AUTO_UPDATE_CHECK_KEY, on);
  }, []);

  const checkForUpdate = useCallback(async (manual = false) => {
    if (installingRef.current || installedRef.current || !schedule.begin()) return;
    setStatus("checking");
    setError(null);
    setProgress(null);
    let success = false;
    try {
      const result = await findUpdate(currentVersionRef.current);
      success = true;
      const now = Date.now();
      setLastCheckedAt(now);
      setPref(LAST_UPDATE_CHECK_KEY, now);
      // A temporary failure in the signed channel must not downgrade an existing
      // one-click update to a manual download of the same version.
      setAvailable((previous) => previous?.mode === "native" && result?.mode === "release" &&
        previous.version === result.version ? previous : result);
      setStatus(result ? "available" : "upToDate");
      if (manual && result) setDismissedVersion("");
    } catch (err) {
      // Keep any known update visible while disconnected.
      if (manual) setError(err instanceof Error ? err.message : String(err));
      setStatus(manual ? "error" : "idle");
    } finally {
      schedule.finish(success);
    }
  }, [schedule]);

  const installUpdate = useCallback(async () => {
    if (!available || schedule.checking || installingRef.current) return;
    installingRef.current = true;
    setError(null);
    try {
      if (available.mode === "release") {
        await openExternal(available.downloadUrl || available.releaseUrl);
        setStatus("available");
        return;
      }
      if (!installedRef.current) {
        setStatus("downloading");
        setProgress(null);
        await installSignedUpdate(available.update, setProgress);
        installedRef.current = true;
      }
      setStatus("ready");
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus(installedRef.current ? "restartRequired" : "error");
    } finally {
      installingRef.current = false;
      if (!installedRef.current) schedule.wake();
    }
  }, [available, schedule]);

  const dismissUpdate = useCallback(() => {
    if (!available) return;
    setDismissedVersion(available.version);
    setPref(DISMISSED_UPDATE_KEY, available.version);
  }, [available]);

  useEffect(() => {
    if (!autoCheck) return;
    const wake = () => schedule.wake();
    schedule.enable(() => void checkForUpdate(false));
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      schedule.disable();
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [autoCheck, checkForUpdate, schedule]);

  // Publish update state to popover/HUD followers
  useEffect(() => {
    if (!inTauri) return;
    const shared: SharedUpdateState = {
      status,
      current_version: currentVersion,
      available_version: available?.version ?? null,
      notes: available?.notes ?? "",
      mode: available?.mode ?? null,
      progress,
    };
    void call("publish_update_state", { state: shared }).catch(() => {});
  }, [status, currentVersion, available, progress]);

  // Handle update requests triggered from tray menu or popover
  const installRef = useRef(installUpdate);
  installRef.current = installUpdate;

  useEffect(() => {
    if (!inTauri) return;
    let disposed = false;
    const listeners: (() => void)[] = [];
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const actions = await listen<string>("tokpulse://update-action", (event) => {
        if (disposed) return;
        if (event.payload === "check") void checkForUpdate(true);
        else if (event.payload === "wake") schedule.wake();
        else if (event.payload === "install") void installRef.current();
      });
      if (disposed) return actions();
      listeners.push(actions);
      const shown = await listen<string>("tokpulse://refresh", ({ payload }) => {
        if (!disposed && payload === "popover-open") schedule.wake();
      });
      if (disposed) shown();
      else listeners.push(shown);
    });
    return () => {
      disposed = true;
      listeners.forEach((off) => off());
    };
  }, [schedule, checkForUpdate]);

  const dismissed = Boolean(available && dismissedVersion === available.version);

  return (
    <UpdaterContext.Provider
      value={{
        status,
        currentVersion,
        available,
        progress,
        error,
        dismissed,
        lastCheckedAt,
        autoCheck,
        setAutoCheck,
        checkForUpdate,
        installUpdate,
        dismissUpdate,
      }}
    >
      {children}
    </UpdaterContext.Provider>
  );
}
