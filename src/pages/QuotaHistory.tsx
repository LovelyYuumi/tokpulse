import { Picker } from "../ui/Picker";
// 额度曲线页（Mac 版 QuotaHistoryView，按已提交的版本移植）：
// 周额度周期 → 额度轨迹（剩余额度阶梯线 / 长跨度每日 token 柱状图）→ 每天用了多少额度 → 最近额度变化 → 模型活动标记。
import { useEffect, useMemo, useState } from "react";
import { isChinese, L } from "../lib/i18n";
import { usePref, usePrefsVersion } from "../lib/prefs";
import { maskAccountLabel, privacyMaskEnabled } from "../lib/privacyMask";
import { accountHistory, historyAccountID, historyAccountIDs, quotaHistoryPointsSince, useQuotaHistory, type QuotaHistoryPoint } from "../lib/quotaHistory";
import type { ProviderQuotaStat } from "../cards/providerQuota";
import { useUsageStore } from "../lib/store";
import { Card, HStack, VStack } from "../ui/kit";
import { fs, T } from "../ui/theme";
import { dayKey, MiniSegmented } from "./quotaHistory/chartKit";
import { CycleSection } from "./quotaHistory/CycleSection";
import { ForecastSection } from "./quotaHistory/ForecastSection";
import {
  ActivitySection,
  ChangesSection,
  DailyConsumptionSection,
  DailyTokensSection,
  QuotaEmptyState,
  QuotaSummary,
  seriesColor,
  toolTint,
} from "./quotaHistory/curveSections";
import { loadQuotaDetail, useQuotaDetail } from "./quotaHistory/detail";
import { ANTIGRAVITY_WINDOWS, dailyConsumption, pickQuotaTool, projectQuotaHistory, QUOTA_HISTORY_TOOLS, toolHasQuotaReadings, type QuotaHistoryTool } from "./quotaHistory/projection";
import { QUOTA_HISTORY_TOOL_KEY, quotaToolEnabled } from "./quotaHistory/toolSelection";
import { QuotaHistoryChart } from "./quotaHistory/QuotaChart";

/** 跨度（小时）。 */
type QuotaHistorySpan = 1 | 6 | 24 | 168 | 720 | 8760;

const SPANS: QuotaHistorySpan[] = [1, 6, 24, 168, 720, 8760];

function spanLabel(span: QuotaHistorySpan): string {
  switch (span) {
    case 1:
      return "1h";
    case 6:
      return "6h";
    case 24:
      return "24h";
    case 168:
      return L("1周");
    case 720:
      return L("1月");
    default:
      return L("1年");
  }
}

function axisStride(span: QuotaHistorySpan): number {
  switch (span) {
    case 1:
      return 1;
    case 6:
      return 2;
    case 24:
      return 6;
    default:
      return 24;
  }
}

/** 额度% 快照只留 7 天，再长的跨度没有曲线可画，改用账本里的每日消耗。 */
const showsDailyTokens = (span: QuotaHistorySpan) => span === 720 || span === 8760;
const spanDays = (span: QuotaHistorySpan) => Math.max(Math.floor(span / 24), 1);

const selectStyle = {
  color: T.primary, background: "var(--bg-panel)", border: "1px solid var(--border-subtle)",
  borderRadius: 7, padding: "4px 8px", fontSize: fs(11), maxWidth: "100%",
};

function Controls({
  tool,
  tools,
  setTool,
  span,
  setSpan,
}: {
  tool: QuotaHistoryTool;
  tools: QuotaHistoryTool[];
  setTool: (tool: QuotaHistoryTool) => void;
  span: QuotaHistorySpan;
  setSpan: (span: QuotaHistorySpan) => void;
}) {
  const daily = showsDailyTokens(span);
  return (
    <HStack gap={10} style={{ flexWrap: "wrap" }}>
      <VStack gap={2} style={{ flex: "1 0 170px" }}>
        <span style={{ fontSize: fs(14), fontWeight: 700, color: T.primary, whiteSpace: "nowrap" }}>{L("额度轨迹")}</span>
        <span style={{ fontSize: fs(9.5), color: T.tertiary }}>{daily ? L("按天聚合 · 真实 token 消耗") : L("按分钟聚合 · 剩余额度")}</span>
      </VStack>
      <HStack gap={10} style={{ flexWrap: "wrap" }}>
        {!daily &&
          (tools.length > 1 ? (
            <Picker<QuotaHistoryTool> label={L("额度轨迹")} value={tool} onChange={setTool}
              options={tools.map(value => ({ value, label: value }))} />
          ) : (
            // 只剩一个工具（其余在「工具与额度」里关掉了）就不给下拉框，直接当标题用
            <span style={{ ...selectStyle, display: "inline-flex", alignItems: "center", border: "1px solid transparent", fontWeight: 600 }}>
              {tool}
            </span>
          ))}
        <MiniSegmented width={tool === "Antigravity" || tool === "Gemini App" ? 148 : isChinese() ? 216 : 342} value={span} onChange={setSpan}
          options={SPANS.filter(value => (tool !== "Antigravity" && tool !== "Gemini App") || !showsDailyTokens(value)).map((value) => ({ value, label: spanLabel(value) }))} />
      </HStack>
    </HStack>
  );
}

function QuotaCurveSection({ tool, span, points: allPoints }: { tool: QuotaHistoryTool; span: QuotaHistorySpan; points: QuotaHistoryPoint[] }) {
  const { usage } = useUsageStore();
  const quota = usage?.antigravity as ProviderQuotaStat | undefined;
  const accounts = useMemo(() => quota?.accounts ?? (quota?.account_id ? [quota] : []), [quota]);
  const ids = useMemo(() => (tool === "Antigravity" ? historyAccountIDs(allPoints) : []), [tool, allPoints]);
  const [selectedAccount, setSelectedAccount] = useState<string>("");
  const account = ids.includes(selectedAccount) ? selectedAccount : (ids[0] ?? "");
  const points = useMemo(
    () => (tool === "Antigravity" && ids.length > 1 ? accountHistory(allPoints, account) : allPoints),
    [tool, allPoints, ids.length, account],
  );
  const [antigravityWindow, setAntigravityWindow] = useState(ANTIGRAVITY_WINDOWS[0].title);
  const selectedWindow = tool === "Antigravity" ? antigravityWindow : undefined;
  const now = Date.now() / 1000;
  const start = now - span * 3600;
  // 点都在整分钟上，按「起点向上取整到分钟」缓存，过滤结果与按精确起点过滤一致
  const startMinute = Math.ceil(start / 60) * 60;
  const projection = useMemo(
    () => projectQuotaHistory(quotaHistoryPointsSince(points, startMinute), tool, selectedWindow),
    [points, tool, startMinute, selectedWindow],
  );
  // 每天用了多少额度取本机留着的全部快照（最多 7 天），不跟着跨度走，否则选 24h 时只剩今天和半个昨天
  const daily = useMemo(() => dailyConsumption(points, tool), [points, tool]);
  const colors = Object.fromEntries(projection.windowNames.map((window) => [window, seriesColor(tool, window)]));
  return (
    <>
      <Card tint={toolTint(tool)}>
        <VStack gap={12}>
          {tool === "Antigravity" && (
            <HStack gap={8} style={{ flexWrap: "wrap" }}>
              {ids.length > 1 && (
                <Picker
                  label={L("切换账号")}
                  className="quota-window-picker"
                  value={account}
                  onChange={setSelectedAccount}
                  options={ids.map((id) => {
                    const raw = accounts.find((item) => historyAccountID(item) === id)?.account ?? id.slice(0, 8);
                    return {
                      value: id,
                      label: id ? maskAccountLabel(raw, privacyMaskEnabled()) : L("未归属"),
                    };
                  })}
                />
              )}
              <Picker label="Antigravity" className="quota-window-picker" value={antigravityWindow} onChange={setAntigravityWindow}
                options={ANTIGRAVITY_WINDOWS.map(window => ({ value: window.title, label: L(window.title) }))} />
            </HStack>
          )}
          <QuotaSummary projection={projection} tool={tool} />
          {projection.lineData.length === 0 ? (
            <QuotaEmptyState tool={tool} />
          ) : projection.hoverSamples.length === 1 ? (
            <span role="status" style={{ fontSize: fs(11), color: T.secondary }}>
              {L("已记录首个额度读数。采集到下一分钟的读数后，这里会显示变化趋势。")}
            </span>
          ) : (
            <QuotaHistoryChart
              projection={projection}
              start={start}
              end={now}
              span={{ axisStride: axisStride(span), axisShowsDate: span >= 168 }}
              colors={colors}
            />
          )}
        </VStack>
      </Card>
      <DailyConsumptionSection daily={daily} tool={tool} selectedWindow={selectedWindow} />
      {(projection.dropEvents.length > 0 || (tool !== "Antigravity" && projection.activityEvents.length > 0)) && (
        <details className="quota-more">
          <summary>{L("查看额度变化记录")}</summary>
          <VStack>
            {projection.dropEvents.length > 0 && <ChangesSection projection={projection} tool={tool} />}
            {tool !== "Antigravity" && projection.activityEvents.length > 0 && <ActivitySection projection={projection} />}
          </VStack>
        </details>
      )}
    </>
  );
}

export default function QuotaHistoryPage() {
  const prefsVersion = usePrefsVersion();
  // 每次刷新后重渲染一次，让横轴的「现在」跟着走
  const quota = useUsageStore().usage?.antigravity as ProviderQuotaStat | undefined;
  const detail = useQuotaDetail();
  const mixed = Boolean(quota?.mixed_since || (quota?.accounts?.length ?? 0) > 1);
  const visibleDetail = useMemo(
    () =>
      !mixed || !detail.payload
        ? detail
        : {
            ...detail,
            payload: {
              ...detail.payload,
              cycles: detail.payload.cycles.filter((cycle) => cycle.tool !== "antigravity" || !cycle.current),
            },
          },
    [mixed, detail],
  );
  const points = useQuotaHistory();
  const [pickedTool, setPickedTool] = usePref<QuotaHistoryTool | null>(QUOTA_HISTORY_TOOL_KEY, null);
  const [span, setSpan] = useState<QuotaHistorySpan>(24);

  // 「工具与额度」里关掉的工具不出现在额度曲线里；全关了就退回完整列表，免得整页变空。
  // getPref 不是响应式的，靠 prefsVersion 触发重算。
  const tools = useMemo(
    () => {
      const available = QUOTA_HISTORY_TOOLS.filter(t => t !== "Gemini App" || toolHasQuotaReadings(points, t));
      const enabled = available.filter(quotaToolEnabled);
      return enabled.length > 0 ? enabled : available.filter(t => t !== "Gemini App");
    },
    [prefsVersion, points],
  );
  const tool = useMemo(
    () => pickQuotaTool(tools, pickedTool, (candidate: QuotaHistoryTool) => toolHasQuotaReadings(points, candidate)) ?? QUOTA_HISTORY_TOOLS[0],
    [tools, pickedTool, points],
  );

  useEffect(() => {
    loadQuotaDetail();
  }, []);

  // 账本只存有用量的日子，按行数取后 N 条会跨出区间，必须按日期截断
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - (spanDays(span) - 1));
  const cutoffKey = dayKey(cutoff);
  const recentDaily = (detail.payload?.daily ?? []).filter((point) => point.d >= cutoffKey);

  return (
    <VStack gap={13}>
      {mixed && (
        <span style={{ color: T.secondary, fontSize: fs(10) }}>
          {L("Antigravity 周额度按账号记录。本周期的本机 Token 无法区分账号，暂不预测。")}
        </span>
      )}
      <ForecastSection />
      <Controls tool={tool} tools={tools} setTool={setPickedTool} span={span} setSpan={setSpan} />
      {showsDailyTokens(span) ? <DailyTokensSection points={recentDaily} /> : <QuotaCurveSection tool={tool} span={span} points={points} />}
      <CycleSection detail={visibleDetail} />
      <details className="quota-more">
        <summary>{L("额度数据如何计算？")}</summary>
        {showsDailyTokens(span)
          ? L("长跨度画的是每日真实 token 消耗，已合并所有设备的账本（CLI 清理旧日志也不缩水）；额度百分比快照只保留 7 天，画不了这么长。")
          : tool === "Gemini App"
          ? L("仅记录 Gemini 用量限额页可读时的剩余比例。采样间隙可能漏记消耗，不包含消息正文或 Token。")
          : tool === "Antigravity"
          ? L("Antigravity 额度来自本机定时快照；不同额度窗口分别记录，缺失或过期读数会跳过。历史从开始采集后逐步积累。")
          : L(
              "每日消耗按同一周期内的下降分段累计。周期切换不算消耗或回升，长时间缺采造成的跨日差值单列。模型活动只表示同一分钟内的本地用量变化。",
            )}
      </details>
    </VStack>
  );
}
