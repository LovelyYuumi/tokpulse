import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { CARDS } from "../cards/registry";
import type { CardContext, CardSpec } from "../cards/spec";
import { summarizeTelemetry, type HealthLevel } from "../hud/hudMetrics";
import { cardTokens, pinnedToolIds, sortedUsageCards, togglePinTool } from "../lib/cardOrder";
import { call, inTauri } from "../lib/collector";
import * as Fmt from "../lib/fmt";
import { DEFAULT_HUD_CONFIG, fetchHudState, hudAlertThreshold, setHudVisible } from "../lib/hudPrefs";
import { L } from "../lib/i18n";
import { fetchPlatformInfo } from "../lib/native";
import { getPref, setPref, usePrefsVersion } from "../lib/prefs";
import { privacyMaskEnabled, setPrivacyMask } from "../lib/privacyMask";
import { loadQuotaDetail, useQuotaDetail } from "../lib/quotaDetail";
import { formatQuotaWindowLabel, formatToolQuotaHeading } from "../lib/quotaLabel";
import { formatShortcutLabel, guessIsMac } from "../lib/shortcutFormat";
import { rangeLabel, useUsageStore } from "../lib/store";
import { hidePopover, openMainWindow, openSettingsWindow } from "../lib/surface";
import { DISPLAY_RANGES, type RangeKey } from "../lib/types";
import { fetchSharedUpdateState, requestUpdateAction, type SharedUpdateState } from "../lib/updater";
import { Icon, TokPulseLogo } from "../ui/Icon";
import { CardHeadTrailing } from "../ui/kit";
import { TipWrap } from "../ui/Tooltip";
import { fs, rgba, T, Theme } from "../ui/theme";
import "./popover.css";

const POPOVER_WELCOME_DISMISSED_KEY = "popoverWelcomeDismissed";

function healthColor(health: HealthLevel): string {
  switch (health) {
    case "critical":
      return "var(--status-critical)";
    case "warn":
      return "var(--status-warn)";
    case "healthy":
      return "var(--status-healthy)";
    default:
      return "var(--text-tertiary)";
  }
}

function cardName(spec: CardSpec): string {
  return typeof spec.name === "function" ? spec.name() : spec.name;
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch (err) {
    console.error(err);
    return fallback;
  }
}

function clearPopoverFocus(): void {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

function blurPointer(e: ReactMouseEvent<HTMLElement>): void {
  if (e.detail > 0) e.currentTarget.blur();
}

function renderKeycapTokens(label: string): ReactNode {
  if (!label.includes("⌘")) return label;
  return label.split("⌘").flatMap((segment, index) => {
    const nodes: ReactNode[] = [];
    if (index > 0) nodes.push(<Icon key={`cmd-${index}`} name="command" size={8.5} strokeWidth={2.3} />);
    if (segment) nodes.push(segment);
    return nodes;
  });
}

export function PopoverApp() {
  usePrefsVersion();
  const { usage, error, refreshing, previewing, lastUpdated, refresh } = useUsageStore();
  const detail = useQuotaDetail();
  const [range, setRange] = useState<RangeKey>("today");
  const [hudVisible, setHudVis] = useState(true);
  const [panelShortcut, setPanelShortcut] = useState(DEFAULT_HUD_CONFIG.global_shortcut);
  const [hudShortcut, setHudShortcut] = useState(DEFAULT_HUD_CONFIG.hud_shortcut);
  const [isMac, setIsMac] = useState(guessIsMac);
  const [awake, setAwake] = useState(false);
  const [updateState, setUpdateState] = useState<SharedUpdateState | null>(null);
  const [openOverrides, setOpenOverrides] = useState<Record<string, boolean>>({});
  const [copyFooter, setCopyFooter] = useState(false);
  const [copiedTool, setCopiedTool] = useState<string | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const masked = privacyMaskEnabled();
  const welcomeDismissed = getPref<boolean>(POPOVER_WELCOME_DISMISSED_KEY, false);
  const pinned = pinnedToolIds();
  const pinnedSet = useMemo(() => new Set(pinned), [pinned]);

  useEffect(() => {
    loadQuotaDetail(false, true);
    void fetchHudState().then((cfg) => {
      setHudVis(cfg.visible);
      setPanelShortcut((cfg.global_shortcut ?? "").trim());
      setHudShortcut((cfg.hud_shortcut ?? "").trim());
    });
    void fetchPlatformInfo().then(([os]) => setIsMac(os === "macos"));
    void fetchSharedUpdateState().then((st) => st && setUpdateState(st));
    if (inTauri) {
      void call<boolean>("keep_awake_active").then((v) => setAwake(Boolean(v)));
    }
  }, []);

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void hidePopover();
        return;
      }
      if (
        (e.key === "r" || e.key === "R") &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !(e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))
      ) {
        refreshRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", clearPopoverFocus);
    if (!inTauri) {
      return () => {
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("blur", clearPopoverFocus);
      };
    }

    let disposed = false;
    let offs: (() => void)[] = [];
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const listeners = await Promise.all([
        listen<{ visible: boolean; global_shortcut?: string; hud_shortcut?: string }>("tokpulse://hud-state", (e) => {
          if (disposed) return;
          setHudVis(e.payload.visible);
          if (typeof e.payload.global_shortcut === "string") {
            setPanelShortcut(e.payload.global_shortcut.trim());
          }
          if (typeof e.payload.hud_shortcut === "string") {
            setHudShortcut(e.payload.hud_shortcut.trim());
          }
        }),
        listen<SharedUpdateState>("tokpulse://update-state", (e) => {
          if (!disposed) setUpdateState(e.payload);
        }),
        listen("tokpulse://popover-shown", () => {
          if (disposed) return;
          setOpenOverrides({});
          clearPopoverFocus();
          window.requestAnimationFrame(clearPopoverFocus);
          loadQuotaDetail(false, true);
          void call<boolean>("keep_awake_active").then((v) => {
            if (!disposed) setAwake(Boolean(v));
          });
          scrollRef.current?.scrollTo({ top: 0 });
        }),
      ]);
      if (disposed) listeners.forEach((off) => off());
      else offs = listeners;
    });
    return () => {
      disposed = true;
      offs.forEach((off) => off());
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", clearPopoverFocus);
    };
  }, []);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const threshold = hudAlertThreshold();
  const summary = useMemo(() => summarizeTelemetry(usage, threshold, range), [usage, threshold, range]);
  const metricsById = useMemo(() => new Map(summary.tools.map((t) => [t.id, t])), [summary.tools]);

  const toggleHud = async () => {
    const next = await setHudVisible(!hudVisible);
    setHudVis(next.visible);
  };

  const toggleAwake = async () => {
    const next = await call<boolean>("set_keep_awake", { on: !awake });
    setAwake(next ?? !awake);
  };

  const toggleCardOpen = (id: string, currentlyOpen: boolean) => {
    setOpenOverrides((prev) => ({ ...prev, [id]: !currentlyOpen }));
  };

  const handleTogglePin = (id: string) => {
    togglePinTool(id);
    setOpenOverrides((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const copySummaryImage = async () => {
    if (!usage) return;
    const { copyUsageImage, currentShareVisibility } = await import("../lib/share");
    if (await copyUsageImage(usage, range, currentShareVisibility(), lastUpdated)) {
      setCopiedTool(null);
      setCopyFooter(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopyFooter(false), 1600);
    }
  };

  const copySingleCard = async (spec: CardSpec) => {
    if (!usage) return;
    const { copySingleToolImage, currentShareVisibility } = await import("../lib/share");
    let targetRange = range;
    if (spec.id === "grok-bot") {
      const { grokBotDisplay } = await import("../cards/grok");
      targetRange = grokBotDisplay(usage, range).key;
    }
    if (await copySingleToolImage(spec.id, usage, targetRange, currentShareVisibility(), lastUpdated)) {
      setCopyFooter(false);
      setCopiedTool(spec.id);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedTool(null), 1600);
    }
  };

  const onTabKeyDown = (idx: number, e: ReactKeyboardEvent<HTMLButtonElement>) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % DISPLAY_RANGES.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + DISPLAY_RANGES.length) % DISPLAY_RANGES.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = DISPLAY_RANGES.length - 1;
    if (nextIdx == null) return;
    e.preventDefault();
    const key = DISPLAY_RANGES[nextIdx];
    setRange(key);
    tabRefs.current[nextIdx]?.focus();
  };

  const ctx: CardContext | null = usage
    ? { usage, range, rangeLabel: rangeLabel(range), refreshing, previewing, pref: getPref, quotaDetail: detail.payload }
    : null;
  const visible = ctx ? CARDS.filter((spec) => getPref(spec.visibleKey, spec.visibleDefault)) : [];
  const shown = ctx ? visible.filter((spec) => safe(() => spec.active(ctx), false)) : [];
  const ordered = usage ? sortedUsageCards(shown, usage, range, pinned) : [];
  const inactive = visible.filter((spec) => !shown.includes(spec)).map(cardName);
  const lowest = summary.lowestQuota;
  const hasUpdate = Boolean(updateState?.available_version);
  const popoverShortcutLabel = formatShortcutLabel(panelShortcut, isMac);
  const hudShortcutLabel = formatShortcutLabel(hudShortcut, isMac);

  const handleUpdateClick = () => {
    if (!updateState?.available_version) return;
    if (updateState.mode === "native") {
      void requestUpdateAction("install");
    } else {
      void openSettingsWindow("system");
    }
  };

  return (
    <div className="popover-stage">
      <div className="popover-shell">
        <header className="popover-head">
          <div className="popover-brand">
            <TokPulseLogo size={22} />
            <div className="popover-brand-meta">
              <span className="popover-brand-title">TokPulse</span>
              <div className="popover-brand-sub">
                <span className="popover-brand-stamp">
                  <span className={`rail-live-dot${refreshing ? " busy" : ""}`} />
                  <span className="popover-brand-time">{lastUpdated}</span>
                </span>
                {popoverShortcutLabel && (
                  <TipWrap text={L("按 %@ 随时开关状态栏弹层", popoverShortcutLabel)}>
                    <span className="popover-shortcut-meta" aria-label={L("快捷键 %@", popoverShortcutLabel)}>
                      <span className="popover-shortcut-dot" aria-hidden="true">·</span>
                      <kbd className="popover-kbd-hint">{renderKeycapTokens(popoverShortcutLabel)}</kbd>
                      <span className="popover-shortcut-label">{L("开关弹层")}</span>
                    </span>
                  </TipWrap>
                )}
              </div>
            </div>
          </div>

          <div className="popover-head-actions">
            {hasUpdate && updateState?.available_version && (
              <TipWrap text={L("点击更新到 v%@", updateState.available_version)}>
                <button type="button" className="popover-update-pill" onClick={handleUpdateClick}>
                  <Icon name="arrow.up.circle" size={11} />
                  <span>
                    {updateState.status === "downloading"
                      ? L("正在下载 %@%%", updateState.progress ?? 0)
                      : `v${updateState.available_version}`}
                  </span>
                </button>
              </TipWrap>
            )}

            {inTauri && (
              <TipWrap
                text={hudVisible ? L("点击隐藏桌面悬浮胶囊") : L("点击显示桌面悬浮胶囊")}
                shortcut={hudShortcutLabel || undefined}
              >
                <button
                  type="button"
                  className={`popover-btn icon-only${hudVisible ? " active" : ""}`}
                  aria-pressed={hudVisible}
                  aria-label={hudVisible ? L("胶囊已开") : L("胶囊已藏")}
                  onClick={(e) => {
                    blurPointer(e);
                    void toggleHud();
                  }}
                >
                  <Icon name="panel.top" size={12} />
                </button>
              </TipWrap>
            )}

            <TipWrap text={L("打开主面板")}>
              <button
                type="button"
                className="popover-btn icon-only"
                aria-label={L("打开主面板")}
                onClick={(e) => {
                  blurPointer(e);
                  void openMainWindow(range);
                }}
              >
                <Icon name="maximize" size={11.5} />
              </button>
            </TipWrap>

            <TipWrap text={L("打开设置")}>
              <button
                type="button"
                className="popover-btn icon-only"
                aria-label={L("设置")}
                onClick={(e) => {
                  blurPointer(e);
                  void openSettingsWindow();
                }}
              >
                <Icon name="gearshape" size={12} />
              </button>
            </TipWrap>
          </div>
        </header>

        {!welcomeDismissed && usage && (
          <div className="popover-welcome" role="status">
            <Icon name="sparkles" size={12} color="var(--accent)" />
            <span className="popover-welcome-text">
              {popoverShortcutLabel
                ? L(
                    "已自动识别 %@ 款工具 · 按 %@ 开状态栏弹层，右键悬浮胶囊可切极简/双行",
                    ordered.length,
                    popoverShortcutLabel,
                  )
                : L("已自动识别 %@ 款工具 · 右键悬浮胶囊可切极简/双行", ordered.length)}
            </span>
            <TipWrap text={L("知道了")}>
              <button
                type="button"
                className="plain"
                aria-label={L("知道了")}
                onClick={() => setPref(POPOVER_WELCOME_DISMISSED_KEY, true)}
                style={{ color: T.tertiary, padding: 2, display: "grid", placeItems: "center" }}
              >
                <Icon name="xmark" size={12} />
              </button>
            </TipWrap>
          </div>
        )}

        <div className="popover-subbar">
          <div className="popover-tablist" role="tablist" aria-label={L("实时脉搏")}>
            {DISPLAY_RANGES.map((key, idx) => {
              const selected = key === range;
              return (
                <button
                  key={key}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  className="popover-tab"
                  onClick={(e) => {
                    blurPointer(e);
                    setRange(key);
                  }}
                  onKeyDown={(e) => onTabKeyDown(idx, e)}
                >
                  {rangeLabel(key)}
                </button>
              );
            })}
          </div>

          <div className="popover-telemetry-strip">
            {summary.activeTps != null && (
              <TipWrap text={L("输出速率")}>
                <span className="popover-chip tps">{Fmt.tps(summary.activeTps)}</span>
              </TipWrap>
            )}
            <TipWrap text={L("%@总用量", rangeLabel(range))}>
              <span className="popover-chip">{Fmt.human(summary.totalTodayTokens)}</span>
            </TipWrap>
            <TipWrap text={L("估算成本")}>
              <span className="popover-chip">{Fmt.dollars(summary.totalTodayCost)}</span>
            </TipWrap>
          </div>
        </div>

        <div ref={scrollRef} className="popover-scroll" role="tabpanel" aria-label={rangeLabel(range)}>
          {!usage ? (
            <div style={{ flex: 1, display: "grid", placeItems: "center", color: T.secondary, fontSize: fs(12) }}>
              {error ? (
                <span style={{ display: "flex", gap: 8, alignItems: "center", maxWidth: "100%" }}>
                  <Icon name="exclamationmark.triangle.fill" color={rgba(Theme.claude)} size={fs(13)} />
                  <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{error}</span>
                </span>
              ) : (
                <div className="page-loading" role="status">
                  <span className="spinner" />
                  <span>{L("加载中…")}</span>
                </div>
              )}
            </div>
          ) : ordered.length === 0 ? (
            <div style={{ flex: 1, display: "grid", placeItems: "center", color: T.tertiary, fontSize: fs(11.5) }}>
              {L("今日暂无活跃工具数据")}
            </div>
          ) : (
            ordered.map((spec) => {
              const isPinned = pinnedSet.has(spec.id);
              const isOpen = openOverrides[spec.id] ?? isPinned;
              const m = metricsById.get(spec.id);
              const tokens = m ? m.todayTokens : cardTokens(spec.id, usage, range);
              const cost = m?.todayCost ?? 0;
              const windows = m?.windows.slice(0, 2) ?? [];
              const fallbackQuota =
                windows.length === 0 && m?.remainingPct != null
                  ? [{ id: "q", label: m.quotaLabel || L("额度"), remainingPct: m.remainingPct, reset: m.reset, health: m.health }]
                  : [];
              const quotaRows = windows.length ? windows : fallbackQuota;
              const done = copiedTool === spec.id;

              const copyBtn = safe(() => spec.copyable?.(ctx!) ?? true, false) ? (
                <TipWrap text={done ? L("已复制图片") : L("复制此工具用量图")}>
                  <button
                    type="button"
                    className="plain"
                    onClick={() => void copySingleCard(spec)}
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 6,
                      flex: "none",
                      display: "grid",
                      placeItems: "center",
                      border: "1px solid var(--border-subtle)",
                      background: done ? rgba(spec.tint, 0.16) : "var(--bg-panel-inset)",
                      color: done ? rgba(spec.tint) : T.tertiary,
                    }}
                  >
                    <Icon name={done ? "checkmark" : "photo.on.rectangle"} size={fs(9.5)} strokeWidth={2.4} />
                  </button>
                </TipWrap>
              ) : null;

              return (
                <div key={`${spec.id}:${range}`} className="pop-card">
                  <span className="pop-card-strip" style={{ background: rgba(spec.tint, 0.92) }} aria-hidden="true" />
                  <div className="pop-card-head">
                    <TipWrap text={isPinned ? L("取消置顶") : L("置顶常用工具")}>
                      <button
                        type="button"
                        className={`pop-pin-btn${isPinned ? " pinned" : ""}`}
                        aria-pressed={isPinned}
                        aria-label={isPinned ? L("取消置顶") : L("置顶常用工具")}
                        onClick={(e) => {
                          blurPointer(e);
                          handleTogglePin(spec.id);
                        }}
                      >
                        <Icon name="star.fill" size={11} />
                      </button>
                    </TipWrap>

                    <button
                      type="button"
                      className="pop-expand-trigger"
                      aria-expanded={isOpen}
                      onClick={(e) => {
                        blurPointer(e);
                        toggleCardOpen(spec.id, isOpen);
                      }}
                    >
                      <span className="pop-card-title">{cardName(spec)}</span>
                      {m?.tps != null && <span className="pop-tps-mini">{Fmt.tps(m.tps)}</span>}
                      <span className="pop-card-stats">
                        <span>{tokens > 0 ? Fmt.human(tokens) : "—"}</span>
                        {cost > 0 && <span className="pop-card-cost">· {Fmt.dollars(cost)}</span>}
                      </span>
                      <Icon
                        name="chevron.right"
                        size={11}
                        style={{
                          color: "var(--text-tertiary)",
                          transform: isOpen ? "rotate(90deg)" : "none",
                          transition: "transform 0.16s ease",
                        }}
                      />
                    </button>
                  </div>

                  {!isOpen && quotaRows.length > 0 && (
                    <div className="pop-quotas">
                      {quotaRows.map((q) => {
                        const color = q.health === "critical" ? rgba(Theme.red) : rgba(spec.tint);
                        return (
                          <div key={q.id} className="pop-quota-row">
                            <span className="pop-quota-lbl">{formatQuotaWindowLabel(q.label)}</span>
                            <div className="pop-quota-bar">
                              <div className="pop-quota-fill" style={{ width: `${Math.max(3, q.remainingPct)}%`, background: color }} />
                            </div>
                            <span className="pop-quota-pct" style={{ color: q.health === "critical" ? "var(--status-critical)" : T.primary }}>
                              {Math.round(q.remainingPct)}%
                            </span>
                            {q.reset != null && <span className="pop-quota-reset">{Fmt.countdown(q.reset)}</span>}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {isOpen && (
                    <div className="pop-drawer">
                      <CardHeadTrailing.Provider value={copyBtn}>
                        {safe(() => spec.render(ctx!), <span style={{ color: T.tertiary, fontSize: fs(10) }}>{L("暂无数据")}</span>)}
                      </CardHeadTrailing.Provider>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {inactive.length > 0 && !refreshing && (
            <div style={{ fontSize: fs(9.5), color: T.tertiary, textAlign: "center", paddingTop: 2 }}>
              {L("未检测到本地数据: %@", inactive.join(" · "))}
            </div>
          )}
          <div style={{ fontSize: fs(9.5), color: T.tertiary, textAlign: "center", opacity: 0.78 }}>
            {L("成本按公开 API 单价估算，非订阅实付")}
          </div>
        </div>

        <footer className="popover-foot">
          <div className="popover-foot-meta">
            <span>{L("%@ 款工具活跃", summary.tools.length)}</span>
            {lowest && lowest.remainingPct != null && (
              <span style={{ color: healthColor(lowest.health), fontWeight: 600 }}>
                · {formatToolQuotaHeading(lowest.name, lowest.quotaLabel)} {Math.round(lowest.remainingPct)}%
              </span>
            )}
          </div>

          <div className="popover-foot-actions">
            <TipWrap text={masked ? L("隐私脱敏：已开启（隐藏账号与邮箱）") : L("隐私脱敏：已关闭（点击隐藏敏感信息）")}>
              <button
                type="button"
                className={`popover-btn icon-only${masked ? " active" : ""}`}
                aria-pressed={masked}
                aria-label={L("隐私脱敏")}
                onClick={(e) => {
                  blurPointer(e);
                  setPrivacyMask(!masked);
                }}
              >
                <Icon name={masked ? "eye.off" : "eye"} size={12} />
              </button>
            </TipWrap>

            <TipWrap text={awake ? L("防休眠：已开启（保持唤醒）") : L("防休眠：防止系统自动休眠中断任务")}>
              <button
                type="button"
                className={`popover-btn icon-only${awake ? " active" : ""}`}
                aria-pressed={awake}
                aria-label={L("防休眠")}
                onClick={(e) => {
                  blurPointer(e);
                  void toggleAwake();
                }}
              >
                <Icon name={awake ? "cup.and.saucer.fill" : "cup.and.saucer"} size={12} />
              </button>
            </TipWrap>

            <TipWrap text={copyFooter ? L("已复制分享图到剪贴板") : L("生成当前用量与费用摘要分享图")}>
              <button
                type="button"
                className={`popover-btn icon-only${copyFooter ? " active" : ""}`}
                aria-label={L("分享图")}
                onClick={(e) => {
                  blurPointer(e);
                  void copySummaryImage();
                }}
              >
                <Icon name={copyFooter ? "checkmark" : "photo.on.rectangle"} size={12} />
              </button>
            </TipWrap>

            <TipWrap text={L("立即刷新")} shortcut="R">
              <button
                type="button"
                className="popover-btn icon-only"
                aria-label={L("刷新")}
                onClick={(e) => {
                  blurPointer(e);
                  refresh();
                }}
              >
                <Icon name="arrow.clockwise" size={12} />
              </button>
            </TipWrap>

            <TipWrap text={L("退出 TokPulse 后台服务与窗口")}>
              <button
                type="button"
                className="popover-btn icon-only danger"
                aria-label={L("退出")}
                onClick={() => void call("quit_app")}
              >
                <Icon name="power" size={12} />
              </button>
            </TipWrap>
          </div>
        </footer>
      </div>
    </div>
  );
}
