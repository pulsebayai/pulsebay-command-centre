-- Pulsebay Command Centre, 17: onboarding and verification
--   * customer_checklist: what each legal entity must send, and how far each item is. Worked out from its company type, its
--     signatories, the documents and the policy, never stored (T1); the list as it stood is copied when a customer is verified
--   * People's papers: a signatory's ID (masked Aadhaar included), address proof and a proprietor's PAN belong to one contact,
--     and are accepted only with what the verifier checked. No ID number is ever typed
--   * verify_customer issues the PBC- number: the highest one plus one, under a lock, so there are no gaps (T2)
--   * Exceptions are one more kind of approval request. Approving one issues the number
--   * Pondicherry GST on each legal entity; the action list and its emails learn the customers' rules
-- Lock order: customer, then approval request (T8). A request about a customer has no lead.
-- Views and constraints that earlier migrations made are made again here, so running every migration twice ends the same.
-- One transaction, safe to run twice.

begin;

insert into public.settings (key, value) values ('still_needed_days', '30'), ('paper_expiry_days', '30'), ('onboarding_check_days', '30')
on conflict (key) do nothing;

-- ════════════════════════════════════════════════════════════════════════
-- Tables
-- ════════════════════════════════════════════════════════════════════════
create table if not exists public.onboarding_policies (
  version       int generated always as identity primary key,
  address_proof text not null constraint policy_address_proof check (address_proof in ('registration_desk', 'always', 'never')),
  reference     text not null constraint policy_reference check (reference in ('registration_desk', 'always', 'never')),
  reason        text not null,
  created_by    uuid references public.staff_users on delete restrict,       -- null: the one that came with the release
  created_at    timestamptz not null default now()
);

create table if not exists public.customer_verifications (
  customer_id    uuid primary key references public.customers on delete restrict,
  verified_by    uuid not null references public.staff_users on delete restrict,
  verified_at    timestamptz not null default clock_timestamp(),            -- after the customer's lock, so a signatory saved just before is part of it
  policy_version int not null references public.onboarding_policies on delete restrict,
  items          jsonb not null,                           -- the checklist as it stood
  approval_id    uuid                                      -- with exceptions. No foreign key, as in 05
);

create table if not exists public.checklist_marks (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers on delete restrict,
  entity_id   uuid not null,
  contact_id  uuid references public.customer_contacts on delete restrict,
  item        text not null,
  mark        text not null check (mark in ('not_applicable', 'asked_for')),
  reason      text not null check (length(trim(reason)) between 3 and 1000),
  created_by  uuid not null references public.staff_users on delete restrict,
  created_at  timestamptz not null default now(),
  undone_by   uuid references public.staff_users on delete restrict,
  undone_at   timestamptz,
  constraint mark_entity_in_customer foreign key (entity_id, customer_id) references public.legal_entities (id, customer_id) on delete restrict,
  constraint mark_item_known check (case mark
    when 'asked_for' then item in ('address_proof', 'reference') and contact_id is null
    else item in ('incorporation', 'entity_pan', 'proprietor_pan', 'partnership_deed', 'signatory_id', 'signing_authority', 'address_proof', 'reference') end),
  constraint mark_undone_shape check ((undone_by is null) = (undone_at is null))
);
create unique index if not exists checklist_marks_one_each on public.checklist_marks (entity_id, item, mark, coalesce(contact_id, entity_id)) where undone_at is null;
create index if not exists checklist_marks_customer_idx on public.checklist_marks (customer_id);

create table if not exists public.kyc_exceptions (
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null references public.customers on delete restrict,
  entity_id      uuid not null,
  contact_id     uuid references public.customer_contacts on delete restrict,
  item           text not null,
  reason         text not null check (length(trim(reason)) between 3 and 1000),
  responsible_id uuid not null references public.staff_users on delete restrict,
  due_on         date not null,
  approval_id    uuid not null,
  created_at     timestamptz not null default now(),
  constraint exception_entity_in_customer foreign key (entity_id, customer_id) references public.legal_entities (id, customer_id) on delete restrict
);
create unique index if not exists kyc_exceptions_one_each on public.kyc_exceptions (entity_id, item, coalesce(contact_id, entity_id));
create index if not exists kyc_exceptions_customer_idx on public.kyc_exceptions (customer_id);

create table if not exists public.customer_references (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers on delete restrict,
  name        text not null check (length(trim(name)) between 1 and 200),
  relation    text not null check (length(trim(relation)) between 2 and 200),
  mobile      text not null,
  created_by  uuid not null references public.staff_users on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists customer_references_customer_idx on public.customer_references (customer_id);

create table if not exists public.customer_onboarding_facts (
  customer_id       uuid primary key references public.customers on delete restrict,
  registration_desk boolean not null,                      -- no row: as the accepted proposal says
  updated_at        timestamptz not null default now()
);

insert into public.onboarding_policies (address_proof, reference, reason)
select 'registration_desk', 'registration_desk', 'Came with the release' where not exists (select 1 from public.onboarding_policies);

-- ── Legal entities: Pondicherry GST, and when the type was last set ──
alter table public.legal_entities
  add column if not exists type_since              timestamptz not null default clock_timestamp(),
  add column if not exists registration_checked_on date,
  add column if not exists pondy_gst               text not null default 'not_needed',
  add column if not exists pondy_arn               text,
  add column if not exists pondy_gstin             text,
  add column if not exists pondy_checked_on        date;
alter table public.legal_entities drop constraint if exists entity_pondy_gst;
alter table public.legal_entities add constraint entity_pondy_gst check (case pondy_gst
  when 'not_needed' then pondy_arn is null and pondy_gstin is null and pondy_checked_on is null
  when 'to_apply'   then pondy_arn is null and pondy_gstin is null and pondy_checked_on is not null
  when 'applied'    then pondy_arn is not null and pondy_arn ~ '^[A-Z0-9]{15}$' and pondy_gstin is null and pondy_checked_on is not null
  when 'obtained'   then pondy_gstin is not null and pondy_gstin ~ '^34[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  else false end);

-- ── Contacts: a promoter stands for an entity that isn't registered yet, as a signatory does for one that is ──
alter table public.customer_contacts add column if not exists signs_since timestamptz;
alter table public.customer_contacts drop constraint if exists contact_roles_known;
alter table public.customer_contacts add constraint contact_roles_known
  check (roles <@ array['spoc', 'communications', 'finance', 'hr', 'signatory', 'promoter'] and array_position(roles, null) is null);
alter table public.customer_contacts drop constraint if exists contact_signatory_entity;
alter table public.customer_contacts add constraint contact_signatory_entity check ((roles && array['signatory', 'promoter']) = (entity_id is not null));
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'contact_in_customer' and conrelid = 'public.customer_contacts'::regclass) then
    alter table public.customer_contacts add constraint contact_in_customer unique (id, customer_id);
  end if;
end $$;

create or replace function public.entity_type_since() returns trigger
language plpgsql as $$ begin
  if tg_op = 'INSERT' or new.company_type is distinct from old.company_type then
    new.type_since := clock_timestamp();
    new.registration_checked_on := null;
  end if;
  return new;
end $$;
drop trigger if exists legal_entities_type_since on public.legal_entities;
create trigger legal_entities_type_since before insert or update of company_type on public.legal_entities for each row execute function public.entity_type_since();

create or replace function public.contact_signs_since() returns trigger
language plpgsql as $$ begin
  if new.entity_id is null then new.signs_since := null;
  elsif tg_op = 'INSERT' then new.signs_since := clock_timestamp();
  elsif new.entity_id is distinct from old.entity_id or not (old.roles && array['signatory']) and new.roles && array['signatory'] then
    new.signs_since := clock_timestamp();
  end if;
  return new;
end $$;
drop trigger if exists customer_contacts_signs_since on public.customer_contacts;
create trigger customer_contacts_signs_since before insert or update of entity_id, roles on public.customer_contacts for each row execute function public.contact_signs_since();

-- ── Documents: people's papers belong to one person ──
alter table public.documents
  add column if not exists contact_id     uuid,
  add column if not exists id_kind        text,
  add column if not exists given          boolean not null default false,    -- the person gave it to us for this purpose
  add column if not exists said_masked    boolean not null default false,    -- whoever added it said that only the last 4 digits show
  add column if not exists expires_on     date,
  add column if not exists name_matched   boolean not null default false,    -- what the verifier checked
  add column if not exists masked_checked boolean not null default false;
alter table public.documents drop constraint if exists document_area_known;
alter table public.documents add constraint document_area_known check (area in ('company', 'identity'));
alter table public.documents drop constraint if exists document_kind_known;
alter table public.documents add constraint document_kind_known check (case area
  when 'identity' then kind in ('signatory_id', 'address_proof', 'proprietor_pan')
  else kind in ('incorporation', 'entity_pan', 'gst', 'udyam', 'signing_authority', 'company_other', 'partnership_deed') end);
alter table public.documents drop constraint if exists document_person;
alter table public.documents add constraint document_person check ((area = 'identity') = (contact_id is not null) and (area = 'identity') = given);
alter table public.documents drop constraint if exists document_id_kind;
alter table public.documents add constraint document_id_kind check (
  (kind = 'signatory_id') = (id_kind is not null) and (id_kind is null or id_kind in ('passport', 'voter_id', 'driving_licence', 'masked_aadhaar'))
  and said_masked = (id_kind is not null and id_kind = 'masked_aadhaar'));
alter table public.documents drop constraint if exists document_checked;
alter table public.documents add constraint document_checked check (case when state in ('accepting', 'accepted') and area = 'identity'
  then name_matched and (expires_on is not null) = (id_kind is not null and id_kind in ('passport', 'driving_licence')) and masked_checked = said_masked
  else not name_matched and expires_on is null and not masked_checked end);
alter table public.documents drop constraint if exists document_contact_in_customer;
alter table public.documents add constraint document_contact_in_customer foreign key (contact_id, customer_id)
  references public.customer_contacts (id, customer_id) on delete restrict;
create index if not exists documents_contact_idx on public.documents (contact_id) where contact_id is not null;

-- ── Approval requests: one more type, about a customer ──
alter table public.approval_requests drop constraint if exists approval_type_known;
alter table public.approval_requests add constraint approval_type_known
  check (type in ('lead_extension', 'price_exception', 'deposit_change', 'notice_change', 'kyc_exception'));
alter table public.approval_requests drop constraint if exists approval_target_known;
alter table public.approval_requests add constraint approval_target_known check (target_type in ('lead', 'proposal_version', 'customer'));
alter table public.approval_requests drop constraint if exists approval_commercial_shape;
alter table public.approval_requests add constraint approval_commercial_shape check (type in ('lead_extension', 'kyc_exception') or (
    target_type = 'proposal_version' and target_version >= 1 and extend_until is null
    and jsonb_typeof(terms) = 'object'
    and terms ? (case type when 'price_exception' then 'lines' when 'deposit_change' then 'deposit' else 'notice' end)));
alter table public.approval_requests drop constraint if exists approval_kyc_shape;
alter table public.approval_requests add constraint approval_kyc_shape check (type <> 'kyc_exception' or (
    target_type = 'customer' and lead_id is null and target_version is null and extend_until is null and coalesce(jsonb_typeof(terms -> 'items') = 'array', false)));
create unique index if not exists approval_requests_one_waiting_per_customer on public.approval_requests (target_id) where type = 'kyc_exception' and decision is null;

-- ════════════════════════════════════════════════════════════════════════
-- Guards and the audit log
-- ════════════════════════════════════════════════════════════════════════
-- 16's guard, with what the verifier checked written together with the decision
create or replace function public.document_guard() returns trigger
language plpgsql as $$
declare fixed text[] := array['state', 'updated_at', 'size_bytes', 'decided_by', 'decided_at', 'reject_reason', 'expires_on', 'name_matched', 'masked_checked'];
begin
  if new.state <> old.state and not (case old.state
       when 'uploading' then new.state in ('scanning', 'unfinished')
       when 'scanning'  then new.state in ('review', 'infected', 'unreadable')
       when 'review'    then new.state in ('accepting', 'rejected')
       when 'accepting' then new.state = 'accepted'
       when 'accepted'  then new.state = 'rejected'   -- only document_undo_accept does this
       else false end) then
    raise exception 'A % document can''t become %.', old.state, new.state using errcode = '42501';
  end if;
  if to_jsonb(new) - fixed is distinct from to_jsonb(old) - fixed
     or (new.size_bytes <> old.size_bytes and not (old.state = 'uploading' and new.state = 'scanning'))
     or ((new.decided_by, new.decided_at, new.reject_reason, new.expires_on, new.name_matched, new.masked_checked)
           is distinct from (old.decided_by, old.decided_at, old.reject_reason, old.expires_on, old.name_matched, old.masked_checked)
         and not ((old.state = 'review' and new.state in ('accepting', 'rejected')) or (old.state = 'accepted' and new.state = 'rejected'))) then
    raise exception 'A document''s record can''t be changed.' using errcode = '42501';
  end if;
  return new;
end $$;

-- 16's guard, but a file whose acceptance was undone has to be deleted after all, so it is work to do again
create or replace function public.document_file_guard() returns trigger
language plpgsql as $$ begin
  if (new.document_id, new.s3_name) is distinct from (old.document_id, old.s3_name)
     or (old.first_version is not null and new.first_version is distinct from old.first_version)
     or (old.sha256 is not null and new.sha256 is distinct from old.sha256)
     or (old.accepted_version is not null and (new.accepted_version, new.key_id) is distinct from (old.accepted_version, old.key_id))
     or (old.purged_at is not null and new.purged_at is distinct from old.purged_at
         and not (new.purged_at is null and old.accepted_version is not null and (select state from documents where id = old.document_id) = 'rejected')) then
    raise exception 'Where a file is kept can''t be changed.' using errcode = '42501';
  end if;
  return new;
end $$;

-- What may still change is named by each trigger. Nothing else, and nothing is deleted
create or replace function public.onboarding_record_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if tg_table_name = 'kyc_exceptions' and to_jsonb(new) - 'due_on' = to_jsonb(old) - 'due_on' then return new; end if;
    if tg_table_name = 'checklist_marks' and to_jsonb(old) ->> 'undone_at' is null
       and to_jsonb(new) - array['undone_by', 'undone_at'] = to_jsonb(old) - array['undone_by', 'undone_at'] then return new; end if;
  end if;
  raise exception 'Onboarding records are kept as they are.' using errcode = '42501';
end $$;

do $$ declare t text; begin
  foreach t in array array['onboarding_policies', 'customer_verifications', 'checklist_marks', 'kyc_exceptions'] loop
    execute format('drop trigger if exists %s_guard on public.%I', t, t);
    execute format('create trigger %s_guard before update or delete on public.%I for each row execute function public.onboarding_record_guard()', t, t);
  end loop;
  foreach t in array array['customer_references', 'customer_onboarding_facts'] loop
    execute format('drop trigger if exists %s_kept on public.%I', t, t);
    execute format('create trigger %s_kept before delete on public.%I for each row execute function public.customer_kept_guard()', t, t);
  end loop;
  foreach t in array array['onboarding_policies', 'customer_verifications', 'checklist_marks', 'kyc_exceptions', 'customer_references', 'customer_onboarding_facts'] loop
    execute format('drop trigger if exists %s_no_truncate on public.%I', t, t);
    execute format('create trigger %s_no_truncate before truncate on public.%I for each statement execute function public.%s()', t, t,
                   case when t in ('customer_references', 'customer_onboarding_facts') then 'customer_kept_guard' else 'onboarding_record_guard' end);
    execute format('drop trigger if exists %s_audit on public.%I', t, t);
    execute format('create trigger %s_audit after insert or update on public.%I for each row execute function public.audit_row(%L)', t, t,
                   case t when 'onboarding_policies' then 'version' when 'customer_verifications' then 'customer_id' when 'customer_onboarding_facts' then 'customer_id' else 'id' end);
  end loop;
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- The checklist (FR-1, FR-2) and the onboarding state (FR-7)
-- ════════════════════════════════════════════════════════════════════════
drop view if exists public.action_summary;
drop view if exists public.action_items;
drop view if exists public.customer_onboarding;
drop view if exists public.customer_checklist;

-- What staff said, else what the accepted proposal says. Runs as the reader
create or replace function public.takes_registration_desk(p_customer uuid) returns boolean
language sql stable as $$
  select coalesce((select f.registration_desk from public.customer_onboarding_facts f where f.customer_id = p_customer),
    exists (select 1 from public.lead_customers k join public.proposals p on p.lead_id = k.lead_id
              join public.proposal_versions v on v.proposal_id = p.id and v.outcome = 'accepted'
              join public.proposal_lines l on l.version_id = v.id
             where k.customer_id = p_customer and l.service_code = 'registration_desk'))
$$;

-- One row per item of each legal entity of each open customer. An item that isn't asked for has no row.
-- contact_id is set where every signatory or promoter has their own
create view public.customer_checklist with (security_invoker = true) as
with c as materialized (
  select x.id as customer_id, v.verified_at, p.address_proof, p.reference,
         case when 'registration_desk' in (p.address_proof, p.reference) then public.takes_registration_desk(x.id) else false end as desk,
         exists (select 1 from public.customer_references r where r.customer_id = x.id) as has_reference
    from public.customers x
    left join public.customer_verifications v on v.customer_id = x.id
    -- a policy change is for customers who have no number yet
    join public.onboarding_policies p on p.version = coalesce(v.policy_version, (select max(version) from public.onboarding_policies))
   where x.closed_at is null),
people as materialized (
  select k.id as contact_id, k.entity_id, k.signs_since
    from public.customer_contacts k join public.legal_entities e on e.id = k.entity_id
   where k.left_on is null and ('signatory' = any (k.roles) or e.company_type = 'to_be_registered')),
marks as materialized (select * from public.checklist_marks where undone_at is null),
e as materialized (
  select e.id as entity_id, e.type_since, coalesce(e.company_type, '') as type,
         c.*,
         c.address_proof = 'always' or (c.address_proof = 'registration_desk' and c.desk) as p_address,
         c.reference = 'always' or (c.reference = 'registration_desk' and c.desk) as p_reference,
         aa.id as asked_address, ar.id as asked_reference,
         -- signatories who came after the number need a signing authority accepted since then
         (select max(p.signs_since) from people p where p.entity_id = e.id and p.signs_since > c.verified_at) as signer_since,
         case when e.company_type = 'to_be_registered' then e.intended_form is not null and e.proposed_name <> ''
              else e.legal_name <> '' and e.registered_address <> ''
                   and (e.registration_no is not null or e.company_type in ('partnership', 'proprietorship'))
                   and (e.pan is not null or e.company_type = 'proprietorship') end as details_ok
    from public.legal_entities e join c on c.customer_id = e.customer_id
    left join marks aa on aa.entity_id = e.id and aa.mark = 'asked_for' and aa.item = 'address_proof'
    left join marks ar on ar.entity_id = e.id and ar.mark = 'asked_for' and ar.item = 'reference'),
i as (
  select e.entity_id, null::uuid as contact_id, v.n, v.item, v.need, null::timestamptz as person_since, null::uuid as asked_id
    from e cross join lateral (values
      (1, 'company_type',      case when e.type = '' then 'required' end),
      (2, 'company_details',   case when e.type <> '' then 'required' end),
      (3, 'incorporation',     case when e.type in ('private_limited', 'public_limited', 'opc', 'llp') then 'required' when e.type = 'to_be_registered' then 'after' end),
      (4, 'entity_pan',        case when e.type in ('private_limited', 'public_limited', 'opc', 'llp', 'partnership') then 'required' when e.type = 'to_be_registered' then 'after' end),
      (5, 'proprietor_pan',    case when e.type = 'proprietorship' then 'required' end),
      (6, 'partnership_deed',  case when e.type = 'partnership' then 'required' end),
      (8, 'signing_authority', case when e.type in ('private_limited', 'public_limited', 'opc', 'llp', 'partnership') then 'required' end),
      (11, 'gst',              case when e.type = 'to_be_registered' then 'after' when e.type <> '' then 'optional' end),
      (12, 'udyam',            case when e.type = 'to_be_registered' then 'after' when e.type <> '' then 'optional' end)) v(n, item, need)
   where v.need is not null
  union all
  -- an ID of each signatory or promoter; with nobody named yet, one row that says so
  select e.entity_id, p.contact_id, 7, 'signatory_id', 'required', p.signs_since, null
    from e left join people p on p.entity_id = e.entity_id where e.type <> ''
  union all
  select e.entity_id, p.contact_id, 9, 'address_proof', 'required', p.signs_since, e.asked_address
    from e left join people p on p.entity_id = e.entity_id and e.type = 'to_be_registered'
   where (e.type in ('llp', 'partnership', 'proprietorship', 'to_be_registered') and e.p_address) or (e.type <> '' and e.asked_address is not null)
  union all
  select e.entity_id, null, 10, 'reference', 'required', null, e.asked_reference
    from e where (e.type in ('proprietorship', 'to_be_registered') and e.p_reference) or (e.type <> '' and e.asked_reference is not null)),
s as (
  select i.*, e.customer_id, e.verified_at, na.id as na_id, na.reason as na_reason,
         greatest(e.type_since, i.person_since, a.created_at, e.verified_at, case when i.item = 'signing_authority' then e.signer_since end) as since,
         a.reason as asked_reason, d.valid_to, d.reject_reason, d.document_id,
         case when i.need = 'after' then 'after_registration'
              when i.item = 'company_details' and e.details_ok or i.item = 'reference' and e.has_reference or d.valid_to >= (select public.today_ist()) then 'verified'
              when na.id is not null then 'not_applicable'
              when d.working then 'uploaded'
              when d.last_decided = 'accepted' then 'expired'
              when d.last_decided = 'rejected' then 'rejected'
              else 'pending' end as status
    from i join e on e.entity_id = i.entity_id
    left join marks na on na.entity_id = i.entity_id and na.item = i.item and na.mark = 'not_applicable' and na.contact_id is not distinct from i.contact_id
    left join marks a on a.id = i.asked_id
    left join lateral (
      select max(coalesce(d.expires_on, 'infinity')) filter (where d.state = 'accepted') as valid_to,
             bool_or(d.state in ('scanning', 'review', 'accepting')) as working,
             (array_agg(d.state order by d.created_at desc, d.version_no desc) filter (where d.state in ('accepted', 'rejected')))[1] as last_decided,
             (array_agg(d.reject_reason order by d.created_at desc, d.version_no desc) filter (where d.state in ('accepted', 'rejected')))[1] as reject_reason,
             -- the one in use: the accepted one that lasts longest
             (array_agg(d.id order by coalesce(d.expires_on, 'infinity') desc, d.created_at desc) filter (where d.state = 'accepted'))[1] as document_id
        from public.documents d
       where d.customer_id = e.customer_id and d.kind = i.item
         -- with no signatory named, nobody's ID counts
         and case when i.contact_id is not null then d.contact_id = i.contact_id else d.entity_id = i.entity_id and i.item <> 'signatory_id' end
         and (i.item <> 'signing_authority' or e.signer_since is null or d.state <> 'accepted' or d.decided_at > e.signer_since)) d on true)
select s.customer_id, s.entity_id, s.contact_id, s.n as position, s.item, s.need, s.status, s.since,
       case s.status when 'rejected' then s.reject_reason when 'not_applicable' then s.na_reason end as reason,
       s.na_id, s.asked_id, s.asked_reason, s.document_id, nullif(s.valid_to, 'infinity') as expires_on,
       x.id as exception_id, x.reason as exception_reason, x.responsible_id, x.due_on as exception_due_on, x.approval_id,
       s.verified_at is not null as numbered,
       s.need = 'required' and s.status not in ('verified', 'not_applicable') as is_open
  from s left join public.kyc_exceptions x on x.entity_id = s.entity_id and x.item = s.item and x.contact_id is not distinct from s.contact_id
        and s.status not in ('verified', 'not_applicable');

-- One row per open customer
create view public.customer_onboarding with (security_invoker = true) as
with l as materialized (
  select customer_id, count(*) filter (where is_open) as open_items, count(*) filter (where is_open and exception_id is not null) as open_exceptions,
         count(*) filter (where status = 'uploaded') as to_review,
         coalesce(bool_and(status = 'uploaded') filter (where is_open), false) as all_sent,
         coalesce(bool_or(status in ('rejected', 'expired')) filter (where is_open), false) as to_correct,
         bool_or(status not in ('pending', 'after_registration')) as started
    from public.customer_checklist group by customer_id),
changed as materialized (
  select customer_id, max(at) as at from (
    select id as customer_id, updated_at as at from public.customers
    union all select customer_id, updated_at from public.legal_entities
    union all select customer_id, updated_at from public.customer_contacts
    union all select customer_id, updated_at from public.documents
    union all select customer_id, coalesce(undone_at, created_at) from public.checklist_marks
    union all select customer_id, updated_at from public.customer_references
    union all select customer_id, updated_at from public.customer_onboarding_facts) x group by customer_id)
select c.id as customer_id,
       case when v.customer_id is not null then case when l.open_exceptions > 0 then 'verified_exceptions' else 'verified' end
            when not l.started then 'not_started'
            when l.open_items = 0 then 'ready'
            when l.to_correct then 'needs_correction'
            when l.all_sent then 'under_verification'
            else 'in_progress' end as state,
       exists (select 1 from public.legal_entities e where e.customer_id = c.id and e.company_type = 'to_be_registered') as registration_pending,
       public.takes_registration_desk(c.id) as registration_desk,
       l.open_items, l.open_exceptions, l.to_review, changed.at as changed_at,
       v.verified_at, coalesce(nullif(s.full_name, ''), s.email) as verified_by_name, v.approval_id
  from public.customers c
  join l on l.customer_id = c.id
  join changed on changed.customer_id = c.id
  left join public.customer_verifications v on v.customer_id = c.id
  left join public.staff_users s on s.user_id = v.verified_by
 where c.closed_at is null;

-- ── 16's list, with who the paper belongs to and what was checked ──
drop view if exists public.document_overview;
create view public.document_overview with (security_invoker = true) as
select d.id, d.customer_id, d.entity_id, d.area, d.kind, d.series_id, d.version_no, d.replaces, d.state, d.file_name, d.content_type, d.size_bytes,
       d.created_by, d.created_at, coalesce(nullif(a.full_name, ''), a.email) as added_by_name,
       d.decided_at, coalesce(nullif(w.full_name, ''), w.email) as decided_by_name, d.reject_reason,
       d.state not in ('rejected', 'infected', 'unreadable', 'unfinished')
         and not exists (select 1 from public.documents n where n.series_id = d.series_id and n.version_no > d.version_no
                           and n.state not in ('rejected', 'infected', 'unreadable', 'unfinished')) as is_latest,
       d.contact_id, d.id_kind, d.expires_on, d.name_matched, d.masked_checked
  from public.documents d
  left join public.staff_users a on a.user_id = d.created_by
  left join public.staff_users w on w.user_id = d.decided_by;

-- ════════════════════════════════════════════════════════════════════════
-- Setting it up: the policy, the registration desk, marks, references (FR-2, FR-3)
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.set_onboarding_policy(p_address_proof text, p_reference text, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare cur onboarding_policies; v_version int;
begin
  perform require(public.is_super(), 'Only a super admin can change the onboarding policy.');
  if not public.mfa_fresh(10) then perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.'); end if;
  perform need_reason(p_reason);
  perform require(coalesce(p_address_proof in ('registration_desk', 'always', 'never') and p_reference in ('registration_desk', 'always', 'never'), false), 'Choose when each item is asked for.');
  perform pg_advisory_xact_lock(hashtext('public.onboarding_policies'));
  select * into cur from onboarding_policies order by version desc limit 1;
  perform require((cur.address_proof, cur.reference) is distinct from (p_address_proof, p_reference), 'That is how it is set already.');
  perform set_reason(trim(p_reason));
  insert into onboarding_policies (address_proof, reference, reason, created_by) values (p_address_proof, p_reference, trim(p_reason), auth.uid()) returning version into v_version;
  return v_version;
end $$;

create or replace function public.set_registration_desk(p_customer uuid, p_desk boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare c customers;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  c := customer_lock(p_customer);
  perform need_reason(p_reason);
  perform require(p_desk is not null and p_desk <> takes_registration_desk(c.id), 'That is how it is set already.');
  perform set_reason(trim(p_reason));
  insert into customer_onboarding_facts (customer_id, registration_desk) values (c.id, p_desk)
  on conflict (customer_id) do update set registration_desk = excluded.registration_desk, updated_at = now();
end $$;

-- "Not applicable" counts towards the number, so it is for verifiers (T3). Asking for one more item is for any staff member
create or replace function public.mark_checklist_item(p_entity uuid, p_contact uuid, p_item text, p_mark text, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c customers; v_customer uuid; v_id uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  perform require(coalesce(p_mark in ('not_applicable', 'asked_for'), false), 'Choose what to do with this item.');
  if p_mark = 'not_applicable' then
    if not public.is_kyc_verifier() then perform refuse('not_a_verifier', 'Only a KYC verifier or a super admin can do this.'); end if;
    if not public.mfa_fresh(10) then perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.'); end if;
  end if;
  perform need_reason(p_reason);
  select customer_id into v_customer from legal_entities where id = p_entity;   -- never changes
  perform require(found, 'Legal entity not found.');
  c := customer_lock(v_customer);
  if p_mark = 'asked_for' then
    perform require(coalesce(p_item in ('address_proof', 'reference') and p_contact is null, false), 'Only an address proof or a local reference can be asked for.');
    if exists (select 1 from customer_checklist where entity_id = p_entity and item = p_item) then perform refuse('already_asked', 'This is on the checklist already.'); end if;
  else
    perform require(coalesce(p_item in ('incorporation', 'entity_pan', 'proprietor_pan', 'partnership_deed', 'signatory_id', 'signing_authority', 'address_proof', 'reference'), false)
                    and (p_item <> 'signatory_id' or p_contact is not null), 'This item can''t be marked as not applicable.');
    if not exists (select 1 from customer_checklist where entity_id = p_entity and item = p_item and contact_id is not distinct from p_contact and is_open) then
      perform refuse('item_not_open', 'This item isn''t open any more.');
    end if;
  end if;
  insert into checklist_marks (customer_id, entity_id, contact_id, item, mark, reason, created_by)
  values (c.id, p_entity, p_contact, p_item, p_mark, trim(p_reason), auth.uid()) returning id into v_id;
  perform log_event('CHECKLIST_MARKED', c.id, 'legal_entity', p_entity, jsonb_build_object('item', p_item, 'mark', p_mark));
  return v_id;
end $$;

create or replace function public.undo_checklist_mark(p_mark uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c customers; m checklist_marks;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  select * into m from checklist_marks where id = p_mark;
  perform require(found, 'Mark not found.');
  if m.mark = 'not_applicable' and not public.is_kyc_verifier() then perform refuse('not_a_verifier', 'Only a KYC verifier or a super admin can do this.'); end if;
  c := customer_lock(m.customer_id);
  if c.customer_no is not null then perform refuse('customer_has_number', 'This customer has a number, so this can''t be undone.'); end if;
  update checklist_marks set undone_by = auth.uid(), undone_at = now() where id = p_mark and undone_at is null;
  perform require(found, 'This was undone already.');
  perform log_event('CHECKLIST_MARK_UNDONE', c.id, 'legal_entity', m.entity_id, jsonb_build_object('item', m.item, 'mark', m.mark));
end $$;

create or replace function public.save_customer_reference(p_id uuid, p_customer uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare c customers; v_id uuid := p_id; v_name text := trim(coalesce(p ->> 'name', '')); v_relation text := trim(coalesce(p ->> 'relation', '')); v_mobile text := trim(coalesce(p ->> 'mobile', ''));
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  c := customer_lock(p_customer);
  perform require(length(v_name) between 1 and 200, 'Enter the reference''s name.');
  perform require(length(v_relation) between 2 and 200, 'Say how they know the client.');
  perform require(length(regexp_replace(v_mobile, '\D', '', 'g')) between 10 and 15, 'The mobile number should have 10 digits (or include the country code).');
  if p_id is null then
    insert into customer_references (customer_id, name, relation, mobile, created_by) values (c.id, v_name, v_relation, v_mobile, auth.uid()) returning id into v_id;
  else
    update customer_references set name = v_name, relation = v_relation, mobile = v_mobile, updated_at = now() where id = p_id and customer_id = c.id;
    perform require(found, 'Reference not found.');
  end if;
  return v_id;
end $$;

-- 14's function, with the promoter
create or replace function public.save_customer_contact(p_id uuid, p_customer uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare c customers; cur customer_contacts; v_id uuid := p_id; v_roles text[]; v_entity uuid; v_type text;
        v_mobile text := trim(coalesce(p ->> 'mobile', '')); v_wa text := trim(coalesce(p ->> 'whatsapp', '')); v_email text := lower(trim(coalesce(p ->> 'email', '')));
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  c := customer_lock(p_customer);
  if p_id is not null then
    select * into cur from customer_contacts where id = p_id and customer_id = c.id for update;
    perform require(found, 'Contact not found.');
    if cur.left_on is not null then perform refuse('contact_has_left', 'This contact has left. Choose "Still works there" first.'); end if;
  end if;
  perform require(length(trim(coalesce(p ->> 'name', ''))) between 1 and 200, 'Enter the contact''s name.');
  perform require(v_mobile = '' or length(regexp_replace(v_mobile, '\D', '', 'g')) between 10 and 15, 'The mobile number should have 10 digits (or include the country code).');
  perform require(v_wa = '' or length(regexp_replace(v_wa, '\D', '', 'g')) between 10 and 15, 'The WhatsApp number should have 10 digits (or include the country code).');
  perform require(v_email = '' or v_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$', 'Enter a valid email or leave it blank.');
  perform require(jsonb_array_length(coalesce(nullif(p -> 'roles', 'null'), '[]')) > 0, 'Pick at least one role.');
  perform require(not exists (select 1 from jsonb_array_elements_text(p -> 'roles') r where r <> all (array['spoc', 'communications', 'finance', 'hr', 'signatory', 'promoter'])), 'Unknown role.');
  -- Each role once, in one order
  v_roles := array(select r from unnest(array['spoc', 'communications', 'finance', 'hr', 'signatory', 'promoter']) with ordinality x(r, n) where p -> 'roles' ? r order by n);
  if v_roles && array['signatory', 'promoter'] then
    select id, company_type into v_entity, v_type from legal_entities where id = nullif(p ->> 'entity_id', '')::uuid and customer_id = c.id;
    perform require(found, 'Pick which company they sign for.');
    if 'promoter' = any (v_roles) and v_type is distinct from 'to_be_registered' then
      perform refuse('promoter_registered', 'Only a company that is still to be registered has promoters. Choose "Authorised signatory" instead.');
    end if;
  end if;
  if 'spoc' = any (v_roles) then
    perform customer_free_main_contact(c.id, p_id);
  elsif 'spoc' = any (cur.roles) then
    perform refuse('main_contact_needed', 'This is the main contact. Give that role to someone else first.');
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


-- ════════════════════════════════════════════════════════════════════════
-- People's papers (FR-4, FR-4a): 16's two functions, with whose paper it is and what the verifier checked.
-- The first forms stay for tabs left open; a person's paper needs the new ones
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.document_start(p_customer uuid, p_entity uuid, p_kind text, p_replaces uuid, p_file_name text, p_type text, p_size bigint, p_facts jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare c customers; e legal_entities; o documents; v_id uuid := gen_random_uuid(); v_version int := 1;
        k customer_contacts; v_contact uuid; v_id_kind text; v_masked boolean := false; v_person boolean := coalesce(p_kind in ('signatory_id', 'address_proof', 'proprietor_pan'), false);
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can add documents.');
  if files_mode() = 'off' then perform refuse('files_off', 'Documents can''t be added yet.'); end if;
  if p_kind is null or p_kind not in ('incorporation', 'entity_pan', 'gst', 'udyam', 'signing_authority', 'company_other', 'partnership_deed', 'signatory_id', 'address_proof', 'proprietor_pan') then
    perform refuse('kind_not_yet', 'This kind of document can''t be added yet.');
  end if;
  if coalesce(p_type, '') not in ('application/pdf', 'image/jpeg', 'image/png') then perform refuse('file_type', 'Choose a PDF, JPG or PNG file.'); end if;
  if coalesce(p_size, 0) not between 1 and 10485760 then perform refuse('file_size', 'The file is empty or larger than 10 MB.'); end if;
  if length(trim(coalesce(p_file_name, ''))) not between 1 and 200 or p_file_name ~ '[[:cntrl:]]' then perform refuse('file_name', 'Give the file a name of up to 200 characters.'); end if;
  c := customer_lock(p_customer);                          -- so two people can't add the same version
  select * into e from legal_entities where id = p_entity and customer_id = c.id;
  perform require(found, 'Legal entity not found.');
  if p_kind = 'entity_pan' and e.company_type is null then perform refuse('company_type_needed', 'Set the company type first.'); end if;
  if p_kind = 'entity_pan' and e.company_type = 'proprietorship' then perform refuse('proprietor_pan', 'A proprietor''s PAN is a person''s paper. Add it as "Proprietor''s PAN".'); end if;
  if p_kind = 'proprietor_pan' and e.company_type is distinct from 'proprietorship' then perform refuse('not_a_proprietorship', 'Only a proprietorship has a proprietor''s PAN.'); end if;
  if p_kind = 'partnership_deed' and e.company_type is distinct from 'partnership' then perform refuse('not_a_partnership', 'Only a partnership has a partnership deed.'); end if;
  if v_person then
    if coalesce(p_facts ->> 'contact_id', '') = '' then perform refuse('person_needed', 'Pick whose paper this is.'); end if;
    select * into k from customer_contacts where id = (p_facts ->> 'contact_id')::uuid and customer_id = c.id;
    perform require(found, 'Contact not found.');
    if k.left_on is not null then perform refuse('contact_has_left', 'This contact has left. Their papers aren''t needed any more.'); end if;
    -- Nobody else's papers are needed, so nobody else's are taken
    if k.entity_id is distinct from p_entity then perform refuse('person_not_signatory', 'Papers are only taken for a signatory or promoter of this company.'); end if;
    if p_kind = 'signatory_id' then
      v_id_kind := p_facts ->> 'id_kind';
      if v_id_kind is null or v_id_kind not in ('passport', 'voter_id', 'driving_licence', 'masked_aadhaar') then perform refuse('id_kind_needed', 'Choose which kind of ID it is.'); end if;
      v_masked := v_id_kind = 'masked_aadhaar';
    end if;
    if (p_facts -> 'given') is distinct from 'true'::jsonb then perform refuse('given_needed', 'Confirm that this person gave it to us for this purpose.'); end if;
    if v_masked and (p_facts -> 'masked') is distinct from 'true'::jsonb then perform refuse('masked_needed', 'Confirm that only the last 4 digits show. An unmasked copy can''t be added.'); end if;
    v_contact := k.id;
  end if;
  if p_replaces is not null then
    select * into o from documents where id = p_replaces and customer_id = c.id;
    perform require(found, 'Document not found.');
    perform require(o.kind = p_kind and o.entity_id = p_entity, 'A new version must be the same kind of document for the same legal entity.');
    perform require(o.contact_id is not distinct from v_contact, 'A new version must belong to the same person.');
    -- Trying again after an upload that failed on the way: that try is given up
    update documents set state = 'unfinished', updated_at = now() where series_id = o.series_id and state = 'uploading' and created_by = auth.uid();
    if exists (select 1 from documents where series_id = o.series_id and version_no > o.version_no and state not in ('rejected', 'infected', 'unreadable', 'unfinished')) then
      perform refuse('document_replaced', 'Someone has added a newer version already.');
    end if;
    select max(version_no) + 1 into v_version from documents where series_id = o.series_id;
  end if;
  insert into documents (id, customer_id, entity_id, area, kind, contact_id, id_kind, given, said_masked, series_id, version_no, replaces, file_name, content_type, size_bytes, created_by)
  values (v_id, c.id, p_entity, case when v_person then 'identity' else 'company' end, p_kind, v_contact, v_id_kind, v_person, v_masked, coalesce(o.series_id, v_id), v_version, p_replaces, trim(p_file_name), p_type, p_size, auth.uid());
  insert into document_files (document_id) values (v_id);
  perform log_event('DOCUMENT_ADDED', c.id, 'document', v_id, jsonb_build_object('kind', p_kind, 'version', v_version));
  return v_id;
end $$;

create or replace function public.document_start(p_customer uuid, p_entity uuid, p_kind text, p_replaces uuid, p_file_name text, p_type text, p_size bigint) returns uuid
language sql security definer set search_path = public as $$
  select document_start(p_customer, p_entity, p_kind, p_replaces, p_file_name, p_type, p_size, '{}'::jsonb)
$$;

create or replace function public.document_accept(p_document uuid, p_checks jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d documents := document_for_decision(p_document); v_expires date;
begin
  if d.state in ('accepting', 'accepted') then return d.state; end if;
  if d.state = 'rejected' then perform refuse('document_decided', 'This document was rejected. Add a new version.'); end if;
  if d.state <> 'review' then perform refuse('document_not_ready', 'This document isn''t ready for review.'); end if;
  if d.area = 'identity' then
    if (p_checks -> 'name_matches') is distinct from 'true'::jsonb then perform refuse('name_check_needed', 'Confirm that the name on it matches.'); end if;
    if d.id_kind in ('passport', 'driving_licence') then
      begin v_expires := nullif(p_checks ->> 'expires_on', '')::date; exception when others then v_expires := null; end;
      if v_expires is null then perform refuse('expiry_needed', 'Enter the expiry date on it.'); end if;
      if v_expires < public.today_ist() then perform refuse('paper_expired', 'This has expired, so it can''t be accepted. Reject it and ask for a valid one.'); end if;
      perform require(v_expires <= public.today_ist() + 36525, 'Check the expiry date.');
    end if;
    if d.said_masked and (p_checks -> 'masked') is distinct from 'true'::jsonb then
      perform refuse('masked_check_needed', 'Confirm that only the last 4 digits show. If the full number shows, reject it: the copy is deleted at once.');
    end if;
  end if;
  update documents set name_matched = d.area = 'identity', expires_on = v_expires, masked_checked = d.said_masked, state = 'accepting', decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = d.id;
  return 'accepting';
end $$;

create or replace function public.document_accept(p_document uuid) returns text
language sql security definer set search_path = public as $$ select document_accept(p_document, '{}'::jsonb) $$;

-- FR-4b: an accepted copy that shows a full Aadhaar number is deleted from the store, new version or not. For nothing
-- else: every other accepted paper is kept. The backup's locked copy goes by itself within 90 days
create or replace function public.document_undo_accept(p_document uuid, p_full_aadhaar boolean, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare d documents := document_for_decision(p_document);
begin
  if p_full_aadhaar is not true then perform refuse('only_full_aadhaar', 'An accepted document can be removed only when it shows a full Aadhaar number.'); end if;
  perform need_reason(p_reason);
  if d.state = 'rejected' then return d.state; end if;
  if d.state <> 'accepted' then perform refuse('document_not_ready', 'This document isn''t accepted yet. Try again in a minute.'); end if;
  update documents set state = 'rejected', reject_reason = left('It shows a full Aadhaar number. ' || trim(p_reason), 1000), decided_by = auth.uid(), decided_at = now(),
         expires_on = null, name_matched = false, masked_checked = false, updated_at = now() where id = d.id;
  update document_files set purged_at = null where document_id = d.id;
  perform log_event('DOCUMENT_REMOVED', d.customer_id, 'document', d.id, jsonb_build_object('kind', d.kind, 'version', d.version_no));
  return 'rejected';
end $$;

-- 16's, with that one condition on when a file counts as deleted
create or replace function public.document_moved(p_document uuid, p_to text, p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d documents;
begin
  select * into d from documents where id = p_document for update;
  perform require(found, 'Document not found.');
  if p_to = 'scanning' and d.state = 'uploading' then
    perform require(length(coalesce(p ->> 'version', '')) > 0, 'The upload needs its version.');
    update document_files set first_version = p ->> 'version' where document_id = d.id;
    update documents set state = p_to, size_bytes = (p ->> 'size')::int, updated_at = now() where id = d.id;
  elsif p_to = 'unfinished' and d.state = 'uploading' and d.created_at < now() - interval '15 minutes' then
    update documents set state = p_to, updated_at = now() where id = d.id;
  elsif p_to = 'review' and d.state = 'scanning' then
    perform require(length(coalesce(p ->> 'sha256', '')) > 0, 'The scanned file needs its hash.');
    update document_files set sha256 = p ->> 'sha256' where document_id = d.id;
    update documents set state = p_to, updated_at = now() where id = d.id;
  elsif p_to in ('infected', 'unreadable') and d.state = 'scanning' then
    update documents set state = p_to, updated_at = now() where id = d.id;
    perform log_event('DOCUMENT_' || upper(p_to), d.customer_id, 'document', d.id, jsonb_build_object('kind', d.kind, 'version', d.version_no));
  elsif p_to = 'accepted' and d.state = 'accepting' then
    perform require(length(coalesce(p ->> 'version', '')) > 0 and length(coalesce(p ->> 'key', '')) > 0, 'The accepted copy needs its version and key.');
    update document_files set accepted_version = p ->> 'version', key_id = p ->> 'key' where document_id = d.id;
    update documents set state = p_to, updated_at = now() where id = d.id;
    perform log_event('DOCUMENT_ACCEPTED', d.customer_id, 'document', d.id, jsonb_build_object('kind', d.kind, 'version', d.version_no));
  elsif p_to = 'purged' and d.state in ('accepted', 'rejected', 'infected', 'unreadable', 'unfinished') then
    -- After an acceptance is undone, only a call that saw it undone has deleted the accepted file too
    update document_files set purged_at = now() where document_id = d.id and purged_at is null
       and (d.state <> 'rejected' or accepted_version is null or p ->> 'of' = 'rejected');
  end if;
  return (select state from documents where id = d.id);
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- The number (FR-5) and exceptions (FR-6)
-- ════════════════════════════════════════════════════════════════════════
-- A waiting request that has lost its purpose
create or replace function public.close_customer_approvals(p_customer uuid, p_why text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_prev text := coalesce(current_setting('pb.reason', true), '');
begin
  perform set_config('pb.reason', p_why, true);
  for r in update approval_requests set decision = 'no_longer_needed', decision_reason = p_why, decided_by = auth.uid(), decided_at = now()
            where type = 'kyc_exception' and target_id = p_customer and decision is null returning * loop
    perform log_event('APPROVAL_CLOSED', p_customer, 'approval_request', r.id, jsonb_build_object('type', r.type));
  end loop;
  perform set_config('pb.reason', v_prev, true);
end $$;

create or replace function public.close_approvals_on_customer_closed() returns trigger
language plpgsql security definer set search_path = public as $$ begin
  perform close_customer_approvals(new.id, 'The customer was closed');
  return null;
end $$;
drop trigger if exists customers_close_waiting_approvals on public.customers;
create trigger customers_close_waiting_approvals after update of closed_at on public.customers
  for each row when (new.closed_at is not null and old.closed_at is null) execute function public.close_approvals_on_customer_closed();

-- The caller holds the customer's row lock and has checked the list. Customers are never deleted, so the highest number
-- plus one never comes back, and a transaction that fails leaves no gap
create or replace function public.issue_customer_number(p_customer uuid, p_approval uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_no text;
begin
  if exists (select 1 from customers where id = p_customer and customer_no is not null) then
    perform refuse('customer_has_number', 'This customer has a number already.');
  end if;
  insert into customer_verifications (customer_id, verified_by, policy_version, items, approval_id)
  select p_customer, auth.uid(), (select max(version) from onboarding_policies),
         jsonb_agg(jsonb_build_object('entity_id', entity_id, 'contact_id', contact_id, 'item', item, 'need', need, 'status', status, 'document_id', document_id) order by entity_id, position, contact_id), p_approval
    from customer_checklist where customer_id = p_customer;
  perform pg_advisory_xact_lock(hashtext('public.customers number'));
  select 'PBC-' || lpad(n::text, greatest(5, length(n::text)), '0') into v_no
    from (select coalesce(max(substr(customer_no, 5)::bigint), 0) + 1 as n from customers) x;
  update customers set customer_no = v_no, updated_at = now() where id = p_customer;
  perform close_customer_approvals(p_customer, 'The customer was verified');
  perform log_event('CUSTOMER_VERIFIED', p_customer, 'customer', p_customer, jsonb_build_object('customer_no', v_no, 'with_exceptions', p_approval is not null));
  return v_no;
end $$;

create or replace function public.verify_customer(p_customer uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c customers;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  if not public.is_kyc_verifier() then perform refuse('not_a_verifier', 'Only a KYC verifier or a super admin can verify a customer.'); end if;
  if not public.mfa_fresh(10) then perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.'); end if;
  c := customer_lock(p_customer);
  if c.customer_no is not null then perform refuse('customer_has_number', 'This customer has a number already.'); end if;
  if exists (select 1 from customer_checklist where customer_id = c.id and is_open) then
    perform refuse('checklist_open', 'Something on the checklist is still open.');
  end if;
  return issue_customer_number(c.id, null);
end $$;

-- p_items: [{"entity_id", "contact_id", "item", "reason", "responsible_id", "due_on"}], every open item and nothing else
create or replace function public.request_kyc_exceptions(p_customer uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare c customers; v jsonb; v_items jsonb := '[]'; v_who uuid; v_due date; v_reason text; n_open int;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can ask for approval.');
  c := customer_lock(p_customer);
  if c.customer_no is not null then perform refuse('customer_has_number', 'This customer has a number already.'); end if;
  select requested_by into v_who from approval_requests where type = 'kyc_exception' and target_id = c.id and decision is null;
  if found then perform refuse('approval_waiting_exists', staff_name(v_who) || ' already asked for this customer. Withdraw that request first if it needs changing.'); end if;
  select count(*) into n_open from customer_checklist where customer_id = c.id and is_open;
  if n_open = 0 then perform refuse('nothing_missing', 'Nothing is missing, so no exception is needed.'); end if;
  if exists (select 1 from customer_checklist where customer_id = c.id and is_open and (item = 'company_type' or item in ('signatory_id', 'address_proof') and contact_id is null
                                                                                          and not exists (select 1 from customer_contacts k where k.entity_id = customer_checklist.entity_id and k.left_on is null))) then
    perform refuse('basics_needed', 'Set each company''s type and name at least one signatory first.');
  end if;
  perform require(coalesce(jsonb_typeof(p_items) = 'array', false), 'List the missing items.');
  for v in select k.x from jsonb_array_elements(p_items) k(x) loop
    if not exists (select 1 from customer_checklist where customer_id = c.id and is_open and entity_id::text = v ->> 'entity_id' and item = v ->> 'item'
                     and contact_id::text is not distinct from nullif(v ->> 'contact_id', '')) then
      perform refuse('checklist_changed', 'The checklist has changed. Look at it again and ask once more.');
    end if;
    v_reason := trim(coalesce(v ->> 'reason', ''));
    perform require(length(v_reason) between 3 and 1000, 'Give a reason for each missing item.');
    perform require(exists (select 1 from staff_users where user_id::text = v ->> 'responsible_id' and status = 'active' and role in ('staff', 'super_admin')),
                    'Pick who is responsible for each missing item.');
    begin v_due := nullif(v ->> 'due_on', '')::date; exception when others then v_due := null; end;
    if v_due is null or v_due not between public.today_ist() and public.today_ist() + 90 then
      perform refuse('date_out_of_range', 'Pick a date between today and ' || ist_date_text(public.today_ist() + 90) || ' for each missing item.');
    end if;
    v_items := v_items || jsonb_build_object('entity_id', v ->> 'entity_id', 'contact_id', nullif(v ->> 'contact_id', ''), 'item', v ->> 'item',
                                             'reason', v_reason, 'responsible_id', v ->> 'responsible_id', 'due_on', v_due);
  end loop;
  if (select count(distinct (t ->> 'entity_id', t ->> 'contact_id', t ->> 'item')) from jsonb_array_elements(v_items) t) <> n_open or jsonb_array_length(v_items) <> n_open then
    perform refuse('items_missing', 'List every item that is still open, once each.');
  end if;
  select left(string_agg(distinct t ->> 'reason', '; '), 1000) into v_reason from jsonb_array_elements(v_items) t;
  return insert_approval_request('kyc_exception', null, 'customer', c.id, null, null, jsonb_build_object('items', v_items), v_reason);
end $$;

create or replace function public.move_exception_date(p_exception uuid, p_due_on date, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare x kyc_exceptions; c customers;
begin
  perform require(public.is_super(), 'Only a super admin can move the date of an exception.');
  select * into x from kyc_exceptions where id = p_exception;
  perform require(found, 'Exception not found.');
  c := customer_lock(x.customer_id);
  select * into x from kyc_exceptions where id = p_exception;
  perform need_reason(p_reason);
  if p_due_on is null or p_due_on not between public.today_ist() and public.today_ist() + 90 then
    perform refuse('date_out_of_range', 'Pick a date between today and ' || ist_date_text(public.today_ist() + 90) || '.');
  end if;
  perform require(p_due_on <> x.due_on, 'That is the date already.');
  if not exists (select 1 from customer_checklist where exception_id = x.id) then perform refuse('item_not_open', 'This item isn''t open any more.'); end if;
  perform set_reason(trim(p_reason));
  update kyc_exceptions set due_on = p_due_on where id = x.id;
end $$;

create or replace function public.approval_type_label(p text) returns text
language sql immutable as $$
  select case p when 'lead_extension' then 'Lead extension' when 'price_exception' then 'Price exception'
                when 'deposit_change' then 'Deposit change' when 'notice_change' then 'Notice period' when 'kyc_exception' then 'Onboarding exception' else p end
$$;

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
  elsif r.target_type = 'customer' then
    perform refuse('approval_already_closed', format('This request closed because %s. Nothing was changed.', lower(left(r.decision_reason, 1)) || substr(r.decision_reason, 2)));
  else
    perform refuse('approval_already_closed', format('This request closed because the lead was %s. Nothing was changed.',
                                                     case r.decision_reason when 'The lead was won' then 'won' else 'lost' end));
  end if;
end $$;

create or replace function public.check_approval_terms(p_type text, p_terms jsonb) returns void
language plpgsql stable set search_path = public as $$
declare v jsonb;
begin
  perform require(jsonb_typeof(p_terms) = 'object', 'The approval terms are missing.');
  if p_type = 'kyc_exception' then
    perform require(coalesce(jsonb_typeof(p_terms -> 'items') = 'array' and jsonb_array_length(p_terms -> 'items') between 1 and 200, false)
                    and not exists (select 1 from jsonb_object_keys(p_terms) k where k <> 'items'), 'List the missing items.');
    return;
  end if;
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

-- 10's function; a decision about a customer locks the customer first, and an approval issues the number
create or replace function public.decide_approval(p_request uuid, p_decision text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_lead uuid; v_customer uuid; v_stage text; v_me text := public.staff_name(auth.uid());
begin
  perform require(public.is_super(), 'Only a super admin can approve or reject requests.');
  if not public.mfa_fresh(10) then
    perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.');
  end if;
  perform require(p_decision in ('approved', 'rejected'), 'Choose approve or reject.');
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000,
                  'Add a reason to ' || case p_decision when 'approved' then 'approve' else 'reject' end || '.');
  select lead_id, case target_type when 'customer' then target_id end into v_lead, v_customer from approval_requests where id = p_request;   -- never change (guard)
  perform require(found, 'Request not found.');
  if v_lead is not null then
    select stage into v_stage from leads where id = v_lead for share;
  end if;
  if v_customer is not null then
    perform 1 from customers where id = v_customer for update;
  end if;
  select * into r from approval_requests where id = p_request for update;
  perform refuse_if_decided(r, 'decide');
  if v_lead is not null and not public.is_open_stage(v_stage) then
    perform refuse('approval_already_closed', format('This request closed because the lead was %s. Nothing was changed.',
                                                     case v_stage when 'won' then 'won' else 'lost' end));
  end if;
  if r.type = 'lead_extension' and p_decision = 'approved' and r.extend_until <= public.today_ist() then
    perform refuse('date_passed', 'The date asked for (' || ist_date_text(r.extend_until) || ') has passed, so approving it would change nothing. Reject it with a reason; '
                                  || staff_name(r.requested_by) || ' can ask again.');
  end if;
  if v_customer is not null and p_decision = 'approved' and exists (
       select 1 from customer_checklist k where k.customer_id = v_customer and k.is_open and not exists (
         select 1 from jsonb_array_elements(r.terms -> 'items') t
          where t ->> 'entity_id' = k.entity_id::text and t ->> 'item' = k.item and t ->> 'contact_id' is not distinct from k.contact_id::text)) then
    perform refuse('checklist_changed', 'The checklist has changed: something else is missing now. Reject this request, so that ' || staff_name(r.requested_by) || ' can ask again.');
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
  if v_customer is not null and p_decision = 'approved' then
    -- What has been verified since the request needs no exception any more
    insert into kyc_exceptions (customer_id, entity_id, contact_id, item, reason, responsible_id, due_on, approval_id)
    select k.customer_id, k.entity_id, k.contact_id, k.item, t ->> 'reason', (t ->> 'responsible_id')::uuid, (t ->> 'due_on')::date, r.id
      from customer_checklist k join jsonb_array_elements(r.terms -> 'items') t
        on t ->> 'entity_id' = k.entity_id::text and t ->> 'item' = k.item and t ->> 'contact_id' is not distinct from k.contact_id::text
     where k.customer_id = v_customer and k.is_open;
    perform issue_customer_number(v_customer, r.id);
  end if;
  perform log_event(case p_decision when 'approved' then 'APPROVAL_APPROVED' else 'APPROVAL_REJECTED' end,
                    v_customer, 'approval_request', p_request, jsonb_build_object('type', r.type, 'lead_id', r.lead_id));
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Pondicherry GST (FR-9) and "Checked, still waiting"
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.set_pondy_gst(p_entity uuid, p_status text, p_arn text, p_gstin text) returns void
language plpgsql security definer set search_path = public as $$
declare c customers; e legal_entities; v_customer uuid; v_arn text := nullif(upper(trim(coalesce(p_arn, ''))), ''); v_gstin text := nullif(upper(trim(coalesce(p_gstin, ''))), '');
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  select customer_id into v_customer from legal_entities where id = p_entity;
  perform require(found, 'Legal entity not found.');
  c := customer_lock(v_customer);
  select * into e from legal_entities where id = p_entity for update;
  perform require(coalesce(p_status in ('not_needed', 'to_apply', 'applied', 'obtained'), false), 'Choose how far the Pondicherry GST is.');
  if p_status <> 'applied' and p_status <> 'obtained' then v_arn := null; end if;
  if p_status <> 'obtained' then v_gstin := null; end if;
  if p_status = 'applied' and v_arn is null then perform refuse('arn_needed', 'Enter the application''s ARN.'); end if;
  if v_arn !~ '^[A-Z0-9]{15}$' then perform refuse('arn_format', 'That ARN doesn''t look right. It has 15 letters and digits.'); end if;
  if p_status = 'obtained' then
    if e.company_type = 'to_be_registered' then perform refuse('numbers_after_registration', 'A company to be registered has no GSTIN yet.'); end if;
    if v_gstin is null then perform refuse('gstin_needed', 'Enter the Pondicherry GSTIN.'); end if;
    if v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
      perform refuse('gstin_format', 'That GSTIN doesn''t look right. It has 15 characters: the state number, the PAN, then three more.');
    end if;
    if left(v_gstin, 2) <> '34' then perform refuse('gstin_other_state', 'That GSTIN is for another state. A Pondicherry GSTIN starts with 34.'); end if;
    if substr(v_gstin, 3, 10) <> e.pan then perform refuse('gstin_other_pan', 'The GSTIN contains another PAN. Check both numbers.'); end if;
  end if;
  update legal_entities set pondy_gst = p_status, pondy_arn = v_arn, pondy_gstin = v_gstin,
         pondy_checked_on = case when p_status in ('to_apply', 'applied') then public.today_ist() end, updated_at = now() where id = e.id;
end $$;

-- p_what: gst or registration. Starts the next 30 days
create or replace function public.onboarding_checked(p_entity uuid, p_what text) returns void
language plpgsql security definer set search_path = public as $$
declare c customers; v_customer uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can change customers.');
  select customer_id into v_customer from legal_entities where id = p_entity;
  perform require(found, 'Legal entity not found.');
  c := customer_lock(v_customer);
  update legal_entities set updated_at = now(),
         pondy_checked_on = case when p_what = 'gst' then public.today_ist() else pondy_checked_on end,
         registration_checked_on = case when p_what = 'registration' then public.today_ist() else registration_checked_on end
   where id = p_entity and case p_what when 'gst' then pondy_gst in ('to_apply', 'applied') when 'registration' then company_type = 'to_be_registered' else false end;
  perform require(found, 'There is nothing to wait for here.');
end $$;

-- 3's function, with the three new day counts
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
    when 'still_needed_days'           then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 1 and 180
    when 'paper_expiry_days'           then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 1 and 180
    when 'onboarding_check_days'       then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 1 and 180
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
-- The action list (FR-10): 06a's view, with every lead row as it was and the customers' rows after them
-- ════════════════════════════════════════════════════════════════════════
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
-- 17: a customer's own rules (FR-10). The ones without a date of their own show only once they are due
chk as materialized (select * from public.customer_checklist),
onb as materialized (
  select o.*, c.owner_id, (o.changed_at at time zone 'Asia/Kolkata')::date as changed_on from public.customer_onboarding o join public.customers c on c.id = o.customer_id),
-- Papers wait for any verifier, so each has a row; the super admins stand in when there is none (T11)
verifiers as materialized (
  select s.user_id from public.staff_users s where s.status = 'active' and s.role <> 'landlord'
     and case when exists (select 1 from public.staff_users v where v.status = 'active' and v.role <> 'landlord' and v.kyc_verifier) then s.kyc_verifier else s.role = 'super_admin' end),
waiting as materialized (
  select d.customer_id, count(*)::int as n, (min(d.updated_at) at time zone 'Asia/Kolkata')::date as since
    from public.documents d join onb on onb.customer_id = d.customer_id where d.state = 'review' group by d.customer_id),
cu as (
  -- while only the verifiers or the super admins have something to do, it isn't the owner's turn
  select 'onboarding_idle' as rule, customer_id, customer_id::text as about, owner_id, changed_on + public.setting_int('onboarding_idle_days', 5) as due_on, null::text as item, null::int as n
    from onb cross join cfg where state in ('in_progress', 'needs_correction') and changed_on + public.setting_int('onboarding_idle_days', 5) <= cfg.today
  union all
  select 'papers_to_review', w.customer_id, w.customer_id || '/' || v.user_id, v.user_id, public.add_working_days(w.since, 1), null, w.n from waiting w cross join verifiers v
  union all
  select 'ready_to_verify', o.customer_id, o.customer_id || '/' || v.user_id, v.user_id, o.changed_on, null, null from onb o cross join verifiers v where o.state = 'ready'
  union all
  select 'exception_due', customer_id, exception_id::text, responsible_id, exception_due_on, item, null from chk where exception_id is not null
  union all
  select 'still_needed', k.customer_id, concat_ws('/', k.entity_id, k.contact_id, k.item), o.owner_id, (k.since at time zone 'Asia/Kolkata')::date + public.setting_int('still_needed_days', 30), k.item, null
    from chk k join onb o on o.customer_id = k.customer_id cross join cfg
   where k.numbered and k.is_open and k.exception_id is null and k.status in ('pending', 'rejected')
     and (k.since at time zone 'Asia/Kolkata')::date + public.setting_int('still_needed_days', 30) <= cfg.today
  union all
  select 'paper_expires', k.customer_id, k.document_id::text, o.owner_id, k.expires_on - public.setting_int('paper_expiry_days', 30), k.item, null
    from chk k join onb o on o.customer_id = k.customer_id where k.need = 'required' and k.expires_on is not null and k.status in ('verified', 'expired', 'rejected')
  union all
  select 'pondy_gst', e.customer_id, e.id::text, o.owner_id, e.pondy_checked_on + public.setting_int('onboarding_check_days', 30), null, null
    from public.legal_entities e join onb o on o.customer_id = e.customer_id cross join cfg
   where e.pondy_gst in ('to_apply', 'applied') and e.pondy_checked_on + public.setting_int('onboarding_check_days', 30) <= cfg.today
  union all
  select 'registration_pending', e.customer_id, e.id::text, o.owner_id, coalesce(e.registration_checked_on, (e.type_since at time zone 'Asia/Kolkata')::date) + public.setting_int('onboarding_check_days', 30), null, null
    from public.legal_entities e join onb o on o.customer_id = e.customer_id cross join cfg
   where e.company_type = 'to_be_registered'
     and coalesce(e.registration_checked_on, (e.type_since at time zone 'Asia/Kolkata')::date) + public.setting_int('onboarding_check_days', 30) <= cfg.today),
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
       i.proposal_id, i.proposal_ref, i.version_no, i.step_days, i.valid_until,
       null::uuid as customer_id, null::text as customer_name, null::text as item, null::int as n_items
  from i cross join cfg join public.leads l on l.id = i.lead_id join public.staff_users s on s.user_id = l.owner_id
 where i.due_on <= cfg.today + 6
union all
select u.rule || ':' || u.about || ':' || u.due_on, u.rule, u.due_on,
       case when u.due_on < cfg.today then 'overdue' when u.due_on = cfg.today then 'today' else 'week' end,
       coalesce(u.due_on < cfg.escalate_before, false),
       null, null, null, null, array(select x.location_id from public.customer_locations x where x.customer_id = u.customer_id order by x.location_id),
       u.owner_id, coalesce(nullif(s.full_name, ''), s.email), s.status = 'active',
       null, null, null, null, null, u.customer_id, c.name, u.item, u.n
  from cu u cross join cfg join public.customers c on c.id = u.customer_id join public.staff_users s on s.user_id = u.owner_id
 where u.due_on <= cfg.today + 6;

-- Counts per owner: the tabs, the Home count and "Overdue by owner"
create view public.action_summary with (security_invoker = true) as
select owner_id, owner_name, owner_active,
       count(*) filter (where bucket = 'overdue') as overdue, count(*) filter (where bucket = 'today') as today,
       count(*) filter (where bucket = 'week') as week, count(*) filter (where escalated) as escalated,
       min(due_on) as oldest_due_on
  from public.action_items group by owner_id, owner_name, owner_active;

-- ── The emails: 16's daily email with the customers' rows, and 10's approval email with the customer ──
create or replace function public.email_payload(p_kind text, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u staff_users; v_name text; v_today date := today_ist(); v_monday date := date_trunc('week', today_ist())::date; r jsonb;
begin
  select * into u from staff_users where user_id = p_user;
  v_name := split_part(trim(u.full_name), ' ', 1);
  if p_kind = 'daily_digest' then
    with mine as materialized (
      select a.*, row_number() over (partition by a.bucket order by a.due_on, a.key) as n from action_items a where a.owner_id = p_user),
    parts as (
      select b.bucket, count(m.key) as n,
             coalesce(jsonb_agg(jsonb_build_object('rule', m.rule, 'bucket', m.bucket, 'due_on', m.due_on, 'lead_id', m.lead_id, 'lead_ref', m.lead_ref,
               'contact', m.lead_contact_name, 'company', m.lead_company, 'proposal_id', m.proposal_id, 'proposal_ref', m.proposal_ref,
               'version_no', m.version_no, 'step_days', m.step_days, 'valid_until', m.valid_until)
               || case when m.customer_id is null then '{}' else jsonb_build_object('customer_id', m.customer_id, 'customer', m.customer_name, 'item', m.item, 'n', m.n_items) end order by m.n) filter (where m.n <= 15), '[]') as rows
        from unnest(array['overdue', 'today']) b(bucket) left join mine m on m.bucket = b.bucket group by b.bucket)
    select jsonb_build_object('kind', p_kind, 'name', v_name, 'day', v_today,
             'overdue', (select jsonb_build_object('n', n, 'rows', rows) from parts where bucket = 'overdue'),
             'today', (select jsonb_build_object('n', n, 'rows', rows) from parts where bucket = 'today'),
             'week', (select count(*) from mine where bucket = 'week'),
             -- a super admin can decide any waiting request, their own included
             'approvals', case when u.role = 'super_admin' then
               (select count(*) from approval_requests where decision is null) end)
      into r;
  elsif p_kind = 'monday_summary' then
    select jsonb_build_object('kind', p_kind, 'name', v_name, 'day', v_today, 'weekly', v_today <> v_monday,
             'late_days', setting_int('escalation_working_days', 3),
             'late', (select coalesce(jsonb_agg(jsonb_build_object('owner', owner_name, 'active', owner_active, 'n', escalated, 'oldest', oldest_due_on)
                                                order by escalated desc, owner_name), '[]') from action_summary where escalated > 0),
             'first_contact', (select jsonb_build_object('in_time', count(*) filter (where state = 'in_time'), 'counted', count(*))
                                 from lead_first_contact where state in ('in_time', 'late', 'missed') and created_on > v_today - 30),
             'approvals', (select jsonb_build_object('n', count(*), 'oldest_days', max(working_days_between((requested_at at time zone 'Asia/Kolkata')::date, v_today)))
                             from approval_requests where decision is null),
             'failed_emails', (select count(*) from email_outbox where kind <> 'test' and status in ('failed', 'unsure') and finished_at > now() - interval '7 days'))
             || case when files_mode() = 'off' then '{}' else jsonb_build_object('files', (select count(*) from document_problems())) end
      into r;
  else
    raise exception 'Unknown kind of email: %', p_kind;
  end if;
  return r;
end $$;

create or replace function public.email_approval_payload(p_kind text, p_request uuid, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r approval_requests; v_asked boolean := p_kind = 'approval_requested'; v jsonb;
begin
  select * into r from approval_requests where id = p_request;
  select jsonb_build_object('kind', p_kind, 'name', (select split_part(trim(full_name), ' ', 1) from staff_users where user_id = p_user),
           'hour', extract(hour from now() at time zone 'Asia/Kolkata')::int, 'ref', r.ref, 'type', r.type,
           'person', staff_name(case when v_asked then r.requested_by else r.decided_by end), 'reason', case when v_asked then r.reason else r.decision_reason end,
           'lead_id', l.id, 'lead_ref', l.ref, 'contact', l.contact_name, 'company', l.company,
           'proposal_id', p.id, 'proposal_ref', p.ref, 'version_no', r.target_version, 'extend_until', r.extend_until)
    into v from (select 1) one left join leads l on l.id = r.lead_id left join proposals p on r.target_type = 'proposal_version' and p.id = r.target_id;
  if r.target_type = 'customer' then
    -- Kinds of paper, dates and who is responsible. Never whose paper it is
    v := v || (select jsonb_build_object('customer_id', c.id, 'customer', c.name, 'customer_no', c.customer_no) from customers c where c.id = r.target_id);
    if v_asked then
      return v || jsonb_build_object('items', (select jsonb_agg(jsonb_build_object('item', t ->> 'item', 'due_on', t ->> 'due_on', 'responsible', staff_name((t ->> 'responsible_id')::uuid)) order by n)
                                                 from jsonb_array_elements(r.terms -> 'items') with ordinality x(t, n)));
    end if;
  end if;
  if v_asked then return v || jsonb_build_object('terms', r.terms); end if;
  if r.decided_by = r.requested_by then v := v || jsonb_build_object('own', true); end if;
  return v || jsonb_build_object('decision', r.decision, 'ready', r.decision = 'approved' and exists (
    select 1 from proposal_version_overview o where r.target_type = 'proposal_version' and o.proposal_id = r.target_id and o.version_no = r.target_version and o.send_blocker is null));
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Row-level security and privileges
-- ════════════════════════════════════════════════════════════════════════
do $$ declare t text; begin
  foreach t in array array['onboarding_policies', 'customer_verifications', 'checklist_marks', 'kyc_exceptions', 'customer_references', 'customer_onboarding_facts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists require_aal2 on public.%I', t);
    execute format('create policy require_aal2 on public.%I as restrictive for all to authenticated using ((select public.is_aal2()))', t);
    execute format('drop policy if exists staff_read on public.%I', t);
    execute format('create policy staff_read on public.%I for select to authenticated using ((select public.is_staff()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  foreach t in array array['customer_checklist', 'customer_onboarding', 'document_overview', 'action_items', 'action_summary'] loop
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

revoke all on function public.entity_type_since(), public.contact_signs_since(), public.onboarding_record_guard(), public.close_approvals_on_customer_closed(),
  public.close_customer_approvals(uuid, text), public.issue_customer_number(uuid, uuid)
  from public, anon, authenticated, service_role;
do $$ declare f text; begin
  foreach f in array array['public.takes_registration_desk(uuid)', 'public.set_onboarding_policy(text, text, text)', 'public.set_registration_desk(uuid, boolean, text)',
    'public.mark_checklist_item(uuid, uuid, text, text, text)', 'public.undo_checklist_mark(uuid)', 'public.save_customer_reference(uuid, uuid, jsonb)',
    'public.document_start(uuid, uuid, text, uuid, text, text, bigint, jsonb)', 'public.document_accept(uuid, jsonb)', 'public.document_undo_accept(uuid, boolean, text)',
    'public.verify_customer(uuid)', 'public.request_kyc_exceptions(uuid, jsonb)', 'public.move_exception_date(uuid, date, text)',
    'public.set_pondy_gst(uuid, text, text, text)', 'public.onboarding_checked(uuid, text)'] loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
