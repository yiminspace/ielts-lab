import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const NAMED_CSS_COLORS = new Set([
  "aliceblue", "antiquewhite", "aqua", "aquamarine", "azure", "beige", "bisque",
  "black", "blanchedalmond", "blue", "blueviolet", "brown", "burlywood",
  "cadetblue", "chartreuse", "chocolate", "coral", "cornflowerblue", "cornsilk",
  "crimson", "cyan", "darkblue", "darkcyan", "darkgoldenrod", "darkgray",
  "darkgreen", "darkgrey", "darkkhaki", "darkmagenta", "darkolivegreen",
  "darkorange", "darkorchid", "darkred", "darksalmon", "darkseagreen",
  "darkslateblue", "darkslategray", "darkslategrey", "darkturquoise",
  "darkviolet", "deeppink", "deepskyblue", "dimgray", "dimgrey", "dodgerblue",
  "firebrick", "floralwhite", "forestgreen", "fuchsia", "gainsboro",
  "ghostwhite", "gold", "goldenrod", "gray", "green", "greenyellow", "grey",
  "honeydew", "hotpink", "indianred", "indigo", "ivory", "khaki", "lavender",
  "lavenderblush", "lawngreen", "lemonchiffon", "lightblue", "lightcoral",
  "lightcyan", "lightgoldenrodyellow", "lightgray", "lightgreen", "lightgrey",
  "lightpink", "lightsalmon", "lightseagreen", "lightskyblue", "lightslategray",
  "lightslategrey", "lightsteelblue", "lightyellow", "lime", "limegreen",
  "linen", "magenta", "maroon", "mediumaquamarine", "mediumblue",
  "mediumorchid", "mediumpurple", "mediumseagreen", "mediumslateblue",
  "mediumspringgreen", "mediumturquoise", "mediumvioletred", "midnightblue",
  "mintcream", "mistyrose", "moccasin", "navajowhite", "navy", "oldlace",
  "olive", "olivedrab", "orange", "orangered", "orchid", "palegoldenrod",
  "palegreen", "paleturquoise", "palevioletred", "papayawhip", "peachpuff",
  "peru", "pink", "plum", "powderblue", "purple", "rebeccapurple", "red",
  "rosybrown", "royalblue", "saddlebrown", "salmon", "sandybrown", "seagreen",
  "seashell", "sienna", "silver", "skyblue", "slateblue", "slategray",
  "slategrey", "snow", "springgreen", "steelblue", "tan", "teal", "thistle",
  "tomato", "turquoise", "violet", "wheat", "white", "whitesmoke", "yellow",
  "yellowgreen",
]);

const COLOR_FUNC_RE =
  /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|light-dark)\s*\(|\bcolor\s*\(\s*(?:from\b|srgb(?:-linear)?\b|display-p3\b|a98-rgb\b|prophoto-rgb\b|rec2020\b|xyz(?:-d50|-d65)?\b)/gi;
const HEX_COLOR_RE = /(?<!&)#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const CSS_COLOR_PROP_RE =
  /^(?:--[\w-]+|color|background(?:-color|-image)?|border(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?(?:-color)?|outline(?:-color)?|fill|stroke|caret-color|accent-color|text-decoration-color|box-shadow|text-shadow|column-rule-color|-webkit-text-fill-color)$/i;
const JS_COLOR_PROP_RE =
  /^(?:--[\w-]+|color|background(?:Color|Image)?|border(?:(?:Top|Right|Bottom|Left|Inline|Block)(?:Start|End)?)?(?:Color)?|outline(?:Color)?|fill|stroke|caretColor|accentColor|textDecorationColor|boxShadow|textShadow|columnRuleColor|[Ww]ebkitTextFillColor|stopColor|floodColor|lightingColor)$/;

function scriptKindForFile(filename = "") {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (lower.endsWith(".ts") || lower.endsWith(".mts") || lower.endsWith(".cts")) return ts.ScriptKind.TS;
  if (lower.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) return ts.ScriptKind.JS;
  return ts.ScriptKind.TSX;
}

function buildLineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function lineNumberAt(lineStarts, index) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function stripCssComments(source) {
  let out = "";
  let i = 0;
  let quote = null;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        out += source[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      if (i + 1 < source.length) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function stripScriptComments(source, filename = "file.tsx") {
  const sf = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, scriptKindForFile(filename));
  const ranges = [];

  function scanTrivia(start, end) {
    let i = start;
    while (i < end) {
      if (source[i] === "/" && source[i + 1] === "/") {
        const cStart = i;
        i += 2;
        while (i < end && source[i] !== "\n") i += 1;
        ranges.push([cStart, i]);
      } else if (source[i] === "/" && source[i + 1] === "*") {
        const cStart = i;
        i += 2;
        while (i < end && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
        if (i + 1 < end) i += 2;
        ranges.push([cStart, i]);
      } else {
        i += 1;
      }
    }
  }

  function visit(node) {
    const children = node.getChildren(sf);
    if (children.length === 0) {
      const start = node.getStart(sf);
      if (start > node.pos) scanTrivia(node.pos, start);
      return;
    }
    for (const child of children) visit(child);
  }

  visit(sf);
  if (ranges.length === 0) return source;

  let out = "";
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) out += source.slice(cursor, start);
    out += source.slice(start, end).replace(/[^\n]/g, " ");
    cursor = end;
  }
  if (cursor < source.length) out += source.slice(cursor);
  return out;
}

export function stripComments(source, isCss, filename) {
  return isCss ? stripCssComments(source) : stripScriptComments(source, filename);
}

function stripUrls(value) {
  return value.replace(/\burl\([^)]*\)/gi, " ");
}

function stripCssStrings(value) {
  return value.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, " ");
}

function findNamedColorsInValue(value) {
  const cleaned = stripCssStrings(stripUrls(value))
    .replace(/--[\w-]+/g, " ")
    .replace(/\bcolor-mix\s*\(/gi, " ");
  const tokens = cleaned.match(/(?<![-\w])[a-z]+(?![-\w(])/gi) ?? [];
  return tokens.filter((tok) => NAMED_CSS_COLORS.has(tok.toLowerCase()));
}

function iterCssDeclarations(stripped) {
  const decls = [];
  let lineNo = 1;
  let segStart = 0;
  let segLine = 1;
  let parenDepth = 0;
  let quote = null;

  for (let i = 0; i <= stripped.length; i += 1) {
    const ch = stripped[i];
    if (quote) {
      if (ch === "\\" && i + 1 < stripped.length) {
        if (stripped[i + 1] === "\n") lineNo += 1;
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      if (ch === "\n") lineNo += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(") parenDepth += 1;
    else if (ch === ")" && parenDepth > 0) parenDepth -= 1;

    const isBoundary =
      i === stripped.length ||
      (parenDepth === 0 && (ch === ";" || ch === "{" || ch === "}"));
    if (isBoundary) {
      if (ch !== "{") {
        const raw = stripped.slice(segStart, i);
        const leadingWs = raw.match(/^\s*/)?.[0] ?? "";
        const startLine = segLine + (leadingWs.match(/\n/g)?.length ?? 0);
        const trimmed = raw.trim();
        const colon = trimmed.indexOf(":");
        if (colon !== -1 && !trimmed.startsWith("@")) {
          const prop = trimmed.slice(0, colon).trim();
          if (/^(?:--[\w-]+|-?[a-z][\w-]*)$/i.test(prop)) {
            const val = trimmed.slice(colon + 1);
            decls.push({ prop, val, lineNo: startLine });
          }
        }
      }
      segStart = i + 1;
      segLine = lineNo + (ch === "\n" ? 1 : 0);
    }
    if (ch === "\n") lineNo += 1;
  }
  return decls;
}

function collectStyleStringLiterals(expr, sf, lineStarts, out) {
  if (!expr) return;
  if (ts.isJsxExpression(expr)) {
    collectStyleStringLiterals(expr.expression, sf, lineStarts, out);
    return;
  }
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    out.push({ val: expr.text, lineNo: lineNumberAt(lineStarts, expr.getStart(sf)) });
    return;
  }
  if (ts.isTemplateExpression(expr)) {
    if (expr.head.text) {
      out.push({ val: expr.head.text, lineNo: lineNumberAt(lineStarts, expr.head.getStart(sf)) });
    }
    for (const span of expr.templateSpans) {
      collectStyleStringLiterals(span.expression, sf, lineStarts, out);
      if (span.literal.text) {
        out.push({ val: span.literal.text, lineNo: lineNumberAt(lineStarts, span.literal.getStart(sf)) });
      }
    }
    return;
  }
  if (ts.isConditionalExpression(expr)) {
    collectStyleStringLiterals(expr.whenTrue, sf, lineStarts, out);
    collectStyleStringLiterals(expr.whenFalse, sf, lineStarts, out);
    return;
  }
  if (ts.isBinaryExpression(expr)) {
    const op = expr.operatorToken.kind;
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.PlusToken) {
      collectStyleStringLiterals(expr.left, sf, lineStarts, out);
      collectStyleStringLiterals(expr.right, sf, lineStarts, out);
    } else if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
      collectStyleStringLiterals(expr.right, sf, lineStarts, out);
    }
    return;
  }
  if (
    ts.isParenthesizedExpression(expr) ||
    ts.isAsExpression(expr) ||
    ts.isSatisfiesExpression(expr) ||
    ts.isNonNullExpression(expr) ||
    ts.isTypeAssertionExpression(expr)
  ) {
    collectStyleStringLiterals(expr.expression, sf, lineStarts, out);
  }
}

function getPropertyNameText(name) {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) {
    return name.text;
  }
  return null;
}

function checkScriptColorLiterals(source, filename, lineStarts) {
  const sf = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, scriptKindForFile(filename));
  const errors = [];

  function checkValueExpr(expr) {
    const literals = [];
    collectStyleStringLiterals(expr, sf, lineStarts, literals);
    for (const { val, lineNo } of literals) {
      if (HEX_COLOR_RE.test(stripUrls(val))) {
        errors.push(`${filename}:${lineNo}: literal hex color '${val}' forbidden in component style`);
      }
      for (const named of findNamedColorsInValue(val)) {
        errors.push(`${filename}:${lineNo}: literal named color '${named}' forbidden in component style`);
      }
    }
  }

  function visit(node) {
    if (ts.isJsxAttribute(node) && node.initializer) {
      const attrName = ts.isIdentifier(node.name) ? node.name.text : node.name.getText(sf);
      if (JS_COLOR_PROP_RE.test(attrName)) {
        checkValueExpr(node.initializer);
      }
    } else if (ts.isPropertyAssignment(node)) {
      const propName = getPropertyNameText(node.name);
      if (propName && JS_COLOR_PROP_RE.test(propName)) {
        checkValueExpr(node.initializer);
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "setProperty" &&
      node.arguments.length >= 2
    ) {
      const propArg = node.arguments[0];
      if (
        (ts.isStringLiteral(propArg) || ts.isNoSubstitutionTemplateLiteral(propArg)) &&
        CSS_COLOR_PROP_RE.test(propArg.text)
      ) {
        checkValueExpr(node.arguments[1]);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return errors;
}

export function checkDesignTokens(source, filename) {
  const isCss = filename.endsWith(".css");
  const stripped = stripComments(source, isCss, filename);
  const lineStarts = buildLineStarts(stripped);
  const errors = [];

  for (const match of stripped.matchAll(COLOR_FUNC_RE)) {
    const lineNo = lineNumberAt(lineStarts, match.index ?? 0);
    errors.push(`${filename}:${lineNo}: literal color function forbidden (use Voyage CSS design tokens)`);
  }

  if (isCss) {
    for (const { prop, val, lineNo } of iterCssDeclarations(stripped)) {
      if (HEX_COLOR_RE.test(stripUrls(val))) {
        errors.push(`${filename}:${lineNo}: literal hex color forbidden in CSS declaration '${prop}'`);
      }
      if (CSS_COLOR_PROP_RE.test(prop)) {
        for (const named of findNamedColorsInValue(val)) {
          errors.push(`${filename}:${lineNo}: literal named color '${named}' forbidden in '${prop}'`);
        }
      }
    }
  } else {
    errors.push(...checkScriptColorLiterals(source, filename, lineStarts));
  }

  return errors;
}

export function collectDefinedCssVars(files, externalCssFiles = []) {
  const defined = new Set();
  for (const cssFile of externalCssFiles) {
    if (!fs.existsSync(cssFile)) continue;
    const stripped = stripComments(fs.readFileSync(cssFile, "utf8"), true, cssFile);
    for (const match of stripped.matchAll(/(--[\w-]+)\s*:/g)) {
      defined.add(match[1]);
    }
  }
  for (const file of files) {
    const isCss = file.endsWith(".css");
    const stripped = stripComments(fs.readFileSync(file, "utf8"), isCss, file);
    if (isCss) {
      for (const match of stripped.matchAll(/(--[\w-]+)\s*:/g)) {
        defined.add(match[1]);
      }
    } else {
      for (const match of stripped.matchAll(
        /(?:["'`](--[\w-]+)["'`]\s*:|setProperty\(\s*["'`](--[\w-]+)["'`])/g,
      )) {
        defined.add(match[1] || match[2]);
      }
    }
  }
  return defined;
}

export function checkUndefinedCssVars(source, filename, definedVars) {
  const isCss = filename.endsWith(".css");
  const stripped = stripComments(source, isCss, filename);
  const lineStarts = buildLineStarts(stripped);
  const errors = [];
  for (const match of stripped.matchAll(/var\(\s*(--[\w-]+)/g)) {
    const varName = match[1];
    if (!definedVars.has(varName)) {
      const lineNo = lineNumberAt(lineStarts, match.index ?? 0);
      errors.push(`${filename}:${lineNo}: undefined CSS variable '${varName}'`);
    }
  }
  return errors;
}

function walkSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (/\.(css|ts|tsx|mjs|js)$/.test(entry.name) && !/\.test\.|\.spec\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out.sort();
}

function resolveVoyageCssFiles(repoRoot) {
  const voyageDir = path.join(repoRoot, "node_modules/@yiminlab/voyage");
  const files = ["tokens.css", "voyage.css"].map((f) => path.join(voyageDir, f));
  for (const file of files) {
    if (!fs.existsSync(file)) {
      throw new Error(`Missing Voyage stylesheet required for CSS variable verification: ${file}`);
    }
  }
  return files;
}

export function runAll(srcDir, repoRoot) {
  const files = walkSourceFiles(srcDir);
  const voyageCss = resolveVoyageCssFiles(repoRoot);
  const definedVars = collectDefinedCssVars(files, voyageCss);
  const errors = [];

  for (const file of files) {
    const rel = path.relative(path.dirname(srcDir), file);
    const source = fs.readFileSync(file, "utf8");
    errors.push(...checkDesignTokens(source, rel));
    errors.push(...checkUndefinedCssVars(source, rel, definedVars));
  }
  return errors;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const webRoot = path.resolve(scriptDir, "..");
  const repoRoot = path.resolve(webRoot, "../..");
  const srcDir = path.join(webRoot, "src");
  const errors = runAll(srcDir, repoRoot);
  if (errors.length > 0) {
    console.error("Frontend invariant violations:\n" + errors.map((e) => `  - ${e}`).join("\n"));
    process.exit(1);
  }
}
