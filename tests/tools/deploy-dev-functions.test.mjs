// 06b FR-5: the manually started, dev-only deploy of the edge functions.
//   scripts/deploy-dev-functions.mjs [--apply]  checks DEV_FUNCTIONS_TOKEN before anything
//   connects, lists dev's functions, and with --apply also deploys every function in
//   supabase/functions and checks that each is active.
//   .github/workflows/deploy-dev-functions.yml  the workflow that runs it.
// A fake `supabase` first on PATH records its arguments, so nothing here touches a network. Like
// the real CLI 3.5.0 outside a coding agent, it answers in JSON only when asked to.
// Tokens are made up; dev's and staging's refs are public constants already in the repo.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(REPO, "scripts", "deploy-dev-functions.mjs");
const WORKFLOW = join(REPO, ".github", "workflows", "deploy-dev-functions.yml");
const DEV = "jaqwsprupfztbsondmpc";
const TOKEN = `sbp_fc${"0a".repeat(19)}`;
const FULL_TOKEN = `sbp_${"1b".repeat(20)}`;
const FUNCTIONS = readdirSync(join(REPO, "supabase", "functions"), { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(REPO, "supabase", "functions", d.name, "index.ts")))
  .map((d) => d.name).sort();
const listed = (names, status = "ACTIVE") => JSON.stringify({ functions: names.map((slug) => ({ slug, status, version: 3 })) });

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

/**
 * Runs the script with a fake CLI. Each logged line is "<token seen by the CLI or ->|<arguments>".
 * `fakes` replaces the shell body for "list" (functions list) or "deploy".
 */
function run({ token = TOKEN, args = [], fakes = {} } = {}) {
  assert.ok(existsSync(SCRIPT), "scripts/deploy-dev-functions.mjs does not exist");
  const dir = mkdtempSync(join(tmpdir(), "deploy-dev-functions-"));
  temps.push(dir);
  const log = join(dir, "calls.log");
  const body = {
    list: `case "$*" in *"--output-format json"*) echo '${listed(FUNCTIONS)}' ;; *) echo "a table" ;; esac`,
    deploy: "echo deployed",
    ...fakes,
  };
  writeFileSync(join(dir, "supabase"), [
    "#!/bin/sh",
    `echo "\${SUPABASE_ACCESS_TOKEN:--}|$@" >> "${log}"`,
    `n=$(wc -l < "${log}")`,
    'if [ -n "$DEV_FUNCTIONS_TOKEN" ]; then exit 8; fi',
    'case "$1 $2" in',
    `"functions list") ${body.list} ;;`,
    `"functions deploy") ${body.deploy} ;;`,
    "*) exit 9 ;;",
    "esac",
    "",
  ].join("\n"));
  chmodSync(join(dir, "supabase"), 0o755);
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}` };
  for (const k of ["DEV_FUNCTIONS_TOKEN", "SUPABASE_ACCESS_TOKEN"]) delete env[k];
  if (token !== null) env.DEV_FUNCTIONS_TOKEN = token;
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: REPO, env, encoding: "utf8", timeout: 20_000 });
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => ({ token: l.slice(0, l.indexOf("|")), args: l.slice(l.indexOf("|") + 1) })) : [];
  return { status: r.status, out: r.stdout + r.stderr, calls };
}
const APPLY = ["--apply"];

describe("deploy-dev-functions: refused before anything connects", () => {
  const refuse = (opts, message) => {
    const r = run({ args: APPLY, ...opts });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, message);
    assert.match(r.out, /Nothing was changed/);
    assert.deepEqual(r.calls, [], "the CLI ran");
    return r;
  };
  for (const [name, token] of [["unset", null], ["empty", ""], ["blank", "  \n"]]) {
    test(`token ${name}: named, with where to add it`, () => {
      refuse({ token }, /::error::.*DEV_FUNCTIONS_TOKEN is not set[\s\S]*Settings → Secrets and variables → Actions/);
    });
  }
  for (const [name, token] of Object.entries({
    "an old token that reaches every project": FULL_TOKEN,
    "a service key": "eyJhbGciOi.made.up",
    "two tokens": `${TOKEN}\n${FULL_TOKEN}`,
    "a token with a space": `${TOKEN} x`,
  })) {
    test(`${name}: refused and not printed`, () => {
      const r = refuse({ token }, /::error::.*DEV_FUNCTIONS_TOKEN is not a token limited to one project/);
      for (const s of [TOKEN, FULL_TOKEN, "made.up"]) assert.ok(!r.out.includes(s), "printed the token");
    });
  }
  test("an unknown argument", () => { refuse({ args: ["--aply"] }, /::error::Unknown argument/); });

  test("dev's ref is the only project in the script", () => {
    assert.ok(existsSync(SCRIPT), "scripts/deploy-dev-functions.mjs does not exist");
    assert.deepEqual([...new Set(readFileSync(SCRIPT, "utf8").match(/\b[a-z]{20}\b/g) ?? [])], [DEV]);
  });
});

describe("deploy-dev-functions: list, apply and check", () => {
  test("without --apply it only lists dev's functions", () => {
    const r = run();
    assert.equal(r.status, 0, r.out);
    assert.equal(r.calls.length, 1);
    assert.match(r.calls[0].args, new RegExp(`^functions list --remote=${DEV}\\b`));
    for (const f of FUNCTIONS) assert.match(r.out, new RegExp(`${f}: on dev \\(version 3\\)`));
    assert.match(r.out, /Preview only/);
  });

  test("a function dev doesn't have yet is named, and so is one only dev has", () => {
    const r = run({ fakes: { list: `echo '${listed(["old-one"])}'` } });
    assert.equal(r.status, 0, r.out);
    for (const f of FUNCTIONS) assert.match(r.out, new RegExp(`${f}: not on dev yet`));
    assert.match(r.out, /old-one: on dev but not in this branch; left alone/);
  });

  test("--apply lists, deploys every function to dev, and lists again; nothing is deleted or loosened", () => {
    const r = run({ args: APPLY });
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(r.calls.map((c) => c.args.split(" ").slice(0, 2).join(" ")), ["functions list", "functions deploy", "functions list"]);
    assert.match(r.calls[1].args, new RegExp(`^functions deploy ${FUNCTIONS.join(" ")} --remote=${DEV} .*--use-api`));
    for (const c of r.calls) {
      assert.equal(c.token, TOKEN);
      assert.ok(!c.args.includes(TOKEN), "the token is in the arguments");
      assert.doesNotMatch(c.args, /--no-verify-jwt|--prune|delete/);
    }
    assert.match(r.out, /Dev has every function in this branch/);
  });

  const failures = {
    "the list fails": [{ list: "exit 1" }, 1, /Nothing was changed/],
    "the list can't be read": [{ list: "echo hello" }, 1, /Nothing was changed/],
    "the deploy fails": [{ deploy: "exit 1" }, 2, /Some functions may have been deployed/],
    "a function is missing after the deploy": [{ list: `if [ "$n" = 1 ]; then echo '${listed(FUNCTIONS)}'; else echo '${listed([])}'; fi` }, 3, /not running on dev/],
    "a function is not active after the deploy": [{ list: `if [ "$n" = 1 ]; then echo '${listed(FUNCTIONS)}'; else echo '${listed(FUNCTIONS, "REMOVED")}'; fi` }, 3, /not running on dev/],
  };
  for (const [name, [fakes, calls, message]] of Object.entries(failures)) {
    test(`${name}: the run fails there and says what was changed`, () => {
      const r = run({ args: APPLY, fakes });
      assert.equal(r.status, 1, r.out);
      assert.equal(r.calls.length, calls);
      assert.match(r.out, /::error::/);
      assert.match(r.out, message);
    });
  }

  test("the CLI's output is masked: no token, host or IP", () => {
    const leak = `echo "kept ${TOKEN} db.${DEV}.supabase.co 192.0.2.7" >&2; exit 1`;
    for (const fakes of [{ list: leak }, { deploy: leak }]) {
      const r = run({ args: APPLY, fakes });
      assert.equal(r.status, 1);
      assert.match(r.out, /kept/);
      for (const s of [TOKEN, "supabase.co", "192.0.2.7"]) assert.ok(!r.out.includes(s), `printed ${s}`);
    }
  });
});

/** Problems with the workflow text; [] when it is as designed. */
function workflowProblems(text) {
  const p = [];
  const code = text.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  const need = (re, what) => { if (!re.test(code)) p.push(`missing: ${what}`); };
  const on = /^on:\n((?:[ ]+.*\n|\n)+)/m.exec(code)?.[1] ?? "";
  if (!/^  workflow_dispatch:/.test(on) || (on.match(/^  \S/gm) ?? []).length !== 1) p.push("trigger is not workflow_dispatch alone");
  const inputs = on.match(/^      \S+:/gm)?.map((s) => s.trim()) ?? [];
  if (inputs.join() !== "apply:") p.push(`inputs are [${inputs}], not apply alone`);
  need(/^ {6}apply:\n(?: {8}.*\n)*? {8}type: boolean\n(?: {8}.*\n)*? {8}default: false$/m, "apply is a boolean, default false");
  need(/^permissions:\n  contents: read$/m, "permissions contents: read");
  if ((code.match(/permissions:/g) ?? []).length !== 1 || /: write/.test(code)) p.push("wider permissions");
  need(/^concurrency:\n  group: regression-dev\n  cancel-in-progress: false$/m, "dev's concurrency lane");
  need(/^run-name: .*inputs\.apply && '[^']+' \|\| '[^']+'/m, "a run name that says whether it applies or only lists");
  need(/persist-credentials: false/, "persist-credentials: false");
  need(/version: 3\.5\.0$/m, "Supabase CLI 3.5.0");
  const secrets = code.match(/secrets\b[^\s}]*/g) ?? [];
  if (secrets.join() !== "secrets.DEV_FUNCTIONS_TOKEN") p.push(`secrets read: ${secrets}`);
  const step = code.split(/^      - /m).find((s) => s.includes("secrets."));
  if (!step || !/^          DEV_FUNCTIONS_TOKEN: \$\{\{ secrets\.DEV_FUNCTIONS_TOKEN \}\}$/m.test(step) || !step.includes("node scripts/deploy-dev-functions.mjs")) p.push("the secret is not in the env of the step that runs the script");
  if (/STAGING|staging|PROD|texcen/.test(code)) p.push("names staging or prod");
  if (/supabase (db|migration|link|config|functions|secrets|projects)|psql/.test(code)) p.push("calls the CLI or psql outside the script");
  if (/continue-on-error|\|\| true/.test(code)) p.push("hides a failure");
  return p;
}

describe("deploy-dev-functions.yml", () => {
  const read = () => {
    assert.ok(existsSync(WORKFLOW), ".github/workflows/deploy-dev-functions.yml does not exist");
    return readFileSync(WORKFLOW, "utf8");
  };

  test("started by hand only, list only by default, one secret in one step, no other environment", () => {
    assert.deepEqual(workflowProblems(read()), []);
  });

  test("negative controls: each planted change is flagged", () => {
    const good = read();
    const plants = {
      "a schedule": [/^on:\n/m, 'on:\n  schedule:\n    - cron: "0 0 * * *"\n'],
      "a push trigger": [/^on:\n/m, "on:\n  push:\n"],
      "a target input": [/^    inputs:\n/m, "    inputs:\n      target:\n        type: string\n"],
      "apply on by default": [/default: false/, "default: true"],
      "staging's token": ["secrets.DEV_FUNCTIONS_TOKEN", "secrets.STAGING_FUNCTIONS_TOKEN"],
      "a second secret": [/$/, "\n    env:\n      A: ${{ secrets.DEV_SUPABASE_URL }}\n"],
      "write permission": ["contents: read", "contents: write"],
      "its own lane": ["group: regression-dev", "group: deploy-dev-functions"],
      "a direct deploy": [/$/, "\n      - run: supabase functions deploy admin\n"],
      "a hidden failure": [/$/, "\n        continue-on-error: true\n"],
    };
    for (const [name, [from, to]] of Object.entries(plants)) {
      const bad = good.replace(from, () => to);
      assert.notEqual(bad, good, `plant "${name}" did not apply`);
      assert.notDeepEqual(workflowProblems(bad), [], `not flagged: ${name}`);
    }
  });
});
