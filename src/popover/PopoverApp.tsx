import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { CARDS } from "../cards/registry";
import type { CardContext, CardSpec } from "../cards/spec";
import { summarizeTelemetry, type HealthLevel } from "../hud/hudMetrics";
import { sortedUsageCards } from "../lib/cardOrder";
import { call, inTauri } from "../lib/collector";
import * as Fmt from "../lib/fmt";
import { fetchHudState, hudAlertThreshold, setHudVisible } from "../lib/hudPrefs";
import { L } from "../lib/i18n";
import { getPref, usePrefsVersion } from "../lib/prefs";
import { privacyMaskEnabled, setPrivacyMask } from "../lib/privacyMask";
import { loadQuotaDetail, useQuotaDetail } from "../lib/quotaDetail";
import { formatToolQuotaHeading } from "../lib/quotaLabel";
import { rangeLabel, useUsageStore } from "../lib/store";
import { hidePopover, openMainWindow, openSettingsWindow } from "../lib/surface";
import { DISPLAY_RANGES, type RangeKey } from "../lib/types";
import { fetchSharedUpdateState, requestUpdateAction, type SharedUpdateState } from "../lib/updater";
import { Icon, TokPulseLogo } from "../ui/Icon";
import { Card, CardHeadTrailing } from "../ui/kit";
import { TipWrap } from "../ui/Tooltip";
import { fs, rgba, T, Theme } from "../ui/theme";
import "./popover.css";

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

export function PopoverApp() {
  usePrefsVersion();
  const { usage, error, refreshing, previewing, lastUpdated, refresh } = useUsageStore();
  const detail = useQuotaDetail();
  const [range, setRange] = useState<RangeKey>("today");
  const [hudVisible, setHudVis] = useState(true);
  const [awake, setAwake] = useState(false);
  const [updateState, setUpdateState] = useState<SharedUpdateState | null>(null);
  const [copyFooter, setCopyFooter] = useState(false);
  const [copiedTool, setCopiedTool] = useState<string | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const masked = privacyMaskEnabled();

  useEffect(() => {
    loadQuotaDetail(false, true);
    void fetchHudState().then((cfg) => setHudVis(cfg.visible));
    void fetchSharedUpdateState().then((st) => st && setUpdateState(st));
    if (inTauri) {
      void call<boolean>("keep_awake_active").then((v) => setAwake(Boolean(v)));
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void hidePopover();
      }
    };
    window.addEventListener("keydown", onKey);
    if (!inTauri) return () => window.removeEventListener("keydown", onKey);

    let disposed = false;
    let offs: (() => void)[] = [];
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const listeners = await Promise.all([
        listen<{ visible: boolean }>("tokpulse://hud-state", (e) => {
          if (!disposed) setHudVis(e.payload.visible);
        }),
        listen<SharedUpdateState>("tokpulse://update-state", (e) => {
          if (!disposed) setUpdateState(e.payload);
        }),
        listen("tokpulse://popover-shown", () => {
          if (disposed) return;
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
    };
  }, []);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const threshold = hudAlertThreshold();
  const summary = useMemo(() => summarizeTelemetry(usage, threshold, range), [usage, threshold, range]);

  const toggleHud = async () => {
    const next = await setHudVisible(!hudVisible);
    setHudVis(next.visible);
  };

  const toggleAwake = async () => {
    const next = await call<boolean>("set_keep_awake", { on: !awake });
    setAwake(next ?? !awake);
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
  const ordered = usage ? sortedUsageCards(shown, usage, range) : [];
  const inactive = visible.filter((spec) => !shown.includes(spec)).map(cardName);
  const lowest = summary.lowestQuota;
  const hasUpdate = Boolean(updateState?.available_version);

  const handleUpdateClick = () => {
    if (!updateState?.available_version) return;
    if (updateState.mode === "native") {
      void requestUpdateAction("install");
    } else {
      void openSettingsWindow();
    }
  };

  return (
    <div className="popover-stage">
      <div className="popover-shell">
        <header className="popover-head">
          <div className="popover-brand">
            <TokPulseLogo size={22} />
            <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
              <span className="popover-brand-title">TokPulse</span>
              <span className="popover-brand-stamp">
                <span className={`rail-live-dot${refreshing ? " busy" : ""}`} />
                <span>{lastUpdated}</span>
              </span>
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
              <TipWrap text={hudVisible ? L("点击隐藏桌面悬浮胶囊") : L("点击显示桌面悬浮胶囊")}>
                <button
                  type="button"
                  className={`popover-btn${hudVisible ? " active" : ""}`}
                  aria-pressed={hudVisible}
                  onClick={() => void toggleHud()}
                >
                  <span className={`pulse-hud-dot${hudVisible ? " on" : ""}`} />
                  <Icon name="panel.top" size={11} />
                  <span>{hudVisible ? L("胶囊已开") : L("胶囊已藏")}</span>
                </button>
              </TipWrap>
            )}

            <TipWrap text={L("打开主面板")}>
              <button
                type="button"
                className="popover-btn"
                onClick={() => void openMainWindow(range)}
              >
                <Icon name="arrow.up.right" size={11} />
                <span>{L("主面板")}</span>
              </button>
            </TipWrap>

            <TipWrap text={L("打开设置")}>
              <button
                type="button"
                className="popover-btn icon-only"
                aria-label={L("设置")}
                onClick={() => void openSettingsWindow()}
              >
                <Icon name="gearshape" size={12} />
              </button>
            </TipWrap>
          </div>
        </header>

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
                  onClick={() => setRange(key)}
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
            <div className={ordered.length === 1 ? "popover-grid one" : "popover-grid"}>
              {ordered.map((spec) => {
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
                  <Card key={`${spec.id}:${range}`} tint={spec.tint}>
                    <CardHeadTrailing.Provider value={copyBtn}>
                      {safe(() => spec.render(ctx!), <span style={{ color: T.tertiary, fontSize: fs(10) }}>{L("暂无数据")}</span>)}
                    </CardHeadTrailing.Provider>
                  </Card>
                );
              })}
            </div>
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
                onClick={() => setPrivacyMask(!masked)}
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
                onClick={() => void toggleAwake()}
              >
                <Icon name={awake ? "cup.and.saucer.fill" : "cup.and.saucer"} size={12} />
              </button>
            </TipWrap>

            <TipWrap text={copyFooter ? L("已复制分享图到剪贴板") : L("生成当前用量与费用摘要分享图")}>
              <button
                type="button"
                className={`popover-btn icon-only${copyFooter ? " active" : ""}`}
                aria-label={L("分享图")}
                onClick={() => void copySummaryImage()}
              >
                <Icon name={copyFooter ? "checkmark" : "photo.on.rectangle"} size={12} />
              </button>
            </TipWrap>

            <TipWrap text={L("立即刷新")}>
              <button
                type="button"
                className="popover-btn icon-only"
                aria-label={L("刷新")}
                onClick={refresh}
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
