import { ToolMark } from "../ui/ToolMark";
import { quotaPercent } from "../lib/quotaPercent";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CARDS } from "../cards/registry";
import type { GrokStat } from "../cards/grok";
import type { CardContext, CardSpec } from "../cards/spec";
import type { HudQuotaWindow, HudToolEntry } from "../hud/hudMetrics";
import { summarizeCards } from "../lib/cardSummary";
import { pinnedToolIds, sortedUsageCards } from "../lib/cardOrder";
import { call, inTauri } from "../lib/collector";
import * as Fmt from "../lib/fmt";
import { DEFAULT_HUD_CONFIG, fetchHudState, hudAlertThreshold } from "../lib/hudPrefs";
import { L } from "../lib/i18n";
import { fetchPlatformInfo } from "../lib/native";
import { getPref, setPref, usePrefsVersion } from "../lib/prefs";
import { QuickActions, RangePicker } from "../ui/QuickActions";
import { loadQuotaDetail, useQuotaDetail } from "../lib/quotaDetail";
import { extractPopoverTools, orderedQuotaWindows, quotaResetElapsed, quotaWindowIsStale } from "../lib/quotaFocus";
import { formatQuotaWindowLabel } from "../lib/quotaLabel";
import { formatShortcutLabel, guessIsMac } from "../lib/shortcutFormat";
import { rangeLabel, useUsageStore } from "../lib/store";
import { expiredObservation, popoverReading } from "../lib/usageSnapshot";
import { hidePopover, openMainWindow, openSettingsWindow } from "../lib/surface";
import { collapsedTools, setToolsOpen } from "../lib/toolDisplay";
import type { RangeKey } from "../lib/types";
import { fetchSharedUpdateState, requestUpdateAction, type SharedUpdateState } from "../lib/updater";
import { Icon, TokPulseLogo } from "../ui/Icon";
import { CompactCards, CompactQuotaReading, CompactReadingMotion } from "../ui/kit";
import { HelpLabel, TipWrap } from "../ui/Tooltip";
import { rgba } from "../ui/theme";
import { SceneBanner } from "../themes/SceneCanvas";
import { BlossomDrift } from "./QuotaArt";
import { Atmosphere } from "../themes/Atmosphere";
import { LITE_EFFECTS_KEY, useAppearance } from "../themes/appearance";
import { ATTENTION_KEY, SMART, attentionChoice, pinnedValues, trackActivity, visibleAttention, type Activity } from "./attention";
import { QuickBrief, LiveLimits } from "./QuickBrief";
import { BASE_HEIGHT, quotaOverview, startView, START_VIEW, popoverHeight, usageChange, usageReading, VIEWS, type Reading, type View } from "./brief";
import { QuotaDailySection } from "./QuotaDailySection";
import { antigravityRecovery } from "./antigravity";
import { ToolGrid } from "./ToolGrid";
import "./popover.css";


const COLLAPSED_CARDS_KEY = "popoverCollapsedCards";
const CLOCK_TICK_MS = 30_000;

function PopoverUpdate({ state }: { state: SharedUpdateState }) {
  const [requestFailed, setRequestFailed] = useState(false);
  const { status, mode, progress, available_version: version } = state;
  const busy = status === "downloading" || status === "ready" || status === "checking";
  const manual = mode === "release";
  const retry = requestFailed || status === "error";
  const text = status === "checking" ? L("正在检查…") :
    status === "ready" ? L("正在重启…") :
    status === "restartRequired" ? L("重试重启") :
    status === "downloading" ? (progress === 100 ? L("正在安装") :
      progress == null ? L("正在下载…") : L("正在下载 %@%%", progress)) :
    manual ? (retry ? L("重试下载") : L("下载 v%@", version)) :
    retry ? L("重试更新") : L("更新至 v%@", version);
  const hint = manual ? L("此版本需手动安装，点击前往下载") :
    status === "restartRequired" ? L("已安装，点击重新启动 TokPulse") :
    L("下载并验证 v%@，安装后自动重启 TokPulse", version);
  return (
    <TipWrap text={busy ? text : hint}>
      <button type="button" className="popover-update-pill" disabled={busy} aria-live="polite"
        aria-label={busy ? text : text + " · " + hint}
        onClick={() => {
          setRequestFailed(false);
          void requestUpdateAction("install").catch(() => setRequestFailed(true));
        }}>
        <Icon name={manual ? "download" : "arrow.up.circle"} size={15} />
        <span>{text}</span>
        {status === "downloading" && progress != null && <i style={{ width: progress + "%" }} />}
      </button>
    </TipWrap>
  );
}

function storedCollapsedCards(): string[] {
  const value = getPref<unknown>(COLLAPSED_CARDS_KEY, null);
  return collapsedTools(value, CARDS.map((card) => card.id));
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

function ToolbarButton({ icon, label, shortcut, disabled, busy, onClick }: {
  icon: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  busy?: boolean;
  onClick: () => void;
}) {
  return (
    <TipWrap text={label} shortcut={shortcut || undefined}>
      <button
        type="button"
        className="popover-btn icon-only"
        aria-label={label}
        aria-busy={busy || undefined}
        disabled={disabled}
        onClick={onClick}
      >
        <Icon name={icon} size={14} />
      </button>
    </TipWrap>
  );
}

function Tabs<T extends string>({ id, label, values, value, onChange, getLabel }: {
  id: string;
  label: string;
  values: readonly T[];
  value: T;
  onChange: (value: T) => void;
  getLabel: (value: T) => string;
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
    <div className="popover-tablist view-tabs" role="tablist" aria-label={label}>
      {values.map((key, index) => (
        <button
          key={key}
          id={`${id}-tab-${key}`}
          ref={(node) => { refs.current[index] = node; }}
          type="button"
          role="tab"
          className="popover-tab"
          aria-keyshortcuts={String(index + 1)}
          aria-controls={`${id}-panel-${key}`}
          aria-selected={key === value}
          tabIndex={key === value ? 0 : -1}
          onClick={() => onChange(key)}
          onKeyDown={(event) => onKeyDown(index, event)}
        >
          <kbd aria-hidden="true">{index + 1}</kbd>{getLabel(key)}
        </button>
      ))}
    </div>
  );
}

function QuotaRow({ quota, nowMs, previousReading }: { quota: HudQuotaWindow; nowMs: number; previousReading: boolean }) {
  const stale = quotaWindowIsStale(quota, nowMs);
  const label = formatQuotaWindowLabel(quota.label);
  return (
    <div className="pop-quota-row" data-health={stale || previousReading ? "neutral" : quota.health}>
      <span className="pop-quota-lbl" title={label}>{L("%@ 剩余", label)}</span>
      {stale ? (
        <span className="pop-quota-stale">{L("额度数据已过期")}</span>
      ) : (
        <>
          <span className="pop-quota-bar" aria-hidden="true">
            <span className="pop-quota-fill" style={{ width: `${quota.remainingPct}%` }} />
          </span>
          <span className="pop-quota-pct" title={previousReading ? L("上次读到的额度，尚未刷新") : undefined}>{quotaPercent(quota.remainingPct)}</span>
          {quota.reset != null && <span className="pop-quota-reset" title={L("%@ 后重置", Fmt.countdown(quota.reset))}>{L("%@ 后重置", Fmt.countdown(quota.reset))}</span>}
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

function ToolCard({ spec, ctx, metric, tokens, account, cny, open, onToggle, nowMs, previousReading }: {
  spec: CardSpec;
  ctx: CardContext;
  metric?: HudToolEntry;
  tokens: number;
  account: boolean;
  cny: number;
  open: boolean;
  onToggle: () => void;
  nowMs: number;
  previousReading: boolean;
}) {
  const cost = metric?.todayCost ?? 0;
  const app = spec.id === "gemini_app" ? ctx.usage.gemini_app?.ranges?.[ctx.range] : null;
  const quotas = !open && metric ? orderedQuotaWindows(metric, nowMs).slice(0, 2) : [];
  const drawerId = `pop-tool-${spec.id}`;
  const [animateDrawer, setAnimateDrawer] = useState(false);
  return (
    <article className="pop-card" style={{ borderInlineStartColor: rgba(spec.tint) }}>
      <button id={`${drawerId}-trigger`} type="button" className="pop-expand-trigger" aria-expanded={open} aria-controls={drawerId} onClick={() => {
        setAnimateDrawer(true);
        onToggle();
      }}>
        <span className="pop-card-caption">
          <span className="pop-card-id">
            <ToolMark spec={spec} />
            <span className="pop-card-title">{typeof spec.name === "function" ? spec.name() : spec.name}</span>
          </span>
          <span className="pop-card-stats">
            {app && !open && <span>{L("%@ 会话 · %@ 条回复", app.sessions, app.replies)}</span>}
            {tokens > 0 && <span title={account ? L("账号级 Token") : L("本地日志 Token")}>{Fmt.human(tokens)} Token</span>}
            {(cost > 0 || cny > 0) && <span className="pop-card-cost" title={L("估算成本")}>≈ {Fmt.nativeMoney(cost, cny)}</span>}
          </span>
        </span>
        <span className="pop-detail-label">{open ? L("收起") : L("详情")}</span>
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
  const { usage, error, refreshing, previewing, lastUpdated, refresh, source, updatedAt, quotaDaily } = useUsageStore();
  const detail = useQuotaDetail();
  const { surfaceVisible, level, lite, theme, motion, reduced } = useAppearance();
  const home = startView(getPref(START_VIEW, null));
  const [view, setView] = useState<View>(home);
  const [toolRange, setToolRange] = useState<RangeKey>("today");
  const range = view === "tools" ? toolRange : "today";
  const [pickedLimit, setPickedLimit] = useState("");
  const lastSeen = useRef<Reading | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [before, setBefore] = useState<Reading | null>(null);
  const [panelShortcut, setPanelShortcut] = useState(DEFAULT_HUD_CONFIG.global_shortcut);
  const [isMac, setIsMac] = useState(guessIsMac);
  const [updateState, setUpdateState] = useState<SharedUpdateState | null>(null);
  const [collapsedCards, setCollapsedCards] = useState(storedCollapsedCards);
  const [jumpTool, setJumpTool] = useState<string | null>(null);
  const [clock, setNowMs] = useState(Date.now);
  // The leader can publish a new minute's sample before the next countdown tick.
  const nowMs = Math.max(clock, updatedAt ?? 0);
  const [openCycle, setOpenCycle] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const requestedHeight = useRef(BASE_HEIGHT);
  const offerMotion = lite && theme.id !== "classic" && !reduced && motion !== "still";
  const readingMode = popoverReading(source, updatedAt, error, nowMs);
  const live = readingMode === "live";
  const previousReading = !live;
  const readingMotionEnabled = level !== "still" && !lite && !previousReading && view === "tools";
  const readingMotion = useMemo(() => ({ enabled: readingMotionEnabled, range }), [readingMotionEnabled, range]);

  const showView = useCallback((next: View) => {
    setPickedLimit("");
    setView(next);
    scrollRef.current?.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    if (view === "tools" && surfaceVisible) loadQuotaDetail(false, true);
  }, [view, surfaceVisible]);
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!inTauri || !surfaceVisible || !scroll) return;
    const resize = (height: number) => {
      if (height === requestedHeight.current) return;
      requestedHeight.current = height;
      void call("set_popover_height", { height }).catch((error) => console.error("Popover resize failed", error));
    };
    const pane = scroll.querySelector<HTMLElement>(".popover-pane:not([hidden])");
    if (!pane || view === "brief") {
      resize(BASE_HEIGHT);
      return;
    }

    // Measure the natural pane, not scrollHeight, which cannot shrink below the viewport.
    const fit = () => {
      const frame = window.innerHeight - scroll.clientHeight;
      const content = pane.offsetTop + pane.offsetHeight + parseFloat(getComputedStyle(scroll).paddingBottom);
      resize(popoverHeight(frame, content));
    };
    const observer = new ResizeObserver(fit);
    observer.observe(pane);
    observer.observe(scroll);
    return () => observer.disconnect();
  }, [view, surfaceVisible, openCycle, previousReading]);
  useEffect(() => {
    if (!surfaceVisible) return;
    setNowMs(Date.now());
    const tick = window.setInterval(() => setNowMs(Date.now()), CLOCK_TICK_MS);
    return () => window.clearInterval(tick);
  }, [surfaceVisible]);

  useEffect(() => {
    void fetchHudState().then((cfg) => {
      setPanelShortcut((cfg.global_shortcut ?? "").trim());
    });
    void fetchPlatformInfo().then(([os]) => setIsMac(os === "macos"));
  }, []);

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape") {
        void hidePopover();
        return;
      }
      if (e.target instanceof HTMLSelectElement) return;
      if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && /^[123]$/.test(e.key) &&
          !(e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)))) {
        e.preventDefault();
        showView(VIEWS[Number(e.key) - 1]);
      }
      if (!e.repeat && e.key.toLowerCase() === "r" && !e.metaKey && !e.ctrlKey && !e.altKey &&
          !(e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)))) {
        refreshRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", clearPopoverFocus);
    let disposed = false;
    let offs: (() => void)[] = [];
    if (inTauri) {
      void import("@tauri-apps/api/event").then(async ({ listen }) => {
        let revision = 0;
        function syncUpdate() {
          const request = ++revision;
          void fetchSharedUpdateState().then((state) => {
            if (!disposed && request === revision && state) setUpdateState(state);
          }).catch(() => {});
        }
        const listeners = await Promise.all([
          listen<{ global_shortcut?: string }>("tokpulse://hud-state", ({ payload }) => {
            if (disposed) return;
            if (typeof payload.global_shortcut === "string") setPanelShortcut(payload.global_shortcut.trim());
          }),
          listen<SharedUpdateState>("tokpulse://update-state", (e) => {
            revision++;
            if (!disposed) setUpdateState(e.payload);
          }),
          // Freeze the last visible reading, not the newer snapshots received while hidden.
          listen("tokpulse://popover-hidden", () => {
            if (!disposed) setBefore(lastSeen.current);
          }),
          listen("tokpulse://popover-shown", () => {
            if (disposed) return;
            requestedHeight.current = BASE_HEIGHT;
            syncUpdate();
            setNowMs(Date.now());
            setOpenCycle((cycle) => cycle + 1);
            showView(startView(getPref(START_VIEW, null)));
            clearPopoverFocus();
            window.requestAnimationFrame(clearPopoverFocus);
          }),
        ]);
        if (disposed) listeners.forEach((off) => off());
        else {
          offs = listeners;
          syncUpdate();
        }
      }).catch((err) => console.error("TokPulse popover listeners failed", err));
    }
    return () => {
      disposed = true;
      offs.forEach((off) => off());
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", clearPopoverFocus);
    };
  }, [showView]);
  useEffect(() => {
    if (!surfaceVisible || lite || (inTauri && openCycle === 0) || document.documentElement.dataset.motion === "still") return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches) return;
    const animation = shellRef.current?.animate([
      { opacity: 0.45, transform: "translateY(-9px) scale(.985)" },
      { opacity: 1, transform: "translateY(2px) scale(1)", offset: 0.68 },
      { opacity: 1, transform: "none" },
    ], { duration: 215, easing: "cubic-bezier(.2,.75,.24,1)" });
    const cancelMotion = () => animation?.cancel();
    motion.addEventListener("change", cancelMotion);
    return () => {
      cancelMotion();
      motion.removeEventListener("change", cancelMotion);
    };
  }, [lite, openCycle, surfaceVisible]);
  useEffect(() => {
    if (!jumpTool) return;
    const target = document.getElementById(`pop-tool-${jumpTool}-trigger`);
    target?.focus({ preventScroll: true });
    target?.closest("article")?.scrollIntoView({ block: "start" });
    setJumpTool(null);
  }, [jumpTool]);

  const threshold = hudAlertThreshold();
  const quotaReading = useMemo(() => ({ threshold, nowMs, previousReading }), [threshold, nowMs, previousReading]);
  const oldReading = useMemo(() => ({ threshold, nowMs, previousReading: true }), [threshold, nowMs]);
  const tools = useMemo(() => extractPopoverTools(usage, threshold, range), [usage, threshold, range]);
  useEffect(() => {
    if (!surfaceVisible) return;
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
  }, [tools, nowMs, surfaceVisible]);
  const visible = useMemo(() => {
    return CARDS.filter((spec) => getPref(spec.visibleKey, spec.visibleDefault));
    // getPref is backed by an external store subscription, not React state.
  }, [prefVersion]);
  const visibleIds = useMemo(() => new Set(visible.map(({ id }) => id)), [visible]);
  const preference = useMemo(() => visibleAttention(attentionChoice(getPref(ATTENTION_KEY, SMART)), visibleIds),
    [visibleIds, prefVersion]);
  const activeTools = useMemo(() => tools.filter(({ id }) => visibleIds.has(id)), [tools, visibleIds]);
  useLayoutEffect(() => {
    if (!live || !updatedAt || !usage) return;
    const today = range === "today" ? activeTools :
      extractPopoverTools(usage, threshold, "today").filter(({ id }) => visibleIds.has(id));
    setActivity((last) => trackActivity(last, today, updatedAt));
  }, [live, updatedAt, usage, range, activeTools, threshold, visibleIds]);
  const limits = useMemo(() => readingMode !== "unavailable" && view !== "tools"
    ? quotaOverview(activeTools, quotaDaily?.paces, nowMs, live ? null : updatedAt) : [],
    [activeTools, view, readingMode, live, updatedAt, quotaDaily, nowMs]);
  const showingPrevious = previousReading && limits.length > 0;
  const recovery = visibleIds.has("gemini") ? antigravityRecovery(usage?.antigravity, nowMs) : null;
  const showSpotlight = view === "brief" && (recovery != null || limits.length > 0 || (usage != null && pinnedValues(preference).length > 0));
  const stale = activeTools.some((tool) => tool.stale || tool.windows.some((quota) => quotaWindowIsStale(quota, nowMs)));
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
  const summary = useMemo(
    () => summarizeCards(ordered, usage, range, tools), [ordered, usage, range, tools],
  );
  const { cards, localTokens, accountTokens, cost, costCny } = summary;
  const yesterday = useMemo(() => {
    if (view !== "brief" || previousReading || !usage || showSpotlight) return null;
    const prior = summarizeCards(visible, usage, "yesterday", []);
    return accountTokens > 0 && !localTokens ? prior.accountTokens : prior.localTokens;
  }, [view, previousReading, usage, showSpotlight, visible, localTokens, accountTokens]);
  const orderedIds = cards.map(({ spec }) => spec.id).join(",");
  const reading = useMemo(() => !previousReading && range === "today" && updatedAt && cards.length
    ? usageReading(summary, updatedAt) : null, [previousReading, range, updatedAt, summary, cards]);
  useLayoutEffect(() => {
    if (surfaceVisible && view === "brief" && reading) lastSeen.current = reading;
  }, [surfaceVisible, view, reading]);
  const delta = reading ? usageChange(before, reading) : null;
  const popoverShortcut = formatShortcutLabel(panelShortcut, isMac);

  const allOpen = cards.every(({ spec }) => !collapsedCards.includes(spec.id));
  const changeOpen = (ids: string[], open: boolean) => {
    const next = setToolsOpen(collapsedCards, ids, open);
    setCollapsedCards(next);
    setPref(COLLAPSED_CARDS_KEY, next);
  };
  const showTool = (id: string) => {
    setToolRange("today");
    changeOpen([id], true);
    showView("tools");
    setJumpTool(id);
  };
  const toggleAll = () => changeOpen(cards.map(({ spec }) => spec.id), !allOpen);

  return (
    <div className="popover-stage">
      <div className="popover-shell" ref={shellRef} data-effects={lite ? "lite" : "full"}
        data-scene={theme.id !== "classic" && level !== "still" ? theme.id : undefined} data-refreshing={refreshing || undefined}>
        <Atmosphere />
        <header className="popover-head">
          <SceneBanner />
          {level !== "still" && theme.id === "sakura" && <BlossomDrift />}
          <div className="popover-brand">
            <TokPulseLogo size={29} />
            <div className="popover-brand-meta">
              <span className="popover-brand-title">TokPulse</span>
              <span className="popover-brand-stamp" data-error={Boolean(error)} title={lastUpdated}>
                <span className={`rail-live-dot${refreshing ? " busy" : ""}`} aria-hidden="true" />
                <span className="popover-truncate">{lastUpdated}</span>
              </span>
            </div>
          </div>
          <div className="popover-head-actions">
            {updateState?.available_version && <PopoverUpdate state={updateState} key={updateState.available_version} />}
            <ToolbarButton icon="arrow.clockwise" label={refreshing ? L("额度更新中…") : L("立即刷新")} shortcut="R" busy={refreshing} disabled={refreshing} onClick={refresh} />
            <ToolbarButton icon="gearshape" label={L("打开设置")} onClick={() => void openSettingsWindow()} />
          </div>
        </header>

        <div className="pop-nav">
          <Tabs id="pop-view" label={L("弹窗视图")} values={VIEWS} value={view} onChange={showView}
            getLabel={(key) => key === "brief" ? L("速览") : key === "tools" ? L("工具明细") : L("额度趋势")} />
          <TipWrap text={home === view ? L("每次打开弹窗时先显示这一页") : L("下次打开弹窗时先显示这一页")}>
            <button type="button" className="popover-btn pop-start" aria-pressed={home === view}
              disabled={home === view} onClick={() => setPref(START_VIEW, view)}>
              <Icon name="pin" size={12} /><span>{home === view ? L("默认页") : L("设为默认页")}</span>
            </button>
          </TipWrap>
        </div>
        <div className="popover-scroll" ref={scrollRef} data-view={view}>
          {previousReading && usage && (!showingPrevious || error) && <div className="pop-message" role="status">
            {error ? L("刷新失败，仍在显示上次数据。") : refreshing ? L("额度更新中…") : L("额度数据已过期")}
          </div>}
          {!previousReading && view === "history" && recovery && <div className="pop-message" role="status">
            {refreshing ? L("Antigravity 额度更新中…") : recovery.retry ? L("Antigravity 额度暂不可用，即将自动重试") : L("Antigravity 暂无实时读数，恢复后自动显示")}
          </div>}
          {!previousReading && !recovery && view !== "tools" && !limits.length && stale && !showSpotlight && <div className="pop-message" role="status">{L("额度数据已过期")}</div>}
          <section className="popover-pane popover-view" id="pop-view-panel-brief" role="tabpanel" aria-labelledby="pop-view-tab-brief" hidden={view !== "brief"}>
            {view === "brief" && (cards.length || showSpotlight ?
              <QuickBrief key={openCycle} recovery={recovery} preference={showSpotlight ? preference : null} activity={activity} yesterday={yesterday} limits={limits} initialKey={pickedLimit} nowMs={nowMs} summary={summary} delta={delta}
                onTool={showTool} onTools={() => showView("tools")} onQuotas={() => showView("history")} /> :
              <EmptyState range={range} loading={!usage && !error} error={error} refresh={refresh} />)}
          </section>

          <section className="popover-pane popover-view" id="pop-view-panel-tools" role="tabpanel" aria-labelledby="pop-view-tab-tools" hidden={view !== "tools"}>
            {view === "tools" && <>
              <div className="pop-range-summary">
                <RangePicker range={range} onChange={setToolRange} />
                <div className="tool-summary">
                  {localTokens > 0 && <span>{Fmt.human(localTokens)} Token</span>}
                  {accountTokens > 0 && <span>{L("账号级")} {Fmt.human(accountTokens)}</span>}
                  {(cost > 0 || costCny > 0) && <span className="tool-cost-summary">
                    <HelpLabel label={L("估算成本")} help={L("成本按公开 API 单价估算，非订阅实付")} />
                    {Fmt.nativeMoney(cost, costCny)}
                  </span>}
                </div>
                {cards.length > 1 && <button type="button" className="popover-btn pop-toggle-all" onClick={toggleAll}>
                  {allOpen ? L("全部收起") : L("展开全部")}
                </button>}
              </div>
              {ctx && cards.length > 0 ? (
                <CompactReadingMotion.Provider value={readingMotion}>
                  <ToolGrid cardIds={orderedIds}>
                    {cards.map(({ spec, tokens, account, metric, cny }) => {
                      const open = !collapsedCards.includes(spec.id);
                      const status = expiredObservation(metric?.observedAt, nowMs) ? oldReading : quotaReading;
                      return <CompactQuotaReading.Provider key={spec.id} value={status}>
                        <ToolCard spec={spec} ctx={ctx} metric={metric} tokens={tokens} cny={cny} account={account} nowMs={nowMs} previousReading={status.previousReading} open={open} onToggle={() => changeOpen([spec.id], !open)} />
                      </CompactQuotaReading.Provider>;
                    })}
                  </ToolGrid>
                </CompactReadingMotion.Provider>
              ) : <EmptyState range={range} loading={!usage && !error} error={error} refresh={refresh} />}
            </>}
          </section>
          <section className="popover-pane popover-view" id="pop-view-panel-history" role="tabpanel" aria-labelledby="pop-view-tab-history" hidden={view !== "history"}>
            {view === "history" && limits.length > 0 && <LiveLimits limits={limits} nowMs={nowMs}
              onSelect={(key) => { showView("brief"); setPickedLimit(key); }} />}
            {view === "history" && <QuotaDailySection />}
          </section>
        </div>

        <footer className="popover-foot">
          <div className="popover-foot-meta" data-lite={offerMotion || undefined}>
            {offerMotion ? (
              <button type="button" className="popover-btn restore-motion" onClick={() => setPref(LITE_EFFECTS_KEY, false)}
                title={L("关闭弹窗轻量模式，恢复主题动效")}>
                <Icon name="sparkles" size={14} /><span>{L("轻量模式")}</span><b>{L("开启动效")}</b>
              </button>
            ) : popoverShortcut && <span className="popover-shortcut-meta" title={L("按 %@ 随时开关状态栏弹层", popoverShortcut)}><kbd>{popoverShortcut}</kbd><span>{L("开关弹层")}</span></span>}
          </div>
          <div className="popover-foot-actions">
            <QuickActions range={range} popover onThemes={() => void openSettingsWindow("themes")} />
            <button className="popover-btn open-panel" onClick={() => void openMainWindow(range, view === "history" ? "quotaHistory" : undefined)}>
              {view === "history" ? L("查看完整曲线") : L("打开主面板")} <Icon name="arrow.up.right" size={14} />
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
