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

revoke all on function public.customer_kept_guard(), public.customer_number_guard() from public, anon, authenticated, service_role;

commit;
