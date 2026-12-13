import type { CSSProperties } from "react";
import { Asterisk, Bot, CodeXml, Hexagon, MousePointer2, Orbit, Sparkle, Terminal, type LucideIcon } from "lucide-react";
import type { CardSpec } from "../cards/spec";
import { rgba } from "./theme";

const symbols: Record<string, LucideIcon> = {
  codex: Terminal, gemini: Orbit, gemini_app: Sparkle, claude: Asterisk, cursor: MousePointer2,
  copilot: Bot, opencode: CodeXml, qoder: Hexagon, grok: Orbit,
};

const initials: Record<string, string> = {
  qoderwork: "QD", qodercli: "QC", qodercli_cn: "CN", qwenwork: "QW", qwencode: "QE",
  deepseek_harness: "DS", doubaowork: "DB", "grok-bot": "GB", "workbuddy-ai": "AI",
};

/** Supplemental cue only. Keep the full tool name beside it and in the accessible label. */
export function ToolMark({ spec }: { spec: CardSpec }) {
  const Glyph = symbols[spec.id];
  return (
    <span className="tool-mark" aria-hidden="true" style={{ "--tool-color": rgba(spec.tint) } as CSSProperties}>
      {Glyph ? <Glyph size={14} strokeWidth={2.4} /> : initials[spec.id] ?? spec.id.slice(0, 2).toUpperCase()}
    </span>
  );
}
