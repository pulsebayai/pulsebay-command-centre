-- Pulsebay Command Centre, release 1b (15 part B): a price change is told to the other super admins (PRD 4.4, AC-18)
--   * Setting, ending or cancelling a price queues one email to every other active super admin, in the same transaction
--   * It follows the approval emails switch, and uses the same outbox and mailer. An email problem never stops the change
--   * One index, so that the audit log screen can show one person's changes quickly (part C)
-- The functions made again below are as they were, plus the new kind or the one new call.
-- One transaction, safe to run twice.

begin;

create index if not exists audit_events_actor_idx on public.audit_events (actor, id desc);

-- ── The record: one more kind. about_id is the price; a cancelled one no longer exists, so there is no foreign key ──
alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('daily_digest', 'monday_summary', 'test', 'approval_requested', 'approval_decided', 'proposal', 'tariff_changed'));
alter table public.email_outbox drop constraint if exists email_about;
alter table public.email_outbox add constraint email_about
  check ((kind in ('approval_requested', 'approval_decided', 'proposal', 'tariff_changed')) = (about_id is not null));

create or replace function public.email_kind_on(p_kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_kind = 'test' then true
              when p_kind in ('daily_digest', 'monday_summary') then emails_on()
              when p_kind in ('approval_requested', 'approval_decided', 'tariff_changed') then coalesce((select value = 'true'::jsonb from settings where key = 'approval_emails_on'), false)
              when p_kind = 'proposal' then coalesce((select value in ('"team"'::jsonb, '"clients"'::jsonb) from settings where key = 'proposal_emails'), false)
              else false end
$$;

create or replace function public.email_counts(p jsonb) returns jsonb
language sql immutable as $$
  select case when p ->> 'kind' = 'daily_digest' then jsonb_build_object('overdue', p #> '{overdue,n}', 'today', p #> '{today,n}', 'week', p -> 'week', 'approvals', p -> 'approvals')
    when p ->> 'kind' in ('approval_requested', 'approval_decided', 'proposal', 'tariff_changed') then jsonb_build_object('ref', p -> 'ref')
    else jsonb_build_object('late', (select coalesce(sum((o ->> 'n')::int), 0) from jsonb_array_elements(p -> 'late') o), 'in_time', p #> '{first_contact,in_time}',
                            'counted', p #> '{first_contact,counted}', 'approvals', p #> '{approvals,n}', 'failed_emails', p -> 'failed_emails') end
$$;

create or replace function public.claim_emails(p_secret text, p_limit int)
returns table (id uuid, kind text, to_email text, payload jsonb, app_url text)
language plpgsql security definer set search_path = public as $$
declare e email_outbox; n int := 0; v_kinds text[]; v_instant boolean;
begin
  perform check_mailer_secret(p_secret);
  select array_agg(k) into v_kinds from unnest(array['test', 'daily_digest', 'monday_summary', 'approval_requested', 'approval_decided', 'proposal', 'tariff_changed']) k where email_kind_on(k);
  while n < least(greatest(p_limit, 0), 20) loop
    select o.* into e from email_outbox o
     where o.status = 'queued' and o.next_try_at <= now() and o.kind = any (v_kinds) and (o.kind = 'test' or o.about_id is not null or o.for_day = today_ist())
     order by o.next_try_at, o.id limit 1 for update skip locked;
    exit when not found;
    v_instant := e.about_id is not null;
    if (e.kind = 'test' and e.created_at < now() - interval '10 minutes') or (v_instant and e.created_at < now() - interval '3 hours') then
      perform finish_row(e.id, 'failed', 'too_late');
    -- a proposal goes to the client whatever has happened to its sender's account
    elsif e.kind <> 'proposal' and not exists (select 1 from staff_users s where s.user_id = e.user_id and s.status = 'active'
                        and (s.role = 'super_admin' or (s.role = 'staff' and e.kind in ('daily_digest', 'approval_decided')))) then
      perform finish_row(e.id, 'skipped', 'inactive');
    elsif e.kind = 'approval_requested' and not exists (select 1 from approval_requests r where r.id = e.about_id and r.decision is null) then
      perform finish_row(e.id, 'skipped', 'no_longer_waiting');
    elsif e.kind = 'proposal' and not version_still_offered(e.about_id) then
      perform finish_row(e.id, 'skipped', 'overtaken');
    elsif not (case when e.kind = 'proposal' then client_address_allowed(e.to_email) else address_allowed(e.to_email) end) then
      perform finish_row(e.id, 'skipped', 'not_allowed');
    else
      update email_outbox o set status = 'sending', claimed_at = now(), attempts = o.attempts + 1 where o.id = e.id;
      n := n + 1;
      id := e.id; kind := e.kind; to_email := e.to_email; payload := e.payload;
      app_url := (select value #>> '{}' from settings where key = 'app_url');
      return next;
    end if;
  end loop;
end $$;

create or replace function public.email_sample(p_kind text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'proposal' then jsonb_build_object('kind', 'proposal', 'note', 'Good to meet you today. This is a sample note.', 'ref', 'PR-00000', 'version_no', 1, 'sent_on', today_ist(), 'valid_until', today_ist() + 30,
      'contact', 'Example Person', 'company', 'Example Co', 'person', 'Example Sender', 'deposit_paise', 4200000, 'notice_months', 2, 'term_months', 11, 'availability_note', '', 'terms_text', 'Sample terms.',
      'monthly_paise', 4200000, 'gst_paise', 756000, 'total_paise', 4956000,
      'lines', jsonb_build_array(jsonb_build_object('service_name', 'Custom space', 'location_id', 'example', 'location_name', 'Example Location', 'per', 'seat', 'quantity', 12, 'price_paise', 350000, 'monthly_paise', 4200000, 'gst_percent', 18)),
      'locations', jsonb_build_array(jsonb_build_object('id', 'example', 'name', 'Example Location', 'address', '1 Example Street', 'amenities', jsonb_build_array('Wi-Fi', 'Parking'), 'maps_url', null, 'photos_url', null, 'billed_by', 'Example Firm')),
      'reply_to', jsonb_build_array('hello@pulsebay.in'), 'bounce_to', (select value from settings where key = 'proposal_bounce_to'))
    when 'approval_requested' then a || jsonb_build_object('kind', p_kind, 'person', 'Example Staff', 'reason', '12 seats for 11 months',
      'terms', jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('service', 'Custom space', 'location', 'Example Location', 'per', 'seat', 'period', 'month', 'quantity', 12, 'tariff_paise', 400000, 'requested_paise', 350000))))
    when 'approval_decided' then a || jsonb_build_object('kind', p_kind, 'person', 'Example Admin', 'reason', 'Good term', 'decision', 'approved', 'ready', true)
    when 'tariff_changed' then jsonb_build_object('kind', p_kind, 'change', 'set', 'name', '', 'hour', a -> 'hour', 'ref', 'Custom space', 'person', 'Example Admin', 'reason', 'Yearly review',
      'service', 'Custom space', 'location', 'Example Location', 'per', 'seat', 'period', 'month', 'day', today_ist() + 30,
      'old', jsonb_build_object('price_paise', 400000) || v, 'new', jsonb_build_object('price_paise', 450000) || v)
  end
  from (select jsonb_build_object('name', '', 'hour', extract(hour from now() at time zone 'Asia/Kolkata')::int, 'ref', 'AP-00000', 'type', 'price_exception',
          'lead_id', '00000000-0000-0000-0000-000000000000', 'lead_ref', 'LD-00000', 'contact', 'Example Person', 'company', 'Example Co',
          'proposal_id', '00000000-0000-0000-0000-000000000000', 'proposal_ref', 'PR-00000', 'version_no', 1, 'extend_until', null) as a,
        jsonb_build_object('gst_percent', 18, 'deposit_kind', 'months', 'deposit_months', 2, 'deposit_paise', null, 'notice_months', 2, 'min_commitment_months', 0, 'min_quantity', 1) as v) x
$$;

create or replace function public.send_test_email(p_kind text, p_project_url text, p_simulator boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_url text; v_to text; v_payload jsonb; v_id uuid := gen_random_uuid(); v_day date := public.today_ist();
begin
  perform require(public.is_super(), 'Only a super admin can send a test email.');
  perform require(coalesce(p_kind in ('daily_digest', 'monday_summary', 'approval_requested', 'approval_decided', 'proposal', 'tariff_changed'), false), 'Choose which email to test.');
  v_url := mailer_url_for(p_project_url);
  v_to := case when p_simulator then 'success@simulator.amazonses.com' else (select lower(trim(email)) from staff_users where user_id = auth.uid()) end;
  if is_made_up_address(v_to) then perform refuse('test_address', 'Your account has a made-up address, so nothing can be sent to it.'); end if;
  if not address_allowed(v_to) then perform refuse('not_allowed', 'Your address isn''t on the allowed list for emails.'); end if;
  perform pg_advisory_xact_lock(hashtext('test_email:' || auth.uid()));
  if (select count(*) from email_outbox where kind = 'test' and user_id = auth.uid() and for_day = v_day) >= 20 then
    perform refuse('too_many_tests', 'You''ve sent 20 test emails today. Try again tomorrow.');
  end if;
  if p_kind in ('daily_digest', 'monday_summary') then v_payload := email_payload(p_kind, auth.uid());
  else
    v_payload := email_sample(p_kind);
    if v_payload ? 'name' then v_payload := v_payload || jsonb_build_object('name', (select split_part(trim(full_name), ' ', 1) from staff_users where user_id = auth.uid())); end if;
  end if;
  v_payload := v_payload || '{"test": true}' || case when p_simulator then '{"probe": true}'::jsonb else '{}' end;
  insert into email_outbox (id, kind, key, for_day, user_id, to_email, payload, counts, status)
  values (v_id, 'test', 'test:' || v_id, v_day, auth.uid(), v_to, v_payload, email_counts(v_payload), 'queued');
  perform start_mailer(v_url);
  return v_id;
end $$;

-- ── What the email says ──
create or replace function public.tariff_values(p jsonb) returns jsonb
language sql immutable as $$
  select case when p ->> 'id' is not null then jsonb_build_object('price_paise', p -> 'price_paise', 'gst_percent', p -> 'gst_percent', 'deposit_kind', p -> 'deposit_kind',
    'deposit_months', p -> 'deposit_months', 'deposit_paise', p -> 'deposit_paise', 'notice_months', p -> 'notice_months',
    'min_commitment_months', p -> 'min_commitment_months', 'min_quantity', p -> 'min_quantity') end
$$;

-- p_old and p_new are whole rows of tariffs, or null (or a row of nulls) when there is none
create or replace function public.email_tariff_payload(p_change text, p_old jsonb, p_new jsonb, p_day date, p_reason text, p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('kind', 'tariff_changed', 'change', p_change, 'name', (select split_part(trim(full_name), ' ', 1) from staff_users where user_id = p_user),
           'hour', extract(hour from now() at time zone 'Asia/Kolkata')::int, 'ref', s.name, 'person', staff_name(auth.uid()), 'reason', p_reason,
           'service', s.name, 'location', (select name from locations where id = (x.t ->> 'location_id')::uuid), 'per', price_basis_word(s.price_basis), 'period', x.t ->> 'unit', 'day', p_day,
           'old', tariff_values(p_old), 'new', tariff_values(p_new))
    from (select case when p_new ->> 'id' is not null then p_new else p_old end as t) x join services s on s.code = x.t ->> 'service_code'
$$;

-- An email must never stand in the way of a price change, so every part catches its own faults, as queue_approval_email does
create or replace function public.queue_tariff_email(p_change text, p_about uuid, p_old jsonb, p_new jsonb, p_day date, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare u staff_users; v_payload jsonb; v_status text; v_reason text; v_ref text;
begin
  begin
    if not email_kind_on('tariff_changed') then return; end if;
    select name into v_ref from services where code = coalesce(p_new ->> 'service_code', p_old ->> 'service_code');
    for u in select * from staff_users s where s.status = 'active' and s.role = 'super_admin' and s.user_id is distinct from auth.uid() order by s.email loop
      v_payload := null; v_status := 'skipped'; v_reason := null;
      if is_made_up_address(u.email) then v_reason := 'test_address';
      elsif not address_allowed(lower(trim(u.email))) then v_reason := 'not_allowed';
      else
        begin
          v_payload := email_tariff_payload(p_change, p_old, p_new, p_day, p_reason, u.user_id); v_status := 'queued';
        exception when others then
          v_status := 'failed'; v_reason := 'content_error';
        end;
      end if;
      -- One price can be ended more than once (a cancelled change opens it again), so each change has a key of its own
      insert into email_outbox (kind, key, about_id, for_day, user_id, to_email, payload, counts, status, reason, finished_at)
      values ('tariff_changed', concat_ws(':', 'tariff_changed', p_change, p_about, gen_random_uuid()), p_about, today_ist(), u.user_id, lower(trim(u.email)), v_payload,
              jsonb_build_object('ref', v_ref), v_status, v_reason, case when v_status <> 'queued' then now() end);
    end loop;
  exception when others then
    raise warning 'A price change email could not be recorded (%).', sqlstate;
    return;
  end;
  perform call_mailer();
end $$;

-- ── The three price functions, each with one new line at its end ──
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
  perform queue_tariff_email('set', v_id, to_jsonb(v_open), (select to_jsonb(n) from tariffs n where n.id = v_id), p_effective_from, trim(p_reason));
  return v_id;
end $$;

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
  perform queue_tariff_email('ended', p_id, to_jsonb(t), null, p_last_day, trim(p_reason));
end $$;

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
  perform queue_tariff_email('cancelled', p_id, to_jsonb(t),
    (select to_jsonb(n) from tariffs n where n.service_code = t.service_code and n.location_id is not distinct from t.location_id and n.unit = t.unit
        and n.effective_to is null order by n.effective_from desc limit 1), t.effective_from, trim(p_reason));
end $$;

revoke all on function public.email_tariff_payload(text, jsonb, jsonb, date, text, uuid), public.tariff_values(jsonb),
  public.queue_tariff_email(text, uuid, jsonb, jsonb, date, text) from public, anon, authenticated, service_role;

commit;
