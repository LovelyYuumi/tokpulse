// 弹层「每日额度消耗」区块：panel 随快照发布的现成百分比，零计算直接渲染。
// 收起态每工具一行（今日消耗 % + 7 天迷你柱），展开看剩余走势 sparkline 与逐日明细。
import { useState } from "react";
import { L } from "../lib/i18n";
import { usePrefsVersion } from "../lib/prefs";
import { useUsageStore } from "../lib/store";
import { openMainWindow } from "../lib/surface";
import { isToday, mmdd } from "../pages/quotaHistory/chartKit";
import {
  WINDOW_CLAUDE_WEEK,
  type QuotaDailyToolSummary,
  type QuotaDailyWindowSummary,
  type QuotaHistoryTool,
} from "../pages/quotaHistory/projection";
import { quotaToolEnabled } from "../pages/quotaHistory/toolSelection";
import { Icon } from "../ui/Icon";
import { rgba, Theme, type RGB } from "../ui/theme";

function toolTint(tool: QuotaHistoryTool): RGB {
  return tool === "Antigravity" ? Theme.gemini : tool === "Claude Code" ? Theme.claude : Theme.codex;
}

const percent1 = (value: number) => `${value.toFixed(1)}%`;

/** 各工具默认看的窗口与主面板「每天用了多少额度」一致：Codex 周、Claude 周·全部、Antigravity 第一个有数据的。 */
function defaultWindow(summary: QuotaDailyToolSummary): QuotaDailyWindowSummary {
  if (summary.tool === "Claude Code") {
    return summary.windows.find(w => w.window === WINDOW_CLAUDE_WEEK) ?? summary.windows[0];
  }
  return summary.windows[0];
}

function Sparkline({ spark, tint }: { spark: QuotaDailyWindowSummary["spark"]; tint: RGB }) {
  // 只有一个采样点时画不出走势，不占位
  if (spark.length < 2) return null;
  const first = spark[0].t;
  const last = spark[spark.length - 1].t;
  const span = Math.max(last - first, 1);
  const x = (t: number) => ((t - first) / span) * 100;
  const y = (v: number) => 30 - (Math.min(Math.max(v, 0), 100) / 100) * 28;
  // 阶梯线：剩余快照是离散读数，水平段保持到下一个点再跳变
  const path = spark
    .map((point, i) => {
      const px = x(point.t).toFixed(2);
      const py = y(point.v).toFixed(2);
      return i === 0 ? `M${px},${py}` : `H${px}V${py}`;
    })
    .join("");
  const area = `${path}V30H${x(first).toFixed(2)}Z`;
  return (
    <div className="pop-daily-spark">
      <svg viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
        <path d={area} fill={rgba(tint, 0.12)} />
        <path d={path} fill="none" stroke={rgba(tint, 0.9)} strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="pop-daily-spark-axis">
        <span>{mmdd(first)}</span>
        <span>{L("7 天剩余走势")}</span>
        <span>{mmdd(last)}</span>
      </div>
    </div>
  );
}

function ToolRow({ summary }: { summary: QuotaDailyToolSummary }) {
  const [open, setOpen] = useState(false);
  const [windowOverride, setWindowOverride] = useState<string | null>(null);
  const tint = toolTint(summary.tool);
  const selected =
    summary.windows.find(w => w.window === windowOverride) ?? defaultWindow(summary);
  const today = selected.days.find(row => isToday(row.dayStart));
  // 迷你柱：旧 → 新，今天最右；高度按 7 天里的最大消耗归一
  const bars = [...selected.days].slice(0, 7).reverse();
  const largest = Math.max(...bars.map(row => row.consumed), 0.1);

  return (
    <div className="pop-daily-tool">
      <button
        type="button"
        className="pop-daily-row"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="pop-daily-dot" style={{ background: rgba(tint, 0.95) }} aria-hidden="true" />
        <span className="pop-daily-name">{summary.tool}</span>
        <span className="pop-daily-today" style={{ color: today && today.consumed > 0 ? rgba(tint) : undefined }}>
          {today ? L("今日 %@", today.consumed > 0 ? `−${percent1(today.consumed)}` : percent1(0)) : L("今日 %@", "—")}
        </span>
        <span className="pop-daily-bars" aria-hidden="true">
          {bars.map(row => (
            <span
              key={row.id}
              className="pop-daily-bar"
              style={{
                height: `${Math.max(8, (row.consumed / largest) * 100)}%`,
                background: rgba(tint, isToday(row.dayStart) ? 0.95 : 0.45),
                opacity: row.isComplete ? 1 : 0.55,
              }}
            />
          ))}
        </span>
        <Icon
          name="chevron.right"
          size={10}
          style={{ color: "var(--text-tertiary)", transform: open ? "rotate(90deg)" : "none", transition: "transform 0.16s ease", flex: "none" }}
        />
      </button>

      {open && (
        <div className="pop-daily-drawer">
          {summary.windows.length > 1 && (
            <select
              className="pop-daily-window"
              aria-label={summary.tool}
              value={selected.window}
              onChange={event => setWindowOverride(event.target.value)}
            >
              {summary.windows.map(w => (
                <option key={w.window} value={w.window}>{L(w.window)}</option>
              ))}
            </select>
          )}
          <Sparkline spark={selected.spark} tint={tint} />
          {selected.days.length === 0 ? (
            <span className="pop-daily-empty">{L("暂无额度快照")}</span>
          ) : (
            selected.days.map(row => (
              <div key={row.id} className="pop-daily-day">
                <span className="pop-daily-day-label">{isToday(row.dayStart) ? L("今天") : mmdd(row.dayStart)}</span>
                <span className="pop-daily-day-track">
                  <span
                    className="pop-daily-day-fill"
                    style={{
                      width: `${Math.max(2, (row.consumed / largest) * 100)}%`,
                      background: rgba(tint, 0.85),
                      opacity: row.isComplete ? 1 : 0.45,
                    }}
                  />
                </span>
                <span className="pop-daily-day-pct">
                  {row.isComplete ? percent1(row.consumed) : L("约 %@", percent1(row.consumed))}
                </span>
                {row.refills > 0 && <span className="pop-daily-day-refill">{L("回满 ×%@", row.refills)}</span>}
              </div>
            ))
          )}
          <button
            type="button"
            className="pop-daily-link"
            onClick={() => void openMainWindow("today", "quotaHistory")}
          >
            <span>{L("查看完整曲线")}</span>
            <Icon name="arrow.up.right" size={9} />
          </button>
        </div>
      )}
    </div>
  );
}

export function QuotaDailySection() {
  usePrefsVersion();
  const { quotaDaily } = useUsageStore();
  // 「工具与额度」里关掉的工具不出现；没有摘要（旧 panel / 还没采到）整块隐藏
  const tools = (quotaDaily?.tools ?? []).filter(summary => quotaToolEnabled(summary.tool));
  if (tools.length === 0) return null;
  return (
    <section className="pop-daily" aria-label={L("每日额度消耗")}>
      <div className="pop-daily-head">
        <span className="pop-daily-title">{L("每日额度消耗")}</span>
        <span className="pop-daily-hint">{L("近 7 天")}</span>
      </div>
      {tools.map(summary => (
        <ToolRow key={summary.tool} summary={summary} />
      ))}
    </section>
  );
}