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
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { guard } from "./guard";
import { resetFixtures } from "./reset";
import { fixtureUsers } from "./users";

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
