-- Pulsebay Command Centre, release 1a: scheduled emails (PRD 7.5, 9.2, 11.1)
--   * email_outbox: one record per person per email, sent or not, with the reason. Never deleted; the content is
--     wiped once the email is finished
--   * emails_tick: the job. Every 5 minutes from 09:00 to 12:00 India time it queues what is due, gives up on what
--     is too late, and starts the mailer (supabase/functions/mailer) when something is waiting
--   * claim_emails and finish_email: the mailer's only way in, behind a secret this file makes and keeps in Vault
--   * set_emails_on, send_test_email, email_health: super admins' switch, test and check
-- Scheduled emails start switched off everywhere. Made-up addresses (.test and the like) can never be queued.
-- One transaction, safe to run twice.

begin;

-- ── Scheduler, web calls and secrets ──
-- CI's plain Postgres has stand-ins instead of the extensions. Without either, stop: an environment must not
-- quietly lack the job.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then create extension if not exists pg_cron with schema pg_catalog; end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then create extension if not exists pg_net with schema extensions; end if;
  if exists (select 1 from pg_available_extensions where name = 'supabase_vault') then create extension if not exists supabase_vault with schema vault; end if;
  if to_regprocedure('cron.schedule(text,text,text)') is null or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null
     or to_regclass('vault.decrypted_secrets') is null then
    raise exception 'Scheduled emails need pg_cron, pg_net and Supabase Vault in this project.';
  end if;
  if not exists (select 1 from vault.secrets where name = 'mailer_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'mailer_secret', 'Lets the email job start the mailer. Made by the database.');
  end if;
end $$;

insert into public.settings (key, value) values
  ('emails_on', 'false'), ('email_allowed', '["@pulsebay.in", "success@simulator.amazonses.com"]')
on conflict (key) do nothing;

-- ── The record ──
create or replace function public.is_made_up_address(p text) returns boolean
language sql immutable as $$ select p ~* '([.@](test|example|invalid|localhost)|[.@]example\.(com|net|org))$' $$;

create table if not exists public.email_outbox (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('daily_digest', 'monday_summary', 'test')),
  key            text not null unique,                 -- <kind>:<person>:<day>, so nobody gets the same email twice
  for_day        date not null,
  user_id        uuid references public.staff_users on delete set null,
  to_email       text not null check (to_email = lower(trim(to_email)) and to_email like '%_@_%'),
  payload        jsonb,                                -- the content, until the email is finished
  counts         jsonb,
  status         text not null check (status in ('queued', 'sending', 'sent', 'failed', 'unsure', 'skipped')),
  reason         text check (reason ~ '^[A-Za-z0-9_]{1,60}$'),
  attempts       int not null default 0,
  next_try_at    timestamptz not null default now(),
  claimed_at     timestamptz,
  finished_at    timestamptz,
  ses_message_id text,
  created_at     timestamptz not null default now(),
  constraint email_not_made_up check (status = 'skipped' or not public.is_made_up_address(to_email)),
  constraint email_content_until_finished check ((status in ('queued', 'sending')) = (payload is not null)),
  constraint email_finished_time check ((status in ('queued', 'sending')) = (finished_at is null))
);
create index if not exists email_outbox_day_idx on public.email_outbox (for_day desc, created_at desc);
create index if not exists email_outbox_open_idx on public.email_outbox (next_try_at) where status in ('queued', 'sending');
create index if not exists email_outbox_user_idx on public.email_outbox (user_id);

create or replace function public.email_outbox_guard() returns trigger
language plpgsql as $$
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Email records are kept.' using errcode = '42501';
  end if;
  if (new.id, new.kind, new.key, new.for_day, new.to_email) is distinct from (old.id, old.kind, old.key, old.for_day, old.to_email) then
    raise exception 'An email record''s person, day and address can''t be changed.' using errcode = '42501';
  end if;
  if new.user_id is distinct from old.user_id and new.user_id is not null then
    raise exception 'An email record can''t move to another person.' using errcode = '42501';
  end if;
  if old.finished_at is not null and (to_jsonb(new) - 'user_id') is distinct from (to_jsonb(old) - 'user_id') then
    raise exception 'A finished email record can''t be changed.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists email_outbox_guard on public.email_outbox;
create trigger email_outbox_guard before update or delete on public.email_outbox for each row execute function public.email_outbox_guard();
drop trigger if exists email_outbox_no_truncate on public.email_outbox;
create trigger email_outbox_no_truncate before truncate on public.email_outbox for each statement execute function public.email_outbox_guard();

-- ── Who may be emailed, and the mailer's secret ──
-- '@pulsebay.in' in the list means exactly that domain; anything else is one whole address. No list, nobody.
create or replace function public.address_allowed(p_email text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  select value into v from settings where key = 'email_allowed';
  if jsonb_typeof(v) is distinct from 'array' or p_email !~ '^[^@\s]+@[^@\s]+$' then return false; end if;
  return v ? p_email or v ? ('@' || split_part(p_email, '@', 2));
end $$;

create or replace function public.mailer_secret() returns text
language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'mailer_secret'
$$;

-- Compared as hashes, so the time taken says nothing about the secret
create or replace function public.check_mailer_secret(p_secret text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_secret is null or sha256(convert_to(p_secret, 'UTF8')) is distinct from sha256(convert_to(mailer_secret(), 'UTF8')) then
    raise exception 'Not allowed.' using errcode = '28000';
  end if;
end $$;

create or replace function public.start_mailer(p_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_url is null then return; end if;
  -- No content in the call. The mailer reads its own database's queue
  perform net.http_post(url := p_url, body := '{}'::jsonb, timeout_milliseconds := 120000,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-mailer-secret', mailer_secret()));
end $$;

-- ── What an email says ──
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
               'version_no', m.version_no, 'step_days', m.step_days, 'valid_until', m.valid_until) order by m.n) filter (where m.n <= 15), '[]') as rows
        from unnest(array['overdue', 'today']) b(bucket) left join mine m on m.bucket = b.bucket group by b.bucket)
    select jsonb_build_object('kind', p_kind, 'name', v_name, 'day', v_today,
             'overdue', (select jsonb_build_object('n', n, 'rows', rows) from parts where bucket = 'overdue'),
             'today', (select jsonb_build_object('n', n, 'rows', rows) from parts where bucket = 'today'),
             'week', (select count(*) from mine where bucket = 'week'),
             -- a super admin can decide any waiting request but their own
             'approvals', case when u.role = 'super_admin' then
               (select count(*) from approval_requests where decision is null and requested_by <> p_user) end)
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
      into r;
  else
    raise exception 'Unknown kind of email: %', p_kind;
  end if;
  return r;
end $$;

-- The figures kept after the content is wiped
create or replace function public.email_counts(p jsonb) returns jsonb
language sql immutable as $$
  select case p ->> 'kind'
    when 'daily_digest' then jsonb_build_object('overdue', p #> '{overdue,n}', 'today', p #> '{today,n}', 'week', p -> 'week', 'approvals', p -> 'approvals')
    else jsonb_build_object('late', (select coalesce(sum((o ->> 'n')::int), 0) from jsonb_array_elements(p -> 'late') o), 'in_time', p #> '{first_contact,in_time}',
                            'counted', p #> '{first_contact,counted}', 'approvals', p #> '{approvals,n}', 'failed_emails', p -> 'failed_emails') end
$$;

-- ── When, and to whom ──
create or replace function public.emails_due(p_at timestamptz) returns table (kind text, key_day date, weekly boolean)
language sql stable security definer set search_path = public as $$
  with t as (select (p_at at time zone 'Asia/Kolkata')::date as day, (p_at at time zone 'Asia/Kolkata')::time as clock,
                    date_trunc('week', p_at at time zone 'Asia/Kolkata')::date as monday),
  open as (select * from t where clock >= '09:00' and clock < '12:00' and is_working_day(day))
  select 'daily_digest', day, false from open
  union all
  -- the first working day of the week
  select 'monday_summary', monday, day <> monday from open
   where not exists (select 1 from generate_series(0, day - monday - 1) d where is_working_day(monday + d))
$$;

-- One record per person for this kind and day. Someone already recorded is left alone, whatever has changed since
create or replace function public.queue_scheduled_emails(p_kind text, p_day date, p_key_day date) returns void
language plpgsql security definer set search_path = public as $$
declare u staff_users; v_key text; v_payload jsonb; v_status text; v_reason text;
begin
  for u in select * from staff_users where status = 'active' and (role = 'super_admin' or (role = 'staff' and p_kind = 'daily_digest')) order by email loop
    v_key := p_kind || ':' || u.user_id || ':' || p_key_day;
    continue when exists (select 1 from email_outbox where key = v_key);
    v_payload := null; v_status := 'skipped'; v_reason := null;
    if is_made_up_address(u.email) then v_reason := 'test_address';
    elsif not address_allowed(u.email) then v_reason := 'not_allowed';
    else
      -- One person's bad data must not cost everyone else their email
      begin
        v_payload := email_payload(p_kind, u.user_id);
        if p_kind = 'daily_digest' and (v_payload #>> '{overdue,n}')::int + (v_payload #>> '{today,n}')::int + coalesce((v_payload ->> 'approvals')::int, 0) = 0 then
          v_reason := 'nothing_due';
        else v_status := 'queued'; end if;
      exception when others then
        v_payload := null; v_status := 'failed'; v_reason := 'content_error';
      end;
    end if;
    insert into email_outbox (kind, key, for_day, user_id, to_email, payload, counts, status, reason, finished_at)
    values (p_kind, v_key, p_day, u.user_id, lower(trim(u.email)), case when v_status = 'queued' then v_payload end, email_counts(v_payload),
            v_status, v_reason, case when v_status <> 'queued' then now() end)
    on conflict (key) do nothing;
  end loop;
end $$;

create or replace function public.finish_row(p_id uuid, p_status text, p_reason text) returns void
language sql security definer set search_path = public as $$
  update email_outbox set status = p_status, reason = p_reason, payload = null, finished_at = now() where id = p_id
$$;

create or replace function public.emails_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value = 'true'::jsonb from settings where key = 'emails_on'), false)
$$;

-- ── The job ──
create or replace function public.emails_tick(p_at timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare d record; v_day date := (p_at at time zone 'Asia/Kolkata')::date; v_late boolean := (p_at at time zone 'Asia/Kolkata')::time >= '12:00';
begin
  -- No result for 10 minutes: it may or may not have gone, so it is never sent again
  update email_outbox set status = 'unsure', reason = 'no_result', payload = null, finished_at = now()
   where status = 'sending' and claimed_at < p_at - interval '10 minutes';
  update email_outbox set status = 'failed', reason = 'too_late', payload = null, finished_at = now()
   where status = 'queued' and case when kind = 'test' then created_at < p_at - interval '10 minutes' else for_day < v_day or (for_day = v_day and v_late) end;
  if emails_on() then
    for d in select * from emails_due(p_at) loop perform queue_scheduled_emails(d.kind, v_day, d.key_day); end loop;
  end if;
  if exists (select 1 from email_outbox where status = 'queued' and next_try_at <= p_at and (kind = 'test' or emails_on())) then
    perform start_mailer((select value #>> '{}' from settings where key = 'mailer_url'));
  end if;
  delete from cron.job_run_details where jobid in (select jobid from cron.job where jobname = 'emails-tick') and start_time < p_at - interval '30 days';
end $$;

-- ── The mailer's two functions ──
-- Up to p_limit emails, each to one caller only. Those that may no longer go are closed on the way
create or replace function public.claim_emails(p_secret text, p_limit int)
returns table (id uuid, kind text, to_email text, payload jsonb, app_url text)
language plpgsql security definer set search_path = public as $$
declare e email_outbox; n int := 0;
begin
  perform check_mailer_secret(p_secret);
  while n < least(greatest(p_limit, 0), 20) loop
    select o.* into e from email_outbox o
     where o.status = 'queued' and o.next_try_at <= now() and (o.kind = 'test' or (emails_on() and o.for_day = today_ist()))
     order by o.next_try_at, o.id limit 1 for update skip locked;
    exit when not found;
    if e.kind = 'test' and e.created_at < now() - interval '10 minutes' then
      perform finish_row(e.id, 'failed', 'too_late');
    elsif not exists (select 1 from staff_users s where s.user_id = e.user_id and s.status = 'active'
                        and (s.role = 'super_admin' or (s.role = 'staff' and e.kind = 'daily_digest'))) then
      perform finish_row(e.id, 'skipped', 'inactive');
    elsif not address_allowed(e.to_email) then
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

-- What happened: sent, retry (Amazon was busy or the set-up is wrong), failed (refused), unsure (no clear answer)
create or replace function public.finish_email(p_secret text, p_id uuid, p_result text, p_code text, p_ses_id text) returns void
language plpgsql security definer set search_path = public as $$
declare e email_outbox; v_code text := case when p_code is null then null when p_code ~ '^[A-Za-z0-9_]{1,60}$' then p_code else 'unknown' end;
begin
  perform check_mailer_secret(p_secret);
  if p_result is null or p_result not in ('sent', 'retry', 'failed', 'unsure') then raise exception 'Unknown result.'; end if;
  select * into e from email_outbox where id = p_id for update;
  if not found or e.status <> 'sending' then return; end if;
  if p_result = 'sent' then
    update email_outbox set status = 'sent', reason = null, ses_message_id = left(p_ses_id, 200), payload = null, finished_at = now() where id = p_id;
  elsif p_result = 'retry' and e.kind <> 'test' and e.attempts < 5 then
    -- a little less than the wait, so the job's next run isn't just too early for it
    update email_outbox set status = 'queued', reason = v_code, claimed_at = null,
           next_try_at = now() + (array[5, 15, 30, 60])[e.attempts] * interval '1 minute' - interval '20 seconds' where id = p_id;
  else
    perform finish_row(p_id, case p_result when 'unsure' then 'unsure' else 'failed' end, coalesce(v_code, 'unknown'));
  end if;
end $$;

-- ── Super admins: switch, test, check ──
create or replace function public.mailer_url_for(p_project_url text) returns text
language plpgsql immutable set search_path = public as $$
begin
  perform require(p_project_url ~ '^https://[a-z]{20}\.supabase\.co$' and p_project_url !~ '\s', 'Emails can only be sent from a hosted Supabase project.');
  return p_project_url || '/functions/v1/mailer';
end $$;

create or replace function public.set_emails_on(p_on boolean, p_project_url text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require(public.is_super(), 'Only a super admin can turn scheduled emails on or off.');
  if not public.mfa_fresh(10) then perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.'); end if;
  perform need_reason(p_reason);
  perform require(p_on is not null, 'Choose on or off.');
  perform require(p_on <> emails_on(), 'Scheduled emails are already ' || case when p_on then 'on.' else 'off.' end);
  if p_on then
    insert into settings (key, value) values ('mailer_url', to_jsonb(mailer_url_for(p_project_url)))
    on conflict (key) do update set value = excluded.value, updated_at = now() where settings.value is distinct from excluded.value;
  end if;
  insert into settings (key, value) values ('emails_on', to_jsonb(p_on)) on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- To the caller's own address, or to Amazon's test mailbox for the hosted check. Works with the switch off
create or replace function public.send_test_email(p_kind text, p_project_url text, p_simulator boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_url text; v_to text; v_payload jsonb; v_id uuid := gen_random_uuid(); v_day date := public.today_ist();
begin
  perform require(public.is_super(), 'Only a super admin can send a test email.');
  perform require(coalesce(p_kind in ('daily_digest', 'monday_summary'), false), 'Choose the daily digest or the Monday summary.');
  v_url := mailer_url_for(p_project_url);
  v_to := case when p_simulator then 'success@simulator.amazonses.com' else (select lower(trim(email)) from staff_users where user_id = auth.uid()) end;
  if is_made_up_address(v_to) then perform refuse('test_address', 'Your account has a made-up address, so nothing can be sent to it.'); end if;
  if not address_allowed(v_to) then perform refuse('not_allowed', 'Your address isn''t on the allowed list for emails.'); end if;
  perform pg_advisory_xact_lock(hashtext('test_email:' || auth.uid()));
  if (select count(*) from email_outbox where kind = 'test' and user_id = auth.uid() and for_day = v_day) >= 20 then
    perform refuse('too_many_tests', 'You''ve sent 20 test emails today. Try again tomorrow.');
  end if;
  v_payload := email_payload(p_kind, auth.uid()) || '{"test": true}' || case when p_simulator then '{"probe": true}'::jsonb else '{}' end;
  insert into email_outbox (id, kind, key, for_day, user_id, to_email, payload, counts, status)
  values (v_id, 'test', 'test:' || v_id, v_day, auth.uid(), v_to, v_payload, email_counts(v_payload), 'queued');
  perform start_mailer(v_url);
  return v_id;
end $$;

-- Did today's emails go out? True when one failed or wasn't confirmed, or when the job should have run and didn't
create or replace function public.email_warning(p_at timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  with t as (select (p_at at time zone 'Asia/Kolkata')::date as day, (p_at at time zone 'Asia/Kolkata')::time as clock)
  select exists (select 1 from email_outbox, t where for_day = t.day and kind <> 'test' and status in ('failed', 'unsure'))
      or (select clock >= '09:30' and is_working_day(day) and emails_on()
                 and (select updated_at from settings where key = 'emails_on') < (day + time '09:00') at time zone 'Asia/Kolkata'
                 and not exists (select 1 from email_outbox where for_day = t.day and kind <> 'test') from t)
$$;

create or replace function public.email_health() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require(public.is_super(), 'Only a super admin can see this.');
  return jsonb_build_object('on', emails_on(), 'warning', email_warning(now()),
    'last_run_at', (select max(r.end_time) from cron.job_run_details r join cron.job j on j.jobid = r.jobid
                     where j.jobname = 'emails-tick' and r.status = 'succeeded'));
end $$;

-- ── Access ──
alter table public.email_outbox enable row level security;
drop policy if exists require_aal2 on public.email_outbox;
create policy require_aal2 on public.email_outbox as restrictive for all to authenticated using ((select public.is_aal2()));
drop policy if exists email_outbox_read on public.email_outbox;
create policy email_outbox_read on public.email_outbox for select to authenticated using ((select public.is_super()));
revoke all on public.email_outbox from anon, authenticated, service_role;
grant select on public.email_outbox to authenticated;

revoke all on function public.is_made_up_address(text), public.email_outbox_guard(), public.address_allowed(text), public.mailer_secret(),
  public.check_mailer_secret(text), public.start_mailer(text), public.email_payload(text, uuid), public.email_counts(jsonb), public.emails_due(timestamptz),
  public.queue_scheduled_emails(text, date, date), public.finish_row(uuid, text, text), public.emails_on(), public.emails_tick(timestamptz),
  public.claim_emails(text, int), public.finish_email(text, uuid, text, text, text), public.mailer_url_for(text), public.set_emails_on(boolean, text, text),
  public.send_test_email(text, text, boolean), public.email_warning(timestamptz), public.email_health() from public, anon, authenticated, service_role;
grant execute on function public.claim_emails(text, int), public.finish_email(text, uuid, text, text, text) to service_role;
grant execute on function public.set_emails_on(boolean, text, text), public.send_test_email(text, text, boolean), public.email_health() to authenticated;

-- 03:00 to 06:55 UTC is 08:30 to 12:25 in India; the function keeps to 09:00 to 12:00 itself
do $$ begin perform cron.schedule('emails-tick', '*/5 3-6 * * *', 'select public.emails_tick()'); end $$;

commit;
