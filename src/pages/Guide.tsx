import { useEffect, useState, type ReactNode } from "react";
import { inTauri } from "../lib/collector";
import { DEFAULT_HUD_CONFIG, fetchHudState, type HudConfig } from "../lib/hudPrefs";
import { L } from "../lib/i18n";
import { Icon } from "../ui/Icon";
import { fs, rgba, T, Theme, type RGB } from "../ui/theme";

const MONO = "var(--mono)";
const DISPLAY = "var(--display)";

function formatAccelerator(acc: string): string {
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform);
  return acc
    .replace(/CommandOrControl/gi, isMac ? "Cmd" : "Ctrl")
    .replace(/\+/g, " + ");
}

function GuideSection({
  icon,
  tint,
  title,
  subtitle,
  children,
}: {
  icon: string;
  tint: RGB;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section
      className="card glass-card"
      style={{
        borderRadius: 12,
        border: "1px solid var(--border-subtle)",
        background: "var(--bg-panel)",
        padding: "14px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
        <span
          style={{
            width: 28,
            height: 28,
            borderRadius: 8,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            background: rgba(tint, 0.14),
            border: `1px solid ${rgba(tint, 0.28)}`,
            color: rgba(tint),
            flex: "none",
          }}
        >
          <Icon name={icon} size={fs(13)} strokeWidth={2.2} />
        </span>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <h3 style={{ fontFamily: DISPLAY, fontSize: fs(13), fontWeight: 700, color: T.primary, margin: 0 }}>{title}</h3>
          {subtitle && <span style={{ fontSize: fs(10.5), color: T.tertiary }}>{subtitle}</span>}
        </div>
      </div>
      {children}
    </section>
  );
}

function GuideRow({
  icon,
  label,
  desc,
  badge,
  tint = Theme.grok,
}: {
  icon?: string;
  label: string;
  desc: string;
  badge?: string;
  tint?: RGB;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        padding: "8px 10px",
        borderRadius: 8,
        background: "var(--bg-panel-inset)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      {icon && (
        <span
          style={{
            width: 22,
            height: 22,
            borderRadius: 6,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            background: rgba(tint, 0.12),
            color: rgba(tint),
            flex: "none",
            marginTop: 1,
          }}
        >
          <Icon name={icon} size={fs(11)} strokeWidth={2.2} />
        </span>
      )}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: fs(11.5), fontWeight: 600, color: T.primary }}>{label}</span>
          {badge && (
            <kbd
              style={{
                fontFamily: MONO,
                fontSize: fs(9.5),
                padding: "1px 6px",
                borderRadius: 5,
                background: "var(--bg-panel)",
                border: "1px solid var(--border-default)",
                color: T.secondary,
              }}
            >
              {badge}
            </kbd>
          )}
        </div>
        <span style={{ fontSize: fs(10.5), color: T.secondary, lineHeight: 1.5 }}>{desc}</span>
      </div>
    </div>
  );
}

export default function GuidePage() {
  const [hudCfg, setHudCfg] = useState<HudConfig>(DEFAULT_HUD_CONFIG);

  useEffect(() => {
    if (!inTauri) return;
    void fetchHudState().then((cfg) => {
      if (cfg) setHudCfg(cfg);
    });
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <header style={{ display: "flex", flexDirection: "column", gap: 4, padding: "2px 2px 4px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Icon name="book.open" size={fs(15)} color={rgba(Theme.green)} strokeWidth={2.2} />
          <h2 style={{ fontFamily: DISPLAY, fontSize: fs(15), fontWeight: 700, color: T.primary, margin: 0 }}>
            {L("使用指南与说明")}
          </h2>
        </div>
        <p style={{ fontSize: fs(11), color: T.tertiary, margin: 0 }}>
          {L("快速掌握 TokPulse 脉刻：悬浮胶囊操作、全局快捷键、界面按钮含义与指标计算口径")}
        </p>
      </header>

      <GuideSection
        icon="panel.top"
        tint={Theme.green}
        title={L("悬浮迷你胶囊 (HUD)")}
        subtitle={L("双行精密遥测仪表盘，始终置顶显示关键额度、生成速率与今日消耗")}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 8 }}>
          <GuideRow
            icon="dot.radiowaves.left.and.right"
            tint={Theme.green}
            label={L("顶部主信息行")}
            desc={L("依次展示健康状态呼吸灯（绿正常 / 橙预警 / 红紧急）、工具与额度窗口名称、剩余百分比与距离重置的倒计时。")}
          />
          <GuideRow
            icon="gauge.medium"
            tint={Theme.cyan}
            label={L("底部遥测脉搏行")}
            desc={L("集成当前输出速率 tok/s、四分位刻度进度条、今日总用量与估算费用、迷你速率折线，以及 ‹ 页码 › 窗口切换按钮。")}
          />
          <GuideRow
            icon="chevron.right"
            tint={Theme.gemini}
            label={L("逐窗口轮播与切换")}
            desc={L("点击 ‹ / › 可在每一个活跃工具与子额度窗口之间切换（如 Codex 5h / 周、Gemini 周 / 5h、Claude/GPT 周 / 5h）；可在设置中开启「轮播跳过 100% 满额窗口」。")}
          />
          <GuideRow
            icon="pin"
            tint={Theme.orange}
            label={L("自由拖放、桌面固定与贴边吸附")}
            desc={L("胶囊默认可自由放置在桌面任意位置并记住坐标；点击图钉按钮可在桌面锁定防误触且不贴边；拖近左、右、上边缘 14px 时可自动吸附半隐，也可在设置中关闭自动吸附。")}
          />
        </div>
      </GuideSection>

      <GuideSection
        icon="keyboard"
        tint={Theme.cyan}
        title={L("全局快捷键")}
        subtitle={L("随时从任意应用呼出主面板或切换桌面胶囊，可在「系统设置 → 悬浮迷你胶囊」自定义")}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 8 }}>
          <GuideRow
            icon="waveform.path.ecg"
            tint={Theme.green}
            label={L("显示 / 隐藏主面板")}
            badge={formatAccelerator(hudCfg.global_shortcut)}
            desc={L("将 TokPulse 主窗口聚焦拉到屏幕前方，或隐藏回系统托盘后台继续监听。")}
          />
          <GuideRow
            icon="panel.top"
            tint={Theme.cyan}
            label={L("显示 / 隐藏悬浮胶囊")}
            badge={formatAccelerator(hudCfg.hud_shortcut)}
            desc={L("一键切换桌面悬浮胶囊的可见状态，不影响主面板与文件监听守护进程。")}
          />
        </div>
      </GuideSection>

      <GuideSection
        icon="sliders"
        tint={Theme.gemini}
        title={L("界面按钮与视图图鉴")}
        subtitle={L("左侧导航栏切换视图，左下角工具区提供常用快捷控制")}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 8 }}>
          <GuideRow
            icon="eye.off"
            tint={Theme.gemini}
            label={L("隐私脱敏")}
            desc={L("对邮箱、账号名、项目路径与部分标识进行打码脱敏，适合截屏、录屏或远程共享屏幕。")}
          />
          <GuideRow
            icon="cup.and.saucer.fill"
            tint={Theme.orange}
            label={L("防休眠")}
            desc={L("阻止操作系统在长任务执行或监控期间进入自动休眠，再次点击即可恢复默认电源策略。")}
          />
          <GuideRow
            icon="photo.on.rectangle"
            tint={Theme.green}
            label={L("分享图")}
            desc={L("生成包含各 AI 工具当前用量与费用摘要的卡片截图并复制到剪贴板，方便快速汇报或分享。")}
          />
          <GuideRow
            icon="arrow.clockwise"
            tint={Theme.cyan}
            label={L("立即刷新")}
            desc={L("手动触发一轮完整采集（扫描本地 CLI/IDE 会话日志并查询已配置的远端额度接口）。")}
          />
          <GuideRow
            icon="square.grid.2x2"
            tint={Theme.grok}
            label={L("卡片 / 信号表双视图")}
            desc={L("卡片视图适合直观查看工具详细分布与子额度；信号表视图支持横向对比全部工具的 Token、费用、速率与重置时间。")}
          />
          <GuideRow
            icon="folder.fill"
            tint={Theme.orange}
            label={L("项目足迹 / 额度曲线 / 数据面板")}
            desc={L("分别提供按代码仓库维度的消耗排行、7 天额度变化历史，以及跨模型、跨供应商与 90 天热力图分析。")}
          />
        </div>
      </GuideSection>

      <GuideSection
        icon="info.circle"
        tint={Theme.orange}
        title={L("指标口径说明")}
        subtitle={L("所有指标均标注悬浮解释，鼠标悬停在卡片数据格上也可随时查看当前样本数")}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 8 }}>
          <GuideRow
            icon="gauge.medium"
            label={L("平均输出速度 (tok/s)")}
            desc={L("输出 token 总数除以有效生成耗时。若部分 CLI 日志未记录首字时刻，将标注为「含等待」并按整个请求耗时估算。")}
          />
          <GuideRow
            icon="timer"
            label={L("TTFT 中位数")}
            desc={L("Time To First Token，即发出请求到收到第一个回复 token 的延迟中位数，用来评估模型响应敏捷度。")}
          />
          <GuideRow
            icon="bolt.fill"
            label="Cache Hit"
            desc={L("命中提示词缓存（Prompt Cache）的输入 token 占比。命中率越高，长上下文推理延迟越低、折算成本越省。")}
          />
          <GuideRow
            icon="dollarsign.circle"
            label={L("估算成本 ($)")}
            desc={L("按内置模型公开 API 单价目录折算（订阅制如 Codex Pro / Claude Max 同样折算等效 API 价值，并非实际扣费账单）。")}
          />
        </div>
      </GuideSection>

      <GuideSection
        icon="shield.check"
        tint={Theme.green}
        title={L("隐私与零遥测保证")}
        subtitle={L("本地优先架构，您的提示词、代码路径与使用记录不会上传到任何第三方服务器")}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 8 }}>
          <GuideRow
            icon="lock"
            tint={Theme.green}
            label={L("纯本地采集与系统密钥链")}
            desc={L("所有本地日志均由常驻 Python 守护进程在本机只读扫描；API Key 仅保存在系统安全凭据库（Windows 凭据管理器 / macOS Keychain）。")}
          />
          <GuideRow
            icon="shield.check"
            tint={Theme.green}
            label={L("零遥测 · 可审计")}
            desc={L("TokPulse 彻底移除所有远程心跳与分析上报，仅在手动检查更新或您主动配置远端额度接口时发起必要的只读请求。")}
          />
        </div>
      </GuideSection>
    </div>
  );
}
