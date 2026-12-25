// 09: the database restore test's target check, command and workflow (AC-1, AC-6).
//   scripts/restore-test/target.mjs  readTarget({ value, ref, root }): may this address be used?
//   scripts/restore-test.mjs <prepare|damage|verify>  the command; its DRILL_REF names the only project
//   .github/workflows/restore-test.yml  the workflow that runs it
// Fake `psql` and `supabase` first on PATH record their calls, so nothing here touches a network.
// The drill ref and passwords are made up. What the steps do is tested in tests/restore/.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(REPO, "scripts", "restore-test.mjs");
const TARGET = join(REPO, "scripts", "restore-test", "target.mjs");
const WORKFLOW = join(REPO, ".github", "workflows", "restore-test.yml");
const DRILL = "drilldrilldrilldrill";
const DEV = "jaqwsprupfztbsondmpc";
const STAGING = "texcenwknwziuqgunmzr";
const PROD = "prodprodprodprodprod";
const PW = "made-up-Pass%21word";
const HOST = "aws-1-ap-south-1.pooler.supabase.com";
const url = ({ user = `postgres.${DRILL}`, pw = PW, host = HOST, port = ":5432", rest = "/postgres" } = {}) =>
  `postgresql://${user}:${pw}@${host}${port}${rest}`;

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });
const temp = () => { const d = mkdtempSync(join(tmpdir(), "restore-test-")); temps.push(d); return d; };

const readTarget = async (options) => {
  assert.ok(existsSync(TARGET), "scripts/restore-test/target.mjs does not exist");
  return (await import(pathToFileURL(TARGET).href)).readTarget({ root: REPO, ...options });
};

/** A stand-in repository root with the two files the known projects are read from. */
function root({ allowed = `${DEV}\n`, vercel = `connect-src 'self' https://${STAGING}.supabase.co https://${PROD}.supabase.co;` } = {}) {
  const dir = temp();
  mkdirSync(join(dir, ".claude", "hooks"), { recursive: true });
  mkdirSync(join(dir, "web"));
  if (allowed !== null) writeFileSync(join(dir, ".claude", "hooks", "allowed-supabase-refs"), allowed);
  if (vercel !== null) writeFileSync(join(dir, "web", "vercel.json"), JSON.stringify({ v: vercel }));
  return dir;
}

async function refused(options, reason) {
  const t = await readTarget(options);
  assert.equal(t.ok, false, "the target was accepted");
  assert.match(t.reason, reason);
  assert.equal(t.pg, undefined);
  for (const s of [PW, "made-up-Pass!word", "pooler.supabase.com"]) assert.ok(!t.reason.includes(s), `the reason shows ${s}`);
}

describe("restore test target: the drill project and nothing else", () => {
  test("accepts exactly the drill project's Session pooler address, and connects with sslmode=require", async () => {
    const t = await readTarget({ value: `${url()}\n`, ref: DRILL });
    assert.equal(t.ok, true, t.reason);
    assert.deepEqual(t.pg, {
      PGHOST: HOST, PGPORT: "5432", PGUSER: `postgres.${DRILL}`, PGPASSWORD: "made-up-Pass!word", PGDATABASE: "postgres", PGSSLMODE: "require",
    });
    assert.ok(t.hide.includes(PW) && t.hide.includes("made-up-Pass!word"));
  });

  for (const ref of ["", undefined, null, " ", "short", `${DRILL}x`, "DRILLDRILLDRILLDRILL", ".*", "[a-z]{20}"]) {
    test(`no drill project set (${JSON.stringify(ref)}): every address is refused`, () => refused({ value: url(), ref }, /No drill project is set/));
  }

  test("dev, staging and production are refused even when one of them is set as the drill project", async () => {
    for (const ref of [DEV, STAGING, PROD]) await refused({ value: url({ user: `postgres.${ref}` }), ref, root: root() }, /not a drill project/);
  });

  test("dev and staging are refused by name too, whatever the two files say", async () => {
    const other = root({ allowed: `${PROD}\n`, vercel: `https://${PROD}.supabase.co` });
    for (const ref of [DEV, STAGING]) await refused({ value: url({ user: `postgres.${ref}` }), ref, root: other }, /not a drill project/);
  });

  test("a list of known projects that is missing or holds none refuses everything", async () => {
    for (const r of [root({ allowed: null }), root({ vercel: null }), root({ allowed: "# none\n" }), root({ vercel: "connect-src 'self'" })]) {
      await refused({ value: url(), ref: DRILL, root: r }, /known projects/);
    }
  });

  test("a missing secret is refused, and the message names it", async () => {
    for (const value of [undefined, "", "  \n"]) await refused({ value, ref: DRILL }, /DRILL_DB_URL is not set/);
  });

  for (const [name, value] of Object.entries({
    "dev's address": url({ user: `postgres.${DEV}` }),
    "staging's address": url({ user: `postgres.${STAGING}` }),
    "another project": url({ user: "postgres.abcdefghijklmnopqrst" }),
    "the drill ref as a prefix": url({ user: `postgres.${DRILL}x` }),
    "the drill ref only in the password": url({ user: `postgres.${DEV}`, pw: DRILL }),
    "a direct host": url({ user: "postgres", host: `db.${DRILL}.supabase.co` }),
    "a look-alike host": url({ host: `${HOST}.example.test` }),
    "a host parameter": url({ rest: "/postgres?host=db.example.test" }),
    "a second @ that moves the host": url({ pw: `x@${HOST}:5432/postgres?` }),
    "a local database": "postgresql://postgres:x@localhost:5432/postgres",
    "a second line": `${url()}\n${url({ user: `postgres.${DEV}` })}`,
  })) {
    test(`refuses ${name}`, () => refused({ value, ref: DRILL }, /DRILL_DB_URL is not the drill project's Session pooler address/));
  }
});

describe("restore test command", () => {
  function run(args, env = {}) {
    assert.ok(existsSync(SCRIPT), "scripts/restore-test.mjs does not exist");
    const dir = temp();
    const log = join(dir, "calls.log");
    for (const tool of ["psql", "supabase"]) {
      writeFileSync(join(dir, tool), `#!/bin/sh\necho "${tool} $@" >> "${log}"\n`);
      chmodSync(join(dir, tool), 0o755);
    }
    const r = spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: REPO, encoding: "utf8", timeout: 20_000,
      env: { ...process.env, DRILL_DB_URL: "", DAMAGE_CODE: "", BACKUP_TAKEN_AT: "", RESTORE_STARTED_AT: "", ...env, PATH: `${dir}:${process.env.PATH}` },
    });
    return { status: r.status, out: r.stdout + r.stderr, calls: existsSync(log) ? readFileSync(log, "utf8") : "" };
  }

  for (const step of ["prepare", "damage", "verify"]) {
    test(`${step}: dev's, staging's and a local address stop it before psql or the CLI starts`, () => {
      for (const value of [url({ user: `postgres.${DEV}` }), url({ user: `postgres.${STAGING}` }), "postgresql://postgres@localhost:5432/postgres", ""]) {
        const r = run([step], { DRILL_DB_URL: value });
        assert.equal(r.status, 1, r.out);
        assert.match(r.out, /::error::/);
        assert.equal(r.calls, "");
        for (const s of [PW, "made-up-Pass!word", "pooler.supabase.com"]) assert.ok(!r.out.includes(s), `printed ${s}`);
      }
    });
  }

  test("no step, an unknown step or an extra argument is refused", () => {
    for (const args of [[], ["restore"], ["prepare", "--force"], ["--help"]]) {
      const r = run(args, { DRILL_DB_URL: url() });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /::error::.*prepare, damage or verify/);
      assert.equal(r.calls, "");
    }
  });

  test("the script holds one DRILL_REF, either empty or a project that isn't dev or staging", () => {
    const found = [...readFileSync(SCRIPT, "utf8").matchAll(/^const DRILL_REF = "([a-z]*)";/gm)].map((m) => m[1]);
    assert.equal(found.length, 1, "DRILL_REF is not set exactly once");
    assert.ok(found[0] === "" || /^[a-z]{20}$/.test(found[0]));
    assert.ok(![DEV, STAGING].includes(found[0]));
  });
});

/** Problems with the workflow text; [] when it is as designed. */
function workflowProblems(text) {
  const p = [];
  const code = text.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  const need = (re, what) => { if (!re.test(code)) p.push(`missing: ${what}`); };
  const on = /^on:\n((?:[ ]+.*\n|\n)+)/m.exec(code)?.[1] ?? "";
  if (!/^  workflow_dispatch:/.test(on) || (on.match(/^  \S/gm) ?? []).length !== 1) p.push("trigger is not workflow_dispatch alone");
  const inputs = (on.match(/^      \S+:/gm) ?? []).map((s) => s.trim()).join(" ");
  if (inputs !== "step: backup_taken_at: damage_code: restore_started_at:") p.push(`inputs are ${inputs}`);
  need(/^        options: \[prepare, damage, verify\]$/m, "the three steps");
  need(/^permissions:\n  contents: read$/m, "permissions contents: read");
  if ((code.match(/permissions:/g) ?? []).length !== 1 || /: write/.test(code)) p.push("wider permissions");
  need(/^concurrency:\n  group: restore-test\n  cancel-in-progress: false$/m, "its own concurrency lane");
  need(/persist-credentials: false/, "persist-credentials: false");
  need(/version: 3\.5\.0$/m, "Supabase CLI 3.5.0");
  if ((code.match(/secrets\b[^\s}]*/g) ?? []).join() !== "secrets.DRILL_DB_URL") p.push("secrets other than DRILL_DB_URL, once");
  const step = code.split(/^      - /m).find((s) => s.includes("secrets.")) ?? "";
  if (!/^          DRILL_DB_URL: \$\{\{ secrets\.DRILL_DB_URL \}\}$/m.test(step) || !/^        run: node scripts\/restore-test\.mjs "\$STEP"$/m.test(step)) p.push("the secret is not in the step that runs the script");
  if (/staging|\bdev\b|\bprod/i.test(code)) p.push("names dev, staging or prod");
  if (/supabase (db|migration|link|config|functions|secrets|projects)|psql/.test(code)) p.push("calls the CLI or psql outside the script");
  if (/continue-on-error|\|\| true/.test(code)) p.push("hides a failure");
  return p;
}

describe("restore-test.yml", () => {
  const read = () => {
    assert.ok(existsSync(WORKFLOW), ".github/workflows/restore-test.yml does not exist");
    return readFileSync(WORKFLOW, "utf8");
  };

  test("started by hand only, one secret in one step, read-only, no way to name a project", () => {
    assert.deepEqual(workflowProblems(read()), []);
  });

  test("negative controls: each planted change is flagged", () => {
    const good = read();
    for (const [name, [from, to]] of Object.entries({
      "a schedule": [/^on:\n/m, 'on:\n  schedule:\n    - cron: "0 0 * * *"\n'],
      "a project input": [/^    inputs:\n/m, "    inputs:\n      project:\n        type: string\n"],
      "another secret": ["secrets.DRILL_DB_URL", "secrets.DEV_MIGRATIONS_DB_URL"],
      "a second secret": [/$/, "\n    env:\n      A: ${{ secrets.DEV_SUPABASE_URL }}\n"],
      "write permission": ["contents: read", "contents: write"],
      "a shared lane": ["group: restore-test", "group: regression-dev"],
      "a direct push": [/$/, "\n      - run: supabase db push --yes\n"],
      "a hidden failure": [/$/, "\n        continue-on-error: true\n"],
    })) {
      const bad = good.replace(from, () => to);
      assert.notEqual(bad, good, `plant "${name}" did not apply`);
      assert.notDeepEqual(workflowProblems(bad), [], `not flagged: ${name}`);
    }
  });
});
