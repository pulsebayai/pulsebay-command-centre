-- Pulsebay Command Centre — release 1a, PR 1 follow-up
--   * Account creation from an invite is logged against the super admin who sent the invite
--     (the login is made by Supabase itself, so there is no signed-in user at that moment)
--   * Resetting an authenticator needs a typed reason, like every other change to a person
begin;

-- audit_row: a function can name the actor for the current transaction (used while applying an invite);
-- otherwise it is the signed-in user
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  v_old := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  if tg_op = 'UPDATE' and v_old = v_new then return new; end if;
  insert into audit_events (actor, action, entity, entity_id, before, after, reason, ip)
  values (coalesce(nullif(current_setting('pb.actor', true), '')::uuid, auth.uid()),
          lower(tg_op), tg_table_name,
          coalesce(v_new, v_old) ->> tg_argv[0], v_old, v_new,
          nullif(current_setting('pb.reason', true), ''), public.request_ip());
  return coalesce(new, old);
end $$;

create or replace function public.apply_staff_invite(p_user uuid, p_email text) returns boolean
language plpgsql security definer set search_path = public as $$
declare inv staff_invites;
begin
  select * into inv from staff_invites
   where email = lower(p_email) and accepted_at is null and revoked_at is null
   order by created_at desc limit 1;
  if not found then return false; end if;
  perform set_config('pb.actor', inv.invited_by::text, true);
  perform set_config('pb.reason', 'Account created from invite', true);
  insert into staff_users (user_id, email, full_name, role, kyc_verifier, created_by)
  values (p_user, lower(p_email), inv.full_name, inv.role, inv.kyc_verifier, inv.invited_by)
  on conflict (user_id) do nothing;
  if inv.role = 'landlord' then
    insert into staff_user_locations (user_id, location_id)
    select p_user, unnest(inv.location_ids) on conflict do nothing;
  end if;
  update staff_invites set accepted_at = now() where id = inv.id;
  perform set_config('pb.actor', '', true);
  perform set_config('pb.reason', '', true);
  return true;
end $$;

-- Authenticator reset now takes the reason typed by the super admin
drop function if exists public.check_authenticator_reset(uuid);
create or replace function public.check_authenticator_reset(p_user uuid, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare v_email text;
begin
  perform require(public.is_super(), 'Only a super admin can do this.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  perform require(p_user <> auth.uid(), 'Ask the other super admin to reset your authenticator.');
  perform require(length(trim(coalesce(p_reason, ''))) >= 3, 'Give a reason for the reset.');
  select email into v_email from staff_users where user_id = p_user;
  perform require(v_email is not null, 'Person not found.');
  insert into audit_events (actor, action, entity, entity_id, reason, ip)
  values (auth.uid(), 'authenticator_reset', 'staff_users', p_user::text, trim(p_reason), public.request_ip());
  return v_email;
end $$;
revoke all on function public.check_authenticator_reset(uuid, text) from public, anon;
grant execute on function public.check_authenticator_reset(uuid, text) to authenticated;

commit;
