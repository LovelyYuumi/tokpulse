import type { Update } from "@tauri-apps/plugin-updater";
import { version as packageVersion } from "../../package.json";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { call, inTauri } from "./collector";
import { installSignedUpdate } from "./installUpdate";
import { fetchPlatformInfo, openExternal } from "./native";
import { getPref, setPref } from "./prefs";
import { compareSemver, selectReleaseAssetUrl, shouldRunAutoUpdateCheck, type ReleaseAsset } from "./semver";

export const AUTO_UPDATE_CHECK_KEY = "autoCheckUpdates";
export const DISMISSED_UPDATE_KEY = "dismissedUpdateVersion";
export const LAST_UPDATE_CHECK_KEY = "lastUpdateCheckAt";

const RELEASES_API = "https://api.github.com/repos/LovelyYuumi/tokpulse/releases/latest";
const RELEASES_PAGE = "https://github.com/LovelyYuumi/tokpulse/releases";
// 静态清单不消耗 GitHub API 的 60 次/小时匿名配额，避免 HTTP 403。
const LATEST_MANIFEST_URL = "https://github.com/LovelyYuumi/tokpulse/releases/latest/download/latest.json";
const STARTUP_CHECK_DELAY_MS = 3_000;
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const PERIODIC_TICK_MS = 30 * 60 * 1000;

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
  const lastAttempt = useRef(0);
  const checkingRef = useRef(false);
  const currentVersionRef = useRef(currentVersion);
  currentVersionRef.current = currentVersion;
  const startupCheckedRef = useRef(false);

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
    if (checkingRef.current || installingRef.current || installedRef.current) return;
    lastAttempt.current = Date.now();
    startupCheckedRef.current = true;
    checkingRef.current = true;
    setStatus("checking");
    setError(null);
    setProgress(null);

    let resolvedVersion = currentVersionRef.current;
    if (inTauri) {
      try {
        const { getVersion } = await import("@tauri-apps/api/app");
        resolvedVersion = await getVersion();
        setCurrentVersion(resolvedVersion);
      } catch {
        // ignore
      }
    }

    const markChecked = () => {
      const now = Date.now();
      setLastCheckedAt(now);
      setPref(LAST_UPDATE_CHECK_KEY, now);
    };

    try {
      // Primary path: Tauri 2 signed native updater
      if (inTauri) {
        try {
          const { check } = await import("@tauri-apps/plugin-updater");
          const update = await check({ timeout: 10_000 });
          if (update && update.version) {
            markChecked();
            setAvailable({
              version: update.version,
              notes: update.body ?? "",
              date: update.date ?? null,
              mode: "native",
              update,
              downloadUrl: null,
              releaseUrl: `${RELEASES_PAGE}/tag/v${update.version.replace(/^v/i, "")}`,
            });
            setStatus("available");
            if (manual) setDismissedVersion("");
          } else {
            markChecked();
            setAvailable(null);
            setStatus("upToDate");
          }
          return;
        } catch {
          // Fall through to Rust CORS-free manifest/release check when signature or target entry is absent.
        }

        // Fallback path in Tauri: Rust reqwest (bypasses WKWebView/WebView2 CORS on GitHub 302 redirects)
        const info = await call<ReleaseFallbackInfo>("check_release_fallback");
        if (info) {
          markChecked();
          if (compareSemver(info.version, resolvedVersion) > 0) {
            setAvailable({
              version: info.version.replace(/^v/i, ""),
              notes: info.notes ?? "",
              date: info.pub_date ?? null,
              mode: "release",
              downloadUrl: info.download_url ?? null,
              releaseUrl: info.release_url || RELEASES_PAGE,
            });
            setStatus("available");
            if (manual) setDismissedVersion("");
          } else {
            setAvailable(null);
            setStatus("upToDate");
          }
          return;
        }
      }

      // Browser preview fallback: static latest.json -> GitHub Releases API
      let manifest: LatestManifest | null = null;
      try {
        manifest = await fetchLatestManifest();
      } catch {
        // latest.json 不可用时走下面的 GitHub API 兜底
      }
      if (manifest?.version) {
        markChecked();
        if (compareSemver(manifest.version, resolvedVersion) > 0) {
          const version = manifest.version.replace(/^v/i, "");
          const [os, arch] = await fetchPlatformInfo();
          const platformKey = `${os === "macos" ? "darwin" : "windows"}-${arch}`;
          let downloadUrl = os === "windows" ? manifest.platforms?.[platformKey]?.url ?? null : null;
          if (os === "macos") {
            // macOS 的 manifest 条目是 updater 用的 .app.tar.gz，手动下载应优先取 DMG
            const assets = await fetchReleaseAssetsQuietly();
            downloadUrl = (assets && selectReleaseAssetUrl(assets, os, arch)) ?? downloadUrl;
          }
          setAvailable({
            version,
            notes: manifest.notes ?? "",
            date: manifest.pub_date ?? null,
            mode: "release",
            downloadUrl,
            releaseUrl: `${RELEASES_PAGE}/tag/v${version}`,
          });
          setStatus("available");
          if (manual) setDismissedVersion("");
        } else {
          setAvailable(null);
          setStatus("upToDate");
        }
        return;
      }

      // Fallback path 2: GitHub Releases API（60 次/小时匿名配额；403 时给出限流提示）
      const resp = await fetchWithTimeout(RELEASES_API, { headers: { Accept: "application/vnd.github+json" } }, 8000);
      if (resp.status === 404) {
        markChecked();
        setAvailable(null);
        setStatus("upToDate");
        return;
      }
      if (!resp.ok) {
        const reason = resp.status === 403 ? "HTTP 403 (GitHub API rate limit)" : `HTTP ${resp.status}`;
        throw new Error(reason);
      }
      const release = (await resp.json()) as {
        tag_name?: string;
        body?: string;
        published_at?: string;
        html_url?: string;
        assets?: ReleaseAsset[];
      };
      markChecked();
      const tag = release.tag_name ?? "";
      if (tag && compareSemver(tag, resolvedVersion) > 0) {
        const [os, arch] = await fetchPlatformInfo();
        const assetUrl = selectReleaseAssetUrl(release.assets ?? [], os, arch);
        setAvailable({
          version: tag.replace(/^v/i, ""),
          notes: release.body ?? "",
          date: release.published_at ?? null,
          mode: "release",
          downloadUrl: assetUrl,
          releaseUrl: release.html_url ?? RELEASES_PAGE,
        });
        setStatus("available");
        if (manual) setDismissedVersion("");
      } else {
        setAvailable(null);
        setStatus("upToDate");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (manual) {
        setError(msg);
        setStatus("error");
      } else {
        setStatus("idle");
      }
    } finally {
      checkingRef.current = false;
    }
  }, []);

  const installUpdate = useCallback(async () => {
    if (!available || checkingRef.current || installingRef.current) return;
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
    }
  }, [available]);

  const dismissUpdate = useCallback(() => {
    if (!available) return;
    setDismissedVersion(available.version);
    setPref(DISMISSED_UPDATE_KEY, available.version);
  }, [available]);

  // Silent cold-start check (3s delay, not blocked by 4h periodic cooldown) + periodic 4h re-check while running
  useEffect(() => {
    if (!autoCheck) return;
    let startupTimer: number | undefined;
    if (!startupCheckedRef.current) {
      startupTimer = window.setTimeout(() => {
        if (startupCheckedRef.current) return;
        startupCheckedRef.current = true;
        if (shouldRunAutoUpdateCheck("startup", getPref<number>(LAST_UPDATE_CHECK_KEY, 0), Date.now(), CHECK_INTERVAL_MS)) {
          void checkForUpdate(false);
        }
      }, STARTUP_CHECK_DELAY_MS);
    }
    const periodicTimer = window.setInterval(() => {
      const last = getPref<number>(LAST_UPDATE_CHECK_KEY, 0);
      if (shouldRunAutoUpdateCheck("periodic", last, Date.now(), CHECK_INTERVAL_MS)) {
        void checkForUpdate(false);
      }
    }, PERIODIC_TICK_MS);
    return () => {
      if (startupTimer !== undefined) window.clearTimeout(startupTimer);
      window.clearInterval(periodicTimer);
    };
  }, [autoCheck, checkForUpdate]);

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
  const autoCheckRef = useRef(autoCheck);
  autoCheckRef.current = autoCheck;
  const checkRef = useRef(checkForUpdate);
  checkRef.current = checkForUpdate;
  const installRef = useRef(installUpdate);
  installRef.current = installUpdate;

  useEffect(() => {
    if (!inTauri) return;
    let disposed = false;
    const listeners: (() => void)[] = [];
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const actions = await listen<string>("tokpulse://update-action", (event) => {
        if (disposed) return;
        if (event.payload === "check") void checkRef.current(true);
        else if (event.payload === "install") void installRef.current();
      });
      if (disposed) return actions();
      listeners.push(actions);
      // Catch up after sleep without checking on every tray click or retrying a failed check in a loop.
      const shown = await listen<string>("tokpulse://refresh", ({ payload }) => {
        if (disposed || payload !== "popover-open" || !autoCheckRef.current || !startupCheckedRef.current) return;
        const now = Date.now();
        if (now - lastAttempt.current < PERIODIC_TICK_MS) return;
        if (shouldRunAutoUpdateCheck("periodic", getPref<number>(LAST_UPDATE_CHECK_KEY, 0), now, CHECK_INTERVAL_MS)) {
          void checkRef.current(false);
        }
      });
      if (disposed) shown();
      else listeners.push(shown);
    });
    return () => {
      disposed = true;
      listeners.forEach((off) => off());
    };
  }, []);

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
