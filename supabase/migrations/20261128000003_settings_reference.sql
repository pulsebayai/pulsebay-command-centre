-- Pulsebay Command Centre — release 1a, step 2: settings and reference data
--   * Location details: address, manager, map and photo links, amenities
--   * Operating entities (who signs and bills) and dated billing models per location (PRD 6.8)
--   * Landlords and their locations
--   * Service catalogue and versioned tariffs with effective dates (PRD 6.3)
--   * Lead sources, lost reasons, aggregators and consultants (PRD 6.2)
--   * Follow-up day counts and holidays, with working-day helpers (PRD 7.5)
--
-- Only super admins change any of this (PRD 4.1, 4.3). Prices, deposits and billing models are
-- never edited in place: a change ends the current version and starts a new one.
-- Money is stored in paise. Runs in one transaction and is safe to run twice.

begin;

-- ════════════════════════════════════════════════════════════════════════
-- Location details
-- ════════════════════════════════════════════════════════════════════════
alter table public.locations add column if not exists address       text not null default '';
alter table public.locations add column if not exists maps_url      text;
alter table public.locations add column if not exists photos_url    text;
alter table public.locations add column if not exists manager_name  text not null default '';
alter table public.locations add column if not exists manager_phone text not null default '';
alter table public.locations add column if not exists amenities     text[] not null default '{}';
alter table public.locations add column if not exists updated_at    timestamptz not null default now();

drop trigger if exists locations_audit on public.locations;
create trigger locations_audit after insert or update or delete on public.locations
  for each row execute function public.audit_row('id');

-- Location links on people are credited to the inviter too (see migration 2)
create or replace function public.audit_user_locations() returns trigger
language plpgsql security definer set search_path = public as $$ begin
  insert into audit_events (actor, action, entity, entity_id, before, after, reason, ip)
  values (coalesce(nullif(current_setting('pb.actor', true), '')::uuid, auth.uid()),
          case when tg_op = 'INSERT' then 'location_added' else 'location_removed' end,
          'staff_users', coalesce(new.user_id, old.user_id)::text,
          case when tg_op = 'DELETE' then jsonb_build_object('location_id', old.location_id) end,
          case when tg_op = 'INSERT' then jsonb_build_object('location_id', new.location_id) end,
          nullif(current_setting('pb.reason', true), ''), public.request_ip());
  return coalesce(new, old);
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Operating entities and billing models
-- ════════════════════════════════════════════════════════════════════════
create table if not exists public.operating_entities (
  id                   uuid primary key default gen_random_uuid(),
  code                 text not null unique check (code ~ '^[A-Z0-9]{2,8}$'),
  legal_name           text not null check (length(trim(legal_name)) >= 2),
  kind                 text not null check (kind in ('private_limited', 'llp', 'partnership', 'proprietorship', 'other')),
  gstin                text check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  pan                  text check (pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  cin                  text,
  address              text not null default '',
  bank_account_name    text,
  bank_name            text,
  bank_account_no      text check (bank_account_no ~ '^[0-9]{6,20}$'),
  bank_ifsc            text check (bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  notes                text not null default '',
  details_confirmed_at timestamptz,
  details_confirmed_by uuid,
  active               boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create table if not exists public.location_billing_models (
  id                  uuid primary key default gen_random_uuid(),
  location_id         uuid not null references public.locations on delete restrict,
  operating_entity_id uuid not null references public.operating_entities on delete restrict,
  model               text not null check (model in ('pulsebay_billed', 'partner_billed')),
  effective_from      date not null,
  effective_to        date check (effective_to is null or effective_to >= effective_from),
  zoho_org_id         text,
  note                text not null default '',
  reason              text not null default '',
  created_by          uuid,
  created_at          timestamptz not null default now(),
  unique (location_id, effective_from)
);
create index if not exists location_billing_models_loc_idx on public.location_billing_models (location_id, effective_from desc);

-- ════════════════════════════════════════════════════════════════════════
-- Landlords
-- ════════════════════════════════════════════════════════════════════════
create table if not exists public.landlords (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) >= 2),
  firm_name  text not null default '',
  phone      text not null default '',
  email      text not null default '',
  notes      text not null default '',
  -- What this landlord may see financially; set to match their agreement (used from release 1d)
  financial_visibility jsonb not null default '{"invoice_periods": false, "deposits_due": false}',
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.landlord_locations (
  landlord_id uuid not null references public.landlords on delete cascade,
  location_id uuid not null references public.locations on delete restrict,
  primary key (landlord_id, location_id)
);

-- ════════════════════════════════════════════════════════════════════════
-- Service catalogue and versioned tariffs
-- ════════════════════════════════════════════════════════════════════════
create table if not exists public.services (
  code                  text primary key check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  name                  text not null check (length(trim(name)) >= 2),
  term                  text not null check (term in ('long', 'short')),   -- long-term plan or short-term booking
  price_basis           text not null check (price_basis in ('per_seat', 'per_cabin', 'per_desk', 'per_room', 'per_office', 'flat')),
  existing_clients_only boolean not null default false,
  description           text not null default '',
  sort                  int not null default 0,
  active                boolean not null default true,
  created_at            timestamptz not null default now()
);

create table if not exists public.tariffs (
  id                    uuid primary key default gen_random_uuid(),
  service_code          text not null references public.services on delete restrict,
  location_id           uuid references public.locations on delete restrict,   -- null = every location
  unit                  text not null check (unit in ('month', 'hour', 'day', 'week')),
  price_paise           bigint not null check (price_paise > 0),
  gst_percent           numeric(5,2) not null default 18 check (gst_percent between 0 and 40),
  deposit_kind          text not null default 'none' check (deposit_kind in ('none', 'months', 'fixed')),
  deposit_months        numeric(4,1) check (deposit_months > 0),
  deposit_paise         bigint check (deposit_paise > 0),
  notice_months         numeric(4,1) check (notice_months >= 0),
  min_commitment_months int not null default 0 check (min_commitment_months >= 0),
  min_quantity          int not null default 1 check (min_quantity >= 1),
  capacity_note         text not null default '',
  effective_from        date not null,
  effective_to          date check (effective_to is null or effective_to >= effective_from),
  reason                text not null default '',
  created_by            uuid,
  created_at            timestamptz not null default now(),
  constraint tariff_deposit_shape check (
    (deposit_kind = 'none'   and deposit_months is null and deposit_paise is null) or
    (deposit_kind = 'months' and deposit_months is not null and deposit_paise is null) or
    (deposit_kind = 'fixed'  and deposit_paise is not null and deposit_months is null))
);
create unique index if not exists tariffs_version_uq on public.tariffs
  (service_code, coalesce(location_id, '00000000-0000-0000-0000-000000000000'::uuid), unit, effective_from);

-- Versions can't be rewritten: the only change allowed is setting the end date of an open version
create or replace function public.versioned_row_guard() returns trigger
language plpgsql as $$
begin
  -- cancel_scheduled_* may remove a version that never started and reopen the one before it
  if current_setting('pb.version_cancel', true) = 'on' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    raise exception 'Past versions are kept. End this version instead of deleting it.' using errcode = '42501';
  end if;
  if old.effective_to is not null or
     (to_jsonb(new) - 'effective_to') is distinct from (to_jsonb(old) - 'effective_to') then
    raise exception 'A saved version can''t be changed. Start a new version instead.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists tariffs_guard on public.tariffs;
create trigger tariffs_guard before update or delete on public.tariffs
  for each row execute function public.versioned_row_guard();
drop trigger if exists location_billing_models_guard on public.location_billing_models;
create trigger location_billing_models_guard before update or delete on public.location_billing_models
  for each row execute function public.versioned_row_guard();

-- ════════════════════════════════════════════════════════════════════════
-- Lead lists, aggregators and consultants, holidays
-- ════════════════════════════════════════════════════════════════════════
create table if not exists public.ref_items (
  list         text not null check (list in ('lead_source', 'lost_reason')),
  code         text not null check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  label        text not null check (length(trim(label)) >= 2),
  needs_detail boolean not null default false,    -- e.g. "Other" needs remarks
  detail_hint  text not null default '',          -- what to ask for, e.g. "Which space?"
  sort         int not null default 0,
  active       boolean not null default true,
  primary key (list, code)
);

create table if not exists public.aggregators (
  id           uuid primary key default gen_random_uuid(),
  name         text not null unique check (length(trim(name)) >= 2),
  kind         text not null check (kind in ('aggregator', 'consultant')),
  contact_name text not null default '',
  phone        text not null default '',
  email        text not null default '',
  notes        text not null default '',
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists public.holidays (
  day  date primary key,
  name text not null check (length(trim(name)) >= 2)
);

-- Working days skip Sundays and holidays (PRD 7.5)
create or replace function public.is_working_day(p_day date) returns boolean
language sql stable security definer set search_path = public as $$
  select extract(isodow from p_day) <> 7 and not exists (select 1 from holidays where day = p_day)
$$;

create or replace function public.add_working_days(p_from date, p_days int) returns date
language plpgsql stable security definer set search_path = public as $$
declare d date := p_from; n int := 0;
begin
  if p_days <= 0 then return p_from; end if;
  while n < p_days loop
    d := d + 1;
    if public.is_working_day(d) then n := n + 1; end if;
  end loop;
  return d;
end $$;

-- India date (tariff and billing dates are calendar dates in India)
create or replace function public.today_ist() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- ════════════════════════════════════════════════════════════════════════
-- Current versions (views respect the reader's own access rules)
-- ════════════════════════════════════════════════════════════════════════
create or replace view public.current_tariffs with (security_invoker = true) as
  select t.* from public.tariffs t
   where t.effective_from <= public.today_ist() and (t.effective_to is null or t.effective_to >= public.today_ist());

create or replace view public.current_billing_models with (security_invoker = true) as
  select b.* from public.location_billing_models b
   where b.effective_from <= public.today_ist() and (b.effective_to is null or b.effective_to >= public.today_ist());

-- The tariff that applies to a service at a location on a date: a location's own price wins
create or replace function public.tariff_on(p_service text, p_location uuid, p_unit text, p_day date default null)
returns public.tariffs
language sql stable security definer set search_path = public as $$
  select t.* from tariffs t
   where public.is_staff()
     and t.service_code = p_service and t.unit = p_unit
     and (t.location_id = p_location or t.location_id is null)
     and t.effective_from <= coalesce(p_day, public.today_ist())
     and (t.effective_to is null or t.effective_to >= coalesce(p_day, public.today_ist()))
   order by (t.location_id is null), t.effective_from desc
   limit 1
$$;

-- ════════════════════════════════════════════════════════════════════════
-- Audit triggers
-- ════════════════════════════════════════════════════════════════════════
do $$ declare r record; begin
  for r in select * from (values ('operating_entities', 'id'), ('location_billing_models', 'id'), ('landlords', 'id'),
                                  ('landlord_locations', 'landlord_id'), ('services', 'code'), ('tariffs', 'id'),
                                  ('ref_items', 'code'), ('aggregators', 'id'), ('holidays', 'day')) v(t, pk) loop
    execute format('drop trigger if exists %I on public.%I', r.t || '_audit', r.t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row(%L)',
                   r.t || '_audit', r.t, r.pk);
  end loop;
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Actions (super admins only)
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.need_reason(p_reason text) returns void
language plpgsql as $$ begin
  perform public.require(length(trim(coalesce(p_reason, ''))) >= 3, 'Give a reason for the change.');
  perform public.set_reason(trim(p_reason));
end $$;

-- Locations ---------------------------------------------------------------
create or replace function public.save_location(p_id uuid, p_code text, p_name text, p_address text, p_maps_url text,
  p_photos_url text, p_manager_name text, p_manager_phone text, p_amenities text[], p_active boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id;
begin
  perform require(public.is_super(), 'Only a super admin can change locations.');
  perform require(length(trim(coalesce(p_name, ''))) >= 2, 'Enter the location name.');
  perform require(coalesce(p_maps_url, '') = '' or p_maps_url ~* '^https://', 'The map link must start with https://');
  perform require(coalesce(p_photos_url, '') = '' or p_photos_url ~* '^https://', 'The photo link must start with https://');
  if v_id is null then
    perform require(upper(trim(coalesce(p_code, ''))) ~ '^[A-Z0-9]{2,6}$', 'Give the location a short code of 2–6 capital letters or digits, like HQ.');
    insert into locations (code, name, address, maps_url, photos_url, manager_name, manager_phone, amenities, active, sort)
    values (upper(trim(p_code)), trim(p_name), trim(coalesce(p_address, '')), nullif(trim(p_maps_url), ''), nullif(trim(p_photos_url), ''),
            trim(coalesce(p_manager_name, '')), trim(coalesce(p_manager_phone, '')), coalesce(p_amenities, '{}'), coalesce(p_active, true),
            coalesce((select max(sort) + 1 from locations), 1))
    returning id into v_id;
  else
    update locations set name = trim(p_name), address = trim(coalesce(p_address, '')),
           maps_url = nullif(trim(p_maps_url), ''), photos_url = nullif(trim(p_photos_url), ''),
           manager_name = trim(coalesce(p_manager_name, '')), manager_phone = trim(coalesce(p_manager_phone, '')),
           amenities = coalesce(p_amenities, '{}'), active = coalesce(p_active, active), updated_at = now()
     where id = v_id;
    perform require(found, 'Location not found.');
  end if;
  return v_id;
end $$;

-- Operating entities ----------------------------------------------------------
create or replace function public.save_operating_entity(p_id uuid, p_code text, p_legal_name text, p_kind text,
  p_gstin text, p_pan text, p_cin text, p_address text, p_bank_account_name text, p_bank_name text,
  p_bank_account_no text, p_bank_ifsc text, p_notes text, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; cur operating_entities; v_gstin text := nullif(upper(trim(p_gstin)), '');
        v_pan text := nullif(upper(trim(p_pan)), ''); v_ifsc text := nullif(upper(trim(p_bank_ifsc)), '');
        v_acct text := nullif(regexp_replace(coalesce(p_bank_account_no, ''), '\s', '', 'g'), ''); v_same boolean;
begin
  perform require(public.is_super(), 'Only a super admin can change operating entities.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  perform need_reason(p_reason);
  perform require(v_gstin is null or v_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$', 'That GSTIN doesn''t look right. It has 15 characters, like 34AAACP1234A1Z5.');
  perform require(v_pan is null or v_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$', 'That PAN doesn''t look right. It has 10 characters, like AAACP1234A.');
  perform require(v_ifsc is null or v_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$', 'That IFSC doesn''t look right. It has 11 characters, like HDFC0001234.');
  perform require(v_acct is null or v_acct ~ '^[0-9]{6,20}$', 'The bank account number should be 6–20 digits.');
  if v_id is null then
    perform require(upper(trim(coalesce(p_code, ''))) ~ '^[A-Z0-9]{2,8}$', 'Give the entity a short code of 2–8 capital letters or digits.');
    insert into operating_entities (code, legal_name, kind, gstin, pan, cin, address, bank_account_name, bank_name,
                                    bank_account_no, bank_ifsc, notes)
    values (upper(trim(p_code)), trim(p_legal_name), p_kind, v_gstin, v_pan, nullif(upper(trim(p_cin)), ''), trim(coalesce(p_address, '')),
            nullif(trim(p_bank_account_name), ''), nullif(trim(p_bank_name), ''), v_acct, v_ifsc, trim(coalesce(p_notes, '')))
    returning id into v_id;
  else
    select * into cur from operating_entities where id = v_id;
    perform require(found, 'Entity not found.');
    -- changing the legal or bank particulars needs a fresh confirmation
    v_same := (cur.legal_name, cur.kind, cur.gstin, cur.pan, cur.cin, cur.address,
               cur.bank_account_name, cur.bank_name, cur.bank_account_no, cur.bank_ifsc)
              is not distinct from
              (trim(p_legal_name), p_kind, v_gstin, v_pan, nullif(upper(trim(p_cin)), ''), trim(coalesce(p_address, '')),
               nullif(trim(p_bank_account_name), ''), nullif(trim(p_bank_name), ''), v_acct, v_ifsc);
    update operating_entities set legal_name = trim(p_legal_name), kind = p_kind, gstin = v_gstin, pan = v_pan,
           cin = nullif(upper(trim(p_cin)), ''), address = trim(coalesce(p_address, '')),
           bank_account_name = nullif(trim(p_bank_account_name), ''), bank_name = nullif(trim(p_bank_name), ''),
           bank_account_no = v_acct, bank_ifsc = v_ifsc, notes = trim(coalesce(p_notes, '')), updated_at = now(),
           details_confirmed_at = case when v_same then cur.details_confirmed_at end,
           details_confirmed_by = case when v_same then cur.details_confirmed_by end
     where id = v_id;
  end if;
  return v_id;
end $$;

-- Legal and finance have checked the particulars (needed before a location can be switched to it)
create or replace function public.confirm_operating_entity(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare e operating_entities;
begin
  perform require(public.is_super(), 'Only a super admin can confirm entity details.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  select * into e from operating_entities where id = p_id;
  perform require(found, 'Entity not found.');
  perform require(e.gstin is not null and e.pan is not null, 'Add the GSTIN and PAN before confirming.');
  perform require(e.bank_account_no is not null and e.bank_ifsc is not null and e.bank_name is not null, 'Add the bank details before confirming.');
  perform require(length(trim(e.address)) >= 10, 'Add the registered address before confirming.');
  perform need_reason(coalesce(nullif(trim(p_note), ''), 'Checked with legal and finance'));
  update operating_entities set details_confirmed_at = now(), details_confirmed_by = auth.uid(), updated_at = now() where id = p_id;
end $$;

-- Billing models: dated, never overwritten (PRD 4.3: "after legal and finance confirm")
create or replace function public.set_billing_model(p_location uuid, p_entity uuid, p_model text, p_from date,
  p_zoho_org_id text, p_note text, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_open location_billing_models;
begin
  perform require(public.is_super(), 'Only a super admin can change a location''s billing.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  perform need_reason(p_reason);
  perform require(p_model in ('pulsebay_billed', 'partner_billed'), 'Pick Pulsebay-billed or partner-billed.');
  perform require(exists (select 1 from locations where id = p_location), 'Location not found.');
  perform require((select details_confirmed_at is not null from operating_entities where id = p_entity and active),
                  'Confirm this entity''s legal and bank details first.');
  perform require(p_from is not null and p_from >= public.today_ist(), 'The change can start today or later, not in the past.');
  perform require(not exists (select 1 from location_billing_models where location_id = p_location and effective_from >= p_from),
                  'A billing change already starts on or after that date.');
  select * into v_open from location_billing_models where location_id = p_location and effective_to is null;
  if found then
    perform require(v_open.operating_entity_id <> p_entity or v_open.model <> p_model
                    or coalesce(v_open.zoho_org_id, '') <> coalesce(trim(p_zoho_org_id), ''), 'That is already the current billing set-up.');
    update location_billing_models set effective_to = p_from - 1 where id = v_open.id;
  end if;
  insert into location_billing_models (location_id, operating_entity_id, model, effective_from, zoho_org_id, note, reason, created_by)
  values (p_location, p_entity, p_model, p_from, nullif(trim(p_zoho_org_id), ''), trim(coalesce(p_note, '')), trim(p_reason), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Landlords -------------------------------------------------------------------
create or replace function public.save_landlord(p_id uuid, p_name text, p_firm_name text, p_phone text, p_email text,
  p_notes text, p_location_ids uuid[], p_active boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id;
begin
  perform require(public.is_super(), 'Only a super admin can change landlords.');
  perform require(length(trim(coalesce(p_name, ''))) >= 2, 'Enter the landlord''s name.');
  perform require(coalesce(trim(p_email), '') = '' or lower(trim(p_email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$', 'Enter a valid email or leave it blank.');
  if v_id is null then
    insert into landlords (name, firm_name, phone, email, notes, active)
    values (trim(p_name), trim(coalesce(p_firm_name, '')), trim(coalesce(p_phone, '')), lower(trim(coalesce(p_email, ''))),
            trim(coalesce(p_notes, '')), coalesce(p_active, true))
    returning id into v_id;
  else
    update landlords set name = trim(p_name), firm_name = trim(coalesce(p_firm_name, '')), phone = trim(coalesce(p_phone, '')),
           email = lower(trim(coalesce(p_email, ''))), notes = trim(coalesce(p_notes, '')), active = coalesce(p_active, active),
           updated_at = now()
     where id = v_id;
    perform require(found, 'Landlord not found.');
  end if;
  delete from landlord_locations where landlord_id = v_id and location_id <> all (coalesce(p_location_ids, '{}'));
  insert into landlord_locations (landlord_id, location_id)
  select v_id, unnest(coalesce(p_location_ids, '{}')) on conflict do nothing;
  return v_id;
end $$;

-- Services and tariffs ----------------------------------------------------------
create or replace function public.save_service(p_code text, p_name text, p_term text, p_price_basis text,
  p_existing_clients_only boolean, p_description text, p_active boolean) returns text
language plpgsql security definer set search_path = public as $$
declare v_code text := lower(trim(coalesce(p_code, '')));
begin
  perform require(public.is_super(), 'Only a super admin can change services.');
  perform require(length(trim(coalesce(p_name, ''))) >= 2, 'Enter the service name.');
  if v_code = '' then v_code := trim(both '_' from regexp_replace(lower(trim(p_name)), '[^a-z0-9]+', '_', 'g')); end if;
  perform require(v_code ~ '^[a-z][a-z0-9_]{1,39}$', 'Give the service a name that starts with a letter.');
  insert into services (code, name, term, price_basis, existing_clients_only, description, active, sort)
  values (v_code, trim(p_name), p_term, p_price_basis, coalesce(p_existing_clients_only, false), trim(coalesce(p_description, '')),
          coalesce(p_active, true), coalesce((select max(sort) + 1 from services), 1))
  on conflict (code) do update set name = excluded.name, term = excluded.term, price_basis = excluded.price_basis,
          existing_clients_only = excluded.existing_clients_only, description = excluded.description, active = excluded.active;
  return v_code;
end $$;

-- Start a new tariff version; the current one for the same service, location and unit ends the day before
create or replace function public.set_tariff(p_service text, p_location uuid, p_unit text, p_price_paise bigint,
  p_deposit_kind text, p_deposit_months numeric, p_deposit_paise bigint, p_notice_months numeric,
  p_min_commitment_months int, p_min_quantity int, p_capacity_note text, p_gst_percent numeric,
  p_effective_from date, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_open tariffs;
begin
  perform require(public.is_super(), 'Only a super admin can set tariffs.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  perform need_reason(p_reason);
  perform require(exists (select 1 from services where code = p_service and active), 'Pick an active service.');
  perform require(p_location is null or exists (select 1 from locations where id = p_location), 'Location not found.');
  perform require(coalesce(p_price_paise, 0) > 0, 'Enter a price above zero.');
  perform require(p_deposit_kind <> 'months' or coalesce(p_deposit_months, 0) > 0, 'Enter how many months of deposit.');
  perform require(p_deposit_kind <> 'fixed' or coalesce(p_deposit_paise, 0) > 0, 'Enter the deposit amount.');
  perform require(p_effective_from is not null and p_effective_from >= public.today_ist(), 'A new price can start today or later, not in the past.');
  perform require(not exists (select 1 from tariffs where service_code = p_service and location_id is not distinct from p_location
                                 and unit = p_unit and effective_from >= p_effective_from),
                  'A price change already starts on or after that date for this service.');
  select * into v_open from tariffs
   where service_code = p_service and location_id is not distinct from p_location and unit = p_unit and effective_to is null;
  if found then update tariffs set effective_to = p_effective_from - 1 where id = v_open.id; end if;
  insert into tariffs (service_code, location_id, unit, price_paise, gst_percent, deposit_kind, deposit_months, deposit_paise,
                       notice_months, min_commitment_months, min_quantity, capacity_note, effective_from, reason, created_by)
  values (p_service, p_location, p_unit, p_price_paise, coalesce(p_gst_percent, 18), p_deposit_kind,
          case when p_deposit_kind = 'months' then p_deposit_months end,
          case when p_deposit_kind = 'fixed' then p_deposit_paise end,
          p_notice_months, coalesce(p_min_commitment_months, 0), greatest(coalesce(p_min_quantity, 1), 1),
          trim(coalesce(p_capacity_note, '')), p_effective_from, trim(p_reason), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Stop offering a price (for example a location's own price, so the all-locations price applies again)
create or replace function public.end_tariff(p_id uuid, p_last_day date, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t tariffs;
begin
  perform require(public.is_super(), 'Only a super admin can end a tariff.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  perform need_reason(p_reason);
  select * into t from tariffs where id = p_id;
  perform require(found and t.effective_to is null, 'This price has already ended.');
  perform require(t.effective_from <= public.today_ist(), 'This price hasn''t started yet. Cancel it instead.');
  perform require(p_last_day >= public.today_ist(), 'The last day can be today or later, not in the past.');
  update tariffs set effective_to = p_last_day where id = p_id;
end $$;

-- Cancel a price that hasn't started yet; the version before it carries on
create or replace function public.cancel_scheduled_tariff(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t tariffs;
begin
  perform require(public.is_super(), 'Only a super admin can cancel a scheduled price.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  perform need_reason(p_reason);
  select * into t from tariffs where id = p_id;
  perform require(found and t.effective_from > public.today_ist(), 'Only a price that hasn''t started yet can be cancelled.');
  perform require(not exists (select 1 from tariffs where service_code = t.service_code and location_id is not distinct from t.location_id
                                 and unit = t.unit and effective_from > t.effective_from), 'Cancel the later scheduled price first.');
  perform set_config('pb.version_cancel', 'on', true);
  delete from tariffs where id = p_id;
  update tariffs set effective_to = null
   where service_code = t.service_code and location_id is not distinct from t.location_id and unit = t.unit
     and effective_to = t.effective_from - 1;
  perform set_config('pb.version_cancel', '', true);
end $$;

-- Cancel a billing change that hasn't started yet
create or replace function public.cancel_scheduled_billing_model(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare b location_billing_models;
begin
  perform require(public.is_super(), 'Only a super admin can cancel a scheduled billing change.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  perform need_reason(p_reason);
  select * into b from location_billing_models where id = p_id;
  perform require(found and b.effective_from > public.today_ist(), 'Only a change that hasn''t started yet can be cancelled.');
  perform require(not exists (select 1 from location_billing_models where location_id = b.location_id and effective_from > b.effective_from),
                  'Cancel the later scheduled change first.');
  perform set_config('pb.version_cancel', 'on', true);
  delete from location_billing_models where id = p_id;
  update location_billing_models set effective_to = null where location_id = b.location_id and effective_to = b.effective_from - 1;
  perform set_config('pb.version_cancel', '', true);
end $$;

-- Lists, aggregators, holidays ---------------------------------------------------
create or replace function public.save_ref_item(p_list text, p_code text, p_label text, p_needs_detail boolean,
  p_detail_hint text, p_active boolean) returns text
language plpgsql security definer set search_path = public as $$
declare v_code text := lower(trim(coalesce(p_code, '')));
begin
  perform require(public.is_super(), 'Only a super admin can change these lists.');
  perform require(p_list in ('lead_source', 'lost_reason'), 'Unknown list.');
  perform require(length(trim(coalesce(p_label, ''))) >= 2, 'Enter a label.');
  perform require(not coalesce(p_needs_detail, false) or length(trim(coalesce(p_detail_hint, ''))) >= 2,
                  'Say what staff should be asked for, e.g. "Which space?"');
  if v_code = '' then v_code := trim(both '_' from regexp_replace(lower(trim(p_label)), '[^a-z0-9]+', '_', 'g')); end if;
  perform require(v_code ~ '^[a-z][a-z0-9_]{1,39}$', 'The label must start with a letter.');
  insert into ref_items (list, code, label, needs_detail, detail_hint, active, sort)
  values (p_list, v_code, trim(p_label), coalesce(p_needs_detail, false), trim(coalesce(p_detail_hint, '')), coalesce(p_active, true),
          coalesce((select max(sort) + 1 from ref_items where list = p_list), 1))
  on conflict (list, code) do update set label = excluded.label, needs_detail = excluded.needs_detail,
          detail_hint = excluded.detail_hint, active = excluded.active;
  return v_code;
end $$;

create or replace function public.save_aggregator(p_id uuid, p_name text, p_kind text, p_contact_name text, p_phone text,
  p_email text, p_notes text, p_active boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id;
begin
  perform require(public.is_super(), 'Only a super admin can change aggregators and consultants.');
  perform require(length(trim(coalesce(p_name, ''))) >= 2, 'Enter the name.');
  perform require(p_kind in ('aggregator', 'consultant'), 'Pick aggregator or property consultant.');
  perform require(not exists (select 1 from aggregators where lower(name) = lower(trim(p_name)) and id is distinct from v_id),
                  'There is already one with that name.');
  if v_id is null then
    insert into aggregators (name, kind, contact_name, phone, email, notes, active)
    values (trim(p_name), p_kind, trim(coalesce(p_contact_name, '')), trim(coalesce(p_phone, '')), lower(trim(coalesce(p_email, ''))),
            trim(coalesce(p_notes, '')), coalesce(p_active, true))
    returning id into v_id;
  else
    update aggregators set name = trim(p_name), kind = p_kind, contact_name = trim(coalesce(p_contact_name, '')),
           phone = trim(coalesce(p_phone, '')), email = lower(trim(coalesce(p_email, ''))), notes = trim(coalesce(p_notes, '')),
           active = coalesce(p_active, active)
     where id = v_id;
    perform require(found, 'Not found.');
  end if;
  return v_id;
end $$;

create or replace function public.save_holiday(p_day date, p_name text) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform require(public.is_super(), 'Only a super admin can change holidays.');
  perform require(p_day is not null, 'Pick a date.');
  perform require(length(trim(coalesce(p_name, ''))) >= 2, 'Name the holiday.');
  insert into holidays (day, name) values (p_day, trim(p_name)) on conflict (day) do update set name = excluded.name;
end $$;

create or replace function public.remove_holiday(p_day date) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform require(public.is_super(), 'Only a super admin can change holidays.');
  delete from holidays where day = p_day;
end $$;

-- Follow-up rules and other app settings (only these keys can be changed from the app) ------
create or replace function public.set_setting(p_key text, p_value jsonb, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_ok boolean;
begin
  perform require(public.is_super(), 'Only a super admin can change settings.');
  perform need_reason(p_reason);
  v_ok := case p_key
    when 'followup_days_after_proposal' then jsonb_typeof(p_value) = 'array' and jsonb_array_length(p_value) between 1 and 8
         and not exists (select 1 from jsonb_array_elements(p_value) e where jsonb_typeof(e) <> 'number' or (e #>> '{}')::numeric not between 1 and 90
                                                                         or (e #>> '{}')::numeric <> round((e #>> '{}')::numeric))
    when 'first_contact_working_days'  then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 1 and 10
    when 'close_or_extend_attempts'    then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 1 and 20
    when 'close_or_extend_silent_days' then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 5 and 180
    when 'proposal_validity_days'      then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 1 and 120
    when 'escalation_working_days'     then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 1 and 20
    when 'invite_unopened_days'        then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 1 and 30
    when 'onboarding_idle_days'        then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 1 and 60
    when 'proposal_terms'              then jsonb_typeof(p_value) = 'string' and length(p_value #>> '{}') <= 4000
    when 'amenity_options'             then jsonb_typeof(p_value) = 'array' and jsonb_array_length(p_value) <= 40
         and not exists (select 1 from jsonb_array_elements(p_value) e where jsonb_typeof(e) <> 'string' or length(trim(e #>> '{}')) < 2)
    else null end;
  perform require(v_ok is not null, 'This setting can''t be changed from the app.');
  perform require(v_ok, 'That value isn''t allowed for this setting.');
  if p_key = 'followup_days_after_proposal' then  -- keep in order, no repeats
    select jsonb_agg(distinct (e #>> '{}')::int order by (e #>> '{}')::int) into p_value from jsonb_array_elements(p_value) e;
  end if;
  insert into settings (key, value, updated_at) values (p_key, p_value, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Row-level security
-- ════════════════════════════════════════════════════════════════════════
do $$ declare t text; begin
  foreach t in array array['operating_entities','location_billing_models','landlords','landlord_locations','services',
                           'tariffs','ref_items','aggregators','holidays'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists require_aal2 on public.%I', t);
    execute format('create policy require_aal2 on public.%I as restrictive for all to authenticated using (public.is_aal2())', t);
    -- Pulsebay staff and super admins read all reference data; landlords read none of it
    execute format('drop policy if exists staff_read on public.%I', t);
    execute format('create policy staff_read on public.%I for select to authenticated using (public.is_staff())', t);
  end loop;
end $$;

-- ── Privileges ───────────────────────────────────────────────────────────
revoke all on public.operating_entities, public.location_billing_models, public.landlords, public.landlord_locations,
              public.services, public.tariffs, public.ref_items, public.aggregators, public.holidays,
              public.current_tariffs, public.current_billing_models from anon, authenticated;
grant select on public.operating_entities, public.location_billing_models, public.landlords, public.landlord_locations,
               public.services, public.tariffs, public.ref_items, public.aggregators, public.holidays,
               public.current_tariffs, public.current_billing_models to authenticated;

revoke all on function public.versioned_row_guard(), public.need_reason(text), public.audit_user_locations() from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array[
    'public.is_working_day(date)', 'public.add_working_days(date, int)', 'public.today_ist()',
    'public.tariff_on(text, uuid, text, date)',
    'public.save_location(uuid, text, text, text, text, text, text, text, text[], boolean)',
    'public.save_operating_entity(uuid, text, text, text, text, text, text, text, text, text, text, text, text, text)',
    'public.confirm_operating_entity(uuid, text)',
    'public.set_billing_model(uuid, uuid, text, date, text, text, text)',
    'public.save_landlord(uuid, text, text, text, text, text, uuid[], boolean)',
    'public.save_service(text, text, text, text, boolean, text, boolean)',
    'public.set_tariff(text, uuid, text, bigint, text, numeric, bigint, numeric, int, int, text, numeric, date, text)',
    'public.end_tariff(uuid, date, text)', 'public.cancel_scheduled_tariff(uuid, text)',
    'public.cancel_scheduled_billing_model(uuid, text)',
    'public.save_ref_item(text, text, text, boolean, text, boolean)',
    'public.save_aggregator(uuid, text, text, text, text, text, text, boolean)',
    'public.save_holiday(date, text)', 'public.remove_holiday(date)',
    'public.set_setting(text, jsonb, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Starting data (only fills what isn't there yet, so a second run changes nothing)
-- ════════════════════════════════════════════════════════════════════════
-- The five locations (also in seed.sql); created here too so this works on a brand-new project
insert into public.locations (code, name, sort) values
  ('HQ',   'HQ — Shanmugapuram', 1),
  ('BLVD', 'Boulevard',          2),
  ('ECR',  'ECR — Lawspet',      3),
  ('MDP',  'Mudaliarpet',        4),
  ('WT',   'White Town',         5)
on conflict (code) do nothing;

-- Location details from PulsebayTariff.pdf
update public.locations l set address = v.address, manager_name = v.manager, manager_phone = v.phone, amenities = a.amenities
  from (values
    ('HQ',   '388 Vazhudavur Main Road, Shanmugapuram, Pondicherry 605009', 'Ramya',      '9360408452'),
    ('BLVD', '203 Rangapillai Street, Puducherry 605001',                    'Soupramany', '9842335023'),
    ('ECR',  '10, Vignesh Towers, East Coast Road, Lawspet, Puducherry 605008', 'Nivetha', '9360408452'),
    ('MDP',  '1st floor, 70, Cuddalore Road, Mudaliarpet, Puducherry 605004', 'Ramya',    '9360408452'),
    ('WT',   'No 64 Subbiah Salai, Pondicherry 605001',                      'Antony',     '9843553499')
  ) as v(code, address, manager, phone)
  cross join (select array['Air-conditioned', 'Backup internet', 'Power backup', 'Dining area', 'CCTV-secured premises',
                           'Hygienic washrooms', 'Drinking water', 'Cleaning and maintenance'] as amenities) a
 where l.code = v.code and l.address = '';

-- Operating entities from PRD 6.8 — legal and bank particulars to be filled in and confirmed
insert into public.operating_entities (code, legal_name, kind, notes) values
  ('PBPL', 'Pulsebay Private Limited',  'private_limited', 'Bills HQ, ECR and Mudaliarpet.'),
  ('BLVD', 'Boulevard Coworking',       'partnership',     'Partnership firm. Partner-billed: pays Pulsebay commission.'),
  ('WTC',  'M/s. Coworking White Town', 'other',           'Partner-billed: pays Pulsebay commission. Confirm the type of firm.')
on conflict (code) do nothing;

-- Billing models as of the start of FY 2026-27 (PRD 6.8)
insert into public.location_billing_models (location_id, operating_entity_id, model, effective_from, note, reason)
select l.id, e.id, v.model, date '2026-04-01', '', 'Starting set-up from PRD 6.8'
  from (values ('HQ', 'PBPL', 'pulsebay_billed'), ('ECR', 'PBPL', 'pulsebay_billed'), ('MDP', 'PBPL', 'pulsebay_billed'),
               ('BLVD', 'BLVD', 'partner_billed'), ('WT', 'WTC', 'partner_billed')) v(loc, ent, model)
  join public.locations l on l.code = v.loc
  join public.operating_entities e on e.code = v.ent
 where not exists (select 1 from public.location_billing_models b where b.location_id = l.id);

-- Services (PRD 6.3 and the tariff sheet)
insert into public.services (code, name, term, price_basis, existing_clients_only, description, sort) values
  ('registration_desk',     'Registration desk',            'long',  'per_desk',   false, 'Company registration at a Pulsebay address, with a desk', 1),
  ('dedicated_workstation', 'Dedicated workstation',        'long',  'per_seat',   false, 'Open seat, reserved for one person', 2),
  ('closed_cabin',          'Closed cabin',                 'long',  'per_cabin',  false, '3 workstations, or 1 manager table + 2 guests', 3),
  ('custom_space',          'Custom space',                 'long',  'per_seat',   false, 'Custom size, minimum 5 seats', 4),
  ('virtual_office',        'Virtual office',               'long',  'per_office', true,  'Existing clients only', 5),
  ('open_seating',          'Open seating',                 'short', 'per_seat',   false, 'Hourly, day or weekly pass', 6),
  ('meeting_room_4',        '4-seater meeting room / cabin','short', 'per_room',   false, '', 7),
  ('meeting_room_8',        '8-seater meeting room',        'short', 'per_room',   false, '', 8),
  ('meeting_room_20',       '20-seater meeting room',       'short', 'per_room',   false, '', 9)
on conflict (code) do nothing;

-- Tariffs from PulsebayTariff.pdf, for every location, exclusive of 18% GST
insert into public.tariffs (service_code, location_id, unit, price_paise, deposit_kind, deposit_months, deposit_paise,
                            notice_months, min_commitment_months, min_quantity, capacity_note, effective_from, reason)
select v.service, null, v.unit, v.rupees * 100, v.dkind, v.dmonths, v.dpaise, v.notice, v.commit_m, v.minq, v.cap,
       date '2026-04-01', 'Starting tariff from PulsebayTariff.pdf'
  from (values
    ('dedicated_workstation', 'month', 4000, 'months', 1.0, null::bigint, 1.0, 0,  1, '1 workstation'),
    ('closed_cabin',          'month', 13000,'months', 2.0, null,         2.0, 0,  1, '3 workstations or 1 manager table + 2 guests'),
    ('custom_space',          'month', 5000, 'months', 3.0, null,         3.0, 12, 5, 'Custom size, minimum 5 seats'),
    ('open_seating',          'hour',  100,  'none',   null, null,        null, 0, 1, ''),
    ('open_seating',          'day',   500,  'none',   null, null,        null, 0, 1, ''),
    ('open_seating',          'week',  1500, 'none',   null, null,        null, 0, 1, ''),
    ('meeting_room_4',        'hour',  150,  'none',   null, null,        null, 0, 1, '4 people'),
    ('meeting_room_4',        'day',   1000, 'none',   null, null,        null, 0, 1, '4 people'),
    ('meeting_room_4',        'week',  5000, 'none',   null, null,        null, 0, 1, '4 people'),
    ('meeting_room_8',        'hour',  300,  'none',   null, null,        null, 0, 1, '8 people'),
    ('meeting_room_8',        'day',   2500, 'none',   null, null,        null, 0, 1, '8 people'),
    ('meeting_room_8',        'week',  8000, 'none',   null, null,        null, 0, 1, '8 people'),
    ('meeting_room_20',       'hour',  500,  'none',   null, null,        null, 0, 1, '20 people'),
    ('meeting_room_20',       'day',   5000, 'none',   null, null,        null, 0, 1, '20 people'),
    ('meeting_room_20',       'week',  15000,'none',   null, null,        null, 0, 1, '20 people')
  ) as v(service, unit, rupees, dkind, dmonths, dpaise, notice, commit_m, minq, cap)
 where not exists (select 1 from public.tariffs t where t.service_code = v.service and t.unit = v.unit);

-- Lead sources and lost reasons (PRD 6.2)
insert into public.ref_items (list, code, label, needs_detail, detail_hint, sort) values
  ('lead_source', 'website',      'Website',              false, '', 1),
  ('lead_source', 'phone',        'Phone call',           false, '', 2),
  ('lead_source', 'whatsapp',     'WhatsApp',             false, '', 3),
  ('lead_source', 'walk_in',      'Walk-in',              false, '', 4),
  ('lead_source', 'aggregator',   'Aggregator',           true,  'Which aggregator, and their reference ID', 5),
  ('lead_source', 'consultant',   'Property consultant',  true,  'Which consultant, and their reference ID', 6),
  ('lead_source', 'referral',     'Referral',             true,  'Who referred them?', 7),
  ('lead_source', 'social_media', 'Social media',         false, '', 8),
  ('lost_reason', 'price_too_high',      'Price too high',                          false, '', 1),
  ('lost_reason', 'chose_another_space', 'Chose another space',                     true,  'Which space?', 2),
  ('lost_reason', 'location_unsuitable', 'Location doesn''t suit',                  false, '', 3),
  ('lost_reason', 'space_unavailable',   'Required space not available',            false, '', 4),
  ('lost_reason', 'plans_changed',       'Plans changed or not looking now',        false, '', 5),
  ('lost_reason', 'timeline_mismatch',   'Timeline doesn''t match',                 false, '', 6),
  ('lost_reason', 'no_response',         'No response',                             false, '', 7),
  ('lost_reason', 'not_given',           'Reason not given',                        false, '', 8),
  ('lost_reason', 'other',               'Other',                                   true,  'Remarks', 9)
on conflict (list, code) do nothing;

insert into public.aggregators (name, kind) values
  ('InstaSpaces', 'aggregator'), ('Qdesq', 'aggregator'), ('BookmyFLEX', 'aggregator'), ('Stylework', 'aggregator'),
  ('Colliers', 'consultant'), ('Savills', 'consultant')
on conflict (name) do nothing;

-- Day counts (PRD 6.2, 6.3, 7.5) and proposal defaults
insert into public.settings (key, value) values
  ('followup_days_after_proposal', '[2, 5, 10, 20]'),
  ('first_contact_working_days',   '1'),
  ('close_or_extend_attempts',     '4'),
  ('close_or_extend_silent_days',  '30'),
  ('proposal_validity_days',       '30'),
  ('escalation_working_days',      '3'),
  ('invite_unopened_days',         '3'),
  ('onboarding_idle_days',         '5'),
  ('proposal_terms',               '"All prices are exclusive of 18% GST, which is added to the final amount."'),
  ('amenity_options', '["Air-conditioned", "Backup internet", "Power backup", "Dining area", "CCTV-secured premises", "Hygienic washrooms", "Drinking water", "Cleaning and maintenance", "Parking", "Meeting rooms", "Reception", "Printing"]')
on conflict (key) do nothing;

commit;
