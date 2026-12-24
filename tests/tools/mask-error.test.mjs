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
import { closeSync, existsSync, mkdtempSync, openSync, rmSync } from "node:fs";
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

// More shapes of the five rules (step 1a).
const SHAPES = [
  [
    "postgres:// as well as postgresql://, inside a sentence, query string and all",
    `while connecting with postgres://parity_reader.${REF}:not-a-real-password@pooler.example.test:6543/postgres?sslmode=require now`,
    "while connecting with <url removed> now",
  ],
  ["a supabase.com host on its own → <host>", "could not translate host name aws-0-ap-south-1.pooler.supabase.com to address", "could not translate host name <host> to address"],
  ['server at "<any host>" is masked even when the host is not a Supabase or AWS name', 'connection to server at "pooler.example.test" (192.0.2.1), port 5432 failed', 'connection to server at "<host>" (<ip>), port 5432 failed'],
  ["IPv4 on its own", "192.0.2.10", "<ip>"],
  ["IPv4 inside parentheses", "connect to (198.51.100.7) refused", "connect to (<ip>) refused"],
  [
    'IPv6 inside a server at message: server at "<host>" with (<ip>)',
    `connection to server at "db.${REF}.supabase.co" (2001:db8::5), port 5432 failed: Network is unreachable`,
    'connection to server at "<host>" (<ip>), port 5432 failed: Network is unreachable',
  ],
  ["a remaining .ref after another word → .<ref>", `FATAL:  Tenant or user not found: tenant.${REF}`, "FATAL:  Tenant or user not found: tenant.<ref>"],
  [
    "several lines: each is masked and the line breaks (and a final newline) are kept",
    [
      `psql: error: connection to server at "aws-0-ap-south-1.pooler.supabase.com" (192.0.2.10), port 5432 failed: FATAL:  password authentication failed for user "parity_reader.${REF}"`,
      `while connecting with postgresql://parity_reader.${REF}:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`,
      'role "x" does not exist',
      "",
    ].join("\n"),
    [
      'psql: error: connection to server at "<host>" (<ip>), port 5432 failed: FATAL:  password authentication failed for user "parity_reader.<ref>"',
      "while connecting with <url removed>",
      'role "x" does not exist',
      "",
    ].join("\n"),
  ],
];

// Gap 8 (FR-4 N3): clock times and other short colon runs stay unchanged.
const UNCHANGED = ["20:30:00", "the run started at 20:30:00 UTC", "02:00 IST", "at 20:30:00.123 the server closed the connection", "12:34", "step 1:2:3 of the plan"];

// Privacy gaps found by the verifier at the 1a red check; added before 1b (orchestrator,
// "mask-error gaps", 2026-12-21). Rules the architect folds into FR-4 N3:
//   G1 libpq key=value strings: the value of password= (bare or single-quoted) → <removed>;
//      the value of host= (any host) → <host>; hostaddr= is an IP → <ip>.
//   G2 IPv6 edge forms are one <ip> each: ::1, IPv4-mapped ::ffff:a.b.c.d (no half address
//      left), upper-case hex, and the bracketed [addr]:port form keeps its brackets and port.
//   G3 http:// and https:// URLs → <url removed>, like postgres URLs.
//   G4 a 20-lowercase-letter token after the start of a line, a space or a quote → <ref>
//      (over-masking accepted).
// Each case's input also goes through the forbidden-substring sweep below.
const GAPS = [
  [
    "G1 key=value: password and host masked, the parity_reader suffix masked",
    `host=aws-0-ap-south-1.pooler.supabase.com port=5432 user=parity_reader.${REF} password=not-a-real-password dbname=postgres sslmode=require`,
    "host=<host> port=5432 user=parity_reader.<ref> password=<removed> dbname=postgres sslmode=require",
  ],
  [
    "G1 key=value: a quoted password and a host that is not a Supabase or AWS name",
    "psql: error: invalid connection option in host=pooler.example.test password='not a real password' user=postgres",
    "psql: error: invalid connection option in host=<host> password=<removed> user=postgres",
  ],
  ["G1 key=value: hostaddr is an IP", "hostaddr=192.0.2.44 port=5432 password=made-up-secret-0000", "hostaddr=<ip> port=5432 password=<removed>"],
  ["G2 IPv6 loopback ::1", "could not connect to ::1 port 5432", "could not connect to <ip> port 5432"],
  ["G2 IPv4-mapped IPv6: no half address left", "connection from ::ffff:192.0.2.1 refused", "connection from <ip> refused"],
  ["G2 upper-case IPv6 hex", "connect to 2001:DB8::ABCD failed", "connect to <ip> failed"],
  ["G2 upper-case IPv6 with 8 groups", "2001:DB8:0:0:0:0:0:FF", "<ip>"],
  ["G2 bracketed IPv6 with a port", "dial tcp [2001:db8::1]:5432: connect: network is unreachable", "dial tcp [<ip>]:5432: connect: network is unreachable"],
  [
    "G3 an https URL to a Supabase project, path and query and all",
    `request to https://${REF}.supabase.co/rest/v1/leads?select=id&apikey=made-up-key failed`,
    "request to <url removed> failed",
  ],
  ["G3 an http URL with an IP", "GET http://192.0.2.5:54321/auth/v1/health returned 503", "GET <url removed> returned 503"],
  ["G4 a bare ref after a space", `tenant ${REF} not found`, "tenant <ref> not found"],
  ["G4 a bare ref in double quotes", `project "${REF}" is paused`, 'project "<ref>" is paused'],
  ["G4 a bare ref in single quotes", `project '${REF}' is paused`, "project '<ref>' is paused"],
  ["G4 a bare ref at the start of a line", `${REF} is not a known project`, "<ref> is not a known project"],
];

describe("mask-error: the rules in more shapes", () => {
  for (const [name, input, expected] of SHAPES) {
    test(name, T, () => assertMasks(input, expected));
  }

  test(`gap 8: clock times stay unchanged (${UNCHANGED.slice(0, 3).join(", ")}, …)`, T, () => {
    for (const s of UNCHANGED) assertMasks(s, s);
  });
});

describe("mask-error: privacy gaps from the 1a red check (G1-G4)", () => {
  for (const [name, input, expected] of GAPS) {
    test(`${name} → ${JSON.stringify(expected)}`, T, () => assertMasks(input, expected));
  }

  test("G2: clock times are still untouched next to the IPv6 forms", T, () => {
    const input = "at 20:30:00 dial ::1 then [2001:db8::1]:5432 at 02:00 IST";
    assertMasks(input, "at 20:30:00 dial <ip> then [<ip>]:5432 at 02:00 IST");
  });
});

// Every input above, through both the function and the CLI, leaves none of these (G6).
const FORBIDDEN = [REF, "supabase.co", "supabase.com", "amazonaws.com", "pooler.example.test", "192.0.2.", "198.51.100.", "2001:db8", "::ffff", "::1", "postgres://", "postgresql://", "http://", "https://", "not-a-real-password", "not a real password", "made-up-secret", "made-up-key"];

describe("mask-error: the forbidden-substring sweep over every input (G6)", () => {
  const all = [...CASES, ...SHAPES, ...GAPS].map(([name, input]) => [name, input]);

  test(`${all.length} inputs: no masked output (function or CLI) contains a ref, a host, an IP, a URL scheme or a secret`, T, () => {
    const outs = fn(all.map(([, input]) => input));
    const problems = [];
    all.forEach(([name, input], i) => {
      const r = cli(input);
      if (r.status !== 0) problems.push(`${name}: CLI exit ${r.status}`);
      for (const [form, out] of [["maskError", outs[i]], ["CLI", r.stdout]]) {
        for (const bad of FORBIDDEN) if (out.toLowerCase().includes(bad.toLowerCase())) problems.push(`${name} (${form}): "${bad}" left in ${JSON.stringify(out)}`);
      }
    });
    assert.deepEqual(problems, []);
  });

  test("the sweep is not vacuous: every forbidden substring occurs in at least one input", T, () => {
    const inputs = [...CASES, ...SHAPES, ...GAPS].map(([, input]) => input.toLowerCase()).join("\n");
    assert.deepEqual(FORBIDDEN.filter((bad) => !inputs.includes(bad.toLowerCase())), []);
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

  // G5 (orchestrator, "mask-error gaps"): the CLI's own fallback. No test hook is needed: a stdin
  // opened write-only makes every read fail with EBADF, deterministically, in a real process.
  test(`G5: when reading stdin fails (stdin opened write-only: EBADF), the CLI prints exactly "${WITHHELD}" and exits 0`, T, () => {
    if (!existsSync(SCRIPT)) throw missing();
    const dir = mkdtempSync(join(tmpdir(), "mask-error-"));
    temps.push(dir);
    const fd = openSync(join(dir, "stdin-write-only.txt"), "w");
    try {
      const r = spawnSync(process.execPath, [SCRIPT], { cwd: dir, stdio: [fd, "pipe", "pipe"], encoding: "utf8", timeout: 10_000 });
      assert.equal(r.status, 0, `exit ${r.status} (signal ${r.signal}):\n${r.stderr}`);
      assert.match(r.stdout, /^<error text withheld>\n?$/, `stdout is exactly "${WITHHELD}" (one optional newline): ${JSON.stringify(r.stdout)}`);
      assert.doesNotMatch(r.stderr, /\n\s+at .+:\d+:\d+|Unhandled 'error' event/, `no stack trace:\n${r.stderr}`);
    } finally {
      closeSync(fd);
    }
  });

  test("G5 self-check: a write-only stdin does make a plain stdin reader fail (the trigger is real)", T, () => {
    const dir = mkdtempSync(join(tmpdir(), "mask-error-"));
    temps.push(dir);
    const fd = openSync(join(dir, "stdin-write-only.txt"), "w");
    try {
      const r = spawnSync(process.execPath, ["-e", 'process.stdin.on("error", (e) => { process.stdout.write(e.code); }); process.stdin.resume();'], { stdio: [fd, "pipe", "pipe"], encoding: "utf8", timeout: 10_000 });
      assert.equal(r.stdout, "EBADF", `the read error code: ${JSON.stringify(r.stdout)} ${r.stderr}`);
    } finally {
      closeSync(fd);
    }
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
