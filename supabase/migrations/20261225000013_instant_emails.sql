-- Pulsebay Command Centre, release 1a: instant emails (PRD 6.3, 11.4)
--   * Approval requested: the super admins who can decide it are told at once. Approval decided: so is the person who asked
--   * Send by email: a ready proposal goes to the client from the app. The same step marks it sent and starts the follow-up plan
--   * Every version says how it was sent
-- They use 06b's outbox and mailer. The record is written in the same transaction as the change it is about, and the
-- mailer's call leaves only after the commit. The database builds what an email says; a browser sends only the note.
-- Both switches start off. One transaction, safe to run twice.

begin;

insert into public.settings (key, value) values
  ('approval_emails_on', 'false'), ('proposal_emails', '"off"'), ('proposal_bounce_to', '"hello@pulsebay.in"')
on conflict (key) do nothing;

-- ── The record: three more kinds, and what each email is about ──
-- about_id: the approval request, or the proposal version. No foreign key, as in 05
alter table public.email_outbox add column if not exists about_id uuid;
alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('daily_digest', 'monday_summary', 'test', 'approval_requested', 'approval_decided', 'proposal'));
alter table public.email_outbox drop constraint if exists email_about;
alter table public.email_outbox add constraint email_about
  check ((kind in ('approval_requested', 'approval_decided', 'proposal')) = (about_id is not null));
create index if not exists email_outbox_about_idx on public.email_outbox (about_id, created_at desc) where about_id is not null;

create or replace function public.email_outbox_guard() returns trigger
language plpgsql as $$
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Email records are kept.' using errcode = '42501';
  end if;
  if (new.id, new.kind, new.key, new.about_id, new.for_day, new.to_email) is distinct from (old.id, old.kind, old.key, old.about_id, old.for_day, old.to_email) then
    raise exception 'An email record''s person, day, address and subject can''t be changed.' using errcode = '42501';
  end if;
  if new.user_id is distinct from old.user_id and new.user_id is not null then
    raise exception 'An email record can''t move to another person.' using errcode = '42501';
  end if;
  if old.finished_at is not null and (to_jsonb(new) - 'user_id') is distinct from (to_jsonb(old) - 'user_id') then
    raise exception 'A finished email record can''t be changed.' using errcode = '42501';
  end if;
  return new;
end $$;

-- ── Three switches: scheduled emails (06b), approval emails, proposal emails ──
create or replace function public.email_kind_on(p_kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_kind = 'test' then true
              when p_kind in ('daily_digest', 'monday_summary') then emails_on()
              when p_kind in ('approval_requested', 'approval_decided') then coalesce((select value = 'true'::jsonb from settings where key = 'approval_emails_on'), false)
              when p_kind = 'proposal' then coalesce((select value in ('"team"'::jsonb, '"clients"'::jsonb) from settings where key = 'proposal_emails'), false)
              else false end
$$;

-- "Pulsebay addresses only" means 06b's allowed list. Made-up addresses are refused by the table itself
create or replace function public.client_address_allowed(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select case (select value from settings where key = 'proposal_emails') when '"clients"'::jsonb then true when '"team"'::jsonb then address_allowed(p_email) else false end
$$;

-- A version the client may still be emailed: the latest one sent, not expired, no outcome yet, on an open lead
create or replace function public.version_still_offered(p_version uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from proposal_versions v join proposals p on p.id = v.proposal_id join leads l on l.id = p.lead_id
                  where v.id = p_version and v.sent_at is not null and v.outcome is null and v.valid_until >= today_ist() and is_open_stage(l.stage)
                    and not exists (select 1 from proposal_versions x where x.proposal_id = v.proposal_id and x.sent_at is not null and x.version_no > v.version_no))
$$;

-- ── The job, now all day: an instant email whose own call was lost goes within 5 minutes ──
create or replace function public.emails_tick(p_at timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare d record; v_day date := (p_at at time zone 'Asia/Kolkata')::date; v_late boolean := (p_at at time zone 'Asia/Kolkata')::time >= '12:00';
begin
  -- No result for 10 minutes: it may or may not have gone, so it is never sent again
  update email_outbox set status = 'unsure', reason = 'no_result', payload = null, finished_at = now()
   where status = 'sending' and claimed_at < p_at - interval '10 minutes';
  update email_outbox set status = 'failed', reason = 'too_late', payload = null, finished_at = now()
   where status = 'queued' and case when kind = 'test' then created_at < p_at - interval '10 minutes'
                                    when about_id is not null then created_at < p_at - interval '3 hours'
                                    else for_day < v_day or (for_day = v_day and v_late) end;
  if emails_on() then
    for d in select * from emails_due(p_at) loop perform queue_scheduled_emails(d.kind, v_day, d.key_day); end loop;
  end if;
  if exists (select 1 from email_outbox where status = 'queued' and next_try_at <= p_at and email_kind_on(kind)) then
    perform start_mailer((select value #>> '{}' from settings where key = 'mailer_url'));
  end if;
  delete from cron.job_run_details where jobid in (select jobid from cron.job where jobname = 'emails-tick') and start_time < p_at - interval '30 days';
end $$;

-- ── Claiming: everything is checked again just before an email goes ──
create or replace function public.claim_emails(p_secret text, p_limit int)
returns table (id uuid, kind text, to_email text, payload jsonb, app_url text)
language plpgsql security definer set search_path = public as $$
declare e email_outbox; n int := 0; v_kinds text[]; v_instant boolean;
begin
  perform check_mailer_secret(p_secret);
  select array_agg(k) into v_kinds from unnest(array['test', 'daily_digest', 'monday_summary', 'approval_requested', 'approval_decided', 'proposal']) k where email_kind_on(k);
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

-- Did today's emails go out? A missing digest is only made up for by a scheduled email. An instant email counts
-- on the day it ended, because it can be recorded before midnight and fail after it
create or replace function public.email_warning(p_at timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  with t as (select (p_at at time zone 'Asia/Kolkata')::date as day, (p_at at time zone 'Asia/Kolkata')::time as clock)
  select exists (select 1 from email_outbox, t where kind <> 'test' and status in ('failed', 'unsure')
                    and case when about_id is null then for_day else (finished_at at time zone 'Asia/Kolkata')::date end = t.day)
      or (select clock >= '09:30' and is_working_day(day) and emails_on()
                 and (select updated_at from settings where key = 'emails_on') < (day + time '09:00') at time zone 'Asia/Kolkata'
                 and not exists (select 1 from email_outbox where for_day = t.day and kind in ('daily_digest', 'monday_summary')) from t)
$$;

-- ── Queueing an instant email ──
-- The figures kept after the content is wiped. An instant email keeps its reference
create or replace function public.email_counts(p jsonb) returns jsonb
language sql immutable as $$
  select case when p ->> 'kind' = 'daily_digest' then jsonb_build_object('overdue', p #> '{overdue,n}', 'today', p #> '{today,n}', 'week', p -> 'week', 'approvals', p -> 'approvals')
    when p ->> 'kind' in ('approval_requested', 'approval_decided', 'proposal') then jsonb_build_object('ref', p -> 'ref')
    else jsonb_build_object('late', (select coalesce(sum((o ->> 'n')::int), 0) from jsonb_array_elements(p -> 'late') o), 'in_time', p #> '{first_contact,in_time}',
                            'counted', p #> '{first_contact,counted}', 'approvals', p #> '{approvals,n}', 'failed_emails', p -> 'failed_emails') end
$$;

-- pg_net starts the call after this transaction commits. If the call can't be made, the job picks the email up
create or replace function public.call_mailer() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform start_mailer((select value #>> '{}' from settings where key = 'mailer_url'));
exception when others then
  raise warning 'The mailer could not be called (%).', sqlstate;
end $$;

-- ── Approval emails ──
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
  if v_asked then return v || jsonb_build_object('terms', r.terms); end if;
  return v || jsonb_build_object('decision', r.decision, 'ready', r.decision = 'approved' and exists (
    select 1 from proposal_version_overview o where r.target_type = 'proposal_version' and o.proposal_id = r.target_id and o.version_no = r.target_version and o.send_blocker is null));
end $$;

-- An email must never stand in the way of a request or a decision, so every part catches its own faults
create or replace function public.queue_approval_email() returns trigger
language plpgsql security definer set search_path = public as $$
declare u staff_users; v_kind text; v_payload jsonb; v_status text; v_reason text; v_asked boolean := tg_op = 'INSERT';
begin
  v_kind := case when v_asked then 'approval_requested' else 'approval_decided' end;
  begin
    if not email_kind_on(v_kind) then return null; end if;
    for u in select * from staff_users s where s.status = 'active'
                and case when v_asked then s.role = 'super_admin' and s.user_id <> new.requested_by
                         else s.role in ('super_admin', 'staff') and s.user_id = new.requested_by end order by s.email loop
      v_payload := null; v_status := 'skipped'; v_reason := null;
      if is_made_up_address(u.email) then v_reason := 'test_address';
      elsif not address_allowed(lower(trim(u.email))) then v_reason := 'not_allowed';
      else
        begin
          v_payload := email_approval_payload(v_kind, new.id, u.user_id); v_status := 'queued';
        exception when others then
          v_status := 'failed'; v_reason := 'content_error';
        end;
      end if;
      insert into email_outbox (kind, key, about_id, for_day, user_id, to_email, payload, counts, status, reason, finished_at)
      values (v_kind, concat_ws(':', v_kind, new.id, case when v_asked then u.user_id end), new.id, today_ist(), u.user_id, lower(trim(u.email)), v_payload,
              jsonb_build_object('ref', new.ref), v_status, v_reason, case when v_status <> 'queued' then now() end)
      on conflict (key) do nothing;
    end loop;
  exception when others then
    raise warning 'An approval email could not be recorded (%).', sqlstate;
    return null;
  end;
  perform call_mailer();
  return null;
end $$;
drop trigger if exists approval_requests_queue_asked on public.approval_requests;
create trigger approval_requests_queue_asked after insert on public.approval_requests
  for each row when (new.decision is null) execute function public.queue_approval_email();
-- Its name sorts after 05's trigger on the same change, which runs first
drop trigger if exists approval_requests_queue_decided on public.approval_requests;
create trigger approval_requests_queue_decided after update of decision on public.approval_requests
  for each row when (old.decision is null and new.decision in ('approved', 'rejected')) execute function public.queue_approval_email();

-- ── Super admins: the two switches ──
-- approvals: off or on. proposals: off, team (Pulsebay addresses only) or clients
create or replace function public.set_instant_emails(p_what text, p_value text, p_project_url text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_key text; v_new jsonb;
begin
  perform require(public.is_super(), 'Only a super admin can change which emails are sent.');
  if not public.mfa_fresh(10) then perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.'); end if;
  perform need_reason(p_reason);
  if p_what = 'approvals' and p_value in ('off', 'on') then v_key := 'approval_emails_on'; v_new := to_jsonb(p_value = 'on');
  elsif p_what = 'proposals' and p_value in ('off', 'team', 'clients') then v_key := 'proposal_emails'; v_new := to_jsonb(p_value);
  end if;
  perform require(v_key is not null, 'Choose which emails to change, and one of their settings.');
  perform require(v_new is distinct from (select value from settings where key = v_key), 'That is already the setting.');
  if p_value <> 'off' then
    insert into settings (key, value) values ('mailer_url', to_jsonb(mailer_url_for(p_project_url)))
    on conflict (key) do update set value = excluded.value, updated_at = now() where settings.value is distinct from excluded.value;
  end if;
  insert into settings (key, value) values (v_key, v_new) on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- ── How each version was sent ──
-- app: by email from here. Null when it isn't sent, or was sent before this release
alter table public.proposal_versions add column if not exists sent_how text;
alter table public.proposal_versions drop constraint if exists proposal_version_sent_how;
alter table public.proposal_versions add constraint proposal_version_sent_how
  check (sent_how is null or (sent_at is not null and sent_how in ('app', 'email', 'whatsapp', 'paper', 'other')));

-- 05's guard, with sent_how written once
create or replace function public.proposal_version_guard() returns trigger
language plpgsql as $$
declare
  c_life text[] := array['frozen_at', 'sent_at', 'sent_by', 'sent_on', 'valid_until', 'followup_days', 'approval_id',
                         'outcome', 'outcome_at', 'outcome_by', 'outcome_reason', 'outcome_detail', 'outcome_note',
                         'discarded_at', 'discarded_by', 'discard_reason', 'sent_how'];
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
  if old.sent_how is not null and new.sent_how is distinct from old.sent_how then
    raise exception 'How this version was sent was already recorded.' using errcode = '42501';
  end if;
  if old.outcome is not null and (new.outcome, new.outcome_at, new.outcome_by, new.outcome_reason, new.outcome_detail, new.outcome_note)
       is distinct from (old.outcome, old.outcome_at, old.outcome_by, old.outcome_reason, old.outcome_detail, old.outcome_note) then
    raise exception 'This version''s outcome was already recorded.' using errcode = '42501';
  end if;
  return new;
end $$;

-- "Mark as sent" with the way it went
create or replace function public.record_proposal_sent(p_version uuid, p_valid_until date, p_how text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can send proposals.');
  perform require(p_how in ('email', 'whatsapp', 'paper', 'other'), 'Choose how you sent it.');
  perform mark_proposal_sent(p_version, p_valid_until, p_note);
  update proposal_versions set sent_how = p_how where id = p_version;
end $$;

-- ── A proposal to the client ──
-- Built here from the saved version, never by the browser. The wording is in the mailer, and a test compares it with
-- "Copy text" (web/src/staff/proposals/text.ts). No tariff comparison, approval or lead reference is in it
create or replace function public.email_client_payload(p_version uuid, p_sender uuid, p_note text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('kind', 'proposal', 'note', coalesce(trim(p_note), ''), 'ref', p.ref, 'version_no', v.version_no, 'sent_on', v.sent_on, 'valid_until', v.valid_until,
           'contact', l.contact_name, 'company', l.company, 'person', staff_name(v.created_by),
           'deposit_paise', v.deposit_paise, 'notice_months', v.notice_months, 'term_months', v.term_months, 'availability_note', v.availability_note, 'terms_text', v.terms_text,
           'monthly_paise', t.monthly, 'gst_paise', t.gst, 'total_paise', t.monthly + t.gst, 'lines', t.lines,
           'locations', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'address', c.address, 'amenities', to_jsonb(c.amenities), 'maps_url', c.maps_url, 'photos_url', c.photos_url) order by c.id)
                           from locations c where c.id in (select location_id from proposal_lines where version_id = v.id)),
           -- replies reach the person who sent it as well as the shared inbox
           'reply_to', (select jsonb_agg(a order by a = 'hello@pulsebay.in') from (select 'hello@pulsebay.in' as a
                          union select lower(trim(email)) from staff_users where user_id = p_sender and not is_made_up_address(email)) x),
           'bounce_to', (select value from settings where key = 'proposal_bounce_to'))
    from proposal_versions v join proposals p on p.id = v.proposal_id join leads l on l.id = p.lead_id
   cross join lateral (select sum(n.monthly_paise) as monthly, sum(n.gst_paise) as gst,
                              jsonb_agg(jsonb_build_object('service_name', n.service_name, 'location_id', n.location_id, 'location_name', n.location_name, 'per', n.per, 'quantity', n.quantity,
                                'price_paise', n.price_paise, 'monthly_paise', n.monthly_paise, 'gst_percent', n.gst_percent) order by n.position) as lines
                         from proposal_lines n where n.version_id = v.id) t
   where v.id = p_version
$$;

-- The address is the lead's own, read by the caller under the lead's lock. p_seen is what the person saw: compared, never used
create or replace function public.queue_proposal_email(p_version uuid, p_to text, p_seen text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_payload jsonb; v_n int;
begin
  if p_to = '' then perform refuse('no_client_email', 'This lead has no email address. Add it to the lead first.'); end if;
  if length(p_to) > 254 or p_to !~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9-]+([.][a-z0-9-]+)+$' then
    perform refuse('no_client_email', 'The lead''s email isn''t one complete address. Correct it on the lead first.');
  end if;
  if p_to is distinct from lower(trim(p_seen)) then
    perform refuse('client_email_changed', format('The lead''s email is now %s. Check it before sending.', p_to));
  end if;
  if is_made_up_address(p_to) then perform refuse('test_address', 'The lead has a made-up address, so nothing can be sent to it.'); end if;
  if not client_address_allowed(p_to) then
    perform refuse('not_allowed', 'Proposal emails only go to Pulsebay addresses at the moment. A super admin can change this in Settings.');
  end if;
  select count(*) + 1 into v_n from email_outbox where about_id = p_version;
  v_payload := email_client_payload(p_version, auth.uid(), p_note);
  perform require(v_payload is not null, 'The email couldn''t be made.');
  insert into email_outbox (kind, key, about_id, for_day, user_id, to_email, payload, counts, status)
  values ('proposal', 'proposal:' || p_version || ':' || v_n, p_version, today_ist(), auth.uid(), p_to, v_payload, email_counts(v_payload), 'queued');
  perform call_mailer();
end $$;

create or replace function public.client_note_text(p_note text) returns text
language sql immutable as $$ select case when coalesce(trim(p_note), '') <> '' then ' Note to the client: ' || trim(p_note) else '' end $$;

-- Sends and marks sent in one step. mark_proposal_sent holds every rule about what may be sent
create or replace function public.email_proposal(p_version uuid, p_valid_until date, p_to_seen text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; v_to text;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can send proposals.');
  if not email_kind_on('proposal') then perform refuse('emails_off', 'Sending proposals by email is switched off. Copy the text instead.'); end if;
  perform require(length(trim(coalesce(p_note, ''))) <= 500, 'Keep the note under 500 characters.');
  v := proposal_lock(p_version);
  select lower(trim(l.email)) into v_to from leads l join proposals p on p.lead_id = l.id where p.id = v.proposal_id;
  perform mark_proposal_sent(p_version, p_valid_until, format('Emailed to %s.%s', left(v_to, 254), client_note_text(p_note)));
  update proposal_versions set sent_how = 'app' where id = p_version;
  perform queue_proposal_email(p_version, v_to, p_to_seen, p_note);
end $$;

-- The same version once more: nothing about the sending or the follow-up plan changes
create or replace function public.email_proposal_again(p_version uuid, p_to_seen text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; pr proposals; v_to text; v_n int;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can send proposals.');
  if not email_kind_on('proposal') then perform refuse('emails_off', 'Sending proposals by email is switched off. Copy the text instead.'); end if;
  perform require(length(trim(coalesce(p_note, ''))) <= 500, 'Keep the note under 500 characters.');
  v := proposal_lock(p_version);
  if not version_still_offered(p_version) then
    perform refuse('overtaken', case when v.sent_at is null then 'This version hasn''t been sent yet.'
                                     when v.outcome is not null then 'The client''s answer is already recorded, so it can''t be emailed again.'
                                     when v.valid_until < today_ist() then 'This version has expired. Send a new version.'
                                     else 'A newer version was sent, so this one can''t be emailed again.' end);
  end if;
  if exists (select 1 from email_outbox where about_id = p_version and status in ('queued', 'sending')) then
    perform refuse('email_on_its_way', 'An email with this version is still on its way.');
  end if;
  select count(*) into v_n from email_outbox where about_id = p_version;
  if v_n >= 5 then perform refuse('too_many_emails', 'This version was already emailed 5 times. Contact the client another way.'); end if;
  select * into pr from proposals where id = v.proposal_id;
  select lower(trim(email)) into v_to from leads where id = pr.lead_id;
  perform queue_proposal_email(p_version, v_to, p_to_seen, p_note);
  perform lead_note(pr.lead_id, format('Proposal %s, version %s emailed%s to %s.%s', pr.ref, v.version_no, case when v_n > 0 then ' again' else '' end, v_to, client_note_text(p_note)));
end $$;

-- What the proposal page and the sender's Home show. On tables only: no view is built on another feature's view.
-- problem: the client may not have it, and it can still be emailed again
drop view if exists public.proposal_email_state;
create view public.proposal_email_state with (security_invoker = true) as
select v.id, v.proposal_id, p.ref, v.version_no, v.sent_how, n.emails, e.to_email, e.user_id as sender_id, coalesce(nullif(s.full_name, ''), s.email) as sender_name,
       e.status, e.reason, e.created_at as queued_at, e.finished_at,
       o.offered and n.emails < 5 and coalesce(e.status not in ('queued', 'sending'), true) as can_email_again,
       o.offered and n.emails < 5 and coalesce(e.status in ('failed', 'unsure', 'skipped'), false) as problem
  from public.proposal_versions v
  join public.proposals p on p.id = v.proposal_id
  join public.leads l on l.id = p.lead_id
  cross join lateral (select count(*)::int as emails from public.email_outbox x where x.about_id = v.id) n
  left join lateral (select x.* from public.email_outbox x where x.about_id = v.id order by x.created_at desc, x.key desc limit 1) e on true
  left join public.staff_users s on s.user_id = e.user_id
  cross join lateral (select v.outcome is null and v.valid_until >= public.today_ist() and public.is_open_stage(l.stage)
                             and not exists (select 1 from public.proposal_versions y where y.proposal_id = v.proposal_id and y.sent_at is not null and y.version_no > v.version_no) as offered) o
 where v.sent_at is not null;

-- ── Test emails: made-up content with a real email's fields ──
create or replace function public.email_sample(p_kind text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'proposal' then jsonb_build_object('kind', 'proposal', 'note', 'Good to meet you today. This is a sample note.', 'ref', 'PR-00000', 'version_no', 1, 'sent_on', today_ist(), 'valid_until', today_ist() + 30,
      'contact', 'Example Person', 'company', 'Example Co', 'person', 'Example Sender', 'deposit_paise', 4200000, 'notice_months', 2, 'term_months', 11, 'availability_note', '', 'terms_text', 'Sample terms.',
      'monthly_paise', 4200000, 'gst_paise', 756000, 'total_paise', 4956000,
      'lines', jsonb_build_array(jsonb_build_object('service_name', 'Custom space', 'location_id', 'example', 'location_name', 'Example Location', 'per', 'seat', 'quantity', 12, 'price_paise', 350000, 'monthly_paise', 4200000, 'gst_percent', 18)),
      'locations', jsonb_build_array(jsonb_build_object('id', 'example', 'name', 'Example Location', 'address', '1 Example Street', 'amenities', jsonb_build_array('Wi-Fi', 'Parking'), 'maps_url', null, 'photos_url', null)),
      'reply_to', jsonb_build_array('hello@pulsebay.in'), 'bounce_to', (select value from settings where key = 'proposal_bounce_to'))
    when 'approval_requested' then a || jsonb_build_object('kind', p_kind, 'person', 'Example Staff', 'reason', '12 seats for 11 months',
      'terms', jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('service', 'Custom space', 'location', 'Example Location', 'per', 'seat', 'period', 'month', 'quantity', 12, 'tariff_paise', 400000, 'requested_paise', 350000))))
    when 'approval_decided' then a || jsonb_build_object('kind', p_kind, 'person', 'Example Admin', 'reason', 'Good term', 'decision', 'approved', 'ready', true)
  end
  from (select jsonb_build_object('name', '', 'hour', extract(hour from now() at time zone 'Asia/Kolkata')::int, 'ref', 'AP-00000', 'type', 'price_exception',
          'lead_id', '00000000-0000-0000-0000-000000000000', 'lead_ref', 'LD-00000', 'contact', 'Example Person', 'company', 'Example Co',
          'proposal_id', '00000000-0000-0000-0000-000000000000', 'proposal_ref', 'PR-00000', 'version_no', 1, 'extend_until', null) as a) x
$$;

create or replace function public.send_test_email(p_kind text, p_project_url text, p_simulator boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_url text; v_to text; v_payload jsonb; v_id uuid := gen_random_uuid(); v_day date := public.today_ist();
begin
  perform require(public.is_super(), 'Only a super admin can send a test email.');
  perform require(coalesce(p_kind in ('daily_digest', 'monday_summary', 'approval_requested', 'approval_decided', 'proposal'), false), 'Choose which email to test.');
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

-- ── Access ──
drop policy if exists email_outbox_proposals_read on public.email_outbox;
create policy email_outbox_proposals_read on public.email_outbox for select to authenticated
  using (kind = 'proposal' and (select public.is_staff()));

revoke all on function public.email_kind_on(text), public.client_address_allowed(text), public.version_still_offered(uuid),
  public.call_mailer(), public.email_approval_payload(text, uuid, uuid), public.queue_approval_email(), public.set_instant_emails(text, text, text, text),
  public.record_proposal_sent(uuid, date, text, text), public.email_client_payload(uuid, uuid, text), public.queue_proposal_email(uuid, text, text, text),
  public.client_note_text(text), public.email_proposal(uuid, date, text, text), public.email_proposal_again(uuid, text, text), public.email_sample(text)
  from public, anon, authenticated, service_role;
grant execute on function public.set_instant_emails(text, text, text, text), public.record_proposal_sent(uuid, date, text, text),
  public.email_proposal(uuid, date, text, text), public.email_proposal_again(uuid, text, text) to authenticated;
revoke all on public.proposal_email_state from anon, authenticated, service_role;
grant select on public.proposal_email_state to authenticated;

do $$ begin perform cron.schedule('emails-tick', '*/5 * * * *', 'select public.emails_tick()'); end $$;

commit;
