import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  stripComments,
  checkDesignTokens,
  checkUndefinedCssVars,
  runAll,
} from "../apps/web/scripts/check-invariants.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("stripComments handles regex quotes, JSX apostrophes, URLs, and template comments in TSX/JS", () => {
  const source = [
    `const sanitize = (s: string) => s.replace(/[\\\\/:*?"<>|]/g, "_");`,
    `const url = "https://example.com/a//b"; // trailing #fff rgb(0, 0, 0)`,
    `const view = <p>Don't break {/* var(--missing) #123456 */}</p>;`,
    "const tpl = `prefix ${/* #abcdef */ 1} suffix`;",
    `// comment after regex with #fff and var(--undefined-token)`,
    `const ok = { color: "var(--fg)" };`,
  ].join("\n");

  const stripped = stripComments(source, false, "sample.tsx");
  assert.equal(stripped.split("\n").length, source.split("\n").length);
  assert.ok(stripped.includes(`"https://example.com/a//b"`));
  assert.ok(stripped.includes("Don't break"));
  assert.ok(!stripped.includes("#fff"));
  assert.ok(!stripped.includes("rgb(0, 0, 0)"));
  assert.ok(!stripped.includes("var(--missing)"));
  assert.ok(!stripped.includes("#abcdef"));
  assert.ok(!stripped.includes("var(--undefined-token)"));

  assert.deepEqual(checkDesignTokens(source, "sample.tsx"), []);
  assert.deepEqual(checkUndefinedCssVars(source, "sample.tsx", new Set(["--fg"])), []);
});

test("stripComments cleanly strips comments after regexes in StudyWorkspace.tsx and study.mjs", () => {
  const workspaceSrc = fs.readFileSync(
    path.join(REPO_ROOT, "apps/web/src/components/StudyWorkspace.tsx"),
    "utf8",
  );
  const strippedWorkspace = stripComments(workspaceSrc, false, "StudyWorkspace.tsx");
  assert.ok(!strippedWorkspace.includes("// "));

  const studySrc = fs.readFileSync(path.join(REPO_ROOT, "apps/web/src/lib/study.mjs"), "utf8");
  const strippedStudy = stripComments(studySrc, false, "study.mjs");
  assert.ok(!strippedStudy.includes("// "));
});

test("checkDesignTokens catches dynamic, multiline, and expanded JSX/TS style color literals", () => {
  const badTsx = [
    `export function Demo({ active, theme }: { active: boolean; theme: string }) {`,
    `  return (`,
    `    <svg`,
    `      fill={'#fff'}`,
    `      stroke={active ? "red" : "none"}`,
    `      style={{`,
    `        color: active ? "#fff" : "#000",`,
    `        border: "1px solid #fff",`,
    `        boxShadow: "0 2px 8px black",`,
    `        WebkitTextFillColor: "#112233",`,
    `        "--custom": "#445566",`,
    `        backgroundColor: theme === "black" ? "var(--bg)" : "var(--bg1)",`,
    `      }}`,
    `    />`,
    `  );`,
    `}`,
  ].join("\n");

  const errors = checkDesignTokens(badTsx, "Demo.tsx");
  assert.ok(errors.some((e) => e.includes(":4:") && e.includes("#fff")));
  assert.ok(errors.some((e) => e.includes(":5:") && e.includes("'red'")));
  assert.ok(errors.some((e) => e.includes(":7:") && e.includes("#fff")));
  assert.ok(errors.some((e) => e.includes(":7:") && e.includes("#000")));
  assert.ok(errors.some((e) => e.includes(":8:") && e.includes("#fff")));
  assert.ok(errors.some((e) => e.includes(":9:") && e.includes("'black'")));
  assert.ok(errors.some((e) => e.includes(":10:") && e.includes("#112233")));
  assert.ok(errors.some((e) => e.includes(":11:") && e.includes("#445566")));
  assert.ok(!errors.some((e) => e.includes(":12:")), `unexpected error on condition line: ${errors.join("; ")}`);
});

test("checkDesignTokens handles CSS Color 4 color() and avoids false positives in custom properties", () => {
  const validCss = [
    `:root {`,
    `  --font: "Arial Black", sans-serif;`,
    `  --contrast: black-on-white;`,
    `  --angle: tan(45deg);`,
    `  --accent-mix: color-mix(in srgb, var(--ok) 36%, var(--bg1));`,
    `}`,
  ].join("\n");
  assert.deepEqual(checkDesignTokens(validCss, "valid.css"), []);

  const invalidCss = [
    `.a { color: color(srgb 1 0 0); }`,
    `.b { background: color(display-p3 1 0.5 0); }`,
    `.c { border: 1px solid black; }`,
  ].join("\n");
  const cssErrors = checkDesignTokens(invalidCss, "invalid.css");
  assert.equal(cssErrors.length, 3);
  assert.ok(cssErrors[0].includes(":1:"));
  assert.ok(cssErrors[1].includes(":2:"));
  assert.ok(cssErrors[2].includes(":3:") && cssErrors[2].includes("'black'"));

  const validJs = `const x = helper.color(123);`;
  assert.deepEqual(checkDesignTokens(validJs, "helper.ts"), []);
});

test("checkUndefinedCssVars catches multiline var(...) references with accurate line numbers", () => {
  const css = [
    `.card {`,
    `  color: var(--defined-ok);`,
    `  background: var(`,
    `    --missing-multiline`,
    `  );`,
    `}`,
  ].join("\n");

  const errors = checkUndefinedCssVars(css, "card.css", new Set(["--defined-ok"]));
  assert.deepEqual(errors, ["card.css:3: undefined CSS variable '--missing-multiline'"]);
});

test("runAll passes on apps/web/src", () => {
  const errors = runAll(path.join(REPO_ROOT, "apps/web/src"), REPO_ROOT);
  assert.deepEqual(errors, []);
});
