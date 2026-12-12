import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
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
  hudSkipFullWindows,
  hudStyle,
  isHudCursorInside,
  setHudSize,
  setHudStyle,
  showHudContextMenu,
  snapHudToEdge,
  undockHud,
  updateHudNativePrefs,
  type HudConfig,
} from "../lib/hudPrefs";
import { L } from "../lib/i18n";
import { fetchPlatformInfo } from "../lib/native";
import { usePrefsVersion } from "../lib/prefs";
import { formatToolQuotaHeading } from "../lib/quotaLabel";
import { formatShortcutLabel, guessIsMac } from "../lib/shortcutFormat";
import { useUsageStore } from "../lib/store";
import { openMainWindow } from "../lib/surface";
import { Icon } from "../ui/Icon";
import { TipWrap } from "../ui/Tooltip";
import { appendPulseSample, buildHudCycleItems, initialHudIndex, summarizeTelemetry, type HealthLevel } from "./hudMetrics";
import "./hud.css";

const MINIMAL_W = 408;
const MINIMAL_H = 52;
const COMPACT_W = 408;
const COMPACT_H = 88;
const EXPANDED_W = 408;
const EXPANDED_H = 304;
const PEEK_SIDE_W = 24;
const PEEK_SIDE_MIN_H = 52;
const PEEK_SIDE_H = 88;
const PEEK_TOP_W = 112;
const PEEK_TOP_H = 28;

function healthColor(health: HealthLevel): string {
  return health === "neutral" ? "var(--hud-text-3)" : `var(--status-${health})`;
}

function blurPointer(e: ReactMouseEvent<HTMLElement>): void {
  if (e.detail > 0) e.currentTarget.blur();
}

function clearHudFocus(): void {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

function PulseSparkline({
  samples,
  color,
  width = 40,
  height = 16,
}: {
  samples: number[];
  color: string;
  width?: number;
  height?: number;
}) {
  if (samples.length < 2) return null;
  const max = Math.max(10, ...samples);
  const step = samples.length > 1 ? width / (samples.length - 1) : width;
  const pts = samples
    .map((v, i) => `${(i * step).toFixed(1)},${(height - Math.max(1.5, (v / max) * (height - 2))).toFixed(1)}`)
    .join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" style={{ flex: "none" }}>
      <polyline
        fill="none"
        stroke={color}
        strokeOpacity="0.9"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts || `0,${height - 2} ${width},${height - 2}`}
      />
    </svg>
  );
}

export function HudCapsule() {
  usePrefsVersion();
  const { usage, refreshing, refresh, updatedAt, previewing, error } = useUsageStore();
  const [hudCfg, setHudCfg] = useState<HudConfig>(DEFAULT_HUD_CONFIG);
  const [isMac, setIsMac] = useState(guessIsMac);
  const [expanded, setExpanded] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [index, setIndex] = useState<number | null>(null);
  const [pulseSamples, setPulseSamples] = useState<number[]>([]);
  const sampledAt = useRef<number | null>(null);
  const leaveTimer = useRef<number | undefined>(undefined);
  const menuOpenRef = useRef(false);

  const opacity = hudOpacity();
  const styleMode = hudStyle();
  const threshold = hudAlertThreshold();
  const autoCycle = hudAutoCycle();
  const cycleSec = hudCycleSeconds();
  const compactMetric = hudCompactMetric();
  const skipFull = hudSkipFullWindows();

  const summary = useMemo(() => summarizeTelemetry(usage, threshold, "today"), [usage, threshold]);
  const tools = summary.tools;
  const cycleItems = useMemo(() => buildHudCycleItems(tools, skipFull), [tools, skipFull]);
  const allItems = useMemo(() => buildHudCycleItems(tools, false), [tools]);

  const initialIndex = useMemo(() => initialHudIndex(cycleItems), [cycleItems]);
  const safeIndex = cycleItems.length ? (index ?? initialIndex) % cycleItems.length : 0;
  const activeItem = cycleItems.length ? cycleItems[safeIndex] : null;
  const overallHealth: HealthLevel = summary.alertTools.length
    ? "critical"
    : activeItem?.health ?? "neutral";

  useEffect(() => {
    if (previewing || error || updatedAt == null || sampledAt.current === updatedAt || summary.activeTps == null) return;
    sampledAt.current = updatedAt;
    setPulseSamples((prev) => appendPulseSample(prev, summary.activeTps));
  }, [summary.activeTps, updatedAt, previewing, error]);

  const styleModeRef = useRef(styleMode);
  styleModeRef.current = styleMode;

  useEffect(() => {
    void fetchPlatformInfo().then(([os]) => setIsMac(os === "macos"));
    void fetchHudState().then(setHudCfg);
    if (!inTauri) return;
    let disposed = false;
    let offs: (() => void)[] = [];
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const listeners = await Promise.all([
        listen<HudConfig>("tokpulse://hud-state", (e) => {
          if (!disposed) setHudCfg(e.payload);
        }),
        listen<string>("tokpulse://hud-action", (e) => {
          if (disposed) return;
          if (e.payload === "toggle-mode") {
            setHudStyle(styleModeRef.current === "minimal" ? "detailed" : "minimal");
            setExpanded(false);
          } else if (e.payload === "toggle-expand") {
            setExpanded((v) => !v);
          }
        }),
      ]);
      if (disposed) listeners.forEach((off) => off());
      else offs = listeners;
    });
    return () => {
      disposed = true;
      offs.forEach((off) => off());
    };
  }, []);

  useEffect(() => {
    if (!autoCycle || !hudCfg.visible || cycleItems.length <= 1 || expanded) return;
    const id = window.setInterval(() => {
      setIndex((i) => ((i ?? initialIndex) + 1) % cycleItems.length);
    }, cycleSec * 1000);
    return () => window.clearInterval(id);
  }, [autoCycle, hudCfg.visible, cycleItems.length, cycleSec, expanded, initialIndex]);

  const isDocked = !hudCfg.locked && hudCfg.dock_edge !== "none";
  const isPeek = isDocked && hudCfg.auto_hide_docked && !hovered && !expanded;
  const sizeKey = expanded
    ? "expanded"
    : isPeek
      ? hudCfg.dock_edge === "top"
        ? "peek-top"
        : styleMode === "minimal"
          ? "peek-side-min"
          : "peek-side"
      : styleMode === "minimal"
        ? "minimal"
        : "compact";

  // Native cursor-bounds watchdog: WKWebView inside NonactivatingPanel often misses DOM
  // mouseleave after clicks or window resizes; poll OS cursor bounds while docked+hovered.
  useEffect(() => {
    if (!inTauri || !isDocked || !hudCfg.auto_hide_docked || !hovered || expanded) return;
    let disposed = false;
    let inFlight = false;
    let outsideTicks = 0;
    const id = window.setInterval(() => {
      if (disposed || inFlight || menuOpenRef.current) return;
      inFlight = true;
      void isHudCursorInside()
        .then((inside) => {
          if (disposed) return;
          if (inside) {
            outsideTicks = 0;
            return;
          }
          outsideTicks += 1;
          if (outsideTicks >= 2) {
            clearHudFocus();
            setHovered(false);
          }
        })
        .catch(() => {})
        .finally(() => {
          inFlight = false;
        });
    }, 320);
    return () => {
      disposed = true;
      window.clearInterval(id);
    };
  }, [isDocked, hudCfg.auto_hide_docked, hovered, expanded]);

  // Sync native window size only when display mode changes (avoids mid-drag resizes).
  useEffect(() => {
    if (!inTauri) return;
    if (sizeKey === "expanded") {
      void setHudSize(true, EXPANDED_W, EXPANDED_H);
    } else if (sizeKey === "peek-top") {
      void setHudSize(false, PEEK_TOP_W, PEEK_TOP_H);
    } else if (sizeKey === "peek-side-min") {
      void setHudSize(false, PEEK_SIDE_W, PEEK_SIDE_MIN_H);
    } else if (sizeKey === "peek-side") {
      void setHudSize(false, PEEK_SIDE_W, PEEK_SIDE_H);
    } else if (sizeKey === "minimal") {
      void setHudSize(false, MINIMAL_W, MINIMAL_H);
    } else {
      void setHudSize(false, COMPACT_W, COMPACT_H);
    }
  }, [sizeKey]);

  const startDrag = async (e: ReactMouseEvent) => {
    if (hudCfg.locked || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    if (!inTauri) return;
    try {
      await getCurrentWindow().startDragging();
      const snapped = await snapHudToEdge();
      if (snapped) {
        setHudCfg(snapped);
        if (snapped.dock_edge !== "none" && snapped.auto_hide_docked && !expanded) {
          window.clearTimeout(leaveTimer.current);
          leaveTimer.current = window.setTimeout(() => setHovered(false), 900);
        }
      }
    } catch {
      // Ignore drag cancellation
    }
  };

  const onContextMenu = (e: ReactMouseEvent) => {
    if (!inTauri) return;
    e.preventDefault();
    const popoverSc = formatShortcutLabel(hudCfg.global_shortcut, isMac);
    menuOpenRef.current = true;
    void showHudContextMenu({
      switch_mode: styleMode === "minimal" ? L("切换为双行仪表") : L("切换为极简单行"),
      toggle_lock: hudCfg.locked ? L("解锁桌面移动") : L("固定在当前桌面"),
      toggle_expand: expanded ? L("收起详情抽屉") : L("展开详情抽屉"),
      open_popover: popoverSc ? L("打开状态栏弹层 (%@)", popoverSc) : L("打开状态栏弹层"),
      open_panel: L("打开主面板"),
      hide_hud: L("隐藏悬浮胶囊"),
    }).finally(() => {
      menuOpenRef.current = false;
    });
  };

  const toggleLocked = async () => {
    const updated = await updateHudNativePrefs({ locked: !hudCfg.locked });
    if (updated) setHudCfg(updated);
  };

  const onEnter = () => {
    window.clearTimeout(leaveTimer.current);
    setHovered(true);
  };

  const onLeave = () => {
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => {
      clearHudFocus();
      setHovered(false);
    }, 550);
  };

  const cycleWindow = (delta: number) => {
    if (cycleItems.length <= 1) return;
    setIndex((i) => ((i ?? initialIndex) + delta + cycleItems.length) % cycleItems.length);
  };

  const compactStatText = useMemo(() => {
    if (compactMetric === "cost") return Fmt.dollars(summary.totalTodayCost);
    if (compactMetric === "tokens") return Fmt.human(summary.totalTodayTokens);
    return `${Fmt.human(summary.totalTodayTokens)}·${Fmt.dollars(summary.totalTodayCost)}`;
  }, [compactMetric, summary]);

  const stageStyle = { "--hud-alpha": opacity, "--hud-play": hudCfg.visible ? "running" : "paused" } as CSSProperties;
  const accent = healthColor(activeItem?.health ?? overallHealth);
  const dockClass = isDocked ? ` is-docked-${hudCfg.dock_edge}` : "";

  if (isPeek) {
    const vertical = hudCfg.dock_edge === "left" || hudCfg.dock_edge === "right";
    return (
      <div className={`hud-stage${dockClass}`} style={stageStyle} onMouseEnter={onEnter} onMouseLeave={onLeave} onContextMenu={onContextMenu}>
        <TipWrap text={L("悬停或点击展开悬浮胶囊")}>
          <button
            type="button"
            className={`hud-peek ${vertical ? "vertical" : "horizontal"}`}
            onClick={(e) => {
              blurPointer(e);
              setHovered(true);
            }}
            aria-label={L("悬停或点击展开悬浮胶囊")}
          >
            <span className={`hud-dot ${overallHealth}`} />
            <span
              style={{
                width: vertical ? 3 : 24,
                height: vertical ? (styleMode === "minimal" ? 14 : 24) : 3,
                borderRadius: 99,
                background: accent,
                opacity: 0.86,
              }}
            />
          </button>
        </TipWrap>
      </div>
    );
  }

  if (expanded) {
    return (
      <div className={`hud-stage${dockClass}`} style={stageStyle} onMouseEnter={onEnter} onMouseMove={onEnter} onMouseLeave={onLeave} onContextMenu={onContextMenu}>
        <div className={`hud-expanded${overallHealth === "critical" ? " critical" : ""}`}>
          <div className={`hud-exp-head${hudCfg.locked ? " is-locked" : ""}`} onMouseDown={startDrag}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
              <span className={`hud-dot ${overallHealth}`} />
              <span className="hud-exp-title">TokPulse</span>
              <span className={`hud-tps-pill${summary.activeTps == null ? " is-idle" : ""}`}>
                {summary.activeTps != null ? Fmt.tps(summary.activeTps) : "—"}
              </span>
            </div>
            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 5 }}>
              <PulseSparkline samples={pulseSamples} color={accent} width={44} height={15} />
              <TipWrap text={L("立即刷新")}>
                <button
                  type="button"
                  className="hud-icon-btn"
                  aria-label={L("立即刷新")}
                  onClick={(e) => {
                    blurPointer(e);
                    refresh();
                  }}
                >
                  <Icon name="arrow.clockwise" size={11} />
                </button>
              </TipWrap>
              <TipWrap text={L("收起")}>
                <button
                  type="button"
                  className="hud-icon-btn"
                  aria-label={L("收起")}
                  onClick={(e) => {
                    blurPointer(e);
                    setExpanded(false);
                  }}
                >
                  <Icon name="minimize" size={11} />
                </button>
              </TipWrap>
            </div>
          </div>

          <div className="hud-exp-metrics">
            <div className="hud-exp-kpi">
              <span className="hud-exp-kpi-lbl">{L("今日总用量")}</span>
              <span className="hud-exp-kpi-val">{Fmt.human(summary.totalTodayTokens)}</span>
            </div>
            <div className="hud-exp-kpi">
              <span className="hud-exp-kpi-lbl">{L("估算成本")}</span>
              <span className="hud-exp-kpi-val">{Fmt.dollars(summary.totalTodayCost)}</span>
            </div>
            <div className="hud-exp-kpi">
              <span className="hud-exp-kpi-lbl">{L("最高工具均速")}</span>
              <span className="hud-exp-kpi-val">{summary.activeTps != null ? Fmt.tps(summary.activeTps) : "—"}</span>
            </div>
          </div>

          <div className="hud-exp-list">
            {allItems.length ? (
              allItems.map((row) => {
                const barColor = healthColor(row.health);
                const barWidth = row.remainingPct ?? 0;
                const rowLabel = formatToolQuotaHeading(row.toolName, row.windowLabel);
                return (
                  <div key={row.key} className="hud-exp-row">
                    <div className="hud-exp-row-head">
                      <span className={`hud-dot ${row.health}`} style={{ width: 6, height: 6 }} />
                      <span className="hud-exp-tool">{rowLabel}</span>
                      {row.tps != null && (
                        <span style={{ fontSize: 9.5, fontFamily: "var(--mono)", color: "var(--hud-text-3)", flex: "none" }}>
                          {Fmt.tps(row.tps)}
                        </span>
                      )}
                      <span className="hud-exp-meta">
                        <span style={{ color: row.health === "critical" ? "var(--status-critical)" : "var(--hud-text-1)", fontWeight: 700 }}>
                          {row.remainingPct != null ? `${Math.round(row.remainingPct)}%` : Fmt.human(row.todayTokens)}
                        </span>
                        {row.reset != null && (
                          <span style={{ color: "var(--hud-text-3)" }}> · {Fmt.countdown(row.reset)}</span>
                        )}
                      </span>
                    </div>
                    <div className="hud-bar-track">
                      <div className="hud-bar-fill" style={{ width: `${barWidth}%`, background: barColor }} />
                      <div className="hud-bar-ticks" />
                    </div>
                  </div>
                );
              })
            ) : (
              <div style={{ flex: 1, display: "grid", placeItems: "center", fontSize: 11, color: "var(--hud-text-3)" }}>
                {refreshing ? L("正在扫描本地用量…") : L("今日暂无活跃工具数据")}
              </div>
            )}
          </div>

          <div className="hud-exp-foot">
            <span
              style={{
                fontFamily: "var(--mono)",
                color: "var(--hud-text-3)",
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {L("共 %@ 个窗口", allItems.length)}
            </span>
            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 5 }}>
              <TipWrap
                text={
                  hudCfg.locked
                    ? L("已固定在桌面（点击解锁移动）")
                    : L("固定在当前桌面位置（锁定且不贴边）")
                }
              >
                <button
                  type="button"
                  className={`hud-pill-btn${hudCfg.locked ? " is-pinned" : ""}`}
                  onClick={(e) => {
                    blurPointer(e);
                    void toggleLocked();
                  }}
                >
                  <Icon name={hudCfg.locked ? "pin.slash" : "pin"} size={10} />
                  <span>{hudCfg.locked ? L("解锁移动") : L("固定桌面")}</span>
                </button>
              </TipWrap>
              {isDocked && (
                <TipWrap text={L("解除当前贴边")}>
                  <button
                    type="button"
                    className="hud-pill-btn"
                    onClick={(e) => {
                      blurPointer(e);
                      void undockHud().then((c) => c && setHudCfg(c));
                    }}
                  >
                    <Icon name="pin.slash" size={10} />
                    <span>{L("取消贴边")}</span>
                  </button>
                </TipWrap>
              )}
              <TipWrap text={L("打开主面板")}>
                <button
                  type="button"
                  className="hud-pill-btn"
                  onClick={(e) => {
                    blurPointer(e);
                    void openMainWindow("today");
                  }}
                >
                  <Icon name="arrow.up.right" size={10} />
                  <span>{L("主面板")}</span>
                </button>
              </TipWrap>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const compactLabel = activeItem ? formatToolQuotaHeading(activeItem.toolName, activeItem.windowLabel) : "TokPulse";
  const displayTps = activeItem ? activeItem.tps : summary.activeTps;
  const tpsTooltip =
    displayTps == null
      ? L("当前模型池今日暂无输出速率样本")
      : activeItem?.modelTps.length
        ? L(
            "当前模型池今日平均输出速率：%@",
            activeItem.modelTps
              .slice(0, 3)
              .map((m) => `${m.name} ${Fmt.tps(m.tps)}`)
              .join(" · "),
          )
        : L("当前工具今日平均输出速率");
  const pctLabel = activeItem
    ? activeItem.remainingPct != null
      ? `${Math.round(activeItem.remainingPct)}%`
      : Fmt.human(activeItem.todayTokens)
    : refreshing
      ? "…"
      : "0";

  if (styleMode === "minimal") {
    return (
      <div
        className={`hud-stage${dockClass}`}
        style={stageStyle}
        onMouseEnter={onEnter}
        onMouseMove={onEnter}
        onMouseLeave={onLeave}
        onContextMenu={onContextMenu}
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > 4 || Math.abs(e.deltaX) > 4) cycleWindow(e.deltaY > 0 ? 1 : -1);
        }}
      >
        <div
          className={`hud-pill minimal${activeItem?.health === "critical" ? " critical" : ""}${hudCfg.locked ? " is-locked" : ""}`}
          onMouseDown={startDrag}
        >
          <span className={`hud-dot ${activeItem?.health ?? overallHealth}`} />
          <span className="hud-name" style={{ fontSize: 11.5 }}>{compactLabel}</span>
          <span className={`hud-pct ${activeItem?.health ?? "neutral"}${activeItem?.stale ? " stale" : ""}`} style={{ fontSize: 12 }}>
            {pctLabel}
          </span>
          {displayTps != null && (
            <TipWrap text={tpsTooltip}>
              <span className="hud-tps-pill">{Fmt.tps(displayTps)}</span>
            </TipWrap>
          )}

          <div className="hud-minimal-tail">
            <div className="hud-minimal-right">
              {activeItem?.reset != null && <span className="hud-reset">· {Fmt.countdown(activeItem.reset)}</span>}
              <span className="hud-stat">{compactStatText}</span>
            </div>

            <div className="hud-minimal-actions">
              {cycleItems.length > 1 && (
                <>
                  <TipWrap text={L("上一个窗口")}>
                    <button
                      type="button"
                      className="hud-icon-btn is-sm"
                      aria-label={L("上一个窗口")}
                      onClick={(e) => {
                        blurPointer(e);
                        cycleWindow(-1);
                      }}
                    >
                      <Icon name="chevron.left" size={10} />
                    </button>
                  </TipWrap>
                  <TipWrap text={L("下一个窗口")}>
                    <button
                      type="button"
                      className="hud-icon-btn is-sm"
                      aria-label={L("下一个窗口")}
                      onClick={(e) => {
                        blurPointer(e);
                        cycleWindow(1);
                      }}
                    >
                      <Icon name="chevron.right" size={10} />
                    </button>
                  </TipWrap>
                </>
              )}
              <TipWrap text={hudCfg.locked ? L("已固定在桌面（点击解锁移动）") : L("固定在当前桌面位置（锁定且不贴边）")}>
                <button
                  type="button"
                  className={`hud-icon-btn is-sm${hudCfg.locked ? " is-pinned" : ""}`}
                  aria-pressed={hudCfg.locked}
                  aria-label={hudCfg.locked ? L("解锁移动") : L("固定桌面")}
                  onClick={(e) => {
                    blurPointer(e);
                    void toggleLocked();
                  }}
                >
                  <Icon name="pin" size={10} />
                </button>
              </TipWrap>
              <TipWrap text={L("展开详情")}>
                <button
                  type="button"
                  className="hud-icon-btn is-sm"
                  aria-label={L("展开详情")}
                  onClick={(e) => {
                    blurPointer(e);
                    setExpanded(true);
                  }}
                >
                  <Icon name="maximize" size={10} />
                </button>
              </TipWrap>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const barPct = activeItem?.remainingPct ?? 0;

  return (
    <div
      className={`hud-stage${dockClass}`}
      style={stageStyle}
      onMouseEnter={onEnter}
      onMouseMove={onEnter}
      onMouseLeave={onLeave}
      onContextMenu={onContextMenu}
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > 4 || Math.abs(e.deltaX) > 4) cycleWindow(e.deltaY > 0 ? 1 : -1);
      }}
    >
      <div
        className={`hud-pill${activeItem?.health === "critical" ? " critical" : ""}${hudCfg.locked ? " is-locked" : ""}`}
        onMouseDown={startDrag}
      >
        <div className="hud-row-top">
          <span className={`hud-dot ${activeItem?.health ?? overallHealth}`} />
          <span className="hud-name">{compactLabel}</span>
          <span className={`hud-pct ${activeItem?.health ?? "neutral"}${activeItem?.stale ? " stale" : ""}`}>
            {pctLabel}
          </span>
          {activeItem?.reset != null && <span className="hud-reset">· {Fmt.countdown(activeItem.reset)}</span>}
          <TipWrap
            text={
              hudCfg.locked
                ? L("已固定在桌面（点击解锁移动）")
                : L("固定在当前桌面位置（锁定且不贴边）")
            }
          >
            <button
              type="button"
              className={`hud-icon-btn is-sm hud-pin-btn${hudCfg.locked ? " is-pinned" : ""}`}
              aria-pressed={hudCfg.locked}
              aria-label={
                hudCfg.locked
                  ? L("已固定在桌面（点击解锁移动）")
                  : L("固定在当前桌面位置（锁定且不贴边）")
              }
              onClick={(e) => {
                blurPointer(e);
                void toggleLocked();
              }}
            >
              <Icon name="pin" size={10} />
            </button>
          </TipWrap>
        </div>

        <div className="hud-row-bot">
          <TipWrap text={tpsTooltip}>
            <span className={`hud-tps-pill${displayTps == null ? " is-idle" : ""}`}>
              {displayTps != null ? Fmt.tps(displayTps) : "—"}
            </span>
          </TipWrap>

          <div className="hud-bar-track">
            <div className="hud-bar-fill" style={{ width: `${barPct}%`, background: accent }} />
            <div className="hud-bar-ticks" />
          </div>

          <TipWrap text={L("今日全部工具汇总用量与估算费用")}>
            <span className="hud-stat">{compactStatText}</span>
          </TipWrap>

          <span className="hud-spark-mini">
            <PulseSparkline samples={pulseSamples} color={accent} width={24} height={14} />
          </span>

          <div className="hud-controls">
            {cycleItems.length > 1 && (
              <div className="hud-pager">
                <TipWrap text={L("上一个窗口")}>
                  <button
                    type="button"
                    className="hud-icon-btn is-sm"
                    aria-label={L("上一个窗口")}
                    onClick={(e) => {
                      blurPointer(e);
                      cycleWindow(-1);
                    }}
                  >
                    <Icon name="chevron.left" size={10} />
                  </button>
                </TipWrap>
                <span className="hud-page-idx">
                  {safeIndex + 1}/{cycleItems.length}
                </span>
                <TipWrap text={L("下一个窗口")}>
                  <button
                    type="button"
                    className="hud-icon-btn is-sm"
                    aria-label={L("下一个窗口")}
                    onClick={(e) => {
                      blurPointer(e);
                      cycleWindow(1);
                    }}
                  >
                    <Icon name="chevron.right" size={10} />
                  </button>
                </TipWrap>
              </div>
            )}
            <TipWrap text={L("展开详情")}>
              <button
                type="button"
                className="hud-icon-btn"
                aria-label={L("展开详情")}
                onClick={(e) => {
                  blurPointer(e);
                  setExpanded(true);
                }}
              >
                <Icon name="maximize" size={10} />
              </button>
            </TipWrap>
            <TipWrap text={L("打开主面板")}>
              <button
                type="button"
                className="hud-icon-btn"
                aria-label={L("打开主面板")}
                onClick={(e) => {
                  blurPointer(e);
                  void openMainWindow("today");
                }}
              >
                <Icon name="arrow.up.right" size={10} />
              </button>
            </TipWrap>
          </div>
        </div>
      </div>
    </div>
  );
}
