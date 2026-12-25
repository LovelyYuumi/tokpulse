import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { call, collectJSON, inTauri } from "./collector";
import { L } from "./i18n";
import { GEMINI_WINDOW_PREF, geminiReading, type AppQuota, type GeminiWindow } from "./geminiApp";
import { getPref, usePrefsVersion } from "./prefs";
import { newerSnapshot, quotaRefreshBaseline, shouldRefreshOnPopoverOpen, shouldSyncPopoverSnapshot, type SharedUsageState, type UsageSnapshot } from "./usageSnapshot";
import { loadQuotaHistory, quotaHistoryPoints, recordAntigravityRetry, subscribeQuotaHistory } from "./quotaHistory";
import { buildQuotaDailySummary, type QuotaDailySummary } from "../pages/quotaHistory/projection";
import { readTokeiFile, writeTokeiFile } from "./native";
import { withShortcutTooltip } from "./shortcutFormat";
import { isPopoverSurface } from "./surface";
import { decodeUsagePreview, encodeUsagePreview, initialUsage, USAGE_PREVIEW_FILE } from "./usagePreview";
import type { RangeKey, Usage } from "./types";

const VISIBLE_INTERVAL = 20_000;
const IDLE_INTERVAL = 60_000;
const READY = Promise.resolve();

export interface UsageStore {
  usage: Usage | null;
  error: string | null;
  refreshing: boolean;
  previewing: boolean;
  live: boolean;
  source: SharedUsageState["source"];
  lastUpdated: string;
  updatedAt: number | null;
  /** 每日额度消耗摘要：Leader 本地计算，Follower 从快照接收。 */
  quotaDaily: QuotaDailySummary | null;
  refresh: () => void;
}

const UsageContext = createContext<UsageStore | null>(null);
const RefreshUsageContext = createContext<(() => void) | null>(null);

export function useUsageStore(): UsageStore {
  const store = useContext(UsageContext);
  if (!store) throw new Error("UsageProvider missing");
  return store;
}

export function useRefreshUsage(): () => void {
  const refresh = useContext(RefreshUsageContext);
  if (!refresh) throw new Error("UsageProvider missing");
  return refresh;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function UsageProvider({
  children,
  onUsage,
  shared = false,
  collectorReady = READY,
}: {
  children: ReactNode;
  onUsage?: (usage: Usage) => void;
  shared?: boolean;
  collectorReady?: Promise<void>;
}) {
  const follower = shared && inTauri;
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [source, setSource] = useState<SharedUsageState["source"]>("live");
  const [quotaDaily, setQuotaDaily] = useState<QuotaDailySummary | null>(null);
  usePrefsVersion();
  const geminiEnabled = getPref("showGemini", true);

  const date = updatedAt != null ? new Date(updatedAt) : null;
  const stamp = date ? `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` : "";
  const timeLabel = date ? (source === "cache" ? L("上次数据 %@", stamp) : L("更新 %@", stamp)) : L("加载中…");
  const lastUpdated = error
    ? `${L("加载失败")} · ${timeLabel}`
    : source === "local" && refreshing
      ? `${timeLabel} · ${L("额度更新中…")}`
      : timeLabel;

  const snapshot = useRef<UsageSnapshot | null>(null);
  const lastGeminiQuota = useRef<AppQuota | undefined>(undefined);
  const lastFullRefresh = useRef<number | null>(null);
  const lastQuotaRequest = useRef(0);
  const inFlight = useRef(false);
  const pending = useRef(false);
  const firstRefresh = useRef(true);
  const onUsageRef = useRef(onUsage);
  onUsageRef.current = onUsage;

  const runRefresh = useCallback((interactive: boolean) => {
    if (follower) {
      setRefreshing(true);
      void call("request_usage_refresh").catch((err) => {
        setError(String(err));
        setRefreshing(false);
      });
      return;
    }
    if (inFlight.current) {
      pending.current = true;
      return;
    }
    inFlight.current = true;
    setRefreshing(true);
    const first = firstRefresh.current;
    firstRefresh.current = false;
    if (interactive) lastQuotaRequest.current = Date.now();
    const args = ["--json", "--no-sync-snapshot"];
    if (interactive) args.push("--fresh-quotas");
    const operation = first
      ? initialUsage(
          collectorReady,
          async () => decodeUsagePreview(await readTokeiFile(USAGE_PREVIEW_FILE)),
          (flags) => collectJSON<Usage>(flags.includes("--local-only") ? flags : args),
          (value, nextSource) => {
            setUsage(value.usage);
            setUpdatedAt(value.updatedAt);
            setSource(nextSource);
          },
        )
      : collectorReady.then(() => collectJSON<Usage>(args));

    operation
      .then(async (next) => {
        const enabled = () => getPref<boolean>("showGeminiApp", true) === true && getPref<boolean>(GEMINI_WINDOW_PREF, false) === true;
        if (inTauri && next.gemini_app?.ranges && enabled()) {
          const screen = await call<GeminiWindow>("read_gemini_app_window").catch(() => undefined);
          if (enabled()) {
            const reading = geminiReading(screen ?? { status: "unavailable" }, lastGeminiQuota.current, Date.now());
            lastGeminiQuota.current = reading.quota ?? reading.lastQuota;
            next.gemini_app = { ...next.gemini_app, ...reading };
          } else lastGeminiQuota.current = undefined;
        } else lastGeminiQuota.current = undefined;
        setUsage(next);
        setError(null);
        const now = Date.now();
        lastFullRefresh.current = quotaRefreshBaseline(next, now, lastQuotaRequest.current);
        setUpdatedAt(now);
        setSource("live");
        const preview = encodeUsagePreview(next, now);
        if (preview) {
          void writeTokeiFile(USAGE_PREVIEW_FILE, preview).catch((err) =>
            console.error("TokPulse usage preview save failed", err),
          );
        }
        onUsageRef.current?.(next);
      })
      .catch((err) => {
        setError(String(err));
      })
      .finally(() => {
        inFlight.current = false;
        setRefreshing(false);
        if (pending.current) {
          pending.current = false;
          runRefresh(true);
        }
      });
  }, [follower, collectorReady]);
  const refresh = useCallback(() => runRefresh(true), [runRefresh]);

  // Only the leader retries. A newer full result or a settings change wins the race.
  useEffect(() => {
    const delay = usage?.antigravity?.retry_after;
    if (follower || !inTauri || !geminiEnabled || !usage || source !== "live" ||
        typeof delay !== "number" || !Number.isFinite(delay) || delay < 1 || delay > 4) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (inFlight.current || !getPref("showGemini", true)) return;
      try {
        const quota = await collectJSON<Usage["antigravity"]>(["--antigravity-only"]);
        if (cancelled || inFlight.current || !getPref("showGemini", true)) return;
        setUsage((current) => current === usage ? { ...usage, antigravity: quota } : current);
        if (quota?.available && !quota.stale) void recordAntigravityRetry(quota);
      } catch {
        if (cancelled) return;
        setUsage((current) => current === usage ? {
          ...usage, antigravity: { ...usage.antigravity, retry_after: undefined },
        } : current);
      }
    }, delay * 1000);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [follower, geminiEnabled, source, usage]);

  useEffect(() => {
    if (!inTauri || follower) return;
    const state: SharedUsageState = { usage, error, updated_at: updatedAt, refreshing, source, quota_daily: quotaDaily };
    void call("publish_usage_snapshot", { snapshot: state }).catch((err) =>
      console.error("TokPulse usage snapshot publish failed", err),
    );
  }, [usage, error, updatedAt, refreshing, source, quotaDaily, follower]);

  // Leader：额度历史一变（每次采集落盘 / 首次读文件）就重算每日摘要，随上面的 effect 一起发布。
  useEffect(() => {
    if (follower) return;
    const update = () => setQuotaDaily(buildQuotaDailySummary(quotaHistoryPoints()));
    const off = subscribeQuotaHistory(update);
    void loadQuotaHistory().then(update).catch((err) => console.error("TokPulse quota daily load failed", err));
    return off;
  }, [follower]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    if (follower) {
      const apply = (next: UsageSnapshot) => {
        if (disposed) return;
        const selected = newerSnapshot(snapshot.current, next);
        if (selected === snapshot.current) return;
        snapshot.current = selected;
        setUsage(selected.state.usage);
        setError(selected.state.error);
        setUpdatedAt(selected.state.updated_at);
        setRefreshing(selected.state.refreshing);
        setSource(selected.state.source ?? "live");
        setQuotaDaily(selected.state.quota_daily ?? null);
      };
      void import("@tauri-apps/api/event")
        .then(async ({ listen }) => {
          const off = await listen<UsageSnapshot>("tokpulse://usage-state", (event) => apply(event.payload));
          if (disposed) {
            off();
            return;
          }
          unlisten = off;
          const syncSnapshot = async () => {
            const next = await call<UsageSnapshot>("get_usage_snapshot");
            if (next) apply(next);
          };
          await syncSnapshot();
          if (disposed || !isPopoverSurface) return;
          // A suspended popover may have missed the leader's most recent broadcast.
          const offShown = await listen("tokpulse://popover-shown", () => {
            if (!disposed && shouldSyncPopoverSnapshot(snapshot.current?.state, Date.now())) {
              void syncSnapshot().catch(() => { /* Keep the event subscription and the last reading. */ });
            }
          });
          if (disposed) return offShown();
          unlisten = () => { offShown(); off(); };
        })
        .catch((err) => {
          if (!disposed) setError(String(err));
        });
      return () => {
        disposed = true;
        unlisten?.();
      };
    }

    if (!inFlight.current) refresh();
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      // The native watcher owns the idle cadence, even when the WebView is suspended.
      if (inTauri && document.visibilityState !== "visible") return;
      const interval = document.visibilityState === "visible" ? VISIBLE_INTERVAL : IDLE_INTERVAL;
      timer = window.setTimeout(() => {
        if (!inFlight.current) runRefresh(false);
        schedule();
      }, interval);
    };
    schedule();

    const onVisibility = () => {
      if (document.visibilityState === "visible" && !inFlight.current) refresh();
      schedule();
    };
    document.addEventListener("visibilitychange", onVisibility);

    if (inTauri) {
      void import("@tauri-apps/api/event")
        .then(async ({ listen }) => {
          const offs = await Promise.all([
            listen("tokpulse://refresh", ({ payload }) => {
              const automatic = payload === "popover-open" || payload === "wake" || payload === "periodic";
              if (!automatic || shouldRefreshOnPopoverOpen(lastFullRefresh.current, inFlight.current, Date.now())) {
                runRefresh(payload !== "periodic");
              }
            }),
            listen("tokpulse://fs-activity", () => {
              if (!inFlight.current) runRefresh(false);
            }),
            listen("tokpulse://panel-shown", () => {
              if (!inFlight.current) refresh();
            }),
          ]);
          if (disposed) {
            offs.forEach((off) => off());
            return;
          }
          unlisten = () => offs.forEach((off) => off());
        })
        .catch((err) => console.error("TokPulse usage listeners failed", err));
    }

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      unlisten?.();
    };
  }, [refresh, runRefresh, follower]);

  return (
    <RefreshUsageContext.Provider value={refresh}>
      <UsageContext.Provider
        value={{
          usage,
          error,
          refreshing,
          previewing: source !== "live" && refreshing,
          live: source === "live" && !error,
          source,
          lastUpdated,
          updatedAt,
          quotaDaily,
          refresh,
        }}
      >
        {children}
      </UsageContext.Provider>
    </RefreshUsageContext.Provider>
  );
}

export function pushTrayTooltip(tooltip: string, shortcutLabel?: string) {
  void call("set_tray_tooltip", { text: withShortcutTooltip(tooltip, shortcutLabel) });
}

const RANGE_LABELS: Record<RangeKey, () => string> = {
  today: () => L("今日"),
  yesterday: () => L("昨日"),
  week: () => L("本周"),
  last_week: () => L("上周"),
  month: () => L("本月"),
  year: () => L("本年"),
  all: () => L("全部"),
};

export const rangeLabel = (key: RangeKey) => RANGE_LABELS[key]();
