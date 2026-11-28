// Pure telemetry & HUD extraction helpers (zero DOM/React dependencies).
import type { RangeKey, TokenUsageRange, Usage } from "../lib/types.ts";

export type HealthLevel = "healthy" | "warn" | "critical" | "neutral";

export interface HudToolEntry {
  id: string;
  name: string;
  remainingPct: number | null;
  reset: number | null;
  stale: boolean;
  todayTokens: number;
  todayCost: number;
  tps: number | null;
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

function isResetExpired(stale: boolean, reset: number | null, nowMs: number): boolean {
  return stale && reset != null && reset * 1000 <= nowMs;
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

interface ExtractorSpec {
  id: string;
  name: string;
  extract: (usage: Usage, range: RangeKey, nowMs: number, threshold: number) => HudToolEntry | null;
}

const TOKEN_TOOLS: { id: string; key: string; name: string }[] = [
  { id: "gemini", key: "gemini", name: "Gemini" },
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
  { id: "devin", key: "devin", name: "Devin" },
  { id: "minimax", key: "minimax", name: "MiniMax" },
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

      const candidates: { used: number; reset: number | null; stale: boolean }[] = [];
      if (c.q5 != null) candidates.push({ used: c.q5, reset: c.q5_reset ?? null, stale: c.q5_stale === true });
      if (c.q7 != null) candidates.push({ used: c.q7, reset: c.q7_reset ?? null, stale: c.q7_stale === true });
      const active = candidates.filter((x) => !isResetExpired(x.stale, x.reset, nowMs));
      const rem = active.length
        ? Math.min(...active.map((x) => Math.max(0, Math.min(100, 100 - x.used))))
        : null;
      const primary = active[0] ?? candidates[0];
      const stale = active.length === 0 && candidates.length > 0 ? true : Boolean(primary?.stale);
      if (todayTokens === 0 && rem == null) return null;
      return {
        id: "claude",
        name: "Claude Code",
        remainingPct: rem,
        reset: primary?.reset ?? null,
        stale,
        todayTokens,
        todayCost,
        tps,
        health: classifyHealth(rem, stale, threshold),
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

      const candidates: { used: number; reset: number | null; stale: boolean }[] = [];
      if (x.p5 != null) candidates.push({ used: x.p5, reset: x.r5 ?? null, stale: x.p5_stale === true });
      if (x.pw != null) candidates.push({ used: x.pw, reset: x.rw ?? null, stale: x.pw_stale === true });
      const active = candidates.filter((q) => !isResetExpired(q.stale, q.reset, nowMs));
      const rem = active.length
        ? Math.min(...active.map((q) => Math.max(0, Math.min(100, 100 - q.used))))
        : null;
      const primary = active[0] ?? candidates[0];
      const stale = active.length === 0 && candidates.length > 0 ? true : Boolean(primary?.stale);
      if (todayTokens === 0 && rem == null) return null;
      return {
        id: "codex",
        name: "Codex",
        remainingPct: rem,
        reset: primary?.reset ?? null,
        stale,
        todayTokens,
        todayCost,
        tps,
        health: classifyHealth(rem, stale, threshold),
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
      const pct = typeof g.pct === "number" ? g.pct : null;
      const reset = typeof g.reset === "number" ? g.reset : null;
      const stale = g.stale === true;
      const rem = pct != null && !isResetExpired(stale, reset, nowMs) ? Math.max(0, Math.min(100, 100 - pct)) : null;
      if (todayTokens === 0 && rem == null && !(r?.sessions > 0)) return null;
      return {
        id: "grok",
        name: "Grok",
        remainingPct: rem,
        reset,
        stale,
        todayTokens,
        todayCost,
        tps,
        health: classifyHealth(rem, stale, threshold),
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
      const p5 = typeof k.p5 === "number" ? k.p5 : null;
      const pw = typeof k.pw === "number" ? k.pw : null;
      const r5 = typeof k.r5 === "number" ? k.r5 : null;
      const rw = typeof k.rw === "number" ? k.rw : null;
      const candidates = [
        ...(p5 != null ? [{ used: p5, reset: r5, stale: k.p5_stale === true }] : []),
        ...(pw != null ? [{ used: pw, reset: rw, stale: k.pw_stale === true }] : []),
      ].filter((q) => !isResetExpired(q.stale, q.reset, nowMs));
      const rem = candidates.length ? Math.min(...candidates.map((q) => Math.max(0, Math.min(100, 100 - q.used)))) : null;
      const stale = Boolean(candidates[0]?.stale);
      if (todayTokens === 0 && rem == null) return null;
      return {
        id: "kimicode",
        name: "Kimi Code",
        remainingPct: rem,
        reset: candidates[0]?.reset ?? null,
        stale,
        todayTokens,
        todayCost,
        tps,
        health: classifyHealth(rem, stale, threshold),
      };
    },
  },
];

export function extractHudTools(
  usage: Usage | null | undefined,
  alertThreshold = 20,
  range: RangeKey = "today",
  nowMs = Date.now(),
): HudToolEntry[] {
  if (!usage) return [];
  const list: HudToolEntry[] = [];

  for (const spec of QUOTA_EXTRACTORS) {
    const item = spec.extract(usage, range, nowMs, alertThreshold);
    if (item) list.push(item);
  }

  for (const t of TOKEN_TOOLS) {
    const stat = usage[t.key] as { ranges?: Record<string, any> } | undefined;
    const r = stat?.ranges?.[range === "all" ? "year" : range];
    if (!r) continue;
    let tok = 0;
    if (t.id === "gemini") {
      tok = (r.in ?? 0) + (r.out ?? 0) + (r.cached ?? 0) + (r.thoughts ?? 0);
    } else if (t.id === "copilot") {
      tok = (r.out ?? 0) + (r.reason ?? 0);
    } else {
      tok = sumTokens(r);
    }
    const cost = Number(r.cost ?? 0);
    const tps = validTps(r.perf);
    let rem: number | null = null;
    let reset: number | null = null;
    let stale = false;
    if (t.id === "gemini") {
      const ag = usage.antigravity as { available?: boolean; stale?: boolean; windows?: any[] } | undefined;
      if (ag?.available && !ag.stale) {
        const ws = (ag.windows ?? []).filter((w) => typeof w.used_pct === "number" && w.usage_known !== false);
        if (ws.length) {
          rem = Math.min(...ws.map((w) => Math.max(0, Math.min(100, 100 - w.used_pct))));
          reset = ws[0].reset ?? null;
        }
      }
    }
    if (tok === 0 && rem == null && !(r.sessions > 0)) continue;
    list.push({
      id: t.id,
      name: t.name,
      remainingPct: rem,
      reset,
      stale,
      todayTokens: tok,
      todayCost: cost,
      tps,
      health: classifyHealth(rem, stale, alertThreshold),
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
