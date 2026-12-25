import { useEffect, useRef, useState } from "react";
import type { ProviderQuotaStat } from "../../cards/providerQuota";
import { call, inTauri } from "../../lib/collector";
import { L } from "../../lib/i18n";
import { updateTokeiConfig } from "../../lib/native";
import { getPref, setPref, usePrefsVersion } from "../../lib/prefs";
import { maskAccountLabel, privacyMaskEnabled } from "../../lib/privacyMask";
import { useRefreshUsage, useUsageStore } from "../../lib/store";
import { HStack, Spacer, ThinDivider } from "../../ui/kit";
import { fs, T } from "../../ui/theme";
import { PRIVACY_CONFIG_KEYS } from "./collectorConfig";
import { ActionButton, Note, SettingsSection, ToggleRow } from "./controls";

type Authorization = { status: string };

function authorizationText(status: string): string {
  if (status === "authorized") return L("授权成功，可在 Grok Bot 卡片查看");
  if (status === "unsupported_platform") return L("此授权功能仅在 Windows 应用中可用。");
  if (status === "unsupported_format") return L("Grok Bot 的登录凭据格式暂不支持，请更新 TokPulse。");
  return L("未授权，或 Grok Bot 尚未登录");
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function AntigravityOfflineAccounts() {
  const { usage, refresh } = useUsageStore();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const quota = usage?.antigravity as ProviderQuotaStat | undefined;
  const saved = quota?.other_accounts ?? [];

  const runAction = async (args: string[], doneMsg: string) => {
    if (busy || !inTauri) return;
    setBusy(true);
    setNotice("");
    try {
      await call("run_collector", { args });
      setNotice(doneMsg);
      refresh();
    } catch {
      setNotice(L("操作失败，请稍后重试"));
    } finally {
      setBusy(false);
    }
  };

  const removeAccount = async (account: string) => {
    const normalized = account.trim().toLowerCase();
    if (!normalized) return;
    try {
      const digest = await sha256Hex(normalized);
      await runAction(["--remove-antigravity-account", digest], L("已移除该账号快照"));
    } catch {
      setNotice(L("操作失败，请稍后重试"));
    }
  };

  return (
    <>
      {saved.map((item, idx) => {
        const account = item.account?.trim() ?? "";
        const label = account ? maskAccountLabel(account, privacyMaskEnabled()) : L("已保存账号 %@", idx + 1);
        return (
          <HStack key={account || idx} gap={8} style={{ fontSize: fs(10), color: T.secondary }}>
            <span className="privacy-sensitive" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
            <Spacer />
            {account && (
              <ActionButton
                icon="trash"
                title={L("移除")}
                disabled={busy || !inTauri}
                onClick={() => void removeAccount(account)}
              />
            )}
          </HStack>
        );
      })}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <ActionButton
          icon="trash"
          title={L("清除离线快照")}
          disabled={busy || !inTauri}
          onClick={() => void runAction(["--clear-antigravity-history"], L("已清除离线快照"))}
        />
        {notice && <Note>{notice}</Note>}
      </div>
    </>
  );
}

export function PrivacySection() {
  const refresh = useRefreshUsage();
  usePrefsVersion();
  const enabled = getPref("grokBotQuotaEnabled", false);
  const agHistoryEnabled = getPref("antigravityHistoryEnabled", false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [authorizing, setAuthorizing] = useState(false);
  const [authorization, setAuthorization] = useState<Authorization | null>(null);
  const generation = useRef(0);
  const alive = useRef(true);
  const authorizationRunning = useRef(false);

  useEffect(() => {
    alive.current = true;
    const load = () => {
      if (!inTauri || authorizationRunning.current) return;
      const current = ++generation.current;
      void call<Authorization>("grok_bot_authorization_status")
        .then((value) => {
          if (alive.current && generation.current === current) setAuthorization(value ?? { status: "unsupported_platform" });
        })
        .catch(() => {
          if (alive.current && generation.current === current) setAuthorization({ status: "unavailable" });
        });
    };
    if (enabled) load();
    window.addEventListener("focus", load);
    return () => {
      alive.current = false;
      generation.current++;
      window.removeEventListener("focus", load);
    };
  }, [enabled]);

  const change = async (key: string, next: boolean) => {
    if (saving) return;
    setSaving(key);
    setError("");
    try {
      await updateTokeiConfig({ [PRIVACY_CONFIG_KEYS[key]]: next });
      setPref(key, next);
      refresh();
    } catch (err) {
      if (alive.current) setError(String(err));
    } finally {
      if (alive.current) setSaving(null);
    }
  };

  const authorize = async () => {
    if (authorizationRunning.current || !enabled) return;
    authorizationRunning.current = true;
    const current = ++generation.current;
    setAuthorizing(true);
    setError("");
    try {
      const value = await call<Authorization>("authorize_grok_bot");
      if (alive.current && current === generation.current) {
        setAuthorization(value ?? { status: "unsupported_platform" });
        if (value?.status === "authorized") refresh();
      }
    } catch {
      if (alive.current && current === generation.current) setAuthorization({ status: "unavailable" });
    } finally {
      authorizationRunning.current = false;
      if (alive.current) setAuthorizing(false);
    }
  };

  const row = (title: string, key: string) => (
    <ToggleRow
      title={title}
      on={getPref(key, false)}
      disabled={saving !== null || (key === "grokBotQuotaEnabled" && authorizing)}
      onChange={(next) => void change(key, next)}
    />
  );

  return (
    <SettingsSection icon="lock.shield" title={L("隐私与额度")}>
      <Note>{L("TokPulse 默认零遥测上报，所有本地统计仅保存在你的设备中。")}</Note>
      <ThinDivider />
      {row(L("Claude Code CLI 额度查询"), "claudeCLIQuotaEnabled")}
      <Note>{L("默认关闭。开启后仅在 Claude Desktop 缓存不可用时，使用 Claude Code CLI 已有登录态向 Anthropic 查询 5h、周及模型额度，并缓存 5 分钟。登录 Token 只在内存中使用。")}</Note>
      <ThinDivider />
      {row(L("Grok 实时额度查询"), "grokLiveQuotaEnabled")}
      <Note>{L("默认只读本机 Grok 日志中的额度快照，不访问网络。开启后才会用本地登录凭据请求 Grok 账单接口，以便拿到最新剩余额度。")}</Note>
      <ThinDivider />
      {row(L("Grok Bot 额度查询"), "grokBotQuotaEnabled")}
      <Note>{L("开启后使用 Grok Bot 自身登录态查询官方额度和 Token，并按 5 分钟缓存。首次使用请点击“授权 Grok Bot”；授权在重启和升级后保留。")}</Note>
      {enabled && (
        <>
          <ActionButton
            icon="key.horizontal.fill"
            title={authorizing ? L("等待授权…") : authorization?.status === "authorized" ? L("重新授权 Grok Bot") : L("授权 Grok Bot")}
            disabled={authorizing || saving !== null}
            onClick={() => void authorize()}
          />
          {authorization && !authorizing && <Note>{authorizationText(authorization.status)}</Note>}
        </>
      )}
      <ThinDivider />
      {row(L("千问办公额度查询"), "qwenWorkQuotaEnabled")}
      <Note>{L("默认关闭。开启后，TokPulse 仅连接千问办公桌面端在本机 127.0.0.1 提供的受保护接口；需保持千问办公已登录并运行。")}</Note>
      <ThinDivider />
      {row(L("OpenCode Go / Go Plus 额度查询"), "openCodeGoQuotaEnabled")}
      <Note>{L("开启后自动使用 OpenCode 的登录态或已配置的 Go 密钥查询额度。")}</Note>
      <ThinDivider />
      {row(L("Antigravity 多账号离线快照"), "antigravityHistoryEnabled")}
      <Note>{L("默认关闭。开启后会在本机加密权限目录保留已登录 Antigravity 账号的最近额度快照，便于切换账号后继续查看余量与到点恢复提醒。可随时移除单个账号或清空快照。")}</Note>
      {agHistoryEnabled && <AntigravityOfflineAccounts />}
      {error && <Note>{error}</Note>}
    </SettingsSection>
  );
}
