-- Pulsebay Command Centre — release 1a, step 1: foundation
--   * Pulsebay-side users (super admin, staff, landlord), invites, KYC-verifier flag
--   * Two-step sign-in enforced in the database (every staff-side read needs an aal2 session)
--   * Append-only audit log and the business-event log
--
-- Runs in one transaction and is safe to run twice.

begin;

create extension if not exists pgcrypto with schema extensions;

-- ── Enums ────────────────────────────────────────────────────────────────
do $$ begin
  create type public.staff_role as enum ('super_admin', 'staff', 'landlord');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.user_status as enum ('active', 'disabled');
exception when duplicate_object then null; end $$;

-- ── Settings (key/value) ─────────────────────────────────────────────────
create table if not exists public.settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- ── Locations (filled in step 2; landlords are linked to them) ───────────
create table if not exists public.locations (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[A-Z0-9]{2,6}$'),
  name       text not null,
  active     boolean not null default true,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);

-- ── Pulsebay-side users ──────────────────────────────────────────────────
create table if not exists public.staff_users (
  user_id      uuid primary key references auth.users on delete cascade,
  email        text not null unique,
  full_name    text not null default '',
  role         public.staff_role not null,
  kyc_verifier boolean not null default false,
  status       public.user_status not null default 'active',
  created_by   uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint landlord_not_verifier check (not (role = 'landlord' and kyc_verifier))
);

create table if not exists public.staff_user_locations (
  user_id     uuid not null references public.staff_users on delete cascade,
  location_id uuid not null references public.locations on delete restrict,
  primary key (user_id, location_id)
);

create table if not exists public.staff_invites (
  id           uuid primary key default gen_random_uuid(),
  email        text not null check (email = lower(trim(email)) and email like '%_@_%._%'),
  full_name    text not null default '',
  role         public.staff_role not null check (role <> 'super_admin'),
  kyc_verifier boolean not null default false,
  location_ids uuid[] not null default '{}',
  invited_by   uuid not null,
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  revoked_at   timestamptz,
  constraint invite_landlord_not_verifier check (not (role = 'landlord' and kyc_verifier))
);
create unique index if not exists staff_invites_open_uq on public.staff_invites (email)
  where accepted_at is null and revoked_at is null;

-- ── Logs ─────────────────────────────────────────────────────────────────
-- Who changed what. Written only by triggers; rows can never be changed or removed.
create table if not exists public.audit_events (
  id             bigint generated always as identity primary key,
  at             timestamptz not null default now(),
  actor          uuid,
  action         text not null,
  entity         text not null,
  entity_id      text,
  before         jsonb,
  after          jsonb,
  reason         text,
  ip             text,
  correlation_id text
);
create index if not exists audit_events_entity_idx on public.audit_events (entity, entity_id, at desc);

-- What happened in the customer lifecycle (KYC_VERIFIED, DEPOSIT_RECEIVED, …)
create table if not exists public.business_events (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  type        text not null check (type ~ '^[A-Z][A-Z0-9_]+$'),
  customer_id uuid,
  record_type text,
  record_id   uuid,
  actor       uuid,
  data        jsonb not null default '{}'
);
create index if not exists business_events_customer_idx on public.business_events (customer_id, at desc);
create index if not exists business_events_type_idx on public.business_events (type, at desc);

-- ════════════════════════════════════════════════════════════════════════
-- Identity helpers (security definer so policies don't recurse)
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.jwt_claims() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

-- The session finished two-step sign-in (email code + authenticator)
create or replace function public.is_aal2() returns boolean
language sql stable as $$ select public.jwt_claims() ->> 'aal' = 'aal2' $$;

-- The authenticator code was entered in the last p_minutes (for risky actions)
create or replace function public.mfa_fresh(p_minutes int default 10) returns boolean
language sql stable as $$
  select public.is_aal2() and exists (
    select 1 from jsonb_array_elements(coalesce(public.jwt_claims() -> 'amr', '[]')) a
    where a ->> 'method' = 'totp'
      and (a ->> 'timestamp')::numeric >= extract(epoch from now()) - p_minutes * 60)
$$;

create or replace function public.my_role() returns public.staff_role
language sql stable security definer set search_path = public as $$
  select role from staff_users where user_id = auth.uid() and status = 'active'
$$;

create or replace function public.is_super() returns boolean
language sql stable as $$ select public.is_aal2() and public.my_role() = 'super_admin' $$;

-- Super admins can do everything staff can
create or replace function public.is_staff() returns boolean
language sql stable as $$ select public.is_aal2() and public.my_role() in ('super_admin', 'staff') $$;

create or replace function public.is_landlord() returns boolean
language sql stable as $$ select public.is_aal2() and public.my_role() = 'landlord' $$;

create or replace function public.is_kyc_verifier() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_aal2() and exists (
    select 1 from staff_users where user_id = auth.uid() and status = 'active'
      and (role = 'super_admin' or (role = 'staff' and kyc_verifier)))
$$;

-- Pulsebay roles see every location; landlords only their own
create or replace function public.can_see_location(p_location uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_staff() or (public.is_landlord() and exists (
    select 1 from staff_user_locations where user_id = auth.uid() and location_id = p_location))
$$;

-- Refuse with a readable message unless the check passes
create or replace function public.require(p_ok boolean, p_msg text) returns void
language plpgsql as $$ begin
  if not coalesce(p_ok, false) then raise exception '%', p_msg using errcode = '42501'; end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Logging
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.request_ip() returns text
language sql stable as $$
  select split_part(coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb ->> 'x-forwarded-for', ',', 1)
$$;

-- Attach to any table: audit_row('<primary key column>')
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  v_old := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  if tg_op = 'UPDATE' and v_old = v_new then return new; end if;
  insert into audit_events (actor, action, entity, entity_id, before, after, reason, ip)
  values (auth.uid(), lower(tg_op), tg_table_name,
          coalesce(v_new, v_old) ->> tg_argv[0], v_old, v_new,
          nullif(current_setting('pb.reason', true), ''), public.request_ip());
  return coalesce(new, old);
end $$;

create or replace function public.audit_append_only() returns trigger
language plpgsql as $$ begin
  raise exception 'The audit log can''t be changed or deleted' using errcode = '42501';
end $$;
drop trigger if exists audit_events_append_only on public.audit_events;
create trigger audit_events_append_only before update or delete on public.audit_events
  for each row execute function public.audit_append_only();
drop trigger if exists audit_events_no_truncate on public.audit_events;
create trigger audit_events_no_truncate before truncate on public.audit_events
  for each statement execute function public.audit_append_only();

create or replace function public.log_event(p_type text, p_customer uuid, p_record_type text, p_record uuid, p_data jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into business_events (type, customer_id, record_type, record_id, actor, data)
  values (p_type, p_customer, p_record_type, p_record, auth.uid(), coalesce(p_data, '{}'))
$$;

-- Record a reason for the audit log within the current transaction
create or replace function public.set_reason(p_reason text) returns void
language sql as $$ select set_config('pb.reason', coalesce(p_reason, ''), true) $$;

drop trigger if exists staff_users_audit on public.staff_users;
create trigger staff_users_audit after insert or update or delete on public.staff_users
  for each row execute function public.audit_row('user_id');
drop trigger if exists staff_invites_audit on public.staff_invites;
create trigger staff_invites_audit after insert or update or delete on public.staff_invites
  for each row execute function public.audit_row('id');
drop trigger if exists settings_audit on public.settings;
create trigger settings_audit after insert or update or delete on public.settings
  for each row execute function public.audit_row('key');

-- staff_user_locations changes are logged on the user
create or replace function public.audit_user_locations() returns trigger
language plpgsql security definer set search_path = public as $$ begin
  insert into audit_events (actor, action, entity, entity_id, before, after, reason, ip)
  values (auth.uid(), case when tg_op = 'INSERT' then 'location_added' else 'location_removed' end,
          'staff_users', coalesce(new.user_id, old.user_id)::text,
          case when tg_op = 'DELETE' then jsonb_build_object('location_id', old.location_id) end,
          case when tg_op = 'INSERT' then jsonb_build_object('location_id', new.location_id) end,
          nullif(current_setting('pb.reason', true), ''), public.request_ip());
  return coalesce(new, old);
end $$;
drop trigger if exists staff_user_locations_audit on public.staff_user_locations;
create trigger staff_user_locations_audit after insert or delete on public.staff_user_locations
  for each row execute function public.audit_user_locations();

-- ════════════════════════════════════════════════════════════════════════
-- Sign-in: users exist only by invite (or the bootstrap super-admin list)
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.apply_staff_invite(p_user uuid, p_email text) returns boolean
language plpgsql security definer set search_path = public as $$
declare inv staff_invites;
begin
  select * into inv from staff_invites
   where email = lower(p_email) and accepted_at is null and revoked_at is null
   order by created_at desc limit 1;
  if not found then return false; end if;
  insert into staff_users (user_id, email, full_name, role, kyc_verifier, created_by)
  values (p_user, lower(p_email), inv.full_name, inv.role, inv.kyc_verifier, inv.invited_by)
  on conflict (user_id) do nothing;
  if inv.role = 'landlord' then
    insert into staff_user_locations (user_id, location_id)
    select p_user, unnest(inv.location_ids) on conflict do nothing;
  end if;
  update staff_invites set accepted_at = now() where id = inv.id;
  return true;
end $$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_boot jsonb;
begin
  if public.apply_staff_invite(new.id, new.email) then return new; end if;
  select value into v_boot from settings where key = 'bootstrap_super_admins';
  if v_boot is not null and v_boot ? lower(new.email) then
    insert into staff_users (user_id, email, role) values (new.id, lower(new.email), 'super_admin')
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ════════════════════════════════════════════════════════════════════════
-- Actions
-- ════════════════════════════════════════════════════════════════════════
-- Who am I? Works before two-step sign-in, so the app knows what to show.
create or replace function public.whoami() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when s.user_id is null then jsonb_build_object('known', false)
    else jsonb_build_object('known', true, 'user_id', s.user_id, 'email', s.email, 'full_name', s.full_name,
      'role', s.role, 'kyc_verifier', s.kyc_verifier, 'status', s.status, 'aal2', public.is_aal2(),
      'location_ids', coalesce((select jsonb_agg(location_id) from staff_user_locations l where l.user_id = s.user_id), '[]'))
  end
  from (select auth.uid() as uid) me
  left join staff_users s on s.user_id = me.uid
$$;

create or replace function public.update_my_name(p_full_name text) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform require(public.my_role() is not null, 'Sign in first.');
  perform require(length(trim(coalesce(p_full_name, ''))) between 2 and 80, 'Enter your full name.');
  update staff_users set full_name = trim(p_full_name), updated_at = now() where user_id = auth.uid();
end $$;

create or replace function public.invite_staff(p_email text, p_full_name text, p_role public.staff_role,
  p_kyc_verifier boolean default false, p_location_ids uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(p_email)); v_id uuid;
begin
  perform require(public.is_super(), 'Only a super admin can invite people.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  perform require(p_role <> 'super_admin', 'Super admins are added by the owners, not from the app.');
  perform require(v_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$', 'Enter a valid email.');
  perform require(length(trim(coalesce(p_full_name, ''))) >= 2, 'Enter their full name.');
  perform require(not exists (select 1 from staff_users where email = v_email), 'This person already has an account.');
  perform require(p_role <> 'landlord' or coalesce(array_length(p_location_ids, 1), 0) > 0, 'Pick the landlord''s locations.');
  perform require(p_role = 'staff' or not coalesce(p_kyc_verifier, false), 'Only Pulsebay staff can be KYC verifiers.');
  update staff_invites set revoked_at = now() where email = v_email and accepted_at is null and revoked_at is null;
  insert into staff_invites (email, full_name, role, kyc_verifier, location_ids, invited_by)
  values (v_email, trim(p_full_name), p_role, coalesce(p_kyc_verifier, false),
          case when p_role = 'landlord' then p_location_ids else '{}' end, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.revoke_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform require(public.is_super(), 'Only a super admin can do this.');
  update staff_invites set revoked_at = now() where id = p_invite and accepted_at is null and revoked_at is null;
end $$;

-- Change a staff member or landlord. Super admins can't be changed from the app.
create or replace function public.update_staff(p_user uuid, p_full_name text, p_role public.staff_role,
  p_kyc_verifier boolean, p_location_ids uuid[], p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare cur staff_users;
begin
  perform require(public.is_super(), 'Only a super admin can change people.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  select * into cur from staff_users where user_id = p_user;
  perform require(found, 'Person not found.');
  perform require(cur.role <> 'super_admin' and p_role <> 'super_admin', 'Super admins are changed by the owners, not from the app.');
  perform require(length(trim(coalesce(p_reason, ''))) >= 3, 'Give a reason for the change.');
  perform require(p_role <> 'landlord' or coalesce(array_length(p_location_ids, 1), 0) > 0, 'Pick the landlord''s locations.');
  perform require(p_role = 'staff' or not coalesce(p_kyc_verifier, false), 'Only Pulsebay staff can be KYC verifiers.');
  perform set_reason(p_reason);
  update staff_users set full_name = coalesce(nullif(trim(p_full_name), ''), full_name), role = p_role,
         kyc_verifier = coalesce(p_kyc_verifier, false), updated_at = now()
   where user_id = p_user;
  delete from staff_user_locations where user_id = p_user
     and (p_role <> 'landlord' or location_id <> all (coalesce(p_location_ids, '{}')));
  if p_role = 'landlord' then
    insert into staff_user_locations (user_id, location_id)
    select p_user, unnest(p_location_ids) on conflict do nothing;
  end if;
end $$;

create or replace function public.set_staff_status(p_user uuid, p_status public.user_status, p_reason text) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform require(public.is_super(), 'Only a super admin can do this.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  perform require(p_user <> auth.uid(), 'You can''t change your own access.');
  perform require((select role from staff_users where user_id = p_user) <> 'super_admin', 'Super admins are changed by the owners, not from the app.');
  perform require(length(trim(coalesce(p_reason, ''))) >= 3, 'Give a reason for the change.');
  perform set_reason(p_reason);
  update staff_users set status = p_status, updated_at = now() where user_id = p_user;
end $$;

-- ── Used by the `admin` edge function ────────────────────────────────────
-- Called with the super admin's own session: checks they may create the account, returns the email.
create or replace function public.check_invite_for_account(p_invite uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_email text;
begin
  perform require(public.is_super(), 'Only a super admin can do this.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  select email into v_email from staff_invites where id = p_invite and accepted_at is null and revoked_at is null;
  perform require(v_email is not null, 'This invite was already used or withdrawn.');
  return v_email;
end $$;

-- Called with the super admin's own session before resetting someone's authenticator.
create or replace function public.check_authenticator_reset(p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_email text;
begin
  perform require(public.is_super(), 'Only a super admin can do this.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  perform require(p_user <> auth.uid(), 'Ask the other super admin to reset your authenticator.');
  select email into v_email from staff_users where user_id = p_user;
  perform require(v_email is not null, 'Person not found.');
  insert into audit_events (actor, action, entity, entity_id, reason, ip)
  values (auth.uid(), 'authenticator_reset', 'staff_users', p_user::text, 'Lost or new phone', public.request_ip());
  return v_email;
end $$;

-- Service role only: the account already existed when the invite was made (e.g. a disabled login).
create or replace function public.apply_invite_for_existing(p_email text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(p_email);
  if v_id is null then return false; end if;
  return public.apply_staff_invite(v_id, p_email);
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Row-level security: deny by default; every staff-side read needs aal2
-- ════════════════════════════════════════════════════════════════════════
alter table public.settings             enable row level security;
alter table public.locations            enable row level security;
alter table public.staff_users          enable row level security;
alter table public.staff_user_locations enable row level security;
alter table public.staff_invites        enable row level security;
alter table public.audit_events         enable row level security;
alter table public.business_events      enable row level security;

do $$ declare t text; begin
  foreach t in array array['settings','locations','staff_users','staff_user_locations','staff_invites','audit_events','business_events'] loop
    execute format('drop policy if exists require_aal2 on public.%I', t);
    execute format('create policy require_aal2 on public.%I as restrictive for all to authenticated using (public.is_aal2())', t);
  end loop;
end $$;

drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select to authenticated using (public.is_staff());

drop policy if exists locations_read on public.locations;
create policy locations_read on public.locations for select to authenticated
  using (public.is_staff() or public.can_see_location(id));

drop policy if exists staff_users_read on public.staff_users;
create policy staff_users_read on public.staff_users for select to authenticated
  using (public.is_staff() or user_id = auth.uid());

drop policy if exists staff_user_locations_read on public.staff_user_locations;
create policy staff_user_locations_read on public.staff_user_locations for select to authenticated
  using (public.is_staff() or user_id = auth.uid());

drop policy if exists staff_invites_read on public.staff_invites;
create policy staff_invites_read on public.staff_invites for select to authenticated using (public.is_super());

drop policy if exists audit_events_read on public.audit_events;
create policy audit_events_read on public.audit_events for select to authenticated using (public.is_super());

drop policy if exists business_events_read on public.business_events;
create policy business_events_read on public.business_events for select to authenticated using (public.is_staff());

-- ── Privileges: the browser reads through policies and writes only through functions ──
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
revoke all on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.handle_new_user(), public.apply_staff_invite(uuid, text),
  public.audit_row(), public.audit_user_locations(), public.log_event(text, uuid, text, uuid, jsonb),
  public.apply_invite_for_existing(text)
  from authenticated;
grant execute on function public.apply_staff_invite(uuid, text), public.apply_invite_for_existing(text) to service_role;

commit;
