// 额度曲线的数据加工：对应 Mac 版 QuotaHistoryProjection.swift（已提交的版本）。
// 时间一律用 Unix 秒。
import { differentReset, quotaPaces, type QuotaPaces } from "../../lib/quotaForecast.ts";
import type { QuotaHistoryPoint, QuotaModelActivity } from "../../lib/quotaHistory";

export type QuotaHistoryTool = "Claude Code" | "Codex" | "Antigravity" | "Gemini App";

export const QUOTA_HISTORY_TOOLS: QuotaHistoryTool[] = ["Claude Code", "Codex", "Antigravity", "Gemini App"];

/**
 * 额度曲线工具 ↔ 设置页「工具与额度」里的卡片开关（即 src/cards/*.tsx 的 visibleKey）。
 * 卡片默认都开着（visibleDefault: true），关掉就应该从额度曲线里一并消失。
 */
export const QUOTA_TOOL_CARD_KEY: Record<QuotaHistoryTool, string> = {
  "Claude Code": "showClaude",
  Codex: "showCodex",
  Antigravity: "showGemini",
  "Gemini App": "showGeminiApp",
};

/** 额度账本里的工具 id（CycleSection 的 CYCLE_TOOL_ORDER）↔ 同一组卡片开关。 */
export const LEDGER_TOOL_CARD_KEY: Record<string, string> = {
  claude: "showClaude",
  codex: "showCodex",
  antigravity: "showGemini",
  gemini_app: "showGeminiApp",
  grok: "showGrok",
};

export const ANTIGRAVITY_WINDOWS = [
  { id: "antigravity-gemini-weekly", title: "Gemini 周" }, // l10n-ignore
  { id: "antigravity-3p-weekly", title: "Claude/GPT 周" }, // l10n-ignore
  { id: "antigravity-gemini-argon-weekly", title: "Gemini 4 Argon 周" }, // l10n-ignore
];

// 数据里的窗口标识（历史记录按它存），显示时再过 L()。
export const WINDOW_CLAUDE_5H = "5 小时"; // l10n-ignore
export const WINDOW_CLAUDE_WEEK = "周 · 全部"; // l10n-ignore
export const WINDOW_CLAUDE_FABLE = "周 · Fable"; // l10n-ignore
export const WINDOW_CODEX_WEEK = "周"; // l10n-ignore

export function windowNames(tool: QuotaHistoryTool): string[] {
  if (tool === "Gemini App") return [WINDOW_CLAUDE_5H, WINDOW_CODEX_WEEK];
  if (tool === "Antigravity") return ANTIGRAVITY_WINDOWS.map(window => window.title);
  return tool === "Claude Code" ? [WINDOW_CLAUDE_5H, WINDOW_CLAUDE_WEEK, WINDOW_CLAUDE_FABLE] : [WINDOW_CODEX_WEEK];
}

export interface QuotaChartDatum {
  id: string;
  timestamp: number;
  remaining: number;
  breakBefore?: boolean;
  window: string;
  activity: QuotaModelActivity[];
}

export interface QuotaDropEvent {
  id: string;
  timestamp: number;
  durationMinutes: number;
  window: string;
  drop: number;
  activity: QuotaModelActivity[];
}

export interface QuotaActivityEvent {
  timestamp: number;
  activity: QuotaModelActivity[];
}

export interface QuotaHoverRow {
  window: string;
  remaining: number;
}

export interface QuotaHoverSample {
  timestamp: number;
  rows: QuotaHoverRow[];
  activity: QuotaModelActivity[];
}

/** 某个本地自然日里，一个额度窗口被用掉了多少个百分点（issue #85）。 */
export interface QuotaDailyConsumption {
  id: string;
  /** 当天零点（本地时区）的 Unix 秒。 */
  dayStart: number;
  window: string;
  /** 同日存在多个周期时，保留各自的下降量供用户核对。 */
  parts?: number[];
  /** 长时间跨日缺采时，无法确定归属的下降量，不计入 consumed。 */
  unassigned?: number;
  consumed: number;
  /** 同周期回升或到期重置时，达到阈值的次数。 */
  refills: number;
  /** 这天的数说得准；采样空档跨过零点、期间又掉了额度时说不清掉在哪天，界面标「约」。 */
  isComplete: boolean;
}

export interface QuotaHistoryProjection {
  points: QuotaHistoryPoint[];
  windowNames: string[];
  lineData: QuotaChartDatum[];
  markerData: QuotaChartDatum[];
  latestValues: Map<string, number>;
  latestDatumIDs: Set<string>;
  dropEvents: QuotaDropEvent[];
  activityEvents: QuotaActivityEvent[];
  hoverSamples: QuotaHoverSample[];
}

const datumID = (timestamp: number, window: string) => `${timestamp}:${window}`;

function toolActivity(point: QuotaHistoryPoint, tool: QuotaHistoryTool): QuotaModelActivity[] {
  if (tool === "Antigravity" || tool === "Gemini App") return [];
  return tool === "Claude Code" ? point.claudeActivity : point.codexActivity;
}

function windowActivity(point: QuotaHistoryPoint, window: string, tool: QuotaHistoryTool): QuotaModelActivity[] {
  const all = toolActivity(point, tool);
  if (tool !== "Claude Code" || window !== WINDOW_CLAUDE_FABLE) return all;
  return all.filter((item) => item.model.toLowerCase().includes("fable"));
}

function windowValue(window: string, point: QuotaHistoryPoint, tool: QuotaHistoryTool): number | undefined {
  if (tool === "Gemini App") {
    const value = point.otherRemaining?.[historyKey(tool, window)];
    return typeof value === "number" && value >= 0 && value <= 100 ? value : undefined;
  }
  if (tool === "Antigravity") {
    const id = ANTIGRAVITY_WINDOWS.find(item => item.title === window)?.id;
    const value = id ? point.antigravityRemaining?.[id] : undefined;
    return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : undefined;
  }
  if (tool === "Claude Code") {
    if (window === WINDOW_CLAUDE_5H) return point.claudeFiveHourRemaining;
    if (window === WINDOW_CLAUDE_WEEK) return point.claudeWeekRemaining;
    if (window === WINDOW_CLAUDE_FABLE) return point.claudeFableWeekRemaining;
    return undefined;
  }
  return window === WINDOW_CODEX_WEEK ? point.codexWeekRemaining : undefined;
}

function historyKey(tool: QuotaHistoryTool, window: string) {
  if (tool === "Gemini App") return window === WINDOW_CLAUDE_5H ? "gemini_app:5h" : "gemini_app:week";
  if (tool === "Codex") return "codex:codex-week";
  if (tool === "Antigravity") return "gemini:" + ANTIGRAVITY_WINDOWS.find(item => item.title === window)?.id;
  if (window === WINDOW_CLAUDE_5H) return "claude:claude-5h";
  return window === WINDOW_CLAUDE_FABLE ? "claude:claude-fable" : "claude:claude-week";
}

interface Reading {
  timestamp: number;
  value: number;
}

interface Cycle {
  reset?: number;
  last?: Reading;
  lowWater?: Reading;
}

// Two sources can alternate between still-active reset times. Keep each baseline
// separate, including when an older cycle briefly reappears after a new one.
function trackCycles(tool: QuotaHistoryTool, window: string, refillThreshold = 10) {
  const key = historyKey(tool, window);
  const cycles: Cycle[] = [];
  let active: Cycle | undefined;
  return (point: QuotaHistoryPoint, value: number) => {
    const timestamp = point.timestamp;
    const reset = point.quotaResets?.[key];
    let cycle = active;
    if (reset != null && cycle?.reset != null && differentReset(reset, cycle.reset)) {
      cycle = cycles.find(entry => entry.reset != null && !differentReset(reset, entry.reset));
    } else if (reset == null && cycle?.reset != null && cycle.reset <= timestamp) {
      cycle = undefined;
    }
    if (!cycle) {
      cycle = { reset };
      cycles.push(cycle);
    }
    // Older files have no reset times. The first known reset continues that series.
    cycle.reset ??= reset;
    const prior = cycle.last;
    const changed = !!active && cycle !== active;
    const expired = changed && active?.reset != null && active.reset <= timestamp;
    const previous = active?.last;
    let netDrop = 0;
    let dropFrom: Reading | undefined;
    if (!prior) {
      cycle.lowWater = { timestamp, value };
    } else if (value - prior.value >= refillThreshold) {
      cycle.lowWater = { timestamp, value };
    } else if (cycle.lowWater && value < cycle.lowWater.value) {
      netDrop = cycle.lowWater.value - value;
      dropFrom = cycle.lowWater;
      cycle.lowWater = { timestamp, value };
    }
    cycle.last = { timestamp, value };
    active = cycle;
    return { cycle, prior, changed, expired, previous, netDrop, dropFrom };
  };
}

/**
 * 挑默认工具：记住的上次选择优先（重新打开还是那个工具），
 * 其次挑真的采到过额度读数的（免得一进来是空图），最后退回列表第一个。
 */
export function pickQuotaTool<T>(
  candidates: readonly T[],
  preferred: T | null | undefined,
  hasReadings: (tool: T) => boolean,
): T | null {
  if (candidates.length === 0) return null;
  if (preferred != null && candidates.includes(preferred)) return preferred;
  return candidates.find(hasReadings) ?? candidates[0];
}

/** 这批快照里有没有该工具的剩余额度读数——用来给默认选中的工具挑一个「有东西可看」的。 */
export function toolHasQuotaReadings(points: QuotaHistoryPoint[], tool: QuotaHistoryTool): boolean {
  const windows = windowNames(tool);
  return points.some(point => windows.some(window => windowValue(window, point, tool) !== undefined));
}

/** 弹层用的每日额度摘要：panel 算好随快照发布，popover 零计算直接渲染。 */
export interface QuotaDailySparkPoint {
  /** 整小时 Unix 秒。 */
  t: number;
  /** 剩余额度 %。 */
  v: number;
  breakBefore?: boolean;
}

export interface QuotaDailyWindowSummary {
  window: string;
  /** 新 → 旧，最多 7 天。 */
  days: QuotaDailyConsumption[];
  /** 每小时末值的剩余走势，升序，最多 168 点。 */
  spark: QuotaDailySparkPoint[];
}

export interface QuotaDailyToolSummary {
  tool: QuotaHistoryTool;
  windows: QuotaDailyWindowSummary[];
}

export interface QuotaDailySummary {
  generatedAt: number;
  paces?: QuotaPaces;
  tools: QuotaDailyToolSummary[];
}

/**
 * 把 7 天分钟级快照压成弹层摘要：每工具每窗口的每日消耗 % + 小时级剩余走势。
 * 只收录真的有读数的窗口；全空时 tools 为空，弹层整块隐藏。
 */
export function buildQuotaDailySummary(points: QuotaHistoryPoint[], now = Date.now() / 1000): QuotaDailySummary {
  const sorted = [...points].sort((a, b) => a.timestamp - b.timestamp);
  const tools: QuotaDailyToolSummary[] = [];
  for (const tool of QUOTA_HISTORY_TOOLS) {
    const daily = dailyConsumption(sorted, tool);
    const windows: QuotaDailyWindowSummary[] = [];
    for (const window of windowNames(tool)) {
      const days = daily.filter(row => row.window === window).slice(0, 7);
      // 同一小时只留最后一个读数：7 天 ≤168 点，够画 sparkline，快照体积可控
      const byHour = new Map<number, { value: number; cycle: Cycle }>();
      const track = trackCycles(tool, window);
      for (const point of sorted) {
        const value = windowValue(window, point, tool);
        if (value === undefined) continue;
        const { cycle } = track(point, value);
        byHour.set(Math.floor(point.timestamp / 3600), { value, cycle });
      }
      if (days.length === 0 && byHour.size === 0) continue;
      let last: Cycle | undefined;
      const spark = Array.from(byHour, ([hour, { value, cycle }]) => {
        const changed = last && last !== cycle;
        last = cycle;
        return { t: hour * 3600, v: value, ...(changed && { breakBefore: true }) };
      });
      windows.push({ window, days, spark });
    }
    if (windows.length > 0) tools.push({ tool, windows });
  }
  return { generatedAt: Math.floor(now), tools, paces: quotaPaces(sorted, now) };
}

/** 平台期压缩：保留每次数值变化的前后两点和首尾两点，阶梯线画出来完全一样，点数少很多。 */
function compactFlatSegments(series: QuotaChartDatum[]): QuotaChartDatum[] {
  if (series.length <= 2) return series;
  const compacted: QuotaChartDatum[] = [series[0]];
  for (let i = 1; i < series.length - 1; i++) {
    const current = series[i];
    if (current.breakBefore || series[i + 1].breakBefore || current.remaining !== series[i - 1].remaining || current.remaining !== series[i + 1].remaining) {
      compacted.push(current);
    }
  }
  compacted.push(series[series.length - 1]);
  return compacted;
}

function activitySignature(activity: QuotaModelActivity[]): string | null {
  if (!activity.length) return null;
  const models = activity
    .map((item) => item.model.trim().toLowerCase())
    .filter((model) => model.length > 0)
    .sort();
  return models.length ? models.join("\u001f") : null;
}

/** 一次算好图表要的全部数据，复杂度与点数成线性。 */
export function projectQuotaHistory(points: QuotaHistoryPoint[], tool: QuotaHistoryTool, selectedWindow?: string): QuotaHistoryProjection {
  const windows = windowNames(tool).filter(window => selectedWindow === undefined || window === selectedWindow);
  if (tool === "Antigravity" || tool === "Gemini App") points = points.filter(point => windows.some(window => windowValue(window, point, tool) !== undefined));
  const seriesByWindow = new Map<string, QuotaChartDatum[]>(windows.map((window) => [window, []]));
  const latestValues = new Map<string, number>();
  const latestByWindow = new Map<string, QuotaChartDatum>();
  const drops: QuotaDropEvent[] = [];
  const trackers = new Map(windows.map(window => [window, trackCycles(tool, window)]));
  const activityEvents: QuotaActivityEvent[] = [];
  const hoverSamples: QuotaHoverSample[] = [];

  for (const point of points) {
    const pointActivity = toolActivity(point, tool);
    if (pointActivity.length) activityEvents.push({ timestamp: point.timestamp, activity: pointActivity });

    const hoverRows: QuotaHoverRow[] = [];
    for (const window of windows) {
      const remaining = windowValue(window, point, tool);
      if (remaining === undefined) continue;
      const activity = windowActivity(point, window, tool);
      const { changed, netDrop, dropFrom } = trackers.get(window)!(point, remaining);
      const datum: QuotaChartDatum = { id: datumID(point.timestamp, window), timestamp: point.timestamp, remaining, window, activity };
      if (changed) datum.breakBefore = true;
      seriesByWindow.get(window)?.push(datum);
      latestValues.set(window, remaining);
      latestByWindow.set(window, datum);
      hoverRows.push({ window, remaining });

      if (dropFrom && netDrop >= 0.05) {
        drops.push({
          id: datum.id,
          timestamp: point.timestamp,
          durationMinutes: Math.max(1, Math.trunc((point.timestamp - dropFrom.timestamp) / 60)),
          window,
          drop: netDrop,
          activity,
        });
      }
    }
    if (hoverRows.length) hoverSamples.push({ timestamp: point.timestamp, rows: hoverRows, activity: pointActivity });
  }

  const latestDatumIDs = new Set([...latestByWindow.values()].map((datum) => datum.id));
  const markerByID = new Map([...latestByWindow.values()].map((datum) => [datum.id, datum]));
  const lineData: QuotaChartDatum[] = [];
  for (const window of windows) {
    const series = seriesByWindow.get(window) ?? [];
    lineData.push(...compactFlatSegments(series));
    let previousSignature: string | null = null;
    for (const datum of series) {
      const signature = activitySignature(datum.activity);
      if (signature !== null && signature !== previousSignature) markerByID.set(datum.id, datum);
      previousSignature = signature;
    }
  }

  const windowIndex = (window: string) => {
    const index = windows.indexOf(window);
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  const markerData = [...markerByID.values()].sort((a, b) =>
    a.timestamp === b.timestamp ? windowIndex(a.window) - windowIndex(b.window) : a.timestamp - b.timestamp,
  );

  return {
    points,
    windowNames: windows,
    lineData,
    markerData,
    latestValues,
    latestDatumIDs,
    dropEvents: drops.sort((a, b) => b.timestamp - a.timestamp),
    activityEvents: activityEvents.reverse(),
    hoverSamples,
  };
}

/** 二分找离 time 最近的采样（一样近时取前一个）。 */
export function nearestHoverSample(samples: QuotaHoverSample[], time: number): QuotaHoverSample | null {
  if (!samples.length) return null;
  let lower = 0;
  let upper = samples.length;
  while (lower < upper) {
    const middle = Math.floor((lower + upper) / 2);
    if (samples[middle].timestamp < time) lower = middle + 1;
    else upper = middle;
  }
  if (lower === 0) return samples[0];
  if (lower === samples.length) return samples[samples.length - 1];
  const before = samples[lower - 1];
  const after = samples[lower];
  return Math.abs(before.timestamp - time) <= Math.abs(after.timestamp - time) ? before : after;
}

/** 本地时区某个时刻所在那天的零点（Unix 秒）。 */
export function localDayStart(timestamp: number): number {
  const d = new Date(timestamp * 1000);
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000);
}

function nextDayStart(dayStart: number): number {
  const d = new Date(dayStart * 1000);
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() / 1000);
}

/**
 * 按本地自然日汇总每个窗口剩余额度的下降量，新 → 旧（issue #85）。
 *
 * 只累计同一周期内的下降。滚动窗口回升不抵扣用量。跨日两端都远离午夜
 * 或跨过整天时，不把无法归属的消耗塞进恢复采样的那天。
 */
export function dailyConsumption(
  points: QuotaHistoryPoint[],
  tool: QuotaHistoryTool,
  refillThreshold = 10,
  edgeTolerance = 2 * 3600,
): QuotaDailyConsumption[] {
  interface Day {
    parts: Map<Cycle, number>;
    unassigned: number;
    refills: number;
    first: number;
    uncertain: boolean;
  }
  const windows = windowNames(tool);
  const days = new Map<string, Map<number, Day>>();
  const trackers = new Map(windows.map(window => [window, trackCycles(tool, window, refillThreshold)]));
  const sorted = [...points].sort((a, b) => a.timestamp - b.timestamp);
  for (const point of sorted) {
    const today = localDayStart(point.timestamp);
    for (const window of windows) {
      const remaining = windowValue(window, point, tool);
      if (remaining === undefined) continue;
      let byDay = days.get(window);
      if (!byDay) {
        byDay = new Map();
        days.set(window, byDay);
      }
      let day = byDay.get(today);
      if (!day) {
        day = { parts: new Map(), unassigned: 0, refills: 0, first: point.timestamp, uncertain: false };
        byDay.set(today, day);
      }
      const { cycle, prior, changed, expired, previous, netDrop, dropFrom } = trackers.get(window)!(point, remaining);
      const consumed = day.parts.get(cycle) ?? 0;
      day.parts.set(cycle, consumed);
      if (changed && !expired) day.uncertain = true;
      if (expired && previous && remaining - previous.value >= refillThreshold) day.refills++;
      if (prior && !expired && remaining - prior.value >= refillThreshold) day.refills++;
      if (!dropFrom || netDrop <= 0) continue;
      const priorDay = localDayStart(dropFrom.timestamp);
      if (priorDay !== today) {
        const boundary = nextDayStart(priorDay);
        const lateStart = point.timestamp - today > edgeTolerance;
        const earlyEnd = boundary - dropFrom.timestamp > edgeTolerance;
        if (lateStart || earlyEnd) day.uncertain = true;
        const earlier = byDay.get(priorDay);
        if (earlier && earlyEnd) earlier.uncertain = true;
        if ((lateStart && earlyEnd) || boundary < today) {
          day.unassigned += netDrop;
          continue;
        }
      }
      day.parts.set(cycle, consumed + netDrop);
    }
  }

  const result: QuotaDailyConsumption[] = [];
  for (const [window, byDay] of days) {
    const oldest = Math.min(...byDay.keys());
    for (const [start, day] of byDay) {
      const activeParts = Array.from(day.parts.values()).filter((n) => n > 0);
      const missingHistory = start === oldest && day.first - start > edgeTolerance;
      result.push({
        id: `${start}:${window}`,
        dayStart: start,
        window,
        consumed: activeParts.reduce((sum, n) => sum + n, 0),
        ...(activeParts.length > 1 && { parts: activeParts }),
        ...(day.unassigned > 0 && { unassigned: day.unassigned }),
        refills: day.refills,
        isComplete: !day.uncertain && !missingHistory,
      });
    }
  }
  return result.sort((a, b) =>
    a.dayStart === b.dayStart ? Math.max(0, windows.indexOf(a.window)) - Math.max(0, windows.indexOf(b.window)) : b.dayStart - a.dayStart,
  );
}
