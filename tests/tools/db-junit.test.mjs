// AC-4 / FR-2: tests/db-junit.mjs turns captured tests/run.sh output into JUnit.
// Each case copies db-junit.mjs into a temp tree whose run.sh replays one captured
// file from fixtures/run-sh/ and exits with its recorded code (exit-codes.json).
// db-junit.mjs must find run.sh next to itself, so it runs from <tmp>/web, as `npm run test:db` does.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "..", "db-junit.mjs");
const FIXTURES = join(HERE, "fixtures", "run-sh");
const EXIT_CODES = JSON.parse(readFileSync(join(FIXTURES, "exit-codes.json"), "utf8"));
const OUT = "test-results/db/junit.xml"; // same relative --out as the FR-1 test:db script
const SKIPPED_NAME = "checks after the first failure did not run";
const MIGRATIONS_TEXT = "every migration ran a second time without error";
const MIN_CHECKS = 897;

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

function capture(name) {
  return readFileSync(join(FIXTURES, `${name}.txt`), "utf8");
}
function linesOf(text) {
  return text.split("\n").filter((l, i, a) => !(l === "" && i === a.length - 1));
}

// What db-junit should report as passed, worked out from the capture: classname = file, or migrations.
function expectedPasses(text) {
  let file = null;
  const out = [];
  for (const line of linesOf(text)) {
    if (line.startsWith("## ")) file = line.slice(3);
    else if (line.startsWith("ok  ")) {
      const name = line.slice(4);
      out.push({ classname: name === MIGRATIONS_TEXT ? "migrations" : file, name });
    }
  }
  return out;
}

function runCase(text, exitCode) {
  if (!existsSync(SCRIPT)) throw new Error(`Cannot find module '${SCRIPT}' (copy step: tests/db-junit.mjs is missing)`);
  const root = mkdtempSync(join(tmpdir(), "db-junit-"));
  temps.push(root);
  mkdirSync(join(root, "tests"));
  mkdirSync(join(root, "web"));
  copyFileSync(SCRIPT, join(root, "tests", "db-junit.mjs"));
  writeFileSync(join(root, "tests", "capture.txt"), text);
  writeFileSync(
    join(root, "tests", "run.sh"),
    [
      "#!/bin/bash",
      'here="$(dirname "$0")"',
      'printf "%s" "${TESTS_FILE_MARKERS-unset}" > "$here/markers-env.txt"',
      'cat "$here/capture.txt"',
      `exit ${exitCode}`,
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  const env = { ...process.env };
  delete env.TESTS_FILE_MARKERS;
  const r = spawnSync(process.execPath, [join(root, "tests", "db-junit.mjs"), "--out", OUT], {
    cwd: join(root, "web"),
    env,
    encoding: "utf8",
    timeout: 60_000,
  });
  if (r.error) throw r.error;
  const xmlPath = join(root, "web", OUT);
  const xml = existsSync(xmlPath) ? readFileSync(xmlPath, "utf8") : null;
  const markersPath = join(root, "tests", "markers-env.txt");
  return {
    status: r.status,
    signal: r.signal,
    stdout: r.stdout,
    stderr: r.stderr,
    xml,
    markersEnv: existsSync(markersPath) ? readFileSync(markersPath, "utf8") : null,
  };
}

// ---- A small strict XML reader: rejects raw < or & in text and attributes, raw ]]> in text,
// ---- unknown entities, illegal control characters, unbalanced tags and trailing content.
function parseXml(src) {
  assert.equal(typeof src, "string", "JUnit file was not written");
  const bad = src.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/);
  if (bad) throw new Error(`illegal XML character U+${bad[0].charCodeAt(0).toString(16).padStart(4, "0")}`);
  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  const REF = /&(amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/g;
  const decode = (s, where) => {
    if (/&(?!(amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);)/.test(s)) throw new Error(`raw & in ${where}: ${JSON.stringify(s.slice(0, 120))}`);
    return s.replace(REF, (_, e) =>
      e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e]);
  };
  let i = 0;
  const fail = (msg) => { throw new Error(`invalid XML at ${i}: ${msg}: ${JSON.stringify(src.slice(i, i + 60))}`); };
  const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
  const misc = () => {
    for (;;) {
      ws();
      if (src.startsWith("<?", i)) { const e = src.indexOf("?>", i); if (e < 0) fail("unclosed <?"); i = e + 2; }
      else if (src.startsWith("<!--", i)) { const e = src.indexOf("-->", i); if (e < 0) fail("unclosed comment"); i = e + 3; }
      else return;
    }
  };
  const NAME = /[A-Za-z_:][-A-Za-z0-9_:.]*/y;
  const name = () => { NAME.lastIndex = i; const m = NAME.exec(src); if (!m) fail("expected a name"); i = NAME.lastIndex; return m[0]; };
  const element = () => {
    if (src[i] !== "<") fail("expected <");
    i++;
    const el = { name: name(), attrs: {}, children: [], text: "" };
    for (;;) {
      ws();
      if (src.startsWith("/>", i)) { i += 2; return el; }
      if (src[i] === ">") { i++; break; }
      const a = name();
      ws(); if (src[i] !== "=") fail("expected ="); i++; ws();
      const q = src[i];
      if (q !== '"' && q !== "'") fail("expected a quoted attribute value");
      const e = src.indexOf(q, i + 1);
      if (e < 0) fail("unclosed attribute");
      const raw = src.slice(i + 1, e);
      if (raw.includes("<")) fail(`raw < in attribute ${a}`);
      if (a in el.attrs) fail(`duplicate attribute ${a}`);
      el.attrs[a] = decode(raw, `attribute ${a}`);
      i = e + 1;
    }
    for (;;) {
      if (i >= src.length) fail(`unclosed <${el.name}>`);
      if (src.startsWith("</", i)) {
        i += 2;
        const n = name();
        if (n !== el.name) fail(`</${n}> closes <${el.name}>`);
        ws(); if (src[i] !== ">") fail("expected >"); i++;
        return el;
      }
      if (src.startsWith("<![CDATA[", i)) {
        const e = src.indexOf("]]>", i + 9);
        if (e < 0) fail("unclosed CDATA");
        el.text += src.slice(i + 9, e);
        i = e + 3;
      } else if (src.startsWith("<!--", i)) {
        const e = src.indexOf("-->", i); if (e < 0) fail("unclosed comment"); i = e + 3;
      } else if (src[i] === "<") {
        el.children.push(element());
      } else {
        let e = src.indexOf("<", i);
        if (e < 0) e = src.length;
        const raw = src.slice(i, e);
        if (raw.includes("]]>")) fail("raw ]]> in text");
        el.text += decode(raw, `text of <${el.name}>`);
        i = e;
      }
    }
  };
  misc();
  const root = element();
  misc();
  if (i !== src.length) fail("content after the root element");
  return root;
}

function all(el, name, out = []) {
  if (el.name === name) out.push(el);
  for (const c of el.children) all(c, name, out);
  return out;
}
function child(tc, name) {
  return tc.children.find((c) => c.name === name);
}
function kindOf(tc) {
  if (child(tc, "failure")) return "failed";
  if (child(tc, "error")) return "error";
  if (child(tc, "skipped")) return "skipped";
  return "passed";
}

function report(res) {
  const doc = parseXml(res.xml);
  const cases = all(doc, "testcase");
  const by = (k) => cases.filter((tc) => kindOf(tc) === k);
  return { doc, cases, passed: by("passed"), failed: by("failed"), errors: by("error"), skipped: by("skipped") };
}

// Checks every case shares: markers on, every line echoed, the file written, valid JUnit with honest totals.
function common(get, text) {
  test("runs run.sh with TESTS_FILE_MARKERS=1", () => {
    assert.equal(get().res.markersEnv, "1");
  });
  test("echoes every run.sh line to stdout, in order", () => {
    const out = linesOf(get().res.stdout);
    let j = 0;
    for (const line of linesOf(text)) {
      while (j < out.length && out[j] !== line) j++;
      assert.ok(j < out.length, `line not echoed (or out of order): ${JSON.stringify(line)}`);
      j++;
    }
  });
  test("writes the JUnit file at the relative --out path, creating its folders", () => {
    assert.equal(typeof get().res.xml, "string");
  });
  test("the JUnit file is well-formed XML", () => {
    assert.doesNotThrow(() => parseXml(get().res.xml));
  });
  test("each <testsuite> has tests/failures/errors/skipped totals that match its testcases", () => {
    const suites = all(get().rep.doc, "testsuite");
    assert.ok(suites.length >= 1, "no <testsuite>");
    let total = 0;
    for (const s of suites) {
      const cs = all(s, "testcase");
      total += cs.length;
      assert.equal(Number(s.attrs.tests), cs.length, "tests");
      assert.equal(Number(s.attrs.failures), cs.filter((c) => kindOf(c) === "failed").length, "failures");
      assert.equal(Number(s.attrs.errors), cs.filter((c) => kindOf(c) === "error").length, "errors");
      assert.equal(Number(s.attrs.skipped), cs.filter((c) => kindOf(c) === "skipped").length, "skipped");
    }
    assert.equal(total, get().rep.cases.length);
  });
}

function passesMatch(get, text) {
  test("one passed testcase per `ok` line: name = text, classname = file (migrations for the last line)", () => {
    const got = get().rep.passed.map((tc) => ({ classname: tc.attrs.classname, name: tc.attrs.name }));
    assert.deepEqual(got, expectedPasses(text));
  });
}

function suiteFor(label, text, exitCode, body) {
  describe(label, () => {
    // Run once, on first use. A setup error (e.g. db-junit.mjs missing) is rethrown in every test,
    // so each one fails with that reason instead of being cancelled by a failed hook.
    let state;
    let setupError;
    const get = () => {
      if (setupError) throw setupError;
      if (!state) {
        try {
          const res = runCase(text, exitCode);
          let rep;
          try { rep = report(res); } catch { rep = { doc: { name: "", attrs: {}, children: [] }, cases: [], passed: [], failed: [], errors: [], skipped: [] }; }
          state = { res, rep };
        } catch (e) {
          setupError = e;
          throw e;
        }
      }
      return state;
    };
    common(get, text);
    passesMatch(get, text);
    body(get);
  });
}

const bodyText = (tc, kind) => (child(tc, kind)?.text ?? "");
const messageOf = (tc, kind) => (child(tc, kind)?.attrs.message ?? "");
const bodyLines = (tc, kind) => bodyText(tc, kind).split("\n").map((l) => l.replace(/\r$/, ""));

// ---------------------------------------------------------------- pass.txt (real run, exit 0)
const PASS = capture("pass");
suiteFor("pass.txt (real run, all checks pass)", PASS, EXIT_CODES.pass, (get) => {
  test(`${MIN_CHECKS} passed testcases`, () => assert.equal(get().rep.passed.length, MIN_CHECKS));
  test("no failed, error or skipped testcases", () => {
    const r = get().rep;
    assert.deepEqual([r.failed.length, r.errors.length, r.skipped.length], [0, 0, 0]);
  });
  test("classnames are the seven SQL files, the two race scripts, the parity manifest and migrations", () => {
    assert.deepEqual([...new Set(get().rep.passed.map((tc) => tc.attrs.classname))],
      ["tests/foundation.sql", "tests/settings.sql", "tests/leads.sql", "tests/grants.sql", "tests/rls.sql", "tests/approvals.sql", "tests/proposals.sql", "tests/approvals-race.sh", "tests/proposals-race.sh", "tests/parity/manifest.sql", "migrations"]);
  });
  test("exits 0 (the recorded code)", () => {
    assert.equal(EXIT_CODES.pass, 0);
    assert.equal(get().res.status, 0);
  });
});

// ---------------------------------------------------------------- fail.txt (real run, negative control, exit 3)
const FAIL = capture("fail");
suiteFor("fail.txt (real run with select _t(false,'negative control') appended to leads.sql)", FAIL, EXIT_CODES.fail, (get) => {
  test("190 passed testcases", () => assert.equal(get().rep.passed.length, 190));
  test("exactly 1 failed testcase", () => assert.equal(get().rep.failed.length, 1));
  test("the failed testcase carries the message", () => {
    assert.ok(messageOf(get().rep.failed[0], "failure").includes("FAIL: negative control"),
      `message: ${JSON.stringify(messageOf(get().rep.failed[0], "failure"))}`);
  });
  test("the failed testcase's body holds the CONTEXT line that followed", () => {
    assert.ok(bodyLines(get().rep.failed[0], "failure").includes("CONTEXT:  PL/pgSQL function _t(boolean,text) line 1 at RAISE"));
  });
  test("the failed testcase's classname is tests/leads.sql", () => {
    assert.equal(get().rep.failed[0]?.attrs.classname, "tests/leads.sql");
  });
  test(`exactly 1 skipped testcase, named "${SKIPPED_NAME}"`, () => {
    assert.deepEqual(get().rep.skipped.map((tc) => tc.attrs.name), [SKIPPED_NAME]);
  });
  test("no error testcase (a case was captured, and the floor applies only to exit 0)", () => {
    assert.equal(get().rep.errors.length, 0);
  });
  test("exits non-zero with run.sh's code (3, the recorded code)", () => {
    assert.equal(EXIT_CODES.fail, 3);
    assert.notEqual(get().res.status, 0);
    assert.equal(get().res.status, 3);
  });
});

// ---------------------------------------------------------------- refused.txt (_fails that wasn't refused)
const REFUSED = capture("refused");
suiteFor("refused.txt (FAIL (should have been refused))", REFUSED, EXIT_CODES.refused, (get) => {
  test("exactly 1 failed testcase", () => assert.equal(get().rep.failed.length, 1));
  test("the failed testcase carries the should-have-been-refused message", () => {
    assert.ok(messageOf(get().rep.failed[0], "failure").includes("FAIL (should have been refused): negative refused control"),
      `message: ${JSON.stringify(messageOf(get().rep.failed[0], "failure"))}`);
  });
  test("the failed testcase's body holds the CONTEXT line", () => {
    assert.ok(bodyLines(get().rep.failed[0], "failure").includes("CONTEXT:  PL/pgSQL function _fails(text,text) line 1 at RAISE"));
  });
  test(`exactly 1 skipped testcase, named "${SKIPPED_NAME}"`, () => {
    assert.deepEqual(get().rep.skipped.map((tc) => tc.attrs.name), [SKIPPED_NAME]);
  });
  test("no error testcase", () => assert.equal(get().rep.errors.length, 0));
  test("exits with run.sh's code (3, the recorded code)", () => {
    assert.equal(EXIT_CODES.refused, 3);
    assert.equal(get().res.status, 3);
  });
});

// ---------------------------------------------------------------- error.txt (non-FAIL ERROR)
const ERROR = capture("error");
suiteFor("error.txt (an ERROR that is not a FAIL)", ERROR, EXIT_CODES.error, (get) => {
  test("exactly 1 error testcase and no failed testcase", () => {
    assert.deepEqual([get().rep.errors.length, get().rep.failed.length], [1, 0]);
  });
  test("the error testcase carries the error message", () => {
    assert.ok(messageOf(get().rep.errors[0], "error").includes('column "nosuch_column" does not exist'),
      `message: ${JSON.stringify(messageOf(get().rep.errors[0], "error"))}`);
  });
  test("the error testcase's body holds the LINE line that followed", () => {
    assert.ok(bodyLines(get().rep.errors[0], "error").includes("LINE 1: select nosuch_column from leads;"));
  });
  test("the error testcase's classname is tests/leads.sql", () => {
    assert.equal(get().rep.errors[0]?.attrs.classname, "tests/leads.sql");
  });
  test(`exactly 1 skipped testcase, named "${SKIPPED_NAME}"`, () => {
    assert.deepEqual(get().rep.skipped.map((tc) => tc.attrs.name), [SKIPPED_NAME]);
  });
  test("exits with run.sh's code (3, the recorded code)", () => {
    assert.equal(EXIT_CODES.error, 3);
    assert.equal(get().res.status, 3);
  });
});

// ---------------------------------------------------------------- empty.txt (no output, exit 2)
const EMPTY = capture("empty");
suiteFor("empty.txt (no output, exit 2)", EMPTY, EXIT_CODES.empty, (get) => {
  test("no passed or failed testcase", () => {
    assert.deepEqual([get().rep.passed.length, get().rep.failed.length], [0, 0]);
  });
  test("exactly 1 error testcase (no captured case)", () => assert.equal(get().rep.errors.length, 1));
  test(`exactly 1 skipped testcase, named "${SKIPPED_NAME}"`, () => {
    assert.deepEqual(get().rep.skipped.map((tc) => tc.attrs.name), [SKIPPED_NAME]);
  });
  test("exits with run.sh's code (2, the recorded code; the capture is empty)", () => {
    assert.equal(EMPTY, "");
    assert.equal(EXIT_CODES.empty, 2);
    assert.equal(get().res.status, 2);
  });
});

// ---------------------------------------------------------------- pass.txt without its last line, exit 3:
// no captured case, so the error testcase holds the last 50 lines (empty.txt has no lines to show this).
const NO_CASE = linesOf(PASS).slice(0, -1).join("\n") + "\n";
suiteFor("pass.txt minus the migrations line, exit 3 (no captured case: last 50 lines)", NO_CASE, 3, (get) => {
  const lines = linesOf(NO_CASE);
  const last50 = lines.slice(-50);
  const before50 = lines.at(-51);
  test("896 passed testcases and no failed testcase", () => {
    assert.deepEqual([get().rep.passed.length, get().rep.failed.length], [896, 0]);
  });
  test("exactly 1 error testcase", () => assert.equal(get().rep.errors.length, 1));
  test("its body holds each of the last 50 lines", () => {
    const got = bodyLines(get().rep.errors[0], "error");
    for (const l of last50) assert.ok(got.includes(l), `missing from the body: ${JSON.stringify(l)}`);
  });
  test("its body holds no line before the last 50", () => {
    assert.ok(lines.length > 50 && !last50.includes(before50), "precondition: the 51st-from-last line is distinct");
    assert.ok(!bodyLines(get().rep.errors[0], "error").includes(before50));
  });
  test(`exactly 1 skipped testcase, named "${SKIPPED_NAME}"`, () => {
    assert.deepEqual(get().rep.skipped.map((tc) => tc.attrs.name), [SKIPPED_NAME]);
  });
  test("exits with run.sh's code (3)", () => assert.equal(get().res.status, 3));
});

// ---------------------------------------------------------------- short.txt (896 passes, exit 0: the floor)
const SHORT = capture("short");
suiteFor(`short.txt (896 passes, exit 0, below MIN_CHECKS = ${MIN_CHECKS})`, SHORT, EXIT_CODES.short, (get) => {
  test("896 passed testcases (the capture has 896 ok lines)", () => {
    assert.equal(linesOf(SHORT).filter((l) => l.startsWith("ok  ")).length, 896);
    assert.equal(get().rep.passed.length, 896);
  });
  test("exactly 1 error testcase (the floor) and no failed testcase", () => {
    assert.deepEqual([get().rep.errors.length, get().rep.failed.length], [1, 0]);
  });
  test("the floor error names the count and the floor", () => {
    const tc = get().rep.errors[0];
    const said = `${messageOf(tc, "error")}\n${bodyText(tc, "error")}`;
    assert.ok(said.includes("896") && said.includes(String(MIN_CHECKS)), `floor error: ${JSON.stringify(said)}`);
  });
  test("no skipped testcase (run.sh exited 0)", () => assert.equal(get().rep.skipped.length, 0));
  test("exits 1, although run.sh exited 0 (the recorded code)", () => {
    assert.equal(EXIT_CODES.short, 0);
    assert.equal(get().res.status, 1);
  });
});

// ---------------------------------------------------------------- escape.txt (<&"'> and ]]> in names and messages)
const ESCAPE = capture("escape");
suiteFor("escape.txt (<&\"'> and ]]> in names, messages and bodies)", ESCAPE, EXIT_CODES.escape, (get) => {
  test("no raw <&\" sequence reaches the XML", () => {
    assert.ok(!get().res.xml.includes('<&"'));
  });
  test("passed names decode back to the exact text", () => {
    const names = get().rep.passed.map((tc) => tc.attrs.name);
    assert.ok(names.includes(`escape check <&"'> ]]> passes`), JSON.stringify(names));
    assert.ok(names.includes(`escape refusal <&"'>  [refused: division by zero]`), JSON.stringify(names));
  });
  test("exactly 1 failed testcase whose message decodes back to the exact text", () => {
    assert.equal(get().rep.failed.length, 1);
    assert.ok(messageOf(get().rep.failed[0], "failure").includes(`FAIL: escape control <&"'> ]]> fails`),
      `message: ${JSON.stringify(messageOf(get().rep.failed[0], "failure"))}`);
  });
  test("the failed testcase's body holds the CONTEXT block, special characters decoded back", () => {
    const got = bodyLines(get().rep.failed[0], "failure");
    for (const l of [
      "CONTEXT:  PL/pgSQL function _t(boolean,text) line 1 at RAISE",
      `SQL statement "select _t(false, 'escape control <&"''> ]]> fails')"`,
      "PL/pgSQL function inline_code_block line 1 at EXECUTE",
    ]) assert.ok(got.includes(l), `missing from the body: ${JSON.stringify(l)}`);
  });
  test(`exactly 1 skipped testcase, named "${SKIPPED_NAME}"`, () => {
    assert.deepEqual(get().rep.skipped.map((tc) => tc.attrs.name), [SKIPPED_NAME]);
  });
  test("exits with run.sh's code (3, the recorded code)", () => {
    assert.equal(EXIT_CODES.escape, 3);
    assert.equal(get().res.status, 3);
  });
  // The strict reader itself, so "well-formed" can't pass by accident. Inside this suite so it
  // runs only once db-junit.mjs exists (a new test must not pass before the code it proves).
  test("the XML reader accepts escaped text and attributes", () => {
    get();
    const d = parseXml(`<?xml version="1.0"?><a x="&lt;&amp;&quot;&apos;&gt;">&lt;&amp;"'&gt;<b/></a>`);
    assert.equal(d.attrs.x, `<&"'>`);
    assert.equal(d.text, `<&"'>`);
  });
  for (const [label, bad] of [
    ["raw & in text", `<a>x & y</a>`],
    ["raw < in attribute", `<a x="<"/>`],
    ["raw quote in attribute", `<a x="say "hi""/>`],
    ["raw ]]> in text", `<a>x ]]> y</a>`],
    ["unbalanced tags", `<a><b></a>`],
    ["unknown entity", `<a>&nbsp;</a>`],
    ["control character", `<a>\u0001</a>`],
    ["two roots", `<a/><b/>`],
  ]) {
    test(`the XML reader rejects ${label}`, () => {
      get();
      assert.throws(() => parseXml(bad));
    });
  }
});
