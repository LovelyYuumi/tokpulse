import { useEffect, useRef, useState } from "react";
import * as Fmt from "../lib/fmt";
import { L } from "../lib/i18n";
import { usePrefsVersion } from "../lib/prefs";
import { useUsageStore } from "../lib/store";
import { getRange, type TokenModelStat, type TokenUsageRange, type Usage } from "../lib/types";
import { Card } from "../ui/kit";
import { TipWrap } from "../ui/Tooltip";
import { fs, T, Theme } from "../ui/theme";
import { HeatmapSection } from "./dashboard/Heatmap";
import { cachedDashboard, loadDashboard, useDashboardVersion } from "./dashboard/repository";
import { FaintDivider, ModelSection, ProjectsSection, ProviderModelSection } from "./dashboard/Sections";
import { DashboardStyles } from "./dashboard/styles";
import {
  rangeKeyFor,
  WRAPPED_PERIODS,
  wrappedPeriodLabel,
  type DashboardPayload,
  type ModelCost,
  type WrappedPeriod,
} from "./dashboard/types";

function grokBotModels(usage: Usage | null, period: WrappedPeriod, base: ModelCost[]): ModelCost[] {
  const ranges = usage?.grok_bot?.quota?.usage?.ranges;
  if (!ranges) return base.filter((m) => m.tool === "grok_bot");
  const range = getRange<TokenUsageRange>(ranges, rangeKeyFor(period), {});
  return (range.models ?? []).map((model: TokenModelStat) => {
    const input = model.in ?? 0;
    const out = model.out ?? 0;
    const cr = model.cr ?? 0;
    const cw = model.cw ?? 0;
    const reason = model.reason ?? 0;
    const tokens = model.tokens ?? input + out + cr + cw + reason;
    const outputThousands = out / 1_000;
    return {
      name: model.name,
      cost: model.cost ?? 0,
      tool: "grok_bot",
      in: input,
      out,
      cr,
      cw,
      reason,
      tokens,
      cost_per_k: outputThousands > 0 ? (model.cost ?? 0) / outputThousands : 0,
      out_ratio: tokens > 0 ? (out / tokens) * 100 : 0,
    };
  });
}

function PeriodSummaryCard({ payload, period }: { payload: DashboardPayload; period: WrappedPeriod }) {
  const w = payload.wrapped;
  return (
    <Card tint={Theme.cyan}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: fs(9.5), color: T.tertiary }}>{L("%@总 Token", wrappedPeriodLabel(period))}</div>
          <div style={{ fontSize: fs(18), fontWeight: 700, fontFamily: "var(--mono)", color: T.primary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {Fmt.human(w.total_tokens)}
          </div>
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: fs(9.5), color: T.tertiary }}>{L("估算成本")}</div>
          <div style={{ fontSize: fs(18), fontWeight: 700, fontFamily: "var(--mono)", color: T.primary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {Fmt.nativeMoney(w.total_cost, w.cost_cny)}
          </div>
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: fs(9.5), color: T.tertiary }}>{L("活跃天数")}</div>
          <div style={{ fontSize: fs(18), fontWeight: 700, fontFamily: "var(--mono)", color: T.primary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {w.active_days}
          </div>
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: fs(9.5), color: T.tertiary }}>{L("主力模型")}</div>
          <TipWrap text={w.top_model.name || undefined}>
            <div
              style={{
                fontSize: fs(13),
                fontWeight: 600,
                color: T.primary,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {w.top_model.name || "—"}
            </div>
          </TipWrap>
        </div>
      </div>
    </Card>
  );
}

export default function DashboardPage() {
  const { usage } = useUsageStore();
  usePrefsVersion();
  const dashboardVersion = useDashboardVersion();
  const [period, setPeriod] = useState<WrappedPeriod>("all");
  const [base, setBase] = useState<DashboardPayload | null>(() => cachedDashboard("all"));
  const periodRef = useRef(period);
  periodRef.current = period;

  useEffect(() => {
    const payload = cachedDashboard(period);
    if (payload) setBase(payload);
  }, [dashboardVersion, period]);

  useEffect(() => {
    loadDashboard(periodRef.current, true);
  }, [usage]);

  const changePeriod = (next: WrappedPeriod) => {
    setPeriod(next);
    loadDashboard(next);
  };

  if (!base) {
    return (
      <>
        <DashboardStyles />
        <div style={{ height: 200, display: "grid", placeItems: "center" }}>
          <span className="spinner" />
        </div>
      </>
    );
  }

  const providerModels = (base.provider_models ?? []).filter((m) => m.tool !== "grok_bot");
  const models = base.models.filter((m) => m.tool !== "grok_bot").concat(grokBotModels(usage, period, base.models));
  const daily = base.daily;
  const wrapped = base.wrapped;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
      <DashboardStyles />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: fs(14), fontWeight: 700, color: T.primary }}>{L("数据面板")}</span>
        <div className="segmented" style={{ gridTemplateColumns: `repeat(${WRAPPED_PERIODS.length}, minmax(0, 1fr))`, width: "min(280px, 100%)" }}>
          {WRAPPED_PERIODS.map((p) => (
            <button key={p} className={`segment${p === period ? " on" : ""}`} style={{ fontSize: fs(10.5) }} onClick={() => changePeriod(p)}>
              {wrappedPeriodLabel(p)}
            </button>
          ))}
        </div>
      </div>

      {wrapped.total_tokens > 0 && <PeriodSummaryCard payload={base} period={period} />}

      {models.length > 0 && (
        <>
          <FaintDivider />
          <ModelSection models={models} />
        </>
      )}
      {providerModels.length > 0 && (
        <>
          <FaintDivider />
          <ProviderModelSection models={providerModels} />
        </>
      )}
      {daily.length > 0 && (
        <>
          {wrapped.projects.length > 0 && (
            <>
              <FaintDivider />
              <ProjectsSection projects={wrapped.projects} />
            </>
          )}
          <FaintDivider />
          <HeatmapSection daily={daily} />
        </>
      )}
    </div>
  );
}
