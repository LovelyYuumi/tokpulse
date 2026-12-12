import { L } from "../../lib/i18n";
import type { QuotaDailyConsumption } from "./projection";

export function dailyLabel(row: QuotaDailyConsumption): string {
  if (row.consumed === 0) return row.unassigned ? L("当日消耗待确认") : L("未见下降");
  if (row.parts) return L("约 %@ 个百分点", +row.consumed.toFixed(1));
  const amount = row.consumed < 0.1 ? "<0.1%" : row.consumed.toFixed(1) + "%";
  return row.isComplete ? amount : L("约 %@", amount);
}

export function dailyBreakdown(row: QuotaDailyConsumption): string {
  const notes = [];
  if (row.parts) {
    const values = row.parts.filter(n => n > 0);
    notes.push(values.length > 1 ? L("分段累计 %@ 个百分点", values.map(n => +n.toFixed(1)).join(" + ")) :
      L("额度周期有切换，已分段计算"));
  }
  if (row.unassigned) notes.push(L("另有 %@ 个百分点跨日，未计入", +row.unassigned.toFixed(1)));
  return notes.join(" · ");
}
