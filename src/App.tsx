import { quotaPercent } from "./lib/quotaPercent";
import { Picker } from "./ui/Picker";
import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Atmosphere } from "./themes/Atmosphere";
import { PulseStage } from "./pages/PulseStage";
import { homeView } from "./lib/toolDisplay";
import { QuickActions } from "./ui/QuickActions";
import { ToolList } from "./pages/ToolList";
import { summarizeCards } from "./lib/cardSummary";
import { CARDS } from "./cards/registry";
import type { CardContext, CardSpec } from "./cards/spec";
import { buildHudCycleItems, classifyHealth, summarizeTelemetry } from "./hud/hudMetrics";
import { isToolPinned, pinnedToolIds, sortedUsageCards, togglePinTool } from "./lib/cardOrder";
import { inTauri } from "./lib/collector";
import { DEFAULT_HUD_CONFIG, fetchHudState, hudAlertThreshold } from "./lib/hudPrefs";
import { currentLanguage, L } from "./lib/i18n";
import * as Fmt from "./lib/fmt";
import { fetchPlatformInfo, fetchOnboardingStatus, completeOnboarding, pushTrayIcon, pushTrayMenu, pushTrayTitle } from "./lib/native";
import { OnboardingModal } from "./onboarding/OnboardingModal";
import { readBrowserOnboardingDone, writeBrowserOnboardingDone } from "./onboarding/onboardingState";
import { getPref, setPref, usePrefsVersion } from "./lib/prefs";
import { maskAccountLabel, privacyMaskEnabled } from "./lib/privacyMask";
import {
  createEmptyQuotaAlertTracker,
  evaluateQuotaAlerts,
  notifyLowQuotaEnabled,
  notifyQuotaResetEnabled,
  sendOsNotification,
} from "./lib/quotaAlerts";
import { loadQuotaDetail, useQuotaDetail } from "./lib/quotaDetail";
import { recordQuotaHistory } from "./lib/quotaHistory";
import { extractPopoverTools } from "./lib/quotaFocus";
import { formatToolQuotaHeading } from "./lib/quotaLabel";
import { formatShortcutLabel, guessIsMac } from "./lib/shortcutFormat";
import { pushTrayTooltip, rangeLabel, UsageProvider, useRefreshUsage, useUsageStore } from "./lib/store";
import { renderTrayIconPng, trayIconColor, trayIconSignature, trayIconStyle } from "./lib/trayIcon";
import { trayPresentation } from "./lib/trayQuota";
import { needsTrayCycleData } from "./lib/trayTokens";
import { UpdateProvider, useUpdater } from "./lib/updater";
import { DISPLAY_RANGES, type RangeKey, type Usage } from "./lib/types";
import { WRAPPED_PERIODS, wrappedPeriodLabel, type WrappedPeriod } from "./pages/dashboard/types";
import type { SettingsTab } from "./pages/Settings";
import { Icon, TokPulseLogo } from "./ui/Icon";
import { Card, CardHeadTrailing } from "./ui/kit";
import { TipWrap } from "./ui/Tooltip";
import { fs, rgba, T, Theme } from "./ui/theme";

const CostsPage = lazy(() => import("./pages/Costs"));
const AnnualPage = lazy(() => import("./pages/Annual"));
const DashboardPage = lazy(() => import("./pages/Dashboard"));
const GuidePage = lazy(() => import("./pages/Guide"));
const ProjectsPage = lazy(() => import("./pages/Projects"));
const QuotaHistoryPage = lazy(() => import("./pages/QuotaHistory"));
const SettingsPage = lazy(() => import("./pages/Settings"));

const HOME_VIEW_KEY = "homeViewMode";
type HomeViewMode = "cards" | "signals";

export type PanelMode = "cards" | "quotaHistory" | "dashboard" | "costs" | "annual" | "projects" | "guide" | "settings";

function Loading() {
  return (
    <div className="page-loading" role="status">
      <span className="spinner" />
      <span>{L("加载中…")}</span>
    </div>
  );
}

const ANALYSIS_PAGES = ["dashboard", "costs", "annual"] as const;
function inAnalysis(mode: PanelMode) {
  return ANALYSIS_PAGES.some((id) => mode === id);
}

function NavRail({ mode, setMode, range, onThemes }: {
  mode: PanelMode;
  setMode: (m: PanelMode) => void;
  range: RangeKey;
  onThemes: () => void;
}) {
  const updater = useUpdater();
  const link = (id: PanelMode, label: string, icon: string) => {
    const active = mode === id || (id === "dashboard" && inAnalysis(mode));
    return (
      <button type="button" className={`rail-nav-btn${active ? " active" : ""}`} data-page={id}
        aria-current={active ? "page" : undefined} onClick={() => setMode(id)}>
        <Icon name={icon} size={16} />
        <span>{label}</span>
        {id === "settings" && updater.available && <span className="rail-badge-dot" aria-label={L("有新版本")} />}
      </button>
    );
  };
  return (
    <aside className="nav-rail" aria-label="TokPulse">
      <button type="button" className="plain rail-brand" aria-label="TokPulse" onClick={() => setMode("cards")}>
        <TokPulseLogo size={31} /><span className="rail-brand-name">TokPulse</span>
      </button>
      <nav className="rail-nav">
        {link("cards", L("概览"), "waveform.path.ecg")}
        {link("quotaHistory", L("额度"), "chart.xyaxis.line")}
        {link("dashboard", L("分析"), "chart.bar")}
        {link("projects", L("项目"), "folder")}
      </nav>
      <div className="rail-bottom">
        <QuickActions range={range} onThemes={onThemes} />
        {link("guide", L("帮助"), "book.open")}
        {link("settings", L("设置"), "gearshape")}
      </div>
    </aside>
  );
}

function AnalysisNav({ mode, setMode, period, setPeriod }: {
  mode: PanelMode; setMode: (mode: PanelMode) => void;
  period: WrappedPeriod; setPeriod: (period: WrappedPeriod) => void;
}) {
  const labels = { dashboard: L("用量分析"), costs: L("成本趋势"), annual: L("年度报告") };
  return (
    <nav className="analysis-nav" aria-label={L("分析")}>
      {ANALYSIS_PAGES.map((id) => <button type="button" key={id} data-page={id}
        aria-current={mode === id ? "page" : undefined} onClick={() => setMode(id)}>{labels[id]}</button>)}
      {mode !== "annual" && <Picker<WrappedPeriod> className="range-picker" icon="calendar" label={L("用量时间范围")}
        value={period} onChange={setPeriod} options={WRAPPED_PERIODS.map((key) => ({ value: key, label: wrappedPeriodLabel(key) }))} />}
    </nav>
  );
}

function UpdateBanner() {
  const updater = useUpdater();
  if (!updater.available || updater.dismissed) return null;
  const downloading = updater.status === "downloading";
  const ready = updater.status === "ready";
  const summaryNote = updater.available.notes
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*|[-*]\s+/, "").trim())
    .find(Boolean);

  return (
    <div className="update-banner" role="status">
      <div className="update-banner-meta">
        <span className="update-pill">v{updater.available.version}</span>
        <span style={{ fontWeight: 600 }}>
          {ready
            ? L("下载完成，正在重启…")
            : downloading
              ? (updater.progress == null ? L("正在下载…") : L("正在下载更新 %@%%", updater.progress))
              : L("发现新版本 v%@", updater.available.version)}
        </span>
        {summaryNote && !downloading && (
          <span style={{ color: T.secondary, fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            · {summaryNote}
          </span>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button
          type="button"
          className="update-action-btn"
          disabled={downloading || ready || updater.status === "checking"}
          onClick={() => void updater.installUpdate()}
        >
          <Icon name="download" size={12} strokeWidth={2.5} />
          <span>{updater.status === "restartRequired" ? L("重试重启") : updater.available.mode === "native" ? L("立即更新并重启") : L("下载新版本")}</span>
        </button>
        <TipWrap text={L("暂不提醒")}>
          <button
            type="button"
            className="plain"
            onClick={updater.dismissUpdate}
            style={{ color: T.tertiary, padding: 3, display: "grid", placeItems: "center" }}
          >
            <Icon name="xmark" size={13} />
          </button>
        </TipWrap>
      </div>
    </div>
  );
}

function useCopyFeedback() {
  const [tool, setTool] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    tool,
    markTool(id: string) {
      setTool(id);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setTool(null), 1600);
    },
  };
}

type Copy = ReturnType<typeof useCopyFeedback>;

function CardCopyButton({ spec, range, copy }: { spec: CardSpec; range: RangeKey; copy: Copy }) {
  const { usage, lastUpdated } = useUsageStore();
  const done = copy.tool === spec.id;
  const onClick = async () => {
    const { copySingleToolImage, currentShareVisibility } = await import("./lib/share");
    let targetRange = range;
    if (spec.id === "grok-bot" && usage) {
      const { grokBotDisplay } = await import("./cards/grok");
      targetRange = grokBotDisplay(usage, range).key;
    }
    if (usage && (await copySingleToolImage(spec.id, usage, targetRange, currentShareVisibility(), lastUpdated))) {
      copy.markTool(spec.id);
    }
  };
  return (
    <TipWrap text={done ? L("已复制图片") : L("复制此工具用量图")}>
      <button
        className="plain card-utility"
        aria-label={done ? L("已复制图片") : L("复制此工具用量图")}
        onClick={onClick}
        style={{
          background: done ? rgba(spec.tint, 0.16) : "var(--bg-panel-inset)",
          color: done ? rgba(spec.tint) : T.tertiary,
        }}
      >
        <Icon name={done ? "checkmark" : "photo.on.rectangle"} size={fs(11)} strokeWidth={2.5} />
        <span>{done ? L("已复制") : L("复制图片")}</span>
      </button>
    </TipWrap>
  );
}

function CardPinButton({ spec }: { spec: CardSpec }) {
  usePrefsVersion();
  const pinned = isToolPinned(spec.id);
  return (
    <TipWrap text={pinned ? L("取消置顶") : L("置顶工具，同步到弹窗工具明细")}>
      <button
        type="button"
        className="plain card-utility"
        aria-pressed={pinned}
        aria-label={pinned ? L("取消置顶") : L("置顶工具，同步到弹窗工具明细")}
        onClick={() => togglePinTool(spec.id)}
        style={{
          background: pinned ? rgba(Theme.orange, 0.16) : "var(--bg-panel-inset)",
          color: pinned ? rgba(Theme.orange) : T.tertiary,
        }}
      >
        <Icon name="star.fill" size={fs(11)} strokeWidth={2.2} />
        <span>{pinned ? L("取消置顶") : L("置顶")}</span>
      </button>
    </TipWrap>
  );
}

function cardName(spec: CardSpec) {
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

function CardsEmptyAction({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className="empty-action"
      style={{ paddingInline: 10, opacity: disabled ? 0.6 : undefined, cursor: disabled ? "default" : undefined }}
      onClick={onClick}
      disabled={disabled}
    >
      {label}
    </button>
  );
}

const ToolCard = memo(function ToolCard({ spec, ctx, copy }: { spec: CardSpec; ctx: CardContext; copy: Copy }) {
  return (
    <Card tint={spec.tint}>
      <CardHeadTrailing.Provider
        value={
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <CardPinButton spec={spec} />
            {safe(() => spec.copyable?.(ctx) ?? true, false) ? <CardCopyButton spec={spec} range={ctx.range} copy={copy} /> : null}
          </div>
        }
      >
        {safe(() => spec.render(ctx), <span style={{ color: T.tertiary, fontSize: fs(10) }}>{L("暂无数据")}</span>)}
      </CardHeadTrailing.Provider>
    </Card>
  );
});

function CardsPage({
  range, setRange, copy, onSettings, navigate,
}: {
  range: RangeKey;
  setRange: (k: RangeKey) => void;
  copy: Copy;
  onSettings: (tab: SettingsTab) => void;
  navigate: (mode: PanelMode) => void;
}) {
  const { usage, error, refreshing, previewing, refresh } = useUsageStore();
  const detail = useQuotaDetail();
  const prefsVersion = usePrefsVersion();
  const [query, setQuery] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const clearSearch = () => {
    setQuery("");
    searchInput.current?.focus();
  };
  const [viewMode, setViewMode] = useState<HomeViewMode>(() =>
    homeView(getPref(HOME_VIEW_KEY, null)),
  );
  const threshold = hudAlertThreshold();
  const visibleCards = useMemo(() => CARDS.filter((spec) => getPref(spec.visibleKey, spec.visibleDefault)), [prefsVersion]);
  const tools = useMemo(() => {
    const visible = new Set(visibleCards.map((spec) => spec.id));
    return extractPopoverTools(usage, threshold, range).filter((tool) => visible.has(tool.id));
  }, [usage, threshold, range, visibleCards]);
  const ctx = useMemo<CardContext | null>(() => usage && ({
    usage, range, rangeLabel: rangeLabel(range), refreshing, previewing, pref: getPref, quotaDetail: detail.payload,
  }), [usage, range, refreshing, previewing, detail.payload, prefsVersion]);
  const summary = useMemo(() => {
    const shown = ctx ? visibleCards.filter((spec) => safe(() => spec.active(ctx), false)) : [];
    const ordered = ctx ? sortedUsageCards(shown, ctx.usage, range, pinnedToolIds()) : [];
    return summarizeCards(ordered, usage, range, tools);
  }, [ctx, usage, range, tools, visibleCards]);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== "/" || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input, textarea, select"))) return;
      event.preventDefault();
      searchInput.current?.select();
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  useEffect(() => {
    if (
      usage &&
      !refreshing &&
      !previewing &&
      ((getPref("showClaude", true) && usage.claude.q7 != null) ||
        (getPref("showCodex", true) && usage.codex.pw != null) ||
        (getPref("showGrok", true) && usage.grok?.pct != null))
    ) {
      loadQuotaDetail(false, false);
    }
  }, [usage, refreshing, previewing, prefsVersion]);

  if (!usage || !ctx) {
    return (
      <div style={{ minHeight: 140, display: "grid", placeContent: "center", justifyItems: "center", gap: 10, color: T.secondary, fontSize: fs(12) }}>
        {error ? (
          <>
            <span role="status" style={{ display: "flex", gap: 8, alignItems: "center", maxWidth: "100%" }}>
              <Icon name="exclamationmark.triangle.fill" color={rgba(Theme.claude)} size={fs(13)} />
              <span>{L("刷新失败时，可重试或前往设置查看诊断。")}</span>
            </span>
            <details className="quota-more"><summary>{L("错误详情")}</summary><span style={{ overflowWrap: "anywhere" }}>{error}</span></details>
            <div style={{ display: "flex", gap: 8 }}>
              <CardsEmptyAction label={L("立即刷新")} onClick={refresh} disabled={refreshing} />
              <CardsEmptyAction label={L("更新与诊断")} onClick={() => onSettings("system")} />
            </div>
          </>
        ) : (
          <Loading />
        )}
      </div>
    );
  }

  const ordered = summary.cards;
  const q = query.trim().toLowerCase();
  const filtered = q ? ordered.filter(({ spec }) =>
    cardName(spec).toLowerCase().includes(q) || spec.id.toLowerCase().includes(q)) : ordered;
  const switchView = (next: HomeViewMode) => {
    setViewMode(next);
    setPref(HOME_VIEW_KEY, next);
  };
  const renderCard = (spec: CardSpec) => <ToolCard key={spec.id} spec={spec} ctx={ctx} copy={copy} />;
  const openTools = () => onSettings("tools");

  return (
    <>
      <PulseStage range={range} setRange={setRange} summary={summary} tools={tools} navigate={navigate} openTools={openTools} />
      {!ordered.length ? (
        previewing ? <Loading /> :
        <section className="welcome" role="status">
          <Icon name="waveform.path.ecg" size={34} color="var(--accent)" />
          <h2>{error ? L("加载失败") : L("%@暂无工具数据", rangeLabel(range))}</h2>
          <p>{error ? L("刷新失败时，可重试或前往设置查看诊断。") :
            range === "today" ? L("先在 Claude Code 或 Codex 等工具中完成一次对话。脉刻会自动读取本机用量，也可以手动刷新。") : L("试试其他日期，或检查要显示的工具。")}</p>
          <div>
            <CardsEmptyAction label={error ? L("打开设置") : L("选择要显示的工具")} onClick={error ? () => onSettings("system") : openTools} />
            <CardsEmptyAction label={L("立即刷新")} onClick={refresh} disabled={refreshing} />
          </div>
        </section>
      ) : (
        <>
          <div className="monitor-toolbar">
            <h2>{L("工具明细")}</h2>
            <button className="plain tools-manage" onClick={openTools}>{L("管理工具")}</button>
            <div className="search-field">
              <Icon name="magnifyingglass" size={13} color={T.tertiary} />
              <input ref={searchInput} value={query} aria-keyshortcuts="/" onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
                  event.stopPropagation();
                  if (query) clearSearch();
                  else searchInput.current?.blur();
                }}
                placeholder={L("搜索工具")} aria-label={L("搜索工具")} />
              {query ? <button type="button" className="plain" aria-label={L("清空搜索")} onClick={clearSearch}>
                <Icon name="xmark" size={13} /></button> : <kbd aria-hidden="true">/</kbd>}
            </div>
            <div className="view-switch" role="group" aria-label={L("显示方式")}>
              {(["signals", "cards"] as const).map((view) => <button type="button" key={view} aria-pressed={viewMode === view}
                className={`view-switch-btn${viewMode === view ? " on" : ""}`} onClick={() => switchView(view)}>
                <Icon name={view === "cards" ? "square.grid.2x2" : "list"} size={13} />
                {view === "cards" ? L("卡片") : L("列表")}
              </button>)}
            </div>
          </div>
          {!filtered.length ? <div className="page-loading" role="status">
            {L("没有匹配的工具")}<CardsEmptyAction label={L("清空搜索")} onClick={clearSearch} />
          </div> : viewMode === "signals" ? (
            <ToolList cards={filtered} summary={summary} previous={Boolean(error) || previewing} renderCard={renderCard} />
          ) : (
            <div className={filtered.length === 1 ? "grid one" : "grid"}>{filtered.map(({ spec }) => renderCard(spec))}</div>
          )}
          <div className="overview-note">
            {L("成本按公开 API 单价估算，非订阅实付")}
            <button className="plain" onClick={() => navigate("guide")}>{L("指标说明")}</button>
          </div>
        </>
      )}
    </>
  );
}

const SETTINGS_TABS: SettingsTab[] = ["general", "themes", "hud", "tools", "system"];

function normalizeSettingsTab(raw: unknown): SettingsTab {
  return typeof raw === "string" && SETTINGS_TABS.includes(raw as SettingsTab) ? (raw as SettingsTab) : "general";
}

function Panel({ ready }: { ready: boolean }) {
  const [mode, setMode] = useState<PanelMode>(() => {
    const page = new URLSearchParams(window.location.search).get("page");
    return page === "quotaHistory" || page === "dashboard" ? page : "cards";
  });
  const [period, setPeriod] = useState<WrappedPeriod>(mode === "dashboard" ? "1d" : "30d");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [range, setRange] = useState<RangeKey>(() => {
    const value = new URLSearchParams(window.location.search).get("range") as RangeKey;
    return DISPLAY_RANGES.includes(value) ? value : "today";
  });
  const [showOnboarding, setShowOnboarding] = useState(false);
  const refresh = useRefreshUsage();
  const copy = useCopyFeedback();
  const scroll = useRef<HTMLElement>(null);
  usePrefsVersion();
  const language = currentLanguage();

  useEffect(() => {
    let disposed = false;
    if (!inTauri) {
      if (!readBrowserOnboardingDone(window.localStorage)) setShowOnboarding(true);
      return;
    }
    void fetchOnboardingStatus().then((status) => {
      if (!disposed && status?.should_show) setShowOnboarding(true);
    });
    return () => {
      disposed = true;
    };
  }, []);

  const finishOnboarding = () => {
    setShowOnboarding(false);
    writeBrowserOnboardingDone(window.localStorage);
    if (inTauri) void completeOnboarding().catch(console.error);
  };

  useEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
  }, [mode, settingsTab]);

  useEffect(() => {
    if (inTauri) void pushTrayMenu();
  }, [language]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.target instanceof HTMLSelectElement) return;
      if (event.key === "Escape") {
        setMode("cards");
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      if (!event.repeat && (event.key === "r" || event.key === "R")) {
        event.preventDefault();
        void refresh();
      }
    };
    window.addEventListener("keydown", onKey);
    let disposed = false;
    let off: (() => void)[] = [];
    if (inTauri) {
      void import("@tauri-apps/api/event").then(async ({ listen }) => {
        const listeners = await Promise.all([
          listen<string | null>("tokpulse://open-settings", (event) => {
            if (event.payload) setSettingsTab(normalizeSettingsTab(event.payload));
            setMode("settings");
          }),
          listen<RangeKey | { range?: RangeKey | null; page?: string } | null>("tokpulse://open-home", (event) => {
            const payload = event.payload;
            // 兼容旧版单独发送 RangeKey 的弹窗。
            if (payload && typeof payload === "object") {
              if (payload.page === "dashboard") {
                setPeriod("1d");
                setMode("dashboard");
              } else {
                setMode(payload.page === "quotaHistory" ? "quotaHistory" : "cards");
              }
              if (payload.range && DISPLAY_RANGES.includes(payload.range)) setRange(payload.range);
            } else {
              setMode("cards");
              if (payload && DISPLAY_RANGES.includes(payload)) setRange(payload);
            }
          }),
        ]);
        if (disposed) listeners.forEach((unlisten) => unlisten());
        else off = listeners;
      });
    }
    return () => {
      disposed = true;
      off.forEach((unlisten) => unlisten());
      window.removeEventListener("keydown", onKey);
    };
  }, [refresh]);

  const openSettings = (tab: SettingsTab) => {
    setSettingsTab(tab);
    setMode("settings");
  };

  const renderPage = () => {
    if (!ready && mode !== "cards") return <Loading />;
    switch (mode) {
      case "settings":
        return (
          <SettingsPage
            onClose={() => setMode("cards")}
            tab={settingsTab}
            onTabChange={setSettingsTab}
            onOpenOnboarding={() => setShowOnboarding(true)}
          />
        );
      case "costs":
        return <CostsPage period={period} />;
      case "annual":
        return <AnnualPage />;
      case "dashboard":
        return <DashboardPage period={period} />;
      case "projects":
        return <ProjectsPage />;
      case "quotaHistory":
        return <QuotaHistoryPage />;
      case "guide":
        return <GuidePage navigate={setMode} openSettings={openSettings} onOpenOnboarding={() => setShowOnboarding(true)} />;
      default:
        return (
          <CardsPage
            range={range}
            navigate={setMode}
            setRange={setRange}
            copy={copy}
            onSettings={openSettings}
          />
        );
    }
  };

  return (
    <div className="app-shell">
      <Atmosphere />
      <NavRail mode={mode} setMode={setMode} range={range} onThemes={() => openSettings("themes")} />
      <div className="app-main">
        <UpdateBanner />
        <main className="panel-scroll" ref={scroll}>
          <div className="panel-content">
            {inAnalysis(mode) && <AnalysisNav mode={mode} setMode={setMode} period={period} setPeriod={setPeriod} />}
            <Suspense fallback={<Loading />}>{renderPage()}</Suspense>
          </div>
        </main>
      </div>
      {showOnboarding && <OnboardingModal onComplete={finishOnboarding} />}
    </div>
  );
}

function onUsage(usage: Usage) {
  void recordQuotaHistory(usage).catch(console.error);
}

function TrayStatus() {
  const store = useUsageStore();
  const { usage, refreshing, previewing } = store;
  const [clock, setClock] = useState(Date.now);
  const detail = useQuotaDetail();
  const prefsVersion = usePrefsVersion();
  const { title, tooltip, remainingPct, deadline } = trayPresentation(store, detail.payload);
  const [menuBarTitle, setMenuBarTitle] = useState(guessIsMac);
  const [popoverShortcut, setPopoverShortcut] = useState(DEFAULT_HUD_CONFIG.global_shortcut);
  const [osLight, setOsLight] = useState(() =>
    typeof window !== "undefined" ? Boolean(window.matchMedia?.("(prefers-color-scheme: light)").matches) : false,
  );
  const lastIconSigRef = useRef("");

  useEffect(() => {
    if (!inTauri || deadline == null) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(1, deadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [deadline, clock]);

  useEffect(() => {
    void fetchPlatformInfo().then(([os]) => setMenuBarTitle(os === "macos"));
    void fetchHudState().then((cfg) => setPopoverShortcut((cfg.global_shortcut ?? "").trim()));

    let disposed = false;
    let unlistenHud: (() => void) | undefined;
    if (inTauri) {
      void import("@tauri-apps/api/event").then(async ({ listen }) => {
        const off = await listen<{ global_shortcut?: string }>("tokpulse://hud-state", (e) => {
          if (!disposed && typeof e.payload.global_shortcut === "string") {
            setPopoverShortcut(e.payload.global_shortcut.trim());
          }
        });
        if (disposed) off();
        else unlistenHud = off;
      });
    }

    const mq = typeof window !== "undefined" ? window.matchMedia?.("(prefers-color-scheme: light)") : undefined;
    const onChange = () => {
      if (mq) setOsLight(mq.matches);
    };
    mq?.addEventListener?.("change", onChange);

    return () => {
      disposed = true;
      unlistenHud?.();
      mq?.removeEventListener?.("change", onChange);
    };
  }, []);

  useEffect(() => {
    if (usage && !refreshing && !previewing && needsTrayCycleData()) {
      loadQuotaDetail();
    }
  }, [usage, refreshing, previewing, prefsVersion]);

  useEffect(() => {
    if (!inTauri) return;
    const shortcutLabel = formatShortcutLabel(popoverShortcut, menuBarTitle);
    void pushTrayTooltip(tooltip, shortcutLabel);
    if (menuBarTitle) void pushTrayTitle(title);
  }, [title, tooltip, menuBarTitle, popoverShortcut]);

  useEffect(() => {
    if (!inTauri) return;
    const style = trayIconStyle();
    const color = trayIconColor();
    const health = classifyHealth(remainingPct, false, hudAlertThreshold());
    const sig = trayIconSignature(style, color, remainingPct, health, osLight, menuBarTitle);
    if (sig === lastIconSigRef.current) return;
    let cancelled = false;
    void renderTrayIconPng({
      style,
      color,
      remainingPct,
      health,
      isLightOs: osLight,
      isMac: menuBarTitle,
    })
      .then(({ pngBytes, isTemplate }) => {
        if (!cancelled) {
          lastIconSigRef.current = sig;
          void pushTrayIcon(pngBytes, isTemplate);
        }
      })
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [remainingPct, prefsVersion, menuBarTitle, osLight]);

  return null;
}

function QuotaAlertWatcher() {
  const { usage, refreshing, live } = useUsageStore();
  const prefsVersion = usePrefsVersion();
  const trackerRef = useRef(createEmptyQuotaAlertTracker());

  useEffect(() => {
    if (!usage || refreshing || !live) return;
    const threshold = hudAlertThreshold();
    const lowEnabled = notifyLowQuotaEnabled();
    const resetEnabled = notifyQuotaResetEnabled();
    const tools = summarizeTelemetry(usage, threshold, "today").tools;
    const items = buildHudCycleItems(tools, false);
    const nowMs = Date.now();
    const mask = privacyMaskEnabled();
    const agAccounts = usage.antigravity?.accounts;
    if (Array.isArray(agAccounts) && agAccounts.length > 1) {
      for (const acct of agAccounts) {
        if (!acct.available || acct.stale || !acct.account_id) continue;
        for (const w of acct.windows ?? []) {
          if (typeof w.used_pct !== "number" || !Number.isFinite(w.used_pct) || w.usage_known === false) continue;
          const reset = typeof w.reset === "number" ? w.reset : null;
          if (reset != null && reset * 1000 <= nowMs) continue;
          const remainingPct = Math.max(0, Math.min(100, 100 - w.used_pct));
          const label = (w.title || w.id || "").trim();
          if (!label || !w.id) continue;
          const name = maskAccountLabel(acct.account || acct.account_id, mask);
          items.push({
            key: `gemini:${acct.account_id}:${w.id}`,
            toolId: "gemini",
            toolName: `Antigravity (${name})`,
            windowLabel: label,
            remainingPct,
            reset,
            stale: false,
            todayTokens: 0,
            todayCost: 0,
            tps: null,
            modelTps: [],
            health: classifyHealth(remainingPct, false, threshold),
          });
        }
      }
    }
    const agOthers = usage.antigravity?.other_accounts;
    if (Array.isArray(agOthers) && agOthers.length > 0) {
      for (const acct of agOthers) {
        const rawAccount = acct.account?.trim();
        if (!rawAccount) continue;
        const name = maskAccountLabel(rawAccount, mask);
        const accountKey = rawAccount.toLowerCase();
        for (const w of acct.windows ?? []) {
          if (typeof w.used_pct !== "number" || !Number.isFinite(w.used_pct) || w.usage_known === false) continue;
          const label = (w.title || w.id || "").trim();
          if (!label || !w.id) continue;
          const reset = typeof w.reset === "number" ? w.reset : null;
          let remainingPct: number;
          let nextReset: number | null;
          if (reset != null && reset * 1000 > nowMs) {
            remainingPct = Math.max(0, Math.min(100, 100 - w.used_pct));
            nextReset = reset;
          } else if (reset != null && reset * 1000 <= nowMs && nowMs - reset * 1000 <= 24 * 3600 * 1000) {
            remainingPct = 100;
            nextReset = null;
          } else {
            continue;
          }
          items.push({
            key: `gemini-offline:${accountKey}:${w.id}`,
            toolId: "gemini",
            toolName: `Antigravity (${name})`,
            windowLabel: label,
            remainingPct,
            reset: nextReset,
            stale: false,
            todayTokens: 0,
            todayCost: 0,
            tps: null,
            modelTps: [],
            health: classifyHealth(remainingPct, false, threshold),
          });
        }
      }
    }
    const { next, events } = evaluateQuotaAlerts(trackerRef.current, items, {
      lowEnabled,
      resetEnabled,
      threshold,
    });
    trackerRef.current = next;
    for (const ev of events) {
      const heading = formatToolQuotaHeading(ev.toolName, ev.windowLabel);
      if (ev.kind === "low") {
        const title = L("额度不足预警 · %@", heading);
        const body =
          ev.reset != null
            ? L("当前剩余 %@，距重置还有 %@", quotaPercent(ev.remainingPct), Fmt.countdown(ev.reset))
            : L("当前剩余 %@，请留意切换备用渠道", quotaPercent(ev.remainingPct));
        void sendOsNotification(title, body);
      } else {
        const title = L("额度满血恢复 · %@", heading);
        const body = L("%@ 已重置至 %@，可以继续放心使用", heading, quotaPercent(ev.remainingPct));
        void sendOsNotification(title, body);
      }
    }
  }, [usage, refreshing, live, prefsVersion]);

  return null;
}

export default function App({ collectorReady }: { collectorReady: Promise<void> }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let disposed = false;
    void collectorReady
      .then(() => {
        if (!disposed) setReady(true);
      })
      .catch((err) => {
        if (!disposed) setReady(true);
        console.error(err);
      });
    return () => {
      disposed = true;
    };
  }, [collectorReady]);
  return (
    <UpdateProvider>
      <UsageProvider onUsage={onUsage} collectorReady={collectorReady}>
        <TrayStatus />
        <QuotaAlertWatcher />
        <Panel ready={ready} />
      </UsageProvider>
    </UpdateProvider>
  );
}
