import type { Ranges } from "./types.ts";

export interface AppMessages {
  sessions: number;
  sent: number;
  replies: number;
  last: number;
}

export const GEMINI_WINDOW_PREF = "readGeminiAppWindow";
export interface GeminiWindow {
  status: "open" | "permission" | "closed" | "unavailable";
  selector?: string;
  limits?: string;
}

export interface AppLimit {
  id: "5h" | "week";
  used: number;
  reset: number | null;
}

export interface AppQuota {
  at: number;
  windows: AppLimit[];
  credits?: number;
}

export interface GeminiAppStat {
  ranges?: Ranges<AppMessages>;
  partial?: boolean;
  preferences?: { model: string; automatic?: boolean };
  limit_status?: { at: number; limited_modes: number } | null;
  status?: GeminiWindow["status"];
  selected?: string;
  quota?: AppQuota;
  lastQuota?: AppQuota;
}

export function selectedGeminiModel(label: string | undefined) {
  const match = label?.trim().match(/^([a-z0-9][a-z0-9 .+_-]{0,39})(?:\s+[高低中])?[,，]\s*(?:选择模型|選擇模型|(?:select|choose|switch) model)$/i);
  return match?.[1]?.trim();
}

export function geminiModelSelection(app: GeminiAppStat | undefined, readWindow: boolean) {
  if (readWindow && app?.status === "open" && app.selected) {
    return { source: "window", model: app.selected } as const;
  }
  if (app?.preferences) return { source: "preferences", ...app.preferences } as const;
}

// Use the visible reset clock only. Never derive a reset from a percentage.
function resetTime(block: string, weekly: boolean, at: number): number | null {
  const match = block.match(/(?:重置时间|重設時間)[:：]\s*(?:(\d{1,2})月(\d{1,2})日\s*)?(上午|下午)?\s*(\d{1,2}):(\d{2})(?!\d)/)
    ?? block.match(/將?於\s*(?:(\d{1,2})月(\d{1,2})日\s*)?(上午|下午)?\s*(\d{1,2}):(\d{2})\s*重設/);
  const en = block.match(/\bResets (?:on )?(?:(?:([A-Za-z]+) (\d{1,2})|(\d{1,2}) ([A-Za-z]+)) )?at (\d{1,2}):(\d{2})(?!\d)(?:\s*([AP]M))?/i);
  if (!match && !en) return null;
  const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
  const monthName = en?.[1] ?? en?.[4];
  const month = match ? Number(match[1]) : 1 + months.indexOf(monthName?.slice(0, 3).toLowerCase() ?? "");
  const day = Number(match?.[2] ?? en?.[2] ?? en?.[3]);
  const period = match?.[3] ?? en?.[7];
  const hour = Number(match?.[4] ?? en?.[5]);
  const minute = Number(match?.[5] ?? en?.[6]);
  if (minute > 59 || hour > 23 || (period && (hour > 12 || hour < 1))) return null;
  const h = period ? hour % 12 + (/pm|下午/i.test(period) ? 12 : 0) : hour;
  const date = new Date(at);
  if (weekly) {
    if (!month || !day) return null;
    date.setMonth(month - 1, day);
    if (date.getTime() < at - 86_400_000) date.setFullYear(date.getFullYear() + 1);
    if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  } else if (day) return null;
  date.setHours(h, minute, 0, 0);
  if (!weekly && date.getTime() <= at) date.setDate(date.getDate() + 1);
  const delta = date.getTime() - at;
  return delta > 0 && delta <= (weekly ? 169 : 5.05) * 3600_000 ? date.getTime() / 1000 : null;
}

export function parseGeminiLimits(text: string | undefined, now: number): AppQuota | undefined {
  if (!text || text.length > 8192) return;
  const value = text.replace(/\s+/g, " ");
  const age = value.match(/(?:更新时间|更新時間)[:：]\s*(?:刚刚|剛剛|(\d+) 分[钟鐘]前)|剛剛更新|Updated (?:just now|(\d+) min ago)/i);
  if (!age || !Number.isFinite(now)) return;
  const at = now - Number(age[1] ?? age[2] ?? 0) * 60_000;
  if (now - at > 300_000) return;
  const parts = value.split(/每周限额|每週限額|每週上限|Weekly limit/i);
  if (parts.length !== 2 || !/当前用量|目前用量|目前使用量|當前用量|Current usage|5[- ]hour limit/i.test(parts[0])) return;
  const windows: AppLimit[] = [];
  for (const [index, block] of parts.entries()) {
    const matches = [...block.matchAll(/(?:已使用|使用了)\s*(\d{1,3})\s*%|(?:^|\s)(\d{1,3})\s*% used/gi)];
    const percent = matches[0];
    if (matches.length !== 1) continue;
    const used = Number(percent[1] ?? percent[2]);
    const reset = resetTime(block, index === 1, at);
    // A visible but invalid or expired clock must not become an unbounded reading.
    if (reset == null && /重置时间|重設時間|重設|\bResets\b/i.test(block)) continue;
    if (used > 100 || (reset != null && reset * 1000 <= now)) continue;
    windows.push({ id: index === 1 ? "week" : "5h", used, reset });
  }
  if (!windows.length) return;
  const credits = value.match(/(?:剩余点数|剩餘點數)[:：]\s*([\d,]+)|([\d,]+) credits remaining|尚餘\s*([\d,]+)\s*點數/i);
  const count = credits && Number((credits[1] ?? credits[2] ?? credits[3]).replace(/,/g, ""));
  return { windows, at, credits: count != null && Number.isSafeInteger(count) ? count : undefined };
}

export function geminiReading(screen: GeminiWindow, last: AppQuota | undefined, now: number) {
  if (screen.status !== "open") return { status: screen.status };
  const quota = parseGeminiLimits(screen.limits, now);
  const selected = selectedGeminiModel(screen.selector);
  if (quota || screen.limits || !last || last.at > now || now - last.at > 900_000) {
    return { status: screen.status, selected, quota };
  }
  // Closing settings leaves only a dated reference on the card, never a live quota.
  const windows = last.windows.filter(w => w.reset != null && w.reset * 1000 > now);
  return { status: screen.status, selected, lastQuota: windows.length ? { ...last, windows } : undefined };
}
