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

// ---------------------------------------------------------------------------
// Stage 5 (2026-12-05), reviewer I3: Playwright errors outside any test (globalTeardown,
// webServer) get a failed row and named lines (FR-11). Fixtures: outside-one-error.json (every
// test passes, 1 error), outside-two-errors.json (1 test failure, 2 errors: a message starting
// with an empty line, and a value-only error over 200 characters), no-errors-key.json.
// ---------------------------------------------------------------------------
const OUTSIDE = "playwright (outside tests)";
const OUTSIDE_LINE = `- ${OUTSIDE}: `;
const OLD_NOTE = "error(s) outside any test";
const mdLines = (md) => md.split("\n");
const lineIndex = (md, pred) => mdLines(md).findIndex(pred);
const outsideLines = (md) => mdLines(md).filter((l) => l.startsWith(OUTSIDE_LINE));
const tableLineIndex = (md, name) =>
  lineIndex(md, (l) => l.trim().startsWith("|") && unwrap(cellsOf(l)[0]) === name);

describe("regression summary: Playwright errors outside tests (Stage 5)", () => {
  test("one error: the outside-tests row after the project rows, one ANSI-free line after the test failures", T, () => {
    const r = run(["--junit", `unit=${fx("unit.xml")}`, "--playwright-json", fx("outside-one-error.json")]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(suiteRow(r.md, OUTSIDE), [OUTSIDE, "—", "1", "—", "—"]);
    assert.deepEqual(counts(r.md, "guards"), [1, 0, 0, 0]);
    assert.deepEqual(counts(r.md, "e2e"), [2, 0, 0, 0]);
    const lastProject = tableLineIndex(r.md, "e2e");
    assert.ok(lastProject >= 0, r.md);
    assert.equal(tableLineIndex(r.md, OUTSIDE), lastProject + 1, `row directly after the project rows:\n${r.md}`);
    assert.deepEqual(outsideLines(r.md), [`${OUTSIDE_LINE}Error: Run scope: 1 row(s) …`]);
    assert.ok(!r.md.includes("\u001b"), "no ANSI escape codes");
    assert.ok(!r.md.includes("at teardown"), "only the first line of the message");
    assert.ok(r.md.includes("Failed tests (2):"), `1 unit failure + 1 outside error:\n${r.md}`);
    const unitFailure = lineIndex(r.md, (l) => l.startsWith("- unit: ") && l.includes("unit check that fails on purpose"));
    const outside = lineIndex(r.md, (l) => l.startsWith(OUTSIDE_LINE));
    assert.ok(unitFailure >= 0 && unitFailure < outside, `test failure listed before the outside error:\n${r.md}`);
    assert.ok(!r.md.includes(OLD_NOTE), "the old note is gone");
  });

  test("two errors: the row says 2, two lines in order after the test failure; value and 200-char cut", T, () => {
    const r = run(["--playwright-json", fx("outside-two-errors.json")]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(counts(r.md, "e2e"), [1, 1, 0, 0]);
    assert.deepEqual(suiteRow(r.md, OUTSIDE), [OUTSIDE, "—", "2", "—", "—"]);
    assert.equal(tableLineIndex(r.md, OUTSIDE), tableLineIndex(r.md, "e2e") + 1, r.md);
    const second = ("Error: globalTeardown timed out " + "z".repeat(240)).slice(0, 200);
    assert.deepEqual(outsideLines(r.md), [
      `${OUTSIDE_LINE}Error: webServer exited early with code 1`,
      `${OUTSIDE_LINE}${second}`,
    ]);
    assert.ok(r.md.includes("Failed tests (3):"), r.md);
    const testFailure = lineIndex(r.md, (l) => l.startsWith("- e2e: ") && l.includes("lead list shows the new lead fails on purpose"));
    assert.ok(testFailure >= 0 && testFailure < lineIndex(r.md, (l) => l.startsWith(OUTSIDE_LINE)), r.md);
    assert.ok(!r.md.includes("more detail on the second line"), r.md);
    assert.ok(!r.md.includes("\u001b"), "no ANSI escape codes");
    assert.ok(!r.md.includes(OLD_NOTE), r.md);
  });

  test("outside-tests lines share the 20-name cap and count in the total", T, () => {
    const r = run(["--junit", `unit=${fx("many-failures.xml")}`, "--playwright-json", fx("outside-two-errors.json")]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(suiteRow(r.md, OUTSIDE), [OUTSIDE, "—", "2", "—", "—"]);
    // 25 unit failures + 1 e2e failure + 2 outside errors = 28; the first 20 are unit failures.
    assert.ok(r.md.includes("Failed tests (first 20 of 28):"), r.md);
    assert.deepEqual(outsideLines(r.md), [], "beyond the cap");
  });

  test("errors: [] and no errors key give no outside-tests row, no lines and no old note", T, () => {
    for (const name of ["results.json", "no-errors-key.json"]) {
      const r = run(["--playwright-json", fx(name)]);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(linesNamed(r.md, OUTSIDE), [], `${name}:\n${r.md}`);
      assert.ok(!r.md.includes("outside tests"), `${name}:\n${r.md}`);
      assert.ok(!r.md.includes(OLD_NOTE), `${name}:\n${r.md}`);
    }
  });
});

// ---------------------------------------------------------------------------
// Stage 5 (2026-12-05), reviewer I4: "- Tested commit: $GITHUB_SHA" and, only when
// PR_HEAD_SHA is non-empty after trimming, "- PR head: $PR_HEAD_SHA" on the next line (FR-11).
// cleanEnv strips GITHUB_* but not PR_HEAD_SHA, so every case sets or unsets it explicitly
// (an undefined value is left out of the child's environment).
// ---------------------------------------------------------------------------
const TESTED_SHA = "a".repeat(40);
const HEAD_SHA = "b".repeat(40);

describe("regression summary: Tested commit and PR head (Stage 5)", () => {
  test("Tested commit, then PR head on the next line", T, () => {
    const r = run(FULL, { env: { ...GH, GITHUB_SHA: TESTED_SHA, PR_HEAD_SHA: HEAD_SHA } });
    assert.equal(r.status, 0, r.stderr);
    const lines = mdLines(r.md);
    const i = lines.indexOf(`- Tested commit: ${TESTED_SHA}`);
    assert.ok(i >= 0, `no "- Tested commit: ${TESTED_SHA}" line:\n${r.md}`);
    assert.equal(lines[i + 1], `- PR head: ${HEAD_SHA}`);
    assert.equal(lines.filter((l) => l.includes("PR head")).length, 1, r.md);
  });

  test('PR_HEAD_SHA unset, "" or whitespace: Tested commit and no PR head line', T, () => {
    for (const value of [undefined, "", "  "]) {
      const r = run(FULL, { env: { ...GH, PR_HEAD_SHA: value } });
      assert.equal(r.status, 0, r.stderr);
      const lines = mdLines(r.md);
      assert.ok(lines.includes(`- Tested commit: ${SHA}`), `PR_HEAD_SHA=${JSON.stringify(value)}:\n${r.md}`);
      assert.equal(lines.filter((l) => l.includes("PR head")).length, 0, `PR_HEAD_SHA=${JSON.stringify(value)}:\n${r.md}`);
    }
  });

  test('no "- Commit:" line; GITHUB_SHA unset gives "- Tested commit: not set"', T, () => {
    const withSha = run(FULL, { env: { ...GH, PR_HEAD_SHA: HEAD_SHA } });
    const noSha = run(FULL, { env: { PR_HEAD_SHA: undefined } });
    for (const r of [withSha, noSha]) {
      assert.equal(r.status, 0, r.stderr);
      assert.equal(mdLines(r.md).filter((l) => l.startsWith("- Commit:")).length, 0, r.md);
    }
    assert.ok(mdLines(noSha.md).includes("- Tested commit: not set"), noSha.md);
  });

  test("the docs-only invocation shows Tested commit and PR head", T, () => {
    const r = run(["--job", "web=skipped", "--job", "db=skipped", "--job", "e2e=skipped"], {
      env: { ...GH, GITHUB_SHA: TESTED_SHA, PR_HEAD_SHA: HEAD_SHA },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.md.includes(DOCS_ONLY), r.md);
    const lines = mdLines(r.md);
    const i = lines.indexOf(`- Tested commit: ${TESTED_SHA}`);
    assert.ok(i >= 0, r.md);
    assert.equal(lines[i + 1], `- PR head: ${HEAD_SHA}`);
  });
});

// ---------------------------------------------------------------------------
// Stage 5 nit N4 (check first, 2026-12-05): a Vitest file that fails to import. The fixture
// unit-import-error.xml is real Vitest 5.1.2 JUnit output (a scratch run with one test file
// importing a missing module and one passing file), with the host name and absolute paths
// replaced by made-up ones. Vitest 5.1.2 writes a synthetic <testcase> named after the file
// with a <failure> child, so the file is counted as one failed test. This case guards that.
// ---------------------------------------------------------------------------
describe("regression summary: Vitest import error (Stage 5 N4)", () => {
  test("a test file that fails to import counts as failed and is named", T, () => {
    const r = run(["--junit", `unit=${fx("unit-import-error.xml")}`]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(counts(r.md, "unit"), [1, 1, 0, 0]);
    assert.ok(r.md.includes("src/broken.test.ts"), `the broken file is named in:\n${r.md}`);
  });
});

// ---------------------------------------------------------------------------
// 00b FR-8 (step 4a; spec "AC-8 in detail", FR-8 summary): the hosted-checks section.
// New repeatable argument --hosted-row "<name>". When at least one is given, after the suite
// rows the summary writes "## Hosted checks (<target>)" and the table header
// "| Check | Result | Detail |", then one row per --hosted-row in argument order, from the
// Playwright test in project `hosted` whose title equals the name exactly:
//   passed → pass; failed, timedOut, interrupted and skipped → fail;
//   Detail: the `detail` annotation, else the first error line (ANSI removed, ≤ 200 chars), else "—";
//   no matching test → "| <name> | missing — counted as failed | — |".
// Failed (and missing) hosted rows join "Failed tests" as "- hosted: <name>" inside the
// 20-name cap. "- Run attempt: <n>" goes under the run URL when GITHUB_RUN_ATTEMPT > 1.
// Exit 0 throughout; with no --hosted-row the output is byte-identical to today's.
//
// Fixture hosted.json (made up, Playwright 1.65 JSON reporter shape): projects guards, e2e
// and hosted. In `hosted`, one test per status (passed, failed, timedOut, interrupted,
// skipped); "Hosted: admin function deployed" exists only in `e2e` (so it is missing), and
// "Hosted: RLS with real tokens" passes in `hosted` and fails in `e2e`.
// no-hosted-row.md is a golden captured from today's script (commit 7fd07e5) with the date
// line normalised to "- Date: <date>"; it is green on purpose (characterization).
// ---------------------------------------------------------------------------
const HOSTED_ROWS = [
  "Parity: every migration applied",
  "Parity: no unrecorded objects",
  "Parity: grants match the migrations",
  "Speed: leads list under 3 s",
  "Speed: Home under 3 s",
  "Hosted: public sign-up off",
  "Hosted: email code on",
  "Hosted: authenticator (TOTP) on",
  "Hosted: admin function deployed",
  "Hosted: RLS with real tokens",
  "Hosted: SMTP sign-in email accepted",
];
const HOSTED_HEADING = "## Hosted checks (dev)";
const HOSTED_HEADER = "| Check | Result | Detail |";
const LONG_DETAIL = ("Error: leads list took 99999 ms " + "x".repeat(240)).slice(0, 200);
// The exact row line for each of the 11 names against hosted.json.
const EXPECTED_HOSTED = {
  "Parity: every migration applied": "| Parity: every migration applied | pass | 7 of 7 migrations |",
  "Parity: no unrecorded objects": "| Parity: no unrecorded objects | fail | 2 differences in 512 lines |",
  "Parity: grants match the migrations": "| Parity: grants match the migrations | fail | Error: grants differ: 1 line |",
  "Speed: leads list under 3 s": `| Speed: leads list under 3 s | fail | ${LONG_DETAIL} |`,
  "Speed: Home under 3 s": "| Speed: Home under 3 s | fail | — |",
  "Hosted: public sign-up off": "| Hosted: public sign-up off | fail | — |",
  "Hosted: email code on": "| Hosted: email code on | pass | — |",
  "Hosted: authenticator (TOTP) on": "| Hosted: authenticator (TOTP) on | pass | TOTP enroll and verify enabled |",
  "Hosted: admin function deployed": `| Hosted: admin function deployed | ${MISSING} | — |`,
  "Hosted: RLS with real tokens": "| Hosted: RLS with real tokens | pass | — |",
  "Hosted: SMTP sign-in email accepted": "| Hosted: SMTP sign-in email accepted | pass | — |",
};
const FAILED_HOSTED = [
  "Parity: no unrecorded objects",
  "Parity: grants match the migrations",
  "Speed: leads list under 3 s",
  "Speed: Home under 3 s",
  "Hosted: public sign-up off",
  "Hosted: admin function deployed",
];
// 00c FR-4 N2: of the failing rows, only the skipped and the missing one get their own
// "- hosted: <name>" line; the four failed ones are already listed by full title.
const LISTED_HOSTED = [
  "Hosted: public sign-up off", // skipped
  "Hosted: admin function deployed", // missing
];
const hostedArgs = (names) => names.flatMap((n) => ["--hosted-row", n]);
const HOSTED_INPUTS = [
  "--junit", `unit=${fx("unit.xml")}`,
  "--junit", `hooks=${fx("hooks.xml")}`,
  "--junit", `db=${fx("db.xml")}`,
  "--playwright-json", fx("hosted.json"),
  "--job", `db=${B2}`,
];
const DATE_LINE = /^- Date: \d{4}-\d{2}-\d{2} \d{2}:\d{2} IST$/m;
const normaliseDate = (md) => {
  assert.match(md, DATE_LINE, `no "- Date: YYYY-MM-DD HH:MM IST" line in:\n${md}`);
  return md.replace(DATE_LINE, "- Date: <date>");
};
/** The lines of the hosted section: from its heading to the next blank line. */
function hostedSection(md) {
  const lines = mdLines(md);
  const start = lines.indexOf(HOSTED_HEADING);
  assert.ok(start >= 0, `no "${HOSTED_HEADING}" heading (is --hosted-row supported?) in:\n${md}`);
  let end = start + 1;
  while (end < lines.length && lines[end].trim() !== "" ) end++;
  // A blank line may follow the heading before the table.
  if (end === start + 1) {
    end++;
    while (end < lines.length && lines[end].trim() !== "") end++;
  }
  return { start, lines: lines.slice(start, end) };
}
/** The table rows of the hosted section (after the header and separator lines). */
function hostedRowLines(md) {
  const { lines } = hostedSection(md);
  const h = lines.indexOf(HOSTED_HEADER);
  assert.ok(h >= 0, `no "${HOSTED_HEADER}" line under the heading in:\n${md}`);
  assert.match(lines[h + 1] ?? "", /^\|(\s*:?-+:?\s*\|){3}$/, `no table separator under the header in:\n${md}`);
  return lines.slice(h + 2).filter((l) => l.trim().startsWith("|"));
}
/** The "Failed tests" heading and its "- " lines. */
function failedList(md) {
  const lines = mdLines(md);
  const h = lines.findIndex((l) => l.startsWith("Failed tests ("));
  assert.ok(h >= 0, `no "Failed tests" list in:\n${md}`);
  const items = [];
  for (let i = h + 1; i < lines.length && lines[i].startsWith("- "); i++) items.push(lines[i]);
  const m = /^Failed tests \((?:first (\d+) of )?(\d+)\):$/.exec(lines[h]);
  assert.ok(m, `unexpected heading "${lines[h]}"`);
  return { heading: lines[h], total: Number(m[2]), items };
}

describe("regression summary: hosted checks section (00b FR-8)", () => {
  test("characterization: with no --hosted-row the output equals the golden no-hosted-row.md (green on purpose)", T, () => {
    const golden = readFileSync(fx("no-hosted-row.md"), "utf8");
    for (const env of [GH, { ...GH, GITHUB_RUN_ATTEMPT: "1" }]) {
      const r = run(HOSTED_INPUTS, { env, target: "dev" });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(normaliseDate(r.md), golden, `GITHUB_RUN_ATTEMPT=${env.GITHUB_RUN_ATTEMPT ?? "unset"}`);
      assert.equal(r.stdout, r.md, "stdout is the same text as --out");
      assert.ok(!r.md.includes("Hosted checks"), r.md);
    }
  });

  test(`the section heading "${HOSTED_HEADING}" and the header "${HOSTED_HEADER}", after the suite rows`, T, () => {
    const r = run([...HOSTED_INPUTS, ...hostedArgs(HOSTED_ROWS)], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    const { start, lines } = hostedSection(r.md);
    assert.ok(lines.includes(HOSTED_HEADER), `"${HOSTED_HEADER}" exactly, in:\n${r.md}`);
    const lastSuiteRow = tableLineIndex(r.md, "hosted");
    assert.ok(lastSuiteRow >= 0 && lastSuiteRow < start, `hosted section after the suite rows:\n${r.md}`);
    assert.equal(mdLines(r.md).filter((l) => l.startsWith("## Hosted checks")).length, 1, r.md);
  });

  test("the heading names the --target", T, () => {
    const r = run([...HOSTED_INPUTS, ...hostedArgs(HOSTED_ROWS.slice(0, 1))], { env: GH, target: "staging-example" });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(mdLines(r.md).includes("## Hosted checks (staging-example)"), r.md);
  });

  test("all 11 rows, exactly, in argument order", T, () => {
    const r = run([...HOSTED_INPUTS, ...hostedArgs(HOSTED_ROWS)], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hostedRowLines(r.md), HOSTED_ROWS.map((n) => EXPECTED_HOSTED[n]));
  });

  test("rows follow the argument order, not the order of the tests in the JSON", T, () => {
    const order = [...HOSTED_ROWS].reverse();
    const r = run([...HOSTED_INPUTS, ...hostedArgs(order)], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hostedRowLines(r.md), order.map((n) => EXPECTED_HOSTED[n]));
  });

  test("passed → pass; failed, timedOut, interrupted and skipped → fail", T, () => {
    const byStatus = [
      ["Parity: every migration applied", "pass"], // passed
      ["Parity: no unrecorded objects", "fail"], // failed
      ["Speed: leads list under 3 s", "fail"], // timedOut
      ["Speed: Home under 3 s", "fail"], // interrupted
      ["Hosted: public sign-up off", "fail"], // skipped
    ];
    const r = run(["--playwright-json", fx("hosted.json"), ...hostedArgs(byStatus.map(([n]) => n))], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hostedRowLines(r.md).map((l) => cellsOf(l).slice(0, 2)), byStatus);
  });

  test("only tests in project hosted match: an e2e test with the same title is ignored", T, () => {
    const names = ["Hosted: admin function deployed", "Hosted: RLS with real tokens"];
    const r = run(["--playwright-json", fx("hosted.json"), ...hostedArgs(names)], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hostedRowLines(r.md), [EXPECTED_HOSTED[names[0]], EXPECTED_HOSTED[names[1]]]);
    assert.ok(!r.md.includes("from the e2e project, never shown"), r.md);
  });

  test("detail: the detail annotation (even on a failed test), else the first error line ANSI-free ≤ 200 chars, else —", T, () => {
    const names = [
      "Parity: every migration applied", // passed, detail annotation
      "Parity: no unrecorded objects", // failed, detail annotation and an error: the annotation wins
      "Parity: grants match the migrations", // failed, ANSI-coloured two-line error
      "Speed: leads list under 3 s", // timedOut, first line over 200 chars
      "Speed: Home under 3 s", // interrupted, no error, no annotation
      "Hosted: SMTP sign-in email accepted", // passed, only a non-detail annotation
    ];
    const r = run(["--playwright-json", fx("hosted.json"), ...hostedArgs(names)], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    const details = hostedRowLines(r.md).map((l) => cellsOf(l)[2]);
    assert.deepEqual(details, ["7 of 7 migrations", "2 differences in 512 lines", "Error: grants differ: 1 line", LONG_DETAIL, "—", "—"]);
    assert.equal(LONG_DETAIL.length, 200);
    assert.ok(!r.md.includes("\u001b"), "no ANSI escape codes");
    assert.ok(!r.md.includes("second line of the error, never shown"), r.md);
    assert.ok(!r.md.includes("not a detail annotation, never shown"), r.md);
  });

  test(`an unknown name gives "| <name> | ${MISSING} | — |"`, T, () => {
    const name = "Hosted: a check with no test";
    const r = run(["--playwright-json", fx("hosted.json"), ...hostedArgs([name])], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hostedRowLines(r.md), [`| ${name} | ${MISSING} | — |`]);
  });

  test("a missing --playwright-json file: every hosted row missing, exit 0", T, () => {
    const r = run(["--playwright-json", join(FX, "does-not-exist.json"), ...hostedArgs(HOSTED_ROWS)], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hostedRowLines(r.md), HOSTED_ROWS.map((n) => `| ${n} | ${MISSING} | — |`));
  });

  // 00c FR-10 item 15 (approved at the Stage 2/3a gate, 2026-12-21): FR-4 N2. Only missing and
  // skipped hosted rows add "- hosted: <name>"; a failed (timed-out, interrupted) hosted test is
  // already listed once by its full title from the project rows, so it is not added again. The
  // total is the number of unique lines. Equally strict: every row is still accounted for once.
  test('missing and skipped hosted rows join "Failed tests" as "- hosted: <name>"; failed rows are listed once by their full title; passing rows are not listed', T, () => {
    const plain = run(HOSTED_INPUTS, { env: GH, target: "dev" });
    const r = run([...HOSTED_INPUTS, ...hostedArgs(HOSTED_ROWS)], { env: GH, target: "dev" });
    assert.equal(plain.status, 0, plain.stderr);
    assert.equal(r.status, 0, r.stderr);
    const base = failedList(plain.md);
    const withRows = failedList(r.md);
    assert.equal(withRows.total, base.total + LISTED_HOSTED.length, `${base.heading} → ${withRows.heading}`);
    assert.equal(withRows.items.length, withRows.total, "under the cap, every failure is listed");
    for (const n of LISTED_HOSTED) assert.equal(withRows.items.filter((l) => l === `- hosted: ${n}`).length, 1, `"- hosted: ${n}" (missing or skipped) once in:\n${r.md}`);
    for (const n of FAILED_HOSTED.filter((x) => !LISTED_HOSTED.includes(x))) {
      assert.equal(withRows.items.filter((l) => l === `- hosted: ${n}`).length, 0, `failed row "${n}" is not listed a second time as "- hosted: ${n}":\n${r.md}`);
      assert.equal(withRows.items.filter((l) => l.startsWith("- hosted: ") && l.endsWith(` › ${n}`)).length, 1, `failed row "${n}" listed once by its full title:\n${r.md}`);
    }
    for (const n of HOSTED_ROWS.filter((x) => !FAILED_HOSTED.includes(x))) {
      assert.ok(!withRows.items.includes(`- hosted: ${n}`), `passing row "${n}" is not listed:\n${r.md}`);
    }
    for (const item of base.items) assert.ok(withRows.items.includes(item), `existing failure "${item}" kept`);
    assert.equal(new Set(withRows.items).size, withRows.items.length, `no line twice:\n${r.md}`);
  });

  test("listed hosted rows count toward the 20-name cap, as unique lines", T, () => {
    const args = ["--junit", `unit=${fx("many-failures.xml")}`, "--playwright-json", fx("hosted.json")];
    const plain = run(args, { env: GH, target: "dev" });
    const r = run([...args, ...hostedArgs(HOSTED_ROWS)], { env: GH, target: "dev" });
    assert.equal(plain.status, 0, plain.stderr);
    assert.equal(r.status, 0, r.stderr);
    const base = failedList(plain.md);
    const withRows = failedList(r.md);
    assert.equal(withRows.total, base.total + LISTED_HOSTED.length, `${base.heading} → ${withRows.heading}`);
    assert.equal(withRows.heading, `Failed tests (first 20 of ${base.total + LISTED_HOSTED.length}):`);
    assert.equal(withRows.items.length, 20, r.md);
  });

  test('"- Run attempt: 2" directly under the run URL when GITHUB_RUN_ATTEMPT=2; absent for 1 or unset', T, () => {
    const two = run(HOSTED_INPUTS, { env: { ...GH, GITHUB_RUN_ATTEMPT: "2" }, target: "dev" });
    assert.equal(two.status, 0, two.stderr);
    const lines = mdLines(two.md);
    const i = lines.indexOf(`- Run: ${RUN_URL}`);
    assert.ok(i >= 0, two.md);
    assert.equal(lines[i + 1], "- Run attempt: 2", two.md);
    assert.equal(lines.filter((l) => l.startsWith("- Run attempt")).length, 1, two.md);
    for (const env of [GH, { ...GH, GITHUB_RUN_ATTEMPT: "1" }]) {
      const r = run(HOSTED_INPUTS, { env, target: "dev" });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(mdLines(r.md).filter((l) => l.includes("Run attempt")).length, 0, `GITHUB_RUN_ATTEMPT=${env.GITHUB_RUN_ATTEMPT ?? "unset"}:\n${r.md}`);
    }
  });

  test("GITHUB_RUN_ATTEMPT=3 gives \"- Run attempt: 3\"", T, () => {
    const r = run(HOSTED_INPUTS, { env: { ...GH, GITHUB_RUN_ATTEMPT: "3" }, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    const lines = mdLines(r.md);
    assert.equal(lines[lines.indexOf(`- Run: ${RUN_URL}`) + 1], "- Run attempt: 3", r.md);
  });

  test("with --hosted-row, every line outside the hosted section, the attempt line and the hosted failures is unchanged", T, () => {
    const plain = run(HOSTED_INPUTS, { env: GH, target: "dev" });
    const r = run([...HOSTED_INPUTS, ...hostedArgs(HOSTED_ROWS)], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    const { lines } = hostedSection(r.md);
    const strip = (md) => normaliseDate(md).split("\n")
      .filter((l) => !lines.includes(l) || l === "")
      .filter((l) => !FAILED_HOSTED.some((n) => l === `- hosted: ${n}`))
      .filter((l) => !l.startsWith("Failed tests ("))
      .filter((l) => l !== "")
      .join("\n");
    assert.equal(strip(r.md), strip(plain.md));
  });

  test("exit 0 throughout: hosted rows with unreadable JSON, no JSON at all, and --hosted-row with no value", T, () => {
    const cases = [
      ["--playwright-json", fx("not-json.json"), ...hostedArgs(HOSTED_ROWS)],
      hostedArgs(HOSTED_ROWS),
      ["--playwright-json", fx("hosted.json"), "--hosted-row"],
    ];
    for (const args of cases) {
      const r = run(args, { env: GH, target: "dev" });
      assert.equal(r.status, 0, `${args.join(" ")}\n${r.stderr}`);
      assert.ok(r.md, `summary.md written for ${args.join(" ")}`);
    }
    const unreadable = run(cases[0], { env: GH, target: "dev" });
    assert.deepEqual(hostedRowLines(unreadable.md), HOSTED_ROWS.map((n) => `| ${n} | ${MISSING} | — |`));
  });
});

// ---------------------------------------------------------------------------
// 00c FR-4 N1 (step 1a): --hosted-json <path>. When given, the script also writes
//   { "target": "<--target>", "rows": [{ "name", "result", "detail" }, …] }
// with one row per --hosted-row in argument order, `result` equal to the table's Result cell
// (pass, fail, "missing — counted as failed") and `detail` equal to the table's Detail. The
// markdown is unchanged, and the script still always exits 0. scripts/hosted-gate.mjs reads
// the file (tests/tools/hosted-gate.test.mjs).
// Red before step 1b: the flag is unknown (stderr says ignoring unknown argument
// "--hosted-json"), so no file is written and the read fails with ENOENT.
// ---------------------------------------------------------------------------
const UNKNOWN_HOSTED_JSON = 'ignoring unknown argument "--hosted-json"';

/** Runs with --hosted-json <dir>/<rel> and returns the run plus the parsed file. */
function runJson(args, { target = "dev", rel = join("web", "test-results", "hosted-rows.json") } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "hosted-json-"));
  temps.push(dir);
  const path = join(dir, rel);
  const r = run([...args, "--hosted-json", path], { env: GH, target });
  assert.equal(r.status, 0, r.stderr);
  const json = JSON.parse(readFileSync(path, "utf8"));
  assert.ok(!r.stderr.includes(UNKNOWN_HOSTED_JSON), `--hosted-json is not a known flag:\n${r.stderr}`);
  return { r, path, json };
}

/** The expected JSON row for a table line "| name | result | detail |". */
const rowFromLine = (line) => {
  const [name, result, detail] = cellsOf(line);
  return { name, result, detail };
};

describe("regression summary: --hosted-json (00c FR-4 N1)", () => {
  test('writes { target, rows } with the 11 rows in argument order, result and detail equal to the table', T, () => {
    const { r, json } = runJson([...HOSTED_INPUTS, ...hostedArgs(HOSTED_ROWS)]);
    assert.deepEqual(Object.keys(json).sort(), ["rows", "target"], "exactly the keys target and rows");
    assert.equal(json.target, "dev");
    assert.deepEqual(json.rows, HOSTED_ROWS.map((n) => rowFromLine(EXPECTED_HOSTED[n])));
    for (const row of json.rows) assert.deepEqual(Object.keys(row), ["name", "result", "detail"], `row keys for ${row.name}`);
    assert.deepEqual(json.rows.map((x) => `| ${x.name} | ${x.result} | ${x.detail} |`), hostedRowLines(r.md), "each JSON row is its table row");
  });

  test(`pass, fail, skipped (→ fail) and missing (→ "${MISSING}") rows`, T, () => {
    const names = [
      "Parity: every migration applied", // passed
      "Parity: no unrecorded objects", // failed
      "Hosted: public sign-up off", // skipped
      "Hosted: admin function deployed", // missing (only in e2e)
    ];
    const { json } = runJson(["--playwright-json", fx("hosted.json"), ...hostedArgs(names)]);
    assert.deepEqual(json.rows.map((x) => [x.name, x.result]), [
      [names[0], "pass"],
      [names[1], "fail"],
      [names[2], "fail"],
      [names[3], MISSING],
    ]);
    assert.deepEqual(json.rows.map((x) => x.detail), ["7 of 7 migrations", "2 differences in 512 lines", "—", "—"]);
  });

  test("the argument order, not the order of the tests in the JSON", T, () => {
    const order = [...HOSTED_ROWS].reverse();
    const { json } = runJson([...HOSTED_INPUTS, ...hostedArgs(order)]);
    assert.deepEqual(json.rows.map((x) => x.name), order);
  });

  test("target is the --target value", T, () => {
    const { json } = runJson(["--playwright-json", fx("hosted.json"), ...hostedArgs(HOSTED_ROWS.slice(0, 1))], { target: "staging-example" });
    assert.equal(json.target, "staging-example");
  });

  test("the attempt-1 shape: three parity rows fail with the error line as detail, eight pass", T, () => {
    const { json } = runJson(["--playwright-json", fx("hosted-attempt1.json"), ...hostedArgs(HOSTED_ROWS)]);
    assert.deepEqual(json.rows.map((x) => x.result), [...Array(3).fill("fail"), ...Array(8).fill("pass")]);
    assert.deepEqual(json.rows.slice(0, 3).map((x) => x.detail), Array(3).fill("Error: reference.txt is missing"));
  });

  test("an unreadable or missing --playwright-json: every row missing", T, () => {
    for (const pw of [fx("not-json.json"), join(FX, "does-not-exist.json")]) {
      const { json } = runJson(["--playwright-json", pw, ...hostedArgs(HOSTED_ROWS)]);
      assert.deepEqual(json.rows, HOSTED_ROWS.map((name) => ({ name, result: MISSING, detail: "—" })), pw);
    }
  });

  test("creates the parent folders of the path", T, () => {
    const { path } = runJson(["--playwright-json", fx("hosted.json"), ...hostedArgs(HOSTED_ROWS)], { rel: join("a", "b", "c", "rows.json") });
    assert.ok(existsSync(path), path);
  });

  test("characterization (passes today, guards the builder): the markdown is the same with and without --hosted-json", T, () => {
    const dir = mkdtempSync(join(tmpdir(), "hosted-json-"));
    temps.push(dir);
    const args = [...HOSTED_INPUTS, ...hostedArgs(HOSTED_ROWS)];
    const plain = run(args, { env: GH, target: "dev" });
    const withJson = run([...args, "--hosted-json", join(dir, "rows.json")], { env: GH, target: "dev" });
    assert.equal(withJson.status, 0, withJson.stderr);
    assert.equal(normaliseDate(withJson.md), normaliseDate(plain.md));
  });

  test("characterization (passes today, guards the builder): no --hosted-row → no file written", T, () => {
    const dir = mkdtempSync(join(tmpdir(), "hosted-json-"));
    temps.push(dir);
    const path = join(dir, "rows.json");
    const r = run([...HOSTED_INPUTS, "--hosted-json", path], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!existsSync(path), "no hosted-rows file without --hosted-row");
  });

  test("characterization (passes today, guards the builder): an unwritable path → still exit 0 and summary.md written", T, () => {
    const dir = mkdtempSync(join(tmpdir(), "hosted-json-"));
    temps.push(dir);
    writeFileSync(join(dir, "not-a-folder"), "a file where a folder should be\n");
    const r = run([...HOSTED_INPUTS, ...hostedArgs(HOSTED_ROWS), "--hosted-json", join(dir, "not-a-folder", "rows.json")], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.md && r.md.includes(HOSTED_HEADING), "summary.md written with the hosted section");
  });
});

// ---------------------------------------------------------------------------
// 00c FR-4 N2 (step 1a): each failure appears once in "Failed tests".
// hosted-attempt1.json is made up in the shape of dev run 48763545314 attempt 1 (seven
// projects; in `hosted`, the three parity tests failed with "Error: reference.txt is missing"
// and the eight other hosted tests passed). Today it gives "Failed tests (6):" (each parity
// test by full title and again as "- hosted: <name>"); N2 gives 3.
// duplicate-failures.xml (made up): two failing testcases share one name in two suites, so
// "unit: <name>" would appear twice; N2 collapses identical lines and counts unique ones.
// ---------------------------------------------------------------------------
const ATTEMPT1_FAILED = [
  "- hosted: hosted/parity.spec.ts › Parity: every migration applied",
  "- hosted: hosted/parity.spec.ts › Parity: no unrecorded objects",
  "- hosted: hosted/parity.spec.ts › Parity: grants match the migrations",
];

describe("regression summary: each failure listed once (00c FR-4 N2)", () => {
  test('the attempt-1 shape: "Failed tests (3):" with the three parity tests by full title, not 6 lines', T, () => {
    const r = run(["--playwright-json", fx("hosted-attempt1.json"), "--job", `db=${B2}`, ...hostedArgs(HOSTED_ROWS)], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    const list = failedList(r.md);
    assert.equal(list.heading, "Failed tests (3):");
    assert.deepEqual(list.items, ATTEMPT1_FAILED);
  });

  test("the attempt-1 shape: the hosted table still shows the three parity rows as fail", T, () => {
    const r = run(["--playwright-json", fx("hosted-attempt1.json"), ...hostedArgs(HOSTED_ROWS)], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hostedRowLines(r.md).slice(0, 3).map((l) => cellsOf(l).slice(0, 3)), HOSTED_ROWS.slice(0, 3).map((n) => [n, "fail", "Error: reference.txt is missing"]));
  });

  test('a failed hosted row adds no "- hosted: <name>" line (timedOut and interrupted too)', T, () => {
    const names = ["Parity: no unrecorded objects", "Speed: leads list under 3 s", "Speed: Home under 3 s"]; // failed, timedOut, interrupted
    const r = run(["--playwright-json", fx("hosted.json"), ...hostedArgs(names)], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    const list = failedList(r.md);
    for (const n of names) assert.ok(!list.items.includes(`- hosted: ${n}`), `"- hosted: ${n}" is not added for a failed test:\n${r.md}`);
    assert.equal(list.total, list.items.length);
  });

  test('characterization (passes today, guards the builder): a missing hosted row gives exactly one "- hosted: <name>" line', T, () => {
    const name = "Hosted: admin function deployed";
    const r = run(["--playwright-json", fx("hosted.json"), ...hostedArgs([name])], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(failedList(r.md).items.filter((l) => l === `- hosted: ${name}`).length, 1, r.md);
  });

  test('characterization (passes today, guards the builder): a skipped hosted row still gives exactly one "- hosted: <name>" line (gap 1)', T, () => {
    const name = "Hosted: public sign-up off";
    const r = run(["--playwright-json", fx("hosted.json"), ...hostedArgs([name])], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    const list = failedList(r.md);
    assert.equal(list.items.filter((l) => l === `- hosted: ${name}`).length, 1, r.md);
    assert.equal(list.items.filter((l) => l.endsWith(name)).length, 1, `a skipped test is listed only by its "- hosted:" line:\n${r.md}`);
  });

  test('two identical "suite: name" lines collapse to one, and the heading counts unique lines', T, () => {
    const r = run(["--junit", `unit=${fx("duplicate-failures.xml")}`], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    const list = failedList(r.md);
    assert.equal(list.heading, "Failed tests (2):");
    assert.deepEqual(list.items, [
      "- unit: the same name in two suites, fails on purpose",
      "- unit: a different case that fails on purpose",
    ]);
  });

  test("characterization (passes today, guards the builder): the suite row still counts both failed testcases", T, () => {
    const r = run(["--junit", `unit=${fx("duplicate-failures.xml")}`], { env: GH, target: "dev" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(counts(r.md, "unit"), [1, 3, 0, 0]);
  });
});
