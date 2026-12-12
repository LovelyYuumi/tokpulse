import { useEffect, useState } from "react";
import { inTauri } from "../../lib/collector";
import {
  DEFAULT_HUD_CONFIG,
  fetchHudState,
  HUD_ALERT_THRESHOLD_KEY,
  HUD_AUTO_CYCLE_KEY,
  HUD_CYCLE_SECONDS_KEY,
  HUD_OPACITY_KEY,
  HUD_SKIP_FULL_KEY,
  hudAlertThreshold,
  hudAutoCycle,
  hudCompactMetric,
  hudCycleSeconds,
  hudOpacity,
  hudSkipFullWindows,
  hudStyle,
  saveGlobalShortcuts,
  setHudCompactMetric,
  setHudStyle,
  setHudVisible,
  undockHud,
  updateHudNativePrefs,
  type HudCompactMetric,
  type HudConfig,
  type HudStyle,
} from "../../lib/hudPrefs";
import { L } from "../../lib/i18n";
import { setPref, usePrefsVersion } from "../../lib/prefs";
import { fs, rgba, T, Theme } from "../../ui/theme";
import { ActionButton, Note, Segmented, SettingsSection, StackedValue, ToggleRow } from "./controls";

export function HudSettingsSection() {
  usePrefsVersion();
  const [cfg, setCfg] = useState<HudConfig>(DEFAULT_HUD_CONFIG);
  const [panelKey, setPanelKey] = useState(DEFAULT_HUD_CONFIG.global_shortcut);
  const [hudKey, setHudKey] = useState(DEFAULT_HUD_CONFIG.hud_shortcut);
  const [shortcutMsg, setShortcutMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetchHudState().then((next) => {
      setCfg(next);
      setPanelKey(next.global_shortcut);
      setHudKey(next.hud_shortcut);
    });
    if (!inTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const off = await listen<HudConfig>("tokpulse://hud-state", (e) => {
        if (!disposed) setCfg(e.payload);
      });
      if (disposed) off();
      else unlisten = off;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const opacity = hudOpacity();
  const styleMode = hudStyle();
  const threshold = hudAlertThreshold();
  const autoCycle = hudAutoCycle();
  const cycleSec = hudCycleSeconds();
  const compactMetric = hudCompactMetric();

  const toggleVisible = async (next: boolean) => {
    const updated = await setHudVisible(next);
    setCfg(updated);
  };

  const toggleLocked = async (next: boolean) => {
    const updated = await updateHudNativePrefs({ locked: next });
    if (updated) setCfg(updated);
  };

  const toggleAutoDock = async (next: boolean) => {
    const updated = await updateHudNativePrefs({ auto_dock: next });
    if (updated) setCfg(updated);
  };

  const toggleAutoHide = async (next: boolean) => {
    const updated = await updateHudNativePrefs({ auto_hide_docked: next });
    if (updated) setCfg(updated);
  };

  const applyShortcuts = async () => {
    setBusy(true);
    setShortcutMsg("");
    try {
      const updated = await saveGlobalShortcuts(panelKey, hudKey);
      setCfg(updated);
      setShortcutMsg(L("快捷键已更新"));
    } catch (err) {
      setShortcutMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsSection icon="panel.top" title={L("悬浮迷你胶囊 (HUD)")}>
      <ToggleRow title={L("显示桌面悬浮胶囊")} on={cfg.visible} disabled={!inTauri} onChange={(v) => void toggleVisible(v)} />
      <StackedValue title={L("胶囊显示形态")}>
        <Segmented<HudStyle>
          label={L("胶囊显示形态")}
          value={styleMode}
          onChange={(v) => setHudStyle(v)}
          options={[
            { value: "minimal", label: L("极简单行") },
            { value: "detailed", label: L("双行仪表") },
          ]}
        />
      </StackedValue>
      <ToggleRow title={L("固定在当前桌面位置（锁定且不贴边）")} on={cfg.locked} disabled={!inTauri} onChange={(v) => void toggleLocked(v)} />
      <ToggleRow
        title={L("靠近屏幕边缘自动吸附")}
        help={L("把胶囊拖到屏幕左侧、右侧或顶部附近，松手后它会贴边。已锁定位置时，先解除锁定。")}
        on={cfg.auto_dock}
        disabled={!inTauri || cfg.locked}
        onChange={(v) => void toggleAutoDock(v)}
      />
      <ToggleRow
        title={L("贴边后鼠标离开自动半隐")}
        help={L("胶囊贴边后，移开鼠标只留下一个小把手。把鼠标移回把手就能展开。")}
        on={cfg.auto_hide_docked}
        disabled={!inTauri || cfg.locked}
        onChange={(v) => void toggleAutoHide(v)}
      />
      {!cfg.locked && cfg.dock_edge !== "none" && inTauri && (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <ActionButton icon="pin.slash" title={L("解除当前贴边")} onClick={() => void undockHud().then((c) => c && setCfg(c))} />
        </div>
      )}

      <StackedValue title={L("胶囊右侧芯片指标")}
        help={L("选择胶囊右侧显示的今日用量或估算费用。这里的日期范围独立于主窗口。")}>
        <Segmented<HudCompactMetric>
          label={L("胶囊右侧芯片指标")}
          value={compactMetric}
          onChange={(v) => setHudCompactMetric(v)}
          options={[
            { value: "both", label: L("Token + 费用") },
            { value: "tokens", label: L("今日 Token") },
            { value: "cost", label: L("今日费用") },
          ]}
        />
      </StackedValue>

      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 10px" }}>
        <span style={{ fontSize: fs(10), color: T.tertiary, minWidth: 78, flex: "0 0 auto" }}>{L("不透明度 %@%%", Math.round(opacity * 100))}</span>
        <input
          type="range"
          min={55}
          max={100}
          value={Math.round(opacity * 100)}
          onChange={(e) => setPref(HUD_OPACITY_KEY, Number(e.target.value) / 100)}
          style={{ flex: 1, minWidth: 80 }}
        />
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 10px" }}>
        <span style={{ fontSize: fs(10), color: T.tertiary, minWidth: 78, flex: "0 0 auto" }}>{L("低额度预警 %@%%", threshold)}</span>
        <input
          type="range"
          min={5}
          max={45}
          step={5}
          value={threshold}
          onChange={(e) => setPref(HUD_ALERT_THRESHOLD_KEY, Number(e.target.value))}
          style={{ flex: 1, minWidth: 80 }}
        />
      </div>

      <ToggleRow title={L("自动轮播活跃工具 (%@s)", cycleSec)} on={autoCycle} onChange={(v) => setPref(HUD_AUTO_CYCLE_KEY, v)} />
      <ToggleRow title={L("轮播跳过 100% 满额窗口")}
        help={L("轮播时略过剩余额度达到 99.5% 的窗口。如果所有窗口都满额，仍会显示全部。")}
        on={hudSkipFullWindows()} onChange={(v) => setPref(HUD_SKIP_FULL_KEY, v)} />
      {autoCycle && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "2px 10px" }}>
          <span style={{ fontSize: fs(9.5), color: T.tertiary, minWidth: 78, flex: "0 0 auto" }}>{L("轮播间隔 %@s", cycleSec)}</span>
          <input
            type="range"
            min={5}
            max={30}
            value={cycleSec}
            onChange={(e) => setPref(HUD_CYCLE_SECONDS_KEY, Number(e.target.value))}
            style={{ flex: 1, minWidth: 80 }}
          />
        </div>
      )}

      <StackedValue title={L("全局快捷键（如 CommandOrControl+P）")}
        help={L("即使正在使用其他应用，也能开关弹窗或胶囊。CommandOrControl 在 Mac 上是 ⌘，在 Windows 上是 Ctrl。修改后点「应用快捷键」。")}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 64, fontSize: fs(9.5), color: T.tertiary }}>{L("状态栏弹层")}</span>
            <input className="st-input" value={panelKey} onChange={(e) => setPanelKey(e.target.value)} style={{ fontSize: fs(9.5) }} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 64, fontSize: fs(9.5), color: T.tertiary }}>{L("悬浮胶囊")}</span>
            <input className="st-input" value={hudKey} onChange={(e) => setHudKey(e.target.value)} style={{ fontSize: fs(9.5) }} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <ActionButton icon="keyboard" title={L("应用快捷键")} disabled={busy || !inTauri} onClick={() => void applyShortcuts()} />
            {shortcutMsg && (
              <span style={{ fontSize: fs(9), color: shortcutMsg === L("快捷键已更新") ? rgba(Theme.green) : rgba(Theme.orange) }}>
                {shortcutMsg}
              </span>
            )}
          </div>
        </div>
      </StackedValue>
      <Note>{L("悬浮胶囊独立于系统顶栏之外，默认可自由放置在桌面任意位置或点击图钉锁定；拖近左/右/上边缘 36px 内自动贴边并支持离开半隐。")}</Note>
    </SettingsSection>
  );
}
