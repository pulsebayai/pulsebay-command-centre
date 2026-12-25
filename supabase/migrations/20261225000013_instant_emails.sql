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

-- ── Access ──
drop policy if exists email_outbox_proposals_read on public.email_outbox;
create policy email_outbox_proposals_read on public.email_outbox for select to authenticated
  using (kind = 'proposal' and (select public.is_staff()));

revoke all on function public.email_kind_on(text), public.client_address_allowed(text), public.version_still_offered(uuid)
  from public, anon, authenticated, service_role;

do $$ begin perform cron.schedule('emails-tick', '*/5 * * * *', 'select public.emails_tick()'); end $$;

commit;
