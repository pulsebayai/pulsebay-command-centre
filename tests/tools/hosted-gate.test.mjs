// 00c AC-5 N1 / FR-4 N1: scripts/hosted-gate.mjs, the nightly's hosted-row gate.
//   node scripts/hosted-gate.mjs --file <path> --expect <n>
// Reads the JSON that regression-summary.mjs writes with --hosted-json:
//   { "target": "<t>", "rows": [{ "name", "result", "detail" }, …] }
// Exit 1 (fail closed), listing each offending row once, when the file is missing or
// unreadable, `rows` is not an array, there are not exactly <n> rows, or any row's result is
// not "pass"; also when --file or --expect is missing or --expect is not a positive integer.
// Otherwise it prints exactly "Hosted-row gate: <n> of <n> rows passed" and exits 0.
//
// Red before step 1b: scripts/hosted-gate.mjs does not exist. The script is spawned inside
// each case (never imported at load), so every case is red on its own and the count shows it.
// A missing script would also exit 1, so `run()` refuses to spawn it rather than let the
// exit-1 cases pass vacuously, and every exit-1 case also checks the output is the gate's
// own (no "Cannot find module", no stack trace).
// Made-up data only: the 11 row names are the fixed FR-8 interface; details are invented.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const SCRIPT = join(REPO, "scripts", "hosted-gate.mjs");
const SUMMARY = join(REPO, "scripts", "regression-summary.mjs");
const FX = join(HERE, "fixtures", "summary");
const T = { timeout: 10_000 };
const MISSING = "missing — counted as failed";

const ROWS = [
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
const PASS_LINE = "Hosted-row gate: 11 of 11 rows passed";

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });
const scratch = () => {
  const d = mkdtempSync(join(tmpdir(), "hosted-gate-"));
  temps.push(d);
  return d;
};

function cleanEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith("GITHUB_")) env[k] = v;
  return env;
}

/** Spawns the gate with the given arguments. Throws (red) if the script does not exist. */
function run(args, cwd = scratch()) {
  if (!existsSync(SCRIPT)) {
    const e = new Error(`Cannot find module '${SCRIPT}' (scripts/hosted-gate.mjs does not exist)`);
    e.code = "ERR_MODULE_NOT_FOUND";
    throw e;
  }
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, env: cleanEnv(), encoding: "utf8", timeout: 8_000 });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

const row = (name, result = "pass", detail = "—") => ({ name, result, detail });
const allPass = () => ROWS.map((n) => row(n, "pass", `${n.split(":")[0]} detail, made up`));

/** Writes a gate input file and returns its path. */
function writeRows(value, name = "hosted-rows.json") {
  const dir = scratch();
  const p = join(dir, name);
  writeFileSync(p, typeof value === "string" ? value : JSON.stringify(value, null, 2));
  return p;
}

const count = (text, needle) => text.split(needle).length - 1;

/** The checks every exit-1 case shares: exit 1, the gate's own output, no success line. */
function assertRefused(r, what) {
  assert.equal(r.status, 1, `${what}: expected exit 1, got ${r.status}\n${r.out}`);
  assert.ok(r.out.trim() !== "", `${what}: the gate says why it failed`);
  assert.doesNotMatch(r.out, /Cannot find module|ERR_MODULE_NOT_FOUND|SyntaxError|\n\s+at .+:\d+:\d+/, `${what}: a crash, not the gate's own refusal:\n${r.out}`);
  assert.doesNotMatch(r.out, /rows passed/, `${what}: no success line on a failure:\n${r.out}`);
}

describe("hosted-gate: pass (FR-4 N1)", () => {
  test(`11 of 11 rows pass → exit 0 and exactly "${PASS_LINE}"`, T, () => {
    const r = run(["--file", writeRows({ target: "dev", rows: allPass() }), "--expect", "11"]);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.stdout.trim(), PASS_LINE);
  });

  test("the count in the pass line is --expect: 3 of 3", T, () => {
    const r = run(["--file", writeRows({ target: "staging", rows: allPass().slice(0, 3) }), "--expect", "3"]);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.stdout.trim(), "Hosted-row gate: 3 of 3 rows passed");
  });

  test("--file is read relative to the current folder (as the workflow step runs it from the repo root)", T, () => {
    const dir = scratch();
    mkdirSync(join(dir, "web", "test-results"), { recursive: true });
    writeFileSync(join(dir, "web", "test-results", "hosted-rows.json"), JSON.stringify({ target: "dev", rows: allPass() }));
    const r = run(["--file", "web/test-results/hosted-rows.json", "--expect", "11"], dir);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.stdout.trim(), PASS_LINE);
  });
});

describe("hosted-gate: the file (fail closed)", () => {
  test("a missing file → exit 1, naming the file", T, () => {
    const p = join(scratch(), "hosted-rows.json");
    const r = run(["--file", p, "--expect", "11"]);
    assertRefused(r, "missing file");
    assert.ok(r.out.includes(p), `the message names ${p}:\n${r.out}`);
  });

  test("an unreadable file (not JSON) → exit 1, naming the file", T, () => {
    const p = writeRows("{ this is not json");
    const r = run(["--file", p, "--expect", "11"]);
    assertRefused(r, "not JSON");
    assert.ok(r.out.includes(p), `the message names ${p}:\n${r.out}`);
  });

  test("an unreadable file (a folder, not a file) → exit 1", T, () => {
    const dir = scratch();
    mkdirSync(join(dir, "hosted-rows.json"));
    assertRefused(run(["--file", join(dir, "hosted-rows.json"), "--expect", "11"]), "a folder");
  });

  test("an unreadable file (no read permission) → exit 1", T, (t) => {
    if (process.getuid?.() === 0) { t.diagnostic("running as root: permissions are not enforced; covered by the other unreadable cases"); return; }
    const p = writeRows({ target: "dev", rows: allPass() });
    chmodSync(p, 0o000);
    assertRefused(run(["--file", p, "--expect", "11"]), "no read permission");
  });

  test("an empty file → exit 1", T, () => {
    assertRefused(run(["--file", writeRows(""), "--expect", "11"]), "empty file");
  });

  test("rows not an array (missing, an object, a string, null; or the JSON itself an array) → exit 1", T, () => {
    const shapes = {
      "no rows key": { target: "dev" },
      "rows an object": { target: "dev", rows: { a: row("x") } },
      "rows a string": { target: "dev", rows: "pass" },
      "rows null": { target: "dev", rows: null },
      "top level an array": allPass(),
      "top level null": null,
    };
    for (const [name, value] of Object.entries(shapes)) {
      assertRefused(run(["--file", writeRows(value), "--expect", "11"]), name);
    }
  });
});

describe("hosted-gate: the row count", () => {
  test("10 of 11 → exit 1, naming both counts", T, () => {
    const r = run(["--file", writeRows({ target: "dev", rows: allPass().slice(0, 10) }), "--expect", "11"]);
    assertRefused(r, "10 of 11");
    assert.match(r.out, /\b10\b/, `the message gives the 10 rows found:\n${r.out}`);
    assert.match(r.out, /\b11\b/, `the message gives the 11 expected:\n${r.out}`);
  });

  test("12 of 11 → exit 1, naming both counts", T, () => {
    const rows = [...allPass(), row("Hosted: an extra row, made up")];
    const r = run(["--file", writeRows({ target: "dev", rows }), "--expect", "11"]);
    assertRefused(r, "12 of 11");
    assert.match(r.out, /\b12\b/, `the message gives the 12 rows found:\n${r.out}`);
    assert.match(r.out, /\b11\b/, `the message gives the 11 expected:\n${r.out}`);
  });

  test("0 rows (an empty array) → exit 1", T, () => {
    assertRefused(run(["--file", writeRows({ target: "dev", rows: [] }), "--expect", "11"]), "0 of 11");
  });
});

describe("hosted-gate: row results", () => {
  test('one "fail" → exit 1, naming that row once', T, () => {
    const rows = allPass();
    rows[1] = row(ROWS[1], "fail", "2 differences in 512 lines");
    const r = run(["--file", writeRows({ target: "dev", rows }), "--expect", "11"]);
    assertRefused(r, "one fail");
    assert.equal(count(r.out, ROWS[1]), 1, `"${ROWS[1]}" named exactly once:\n${r.out}`);
  });

  test(`one "${MISSING}" → exit 1, naming that row once`, T, () => {
    const rows = allPass();
    rows[6] = row(ROWS[6], MISSING, "—");
    const r = run(["--file", writeRows({ target: "dev", rows }), "--expect", "11"]);
    assertRefused(r, "one missing");
    assert.equal(count(r.out, ROWS[6]), 1, `"${ROWS[6]}" named exactly once:\n${r.out}`);
  });

  test("three offending rows (fail, missing, and an unknown result) → exit 1, each named once", T, () => {
    const rows = allPass();
    rows[0] = row(ROWS[0], "fail", "Error: reference.txt is missing");
    rows[5] = row(ROWS[5], MISSING);
    rows[9] = row(ROWS[9], "skipped");
    const r = run(["--file", writeRows({ target: "dev", rows }), "--expect", "11"]);
    assertRefused(r, "three offending rows");
    for (const i of [0, 5, 9]) assert.equal(count(r.out, ROWS[i]), 1, `"${ROWS[i]}" named exactly once:\n${r.out}`);
  });

  test('only the exact string "pass" passes: "PASS", "passed", " pass", true and a missing result each fail', T, () => {
    for (const result of ["PASS", "passed", " pass", true, undefined]) {
      const rows = allPass();
      rows[3] = { name: ROWS[3], result, detail: "—" };
      if (result === undefined) delete rows[3].result;
      const r = run(["--file", writeRows({ target: "dev", rows }), "--expect", "11"]);
      assertRefused(r, `result ${JSON.stringify(result)}`);
      assert.equal(count(r.out, ROWS[3]), 1, `"${ROWS[3]}" named exactly once for result ${JSON.stringify(result)}:\n${r.out}`);
    }
  });

  test("a wrong count and a failed row together → exit 1, the failed row named once", T, () => {
    const rows = allPass().slice(0, 10);
    rows[2] = row(ROWS[2], "fail");
    const r = run(["--file", writeRows({ target: "dev", rows }), "--expect", "11"]);
    assertRefused(r, "10 of 11 with a fail");
    assert.equal(count(r.out, ROWS[2]), 1, `"${ROWS[2]}" named exactly once:\n${r.out}`);
  });
});

describe("hosted-gate: arguments (fail closed)", () => {
  test("--expect absent → exit 1", T, () => {
    assertRefused(run(["--file", writeRows({ target: "dev", rows: allPass() })]), "no --expect");
  });

  test("--expect not a positive integer (0, -1, 1.5, abc, empty, 11abc) → exit 1, even with 11 passing rows", T, () => {
    const p = writeRows({ target: "dev", rows: allPass() });
    for (const v of ["0", "-1", "1.5", "abc", "", "11abc"]) {
      assertRefused(run(["--file", p, "--expect", v]), `--expect ${JSON.stringify(v)}`);
    }
  });

  test("--expect with no value → exit 1", T, () => {
    assertRefused(run(["--file", writeRows({ target: "dev", rows: allPass() }), "--expect"]), "--expect with no value");
  });

  test("--file absent → exit 1", T, () => {
    assertRefused(run(["--expect", "11"]), "no --file");
  });

  test("no arguments → exit 1", T, () => {
    assertRefused(run([]), "no arguments");
  });
});

describe("hosted-gate: with regression-summary.mjs --hosted-json (end to end)", () => {
  const summary = (args, cwd) => spawnSync(process.execPath, [SUMMARY, "--target", "dev", "--base-url", "http://127.0.0.1:4173", "--out", join(cwd, "summary.md"), ...args], {
    cwd, env: cleanEnv(), encoding: "utf8", timeout: 8_000,
  });
  const hostedArgs = ROWS.flatMap((n) => ["--hosted-row", n]);

  test("hosted.json (5 failing, 1 skipped, 1 missing): the gate fails, naming each of the 6 non-pass rows once", T, () => {
    const dir = scratch();
    const json = join(dir, "web", "test-results", "hosted-rows.json");
    const s = summary(["--playwright-json", join(FX, "hosted.json"), ...hostedArgs, "--hosted-json", json], dir);
    assert.equal(s.status, 0, s.stderr);
    const r = run(["--file", json, "--expect", "11"], dir);
    assertRefused(r, "hosted.json");
    const offending = [
      "Parity: no unrecorded objects",
      "Parity: grants match the migrations",
      "Speed: leads list under 3 s",
      "Speed: Home under 3 s",
      "Hosted: public sign-up off", // skipped
      "Hosted: admin function deployed", // missing
    ];
    for (const n of offending) assert.equal(count(r.out, n), 1, `"${n}" named exactly once:\n${r.out}`);
  });

  test("an unwritable --hosted-json path: the summary still exits 0, and the gate then fails on the missing file", T, () => {
    const dir = scratch();
    writeFileSync(join(dir, "not-a-folder"), "a file where a folder should be\n");
    const json = join(dir, "not-a-folder", "hosted-rows.json");
    const s = summary(["--playwright-json", join(FX, "hosted.json"), ...hostedArgs, "--hosted-json", json], dir);
    assert.equal(s.status, 0, `the summary always exits 0:\n${s.stderr}`);
    assert.ok(existsSync(join(dir, "summary.md")) && readFileSync(join(dir, "summary.md"), "utf8").includes("## Hosted checks (dev)"), "summary.md still written");
    const r = run(["--file", json, "--expect", "11"], dir);
    assertRefused(r, "unwritable path");
    assert.ok(r.out.includes(json), `the message names ${json}:\n${r.out}`);
  });
});
