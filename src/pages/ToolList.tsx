import { ToolMark } from "../ui/ToolMark";
import { quotaPercent } from "../lib/quotaPercent";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { CardSpec } from "../cards/spec";
import { isToolPinned } from "../lib/cardOrder";
import type { CardSummary } from "../lib/cardSummary";
import * as Fmt from "../lib/fmt";
import { L } from "../lib/i18n";
import { orderedQuotaWindows, quotaWindowIsStale } from "../lib/quotaFocus";
import { formatQuotaWindowLabel } from "../lib/quotaLabel";
import { HelpLabel } from "../ui/Tooltip";
import { Icon } from "../ui/Icon";
import { fs, rgba } from "../ui/theme";
import "./toolList.css";

export function ToolList({ cards, summary, previous, renderCard }: {
  cards: CardSummary["cards"];
  summary: CardSummary;
  previous: boolean;
  renderCard: (spec: CardSpec) => ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const active = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open || !active.current) return;
    const row = active.current;
    const viewport = row.closest(".panel-scroll");
    if (!viewport) return;
    const box = row.getBoundingClientRect();
    const bounds = viewport.getBoundingClientRect();
    if (box.top < bounds.top || box.bottom > bounds.bottom) {
      viewport.scrollTop += Math.min(box.top - bounds.top - 10, box.bottom - bounds.bottom + 10);
    }
  }, [open]);
  const now = Date.now();
  return (
    <div className="tool-list" style={{ fontSize: fs(12) }}>
      <div className="tool-line tool-labels">
        <span>{L("工具")}</span><span>{L("Token 用量")}</span>
        <span className="tool-price"><HelpLabel label={L("估算成本")} help={L("成本按公开 API 单价估算，非订阅实付")} /></span>
        <span className="tool-speed"><HelpLabel label={L("输出速度")} help={L("TPS 是每秒输出的 Token 数，TTFT 是收到第一个 Token 前的等待时间。")} /></span><span><HelpLabel label={L("当前剩余额度")}
          help={L("额度按当前读数显示，不随用量日期变化。一个工具有多个额度周期时，列表显示剩余比例最低的一个。")} /></span><span />
      </div>
      {cards.map(({ spec, tokens, account, cny, metric, appMessages, geminiSource }) => {
        const expanded = open === spec.id;
        const name = geminiSource ?? (typeof spec.name === "function" ? spec.name() : spec.name);
        const total = account ? summary.accountTokens : summary.localTokens;
        const share = total > 0 ? tokens / total * 100 : 0;
        const quota = metric && orderedQuotaWindows(metric, now)[0];
        const stale = quota && (previous || quotaWindowIsStale(quota, now, metric?.observedAt));
        const cost = metric?.todayCost ?? 0;
        return (
          <div className="tool-entry" key={spec.id} ref={expanded ? active : undefined}
            onKeyDown={(event) => {
              if (expanded && event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) {
                event.stopPropagation();
                setOpen(null);
                event.currentTarget.querySelector<HTMLButtonElement>("button.tool-line")?.focus();
              }
            }}>
            <button type="button" className="tool-line" aria-expanded={expanded}
              aria-controls={expanded ? "tool-" + spec.id : undefined}
              onClick={() => setOpen(expanded ? null : spec.id)}>
              <span className="tool-name">
                <ToolMark spec={spec} />
                <b title={name}>{name}</b>
                {isToolPinned(spec.id) && <Icon name="star.fill" size={12} color="var(--status-warn)" />}
              </span>
              <span className="tool-volume" title={appMessages ? L("仅统计本机缓存的消息，不计入 Token 和费用。") : Fmt.grouped(tokens)}>
                {appMessages ? L("%@ 条回复", appMessages.replies) : tokens > 0 ? Fmt.human(tokens) : "—"}
                {account ? <small>{L("账号级")}</small> : tokens > 0 && <>
                  <small>{share < .1 ? "<0.1" : +share.toFixed(1)}%</small>
                  <span className="tool-share"><i style={{ width: share + "%", background: rgba(spec.tint) }} /></span>
                </>}
              </span>
              <span className="tool-price">{cost || cny ? Fmt.nativeMoney(cost, cny) : "—"}</span>
              <span className="tool-speed">{metric?.tps ? Fmt.tps(metric.tps) : "—"}</span>
              <span className="tool-remaining">
                {quota && !stale ? <>
                  <small>{formatQuotaWindowLabel(quota.label)}</small>
                  <b data-health={quota.health}>{quotaPercent(quota.remainingPct)}</b>
                </> : <small>{stale || metric?.stale ? L("待刷新") : "—"}</small>}
              </span>
              <span className="tool-expand">{expanded ? L("收起") : L("详情")}<Icon name={expanded ? "chevron.down" : "chevron.right"} size={13} /></span>
            </button>
            {expanded && <div className="tool-drawer" id={"tool-" + spec.id}>{renderCard(spec)}</div>}
          </div>
        );
      })}
    </div>
  );
}
