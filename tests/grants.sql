-- 00b (spec FR-1, FR-2, AC-1): what the API roles may do in public. Runs after leads.sql (same users). Run: ./tests/run.sh
-- Statement-isolated: no file-wide transaction, and every `set role service_role` has its own `reset role`,
-- so with ON_ERROR_STOP off one red check never aborts the checks after it. Work done as service_role
-- records its outcome with set_config (pg_catalog); the _t check then runs as postgres, because
-- service_role may not execute _t.
-- ON_ERROR_STOP is not set here: run.sh passes -v ON_ERROR_STOP=1, and the G1 proof run passes 0 to list every red.
\set QUIET 1
\pset tuples_only on
\o /dev/null

-- ── 0. The dev failure (regression run 47472725995): service_role reads staff_users ──
set role service_role;
select set_config('gt.c0', count(*)::text, false) from public.staff_users;
reset role;
select _t(coalesce(current_setting('gt.c0', true), '') ~ '^\d+$', 'service_role can read staff_users');

-- ── 1. service_role's relation privileges are exactly the 15 of FR-1 ──────
with have as (
  select c.relname || '.' || a.privilege_type as p
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') and a.grantee = 'service_role'::regrole),
want(p) as (values
  ('settings.SELECT'), ('settings.UPDATE'),
  ('locations.SELECT'),
  ('staff_users.SELECT'), ('staff_users.UPDATE'),
  ('staff_invites.SELECT'), ('staff_invites.INSERT'), ('staff_invites.UPDATE'),
  ('staff_user_locations.SELECT'), ('staff_user_locations.INSERT'), ('staff_user_locations.DELETE'),
  ('leads.SELECT'), ('lead_activities.SELECT'), ('tariffs.SELECT'), ('audit_events.SELECT')),
d as (
  select (select string_agg(p, ', ' order by p) from (select p from have except select p from want) x) as extra,
         (select string_agg(p, ', ' order by p) from (select p from want except select p from have) y) as missing)
select _t(extra is null and missing is null,
          'service_role table privileges are exactly the 15 of FR-1'
          || case when extra is null and missing is null then ''
                  else ' (extra: ' || coalesce(extra, 'none') || '; missing: ' || coalesce(missing, 'none') || ')' end)
from d;

-- ── 2. service_role uses no sequence ──────────────────────────────────────
with found as (
  select string_agg(c.relname || '.' || a.privilege_type, ', ' order by c.relname, a.privilege_type) as s
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) a
  where n.nspname = 'public' and c.relkind = 'S' and a.grantee = 'service_role'::regrole)
select _t(s is null, 'service_role has no privilege on any sequence in public'
                     || case when s is null then '' else ' (found: ' || s || ')' end)
from found;

-- ── 3. service_role executes exactly the two invite functions, the mailer's two (06b) and the files function's six (16) (direct grants) ──
with have as (
  select p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as f
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  where n.nspname = 'public' and a.grantee = 'service_role'::regrole and a.privilege_type = 'EXECUTE'),
want(f) as (values ('apply_staff_invite(uuid, text)'), ('apply_invite_for_existing(text)'),
  ('claim_emails(text, integer)'), ('finish_email(text, uuid, text, text, text)'),
  ('check_files_secret(text)'), ('document_work(uuid)'), ('document_moved(uuid, text, jsonb)'), ('documents_to_do(integer)'),
  ('documents_accepted(uuid, integer)'), ('documents_checked(jsonb)')),
d as (
  select (select string_agg(f, ', ' order by f) from (select f from have except select f from want) x) as extra,
         (select string_agg(f, ', ' order by f) from (select f from want except select f from have) y) as missing)
select _t(extra is null and missing is null,
          'service_role can execute exactly apply_staff_invite, apply_invite_for_existing, claim_emails, finish_email and the files function''s six in public'
          || case when extra is null and missing is null then ''
                  else ' (extra: ' || coalesce(extra, 'none') || '; missing: ' || coalesce(missing, 'none') || ')' end)
from d;

-- ── 4. anon has nothing; authenticated only reads relations ───────────────
with found as (
  select string_agg(c.relname || '.' || a.privilege_type, ', ' order by c.relname, a.privilege_type) as s
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl, acldefault(case when c.relkind = 'S' then 's'::"char" else 'r'::"char" end, c.relowner))) a
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') and a.grantee = 'anon'::regrole)
select _t(s is null, 'anon has no privilege on any relation or sequence in public'
                     || case when s is null then '' else ' (found: ' || s || ')' end)
from found;

with found as (
  select string_agg(c.relname || '.' || a.privilege_type, ', ' order by c.relname, a.privilege_type) as s
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl, acldefault(case when c.relkind = 'S' then 's'::"char" else 'r'::"char" end, c.relowner))) a
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') and a.grantee = 'authenticated'::regrole
    and not (c.relkind <> 'S' and a.privilege_type = 'SELECT'))
select _t(s is null, 'authenticated has only SELECT on relations and nothing on sequences in public'
                     || case when s is null then '' else ' (found: ' || s || ')' end)
from found;

-- ── 5. Objects postgres creates in public from now on start with no API access ──
with found as (
  select string_agg(d.defaclobjtype::text || ' ' || a.grantee::regrole::text || ' ' || a.privilege_type, ', '
                    order by d.defaclobjtype::text, a.grantee::regrole::text, a.privilege_type) as s
  from pg_default_acl d
  cross join lateral aclexplode(d.defaclacl) a
  where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace
    and a.grantee in ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole))
select _t(s is null, 'the postgres default privileges in public grant nothing to anon, authenticated or service_role'
                     || case when s is null then '' else ' (found: ' || s || ')' end)
from found;

-- ── 6a. service_role updates a staff_users row; the audit trigger still records it, with no actor ──
-- updated_at changes the row: audit_row() writes nothing for an update that changes nothing.
select set_config('gt.w6a', coalesce(max(id), 0)::text, false) from public.audit_events;
set role service_role;
with u as (update public.staff_users set updated_at = now() where email = 'rajak@pulsebay.in' returning 1)
select set_config('gt.n6a', count(*)::text, false) from u;
reset role;
select _t(coalesce(current_setting('gt.n6a', true), '') = '1'
          and exists (select 1 from public.audit_events
                      where id > current_setting('gt.w6a')::bigint and entity = 'staff_users' and action = 'update'
                        and entity_id = (select user_id::text from public.staff_users where email = 'rajak@pulsebay.in')
                        and actor is null),
          'service_role can update a staff_users row, and the audit log records it with no actor');

-- ── 6b. Writes FR-1 does not grant stay refused by privileges, not only by triggers (characterization) ──
-- Each block ends by raising 'not refused', so a statement that gets through is always rolled back.
set role service_role;
do $$ begin
  delete from public.tariffs where id = (select id from public.tariffs order by id limit 1);
  raise exception 'not refused';
exception when others then perform set_config('gt.e6b1', sqlerrm, false);
end $$;
reset role;
select _t(coalesce(current_setting('gt.e6b1', true), '') like 'permission denied for table %',
          'service_role still cannot delete tariffs (stays refused)'
          || case when coalesce(current_setting('gt.e6b1', true), '') like 'permission denied for table %' then ''
                  else ' (got: ' || coalesce(nullif(current_setting('gt.e6b1', true), ''), 'nothing') || ')' end);

set role service_role;
do $$ begin
  update public.audit_events set reason = reason where id = (select min(id) from public.audit_events);
  raise exception 'not refused';
exception when others then perform set_config('gt.e6b2', sqlerrm, false);
end $$;
reset role;
select _t(coalesce(current_setting('gt.e6b2', true), '') like 'permission denied for table %',
          'service_role still cannot change the audit log (stays refused)'
          || case when coalesce(current_setting('gt.e6b2', true), '') like 'permission denied for table %' then ''
                  else ' (got: ' || coalesce(nullif(current_setting('gt.e6b2', true), ''), 'nothing') || ')' end);

set role service_role;
do $$ begin
  insert into public.leads (contact_name, source, next_followup) values ('Grants Check Person', 'website', current_date + 1);
  raise exception 'not refused';
exception when others then perform set_config('gt.e6b3', sqlerrm, false);
end $$;
reset role;
select _t(coalesce(current_setting('gt.e6b3', true), '') like 'permission denied for table %',
          'service_role still cannot insert leads (stays refused)'
          || case when coalesce(current_setting('gt.e6b3', true), '') like 'permission denied for table %' then ''
                  else ' (got: ' || coalesce(nullif(current_setting('gt.e6b3', true), ''), 'nothing') || ')' end);
