import { quotaPercent } from "../lib/quotaPercent";
import type { HudQuotaWindow, HudToolEntry } from "../hud/hudMetrics";
import type { tokenShares } from "../lib/cardSummary";
import * as Fmt from "../lib/fmt";
import { L } from "../lib/i18n";
import { forecastQuota } from "../lib/quotaForecast";
import { formatToolQuotaHeading } from "../lib/quotaLabel";
import { useUsageStore } from "../lib/store";
import { Icon } from "./Icon";
import { rgba, T } from "./theme";
import "./usageVisuals.css";

export function UsageRing({ segments, selectedId }: { segments: ReturnType<typeof tokenShares>["segments"]; selectedId?: string | null }) {
  return (
    <svg className="usage-ring" viewBox="0 0 160 160" fill="none" aria-hidden="true">
      <g transform="rotate(-90 80 80)">
        <circle cx="80" cy="80" r="76" pathLength="100" stroke="var(--text-tertiary)" opacity=".52" strokeWidth="4" strokeDasharray=".22 .78" />
        <circle cx="80" cy="80" r="65" stroke="var(--border-subtle)" strokeWidth="12" />
        {segments.map(({ spec, share, offset }) => {
          const gap = segments.length === 1 ? 0 : Math.min(0.8, share * 0.15);
          return (
            <circle key={spec?.id ?? "others"} cx="80" cy="80" r="65" pathLength="100"
              stroke={spec ? rgba(spec.tint) : T.tertiary} strokeWidth={selectedId === spec?.id && spec ? 16 : 12}
              strokeDasharray={`${share - gap} 100`} strokeDashoffset={-offset - gap / 2} />
          );
        })}
      </g>
    </svg>
  );
}

function duration(seconds: number) {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins >= 2880) return L("%@ 天", (mins / 1440).toFixed(1));
  return mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

export function QuotaReading({ tool, window, detail = false }: {
  tool: HudToolEntry;
  window: HudQuotaWindow;
  detail?: boolean;
}) {
  const { quotaDaily, previewing, error } = useUsageStore();
  const now = Date.now();
  const estimate = !previewing && !error && forecastQuota(tool.id, window, quotaDaily?.paces, now / 1000);
  const forecast = estimate && estimate.kind === "empty" ? L("已用尽")
    : estimate && estimate.kind === "reset" ? L("预计重置前够用")
    : estimate && estimate.kind === "depletion" ? L("预计 %@ 后耗尽", duration(estimate.seconds))
    : L("暂无稳定速率");
  const pace = estimate && "pace" in estimate ? estimate.pace : null;
  const health = window.health;
  const status = health === "critical" ? L("额度告急") : health === "warn" ? L("额度偏低") : L("额度正常");
  return (
    <span className="quota-reading" data-health={health}>
      <span className="quota-line">
        <strong><Icon name="bell" size={14} />{status}</strong>
        <b>{formatToolQuotaHeading(tool.name, window.label)}</b>
        <span className="quota-left">{L("剩余 %@", quotaPercent(window.remainingPct))}</span>
        <span className="quota-reset">{window.reset ? L("%@ 后重置", Fmt.remaining(window.reset, now)) : L("重置时间未知")}</span>
      </span>
      <span className="quota-line">
        <span className="quota-gauge" aria-hidden="true"><i style={{ width: `${window.remainingPct}%` }} /></span>
        <span className="quota-eta" data-risk={estimate && estimate.kind === "depletion" || undefined}>
          <Icon name="clock" size={12} />{forecast}
        </span>
      </span>
      {detail && pace && <span className="quota-method">{L("近 %@ 分钟平均每小时消耗 %@ 个百分点", Math.round(pace.minutes), pace.perHour?.toFixed(1))}</span>}
    </span>
  );
}
