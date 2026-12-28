-- 06b (AC-1 to AC-10's figures, AC-12 to AC-17, AC-19 to AC-21): the scheduled emails in the database.
-- Runs after action-list.sql. Run: ./tests/run.sh. Nothing is sent: the shim's net.http_post only writes down the call.
-- Everything here is made up and rolled back at the end. The @pulsebay.in addresses are "em-..." names that nobody has.
-- As in action-list.sql, today_ist() is a stopped clock, so nothing depends on the day or hour the suite runs; the job
-- and the warning take the time as an argument. March 2027: Mondays are the 1st, 8th, 15th and 22nd.
-- `ok` lines are fixed strings; only a failure prints the values. ON_ERROR_STOP is not set here: run.sh passes it.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

begin;

-- ── 0. People, leads and helpers ──────────────────────────────────────────────────────
create function public._em_is(p_got text, p_want text, p_label text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL: % (got: %; want: %)', p_label, coalesce(p_got, 'null'), coalesce(p_want, 'null');
  end if;
  raise notice 'ok  %', p_label;
end $$;
-- What a statement is refused with: the SQLSTATE, and the hint when there is one
create function public._em_err(p_sql text) returns text language plpgsql as $$
declare h text;
begin
  execute p_sql; return 'not refused';
exception when others then get stacked diagnostics h = pg_exception_hint; return sqlstate || coalesce(nullif(' ' || h, ' '), '');
end $$;
grant execute on function public._em_err(text), public._em_is(text, text, text) to authenticated, service_role;

select _em_is((select string_agg(t, ', ') from unnest(array['email_outbox']) t where to_regclass('public.' || t) is null), null,
              'the send record exists (relation "email_outbox")');

update public.staff_users set status = 'disabled';   -- only this file's people are active here
insert into auth.users (email) values ('em-super@pulsebay.in'), ('em-boss@pulsebay.in'), ('em-one@pulsebay.in'), ('em-two@pulsebay.in'),
  ('em-week@pulsebay.in'), ('em-off@pulsebay.in'), ('em-landlord@pulsebay.in'), ('em-made-up@example.test'), ('em-outside@gmail.com');
insert into public.staff_users (user_id, email, full_name, role, status)
select u.id, u.email, v.n, v.r::public.staff_role, v.s::public.user_status
  from auth.users u join (values
    ('em-super@pulsebay.in', 'Emsuper Example', 'super_admin', 'active'), ('em-boss@pulsebay.in', 'Emboss Example', 'super_admin', 'active'),
    ('em-one@pulsebay.in', 'Emone Example', 'staff', 'active'), ('em-two@pulsebay.in', '', 'staff', 'active'),
    ('em-week@pulsebay.in', 'Emweek Example', 'staff', 'active'), ('em-off@pulsebay.in', 'Emoff Example', 'staff', 'disabled'),
    ('em-landlord@pulsebay.in', 'Emland Example', 'landlord', 'active'), ('em-made-up@example.test', 'Emmade Example', 'staff', 'active'),
    ('em-outside@gmail.com', 'Emout Example', 'staff', 'active')) v(e, n, r, s) on v.e = u.email;
insert into public.staff_invites (email, full_name, role, invited_by)
select 'em-invited@pulsebay.in', 'Eminvited Example', 'staff', user_id from public.staff_users where email = 'em-super@pulsebay.in';
create function public._em_u(p text) returns uuid language sql stable security definer set search_path = public as
  $$ select user_id from staff_users where email like 'em-' || p || '@%' $$;

create or replace function public.today_ist() returns date language sql stable security definer set search_path = public as
  $$ select coalesce(nullif(current_setting('em.today', true), '')::date, (now() at time zone 'Asia/Kolkata')::date) $$;
create function public._em_at(p_day date, p_time time) returns timestamptz language sql immutable as
  $$ select (p_day + p_time) at time zone 'Asia/Kolkata' $$;
delete from public.holidays;
insert into public.holidays (day, name) values ('2027-03-15', 'E2E Emails Monday Holiday'), ('2027-03-10', 'E2E Emails Wednesday Holiday');
update public.settings set value = '3' where key = 'escalation_working_days';
update public.settings set value = '1' where key = 'first_contact_working_days';

-- Follow-ups with one logged call long ago, so each lead makes exactly one "follow_up" row
create function public._em_lead(p text, p_owner text, p_next date) returns void language sql as $$
  with l as (insert into public.leads (contact_name, company, email, mobile, source, owner_id, next_followup, created_at)
             values ('E2E Email ' || p, 'E2E Emails Co', 'em-lead-' || p || '@example.test', '+919876500000', 'website', public._em_u(p_owner), p_next,
                     public._em_at('2027-03-01', '10:00')) returning id)
  insert into public.lead_activities (lead_id, kind, outcome, note, at) select id, 'call', 'reached', 'private note', public._em_at('2027-03-01', '11:00') from l
$$;
select set_config('em.today', '2027-03-09', true);
select _em_lead('one-late' || n, 'one', '2027-03-02') from generate_series(1, 17) n;
select _em_lead('one-yesterday', 'one', '2027-03-08');
select _em_lead('one-today', 'one', '2027-03-09');
select _em_lead('one-week', 'one', '2027-03-12');
select _em_lead('week-only', 'week', '2027-03-11');
select _em_lead('off-late', 'off', '2027-03-02');
select _em_lead('made-up-late', 'made-up', '2027-03-02');
select set_config('em.waiting', count(*)::text, true) from public.approval_requests where decision is null;   -- left by the files before this one
-- Approvals: one asked by staff (both super admins can decide it), one asked by Emsuper (both can, since 10)
insert into public.approval_requests (type, lead_id, target_type, target_id, extend_until, reason, requested_by, requested_at)
select 'lead_extension', l.id, 'lead', l.id, '2027-04-01', 'private approval reason', public._em_u(x.who), public._em_at(x.d, '12:00')
  from (values ('one-week', 'one', date '2027-03-05'), ('week-only', 'super', date '2027-03-08')) x(lead, who, d)
  join public.leads l on l.email = 'em-lead-' || x.lead || '@example.test';

create function public._em_rows(p_day date, p_kind text default 'daily_digest') returns text language sql stable as $$
  select string_agg(split_part(to_email, '@', 1) || ' ' || status || coalesce(' ' || reason, ''), ', ' order by to_email)
    from public.email_outbox where for_day = p_day and kind = p_kind $$;
create function public._em_secret() returns text language sql stable security definer as
  $$ select decrypted_secret from vault.decrypted_secrets where name = 'mailer_secret' $$;
create function public._em_set(p_key text, p_value jsonb) returns void language sql as
  $$ insert into public.settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
delete from net.http_request_queue;

-- ── 1. When: hours, Sundays, holidays, the first working day of the week (AC-1, AC-2, AC-3, AC-5) ──
create function public._em_due(p_day date, p_time time) returns text language sql stable as
  $$ select coalesce(string_agg(kind || ' ' || key_day || case when weekly then ' weekly' else '' end, ', ' order by kind), 'nothing') from public.emails_due(public._em_at(p_day, p_time)) $$;
select _em_is(_em_due('2027-03-09', '08:59'), 'nothing', 'AC-5: nothing is due at 08:59');
select _em_is(_em_due('2027-03-09', '09:00'), 'daily_digest 2027-03-09', 'AC-1: the digest is due from 09:00 on a Tuesday');
select _em_is(_em_due('2027-03-09', '11:59:59'), 'daily_digest 2027-03-09', 'AC-5: still due just before 12:00');
select _em_is(_em_due('2027-03-09', '12:00'), 'nothing', 'AC-5: nothing is due from 12:00');
select _em_is(_em_due('2027-03-07', '09:30'), 'nothing', 'AC-2: nothing on a Sunday');
select _em_is(_em_due('2027-03-10', '09:30'), 'nothing', 'AC-2: nothing on a holiday');
select _em_is(_em_due('2027-03-08', '09:30'), 'daily_digest 2027-03-08, monday_summary 2027-03-08', 'AC-3: both on an ordinary Monday');
select _em_is(_em_due('2027-03-15', '09:30'), 'nothing', 'AC-3: nothing on a Monday holiday');
select _em_is(_em_due('2027-03-16', '09:30'), 'daily_digest 2027-03-16, monday_summary 2027-03-15 weekly', 'AC-3: after a Monday holiday the summary comes on Tuesday, for that week');
select _em_is(_em_due('2027-03-17', '09:30'), 'daily_digest 2027-03-17', 'AC-3: and not again on Wednesday');

-- ── 2. The job, while the switch is off and then on ───────────────────────────────────
select _em_is((select value::text from public.settings where key = 'emails_on'), 'false', 'AC-19: scheduled emails start switched off');
select emails_tick(_em_at('2027-03-09', '09:00'));
select _em_is((select count(*)::text from public.email_outbox) || (select count(*) from net.http_request_queue), '00', 'AC-19: switched off, the job records nothing and calls nobody');
select _em_set('emails_on', 'true'), _em_set('mailer_url', '"https://abcdefghijklmnopqrst.supabase.co/functions/v1/mailer"');
select emails_tick(_em_at('2027-03-09', '08:55'));
select _em_is((select count(*)::text from public.email_outbox), '0', 'AC-5: before 09:00 the job records nothing');
select emails_tick(_em_at('2027-03-09', '09:00'));
select _em_is(_em_rows('2027-03-09'), 'em-boss queued, em-made-up skipped test_address, em-one queued, em-outside skipped not_allowed, em-super queued, em-two skipped nothing_due, em-week skipped nothing_due',
              'AC-1, AC-6, AC-12, AC-13: one record each; nobody disabled, invited only, or a landlord');
select _em_is((select string_agg(concat_ws(' ', method, url, headers ->> 'x-mailer-secret' = _em_secret(), body), ';') from net.http_request_queue),
              'POST https://abcdefghijklmnopqrst.supabase.co/functions/v1/mailer t {}', 'T6: one call to the mailer, with the secret and no content');
select emails_tick(_em_at('2027-03-09', '09:05')), queue_scheduled_emails('daily_digest', '2027-03-09', '2027-03-09');
select _em_is((select count(*)::text from public.email_outbox), '7', 'AC-4: running again adds no second record');
select _em_lead('two-now-late', 'two', '2027-03-08');
select emails_tick(_em_at('2027-03-09', '09:10'));
select _em_is((select status || ' ' || reason from public.email_outbox where to_email like 'em-two@%'), 'skipped nothing_due', 'AC-4: nothing due at 09:00 means no digest later that day');

-- ── 3. What the digest holds (AC-7, AC-8, AC-10) ──────────────────────────────────────
create function public._em_payload(p text) returns jsonb language sql stable as
  $$ select payload from public.email_outbox where to_email like 'em-' || p || '@%' and kind = 'daily_digest' and for_day = '2027-03-09' $$;
select _em_is(concat_ws(' ', _em_payload('one') ->> 'name', _em_payload('one') #>> '{overdue,n}', jsonb_array_length(_em_payload('one') #> '{overdue,rows}'),
                        _em_payload('one') #>> '{today,n}', jsonb_array_length(_em_payload('one') #> '{today,rows}'), _em_payload('one') ->> 'week', _em_payload('one') -> 'approvals'),
              'Emone 18 15 1 1 1 null', 'AC-7: first name, true counts, at most 15 rows, the week as a count, no approvals for staff');
select _em_is((select string_agg(r ->> 'lead_ref', ',' order by o) from jsonb_array_elements(_em_payload('one') #> '{overdue,rows}') with ordinality x(r, o)),
              (select string_agg(lead_ref, ',' order by due_on, key) from (select * from public.action_items where owner_id = _em_u('one') and bucket = 'overdue' order by due_on, key limit 15) a),
              'AC-7: the rows are that person''s action list, earliest due first');
select _em_is((select string_agg(k, ',' order by k) from jsonb_object_keys(_em_payload('one') #> '{overdue,rows,0}') k),
              'bucket,company,contact,due_on,lead_id,lead_ref,proposal_id,proposal_ref,rule,step_days,valid_until,version_no', 'AC-10: a row holds these fields and no others');
select _em_is((select string_agg(p, ',') from unnest(array['98765', 'example.test', 'private']) p where exists (select 1 from public.email_outbox where payload::text like '%' || p || '%')),
              null, 'AC-10: no phone, email address, note or approval reason is in any content');
select _em_is(concat_ws(' ', (_em_payload('super') ->> 'approvals')::int - current_setting('em.waiting')::int, (_em_payload('boss') ->> 'approvals')::int - current_setting('em.waiting')::int), '2 2', '10 AC-6: every waiting request, their own included, because a super admin can decide them all');
select _em_is((select counts::text from public.email_outbox where to_email like 'em-one@%'), '{"week": 1, "today": 1, "overdue": 18, "approvals": null}', 'the counts are kept beside the content');

-- ── 4. The Monday summary (AC-3, AC-9) ────────────────────────────────────────────────
select emails_tick(_em_at('2027-03-08', '09:00'));
select _em_is(_em_rows('2027-03-08', 'monday_summary'), 'em-boss queued, em-super queued', 'AC-3: one summary for each active super admin, and nobody else');
savepoint monday;   -- undone below: a later day's run would close the 9th's emails as too late
select set_config('em.today', '2027-03-16', true);
select emails_tick(_em_at('2027-03-16', '09:00')), emails_tick(_em_at('2027-03-16', '09:05'));
create temp table em_sum as select payload p from public.email_outbox where kind = 'monday_summary' and for_day = '2027-03-16' and to_email like 'em-boss%';
savepoint tuesday;
select emails_tick(_em_at('2027-03-17', '09:00'));
select _em_is((select string_agg(key, ', ') from public.email_outbox where kind = 'monday_summary' and for_day > '2027-03-10' and to_email like 'em-boss%'),
              'monday_summary:' || _em_u('boss') || ':2027-03-15', 'AC-3: after a Monday holiday, once, keyed to that Monday');
rollback to tuesday;
select _em_is((select p ->> 'weekly' from em_sum), 'true', 'AC-3: and it says Weekly, not Monday');
select _em_is((select string_agg(concat_ws(' ', o ->> 'owner', o ->> 'active', o ->> 'n', o ->> 'oldest'), '; ' order by n) from em_sum, jsonb_array_elements(p -> 'late') with ordinality x(o, n)
                where o ->> 'owner' like 'Em%' or o ->> 'owner' like 'em-%'),
              (select string_agg(concat_ws(' ', owner_name, owner_active::text, escalated, oldest_due_on), '; ' order by escalated desc, owner_name)
                 from public.action_summary where escalated > 0 and owner_id in (select user_id from public.staff_users where email like 'em-%')), 'AC-9: late by owner equals the action list''s summary, most first');
select _em_is((select o ->> 'active' from em_sum, jsonb_array_elements(p -> 'late') o where o ->> 'owner' = 'Emoff Example'), 'false', 'AC-9: someone no longer active is marked');
select _as('em-boss@pulsebay.in', 'fresh');
select _em_is((select concat_ws(' ', p #>> '{first_contact,in_time}', p #>> '{first_contact,counted}') from em_sum),
              (select concat_ws(' ', in_time, in_time + late + missed) from public.first_contact_by_location(30) where is_total), 'AC-9: the first-contact figure equals Home''s');
select set_config('request.jwt.claims', '', false);
select _em_is((select concat_ws(' ', p #>> '{approvals,n}', p #>> '{approvals,oldest_days}') from em_sum),
              (select concat_ws(' ', count(*), max(waiting_working_days)) from public.approval_overview where status = 'waiting'), 'AC-9: approvals waiting, and the oldest one''s working days');
select _em_is((select p ->> 'late_days' from em_sum), '3', 'AC-9: the setting''s days');
select _em_is(_em_err($$select email_payload('other', _em_u('one'))$$), 'P0001', 'an unknown kind has no content');
rollback to monday;

-- ── 5. Made-up addresses, finished rows and the guard (AC-12, AC-17) ──────────────────
create function public._em_put(p_to text, p_status text) returns text language sql as $$
  select _em_err(format($f$insert into public.email_outbox (kind, key, for_day, to_email, status, payload, finished_at) values ('test', 'test:%s', '2027-03-09', %L, %L, %L, %s)$f$,
    gen_random_uuid(), p_to, p_status, case when p_status in ('queued', 'sending') then '{}' end, case when p_status in ('queued', 'sending') then 'null' else 'now()' end)) $$;
select _em_is((select string_agg(a || ' ' || s, ', ') from unnest(array['a@example.test', 'a@x.TEST', 'a@test', 'a@b.example', 'a@b.invalid', 'a@localhost', 'a@b.localhost',
                 'a@example.com', 'a@example.net', 'a@mail.example.org']) a, unnest(array['queued', 'sending', 'sent']) s where _em_put(a, s) not like '23514%'),
              null, 'AC-12: the table refuses every made-up address as queued, sending or sent');
select _em_is(_em_put('a@example.test', 'skipped') || ', ' || _em_put('a@protest.in', 'sent') || ', ' || _em_put('a@notexample.com', 'sent'),
              'not refused, not refused, not refused', 'AC-12: a skipped record is fine, and so are addresses that only look similar');
select _em_is((select string_agg(x, ', ') from (values
    (_em_err($$delete from public.email_outbox$$)), (_em_err($$truncate public.email_outbox$$)),
    (_em_err($$update public.email_outbox set to_email = 'em-two@pulsebay.in' where to_email like 'em-one@%'$$)),
    (_em_err($$update public.email_outbox set key = key || 'x' where status = 'queued'$$)),
    (_em_err($$update public.email_outbox set reason = 'changed' where status = 'skipped'$$)),
    (_em_err($$update public.email_outbox set status = 'queued', payload = '{}', finished_at = null where status = 'skipped'$$))) v(x)),
  '42501, 42501, 42501, 42501, 42501, 42501', 'AC-17: no delete, no new address or key, and a finished record never changes');

-- ── 6. Claiming and finishing, as the mailer (AC-13 to AC-16) ─────────────────────────
select set_config('em.today', '2027-03-09', true), set_config('em.s', _em_secret(), true);
select _em_is((length(_em_secret()) >= 64)::text, 'true', 'T5: the database made itself a long secret');
set local role service_role;
select _em_is(_em_err($$select * from claim_emails('wrong', 5)$$) || ', ' || _em_err($$select * from claim_emails(null, 5)$$) || ', ' || _em_err($$select finish_email('wrong', gen_random_uuid(), 'sent', null, null)$$),
              '28000, 28000, 28000', 'AC-16: without the right secret, nothing can be claimed or finished');
select _em_is(_em_err($$select * from public.email_outbox$$), '42501', 'AC-16: the mailer''s role cannot read the table itself');
reset role;
-- Emsuper is disabled after queueing; Emboss's address leaves the allowed list: both are skipped, and the claim goes on to Emone
update public.staff_users set status = 'disabled' where email = 'em-super@pulsebay.in';
select _em_set('email_allowed', '["em-one@pulsebay.in", "success@simulator.amazonses.com"]');
create temp table em_claim (n int, id uuid, kind text, to_email text, payload jsonb, app_url text);
grant all on em_claim to service_role;
set local role service_role;
insert into em_claim select 1, * from claim_emails(current_setting('em.s'), 1);
insert into em_claim select 2, * from claim_emails(current_setting('em.s'), 5);
reset role;
select _em_is((select string_agg(concat_ws(' ', n, kind, split_part(to_email, '@', 1), payload #>> '{overdue,n}', app_url), ', ') from em_claim),
              '1 daily_digest em-one 18 https://cc.pulsebay.in', 'AC-15: an email is claimed once, with its content and the app''s address');
select _em_is(_em_rows('2027-03-09'), 'em-boss skipped not_allowed, em-made-up skipped test_address, em-one sending, em-outside skipped not_allowed, em-super skipped inactive, em-two skipped nothing_due, em-week skipped nothing_due',
              'AC-6, AC-13: checked again just before sending');
select _em_is((select status || ' ' || attempts || ' ' || (claimed_at is not null) from public.email_outbox where to_email like 'em-one@%' and for_day = '2027-03-09'), 'sending 1 true', 'the try is counted');

create function public._em_finish(p_result text, p_code text default null, p_ses text default null) returns text language plpgsql as $$
declare r public.email_outbox;
begin
  select * into r from public.email_outbox where to_email like 'em-one@%' and for_day = '2027-03-09';
  perform finish_email(_em_secret(), r.id, p_result, p_code, p_ses);
  select * into r from public.email_outbox where id = r.id;
  return concat_ws(' ', r.status, r.reason, r.attempts, round(extract(epoch from r.next_try_at - now()) / 60) || 'm', r.payload is null, r.ses_message_id);
end $$;
create function public._em_again() returns void language sql as
  $$ update public.email_outbox set status = 'sending', claimed_at = now(), attempts = attempts + 1 where to_email like 'em-one@%' and for_day = '2027-03-09' and status = 'queued' $$;
savepoint claimed;
select _em_is(_em_finish('retry', 'TooManyRequestsException'), 'queued TooManyRequestsException 1 5m f', 'AC-14: busy: queued again after 5 minutes, with its content');
select _em_is((select count(*)::text from claim_emails(_em_secret(), 5)), '0', 'AC-14: not claimed again before its time');
select _em_again(); select _em_is(_em_finish('retry', 'x'), 'queued x 2 15m f', 'AC-14: then after 15');
select _em_again(); select _em_is(_em_finish('retry', 'x'), 'queued x 3 30m f', 'AC-14: then after 30');
select _em_again(); select _em_is(_em_finish('retry', 'x'), 'queued x 4 60m f', 'AC-14: then after 60');
select _em_again(); select _em_is(_em_finish('retry', 'x'), 'failed x 5 60m t', 'AC-14: the fifth try is the last, and the content is wiped');
rollback to claimed;
select _em_is(_em_finish('failed', 'MessageRejected'), 'failed MessageRejected 1 0m t', 'AC-14: refused: failed at once');
rollback to claimed;
select _em_is(_em_finish('unsure', 'an address a@b.in'), 'unsure unknown 1 0m t', 'AC-14, AC-17: not confirmed; a code that isn''t one is not kept');
select emails_tick(_em_at('2027-03-09', '09:30'));
select _em_is((select count(*)::text from claim_emails(_em_secret(), 5)), '0', 'T2: an email that wasn''t confirmed is never sent again');
rollback to claimed;
select _em_is(_em_finish('sent', null, 'ses-made-up-1'), 'sent 1 0m t ses-made-up-1', 'AC-14: accepted: sent, with Amazon''s id, and the content is wiped');
select _em_is(_em_finish('failed', 'late'), 'sent 1 0m t ses-made-up-1', 'AC-17: a second result changes nothing');
rollback to claimed;
select _em_is(_em_err($$select _em_finish('other')$$), 'P0001', 'an unknown result is refused');
update public.email_outbox set claimed_at = _em_at('2027-03-09', '09:00') where status = 'sending';
select emails_tick(_em_at('2027-03-09', '09:09'));
select _em_is((select status from public.email_outbox where to_email like 'em-one@%' and for_day = '2027-03-09'), 'sending', 'AC-14: 9 minutes without a result: still waiting for it');
select emails_tick(_em_at('2027-03-09', '09:11'));
select _em_is((select status || ' ' || reason from public.email_outbox where to_email like 'em-one@%' and for_day = '2027-03-09'), 'unsure no_result', 'AC-14: 10 minutes without a result: not confirmed');
rollback to claimed;

-- Too late, and the switch turned off meanwhile (AC-5, AC-19)
update public.staff_users set status = 'active' where email = 'em-super@pulsebay.in';
select _em_set('email_allowed', '["@pulsebay.in"]');
select set_config('em.today', '2027-03-18', true);
select emails_tick(_em_at('2027-03-18', '10:30'));
select _em_is((select count(*)::text from public.email_outbox where for_day = '2027-03-18' and status = 'queued'), '5', 'AC-5: switched on during the morning, that day''s emails still go');
select _em_set('emails_on', 'false');
select _em_is((select count(*)::text from claim_emails(_em_secret(), 9)), '0', 'AC-19: switched off, queued emails wait');
select emails_tick(_em_at('2027-03-18', '11:55'));
select _em_is((select count(*)::text from public.email_outbox where for_day = '2027-03-18' and status = 'queued'), '5', 'AC-5: 11:55 is not too late');
select emails_tick(_em_at('2027-03-18', '12:00'));
select _em_is((select string_agg(distinct status || ' ' || reason, ', ') from public.email_outbox where for_day = '2027-03-18' and status <> 'skipped'), 'failed too_late', 'AC-5, AC-19: at 12:00 they fail as too late, switched on or off');
select _em_is((select count(*)::text from public.email_outbox where status = 'queued' and kind <> 'test' and for_day < '2027-03-18'), '0', 'AC-5: nothing is left waiting from an earlier day');
select _em_is((select string_agg(coalesce(address_allowed(a)::text, 'null'), ' ' order by n) from unnest(array['a@pulsebay.in', 'a@mail.pulsebay.in', 'a@notpulsebay.in', 'a@pulsebay.in@x.in', 'a@pulsebay.in.x.in']) with ordinality x(a, n)),
              'true false false false false', 'AC-13: @pulsebay.in means exactly that domain');
select _em_set('email_allowed', '[]'); select _em_is(address_allowed('a@pulsebay.in')::text, 'false', 'AC-13: an empty list emails nobody');
select _em_set('email_allowed', '"@pulsebay.in"'); select _em_is(address_allowed('a@pulsebay.in')::text, 'false', 'AC-13: a list that can''t be read emails nobody');
delete from public.settings where key = 'email_allowed'; select _em_is(address_allowed('a@pulsebay.in')::text, 'false', 'AC-13: a missing list emails nobody');
select _em_set('email_allowed', '["@pulsebay.in", "success@simulator.amazonses.com"]');

-- ── 7. The switch, the test email and the check, as people (AC-16, AC-19, AC-20, AC-21) ─
create function public._em_as(p text, p_level text, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform _as((select email from public.staff_users where email like 'em-' || p || '@%'), p_level);
  set local role authenticated;
  r := _em_err(p_sql);
  reset role;
  perform set_config('request.jwt.claims', '', false);
  return r;
end $$;
select _em_is(concat_ws(', ', _em_as('one', 'fresh', $$select set_emails_on(true, 'https://abcdefghijklmnopqrst.supabase.co', 'E2E reason')$$),
                        _em_as('super', 'aal2', $$select set_emails_on(true, 'https://abcdefghijklmnopqrst.supabase.co', 'E2E reason')$$),
                        _em_as('super', 'fresh', $$select set_emails_on(true, 'https://abcdefghijklmnopqrst.supabase.co', ' ')$$)),
              '42501, 42501 code_not_fresh, 42501', 'AC-19: super admins only, with a fresh code and a reason');
select _em_is((select string_agg(u, ', ') from unnest(array['http://abcdefghijklmnopqrst.supabase.co', 'https://abcdefghijklmnopqrst.supabase.co.example.in', 'https://abc.supabase.co', 'https://abcdefghijklmnopqrst.supabase.co/x',
                 E'https://abcdefghijklmnopqrst.supabase.co\n', '']) u
                where _em_as('super', 'fresh', format('select set_emails_on(true, %L, %L)', u, 'E2E reason')) not like '42501%'), null, 'only a Supabase project''s own address is accepted');
select _em_is(_em_as('super', 'fresh', $$select set_emails_on(true, 'https://abcdefghijklmnopqrst.supabase.co', 'E2E switch on')$$), 'not refused', 'AC-19: a super admin turns emails on');
select _em_is((select value::text from public.settings where key = 'emails_on') || ' ' || (select value #>> '{}' from public.settings where key = 'mailer_url'),
              'true https://abcdefghijklmnopqrst.supabase.co/functions/v1/mailer', 'AC-19: the switch and the mailer''s address are saved');
select _em_is((select concat_ws(' ', before ->> 'value', after ->> 'value', reason, actor = _em_u('super')) from public.audit_events where entity = 'settings' and entity_id = 'emails_on' order by id desc limit 1),
              'false true E2E switch on t', 'AC-19: the audit log has who, what and why');
select _em_is(_em_as('super', 'fresh', $$select set_setting('emails_on', 'false', 'E2E reason')$$) || ', ' || _em_as('super', 'fresh', $$select set_setting('email_allowed', '["@x.in"]', 'E2E reason')$$),
              '42501, 42501', 'the general settings function still refuses these settings');

delete from net.http_request_queue;
select _em_set('emails_on', 'false');
select _em_is(_em_as('one', 'fresh', $$select send_test_email('daily_digest', 'https://abcdefghijklmnopqrst.supabase.co')$$), '42501', 'AC-20: staff can''t send a test email');
select _em_is(_em_as('super', 'aal2', $$select send_test_email('daily_digest', 'https://abcdefghijklmnopqrst.supabase.co')$$), 'not refused', 'AC-20: a super admin can, with the switch off');
select _em_is((select concat_ws(' ', status, to_email, payload ->> 'kind', payload ->> 'test', payload ->> 'probe') from public.email_outbox where kind = 'test' and status = 'queued'),
              'queued em-super@pulsebay.in daily_digest true', 'AC-20: to their own address, marked as a test, and not as the hosted check');
select _em_is((select count(*)::text from net.http_request_queue), '1', 'AC-20: the mailer is called at once');
select _em_is((select string_agg(to_email, ',') from claim_emails(_em_secret(), 5)), 'em-super@pulsebay.in', 'AC-20: a test goes out while the switch is off');
select finish_email(_em_secret(), (select id from public.email_outbox where status = 'sending' and kind = 'test'), 'retry', 'TooManyRequestsException', null);
select _em_is((select string_agg(status || ' ' || reason, ',') from public.email_outbox where kind = 'test' and to_email = 'em-super@pulsebay.in'), 'failed TooManyRequestsException', 'AC-20: a test gets one try');
select _em_is(_em_as('super', 'aal2', $$select send_test_email('monday_summary', 'https://abcdefghijklmnopqrst.supabase.co', true)$$), 'not refused', 'AC-22: the hosted check asks for Amazon''s test mailbox');
select _em_is((select concat_ws(' ', to_email, payload ->> 'kind', payload ->> 'test', payload ->> 'probe') from public.email_outbox where kind = 'test' and status = 'queued'),
              'success@simulator.amazonses.com monday_summary true true', 'AC-23: and only then is the content marked for the policy check');
update public.email_outbox set created_at = now() - interval '11 minutes' where kind = 'test' and status = 'queued';
select _em_is((select count(*)::text from claim_emails(_em_secret(), 5)), '0', 'AC-20: a test older than 10 minutes is not sent');
select _em_is((select string_agg(status || ' ' || reason, ',') from public.email_outbox where kind = 'test' and to_email like 'success@%'), 'failed too_late', 'AC-20: and it is recorded as too late');
select _em_is(_em_as('super', 'aal2', $$select send_test_email('other', 'https://abcdefghijklmnopqrst.supabase.co')$$) || ', ' || _em_as('super', 'aal2', $$select send_test_email('daily_digest', 'https://evil.example')$$), '42501, 42501', 'AC-20: a wrong kind or address is refused');
insert into public.email_outbox (kind, key, for_day, user_id, to_email, status, reason, finished_at)
select 'test', 'test:' || gen_random_uuid(), public.today_ist(), _em_u('super'), 'em-super@pulsebay.in', 'failed', 'x', now() from generate_series(1, 18);
select _em_is(_em_as('super', 'aal2', $$select send_test_email('daily_digest', 'https://abcdefghijklmnopqrst.supabase.co')$$), '42501 too_many_tests', 'AC-20: at most 20 a day');
update public.staff_users set role = 'super_admin' where email in ('em-made-up@example.test', 'em-outside@gmail.com');
select _em_is(_em_as('made-up', 'aal2', $$select send_test_email('daily_digest', 'https://abcdefghijklmnopqrst.supabase.co')$$) || ', ' || _em_as('outside', 'aal2', $$select send_test_email('daily_digest', 'https://abcdefghijklmnopqrst.supabase.co')$$),
              '42501 test_address, 42501 not_allowed', 'AC-20: a made-up address or one off the list is refused, each with its own code');
select _em_is(_em_as('one', 'aal2', 'select email_health()') || ', ' || _em_as('super', 'aal2', 'select email_health()'), '42501, not refused', 'AC-21: the check is for super admins');

create function public._em_who(p text, p_sql text) returns text language sql as $$ select _em_as(p, 'fresh', p_sql) $$;
select _em_is((select string_agg(f, ', ') from unnest(array['select * from claim_emails(''x'', 1)', 'select finish_email(''x'', gen_random_uuid(), ''sent'', null, null)', 'select emails_tick()',
                 'select email_payload(''daily_digest'', gen_random_uuid())', 'select mailer_secret()', 'select * from vault.decrypted_secrets',
                 'select queue_scheduled_emails(''daily_digest'', ''2027-03-09'', ''2027-03-09'')', 'insert into public.email_outbox (kind) values (''test'')', 'update public.email_outbox set reason = ''x''']) f
                where _em_who('super', f) not like '42501%'), null, 'AC-16: a browser can''t run the queue''s functions, read the secret or write the record');

-- The warning (AC-21)
create function public._em_warn(p_day date, p_time time) returns text language sql as $$ select public.email_warning(public._em_at(p_day, p_time))::text $$;
select _em_set('emails_on', 'true');
alter table public.settings disable trigger user;
update public.settings set updated_at = _em_at('2027-03-22', '08:59') where key = 'emails_on';
alter table public.settings enable trigger user;
select _em_is(concat_ws(' ', _em_warn('2027-03-22', '09:30'), _em_warn('2027-03-22', '09:29')), 'true false', 'AC-21: no record by 09:30 on a working day is a warning, and not before');
select _em_is(concat_ws(' ', _em_warn('2027-03-21', '10:00'), _em_warn('2027-03-28', '10:00')), 'false false', 'AC-21: not on a Sunday, and not for a day before the switch was on');
alter table public.settings disable trigger user;
update public.settings set updated_at = _em_at('2027-03-22', '09:01') where key = 'emails_on';
alter table public.settings enable trigger user;
select _em_is(_em_warn('2027-03-22', '10:00'), 'false', 'AC-21: switched on after 09:00 that day: no warning about missing records');
select _em_is(_em_warn('2027-03-23', '10:00'), 'true', 'AC-21: but the next day, yes');
select set_config('em.today', '2027-03-23', true);
select emails_tick(_em_at('2027-03-23', '09:00'));
select _em_is(_em_warn('2027-03-23', '10:00'), 'false', 'AC-21: records exist and none failed: no warning');
update public.email_outbox set status = 'failed', reason = 'MessageRejected', payload = null, finished_at = now() where for_day = '2027-03-23' and to_email like 'em-one@%';
select _em_is(_em_warn('2027-03-23', '09:01'), 'true', 'AC-21: a scheduled email that failed today is a warning');
select _em_set('emails_on', 'false');
select _em_is(_em_warn('2027-03-22', '10:00'), 'false', 'AC-21: switched off: no warning about missing records');

-- ── 8. The job itself, and deleted accounts ───────────────────────────────────────────
select _em_is((select string_agg(concat_ws(' ', jobname, schedule, command), ';') from cron.job), 'emails-tick */5 * * * * select public.emails_tick()', 'FR-1: one job, every 5 minutes, all day (06c)');
insert into cron.job_run_details (jobid, status, start_time, end_time)
select jobid, 'succeeded', now() - d * interval '1 day', now() - d * interval '1 day' from cron.job, unnest(array[1, 29, 31]) d;
insert into cron.job_run_details (jobid, status, start_time, end_time) values (-1, 'succeeded', now() - interval '99 days', now() - interval '99 days');
select emails_tick(now());
select _em_is((select string_agg(jobid || ' ' || (now()::date - start_time::date), ', ' order by jobid, start_time desc) from cron.job_run_details),
              (select '-1 99, ' || jobid || ' 1, ' || jobid || ' 29' from cron.job), 'the job clears its own run history after 30 days, and nobody else''s');
select _em_is((select string_agg(distinct (user_id is null)::text, ',') from public.email_outbox where to_email like 'em-two@%'), 'false', 'a record names its person');
do $$ begin
  update public.email_outbox set user_id = null where to_email like 'em-two@%';
  raise notice 'ok  a deleted account clears only the person on its finished records';
end $$;

rollback;
