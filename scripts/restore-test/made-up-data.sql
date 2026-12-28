-- 09: the drill project's data. Every name is made up and every address ends @example.test; there
-- are no phone numbers. It goes through the app's own functions where there is one, so the history,
-- audit and reference numbers are real ones. Run once, in the caller's transaction.
insert into public.settings (key, value) values
  ('bootstrap_super_admins', '["restore-super-a@example.test", "restore-super-b@example.test"]'),
  ('app_url', '"https://restore.example.test"')
on conflict (key) do update set value = excluded.value;
insert into auth.users (id, email) values
  (gen_random_uuid(), 'restore-super-a@example.test'), (gen_random_uuid(), 'restore-super-b@example.test');
insert into public.staff_invites (email, full_name, role, invited_by)
select v.email, v.name, 'staff', (select user_id from public.staff_users where email = 'restore-super-a@example.test')
  from (values ('restore-staff-a@example.test', 'Restore Test Staff A'), ('restore-staff-b@example.test', 'Restore Test Staff B')) v(email, name);
insert into auth.users (id, email) values
  (gen_random_uuid(), 'restore-staff-a@example.test'), (gen_random_uuid(), 'restore-staff-b@example.test');
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
select gen_random_uuid(), id, 'Restore test', 'totp', 'verified', now(), now(), upper(md5(random()::text)) from auth.users;

insert into public.locations (code, name, active) values ('RT1', 'Restore Test Centre', true), ('RT2', 'Restore Test Annexe', true);
-- A version can only be marked sent when its location has a billing firm (11)
insert into public.location_billing_models (location_id, operating_entity_id, model, effective_from, reason)
select l.id, e.id, 'pulsebay_billed', public.today_ist() - 30, 'Restore test' from public.locations l, public.operating_entities e where l.code in ('RT1', 'RT2') and e.code = 'PBPL';
insert into public.services (code, name, term, price_basis) values ('rt_seat', 'Restore Test Seat', 'long', 'per_seat');
insert into public.tariffs (service_code, unit, price_paise, deposit_kind, deposit_months, min_commitment_months, min_quantity, capacity_note, effective_from, reason)
values ('rt_seat', 'month', 450000, 'months', 1.0, 0, 1, '', public.today_ist() - 30, 'Restore test');

do $$
declare v_lead uuid; v_proposal uuid; v_version uuid; v_body jsonb;
begin
  -- As a staff member who has passed the authenticator step
  perform set_config('request.jwt.claims', jsonb_build_object('sub', (select id from auth.users where email = 'restore-staff-a@example.test'), 'aal', 'aal2',
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', extract(epoch from now()))))::text, true);
  for i in 1..60 loop
    v_lead := public.create_lead(jsonb_build_object('contact_name', 'Restore Test Contact ' || i, 'company', 'Restore Test Company ' || i,
      'email', format('restore-lead-%s@example.test', i), 'source', 'website', 'notes', repeat('Made-up note. ', i % 7),
      'next_followup', public.today_ist() + i % 20), true);
    if i % 4 <> 0 then
      perform public.log_lead_activity(v_lead, 'call', 'reached', 'Made-up call ' || i, public.today_ist() + 1 + i % 20);
    end if;
    if i <= 6 then
      -- Odd ones at the tariff price, even ones below it, so they need approval
      v_body := jsonb_build_object('availability_note', 'Made-up availability', 'lines', jsonb_build_array(jsonb_build_object('service_code', 'rt_seat',
        'location_id', (select id from public.locations where code = 'RT1'), 'quantity', i, 'price_paise', case when i % 2 = 0 then 400000 else 450000 end)));
      v_proposal := public.create_proposal(v_lead, v_body);
      select id into v_version from public.proposal_versions where proposal_id = v_proposal;
      if i in (1, 3) then perform public.mark_proposal_sent(v_version, null, null); end if;
      if i in (2, 4) then perform public.request_proposal_approval(v_version, 'Restore test: a made-up reason'); end if;
    end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end $$;
