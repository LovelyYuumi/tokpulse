import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CARDS } from "../cards/registry";
import { inTauri } from "../lib/collector";
import * as Fmt from "../lib/fmt";
import { currentLanguage, L } from "../lib/i18n";
import { saveAnnualPoster } from "../lib/native";
import { writePNG } from "../lib/pngClipboard";
import { usePrefsVersion } from "../lib/prefs";
import { Icon } from "../ui/Icon";
import { Picker } from "../ui/Picker";
import { rgba } from "../ui/theme";
import { annualDays, annualStats, annualToolRanking, annualYoYDelta, type AnnualStats } from "./dashboard/insights";
import { drawPoster } from "./dashboard/poster";
import { ReportState } from "./dashboard/ReportState";
import { loadYearDashboard, useDashboard } from "./dashboard/repository";
import type { DashboardPayload } from "./dashboard/types";

const CARD_META = new Map(CARDS.map((card) => [card.id, card]));

function toolMeta(id: string): { label: string; color: string } {
  const key = id === "workbuddy_ai" ? "workbuddy-ai"
    : id === "codex_reserve" ? "codex"
    : id === "qoder_ide" ? "qoder"
    : id;
  const spec = CARD_META.get(key);
  if (spec) {
    const label = typeof spec.name === "function" ? spec.name() : spec.name;
    return { label: id === "codex_reserve" ? `${label} Reserve` : label, color: rgba(spec.tint) };
  }
  return { label: id, color: "var(--accent)" };
}

function formatSpendLabel(payload: DashboardPayload | null): string | null {
  const w = payload?.wrapped;
  if (!w) return null;
  const parts: string[] = [];
  if (w.total_cost > 0) parts.push(`$${w.total_cost.toFixed(w.total_cost >= 100 ? 0 : 2)}`);
  if (w.cost_cny != null && w.cost_cny > 0) parts.push(`¥${w.cost_cny.toFixed(w.cost_cny >= 100 ? 0 : 2)}`);
  if (!parts.length) return null;
  return L("估算费用：%@", parts.join(" + "));
}

function YearView({
  stats,
  yearPayload,
  isCurrentYear,
}: {
  stats: AnnualStats;
  yearPayload: DashboardPayload | null;
  isCurrentYear: boolean;
}) {
  const poster = useRef<HTMLCanvasElement>(null);
  const [copy, setCopy] = useState<"ready" | "busy" | "done" | "error">("ready");
  const [saveState, setSaveState] = useState<{ kind: "ready" | "busy" | "done" | "error"; name?: string }>({ kind: "ready" });
  const [includeSpend, setIncludeSpend] = useState(false);
  const lang = currentLanguage();
  const spendLabel = includeSpend ? formatSpendLabel(yearPayload) : null;
  const ranking = useMemo(() => annualToolRanking(yearPayload, 6), [yearPayload]);
  const yoy = useMemo(
    () => annualYoYDelta(stats.total, yearPayload?.story?.previous_year, isCurrentYear),
    [stats.total, yearPayload?.story?.previous_year, isCurrentYear],
  );

  useLayoutEffect(() => {
    const canvas = poster.current!;
    const draw = () => drawPoster(canvas, stats, { spendLabel });
    draw();
    const observer = new MutationObserver(draw);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-palette"] });
    return () => observer.disconnect();
  }, [stats, lang, spendLabel]);

  useEffect(() => {
    if (copy !== "done") return;
    const timer = window.setTimeout(() => setCopy("ready"), 2200);
    return () => window.clearTimeout(timer);
  }, [copy]);

  useEffect(() => {
    if (saveState.kind !== "done") return;
    const timer = window.setTimeout(() => setSaveState({ kind: "ready" }), 4000);
    return () => window.clearTimeout(timer);
  }, [saveState.kind]);

  async function toPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG encoding failed"))), "image/png"),
    );
  }

  async function copyPoster() {
    const canvas = poster.current;
    if (!canvas || copy === "busy") return;
    setCopy("busy");
    const ok = await writePNG(() => toPngBlob(canvas));
    setCopy(ok ? "done" : "error");
  }

  async function savePoster() {
    const canvas = poster.current;
    if (!canvas || saveState.kind === "busy") return;
    setSaveState({ kind: "busy" });
    try {
      const blob = await toPngBlob(canvas);
      if (inTauri) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const saved = await saveAnnualPoster(stats.year, bytes);
        if (!saved) {
          setSaveState({ kind: "error" });
          return;
        }
        const fileName = saved.split(/[\\/]/).pop() ?? saved;
        setSaveState({ kind: "done", name: fileName });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const name = `TokPulse-Annual-${stats.year}.png`;
        a.href = url;
        a.download = name;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setSaveState({ kind: "done", name });
      }
    } catch {
      setSaveState({ kind: "error" });
    }
  }

  const maxMonth = Math.max(...stats.months, 1);
  const month = stats.months.indexOf(Math.max(...stats.months));
  const week = stats.week.indexOf(Math.max(...stats.week));
  const dayName = new Intl.DateTimeFormat(lang, { weekday: "long" }).format(new Date(2024, 0, 1 + week));
  const monthName = new Intl.DateTimeFormat(lang, { month: "long" }).format(new Date(stats.year, month, 1));
  const hasSpend = Boolean(formatSpendLabel(yearPayload));

  return (
    <div className="annual-layout">
      <canvas className="annual-poster" width={1080} height={1350} ref={poster} role="img"
        aria-label={L("%@ 年累计 %@ Token，活跃 %@ 天，最长连续 %@ 天", stats.year, Fmt.grouped(stats.total), stats.active, stats.streak)} />
      <aside className="annual-detail">
        <div className="annual-section-head">
          <h2>{L("每月用量")}</h2>
          {yoy && (
            <span className="annual-yoy" data-positive={yoy.percent >= 0}>
              {yoy.percent >= 0
                ? L("较 %@ 年 +%@%%", yoy.year, yoy.percent)
                : L("较 %@ 年 %@%%", yoy.year, yoy.percent)}
            </span>
          )}
        </div>
        <div className="month-bars">
          {stats.months.map((value, index) => (
            <div key={index} title={`${stats.year}-${String(index + 1).padStart(2, "0")}   ${Fmt.grouped(value)} Token`}>
              <span><i style={{ height: `${value / maxMonth * 100}%` }} data-peak={index === month} /></span>
              {index + 1}
            </div>
          ))}
        </div>
        <dl>
          <div><dt>{L("最活跃月份")}</dt><dd>{monthName}　{Fmt.human(stats.months[month] ?? 0)}</dd></div>
          <div><dt>{L("用量峰值日")}</dt><dd>{stats.peakDate.slice(5)}　{Fmt.human(stats.peakTokens)}</dd></div>
          <div><dt>{L("用量最多的星期")}</dt><dd>{dayName}</dd></div>
          <div><dt>{L("活跃日均 Token")}</dt><dd>{Fmt.human(stats.active > 0 ? stats.total / stats.active : 0)}</dd></div>
        </dl>
        {ranking.length > 0 && (
          <div className="annual-tools">
            <h2>{L("年度工具排行")}</h2>
            {ranking.map((row) => {
              const meta = toolMeta(row.id);
              return (
                <div key={row.id} className="annual-tool-row">
                  <div className="annual-tool-meta">
                    <span className="annual-tool-dot" style={{ background: meta.color }} />
                    <span className="annual-tool-name">{meta.label}</span>
                    <b>{Fmt.human(row.tokens)}</b>
                    <span className="annual-tool-pct">{row.share}%</span>
                  </div>
                  <div className="annual-tool-track">
                    <i style={{ width: `${Math.max(row.share, 2)}%`, background: meta.color }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="report-note">{L("每根彩线代表一天，顺时针从 1 月开始。线越长，当天用量越高。空白表示没有用量记录。")}</p>
        {hasSpend && (
          <label className="annual-privacy-toggle">
            <input type="checkbox" checked={includeSpend} onChange={(e) => setIncludeSpend(e.target.checked)} />
            <span>{L("在海报中显示估算费用")}</span>
          </label>
        )}
        <div className="annual-actions">
          <button type="button" className="copy-poster" disabled={copy === "busy"} onClick={() => void copyPoster()}>
            <Icon name={copy === "done" ? "checkmark" : "photo.on.rectangle"} size={16} />
            {copy === "busy" ? L("生成中…") : copy === "done" ? L("已复制图片") : L("复制年报图片")}
          </button>
          <button type="button" className="save-poster" disabled={saveState.kind === "busy"} onClick={() => void savePoster()}>
            <Icon name={saveState.kind === "done" ? "checkmark" : "download"} size={16} />
            {saveState.kind === "busy" ? L("保存中…") : saveState.kind === "done" ? L("已保存") : L("保存 PNG 图片")}
          </button>
        </div>
        <span role="status" className="report-note">
          {saveState.kind === "done" && saveState.name
            ? L("已保存至下载文件夹：%@", saveState.name)
            : saveState.kind === "error"
              ? L("保存失败，请检查下载目录权限后重试。")
              : copy === "error"
                ? L("复制失败，请检查剪贴板权限后重试。")
                : includeSpend
                  ? L("图片仅含日期、用量与估算费用，不含账号或项目名。")
                  : L("图片仅含日期和用量统计，不含账号、项目名或费用。")}
        </span>
      </aside>
    </div>
  );
}

export default function AnnualPage() {
  usePrefsVersion();
  const { base, failed, retry } = useDashboard("all");
  const [selected, setSelected] = useState<number | null>(null);
  const [yearPayload, setYearPayload] = useState<{ year: number; data: DashboardPayload } | null>(null);
  const [yearLoading, setYearLoading] = useState(false);
  const date = new Date();
  const currentYear = date.getFullYear();
  const today = [currentYear, String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  const years = useMemo(() => (base ? annualDays(base, today) : new Map<number, number[]>()), [base, today]);
  const options = useMemo(() => {
    const merged = new Set<number>(years.keys());
    for (const y of base?.wrapped_years ?? []) {
      if (Number.isInteger(y) && y >= 2020 && y <= currentYear) merged.add(y);
    }
    return [...merged].sort((a, b) => b - a);
  }, [years, base?.wrapped_years, currentYear]);
  const year: number | undefined = selected != null && options.includes(selected) ? selected : options[0];

  useEffect(() => {
    if (year == null) return;
    let cancelled = false;
    setYearLoading(true);
    loadYearDashboard(year)
      .then((data) => {
        if (!cancelled) setYearPayload({ year, data });
      })
      .catch(() => {
        // Fall back gracefully to `base` daily records if year fetch fails.
      })
      .finally(() => {
        if (!cancelled) setYearLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [year]);

  const activeYearPayload = year != null && yearPayload?.year === year ? yearPayload.data : null;
  const stats = useMemo(() => {
    if (year == null) return null;
    if (activeYearPayload) {
      const exact = annualDays(activeYearPayload, today).get(year);
      if (exact) return annualStats(year, exact);
    }
    const fallback = years.get(year);
    return fallback ? annualStats(year, fallback) : null;
  }, [year, activeYearPayload, years, today]);

  return (
    <section className="report-page">
      <header className="report-head">
        <h1>{L("全年用量")}</h1>
        {stats && year != null && <Picker<number> label={L("报告年份")} value={year} onChange={setSelected}
          options={options.map((value) => ({ value, label: String(value) }))} />}
      </header>
      <ReportState ready={!!base} failed={failed} retry={retry} />
      {stats && year != null && <YearView key={year} stats={stats} yearPayload={activeYearPayload} isCurrentYear={year === currentYear} />}
      {yearLoading && !stats && (
        <div className="page-loading" role="status">
          <span className="spinner" />
          <span>{L("加载中…")}</span>
        </div>
      )}
      {base && !stats && !yearLoading && <p className="page-loading">{L("还没有可用的每日 Token 记录。采集到用量后会自动生成年报。")}</p>}
    </section>
  );
}
