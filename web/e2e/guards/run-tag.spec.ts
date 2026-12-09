// Run tag per attempt: spec 00b FR-3 N2a, Test strategy "AC-2 and N2 in detail". Project
// `guards`: Node only, no browser, no network. Tester-owned.
//
// Interface fixed here for helpers/run-tag.ts (written in S3c):
//   runId(): E2E_RUN_ID if set; else, when GITHUB_RUN_ID is set,
//            `${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT || "1"}`; else `local-<epoch>`.
//            The value is fixed for the process on first use (stored in E2E_RUN_ID).
//   runCompany(), runMobile(), runEmail(): rules unchanged, applied to the new id; the
//            mobile takes the last 8 digits of the id's digits, so attempts differ.
//   isRunTagged (run-scope.teardown.ts): unchanged (characterization).
//
// runId() caches into process.env.E2E_RUN_ID, and the runner sets it for the workers,
// so every case saves the three variables, clears them, and restores them afterwards.
import { expect, test } from "@playwright/test";
import { runCompany, runEmail, runId, runMobile } from "../helpers/run-tag";
import { isRunTagged } from "../fixtures/run-scope.teardown";

const VARS = ["E2E_RUN_ID", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"] as const;
type Vars = Partial<Record<(typeof VARS)[number], string>>;

let saved: Vars = {};

test.beforeEach(() => {
  saved = {};
  for (const v of VARS) {
    if (Object.prototype.hasOwnProperty.call(process.env, v)) saved[v] = process.env[v];
    delete process.env[v];
  }
});

test.afterEach(() => {
  for (const v of VARS) {
    if (v in saved) process.env[v] = saved[v];
    else delete process.env[v];
  }
});

/** Sets the given variables on a clean environment (E2E_RUN_ID cleared unless given). */
function setEnv(vars: Vars): void {
  for (const v of VARS) delete process.env[v];
  for (const [k, val] of Object.entries(vars)) process.env[k] = val;
}

test.describe("runId(): one id per attempt (N2a)", () => {
  test("GITHUB_RUN_ID=123 and GITHUB_RUN_ATTEMPT=2 give 123-2", () => {
    setEnv({ GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "2" });
    expect(runId()).toBe("123-2");
  });

  test("GITHUB_RUN_ID=123 with GITHUB_RUN_ATTEMPT unset gives 123-1", () => {
    setEnv({ GITHUB_RUN_ID: "123" });
    expect(runId()).toBe("123-1");
  });

  test("GITHUB_RUN_ID=123 with GITHUB_RUN_ATTEMPT=1 gives 123-1", () => {
    setEnv({ GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1" });
    expect(runId()).toBe("123-1");
  });

  test("GITHUB_RUN_ID=123 with GITHUB_RUN_ATTEMPT empty gives 123-1", () => {
    setEnv({ GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "" });
    expect(runId()).toBe("123-1");
  });

  test("GITHUB_RUN_ID=47472725995 and GITHUB_RUN_ATTEMPT=2 give 47472725995-2", () => {
    setEnv({ GITHUB_RUN_ID: "47472725995", GITHUB_RUN_ATTEMPT: "2" });
    expect(runId()).toBe("47472725995-2");
  });

  test("E2E_RUN_ID set wins over GITHUB_RUN_ID and GITHUB_RUN_ATTEMPT (characterization)", () => {
    setEnv({ E2E_RUN_ID: "fixed-run", GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "2" });
    expect(runId()).toBe("fixed-run");
  });

  test("neither set gives local-<epoch> (characterization)", () => {
    setEnv({});
    expect(runId()).toMatch(/^local-\d+$/);
  });

  test("the id is fixed for the process on first use (characterization)", () => {
    setEnv({ E2E_RUN_ID: "fixed-run" });
    expect(runId()).toBe("fixed-run");
    process.env.GITHUB_RUN_ID = "999";
    process.env.GITHUB_RUN_ATTEMPT = "3";
    expect(runId()).toBe("fixed-run");
    expect(process.env.E2E_RUN_ID).toBe("fixed-run");
  });
});

test.describe("run tag rules on the per-attempt id (N2a)", () => {
  test("runMobile() differs between attempts 1 and 2 of the same run id", () => {
    setEnv({ GITHUB_RUN_ID: "47472725995", GITHUB_RUN_ATTEMPT: "1" });
    const first = runMobile();
    setEnv({ GITHUB_RUN_ID: "47472725995", GITHUB_RUN_ATTEMPT: "2" });
    const second = runMobile();
    expect(first).toBe("+91 9827259951");
    expect(second).toBe("+91 9827259952");
  });

  test("runCompany() is E2E Test Co 47472725995-2, with an optional suffix", () => {
    setEnv({ GITHUB_RUN_ID: "47472725995", GITHUB_RUN_ATTEMPT: "2" });
    expect(runCompany()).toBe("E2E Test Co 47472725995-2");
    expect(runCompany("landlord")).toBe("E2E Test Co 47472725995-2 landlord");
  });

  test("runEmail() is lead-47472725995-2@example.test", () => {
    setEnv({ GITHUB_RUN_ID: "47472725995", GITHUB_RUN_ATTEMPT: "2" });
    expect(runEmail()).toBe("lead-47472725995-2@example.test");
  });
});

test.describe("isRunTagged is unchanged (characterization)", () => {
  const id = "47472725995-2";
  const cases: Array<{ company: unknown; tagged: boolean }> = [
    { company: "E2E Test Co 47472725995-2", tagged: true },
    { company: "E2E Test Co 47472725995-2 landlord", tagged: true },
    { company: "E2E Test Co 47472725995-20", tagged: false },
    { company: "E2E Test Co 47472725995-1", tagged: false },
    { company: "E2E Test Co 47472725995", tagged: false },
    { company: "Made Up Traders", tagged: false },
    { company: null, tagged: false },
  ];
  for (const c of cases) {
    test(`${JSON.stringify(c.company)} is ${c.tagged ? "" : "not "}tagged for ${id}`, () => {
      expect(isRunTagged(c.company, id)).toBe(c.tagged);
    });
  }
});
