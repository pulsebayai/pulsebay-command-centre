// 06a: the manually started, dev-only migration job.
//   scripts/push-dev-migrations.mjs [--apply]  reads DEV_MIGRATIONS_DB_URL from the env, refuses
//   anything but dev's Session pooler address, then runs the Supabase CLI: a preview, and with
//   --apply also the push and a check that nothing is left.
//   .github/workflows/migrate-dev.yml  the workflow that runs it.
// A fake `supabase` first on PATH records its arguments, so nothing here touches a network.
// Passwords and the "other" project ref are made up; the staging ref is the public constant
// that guard.ts already holds.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(REPO, "scripts", "push-dev-migrations.mjs");
const WORKFLOW = join(REPO, ".github", "workflows", "migrate-dev.yml");
const DEV = "jaqwsprupfztbsondmpc";
const STAGING = "texcenwknwziuqgunmzr";
const OTHER = "abcdefghijklmnopqrst";
const PW = "made-up-Pass%21word";
const HOST = "aws-1-ap-south-1.pooler.supabase.com";
const url = ({ scheme = "postgresql", user = `postgres.${DEV}`, pw = PW, host = HOST, port = ":5432", rest = "/postgres" } = {}) =>
  `${scheme}://${user}:${pw}@${host}${port}${rest}`;

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

/** Runs the script with a fake CLI. `fake` is the shell body run after the arguments are logged. */
function run(value, args = [], fake = 'echo \'{"upToDate":true}\'') {
  assert.ok(existsSync(SCRIPT), "scripts/push-dev-migrations.mjs does not exist");
  const dir = mkdtempSync(join(tmpdir(), "push-dev-"));
  temps.push(dir);
  const log = join(dir, "calls.log");
  writeFileSync(join(dir, "supabase"), `#!/bin/sh\necho "$@" >> "${log}"\nn=$(wc -l < "${log}")\n${fake}\n`);
  chmodSync(join(dir, "supabase"), 0o755);
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}` };
  delete env.DEV_MIGRATIONS_DB_URL;
  if (value !== undefined) env.DEV_MIGRATIONS_DB_URL = value;
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: REPO, env, encoding: "utf8", timeout: 20_000 });
  return { status: r.status, out: r.stdout + r.stderr, calls: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [] };
}

describe("push-dev-migrations: a missing secret stops it with a clear message", () => {
  for (const [name, value] of [["unset", undefined], ["empty", ""], ["blank", "  \n"]]) {
    test(`${name}: exit 1, names DEV_MIGRATIONS_DB_URL and where to add it, never runs the CLI`, () => {
      const r = run(value, ["--apply"]);
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /::error::.*DEV_MIGRATIONS_DB_URL is not set/);
      assert.match(r.out, /Settings → Secrets and variables → Actions/);
      assert.deepEqual(r.calls, []);
    });
  }
});

describe("push-dev-migrations: only dev's Session pooler address is accepted", () => {
  const refused = {
    "staging's ref": url({ user: `postgres.${STAGING}` }),
    "any other ref": url({ user: `postgres.${OTHER}` }),
    "dev's ref as a prefix": url({ user: `postgres.${DEV}x` }),
    "no ref in the user": url({ user: "postgres" }),
    "the read-only parity user": url({ user: `parity_reader.${DEV}` }),
    "dev's ref only in the password": url({ user: `postgres.${STAGING}`, pw: DEV }),
    "a second @ that moves the host": url({ pw: `x@${HOST}:5432/postgres?` }),
    "a host outside the pooler": url({ host: "db.example.test" }),
    "a look-alike host": url({ host: `${HOST}.example.test` }),
    "staging's direct host": url({ host: `db.${STAGING}.supabase.co` }),
    "two hosts": url({ host: `${HOST}:5432,db.example.test` }),
    "the transaction pooler port": url({ port: ":6543" }),
    "no port": url({ port: "" }),
    "another database": url({ rest: "/other" }),
    "a host parameter": url({ rest: "/postgres?host=db.example.test" }),
    "a user parameter after sslmode": url({ rest: `/postgres?sslmode=require&user=postgres.${STAGING}` }),
    "sslmode=disable": url({ rest: "/postgres?sslmode=disable" }),
    "a fragment": url({ rest: "/postgres#x" }),
    "the dashboard's password placeholder": url({ pw: "[YOUR-PASSWORD]" }),
    "a broken percent code": url({ pw: "abc%zz" }),
    "key=value form": `host=${HOST} user=postgres.${DEV} password=${PW}`,
    "a second line": `${url()}\n${url({ user: `postgres.${STAGING}` })}`,
    "a web address": `https://${DEV}.supabase.co`,
  };
  for (const [name, value] of Object.entries(refused)) {
    test(`refuses ${name}: exit 1, no CLI call, nothing of the address printed`, () => {
      const r = run(value, ["--apply"]);
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /::error::.*DEV_MIGRATIONS_DB_URL is not dev's Session pooler address/);
      assert.deepEqual(r.calls, []);
      for (const s of [PW, "YOUR-PASSWORD", STAGING, OTHER, "example.test", "pooler.supabase.com"]) assert.ok(!r.out.includes(s), `printed ${s}`);
    });
  }

  for (const [name, value] of Object.entries({
    "as the dashboard gives it": url(),
    "postgres:// scheme": url({ scheme: "postgres" }),
    "with ?sslmode=require": url({ rest: "/postgres?sslmode=require" }),
    "with a trailing newline": `${url()}\n`,
  })) {
    test(`accepts dev's address ${name}, and always connects with sslmode=require`, () => {
      const r = run(value);
      assert.equal(r.status, 0, r.out);
      assert.equal(r.calls.length, 1);
      assert.match(r.calls[0], new RegExp(`--remote=postgresql://postgres\\.${DEV}:${PW}@${HOST.replaceAll(".", "\\.")}:5432/postgres\\?sslmode=require(\\s|$)`));
    });
  }

  test("dev's ref in the script is the one on the production gate's allowed list, and no other ref is in it", () => {
    assert.ok(existsSync(SCRIPT), "scripts/push-dev-migrations.mjs does not exist");
    const allowed = readFileSync(join(REPO, ".claude", "hooks", "allowed-supabase-refs"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    const refs = [...new Set(readFileSync(SCRIPT, "utf8").match(/\b[a-z]{20}\b/g) ?? [])];
    assert.deepEqual(refs, [DEV]);
    assert.deepEqual(allowed, [DEV]);
  });
});

describe("push-dev-migrations: preview, apply and check", () => {
  test("without --apply it only previews (--dry-run) and never says --yes", () => {
    const r = run(url());
    assert.equal(r.status, 0, r.out);
    assert.equal(r.calls.length, 1);
    assert.match(r.calls[0], /^db push .*--dry-run/);
    assert.doesNotMatch(r.calls[0], /--yes/);
  });

  test("--apply previews, pushes once with --yes, then previews again; no seed, roles, vault or include-all", () => {
    const r = run(url(), ["--apply"]);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.calls.length, 3);
    assert.match(r.calls[0], /--dry-run/);
    assert.match(r.calls[1], /^db push .*--yes/);
    assert.doesNotMatch(r.calls[1], /--dry-run/);
    assert.match(r.calls[2], /--dry-run/);
    for (const c of r.calls) {
      assert.match(c, /--skip-vault/);
      assert.doesNotMatch(c, /--include-/);
    }
  });

  test("every call asks for JSON, because outside a coding agent CLI 3.5.0 answers in text, without upToDate", () => {
    const asText = 'case "$*" in *"--output-format json"*) echo \'{"upToDate":true}\' ;; *) echo "Remote database is up to date." ;; esac';
    const r = run(url(), ["--apply"], asText);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.calls.length, 3);
    for (const c of r.calls) assert.match(c, /--output-format json/);
  });

  test("a failed preview stops before the push", () => {
    const r = run(url(), ["--apply"], "echo nope >&2; exit 1");
    assert.equal(r.status, 1);
    assert.equal(r.calls.length, 1);
  });

  test("a failed push fails the run", () => {
    const r = run(url(), ["--apply"], 'if [ "$n" = 2 ]; then exit 3; fi; echo \'{"upToDate":true}\'');
    assert.equal(r.status, 1);
    assert.equal(r.calls.length, 2);
  });

  test("migrations still waiting after the push fail the run", () => {
    const r = run(url(), ["--apply"], 'echo \'{"upToDate":false}\'');
    assert.equal(r.status, 1);
    assert.match(r.out, /::error::.*still waiting/);
  });

  test("an unknown argument is refused before anything runs", () => {
    const r = run(url(), ["--aply"]);
    assert.equal(r.status, 1);
    assert.deepEqual(r.calls, []);
  });

  test("the CLI's output is masked: no address, password (as typed or decoded), host or IP; file names stay", () => {
    const r = run(url(), [], `echo "20261211000010_proposals.sql ${url()} pw ${PW} made-up-Pass!word ${HOST} 192.0.2.7"; echo "bad ${PW} ${HOST}" >&2; exit 1`);
    assert.equal(r.status, 1);
    assert.match(r.out, /20261211000010_proposals\.sql/);
    for (const s of [PW, "made-up-Pass!word", "pooler.supabase.com", "192.0.2.7"]) assert.ok(!r.out.includes(s), `printed ${s}`);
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
  need(/persist-credentials: false/, "persist-credentials: false");
  need(/version: 3\.5\.0$/m, "Supabase CLI 3.5.0");
  const secrets = code.match(/secrets\b[^\s}]*/g) ?? [];
  if (secrets.join() !== "secrets.DEV_MIGRATIONS_DB_URL") p.push(`secrets read: ${secrets}`);
  // One step holds the secret, and it is the step that runs the script.
  const step = code.split(/^      - /m).find((s) => s.includes("secrets."));
  if (!step || !/^        env:\n(?:          .*\n)*?          DEV_MIGRATIONS_DB_URL: \$\{\{ secrets\.DEV_MIGRATIONS_DB_URL \}\}$/m.test(step) || !step.includes("node scripts/push-dev-migrations.mjs")) p.push("the secret is not in the env of the step that runs the script");
  if (/STAGING|staging|PROD|texcen/.test(code)) p.push("names staging or prod");
  if (/supabase (db|migration|link|config|functions|secrets|projects)|psql/.test(code)) p.push("calls the CLI or psql outside the script");
  if (/continue-on-error|\|\| true/.test(code)) p.push("hides a failure");
  return p;
}

describe("migrate-dev.yml", () => {
  const read = () => {
    assert.ok(existsSync(WORKFLOW), ".github/workflows/migrate-dev.yml does not exist");
    return readFileSync(WORKFLOW, "utf8");
  };

  test("started by hand only, preview by default, one secret in one step, no way to name another environment", () => {
    assert.deepEqual(workflowProblems(read()), []);
  });

  test("negative controls: each planted change is flagged", () => {
    const good = read();
    const plants = {
      "a schedule": [/^on:\n/m, 'on:\n  schedule:\n    - cron: "0 0 * * *"\n'],
      "a push trigger": [/^on:\n/m, "on:\n  push:\n"],
      "a target input": [/^    inputs:\n/m, "    inputs:\n      target:\n        type: string\n"],
      "apply on by default": [/default: false/, "default: true"],
      "another secret": ["secrets.DEV_MIGRATIONS_DB_URL", "secrets.STAGING_MIGRATIONS_DB_URL"],
      "a second secret": [/$/, "\n# x\n    env:\n      A: ${{ secrets.DEV_SUPABASE_URL }}\n"],
      "write permission": ["contents: read", "contents: write"],
      "its own lane": ["group: regression-dev", "group: migrate-dev"],
      "a direct push": [/$/, "\n      - run: supabase db push --yes\n"],
      "a hidden failure": [/$/, "\n        continue-on-error: true\n"],
    };
    for (const [name, [from, to]] of Object.entries(plants)) {
      const bad = good.replace(from, () => to);
      assert.notEqual(bad, good, `plant "${name}" did not apply`);
      assert.notDeepEqual(workflowProblems(bad), [], `not flagged: ${name}`);
    }
  });

  test("secrets are read only by the workflows on this list, and REVIEW.md names the same ones", () => {
    // A new workflow that reads a secret is added here and to REVIEW.md, in the same pull request.
    const allowed = ["deploy-dev-functions.yml", "file-restore-test.yml", "migrate-dev.yml", "regression.yml", "restore-test.yml", "update-staging.yml"];
    const dir = join(REPO, ".github", "workflows");
    const reading = readdirSync(dir).filter((f) => /\bsecrets\s*[.[]|secrets:\s*inherit|toJSON\(\s*secrets/i.test(
      readFileSync(join(dir, f), "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n"),
    )).sort();
    assert.deepEqual(reading, allowed);
    const rule = readFileSync(join(REPO, "REVIEW.md"), "utf8").split("\n").find((l) => /`secrets\.\*` appear only in/.test(l)) ?? "";
    const named = [...rule.matchAll(/`\.github\/workflows\/([\w-]+\.yml)`/g)].map((m) => m[1]).sort();
    assert.deepEqual(named, allowed);
    assert.match(rule, /never in `ci\.yml`/);
  });
});
