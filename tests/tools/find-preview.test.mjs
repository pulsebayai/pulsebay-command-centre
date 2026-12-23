// 00c AC-1 / FR-2: scripts/find-preview.mjs, which finds the Vercel Preview URL for a commit
// from GitHub's deployments API.
//   node scripts/find-preview.mjs --repo <owner/name> --sha <40-hex>
//        [--timeout <s>=900] [--interval <s>=15] [--out <file>]
// It reads GH_TOKEN, and every request goes to https://api.github.com with
// "Authorization: Bearer <token>" and "Accept: application/vnd.github+json".
//
// Test-only interface (tester, step 3b; recorded in the spec's Test strategy, FR-2):
//   export async function run(argv, { env, fetch, sleep, now, stdout, stderr }) → exit code
//   - argv: the arguments after the script name;
//   - env: every environment variable it reads (GH_TOKEN, GITHUB_OUTPUT), never process.env;
//   - fetch: the WHATWG fetch it calls (Response objects back);
//   - sleep(ms): resolves after ms milliseconds; now(): milliseconds, like Date.now();
//   - stdout / stderr: objects with write(string).
//   Importing the module runs nothing; run as a script it calls run() with the real globals and
//   sets the exit code.
// The cases run on a fake clock: sleep() advances now() at once, so the 900 s timeout takes no
// wall time. GitHub bodies come from fixtures/github (the API docs' example shapes, values made
// up). The canary token ghs_canary0000000000 must never be printed or written.
//
// Red before step 3c: scripts/find-preview.mjs does not exist. Each case imports it inside the
// case, so each case is red on its own with ERR_MODULE_NOT_FOUND.
// The "token handling" suite is the separate verifier red check (prod safety, secrets).
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const SCRIPT = join(REPO, "scripts", "find-preview.mjs");
const FX = join(HERE, "fixtures", "github");
const T = { timeout: 10_000 };

const TOKEN = "ghs_canary0000000000";
const OWNER_REPO = "example-owner/example-repo";
const SHA = "abc1234" + "0".repeat(33);
const SHA7 = "abc1234";
const API = "https://api.github.com";
// 00c 9c-fix-a (spec FR-10 item 17): the real per-commit shape, pulsebay-<hash>-pulsebay-ai. The
// old "…-example-team.vercel.app" value is in the Stage 5 refused list below.
const PREVIEW_URL = "https://pulsebay-abc123def-pulsebay-ai.vercel.app";
const FAILED = (state) => `Vercel's Preview build for ${SHA7} failed (state ${state}): see the deployment on Vercel`;
const TIMED_OUT = `No Preview deployment for ${SHA7} after 15 minutes. Is Vercel connected (owner step D)?`;
const START = Date.parse("2026-12-21T10:00:00Z");

const DEPLOYMENT = JSON.parse(readFileSync(join(FX, "deployment.json"), "utf8"));
const STATUS = JSON.parse(readFileSync(join(FX, "deployment-status.json"), "utf8"));
delete DEPLOYMENT._comment;
delete STATUS._comment;

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });
const scratch = () => {
  const d = mkdtempSync(join(tmpdir(), "find-preview-"));
  temps.push(d);
  return d;
};

async function load() {
  const mod = await import(pathToFileURL(SCRIPT).href);
  assert.equal(typeof mod.run, "function", "scripts/find-preview.mjs must export run(argv, deps)");
  return mod;
}

function deployment(id, environment, extra = {}) {
  return {
    ...DEPLOYMENT,
    id,
    environment,
    original_environment: environment,
    url: `${API}/repos/${OWNER_REPO}/deployments/${id}`,
    statuses_url: `${API}/repos/${OWNER_REPO}/deployments/${id}/statuses`,
    production_environment: /^Production\b/.test(environment),
    ...extra,
  };
}
function status(id, state, environmentUrl, createdAt, extra = {}) {
  return {
    ...STATUS,
    id,
    state,
    environment_url: environmentUrl,
    created_at: createdAt,
    updated_at: createdAt,
    ...extra,
  };
}

const json = (body, statusCode = 200) =>
  new Response(JSON.stringify(body), { status: statusCode, headers: { "Content-Type": "application/json; charset=utf-8" } });

// A fake GitHub. `polls` is a list of snapshots { deployments, statuses: { [id]: [...] } }; list
// call n uses snapshot min(n, length) - 1, and status calls use the snapshot of the latest list.
// `first` optionally answers the first request of all (for the 401 case).
function fakeGitHub(polls, { first } = {}) {
  const calls = [];
  let lists = 0;
  const fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
    calls.push({ url, method: init.method ?? "GET", headers });
    if (calls.length > 500) throw new Error("fake GitHub: more than 500 requests (loop?)");
    if (first && calls.length === 1) return first();
    const u = new URL(url);
    if (u.origin !== API) return json({ message: "Not Found (fake: not api.github.com)" }, 404);
    const snap = polls[Math.max(0, Math.min(lists, polls.length) - 1)] ?? { deployments: [], statuses: {} };
    if (u.pathname === `/repos/${OWNER_REPO}/deployments`) {
      lists += 1;
      const now = polls[Math.min(lists, polls.length) - 1];
      if (u.searchParams.get("sha") !== SHA) return json([]);
      return json(now.deployments);
    }
    const m = u.pathname.match(new RegExp(`^/repos/${OWNER_REPO}/deployments/(\\d+)/statuses$`));
    if (m) return json(snap.statuses[m[1]] ?? []);
    return json({ message: "Not Found" }, 404);
  };
  return { fetch, calls, lists: () => lists };
}

function fakeClock() {
  let t = START;
  const sleeps = [];
  return {
    now: () => t,
    sleep: async (ms) => { sleeps.push(ms); t += ms; },
    sleeps,
    elapsed: () => t - START,
  };
}

// Runs the script's run() with a fake GitHub and a fake clock. After every run it checks the
// canary token is in no output and no written file (the FR-2 rule, in every case).
async function findPreview(args, { polls = [{ deployments: [], statuses: {} }], first, env = {}, files = [] } = {}) {
  const { run } = await load();
  const gh = fakeGitHub(polls, { first });
  const clock = fakeClock();
  let out = "";
  let err = "";
  const code = await run(args, {
    env: { GH_TOKEN: TOKEN, ...env },
    fetch: gh.fetch,
    sleep: clock.sleep,
    now: clock.now,
    stdout: { write: (s) => { out += String(s); return true; } },
    stderr: { write: (s) => { err += String(s); return true; } },
  });
  for (const [name, text] of [["stdout", out], ["stderr", err]]) {
    assert.ok(!text.includes(TOKEN), `the token was printed on ${name}:\n${text}`);
  }
  for (const f of files) {
    if (existsSync(f)) assert.ok(!readFileSync(f, "utf8").includes(TOKEN), `the token was written to ${f}`);
  }
  return { code, out, err, all: out + err, calls: gh.calls, lists: gh.lists(), sleeps: clock.sleeps, elapsed: clock.elapsed() };
}

const lines = (text) => text.split(/\r?\n/);
const BASE = ["--repo", OWNER_REPO, "--sha", SHA];
const SUCCESS_NOW = { deployments: [deployment(1001, "Preview")], statuses: { 1001: [status(3001, "success", PREVIEW_URL, "2026-12-21T10:02:00Z")] } };

describe("find-preview: success", () => {
  test("success first time: prints the URL, writes --out and url=<value> to $GITHUB_OUTPUT, exit 0", T, async () => {
    const dir = scratch();
    const outFile = join(dir, "preview-url.txt");
    const ghOut = join(dir, "github-output");
    writeFileSync(ghOut, "earlier=1\n");
    const r = await findPreview([...BASE, "--out", outFile], { polls: [SUCCESS_NOW], env: { GITHUB_OUTPUT: ghOut }, files: [outFile, ghOut] });
    assert.equal(r.code, 0, r.all);
    assert.ok(lines(r.out).includes(PREVIEW_URL), `stdout has no line that is exactly the URL:\n${r.out}`);
    assert.equal(readFileSync(outFile, "utf8").trim(), PREVIEW_URL);
    assert.equal(readFileSync(ghOut, "utf8"), `earlier=1\nurl=${PREVIEW_URL}\n`);
    assert.equal(r.lists, 1);
    assert.deepEqual(r.sleeps, []);
  });

  test("lists the deployments for the SHA with per_page=100", T, async () => {
    const r = await findPreview(BASE, { polls: [SUCCESS_NOW] });
    assert.equal(r.code, 0, r.all);
    const list = r.calls.find((c) => new URL(c.url).pathname === `/repos/${OWNER_REPO}/deployments`);
    assert.ok(list, `no list call:\n${r.calls.map((c) => c.url).join("\n")}`);
    const q = new URL(list.url).searchParams;
    assert.equal(q.get("sha"), SHA);
    assert.equal(q.get("per_page"), "100");
  });

  test("without --out and without $GITHUB_OUTPUT: prints the URL, exit 0", T, async () => {
    const r = await findPreview(BASE, { polls: [SUCCESS_NOW] });
    assert.equal(r.code, 0, r.all);
    assert.ok(lines(r.out).includes(PREVIEW_URL), r.out);
  });

  test("pending, then success on the third poll: exactly 3 list calls and two 15 s sleeps on the fake clock", T, async () => {
    const pending = (n) => ({ deployments: [deployment(1001, "Preview")], statuses: { 1001: [status(3000 + n, "pending", "", `2026-12-21T10:0${n}:00Z`)] } });
    const r = await findPreview(BASE, { polls: [pending(0), pending(1), SUCCESS_NOW] });
    assert.equal(r.code, 0, r.all);
    assert.equal(r.lists, 3);
    assert.deepEqual(r.sleeps, [15_000, 15_000]);
    assert.ok(lines(r.out).includes(PREVIEW_URL), r.out);
  });

  test("no deployment at first, then one: --interval 5 sleeps 5 s", T, async () => {
    const r = await findPreview([...BASE, "--interval", "5"], { polls: [{ deployments: [], statuses: {} }, SUCCESS_NOW] });
    assert.equal(r.code, 0, r.all);
    assert.equal(r.lists, 2);
    assert.deepEqual(r.sleeps, [5_000]);
  });

  test("'Preview – pulsebay-cc' naming is picked", T, async () => {
    const snap = { deployments: [deployment(1002, "Preview – pulsebay-cc")], statuses: { 1002: [status(3002, "success", PREVIEW_URL, "2026-12-21T10:02:00Z")] } };
    const r = await findPreview(BASE, { polls: [snap] });
    assert.equal(r.code, 0, r.all);
    assert.ok(lines(r.out).includes(PREVIEW_URL), r.out);
  });

  test("a Preview next to a Production deployment for the same SHA: the Preview's URL is picked", T, async () => {
    const prodUrl = "https://pulsebay-cc-production-example-team.vercel.app";
    const snap = {
      deployments: [deployment(1003, "Production"), deployment(1001, "Preview")],
      statuses: {
        1003: [status(3003, "success", prodUrl, "2026-12-21T10:03:00Z")],
        1001: [status(3001, "success", PREVIEW_URL, "2026-12-21T10:02:00Z")],
      },
    };
    const r = await findPreview(BASE, { polls: [snap] });
    assert.equal(r.code, 0, r.all);
    assert.ok(lines(r.out).includes(PREVIEW_URL), r.out);
    assert.ok(!r.out.includes(prodUrl), `the Production URL was printed:\n${r.out}`);
  });
});

describe("find-preview: never a Production deployment", () => {
  for (const env of ["Production", "Production – pulsebay-cc"]) {
    test(`only a '${env}' deployment with a success status: never picked; times out (exit 1)`, T, async () => {
      const prodUrl = "https://pulsebay-cc-example-team.vercel.app";
      const snap = { deployments: [deployment(1004, env)], statuses: { 1004: [status(3004, "success", prodUrl, "2026-12-21T10:02:00Z")] } };
      const dir = scratch();
      const ghOut = join(dir, "github-output");
      writeFileSync(ghOut, "");
      const r = await findPreview(BASE, { polls: [snap], env: { GITHUB_OUTPUT: ghOut }, files: [ghOut] });
      assert.equal(r.code, 1, r.all);
      assert.ok(lines(r.all).includes(TIMED_OUT), r.all);
      assert.ok(!r.out.includes(prodUrl), `the Production URL was printed:\n${r.out}`);
      assert.equal(readFileSync(ghOut, "utf8"), "");
    });
  }
});

describe("find-preview: only environments matching /^Preview\\b/", () => {
  for (const env of ["github-pages", "Previews", "staging"]) {
    test(`only a '${env}' deployment with a success status: not picked; times out (exit 1)`, T, async () => {
      const snap = { deployments: [deployment(1005, env)], statuses: { 1005: [status(3012, "success", PREVIEW_URL, "2026-12-21T10:02:00Z")] } };
      const r = await findPreview(BASE, { polls: [snap] });
      assert.equal(r.code, 1, r.all);
      assert.ok(lines(r.all).includes(TIMED_OUT), r.all);
      assert.ok(!lines(r.out).includes(PREVIEW_URL), `a '${env}' deployment's URL was picked:\n${r.out}`);
    });
  }
});

describe("find-preview: build failed", () => {
  for (const state of ["failure", "error"]) {
    test(`a '${state}' status: exit 1 with the exact build-failed message, no URL written`, T, async () => {
      const snap = { deployments: [deployment(1001, "Preview")], statuses: { 1001: [status(3005, state, "", "2026-12-21T10:02:00Z")] } };
      const dir = scratch();
      const outFile = join(dir, "preview-url.txt");
      const ghOut = join(dir, "github-output");
      writeFileSync(ghOut, "");
      const r = await findPreview([...BASE, "--out", outFile], { polls: [snap], env: { GITHUB_OUTPUT: ghOut }, files: [outFile, ghOut] });
      assert.equal(r.code, 1, r.all);
      assert.ok(lines(r.all).includes(FAILED(state)), `expected the line "${FAILED(state)}" in:\n${r.all}`);
      assert.equal(existsSync(outFile), false, "--out was written for a failed build");
      assert.equal(readFileSync(ghOut, "utf8"), "");
    });
  }

  test("newest status wins: [failure (newest), success (older)] → exit 1 with the build-failed message", T, async () => {
    // GitHub lists statuses newest first; created_at agrees with that order.
    const snap = {
      deployments: [deployment(1001, "Preview")],
      statuses: { 1001: [status(3007, "failure", "", "2026-12-21T10:05:00Z"), status(3006, "success", PREVIEW_URL, "2026-12-21T10:02:00Z")] },
    };
    const r = await findPreview(BASE, { polls: [snap] });
    assert.equal(r.code, 1, r.all);
    assert.ok(lines(r.all).includes(FAILED("failure")), r.all);
    assert.ok(!lines(r.out).includes(PREVIEW_URL), `the older success's URL was printed:\n${r.out}`);
  });

  test("newest status wins by created_at, whatever the array order: [success (older), failure (newest)] → exit 1", T, async () => {
    // The Test strategy's literal order: the older success listed first.
    const snap = {
      deployments: [deployment(1001, "Preview")],
      statuses: { 1001: [status(3006, "success", PREVIEW_URL, "2026-12-21T10:02:00Z"), status(3007, "failure", "", "2026-12-21T10:05:00Z")] },
    };
    const r = await findPreview(BASE, { polls: [snap] });
    assert.equal(r.code, 1, r.all);
    assert.ok(lines(r.all).includes(FAILED("failure")), r.all);
    assert.ok(!lines(r.out).includes(PREVIEW_URL), `the older success's URL was printed:\n${r.out}`);
  });
});

describe("find-preview: URL refused", () => {
  for (const bad of [
    "http://pulsebay-cc-git-feat-example-branch-example-team.vercel.app",
    "https://example.test",
    "https://x.vercel.app.example.test",
    "https://examplevercel.app",
  ]) {
    test(`success with environment_url ${bad}: not success; keeps polling, then times out (exit 1)`, T, async () => {
      const snap = { deployments: [deployment(1001, "Preview")], statuses: { 1001: [status(3008, "success", bad, "2026-12-21T10:02:00Z")] } };
      const dir = scratch();
      const outFile = join(dir, "preview-url.txt");
      const ghOut = join(dir, "github-output");
      writeFileSync(ghOut, "");
      const r = await findPreview([...BASE, "--out", outFile], { polls: [snap], env: { GITHUB_OUTPUT: ghOut }, files: [outFile, ghOut] });
      assert.equal(r.code, 1, r.all);
      assert.ok(r.lists > 1, `stopped polling after ${r.lists} list call(s)`);
      assert.ok(lines(r.all).includes(TIMED_OUT), r.all);
      assert.equal(existsSync(outFile), false, "--out was written for a refused URL");
      assert.equal(readFileSync(ghOut, "utf8"), "");
    });
  }
});

// ── 00c step 9c-fix-a (Stage 5 I1 and N2; spec T2 amendment, FR-2) ──
// Only records created by vercel[bot] count, chosen before "newest"; only the raw environment_url
// ^https://[a-z0-9][a-z0-9-]*-pulsebay-ai\.vercel\.app/?$ is a success, and the script emits
// new URL(raw).origin; environments print through JSON.stringify and states only from GitHub's
// list (else "unknown"), so no API value can start a "::" workflow-command line.
// Red before 9c-fix-d: today's script accepts any https *.vercel.app host, trusts every creator,
// emits the raw value and prints environment and state as they come.
const STAGE5_ORIGIN = "https://pulsebay-abc123def-pulsebay-ai.vercel.app";
const MAIN_ALIAS = "https://pulsebay-cc-git-main-pulsebay-ai.vercel.app";
const IGNORED = (id) => `Deployment ${id}: its URL is not an https://*-pulsebay-ai.vercel.app address; ignored.`;
const OCTOCAT = { login: "octocat", id: 583231, type: "User" };
const lastLine = (text) => text.trimEnd().split(/\r?\n/).at(-1);

/** No output line (split on CR or LF, leading spaces ignored) is a workflow command. */
function assertNoWorkflowCommand(r) {
  for (const [name, text] of [["stdout", r.out], ["stderr", r.err]]) {
    const bad = text.split(/[\r\n]/).filter((l) => l.trimStart().startsWith("::"));
    assert.deepEqual(bad, [], `${name} has a line starting with "::":\n${text}`);
  }
}

/** A refused run: never success, keeps polling, times out; --out not written; $GITHUB_OUTPUT unchanged. */
async function assertRefused(snap) {
  const dir = scratch();
  const outFile = join(dir, "preview-url.txt");
  const ghOut = join(dir, "github-output");
  writeFileSync(ghOut, "earlier=1\n");
  const r = await findPreview([...BASE, "--out", outFile], { polls: [snap], env: { GITHUB_OUTPUT: ghOut }, files: [outFile, ghOut] });
  assert.equal(r.code, 1, r.all);
  assert.ok(r.lists > 1, `stopped polling after ${r.lists} list call(s)`);
  assert.ok(lines(r.all).includes(TIMED_OUT), `expected the line "${TIMED_OUT}" in:\n${r.all}`);
  assert.equal(existsSync(outFile), false, "--out was written");
  assert.equal(readFileSync(ghOut, "utf8"), "earlier=1\n", "$GITHUB_OUTPUT changed");
  assertNoWorkflowCommand(r);
  for (const [name, text] of [["stdout", r.out], ["stderr", r.err], ["$GITHUB_OUTPUT", readFileSync(ghOut, "utf8")]]) {
    for (const bad of ["$(", "`", "evil"]) assert.ok(!text.includes(bad), `${name} contains ${JSON.stringify(bad)}:\n${text}`);
  }
  return r;
}

/** An accepted run: exit 0; stdout's last line, --out and $GITHUB_OUTPUT hold exactly `origin`. */
async function assertAccepted(snap, origin) {
  const dir = scratch();
  const outFile = join(dir, "preview-url.txt");
  const ghOut = join(dir, "github-output");
  writeFileSync(ghOut, "earlier=1\n");
  const r = await findPreview([...BASE, "--out", outFile], { polls: [snap], env: { GITHUB_OUTPUT: ghOut }, files: [outFile, ghOut] });
  assert.equal(r.code, 0, r.all);
  assert.equal(lastLine(r.out), origin, `stdout's last line:\n${r.out}`);
  assert.equal(readFileSync(outFile, "utf8"), `${origin}\n`, "--out");
  assert.equal(readFileSync(ghOut, "utf8"), `earlier=1\nurl=${origin}\n`, "$GITHUB_OUTPUT");
  assertNoWorkflowCommand(r);
  return r;
}

const oneSuccess = (environmentUrl, statusExtra = {}, deploymentExtra = {}) => ({
  deployments: [deployment(1001, "Preview", deploymentExtra)],
  statuses: { 1001: [status(3020, "success", environmentUrl, "2026-12-21T10:02:00Z", statusExtra)] },
});

describe("find-preview: Stage 5 URL shape, creator and output", () => {
  const refusedUrls = [
    `${STAGE5_ORIGIN}/"$(id)"`,
    `${STAGE5_ORIGIN}/$(id)`,
    `${STAGE5_ORIGIN}/` + "`id`",
    `${STAGE5_ORIGIN}/\nurl=https://evil.example.test`,
    `${STAGE5_ORIGIN}\n`,
    `${STAGE5_ORIGIN}/path`,
    `${STAGE5_ORIGIN}/?x=1`,
    `${STAGE5_ORIGIN}/#x`,
    "https://PULSEBAY-ABC123DEF-PULSEBAY-AI.vercel.app",
    "https://pulsebay-cc-git-feat-example-branch-example-team.vercel.app",
    "https://pulsebay-ai.vercel.app",
    "https://-pulsebay-ai.vercel.app",
    `${STAGE5_ORIGIN}.example.test`,
  ];
  for (const bad of refusedUrls) {
    test(`refused: a vercel[bot] success with environment_url ${JSON.stringify(bad)}: the "ignored" line, keeps polling, times out; nothing written; no "::" line`, T, async () => {
      const r = await assertRefused(oneSuccess(bad));
      assert.ok(lines(r.out).includes(IGNORED(1001)), `expected the line "${IGNORED(1001)}" in:\n${r.out}`);
    });
  }

  test(`accepted: ${STAGE5_ORIGIN}/ → exactly the origin without the slash on stdout's last line, in --out and as url= in $GITHUB_OUTPUT`, T, async () => {
    await assertAccepted(oneSuccess(`${STAGE5_ORIGIN}/`), STAGE5_ORIGIN);
  });

  test(`accepted: the main alias ${MAIN_ALIAS} as is`, T, async () => {
    await assertAccepted(oneSuccess(MAIN_ALIAS), MAIN_ALIAS);
  });

  test("creator: a newer success by octocat (User) with https://evil-pulsebay-ai.vercel.app over an older vercel[bot] success → the older URL is written", T, async () => {
    const snap = {
      deployments: [deployment(1001, "Preview")],
      statuses: {
        1001: [
          status(3021, "success", "https://evil-pulsebay-ai.vercel.app", "2026-12-21T10:05:00Z", { creator: OCTOCAT }),
          status(3020, "success", STAGE5_ORIGIN, "2026-12-21T10:02:00Z"),
        ],
      },
    };
    const r = await assertAccepted(snap, STAGE5_ORIGIN);
    assert.ok(!r.all.includes("evil"), `the forged URL was printed:\n${r.all}`);
  });

  test("creator: only a success by github-actions[bot] → never picked; times out", T, async () => {
    await assertRefused(oneSuccess(STAGE5_ORIGIN, { creator: { login: "github-actions[bot]", id: 41898282, type: "Bot" } }));
  });

  for (const login of ["Vercel[bot]", "vercel", "vercel[bot]-example"]) {
    test(`creator: only a success by ${JSON.stringify(login)} (not exactly vercel[bot]) → never picked; times out`, T, async () => {
      await assertRefused(oneSuccess(STAGE5_ORIGIN, { creator: { login, id: 1, type: "Bot" } }));
    });
  }

  test("creator: a newer failure by octocat over an older vercel[bot] success → exit 0 with the success", T, async () => {
    const snap = {
      deployments: [deployment(1001, "Preview")],
      statuses: {
        1001: [
          status(3022, "failure", "", "2026-12-21T10:05:00Z", { creator: OCTOCAT }),
          status(3020, "success", STAGE5_ORIGIN, "2026-12-21T10:02:00Z"),
        ],
      },
    };
    const r = await assertAccepted(snap, STAGE5_ORIGIN);
    assert.ok(!lines(r.all).includes(FAILED("failure")), `the forged failure was reported:\n${r.all}`);
  });

  test("creator: a status with no creator → ignored; times out", T, async () => {
    const snap = oneSuccess(STAGE5_ORIGIN);
    delete snap.statuses[1001][0].creator;
    assert.equal("creator" in snap.statuses[1001][0], false);
    await assertRefused(snap);
  });

  test("creator: a Preview deployment created by octocat with a vercel[bot] success → not picked; times out", T, async () => {
    await assertRefused(oneSuccess(STAGE5_ORIGIN, {}, { creator: OCTOCAT }));
  });

  test('printing: environment "Preview\\n::error::forged" (pending, then nothing) → printed JSON-quoted; no "::" line', T, async () => {
    const env = "Preview\n::error::forged";
    const pending = { deployments: [deployment(1001, env)], statuses: { 1001: [status(3023, "pending", "", "2026-12-21T10:01:00Z")] } };
    const r = await findPreview(BASE, { polls: [pending, { deployments: [], statuses: {} }] });
    assert.equal(r.code, 1, r.all);
    assert.ok(lines(r.all).includes(TIMED_OUT), r.all);
    assertNoWorkflowCommand(r);
    const want = `Deployment 1001 (${JSON.stringify(env)}): pending`;
    assert.ok(lines(r.out).includes(want), `expected the line ${JSON.stringify(want)} in:\n${r.out}`);
  });

  test('printing: state "pending\\n::warning::forged" → printed as unknown; no "::" line', T, async () => {
    const snap = { deployments: [deployment(1001, "Preview")], statuses: { 1001: [status(3024, "pending\n::warning::forged", "", "2026-12-21T10:01:00Z")] } };
    const r = await findPreview(BASE, { polls: [snap] });
    assert.equal(r.code, 1, r.all);
    assert.ok(lines(r.all).includes(TIMED_OUT), r.all);
    assertNoWorkflowCommand(r);
    assert.ok(!r.all.includes("forged"), `the forged state was printed:\n${r.all}`);
    const want = 'Deployment 1001 ("Preview"): unknown';
    assert.ok(lines(r.out).includes(want), `expected the line ${JSON.stringify(want)} in:\n${r.out}`);
  });
});

describe("find-preview: timeout and GitHub errors", () => {
  test("no deployments for 900 s on the fake clock: exit 1 with the exact timeout message", T, async () => {
    const r = await findPreview(BASE);
    assert.equal(r.code, 1, r.all);
    assert.ok(lines(r.all).includes(TIMED_OUT), `expected the line "${TIMED_OUT}" in:\n${r.all}`);
    assert.ok(r.elapsed >= 900_000 && r.elapsed <= 915_000, `fake clock advanced ${r.elapsed} ms`);
    assert.ok(r.sleeps.every((ms) => ms > 0 && ms <= 15_000), `sleeps: ${r.sleeps.join(", ")}`);
    assert.ok(r.lists >= 60 && r.lists <= 62, `list calls: ${r.lists}`);
  });

  test("a 401 on the first call: exit 1 at once, 1 call only, no sleep", T, async () => {
    const r = await findPreview(BASE, {
      polls: [SUCCESS_NOW],
      first: () => json({ message: "Bad credentials", documentation_url: "https://docs.github.com/rest" }, 401),
    });
    assert.equal(r.code, 1, r.all);
    assert.equal(r.calls.length, 1);
    assert.deepEqual(r.sleeps, []);
    assert.match(r.all, /401/);
  });
});

describe("find-preview: arguments are checked before any call", () => {
  const cases = [
    ["a SHA that is 7 hex", ["--repo", OWNER_REPO, "--sha", SHA7], {}],
    ["a SHA of 40 characters with a non-hex one", ["--repo", OWNER_REPO, "--sha", "g" + SHA.slice(1)], {}],
    ["a SHA of 41 hex", ["--repo", OWNER_REPO, "--sha", SHA + "0"], {}],
    ["no --sha", ["--repo", OWNER_REPO], {}],
    ["no --repo", ["--sha", SHA], {}],
    ["no GH_TOKEN", BASE, { GH_TOKEN: "" }],
  ];
  for (const [name, args, env] of cases) {
    test(`${name}: exit 1 with 0 requests`, T, async () => {
      const r = await findPreview(args, { polls: [SUCCESS_NOW], env });
      assert.equal(r.code, 1, r.all);
      assert.equal(r.calls.length, 0, `requests made: ${r.calls.map((c) => c.url).join(", ")}`);
      assert.ok(r.err.length > 0, "no message on stderr");
    });
  }
});

describe("find-preview: token handling (separate red check)", () => {
  const scenarios = {
    success: { polls: [SUCCESS_NOW] },
    pending: { polls: [{ deployments: [deployment(1001, "Preview")], statuses: { 1001: [status(3009, "pending", "", "2026-12-21T10:01:00Z")] } }, SUCCESS_NOW] },
    failure: { polls: [{ deployments: [deployment(1001, "Preview")], statuses: { 1001: [status(3010, "failure", "", "2026-12-21T10:02:00Z")] } }] },
    timeout: { polls: [{ deployments: [], statuses: {} }] },
    unauthorized: { polls: [SUCCESS_NOW], first: () => json({ message: "Bad credentials" }, 401) },
  };
  for (const [name, sc] of Object.entries(scenarios)) {
    test(`${name}: every request carries Bearer <token> and the GitHub Accept header, goes only to https://api.github.com, and the token is in no output or file`, T, async () => {
      const dir = scratch();
      const outFile = join(dir, "preview-url.txt");
      const ghOut = join(dir, "github-output");
      writeFileSync(ghOut, "");
      const r = await findPreview([...BASE, "--out", outFile], { ...sc, env: { GITHUB_OUTPUT: ghOut }, files: [outFile, ghOut] });
      assert.ok(r.calls.length > 0, "no request made");
      for (const c of r.calls) {
        assert.equal(new URL(c.url).origin, API, `request to ${c.url}`);
        assert.ok(c.url.startsWith(`${API}/`), `request to ${c.url}`);
        assert.equal(c.headers.get("authorization"), `Bearer ${TOKEN}`, `Authorization on ${c.url}`);
        assert.equal(c.headers.get("accept"), "application/vnd.github+json", `Accept on ${c.url}`);
      }
      for (const text of [r.out, r.err, existsSync(outFile) ? readFileSync(outFile, "utf8") : "", readFileSync(ghOut, "utf8")]) {
        assert.ok(!text.includes(TOKEN), "the token was printed or written");
        assert.ok(!text.includes("canary0000000000"), "part of the token was printed or written");
      }
    });
  }

  test("a deployment whose statuses_url points off api.github.com: that host is never called", T, async () => {
    const off = "https://statuses.example.test/repos/example-owner/example-repo/deployments/1001/statuses";
    const snap = {
      deployments: [deployment(1001, "Preview", { statuses_url: off, url: "https://deployments.example.test/1001" })],
      statuses: { 1001: [status(3011, "success", PREVIEW_URL, "2026-12-21T10:02:00Z")] },
    };
    const r = await findPreview(BASE, { polls: [snap] });
    for (const c of r.calls) assert.equal(new URL(c.url).origin, API, `request to ${c.url}`);
  });

  test("the 401 message from GitHub is reported without the token", T, async () => {
    const r = await findPreview(BASE, { first: () => json({ message: `Bad credentials for ${TOKEN}` }, 401) });
    assert.equal(r.code, 1, r.all);
    assert.ok(!r.all.includes(TOKEN), r.all);
  });
});

describe("find-preview: as a script", () => {
  const requireScript = () => {
    if (!existsSync(SCRIPT)) {
      const e = new Error(`Cannot find module '${SCRIPT}' (scripts/find-preview.mjs does not exist)`);
      e.code = "ERR_MODULE_NOT_FOUND";
      throw e;
    }
  };

  test("importing the module runs nothing and exports run()", T, () => {
    requireScript();
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", `const m = await import(${JSON.stringify(pathToFileURL(SCRIPT).href)}); console.log(typeof m.run);`], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, GH_TOKEN: TOKEN },
      timeout: 8_000,
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "function\n");
    assert.equal(r.stderr, "");
  });

  test("run with a bad SHA from the command line: exit 1, its own message, no stack trace, no token", T, () => {
    requireScript();
    const r = spawnSync(process.execPath, [SCRIPT, "--repo", OWNER_REPO, "--sha", "not-a-sha"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, GH_TOKEN: TOKEN },
      timeout: 8_000,
    });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok(r.stderr.length > 0);
    assert.ok(!/Cannot find module|\n\s+at /.test(r.stderr), r.stderr);
    assert.ok(!(r.stdout + r.stderr).includes(TOKEN));
  });
});
