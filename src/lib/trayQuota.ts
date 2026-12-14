import { quotaPercent } from "./quotaPercent";
// 托盘的额度来源（Mac 版 MenuBarQuotaSource）：偏好键、默认值、名称与读数和 Mac 版一致。
// Windows 通过托盘悬停提示展示数值；额度模式下由这些开关选择窗口。
import { clampRemainingPct, currentTrayValue, orderTrayQuotaItems, readAntigravityQuotaWindow } from "./antigravityQuota";
import { L } from "./i18n";
import { reset as localTime } from "./fmt";
import { popoverReading, QUOTA_MAX_AGE_MS, QUOTA_REFERENCE_MS, quotaObservedAt, quotaReadingMode } from "./usageSnapshot";
import type { UsageStore } from "./store";
import { getPref } from "./prefs";
import type { Usage } from "./types";
import { Theme, type RGB } from "../ui/theme";
import type { QuotaDetailPayload } from "./quotaDetail";
import { trayDensity } from "./trayIcon";
import { trayContent, trayTokenMetrics, trayTokenTooltip } from "./trayTokens";

interface Reading {
  value: number | null | undefined;
  stale: boolean;
  reset: number | null | undefined;
}

export interface TrayQuotaSource {
  id: string;
  label: () => string;
  /** `claude5h` 与 `codexWeek` 沿用 Mac 版已发布的键名。 */
  key: string;
  defaultEnabled: boolean;
  tint: RGB;
  reading: (usage: Usage, now: number) => Reading;
}

function read(stat: object | null | undefined, value: string, stale: string, reset: string): Reading {
  const fields = (stat ?? {}) as Record<string, unknown>;
  return {
    value: fields[value] as number | null | undefined,
    stale: fields[stale] === true,
    reset: fields[reset] as number | null | undefined,
  };
}

/** 顺序即优先级（MenuBarQuotaSource.allCases）。 */
export const TRAY_QUOTA_SOURCES: TrayQuotaSource[] = [
  { id: "claude5h", label: () => "Claude 5h", key: "menuBarQuotaClaude", defaultEnabled: true, tint: Theme.claude, reading: (u) => read(u.claude, "q5", "q5_stale", "q5_reset") },
  { id: "claudeWeek", label: () => L("Claude 周"), key: "menuBarQuotaClaudeWeek", defaultEnabled: false, tint: Theme.claude, reading: (u) => read(u.claude, "q7", "q7_stale", "q7_reset") },
  { id: "claudeFable", label: () => "Claude Fable", key: "menuBarQuotaClaudeFable", defaultEnabled: false, tint: Theme.orange, reading: (u) => read(u.claude, "qf", "qf_stale", "qf_reset") },
  { id: "codex5h", label: () => "Codex 5h", key: "menuBarQuotaCodex5h", defaultEnabled: false, tint: Theme.codex, reading: (u) => read(u.codex, "p5", "p5_stale", "r5") },
  { id: "codexWeek", label: () => L("Codex 周"), key: "menuBarQuotaCodex", defaultEnabled: true, tint: Theme.codex, reading: (u) => read(u.codex, "pw", "pw_stale", "rw") },
  { id: "antigravityWeek", label: () => L("Antigravity 周"), key: "menuBarQuotaAntigravityWeek", defaultEnabled: true, tint: Theme.gemini, reading: (u, now) => readAntigravityQuotaWindow(u, "gemini-weekly", now) },
  { id: "antigravity5h", label: () => "Antigravity 5h", key: "menuBarQuotaAntigravity5h", defaultEnabled: false, tint: Theme.gemini, reading: (u, now) => readAntigravityQuotaWindow(u, "gemini-5h", now) },
  { id: "antigravity3p5h", label: () => "Antigravity 3P 5h", key: "menuBarQuotaAntigravity3p5h", defaultEnabled: false, tint: Theme.gemini, reading: (u, now) => readAntigravityQuotaWindow(u, "3p-5h", now) },
  { id: "antigravity3pWeek", label: () => L("Antigravity 3P 周"), key: "menuBarQuotaAntigravity3pWeek", defaultEnabled: false, tint: Theme.gemini, reading: (u, now) => readAntigravityQuotaWindow(u, "3p-weekly", now) },
  { id: "kimi5h", label: () => "Kimi 5h", key: "menuBarQuotaKimi5h", defaultEnabled: false, tint: Theme.kimicode, reading: (u) => read(u.kimicode, "p5", "p5_stale", "r5") },
  { id: "kimiSubscription", label: () => L("Kimi 订阅"), key: "menuBarQuotaKimiSubscription", defaultEnabled: false, tint: Theme.kimicode, reading: (u) => read(u.kimicode, "pw", "pw_stale", "rw") },
  { id: "grok", label: () => "Grok", key: "menuBarQuotaGrok", defaultEnabled: false, tint: Theme.grok, reading: (u) => read(u.grok, "pct", "stale", "reset") },
];

export const trayQuotaEnabled = (source: TrayQuotaSource) => getPref(source.key, source.defaultEnabled);

interface TrayQuotaMetric {
  source: TrayQuotaSource;
  value: number | null;
  previous: boolean;
  at: number | null;
}

function observedAt(usage: Usage, id: string) {
  if (id.startsWith("codex")) return quotaObservedAt(usage, "codex");
  if (id.startsWith("antigravity")) return quotaObservedAt(usage, "gemini");
  return null;
}

function percentage(metric: TrayQuotaMetric) {
  return quotaPercent(metric.value) + (metric.previous ? "*" : "");
}

function tooltipPart(metric: TrayQuotaMetric) {
  const label = `${metric.source.label()} ${percentage(metric)}`;
  if (metric.value == null || metric.at == null) return label;
  const time = localTime(metric.at / 1000).slice(-5);
  return `${label} (${metric.previous ? L("上次读数 %@", time) : time})`;
}

type TraySnapshot = Pick<UsageStore, "usage" | "updatedAt" | "source" | "error">;

// Compute title, tooltip, ring and expiry from one snapshot and one clock.
export function trayPresentation(snapshot: TraySnapshot, detail?: QuotaDetailPayload | null, now = Date.now()) {
  const { usage, updatedAt, source, error } = snapshot;
  const mode = popoverReading(source, updatedAt, error, now);
  const previousSnapshot = mode === "previous" ? updatedAt : null;
  const metrics: TrayQuotaMetric[] = [];
  let next = Infinity;
  const schedule = (deadline: number) => {
    if (deadline > now) next = Math.min(next, deadline);
  };
  if (usage && updatedAt != null && mode !== "unavailable") {
    schedule(updatedAt + QUOTA_MAX_AGE_MS);
    schedule(updatedAt + QUOTA_REFERENCE_MS + 1);
    for (const source of TRAY_QUOTA_SOURCES) {
      if (!trayQuotaEnabled(source)) continue;
      const reading = source.reading(usage, now);
      if (reading.value == null || !Number.isFinite(reading.value)) continue;
      const observed = observedAt(usage, source.id);
      const status = quotaReadingMode(observed, reading.reset, now, previousSnapshot);
      const previous = status === "previous" && !reading.stale;
      const value = previous ? clampRemainingPct(reading.value)
        : status === "live" ? currentTrayValue(reading, observed, now) : null;
      metrics.push({ source, value, previous, at: observed ?? previousSnapshot });
      if (value == null) continue;
      if (observed != null) {
        schedule(observed + QUOTA_MAX_AGE_MS);
        schedule(observed + QUOTA_REFERENCE_MS + 1);
      }
      if (reading.reset != null) schedule(reading.reset * 1000);
    }
  }

  const ordered = orderTrayQuotaItems(metrics);
  const remainingPct = ordered.find(m => m.value != null && !m.previous)?.value ?? null;
  const density = trayDensity();
  const limit = density === "single" ? 1 : 2;
  let title = ordered.slice(0, limit).map(percentage).join(" · ");
  let tooltip = ordered.length ? `TokPulse · ${ordered.map(tooltipPart).join(" · ")}` : "TokPulse";
  if (!title && TRAY_QUOTA_SOURCES.some(trayQuotaEnabled)) {
    title = "—";
    tooltip += " · " + L("暂无可用额度读数");
  }
  if (usage && trayContent() === "tokens") {
    title = trayTokenMetrics(usage, detail).map(m => m.value).filter(v => v !== "—").slice(0, limit).join(" · ");
    tooltip = trayTokenTooltip(usage, detail);
  }
  return { title: density === "icon" ? "" : title, tooltip, remainingPct, deadline: Number.isFinite(next) ? next : null };
}
