// 数据面板的数据仓库（Mac 版 DashboardRepository）：按时间段缓存 `--dashboard` 的结果，
// 30 秒内不重复跑；同一时间段同时只跑一个，多个请求复用同一次采集。
// 放在模块里而不是组件里，关掉再打开数据面板时直接用缓存。
import { useUsageStore } from "../../lib/store";
import { useEffect, useSyncExternalStore } from "react";
import { collectJSON } from "../../lib/collector";
import { normalizePayload, type DashboardPayload, type WrappedPeriod } from "./types";

const FRESHNESS = 30_000;

const payloads = new Map<WrappedPeriod, DashboardPayload>();
const loadedAt = new Map<WrappedPeriod, number>();
const inFlight = new Set<WrappedPeriod>();
const failed = new Set<WrappedPeriod>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version++;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function cachedDashboard(period: WrappedPeriod): DashboardPayload | null {
  return payloads.get(period) ?? null;
}

export function dashboardFailed(period: WrappedPeriod): boolean {
  return failed.has(period);
}

export function loadDashboard(period: WrappedPeriod, force = false) {
  if (!force) {
    const loaded = loadedAt.get(period);
    if (loaded != null && Date.now() - loaded < FRESHNESS) return;
  }
  if (inFlight.has(period)) return;
  if (failed.delete(period)) emit();
  inFlight.add(period);
  collectJSON<Partial<DashboardPayload>>(["--dashboard", "--period", period])
    .then((raw) => {
      loadedAt.set(period, Date.now());
      payloads.set(period, normalizePayload(raw));
    })
    .catch(() => {
      failed.add(period);
    })
    .finally(() => {
      inFlight.delete(period);
      emit();
    });
}

/** 任一时间段的缓存更新都会让订阅的组件重渲染。 */
export function useDashboardVersion(): number {
  return useSyncExternalStore(subscribe, () => version);
}

export function useDashboard(period: WrappedPeriod) {
  const { usage } = useUsageStore();
  useDashboardVersion();
  useEffect(() => { loadDashboard(period); }, [period, usage]);
  return { base: cachedDashboard(period), failed: dashboardFailed(period), retry: () => loadDashboard(period, true) };
}

const yearCache = new Map<number, DashboardPayload>();
const yearLoadedAt = new Map<number, number>();
const yearInFlight = new Map<number, Promise<DashboardPayload>>();

export function loadYearDashboard(year: number, force = false): Promise<DashboardPayload> {
  const cached = yearCache.get(year);
  const loaded = yearLoadedAt.get(year) ?? 0;
  if (!force && cached && Date.now() - loaded < FRESHNESS) return Promise.resolve(cached);
  const existing = yearInFlight.get(year);
  if (existing) return existing;
  const req = collectJSON<Partial<DashboardPayload>>(["--dashboard", "--period", String(year), "--separate-cursor"])
    .then((raw) => {
      const normalized = normalizePayload(raw);
      yearCache.set(year, normalized);
      yearLoadedAt.set(year, Date.now());
      return normalized;
    })
    .finally(() => {
      yearInFlight.delete(year);
    });
  yearInFlight.set(year, req);
  return req;
}
