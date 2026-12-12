import { quotaPercent } from "../lib/quotaPercent";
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
import { buildHudCycleItems, initialHudIndex, summarizeTelemetry, type HealthLevel } from "./hudMetrics";
import { sampleSpeeds, speedTrend, type SpeedHistory } from "./speedTrend";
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

function SpeedSparkline({ trend, width }: { trend: NonNullable<ReturnType<typeof speedTrend>>; width: number }) {
  const { rates, min, max, average } = trend;
  const step = (width - 4) / (rates.length - 1);
  const span = Math.max(max - min, max * 0.15);
  const y = (value: number) => 7 - ((value - (min + max) / 2) / span) * 10;
  const points = rates.map((v, i) => `${(2 + i * step).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const tip = L("近期输出速度 · 最低 %@ · 平均 %@ · 最高 %@ tok/s", min.toFixed(1), average.toFixed(1), max.toFixed(1));
  return (
    <TipWrap text={tip}>
      <span className="hud-speed-trend" role="img" aria-label={tip} style={{ width }}>
        <svg width="100%" height="14" viewBox={`0 0 ${width} 14`} aria-hidden="true">
          <polyline fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" points={points} />
          <circle cx={width - 2} cy={y(rates[rates.length - 1])} r="1.8" fill="currentColor" />
        </svg>
      </span>
    </TipWrap>
  );
}

export function HudCapsule() {
  usePrefsVersion();
  const { usage, refreshing, refresh, updatedAt, live } = useUsageStore();
  const [hudCfg, setHudCfg] = useState<HudConfig>(DEFAULT_HUD_CONFIG);
  const [isMac, setIsMac] = useState(guessIsMac);
  const [expanded, setExpanded] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsButton = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);
  const [index, setIndex] = useState<number | null>(null);
  const [history, setHistory] = useState<SpeedHistory | null>(null);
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
    if (!live || updatedAt == null) return;
    setHistory((prev) => sampleSpeeds(prev, allItems, updatedAt));
  }, [allItems, updatedAt, live]);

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
    if (!hudCfg.visible || expanded || styleMode !== "minimal") setActionsOpen(false);
  }, [hudCfg.visible, expanded, styleMode]);

  useEffect(() => {
    if (!autoCycle || !hudCfg.visible || cycleItems.length <= 1 || expanded || hovered || actionsOpen) return;
    const id = window.setInterval(() => {
      setIndex((i) => ((i ?? initialIndex) + 1) % cycleItems.length);
    }, cycleSec * 1000);
    return () => window.clearInterval(id);
  }, [autoCycle, hudCfg.visible, cycleItems.length, cycleSec, expanded, hovered, actionsOpen, initialIndex]);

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
            setActionsOpen(false);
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
      setActionsOpen(false);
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
  const trend = live && activeItem?.totals && displayTps != null ? speedTrend(history, activeItem.key) : null;
  const speedBadge = (
    <TipWrap text={tpsTooltip}>
      <span className={`hud-tps-pill${displayTps == null ? " is-idle" : ""}`}>
        {displayTps != null ? Fmt.tps(displayTps) : "—"}
      </span>
    </TipWrap>
  );

  if (expanded) {
    return (
      <div className={`hud-stage${dockClass}`} style={stageStyle} onMouseEnter={onEnter} onMouseMove={onEnter} onMouseLeave={onLeave} onContextMenu={onContextMenu}>
        <div className={`hud-expanded${overallHealth === "critical" ? " critical" : ""}`}>
          <div className={`hud-exp-head${hudCfg.locked ? " is-locked" : ""}`} onMouseDown={startDrag}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
              <span className={`hud-dot ${overallHealth}`} />
              <span className="hud-exp-title" title={compactLabel}>{compactLabel}</span>
              {speedBadge}
              {trend && <SpeedSparkline trend={trend} width={44} />}
            </div>
            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 5 }}>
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
                          {row.remainingPct != null ? quotaPercent(row.remainingPct) : Fmt.human(row.todayTokens)}
                        </span>
                        {row.reset != null && (
                          <span style={{ color: "var(--hud-text-3)" }}> · {Fmt.countdown(row.reset)}</span>
                        )}
                      </span>
                    </div>
                    {row.remainingPct != null && (
                      <div className="hud-bar-track">
                        <div className="hud-bar-fill" style={{ width: `${row.remainingPct}%`, background: barColor }} />
                        <div className="hud-bar-ticks" />
                      </div>
                    )}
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

  const pctLabel = activeItem
    ? activeItem.remainingPct != null
      ? quotaPercent(activeItem.remainingPct)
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
          <span className="hud-name" title={compactLabel}>{compactLabel}</span>
          <span className={`hud-pct ${activeItem?.health ?? "neutral"}${activeItem?.stale ? " stale" : ""}`}>
            {pctLabel}
          </span>
          {displayTps != null && speedBadge}

          <div className="hud-minimal-tail" onKeyDown={(event) => {
            if (event.key === "Escape" && actionsOpen) {
              event.preventDefault();
              setActionsOpen(false);
              actionsButton.current?.focus();
            }
          }}>
            <button type="button" ref={actionsButton} aria-expanded={actionsOpen}
              aria-label={actionsOpen ? L("收起操作") : L("胶囊操作")}
              className="hud-icon-btn hud-actions-toggle"
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown" && event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                if (event.repeat) return;
                if (actionsOpen && event.key !== "ArrowDown") {
                  setActionsOpen(false);
                  return;
                }
                setActionsOpen(true);
                requestAnimationFrame(() => actionsButton.current?.parentElement
                  ?.querySelector<HTMLButtonElement>(".hud-minimal-actions button")?.focus());
              }}
              onClick={() => setActionsOpen((open) => !open)}>
              <Icon name={actionsOpen ? "xmark" : "ellipsis"} size={14} />
            </button>
            {!actionsOpen ? <div className="hud-minimal-right">
              {activeItem?.reset != null && <span className="hud-reset">· {Fmt.countdown(activeItem.reset)}</span>}
              <span className="hud-stat">{compactStatText}</span>
            </div> : <div className="hud-minimal-actions">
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
            </div>}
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
          {speedBadge}
          {trend && <SpeedSparkline trend={trend} width={32} />}

          <div className="hud-bar-track">
            <div className="hud-bar-fill" style={{ width: `${barPct}%`, background: accent }} />
            <div className="hud-bar-ticks" />
          </div>

          <TipWrap text={L("今日全部工具汇总用量与估算费用")}>
            <span className="hud-stat">{compactStatText}</span>
          </TipWrap>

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
