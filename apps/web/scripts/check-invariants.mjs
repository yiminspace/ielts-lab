import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

const COLOR_FUNC_RE = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|light-dark)\s*\(/i;
const HEX_COLOR_RE = /(?<!&)#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const CSS_COLOR_PROP_RE = /^(?:--[\w-]+|color|background(?:-color|-image)?|border(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?(?:-color)?|outline(?:-color)?|fill|stroke|caret-color|accent-color|text-decoration-color|box-shadow|text-shadow|column-rule-color|-webkit-text-fill-color)$/i;
const JSX_COLOR_STYLE_RE = /\b(?:color|background|backgroundColor|borderColor|borderTopColor|borderRightColor|borderBottomColor|borderLeftColor|outlineColor|fill|stroke|caretColor|accentColor|textDecorationColor)\s*[:=]\s*["'`]([^"'`]+)["'`]/g;

export function stripComments(source, isCss) {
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
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        out += source[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      i += 2;
      continue;
    }
    if (!isCss && ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || (!isCss && ch === "`")) {
      quote = ch;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function stripUrls(value) {
  return value.replace(/\burl\([^)]*\)/gi, " ");
}

function findNamedColorsInValue(value) {
  const cleaned = stripUrls(value)
    .replace(/--[\w-]+/g, " ")
    .replace(/color-mix\(/gi, " ");
  const tokens = cleaned.match(/\b[a-z]+\b/gi) ?? [];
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

export function checkDesignTokens(source, filename) {
  const isCss = filename.endsWith(".css");
  const stripped = stripComments(source, isCss);
  const lines = stripped.split("\n");
  const errors = [];

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    const lineNo = idx + 1;
    if (COLOR_FUNC_RE.test(line)) {
      errors.push(`${filename}:${lineNo}: literal color function forbidden (use Voyage CSS design tokens)`);
    }
    if (!isCss) {
      JSX_COLOR_STYLE_RE.lastIndex = 0;
      let match;
      while ((match = JSX_COLOR_STYLE_RE.exec(line)) !== null) {
        const val = match[1];
        if (HEX_COLOR_RE.test(stripUrls(val))) {
          errors.push(`${filename}:${lineNo}: literal hex color '${val}' forbidden in component style`);
        }
        for (const named of findNamedColorsInValue(val)) {
          errors.push(`${filename}:${lineNo}: literal named color '${named}' forbidden in component style`);
        }
      }
    }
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
  }

  return errors;
}

export function collectDefinedCssVars(files, externalCssFiles = []) {
  const defined = new Set();
  for (const cssFile of externalCssFiles) {
    if (!fs.existsSync(cssFile)) continue;
    const stripped = stripComments(fs.readFileSync(cssFile, "utf8"), true);
    for (const match of stripped.matchAll(/(--[\w-]+)\s*:/g)) {
      defined.add(match[1]);
    }
  }
  for (const file of files) {
    const isCss = file.endsWith(".css");
    const stripped = stripComments(fs.readFileSync(file, "utf8"), isCss);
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
  const stripped = stripComments(source, isCss);
  const lines = stripped.split("\n");
  const errors = [];
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    const lineNo = idx + 1;
    for (const match of line.matchAll(/var\(\s*(--[\w-]+)/g)) {
      const varName = match[1];
      if (!definedVars.has(varName)) {
        errors.push(`${filename}:${lineNo}: undefined CSS variable '${varName}'`);
      }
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
