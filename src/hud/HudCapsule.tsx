import { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { inTauri } from "../lib/collector";
import * as Fmt from "../lib/fmt";
import {
  DEFAULT_HUD_CONFIG,
  fetchHudState,
  hudAlertThreshold,
  hudAutoCycle,
  hudCompactMetric,
  hudCycleSeconds,
  hudOpacity,
  setHudSize,
  snapHudToEdge,
  undockHud,
  type HudConfig,
} from "../lib/hudPrefs";
import { L } from "../lib/i18n";
import { usePrefsVersion } from "../lib/prefs";
import { formatQuotaWindowLabel, formatToolQuotaHeading } from "../lib/quotaLabel";
import { useUsageStore } from "../lib/store";
import { openMainWindow } from "../lib/surface";
import { Icon } from "../ui/Icon";
import { appendPulseSample, summarizeTelemetry, type HealthLevel } from "./hudMetrics";
import "./hud.css";

const COMPACT_W = 316;
const COMPACT_H = 74;
const EXPANDED_W = 348;
const EXPANDED_H = 276;
const PEEK_SIDE_W = 28;
const PEEK_SIDE_H = 88;
const PEEK_TOP_W = 112;
const PEEK_TOP_H = 28;

function healthColor(health: HealthLevel): string {
  switch (health) {
    case "critical":
      return "#ef4444";
    case "warn":
      return "#f59e0b";
    case "healthy":
      return "#2dd4bf";
    default:
      return "#38bdf8";
  }
}

function PulseSparkline({ samples, color }: { samples: number[]; color: string }) {
  const max = Math.max(10, ...samples);
  const w = 40;
  const h = 16;
  const step = samples.length > 1 ? w / (samples.length - 1) : w;
  const pts = samples
    .map((v, i) => `${(i * step).toFixed(1)},${(h - Math.max(1.5, (v / max) * (h - 2))).toFixed(1)}`)
    .join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={{ flex: "none" }}>
      <polyline fill="none" stroke={color} strokeOpacity="0.85" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" points={pts || `0,${h - 2} ${w},${h - 2}`} />
    </svg>
  );
}

export function HudCapsule() {
  usePrefsVersion();
  const { usage, refreshing, refresh } = useUsageStore();
  const [hudCfg, setHudCfg] = useState<HudConfig>(DEFAULT_HUD_CONFIG);
  const [expanded, setExpanded] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [index, setIndex] = useState(0);
  const [pulseSamples, setPulseSamples] = useState<number[]>([0, 0, 0, 0, 0, 0]);
  const leaveTimer = useRef<number | undefined>(undefined);

  const opacity = hudOpacity();
  const threshold = hudAlertThreshold();
  const autoCycle = hudAutoCycle();
  const cycleSec = hudCycleSeconds();
  const compactMetric = hudCompactMetric();

  const summary = useMemo(() => summarizeTelemetry(usage, threshold, "today"), [usage, threshold]);
  const tools = summary.tools;
  const activeTool = tools.length ? tools[index % tools.length] : null;
  const overallHealth: HealthLevel = summary.alertTools.length
    ? "critical"
    : activeTool?.health ?? "neutral";

  useEffect(() => {
    setPulseSamples((prev) => appendPulseSample(prev, summary.activeTps));
  }, [summary.activeTps, usage]);

  useEffect(() => {
    void fetchHudState().then(setHudCfg);
    if (!inTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const off = await listen<HudConfig>("tokpulse://hud-state", (e) => {
        if (!disposed) setHudCfg(e.payload);
      });
      if (disposed) off();
      else unlisten = off;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!autoCycle || tools.length <= 1 || expanded) return;
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % tools.length);
    }, cycleSec * 1000);
    return () => window.clearInterval(id);
  }, [autoCycle, tools.length, cycleSec, expanded]);

  const isDocked = hudCfg.dock_edge !== "none";
  const isPeek = isDocked && hudCfg.auto_hide_docked && !hovered && !expanded;

  // Keep native window dimensions synced with capsule mode (compact / expanded / docked peek)
  useEffect(() => {
    if (!inTauri) return;
    if (expanded) {
      void setHudSize(true, EXPANDED_W, EXPANDED_H);
    } else if (isPeek) {
      if (hudCfg.dock_edge === "top") {
        void setHudSize(false, PEEK_TOP_W, PEEK_TOP_H);
      } else {
        void setHudSize(false, PEEK_SIDE_W, PEEK_SIDE_H);
      }
    } else {
      void setHudSize(false, COMPACT_W, COMPACT_H);
    }
  }, [expanded, isPeek, hudCfg.dock_edge]);

  const startDrag = async (e: React.MouseEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    if (!inTauri) return;
    try {
      await getCurrentWindow().startDragging();
      const snapped = await snapHudToEdge();
      if (snapped) setHudCfg(snapped);
    } catch {
      // Ignore drag cancellation
    }
  };

  const onEnter = () => {
    window.clearTimeout(leaveTimer.current);
    setHovered(true);
  };

  const onLeave = () => {
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => setHovered(false), 550);
  };

  const cycleTool = (delta: number) => {
    if (tools.length <= 1) return;
    setIndex((i) => (i + delta + tools.length) % tools.length);
  };

  const chipText = useMemo(() => {
    if (compactMetric === "speed" && summary.activeTps != null) return Fmt.tps(summary.activeTps);
    if (compactMetric === "cost") return Fmt.dollars(summary.totalTodayCost);
    return Fmt.human(summary.totalTodayTokens);
  }, [compactMetric, summary]);

  const accent = healthColor(overallHealth);

  if (isPeek) {
    const vertical = hudCfg.dock_edge === "left" || hudCfg.dock_edge === "right";
    return (
      <div className="hud-stage" onMouseEnter={onEnter} onMouseLeave={onLeave}>
        <button
          type="button"
          className={`hud-peek ${vertical ? "vertical" : "horizontal"}`}
          style={{ opacity }}
          onClick={() => setHovered(true)}
          title={L("悬停或点击展开悬浮胶囊")}
        >
          <span className={`hud-dot ${overallHealth}`} />
          <span style={{ width: vertical ? 3 : 24, height: vertical ? 24 : 3, borderRadius: 99, background: accent, opacity: 0.78 }} />
        </button>
      </div>
    );
  }

  if (expanded) {
    const expandedRows = tools.flatMap((tool) => {
      if (tool.windows.length > 0) {
        return tool.windows.map((w, idx) => ({
          key: `${tool.id}:${w.id}`,
          label: formatToolQuotaHeading(tool.name, w.label),
          tps: idx === 0 ? tool.tps : null,
          remainingPct: w.remainingPct as number | null,
          todayTokens: tool.todayTokens,
          reset: w.reset,
          health: w.health,
        }));
      }
      return [
        {
          key: tool.id,
          label: tool.name,
          tps: tool.tps,
          remainingPct: tool.remainingPct,
          todayTokens: tool.todayTokens,
          reset: tool.reset,
          health: tool.health,
        },
      ];
    });
    return (
      <div className="hud-stage" onMouseEnter={onEnter} onMouseLeave={onLeave}>
        <div className={`hud-expanded${overallHealth === "critical" ? " critical" : ""}`} style={{ opacity }}>
          <div className="hud-exp-head" onMouseDown={startDrag}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
              <span className={`hud-dot ${overallHealth}`} />
              <span style={{ fontSize: 12, fontWeight: 700 }}>TokPulse</span>
              {summary.activeTps != null && (
                <span className="hud-chip">{Fmt.tps(summary.activeTps)}</span>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <PulseSparkline samples={pulseSamples} color={accent} />
              <button type="button" className="hud-icon-btn" title={L("立即刷新")} onClick={refresh}>
                <Icon name="arrow.clockwise" size={11} />
              </button>
              <button type="button" className="hud-icon-btn" title={L("收起")} onClick={() => setExpanded(false)}>
                <Icon name="minimize" size={11} />
              </button>
            </div>
          </div>

          <div className="hud-exp-list">
            {expandedRows.length ? (
              expandedRows.map((row) => {
                const barColor = healthColor(row.health);
                const barWidth = row.remainingPct != null ? row.remainingPct : 100;
                return (
                  <div key={row.key} className="hud-exp-row">
                    <div className="hud-exp-meta">
                      <span style={{ fontWeight: 600, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {row.label}
                      </span>
                      {row.tps != null && (
                        <span style={{ fontSize: 9.5, fontFamily: "var(--mono)", color: "var(--text-tertiary)", flex: "none" }}>
                          {Fmt.tps(row.tps)}
                        </span>
                      )}
                      <div style={{ flex: 1 }} />
                      <span style={{ fontFamily: "var(--mono)", fontWeight: 600, color: row.health === "critical" ? "#ef4444" : "var(--text-primary)", flex: "none" }}>
                        {row.remainingPct != null ? `${Math.round(row.remainingPct)}%` : Fmt.human(row.todayTokens)}
                      </span>
                      {row.reset != null && (
                        <span style={{ fontSize: 9.5, fontFamily: "var(--mono)", color: "var(--text-tertiary)", flex: "none" }}>
                          · {Fmt.countdown(row.reset)}
                        </span>
                      )}
                    </div>
                    <div className="hud-bar-track">
                      <div className="hud-bar-fill" style={{ width: `${Math.max(4, barWidth)}%`, background: barColor }} />
                    </div>
                  </div>
                );
              })
            ) : (
              <div style={{ flex: 1, display: "grid", placeItems: "center", fontSize: 11, color: "var(--text-tertiary)" }}>
                {refreshing ? L("正在扫描本地用量…") : L("今日暂无活跃工具数据")}
              </div>
            )}
          </div>

          <div className="hud-exp-foot">
            <span style={{ fontFamily: "var(--mono)" }}>
              {L("今日 %@ · %@", Fmt.human(summary.totalTodayTokens), Fmt.dollars(summary.totalTodayCost))}
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              {isDocked && (
                <button type="button" className="hud-pill-btn" onClick={() => void undockHud().then((c) => c && setHudCfg(c))}>
                  <Icon name="pin.slash" size={10} />
                  <span>{L("取消贴边")}</span>
                </button>
              )}
              <button type="button" className="hud-pill-btn" onClick={() => void openMainWindow("today")}>
                <Icon name="arrow.up.right" size={10} />
                <span>{L("主面板")}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const compactLabel = activeTool
    ? formatToolQuotaHeading(activeTool.name, activeTool.quotaLabel)
    : "TokPulse";

  return (
    <div
      className="hud-stage"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > 4 || Math.abs(e.deltaX) > 4) cycleTool(e.deltaY > 0 ? 1 : -1);
      }}
    >
      <div
        className={`hud-pill${overallHealth === "critical" ? " critical" : ""}`}
        style={{ opacity }}
        onMouseDown={startDrag}
        onDoubleClick={() => void openMainWindow("today")}
        title={
          activeTool && activeTool.remainingPct != null
            ? `${compactLabel} · ${Math.round(activeTool.remainingPct)}%${activeTool.reset != null ? ` · ${Fmt.countdown(activeTool.reset)}` : ""} (${L("拖动可移动并贴边；双击打开主面板；滚轮切换工具")})`
            : L("拖动可移动并贴边；双击打开主面板；滚轮切换工具")
        }
      >
        <span className={`hud-dot ${overallHealth}`} />
        <div className="hud-main">
          <div className="hud-top-row">
            <span className="hud-tool-name">
              {activeTool
                ? activeTool.quotaLabel && activeTool.id === "gemini"
                  ? formatQuotaWindowLabel(activeTool.quotaLabel)
                  : activeTool.quotaLabel
                    ? compactLabel
                    : activeTool.name
                : "TokPulse"}
            </span>
            <span className="hud-pct" style={{ color: activeTool?.health === "critical" ? "#ef4444" : "var(--text-primary)" }}>
              {activeTool
                ? activeTool.remainingPct != null
                  ? `${Math.round(activeTool.remainingPct)}%`
                  : Fmt.human(activeTool.todayTokens)
                : refreshing
                  ? "…"
                  : "0"}
            </span>
          </div>
          <div className="hud-bar-track">
            <div
              className="hud-bar-fill"
              style={{
                width: `${Math.max(4, activeTool?.remainingPct ?? (activeTool && activeTool.todayTokens > 0 ? 100 : 10))}%`,
                background: accent,
              }}
            />
          </div>
        </div>

        <span className="hud-chip">{chipText}</span>

        {tools.length > 1 && (
          <button type="button" className="hud-icon-btn" title={L("切换工具")} onClick={() => cycleTool(1)}>
            <Icon name="chevron.right" size={11} />
          </button>
        )}
        <button type="button" className="hud-icon-btn" title={L("展开详情")} onClick={() => setExpanded(true)}>
          <Icon name="maximize" size={10} />
        </button>
        <button type="button" className="hud-icon-btn" title={L("打开主面板")} onClick={() => void openMainWindow("today")}>
          <Icon name="arrow.up.right" size={11} />
        </button>
      </div>
    </div>
  );
}
