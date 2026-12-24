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
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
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
import * as envModule from "../helpers/env";
import * as hostedChecksModule from "../helpers/hosted-checks";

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

  // 00c FR-10 item 12 (approved 2026-12-21): the skip lines name "local, dev or staging"
  // (FR-3.3); staging itself moved from "skip" to "runs like dev" (00c step 5a cases below).
  const others: Array<{ target: string | undefined; message: string }> = [
    { target: "smoke", message: 'Run scope: skipped (E2E_TARGET is "smoke", not local, dev or staging)' },
    { target: "prod", message: 'Run scope: skipped (E2E_TARGET is "prod", not local, dev or staging)' },
    { target: undefined, message: "Run scope: skipped (E2E_TARGET is unset, not local, dev or staging)" },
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

// ── 00c step 5a (spec 00c FR-3, AC-1, AC-4; Test strategy "FR-3 Harness targets"): targets,
// the staging pairing, guardDeployed, run scope on staging and prod, and the prod child runs.
// Red until the harness commit 5c. As in 00b S3a, every new interface is reached through a
// module namespace with `as unknown as`, so this file still typechecks and loads before 5c and
// each case fails on its own ("guardDeployed is not a function", "isHostedTarget is not a
// function", a missing message, a wrong project list).
//
// Interfaces fixed here for 5c (tester-implemented harness; spec FR-3.1-3.8):
//   helpers/env.ts
//     E2ETarget = "local" | "dev" | "staging"; e2eTarget() returns those three and throws for
//     anything else (prod, smoke, "", unset) with a message containing "local, dev or staging".
//     isHostedTarget(t: string | undefined): boolean, true for "dev" and "staging" only.
//   fixtures/guard.ts
//     guard({ supabaseUrl, emails, ci, target }): `target` is new and optional. Given, it pairs:
//       local ⇔ 127.0.0.1 or localhost (any CI); dev ⇔ exactly https://jaqwsprupfztbsondmpc.supabase.co
//       with ci "true"; staging ⇔ exactly https://texcenwknwziuqgunmzr.supabase.co with ci "true";
//       any other target value (prod, smoke, "") is refused. Omitted, 00a's rule stands
//       unchanged (the cases above this section): the staging host then is refused.
//       Every caller in web/e2e passes `target` (static case below).
//     resetFixtures({ supabaseUrl, serviceRoleKey, ci, users, target }) passes `target` on to guard().
//     isDeployedHostAllowed(baseUrl, target: "staging" | "prod"): boolean, pure: staging needs
//       https:, no user info, no port and a host matching ^[a-z0-9][a-z0-9-]*-pulsebay-ai\.vercel\.app$
//       (Stage 5 N2, 9c-fix); prod needs exactly https://cc.pulsebay.in (no user info, no port).
//     guardDeployed({ baseUrl, supabaseUrl, expectAppEnv, target = "staging", allowHost }):
//       Promise<void>. Checks the host first (allowHost(baseUrl), default
//       isDeployedHostAllowed(baseUrl, target); test-only injection so 127.0.0.1 stands in for a
//       *-pulsebay-ai.vercel.app Preview), then GETs <base>/build-target.json with globalThis.fetch (the only
//       request it makes), and refuses unless the status is 200, the body is JSON, supabaseUrl's
//       origin equals the target's origin and appEnv === expectAppEnv. Every refusal starts
//       exactly "E2E guard refused: the deployed app points at "; the staging host refusal names
//       "an https://*-pulsebay-ai.vercel.app Preview".
//   fixtures.setup.ts: guard() first; then `await guardDeployed(…)` when process.env.E2E_BASE_URL
//     is set, else guardBuild(…); both before recordRunStart(). The hosted-checks sign-in account
//     snapshot check runs when isHostedTarget(target).
//   fixtures/run-scope.teardown.ts: runScopeDecision treats "staging" exactly as "dev" (throws
//     DEV_SKIP_MESSAGE with no matching record; runs with one); other targets get
//     "Run scope: skipped (E2E_TARGET is <t>, not local, dev or staging)".
//   helpers/hosted-checks.ts: assertSmtpTarget(target: string | undefined): void, throws exactly
//     "SMTP check runs only against dev or staging" unless target is dev or staging;
//     hosted/hosted.spec.ts's SMTP row calls assertSmtpTarget(process.env.E2E_TARGET) first.
//   speed/speed-data.setup.ts: FR-10 item 16's exact line.
//   smoke/smoke.spec.ts (stays self-contained):
//     at load, under E2E_TARGET=prod: a non-empty E2E_SERVICE_ROLE_KEY throws exactly
//       "E2E guard refused: E2E_TARGET=prod must not carry a service key"; E2E_BASE_URL must be
//       https: with host exactly cc.pulsebay.in or matching the FR-3.2 Preview rule (*-pulsebay-ai.vercel.app),
//       else a message starting
//       "E2E guard refused: under E2E_TARGET=prod, smoke runs only against https://cc.pulsebay.in or an https://*-pulsebay-ai.vercel.app Preview";
//       E2E_EXPECT_APP_ENV must be production or staging, else a message starting
//       "E2E guard refused: under E2E_TARGET=prod, smoke needs E2E_EXPECT_APP_ENV=production or staging".
//       None of these makes a request, so `--list` under prod touches no network.
//     with E2E_BASE_URL set: the Supabase origin comes from a GET of <base>/build-target.json made
//       once per worker before any page opens (not at load, so `--list` makes no request); an
//       appEnv other than a set E2E_EXPECT_APP_ENV refuses with a message containing
//       "E2E guard refused", the file's appEnv JSON-quoted and "E2E_EXPECT_APP_ENV". The
//       write-listener self-test records the origin it watches as the annotation
//       { type: "supabase-origin", description: <origin> }.

const STAGING_URL = "https://texcenwknwziuqgunmzr.supabase.co";
const DEPLOYED_REFUSED = "E2E guard refused: the deployed app points at ";
const PROD_KEY_REFUSED = "E2E guard refused: E2E_TARGET=prod must not carry a service key";
// 00c 9c-fix-a (spec FR-10 item 18; Stage 5 N2): the team suffix in the refusal and the example.
const PROD_HOST_REFUSED = "E2E guard refused: under E2E_TARGET=prod, smoke runs only against https://cc.pulsebay.in or an https://*-pulsebay-ai.vercel.app Preview";
const STAGING_HOST_REFUSED = "is not an https://*-pulsebay-ai.vercel.app Preview";
const PROD_APP_ENV_REFUSED = "E2E guard refused: under E2E_TARGET=prod, smoke needs E2E_EXPECT_APP_ENV=production or staging";
const PREVIEW_URL_EXAMPLE = "https://pulsebay-abc123def-pulsebay-ai.vercel.app";
const MAIN_ALIAS = "https://pulsebay-cc-git-main-pulsebay-ai.vercel.app";

type GuardWithTarget = (opts: { supabaseUrl: string; emails: string[]; ci?: string; target?: string }) => void;
type ResetWithTarget = (opts: { supabaseUrl: string; serviceRoleKey: string; ci?: string; target?: string }) => Promise<void>;
type IsDeployedHostAllowed = (baseUrl: string, target: "staging" | "prod") => boolean;
type GuardDeployed = (opts: {
  baseUrl: string;
  supabaseUrl: string;
  expectAppEnv: string;
  target?: "staging" | "prod";
  allowHost?: (baseUrl: string) => boolean;
}) => Promise<void>;

const guardT: GuardWithTarget = (opts) => (guardModule as unknown as { guard: GuardWithTarget }).guard(opts);
const resetT: ResetWithTarget = (opts) => (resetModule as unknown as { resetFixtures: ResetWithTarget }).resetFixtures(opts);
const isDeployedHostAllowed: IsDeployedHostAllowed = (b, t) =>
  (guardModule as unknown as { isDeployedHostAllowed: IsDeployedHostAllowed }).isDeployedHostAllowed(b, t);
const guardDeployed: GuardDeployed = (opts) => (guardModule as unknown as { guardDeployed: GuardDeployed }).guardDeployed(opts);
const e2eTarget = () => (envModule as unknown as { e2eTarget: () => string }).e2eTarget();
const isHostedTarget = (t: string | undefined) => (envModule as unknown as { isHostedTarget: (t: string | undefined) => boolean }).isHostedTarget(t);
const assertSmtpTarget = (t: string | undefined) =>
  (hostedChecksModule as unknown as { assertSmtpTarget: (t: string | undefined) => void }).assertSmtpTarget(t);

async function rejectionMessage(p: () => Promise<unknown>): Promise<string> {
  try {
    await p();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  return "(no error thrown)";
}

test.describe("e2eTarget and isHostedTarget (FR-3.1)", () => {
  for (const t of ["local", "dev", "staging"]) {
    test(`${t === "staging" ? "" : "characterization: "}e2eTarget returns ${t}`, async () => {
      expect(await withEnv({ E2E_TARGET: t }, () => e2eTarget())).toBe(t);
    });
  }
  for (const t of ["prod", "smoke", "", undefined]) {
    test(`e2eTarget throws for ${t === undefined ? "unset" : JSON.stringify(t)}, naming "local, dev or staging"`, async () => {
      const message = await withEnv({ E2E_TARGET: t }, () => thrownMessage(() => e2eTarget()));
      expect(message).toContain("local, dev or staging");
    });
  }
  for (const [t, want] of [["dev", true], ["staging", true], ["local", false], ["prod", false], ["smoke", false], ["", false], [undefined, false]] as const) {
    test(`isHostedTarget(${t === undefined ? "undefined" : JSON.stringify(t)}) is ${want}`, () => {
      expect(isHostedTarget(t)).toBe(want);
    });
  }
});

test.describe("guard: the target pairing (FR-3.2; pass-today rows are characterization)", () => {
  const fetches = recordFetchCalls();
  const hosts: Array<{ name: string; url: string; kind: "local" | "dev" | "staging" | "other" }> = [
    { name: "127.0.0.1", url: LOCAL_URL, kind: "local" },
    { name: "localhost", url: "http://localhost:54321", kind: "local" },
    { name: "the dev host", url: DEV_HOST_URL, kind: "dev" },
    { name: "the staging host", url: STAGING_URL, kind: "staging" },
    { name: "another Supabase project", url: "https://abcdefghijklmnopqrst.supabase.co", kind: "other" },
    { name: "the dev host over http:", url: "http://jaqwsprupfztbsondmpc.supabase.co", kind: "other" },
    { name: "the staging host over http:", url: "http://texcenwknwziuqgunmzr.supabase.co", kind: "other" },
    { name: "the staging host as a prefix of another host", url: "https://texcenwknwziuqgunmzr.supabase.co.example.test", kind: "other" },
    { name: "the dev host as a prefix of another host", url: "https://jaqwsprupfztbsondmpc.supabase.co.example.test", kind: "other" },
  ];
  const CIS: Array<string | undefined> = ["true", undefined, "false", "1"];
  for (const target of ["local", "dev", "staging", "prod", "smoke", ""]) {
    for (const h of hosts) {
      test(`target ${JSON.stringify(target)} × ${h.name}: allowed only when paired (CI true, unset, "false", "1"), 0 fetch calls`, async () => {
        for (const ci of CIS) {
          const allowed =
            (target === "local" && h.kind === "local") ||
            (target === "dev" && h.kind === "dev" && ci === "true") ||
            (target === "staging" && h.kind === "staging" && ci === "true");
          const message = await withEnv({ CI: ci }, () => thrownMessage(() => guardT({ supabaseUrl: h.url, emails: FIXTURE_EMAILS, ci, target })));
          const got = message === "(no error thrown)" ? "allowed" : message.includes(GUARD_MESSAGE) ? "refused" : `other error: ${message}`;
          expect.soft(got, `target ${JSON.stringify(target)}, ${h.url}, CI=${ci ?? "unset"}`).toBe(allowed ? "allowed" : "refused");
        }
        expect(fetches.calls).toHaveLength(0);
      });
    }
  }

  test("characterization: with no target, the staging host is refused even with CI=true (00a's rule stands)", () => {
    expect(() => guard({ supabaseUrl: STAGING_URL, emails: FIXTURE_EMAILS, ci: "true" })).toThrow(GUARD_MESSAGE);
  });

  test("a staging target still refuses a non-.test fixture email", () => {
    expect(thrownMessage(() => guardT({ supabaseUrl: STAGING_URL, emails: [...FIXTURE_EMAILS, "e2e-staff@example.com"], ci: "true", target: "staging" }))).toContain(GUARD_MESSAGE);
    expect(thrownMessage(() => guardT({ supabaseUrl: STAGING_URL, emails: FIXTURE_EMAILS, ci: "true", target: "staging" }))).toBe("(no error thrown)");
  });
});

test.describe("reset: the target reaches the guard (FR-3.2)", () => {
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

  test("characterization (passes today; guards 5c): target dev with the staging host is refused with 0 fetch calls", async () => {
    const message = await rejectionMessage(() => resetT({ supabaseUrl: STAGING_URL, serviceRoleKey: "dummy-service-key", ci: "true", target: "dev" }));
    expect(message).toContain(GUARD_MESSAGE);
    expect(calls).toHaveLength(0);
  });

  test("target staging with the staging host: passes the guard, so the first (stubbed) request goes to the staging origin", async () => {
    const message = await rejectionMessage(() => resetT({ supabaseUrl: STAGING_URL, serviceRoleKey: "dummy-service-key", ci: "true", target: "staging" }));
    expect(message, "the reset fails on the stubbed 599, not at the guard").not.toContain(GUARD_MESSAGE);
    expect(calls.length, "requests after the guard").toBeGreaterThan(0);
    expect(calls.every((c) => c.startsWith(`${STAGING_URL}/`)), `every request went to the staging origin: ${calls.join(", ")}`).toBe(true);
  });

  test("every guard({ … }) call in web/e2e (outside guard.ts and this file) passes target", () => {
    const e2eDir = path.join(webDir, "e2e");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, name.name);
        if (name.isDirectory()) { if (name.name !== ".auth") walk(p); }
        else if (name.name.endsWith(".ts") && !["guard.ts", "guard.spec.ts"].includes(name.name)) files.push(p);
      }
    };
    walk(e2eDir);
    const found: string[] = [];
    const missing: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/(?<![\w.])guard\(\{([^}]*)\}\)/g)) {
        const where = `${path.relative(e2eDir, f)}: guard({${m[1]}})`;
        found.push(where);
        if (!/\btarget\b/.test(m[1])) missing.push(where);
      }
    }
    expect(found.length, "guard() callers found (fixtures.setup.ts, helpers/service.ts, run-scope.teardown.ts, reset.ts)").toBeGreaterThanOrEqual(4);
    expect(missing).toEqual([]);
  });
});

test.describe("guardDeployed: the deployed app's build-target.json (FR-3.2, AC-1)", () => {
  // A local static server stands in for the Preview: the test injects allowHost so 127.0.0.1
  // passes the host rule (a separate pure case checks the rule itself). globalThis.fetch is
  // wrapped: calls to the server go through, anything else is recorded and answered 599.
  let server: Server;
  let base = "";
  let hits: string[] = [];
  let calls: string[] = [];
  let files: Record<string, { status: number; body: string }> = {};
  let realFetch: typeof globalThis.fetch;

  test.beforeAll(async () => {
    server = createServer((req, res) => {
      hits.push(`${req.method} ${req.url}`);
      const f = files[req.url ?? ""];
      res.writeHead(f ? f.status : 404, { "content-type": "application/json" });
      res.end(f ? f.body : "not found");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  test.afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  test.beforeEach(() => {
    hits = [];
    calls = [];
    files = {};
    realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url.startsWith(`${base}/`)) return realFetch(input, init);
      return new Response("{}", { status: 599 });
    }) as typeof globalThis.fetch;
  });
  test.afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const localOnly = (b: string) => new URL(b).hostname === "127.0.0.1";
  const serve = (status: number, body: string) => { files["/build-target.json"] = { status, body }; };

  test("a matching file resolves; the only request is GET <base>/build-target.json", async () => {
    serve(200, JSON.stringify({ supabaseUrl: STAGING_URL, appEnv: "staging" }));
    const message = await rejectionMessage(() => guardDeployed({ baseUrl: base, supabaseUrl: STAGING_URL, expectAppEnv: "staging", allowHost: localOnly }));
    expect(message).toBe("(no error thrown)");
    expect(hits).toEqual(["GET /build-target.json"]);
    expect(calls).toEqual([`${base}/build-target.json`]);
  });

  test("a trailing slash on the base and a path on the file's supabaseUrl still match", async () => {
    serve(200, JSON.stringify({ supabaseUrl: `${STAGING_URL}/rest/v1`, appEnv: "staging" }));
    const message = await rejectionMessage(() => guardDeployed({ baseUrl: `${base}/`, supabaseUrl: STAGING_URL, expectAppEnv: "staging", allowHost: localOnly }));
    expect(message).toBe("(no error thrown)");
    expect(hits).toEqual(["GET /build-target.json"]);
  });

  const refused: Array<{ name: string; status: number; body: string; names?: string }> = [
    { name: "the file is missing (404)", status: 404, body: "not found" },
    { name: "the file is not JSON", status: 200, body: "{not json" },
    { name: "supabaseUrl is another origin", status: 200, body: JSON.stringify({ supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co", appEnv: "staging" }), names: "https://abcdefghijklmnopqrst.supabase.co" },
    { name: "supabaseUrl is the dev host", status: 200, body: JSON.stringify({ supabaseUrl: DEV_HOST_URL, appEnv: "staging" }), names: DEV_HOST_URL },
    { name: "supabaseUrl is missing", status: 200, body: JSON.stringify({ appEnv: "staging" }) },
    { name: "appEnv is another value", status: 200, body: JSON.stringify({ supabaseUrl: STAGING_URL, appEnv: "production" }), names: '"production"' },
    { name: "appEnv is missing", status: 200, body: JSON.stringify({ supabaseUrl: STAGING_URL }) },
  ];
  for (const c of refused) {
    test(`refuses when ${c.name}; no request to any Supabase origin`, async () => {
      serve(c.status, c.body);
      const message = await rejectionMessage(() => guardDeployed({ baseUrl: base, supabaseUrl: STAGING_URL, expectAppEnv: "staging", allowHost: localOnly }));
      expect(message.startsWith(DEPLOYED_REFUSED), `message: ${message}`).toBe(true);
      if (c.names) expect(message).toContain(c.names);
      expect(calls).toEqual([`${base}/build-target.json`]);
    });
  }

  const badBases: Array<{ name: string; baseUrl: () => string }> = [
    { name: "an http: base", baseUrl: () => base.replace("127.0.0.1", "pulsebay-cc-abc-team.vercel.app") },
    { name: "host example.test", baseUrl: () => "https://example.test" },
    { name: "host vercel.app.example.test", baseUrl: () => "https://vercel.app.example.test" },
    { name: "host pulsebay-cc-abc-team.vercel.app.example.test", baseUrl: () => "https://pulsebay-cc-abc-team.vercel.app.example.test" },
    { name: "the local server itself without the test's allowHost", baseUrl: () => base },
  ];
  for (const c of badBases) {
    test(`with the real host rule, ${c.name} is refused before any request`, async () => {
      serve(200, JSON.stringify({ supabaseUrl: STAGING_URL, appEnv: "staging" }));
      const message = await rejectionMessage(() => guardDeployed({ baseUrl: c.baseUrl(), supabaseUrl: STAGING_URL, expectAppEnv: "staging" }));
      expect(message.startsWith(DEPLOYED_REFUSED), `message: ${message}`).toBe(true);
      expect(hits, "server hits").toEqual([]);
      expect(calls, "requests of any kind").toEqual([]);
    });
  }

  // 00c 9c-fix-a (Stage 5 N2): another team's Preview is refused, and the refusal names the rule.
  for (const other of ["https://pulsebay-cc-abc-team.vercel.app", "https://pulsebay-cc-git-feat-00c-team.vercel.app"]) {
    test(`with the real host rule, another team's Preview ${other} is refused before any request, naming https://*-pulsebay-ai.vercel.app`, async () => {
      serve(200, JSON.stringify({ supabaseUrl: STAGING_URL, appEnv: "staging" }));
      const message = await rejectionMessage(() => guardDeployed({ baseUrl: other, supabaseUrl: STAGING_URL, expectAppEnv: "staging" }));
      expect(message).toBe(`${DEPLOYED_REFUSED}an unchecked Supabase URL: E2E_BASE_URL ${JSON.stringify(other)} ${STAGING_HOST_REFUSED}`);
      expect(hits, "server hits").toEqual([]);
      expect(calls, "requests of any kind").toEqual([]);
    });
  }
});

test.describe("isDeployedHostAllowed: the host rule (FR-3.2)", () => {
  const cases: Array<[string, "staging" | "prod", boolean]> = [
    [PREVIEW_URL_EXAMPLE, "staging", true],
    [`${PREVIEW_URL_EXAMPLE}/`, "staging", true],
    // 00c 9c-fix-a (Stage 5 N2): only this team's Previews; the main alias is one.
    ["https://pulsebay-cc-git-feat-00c-team.vercel.app", "staging", false],
    ["https://pulsebay-cc-abc-team.vercel.app", "staging", false],
    [MAIN_ALIAS, "staging", true],
    ["https://pulsebay-ai.vercel.app", "staging", false],
    ["https://evil.vercel.app", "staging", false],
    ["https://x-pulsebay-ai.vercel.app.example.test", "staging", false],
    ["http://pulsebay-cc-abc-team.vercel.app", "staging", false],
    ["https://vercel.app", "staging", false],
    ["https://vercel.app.example.test", "staging", false],
    ["https://pulsebay-cc-abc-team.vercel.app.example.test", "staging", false],
    ["https://pulsebay-cc-abc-team.vercel.app:8443", "staging", false],
    [["https://x", "pulsebay-cc-abc-team.vercel.app"].join("@"), "staging", false], // user info
    ["https://cc.pulsebay.in", "staging", false],
    ["https://example.test", "staging", false],
    ["not a url", "staging", false],
    ["https://cc.pulsebay.in", "prod", true],
    ["https://cc.pulsebay.in/", "prod", true],
    ["http://cc.pulsebay.in", "prod", false],
    ["https://cc.pulsebay.in.example.test", "prod", false],
    ["https://onboard.pulsebay.in", "prod", false],
    [PREVIEW_URL_EXAMPLE, "prod", false],
    ["https://cc.pulsebay.in:8443", "prod", false],
  ];
  for (const [url, target, want] of cases) {
    test(`${target}: ${url} → ${want ? "allowed" : "refused"}`, () => {
      expect(isDeployedHostAllowed(url, target)).toBe(want);
    });
  }
});

test.describe("fixtures.setup.ts, hosted.spec.ts and speed-data.setup.ts read the target (FR-3.2, 3.7, 3.8; FR-10 item 16)", () => {
  const read = (rel: string) => readFileSync(path.join(webDir, "e2e", rel), "utf8");

  test("fixtures.setup.ts: guard() with the target, then guardDeployed when E2E_BASE_URL is set and guardBuild otherwise, before recordRunStart", () => {
    const text = read("fixtures.setup.ts");
    expect(text).toContain("process.env.E2E_BASE_URL");
    expect(text).toMatch(/await guardDeployed\(\{/);
    expect(text).toContain("guardBuild({ supabaseUrl: url, distDir: buildDistDir() });");
    const at = (s: string | RegExp) => (typeof s === "string" ? text.indexOf(s) : text.search(s));
    const order = [at(/(?<![\w.])guard\(\{[^}]*\btarget\b[^}]*\}\)/), at(/await guardDeployed\(\{/), at("guardBuild({ supabaseUrl: url, distDir: buildDistDir() });"), at("await recordRunStart(")];
    expect(order.every((i) => i >= 0), `all four calls found: ${order.join(", ")}`).toBe(true);
    expect(order[0] < order[1] && order[0] < order[2] && order[1] < order[3] && order[2] < order[3], `order: ${order.join(", ")}`).toBe(true);
    // The two are alternatives on E2E_BASE_URL: between them sits the else of that if.
    const between = text.slice(Math.min(order[1], order[2]), Math.max(order[1], order[2]));
    expect(between, "guardDeployed and guardBuild are the two branches of one if/else").toMatch(/\belse\b/);
    expect(text.slice(0, Math.min(order[1], order[2]))).toMatch(/if\s*\(\s*!?\s*process\.env\.E2E_BASE_URL\s*\)\s*\{?\s*$/m);
  });

  test("fixtures.setup.ts: the hosted-checks account snapshot check runs on dev and staging (isHostedTarget), not dev only", () => {
    const text = read("fixtures.setup.ts");
    expect(text).toContain("if (isHostedTarget(target)) {");
    expect(text).not.toContain('if (target === "dev") {');
  });

  test("assertSmtpTarget: dev and staging allowed; local, prod, smoke and unset throw exactly", () => {
    for (const t of ["dev", "staging"]) expect(thrownMessage(() => assertSmtpTarget(t)), t).toBe("(no error thrown)");
    for (const t of ["local", "prod", "smoke", "", undefined]) {
      expect(thrownMessage(() => assertSmtpTarget(t)), String(t)).toBe("SMTP check runs only against dev or staging");
    }
  });

  test("hosted.spec.ts: the SMTP row calls assertSmtpTarget(process.env.E2E_TARGET) first; the dev-only line is gone", () => {
    const text = read("hosted/hosted.spec.ts");
    expect(text).not.toContain('throw new Error("SMTP check runs only against dev")');
    const row = text.slice(text.indexOf("test(SMTP_ACCEPTED"));
    expect(row.length, "the SMTP row is found").toBeGreaterThan(0);
    const firstCall = /\{\s*(?:\/\/[^\n]*\n\s*)*([^\n]+)/.exec(row)?.[1]?.trim();
    expect(firstCall).toBe("assertSmtpTarget(process.env.E2E_TARGET);");
  });

  test("speed-data.setup.ts: the speed data is written only on dev or staging (FR-10 item 16, exact line)", () => {
    const text = read("speed/speed-data.setup.ts");
    expect(text).toContain('expect(isHostedTarget(e2eTarget()), "the speed data is written only on dev or staging").toBe(true);');
    expect(text).not.toContain('expect(e2eTarget(), "the speed data is written only on dev").toBe("dev");');
  });
});

test.describe("run scope on staging and prod (FR-3.3, AC-1, AC-4)", () => {
  const fetches = recordFetchCalls();
  const ID = "51100157249-1";
  const start = (runId: string, supabaseUrl: string) => ({
    runId,
    supabaseUrl,
    watermarks: { staff_users: null, staff_invites: null, leads: null, lead_activities: null, tariffs: null },
  });

  test("staging with no run-start record throws exactly, with 0 fetch calls", () => {
    expect(thrownMessage(() => runScopeDecision("staging", null, ID, STAGING_URL))).toBe(DEV_SKIP);
    expect(fetches.calls).toHaveLength(0);
  });

  test("staging with a record for another run id throws exactly, with 0 fetch calls", () => {
    expect(thrownMessage(() => runScopeDecision("staging", start("51100157249-2", STAGING_URL), ID, STAGING_URL))).toBe(DEV_SKIP);
    expect(fetches.calls).toHaveLength(0);
  });

  test("staging with a record for another Supabase URL throws exactly, with 0 fetch calls", () => {
    expect(thrownMessage(() => runScopeDecision("staging", start(ID, DEV_HOST_URL), ID, STAGING_URL))).toBe(DEV_SKIP);
    expect(fetches.calls).toHaveLength(0);
  });

  test("staging with this run's record runs the check", () => {
    expect(runScopeDecision("staging", start(ID, STAGING_URL), ID, STAGING_URL)).toEqual({ run: true });
  });
});

test.describe("run scope teardown on staging and prod, with a record path (FR-3.3, AC-4)", () => {
  const fetches = recordFetchCalls();
  let dir = "";
  let logs: string[] = [];
  let realLog: typeof console.log;
  test.beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "cc-run-scope-5a-"));
    logs = [];
    realLog = console.log;
    console.log = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  });
  test.afterEach(() => {
    console.log = realLog;
    rmSync(dir, { recursive: true, force: true });
  });
  const ENV = { E2E_RUN_ID: `guard-spec-5a-${process.pid}-${Date.now()}`, E2E_SUPABASE_URL: "http://127.0.0.1:9", E2E_SERVICE_ROLE_KEY: "dummy-service-key" };

  test("E2E_TARGET=staging and no record at the path: rejects exactly, with 0 fetch calls", async () => {
    const recordPath = path.join(dir, "missing.json");
    const err = await withEnv({ ...ENV, E2E_TARGET: "staging" }, () => runScopeTeardown({ recordPath }).then(() => null, (e: unknown) => e));
    expect(err instanceof Error ? err.message : String(err)).toBe(DEV_SKIP);
    expect(fetches.calls).toHaveLength(0);
  });

  test("E2E_TARGET=prod: resolves, logs exactly the skip line, makes no network call", async () => {
    const recordPath = path.join(dir, "missing.json");
    await withEnv({ ...ENV, E2E_TARGET: "prod" }, () => runScopeTeardown({ recordPath }));
    expect(logs).toEqual(['Run scope: skipped (E2E_TARGET is "prod", not local, dev or staging)']);
    expect(fetches.calls).toHaveLength(0);
  });
});

// ── Child runs (AC-4, FR-3.4, FR-3.5; Test strategy "Smoke (child runs and pure cases)").
// The prod cases use `playwright test --list`: specs load (so smoke's load-time rules run) but
// no test runs and nothing touches the network, before or after 5c. E2E_*, PLAYWRIGHT_*,
// VITE_*, CI and GITHUB_ACTIONS are removed from the child's environment first.

function childEnv(vars: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) {
    if (k.startsWith("E2E_") || k.startsWith("PLAYWRIGHT_") || k.startsWith("VITE_") || k === "CI" || k === "GITHUB_ACTIONS") delete env[k];
  }
  return { ...env, ...vars };
}

function playwrightChild(args: string[], vars: Record<string, string>) {
  return spawnSync(process.execPath, [path.join(webDir, "node_modules", "@playwright", "test", "cli.js"), "test", "-c", "e2e/playwright.config.ts", ...args], {
    cwd: webDir,
    env: childEnv(vars),
    encoding: "utf8",
    timeout: 110_000,
    maxBuffer: 64 * 1024 * 1024,
  });
}

const PROD_ENV = { E2E_TARGET: "prod", E2E_BASE_URL: "https://cc.pulsebay.in", E2E_EXPECT_APP_ENV: "production" };

test.describe("prod: only smoke, and smoke's load-time rules (AC-4, FR-3.4, FR-3.5)", () => {
  test.describe.configure({ timeout: 120_000 });

  for (const project of ["fixtures", "auth", "e2e", "speed-data", "hosted", "csp"]) {
    test(`child run E2E_TARGET=prod --project=${project} exits non-zero naming the project; smoke is the only project`, () => {
      const child = playwrightChild(["--list", `--project=${project}`], PROD_ENV);
      const output = `${child.stdout}\n${child.stderr}`;
      expect(child.error).toBeUndefined();
      expect(child.status, output.slice(0, 2000)).not.toBe(0);
      expect(output).toContain(`Project(s) "${project}" not found. Available projects: "smoke"`);
    });
  }

  const listOk = (vars: Record<string, string>) => {
    const child = playwrightChild(["--list", "--reporter=json", "--project=smoke"], vars);
    const output = `${child.stdout}\n${child.stderr}`;
    expect(child.error).toBeUndefined();
    expect(child.status, output.slice(0, 2000)).toBe(0);
    const report = JSON.parse(child.stdout) as { errors?: unknown[]; config?: { projects?: Array<{ name: string }> }; suites?: unknown[] };
    expect(report.errors ?? []).toEqual([]);
    expect((report.config?.projects ?? []).map((p) => p.name)).toEqual(["smoke"]);
    expect((report.suites ?? []).length, "smoke's tests are listed").toBeGreaterThan(0);
  };

  test("positive control: https://cc.pulsebay.in with E2E_EXPECT_APP_ENV=production lists smoke, with no request at load", () => {
    listOk(PROD_ENV);
  });

  test("positive control (the rehearsal): a *-pulsebay-ai.vercel.app Preview with E2E_EXPECT_APP_ENV=staging lists smoke", () => {
    listOk({ E2E_TARGET: "prod", E2E_BASE_URL: PREVIEW_URL_EXAMPLE, E2E_EXPECT_APP_ENV: "staging" });
  });

  const refusals: Array<{ name: string; vars: Record<string, string>; message: string }> = [
    { name: "a non-empty E2E_SERVICE_ROLE_KEY", vars: { ...PROD_ENV, E2E_SERVICE_ROLE_KEY: "dummy-service-key" }, message: PROD_KEY_REFUSED },
    { name: "an http: base", vars: { ...PROD_ENV, E2E_BASE_URL: "http://cc.pulsebay.in" }, message: PROD_HOST_REFUSED },
    { name: "host example.test", vars: { ...PROD_ENV, E2E_BASE_URL: "https://example.test" }, message: PROD_HOST_REFUSED },
    { name: "host pulsebay-cc-abc-team.vercel.app.example.test", vars: { ...PROD_ENV, E2E_BASE_URL: "https://pulsebay-cc-abc-team.vercel.app.example.test" }, message: PROD_HOST_REFUSED },
    { name: "host onboard.pulsebay.in", vars: { ...PROD_ENV, E2E_BASE_URL: "https://onboard.pulsebay.in" }, message: PROD_HOST_REFUSED },
    // 00c 9c-fix-a (Stage 5 N2): another team's Preview.
    { name: "another team's Preview pulsebay-cc-abc-team.vercel.app", vars: { ...PROD_ENV, E2E_BASE_URL: "https://pulsebay-cc-abc-team.vercel.app" }, message: PROD_HOST_REFUSED },
    { name: "no E2E_EXPECT_APP_ENV", vars: { E2E_TARGET: "prod", E2E_BASE_URL: "https://cc.pulsebay.in" }, message: PROD_APP_ENV_REFUSED },
    { name: "E2E_EXPECT_APP_ENV=dev", vars: { ...PROD_ENV, E2E_EXPECT_APP_ENV: "dev" }, message: PROD_APP_ENV_REFUSED },
  ];
  for (const c of refusals) {
    test(`smoke under E2E_TARGET=prod with ${c.name}: refused at load, nothing listed`, () => {
      const child = playwrightChild(["--list", "--reporter=json", "--project=smoke"], c.vars);
      const output = `${child.stdout}\n${child.stderr}`;
      expect(child.error).toBeUndefined();
      expect(child.status, output.slice(0, 2000)).not.toBe(0);
      expect(output).toContain(c.message);
      // The service key never appears in the output.
      expect(output).not.toContain("dummy-service-key");
    });
  }
});

test.describe("smoke with E2E_BASE_URL: the origin comes from <base>/build-target.json (FR-3.5)", () => {
  test.describe.configure({ timeout: 120_000 });
  // A static server on 127.0.0.1 serves web/dist (the build CI and the local loop make first)
  // with its own build-target.json. 127.0.0.1 is not a remote app, so E2E_TARGET=local may use
  // it as E2E_BASE_URL (the config's characterization case), and no webServer starts.
  const DIST = path.join(webDir, "dist");
  const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff" };

  async function withDistServer<T>(buildTarget: string, fn: (base: string, hits: string[]) => Promise<T>): Promise<T> {
    const hits: string[] = [];
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      hits.push(`${req.method} ${url.pathname}`);
      if (url.pathname === "/build-target.json") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(buildTarget);
        return;
      }
      let file = path.join(DIST, path.normalize(url.pathname));
      if (!file.startsWith(DIST) || !existsSync(file) || url.pathname === "/") file = path.join(DIST, "index.html");
      try {
        const body = readFileSync(file);
        res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      // spawnSync would block this process's event loop, and with it the server; run async.
      return await fn(base, hits);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  function runChildAsync(args: string[], vars: Record<string, string>): Promise<{ status: number | null; output: string }> {
    return new Promise((resolve) => {
      const child = spawn(process.execPath, [path.join(webDir, "node_modules", "@playwright", "test", "cli.js"), "test", "-c", "e2e/playwright.config.ts", ...args], {
        cwd: webDir,
        env: childEnv(vars),
      });
      let output = "";
      child.stdout.on("data", (d) => { output += String(d); });
      child.stderr.on("data", (d) => { output += String(d); });
      const timer = setTimeout(() => child.kill("SIGKILL"), 110_000);
      child.on("close", (status) => { clearTimeout(timer); resolve({ status, output }); });
    });
  }

  test("E2E_EXPECT_APP_ENV=production against a file saying staging: refused before any page opens, 0 tests passed", async () => {
    const outDir = mkdtempSync(path.join(os.tmpdir(), "cc-smoke-appenv-"));
    try {
      await withDistServer(JSON.stringify({ supabaseUrl: "http://127.0.0.1:9", appEnv: "staging" }), async (base, hits) => {
        const r = await runChildAsync(["--project=smoke", "--reporter=json", `--output=${path.join(outDir, "artifacts")}`], {
          CI: "",
          E2E_TARGET: "local",
          E2E_BASE_URL: base,
          E2E_EXPECT_APP_ENV: "production",
          PLAYWRIGHT_JSON_OUTPUT_NAME: path.join(outDir, "results.json"),
        });
        const report = existsSync(path.join(outDir, "results.json")) ? readFileSync(path.join(outDir, "results.json"), "utf8") : "";
        const output = `${r.output}\n${report}`;
        expect(r.status, output.slice(0, 3000)).not.toBe(0);
        expect(output).toContain("E2E guard refused");
        expect(output).toContain('"staging"');
        expect(output).toContain("E2E_EXPECT_APP_ENV");
        const stats = (JSON.parse(report || "{}") as { stats?: { expected?: number } }).stats;
        expect(stats?.expected ?? 0, "tests that passed in the child run").toBe(0);
        expect(hits.length, "the file was read").toBeGreaterThan(0);
        expect(hits.filter((h) => h !== "GET /build-target.json"), "no page was opened: only build-target.json was requested").toEqual([]);
      });
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  test("the write listener watches the file's origin (not E2E_SUPABASE_URL), read before any page opens", async () => {
    const outDir = mkdtempSync(path.join(os.tmpdir(), "cc-smoke-origin-"));
    const FILE_ORIGIN = "http://127.0.0.1:9";
    try {
      await withDistServer(JSON.stringify({ supabaseUrl: `${FILE_ORIGIN}/`, appEnv: "dev" }), async (base, hits) => {
        const r = await runChildAsync(
          ["--project=smoke", "--reporter=json", "--grep", "self-test: the write listener", `--output=${path.join(outDir, "artifacts")}`],
          {
            CI: "",
            E2E_TARGET: "local",
            E2E_BASE_URL: base,
            // A decoy: the origin must come from the file, never from here.
            E2E_SUPABASE_URL: "http://127.0.0.1:8",
            PLAYWRIGHT_JSON_OUTPUT_NAME: path.join(outDir, "results.json"),
          },
        );
        const report = existsSync(path.join(outDir, "results.json")) ? readFileSync(path.join(outDir, "results.json"), "utf8") : "{}";
        expect(r.status, `${r.output}\n${report}`.slice(0, 3000)).toBe(0);
        const parsed = JSON.parse(report) as { stats?: { expected?: number }; suites?: unknown[] };
        expect(parsed.stats?.expected, "the self-test passed").toBe(1);
        const annotations: Array<{ type: string; description?: string }> = [];
        const walk = (s: { specs?: Array<{ tests?: Array<{ annotations?: Array<{ type: string; description?: string }> }> }>; suites?: unknown[] }) => {
          for (const spec of s.specs ?? []) for (const t of spec.tests ?? []) annotations.push(...(t.annotations ?? []));
          for (const c of (s.suites ?? []) as Array<typeof s>) walk(c);
        };
        for (const s of (parsed.suites ?? []) as Array<Parameters<typeof walk>[0]>) walk(s);
        expect(annotations.filter((a) => a.type === "supabase-origin")).toEqual([{ type: "supabase-origin", description: FILE_ORIGIN }]);
        expect(hits[0], "build-target.json is the first request, before any page").toBe("GET /build-target.json");
      });
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
