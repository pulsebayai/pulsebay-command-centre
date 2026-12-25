#!/usr/bin/env node
// After a failed dev regression run, prints the text of the page each failed browser test was on.
// Playwright already saves it (error-context.md, listed in results.json), but only inside the run's
// artifact; this puts it in the job log.
//
// Usage (regression.yml, from the repo root, dev only):
//   node scripts/failed-pages.mjs --target dev --results web/test-results/e2e/results.json
//
// - Dev only: any other target prints one line and no page text. Dev's data is made up.
// - A failed expect saves the page that check was looking at. Any other failure (a click that timed
//   out) saves the first open page, which in a test with two signed-in people may be the other
//   person's; the output says which of the two it is.
// - Hidden (over-hiding is accepted; leaking is not): what is typed in code, key, password, token
//   and unnamed boxes, <code> elements (the authenticator key), runs of 6 or more digits, tokens and long random
//   strings, web addresses, link queries, hosts and IPs, and any email that isn't @example.test.
// - At most 5 tests, 120 lines a page and 200 characters a line. Open dialogs and alerts are kept
//   first, then the end of the page (where messages appear), then the top.
// - Always exits 0, and on an internal error prints no page text. Node built-ins only.
import { readFileSync } from "node:fs";
import { maskError } from "./mask-error.mjs";

const MAX_TESTS = 5;
const MAX_LINES = 120;
const TAIL_LINES = 40;
const MAX_CHARS = 200;
const MAX_RAW_CHARS = 2000; // a longer line is cut at a space before hiding, so the patterns stay fast
const HIDDEN = "<hidden>";

// ---------- hiding ----------

// "- textbox "6-digit code" [active]: 123456": indent, role, name, attributes, the value.
const NODE_RE = /^(\s*)- '?([a-z]+)(?: "((?:[^"\\]|\\.)*)")?((?: \[[^\]]*\])*)'?(?::(?:\s+(.*))?)?$/;
const INPUT_ROLES = ["textbox", "searchbox", "spinbutton", "combobox"];
const SECRET_NAME_RE = /code|key|password|secret|token|otp/i;

function maskText(line) {
  return maskError(
    line
      .replace(/(\/url:\s*"?[^\s"?#]*)[?#][^\s"]*/g, `$1?${HIDDEN}`)
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"]*/gi, HIDDEN)
      .replace(/\b(bearer)(\s+)[^\s"',]+/gi, `$1$2${HIDDEN}`)
      .replace(/(password|secret|token|api[ _-]?key|otp|code)(\s*[:=]\s*)[^\s"',]+/gi, `$1$2${HIDDEN}`)
      .replace(/eyJ[\w-]*(?:\.[\w-]*)*/g, HIDDEN)
      .replace(/\bsb_[\w-]+/g, HIDDEN),
  )
    .replace(/[\w.+-]+@[\w.-]+/g, (m) => (/@example\.test$/i.test(m) ? m : "<email>"))
    .replace(/[\w+=-]{20,}/g, HIDDEN)
    .replace(/\b[A-Z2-7]{16,}\b/g, HIDDEN)
    .replace(/\d{6,}/g, HIDDEN)
    .replace(/(?<!\d)\d{3}[ -]\d{3}(?!\d)/g, HIDDEN);
}

/** The page's lines with everything sensitive hidden, and which of them belong to a dialog or an alert. */
function readPage(page) {
  let secretIndent = -1; // inside a secret box or a <code> element: everything deeper is hidden
  let importantIndent = -1;
  // eslint-disable-next-line no-control-regex
  const lines = page.replace(/\u001b\[[0-9;]*m/g, "").split(/\r?\n/).map((l) => l.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")).map(shorten);
  return lines.map((line) => {
    const indent = line.length - line.trimStart().length;
    if (indent <= secretIndent) secretIndent = -1;
    if (indent <= importantIndent) importantIndent = -1;
    const [, , role, name = "", , value] = NODE_RE.exec(line) ?? [];
    if (importantIndent < 0 && ["dialog", "alertdialog", "alert", "status"].includes(role)) importantIndent = indent;
    const important = importantIndent >= 0;
    if (secretIndent >= 0) return { text: `${" ".repeat(indent)}- ${HIDDEN}`, important };
    let text = line;
    if (role === "code" || (INPUT_ROLES.includes(role) && (!name || SECRET_NAME_RE.test(name)))) {
      secretIndent = indent;
      if (value) text = `${line.slice(0, line.length - value.length)}${HIDDEN}`;
    }
    return { text: cut(maskText(text).replace(/##\[/g, "## [")), important };
  });
}
/** Cuts a very long line at its last space, so a secret at the cut is dropped whole. */
function shorten(line) {
  if (line.length <= MAX_RAW_CHARS) return line;
  const head = line.slice(0, MAX_RAW_CHARS);
  return `${head.slice(0, head.lastIndexOf(" ") + 1)}…`;
}
const cut = (s) => (s.length > MAX_CHARS ? `${s.slice(0, MAX_CHARS - 1)}…` : s);

// ---------- choosing lines ----------

function pageLines(page) {
  const lines = readPage(page);
  const all = lines.map((_, i) => i);
  const keep = new Set();
  const order = [...all.filter((i) => lines[i].important), ...all.slice(-TAIL_LINES), ...all];
  for (const i of order) if (keep.size < MAX_LINES) keep.add(i);
  const out = [];
  let left = 0;
  const gap = () => { if (left) out.push(`  … ${left} lines left out`); left = 0; };
  for (const i of all) {
    if (keep.has(i)) { gap(); out.push(`  | ${lines[i].text}`); } else left++;
  }
  gap();
  return out;
}

// ---------- reading Playwright's files ----------

/** Failed tests of results.json: { name, contexts: [path] }. */
function failedTests(data) {
  const out = [];
  const walk = (suite, titles) => {
    const path = suite.title ? [...titles, suite.title] : titles;
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        if (t.status !== "unexpected") continue;
        const last = (t.results ?? []).at(-1);
        const contexts = (last?.attachments ?? []).filter((a) => a.name === "error-context" && a.path).map((a) => a.path);
        out.push({ name: `[${t.projectName}] ${[...path, spec.title].join(" › ")}`, contexts: [...new Set(contexts)] });
      }
    }
    for (const child of suite.suites ?? []) walk(child, path);
  };
  for (const s of data.suites ?? []) walk(s, []);
  return out;
}

/** The page snapshots of one error-context.md: { label, page }. The test's source is never read. */
function snapshots(path) {
  let md;
  try { md = readFileSync(path, "utf8"); } catch { return []; }
  const [body] = md.split("\n# Test source\n");
  return [...body.matchAll(/^```yaml\n([\s\S]*?)\n```$/gm)].map((m) => ({
    label: body.slice(0, m.index).includes("\n# Page snapshot\n")
      ? "the first open page when the test ended; the test may have been using another"
      : "the page when the check failed",
    page: m[1],
  }));
}

function report(target, resultsPath) {
  if (target !== "dev") return ["Page text is printed only for dev."];
  let data;
  try { data = JSON.parse(readFileSync(resultsPath, "utf8")); } catch { return ["Could not read the browser test results, so there is no page text."]; }
  const failed = failedTests(data);
  if (failed.length === 0) return ["No failed browser tests."];
  const out = ["What was on the page when each browser test failed (codes, keys and addresses hidden):"];
  for (const t of failed.slice(0, MAX_TESTS)) {
    out.push("", t.name);
    const pages = t.contexts.flatMap(snapshots);
    if (pages.length === 0) out.push("  no page text was saved (no page was open, or the test stopped early)");
    for (const p of pages) out.push(`  ${p.label}:`, ...pageLines(p.page));
  }
  if (failed.length > MAX_TESTS) out.push("", `${failed.length - MAX_TESTS} more failed tests are not shown.`);
  return out;
}

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? "" : (process.argv[i + 1] ?? "");
};
let out;
try { out = report(arg("--target"), arg("--results")); } catch { out = ["The page text could not be read safely, so it is not printed."]; }
process.stdout.write(`${out.join("\n")}\n`);
