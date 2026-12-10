import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CARDS } from "../cards/registry";
import type { GrokStat } from "../cards/grok";
import type { CardContext, CardSpec } from "../cards/spec";
import type { HudQuotaWindow, HudToolEntry } from "../hud/hudMetrics";
import { cardTokens, pinnedToolIds, sortedUsageCards } from "../lib/cardOrder";
import { call, inTauri } from "../lib/collector";
import * as Fmt from "../lib/fmt";
import { DEFAULT_HUD_CONFIG, fetchHudState, hudAlertThreshold, setHudVisible } from "../lib/hudPrefs";
import { L } from "../lib/i18n";
import { fetchPlatformInfo } from "../lib/native";
import { getPref, setPref, usePrefsVersion } from "../lib/prefs";
import { privacyMaskEnabled, setPrivacyMask } from "../lib/privacyMask";
import { loadQuotaDetail, useQuotaDetail } from "../lib/quotaDetail";
import { extractPopoverTools, orderedQuotaWindows, quotaResetElapsed, quotaWindowIsStale, selectQuotaFocus } from "../lib/quotaFocus";
import { formatQuotaWindowLabel, formatToolQuotaHeading } from "../lib/quotaLabel";
import { formatShortcutLabel, guessIsMac } from "../lib/shortcutFormat";
import { rangeLabel, useUsageStore } from "../lib/store";
import { hidePopover, openMainWindow, openSettingsWindow } from "../lib/surface";
import { DISPLAY_RANGES, type RangeKey } from "../lib/types";
import { fetchSharedUpdateState, requestUpdateAction, type SharedUpdateState } from "../lib/updater";
import { Icon, TokPulseLogo } from "../ui/Icon";
import { CompactCards, CompactQuotaReading, CompactReadingMotion } from "../ui/kit";
import { TipWrap } from "../ui/Tooltip";
import { rgba } from "../ui/theme";
import { PrismBackdrop, QuotaPrism } from "./PrismEffects";
import { QuotaDailySection } from "./QuotaDailySection";
import { ToolGrid } from "./ToolGrid";
import "./popover.css";
import "./prism.css";

const COLLAPSED_CARDS_KEY = "popoverCollapsedCards";
const LITE_EFFECTS_KEY = "popoverLiteEffects";
const CLOCK_TICK_MS = 30_000;
const ACCOUNT_TOKEN_CARDS = new Set(["cursor", "zai", "grok-bot"]);
const VIEWS = ["tools", "history"] as const;
type View = (typeof VIEWS)[number];

function storedCollapsedCards(): string[] {
  const value = getPref<unknown>(COLLAPSED_CARDS_KEY, []);
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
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
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

function ToolbarButton({ icon, label, tip, shortcut, pressed, disabled, danger, busy, onClick }: {
  icon: string;
  label: string;
  tip?: string;
  shortcut?: string;
  pressed?: boolean;
  disabled?: boolean;
  danger?: boolean;
  busy?: boolean;
  onClick: () => void;
}) {
  return (
    <TipWrap text={tip ?? label} shortcut={shortcut || undefined}>
      <button
        type="button"
        className={`popover-btn icon-only${pressed ? " active" : ""}${danger ? " danger" : ""}`}
        aria-label={label}
        aria-pressed={pressed}
        aria-busy={busy || undefined}
        disabled={disabled}
        onClick={onClick}
      >
        <Icon name={icon} size={14} />
      </button>
    </TipWrap>
  );
}

function Tabs<T extends string>({ id, label, values, value, onChange, getLabel, separatePanels = false }: {
  id: string;
  label: string;
  values: readonly T[];
  value: T;
  onChange: (value: T) => void;
  getLabel: (value: T) => string;
  separatePanels?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (index: number, event: KeyboardEvent) => {
    const last = values.length - 1;
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = index === last ? 0 : index + 1; break;
      case "ArrowLeft": next = index === 0 ? last : index - 1; break;
      case "Home": next = 0; break;
      case "End": next = last; break;
      default: return;
    }
    event.preventDefault();
    onChange(values[next]);
    refs.current[next]?.focus();
  };
  return (
    <div className={`popover-tablist${separatePanels ? " view-tabs" : " range-tabs"}`} role="tablist" aria-label={label}>
      {values.map((key, index) => (
        <button
          key={key}
          id={`${id}-tab-${key}`}
          ref={(node) => { refs.current[index] = node; }}
          type="button"
          role="tab"
          className="popover-tab"
          aria-controls={separatePanels ? `${id}-panel-${key}` : `${id}-panel`}
          aria-selected={key === value}
          tabIndex={key === value ? 0 : -1}
          onClick={() => onChange(key)}
          onKeyDown={(event) => onKeyDown(index, event)}
        >
          {getLabel(key)}
        </button>
      ))}
    </div>
  );
}

function QuotaFocus({ focus, loading, previousReading, openCycle, lite, onShowTool }: {
  focus: ReturnType<typeof selectQuotaFocus>;
  loading: boolean;
  previousReading: boolean;
  openCycle: number;
  lite: boolean;
  onShowTool?: () => void;
}) {
  const { lowest, staleCount } = focus;
  const health = previousReading ? "neutral" : lowest?.window.health ?? "neutral";
  return (
    <section className="pop-focus" data-health={health} aria-labelledby="pop-focus-title">
      <div className="pop-focus-line">
        <div className="pop-focus-label">
          <Icon name="bell" size={13} />
          <h2 id="pop-focus-title">{lowest && previousReading ? L("上次读数中的最低额度") : L("当前最低额度")}</h2>
        </div>
        {lowest ? (
          <>
            <span className="pop-focus-tool">{formatToolQuotaHeading(lowest.tool.name, lowest.window.label)}</span>
            <strong className="pop-focus-reading">{Math.round(lowest.window.remainingPct)}%</strong>
            <span className="pop-focus-reset">{lowest.window.reset == null ? L("重置时间未知") : L("%@ 后重置", Fmt.countdown(lowest.window.reset))}</span>
            {staleCount > 0 && <span className="pop-focus-reset">{L("%@ 个窗口已过期", staleCount)}</span>}
            {onShowTool && <button className="pop-focus-link" type="button" onClick={onShowTool} aria-label={L("查看工具详情")} title={L("查看工具详情")}><Icon name="chevron.right" size={12} /></button>}
          </>
        ) : (
          <span className="pop-focus-reset">{loading ? L("额度更新中…") : staleCount ? L("额度数据已过期") : L("额度不可用")}</span>
        )}
      </div>
      {lowest && !previousReading && <QuotaPrism key={openCycle} remaining={lowest.window.remainingPct} lite={lite} />}
    </section>
  );
}

function QuotaRow({ quota, nowMs, previousReading }: { quota: HudQuotaWindow; nowMs: number; previousReading: boolean }) {
  const stale = quotaWindowIsStale(quota, nowMs);
  const label = formatQuotaWindowLabel(quota.label);
  return (
    <div className="pop-quota-row" data-health={stale || previousReading ? "neutral" : quota.health}>
      <span className="pop-quota-lbl" title={label}>{label}</span>
      {stale ? (
        <span className="pop-quota-stale">{L("额度数据已过期")}</span>
      ) : (
        <>
          <span className="pop-quota-bar" aria-hidden="true">
            <span className="pop-quota-fill" style={{ width: `${quota.remainingPct}%` }} />
          </span>
          <span className="pop-quota-pct" title={previousReading ? L("上次读到的额度，尚未刷新") : undefined}>{Math.round(quota.remainingPct)}%</span>
          {quota.reset != null && <span className="pop-quota-reset" title={L("%@ 后重置", Fmt.countdown(quota.reset))}>{Fmt.countdown(quota.reset)}</span>}
        </>
      )}
    </div>
  );
}

const WITH_HEADER_TOKENS = { hasHeaderTokens: true };
const WITHOUT_HEADER_TOKENS = { hasHeaderTokens: false };

const ToolCardBody = memo(function ToolCardBody({ spec, ctx, hasHeaderTokens }: { spec: CardSpec; ctx: CardContext; hasHeaderTokens: boolean }) {
  return (
    <CompactCards.Provider value={hasHeaderTokens ? WITH_HEADER_TOKENS : WITHOUT_HEADER_TOKENS}>
      {safe(() => spec.render(ctx), <span className="pop-quota-stale">{L("暂无数据")}</span>)}
    </CompactCards.Provider>
  );
});

function ToolCard({ spec, ctx, metric, tokens, account, open, onToggle, nowMs, previousReading }: {
  spec: CardSpec;
  ctx: CardContext;
  metric?: HudToolEntry;
  tokens: number;
  account: boolean;
  open: boolean;
  onToggle: () => void;
  nowMs: number;
  previousReading: boolean;
}) {
  const cost = metric?.todayCost ?? 0;
  const quotas = !open && metric ? orderedQuotaWindows(metric, nowMs).slice(0, 2) : [];
  const drawerId = `pop-tool-${spec.id}`;
  const [animateDrawer, setAnimateDrawer] = useState(false);
  return (
    <article className="pop-card">
      <button id={`${drawerId}-trigger`} type="button" className="pop-expand-trigger" aria-expanded={open} aria-controls={drawerId} onClick={() => {
        setAnimateDrawer(true);
        onToggle();
      }}>
        <span className="pop-card-marker" style={{ background: rgba(spec.tint) }} aria-hidden="true" />
        <span className="pop-card-title">{typeof spec.name === "function" ? spec.name() : spec.name}</span>
        <span className="pop-card-stats">
          {tokens > 0 && <span title={account ? L("账号级 Token") : L("本地日志 Token")}>{Fmt.human(tokens)}</span>}
          {cost > 0 && <span className="pop-card-cost" title={L("估算成本")}>{Fmt.dollars(cost)}</span>}
        </span>
        <Icon name="chevron.right" size={12} />
      </button>
      {!open && (quotas.length > 0 || metric?.stale) && (
        <div className="pop-quotas">
          {quotas.map((quota) => <QuotaRow key={quota.id} quota={quota} nowMs={nowMs} previousReading={previousReading} />)}
          {quotas.length === 0 && <span className="pop-quota-stale">{L("额度数据已过期")}</span>}
        </div>
      )}
      <div id={drawerId} hidden={!open} className="pop-drawer" data-animate={animateDrawer || undefined}>
        {open && <ToolCardBody spec={spec} ctx={ctx} hasHeaderTokens={tokens > 0} />}
      </div>
    </article>
  );
}

function EmptyState({ range, loading, error, refresh }: { range: RangeKey; loading: boolean; error: string | null; refresh: () => void }) {
  if (loading && !error) {
    return <div className="page-loading pop-empty" role="status"><span className="spinner" />{L("加载中…")}</div>;
  }
  return (
    <div className="pop-empty">
      <Icon name={error ? "exclamationmark.triangle.fill" : "square.grid.2x2"} size={23} />
      <strong>{error ? L("加载失败") : L("%@暂无工具数据", rangeLabel(range))}</strong>
      <p>{error ? L("刷新失败时，可重试或前往设置查看诊断。") : L("在支持的工具中产生用量后刷新，或检查工具与额度设置。")}</p>
      <div className="pop-empty-actions">
        <button type="button" className="popover-btn" onClick={refresh}>{L("立即刷新")}</button>
        {inTauri && <button type="button" className="popover-btn" onClick={() => void openSettingsWindow(error ? "system" : "tools")}>{error ? L("打开设置") : L("工具与额度")}</button>}
      </div>
    </div>
  );
}

export function PopoverApp() {
  const prefVersion = usePrefsVersion();
  const { usage, error, refreshing, previewing, lastUpdated, refresh } = useUsageStore();
  const detail = useQuotaDetail();
  const [view, setView] = useState<View>("tools");
  const [historyVisited, setHistoryVisited] = useState(false);
  const [range, setRange] = useState<RangeKey>("today");
  const [hudVisible, setHudVis] = useState(true);
  const [panelShortcut, setPanelShortcut] = useState(DEFAULT_HUD_CONFIG.global_shortcut);
  const [hudShortcut, setHudShortcut] = useState(DEFAULT_HUD_CONFIG.hud_shortcut);
  const [isMac, setIsMac] = useState(guessIsMac);
  const [awake, setAwake] = useState(false);
  const [updateState, setUpdateState] = useState<SharedUpdateState | null>(null);
  const [collapsedCards, setCollapsedCards] = useState(storedCollapsedCards);
  const [jumpTool, setJumpTool] = useState<string | null>(null);
  const [copyFooter, setCopyFooter] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now);
  const [openCycle, setOpenCycle] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const masked = privacyMaskEnabled();
  const lite = getPref<boolean>(LITE_EFFECTS_KEY, false) === true;
  const previousReading = previewing || Boolean(error);
  const readingMotionEnabled = !lite && !previousReading && view === "tools";
  const readingMotion = useMemo(() => ({ enabled: readingMotionEnabled, range }), [readingMotionEnabled, range]);

  useEffect(() => {
    loadQuotaDetail(false, true);
    void fetchHudState().then((cfg) => {
      setHudVis(cfg.visible);
      setPanelShortcut((cfg.global_shortcut ?? "").trim());
      setHudShortcut((cfg.hud_shortcut ?? "").trim());
    });
    void fetchPlatformInfo().then(([os]) => setIsMac(os === "macos"));
    void fetchSharedUpdateState().then((st) => st && setUpdateState(st));
    if (inTauri) void call<boolean>("keep_awake_active").then((v) => setAwake(Boolean(v)));
  }, []);

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") void hidePopover();
      if (!e.repeat && e.key.toLowerCase() === "r" && !e.metaKey && !e.ctrlKey && !e.altKey &&
          !(e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)))) {
        refreshRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", clearPopoverFocus);
    const tick = window.setInterval(() => setNowMs(Date.now()), CLOCK_TICK_MS);
    let disposed = false;
    let offs: (() => void)[] = [];
    if (inTauri) {
      void import("@tauri-apps/api/event").then(async ({ listen }) => {
        const listeners = await Promise.all([
          listen<{ visible: boolean; global_shortcut?: string; hud_shortcut?: string }>("tokpulse://hud-state", ({ payload }) => {
            if (disposed) return;
            setHudVis(payload.visible);
            if (typeof payload.global_shortcut === "string") setPanelShortcut(payload.global_shortcut.trim());
            if (typeof payload.hud_shortcut === "string") setHudShortcut(payload.hud_shortcut.trim());
          }),
          listen<SharedUpdateState>("tokpulse://update-state", (e) => {
            if (!disposed) setUpdateState(e.payload);
          }),
          listen("tokpulse://popover-shown", () => {
            if (disposed) return;
            setNowMs(Date.now());
            setOpenCycle((cycle) => cycle + 1);
            setView("tools");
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
      }).catch((err) => console.error("TokPulse popover listeners failed", err));
    }
    return () => {
      disposed = true;
      offs.forEach((off) => off());
      window.clearInterval(tick);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", clearPopoverFocus);
    };
  }, []);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);
  useEffect(() => {
    if (lite || (inTauri && openCycle === 0)) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches) return;
    const animation = shellRef.current?.animate([
      { opacity: 0.45, transform: "translateY(-9px) scale(.985)" },
      { opacity: 1, transform: "translateY(2px) scale(1)", offset: 0.68 },
      { opacity: 1, transform: "none" },
    ], { duration: 345, easing: "cubic-bezier(.2,.75,.24,1)" });
    const cancelMotion = () => animation?.cancel();
    motion.addEventListener("change", cancelMotion);
    return () => {
      cancelMotion();
      motion.removeEventListener("change", cancelMotion);
    };
  }, [lite, openCycle]);
  useEffect(() => {
    if (!jumpTool) return;
    const target = document.getElementById(`pop-tool-${jumpTool}-trigger`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
    setJumpTool(null);
  }, [jumpTool]);

  const threshold = hudAlertThreshold();
  const quotaReading = useMemo(() => ({ threshold, nowMs, previousReading }), [threshold, nowMs, previousReading]);
  const tools = useMemo(() => extractPopoverTools(usage, threshold, range), [usage, threshold, range]);
  useEffect(() => {
    let nextReset = Infinity;
    for (const tool of tools) {
      for (const { reset } of tool.windows) {
        if (reset != null && reset * 1000 > nowMs) nextReset = Math.min(nextReset, reset * 1000);
      }
    }
    const delay = nextReset - Date.now();
    if (delay > CLOCK_TICK_MS) return;
    const timer = window.setTimeout(() => setNowMs(Date.now()), Math.max(0, delay + 1));
    return () => window.clearTimeout(timer);
  }, [tools, nowMs]);
  const visible = useMemo(() => {
    return CARDS.filter((spec) => getPref(spec.visibleKey, spec.visibleDefault));
    // getPref is backed by an external store subscription, not React state.
  }, [prefVersion]);
  const visibleIds = useMemo(() => new Set(visible.map(({ id }) => id)), [visible]);
  const focus = selectQuotaFocus(tools.filter(({ id }) => visibleIds.has(id)), nowMs);
  const metrics = useMemo(() => new Map(tools.map((tool) => [tool.id, tool])), [tools]);
  const grokPeriodElapsed = quotaResetElapsed((usage?.grok as GrokStat | undefined)?.reset, nowMs);
  // Preferences and language are external to the card context; invalidate on their version too.
  const ctx = useMemo<CardContext | null>(() => {
    if (!usage) return null;
    const grok = usage.grok as GrokStat | undefined;
    // Grok's product shares use the same quota window and are not separate live readings.
    const cardUsage = grokPeriodElapsed && grok?.products?.length ? { ...usage, grok: { ...grok, products: [] } } : usage;
    return { usage: cardUsage, range, rangeLabel: rangeLabel(range), refreshing, previewing, pref: getPref, quotaDetail: detail.payload };
  }, [usage, range, refreshing, previewing, detail.payload, prefVersion, grokPeriodElapsed]);
  const ordered = useMemo(() => ctx
    ? sortedUsageCards(visible.filter((spec) => safe(() => spec.active(ctx), false)), ctx.usage, ctx.range, pinnedToolIds())
    : [], [ctx, visible]);
  const cards = useMemo(() => ctx ? ordered.map((spec) => {
    const tokens = cardTokens(spec.id, ctx.usage, ctx.range);
    return {
      spec,
      tokens: Number.isFinite(tokens) ? Math.max(0, tokens) : 0,
      account: ACCOUNT_TOKEN_CARDS.has(spec.id),
      metric: metrics.get(spec.id),
    };
  }) : [], [ctx, ordered, metrics]);
  const orderedIds = cards.map(({ spec }) => spec.id).join(",");
  // A provider account can cover more than this device. Never add it to the local log total.
  let localTokens = 0;
  let accountTokens = 0;
  let cost = 0;
  let fastest: HudToolEntry | undefined;
  for (const card of cards) {
    if (card.account) accountTokens += card.tokens;
    else localTokens += card.tokens;
    cost += card.metric?.todayCost ?? 0;
    if ((card.metric?.tps ?? 0) > (fastest?.tps ?? 0)) fastest = card.metric;
  }
  const focusTool = focus.lowest && visible.find(({ id }) => id === focus.lowest?.tool.id);
  const canShowFocusTool = focusTool && ctx && safe(() => focusTool.active({ ...ctx, range: "today", rangeLabel: rangeLabel("today") }), false);
  const popoverShortcut = formatShortcutLabel(panelShortcut, isMac);
  const hudShortcutLabel = formatShortcutLabel(hudShortcut, isMac);

  const setCardOpen = (id: string, open: boolean) => {
    const next = open ? collapsedCards.filter((entry) => entry !== id) : [...new Set([...collapsedCards, id])];
    setCollapsedCards(next);
    setPref(COLLAPSED_CARDS_KEY, next);
  };

  const copySummaryImage = async () => {
    if (!usage) return;
    const { copyUsageImage, currentShareVisibility } = await import("../lib/share");
    if (await copyUsageImage(usage, range, currentShareVisibility(), lastUpdated)) {
      setCopyFooter(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopyFooter(false), 1600);
    }
  };

  return (
    <div className="popover-stage">
      <div className="popover-shell pop-prism" ref={shellRef} data-effects={lite ? "lite" : "full"} data-refreshing={refreshing || undefined}>
        {!lite && <PrismBackdrop key={openCycle} />}
        <header className="popover-head">
          <div className="popover-brand">
            <TokPulseLogo size={24} />
            <div className="popover-brand-meta">
              <span className="popover-brand-title">TokPulse</span>
              <span className="popover-brand-stamp" data-error={Boolean(error)} title={lastUpdated}>
                <span className={`rail-live-dot${refreshing ? " busy" : ""}`} aria-hidden="true" />
                <span className="popover-truncate">{lastUpdated}</span>
              </span>
            </div>
          </div>
          <div className="popover-head-actions">
            {updateState?.available_version && (
              <TipWrap text={L("点击更新到 v%@", updateState.available_version)}>
                <button type="button" className="popover-update-pill" onClick={() => {
                  if (updateState.mode === "native") void requestUpdateAction("install");
                  else void openSettingsWindow("system");
                }}>
                  <Icon name="arrow.up.circle" size={13} />
                  {updateState.status === "downloading" ? L("正在下载 %@%%", updateState.progress ?? 0) : `v${updateState.available_version}`}
                </button>
              </TipWrap>
            )}
            <ToolbarButton icon="arrow.clockwise" label={refreshing ? L("额度更新中…") : L("立即刷新")} shortcut="R" busy={refreshing} disabled={refreshing} onClick={refresh} />
            <ToolbarButton icon="maximize" label={L("打开主面板")} onClick={() => void openMainWindow(range)} />
            <ToolbarButton icon="gearshape" label={L("打开设置")} onClick={() => void openSettingsWindow()} />
          </div>
        </header>

        <div className="popover-scroll" ref={scrollRef}>
          <QuotaFocus focus={focus} loading={previewing || (!usage && !error)} previousReading={previousReading} openCycle={lite ? 0 : openCycle} lite={lite} onShowTool={canShowFocusTool ? () => {
            setView("tools");
            setRange("today");
            setCardOpen(focusTool.id, true);
            setJumpTool(focusTool.id);
          } : undefined} />
          {usage && error && <div className="pop-refresh-error" role="status">{L("刷新失败，仍在显示上次数据。")}</div>}
          <Tabs id="pop-view" label={L("弹窗视图")} values={VIEWS} value={view} onChange={(next) => {
            setView(next);
            if (next === "history") setHistoryVisited(true);
          }} separatePanels getLabel={(key) => key === "tools" ? L("运行概览") : L("额度趋势")} />

          <section className="popover-pane popover-view" id="pop-view-panel-tools" role="tabpanel" aria-labelledby="pop-view-tab-tools" hidden={view !== "tools"}>
            <div className="pop-range-summary">
              <Tabs id="pop-range" label={L("用量时间范围")} values={DISPLAY_RANGES} value={range} onChange={setRange} getLabel={rangeLabel} />
              {cards.length > 0 && (
                <dl className="pop-usage-stats" aria-label={L("%@可见卡片用量", rangeLabel(range))}>
                  {(localTokens > 0 || accountTokens === 0) && <div><dt>{L("本地日志 Token")}</dt><dd>{Fmt.human(localTokens)}</dd></div>}
                  {accountTokens > 0 && <div><dt>{L("账号级 Token")}</dt><dd>{Fmt.human(accountTokens)}</dd></div>}
                  {cost > 0 && <div><dt title={L("成本按公开 API 单价估算，非订阅实付")}>{L("估算成本")}</dt><dd>{Fmt.dollars(cost)}</dd></div>}
                  {fastest?.tps != null && (
                    <div title={fastest.name}><dt>{L("最高工具均速")}</dt><dd>{Fmt.tps(fastest.tps)}</dd></div>
                  )}
                </dl>
              )}
            </div>
            <div className="popover-pane" id="pop-range-panel" role="tabpanel" aria-labelledby={`pop-range-tab-${range}`}>
              {ctx && cards.length > 0 ? (
                <>
                  <CompactReadingMotion.Provider value={readingMotion}>
                    <CompactQuotaReading.Provider value={quotaReading}>
                      <ToolGrid cardIds={orderedIds}>
                        {cards.map(({ spec, tokens, account, metric }) => {
                          const open = !collapsedCards.includes(spec.id);
                          return <ToolCard key={spec.id} spec={spec} ctx={ctx} metric={metric} tokens={tokens} account={account} nowMs={nowMs} previousReading={previousReading} open={open} onToggle={() => setCardOpen(spec.id, !open)} />;
                        })}
                      </ToolGrid>
                    </CompactQuotaReading.Provider>
                  </CompactReadingMotion.Provider>
                  {cost > 0 && <p className="pop-cost-note">{L("成本按公开 API 单价估算，非订阅实付")}</p>}
                </>
              ) : <EmptyState range={range} loading={!usage && !error} error={error} refresh={refresh} />}
            </div>
          </section>
          <section className="popover-pane popover-view" id="pop-view-panel-history" role="tabpanel" aria-labelledby="pop-view-tab-history" hidden={view !== "history"}>
            {historyVisited && <QuotaDailySection />}
          </section>
        </div>

        <footer className="popover-foot">
          <div className="popover-foot-meta">
            {popoverShortcut && <span className="popover-shortcut-meta" title={L("按 %@ 随时开关状态栏弹层", popoverShortcut)}><kbd>{popoverShortcut}</kbd><span>{L("开关弹层")}</span></span>}
          </div>
          <div className="popover-foot-actions">
            <TipWrap text={lite ? L("恢复棱镜动效") : L("减少动画和光效，保留全部数据")}>
              <button type="button" className={`popover-btn popover-effects-btn${lite ? " active" : ""}`} aria-pressed={lite} aria-label={L("轻量模式")} onClick={() => setPref(LITE_EFFECTS_KEY, !lite)}>
                <Icon name={lite ? "bolt.fill" : "sparkles"} size={13} />
                <span>{L("轻量模式")}</span>
              </button>
            </TipWrap>
            {inTauri && <ToolbarButton icon="panel.top" label={L("悬浮胶囊")} tip={hudVisible ? L("点击隐藏桌面悬浮胶囊") : L("点击显示桌面悬浮胶囊")} shortcut={hudShortcutLabel} pressed={hudVisible} onClick={() => void setHudVisible(!hudVisible).then((next) => setHudVis(next.visible))} />}
            <ToolbarButton icon={masked ? "eye.off" : "eye"} label={L("隐私脱敏")} pressed={masked} onClick={() => setPrivacyMask(!masked)} />
            {inTauri && <ToolbarButton icon={awake ? "cup.and.saucer.fill" : "cup.and.saucer"} label={L("防休眠")} pressed={awake} onClick={() => void call<boolean>("set_keep_awake", { on: !awake }).then((next) => setAwake(next ?? !awake))} />}
            <ToolbarButton icon={copyFooter ? "checkmark" : "photo.on.rectangle"} label={copyFooter ? L("已复制分享图到剪贴板") : L("分享图")} disabled={!usage} onClick={() => void copySummaryImage()} />
            {inTauri && <ToolbarButton icon="power" label={L("退出")} tip={L("退出 TokPulse 后台服务与窗口")} danger onClick={() => void call("quit_app")} />}
          </div>
        </footer>
      </div>
    </div>
  );
}
