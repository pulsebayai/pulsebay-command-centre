-- Pulsebay Command Centre — 04: approvals queue
--   * One approval request record for every type (PRD v1.2 ApprovalRequest): lead extensions now;
--     price exception, deposit change and notice period are defined here and wired to proposal versions in 05
--   * Requests are never edited or deleted. A guard trigger lets the decision and the void each be written
--     once; the audit log keeps every change with its reason (pb.reason)
--   * Super admins decide, never their own request, with a reason and a fresh authenticator code;
--     the first decision wins
--   * lead_overview: an approved extension clears "Close or extend" until its end date (same columns);
--     lead_extension_state holds each lead's extension facts
--   * A lead marked won or lost closes its waiting requests as "no longer needed"
-- Staff and super admins read requests; landlords never do. Writes only through the functions below.
-- Refusals the screens tell apart carry a code in the error hint (spec 04, API / interfaces).
-- Runs in one transaction and is safe to run twice.

begin;

-- ════════════════════════════════════════════════════════════════════════
-- Table
-- ════════════════════════════════════════════════════════════════════════
create sequence if not exists public.approval_ref_seq;

create table if not exists public.approval_requests (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique default ('AP-' || lpad(nextval('public.approval_ref_seq')::text, 5, '0')),
  type            text not null,
  lead_id         uuid references public.leads on delete restrict,
  target_type     text not null,
  target_id       uuid not null,
  target_version  int,
  extend_until    date,                              -- lead_extension: not flagged up to and including this India date
  terms           jsonb not null default '{}',       -- approved amounts (paise, months); '{}' for an extension
  reason          text not null,
  requested_by    uuid not null references public.staff_users on delete restrict,
  requested_at    timestamptz not null default now(),
  decision        text,                              -- null = waiting
  decision_reason text,
  decided_by      uuid references public.staff_users on delete restrict,
  decided_at      timestamptz,
  voided_at       timestamptz,                       -- an approval that no longer counts (05: the version changed)
  void_reason     text,
  constraint approval_type_known check (type in ('lead_extension', 'price_exception', 'deposit_change', 'notice_change')),
  constraint approval_target_known check (target_type in ('lead', 'proposal_version')),
  constraint approval_reason_given check (length(trim(reason)) between 3 and 1000),
  constraint approval_extension_shape check (type <> 'lead_extension' or (
    target_type = 'lead' and lead_id is not null and target_id = lead_id and target_version is null
    and extend_until is not null and terms = '{}'::jsonb)),
  constraint approval_commercial_shape check (type = 'lead_extension' or (
    target_type = 'proposal_version' and target_version >= 1 and extend_until is null
    and jsonb_typeof(terms) = 'object'
    and terms ? (case type when 'price_exception' then 'lines' when 'deposit_change' then 'deposit' else 'notice' end))),
  constraint approval_decision_known check (decision is null or decision in ('approved', 'rejected', 'withdrawn', 'no_longer_needed')),
  constraint approval_decision_complete check (
    (decision is null and decision_reason is null and decided_by is null and decided_at is null) or
    (decision is not null and decided_at is not null and length(trim(coalesce(decision_reason, ''))) between 3 and 1000
     and (decided_by is not null or decision = 'no_longer_needed'))),
  constraint approval_not_self_decided check (decision is null or decision not in ('approved', 'rejected') or decided_by <> requested_by),
  constraint approval_void_shape check ((voided_at is null and void_reason is null) or
    (decision = 'approved' and type <> 'lead_extension' and length(trim(coalesce(void_reason, ''))) between 3 and 1000))
);

-- One waiting extension per lead; one waiting and one live approval per commercial target version
create unique index if not exists approval_requests_one_waiting_extension on public.approval_requests (lead_id)
  where type = 'lead_extension' and decision is null;
create unique index if not exists approval_requests_one_waiting_per_version on public.approval_requests (target_type, target_id, target_version)
  where type <> 'lead_extension' and decision is null;
create unique index if not exists approval_requests_one_live_per_version on public.approval_requests (target_type, target_id, target_version)
  where type <> 'lead_extension' and decision = 'approved' and voided_at is null;
create index if not exists approval_requests_lead_idx on public.approval_requests (lead_id, requested_at desc);
create index if not exists approval_requests_waiting_idx on public.approval_requests (requested_at) where decision is null;
create index if not exists approval_requests_requester_idx on public.approval_requests (requested_by, requested_at desc);

-- A request is a record: request fields never change; the decision and the void are each written once
create or replace function public.approval_request_guard() returns trigger
language plpgsql as $$
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Approval requests are kept. Withdraw a waiting request instead.' using errcode = '42501';
  end if;
  if (to_jsonb(new) - array['decision', 'decision_reason', 'decided_by', 'decided_at', 'voided_at', 'void_reason'])
     is distinct from (to_jsonb(old) - array['decision', 'decision_reason', 'decided_by', 'decided_at', 'voided_at', 'void_reason']) then
    raise exception 'A request can''t be changed after it is sent. Withdraw it and send a new one.' using errcode = '42501';
  end if;
  if old.decision is not null and (new.decision, new.decision_reason, new.decided_by, new.decided_at)
       is distinct from (old.decision, old.decision_reason, old.decided_by, old.decided_at) then
    raise exception 'This request was already decided. Decisions can''t be changed.' using errcode = '42501';
  end if;
  if old.decision is null and new.voided_at is not null then
    raise exception 'Only an approved request can be cancelled.' using errcode = '42501';
  end if;
  if old.voided_at is not null and (new.voided_at, new.void_reason) is distinct from (old.voided_at, old.void_reason) then
    raise exception 'This approval was already cancelled.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists approval_requests_guard on public.approval_requests;
create trigger approval_requests_guard before update or delete on public.approval_requests
  for each row execute function public.approval_request_guard();
drop trigger if exists approval_requests_no_truncate on public.approval_requests;
create trigger approval_requests_no_truncate before truncate on public.approval_requests
  for each statement execute function public.approval_request_guard();
drop trigger if exists approval_requests_audit on public.approval_requests;
create trigger approval_requests_audit after insert or update or delete on public.approval_requests
  for each row execute function public.audit_row('id');

-- ════════════════════════════════════════════════════════════════════════
-- Helpers
-- ════════════════════════════════════════════════════════════════════════
-- Refuse with a readable message and a code the screens can tell apart (PostgREST passes the hint)
create or replace function public.refuse(p_code text, p_msg text) returns void
language plpgsql as $$ begin
  raise exception '%', p_msg using errcode = '42501', hint = p_code;
end $$;

create or replace function public.approval_type_label(p text) returns text
language sql immutable as $$
  select case p when 'lead_extension' then 'Lead extension' when 'price_exception' then 'Price exception'
                when 'deposit_change' then 'Deposit change' when 'notice_change' then 'Notice period' else p end
$$;

-- A person as the screens show them: full name, else email
create or replace function public.staff_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(full_name, ''), email) from staff_users where user_id = p_user
$$;

-- The active super admins other than p_user, joined with "or" ("Sankar or Raja")
create or replace function public.other_super_admins(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(string_agg(coalesce(nullif(full_name, ''), email), ' or ' order by coalesce(nullif(full_name, ''), email)),
                  'the other super admin')
    from staff_users where role = 'super_admin' and status = 'active' and user_id is distinct from p_user
$$;

-- India date and time as the screens print them: "2 Jan 2027", "3 Dec 2026, 4:10 pm"
create or replace function public.ist_date_text(p date) returns text
language sql immutable as $$ select to_char(p, 'FMDD Mon YYYY') $$;
create or replace function public.ist_time_text(p timestamptz) returns text
language sql stable as $$ select to_char(p at time zone 'Asia/Kolkata', 'FMDD Mon YYYY, FMHH12:MI am') $$;

-- A JSON number as numeric, else null (never raises)
create or replace function public.json_num(p jsonb) returns numeric
language sql immutable as $$ select case when jsonb_typeof(p) = 'number' then (p #>> '{}')::numeric end $$;

-- Working days after p_from, up to and including p_to (Sundays and holidays skipped; PRD 7.5).
-- Counts at most 3,660 days (about ten years) after p_from, so no caller can make it walk a huge range.
-- Not security definer: is_working_day reads the holidays, and the views call it as the reader.
create or replace function public.working_days_between(p_from date, p_to date) returns int
language sql stable set search_path = public as $$
  select count(*)::int from generate_series(1, least(greatest(p_to - p_from, 0), 3660)) i where public.is_working_day(p_from + i)
$$;

-- A request that is no longer waiting can't be acted on; say who acted, when and why
create or replace function public.refuse_if_decided(r public.approval_requests, p_action text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if r.decision is null then return; end if;
  if r.decision in ('approved', 'rejected') then
    perform refuse('approval_already_decided',
      case p_action when 'withdraw'
        then format('%s already %s this request at %s, so it can''t be withdrawn.',
                    staff_name(r.decided_by), r.decision, ist_time_text(r.decided_at))
        else format('%s already %s this request at %s: "%s". Nothing was changed.',
                    staff_name(r.decided_by), r.decision, ist_time_text(r.decided_at), r.decision_reason) end);
  elsif r.decision = 'withdrawn' then
    perform refuse('approval_already_closed', format('This request was withdrawn by %s at %s. Nothing was changed.',
                                                     staff_name(r.decided_by), ist_time_text(r.decided_at)));
  else
    perform refuse('approval_already_closed', format('This request closed because the lead was %s. Nothing was changed.',
                                                     case r.decision_reason when 'The lead was won' then 'won' else 'lost' end));
  end if;
end $$;

-- The approved amounts for price, deposit and notice requests (05 fills them from the proposal version)
--   {"lines":   [{"service": text, "location": text, "per": text, "period": text, "quantity": int?,
--                 "tariff_paise": int, "requested_paise": int}, …],
--    "deposit": {"tariff_paise": int, "requested_paise": int, "tariff_months": number?, "requested_months": number?},
--    "notice":  {"tariff_months": number, "requested_months": number}}
create or replace function public.check_approval_terms(p_type text, p_terms jsonb) returns void
language plpgsql stable set search_path = public as $$
declare v jsonb;
begin
  perform require(jsonb_typeof(p_terms) = 'object', 'The approval terms are missing.');
  perform require(not exists (select 1 from jsonb_object_keys(p_terms) k where k not in ('lines', 'deposit', 'notice')),
                  'Unknown approval terms.');
  if p_type = 'price_exception' or p_terms ? 'lines' then
    perform require(jsonb_typeof(p_terms -> 'lines') = 'array' and jsonb_array_length(p_terms -> 'lines') between 1 and 50,
                    'List the priced lines (1 to 50).');
    for v in select e from jsonb_array_elements(p_terms -> 'lines') e loop
      perform require(jsonb_typeof(v) = 'object'
                      and length(trim(coalesce(v ->> 'service', ''))) >= 2 and length(trim(coalesce(v ->> 'location', ''))) >= 2
                      and length(trim(coalesce(v ->> 'per', ''))) >= 2 and length(trim(coalesce(v ->> 'period', ''))) >= 2
                      and coalesce(json_num(v -> 'tariff_paise') between 1 and 1e12, false)
                      and json_num(v -> 'tariff_paise') = round(json_num(v -> 'tariff_paise'))
                      and coalesce(json_num(v -> 'requested_paise') between 1 and 1e12, false)
                      and json_num(v -> 'requested_paise') = round(json_num(v -> 'requested_paise'))
                      and (not v ? 'quantity' or (coalesce(json_num(v -> 'quantity') between 1 and 2000, false)
                                                  and json_num(v -> 'quantity') = round(json_num(v -> 'quantity')))),
                      'Each priced line needs the service, location, unit, period, and the tariff and asked prices in whole paise.');
    end loop;
  end if;
  if p_type = 'price_exception' then
    perform require(exists (select 1 from jsonb_array_elements(p_terms -> 'lines') e
                            where json_num(e -> 'requested_paise') < json_num(e -> 'tariff_paise')),
                    'A price exception needs at least one line below the tariff.');
  end if;
  if p_type = 'deposit_change' or p_terms ? 'deposit' then
    v := p_terms -> 'deposit';
    perform require(jsonb_typeof(v) = 'object'
                    and coalesce(json_num(v -> 'tariff_paise') between 0 and 1e12, false)
                    and json_num(v -> 'tariff_paise') = round(json_num(v -> 'tariff_paise'))
                    and coalesce(json_num(v -> 'requested_paise') between 0 and 1e12, false)
                    and json_num(v -> 'requested_paise') = round(json_num(v -> 'requested_paise'))
                    and (not v ? 'tariff_months' or coalesce(json_num(v -> 'tariff_months') between 0 and 24, false))
                    and (not v ? 'requested_months' or coalesce(json_num(v -> 'requested_months') between 0 and 24, false)),
                    'The deposit needs the tariff and asked amounts in whole paise.');
    perform require(json_num(v -> 'requested_paise') <> json_num(v -> 'tariff_paise'),
                    'The asked deposit is the same as the tariff deposit.');
  end if;
  if p_type = 'notice_change' or p_terms ? 'notice' then
    v := p_terms -> 'notice';
    perform require(jsonb_typeof(v) = 'object'
                    and coalesce(json_num(v -> 'tariff_months') between 0 and 24, false)
                    and coalesce(json_num(v -> 'requested_months') between 0 and 24, false),
                    'The notice period needs the tariff and asked months.');
    perform require(json_num(v -> 'requested_months') < json_num(v -> 'tariff_months'),
                    'A notice change must be shorter than the tariff''s notice.');
  end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- What staff see
-- ════════════════════════════════════════════════════════════════════════
-- Each lead with its follow-up and close-or-extend state. Exactly migration 4's columns, names, order and types:
-- only unanswered_attempts and close_or_extend have new expressions. No column may be added here, because
-- re-running migration 4 (every migration runs twice) must still be able to replace this view.
-- The extension columns live in lead_extension_state below.
create or replace view public.lead_overview with (security_invoker = true) as
with act as (
  select a.lead_id,
         max(a.at) filter (where a.kind in ('call', 'whatsapp', 'email', 'meeting', 'site_visit')) as last_attempt_at,
         max(a.at) filter (where a.outcome in ('reached', 'replied') or a.kind in ('meeting', 'site_visit')) as last_reply_at,
         count(*) filter (where a.kind in ('call', 'whatsapp', 'email', 'meeting', 'site_visit')) as attempts
    from public.lead_activities a group by a.lead_id
),
ext as (
  select r.lead_id,
         max(r.extend_until) filter (where r.decision = 'approved') as extended_until,
         max(r.decided_at)   filter (where r.decision = 'approved') as extended_at
    from public.approval_requests r
   where r.type = 'lead_extension'
   group by r.lead_id
)
select l.*,
       s.full_name as owner_name,
       act.last_attempt_at,
       act.last_reply_at,
       coalesce(act.attempts, 0) as attempts,
       (select count(*) from public.lead_activities u
         where u.lead_id = l.id and u.kind in ('call', 'whatsapp', 'email')
           and u.outcome is distinct from 'reached' and u.outcome is distinct from 'replied'
           and u.at > coalesce(greatest(act.last_reply_at, ext.extended_at), '-infinity'::timestamptz)) as unanswered_attempts,
       (public.today_ist() - (coalesce(act.last_reply_at, l.created_at) at time zone 'Asia/Kolkata')::date) as silent_days,
       public.is_open_stage(l.stage) as is_open,
       case when not public.is_open_stage(l.stage) then null
            when l.next_followup < public.today_ist() then 'overdue'
            when l.next_followup = public.today_ist() then 'today'
            else 'later' end as followup_state,
       public.is_open_stage(l.stage)
         and (ext.extended_until is null or ext.extended_until < public.today_ist())
         and ((select count(*) from public.lead_activities u
                where u.lead_id = l.id and u.kind in ('call', 'whatsapp', 'email')
                  and u.outcome is distinct from 'reached' and u.outcome is distinct from 'replied'
                  and u.at > coalesce(greatest(act.last_reply_at, ext.extended_at), '-infinity'::timestamptz))
                >= public.setting_int('close_or_extend_attempts', 4)
              or (public.today_ist() - (coalesce(act.last_reply_at, l.created_at) at time zone 'Asia/Kolkata')::date)
                >= public.setting_int('close_or_extend_silent_days', 30)) as close_or_extend
  from public.leads l
  join public.staff_users s on s.user_id = l.owner_id
  left join act on act.lead_id = l.id
  left join ext on ext.lead_id = l.id;

-- Per lead with any extension request: until when it is extended, how often, and whether a request waits
-- (a lead with no request has no row: read it as not extended, 0 extensions, nothing waiting)
create or replace view public.lead_extension_state with (security_invoker = true) as
select r.lead_id,
       max(r.extend_until) filter (where r.decision = 'approved') as extended_until,
       max(r.decided_at)   filter (where r.decision = 'approved') as extended_at,
       coalesce(max(r.extend_until) filter (where r.decision = 'approved') >= public.today_ist(), false) as extension_active,
       count(*) filter (where r.decision = 'approved') as extension_count,
       bool_or(r.decision is null) as extension_waiting
  from public.approval_requests r
 where r.type = 'lead_extension'
 group by r.lead_id;

-- The queue, history, lead card and Home cards read this
create or replace view public.approval_overview with (security_invoker = true) as
select r.id, r.ref, r.type, r.lead_id, r.target_type, r.target_id, r.target_version, r.extend_until, r.terms,
       r.reason, r.requested_by, r.requested_at, r.decision, r.decision_reason, r.decided_by, r.decided_at,
       r.voided_at, r.void_reason,
       coalesce(nullif(rq.full_name, ''), rq.email) as requester_name,
       coalesce(nullif(dc.full_name, ''), dc.email) as decider_name,
       l.ref as lead_ref, l.contact_name as lead_contact_name, l.company as lead_company, l.stage as lead_stage,
       l.owner_id as lead_owner_id, coalesce(nullif(o.full_name, ''), o.email) as lead_owner_name,
       case when r.decision is null then 'waiting' when r.voided_at is not null then 'voided' else r.decision end as status,
       case when r.decision = 'no_longer_needed'
            then case r.decision_reason when 'The lead was won' then 'won' else 'lost' end end as closed_because,
       w.waiting_working_days,
       coalesce(w.waiting_working_days > public.setting_int('escalation_working_days', 3), false) as overdue,
       case when r.decision is not null
            then public.working_days_between((r.requested_at at time zone 'Asia/Kolkata')::date,
                                             (r.decided_at at time zone 'Asia/Kolkata')::date) end as decision_working_days
  from public.approval_requests r
  join public.staff_users rq on rq.user_id = r.requested_by
  left join public.staff_users dc on dc.user_id = r.decided_by
  left join public.leads l on l.id = r.lead_id
  left join public.staff_users o on o.user_id = l.owner_id
  cross join lateral (select case when r.decision is null
                                  then public.working_days_between((r.requested_at at time zone 'Asia/Kolkata')::date, public.today_ist())
                             end as waiting_working_days) w;

-- ════════════════════════════════════════════════════════════════════════
-- Internal (no browser access): shared insert, 05's check and void
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.insert_approval_request(p_type text, p_lead uuid, p_target_type text, p_target_id uuid,
  p_target_version int, p_extend_until date, p_terms jsonb, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can ask for approval.');
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000, 'Give a reason for the request.');
  if p_type <> 'lead_extension' then perform check_approval_terms(p_type, p_terms); end if;
  perform set_reason(trim(p_reason));
  begin
    insert into approval_requests (type, lead_id, target_type, target_id, target_version, extend_until, terms, reason, requested_by)
    values (p_type, p_lead, p_target_type, p_target_id, p_target_version, p_extend_until, coalesce(p_terms, '{}'),
            trim(p_reason), auth.uid())
    returning id into v_id;
  exception when unique_violation then
    perform refuse('approval_waiting_exists', 'A request for this is already waiting.');
  end;
  perform log_event('APPROVAL_REQUESTED', null, 'approval_request', v_id,
                    jsonb_build_object('type', p_type, 'lead_id', p_lead));
  return v_id;
end $$;

-- 05: "is this version approved?" The live approval's id, or null
create or replace function public.approved_request_for(p_target_type text, p_target_id uuid, p_target_version int) returns uuid
language sql stable security definer set search_path = public as $$
  select id from approval_requests
   where target_type = p_target_type and target_id = p_target_id and target_version = p_target_version
     and type <> 'lead_extension' and decision = 'approved' and voided_at is null
$$;

-- 05: an approval stops counting (for example, its version was replaced)
create or replace function public.void_approval(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests;
begin
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000, 'Give a reason for cancelling the approval.');
  select * into r from approval_requests where id = p_request for update;
  perform require(found, 'Request not found.');
  perform require(r.type <> 'lead_extension', 'An extension can''t be cancelled.');
  perform require(r.decision = 'approved' and r.voided_at is null, 'Only a live approval can be cancelled.');
  perform set_reason(trim(p_reason));
  update approval_requests set voided_at = now(), void_reason = trim(p_reason) where id = p_request;
  perform log_event('APPROVAL_VOIDED', null, 'approval_request', p_request,
                    jsonb_build_object('type', r.type, 'lead_id', r.lead_id));
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Actions
-- ════════════════════════════════════════════════════════════════════════
-- Any Pulsebay staff user or super admin, on any open, flagged lead
create or replace function public.request_lead_extension(p_lead uuid, p_until date, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cur leads; v_days int := public.setting_int('close_or_extend_silent_days', 30); v_who uuid; v_id uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can ask for more time.');
  select * into cur from leads where id = p_lead for update;
  perform require(found, 'Lead not found.');
  if not public.is_open_stage(cur.stage) then
    perform refuse('lead_closed', 'This lead was closed, so it can''t be extended.');
  end if;
  select requested_by into v_who from approval_requests where lead_id = p_lead and type = 'lead_extension' and decision is null;
  if found then
    perform refuse('approval_waiting_exists',
                   staff_name(v_who) || ' already asked for more time on this lead. Withdraw that request first if it needs changing.');
  end if;
  if not coalesce((select close_or_extend from lead_overview where id = p_lead), false) then
    perform refuse('lead_not_flagged', 'This lead isn''t flagged any more, so it doesn''t need more time.');
  end if;
  if p_until is null or p_until <= public.today_ist() or p_until > public.today_ist() + v_days then
    perform refuse('date_out_of_range', 'Pick a date between tomorrow and ' || ist_date_text(public.today_ist() + v_days) || '.');
  end if;
  perform require(length(trim(coalesce(p_reason, ''))) >= 10, 'Add a reason of at least 10 characters to send.');
  v_id := insert_approval_request('lead_extension', p_lead, 'lead', p_lead, null, p_until, '{}', p_reason);
  perform lead_note(p_lead, 'Asked for more time until ' || ist_date_text(p_until) || ': ' || trim(p_reason));
  return v_id;
end $$;

-- Super admins only, never on their own request; a fresh authenticator code; the first decision wins.
-- Locks the lead row before the request, as asking and marking a lead won or lost do, so a decision
-- and a won or lost close never overlap: whichever comes second waits and then sees the first.
create or replace function public.decide_approval(p_request uuid, p_decision text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_lead uuid; v_stage text; v_me text := public.staff_name(auth.uid());
begin
  perform require(public.is_super(), 'Only a super admin can approve or reject requests.');
  if not public.mfa_fresh(10) then
    perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.');
  end if;
  perform require(p_decision in ('approved', 'rejected'), 'Choose approve or reject.');
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000,
                  'Add a reason to ' || case p_decision when 'approved' then 'approve' else 'reject' end || '.');
  select lead_id into v_lead from approval_requests where id = p_request;   -- lead_id never changes (guard)
  perform require(found, 'Request not found.');
  if v_lead is not null then
    select stage into v_stage from leads where id = v_lead for share;
  end if;
  select * into r from approval_requests where id = p_request for update;
  perform refuse_if_decided(r, 'decide');
  if v_lead is not null and not public.is_open_stage(v_stage) then
    perform refuse('approval_already_closed', format('This request closed because the lead was %s. Nothing was changed.',
                                                     case v_stage when 'won' then 'won' else 'lost' end));
  end if;
  if r.requested_by = auth.uid() then
    perform refuse('approval_self', 'You can''t decide your own request. ' || other_super_admins(auth.uid()) || ' decides it.');
  end if;
  if r.type = 'lead_extension' and p_decision = 'approved' and r.extend_until <= public.today_ist() then
    perform refuse('date_passed', 'The date asked for (' || ist_date_text(r.extend_until) || ') has passed, so approving it would change nothing. Reject it with a reason; '
                                  || staff_name(r.requested_by) || ' can ask again.');
  end if;
  perform set_reason(trim(p_reason));
  update approval_requests set decision = p_decision, decision_reason = trim(p_reason), decided_by = auth.uid(), decided_at = now()
   where id = p_request;
  if r.lead_id is not null then
    perform lead_note(r.lead_id,
      case when r.type = 'lead_extension' and p_decision = 'approved'
             then 'Extension until ' || ist_date_text(r.extend_until) || ' approved by ' || v_me
           when r.type = 'lead_extension'
             then 'Extension request rejected by ' || v_me
           when p_decision = 'approved'
             then approval_type_label(r.type) || ' approved by ' || v_me
           else approval_type_label(r.type) || ' request rejected by ' || v_me end
      || ': ' || trim(p_reason));
  end if;
  perform log_event(case p_decision when 'approved' then 'APPROVAL_APPROVED' else 'APPROVAL_REJECTED' end,
                    null, 'approval_request', p_request, jsonb_build_object('type', r.type, 'lead_id', r.lead_id));
end $$;

-- The requester or a super admin, while it is waiting
create or replace function public.withdraw_approval(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can withdraw requests.');
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000, 'Give a reason for withdrawing it.');
  select * into r from approval_requests where id = p_request for update;
  perform require(found, 'Request not found.');
  perform refuse_if_decided(r, 'withdraw');
  perform require(r.requested_by = auth.uid() or public.is_super(),
                  'Only the person who asked, or a super admin, can withdraw this request.');
  perform set_reason(trim(p_reason));
  update approval_requests set decision = 'withdrawn', decision_reason = trim(p_reason), decided_by = auth.uid(), decided_at = now()
   where id = p_request;
  if r.lead_id is not null then
    perform lead_note(r.lead_id, case r.type when 'lead_extension' then 'Extension' else approval_type_label(r.type) end
                                 || ' request withdrawn: ' || trim(p_reason));
  end if;
  perform log_event('APPROVAL_WITHDRAWN', null, 'approval_request', p_request,
                    jsonb_build_object('type', r.type, 'lead_id', r.lead_id));
end $$;

-- A lead marked won or lost closes its waiting requests (any path that closes a lead, including 07's import)
create or replace function public.close_approvals_on_lead_closed() returns trigger
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_prev text := coalesce(current_setting('pb.reason', true), '');
        v_why text := case new.stage when 'won' then 'The lead was won' else 'The lead was lost' end;
begin
  perform set_config('pb.reason', v_why, true);
  for r in update approval_requests set decision = 'no_longer_needed', decision_reason = v_why,
                                        decided_by = auth.uid(), decided_at = now()
            where lead_id = new.id and decision is null
        returning * loop
    perform lead_note(new.id, case r.type when 'lead_extension' then 'Extension' else approval_type_label(r.type) end
                              || ' request closed without a decision because the lead was '
                              || case new.stage when 'won' then 'won' else 'lost' end);
    perform log_event('APPROVAL_CLOSED', null, 'approval_request', r.id,
                      jsonb_build_object('type', r.type, 'lead_id', new.id, 'stage', new.stage));
  end loop;
  perform set_config('pb.reason', v_prev, true);
  return null;
end $$;
drop trigger if exists leads_close_waiting_approvals on public.leads;
create trigger leads_close_waiting_approvals after update of stage on public.leads
  for each row when (new.stage in ('won', 'lost') and old.stage is distinct from new.stage)
  execute function public.close_approvals_on_lead_closed();

-- ════════════════════════════════════════════════════════════════════════
-- Row-level security and privileges
-- ════════════════════════════════════════════════════════════════════════
alter table public.approval_requests enable row level security;
drop policy if exists require_aal2 on public.approval_requests;
create policy require_aal2 on public.approval_requests as restrictive for all to authenticated using ((select public.is_aal2()));
drop policy if exists staff_read on public.approval_requests;
create policy staff_read on public.approval_requests for select to authenticated using ((select public.is_staff()));

revoke all on public.approval_requests, public.approval_overview, public.lead_extension_state from anon, authenticated, service_role;
grant select on public.approval_requests, public.approval_overview, public.lead_extension_state to authenticated;
revoke all on sequence public.approval_ref_seq from anon, authenticated, service_role;

revoke all on function public.approval_request_guard(), public.close_approvals_on_lead_closed(),
  public.refuse(text, text), public.refuse_if_decided(public.approval_requests, text),
  public.approval_type_label(text), public.staff_name(uuid), public.other_super_admins(uuid),
  public.ist_date_text(date), public.ist_time_text(timestamptz), public.json_num(jsonb),
  public.check_approval_terms(text, jsonb),
  public.insert_approval_request(text, uuid, text, uuid, int, date, jsonb, text),
  public.approved_request_for(text, uuid, int), public.void_approval(uuid, text)
  from public, anon, authenticated, service_role;
do $$ declare f text; begin
  foreach f in array array[
    'public.working_days_between(date, date)',
    'public.request_lead_extension(uuid, date, text)', 'public.decide_approval(uuid, text, text)',
    'public.withdraw_approval(uuid, text)'] loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
