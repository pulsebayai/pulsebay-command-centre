// 09: a rehearsal of the database restore test on a throwaway local Postgres (AC-2 to AC-5).
// Run: PGHOST=/tmp PGPORT=5433 node --test tests/restore/rehearsal.test.mjs   (CI: the db job)
// It calls the steps directly, on databases named rt_*, which it makes and drops itself. The
// command can't be pointed here: it accepts only the drill project (tests/tools/restore-test.test.mjs).
// tests/shim.sql stands in for Supabase, with no scheduler, so runJobs() does what pg_cron would.
// The restore is pg_dump and pg_restore; "copies" for the failure cases are template databases.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REF = "drilldrilldrilldrill";
const base = { ...process.env, PGHOST: process.env.PGHOST ?? "/tmp", PGPORT: process.env.PGPORT ?? "5433", PGUSER: "postgres", PGOPTIONS: "-c client_min_messages=warning" };
const db = (name, ref = REF) => ({ ref, hide: [], env: { ...base, PGDATABASE: name } });
const steps = await import("../../scripts/restore-test/steps.mjs");
const work = mkdtempSync(join(tmpdir(), "rehearsal-"));
const made = new Set();

function exec(cmd, args, name, input) {
  const r = spawnSync(cmd, args, { env: { ...base, PGDATABASE: name }, encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, `${cmd} ${args.join(" ").slice(0, 200)}: ${r.error ?? r.stderr}`);
  return r.stdout.trim();
}
const sql = (name, text) => exec("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1"], name, text);
const drop = (name) => sql("postgres", `drop database if exists ${name} with (force);`);
const create = (name, template) => { made.add(name); drop(name); sql("postgres", `create database ${name}${template ? ` template ${template}` : ""};`); };

/** An empty hosted-like project: the shim, Supabase's authenticator table, and where pg_net keeps answers. */
function project(name) {
  create(name);
  sql(name, `do $$ declare r text; begin foreach r in array array['anon','authenticated','service_role','supabase_auth_admin'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if; end loop; end $$;`);
  sql(name, readFileSync(join(REPO, "tests", "shim.sql"), "utf8").replace(/^create role.*$/gm, ""));
  sql(name, `create table auth.mfa_factors (id uuid primary key, user_id uuid references auth.users on delete cascade, friendly_name text,
    factor_type text not null, status text not null, created_at timestamptz not null, updated_at timestamptz not null, secret text);
    create table net._http_response (id bigint, status_code int, created timestamptz not null default now());`);
}
/** Stands in for `supabase db push`. */
const push = (name) => () => {
  for (const f of readdirSync(join(REPO, "supabase", "migrations")).sort()) {
    exec("psql", ["-Xq", "-v", "ON_ERROR_STOP=1", "-f", join(REPO, "supabase", "migrations", f)], name);
    sql(name, `insert into supabase_migrations.schema_migrations values ('${f.split("_")[0]}', '${f}') on conflict do nothing;`);
  }
  return { ok: true, upToDate: true };
};
/** Runs every active job once, as pg_cron would. */
const runJobs = (name) => {
  for (const command of JSON.parse(sql(name, "select coalesce(json_agg(command order by jobname), '[]') from cron.job where active;"))) sql(name, command);
};
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const stops = (promise, message) => assert.rejects(async () => promise(), (e) => { assert.match(e.message, message); return true; });
const verify = (name, extra = {}) => steps.verify(db(name), { code, restoreStartedAt, waitMs: 0, ...extra });
const failed = (result) => result.checks.filter((c) => !c.ok).map((c) => c.id).join(" ");
const detail = (result, id) => result.checks.find((c) => c.id === id).detail;

let code;             // printed by damage
let backupAt;         // when the "daily backup" (the dump) was taken
let restoreStartedAt;

before(async () => {
  project("rt_main");
  create("rt_empty", "rt_main");
  create("rt_foreign", "rt_main");
  push("rt_foreign")();
});
after(() => {
  for (const name of made) drop(name);
  rmSync(work, { recursive: true, force: true });
});

describe("prepare", () => {
  test("refuses a project that already has tables or users and that it didn't mark, and changes nothing", async () => {
    await stops(() => steps.prepare(db("rt_foreign"), { push: () => assert.fail("migrations ran") }), /already has tables or users/);
    assert.equal(sql("rt_foreign", "select to_regnamespace('restore_test') is null;"), "t");
    create("rt_users", "rt_empty");
    sql("rt_users", "insert into auth.users (email) values ('someone@example.test');");
    await stops(() => steps.prepare(db("rt_users"), { push: () => assert.fail("migrations ran") }), /already has tables or users/);
  });

  test("stops when the migrations fail, and can then be run again", async () => {
    await stops(() => steps.prepare(db("rt_main"), { push: () => ({ ok: false }) }), /migration/i);
    const r = await steps.prepare(db("rt_main"), { push: push("rt_main") });
    assert.ok(Date.parse(r.baselineAt) <= Date.now());
  });

  test("the data is made up: every address is @example.test, there are leads, activities, proposals, an approval and authenticators", () => {
    assert.equal(sql("rt_main", `select count(*) from (select email from auth.users union all select email from leads union all select email from staff_users) e
      where email <> '' and email not like '%@example.test';`), "0");
    assert.equal(sql("rt_main", "select value::text ~ '@' and value::text !~ '@example.test' from settings where key = 'bootstrap_super_admins';"), "f");
    assert.equal(sql("rt_main", "select count(*) from leads where mobile <> '' or whatsapp <> '';"), "0");
    const n = sql("rt_main", `select concat_ws(' ', (select count(*) from leads) >= 40, (select count(*) from lead_activities) >= 40, (select count(*) from proposals) >= 5,
      (select count(*) from proposal_versions where sent_at is not null) >= 1, (select count(*) from approval_requests) >= 1, (select count(*) from auth.mfa_factors) >= 2);`);
    assert.equal(n, "t t t t t t");
  });

  test("scheduled emails are off, and the probe calls the app's own job", () => {
    assert.equal(sql("rt_main", "select emails_on();"), "f");
    assert.equal(sql("rt_main", "select count(*) from cron.job where active and jobname in ('emails-tick', 'restore-test-probe');"), "2");
    assert.match(sql("rt_main", "select command from cron.job where jobname = 'restore-test-probe';"), /emails_tick\(\)/);
  });

  test("a finished prepare can't be run again", () =>
    stops(() => steps.prepare(db("rt_main"), { push: () => assert.fail("migrations ran") }), /already prepared/));
});

describe("damage: refusals", () => {
  test("no mark, or another project's mark", async () => {
    await stops(() => steps.damage(db("rt_foreign"), { backupTakenAt: iso() }), /not marked/);
    await stops(() => steps.damage(db("rt_main", "otherotherotherother"), { backupTakenAt: iso() }), /not marked/);
  });

  test("no scheduled job has run since the baseline", () => stops(() => steps.damage(db("rt_main"), { backupTakenAt: iso() }), /scheduled job/));

  test("a backup from before the baseline, in the future, over 24 hours old, or not a time", async () => {
    runJobs("rt_main");
    await stops(() => steps.damage(db("rt_main"), { backupTakenAt: iso(Date.now() - 3600_000) }), /before the baseline/);
    await stops(() => steps.damage(db("rt_main"), { backupTakenAt: iso(Date.now() + 3600_000) }), /future/);
    for (const bad of ["", undefined, "yesterday", "2026-12-26", "2026-12-26T10:00:00", "2026-13-45T10:00:00Z"]) {
      await stops(() => steps.damage(db("rt_main"), { backupTakenAt: bad }), /time/);
    }
    create("rt_old", "rt_main");
    sql("rt_old", "update restore_test.baseline set taken_at = taken_at - interval '3 days';");
    await stops(() => steps.damage(db("rt_old"), { backupTakenAt: iso(Date.now() - 25 * 3600_000) }), /24 hours/);
  });

  test("anything changed since the baseline: the table is named and nothing is damaged", async () => {
    create("rt_moved", "rt_main");
    sql("rt_moved", "update settings set value = '\"x\"' where key = 'app_url'; insert into settings (key, value) values ('rt', '1');");
    await stops(() => steps.damage(db("rt_moved"), { backupTakenAt: iso() }), /changed since the baseline[\s\S]*settings/);
    assert.equal(sql("rt_moved", "select damaged_at is null from restore_test.mark;"), "t");
  });
});

describe("the whole test", () => {
  test("the scheduled jobs write nothing: they run, the snapshot stays the same, and damage goes ahead", async () => {
    runJobs("rt_main");
    await pause(20);
    exec("pg_dump", ["-Fc", "-f", join(work, "backup.dump"), "rt_main"], "rt_main");
    backupAt = iso();
    create("rt_backup", "rt_main");
    const leads = sql("rt_main", "select count(*) from leads;");
    const r = await steps.damage(db("rt_main"), { backupTakenAt: backupAt });
    code = r.code;
    assert.match(code, /^RT1_\d{8}T\d{6}Z_\d{8}T\d{6}Z_[0-9a-f]{64}$/);
    assert.notEqual(sql("rt_main", "select count(*) from leads;"), leads);
    assert.equal(sql("rt_main", "select to_regprocedure('public.close_lead_lost(uuid,text,text,date)') is null;"), "t");
    await stops(() => steps.damage(db("rt_main"), { backupTakenAt: backupAt }), /already damaged/);
    restoreStartedAt = iso();
  });

  test("before the restore, verify says that it hasn't happened", async () => {
    const r = await verify("rt_main");
    assert.equal(r.ok, false);
    assert.match(detail(r, "D1"), /still the damaged database/);
  });

  test("after the restore, D1 to D7 all pass", async () => {
    drop("rt_main");
    sql("postgres", "create database rt_main;");
    exec("pg_restore", ["--exit-on-error", "-d", "rt_main", join(work, "backup.dump")], "rt_main");
    create("rt_restored", "rt_main");
    await pause(20);
    runJobs("rt_main");
    const r = await verify("rt_main");
    assert.deepEqual(r.checks.filter((c) => !c.ok), []);
    assert.deepEqual(r.checks.map((c) => c.id), ["D1", "D2", "D3", "D4", "D5", "D6", "D7"]);
    assert.equal(r.ok, true);
    assert.match(detail(r, "D6"), /audit_events, leads/);
  });

  test("verify leaves the data as it was: a second run passes too", async () => {
    const r = await verify("rt_main");
    assert.equal(failed(r), "");
  });
});

describe("verify fails, and names the reason", () => {
  /** A restored copy with one thing wrong. Its jobs have run once since the restore unless `jobs` is false. */
  async function broken(change, { jobs = true, ...extra } = {}) {
    create("rt_bad", "rt_restored");
    if (jobs) runJobs("rt_bad");
    if (change) sql("rt_bad", change);
    return verify("rt_bad", extra);
  }

  test("the copy with nothing wrong passes (the cases below fail for their own reason)", async () => assert.equal(failed(await broken("")), ""));

  test("a backup from before the baseline", async () => {
    const r = await broken("truncate restore_test.baseline;");
    assert.equal(r.ok, false);
    assert.match(detail(r, "D1"), /before the baseline/);
  });

  test("one altered row", async () => {
    const r = await broken("alter table leads disable trigger user; update leads set notes = notes || '.' where id = (select id from leads order by id limit 1); alter table leads enable trigger user;");
    assert.equal(failed(r), "D1");
    assert.match(detail(r, "D1"), /\bleads\b/);
  });

  test("the baseline inside the database altered to match altered data", async () => {
    const r = await broken("update restore_test.baseline set lines = array_replace(lines, lines[1], 'table x rows=0 md5=0');");
    assert.match(failed(r), /D1/);
  });

  test("a missing user and a lost authenticator", async () => {
    assert.equal(failed(await broken("delete from auth.mfa_factors where id = (select id from auth.mfa_factors order by id limit 1);")), "D2");
    assert.equal(failed(await broken("update vault.secrets set secret = 'x' where name = 'mailer_secret';")), "D2");
  });

  test("a missing function, and a policy that went missing", async () => {
    const f = await broken("drop function public.close_lead_lost(uuid, text, text, date);");
    assert.equal(failed(f), "D3");
    assert.match(detail(f, "D3"), /close_lead_lost/);
    assert.equal(failed(await broken("do $$ declare p record; begin select * into p from pg_policies where tablename = 'leads' limit 1; execute format('drop policy %I on public.leads', p.policyname); end $$;")), "D3");
  });

  test("a changed rule inside a view or a constraint", async () => {
    const view = await broken("do $$ begin execute replace('create or replace view public.action_summary as ' || pg_get_viewdef('public.action_summary'::regclass), '''overdue''', '''late'''); end $$;");
    assert.equal(failed(view), "D3");
    assert.match(detail(view, "D3"), /view action_summary/);
    const limit = await broken("alter table proposal_versions drop constraint proposal_version_no_unique; alter table proposal_versions add constraint proposal_version_no_unique unique (proposal_id, version_no, id);");
    assert.match(detail(limit, "D3"), /constraint proposal_versions.proposal_version_no_unique/);
  });

  test("history that can be edited", async () => {
    assert.equal(failed(await broken("alter table audit_events disable trigger audit_events_append_only;")), "D3 D4");
  });

  test("a sequence behind the baseline fails; up to 32 ahead passes; further ahead fails", async () => {
    const at = Number(sql("rt_restored", "select last_value from lead_ref_seq;"));
    const set = (n) => `select setval('public.lead_ref_seq', ${n});`;
    assert.match(failed(await broken(set(at - 1))), /D4/);
    assert.equal(failed(await broken(set(at + 32))), "");
    assert.equal(failed(await broken(set(at + 40))), "D4");
  });

  test("no job ran after the restore, or the email job is switched off", async () => {
    const r = await broken("", { jobs: false });
    assert.equal(failed(r), "D5");
    assert.match(detail(r, "D5"), /has not run/);
    assert.equal(failed(await broken("update cron.job set active = false where jobname = 'emails-tick';")), "D5");
  });

  test("a call that left the database", async () => {
    const r = await broken("select net.http_post(url := 'https://example.test');");
    assert.equal(failed(r), "D5");
    // pg_net empties its queue as it sends, so a call that has gone shows only as an answer
    assert.equal(failed(await broken("insert into net._http_response values (1, 200);")), "D5");
  });

  test("an email in the queue", async () => {
    const r = await broken(`insert into email_outbox (kind, key, for_day, user_id, to_email, payload, status)
      select 'daily_digest', 'rehearsal', today_ist(), user_id, 'success@simulator.amazonses.com', '{}', 'queued' from staff_users limit 1;`);
    assert.match(failed(r), /D5/);
    assert.match(detail(r, "D5"), /email/);
  });

  test("a restore that started over 8 hours ago", async () => {
    const [, , backup, digest] = code.split("_");
    assert.match(backup, /Z$/);
    const early = iso(Date.now() - 9 * 3600_000).replace(/[-:]|\.\d+/g, "");
    const old = `RT1_${early}_${early}_${digest}`;
    create("rt_bad", "rt_restored");
    sql("rt_bad", "update restore_test.baseline set taken_at = taken_at - interval '1 day';");
    runJobs("rt_bad");
    const r = await verify("rt_bad", { code: old, restoreStartedAt: iso(Date.now() - 8.5 * 3600_000) });
    assert.equal(failed(r), "D7");
  });

  test("a damage code or start time that can't be right stops it before it looks", async () => {
    for (const bad of ["", "RT1_x", `${code}0`, code.replace("RT1", "RT2"), `${code}\n`]) await stops(() => verify("rt_main", { code: bad }), /damage code/);
    for (const bad of ["", "now", iso(Date.now() + 3600_000), iso(Date.now() - 86400_000)]) await stops(() => verify("rt_main", { restoreStartedAt: bad }), /restore start/i);
    await stops(() => steps.verify(db("rt_foreign"), { code, restoreStartedAt, waitMs: 0 }), /not marked/);
  });
});
