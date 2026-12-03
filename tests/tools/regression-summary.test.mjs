// AC-2 / FR-11: scripts/regression-summary.mjs turns JUnit XML and Playwright JSON into summary.md.
// Fixtures in fixtures/summary/ are hand-made in the shapes of real CI artifacts (run 47086407108):
//   unit.xml (Vitest), hooks.xml (node:test, nested suites), db.xml (tests/db-junit.mjs),
//   many-failures.xml (25 failures), results.json (Playwright JSON reporter, 5 projects), not-json.json.
// Plan S10 "Summary rules": --job splits at the first "=", the result is printed verbatim, a job row
// never changes a suite row and is never a failure; the docs-only line needs no input files and every
// job "skipped"; B2's row "db | not run (SQL checks never run against dev)".
// Table reading: a suite row has 5 cells (Suite | Passed | Failed | Skipped | Flaky), a job row 2 cells.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const SCRIPT = join(REPO, "scripts", "regression-summary.mjs");
const FX = join(HERE, "fixtures", "summary");
const T = { timeout: 10_000 };

const MISSING = "missing — counted as failed";
const DOCS_ONLY = "Docs-only change: suites skipped";
const B2 = "not run (SQL checks never run against dev)";
const BASE_URL = "http://127.0.0.1:4173";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const GH = {
  GITHUB_SHA: SHA,
  GITHUB_SERVER_URL: "https://github.example.test",
  GITHUB_REPOSITORY: "example-org/example-repo",
  GITHUB_RUN_ID: "4242",
};
const RUN_URL = "https://github.example.test/example-org/example-repo/actions/runs/4242";
const PROJECTS = ["guards", "fixtures", "auth", "e2e", "smoke"];

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

// The CI runner sets GITHUB_* (including GITHUB_STEP_SUMMARY): never let it leak into a case.
function cleanEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith("GITHUB_")) env[k] = v;
  return { ...env, ...extra };
}

function run(args, { env = {}, target = "local" } = {}) {
  if (!existsSync(SCRIPT)) throw new Error(`Cannot find module '${SCRIPT}' (scripts/regression-summary.mjs is missing)`);
  const dir = mkdtempSync(join(tmpdir(), "regression-summary-"));
  temps.push(dir);
  const out = join(dir, "summary.md");
  const r = spawnSync(process.execPath, [SCRIPT, "--target", target, "--base-url", BASE_URL, "--out", out, ...args], {
    cwd: dir,
    env: cleanEnv(env),
    encoding: "utf8",
    timeout: 8_000,
  });
  const md = existsSync(out) ? readFileSync(out, "utf8") : null;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, md, dir };
}

const fx = (name) => join(FX, name);
const FULL = [
  "--junit", `unit=${fx("unit.xml")}`,
  "--junit", `hooks=${fx("hooks.xml")}`,
  "--junit", `db=${fx("db.xml")}`,
  "--playwright-json", fx("results.json"),
];

function cellsOf(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}
const unwrap = (c) => c.replace(/^\*\*(.*)\*\*$/, "$1").replace(/^`(.*)`$/, "$1");
function rows(md) {
  return md
    .split("\n")
    .filter((l) => l.trim().startsWith("|"))
    .map(cellsOf)
    .filter((cells) => !cells.every((c) => /^:?-+:?$/.test(c)))
    .map((cells) => [unwrap(cells[0]), ...cells.slice(1)]);
}
const isHeader = (cells) => cells[0] === "Suite";
function suiteRows(md) {
  return rows(md).filter((c) => c.length === 5 && !isHeader(c));
}
function suiteRow(md, name) {
  const found = suiteRows(md).filter((c) => c[0] === name);
  assert.equal(found.length, 1, `exactly one suite row for "${name}" in:\n${md}`);
  return found[0];
}
function counts(md, name) {
  const [, passed, failed, skipped, flaky] = suiteRow(md, name);
  return [passed, failed, skipped, flaky].map((c) => Number.parseInt(c, 10));
}
function jobRow(md, name) {
  const found = rows(md).filter((c) => c.length === 2 && c[0] === name);
  assert.equal(found.length, 1, `exactly one job row for "${name}" in:\n${md}`);
  return found[0];
}
function linesNamed(md, name) {
  return md.split("\n").filter((l) => l.trim().startsWith("|") && unwrap(cellsOf(l)[0]) === name);
}
function istDate() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

describe("regression summary: header", () => {
  test("names the target, GITHUB_SHA, base URL, run URL and the date in IST", T, () => {
    const before = istDate();
    const r = run(FULL, { env: GH, target: "dev" });
    const afterDate = istDate();
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.md, "summary.md written to --out");
    assert.ok(r.md.includes("dev"), "target");
    assert.ok(r.md.includes(SHA), "GITHUB_SHA");
    assert.ok(r.md.includes(BASE_URL), "base URL");
    assert.ok(r.md.includes(RUN_URL), "run URL built from GITHUB_SERVER_URL/GITHUB_REPOSITORY/actions/runs/GITHUB_RUN_ID");
    assert.ok(r.md.includes("IST"), "date labelled IST");
    assert.ok(r.md.includes(before) || r.md.includes(afterDate), `IST date ${before} (YYYY-MM-DD)`);
  });

  test("has the table header Suite | Passed | Failed | Skipped | Flaky", T, () => {
    const r = run(FULL);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(rows(r.md).some((c) => c.join("|") === "Suite|Passed|Failed|Skipped|Flaky"), r.md);
  });
});

describe("regression summary: suite rows", () => {
  test("JUnit rows for unit (Vitest), hooks (node:test, nested) and db (db-junit)", T, () => {
    const r = run(FULL);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(counts(r.md, "unit"), [2, 1, 1, 0]);
    assert.deepEqual(counts(r.md, "hooks"), [4, 1, 0, 0]);
    assert.deepEqual(counts(r.md, "db"), [6, 1, 1, 0]);
  });

  test("one row per Playwright project: fixtures, auth, e2e, guards, smoke", T, () => {
    const r = run(FULL);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(counts(r.md, "guards"), [3, 0, 0, 0]);
    assert.deepEqual(counts(r.md, "fixtures"), [1, 0, 0, 0]);
    assert.deepEqual(counts(r.md, "auth"), [2, 1, 0, 0]);
    // the flaky pass is in Flaky, not Passed (Playwright's stats.expected excludes it too)
    assert.deepEqual(counts(r.md, "e2e"), [4, 1, 1, 1]);
    assert.deepEqual(counts(r.md, "smoke"), [2, 0, 1, 0]);
  });

  test("Flaky follows stats.flaky and names each flaky test", T, () => {
    const pw = JSON.parse(readFileSync(fx("results.json"), "utf8"));
    const r = run(["--playwright-json", fx("results.json")]);
    assert.equal(r.status, 0, r.stderr);
    const total = PROJECTS.map((p) => counts(r.md, p)[3]).reduce((a, b) => a + b, 0);
    assert.equal(total, pw.stats.flaky);
    assert.equal(total, 1);
    assert.ok(r.md.includes("lead history is append-only on the lead page"), "the flaky test is named");
  });

  test("lists the failed test names", T, () => {
    const r = run(FULL);
    assert.equal(r.status, 0, r.stderr);
    for (const name of [
      "unit check that fails on purpose",
      "hook case that fails on purpose",
      "db check that fails on purpose",
      "sign in the landlord fixture fails on purpose",
      "team page fails on purpose",
    ]) assert.ok(r.md.includes(name), `failed name "${name}" in:\n${r.md}`);
  });

  test("lists at most 20 failed test names, but counts all 25", T, () => {
    const r = run(["--junit", `unit=${fx("many-failures.xml")}`]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(counts(r.md, "unit"), [1, 25, 0, 0]);
    const named = Array.from({ length: 25 }, (_, i) => `failing check ${String(i + 1).padStart(2, "0")}`).filter((n) => r.md.includes(n));
    assert.equal(named.length, 20, `named: ${named.join(", ")}`);
  });
});

describe("regression summary: missing files", () => {
  test('a missing --junit file gives its row "missing — counted as failed"', T, () => {
    const r = run(["--junit", `unit=${fx("unit.xml")}`, "--junit", `hooks=${join(FX, "does-not-exist.xml")}`]);
    assert.equal(r.status, 0, r.stderr);
    const lines = linesNamed(r.md, "hooks");
    assert.equal(lines.length, 1, r.md);
    assert.ok(lines[0].includes(MISSING), lines[0]);
    assert.deepEqual(counts(r.md, "unit"), [2, 1, 1, 0], "other suites unaffected");
  });

  test('a missing --playwright-json file gives "missing — counted as failed"', T, () => {
    const r = run(["--junit", `unit=${fx("unit.xml")}`, "--playwright-json", join(FX, "does-not-exist.json")]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.md.includes(MISSING), r.md);
  });
});

describe("regression summary: job rows", () => {
  test("lint, typecheck and build job rows, result verbatim", T, () => {
    const r = run([...FULL, "--job", "lint=success", "--job", "typecheck=failure", "--job", "build=cancelled"]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(jobRow(r.md, "lint"), ["lint", "success"]);
    assert.deepEqual(jobRow(r.md, "typecheck"), ["typecheck", "failure"]);
    assert.deepEqual(jobRow(r.md, "build"), ["build", "cancelled"]);
  });

  test("--job splits at the first = and keeps spaces, parentheses, colons and later =", T, () => {
    const r = run([...FULL, "--job", "note=a=b: c (d)  e"]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(jobRow(r.md, "note"), ["note", "a=b: c (d)  e"]);
    assert.ok(r.md.includes("a=b: c (d)  e"), "printed verbatim, inner spaces kept");
  });

  test(`B2: --job "db=${B2}" prints the row db | ${B2}`, T, () => {
    const r = run(["--playwright-json", fx("results.json"), "--job", `db=${B2}`], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(jobRow(r.md, "db"), ["db", B2]);
    assert.ok(
      r.md.split("\n").some((l) => /^\|?\s*`?db`?\s*\|\s*not run \(SQL checks never run against dev\)\s*\|?\s*$/.test(l)),
      r.md,
    );
    assert.equal(suiteRows(r.md).filter((c) => c[0] === "db").length, 0, "no db suite row: the job row is not a suite");
    assert.ok(!r.md.includes(DOCS_ONLY));
  });

  test("a job row never changes a suite row and is never counted as a failure", T, () => {
    const plain = run(FULL);
    const withJobs = run([...FULL, "--job", "unit=failure", "--job", "db=failure", "--job", "lint=failure", "--job", "e2e=failure"]);
    assert.equal(plain.status, 0, plain.stderr);
    assert.equal(withJobs.status, 0, withJobs.stderr);
    assert.deepEqual(suiteRows(withJobs.md), suiteRows(plain.md));
    for (const name of ["unit", "db", "lint", "e2e"]) assert.deepEqual(jobRow(withJobs.md, name), [name, "failure"]);
  });

  test("a failed job alone gives no suite rows and no missing rows", T, () => {
    const r = run(["--job", "lint=failure"]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(jobRow(r.md, "lint"), ["lint", "failure"]);
    assert.deepEqual(suiteRows(r.md), []);
    assert.ok(!r.md.includes("missing"), r.md);
  });
});

describe("regression summary: docs-only", () => {
  const DOCS_CALL = ["--job", "web=skipped", "--job", "db=skipped", "--job", "e2e=skipped"];

  test(`no input files and every job skipped prints "${DOCS_ONLY}" and no missing rows`, T, () => {
    const r = run(DOCS_CALL, { env: GH });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.md.includes(DOCS_ONLY), r.md);
    assert.ok(!r.md.includes("missing"), r.md);
    assert.deepEqual(suiteRows(r.md), []);
    for (const name of ["web", "db", "e2e"]) assert.deepEqual(jobRow(r.md, name), [name, "skipped"]);
  });

  test("not docs-only when any job is not skipped", T, () => {
    const r = run(["--job", "web=failure", "--job", "db=skipped", "--job", "e2e=skipped"]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!r.md.includes(DOCS_ONLY), r.md);
  });

  test("not docs-only when a --junit or --playwright-json is given", T, () => {
    const junit = run(["--junit", `unit=${fx("unit.xml")}`, ...DOCS_CALL]);
    const pw = run(["--playwright-json", fx("results.json"), ...DOCS_CALL]);
    const full = run(FULL);
    for (const r of [junit, pw, full]) {
      assert.equal(r.status, 0, r.stderr);
      assert.ok(!r.md.includes(DOCS_ONLY), r.md);
    }
  });
});

describe("regression summary: output and exit code", () => {
  test("appends to $GITHUB_STEP_SUMMARY when set, keeping what was there", T, () => {
    const dir = mkdtempSync(join(tmpdir(), "step-summary-"));
    temps.push(dir);
    const step = join(dir, "step-summary.md");
    writeFileSync(step, "earlier step output\n");
    const r = run(FULL, { env: { ...GH, GITHUB_STEP_SUMMARY: step } });
    assert.equal(r.status, 0, r.stderr);
    const text = readFileSync(step, "utf8");
    assert.ok(text.startsWith("earlier step output\n"), "kept earlier content");
    assert.ok(text.includes(r.md.trim()), "the --out content was appended");
  });

  test("exits 0 with failures, missing files, unreadable JSON and docs-only", T, () => {
    const cases = [
      FULL,
      ["--junit", `unit=${fx("many-failures.xml")}`],
      ["--junit", `hooks=${join(FX, "does-not-exist.xml")}`, "--playwright-json", join(FX, "does-not-exist.json")],
      ["--playwright-json", fx("not-json.json")],
      ["--job", "web=skipped", "--job", "db=skipped", "--job", "e2e=skipped"],
    ];
    for (const args of cases) {
      const r = run(args);
      assert.equal(r.status, 0, `${args.join(" ")}\n${r.stderr}`);
      assert.ok(r.md, `summary.md written for ${args.join(" ")}`);
    }
  });
});
