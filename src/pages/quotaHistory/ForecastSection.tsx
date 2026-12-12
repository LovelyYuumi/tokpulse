import { useMemo, useState } from "react";
import { CARDS } from "../../cards/registry";
import { extractHudTools } from "../../hud/hudMetrics";
import { hudAlertThreshold } from "../../lib/hudPrefs";
import { L } from "../../lib/i18n";
import { getPref, usePrefsVersion } from "../../lib/prefs";
import { useUsageStore } from "../../lib/store";
import { QuotaReading } from "../../ui/UsageVisuals";

export function ForecastSection() {
  const { usage, error, previewing } = useUsageStore();
  const [expanded, setExpanded] = useState(false);
  const version = usePrefsVersion();
  const windows = useMemo(() => {
    const enabled = new Set(CARDS.filter((card) => getPref(card.visibleKey, card.visibleDefault)).map((card) => card.id));
    return extractHudTools(usage, hudAlertThreshold()).filter((tool) => enabled.has(tool.id))
      .flatMap((tool) => tool.windows.filter((w) => !w.stale).map((window) => ({ tool, window })))
      .sort((a, b) => a.window.remainingPct - b.window.remainingPct);
  }, [usage, version]);
  if (!windows.length || error || previewing) return null;
  return (
    <section className="forecast-section">
      <header>
        <h2>{L("额度预测")}</h2>
        {windows.length > 2 && <button className="pulse-hud-btn" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? L("收起") : L("查看全部 %@ 个窗口", windows.length)}
        </button>}
      </header>
      <div className="forecast-grid">
        {(expanded ? windows : windows.slice(0, 2)).map(({ tool, window }) =>
          <QuotaReading key={`${tool.id}:${window.id}`} tool={tool} window={window} detail />)}
      </div>
      <p>{L("按最近 3 小时内连续读数估算。至少观察 15 分钟且有两次下降，额度回升后重新计算。实际耗尽时间会随使用强度变化。")}</p>
    </section>
  );
}
