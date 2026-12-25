import { GEMINI_WINDOW_PREF, geminiModelSelection } from "../lib/geminiApp";
import { L } from "../lib/i18n";
import { usePref } from "../lib/prefs";
import { quotaPercent } from "../lib/quotaPercent";
import { useRefreshUsage } from "../lib/store";
import { CardHead, HStack, MiniBar, Spacer, ThinDivider, VStack } from "../ui/kit";
import { fs, gradient, T, Theme } from "../ui/theme";
import { HelpLabel } from "../ui/Tooltip";
import type { CardContext, CardSpec } from "./spec";

function clock(stamp: number) {
  return new Date(stamp).toLocaleString(undefined, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function GeminiAppCard({ ctx }: { ctx: CardContext }) {
  const refresh = useRefreshUsage();
  const [enabled, setEnabled] = usePref(GEMINI_WINDOW_PREF, false);
  const app = ctx.usage.gemini_app;
  const messages = app?.ranges?.[ctx.range];
  const selection = geminiModelSelection(app, enabled);
  const now = Date.now();
  const quota = enabled && (app?.quota ?? app?.lastQuota);
  const reading = quota && now >= quota.at && now - quota.at <= 900_000 ? quota : undefined;
  const windows = reading?.windows.filter(w => w.reset == null || w.reset * 1000 > now) ?? [];
  const status = app?.limit_status;
  const hint = app?.status === "permission"
    ? L("若要读取窗口，请在 macOS「隐私与安全性 → 辅助功能」中允许 TokPulse。")
    : L("在 Gemini 打开「设置 → 用量限额」，保持页面打开并刷新 TokPulse。");
  return (
    <VStack gap={9} style={{ fontSize: fs(10), color: T.secondary }}>
      <CardHead title="Gemini App" tint={Theme.geminiApp} />
      {messages && <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {[[L("会话"), messages.sessions], [L("发送"), messages.sent], [L("回复"), messages.replies]].map(([label, count]) =>
          <VStack key={label} gap={2}><span>{label}</span>
            <b style={{ font: "600 var(--type-heading) var(--mono)", color: T.primary }}>{count}</b>
          </VStack>)}
      </div>}
      {messages?.last ? <span>{L("最近消息 %@", clock(messages.last * 1000))}</span> : null}
      {app?.partial && <span>{L("部分消息缓存暂时无法读取")}</span>}
      <span>{L("仅统计本机缓存的消息，不计入 Token 和费用。")}</span>
      <ThinDivider />
      {selection && <HStack>
        <HelpLabel label={selection.source === "window" ? L("当前选择 %@", selection.model) : L("本机偏好 · %@", selection.model)}
          help={L("优先显示窗口中选中的模型，否则显示 Gemini 在本机保存的选择。每条回复实际使用的模型可能不同。")} />
        {selection.source === "preferences" && selection.automatic != null && <>
          <Spacer />
          <span>{selection.automatic ? L("自动选模已开启") : L("自动选模已关闭")}</span>
        </>}
      </HStack>}
      <HStack>
        <HelpLabel label={L("读取 Gemini 窗口")} help={L("可选。通过 macOS 辅助功能只读检查模型选择器与用量限额页。当前选择可能与实际回复模型不同。")} />
        <Spacer />
        <button type="button" className="plain" aria-pressed={enabled} style={{ color: "var(--accent)" }}
          onClick={() => { setEnabled(!enabled); refresh(); }}>{enabled ? L("停止读取") : L("启用读取")}</button>
      </HStack>
      {reading && windows.length > 0 ? <>
        <b>{L("官方用量限额 · %@", clock(reading.at))}</b>
        {windows.map(w => <VStack key={w.id} gap={4}>
          <HStack>
            <span>{w.id === "week" ? L("每周限额") : L("当前周期")}</span>
            <b style={{ color: T.primary }}>{L("剩余 %@", quotaPercent(100 - w.used))}</b>
            <Spacer />
            {w.reset != null && <span>{L("%@ 重置", clock(w.reset * 1000))}</span>}
          </HStack>
          <MiniBar value={100 - w.used} tint={gradient(Theme.geminiApp)} />
        </VStack>)}
        {reading.credits != null && <span>{L("剩余 AI 点数 %@", reading.credits)}</span>}
        {app?.lastQuota && <span>{L("上次读数，仅供参考。重新打开用量限额页可更新。")}</span>}
      </> : <>
        {status && now - status.at * 1000 <= 900_000 && now >= status.at * 1000 &&
          <span>{L("客户端记录 · %@ 有 %@ 个模式达到上限", clock(status.at * 1000), status.limited_modes)}</span>}
        <span>{enabled ? hint : L("在 Gemini「设置 → 用量限额」查看官方余量。")}</span>
      </>}
    </VStack>
  );
}

export const geminiAppCard: CardSpec = {
  id: "gemini_app",
  name: "Gemini App",
  visibleKey: "showGeminiApp",
  visibleDefault: true,
  tint: Theme.geminiApp,
  active: ({ usage }) => !!usage.gemini_app?.ranges,
  copyable: () => false,
  render: ctx => <GeminiAppCard ctx={ctx} />,
};
