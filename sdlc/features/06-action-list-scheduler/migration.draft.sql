-- DRAFT for spec.md (06a), not a migration yet. At build it becomes supabase/migrations/<date>000011_action_list.sql.
-- Pulsebay Command Centre, release 1a: the staff action list (PRD 6.1, 7.5, 11.1)
--   * action_items: every timed rule as one live view, worked out from leads, attempts, proposals and extensions
--   * action_summary: counts per owner; lead_first_contact and first_contact_by_location: the first-contact figure
--   * set_lead_check_back: a new check-back date, or none, for a lost lead
--   * add_working_days: capped at 3,660 working days (known debt from 04)
-- No table, no stored item, no scheduled job. One transaction, safe to run twice.

begin;

-- As migration 3, plus the cap
create or replace function public.add_working_days(p_from date, p_days int) returns date
language plpgsql stable security definer set search_path = public as $$
declare d date := p_from; n int := 0;
begin
  if p_days <= 0 then return p_from; end if;
  while n < least(p_days, 3660) loop
    d := d + 1;
    if public.is_working_day(d) then n := n + 1; end if;
  end loop;
  return d;
end $$;
drop view if exists public.action_summary;
drop view if exists public.action_items;
drop function if exists public.first_contact_by_location(int);
drop view if exists public.lead_first_contact;

-- When each lead was first contacted, against its due date. A logged attempt or a proposal marked sent counts.
create view public.lead_first_contact with (security_invoker = true) as
with l as materialized (
  select x.id, x.ref, x.contact_name, x.company, x.owner_id, x.location_ids, x.created_at,
         (x.created_at at time zone 'Asia/Kolkata')::date as created_on, public.is_open_stage(x.stage) as is_open
    from public.leads x),
due as materialized (
  select d.created_on, public.add_working_days(d.created_on, (select public.setting_int('first_contact_working_days', 1))) as due_on
    from (select distinct created_on from l) d),
att as (
  select c.lead_id, min(c.at) as first_contact_at
    from (select a.lead_id, a.at from public.lead_activities a where a.kind in ('call', 'whatsapp', 'email', 'meeting', 'site_visit')
          union all
          select p.lead_id, v.sent_at from public.proposal_versions v join public.proposals p on p.id = v.proposal_id
           where v.sent_at is not null) c
   group by c.lead_id)
select l.id as lead_id, l.ref as lead_ref, l.contact_name as lead_contact_name, l.company as lead_company, l.owner_id,
       l.location_ids, l.created_at, l.created_on, due.due_on, att.first_contact_at,
       case when (att.first_contact_at at time zone 'Asia/Kolkata')::date <= due.due_on then 'in_time'
            when att.first_contact_at is not null then 'late'
            when not l.is_open then 'closed'
            when due.due_on < (select public.today_ist()) then 'missed'
            else 'pending' end as state
  from l join due using (created_on) left join att on att.lead_id = l.id;

-- One row per open action, due up to 6 days ahead. A row goes when its cause goes, so nothing is ever ticked off.
-- The close-or-extend and proposal-status rules repeat lead_overview's and proposal_version_overview's, because no view
-- may be built on another feature's view (architecture.md); action-list.sql compares them on every run.
create view public.action_items with (security_invoker = true) as
with cfg as materialized (
  select public.today_ist() as today,
         public.setting_int('first_contact_working_days', 1) as fc_days,
         public.setting_int('close_or_extend_attempts', 4) as ce_attempts,
         public.setting_int('close_or_extend_silent_days', 30) as ce_silent,
         (select g.d::date from generate_series(public.today_ist()::timestamp, public.today_ist()::timestamp - interval '400 days', interval '-1 day') g(d)
           where public.is_working_day(g.d::date) order by g.d desc
          offset public.setting_int('escalation_working_days', 3) limit 1) as escalate_before),
act as materialized (
  select a.lead_id,
         (max(a.at) at time zone 'Asia/Kolkata')::date as last_attempt_on,
         max(a.at) filter (where a.outcome in ('reached', 'replied') or a.kind in ('meeting', 'site_visit')) as last_reply_at
    from public.lead_activities a
   where a.kind in ('call', 'whatsapp', 'email', 'meeting', 'site_visit') or a.outcome in ('reached', 'replied')
   group by a.lead_id),
ext as materialized (
  select r.lead_id,
         max(r.extend_until) filter (where r.decision = 'approved') as extended_until,
         max(r.decided_at)   filter (where r.decision = 'approved') as extended_at,
         bool_or(r.decision is null) as waiting
    from public.approval_requests r where r.type = 'lead_extension' group by r.lead_id),
ol as materialized (
  select l.id, l.next_followup, l.created_at, (l.created_at at time zone 'Asia/Kolkata')::date as created_on,
         act.last_attempt_on, act.last_reply_at,
         exists (select 1 from public.proposals p join public.proposal_versions v on v.proposal_id = p.id
                  where p.lead_id = l.id and v.sent_at is not null) as has_sent
    from public.leads l left join act on act.lead_id = l.id
   where l.stage in ('new', 'requirement_understood', 'proposal_sent', 'in_discussion')),
fc_due as materialized (
  select d.created_on, public.add_working_days(d.created_on, (select fc_days from cfg)) as due_on
    from (select distinct created_on from ol where last_attempt_on is null and not has_sent) d),
-- 1. First contact: no attempt and nothing sent; due the setting's working days after the lead was added
first_contact as (
  select ol.id as lead_id, fc_due.due_on from ol join fc_due using (created_on) where ol.last_attempt_on is null and not ol.has_sent),
-- The latest sent version of each proposal, still without an outcome
sent as materialized (
  select v.proposal_id, p.ref, p.lead_id, v.version_no, v.sent_on, v.valid_until, v.followup_days, ol.last_attempt_on
    from public.proposal_versions v
    join public.proposals p on p.id = v.proposal_id
    join ol on ol.id = p.lead_id
   where v.sent_at is not null and v.outcome is null and v.discarded_at is null
     and not exists (select 1 from public.proposal_versions x
                      where x.proposal_id = v.proposal_id and x.sent_at is not null and x.version_no > v.version_no)),
-- 2. Proposal plan: the earliest step with no attempt on or after its day; missed steps share that one row
steps as (
  select s.proposal_id, s.ref, s.lead_id, s.version_no, s.valid_until,
         min(s.sent_on + d) as due_on,
         coalesce(array_agg(d order by d) filter (where s.sent_on + d <= cfg.today), array[min(d)]) as step_days
    from sent s cross join cfg cross join lateral unnest(s.followup_days) d
   where s.valid_until >= cfg.today and s.sent_on + d <= s.valid_until
     and (s.last_attempt_on is null or s.last_attempt_on < s.sent_on + d)
   group by s.proposal_id, s.ref, s.lead_id, s.version_no, s.valid_until),
contact as (
  select lead_id, min(due_on) as due_on from (select lead_id, due_on from first_contact union all select lead_id, due_on from steps) c group by lead_id),
-- 3. Close or extend, dated from the day the flag went up; left out while a request for more time waits.
-- Only this row is left out: the lead's follow-ups and plan steps still show (AC-4a)
flagged as (
  select ol.id as lead_id,
         greatest(least(n.at_on, (coalesce(ol.last_reply_at, ol.created_at) at time zone 'Asia/Kolkata')::date + cfg.ce_silent), ext.extended_until + 1) as due_on
    from ol cross join cfg left join ext on ext.lead_id = ol.id
    left join lateral (select (u.at at time zone 'Asia/Kolkata')::date as at_on from public.lead_activities u
                        where u.lead_id = ol.id and u.kind in ('call', 'whatsapp', 'email')
                          and u.outcome is distinct from 'reached' and u.outcome is distinct from 'replied'
                          and u.at > coalesce(greatest(ol.last_reply_at, ext.extended_at), '-infinity'::timestamptz)
                        order by u.at offset (select ce_attempts - 1 from cfg) limit 1) n on true
   where not coalesce(ext.waiting, false)),
i as (
  select 'first_contact' as rule, lead_id, null::uuid as proposal_id, null::text as proposal_ref, null::int as version_no, due_on, null::int[] as step_days, null::date as valid_until from first_contact
  union all
  select 'proposal_followup', lead_id, proposal_id, ref, version_no, due_on, step_days, valid_until from steps
  union all
  select 'proposal_expired', lead_id, proposal_id, ref, version_no, valid_until + 1, null, valid_until from sent
   where last_attempt_on is null or last_attempt_on <= valid_until
  union all
  select 'close_or_extend', lead_id, null, null, null, due_on, null, null from flagged cross join cfg where due_on <= cfg.today
  union all
  select 'check_back', l.id, null, null, null, l.check_back_on, null, null from public.leads l where l.stage = 'lost' and l.check_back_on is not null
  union all
  -- the ordinary follow-up gives way to a first contact or plan step that is due by then
  select 'follow_up', ol.id, null, null, null, ol.next_followup, null, null
    from ol cross join cfg left join contact c on c.lead_id = ol.id
   where c.due_on is null or c.due_on > greatest(ol.next_followup, cfg.today))
select i.rule || ':' || coalesce(i.proposal_id || '/' || i.version_no, i.lead_id::text) || ':' || i.due_on as key,
       i.rule, i.due_on,
       case when i.due_on < cfg.today then 'overdue' when i.due_on = cfg.today then 'today' else 'week' end as bucket,
       coalesce(i.due_on < cfg.escalate_before, false) as escalated,
       i.lead_id, l.ref as lead_ref, l.contact_name as lead_contact_name, l.company as lead_company, l.location_ids,
       l.owner_id, coalesce(nullif(s.full_name, ''), s.email) as owner_name, s.status = 'active' as owner_active,
       i.proposal_id, i.proposal_ref, i.version_no, i.step_days, i.valid_until
  from i cross join cfg join public.leads l on l.id = i.lead_id join public.staff_users s on s.user_id = l.owner_id
 where i.due_on <= cfg.today + 6;

-- Counts per owner: the tabs, the Home count and "Overdue by owner"
create view public.action_summary with (security_invoker = true) as
select owner_id, owner_name, owner_active,
       count(*) filter (where bucket = 'overdue') as overdue, count(*) filter (where bucket = 'today') as today,
       count(*) filter (where bucket = 'week') as week, count(*) filter (where escalated) as escalated,
       min(due_on) as oldest_due_on
  from public.action_items group by owner_id, owner_name, owner_active;

-- Super admins: leads added in the last p_days days, one total row and one row per location
-- (a lead with two locations counts in both; no location gives a null location_id)
create function public.first_contact_by_location(p_days int)
returns table (is_total boolean, location_id uuid, in_time bigint, late bigint, missed bigint, pending bigint, median_hours numeric)
language plpgsql stable set search_path = public as $$
begin
  perform require(public.is_super(), 'Only a super admin can see this.');
  return query
  select x.total, x.loc, count(*) filter (where f.state = 'in_time'), count(*) filter (where f.state = 'late'),
         count(*) filter (where f.state = 'missed'), count(*) filter (where f.state = 'pending'),
         round((percentile_cont(0.5) within group (order by extract(epoch from f.first_contact_at - f.created_at) / 3600)
                filter (where f.first_contact_at is not null))::numeric, 1)
    from lead_first_contact f
    cross join lateral (select true, null::uuid
                        union all
                        select false, u from unnest(case when cardinality(f.location_ids) = 0 then array[null::uuid] else f.location_ids end) u) x(total, loc)
   where f.state <> 'closed' and f.created_on > public.today_ist() - least(greatest(p_days, 1), 366)
   group by x.total, x.loc;
end $$;

-- A lost lead whose check-back came round but who still isn't ready: a new date, or none
create or replace function public.set_lead_check_back(p_lead uuid, p_date date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare cur leads;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change leads.');
  select * into cur from leads where id = p_lead for update;
  perform require(found and cur.stage = 'lost', 'Only a lost lead has a check-back date.');
  perform require(p_date is null or p_date > public.today_ist(), 'The check-back date must be in the future.');
  perform require(length(trim(coalesce(p_note, ''))) between 3 and 1000, 'Say what happened, in 3 to 1,000 characters.');
  perform require(p_date is distinct from cur.check_back_on, 'That is already the check-back date.');
  update leads set check_back_on = p_date, updated_at = now() where id = p_lead;
  perform lead_note(p_lead, case when p_date is null then 'Check-back removed: ' else 'Check back on ' || ist_date_text(p_date) || ': ' end || trim(p_note));
end $$;
-- ── Access: staff read through RLS on the tables beneath; nothing for anon or service_role ──
revoke all on public.action_items, public.action_summary, public.lead_first_contact from anon, authenticated, service_role;
grant select on public.action_items, public.action_summary, public.lead_first_contact to authenticated;
revoke all on function public.first_contact_by_location(int), public.set_lead_check_back(uuid, date, text) from public, anon, service_role;
grant execute on function public.first_contact_by_location(int), public.set_lead_check_back(uuid, date, text) to authenticated;
commit;
