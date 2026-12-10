// Bilingual localization (Chinese source + English table from localization/en.lproj/Localizable.strings).
import { getPref, invalidatePrefs, onPrefChanged, setPref } from "./prefs";

export type Lang = "zh" | "en";
export type LangSetting = "system" | Lang;

export const LANGUAGE_KEY = "appLanguage";

export function parseStrings(source: string): Record<string, string> {
  const table: Record<string, string> = {};
  let i = 0;
  const n = source.length;
  const readString = (): string | null => {
    if (source[i] !== '"') return null;
    i++;
    let out = "";
    while (i < n && source[i] !== '"') {
      if (source[i] === "\\" && i + 1 < n) {
        const next = source[i + 1];
        out += next === "n" ? "\n" : next === "t" ? "\t" : next;
        i += 2;
      } else {
        out += source[i++];
      }
    }
    i++;
    return out;
  };
  const skip = () => {
    for (;;) {
      while (i < n && /\s/.test(source[i])) i++;
      if (source.startsWith("/*", i)) {
        const end = source.indexOf("*/", i + 2);
        i = end < 0 ? n : end + 2;
      } else if (source.startsWith("//", i)) {
        const end = source.indexOf("\n", i);
        i = end < 0 ? n : end + 1;
      } else return;
    }
  };
  while (i < n) {
    skip();
    const key = readString();
    if (key === null) {
      i++;
      continue;
    }
    skip();
    if (source[i] !== "=") continue;
    i++;
    skip();
    const value = readString();
    if (value !== null) table[key] = value;
    skip();
    if (source[i] === ";") i++;
  }
  return table;
}

const loadEnglish = () => import("../../localization/en.lproj/Localizable.strings?raw");
let englishTable: Record<string, string> | null = null;
let englishPromise: Promise<void> | null = null;

function ensureEnglish(): Promise<void> {
  if (englishTable) return Promise.resolve();
  if (!englishPromise) {
    englishPromise = loadEnglish()
      .then(({ default: source }) => {
        englishTable = parseStrings(source);
      })
      .finally(() => {
        englishPromise = null;
      });
  }
  return englishPromise;
}

let loadedLanguage: Lang | undefined;
export async function prepareLanguage(lang = requestedLanguage()): Promise<void> {
  if (lang === "zh") {
    loadedLanguage = "zh";
    return;
  }
  try {
    await ensureEnglish();
  } catch (err) {
    console.error("TokPulse language load failed", err);
  }
  if (englishTable) loadedLanguage = "en";
}

function resolveSystem(): Lang {
  const preferred = (navigator.languages?.[0] ?? navigator.language ?? "en").toLowerCase();
  return preferred.startsWith("zh") ? "zh" : "en";
}

export function selectedLanguage(): LangSetting {
  const raw = getPref<string | null>(LANGUAGE_KEY, null);
  if (raw && ["system", "zh", "en"].includes(raw)) return raw as LangSetting;
  const all = (navigator.languages ?? [navigator.language]).map((l) => l.toLowerCase());
  return all.some((l) => l.startsWith("zh")) ? "zh" : "system";
}

function requestedLanguage(): Lang {
  const selected = selectedLanguage();
  return selected === "system" ? resolveSystem() : selected;
}

export function currentLanguage(): Lang {
  const requested = requestedLanguage();
  const ready = requested === "zh" || Boolean(englishTable);
  return ready ? requested : loadedLanguage ?? requested;
}

export function updateDocumentLanguage() {
  document.documentElement.lang = currentLanguage() === "zh" ? "zh-Hans" : "en";
}

let languageChange = 0;
export function setLanguage(value: LangSetting) {
  const change = ++languageChange;
  void prepareLanguage(value === "system" ? resolveSystem() : value).then(() => {
    if (change === languageChange) {
      dataPatterns = null;
      setPref(LANGUAGE_KEY, value);
      updateDocumentLanguage();
    }
  });
}

onPrefChanged((key, fromRemote) => {
  if (!fromRemote || (key !== LANGUAGE_KEY && key !== null)) return;
  void prepareLanguage().then(() => {
    dataPatterns = null;
    updateDocumentLanguage();
    invalidatePrefs();
  });
});

export function isChinese(): boolean {
  return currentLanguage() === "zh";
}

function lookup(key: string): string {
  const lang = currentLanguage();
  if (lang === "zh") return key;
  return englishTable?.[key] ?? key;
}

export function format(template: string, args: unknown[]): string {
  const values = args.map((value) => String(value));
  let next = 0;
  return template.replace(/%(%|@|(\d+)\$@)/g, (_match, token: string, position?: string) => {
    if (token === "%") return "%";
    if (token === "@") return values[next++] ?? "";
    const index = Number(position) - 1;
    return values[index] ?? "";
  });
}

export function L(key: string, ...args: unknown[]): string {
  const value = lookup(key);
  return args.length ? format(value, args) : value;
}

let dataPatterns: { key: string; regex: RegExp }[] | null = null;

function patterns() {
  if (dataPatterns) return dataPatterns;
  const result: { key: string; regex: RegExp }[] = [];
  for (const key of Object.keys(englishTable ?? {})) {
    if (!key.includes("%@")) continue;
    const pieces = key.split("%@");
    if (!/[\u4e00-\u9fff]/.test(pieces.join(""))) continue;
    const body = pieces
      .map((piece) => piece.replace(/%%/g, "%").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("(.+?)");
    result.push({ key, regex: new RegExp(`^${body}$`) });
  }
  result.sort((a, b) => b.key.length - a.key.length);
  dataPatterns = result;
  return result;
}

export function data(text: string): string {
  if (!text || currentLanguage() === "zh") return text;
  const exact = lookup(text);
  if (exact !== text) return exact;
  for (const { key, regex } of patterns()) {
    const match = regex.exec(text);
    if (!match) continue;
    const translated = lookup(key);
    if (translated === key) return text;
    return format(translated, match.slice(1).map((arg) => data(arg)));
  }
  return text;
}

export function dataLines(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => data(line.trim()))
    .filter(Boolean)
    .join("\n");
}
