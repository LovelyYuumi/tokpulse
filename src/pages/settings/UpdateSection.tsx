import { L } from "../../lib/i18n";
import { useUpdater } from "../../lib/updater";
import { fs, rgba, T, Theme } from "../../ui/theme";
import { ActionButton, MiniSpinner, Note, SettingsSection, ToggleRow } from "./controls";

export function UpdateSection() {
  const updater = useUpdater();
  const checking = updater.status === "checking";
  const downloading = updater.status === "downloading";
  const ready = updater.status === "ready";
  const restartRequired = updater.status === "restartRequired";
  const lastCheckedLabel = updater.lastCheckedAt
    ? new Date(updater.lastCheckedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <SettingsSection icon="arrow.up.circle" title={L("版本与自动更新")}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          padding: "7px 10px",
          borderRadius: 8,
          background: fillBg(),
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: fs(11), fontFamily: "var(--mono)", fontWeight: 600, color: T.primary }}>
            {L("当前版本 v%@", updater.currentVersion)}
          </span>
          {lastCheckedLabel && (
            <span style={{ fontSize: fs(9), fontFamily: "var(--mono)", color: T.tertiary }}>
              {L("上次检查 %@", lastCheckedLabel)}
            </span>
          )}
        </div>
        {updater.available ? (
          <span
            style={{
              fontSize: fs(10),
              fontFamily: "var(--mono)",
              fontWeight: 700,
              color: "var(--accent)",
            }}
          >
            {L("发现新版本 v%@", updater.available.version)}
          </span>
        ) : updater.status === "upToDate" ? (
          <span style={{ fontSize: fs(10), color: rgba(Theme.green) }}>{L("已是最新版本")}</span>
        ) : null}
      </div>

      <ToggleRow title={L("自动检查更新")}
        help={L("启动约 3 秒后检查，此后每小时检查一次。唤醒时补查已到期的更新，检查失败后 15 分钟重试。点击更新才会安装。")}
        on={updater.autoCheck} onChange={updater.setAutoCheck} />

      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <ActionButton
          icon="arrow.clockwise"
          title={checking ? L("正在检查…") : L("检查更新")}
          disabled={checking || downloading || ready || restartRequired}
          onClick={() => void updater.checkForUpdate(true)}
        />
        {updater.available && (
          <ActionButton
            icon="arrow.down.circle"
            title={
              ready ? L("正在重启…") : restartRequired ? L("重试重启") : downloading
                ? (updater.progress == null ? L("正在下载…") : L("正在下载 %@%%", updater.progress))
                : updater.available.mode === "native"
                  ? L("立即下载并重启")
                  : L("前往 GitHub 下载")
            }
            disabled={checking || downloading || ready}
            onClick={() => void updater.installUpdate()}
          />
        )}
        {(checking || downloading) && <MiniSpinner />}
      </div>

      {updater.error && (
        <Note color={rgba(Theme.orange, 0.9)}>{L("更新检查失败: %@", updater.error)}</Note>
      )}

      {updater.available?.notes && (
        <div
          style={{
            padding: 8,
            borderRadius: 7,
            background: "var(--bg-panel-inset)",
            border: "1px solid var(--border-subtle)",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <span style={{ fontSize: fs(9.5), fontWeight: 600, color: T.secondary }}>{L("更新说明")}</span>
          <span
            className="st-clamp"
            style={{
              WebkitLineClamp: 6,
              fontSize: fs(9),
              color: T.tertiary,
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
            }}
          >
            {updater.available.notes}
          </span>
        </div>
      )}

      <Note>{L("已启用应用内签名热更新（支持一键下载覆盖），同时保留 GitHub Releases 检查兜底。")}</Note>
    </SettingsSection>
  );
}

function fillBg() {
  return "var(--bg-panel-inset)";
}
