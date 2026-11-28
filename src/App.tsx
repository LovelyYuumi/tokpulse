import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { CARDS } from "./cards/registry";
import type { CardContext, CardSpec } from "./cards/spec";
import { summarizeTelemetry } from "./hud/hudMetrics";
import { sortedUsageCards } from "./lib/cardOrder";
import { call, inTauri } from "./lib/collector";
import { fetchHudState, hudAlertThreshold, setHudVisible } from "./lib/hudPrefs";
import { currentLanguage, L } from "./lib/i18n";
import * as Fmt from "./lib/fmt";
import { pushTrayMenu } from "./lib/native";
import { getPref, usePrefsVersion } from "./lib/prefs";
import { loadQuotaDetail, useQuotaDetail } from "./lib/quotaDetail";
import { quotaHistoryPoints, recordQuotaHistory } from "./lib/quotaHistory";
import { pushTrayTooltip, rangeLabel, UsageProvider, useUsageStore } from "./lib/store";
import { needsTrayCycleData } from "./lib/trayTokens";
import { DISPLAY_RANGES, type RangeKey, type Usage } from "./lib/types";
import { Icon, TokPulseLogo } from "./ui/Icon";
import { Card, CardHeadTrailing } from "./ui/kit";
import { fill, fs, rgba, T, Theme } from "./ui/theme";

const DashboardPage = lazy(() => import("./pages/Dashboard"));
const ProjectsPage = lazy(() => import("./pages/Projects"));
const QuotaHistoryPage = lazy(() => import("./pages/QuotaHistory"));
const SettingsPage = lazy(() => import("./pages/Settings"));

function Loading() {
  return (
    <div className="page-loading" role="status">
      <span className="spinner" />
      <span>{L("加载中…")}</span>
    </div>
  );
}

export type PanelMode = "cards" | "quotaHistory" | "dashboard" | "projects" | "settings";

function HeaderButton({ icon, active, tip, onClick }: { icon: string; active: boolean; tip: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`header-button${active ? " active" : ""}`}
      title={tip}
      aria-label={tip}
      aria-pressed={active}
      onClick={onClick}
      style={{ fontSize: fs(11) }}
    >
      <Icon name={icon} size={fs(14)} strokeWidth={2} />
      <span>{tip}</span>
    </button>
  );
}

function Header({ mode, setMode }: { mode: PanelMode; setMode: (m: PanelMode) => void }) {
  const { lastUpdated } = useUsageStore();
  const toggle = (target: PanelMode) => setMode(mode === target ? "cards" : target);
  return (
    <div className="panel-header-wrap">
      <header className="panel-header">
        <button className="plain panel-brand" title={L("主页")} onClick={() => setMode("cards")}>
          <TokPulseLogo size={26} />
          <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
            <span style={{ fontSize: fs(15), fontWeight: 700, letterSpacing: 0.4, color: T.primary }}>TokPulse</span>
            <span style={{ fontSize: fs(9), color: T.tertiary, whiteSpace: "nowrap" }}>{L("脉刻 · AI 遥测")}</span>
          </span>
        </button>
        <span className="panel-updated" style={{ fontSize: fs(9.5) }}>{lastUpdated}</span>
        <nav className="panel-navigation">
          <HeaderButton icon="folder" active={mode === "projects"} tip={L("项目足迹")} onClick={() => toggle("projects")} />
          <HeaderButton icon="chart.xyaxis.line" active={mode === "quotaHistory"} tip={L("额度曲线")} onClick={() => toggle("quotaHistory")} />
          <HeaderButton icon="chart.bar" active={mode === "dashboard"} tip={L("数据面板")} onClick={() => toggle("dashboard")} />
          <HeaderButton icon="gearshape" active={mode === "settings"} tip={L("设置")} onClick={() => toggle("settings")} />
        </nav>
      </header>
    </div>
  );
}

function HeroStrip({ range }: { range: RangeKey }) {
  const { usage } = useUsageStore();
  const [hudVisible, setHudVis] = useState(true);
  useEffect(() => {
    void fetchHudState().then((cfg) => setHudVis(cfg.visible));
  }, []);
  const threshold = hudAlertThreshold();
  const summary = useMemo(() => summarizeTelemetry(usage, threshold, range), [usage, threshold, range]);

  const toggleHud = async () => {
    const next = await setHudVisible(!hudVisible);
    setHudVis(next.visible);
  };

  const lowest = summary.lowestQuota;
  const lowestColor =
    lowest?.health === "critical" ? rgba(Theme.red) : lowest?.health === "warn" ? rgba(Theme.orange) : rgba(Theme.green);

  return (
    <section className="hero-strip" aria-label={L("实时遥测")}>
      <div className="hero-tile">
        <div className="hero-tile-head">
          <span>{L("%@总用量", rangeLabel(range))}</span>
          <Icon name="waveform.path.ecg" size={12} color={rgba(Theme.cyan)} />
        </div>
        <div className="hero-tile-value">{Fmt.human(summary.totalTodayTokens)}</div>
        <div className="hero-tile-sub">{L("%@ 款工具活跃", summary.tools.length)}</div>
      </div>

      <div className="hero-tile">
        <div className="hero-tile-head">
          <span>{L("估算成本")}</span>
          <Icon name="dollarsign.circle" size={12} color={rgba(Theme.claude)} />
        </div>
        <div className="hero-tile-value">{Fmt.dollars(summary.totalTodayCost)}</div>
        <div className="hero-tile-sub">{L("按公开 API 单价折算")}</div>
      </div>

      <div className="hero-tile">
        <div className="hero-tile-head">
          <span>{L("输出速率")}</span>
          <Icon name="gauge.medium" size={12} color={rgba(Theme.hermes)} />
        </div>
        <div className="hero-tile-value">{summary.activeTps != null ? Fmt.tps(summary.activeTps) : "—"}</div>
        <div className="hero-tile-sub">{summary.activeTpsTool ? summary.activeTpsTool : L("等待生成样本")}</div>
      </div>

      <div className="hero-tile">
        <div className="hero-tile-head">
          <span>{lowest ? lowest.name : L("悬浮胶囊")}</span>
          {inTauri ? (
            <button
              type="button"
              className="plain"
              onClick={() => void toggleHud()}
              style={{ fontSize: 10, color: hudVisible ? rgba(Theme.green) : T.tertiary, fontWeight: 600 }}
            >
              {hudVisible ? L("胶囊已开") : L("胶囊已藏")}
            </button>
          ) : (
            <Icon name="bell" size={12} color={lowestColor} />
          )}
        </div>
        <div className="hero-tile-value" style={{ color: lowest ? lowestColor : T.primary }}>
          {lowest && lowest.remainingPct != null ? `${Math.round(lowest.remainingPct)}%` : "OK"}
        </div>
        <div className="hero-tile-sub">
          {lowest?.reset != null ? L("%@ 后重置", Fmt.countdown(lowest.reset)) : L("当前额度健康")}
        </div>
      </div>
    </section>
  );
}

function SegmentedTabs({ value, onChange }: { value: RangeKey; onChange: (k: RangeKey) => void }) {
  return (
    <div className="segmented" style={{ background: fill(0.05) }}>
      {DISPLAY_RANGES.map((key) => (
        <button key={key} className={`segment${key === value ? " on" : ""}`} style={{ fontSize: fs(12) }} onClick={() => onChange(key)}>
          {rangeLabel(key)}
        </button>
      ))}
    </div>
  );
}

interface CopyFeedback {
  footer: boolean;
  tool: string | null;
}

function useCopyFeedback() {
  const [state, setState] = useState<CopyFeedback>({ footer: false, tool: null });
  const timer = useRef<number | undefined>(undefined);
  const mark = (next: CopyFeedback) => {
    setState(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState({ footer: false, tool: null }), 1600);
  };
  return {
    state,
    markFooter: () => mark({ footer: true, tool: null }),
    markTool: (id: string) => mark({ footer: false, tool: id }),
  };
}

type Copy = ReturnType<typeof useCopyFeedback>;

function CardCopyButton({ spec, range, copy }: { spec: CardSpec; range: RangeKey; copy: Copy }) {
  const { usage, lastUpdated } = useUsageStore();
  const done = copy.state.tool === spec.id;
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
    <button
      className="plain"
      title={done ? L("已复制图片") : L("复制此工具用量图")}
      onClick={onClick}
      style={{
        width: 22,
        height: 22,
        borderRadius: 11,
        flex: "none",
        display: "grid",
        placeItems: "center",
        background: fill(done ? 0.12 : 0.06),
        color: done ? rgba(spec.tint) : T.tertiary,
      }}
    >
      <Icon name={done ? "checkmark" : "photo.on.rectangle"} size={fs(10)} strokeWidth={2.6} />
    </button>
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

function CardsPage({ range, setRange, copy }: { range: RangeKey; setRange: (k: RangeKey) => void; copy: Copy }) {
  const { usage, error, refreshing, previewing } = useUsageStore();
  const detail = useQuotaDetail();
  const prefsVersion = usePrefsVersion();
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

  if (!usage) {
    return (
      <div style={{ height: 120, display: "grid", placeItems: "center", color: T.secondary, fontSize: fs(12) }}>
        {error ? (
          <span style={{ display: "flex", gap: 8, alignItems: "center", maxWidth: "100%" }}>
            <Icon name="exclamationmark.triangle.fill" color={rgba(Theme.claude)} size={fs(13)} />
            <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{error}</span>
          </span>
        ) : (
          <Loading />
        )}
      </div>
    );
  }

  const ctx: CardContext = { usage, range, rangeLabel: rangeLabel(range), refreshing, previewing, pref: getPref, quotaDetail: detail.payload };
  const visible = CARDS.filter((spec) => getPref(spec.visibleKey, spec.visibleDefault));
  const shown = visible.filter((spec) => safe(() => spec.active(ctx), false));
  const ordered = sortedUsageCards(shown, usage, range);
  const inactive = visible.filter((spec) => !shown.includes(spec)).map(cardName);
  const render = (spec: CardSpec) => (
    <Card key={`${spec.id}:${range}`} tint={spec.tint}>
      <CardHeadTrailing.Provider
        value={safe(() => spec.copyable?.(ctx) ?? true, false) ? <CardCopyButton spec={spec} range={range} copy={copy} /> : null}
      >
        {safe(() => spec.render(ctx), <span style={{ color: T.tertiary, fontSize: fs(10) }}>{L("暂无数据")}</span>)}
      </CardHeadTrailing.Provider>
    </Card>
  );

  return (
    <>
      <HeroStrip range={range} />
      <SegmentedTabs value={range} onChange={setRange} />
      <div className={ordered.length === 1 ? "grid one" : "grid"}>{ordered.map(render)}</div>
      {inactive.length > 0 && !refreshing && (
        <div style={{ fontSize: fs(9), color: T.tertiary, textAlign: "center" }}>{L("未检测到本地数据: %@", inactive.join(" · "))}</div>
      )}
    </>
  );
}

function FooterButton({ icon, label, onClick, active = false, tip }: { icon: string; label: string; onClick: () => void; active?: boolean; tip?: string }) {
  return (
    <button
      className={`footer-button${active ? " active" : ""}`}
      title={tip}
      onClick={onClick}
      style={active ? { color: rgba(Theme.cyan), background: rgba(Theme.cyan, 0.14) } : undefined}
    >
      <Icon name={icon} size={fs(11)} strokeWidth={2.4} />
      <span style={{ fontSize: fs(11), fontWeight: 500 }}>{label}</span>
    </button>
  );
}

function Footer({ range, copy }: { range: RangeKey; copy: Copy }) {
  const { usage, lastUpdated, refresh } = useUsageStore();
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    void call<boolean>("keep_awake_active").then((value) => setAwake(Boolean(value)));
  }, []);
  const toggleAwake = async () => {
    const next = await call<boolean>("set_keep_awake", { on: !awake });
    setAwake(next ?? !awake);
  };
  return (
    <div className="panel-footer-wrap">
      <footer className="panel-footer">
        <span className="footer-note" style={{ fontSize: fs(9), color: T.tertiary }}>
          {L("TokPulse 脉刻 · 成本按 API 价估算，非订阅实付")}
        </span>
        <div className="footer-actions">
          <FooterButton icon={awake ? "cup.and.saucer.fill" : "cup.and.saucer"} label={L("防休眠")} active={awake} onClick={toggleAwake} />
          <FooterButton
            icon={copy.state.footer ? "checkmark" : "photo.on.rectangle"}
            label={copy.state.footer ? L("已复制") : L("复制")}
            onClick={async () => {
              const { copyUsageImage, currentShareVisibility } = await import("./lib/share");
              if (usage && (await copyUsageImage(usage, range, currentShareVisibility(), lastUpdated))) copy.markFooter();
            }}
          />
          <FooterButton icon="arrow.clockwise" label={L("刷新")} onClick={refresh} />
          <FooterButton icon="power" label={L("退出")} onClick={() => void call("quit_app")} />
        </div>
      </footer>
    </div>
  );
}

function Panel({ ready }: { ready: boolean }) {
  const [mode, setMode] = useState<PanelMode>("cards");
  const [range, setRange] = useState<RangeKey>(() => {
    const value = new URLSearchParams(window.location.search).get("range") as RangeKey;
    return DISPLAY_RANGES.includes(value) ? value : "today";
  });
  const copy = useCopyFeedback();
  const scroll = useRef<HTMLElement>(null);
  usePrefsVersion();
  const language = currentLanguage();

  useEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
  }, [mode]);

  useEffect(() => {
    if (inTauri) void pushTrayMenu();
  }, [language]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMode("cards");
    };
    window.addEventListener("keydown", onKey);
    let disposed = false;
    let off: (() => void)[] = [];
    if (inTauri) {
      void import("@tauri-apps/api/event").then(async ({ listen }) => {
        const listeners = await Promise.all([
          listen("tokpulse://open-settings", () => setMode("settings")),
          listen<RangeKey | null>("tokpulse://open-home", (event) => {
            setMode("cards");
            if (event.payload && DISPLAY_RANGES.includes(event.payload)) setRange(event.payload);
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
  }, []);

  const content = useMemo(() => {
    if (!ready && mode !== "cards") return <Loading />;
    switch (mode) {
      case "settings":
        return <SettingsPage onClose={() => setMode("cards")} />;
      case "dashboard":
        return <DashboardPage />;
      case "projects":
        return <ProjectsPage />;
      case "quotaHistory":
        return <QuotaHistoryPage />;
      default:
        return <CardsPage range={range} setRange={setRange} copy={copy} />;
    }
  }, [mode, range, copy, ready]);

  return (
    <div className="panel">
      <Header mode={mode} setMode={setMode} />
      <main className="panel-scroll" ref={scroll}>
        <div className="panel-content">
          <Suspense fallback={<Loading />}>{content}</Suspense>
        </div>
      </main>
      <Footer range={range} copy={copy} />
    </div>
  );
}

function onUsage(usage: Usage) {
  void recordQuotaHistory(usage).catch(console.error);
  void quotaHistoryPoints;
}

function TrayStatus() {
  const { usage, refreshing, previewing } = useUsageStore();
  const detail = useQuotaDetail();
  const prefsVersion = usePrefsVersion();
  useEffect(() => {
    if (usage && !refreshing && !previewing && needsTrayCycleData()) {
      loadQuotaDetail();
    }
  }, [usage, refreshing, previewing, prefsVersion]);
  useEffect(() => {
    if (usage && inTauri) pushTrayTooltip(usage, detail.payload);
  }, [usage, detail.payload, prefsVersion]);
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
    <UsageProvider onUsage={onUsage} collectorReady={collectorReady}>
      <TrayStatus />
      <Panel ready={ready} />
    </UsageProvider>
  );
}
