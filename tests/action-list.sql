-- 06a (spec FR-1; AC-1 to AC-11, AC-16's figures, AC-17's refusals, AC-20, plan): the staff action list in the database.
-- Runs after proposals.sql. Run: ./tests/run.sh. Everything here is made up ("E2E Actions ..." names, @example.test
-- addresses) and rolled back at the end, so the race scripts after it see proposals.sql's rows unchanged.
-- The rules are tested on a stopped clock: inside this transaction today_ist() returns the date in `al.today`, so
-- the results never depend on the day the suite runs. March 2027: the 1st is a Monday; the 7th, 14th, 21st and 28th are Sundays.
-- `ok` lines are fixed strings; only a failure prints the values. ON_ERROR_STOP is not set here: run.sh passes it.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

begin;

-- ── 0. Personas, settings and helpers ─────────────────────────────────────────────────
insert into auth.users (email) values ('al-super@example.test'), ('al-one@example.test'), ('al-two@example.test'),
  ('al-landlord@example.test'), ('al-disabled@example.test'), ('al-unknown@example.test');
insert into public.staff_users (user_id, email, full_name, role, status)
select u.id, u.email, v.full_name, v.role::public.staff_role, v.status::public.user_status
  from auth.users u
  join (values ('al-super@example.test',    'E2E Actions Super',    'super_admin', 'active'),
               ('al-one@example.test',      'E2E Actions One',      'staff',       'active'),
               ('al-two@example.test',      'E2E Actions Two',      'staff',       'active'),
               ('al-landlord@example.test', 'E2E Actions Landlord', 'landlord',    'active'),
               ('al-disabled@example.test', 'E2E Actions Disabled', 'staff',       'disabled')) v(email, full_name, role, status)
    on v.email = u.email;
insert into public.locations (code, name) values ('ALX1', 'E2E Actions Centre'), ('ALX2', 'E2E Actions Annexe');
-- A version can only be sent when each location has a billing firm (11)
insert into public.location_billing_models (location_id, operating_entity_id, model, effective_from, reason)
select l.id, e.id, 'pulsebay_billed', public.today_ist() - 400, 'E2E' from public.locations l, public.operating_entities e where l.code like 'ALX_' and e.code = 'PBPL';
update public.settings set value = v.v::jsonb
  from (values ('first_contact_working_days', '1'), ('close_or_extend_attempts', '4'),
               ('close_or_extend_silent_days', '30'), ('escalation_working_days', '3')) v(k, v)
 where settings.key = v.k;

create function public._al_is(p_got text, p_want text, p_label text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL: % (got: %; want: %)', p_label, coalesce(p_got, 'null'), coalesce(p_want, 'null');
  end if;
  raise notice 'ok  %', p_label;
end $$;
create function public._al_u(p text) returns uuid language sql stable security definer set search_path = public as
  $$ select user_id from staff_users where email = 'al-' || p || '@example.test' $$;
create function public._al_l(p text) returns uuid language sql stable security definer set search_path = public as
  $$ select id from leads where email = 'al-' || p || '@example.test' $$;
-- A lead added at 10 am India time on p_added, owned by One
create function public._al_lead(p text, p_added date, p_next date, p_extra jsonb default '{}') returns void language sql as $$
  insert into public.leads (contact_name, company, email, source, owner_id, next_followup, created_at, stage, lost_reason, check_back_on, location_ids)
  values ('E2E Actions ' || p, 'E2E Actions Co', 'al-' || p || '@example.test', 'website', public._al_u(coalesce(p_extra ->> 'owner', 'one')), p_next,
          coalesce((p_extra ->> 'at')::timestamptz, (p_added + time '10:00') at time zone 'Asia/Kolkata'), coalesce(p_extra ->> 'stage', 'new'),
          case when p_extra ->> 'stage' = 'lost' then (select code from public.ref_items where list = 'lost_reason' order by code limit 1) end,
          (p_extra ->> 'check_back')::date,
          coalesce((select array_agg(l.id) from public.locations l where p_extra -> 'locs' ? l.code), '{}'))
$$;
-- An entry in the lead's history at p_time India time
create function public._al_act(p text, p_kind text, p_outcome text, p_day date, p_time time default '11:00') returns void language sql as $$
  insert into public.lead_activities (lead_id, kind, outcome, note, at)
  values (public._al_l(p), p_kind, p_outcome, 'E2E Actions entry', (p_day + p_time) at time zone 'Asia/Kolkata')
$$;
-- A version sent on p_sent (null: a draft); the first one makes the proposal
create function public._al_prop(p text, p_no int, p_sent date, p_valid date, p_days int[] default '{2,5,10,20}') returns void language plpgsql as $$
declare v uuid;
begin
  select id into v from public.proposals where lead_id = public._al_l(p);
  if v is null then
    insert into public.proposals (lead_id, created_by) values (public._al_l(p), public._al_u('one')) returning id into v;
  end if;
  insert into public.proposal_versions (proposal_id, version_no, created_by, frozen_at, sent_at, sent_by, sent_on, valid_until, followup_days)
  values (v, p_no, public._al_u('one'), (p_sent + time '12:00') at time zone 'Asia/Kolkata', (p_sent + time '12:00') at time zone 'Asia/Kolkata',
          case when p_sent is not null then public._al_u('one') end, p_sent, p_valid, case when p_sent is not null then p_days end);
end $$;
create function public._al_extend(p text, p_until date, p_asked date) returns uuid language sql as $$
  insert into public.approval_requests (type, lead_id, target_type, target_id, extend_until, reason, requested_by, requested_at)
  values ('lead_extension', public._al_l(p), 'lead', public._al_l(p), p_until, 'E2E Actions more time', public._al_u('one'), (p_asked + time '15:00') at time zone 'Asia/Kolkata')
  returning id
$$;
create function public._al_decide(p text, p_decision text, p_on date) returns void language sql as $$
  update public.approval_requests set decision = p_decision, decision_reason = 'E2E Actions decision', decided_at = (p_on + time '16:00') at time zone 'Asia/Kolkata',
         decided_by = public._al_u(case when p_decision = 'withdrawn' then 'one' else 'super' end)
   where lead_id = public._al_l(p) and decision is null
$$;
-- The lead's rows on March day p_day, 2027: "rule day bucket {steps}", in order of due date and rule
create function public._al_rows(p text, p_day int) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('al.today', (date '2027-02-28' + p_day)::text, false);
  select string_agg(rule || ' ' || to_char(due_on, 'MM-DD') || ' ' || bucket || coalesce(' ' || step_days::text, ''), ', ' order by due_on, rule)
    into r from public.action_items where lead_id = public._al_l(p);
  return coalesce(r, '-');
end $$;

-- ── 1. No drift from the existing views, on the suite's own data and the real clock (AC-9) ──
create function public._al_drift() returns text language plpgsql as $$
declare a text; b text; c text; d text; e text;
begin
  select string_agg(coalesce(x.id, y.id)::text, ' ') into a
    from (select distinct lead_id as id from public.action_items where rule = 'close_or_extend') x
    full join (select o.id from public.lead_overview o where o.close_or_extend
                  and not exists (select 1 from public.approval_requests r where r.lead_id = o.id and r.type = 'lead_extension' and r.decision is null)) y
      on x.id = y.id where x.id is null or y.id is null;
  select string_agg(i.key, ' ') into b from public.action_items i
    left join public.proposal_version_overview v on v.proposal_id = i.proposal_id and v.version_no = i.version_no
   where i.rule = 'proposal_followup' and v.status is distinct from 'sent';
  select string_agg(i.key, ' ') into c from public.action_items i
    left join public.proposal_version_overview v on v.proposal_id = i.proposal_id and v.version_no = i.version_no
   where i.rule = 'proposal_expired' and i.bucket <> 'week' and v.status is distinct from 'expired';
  select string_agg(key, ' ') into d from public.action_items
   where escalated is distinct from (public.working_days_between(due_on, public.today_ist()) > public.setting_int('escalation_working_days', 3));
  select string_agg(key, ' ') into e from (select key from public.action_items group by key having count(*) > 1) k;
  return format('flag:%s sent:%s expired:%s late:%s twice:%s', a, b, c, d, e);
end $$;
select _t((select count(*) > 10 from public.action_items) and (select count(*) > 0 from public.action_items where rule = 'proposal_followup'),
          'AC-9: the suite''s own data gives the list rows to compare');
select _al_is(_al_drift(), 'flag: sent: expired: late: twice:',
              'AC-8, AC-9, AC-10: on the suite''s data, flags, proposal statuses, lateness and keys agree with the existing views');

-- From here the clock is stopped
create or replace function public.today_ist() returns date language sql stable as $$ select current_setting('al.today')::date $$;
select set_config('al.today', '2027-03-08', false);

-- ── 2. First contact (AC-1) ───────────────────────────────────────────────────────────
select _al_lead('f1', '2027-03-08', '2027-03-20');
select _al_is(_al_rows('f1', 8) || ' | ' || _al_rows('f1', 9) || ' | ' || _al_rows('f1', 10),
              'first_contact 03-09 week | first_contact 03-09 today | first_contact 03-09 overdue',
              'AC-1: a new lead shows as a first contact, due the next working day: this week, today, then overdue');
select _al_act('f1', 'note', null, '2027-03-09'), _al_act('f1', 'update', null, '2027-03-09');
select _al_is(_al_rows('f1', 10), 'first_contact 03-09 overdue', 'AC-1 near miss: a note or an edit is not a contact');
select _al_act('f1', 'call', 'no_answer', '2027-03-10');
select _al_is(_al_rows('f1', 10), '-', 'AC-1: an unanswered call counts as first contact and clears the row');
select _al_lead('f2', '2027-03-13', '2027-03-30');
select _al_is(_al_rows('f2', 13), 'first_contact 03-15 week', 'AC-1: a lead added on a Saturday is due on Monday');
insert into public.holidays (day, name) values ('2027-03-15', 'E2E Actions Holiday');
select _al_is(_al_rows('f2', 13), 'first_contact 03-16 week', 'AC-1: a holiday moves it one more day');
delete from public.holidays where day = '2027-03-15';
select _al_lead('f3', '2027-03-08', '2027-03-30', '{"at": "2027-03-08T19:00:00Z"}');
select _al_is(_al_rows('f3', 9), 'first_contact 03-10 week', 'AC-1: a lead added at 12:30 am India time counts from that India day');
select _al_lead('f4', '2027-03-08', '2027-03-30');
select _al_prop('f4', 1, null, null);
select _al_is(_al_rows('f4', 9), 'first_contact 03-09 today', 'AC-1 near miss: a draft proposal does not clear it');
select _al_prop('f4', 2, '2027-03-08', '2027-03-31');
select _al_is(_al_rows('f4', 9), 'proposal_followup 03-10 week {2}', 'AC-1: a sent proposal counts as first contact; its plan takes over');
select _al_lead('f5', '2027-03-08', null, '{"stage": "won"}'), _al_lead('f6', '2027-03-08', null, '{"stage": "lost"}');
select _al_is(_al_rows('f5', 20) || _al_rows('f6', 20), '--', 'AC-1: a won lead, or a lost one with no check-back, has no rows');

-- ── 3. Ordinary follow-ups (AC-6) and the window (AC-7) ────────────────────────────────
select _al_lead('u1', '2027-03-01', '2027-03-15');
select _al_act('u1', 'call', 'reached', '2027-03-01');
select _al_is(_al_rows('u1', 8) || ' | ' || _al_rows('u1', 9) || ' | ' || _al_rows('u1', 15) || ' | ' || _al_rows('u1', 16),
              '- | follow_up 03-15 week | follow_up 03-15 today | follow_up 03-15 overdue',
              'AC-6, AC-7: a follow-up shows from 6 days ahead, not 7, then today, then overdue');
update public.leads set next_followup = '2027-03-18' where id = _al_l('u1');
select _al_is(_al_rows('u1', 16), 'follow_up 03-18 week', 'AC-6: moving the date moves the row');
select _al_lead('u2', '2027-03-08', '2027-03-09');
select _al_is(_al_rows('u2', 9), 'first_contact 03-09 today', 'AC-6: the follow-up gives way to a first contact due by then');
select _al_lead('u3', '2027-03-08', '2027-03-08');
select _al_is(_al_rows('u3', 8), 'follow_up 03-08 today, first_contact 03-09 week', 'AC-6 near miss: a first contact due later hides nothing that is due today');

-- ── 4. The proposal plan (AC-2) and expiry (AC-3) ─────────────────────────────────────
select _al_lead('p1', '2027-03-01', '2027-04-20');
select _al_act('p1', 'call', 'reached', '2027-03-01');
select _al_prop('p1', 1, '2027-03-01', '2027-03-31');
select _al_is(_al_rows('p1', 2) || ' | ' || _al_rows('p1', 3), 'proposal_followup 03-03 week {2} | proposal_followup 03-03 today {2}',
              'AC-2: the first plan day shows ahead and on its day');
select _al_is(_al_rows('p1', 12), 'proposal_followup 03-03 overdue {2,5,10}', 'AC-8: missed plan days share one row that names each');
select _al_act('p1', 'whatsapp', 'no_answer', '2027-03-05');
select _al_is(_al_rows('p1', 12), 'proposal_followup 03-06 overdue {5,10}', 'AC-2 near miss: a contact the day before a step clears only the earlier step');
select _al_act('p1', 'call', 'no_answer', '2027-03-06');
select _al_is(_al_rows('p1', 6) || ' | ' || _al_rows('p1', 12), 'proposal_followup 03-11 week {10} | proposal_followup 03-11 overdue {10}',
              'AC-2: a contact on the step''s day clears it and the next step takes its place');
select _al_act('p1', 'email', null, '2027-03-21');
select _al_is(_al_rows('p1', 21), '-', 'AC-2: a contact on the last plan day ends the plan');

select _al_lead('p2', '2027-03-01', '2027-04-20');
select _al_act('p2', 'call', 'reached', '2027-03-01');
select _al_prop('p2', 1, '2027-03-01', '2027-03-10');
select _al_is(_al_rows('p2', 5), 'proposal_followup 03-03 overdue {2}, proposal_expired 03-11 week', 'AC-3: the expiry shows up to 6 days ahead beside the plan');
select _al_is(_al_rows('p2', 10) || ' | ' || _al_rows('p2', 11), 'proposal_followup 03-03 overdue {2,5}, proposal_expired 03-11 week | proposal_expired 03-11 today',
              'AC-2, AC-3: the plan runs to the last valid day, leaves out later steps, then the expiry replaces it');
select _al_act('p2', 'call', 'no_answer', '2027-03-10');
select _al_is(_al_rows('p2', 12), 'proposal_expired 03-11 overdue', 'AC-3 near miss: a contact on the last valid day does not clear the expiry');
select _al_prop('p2', 2, null, null);
select _al_is(_al_rows('p2', 12), 'proposal_expired 03-11 overdue', 'AC-3 near miss: a new draft does not clear it');
savepoint s;
select _al_act('p2', 'call', 'no_answer', '2027-03-11');
select _al_is(_al_rows('p2', 12), '-', 'AC-3: a contact after the last valid day clears it');
rollback to savepoint s;
select _al_prop('p2', 3, '2027-03-11', '2027-03-31');
select _al_is(_al_rows('p2', 12), 'proposal_followup 03-13 week {2}', 'AC-3: a new sent version clears it and starts its own plan');
update public.proposal_versions set outcome = 'accepted', outcome_at = now(), outcome_by = _al_u('one'), outcome_note = 'E2E Actions yes'
 where proposal_id = (select id from public.proposals where lead_id = _al_l('p2')) and version_no = 3;
select _al_is(_al_rows('p2', 20), '-', 'AC-2: an answered version has no plan, and the older version''s expiry stays gone');

-- ── 5. Close or extend (AC-4, AC-4a) ──────────────────────────────────────────────────
select _al_lead('c1', '2027-02-20', '2027-04-20');
select _al_act('c1', 'call', 'no_answer', d::date) from generate_series('2027-03-02'::timestamp, '2027-03-04', '1 day') d;
select _al_is(_al_rows('c1', 6), '-', 'AC-4 near miss: three unanswered attempts raise no flag');
select _al_act('c1', 'whatsapp', null, '2027-03-05');
select _al_is(_al_rows('c1', 5) || ' | ' || _al_rows('c1', 9), 'close_or_extend 03-05 today | close_or_extend 03-05 overdue',
              'AC-4: the fourth unanswered attempt raises it, dated that day');
select _al_act('c1', 'call', 'no_answer', '2027-03-08');
select _al_is(_al_rows('c1', 9), 'close_or_extend 03-05 overdue', 'AC-4: a fifth attempt does not move the date');
savepoint s;
select _al_act('c1', 'email', 'replied', '2027-03-09');
select _al_is(_al_rows('c1', 9), '-', 'AC-4: a reply clears it');
rollback to savepoint s;
select _al_lead('c2', '2027-02-08', '2027-04-20');
select _al_act('c2', 'call', 'no_answer', '2027-02-09');
select _al_is(_al_rows('c2', 9) || ' | ' || _al_rows('c2', 10), '- | close_or_extend 03-10 today', 'AC-4, AC-7: 30 silent days raise it on that day, never ahead of it');
select _al_lead('c3', '2027-02-01', '2027-04-20');
select _al_act('c3', 'meeting', null, '2027-02-20');
select _al_is(_al_rows('c3', 21) || ' | ' || _al_rows('c3', 22), '- | close_or_extend 03-22 today', 'AC-4: a meeting counts as a reply, and the silence counts from it');

update public.leads set next_followup = '2027-03-08' where id = _al_l('c1');
select _al_extend('c1', '2027-03-15', '2027-03-09');
select _al_is(_al_rows('c1', 9), 'follow_up 03-08 overdue', 'AC-4a: while more time is asked for, only the close-or-extend row goes; the follow-up stays');
savepoint s;
select _al_decide('c1', 'rejected', '2027-03-10');
select _al_is(_al_rows('c1', 10), 'close_or_extend 03-05 overdue, follow_up 03-08 overdue', 'AC-4a: a rejected request brings it back with its first date');
rollback to savepoint s;
select _al_decide('c1', 'withdrawn', '2027-03-10');
select _al_is(_al_rows('c1', 10), 'close_or_extend 03-05 overdue, follow_up 03-08 overdue', 'AC-4a: so does a withdrawn one');
select _al_extend('c1', '2027-03-15', '2027-03-10');
select _al_decide('c1', 'approved', '2027-03-10');
update public.leads set next_followup = '2027-04-20' where id = _al_l('c1');
select _al_is(_al_rows('c1', 15) || ' | ' || _al_rows('c1', 22), '- | close_or_extend 03-22 today',
              'AC-4: approved time clears it; attempts before the approval no longer count, so silence raises it next');
select _al_extend('c2', '2027-03-15', '2027-03-10');
select _al_decide('c2', 'approved', '2027-03-10');
select _al_is(_al_rows('c2', 15) || ' | ' || _al_rows('c2', 16), '- | close_or_extend 03-16 today', 'AC-4: when silence is already past 30 days, it returns the day after the extension ends');
select _al_lead('c4', '2027-02-01', '2027-04-20');
select _al_prop('c4', 1, '2027-03-01', '2027-04-30');
select _al_extend('c4', '2027-03-25', '2027-03-04');
select _al_is(_al_rows('c4', 4), 'proposal_followup 03-03 overdue {2}', 'AC-4a: a due plan step stays while more time is asked for');

-- ── 6. Check back (AC-5) ──────────────────────────────────────────────────────────────
select _al_lead('b1', '2027-02-01', null, '{"stage": "lost", "check_back": "2027-03-15"}');
select _al_is(_al_rows('b1', 8) || ' | ' || _al_rows('b1', 9) || ' | ' || _al_rows('b1', 16), '- | check_back 03-15 week | check_back 03-15 overdue',
              'AC-5: a lost lead with a check-back date shows, from 6 days ahead');
savepoint s;
update public.leads set stage = 'in_discussion', next_followup = '2027-04-20', created_at = '2027-03-10' where id = _al_l('b1');
select _al_act('b1', 'call', 'reached', '2027-03-15');
select _al_is(_al_rows('b1', 16), '-', 'AC-5: reopening the lead clears it');
rollback to savepoint s;

-- ── 7. Late (AC-10), keys, order of facts and drift again on the stopped clock ────────
create function public._al_late(p text, p_day int) returns text language plpgsql as $$
begin
  perform set_config('al.today', (date '2027-02-28' + p_day)::text, false);
  return (select string_agg(escalated::text, ',') from public.action_items where lead_id = public._al_l(p));
end $$;
select _al_lead('e1', '2027-02-25', '2027-03-03');
select _al_act('e1', 'call', 'reached', '2027-02-25');
select _al_is(concat_ws('|', _al_late('e1', 3), _al_late('e1', 6), _al_late('e1', 7), _al_late('e1', 8)), 'false|false|false|true',
              'AC-10: due on a Wednesday, it is late on Monday: three working days have to pass, and Sunday is not one');
insert into public.holidays (day, name) values ('2027-03-05', 'E2E Actions Holiday');
select _al_is(concat_ws('|', _al_late('e1', 8), _al_late('e1', 9)), 'false|true', 'AC-10: a holiday gives one more day');
create function public._al_drift_days() returns text language plpgsql as $$
declare r text; bad text := '';
begin
  for d in 1..40 loop
    perform set_config('al.today', (date '2027-02-28' + d)::text, false);
    r := public._al_drift();
    if r <> 'flag: sent: expired: late: twice:' then bad := bad || d || ' ' || r || '; '; end if;
  end loop;
  return bad;
end $$;
select _al_is(_al_drift_days(), '', 'AC-8, AC-9, AC-10: on each of 40 days in a row, nothing differs from the existing views and no key repeats');
delete from public.holidays where day = '2027-03-05';

-- ── 8. Counts per owner, and what a row carries ───────────────────────────────────────
select set_config('al.today', '2027-03-09', false);
select _al_is((select string_agg(owner_id::text || ':' || overdue || '/' || today || '/' || week || '/' || escalated || '/' || oldest_due_on, ' ' order by owner_id) from public.action_summary),
              (select string_agg(x, ' ' order by o) from (select owner_id as o, owner_id::text || ':' || count(*) filter (where due_on < '2027-03-09') || '/' || count(*) filter (where due_on = '2027-03-09')
                        || '/' || count(*) filter (where due_on > '2027-03-09') || '/' || count(*) filter (where escalated) || '/' || min(due_on) as x
                        from public.action_items group by owner_id) q), 'AC-12, AC-15: the counts per owner add up to the rows');
update public.leads set owner_id = _al_u('disabled'), location_ids = array[(select id from public.locations where code = 'ALX1')] where id = _al_l('e1');
select _al_is((select concat_ws('|', owner_name, owner_active, lead_ref = (select ref from public.leads where id = _al_l('e1')), lead_contact_name, lead_company, cardinality(location_ids), proposal_id is null)
                 from public.action_items where lead_id = _al_l('e1')), 'E2E Actions Disabled|f|t|E2E Actions e1|E2E Actions Co|1|t',
              'AC-13: a row names its lead and owner, and says when the owner is no longer active');
select _al_is((select string_agg(column_name::text, ',' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'action_items'),
              'key,rule,due_on,bucket,escalated,lead_id,lead_ref,lead_contact_name,lead_company,location_ids,owner_id,owner_name,owner_active,proposal_id,proposal_ref,version_no,step_days,valid_until,customer_id,customer_name,item,n_items',
              'privacy: a row carries no phone, email or notes');

-- ── 9. Who sees what (AC-11) ──────────────────────────────────────────────────────────
create function public._al_seen() returns text language sql stable as $$
  select concat_ws('/', (select count(*) from public.action_items), (select count(*) from public.action_summary), (select count(*) from public.lead_first_contact)) $$;
grant execute on function public._al_seen() to authenticated;
select set_config('al.all', _al_seen(), false);
select _as('al-one@example.test', 'aal2');
set role authenticated;
select set_config('al.got', _al_seen(), false);
reset role;
select _al_is(current_setting('al.got'), current_setting('al.all'), 'AC-11: staff read every row, their own and others''');
select _as('al-super@example.test', 'aal2');
set role authenticated;
select set_config('al.got', _al_seen(), false);
reset role;
select _al_is(current_setting('al.got'), current_setting('al.all'), 'AC-11: a super admin reads every row');
create function public._al_none(p_email text, p_level text, p_label text) returns void language plpgsql as $$
begin
  perform public._as(p_email, p_level);
  set local role authenticated;
  perform set_config('al.got', public._al_seen(), false);
  reset role;
  perform public._al_is(current_setting('al.got'), '0/0/0', p_label);
end $$;
select _al_none('al-landlord@example.test', 'aal2', 'AC-11: a landlord reads none');
select _al_none('al-disabled@example.test', 'aal2', 'AC-11: disabled staff read none, though they own a lead');
select _al_none('al-unknown@example.test', 'aal2', 'AC-11: a sign-in with no staff account reads none');
select _al_none('al-one@example.test', 'aal1', 'AC-11: staff before the authenticator step read none');
select _al_is((select string_agg(distinct coalesce(array_to_string(reloptions, ','), 'none'), ';') from pg_class where relname in ('action_items', 'action_summary', 'lead_first_contact')),
              'security_invoker=true', 'AC-11: the three views run with the reader''s own access rules');
select _al_is((select string_agg(r || ' ' || f || ' ' || case when has_function_privilege(r, f, 'execute') then 't' else 'f' end, ', ' order by f, r)
                 from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['public.first_contact_by_location(int)', 'public.set_lead_check_back(uuid,date,text)']) f),
              'anon public.first_contact_by_location(int) f, authenticated public.first_contact_by_location(int) t, service_role public.first_contact_by_location(int) f, '
              || 'anon public.set_lead_check_back(uuid,date,text) f, authenticated public.set_lead_check_back(uuid,date,text) t, service_role public.set_lead_check_back(uuid,date,text) f',
              'AC-11: only signed-in users may call the two functions');

-- ── 10. The working-day cap (AC-20) ───────────────────────────────────────────────────
set local statement_timeout = '5s';
select _t(add_working_days('2027-03-01', 2000000000) = add_working_days('2027-03-01', 3660), 'AC-20: more than 3,660 days counts as 3,660');
set local statement_timeout = 0;
select _t(add_working_days('2027-03-01', 3659) < add_working_days('2027-03-01', 3660) and working_days_between('2027-03-01', add_working_days('2027-03-01', 300)) = 300
          and add_working_days('2027-03-06', 1) = '2027-03-08' and add_working_days('2027-03-07', 0) = '2027-03-07', 'AC-20: results up to the cap are unchanged');

-- ── 11. Changing a check-back date (AC-17) ────────────────────────────────────────────
select set_config('al.today', '2027-03-15', false);
create function public._al_refused(p_who text, p_lead text, p_date date, p_note text) returns text language plpgsql as $$
begin
  perform public._as('al-' || p_who || '@example.test', 'aal2');
  set local role authenticated;
  perform public.set_lead_check_back(public._al_l(p_lead), p_date, p_note);
  reset role;
  return 'allowed';
exception when others then return sqlerrm;
end $$;
grant execute on function public._al_l(text) to authenticated;
select _al_is(_al_refused('landlord', 'b1', '2027-04-01', 'Not ready yet'), 'Only the Pulsebay team can change leads.', 'AC-17: a landlord is refused');
select _al_is(_al_refused('disabled', 'b1', '2027-04-01', 'Not ready yet'), 'Only the Pulsebay team can change leads.', 'AC-17: disabled staff are refused');
select _al_is(_al_refused('one', 'u1', '2027-04-01', 'Not ready yet'), 'Only a lost lead has a check-back date.', 'AC-17: a lead that is not lost is refused');
select _al_is(_al_refused('one', 'nobody', '2027-04-01', 'Not ready yet'), 'Only a lost lead has a check-back date.', 'AC-17: a lead that does not exist is refused');
select _al_is(_al_refused('one', 'b1', '2027-03-15', 'Not ready yet') || _al_refused('one', 'b1', '2027-03-01', 'Not ready yet'),
              repeat('The check-back date must be in the future.', 2), 'AC-17: today and a past date are refused');
select _al_is(_al_refused('one', 'b1', '2027-04-01', ' ab ') || _al_refused('one', 'b1', '2027-04-01', null) || _al_refused('one', 'b1', '2027-04-01', repeat('x', 1001)),
              repeat('Say what happened, in 3 to 1,000 characters.', 3), 'AC-17: the note is required, 3 to 1,000 characters');
select _al_is(_al_refused('one', 'f6', null, 'Not ready yet'), 'That is already the check-back date.', 'AC-17: an unchanged date is refused');
select _al_is((select check_back_on::text from public.leads where id = _al_l('b1')), '2027-03-15', 'AC-17: the refusals changed nothing');
select set_config('al.got', _al_refused('one', 'b1', '2027-04-01', '  Budget moved to April  '), false);
select _al_is(current_setting('al.got') || '|' || _al_rows('b1', 15) || '|' || (select check_back_on from public.leads where id = _al_l('b1'))
              || '|' || (select kind || ':' || note || ':' || (by_user = _al_u('one')) from public.lead_activities where lead_id = _al_l('b1') order by at desc limit 1),
              'allowed|-|2027-04-01|update:Check back on 1 Apr 2027: Budget moved to April:true', 'AC-17: a new date moves the row and is kept in the history with who did it');
select set_config('al.got', _al_refused('one', 'b1', null, 'They signed elsewhere'), false);
select _al_is(current_setting('al.got') || '|' || coalesce((select check_back_on::text from public.leads where id = _al_l('b1')), 'none')
              || '|' || (select count(*) from public.lead_activities where lead_id = _al_l('b1') and note = 'Check-back removed: They signed elsewhere'),
              'allowed|none|1', 'AC-17: the date can be removed, and history says so');

-- ── 12. First contact by location (AC-16) ─────────────────────────────────────────────
-- Eight leads in May 2027, worked out by hand on Monday 10 May. Everything else is older than 30 days by then.
select _al_lead('r1', '2027-05-03', '2027-06-30', '{"locs": ["ALX1"]}');           -- Mon; due 4
select _al_act('r1', 'call', 'no_answer', '2027-05-03', '12:00');                   -- in time, 2 h
select _al_lead('r2', '2027-05-03', '2027-06-30', '{"locs": ["ALX1", "ALX2"]}');
select _al_act('r2', 'email', null, '2027-05-04', '20:00');                         -- in time on the due day, 34 h
select _al_lead('r3', '2027-05-03', '2027-06-30', '{"locs": ["ALX1"]}');
select _al_act('r3', 'call', 'reached', '2027-05-06', '10:00');                     -- late, 72 h
select _al_lead('r4', '2027-05-05', '2027-06-30', '{"locs": ["ALX2"]}');            -- missed
select _al_lead('r5', '2027-05-08', '2027-06-30', '{"locs": ["ALX2"]}');            -- Sat; due Mon 10: waiting
select _al_lead('r6', '2027-05-04', '2027-06-30');                                  -- no location
select _al_prop('r6', 1, '2027-05-04', '2027-05-31');                               -- in time by a sent proposal, 2 h
select _al_lead('r7', '2027-05-04', null, '{"stage": "lost", "locs": ["ALX1"]}');   -- closed, never contacted: not counted
select _al_lead('r8', '2027-04-10', '2027-06-30', '{"locs": ["ALX1"]}');            -- 30 days ago: outside
select set_config('al.today', '2027-05-10', false);
select _al_is((select string_agg(right(lead_contact_name, 2) || ' ' || state || ' ' || to_char(due_on, 'MM-DD'), ', ' order by lead_contact_name)
                 from public.lead_first_contact where lead_contact_name like 'E2E Actions r_'),
              'r1 in_time 05-04, r2 in_time 05-04, r3 late 05-04, r4 missed 05-06, r5 pending 05-10, r6 in_time 05-05, r7 closed 05-05, r8 missed 04-12',
              'AC-16: each lead''s first contact is in time, late, missed, waiting or closed');
create function public._al_report(p_who text, p_days int) returns text language plpgsql as $$
declare r text;
begin
  perform public._as('al-' || p_who || '@example.test', 'aal2');
  set local role authenticated;
  select string_agg(concat_ws(' ', case when f.is_total then 'all' else coalesce(l.code, 'none') end, f.in_time, f.late, f.missed, f.pending, coalesce(f.median_hours::text, '-')), ', '
                    order by f.is_total desc, l.code nulls last) into r
    from public.first_contact_by_location(p_days) f left join public.locations l on l.id = f.location_id;
  reset role;
  return r;
exception when others then return sqlerrm;
end $$;
select _al_is(_al_report('super', 30), 'all 3 1 1 1 18.0, ALX1 2 1 0 0 34.0, ALX2 1 0 1 1 34.0, none 1 0 0 0 2.0',
              'AC-16: a total and one line per location; two locations count in both and once in the total');
select _al_is(_al_report('super', 31), 'all 3 1 2 1 18.0, ALX1 2 1 1 0 34.0, ALX2 1 0 1 1 34.0, none 1 0 0 0 2.0', 'AC-16: the window counts back from today');
select _al_is(_al_report('one', 30) || '|' || _al_report('landlord', 30), 'Only a super admin can see this.|Only a super admin can see this.', 'AC-11: the report refuses staff and landlords');

-- ── 13. The plan: each large table is read once per statement, not once per lead ──────
select set_config('al.today', '2027-03-09', false);
insert into public.leads (contact_name, email, source, owner_id, next_followup, created_at)
select 'E2E Actions Bulk ' || g, 'al-bulk-' || g || '@example.test', 'website', case when g % 2 = 0 then _al_u('one') else _al_u('two') end,
       date '2027-03-01' + g % 20, timestamptz '2027-01-01 10:00+05:30' + (g % 60) * interval '1 day'
  from generate_series(1, 2000) g;
insert into public.lead_activities (lead_id, kind, outcome, note, at)
select id, 'call', 'no_answer', 'E2E Actions bulk', created_at + interval '1 hour' from public.leads where email like 'al-bulk-%';
analyze public.leads, public.lead_activities;
select _as('al-one@example.test', 'aal2');
set role authenticated;
do $$ declare j json; begin
  execute 'explain (analyze, format json) select * from public.action_items where owner_id = ''' || public._al_u('one') || ''' and bucket = ''overdue'' order by due_on, key limit 50' into j;
  perform set_config('al.plan', j::text, false);
end $$;
reset role;
with recursive n(node, in_sub) as (
  select current_setting('al.plan')::jsonb -> 0 -> 'Plan', false
  union all
  select c, n.in_sub or c ->> 'Parent Relationship' = 'SubPlan' from n cross join lateral jsonb_array_elements(coalesce(n.node -> 'Plans', '[]')) c),
s as (select string_agg((node ->> 'Relation Name') || ' x' || (node ->> 'Actual Loops'), ', ') filter (where (node ->> 'Actual Loops')::int > 1) as again, count(*) as scans
        from n where node ->> 'Node Type' = 'Seq Scan' and node ->> 'Relation Name' in ('leads', 'lead_activities', 'approval_requests'))
select _al_is((select concat_ws('|', again, scans > 0) from s) || '|' || (current_setting('al.plan')::jsonb -> 0 -> 'Plan' ->> 'Actual Rows'), 't|50',
              'plan: with 2,000 more leads, no full read of leads, history or requests repeats per lead');

select set_config('request.jwt.claims', '', false);
rollback;
