import { quotaPercent } from "./quotaPercent";
// 托盘的额度来源（Mac 版 MenuBarQuotaSource）：偏好键、默认值、名称与读数和 Mac 版一致。
// Windows 通过托盘悬停提示展示数值；额度模式下由这些开关选择窗口。
import { currentTrayValue, orderTrayQuotaItems, readAntigravityQuotaWindow } from "./antigravityQuota";
import { L } from "./i18n";
import { reset as localTime } from "./fmt";
import { QUOTA_MAX_AGE_MS, quotaObservedAt } from "./usageSnapshot";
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
  reading: (usage: Usage) => Reading;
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
  { id: "antigravityWeek", label: () => L("Antigravity 周"), key: "menuBarQuotaAntigravityWeek", defaultEnabled: true, tint: Theme.gemini, reading: (u) => readAntigravityQuotaWindow(u, "gemini-weekly") },
  { id: "antigravity5h", label: () => "Antigravity 5h", key: "menuBarQuotaAntigravity5h", defaultEnabled: false, tint: Theme.gemini, reading: (u) => readAntigravityQuotaWindow(u, "gemini-5h") },
  { id: "antigravity3p5h", label: () => "Antigravity 3P 5h", key: "menuBarQuotaAntigravity3p5h", defaultEnabled: false, tint: Theme.gemini, reading: (u) => readAntigravityQuotaWindow(u, "3p-5h") },
  { id: "antigravity3pWeek", label: () => L("Antigravity 3P 周"), key: "menuBarQuotaAntigravity3pWeek", defaultEnabled: false, tint: Theme.gemini, reading: (u) => readAntigravityQuotaWindow(u, "3p-weekly") },
  { id: "kimi5h", label: () => "Kimi 5h", key: "menuBarQuotaKimi5h", defaultEnabled: false, tint: Theme.kimicode, reading: (u) => read(u.kimicode, "p5", "p5_stale", "r5") },
  { id: "kimiSubscription", label: () => L("Kimi 订阅"), key: "menuBarQuotaKimiSubscription", defaultEnabled: false, tint: Theme.kimicode, reading: (u) => read(u.kimicode, "pw", "pw_stale", "rw") },
  { id: "grok", label: () => "Grok", key: "menuBarQuotaGrok", defaultEnabled: false, tint: Theme.grok, reading: (u) => read(u.grok, "pct", "stale", "reset") },
];

export const trayQuotaEnabled = (source: TrayQuotaSource) => getPref(source.key, source.defaultEnabled);

export interface TrayQuotaMetric {
  source: TrayQuotaSource;
  /** 保留原始余量用于排序和水位。重置后等待读数时为空。 */
  value: number | null;
  stale: boolean;
}

function observedAt(usage: Usage, id: string) {
  if (id.startsWith("codex")) return quotaObservedAt(usage, "codex");
  if (id.startsWith("antigravity")) return quotaObservedAt(usage, "gemini");
  return null;
}

// Re-evaluate at the next reset or expiry even if a collector call is still pending.
export function nextTrayDeadline(usage: Usage, updatedAt: number, now: number): number | null {
  let next = updatedAt + QUOTA_MAX_AGE_MS;
  if (next <= now) return null;
  for (const source of TRAY_QUOTA_SOURCES) {
    if (!trayQuotaEnabled(source)) continue;
    const { value, reset, stale } = source.reading(usage);
    if (value == null || stale) continue;
    const at = observedAt(usage, source.id);
    if (at != null && at + QUOTA_MAX_AGE_MS > now) next = Math.min(next, at + QUOTA_MAX_AGE_MS);
    if (reset != null && reset * 1000 > now) next = Math.min(next, reset * 1000);
  }
  return next;
}

export function trayQuotaMetrics(usage: Usage, now = Date.now()): TrayQuotaMetric[] {
  const metrics: TrayQuotaMetric[] = [];
  for (const source of TRAY_QUOTA_SOURCES) {
    if (!trayQuotaEnabled(source)) continue;
    const reading = source.reading(usage);
    if (reading.value == null || !Number.isFinite(reading.value)) continue;
    const value = currentTrayValue(reading, observedAt(usage, source.id), now);
    metrics.push({ source, value, stale: value == null });
  }
  return metrics;
}

/** 托盘悬停提示：「TokPulse · Antigravity 周 38% · Codex 周 39%」，全关或都没有时只写 TokPulse。 */
export function trayQuotaTooltip(usage: Usage | null, detail?: QuotaDetailPayload | null): string {
  if (!usage) return "TokPulse · " + L("暂无可用额度读数");
  if (trayContent() === "tokens") return trayTokenTooltip(usage, detail);
  const parts = orderTrayQuotaItems(trayQuotaMetrics(usage)).map(({ source, value }) => {
    const at = observedAt(usage, source.id);
    const time = value != null && at != null ? ` (${localTime(at / 1000).slice(-5)})` : "";
    return `${source.label()} ${quotaPercent(value)}${time}`;
  });
  return parts.length ? `TokPulse · ${parts.join(" · ")}` : "TokPulse";
}

/** 取当前菜单栏/托盘关注的最低剩余百分比，用于环形水位或随额度变色。 */
export function primaryTrayRemainingPct(usage: Usage | null | undefined): number | null {
  if (!usage) return null;
  const values: number[] = [];
  for (const m of trayQuotaMetrics(usage)) {
    if (m.value != null) values.push(m.value);
  }
  if (values.length) return Math.min(...values);
  return null;
}

/** macOS 菜单栏文字：与 tooltip 共用设置，按密度（双项 / 单项 / 仅图标）紧凑显示，优先展示剩余比例最低的窗口。 */
export function trayMenuBarTitle(usage: Usage | null, detail?: QuotaDetailPayload | null): string {
  const density = trayDensity();
  if (density === "icon") return "";
  const limit = density === "single" ? 1 : 2;
  if (usage && trayContent() === "tokens") {
    return trayTokenMetrics(usage, detail)
      .map(({ value }) => value)
      .filter((value) => value !== "—")
      .slice(0, limit)
      .join(" · ");
  }
  const metrics = usage ? orderTrayQuotaItems(trayQuotaMetrics(usage)) : [];
  if (metrics.length) {
    return metrics
      .map(({ value }) => quotaPercent(value))
      .slice(0, limit)
      .join(" · ");
  }
  return TRAY_QUOTA_SOURCES.some(trayQuotaEnabled) ? "—" : "";
}
