#!/usr/bin/env node
// FR-2: run tests/run.sh with file markers on, echo every line, and write JUnit.
//   node tests/db-junit.mjs --out <path>        (path is relative to the current folder)
// - `ok  <text>`              → passed testcase; classname = the `## <file>` above it, or
//                               `migrations` for run.sh's last line.
// - `ERROR:` with `FAIL`      → failed testcase; any other `ERROR:` → error testcase.
//                               The CONTEXT/LINE lines that follow go into its body.
// - run.sh exits non-zero     → a skipped "checks after the first failure did not run" testcase,
//                               and, if no failed/error testcase was captured, one error
//                               testcase holding the last 50 lines of output (stdout and stderr).
// - run.sh exits 0 with fewer than MIN_CHECKS passes → an error testcase and exit 1.
// Exits with run.sh's code, or 1 for the floor. No dependencies.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The floor is only ever raised, never lowered.
const MIN_CHECKS = 551;
const TAIL_LINES = 50;
const MIGRATIONS_LINE = "every migration ran a second time without error";
const SKIPPED_NAME = "checks after the first failure did not run";
const RUNNER_CLASS = "tests/run.sh";

function usage(msg) {
  process.stderr.write(`db-junit: ${msg}\nusage: node tests/db-junit.mjs --out <junit.xml>\n`);
  process.exit(2);
}

const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
if (outAt < 0 || !args[outAt + 1]) usage("--out <path> is required");
const outPath = resolve(process.cwd(), args[outAt + 1]);

// run.sh is found next to this file, never relative to the current folder.
const runSh = fileURLToPath(new URL("./run.sh", import.meta.url));
const repoRoot = dirname(dirname(runSh));

// ---- XML
// Characters XML 1.0 can't carry at all are replaced; the five specials are escaped
// everywhere (text and attributes), so no CDATA is needed.
function legal(ch) {
  const c = ch.codePointAt(0);
  if (c < 0x20) return c === 0x09 || c === 0x0a || c === 0x0d;
  return c !== 0xfffe && c !== 0xffff;
}
function esc(s) {
  return Array.from(String(s), (ch) => (legal(ch) ? ch : "\uFFFD"))
    .join("")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// ---- Parse stdout (the check stream) line by line
const cases = [];
let file = RUNNER_CLASS;
let open = null; // the failed/error testcase whose CONTEXT/LINE lines are still arriving
const tail = []; // last TAIL_LINES lines of stdout and stderr, in arrival order

function remember(line) {
  tail.push(line);
  if (tail.length > TAIL_LINES) tail.shift();
}

function onStdoutLine(line) {
  remember(line);
  if (line.startsWith("## ")) {
    file = line.slice(3).trim();
    open = null;
    return;
  }
  if (line.startsWith("ok  ")) {
    const name = line.slice(4);
    cases.push({ kind: "passed", classname: name === MIGRATIONS_LINE ? "migrations" : file, name });
    open = null;
    return;
  }
  const m = /\bERROR:\s+(.*)$/.exec(line);
  if (m) {
    const message = m[1];
    open = { kind: /^FAIL\b/.test(message) ? "failure" : "error", classname: file, name: message, message, body: [line] };
    cases.push(open);
    return;
  }
  // CONTEXT:, LINE n:, the caret line and CONTEXT continuation lines all belong to the open case.
  if (open) open.body.push(line);
}

function lineSplitter(onLine) {
  let buf = "";
  return {
    push(chunk) {
      buf += chunk;
      let n;
      while ((n = buf.indexOf("\n")) >= 0) {
        onLine(buf.slice(0, n).replace(/\r$/, ""));
        buf = buf.slice(n + 1);
      }
    },
    end() {
      if (buf !== "") onLine(buf.replace(/\r$/, ""));
      buf = "";
    },
  };
}

// ---- Run
const started = Date.now();
const child = spawn("bash", [runSh], {
  cwd: repoRoot,
  env: { ...process.env, TESTS_FILE_MARKERS: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
const out = lineSplitter(onStdoutLine);
// stderr is not parsed for checks (run.sh sends each SQL file's output to stdout), but it is
// echoed and kept in the tail: reset.sh and the migration re-run report their errors there.
const err = lineSplitter(remember);
child.stdout.setEncoding("utf8");
child.stderr.setEncoding("utf8");
child.stdout.on("data", (d) => { process.stdout.write(d); out.push(d); });
child.stderr.on("data", (d) => { process.stderr.write(d); err.push(d); });

let spawnError = null;
child.on("error", (e) => { spawnError = e; });
child.on("close", (code, signal) => {
  out.end();
  err.end();
  let exit;
  let why;
  if (spawnError) { exit = 1; why = `could not start ${runSh}: ${spawnError.message}`; }
  else if (code === null) { exit = 1; why = `run.sh was stopped by ${signal}`; }
  else { exit = code; why = `run.sh exited ${code}`; }

  const passed = cases.filter((c) => c.kind === "passed").length;
  const captured = cases.some((c) => c.kind !== "passed");

  if (exit !== 0) {
    if (!captured) {
      cases.push({
        kind: "error",
        classname: RUNNER_CLASS,
        name: "run.sh failed without a captured check",
        message: `${why} with no failed check captured; last ${TAIL_LINES} lines of output follow`,
        body: tail.slice(),
      });
    }
    cases.push({ kind: "skipped", classname: RUNNER_CLASS, name: SKIPPED_NAME, message: why });
  } else if (passed < MIN_CHECKS) {
    cases.push({
      kind: "error",
      classname: RUNNER_CLASS,
      name: "check count floor",
      message: `only ${passed} checks passed; MIN_CHECKS = ${MIN_CHECKS}`,
      body: [`run.sh exited 0 but reported ${passed} passed checks, fewer than MIN_CHECKS = ${MIN_CHECKS}.`],
    });
    exit = 1;
  }

  const count = (k) => cases.filter((c) => c.kind === k).length;
  const seconds = ((Date.now() - started) / 1000).toFixed(3);
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="db" tests="${cases.length}" failures="${count("failure")}" errors="${count("error")}" skipped="${count("skipped")}" time="${seconds}">`,
    `  <testsuite name="db" tests="${cases.length}" failures="${count("failure")}" errors="${count("error")}" skipped="${count("skipped")}" time="${seconds}">`,
    ...cases.map((c) => {
      const head = `    <testcase classname="${esc(c.classname)}" name="${esc(c.name)}"`;
      if (c.kind === "passed") return `${head}/>`;
      if (c.kind === "skipped") return `${head}><skipped message="${esc(c.message)}"/></testcase>`;
      return `${head}><${c.kind} message="${esc(c.message)}">${esc(c.body.join("\n"))}</${c.kind}></testcase>`;
    }),
    "  </testsuite>",
    "</testsuites>",
    "",
  ].join("\n");

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, xml);
  process.stderr.write(
    `db-junit: ${passed} passed, ${count("failure")} failed, ${count("error")} errors, ${count("skipped")} skipped → ${outPath}\n`,
  );
  // exitCode (not exit()) so piped stdout is flushed before the process ends.
  process.exitCode = exit;
});
