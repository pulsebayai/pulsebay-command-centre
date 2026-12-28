-- 04 (spec FR-1; AC-1 to AC-14, AC-16, AC-22): the approvals queue in the database. Runs after rls.sql. Run: ./tests/run.sh
-- Written from the ACs (spec 04, Test strategy "Detail: DB checks"); nothing is copied from FR-1's proof run.
-- Everything here is made up: "E2E Approvals ..." names, @example.test addresses, no phone numbers.
-- §1–§11, §13 (except its setting and holiday changes), §14 and §22 are committed, so run.sh's migration
-- re-run at the end runs with approval rows present. §12, §16, §13's setting and holiday changes and its
-- statement-timeout check, and §8's closed-lead decisions (Stage 5) run inside begin … rollback. §8 also leaves
-- four waiting requests for tests/approvals-race.sh.
-- Every `set role authenticated` has its own `reset role`; results travel back to postgres with set_config.
-- `ok` lines are fixed strings: exact copy is compared inside each check, and only a failure prints the
-- values (the other-super-admins text holds foundation.sql's @pulsebay.in users, which must never reach an
-- `ok` line, because run-sh/pass.txt is captured from a green run and scanned by fixture-hygiene).
-- ON_ERROR_STOP is not set here: run.sh passes -v ON_ERROR_STOP=1.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

-- ── 0. Made-up personas, a location and helpers ───────────────────────────────────────
-- Nobody here is on the bootstrap list or holds an open invite, so the auth.users inserts make no
-- staff_users rows; those are written directly as postgres.
insert into public.locations (code, name) values ('APRX', 'E2E Approvals Centre');
insert into auth.users (email) values
  ('ap-super-a@example.test'), ('ap-super-b@example.test'), ('ap-staff@example.test'), ('ap-staff-2@example.test'),
  ('ap-landlord@example.test'), ('ap-disabled@example.test'), ('ap-unknown@example.test');
insert into public.staff_users (user_id, email, full_name, role, status)
select u.id, u.email, v.full_name, v.role::public.staff_role, v.status::public.user_status
  from auth.users u
  join (values ('ap-super-a@example.test',  'E2E Approvals Super A',   'super_admin', 'active'),
               ('ap-super-b@example.test',  'E2E Approvals Super B',   'super_admin', 'active'),
               ('ap-staff@example.test',    'E2E Approvals Staff',     'staff',       'active'),
               ('ap-staff-2@example.test',  'E2E Approvals Staff Two', 'staff',       'active'),
               ('ap-landlord@example.test', 'E2E Approvals Landlord',  'landlord',    'active'),
               ('ap-disabled@example.test', 'E2E Approvals Disabled',  'staff',       'disabled')) v(email, full_name, role, status)
    on v.email = u.email;
insert into public.staff_user_locations (user_id, location_id)
select s.user_id, l.id from public.staff_users s, public.locations l
 where s.email = 'ap-landlord@example.test' and l.code = 'APRX';

-- Helpers. Anything that reads the 04 objects is plpgsql, so it is resolved when it runs, not when it is made.
create function public._ap_u(p_email text) returns uuid language sql stable as
  $$ select user_id from public.staff_users where email = p_email $$;
create function public._ap_k(p_key text) returns uuid language sql stable as
  $$ select nullif(current_setting('ap.' || p_key, true), '')::uuid $$;
-- India date and time as the spec's copy prints them ("2 Jan 2027", "3 Dec 2026, 4:10 pm")
create function public._ap_d(p date) returns text language sql immutable as $$ select to_char(p, 'FMDD Mon YYYY') $$;
create function public._ap_t(p timestamptz) returns text language sql stable as
  $$ select to_char(p at time zone 'Asia/Kolkata', 'FMDD Mon YYYY, FMHH12:MI am') $$;
-- The last date a lead may be extended to: today + close_or_extend_silent_days (read in §1)
create function public._ap_max() returns date language sql stable as
  $$ select public.today_ist() + current_setting('ap.silent')::int $$;

-- Exact comparison: the values are printed only when they differ
create function public._ap_is(p_got text, p_want text, p_label text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL: % (got: %; want: %)', p_label, coalesce(p_got, 'null'), coalesce(p_want, 'null');
  end if;
  raise notice 'ok  %', p_label;
end $$;

-- A made-up lead, created p_age ago, with a follow-up tomorrow
create function public._ap_lead(p_n int, p_owner text, p_age interval default interval '1 day') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.leads (contact_name, company, email, source, owner_id, next_followup, created_at)
  values (format('E2E Approvals Contact %s', p_n), 'E2E Approvals Co', format('ap-lead-%s@example.test', p_n), 'website',
          public._ap_u(p_owner), public.today_ist() + 1, now() - p_age)
  returning id into v;
  return v;
end $$;
-- p_n calls with one outcome, one second apart from p_at
create function public._ap_calls(p_lead uuid, p_n int, p_at timestamptz, p_outcome text default 'no_answer') returns void
language sql as $$
  insert into public.lead_activities (lead_id, kind, outcome, note, at)
  select p_lead, 'call', p_outcome, 'E2E Approvals call', p_at + make_interval(secs => g) from generate_series(1, p_n) g
$$;
create function public._ap_flag(p_lead uuid) returns boolean language sql stable as
  $$ select close_or_extend from public.lead_overview where id = p_lead $$;

-- A dated extension request written as the table owner (the check constraints still apply)
create function public._ap_dated(p_lead uuid, p_by text, p_at timestamptz, p_until date, p_decision text default null,
                                 p_decider text default null, p_decided_at timestamptz default null) returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into public.approval_requests (type, lead_id, target_type, target_id, extend_until, reason, requested_by, requested_at,
                                        decision, decision_reason, decided_by, decided_at)
  values ('lead_extension', p_lead, 'lead', p_lead, p_until, 'E2E Approvals dated request', public._ap_u(p_by), p_at,
          p_decision, case when p_decision is not null then 'E2E Approvals dated decision' end, public._ap_u(p_decider), p_decided_at)
  returning id into v;
  return v;
end $$;

-- Row counts that every refusal must leave unchanged (read as postgres, whoever calls)
create function public._ap_counts() returns text language plpgsql security definer set search_path = public as $$
begin
  return format('requests %s, activities %s, audit %s, events %s',
                (select count(*) from approval_requests), (select count(*) from lead_activities),
                (select count(*) from audit_events), (select count(*) from business_events));
end $$;

-- A coded refusal: the statement must fail with exactly this message and hint (null: no hint), and the four
-- row counts must be unchanged. Runs the statement as the caller (security invoker).
create function public._refused(p_sql text, p_msg text, p_hint text, p_label text) returns void language plpgsql as $$
declare v_before text := public._ap_counts(); v_after text; v_msg text; v_hint text; v_refused boolean := false;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_msg = message_text, v_hint = pg_exception_hint;
    v_refused := true;
  end;
  if not v_refused then raise exception 'FAIL (should have been refused): %', p_label; end if;
  v_after := public._ap_counts();
  if v_msg is distinct from p_msg or nullif(v_hint, '') is distinct from p_hint or v_after <> v_before then
    raise exception 'FAIL: % (message: %; want: %; hint: %; want: %; before: %; after: %)', p_label, v_msg, p_msg,
      coalesce(nullif(v_hint, ''), 'none'), coalesce(p_hint, 'none'), v_before, v_after;
  end if;
  raise notice 'ok  %', p_label;
end $$;

-- A direct write the named check constraint must refuse
create function public._ap_violates(p_sql text, p_constraint text, p_label text) returns void language plpgsql as $$
declare v_c text; v_refused boolean := false;
begin
  begin
    execute p_sql;
  exception when check_violation then
    get stacked diagnostics v_c = constraint_name;
    v_refused := true;
  end;
  if not v_refused then raise exception 'FAIL (should have been refused): %', p_label; end if;
  if v_c is distinct from p_constraint then raise exception 'FAIL: % (constraint: %; want: %)', p_label, v_c, p_constraint; end if;
  raise notice 'ok  %', p_label;
end $$;

-- What the caller sees in the three new relations (security invoker: RLS applies to the caller)
create function public._ap_seen() returns text language plpgsql as $$
begin
  return format('%s/%s/%s', (select count(*) from public.approval_requests), (select count(*) from public.approval_overview),
                (select count(*) from public.lead_extension_state));
end $$;

-- The latest India date d with exactly p_n working days after it, up to and including today
create function public._ap_back(p_n int) returns date language plpgsql stable as $$
declare d date := public.today_ist(); k int := 0;
begin
  while k < p_n loop
    if public.is_working_day(d) then k := k + 1; end if;
    d := d - 1;
  end loop;
  return d;
end $$;

grant execute on function public._ap_u(text), public._ap_k(text), public._ap_d(date), public._ap_t(timestamptz),
  public._ap_max(), public._ap_is(text, text, text), public._ap_counts(), public._refused(text, text, text, text),
  public._ap_seen() to authenticated;

select set_config('ap.silent', (select value #>> '{}' from public.settings where key = 'close_or_extend_silent_days'), false);
select _t(current_setting('ap.silent') ~ '^\d+$', 'approvals setup: the close-or-extend silent days setting is a whole number');

-- ── 1. Asking for more time (AC-1) ─────────────────────────────────────────────────────
select set_config('ap.ask', _ap_lead(1, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('ask'), 4, now() - interval '1 day');
select _t(_ap_flag(_ap_k('ask')), 'AC-1 setup: four unanswered calls flag the lead');

select _as('ap-staff-2@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_ask', public.request_lead_extension(_ap_k('ask'), public.today_ist() + 10,
                  '  E2E reason: they asked us to wait for their budget  '::text)::text, false);
reset role;

select _t((select count(*) = 1 from approval_requests where lead_id = _ap_k('ask')),
          'AC-1: a staff user who does not own the lead asks, and one request is made');
select _t((select ref ~ '^AP-\d{5}$' and type = 'lead_extension' and target_type = 'lead' and target_id = _ap_k('ask')
                  and target_version is null and terms = '{}'::jsonb and decision is null and decided_by is null
                  and requested_by = _ap_u('ap-staff-2@example.test') and extend_until = today_ist() + 10
                  and requested_at <= now() and requested_at > now() - interval '5 minutes'
             from approval_requests where id = _ap_k('r_ask')),
          'AC-1: the request is waiting, with an AP- ref, the requester, the time and the end date');
select _ap_is((select reason from approval_requests where id = _ap_k('r_ask')), 'E2E reason: they asked us to wait for their budget',
              'AC-1: the request keeps the reason, trimmed');
select _ap_is((select status from approval_overview where id = _ap_k('r_ask')), 'waiting', 'AC-1: approval_overview shows it as waiting');
select _ap_is((select string_agg(note, ' | ') from lead_activities where lead_id = _ap_k('ask') and kind = 'update'),
              'Asked for more time until ' || _ap_d(today_ist() + 10) || ': E2E reason: they asked us to wait for their budget',
              'AC-1: the lead history says "Asked for more time until {date}: {reason}"');
select _t((select by_user = _ap_u('ap-staff-2@example.test') from lead_activities where lead_id = _ap_k('ask') and kind = 'update'),
          'AC-1: the history note is by the person who asked');
select _t((select count(*) = 1 from audit_events where entity = 'approval_requests' and action = 'insert' and entity_id = _ap_k('r_ask')::text
             and reason = 'E2E reason: they asked us to wait for their budget' and actor = _ap_u('ap-staff-2@example.test')),
          'AC-1: the audit log has the insert, with the reason and the person who asked');
select _t((select count(*) = 1 from business_events where type = 'APPROVAL_REQUESTED' and record_type = 'approval_request'
             and record_id = _ap_k('r_ask') and actor = _ap_u('ap-staff-2@example.test')
             and data = jsonb_build_object('type', 'lead_extension', 'lead_id', _ap_k('ask'))),
          'AC-1: APPROVAL_REQUESTED is logged with the type and the lead');
select _t((select extension_waiting and not extension_active and extension_count = 0 and extended_until is null
             from lead_extension_state where lead_id = _ap_k('ask')),
          'AC-1: lead_extension_state says a request is waiting, with no extension yet');
select _t(_ap_flag(_ap_k('ask')), 'AC-1: the lead is still flagged while the request waits');

-- A super admin asks too, with a reason of exactly 10 characters (Q9) and the last allowed date
select set_config('ap.own', _ap_lead(2, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('own'), 4, now() - interval '1 day');
select _as('ap-super-a@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_own', public.request_lead_extension(_ap_k('own'), _ap_max(), 'Wait 2 wks')::text, false);
reset role;
select _t((select decision is null and requested_by = _ap_u('ap-super-a@example.test') and reason = 'Wait 2 wks' and extend_until = _ap_max()
             from approval_requests where id = _ap_k('r_own')),
          'AC-1: a super admin can ask, a 10-character reason is enough, and today + the silent days is allowed');

-- ── 2. Asking is refused, and nothing is written (AC-2, Q8) ──────────────────────────
select set_config('ap.won', _ap_lead(3, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('won'), 4, now() - interval '1 day');
select set_config('ap.lost', _ap_lead(4, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('lost'), 4, now() - interval '1 day');
select set_config('ap.calm', _ap_lead(5, 'ap-staff@example.test')::text, false);
select set_config('ap.open', _ap_lead(6, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('open'), 4, now() - interval '1 day');
select set_config('ap.active', _ap_lead(7, 'ap-staff@example.test', interval '5 days')::text, false);
select _ap_dated(_ap_k('active'), 'ap-staff@example.test', now() - interval '3 days', today_ist() + 5,
                 'approved', 'ap-super-b@example.test', now() - interval '2 days');
select _ap_calls(_ap_k('active'), 4, now() - interval '1 day');
select _t(_ap_flag(_ap_k('won')) and _ap_flag(_ap_k('lost')) and _ap_flag(_ap_k('open')) and not _ap_flag(_ap_k('calm')),
          'AC-2 setup: three leads are flagged and one is not');
select _t(not _ap_flag(_ap_k('active'))
          and (select unanswered_attempts = 4 from lead_overview where id = _ap_k('active')),
          'AC-2 setup: a lead with four unanswered calls after its approval is not flagged while the extension is active');

select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select mark_lead_won(_ap_k('won'), 'E2E won: two seats from next month');
select close_lead_lost(_ap_k('lost'), 'price_too_high', '', null);
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('won'), today_ist() + 5),
                'This lead was closed, so it can''t be extended.', 'lead_closed', 'AC-2: a won lead is refused (lead_closed), and nothing is written');
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('lost'), today_ist() + 5),
                'This lead was closed, so it can''t be extended.', 'lead_closed', 'AC-2: a lost lead is refused (lead_closed), and nothing is written');
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: a second ask on the same lead')$q$, _ap_k('ask'), today_ist() + 5),
                'E2E Approvals Staff Two already asked for more time on this lead. Withdraw that request first if it needs changing.',
                'approval_waiting_exists', 'AC-2: a second ask names the first requester (approval_waiting_exists), and nothing is written');
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('calm'), today_ist() + 5),
                'This lead isn''t flagged any more, so it doesn''t need more time.', 'lead_not_flagged',
                'AC-2: a lead that is not flagged is refused (lead_not_flagged), and nothing is written');
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('active'), today_ist() + 5),
                'This lead isn''t flagged any more, so it doesn''t need more time.', 'lead_not_flagged',
                'AC-2 (Q8): a lead whose extension is still active is refused (lead_not_flagged), and nothing is written');
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('open'), today_ist()),
                'Pick a date between tomorrow and ' || _ap_d(_ap_max()) || '.', 'date_out_of_range',
                'AC-2: today is refused (date_out_of_range, naming the last allowed date), and nothing is written');
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('open'), today_ist() - 1),
                'Pick a date between tomorrow and ' || _ap_d(_ap_max()) || '.', 'date_out_of_range',
                'AC-2: yesterday is refused (date_out_of_range), and nothing is written');
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('open'), _ap_max() + 1),
                'Pick a date between tomorrow and ' || _ap_d(_ap_max()) || '.', 'date_out_of_range',
                'AC-2: one day past today + the silent days is refused (date_out_of_range), and nothing is written');
select _refused(format($q$select public.request_lead_extension(%L, %L, '  Too short  ')$q$, _ap_k('open'), today_ist() + 5),
                'Add a reason of at least 10 characters to send.', null,
                'AC-2: a 9-character reason is refused, with no hint, and nothing is written');
reset role;

select _as('ap-landlord@example.test', 'aal2');
set role authenticated;
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('open'), today_ist() + 5),
                'Only the Pulsebay team can ask for more time.', null, 'AC-2: a landlord is refused, with no hint, and nothing is written');
reset role;
select _as('ap-disabled@example.test', 'aal2');
set role authenticated;
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('open'), today_ist() + 5),
                'Only the Pulsebay team can ask for more time.', null, 'AC-2: a disabled staff user is refused, with no hint, and nothing is written');
reset role;
select _as('ap-staff@example.test', 'aal1');
set role authenticated;
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('open'), today_ist() + 5),
                'Only the Pulsebay team can ask for more time.', null, 'AC-2: a staff user at aal1 is refused, with no hint, and nothing is written');
reset role;
select _as('ap-unknown@example.test', 'aal2');
set role authenticated;
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('open'), today_ist() + 5),
                'Only the Pulsebay team can ask for more time.', null,
                'AC-2: a user with no staff account is refused, with no hint, and nothing is written');
reset role;
select set_config('request.jwt.claims', '', false);
set role authenticated;
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: worth one more try')$q$, _ap_k('open'), today_ist() + 5),
                'Only the Pulsebay team can ask for more time.', null,
                'AC-2: a signed-out caller (no claims) is refused, with no hint, and nothing is written');
reset role;
select _t((select count(*) = 0 from approval_requests where lead_id in (_ap_k('won'), _ap_k('lost'), _ap_k('calm'), _ap_k('open'))),
          'AC-2: no request exists on any of the refused leads');

-- ── 3. Approve (AC-3) ──────────────────────────────────────────────────────────────────
select set_config('ap.ext', _ap_lead(8, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('ext'), 4, now() - interval '1 day');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_ext', public.request_lead_extension(_ap_k('ext'), today_ist() + 7, 'E2E reason: decision maker back next week')::text, false);
reset role;
select _ap_is((select extension_count::text from lead_extension_state where lead_id = _ap_k('ext')), '0',
              'AC-3: before the approval the lead has 0 extensions');
select set_config('ap.w', (select coalesce(max(id), 0) from audit_events)::text, false);

select _as('ap-super-b@example.test', 'fresh');
set role authenticated;
select public.decide_approval(_ap_k('r_ext'), 'approved', ' ok! ');
reset role;

select _t((select decision = 'approved' and decision_reason = 'ok!' and decided_by = _ap_u('ap-super-b@example.test')
                  and decided_at <= now() and decided_at > now() - interval '5 minutes'
             from approval_requests where id = _ap_k('r_ext')),
          'AC-3: the other super admin approves a staff request with a 3-character reason; decision, reason, decider and time are kept');
select _t(not _ap_flag(_ap_k('ext')), 'AC-3: the approved lead is not flagged');
select _t((select extension_active and extension_count = 1 and extended_until = today_ist() + 7 and not extension_waiting
             from lead_extension_state where lead_id = _ap_k('ext')),
          'AC-3: lead_extension_state shows the extension active until its end date, and the count goes to 1');
select _ap_is((select note from lead_activities where lead_id = _ap_k('ext') and kind = 'update' and note like 'Extension%'),
              'Extension until ' || _ap_d(today_ist() + 7) || ' approved by E2E Approvals Super B: ok!',
              'AC-3: the lead history says "Extension until {date} approved by {decider}: {reason}"');
select _t((select count(*) = 1 from audit_events where id > current_setting('ap.w')::bigint and entity = 'approval_requests'
             and action = 'update' and entity_id = _ap_k('r_ext')::text and reason = 'ok!' and actor = _ap_u('ap-super-b@example.test')),
          'AC-3: the audit row for the approval carries the decision reason');
select _t((select count(*) = 1 from business_events where type = 'APPROVAL_APPROVED' and record_id = _ap_k('r_ext')
             and actor = _ap_u('ap-super-b@example.test') and data = jsonb_build_object('type', 'lead_extension', 'lead_id', _ap_k('ext'))),
          'AC-3: APPROVAL_APPROVED is logged with the type and the lead');
select _t((select status = 'approved' and decider_name = 'E2E Approvals Super B' and requester_name = 'E2E Approvals Staff'
             from approval_overview where id = _ap_k('r_ext')),
          'AC-3: approval_overview shows approved, with the decider and requester names');

select _as('ap-super-b@example.test', 'fresh');
set role authenticated;
select public.decide_approval(_ap_k('r_own'), 'approved', 'E2E approve: worth the wait');
reset role;
select _t((select decision = 'approved' from approval_requests where id = _ap_k('r_own')) and not _ap_flag(_ap_k('own')),
          'AC-3: one super admin approves the other super admin''s request, and that lead is not flagged');

-- ── 4. The flag comes back (AC-4, Q1), with dated rows ────────────────────────────────
-- Silent since day -46: an approved extension ending today keeps it clear (the last day counts) ...
select set_config('ap.q1_today', _ap_lead(9, 'ap-staff@example.test', interval '46 days')::text, false);
select _ap_dated(_ap_k('q1_today'), 'ap-staff@example.test', now() - interval '2 days', today_ist(),
                 'approved', 'ap-super-b@example.test', now() - interval '1 day');
select _t(not _ap_flag(_ap_k('q1_today')), 'AC-4: a lead silent for 46 days is not flagged on the last day of its extension');
select _ap_is((select silent_days::text from lead_overview where id = _ap_k('q1_today')), '46',
              'AC-4: days of silence still count from creation, not from the approval');
-- ... and one that ended yesterday flags it at once (Q1)
select set_config('ap.q1_yday', _ap_lead(10, 'ap-staff@example.test', interval '46 days')::text, false);
select _ap_dated(_ap_k('q1_yday'), 'ap-staff@example.test', now() - interval '2 days', today_ist() - 1,
                 'approved', 'ap-super-b@example.test', now() - interval '1 day');
select _t(_ap_flag(_ap_k('q1_yday')), 'AC-4 (Q1): the day after the extension ends, a lead that still meets a threshold is flagged again');
select _t((select not extension_active and extension_count = 1 from lead_extension_state where lead_id = _ap_k('q1_yday')),
          'AC-4: an extension that ended yesterday is no longer active');

-- Unanswered attempts count only after the later of the last reply and the approval time
select set_config('ap.unans', _ap_lead(11, 'ap-staff@example.test', interval '5 days')::text, false);
select _ap_calls(_ap_k('unans'), 4, now() - interval '4 days');
select _t(_ap_flag(_ap_k('unans')), 'AC-4 setup: four unanswered calls flag the lead before any extension');
select _ap_dated(_ap_k('unans'), 'ap-staff@example.test', now() - interval '3 days 1 hour', today_ist() - 1,
                 'approved', 'ap-super-b@example.test', now() - interval '3 days');
select _t((select unanswered_attempts = 0 and not close_or_extend from lead_overview where id = _ap_k('unans')),
          'AC-4: calls before the approval time are not counted once the extension has ended');
select _ap_calls(_ap_k('unans'), 3, now() - interval '2 days');
select _t((select unanswered_attempts = 3 and not close_or_extend from lead_overview where id = _ap_k('unans')),
          'AC-4: three unanswered calls after the approval do not flag the lead');
select _ap_calls(_ap_k('unans'), 1, now() - interval '1 day');
select _t((select unanswered_attempts = 4 and close_or_extend from lead_overview where id = _ap_k('unans')),
          'AC-4: a fourth unanswered call after the approval flags the lead again');
select _ap_calls(_ap_k('unans'), 1, now() - interval '1 minute', 'reached');
select _t((select unanswered_attempts = 0 and not close_or_extend from lead_overview where id = _ap_k('unans')),
          'AC-4: a reply after the approval resets the count from the reply');

-- Days of silence count from the last reply, not from the approval
select set_config('ap.silence', _ap_lead(12, 'ap-staff@example.test', interval '40 days')::text, false);
select _ap_calls(_ap_k('silence'), 1, now() - interval '35 days', 'reached');
select _ap_dated(_ap_k('silence'), 'ap-staff@example.test', now() - interval '2 days', today_ist() - 1,
                 'approved', 'ap-super-b@example.test', now() - interval '1 day');
select _t((select silent_days = 35 and unanswered_attempts = 0 and close_or_extend from lead_overview where id = _ap_k('silence')),
          'AC-4: after the extension ends, 35 days since the last reply flag the lead again');

-- Rejected, withdrawn and closed requests never unflag a lead
select set_config('ap.others', _ap_lead(13, 'ap-staff@example.test', interval '46 days')::text, false);
select _ap_calls(_ap_k('others'), 4, now() - interval '2 days');
select _ap_dated(_ap_k('others'), 'ap-staff@example.test', now() - interval '3 days', today_ist() + 5,
                 'rejected', 'ap-super-b@example.test', now() - interval '1 day');
select _ap_dated(_ap_k('others'), 'ap-staff@example.test', now() - interval '3 days', today_ist() + 5,
                 'withdrawn', 'ap-staff@example.test', now() - interval '1 day');
select _ap_dated(_ap_k('others'), 'ap-staff@example.test', now() - interval '3 days', today_ist() + 5,
                 'no_longer_needed', null, now() - interval '1 day');
select _t((select close_or_extend and unanswered_attempts = 4 and silent_days = 46 from lead_overview where id = _ap_k('others')),
          'AC-4: rejected, withdrawn and no-longer-needed requests leave the lead flagged and the attempts counted');
select _t((select not extension_active and extension_count = 0 and extended_until is null and not extension_waiting
             from lead_extension_state where lead_id = _ap_k('others')),
          'AC-4: they never count as an extension');

-- ── 5. Reject, then ask again (AC-5) ───────────────────────────────────────────────────
select set_config('ap.rej', _ap_lead(14, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('rej'), 4, now() - interval '1 day');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_rej', public.request_lead_extension(_ap_k('rej'), today_ist() + 7, 'E2E reason: site visit booked soon')::text, false);
reset role;
select set_config('ap.w', (select coalesce(max(id), 0) from audit_events)::text, false);
select _as('ap-super-a@example.test', 'fresh');
set role authenticated;
select public.decide_approval(_ap_k('r_rej'), 'rejected', 'E2E reject: no reply since the visit');
reset role;

select _t(_ap_flag(_ap_k('rej')), 'AC-5: after a rejection the lead stays flagged');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.got', (select concat_ws(' | ', status, decision_reason, decider_name) from approval_overview where id = _ap_k('r_rej')), false);
reset role;
select _ap_is(current_setting('ap.got'), 'rejected | E2E reject: no reply since the visit | E2E Approvals Super A',
              'AC-5: a staff reader sees status rejected, the reason and the decider in approval_overview');
select _ap_is((select note from lead_activities where lead_id = _ap_k('rej') and kind = 'update' and note like 'Extension%'),
              'Extension request rejected by E2E Approvals Super A: E2E reject: no reply since the visit',
              'AC-5: the lead history says "Extension request rejected by {decider}: {reason}"');
select _t((select count(*) = 1 from audit_events where id > current_setting('ap.w')::bigint and entity = 'approval_requests'
             and action = 'update' and entity_id = _ap_k('r_rej')::text and reason = 'E2E reject: no reply since the visit'),
          'AC-5: the audit log has an update on the request with the decider''s reason');
select _t((select count(*) = 1 from business_events where type = 'APPROVAL_REJECTED' and record_id = _ap_k('r_rej')
             and actor = _ap_u('ap-super-a@example.test') and data = jsonb_build_object('type', 'lead_extension', 'lead_id', _ap_k('rej'))),
          'AC-5: APPROVAL_REJECTED is logged');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_rej2', public.request_lead_extension(_ap_k('rej'), today_ist() + 7, 'E2E reason: asking again after the reply')::text, false);
reset role;
select _t((select count(*) = 2 and count(*) filter (where decision = 'rejected') = 1 and count(*) filter (where decision is null) = 1
             from approval_requests where lead_id = _ap_k('rej')),
          'AC-5: a new request is accepted after a rejection, and both requests are kept');

-- ── 6. Own requests: super admins may decide them, staff never (10 AC-1, AC-3 to AC-5; replaces 04 AC-6) ──
select set_config('ap.self', _ap_lead(15, 'ap-staff@example.test')::text, false), set_config('ap.self2', _ap_lead(35, 'ap-staff@example.test')::text, false),
       set_config('ap.self3', _ap_lead(36, 'ap-staff@example.test')::text, false), set_config('ap.self4', _ap_lead(37, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k(k), 4, now() - interval '3 days') from unnest(array['self', 'self2', 'self3', 'self4']) k;
select _as('ap-super-a@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_self', public.request_lead_extension(_ap_k('self'), today_ist() + 7, 'E2E reason: super admin asks for herself')::text, false),
       set_config('ap.r_self2', public.request_lead_extension(_ap_k('self2'), today_ist() + 7, 'E2E reason: super admin asks again')::text, false),
       set_config('ap.r_self3', public.request_lead_extension(_ap_k('self3'), today_ist() + 7, 'E2E reason: left to the other one')::text, false);
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: my own request')$q$, _ap_k('r_self')),
                'Enter your authenticator code again to continue.', 'code_not_fresh', '10 AC-3: their own request needs a fresh code too; nothing is written');
reset role;
select _as('ap-super-a@example.test', 'fresh');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', ' ok ')$q$, _ap_k('r_self')),
                'Add a reason to approve.', null, '10 AC-3: their own request needs a reason too; nothing is written');
reset role;
select set_config('ap.w', (select coalesce(max(id), 0) from audit_events)::text, false);
set role authenticated;
select public.decide_approval(_ap_k('r_self'), 'approved', 'E2E approve: my own request');
select public.decide_approval(_ap_k('r_self2'), 'rejected', 'E2E reject: my own request');
reset role;
select _ap_is((select string_agg(concat_ws(' | ', decision, decision_reason, decided_by = requested_by, decided_by = _ap_u('ap-super-a@example.test'), decided_at > now() - interval '5 minutes'), '; ' order by decision)
                 from approval_requests where id in (_ap_k('r_self'), _ap_k('r_self2'))),
              'approved | E2E approve: my own request | t | t | t; rejected | E2E reject: my own request | t | t | t',
              '10 AC-1: a super admin approves one own request and rejects another; decision, reason, decider and time are kept');
select _t(not _ap_flag(_ap_k('self')) and _ap_flag(_ap_k('self2')), '10 AC-1: the approved lead is not flagged, the rejected one still is');
select _ap_is((select string_agg(note, '; ' order by note) from lead_activities where lead_id in (_ap_k('self'), _ap_k('self2')) and kind = 'update' and note like 'Extension%'),
              'Extension request rejected by E2E Approvals Super A: E2E reject: my own request; Extension until ' || _ap_d(today_ist() + 7)
              || ' approved by E2E Approvals Super A: E2E approve: my own request', '10 AC-1: the lead histories say who decided and why');
select _ap_is((select string_agg(concat_ws(' ', reason, actor = _ap_u('ap-super-a@example.test')), '; ' order by reason) from audit_events
                where id > current_setting('ap.w')::bigint and entity = 'approval_requests' and action = 'update'),
              'E2E approve: my own request t; E2E reject: my own request t', '10 AC-1: the audit log has both decisions with their reasons');
select _ap_is((select string_agg(type, ', ' order by type) from business_events where record_id in (_ap_k('r_self'), _ap_k('r_self2')) and type <> 'APPROVAL_REQUESTED'
                  and actor = _ap_u('ap-super-a@example.test')), 'APPROVAL_APPROVED, APPROVAL_REJECTED', '10 AC-1: both decisions are logged');

select _as('ap-super-b@example.test', 'fresh');
set role authenticated;
select public.decide_approval(_ap_k('r_self3'), 'approved', 'E2E approve: Super B decides it');
reset role;
select _t((select decision = 'approved' and decided_by = _ap_u('ap-super-b@example.test') from approval_requests where id = _ap_k('r_self3')),
          'AC-6: the other super admin can decide it');
select _as('ap-super-a@example.test', 'fresh');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'rejected', 'E2E reject: my own, too late')$q$, _ap_k('r_self3')),
                (select 'E2E Approvals Super B already approved this request at ' || _ap_t(decided_at) || ': "E2E approve: Super B decides it". Nothing was changed.'
                   from approval_requests where id = _ap_k('r_self3')), 'approval_already_decided', '10 AC-5: the first decision wins; the one who asked can''t change it');
reset role;

select set_config('ap.r_self4', _ap_dated(_ap_k('self4'), 'ap-super-a@example.test', now() - interval '2 days', today_ist())::text, false);
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: too late')$q$, _ap_k('r_self4')),
                'The date asked for (' || _ap_d(today_ist()) || ') has passed, so approving it would change nothing. '
                || 'Reject it with a reason; E2E Approvals Super A can ask again.', 'date_passed', '10 AC-3: their own request can''t be approved after its date; nothing is written');
reset role;
-- Access turned off: refused by the function itself, and by the table
begin;
update public.staff_users set status = 'disabled' where email = 'ap-super-a@example.test';
set local role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'rejected', 'E2E reject: my access is off')$q$, _ap_k('r_self4')),
                'Only a super admin can approve or reject requests.', null, '10 AC-4: a super admin whose access is off can''t decide their own request; nothing is written');
reset role;
select _ap_violates(format($q$update public.approval_requests set decision = 'rejected', decision_reason = 'E2E self', decided_by = requested_by,
                                  decided_at = now() where id = %L$q$, _ap_k('r_self4')),
                    'approval_not_self_decided', '10 AC-4: nor can a direct update decide it for them');
rollback;
select _as('ap-super-a@example.test', 'fresh');
set role authenticated;
select public.decide_approval(_ap_k('r_self4'), 'rejected', 'E2E reject: the date has passed');
reset role;
select _as('ap-staff@example.test', 'fresh');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: my own request')$q$, _ap_k('r_rej2')),
                'Only a super admin can approve or reject requests.', null, '10 AC-4: staff can''t approve their own request, even with a fresh code; nothing is written');
select _refused(format($q$select public.decide_approval(%L, 'rejected', 'E2E reject: my own request')$q$, _ap_k('r_rej2')),
                'Only a super admin can approve or reject requests.', null, '10 AC-4: nor reject it; nothing is written');
reset role;

select set_config('ap.owned', _ap_lead(16, 'ap-super-a@example.test')::text, false);
select _ap_calls(_ap_k('owned'), 4, now() - interval '1 day');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_owned', public.request_lead_extension(_ap_k('owned'), today_ist() + 7, 'E2E reason: staff asks on a super admin lead')::text, false);
reset role;
select _as('ap-super-a@example.test', 'fresh');
set role authenticated;
select public.decide_approval(_ap_k('r_owned'), 'approved', 'E2E approve: owner may decide a staff request');
reset role;
select _t((select decision = 'approved' and decided_by = _ap_u('ap-super-a@example.test') from approval_requests where id = _ap_k('r_owned')),
          'AC-6 (Q7): a super admin can decide a staff request on a lead they own');

select _ap_violates(format($q$update public.approval_requests set decision = 'approved', decision_reason = 'E2E self', decided_by = requested_by,
                                  decided_at = now() where id = %L$q$, _ap_k('r_rej2')),
                    'approval_not_self_decided', 'AC-6: a direct update deciding a request as its own staff requester is refused by the table');
select _ap_violates(format($q$insert into public.approval_requests (type, lead_id, target_type, target_id, extend_until, reason, requested_by,
                                  decision, decision_reason, decided_by, decided_at)
                              values ('lead_extension', %1$L, 'lead', %1$L, current_date + 3, 'E2E self insert', %2$L,
                                      'rejected', 'E2E self', %2$L, now())$q$, _ap_k('others'), _ap_u('ap-staff@example.test')),
                    'approval_not_self_decided', 'AC-6: a direct insert of a request its own staff requester decided is refused by the table');

-- ── 7. Who can decide (AC-7) ────────────────────────────────────────────────────────────
-- r_rej2 is waiting (Staff's second request on the rejected lead)
select _as('ap-staff@example.test', 'fresh');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: should not pass')$q$, _ap_k('r_rej2')),
                'Only a super admin can approve or reject requests.', null, 'AC-7: staff cannot decide, even with a fresh code; nothing is written');
reset role;
select _as('ap-landlord@example.test', 'fresh');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: should not pass')$q$, _ap_k('r_rej2')),
                'Only a super admin can approve or reject requests.', null, 'AC-7: a landlord cannot decide; nothing is written');
reset role;
select _as('ap-super-b@example.test', 'aal1');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: should not pass')$q$, _ap_k('r_rej2')),
                'Only a super admin can approve or reject requests.', null, 'AC-7: a super admin at aal1 cannot decide; nothing is written');
reset role;
select _as('ap-unknown@example.test', 'fresh');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: should not pass')$q$, _ap_k('r_rej2')),
                'Only a super admin can approve or reject requests.', null, 'AC-7: a user with no staff account cannot decide; nothing is written');
reset role;
select set_config('request.jwt.claims', '', false);
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: should not pass')$q$, _ap_k('r_rej2')),
                'Only a super admin can approve or reject requests.', null, 'AC-7: a signed-out caller (no claims) cannot decide; nothing is written');
reset role;
select _as('ap-super-b@example.test', 'aal2');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: should not pass')$q$, _ap_k('r_rej2')),
                'Enter your authenticator code again to continue.', 'code_not_fresh',
                'AC-7: a super admin whose code is 30 minutes old gets code_not_fresh; nothing is written');
reset role;
select _as('ap-super-b@example.test', 'fresh');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', ' ok ')$q$, _ap_k('r_rej2')),
                'Add a reason to approve.', null, 'AC-7: approving with a reason under 3 characters is refused; nothing is written');
select _refused(format($q$select public.decide_approval(%L, 'rejected', 'no')$q$, _ap_k('r_rej2')),
                'Add a reason to reject.', null, 'AC-7: rejecting with a reason under 3 characters is refused; nothing is written');
reset role;
select _t((select decision is null from approval_requests where id = _ap_k('r_rej2')), 'AC-7: the request is still waiting after every refusal');

-- An extension whose date has passed can only be rejected (Q4)
select set_config('ap.passed', _ap_lead(17, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('passed'), 4, now() - interval '3 days');
select set_config('ap.r_passed', _ap_dated(_ap_k('passed'), 'ap-staff@example.test', now() - interval '2 days', today_ist())::text, false);
select _as('ap-super-b@example.test', 'fresh');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: too late')$q$, _ap_k('r_passed')),
                'The date asked for (' || _ap_d(today_ist()) || ') has passed, so approving it would change nothing. '
                || 'Reject it with a reason; E2E Approvals Staff can ask again.', 'date_passed',
                'AC-7 (Q4): approving a request whose date is today gets date_passed with the exact copy; nothing is written');
select public.decide_approval(_ap_k('r_passed'), 'rejected', 'E2E reject: the date has passed');
reset role;
select _t((select decision = 'rejected' from approval_requests where id = _ap_k('r_passed')),
          'AC-7 (Q4): rejecting the same request succeeds');

-- ── 8. The first decision wins, one after the other (AC-8) ─────────────────────────────
select set_config('ap.wd8', _ap_lead(18, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('wd8'), 4, now() - interval '1 day');
select set_config('ap.won8', _ap_lead(19, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('won8'), 4, now() - interval '1 day');
select set_config('ap.lost8', _ap_lead(20, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('lost8'), 4, now() - interval '1 day');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_wd8', public.request_lead_extension(_ap_k('wd8'), today_ist() + 7, 'E2E reason: will be withdrawn')::text, false);
select public.withdraw_approval(_ap_k('r_wd8'), 'E2E withdraw: asked by mistake');
select set_config('ap.r_won8', public.request_lead_extension(_ap_k('won8'), today_ist() + 7, 'E2E reason: will close as won')::text, false);
select mark_lead_won(_ap_k('won8'), 'E2E won: one cabin');
select set_config('ap.r_lost8', public.request_lead_extension(_ap_k('lost8'), today_ist() + 7, 'E2E reason: will close as lost')::text, false);
select close_lead_lost(_ap_k('lost8'), 'price_too_high', '', null);
reset role;
select set_config('ap.snap8', (select string_agg(to_jsonb(r)::text, ' | ' order by r.id) from approval_requests r
                                 where id in (_ap_k('r_ext'), _ap_k('r_rej'), _ap_k('r_wd8'), _ap_k('r_won8'), _ap_k('r_lost8'))), false);

select _as('ap-super-a@example.test', 'fresh');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'rejected', 'E2E reject: too late')$q$, _ap_k('r_ext')),
                (select 'E2E Approvals Super B already approved this request at ' || _ap_t(decided_at) || ': "ok!". Nothing was changed.'
                   from approval_requests where id = _ap_k('r_ext')), 'approval_already_decided',
                'AC-8: deciding an approved request names the decider, time and reason (approval_already_decided)');
reset role;
select _as('ap-super-b@example.test', 'fresh');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: too late')$q$, _ap_k('r_rej')),
                (select 'E2E Approvals Super A already rejected this request at ' || _ap_t(decided_at)
                        || ': "E2E reject: no reply since the visit". Nothing was changed.'
                   from approval_requests where id = _ap_k('r_rej')), 'approval_already_decided',
                'AC-8: deciding a rejected request names the decider, time and reason (approval_already_decided)');
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: too late')$q$, _ap_k('r_wd8')),
                (select 'This request was withdrawn by E2E Approvals Staff at ' || _ap_t(decided_at) || '. Nothing was changed.'
                   from approval_requests where id = _ap_k('r_wd8')), 'approval_already_closed',
                'AC-8: deciding a withdrawn request says who withdrew it and when (approval_already_closed)');
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: too late')$q$, _ap_k('r_won8')),
                'This request closed because the lead was won. Nothing was changed.', 'approval_already_closed',
                'AC-8: deciding a request closed by a won lead says so (approval_already_closed)');
select _refused(format($q$select public.decide_approval(%L, 'rejected', 'E2E reject: too late')$q$, _ap_k('r_lost8')),
                'This request closed because the lead was lost. Nothing was changed.', 'approval_already_closed',
                'AC-8: deciding a request closed by a lost lead says so (approval_already_closed)');
reset role;
select _t((select string_agg(to_jsonb(r)::text, ' | ' order by r.id) from approval_requests r
            where id in (_ap_k('r_ext'), _ap_k('r_rej'), _ap_k('r_wd8'), _ap_k('r_won8'), _ap_k('r_lost8'))) = current_setting('ap.snap8'),
          'AC-8: none of the five already-decided requests changed');

-- The waiting request tests/approvals-race.sh decides from two sessions (it finds it by this reason)
select set_config('ap.race', _ap_lead(21, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('race'), 4, now() - interval '1 day');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select public.request_lead_extension(_ap_k('race'), today_ist() + 7, 'E2E race request: two sessions decide it');
reset role;
select _t((select count(*) = 1 from approval_requests where reason = 'E2E race request: two sessions decide it' and decision is null),
          'AC-8 setup: one waiting request is left for the two-session race');

-- Stage 5 (T8, findings N4): three more waiting requests for tests/approvals-race.sh's lead-lock races
-- (it finds each by its reason): decide waits for the lead row lock; decide then won; won then decide.
select set_config('ap.lk1', _ap_lead(30, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('lk1'), 4, now() - interval '1 day');
select set_config('ap.lk2', _ap_lead(31, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('lk2'), 4, now() - interval '1 day');
select set_config('ap.lk3', _ap_lead(32, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('lk3'), 4, now() - interval '1 day');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select public.request_lead_extension(_ap_k('lk1'), today_ist() + 7, 'E2E race request: decide waits for the lead lock');
select public.request_lead_extension(_ap_k('lk2'), today_ist() + 7, 'E2E race request: decided, then won');
select public.request_lead_extension(_ap_k('lk3'), today_ist() + 7, 'E2E race request: won, then decided');
reset role;
select _t((select count(*) = 3 from approval_requests
            where reason in ('E2E race request: decide waits for the lead lock', 'E2E race request: decided, then won',
                             'E2E race request: won, then decided') and decision is null),
          'AC-8 setup (T8): three more waiting requests are left for the lead-lock races');

-- Stage 5 (T8, finding N4): a lead that is no longer open can't have its waiting request decided, approve or
-- reject. The close trigger is switched off as the table owner, inside a rollback, so the lead closes while its
-- request is still waiting (the state a decision racing a won or lost close would see).
begin;
alter table public.leads disable trigger leads_close_waiting_approvals;
select set_config('ap.cw8', _ap_lead(33, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('cw8'), 4, now() - interval '1 day');
select set_config('ap.cl8', _ap_lead(34, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('cl8'), 4, now() - interval '1 day');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_cw8', public.request_lead_extension(_ap_k('cw8'), today_ist() + 7, 'E2E reason: the lead is won while this waits')::text, false);
select set_config('ap.r_cl8', public.request_lead_extension(_ap_k('cl8'), today_ist() + 7, 'E2E reason: the lead is lost while this waits')::text, false);
reset role;
update public.leads set stage = 'won', stage_changed_at = now(), won_note = 'E2E won: closed with the trigger off',
       next_followup = null, check_back_on = null, closed_at = now(), updated_at = now()
 where id = _ap_k('cw8');
update public.leads set stage = 'lost', stage_changed_at = now(),
       lost_reason = (select code from public.ref_items where list = 'lost_reason' and active and not needs_detail order by code limit 1),
       lost_detail = '', check_back_on = null, next_followup = null, closed_at = now(), updated_at = now()
 where id = _ap_k('cl8');
select _t((select stage = 'won' from leads where id = _ap_k('cw8'))
          and (select decision is null from approval_requests where id = _ap_k('r_cw8')),
          'AC-8 setup (T8): a lead is won while its extension request is still waiting');
select _t((select stage = 'lost' and lost_reason is not null from leads where id = _ap_k('cl8'))
          and (select decision is null from approval_requests where id = _ap_k('r_cl8')),
          'AC-8 setup (T8): a lead is lost while its extension request is still waiting');
select _as('ap-super-a@example.test', 'fresh');
set role authenticated;
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: the lead is already won')$q$, _ap_k('r_cw8')),
                'This request closed because the lead was won. Nothing was changed.', 'approval_already_closed',
                'AC-8 (T8): approving a waiting request on a won lead is refused as closed (approval_already_closed)');
select _refused(format($q$select public.decide_approval(%L, 'rejected', 'E2E reject: the lead is already won')$q$, _ap_k('r_cw8')),
                'This request closed because the lead was won. Nothing was changed.', 'approval_already_closed',
                'AC-8 (T8): rejecting a waiting request on a won lead is refused as closed (approval_already_closed)');
select _refused(format($q$select public.decide_approval(%L, 'approved', 'E2E approve: the lead is already lost')$q$, _ap_k('r_cl8')),
                'This request closed because the lead was lost. Nothing was changed.', 'approval_already_closed',
                'AC-8 (T8): approving a waiting request on a lost lead is refused as closed (approval_already_closed)');
select _refused(format($q$select public.decide_approval(%L, 'rejected', 'E2E reject: the lead is already lost')$q$, _ap_k('r_cl8')),
                'This request closed because the lead was lost. Nothing was changed.', 'approval_already_closed',
                'AC-8 (T8): rejecting a waiting request on a lost lead is refused as closed (approval_already_closed)');
reset role;
rollback;

-- ── 9. Withdraw (AC-9) ──────────────────────────────────────────────────────────────────
select set_config('ap.wd', _ap_lead(22, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('wd'), 4, now() - interval '1 day');
select set_config('ap.wd2', _ap_lead(23, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('wd2'), 4, now() - interval '1 day');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_wd', public.request_lead_extension(_ap_k('wd'), today_ist() + 7, 'E2E reason: to be withdrawn by its requester')::text, false);
select set_config('ap.r_wd2', public.request_lead_extension(_ap_k('wd2'), today_ist() + 7, 'E2E reason: to be withdrawn by a super admin')::text, false);
reset role;

select set_config('ap.w', (select coalesce(max(id), 0) from audit_events)::text, false);
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select public.withdraw_approval(_ap_k('r_wd'), '  E2E withdraw: the client paused the search  ');
reset role;
select _t((select status = 'withdrawn' and decision_reason = 'E2E withdraw: the client paused the search'
                  and decided_by = _ap_u('ap-staff@example.test') and decided_at is not null
             from approval_overview where id = _ap_k('r_wd')),
          'AC-9: the requester withdraws at aal2 without a fresh code; status withdrawn, with the trimmed reason');
select _ap_is((select note from lead_activities where lead_id = _ap_k('wd') and kind = 'update' and note like 'Extension%'),
              'Extension request withdrawn: E2E withdraw: the client paused the search',
              'AC-9: the lead history says "Extension request withdrawn: {reason}"');
select _t((select count(*) = 1 from business_events where type = 'APPROVAL_WITHDRAWN' and record_id = _ap_k('r_wd')
             and actor = _ap_u('ap-staff@example.test') and data = jsonb_build_object('type', 'lead_extension', 'lead_id', _ap_k('wd'))),
          'AC-9: APPROVAL_WITHDRAWN is logged');
select _t(_ap_flag(_ap_k('wd')), 'AC-9: the lead stays flagged after a withdrawal');
select _t((select count(*) = 1 from audit_events where id > current_setting('ap.w')::bigint and entity = 'approval_requests'
             and action = 'update' and entity_id = _ap_k('r_wd')::text
             and reason = 'E2E withdraw: the client paused the search' and actor = _ap_u('ap-staff@example.test')),
          'AC-9: the audit row has the withdrawal reason and the requester as actor');

select _as('ap-staff-2@example.test', 'aal2');
set role authenticated;
select _refused(format($q$select public.withdraw_approval(%L, 'E2E withdraw: not mine to withdraw')$q$, _ap_k('r_wd2')),
                'Only the person who asked, or a super admin, can withdraw this request.', null,
                'AC-9: another staff user cannot withdraw the request; nothing is written');
reset role;
select set_config('ap.w', (select coalesce(max(id), 0) from audit_events)::text, false);
select _as('ap-super-a@example.test', 'aal2');
set role authenticated;
select public.withdraw_approval(_ap_k('r_wd2'), 'E2E withdraw: duplicate of a phone request');
reset role;
select _t((select decision = 'withdrawn' and decided_by = _ap_u('ap-super-a@example.test') from approval_requests where id = _ap_k('r_wd2')),
          'AC-9: a super admin can withdraw someone else''s request');
select _t((select count(*) = 1 from audit_events where id > current_setting('ap.w')::bigint and entity = 'approval_requests'
             and action = 'update' and entity_id = _ap_k('r_wd2')::text
             and reason = 'E2E withdraw: duplicate of a phone request' and actor = _ap_u('ap-super-a@example.test')),
          'AC-9: the audit row has the withdrawal reason and the super admin as actor');

select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select _refused(format($q$select public.withdraw_approval(%L, 'no')$q$, _ap_k('r_rej2')),
                'Give a reason for withdrawing it.', null, 'AC-9: a withdrawal needs a reason; nothing is written');
select _refused(format($q$select public.withdraw_approval(%L, 'E2E withdraw: too late')$q$, _ap_k('r_ext')),
                (select 'E2E Approvals Super B already approved this request at ' || _ap_t(decided_at) || ', so it can''t be withdrawn.'
                   from approval_requests where id = _ap_k('r_ext')), 'approval_already_decided',
                'AC-9: withdrawing an approved request is refused (approval_already_decided, withdraw form)');
select _refused(format($q$select public.withdraw_approval(%L, 'E2E withdraw: too late')$q$, _ap_k('r_rej')),
                (select 'E2E Approvals Super A already rejected this request at ' || _ap_t(decided_at) || ', so it can''t be withdrawn.'
                   from approval_requests where id = _ap_k('r_rej')), 'approval_already_decided',
                'AC-9: withdrawing a rejected request is refused (approval_already_decided, withdraw form)');
select _refused(format($q$select public.withdraw_approval(%L, 'E2E withdraw: again')$q$, _ap_k('r_wd')),
                (select 'This request was withdrawn by E2E Approvals Staff at ' || _ap_t(decided_at) || '. Nothing was changed.'
                   from approval_requests where id = _ap_k('r_wd')), 'approval_already_closed',
                'AC-9: withdrawing a withdrawn request gets the closed text (approval_already_closed)');
select _refused(format($q$select public.withdraw_approval(%L, 'E2E withdraw: too late')$q$, _ap_k('r_won8')),
                'This request closed because the lead was won. Nothing was changed.', 'approval_already_closed',
                'AC-9: withdrawing a request closed by a won lead gets the closed text (approval_already_closed)');
reset role;

-- ── 10. No longer needed when the lead is won or lost (AC-10) ─────────────────────────
select set_config('ap.won10', _ap_lead(24, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('won10'), 4, now() - interval '1 day');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_won10a', public.request_lead_extension(_ap_k('won10'), today_ist() + 7, 'E2E reason: first ask on the won lead')::text, false);
reset role;
select _as('ap-super-a@example.test', 'fresh');
set role authenticated;
select public.decide_approval(_ap_k('r_won10a'), 'rejected', 'E2E reject: try again next week');
reset role;
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_won10', public.request_lead_extension(_ap_k('won10'), today_ist() + 7, 'E2E reason: second ask on the won lead')::text, false);
reset role;
select set_config('ap.snap10', (select to_jsonb(r)::text from approval_requests r where id = _ap_k('r_won10a')), false);
select set_config('ap.w', (select coalesce(max(id), 0) from audit_events)::text, false);

select _as('ap-staff@example.test', 'aal2');
set role authenticated;
begin;
select set_config('pb.reason', 'E2E caller reason: won', true);
select mark_lead_won(_ap_k('won10'), 'E2E won: four seats from January');
select set_config('ap.after', coalesce(current_setting('pb.reason', true), ''), false);
commit;
reset role;

select _t((select stage = 'won' from leads where id = _ap_k('won10'))
          and exists (select 1 from lead_activities where lead_id = _ap_k('won10') and note = 'Won: E2E won: four seats from January'),
          'AC-10: mark_lead_won behaves as before on a lead with a waiting request');
select _ap_is((select concat_ws(' | ', decision, decision_reason, (decided_by = _ap_u('ap-staff@example.test'))::text, (decided_at is not null)::text)
                 from approval_requests where id = _ap_k('r_won10')),
              'no_longer_needed | The lead was won | true | true',
              'AC-10: marking the lead won closes the waiting request as no longer needed, by the closer');
select _ap_is((select concat_ws(' | ', status, closed_because) from approval_overview where id = _ap_k('r_won10')),
              'no_longer_needed | won', 'AC-10: approval_overview says closed because the lead was won');
select _t((select count(*) = 1 from lead_activities where lead_id = _ap_k('won10') and kind = 'update'
             and note = 'Extension request closed without a decision because the lead was won'),
          'AC-10: the lead history says "Extension request closed without a decision because the lead was won"');
select _t((select count(*) = 1 from business_events where type = 'APPROVAL_CLOSED' and record_id = _ap_k('r_won10')
             and actor = _ap_u('ap-staff@example.test')
             and data = jsonb_build_object('type', 'lead_extension', 'lead_id', _ap_k('won10'), 'stage', 'won')),
          'AC-10: APPROVAL_CLOSED is logged with the stage won');
select _t((select count(*) = 1 from audit_events where id > current_setting('ap.w')::bigint and entity = 'approval_requests'
             and action = 'update' and entity_id = _ap_k('r_won10')::text and reason = 'The lead was won'),
          'AC-10: the request''s audit row has the reason "The lead was won"');
select _ap_is((select string_agg(coalesce(reason, 'null'), ' | ') from audit_events where id > current_setting('ap.w')::bigint
                 and entity = 'leads' and action = 'update' and entity_id = _ap_k('won10')::text),
              'E2E caller reason: won', 'AC-10: the lead''s own audit row keeps the reason given to the won call');
select _ap_is(current_setting('ap.after'), 'E2E caller reason: won', 'AC-10: pb.reason is restored to the caller''s reason after the won call');
select _t((select to_jsonb(r)::text from approval_requests r where id = _ap_k('r_won10a')) = current_setting('ap.snap10'),
          'AC-10: the rejected request on the same lead is untouched');

select set_config('ap.lost10', _ap_lead(25, 'ap-staff@example.test')::text, false);
select _ap_calls(_ap_k('lost10'), 4, now() - interval '1 day');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_lost10', public.request_lead_extension(_ap_k('lost10'), today_ist() + 7, 'E2E reason: ask on the lost lead')::text, false);
reset role;
select set_config('ap.w', (select coalesce(max(id), 0) from audit_events)::text, false);
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
begin;
select set_config('pb.reason', 'E2E caller reason: lost', true);
select close_lead_lost(_ap_k('lost10'), 'price_too_high', '', null);
select set_config('ap.after', coalesce(current_setting('pb.reason', true), ''), false);
commit;
reset role;
select _ap_is((select concat_ws(' | ', decision, decision_reason, (decided_by = _ap_u('ap-staff@example.test'))::text)
                 from approval_requests where id = _ap_k('r_lost10')),
              'no_longer_needed | The lead was lost | true',
              'AC-10: closing the lead as lost closes the waiting request as no longer needed, by the closer');
select _ap_is((select closed_because from approval_overview where id = _ap_k('r_lost10')), 'lost',
              'AC-10: approval_overview says closed because the lead was lost');
select _t((select count(*) = 1 from lead_activities where lead_id = _ap_k('lost10') and kind = 'update'
             and note = 'Extension request closed without a decision because the lead was lost'),
          'AC-10: the lead history says "Extension request closed without a decision because the lead was lost"');
select _t((select count(*) = 1 from business_events where type = 'APPROVAL_CLOSED' and record_id = _ap_k('r_lost10')
             and data = jsonb_build_object('type', 'lead_extension', 'lead_id', _ap_k('lost10'), 'stage', 'lost')),
          'AC-10: APPROVAL_CLOSED is logged with the stage lost');
select _t((select count(*) = 1 from audit_events where id > current_setting('ap.w')::bigint and entity = 'approval_requests'
             and action = 'update' and entity_id = _ap_k('r_lost10')::text and reason = 'The lead was lost'),
          'AC-10: the request''s audit row has the reason "The lead was lost"');
select _ap_is((select string_agg(coalesce(reason, 'null'), ' | ') from audit_events where id > current_setting('ap.w')::bigint
                 and entity = 'leads' and action = 'update' and entity_id = _ap_k('lost10')::text),
              'E2E caller reason: lost', 'AC-10: the lead''s own audit row keeps the reason given to the lost call');
select _ap_is(current_setting('ap.after'), 'E2E caller reason: lost', 'AC-10: pb.reason is restored to the caller''s reason after the lost call');

select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select reopen_lead(_ap_k('lost10'), today_ist() + 1, 'E2E reopened: they called back');
reset role;
select _t((select decision = 'no_longer_needed' from approval_requests where id = _ap_k('r_lost10'))
          and (select not extension_waiting from lead_extension_state where lead_id = _ap_k('lost10')),
          'AC-10: reopening the lead does not revive the closed request');
select _t((select stage = 'lost' from leads where id = _ap_k('lost'))
          and not exists (select 1 from approval_requests where lead_id = _ap_k('lost')),
          'AC-10: a flagged lead closes as lost with no approval step');

-- ── 11. Nothing can be rewritten, even by the table owner (AC-11) ─────────────────────
select _refused(format($q$update public.approval_requests set %s where id = %L$q$, c.sets, _ap_k('r_ext')),
                'A request can''t be changed after it is sent. Withdraw it and send a new one.', null,
                'AC-11: the owner cannot change a request''s ' || c.col)
  from (values ('id', 'id = gen_random_uuid()'), ('ref', 'ref = ''AP-99999'''), ('type', 'type = ''price_exception'''),
               ('lead_id', format('lead_id = %L', _ap_k('rej'))), ('target_type', 'target_type = ''proposal_version'''),
               ('target_id', 'target_id = gen_random_uuid()'), ('target_version', 'target_version = 1'),
               ('extend_until', 'extend_until = extend_until + 1'), ('terms', 'terms = ''{"lines": []}'''),
               ('reason', 'reason = reason || '' changed'''), ('requested_by', format('requested_by = %L', _ap_u('ap-super-a@example.test'))),
               ('requested_at', 'requested_at = requested_at - interval ''1 day''')) c(col, sets);
select _refused(format($q$update public.approval_requests set %s where id = %L$q$, c.sets, _ap_k('r_ext')),
                'This request was already decided. Decisions can''t be changed.', null,
                'AC-11: the owner cannot change a recorded ' || c.col)
  from (values ('decision', 'decision = ''rejected'''), ('decision_reason', 'decision_reason = ''E2E changed reason'''),
               ('decided_by', format('decided_by = %L', _ap_u('ap-super-a@example.test'))),
               ('decided_at', 'decided_at = decided_at - interval ''1 hour''')) c(col, sets);
select _refused(format($q$update public.approval_requests set voided_at = now(), void_reason = 'E2E void' where id = %L$q$, _ap_k('r_rej2')),
                'Only an approved request can be cancelled.', null, 'AC-11: the owner cannot void a waiting request');
select set_config('ap.r_void11', gen_random_uuid()::text, false);
insert into approval_requests (id, type, target_type, target_id, target_version, terms, reason, requested_by,
                               decision, decision_reason, decided_by, decided_at)
values (_ap_k('r_void11'), 'price_exception', 'proposal_version', gen_random_uuid(), 1,
        '{"lines": [{"service": "E2E Hot Desk", "location": "E2E Centre", "per": "seat", "period": "month",
                     "tariff_paise": 800000, "requested_paise": 700000}]}',
        'E2E price: owner-written approval', _ap_u('ap-super-a@example.test'),
        'approved', 'E2E approve: owner-written', _ap_u('ap-super-b@example.test'), now());
update approval_requests set voided_at = now(), void_reason = 'E2E void: version replaced' where id = _ap_k('r_void11');
select _t((select voided_at is not null from approval_requests where id = _ap_k('r_void11')), 'AC-11 setup: an approved price request is voided once');
select _refused(format($q$update public.approval_requests set void_reason = 'E2E void: changed' where id = %L$q$, _ap_k('r_void11')),
                'This approval was already cancelled.', null, 'AC-11: the owner cannot change a recorded void reason');
select _refused(format($q$update public.approval_requests set voided_at = null, void_reason = null where id = %L$q$, _ap_k('r_void11')),
                'This approval was already cancelled.', null, 'AC-11: the owner cannot undo a void');
select _refused(format($q$delete from public.approval_requests where id = %L$q$, _ap_k('r_ext')),
                'Approval requests are kept. Withdraw a waiting request instead.', null, 'AC-11: the owner cannot delete a request');
select _refused($q$truncate public.approval_requests$q$,
                'Approval requests are kept. Withdraw a waiting request instead.', null, 'AC-11: the owner cannot truncate the requests');

-- authenticated reads the table and both views and nothing else; anon and service_role hold nothing (T6)
with p as (
  select c.relname || '.' || a.grantee::regrole::text || '.' || a.privilege_type as p
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   cross join lateral aclexplode(coalesce(c.relacl, acldefault(case when c.relkind = 'S' then 's'::"char" else 'r'::"char" end, c.relowner))) a
   where n.nspname = 'public'
     and c.relname in ('approval_requests', 'approval_overview', 'lead_extension_state', 'approval_ref_seq')
     and a.grantee in ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole))
select _ap_is((select string_agg(p, ', ' order by p) from p),
              'approval_overview.authenticated.SELECT, approval_requests.authenticated.SELECT, lead_extension_state.authenticated.SELECT',
              'AC-11: authenticated holds only SELECT on approval_requests and both views; nothing on approval_ref_seq; anon and service_role nothing');
select _t((select count(*) = 3 from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname in ('approval_requests', 'approval_overview', 'lead_extension_state')),
          'AC-11: approval_requests, approval_overview and lead_extension_state exist');

-- ── 12. Who sees what (AC-12) ──────────────────────────────────────────────────────────
begin;
select set_config('ap.all', _ap_seen(), false);
select _t((select count(*) > 0 from approval_requests) and (select count(*) > 0 from lead_extension_state),
          'AC-12 setup: there are requests and lead extension states to see');

select _as('ap-super-a@example.test', 'aal2');
set role authenticated;
select set_config('ap.got', _ap_seen(), false);
reset role;
select _ap_is(current_setting('ap.got'), current_setting('ap.all'), 'AC-12: a super admin sees every row of the table and both views');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.got', _ap_seen(), false);
reset role;
select _ap_is(current_setting('ap.got'), current_setting('ap.all'), 'AC-12: staff see every row of the table and both views');
select _as('ap-landlord@example.test', 'aal2');
set role authenticated;
select set_config('ap.got', _ap_seen(), false);
reset role;
select _ap_is(current_setting('ap.got'), '0/0/0', 'AC-12: a landlord sees no row in the table or either view');
select _as('ap-disabled@example.test', 'aal2');
set role authenticated;
select set_config('ap.got', _ap_seen(), false);
reset role;
select _ap_is(current_setting('ap.got'), '0/0/0', 'AC-12: a disabled staff user sees no row');
select _as('ap-staff@example.test', 'aal1');
set role authenticated;
select set_config('ap.got', _ap_seen(), false);
reset role;
select _ap_is(current_setting('ap.got'), '0/0/0', 'AC-12: a staff user at aal1 sees no row');
select _as('ap-unknown@example.test', 'aal2');
set role authenticated;
select set_config('ap.got', _ap_seen(), false);
reset role;
select _ap_is(current_setting('ap.got'), '0/0/0', 'AC-12: a user with no staff account sees no row');
select set_config('request.jwt.claims', '', false);
set role authenticated;
select set_config('ap.got', _ap_seen(), false);
reset role;
select _ap_is(current_setting('ap.got'), '0/0/0', 'AC-12: a signed-out caller (no claims) sees no row');
rollback;

-- ── 13. Overdue by working days (AC-13, Q2) ───────────────────────────────────────────
select _t(not exists (select 1 from holidays where day between date '2026-12-12' and date '2026-12-18'),
          'AC-13 precondition: no holiday falls in Sat 12 to Fri 18 Dec 2026');
select _ap_is(working_days_between(date '2026-12-14', date '2026-12-17')::text, '3', 'AC-13: Mon 14 to Thu 17 Dec 2026 is 3 working days');
select _ap_is(working_days_between(date '2026-12-14', date '2026-12-18')::text, '4', 'AC-13: Mon 14 to Fri 18 Dec 2026 is 4 working days');
select _ap_is(working_days_between(date '2026-12-12', date '2026-12-14')::text, '1', 'AC-13: Sat 12 to Mon 14 Dec 2026 is 1 working day (Sunday skipped)');
select _ap_is(working_days_between(date '2026-12-14', date '2026-12-14')::text, '0', 'AC-13: a day to itself is 0 working days');
select _ap_is(working_days_between(date '2026-12-18', date '2026-12-14')::text, '0', 'AC-13: a reversed range is 0 working days');
insert into holidays (day, name) values (date '2026-12-16', 'E2E Approvals Holiday');
select _ap_is(working_days_between(date '2026-12-14', date '2026-12-18')::text, '3',
              'AC-13: with a holiday on Wed 16 Dec 2026, Mon 14 to Fri 18 is 3 working days');

select _ap_is((select value #>> '{}' from settings where key = 'escalation_working_days'), '3',
              'AC-13 precondition: escalation_working_days is the default 3');
select _t(working_days_between(_ap_back(3), today_ist()) = 3 and working_days_between(_ap_back(4), today_ist()) = 4,
          'AC-13 setup: the computed days have exactly 3 and 4 working days up to today');
select set_config('ap.od3', _ap_lead(26, 'ap-staff@example.test', interval '20 days')::text, false);
select set_config('ap.od4', _ap_lead(27, 'ap-staff@example.test', interval '20 days')::text, false);
select set_config('ap.odd', _ap_lead(28, 'ap-staff@example.test', interval '20 days')::text, false);
select set_config('ap.r_od3', _ap_dated(_ap_k('od3'), 'ap-staff@example.test', (_ap_back(3) + time '12:00') at time zone 'Asia/Kolkata',
                                        today_ist() + 5)::text, false);
select set_config('ap.r_od4', _ap_dated(_ap_k('od4'), 'ap-staff@example.test', (_ap_back(4) + time '12:00') at time zone 'Asia/Kolkata',
                                        today_ist() + 5)::text, false);
select set_config('ap.r_odd', _ap_dated(_ap_k('odd'), 'ap-staff@example.test', (_ap_back(4) + time '12:00') at time zone 'Asia/Kolkata',
                                        today_ist() + 5, 'rejected', 'ap-super-b@example.test', now())::text, false);
select _ap_is((select concat_ws(' | ', waiting_working_days, overdue::text) from approval_overview where id = _ap_k('r_od3')), '3 | false',
              'AC-13: a request waiting exactly 3 working days is not overdue');
select _ap_is((select concat_ws(' | ', waiting_working_days, overdue::text) from approval_overview where id = _ap_k('r_od4')), '4 | true',
              'AC-13: a request waiting 4 working days is overdue');
select _ap_is((select concat_ws(' | ', coalesce(waiting_working_days::text, 'null'), overdue::text, decision_working_days)
                 from approval_overview where id = _ap_k('r_odd')), 'null | false | 4',
              'AC-13: a decided request has no waiting days, is never overdue, and carries its decision working days');
select _ap_is((select concat_ws(' | ', coalesce(waiting_working_days::text, 'null'), overdue::text, decision_working_days)
                 from approval_overview where id = _ap_k('r_ext')), 'null | false | 0',
              'AC-13: a request decided the day it was sent took 0 working days');
begin;
update settings set value = '2' where key = 'escalation_working_days';
select _ap_is((select overdue::text from approval_overview where id = _ap_k('r_od3')), 'true',
              'AC-13: with escalation_working_days at 2, the 3-day request is overdue');
rollback;
begin;
insert into holidays (day, name)
select min(d)::date, 'E2E Approvals Holiday Two' from generate_series(_ap_back(4) + 1, today_ist(), interval '1 day') d
 where is_working_day(d::date);
select _ap_is((select concat_ws(' | ', waiting_working_days, overdue::text) from approval_overview where id = _ap_k('r_od4')), '3 | false',
              'AC-13: a holiday while the request waits moves the overdue day on by one');
rollback;

-- Stage 5 (T9, finding N5): working_days_between is bounded and runs as its caller
select _t(working_days_between(date '2000-01-01', date '2100-01-01') = working_days_between(date '2000-01-01', date '2000-01-01' + 3660),
          'AC-13 (T9): working_days_between counts at most 3,660 days after the start date');
select _t(not (select prosecdef from pg_proc where oid = 'public.working_days_between(date, date)'::regprocedure),
          'AC-13 (T9): working_days_between is not security definer');
begin;
set local statement_timeout = '2s';
select _t(working_days_between(date '0001-01-01', date '9999-12-31') between 0 and 3660,
          'AC-13 (T9): the widest date range (year 1 to 9999) is counted within 2 seconds');
rollback;
-- Staff read the working-day columns through approval_overview as themselves (security invoker), so the
-- view keeps working only while browsers may execute working_days_between and read the holidays
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.got', coalesce((select waiting_working_days::text from approval_overview where id = _ap_k('r_od3')), 'null'), false);
select set_config('ap.got2', coalesce((select decision_working_days::text from approval_overview where id = _ap_k('r_odd')), 'null'), false);
reset role;
select _ap_is(current_setting('ap.got'), '3', 'AC-13 (T9): staff at aal2 read a waiting request''s working days through approval_overview');
select _ap_is(current_setting('ap.got2'), '4', 'AC-13 (T9): staff at aal2 read a decided request''s decision working days through approval_overview');

-- ── 14. Price, deposit and notice types are ready for 05 (AC-14) ──────────────────────
-- The internal functions are called as postgres, with Super A's claims (browsers can't call them).
select set_config('ap.pv1', gen_random_uuid()::text, false);
select set_config('ap.pv2', gen_random_uuid()::text, false);
select set_config('ap.pv3', gen_random_uuid()::text, false);
select set_config('ap.terms_price', '{"lines": [
  {"service": "E2E Hot Desk", "location": "E2E Centre", "per": "seat", "period": "month", "quantity": 6,
   "tariff_paise": 800000, "requested_paise": 700000},
  {"service": "E2E Meeting Room", "location": "E2E Centre", "per": "hour", "period": "hour",
   "tariff_paise": 100000, "requested_paise": 100000}]}', false);
select _as('ap-super-a@example.test', 'aal2');
select set_config('ap.p_price', insert_approval_request('price_exception', null, 'proposal_version', _ap_k('pv1'), 1, null,
                  current_setting('ap.terms_price')::jsonb, 'E2E price: six seats below tariff')::text, false);
select set_config('ap.p_dep', insert_approval_request('deposit_change', null, 'proposal_version', _ap_k('pv2'), 1, null,
                  '{"deposit": {"tariff_paise": 1600000, "requested_paise": 800000, "tariff_months": 2, "requested_months": 1}}',
                  'E2E deposit: one month instead of two')::text, false);
select set_config('ap.p_notice', insert_approval_request('notice_change', null, 'proposal_version', _ap_k('pv3'), 1, null,
                  '{"notice": {"tariff_months": 2, "requested_months": 1}}', 'E2E notice: one month notice')::text, false);
select _t((select count(*) = 3 and bool_and(decision is null and requested_by = _ap_u('ap-super-a@example.test') and lead_id is null
                                             and target_type = 'proposal_version' and target_version = 1)
             from approval_requests where id in (_ap_k('p_price'), _ap_k('p_dep'), _ap_k('p_notice'))),
          'AC-14: valid price exception, deposit change and notice change terms are accepted as waiting requests');
select _t((select terms = current_setting('ap.terms_price')::jsonb from approval_requests where id = _ap_k('p_price')),
          'AC-14: the price terms are stored as sent');
select _t((select count(*) = 1 from business_events where type = 'APPROVAL_REQUESTED' and record_id = _ap_k('p_price')
             and data = jsonb_build_object('type', 'price_exception', 'lead_id', null)),
          'AC-14: APPROVAL_REQUESTED is logged for a price exception');

select _refused(format($q$select public.insert_approval_request('price_exception', null, 'proposal_version', %L, 2, null, %L, 'E2E price: all at tariff')$q$,
                       _ap_k('pv1'), '{"lines": [{"service": "E2E Hot Desk", "location": "E2E Centre", "per": "seat", "period": "month",
                                                   "tariff_paise": 800000, "requested_paise": 800000}]}'),
                'A price exception needs at least one line below the tariff.', null, 'AC-14: a price exception with every line at tariff is refused');
select _refused(format($q$select public.insert_approval_request('price_exception', null, 'proposal_version', %L, 2, null, %L, 'E2E price: half paise')$q$,
                       _ap_k('pv1'), '{"lines": [{"service": "E2E Hot Desk", "location": "E2E Centre", "per": "seat", "period": "month",
                                                   "tariff_paise": 800000, "requested_paise": 350000.5}]}'),
                'Each priced line needs the service, location, unit, period, and the tariff and asked prices in whole paise.', null,
                'AC-14: a fractional paise amount is refused');
select _refused(format($q$select public.insert_approval_request('price_exception', null, 'proposal_version', %L, 2, null, %L, 'E2E price: negative')$q$,
                       _ap_k('pv1'), '{"lines": [{"service": "E2E Hot Desk", "location": "E2E Centre", "per": "seat", "period": "month",
                                                   "tariff_paise": 800000, "requested_paise": -1}]}'),
                'Each priced line needs the service, location, unit, period, and the tariff and asked prices in whole paise.', null,
                'AC-14: a negative paise amount is refused');
select _refused(format($q$select public.insert_approval_request('deposit_change', null, 'proposal_version', %L, 2, null, %L, 'E2E deposit: same')$q$,
                       _ap_k('pv2'), '{"deposit": {"tariff_paise": 1600000, "requested_paise": 1600000}}'),
                'The asked deposit is the same as the tariff deposit.', null, 'AC-14: a deposit equal to the tariff deposit is refused');
select _refused(format($q$select public.insert_approval_request('notice_change', null, 'proposal_version', %L, 2, null, %L, 'E2E notice: same')$q$,
                       _ap_k('pv3'), '{"notice": {"tariff_months": 2, "requested_months": 2}}'),
                'A notice change must be shorter than the tariff''s notice.', null, 'AC-14: a notice equal to the tariff notice is refused');
select _refused(format($q$select public.insert_approval_request('notice_change', null, 'proposal_version', %L, 2, null, %L, 'E2E notice: longer')$q$,
                       _ap_k('pv3'), '{"notice": {"tariff_months": 2, "requested_months": 3}}'),
                'A notice change must be shorter than the tariff''s notice.', null, 'AC-14: a notice longer than the tariff notice is refused');
select _refused(format($q$select public.insert_approval_request('price_exception', null, 'proposal_version', %L, 2, null, %L, 'E2E price: extra key')$q$,
                       _ap_k('pv1'), '{"lines": [{"service": "E2E Hot Desk", "location": "E2E Centre", "per": "seat", "period": "month",
                                                   "tariff_paise": 800000, "requested_paise": 700000}], "discount": 5}'),
                'Unknown approval terms.', null, 'AC-14: an unknown terms key is refused');
select _refused(format($q$select public.insert_approval_request('price_exception', null, 'proposal_version', %L, 1, null, %L, 'E2E price: second waiting')$q$,
                       _ap_k('pv1'), current_setting('ap.terms_price')),
                'A request for this is already waiting.', 'approval_waiting_exists',
                'AC-14: a second waiting request for the same proposal version is refused (approval_waiting_exists)');

select _as('ap-super-b@example.test', 'fresh');
set role authenticated;
select public.decide_approval(_ap_k('p_price'), 'approved', 'E2E approve: price agreed');
reset role;
select _ap_is(approved_request_for('proposal_version', _ap_k('pv1'), 1)::text, _ap_k('p_price')::text,
              'AC-14: once approved, approved_request_for returns the request for that version');
select _t(approved_request_for('proposal_version', _ap_k('pv1'), 2) is null, 'AC-14: approved_request_for returns null for another version');
select _t(approved_request_for('proposal_version', _ap_k('pv2'), 1) is null, 'AC-14: approved_request_for returns null for a waiting request');
select set_config('ap.w', (select coalesce(max(id), 0) from audit_events)::text, false);
select _as('ap-super-a@example.test', 'aal2');
select void_approval(_ap_k('p_price'), 'E2E void: the version was replaced');
select _t(approved_request_for('proposal_version', _ap_k('pv1'), 1) is null, 'AC-14: after void_approval, approved_request_for returns null');
select _ap_is((select concat_ws(' | ', status, void_reason) from approval_overview where id = _ap_k('p_price')),
              'voided | E2E void: the version was replaced', 'AC-14: approval_overview shows the request as voided, with the reason');
select _t((select count(*) = 1 from business_events where type = 'APPROVAL_VOIDED' and record_id = _ap_k('p_price'))
          and (select count(*) = 1 from audit_events where id > current_setting('ap.w')::bigint and entity = 'approval_requests'
                 and action = 'update' and entity_id = _ap_k('p_price')::text and reason = 'E2E void: the version was replaced'),
          'AC-14: APPROVAL_VOIDED is logged, and the audit row carries the void reason');
select _refused(format($q$select public.void_approval(%L, 'E2E void: again')$q$, _ap_k('p_price')),
                'Only a live approval can be cancelled.', null, 'AC-14: voiding twice is refused');
select _refused(format($q$select public.void_approval(%L, 'E2E void: an extension')$q$, _ap_k('r_ext')),
                'An extension can''t be cancelled.', null, 'AC-14: an extension cannot be voided');

-- Browsers: EXECUTE on exactly the four browser functions; none on the 15 internal ones. anon and service_role: nothing.
with f(sig, browser) as (values
  ('public.approval_request_guard()', false), ('public.approval_self_guard()', false), ('public.close_approvals_on_lead_closed()', false),
  ('public.refuse(text, text)', false), ('public.refuse_if_decided(public.approval_requests, text)', false),
  ('public.approval_type_label(text)', false), ('public.staff_name(uuid)', false), ('public.other_super_admins(uuid)', false),
  ('public.ist_date_text(date)', false), ('public.ist_time_text(timestamptz)', false), ('public.json_num(jsonb)', false),
  ('public.check_approval_terms(text, jsonb)', false),
  ('public.insert_approval_request(text, uuid, text, uuid, integer, date, jsonb, text)', false),
  ('public.approved_request_for(text, uuid, integer)', false), ('public.void_approval(uuid, text)', false),
  ('public.working_days_between(date, date)', true), ('public.request_lead_extension(uuid, date, text)', true),
  ('public.decide_approval(uuid, text, text)', true), ('public.withdraw_approval(uuid, text)', true)),
g as (
  select sig, browser, to_regprocedure(sig) as p from f),
bad as (
  select sig || ': ' || case when p is null then 'missing'
                             else concat_ws(', ',
                                    case when has_function_privilege('authenticated', p, 'EXECUTE') <> browser
                                         then 'authenticated execute ' || has_function_privilege('authenticated', p, 'EXECUTE') end,
                                    case when has_function_privilege('anon', p, 'EXECUTE') then 'anon execute true' end,
                                    case when has_function_privilege('service_role', p, 'EXECUTE') then 'service_role execute true' end) end as b
    from g)
select _ap_is((select string_agg(b, '; ' order by b) from bad where b !~ ': $'), null,
              'AC-14: authenticated executes exactly the 4 browser functions and none of the 15 internal ones; anon and service_role none');

-- ── 16. The lead page plan: the ext aggregate runs once (AC-16) ───────────────────────
-- 2,018 leads in all (the D4 shape: one call/no_answer each), 20 with an approved extension, read by aal2 staff.
begin;
insert into public.leads (contact_name, company, email, source, owner_id, next_followup)
select format('E2E Approvals Plan Contact %s', lpad(g::text, 4, '0')), 'E2E Approvals Plan Co',
       format('ap-plan-%s@example.test', lpad(g::text, 4, '0')), 'website', s.user_id, public.today_ist() + (g % 30)
  from public.staff_users s, generate_series(1, 2018 - (select count(*)::int from public.leads)) g
 where s.email = 'ap-staff@example.test';
insert into public.lead_activities (lead_id, kind, outcome, note, at)
select id, 'call', 'no_answer', 'E2E Approvals plan activity', now() - interval '1 day'
  from public.leads where email like 'ap-plan-%@example.test';
insert into public.approval_requests (type, lead_id, target_type, target_id, extend_until, reason, requested_by, requested_at,
                                      decision, decision_reason, decided_by, decided_at)
select 'lead_extension', id, 'lead', id, public.today_ist() + 5, 'E2E Approvals plan request', _ap_u('ap-staff@example.test'),
       now() - interval '2 days', 'approved', 'E2E Approvals plan decision', _ap_u('ap-super-b@example.test'), now() - interval '1 day'
  from public.leads where email like 'ap-plan-%@example.test' order by email limit 20;
analyze public.leads, public.lead_activities, public.approval_requests;

select _as('ap-staff@example.test', 'aal2');
set role authenticated;
do $$ declare j json; begin
  execute 'explain (analyze, format json) select * from public.lead_overview '
       || 'order by next_followup asc nulls last, id asc offset 0 limit 1000' into j;
  perform set_config('ap.plan', j::text, false);
end $$;
reset role;

select _t((select count(*) from public.leads) = 2018
          and (nullif(current_setting('ap.plan', true), '')::jsonb -> 0 -> 'Plan' ->> 'Actual Rows')::bigint = 1000,
          'AC-16 plan: aal2 staff reads a full first page of 1000 out of 2018 leads');
-- The ext aggregate is the Aggregate node over approval_requests that is not inside a SubPlan; act likewise
-- over lead_activities. The two unanswered_attempts sub-selects are SubPlans by design and are left out.
with recursive n(node, in_sub) as (
  select nullif(current_setting('ap.plan', true), '')::jsonb -> 0 -> 'Plan', false
  union all
  select c, n.in_sub or c ->> 'Parent Relationship' = 'SubPlan'
    from n cross join lateral jsonb_array_elements(coalesce(n.node -> 'Plans', '[]')) c),
agg as (
  select rel, (node ->> 'Actual Loops')::bigint as loops
    from n cross join (values ('approval_requests'), ('lead_activities')) r(rel)
   where not in_sub and node ->> 'Node Type' = 'Aggregate'
     and jsonb_path_exists(node, 'strict $.**."Relation Name" ? (@ == $r)', jsonb_build_object('r', rel)))
select _ap_is((select string_agg(rel || ' ' || loops, ', ' order by rel, loops) from agg),
              'approval_requests 1, lead_activities 1',
              'AC-16 plan: the ext aggregate over approval_requests and the act aggregate each run once (Actual Loops = 1)');
rollback;

-- ── 22. A second extension (AC-22) ─────────────────────────────────────────────────────
select set_config('ap.second', _ap_lead(29, 'ap-staff@example.test', interval '10 days')::text, false);
select _ap_dated(_ap_k('second'), 'ap-staff@example.test', now() - interval '9 days', today_ist() - 1,
                 'approved', 'ap-super-b@example.test', now() - interval '8 days');
select _ap_calls(_ap_k('second'), 4, now() - interval '7 days');
select _t(_ap_flag(_ap_k('second'))
          and (select extension_count = 1 and not extension_active from lead_extension_state where lead_id = _ap_k('second')),
          'AC-22 setup: the first extension ended yesterday and four calls since then flag the lead again');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select set_config('ap.r_second', public.request_lead_extension(_ap_k('second'), today_ist() + 6, 'E2E reason: a new decision maker joins')::text, false);
reset role;
select _as('ap-super-b@example.test', 'fresh');
set role authenticated;
select public.decide_approval(_ap_k('r_second'), 'approved', 'E2E approve: second extension');
reset role;
select _ap_is((select concat_ws(' | ', extension_count, (extended_until = today_ist() + 6)::text, extension_active::text)
                 from lead_extension_state where lead_id = _ap_k('second')),
              '2 | true | true', 'AC-22: a second request is accepted and approved; 2 extensions, extended until the second end date');
select _t((select unanswered_attempts = 0 and not close_or_extend from lead_overview where id = _ap_k('second')),
          'AC-22: calls between the two approvals no longer count, and the lead is not flagged');
select _ap_calls(_ap_k('second'), 2, (select decided_at from approval_requests where id = _ap_k('r_second')) + interval '1 minute');
select _t((select unanswered_attempts = 2 and not close_or_extend from lead_overview where id = _ap_k('second')),
          'AC-22: unanswered calls count only after the second approval time');
select _as('ap-staff@example.test', 'aal2');
set role authenticated;
select _refused(format($q$select public.request_lead_extension(%L, %L, 'E2E reason: a third ask too soon')$q$, _ap_k('second'), today_ist() + 10),
                'This lead isn''t flagged any more, so it doesn''t need more time.', 'lead_not_flagged',
                'AC-22 (Q8): asking again while the second extension is active is refused (lead_not_flagged)');
reset role;
select set_config('request.jwt.claims', '', false);
