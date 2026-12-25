// 09: the three steps of the database restore test. The command (scripts/restore-test.mjs) passes
// them the drill project after checking it; the rehearsal passes them a throwaway local database.
// `db` is { ref, env, hide }: the project's ref, the libpq variables, and what to keep out of messages.
// Everything the test keeps for itself is in the schema restore_test. Node built-ins only.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { maskError } from "../mask-error.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MANIFEST = join(HERE, "..", "..", "tests", "parity", "manifest.sql");
const file = (name) => readFileSync(join(HERE, name), "utf8");
const SNAPSHOT = file("snapshot.sql");
const HOUR = 3600_000;
// Postgres writes a sequence's value ahead by up to 32, so a restore can skip that many numbers.
const SEQUENCE_SKIP = 32;

/** A reason to stop that is safe to print. */
export class Stop extends Error {}

function psql(db, args, input) {
  const r = spawnSync("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1", ...args], { env: { ...process.env, ...db.env }, encoding: "utf8", input, maxBuffer: 256 * 1024 * 1024 });
  if (r.status === 0) return r.stdout.trim();
  let why = `${r.error?.code ?? ""} ${r.stderr ?? ""}`;
  for (const secret of db.hide) why = why.replaceAll(secret, "<removed>");
  throw new Stop(`The database refused or could not be reached: ${maskError(why).trim()}`);
}
const run = (db, sql) => psql(db, [], sql);
/** Runs SQL that returns one JSON value. */
const read = (db, sql) => JSON.parse(run(db, sql));
const quote = (text) => `'${text.replaceAll("'", "''")}'`;

/** { lines, sequences }: the whole database as text lines. All data lines are from one moment. */
function snapshot(db) {
  const data = read(db, `${SNAPSHOT}
    begin isolation level repeatable read;
    select json_build_object('lines', (select json_agg(s) from pg_temp.snapshot() s),
      'definitions', (select json_agg(s) from pg_temp.definitions() s), 'sequences', (select json_agg(s) from pg_temp.sequence_lines() s));
    rollback;`);
  // The manifest's exact constraint and view lines are replaced by the snapshot's own (snapshot.sql says why)
  const schema = psql(db, ["-f", MANIFEST]).split("\n").filter((line) => !/^(?:constraint|view) /.test(line)).map((line) => `schema ${line}`);
  return { lines: [...data.lines, ...data.definitions, ...schema], sequences: data.sequences };
}
const digest = ({ lines, sequences }) => createHash("sha256").update(JSON.stringify([[...lines].sort(), sequences])).digest("hex");

/** What a line is about: "leads", "users", "function close_lead_lost(…)". */
const subject = (line) => line.replace(/^(?:table|sign-in) /, "").replace(/ (?:rows|md5|kind|returns|cmd|enabled|notnull|start)=?.*$/, "").replace(/^schema /, "");
/** The subjects, sorted, whose lines differ between two lists. */
function differences(before, now, kind) {
  const only = (a, b) => { const other = new Set(b); return a.filter((l) => l.startsWith(kind) && !other.has(l)); };
  return [...new Set([...only(before, now), ...only(now, before)].map(subject))].sort();
}
const list = (names) => (names.length > 12 ? `${names.slice(0, 12).join(", ")} and ${names.length - 12} more` : names.join(", "));

/** The test's own marks, or null when this project isn't marked for it. */
function readMark(db) {
  if (!read(db, "select to_json(to_regclass('restore_test.mark') is not null);")) return null;
  const mark = read(db, `select json_build_object('ref', m.ref, 'loaded', m.loaded, 'damagedAt', m.damaged_at,
    'baseline', (select json_build_object('takenAt', b.taken_at, 'lines', b.lines, 'sequences', b.sequences) from restore_test.baseline b),
    'lastBeat', (select max(at) from restore_test.beats)) from restore_test.mark m;`);
  return mark.ref === db.ref ? mark : null;
}
const needMark = (db) => {
  const mark = readMark(db);
  if (!mark) throw new Stop("This project is not marked for the restore test. Nothing was changed.");
  return mark;
};

/** Marks an empty project, builds it, fills it and records baseline 1. `push` applies the migrations. */
export async function prepare(db, { push }) {
  const mark = readMark(db);
  if (mark?.baseline) throw new Stop("This project is already prepared. Nothing was changed.");
  if (!mark) {
    const used = read(db, `select to_json(to_regnamespace('restore_test') is not null or exists (select 1 from auth.users)
      or exists (select 1 from pg_class where relnamespace = 'public'::regnamespace));`);
    if (used) throw new Stop("This project already has tables or users, and the restore test didn't make them. Nothing was changed.");
    run(db, `begin;
      create schema restore_test;
      create table restore_test.mark (ref text not null, loaded boolean not null default false, damaged_at timestamptz);
      create table restore_test.baseline (taken_at timestamptz not null default now(), lines text[] not null, sequences text[] not null);
      create table restore_test.beats (at timestamptz not null default clock_timestamp());
      insert into restore_test.mark (ref) values (${quote(db.ref)});
      commit;`);
  }
  const pushed = push();
  if (!pushed.ok || !pushed.upToDate) throw new Stop("A migration failed or is still waiting. Fix that, then run prepare again.");
  if (!mark?.loaded) run(db, `begin; ${file("made-up-data.sql")} update restore_test.mark set loaded = true; commit;`);
  if (read(db, "select to_json(public.emails_on());")) throw new Stop("Scheduled emails are on in this project. They must stay off.");
  // Every minute: the app's own job, and a mark that it ran
  run(db, "select cron.schedule('restore-test-probe', '* * * * *', 'select public.emails_tick(); insert into restore_test.beats default values');");
  const now = snapshot(db);
  const array = (lines) => `array[${lines.map(quote).join(",")}]::text[]`;
  const baselineAt = read(db, `insert into restore_test.baseline (lines, sequences) values (${array(now.lines)}, ${array(now.sequences)}) returning to_json(taken_at);`);
  return { baselineAt, rows: now.lines.reduce((n, l) => n + Number(/^table .* rows=(\d+) /.exec(l)?.[1] ?? 0), 0) };
}

/** An exact ISO time with a zone, in milliseconds, or null. */
function readTime(text) {
  if (typeof text !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(text)) return null;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}
const compact = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, "");
const expand = (text) => Date.parse(text.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z"));

/** Damages the data, once a backup of the unchanged baseline exists. Returns the damage code. */
export async function damage(db, { backupTakenAt }) {
  const backup = readTime(backupTakenAt);
  if (backup === null) throw new Stop("Give the backup's time as the dashboard shows it, with its zone, such as 2026-12-27T02:10:00+05:30.");
  if (backup > Date.now()) throw new Stop("The backup's time is in the future. Check its zone.");
  const { baseline, damagedAt, lastBeat } = needMark(db);
  if (!baseline) throw new Stop("There is no baseline yet. Run prepare first.");
  if (damagedAt) throw new Stop("This project is already damaged. Restore the backup, then run verify.");
  if (backup < Date.parse(baseline.takenAt)) throw new Stop(`That backup is from before the baseline (${baseline.takenAt}). Wait for the next one.`);
  if (Date.now() - backup > 24 * HOUR) throw new Stop("That backup is over 24 hours old, so the test could not meet its target. Use a newer one.");
  if (!lastBeat || Date.parse(lastBeat) < Date.parse(baseline.takenAt)) throw new Stop("No scheduled job has run since the baseline, so the test can't show that they restart.");
  const before = snapshot(db);
  const digestBefore = digest(baseline);
  if (digest(before) !== digestBefore) {
    const changed = [...differences(baseline.lines, before.lines, ""), ...differences(baseline.sequences, before.sequences, "")];
    throw new Stop(`Something changed since the baseline, so the backup can't be compared with it: ${list(changed)}. Nothing was damaged.`);
  }
  const at = read(db, `begin; ${file("damage.sql")} update restore_test.mark set damaged_at = now(); commit; select to_json(damaged_at) from restore_test.mark;`);
  const after = snapshot(db);
  for (const kind of ["table ", "sign-in ", "schema "]) {
    if (!differences(before.lines, after.lines, kind).length) throw new Stop(`The damage did not show in the snapshot (${kind.trim()}), so the comparison can't be trusted.`);
  }
  return { code: `RT1_${compact(Date.parse(at))}_${compact(backup)}_${digestBefore}`, damaged: differences(before.lines, after.lines, "") };
}

const TRIALS = `create or replace function pg_temp.refused(p_role text, p_sql text) returns boolean language plpgsql as $$
begin
  if p_role is not null then execute format('set local role %I', p_role); end if;
  execute p_sql;
  reset role;
  return false;
exception when insufficient_privilege then return true;
end $$;
-- The new lead's reference, or '' when the lead could not be made (such as a reference used twice)
create or replace function pg_temp.new_lead() returns text language plpgsql as $$
declare v uuid;
begin
  v := public.create_lead(jsonb_build_object('contact_name', 'Restore Test Check', 'source', 'website', 'next_followup', public.today_ist()), true);
  return (select ref from public.leads where id = v);
exception when others then return '';
end $$;`;

/** Reads the schedule, the send record and the outgoing calls after the restore. pg_net empties its queue as it sends and keeps the answers. */
const readJobs = (db) => read(db, `select json_build_object('lastBeat', (select max(at) from restore_test.beats),
  'emailJob', exists (select 1 from cron.job where jobname = 'emails-tick' and active),
  'emails', (select count(*) from public.email_outbox where status <> 'skipped'),
  'calls', (select count(*) from net.http_request_queue) + (select count(*) from net._http_response));`);

/**
 * Compares the restored database with the baseline. Returns { ok, checks: [{ id, what, ok, detail }] }.
 * Waits up to `waitMs` for a scheduled job to run. Leaves the data and the sequences as they were.
 */
export async function verify(db, { code, restoreStartedAt, waitMs = 5 * 60_000, pollMs = 10_000 }) {
  const m = /^RT1_(\d{8}T\d{6}Z)_(\d{8}T\d{6}Z)_([0-9a-f]{64})$/.exec(code ?? "");
  if (!m || m[0] !== code) throw new Stop("That is not a damage code. Copy it whole from the damage run.");
  const [damaged, backup] = [expand(m[1]), expand(m[2])];
  const started = readTime(restoreStartedAt);
  if (started === null || started > Date.now() || started < damaged) {
    throw new Stop("The restore start must be a time with its zone, after the damage and not in the future, such as 2026-12-27T11:00:00+05:30.");
  }
  const { baseline, damagedAt } = needMark(db);
  const checks = [];
  const check = (id, what, ok, detail) => checks.push({ id, what, ok, detail });
  const done = () => ({ ok: checks.every((c) => c.ok), checks });

  const DATA = "Every table is back";
  if (damagedAt) { check("D1", DATA, false, "This is still the damaged database: the restore hasn't happened."); return done(); }
  if (!baseline) { check("D1", DATA, false, "The backup is from before the baseline, so it can't be compared."); return done(); }

  const now = snapshot(db);
  const tables = differences(baseline.lines, now.lines, "table ");
  const intact = digest(baseline) === m[3] && backup >= Math.floor(Date.parse(baseline.takenAt) / 1000) * 1000;
  check("D1", DATA, intact && !tables.length,
    !intact ? "The baseline in this database is not the one the damage run saw." : tables.length ? `Different: ${list(tables)}` : `${now.lines.filter((l) => l.startsWith("table ")).length} tables equal the baseline`);

  const people = differences(baseline.lines, now.lines, "sign-in ");
  check("D2", "Sign-in users, authenticators and the mailer's secret are back", !people.length, people.length ? `Different: ${list(people)}` : "Equal to the baseline");

  const schema = differences(baseline.lines, now.lines, "schema ");
  check("D3", "Schema, permissions and policies are back", !schema.length, schema.length ? `Different: ${list(schema)}` : "0 differences");

  const problems = [];
  const values = (lines) => new Map(lines.map((l) => [l.split(" ")[0], Number(l.split(" ")[1])]));
  const was = values(baseline.sequences);
  for (const [name, value] of values(now.sequences)) {
    const ahead = value - (was.get(name) ?? 0);
    if (ahead < 0) problems.push(`${name} is ${-ahead} behind`);
    else if (ahead > SEQUENCE_SKIP) problems.push(`${name} is ${ahead} ahead`);
  }
  // Both trials are rolled back. Sequences don't roll back, so they are set back by hand.
  const trial = read(db, `${TRIALS}
    begin;
    select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = 'restore-staff-a@example.test'), 'aal', 'aal2')::text, true) \\g /dev/null
    select set_config('rt.last', coalesce((select max(ref) from public.leads), ''), true) \\g /dev/null
    select set_config('rt.history', (pg_temp.refused(null, 'update public.audit_events set reason = ''x''') and pg_temp.refused(null, 'delete from public.audit_events')
      and pg_temp.refused(null, 'update public.lead_activities set note = ''x''') and pg_temp.refused(null, 'delete from public.lead_activities'))::text, true) \\g /dev/null
    select set_config('rt.browser', (pg_temp.refused('authenticated', 'update public.leads set notes = ''x''') and pg_temp.refused('authenticated', 'delete from public.leads')
      and pg_temp.refused('anon', 'select 1 from public.leads'))::text, true) \\g /dev/null
    select set_config('rt.next', pg_temp.new_lead(), true) \\g /dev/null
    select json_build_object('history', current_setting('rt.history'), 'browser', current_setting('rt.browser'),
      'last', current_setting('rt.last'), 'next', current_setting('rt.next'));
    rollback;`);
  if (trial.history !== "true") problems.push("the audit log or lead history can be edited");
  if (trial.browser !== "true") problems.push("a browser role can read or write leads directly");
  if (!(trial.next > trial.last)) problems.push("a new lead does not get a new reference");
  const altered = read(db, `${SNAPSHOT}
    begin;
    update public.leads set notes = notes || ' altered' where id = (select id from public.leads order by id limit 1);
    select json_agg(s) from pg_temp.snapshot() s;
    rollback;`);
  run(db, now.sequences.map((l) => { const [name, value] = l.split(" "); return `select setval('public.${name}', ${Math.max(Number(value), 1)}, ${value !== "0"});`; }).join("\n"));
  check("D4", "History can't be edited, browsers can't write, and references continue", !problems.length, problems.length ? problems.join("; ") : "All refused; the next reference is new");

  let jobs = readJobs(db);
  for (const until = Date.now() + waitMs; !(Date.parse(jobs.lastBeat) > started) && Date.now() < until; jobs = readJobs(db)) await new Promise((r) => setTimeout(r, pollMs));
  const stuck = [];
  if (!(Date.parse(jobs.lastBeat) > started)) stuck.push("a scheduled job has not run since the restore");
  if (!jobs.emailJob) stuck.push("the email job is not scheduled");
  if (jobs.emails) stuck.push(`${jobs.emails} email record(s) that aren't "skipped"`);
  if (jobs.calls) stuck.push(`${jobs.calls} outgoing call(s), waiting or sent`);
  check("D5", "Scheduled jobs restarted, and no email was sent", !stuck.length, stuck.length ? stuck.join("; ") : "Jobs run again; no email, no outgoing call");

  const seen = differences(now.lines.filter((l) => !l.startsWith("schema ")), altered, "").join(", ");
  check("D6", "The comparison notices one altered row", seen === "audit_events, leads", `Noticed: ${seen || "nothing"}`);

  const hours = (ms) => (ms / HOUR).toFixed(1);
  const [age, taken] = [damaged - backup, Date.now() - started];
  check("D7", "Within 24 hours of data and 8 hours of time", age >= 0 && age <= 24 * HOUR && taken <= 8 * HOUR,
    `Backup ${hours(age)} hours old at the damage; ${hours(taken)} hours from the start of the restore to this check`);
  return done();
}
