import { Picker } from "../ui/Picker";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as Fmt from "../lib/fmt";
import { currentLanguage, L } from "../lib/i18n";
import { writePNG } from "../lib/pngClipboard";
import { usePrefsVersion } from "../lib/prefs";
import { Icon } from "../ui/Icon";
import { annualDays, annualStats, type AnnualStats } from "./dashboard/insights";
import { drawPoster } from "./dashboard/poster";
import { ReportState } from "./dashboard/ReportState";
import { useDashboard } from "./dashboard/repository";

function YearView({ stats }: { stats: AnnualStats }) {
  const poster = useRef<HTMLCanvasElement>(null);
  const [copy, setCopy] = useState<"ready" | "busy" | "done" | "error">("ready");
  const lang = currentLanguage();
  useLayoutEffect(() => {
    const canvas = poster.current!;
    const draw = () => drawPoster(canvas, stats);
    draw();
    const observer = new MutationObserver(draw);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-palette"] });
    return () => observer.disconnect();
  }, [stats, lang]);
  useEffect(() => {
    if (copy !== "done") return;
    const timer = window.setTimeout(() => setCopy("ready"), 2200);
    return () => window.clearTimeout(timer);
  }, [copy]);

  async function copyPoster() {
    const canvas = poster.current;
    if (!canvas || copy === "busy") return;
    setCopy("busy");
    const ok = await writePNG(() => new Promise((resolve, reject) =>
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png")));
    setCopy(ok ? "done" : "error");
  }

  const maxMonth = Math.max(...stats.months);
  const month = stats.months.indexOf(maxMonth);
  const week = stats.week.indexOf(Math.max(...stats.week));
  const dayName = new Intl.DateTimeFormat(lang, { weekday: "long" }).format(new Date(2024, 0, 1 + week));
  const monthName = new Intl.DateTimeFormat(lang, { month: "long" }).format(new Date(stats.year, month, 1));
  return (
    <div className="annual-layout">
      <canvas className="annual-poster" width={1080} height={1350} ref={poster} role="img"
        aria-label={L("%@ 年累计 %@ Token，活跃 %@ 天，最长连续 %@ 天", stats.year, Fmt.grouped(stats.total), stats.active, stats.streak)} />
      <aside className="annual-detail">
        <h2>{L("每月用量")}</h2>
        <div className="month-bars">
          {stats.months.map((value, index) => (
            <div key={index} title={`${stats.year}-${String(index + 1).padStart(2, "0")}   ${Fmt.grouped(value)} Token`}>
              <span><i style={{ height: `${value / maxMonth * 100}%` }} data-peak={index === month} /></span>
              {index + 1}
            </div>
          ))}
        </div>
        <dl>
          <div><dt>{L("最活跃月份")}</dt><dd>{monthName}　{Fmt.human(maxMonth)}</dd></div>
          <div><dt>{L("用量峰值日")}</dt><dd>{stats.peakDate.slice(5)}　{Fmt.human(stats.peakTokens)}</dd></div>
          <div><dt>{L("用量最多的星期")}</dt><dd>{dayName}</dd></div>
          <div><dt>{L("活跃日均 Token")}</dt><dd>{Fmt.human(stats.total / stats.active)}</dd></div>
        </dl>
        <p className="report-note">{L("每根彩线代表一天，顺时针从 1 月开始。线越长，当天用量越高。空白表示没有用量记录。")}</p>
        <button className="copy-poster" disabled={copy === "busy"} onClick={() => void copyPoster()}>
          <Icon name={copy === "done" ? "checkmark" : "photo.on.rectangle"} size={16} />
          {copy === "busy" ? L("生成中…") : copy === "done" ? L("已复制图片") : L("复制年报图片")}
        </button>
        <span role="status" className="report-note">
          {copy === "error" ? L("复制失败，请检查剪贴板权限后重试。") : L("图片仅含日期和用量统计，不含账号、项目名或费用。")}
        </span>
      </aside>
    </div>
  );
}

export default function AnnualPage() {
  usePrefsVersion();
  const { base, failed, retry } = useDashboard("all");
  const [selected, setSelected] = useState<number | null>(null);
  const date = new Date();
  const today = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  const years = useMemo(() => base ? annualDays(base, today) : new Map<number, number[]>(), [base, today]);
  const options = [...years.keys()].sort((a, b) => b - a);
  const year = selected != null && years.has(selected) ? selected : options[0];
  const stats = useMemo(() => year ? annualStats(year, years.get(year)!) : null, [year, years]);
  return (
    <section className="report-page">
      <header className="report-head">
        <h1>{L("全年用量")}</h1>
        {stats && <Picker<number> label={L("报告年份")} value={year} onChange={setSelected}
          options={options.map((value) => ({ value, label: String(value) }))} />}
      </header>
      <ReportState ready={!!base} failed={failed} retry={retry} />
      {stats && <YearView key={year} stats={stats} />}
      {base && !stats && <p className="page-loading">{L("还没有可用的每日 Token 记录。采集到用量后会自动生成年报。")}</p>}
    </section>
  );
}
