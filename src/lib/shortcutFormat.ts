export function guessIsMac(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform);
}

const MAC_MODIFIERS: Record<string, string> = {
  commandorcontrol: "⌘",
  cmdorctrl: "⌘",
  command: "⌘",
  cmd: "⌘",
  super: "⌘",
  meta: "⌘",
  control: "⌃",
  ctrl: "⌃",
  shift: "⇧",
  alt: "⌥",
  option: "⌥",
};

const WIN_MODIFIERS: Record<string, string> = {
  commandorcontrol: "Ctrl",
  cmdorctrl: "Ctrl",
  command: "Win",
  cmd: "Win",
  super: "Win",
  meta: "Win",
  control: "Ctrl",
  ctrl: "Ctrl",
  shift: "Shift",
  alt: "Alt",
  option: "Alt",
};

export function formatShortcutLabel(shortcut: string | null | undefined, isMac: boolean): string {
  const trimmed = (shortcut ?? "").trim();
  if (!trimmed) return "";

  const parts = trimmed
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return "";

  const modMap = isMac ? MAC_MODIFIERS : WIN_MODIFIERS;
  const formatted = parts.map((token) => {
    const mapped = modMap[token.toLowerCase()];
    if (mapped) return mapped;
    return token.length === 1 ? token.toUpperCase() : token;
  });

  return formatted.join(isMac ? "" : "+");
}

export function withShortcutTooltip(base: string, shortcutLabel?: string): string {
  const sc = (shortcutLabel ?? "").trim();
  if (!sc) return base;
  const tagged = base.startsWith("TokPulse")
    ? `TokPulse (${sc})${base.slice("TokPulse".length)}`
    : `${base} (${sc})`;
  return tagged.length <= 127 ? tagged : base;
}
