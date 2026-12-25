import { useEffect, useMemo, useState } from "react";
import { CARDS } from "../cards/registry";
import type { CardContext } from "../cards/spec";
import { inTauri } from "../lib/collector";
import {
  DEFAULT_HUD_CONFIG,
  fetchHudState,
  hudStyle,
  setHudStyle,
  setHudVisible,
  type HudConfig,
  type HudStyle,
} from "../lib/hudPrefs";
import { L, selectedLanguage, setLanguage, type LangSetting } from "../lib/i18n";
import { autostartEnabled, fetchPlatformInfo, setAutostart } from "../lib/native";
import { getPref, setPref, usePrefsVersion } from "../lib/prefs";
import { formatShortcutLabel, guessIsMac } from "../lib/shortcutFormat";
import { rangeLabel, useUsageStore } from "../lib/store";
import { SchemePicker } from "../pages/settings/ThemeGallery";
import { Segmented, Switch } from "../pages/settings/controls";
import { MOTION, THEME_ID, useAppearance } from "../themes/appearance";
import { names } from "../themes/labels";
import { themes, type Motion, type ThemeId } from "../themes/registry";
import { SceneCanvas } from "../themes/SceneCanvas";
import { Icon, TokPulseLogo } from "../ui/Icon";
import { rgba } from "../ui/theme";
import {
  isFirstOnboardingStep,
  isLastOnboardingStep,
  nextOnboardingStep,
  ONBOARDING_STEPS,
  onboardingStepIndex,
  prevOnboardingStep,
  type OnboardingStep,
} from "./onboardingState";
import "./onboarding.css";

function WelcomeStep() {
  return (
    <>
      <div className="onb-hero">
        <div className="onb-logo-ring">
          <TokPulseLogo size={42} />
        </div>
        <h2>{L("欢迎使用 TokPulse（脉刻）")}</h2>
        <p>{L("为本地 AI 编程工具打造的精密脉动仪。实时掌握 Token 用量、订阅额度、输出速度与年度趋势。")}</p>
      </div>
      <div className="onb-lang-box">
        <span className="onb-lang-label">
          <Icon name="globe" size={13} />
          {L("界面语言")}
        </span>
        <Segmented<LangSetting>
          label={L("界面语言")}
          value={selectedLanguage()}
          onChange={setLanguage}
          options={[
            { value: "system", label: L("跟随系统") },
            { value: "zh", label: "中文" }, // l10n-ignore
            { value: "en", label: "English" }, // l10n-ignore
          ]}
        />
      </div>
      <div className="onb-badges">
        <div className="onb-badge">
          <Icon name="lock.shield" size={20} color="var(--accent)" />
          <strong>{L("零遥测")}</strong>
          <span>{L("绝不向第三方上报使用行为")}</span>
        </div>
        <div className="onb-badge">
          <Icon name="cpu" size={20} color="var(--accent)" />
          <strong>{L("纯本地优先")}</strong>
          <span>{L("直接解析本机日志与缓存")}</span>
        </div>
        <div className="onb-badge">
          <Icon name="square.grid.2x2" size={20} color="var(--accent)" />
          <strong>{L("30+ 工具覆盖")}</strong>
          <span>{L("Claude、Codex、Gemini 等")}</span>
        </div>
      </div>
    </>
  );
}

function ThemeStep() {
  const { theme, scheme, motion } = useAppearance();
  const [hover, setHover] = useState<ThemeId | null>(null);
  const active = hover ?? theme.id;
  return (
    <>
      <div className="onb-step-head">
        <h2>{L("挑选你的主题工作室")}</h2>
        <p>{L("点击即时切换，背景与三个窗口同步生效。随时可在设置中微调粒子与追光效果。")}</p>
      </div>
      <div className="onb-theme-controls">
        <div className="onb-control-group">
          <span>{L("主题配色")}</span>
          <SchemePicker />
        </div>
        <div className="onb-control-group">
          <span>{L("动效强度")}</span>
          <Segmented<Motion>
            label={L("动效强度")}
            value={motion}
            onChange={(value) => setPref(MOTION, value)}
            options={[
              { value: "still", label: L("静态") },
              { value: "gentle", label: L("轻柔") },
              { value: "vivid", label: L("绚丽") },
            ]}
          />
        </div>
      </div>
      <fieldset className="onb-theme-grid" onMouseLeave={() => setHover(null)}>
        <legend className="onb-sr-only">{L("选择主题")}</legend>
        {themes.map((item) => (
          <label
            key={item.id}
            className="theme-tile"
            data-selected={theme.id === item.id}
            onMouseEnter={() => setHover(item.id)}
          >
            <input
              type="radio"
              name="onboarding-palette"
              value={item.id}
              checked={theme.id === item.id}
              onChange={() => setPref(THEME_ID, item.id)}
            />
            <SceneCanvas theme={item} animate={active === item.id} />
            <span className="theme-caption">
              {names[item.id]()}
              <span className="theme-swatches" aria-hidden="true">
                {item[scheme].slice(1).map((color) => (
                  <i key={color} style={{ background: color }} />
                ))}
              </span>
            </span>
            {theme.id === item.id && (
              <span className="theme-check">
                <Icon name="checkmark" size={12} strokeWidth={3} />
              </span>
            )}
          </label>
        ))}
      </fieldset>
    </>
  );
}

function WorkflowStep() {
  const [hudCfg, setHudCfg] = useState<HudConfig>(DEFAULT_HUD_CONFIG);
  const [isMac, setIsMac] = useState(guessIsMac);
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  const style = hudStyle();

  useEffect(() => {
    void fetchPlatformInfo().then(([os]) => setIsMac(os === "macos"));
    if (!inTauri) return;
    void fetchHudState().then(setHudCfg);
    void autostartEnabled()
      .then(setAutostartState)
      .catch(() => setAutostartState(false));
  }, []);

  const panelKey = formatShortcutLabel(hudCfg.global_shortcut, isMac);
  const hudKey = formatShortcutLabel(hudCfg.hud_shortcut, isMac);

  const toggleHud = async (visible: boolean) => {
    const next = await setHudVisible(visible);
    setHudCfg(next);
  };

  const toggleAutostart = async (next: boolean) => {
    try {
      await setAutostart(next);
      setAutostartState(await autostartEnabled());
    } catch {
      setAutostartState(!next);
    }
  };

  return (
    <>
      <div className="onb-step-head">
        <h2>{L("熟悉三种常驻视角")}</h2>
        <p>{L("按需呼出弹层、贴边挂起桌面胶囊，或展开主面板查看深度分析与年报。")}</p>
      </div>
      <div className="onb-surfaces">
        <div className="onb-surface-card">
          <div className="onb-surface-icon"><Icon name="panel.top" size={17} /></div>
          <h3>{L("菜单栏 / 托盘弹层")}</h3>
          <p>{L("点击状态栏图标或按快捷键随时速览额度与今日用量。")}</p>
          {panelKey && <kbd>{panelKey}</kbd>}
        </div>
        <div className="onb-surface-card">
          <div className="onb-surface-icon"><Icon name="sparkles" size={17} /></div>
          <h3>{L("桌面悬浮胶囊")}</h3>
          <p>{L("跨桌面置顶显示实时剩余额度与输出速度，支持贴边半隐。")}</p>
          <div className="onb-hud-toggle-row">
            <span>{L("显示胶囊")}</span>
            <Switch label={L("显示悬浮胶囊")} on={hudCfg.visible} onChange={(v) => void toggleHud(v)} />
          </div>
          <Segmented<HudStyle>
            label={L("胶囊形态")}
            value={style}
            onChange={setHudStyle}
            options={[
              { value: "minimal", label: L("极简") },
              { value: "detailed", label: L("双行") },
            ]}
          />
          {hudKey && <kbd>{hudKey}</kbd>}
        </div>
        <div className="onb-surface-card">
          <div className="onb-surface-icon"><Icon name="square.grid.2x2" size={17} /></div>
          <h3>{L("完整主面板")}</h3>
          <p>{L("管理 30+ AI 工具、查看 7 天额度曲线、项目足迹与年度海报。")}</p>
        </div>
      </div>
      {inTauri && (
        <div className="onb-autostart-row">
          <div className="onb-autostart-meta">
            <Icon name="power" size={16} color="var(--accent)" />
            <div>
              <strong>{L("登录时启动")}</strong>
              <span>{L("开机后静默常驻菜单栏/托盘，随时记录用量变化")}</span>
            </div>
          </div>
          <Switch
            label={L("登录时启动")}
            on={autostart === true}
            disabled={autostart === null}
            onChange={(next) => void toggleAutostart(next)}
          />
        </div>
      )}
    </>
  );
}

function ReadyStep() {
  const { usage, refreshing } = useUsageStore();
  const detected = useMemo(() => {
    if (!usage) return [];
    const ctx: CardContext = {
      usage,
      range: "month",
      rangeLabel: rangeLabel("month"),
      refreshing,
      previewing: false,
      pref: getPref,
      quotaDetail: null,
    };
    return CARDS.filter((spec) => {
      try {
        return spec.active(ctx);
      } catch {
        return false;
      }
    });
  }, [usage, refreshing]);

  return (
    <>
      <div className="onb-step-head">
        <h2>{L("一切就绪，正在检测本机工具")}</h2>
        <p>{L("以下是当前在你的设备上自动发现的 AI 工具。之后也可在「设置 → 工具与额度」随时增删或固定。")}</p>
      </div>
      {detected.length > 0 ? (
        <div className="onb-tools-grid">
          {detected.map((spec) => (
            <div key={spec.id} className="onb-tool-chip">
              <span className="onb-tool-dot" style={{ background: rgba(spec.tint) }} />
              <span>{typeof spec.name === "function" ? spec.name() : spec.name}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="onb-tools-empty">
          <Icon name={refreshing || !usage ? "arrow.clockwise" : "info.circle"} size={18} color="var(--accent)" />
          <span>
            {refreshing || !usage
              ? L("正在后台扫描本机日志与额度，不必等待，可以直接进入主界面。")
              : L("暂未检测到近期活跃工具。开始使用 Claude Code、Codex、Gemini 等工具后会自动显示。")}
          </span>
        </div>
      )}
      {detected.length > 0 && (refreshing || !usage) && (
        <div className="onb-scan-status">
          <span className="spinner" />
          <span>{L("仍在同步最新额度与日志…")}</span>
        </div>
      )}
    </>
  );
}

export function OnboardingModal({ onComplete }: { onComplete: () => void }) {
  usePrefsVersion();
  const [step, setStep] = useState<OnboardingStep>("welcome");
  const idx = onboardingStepIndex(step);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onComplete();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onComplete]);

  return (
    <div className="onb-backdrop" role="dialog" aria-modal="true" aria-label={L("新手引导")}>
      <div className="onb-dialog">
        <header className="onb-top">
          <div className="onb-progress" role="tablist" aria-label={L("引导进度")}>
            {ONBOARDING_STEPS.map((id, i) => (
              <button
                key={id}
                type="button"
                role="tab"
                className="onb-pill"
                aria-label={L("第 %@ 步", i + 1)}
                aria-selected={id === step}
                data-active={id === step}
                data-done={i < idx}
                onClick={() => setStep(id)}
              />
            ))}
          </div>
          <button type="button" className="onb-skip" onClick={onComplete}>
            {L("跳过")}
          </button>
        </header>

        <div className="onb-body">
          {step === "welcome" && <WelcomeStep />}
          {step === "theme" && <ThemeStep />}
          {step === "workflow" && <WorkflowStep />}
          {step === "ready" && <ReadyStep />}
        </div>

        <footer className="onb-footer">
          <button
            type="button"
            className="onb-btn-secondary"
            disabled={isFirstOnboardingStep(step)}
            onClick={() => setStep(prevOnboardingStep(step))}
          >
            <Icon name="chevron.left" size={14} />
            {L("上一步")}
          </button>
          {isLastOnboardingStep(step) ? (
            <button type="button" className="onb-btn-primary" onClick={onComplete}>
              <Icon name="checkmark" size={14} strokeWidth={2.6} />
              {L("进入 TokPulse")}
            </button>
          ) : (
            <button type="button" className="onb-btn-primary" onClick={() => setStep(nextOnboardingStep(step))}>
              {L("下一步")}
              <Icon name="chevron.right" size={14} />
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
