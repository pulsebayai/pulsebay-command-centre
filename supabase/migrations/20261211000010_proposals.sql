-- Pulsebay Command Centre — 05: proposals
--   * A proposal (PR- ref) belongs to one lead and has numbered versions. Each version has priced lines,
--     taken from the monthly tariff of a long-term service at a location (the location's own price first),
--     and records the tariff version each line was priced on
--   * A draft version can be edited. Asking for approval or marking it sent freezes it; any change after
--     that starts a new version. Proposals, versions and frozen lines are never edited or deleted
--   * A line below tariff, a deposit that differs from the tariff's, or a shorter notice needs a super
--     admin's approval (04's approval_requests) before the version can be marked sent. An approval moves
--     to a new version only while nothing commercial changed; otherwise it is cancelled (voided)
--   * Marking a version sent moves the lead to "Proposal sent", stores the follow-up plan and sets the
--     lead's next follow-up to the first plan day. Accepted and declined move the lead to "In discussion"
--   * Once a version is accepted the proposal is final: no version of it can be changed, asked for or sent again
--     (a changed deal is a new proposal). A later unsent version can still be discarded
--   * Every line is priced per month
-- Staff and super admins read proposals; landlords never do. Writes only through the functions below.
-- Refusals the screens tell apart carry a code in the error hint (spec 05, API / interfaces).
-- Runs in one transaction and is safe to run twice.

begin;

-- ════════════════════════════════════════════════════════════════════════
-- Tables
-- ════════════════════════════════════════════════════════════════════════
create sequence if not exists public.proposal_ref_seq;

create table if not exists public.proposals (
  id         uuid primary key default gen_random_uuid(),
  ref        text not null unique default ('PR-' || lpad(nextval('public.proposal_ref_seq')::text, 5, '0')),
  lead_id    uuid not null references public.leads on delete restrict,
  created_by uuid not null references public.staff_users on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists proposals_lead_idx on public.proposals (lead_id, created_at desc);

create table if not exists public.proposal_versions (
  id                   uuid primary key default gen_random_uuid(),
  proposal_id          uuid not null references public.proposals on delete restrict,
  version_no           int not null check (version_no >= 1),
  created_by           uuid not null references public.staff_users on delete restrict,
  created_at           timestamptz not null default now(),
  -- Content: written by the draft functions, frozen once the version is asked for approval or sent
  deposit_paise        bigint not null default 0,
  notice_months        numeric(4,1) not null default 0,
  term_months          int,
  availability_note    text not null default '',
  terms_text           text not null default '',          -- the standard terms (setting proposal_terms) when last saved
  tariff_deposit_paise bigint not null default 0,          -- the tariff deposit for these lines
  tariff_notice_months numeric(4,1) not null default 0,    -- the longest tariff notice among the lines
  min_term_months      int not null default 0,             -- the longest tariff minimum commitment among the lines
  approval_type        text,                               -- null: nothing needs approval
  approval_terms       jsonb not null default '{}',        -- 04's terms for that request ('{}' when nothing needs approval)
  carried_approval_id  uuid,                              -- an earlier version's approval, kept while nothing commercial changed (no FK: T6)
  updated_by           uuid references public.staff_users on delete restrict,
  updated_at           timestamptz not null default now(),
  -- Lifecycle: each group is written once
  frozen_at            timestamptz,
  sent_at              timestamptz,
  sent_by              uuid references public.staff_users on delete restrict,
  sent_on              date,                               -- India date
  valid_until          date,                               -- prices held until this India date (space is not held)
  followup_days        int[],                              -- followup_days_after_proposal when sent (calendar days)
  approval_id          uuid,                               -- the approval it was sent under (04's interface; no FK: T6)
  outcome              text,
  outcome_at           timestamptz,
  outcome_by           uuid references public.staff_users on delete restrict,
  outcome_reason       text,                               -- declined: a lost_reason code
  outcome_detail       text,
  outcome_note         text,
  discarded_at         timestamptz,
  discarded_by         uuid references public.staff_users on delete restrict,
  discard_reason       text,
  constraint proposal_version_no_unique unique (proposal_id, version_no),
  constraint proposal_version_amounts check (
    deposit_paise between 0 and 1000000000000 and tariff_deposit_paise between 0 and 1000000000000
    and notice_months between 0 and 24 and tariff_notice_months between 0 and 24
    and min_term_months between 0 and 120 and (term_months is null or term_months between 1 and 120)
    and length(availability_note) <= 500 and length(terms_text) <= 4000),
  -- The shape checks test each nullable column with "is [not] null" before using it: a check passes on null
  constraint proposal_version_approval_shape check (
    (approval_type is null and approval_terms = '{}'::jsonb) or
    (approval_type is not null and approval_type in ('price_exception', 'deposit_change', 'notice_change')
     and jsonb_typeof(approval_terms) = 'object' and approval_terms <> '{}'::jsonb)),
  constraint proposal_version_sent_shape check (
    (sent_at is null and sent_by is null and sent_on is null and valid_until is null and followup_days is null
     and approval_id is null) or
    (sent_at is not null and sent_by is not null and sent_on is not null and valid_until is not null and valid_until > sent_on
     and frozen_at is not null and followup_days is not null and array_ndims(followup_days) = 1
     and cardinality(followup_days) between 1 and 8 and array_position(followup_days, null) is null
     and 1 <= all (followup_days) and 90 >= all (followup_days)
     and (approval_type is null or approval_id is not null))),
  constraint proposal_version_outcome_shape check (
    (outcome is null and outcome_at is null and outcome_by is null and outcome_reason is null and outcome_detail is null
     and outcome_note is null) or
    (outcome is not null and outcome in ('accepted', 'declined') and sent_at is not null and outcome_at is not null and outcome_by is not null
     and length(trim(coalesce(outcome_note, ''))) between 3 and 1000 and (outcome = 'declined') = (outcome_reason is not null))),
  constraint proposal_version_discard_shape check (
    (discarded_at is null and discarded_by is null and discard_reason is null) or
    (discarded_at is not null and discarded_by is not null and sent_at is null
     and (discard_reason is null or length(trim(discard_reason)) between 1 and 1000)))
);
create index if not exists proposal_versions_approval_idx on public.proposal_versions (approval_id) where approval_id is not null;
create index if not exists proposal_versions_sent_idx on public.proposal_versions (sent_on) where sent_at is not null;

create table if not exists public.proposal_lines (
  id                    uuid primary key default gen_random_uuid(),
  version_id            uuid not null references public.proposal_versions on delete restrict,
  position              int not null check (position between 1 and 20),
  service_code          text not null references public.services on delete restrict,
  location_id           uuid not null references public.locations on delete restrict,
  tariff_id             uuid not null references public.tariffs on delete restrict,   -- the tariff version it was priced on
  service_name          text not null,
  location_name         text not null,
  per                   text not null,                    -- what one unit is: seat, cabin, desk, room, office, plan
  period                text not null default 'month',
  quantity              int not null check (quantity between 1 and 2000),
  tariff_paise          bigint not null check (tariff_paise > 0),
  price_paise           bigint not null check (price_paise between 1 and 1000000000000),
  gst_percent           numeric(5,2) not null check (gst_percent between 0 and 40),
  deposit_months        numeric(4,1),                     -- the tariff's deposit in months, if it is set in months
  tariff_deposit_paise  bigint not null check (tariff_deposit_paise >= 0),
  notice_months         numeric(4,1) not null check (notice_months between 0 and 24),
  min_commitment_months int not null check (min_commitment_months >= 0),
  min_quantity          int not null check (min_quantity >= 1),
  monthly_paise         bigint generated always as (price_paise * quantity) stored,
  tariff_monthly_paise  bigint generated always as (tariff_paise * quantity) stored,
  gst_paise             bigint generated always as (round(price_paise * quantity * gst_percent / 100)::bigint) stored,
  -- Every line shares one period: a month (spec 05 T3)
  constraint proposal_line_monthly check (period = 'month'),
  constraint proposal_line_position_unique unique (version_id, position),
  constraint proposal_line_once unique (version_id, service_code, location_id)
);

-- ════════════════════════════════════════════════════════════════════════
-- Guards: proposals and versions are kept; content is frozen once asked for approval or sent
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.proposal_guard() returns trigger
language plpgsql as $$
begin
  raise exception 'Proposals are kept. Discard a draft version instead.' using errcode = '42501';
end $$;
drop trigger if exists proposals_guard on public.proposals;
create trigger proposals_guard before update or delete on public.proposals
  for each row execute function public.proposal_guard();
drop trigger if exists proposals_no_truncate on public.proposals;
create trigger proposals_no_truncate before truncate on public.proposals
  for each statement execute function public.proposal_guard();

create or replace function public.proposal_version_guard() returns trigger
language plpgsql as $$
declare
  c_life text[] := array['frozen_at', 'sent_at', 'sent_by', 'sent_on', 'valid_until', 'followup_days', 'approval_id',
                         'outcome', 'outcome_at', 'outcome_by', 'outcome_reason', 'outcome_detail', 'outcome_note',
                         'discarded_at', 'discarded_by', 'discard_reason'];
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Proposal versions are kept. Discard a draft instead.' using errcode = '42501';
  end if;
  if (new.id, new.proposal_id, new.version_no, new.created_by, new.created_at)
     is distinct from (old.id, old.proposal_id, old.version_no, old.created_by, old.created_at) then
    raise exception 'A version''s proposal, number and author can''t change.' using errcode = '42501';
  end if;
  if old.discarded_at is not null and to_jsonb(new) is distinct from to_jsonb(old) then
    raise exception 'This version was discarded, so it can''t change.' using errcode = '42501';
  end if;
  if old.frozen_at is not null and ((to_jsonb(new) - c_life) is distinct from (to_jsonb(old) - c_life)
                                    or new.frozen_at is distinct from old.frozen_at) then
    raise exception 'This version was sent for approval or sent, so it can''t be changed. Start a new version.' using errcode = '42501';
  end if;
  if old.sent_at is not null and (new.sent_at, new.sent_by, new.sent_on, new.valid_until, new.followup_days, new.approval_id)
       is distinct from (old.sent_at, old.sent_by, old.sent_on, old.valid_until, old.followup_days, old.approval_id) then
    raise exception 'This version was already sent.' using errcode = '42501';
  end if;
  if old.outcome is not null and (new.outcome, new.outcome_at, new.outcome_by, new.outcome_reason, new.outcome_detail, new.outcome_note)
       is distinct from (old.outcome, old.outcome_at, old.outcome_by, old.outcome_reason, old.outcome_detail, old.outcome_note) then
    raise exception 'This version''s outcome was already recorded.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists proposal_versions_guard on public.proposal_versions;
create trigger proposal_versions_guard before update or delete on public.proposal_versions
  for each row execute function public.proposal_version_guard();
drop trigger if exists proposal_versions_no_truncate on public.proposal_versions;
create trigger proposal_versions_no_truncate before truncate on public.proposal_versions
  for each statement execute function public.proposal_version_guard();

-- A draft's lines are replaced on every save; a frozen or discarded version's lines never change
create or replace function public.proposal_line_guard() returns trigger
language plpgsql set search_path = public as $$
declare v_id uuid; v_frozen timestamptz; v_discarded timestamptz;
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Proposal lines are kept.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then v_id := old.version_id; else v_id := new.version_id; end if;
  if tg_op = 'UPDATE' and new.version_id is distinct from old.version_id then
    raise exception 'A line can''t move to another version.' using errcode = '42501';
  end if;
  select frozen_at, discarded_at into v_frozen, v_discarded from public.proposal_versions where id = v_id;
  if v_frozen is not null or v_discarded is not null then
    raise exception 'This version was sent for approval, sent or discarded, so its lines can''t change. Start a new version.'
      using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists proposal_lines_guard on public.proposal_lines;
create trigger proposal_lines_guard before insert or update or delete on public.proposal_lines
  for each row execute function public.proposal_line_guard();
drop trigger if exists proposal_lines_no_truncate on public.proposal_lines;
create trigger proposal_lines_no_truncate before truncate on public.proposal_lines
  for each statement execute function public.proposal_line_guard();

drop trigger if exists proposals_audit on public.proposals;
create trigger proposals_audit after insert or update or delete on public.proposals
  for each row execute function public.audit_row('id');
drop trigger if exists proposal_versions_audit on public.proposal_versions;
create trigger proposal_versions_audit after insert or update or delete on public.proposal_versions
  for each row execute function public.audit_row('id');
drop trigger if exists proposal_lines_audit on public.proposal_lines;
create trigger proposal_lines_audit after insert or update or delete on public.proposal_lines
  for each row execute function public.audit_row('id');

-- 06 and the version view look requests up by target; 04's indexes cover only waiting and live rows
create index if not exists approval_requests_proposal_target_idx on public.approval_requests (target_id, target_version, requested_at desc)
  where target_type = 'proposal_version';

-- ════════════════════════════════════════════════════════════════════════
-- Helpers (internal)
-- ════════════════════════════════════════════════════════════════════════
-- What one unit of a service is, as a word
create or replace function public.price_basis_word(p text) returns text
language sql immutable as $$
  select case p when 'per_seat' then 'seat' when 'per_cabin' then 'cabin' when 'per_desk' then 'desk'
                when 'per_room' then 'room' when 'per_office' then 'office' else 'plan' end
$$;

-- The version that is worked on: the highest that isn't discarded (or the highest, if all are)
create or replace function public.proposal_current_no(p_proposal uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(max(version_no) filter (where discarded_at is null), max(version_no))
    from proposal_versions where proposal_id = p_proposal
$$;

-- Lock order (04 T8): the lead row first, then the version. Refuses a closed lead.
create or replace function public.proposal_lock(p_version uuid) returns public.proposal_versions
language plpgsql security definer set search_path = public as $$
declare v_lead uuid; v_stage text; v proposal_versions;
begin
  select p.lead_id into v_lead from proposal_versions pv join proposals p on p.id = pv.proposal_id where pv.id = p_version;
  perform require(found, 'Proposal not found.');
  select stage into v_stage from leads where id = v_lead for update;
  if not public.is_open_stage(v_stage) then
    perform refuse('lead_closed', 'This lead was closed, so the proposal can''t be sent. Reopen the lead first.');
  end if;
  select * into v from proposal_versions where id = p_version for update;
  return v;
end $$;

-- Only the current version of a proposal is worked on. p_action: 'sent' or 'changed'
create or replace function public.proposal_check_current(v public.proposal_versions, p_action text) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_cur int := proposal_current_no(v.proposal_id);
begin
  if v.discarded_at is not null then
    perform refuse('proposal_discarded', 'This version was discarded, so it can''t be ' || p_action || '.');
  end if;
  if v.version_no <> v_cur then
    perform refuse('version_not_current', format('Version %s is newer, so this version can''t be %s.', v_cur, p_action));
  end if;
end $$;

-- Who asked, if a request for approval of this version is waiting (else null)
create or replace function public.proposal_waiting_requester(v public.proposal_versions) returns uuid
language sql stable security definer set search_path = public as $$
  select requested_by from approval_requests
   where target_type = 'proposal_version' and target_id = v.proposal_id and target_version = v.version_no and decision is null
$$;

-- The approval this version can be sent under: its own live approval (04's check), else a live approval
-- carried from the version it was copied from. Null if there is none.
create or replace function public.proposal_applicable_approval(v public.proposal_versions) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(public.approved_request_for('proposal_version', v.proposal_id, v.version_no),
                  (select id from approval_requests
                    where id = v.carried_approval_id and decision = 'approved' and voided_at is null))
$$;

-- Everything commercial about a version: lines (service, location, quantity, price, tariff version), deposit,
-- notice and term. An approval moves to a new version only if this is identical.
create or replace function public.proposal_commercial_key(p_version uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'lines', (select coalesce(jsonb_agg(jsonb_build_array(l.service_code, l.location_id, l.quantity, l.price_paise, l.tariff_id)
                                        order by l.service_code, l.location_id), '[]'::jsonb)
                from proposal_lines l where l.version_id = v.id),
    'deposit', v.deposit_paise, 'notice', v.notice_months, 'term', v.term_months)
  from proposal_versions v where v.id = p_version
$$;

-- "The minimum for Custom space is 5 seats." / "The minimum term for Custom space is 12 months."
create or replace function public.proposal_min_text(p_service text, p_n int, p_unit text, p_term boolean) returns text
language sql immutable as $$
  select case when p_term then format('The minimum term for %s is %s month%s.', p_service, p_n, case when p_n = 1 then '' else 's' end)
              else format('The minimum for %s is %s %s%s.', p_service, p_n, p_unit, case when p_n = 1 then '' else 's' end) end
$$;

-- Ready to ask or send: every line still on today's tariff, quantities and term at least the tariff minimums
create or replace function public.proposal_check_ready(v public.proposal_versions) returns void
language plpgsql stable security definer set search_path = public as $$
declare l proposal_lines; t tariffs;
begin
  for l in select * from proposal_lines pl where pl.version_id = v.id order by pl.position loop
    t := public.tariff_on(l.service_code, l.location_id, 'month', public.today_ist());
    if t.id is null then
      perform refuse('line_not_offered', format('%s at %s isn''t offered any more. Remove this line.', l.service_name, l.location_name));
    end if;
    if t.id <> l.tariff_id then
      perform refuse('tariff_changed', format('The tariff for %s at %s changed on %s. See the latest prices before saving.',
                                              l.service_name, l.location_name, ist_date_text(t.effective_from)));
    end if;
    if l.quantity < l.min_quantity then
      perform refuse('below_min_quantity', proposal_min_text(l.service_name, l.min_quantity, l.per, false));
    end if;
  end loop;
  if v.min_term_months > 0 and coalesce(v.term_months, 0) < v.min_term_months then
    perform refuse('below_min_term', proposal_min_text(
      (select pl.service_name from proposal_lines pl where pl.version_id = v.id order by pl.min_commitment_months desc, pl.position limit 1),
      v.min_term_months, null, true));
  end if;
end $$;

-- Write a draft's content from the editor's JSON (spec 05, API / interfaces). p_strict = false when copying a
-- version: quantities and a term below the tariff minimums are kept, and asking or sending refuses them.
--   {"lines": [{"service_code": text, "location_id": uuid, "quantity": int, "price_paise": int | null,
--               "tariff_id": uuid?}, …],
--    "deposit_paise": int | null, "notice_months": number | null, "term_months": int | null, "availability_note": text}
-- A null price, deposit or notice means "the tariff's". A line's tariff_id, when sent, is the tariff the editor
-- showed; saving is refused if today's tariff is a different version.
create or replace function public.proposal_write_draft(p_version uuid, p jsonb, p_strict boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v proposal_versions; e jsonb; i int := 0; s services; loc locations; t tariffs; v_qty int; v_price bigint;
  v_dep bigint; v_notice numeric; v_term int; v_tdep bigint; v_tnotice numeric; v_minterm int; v_monthly bigint;
  v_dep_months numeric; v_terms jsonb := '{}'; v_type text; v_src uuid;
begin
  select * into v from proposal_versions where id = p_version;
  perform require(jsonb_typeof(p) = 'object', 'The proposal details are missing.');
  perform require(jsonb_typeof(p -> 'lines') = 'array' and jsonb_array_length(p -> 'lines') between 1 and 20,
                  'Add between 1 and 20 lines.');
  delete from proposal_lines where version_id = p_version;
  for e in select x from jsonb_array_elements(p -> 'lines') x loop
    i := i + 1;
    perform require(jsonb_typeof(e) = 'object' and coalesce(e ->> 'location_id', '') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$'
                    and (coalesce(e ->> 'tariff_id', '') = '' or (e ->> 'tariff_id') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$'),
                    'Pick a service and a location for each line.');
    select * into s from services where code = e ->> 'service_code';
    perform require(found and s.term = 'long', 'Pick a long-term service for each line.');
    select * into loc from locations where id = (e ->> 'location_id')::uuid;
    perform require(found, 'Pick a location for each line.');
    if s.active and loc.active then
      t := public.tariff_on(s.code, loc.id, 'month', public.today_ist());
    else
      t := null;
    end if;
    if t.id is null then
      perform refuse('line_not_offered', format('%s at %s isn''t offered any more. Remove this line.', s.name, loc.name));
    end if;
    if coalesce(e ->> 'tariff_id', '') <> '' and (e ->> 'tariff_id')::uuid <> t.id then
      perform refuse('tariff_changed', format('The tariff for %s at %s changed on %s. See the latest prices before saving.',
                                              s.name, loc.name, ist_date_text(t.effective_from)));
    end if;
    perform require(not exists (select 1 from proposal_lines where version_id = p_version and service_code = s.code and location_id = loc.id),
                    format('%s at %s is on the proposal twice. Change the quantity instead.', s.name, loc.name));
    perform require(coalesce(json_num(e -> 'quantity') between 1 and 2000, false) and json_num(e -> 'quantity') = round(json_num(e -> 'quantity')),
                    'Enter a whole quantity from 1 to 2,000 on each line.');
    v_qty := json_num(e -> 'quantity')::int;
    if p_strict and v_qty < t.min_quantity then
      perform refuse('below_min_quantity', proposal_min_text(s.name, t.min_quantity, price_basis_word(s.price_basis), false));
    end if;
    if jsonb_typeof(e -> 'price_paise') is null or jsonb_typeof(e -> 'price_paise') = 'null' then
      v_price := t.price_paise;
    else
      perform require(coalesce(json_num(e -> 'price_paise') between 1 and 1000000000000, false)
                      and json_num(e -> 'price_paise') = round(json_num(e -> 'price_paise')),
                      'Enter a price above zero on each line.');
      v_price := json_num(e -> 'price_paise')::bigint;
    end if;
    insert into proposal_lines (version_id, position, service_code, location_id, tariff_id, service_name, location_name, per,
                                quantity, tariff_paise, price_paise, gst_percent, deposit_months, tariff_deposit_paise,
                                notice_months, min_commitment_months, min_quantity)
    values (p_version, i, s.code, loc.id, t.id, s.name, loc.name, price_basis_word(s.price_basis),
            v_qty, t.price_paise, v_price, t.gst_percent,
            case when t.deposit_kind = 'months' then t.deposit_months end,
            -- Deposit basis (spec 05 T12, question D-1): months of the offered monthly price; a fixed deposit for each unit
            case t.deposit_kind when 'months' then round(t.deposit_months * v_price * v_qty)::bigint
                                when 'fixed' then t.deposit_paise * v_qty else 0 end,
            coalesce(t.notice_months, 0), t.min_commitment_months, t.min_quantity);
  end loop;

  select sum(tariff_deposit_paise), max(notice_months), max(min_commitment_months), sum(monthly_paise),
         case when bool_and(deposit_months is not null) and count(distinct deposit_months) = 1 then max(deposit_months) end
    into v_tdep, v_tnotice, v_minterm, v_monthly, v_dep_months
    from proposal_lines where version_id = p_version;

  if jsonb_typeof(p -> 'deposit_paise') is null or jsonb_typeof(p -> 'deposit_paise') = 'null' then
    v_dep := v_tdep;
  else
    perform require(coalesce(json_num(p -> 'deposit_paise') between 0 and 1000000000000, false)
                    and json_num(p -> 'deposit_paise') = round(json_num(p -> 'deposit_paise')),
                    'Enter the deposit as an amount of zero or more.');
    v_dep := json_num(p -> 'deposit_paise')::bigint;
  end if;
  if jsonb_typeof(p -> 'notice_months') is null or jsonb_typeof(p -> 'notice_months') = 'null' then
    v_notice := v_tnotice;
  else
    perform require(coalesce(json_num(p -> 'notice_months') between 0 and 24, false)
                    and json_num(p -> 'notice_months') * 2 = round(json_num(p -> 'notice_months') * 2),
                    'Enter the notice in months, from 0 to 24 (halves allowed).');
    v_notice := json_num(p -> 'notice_months');
  end if;
  if jsonb_typeof(p -> 'term_months') is null or jsonb_typeof(p -> 'term_months') = 'null' then
    v_term := null;
  else
    perform require(coalesce(json_num(p -> 'term_months') between 1 and 120, false)
                    and json_num(p -> 'term_months') = round(json_num(p -> 'term_months')),
                    'Enter the term as whole months, from 1 to 120.');
    v_term := json_num(p -> 'term_months')::int;
  end if;
  if p_strict and v_minterm > 0 and coalesce(v_term, 0) < v_minterm then
    perform refuse('below_min_term', proposal_min_text(
      (select service_name from proposal_lines where version_id = p_version order by min_commitment_months desc, position limit 1),
      v_minterm, null, true));
  end if;
  perform require(length(trim(coalesce(p ->> 'availability_note', ''))) <= 500, 'Keep the availability note under 500 characters.');

  -- What would need approval (04's terms): every line if any is below tariff; the deposit if it differs; a shorter notice
  if exists (select 1 from proposal_lines where version_id = p_version and price_paise < tariff_paise) then
    v_terms := v_terms || jsonb_build_object('lines', (
      select jsonb_agg(jsonb_build_object('service', service_name, 'location', location_name, 'per', per, 'period', period,
                                          'quantity', quantity, 'tariff_paise', tariff_paise, 'requested_paise', price_paise)
                       order by position)
        from proposal_lines where version_id = p_version));
  end if;
  if v_dep <> v_tdep then
    v_terms := v_terms || jsonb_build_object('deposit', jsonb_build_object('tariff_paise', v_tdep, 'requested_paise', v_dep)
      || case when v_dep_months is not null then jsonb_build_object('tariff_months', v_dep_months) else '{}'::jsonb end
      || case when v_dep_months is not null and v_monthly > 0 and (v_dep * 2) % v_monthly = 0 and v_dep * 2 / v_monthly <= 48
              then jsonb_build_object('requested_months', round((v_dep * 2 / v_monthly)::numeric / 2, 1)) else '{}'::jsonb end);
  end if;
  if v_notice < v_tnotice then
    v_terms := v_terms || jsonb_build_object('notice', jsonb_build_object('tariff_months', v_tnotice, 'requested_months', v_notice));
  end if;
  v_type := case when v_terms ? 'lines' then 'price_exception' when v_terms ? 'deposit' then 'deposit_change'
                 when v_terms ? 'notice' then 'notice_change' end;

  update proposal_versions
     set deposit_paise = v_dep, notice_months = v_notice, term_months = v_term,
         availability_note = trim(coalesce(p ->> 'availability_note', '')),
         terms_text = coalesce((select value #>> '{}' from settings where key = 'proposal_terms'), ''),
         tariff_deposit_paise = v_tdep, tariff_notice_months = v_tnotice, min_term_months = v_minterm,
         approval_type = v_type, approval_terms = v_terms, updated_by = auth.uid(), updated_at = now()
   where id = p_version;

  -- A carried approval stays only while everything commercial matches the version it approved (Q5, Q9; D-2)
  if v.carried_approval_id is not null then
    select pv.id into v_src from approval_requests r
      join proposal_versions pv on pv.proposal_id = r.target_id and pv.version_no = r.target_version
     where r.id = v.carried_approval_id;
    if proposal_commercial_key(p_version) is distinct from proposal_commercial_key(v_src) then
      update proposal_versions set carried_approval_id = null where id = p_version;
    end if;
  end if;
end $$;

-- Cancel (void) every live approval on this proposal that was never used to send a version and no longer
-- applies to its current version (PRD 4.3: a change after approval cancels it). Called last by each write.
create or replace function public.proposal_settle_approvals(p_proposal uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare cur proposal_versions; v_keep uuid; r approval_requests; v_ref text;
begin
  select ref into v_ref from proposals where id = p_proposal;
  select * into cur from proposal_versions where proposal_id = p_proposal and version_no = proposal_current_no(p_proposal);
  if cur.discarded_at is null then v_keep := proposal_applicable_approval(cur); end if;
  for r in select a.* from approval_requests a
            where a.target_type = 'proposal_version' and a.target_id = p_proposal and a.type <> 'lead_extension'
              and a.decision = 'approved' and a.voided_at is null and a.id is distinct from v_keep
              and not exists (select 1 from proposal_versions s where s.approval_id = a.id)
            order by a.requested_at loop
    perform void_approval(r.id, p_reason);
    perform lead_note(r.lead_id, format('Approval for proposal %s, version %s cancelled: %s', v_ref, r.target_version, p_reason));
  end loop;
end $$;

-- PROPOSAL_APPROVED: a super admin approved a request for a proposal version (06 tells the owner)
create or replace function public.proposal_approval_decided() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from proposal_versions where proposal_id = new.target_id and version_no = new.target_version;
  if found then
    perform log_event('PROPOSAL_APPROVED', null, 'proposal_version', v_id,
                      jsonb_build_object('lead_id', new.lead_id, 'proposal_id', new.target_id, 'version_no', new.target_version,
                                         'approval_id', new.id));
  end if;
  return null;
end $$;
drop trigger if exists approval_requests_proposal_approved on public.approval_requests;
create trigger approval_requests_proposal_approved after update of decision on public.approval_requests
  for each row when (new.target_type = 'proposal_version' and new.decision = 'approved' and old.decision is null)
  execute function public.proposal_approval_decided();

-- ════════════════════════════════════════════════════════════════════════
-- What staff see
-- ════════════════════════════════════════════════════════════════════════
-- One row per version, with its totals, the request for it, the approval it can be sent under, its status
-- and what (if anything) stops it being sent. Views here are dropped and re-made, so a later migration may change
-- their columns (no other view may be built on them).
drop view if exists public.proposal_version_overview;
create view public.proposal_version_overview with (security_invoker = true) as
select v.id, v.proposal_id, p.ref, p.lead_id, v.version_no, v.created_by, v.created_at,
       coalesce(nullif(cb.full_name, ''), cb.email) as prepared_by_name,
       v.deposit_paise, v.notice_months, v.term_months, v.availability_note, v.terms_text,
       v.tariff_deposit_paise, v.tariff_notice_months, v.min_term_months, v.approval_type, v.approval_terms,
       v.carried_approval_id, v.updated_by, coalesce(nullif(ub.full_name, ''), ub.email) as updated_by_name, v.updated_at,
       v.frozen_at, v.sent_at, v.sent_by, coalesce(nullif(sb.full_name, ''), sb.email) as sent_by_name, v.sent_on, v.valid_until,
       v.followup_days, v.sent_on + v.followup_days[1] as first_followup_on, v.approval_id,
       v.outcome, v.outcome_at, v.outcome_by, coalesce(nullif(ob.full_name, ''), ob.email) as outcome_by_name,
       v.outcome_reason, v.outcome_detail, v.outcome_note,
       v.discarded_at, v.discarded_by, v.discard_reason,
       tot.line_count, tot.monthly_paise, tot.tariff_monthly_paise, tot.gst_paise, tot.monthly_paise + tot.gst_paise as total_paise,
       l.ref as lead_ref, l.contact_name as lead_contact_name, l.company as lead_company, l.stage as lead_stage,
       l.owner_id as lead_owner_id,
       cur.no as current_version_no,
       (cur.no = v.version_no and v.discarded_at is null) as is_current,
       cur.sent_no as latest_sent_version_no,
       later.no as later_sent_version_no,
       rq.id as request_id,
       rq.decision as request_decision,
       app.id as applicable_approval_id,
       v.approval_type is not null as needs_approval,
       case when v.discarded_at is not null then 'discarded'
            when v.outcome is not null then v.outcome
            when v.sent_at is not null and later.no is not null then 'replaced'
            when v.sent_at is not null and v.valid_until < public.today_ist() then 'expired'
            when v.sent_at is not null then 'sent'
            when cur.no <> v.version_no then 'replaced'
            when rq.id is not null and rq.decision is null then 'waiting'
            when v.approval_type is not null and app.id is not null then 'approved'
            when v.frozen_at is not null and rq.decision = 'rejected' then 'rejected'
            when v.frozen_at is not null and rq.decision = 'withdrawn' then 'withdrawn'
            when v.frozen_at is not null and rq.decision = 'no_longer_needed' then 'closed'
            when v.frozen_at is not null and rq.decision = 'approved' then 'voided'
            else 'draft' end as status,
       case when not public.is_open_stage(l.stage) then 'lead_closed'
            when v.discarded_at is not null then 'discarded'
            when v.sent_at is not null then 'sent'
            when cur.no <> v.version_no then 'not_current'
            when cur.accepted_no is not null then 'accepted'
            when rq.id is not null and rq.decision is null then 'waiting'
            when tc.not_offered then 'line_not_offered'
            when tc.tariff_changed then 'tariff_changed'
            when tot.below_min_quantity then 'below_min_quantity'
            when v.min_term_months > 0 and coalesce(v.term_months, 0) < v.min_term_months then 'below_min_term'
            when v.approval_type is not null and app.id is null then 'approval_needed'
       end as send_blocker
  from public.proposal_versions v
  join public.proposals p on p.id = v.proposal_id
  join public.leads l on l.id = p.lead_id
  left join public.staff_users cb on cb.user_id = v.created_by
  left join public.staff_users ub on ub.user_id = v.updated_by
  left join public.staff_users sb on sb.user_id = v.sent_by
  left join public.staff_users ob on ob.user_id = v.outcome_by
  cross join lateral (select coalesce(max(x.version_no) filter (where x.discarded_at is null), max(x.version_no)) as no,
                             max(x.version_no) filter (where x.sent_at is not null) as sent_no,
                             max(x.version_no) filter (where x.outcome = 'accepted') as accepted_no
                        from public.proposal_versions x where x.proposal_id = v.proposal_id) cur
  cross join lateral (select max(x.version_no) as no from public.proposal_versions x
                       where x.proposal_id = v.proposal_id and x.sent_at is not null and x.version_no > v.version_no) later
  cross join lateral (select count(*) as line_count, coalesce(sum(pl.monthly_paise), 0) as monthly_paise,
                             coalesce(sum(pl.tariff_monthly_paise), 0) as tariff_monthly_paise, coalesce(sum(pl.gst_paise), 0) as gst_paise,
                             coalesce(bool_or(pl.quantity < pl.min_quantity), false) as below_min_quantity
                        from public.proposal_lines pl where pl.version_id = v.id) tot
  left join lateral (select r.id, r.decision from public.approval_requests r
                      where r.target_type = 'proposal_version' and r.target_id = v.proposal_id and r.target_version = v.version_no
                      order by r.requested_at desc limit 1) rq on true
  left join lateral (select r.id from public.approval_requests r
                      where r.type <> 'lead_extension' and r.decision = 'approved' and r.voided_at is null
                        and ((r.target_type = 'proposal_version' and r.target_id = v.proposal_id and r.target_version = v.version_no)
                             or r.id = v.carried_approval_id)
                      order by (r.id = v.carried_approval_id) nulls first limit 1) app on true
  cross join lateral (select coalesce(bool_or(t.id is null), false) as not_offered,
                             coalesce(bool_or(t.id is not null and t.id <> pl.tariff_id), false) as tariff_changed
                        from public.proposal_lines pl
                        cross join lateral (select (public.tariff_on(pl.service_code, pl.location_id, 'month', public.today_ist())).id) t(id)
                       where v.sent_at is null and pl.version_id = v.id) tc;

-- Today's monthly price for every long-term service still offered at every open location (the builder's price list):
-- the location's own price, else the all-locations price
drop view if exists public.proposal_price_list;
create view public.proposal_price_list with (security_invoker = true) as
select loc.id as location_id, loc.code as location_code, loc.name as location_name, loc.sort as location_sort,
       s.code as service_code, s.name as service_name, s.sort as service_sort, public.price_basis_word(s.price_basis) as per,
       t.id as tariff_id, t.location_id is not null as location_price, t.price_paise, t.gst_percent, t.deposit_kind,
       t.deposit_months, t.deposit_paise, coalesce(t.notice_months, 0) as notice_months, t.min_commitment_months,
       t.min_quantity, t.capacity_note, t.effective_from, t.effective_to
  from public.locations loc
  cross join public.services s
  cross join lateral public.tariff_on(s.code, loc.id, 'month', public.today_ist()) t
 where loc.active and s.active and s.term = 'long' and t.id is not null;

-- ════════════════════════════════════════════════════════════════════════
-- Actions (any Pulsebay staff user or super admin, on any open lead; spec 05 Q1)
-- ════════════════════════════════════════════════════════════════════════
-- A new proposal with version 1 as a draft. Returns the proposal id.
create or replace function public.create_proposal(p_lead uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_stage text; v_pid uuid; v_ref text; v_vid uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can prepare proposals.');
  select stage into v_stage from leads where id = p_lead for update;
  perform require(found, 'Lead not found.');
  if not public.is_open_stage(v_stage) then
    perform refuse('lead_closed', 'This lead was closed, so the proposal can''t be sent. Reopen the lead first.');
  end if;
  insert into proposals (lead_id, created_by) values (p_lead, auth.uid()) returning id, ref into v_pid, v_ref;
  insert into proposal_versions (proposal_id, version_no, created_by, updated_by) values (v_pid, 1, auth.uid(), auth.uid())
  returning id into v_vid;
  perform proposal_write_draft(v_vid, p, true);
  perform log_event('PROPOSAL_CREATED', null, 'proposal', v_pid, jsonb_build_object('lead_id', p_lead, 'ref', v_ref));
  return v_pid;
end $$;

-- Save the current draft version. p_seen_at is the updated_at the editor loaded: a save over someone
-- else's newer save is refused (draft_changed).
create or replace function public.save_proposal_draft(p_version uuid, p jsonb, p_seen_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; r approval_requests; v_acc int;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can prepare proposals.');
  v := proposal_lock(p_version);
  perform proposal_check_current(v, 'changed');
  -- D-5: once a version is accepted, no version of the proposal is changed, asked for or sent
  select max(version_no) into v_acc from proposal_versions where proposal_id = v.proposal_id and outcome = 'accepted';
  if v_acc is not null then
    perform refuse('proposal_accepted', format('Version %s was accepted. Start a new proposal for a changed deal.', v_acc));
  end if;
  if v.sent_at is not null then
    perform refuse('version_not_draft', format('%s already marked this version as sent at %s, so it can''t be changed. Your changes weren''t saved.',
                                               staff_name(v.sent_by), ist_time_text(v.sent_at)));
  end if;
  if v.frozen_at is not null then
    select * into r from approval_requests
     where target_type = 'proposal_version' and target_id = v.proposal_id and target_version = v.version_no
     order by requested_at limit 1;
    perform refuse('version_not_draft', format('%s already asked for approval of this version at %s, so it can''t be changed. Your changes weren''t saved.',
                                               staff_name(r.requested_by), ist_time_text(r.requested_at)));
  end if;
  if p_seen_at is distinct from v.updated_at then
    perform refuse('draft_changed', format('%s saved changes to this draft at %s. Your changes weren''t saved. See the latest, then make your changes again.',
                                           staff_name(v.updated_by), ist_time_text(v.updated_at)));
  end if;
  perform proposal_write_draft(p_version, p, true);
  perform proposal_settle_approvals(v.proposal_id, format('Version %s changed the prices or terms', v.version_no));
end $$;

-- Start the next version as a draft copy of the current one, checked against today's tariff: lines at tariff
-- move to today's price, own prices stay; the same for the deposit and the notice. Returns the new version's id.
create or replace function public.start_proposal_version(p_proposal uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare pr proposals; v_stage text; cur proposal_versions; latest proposal_versions; v_who uuid; v_new uuid; v_no int;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can prepare proposals.');
  select * into pr from proposals where id = p_proposal;
  perform require(found, 'Proposal not found.');
  select stage into v_stage from leads where id = pr.lead_id for update;
  if not public.is_open_stage(v_stage) then
    perform refuse('lead_closed', 'This lead was closed, so the proposal can''t be sent. Reopen the lead first.');
  end if;
  select * into cur from proposal_versions where proposal_id = p_proposal and version_no = proposal_current_no(p_proposal) for update;
  if cur.discarded_at is not null then
    perform refuse('proposal_discarded', 'This proposal was discarded. Start a new proposal instead.');
  end if;
  if cur.frozen_at is null then
    perform refuse('draft_exists', format('%s already started version %s at %s.', staff_name(cur.created_by), cur.version_no,
                                          ist_time_text(cur.created_at)));
  end if;
  v_who := proposal_waiting_requester(cur);
  if v_who is not null then
    perform refuse('approval_waiting_exists', staff_name(v_who) || ' already asked for approval of this version.');
  end if;
  -- D-5: an accepted proposal is final; a changed deal is a new proposal
  select * into latest from proposal_versions where proposal_id = p_proposal and sent_at is not null order by version_no desc limit 1;
  if latest.outcome = 'accepted' then
    perform refuse('proposal_accepted', format('Version %s was accepted. Start a new proposal for a changed deal.', latest.version_no));
  end if;
  select max(version_no) + 1 into v_no from proposal_versions where proposal_id = p_proposal;
  insert into proposal_versions (proposal_id, version_no, created_by, updated_by, carried_approval_id)
  values (p_proposal, v_no, auth.uid(), auth.uid(), proposal_applicable_approval(cur))
  returning id into v_new;
  perform proposal_write_draft(v_new, jsonb_build_object(
    'lines', (select jsonb_agg(jsonb_build_object('service_code', service_code, 'location_id', location_id, 'quantity', quantity,
                                                  'price_paise', case when price_paise = tariff_paise then null else price_paise end)
                               order by position)
                from proposal_lines where version_id = cur.id),
    'deposit_paise', case when cur.deposit_paise = cur.tariff_deposit_paise then null else cur.deposit_paise end,
    'notice_months', case when cur.notice_months = cur.tariff_notice_months then null else cur.notice_months end,
    'term_months', cur.term_months, 'availability_note', cur.availability_note), false);
  perform proposal_settle_approvals(p_proposal, format('Version %s started on a changed tariff', v_no));
  return v_new;
end $$;

-- Ask the super admins to approve the current version (one request per version; 04's interface)
create or replace function public.request_proposal_approval(p_version uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; pr proposals; v_who uuid; v_id uuid; v_acc int;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can ask for approval.');
  v := proposal_lock(p_version);
  select * into pr from proposals where id = v.proposal_id;
  -- a sent version answers already_sent whether or not it is current (the view's send_blocker order)
  if v.sent_at is not null then
    perform refuse('already_sent', format('%s already marked this version sent at %s. Nothing was changed.',
                                          staff_name(v.sent_by), ist_time_text(v.sent_at)));
  end if;
  perform proposal_check_current(v, 'changed');
  -- D-5: once a version is accepted, no version of the proposal is changed, asked for or sent
  select max(version_no) into v_acc from proposal_versions where proposal_id = v.proposal_id and outcome = 'accepted';
  if v_acc is not null then
    perform refuse('proposal_accepted', format('Version %s was accepted. Start a new proposal for a changed deal.', v_acc));
  end if;
  if v.approval_type is null then
    perform refuse('approval_not_needed', 'This version is at tariff now, so it doesn''t need approval. Close this, then copy or print it and mark it sent.');
  end if;
  v_who := proposal_waiting_requester(v);
  if v_who is not null then
    perform refuse('approval_waiting_exists', staff_name(v_who) || ' already asked for approval of this version.');
  end if;
  if proposal_applicable_approval(v) is not null then
    perform refuse('already_approved', 'This version is already approved. Copy or print it and mark it sent.');
  end if;
  perform proposal_check_ready(v);
  perform require(length(trim(coalesce(p_reason, ''))) >= 10, 'Add a reason of at least 10 characters to send.');
  perform set_reason(trim(p_reason));
  if v.frozen_at is null then
    update proposal_versions set frozen_at = now() where id = p_version;
  end if;
  v_id := insert_approval_request(v.approval_type, pr.lead_id, 'proposal_version', v.proposal_id, v.version_no, null,
                                  v.approval_terms, trim(p_reason));
  perform lead_note(pr.lead_id, format('Proposal %s, version %s: asked %s for approval: %s', pr.ref, v.version_no,
                                       other_super_admins(auth.uid()), trim(p_reason)));
  return v_id;
end $$;

-- Staff sent the current version themselves: freeze it, store the plan, move the lead (Q5, Q6)
create or replace function public.mark_proposal_sent(p_version uuid, p_valid_until date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; pr proposals; v_app uuid; v_valid date; v_days int[]; v_today date := public.today_ist(); v_acc int;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can send proposals.');
  v := proposal_lock(p_version);
  select * into pr from proposals where id = v.proposal_id;
  -- a sent version answers already_sent whether or not it is current (the view's send_blocker order)
  if v.sent_at is not null then
    perform refuse('already_sent', format('%s already marked this version sent at %s. Nothing was changed.',
                                          staff_name(v.sent_by), ist_time_text(v.sent_at)));
  end if;
  perform proposal_check_current(v, 'sent');
  -- D-5: once a version is accepted, no version of the proposal is changed, asked for or sent
  select max(version_no) into v_acc from proposal_versions where proposal_id = v.proposal_id and outcome = 'accepted';
  if v_acc is not null then
    perform refuse('proposal_accepted', format('Version %s was accepted. Start a new proposal for a changed deal.', v_acc));
  end if;
  if proposal_waiting_requester(v) is not null then
    perform refuse('approval_waiting_exists', staff_name(proposal_waiting_requester(v)) || ' already asked for approval of this version.');
  end if;
  perform proposal_check_ready(v);
  if v.approval_type is not null then
    v_app := proposal_applicable_approval(v);
    if v_app is null then
      perform refuse('approval_needed', format('This version needs an approval before it can be sent. %s haven''t approved it, or the approval was cancelled.',
                                               other_super_admins(auth.uid())));
    end if;
  end if;
  v_valid := coalesce(p_valid_until, v_today + public.setting_int('proposal_validity_days', 30));
  if v_valid <= v_today or v_valid > v_today + 120 then
    perform refuse('date_out_of_range', format('Pick a valid-until date between %s and %s.', ist_date_text(v_today + 1), ist_date_text(v_today + 120)));
  end if;
  perform require(length(coalesce(p_note, '')) <= 1000, 'Keep the note under 1,000 characters.');
  select array_agg((x #>> '{}')::int order by (x #>> '{}')::int) into v_days
    from settings, jsonb_array_elements(value) x where key = 'followup_days_after_proposal';
  v_days := coalesce(v_days, '{2,5,10,20}'::int[]);
  perform set_reason(format('Proposal %s, version %s marked sent', pr.ref, v.version_no));
  update proposal_versions
     set frozen_at = coalesce(frozen_at, now()), sent_at = now(), sent_by = auth.uid(), sent_on = v_today,
         valid_until = v_valid, followup_days = v_days, approval_id = v_app
   where id = p_version;
  update leads
     set stage = 'proposal_sent', stage_changed_at = case when stage = 'proposal_sent' then stage_changed_at else now() end,
         next_followup = v_today + v_days[1], updated_at = now()
   where id = pr.lead_id;
  perform lead_note(pr.lead_id, format('Proposal %s, version %s marked sent. Valid until %s. Next follow-up %s.%s', pr.ref, v.version_no,
                                       ist_date_text(v_valid), ist_date_text(v_today + v_days[1]),
                                       case when coalesce(trim(p_note), '') <> '' then ' ' || trim(p_note) else '' end));
  perform log_event('PROPOSAL_SENT', null, 'proposal_version', p_version,
                    jsonb_build_object('lead_id', pr.lead_id, 'proposal_id', pr.id, 'version_no', v.version_no, 'sent_on', v_today,
                                       'valid_until', v_valid, 'followup_days', to_jsonb(v_days), 'approval_id', v_app));
  perform proposal_settle_approvals(pr.id, format('Version %s was sent instead', v.version_no));
end $$;

-- The client accepted or declined the latest sent version (Q7). Recorded once; not after it expired (D-7).
create or replace function public.record_proposal_outcome(p_version uuid, p_outcome text, p_reason text, p_detail text, p_note text)
returns void
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; pr proposals; v_later int; ri ref_items; v_text text;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can record outcomes.');
  v := proposal_lock(p_version);
  select * into pr from proposals where id = v.proposal_id;
  perform require(p_outcome in ('accepted', 'declined'), 'Choose accepted or declined.');
  if v.sent_at is null then
    perform refuse('not_sent', 'Only a sent version can be accepted or declined.');
  end if;
  if v.outcome is not null then
    perform refuse('outcome_recorded', format('%s already recorded "%s" for this version at %s. Nothing was changed.',
                                              staff_name(v.outcome_by), v.outcome, ist_time_text(v.outcome_at)));
  end if;
  select max(version_no) into v_later from proposal_versions
   where proposal_id = v.proposal_id and sent_at is not null and version_no > v.version_no;
  if v_later is not null then
    perform refuse('version_not_current', format('Version %s is newer, so this version can''t be changed.', v_later));
  end if;
  if v.valid_until < public.today_ist() then
    perform refuse('proposal_expired', format('This version expired on %s, so it can''t be %s. Make changes to send a new version.',
                                              ist_date_text(v.valid_until), p_outcome));
  end if;
  if p_outcome = 'declined' then
    select * into ri from ref_items where list = 'lost_reason' and code = p_reason and active;
    perform require(found, 'Pick a reason.');
    perform require(not ri.needs_detail or length(trim(coalesce(p_detail, ''))) >= 2, 'Add the detail.');
  end if;
  perform require(length(trim(coalesce(p_note, ''))) between 3 and 1000, 'Add a note of at least 3 characters.');
  perform set_reason(trim(p_note));
  update proposal_versions
     set outcome = p_outcome, outcome_at = now(), outcome_by = auth.uid(),
         outcome_reason = case when p_outcome = 'declined' then p_reason end,
         outcome_detail = case when p_outcome = 'declined' then nullif(trim(coalesce(p_detail, '')), '') end,
         outcome_note = trim(p_note)
   where id = p_version;
  update leads set stage = 'in_discussion', stage_changed_at = now(), updated_at = now()
   where id = pr.lead_id and stage <> 'in_discussion';
  v_text := case when p_outcome = 'accepted'
                 then format('Proposal %s, version %s accepted: %s', pr.ref, v.version_no, trim(p_note))
                 else format('Proposal %s, version %s declined (%s%s): %s', pr.ref, v.version_no, ri.label,
                             case when coalesce(trim(p_detail), '') <> '' then ': ' || trim(p_detail) else '' end, trim(p_note)) end;
  perform lead_note(pr.lead_id, v_text);
  perform log_event(case p_outcome when 'accepted' then 'PROPOSAL_ACCEPTED' else 'PROPOSAL_DECLINED' end, null, 'proposal_version',
                    p_version, jsonb_build_object('lead_id', pr.lead_id, 'proposal_id', pr.id, 'version_no', v.version_no,
                                                  'reason', case when p_outcome = 'declined' then p_reason end));
end $$;

-- Discard what was never sent (Q10): every unsent version after the latest sent one, or the whole proposal if
-- nothing was ever sent. They stay, marked discarded; the latest sent version becomes current again.
create or replace function public.discard_proposal_version(p_version uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; pr proposals; v_sent int; v_why text := nullif(trim(coalesce(p_reason, '')), '');
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can discard proposals.');
  v := proposal_lock(p_version);
  select * into pr from proposals where id = v.proposal_id;
  -- a sent version answers already_sent whether or not it is current (the view's send_blocker order)
  if v.sent_at is not null then
    perform refuse('already_sent', format('%s already marked this version sent at %s. Nothing was changed.',
                                          staff_name(v.sent_by), ist_time_text(v.sent_at)));
  end if;
  perform proposal_check_current(v, 'changed');
  if proposal_waiting_requester(v) is not null then
    perform refuse('approval_waiting_exists', staff_name(proposal_waiting_requester(v)) || ' already asked for approval of this version.');
  end if;
  perform require(length(coalesce(v_why, '')) <= 1000, 'Keep the reason under 1,000 characters.');
  select max(version_no) into v_sent from proposal_versions where proposal_id = pr.id and sent_at is not null;
  perform set_reason(coalesce(v_why, 'Discarded'));
  update proposal_versions set discarded_at = now(), discarded_by = auth.uid(), discard_reason = v_why
   where proposal_id = pr.id and discarded_at is null and sent_at is null and version_no > coalesce(v_sent, 0);
  perform lead_note(pr.lead_id, case when v_sent is null then format('Proposal %s discarded', pr.ref)
                                     else format('Proposal %s, version %s discarded', pr.ref, v.version_no) end
                                || coalesce(': ' || v_why, ''));
  perform log_event('PROPOSAL_DISCARDED', null, 'proposal_version', p_version,
                    jsonb_build_object('lead_id', pr.lead_id, 'proposal_id', pr.id, 'version_no', v.version_no,
                                       'whole_proposal', v_sent is null));
  perform proposal_settle_approvals(pr.id, case when v_sent is null then 'The proposal was discarded'
                                                else format('Version %s was discarded', v.version_no) end);
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Row-level security and privileges
-- ════════════════════════════════════════════════════════════════════════
do $$ declare t text; begin
  foreach t in array array['proposals', 'proposal_versions', 'proposal_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists require_aal2 on public.%I', t);
    execute format('create policy require_aal2 on public.%I as restrictive for all to authenticated using ((select public.is_aal2()))', t);
    execute format('drop policy if exists staff_read on public.%I', t);
    execute format('create policy staff_read on public.%I for select to authenticated using ((select public.is_staff()))', t);
  end loop;
end $$;

revoke all on public.proposals, public.proposal_versions, public.proposal_lines, public.proposal_version_overview,
  public.proposal_price_list from anon, authenticated, service_role;
grant select on public.proposals, public.proposal_versions, public.proposal_lines, public.proposal_version_overview,
  public.proposal_price_list to authenticated;
revoke all on sequence public.proposal_ref_seq from anon, authenticated, service_role;

revoke all on function public.proposal_guard(), public.proposal_version_guard(), public.proposal_line_guard(),
  public.proposal_approval_decided(), public.price_basis_word(text), public.proposal_current_no(uuid),
  public.proposal_lock(uuid), public.proposal_check_current(public.proposal_versions, text),
  public.proposal_waiting_requester(public.proposal_versions), public.proposal_applicable_approval(public.proposal_versions),
  public.proposal_commercial_key(uuid), public.proposal_min_text(text, int, text, boolean),
  public.proposal_check_ready(public.proposal_versions), public.proposal_write_draft(uuid, jsonb, boolean),
  public.proposal_settle_approvals(uuid, text)
  from public, anon, authenticated, service_role;
-- price_basis_word is read by proposal_price_list, so its readers need it (immutable, no data)
grant execute on function public.price_basis_word(text) to authenticated;
do $$ declare f text; begin
  foreach f in array array[
    'public.create_proposal(uuid, jsonb)', 'public.save_proposal_draft(uuid, jsonb, timestamptz)',
    'public.start_proposal_version(uuid)', 'public.request_proposal_approval(uuid, text)',
    'public.mark_proposal_sent(uuid, date, text)', 'public.record_proposal_outcome(uuid, text, text, text, text)',
    'public.discard_proposal_version(uuid, text)'] loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
