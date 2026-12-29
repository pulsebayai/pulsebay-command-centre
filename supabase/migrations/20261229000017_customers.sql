-- Pulsebay Command Centre, 14: the customer master
--   * A won lead becomes a customer: name, owner, locations, legal entities, contacts
--   * The PBC- number stays empty (the customer is provisional) until onboarding verification issues it (17)
--   * A lead is tied to its customer in lead_customers, not in a column on leads: lead_overview is
--     `select l.*`, so a new leads column would break migration 4's second run (architecture.md)
-- Pulsebay staff and super admins only; landlords never see customers. Nothing here is deleted.
-- One transaction, safe to run twice.

begin;

-- ════════════════════════════════════════════════════════════════════════
-- Tables
-- ════════════════════════════════════════════════════════════════════════
create table if not exists public.customers (
  id             uuid primary key default gen_random_uuid(),
  customer_no    text unique,                              -- PBC-00123, written once by 17
  name           text not null,
  owner_id       uuid not null references public.staff_users on delete restrict,
  source_lead_id uuid references public.leads on delete restrict,   -- the win that created it
  closed_at      timestamptz,                              -- the win was undone
  closed_by      uuid references public.staff_users on delete restrict,
  closed_reason  text,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint customer_no_format check (customer_no ~ '^PBC-[0-9]{5,}$'),
  constraint customer_name_length check (length(trim(name)) between 2 and 200),
  constraint customer_closed_shape check (
    (closed_at is null and closed_by is null and closed_reason is null) or
    (closed_at is not null and closed_by is not null and closed_reason is not null and length(trim(closed_reason)) between 3 and 1000))
);
create index if not exists customers_owner_idx on public.customers (owner_id);
create unique index if not exists customers_source_lead_idx on public.customers (source_lead_id) where source_lead_id is not null;

create table if not exists public.customer_locations (
  customer_id uuid not null references public.customers on delete restrict,
  location_id uuid not null references public.locations on delete restrict,
  primary key (customer_id, location_id)
);

create table if not exists public.legal_entities (
  id                 uuid primary key default gen_random_uuid(),
  customer_id        uuid not null references public.customers on delete restrict,
  is_main            boolean not null default false,
  company_type       text,                                 -- null: not known yet
  legal_name         text not null default '',             -- as registered; empty until someone enters it
  trade_name         text not null default '',
  intended_form      text,                                 -- to be registered: what it will be
  proposed_name      text not null default '',             -- to be registered: the name applied for
  registration_no    text,                                 -- CIN, LLPIN or the firm's number
  pan                text,
  gstin              text,
  udyam              text,
  registered_address text not null default '',
  billing_same       boolean not null default true,
  billing_address    text not null default '',
  created_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint entity_in_customer unique (id, customer_id),
  constraint entity_type_known check (company_type in ('private_limited', 'public_limited', 'opc', 'llp', 'partnership', 'proprietorship', 'to_be_registered')),
  constraint entity_intended_form check (intended_form in ('private_limited', 'public_limited', 'opc', 'llp', 'partnership', 'proprietorship')),
  constraint entity_pan_format check (pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  constraint entity_gstin_format check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  constraint entity_udyam_format check (udyam ~ '^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$'),
  -- A company that isn't registered yet has no numbers, only the form and name it is applying for
  constraint entity_unregistered check (
    company_type is distinct from 'to_be_registered' or (registration_no is null and pan is null and gstin is null))
);
create index if not exists legal_entities_customer_idx on public.legal_entities (customer_id);
create unique index if not exists legal_entities_one_main on public.legal_entities (customer_id) where is_main;

create table if not exists public.customer_contacts (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers on delete restrict,
  entity_id   uuid,                                        -- the entity an authorised signatory signs for
  name        text not null,
  designation text not null default '',
  mobile      text not null default '',
  whatsapp    text not null default '',
  email       text not null default '',
  roles       text[] not null default '{}',                -- can be empty after the main contact role moved to someone else
  left_on     date,
  left_note   text not null default '',
  created_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint contact_name_length check (length(trim(name)) between 1 and 200),
  constraint contact_roles_known check (roles <@ array['spoc', 'communications', 'finance', 'hr', 'signatory'] and array_position(roles, null) is null),
  constraint contact_signatory_entity check (('signatory' = any (roles)) = (entity_id is not null)),
  constraint contact_entity_in_customer foreign key (entity_id, customer_id) references public.legal_entities (id, customer_id) on delete restrict
);
create index if not exists customer_contacts_customer_idx on public.customer_contacts (customer_id);
create unique index if not exists customer_contacts_one_main on public.customer_contacts (customer_id) where 'spoc' = any (roles) and left_on is null;

create table if not exists public.lead_customers (
  lead_id     uuid primary key references public.leads on delete restrict,   -- so a lead has at most one customer
  customer_id uuid not null references public.customers on delete restrict,
  how         text not null check (how in ('won_new', 'won_existing', 'expansion')),
  linked_by   uuid,
  linked_at   timestamptz not null default now()
);
create index if not exists lead_customers_customer_idx on public.lead_customers (customer_id);

-- ════════════════════════════════════════════════════════════════════════
-- Guards and the audit log
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.customer_kept_guard() returns trigger
language plpgsql as $$ begin
  raise exception 'Customer records are kept. They can be closed, not deleted.' using errcode = '42501';
end $$;

create or replace function public.customer_number_guard() returns trigger
language plpgsql as $$ begin
  if old.customer_no is not null and new.customer_no is distinct from old.customer_no then
    raise exception 'A customer number can''t be changed once it is issued.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists customers_number on public.customers;
create trigger customers_number before update on public.customers for each row execute function public.customer_number_guard();

do $$ declare t text; begin
  foreach t in array array['customers', 'legal_entities', 'customer_contacts'] loop
    execute format('drop trigger if exists %s_kept on public.%I', t, t);
    execute format('create trigger %s_kept before delete on public.%I for each row execute function public.customer_kept_guard()', t, t);
    execute format('drop trigger if exists %s_no_truncate on public.%I', t, t);
    execute format('create trigger %s_no_truncate before truncate on public.%I for each statement execute function public.customer_kept_guard()', t, t);
    execute format('drop trigger if exists %s_audit on public.%I', t, t);
    execute format('create trigger %s_audit after insert or update on public.%I for each row execute function public.audit_row(''id'')', t, t);
  end loop;
end $$;
drop trigger if exists customer_locations_audit on public.customer_locations;
create trigger customer_locations_audit after insert or update or delete on public.customer_locations
  for each row execute function public.audit_row('customer_id');
drop trigger if exists lead_customers_audit on public.lead_customers;
create trigger lead_customers_audit after insert or update or delete on public.lead_customers
  for each row execute function public.audit_row('lead_id');

-- ════════════════════════════════════════════════════════════════════════
-- The list: one row per customer, with the state worked out
-- ════════════════════════════════════════════════════════════════════════
drop view if exists public.customer_overview;
create view public.customer_overview with (security_invoker = true) as
select c.*,
       case when c.closed_at is not null then 'closed' when c.customer_no is null then 'provisional' else 'customer' end as state,
       coalesce(nullif(s.full_name, ''), s.email) as owner_name,
       e.id as entity_id, e.company_type, coalesce(e.legal_name, '') as legal_name, coalesce(e.trade_name, '') as trade_name,
       m.id as contact_id, m.name as contact_name, m.mobile as contact_mobile, m.email as contact_email,
       coalesce(l.ids, '{}') as location_ids, coalesce(l.names, '{}') as location_names,
       -- What the list's search looks through besides the columns above
       concat_ws(' ', (select string_agg(concat_ws(' ', x.legal_name, x.trade_name, x.proposed_name), ' ') from public.legal_entities x where x.customer_id = c.id),
                      (select string_agg(concat_ws(' ', x.name, x.mobile, x.whatsapp, x.email), ' ') from public.customer_contacts x where x.customer_id = c.id)) as search_text
  from public.customers c
  join public.staff_users s on s.user_id = c.owner_id
  left join public.legal_entities e on e.customer_id = c.id and e.is_main
  left join public.customer_contacts m on m.customer_id = c.id and 'spoc' = any (m.roles) and m.left_on is null
  left join lateral (select array_agg(o.id order by o.name) as ids, array_agg(o.name order by o.name) as names
                       from public.customer_locations x join public.locations o on o.id = x.location_id where x.customer_id = c.id) l on true;

-- ════════════════════════════════════════════════════════════════════════
-- Already a customer? The lead check's rules, against open customers and contacts who haven't left
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.find_duplicate_customers(p_mobile text default '', p_whatsapp text default '', p_email text default '',
  p_companies text[] default '{}', p_pan text default null, p_gstin text default null, p_registration_no text default null, p_exclude uuid default null)
returns table (id uuid, name text, customer_no text, owner_name text, matched_on text)
language sql stable security definer set search_path = public as $$
  with asked as (
    select array(select norm_mobile(m) from unnest(array[p_mobile, p_whatsapp]) m where length(norm_mobile(m)) = 10) as mobiles,
           nullif(lower(trim(coalesce(p_email, ''))), '') as email,
           array(select norm_company(n) from unnest(coalesce(p_companies, '{}')) n where length(norm_company(n)) >= 3) as names,
           nullif(trim(p_pan), '') as pan, nullif(trim(p_gstin), '') as gstin, nullif(trim(p_registration_no), '') as regno
  ), hits as (
    select c.id, c.name, c.customer_no, staff_name(c.owner_id) as owner_name, c.created_at,
           exists (select 1 from customer_contacts k where k.customer_id = c.id and k.left_on is null
                    and (norm_mobile(k.mobile) = any (a.mobiles) or norm_mobile(k.whatsapp) = any (a.mobiles))) as mobile,
           exists (select 1 from customer_contacts k where k.customer_id = c.id and k.left_on is null and lower(trim(k.email)) = a.email) as email,
           norm_company(c.name) = any (a.names)
             or exists (select 1 from legal_entities e where e.customer_id = c.id
                         and array[norm_company(e.legal_name), norm_company(e.trade_name), norm_company(e.proposed_name)] && a.names) as company,
           exists (select 1 from legal_entities e where e.customer_id = c.id and e.pan = a.pan) as pan,
           exists (select 1 from legal_entities e where e.customer_id = c.id and e.gstin = a.gstin) as gstin,
           exists (select 1 from legal_entities e where e.customer_id = c.id and e.registration_no = a.regno) as regno
      from customers c cross join asked a
     where public.is_staff() and c.closed_at is null and c.id is distinct from p_exclude
  )
  select h.id, h.name, h.customer_no, h.owner_name,
         concat_ws(', ', case when h.mobile then 'mobile' end, case when h.email then 'email' end, case when h.company then 'company' end,
                         case when h.pan then 'PAN' end, case when h.gstin then 'GSTIN' end, case when h.regno then 'registration number' end)
    from hits h where h.mobile or h.email or h.company or h.pan or h.gstin or h.regno
   order by h.created_at desc limit 10
$$;

-- ════════════════════════════════════════════════════════════════════════
-- Helpers. Lock order everywhere: lead, then the duplicate check's lock, then customer, then its entities or contacts
-- ════════════════════════════════════════════════════════════════════════
-- One duplicate check with its insert at a time, so two people can't create the same customer together
create or replace function public.customer_check_lock() returns void
language sql as $$ select pg_advisory_xact_lock(hashtext('public.customers duplicate check')) $$;

-- An open customer, locked
create or replace function public.customer_lock(p_customer uuid) returns public.customers
language plpgsql security definer set search_path = public as $$
declare c customers;
begin
  select * into c from customers where id = p_customer for update;
  perform require(found, 'Customer not found.');
  if c.closed_at is not null then
    perform refuse('customer_closed', c.name || ' is closed. Win its lead again to reopen it.');
  end if;
  return c;
end $$;

create or replace function public.customer_link(p_lead uuid, p_customer uuid, p_how text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into lead_customers (lead_id, customer_id, how, linked_by) values (p_lead, p_customer, p_how, auth.uid());
  perform log_event('LEAD_LINKED', p_customer, 'lead', p_lead, jsonb_build_object('how', p_how));
end $$;

-- Checked and in order, without repeats
create or replace function public.customer_location_ids(p jsonb) returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare v uuid[];
begin
  v := array(select distinct x::uuid from jsonb_array_elements_text(coalesce(nullif(p -> 'location_ids', 'null'), '[]')) x);
  perform require(cardinality(v) > 0, 'Pick at least one location.');
  perform require(not exists (select 1 from unnest(v) x where not exists (select 1 from locations where id = x)), 'Unknown location.');
  return v;
end $$;

create or replace function public.check_company_type(p text) returns text
language plpgsql immutable as $$
declare v text := nullif(trim(coalesce(p, '')), '');
begin
  perform public.require(v is null or v in ('private_limited', 'public_limited', 'opc', 'llp', 'partnership', 'proprietorship', 'to_be_registered'), 'Unknown company type.');
  return v;
end $$;

-- The customer of a lead that is being won, or was won without one: the linked one, the one picked, or a new one.
-- The caller holds the lead's row lock. p: {"customer_id"} or {"name", "contact_name", "company_type", "location_ids"}
create or replace function public.customer_for_lead(p_lead public.leads, p jsonb, p_checked boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_link lead_customers; v_picked uuid := nullif(p ->> 'customer_id', '')::uuid; c customers; v_id uuid;
        v_name text := trim(coalesce(p ->> 'name', '')); v_person text := trim(coalesce(p ->> 'contact_name', ''));
        v_type text; v_locs uuid[]; e legal_entities;
begin
  select * into v_link from lead_customers where lead_id = p_lead.id;
  if found then
    c := customer_lock(v_link.customer_id);
    perform require(v_picked is null and v_name = '' or v_picked = c.id, 'This lead is already for ' || c.name || '.');
    return c.id;
  end if;
  if v_picked is not null then
    c := customer_lock(v_picked);
    perform customer_link(p_lead.id, c.id, 'won_existing');
    perform lead_note(p_lead.id, 'Linked to customer: ' || c.name);
    return c.id;
  end if;

  perform require(length(v_name) between 2 and 200, 'Enter the customer''s name.');
  perform require(length(v_person) between 1 and 200, 'Enter the main contact''s name.');
  v_locs := customer_location_ids(p);
  v_type := check_company_type(p ->> 'company_type');
  perform customer_check_lock();
  if not coalesce(p_checked, false) and exists (
       select 1 from find_duplicate_customers(p_lead.mobile, p_lead.whatsapp, p_lead.email, array[v_name, p_lead.company])) then
    perform refuse('customer_duplicate', 'This looks like a customer we already have. Check the matches first.');
  end if;
  -- This lead's win was undone before: the same record opens again, with everything typed in earlier
  select * into c from customers where source_lead_id = p_lead.id for update;
  if found then
    select * into e from legal_entities where customer_id = c.id and is_main for update;
    if e.company_type is distinct from v_type then
      if e.registration_no is not null or e.pan is not null or e.gstin is not null then
        perform refuse('company_type_has_numbers', 'The saved record has registration or tax numbers for its company type. Keep the type here and change it on the customer''s page.');
      end if;
      update legal_entities set company_type = v_type, intended_form = null, proposed_name = '', updated_at = now() where id = e.id;
    end if;
    update customers set name = v_name, owner_id = p_lead.owner_id, closed_at = null, closed_by = null, closed_reason = null, updated_at = now() where id = c.id;
    delete from customer_locations where customer_id = c.id and location_id <> all (v_locs);
    insert into customer_locations (customer_id, location_id) select c.id, unnest(v_locs) on conflict do nothing;
    update customer_contacts set name = v_person, updated_at = now() where customer_id = c.id and 'spoc' = any (roles) and left_on is null and name <> v_person;
    insert into lead_customers (lead_id, customer_id, how, linked_by) values (p_lead.id, c.id, 'won_new', auth.uid());
    perform lead_note(p_lead.id, 'Customer record reopened: ' || v_name);
    perform log_event('CUSTOMER_REOPENED', c.id, 'customer', c.id, jsonb_build_object('lead_id', p_lead.id));
    return c.id;
  end if;

  insert into customers (name, owner_id, source_lead_id, created_by) values (v_name, p_lead.owner_id, p_lead.id, auth.uid()) returning id into v_id;
  insert into customer_locations (customer_id, location_id) select v_id, unnest(v_locs);
  insert into legal_entities (customer_id, is_main, company_type, trade_name, created_by) values (v_id, true, v_type, trim(p_lead.company), auth.uid());
  insert into customer_contacts (customer_id, name, designation, mobile, whatsapp, email, roles, created_by)
  values (v_id, v_person, p_lead.designation, p_lead.mobile, p_lead.whatsapp, p_lead.email, '{spoc}', auth.uid());
  insert into lead_customers (lead_id, customer_id, how, linked_by) values (p_lead.id, v_id, 'won_new', auth.uid());
  perform lead_note(p_lead.id, 'Customer record created: ' || v_name);
  perform log_event('CUSTOMER_CREATED', v_id, 'customer', v_id, jsonb_build_object('lead_id', p_lead.id));
  return v_id;
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Actions: from lead to customer (Pulsebay staff and super admins)
-- ════════════════════════════════════════════════════════════════════════
-- Won, with its customer, in one go. mark_lead_won stays as it was, for tabs left open and earlier tests (T2)
create or replace function public.win_lead(p_lead uuid, p_note text, p_customer jsonb, p_duplicates_checked boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare cur leads; v_id uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can close leads.');
  select * into cur from leads where id = p_lead for update;
  perform require(found, 'Lead not found.');
  if cur.stage = 'won' then
    perform refuse('lead_already_won', 'This lead is already won. Nothing was changed.');
  end if;
  perform mark_lead_won(p_lead, p_note);
  v_id := customer_for_lead(cur, coalesce(p_customer, '{}'), p_duplicates_checked);
  return v_id;
end $$;

-- For a lead won before customers existed (release 1a)
create or replace function public.create_customer_for_won_lead(p_lead uuid, p_customer jsonb, p_duplicates_checked boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare cur leads;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can create customers.');
  select * into cur from leads where id = p_lead for update;
  perform require(found and cur.stage = 'won', 'Only a won lead can get a customer record.');
  if exists (select 1 from lead_customers where lead_id = p_lead) then
    perform refuse('lead_has_customer', 'This lead already has a customer record.');
  end if;
  return customer_for_lead(cur, coalesce(p_customer, '{}'), p_duplicates_checked);
end $$;

-- An "existing client wants more" lead, tied to that client's record. A won lead keeps the customer it has
create or replace function public.link_lead_customer(p_lead uuid, p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare cur leads; v_link lead_customers; c customers;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change leads.');
  select * into cur from leads where id = p_lead for update;
  perform require(found, 'Lead not found.');
  perform require(cur.kind = 'expansion', 'Only an "existing client wants more" lead can be linked here.');
  select * into v_link from lead_customers where lead_id = p_lead;
  if v_link.customer_id = p_customer then return; end if;
  if found and cur.stage = 'won' then
    perform refuse('customer_link_won', 'This lead is won, so its customer can''t be changed here.');
  end if;
  c := customer_lock(p_customer);
  delete from lead_customers where lead_id = p_lead;
  perform customer_link(p_lead, c.id, 'expansion');
  perform lead_note(p_lead, 'Linked to customer: ' || c.name);
end $$;

-- The win was a mistake, or the client backed out before starting. Any staff member, with a reason (Sankar, 2026-12-29).
-- A customer this win created is closed; a link it made is removed; an expansion lead stays with its customer.
-- An accepted proposal stays accepted: it records what the client agreed to that day
create or replace function public.undo_won_lead(p_lead uuid, p_reason text, p_next_followup date) returns void
language plpgsql security definer set search_path = public as $$
declare cur leads; v_link lead_customers; c customers;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can undo a win.');
  select * into cur from leads where id = p_lead for update;
  perform require(found and cur.stage = 'won', 'Only a won lead can be undone.');
  perform need_reason(p_reason);
  perform require(length(trim(p_reason)) <= 1000, 'Keep the reason under 1,000 characters.');
  perform require(p_next_followup is not null and p_next_followup >= public.today_ist(), 'Set the next follow-up date.');
  select * into v_link from lead_customers where lead_id = p_lead;
  if v_link.how = 'won_new' then
    c := customer_lock(v_link.customer_id);
    if c.customer_no is not null then
      perform refuse('customer_has_number', format('%s has the customer number %s, so this win can''t be undone. They leave through the exit steps instead.', c.name, c.customer_no));
    end if;
    if exists (select 1 from lead_customers where customer_id = c.id and lead_id <> p_lead) then
      perform refuse('customer_has_other_leads', c.name || ' has other leads. Move or undo those first.');
    end if;
    update customers set closed_at = now(), closed_by = auth.uid(), closed_reason = trim(p_reason), updated_at = now() where id = c.id;
    perform log_event('CUSTOMER_CLOSED', c.id, 'customer', c.id, jsonb_build_object('lead_id', p_lead));
  end if;
  if v_link.how in ('won_new', 'won_existing') then
    delete from lead_customers where lead_id = p_lead;
  end if;
  update leads set stage = 'in_discussion', stage_changed_at = now(), next_followup = p_next_followup, won_note = '', closed_at = null, updated_at = now()
   where id = p_lead;
  perform lead_note(p_lead, 'Win undone: ' || trim(p_reason));
  perform log_event('LEAD_WIN_UNDONE', null, 'lead', p_lead, '{}');
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- create_lead and update_lead are migration 4's with the customer added (T3): "customer_id" in the payload links an
-- expansion lead, and a new lead for someone who is already a customer is refused until checked. Nothing else differs
-- ════════════════════════════════════════════════════════════════════════
-- A picked customer fills in the client's name, and only an expansion lead can have one
create or replace function public.lead_payload_customer(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if nullif(p->>'customer_id', '') is null then return p; end if;
  perform require(coalesce(p->>'kind', 'new') = 'expansion', 'Only an "existing client wants more" lead can be linked here.');
  return p || jsonb_build_object('existing_client', coalesce((select name from customers where id = (p->>'customer_id')::uuid), ''));
end $$;

create or replace function public.create_lead(p jsonb, p_duplicates_checked boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_owner uuid := coalesce(nullif(p->>'owner_id', '')::uuid, auth.uid()); v_next date := nullif(p->>'next_followup', '')::date;
        v_customer uuid := nullif(p->>'customer_id', '')::uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can add leads.');
  p := lead_payload_customer(p);
  perform check_lead_fields(p);
  perform require(exists (select 1 from staff_users where user_id = v_owner and status = 'active' and role in ('staff', 'super_admin')),
                  'Pick an owner from the Pulsebay team.');
  perform require(v_next is not null, 'Set the next follow-up date.');
  perform require(v_next >= public.today_ist(), 'The next follow-up can be today or later.');
  perform require(coalesce(p_duplicates_checked, false) or not exists (
                    select 1 from find_duplicate_leads(p->>'mobile', p->>'email', p->>'company')),
                  'This looks like a lead we already have. Check the matches first.');
  if not coalesce(p_duplicates_checked, false) and exists (
       select 1 from find_duplicate_customers(p->>'mobile', p->>'whatsapp', p->>'email', array[p->>'company'], p_exclude => v_customer)) then
    perform refuse('customer_duplicate', 'This looks like a customer we already have. Check the matches first.');
  end if;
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
  if v_customer is not null then perform link_lead_customer(v_id, v_customer); end if;
  return v_id;
end $$;

create or replace function public.update_lead(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare cur leads; v_link lead_customers;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change leads.');
  select * into cur from leads where id = p_id for update;
  perform require(found, 'Lead not found.');
  p := lead_payload_customer(p);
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
  -- The customer: picked, taken off, or left alone when the payload doesn't mention it
  select * into v_link from lead_customers where lead_id = p_id;
  if nullif(p->>'customer_id', '') is not null then
    perform link_lead_customer(p_id, (p->>'customer_id')::uuid);
  elsif v_link.lead_id is not null and cur.stage <> 'won' and (p ? 'customer_id' or coalesce(p->>'kind', 'new') = 'new') then
    delete from lead_customers where lead_id = p_id;
    perform lead_note(p_id, 'No longer linked to customer: ' || (select name from customers where id = v_link.customer_id));
  end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Actions: the customer's own details
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.save_customer(p_customer uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c customers; v_name text := trim(coalesce(p ->> 'name', '')); v_locs uuid[];
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  c := customer_lock(p_customer);
  perform require(length(v_name) between 2 and 200, 'Enter the customer''s name.');
  v_locs := customer_location_ids(p);
  update customers set name = v_name, updated_at = now() where id = c.id;
  delete from customer_locations where customer_id = c.id and location_id <> all (v_locs);
  insert into customer_locations (customer_id, location_id) select c.id, unnest(v_locs) on conflict do nothing;
end $$;

create or replace function public.set_customer_owner(p_customer uuid, p_owner uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare c customers;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  c := customer_lock(p_customer);
  perform require(exists (select 1 from staff_users where user_id = p_owner and status = 'active' and role in ('staff', 'super_admin')),
                  'Pick an owner from the Pulsebay team.');
  perform require(c.owner_id <> p_owner, 'They already own this customer.');
  perform set_reason(coalesce(nullif(trim(p_note), ''), 'Owner changed'));
  update customers set owner_id = p_owner, updated_at = now() where id = c.id;
  perform log_event('CUSTOMER_OWNER_CHANGED', c.id, 'customer', c.id, jsonb_build_object('from', c.owner_id, 'to', p_owner));
end $$;

-- Add (p_id null) or change a legal entity. Formats are checked; nothing is looked up
create or replace function public.save_legal_entity(p_id uuid, p_customer uuid, p jsonb, p_reason text, p_duplicates_checked boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare c customers; cur legal_entities; v_id uuid := p_id;
        v_type text := check_company_type(p ->> 'company_type');
        v_legal text := trim(coalesce(p ->> 'legal_name', '')); v_trade text := trim(coalesce(p ->> 'trade_name', ''));
        v_form text := nullif(trim(coalesce(p ->> 'intended_form', '')), ''); v_proposed text := trim(coalesce(p ->> 'proposed_name', ''));
        v_regno text := nullif(upper(trim(coalesce(p ->> 'registration_no', ''))), ''); v_pan text := nullif(upper(trim(coalesce(p ->> 'pan', ''))), '');
        v_gstin text := nullif(upper(trim(coalesce(p ->> 'gstin', ''))), ''); v_udyam text := nullif(upper(trim(coalesce(p ->> 'udyam', ''))), '');
        v_same boolean := coalesce((p ->> 'billing_same')::boolean, true);
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  perform customer_check_lock();
  c := customer_lock(p_customer);
  if p_id is not null then
    select * into cur from legal_entities where id = p_id and customer_id = c.id for update;
    perform require(found, 'Legal entity not found.');
  end if;
  perform require(greatest(length(v_legal), length(v_trade), length(v_proposed)) <= 200, 'Keep names under 200 characters.');
  if v_type = 'to_be_registered' then
    perform require(v_form in ('private_limited', 'public_limited', 'opc', 'llp', 'partnership', 'proprietorship'), 'Pick what it will be registered as.');
    if v_regno is not null or v_pan is not null or v_gstin is not null then
      perform refuse('numbers_after_registration', 'A company to be registered has no registration number, PAN or GSTIN yet. Add them after registration.');
    end if;
  else
    v_form := null; v_proposed := '';
  end if;
  if v_type = 'proprietorship' and v_pan is not null then
    perform refuse('pan_is_personal', 'A proprietor''s PAN is their own. It is collected with their documents, not here.');
  end if;
  if v_regno is not null then
    if v_type is null then perform refuse('company_type_needed', 'Pick the company type before the registration number.'); end if;
    if (case when v_type in ('private_limited', 'public_limited', 'opc') then v_regno !~ '^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$'
             when v_type = 'llp' then v_regno !~ '^[A-Z]{3}-[0-9]{4}$'
             else length(v_regno) > 60 end) then
      perform refuse('registration_no_format', case when v_type = 'llp' then 'That LLPIN doesn''t look right. It is three letters, a dash and four digits.'
                                                    when v_type in ('partnership', 'proprietorship') then 'Keep the registration number under 60 characters.'
                                                    else 'That CIN doesn''t look right. It has 21 characters and starts with U or L.' end);
    end if;
  end if;
  if v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then perform refuse('pan_format', 'That PAN doesn''t look right. It is five letters, four digits and a letter.'); end if;
  if v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    perform refuse('gstin_format', 'That GSTIN doesn''t look right. It has 15 characters: the state number, the PAN, then three more.');
  end if;
  if substr(v_gstin, 3, 10) <> v_pan then perform refuse('gstin_other_pan', 'The GSTIN contains another PAN. Check both numbers.'); end if;
  if v_udyam !~ '^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$' then
    perform refuse('udyam_format', 'That Udyam number doesn''t look right. It starts with UDYAM-, then two letters, two digits and seven digits.');
  end if;
  if (cur.legal_name <> '' and v_legal <> cur.legal_name) or (cur.registration_no is not null and v_regno is distinct from cur.registration_no)
     or (cur.pan is not null and v_pan is distinct from cur.pan) or (cur.gstin is not null and v_gstin is distinct from cur.gstin) then
    if length(trim(coalesce(p_reason, ''))) < 3 then
      perform refuse('reason_needed', 'Give a reason for changing the legal name, registration number, PAN or GSTIN.');
    end if;
  end if;
  if not coalesce(p_duplicates_checked, false) and exists (
       select 1 from find_duplicate_customers(p_pan => case when v_pan is distinct from cur.pan then v_pan end,
                                              p_gstin => case when v_gstin is distinct from cur.gstin then v_gstin end,
                                              p_registration_no => case when v_regno is distinct from cur.registration_no then v_regno end, p_exclude => c.id)) then
    perform refuse('customer_duplicate', 'Another customer has the same number. Check the matches first.');
  end if;
  if nullif(trim(p_reason), '') is not null then perform set_reason(trim(p_reason)); end if;
  if p_id is null then
    insert into legal_entities (customer_id, created_by) values (c.id, auth.uid()) returning id into v_id;
  end if;
  update legal_entities set company_type = v_type, legal_name = v_legal, trade_name = v_trade, intended_form = v_form, proposed_name = v_proposed,
         registration_no = v_regno, pan = v_pan, gstin = v_gstin, udyam = v_udyam, registered_address = trim(coalesce(p ->> 'registered_address', '')),
         billing_same = v_same, billing_address = case when v_same then '' else trim(coalesce(p ->> 'billing_address', '')) end, updated_at = now()
   where id = v_id;
  if p_id is null then perform log_event('ENTITY_ADDED', c.id, 'legal_entity', v_id, '{}'); end if;
  return v_id;
end $$;

create or replace function public.set_main_entity(p_entity uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c customers; v_customer uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  select customer_id into v_customer from legal_entities where id = p_entity;   -- never changes
  perform require(found, 'Legal entity not found.');
  c := customer_lock(v_customer);
  update legal_entities set is_main = false, updated_at = now() where customer_id = c.id and is_main and id <> p_entity;
  update legal_entities set is_main = true, updated_at = now() where id = p_entity and not is_main;
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Actions: contacts. An open customer always has exactly one active main contact (spoc)
-- ════════════════════════════════════════════════════════════════════════
-- Takes the main contact role from whoever has it, so that someone else can have it
create or replace function public.customer_free_main_contact(p_customer uuid, p_except uuid) returns void
language sql security definer set search_path = public as $$
  update customer_contacts set roles = array_remove(roles, 'spoc'), updated_at = now()
   where customer_id = p_customer and 'spoc' = any (roles) and left_on is null and id is distinct from p_except
$$;

create or replace function public.save_customer_contact(p_id uuid, p_customer uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare c customers; cur customer_contacts; v_id uuid := p_id; v_roles text[]; v_entity uuid;
        v_mobile text := trim(coalesce(p ->> 'mobile', '')); v_wa text := trim(coalesce(p ->> 'whatsapp', '')); v_email text := lower(trim(coalesce(p ->> 'email', '')));
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  c := customer_lock(p_customer);
  if p_id is not null then
    select * into cur from customer_contacts where id = p_id and customer_id = c.id for update;
    perform require(found, 'Contact not found.');
    if cur.left_on is not null then perform refuse('contact_has_left', cur.name || ' has left. Choose "Still works there" first.'); end if;
  end if;
  perform require(length(trim(coalesce(p ->> 'name', ''))) between 1 and 200, 'Enter the contact''s name.');
  perform require(v_mobile = '' or length(regexp_replace(v_mobile, '\D', '', 'g')) between 10 and 15, 'The mobile number should have 10 digits (or include the country code).');
  perform require(v_wa = '' or length(regexp_replace(v_wa, '\D', '', 'g')) between 10 and 15, 'The WhatsApp number should have 10 digits (or include the country code).');
  perform require(v_email = '' or v_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$', 'Enter a valid email or leave it blank.');
  perform require(jsonb_array_length(coalesce(nullif(p -> 'roles', 'null'), '[]')) > 0, 'Pick at least one role.');
  perform require(not exists (select 1 from jsonb_array_elements_text(p -> 'roles') r where r <> all (array['spoc', 'communications', 'finance', 'hr', 'signatory'])), 'Unknown role.');
  -- Each role once, in one order
  v_roles := array(select r from unnest(array['spoc', 'communications', 'finance', 'hr', 'signatory']) with ordinality x(r, n) where p -> 'roles' ? r order by n);
  if 'signatory' = any (v_roles) then
    select id into v_entity from legal_entities where id = nullif(p ->> 'entity_id', '')::uuid and customer_id = c.id;
    perform require(found, 'Pick which company they sign for.');
  end if;
  if 'spoc' = any (v_roles) then
    perform customer_free_main_contact(c.id, p_id);
  elsif 'spoc' = any (cur.roles) then
    perform refuse('main_contact_needed', cur.name || ' is the main contact. Give that role to someone else first.');
  end if;
  if p_id is null then
    insert into customer_contacts (customer_id, name, designation, mobile, whatsapp, email, roles, entity_id, created_by)
    values (c.id, trim(p ->> 'name'), trim(coalesce(p ->> 'designation', '')), v_mobile, v_wa, v_email, v_roles, v_entity, auth.uid()) returning id into v_id;
  else
    update customer_contacts set name = trim(p ->> 'name'), designation = trim(coalesce(p ->> 'designation', '')), mobile = v_mobile, whatsapp = v_wa, email = v_email,
           roles = v_roles, entity_id = v_entity, updated_at = now() where id = p_id;
  end if;
  if v_entity is not null and v_entity is distinct from cur.entity_id then
    perform log_event('SIGNATORY_ADDED', c.id, 'customer_contact', v_id, jsonb_build_object('entity_id', v_entity));
  end if;
  return v_id;
end $$;

create or replace function public.contact_left(p_contact uuid, p_left_on date, p_note text, p_new_main uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare c customers; cur customer_contacts; v_customer uuid; v_main boolean;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  select customer_id into v_customer from customer_contacts where id = p_contact;   -- never changes
  perform require(found, 'Contact not found.');
  c := customer_lock(v_customer);
  select * into cur from customer_contacts where id = p_contact for update;
  if cur.left_on is not null then perform refuse('contact_has_left', cur.name || ' has already left.'); end if;
  perform require(p_left_on is not null, 'Enter the date they left.');
  perform require(p_left_on <= public.today_ist(), 'The date can be today or earlier.');
  v_main := 'spoc' = any (cur.roles);
  if v_main and not exists (select 1 from customer_contacts where id = p_new_main and id <> p_contact and customer_id = c.id and left_on is null) then
    perform refuse('main_contact_needed', cur.name || ' is the main contact. Pick who takes over.');
  end if;
  update customer_contacts set left_on = p_left_on, left_note = trim(coalesce(p_note, '')), updated_at = now() where id = p_contact;
  if v_main then
    update customer_contacts set roles = array_prepend('spoc', roles), updated_at = now() where id = p_new_main;
  end if;
  perform log_event('CONTACT_LEFT', c.id, 'customer_contact', p_contact, jsonb_build_object('left_on', p_left_on, 'new_main', case when v_main then p_new_main end));
end $$;

-- Marked as left by mistake. The main contact role stays with whoever has it now
create or replace function public.contact_still_here(p_contact uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c customers; v_customer uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  select customer_id into v_customer from customer_contacts where id = p_contact;
  perform require(found, 'Contact not found.');
  c := customer_lock(v_customer);
  update customer_contacts set left_on = null, left_note = '', roles = array_remove(roles, 'spoc'), updated_at = now() where id = p_contact and left_on is not null;
  perform require(found, 'They haven''t left.');
  perform log_event('CONTACT_BACK', c.id, 'customer_contact', p_contact, '{}');
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Row-level security and privileges
-- ════════════════════════════════════════════════════════════════════════
do $$ declare t text; begin
  foreach t in array array['customers', 'customer_locations', 'legal_entities', 'customer_contacts', 'lead_customers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists require_aal2 on public.%I', t);
    execute format('create policy require_aal2 on public.%I as restrictive for all to authenticated using ((select public.is_aal2()))', t);
    execute format('drop policy if exists staff_read on public.%I', t);
    execute format('create policy staff_read on public.%I for select to authenticated using ((select public.is_staff()))', t);
  end loop;
end $$;

revoke all on public.customers, public.customer_locations, public.legal_entities, public.customer_contacts, public.lead_customers,
  public.customer_overview from public, anon, authenticated, service_role;
grant select on public.customers, public.customer_locations, public.legal_entities, public.customer_contacts, public.lead_customers,
  public.customer_overview to authenticated;

revoke all on function public.customer_kept_guard(), public.customer_number_guard(), public.customer_check_lock(),
  public.customer_lock(uuid), public.customer_link(uuid, uuid, text), public.customer_location_ids(jsonb), public.check_company_type(text),
  public.customer_for_lead(public.leads, jsonb, boolean), public.lead_payload_customer(jsonb),
  public.customer_free_main_contact(uuid, uuid)
  from public, anon, authenticated, service_role;
do $$ declare f text; begin
  foreach f in array array[
    'public.find_duplicate_customers(text, text, text, text[], text, text, text, uuid)',
    'public.win_lead(uuid, text, jsonb, boolean)', 'public.create_customer_for_won_lead(uuid, jsonb, boolean)',
    'public.link_lead_customer(uuid, uuid)', 'public.undo_won_lead(uuid, text, date)',
    'public.create_lead(jsonb, boolean)', 'public.update_lead(uuid, jsonb)',
    'public.save_customer(uuid, jsonb)', 'public.set_customer_owner(uuid, uuid, text)',
    'public.save_legal_entity(uuid, uuid, jsonb, text, boolean)', 'public.set_main_entity(uuid)',
    'public.save_customer_contact(uuid, uuid, jsonb)', 'public.contact_left(uuid, date, text, uuid)', 'public.contact_still_here(uuid)'] loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
