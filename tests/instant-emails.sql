-- 06c (AC-1 to AC-6, AC-9 to AC-11, AC-14, AC-15, AC-18 to AC-25): the instant emails in the database.
-- Runs after emails.sql. Run: ./tests/run.sh. Nothing is sent: the shim's net.http_post only writes down the call.
-- Everything here is made up and rolled back at the end. The @pulsebay.in addresses are "ie-..." names that nobody has.
-- `ok` lines are fixed strings; only a failure prints the values. ON_ERROR_STOP is not set here: run.sh passes it.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null
-- Where a proposal's bounce goes: an ordinary mailbox, because a Google Group refuses Amazon's bounce messages
\set bounce_box sankar@pulsebay.in

begin;

-- ── 0. People and helpers ─────────────────────────────────────────────────────────────
create function public._ie_is(p_got text, p_want text, p_label text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL: % (got: %; want: %)', p_label, coalesce(p_got, 'null'), coalesce(p_want, 'null');
  end if;
  raise notice 'ok  %', p_label;
end $$;
-- What a statement is refused with: the SQLSTATE, and the hint when there is one
create function public._ie_err(p_sql text) returns text language plpgsql as $$
declare h text;
begin
  execute p_sql; return 'not refused';
exception when others then get stacked diagnostics h = pg_exception_hint; return sqlstate || coalesce(nullif(' ' || h, ' '), '');
end $$;
grant execute on function public._ie_err(text) to authenticated;

update public.staff_users set status = 'disabled';   -- only this file's people are active here
insert into auth.users (email) values ('ie-super@pulsebay.in'), ('ie-boss@pulsebay.in'), ('ie-gone@pulsebay.in'), ('ie-one@pulsebay.in'),
  ('ie-two@pulsebay.in'), ('ie-landlord@pulsebay.in');
insert into public.staff_users (user_id, email, full_name, role, status)
select u.id, u.email, v.n, v.r::public.staff_role, v.s::public.user_status
  from auth.users u join (values
    ('ie-super@pulsebay.in', 'Iesuper Example', 'super_admin', 'active'), ('ie-boss@pulsebay.in', 'Ieboss Example', 'super_admin', 'active'),
    ('ie-gone@pulsebay.in', 'Iegone Example', 'super_admin', 'disabled'), ('ie-one@pulsebay.in', 'Ieone Example', 'staff', 'active'),
    ('ie-two@pulsebay.in', 'Ietwo Example', 'staff', 'active'), ('ie-landlord@pulsebay.in', 'Ieland Example', 'landlord', 'active')) v(e, n, r, s) on v.e = u.email;
create function public._ie_u(p text) returns uuid language sql stable security definer set search_path = public as
  $$ select user_id from staff_users where email = 'ie-' || p || '@pulsebay.in' $$;
-- Runs a statement as a signed-in person in the browser's role: 'not refused', or the refusal
create function public._ie_as(p text, p_sql text, p_level text default 'aal2') returns text language plpgsql as $$
declare r text;
begin
  perform _as('ie-' || p || '@pulsebay.in', p_level);
  set local role authenticated;
  r := _ie_err(p_sql);
  reset role;
  perform set_config('request.jwt.claims', '', false);
  return r;
end $$;
-- The one value a query gives that person
create function public._ie_get(p text, p_sql text, p_level text default 'aal2') returns text language plpgsql as $$
declare r text;
begin
  perform _as('ie-' || p || '@pulsebay.in', p_level);
  set local role authenticated;
  execute p_sql into r;
  reset role;
  perform set_config('request.jwt.claims', '', false);
  return r;
end $$;
create function public._ie_set(p_key text, p_value jsonb) returns void language sql as
  $$ insert into public.settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create function public._ie_secret() returns text language sql stable security definer as
  $$ select decrypted_secret from vault.decrypted_secrets where name = 'mailer_secret' $$;
-- A record written straight into the table. p_ago: how long it has waited
create function public._ie_put(p_kind text, p_to text, p_about uuid, p_status text default 'queued', p_ago interval default '0') returns uuid language sql as $$
  insert into public.email_outbox (kind, key, about_id, for_day, user_id, to_email, status, reason, payload, created_at, next_try_at, finished_at)
  values (p_kind, p_kind || ':' || gen_random_uuid(), p_about, public.today_ist(), public._ie_u('one'), p_to, p_status, case when p_status in ('queued', 'sending', 'sent') then null else 'x' end,
          case when p_status in ('queued', 'sending') then '{}'::jsonb end, now() - p_ago, now() - p_ago, case when p_status in ('queued', 'sending') then null else now() end)
  returning id $$;

-- ── 1. The record: new kinds, what each is about, and who can read it (AC-20, AC-25) ──
select _ie_is(_ie_err($$select _ie_put(k, 'client@ie-client.in', gen_random_uuid()) from unnest(array['approval_requested', 'approval_decided', 'proposal']) k$$), 'not refused',
              'the send record takes the three new kinds, with what each is about');
select _ie_is((select string_agg(_ie_err(format('select _ie_put(%L, %L, %s)', k, 'client@ie-client.in', a)), ', ') from
                (values ('proposal', 'null'), ('approval_requested', 'null'), ('test', 'gen_random_uuid()'), ('daily_digest', 'gen_random_uuid()'), ('other', 'gen_random_uuid()')) v(k, a)),
              '23514, 23514, 23514, 23514, 23514', 'an instant email says what it is about, a digest or test does not, and there are no other kinds');
select _ie_is(_ie_err($$select _ie_put('proposal', 'client@example.test', gen_random_uuid())$$) || ', ' || _ie_err($$select _ie_put('proposal', 'client@example.test', gen_random_uuid(), 'skipped')$$),
              '23514, not refused', 'AC-20: the table refuses a proposal email to a made-up address');
select _ie_is(_ie_err($$update public.email_outbox set about_id = gen_random_uuid() where kind = 'proposal' and status = 'queued'$$), '42501', 'what an email is about never changes');
select _ie_put('daily_digest', 'ie-one@pulsebay.in', null, 'sent'), _ie_put('test', 'ie-one@pulsebay.in', null, 'sent');
select _ie_is((select string_agg(p || ' ' || coalesce(_ie_get(p, 'select string_agg(distinct kind, '','' order by kind) from public.email_outbox', l), 'nothing'), '; ' order by n)
                 from (values (1, 'one', 'aal2'), (2, 'super', 'aal2'), (3, 'landlord', 'aal2'), (4, 'one', 'aal1'), (5, 'gone', 'aal2')) v(n, p, l)),
              'one proposal; super approval_decided,approval_requested,daily_digest,proposal,test; landlord nothing; one nothing; gone nothing',
              'AC-25: staff read the records of proposal emails and no others; landlords, half signed-in and disabled people read none');
select _ie_is((select string_agg(key || ' ' || value, ', ' order by key) from public.settings where key in ('approval_emails_on', 'proposal_emails', 'proposal_bounce_to')),
              'approval_emails_on false, proposal_bounce_to "' || :'bounce_box' || '", proposal_emails "off"', 'AC-22: both switches start off');
select _ie_is((select concat_ws(' ', b ~ '^[a-z0-9.-]+@pulsebay[.]in$', b <> 'hello@pulsebay.in') from (select value #>> '{}' as b from public.settings where key = 'proposal_bounce_to') x), 't t',
              'Bounces go to one Pulsebay mailbox, and not to the hello@ group');
select _ie_is((select string_agg(_ie_as('super', format('select set_setting(%L, %L, ''E2E reason'')', k, v), 'fresh'), ', ') from (values ('approval_emails_on', 'true'), ('proposal_emails', '"clients"'), ('proposal_bounce_to', '"x@x.in"')) x(k, v)),
              '42501, 42501, 42501', 'the general settings function refuses these settings');

delete from net.http_request_queue;

-- ── 2. The job at any hour, claiming, and the warning (AC-3, AC-15, AC-18, AC-20, AC-21) ─
insert into public.locations (code, name) values ('IEX1', 'E2E Instant Centre');
-- A version can only be sent when each location has a billing firm (11)
insert into public.location_billing_models (location_id, operating_entity_id, model, effective_from, reason)
select l.id, e.id, 'pulsebay_billed', public.today_ist() - 400, 'E2E' from public.locations l, public.operating_entities e where l.code like 'IEX1' and e.code = 'PBPL';
insert into public.services (code, name, term, price_basis) values ('ie_seat', 'E2E Instant Seat', 'long', 'per_seat');
insert into public.tariffs (service_code, unit, price_paise, deposit_kind, deposit_months, min_commitment_months, min_quantity, effective_from, reason)
values ('ie_seat', 'month', 400000, 'months', 1.0, 0, 1, public.today_ist() - 30, 'E2E Instant catalogue');
create function public._ie_lead(p_n text, p_email text) returns uuid language sql as $$
  insert into public.leads (contact_name, company, email, mobile, source, owner_id, next_followup)
  values ('E2E Instant ' || p_n, 'E2E Instant Co', p_email, '+919876500000', 'website', public._ie_u('one'), public.today_ist() + 1) returning id $$;
-- The first version of a new proposal on a new lead, made by Ieone; its id is kept as ie.<name>
create function public._ie_prop(p_n text, p_email text, p_price bigint default null) returns uuid language plpgsql as $$
declare v_pr uuid; v uuid;
begin
  perform _as('ie-one@pulsebay.in', 'aal2');
  v_pr := public.create_proposal(_ie_lead(p_n, p_email), jsonb_build_object('availability_note', '', 'lines', jsonb_build_array(jsonb_build_object(
    'service_code', 'ie_seat', 'location_id', (select id from public.locations where code = 'IEX1'), 'quantity', 12, 'price_paise', p_price))));
  select id into v from public.proposal_versions where proposal_id = v_pr;
  perform set_config('request.jwt.claims', '', false), set_config('ie.' || p_n, v::text, true);
  return v;
end $$;
create function public._ie_k(p text) returns uuid language sql stable as $$ select nullif(current_setting('ie.' || p, true), '')::uuid $$;
create function public._ie_state(p_id uuid) returns text language sql stable as $$ select concat_ws(' ', status, reason) from public.email_outbox where id = p_id $$;
create function public._ie_states(p text[]) returns text language sql stable as $$ select string_agg(n || ' ' || public._ie_state(public._ie_k('m_' || n)), ', ' order by o) from unnest(p) with ordinality x(n, o) $$;
-- A record about something, kept as ie.m_<name>
create function public._ie_mail(p_n text, p_kind text, p_to text, p_about uuid, p_who text default 'one', p_ago interval default '0') returns void language plpgsql as $$
declare v uuid := public._ie_put(p_kind, p_to, p_about, 'queued', p_ago);
begin
  alter table public.email_outbox disable trigger email_outbox_guard;
  update public.email_outbox set user_id = public._ie_u(p_who) where id = v;
  alter table public.email_outbox enable trigger email_outbox_guard;
  perform set_config('ie.m_' || p_n, v::text, true);
end $$;
create function public._ie_req(p_n text, p_who text, p_decision text default null) returns uuid language sql as $$
  with l as (select public._ie_lead(p_n, 'ie-lead-' || p_n || '@example.test') as id),
  r as (insert into public.approval_requests (type, lead_id, target_type, target_id, extend_until, reason, requested_by, decision, decision_reason, decided_by, decided_at)
        select 'lead_extension', id, 'lead', id, public.today_ist() + 9, 'E2E Instant reason', public._ie_u(p_who), p_decision, case when p_decision is not null then 'E2E Instant answer' end,
               case when p_decision is not null then public._ie_u('boss') end, case when p_decision is not null then now() end from l returning id)
  select set_config('ie.' || p_n, id::text, true)::uuid from r $$;
update public.email_outbox set status = 'skipped', reason = 'x', payload = null, finished_at = now() where status in ('queued', 'sending');

select _ie_req('waiting', 'one'), _ie_req('decided', 'one', 'approved'), _ie_req('withdrawn', 'one', 'withdrawn');
select _ie_prop(n, 'client-' || n || '@ie-client.in') from unnest(array['ok', 'closed', 'declined', 'newer', 'expired']) n;
select _ie_prop('team', 'client-team@pulsebay.in');
select _ie_is((select string_agg(_ie_as('one', format('select mark_proposal_sent(%L, null, null)', _ie_k(n))), ', ') from unnest(array['ok', 'closed', 'declined', 'newer', 'expired', 'team']) n),
              'not refused, not refused, not refused, not refused, not refused, not refused', 'the made-up proposals are marked sent');
update public.leads set stage = 'won' where id = (select p.lead_id from public.proposals p join public.proposal_versions v on v.proposal_id = p.id where v.id = _ie_k('closed'));
select _ie_is(_ie_as('one', format('select record_proposal_outcome(%L, ''accepted'', null, null, ''E2E said yes'')', _ie_k('declined'))), 'not refused', 'one has an outcome');
select _ie_is(_ie_as('one', format('select start_proposal_version(proposal_id) from public.proposal_versions where id = %L', _ie_k('newer'))), 'not refused', 'one has a newer version');
select _ie_is(_ie_as('one', format('select mark_proposal_sent(n.id, null, null) from public.proposal_versions v join public.proposal_versions n on n.proposal_id = v.proposal_id and n.version_no = 2 where v.id = %L', _ie_k('newer'))), 'not refused', 'and it is sent');
alter table public.proposal_versions disable trigger user;
update public.proposal_versions set sent_on = public.today_ist() - 5, valid_until = public.today_ist() - 1 where id = _ie_k('expired');
alter table public.proposal_versions enable trigger user;
select _ie_set('mailer_url', '"https://abcdefghijklmnopqrst.supabase.co/functions/v1/mailer"');

-- At any hour: Sunday 14 March 2027, 23:30, with the scheduled emails off
create function public._ie_at(p_day date, p_time time) returns timestamptz language sql immutable as $$ select (p_day + p_time) at time zone 'Asia/Kolkata' $$;
create function public._ie_calls() returns text language sql as $$ select count(*)::text from net.http_request_queue $$;
savepoint night;
select _ie_mail('night', 'approval_requested', 'ie-boss@pulsebay.in', _ie_k('waiting'), 'boss'), _ie_mail('nightp', 'proposal', 'client-ok@ie-client.in', _ie_k('ok'));
update public.email_outbox set created_at = _ie_at('2027-03-14', '22:00'), next_try_at = _ie_at('2027-03-14', '22:00') where status = 'queued';
select emails_tick(_ie_at('2027-03-14', '23:30'));
select _ie_is(_ie_calls() || ' ' || _ie_states(array['night', 'nightp']), '0 night queued, nightp queued', 'AC-18: switched off, instant emails wait and nobody is called');
select _ie_set('approval_emails_on', 'true');
select emails_tick(_ie_at('2027-03-14', '23:30'));
select _ie_is(_ie_calls() || ' ' || _ie_states(array['night', 'nightp']), '1 night queued, nightp queued', 'AC-18: an approval email still waiting on a Sunday night makes the job call the mailer');
select _ie_set('approval_emails_on', 'false'), _ie_set('proposal_emails', '"team"');
select emails_tick(_ie_at('2027-03-14', '23:35'));
select _ie_is(_ie_calls(), '2', 'AC-18: so does a proposal email');
select emails_tick(_ie_at('2027-03-15', '00:59'));
select _ie_is(_ie_states(array['night', 'nightp']), 'night queued, nightp queued', 'AC-18: past midnight and 2 hours 59 minutes on, they still wait');
select emails_tick(_ie_at('2027-03-15', '01:01'));
select _ie_is(_ie_states(array['night', 'nightp']), 'night failed too_late, nightp failed too_late', 'AC-18: after 3 hours they fail as too late, switched on or off');
rollback to night;

-- Claiming. Everything is checked again just before it goes
create function public._ie_claim() returns text language sql as $$ select coalesce(string_agg(kind || ' ' || to_email, ', ' order by kind, to_email), 'nothing') from public.claim_emails(public._ie_secret(), 20) $$;
select _ie_mail('digest', 'daily_digest', 'ie-one@pulsebay.in', null),
       _ie_mail('asked', 'approval_requested', 'ie-boss@pulsebay.in', _ie_k('waiting'), 'boss'), _ie_mail('answered', 'approval_requested', 'ie-boss@pulsebay.in', _ie_k('decided'), 'boss'),
       _ie_mail('pulled', 'approval_requested', 'ie-boss@pulsebay.in', _ie_k('withdrawn'), 'boss'), _ie_mail('gone', 'approval_requested', 'ie-gone@pulsebay.in', _ie_k('waiting'), 'gone'),
       _ie_mail('demoted', 'approval_requested', 'ie-two@pulsebay.in', _ie_k('waiting'), 'two'), _ie_mail('off_list', 'approval_requested', 'boss@ie-client.in', _ie_k('waiting'), 'boss'),
       _ie_mail('answer', 'approval_decided', 'ie-one@pulsebay.in', _ie_k('decided')), _ie_mail('land', 'approval_decided', 'ie-landlord@pulsebay.in', _ie_k('decided'), 'landlord'),
       _ie_mail('late', 'approval_decided', 'ie-two@pulsebay.in', _ie_k('decided'), 'two', '3 hours 1 minute'),
       _ie_mail('yesterday', 'approval_decided', 'ie-super@pulsebay.in', _ie_k('decided'), 'super', '2 hours');
select _ie_mail('p_' || n, 'proposal', case n when 'team' then 'client-team@pulsebay.in' else 'client-' || n || '@ie-client.in' end, _ie_k(n)) from unnest(array['ok', 'closed', 'declined', 'newer', 'expired', 'team']) n;
alter table public.email_outbox disable trigger email_outbox_guard;
update public.email_outbox set for_day = public.today_ist() - 1 where id = _ie_k('m_yesterday');
alter table public.email_outbox enable trigger email_outbox_guard;
savepoint claims;
select _ie_is(_ie_claim(), 'nothing', 'AC-1, AC-10: with every switch off, nothing is claimed');
select _ie_set('approval_emails_on', 'true');
select _ie_is(_ie_claim(), 'approval_decided ie-one@pulsebay.in, approval_decided ie-super@pulsebay.in, approval_requested ie-boss@pulsebay.in',
              'AC-18: approval emails go out alone, also one recorded before midnight; the digest and the proposals wait for their own switches');
select _ie_is(_ie_states(array['digest', 'asked', 'answered', 'pulled', 'gone', 'demoted', 'off_list', 'answer', 'land', 'late', 'p_ok']),
              'digest queued, asked sending, answered skipped no_longer_waiting, pulled skipped no_longer_waiting, gone skipped inactive, demoted skipped inactive, off_list skipped not_allowed, answer sending, land skipped inactive, late failed too_late, p_ok queued',
              'AC-3, AC-18, AC-20: overtaken, for someone who can''t decide, off the list or too late: closed, each with its reason');
rollback to claims;
select _ie_set('proposal_emails', '"team"');
select _ie_is(_ie_claim(), 'proposal client-team@pulsebay.in', 'AC-20: at "Pulsebay addresses only", only those go');
select _ie_is(_ie_states(array['p_ok', 'p_team', 'asked']), 'p_ok skipped not_allowed, p_team sending, asked queued',
              'AC-20: at "Pulsebay addresses only", a client''s address is refused just before sending too');
rollback to claims;
select _ie_set('proposal_emails', '"clients"');
select _ie_is(_ie_claim(), 'proposal client-ok@ie-client.in, proposal client-team@pulsebay.in', 'AC-20: at "Clients", both go');
select _ie_is(_ie_states(array['p_closed', 'p_declined', 'p_newer', 'p_expired']), 'p_closed skipped overtaken, p_declined skipped overtaken, p_newer skipped overtaken, p_expired skipped overtaken',
              'AC-15: a closed lead, an outcome, a newer sent version or an expired one: overtaken');
rollback to claims;
select _ie_set('proposal_emails', '"everyone"');
select _ie_is(_ie_claim(), 'nothing', 'a switch position that isn''t known counts as off');
rollback to claims;

-- The warning looks at the scheduled emails, and at instant ones that ended that day (AC-21)
create function public._ie_warn(p_day date) returns text language sql as $$ select public.email_warning(public._ie_at(p_day, '10:00'))::text $$;
select _ie_set('emails_on', 'true');
alter table public.settings disable trigger user;
update public.settings set updated_at = '2027-03-01' where key = 'emails_on';
alter table public.settings enable trigger user;
alter table public.email_outbox disable trigger email_outbox_guard;
update public.email_outbox set for_day = '2027-03-16' where id in (_ie_k('m_asked'), _ie_k('m_p_ok'));
select _ie_is(_ie_warn('2027-03-16'), 'true', 'AC-21: an instant email that day doesn''t hide a missing digest');
update public.email_outbox set for_day = '2027-03-16' where id = _ie_k('m_digest');
select _ie_is(_ie_warn('2027-03-16'), 'false', 'AC-21: with a digest recorded there is no warning');
update public.email_outbox set status = 'failed', reason = 'x', payload = null, finished_at = _ie_at('2027-03-17', '02:00') where id = _ie_k('m_asked');
select _ie_is(_ie_warn('2027-03-16'), 'false', 'an instant email that failed after midnight is not that day''s warning');
select _ie_set('emails_on', 'false');
select _ie_is(_ie_warn('2027-03-17'), 'true', 'but the next day''s');
alter table public.email_outbox enable trigger email_outbox_guard;
rollback to claims;

-- ── 3. Approval emails (AC-1 to AC-6, AC-19, AC-22) ───────────────────────────────────
create function public._ie_switch(p text, p_what text, p_value text, p_level text default 'fresh', p_reason text default 'E2E switch', p_url text default 'https://abcdefghijklmnopqrst.supabase.co') returns text language sql as
  $$ select public._ie_as(p, format('select set_instant_emails(%L, %L, %L, %L)', p_what, p_value, p_url, p_reason), p_level) $$;
create function public._ie_about(p_id uuid) returns text language sql stable as
  $$ select coalesce(string_agg(concat_ws(' ', kind, split_part(to_email, '@', 1), status, reason), ', ' order by kind, to_email), 'none') from public.email_outbox where about_id = p_id $$;
select _ie_req('before', 'one');
select _ie_is(_ie_about(_ie_k('before')), 'none', 'AC-1: with the switch off, a request records nothing');
select _ie_is(concat_ws(', ', _ie_switch('one', 'approvals', 'on'), _ie_switch('super', 'approvals', 'on', 'aal2'), _ie_switch('super', 'approvals', 'on', 'fresh', ' '), _ie_switch('super', 'approvals', 'team'),
                        _ie_switch('super', 'proposals', 'on'), _ie_switch('super', 'other', 'on'), _ie_switch('super', 'approvals', null), _ie_switch('super', 'approvals', 'off'),
                        _ie_switch('super', 'approvals', 'on', 'fresh', 'E2E switch', 'https://evil.example')),
              '42501, 42501 code_not_fresh, 42501, 42501, 42501, 42501, 42501, 42501, 42501',
              'AC-22: super admins only, with a fresh code, a reason, a known switch and position, a real change and the project''s own address');
select _ie_set('mailer_url', 'null');
select _ie_is(_ie_switch('super', 'approvals', 'on'), 'not refused', 'AC-22: a super admin turns approval emails on');
select _ie_is((select string_agg(key || ' ' || (value #>> '{}'), ', ' order by key) from public.settings where key in ('approval_emails_on', 'proposal_emails', 'mailer_url', 'emails_on')),
              'approval_emails_on true, emails_on false, mailer_url https://abcdefghijklmnopqrst.supabase.co/functions/v1/mailer, proposal_emails off', 'AC-22: only that switch changes, and the mailer''s address is saved');
select _ie_is((select concat_ws(' ', before ->> 'value', after ->> 'value', reason, actor = _ie_u('super')) from public.audit_events where entity = 'settings' and entity_id = 'approval_emails_on' order by id desc limit 1),
              'false true E2E switch t', 'AC-22: the audit log has who, what and why');
select _ie_is(_ie_about(_ie_k('before')), 'none', 'AC-1: turning it on sends nothing for older requests');

-- Asked: a real request from the proposal page, below tariff
delete from net.http_request_queue;
select _ie_prop(n, 'client-' || n || '@ie-client.in', 350000) from unnest(array['price', 'tariff', 'no']) n;
select _ie_is(_ie_as('one', format('select request_proposal_approval(%L, ''12 seats for 11 months'')', _ie_k('price'))), 'not refused', 'a price exception is asked for');
create function public._ie_req_of(p text) returns uuid language sql stable as
  $$ select r.id from public.approval_requests r join public.proposal_versions v on v.proposal_id = r.target_id and v.version_no = r.target_version where v.id = public._ie_k(p) $$;
select _ie_is(_ie_about(_ie_req_of('price')) || '; ' || _ie_calls(), 'approval_requested ie-boss queued, approval_requested ie-super queued; 1', 'AC-1: each active super admin gets one email, and the mailer is called once');
select _ie_is((select string_agg((key = 'approval_requested:' || about_id || ':' || user_id)::text, ',') from public.email_outbox where about_id = _ie_req_of('price')), 'true,true', 'AC-19: one per request and person');
select _ie_is((select (o.payload - 'terms' = jsonb_build_object('kind', 'approval_requested', 'name', 'Ieboss', 'hour', extract(hour from now() at time zone 'Asia/Kolkata')::int, 'ref', r.ref, 'type', 'price_exception', 'person', 'Ieone Example',
                 'reason', '12 seats for 11 months', 'lead_id', l.id, 'lead_ref', l.ref, 'contact', 'E2E Instant price', 'company', 'E2E Instant Co', 'proposal_id', p.id, 'proposal_ref', p.ref, 'version_no', 1,
                 'extend_until', null))::text || ' ' || (o.payload -> 'terms' = r.terms) || ' ' || (o.counts = jsonb_build_object('ref', r.ref))
                 from public.email_outbox o join public.approval_requests r on r.id = o.about_id join public.leads l on l.id = r.lead_id join public.proposals p on p.id = r.target_id
                where o.about_id = _ie_req_of('price') and o.user_id = _ie_u('boss')), 'true true true', 'AC-2: who asked, what, for which lead and proposal, the effect and the reason; the reference is kept');
select _ie_req('boss_asks', 'boss'), _ie_req('extra', 'one');
select _ie_is(_ie_about(_ie_k('boss_asks')), 'approval_requested ie-super queued', 'AC-1: a super admin who asks gets none about their own request');
select _ie_is((select concat_ws(' ', payload ->> 'type', (payload ->> 'extend_until')::date - public.today_ist(), payload -> 'terms', payload -> 'proposal_id') from public.email_outbox where about_id = _ie_k('extra') and user_id = _ie_u('boss')),
              'lead_extension 9 {} null', 'AC-2: an extension says the date asked for, and has no proposal');
savepoint asked;
insert into auth.users (email) values ('ie-made-up@example.test'), ('ie-outside@gmail.com');
insert into public.staff_users (user_id, email, full_name, role) select id, email, 'E2E Instant Other', 'super_admin' from auth.users where email in ('ie-made-up@example.test', 'ie-outside@gmail.com');
select _ie_req('odd', 'one');
select _ie_is(_ie_about(_ie_k('odd')), 'approval_requested ie-boss queued, approval_requested ie-made-up skipped test_address, approval_requested ie-outside skipped not_allowed, approval_requested ie-super queued',
              'AC-20: a made-up address, or one off the list, is recorded as skipped');
rollback to asked;

-- Decided
select _ie_is(_ie_as('boss', format('select decide_approval(%L, ''approved'', ''Good term'')', _ie_req_of('price')), 'fresh'), 'not refused', 'it is approved');
select _ie_is(_ie_about(_ie_req_of('price')), 'approval_decided ie-one queued, approval_requested ie-boss queued, approval_requested ie-super queued', 'AC-4: the person who asked gets one email');
select _ie_is((select (o.payload = jsonb_build_object('kind', 'approval_decided', 'name', 'Ieone', 'hour', extract(hour from now() at time zone 'Asia/Kolkata')::int, 'ref', r.ref, 'type', 'price_exception', 'decision', 'approved', 'person', 'Ieboss Example',
                 'reason', 'Good term', 'lead_id', l.id, 'lead_ref', l.ref, 'contact', 'E2E Instant price', 'company', 'E2E Instant Co', 'proposal_id', p.id, 'proposal_ref', p.ref, 'version_no', 1,
                 'extend_until', null, 'ready', true))::text || ' ' || (o.key = 'approval_decided:' || r.id)
                 from public.email_outbox o join public.approval_requests r on r.id = o.about_id join public.leads l on l.id = r.lead_id join public.proposals p on p.id = r.target_id
                where o.about_id = _ie_req_of('price') and o.kind = 'approval_decided'), 'true true', 'AC-4: the answer, who, why, and that it is ready to send');
select _ie_claim();
select _ie_is((select string_agg(status || ' ' || reason, ', ') from public.email_outbox where about_id = _ie_req_of('price') and kind = 'approval_requested'), 'skipped no_longer_waiting, skipped no_longer_waiting', 'AC-3: decided before the first emails went: they are not sent');
select _ie_as('one', format('select request_proposal_approval(%L, ''E2E asked before a new price'')', _ie_k('tariff'))), _ie_as('one', format('select request_proposal_approval(%L, ''E2E too low'')', _ie_k('no')));
savepoint new_price;
insert into public.tariffs (service_code, location_id, unit, price_paise, deposit_kind, deposit_months, min_commitment_months, min_quantity, effective_from, reason)
select 'ie_seat', id, 'month', 390000, 'months', 1.0, 0, 1, public.today_ist(), 'E2E Instant new price' from public.locations where code = 'IEX1';
select _ie_as('boss', format('select decide_approval(%L, ''approved'', ''Good term'')', _ie_req_of('tariff')), 'fresh');
select _ie_is((select concat_ws(' ', payload ->> 'decision', payload ->> 'ready') from public.email_outbox where about_id = _ie_req_of('tariff') and kind = 'approval_decided'), 'approved false', 'AC-4: approved but stopped by a new tariff: it doesn''t say ready');
rollback to new_price;
select _ie_as('super', format('select decide_approval(%L, ''rejected'', ''Too low'')', _ie_req_of('no')), 'fresh');
select _ie_is((select concat_ws(' ', payload ->> 'decision', payload ->> 'person', payload ->> 'reason', payload ->> 'ready') from public.email_outbox where about_id = _ie_req_of('no') and kind = 'approval_decided'), 'rejected Iesuper Example Too low false', 'AC-4: a rejection too, with its reason');
select _ie_as('boss', format('select decide_approval(%L, ''approved'', ''More time'')', _ie_k('extra')), 'fresh');
select _ie_is((select concat_ws(' ', payload ->> 'type', payload ->> 'ready', payload -> 'proposal_id') from public.email_outbox where about_id = _ie_k('extra') and kind = 'approval_decided'), 'lead_extension false null', 'AC-4: an extension is never "ready to send"');
-- Decided by the super admin who asked (10 AC-2, AC-7)
select _ie_prop(n, 'client-' || n || '@ie-client.in', 350000) from unnest(array['own_price', 'own_no']) n;
select _ie_is((select string_agg(_ie_as('boss', format('select request_proposal_approval(%L, ''E2E my own price'')', _ie_k(n))), ', ') from unnest(array['own_price', 'own_no']) n), 'not refused, not refused', 'a super admin asks for two below-tariff prices');
select _ie_is(_ie_as('boss', format('select decide_approval(%L, ''approved'', ''My own call'')', _ie_req_of('own_price')), 'fresh'), 'not refused', '10 AC-2: and approves one');
select _ie_is(_ie_about(_ie_req_of('own_price')), 'approval_decided ie-super queued, approval_requested ie-super queued', '10 AC-7: the other super admin is told, and the one who asked and decided gets nothing');
select _ie_is((select (o.payload = jsonb_build_object('kind', 'approval_decided', 'own', true, 'name', 'Iesuper', 'hour', extract(hour from now() at time zone 'Asia/Kolkata')::int, 'ref', r.ref, 'type', 'price_exception', 'decision', 'approved', 'person', 'Ieboss Example',
                 'reason', 'My own call', 'lead_id', l.id, 'lead_ref', l.ref, 'contact', 'E2E Instant own_price', 'company', 'E2E Instant Co', 'proposal_id', p.id, 'proposal_ref', p.ref, 'version_no', 1,
                 'extend_until', null, 'ready', true))::text || ' ' || (o.key = 'approval_decided:' || r.id || ':' || _ie_u('super'))
                 from public.email_outbox o join public.approval_requests r on r.id = o.about_id join public.leads l on l.id = r.lead_id join public.proposals p on p.id = r.target_id
                where o.about_id = _ie_req_of('own_price') and o.kind = 'approval_decided'), 'true true', '10 AC-7: it says that they decided their own request; one per request and person');
select _ie_is(_ie_as('boss', format('select mark_proposal_sent(%L, null, null)', _ie_k('own_price'))), 'not refused', '10 AC-2: the version can then be marked sent');
savepoint own;
insert into auth.users (email) values ('ie-made-up@example.test'), ('ie-outside@gmail.com');
insert into public.staff_users (user_id, email, full_name, role) select id, email, 'E2E Instant Other', 'super_admin' from auth.users where email in ('ie-made-up@example.test', 'ie-outside@gmail.com');
select _ie_as('boss', format('select decide_approval(%L, ''rejected'', ''Not worth it'')', _ie_req_of('own_no')), 'fresh');
select _ie_is((select string_agg(concat_ws(' ', split_part(to_email, '@', 1), status, reason, payload ->> 'decision', payload ->> 'own', payload ->> 'ready'), ', ' order by to_email) from public.email_outbox where about_id = _ie_req_of('own_no') and kind = 'approval_decided'),
              'ie-made-up skipped test_address, ie-outside skipped not_allowed, ie-super queued rejected true false', '10 AC-7: a rejection too; one record each, a made-up or outside address skipped, nobody whose access is off');
rollback to own;
create or replace function public.email_approval_payload(p_kind text, p_request uuid, p_user uuid) returns jsonb language plpgsql as $$ begin raise exception 'E2E broken content'; end $$;
select _ie_is(_ie_as('boss', format('select decide_approval(%L, ''rejected'', ''Not worth it'')', _ie_req_of('own_no')), 'fresh'), 'not refused', '10 AC-7: their decision goes through even when the content can''t be made');
select _ie_is((select decision from public.approval_requests where id = _ie_req_of('own_no')) || '; ' || (select status || ' ' || reason from public.email_outbox where about_id = _ie_req_of('own_no') and kind = 'approval_decided'),
              'rejected; failed content_error', '10 AC-7: the decision is saved, and the record says what failed');
rollback to own;

select _ie_req('leaver', 'two'), _ie_req('pulled_back', 'one'), _ie_req('won', 'one');
update public.staff_users set status = 'disabled' where email = 'ie-two@pulsebay.in';
select _ie_as('boss', format('select decide_approval(%L, ''approved'', ''More time'')', _ie_k('leaver')), 'fresh'), _ie_as('one', format('select withdraw_approval(%L, ''E2E not needed'')', _ie_k('pulled_back')));
update public.leads set stage = 'won' where id = (select lead_id from public.approval_requests where id = _ie_k('won'));
update public.staff_users set status = 'active' where email = 'ie-two@pulsebay.in';
select _ie_is((select string_agg(n || ' ' || (select decision from public.approval_requests where id = _ie_k(n)) || ' ' || (select count(*) from public.email_outbox where about_id = _ie_k(n) and kind = 'approval_decided'), ', ')
                 from unnest(array['leaver', 'pulled_back', 'won']) n), 'leaver approved 0, pulled_back withdrawn 0, won no_longer_needed 0', 'AC-4, AC-5: nothing for someone who left, a withdrawn request or a closed one');
update public.approval_requests set voided_at = now(), void_reason = 'E2E cancelled' where id = _ie_req_of('price');
select _ie_is((select count(*)::text from public.email_outbox where about_id = _ie_req_of('price')), '3', 'AC-5: nothing when an approval is cancelled');
select _ie_is((select string_agg(x, ',') from unnest(array['98765', 'ie-client', 'example.test']) x where exists (select 1 from public.email_outbox where kind like 'approval%' and payload::text like '%' || x || '%')), null,
              'an approval email holds no phone number and no email address');

-- Never in the way (AC-6)
savepoint broken;
alter function net.http_post(text, jsonb, jsonb, jsonb, integer) rename to http_post_away;
select _ie_req('no_call', 'one');
select _ie_is(_ie_as('boss', format('select decide_approval(%L, ''approved'', ''More time'')', _ie_k('no_call')), 'fresh'), 'not refused',
              'AC-6: when the mailer can''t be called, the request and the decision still succeed');
select _ie_is(_ie_about(_ie_k('no_call')), 'approval_decided ie-one queued, approval_requested ie-boss queued, approval_requested ie-super queued', 'AC-6: and the emails wait for the job');
rollback to broken;
create or replace function public.email_approval_payload(p_kind text, p_request uuid, p_user uuid) returns jsonb language plpgsql as $$ begin raise exception 'E2E broken content'; end $$;
select _ie_req('no_content', 'one');
select _ie_is(_ie_about(_ie_k('no_content')) || ' ' || (select bool_and(counts ->> 'ref' like 'AP-%') from public.email_outbox where about_id = _ie_k('no_content')),
              'approval_requested ie-boss failed content_error, approval_requested ie-super failed content_error true', 'AC-6: when the content can''t be made, the request is saved, and the record says what failed');
rollback to broken;
create or replace function public.address_allowed(p_email text) returns boolean language plpgsql as $$ begin raise exception 'E2E broken queue'; end $$;
select _ie_req('no_queue', 'one');
select _ie_is((select count(*)::text from public.approval_requests where id = _ie_k('no_queue')) || ' ' || _ie_about(_ie_k('no_queue')), '1 none', 'AC-6: even when nothing can be recorded, the request is saved');
rollback to broken;
select _ie_is(_ie_switch('super', 'approvals', 'off'), 'not refused', 'AC-22: and off again');
select _ie_req('after', 'one');
select _ie_is(_ie_about(_ie_k('after')), 'none', 'AC-1: switched off, nothing is recorded again');

-- ── 4. How a proposal was sent (AC-17) ────────────────────────────────────────────────
update public.staff_users set status = 'active' where email = 'ie-two@pulsebay.in';
create function public._ie_v(p text) returns public.proposal_versions language sql stable as $$ select * from public.proposal_versions where id = public._ie_k(p) $$;
-- Everything that sending changes, so that a refusal can be shown to change nothing
create function public._ie_print(p text) returns text language sql stable as $$
  select md5(concat_ws('|', v::text, l::text, (select count(*) from public.email_outbox), (select count(*) from public.lead_activities), (select count(*) from net.http_request_queue),
                       (select string_agg(a::text, ',' order by a.id) from public.approval_requests a where a.target_id = v.proposal_id)))
    from public.proposal_versions v join public.proposals pr on pr.id = v.proposal_id join public.leads l on l.id = pr.lead_id where v.id = public._ie_k(p) $$;
-- A statement about a version, as someone: the refusal, and whether anything changed. %L is the version
create function public._ie_try(p_who text, p text, p_sql text, p_level text default 'aal2') returns text language plpgsql as $$
declare a text := _ie_print(p); r text;
begin
  r := _ie_as(p_who, format(p_sql, _ie_k(p)), p_level);
  return r || case when _ie_print(p) = a then ', unchanged' else ', changed' end;
end $$;
select _ie_prop('how_' || n, 'client-how-' || n || '@ie-client.in') from unnest(array['email', 'whatsapp', 'paper', 'other', 'old']) n;
select _ie_is(concat_ws('; ', _ie_try('one', 'how_email', 'select record_proposal_sent(%L, null, null, null)'), _ie_try('one', 'how_email', 'select record_proposal_sent(%L, null, ''app'', null)'),
                        _ie_try('one', 'how_email', 'select record_proposal_sent(%L, null, ''fax'', null)'), _ie_try('landlord', 'how_email', 'select record_proposal_sent(%L, null, ''email'', null)'),
                        _ie_try('one', 'how_email', 'select record_proposal_sent(%L, null, ''email'', null)', 'aal1'), _ie_try('one', 'how_email', 'select record_proposal_sent(%L, public.today_ist(), ''email'', null)')),
              '42501, unchanged; 42501, unchanged; 42501, unchanged; 42501, unchanged; 42501, unchanged; 42501 date_out_of_range, unchanged',
              'AC-17: one of the four ways has to be chosen, "app" isn''t one of them, and every rule of marking it sent still holds');
select _ie_is((select string_agg(_ie_try('one', 'how_' || n, 'select record_proposal_sent(%L, null, ' || quote_literal(n) || ', ''E2E note'')'), ', ') from unnest(array['email', 'whatsapp', 'paper', 'other']) n),
              'not refused, changed, not refused, changed, not refused, changed, not refused, changed', 'AC-17: marked as sent by email, WhatsApp, on paper or another way');
select _ie_is((select string_agg((_ie_v('how_' || n)).sent_how || ' ' || ((_ie_v('how_' || n)).sent_at is not null), ', ') from unnest(array['email', 'whatsapp', 'paper', 'other']) n),
              'email true, whatsapp true, paper true, other true', 'AC-17: and each version says so');
select _ie_is(_ie_err(format('update public.proposal_versions set sent_how = ''paper'' where id = %L', _ie_k('how_email'))) || ', ' || _ie_err(format('update public.proposal_versions set sent_how = null where id = %L', _ie_k('how_email')))
              || ', ' || _ie_err(format('update public.proposal_versions set sent_how = ''paper'' where id = %L', _ie_k('how_old'))), '42501, 42501, 23514', 'AC-17: it is written once, and only on a sent version');
select _ie_is(_ie_as('one', format('select mark_proposal_sent(%L, null, null)', _ie_k('how_old'))) || ' ' || coalesce((_ie_v('how_old')).sent_how, 'nothing'), 'not refused nothing',
              'a browser tab from before the release can still mark a version sent; it says nothing about how');

-- ── 5. Send by email (AC-9 to AC-11, AC-19, AC-20, AC-25) ─────────────────────────────
select _ie_prop('send', 'client-send@ie-client.in'), _ie_prop('twin', 'client-twin@ie-client.in'), _ie_prop('low', 'client-low@ie-client.in', 350000), _ie_prop('no_mail', ''),
       _ie_prop('two_mails', 'a@ie-client.in,b@ie-client.in'), _ie_prop('made_up', 'client@example.test'), _ie_prop('shut', 'client-shut@ie-client.in'), _ie_prop('mine', 'client-mine@pulsebay.in');
update public.leads set stage = 'won' where id = (select lead_id from public.proposals where id = (_ie_v('shut')).proposal_id);
create function public._ie_send(p_who text, p text, p_seen text, p_note text default 'null', p_until text default 'null', p_level text default 'aal2') returns text language sql as
  $$ select public._ie_try(p_who, p, format('select email_proposal(%%L, %s, %L, %s)', p_until, p_seen, p_note), p_level) $$;
select _ie_is(_ie_send('one', 'send', 'client-send@ie-client.in'), '42501 emails_off, unchanged', 'AC-10: switched off, nothing can be sent');
select _ie_is(_ie_switch('super', 'proposals', 'team') || ', ' || _ie_send('one', 'send', 'client-send@ie-client.in') || ', ' || _ie_send('one', 'mine', 'client-mine@pulsebay.in'),
              'not refused, 42501 not_allowed, unchanged, not refused, changed', 'AC-10, AC-20: at "Pulsebay addresses only", a client is refused and a Pulsebay address is not');
select _ie_is(_ie_switch('super', 'proposals', 'clients'), 'not refused', 'AC-22: a super admin opens it to clients');
select _ie_is(concat_ws('; ', _ie_send('landlord', 'send', 'client-send@ie-client.in'), _ie_send('one', 'send', 'client-send@ie-client.in', 'null', 'null', 'aal1'), _ie_send('gone', 'send', 'client-send@ie-client.in')),
              '42501, unchanged; 42501, unchanged; 42501, unchanged', 'AC-25: not a landlord, half signed-in or disabled person');
select _ie_is(concat_ws('; ', _ie_send('one', 'send', 'other@ie-client.in'), _ie_send('one', 'send', null), _ie_send('one', 'no_mail', ''), _ie_send('one', 'no_mail', 'other@ie-client.in'), _ie_send('one', 'two_mails', 'a@ie-client.in,b@ie-client.in'),
                        _ie_send('one', 'made_up', 'client@example.test')),
              '42501 client_email_changed, unchanged; 42501 client_email_changed, unchanged; 42501 no_client_email, unchanged; 42501 no_client_email, unchanged; 42501 no_client_email, unchanged; 42501 test_address, unchanged',
              'AC-10, AC-11: only the lead''s own saved address, and only if it is one real address the person has seen');
select _ie_is(concat_ws('; ', _ie_send('one', 'low', 'client-low@ie-client.in'), _ie_send('one', 'shut', 'client-shut@ie-client.in'), _ie_send('one', 'how_email', 'client-how-email@ie-client.in'),
                        _ie_send('one', 'send', 'client-send@ie-client.in', 'null', 'public.today_ist()'), _ie_send('one', 'send', 'client-send@ie-client.in', 'repeat(''x'', 501)')),
              '42501 approval_needed, unchanged; 42501 lead_closed, unchanged; 42501 already_sent, unchanged; 42501 date_out_of_range, unchanged; 42501, unchanged',
              'AC-10: marking as sent''s refusals hold: below tariff without an approval, a closed lead, already sent, a wrong date; and the note is at most 500 characters');
savepoint unsent;
create or replace function public.email_client_payload(p_version uuid, p_sender uuid, p_note text) returns jsonb language plpgsql as $$ begin raise exception 'E2E broken content'; end $$;
select _ie_is(_ie_send('one', 'send', 'client-send@ie-client.in'), 'P0001, unchanged', 'AC-9: if the email can''t be made, nothing is marked sent');
rollback to unsent;
alter function net.http_post(text, jsonb, jsonb, jsonb, integer) rename to http_post_away;
select _ie_is(_ie_send('one', 'send', 'client-send@ie-client.in'), 'not refused, changed', 'if the mailer can''t be called, it is still sent');
select _ie_is(_ie_about(_ie_k('send')), 'proposal client-send queued', 'and the email waits for the job');
rollback to unsent;
delete from net.http_request_queue;
select _ie_is(_ie_send('two', 'send', ' Client-Send@ie-client.in ', '''E2E hello from us'''), 'not refused, changed', 'AC-9: any staff member sends a ready version');
select _ie_is(_ie_as('two', format('select mark_proposal_sent(%L, null, ''E2E twin'')', _ie_k('twin'))), 'not refused', 'and a twin is marked sent by hand');
create function public._ie_facts(p text) returns text language sql stable as $$
  select concat_ws(' ', v.sent_by = public._ie_u('two'), v.sent_on - public.today_ist(), v.valid_until - v.sent_on, v.followup_days, v.frozen_at is not null, l.stage, l.next_followup - v.sent_on)
    from public.proposal_versions v join public.proposals pr on pr.id = v.proposal_id join public.leads l on l.id = pr.lead_id where v.id = public._ie_k(p) $$;
select _ie_is(_ie_facts('send'), _ie_facts('twin'), 'AC-9, M3: sent, valid until, the follow-up plan, the stage and the next follow-up are exactly as when marked by hand');
select _ie_is((_ie_v('send')).sent_how, 'app', 'AC-9: and it says it went from the app');
select _ie_is((select concat_ws(' ', status, to_email, user_id = _ie_u('two'), key = 'proposal:' || about_id || ':1', counts ->> 'ref' like 'PR-%') from public.email_outbox where about_id = _ie_k('send')),
              'queued client-send@ie-client.in t t t', 'AC-9: one record, to the lead''s address, from the sender');
select _ie_is(_ie_calls(), '1', 'AC-9: and the mailer is called at once');
select _ie_is((select a.note like '%marked sent%Emailed to client-send@ie-client.in. Note to the client: E2E hello from us' from public.lead_activities a join public.proposals p on p.lead_id = a.lead_id
                where p.id = (_ie_v('send')).proposal_id order by a.at desc, a.id desc limit 1)::text, 'true', 'AC-9: the lead''s history has the address and the note');
select _ie_is((select (o.payload - array['lines', 'locations'] = jsonb_build_object('kind', 'proposal', 'note', 'E2E hello from us', 'ref', p.ref, 'version_no', 1, 'sent_on', public.today_ist(), 'valid_until', v.valid_until, 'contact', 'E2E Instant send',
                 'company', 'E2E Instant Co', 'person', 'Ieone Example', 'deposit_paise', 4800000, 'notice_months', v.notice_months, 'term_months', null, 'availability_note', '', 'terms_text', v.terms_text,
                 'monthly_paise', 4800000, 'gst_paise', o2.gst_paise, 'total_paise', o2.total_paise, 'reply_to', jsonb_build_array('ie-two@pulsebay.in', 'hello@pulsebay.in'), 'bounce_to', :'bounce_box'))::text
                 from public.email_outbox o join public.proposal_versions v on v.id = o.about_id join public.proposals p on p.id = v.proposal_id join public.proposal_version_overview o2 on o2.id = v.id where o.about_id = _ie_k('send')),
              'true', 'AC-12: the email holds the saved version''s facts, the note, and where replies and bounces go');
select _ie_is((select string_agg(k, ',' order by k) from public.email_outbox o, jsonb_object_keys(o.payload #> '{lines,0}') k where o.about_id = _ie_k('send')) || '; ' ||
              (select string_agg(k, ',' order by k) from public.email_outbox o, jsonb_object_keys(o.payload #> '{locations,0}') k where o.about_id = _ie_k('send')),
              'gst_percent,location_id,location_name,monthly_paise,per,price_paise,quantity,service_name; address,amenities,billed_by,id,maps_url,name,photos_url', 'AC-12: a line and a location hold these fields and no tariff, manager or phone');
select _ie_is(_ie_send('one', 'send', 'client-send@ie-client.in'), '42501 already_sent, unchanged', 'AC-19: a second press gets already_sent');
select _ie_as('one', format('select request_proposal_approval(%L, ''E2E low price'')', _ie_k('low')));
select _ie_is(_ie_send('one', 'low', 'client-low@ie-client.in'), '42501 approval_waiting_exists, unchanged', 'AC-10: nor while the approval waits');
select _ie_as('boss', format('select decide_approval(%L, ''approved'', ''Good term'')', _ie_req_of('low')), 'fresh');
savepoint approved;
update public.approval_requests set voided_at = now(), void_reason = 'E2E cancelled' where id = _ie_req_of('low');
select _ie_is(_ie_send('one', 'low', 'client-low@ie-client.in'), '42501 approval_needed, unchanged', 'AC-10: nor when the approval was cancelled');
rollback to approved;
select _ie_is(_ie_send('one', 'low', 'client-low@ie-client.in'), 'not refused, changed', 'AC-9: an approved price goes');
select _ie_is(((_ie_v('low')).approval_id = _ie_req_of('low'))::text, 'true', 'AC-9: under its approval');

-- ── 6. Email it again, and what the page shows (AC-13 to AC-16, AC-25) ────────────────
create function public._ie_again(p_who text, p text, p_seen text, p_note text default 'null', p_level text default 'aal2') returns text language sql as
  $$ select public._ie_try(p_who, p, format('select email_proposal_again(%%L, %L, %s)', p_seen, p_note), p_level) $$;
create function public._ie_shows(p text, p_who text default 'one') returns text language sql as
  $$ select public._ie_get(p_who, format('select concat_ws('' '', sent_how, emails, split_part(to_email, ''@'', 1), sender_name, status, reason, can_email_again, problem) from public.proposal_email_state where id = %L', public._ie_k(p))) $$;
create function public._ie_end(p text, p_status text, p_reason text) returns void language sql as
  $$ update public.email_outbox set status = p_status, reason = p_reason, payload = null, finished_at = now() where about_id = public._ie_k(p) and status in ('queued', 'sending') $$;
select _ie_is(_ie_shows('send'), 'app 1 client-send Ietwo Example queued f f', 'AC-13: the page can say to whom, from whom and that it is waiting');
select _ie_is(coalesce(_ie_shows('send', 'landlord'), 'nothing') || ', ' || coalesce(_ie_shows('twin'), 'nothing') || ', ' || coalesce(_ie_shows('tariff'), 'nothing'), 'nothing, 0 t f, nothing',
              'AC-25: a landlord sees none; a version marked by hand has no email; an unsent one isn''t listed');
select _ie_is(_ie_again('one', 'send', 'client-send@ie-client.in'), '42501 email_on_its_way, unchanged', 'AC-14: not while one is on its way');
select _ie_end('send', 'sent', null);
select _ie_is(_ie_shows('send'), 'app 1 client-send Ietwo Example sent t f', 'AC-14: once accepted it can be emailed again, and there is no problem');
select _ie_is(concat_ws('; ', _ie_again('landlord', 'send', 'client-send@ie-client.in'), _ie_again('one', 'send', 'client-send@ie-client.in', 'null', 'aal1'), _ie_again('one', 'send', 'other@ie-client.in'), _ie_again('one', 'tariff', 'client-tariff@ie-client.in'),
                        _ie_again('one', 'closed', 'client-closed@ie-client.in'), _ie_again('one', 'declined', 'client-declined@ie-client.in'), _ie_again('one', 'newer', 'client-newer@ie-client.in'),
                        _ie_again('one', 'expired', 'client-expired@ie-client.in'), _ie_again('one', 'send', 'client-send@ie-client.in', 'repeat(''x'', 501)')),
              '42501, unchanged; 42501, unchanged; 42501 client_email_changed, unchanged; 42501 overtaken, unchanged; 42501 lead_closed, unchanged; 42501 overtaken, unchanged; 42501 overtaken, unchanged; 42501 overtaken, unchanged; 42501, unchanged',
              'AC-14: not by a landlord or half signed-in, to another address, or for a version that is unsent, on a closed lead, answered, replaced or expired');
savepoint again;
select _ie_set('proposal_emails', '"off"');
select _ie_is(_ie_again('one', 'send', 'client-send@ie-client.in'), '42501 emails_off, unchanged', 'AC-14: nor when switched off');
rollback to again;
create temp table ie_before on commit drop as select v::text v, l::text l from public.proposal_versions v join public.proposals p on p.id = v.proposal_id join public.leads l on l.id = p.lead_id where v.id = _ie_k('send');
select _ie_is(_ie_again('one', 'send', 'client-send@ie-client.in', '''E2E once more'''), 'not refused, changed', 'AC-14: emailed again, by anyone on the team');
select _ie_is((select ((select v::text from public.proposal_versions v where v.id = _ie_k('send')) = b.v and (select l::text from public.leads l join public.proposals p on p.lead_id = l.id where p.id = (_ie_v('send')).proposal_id) = b.l)::text from ie_before b),
              'true', 'AC-14: the sent date, the version and the lead''s follow-up don''t change');
select _ie_is((select string_agg(split_part(key, ':', 3) || ' ' || status || ' ' || (user_id = _ie_u('one')), ', ' order by key) from public.email_outbox where about_id = _ie_k('send')) || '; ' || _ie_shows('send'), '1 sent false, 2 queued true; app 2 client-send Ieone Example queued f f',
              'AC-14: a second record; the page shows the last');
select _ie_is((select a.note like '%emailed again to client-send@ie-client.in. Note to the client: E2E once more' from public.lead_activities a join public.proposals p on p.lead_id = a.lead_id where p.id = (_ie_v('send')).proposal_id
                and a.note like '%once more%')::text, 'true', 'AC-14: and the lead''s history says so');
select _ie_end('send', 'failed', 'MessageRejected');
select _ie_is(_ie_shows('send'), 'app 2 client-send Ieone Example failed MessageRejected t t', 'AC-16: the last one failed: a problem');
savepoint problem;
update public.leads set stage = 'won' where id = (select lead_id from public.proposals where id = (_ie_v('send')).proposal_id);
select _ie_is(_ie_shows('send'), 'app 2 client-send Ieone Example failed MessageRejected f f', 'AC-16: not once the lead is closed');
rollback to problem;
select _ie_as('one', format('select record_proposal_outcome(%L, ''accepted'', null, null, ''E2E said yes'')', _ie_k('send')));
select _ie_is(_ie_shows('send'), 'app 2 client-send Ieone Example failed MessageRejected f f', 'AC-16: nor once an outcome is recorded');
rollback to problem;
alter table public.proposal_versions disable trigger user;
update public.proposal_versions set sent_on = public.today_ist() - 5, valid_until = public.today_ist() - 1 where id = _ie_k('send');
select _ie_is(_ie_shows('send'), 'app 2 client-send Ieone Example failed MessageRejected f f', 'AC-16: nor once it has expired');
rollback to problem;
select _ie_as('one', format('select start_proposal_version(%L)', (_ie_v('send')).proposal_id));
select _ie_is(_ie_shows('send'), 'app 2 client-send Ieone Example failed MessageRejected t t', 'AC-16: a newer draft doesn''t clear it');
select _ie_as('one', format('select record_proposal_sent(id, null, ''paper'', null) from public.proposal_versions where version_no = 2 and proposal_id = %L', (_ie_v('send')).proposal_id));
select _ie_is(_ie_shows('send'), 'app 2 client-send Ieone Example failed MessageRejected f f', 'AC-16: a newer sent version does');
rollback to problem;
select _ie_is(_ie_again('one', 'send', 'client-send@ie-client.in'), 'not refused, changed', 'a third'), _ie_end('send', 'unsure', 'no_answer');
select _ie_is(_ie_shows('send'), 'app 3 client-send Ieone Example unsure no_answer t t', 'AC-16: not confirmed is a problem too');
select _ie_is(_ie_again('one', 'send', 'client-send@ie-client.in'), 'not refused, changed', 'a fourth'), _ie_end('send', 'skipped', 'not_allowed');
select _ie_is(_ie_shows('send'), 'app 4 client-send Ieone Example skipped not_allowed t t', 'AC-16: and so is one that was held back');
select _ie_is(_ie_again('one', 'send', 'client-send@ie-client.in'), 'not refused, changed', 'a fifth'), _ie_end('send', 'failed', 'x');
select _ie_is(_ie_again('one', 'send', 'client-send@ie-client.in') || '; ' || _ie_shows('send'), '42501 too_many_emails, unchanged; app 5 client-send Ieone Example failed x f f', 'AC-14: at most 5 emails per version');
select _ie_is(_ie_again('one', 'twin', 'client-twin@ie-client.in'), 'not refused, changed', 'AC-14: a version marked sent by hand can be emailed too');
select _ie_is(_ie_shows('twin'), '1 client-twin Ieone Example queued f f', 'AC-14: its way of sending stays as it was');

-- ── 7. Test emails (AC-23) and who can call what (AC-25) ──────────────────────────────
create function public._ie_test(p text, p_kind text, p_sim text default 'false') returns text language sql as
  $$ select public._ie_as(p, format('select send_test_email(%L, ''https://abcdefghijklmnopqrst.supabase.co'', %s)', p_kind, p_sim)) $$;
select _ie_set('approval_emails_on', 'false'), _ie_set('proposal_emails', '"off"');
select _ie_is(_ie_test('one', 'proposal') || ', ' || _ie_test('super', 'other'), '42501, 42501', 'AC-23: super admins only, and only the known kinds');
select _ie_is(concat_ws(', ', _ie_test('super', 'approval_requested'), _ie_test('super', 'approval_decided'), _ie_test('super', 'proposal'), _ie_test('super', 'daily_digest')), 'not refused, not refused, not refused, not refused', 'AC-23: a test of each new kind, with the switches off');
select _ie_is((select string_agg(concat_ws(' ', payload ->> 'kind', payload ->> 'test', to_email, status, counts ->> 'ref'), ', ' order by payload ->> 'kind') from public.email_outbox where kind = 'test' and status = 'queued' and payload ->> 'kind' <> 'daily_digest'),
              'approval_decided true ie-super@pulsebay.in queued AP-00000, approval_requested true ie-super@pulsebay.in queued AP-00000, proposal true ie-super@pulsebay.in queued PR-00000', 'AC-23: made-up content, to the caller only');
select _ie_is((select (array(select k from jsonb_object_keys(t.payload - 'test') k order by 1) = array(select k from jsonb_object_keys(email_client_payload(_ie_k('twin'), _ie_u('one'), 'x')) k order by 1))::text
                 from public.email_outbox t where t.kind = 'test' and t.status = 'queued' and t.payload ->> 'kind' = 'proposal'), 'true', 'AC-23: the sample proposal has exactly a real one''s fields');
select _ie_is((select string_agg((array(select k from jsonb_object_keys(t.payload - 'test') k order by 1) = array(select k from jsonb_object_keys(email_approval_payload(t.payload ->> 'kind', _ie_req_of('low'), _ie_u('one'))) k order by 1))::text, ',')
                 from public.email_outbox t where t.kind = 'test' and t.status = 'queued' and t.payload ->> 'kind' like 'approval%'), 'true,true', 'AC-23: and so do the sample approval emails');
select _ie_is(_ie_test('super', 'proposal', 'true'), 'not refused', 'AC-26: the hosted check sends the sample proposal to Amazon''s test mailbox');
select _ie_is((select concat_ws(' ', to_email, payload ->> 'probe', payload #>> '{reply_to,0}', payload ->> 'bounce_to') from public.email_outbox where kind = 'test' and to_email like 'success@%'), 'success@simulator.amazonses.com true hello@pulsebay.in ' || :'bounce_box',
              'AC-26: with the reply and bounce addresses');
select _ie_is((select string_agg(f, ', ') from unnest(array['select email_approval_payload(''approval_requested'', gen_random_uuid(), gen_random_uuid())', 'select email_client_payload(gen_random_uuid(), gen_random_uuid(), ''x'')', 'select call_mailer()',
                 'select queue_proposal_email(gen_random_uuid(), ''a@b.in'', ''a@b.in'', ''x'')', 'select email_kind_on(''test'')', 'select client_address_allowed(''a@b.in'')', 'select version_still_offered(gen_random_uuid())', 'select email_sample(''proposal'')',
                 'update public.proposal_versions set sent_how = ''paper''', 'insert into public.email_outbox (kind) values (''proposal'')']) f where _ie_as('super', f, 'fresh') not like '42501%'), null,
              'AC-25: a browser can''t run the inner functions, build an email or write a record');

rollback;
