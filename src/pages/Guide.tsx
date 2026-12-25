import { useEffect, useState } from "react";
import { inTauri } from "../lib/collector";
import { DEFAULT_HUD_CONFIG, fetchHudState, type HudConfig } from "../lib/hudPrefs";
import { L } from "../lib/i18n";
import { fetchPlatformInfo } from "../lib/native";
import { formatShortcutLabel, guessIsMac } from "../lib/shortcutFormat";
import { Icon } from "../ui/Icon";
import type { PanelMode } from "../App";
import type { SettingsTab } from "./Settings";
import "./guide.css";

export default function GuidePage({ navigate, openSettings, onOpenOnboarding }: {
  navigate: (mode: PanelMode) => void;
  openSettings: (tab: SettingsTab) => void;
  onOpenOnboarding?: () => void;
}) {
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

  const tasks = [
    { icon: "square.grid.2x2", label: L("找不到我的工具"), action: L("管理工具"), go: () => openSettings("tools") },
    { icon: "chart.xyaxis.line", label: L("额度还够用多久？"), action: L("查看额度"), go: () => navigate("quotaHistory") },
    { icon: "dollarsign.circle", label: L("哪天花费最多？"), action: L("成本趋势"), go: () => navigate("costs") },
    { icon: "chart.bar", label: L("哪些模型用得最多？"), action: L("用量分析"), go: () => navigate("dashboard") },
    { icon: "calendar", label: L("回顾一整年的用量"), action: L("年度报告"), go: () => navigate("annual") },
    { icon: "panel.top", label: L("在桌面上查看额度"), action: L("胶囊与托盘"), go: () => openSettings("hud") },
    { icon: "palette", label: L("更换主题或关闭动画"), action: L("特效主题"), go: () => openSettings("themes") },
    { icon: "gearshape", label: L("数据一直没有更新"), action: L("更新与诊断"), go: () => openSettings("system") },
    ...(onOpenOnboarding
      ? [{ icon: "sparkles", label: L("重新查看主题与入门引导"), action: L("新手引导"), go: onOpenOnboarding }]
      : []),
  ];
  const shortcuts = [
    [panelShortcut, L("开关弹层")], [hudShortcut, L("悬浮胶囊")],
    ["/", L("搜索工具")], ["R", L("刷新")], ["Esc", L("收起")],
  ];
  return (
    <div className="guide-page">
      <h1 className="section-title">{L("使用指南")}</h1>
      <p>{L("点击工具行查看模型与速度。要复制用量图、隐藏账号或防止电脑休眠，请打开快捷操作。")}</p>
      <p>{L("把鼠标移到问号上，或用 Tab 键选中问号即可查看说明。按 Esc 先收起说明。")}</p>
      <div className="guide-links">
        {tasks.map(({ icon, label, action, go }) => (
          <button key={icon} type="button" onClick={go}>
            <Icon name={icon} size={15} /><span>{label}</span><b>{action}</b><Icon name="chevron.right" size={12} />
          </button>
        ))}
      </div>
      <h2>{L("指标说明")}</h2>
      <dl>
        <dt>{L("Token 用量")}</dt><dd>{L("Token 是模型处理文字的计量单位。用量环按本地日志汇总，账号数据单列，避免重复计算。仅有账号数据时，环中显示账号用量。")}</dd>
        <dt>{L("估算成本")}</dt><dd>{L("成本按公开 API 单价估算，非订阅实付")}</dd>
        <dt>{L("当前剩余额度")}</dt><dd>{L("额度按当前读数显示，不随用量日期变化。一个工具有多个额度周期时，列表显示剩余比例最低的一个。")}</dd>
        <dt>{L("每日额度消耗")}</dt><dd>{L("按同一周期内的剩余额度下降估算。周期切换的差值和无法归属的跨日变化不计入。")}</dd>
        <dt>{L("输出速度")}</dt><dd>{L("TPS 是每秒输出的 Token 数，TTFT 是收到第一个 Token 前的等待时间。")}</dd>
        <dt>{L("胶囊速度曲线")}</dt><dd>{L("数字是当前工具或模型池的今日均速。双行仪表在最近 15 分钟内有至少 3 个有效区间且速度变化明显时显示曲线。悬停查看最低、平均和最高速度。")}</dd>
        <dt>{L("缓存命中率")}</dt><dd>{L("输入中复用了缓存的比例。不同工具记录缓存的方式可能不同。")}</dd>
      </dl>
      <h2>{L("快捷操作")}</h2>
      <p>{L("弹窗内按 1 看速览，按 2 看工具明细，按 3 看额度趋势。用右上角的图钉设置默认页。")}</p>
      <p>{L("点击速览中的额度名称，选择智能关注、最近使用，或同时固定多个额度。再点一次取消固定。点击读数可临时查看走势。")}</p>
      <p>{L("电脑清醒时，TokPulse 每分钟检查是否需要刷新。菜单栏百分比后的 * 表示上次读数，悬停可看采集时间。它和速览一样只保留同一周期内一小时以内的读数。按 R 可手动刷新。")}</p>
      <p>{L("Codex 额度不可用时，先查看速览中固定的额度卡片。首次网络超时后，等 15 秒再按 R 刷新。如果提示登录验证失败，请在 Codex 中重新登录 ChatGPT。")}</p>
      <p>{L("Gemini App 单独统计 Mac 消息缓存。在工具明细启用窗口读取后，打开 Gemini 的「设置 → 用量限额」并刷新，可查看官方额度。Antigravity 和 Gemini CLI 的 Token 单独汇总。")}</p>
      <p>{L("如果 Antigravity 额度暂时不可用，请确认已启动并登录 Antigravity，然后在弹窗中按 R。服务重启后无需重新固定额度。标有时间的上次余量不参与耗尽预测。")}</p>
      <p>{L("Antigravity 多账号离线快照、OpenCode Go 自动额度均为按需开启。在「设置 → 常规与外观」中启用后生效，可随时清理本地记录。")}</p>
      <p>{L("Codex 展开模型明细后可查看 Service Tier 费率档位卡；年度报告支持按自然年展示工具排行与同比变化，并可将海报保存为 PNG。")}</p>
      <p>{L("如果主窗口有动画而弹窗没有，在「设置 → 特效主题」关闭「弹窗轻量模式」。系统减少动态效果或静态档仍然优先。")}</p>
      <div className="guide-shortcuts">
        {shortcuts.map(([key, label]) => key && <span key={label}><kbd>{key}</kbd>{label}</span>)}
      </div>
    </div>
  );
}
