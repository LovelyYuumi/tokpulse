import { useEffect, useState } from "react";
import { inTauri } from "../lib/collector";
import { DEFAULT_HUD_CONFIG, fetchHudState, type HudConfig } from "../lib/hudPrefs";
import { L } from "../lib/i18n";
import { fetchPlatformInfo } from "../lib/native";
import { formatShortcutLabel, guessIsMac } from "../lib/shortcutFormat";
import { Icon } from "../ui/Icon";
import { fs, rgba, Theme, type RGB } from "../ui/theme";
import "./guide.css";

function FeatureTile({
  icon,
  tint,
  title,
  sub,
}: {
  icon: string;
  tint: RGB;
  title: string;
  sub: string;
}) {
  return (
    <div className="guide-tile">
      <span
        className="guide-tile-icon"
        style={{
          background: rgba(tint, 0.14),
          border: `1px solid ${rgba(tint, 0.28)}`,
          color: rgba(tint),
        }}
      >
        <Icon name={icon} size={fs(13)} strokeWidth={2.2} />
      </span>
      <div className="guide-tile-text">
        <span className="guide-tile-title">{title}</span>
        <span className="guide-tile-sub">{sub}</span>
      </div>
    </div>
  );
}

export default function GuidePage() {
  const [hudCfg, setHudCfg] = useState<HudConfig>(DEFAULT_HUD_CONFIG);
  const [isMac, setIsMac] = useState(guessIsMac);

  useEffect(() => {
    void fetchPlatformInfo().then(([os]) => setIsMac(os === "macos"));
    if (!inTauri) return;
    void fetchHudState().then((cfg) => {
      if (cfg) setHudCfg(cfg);
    });
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const off = await listen<HudConfig>("tokpulse://hud-state", (e) => {
        if (!disposed) setHudCfg(e.payload);
      });
      if (disposed) off();
      else unlisten = off;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const panelShortcut = formatShortcutLabel(hudCfg.global_shortcut, isMac);
  const hudShortcut = formatShortcutLabel(hudCfg.hud_shortcut, isMac);

  return (
    <div className="guide-page">
      <header className="guide-head">
        <div className="guide-head-left">
          <span className="guide-head-badge">
            <Icon name="book.open" size={fs(15)} strokeWidth={2.2} />
          </span>
          <div>
            <h2 className="guide-head-title">{L("使用指南")}</h2>
            <p className="guide-head-sub">{L("三窗联动 · 一眼掌握额度、速率与消耗")}</p>
          </div>
        </div>
      </header>

      {/* Three Entry Surfaces */}
      <div className="guide-surfaces">
        <div className="guide-surface-card">
          <div className="guide-surface-top">
            <span className="guide-surface-id">
              <span className="guide-icon-box" style={{ background: rgba(Theme.cyan, 0.14), color: rgba(Theme.cyan) }}>
                <Icon name="menubar.rectangle" size={fs(13)} />
              </span>
              <span className="guide-surface-title">{L("状态栏弹层")}</span>
            </span>
            {panelShortcut && <kbd className="guide-kbd">{panelShortcut}</kbd>}
          </div>
          <div className="guide-mockup" aria-hidden="true">
            <div className="guide-mock-popover">
              <div className="guide-mock-row">
                <Icon name="square.grid.2x2" size={10} color={rgba(Theme.orange)} />
                <div className="guide-mock-track">
                  <div className="guide-mock-fill" style={{ width: "68%", background: rgba(Theme.gemini) }} />
                </div>
              </div>
              <div className="guide-mock-row">
                <Icon name="chart.xyaxis.line" size={10} color="var(--text-tertiary)" />
                <div className="guide-mock-track">
                  <div className="guide-mock-fill" style={{ width: "92%", background: rgba(Theme.codex) }} />
                </div>
              </div>
            </div>
          </div>
          <span className="guide-surface-meta">{L("运行概览与额度趋势")}</span>
        </div>

        <div className="guide-surface-card">
          <div className="guide-surface-top">
            <span className="guide-surface-id">
              <span className="guide-icon-box" style={{ background: rgba(Theme.green, 0.14), color: rgba(Theme.green) }}>
                <Icon name="panel.top" size={fs(13)} />
              </span>
              <span className="guide-surface-title">{L("桌面悬浮胶囊")}</span>
            </span>
            {hudShortcut && <kbd className="guide-kbd">{hudShortcut}</kbd>}
          </div>
          <div className="guide-mockup" aria-hidden="true">
            <div className="guide-mock-pill">
              <span className="guide-mock-dot" style={{ background: rgba(Theme.green), boxShadow: `0 0 6px ${rgba(Theme.green, 0.7)}` }} />
              <span style={{ color: "var(--text-secondary)" }}>Gemini</span>
              <span style={{ color: rgba(Theme.green), marginLeft: "auto" }}>51%</span>
              <span style={{ color: "var(--text-tertiary)", fontSize: 9 }}>· 35.2M</span>
            </div>
          </div>
          <span className="guide-surface-meta">{L("跨桌面常驻 · 右键切形态")}</span>
        </div>

        <div className="guide-surface-card">
          <div className="guide-surface-top">
            <span className="guide-surface-id">
              <span className="guide-icon-box" style={{ background: rgba(Theme.gemini, 0.14), color: rgba(Theme.gemini) }}>
                <Icon name="waveform.path.ecg" size={fs(13)} />
              </span>
              <span className="guide-surface-title">{L("全景主面板")}</span>
            </span>
            <span className="guide-kbd">33+ AI</span>
          </div>
          <div className="guide-mockup" aria-hidden="true">
            <svg width="100%" height="28" viewBox="0 0 180 28" preserveAspectRatio="none">
              <polyline
                fill="none"
                stroke={rgba(Theme.cyan)}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points="2,22 24,20 44,11 66,18 90,6 116,15 142,8 178,12"
              />
            </svg>
          </div>
          <span className="guide-surface-meta">{L("项目足迹 · 趋势复盘")}</span>
        </div>
      </div>

      {/* 8 Icon Tiles */}
      <div className="guide-mosaic">
        <FeatureTile icon="square.grid.2x2" tint={Theme.orange} title={L("运行概览")} sub={L("直接查看模型速度、缓存命中和剩余额度")} />
        <FeatureTile icon="bell" tint={Theme.cyan} title={L("主动提醒")} sub={L("低额预警 · 满血恢复")} />
        <FeatureTile icon="pin" tint={Theme.orange} title={L("贴边与锁位")} sub={L("左右贴边 · 防误触固定")} />
        <FeatureTile icon="eye.off" tint={Theme.gemini} title={L("隐私脱敏")} sub={L("一键隐藏账号与邮箱")} />
        <FeatureTile icon="cup.and.saucer.fill" tint={Theme.orange} title={L("防休眠")} sub={L("长任务不断线")} />
        <FeatureTile icon="photo.on.rectangle" tint={Theme.green} title={L("一键战报")} sub={L("复制分享图到剪贴板")} />
        <FeatureTile icon="arrow.up.circle" tint={Theme.cyan} title={L("自动更新")} sub={L("签名包一键热升级")} />
        <FeatureTile icon="shield.check" tint={Theme.green} title={L("本地零遥测")} sub={L("数据绝不上传第三方")} />
      </div>

      {/* Compact Visual Cheat-Sheet */}
      <div className="guide-bottom">
        <div className="guide-sheet">
          <div className="guide-sheet-head">
            <Icon name="keyboard" size={fs(13)} color={rgba(Theme.cyan)} />
            <span>{L("快捷操作")}</span>
          </div>
          <div className="guide-chip-list">
            {panelShortcut && (
              <span className="guide-chip">
                <span className="guide-chip-key">{panelShortcut}</span>
                <span>{L("弹层")}</span>
              </span>
            )}
            {hudShortcut && (
              <span className="guide-chip">
                <span className="guide-chip-key">{hudShortcut}</span>
                <span>{L("胶囊")}</span>
              </span>
            )}
            <span className="guide-chip">
              <span className="guide-chip-key">R</span>
              <span>{L("刷新")}</span>
            </span>
            <span className="guide-chip">
              <span className="guide-chip-key">Esc</span>
              <span>{L("收起")}</span>
            </span>
            <span className="guide-chip">
              <Icon name="panel.top" size={11} color={rgba(Theme.green)} />
              <span>{L("右键胶囊切形态")}</span>
            </span>
          </div>
        </div>

        <div className="guide-sheet">
          <div className="guide-sheet-head">
            <Icon name="gauge.medium" size={fs(13)} color={rgba(Theme.green)} />
            <span>{L("灯色与指标")}</span>
          </div>
          <div className="guide-chip-list">
            <span className="guide-chip">
              <span className="guide-mock-dot" style={{ background: rgba(Theme.green) }} />
              <span>{L("充足")}</span>
            </span>
            <span className="guide-chip">
              <span className="guide-mock-dot" style={{ background: rgba(Theme.orange) }} />
              <span>{L("偏低")}</span>
            </span>
            <span className="guide-chip">
              <span className="guide-mock-dot" style={{ background: rgba(Theme.red) }} />
              <span>{L("预警")}</span>
            </span>
            <span className="guide-chip">
              <span className="guide-chip-key">tok/s</span>
              <span>{L("速率")}</span>
            </span>
            <span className="guide-chip">
              <span className="guide-chip-key">TTFT</span>
              <span>{L("首字")}</span>
            </span>
            <span className="guide-chip">
              <span className="guide-chip-key">Hit</span>
              <span>{L("缓存")}</span>
            </span>
            <span className="guide-chip">
              <span className="guide-chip-key">$</span>
              <span>{L("估价")}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
