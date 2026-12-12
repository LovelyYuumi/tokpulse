export type Scheme = "light" | "dark";
export type Motion = "still" | "gentle" | "vivid";
type Hex = `#${string}`;
export type Palette = readonly [base: Hex, accent: Hex, secondary: Hex, highlight: Hex];
type Particle = "star" | "ember" | "snow" | "petal" | "dash" | "drop" | "bubble" | "glyph" | "leaf";
interface ThemeDefinition {
  id: string;
  dark: Palette;
  light: Palette;
  particle: Particle;
}

// Keep ids stable: all three webviews persist the same selection.
export const themes = [
  { id: "classic", particle: "star", dark: ["#101722", "#46dfc5", "#82baff", "#b59bfd"], light: ["#eceef2", "#067269", "#316bc3", "#8054ba"] },
  { id: "prism", particle: "star", dark: ["#0d0a1d", "#bd9aff", "#ff85ed", "#74e6ff"], light: ["#f3edff", "#7341bc", "#b63894", "#0879a3"] },
  { id: "aurora", particle: "snow", dark: ["#051722", "#69f3cf", "#4fbfff", "#bb91ff"], light: ["#e7faf6", "#007566", "#1572be", "#7752c4"] },
  { id: "solar", particle: "ember", dark: ["#1a0d0a", "#ffd275", "#ff782f", "#ff4959"], light: ["#fff4db", "#965000", "#c54a13", "#b81942"] },
  { id: "sakura", particle: "petal", dark: ["#200f23", "#ffafd5", "#ff74ab", "#bdacff"], light: ["#ffedf2", "#aa315e", "#be476d", "#8652ad"] },
  { id: "synth", particle: "dash", dark: ["#100b26", "#ff88cd", "#8e72ff", "#5ceaff"], light: ["#fff0fb", "#b02076", "#7147b2", "#007891"] },
  { id: "orbit", particle: "star", dark: ["#070e24", "#92c8ff", "#9778ff", "#ffad8c"], light: ["#edf2ff", "#2c57ad", "#703cbd", "#b64930"] },
  { id: "abyss", particle: "bubble", dark: ["#021524", "#50e6fa", "#387fff", "#f68fff"], light: ["#def6fe", "#046889", "#3955c6", "#af3599"] },
  { id: "matrix", particle: "glyph", dark: ["#05150f", "#70fa9b", "#18bd79", "#bcff5b"], light: ["#e8f8e9", "#076f37", "#008267", "#598000"] },
  { id: "ink", particle: "leaf", dark: ["#0b191d", "#a6e7d4", "#5ab5b1", "#ffb580"], light: ["#f4f4e8", "#255f59", "#548a86", "#bc4936"] },
  { id: "storm", particle: "drop", dark: ["#101127", "#b6b4ff", "#777dff", "#6fe4ff"], light: ["#edf0ff", "#5145b7", "#4867cd", "#00769a"] },
  { id: "wave", particle: "dash", dark: ["#1b0b20", "#ff9e85", "#ed55d4", "#68eaff"], light: ["#fff1eb", "#ad3c24", "#ab3885", "#147392"] },
] as const satisfies readonly ThemeDefinition[];

export type Theme = typeof themes[number];
export type ThemeId = Theme["id"];

export function findTheme(value: unknown): Theme {
  return themes.find((theme) => theme.id === value) ?? themes[0];
}

export function motionMode(value: unknown): Motion {
  return value === "still" || value === "gentle" ? value : "vivid";
}

export function effectiveMotion(mode: Motion, reduced: boolean, lite: boolean): Motion {
  return reduced || lite ? "still" : mode;
}

function rgb(hex: string) {
  return [1, 3, 5].map((pos) => parseInt(hex.slice(pos, pos + 2), 16));
}

export function blend(base: string, tint: string, weight: number) {
  const to = rgb(tint);
  return "#" + rgb(base).map((v, i) => Math.round(v + (to[i] - v) * weight).toString(16).padStart(2, "0")).join("");
}

/** Hex output also works in canvas posters, which cannot resolve CSS variables or color-mix. */
export function themeTokens(theme: Theme, scheme: Scheme): Record<string, string> {
  if (theme.id === "classic") return {};
  const [base, accent, secondary, highlight] = theme[scheme];
  const dark = scheme === "dark";
  const white = "#ffffff";
  const fg = dark ? white : "#10131e";
  const panel = dark ? blend(blend(base, accent, .075), white, .026) : blend(base, white, .78);
  const inset = dark ? blend(base, accent, .036) : blend(base, white, .27);
  const color = (amount: number) => accent + amount.toString(16).padStart(2, "0");
  return {
    "--bg-root": base, "--bg-rail": blend(base, panel, .45), "--bg-panel": panel, "--bg-panel-inset": inset,
    "--bg-elevated": dark ? blend(panel, white, .04) : white, "--bg-panel-hover": blend(panel, accent, .08),
    "--bg-gradient": `radial-gradient(ellipse at 65% 0%, ${secondary}26, transparent 58%), ${base}`,
    "--bg-glass": inset, "--bg-glass-head": panel, "--surface-elevated": panel, "--select-bg": panel,
    "--text-primary": blend(fg, accent, .09), "--text-secondary": blend(fg, panel, dark ? .21 : .25),
    "--text-tertiary": blend(fg, panel, dark ? .39 : .34),
    "--accent": accent, "--accent-soft": color(dark ? 38 : 23), "--accent-border": color(107),
    "--border-subtle": color(dark ? 42 : 34), "--border-strong": color(76), "--surface-border": color(49),
    "--fx-second": secondary, "--fx-third": highlight, "--fx-panel-rgb": rgb(panel).join(" "),
    "--fx-ramp": `linear-gradient(105deg, ${accent}, ${secondary} 54%, ${highlight})`,
    "--instrument-surface": `radial-gradient(ellipse at 0 0, ${color(38)}, transparent 56%), linear-gradient(118deg, transparent 53%, ${secondary}14), ${panel}`,
    "--report-blue": highlight, "--report-violet": secondary,
  };
}
