// Pure telemetry & HUD extraction helpers (zero DOM/React dependencies).
import type { PerfModelStat, PerfStat, RangeKey, TokenUsageRange, Usage } from "../lib/types.ts";

export type HealthLevel = "healthy" | "warn" | "critical" | "neutral";

export interface HudModelSpeed {
  name: string;
  tps: number;
  n: number;
}

export interface HudQuotaWindow {
  id: string;
  label: string;
  remainingPct: number;
  reset: number | null;
  stale: boolean;
  health: HealthLevel;
  tps: number | null;
  modelTps: HudModelSpeed[];
}

export interface HudToolEntry {
  id: string;
  name: string;
  remainingPct: number | null;
  reset: number | null;
  stale: boolean;
  quotaLabel: string | null;
  windows: HudQuotaWindow[];
  todayTokens: number;
  todayCost: number;
  tps: number | null;
  modelTps: HudModelSpeed[];
  health: HealthLevel;
}

export interface TelemetrySummary {
  totalTodayTokens: number;
  totalTodayCost: number;
  activeTps: number | null;
  activeTpsTool: string | null;
  lowestQuota: HudToolEntry | null;
  alertTools: HudToolEntry[];
  tools: HudToolEntry[];
}

export function classifyHealth(remainingPct: number | null, stale: boolean, alertThreshold = 20): HealthLevel {
  if (remainingPct == null || stale) return "neutral";
  if (remainingPct <= alertThreshold) return "critical";
  if (remainingPct <= Math.max(alertThreshold * 2, 40)) return "warn";
  return "healthy";
}

function sumTokens(r: TokenUsageRange | undefined): number {
  if (!r) return 0;
  if (r.tokens && r.tokens > 0) return r.tokens;
  return (r.in ?? 0) + (r.out ?? 0) + (r.cr ?? 0) + (r.cw ?? 0) + (r.reason ?? 0);
}

function validTps(perf: { tps?: number; n?: number } | null | undefined): number | null {
  if (!perf || !(perf.n && perf.n > 0) || typeof perf.tps !== "number" || !Number.isFinite(perf.tps) || perf.tps <= 0) {
    return null;
  }
  return perf.tps;
}

function validPerfEntries(perf: PerfStat | null | undefined): [string, PerfModelStat][] {
  if (!perf?.models) return [];
  return Object.entries(perf.models).filter(
    ([, s]) => Boolean(s) && s.n > 0 && typeof s.tps === "number" && Number.isFinite(s.tps) && s.tps > 0,
  );
}

function extractModelSpeeds(perf: PerfStat | null | undefined): HudModelSpeed[] {
  return validPerfEntries(perf)
    .map(([name, s]) => ({ name, tps: s.tps, n: s.n }))
    .sort((a, b) => b.n - a.n || b.tps - a.tps);
}

function weightedPerfTps(entries: [string, PerfModelStat][]): number | null {
  if (!entries.length) return null;
  let outSum = 0;
  let genSum = 0;
  let nWeightedSum = 0;
  let nSum = 0;
  for (const [, s] of entries) {
    if (typeof s.o === "number" && s.o > 0 && typeof s.g === "number" && s.g > 0) {
      outSum += s.o;
      genSum += s.g;
    }
    nWeightedSum += s.tps * s.n;
    nSum += s.n;
  }
  if (outSum > 0 && genSum > 0) return outSum / genSum;
  return nSum > 0 ? nWeightedSum / nSum : null;
}

function antigravityWindowPerf(
  perf: PerfStat | null | undefined,
  windowId: string,
  windowLabel: string,
  hasArgonWindow: boolean,
): { tps: number | null; modelTps: HudModelSpeed[] } {
  const key = `${windowId} ${windowLabel}`.toLowerCase();
  const isArgon = key.includes("argon");
  const is3p = key.includes("3p") || key.includes("claude") || key.includes("gpt");
  const isGemini = !is3p && key.includes("gemini");

  const entries = validPerfEntries(perf);
  if (!entries.length) {
    return {
      tps: is3p || isArgon ? null : validTps(perf),
      modelTps: [],
    };
  }

  const matched = entries.filter(([name]) => {
    const lower = name.toLowerCase();
    if (isArgon) return lower.includes("argon");
    if (is3p) return !lower.includes("gemini");
    if (isGemini) return lower.includes("gemini") && (!hasArgonWindow || !lower.includes("argon"));
    return true;
  });

  return {
    tps: weightedPerfTps(matched),
    modelTps: matched.map(([name, s]) => ({ name, tps: s.tps, n: s.n })).sort((a, b) => b.n - a.n || b.tps - a.tps),
  };
}

interface RawQuotaCandidate {
  id: string;
  label: string;
  used: number;
  reset: number | null;
  stale: boolean;
}

interface QuotaSummary {
  remainingPct: number | null;
  reset: number | null;
  stale: boolean;
  quotaLabel: string | null;
  health: HealthLevel;
  windows: HudQuotaWindow[];
}

function buildQuotaSummary(
  candidates: RawQuotaCandidate[],
  alertThreshold: number,
  nowMs: number,
  resolveWindowPerf?: (c: RawQuotaCandidate) => { tps: number | null; modelTps: HudModelSpeed[] },
): QuotaSummary {
  const active = candidates.filter((c) => Number.isFinite(c.used) && (c.reset == null || c.reset * 1000 > nowMs));
  const windows: HudQuotaWindow[] = active.map((c) => {
    const remainingPct = Math.max(0, Math.min(100, 100 - c.used));
    const wp = resolveWindowPerf ? resolveWindowPerf(c) : { tps: null, modelTps: [] };
    return {
      id: c.id,
      label: c.label,
      remainingPct,
      reset: c.reset,
      stale: c.stale,
      health: classifyHealth(remainingPct, c.stale, alertThreshold),
      tps: wp.tps,
      modelTps: wp.modelTps,
    };
  });

  if (windows.length === 0) {
    return {
      remainingPct: null,
      reset: null,
      stale: candidates.length > 0,
      quotaLabel: null,
      health: "neutral",
      windows: [],
    };
  }

  const fresh = windows.filter((w) => !w.stale);
  const pool = fresh.length > 0 ? fresh : windows;
  // Always pair remainingPct, reset, stale, and quotaLabel from the SAME winning window.
  const lowest = pool.reduce((best, cur) => {
    if (cur.remainingPct !== best.remainingPct) {
      return cur.remainingPct < best.remainingPct ? cur : best;
    }
    if (cur.reset != null && (best.reset == null || cur.reset < best.reset)) {
      return cur;
    }
    return best;
  });

  return {
    remainingPct: lowest.remainingPct,
    reset: lowest.reset,
    stale: lowest.stale,
    quotaLabel: lowest.label,
    health: lowest.health,
    windows,
  };
}

interface ProviderQuotaLike {
  available?: boolean;
  stale?: boolean;
  windows?: Array<{
    id?: string;
    title?: string;
    used_pct?: number;
    usage_known?: boolean;
    reset?: number | null;
  }>;
}

function providerQuotaCandidates(quota: ProviderQuotaLike | null | undefined, nowMs: number): RawQuotaCandidate[] {
  if (!quota?.available) return [];
  const stale = quota.stale === true;
  const out: RawQuotaCandidate[] = [];
  for (const [idx, w] of (quota.windows ?? []).entries()) {
    if (typeof w.used_pct !== "number" || !Number.isFinite(w.used_pct) || w.usage_known === false) {
      continue;
    }
    const label = (w.title || w.id || "").trim();
    if (!label) continue;
    const reset = typeof w.reset === "number" ? w.reset : null;
    const expired = reset != null && reset * 1000 <= nowMs;
    out.push({
      id: w.id || `${idx}`,
      label,
      used: w.used_pct,
      reset,
      stale: stale || expired,
    });
  }
  return out;
}

interface ExtractorSpec {
  id: string;
  name: string;
  extract: (usage: Usage, range: RangeKey, nowMs: number, threshold: number) => HudToolEntry | null;
}

const TOKEN_TOOLS: { id: string; key: string; name: string }[] = [
  { id: "qodercli", key: "qodercli", name: "Qoder CLI" },
  { id: "qodercli_cn", key: "qodercli_cn", name: "Qoder CN" },
  { id: "hermes", key: "hermes", name: "Hermes" },
  { id: "zcode", key: "zcode", name: "ZCode" },
  { id: "mimocode", key: "mimocode", name: "MiMoCode" },
  { id: "openclaw", key: "openclaw", name: "OpenClaw" },
  { id: "pi", key: "pi", name: "Pi Agent" },
  { id: "prime_agent", key: "prime_agent", name: "Prime Agent" },
  { id: "workbuddy", key: "workbuddy", name: "WorkBuddy" },
  { id: "workbuddy-ai", key: "workbuddy_ai", name: "WorkBuddy Intl." },
  { id: "codebuddy", key: "codebuddy", name: "CodeBuddy" },
  { id: "deepseek_harness", key: "deepseek_harness", name: "DeepSeek" },
  { id: "opencode", key: "opencode", name: "OpenCode" },
  { id: "qwencode", key: "qwencode", name: "Qwen Code" },
  { id: "musecode", key: "musecode", name: "Muse Code" },
  { id: "cmdcode", key: "cmdcode", name: "Command Code" },
  { id: "copilot", key: "copilot", name: "Copilot" },
];

const QUOTA_EXTRACTORS: ExtractorSpec[] = [
  {
    id: "claude",
    name: "Claude Code",
    extract: (usage, range, nowMs, threshold) => {
      const c = usage.claude;
      if (!c) return null;
      const r = c.ranges?.[range === "all" ? "year" : range];
      const todayTokens = r ? (r.in ?? 0) + (r.out ?? 0) + (r.cr ?? 0) + (r.cw ?? 0) : 0;
      const todayCost = r?.cost ?? 0;
      const tps = validTps(r?.perf);
      const modelTps = extractModelSpeeds(r?.perf);

      const candidates: RawQuotaCandidate[] = [];
      if (c.q5 != null) candidates.push({ id: "claude-5h", label: "5h", used: c.q5, reset: c.q5_reset ?? null, stale: c.q5_stale === true });
      if (c.q7 != null) candidates.push({ id: "claude-week", label: "week", used: c.q7, reset: c.q7_reset ?? null, stale: c.q7_stale === true });
      if (c.qf != null) candidates.push({ id: "claude-fable", label: "fable", used: c.qf, reset: c.qf_reset ?? null, stale: c.qf_stale === true });

      const q = buildQuotaSummary(candidates, threshold, nowMs, () => ({ tps, modelTps }));
      if (todayTokens === 0 && q.remainingPct == null) return null;
      return {
        id: "claude",
        name: "Claude Code",
        ...q,
        todayTokens,
        todayCost,
        tps,
        modelTps,
      };
    },
  },
  {
    id: "codex",
    name: "Codex",
    extract: (usage, range, nowMs, threshold) => {
      const x = usage.codex;
      if (!x) return null;
      const rk = range === "all" ? "year" : range;
      const r = x.ranges?.[rk];
      const res = x.reserve_ranges?.[rk];
      const todayTokens =
        (r ? (r.in ?? 0) + (r.cached ?? 0) + (r.out ?? 0) : 0) +
        (res ? (res.in ?? 0) + (res.cached ?? 0) + (res.out ?? 0) : 0);
      const todayCost = (r?.cost ?? 0) + (res?.cost ?? 0);
      const tps = validTps(r?.perf);
      const modelTps = extractModelSpeeds(r?.perf);

      const candidates: RawQuotaCandidate[] = [];
      if (x.p5 != null) candidates.push({ id: "codex-5h", label: "5h", used: x.p5, reset: x.r5 ?? null, stale: x.p5_stale === true });
      if (x.pw != null) candidates.push({ id: "codex-week", label: "week", used: x.pw, reset: x.rw ?? null, stale: x.pw_stale === true });

      const q = buildQuotaSummary(candidates, threshold, nowMs, () => ({ tps, modelTps }));
      if (todayTokens === 0 && q.remainingPct == null) return null;
      return {
        id: "codex",
        name: "Codex",
        ...q,
        todayTokens,
        todayCost,
        tps,
        modelTps,
      };
    },
  },
  {
    id: "gemini",
    name: "Gemini",
    extract: (usage, range, nowMs, threshold) => {
      const g = usage.gemini as { ranges?: Record<string, any> } | undefined;
      const rk = range === "all" ? "year" : range;
      const r = g?.ranges?.[rk];
      const todayTokens = r ? (r.in ?? 0) + (r.out ?? 0) + (r.cached ?? 0) + (r.thoughts ?? 0) : 0;
      const todayCost = Number(r?.cost ?? 0);
      const tps = validTps(r?.perf);
      const modelTps = extractModelSpeeds(r?.perf);

      const ag = usage.antigravity as ProviderQuotaLike | undefined;
      const agCandidates = providerQuotaCandidates(ag, nowMs);
      const hasArgonWindow = agCandidates.some((c) => `${c.id} ${c.label}`.toLowerCase().includes("argon"));
      const q = buildQuotaSummary(agCandidates, threshold, nowMs, (c) =>
        antigravityWindowPerf(r?.perf, c.id, c.label, hasArgonWindow),
      );
      if (todayTokens === 0 && q.remainingPct == null && !(r?.sessions > 0)) return null;
      return {
        id: "gemini",
        name: q.windows.length > 0 ? "Gemini / Antigravity" : "Gemini",
        ...q,
        todayTokens,
        todayCost,
        tps,
        modelTps,
      };
    },
  },
  {
    id: "grok",
    name: "Grok",
    extract: (usage, range, nowMs, threshold) => {
      const g = usage.grok as Record<string, any> | undefined;
      if (!g) return null;
      const rk = range === "all" ? "year" : range;
      const r = g.ranges?.[rk] as Record<string, any> | undefined;
      const todayTokens = r?.usage_available ? Number(r.tokens ?? 0) : 0;
      const todayCost = Number(r?.cost ?? 0);
      const tps = validTps(r?.perf);
      const modelTps = extractModelSpeeds(r?.perf);
      const pct = typeof g.pct === "number" ? g.pct : null;
      const reset = typeof g.reset === "number" ? g.reset : null;
      const stale = g.stale === true;
      const candidates: RawQuotaCandidate[] = pct != null ? [{ id: "grok-week", label: "week", used: pct, reset, stale }] : [];
      const q = buildQuotaSummary(candidates, threshold, nowMs, () => ({ tps, modelTps }));
      if (todayTokens === 0 && q.remainingPct == null && !(r?.sessions > 0)) return null;
      return {
        id: "grok",
        name: "Grok",
        ...q,
        todayTokens,
        todayCost,
        tps,
        modelTps,
      };
    },
  },
  {
    id: "kimicode",
    name: "Kimi Code",
    extract: (usage, range, nowMs, threshold) => {
      const k = usage.kimicode as Record<string, any> | undefined;
      if (!k) return null;
      const rk = range === "all" ? "year" : range;
      const r = k.ranges?.[rk] as TokenUsageRange | undefined;
      const todayTokens = sumTokens(r);
      const todayCost = r?.cost ?? 0;
      const tps = validTps(r?.perf);
      const modelTps = extractModelSpeeds(r?.perf);
      const candidates: RawQuotaCandidate[] = [];
      if (typeof k.p5 === "number") {
        candidates.push({ id: "kimi-5h", label: "5h", used: k.p5, reset: typeof k.r5 === "number" ? k.r5 : null, stale: k.p5_stale === true });
      }
      if (typeof k.pw === "number") {
        candidates.push({ id: "kimi-sub", label: "subscription", used: k.pw, reset: typeof k.rw === "number" ? k.rw : null, stale: k.pw_stale === true });
      }
      const q = buildQuotaSummary(candidates, threshold, nowMs, () => ({ tps, modelTps }));
      if (todayTokens === 0 && q.remainingPct == null) return null;
      return {
        id: "kimicode",
        name: "Kimi Code",
        ...q,
        todayTokens,
        todayCost,
        tps,
        modelTps,
      };
    },
  },
];

const PROVIDER_QUOTA_ONLY: { id: string; key: string; name: string }[] = [
  { id: "cursor", key: "cursor", name: "Cursor" },
  { id: "zed", key: "zed", name: "Zed" },
  { id: "sub2api", key: "sub2api", name: "Sub2API" },
  { id: "zai", key: "zai", name: "z.ai / GLM" },
];

const TOKEN_AND_QUOTA_TOOLS: { id: string; key: string; name: string }[] = [
  { id: "devin", key: "devin", name: "Devin" },
  { id: "minimax", key: "minimax", name: "MiniMax Code" },
];

export function extractHudTools(
  usage: Usage | null | undefined,
  alertThreshold = 20,
  range: RangeKey = "today",
  nowMs = Date.now(),
): HudToolEntry[] {
  if (!usage) return [];
  const list: HudToolEntry[] = [];
  const rk = range === "all" ? "year" : range;

  for (const spec of QUOTA_EXTRACTORS) {
    const item = spec.extract(usage, range, nowMs, alertThreshold);
    if (item) list.push(item);
  }

  for (const t of TOKEN_AND_QUOTA_TOOLS) {
    const stat = usage[t.key] as { ranges?: Record<string, any>; quota?: ProviderQuotaLike } | undefined;
    if (!stat) continue;
    const r = stat.ranges?.[rk] as TokenUsageRange | undefined;
    const tok = sumTokens(r);
    const cost = Number(r?.cost ?? 0);
    const tps = validTps(r?.perf);
    const modelTps = extractModelSpeeds(r?.perf);
    const q = buildQuotaSummary(providerQuotaCandidates(stat.quota, nowMs), thresholdOrDefault(alertThreshold), nowMs, () => ({ tps, modelTps }));
    if (tok === 0 && q.remainingPct == null && !((r?.sessions ?? 0) > 0)) continue;
    list.push({
      id: t.id,
      name: t.name,
      ...q,
      todayTokens: tok,
      todayCost: cost,
      tps,
      modelTps,
    });
  }

  for (const p of PROVIDER_QUOTA_ONLY) {
    const quota = usage[p.key] as ProviderQuotaLike | undefined;
    const q = buildQuotaSummary(providerQuotaCandidates(quota, nowMs), thresholdOrDefault(alertThreshold), nowMs);
    if (q.remainingPct == null) continue;
    list.push({
      id: p.id,
      name: p.name,
      ...q,
      todayTokens: 0,
      todayCost: 0,
      tps: null,
      modelTps: [],
    });
  }

  for (const t of TOKEN_TOOLS) {
    const stat = usage[t.key] as { ranges?: Record<string, any> } | undefined;
    const r = stat?.ranges?.[rk];
    if (!r) continue;
    const tok = t.id === "copilot" ? (r.out ?? 0) + (r.reason ?? 0) : sumTokens(r);
    const cost = Number(r.cost ?? 0);
    const tps = validTps(r.perf);
    const modelTps = extractModelSpeeds(r.perf);
    if (tok === 0 && !(r.sessions > 0)) continue;
    list.push({
      id: t.id,
      name: t.name,
      remainingPct: null,
      reset: null,
      stale: false,
      quotaLabel: null,
      windows: [],
      todayTokens: tok,
      todayCost: cost,
      tps,
      modelTps,
      health: "neutral",
    });
  }

  // Sort: critical first, then quota-bearing active tools, then by today's tokens descending.
  const rank = (h: HealthLevel) => (h === "critical" ? 0 : h === "warn" ? 1 : h === "healthy" ? 2 : 3);
  return list.sort((a, b) => {
    const rDiff = rank(a.health) - rank(b.health);
    if (rDiff !== 0) return rDiff;
    if ((a.remainingPct != null) !== (b.remainingPct != null)) return a.remainingPct != null ? -1 : 1;
    return b.todayTokens - a.todayTokens;
  });
}

function thresholdOrDefault(v: number): number {
  return Number.isFinite(v) ? v : 20;
}

export function summarizeTelemetry(
  usage: Usage | null | undefined,
  alertThreshold = 20,
  range: RangeKey = "today",
  nowMs = Date.now(),
): TelemetrySummary {
  const tools = extractHudTools(usage, alertThreshold, range, nowMs);
  const totalTodayTokens = tools.reduce((acc, t) => acc + t.todayTokens, 0);
  const totalTodayCost = tools.reduce((acc, t) => acc + t.todayCost, 0);

  let bestTps: HudToolEntry | null = null;
  for (const t of tools) {
    if (t.tps != null && (!bestTps || t.tps > (bestTps.tps ?? 0))) {
      bestTps = t;
    }
  }

  const withQuota = tools.filter((t) => t.remainingPct != null && !t.stale);
  const lowestQuota = withQuota.length
    ? withQuota.reduce((min, cur) => ((cur.remainingPct ?? 101) < (min.remainingPct ?? 101) ? cur : min))
    : null;
  const alertTools = withQuota.filter((t) => (t.remainingPct ?? 100) <= alertThreshold);

  return {
    totalTodayTokens,
    totalTodayCost,
    activeTps: bestTps?.tps ?? null,
    activeTpsTool: bestTps?.name ?? null,
    lowestQuota,
    alertTools,
    tools,
  };
}

export function appendPulseSample(history: number[], tps: number | null, maxLen = 16): number[] {
  const val = tps != null && Number.isFinite(tps) && tps > 0 ? tps : 0;
  const next = [...history, val];
  return next.length > maxLen ? next.slice(next.length - maxLen) : next;
}

export interface HudCycleItem {
  key: string;
  toolId: string;
  toolName: string;
  windowLabel: string | null;
  remainingPct: number | null;
  reset: number | null;
  stale: boolean;
  todayTokens: number;
  todayCost: number;
  tps: number | null;
  modelTps: HudModelSpeed[];
  health: HealthLevel;
}

export function buildHudCycleItems(tools: HudToolEntry[], skipFull = false): HudCycleItem[] {
  const all: HudCycleItem[] = [];
  for (const t of tools) {
    if (t.windows.length > 0) {
      for (const w of t.windows) {
        all.push({
          key: `${t.id}:${w.id}`,
          toolId: t.id,
          toolName: t.name,
          windowLabel: w.label,
          remainingPct: w.remainingPct,
          reset: w.reset,
          stale: w.stale,
          todayTokens: t.todayTokens,
          todayCost: t.todayCost,
          tps: w.tps,
          modelTps: w.modelTps,
          health: w.health,
        });
      }
    } else {
      all.push({
        key: t.id,
        toolId: t.id,
        toolName: t.name,
        windowLabel: t.quotaLabel,
        remainingPct: t.remainingPct,
        reset: t.reset,
        stale: t.stale,
        todayTokens: t.todayTokens,
        todayCost: t.todayCost,
        tps: t.tps,
        modelTps: t.modelTps,
        health: t.health,
      });
    }
  }
  if (!skipFull) return all;
  const filtered = all.filter((item) => item.remainingPct == null || item.remainingPct < 99.5);
  return filtered.length > 0 ? filtered : all;
}

/** Default to the window that explains an alert, while keeping the paging order stable. */
export function initialHudIndex(items: HudCycleItem[]): number {
  let index = 0;
  let lowest = Infinity;
  items.forEach((item, i) => {
    if (item.stale || item.remainingPct == null || item.remainingPct >= lowest) return;
    if (item.health !== "critical" && item.health !== "warn") return;
    lowest = item.remainingPct;
    index = i;
  });
  return index;
}
