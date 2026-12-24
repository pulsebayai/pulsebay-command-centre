#!/usr/bin/env node
// FR-11 regression summary. Turns JUnit XML and Playwright JSON results into a short Markdown
// summary, written to --out and appended to $GITHUB_STEP_SUMMARY when that is set.
// Node built-ins only. Always exits 0: a missing or unreadable file is reported in the summary,
// never as a crash, so the summary step can't hide the suites' own results.
//
// Usage:
//   node scripts/regression-summary.mjs --target <name> --base-url <url> --out <file.md>
//     [--junit <suite>=<path>]... [--playwright-json <path>] [--job <name>=<result>]...
//     [--hosted-row <name>]... [--hosted-json <path>]
//
// Rules (plan S10): --junit and --job split at the first "="; a job result is printed verbatim
// and never changes a suite row or counts as a failure. "Docs-only change: suites skipped" is
// written when no result file is given and every --job result is "skipped".
//
// 00b FR-8: each --hosted-row names a Playwright test in project "hosted" (exact title). When at
// least one is given, a "## Hosted checks (<target>)" table follows the suite rows, one row per
// name in argument order. "- Run attempt: <n>" follows the run URL when GITHUB_RUN_ATTEMPT > 1.
// With no --hosted-row the output is unchanged.
//
// 00c FR-4 N2: each failure appears once in "Failed tests". A hosted row adds "- hosted: <name>"
// only when it is missing or skipped; a failed (timed-out, interrupted) hosted test is already
// listed by its full title from the project rows. Identical "suite: name" lines are collapsed,
// and the heading counts the unique lines.
// 00c FR-4 N1: --hosted-json <path> also writes { "target", "rows": [{ "name", "result",
// "detail" }] } for the --hosted-row names, in argument order, with the table's values, for
// scripts/hosted-gate.mjs. No --hosted-row, no file. A failed write is reported on stderr only.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MAX_FAILED_NAMES = 20;
const MISSING = "missing — counted as failed";
const UNREADABLE = "unreadable — counted as failed";
const DOCS_ONLY = "Docs-only change: suites skipped";

function splitFirst(value, flag) {
  const i = value.indexOf("=");
  if (i <= 0) {
    console.error(`regression-summary: ignoring ${flag} "${value}" (expected <name>=<value>).`);
    return null;
  }
  return [value.slice(0, i), value.slice(i + 1)];
}

function parseArgs(argv) {
  const opts = { target: "", baseUrl: "", out: "", junit: [], playwright: [], jobs: [], hostedRows: [], hostedJson: "" };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    const needsValue = ["--target", "--base-url", "--out", "--junit", "--playwright-json", "--job", "--hosted-row", "--hosted-json"];
    if (!needsValue.includes(flag)) {
      console.error(`regression-summary: ignoring unknown argument "${flag}".`);
      continue;
    }
    if (value === undefined) {
      console.error(`regression-summary: ${flag} has no value.`);
      break;
    }
    i++;
    if (flag === "--target") opts.target = value;
    else if (flag === "--base-url") opts.baseUrl = value;
    else if (flag === "--out") opts.out = value;
    else if (flag === "--playwright-json") opts.playwright.push(value);
    else if (flag === "--hosted-row") opts.hostedRows.push(value);
    else if (flag === "--hosted-json") opts.hostedJson = value;
    else {
      const pair = splitFirst(value, flag);
      if (!pair) continue;
      if (flag === "--junit") opts.junit.push({ suite: pair[0], path: pair[1] });
      else opts.jobs.push({ name: pair[0], result: pair[1] });
    }
  }
  return opts;
}

// ---------- JUnit ----------

function decodeXml(s) {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }[e.toLowerCase()] ?? m;
  });
}

function attr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? decodeXml(m[1] ?? m[2]) : "";
}

// Counts every <testcase> in the file, however deeply the suites nest (node:test nests them).
// A testcase with a <failure> or <error> child is failed; with a <skipped> child, skipped.
// Attributes such as node:test's failure="…" are not children and are ignored.
function readJunit(path) {
  const xml = readFileSync(path, "utf8")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  if (!/<testsuites?\b|<testcase\b/.test(xml)) return null;
  const re = /<testcase((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(?:\/>|>([\s\S]*?)<\/testcase\s*>)/g;
  const r = { passed: 0, failed: 0, skipped: 0, flaky: 0, failedNames: [], flakyNames: [] };
  for (const m of xml.matchAll(re)) {
    const body = m[2] ?? "";
    const name = attr(m[1], "name") || "(unnamed test)";
    if (/<(failure|error)\b/.test(body)) {
      r.failed++;
      r.failedNames.push(name);
    } else if (/<skipped\b/.test(body)) r.skipped++;
    else r.passed++;
  }
  return r;
}

// ---------- Playwright JSON ----------

// One row per project. Playwright test status: expected → Passed, unexpected → Failed,
// skipped → Skipped, flaky (failed, then passed on retry) → Flaky only, never Passed.
function readPlaywright(path) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  if (!data || typeof data !== "object" || !Array.isArray(data.suites)) throw new Error("no suites array");
  const projects = new Map();
  const project = (name) => {
    if (!projects.has(name)) projects.set(name, { passed: 0, failed: 0, skipped: 0, flaky: 0, failedNames: [], flakyNames: [] });
    return projects.get(name);
  };
  for (const p of data.config?.projects ?? []) if (p?.name) project(p.name);
  const hosted = new Map(); // FR-8: exact spec title → first test of that title in project "hosted"
  const walk = (suite, titles) => {
    const path = suite.title ? [...titles, suite.title] : titles;
    for (const spec of suite.specs ?? []) {
      const title = [...path, spec.title].join(" › ");
      for (const t of spec.tests ?? []) {
        if (t.projectName === HOSTED_PROJECT && typeof spec.title === "string" && !hosted.has(spec.title)) hosted.set(spec.title, t);
        const p = project(t.projectName || "(no project)");
        if (t.status === "expected") p.passed++;
        else if (t.status === "skipped") p.skipped++;
        else if (t.status === "flaky") {
          p.flaky++;
          p.flakyNames.push(title);
        } else {
          p.failed++;
          p.failedNames.push(title);
        }
      }
    }
    for (const child of suite.suites ?? []) walk(child, path);
  };
  for (const s of data.suites) walk(s, []);
  const errors = Array.isArray(data.errors) ? data.errors.map(errorFirstLine) : [];
  return { projects, errors, hosted };
}

// FR-11 (Stage 5): one line per error outside any test (globalTeardown, webServer): the message
// (else value), ANSI colour codes removed, the first non-empty line, trimmed, at most 200 chars.
const OUTSIDE_TESTS = "playwright (outside tests)";
const MAX_ERROR_CHARS = 200;
function errorFirstLine(e) {
  const raw = typeof e?.message === "string" && e.message !== ""
    ? e.message
    : typeof e?.value === "string" && e.value !== "" ? e.value : "(no message)";
  // eslint-disable-next-line no-control-regex
  const plain = raw.replace(/\u001b\[[0-9;]*m/g, "");
  const line = plain.split(/\r?\n/).map((l) => l.trim()).find((l) => l !== "") ?? "(no message)";
  return line.slice(0, MAX_ERROR_CHARS);
}

// ---------- Hosted checks (00b FR-8) ----------

const HOSTED_PROJECT = "hosted";
const NO_DETAIL = "—";
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;

// The first non-empty line of an error, ANSI removed, trimmed, at most 200 chars; null if none.
function hostedErrorLine(result) {
  const e = result?.error ?? (Array.isArray(result?.errors) ? result.errors[0] : undefined);
  const raw = typeof e?.message === "string" && e.message !== ""
    ? e.message
    : typeof e?.value === "string" && e.value !== "" ? e.value : "";
  const line = raw.replace(ANSI, "").split(/\r?\n/).map((l) => l.trim()).find((l) => l !== "");
  return line ? line.slice(0, MAX_ERROR_CHARS) : null;
}

function detailAnnotation(list) {
  if (!Array.isArray(list)) return null;
  const a = list.find((x) => x?.type === "detail" && typeof x.description === "string" && x.description !== "");
  return a ? a.description : null;
}

// passed → pass; failed, timedOut, interrupted and skipped → fail. The last result decides
// (a retry that passed is a pass); with no results, the test's own status does.
// `listed` is true when the project rows already list the test in "Failed tests" (FR-4 N2):
// every status readPlaywright counts as failed, i.e. not expected, skipped or flaky.
function hostedRow(test) {
  const results = Array.isArray(test.results) ? test.results : [];
  const last = results[results.length - 1];
  const passed = last ? last.status === "passed" : test.status === "expected";
  const detail = detailAnnotation(test.annotations) ?? detailAnnotation(last?.annotations) ?? hostedErrorLine(last) ?? NO_DETAIL;
  const listed = !["expected", "skipped", "flaky"].includes(test.status);
  return { result: passed ? "pass" : "fail", detail, listed };
}

// ---------- Markdown ----------

const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

function istNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} IST`;
}

function build(opts) {
  const env = process.env;
  const runUrl = env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
    ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
    : "not set (not a GitHub Actions run)";

  const suiteLines = [];
  const failed = []; // { suite, name }
  const flaky = [];
  const outsideFailed = []; // errors outside any test, listed after the test failures
  const hostedTests = new Map(); // FR-8: title → test, from every readable Playwright JSON

  for (const { suite, path } of opts.junit) {
    if (!existsSync(path)) {
      suiteLines.push(`| ${cell(suite)} | — | ${MISSING} | — | — |`);
      continue;
    }
    let r = null;
    try { r = readJunit(path); } catch { r = null; }
    if (!r) {
      suiteLines.push(`| ${cell(suite)} | — | ${UNREADABLE} | — | — |`);
      continue;
    }
    suiteLines.push(`| ${cell(suite)} | ${r.passed} | ${r.failed} | ${r.skipped} | ${r.flaky} |`);
    for (const name of r.failedNames) failed.push({ suite, name });
  }

  for (const path of opts.playwright) {
    if (!existsSync(path)) {
      suiteLines.push(`| playwright | — | ${MISSING} | — | — |`);
      continue;
    }
    let pw;
    try { pw = readPlaywright(path); } catch {
      suiteLines.push(`| playwright | — | ${UNREADABLE} | — | — |`);
      continue;
    }
    for (const [title, t] of pw.hosted) if (!hostedTests.has(title)) hostedTests.set(title, t);
    for (const [name, p] of pw.projects) {
      suiteLines.push(`| ${cell(name)} | ${p.passed} | ${p.failed} | ${p.skipped} | ${p.flaky} |`);
      for (const n of p.failedNames) failed.push({ suite: name, name: n });
      for (const n of p.flakyNames) flaky.push({ suite: name, name: n });
    }
    if (pw.errors.length > 0) {
      suiteLines.push(`| ${OUTSIDE_TESTS} | — | ${pw.errors.length} | — | — |`);
      for (const line of pw.errors) outsideFailed.push({ suite: OUTSIDE_TESTS, name: line });
    }
  }

  failed.push(...outsideFailed);

  const hostedLines = [];
  const hostedData = []; // FR-4 N1: the same rows for --hosted-json
  for (const name of opts.hostedRows) {
    const t = hostedTests.get(name);
    if (!t) {
      hostedLines.push(`| ${cell(name)} | ${MISSING} | ${NO_DETAIL} |`);
      hostedData.push({ name, result: MISSING, detail: NO_DETAIL });
      failed.push({ suite: HOSTED_PROJECT, name });
      continue;
    }
    const row = hostedRow(t);
    hostedLines.push(`| ${cell(name)} | ${row.result} | ${cell(row.detail)} |`);
    hostedData.push({ name, result: row.result, detail: row.detail });
    // FR-4 N2: a failed test is already listed by its full title; a skipped one is not.
    if (row.result !== "pass" && !row.listed) failed.push({ suite: HOSTED_PROJECT, name });
  }

  // FR-4 N2: identical "suite: name" lines are listed once, in first-seen order.
  const failedLines = [...new Set(failed.map((f) => `- ${f.suite}: ${f.name}`))];

  const hasInputs = opts.junit.length > 0 || opts.playwright.length > 0;
  const docsOnly = !hasInputs && opts.jobs.length > 0 && opts.jobs.every((j) => j.result === "skipped");

  const out = [];
  out.push(`## Regression summary: ${opts.target || "(no target)"}`, "");
  out.push(`- Target: ${opts.target || "(no target)"}`);
  out.push(`- Tested commit: ${env.GITHUB_SHA || "not set"}`);
  // On a pull_request run GITHUB_SHA is GitHub's merge commit; PR_HEAD_SHA is the PR's head.
  const prHead = (env.PR_HEAD_SHA ?? "").trim();
  if (prHead) out.push(`- PR head: ${prHead}`);
  out.push(`- Base URL: ${opts.baseUrl || "not set"}`);
  out.push(`- Run: ${runUrl}`);
  const attempt = Number.parseInt(env.GITHUB_RUN_ATTEMPT ?? "", 10);
  if (Number.isFinite(attempt) && attempt > 1) out.push(`- Run attempt: ${attempt}`);
  out.push(`- Date: ${istNow()}`, "");

  if (docsOnly) out.push(DOCS_ONLY, "");

  if (suiteLines.length > 0) {
    out.push("| Suite | Passed | Failed | Skipped | Flaky |", "|---|---:|---:|---:|---:|", ...suiteLines, "");
  }

  if (opts.hostedRows.length > 0) {
    out.push(`## Hosted checks (${opts.target || "(no target)"})`, "| Check | Result | Detail |", "|---|---|---|", ...hostedLines, "");
  }

  if (opts.jobs.length > 0) {
    out.push("| Job | Result |", "|---|---|");
    for (const j of opts.jobs) out.push(`| ${cell(j.name)} | ${cell(j.result)} |`);
    out.push("");
  }

  if (failedLines.length > 0) {
    const shown = failedLines.slice(0, MAX_FAILED_NAMES);
    const heading = failedLines.length > shown.length
      ? `Failed tests (first ${shown.length} of ${failedLines.length}):`
      : `Failed tests (${failedLines.length}):`;
    out.push(heading, ...shown, "");
  }

  if (flaky.length > 0) {
    out.push(`Flaky tests, passed only on a retry (${flaky.length}):`, ...flaky.map((f) => `- ${f.suite}: ${f.name}`), "");
  }

  const md = out.join("\n").replace(/\n+$/, "\n");
  const hosted = opts.hostedRows.length > 0 ? { target: opts.target, rows: hostedData } : null;
  return { md, hosted };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  let md;
  let hosted = null;
  try {
    ({ md, hosted } = build(opts));
  } catch (e) {
    md = `## Regression summary\n\nThe summary could not be built: ${e?.message ?? e}\n`;
  }
  process.stdout.write(md);
  if (opts.out) {
    try {
      const out = resolve(opts.out);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, md);
    } catch (e) {
      console.error(`regression-summary: could not write ${opts.out}: ${e?.message ?? e}`);
    }
  } else {
    console.error("regression-summary: no --out given; printed to stdout only.");
  }
  // FR-4 N1: written only with --hosted-row; a failed write leaves the gate to fail on the file.
  if (opts.hostedJson && hosted) {
    try {
      const path = resolve(opts.hostedJson);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `${JSON.stringify(hosted, null, 2)}\n`);
    } catch (e) {
      console.error(`regression-summary: could not write ${opts.hostedJson}: ${e?.message ?? e}`);
    }
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${md}`);
    } catch (e) {
      console.error(`regression-summary: could not append to GITHUB_STEP_SUMMARY: ${e?.message ?? e}`);
    }
  }
}

try { main(); } catch (e) { console.error(`regression-summary: ${e?.message ?? e}`); }
// exitCode rather than process.exit(), so buffered stdout on a pipe is not cut off.
process.exitCode = 0;
