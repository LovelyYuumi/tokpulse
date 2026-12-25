import { useEffect, useState } from "react";
import { runCollector } from "../../lib/collector";
import { dataLines, L } from "../../lib/i18n";
import { fetchEngineDiagnostics, type EngineDiagnostics } from "../../lib/native";
import { useRefreshUsage, useUsageStore } from "../../lib/store";
import { Icon } from "../../ui/Icon";
import { fill, fs, rgba, T, Theme } from "../../ui/theme";
import { ActionButton, MiniSpinner, Note, SettingsSection } from "./controls";
import { diagnosticsSummary, runDiagnostics } from "./diagnostics";

const MONO = "var(--mono)";

function collectorError(err: unknown): string {
  const message = (err instanceof Error ? err.message : String(err)).trim();
  if (message.startsWith("Collector error:")) {
    return message.slice("Collector error:".length).trim();
  }
  const newline = message.indexOf("\n");
  const tail = newline >= 0 ? message.slice(newline + 1).trim() : "";
  return tail || message;
}

export function PricingSection() {
  const refresh = useRefreshUsage();
  const [updating, setUpdating] = useState(false);
  const [result, setResult] = useState("");

  const run = async (flag: "--update-prices" | "--update-unknown", message: string) => {
    setUpdating(true);
    setResult(message);
    let next: string;
    try {
      const output = await runCollector([flag]);
      next = dataLines(output);
      if (flag === "--update-unknown") {
        try {
          const json = JSON.parse(output) as { count?: unknown };
          if (typeof json.count === "number" && Number.isInteger(json.count)) {
            next = json.count > 0 ? L("补全 %@ 个模型", json.count) : L("所有模型已匹配 ✓");
          }
        } catch {
          // keep text output
        }
      }
    } catch (err) {
      next = dataLines(collectorError(err));
    }
    setUpdating(false);
    setResult(next);
    refresh();
  };

  useEffect(() => {
    if (!result || updating) return;
    const timer = window.setTimeout(() => setResult(""), 30_000);
    return () => window.clearTimeout(timer);
  }, [result, updating]);

  return (
    <SettingsSection icon="dollarsign.circle" title={L("价格表")}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <ActionButton
          icon="arrow.down.circle"
          title={L("全量更新")}
          disabled={updating}
          onClick={() => void run("--update-prices", L("全量更新中…"))}
        />
        <ActionButton
          icon="magnifyingglass.circle"
          title={L("查漏补缺")}
          disabled={updating}
          onClick={() => void run("--update-unknown", L("查漏补缺中…"))}
        />
        {updating && <MiniSpinner />}
      </div>
      {result && !updating && (
        <span
          className="st-clamp"
          title={result}
          onClick={() => setResult("")}
          style={{ WebkitLineClamp: 2, fontSize: fs(9), color: T.tertiary, cursor: "pointer", overflowWrap: "anywhere" }}
        >
          {result}
        </span>
      )}
    </SettingsSection>
  );
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // fallback
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  document.execCommand("copy");
  area.remove();
}

export function DiagnosticsSection() {
  const { usage } = useUsageStore();
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [engine, setEngine] = useState<EngineDiagnostics | null>(null);

  useEffect(() => {
    void fetchEngineDiagnostics().then(setEngine);
  }, [usage]);

  const toggle = async () => {
    if (!running && output) {
      setOutput("");
      setExpanded(false);
      return;
    }
    setRunning(true);
    setOutput("running...");
    setExpanded(false);
    const report = await runDiagnostics();
    setRunning(false);
    setOutput(report);
  };

  const title = running ? L("检查中…") : output ? L("收起诊断") : L("运行诊断");
  const summary = diagnosticsSummary(output);

  return (
    <SettingsSection icon="stethoscope" title={L("性能与诊断")}>
      {engine && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            padding: "6px 8px",
            borderRadius: 7,
            background: fill(0.04),
            fontSize: fs(9.5),
            fontFamily: MONO,
            color: T.secondary,
          }}
        >
          <span style={{ color: engine.daemon.warm ? rgba(Theme.green) : T.tertiary }}>
            {engine.daemon.warm ? L("常驻引擎已预热") : L("冷启动就绪")}
          </span>
          {engine.daemon.last_elapsed_ms != null && (
            <span>· {engine.daemon.last_elapsed_ms.toFixed(0)}ms</span>
          )}
          <span>· {L("调用 %@ 次", engine.daemon.calls)}</span>
          {engine.watcher.active && <span>· {L("监听 %@ 目录", engine.watcher.watched_dirs)}</span>}
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <ActionButton
          icon={!output || running ? "ladybug" : "chevron.up.circle"}
          title={title}
          disabled={running}
          onClick={() => void toggle()}
        />
        {running && <MiniSpinner />}
        <div style={{ flex: 1 }} />
        {output && (
          <button className="st-circle" title={L("复制诊断")} onClick={() => void copyText(output)} style={{ width: 22, height: 22 }}>
            <Icon name="doc.on.doc" size={fs(10)} />
          </button>
        )}
      </div>
      {output && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 8, borderRadius: 6, background: fill(0.05), minWidth: 0 }}>
          <button
            className="plain"
            onClick={() => setExpanded((value) => !value)}
            style={{ display: "flex", alignItems: "center", gap: 5, width: "100%", color: T.secondary, minWidth: 0 }}
          >
            <Icon name={expanded ? "chevron.down" : "chevron.right"} size={fs(8)} strokeWidth={3} />
            <span
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: fs(9),
                fontFamily: MONO,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {summary}
            </span>
          </button>
          {expanded && (
            <span
              className="st-clamp"
              style={{
                WebkitLineClamp: 16,
                fontSize: fs(8.5),
                fontFamily: MONO,
                color: T.secondary,
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                userSelect: "text",
              }}
            >
              {output}
            </span>
          )}
        </div>
      )}
      <Note>{L("采用常驻 Python Worker 与文件变更监听，避免周期性冷启动卡顿。")}</Note>
    </SettingsSection>
  );
}
