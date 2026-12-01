-- Pulsebay Command Centre — release 1a, step 3: leads
--   * Long-term leads (PRD 6.2, 7.1): contact, source, requirement, one owner, next follow-up,
--     stages, lost reasons and check-back dates
--   * Contact attempts: call, WhatsApp, email, meeting, site visit, with outcomes
--   * Duplicate check by mobile, email and company name
--   * Close-or-extend flag after 4 unanswered attempts or 30 days of silence (never closes by itself)
--   * Short-term enquiry register (PRD 6.4), which can be turned into a lead
--
-- Pulsebay staff and super admins work leads; landlords never see them (PRD 4.1).
-- Runs in one transaction and is safe to run twice.

begin;

-- ════════════════════════════════════════════════════════════════════════
-- Tables
-- ════════════════════════════════════════════════════════════════════════
create sequence if not exists public.lead_ref_seq;

create table if not exists public.leads (
  id               uuid primary key default gen_random_uuid(),
  ref              text not null unique default ('LD-' || lpad(nextval('public.lead_ref_seq')::text, 5, '0')),
  kind             text not null default 'new' check (kind in ('new', 'expansion')),
  existing_client  text not null default '',   -- for an expansion: which client (linked to the customer record from release 1b)
  -- Contact
  contact_name     text not null default '',
  designation      text not null default '',
  company          text not null default '',
  mobile           text not null default '',
  whatsapp         text not null default '',
  email            text not null default '',
  -- Source
  source           text not null,
  source_detail    text not null default '',
  aggregator_id    uuid references public.aggregators on delete restrict,
  aggregator_ref   text not null default '',
  -- Requirement
  service_codes    text[] not null default '{}',
  seats            int check (seats is null or seats between 1 and 2000),
  location_ids     uuid[] not null default '{}',
  move_in          date,
  duration_months  int check (duration_months is null or duration_months between 1 and 120),
  budget_paise     bigint check (budget_paise is null or budget_paise > 0),
  notes            text not null default '',
  availability_note text not null default '',
  -- Pipeline
  owner_id         uuid not null references public.staff_users on delete restrict,
  stage            text not null default 'new'
                     check (stage in ('new', 'requirement_understood', 'proposal_sent', 'in_discussion', 'won', 'lost')),
  stage_changed_at timestamptz not null default now(),
  next_followup    date,
  lost_reason      text,
  lost_detail      text not null default '',
  check_back_on    date,
  closed_at        timestamptz,
  won_note         text not null default '',
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint lead_identifiable check (length(trim(contact_name)) > 0 or length(trim(mobile)) > 0
                                       or length(trim(email)) > 0 or length(trim(aggregator_ref)) > 0),
  -- AC-01: no open lead without a next follow-up date
  constraint lead_open_has_followup check (stage in ('won', 'lost') or next_followup is not null),
  constraint lead_lost_has_reason check (stage <> 'lost' or lost_reason is not null)
);
create index if not exists leads_owner_idx on public.leads (owner_id, stage);
create index if not exists leads_followup_idx on public.leads (next_followup) where stage not in ('won', 'lost');
create index if not exists leads_mobile_idx on public.leads (right(regexp_replace(mobile, '\D', '', 'g'), 10));
create index if not exists leads_email_idx on public.leads (lower(email));

create table if not exists public.lead_activities (
  id            uuid primary key default gen_random_uuid(),
  lead_id       uuid not null references public.leads on delete cascade,
  kind          text not null check (kind in ('call', 'whatsapp', 'email', 'meeting', 'site_visit', 'note', 'update')),
  outcome       text check (outcome in ('reached', 'no_answer', 'call_back', 'replied')),
  note          text not null default '',
  at            timestamptz not null default now(),
  by_user       uuid,
  next_followup date
);
create index if not exists lead_activities_lead_idx on public.lead_activities (lead_id, at desc);

create table if not exists public.short_term_enquiries (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default '',
  mobile      text not null default '',
  email       text not null default '',
  company     text not null default '',
  service_code text references public.services on delete restrict,
  on_date     date,
  location_id uuid references public.locations on delete restrict,
  headcount   int check (headcount is null or headcount between 1 and 500),
  source      text,
  outcome     text not null default 'open' check (outcome in ('open', 'booked', 'not_booked')),
  note        text not null default '',
  lead_id     uuid references public.leads on delete set null,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint enquiry_identifiable check (length(trim(name)) > 0 or length(trim(mobile)) > 0 or length(trim(email)) > 0)
);

-- Contact attempts and notes are a record: they can't be edited or removed
create or replace function public.append_only_row() returns trigger
language plpgsql as $$ begin
  raise exception 'Activity history can''t be changed. Add a new note instead.' using errcode = '42501';
end $$;
drop trigger if exists lead_activities_append_only on public.lead_activities;
create trigger lead_activities_append_only before update or delete on public.lead_activities
  for each row execute function public.append_only_row();

drop trigger if exists leads_audit on public.leads;
create trigger leads_audit after insert or update or delete on public.leads
  for each row execute function public.audit_row('id');
drop trigger if exists short_term_enquiries_audit on public.short_term_enquiries;
create trigger short_term_enquiries_audit after insert or update or delete on public.short_term_enquiries
  for each row execute function public.audit_row('id');

-- ════════════════════════════════════════════════════════════════════════
-- Helpers
-- ════════════════════════════════════════════════════════════════════════
-- Last 10 digits of an Indian mobile; anything shorter stays as typed digits
create or replace function public.norm_mobile(p text) returns text
language sql immutable as $$
  select case when length(d) >= 10 then right(d, 10) else d end
    from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') d) x
$$;

-- Company name without punctuation and the usual suffixes, for matching
create or replace function public.norm_company(p text) returns text
language sql immutable as $$
  select trim(regexp_replace(regexp_replace(lower(coalesce(p, '')), '[^a-z0-9 ]', ' ', 'g'),
         '\m(private|pvt|limited|ltd|llp|india|co|company|the)\M', ' ', 'g'))
$$;

create or replace function public.is_open_stage(p text) returns boolean
language sql immutable as $$ select p in ('new', 'requirement_understood', 'proposal_sent', 'in_discussion') $$;

create or replace function public.setting_int(p_key text, p_default int) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::int from settings where key = p_key), p_default)
$$;

create or replace function public.lead_note(p_lead uuid, p_note text) returns void
language sql security definer set search_path = public as $$
  insert into lead_activities (lead_id, kind, note, by_user) values (p_lead, 'update', p_note, auth.uid())
$$;

-- ════════════════════════════════════════════════════════════════════════
-- What staff see: each lead with its follow-up and close-or-extend state
-- ════════════════════════════════════════════════════════════════════════
create or replace view public.lead_overview with (security_invoker = true) as
with act as (
  select a.lead_id,
         max(a.at) filter (where a.kind in ('call', 'whatsapp', 'email', 'meeting', 'site_visit')) as last_attempt_at,
         max(a.at) filter (where a.outcome in ('reached', 'replied') or a.kind in ('meeting', 'site_visit')) as last_reply_at,
         count(*) filter (where a.kind in ('call', 'whatsapp', 'email', 'meeting', 'site_visit')) as attempts
    from public.lead_activities a group by a.lead_id
)
select l.*,
       s.full_name as owner_name,
       act.last_attempt_at,
       act.last_reply_at,
       coalesce(act.attempts, 0) as attempts,
       (select count(*) from public.lead_activities u
         where u.lead_id = l.id and u.kind in ('call', 'whatsapp', 'email')
           and u.outcome is distinct from 'reached' and u.outcome is distinct from 'replied'
           and u.at > coalesce(act.last_reply_at, '-infinity'::timestamptz)) as unanswered_attempts,
       (public.today_ist() - (coalesce(act.last_reply_at, l.created_at) at time zone 'Asia/Kolkata')::date) as silent_days,
       public.is_open_stage(l.stage) as is_open,
       case when not public.is_open_stage(l.stage) then null
            when l.next_followup < public.today_ist() then 'overdue'
            when l.next_followup = public.today_ist() then 'today'
            else 'later' end as followup_state,
       public.is_open_stage(l.stage) and (
         (select count(*) from public.lead_activities u
           where u.lead_id = l.id and u.kind in ('call', 'whatsapp', 'email')
             and u.outcome is distinct from 'reached' and u.outcome is distinct from 'replied'
             and u.at > coalesce(act.last_reply_at, '-infinity'::timestamptz)) >= public.setting_int('close_or_extend_attempts', 4)
         or (public.today_ist() - (coalesce(act.last_reply_at, l.created_at) at time zone 'Asia/Kolkata')::date)
              >= public.setting_int('close_or_extend_silent_days', 30)) as close_or_extend
  from public.leads l
  join public.staff_users s on s.user_id = l.owner_id
  left join act on act.lead_id = l.id;

-- ════════════════════════════════════════════════════════════════════════
-- Duplicate check (PRD 6.2): open and won leads with the same mobile, email or company
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.find_duplicate_leads(p_mobile text, p_email text, p_company text, p_exclude uuid default null)
returns table (id uuid, ref text, contact_name text, company text, stage text, owner_name text, matched_on text)
language sql stable security definer set search_path = public as $$
  select l.id, l.ref, l.contact_name, l.company, l.stage, s.full_name,
         concat_ws(', ',
           case when length(norm_mobile(p_mobile)) = 10 and norm_mobile(l.mobile) = norm_mobile(p_mobile) then 'mobile' end,
           case when length(norm_mobile(p_mobile)) = 10 and norm_mobile(l.whatsapp) = norm_mobile(p_mobile) and norm_mobile(l.mobile) <> norm_mobile(p_mobile) then 'WhatsApp' end,
           case when coalesce(trim(p_email), '') <> '' and lower(trim(l.email)) = lower(trim(p_email)) then 'email' end,
           case when length(norm_company(p_company)) >= 3 and norm_company(l.company) = norm_company(p_company) then 'company' end)
    from leads l join staff_users s on s.user_id = l.owner_id
   where public.is_staff()
     and l.stage <> 'lost'
     and (p_exclude is null or l.id <> p_exclude)
     and ((length(norm_mobile(p_mobile)) = 10 and norm_mobile(p_mobile) in (norm_mobile(l.mobile), norm_mobile(l.whatsapp)))
       or (coalesce(trim(p_email), '') <> '' and lower(trim(l.email)) = lower(trim(p_email)))
       or (length(norm_company(p_company)) >= 3 and norm_company(l.company) = norm_company(p_company)))
   order by l.created_at desc
   limit 10
$$;

-- ════════════════════════════════════════════════════════════════════════
-- Actions (Pulsebay staff and super admins)
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.check_lead_fields(p jsonb) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_src ref_items; v_mobile text := coalesce(p->>'mobile', ''); v_wa text := coalesce(p->>'whatsapp', '');
begin
  perform require(length(trim(coalesce(p->>'contact_name', ''))) > 0 or length(trim(v_mobile)) > 0
                  or length(trim(coalesce(p->>'email', ''))) > 0 or length(trim(coalesce(p->>'aggregator_ref', ''))) > 0,
                  'Enter at least a name, mobile, email or aggregator reference.');
  perform require(v_mobile = '' or length(regexp_replace(v_mobile, '\D', '', 'g')) between 10 and 15, 'The mobile number should have 10 digits (or include the country code).');
  perform require(v_wa = '' or length(regexp_replace(v_wa, '\D', '', 'g')) between 10 and 15, 'The WhatsApp number should have 10 digits (or include the country code).');
  perform require(coalesce(p->>'email', '') = '' or lower(trim(p->>'email')) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$', 'Enter a valid email or leave it blank.');
  select * into v_src from ref_items where list = 'lead_source' and code = p->>'source' and active;
  perform require(found, 'Pick where the lead came from.');
  perform require(p->>'source' not in ('aggregator', 'consultant') or coalesce(p->>'aggregator_id', '') <> '',
                  'Pick the aggregator or consultant.');
  perform require(coalesce(p->>'aggregator_id', '') = '' or exists (select 1 from aggregators where id = (p->>'aggregator_id')::uuid),
                  'Aggregator not found.');
  perform require(coalesce(p->>'kind', 'new') in ('new', 'expansion'), 'Unknown lead type.');
  perform require(coalesce(p->>'kind', 'new') <> 'expansion' or length(trim(coalesce(p->>'existing_client', ''))) >= 2,
                  'For an expansion, say which existing client it is.');
  perform require(not exists (select 1 from jsonb_array_elements_text(coalesce(p->'service_codes', '[]')) c
                              where not exists (select 1 from services where code = c)), 'Unknown service.');
  perform require(not exists (select 1 from jsonb_array_elements_text(coalesce(p->'location_ids', '[]')) c
                              where not exists (select 1 from locations where id = c::uuid)), 'Unknown location.');
end $$;

create or replace function public.create_lead(p jsonb, p_duplicates_checked boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_owner uuid := coalesce(nullif(p->>'owner_id', '')::uuid, auth.uid()); v_next date := nullif(p->>'next_followup', '')::date;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can add leads.');
  perform check_lead_fields(p);
  perform require(exists (select 1 from staff_users where user_id = v_owner and status = 'active' and role in ('staff', 'super_admin')),
                  'Pick an owner from the Pulsebay team.');
  perform require(v_next is not null, 'Set the next follow-up date.');
  perform require(v_next >= public.today_ist(), 'The next follow-up can be today or later.');
  perform require(coalesce(p_duplicates_checked, false) or not exists (
                    select 1 from find_duplicate_leads(p->>'mobile', p->>'email', p->>'company')),
                  'This looks like a lead we already have. Check the matches first.');
  insert into leads (kind, existing_client, contact_name, designation, company, mobile, whatsapp, email, source, source_detail,
                     aggregator_id, aggregator_ref, service_codes, seats, location_ids, move_in, duration_months, budget_paise, notes,
                     owner_id, next_followup, created_by)
  values (coalesce(p->>'kind', 'new'), trim(coalesce(p->>'existing_client', '')), trim(coalesce(p->>'contact_name', '')),
          trim(coalesce(p->>'designation', '')), trim(coalesce(p->>'company', '')), trim(coalesce(p->>'mobile', '')),
          trim(coalesce(nullif(p->>'whatsapp', ''), case when (p->>'whatsapp_same')::boolean then p->>'mobile' end, '')),
          lower(trim(coalesce(p->>'email', ''))), p->>'source', trim(coalesce(p->>'source_detail', '')),
          nullif(p->>'aggregator_id', '')::uuid, trim(coalesce(p->>'aggregator_ref', '')),
          coalesce(array(select jsonb_array_elements_text(p->'service_codes')), '{}'),
          nullif(p->>'seats', '')::int,
          coalesce(array(select jsonb_array_elements_text(p->'location_ids')::uuid), '{}'),
          nullif(p->>'move_in', '')::date, nullif(p->>'duration_months', '')::int, nullif(p->>'budget_paise', '')::bigint,
          trim(coalesce(p->>'notes', '')), v_owner, v_next, auth.uid())
  returning id into v_id;
  perform log_event('LEAD_CREATED', null, 'lead', v_id, jsonb_build_object('source', p->>'source'));
  return v_id;
end $$;

-- Contact details and requirement (not owner, stage or follow-up: those have their own actions)
create or replace function public.update_lead(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare cur leads;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change leads.');
  select * into cur from leads where id = p_id;
  perform require(found, 'Lead not found.');
  perform check_lead_fields(p);
  update leads set kind = coalesce(p->>'kind', 'new'), existing_client = trim(coalesce(p->>'existing_client', '')),
         contact_name = trim(coalesce(p->>'contact_name', '')), designation = trim(coalesce(p->>'designation', '')),
         company = trim(coalesce(p->>'company', '')), mobile = trim(coalesce(p->>'mobile', '')),
         whatsapp = trim(coalesce(nullif(p->>'whatsapp', ''), case when (p->>'whatsapp_same')::boolean then p->>'mobile' end, '')),
         email = lower(trim(coalesce(p->>'email', ''))), source = p->>'source', source_detail = trim(coalesce(p->>'source_detail', '')),
         aggregator_id = nullif(p->>'aggregator_id', '')::uuid, aggregator_ref = trim(coalesce(p->>'aggregator_ref', '')),
         service_codes = coalesce(array(select jsonb_array_elements_text(p->'service_codes')), '{}'),
         seats = nullif(p->>'seats', '')::int,
         location_ids = coalesce(array(select jsonb_array_elements_text(p->'location_ids')::uuid), '{}'),
         move_in = nullif(p->>'move_in', '')::date, duration_months = nullif(p->>'duration_months', '')::int,
         budget_paise = nullif(p->>'budget_paise', '')::bigint, notes = trim(coalesce(p->>'notes', '')),
         availability_note = trim(coalesce(p->>'availability_note', cur.availability_note)), updated_at = now()
   where id = p_id;
end $$;

-- A contact attempt or note; moves the next follow-up (AC-01: an open lead always has one)
create or replace function public.log_lead_activity(p_lead uuid, p_kind text, p_outcome text, p_note text, p_next_followup date)
returns uuid
language plpgsql security definer set search_path = public as $$
declare cur leads; v_id uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can log activity.');
  select * into cur from leads where id = p_lead for update;
  perform require(found, 'Lead not found.');
  perform require(p_kind in ('call', 'whatsapp', 'email', 'meeting', 'site_visit', 'note'), 'Pick what kind of contact it was.');
  perform require(p_outcome is null or p_outcome in ('reached', 'no_answer', 'call_back', 'replied'), 'Unknown outcome.');
  perform require(p_kind <> 'call' or p_outcome is not null, 'Say how the call went.');
  perform require(p_kind <> 'note' or length(trim(coalesce(p_note, ''))) >= 2, 'Write the note.');
  if public.is_open_stage(cur.stage) then
    perform require(coalesce(p_next_followup, cur.next_followup) is not null, 'Set the next follow-up date.');
    perform require(p_next_followup is null or p_next_followup >= public.today_ist(), 'The next follow-up can be today or later.');
  end if;
  insert into lead_activities (lead_id, kind, outcome, note, by_user, next_followup)
  values (p_lead, p_kind, p_outcome, trim(coalesce(p_note, '')), auth.uid(), p_next_followup)
  returning id into v_id;
  if p_next_followup is not null and public.is_open_stage(cur.stage) then
    update leads set next_followup = p_next_followup, updated_at = now() where id = p_lead;
  end if;
  return v_id;
end $$;

create or replace function public.set_lead_followup(p_lead uuid, p_date date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare cur leads;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change leads.');
  select * into cur from leads where id = p_lead;
  perform require(found and public.is_open_stage(cur.stage), 'Only an open lead has a follow-up date.');
  perform require(p_date is not null and p_date >= public.today_ist(), 'The next follow-up can be today or later.');
  update leads set next_followup = p_date, updated_at = now() where id = p_lead;
  perform lead_note(p_lead, 'Next follow-up moved to ' || to_char(p_date, 'DD Mon YYYY') ||
                            case when coalesce(trim(p_note), '') <> '' then ': ' || trim(p_note) else '' end);
end $$;

-- One owner at a time; every change is logged
create or replace function public.set_lead_owner(p_lead uuid, p_owner uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare cur leads; v_name text;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change leads.');
  select * into cur from leads where id = p_lead;
  perform require(found, 'Lead not found.');
  select full_name into v_name from staff_users where user_id = p_owner and status = 'active' and role in ('staff', 'super_admin');
  perform require(v_name is not null, 'Pick an owner from the Pulsebay team.');
  perform require(cur.owner_id <> p_owner, 'They already own this lead.');
  perform set_reason(coalesce(nullif(trim(p_note), ''), 'Owner changed'));
  update leads set owner_id = p_owner, updated_at = now() where id = p_lead;
  perform lead_note(p_lead, 'Owner changed to ' || coalesce(nullif(v_name, ''), 'a teammate') ||
                            case when coalesce(trim(p_note), '') <> '' then ': ' || trim(p_note) else '' end);
end $$;

-- Stages staff move by hand. "Proposal sent" is set by sending a proposal (PR 4); Won and Lost have their own actions.
create or replace function public.set_lead_stage(p_lead uuid, p_stage text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare cur leads;
  labels jsonb := '{"new":"New","requirement_understood":"Requirement understood","proposal_sent":"Proposal sent","in_discussion":"In discussion"}';
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change leads.');
  select * into cur from leads where id = p_lead;
  perform require(found, 'Lead not found.');
  perform require(public.is_open_stage(cur.stage), 'This lead is closed. Reopen it first.');
  perform require(p_stage in ('new', 'requirement_understood', 'in_discussion'), 'That stage is set by other actions.');
  perform require(p_stage <> cur.stage, 'The lead is already at that stage.');
  update leads set stage = p_stage, stage_changed_at = now(), updated_at = now() where id = p_lead;
  perform lead_note(p_lead, 'Stage: ' || (labels->>cur.stage) || ' → ' || (labels->>p_stage) ||
                            case when coalesce(trim(p_note), '') <> '' then '. ' || trim(p_note) else '' end);
end $$;

create or replace function public.close_lead_lost(p_lead uuid, p_reason text, p_detail text, p_check_back date) returns void
language plpgsql security definer set search_path = public as $$
declare cur leads; r ref_items;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can close leads.');
  select * into cur from leads where id = p_lead;
  perform require(found and public.is_open_stage(cur.stage), 'Only an open lead can be closed.');
  select * into r from ref_items where list = 'lost_reason' and code = p_reason and active;
  perform require(found, 'Pick why the lead was lost.');
  perform require(not r.needs_detail or length(trim(coalesce(p_detail, ''))) >= 2, r.label || ': ' || r.detail_hint || ' is needed.');
  perform require(p_check_back is null or p_check_back > public.today_ist(), 'The check-back date must be in the future.');
  update leads set stage = 'lost', stage_changed_at = now(), lost_reason = p_reason, lost_detail = trim(coalesce(p_detail, '')),
         check_back_on = p_check_back, next_followup = null, closed_at = now(), updated_at = now()
   where id = p_lead;
  perform lead_note(p_lead, 'Lost: ' || r.label || case when coalesce(trim(p_detail), '') <> '' then ' (' || trim(p_detail) || ')' else '' end ||
                            case when p_check_back is not null then '. Check back on ' || to_char(p_check_back, 'DD Mon YYYY') else '' end);
  perform log_event('LEAD_LOST', null, 'lead', p_lead, jsonb_build_object('reason', p_reason));
end $$;

-- Won: the customer record and onboarding come in release 1b; until then the note says who they became
create or replace function public.mark_lead_won(p_lead uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare cur leads;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can close leads.');
  select * into cur from leads where id = p_lead;
  perform require(found and public.is_open_stage(cur.stage), 'Only an open lead can be won.');
  perform require(length(trim(coalesce(p_note, ''))) >= 3, 'Say what they signed up for.');
  update leads set stage = 'won', stage_changed_at = now(), won_note = trim(p_note), next_followup = null, check_back_on = null,
         closed_at = now(), updated_at = now()
   where id = p_lead;
  perform lead_note(p_lead, 'Won: ' || trim(p_note));
  perform log_event('LEAD_WON', null, 'lead', p_lead, '{}');
end $$;

-- A lost lead can come back (for example on its check-back date)
create or replace function public.reopen_lead(p_lead uuid, p_next_followup date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare cur leads;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can reopen leads.');
  select * into cur from leads where id = p_lead;
  perform require(found and cur.stage = 'lost', 'Only a lost lead can be reopened.');
  perform require(p_next_followup is not null and p_next_followup >= public.today_ist(), 'Set the next follow-up date.');
  update leads set stage = 'in_discussion', stage_changed_at = now(), next_followup = p_next_followup, lost_reason = null,
         lost_detail = '', check_back_on = null, closed_at = null, updated_at = now()
   where id = p_lead;
  perform lead_note(p_lead, 'Reopened' || case when coalesce(trim(p_note), '') <> '' then ': ' || trim(p_note) else '' end);
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Short-term enquiries (PRD 6.4)
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.save_enquiry(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_mobile text := coalesce(p->>'mobile', '');
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can record enquiries.');
  perform require(length(trim(coalesce(p->>'name', ''))) > 0 or length(trim(v_mobile)) > 0 or length(trim(coalesce(p->>'email', ''))) > 0,
                  'Enter at least a name, mobile or email.');
  perform require(v_mobile = '' or length(regexp_replace(v_mobile, '\D', '', 'g')) between 10 and 15, 'The mobile number should have 10 digits.');
  perform require(coalesce(p->>'service_code', '') = '' or exists (select 1 from services where code = p->>'service_code'), 'Unknown service.');
  perform require(coalesce(p->>'source', '') = '' or exists (select 1 from ref_items where list = 'lead_source' and code = p->>'source'), 'Unknown source.');
  perform require(coalesce(p->>'outcome', 'open') in ('open', 'booked', 'not_booked'), 'Unknown outcome.');
  if v_id is null then
    insert into short_term_enquiries (name, mobile, email, company, service_code, on_date, location_id, headcount, source, outcome, note, created_by)
    values (trim(coalesce(p->>'name', '')), trim(v_mobile), lower(trim(coalesce(p->>'email', ''))), trim(coalesce(p->>'company', '')),
            nullif(p->>'service_code', ''), nullif(p->>'on_date', '')::date, nullif(p->>'location_id', '')::uuid,
            nullif(p->>'headcount', '')::int, nullif(p->>'source', ''), coalesce(p->>'outcome', 'open'), trim(coalesce(p->>'note', '')), auth.uid())
    returning id into v_id;
  else
    update short_term_enquiries set name = trim(coalesce(p->>'name', '')), mobile = trim(v_mobile), email = lower(trim(coalesce(p->>'email', ''))),
           company = trim(coalesce(p->>'company', '')), service_code = nullif(p->>'service_code', ''), on_date = nullif(p->>'on_date', '')::date,
           location_id = nullif(p->>'location_id', '')::uuid, headcount = nullif(p->>'headcount', '')::int, source = nullif(p->>'source', ''),
           outcome = coalesce(p->>'outcome', 'open'), note = trim(coalesce(p->>'note', '')), updated_at = now()
     where id = v_id;
    perform require(found, 'Enquiry not found.');
  end if;
  return v_id;
end $$;

-- Turn a short-term enquiry into a long-term lead, keeping the contact details
create or replace function public.enquiry_to_lead(p_id uuid, p_owner uuid, p_next_followup date, p_duplicates_checked boolean default false)
returns uuid
language plpgsql security definer set search_path = public as $$
declare e short_term_enquiries; v_lead uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can add leads.');
  select * into e from short_term_enquiries where id = p_id;
  perform require(found, 'Enquiry not found.');
  perform require(e.lead_id is null, 'This enquiry is already a lead.');
  v_lead := create_lead(jsonb_build_object(
    'contact_name', e.name, 'company', e.company, 'mobile', e.mobile, 'whatsapp', e.mobile, 'email', e.email,
    'source', coalesce(e.source, 'walk_in'), 'location_ids', case when e.location_id is null then '[]'::jsonb else jsonb_build_array(e.location_id) end,
    'notes', concat_ws(' ', 'From a short-term enquiry' || coalesce(' for ' || (select name from services where code = e.service_code), '') || '.', nullif(e.note, '')),
    'owner_id', coalesce(p_owner, auth.uid()), 'next_followup', p_next_followup), p_duplicates_checked);
  update short_term_enquiries set lead_id = v_lead, updated_at = now() where id = p_id;
  return v_lead;
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Row-level security and privileges
-- ════════════════════════════════════════════════════════════════════════
do $$ declare t text; begin
  foreach t in array array['leads', 'lead_activities', 'short_term_enquiries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists require_aal2 on public.%I', t);
    execute format('create policy require_aal2 on public.%I as restrictive for all to authenticated using (public.is_aal2())', t);
    execute format('drop policy if exists staff_read on public.%I', t);
    execute format('create policy staff_read on public.%I for select to authenticated using (public.is_staff())', t);
  end loop;
end $$;

revoke all on public.leads, public.lead_activities, public.short_term_enquiries, public.lead_overview from anon, authenticated;
grant select on public.leads, public.lead_activities, public.short_term_enquiries, public.lead_overview to authenticated;
revoke all on sequence public.lead_ref_seq from anon, authenticated;

revoke all on function public.append_only_row(), public.lead_note(uuid, text), public.check_lead_fields(jsonb) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array[
    'public.norm_mobile(text)', 'public.norm_company(text)', 'public.is_open_stage(text)', 'public.setting_int(text, int)',
    'public.find_duplicate_leads(text, text, text, uuid)',
    'public.create_lead(jsonb, boolean)', 'public.update_lead(uuid, jsonb)',
    'public.log_lead_activity(uuid, text, text, text, date)', 'public.set_lead_followup(uuid, date, text)',
    'public.set_lead_owner(uuid, uuid, text)', 'public.set_lead_stage(uuid, text, text)',
    'public.close_lead_lost(uuid, text, text, date)', 'public.mark_lead_won(uuid, text)', 'public.reopen_lead(uuid, date, text)',
    'public.save_enquiry(uuid, jsonb)', 'public.enquiry_to_lead(uuid, uuid, date, boolean)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
