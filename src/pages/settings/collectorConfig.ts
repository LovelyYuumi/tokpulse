// 设置开关与采集脚本 `~/.tokei/config.json` 的对应关系（Mac 版 SyncManager.setQoderIdeEnabled /
// setGrokLiveQuotaEnabled / setQwenWorkQuotaEnabled / setProviderQuotaEnabled）。
// 只按键合并写入（updateTokeiConfig），不整份覆盖，同步等其他字段原样保留。
import { CARDS } from "../../cards/registry";
import { hasSecret, updateTokeiConfig } from "../../lib/native";
import { getPref, setPref } from "../../lib/prefs";
import { call, inTauri } from "../../lib/collector";

/** 「显示卡片」里会顺带开关采集的几张卡：偏好键 → config.json 的键。 */
export const CARD_CONFIG_KEYS: Record<string, string> = {
  showQoderIde: "qoder_ide_enabled",
  showGemini: "antigravity_quota_enabled",
  showGeminiApp: "gemini_app_enabled",
  showDevin: "devin_quota_enabled",
  showMiniMax: "minimax_quota_enabled",
  showCursor: "cursor_quota_enabled",
  showZed: "zed_quota_enabled",
  showSub2API: "sub2api_quota_enabled",
  showZai: "zai_quota_enabled",
};

/** 「隐私与额度」里的开关：偏好键 → config.json 的键（都默认关）。 */
export const PRIVACY_CONFIG_KEYS: Record<string, string> = {
  shareBasicActivity: "share_basic_activity",
  claudeCLIQuotaEnabled: "claude_cli_quota_enabled",
  grokLiveQuotaEnabled: "grok_live_quota_enabled",
  grokBotQuotaEnabled: "grok_bot_quota_enabled",
  qwenWorkQuotaEnabled: "qwenwork_quota_enabled",
  doubaoWorkQuotaEnabled: "doubaowork_quota_enabled",
  openCodeGoQuotaEnabled: "opencode_go_quota_enabled",
  antigravityHistoryEnabled: "antigravity_history_enabled",
};

export async function writeCollectorFlag(configKey: string, enabled: boolean): Promise<void> {
  try {
    await updateTokeiConfig({ [configKey]: enabled });
  } catch (err) {
    console.error(err);
  }
}

export async function minimaxKeyStored(): Promise<boolean> {
  try {
    return await hasSecret("minimax");
  } catch {
    return false;
  }
}

/** Panel startup only. Keep privacy flags opt-in and never enable activity reporting. */
export async function syncCollectorConfig(): Promise<void> {
  if (!inTauri) return;
  const patch: Record<string, boolean> = {};
  for (const spec of CARDS) {
    const configKey = CARD_CONFIG_KEYS[spec.visibleKey];
    if (configKey) patch[configKey] = getPref(spec.visibleKey, spec.visibleDefault);
  }
  for (const [prefKey, configKey] of Object.entries(PRIVACY_CONFIG_KEYS)) {
    if (prefKey === "shareBasicActivity") continue;
    patch[configKey] = getPref(prefKey, false);
  }
  if (patch.minimax_quota_enabled) {
    patch.minimax_quota_enabled = await minimaxKeyStored();
  }
  const saved = await call<Record<string, unknown>>("update_tokei_config", { patch }).catch(() => null);
  if (saved) {
    for (const [prefKey, configKey] of Object.entries(PRIVACY_CONFIG_KEYS)) {
      if (prefKey === "shareBasicActivity") continue;
      if (typeof saved[configKey] === "boolean") setPref(prefKey, saved[configKey]);
    }
  }
  await writeCollectorFlag("qwenwork_quota_enabled", getPref("qwenWorkQuotaEnabled", false)).catch(() => {});
}
