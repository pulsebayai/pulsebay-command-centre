-- 06c (AC-1 to AC-6, AC-9 to AC-11, AC-14, AC-15, AC-18 to AC-25): the instant emails in the database.
-- Runs after emails.sql. Run: ./tests/run.sh. Nothing is sent: the shim's net.http_post only writes down the call.
-- Everything here is made up and rolled back at the end. The @pulsebay.in addresses are "ie-..." names that nobody has.
-- `ok` lines are fixed strings; only a failure prints the values. ON_ERROR_STOP is not set here: run.sh passes it.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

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
              'approval_emails_on false, proposal_bounce_to "hello@pulsebay.in", proposal_emails "off"', 'AC-22: both switches start off');
select _ie_is((select string_agg(_ie_as('super', format('select set_setting(%L, %L, ''E2E reason'')', k, v), 'fresh'), ', ') from (values ('approval_emails_on', 'true'), ('proposal_emails', '"clients"'), ('proposal_bounce_to', '"x@x.in"')) x(k, v)),
              '42501, 42501, 42501', 'the general settings function refuses these settings');

delete from net.http_request_queue;

-- ── 2. The job at any hour, claiming, and the warning (AC-3, AC-15, AC-18, AC-20, AC-21) ─
insert into public.locations (code, name) values ('IEX1', 'E2E Instant Centre');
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
select _ie_is(_ie_about(_ie_k('boss_asks')), 'approval_requested ie-super queued', 'AC-1: a super admin who asks gets none, because they can''t decide it');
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

rollback;
