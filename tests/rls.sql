-- 00b (spec FR-11, AC-9): who sees what through RLS, the policy form, and the lead-page plan. Runs after grants.sql. Run: ./tests/run.sh
-- Everything this file writes is made-up (@example.test, "E2E ..." names) and is rolled back at the end:
-- the whole file is one transaction that ends in `rollback`, and psql's ON_ERROR_ROLLBACK wraps every
-- statement in its own savepoint, so with ON_ERROR_STOP off one red check never aborts the checks after it.
-- Every `set role authenticated` has its own `reset role`. Persona results travel back to postgres with
-- set_config. ON_ERROR_STOP is not set here: run.sh passes -v ON_ERROR_STOP=1 (the run stops at the
-- first red, and the open transaction rolls back when psql exits); a proof run may pass 0 to see every red.
-- The write side (authenticated holds no insert, update or delete on any public table) is checked in
-- grants.sql, check 4, and is not repeated here.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

begin;

-- ── 0. Made-up personas and one row in every relation the matrix reads ────────────────
-- Nobody here is on the bootstrap list or holds an open invite, so auth.users inserts make no
-- staff_users rows; the staff_users rows are written directly as postgres.
insert into public.locations (code, name) values ('RLSX', 'E2E RLS Centre');
insert into auth.users (email) values
  ('rls-super@example.test'), ('rls-staff@example.test'), ('rls-landlord@example.test'),
  ('rls-disabled@example.test'), ('rls-unknown@example.test');
insert into public.staff_users (user_id, email, full_name, role, status)
select u.id, u.email, v.full_name, v.role::public.staff_role, v.status::public.user_status
  from auth.users u
  join (values ('rls-super@example.test',    'E2E RLS Super',    'super_admin', 'active'),
               ('rls-staff@example.test',    'E2E RLS Staff',    'staff',       'active'),
               ('rls-landlord@example.test', 'E2E RLS Landlord', 'landlord',    'active'),
               ('rls-disabled@example.test', 'E2E RLS Disabled', 'staff',       'disabled')) v(email, full_name, role, status)
    on v.email = u.email;
insert into public.staff_user_locations (user_id, location_id)
select s.user_id, l.id from public.staff_users s, public.locations l
 where s.email in ('rls-landlord@example.test', 'rls-disabled@example.test') and l.code = 'RLSX';
insert into public.staff_invites (email, full_name, role, invited_by)
select 'rls-invitee@example.test', 'E2E RLS Invitee', 'staff', user_id from public.staff_users where email = 'rls-super@example.test';
insert into public.business_events (type, data) values ('E2E_RLS_CHECK', '{}');
insert into public.holidays (day, name) values ('2031-01-01', 'E2E RLS Holiday');
insert into public.leads (contact_name, company, email, source, owner_id, next_followup)
select 'E2E RLS Contact', 'E2E RLS Co', 'rls-lead@example.test', 'website', user_id, public.today_ist() + 1
  from public.staff_users where email = 'rls-staff@example.test';
insert into public.lead_activities (lead_id, kind, outcome, note)
select id, 'call', 'no_answer', 'E2E RLS activity' from public.leads where email = 'rls-lead@example.test';
insert into public.email_outbox (kind, key, for_day, user_id, to_email, status, reason, finished_at)
select 'daily_digest', 'e2e-rls', public.today_ist(), user_id, email, 'skipped', 'test_address', now() from public.staff_users where email = 'rls-staff@example.test';
-- 06c: a sent proposal version, for proposal_email_state
with p as (insert into public.proposals (lead_id, created_by)
           select l.id, l.owner_id from public.leads l where l.email = 'rls-lead@example.test' returning id, created_by)
insert into public.proposal_versions (proposal_id, version_no, created_by, frozen_at, sent_at, sent_by, sent_on, valid_until, followup_days)
select id, 1, created_by, now(), now(), created_by, public.today_ist(), public.today_ist() + 30, '{2,5}' from p;
-- 06c: staff see the records of proposal emails, and no other kind
insert into public.email_outbox (kind, key, about_id, for_day, user_id, to_email, status, reason, finished_at)
select 'proposal', 'e2e-rls-proposal', gen_random_uuid(), public.today_ist(), user_id, 'rls-lead@example.test', 'skipped', 'test_address', now()
  from public.staff_users where email = 'rls-super@example.test';
insert into public.short_term_enquiries (name, email, note) values ('E2E RLS Enquirer', 'rls-enquiry@example.test', 'E2E RLS enquiry');

-- 14: a customer with one row in each of its tables
with c as (insert into public.customers (name, owner_id, source_lead_id) select 'E2E RLS Customer', owner_id, id from public.leads where email = 'rls-lead@example.test' returning id, source_lead_id),
l as (insert into public.customer_locations (customer_id, location_id) select c.id, x.id from c, public.locations x where x.code = 'RLSX'),
e as (insert into public.legal_entities (customer_id, is_main) select id, true from c),
p as (insert into public.customer_contacts (customer_id, name, roles) select id, 'E2E RLS Person', '{spoc}' from c)
insert into public.lead_customers (lead_id, customer_id, how) select source_lead_id, id, 'won_new' from c;
-- 16: a document, and one opening of it
with e as (select x.id, x.customer_id from public.legal_entities x join public.customers c on c.id = x.customer_id where c.name = 'E2E RLS Customer'),
i as (select gen_random_uuid() as id),
d as (insert into public.documents (id, series_id, customer_id, entity_id, kind, version_no, file_name, content_type, size_bytes, created_by)
      select i.id, i.id, e.customer_id, e.id, 'gst', 1, 'E2E RLS.pdf', 'application/pdf', 10, s.user_id from e, i, public.staff_users s where s.email = 'rls-staff@example.test' returning id, created_by)
insert into public.document_access (document_id, person_id, purpose, result) select id, created_by, 'audit', 'not_a_verifier' from d;
-- 17: one row in each onboarding table (the first policy came with the migration)
with x as (select c.id, e.id as entity_id, s.user_id from public.customers c join public.legal_entities e on e.customer_id = c.id, public.staff_users s where c.name = 'E2E RLS Customer' and s.email = 'rls-staff@example.test'),
v as (insert into public.customer_verifications (customer_id, verified_by, policy_version, items) select id, user_id, (select max(version) from public.onboarding_policies), '[]' from x),
m as (insert into public.checklist_marks (customer_id, entity_id, item, mark, reason, created_by) select id, entity_id, 'reference', 'asked_for', 'E2E', user_id from x),
k as (insert into public.kyc_exceptions (customer_id, entity_id, item, reason, responsible_id, due_on, approval_id) select id, entity_id, 'gst', 'E2E', user_id, public.today_ist(), gen_random_uuid() from x),
r as (insert into public.customer_references (customer_id, name, relation, mobile, created_by) select id, 'E2E RLS Reference', 'Friend', '9000000001', user_id from x)
insert into public.customer_onboarding_facts (customer_id, registration_desk) select id, false from x;

-- Row counts of every matrix relation as the caller sees them (security invoker: RLS applies to
-- the caller). The RLS tables, then the security_invoker views.
create function public._rls_counts() returns jsonb language plpgsql as $$
declare r text; out jsonb := '{}';
begin
  foreach r in array array['settings','locations','staff_users','staff_user_locations','staff_invites',
                           'audit_events','business_events',
                           'operating_entities','location_billing_models','landlords','landlord_locations',
                           'services','tariffs','ref_items','aggregators','holidays',
                           'leads','lead_activities','short_term_enquiries','email_outbox',
                           'customers','customer_locations','legal_entities','customer_contacts','lead_customers','documents','document_access',
                           'onboarding_policies','customer_verifications','checklist_marks','kyc_exceptions','customer_references','customer_onboarding_facts',
                           'lead_overview','current_tariffs','current_billing_models',
                           'action_items','action_summary','lead_first_contact','proposal_email_state',
                           'customer_overview','document_overview','customer_checklist','customer_onboarding'] loop
    execute format('select jsonb_set($1, array[%L], to_jsonb((select count(*) from public.%I)))', r, r) into out using out;
  end loop;
  return out;
end $$;
grant execute on function public._rls_counts() to authenticated;

-- What each persona must see, from the rules (FR-11 tests first, item 1), counted as postgres (RLS bypassed).
create temp table rls_expect (persona text, ord int, rel text, expected bigint, rule text, primary key (persona, rel));
create temp table rls_all as select key as rel, value::bigint as n from jsonb_each_text(public._rls_counts());
insert into rls_expect
select p.persona, p.ord, a.rel,
       case
         when p.persona = 'aal2 super admin' then a.n
         when p.persona = 'aal2 staff' and a.rel = 'email_outbox' then (select count(*) from public.email_outbox where kind = 'proposal')
         when p.persona = 'aal2 staff' then case when a.rel in ('staff_invites', 'audit_events', 'document_access') then 0 else a.n end
         when p.persona in ('aal2 landlord', 'aal2 disabled staff') and a.rel = 'staff_users' then
           (select count(*) from public.staff_users where email = p.email)
         when p.persona in ('aal2 landlord', 'aal2 disabled staff') and a.rel = 'staff_user_locations' then
           (select count(*) from public.staff_user_locations x join public.staff_users s using (user_id) where s.email = p.email)
         when p.persona = 'aal2 landlord' and a.rel = 'locations' then
           (select count(*) from public.locations where id in (select x.location_id from public.staff_user_locations x
                                                                 join public.staff_users s using (user_id) where s.email = p.email))
         else 0 end,
       case
         when p.persona = 'aal2 super admin' then 'every row'
         when p.persona = 'aal2 staff' and a.rel = 'email_outbox' then 'only proposal rows'
         when p.persona = 'aal2 staff' then case when a.rel in ('staff_invites', 'audit_events', 'document_access') then 'no row' else 'every row' end
         when p.persona in ('aal2 landlord', 'aal2 disabled staff') and a.rel in ('staff_users', 'staff_user_locations') then 'only its own rows'
         when p.persona = 'aal2 landlord' and a.rel = 'locations' then 'only its linked rows'
         else 'no row' end
  from rls_all a
 cross join (values ('no claims', 1, null), ('aal1 staff', 2, 'rls-staff@example.test'),
                    ('aal2 super admin', 3, 'rls-super@example.test'), ('aal2 staff', 4, 'rls-staff@example.test'),
                    ('aal2 landlord', 5, 'rls-landlord@example.test'), ('aal2 disabled staff', 6, 'rls-disabled@example.test'),
                    ('aal2 user with no staff account', 7, 'rls-unknown@example.test')) p(persona, ord, email);

-- Compares one persona's counts (from set_config) with rls_expect: an `ok` line per matching relation,
-- then one FAIL naming every relation that differs.
create function public._rls_check(p_persona text) returns void language plpgsql as $$
declare e record; got jsonb := nullif(current_setting('rls.got', true), '')::jsonb; bad text := '';
begin
  if got is null then raise exception 'FAIL: who sees what: % (no counts were recorded)', p_persona; end if;
  for e in select * from rls_expect where persona = p_persona order by rel loop
    if (got ->> e.rel)::bigint is not distinct from e.expected then
      raise notice 'ok  who sees what: % sees % in %', p_persona, e.rule, e.rel;
    else
      bad := bad || format('; %s: expected %s (%s), got %s', e.rel, e.expected, e.rule, coalesce(got ->> e.rel, 'nothing'));
    end if;
  end loop;
  perform set_config('rls.got', '', false);
  if bad <> '' then raise exception '%', 'FAIL: who sees what: ' || p_persona || bad; end if;
end $$;

-- ── 1. Who sees what (characterization: green before FR-11's migration and unchanged after) ──
select _t(not exists (select 1 from rls_all where n = 0) and (select count(*) from rls_all) = 44
          and (select bool_and(expected > 0) from rls_expect
                where persona in ('aal2 landlord', 'aal2 disabled staff') and rule <> 'no row'),
          'who sees what: all 44 relations hold rows, and the landlord and the disabled staff member each own rows to see'
          || coalesce(' (empty: ' || (select string_agg(rel, ', ' order by rel) from rls_all where n = 0) || ')', ''));

select set_config('request.jwt.claims', '', false);
set role authenticated;
select set_config('rls.got', public._rls_counts()::text, false);
reset role;
select _rls_check('no claims');

select _as('rls-staff@example.test', 'aal1');
set role authenticated;
select set_config('rls.got', public._rls_counts()::text, false);
reset role;
select _rls_check('aal1 staff');

select _as('rls-super@example.test', 'aal2');
set role authenticated;
select set_config('rls.got', public._rls_counts()::text, false);
reset role;
select _rls_check('aal2 super admin');

select _as('rls-staff@example.test', 'aal2');
set role authenticated;
select set_config('rls.got', public._rls_counts()::text, false);
reset role;
select _rls_check('aal2 staff');

select _as('rls-landlord@example.test', 'aal2');
set role authenticated;
select set_config('rls.got', public._rls_counts()::text, false);
reset role;
select _rls_check('aal2 landlord');

select _as('rls-disabled@example.test', 'aal2');
set role authenticated;
select set_config('rls.got', public._rls_counts()::text, false);
reset role;
select _rls_check('aal2 disabled staff');

select _as('rls-unknown@example.test', 'aal2');
set role authenticated;
select set_config('rls.got', public._rls_counts()::text, false);
reset role;
select _rls_check('aal2 user with no staff account');
select set_config('request.jwt.claims', '', false);

-- The policy set: exactly the 38 of FR-11 plus the 2 of 04 FR-1, the 6 of 05 FR-1, the 2 of 06b, the 1 of 06c the 10 of 14, the 5 of 16 and the 12 of 17, same name, table, command, kind and roles, and no WITH CHECK.
with t(rel, grp) as (values
  ('settings', 'f'), ('locations', 'f'), ('staff_users', 'f'), ('staff_user_locations', 'f'), ('staff_invites', 'f'),
  ('audit_events', 'f'), ('business_events', 'f'), ('email_outbox', 'f'), ('document_files', 'f'), ('document_access', 'f'),
  ('operating_entities', 's'), ('location_billing_models', 's'), ('landlords', 's'), ('landlord_locations', 's'),
  ('services', 's'), ('tariffs', 's'), ('ref_items', 's'), ('aggregators', 's'), ('holidays', 's'),
  ('leads', 's'), ('lead_activities', 's'), ('short_term_enquiries', 's'),
  ('approval_requests', 's'),
  ('proposals', 's'), ('proposal_versions', 's'), ('proposal_lines', 's'),
  ('customers', 's'), ('customer_locations', 's'), ('legal_entities', 's'), ('customer_contacts', 's'), ('lead_customers', 's'), ('documents', 's'),
  ('onboarding_policies', 's'), ('customer_verifications', 's'), ('checklist_marks', 's'), ('kyc_exceptions', 's'), ('customer_references', 's'), ('customer_onboarding_facts', 's')),
want as (
  select rel || '.require_aal2 RESTRICTIVE ALL {authenticated}' as p from t
  union all select rel || '.staff_read PERMISSIVE SELECT {authenticated}' from t where grp = 's'
  union all select x || ' PERMISSIVE SELECT {authenticated}' from unnest(array[
    'settings.settings_read', 'business_events.business_events_read', 'staff_invites.staff_invites_read',
    'audit_events.audit_events_read', 'staff_users.staff_users_read', 'staff_user_locations.staff_user_locations_read',
    'locations.locations_read', 'email_outbox.email_outbox_read', 'email_outbox.email_outbox_proposals_read', 'document_access.super_read']) x),
have as (
  select tablename || '.' || policyname || ' ' || permissive || ' ' || cmd || ' ' || roles::text
         || case when with_check is null then '' else ' WITH CHECK' end as p
    from pg_policies where schemaname = 'public'),
d as (
  select (select string_agg(p, ', ' order by p) from (select p from have except select p from want) x) as extra,
         (select string_agg(p, ', ' order by p) from (select p from want except select p from have) y) as missing,
         (select count(*) from want) as n)
select _t(extra is null and missing is null and n = 76,
          'public holds exactly the 76 policies of 00b FR-11, 04 FR-1, 05 FR-1, 06b, 06c, 14, 16 and 17 (name, table, command, kind, roles; no WITH CHECK)'
          || case when extra is null and missing is null then ''
                  else ' (extra: ' || coalesce(extra, 'none') || '; missing: ' || coalesce(missing, 'none') || ')' end)
from d;

-- ── 2. Policy form: every helper call sits in a scalar sub-select, so it runs once per statement ──
-- pg_get_expr prints the wrapped form as `( SELECT [schema.]fn() AS fn)`. Strip those, then any call of
-- is_aal2, is_staff, is_super, is_landlord, my_role or uid still left is a bare, per-row call. Column-taking
-- helpers such as can_see_location(id) are not in the list. Covers every public policy, including later tables.
with p as (
  select tablename || '.' || policyname as name,
         regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                        '\(\s*SELECT\s+(public\.|auth\.)?(is_aal2|is_staff|is_super|is_landlord|my_role|uid)\(\)\s+AS\s+\2\)',
                        '', 'g') as rest
    from pg_policies where schemaname = 'public'),
d as (
  select count(*) as n,
         count(*) filter (where rest !~ '\m(is_aal2|is_staff|is_super|is_landlord|my_role|uid)\s*\(') as k,
         string_agg(name, ', ' order by name) filter (where rest ~ '\m(is_aal2|is_staff|is_super|is_landlord|my_role|uid)\s*\(') as bare
    from p)
select _t(k = n and n > 0,
          format('every public policy calls is_aal2, is_staff, is_super, is_landlord, my_role and auth.uid only as (select ...): %s of %s', k, n)
          || coalesce(' (bare: ' || bare || ')', ''))
from d;

-- ── 3. Lead-page plan: lead_overview's act aggregate runs once, not once per lead ─────────────
-- 2,018 leads in all (the D4 shape: one call/no_answer activity each). Made-up names and .test addresses.
insert into public.leads (contact_name, company, email, source, owner_id, next_followup)
select format('E2E Plan Contact %s', lpad(g::text, 4, '0')), format('E2E Plan Co %s', lpad(g::text, 4, '0')),
       format('plan-%s@example.test', lpad(g::text, 4, '0')), 'website', s.user_id, public.today_ist() + (g % 30)
  from public.staff_users s, generate_series(1, 2018 - (select count(*)::int from public.leads)) g
 where s.email = 'rls-staff@example.test';
insert into public.lead_activities (lead_id, kind, outcome, note, at)
select id, 'call', 'no_answer', 'E2E plan activity', now() - interval '1 day'
  from public.leads where email like 'plan-%@example.test';
analyze public.leads, public.lead_activities;

select _as('rls-staff@example.test', 'aal2');
set role authenticated;
do $$ declare j json; begin
  execute 'explain (analyze, format json) select * from public.lead_overview '
       || 'order by next_followup asc nulls last, id asc offset 0 limit 1000' into j;
  perform set_config('rls.plan', j::text, false);
end $$;
reset role;
select set_config('request.jwt.claims', '', false);

select _t((select count(*) from public.leads) = 2018
          and (nullif(current_setting('rls.plan', true), '')::jsonb -> 0 -> 'Plan' ->> 'Actual Rows')::bigint = 1000,
          'lead page plan: aal2 staff reads a full first page of 1000 out of 2018 leads'
          || case when (select count(*) from public.leads) = 2018
                   and (nullif(current_setting('rls.plan', true), '')::jsonb -> 0 -> 'Plan' ->> 'Actual Rows')::bigint = 1000 then ''
                  else format(' (leads: %s; page rows: %s)', (select count(*) from public.leads),
                              coalesce(nullif(current_setting('rls.plan', true), '')::jsonb -> 0 -> 'Plan' ->> 'Actual Rows', 'no plan')) end);

-- The act aggregate is the Aggregate node over lead_activities that is not inside a SubPlan. The two
-- unanswered_attempts sub-selects are SubPlans that run once per lead by design and are left out.
with recursive n(node, in_sub) as (
  select nullif(current_setting('rls.plan', true), '')::jsonb -> 0 -> 'Plan', false
  union all
  select c, n.in_sub or c ->> 'Parent Relationship' = 'SubPlan'
    from n cross join lateral jsonb_array_elements(coalesce(n.node -> 'Plans', '[]')) c),
act as (
  select (node ->> 'Actual Loops')::bigint as loops
    from n
   where not in_sub and node ->> 'Node Type' = 'Aggregate'
     and jsonb_path_exists(node, 'strict $.**."Relation Name" ? (@ == "lead_activities")')),
d as (select count(*) as nodes, string_agg(loops::text, ', ') as loops, bool_and(loops = 1) as once from act)
select _t(nodes = 1 and once,
          'lead page plan: the act aggregate over lead_activities runs once per statement (Actual Loops = 1)'
          || case when nodes = 1 and once then ''
                  else format(' (got %s act aggregate node(s), loops: %s; leads: %s)', nodes, coalesce(loops, 'none'),
                              (select count(*) from public.leads)) end)
from d;

rollback;
