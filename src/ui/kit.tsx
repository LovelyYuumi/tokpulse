import { createContext, useContext, useState, type CSSProperties, type ReactNode } from "react";
import * as Fmt from "../lib/fmt";
import { L } from "../lib/i18n";
import type { PerfStat } from "../lib/types";
import { Icon } from "./Icon";
import { TipWrap } from "./Tooltip";
import { CARD_RADIUS, fill, fs, gradient, rgba, T, Theme, type RGB } from "./theme";

const MONO = "var(--mono)";
const DISPLAY = "var(--display)";

export function Card({ tint, children }: { tint: RGB; children: ReactNode }) {
  return (
    <div
      className="card glass-card"
      style={{
        borderRadius: CARD_RADIUS,
        border: "1px solid var(--border-subtle)",
        background: "var(--bg-panel)",
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          width: 3,
          background: rgba(tint, 0.92),
        }}
      />
      {children}
    </div>
  );
}

export function VStack({ gap = 11, children, style }: { gap?: number; children: ReactNode; style?: CSSProperties }) {
  return <div style={{ display: "flex", flexDirection: "column", gap, minWidth: 0, ...style }}>{children}</div>;
}

export function HStack({
  gap = 6,
  align = "center",
  children,
  style,
}: {
  gap?: number;
  align?: CSSProperties["alignItems"];
  children: ReactNode;
  style?: CSSProperties;
}) {
  return <div style={{ display: "flex", alignItems: align, gap, minWidth: 0, ...style }}>{children}</div>;
}

export const Spacer = () => <div style={{ flex: 1, minWidth: 0 }} />;

export function Tip({ text, children }: { text?: string | null; children: ReactNode }) {
  return <span title={text || undefined} style={{ display: "contents" }}>{children}</span>;
}

export const CardHeadTrailing = createContext<ReactNode>(null);

/** 弹层抽屉的紧凑模式：外层卡片头已有名称/总量/成本，抽屉内去重复、指标压成迷你网格。 */
export const CompactCards = createContext(false);

export function CardHead({
  title,
  tint,
  sessions = 0,
  trailing,
}: {
  title: string;
  tint: RGB;
  sessions?: number;
  trailing?: ReactNode;
}) {
  const provided = useContext(CardHeadTrailing);
  const compact = useContext(CompactCards);
  const tail = trailing ?? provided;
  // 紧凑模式：名称外层卡片头已有，只留会话数徽章与尾部按钮
  if (compact) {
    if (sessions <= 0 && tail == null) return null;
    return (
      <HStack gap={8}>
        {sessions > 0 && (
          <span
            style={{
              fontSize: fs(9.5),
              fontWeight: 600,
              fontFamily: MONO,
              color: rgba(tint),
              padding: "1px 6px",
              borderRadius: 5,
              border: `1px solid ${rgba(tint, 0.28)}`,
              background: rgba(tint, 0.1),
              flexShrink: 0,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {L("%@ 会话", sessions)}
          </span>
        )}
        <Spacer />
        {tail}
      </HStack>
    );
  }
  return (
    <HStack gap={8}>
      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: 2,
          background: rgba(tint),
          boxShadow: `0 0 6px ${rgba(tint, 0.55)}`,
          flex: "none",
        }}
      />
      <span className="card-title" style={{ fontFamily: DISPLAY, fontSize: fs(13.5), fontWeight: 700, color: T.primary, letterSpacing: 0.1 }}>
        {title}
      </span>
      {sessions > 0 && (
        <span
          style={{
            fontSize: fs(9.5),
            fontWeight: 600,
            fontFamily: MONO,
            color: rgba(tint),
            padding: "1px 6px",
            borderRadius: 5,
            border: `1px solid ${rgba(tint, 0.28)}`,
            background: rgba(tint, 0.1),
            flexShrink: 0,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {sessions}
        </span>
      )}
      <Spacer />
      {trailing ?? provided}
    </HStack>
  );
}

export function CostHeadline({ value, caption }: { value: string; caption: string }) {
  // 紧凑模式：总量外层卡片头已有，不重复
  if (useContext(CompactCards)) return null;
  return (
    <HStack gap={8} align="baseline">
      <span style={{ fontFamily: DISPLAY, fontSize: fs(23), fontWeight: 700, color: T.primary, fontVariantNumeric: "tabular-nums", letterSpacing: -0.5 }}>
        {value}
      </span>
      <span style={{ fontSize: fs(9.5), color: T.tertiary }}>{caption}</span>
    </HStack>
  );
}

export interface Metric {
  icon: string;
  label: string;
  value: string;
  help?: string;
}

export const metric = (icon: string, label: string, value: string, help?: string): Metric => ({
  icon,
  label,
  value,
  help,
});

export function MetricCell({ m, tint }: { m: Metric; tint: RGB }) {
  const compact = useContext(CompactCards);
  // 紧凑模式：单行 label:value，双列卡片下密度最高
  if (compact) {
    return (
      <TipWrap text={m.help}>
        <div
          data-metric={JSON.stringify([m.icon, m.label])}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
            minWidth: 0,
            padding: "4px 8px",
            borderRadius: 6,
            background: "var(--bg-panel-inset)",
          }}
        >
          <span style={{ fontSize: fs(8.5), color: T.tertiary, display: "flex", alignItems: "center", gap: 3, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            <Icon name={m.icon} size={fs(8.5)} color={rgba(tint, 0.85)} strokeWidth={2.4} />
            {m.label}
          </span>
          <span style={{ fontSize: fs(10.5), fontWeight: 600, fontFamily: MONO, color: T.primary, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
            {m.value}
          </span>
        </div>
      </TipWrap>
    );
  }
  return (
    <TipWrap text={m.help}>
      <div
        data-metric={JSON.stringify([m.icon, m.label])}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          minWidth: 0,
          padding: compact ? "5px 8px" : "8px 10px",
          borderRadius: compact ? 7 : 9,
          background: "var(--bg-panel-inset)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: compact ? 1 : 2, minWidth: 0 }}>
          <span style={{ fontSize: fs(compact ? 8.5 : 9), color: T.tertiary, display: "flex", alignItems: "center", gap: 4, overflowWrap: "anywhere" }}>
            <Icon name={m.icon} size={fs(compact ? 9 : 9.5)} color={rgba(tint, 0.85)} strokeWidth={2.4} />
            {m.label}
            {m.help && <Icon name="info.circle" size={fs(8)} strokeWidth={2} />}
          </span>
          <span style={{ fontSize: fs(compact ? 11 : 12.5), fontWeight: 600, fontFamily: MONO, color: T.primary, fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" }}>
            {m.value}
          </span>
        </div>
      </div>
    </TipWrap>
  );
}

function Ring({ value, tint, size, line }: { value: number; tint: RGB; size: number; line: number }) {
  const r = (size - line) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0.001, Math.min(1, value / 100));
  return (
    <svg width={size} height={size} style={{ flex: "none", transform: "rotate(-90deg)" }}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={fill(0.12)} strokeWidth={line} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={rgba(tint)}
        strokeWidth={line}
        strokeLinecap="round"
        strokeDasharray={`${c * pct} ${c}`}
      />
    </svg>
  );
}

export function RingMetricCell({ value, label, tint }: { value: number; label: string; tint: RGB }) {
  const compact = useContext(CompactCards);
  // 紧凑模式：圆环纯装饰，改单行百分比
  if (compact) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          minWidth: 0,
          padding: "4px 8px",
          borderRadius: 6,
          background: "var(--bg-panel-inset)",
        }}
      >
        <span style={{ fontSize: fs(8.5), color: T.tertiary, whiteSpace: "nowrap" }}>{label}</span>
        <span style={{ fontSize: fs(10.5), fontWeight: 600, fontFamily: MONO, color: T.primary, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
          {Math.round(value)}%
        </span>
      </div>
    );
  }
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        minWidth: 0,
        padding: "8px 10px",
        borderRadius: 9,
        background: "var(--bg-panel-inset)",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontSize: fs(9), color: T.tertiary }}>{label}</span>
        <span style={{ fontSize: fs(12.5), fontWeight: 600, fontFamily: MONO, color: T.primary, fontVariantNumeric: "tabular-nums" }}>
          {Math.round(value)}%
        </span>
      </div>
      <Ring value={value} tint={tint} size={22} line={2.6} />
    </div>
  );
}

export function MetricGrid({ top = [], hit = 0, extra = [], tint }: { top?: Metric[]; hit?: number; extra?: Metric[]; tint: RGB }) {
  const compact = useContext(CompactCards);
  const cells = [
    ...top.map((m) => ({ id: `metric:${JSON.stringify([m.icon, m.label])}`, metric: m })),
    ...(hit > 0 ? [{ id: "cache-hit", metric: null }] : []),
    ...extra.map((m) => ({ id: `metric:${JSON.stringify([m.icon, m.label])}`, metric: m })),
  ];
  return (
    <div
      data-metric-grid
      style={{
        display: "grid",
        gridTemplateColumns: compact ? "repeat(auto-fit, minmax(150px, 1fr))" : "minmax(0, 1fr) minmax(0, 1fr)",
        gap: compact ? 5 : 7,
      }}
    >
      {cells.map((cell) =>
        cell.metric ? (
          <MetricCell key={cell.id} m={cell.metric} tint={tint} />
        ) : (
          <RingMetricCell key={cell.id} value={hit} label="Cache Hit" tint={tint} />
        ),
      )}
    </div>
  );
}

export const ThinDivider = () => <div style={{ height: 1, background: "var(--border-subtle)", flex: "none" }} />;

export function MiniBar({ value, tint }: { value: number; tint: string }) {
  return (
    <div
      style={{
        height: 6,
        borderRadius: 3,
        background: "var(--bg-panel-inset)",
        border: "1px solid var(--border-subtle)",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          width: `max(3px, ${Math.min(100, Math.max(0, value))}%)`,
          borderRadius: 2,
          background: tint,
          transition: "width 0.22s ease-out",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(90deg, transparent calc(25% - 0.5px), var(--bg-panel) calc(25% - 0.5px) calc(25% + 0.5px), transparent calc(25% + 0.5px), transparent calc(50% - 0.5px), var(--bg-panel) calc(50% - 0.5px) calc(50% + 0.5px), transparent calc(50% + 0.5px), transparent calc(75% - 0.5px), var(--bg-panel) calc(75% - 0.5px) calc(75% + 0.5px), transparent calc(75% + 0.5px))",
          opacity: 0.7,
          pointerEvents: "none",
        }}
      />
    </div>
  );
}

export function hasResetSinceReading(stale: boolean, reset?: number | null, now = Date.now()): boolean {
  return stale && reset != null && reset * 1000 <= now;
}

export function remainingLabel(remaining: number): string {
  const clamped = Math.min(100, Math.max(0, remaining));
  return clamped < 0.5 ? L("已用尽") : `${Math.round(clamped)}%`;
}

export function QuotaRow({
  title,
  pct,
  detail,
  reset,
  tint,
  stale = false,
}: {
  title: string;
  pct: number;
  detail?: string | null;
  reset?: number | null;
  tint: RGB;
  stale?: boolean;
}) {
  const low = pct <= 15 && !stale;
  const resetSince = hasResetSinceReading(stale, reset);
  const help = resetSince
    ? L("窗口已在 %@ 重置，还没读到新窗口的额度", Fmt.reset(reset))
    : stale
      ? L("上次读到的额度，尚未刷新")
      : reset != null
        ? L("%@ 后重置", Fmt.countdown(reset))
        : "";
  return (
    <TipWrap text={help || undefined}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, opacity: stale ? 0.65 : 1 }}>
        <HStack gap={6}>
        <span style={{ fontSize: fs(11), color: T.secondary, whiteSpace: "nowrap" }}>{title}</span>
        {detail && <span style={{ fontSize: fs(10), fontFamily: MONO, color: T.tertiary }}>{detail}</span>}
        <Spacer />
        {resetSince ? (
          <span style={{ fontSize: fs(11), fontWeight: 600, color: T.tertiary }}>{L("已重置")}</span>
        ) : (
          <>
            <span
              style={{
                fontSize: fs(12),
                fontWeight: 600,
                fontFamily: MONO,
                fontVariantNumeric: "tabular-nums",
                color: low ? rgba(Theme.red) : stale ? T.tertiary : T.primary,
              }}
            >
              {remainingLabel(pct)}
            </span>
            {reset != null && (
              <span style={{ fontSize: fs(9.5), fontFamily: MONO, color: T.tertiary, whiteSpace: "nowrap" }}>
                · {Fmt.reset(reset)}
              </span>
            )}
          </>
        )}
      </HStack>
      {!resetSince && <MiniBar value={pct} tint={low ? rgba(Theme.red) : gradient(tint, stale ? 0.45 : 1)} />}
      </div>
    </TipWrap>
  );
}

export function EmptyHint() {
  return <span style={{ fontSize: fs(10), color: T.tertiary }}>{L("暂无数据")}</span>;
}

export function UsageEmptyHint({ rangeLabel, refreshing, recent }: { rangeLabel: string; refreshing: boolean; recent?: string | null }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: fs(10), color: T.tertiary }}>
      {refreshing ? (
        <span>{L("正在刷新%@用量…", rangeLabel)}</span>
      ) : (
        <>
          <span>{L("%@暂无用量，额度状态如下", rangeLabel)}</span>
          {recent && <span>{L("最近一次 · %@", recent)}</span>}
        </>
      )}
    </div>
  );
}

export function QuotaStateNotice({
  title,
  detail,
  source,
  updated,
  tint,
  warning = false,
}: {
  title: string;
  detail: string;
  source: string;
  updated?: number | null;
  tint: RGB;
  warning?: boolean;
}) {
  const statusTint = warning ? Theme.orange : tint;
  const updatedLabel = updated != null ? L("上次更新 %@", Fmt.reset(updated)) : L("尚无更新时间");
  return (
    <div
      style={{
        padding: 9,
        borderRadius: 8,
        background: rgba(statusTint, 0.08),
        border: `1px solid ${rgba(statusTint, 0.22)}`,
        display: "flex",
        flexDirection: "column",
        gap: 5,
      }}
    >
      <HStack gap={6} style={{ color: rgba(statusTint, 0.95) }}>
        <Icon name={warning ? "exclamationmark.triangle.fill" : "info.circle.fill"} size={fs(11)} />
        <span style={{ fontSize: fs(11), fontWeight: 600 }}>{title}</span>
      </HStack>
      <span style={{ fontSize: fs(9.5), color: T.secondary }}>{detail}</span>
      <HStack gap={5} style={{ color: T.tertiary }}>
        <Icon name="clock" size={fs(9)} />
        <span style={{ fontSize: fs(9), fontFamily: MONO }}>
          {source} · {updatedLabel}
        </span>
      </HStack>
    </div>
  );
}

export function StaleQuotaFootnote({ updated, help }: { updated?: number | null; help: string }) {
  return (
    <TipWrap text={help}>
      <div>
        <HStack gap={5} style={{ color: T.tertiary }}>
          <Icon name="clock.arrow.circlepath" size={fs(9.5)} />
          <span style={{ fontSize: fs(9.5), fontFamily: MONO }}>
            {L("上次读到 · %@", updated != null ? Fmt.reset(updated) : L("更新时间未知"))}
          </span>
        </HStack>
      </div>
    </TipWrap>
  );
}

export function LabeledBadge({ label, value, tint }: { label: string; value: string; tint: RGB }) {
  return (
    <HStack>
      <span style={{ fontSize: fs(11), color: T.tertiary }}>{label}</span>
      <Spacer />
      <span
        style={{
          fontSize: fs(10),
          fontWeight: 600,
          fontFamily: MONO,
          color: T.secondary,
          padding: "2px 7px",
          borderRadius: 6,
          border: `1px solid ${rgba(tint, 0.25)}`,
          background: rgba(tint, 0.12),
        }}
      >
        {value}
      </span>
    </HStack>
  );
}

export function perfMetrics(perf: PerfStat | null | undefined, includeTTFT = true): Metric[] {
  if (!perf || !(perf.n > 0)) return [];
  const items: Metric[] = [
    metric(
      "gauge.medium",
      (perf.en ?? 0) > 0 ? L("平均输出速度（含等待）") : L("平均输出速度"),
      Fmt.tps(perf.tps),
      (perf.en ?? 0) > 0
        ? L("输出 token 总数 ÷ 记录耗时；%@ 个请求中，%@ 个包含首字等待，无法还原纯生成速度", perf.n, perf.en)
        : L("输出 token 总数 ÷ 生成总时长，来自 %@ 个请求；拿不到首字时间的请求按整个请求的耗时算", perf.n),
    ),
  ];
  if (includeTTFT && perf.ttft != null) {
    items.push(
      metric(
        "timer",
        L("TTFT 中位数"),
        Fmt.seconds(perf.ttft),
        L("首字延迟：从发出请求到收到第一个 token 的时间，%@ 个请求的中位数", perf.tn ?? perf.n),
      ),
    );
  }
  return items;
}

export function Disclosure({
  open,
  onToggle,
  label,
  tint,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
  tint: RGB;
}) {
  return (
    <button className="plain" onClick={onToggle} style={{ display: "flex", alignItems: "center", gap: 5, width: "100%" }}>
      <Icon name="chart.pie.fill" size={fs(10)} color={rgba(tint)} />
      <span style={{ fontSize: fs(11), fontWeight: 500, color: T.secondary }}>{label}</span>
      <Icon name={open ? "chevron.down" : "chevron.right"} size={fs(9)} color={T.tertiary} strokeWidth={3} />
    </button>
  );
}

export function useToggle(initial = false): [boolean, () => void] {
  const [value, setValue] = useState(initial);
  return [value, () => setValue((v) => !v)];
}

export function QuotaLoading() {
  return (
    <HStack gap={8}>
      <span className="spinner" />
      <span style={{ fontSize: fs(10), color: T.secondary }}>{L("额度更新中…")}</span>
    </HStack>
  );
}
