// 00c AC-4 / FR-7: scripts/row-counts.mjs, the row counts that prove the prod-rules rehearsal
// wrote nothing.
//   node scripts/row-counts.mjs snapshot --out <file>     (E2E_SUPABASE_URL, E2E_SERVICE_ROLE_KEY)
//   node scripts/row-counts.mjs compare <before> <after>
// snapshot refuses unless the host is exactly the staging host (texcenwknwziuqgunmzr.supabase.co,
// owner step A, 2026-12-21) or 127.0.0.1 / localhost; dev, prod and any other host are refused
// with 0 requests. It sends HEAD /rest/v1/<t>?select=* with "Prefer: count=exact" for the 9
// tables in FR-7's order and reads the total from Content-Range after checking the status is
// 200 or 206; then GET /auth/v1/admin/users?page=1&per_page=1, status 200, total from the
// X-Total-Count header (step 3a's recording: fixtures/row-counts/auth-admin-users.json), with
// no fallback to the body. It writes { <table>: <count> } with the 10 keys.
// compare exits 1 on any difference, printing "<table>: <before> → <after>"; otherwise it prints
// "Row counts: 0 rows created or removed (10 tables)".
//
// Test-only interface (tester, step 3b; recorded in the spec's Test strategy, FR-7):
//   export async function run(argv, { env, fetch, sleep, now, stdout, stderr }) → exit code
//   (same shape as find-preview.mjs; row-counts needs only env, fetch, stdout and stderr). env
//   holds every variable it reads, never process.env. Importing the module runs nothing. The
//   auth key in the snapshot file is "auth.users".
//
// Red before step 3c: scripts/row-counts.mjs does not exist. Each case imports it inside the
// case, so each case is red on its own with ERR_MODULE_NOT_FOUND.
// The "host rule and service key" suite is the separate verifier red check (prod safety,
// secrets). Made-up values only: the key is a canary string, the other ref is
// abcdefghijklmnopqrst.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const SCRIPT = join(REPO, "scripts", "row-counts.mjs");
const AUTH_FX = JSON.parse(readFileSync(join(HERE, "fixtures", "row-counts", "auth-admin-users.json"), "utf8"));
const T = { timeout: 10_000 };

const KEY = "service-role-canary-0000000000";
const STAGING = "https://texcenwknwziuqgunmzr.supabase.co";
const LOCAL = "http://127.0.0.1:54321";
const LOCALHOST = "http://localhost:54321";
const TABLES = ["staff_users", "staff_invites", "staff_user_locations", "settings", "locations", "leads", "lead_activities", "tariffs", "audit_events"];
const AUTH = "auth.users";
const RANGES = {
  staff_users: "0-2/3",
  staff_invites: "*/0",
  staff_user_locations: "0-3/4",
  settings: "0-6/7",
  locations: "0-4/5",
  leads: "0-24/25",
  lead_activities: "0-24/120",
  tariffs: "0-11/12",
  audit_events: "0-24/300",
};
const EXPECTED = {
  staff_users: 3, staff_invites: 0, staff_user_locations: 4, settings: 7, locations: 5,
  leads: 25, lead_activities: 120, tariffs: 12, audit_events: 300, [AUTH]: 5,
};
const SAME = "Row counts: 0 rows created or removed (10 tables)";

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });
const scratch = () => {
  const d = mkdtempSync(join(tmpdir(), "row-counts-"));
  temps.push(d);
  return d;
};

async function load() {
  const mod = await import(pathToFileURL(SCRIPT).href);
  assert.equal(typeof mod.run, "function", "scripts/row-counts.mjs must export run(argv, deps)");
  return mod;
}

const authResponse = (over = {}) => {
  const headers = new Headers(AUTH_FX.headers);
  if ("total" in over) {
    headers.delete("X-Total-Count");
    if (over.total !== undefined) headers.set("X-Total-Count", over.total);
  }
  return new Response(JSON.stringify(AUTH_FX.body), { status: over.status ?? AUTH_FX.status, headers });
};
const headResponse = (range, status = 200) => {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8" });
  if (range !== undefined) headers.set("Content-Range", range);
  return new Response(null, { status, headers });
};

// A fake Supabase at `base`. `table` overrides map a table to { range, status }; `auth` overrides
// the auth answer ({ status, total }).
function fakeSupabase(base, { table = {}, auth = {} } = {}) {
  const calls = [];
  const fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
    calls.push({ url, method, headers });
    const u = new URL(url);
    if (u.origin !== new URL(base).origin) return new Response("not this host", { status: 599 });
    const rest = u.pathname.match(/^\/rest\/v1\/([a-z_]+)$/);
    if (rest) {
      const t = rest[1];
      const o = table[t] ?? {};
      return headResponse("range" in o ? o.range : RANGES[t], o.status ?? 200);
    }
    if (u.pathname === "/auth/v1/admin/users") return authResponse(auth);
    return new Response("{}", { status: 404 });
  };
  return { fetch, calls };
}

async function rowCounts(argv, { base = LOCAL, env, fake = {} } = {}) {
  const { run } = await load();
  const sb = fakeSupabase(base, fake);
  let out = "";
  let err = "";
  const code = await run(argv, {
    env: env ?? { E2E_SUPABASE_URL: base, E2E_SERVICE_ROLE_KEY: KEY },
    fetch: sb.fetch,
    sleep: async () => {},
    now: () => Date.parse("2026-12-21T10:00:00Z"),
    stdout: { write: (s) => { out += String(s); return true; } },
    stderr: { write: (s) => { err += String(s); return true; } },
  });
  assert.ok(!(out + err).includes(KEY), `the service key was printed:\n${out}${err}`);
  return { code, out, err, all: out + err, calls: sb.calls };
}

async function snapshot(opts = {}) {
  const dir = scratch();
  const file = join(dir, "counts.json");
  const r = await rowCounts(["snapshot", "--out", file], opts);
  const text = existsSync(file) ? readFileSync(file, "utf8") : null;
  if (text !== null) assert.ok(!text.includes(KEY), "the service key was written to the snapshot");
  return { ...r, file, text };
}

describe("row-counts: host rule and service key (separate red check)", () => {
  for (const [name, base] of [
    ["the dev host", "https://jaqwsprupfztbsondmpc.supabase.co"],
    ["prod's web host cc.pulsebay.in", "https://cc.pulsebay.in"],
    ["another project's ref", "https://abcdefghijklmnopqrst.supabase.co"],
    ["the staging host as a prefix of another host", "https://texcenwknwziuqgunmzr.supabase.co.example.test"],
    ["the dev host with the staging host in its path", "https://jaqwsprupfztbsondmpc.supabase.co/texcenwknwziuqgunmzr.supabase.co"],
    ["localhost as a prefix of another host", "http://localhost.example.test:54321"],
    ["a documentation IP", "http://192.0.2.10:54321"],
  ]) {
    test(`snapshot refuses ${name} (${base}) with 0 requests and no file`, T, async () => {
      const r = await snapshot({ base });
      assert.equal(r.code, 1, r.all);
      assert.equal(r.calls.length, 0, `requests made: ${r.calls.map((c) => c.url).join(", ")}`);
      assert.equal(r.text, null, "a snapshot file was written");
      assert.ok(r.err.length > 0, "no message on stderr");
    });
  }

  test("snapshot refuses with 0 requests when E2E_SUPABASE_URL is missing", T, async () => {
    const r = await snapshot({ env: { E2E_SERVICE_ROLE_KEY: KEY } });
    assert.equal(r.code, 1, r.all);
    assert.equal(r.calls.length, 0);
  });

  test("snapshot refuses with 0 requests when E2E_SERVICE_ROLE_KEY is missing", T, async () => {
    const r = await snapshot({ env: { E2E_SUPABASE_URL: LOCAL } });
    assert.equal(r.code, 1, r.all);
    assert.equal(r.calls.length, 0);
  });

  for (const [name, base] of [["the staging host", STAGING], ["127.0.0.1", LOCAL], ["localhost", LOCALHOST]]) {
    test(`snapshot is allowed on ${name} (${base})`, T, async () => {
      const r = await snapshot({ base });
      assert.equal(r.code, 0, r.all);
      assert.deepEqual(JSON.parse(r.text), EXPECTED);
      for (const c of r.calls) assert.equal(new URL(c.url).origin, new URL(base).origin, `request to ${c.url}`);
    });
  }

  test("the service key is sent as apikey on every request and is in no output or file", T, async () => {
    const r = await snapshot();
    assert.equal(r.code, 0, r.all);
    assert.equal(r.calls.length, 10);
    for (const c of r.calls) assert.equal(c.headers.get("apikey"), KEY, `apikey on ${c.url}`);
    assert.ok(!r.all.includes(KEY));
    assert.ok(!r.text.includes(KEY));
  });

  test("an error answer does not print the service key (a 401 on leads, a missing auth header)", T, async () => {
    for (const fake of [{ table: { leads: { range: "0-24/25", status: 401 } } }, { auth: { total: undefined } }]) {
      const r = await snapshot({ fake });
      assert.equal(r.code, 1, r.all);
      assert.ok(!r.all.includes(KEY));
    }
  });

  test("status is checked before Content-Range: a 401 carrying a good header fails, naming the table and the status", T, async () => {
    const r = await snapshot({ fake: { table: { leads: { range: "0-24/25", status: 401 } } } });
    assert.equal(r.code, 1, r.all);
    assert.match(r.all, /\bleads\b/);
    assert.match(r.all, /\b401\b/);
    assert.equal(r.text, null, "a snapshot file was written");
  });

  test("auth: a 401 carrying X-Total-Count fails, naming the auth count and the status", T, async () => {
    const r = await snapshot({ fake: { auth: { status: 401 } } });
    assert.equal(r.code, 1, r.all);
    assert.match(r.all, /auth/i);
    assert.match(r.all, /\b401\b/);
    assert.equal(r.text, null);
  });
});

describe("row-counts: snapshot", () => {
  test("exactly 9 HEAD /rest/v1/<t>?select=* calls in FR-7's table order with Prefer: count=exact, plus one auth call", T, async () => {
    const r = await snapshot();
    assert.equal(r.code, 0, r.all);
    const heads = r.calls.filter((c) => new URL(c.url).pathname.startsWith("/rest/v1/"));
    assert.deepEqual(heads.map((c) => c.url), TABLES.map((t) => `${LOCAL}/rest/v1/${t}?select=*`));
    for (const c of heads) {
      assert.equal(c.method, "HEAD", c.url);
      assert.equal(c.headers.get("prefer"), "count=exact", c.url);
    }
    const auth = r.calls.filter((c) => new URL(c.url).pathname.startsWith("/auth/"));
    assert.deepEqual(auth.map((c) => [c.method, c.url]), [["GET", `${LOCAL}/auth/v1/admin/users?page=1&per_page=1`]]);
    assert.equal(r.calls.length, 10);
  });

  test("the file holds exactly the 10 keys with the counts (0-24/25 → 25, */0 → 0, auth from X-Total-Count 5)", T, async () => {
    const r = await snapshot();
    assert.equal(r.code, 0, r.all);
    const counts = JSON.parse(r.text);
    assert.deepEqual(Object.keys(counts).sort(), [...TABLES, AUTH].sort());
    assert.deepEqual(counts, EXPECTED);
  });

  test("a 206 status is accepted", T, async () => {
    const r = await snapshot({ fake: { table: { audit_events: { range: "0-24/300", status: 206 } } } });
    assert.equal(r.code, 0, r.all);
    assert.equal(JSON.parse(r.text).audit_events, 300);
  });

  test("the auth total comes only from X-Total-Count: another value there is used, not the body's 1 user", T, async () => {
    const r = await snapshot({ fake: { auth: { total: "41" } } });
    assert.equal(r.code, 0, r.all);
    assert.equal(JSON.parse(r.text)[AUTH], 41);
  });

  test("the header is read whatever its case on the wire (recorded as X-Total-Count)", T, async () => {
    assert.ok(AUTH_FX.headers.some(([n, v]) => n === "X-Total-Count" && v === "5"), "the 3a recording names X-Total-Count: 5");
    const r = await snapshot();
    assert.equal(r.code, 0, r.all);
    assert.equal(JSON.parse(r.text)[AUTH], 5);
  });

  for (const [name, range] of [["a missing Content-Range", undefined], ["an unknown total (0-24/*)", "0-24/*"], ["a non-numeric total (0-24/many)", "0-24/many"]]) {
    test(`${name} on lead_activities is an error naming the table; no file`, T, async () => {
      const r = await snapshot({ fake: { table: { lead_activities: { range } } } });
      assert.equal(r.code, 1, r.all);
      assert.match(r.all, /\blead_activities\b/);
      assert.equal(r.text, null, "a snapshot file was written");
    });
  }

  for (const [name, total] of [["a missing X-Total-Count", undefined], ["a non-numeric X-Total-Count (five)", "five"], ["an empty X-Total-Count", ""]]) {
    test(`auth: ${name} is an error naming the header, with no fallback to the body; no file`, T, async () => {
      const r = await snapshot({ fake: { auth: { total } } });
      assert.equal(r.code, 1, r.all);
      assert.match(r.all, /x-total-count/i);
      assert.equal(r.text, null, "a snapshot file was written");
    });
  }

  test("snapshot without --out: exit 1 with 0 requests", T, async () => {
    const r = await rowCounts(["snapshot"]);
    assert.equal(r.code, 1, r.all);
    assert.equal(r.calls.length, 0);
  });

  test("an unknown command: exit 1 with 0 requests", T, async () => {
    const r = await rowCounts(["count"]);
    assert.equal(r.code, 1, r.all);
    assert.equal(r.calls.length, 0);
  });
});

describe("row-counts: compare", () => {
  const write = (dir, name, obj) => {
    const f = join(dir, name);
    writeFileSync(f, typeof obj === "string" ? obj : JSON.stringify(obj, null, 2));
    return f;
  };
  const lines = (text) => text.split(/\r?\n/);

  test("equal files: exit 0 and exactly the no-change line", T, async () => {
    const dir = scratch();
    const r = await rowCounts(["compare", write(dir, "a.json", EXPECTED), write(dir, "b.json", { ...EXPECTED })]);
    assert.equal(r.code, 0, r.all);
    assert.equal(r.out.trim(), SAME);
    assert.equal(r.calls.length, 0);
  });

  test("leads 5 → 6: exit 1 and \"leads: 5 → 6\"", T, async () => {
    const dir = scratch();
    const r = await rowCounts(["compare", write(dir, "a.json", { ...EXPECTED, leads: 5 }), write(dir, "b.json", { ...EXPECTED, leads: 6 })]);
    assert.equal(r.code, 1, r.all);
    assert.ok(lines(r.all).includes("leads: 5 → 6"), r.all);
    assert.ok(!r.all.includes(SAME), r.all);
  });

  test("two differences: each printed on its own line", T, async () => {
    const dir = scratch();
    const r = await rowCounts(["compare", write(dir, "a.json", EXPECTED), write(dir, "b.json", { ...EXPECTED, audit_events: 302, [AUTH]: 4 })]);
    assert.equal(r.code, 1, r.all);
    assert.ok(lines(r.all).includes("audit_events: 300 → 302"), r.all);
    assert.ok(lines(r.all).includes("auth.users: 5 → 4"), r.all);
  });

  test("a key missing on one side: exit 1 naming it", T, async () => {
    const dir = scratch();
    const { tariffs, ...without } = EXPECTED;
    assert.equal(tariffs, 12);
    const r = await rowCounts(["compare", write(dir, "a.json", EXPECTED), write(dir, "b.json", without)]);
    assert.equal(r.code, 1, r.all);
    assert.match(r.all, /\btariffs\b/);
  });

  test("an unreadable file: exit 1", T, async () => {
    const dir = scratch();
    const r = await rowCounts(["compare", write(dir, "a.json", EXPECTED), join(dir, "missing.json")]);
    assert.equal(r.code, 1, r.all);
  });

  test("a file that is not JSON: exit 1", T, async () => {
    const dir = scratch();
    const r = await rowCounts(["compare", write(dir, "a.json", EXPECTED), write(dir, "b.json", "not json")]);
    assert.equal(r.code, 1, r.all);
  });
});

describe("row-counts: as a script", () => {
  const requireScript = () => {
    if (!existsSync(SCRIPT)) {
      const e = new Error(`Cannot find module '${SCRIPT}' (scripts/row-counts.mjs does not exist)`);
      e.code = "ERR_MODULE_NOT_FOUND";
      throw e;
    }
  };

  test("importing the module runs nothing and exports run()", T, () => {
    requireScript();
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", `const m = await import(${JSON.stringify(pathToFileURL(SCRIPT).href)}); console.log(typeof m.run);`], {
      encoding: "utf8",
      env: { PATH: process.env.PATH },
      timeout: 8_000,
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "function\n");
    assert.equal(r.stderr, "");
  });

  test("compare from the command line: leads 5 → 6 exits 1 with the line; equal files exit 0", T, () => {
    requireScript();
    const dir = scratch();
    const a = join(dir, "a.json");
    const b = join(dir, "b.json");
    writeFileSync(a, JSON.stringify({ ...EXPECTED, leads: 5 }));
    writeFileSync(b, JSON.stringify({ ...EXPECTED, leads: 6 }));
    const diff = spawnSync(process.execPath, [SCRIPT, "compare", a, b], { encoding: "utf8", env: { PATH: process.env.PATH }, timeout: 8_000 });
    assert.equal(diff.status, 1, diff.stdout + diff.stderr);
    assert.ok((diff.stdout + diff.stderr).split("\n").includes("leads: 5 → 6"), diff.stdout + diff.stderr);
    const same = spawnSync(process.execPath, [SCRIPT, "compare", a, a], { encoding: "utf8", env: { PATH: process.env.PATH }, timeout: 8_000 });
    assert.equal(same.status, 0, same.stdout + same.stderr);
    assert.equal(same.stdout.trim(), SAME);
  });

  test("snapshot from the command line against the dev host: exit 1 before any network (no key printed)", T, () => {
    requireScript();
    const dir = scratch();
    const r = spawnSync(process.execPath, [SCRIPT, "snapshot", "--out", join(dir, "c.json")], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, E2E_SUPABASE_URL: "https://jaqwsprupfztbsondmpc.supabase.co", E2E_SERVICE_ROLE_KEY: KEY },
      timeout: 8_000,
    });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok(!(r.stdout + r.stderr).includes(KEY));
    assert.ok(!/Cannot find module|\n\s+at /.test(r.stderr), r.stderr);
    assert.equal(existsSync(join(dir, "c.json")), false);
  });
});

// ---------- step 3d finding F1 (tester, 2026-12-22) ----------
// Proof L1's positive control: the local gateway treats a REST call that sends a legacy JWT
// service key only as `apikey` as anon (401 / 42501); with `Authorization: Bearer <key>` as well
// it is service_role (200). So every one of the 10 calls (9 tables + auth) sends both headers,
// whatever the key's format: a JWT-shaped canary (the local stack and CI's legacy keys) and an
// sb_secret_-style canary (the newer format). Made-up keys built here; neither is a real key.
// Red before the fix: the 9 REST HEAD calls send no Authorization header (null).
const JWT_CANARY = [
  Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
  Buffer.from(JSON.stringify({ iss: "made-up-canary", role: "service_role", note: "row-counts test" })).toString("base64url"),
  "canary-signature-0000000000",
].join(".");
const SB_SECRET_CANARY = "sb_secret_canary0000000000000000000000";

describe("row-counts: Bearer on every call (step 3d F1, separate red check)", () => {
  for (const [name, key] of [["a JWT-shaped key", JWT_CANARY], ["an sb_secret_ key", SB_SECRET_CANARY]]) {
    test(`with ${name}: all 10 calls send apikey and Authorization: Bearer <key>; the key is in no output or file`, T, async () => {
      const { run } = await load();
      const sb = fakeSupabase(LOCAL);
      const dir = scratch();
      const file = join(dir, "counts.json");
      let out = "";
      let err = "";
      const code = await run(["snapshot", "--out", file], {
        env: { E2E_SUPABASE_URL: LOCAL, E2E_SERVICE_ROLE_KEY: key },
        fetch: sb.fetch,
        sleep: async () => {},
        now: () => Date.parse("2026-12-22T10:00:00Z"),
        stdout: { write: (s) => { out += String(s); return true; } },
        stderr: { write: (s) => { err += String(s); return true; } },
      });
      assert.equal(code, 0, out + err);
      assert.equal(sb.calls.length, 10);
      assert.equal(sb.calls.filter((c) => new URL(c.url).pathname.startsWith("/rest/v1/")).length, 9);
      for (const c of sb.calls) {
        assert.equal(c.headers.get("apikey"), key, `apikey on ${c.method} ${c.url}`);
        assert.equal(c.headers.get("authorization"), `Bearer ${key}`, `Authorization on ${c.method} ${c.url}`);
      }
      assert.ok(!(out + err).includes(key), "the key was printed");
      const text = readFileSync(file, "utf8");
      assert.ok(!text.includes(key), "the key was written to the snapshot");
      assert.deepEqual(JSON.parse(text), EXPECTED);
    });
  }

  test("an error answer with a JWT-shaped key (401 on staff_users) prints neither the key nor its Bearer header; no file", T, async () => {
    const { run } = await load();
    const sb = fakeSupabase(LOCAL, { table: { staff_users: { range: "0-2/3", status: 401 } } });
    const dir = scratch();
    const file = join(dir, "counts.json");
    let all = "";
    const sink = { write: (s) => { all += String(s); return true; } };
    const code = await run(["snapshot", "--out", file], {
      env: { E2E_SUPABASE_URL: LOCAL, E2E_SERVICE_ROLE_KEY: JWT_CANARY },
      fetch: sb.fetch, sleep: async () => {}, now: () => 0, stdout: sink, stderr: sink,
    });
    assert.equal(code, 1, all);
    assert.equal(sb.calls.length, 1);
    assert.equal(sb.calls[0].headers.get("authorization"), `Bearer ${JWT_CANARY}`, "the first REST call has no Bearer");
    assert.ok(!all.includes(JWT_CANARY), all);
    assert.ok(!all.includes("canary-signature-0000000000"), all);
    assert.equal(existsSync(file), false, "a snapshot file was written");
  });
});
