import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(root, "src");
const englishTable =
  process.env.TOKPULSE_EN_STRINGS || path.join(root, "localization", "en.lproj", "Localizable.strings");
const CJK = /[\u4e00-\u9fff]/;

function unescape(text) {
  return text.replace(/\\(.)/g, (_m, c) => (c === "n" ? "\n" : c === "t" ? "\t" : c));
}

function loadStrings(file) {
  const table = new Set();
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = /^\s*"((?:[^"\\]|\\.)*)"\s*=\s*"(?:[^"\\]|\\.)*";\s*$/.exec(line);
    if (m) table.add(unescape(m[1]));
  }
  return table;
}

function placeholderCount(key) {
  const text = key.replaceAll("%%", "");
  const sequential = (text.match(/%@/g) ?? []).length;
  const positional = [...text.matchAll(/%(\d+)\$@/g)].map((m) => Number(m[1]));
  return Math.max(sequential, ...positional, 0);
}

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [full] : [];
  });
}

const english = loadStrings(englishTable);
const problems = [];
const usedKeys = new Set();

for (const file of sourceFiles(srcDir)) {
  const text = fs.readFileSync(file, "utf8");
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const lines = text.split("\n");
  const wrapped = new Set();
  const where = (node) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    return { label: `${path.relative(root, file)}:${line + 1}`, line };
  };
  const ignored = (node) => {
    const start = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    const end = sf.getLineAndCharacterOfPosition(node.getEnd()).line;
    return lines.slice(start, end + 1).some((line) => line.includes("l10n-ignore"));
  };

  const literalKeys = (node) => {
    if (ts.isParenthesizedExpression(node)) return literalKeys(node.expression);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node];
    if (ts.isConditionalExpression(node)) {
      const a = literalKeys(node.whenTrue);
      const b = literalKeys(node.whenFalse);
      return a && b ? [...a, ...b] : null;
    }
    return null;
  };

  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "L") {
      const [first, ...rest] = node.arguments;
      if (first && ts.isTemplateExpression(first)) {
        problems.push(`${where(first).label}: L() key must not use interpolation; pass %@ args`);
      }
      const keys = first ? literalKeys(first) : null;
      const spread = rest.some((arg) => ts.isSpreadElement(arg));
      for (const literal of keys ?? []) {
        wrapped.add(literal);
        const key = literal.text;
        usedKeys.add(key);
        if (!english.has(key)) problems.push(`${where(literal).label}: Missing key in en.lproj: 「${key}」`);
        if (!spread && placeholderCount(key) !== rest.length) {
          problems.push(
            `${where(literal).label}: 「${key}」 expects ${placeholderCount(key)} args, got ${rest.length}`,
          );
        }
      }
    }
    const isText =
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node);
    if (isText && !wrapped.has(node) && CJK.test(node.text ?? node.getText(sf)) && !ignored(node)) {
      const snippet = node.getText(sf).trim().slice(0, 60);
      problems.push(`${where(node).label}: Unwrapped CJK string: ${snippet}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

if (problems.length) {
  console.error(`i18n check failed (${problems.length}):\n` + problems.join("\n"));
  process.exit(1);
}
console.log(`i18n ok: ${usedKeys.size} keys`);
