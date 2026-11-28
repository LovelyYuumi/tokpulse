import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { inTauri } from "./collector";
import { fetchPlatformInfo, openExternal } from "./native";
import { getPref, setPref } from "./prefs";
import { compareSemver, selectReleaseAssetUrl, type ReleaseAsset } from "./semver";

export const AUTO_UPDATE_CHECK_KEY = "autoCheckUpdates";
export const DISMISSED_UPDATE_KEY = "dismissedUpdateVersion";
export const LAST_UPDATE_CHECK_KEY = "lastUpdateCheckAt";

const RELEASES_API = "https://api.github.com/repos/LovelyYuumi/tokpulse/releases/latest";
const RELEASES_PAGE = "https://github.com/LovelyYuumi/tokpulse/releases";
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

export type UpdateStatus = "idle" | "checking" | "available" | "upToDate" | "downloading" | "ready" | "error";

export interface AvailableUpdate {
  version: string;
  notes: string;
  date: string | null;
  mode: "native" | "release";
  downloadUrl: string | null;
  releaseUrl: string;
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

type NativeUpdateHandle = {
  version: string;
  body?: string;
  date?: string;
  downloadAndInstall: (onEvent?: (ev: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void) => Promise<void>;
};

export function UpdateProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<UpdateStatus>("idle");
  const [currentVersion, setCurrentVersion] = useState("0.1.0");
  const [available, setAvailable] = useState<AvailableUpdate | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string>(() => getPref<string>(DISMISSED_UPDATE_KEY, ""));
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(() => {
    const val = getPref<number>(LAST_UPDATE_CHECK_KEY, 0);
    return val > 0 ? val : null;
  });
  const [autoCheck, setAutoCheckState] = useState<boolean>(() => getPref<boolean>(AUTO_UPDATE_CHECK_KEY, true));

  const nativeUpdateRef = useRef<NativeUpdateHandle | null>(null);
  const checkingRef = useRef(false);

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
    if (checkingRef.current) return;
    checkingRef.current = true;
    setStatus("checking");
    setError(null);
    nativeUpdateRef.current = null;

    let resolvedVersion = currentVersion;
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
          const update = (await check({ timeout: 10_000 })) as NativeUpdateHandle | null;
          if (update && update.version) {
            nativeUpdateRef.current = update;
            markChecked();
            setAvailable({
              version: update.version,
              notes: update.body ?? "",
              date: update.date ?? null,
              mode: "native",
              downloadUrl: null,
              releaseUrl: `${RELEASES_PAGE}/tag/v${update.version.replace(/^v/i, "")}`,
            });
            setStatus("available");
            if (manual) setDismissedVersion("");
            return;
          }
        } catch {
          // Fall through to GitHub Releases API check when latest.json / signature is absent or unreachable.
        }
      }

      // Fallback path: GitHub Releases API
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 8000);
      try {
        const resp = await fetch(RELEASES_API, {
          headers: { Accept: "application/vnd.github+json" },
          signal: controller.signal,
        });
        if (resp.status === 404) {
          markChecked();
          setAvailable(null);
          setStatus("upToDate");
          return;
        }
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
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
      } finally {
        window.clearTimeout(timer);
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
  }, [currentVersion]);

  const installUpdate = useCallback(async () => {
    if (!available) return;
    if (available.mode === "native" && nativeUpdateRef.current && inTauri) {
      setStatus("downloading");
      setProgress(0);
      setError(null);
      let total = 0;
      let downloaded = 0;
      try {
        await nativeUpdateRef.current.downloadAndInstall((event) => {
          if (event.event === "Started") {
            total = event.data?.contentLength ?? 0;
            downloaded = 0;
            setProgress(0);
          } else if (event.event === "Progress") {
            downloaded += event.data?.chunkLength ?? 0;
            if (total > 0) {
              setProgress(Math.min(99, Math.round((downloaded / total) * 100)));
            }
          } else if (event.event === "Finished") {
            setProgress(100);
          }
        });
        setStatus("ready");
        const { relaunch } = await import("@tauri-apps/plugin-process");
        await relaunch();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setStatus("error");
      }
      return;
    }

    await openExternal(available.downloadUrl || available.releaseUrl);
  }, [available]);

  const dismissUpdate = useCallback(() => {
    if (!available) return;
    setDismissedVersion(available.version);
    setPref(DISMISSED_UPDATE_KEY, available.version);
  }, [available]);

  // Silent startup check (6s delay, max once per 4 hours unless manually triggered)
  useEffect(() => {
    if (!autoCheck) return;
    const last = getPref<number>(LAST_UPDATE_CHECK_KEY, 0);
    if (last > 0 && Date.now() - last < CHECK_INTERVAL_MS) return;
    const timer = window.setTimeout(() => {
      void checkForUpdate(false);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [autoCheck, checkForUpdate]);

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
