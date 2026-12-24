// The manually started, staging-only update: migrations and edge functions.
//   scripts/update-staging.mjs [--apply]  checks the branch and both secrets before anything
//   connects, lists what staging is missing, and with --apply also runs the migrations, deploys
//   every function in supabase/functions and checks the result.
//   .github/workflows/update-staging.yml  the workflow that runs it.
// A fake `supabase` first on PATH records its arguments, so nothing here touches a network. Like
// the real CLI 3.5.0 outside a coding agent, it answers in JSON only when asked to.
// Passwords, tokens and the "other" project ref are made up; dev's and staging's refs are public
// constants already in the repo.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(REPO, "scripts", "update-staging.mjs");
const WORKFLOW = join(REPO, ".github", "workflows", "update-staging.yml");
const DEV = "jaqwsprupfztbsondmpc";
const STAGING = "texcenwknwziuqgunmzr";
const OTHER = "abcdefghijklmnopqrst";
const PW = "made-up-Pass%21word";
const HOST = "aws-1-ap-south-1.pooler.supabase.com";
const TOKEN = `sbp_fc${"0a".repeat(19)}`;
const FULL_TOKEN = `sbp_${"1b".repeat(20)}`;
const url = ({ user = `postgres.${STAGING}`, pw = PW, host = HOST, port = ":5432", rest = "/postgres" } = {}) =>
  `postgresql://${user}:${pw}@${host}${port}${rest}`;
const FUNCTIONS = readdirSync(join(REPO, "supabase", "functions"), { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(REPO, "supabase", "functions", d.name, "index.ts")))
  .map((d) => d.name).sort();
const JSON_ASKED = 'case "$*" in *"--output-format json"*) ;; *) echo "Remote database is up to date."; exit 0 ;; esac';
const WAITING = JSON.stringify({ upToDate: false, migrations: ["20261224000011_action_list.sql"] });
const listed = (names, status = "ACTIVE") => JSON.stringify({ functions: names.map((slug) => ({ slug, status, version: 3, updated_at: 1766000000000 })) });

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

/**
 * Runs the script with a fake CLI. Each logged line is "<token seen by the CLI or ->|<arguments>".
 * `fakes` replaces the shell body for "push" (db push), "list" (functions list) or "deploy".
 */
function run({ db = url(), token = TOKEN, ref = "refs/heads/main", args = [], fakes = {} } = {}) {
  assert.ok(existsSync(SCRIPT), "scripts/update-staging.mjs does not exist");
  const dir = mkdtempSync(join(tmpdir(), "update-staging-"));
  temps.push(dir);
  const log = join(dir, "calls.log");
  const page = join(dir, "summary.md");
  const body = {
    push: `${JSON_ASKED}; echo '{"upToDate":true,"migrations":[]}'`,
    list: `echo 'Target: project ${STAGING}' >&2; echo '${listed(FUNCTIONS)}'`,
    deploy: "echo deployed",
    ...fakes,
  };
  writeFileSync(join(dir, "supabase"), [
    "#!/bin/sh",
    `echo "\${SUPABASE_ACCESS_TOKEN:--}|$@" >> "${log}"`,
    `n=$(wc -l < "${log}")`,
    'case "$1 $2" in',
    `"db push") ${body.push} ;;`,
    `"functions list") ${body.list} ;;`,
    `"functions deploy") ${body.deploy} ;;`,
    "*) exit 9 ;;",
    "esac",
    "",
  ].join("\n"));
  chmodSync(join(dir, "supabase"), 0o755);
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_STEP_SUMMARY: page };
  for (const k of ["STAGING_MIGRATIONS_DB_URL", "STAGING_FUNCTIONS_TOKEN", "SUPABASE_ACCESS_TOKEN", "GITHUB_REF"]) delete env[k];
  if (db !== null) env.STAGING_MIGRATIONS_DB_URL = db;
  if (token !== null) env.STAGING_FUNCTIONS_TOKEN = token;
  if (ref !== null) env.GITHUB_REF = ref;
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: REPO, env, encoding: "utf8", timeout: 20_000 });
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => ({ token: l.slice(0, l.indexOf("|")), args: l.slice(l.indexOf("|") + 1) })) : [];
  return { status: r.status, out: r.stdout + r.stderr, calls, page: existsSync(page) ? readFileSync(page, "utf8") : "" };
}
const APPLY = ["--apply"];

function expectRefused(opts, message) {
  const r = run({ args: APPLY, ...opts });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, message);
  assert.deepEqual(r.calls, [], "the CLI ran");
  assert.match(r.page, /Nothing was changed/);
  return r;
}

describe("update-staging: refused before anything connects", () => {
  for (const [name, ref] of [["a feature branch", "refs/heads/feat/x"], ["a tag called main", "refs/tags/main"], ["vercel-production", "refs/heads/vercel-production"], ["no ref", null]]) {
    test(`${name}: staging gets only main`, () => { expectRefused({ ref }, /::error::.*only from main/); });
  }
  for (const [name, v] of [["unset", null], ["empty", ""], ["blank", "  \n"]]) {
    test(`migrations address ${name}: named, with where to add it`, () => {
      expectRefused({ db: v }, /::error::.*STAGING_MIGRATIONS_DB_URL is not set[\s\S]*Settings → Secrets and variables → Actions/);
    });
    test(`functions token ${name}: named, and the migrations don't run either`, () => {
      expectRefused({ token: v }, /::error::.*STAGING_FUNCTIONS_TOKEN is not set[\s\S]*Settings → Secrets and variables → Actions/);
    });
  }
  const badUrls = {
    "dev's ref": url({ user: `postgres.${DEV}` }),
    "any other project, production included": url({ user: `postgres.${OTHER}` }),
    "staging's ref as a prefix": url({ user: `postgres.${STAGING}x` }),
    "no ref in the user": url({ user: "postgres" }),
    "the read-only parity user": url({ user: `parity_reader.${STAGING}` }),
    "staging's ref only in the password": url({ user: `postgres.${OTHER}`, pw: STAGING }),
    "a second @ that moves the host": url({ pw: `x@${HOST}:5432/postgres?` }),
    "a look-alike host": url({ host: `${HOST}.example.test` }),
    "a direct host": url({ host: `db.${OTHER}.supabase.co` }),
    "two hosts": url({ host: `${HOST}:5432,db.example.test` }),
    "the transaction pooler port": url({ port: ":6543" }),
    "another database": url({ rest: "/other" }),
    "a host parameter": url({ rest: "/postgres?host=db.example.test" }),
    "a user parameter after sslmode": url({ rest: `/postgres?sslmode=require&user=postgres.${OTHER}` }),
    "sslmode=disable": url({ rest: "/postgres?sslmode=disable" }),
    "the dashboard's password placeholder": url({ pw: "[YOUR-PASSWORD]" }),
    "a second line": `${url()}\n${url({ user: `postgres.${OTHER}` })}`,
  };
  for (const [name, db] of Object.entries(badUrls)) {
    test(`address with ${name}: nothing of it is printed`, () => {
      const r = expectRefused({ db }, /::error::.*STAGING_MIGRATIONS_DB_URL is not staging's Session pooler address/);
      for (const s of [PW, "YOUR-PASSWORD", DEV, OTHER, "example.test", "pooler.supabase.com"]) assert.ok(!r.out.includes(s), `printed ${s}`);
    });
  }
  for (const [name, token] of Object.entries({
    "an old token that reaches every project": FULL_TOKEN,
    "a service key": "eyJhbGciOi.made.up",
    "two tokens": `${TOKEN}\n${FULL_TOKEN}`,
    "a token with a space": `${TOKEN} x`,
  })) {
    test(`${name} as the functions token: refused and not printed`, () => {
      const r = expectRefused({ token }, /::error::.*STAGING_FUNCTIONS_TOKEN is not a token limited to one project/);
      for (const s of [TOKEN, FULL_TOKEN, "made.up"]) assert.ok(!r.out.includes(s), "printed the token");
    });
  }
  test("an unknown argument", () => { expectRefused({ args: ["--aply"] }, /::error::Unknown argument/); });

  test("staging's ref is the only project in the script, and is not on the production gate's allowed list", () => {
    assert.ok(existsSync(SCRIPT), "scripts/update-staging.mjs does not exist");
    assert.deepEqual([...new Set(readFileSync(SCRIPT, "utf8").match(/\b[a-z]{20}\b/g) ?? [])], [STAGING]);
    assert.doesNotMatch(readFileSync(join(REPO, ".claude", "hooks", "allowed-supabase-refs"), "utf8"), new RegExp(STAGING));
  });
});

describe("update-staging: list, apply and check", () => {
  test("without --apply it only lists: a dry run and a functions list, both on staging", () => {
    const r = run();
    assert.equal(r.status, 0, r.out);
    assert.equal(r.calls.length, 2);
    assert.match(r.calls[0].args, new RegExp(`^db push --remote=postgresql://postgres\\.${STAGING}:\\S+@\\S+:5432/postgres\\?sslmode=require .*--dry-run`));
    assert.doesNotMatch(r.calls[0].args, /--yes/);
    assert.match(r.calls[1].args, new RegExp(`^functions list --remote=${STAGING}\\b`));
    for (const f of FUNCTIONS) assert.ok(r.out.includes(f), `does not list ${f}`);
    assert.match(r.out, /Preview only/);
  });

  test("a function that staging doesn't have yet is named", () => {
    const r = run({ fakes: { list: `echo '${listed([])}'` } });
    assert.equal(r.status, 0, r.out);
    for (const f of FUNCTIONS) assert.match(r.out, new RegExp(`${f}: not on staging yet`));
  });

  test("a function only staging has is named, and is never deleted", () => {
    const r = run({ args: APPLY, fakes: { list: `echo '${listed([...FUNCTIONS, "old-one"])}'` } });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /old-one: on staging but not in this commit/);
    assert.ok(r.calls.every((c) => !/delete|--prune/.test(c.args)));
  });

  test("--apply lists both, then migrates, checks, deploys every function, and lists again", () => {
    const r = run({ args: APPLY });
    assert.equal(r.status, 0, r.out);
    const kinds = r.calls.map((c) => (/^db push/.test(c.args) ? (/--dry-run/.test(c.args) ? "dry-run" : "push") : c.args.split(" ").slice(0, 2).join(" ")));
    assert.deepEqual(kinds, ["dry-run", "functions list", "push", "dry-run", "functions deploy", "functions list"]);
    assert.match(r.calls[2].args, /--yes/);
    assert.match(r.calls[4].args, new RegExp(`^functions deploy ${FUNCTIONS.join(" ")} --remote=${STAGING} `));
    assert.match(r.calls[4].args, /--use-api/);
    for (const c of r.calls) assert.doesNotMatch(c.args, /--include-|--no-verify-jwt|--prune/);
  });

  test("each command gets only its own secret: the database push never sees the token, nor the functions the address", () => {
    const r = run({ args: APPLY, fakes: { deploy: 'if [ -n "$STAGING_MIGRATIONS_DB_URL" ]; then exit 7; fi', push: 'if [ -n "$STAGING_FUNCTIONS_TOKEN" ]; then exit 7; fi; echo \'{"upToDate":true}\'' } });
    assert.equal(r.status, 0, r.out);
    for (const c of r.calls) {
      if (/^db /.test(c.args)) assert.equal(c.token, "-");
      else { assert.equal(c.token, TOKEN); assert.ok(!c.args.includes("postgresql://") && !c.args.includes(TOKEN)); }
    }
  });

  const failures = {
    "the migration list fails": [{ push: "exit 1" }, 1, /Nothing was changed/],
    "the functions list fails": [{ list: "exit 1" }, 2, /Nothing was changed/],
    "the functions list can't be read": [{ list: "echo hello" }, 2, /Nothing was changed/],
    "a migration fails": [{ push: 'if [ "$n" = 3 ]; then exit 3; fi; echo \'{"upToDate":true}\'' }, 3, /No function was deployed/],
    "migrations are still waiting": [{ push: 'echo \'{"upToDate":false}\'' }, 4, /still waiting[\s\S]*No function was deployed/],
    "the deploy fails": [{ deploy: "exit 1" }, 5, /migrations were applied/],
    "a function is missing after the deploy": [{ list: `if [ "$n" = 2 ]; then echo '${listed(FUNCTIONS)}'; else echo '${listed([])}'; fi` }, 6, /not running on staging/],
    "a function is not active after the deploy": [{ list: `if [ "$n" = 2 ]; then echo '${listed(FUNCTIONS)}'; else echo '${listed(FUNCTIONS, "REMOVED")}'; fi` }, 6, /not running on staging/],
  };
  for (const [name, [fakes, calls, message]] of Object.entries(failures)) {
    test(`${name}: the run fails there, runs nothing more, and says what was changed`, () => {
      const r = run({ args: APPLY, fakes });
      assert.equal(r.status, 1, r.out);
      assert.equal(r.calls.length, calls);
      assert.match(r.out, /::error::/);
      assert.match(r.out, message);
    });
  }

  test("the CLI's output is masked: no address, password, token, host or IP; file names stay", () => {
    const leak = `echo "20261211000010_proposals.sql ${url()} ${PW} made-up-Pass!word ${TOKEN} ${HOST} 192.0.2.7" >&2; exit 1`;
    for (const fakes of [{ push: leak }, { list: leak }]) {
      const r = run({ fakes });
      assert.equal(r.status, 1);
      assert.match(r.out, /20261211000010_proposals\.sql/);
      for (const s of [PW, "made-up-Pass!word", TOKEN, "pooler.supabase.com", "192.0.2.7"]) assert.ok(!r.out.includes(s), `printed ${s}`);
    }
  });
});

describe("update-staging: the run page is plain English", () => {
  test("list only: says nothing changed, names what is waiting, and how to apply it", () => {
    const r = run({ fakes: { push: `echo '${WAITING}'`, list: `echo '${listed([])}'` } });
    assert.equal(r.status, 0, r.out);
    assert.match(r.page, /^## Staging: list only\n/);
    assert.match(r.page, /Nothing was changed/);
    assert.match(r.page, /1 database change is waiting/);
    assert.match(r.page, /20261224000011_action_list\.sql/);
    for (const f of FUNCTIONS) assert.ok(r.page.includes(f));
    assert.match(r.page, /run it again with the box ticked/);
  });

  test("list only with nothing waiting says so", () => {
    assert.match(run().page, /No database change is waiting/);
  });

  test("applied: says staging is up to date, what was applied, and what comes next", () => {
    const r = run({ args: APPLY, fakes: { push: `if [ "$n" = 1 ]; then echo '${WAITING}'; else echo '{"upToDate":true,"migrations":[]}'; fi` } });
    assert.equal(r.status, 0, r.out);
    assert.match(r.page, /^## Staging is up to date\n/);
    assert.match(r.page, /20261224000011_action_list\.sql/);
    assert.match(r.page, /staging test run/);
  });

  test("failed: says so, what was changed, and to send Claude the link; never a secret or an address", () => {
    const r = run({ args: APPLY, fakes: { deploy: `echo "${PW} ${TOKEN} ${HOST}" >&2; exit 1` } });
    assert.equal(r.status, 1);
    assert.match(r.page, /^## Staging update failed\n/);
    assert.match(r.page, /migrations were applied/);
    assert.match(r.page, /Send Claude the link to this page/);
    for (const s of [PW, TOKEN, HOST, "postgresql://"]) assert.ok(!r.page.includes(s));
  });
});

const SECRETS = ["STAGING_FUNCTIONS_TOKEN", "STAGING_MIGRATIONS_DB_URL"];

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
  need(/^concurrency:\n  group: regression-staging\n  cancel-in-progress: false$/m, "staging's concurrency lane");
  need(/^run-name: .*inputs\.apply && '[^']+' \|\| '[^']+'/m, "a run name that says whether it applies or only lists");
  need(/persist-credentials: false/, "persist-credentials: false");
  need(/version: 3\.5\.0$/m, "Supabase CLI 3.5.0");
  const secrets = (code.match(/secrets\b[^\s}]*/g) ?? []).sort();
  if (secrets.join() !== SECRETS.map((s) => `secrets.${s}`).join()) p.push(`secrets read: ${secrets}`);
  const steps = code.split(/^      - /m).filter((s) => s.includes("secrets."));
  if (steps.length !== 1 || !steps[0].includes("node scripts/update-staging.mjs") || SECRETS.some((s) => !new RegExp(`^          ${s}: \\$\\{\\{ secrets\\.${s} \\}\\}$`, "m").test(steps[0]))) p.push("the secrets are not in the env of the one step that runs the script");
  if (/GITHUB_REF\b/.test(code)) p.push("sets GITHUB_REF itself");
  if (/DEV_|PROD|jaqwsprupf/.test(code)) p.push("names dev or prod");
  if (/supabase (db|migration|link|config|functions|secrets|projects)|psql/.test(code)) p.push("calls the CLI or psql outside the script");
  if (/continue-on-error|\|\| true/.test(code)) p.push("hides a failure");
  return p;
}

describe("update-staging.yml", () => {
  const read = () => {
    assert.ok(existsSync(WORKFLOW), ".github/workflows/update-staging.yml does not exist");
    return readFileSync(WORKFLOW, "utf8");
  };

  test("started by hand only, preview by default, two staging secrets in one step, no other environment", () => {
    assert.deepEqual(workflowProblems(read()), []);
  });

  test("negative controls: each planted change is flagged", () => {
    const good = read();
    const plants = {
      "a schedule": [/^on:\n/m, 'on:\n  schedule:\n    - cron: "0 0 * * *"\n'],
      "a push trigger": [/^on:\n/m, "on:\n  push:\n"],
      "a target input": [/^    inputs:\n/m, "    inputs:\n      target:\n        type: string\n"],
      "apply on by default": [/default: false/, "default: true"],
      "dev's secret": ["secrets.STAGING_MIGRATIONS_DB_URL", "secrets.DEV_MIGRATIONS_DB_URL"],
      "a third secret": [/$/, "\n    env:\n      A: ${{ secrets.STAGING_SUPABASE_URL }}\n"],
      "write permission": ["contents: read", "contents: write"],
      "its own lane": ["group: regression-staging", "group: update-staging"],
      "a faked branch": [/^        env:\n/m, "        env:\n          GITHUB_REF: refs/heads/main\n"],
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
