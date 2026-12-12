import { L } from "../../lib/i18n";
import "./reports.css";

export function ReportState({ failed, ready, retry }: { failed: boolean; ready: boolean; retry: () => void }) {
  if (ready && !failed) return null;
  return (
    <div role="status" className="page-loading">
      {failed ? <>
        {ready ? L("刷新失败，仍在显示上次数据。") : L("加载失败")}
        <button className="pulse-hud-btn" onClick={retry}>{L("立即刷新")}</button>
      </> : <><span className="spinner" />{L("加载中…")}</>}
    </div>
  );
}
