import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { ProviderQuotaStat } from "./cards/providerQuota";
import { CARDS } from "./cards/registry";
import type { CardContext, CardSpec } from "./cards/spec";
import { appendPulseSample, buildHudCycleItems, classifyHealth, summarizeTelemetry, type HealthLevel, type HudToolEntry } from "./hud/hudMetrics";
import { isToolPinned, pinnedToolIds, sortedUsageCards, togglePinTool } from "./lib/cardOrder";
import { call, inTauri } from "./lib/collector";
import { DEFAULT_HUD_CONFIG, fetchHudState, hudAlertThreshold, setHudVisible } from "./lib/hudPrefs";
import { currentLanguage, L } from "./lib/i18n";
import * as Fmt from "./lib/fmt";
import { fetchPlatformInfo, pushTrayIcon, pushTrayMenu, pushTrayTitle } from "./lib/native";
import { getPref, setPref, usePrefsVersion } from "./lib/prefs";
import { privacyMaskEnabled, setPrivacyMask } from "./lib/privacyMask";
import {
  createEmptyQuotaAlertTracker,
  evaluateQuotaAlerts,
  notifyLowQuotaEnabled,
  notifyQuotaResetEnabled,
  sendOsNotification,
} from "./lib/quotaAlerts";
import { loadQuotaDetail, useQuotaDetail } from "./lib/quotaDetail";
import { quotaHistoryPoints, recordQuotaHistory } from "./lib/quotaHistory";
import { selectQuotaFocus } from "./lib/quotaFocus";
import { formatQuotaWindowLabel, formatToolQuotaHeading } from "./lib/quotaLabel";
import { formatShortcutLabel, guessIsMac } from "./lib/shortcutFormat";
import { pushTrayTooltip, rangeLabel, UsageProvider, useUsageStore } from "./lib/store";
import { renderTrayIconPng, trayIconColor, trayIconSignature, trayIconStyle } from "./lib/trayIcon";
import { primaryTrayRemainingPct, TRAY_QUOTA_SOURCES, trayMenuBarTitle } from "./lib/trayQuota";
import { needsTrayCycleData } from "./lib/trayTokens";
import { UpdateProvider, useUpdater } from "./lib/updater";
import { DISPLAY_RANGES, type RangeKey, type Usage } from "./lib/types";
import type { SettingsTab } from "./pages/Settings";
import { Icon, TokPulseLogo } from "./ui/Icon";
import { Card, CardHeadTrailing, MiniBar } from "./ui/kit";
import { TipWrap } from "./ui/Tooltip";
import { fs, rgba, T, Theme } from "./ui/theme";

const DashboardPage = lazy(() => import("./pages/Dashboard"));
const GuidePage = lazy(() => import("./pages/Guide"));
const ProjectsPage = lazy(() => import("./pages/Projects"));
const QuotaHistoryPage = lazy(() => import("./pages/QuotaHistory"));
const SettingsPage = lazy(() => import("./pages/Settings"));

const HOME_VIEW_KEY = "homeViewMode";
type HomeViewMode = "cards" | "signals";

export type PanelMode = "cards" | "quotaHistory" | "dashboard" | "projects" | "guide" | "settings";

function Loading() {
  return (
    <div className="page-loading" role="status">
      <span className="spinner" />
      <span>{L("加载中…")}</span>
    </div>
  );
}

function healthColorVar(health: HealthLevel): string {
  switch (health) {
    case "critical":
      return "var(--status-critical)";
    case "warn":
      return "var(--status-warn)";
    case "healthy":
      return "var(--status-healthy)";
    default:
      return "var(--accent)";
  }
}

function pulseQuotaHealthLabel(health: HealthLevel): string {
  switch (health) {
    case "critical": return L("额度告急");
    case "warn": return L("额度偏低");
    case "healthy": return L("额度正常");
    default: return L("额度状态未知");
  }
}

function knownReset(reset: number | null | undefined): reset is number {
  return reset != null && Number.isFinite(reset) && reset > 0;
}

function hasOutdatedQuota(usage: Usage, now: number): boolean {
  // Some extractors drop expired windows entirely when there is no usage in the selected range.
  if (TRAY_QUOTA_SOURCES.some(({ reading }) => {
    const { value, stale, reset } = reading(usage);
    return Number.isFinite(value) && (stale || (knownReset(reset) && reset <= now));
  })) return true;

  const providers: (ProviderQuotaStat | undefined)[] = [
    usage.antigravity, usage.cursor, usage.zed, usage.sub2api, usage.zai, usage.devin?.quota, usage.minimax?.quota,
  ];
  return providers.some((quota) => quota?.available && quota.windows?.some((window) =>
    window.usage_known !== false && Number.isFinite(window.used_pct) &&
    (quota.stale || (knownReset(window.reset) && window.reset <= now)),
  ));
}

function NavRail({
  mode,
  setMode,
  range,
  copy,
}: {
  mode: PanelMode;
  setMode: (m: PanelMode) => void;
  range: RangeKey;
  copy: Copy;
}) {
  const { usage, lastUpdated, refreshing, refresh } = useUsageStore();
  const updater = useUpdater();
  const [awake, setAwake] = useState(false);
  const masked = privacyMaskEnabled();
  const versionLabel = updater.available
    ? L("发现新版本 v%@", updater.available.version)
    : L("已是最新版 v%@", updater.currentVersion);
  const shareLabel = copy.state.footer ? L("已复制") : L("分享图");

  useEffect(() => {
    void call<boolean>("keep_awake_active").then((value) => setAwake(Boolean(value)));
  }, []);

  const toggleAwake = async () => {
    const next = await call<boolean>("set_keep_awake", { on: !awake });
    setAwake(next ?? !awake);
  };

  const navItems: { id: PanelMode; icon: string; label: string; badge?: boolean }[] = [
    { id: "cards", icon: "waveform.path.ecg", label: L("实时脉搏") },
    { id: "projects", icon: "folder", label: L("项目足迹") },
    { id: "quotaHistory", icon: "chart.xyaxis.line", label: L("额度曲线") },
    { id: "dashboard", icon: "chart.bar", label: L("数据面板") },
    { id: "guide", icon: "book.open", label: L("使用指南") },
    { id: "settings", icon: "gearshape", label: L("系统设置"), badge: Boolean(updater.available) },
  ];

  return (
    <aside className="nav-rail" aria-label="TokPulse">
      <TipWrap text="TokPulse">
        <button type="button" className="plain rail-brand" aria-label="TokPulse" onClick={() => setMode("cards")}>
          <TokPulseLogo size={26} />
          <span className="rail-brand-text">
            <span className="rail-brand-name">TokPulse</span>
            <span className="rail-brand-sub">
              <span className={`rail-live-dot${refreshing ? " busy" : ""}`} />
              <span>{lastUpdated}</span>
            </span>
          </span>
        </button>
      </TipWrap>

      <nav className="rail-nav">
        {navItems.map((item) => {
          const active = mode === item.id;
          return (
            <TipWrap key={item.id} text={item.label}>
              <button
                type="button"
                className={`rail-nav-btn${active ? " active" : ""}`}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                onClick={() => setMode(item.id)}
                style={{ fontSize: fs(11.5) }}
              >
                <Icon name={item.icon} size={fs(14)} strokeWidth={2.1} />
                <span className="rail-nav-label">{item.label}</span>
                {item.badge && <span className="rail-badge-dot" />}
              </button>
            </TipWrap>
          );
        })}
      </nav>

      <div className="rail-bottom">
        <TipWrap text={versionLabel}>
          <button
            type="button"
            className={`rail-version-btn${updater.available ? " has-update" : ""}`}
            aria-label={updater.available ? `${L("有新版本")} v${updater.available.version}` : versionLabel}
            onClick={() => (updater.available ? void updater.installUpdate() : setMode("settings"))}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <Icon name={updater.available ? "arrow.up.circle" : "shield.check"} size={12} />
              <span className="rail-version-text">
                {updater.available ? L("有新版本") : `v${updater.currentVersion}`}
              </span>
            </span>
            {updater.available && <span className="rail-version-text">v{updater.available.version}</span>}
          </button>
        </TipWrap>

        <div className="rail-dock rail-dock-labeled">
          <TipWrap text={masked ? L("隐私脱敏：已开启（隐藏账号与邮箱）") : L("隐私脱敏：已关闭（点击隐藏敏感信息）")}>
            <button
              type="button"
              className={`rail-dock-btn${masked ? " active" : ""}`}
              aria-label={L("隐私脱敏")}
              aria-pressed={masked}
              onClick={() => setPrivacyMask(!masked)}
            >
              <Icon name={masked ? "eye.off" : "eye"} size={13} />
              <span className="rail-dock-label">{L("隐私脱敏")}</span>
            </button>
          </TipWrap>

          <TipWrap text={awake ? L("防休眠：已开启（保持唤醒）") : L("防休眠：防止系统自动休眠中断任务")}>
            <button
              type="button"
              className={`rail-dock-btn${awake ? " active" : ""}`}
              aria-label={L("防休眠")}
              aria-pressed={awake}
              onClick={() => void toggleAwake()}
            >
              <Icon name={awake ? "cup.and.saucer.fill" : "cup.and.saucer"} size={13} />
              <span className="rail-dock-label">{L("防休眠")}</span>
            </button>
          </TipWrap>

          <TipWrap text={copy.state.footer ? L("已复制分享图到剪贴板") : L("生成当前用量与费用摘要分享图")}>
            <button
              type="button"
              className={`rail-dock-btn${copy.state.footer ? " active" : ""}`}
              aria-label={shareLabel}
              onClick={async () => {
                const { copyUsageImage, currentShareVisibility } = await import("./lib/share");
                if (usage && (await copyUsageImage(usage, range, currentShareVisibility(), lastUpdated))) {
                  copy.markFooter();
                }
              }}
            >
              <Icon name={copy.state.footer ? "checkmark" : "photo.on.rectangle"} size={13} />
              <span className="rail-dock-label">{shareLabel}</span>
            </button>
          </TipWrap>

          <TipWrap text={L("立即扫描日志并刷新全部工具数据")}>
            <button type="button" className="rail-dock-btn" aria-label={L("刷新")} onClick={refresh}>
              <Icon name="arrow.clockwise" size={13} />
              <span className="rail-dock-label">{L("刷新")}</span>
            </button>
          </TipWrap>
        </div>

        <TipWrap text={L("退出 TokPulse 后台服务与窗口")}>
          <button
            type="button"
            className="rail-dock-btn danger"
            aria-label={L("退出")}
            style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: fs(10.5) }}
            onClick={() => void call("quit_app")}
          >
            <Icon name="power" size={12} />
            <span className="rail-version-text">{L("退出")}</span>
          </button>
        </TipWrap>
      </div>
    </aside>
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
              ? L("正在下载更新 %@%%", updater.progress ?? 0)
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
          disabled={downloading || ready}
          onClick={() => void updater.installUpdate()}
        >
          <Icon name="download" size={12} strokeWidth={2.5} />
          <span>{updater.available.mode === "native" ? L("立即更新并重启") : L("下载新版本")}</span>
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

function Oscilloscope({ samples, accent }: { samples: number[]; accent: string }) {
  const w = 280;
  const h = 44;
  const max = Math.max(25, ...samples);
  const step = samples.length > 1 ? w / (samples.length - 1) : w;
  const coords = samples.map((v, i) => {
    const x = i * step;
    const y = h - 4 - (v / max) * (h - 10);
    return [x, y] as const;
  });
  const linePts = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const areaPts = coords.length
    ? `0,${h} ${linePts} ${coords[coords.length - 1][0].toFixed(1)},${h}`
    : `0,${h} ${w},${h}`;
  const last = coords[coords.length - 1];

  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="scope-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={accent} stopOpacity="0.32" />
          <stop offset="100%" stopColor={accent} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <polygon points={areaPts} fill="url(#scope-fill)" />
      <polyline fill="none" stroke={accent} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" points={linePts} />
      {last && <circle cx={last[0]} cy={last[1]} r="2.8" fill={accent} />}
    </svg>
  );
}

function PulseStage({
  range,
  setRange,
  samples,
}: {
  range: RangeKey;
  setRange: (k: RangeKey) => void;
  samples: number[];
}) {
  const { usage, error, previewing } = useUsageStore();
  const [hudVisible, setHudVis] = useState(true);
  const [hudShortcut, setHudShortcut] = useState(DEFAULT_HUD_CONFIG.hud_shortcut);
  const [isMac, setIsMac] = useState(guessIsMac);
  useEffect(() => {
    void fetchPlatformInfo().then(([os]) => setIsMac(os === "macos"));
    void fetchHudState().then((cfg) => {
      setHudVis(cfg.visible);
      setHudShortcut((cfg.hud_shortcut ?? "").trim());
    });
    if (!inTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const off = await listen<{ visible: boolean; hud_shortcut?: string }>("tokpulse://hud-state", (e) => {
        if (disposed) return;
        setHudVis(e.payload.visible);
        if (typeof e.payload.hud_shortcut === "string") {
          setHudShortcut(e.payload.hud_shortcut.trim());
        }
      });
      if (disposed) off();
      else unlisten = off;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const threshold = hudAlertThreshold();
  const summary = useMemo(() => summarizeTelemetry(usage, threshold, range), [usage, threshold, range]);

  const toggleHud = async () => {
    const next = await setHudVisible(!hudVisible);
    setHudVis(next.visible);
  };

  const now = Date.now();
  const quotaFocus = selectQuotaFocus(summary.tools, now);
  const lowest = error ? null : quotaFocus.lowest;
  const quotaColor = lowest ? healthColorVar(lowest.window.health) : T.secondary;
  const quotaDetailLabel = lowest
    ? `${pulseQuotaHealthLabel(lowest.window.health)} · ${knownReset(lowest.window.reset) ? L("%@ 后重置", Fmt.countdown(lowest.window.reset)) : L("重置时间未知")}`
    : error ? L("额度刷新失败")
      : quotaFocus.staleCount > 0 || (usage && hasOutdatedQuota(usage, now / 1000)) ? L("额度数据已过期")
        : previewing ? L("额度更新中…") : L("额度不可用");
  const hudShortcutLabel = formatShortcutLabel(hudShortcut, isMac);

  return (
    <section className="pulse-stage" aria-label={L("实时脉搏波形")}>
      <div className="pulse-stage-head">
        <div className="pulse-stage-title">
          <Icon name="waveform.path.ecg" size={14} color="var(--accent)" />
          <span>{L("实时脉搏波形")}</span>
          <span style={{ color: T.tertiary, fontFamily: "var(--mono)", fontSize: 10 }}>
            · {L("%@ 款工具活跃", summary.tools.length)}
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
          {inTauri && (
            <TipWrap
              text={hudVisible ? L("点击隐藏桌面悬浮胶囊") : L("点击显示桌面悬浮胶囊")}
              shortcut={hudShortcutLabel || undefined}
            >
              <button
                type="button"
                className={`pulse-hud-btn${hudVisible ? " on" : ""}`}
                aria-pressed={hudVisible}
                onClick={() => void toggleHud()}
              >
                <span className={`pulse-hud-dot${hudVisible ? " on" : ""}`} />
                <Icon name="panel.top" size={11} />
                <span>{hudVisible ? L("胶囊已开") : L("胶囊已藏")}</span>
              </button>
            </TipWrap>
          )}
          <div className="segmented" style={{ width: "min(370px, 100%)" }}>
            {DISPLAY_RANGES.map((key) => (
              <button key={key} className={`segment${key === range ? " on" : ""}`} style={{ fontSize: fs(11) }} onClick={() => setRange(key)}>
                {rangeLabel(key)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="pulse-stage-grid">
        <div className="pulse-scope">
          <div className="pulse-scope-top">
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ fontSize: fs(9.5), color: T.tertiary }}>{L("输出速率")}</span>
              <span className="pulse-tps-val">
                {summary.activeTps != null ? Fmt.tps(summary.activeTps) : "—"}
              </span>
            </div>
            <span
              style={{
                fontSize: fs(10),
                fontFamily: "var(--mono)",
                color: T.secondary,
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                textAlign: "right",
              }}
            >
              {summary.activeTpsTool ? summary.activeTpsTool : L("等待生成样本")}
            </span>
          </div>
          <Oscilloscope samples={samples} accent={summary.activeTps ? "#2dd4bf" : "#64748b"} />
        </div>

        <div className="pulse-kpi-grid">
          <div className="pulse-kpi">
            <div className="pulse-kpi-head">
              <span>{L("%@总用量", rangeLabel(range))}</span>
              <Icon name="cpu" size={11} color="var(--accent)" />
            </div>
            <div className="pulse-kpi-value">{Fmt.human(summary.totalTodayTokens)}</div>
            <div className="pulse-kpi-sub">{L("%@ 款工具活跃", summary.tools.length)}</div>
          </div>

          <div className="pulse-kpi">
            <div className="pulse-kpi-head">
              <span>{L("估算成本")}</span>
              <Icon name="dollarsign.circle" size={11} color={rgba(Theme.claude)} />
            </div>
            <div className="pulse-kpi-value">{Fmt.dollars(summary.totalTodayCost)}</div>
            <div className="pulse-kpi-sub">{L("按公开 API 单价折算")}</div>
          </div>

          <TipWrap text={L("显示当前剩余比例最低的额度窗口，帮助提前防范限额耗尽")}>
            <div className="pulse-kpi">
              <div className="pulse-kpi-head">
                <span className="pulse-kpi-title">
                  {lowest ? formatToolQuotaHeading(lowest.tool.name, lowest.window.label) : L("额度警戒")}
                </span>
                <Icon name="bell" size={11} color={quotaColor} />
              </div>
              <div className="pulse-kpi-value" style={{ color: quotaColor }}>
                {lowest ? `${Math.round(lowest.window.remainingPct)}%` : "—"}
              </div>
              <div className="pulse-kpi-sub" style={{ whiteSpace: "normal" }}>{quotaDetailLabel}</div>
            </div>
          </TipWrap>
        </div>
      </div>
    </section>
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
    <TipWrap text={done ? L("已复制图片") : L("复制此工具用量图")}>
      <button
        className="plain"
        onClick={onClick}
        style={{
          width: 24,
          height: 24,
          borderRadius: 7,
          flex: "none",
          display: "grid",
          placeItems: "center",
          border: "1px solid var(--border-subtle)",
          background: done ? rgba(spec.tint, 0.16) : "var(--bg-panel-inset)",
          color: done ? rgba(spec.tint) : T.tertiary,
        }}
      >
        <Icon name={done ? "checkmark" : "photo.on.rectangle"} size={fs(10)} strokeWidth={2.5} />
      </button>
    </TipWrap>
  );
}

function CardPinButton({ spec }: { spec: CardSpec }) {
  usePrefsVersion();
  const pinned = isToolPinned(spec.id);
  return (
    <TipWrap text={pinned ? L("取消置顶") : L("置顶常用工具")}>
      <button
        type="button"
        className="plain"
        aria-pressed={pinned}
        aria-label={pinned ? L("取消置顶") : L("置顶常用工具")}
        onClick={() => togglePinTool(spec.id)}
        style={{
          width: 24,
          height: 24,
          borderRadius: 7,
          flex: "none",
          display: "grid",
          placeItems: "center",
          border: "1px solid var(--border-subtle)",
          background: pinned ? rgba(Theme.orange, 0.16) : "var(--bg-panel-inset)",
          color: pinned ? rgba(Theme.orange) : T.tertiary,
        }}
      >
        <Icon name="star.fill" size={fs(10)} strokeWidth={2.2} />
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

function SignalTable({
  cards,
  metricsById,
  renderCard,
}: {
  cards: CardSpec[];
  metricsById: Map<string, HudToolEntry>;
  renderCard: (spec: CardSpec) => React.ReactNode;
}) {
  usePrefsVersion();
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div className="signal-table">
      <div style={{ display: "flex", alignItems: "center", paddingRight: 32 }}>
        <div
          className="signal-row"
          style={{ flex: 1, minWidth: 0, paddingBlock: 4, cursor: "default", color: T.tertiary, fontSize: 10, fontWeight: 600 }}
          aria-hidden="true"
        >
          <span>{L("工具")}</span>
          <span>{L("用量")}</span>
          <span className="signal-cost">{L("费用")}</span>
          <span className="signal-tps">{L("速率")}</span>
          <span>{L("额度水位")}</span>
          <span />
        </div>
      </div>

      {cards.map((spec) => {
        const m = metricsById.get(spec.id);
        const expanded = openId === spec.id;
        const pct = m?.remainingPct;
        const barColor = pct != null && pct <= 15 ? rgba(Theme.red) : rgba(spec.tint);
        const pinned = isToolPinned(spec.id);
        return (
          <div key={spec.id} className="signal-item">
            <div style={{ display: "flex", alignItems: "center", position: "relative" }}>
              <span className="signal-strip" style={{ background: rgba(spec.tint, 0.9) }} />
              <button
                type="button"
                className="signal-row"
                style={{ flex: 1, minWidth: 0 }}
                aria-expanded={expanded}
                onClick={() => setOpenId(expanded ? null : spec.id)}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 2, background: rgba(spec.tint), flex: "none" }} />
                  <span style={{ fontWeight: 600, fontSize: fs(12), overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {cardName(spec)}
                  </span>
                </span>
                <span className="signal-mono">{m ? Fmt.human(m.todayTokens) : "—"}</span>
                <span className="signal-mono signal-cost">{m ? Fmt.dollars(m.todayCost) : "—"}</span>
                <span className="signal-mono signal-tps" style={{ color: m?.tps ? "var(--accent)" : T.tertiary }}>
                  {m?.tps ? Fmt.tps(m.tps) : "—"}
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                  {pct != null ? (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 6, fontSize: 10, fontFamily: "var(--mono)" }}>
                        <span style={{ color: pct <= 15 ? rgba(Theme.red) : T.primary, fontWeight: 600 }}>
                          {m?.quotaLabel ? `${formatQuotaWindowLabel(m.quotaLabel)} · ` : ""}
                          {Math.round(pct)}%
                        </span>
                        {m?.reset != null && <span className="signal-sub">{Fmt.countdown(m.reset)}</span>}
                      </div>
                      <MiniBar value={pct} tint={barColor} />
                    </>
                  ) : (
                    <span className="signal-sub">—</span>
                  )}
                </div>
                <Icon name={expanded ? "chevron.down" : "chevron.right"} size={11} color={T.tertiary} />
              </button>

              <div style={{ paddingRight: 10, display: "flex", alignItems: "center", flex: "none" }}>
                <TipWrap text={pinned ? L("取消置顶") : L("置顶常用工具")}>
                  <button
                    type="button"
                    className="plain"
                    aria-pressed={pinned}
                    aria-label={pinned ? L("取消置顶") : L("置顶常用工具")}
                    onClick={() => togglePinTool(spec.id)}
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 6,
                      display: "grid",
                      placeItems: "center",
                      background: pinned ? rgba(Theme.orange, 0.16) : "transparent",
                      color: pinned ? rgba(Theme.orange) : T.tertiary,
                    }}
                  >
                    <Icon name="star.fill" size={fs(10)} />
                  </button>
                </TipWrap>
              </div>
            </div>

            {expanded && <div className="signal-drawer">{renderCard(spec)}</div>}
          </div>
        );
      })}
    </div>
  );
}

function CardsEmptyAction({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className="rail-dock-btn"
      style={{ paddingInline: 10, opacity: disabled ? 0.6 : undefined, cursor: disabled ? "default" : undefined }}
      onClick={onClick}
      disabled={disabled}
    >
      {label}
    </button>
  );
}

function CardsPage({
  range, setRange, copy, onOpenToolsSettings,
}: {
  range: RangeKey;
  setRange: (k: RangeKey) => void;
  copy: Copy;
  onOpenToolsSettings: () => void;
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
    getPref<string>(HOME_VIEW_KEY, "cards") === "signals" ? "signals" : "cards",
  );
  const [samples, setSamples] = useState<number[]>([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

  const threshold = hudAlertThreshold();
  const liveSummary = useMemo(() => summarizeTelemetry(usage, threshold, range), [usage, threshold, range]);

  useEffect(() => {
    setSamples((prev) => appendPulseSample(prev, liveSummary.activeTps, 20));
  }, [liveSummary.activeTps, usage]);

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
      <div style={{ minHeight: 140, display: "grid", placeContent: "center", justifyItems: "center", gap: 10, color: T.secondary, fontSize: fs(12) }}>
        {error ? (
          <>
            <span role="status" style={{ display: "flex", gap: 8, alignItems: "center", maxWidth: "100%" }}>
              <Icon name="exclamationmark.triangle.fill" color={rgba(Theme.claude)} size={fs(13)} />
              <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{error}</span>
            </span>
            <CardsEmptyAction label={L("立即刷新")} onClick={refresh} disabled={refreshing} />
          </>
        ) : (
          <Loading />
        )}
      </div>
    );
  }

  const ctx: CardContext = { usage, range, rangeLabel: rangeLabel(range), refreshing, previewing, pref: getPref, quotaDetail: detail.payload };
  const visible = CARDS.filter((spec) => getPref(spec.visibleKey, spec.visibleDefault));
  const shown = visible.filter((spec) => safe(() => spec.active(ctx), false));
  const ordered = sortedUsageCards(shown, usage, range, pinnedToolIds());
  const q = query.trim().toLowerCase();
  const filtered = q ? ordered.filter((s) => cardName(s).toLowerCase().includes(q) || s.id.toLowerCase().includes(q)) : ordered;
  const metricsById = new Map(liveSummary.tools.map((t) => [t.id, t]));

  const switchView = (next: HomeViewMode) => {
    setViewMode(next);
    setPref(HOME_VIEW_KEY, next);
  };

  const renderCard = (spec: CardSpec) => (
    <Card key={`${spec.id}:${range}`} tint={spec.tint}>
      <CardHeadTrailing.Provider
        value={
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <CardPinButton spec={spec} />
            {safe(() => spec.copyable?.(ctx) ?? true, false) ? <CardCopyButton spec={spec} range={range} copy={copy} /> : null}
          </div>
        }
      >
        {safe(() => spec.render(ctx), <span style={{ color: T.tertiary, fontSize: fs(10) }}>{L("暂无数据")}</span>)}
      </CardHeadTrailing.Provider>
    </Card>
  );

  return (
    <>
      <PulseStage range={range} setRange={setRange} samples={samples} />

      <div className="monitor-toolbar">
        <div className="search-field">
          <Icon name="magnifyingglass" size={12} color={T.tertiary} />
          <input
            ref={searchInput}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={L("搜索工具名称…")}
            aria-label={L("搜索工具名称…")}
          />
          {query && (
            <TipWrap text={L("清空搜索")}>
              <button type="button" className="plain" aria-label={L("清空搜索")} onClick={clearSearch} style={{ color: T.tertiary }}>
                <Icon name="xmark" size={11} />
              </button>
            </TipWrap>
          )}
        </div>

        <div className="view-switch" role="tablist" aria-label={L("实时脉搏")}>
          <TipWrap text={L("按工具卡片分组展示详细指标与额度")}>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "cards"}
              className={`view-switch-btn${viewMode === "cards" ? " on" : ""}`}
              onClick={() => switchView("cards")}
            >
              <Icon name="square.grid.2x2" size={12} />
              <span>{L("卡片")}</span>
            </button>
          </TipWrap>
          <TipWrap text={L("紧凑表格横向对比所有工具的用量、速率与重置时间")}>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "signals"}
              className={`view-switch-btn${viewMode === "signals" ? " on" : ""}`}
              onClick={() => switchView("signals")}
            >
              <Icon name="list" size={12} />
              <span>{L("信号表")}</span>
            </button>
          </TipWrap>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div style={{ display: "grid", justifyItems: "center", gap: 10, padding: 28, textAlign: "center", color: T.secondary, fontSize: fs(11) }}>
          {ordered.length > 0 ? (
            <>
              <span role="status">{L("没有匹配的工具")}</span>
              <CardsEmptyAction label={L("清空搜索")} onClick={clearSearch} />
            </>
          ) : previewing ? (
            <Loading />
          ) : (
            <>
              <span role="status">
                <strong style={{ display: "block", marginBottom: 4, color: T.primary }}>{L("暂无可显示的工具")}</strong>
                {L("在支持的工具中产生用量后刷新，或检查工具与额度设置。")}
              </span>
              <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: 8 }}>
                <CardsEmptyAction label={L("工具与额度")} onClick={onOpenToolsSettings} />
                <CardsEmptyAction label={L("立即刷新")} onClick={refresh} disabled={refreshing} />
              </div>
            </>
          )}
        </div>
      ) : viewMode === "signals" ? (
        <SignalTable cards={filtered} metricsById={metricsById} renderCard={renderCard} />
      ) : (
        <div className={filtered.length === 1 ? "grid one" : "grid"}>{filtered.map(renderCard)}</div>
      )}

      <div style={{ fontSize: fs(9.5), color: T.tertiary, textAlign: "center", opacity: 0.78 }}>
        {L("成本按公开 API 单价估算，非订阅实付")}
      </div>
    </>
  );
}

const SETTINGS_TABS: SettingsTab[] = ["general", "hud", "tools", "system"];

function normalizeSettingsTab(raw: unknown): SettingsTab {
  return typeof raw === "string" && SETTINGS_TABS.includes(raw as SettingsTab) ? (raw as SettingsTab) : "general";
}

function Panel({ ready }: { ready: boolean }) {
  const [mode, setMode] = useState<PanelMode>(() =>
    new URLSearchParams(window.location.search).get("page") === "quotaHistory" ? "quotaHistory" : "cards",
  );
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [range, setRange] = useState<RangeKey>(() => {
    const value = new URLSearchParams(window.location.search).get("range") as RangeKey;
    return DISPLAY_RANGES.includes(value) ? value : "today";
  });
  const { refresh } = useUsageStore();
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
      if (event.key === "Escape") {
        setMode("cards");
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      if (event.key === "r" || event.key === "R") {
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
            // 旧负载是纯 RangeKey；带 page 的新负载是对象（弹层「查看完整曲线」跳额度曲线页）
            if (payload && typeof payload === "object") {
              setMode(payload.page === "quotaHistory" ? "quotaHistory" : "cards");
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

  const content = useMemo(() => {
    if (!ready && mode !== "cards") return <Loading />;
    switch (mode) {
      case "settings":
        return <SettingsPage onClose={() => setMode("cards")} initialTab={settingsTab} />;
      case "dashboard":
        return <DashboardPage />;
      case "projects":
        return <ProjectsPage />;
      case "quotaHistory":
        return <QuotaHistoryPage />;
      case "guide":
        return <GuidePage />;
      default:
        return (
          <CardsPage
            range={range}
            setRange={setRange}
            copy={copy}
            onOpenToolsSettings={() => {
              setSettingsTab("tools");
              setMode("settings");
            }}
          />
        );
    }
  }, [mode, settingsTab, range, copy, ready]);

  return (
    <div className="app-shell">
      <NavRail mode={mode} setMode={setMode} range={range} copy={copy} />
      <div className="app-main">
        <UpdateBanner />
        <main className="panel-scroll" ref={scroll}>
          <div className="panel-content">
            <Suspense fallback={<Loading />}>{content}</Suspense>
          </div>
        </main>
      </div>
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
  const [menuBarTitle, setMenuBarTitle] = useState(guessIsMac);
  const [popoverShortcut, setPopoverShortcut] = useState(DEFAULT_HUD_CONFIG.global_shortcut);
  const [osLight, setOsLight] = useState(() =>
    typeof window !== "undefined" ? Boolean(window.matchMedia?.("(prefers-color-scheme: light)").matches) : false,
  );
  const lastIconSigRef = useRef("");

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
    if (!usage || !inTauri) return;
    const shortcutLabel = formatShortcutLabel(popoverShortcut, menuBarTitle);
    void pushTrayTooltip(usage, detail.payload, shortcutLabel);
    if (menuBarTitle) void pushTrayTitle(trayMenuBarTitle(usage, detail.payload));
  }, [usage, detail.payload, prefsVersion, menuBarTitle, popoverShortcut]);

  useEffect(() => {
    if (!inTauri) return;
    const style = trayIconStyle();
    const color = trayIconColor();
    const remainingPct = primaryTrayRemainingPct(usage);
    const health = classifyHealth(remainingPct, false, hudAlertThreshold());
    const sig = trayIconSignature(style, color, remainingPct, health, osLight, menuBarTitle);
    if (sig === lastIconSigRef.current) return;
    lastIconSigRef.current = sig;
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
        if (!cancelled) void pushTrayIcon(pngBytes, isTemplate);
      })
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [usage, prefsVersion, menuBarTitle, osLight]);

  return null;
}

function QuotaAlertWatcher() {
  const { usage, refreshing, previewing } = useUsageStore();
  const prefsVersion = usePrefsVersion();
  const trackerRef = useRef(createEmptyQuotaAlertTracker());

  useEffect(() => {
    if (!usage || refreshing || previewing) return;
    const threshold = hudAlertThreshold();
    const lowEnabled = notifyLowQuotaEnabled();
    const resetEnabled = notifyQuotaResetEnabled();
    const tools = summarizeTelemetry(usage, threshold, "today").tools;
    const items = buildHudCycleItems(tools, false);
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
            ? L("当前剩余 %@%%，距重置还有 %@", Math.round(ev.remainingPct), Fmt.countdown(ev.reset))
            : L("当前剩余 %@%%，请留意切换备用渠道", Math.round(ev.remainingPct));
        void sendOsNotification(title, body);
      } else {
        const title = L("额度满血恢复 · %@", heading);
        const body = L("%@ 已重置至 %@%%，可以继续放心使用", heading, Math.round(ev.remainingPct));
        void sendOsNotification(title, body);
      }
    }
  }, [usage, refreshing, previewing, prefsVersion]);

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
