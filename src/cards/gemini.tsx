// Gemini / Antigravity 卡片（PanelView.geminiBlock）。
// 本地 token 来自 Antigravity 与 Gemini CLI（usage.gemini）；Antigravity 的套餐额度（usage.antigravity，
// ProviderQuotaStat）与所选时间范围内是否有本地会话无关。
import { Fragment, memo } from "react";
import * as Fmt from "../lib/fmt";
import { L } from "../lib/i18n";
import { getRange, modelPerf, type PerfStat, type Ranges } from "../lib/types";
import { CardHead, CostHeadline, metric, MetricGrid, perfMetrics, ThinDivider, VStack, type Metric } from "../ui/kit";
import { ModelDisclosure, type ModelRow } from "../ui/models";
import { fs, T, Theme } from "../ui/theme";
import { EMPTY_QUOTA, ProviderQuotaContent, type ProviderQuotaStat } from "./providerQuota";
import type { CardContext, CardSpec } from "./spec";

/** Model.swift GeminiModelStat。 */
export interface GeminiModelStat {
  name: string;
  in: number;
  out: number;
  cached: number;
  thoughts: number;
  cost: number;
  /** 输入单价 $/M */
  pin: number;
  /** 输出单价 $/M */
  pout: number;
  /** 缓存读单价 $/M；老数据没有 */
  pcr?: number | null;
}

/** Model.swift GeminiRange。 */
export interface GeminiRange {
  hit: number;
  in: number;
  out: number;
  cached: number;
  thoughts: number;
  cost: number;
  models?: GeminiModelStat[];
  sessions?: number;
  perf?: PerfStat | null;
}

export interface GeminiStat {
  ranges: Ranges<GeminiRange>;
  profiles?: { label: string | null; tokens: Partial<Record<CardContext["range"], number>> }[];
}

export const EMPTY_GEMINI_RANGE: GeminiRange = { hit: 0, in: 0, out: 0, cached: 0, thoughts: 0, cost: 0, models: [], sessions: 0 };

function geminiRange(ctx: CardContext): GeminiRange {
  const stat = ctx.usage.gemini as GeminiStat | undefined;
  return getRange(stat?.ranges, ctx.range, EMPTY_GEMINI_RANGE);
}

/** GeminiRange.totalTokens */
const geminiTotal = (r: GeminiRange) => r.in + r.out + r.cached + r.thoughts;

/** GeminiRange.hasUsage */
const geminiHasUsage = (r: GeminiRange) => (r.sessions ?? 0) > 0 || geminiTotal(r) > 0;

const GeminiQuotas = memo(function GeminiQuotas({ quota }: { quota: ProviderQuotaStat }) {
  const list = quota.accounts && quota.accounts.length > 0 ? quota.accounts : [quota];
  const others = quota.other_accounts ?? [];
  return (
    <>
      {list.map((account, index) => (
        <Fragment key={account.account_id ?? `primary-${index}`}>
          {account.available && (
            <>
              <ThinDivider />
              <ProviderQuotaContent quota={account} tint={Theme.gemini} />
            </>
          )}
          {account.status === "unavailable" && (
            <span style={{ fontSize: fs(9.5), color: T.tertiary }}>{L("暂时无法读取")}</span>
          )}
        </Fragment>
      ))}
      {others.map((other, index) => (
        <Fragment key={other.account ?? `offline-${index}`}>
          <ThinDivider />
          <ProviderQuotaContent
            quota={{ ...other, available: true, stale: true }}
            tint={Theme.gemini}
          />
        </Fragment>
      ))}
    </>
  );
});

function GeminiCard({ ctx }: { ctx: CardContext }) {
  const r = geminiRange(ctx);
  const quota = (ctx.usage.antigravity as ProviderQuotaStat | undefined) ?? EMPTY_QUOTA;
  const profiles = ((ctx.usage.gemini as GeminiStat | undefined)?.profiles ?? []).filter(
    (profile) => (profile.tokens[ctx.range] ?? 0) > 0,
  );
  if (!geminiHasUsage(r)) {
    return (
      <VStack>
        <CardHead title="Antigravity / Gemini CLI" tint={Theme.gemini} />
        <GeminiQuotas quota={quota} />
      </VStack>
    );
  }
  const extra: Metric[] = [
    metric("arrow.down", L("输入"), Fmt.human(r.in)),
    metric("arrow.up", L("输出"), Fmt.human(r.out)),
    metric("bolt.fill", L("缓存"), Fmt.human(r.cached)),
  ];
  if (r.thoughts > 0) extra.push(metric("brain", L("推理"), Fmt.human(r.thoughts)));
  extra.push(
    ...perfMetrics(r.perf),
  );
  const models = r.models ?? [];
  const buildRows = (): ModelRow[] => models.map((m) => {
    const denom = m.cached + m.in;
    return {
      id: m.name,
      name: m.name,
      pin: m.pin,
      pout: m.pout,
      pcr: m.pcr ?? 0,
      cost: m.cost,
      total: m.in + m.out + m.cached + m.thoughts,
      hit: denom > 0 ? (m.cached / denom) * 100 : 0,
      tokIn: m.in,
      tokOut: m.out,
      tokCR: m.cached,
      tokCW: 0,
      tokReason: m.thoughts,
      perf: modelPerf(r.perf, m.name),
      hasBreakdown: true,
    };
  });
  return (
    <VStack>
      <CardHead title="Antigravity / Gemini CLI" tint={Theme.gemini} sessions={r.sessions ?? 0} />
      <CostHeadline value={Fmt.human(geminiTotal(r))} caption={L("%@ 总量", ctx.rangeLabel)} />
      <MetricGrid
        top={[metric("dollarsign.circle", L("≈成本"), Fmt.dollars(r.cost))]}
        hit={r.hit}
        extra={extra}
        tint={Theme.gemini}
      />
      {models.length > 0 && <ModelDisclosure rows={{ count: models.length, build: buildRows }} tint={Theme.gemini} periodLabel={ctx.rangeLabel} alwaysShowCost />}
      {profiles.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, fontSize: fs(9.5), color: T.tertiary }}>
          {profiles.map((profile) => (
            <span key={JSON.stringify(profile.label)}>
              {profile.label ?? L("未归属")} · {Fmt.human(profile.tokens[ctx.range] ?? 0)} Token
            </span>
          ))}
        </div>
      )}
      <GeminiQuotas quota={quota} />
    </VStack>
  );
}

export const geminiCard: CardSpec = {
  id: "gemini",
  name: "Antigravity / Gemini CLI",
  visibleKey: "showGemini",
  visibleDefault: true,
  tint: Theme.gemini,
  active: (ctx) => {
    const quota = ctx.usage.antigravity as ProviderQuotaStat | undefined;
    return geminiHasUsage(geminiRange(ctx)) || Boolean(quota?.available || quota?.status || (quota?.other_accounts?.length ?? 0) > 0);
  },
  render: (ctx) => <GeminiCard ctx={ctx} />,
};
