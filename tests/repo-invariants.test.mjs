import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../services/api/index.mjs";
import { userTables as postgresUserTables } from "../services/api/postgres.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const deletedFiles = new Set(
  execFileSync("git", ["ls-files", "--deleted"], {
    cwd: root,
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .filter(Boolean),
);
const trackedFiles = [
  ...new Set(
    execFileSync(
      "git",
      ["ls-files", "--cached", "--others", "--exclude-standard"],
      {
        cwd: root,
        encoding: "utf8",
      },
    )
      .trim()
      .split("\n")
      .filter((rel) => rel && !deletedFiles.has(rel)),
  ),
];

const codeExts = new Set([
  ".mjs",
  ".js",
  ".ts",
  ".tsx",
  ".d.mts",
  ".py",
  ".sh",
  ".sql",
  ".yml",
  ".yaml",
  ".json",
  ".html",
  ".css",
  ".toml",
]);

function walkFiles(dir) {
  return fs.readdir(dir, { withFileTypes: true }).then(async (entries) => {
    const out = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...(await walkFiles(full)));
      else if (entry.isFile()) out.push(full);
    }
    return out;
  });
}

test("git tracked files exclude secrets, local state, user archives, and machine paths", async () => {
  const forbiddenNames =
    /(?:^|\/)(?:\.local|config\.local\.json|runtime\.env|migration\.env|\.runtime-source|data\/(?:整理|media|目录))(?=\/|$)|\.(?:sops|sqlite|sqlite3|db|pem|key)$/;
  for (const rel of trackedFiles) {
    assert.equal(
      forbiddenNames.test(rel),
      false,
      `Forbidden tracked path: ${rel}`,
    );
    if (path.basename(rel).startsWith(".env")) {
      assert.equal(
        path.basename(rel),
        ".env.example",
        `Only .env.example may be tracked: ${rel}`,
      );
    }
  }

  const secretOrPathPattern = new RegExp(
    [
      "-----BEGIN [A-Z ]*" + "PRIVATE KEY-----",
      "AGE-SECRET-" + "KEY-1",
      String.raw`\/Users\/[A-Za-z0-9._-]+`,
      String.raw`\/home\/[A-Za-z0-9._-]+`,
      String.raw`\/var\/folders\/`,
      String.raw`C:\\Users\\`,
    ].join("|"),
  );
  for (const rel of trackedFiles) {
    if (!codeExts.has(path.extname(rel))) continue;
    if (
      !rel.startsWith("apps/") &&
      !rel.startsWith("services/") &&
      !rel.startsWith("deploy/") &&
      !rel.startsWith("scripts/") &&
      !rel.startsWith("tests/") &&
      !rel.startsWith(".github/")
    ) {
      continue;
    }
    const text = await fs.readFile(path.join(root, rel), "utf8");
    assert.equal(
      secretOrPathPattern.test(text),
      false,
      `Tracked file contains secret or machine absolute path: ${rel}`,
    );
  }

  const gitignore = await fs.readFile(path.join(root, ".gitignore"), "utf8");
  for (const required of [
    ".local/",
    "config.local.json",
    ".env*",
    "!.env.example",
    "**/runtime.env",
    "**/migration.env",
    ".runtime-source/",
  ]) {
    assert.ok(
      gitignore.includes(required),
      `.gitignore must include ${required}`,
    );
  }
});

test("database migrations enforce RLS, reversible scripts, and role table parity", async () => {
  const migrationsDir = path.join(root, "services/api/migrations");
  const names = (await fs.readdir(migrationsDir)).sort();
  const ups = names.filter((n) => n.endsWith(".up.sql"));
  assert.ok(ups.length >= 2, "Expected numbered migrations");

  const sharedCatalogTables = new Set([
    "schema_migrations",
    "schema_migration_events",
    "library_items",
    "library_papers",
  ]);
  const rlsTables = new Set();
  const appTables = new Set();
  let allSql = "";

  ups.forEach((up, idx) => {
    const prefix = String(idx + 1).padStart(3, "0") + "_";
    assert.ok(
      up.startsWith(prefix),
      `Migration ${up} must start with ${prefix}`,
    );
    const down = up.replace(/\.up\.sql$/, ".down.sql");
    assert.ok(names.includes(down), `Missing rollback migration ${down}`);
  });

  for (const up of ups) {
    const sql = await fs.readFile(path.join(migrationsDir, up), "utf8");
    allSql += "\n" + sql;
    for (const match of sql.matchAll(
      /CREATE TABLE(?:\s+IF NOT EXISTS)?\s+([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\);/gi,
    )) {
      const table = match[1];
      const body = match[2];
      if (!sharedCatalogTables.has(table)) appTables.add(table);
      if (/\buser_id\s+uuid\b/i.test(body)) rlsTables.add(table);
    }
    for (const match of sql.matchAll(
      /CREATE TABLE(?:\s+IF NOT EXISTS)?\s+([a-z_][a-z0-9_]*)\s*\(LIKE\s+([a-z_][a-z0-9_]*)/gi,
    )) {
      const [, table, base] = match;
      if (!sharedCatalogTables.has(table)) appTables.add(table);
      if (rlsTables.has(base)) rlsTables.add(table);
    }
  }

  for (const table of rlsTables) {
    const arrayStyle =
      allSql.includes(`'${table}'`) &&
      /ALTER TABLE %I ENABLE ROW LEVEL SECURITY/.test(allSql) &&
      /ALTER TABLE %I FORCE ROW LEVEL SECURITY/.test(allSql) &&
      /CREATE POLICY user_isolation ON %I/.test(allSql);
    const directStyle =
      new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`, "i").test(
        allSql,
      ) &&
      new RegExp(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`, "i").test(
        allSql,
      ) &&
      new RegExp(`CREATE POLICY user_isolation ON ${table}`, "i").test(allSql);
    assert.ok(
      arrayStyle || directStyle,
      `User table ${table} must enable and force RLS with user_isolation policy`,
    );
  }

  assert.deepEqual(
    [...rlsTables].sort(),
    [...postgresUserTables].sort(),
    "postgres.mjs userTables must match RLS-enforced migration tables",
  );

  const migrateSource = await fs.readFile(
    path.join(root, "services/api/scripts/migrate.mjs"),
    "utf8",
  );
  for (const table of appTables) {
    assert.ok(
      migrateSource.includes(`"${table}"`),
      `migrate.mjs must grant runtime CRUD on table ${table}`,
    );
  }
});

test("frontend HTML rendering uses centralized DOMPurify sanitization without eval or inline scripts", async () => {
  const webSrc = path.join(root, "apps/web/src");
  const files = (await walkFiles(webSrc)).filter((f) =>
    /\.(?:ts|tsx|mjs|js)$/.test(f),
  );
  for (const file of files) {
    const rel = path.relative(root, file);
    const text = await fs.readFile(file, "utf8");
    assert.equal(
      /\beval\s*\(|new\s+Function\s*\(|srcDoc\s*=/.test(text),
      false,
      `Forbidden dynamic execution in ${rel}`,
    );
    if (text.includes("dangerouslySetInnerHTML")) {
      if (rel === "apps/web/src/lib/content.tsx") {
        assert.ok(text.includes("DOMPurify.sanitize("));
        assert.ok(text.includes("sanitizeStudyHtml("));
      } else {
        assert.equal(
          rel,
          "apps/web/src/components/ComputerWritingPrompt.tsx",
          `Unexpected dangerouslySetInnerHTML in ${rel}; use RichText, MarkdownText, or sanitizeStudyHtml`,
        );
        assert.ok(text.includes("sanitizeStudyHtml("));
      }
    }
    if (text.includes(".innerHTML")) {
      assert.ok(
        text.includes("sanitizeStudyHtml("),
        `innerHTML parsing in ${rel} must use sanitizeStudyHtml`,
      );
    }
  }

  const html = await fs.readFile(
    path.join(root, "apps/web/index.html"),
    "utf8",
  );
  assert.equal(
    /<script(?![^>]*\bsrc=["']\/src\/main\.tsx["'])[^>]*>/i.test(html),
    false,
    "index.html must not contain inline or third-party scripts",
  );

  const libDir = path.join(webSrc, "lib");
  const libEntries = await fs.readdir(libDir);
  for (const entry of libEntries.filter((e) => e.endsWith(".mjs"))) {
    const decl = entry.replace(/\.mjs$/, ".d.mts");
    assert.ok(
      libEntries.includes(decl),
      `Missing TypeScript declaration ${decl} for ${entry}`,
    );
  }

  const writing = await fs.readFile(
    path.join(webSrc, "components/ComputerWriting.tsx"),
    "utf8",
  );
  assert.ok(writing.includes("spellCheck={false}"));
  assert.ok(writing.includes('autoCorrect="off"'));
});

test("API enforces strict CSP headers and rejects legacy bulk progress overwrite in store mode", async (t) => {
  const indexSource = await fs.readFile(
    path.join(root, "services/api/index.mjs"),
    "utf8",
  );
  for (const directive of [
    "script-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    '"X-Content-Type-Options", "nosniff"',
    '"Referrer-Policy", "no-referrer"',
  ]) {
    assert.ok(
      indexSource.includes(directive),
      `API must set security header directive: ${directive}`,
    );
  }

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ielts-invariants-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const app = await createApp({
    projectRoot: dir,
    forceDemo: true,
    store: {
      getProgress: async () => ({
        attempts: [],
        bookmarks: [],
        drafts: {},
        notes: {},
        sync: { protocol: "entities-v1", revisions: {} },
      }),
    },
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        app.server.closeAllConnections();
        app.server.close(resolve);
      }),
  );
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const res = await fetch(`${base}/api/progress`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      attempts: [],
      bookmarks: [],
      drafts: {},
      notes: {},
    }),
  });
  assert.equal(res.status, 405);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.match(
    res.headers.get("content-security-policy") || "",
    /script-src 'self'/,
  );
});

test("public documentation relative markdown links resolve to existing files", async () => {
  const docs = trackedFiles.filter(
    (rel) =>
      rel === "README.md" ||
      rel === "docs/daily-runtime.md" ||
      rel.endsWith("/README.md"),
  );
  assert.ok(docs.includes("README.md"));
  for (const rel of docs) {
    const file = path.join(root, rel);
    const text = await fs.readFile(file, "utf8");
    for (const match of text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
      const target = match[1].split("#")[0].trim();
      if (!target || /^(?:https?:|mailto:|#)/.test(target)) continue;
      const resolved = path.resolve(path.dirname(file), target);
      await assert.doesNotReject(
        () => fs.access(resolved),
        `Broken relative link in ${rel}: ${match[1]}`,
      );
    }
  }
});
