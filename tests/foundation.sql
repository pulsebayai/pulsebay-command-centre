-- Release 1a step 1 (foundation): sign-in, roles, two-step enforcement, audit log. Run: ./tests/run.sh
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
create or replace function public._t(ok boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(ok, false) then raise exception 'FAIL: %', msg; end if; raise notice 'ok  %', msg; end $$;
create or replace function public._fails(sql text, msg text) returns void language plpgsql as
$$ begin execute sql; raise exception 'FAIL (should have been refused): %', msg;
   exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok  %  [refused: %]', msg, sqlerrm; end $$;

-- Act as a user. p_level: 'aal1' (email code only), 'aal2' (authenticator 30 min ago), 'fresh' (authenticator just now)
create or replace function public._as(p_email text, p_level text default 'fresh') returns void language plpgsql security definer as $$
declare v_sub text := coalesce((select id::text from auth.users where email = p_email), '');
        v_ts numeric := extract(epoch from now()) - case p_level when 'fresh' then 30 else 1800 end;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_sub,
    'aal', case when p_level = 'aal1' then 'aal1' else 'aal2' end,
    'amr', case when p_level = 'aal1' then jsonb_build_array(jsonb_build_object('method', 'otp', 'timestamp', v_ts))
           else jsonb_build_array(jsonb_build_object('method', 'otp', 'timestamp', v_ts - 60),
                                  jsonb_build_object('method', 'totp', 'timestamp', v_ts)) end)::text, false);
end $$;
grant execute on function public._t(boolean, text), public._fails(text, text), public._as(text, text) to authenticated;

-- ── Bootstrap ────────────────────────────────────────────────────────────
insert into auth.users (email) values ('sankar@pulsebay.in'), ('rajak@pulsebay.in'), ('stranger@gmail.com');
select _t((select count(*) = 2 from staff_users where role = 'super_admin' and status = 'active'), 'both bootstrap emails become super admins');
select _t(not exists (select 1 from staff_users where email = 'stranger@gmail.com'), 'anyone else who signs in gets no account');

set role authenticated;

-- ── Two-step sign-in is enforced by the database ─────────────────────────
select _as('sankar@pulsebay.in', 'aal1');
select _t((whoami() ->> 'role') = 'super_admin' and not (whoami() ->> 'aal2')::boolean, 'whoami works before the authenticator step');
select _t((select count(*) from staff_users) = 0, 'email code alone reads nothing (no aal2)');
select _t((select count(*) from locations) = 0, 'email code alone sees no locations');
select _fails($$select invite_staff('ramya@pulsebay.in', 'Ramya', 'staff')$$, 'email code alone cannot invite');

select _as('sankar@pulsebay.in', 'aal2');
select _t((select count(*) = 2 from staff_users), 'after the authenticator step, super admin reads the team');
select _fails($$select invite_staff('ramya@pulsebay.in', 'Ramya', 'staff')$$, 'inviting needs the authenticator code in the last 10 minutes');

-- ── Invites ──────────────────────────────────────────────────────────────
select _as('sankar@pulsebay.in', 'fresh');
select _t(invite_staff('Ramya@Pulsebay.in ', 'Ramya', 'staff', true) is not null, 'super admin invites a staff member as KYC verifier');
select _t(invite_staff('delphine@pulsebay.in', 'Delphine', 'staff') is not null, 'super admin invites a staff member');
select _t(invite_staff('vignesh@landlord.in', 'Vignesh', 'landlord', false,
          array[(select id from locations where code = 'ECR')]) is not null, 'super admin invites the ECR landlord');
select _fails($$select invite_staff('x@pulsebay.in', 'X Person', 'super_admin')$$, 'super admin cannot be granted from the app');
select _fails($$select invite_staff('y@landlord.in', 'Y Landlord', 'landlord')$$, 'a landlord needs at least one location');
select _fails($$select invite_staff('z@landlord.in', 'Z Landlord', 'landlord', true, array[(select id from locations where code = 'HQ')])$$, 'a landlord cannot be a KYC verifier');
select _fails($$select invite_staff('rajak@pulsebay.in', 'Raja', 'staff')$$, 'cannot invite someone who already has an account');
select _t((select count(*) = 3 from staff_invites where accepted_at is null), 'three open invites');
reset role;

insert into auth.users (email) values ('ramya@pulsebay.in'), ('delphine@pulsebay.in'), ('vignesh@landlord.in');
select _t((select count(*) = 3 from staff_users where role in ('staff', 'landlord')), 'invites become accounts on first sign-in');
select _t((select kyc_verifier from staff_users where email = 'ramya@pulsebay.in'), 'Ramya is a KYC verifier');
select _t((select count(*) = 1 from staff_user_locations l join staff_users s using (user_id) where s.email = 'vignesh@landlord.in'), 'landlord got the ECR location');

set role authenticated;

-- ── Who sees what ────────────────────────────────────────────────────────
select _as('delphine@pulsebay.in', 'aal2');
select _t((select count(*) = 5 from staff_users), 'staff see the whole team');
select _t((select count(*) = 5 from locations), 'staff see every location');
select _t((select count(*) = 0 from staff_invites), 'staff cannot see invites');
select _t((select count(*) = 0 from audit_events), 'staff cannot read the audit log');
select _t(not is_kyc_verifier(), 'Delphine is not a KYC verifier');
select _fails($$select invite_staff('a@pulsebay.in', 'A Person', 'staff')$$, 'staff cannot invite');

select _as('ramya@pulsebay.in', 'aal2');
select _t(is_kyc_verifier(), 'Ramya is a KYC verifier');

select _as('vignesh@landlord.in', 'aal2');
select _t((select count(*) = 1 from locations), 'landlord sees only their location');
select _t((select count(*) = 1 from staff_users), 'landlord sees only their own account');
select _t(can_see_location((select id from locations where code = 'ECR')) and not can_see_location((select id from locations where code = 'HQ')),
          'landlord location check');

select _as('stranger@gmail.com', 'aal2');
select _t((whoami() ->> 'known') = 'false', 'a stranger is not known');
select _t((select count(*) from locations) = 0, 'a stranger sees nothing even with two-step');

-- ── Changes and the audit log ────────────────────────────────────────────
select _as('rajak@pulsebay.in', 'fresh');
select update_staff((select user_id from staff_users where email = 'delphine@pulsebay.in'), 'Delphine Mary', 'staff', true, null, 'Doing onboarding checks');
select _t((select kyc_verifier and full_name = 'Delphine Mary' from staff_users where email = 'delphine@pulsebay.in'), 'super admin makes Delphine a KYC verifier');
select _fails($$select update_staff((select user_id from staff_users where email = 'delphine@pulsebay.in'), null, 'staff', false, null, '')$$, 'a change needs a reason');
select _fails($$select update_staff((select user_id from staff_users where email = 'sankar@pulsebay.in'), null, 'staff', false, null, 'demote')$$, 'a super admin cannot be demoted from the app');
select _fails($$select set_staff_status((select user_id from staff_users where email = 'rajak@pulsebay.in'), 'disabled', 'test')$$, 'you cannot disable yourself');
select set_staff_status((select user_id from staff_users where email = 'vignesh@landlord.in'), 'disabled', 'Left the partnership');
select _t((select count(*) = 1 from audit_events where entity = 'staff_users' and action = 'update' and reason = 'Doing onboarding checks'
           and (after ->> 'kyc_verifier')::boolean), 'audit log records the verifier change with before, after and reason');
select _t((select count(*) >= 3 from audit_events where entity = 'staff_invites'), 'audit log records invites');
select _fails($$update audit_events set reason = 'x'$$, 'nobody can edit the audit log');
select _fails($$delete from audit_events$$, 'nobody can delete the audit log');
select _fails($$update staff_users set role = 'super_admin' where email = 'ramya@pulsebay.in'$$, 'the browser cannot write tables directly');

select _as('vignesh@landlord.in', 'aal2');
select _t(my_role() is null and (select count(*) = 0 from locations), 'a disabled account loses access at once');
reset role;

select _fails($$delete from audit_events$$, 'even the database owner cannot delete audit rows through normal SQL');
select _t((select count(*) = 0 from business_events), 'no business events yet');

-- ── Account creation and authenticator resets (used by the admin function) ──
set role authenticated;
select _as('sankar@pulsebay.in', 'fresh');
select _t(invite_staff('nivetha@pulsebay.in', 'Nivetha', 'staff') is not null, 'super admin invites Nivetha');
select _t(check_invite_for_account((select id from staff_invites where email = 'nivetha@pulsebay.in')) = 'nivetha@pulsebay.in', 'super admin may create the account for an open invite');
select _fails($$select check_invite_for_account((select id from staff_invites where email = 'ramya@pulsebay.in'))$$, 'a used invite cannot create another account');
select _fails($$select check_authenticator_reset((select user_id from staff_users where email = 'sankar@pulsebay.in'), 'Test')$$, 'a super admin cannot reset their own authenticator');
select _t(check_authenticator_reset((select user_id from staff_users where email = 'rajak@pulsebay.in'), 'New phone') = 'rajak@pulsebay.in', 'one super admin can reset the other''s authenticator');
select _fails($$select check_authenticator_reset((select user_id from staff_users where email = 'rajak@pulsebay.in'), ' ')$$, 'an authenticator reset needs a reason');
select _t((select count(*) = 1 from audit_events where action = 'authenticator_reset' and reason = 'New phone'), 'authenticator reset is logged with the reason given');
select _as('ramya@pulsebay.in', 'fresh');
select _fails($$select check_authenticator_reset((select user_id from staff_users where email = 'delphine@pulsebay.in'), 'Test')$$, 'staff cannot reset authenticators');
select _fails($$select apply_invite_for_existing('nivetha@pulsebay.in')$$, 'only the server can apply an invite to an existing login');
reset role;
insert into auth.users (email) values ('nivetha@pulsebay.in');
select _t((select role = 'staff' from staff_users where email = 'nivetha@pulsebay.in'), 'Nivetha''s invite applied');
select _t((select count(*) = 1 from audit_events a join staff_users s on s.user_id = a.actor
            where a.entity = 'staff_users' and a.action = 'insert' and a.entity_id = (select user_id::text from staff_users where email = 'nivetha@pulsebay.in')
              and s.email = 'sankar@pulsebay.in' and a.reason = 'Account created from invite'),
          'account created from an invite is logged against the super admin who invited them');
