// 托盘的额度来源（Mac 版 MenuBarQuotaSource）：偏好键、默认值、名称与读数和 Mac 版一致。
// Windows 通过托盘悬停提示展示数值；额度模式下由这些开关选择窗口。
import { readAntigravityQuotaWindow } from "./antigravityQuota";
import { L } from "./i18n";
import * as Fmt from "./fmt";
import { summarizeTelemetry } from "../hud/hudMetrics";
import { getPref } from "./prefs";
import type { Usage } from "./types";
import { hasResetSinceReading } from "../ui/kit";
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
  { id: "antigravity5h", label: () => "Antigravity 5h", key: "menuBarQuotaAntigravity5h", defaultEnabled: false, tint: Theme.gemini, reading: (u) => readAntigravityQuotaWindow(u, "gemini-5h") },
  { id: "antigravityWeek", label: () => L("Antigravity 周"), key: "menuBarQuotaAntigravityWeek", defaultEnabled: false, tint: Theme.gemini, reading: (u) => readAntigravityQuotaWindow(u, "gemini-weekly") },
  { id: "antigravity3p5h", label: () => "Antigravity 3P 5h", key: "menuBarQuotaAntigravity3p5h", defaultEnabled: false, tint: Theme.gemini, reading: (u) => readAntigravityQuotaWindow(u, "3p-5h") },
  { id: "antigravity3pWeek", label: () => L("Antigravity 3P 周"), key: "menuBarQuotaAntigravity3pWeek", defaultEnabled: false, tint: Theme.gemini, reading: (u) => readAntigravityQuotaWindow(u, "3p-weekly") },
  { id: "kimi5h", label: () => "Kimi 5h", key: "menuBarQuotaKimi5h", defaultEnabled: false, tint: Theme.kimicode, reading: (u) => read(u.kimicode, "p5", "p5_stale", "r5") },
  { id: "kimiSubscription", label: () => L("Kimi 订阅"), key: "menuBarQuotaKimiSubscription", defaultEnabled: false, tint: Theme.kimicode, reading: (u) => read(u.kimicode, "pw", "pw_stale", "rw") },
  { id: "grok", label: () => "Grok", key: "menuBarQuotaGrok", defaultEnabled: false, tint: Theme.grok, reading: (u) => read(u.grok, "pct", "stale", "reset") },
];

export const trayQuotaEnabled = (source: TrayQuotaSource) => getPref(source.key, source.defaultEnabled);

export interface TrayQuotaMetric {
  source: TrayQuotaSource;
  /** 剩余百分比的整数；窗口已重置、还没读到新数时是「—」。 */
  value: string;
  stale: boolean;
}

/** MenuBarQuotaSource.metrics：勾选中、且账号有这个窗口的项，已用换成剩余。 */
export function trayQuotaMetrics(usage: Usage): TrayQuotaMetric[] {
  const metrics: TrayQuotaMetric[] = [];
  for (const source of TRAY_QUOTA_SOURCES) {
    if (!trayQuotaEnabled(source)) continue;
    const reading = source.reading(usage);
    if (reading.value == null) continue;
    if (hasResetSinceReading(reading.stale, reading.reset)) {
      metrics.push({ source, value: "—", stale: true });
    } else {
      metrics.push({ source, value: (100 - reading.value).toFixed(0), stale: reading.stale });
    }
  }
  return metrics;
}

/** 托盘悬停提示：「Tokei · Claude 5h 42% · Codex 周 80%」，全关或都没有时只写 Tokei。 */
export function trayQuotaTooltip(usage: Usage, detail?: QuotaDetailPayload | null): string {
  if (trayContent() === "tokens") return trayTokenTooltip(usage, detail);
  const parts = trayQuotaMetrics(usage).map(({ source, value }) => `${source.label()} ${value === "—" ? value : `${value}%`}`);
  return parts.length ? `TokPulse · ${parts.join(" · ")}` : "TokPulse";
}

/** 取当前菜单栏/托盘关注的最低剩余百分比，用于环形水位或随额度变色。 */
export function primaryTrayRemainingPct(usage: Usage | null | undefined): number | null {
  if (!usage) return null;
  const values: number[] = [];
  for (const m of trayQuotaMetrics(usage)) {
    const n = Number(m.value);
    if (Number.isFinite(n)) values.push(n);
  }
  if (values.length) return Math.min(...values);
  return summarizeTelemetry(usage, 20, "today").lowestQuota?.remainingPct ?? null;
}

/** macOS 菜单栏文字：与 tooltip 共用设置，按密度（双项 / 单项 / 仅图标）紧凑显示。 */
export function trayMenuBarTitle(usage: Usage, detail?: QuotaDetailPayload | null): string {
  const density = trayDensity();
  if (density === "icon") return "";
  const limit = density === "single" ? 1 : 2;
  if (trayContent() === "tokens") {
    return trayTokenMetrics(usage, detail)
      .map(({ value }) => value)
      .filter((value) => value !== "—")
      .slice(0, limit)
      .join(" · ");
  }
  const metrics = trayQuotaMetrics(usage);
  if (metrics.length) {
    if (density === "single") {
      const numeric = metrics
        .map((m) => ({ value: m.value, num: Number(m.value) }))
        .filter((x) => Number.isFinite(x.num))
        .sort((a, b) => a.num - b.num);
      if (numeric.length) return `${numeric[0].value}%`;
    }
    return metrics
      .map(({ value }) => (value === "—" ? value : `${value}%`))
      .slice(0, limit)
      .join(" · ");
  }
  // 至少开启一项额度来源但暂无读数时，回退显示今日总 Token；全部关闭时仅保留图标。
  if (!TRAY_QUOTA_SOURCES.some((source) => trayQuotaEnabled(source))) return "";
  const totalToday = summarizeTelemetry(usage, 20, "today").totalTodayTokens;
  return totalToday > 0 ? Fmt.human(totalToday) : "";
}
