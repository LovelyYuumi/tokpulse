import { codexQuotaHint } from "../lib/codexQuota";
import { quotaPercent } from "../lib/quotaPercent";
import { useId, useState } from "react";
import type { CardSummary } from "../lib/cardSummary";
import * as Fmt from "../lib/fmt";
import { L } from "../lib/i18n";
import { formatToolQuotaHeading } from "../lib/quotaLabel";
import { openMainWindow } from "../lib/surface";
import { getPref, setPref } from "../lib/prefs";
import { useUsageStore } from "../lib/store";
import { ATTENTION_KEY, RECENT, SMART, attentionChoice, resolveAttention, toggleAttention, type Activity, type AttentionChoice } from "./attention";
import { Picker, type PickerOption } from "../ui/Picker";
import type { Recovery, LastReading } from "./antigravity";
import { QuotaArt } from "./QuotaArt";
import { HelpLabel } from "../ui/Tooltip";
import { Icon } from "../ui/Icon";
import { rgba } from "../ui/theme";
import { topContributors, type Limit } from "./brief";
import "../ui/usageVisuals.css";
import "./brief.css";
import "./motion.css";

function timeLabel(seconds: number) {
  const date = new Date(seconds * 1000);
  return [date.getHours(), date.getMinutes()].map((v) => String(v).padStart(2, "0")).join(":");
}

function usagePercent(n: number) {
  return n > 0 && n < .1 ? "<0.1%" : Math.round(n * 10) / 10 + "%";
}

function title(limit: Limit) {
  return formatToolQuotaHeading(limit.tool.name, limit.window.label);
}

function duration(seconds: number) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return L("%@ 分钟", minutes);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return hours % 24 ? L("%@ 天 %@ 小时", Math.floor(hours / 24), hours % 24) : L("%@ 天", hours / 24);
  return minutes % 60 ? L("%@ 小时 %@ 分钟", hours, minutes % 60) : L("%@ 小时", hours);
}

function resetText(reset: number, nowMs: number) {
  const seconds = reset - nowMs / 1000;
  return seconds >= 86400 ? L("%@ 重置", Fmt.reset(reset)) : L("%@ 后重置", duration(seconds));
}

function estimateText({ estimate, previousAt }: Limit) {
  if (previousAt != null) return L("上次读数 %@", timeLabel(previousAt / 1000));
  switch (estimate?.kind) {
    case "empty": return L("已用尽");
    case "depletion": return L("预计 %@ 后耗尽", duration(estimate.seconds));
    case "reset": return L("预计重置前够用");
    default: return L("暂无稳定速率");
  }
}

function Trend({ limit }: { limit: Limit }) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const points = limit.pace?.trend;
  if (!points || points.length < 2) {
    return (
      <div className="brief-scale">
        <span>{limit.previousAt == null ? L("当前剩余额度") : L("上次读到的额度，尚未刷新")}</span>
        <span className="quota-gauge"><i style={{ width: limit.window.remainingPct + "%" }} /></span>
        <div><span>0%</span><span>100%</span></div>
      </div>
    );
  }
  const [start, first] = points[0];
  const [end, last] = points[points.length - 1];
  const high = Math.min(100, Math.max(first + 1, last + 4));
  const low = Math.max(0, Math.min(last - 1, high - 8));
  const x = (t: number) => 8 + (t - start) / Math.max(1, end - start) * 344;
  const y = (v: number) => 9 + (high - v) / (high - low) * 71;
  const path = points.map(([t, v], i) => i === 0 ? `M8,${y(v)}` : `H${x(t)}V${y(v)}`).join("");
  const [at, value] = points[hover ?? -1] ?? points[points.length - 1];
  return (
    <div className="brief-trend">
      <div className="brief-chart-caption">
        <span>{L("剩余走势")}</span>
        <b>{hover == null ? L("近 %@ 分钟下降 %@ 个百分点", Math.round((end - start) / 60), +((first - last).toFixed(1))) :
          `${timeLabel(at)}　${quotaPercent(value)}`}</b>
      </div>
      <svg viewBox="0 0 360 94" preserveAspectRatio="none" role="img"
        aria-label={L("剩余额度从 %@ 变为 %@", quotaPercent(first), quotaPercent(last))}
        onPointerLeave={() => setHover(null)} onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const px = (event.clientX - rect.left) / rect.width * 360;
          const nearest = points.reduce((best, [ts], i) => Math.abs(x(ts) - px) < Math.abs(x(points[best][0]) - px) ? i : best, 0);
          setHover(nearest);
        }}>
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".32" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[12, 47, 82].map((v) => <path key={v} d={`M8 ${v}H352`} stroke="var(--border-strong)" strokeDasharray="3 5" />)}
        <path className="trend-wash" d={path + "V94H8Z"} fill={`url(#${id})`} />
        <path className="trend-line" pathLength="1" d={path} fill="none" stroke="currentColor" strokeWidth="2.3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null && <path d={`M${x(at)} 0V94`} stroke="currentColor" strokeDasharray="3 3" />}
        <circle className="trend-halo" cx={x(at)} cy={y(value)} r="8" fill="currentColor" opacity=".22" />
        <circle cx={x(at)} cy={y(value)} r="4" fill="currentColor" stroke="var(--bg-panel)" strokeWidth="1.5" />
      </svg>
      <div className="brief-chart-axis"><span>{timeLabel(start)}　{quotaPercent(first)}</span><span>{timeLabel(end)}　{quotaPercent(last)}</span></div>
    </div>
  );
}

function PinnedLimit({ limit, nowMs, onSelect }: { limit: Limit; nowMs: number; onSelect: () => void }) {
  const { window: quota } = limit;
  return (
    <button className="pinned-limit" type="button" data-health={quota.health} onClick={onSelect}
      title={L("临时查看 %@，不改变关注设置", title(limit))}>
      <span className="pinned-heading"><b>{title(limit)}</b><Icon name="chevron.right" size={14} /></span>
      <span className="brief-remaining"><strong key={quotaPercent(quota.remainingPct)}>{quotaPercent(quota.remainingPct)}</strong>{L("剩余")}<QuotaArt /></span>
      <span className="live-meter"><i key={quotaPercent(quota.remainingPct)} style={{ width: quota.remainingPct + "%" }} /></span>
      <span className="pinned-timing">
        <span className="brief-estimate" data-estimate={limit.estimate?.kind}>{estimateText(limit)}</span>
        {quota.reset != null && <span className="brief-reset">{resetText(quota.reset, nowMs)}</span>}
      </span>
    </button>
  );
}

function unavailableTitle(pin: string) {
  switch (pin) {
    case "fixed:gemini_app:week": return formatToolQuotaHeading("Gemini App", "week");
    case "fixed:gemini_app:5h": return "Gemini App · 5h";
    case "fixed:gemini:antigravity-gemini-weekly": return "AG · " + L("Gemini 周");
    case "fixed:gemini:antigravity-3p-weekly": return "AG · " + L("Claude/GPT 周");
    case "fixed:gemini:antigravity-gemini-argon-weekly": return "AG · " + L("Gemini 4 Argon 周");
    case "fixed:gemini:antigravity-gemini-5h": return "AG · Gemini 5h";
    case "fixed:gemini:antigravity-3p-5h": return "AG · Claude/GPT 5h";
    case "fixed:codex:codex-week": return formatToolQuotaHeading("Codex", "week");
    case "fixed:codex:codex-5h": return formatToolQuotaHeading("Codex", "5h");
    default: return pin.slice("fixed:".length).replace(/^[^:]+:/, "").replace(/[-_]/g, " ");
  }
}

function lastReadingText(last: LastReading) {
  return last.minutes > 0 ? L("上次剩余 %@ · %@ 分钟前", quotaPercent(last.remaining), last.minutes)
    : L("上次剩余 %@ · 不足 1 分钟前", quotaPercent(last.remaining));
}

function recoveryText(recovery: Recovery | null, refreshing: boolean) {
  return refreshing ? L("额度更新中…") : recovery?.retry ? L("即将自动重试") : L("暂时无法读取");
}

function MissingLimit({ pin, recovery }: { pin: string; recovery: Recovery | null }) {
  const last = recovery?.windows.get(pin);
  const { refresh, refreshing, usage } = useUsageStore();
  const ag = pin.startsWith("fixed:gemini:antigravity-");
  const reason = refreshing ? L("额度更新中…")
    : pin.startsWith("fixed:codex:") ? codexQuotaHint(usage?.codex, pin) ?? L("暂时无法读取")
    : pin.startsWith("fixed:gemini_app:") ? L("请打开 Gemini 用量限额页")
    : ag && usage?.antigravity?.failure === "no_service" ? L("未检测到 Antigravity 服务")
    : ag && usage?.antigravity?.failure === "timeout" ? L("Antigravity 响应超时")
    : recoveryText(recovery, refreshing);
  return (
    <button type="button" className="pinned-limit pinned-missing" onClick={refresh} disabled={refreshing}>
      <span className="pinned-heading"><b>{unavailableTitle(pin)}</b></span>
      <span role="status">{last ? lastReadingText(last) : reason}</span>
      <span className="brief-link"><Icon name="arrow.clockwise" size={12} />{last && recovery?.retry ? L("即将自动重试") : L("立即刷新")}</span>
    </button>
  );
}

function QuotaSpotlight({ recovery, preference, limits, nowMs, initialKey, activity, onQuotas }: {
  recovery: Recovery | null; preference: AttentionChoice;
  limits: Limit[]; nowMs: number; initialKey: string; activity: Activity | null; onQuotas: () => void;
}) {
  const { refreshing, usage } = useUsageStore();
  const [preview, setPreview] = useState(initialKey);
  const { current, preferred, temporary, fixed, others, slots, missing, multiple } = resolveAttention(limits, preference, activity, preview);
  const grid = multiple || !current;
  const quota = current?.window;
  const severity = current?.estimate?.kind === "depletion" && quota.health === "healthy" ? "warn" : quota?.health;
  const mode = temporary ? L("临时查看") : !preferred ? L("暂用智能") :
    fixed ? L("固定") : preference === RECENT ? L("最近") : L("智能");
  const modeIcon = temporary ? "eye" : !preferred ? "sparkles" :
    fixed ? "pin" : preference === RECENT ? "clock" : "sparkles";
  const waiting = recovery ? [...recovery.windows] : [];
  const options: PickerOption<string>[] = [
    { value: SMART, icon: "sparkles", label: L("智能关注"), hint: L("优先看最早耗尽或剩余比例最低的额度") },
    { value: RECENT, icon: "clock", label: L("最近使用"), hint: L("跟随最近新增用量或额度下降的工具") },
    ...limits.map((item, index) => ({
      value: "fixed:" + item.key,
      keepOpen: true,
      group: index === 0 ? L("固定在速览 · 可多选，再点取消") : undefined,
      label: title(item),
      hint: item.previousAt != null ? estimateText(item) : undefined,
      trailing: (
        <span className="attention-level" data-health={item.window.health}>
          <span><i style={{ width: item.window.remainingPct + "%" }} /></span>
          {quotaPercent(item.window.remainingPct)}
        </span>
      ),
    })),
    ...waiting.map(([value, last], index) => ({
      value, keepOpen: true,
      group: index === 0 ? L("Antigravity · %@ · 可固定", recoveryText(recovery, refreshing)) : undefined,
      label: unavailableTitle(value),
      trailing: <span className="brief-reset">{last ? lastReadingText(last) : "—"}</span>,
    })),
    ...missing.filter((value) => !recovery?.windows.has(value)).map((value) => ({
      value, keepOpen: true,
      label: unavailableTitle(value),
      hint: L("暂不可用，点击取消固定"),
    })),
  ];
  const selected = Array.isArray(preference) ? preference : [preference];
  const alert = others[0];
  const alertValue = alert && alert.window.health !== "critical" && alert.deadline > 0
    ? L("预计 %@ 后耗尽", duration(alert.deadline)) : alert && quotaPercent(alert.window.remainingPct);
  const previous = recovery?.windows.get(missing[0]);
  const codexHint = missing[0]?.startsWith("fixed:codex:") ? codexQuotaHint(usage?.codex, missing[0]) : null;
  const reason = !preferred && codexHint ? codexHint :
    !preferred && previous ? unavailableTitle(missing[0]) + " · " + lastReadingText(previous) :
    !preferred ? (fixed ? L("%@ 暂不可用，恢复后自动显示", unavailableTitle(missing[0])) : L("等待新的用量变化，暂按风险排序")) :
    current?.previousAt != null ? L("上次读数不参与耗尽预测") :
    current?.estimate?.kind === "empty" ? L("可以切换到其他工具") :
    current?.pace?.perHour ? L("按近期每小时消耗 %@ 个百分点估算", +current.pace.perHour.toFixed(1)) :
    L("连续读数不足，暂不预测耗尽时间");
  return (
    <section className="brief-spotlight" data-multiple={grid || undefined} data-health={severity} aria-label={L("额度速览")}>
      <div className="brief-limit">
        <Picker<string> className="brief-choose" label={L("选择速览额度")} menuWidth={310}
          value={selected[0]} checkedValues={selected} options={options}
          onChange={(next) => {
            setPreview("");
            setPref(ATTENTION_KEY, toggleAttention(attentionChoice(getPref(ATTENTION_KEY, SMART)), next));
          }}
          trigger={grid && !fixed ? "Antigravity" : grid ? <>
            <Icon name="pin" size={14} />{L("固定关注 · %@", slots.length)}
          </> : <>
            <span className="attention-title" title={title(current)}>{title(current)}</span>
            <span className="attention-mode"><Icon name={modeIcon} size={12} />{mode}</span>
          </>} />
        {!grid && <>
          <div className="brief-remaining"><strong key={quotaPercent(quota.remainingPct)}>{quotaPercent(quota.remainingPct)}</strong><span>{L("剩余")}</span></div>
          <div className="brief-estimate">{estimateText(current)}</div>
          {quota.reset != null && <span className="brief-reset">{resetText(quota.reset, nowMs)}</span>}
        </>}
      </div>
      {grid ? (
        <div className="pinned-grid">
          {!fixed && <span className="brief-reset" role="status">{recoveryText(recovery, refreshing)}</span>}
          {slots.map(({ value, limit }) => limit
            ? <PinnedLimit key={value} limit={limit} nowMs={nowMs} onSelect={() => setPreview(limit.key)} />
            : <MissingLimit key={value} pin={value} recovery={recovery?.windows.has(value) ? recovery : null} />)}
        </div>
      ) : <Trend key={current.key} limit={current} />}
      <div className="brief-context">
        {!grid && <span className="attention-reason">{reason}</span>}
        {temporary ? (
          <button type="button" className="plain brief-link" onClick={() => setPreview("")}>
            <Icon name="chevron.left" size={12} />{fixed && preferred ? L("返回固定关注") : L("返回自动关注")}
          </button>
        ) : alert && (
          <button type="button" className="plain attention-alert" data-health={alert.window.health}
            title={L("临时查看 %@，不改变关注设置", title(alert))} onClick={() => setPreview(alert.key)}>
            <Icon name="bell" size={12} />
            <span>{title(alert)}</span>
            <b>{alertValue}</b>
            {others.length > 1 && <span>+{others.length - 1}</span>}
          </button>
        )}
        <button type="button" className="plain brief-link" onClick={onQuotas}>
          {L("全部额度")}<Icon name="chevron.right" size={13} />
        </button>
      </div>
    </section>
  );
}

export function LiveLimits({ limits, nowMs, onSelect }: {
  limits: Limit[]; nowMs: number; onSelect: (key: string) => void;
}) {
  return (
    <section className="live-limits">
      <header>
        <strong><HelpLabel label={limits[0]?.previousAt != null ? L("上次额度读数") : L("实时额度")}
          help={L("每行代表一个额度周期。剩余比例来自最新读数，耗尽时间按近期下降速度估算。读数不足时暂不预测。")} /></strong>
        <span>{L("点击查看近期走势")}</span>
      </header>
      {limits.map((limit) => {
        const quota = limit.window;
        return (
          <button className="live-limit-row" type="button" key={limit.key} data-health={quota.health} onClick={() => onSelect(limit.key)}>
            <b>{title(limit)}</b>
            <span className="live-meter"><i key={quotaPercent(quota.remainingPct)} style={{ width: quota.remainingPct + "%" }} /></span>
            <strong>{L("剩余 %@", quotaPercent(quota.remainingPct))}</strong>
            <span>{estimateText(limit)}</span>
            <span>{quota.reset ? resetText(quota.reset, nowMs) : "—"}</span>
            <Icon name="chevron.right" size={13} />
          </button>
        );
      })}
    </section>
  );
}

function Today({ summary, delta, onTool, onTools }: {
  summary: CardSummary; delta: number | null; onTool: (id: string) => void; onTools: () => void;
}) {
  const { localTokens, accountTokens, cost, costCny } = summary;
  const rows = topContributors(summary);
  const app = summary.cards.find(({ spec }) => spec.id === "gemini_app")?.appMessages;
  const account = !localTokens && accountTokens > 0;
  return (
    <section className="brief-today">
      <div className="brief-summary">
        <div><HelpLabel label={account ? L("今日账号用量") : L("今日本机用量")}
          help={account ? L("当前只有账号用量可用。账号统计可能包含其他设备上的使用记录。") :
            L("汇总今天在这台电脑上读到的日志。账号用量单独列出，以免重复计算。")} /></div>
        <div className="brief-total"><strong key={Fmt.human(localTokens || accountTokens)} title={Fmt.grouped(localTokens || accountTokens)}>{localTokens || accountTokens || !app ? Fmt.human(localTokens || accountTokens) : "—"}</strong> Token</div>
        {delta != null && <span className="brief-change">{delta > 0 ? L("上次查看后 +%@", Fmt.human(delta)) : L("上次查看后暂无新增")}</span>}
        {cost > 0 || costCny > 0 ? <span><HelpLabel label={L("估算成本")} help={L("成本按公开 API 单价估算，非订阅实付")} /> <b>{Fmt.nativeMoney(cost, costCny)}</b></span> : null}
        {accountTokens > 0 && localTokens > 0 && <span>{L("账号级 Token")}　{Fmt.human(accountTokens)}</span>}
        <button type="button" className="plain brief-link brief-analysis" onClick={() => void openMainWindow("today", "dashboard")}>
          {L("今日分析")}<Icon name="arrow.up.right" size={12} />
        </button>
      </div>
      <div className="brief-ranking">
        <header><strong>{L("主要用量来源")}</strong><button type="button" className="plain brief-link" onClick={onTools}>
          {L("全部工具")}<Icon name="chevron.right" size={13} /></button></header>
        {rows.length === 0 && !app && <span>{L("此时间范围内暂无用量")}</span>}
        {rows.map(({ spec, share, tokens, metric, geminiSource }) => {
          const name = typeof spec.name === "function" ? spec.name() : spec.name;
          return (
            <button type="button" className="brief-rank" key={spec.id} onClick={() => onTool(spec.id)} title={L("查看工具详情")}>
              <b title={name}>{spec.id === "gemini" ? geminiSource : name}</b>
              <span className="brief-track"><i style={{ background: rgba(spec.tint), width: share + "%" }} /></span>
              <span>{usagePercent(share)}</span><span>{Fmt.human(tokens)}</span>
              <small>{metric?.tps ? Fmt.tps(metric.tps) : "—"}</small>
              <Icon name="chevron.right" size={12} />
            </button>
          );
        })}
        {app && <button type="button" className="brief-app" onClick={() => onTool("gemini_app")}>
          <b>Gemini App</b><span>{L("%@ 会话 · %@ 条发送 · %@ 条回复", app.sessions, app.sent, app.replies)}</span>
          <Icon name="chevron.right" size={12} />
        </button>}
      </div>
    </section>
  );
}

function Comparison({ today, yesterday }: { today: number; yesterday: number }) {
  const max = Math.max(today, yesterday, 1);
  return (
    <section className="brief-compare">
      <header><strong>{L("用量对比")}</strong>
        {yesterday > 0 && <span>{L("已达到昨日全天的 %@", usagePercent(today / yesterday * 100))}</span>}
      </header>
      {[today, yesterday].map((value, index) => (
        <div key={index}>
          <span>{index === 0 ? L("今日至今") : L("昨日全天")}</span>
          <span className="brief-track">{value > 0 && <i style={{ width: value / max * 100 + "%" }} />}</span>
          <b>{value ? Fmt.human(value) : L("暂无数据")}</b>
        </div>
      ))}
    </section>
  );
}

export function QuickBrief({ recovery, preference, activity, yesterday, limits, initialKey, nowMs, summary, delta, onTool, onTools, onQuotas }: {
  recovery: Recovery | null; preference: AttentionChoice | null;
  activity: Activity | null; yesterday: number | null; limits: Limit[]; initialKey: string; nowMs: number; summary: CardSummary;
  delta: number | null; onTool: (id: string) => void; onTools: () => void; onQuotas: () => void;
}) {
  return (
    <div className="quick-brief">
      {yesterday != null && (summary.localTokens || summary.accountTokens) > 0 &&
        <Comparison today={summary.localTokens || summary.accountTokens} yesterday={yesterday} />}
      {preference && <QuotaSpotlight recovery={recovery} preference={preference} activity={activity} initialKey={initialKey} limits={limits} nowMs={nowMs} onQuotas={onQuotas} />}
      {summary.cards.length > 0 && <Today summary={summary} delta={delta} onTool={onTool} onTools={onTools} />}
    </div>
  );
}
