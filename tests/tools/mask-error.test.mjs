// 00c AC-5 N3 / FR-4 N3: scripts/mask-error.mjs, the masking of hosted psql error text before it
// is written to <target>.error.txt (a privacy control: separate verifier red check).
//   node scripts/mask-error.mjs < err.txt > <target>.error.txt
// stdin to stdout; never fails (exit 0); on an internal error it prints "<error text withheld>".
// It replaces, in this order:
//   1. URLs postgres(ql)?://… → <url removed>;
//   2. parity_reader.<20 lowercase letters or digits> → parity_reader.<ref>;
//   3. host names ending .supabase.co, .supabase.com or .amazonaws.com, and any
//      server at "<…>" quoted host → <host>;
//   4. IPv4 → <ip>; IPv6 (hex groups joined by ":" that contain "::" or have exactly 8 groups)
//      → <ip>. Clock times such as 20:30:00 stay unchanged (gap 8, architect 2026-12-11);
//   5. any remaining 20-character lowercase token preceded by "." or "@" → <ref>.
//
// Test-only interface (tester, Stage 3b, recorded in the spec's Test strategy): the module
// exports `maskError(text)`, returning the masked string, and "<error text withheld>" for a
// non-string. Importing the module runs nothing (it reads stdin only when run as a script).
//
// Red before step 1b: scripts/mask-error.mjs does not exist. Every case loads it inside the
// case (a dynamic import in a child process, or a spawn), so each case is red on its own with
// ERR_MODULE_NOT_FOUND. Made-up values only: the ref abcdefghijklmnopqrst, documentation IPs
// (192.0.2.0/24, 2001:db8::/32), example host names.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const SCRIPT = join(REPO, "scripts", "mask-error.mjs");
const T = { timeout: 15_000 };
const WITHHELD = "<error text withheld>";
const REF = "abcdefghijklmnopqrst";

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

function missing() {
  const e = new Error(`Cannot find module '${SCRIPT}' (scripts/mask-error.mjs does not exist)`);
  e.code = "ERR_MODULE_NOT_FOUND";
  return e;
}

/** Runs the CLI with `input` on stdin. */
function cli(input) {
  if (!existsSync(SCRIPT)) throw missing();
  const cwd = mkdtempSync(join(tmpdir(), "mask-error-"));
  temps.push(cwd);
  const r = spawnSync(process.execPath, [SCRIPT], { cwd, input, encoding: input instanceof Buffer ? undefined : "utf8", timeout: 10_000, maxBuffer: 16 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout, stderr: String(r.stderr ?? ""), signal: r.signal };
}

/**
 * Calls the exported maskError on each value in a child process (so a module that runs its
 * CLI on import can't touch this runner's stdin or stdout). Values are JSON; `undefined` is
 * passed as the marker {"$undefined":true}.
 */
function fn(values) {
  const runner = `
    const mod = await import(${JSON.stringify(pathToFileURL(SCRIPT).href)});
    const values = JSON.parse(process.argv[1]).map((v) => (v && v.$undefined ? undefined : v));
    if (typeof mod.maskError !== "function") { process.stdout.write(JSON.stringify({ noExport: Object.keys(mod) })); process.exit(0); }
    process.stdout.write(JSON.stringify({ out: values.map((v) => mod.maskError(v)) }));
  `;
  const encoded = JSON.stringify(values.map((v) => (v === undefined ? { $undefined: true } : v)));
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", runner, encoded], { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "pipe"] });
  if (/ERR_MODULE_NOT_FOUND|Cannot find module/.test(r.stderr ?? "")) throw missing();
  assert.equal(r.status, 0, `the import or the call failed:\n${r.stderr}`);
  const res = JSON.parse(r.stdout);
  assert.ok(!res.noExport, `scripts/mask-error.mjs exports no maskError function (exports: ${JSON.stringify(res.noExport)})`);
  return res.out;
}

/** Both forms give exactly `expected` for `input`. */
function assertMasks(input, expected) {
  const [out] = fn([input]);
  assert.equal(out, expected, `maskError(${JSON.stringify(input)})`);
  const r = cli(input);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, expected, `CLI on ${JSON.stringify(input)}`);
}

// The exact cases from the spec's Test strategy (FR-4 N3).
const CASES = [
  [
    "a pooler URL",
    `postgresql://parity_reader.${REF}:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`,
    "<url removed>",
  ],
  [
    "the recorded psql pooler error (host, IPv4, parity_reader suffix)",
    `connection to server at "aws-0-ap-south-1.pooler.supabase.com" (192.0.2.10), port 5432 failed: FATAL:  password authentication failed for user "parity_reader.${REF}"`,
    'connection to server at "<host>" (<ip>), port 5432 failed: FATAL:  password authentication failed for user "parity_reader.<ref>"',
  ],
  ["a direct database host", `db.${REF}.supabase.co`, "<host>"],
  ["an amazonaws.com host", "x.amazonaws.com", "<host>"],
  ["IPv6 with ::", "2001:db8::1", "<ip>"],
  ["IPv6 with 8 groups", "2001:db8:0:0:0:0:0:1", "<ip>"],
  ["text with nothing to mask", 'role "x" does not exist', 'role "x" does not exist'],
  ["empty input", "", ""],
  ["a remaining @ref", `@${REF}`, "@<ref>"],
];

describe("mask-error: the spec's cases (CLI and maskError)", () => {
  for (const [name, input, expected] of CASES) {
    test(`${name} → ${JSON.stringify(expected)}`, T, () => assertMasks(input, expected));
  }
});

describe("mask-error: the rules in more shapes", () => {
  test("postgres:// as well as postgresql://, inside a sentence, query string and all", T, () => {
    assertMasks(
      `while connecting with postgres://parity_reader.${REF}:not-a-real-password@pooler.example.test:6543/postgres?sslmode=require now`,
      "while connecting with <url removed> now",
    );
  });

  test("a supabase.com host on its own → <host>", T, () => {
    assertMasks("could not translate host name aws-0-ap-south-1.pooler.supabase.com to address", "could not translate host name <host> to address");
  });

  test('server at "<any host>" is masked even when the host is not a Supabase or AWS name', T, () => {
    assertMasks('connection to server at "pooler.example.test" (192.0.2.1), port 5432 failed', 'connection to server at "<host>" (<ip>), port 5432 failed');
  });

  test("IPv4 on its own and inside parentheses → <ip>", T, () => {
    assertMasks("192.0.2.10", "<ip>");
    assertMasks("connect to (198.51.100.7) refused", "connect to (<ip>) refused");
  });

  test('IPv6 inside a server at message: server at "<host>" with (<ip>)', T, () => {
    assertMasks(
      `connection to server at "db.${REF}.supabase.co" (2001:db8::5), port 5432 failed: Network is unreachable`,
      'connection to server at "<host>" (<ip>), port 5432 failed: Network is unreachable',
    );
  });

  test("gap 8: clock times stay unchanged (20:30:00, 02:00, 20:30:00.123)", T, () => {
    for (const s of ["20:30:00", "the run started at 20:30:00 UTC", "02:00 IST", "at 20:30:00.123 the server closed the connection"]) {
      assertMasks(s, s);
    }
  });

  test("a remaining .ref after another word → .<ref>", T, () => {
    assertMasks(`FATAL:  Tenant or user not found: tenant.${REF}`, "FATAL:  Tenant or user not found: tenant.<ref>");
  });

  test("several lines: each is masked and the line breaks (and a final newline) are kept", T, () => {
    const input = [
      `psql: error: connection to server at "aws-0-ap-south-1.pooler.supabase.com" (192.0.2.10), port 5432 failed: FATAL:  password authentication failed for user "parity_reader.${REF}"`,
      `while connecting with postgresql://parity_reader.${REF}:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`,
      'role "x" does not exist',
      "",
    ].join("\n");
    const expected = [
      'psql: error: connection to server at "<host>" (<ip>), port 5432 failed: FATAL:  password authentication failed for user "parity_reader.<ref>"',
      "while connecting with <url removed>",
      'role "x" does not exist',
      "",
    ].join("\n");
    assertMasks(input, expected);
  });

  test(`no masked output contains the ref, a host, an IP or a URL scheme`, T, () => {
    const outs = fn(CASES.map(([, input]) => input));
    for (const out of outs) {
      for (const bad of [REF, "supabase.co", "amazonaws.com", "192.0.2.", "2001:db8", "postgres://", "postgresql://"]) {
        assert.ok(!out.includes(bad), `"${bad}" left in ${JSON.stringify(out)}`);
      }
    }
  });
});

describe("mask-error: never fails", () => {
  test(`maskError given a non-string (undefined, null, a number, an object, a Buffer-like array) returns "${WITHHELD}"`, T, () => {
    assert.deepEqual(fn([undefined, null, 42, { message: `db.${REF}.supabase.co` }, [1, 2, 3]]), [WITHHELD, WITHHELD, WITHHELD, WITHHELD, WITHHELD]);
  });

  test("the CLI exits 0 on 1 MB of arbitrary bytes (deterministic pseudo-random), printing no ref", T, () => {
    const buf = Buffer.alloc(1024 * 1024);
    let x = 0x2545f491;
    for (let i = 0; i < buf.length; i++) {
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      buf[i] = x & 0xff;
    }
    // A known secret-shaped line in the middle, so "never fails" can't be met by printing the input.
    Buffer.from(`\nfailed for user "parity_reader.${REF}"\n`).copy(buf, 512 * 1024);
    const r = cli(buf);
    assert.equal(r.status, 0, `exit ${r.status} (signal ${r.signal}):\n${r.stderr.slice(0, 500)}`);
    assert.ok(!Buffer.from(r.stdout).includes(Buffer.from(`parity_reader.${REF}`)), "the parity_reader suffix is not printed");
  });

  test("importing the module runs nothing: with stdin left open, the import finishes, prints nothing and the process exits", T, async () => {
    if (!existsSync(SCRIPT)) throw missing();
    const runner = `await import(${JSON.stringify(pathToFileURL(SCRIPT).href)});`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", runner], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    // stdin is never written to or closed: a module that reads it on import never exits.
    const code = await new Promise((resolve) => {
      const timer = setTimeout(() => { child.kill("SIGKILL"); resolve("still running after 8 s (it waits on stdin)"); }, 8_000);
      child.on("exit", (c) => { clearTimeout(timer); resolve(c); });
    });
    assert.equal(code, 0, `import exit: ${code}\n${stderr}`);
    assert.equal(stdout, "", "nothing printed on import");
  });
});
