import { useEffect, useRef, useState } from "react";
import { CARDS } from "../cards/registry";
import type { CardContext, CardSpec } from "../cards/spec";
import { classifyHealth } from "../hud/hudMetrics";
import { inTauri } from "../lib/collector";
import { hudAlertThreshold } from "../lib/hudPrefs";
import { L, selectedLanguage, setLanguage, type LangSetting } from "../lib/i18n";
import { autostartEnabled, fetchPlatformInfo, openExternal, setAutostart } from "../lib/native";
import { getPref, setPref, usePrefsVersion } from "../lib/prefs";
import {
  notifyLowQuotaEnabled,
  notifyQuotaResetEnabled,
  setNotifyLowQuotaEnabled,
  setNotifyQuotaResetEnabled,
} from "../lib/quotaAlerts";
import { useQuotaDetail } from "../lib/quotaDetail";
import { rangeLabel, useUsageStore } from "../lib/store";
import { resolvedTheme, selectedThemeMode, setThemeMode, type ThemeMode } from "../lib/themeMode";
import {
  renderTrayIconDataUrl,
  setTrayDensity,
  setTrayIconColor,
  setTrayIconStyle,
  trayDensity,
  trayIconColor,
  trayIconStyle,
  type TrayDensity,
  type TrayIconColor,
  type TrayIconStyle,
} from "../lib/trayIcon";
import { primaryTrayRemainingPct, TRAY_QUOTA_SOURCES, trayMenuBarTitle, trayQuotaEnabled } from "../lib/trayQuota";
import { MENU_BAR_CONTENT_KEY, TOKEN_PERIOD_KEY, tokenPeriod, TRAY_TOKEN_SOURCES, trayContent, trayTokenEnabled } from "../lib/trayTokens";
import { Icon } from "../ui/Icon";
import { TipWrap } from "../ui/Tooltip";
import { FONT_SIZE_KEY, fs, rgba, T, Theme } from "../ui/theme";
import { CARD_CONFIG_KEYS, minimaxKeyStored, writeCollectorFlag } from "./settings/collectorConfig";
import { Note, Segmented, SettingsSection, StackedValue, TintToggleRow, ToggleGrid, ToggleRow } from "./settings/controls";
import { HudSettingsSection } from "./settings/HudSettingsSection";
import { DiagnosticsSection, PricingSection } from "./settings/MaintenanceSections";
import { PrivacySection } from "./settings/PrivacySection";
import { ProviderQuotaSection } from "./settings/ProviderQuotaSection";
import { UpdateSection } from "./settings/UpdateSection";

const GITHUB_URL = "https://github.com/LovelyYuumi/tokpulse";
const UPSTREAM_URL = "https://github.com/cclank/tokei";

const LANGUAGE_OPTIONS: { value: LangSetting; label: () => string }[] = [
  { value: "system", label: () => L("跟随系统") },
  { value: "zh", label: () => "中文" }, // l10n-ignore
  { value: "en", label: () => "English" },
];

const SETTINGS_CARD_ORDER = [
  "claude", "codex", "gemini", "cursor", "zed", "sub2api", "zai", "grok", "grok-bot", "doubaowork",
  "qoder", "qoderwork", "qodercli", "qodercli_cn", "hermes", "zcode", "mimocode", "openclaw",
  "pi", "prime_agent", "workbuddy", "workbuddy-ai", "codebuddy", "deepseek_harness", "opencode",
  "qwencode", "qwenwork", "kimicode", "musecode", "cmdcode", "copilot", "devin", "minimax",
];

const CARD_LABELS: Record<string, () => string> = {
  gemini: () => "Gemini / Antigravity",
  qwenwork: () => L("千问办公"),
};

function cardLabel(spec: CardSpec): string {
  const override = CARD_LABELS[spec.id];
  if (override) return override();
  return typeof spec.name === "function" ? spec.name() : spec.name;
}

function settingsCards(): CardSpec[] {
  const rank = (spec: CardSpec) => {
    const index = SETTINGS_CARD_ORDER.indexOf(spec.id);
    return index < 0 ? SETTINGS_CARD_ORDER.length + CARDS.indexOf(spec) : index;
  };
  return [...CARDS].sort((a, b) => rank(a) - rank(b));
}

function GitHubMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

function SettingsHeader({ onClose }: { onClose?: () => void }) {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    if (!inTauri) return;
    import("@tauri-apps/api/app")
      .then(({ getVersion }) => getVersion())
      .then(setVersion)
      .catch(() => setVersion(null));
  }, []);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, paddingBottom: 2 }}>
      <span
        style={{
          width: 30,
          height: 30,
          borderRadius: 15,
          flex: "none",
          display: "grid",
          placeItems: "center",
          background: rgba(Theme.cyan, 0.16),
          color: rgba(Theme.cyan),
        }}
      >
        <Icon name="gearshape.fill" size={fs(13)} strokeWidth={2.4} />
      </span>
      <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
          <span style={{ fontSize: fs(15), fontWeight: 700, color: T.primary }}>{L("设置")}</span>
          {version && <span style={{ fontSize: fs(9), fontFamily: "var(--mono)", color: T.tertiary }}>v{version}</span>}
        </div>
        <span style={{ fontSize: fs(9.5), color: T.tertiary }}>{L("外观、胶囊、自动更新与引擎诊断")}</span>
      </div>
      <div style={{ flex: 1 }} />
      <TipWrap text="GitHub">
        <button className="st-circle" aria-label="GitHub" onClick={() => void openExternal(GITHUB_URL)} style={{ width: 24, height: 24 }}>
          <GitHubMark size={13} />
        </button>
      </TipWrap>
      {onClose && (
        <TipWrap text={L("关闭设置")}>
          <button className="st-circle" aria-label={L("关闭设置")} onClick={onClose} style={{ width: 24, height: 24 }}>
            <Icon name="xmark" size={fs(10)} strokeWidth={3} />
          </button>
        </TipWrap>
      )}
    </div>
  );
}

function safeActive(spec: CardSpec, ctx: CardContext): boolean {
  try {
    return spec.active(ctx);
  } catch {
    return false;
  }
}

function AgentsSection() {
  const { usage, refresh, refreshing, previewing } = useUsageStore();
  const detail = useQuotaDetail();
  const [query, setQuery] = useState("");
  const allCards = settingsCards();

  const toggle = (spec: CardSpec, enabled: boolean) => {
    setPref(spec.visibleKey, enabled);
    const configKey = CARD_CONFIG_KEYS[spec.visibleKey];
    if (!configKey) return;
    if (spec.visibleKey === "showQoderIde") {
      void writeCollectorFlag(configKey, enabled);
    } else if (spec.visibleKey === "showMiniMax") {
      void minimaxKeyStored()
        .then((stored) => writeCollectorFlag(configKey, enabled && stored))
        .then(refresh);
    } else {
      void writeCollectorFlag(configKey, enabled).then(refresh);
    }
  };

  if (!usage) {
    return (
      <SettingsSection icon="square.grid.2x2" title={L("显示卡片")}>
        <ToggleGrid>
          {allCards.map((spec) => (
            <TintToggleRow
              key={spec.id}
              name={cardLabel(spec)}
              tint={spec.tint}
              on={getPref(spec.visibleKey, spec.visibleDefault)}
              onChange={(enabled) => toggle(spec, enabled)}
            />
          ))}
        </ToggleGrid>
      </SettingsSection>
    );
  }

  const ctx: CardContext = {
    usage,
    range: "all",
    rangeLabel: rangeLabel("all"),
    refreshing,
    previewing,
    pref: getPref,
    quotaDetail: detail.payload,
  };
  const detected = allCards.filter((spec) => safeActive(spec, ctx));
  const other = allCards.filter((spec) => !safeActive(spec, ctx));
  const q = query.trim().toLowerCase();
  const filteredOther = q
    ? other.filter((spec) => cardLabel(spec).toLowerCase().includes(q) || spec.id.toLowerCase().includes(q))
    : other;

  return (
    <SettingsSection icon="square.grid.2x2" title={L("显示卡片")}>
      <div className="st-sub-label">{L("本机已检测到 (%@)", detected.length)}</div>
      {detected.length > 0 ? (
        <ToggleGrid>
          {detected.map((spec) => (
            <TintToggleRow
              key={spec.id}
              name={cardLabel(spec)}
              tint={spec.tint}
              on={getPref(spec.visibleKey, spec.visibleDefault)}
              onChange={(enabled) => toggle(spec, enabled)}
            />
          ))}
        </ToggleGrid>
      ) : (
        <Note>{L("暂未检测到本地工具日志，可在下方展开启用或等待采集完成。")}</Note>
      )}
      {other.length > 0 && (
        <details className="st-more-tools">
          <summary>{L("其余支持的工具 (%@)", other.length)}</summary>
          <div className="st-more-body">
            <input
              type="search"
              className="st-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={L("搜索其余支持的工具…")}
              aria-label={L("搜索其余支持的工具…")}
              style={{ fontSize: fs(10) }}
            />
            {filteredOther.length > 0 ? (
              <ToggleGrid>
                {filteredOther.map((spec) => (
                  <TintToggleRow
                    key={spec.id}
                    name={cardLabel(spec)}
                    tint={spec.tint}
                    on={getPref(spec.visibleKey, spec.visibleDefault)}
                    onChange={(enabled) => toggle(spec, enabled)}
                  />
                ))}
              </ToggleGrid>
            ) : (
              <Note>{L("无匹配的工具卡片")}</Note>
            )}
          </div>
        </details>
      )}
    </SettingsSection>
  );
}

function NotificationSection() {
  return (
    <SettingsSection icon="bell" title={L("系统通知提醒")}>
      <ToggleRow
        title={L("低额度预警系统通知")}
        on={notifyLowQuotaEnabled()}
        onChange={setNotifyLowQuotaEnabled}
      />
      <ToggleRow
        title={L("额度满血恢复系统通知")}
        on={notifyQuotaResetEnabled()}
        onChange={setNotifyQuotaResetEnabled}
      />
      <Note>{L("跨过设定低额度阈值或重置满额后，发送系统原生桌面通知；同一重置周期内不重复打扰。")}</Note>
    </SettingsSection>
  );
}

function AppearanceSection() {
  const fontSize = getPref<string>(FONT_SIZE_KEY, "small") === "large" ? "large" : "small";
  const themeMode = selectedThemeMode();
  return (
    <SettingsSection icon="textformat.size" title={L("外观与语言")}>
      <StackedValue title={L("主题配色")}>
        <Segmented<ThemeMode>
          label={L("主题配色")}
          value={themeMode}
          onChange={setThemeMode}
          options={[
            { value: "dark", label: L("深色") },
            { value: "light", label: L("浅色") },
            { value: "system", label: L("跟随系统") },
          ]}
        />
      </StackedValue>
      <StackedValue title={L("语言")}>
        <select
          className="st-select"
          aria-label={L("语言")}
          value={selectedLanguage()}
          onChange={(event) => setLanguage(event.target.value as LangSetting)}
          style={{ fontSize: fs(10) }}
        >
          {LANGUAGE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label()}
            </option>
          ))}
        </select>
      </StackedValue>
      <StackedValue title={L("字体大小")}>
        <Segmented
          label={L("字体大小")}
          value={fontSize}
          onChange={(value) => setPref(FONT_SIZE_KEY, value)}
          options={[
            { value: "small", label: L("小") },
            { value: "large", label: L("大") },
          ]}
        />
      </StackedValue>
    </SettingsSection>
  );
}

const TRAY_STYLE_OPTIONS: { id: TrayIconStyle; label: () => string }[] = [
  { id: "pulse", label: () => L("极简脉动") },
  { id: "ring", label: () => L("环形水位") },
  { id: "capsule", label: () => L("圆角徽章") },
  { id: "bars", label: () => L("信号柱") },
  { id: "spark", label: () => L("星芒脉搏") },
  { id: "dot", label: () => L("极简呼吸点") },
];

const TRAY_COLOR_OPTIONS: { id: TrayIconColor; label: () => string; swatch: string }[] = [
  { id: "cyan", label: () => L("青碧信号"), swatch: "linear-gradient(135deg, #2dd4bf, #38bdf8)" },
  { id: "auto", label: () => L("跟随系统"), swatch: "linear-gradient(135deg, #f8fafc 50%, #1e293b 50%)" },
  { id: "health", label: () => L("随额度变色"), swatch: "linear-gradient(135deg, #10b981, #f59e0b 55%, #ef4444)" },
  { id: "gemini", label: () => L("星云紫"), swatch: "linear-gradient(135deg, #8b5cf6, #a78bfa)" },
  { id: "claude", label: () => L("珊瑚暖"), swatch: "linear-gradient(135deg, #eb8566, #f59e0b)" },
  { id: "amber", label: () => L("流光金"), swatch: "linear-gradient(135deg, #f59e0b, #fde047)" },
];

export function TrayQuotaSection() {
  const { usage } = useUsageStore();
  const detail = useQuotaDetail();
  const content = trayContent();
  const iconStyle = trayIconStyle();
  const iconColor = trayIconColor();
  const density = trayDensity();
  const [mac, setMac] = useState(false);
  useEffect(() => {
    void fetchPlatformInfo().then(([os]) => setMac(os === "macos"));
  }, []);

  const isLightUi = resolvedTheme() === "light";
  const remainingPct = primaryTrayRemainingPct(usage);
  const health = classifyHealth(remainingPct, false, hudAlertThreshold());
  const autoPreview =
    iconColor === "auto"
      ? {
          primary: isLightUi ? "#0F172A" : "#F8FAFC",
          secondary: isLightUi ? "#334155" : "#CBD5E1",
          isTemplate: true,
        }
      : undefined;

  const liveIconUrl = renderTrayIconDataUrl({
    style: iconStyle,
    color: iconColor,
    remainingPct: remainingPct ?? 62,
    health,
    isLightOs: isLightUi,
    isMac: mac,
    previewColors: autoPreview,
  });
  const liveTitle = usage
    ? trayMenuBarTitle(usage, detail.payload)
    : density === "icon"
      ? ""
      : density === "single"
        ? "47%"
        : "47% · 52%";

  return (
    <SettingsSection icon="menubar.rectangle" title={mac ? L("菜单栏") : L("托盘提示")}>
      <div className="st-tray-preview" aria-label={L("实时预览")}>
        <span className="st-tray-preview-lbl">{L("实时预览")}</span>
        <div className="st-tray-pill">
          {liveIconUrl && <img src={liveIconUrl} width={18} height={18} alt="" />}
          {mac && liveTitle && <span className="st-tray-pill-txt">{liveTitle}</span>}
        </div>
      </div>

      <StackedValue title={L("图标样式")}>
        <div className="st-style-grid" role="radiogroup" aria-label={L("图标样式")}>
          {TRAY_STYLE_OPTIONS.map((opt) => {
            const active = iconStyle === opt.id;
            const tileUrl = renderTrayIconDataUrl({
              style: opt.id,
              color: iconColor,
              remainingPct: remainingPct ?? 62,
              health,
              isLightOs: isLightUi,
              isMac: mac,
              previewColors: autoPreview,
            });
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`st-style-tile${active ? " active" : ""}`}
                onClick={() => setTrayIconStyle(opt.id)}
              >
                {tileUrl && <img src={tileUrl} width={20} height={20} alt="" />}
                <span>{opt.label()}</span>
              </button>
            );
          })}
        </div>
      </StackedValue>

      <StackedValue title={L("图标配色")}>
        <div className="st-color-grid" role="radiogroup" aria-label={L("图标配色")}>
          {TRAY_COLOR_OPTIONS.map((opt) => {
            const active = iconColor === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`st-color-pill${active ? " active" : ""}`}
                onClick={() => setTrayIconColor(opt.id)}
              >
                <span className="st-color-swatch" style={{ background: opt.swatch }} />
                <span>{opt.label()}</span>
              </button>
            );
          })}
        </div>
      </StackedValue>

      {mac && (
        <StackedValue title={L("菜单栏信息量")}>
          <Segmented<TrayDensity>
            label={L("菜单栏信息量")}
            value={density}
            options={[
              { value: "dual", label: L("双项") },
              { value: "single", label: L("单项") },
              { value: "icon", label: L("仅图标") },
            ]}
            onChange={setTrayDensity}
          />
        </StackedValue>
      )}

      <StackedValue title={L("显示内容")}>
        <Segmented
          label={L("显示内容")}
          value={content}
          options={[
            { value: "quota", label: L("额度百分比") },
            { value: "tokens", label: L("Token 用量") },
          ]}
          onChange={(value) => setPref(MENU_BAR_CONTENT_KEY, value)}
        />
      </StackedValue>
      {content === "tokens" ? (
        <>
          <StackedValue title={L("用量范围")}>
            <Segmented
              label={L("用量范围")}
              value={tokenPeriod()}
              options={[
                { value: "today", label: L("今日") },
                { value: "cycle", label: L("本周期") },
              ]}
              onChange={(value) => setPref(TOKEN_PERIOD_KEY, value)}
            />
          </StackedValue>
          <StackedValue title={L("用量来源")}>
            <ToggleGrid>
              {TRAY_TOKEN_SOURCES.map((source) => (
                <TintToggleRow
                  key={source.id}
                  name={source.label}
                  tint={source.tint}
                  on={trayTokenEnabled(source)}
                  onChange={(enabled) => setPref(source.key, enabled)}
                />
              ))}
            </ToggleGrid>
          </StackedValue>
        </>
      ) : (
        <ToggleGrid>
          {TRAY_QUOTA_SOURCES.map((source) => (
            <TintToggleRow
              key={source.id}
              name={source.label()}
              tint={source.tint}
              on={trayQuotaEnabled(source)}
              onChange={(enabled) => setPref(source.key, enabled)}
            />
          ))}
        </ToggleGrid>
      )}
    </SettingsSection>
  );
}

function SystemSection() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () =>
      autostartEnabled()
        .then(setEnabled)
        .catch((err) => {
          setEnabled(false);
          setError(String(err));
        });
    void load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);
  const toggle = async (next: boolean) => {
    setError("");
    try {
      await setAutostart(next);
      setEnabled(await autostartEnabled());
    } catch (err) {
      setError(String(err));
      setEnabled(await autostartEnabled().catch(() => !next));
    }
  };
  return (
    <SettingsSection icon="gearshape.2" title={L("系统与关于")}>
      <ToggleRow title={L("登录时启动")} on={enabled === true} disabled={enabled === null} onChange={(next) => void toggle(next)} />
      {error && <Note color={rgba(Theme.red, 0.85)}>{error}</Note>}
      <Note>
        {L("TokPulse (脉刻) · MIT License。数据采集引擎基于开源项目 cclank/tokei 构建。")}
      </Note>
      <div style={{ display: "flex", gap: 10 }}>
        <button type="button" className="plain" onClick={() => void openExternal(GITHUB_URL)} style={{ fontSize: fs(9.5), color: rgba(Theme.cyan) }}>
          TokPulse GitHub ↗
        </button>
        <button type="button" className="plain" onClick={() => void openExternal(UPSTREAM_URL)} style={{ fontSize: fs(9.5), color: T.tertiary }}>
          Tokei (Upstream) ↗
        </button>
      </div>
    </SettingsSection>
  );
}

export type SettingsTab = "general" | "hud" | "tools" | "system";

const TAB_ITEMS: { id: SettingsTab; icon: string; label: () => string }[] = [
  { id: "general", icon: "textformat.size", label: () => L("常规与外观") },
  { id: "hud", icon: "panel.top", label: () => L("胶囊与托盘") },
  { id: "tools", icon: "square.grid.2x2", label: () => L("工具与额度") },
  { id: "system", icon: "gearshape.2", label: () => L("更新与诊断") },
];

export default function SettingsPage({
  onClose,
  initialTab = "general",
}: {
  onClose?: () => void;
  initialTab?: SettingsTab;
} = {}) {
  usePrefsVersion();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const onTabKeyDown = (event: React.KeyboardEvent, index: number) => {
    let nextIndex = -1;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % TAB_ITEMS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + TAB_ITEMS.length) % TAB_ITEMS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TAB_ITEMS.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    setTab(TAB_ITEMS[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <SettingsHeader onClose={onClose} />
      <div className="st-tabs" role="tablist" aria-label={L("设置分组")}>
        {TAB_ITEMS.map((item, idx) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              id={`st-tab-${item.id}`}
              aria-controls={`st-panel-${item.id}`}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className="st-tab"
              onClick={() => setTab(item.id)}
              onKeyDown={(e) => onTabKeyDown(e, idx)}
            >
              <Icon name={item.icon} size={fs(11)} strokeWidth={2.1} />
              <span>{item.label()}</span>
            </button>
          );
        })}
      </div>
      <div className="st-panel" role="tabpanel" id={`st-panel-${tab}`} aria-labelledby={`st-tab-${tab}`}>
        {tab === "general" && (
          <>
            <AppearanceSection />
            <NotificationSection />
            <PrivacySection />
          </>
        )}
        {tab === "hud" && (
          <>
            <HudSettingsSection />
            <TrayQuotaSection />
          </>
        )}
        {tab === "tools" && (
          <>
            <AgentsSection />
            <ProviderQuotaSection />
            <PricingSection />
          </>
        )}
        {tab === "system" && (
          <>
            <UpdateSection />
            <DiagnosticsSection />
            <SystemSection />
          </>
        )}
      </div>
    </div>
  );
}
