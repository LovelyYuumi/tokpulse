import type { HudToolEntry } from "../hud/hudMetrics";
import { tokenShares, type CardSummary } from "../lib/cardSummary";
import * as Fmt from "../lib/fmt";
import { L } from "../lib/i18n";
import { selectQuotaFocus } from "../lib/quotaFocus";
import { useUsageStore } from "../lib/store";
import type { RangeKey } from "../lib/types";
import { SceneBanner } from "../themes/SceneCanvas";
import { Icon } from "../ui/Icon";
import { RangePicker } from "../ui/QuickActions";
import { TipWrap } from "../ui/Tooltip";
import { UsageRing, QuotaReading } from "../ui/UsageVisuals";
import { fs } from "../ui/theme";
import "./pulse.css";

interface PulseProps {
  range: RangeKey;
  setRange: (range: RangeKey) => void;
  summary: CardSummary;
  tools: HudToolEntry[];
  navigate: (page: "costs" | "quotaHistory") => void;
  openTools: () => void;
}

export function PulseStage({ range, setRange, summary, tools, navigate, openTools }: PulseProps) {
  const { error, previewing, refreshing, refresh, lastUpdated } = useUsageStore();
  const { cost, costCny, localTokens, accountTokens } = summary;
  const { segments, total, accountOnly } = tokenShares(summary);
  const { lowest, staleCount } = selectQuotaFocus(tools, Date.now());
  const messagesOnly = !total && summary.cards.some(card => card.appMessages);
  const label = accountOnly ? L("账号级 Token") : L("本地日志 Token");
  const current = !previewing && !error && lowest;
  const unavailable = error ? L("刷新失败，仍在显示上次数据。") : previewing ? L("额度更新中…")
    : staleCount ? L("额度数据已过期") : L("还没有可读取的额度");
  return (
    <section className="pulse-stage" aria-label={L("用量概览")} style={{ fontSize: fs(12) }}>
      <header className="pulse-stage-head">
        <SceneBanner />
        <h1>{L("用量概览")}</h1>
        <RangePicker range={range} onChange={setRange} />
        <span className="pulse-stamp">{lastUpdated}</span>
        <TipWrap text={L("立即刷新")} shortcut="R">
          <button className="circle-button" disabled={refreshing} aria-busy={refreshing} aria-label={L("立即刷新")} onClick={refresh}>
            <Icon name="arrow.clockwise" size={15} />
          </button>
        </TipWrap>
      </header>
      {summary.cards.length > 0 && <div className="pulse-instrument">
        <div className="pulse-readings">
          <button className="pulse-consumption" onClick={() => navigate("costs")}>
            <span className="pulse-dial" title={messagesOnly ? L("未提供 Token 用量") : Fmt.grouped(total)}>
              <UsageRing segments={segments} />
              <span><strong>{messagesOnly ? "—" : Fmt.human(total)}</strong>{label}</span>
            </span>
            <span className="pulse-cost">
              {L("估算成本")}
              <strong>{cost > 0 || costCny > 0 ? Fmt.nativeMoney(cost, costCny) : "—"}</strong>
              {localTokens > 0 && accountTokens > 0 && <span>{L("账号级 Token")}　{Fmt.human(accountTokens)}</span>}
              <span className="pulse-link">{L("成本趋势")} <Icon name="chevron.right" size={12} /></span>
            </span>
          </button>
          {current ? (
            <button className="pulse-focus" onClick={() => navigate("quotaHistory")}>
              <span className="pulse-focus-title">{L("当前最低额度")}<span className="pulse-link">{L("查看额度")} <Icon name="chevron.right" size={12} /></span></span>
              <QuotaReading {...current} />
            </button>
          ) : (
            <div className="pulse-focus" role="status">
              <span>{unavailable}</span>
              {!previewing && <button className="pulse-link plain" onClick={error || staleCount ? refresh : openTools} disabled={refreshing}>
                {error || staleCount ? L("立即刷新") : L("检查工具设置")} <Icon name="chevron.right" size={12} />
              </button>}
            </div>
          )}
        </div>
      </div>}
    </section>
  );
}
