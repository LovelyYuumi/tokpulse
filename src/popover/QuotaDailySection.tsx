// 弹层直接渲染 panel 随快照发布的每日额度摘要。
import { useId, useState } from "react";
import { L } from "../lib/i18n";
import { usePrefsVersion } from "../lib/prefs";
import { useUsageStore } from "../lib/store";
import { openMainWindow } from "../lib/surface";
import { isToday, mmdd } from "../pages/quotaHistory/chartKit";
import {
  WINDOW_CLAUDE_WEEK,
  type QuotaDailyConsumption,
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

function formatConsumption(row: QuotaDailyConsumption): string {
  if (row.consumed === 0) return L("未见下降");
  const value = row.consumed < 0.1 ? "<0.1%" : `${row.consumed.toFixed(1)}%`;
  return row.isComplete ? value : L("约 %@", value);
}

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
  const drawerId = useId();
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
        aria-controls={drawerId}
        onClick={() => setOpen(current => !current)}
      >
        <span className="pop-daily-dot" style={{ background: rgba(tint, 0.95) }} aria-hidden="true" />
        <span className="pop-daily-name">{summary.tool}</span>
        <span className="pop-daily-today" style={{ color: today && today.consumed > 0 ? rgba(tint) : undefined }}>
          {today ? L("今日：%@", formatConsumption(today)) : L("今日无快照")}
        </span>
        <span className="pop-daily-bars" aria-hidden="true">
          {bars.map(row => (
            <span
              key={row.id}
              className="pop-daily-bar"
              style={{
                height: `${Math.max(8, (row.consumed / largest) * 100)}%`,
                background: row.consumed > 0 ? rgba(tint, isToday(row.dayStart) ? 0.95 : 0.45) : undefined,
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

      {open ? (
        <div className="pop-daily-drawer" id={drawerId}>
          {summary.windows.length > 1 && (
            <select
              className="pop-daily-window"
              aria-label={L("额度窗口")}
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
                <span className="pop-daily-day-track" aria-hidden="true">
                  {row.consumed > 0 && (
                    <span
                      className="pop-daily-day-fill"
                      style={{
                        width: `${Math.max(2, (row.consumed / largest) * 100)}%`,
                        background: rgba(tint, 0.85),
                        opacity: row.isComplete ? 1 : 0.45,
                      }}
                    />
                  )}
                </span>
                <span className="pop-daily-day-pct">{formatConsumption(row)}</span>
                {row.refills > 0 && <span className="pop-daily-day-refill">{L("回升 ×%@", row.refills)}</span>}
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
      ) : (
        <div id={drawerId} hidden />
      )}
    </div>
  );
}

export function QuotaDailySection() {
  const methodId = useId();
  usePrefsVersion();
  const { quotaDaily } = useUsageStore();
  const tools = (quotaDaily?.tools ?? []).filter(summary => quotaToolEnabled(summary.tool));
  if (tools.length === 0) {
    return (
      <div className="pop-empty">
        <Icon name="clock" size={23} />
        <strong>{L("暂无额度快照")}</strong>
        <p>{L("采集到额度快照后，这里会显示每日变化。")}</p>
      </div>
    );
  }
  return (
    <section className="pop-daily" aria-label={L("每日额度消耗")} aria-describedby={methodId}>
      <div className="pop-daily-head">
        <span className="pop-daily-title">{L("每日额度消耗")}</span>
        <span className="pop-daily-hint">{L("近 7 天")}</span>
      </div>
      <div className="pop-daily-method" id={methodId}>
        {L("按相邻快照间的额度下降估算。未见下降不代表没有使用；仅统计至少 10 个百分点的回升。")}
      </div>
      {tools.map(summary => (
        <ToolRow key={summary.tool} summary={summary} />
      ))}
    </section>
  );
}