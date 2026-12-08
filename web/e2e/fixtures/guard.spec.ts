// Guard and reset refusals: spec 00-sdlc-foundations, FR-5 "Guard" and "Reset",
// Test strategy row 8 (AC-8). Project `guards`: Node only, no browser, no
// dependencies. Tester-owned.
//
// Interface this file fixes for fixtures/guard.ts, fixtures/reset.ts and
// fixtures/users.ts (written in 7c):
//   guard({ supabaseUrl, emails, ci }): void
//     throws an Error whose message contains "E2E guard refused" unless the URL
//     host is exactly 127.0.0.1 or localhost, or exactly
//     jaqwsprupfztbsondmpc.supabase.co with ci === "true"; and unless every
//     email ends "@example.test". `ci` is optional and defaults to
//     process.env.CI.
//   resetFixtures({ supabaseUrl, serviceRoleKey, ci, users }): Promise<void>
//     calls guard() first, before any network call; `users` defaults to
//     fixtureUsers.
//   fixtureUsers: { super, staff, landlord, invitee }, each with `email`.
//
// Every case is independent of the runner's environment: `ci` is passed
// explicitly, except in the cases about the default, which set or delete
// process.env.CI themselves and restore it afterwards.
//
// No test here may touch the network: the pure cases make no calls, the reset
// cases run behind a recording fetch stub, and the child run points at a
// `.invalid` host and a closed port.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { guard } from "./guard";
import * as guardModule from "./guard";
import { resetFixtures } from "./reset";
import * as resetModule from "./reset";
import * as teardownModule from "./run-scope.teardown";
import { fixtureUsers } from "./users";

// 00b S3a: the new interfaces (guardBuild, runScopeDecision, the teardown's record path,
// assertProtectedUnchanged) are reached through the module namespaces, so that before S3c
// this file still typechecks and loads, the existing cases keep running, and each new
// case fails on its own (e.g. "guardBuild is not a function").

const GUARD_MESSAGE = "E2E guard refused";

const DEV_HOST_URL = "https://jaqwsprupfztbsondmpc.supabase.co";
const LOCAL_URL = "http://127.0.0.1:54321";
const FIXTURE_EMAILS = [
  "e2e-super@example.test",
  "e2e-staff@example.test",
  "e2e-landlord@example.test",
  "e2e-invitee@example.test",
];

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// Runs fn with process.env.CI set to value (or deleted when undefined), then
// restores the runner's own value.
function withProcessCI<T>(value: string | undefined, fn: () => T): T {
  const had = Object.prototype.hasOwnProperty.call(process.env, "CI");
  const saved = process.env.CI;
  if (value === undefined) delete process.env.CI;
  else process.env.CI = value;
  try {
    return fn();
  } finally {
    if (had) process.env.CI = saved;
    else delete process.env.CI;
  }
}

test.describe("guard: refused hosts", () => {
  const refused: Array<{ name: string; supabaseUrl: string; ci: string }> = [
    { name: "another Supabase project, even with CI=true", supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co", ci: "true" },
    { name: "the dev host with CI=false", supabaseUrl: DEV_HOST_URL, ci: "false" },
    { name: "the dev host with CI empty", supabaseUrl: DEV_HOST_URL, ci: "" },
    { name: "the dev host with CI=1", supabaseUrl: DEV_HOST_URL, ci: "1" },
    { name: "the dev ref as a subdomain of another host", supabaseUrl: "https://jaqwsprupfztbsondmpc.supabase.co.evil.example", ci: "true" },
    { name: "the dev ref in the path of another host", supabaseUrl: "https://evil.example/jaqwsprupfztbsondmpc", ci: "true" },
    { name: "the dev host as userinfo before another host", supabaseUrl: "https://jaqwsprupfztbsondmpc.supabase.co@evil.example", ci: "true" },
    { name: "an unparsable URL", supabaseUrl: "not a url", ci: "true" },
  ];
  for (const c of refused) {
    test(`refuses ${c.name}`, () => {
      expect(() => guard({ supabaseUrl: c.supabaseUrl, emails: FIXTURE_EMAILS, ci: c.ci })).toThrow(GUARD_MESSAGE);
    });
  }
});

test.describe("guard: ci defaults to process.env.CI", () => {
  test("refuses the dev host when ci is omitted and process.env.CI is unset", () => {
    withProcessCI(undefined, () => {
      expect(() => guard({ supabaseUrl: DEV_HOST_URL, emails: FIXTURE_EMAILS })).toThrow(GUARD_MESSAGE);
    });
  });

  test("refuses the dev host when ci is omitted and process.env.CI is false", () => {
    withProcessCI("false", () => {
      expect(() => guard({ supabaseUrl: DEV_HOST_URL, emails: FIXTURE_EMAILS })).toThrow(GUARD_MESSAGE);
    });
  });

  test("allows the dev host when ci is omitted and process.env.CI is true", () => {
    withProcessCI("true", () => {
      expect(() => guard({ supabaseUrl: DEV_HOST_URL, emails: FIXTURE_EMAILS })).not.toThrow();
    });
  });
});

test.describe("guard: refused emails", () => {
  const refused = [
    "e2e-staff@example.com",
    "e2e-staff@notexample.test",
    "e2e-staff@example.test.evil.example",
  ];
  for (const email of refused) {
    test(`refuses the fixture email ${email}`, () => {
      expect(() => guard({ supabaseUrl: LOCAL_URL, emails: [...FIXTURE_EMAILS, email], ci: "false" })).toThrow(GUARD_MESSAGE);
    });
  }
});

test.describe("guard: allowed", () => {
  const allowed: Array<{ name: string; supabaseUrl: string; ci: string }> = [
    { name: "127.0.0.1 with CI=false", supabaseUrl: LOCAL_URL, ci: "false" },
    { name: "localhost with CI=false", supabaseUrl: "http://localhost:54321", ci: "false" },
    { name: "127.0.0.1 with CI=true", supabaseUrl: LOCAL_URL, ci: "true" },
    { name: "the exact dev host with CI=true", supabaseUrl: DEV_HOST_URL, ci: "true" },
  ];
  for (const c of allowed) {
    test(`allows ${c.name} with @example.test emails`, () => {
      expect(() => guard({ supabaseUrl: c.supabaseUrl, emails: FIXTURE_EMAILS, ci: c.ci })).not.toThrow();
    });
  }
});

test.describe("reset: guard runs before any network call", () => {
  let calls: string[] = [];
  let realFetch: typeof globalThis.fetch;

  test.beforeEach(() => {
    calls = [];
    realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      calls.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      return new Response("{}", { status: 599 });
    }) as typeof globalThis.fetch;
  });

  test.afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test("the fetch stub records calls", async () => {
    await globalThis.fetch("http://127.0.0.1:9/stub-self-test");
    expect(calls).toEqual(["http://127.0.0.1:9/stub-self-test"]);
  });

  test("refuses a non-allowed host with 0 fetch calls", async () => {
    await expect(
      resetFixtures({ supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co", serviceRoleKey: "dummy-service-key", ci: "true" }),
    ).rejects.toThrow(GUARD_MESSAGE);
    expect(calls).toHaveLength(0);
  });

  test("refuses a non-.test fixture email with 0 fetch calls", async () => {
    const users = { ...fixtureUsers, staff: { ...fixtureUsers.staff, email: "e2e-staff@example.com" } };
    await expect(
      resetFixtures({ supabaseUrl: LOCAL_URL, serviceRoleKey: "dummy-service-key", ci: "false", users }),
    ).rejects.toThrow(GUARD_MESSAGE);
    expect(calls).toHaveLength(0);
  });
});

test.describe("reset: the fixtures project exits non-zero on a refused host", () => {
  test("child playwright test --project=fixtures fails with the guard message", () => {
    test.setTimeout(120_000);
    const outDir = mkdtempSync(path.join(os.tmpdir(), "cc-guard-child-"));
    try {
      // CI is set explicitly so the child behaves the same locally and in
      // GitHub Actions; "true" is the stricter case (forbidOnly on) and must
      // not loosen the guard for a non-allowed host.
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        CI: "true",
        E2E_TARGET: "local",
        E2E_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co.invalid",
        E2E_BASE_URL: "http://127.0.0.1:9",
        E2E_ANON_KEY: "dummy-anon-key",
        E2E_SERVICE_ROLE_KEY: "dummy-service-key",
      };
      const child = spawnSync(
        process.execPath,
        [
          path.join(webDir, "node_modules", "@playwright", "test", "cli.js"),
          "test",
          "-c",
          "e2e/playwright.config.ts",
          "--project=fixtures",
          "--reporter=line",
          `--output=${outDir}`,
        ],
        { cwd: webDir, env, encoding: "utf8", timeout: 110_000 },
      );
      expect(child.error).toBeUndefined();
      expect(child.status).not.toBe(0);
      expect(`${child.stdout}\n${child.stderr}`).toContain(GUARD_MESSAGE);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});

// ── 00b S3a: FR-3 N3, run scope on dev, end-of-run re-hash (spec 00b, Test strategy
// "AC-3 in detail" and "AC-8 in detail"). Interfaces fixed here for S3c:
//
//   guard.ts  guardBuild({ supabaseUrl, distDir }): void
//     Reads <distDir>/build-target.json (written by vite build, FR-3 N3). File reads only,
//     no network. Throws an Error whose message starts exactly
//     "E2E guard refused: the built app points at " when process.env.E2E_BASE_URL is set
//     (non-empty), when the file is missing or unparsable, when it has no non-empty
//     supabaseUrl string or that is not a URL, or when its origin differs from the origin
//     of supabaseUrl. The mismatch message names the built app's origin. Origins are
//     compared, not host names, so localhost and 127.0.0.1 differ; a trailing slash or
//     a path on either side does not matter.
//     fixtures.setup.ts calls it after guard() and before recordRunStart(), with
//     distDir = process.env.E2E_DIST_DIR || web/dist. smoke.spec.ts reads the same file
//     (E2E_DIST_DIR || web/dist) when E2E_BASE_URL is unset, and refuses with the same
//     message prefix before opening a page when E2E_SUPABASE_URL is set and differs.
//
//   run-scope.teardown.ts  runScopeDecision(target, start, runId, supabaseUrl)
//       -> { run: true } | { run: false; message: string }   (pure)
//     dev with no record, or a record for another run id or URL: throws exactly
//       "Run scope: skipped on dev (the fixtures project recorded no run start for this run)".
//     local with no matching record: { run: false, message: today's skip line }.
//     any other target (smoke, prod, unset): { run: false, message: today's skip line }.
//     A matching record on local or dev: { run: true }.
//   The default export takes an optional { recordPath } (Playwright passes its config
//   object, which has none; the default is RUN_SCOPE_FILE) and logs the skip message.
//
//   reset.ts  assertProtectedUnchanged(atStart, now): void   (pure)
//     atStart/now: { staffUsersHash, staffUsersCount, bootstrap } (helpers/service.ts
//     ProtectedSnapshot). Same count and hash, and the bootstrap list keeps every entry
//     at start in order with only the super fixture appended: returns. Otherwise throws
//     "Protected rows changed during the run:" followed by one indented line per problem
//     (exact formats in the cases below).

type GuardBuild = (opts: { supabaseUrl: string; distDir: string }) => void;
type Decision = { run: true } | { run: false; message: string };
type RunScopeDecision = (target: string | undefined, start: unknown, runId: string, supabaseUrl: string) => Decision;
type Teardown = (opts?: { recordPath?: string }) => Promise<void>;
type Snapshot = { staffUsersHash: string; staffUsersCount: number; bootstrap: string[] };
type AssertProtected = (atStart: Snapshot, now: Snapshot) => void;

const guardBuild: GuardBuild = (opts) => (guardModule as unknown as { guardBuild: GuardBuild }).guardBuild(opts);
const runScopeDecision: RunScopeDecision = (...args) =>
  (teardownModule as unknown as { runScopeDecision: RunScopeDecision }).runScopeDecision(...args);
const runScopeTeardown = teardownModule.default as unknown as Teardown;
const assertProtectedUnchanged: AssertProtected = (a, b) =>
  (resetModule as unknown as { assertProtectedUnchanged: AssertProtected }).assertProtectedUnchanged(a, b);

const BUILD_REFUSED = "E2E guard refused: the built app points at ";
const DEV_SKIP = "Run scope: skipped on dev (the fixtures project recorded no run start for this run)";
const NO_RECORD_SKIP = "Run scope: skipped (the fixtures project recorded no run start for this run)";

/** Replaces globalThis.fetch with a recorder for every case in the enclosing describe. */
function recordFetchCalls(): { calls: string[] } {
  const state = { calls: [] as string[] };
  let realFetch: typeof globalThis.fetch;
  test.beforeEach(() => {
    state.calls = [];
    realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      state.calls.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      return new Response("{}", { status: 599 });
    }) as typeof globalThis.fetch;
  });
  test.afterEach(() => {
    globalThis.fetch = realFetch;
  });
  return state;
}

/** Runs fn with the given env variables set (or deleted when undefined), then restores them. */
async function withEnv<T>(vars: Record<string, string | undefined>, fn: () => T | Promise<T>): Promise<T> {
  const saved = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(vars)) {
    saved.set(k, Object.prototype.hasOwnProperty.call(process.env, k) ? process.env[k] : undefined);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

/** A temp dist dir; `content` is written as build-target.json unless null. */
function makeDist(content: string | null): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "cc-build-target-"));
  if (content !== null) writeFileSync(path.join(dir, "build-target.json"), content);
  return dir;
}

const target = (supabaseUrl: string, appEnv = "dev") => JSON.stringify({ supabaseUrl, appEnv });

function thrownMessage(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  return "(no error thrown)";
}

test.describe("guardBuild: refuses before any network call (N3, AC-3)", () => {
  const fetches = recordFetchCalls();
  const dirs: string[] = [];
  test.afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const dist = (content: string | null) => {
    const d = makeDist(content);
    dirs.push(d);
    return d;
  };

  const refused: Array<{ name: string; file: string | null; supabaseUrl: string; names?: string }> = [
    { name: "build-target.json is missing", file: null, supabaseUrl: LOCAL_URL },
    { name: "build-target.json is not JSON", file: "{not json", supabaseUrl: LOCAL_URL },
    { name: "build-target.json has no supabaseUrl", file: JSON.stringify({ appEnv: "dev" }), supabaseUrl: LOCAL_URL },
    { name: "build-target.json has an empty supabaseUrl (the build had no VITE_SUPABASE_URL)", file: target(""), supabaseUrl: LOCAL_URL },
    { name: "build-target.json has a supabaseUrl that is not a URL", file: target("not a url"), supabaseUrl: LOCAL_URL },
    {
      name: "the built app points at another Supabase project",
      file: target("https://abcdefghijklmnopqrst.supabase.co"),
      supabaseUrl: LOCAL_URL,
      names: "https://abcdefghijklmnopqrst.supabase.co",
    },
    {
      name: "localhost vs 127.0.0.1 (origins compared, not hosts by name)",
      file: target("http://localhost:54321"),
      supabaseUrl: LOCAL_URL,
      names: "http://localhost:54321",
    },
    {
      name: "same host, another port",
      file: target("http://127.0.0.1:54322"),
      supabaseUrl: LOCAL_URL,
      names: "http://127.0.0.1:54322",
    },
    {
      name: "the built app points at the local stack while the target is dev",
      file: target(LOCAL_URL),
      supabaseUrl: DEV_HOST_URL,
      names: LOCAL_URL,
    },
  ];
  for (const c of refused) {
    test(`refuses when ${c.name}, with 0 fetch calls`, async () => {
      const distDir = dist(c.file);
      const message = await withEnv({ E2E_BASE_URL: undefined }, () => thrownMessage(() => guardBuild({ supabaseUrl: c.supabaseUrl, distDir })));
      expect(message.startsWith(BUILD_REFUSED), `message: ${message}`).toBe(true);
      if (c.names) expect(message).toContain(c.names);
      expect(fetches.calls).toHaveLength(0);
    });
  }

  test("refuses whenever E2E_BASE_URL is set, even with a matching build, with 0 fetch calls", async () => {
    const distDir = dist(target(LOCAL_URL));
    const message = await withEnv({ E2E_BASE_URL: "http://127.0.0.1:4173" }, () => thrownMessage(() => guardBuild({ supabaseUrl: LOCAL_URL, distDir })));
    expect(message.startsWith(BUILD_REFUSED), `message: ${message}`).toBe(true);
    expect(fetches.calls).toHaveLength(0);
  });

  const allowed: Array<{ name: string; built: string; supabaseUrl: string }> = [
    { name: "the same origin", built: LOCAL_URL, supabaseUrl: LOCAL_URL },
    { name: "a trailing slash on the target", built: LOCAL_URL, supabaseUrl: `${LOCAL_URL}/` },
    { name: "a trailing slash in the build", built: `${LOCAL_URL}/`, supabaseUrl: LOCAL_URL },
    { name: "a path on the target", built: LOCAL_URL, supabaseUrl: `${LOCAL_URL}/rest/v1` },
    { name: "a path in the build", built: `${DEV_HOST_URL}/rest/v1`, supabaseUrl: DEV_HOST_URL },
  ];
  for (const c of allowed) {
    test(`allows ${c.name}, with 0 fetch calls`, async () => {
      const distDir = dist(target(c.built));
      const message = await withEnv({ E2E_BASE_URL: undefined }, () => thrownMessage(() => guardBuild({ supabaseUrl: c.supabaseUrl, distDir })));
      expect(message).toBe("(no error thrown)");
      expect(fetches.calls).toHaveLength(0);
    });
  }
});

test.describe("run scope on dev: the decision (FR-3, AC-3)", () => {
  const fetches = recordFetchCalls();
  const ID = "47472725995-1";
  const start = (runId: string, supabaseUrl: string) => ({
    runId,
    supabaseUrl,
    watermarks: { staff_users: null, staff_invites: null, leads: null, lead_activities: null, tariffs: null },
  });

  test("dev with no run-start record throws exactly, with 0 fetch calls", () => {
    expect(thrownMessage(() => runScopeDecision("dev", null, ID, DEV_HOST_URL))).toBe(DEV_SKIP);
    expect(fetches.calls).toHaveLength(0);
  });

  test("dev with a record for another run id throws exactly, with 0 fetch calls", () => {
    expect(thrownMessage(() => runScopeDecision("dev", start("47472725995-2", DEV_HOST_URL), ID, DEV_HOST_URL))).toBe(DEV_SKIP);
    expect(fetches.calls).toHaveLength(0);
  });

  test("dev with a record for another Supabase URL throws exactly, with 0 fetch calls", () => {
    expect(thrownMessage(() => runScopeDecision("dev", start(ID, LOCAL_URL), ID, DEV_HOST_URL))).toBe(DEV_SKIP);
    expect(fetches.calls).toHaveLength(0);
  });

  test("dev with this run's record runs the check", () => {
    expect(runScopeDecision("dev", start(ID, DEV_HOST_URL), ID, DEV_HOST_URL)).toEqual({ run: true });
  });

  test("local with this run's record runs the check", () => {
    expect(runScopeDecision("local", start(ID, LOCAL_URL), ID, LOCAL_URL)).toEqual({ run: true });
  });

  test("local with no record keeps today's skip (guard.spec's child run depends on it)", () => {
    expect(runScopeDecision("local", null, ID, LOCAL_URL)).toEqual({ run: false, message: NO_RECORD_SKIP });
  });

  test("local with a record for another run id keeps today's skip", () => {
    expect(runScopeDecision("local", start("other", LOCAL_URL), ID, LOCAL_URL)).toEqual({ run: false, message: NO_RECORD_SKIP });
  });

  const others: Array<{ target: string | undefined; message: string }> = [
    { target: "smoke", message: 'Run scope: skipped (E2E_TARGET is "smoke", not local or dev)' },
    { target: "prod", message: 'Run scope: skipped (E2E_TARGET is "prod", not local or dev)' },
    { target: undefined, message: "Run scope: skipped (E2E_TARGET is unset, not local or dev)" },
  ];
  for (const c of others) {
    test(`E2E_TARGET ${c.target ?? "unset"} keeps today's skip, even with no record`, () => {
      expect(runScopeDecision(c.target, null, ID, DEV_HOST_URL)).toEqual({ run: false, message: c.message });
    });
  }
});

test.describe("run scope on dev: the teardown with a record path (FR-3, AC-3)", () => {
  const fetches = recordFetchCalls();
  let dir = "";
  let logs: string[] = [];
  let realLog: typeof console.log;
  test.beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "cc-run-scope-"));
    logs = [];
    realLog = console.log;
    console.log = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  });
  test.afterEach(() => {
    console.log = realLog;
    rmSync(dir, { recursive: true, force: true });
  });

  // A unique run id and a closed port, so nothing here can match a real run-start record
  // or reach a real Supabase.
  const ENV = { E2E_RUN_ID: `guard-spec-${process.pid}-${Date.now()}`, E2E_SUPABASE_URL: "http://127.0.0.1:9", E2E_SERVICE_ROLE_KEY: "dummy-service-key" };

  test("E2E_TARGET=dev and no record at the path: rejects exactly, with 0 fetch calls", async () => {
    const recordPath = path.join(dir, "missing.json");
    const err = await withEnv({ ...ENV, E2E_TARGET: "dev" }, () => runScopeTeardown({ recordPath }).then(() => null, (e: unknown) => e));
    expect(err instanceof Error ? err.message : String(err)).toBe(DEV_SKIP);
    expect(fetches.calls).toHaveLength(0);
  });

  test("E2E_TARGET=dev and a record for another run id: rejects exactly, with 0 fetch calls", async () => {
    const recordPath = path.join(dir, "run-scope.json");
    writeFileSync(recordPath, JSON.stringify({
      runId: "another-run", supabaseUrl: ENV.E2E_SUPABASE_URL,
      watermarks: { staff_users: null, staff_invites: null, leads: null, lead_activities: null, tariffs: null },
    }));
    const err = await withEnv({ ...ENV, E2E_TARGET: "dev" }, () => runScopeTeardown({ recordPath }).then(() => null, (e: unknown) => e));
    expect(err instanceof Error ? err.message : String(err)).toBe(DEV_SKIP);
    expect(fetches.calls).toHaveLength(0);
  });

  test("E2E_TARGET=local and no record at the path: resolves and logs today's skip line, 0 fetch calls (characterization)", async () => {
    const recordPath = path.join(dir, "missing.json");
    await withEnv({ ...ENV, E2E_TARGET: "local" }, () => runScopeTeardown({ recordPath }));
    expect(logs).toEqual([NO_RECORD_SKIP]);
    expect(fetches.calls).toHaveLength(0);
  });
});

test.describe("end-of-run re-hash: protected rows unchanged by the whole run (AC-8)", () => {
  const H1 = "1".repeat(64);
  const H2 = "2".repeat(64);
  const OWNERS = ["owner-one@example.test", "owner-two@example.test"];
  const snap = (staffUsersCount: number, staffUsersHash: string, bootstrap: string[]): Snapshot =>
    ({ staffUsersCount, staffUsersHash, bootstrap });

  test("the same count, hash and bootstrap list: ok", () => {
    expect(thrownMessage(() => assertProtectedUnchanged(snap(2, H1, OWNERS), snap(2, H1, [...OWNERS])))).toBe("(no error thrown)");
  });

  test("only the super fixture appended to the bootstrap list: ok", () => {
    expect(thrownMessage(() => assertProtectedUnchanged(snap(2, H1, OWNERS), snap(2, H1, [...OWNERS, fixtureUsers.super.email])))).toBe("(no error thrown)");
  });

  test("a changed staff_users hash throws, naming the table, counts and hashes", () => {
    expect(thrownMessage(() => assertProtectedUnchanged(snap(2, H1, OWNERS), snap(2, H2, OWNERS)))).toBe(
      "Protected rows changed during the run:\n" +
        `  staff_users (non-fixture): 2 row(s) sha256 ${H1} at run start, now 2 row(s) sha256 ${H2}`,
    );
  });

  test("a changed staff_users count throws, naming the table, counts and hashes", () => {
    expect(thrownMessage(() => assertProtectedUnchanged(snap(2, H1, OWNERS), snap(3, H2, OWNERS)))).toBe(
      "Protected rows changed during the run:\n" +
        `  staff_users (non-fixture): 2 row(s) sha256 ${H1} at run start, now 3 row(s) sha256 ${H2}`,
    );
  });

  test("a bootstrap entry removed throws, naming the setting and both lists", () => {
    expect(thrownMessage(() => assertProtectedUnchanged(snap(2, H1, OWNERS), snap(2, H1, [OWNERS[0]])))).toBe(
      "Protected rows changed during the run:\n" +
        '  settings.bootstrap_super_admins: ["owner-one@example.test","owner-two@example.test"] at run start, now ["owner-one@example.test"]',
    );
  });

  test("a bootstrap list reordered throws", () => {
    expect(thrownMessage(() => assertProtectedUnchanged(snap(2, H1, OWNERS), snap(2, H1, [OWNERS[1], OWNERS[0]])))).toBe(
      "Protected rows changed during the run:\n" +
        '  settings.bootstrap_super_admins: ["owner-one@example.test","owner-two@example.test"] at run start, now ["owner-two@example.test","owner-one@example.test"]',
    );
  });

  test("another email appended to the bootstrap list throws", () => {
    expect(thrownMessage(() => assertProtectedUnchanged(snap(2, H1, OWNERS), snap(2, H1, [...OWNERS, "someone-else@example.test"])))).toBe(
      "Protected rows changed during the run:\n" +
        '  settings.bootstrap_super_admins: ["owner-one@example.test","owner-two@example.test"] at run start, now ["owner-one@example.test","owner-two@example.test","someone-else@example.test"]',
    );
  });

  test("both changed: one line each, staff_users first", () => {
    expect(thrownMessage(() => assertProtectedUnchanged(snap(2, H1, OWNERS), snap(1, H2, [])))).toBe(
      "Protected rows changed during the run:\n" +
        `  staff_users (non-fixture): 2 row(s) sha256 ${H1} at run start, now 1 row(s) sha256 ${H2}\n` +
        '  settings.bootstrap_super_admins: ["owner-one@example.test","owner-two@example.test"] at run start, now []',
    );
  });
});

test.describe("child runs refuse a mismatched build before any network call (N3, AC-3)", () => {
  // A dist "built for" 127.0.0.1 while the target is localhost: the same machine, a
  // different origin, so only guardBuild (not guard) can refuse it. Port 9 is closed, so
  // nothing can reach a real Supabase even before S3c. E2E_BASE_URL is unset (guardBuild
  // refuses it outright) and CI is empty so the config's preview server reuses a running
  // one; web/dist must exist for the preview (the loop and CI build it first).
  const BUILT = "http://127.0.0.1:9";
  const TARGET = "http://localhost:9";
  const RUN_SCOPE_FILE = path.join(webDir, "test-results", "e2e", "run-scope.json");

  function runChild(project: "fixtures" | "smoke", distDir: string, outDir: string) {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      CI: "",
      E2E_TARGET: "local",
      E2E_SUPABASE_URL: TARGET,
      E2E_ANON_KEY: "dummy-anon-key",
      E2E_SERVICE_ROLE_KEY: "dummy-service-key",
      E2E_DIST_DIR: distDir,
      E2E_RUN_ID: `guard-child-${process.pid}-${Date.now()}`,
      PLAYWRIGHT_JSON_OUTPUT_NAME: path.join(outDir, "results.json"),
    };
    delete env.E2E_BASE_URL;
    return spawnSync(
      process.execPath,
      [
        path.join(webDir, "node_modules", "@playwright", "test", "cli.js"),
        "test",
        "-c",
        "e2e/playwright.config.ts",
        `--project=${project}`,
        "--reporter=json",
        `--output=${path.join(outDir, "artifacts")}`,
      ],
      { cwd: webDir, env, encoding: "utf8", timeout: 110_000 },
    );
  }

  const readIfExists = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : null);

  for (const project of ["fixtures", "smoke"] as const) {
    test(`child playwright test --project=${project} refuses with the build guard message`, () => {
      test.setTimeout(120_000);
      const distDir = makeDist(target(BUILT));
      const outDir = mkdtempSync(path.join(os.tmpdir(), `cc-guard-child-${project}-`));
      const recordBefore = readIfExists(RUN_SCOPE_FILE);
      try {
        const child = runChild(project, distDir, outDir);
        expect(child.error).toBeUndefined();
        const output = `${child.stdout}\n${child.stderr}\n${readIfExists(path.join(outDir, "results.json")) ?? ""}`;
        expect(child.status, output.slice(0, 4000)).not.toBe(0);
        expect(output).toContain(BUILD_REFUSED.trimEnd());
        // 00b S3c (verifier 3b note): the refusal came before any network call, so no fetch failed.
        expect(output).not.toContain("fetch failed");
        // Nothing ran: no test passed (smoke opened no page; fixtures reset nothing) ...
        const report = JSON.parse(readFileSync(path.join(outDir, "results.json"), "utf8")) as { stats: { expected: number } };
        expect(report.stats.expected, "tests that passed in the child run").toBe(0);
        // ... and no run-start record was written.
        expect(readIfExists(RUN_SCOPE_FILE), "run-scope.json unchanged by the child run").toBe(recordBefore);
      } finally {
        rmSync(distDir, { recursive: true, force: true });
        rmSync(outDir, { recursive: true, force: true });
      }
    });
  }
});

// ── 00b S3c: E2E_DIST_DIR is a local-only test override (verifier 3b confinement). The
// build guard reads web/dist unless E2E_TARGET=local and CI and GITHUB_ACTIONS are both
// unset (or empty); tests/hooks/repo-config.test.mjs checks no workflow sets it.
test.describe("buildDistDir: E2E_DIST_DIR only on a local, non-CI run (N3)", () => {
  const WEB_DIST = path.join(webDir, "dist");
  const OTHER = path.join(os.tmpdir(), "cc-other-dist");
  const buildDistDir = guardModule.buildDistDir;

  test("no override: web/dist", () => {
    expect(buildDistDir({ E2E_TARGET: "local" })).toBe(WEB_DIST);
  });

  test("local, CI and GITHUB_ACTIONS unset: the override", () => {
    expect(buildDistDir({ E2E_DIST_DIR: OTHER, E2E_TARGET: "local" })).toBe(OTHER);
  });

  test("local, CI and GITHUB_ACTIONS empty (guard.spec's child run): the override", () => {
    expect(buildDistDir({ E2E_DIST_DIR: OTHER, E2E_TARGET: "local", CI: "", GITHUB_ACTIONS: "" })).toBe(OTHER);
  });

  const ignored: Array<{ name: string; env: Record<string, string> }> = [
    { name: "CI=true", env: { E2E_TARGET: "local", CI: "true" } },
    { name: "GITHUB_ACTIONS=true with CI empty", env: { E2E_TARGET: "local", CI: "", GITHUB_ACTIONS: "true" } },
    { name: "E2E_TARGET=dev", env: { E2E_TARGET: "dev" } },
    { name: "E2E_TARGET unset", env: {} },
    { name: "E2E_TARGET=prod", env: { E2E_TARGET: "prod" } },
  ];
  for (const c of ignored) {
    test(`${c.name}: web/dist, the override ignored`, () => {
      expect(buildDistDir({ ...c.env, E2E_DIST_DIR: OTHER })).toBe(WEB_DIST);
    });
  }
});

// ── 00b S3c follow-up (coordinator, privacy): the run-start record goes into the evidence
// (kept 30 days), so it holds no real address. The protected snapshot is stored as
// digests only: { staffUsersHash, staffUsersCount, bootstrapHash, bootstrapCount }, where
// bootstrapHash is sha256 of the JSON of the list in order (order matters: a reordered
// list must fail). The teardown compares digests (reset.ts assertProtectedDigestUnchanged),
// and its messages carry counts and hashes, never addresses.
// The non-.test addresses below are the existing guard-negative strings, not real ones.
type Digest = { staffUsersHash: string; staffUsersCount: number; bootstrapHash: string; bootstrapCount: number };
type RecordRunStart = (db: unknown, supabaseUrl: string, atStart?: unknown, recordPath?: string) => Promise<unknown>;
type DigestOf = (s: Snapshot) => Digest;
type AssertDigest = (atStart: Digest, now: Snapshot) => void;
const recordRunStart = teardownModule.recordRunStart as unknown as RecordRunStart;
const protectedDigest: DigestOf = (s) => (resetModule as unknown as { protectedDigest: DigestOf }).protectedDigest(s);
const assertProtectedDigestUnchanged: AssertDigest = (a, b) =>
  (resetModule as unknown as { assertProtectedDigestUnchanged: AssertDigest }).assertProtectedDigestUnchanged(a, b);

const NON_TEST_A = "e2e-staff@example.com";
const NON_TEST_B = "e2e-staff@example.test.evil.example";

/** Every address-like token in text that does not end ".test". */
function nonTestAddresses(text: string): string[] {
  return (text.match(/[^\s"'@,[\]{}]+@[^\s"'@,[\]{}]+/g) ?? []).filter((a) => !a.toLowerCase().endsWith(".test"));
}

/** A read-only stand-in for the supabase-js chain recordRunStart uses: from().select().order().limit(). */
function fakeDb(): unknown {
  return {
    from: () => ({
      select: (col: string) => ({
        order: () => ({ limit: async () => ({ data: [{ [col]: "2026-12-08T00:00:00.000000+00:00" }], error: null }) }),
      }),
    }),
  };
}

test.describe("run-start record: no real addresses in the evidence (AC-8, privacy)", () => {
  let dir = "";
  test.beforeEach(() => { dir = mkdtempSync(path.join(os.tmpdir(), "cc-run-start-")); });
  test.afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  test("the self-check finds a non-.test address and ignores .test ones", () => {
    expect(nonTestAddresses(JSON.stringify({ a: [NON_TEST_A, "x@example.test"] }))).toEqual([NON_TEST_A]);
  });

  test("the record written by recordRunStart holds no @ from a non-.test address, only digests", async () => {
    const recordPath = path.join(dir, "run-scope.json");
    const snapshot = { staffUsersHash: "1".repeat(64), staffUsersCount: 3, bootstrap: [NON_TEST_A, NON_TEST_B], nonFixtureEmails: [NON_TEST_A, NON_TEST_B] };
    await withEnv({ E2E_RUN_ID: "guard-spec-record" }, () => recordRunStart(fakeDb(), LOCAL_URL, snapshot, recordPath));
    const text = readFileSync(recordPath, "utf8");
    expect(nonTestAddresses(text), "non-.test addresses in the run-start record").toEqual([]);
    const record = JSON.parse(text) as { runId: string; protected: Record<string, unknown> };
    expect(record.runId).toBe("guard-spec-record");
    expect(record.protected).toEqual(protectedDigest(snapshot));
    expect(record.protected.bootstrapCount).toBe(2);
    expect(record.protected.bootstrapHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

test.describe("end-of-run re-hash from digests (AC-8, privacy)", () => {
  const H1 = "1".repeat(64);
  const H2 = "2".repeat(64);
  const OWNERS = [NON_TEST_A, NON_TEST_B];
  const snap = (staffUsersCount: number, staffUsersHash: string, bootstrap: string[]): Snapshot =>
    ({ staffUsersCount, staffUsersHash, bootstrap });
  const start = () => protectedDigest(snap(2, H1, OWNERS));

  test("the digest of the same list is the same; a reordered list differs", () => {
    expect(protectedDigest(snap(2, H1, [...OWNERS])).bootstrapHash).toBe(start().bootstrapHash);
    expect(protectedDigest(snap(2, H1, [OWNERS[1], OWNERS[0]])).bootstrapHash).not.toBe(start().bootstrapHash);
  });

  test("unchanged: ok", () => {
    expect(thrownMessage(() => assertProtectedDigestUnchanged(start(), snap(2, H1, [...OWNERS])))).toBe("(no error thrown)");
  });

  test("only the super fixture appended: ok", () => {
    expect(thrownMessage(() => assertProtectedDigestUnchanged(start(), snap(2, H1, [...OWNERS, fixtureUsers.super.email])))).toBe("(no error thrown)");
  });

  test("a changed staff_users hash throws, naming the table, counts and hashes", () => {
    expect(thrownMessage(() => assertProtectedDigestUnchanged(start(), snap(2, H2, OWNERS)))).toBe(
      "Protected rows changed during the run:\n" +
        `  staff_users (non-fixture): 2 row(s) sha256 ${H1} at run start, now 2 row(s) sha256 ${H2}`,
    );
  });

  const changed: Array<{ name: string; bootstrap: string[] }> = [
    { name: "an entry removed", bootstrap: [OWNERS[0]] },
    { name: "the list reordered", bootstrap: [OWNERS[1], OWNERS[0]] },
    { name: "another address appended", bootstrap: [...OWNERS, NON_TEST_A] },
    { name: "the list emptied", bootstrap: [] },
  ];
  for (const c of changed) {
    test(`bootstrap list ${c.name}: throws with counts and hashes, and no address in the message`, () => {
      const now = snap(2, H1, c.bootstrap);
      const nowDigest = protectedDigest(now);
      const message = thrownMessage(() => assertProtectedDigestUnchanged(start(), now));
      expect(message).toBe(
        "Protected rows changed during the run:\n" +
          `  settings.bootstrap_super_admins: 2 entry(ies) sha256 ${start().bootstrapHash} at run start, ` +
          `now ${c.bootstrap.length} entry(ies) sha256 ${nowDigest.bootstrapHash}`,
      );
      expect(message).not.toContain("@");
    });
  }
});

// ── 00b S4a (Sankar's pre-approval, orchestrator 2026-12-08): the two 00a reset checks on
// the bootstrap list in fixtures.setup.ts (the "existing entries" toEqual and the "super
// fixture is on the list" toContain) printed the whole list, real super-admin addresses
// included, into the report on failure. They move to two helpers in fixtures/reset.ts that
// compare a sha256 of the list in order and a boolean, so a failure prints hashes and
// true/false only. Strictness is identical: the table below runs the old shape and the new
// helpers on the same inputs and expects the same pass/fail for every one.
//   expectBootstrapEntriesKept(before, after): the first before.length entries of after
//     equal before, in order.
//   expectSuperOnBootstrap(after, superEmail): superEmail is on after.
type EntriesKept = (before: readonly string[], after: readonly string[]) => void;
type SuperOn = (after: readonly string[], superEmail: string) => void;
const expectBootstrapEntriesKept: EntriesKept = (b, a) =>
  (resetModule as unknown as { expectBootstrapEntriesKept: EntriesKept }).expectBootstrapEntriesKept(b, a);
const expectSuperOnBootstrap: SuperOn = (a, s) =>
  (resetModule as unknown as { expectSuperOnBootstrap: SuperOn }).expectSuperOnBootstrap(a, s);

// The 00a shapes, copied verbatim from fixtures.setup.ts at 7fd07e5 (lines 49 and 52).
const oldEntriesKept: EntriesKept = (before, after) => {
  expect(after.slice(0, before.length), "existing bootstrap_super_admins entries").toEqual(before);
};
const oldSuperOn: SuperOn = (after, superEmail) => {
  expect(after, "the super fixture is on the bootstrap list").toContain(superEmail);
};
// eslint-disable-next-line no-control-regex
const plain = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, "");
const passes = (fn: () => void) => thrownMessage(fn) === "(no error thrown)";

test.describe("bootstrap reset checks print no real address on failure (00b S4a, privacy)", () => {
  const SUPER = fixtureUsers.super.email;
  const OWNERS = [NON_TEST_A, NON_TEST_B];

  test("characterization: the 00a shapes print a non-.test address when they fail", () => {
    const kept = plain(thrownMessage(() => oldEntriesKept(OWNERS, [OWNERS[1], OWNERS[0]])));
    const onList = plain(thrownMessage(() => oldSuperOn(OWNERS, SUPER)));
    expect(kept).not.toBe("(no error thrown)");
    expect(onList).not.toBe("(no error thrown)");
    expect(nonTestAddresses(kept).length).toBeGreaterThan(0);
    expect(nonTestAddresses(onList).length).toBeGreaterThan(0);
  });

  test("the new entries check fails with no non-.test address in its message", () => {
    const message = plain(thrownMessage(() => expectBootstrapEntriesKept(OWNERS, [OWNERS[1], OWNERS[0]])));
    expect(message).not.toBe("(no error thrown)");
    expect(message).toContain("existing bootstrap_super_admins entries");
    expect(nonTestAddresses(message), message).toEqual([]);
    expect(message).not.toContain(NON_TEST_A);
    expect(message).not.toContain(NON_TEST_B);
  });

  test("the new super-fixture check fails with no non-.test address in its message", () => {
    const message = plain(thrownMessage(() => expectSuperOnBootstrap(OWNERS, SUPER)));
    expect(message).not.toBe("(no error thrown)");
    expect(message).toContain("the super fixture is on the bootstrap list");
    expect(nonTestAddresses(message), message).toEqual([]);
  });

  // Same inputs, same verdict: the new checks are exactly as strict as the old ones.
  const pairs: Array<{ name: string; before: string[]; after: string[] }> = [
    { name: "unchanged", before: OWNERS, after: [...OWNERS] },
    { name: "super appended", before: OWNERS, after: [...OWNERS, SUPER] },
    { name: "super already first", before: [SUPER, NON_TEST_A], after: [SUPER, NON_TEST_A] },
    { name: "an entry removed", before: OWNERS, after: [OWNERS[0]] },
    { name: "reordered", before: OWNERS, after: [OWNERS[1], OWNERS[0]] },
    { name: "an entry changed", before: OWNERS, after: [OWNERS[0], "e2e-other@example.com"] },
    { name: "case changed", before: OWNERS, after: [OWNERS[0].toUpperCase(), OWNERS[1]] },
    { name: "trailing space", before: OWNERS, after: [`${OWNERS[0]} `, OWNERS[1]] },
    { name: "emptied", before: OWNERS, after: [] },
    { name: "empty before, super added", before: [], after: [SUPER] },
    { name: "empty before and after", before: [], after: [] },
    { name: "super inserted in front", before: OWNERS, after: [SUPER, ...OWNERS] },
    { name: "super in a different case", before: [], after: [SUPER.toUpperCase()] },
    { name: "a comma inside one entry vs two entries", before: ["a@x.test,b@x.test"], after: ["a@x.test", "b@x.test"] },
  ];
  for (const p of pairs) {
    test(`same verdict as the 00a shapes: ${p.name}`, () => {
      // Both helpers must exist, so a missing one can't pass by "throwing like the old shape".
      const mod = resetModule as unknown as Record<string, unknown>;
      expect(typeof mod.expectBootstrapEntriesKept, "fixtures/reset.ts exports expectBootstrapEntriesKept").toBe("function");
      expect(typeof mod.expectSuperOnBootstrap, "fixtures/reset.ts exports expectSuperOnBootstrap").toBe("function");
      expect(passes(() => expectBootstrapEntriesKept(p.before, p.after)), "entries kept").toBe(passes(() => oldEntriesKept(p.before, p.after)));
      expect(passes(() => expectSuperOnBootstrap(p.after, SUPER)), "super on the list").toBe(passes(() => oldSuperOn(p.after, SUPER)));
    });
  }

  test("fixtures.setup.ts uses the two helpers in place of the 00a shapes, and keeps the appended-entries check", () => {
    const text = readFileSync(path.join(webDir, "e2e", "fixtures.setup.ts"), "utf8");
    expect(text).not.toContain(".toEqual(before.bootstrap)");
    expect(text).not.toContain(".toContain(fixtureUsers.super.email)");
    expect(text).toContain("expectBootstrapEntriesKept(before.bootstrap, after.bootstrap);");
    expect(text).toContain("expectSuperOnBootstrap(after.bootstrap, fixtureUsers.super.email);");
    expect(text).toContain('expect(added.every((e) => e === fixtureUsers.super.email), "only the super fixture may be appended").toBe(true);');
    const order = [
      "expectBootstrapEntriesKept(before.bootstrap, after.bootstrap);",
      "const added = after.bootstrap.slice(before.bootstrap.length);",
      "expectSuperOnBootstrap(after.bootstrap, fixtureUsers.super.email);",
    ].map((s) => text.indexOf(s));
    expect(order, "same order as the 00a checks").toEqual([...order].sort((a, b) => a - b));
  });
});
