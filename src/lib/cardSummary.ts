import type { CardSpec } from "../cards/spec.ts";
import type { HudToolEntry } from "../hud/hudMetrics.ts";
import { cardTokens } from "./cardOrder.ts";
import { getRange, type RangeKey, type Usage, type TokenUsageRange } from "./types.ts";

// Account readings can include this machine's logs and must stay outside the local sum.
const ACCOUNT_TOKEN_CARDS = new Set(["cursor", "zai", "grok-bot"]);

export function summarizeCards(ordered: CardSpec[], usage: Usage | null, range: RangeKey, tools: HudToolEntry[]) {
  const metrics = new Map(tools.map((tool) => [tool.id, tool]));
  const cards = ordered.map((spec) => {
    const tokens = usage ? cardTokens(spec.id, usage, range) : 0;
    const rangeCost = getRange<TokenUsageRange>(usage?.[spec.id.replace(/-/g, "_")]?.ranges, range, {}).cost_cny;
    const origins = spec.id === "gemini" ? usage?.gemini?.ranges?.[range]?.origins : null;
    return {
      spec,
      geminiSource: spec.id !== "gemini" ? undefined : origins?.length !== 1 ? "AG / Gemini CLI" :
        origins[0] === "antigravity" ? "Antigravity" : "Gemini CLI",
      appMessages: spec.id === "gemini_app" ? usage?.gemini_app?.ranges?.[range] : undefined,
      cny: rangeCost && rangeCost > 0 && Number.isFinite(rangeCost) ? rangeCost : 0,
      tokens: Number.isFinite(tokens) ? Math.max(0, tokens) : 0,
      account: ACCOUNT_TOKEN_CARDS.has(spec.id),
      metric: metrics.get(spec.id),
    };
  });
  let localTokens = 0;
  let accountTokens = 0;
  let cost = 0;
  let costCny = 0;
  for (const card of cards) {
    if (card.account) accountTokens += card.tokens;
    else localTokens += card.tokens;
    cost += card.metric?.todayCost ?? 0;
    if (!card.account) costCny += card.cny;
  }
  return { cards, localTokens, accountTokens, cost, costCny };
}

export type CardSummary = ReturnType<typeof summarizeCards>;

export function tokenShares({ cards, localTokens, accountTokens }: CardSummary) {
  const accountOnly = !localTokens && accountTokens > 0;
  const total = accountOnly ? accountTokens : localTokens;
  const ranked = cards.filter((card) => card.account === accountOnly && card.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
  const slices: { spec: CardSpec | null; tokens: number }[] = ranked.slice(0, 4);
  if (ranked.length > 4) {
    slices[3] = { spec: null, tokens: ranked.slice(3).reduce((sum, card) => sum + card.tokens, 0) };
  }
  let offset = 0;
  const segments = slices.map(({ spec, tokens }) => {
    const share = tokens / total * 100;
    const segment = { spec, tokens, share, offset };
    offset += share;
    return segment;
  });
  return { accountOnly, total, segments };
}
