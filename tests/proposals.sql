-- 05 (spec FR-1; AC-1 to AC-14, AC-16 DB, AC-17, AC-19, AC-20, NFR-02 plan): proposals in the database.
-- Runs after approvals.sql. Run: ./tests/run.sh. Written from the ACs and the spec's Test strategy ("Detail: DB checks").
-- Everything here is made up: "E2E Proposals ..." names, @example.test addresses, no phone numbers, round amounts.
-- §1–§11, §13, §14 and §15 are committed (except the tariff, setting and back-dated fixtures, which run inside
-- begin … rollback), so run.sh's migration re-run at the end runs with proposal rows present. §16 runs inside a
-- rollback. The end of the file leaves the fixtures tests/proposals-race.sh uses (found by their notes and reasons).
-- Every `set role authenticated` has its own `reset role`; results travel back to postgres with set_config.
-- `ok` lines are fixed strings: exact copy is compared inside each check, and only a failure prints the values
-- (the other-super-admins text holds foundation.sql's @pulsebay.in users, which must never reach an `ok` line).
-- Every 05 relation is written schema-qualified, so before FR-1 each check fails on `relation "public.…"` or
-- `function public.…(…)` not existing. ON_ERROR_STOP is not set here: run.sh passes -v ON_ERROR_STOP=1.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

-- ── 0. Made-up personas, catalogue, leads and helpers ─────────────────────────────────
insert into auth.users (email) values
  ('pp-super-a@example.test'), ('pp-super-b@example.test'), ('pp-staff@example.test'), ('pp-staff-2@example.test'),
  ('pp-landlord@example.test'), ('pp-disabled@example.test'), ('pp-unknown@example.test');
insert into public.staff_users (user_id, email, full_name, role, status)
select u.id, u.email, v.full_name, v.role::public.staff_role, v.status::public.user_status
  from auth.users u
  join (values ('pp-super-a@example.test',  'E2E Proposals Super A',   'super_admin', 'active'),
               ('pp-super-b@example.test',  'E2E Proposals Super B',   'super_admin', 'active'),
               ('pp-staff@example.test',    'E2E Proposals Staff',     'staff',       'active'),
               ('pp-staff-2@example.test',  'E2E Proposals Staff Two', 'staff',       'active'),
               ('pp-landlord@example.test', 'E2E Proposals Landlord',  'landlord',    'active'),
               ('pp-disabled@example.test', 'E2E Proposals Disabled',  'staff',       'disabled')) v(email, full_name, role, status)
    on v.email = u.email;

insert into public.locations (code, name, active) values
  ('PPX1', 'E2E Proposals Centre', true), ('PPX2', 'E2E Proposals Annexe', true), ('PPX3', 'E2E Proposals Closed', false);
-- A version can only be sent when each location has a billing firm (11)
insert into public.location_billing_models (location_id, operating_entity_id, model, effective_from, reason)
select l.id, e.id, 'pulsebay_billed', public.today_ist() - 400, 'E2E' from public.locations l, public.operating_entities e where l.code like 'PPX_' and e.code = 'PBPL';
insert into public.staff_user_locations (user_id, location_id)
select s.user_id, l.id from public.staff_users s, public.locations l where s.email = 'pp-landlord@example.test' and l.code = 'PPX1';
insert into public.services (code, name, term, price_basis) values
  ('pp_seat', 'E2E Proposals Seat', 'long', 'per_seat'), ('pp_cabin', 'E2E Proposals Cabin', 'long', 'per_cabin'),
  ('pp_desk', 'E2E Proposals Desk', 'long', 'per_desk'), ('pp_suite', 'E2E Proposals Suite', 'long', 'per_seat'),
  ('pp_day_pass', 'E2E Proposals Day Pass', 'short', 'per_seat');
-- Tariffs started 30 days ago, so a test can start a new version today (set_tariff refuses a second start on one day)
insert into public.tariffs (service_code, location_id, unit, price_paise, deposit_kind, deposit_months, deposit_paise,
                            notice_months, min_commitment_months, min_quantity, capacity_note, effective_from, reason)
select v.svc, (select id from public.locations where code = v.loc), v.unit, v.price, v.dkind, v.dmonths, v.dpaise,
       v.notice, v.mincommit, v.minqty, v.cap, public.today_ist() - 30, 'E2E Proposals catalogue'
  from (values ('pp_seat',     null,   'month',  450000, 'months', 1.0,  null::bigint, null::numeric, 0,  1, ''),
               ('pp_seat',     'PPX1', 'month',  400000, 'months', 1.0,  null,         null,          0,  1, ''),
               ('pp_seat',     'PPX1', 'day',     30000, 'none',   null, null,         null,          0,  1, ''),
               ('pp_seat',     'PPX3', 'month',  380000, 'months', 1.0,  null,         null,          0,  1, ''),
               ('pp_cabin',    null,   'month', 1300000, 'months', 2.0,  null,         2.0,           0,  1, 'E2E capacity: four cabins'),
               ('pp_desk',     null,   'month',  600000, 'fixed',  null, 1800000,      1.0,           0,  1, ''),
               ('pp_suite',    null,   'month', 5000000, 'none',   null, null,         null,          12, 5, ''),
               ('pp_day_pass', null,   'day',     50000, 'none',   null, null,         null,          0,  1, ''))
       v(svc, loc, unit, price, dkind, dmonths, dpaise, notice, mincommit, minqty, cap);

-- Helpers. Anything that reads a 05 object is plpgsql, so it is resolved when it runs, not when it is made.
create function public._pp_u(p_email text) returns uuid language sql stable as
  $$ select user_id from public.staff_users where email = p_email $$;
create function public._pp_k(p_key text) returns uuid language sql stable as
  $$ select nullif(current_setting('pp.' || p_key, true), '')::uuid $$;
create function public._pp_s(p_key text) returns text language sql stable as $$ select current_setting('pp.' || p_key, true) $$;
create function public._pp_loc(p_code text) returns uuid language sql stable security definer set search_path = public as $$ select id from public.locations where code = p_code $$;
-- India date and time as the spec's copy prints them ("2 Jan 2027", "3 Dec 2026, 4:10 pm")
create function public._pp_d(p date) returns text language sql immutable as $$ select to_char(p, 'FMDD Mon YYYY') $$;
create function public._pp_t(p timestamptz) returns text language sql stable as
  $$ select to_char(p at time zone 'Asia/Kolkata', 'FMDD Mon YYYY, FMHH12:MI am') $$;
-- The read settings (§0): the follow-up plan, its first day, the validity days
create function public._pp_days() returns int[] language sql stable as $$ select current_setting('pp.days')::int[] $$;
create function public._pp_first() returns int language sql stable as $$ select (current_setting('pp.days')::int[])[1] $$;
create function public._pp_valid() returns int language sql stable as $$ select current_setting('pp.validity')::int $$;
-- The tariff a line must be priced on (an oracle written here, not tariff_on): today's month tariff, the location's own first
create function public._pp_tid(p_svc text, p_loc text) returns uuid language sql stable security definer set search_path = public as $$
  select t.id from tariffs t
   where t.service_code = p_svc and t.unit = 'month'
     and (t.location_id = (select id from locations where code = p_loc) or t.location_id is null)
     and t.effective_from <= today_ist() and (t.effective_to is null or t.effective_to >= today_ist())
   order by (t.location_id is null), t.effective_from desc limit 1
$$;
-- The active super admins other than the caller, built here (never by calling other_super_admins)
create function public._pp_deciders(p_email text) returns text language sql stable security definer set search_path = public as $$
  select string_agg(coalesce(nullif(full_name, ''), email), ' or ' order by coalesce(nullif(full_name, ''), email))
    from staff_users where role = 'super_admin' and status = 'active' and email <> p_email
$$;

-- Exact comparison: the values are printed only when they differ
create function public._pp_is(p_got text, p_want text, p_label text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL: % (got: %; want: %)', p_label, coalesce(p_got, 'null'), coalesce(p_want, 'null');
  end if;
  raise notice 'ok  %', p_label;
end $$;

-- Editor JSON: a line and a body
create function public._pp_line(p_svc text, p_loc text, p_qty numeric, p_price numeric default null) returns jsonb
language sql stable as $$
  select jsonb_build_object('service_code', p_svc, 'location_id', public._pp_loc(p_loc), 'quantity', p_qty, 'price_paise', p_price)
$$;
create function public._pp_body(p_lines jsonb, p_extra jsonb default '{}') returns jsonb language sql immutable as
  $$ select jsonb_build_object('lines', p_lines, 'availability_note', '') || p_extra $$;
-- The usual two lines: 6 seats at E2E Proposals Centre (own price, or p_seat) and 1 cabin at the tariff
create function public._pp_two(p_seat numeric default null, p_extra jsonb default '{}') returns jsonb language sql stable as $$
  select public._pp_body(jsonb_build_array(public._pp_line('pp_seat', 'PPX1', 6, p_seat), public._pp_line('pp_cabin', 'PPX1', 1)), p_extra)
$$;

-- A made-up lead owned by E2E Proposals Staff, with a follow-up tomorrow
create function public._pp_lead(p_n int) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.leads (contact_name, company, email, source, owner_id, next_followup)
  values (format('E2E Proposals Contact %s', p_n), 'E2E Proposals Co', format('pp-lead-%s@example.test', p_n), 'website',
          public._pp_u('pp-staff@example.test'), public.today_ist() + 1)
  returning id into v;
  return v;
end $$;

-- Versions, requests and fields by fixture key
create function public._pp_v(p_key text, p_n int) returns uuid language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  select id into v from public.proposal_versions where proposal_id = public._pp_k(p_key) and version_no = p_n;
  if v is null then raise exception 'FAIL setup: version % of proposal % not found', p_n, p_key; end if;
  return v;
end $$;
create function public._pp_vf(p_key text, p_n int, p_col text) returns text language plpgsql stable security definer set search_path = public as $$
declare r text;
begin
  execute format('select %s::text from public.proposal_versions where id = $1', p_col) into r using public._pp_v(p_key, p_n);
  return r;
end $$;
create function public._pp_ref(p_key text) returns text language plpgsql stable security definer set search_path = public as $$
begin
  return (select ref from public.proposals where id = public._pp_k(p_key));
end $$;
-- The newest request for a version (through public.proposals, so it needs FR-1)
create function public._pp_req(p_key text, p_n int) returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  return (select r.id from public.approval_requests r join public.proposals p on p.id = r.target_id
           where p.id = public._pp_k(p_key) and r.target_type = 'proposal_version' and r.target_version = p_n
           order by r.requested_at desc limit 1);
end $$;
-- What the view says, read as postgres with E2E Proposals Staff's claims (tariff_on answers staff only)
create function public._pp_view(p_v uuid, p_col text) returns text language plpgsql security definer set search_path = public as $$
declare r text; v_claims text := current_setting('request.jwt.claims', true);
begin
  perform public._as('pp-staff@example.test', 'aal2');
  execute format('select %s::text from public.proposal_version_overview where id = $1', p_col) into r using p_v;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), false);
  return r;
end $$;
create function public._pp_sb(p_key text, p_n int) returns text language plpgsql security definer set search_path = public as $$
begin
  return public._pp_view(public._pp_v(p_key, p_n), 'status') || '/' || coalesce(public._pp_view(public._pp_v(p_key, p_n), 'send_blocker'), '-');
end $$;
-- Lead facts
create function public._pp_lf(p_key text, p_col text) returns text language plpgsql stable security definer set search_path = public as $$
declare r text;
begin
  execute format('select %s::text from public.leads where id = (select lead_id from public.proposals where id = $1)', p_col)
    into r using public._pp_k(p_key);
  return r;
end $$;
-- Notes on a proposal's lead (read through public.proposals)
create function public._pp_notes(p_key text) returns int language plpgsql stable security definer set search_path = public as $$
begin
  return (select count(*)::int from public.lead_activities where lead_id = (select lead_id from public.proposals where id = public._pp_k(p_key)));
end $$;
create function public._pp_has_note(p_key text, p_note text) returns int language plpgsql stable security definer set search_path = public as $$
begin
  return (select count(*)::int from public.lead_activities
           where lead_id = (select lead_id from public.proposals where id = public._pp_k(p_key)) and kind = 'update' and note = p_note);
end $$;
-- The one business event of a type for a record: "<count>:<data>"
create function public._pp_event(p_type text, p_record uuid) returns text language sql stable security definer set search_path = public as $$
  select count(*)::text || ':' || coalesce(max(data::text), '') from public.business_events where type = p_type and record_id = p_record
$$;

-- Actions as the caller (security invoker): each keeps what it made in a pp.<key> setting
create function public._pp_new(p_key text, p_body jsonb) returns void language plpgsql as $$
begin
  perform set_config('pp.' || p_key, public.create_proposal(public._pp_k('l_' || p_key), p_body)::text, false);
end $$;
create function public._pp_new_on(p_key text, p_lead text, p_body jsonb) returns void language plpgsql as $$
begin
  perform set_config('pp.' || p_key, public.create_proposal(public._pp_k('l_' || p_lead), p_body)::text, false);
end $$;
create function public._pp_save(p_key text, p_n int, p_body jsonb) returns void language plpgsql as $$
begin
  perform public.save_proposal_draft(public._pp_v(p_key, p_n), p_body, public._pp_vf(p_key, p_n, 'updated_at')::timestamptz);
end $$;
create function public._pp_start(p_key text) returns void language plpgsql as $$
begin
  perform public.start_proposal_version(public._pp_k(p_key));
end $$;
create function public._pp_ask(p_key text, p_n int, p_reason text default 'E2E Proposals: please approve this price') returns void
language plpgsql as $$
begin
  perform set_config('pp.r_' || p_key, public.request_proposal_approval(public._pp_v(p_key, p_n), p_reason)::text, false);
end $$;
create function public._pp_send(p_key text, p_n int, p_valid date default null, p_note text default null) returns void language plpgsql as $$
begin
  perform public.mark_proposal_sent(public._pp_v(p_key, p_n), p_valid, p_note);
end $$;
create function public._pp_decide(p_key text, p_n int, p_decision text, p_reason text default 'E2E Proposals decision') returns void
language plpgsql as $$
begin
  perform public.decide_approval(public._pp_req(p_key, p_n), p_decision, p_reason);
end $$;
create function public._pp_withdraw(p_key text, p_n int) returns void language plpgsql as $$
begin
  perform public.withdraw_approval(public._pp_req(p_key, p_n), 'E2E Proposals withdrawn');
end $$;
create function public._pp_discard(p_key text, p_n int, p_reason text default null) returns void language plpgsql as $$
begin
  perform public.discard_proposal_version(public._pp_v(p_key, p_n), p_reason);
end $$;
create function public._pp_outcome(p_key text, p_n int, p_outcome text, p_reason text, p_detail text, p_note text) returns void
language plpgsql as $$
begin
  perform public.record_proposal_outcome(public._pp_v(p_key, p_n), p_outcome, p_reason, p_detail, p_note);
end $$;

-- Statements a refusal check runs (types written out, so a missing function names its exact signature)
create function public._pp_q_create(p_lead uuid, p_body jsonb) returns text language sql immutable as
  $$ select format('select public.create_proposal(%L::uuid, %L::jsonb)', p_lead, p_body) $$;
create function public._pp_q_save(p_key text, p_n int, p_body jsonb, p_seen timestamptz default null) returns text
language plpgsql stable as $$
begin
  return format('select public.save_proposal_draft(%L::uuid, %L::jsonb, %L::timestamptz)', public._pp_v(p_key, p_n), p_body,
                coalesce(p_seen, public._pp_vf(p_key, p_n, 'updated_at')::timestamptz));
end $$;
create function public._pp_q_start(p_key text) returns text language plpgsql stable as $$
begin
  perform public._pp_v(p_key, 1);
  return format('select public.start_proposal_version(%L::uuid)', public._pp_k(p_key));
end $$;
create function public._pp_q_ask(p_key text, p_n int, p_reason text default 'E2E Proposals: please approve this price') returns text
language plpgsql stable as $$
begin
  return format('select public.request_proposal_approval(%L::uuid, %L::text)', public._pp_v(p_key, p_n), p_reason);
end $$;
create function public._pp_q_send(p_key text, p_n int, p_valid date default null, p_note text default null) returns text
language plpgsql stable as $$
begin
  return format('select public.mark_proposal_sent(%L::uuid, %L::date, %L::text)', public._pp_v(p_key, p_n), p_valid, p_note);
end $$;
create function public._pp_q_outcome(p_key text, p_n int, p_outcome text, p_reason text default null, p_detail text default null,
                                     p_note text default 'E2E Proposals outcome note') returns text language plpgsql stable as $$
begin
  return format('select public.record_proposal_outcome(%L::uuid, %L::text, %L::text, %L::text, %L::text)',
                public._pp_v(p_key, p_n), p_outcome, p_reason, p_detail, p_note);
end $$;
create function public._pp_q_discard(p_key text, p_n int, p_reason text default null) returns text language plpgsql stable as $$
begin
  return format('select public.discard_proposal_version(%L::uuid, %L::text)', public._pp_v(p_key, p_n), p_reason);
end $$;

-- What every refusal must leave unchanged (read as postgres, whoever calls): seven row counts, then every
-- lead's stage and next follow-up
create function public._pp_counts() returns text language plpgsql security definer set search_path = public as $$
begin
  return format('requests %s, activities %s, audit %s, events %s, proposals %s, versions %s, lines %s, leads %s',
                (select count(*) from approval_requests), (select count(*) from lead_activities),
                (select count(*) from audit_events), (select count(*) from business_events),
                (select count(*) from public.proposals), (select count(*) from public.proposal_versions),
                (select count(*) from public.proposal_lines),
                (select md5(string_agg(id::text || stage || coalesce(next_followup::text, '-'), ',' order by id)) from leads));
end $$;

-- A refusal: the statement must fail with exactly this message and hint (null: no hint), and nothing may change.
-- Runs the statement as the caller (security invoker).
create function public._pp_refused(p_sql text, p_msg text, p_hint text, p_label text) returns void language plpgsql as $$
declare v_before text := public._pp_counts(); v_after text; v_msg text; v_hint text; v_refused boolean := false;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_msg = message_text, v_hint = pg_exception_hint;
    v_refused := true;
  end;
  if not v_refused then raise exception 'FAIL (should have been refused): %', p_label; end if;
  v_after := public._pp_counts();
  if v_msg is distinct from p_msg or nullif(v_hint, '') is distinct from p_hint or v_after <> v_before then
    raise exception 'FAIL: % (message: %; want: %; hint: %; want: %; before: %; after: %)', p_label, v_msg, p_msg,
      coalesce(nullif(v_hint, ''), 'none'), coalesce(p_hint, 'none'), v_before, v_after;
  end if;
  raise notice 'ok  %', p_label;
end $$;

-- A direct write the named check constraint must refuse
create function public._pp_violates(p_sql text, p_constraint text, p_label text) returns void language plpgsql as $$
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

-- Try to send a version as E2E Proposals Staff and undo it: 'sent' if it would succeed, else the refusal's hint
create function public._pp_try_send(p_v uuid) returns text language plpgsql as $$
declare v_msg text; v_hint text;
begin
  begin
    perform public.mark_proposal_sent(p_v, null, null);
    raise exception 'pp: would be sent';
  exception when others then
    get stacked diagnostics v_msg = message_text, v_hint = pg_exception_hint;
  end;
  return case when v_msg = 'pp: would be sent' then 'sent' else coalesce(nullif(v_hint, ''), 'no hint: ' || v_msg) end;
end $$;
-- AC-13 on every version of every made-up proposal: send_blocker null ⇔ sending works, and each blocker pairs with its code
create function public._pp_pairing() returns text language plpgsql security definer set search_path = public as $$
declare v_claims text := current_setting('request.jwt.claims', true); r record; v_got text; v_want text; v_bad text := ''; n int := 0;
begin
  perform public._as('pp-staff@example.test', 'aal2');
  for r in select o.id, o.ref, o.version_no, o.send_blocker from public.proposal_version_overview o
             join public.leads l on l.id = o.lead_id where l.company = 'E2E Proposals Co' order by o.ref, o.version_no loop
    n := n + 1;
    v_got := public._pp_try_send(r.id);
    v_want := case r.send_blocker when null then 'sent' when 'discarded' then 'proposal_discarded' when 'sent' then 'already_sent'
                                  when 'not_current' then 'version_not_current' when 'waiting' then 'approval_waiting_exists'
                                  when 'accepted' then 'proposal_accepted'
                                  else r.send_blocker end;
    if r.send_blocker is null then v_want := 'sent'; end if;
    if v_got is distinct from v_want then
      v_bad := v_bad || format('%s v%s: blocker %s, sending gave %s; ', r.ref, r.version_no, coalesce(r.send_blocker, 'null'), v_got);
    end if;
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), false);
  return format('%s versions; %s', n, v_bad);
end $$;

do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like '\_pp\_%' loop
    execute format('grant execute on function %s to authenticated, anon', f);
  end loop;
end $$;

-- Settings read once (settings.sql leaves its own values; nothing here assumes 2, 5, 10, 20 or 30)
select set_config('pp.days', (select array_agg((x #>> '{}')::int order by (x #>> '{}')::int)::text
                                from public.settings, jsonb_array_elements(value) x where key = 'followup_days_after_proposal'), false);
select set_config('pp.validity', (select value #>> '{}' from public.settings where key = 'proposal_validity_days'), false);
select set_config('pp.terms', (select value #>> '{}' from public.settings where key = 'proposal_terms'), false);
select _t(_pp_s('days') ~ '^\{\d+(,\d+)*\}$', 'proposals setup: the follow-up plan setting is read as a list of whole days');
select _t(_pp_s('validity') ~ '^\d+$', 'proposals setup: the validity setting is read as a whole number of days');
select _t(length(_pp_s('terms')) > 0, 'proposals setup: the standard terms setting is read');
select _t((select count(*) = 6 from public.staff_users where email like 'pp-%@example.test'), 'proposals setup: six made-up personas, one disabled, and one user with no account');
select _t((select count(*) = 3 from public.locations where code like 'PPX_')
          and (select count(*) = 5 from public.services where code like 'pp\_%')
          and (select count(*) = 8 from public.tariffs where service_code like 'pp\_%'),
          'proposals setup: the made-up catalogue: three locations (one closed), five services (one short-term), eight tariffs');

-- One made-up lead per fixture, each owned by E2E Proposals Staff
select set_config('pp.l_' || k, _pp_lead(i::int)::text, false)
  from unnest(array['a1', 'a1s', 'e2', 'e2a', 'e2s', 'm3', 'k4', 'at', 'd8', 'w9', 's10', 'x11', 'r13', 'c14', 'rd', 'mq',
                    'cv15', 'cl16', 'st18', 'dv19', 'dp20', 'si21', 'ac22', 'dc24', 'dn25', 'ex', 'ds26', 'dn27', 'dd28',
                    'ap29', 'rj30', 'won31', 'lost32', 'vd', 'rc1', 'rc2', 'rc3', 'rc4', 'rc5', 'rc6', 'rc7']) with ordinality t(k, i);
select _t((select count(*) = 41 from public.leads where company = 'E2E Proposals Co' and stage = 'new'),
          'proposals setup: 41 made-up open leads');

-- ── 1. Build from tariffs (AC-1) and the price list (AC-20) ─────────────────────────────
select _as('pp-staff-2@example.test', 'aal2');
set role authenticated;
select _pp_new('a1', _pp_two(null, '{"availability_note": "  E2E Proposals: four cabins free in March  "}'));
reset role;

select _pp_is((select format('%s|%s|%s|%s|%s|%s', p.ref ~ '^PR-\d{5}$', p.lead_id = _pp_k('l_a1'),
                             p.created_by = _pp_u('pp-staff-2@example.test'),
                             (select count(*) from public.proposal_versions x where x.proposal_id = p.id), v.version_no,
                             v.created_by = _pp_u('pp-staff-2@example.test') and v.frozen_at is null and v.sent_at is null
                             and v.discarded_at is null)
                 from public.proposals p join public.proposal_versions v on v.proposal_id = p.id where p.id = _pp_k('a1')),
              't|t|t|1|1|t',
              'AC-1: a staff user who does not own the lead creates a proposal: a PR- ref, and version 1 a draft prepared by them');
select _pp_is((select string_agg(format('%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s', position, service_name, location_name, per,
                                        quantity, tariff_paise, price_paise, gst_percent, deposit_months, tariff_deposit_paise,
                                        notice_months, min_commitment_months, min_quantity), '; ' order by position)
                 from public.proposal_lines where version_id = _pp_v('a1', 1)),
              '1|E2E Proposals Seat|E2E Proposals Centre|seat|6|400000|400000|18.00|1.0|2400000|0.0|0|1; '
              || '2|E2E Proposals Cabin|E2E Proposals Centre|cabin|1|1300000|1300000|18.00|2.0|2600000|2.0|0|1',
              'AC-1: each line copies the tariff price, GST, deposit, notice, minimums, names and unit word; a line with no price takes the tariff');
select _as('pp-staff@example.test', 'aal2');
select _pp_is((select string_agg(format('%s|%s|%s', l.tariff_id = _pp_tid(l.service_code, c.code),
                                        l.tariff_id = (public.tariff_on(l.service_code, l.location_id, 'month', public.today_ist())).id,
                                        (select t.location_id is not null from public.tariffs t where t.id = l.tariff_id)), '; ' order by l.position)
                 from public.proposal_lines l join public.locations c on c.id = l.location_id where l.version_id = _pp_v('a1', 1)),
              't|t|t; t|t|f',
              'AC-1: each line records the tariff version tariff_on picks: the location''s own price, else the all-locations price');
select _pp_is((select format('%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s', deposit_paise, notice_months, coalesce(term_months::text, '-'),
                             tariff_deposit_paise, tariff_notice_months, min_term_months, coalesce(approval_type, '-'), approval_terms,
                             availability_note, terms_text = _pp_s('terms'), carried_approval_id is null)
                 from public.proposal_versions where id = _pp_v('a1', 1)),
              '5000000|2.0|-|5000000|2.0|0|-|{}|E2E Proposals: four cabins free in March|t|t',
              'AC-1: with no deposit or notice given, the version takes the tariff deposit and the longest notice (T12), the trimmed note and the standard terms');
select _pp_is(_pp_event('PROPOSAL_CREATED', _pp_k('a1')),
              '1:' || jsonb_build_object('lead_id', _pp_k('l_a1'), 'ref', _pp_ref('a1'))::text,
              'AC-1: PROPOSAL_CREATED is logged once with the lead and the ref');
select _pp_is((select record_type || '|' || (actor = _pp_u('pp-staff-2@example.test'))::text from public.business_events
                where type = 'PROPOSAL_CREATED' and record_id = _pp_k('a1') and record_type is not null
                  and exists (select 1 from public.proposals where id = _pp_k('a1'))),
              'proposal|true', 'AC-1: the event names the proposal and the person who made it');
select _pp_is(_pp_notes('a1')::text, '0', 'AC-1: making a proposal writes no lead note');

select _as('pp-super-a@example.test', 'aal2');
set role authenticated;
select _pp_new('a1s', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX2', 1), _pp_line('pp_desk', 'PPX2', 2))));
reset role;
select _pp_is((select string_agg(format('%s|%s|%s|%s|%s', service_name, location_name, price_paise, tariff_deposit_paise,
                                        (select t.location_id is null from public.tariffs t where t.id = tariff_id)), '; ' order by position)
                 from public.proposal_lines where version_id = _pp_v('a1s', 1)),
              'E2E Proposals Seat|E2E Proposals Annexe|450000|450000|t; E2E Proposals Desk|E2E Proposals Annexe|600000|3600000|t',
              'AC-1: a super admin creates one too; with no own price the all-locations price applies; a fixed deposit counts per unit (D-1)');
select _pp_is((select format('%s|%s', deposit_paise, created_by = _pp_u('pp-super-a@example.test'))
                 from public.proposal_versions where id = _pp_v('a1s', 1)),
              '4050000|t', 'AC-1: the super admin''s version: the tariff deposit of both lines, prepared by them');

select _as('pp-staff@example.test', 'aal2');
select set_config('pp.pl', (select string_agg(format('%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s', location_code, service_code,
                                                               location_price::int, per, price_paise, gst_percent, deposit_kind,
                                                               deposit_months, deposit_paise, notice_months, min_commitment_months,
                                                               min_quantity), '; ' order by location_code, service_code)
                                       from public.proposal_price_list where location_code like 'PPX_' and service_code like 'pp\_%'), false);
select set_config('pp.pl2', (select count(*) filter (where tariff_id = _pp_tid(service_code, location_code)
                                                      and effective_from = public.today_ist() - 30 and effective_to is null
                                                      and location_name like 'E2E Proposals %' and service_name like 'E2E Proposals %'
                                                      and capacity_note = case service_code when 'pp_cabin' then 'E2E capacity: four cabins' else '' end)
                                || '/' || count(*)
                               from public.proposal_price_list where location_code like 'PPX_' and service_code like 'pp\_%')::text, false);
select _pp_is((select _pp_s('pl') from public.proposal_price_list limit 1),
              'PPX1|pp_cabin|0|cabin|1300000|18.00|months|2.0||2.0|0|1; PPX1|pp_desk|0|desk|600000|18.00|fixed||1800000|1.0|0|1; '
              || 'PPX1|pp_seat|1|seat|400000|18.00|months|1.0||0|0|1; PPX1|pp_suite|0|seat|5000000|18.00|none|||0|12|5; '
              || 'PPX2|pp_cabin|0|cabin|1300000|18.00|months|2.0||2.0|0|1; PPX2|pp_desk|0|desk|600000|18.00|fixed||1800000|1.0|0|1; '
              || 'PPX2|pp_seat|0|seat|450000|18.00|months|1.0||0|0|1; PPX2|pp_suite|0|seat|5000000|18.00|none|||0|12|5',
              'AC-20: the price list holds every open location with every long-term monthly service, own price first; no closed location, short-term or daily price');
select _pp_is((select _pp_s('pl2') from public.proposal_price_list limit 1), '8/8', 'AC-20: each price-list row carries the tariff tariff_on picks, with its names, capacity note and dates');

-- ── 2. Editing a draft (AC-2) ─────────────────────────────────────────────────────────
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('e2', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2))));
select _pp_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_cabin', 'PPX1', 1, 1200000), _pp_line('pp_desk', 'PPX2', 1))));
-- the two other draft forms: one asked for approval, one sent
select _pp_new('e2a', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1, 300000))));
select _pp_ask('e2a', 1);
select _pp_new('e2s', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1))));
select _pp_send('e2s', 1);
reset role;
select _pp_is((select string_agg(format('%s|%s|%s|%s|%s', l.position, l.service_code, c.code, l.price_paise, l.tariff_paise), '; ' order by l.position)
                 from public.proposal_lines l join public.locations c on c.id = l.location_id where l.version_id = _pp_v('e2', 1)),
              '1|pp_cabin|PPX1|1200000|1300000; 2|pp_desk|PPX2|600000|600000',
              'AC-2: a save replaces the draft''s lines; the old ones are gone and the new ones are priced on today''s tariff');
select _pp_is((select (updated_by = _pp_u('pp-staff@example.test') and updated_at > created_at)::text
                 from public.proposal_versions where id = _pp_v('e2', 1)), 'true', 'AC-2: the save records who saved and when');

select _as('pp-staff-2@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_save('e2', 1, _pp_two(), _pp_vf('e2', 1, 'updated_at')::timestamptz + interval '1 microsecond'),
                   format('E2E Proposals Staff saved changes to this draft at %s. Your changes weren''t saved. See the latest, then make your changes again.',
                          _pp_t(_pp_vf('e2', 1, 'updated_at')::timestamptz)),
                   'draft_changed', 'AC-2: a save over someone else''s newer save is refused (draft_changed)');
select _pp_refused(_pp_q_save('e2a', 1, _pp_two()),
                   format('E2E Proposals Staff already asked for approval of this version at %s, so it can''t be changed. Your changes weren''t saved.',
                          _pp_t((select requested_at from public.approval_requests where id = _pp_req('e2a', 1)))),
                   'version_not_draft', 'AC-2: a version asked for approval can''t be saved (version_not_draft, asked)');
select _pp_refused(_pp_q_save('e2s', 1, _pp_two()),
                   format('E2E Proposals Staff already marked this version as sent at %s, so it can''t be changed. Your changes weren''t saved.',
                          _pp_t(_pp_vf('e2s', 1, 'sent_at')::timestamptz)),
                   'version_not_draft', 'AC-2: a sent version can''t be saved (version_not_draft, sent)');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2) || jsonb_build_object('tariff_id', _pp_tid('pp_seat', 'PPX2'))))),
                   format('The tariff for E2E Proposals Seat at E2E Proposals Centre changed on %s. See the latest prices before saving.',
                          _pp_d(public.today_ist() - 30)),
                   'tariff_changed', 'AC-2: a line priced on another tariff version is refused (tariff_changed)');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX3', 2)))),
                   $m$E2E Proposals Seat at E2E Proposals Closed isn't offered any more. Remove this line.$m$,
                   'line_not_offered', 'AC-2: a line at a closed location is refused (line_not_offered)');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_suite', 'PPX1', 4)), '{"term_months": 12}')),
                   'The minimum for E2E Proposals Suite is 5 seats.', 'below_min_quantity',
                   'AC-2: a quantity below the tariff minimum is refused (below_min_quantity)');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_suite', 'PPX1', 5)), '{"term_months": 11}')),
                   'The minimum term for E2E Proposals Suite is 12 months.', 'below_min_term',
                   'AC-2: a term below the longest minimum commitment is refused (below_min_term)');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_suite', 'PPX1', 5)))),
                   'The minimum term for E2E Proposals Suite is 12 months.', 'below_min_term',
                   'AC-2: no term when one is needed is refused (below_min_term)');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2), _pp_line('pp_seat', 'PPX1', 3)))),
                   'E2E Proposals Seat at E2E Proposals Centre is on the proposal twice. Change the quantity instead.', null,
                   'AC-2: the same service and location twice is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_day_pass', 'PPX1', 2)))),
                   'Pick a long-term service for each line.', null, 'AC-2: a short-term service is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_nothing', 'PPX1', 2)))),
                   'Pick a long-term service for each line.', null, 'AC-2: an unknown service is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 0)))),
                   'Enter a whole quantity from 1 to 2,000 on each line.', null, 'AC-2: a quantity of 0 is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2001)))),
                   'Enter a whole quantity from 1 to 2,000 on each line.', null, 'AC-2: a quantity of 2,001 is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1.5)))),
                   'Enter a whole quantity from 1 to 2,000 on each line.', null, 'AC-2: a quantity that is not whole is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2, 0)))),
                   'Enter a price above zero on each line.', null, 'AC-2: a price of 0 paise is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2, 0.5)))),
                   'Enter a price above zero on each line.', null, 'AC-2: a price that is not whole paise is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_two(null, '{"deposit_paise": -1}')),
                   'Enter the deposit as an amount of zero or more.', null, 'AC-2: a deposit below 0 is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_two(null, '{"notice_months": 25}')),
                   'Enter the notice in months, from 0 to 24 (halves allowed).', null, 'AC-2: a notice of 25 months is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_two(null, '{"notice_months": 1.3}')),
                   'Enter the notice in months, from 0 to 24 (halves allowed).', null, 'AC-2: a notice not in halves is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_two(null, '{"term_months": 0}')),
                   'Enter the term as whole months, from 1 to 120.', null, 'AC-2: a term of 0 months is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_two(null, '{"term_months": 121}')),
                   'Enter the term as whole months, from 1 to 120.', null, 'AC-2: a term of 121 months is refused');
select _pp_refused(_pp_q_save('e2', 1, _pp_two(null, jsonb_build_object('availability_note', '  ' || repeat('n', 501) || '  '))),
                   'Keep the availability note under 500 characters.', null,
                   'AC-2: an availability note of 501 characters after trimming is refused, with no hint');
select _pp_save('e2', 1, _pp_body(jsonb_build_array(_pp_line('pp_cabin', 'PPX1', 1, 1200000), _pp_line('pp_desk', 'PPX2', 1)),
                                  jsonb_build_object('availability_note', '  ' || repeat('n', 500) || '  ')));
reset role;
select _pp_is(length(_pp_vf('e2', 1, 'availability_note'))::text, '500',
              'AC-2: an availability note of exactly 500 characters after trimming is saved, trimmed');

select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_start('e2s');
select _pp_refused(_pp_q_save('e2s', 1, _pp_two()), $m$Version 2 is newer, so this version can't be changed.$m$, 'version_not_current',
                   'AC-2: an older version can''t be saved (version_not_current)');
select _pp_discard('e2s', 2);
select _pp_refused(_pp_q_save('e2s', 2, _pp_two()), $m$This version was discarded, so it can't be changed.$m$, 'proposal_discarded',
                   'AC-2: a discarded version can''t be saved (proposal_discarded)');
select _pp_start('e2s');
reset role;

select _as('pp-landlord@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_save('e2', 1, _pp_two()), 'Only the Pulsebay team can prepare proposals.', null,
                   'AC-2: a landlord can''t save a draft');
reset role;
select _as('pp-disabled@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_save('e2', 1, _pp_two()), 'Only the Pulsebay team can prepare proposals.', null,
                   'AC-2: a disabled user can''t save a draft');
reset role;
select _as('pp-staff@example.test', 'aal1');
set role authenticated;
select _pp_refused(_pp_q_save('e2', 1, _pp_two()), 'Only the Pulsebay team can prepare proposals.', null,
                   'AC-2: staff with only the email code can''t save a draft');
reset role;
select _as('pp-unknown@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_save('e2', 1, _pp_two()), 'Only the Pulsebay team can prepare proposals.', null,
                   'AC-2: a user with no staff account can''t save a draft');
reset role;
select set_config('request.jwt.claims', '', false);
set role anon;
select _pp_refused(_pp_q_save('e2', 1, _pp_two()), 'permission denied for function save_proposal_draft', null,
                   'AC-2: anon can''t save a draft');
reset role;

-- ── 3. What needs approval (AC-3) ─────────────────────────────────────────────────────
-- "<type> <terms>" after each save; the wanted terms are written as JSON and compared as jsonb text
create function public._pp_ap(p_key text) returns text language plpgsql stable security definer set search_path = public as $$
begin
  return (select coalesce(approval_type, 'null') || ' ' || approval_terms::text from public.proposal_versions where id = public._pp_v(p_key, 1));
end $$;
grant execute on function public._pp_ap(text) to authenticated;
create function public._pp_lines_terms(p_seat bigint) returns jsonb language sql immutable as $$
  select jsonb_build_array(
    jsonb_build_object('service', 'E2E Proposals Seat', 'location', 'E2E Proposals Centre', 'per', 'seat', 'period', 'month',
                       'quantity', 6, 'tariff_paise', 400000, 'requested_paise', p_seat),
    jsonb_build_object('service', 'E2E Proposals Cabin', 'location', 'E2E Proposals Centre', 'per', 'cabin', 'period', 'month',
                       'quantity', 1, 'tariff_paise', 1300000, 'requested_paise', 1300000))
$$;

select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('m3', _pp_two());
reset role;
select _pp_is(_pp_ap('m3'), 'null {}', 'AC-3: every line at tariff: nothing needs approval');
set role authenticated;
select _pp_save('m3', 1, _pp_two(350000));
reset role;
select _pp_is(_pp_ap('m3'), 'price_exception ' || jsonb_build_object('lines', _pp_lines_terms(350000))::text,
              'AC-3: one line below tariff: a price exception carrying every line');
select _pp_is(_pp_vf('m3', 1, 'tariff_deposit_paise') || '|' || _pp_vf('m3', 1, 'deposit_paise'), '4700000|4700000',
              'D-1: the tariff deposit is months of the offered rent: 6 seats at 3,500 and a cabin at 13,000 give 47,000');
set role authenticated;
select _pp_save('m3', 1, _pp_two(350000, '{"deposit_paise": 4000000, "notice_months": 1}'));
reset role;
select _pp_is(_pp_ap('m3'), 'price_exception ' || jsonb_build_object('lines', _pp_lines_terms(350000),
                'deposit', jsonb_build_object('tariff_paise', 4700000, 'requested_paise', 4000000),
                'notice', '{"tariff_months": 2.0, "requested_months": 1}'::jsonb)::text,
              'AC-3: below tariff with a lower deposit and a shorter notice: one price exception carrying all three');
set role authenticated;
select _pp_save('m3', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 6)), '{"deposit_paise": 300000}'));
reset role;
select _pp_is(_pp_ap('m3'), 'deposit_change ' || '{"deposit": {"tariff_paise": 2400000, "tariff_months": 1.0, "requested_paise": 300000}}'::jsonb::text,
              'AC-3: a lower deposit alone: a deposit change, with the tariff months when every line has the same months');
select _pp_is(_pp_vf('m3', 1, 'tariff_notice_months'), '0.0', 'AC-3: a tariff with no notice counts as 0 months');
set role authenticated;
select _pp_save('m3', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 6)), '{"deposit_paise": 1200000}'));
reset role;
select _pp_is(_pp_ap('m3'), 'deposit_change ' || '{"deposit": {"tariff_paise": 2400000, "tariff_months": 1.0, "requested_paise": 1200000, "requested_months": 0.5}}'::jsonb::text,
              'AC-3: a deposit of a whole half-month: requested months 0.5');
set role authenticated;
select _pp_save('m3', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 6)), '{"deposit_paise": 4800000}'));
reset role;
select _pp_is(_pp_ap('m3'), 'deposit_change ' || '{"deposit": {"tariff_paise": 2400000, "tariff_months": 1.0, "requested_paise": 4800000, "requested_months": 2.0}}'::jsonb::text,
              'AC-3: a higher deposit also needs approval (deposit change)');
set role authenticated;
select _pp_save('m3', 1, _pp_two(null, '{"deposit_paise": 1000000}'));
reset role;
select _pp_is(_pp_ap('m3'), 'deposit_change ' || '{"deposit": {"tariff_paise": 5000000, "requested_paise": 1000000}}'::jsonb::text,
              'AC-3: lines with different deposit months: no tariff or requested months');
set role authenticated;
select _pp_save('m3', 1, _pp_two(null, '{"notice_months": 1}'));
reset role;
select _pp_is(_pp_ap('m3'), 'notice_change ' || '{"notice": {"tariff_months": 2.0, "requested_months": 1}}'::jsonb::text,
              'AC-3: a shorter notice alone: a notice change');
set role authenticated;
select _pp_save('m3', 1, _pp_two(500000, '{"notice_months": 3}'));
reset role;
select _pp_is(_pp_ap('m3'), 'null {}', 'AC-3: a longer notice and a price above tariff need no approval');
set role authenticated;
select _pp_save('m3', 1, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2), _pp_line('pp_suite', 'PPX1', 5)), '{"term_months": 12}'));
reset role;
select _pp_is(_pp_vf('m3', 1, 'min_term_months') || '|' || _pp_ap('m3'), '12|null {}',
              'AC-3: the minimum term is the longest minimum commitment among the lines');

-- ── 4. Ask for approval (AC-4) and 5. decisions from 04 (AC-5) ─────────────────────────
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('k4', _pp_two(350000));
select _pp_refused(_pp_q_ask('k4', 1, '  E2E reas  '), 'Add a reason of at least 10 characters to send.', null,
                   'AC-4: a reason of 9 characters is refused, with no hint');
select _pp_ask('k4', 1, '  E2E reason  ');
reset role;
select _pp_is((select format('%s|%s|%s|%s|%s|%s|%s|%s|%s', r.type, r.terms = v.approval_terms, r.target_type, r.target_id = v.proposal_id,
                             r.target_version, r.lead_id = _pp_k('l_k4'), r.requested_by = _pp_u('pp-staff@example.test'), r.reason,
                             r.decision is null and v.frozen_at is not null)
                 from public.approval_requests r join public.proposal_versions v on v.id = _pp_v('k4', 1) where r.id = _pp_req('k4', 1)),
              'price_exception|t|proposal_version|t|1|t|t|E2E reason|t',
              'AC-4: asking freezes the version and makes one waiting request with its type, terms, proposal, version and lead');
select _pp_is((select count(*)::text from public.approval_requests r join public.proposals p on p.id = r.target_id where p.id = _pp_k('k4')),
              '1', 'AC-4: exactly one request is made');
select _pp_is((_pp_has_note('k4', format('Proposal %s, version 1: asked %s for approval: E2E reason', _pp_ref('k4'),
                                         _pp_deciders('pp-staff@example.test'))) = 1 and _pp_notes('k4') = 1)::text,
              'true', 'AC-4: the lead gets one note: the proposal, the version, who was asked and the reason');
select _pp_is(split_part(_pp_event('APPROVAL_REQUESTED', _pp_req('k4', 1)), ':', 1), '1', 'AC-4: 04 logs APPROVAL_REQUESTED');
select _pp_is((select string_agg(entity || ' ' || action || ' ' || coalesce(reason, '-'), '; ' order by entity)
                 from public.audit_events where (entity = 'approval_requests' and entity_id = _pp_req('k4', 1)::text and action = 'insert')
                    or (entity = 'proposal_versions' and entity_id = _pp_v('k4', 1)::text and action = 'update' and after ->> 'frozen_at' is not null)),
              'approval_requests insert E2E reason; proposal_versions update E2E reason',
              'AC-4: the audit rows for the request and the freeze carry the reason');

select _as('pp-staff-2@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_ask('k4', 1), 'E2E Proposals Staff already asked for approval of this version.', 'approval_waiting_exists',
                   'AC-4: asking again while a request waits is refused (approval_waiting_exists)');
select _pp_new('at', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2))));
select _pp_refused(_pp_q_ask('at', 1), $m$This version is at tariff now, so it doesn't need approval. Close this, then copy or print it and mark it sent.$m$,
                   'approval_not_needed', 'AC-4: a version at tariff can''t be asked for (approval_not_needed)');
select _pp_refused(_pp_q_ask('e2s', 1), format('E2E Proposals Staff already marked this version sent at %s. Nothing was changed.',
                                               _pp_t(_pp_vf('e2s', 1, 'sent_at')::timestamptz)),
                   'already_sent', 'AC-4: a sent version that is no longer current answers already_sent first (A1)');
select _pp_refused(_pp_q_ask('e2s', 2), $m$This version was discarded, so it can't be changed.$m$, 'proposal_discarded',
                   'AC-4: a discarded version can''t be asked for (proposal_discarded)');
reset role;

select _as('pp-super-b@example.test', 'fresh');
set role authenticated;
select _pp_decide('k4', 1, 'approved', 'E2E Proposals approved');
reset role;
select _pp_is(_pp_event('PROPOSAL_APPROVED', _pp_v('k4', 1)),
              '1:' || jsonb_build_object('lead_id', _pp_k('l_k4'), 'proposal_id', _pp_k('k4'), 'version_no', 1, 'approval_id', _pp_req('k4', 1))::text,
              'AC-5: approving logs PROPOSAL_APPROVED once, for the version, with the lead, proposal, version and approval');
select _pp_is((select record_type from public.business_events where type = 'PROPOSAL_APPROVED' and record_id = _pp_v('k4', 1)),
              'proposal_version', 'AC-5: PROPOSAL_APPROVED names the version');
select _pp_is(_pp_has_note('k4', 'Price exception approved by E2E Proposals Super B: E2E Proposals approved')::text, '1',
              'AC-5: 04''s approval note is unchanged (A-2)');
select _pp_is(_pp_sb('k4', 1), 'approved/-', 'AC-5: an approved version shows approved and can be sent');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_ask('k4', 1), 'This version is already approved. Copy or print it and mark it sent.', 'already_approved',
                   'AC-4: asking for an approved version is refused (already_approved, own)');
select set_config('pp.n_k4', _pp_notes('k4')::text, false);
select _pp_start('k4');
select _pp_refused(_pp_q_ask('k4', 2), 'This version is already approved. Copy or print it and mark it sent.', 'already_approved',
                   'AC-4: asking for a copy that carries the approval is refused (already_approved, carried)');
select _pp_refused(_pp_q_ask('k4', 1), $m$Version 2 is newer, so this version can't be changed.$m$, 'version_not_current',
                   'AC-4: an older version can''t be asked for (version_not_current)');
reset role;

select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('d8', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1, 300000))));
select _pp_ask('d8', 1, 'E2E Proposals: first ask');
reset role;
select _as('pp-super-a@example.test', 'fresh');
set role authenticated;
select _pp_decide('d8', 1, 'rejected', 'E2E Proposals rejected');
reset role;
select _pp_is(_pp_sb('d8', 1) || '|' || (_pp_vf('d8', 1, 'frozen_at') is not null)::text, 'rejected/approval_needed|true',
              'AC-5: a rejected version stays frozen and shows rejected');
select _pp_is(_pp_has_note('d8', 'Price exception request rejected by E2E Proposals Super A: E2E Proposals rejected')::text, '1',
              'AC-5: 04''s rejection note is unchanged (A-2)');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_ask('d8', 1, 'E2E Proposals: second ask');
reset role;
select _as('pp-super-a@example.test', 'fresh');
set role authenticated;
select _pp_decide('d8', 1, 'rejected', 'E2E Proposals rejected again');
reset role;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_ask('d8', 1, 'E2E Proposals: third ask');
reset role;
select _pp_is((select string_agg(coalesce(r.decision, 'waiting'), ',' order by r.requested_at)
                 from public.approval_requests r join public.proposals p on p.id = r.target_id where p.id = _pp_k('d8') and r.target_version = 1)
              || '|' || _pp_sb('d8', 1) || '|' || split_part(_pp_event('PROPOSAL_APPROVED', _pp_v('d8', 1)), ':', 1),
              'rejected,rejected,waiting|waiting/waiting|0',
              'AC-5: after a rejection the same version can be asked for again, with no limit; no PROPOSAL_APPROVED');

select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('w9', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1, 300000))));
select _pp_ask('w9', 1, 'E2E Proposals: first ask');
select _pp_withdraw('w9', 1);
select _pp_ask('w9', 1, 'E2E Proposals: second ask');
select _pp_withdraw('w9', 1);
reset role;
select _pp_is((select string_agg(r.decision, ',' order by r.requested_at)
                 from public.approval_requests r join public.proposals p on p.id = r.target_id where p.id = _pp_k('w9'))
              || '|' || _pp_sb('w9', 1) || '|' || (_pp_vf('w9', 1, 'frozen_at') is not null)::text,
              'withdrawn,withdrawn|withdrawn/approval_needed|true',
              'AC-5: a withdrawn request (04''s withdraw_approval) leaves the version frozen, withdrawn, and askable again');

-- ── 6. Mark as sent (AC-6) ────────────────────────────────────────────────────────────
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('s10', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2))));
reset role;
select set_config('pp.sca_s10', _pp_lf('s10', 'stage_changed_at'), false);
select set_config('pp.n_s10', _pp_notes('s10')::text, false);
set role authenticated;
select _pp_send('s10', 1);
reset role;
select _pp_is((select format('%s|%s|%s|%s|%s|%s', sent_on = public.today_ist(), valid_until = public.today_ist() + _pp_valid(),
                             followup_days = _pp_days(), approval_id is null, sent_by = _pp_u('pp-staff@example.test'), frozen_at is not null)
                 from public.proposal_versions where id = _pp_v('s10', 1)),
              't|t|t|t|t|t',
              'AC-6: a version at tariff is sent with no approval: today, valid for the setting''s days, the plan at that moment, frozen');
select _pp_is(_pp_lf('s10', 'stage') || '|' || (_pp_lf('s10', 'stage_changed_at') <> _pp_s('sca_s10'))::text || '|'
              || (_pp_lf('s10', 'next_followup')::date = public.today_ist() + _pp_first())::text,
              'proposal_sent|true|true', 'AC-6: the lead moves from New to Proposal sent, and its next follow-up becomes the first plan day');
select _pp_is((_pp_notes('s10') - _pp_s('n_s10')::int)::text || '|' ||
              _pp_has_note('s10', format('Proposal %s, version 1 marked sent. Valid until %s. Next follow-up %s.', _pp_ref('s10'),
                                         _pp_d(public.today_ist() + _pp_valid()), _pp_d(public.today_ist() + _pp_first())))::text,
              '1|1', 'AC-6: one note: the proposal, version, valid-until and next follow-up');
select _pp_is(_pp_event('PROPOSAL_SENT', _pp_v('s10', 1)),
              '1:' || jsonb_build_object('lead_id', _pp_k('l_s10'), 'proposal_id', _pp_k('s10'), 'version_no', 1,
                                         'sent_on', public.today_ist(), 'valid_until', public.today_ist() + _pp_valid(),
                                         'followup_days', to_jsonb(_pp_days()), 'approval_id', null)::text,
              'AC-6: PROPOSAL_SENT is logged once with the lead, proposal, version, dates, plan and approval');
select _pp_is((select reason from public.audit_events where entity = 'proposal_versions' and entity_id = _pp_v('s10', 1)::text
                  and action = 'update' and after ->> 'sent_at' is not null),
              format('Proposal %s, version 1 marked sent', _pp_ref('s10')), 'AC-6: the audit row carries "Proposal …, version 1 marked sent"');
begin;
update public.settings set value = '[1, 4]' where key = 'followup_days_after_proposal';
select _pp_is((_pp_vf('s10', 1, 'followup_days')::int[] = _pp_days())::text, 'true', 'AC-6: a later setting change doesn''t change a stored plan');
rollback;

select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select set_lead_stage(_pp_k('l_x11'), 'in_discussion', 'E2E Proposals: talking');
select _pp_new('x11', _pp_two(350000));
select _pp_refused(_pp_q_send('x11', 1), format('This version needs an approval before it can be sent. %s haven''t approved it, or the approval was cancelled.',
                                                _pp_deciders('pp-staff@example.test')),
                   'approval_needed', 'AC-6: a version below tariff can''t be sent without an approval (approval_needed)');
select _pp_ask('x11', 1);
reset role;
select _as('pp-super-b@example.test', 'fresh');
set role authenticated;
select _pp_decide('x11', 1, 'approved');
reset role;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_send('x11', 1, public.today_ist()),
                   format('Pick a valid-until date between %s and %s.', _pp_d(public.today_ist() + 1), _pp_d(public.today_ist() + 120)),
                   'date_out_of_range', 'AC-6: a valid-until date of today is refused (date_out_of_range)');
select _pp_refused(_pp_q_send('x11', 1, public.today_ist() + 121),
                   format('Pick a valid-until date between %s and %s.', _pp_d(public.today_ist() + 1), _pp_d(public.today_ist() + 120)),
                   'date_out_of_range', 'AC-6: a valid-until date of today + 121 is refused (date_out_of_range)');
select _pp_refused(_pp_q_send('x11', 1, null, repeat('n', 1001)), 'Keep the note under 1,000 characters.', null,
                   'AC-6: a note over 1,000 characters is refused');
select _pp_send('x11', 1, public.today_ist() + 120, '  E2E Proposals: sent by email  ');
reset role;
select _pp_is((select format('%s|%s', approval_id = _pp_req('x11', 1), valid_until = public.today_ist() + 120)
                 from public.proposal_versions where id = _pp_v('x11', 1)) || '|' || _pp_lf('x11', 'stage'),
              't|t|proposal_sent', 'AC-6: after approval it is sent under that approval; today + 120 is accepted; the lead moves from In discussion');
select _pp_is(_pp_has_note('x11', format('Proposal %s, version 1 marked sent. Valid until %s. Next follow-up %s. E2E Proposals: sent by email',
                                         _pp_ref('x11'), _pp_d(public.today_ist() + 120), _pp_d(public.today_ist() + _pp_first())))::text,
              '1', 'AC-6: the note ends with the optional note, trimmed');

select set_config('pp.sca_s10', _pp_lf('s10', 'stage_changed_at'), false);
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new_on('s12', 's10', _pp_body(jsonb_build_array(_pp_line('pp_cabin', 'PPX2', 1))));
select _pp_send('s12', 1, public.today_ist() + 1);
reset role;
select _pp_is((_pp_vf('s12', 1, 'valid_until')::date = public.today_ist() + 1)::text || '|' || _pp_lf('s10', 'stage') || '|'
              || (_pp_lf('s10', 'stage_changed_at') = _pp_s('sca_s10'))::text,
              'true|proposal_sent|true', 'AC-6: today + 1 is accepted; on a lead already at Proposal sent the stage time doesn''t change');

select _as('pp-staff-2@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_send('s10', 1), format('E2E Proposals Staff already marked this version sent at %s. Nothing was changed.',
                                                _pp_t(_pp_vf('s10', 1, 'sent_at')::timestamptz)),
                   'already_sent', 'AC-6: a sent version can''t be sent again (already_sent)');
select _pp_refused(_pp_q_send('d8', 1), 'E2E Proposals Staff already asked for approval of this version.', 'approval_waiting_exists',
                   'AC-6: a version with a waiting request can''t be sent (approval_waiting_exists)');
select _pp_refused(_pp_q_send('k4', 1), $m$Version 2 is newer, so this version can't be sent.$m$, 'version_not_current',
                   'AC-6: an older unsent version can''t be sent (version_not_current)');
select _pp_refused(_pp_q_send('e2s', 2), $m$This version was discarded, so it can't be sent.$m$, 'proposal_discarded',
                   'AC-6: a discarded version can''t be sent (proposal_discarded)');
reset role;

-- Readiness (AC-4, AC-6, AC-7, AC-13): a changed tariff, a line no longer offered, and new minimums, each inside a rollback
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('rd', _pp_two(350000));
select _pp_new('mq', _pp_body(jsonb_build_array(_pp_line('pp_suite', 'PPX1', 5, 4000000)), '{"term_months": 12}'));
select _pp_ask('mq', 1);
reset role;
select _as('pp-super-a@example.test', 'fresh');
set role authenticated;
select _pp_decide('mq', 1, 'rejected');
reset role;

begin;
select _as('pp-super-a@example.test', 'fresh');
select set_tariff('pp_seat', _pp_loc('PPX1'), 'month', 420000, 'months', 1, null, null, 0, 1, '', 18, public.today_ist(), 'E2E Proposals price change');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_ask('rd', 1), format('The tariff for E2E Proposals Seat at E2E Proposals Centre changed on %s. See the latest prices before saving.',
                                              _pp_d(public.today_ist())), 'tariff_changed', 'AC-4: a line whose tariff changed today can''t be asked for (tariff_changed)');
select _pp_refused(_pp_q_send('rd', 1), format('The tariff for E2E Proposals Seat at E2E Proposals Centre changed on %s. See the latest prices before saving.',
                                               _pp_d(public.today_ist())), 'tariff_changed', 'AC-6: … nor sent (tariff_changed)');
reset role;
select _pp_is(_pp_sb('rd', 1), 'draft/tariff_changed', 'AC-13: the view''s blocker for a changed tariff is tariff_changed');
rollback;

begin;
update public.tariffs set effective_to = public.today_ist() - 1 where service_code = 'pp_cabin' and location_id is null and unit = 'month';
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_ask('rd', 1), $m$E2E Proposals Cabin at E2E Proposals Centre isn't offered any more. Remove this line.$m$,
                   'line_not_offered', 'AC-4: a line no longer offered can''t be asked for (line_not_offered)');
select _pp_refused(_pp_q_send('rd', 1), $m$E2E Proposals Cabin at E2E Proposals Centre isn't offered any more. Remove this line.$m$,
                   'line_not_offered', 'AC-6: … nor sent (line_not_offered)');
reset role;
select _pp_is(_pp_sb('rd', 1), 'draft/line_not_offered', 'AC-13: the view''s blocker for a line no longer offered is line_not_offered');
rollback;

begin;
select _as('pp-super-a@example.test', 'fresh');
select set_tariff('pp_suite', null, 'month', 5000000, 'none', null, null, null, 12, 6, '', 18, public.today_ist(), 'E2E Proposals minimum change');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_start('mq');
reset role;
select _pp_is((select format('%s|%s|%s', quantity, min_quantity, price_paise) from public.proposal_lines where version_id = _pp_v('mq', 2))
              || '|' || _pp_vf('mq', 2, 'term_months'),
              '5|6|4000000|12', 'AC-7: a copy keeps a quantity below a new minimum, and its own price');
set role authenticated;
select _pp_refused(_pp_q_ask('mq', 2), 'The minimum for E2E Proposals Suite is 6 seats.', 'below_min_quantity',
                   'AC-4: a quantity below the minimum can''t be asked for (below_min_quantity)');
select _pp_refused(_pp_q_send('mq', 2), 'The minimum for E2E Proposals Suite is 6 seats.', 'below_min_quantity',
                   'AC-6: … nor sent (below_min_quantity)');
reset role;
select _pp_is(_pp_sb('mq', 2), 'draft/below_min_quantity', 'AC-13: the view''s blocker for a quantity below the minimum is below_min_quantity');
rollback;

begin;
select _as('pp-super-a@example.test', 'fresh');
select set_tariff('pp_suite', null, 'month', 5000000, 'none', null, null, null, 24, 5, '', 18, public.today_ist(), 'E2E Proposals minimum change');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_start('mq');
select _pp_refused(_pp_q_ask('mq', 2), 'The minimum term for E2E Proposals Suite is 24 months.', 'below_min_term',
                   'AC-4: a term below the minimum can''t be asked for (below_min_term)');
select _pp_refused(_pp_q_send('mq', 2), 'The minimum term for E2E Proposals Suite is 24 months.', 'below_min_term',
                   'AC-6: … nor sent (below_min_term)');
reset role;
select _pp_is(_pp_sb('mq', 2), 'draft/below_min_term', 'AC-13: the view''s blocker for a term below the minimum is below_min_term');
rollback;

-- ── 7. Start a new version (AC-7) ─────────────────────────────────────────────────────
select set_config('pp.n_s10', _pp_notes('s10')::text, false);
select _as('pp-staff-2@example.test', 'aal2');
set role authenticated;
select _pp_start('s10');
reset role;
select _pp_is((select format('%s|%s|%s|%s', version_no, created_by = _pp_u('pp-staff-2@example.test'),
                             frozen_at is null and sent_at is null, carried_approval_id is null)
                 from public.proposal_versions where id = _pp_v('s10', 2)),
              '2|t|t|t', 'AC-7: a new version is a draft made by the caller, with no approval to carry');
select _pp_is((select string_agg(format('%s|%s|%s|%s', service_code, quantity, price_paise, tariff_id), '; ' order by position)
                 from public.proposal_lines where version_id = _pp_v('s10', 2)),
              (select string_agg(format('%s|%s|%s|%s', service_code, quantity, price_paise, tariff_id), '; ' order by position)
                 from public.proposal_lines where version_id = _pp_v('s10', 1)),
              'AC-7: on an unchanged tariff the copy has the same lines');
select _pp_is(_pp_sb('s10', 1) || '|' || _pp_sb('s10', 2) || '|' || (_pp_notes('s10') - _pp_s('n_s10')::int)::text,
              'sent/sent|draft/-|0', 'AC-7: a sent version stays sent while the new one is a draft; starting writes no lead note');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_start('s10'), format('E2E Proposals Staff Two already started version 2 at %s.', _pp_t(_pp_vf('s10', 2, 'created_at')::timestamptz)),
                   'draft_exists', 'AC-7: a second start while a draft exists is refused, naming who started it (draft_exists)');
select _pp_refused(_pp_q_start('d8'), 'E2E Proposals Staff already asked for approval of this version.', 'approval_waiting_exists',
                   'AC-7: a start while a request waits is refused (approval_waiting_exists)');
select _pp_send('s10', 2);
reset role;
select _pp_is(_pp_sb('s10', 1) || '|' || _pp_sb('s10', 2), 'replaced/sent|sent/sent', 'AC-7: a sent version shows replaced once the next is sent');
select _pp_is((select max(version_no)::text from public.proposal_versions where proposal_id = _pp_k('e2s')) || '|' || _pp_sb('e2s', 3),
              '3|draft/-', 'AC-7: the new number is one more than the highest, discarded versions included');

select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('r13', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1, 300000))));
select _pp_ask('r13', 1);
select _pp_new('c14', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2), _pp_line('pp_cabin', 'PPX1', 1, 1200000)),
                               '{"term_months": 6, "availability_note": "E2E Proposals copy note"}'));
select _pp_ask('c14', 1);
reset role;
select _as('pp-super-a@example.test', 'fresh');
set role authenticated;
select _pp_decide('r13', 1, 'rejected');
select _pp_decide('c14', 1, 'rejected');
reset role;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_start('r13');
reset role;
select _pp_is(_pp_sb('r13', 1) || '|' || _pp_sb('r13', 2), 'replaced/not_current|draft/approval_needed',
              'AC-7: an unsent version shows replaced as soon as the next exists');

begin;
select _as('pp-super-a@example.test', 'fresh');
select set_tariff('pp_seat', _pp_loc('PPX1'), 'month', 420000, 'months', 1, null, null, 0, 1, '', 18, public.today_ist(), 'E2E Proposals price change');
select set_tariff('pp_cabin', null, 'month', 1400000, 'months', 2, null, 2, 0, 1, '', 18, public.today_ist(), 'E2E Proposals price change');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_start('c14');
reset role;
select _pp_is((select string_agg(format('%s|%s|%s|%s|%s', service_code, quantity, price_paise, tariff_paise,
                                        tariff_id = _pp_tid(service_code, 'PPX1')), '; ' order by position)
                 from public.proposal_lines where version_id = _pp_v('c14', 2)),
              'pp_seat|2|420000|420000|t; pp_cabin|1|1200000|1400000|t',
              'AC-7: on a new tariff, lines at tariff take today''s price, own prices stay, each on today''s tariff version');
select _pp_is((select format('%s|%s|%s|%s|%s', deposit_paise, tariff_deposit_paise, notice_months, term_months, availability_note)
                 from public.proposal_versions where id = _pp_v('c14', 2)),
              '3240000|3240000|2.0|6|E2E Proposals copy note',
              'AC-7: a deposit and notice equal to the tariff''s follow it; the term and the availability note are copied');
rollback;

begin;
update public.tariffs set effective_to = public.today_ist() - 1 where service_code = 'pp_cabin' and location_id is null and unit = 'month';
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_start('c14'), $m$E2E Proposals Cabin at E2E Proposals Centre isn't offered any more. Remove this line.$m$,
                   'line_not_offered', 'AC-7: a start whose line can''t be priced today is refused (line_not_offered)');
reset role;
rollback;

-- ── 8. Carry and void (AC-8; final wording, no full stop) ─────────────────────────────
-- (1) an approval carries to a copy with only the availability note changed, and to a different valid-until date
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('cv15', _pp_two(350000));
select _pp_ask('cv15', 1);
reset role;
select _as('pp-super-b@example.test', 'fresh');
set role authenticated;
select _pp_decide('cv15', 1, 'approved');
reset role;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_send('cv15', 1);
select _pp_start('cv15');
select _pp_save('cv15', 2, _pp_two(350000, '{"availability_note": "E2E Proposals: two more cabins from April"}'));
select _pp_send('cv15', 2, public.today_ist() + 60);
reset role;
select _pp_is((select string_agg(format('%s|%s', approval_id = _pp_req('cv15', 1), coalesce((carried_approval_id = _pp_req('cv15', 1))::text, '-')), '; ' order by version_no)
                 from public.proposal_versions where proposal_id = _pp_k('cv15')),
              't|-; t|true',
              'AC-8: a copy with only the note changed, sent with another valid-until date, is sent under the same approval');

-- (2) any commercial change clears the carry; (3) the save voids the approval
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('cl16', _pp_two(350000));
select _pp_ask('cl16', 1);
reset role;
select _as('pp-super-b@example.test', 'fresh');
set role authenticated;
select _pp_decide('cl16', 1, 'approved');
reset role;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_start('cl16');
reset role;
select _pp_is((_pp_vf('cl16', 2, 'carried_approval_id')::uuid = _pp_req('cl16', 1))::text, 'true', 'AC-8: an identical copy carries the approval');
create function public._pp_clears(p_body jsonb, p_label text) returns void language plpgsql as $$
begin
  perform public._pp_save('cl16', 2, p_body);
  perform public._pp_is(coalesce(public._pp_vf('cl16', 2, 'carried_approval_id'), 'cleared'), 'cleared', p_label);
end $$;
grant execute on function public._pp_clears(jsonb, text) to authenticated;
begin;
set role authenticated;
select _pp_clears(_pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 6, 350000), _pp_line('pp_desk', 'PPX1', 1))),
                  'AC-8: changing a line''s service clears the carry');
reset role;
rollback;
begin;
set role authenticated;
select _pp_clears(_pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX2', 6, 350000), _pp_line('pp_cabin', 'PPX1', 1))),
                  'AC-8: changing a line''s location clears the carry');
reset role;
rollback;
begin;
set role authenticated;
select _pp_clears(_pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 7, 350000), _pp_line('pp_cabin', 'PPX1', 1))),
                  'AC-8: changing a quantity clears the carry');
reset role;
rollback;
begin;
set role authenticated;
select _pp_clears(_pp_two(340000), 'AC-8: changing a price clears the carry');
reset role;
rollback;
begin;
select _as('pp-super-a@example.test', 'fresh');
select set_tariff('pp_seat', _pp_loc('PPX1'), 'month', 400000, 'months', 1, null, null, 0, 1, '', 18, public.today_ist(), 'E2E Proposals same price, new version');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_clears(_pp_two(350000), 'AC-8: a line on a new tariff version clears the carry');
reset role;
rollback;
begin;
set role authenticated;
select _pp_clears(_pp_two(350000, '{"deposit_paise": 4000000}'), 'AC-8: changing the deposit clears the carry');
reset role;
rollback;
begin;
set role authenticated;
select _pp_clears(_pp_two(350000, '{"notice_months": 1}'), 'AC-8: changing the notice clears the carry');
reset role;
rollback;
begin;
set role authenticated;
select _pp_clears(_pp_two(350000, '{"term_months": 6}'), 'AC-8: changing the term clears the carry');
reset role;
rollback;

select set_config('pp.n_cl16', _pp_notes('cl16')::text, false);
set role authenticated;
select _pp_save('cl16', 2, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 7, 350000), _pp_line('pp_cabin', 'PPX1', 1))));
reset role;
select _pp_is((select format('%s|%s', void_reason, voided_at is not null) from public.approval_requests where id = _pp_req('cl16', 1)),
              'Version 2 changed the prices or terms|t', 'AC-8: a save that changes prices or terms voids the approval with "Version 2 changed the prices or terms"');
select _pp_is((select status from public.approval_overview where id = _pp_req('cl16', 1)) || '|'
              || split_part(_pp_event('APPROVAL_VOIDED', _pp_req('cl16', 1)), ':', 1) || '|'
              || (select reason from public.audit_events where entity = 'approval_requests' and entity_id = _pp_req('cl16', 1)::text
                     and action = 'update' and after ->> 'voided_at' is not null),
              'voided|1|Version 2 changed the prices or terms', 'AC-8: approval_overview shows voided, 04 logs APPROVAL_VOIDED, the audit carries the reason');
select _pp_is((_pp_notes('cl16') - _pp_s('n_cl16')::int)::text || '|'
              || _pp_has_note('cl16', format('Approval for proposal %s, version 1 cancelled: Version 2 changed the prices or terms', _pp_ref('cl16')))::text,
              '1|1', 'AC-8: the lead gets one note: "Approval for proposal …, version 1 cancelled: …"');

-- (4) start on a changed tariff
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('st18', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2), _pp_line('pp_cabin', 'PPX1', 1, 1200000))));
select _pp_ask('st18', 1);
reset role;
select _as('pp-super-b@example.test', 'fresh');
set role authenticated;
select _pp_decide('st18', 1, 'approved');
reset role;
begin;
select _as('pp-super-a@example.test', 'fresh');
select set_tariff('pp_seat', _pp_loc('PPX1'), 'month', 420000, 'months', 1, null, null, 0, 1, '', 18, public.today_ist(), 'E2E Proposals price change');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_start('st18');
reset role;
select _pp_is((select void_reason from public.approval_requests where id = _pp_req('st18', 1)) || '|'
              || _pp_has_note('st18', format('Approval for proposal %s, version 1 cancelled: Version 2 started on a changed tariff', _pp_ref('st18')))::text
              || '|' || coalesce(_pp_vf('st18', 2, 'carried_approval_id'), 'none'),
              'Version 2 started on a changed tariff|1|none', 'AC-8: a start on a changed tariff voids the approval with "Version 2 started on a changed tariff"');
rollback;

-- (5) discard after a sent version, and a never-sent proposal
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('dv19', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2))));
select _pp_send('dv19', 1);
select _pp_start('dv19');
select _pp_save('dv19', 2, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2, 350000))));
select _pp_ask('dv19', 2);
select _pp_new('dp20', _pp_two(350000));
select _pp_ask('dp20', 1);
reset role;
select _as('pp-super-b@example.test', 'fresh');
set role authenticated;
select _pp_decide('dv19', 2, 'approved');
select _pp_decide('dp20', 1, 'approved');
reset role;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_discard('dv19', 2);
select _pp_discard('dp20', 1, 'E2E Proposals: client went quiet');
reset role;
select _pp_is((select void_reason from public.approval_requests where id = _pp_req('dv19', 2)) || '|'
              || _pp_has_note('dv19', format('Approval for proposal %s, version 2 cancelled: Version 2 was discarded', _pp_ref('dv19')))::text
              || '|' || _pp_view(_pp_v('dv19', 1), 'is_current'),
              'Version 2 was discarded|1|true', 'AC-8: discarding an approved version after a sent one voids it with "Version 2 was discarded"; the sent one is current again');
select _pp_is((select void_reason from public.approval_requests where id = _pp_req('dp20', 1)) || '|'
              || _pp_has_note('dp20', format('Approval for proposal %s, version 1 cancelled: The proposal was discarded', _pp_ref('dp20')))::text,
              'The proposal was discarded|1', 'AC-8: discarding a never-sent proposal voids its approval with "The proposal was discarded"');

-- (6) "Version {m} was sent instead": fixture only (unreachable through the actions)
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('si21', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1, 300000))));
select _pp_ask('si21', 1);
reset role;
select _as('pp-super-a@example.test', 'fresh');
set role authenticated;
select _pp_decide('si21', 1, 'rejected');
reset role;
begin;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_start('si21');
select _pp_save('si21', 2, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1))));
reset role;
select set_config('pp.orphan', insert_approval_request('price_exception', _pp_k('l_si21'), 'proposal_version', _pp_k('si21'), 1, null,
                                                       _pp_vf('si21', 1, 'approval_terms')::jsonb, 'E2E Proposals: fixture-only approval')::text, false);
select _as('pp-super-b@example.test', 'fresh');
select decide_approval((select r.id from public.approval_requests r join public.proposals p on p.id = r.target_id where r.id = _pp_k('orphan')), 'approved', 'E2E Proposals fixture approval');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_send('si21', 2);
reset role;
select _pp_is((select void_reason from public.approval_requests where id = _pp_k('orphan')) || '|'
              || _pp_has_note('si21', format('Approval for proposal %s, version 1 cancelled: Version 2 was sent instead', _pp_ref('si21')))::text,
              'Version 2 was sent instead|1', 'AC-8: sending another version voids an unused approval with "Version 2 was sent instead" (fixture only)');
rollback;

-- (7) an approval used to send is never voided: after a change, a discard and a new send
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_start('cv15');
select _pp_save('cv15', 3, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 8, 350000), _pp_line('pp_cabin', 'PPX1', 1))));
select _pp_discard('cv15', 3);
select _pp_start('cv15');
select _pp_send('cv15', 4);
reset role;
select _pp_is((select format('%s|%s', voided_at is null, decision) from public.approval_requests where id = _pp_req('cv15', 1))
              || '|' || (_pp_vf('cv15', 4, 'approval_id')::uuid = _pp_req('cv15', 1))::text,
              't|approved|true', 'AC-8: an approval used to send is never voided, and still carries to a later identical send');

-- ── 9. Outcomes (AC-9) ────────────────────────────────────────────────────────────────
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('ac22', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2))));
select _pp_send('ac22', 1);
reset role;
select set_config('pp.nf_ac22', _pp_lf('ac22', 'next_followup'), false);
set role authenticated;
select _pp_refused(_pp_q_outcome('ac22', 1, 'accepted', null, null, 'ok'), 'Add a note of at least 3 characters.', null,
                   'AC-9: a note of 2 characters is refused');
select _pp_refused(_pp_q_outcome('ac22', 1, 'maybe'), 'Choose accepted or declined.', null, 'AC-9: an outcome other than accepted or declined is refused');
select _pp_outcome('ac22', 1, 'accepted', null, null, '  E2E accepted note  ');
reset role;
select _pp_is((select format('%s|%s|%s|%s', outcome, outcome_by = _pp_u('pp-staff@example.test'), outcome_at is not null, outcome_note)
                 from public.proposal_versions where id = _pp_v('ac22', 1)),
              'accepted|t|t|E2E accepted note', 'AC-9: accepted is stored with the time, the person and the trimmed note');
select _pp_is(_pp_lf('ac22', 'stage') || '|' || (_pp_lf('ac22', 'next_followup') = _pp_s('nf_ac22'))::text || '|' || _pp_sb('ac22', 1),
              'in_discussion|true|accepted/sent', 'AC-9: the lead moves to In discussion, not Won; its next follow-up is unchanged');
select _pp_is(_pp_has_note('ac22', format('Proposal %s, version 1 accepted: E2E accepted note', _pp_ref('ac22')))::text || '|'
              || _pp_event('PROPOSAL_ACCEPTED', _pp_v('ac22', 1)),
              '1|1:' || jsonb_build_object('lead_id', _pp_k('l_ac22'), 'proposal_id', _pp_k('ac22'), 'version_no', 1, 'reason', null)::text,
              'AC-9: the note "Proposal …, version 1 accepted: …" and PROPOSAL_ACCEPTED');
select _as('pp-staff-2@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_outcome('ac22', 1, 'declined', 'price_too_high'),
                   format('E2E Proposals Staff already recorded "accepted" for this version at %s. Nothing was changed.',
                          _pp_t(_pp_vf('ac22', 1, 'outcome_at')::timestamptz)),
                   'outcome_recorded', 'AC-9: an outcome is recorded once (outcome_recorded, naming who recorded it)');
select _pp_refused(_pp_q_start('ac22'), 'Version 1 was accepted. Start a new proposal for a changed deal.', 'proposal_accepted',
                   'AC-7: an accepted proposal can''t get a new version (proposal_accepted, D-5)');
select _pp_refused(_pp_q_outcome('at', 1, 'accepted'), 'Only a sent version can be accepted or declined.', 'not_sent',
                   'AC-9: an unsent version has no outcome (not_sent)');
select _pp_refused(_pp_q_outcome('cv15', 1, 'accepted'), $m$Version 4 is newer, so this version can't be changed.$m$, 'version_not_current',
                   'AC-9: an outcome on a version after which another was sent is refused (version_not_current)');
reset role;

select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('dc24', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2))));
select _pp_send('dc24', 1);
select set_lead_stage(_pp_k('l_dc24'), 'in_discussion', 'E2E Proposals: talking');
select _pp_new('dn25', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 3))));
select _pp_send('dn25', 1);
reset role;
select set_config('pp.sca_dc24', _pp_lf('dc24', 'stage_changed_at'), false);
set role authenticated;
select _pp_refused(_pp_q_outcome('dc24', 1, 'declined', null), 'Pick a reason.', null, 'AC-9: a decline without a reason is refused');
select _pp_refused(_pp_q_outcome('dc24', 1, 'declined', 'pp_nothing'), 'Pick a reason.', null, 'AC-9: a decline with an unknown reason is refused');
reset role;
begin;
update public.ref_items set active = false where list = 'lost_reason' and code = 'price_too_high';
set role authenticated;
select _pp_refused(_pp_q_outcome('dc24', 1, 'declined', 'price_too_high'), 'Pick a reason.', null, 'AC-9: a decline with an inactive reason is refused');
reset role;
rollback;
set role authenticated;
select _pp_refused(_pp_q_outcome('dc24', 1, 'declined', 'other', ' '), 'Add the detail.', null, 'AC-9: a reason that needs detail is refused without it');
select _pp_outcome('dc24', 1, 'declined', 'chose_another_space', '  E2E Proposals Rival  ', 'E2E declined note');
select _pp_outcome('dn25', 1, 'declined', 'price_too_high', null, 'E2E declined note');
reset role;
select _pp_is((select format('%s|%s|%s|%s', outcome, outcome_reason, outcome_detail, outcome_note) from public.proposal_versions where id = _pp_v('dc24', 1))
              || '|' || _pp_lf('dc24', 'stage') || '|' || (_pp_lf('dc24', 'stage_changed_at') = _pp_s('sca_dc24'))::text,
              'declined|chose_another_space|E2E Proposals Rival|E2E declined note|in_discussion|true',
              'AC-9: declined stores the reason and detail; a lead already In discussion stays there unchanged');
select _pp_is(_pp_has_note('dc24', format('Proposal %s, version 1 declined (Chose another space: E2E Proposals Rival): E2E declined note', _pp_ref('dc24')))::text
              || '|' || _pp_has_note('dn25', format('Proposal %s, version 1 declined (Price too high): E2E declined note', _pp_ref('dn25')))::text,
              '1|1', 'AC-9: the decline note, with and without the detail');
select _pp_is(_pp_event('PROPOSAL_DECLINED', _pp_v('dc24', 1)),
              '1:' || jsonb_build_object('lead_id', _pp_k('l_dc24'), 'proposal_id', _pp_k('dc24'), 'version_no', 1, 'reason', 'chose_another_space')::text,
              'AC-9: PROPOSAL_DECLINED carries the reason');

-- Expired (D-7): the owner writes a draft's sent group once with past dates, inside a rollback
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('ex', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2))));
select _pp_new_on('ex2', 'ex', _pp_body(jsonb_build_array(_pp_line('pp_cabin', 'PPX1', 1))));
reset role;
begin;
update public.proposal_versions set frozen_at = now() - interval '50 days', sent_at = now() - interval '50 days',
       sent_by = _pp_u('pp-staff@example.test'), sent_on = public.today_ist() - 50, valid_until = public.today_ist() - 1,
       followup_days = _pp_days()
 where id = _pp_v('ex', 1);
update public.proposal_versions set frozen_at = now() - interval '50 days', sent_at = now() - interval '50 days',
       sent_by = _pp_u('pp-staff@example.test'), sent_on = public.today_ist() - 50, valid_until = public.today_ist(),
       followup_days = _pp_days()
 where id = _pp_v('ex2', 1);
select _pp_is(_pp_sb('ex', 1) || '|' || _pp_sb('ex2', 1), 'expired/sent|sent/sent',
              'AC-13: a sent version past its valid-until date is expired; on its valid-until date it is still sent');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_outcome('ex', 1, 'accepted'),
                   format('This version expired on %s, so it can''t be accepted. Make changes to send a new version.', _pp_d(public.today_ist() - 1)),
                   'proposal_expired', 'AC-9: an expired version can''t be accepted (proposal_expired, D-7)');
select _pp_refused(_pp_q_outcome('ex', 1, 'declined', 'price_too_high'),
                   format('This version expired on %s, so it can''t be declined. Make changes to send a new version.', _pp_d(public.today_ist() - 1)),
                   'proposal_expired', 'AC-9: … nor declined (proposal_expired, D-7)');
select _pp_start('ex');
reset role;
select _pp_is(_pp_sb('ex', 2), 'draft/-', 'AC-7: an expired version can be started again as a new draft');
rollback;

-- ── 9b. D-5 after accept: accepted is final for the whole proposal (T13; spec "FR-1 amendment I1"; N2, N4) ──
-- Three made-up leads of their own (after the 41-lead count above). `ic` is left committed with version 1 accepted and
-- version 2 a draft, so §13's pairing check meets an `accepted` blocker (P11).
select set_config('pp.l_' || k, _pp_lead(i::int)::text, false) from (values ('ia', 42), ('ib', 43), ('ic', 44)) t(k, i);
-- A refusal as one part of a check: 'refused' when the statement fails with exactly this message and hint and nothing
-- changes, else what happened. Runs as the caller (security invoker); a mismatch fails the whole check, so the
-- statement it ran is rolled back with it.
create function public._pp_refusal(p_sql text, p_msg text, p_hint text) returns text language plpgsql as $$
declare v_before text := public._pp_counts(); v_after text; v_msg text; v_hint text; v_refused boolean := false;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_msg = message_text, v_hint = pg_exception_hint;
    v_refused := true;
  end;
  if not v_refused then return 'not refused'; end if;
  v_after := public._pp_counts();
  if v_msg is distinct from p_msg or nullif(v_hint, '') is distinct from p_hint or v_after <> v_before then
    return format('message: %s; hint: %s; changed: %s', v_msg, coalesce(nullif(v_hint, ''), 'none'), v_after <> v_before);
  end if;
  return 'refused';
end $$;
grant execute on function public._pp_refusal(text, text, text) to authenticated;

-- 1. ia: version 1 sent at tariff, version 2 a draft, then version 1 accepted
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('ia', _pp_two());
select _pp_send('ia', 1);
select _pp_start('ia');
select _pp_outcome('ia', 1, 'accepted', null, null, 'E2E accepted with a later draft');
reset role;
select _pp_is(_pp_vf('ia', 1, 'outcome') || '|' || _pp_lf('ia', 'stage') || '|'
              || (_pp_vf('ia', 2, 'frozen_at') is null and _pp_vf('ia', 2, 'sent_at') is null and _pp_vf('ia', 2, 'discarded_at') is null)::text,
              'accepted|in_discussion|true', 'T13: accepting version 1 works while version 2 is a draft');
select _pp_is(_pp_sb('ia', 2) || '|' || _pp_sb('ia', 1), 'draft/accepted|accepted/sent',
              'T13: after version 1 is accepted, version 2 shows send_blocker accepted');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_send('ia', 2), 'Version 1 was accepted. Start a new proposal for a changed deal.', 'proposal_accepted',
                   'T13: version 2 can''t be sent after version 1 was accepted (proposal_accepted)');
select _pp_refused(_pp_q_save('ia', 2, _pp_two(350000)), 'Version 1 was accepted. Start a new proposal for a changed deal.', 'proposal_accepted',
                   'T13: version 2 can''t be saved after version 1 was accepted (proposal_accepted)');
select _pp_refused(_pp_q_ask('ia', 2), 'Version 1 was accepted. Start a new proposal for a changed deal.', 'proposal_accepted',
                   'T13: version 2 can''t be asked for after version 1 was accepted (proposal_accepted)');
select _pp_discard('ia', 2);
select _pp_is(_pp_sb('ia', 2) || '|' || _pp_sb('ia', 1) || '|'
              || _pp_has_note('ia', format('Proposal %s, version 2 discarded', _pp_ref('ia')))::text || '|'
              || _pp_refusal(_pp_q_start('ia'), 'Version 1 was accepted. Start a new proposal for a changed deal.', 'proposal_accepted'),
              'discarded/discarded|accepted/sent|1|refused', 'T13: version 2 can still be discarded after version 1 was accepted');
reset role;

-- 2. ib: version 2 below tariff, asked for with a padded reason, then version 1 accepted while it waits
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('ib', _pp_two());
select _pp_send('ib', 1);
select _pp_start('ib');
select _pp_save('ib', 2, _pp_two(350000));
select _pp_ask('ib', 2, '   E2E Proposals: padded reason here   ');
select _pp_outcome('ib', 1, 'accepted', null, null, 'E2E accepted while version 2 waits');
reset role;
select _pp_is((select reason from public.approval_requests where id = _pp_req('ib', 2)) || '|'
              || _pp_has_note('ib', format('Proposal %s, version 2: asked %s for approval: E2E Proposals: padded reason here', _pp_ref('ib'),
                                           _pp_deciders('pp-staff@example.test')))::text,
              'E2E Proposals: padded reason here|1', 'N4: the approval reason is stored trimmed');
select _pp_is(_pp_sb('ib', 2), 'waiting/accepted', 'T13: a version waiting when its proposal was accepted shows waiting with send_blocker accepted');
select _as('pp-super-b@example.test', 'fresh');
set role authenticated;
select _pp_decide('ib', 2, 'approved');
reset role;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_is(_pp_sb('ib', 2) || '|'
              || _pp_refusal(_pp_q_send('ib', 2), 'Version 1 was accepted. Start a new proposal for a changed deal.', 'proposal_accepted'),
              'approved/accepted|refused', 'T13: approving it doesn''t make it sendable');
select _pp_discard('ib', 2);
reset role;
select _pp_is((select format('%s|%s', void_reason, voided_at is not null) from public.approval_requests where id = _pp_req('ib', 2)) || '|'
              || _pp_has_note('ib', format('Approval for proposal %s, version 2 cancelled: Version 2 was discarded', _pp_ref('ib')))::text,
              'Version 2 was discarded|t|1', 'T13: discarding it cancels its unused approval');

-- 3. ic: version 1 accepted, version 2 a draft (committed); a closed lead answers first
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('ic', _pp_two());
select _pp_send('ic', 1);
select _pp_start('ic');
select _pp_outcome('ic', 1, 'accepted', null, null, 'E2E accepted, version 2 left as a draft');
reset role;
begin;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select mark_lead_won(_pp_k('l_ic'), 'E2E Proposals: signed');
select _pp_is(_pp_sb('ic', 2) || '|'
              || _pp_refusal(_pp_q_send('ic', 2), 'This lead was closed, so the proposal can''t be sent. Reopen the lead first.', 'lead_closed'),
              'draft/lead_closed|refused', 'T13: a closed lead answers lead_closed before proposal_accepted');
reset role;
rollback;

-- 4. N2: the line guard reads a table, so it pins search_path like every other 05 function that does
select _pp_is((select proconfig::text from pg_proc where oid = 'public.proposal_line_guard()'::regprocedure), '{search_path=public}',
              'N2: proposal_line_guard pins search_path');

-- ── 10. Discard (AC-10) ───────────────────────────────────────────────────────────────
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('ds26', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1, 300000))));
select _pp_ask('ds26', 1);
reset role;
select _as('pp-super-a@example.test', 'fresh');
set role authenticated;
select _pp_decide('ds26', 1, 'rejected');
reset role;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_start('ds26');
select _pp_refused(_pp_q_discard('ds26', 2, repeat('n', 1001)), 'Keep the reason under 1,000 characters.', null,
                   'AC-10: a reason over 1,000 characters is refused');
select _pp_discard('ds26', 2, '  E2E discard reason  ');
select _pp_new('dn27', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1))));
select _pp_discard('dn27', 1);
reset role;
select _pp_is((select string_agg(format('%s|%s|%s', version_no, discarded_by = _pp_u('pp-staff@example.test'), discard_reason), '; ' order by version_no)
                 from public.proposal_versions where proposal_id = _pp_k('ds26')),
              '1|t|E2E discard reason; 2|t|E2E discard reason', 'AC-10: discarding a never-sent proposal discards every version, with the trimmed reason');
select _pp_is(_pp_has_note('ds26', format('Proposal %s discarded: E2E discard reason', _pp_ref('ds26')))::text || '|'
              || _pp_event('PROPOSAL_DISCARDED', _pp_v('ds26', 2)),
              '1|1:' || jsonb_build_object('lead_id', _pp_k('l_ds26'), 'proposal_id', _pp_k('ds26'), 'version_no', 2, 'whole_proposal', true)::text,
              'AC-10: the note "Proposal … discarded: …" and PROPOSAL_DISCARDED for the whole proposal');
select _pp_is(_pp_has_note('dn27', format('Proposal %s discarded', _pp_ref('dn27')))::text || '|' || coalesce(_pp_vf('dn27', 1, 'discard_reason'), 'none'),
              '1|none', 'AC-10: without a reason the note is "Proposal … discarded" and no reason is stored');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_start('ds26'), 'This proposal was discarded. Start a new proposal instead.', 'proposal_discarded',
                   'AC-10: a discarded proposal can''t get a new version (proposal_discarded)');
select _pp_new('dd28', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2))));
select _pp_send('dd28', 1);
select _pp_start('dd28');
select _pp_save('dd28', 2, _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 2, 350000))));
select _pp_ask('dd28', 2);
reset role;
select _as('pp-super-a@example.test', 'fresh');
set role authenticated;
select _pp_decide('dd28', 2, 'rejected');
reset role;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_start('dd28');
select _pp_discard('dd28', 3, 'E2E discard reason');
reset role;
select _pp_is((select string_agg(format('%s|%s', version_no, discarded_at is not null), '; ' order by version_no)
                 from public.proposal_versions where proposal_id = _pp_k('dd28'))
              || '|' || _pp_view(_pp_v('dd28', 1), 'is_current') || '|' || _pp_view(_pp_v('dd28', 1), 'current_version_no'),
              '1|f; 2|t; 3|t|true|1', 'AC-10: after a sent version, every later unsent version is discarded and the sent one is current again');
select _pp_is(_pp_has_note('dd28', format('Proposal %s, version 3 discarded: E2E discard reason', _pp_ref('dd28')))::text || '|'
              || _pp_event('PROPOSAL_DISCARDED', _pp_v('dd28', 3)),
              '1|1:' || jsonb_build_object('lead_id', _pp_k('l_dd28'), 'proposal_id', _pp_k('dd28'), 'version_no', 3, 'whole_proposal', false)::text,
              'AC-10: the note "Proposal …, version 3 discarded: …" and PROPOSAL_DISCARDED');
select _as('pp-staff-2@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_discard('dd28', 1), format('E2E Proposals Staff already marked this version sent at %s. Nothing was changed.',
                                                    _pp_t(_pp_vf('dd28', 1, 'sent_at')::timestamptz)),
                   'already_sent', 'AC-10: a sent version can''t be discarded (already_sent)');
select _pp_refused(_pp_q_discard('d8', 1), 'E2E Proposals Staff already asked for approval of this version.', 'approval_waiting_exists',
                   'AC-10: a version with a waiting request can''t be discarded (approval_waiting_exists)');
select _pp_refused(_pp_q_discard('r13', 1), $m$Version 2 is newer, so this version can't be changed.$m$, 'version_not_current',
                   'AC-10: an older version can''t be discarded (version_not_current)');
select _pp_refused(_pp_q_discard('ds26', 2), $m$This version was discarded, so it can't be changed.$m$, 'proposal_discarded',
                   'AC-10: a discarded version can''t be discarded again (proposal_discarded)');
reset role;

-- ── 11. Nothing is rewritten, even by the table owner (AC-11) ─────────────────────────
create function public._pp_owner(p_set text, p_key text, p_n int, p_msg text, p_label text) returns void language plpgsql as $$
begin
  perform public._pp_refused(format('update public.proposal_versions set %s where id = %L', p_set, public._pp_v(p_key, p_n)), p_msg, null, p_label);
end $$;
select _pp_owner(c, 'd8', 1, 'This version was sent for approval or sent, so it can''t be changed. Start a new version.',
                 'AC-11: a frozen version''s ' || split_part(c, ' ', 1) || ' can''t change')
  from unnest(array['deposit_paise = deposit_paise + 1', 'notice_months = 3', 'term_months = 7', 'availability_note = ''E2E changed''',
                    'terms_text = ''E2E changed''', 'tariff_deposit_paise = tariff_deposit_paise + 1', 'tariff_notice_months = 3',
                    'min_term_months = 1', 'approval_type = ''deposit_change''', 'approval_terms = ''{"deposit": {}}''',
                    'carried_approval_id = gen_random_uuid()', 'updated_by = public._pp_u(''pp-staff-2@example.test'')',
                    'updated_at = updated_at + interval ''1 second''', 'frozen_at = frozen_at + interval ''1 second''']) c;
select _pp_owner('valid_until = valid_until + 1', 's12', 1, 'This version was already sent.', 'AC-11: a sent version''s sent group can''t be written twice');
select _pp_owner('outcome_note = ''E2E changed''', 'ac22', 1, 'This version''s outcome was already recorded.', 'AC-11: an outcome can''t be written twice');
select _pp_owner('discard_reason = ''E2E changed''', 'ds26', 1, 'This version was discarded, so it can''t change.', 'AC-11: a discard can''t be written twice');
select _pp_owner('availability_note = ''E2E changed''', 'dn27', 1, 'This version was discarded, so it can''t change.', 'AC-11: a discarded draft can''t change at all');
select _pp_owner(format('proposal_id = %L', _pp_k('e2')), 'at', 1, 'A version''s proposal, number and author can''t change.', 'AC-11: a version''s proposal can''t change');
select _pp_owner('version_no = 9', 'at', 1, 'A version''s proposal, number and author can''t change.', 'AC-11: a version''s number can''t change');
select _pp_owner('created_by = public._pp_u(''pp-super-a@example.test'')', 'at', 1, 'A version''s proposal, number and author can''t change.', 'AC-11: a version''s author can''t change');

create function public._pp_line_sql(p_op text, p_key text, p_n int) returns text language plpgsql stable as $$
declare v uuid := public._pp_v(p_key, p_n);
begin
  return case p_op
    when 'insert' then format('insert into public.proposal_lines (version_id, position, service_code, location_id, tariff_id, service_name, '
                              || 'location_name, per, quantity, tariff_paise, price_paise, gst_percent, tariff_deposit_paise, notice_months, '
                              || 'min_commitment_months, min_quantity) select version_id, 19, ''pp_desk'', location_id, tariff_id, service_name, '
                              || 'location_name, per, quantity, tariff_paise, price_paise, gst_percent, tariff_deposit_paise, notice_months, '
                              || 'min_commitment_months, min_quantity from public.proposal_lines where version_id = %L limit 1', v)
    when 'update' then format('update public.proposal_lines set quantity = quantity + 1 where version_id = %L', v)
    else format('delete from public.proposal_lines where version_id = %L', v) end;
end $$;
select _pp_refused(_pp_line_sql(op, k, 1),
                   'This version was sent for approval, sent or discarded, so its lines can''t change. Start a new version.', null,
                   format('AC-11: a %s version''s lines can''t be %s', w, case op when 'insert' then 'added to' when 'update' then 'changed' else 'deleted' end))
  from (values ('d8', 'frozen'), ('ds26', 'discarded')) f(k, w), unnest(array['insert', 'update', 'delete']) op;
select _pp_refused(format('update public.proposal_lines set version_id = %L where version_id = %L', _pp_v('e2', 1), _pp_v('at', 1)),
                   'A line can''t move to another version.', null, 'AC-11: a line can''t move to another version');
select _pp_refused(format('update public.proposals set created_at = created_at where id = %L', _pp_k('at')),
                   'Proposals are kept. Discard a draft version instead.', null, 'AC-11: a proposal can''t be updated');
select _pp_refused(format('delete from public.proposals where id = %L', _pp_k('at')),
                   'Proposals are kept. Discard a draft version instead.', null, 'AC-11: a proposal can''t be deleted');
select _pp_refused(format('delete from public.proposal_versions where id = %L', _pp_v('at', 1)),
                   'Proposal versions are kept. Discard a draft instead.', null, 'AC-11: a version can''t be deleted');
select _pp_refused('truncate public.proposal_lines', 'Proposal lines are kept.', null, 'AC-11: proposal lines can''t be truncated');
select _pp_refused('do $x$ begin set local client_min_messages = warning; truncate public.proposal_lines cascade; end $x$', 'Proposal lines are kept.', null, 'AC-11: proposal lines can''t be truncated with cascade');
select _pp_refused('do $x$ begin set local client_min_messages = warning; truncate public.proposal_versions cascade; end $x$', 'Proposal versions are kept. Discard a draft instead.', null,
                   'AC-11: proposal versions can''t be truncated with cascade');
select _pp_refused('do $x$ begin set local client_min_messages = warning; truncate public.proposals cascade; end $x$', 'Proposals are kept. Discard a draft version instead.', null,
                   'AC-11: proposals can''t be truncated with cascade');
select _pp_refused('truncate public.proposal_versions', 'cannot truncate a table referenced in a foreign key constraint',
                   'Truncate table "proposal_lines" at the same time, or use TRUNCATE ... CASCADE.',
                   'AC-11: proposal versions can''t be truncated (their lines refer to them)');
select _pp_refused('truncate public.proposals', 'cannot truncate a table referenced in a foreign key constraint',
                   'Truncate table "proposal_versions" at the same time, or use TRUNCATE ... CASCADE.',
                   'AC-11: proposals can''t be truncated (their versions refer to them)');

select _pp_violates(format('update public.proposal_versions set frozen_at = now(), sent_at = now(), sent_by = %L, sent_on = public.today_ist(), '
                           || 'valid_until = public.today_ist() + 1 where id = %L', _pp_u('pp-staff@example.test'), _pp_v('at', 1)),
                    'proposal_version_sent_shape', 'AC-11: a sent version without a follow-up plan is refused');
select _pp_violates(format('update public.proposal_versions set frozen_at = now(), sent_at = now(), sent_by = %L, sent_on = public.today_ist(), '
                           || 'valid_until = public.today_ist() + 1, followup_days = ''{}'' where id = %L', _pp_u('pp-staff@example.test'), _pp_v('at', 1)),
                    'proposal_version_sent_shape', 'AC-11: a sent version with an empty follow-up plan is refused');
-- The sent group is all or nothing, and the plan is a flat list of 1 to 8 days, each 1 to 90 (architect, 58d5118)
create function public._pp_sent_sql(p_key text, p_valid text, p_days text, p_extra text default '') returns text language plpgsql stable as $$
begin
  return format('update public.proposal_versions set frozen_at = now(), sent_at = now(), sent_by = %L, sent_on = public.today_ist(), '
                || 'valid_until = %s, followup_days = %s%s where id = %L',
                public._pp_u('pp-staff@example.test'), p_valid, p_days, p_extra, public._pp_v(p_key, 1));
end $$;
-- A direct write that must be accepted (it is undone at once)
create function public._pp_accepts(p_sql text, p_label text) returns void language plpgsql as $$
declare v_msg text;
begin
  begin
    execute p_sql;
    raise exception 'pp: accepted';
  exception when others then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg <> 'pp: accepted' then raise exception 'FAIL: % (refused: %)', p_label, v_msg; end if;
  raise notice 'ok  %', p_label;
end $$;
select _pp_violates(_pp_sent_sql('at', 'null', '''{3}'''), 'proposal_version_sent_shape', 'AC-11: a sent version without a valid-until date is refused');
select _pp_violates(_pp_sent_sql('at', 'public.today_ist() + 1', '''{3,null}'''), 'proposal_version_sent_shape', 'AC-11: a follow-up plan with an empty day is refused');
select _pp_violates(_pp_sent_sql('at', 'public.today_ist() + 1', '''{0,3}'''), 'proposal_version_sent_shape', 'AC-11: a follow-up plan with day 0 is refused');
select _pp_violates(_pp_sent_sql('at', 'public.today_ist() + 1', '''{3,91}'''), 'proposal_version_sent_shape', 'AC-11: a follow-up plan with day 91 is refused');
select _pp_violates(_pp_sent_sql('at', 'public.today_ist() + 1', '''{{3},{5}}'''), 'proposal_version_sent_shape', 'AC-11: a two-level follow-up plan is refused');
select _pp_accepts(_pp_sent_sql('at', 'public.today_ist() + 1', '''{1,90}'''), 'AC-11 control: a sent group with a plan of days 1 and 90 is accepted');
select _pp_violates(_pp_sent_sql('at', 'public.today_ist() + 1', '''{3}''',
                                 format(', outcome_at = now(), outcome_by = %L, outcome_note = ''E2E note''', _pp_u('pp-staff@example.test'))),
                    'proposal_version_outcome_shape', 'AC-11: outcome details without an outcome are refused');
select _pp_violates(format('update public.proposal_versions set approval_terms = ''{"notice": {"tariff_months": 2, "requested_months": 1}}'' where id = %L', _pp_v('at', 1)),
                    'proposal_version_approval_shape', 'AC-11: approval terms without an approval type are refused');
select _pp_violates(format('update public.proposal_versions set frozen_at = now(), sent_at = now(), sent_by = %L, sent_on = public.today_ist(), '
                           || 'valid_until = public.today_ist(), followup_days = ''{3}'' where id = %L', _pp_u('pp-staff@example.test'), _pp_v('at', 1)),
                    'proposal_version_sent_shape', 'AC-11: a valid-until date on the send date is refused');
select _pp_violates(format('update public.proposal_versions set frozen_at = now(), sent_at = now(), sent_by = %L, sent_on = public.today_ist(), '
                           || 'valid_until = public.today_ist() + 1, followup_days = ''{3}'' where id = %L', _pp_u('pp-staff@example.test'), _pp_v('e2', 1)),
                    'proposal_version_sent_shape', 'AC-11: a sent version that needed approval without an approval is refused');
select _pp_violates(format('update public.proposal_versions set outcome = ''accepted'', outcome_at = now(), outcome_by = %L, '
                           || 'outcome_note = ''E2E note'' where id = %L', _pp_u('pp-staff@example.test'), _pp_v('at', 1)),
                    'proposal_version_outcome_shape', 'AC-11: an outcome on an unsent version is refused');
select _pp_violates(format('update public.proposal_versions set outcome = ''declined'', outcome_at = now(), outcome_by = %L, '
                           || 'outcome_note = ''E2E note'' where id = %L', _pp_u('pp-staff@example.test'), _pp_v('s12', 1)),
                    'proposal_version_outcome_shape', 'AC-11: a declined outcome without a reason is refused');
select _pp_violates(format('update public.proposal_versions set discarded_at = now(), discarded_by = %L where id = %L',
                           _pp_u('pp-staff@example.test'), _pp_v('s12', 1)),
                    'proposal_version_discard_shape', 'AC-11: a sent version can''t be discarded');
select _pp_violates(format('update public.proposal_versions set approval_type = ''price_exception'' where id = %L', _pp_v('at', 1)),
                    'proposal_version_approval_shape', 'AC-11: an approval type without terms is refused');
select _pp_violates(format('update public.proposal_versions set deposit_paise = -1 where id = %L', _pp_v('at', 1)),
                    'proposal_version_amounts', 'AC-11: a negative deposit is refused');
select _pp_violates(format('update public.proposal_lines set period = ''day'' where version_id = %L', _pp_v('at', 1)),
                    'proposal_line_monthly', 'AC-11: a line priced other than per month is refused');

begin;
select set_config('pp.snap', (select md5(string_agg(to_jsonb(l)::text, ',' order by l.id)) from public.proposal_lines l)
                             || (select md5(string_agg(to_jsonb(v)::text, ',' order by v.id)) from public.proposal_versions v), false);
select _as('pp-super-a@example.test', 'fresh');
select set_tariff('pp_seat', _pp_loc('PPX1'), 'month', 420000, 'months', 1, null, null, 0, 1, '', 18, public.today_ist(), 'E2E Proposals price change');
select set_tariff('pp_cabin', null, 'month', 1400000, 'months', 2, null, 2, 0, 1, '', 18, public.today_ist(), 'E2E Proposals price change');
select _pp_is((select md5(string_agg(to_jsonb(l)::text, ',' order by l.id)) from public.proposal_lines l)
              || (select md5(string_agg(to_jsonb(v)::text, ',' order by v.id)) from public.proposal_versions v), _pp_s('snap'),
              'AC-11: a new tariff version leaves every saved line and version byte-identical');
rollback;

-- ── 14. Lead rules are unchanged (AC-14) ──────────────────────────────────────────────
-- Characterization (green before and after FR-1): the column lists captured from main on 2026-12-21
select _pp_is((select string_agg(attname, ',' order by attnum) from pg_attribute
                where attrelid = 'public.leads'::regclass and attnum > 0 and not attisdropped),
              'id,ref,kind,existing_client,contact_name,designation,company,mobile,whatsapp,email,source,source_detail,aggregator_id,'
              || 'aggregator_ref,service_codes,seats,location_ids,move_in,duration_months,budget_paise,notes,availability_note,owner_id,stage,'
              || 'stage_changed_at,next_followup,lost_reason,lost_detail,check_back_on,closed_at,won_note,created_by,created_at,updated_at',
              'AC-14: leads keeps its columns (characterization)');
select _pp_is((select string_agg(attname, ',' order by attnum) from pg_attribute
                where attrelid = 'public.lead_overview'::regclass and attnum > 0 and not attisdropped),
              'id,ref,kind,existing_client,contact_name,designation,company,mobile,whatsapp,email,source,source_detail,aggregator_id,'
              || 'aggregator_ref,service_codes,seats,location_ids,move_in,duration_months,budget_paise,notes,availability_note,owner_id,stage,'
              || 'stage_changed_at,next_followup,lost_reason,lost_detail,check_back_on,closed_at,won_note,created_by,created_at,updated_at,'
              || 'owner_name,last_attempt_at,last_reply_at,attempts,unanswered_attempts,silent_days,is_open,followup_state,close_or_extend',
              'AC-14: lead_overview keeps its columns (characterization)');

select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_refused(format('select public.set_lead_stage(%L::uuid, ''proposal_sent'', null)', _pp_k('l_at')), 'That stage is set by other actions.', null,
                   'AC-14: a new lead still can''t be moved to Proposal sent by hand');
select _pp_refused(format('select public.set_lead_stage(%L::uuid, ''proposal_sent'', null)', _pp_k('l_s10')), 'That stage is set by other actions.', null,
                   'AC-14: … nor a lead already at Proposal sent');
select _pp_new('won31', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1, 300000))));
select _pp_ask('won31', 1);
select _pp_new('lost32', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1, 300000))));
select _pp_ask('lost32', 1);
select mark_lead_won(_pp_k('l_won31'), 'E2E Proposals: signed for one seat');
select close_lead_lost(_pp_k('l_lost32'), 'price_too_high', null, null);
reset role;
select _pp_is((select decision from public.approval_requests where id = _pp_req('won31', 1)) || '|' || _pp_sb('won31', 1),
              'no_longer_needed|closed/lead_closed', 'AC-14: marking a lead won closes its waiting proposal request; the version shows closed');
select _pp_is((select decision from public.approval_requests where id = _pp_req('lost32', 1)) || '|' || _pp_sb('lost32', 1),
              'no_longer_needed|closed/lead_closed', 'AC-14: … and so does marking it lost');
create function public._pp_closed_all(p_key text, p_label text) returns void language plpgsql as $$
declare c constant text := 'This lead was closed, so the proposal can''t be sent. Reopen the lead first.';
begin
  perform public._pp_refused(public._pp_q_create(public._pp_k('l_' || p_key), public._pp_body(jsonb_build_array(public._pp_line('pp_seat', 'PPX1', 1)))),
                             c, 'lead_closed', 'AC-14: ' || p_label || ': create_proposal is refused (lead_closed)');
  perform public._pp_refused(public._pp_q_save(p_key, 1, public._pp_body(jsonb_build_array(public._pp_line('pp_seat', 'PPX1', 1)))),
                             c, 'lead_closed', 'AC-14: ' || p_label || ': save_proposal_draft is refused (lead_closed)');
  perform public._pp_refused(public._pp_q_start(p_key), c, 'lead_closed', 'AC-14: ' || p_label || ': start_proposal_version is refused (lead_closed)');
  perform public._pp_refused(public._pp_q_ask(p_key, 1), c, 'lead_closed', 'AC-14: ' || p_label || ': request_proposal_approval is refused (lead_closed)');
  perform public._pp_refused(public._pp_q_send(p_key, 1), c, 'lead_closed', 'AC-14: ' || p_label || ': mark_proposal_sent is refused (lead_closed)');
  perform public._pp_refused(public._pp_q_outcome(p_key, 1, 'accepted'), c, 'lead_closed', 'AC-14: ' || p_label || ': record_proposal_outcome is refused (lead_closed)');
  perform public._pp_refused(public._pp_q_discard(p_key, 1), c, 'lead_closed', 'AC-14: ' || p_label || ': discard_proposal_version is refused (lead_closed)');
end $$;
grant execute on function public._pp_closed_all(text, text) to authenticated;
set role authenticated;
select _pp_closed_all('won31', 'a won lead');
select _pp_closed_all('lost32', 'a lost lead');
select reopen_lead(_pp_k('l_lost32'), public.today_ist() + 1, 'E2E Proposals: back again');
select _pp_start('lost32');
reset role;
select _pp_is(_pp_sb('lost32', 1) || '|' || _pp_sb('lost32', 2), 'replaced/not_current|draft/approval_needed',
              'AC-14: after Reopen, a new version can be started');

-- ── 12. Who sees what, and who can write (AC-12) ──────────────────────────────────────
create function public._pp_seen() returns text language plpgsql as $$
begin
  return format('%s/%s/%s/%s/%s', (select count(*) from public.proposals), (select count(*) from public.proposal_versions),
                (select count(*) from public.proposal_lines), (select count(*) from public.proposal_version_overview),
                (select count(*) from public.proposal_price_list));
end $$;
-- Every row, counted as the owner; the price list from the tables (open location × active long-term service with a monthly tariff today)
create function public._pp_all() returns text language plpgsql security definer set search_path = public as $$
begin
  return format('%s/%s/%s/%s/%s', (select count(*) from public.proposals), (select count(*) from public.proposal_versions),
                (select count(*) from public.proposal_lines), (select count(*) from public.proposal_versions),
                (select count(*) from locations loc cross join services s
                  where loc.active and s.active and s.term = 'long'
                    and exists (select 1 from tariffs t where t.service_code = s.code and t.unit = 'month'
                                  and (t.location_id = loc.id or t.location_id is null)
                                  and t.effective_from <= today_ist() and (t.effective_to is null or t.effective_to >= today_ist()))));
end $$;
create function public._pp_anon() returns text language plpgsql as $$
declare r text; out text := ''; m text;
begin
  foreach r in array array['proposals', 'proposal_versions', 'proposal_lines', 'proposal_version_overview', 'proposal_price_list'] loop
    begin
      execute format('select count(*) from public.%I', r);
      out := out || r || ': read; ';
    exception when others then
      get stacked diagnostics m = message_text;
      out := out || m || '; ';
    end;
  end loop;
  return out;
end $$;
grant execute on function public._pp_seen(), public._pp_all(), public._pp_anon() to authenticated, anon;

select _as('pp-super-a@example.test', 'aal2');
set role authenticated;
select set_config('pp.seen', _pp_seen(), false);
reset role;
select _pp_is(_pp_s('seen'), _pp_all(), 'AC-12: a super admin at aal2 reads every proposal, version, line, overview row and price-list row');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select set_config('pp.seen', _pp_seen(), false);
reset role;
select _pp_is(_pp_s('seen'), _pp_all(), 'AC-12: a staff user at aal2 reads every row too');
select _t((select count(*) >= 30 from public.proposals) and split_part(_pp_all(), '/', 5)::int >= 8,
          'AC-12 setup: the counts are not vacuous (at least 30 proposals and 8 price-list rows)');
select _as('pp-landlord@example.test', 'aal2');
set role authenticated;
select set_config('pp.seen', _pp_seen(), false);
reset role;
select _pp_is(_pp_s('seen') || '|' || (select count(*) > 0 from public.proposals)::text, '0/0/0/0/0|true',
              'AC-12: a landlord linked to the proposals'' location reads nothing, while rows exist');
select _as('pp-disabled@example.test', 'aal2');
set role authenticated;
select set_config('pp.seen', _pp_seen(), false);
reset role;
select _pp_is(_pp_s('seen') || '|' || (select count(*) > 0 from public.proposals)::text, '0/0/0/0/0|true',
              'AC-12: a disabled user reads nothing, while rows exist');
select _as('pp-staff@example.test', 'aal1');
set role authenticated;
select set_config('pp.seen', _pp_seen(), false);
reset role;
select _pp_is(_pp_s('seen') || '|' || (select count(*) > 0 from public.proposals)::text, '0/0/0/0/0|true',
              'AC-12: staff with only the email code read nothing, while rows exist');
select _as('pp-unknown@example.test', 'aal2');
set role authenticated;
select set_config('pp.seen', _pp_seen(), false);
reset role;
select _pp_is(_pp_s('seen') || '|' || (select count(*) > 0 from public.proposals)::text, '0/0/0/0/0|true',
              'AC-12: a user with no staff account reads nothing, while rows exist');
select set_config('request.jwt.claims', '', false);
set role anon;
select set_config('pp.seen', _pp_anon(), false);
reset role;
select _pp_is((select count(*) > 0 from public.proposals)::text || '|' || _pp_s('seen'), 'true|permission denied for table proposals; permission denied for table proposal_versions; '
              || 'permission denied for table proposal_lines; permission denied for view proposal_version_overview; '
              || 'permission denied for view proposal_price_list; ', 'AC-12: anon can read none of the five');

select _pp_is((select string_agg(c.relname || ' ' || coalesce((select string_agg(a.grantee::regrole::text || ':' || a.privilege_type, ',' order by 1)
                                                               from aclexplode(c.relacl) a
                                                              where a.grantee in ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole)), '-'),
                                 '; ' order by c.relname)
                 from pg_class c where c.oid in ('public.proposals'::regclass, 'public.proposal_versions'::regclass, 'public.proposal_lines'::regclass,
                                                 'public.proposal_version_overview'::regclass, 'public.proposal_price_list'::regclass,
                                                 'public.proposal_ref_seq'::regclass)),
              'proposal_lines authenticated:SELECT; proposal_price_list authenticated:SELECT; proposal_ref_seq -; '
              || 'proposal_version_overview authenticated:SELECT; proposal_versions authenticated:SELECT; proposals authenticated:SELECT',
              'AC-12: authenticated holds only SELECT on the five; anon and service_role nothing; no API role uses proposal_ref_seq');

-- The functions: exactly these 22 exist; EXECUTE for the API roles is exactly as listed (and none on 04's internals)
with want(sig, roles) as (values
  ('create_proposal(uuid,jsonb)', 'authenticated'), ('save_proposal_draft(uuid,jsonb,timestamp with time zone)', 'authenticated'),
  ('start_proposal_version(uuid)', 'authenticated'), ('request_proposal_approval(uuid,text)', 'authenticated'),
  ('mark_proposal_sent(uuid,date,text)', 'authenticated'), ('record_proposal_outcome(uuid,text,text,text,text)', 'authenticated'),
  ('discard_proposal_version(uuid,text)', 'authenticated'), ('price_basis_word(text)', 'authenticated'),
  ('proposal_guard()', '-'), ('proposal_version_guard()', '-'), ('proposal_line_guard()', '-'), ('proposal_approval_decided()', '-'),
  ('proposal_current_no(uuid)', '-'), ('proposal_lock(uuid)', '-'), ('proposal_check_current(proposal_versions,text)', '-'),
  ('proposal_waiting_requester(proposal_versions)', '-'), ('proposal_applicable_approval(proposal_versions)', '-'),
  ('proposal_commercial_key(uuid)', '-'), ('proposal_min_text(text,integer,text,boolean)', '-'),
  ('proposal_check_ready(proposal_versions)', '-'), ('proposal_write_draft(uuid,jsonb,boolean)', '-'),
  ('proposal_settle_approvals(uuid,text)', '-')),
have as (
  select regexp_replace(p.oid::regprocedure::text, '^public\.', '') as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and (p.proname like 'proposal\_%' or p.proname = 'price_basis_word'
         or p.proname in ('create_proposal', 'save_proposal_draft', 'start_proposal_version', 'request_proposal_approval',
                          'mark_proposal_sent', 'record_proposal_outcome', 'discard_proposal_version'))),
d as (
  select (select string_agg(sig, ', ' order by sig) from (select sig from have except select sig from want) x) as extra,
         (select string_agg(sig, ', ' order by sig) from (select sig from want except select sig from have) y) as missing)
select _t(extra is null and missing is null,
          'AC-12: public holds exactly the 22 proposal functions (7 actions, price_basis_word and 14 internal)'
          || case when extra is null and missing is null then '' else ' (extra: ' || coalesce(extra, 'none') || '; missing: ' || coalesce(missing, 'none') || ')' end)
from d;
with want(sig,roles) as (values
  ('create_proposal(uuid,jsonb)','authenticated'), ('save_proposal_draft(uuid,jsonb,timestamp with time zone)','authenticated'),
  ('start_proposal_version(uuid)','authenticated'), ('request_proposal_approval(uuid,text)','authenticated'),
  ('mark_proposal_sent(uuid,date,text)','authenticated'), ('record_proposal_outcome(uuid,text,text,text,text)','authenticated'),
  ('discard_proposal_version(uuid,text)','authenticated'), ('price_basis_word(text)','authenticated'),
  ('proposal_guard()','-'), ('proposal_version_guard()','-'), ('proposal_line_guard()','-'), ('proposal_approval_decided()','-'),
  ('proposal_current_no(uuid)','-'), ('proposal_lock(uuid)','-'), ('proposal_check_current(proposal_versions,text)','-'),
  ('proposal_waiting_requester(proposal_versions)','-'), ('proposal_applicable_approval(proposal_versions)','-'),
  ('proposal_commercial_key(uuid)','-'), ('proposal_min_text(text,integer,text,boolean)','-'),
  ('proposal_check_ready(proposal_versions)','-'), ('proposal_write_draft(uuid,jsonb,boolean)','-'),
  ('proposal_settle_approvals(uuid,text)','-'),
  ('void_approval(uuid,text)','-'), ('insert_approval_request(text,uuid,text,uuid,integer,date,jsonb,text)','-'),
  ('approved_request_for(text,uuid,integer)','-')),
have as (
  select regexp_replace(p.oid::regprocedure::text, '^public\.', '') as sig,
         coalesce((select string_agg(r, ',' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r
                    where has_function_privilege(r, p.oid, 'EXECUTE')), '-') as roles
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and regexp_replace(p.oid::regprocedure::text, '^public\.', '') in (select sig from want)),
d as (
  select (select string_agg(sig || ' ' || roles, ', ' order by sig) from (select sig, roles from have except select sig, roles from want) x) as extra,
         (select string_agg(sig || ' ' || roles, ', ' order by sig) from (select sig, roles from want except select sig, roles from have) y) as missing)
select _t(extra is null and missing is null,
          'AC-12: authenticated executes exactly the 7 actions and price_basis_word; no API role executes the 14 internal functions or 04''s three'
          || case when extra is null and missing is null then '' else ' (extra: ' || coalesce(extra, 'none') || '; missing: ' || coalesce(missing, 'none') || ')' end)
from d;

select _as('pp-landlord@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_create(_pp_k('l_at'), _pp_two()), 'Only the Pulsebay team can prepare proposals.', null, 'AC-12: a landlord can''t create a proposal');
select _pp_refused(_pp_q_save('at', 1, _pp_two()), 'Only the Pulsebay team can prepare proposals.', null, 'AC-12: a landlord can''t save a draft');
select _pp_refused(_pp_q_start('s12'), 'Only the Pulsebay team can prepare proposals.', null, 'AC-12: a landlord can''t start a version');
select _pp_refused(_pp_q_ask('rd', 1), 'Only the Pulsebay team can ask for approval.', null, 'AC-12: a landlord can''t ask for approval');
select _pp_refused(_pp_q_send('at', 1), 'Only the Pulsebay team can send proposals.', null, 'AC-12: a landlord can''t mark a version sent');
select _pp_refused(_pp_q_outcome('s12', 1, 'accepted'), 'Only the Pulsebay team can record outcomes.', null, 'AC-12: a landlord can''t record an outcome');
select _pp_refused(_pp_q_discard('at', 1), 'Only the Pulsebay team can discard proposals.', null, 'AC-12: a landlord can''t discard');
reset role;
-- The other six actions for a disabled user, an email-code-only session and a user with no account (save is in §2)
create function public._pp_not_staff(p_who text) returns void language plpgsql as $$
begin
  perform public._pp_refused(public._pp_q_create(public._pp_k('l_at'), public._pp_two()), 'Only the Pulsebay team can prepare proposals.', null,
                             'AC-12: ' || p_who || ' can''t create a proposal');
  perform public._pp_refused(public._pp_q_start('s12'), 'Only the Pulsebay team can prepare proposals.', null, 'AC-12: ' || p_who || ' can''t start a version');
  perform public._pp_refused(public._pp_q_ask('rd', 1), 'Only the Pulsebay team can ask for approval.', null, 'AC-12: ' || p_who || ' can''t ask for approval');
  perform public._pp_refused(public._pp_q_send('at', 1), 'Only the Pulsebay team can send proposals.', null, 'AC-12: ' || p_who || ' can''t mark a version sent');
  perform public._pp_refused(public._pp_q_outcome('s12', 1, 'accepted'), 'Only the Pulsebay team can record outcomes.', null,
                             'AC-12: ' || p_who || ' can''t record an outcome');
  perform public._pp_refused(public._pp_q_discard('at', 1), 'Only the Pulsebay team can discard proposals.', null, 'AC-12: ' || p_who || ' can''t discard');
end $$;
grant execute on function public._pp_not_staff(text) to authenticated;
select _as('pp-disabled@example.test', 'aal2');
set role authenticated;
select _pp_not_staff('a disabled user');
reset role;
select _as('pp-staff@example.test', 'aal1');
set role authenticated;
select _pp_not_staff('staff with only the email code');
reset role;
select _as('pp-unknown@example.test', 'aal2');
set role authenticated;
select _pp_not_staff('a user with no staff account');
reset role;

-- ── 13. Status is worked out, never typed (AC-13) ─────────────────────────────────────
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('ap29', _pp_two(350000));
select _pp_ask('ap29', 1);
select _pp_new('rj30', _pp_two(350000));
select _pp_ask('rj30', 1);
select _pp_new('vd', _pp_two(350000));
select _pp_ask('vd', 1);
reset role;
select _as('pp-super-b@example.test', 'fresh');
set role authenticated;
select _pp_decide('ap29', 1, 'approved');
select _pp_decide('rj30', 1, 'rejected');
select _pp_decide('vd', 1, 'approved');
reset role;
select _pp_is(string_agg(k || ' ' || _pp_sb(k, n), '; ' order by o), want, 'AC-13: one status per fixture, with its send blocker')
  from (values (1, 'e2s', 3), (2, 'd8', 1), (3, 'ap29', 1), (4, 'k4', 2), (5, 'rj30', 1), (6, 'w9', 1), (7, 'won31', 1), (8, 's12', 1),
               (9, 'ac22', 1), (10, 'dc24', 1), (11, 'r13', 1), (12, 's10', 1), (13, 'ds26', 1), (14, 'e2s', 1), (15, 'e2s', 2)) f(o, k, n),
       (select 'e2s draft/-; d8 waiting/waiting; ap29 approved/-; k4 approved/-; rj30 rejected/approval_needed; '
               || 'w9 withdrawn/approval_needed; won31 closed/lead_closed; s12 sent/sent; ac22 accepted/sent; dc24 declined/sent; '
               || 'r13 replaced/not_current; s10 replaced/sent; ds26 discarded/discarded; e2s sent/sent; e2s discarded/discarded' as want) w
 group by want;
begin;
select _as('pp-super-a@example.test', 'fresh');
select void_approval(_pp_req('vd', 1), 'E2E void: fixture only');
select _pp_is(_pp_sb('vd', 1), 'voided/approval_needed', 'AC-13: a frozen version whose approval was cancelled shows voided (fixture only)');
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_send('vd', 1), format('This version needs an approval before it can be sent. %s haven''t approved it, or the approval was cancelled.',
                                               _pp_deciders('pp-staff@example.test')),
                   'approval_needed', 'AC-13: a voided version can''t be sent (approval_needed)');
reset role;
rollback;
select _as('pp-staff-2@example.test', 'aal2');
set role authenticated;
select _pp_refused(_pp_q_discard('e2s', 1), format('E2E Proposals Staff already marked this version sent at %s. Nothing was changed.',
                                                   _pp_t(_pp_vf('e2s', 1, 'sent_at')::timestamptz)),
                   'already_sent', 'AC-13 (A1): a sent version that is no longer current answers already_sent to discard too');
select _pp_refused(_pp_q_send('e2s', 1), format('E2E Proposals Staff already marked this version sent at %s. Nothing was changed.',
                                                _pp_t(_pp_vf('e2s', 1, 'sent_at')::timestamptz)),
                   'already_sent', 'AC-13 (A1): … and to send');
reset role;
select _pp_is(_pp_pairing(), (select count(*) from public.proposal_versions v join public.proposals p on p.id = v.proposal_id
                                join public.leads l on l.id = p.lead_id where l.company = 'E2E Proposals Co')::text || ' versions; ',
              'AC-13: on every version, send_blocker is null exactly when sending works, and each blocker gives its paired refusal');

-- ── 15. The 04 interface (T6), AC-3's terms and AC-19 ─────────────────────────────────
select _t((select count(*) filter (where approval_id is not null) >= 1 and count(*) filter (where carried_approval_id is not null) >= 1
             from public.proposal_versions), 'T6 setup: at least one version was sent under an approval and one carries an approval');
select _pp_is((select count(*)::text from public.proposal_versions v
                where (v.approval_id is not null and not exists (
                         select 1 from public.approval_requests r where r.id = v.approval_id and r.target_type = 'proposal_version'
                            and r.target_id = v.proposal_id and r.target_version <= v.version_no and r.decision = 'approved'
                            and r.decided_at < v.sent_at))
                   or (v.carried_approval_id is not null and not exists (
                         select 1 from public.approval_requests r where r.id = v.carried_approval_id and r.target_type = 'proposal_version'
                            and r.target_id = v.proposal_id and r.target_version < v.version_no and r.decision = 'approved'))),
              '0', 'T6: every approval a version was sent under or carries is an approved request for an earlier or the same version of its proposal');
create function public._pp_terms_ok() returns text language plpgsql as $$
declare r record; n int := 0; bad text := '';
begin
  for r in select v.id, v.approval_type, v.approval_terms from public.proposal_versions v where v.approval_type is not null loop
    n := n + 1;
    begin
      perform public.check_approval_terms(r.approval_type, r.approval_terms);
    exception when others then bad := bad || r.id || ' ';
    end;
  end loop;
  return case when n >= 10 then bad else 'only ' || n || ' versions need approval' end;
end $$;
select _pp_is(_pp_terms_ok(), '', 'AC-3: 04''s check_approval_terms accepts every stored approval type and terms');
select _pp_is((select count(*)::text from public.business_events e where e.type = 'PROPOSAL_APPROVED'
                  and not exists (select 1 from public.proposal_versions v where v.id = e.record_id)), '0',
              'AC-5: PROPOSAL_APPROVED is logged only for a real version');
select _t((select count(*) >= 1 from public.approval_requests r where r.target_type = 'proposal_version' and r.decision = 'approved'
              and not exists (select 1 from public.proposal_versions v where v.proposal_id = r.target_id and v.version_no = r.target_version)),
          'AC-5: approvals with no version (approvals.sql) exist, and the trigger let them through');
select _t((select count(*) >= 3 from public.proposal_versions where sent_at is not null), 'AC-19 setup: at least three versions were sent');
select _t((select count(*) filter (where cardinality(followup_days) >= 1) = count(*) from public.proposal_versions where sent_at is not null),
          'AC-19: every sent version started a follow-up plan (M3)');

-- ── 16. The lead page reads one lead's versions without scanning (NFR-02) ─────────────
create function public._pp_plan(p_lead uuid) returns text language plpgsql as $$
declare j json;
begin
  execute 'explain (analyze, format json) select * from public.proposal_version_overview where lead_id = $1' into j using p_lead;
  return j::text;
end $$;
grant execute on function public._pp_plan(uuid) to authenticated;
begin;
insert into public.leads (contact_name, company, email, source, owner_id, next_followup)
select format('E2E Proposals Speed %s', g), 'E2E Proposals Speed Co', format('pp-speed-%s@example.test', g), 'website',
       _pp_u('pp-staff@example.test'), public.today_ist() + 1
  from generate_series(1, 2000) g;
insert into public.proposals (lead_id, created_by)
select id, _pp_u('pp-staff@example.test') from public.leads where company = 'E2E Proposals Speed Co';
insert into public.proposal_versions (proposal_id, version_no, created_by)
select p.id, g, _pp_u('pp-staff@example.test')
  from public.proposals p join public.leads l on l.id = p.lead_id, generate_series(1, 2) g where l.company = 'E2E Proposals Speed Co';
insert into public.proposal_lines (version_id, position, service_code, location_id, tariff_id, service_name, location_name, per, quantity,
                                   tariff_paise, price_paise, gst_percent, tariff_deposit_paise, notice_months, min_commitment_months, min_quantity)
select v.id, g, case g when 1 then 'pp_seat' else 'pp_cabin' end, _pp_loc('PPX1'),
       _pp_tid(case g when 1 then 'pp_seat' else 'pp_cabin' end, 'PPX1'), 'E2E Proposals Speed line', 'E2E Proposals Centre', 'seat', 2,
       400000, 400000, 18, 800000, 0, 0, 1
  from public.proposal_versions v join public.proposals p on p.id = v.proposal_id join public.leads l on l.id = p.lead_id,
       generate_series(1, 2) g
 where l.company = 'E2E Proposals Speed Co';
select _t((select count(*) = 8000 from public.proposal_lines l join public.proposal_versions v on v.id = l.version_id
             join public.proposals p on p.id = v.proposal_id join public.leads d on d.id = p.lead_id where d.company = 'E2E Proposals Speed Co'),
          'NFR-02 setup: 2,000 made-up leads with 4,000 versions and 8,000 lines');
analyze public.leads, public.proposals, public.proposal_versions, public.proposal_lines, public.approval_requests;
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select set_config('pp.plan', _pp_plan((select id from public.leads where contact_name = 'E2E Proposals Speed 1000')), false);
reset role;
select _pp_is((select (count(*) >= 4000)::text from public.proposal_versions) || '|'
              || (coalesce(_pp_s('plan'), '') like '%"Relation Name": "proposal_versions"%')::text || '|'
              || (select coalesce(string_agg(distinct x ->> 'Relation Name', ', '), '')
                 from jsonb_path_query(_pp_s('plan')::jsonb, 'lax $.**') x
                where jsonb_typeof(x) = 'object' and x ->> 'Node Type' = 'Seq Scan'
                  and x ->> 'Relation Name' in ('proposals', 'proposal_versions', 'proposal_lines')),
              'true|true|', 'NFR-02: one lead''s versions are read with no Seq Scan on proposals, proposal_versions or proposal_lines');
rollback;

-- ── Fixtures for tests/proposals-race.sh (committed; found by their notes and reasons) ─
select _as('pp-staff@example.test', 'aal2');
set role authenticated;
select _pp_new('rc1', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1)), '{"availability_note": "E2E race: send waits for the lead lock"}'));
select _pp_new('rc2', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1)), '{"availability_note": "E2E race: send, then won"}'));
select _pp_new('rc3', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1)), '{"availability_note": "E2E race: won, then send"}'));
select _pp_new('rc4', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1, 300000))));
select _pp_ask('rc4', 1, 'E2E race: a decision against a send');
select _pp_new_on('rc4b', 'rc4', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1)), '{"availability_note": "E2E race: a send against a decision"}'));
select _pp_new('rc5', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1, 300000))));
select _pp_ask('rc5', 1, 'E2E race: a decision after a send');
select _pp_new_on('rc5b', 'rc5', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1)), '{"availability_note": "E2E race: a send before a decision"}'));
select _pp_new('rc6', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1)), '{"availability_note": "E2E race: two starts"}'));
select _pp_send('rc6', 1);
select _pp_new('rc7', _pp_body(jsonb_build_array(_pp_line('pp_seat', 'PPX1', 1)), '{"availability_note": "E2E race: two sends"}'));
reset role;
select _t((select count(*) = 7 from public.proposal_versions where availability_note like 'E2E race: %')
          and (select count(*) = 2 from public.approval_requests where reason like 'E2E race: a decision %' and decision is null),
          'proposals-race fixtures: seven versions and two waiting requests are left for tests/proposals-race.sh');
select set_config('request.jwt.claims', '', false);
