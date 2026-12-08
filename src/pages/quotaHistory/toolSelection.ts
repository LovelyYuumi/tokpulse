// 额度曲线页的工具筛选：设置页「工具与额度」关掉的工具，这里不该再出现。
import { getPref } from "../../lib/prefs";
import { LEDGER_TOOL_CARD_KEY, QUOTA_TOOL_CARD_KEY, type QuotaHistoryTool } from "./projection";

/** 上次在额度曲线里选的工具（换页面 / 重开窗口都记住）。 */
export const QUOTA_HISTORY_TOOL_KEY = "quotaHistoryTool";

/** 这几张卡片在设置页的默认值都是开启，没写过的偏好按开启算。 */
const CARD_DEFAULT_VISIBLE = true;

function cardVisible(key: string | undefined): boolean {
  return key ? getPref(key, CARD_DEFAULT_VISIBLE) : CARD_DEFAULT_VISIBLE;
}

/** 额度曲线里的工具是否在「工具与额度」里开着。 */
export function quotaToolEnabled(tool: QuotaHistoryTool): boolean {
  return cardVisible(QUOTA_TOOL_CARD_KEY[tool]);
}

/** 额度账本 / 周期里的工具 id 是否在「工具与额度」里开着。 */
export function ledgerToolEnabled(toolId: string): boolean {
  return cardVisible(LEDGER_TOOL_CARD_KEY[toolId]);
}