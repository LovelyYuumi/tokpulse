import { data, L } from "./i18n";

export function formatQuotaWindowLabel(label: string | null | undefined): string {
  if (!label) return "";
  switch (label) {
    case "5h":
      return "5h";
    case "week":
      return L("周");
    case "fable":
      return "Fable";
    case "subscription":
      return L("订阅");
    default:
      return data(label);
  }
}

/** Combine tool name and window label cleanly without duplicating e.g. "Gemini / Antigravity · Gemini 周". */
export function formatToolQuotaHeading(toolName: string, quotaLabel: string | null | undefined): string {
  const formatted = formatQuotaWindowLabel(quotaLabel);
  if (!formatted) return toolName;
  if (toolName === "Gemini / Antigravity") return `AG · ${formatted}`;
  if (
    quotaLabel &&
    (/^(gemini|claude|codex|kimi|grok|cursor|zed|sub2api|devin|minimax)/i.test(quotaLabel) ||
      quotaLabel.includes("/"))
  ) {
    return formatted;
  }
  return `${toolName} · ${formatted}`;
}
