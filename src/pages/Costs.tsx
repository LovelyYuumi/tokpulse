import { Picker } from "../ui/Picker";
import { useMemo, useState } from "react";
import { CARDS } from "../cards/registry";
import * as Fmt from "../lib/fmt";
import { data, L } from "../lib/i18n";
import { usePref, usePrefsVersion } from "../lib/prefs";
import { privacyMaskEnabled } from "../lib/privacyMask";
import { HelpLabel } from "../ui/Tooltip";
import { Icon } from "../ui/Icon";
import { amount, costInsights, dayLeaders, type Currency } from "./dashboard/insights";
import { useDashboard } from "./dashboard/repository";
import { ReportState } from "./dashboard/ReportState";
import { type DashboardPayload, type WrappedPeriod, type WrappedProject, type ModelCost } from "./dashboard/types";

function toolLabel(key: string) {
  if (key === "codex_reserve") return "Codex Reserve";
  const name = CARDS.find((card) => card.id.replace(/-/g, "_") === key)?.name;
  return typeof name === "function" ? name() : name ?? key;
}

function money(value: number, currency: Currency) {
  return currency === "USD" ? Fmt.nativeMoney(value) : value ? Fmt.nativeMoney(0, value) : "¥0.00";
}

function Ranking({ rows, currency, projects = false }: { rows: (WrappedProject | ModelCost)[]; currency: Currency; projects?: boolean }) {
  const [hidden, setHidden] = usePref("hideProjects", false);
  const masked = projects && (hidden || privacyMaskEnabled());
  const peak = rows.length ? amount(rows[0], currency) : 0;
  return (
    <section className="cost-ranking">
      <header>
        <h2>{projects ? L("项目成本") : L("模型成本")}</h2>
        {projects && <button className="circle-button" aria-pressed={masked} aria-label={L("隐藏项目名")}
          disabled={privacyMaskEnabled()} onClick={() => setHidden(!hidden)}><Icon name={masked ? "eye.off" : "eye"} /></button>}
      </header>
      {!rows.length && <p>{L("没有可归属的成本记录")}</p>}
      {rows.map((row, index) => {
        const value = amount(row, currency);
        const name = masked ? L("项目 %@", index + 1) : projects ? row.name : data(row.name);
        return <div className="cost-rank" key={index}>
          <span title={name}>{name}</span>
          <b>{money(value, currency)}</b>
          <div><i style={{ width: `${value / peak * 100}%` }} /></div>
        </div>;
      })}
    </section>
  );
}

function Breakdown({ payload, currency }: { payload: DashboardPayload; currency: Currency }) {
  const [picked, setPicked] = useState("");
  const { days, spikes, average, total, models, projects } = useMemo(() => costInsights(payload, currency), [payload, currency]);
  const [older, setOlder] = useState(0);
  const end = Math.max(1, days.length - older);
  const visible = days.slice(Math.max(0, end - 28), end);
  const max = visible.reduce((n, d) => Math.max(n, d.cost), 0);
  const current = visible.find((d) => d.day.date === picked) ?? [...visible].reverse().find((d) => d.spike) ?? visible[visible.length - 1];
  const leaders = current ? dayLeaders(current.day, currency) : [];
  const go = (offset: number) => { setOlder(offset); setPicked(""); };
  const jumpToSpike = (date: string) => {
    const index = days.findIndex((d) => d.day.date === date);
    if (index < 0) return;
    setOlder(Math.floor((days.length - index - 1) / 28) * 28);
    setPicked(date);
  };
  if (!total && !average && !models.length && !projects.length) return <div className="page-loading">{L("此时间范围内没有 %@ 成本记录", currency)}</div>;
  return (
    <>
      <section className="cost-chart">
        <dl className="cost-metrics">
          <div><dt><HelpLabel label={L("估算成本")} help={L("成本按公开 API 单价估算，非订阅实付")} /></dt><dd>{money(total, currency)}</dd></div>
          <div><dt><HelpLabel label={L("计费日均值")} help={L("只对所选币种下成本大于零的日期求平均。没有费用的日子不参与计算。")} /></dt><dd>{money(average, currency)}</dd></div>
          <div><dt><HelpLabel label={L("成本突增日")} help={L("当日成本达到此前最多 7 个计费日中位数的两倍，就标记为突增。至少需要 3 个历史计费日。")} /></dt><dd>{days.some((d) => d.median != null) ? spikes.length : "—"}</dd></div>
        </dl>
        {current && <>
          <header>
            <h2>{L("每日成本")}</h2>
            {spikes.length > 0 && (
              <Picker label={L("定位突增日")} className="spike-picker" value={current.spike ? current.day.date : ""}
                onChange={jumpToSpike} menuWidth={226} options={[...spikes].reverse().map(({ day, cost }) =>
                  ({ value: day.date, label: day.date + "　" + money(cost, currency) }))} />
            )}
            {days.length > 28 && <span>{visible[0].day.date} – {visible[visible.length - 1].day.date}</span>}
            {days.length > 28 && <>
              <button className="circle-button" aria-label={L("更早的记录")} disabled={end <= 28} onClick={() => go(older + 28)}><Icon name="chevron.left" /></button>
              <button className="circle-button" aria-label={L("更新的记录")} disabled={!older} onClick={() => go(older - 28)}><Icon name="chevron.right" /></button>
            </>}
          </header>
          <div className="cost-bars" data-count={visible.length}>
            {visible.map(({ day, cost, spike }, index) => {
              const label = `${day.date}  ${money(cost, currency)} ${spike ? L("成本突增") : ""}`;
              return <button key={day.date} title={label} aria-label={label} aria-pressed={day === current.day}
                onClick={() => setPicked(day.date)} data-spike={spike}>
                <i style={{ height: max ? `${cost / max * 100}%` : 0 }} />
                {(index === 0 || index === visible.length - 1 ||
                  (index % Math.ceil(visible.length / 5) === 0 && visible.length - index > Math.ceil(visible.length / 10))) &&
                  <span aria-hidden="true">{day.date.slice(5)}</span>}
              </button>;
            })}
          </div>
          <div className="cost-detail" aria-live="polite">
            <b>{current.day.date}　{money(current.cost, currency)}</b>
            {current.spike && <strong>{L("成本突增")}</strong>}
            <span>{current.median ? L("此前计费日中位数 %@，当日为 %@ 倍", money(current.median, currency), (current.cost / current.median).toFixed(1)) : L("至少需要 3 个历史计费日才能比较")}</span>
            {leaders.length > 0 && <span>{L("主要来源")}　{leaders.slice(0, 3).map(([tool, cost]) => `${toolLabel(tool)} ${money(cost, currency)}`).join(" / ")}</span>}
          </div>
        </>}
      </section>
      <div className="rankings">
        <Ranking rows={models} currency={currency} />
        <Ranking rows={projects} currency={currency} projects />
      </div>
      <p className="report-note">{L("按公开单价估算，两种货币分开统计。柱形按有记录的日期排列，橙色表示达到本时段此前最多 7 个计费日中位数的两倍。排行仅含可归属的记录，最多显示 8 项。")}</p>
    </>
  );
}

export default function CostsPage({ period }: { period: WrappedPeriod }) {
  usePrefsVersion();
  const [choice, setChoice] = useState<Currency | null>(null);
  const { base, failed, retry } = useDashboard(period);
  const currency = choice ?? (base?.wrapped.cost_cny && !base.wrapped.total_cost ? "CNY" : "USD");
  return (
    <div className="report-page">
      <header className="report-head">
        <h1>{L("成本明细")}</h1>
        <div className="view-switch" role="group" aria-label={L("计价货币")}>
          {(["USD", "CNY"] as const).map((c) => <button key={c} className={`view-switch-btn${currency === c ? " on" : ""}`}
            aria-pressed={currency === c} onClick={() => setChoice(c)}>{c}</button>)}
        </div>
      </header>
      <ReportState failed={failed} ready={!!base} retry={retry} />
      {base && <Breakdown key={period + currency} payload={base} currency={currency} />}
    </div>
  );
}
