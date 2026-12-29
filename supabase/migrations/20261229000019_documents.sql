-- Pulsebay Command Centre, 16: documents
--   * documents: a customer's company papers and how far each one is; audited, never deleted
--   * document_files: where each file is kept. No browser and no API key can read it
--   * document_access: every try to open a file, allowed or refused; append-only
--   * files_alert: one more kind of email, for the super admins, and a line in the Monday summary
--   * files_mode: off, test or on. Off everywhere until a super admin turns it on
-- The files themselves are in S3. The `files` edge function moves them: it asks the database first as the person
-- (document_start, _check, _open, _accept, _reject), then does its part with the functions only service_role has.
-- People's ID, address and bank papers are refused until 17 brings their rules.
-- One transaction, safe to run twice.

begin;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'files_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'files_secret', 'Lets the timed job start the files function. Made by the database.');
  end if;
end $$;
insert into public.settings (key, value) values ('files_mode', '"off"') on conflict (key) do nothing;

-- ════════════════════════════════════════════════════════════════════════
-- Tables
-- ════════════════════════════════════════════════════════════════════════
create table if not exists public.documents (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references public.customers on delete restrict,
  entity_id     uuid not null,
  area          text not null default 'company' constraint document_area_known check (area in ('company')),
  kind          text not null constraint document_kind_known check (kind in ('incorporation', 'entity_pan', 'gst', 'udyam', 'signing_authority', 'company_other')),
  series_id     uuid not null,                             -- the first version's id
  version_no    int not null,
  replaces      uuid references public.documents on delete restrict,
  state         text not null default 'uploading' constraint document_state_known
                check (state in ('uploading', 'scanning', 'review', 'accepting', 'accepted', 'rejected', 'infected', 'unreadable', 'unfinished')),
  file_name     text not null constraint document_file_name check (length(trim(file_name)) between 1 and 200 and file_name !~ '[[:cntrl:]]'),
  content_type  text not null constraint document_content_type check (content_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes    int not null constraint document_size check (size_bytes between 1 and 10485760),
  decided_by    uuid references public.staff_users on delete restrict,
  decided_at    timestamptz,
  reject_reason text,
  created_by    uuid not null references public.staff_users on delete restrict,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint document_entity_in_customer foreign key (entity_id, customer_id) references public.legal_entities (id, customer_id) on delete restrict,
  constraint document_version unique (series_id, version_no),
  constraint document_first_version check ((version_no = 1) = (series_id = id) and (version_no = 1) = (replaces is null)),
  constraint document_decided_shape check (
    (state in ('accepting', 'accepted', 'rejected')) = (decided_at is not null) and (decided_at is null) = (decided_by is null)
    and (state = 'rejected') = (reject_reason is not null))
);
create index if not exists documents_customer_idx on public.documents (customer_id);
create index if not exists documents_open_idx on public.documents (created_at) where state in ('uploading', 'scanning', 'accepting');

create table if not exists public.document_files (
  document_id      uuid primary key references public.documents on delete restrict,
  s3_name          text not null unique default replace(gen_random_uuid()::text, '-', ''),   -- random, so a name in S3 says nothing
  first_version    text,                                   -- the one S3 version that was scanned. Only this one is ever used
  sha256           text constraint file_hash_format check (sha256 ~ '^[0-9a-f]{64}$'),
  accepted_version text,
  restored_version text,                                   -- its version after it was put back from the backup
  key_id           text,
  purged_at        timestamptz,                            -- nothing is left where it was uploaded
  missing_since    timestamptz,                            -- accepted, but gone from the main bucket or different
  backup_seen_at   timestamptz,
  backup_problem   text check (backup_problem in ('missing', 'different', 'late')),
  checked_at       timestamptz,
  told             text                                    -- the problem the super admins were last told about
);
create index if not exists document_files_missing_idx on public.document_files (document_id) where missing_since is not null;
create index if not exists document_files_unpurged_idx on public.document_files (document_id) where purged_at is null;

create table if not exists public.document_access (
  id          bigint generated always as identity primary key,
  document_id uuid not null references public.documents on delete restrict,
  person_id   uuid not null references public.staff_users on delete restrict,
  purpose     text check (purpose in ('verification', 'agreement', 'client_request', 'audit', 'other')),
  words       text check (length(words) <= 200),
  result      text not null check (result in ('allowed', 'not_a_verifier', 'files_off', 'code_not_fresh', 'purpose_needed', 'document_not_ready',
                                              'files_unavailable', 'too_many_opened')),
  at          timestamptz not null default now()
);
create index if not exists document_access_document_idx on public.document_access (document_id, id desc);
create index if not exists document_access_person_idx on public.document_access (person_id, at desc);

-- ════════════════════════════════════════════════════════════════════════
-- Guards and the audit log
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.document_kept_guard() returns trigger
language plpgsql as $$ begin
  raise exception 'Document records are kept.' using errcode = '42501';
end $$;

create or replace function public.document_guard() returns trigger
language plpgsql as $$
declare fixed text[] := array['state', 'updated_at', 'size_bytes', 'decided_by', 'decided_at', 'reject_reason'];
begin
  if new.state <> old.state and not (case old.state
       when 'uploading' then new.state in ('scanning', 'unfinished')
       when 'scanning'  then new.state in ('review', 'infected', 'unreadable')
       when 'review'    then new.state in ('accepting', 'rejected')
       when 'accepting' then new.state = 'accepted'
       else false end) then
    raise exception 'A % document can''t become %.', old.state, new.state using errcode = '42501';
  end if;
  if to_jsonb(new) - fixed is distinct from to_jsonb(old) - fixed
     or (new.size_bytes <> old.size_bytes and not (old.state = 'uploading' and new.state = 'scanning'))
     or ((new.decided_by, new.decided_at, new.reject_reason) is distinct from (old.decided_by, old.decided_at, old.reject_reason)
         and not (old.state = 'review' and new.state in ('accepting', 'rejected'))) then
    raise exception 'A document''s record can''t be changed.' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.document_file_guard() returns trigger
language plpgsql as $$ begin
  if (new.document_id, new.s3_name) is distinct from (old.document_id, old.s3_name)
     or (old.first_version is not null and new.first_version is distinct from old.first_version)
     or (old.sha256 is not null and new.sha256 is distinct from old.sha256)
     or (old.accepted_version is not null and (new.accepted_version, new.key_id) is distinct from (old.accepted_version, old.key_id))
     or (old.purged_at is not null and new.purged_at is distinct from old.purged_at) then
    raise exception 'Where a file is kept can''t be changed.' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.document_access_guard() returns trigger
language plpgsql as $$ begin
  raise exception 'The record of who opened a document can''t be changed.' using errcode = '42501';
end $$;

drop trigger if exists documents_guard on public.documents;
create trigger documents_guard before update on public.documents for each row execute function public.document_guard();
drop trigger if exists document_files_guard on public.document_files;
create trigger document_files_guard before update on public.document_files for each row execute function public.document_file_guard();
do $$ declare t text; begin
  foreach t in array array['documents', 'document_files'] loop
    execute format('drop trigger if exists %s_kept on public.%I', t, t);
    execute format('create trigger %s_kept before delete on public.%I for each row execute function public.document_kept_guard()', t, t);
    execute format('drop trigger if exists %s_no_truncate on public.%I', t, t);
    execute format('create trigger %s_no_truncate before truncate on public.%I for each statement execute function public.document_kept_guard()', t, t);
  end loop;
end $$;
drop trigger if exists document_access_append_only on public.document_access;
create trigger document_access_append_only before update or delete on public.document_access for each row execute function public.document_access_guard();
drop trigger if exists document_access_no_truncate on public.document_access;
create trigger document_access_no_truncate before truncate on public.document_access for each statement execute function public.document_access_guard();
drop trigger if exists documents_audit on public.documents;
create trigger documents_audit after insert or update on public.documents for each row execute function public.audit_row('id');

-- ════════════════════════════════════════════════════════════════════════
-- What the team sees: every version, and the one in use
-- ════════════════════════════════════════════════════════════════════════
drop view if exists public.document_overview;
create view public.document_overview with (security_invoker = true) as
select d.id, d.customer_id, d.entity_id, d.area, d.kind, d.series_id, d.version_no, d.replaces, d.state, d.file_name, d.content_type, d.size_bytes,
       d.created_by, d.created_at, coalesce(nullif(a.full_name, ''), a.email) as added_by_name,
       d.decided_at, coalesce(nullif(w.full_name, ''), w.email) as decided_by_name, d.reject_reason,
       d.state not in ('rejected', 'infected', 'unreadable', 'unfinished')
         and not exists (select 1 from public.documents n where n.series_id = d.series_id and n.version_no > d.version_no
                           and n.state not in ('rejected', 'infected', 'unreadable', 'unfinished')) as is_latest
  from public.documents d
  left join public.staff_users a on a.user_id = d.created_by
  left join public.staff_users w on w.user_id = d.decided_by;

-- ════════════════════════════════════════════════════════════════════════
-- The switch and the timed job
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.files_mode() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select value #>> '{}' from settings where key = 'files_mode'), 'off')
$$;

-- False while an accepted file is missing from the main bucket. Worked out, never typed
create or replace function public.files_available() returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from document_files where missing_since is not null)
$$;

create or replace function public.files_secret() returns text
language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'files_secret'
$$;

-- Compared as hashes, so the time taken says nothing about the secret
create or replace function public.check_files_secret(p_secret text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_secret is null or sha256(convert_to(p_secret, 'UTF8')) is distinct from sha256(convert_to(files_secret(), 'UTF8')) then
    raise exception 'Not allowed.' using errcode = '28000';
  end if;
end $$;

create or replace function public.set_files_mode(p_mode text, p_project_url text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require(public.is_super(), 'Only a super admin can turn customer files on or off.');
  if not public.mfa_fresh(10) then perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.'); end if;
  perform need_reason(p_reason);
  perform require(p_mode in ('off', 'test', 'on'), 'Choose off, test or on.');
  perform require(p_mode <> files_mode(), 'That is how it is set already.');
  if p_mode <> 'off' then
    perform require(p_project_url ~ '^https://[a-z]{20}\.supabase\.co$' and p_project_url !~ '\s', 'Files can only be kept by a hosted Supabase project.');
    insert into settings (key, value) values ('files_url', to_jsonb(p_project_url || '/functions/v1/files'))
    on conflict (key) do update set value = excluded.value, updated_at = now() where settings.value is distinct from excluded.value;
    -- 20:00 UTC is 01:30 in India
    perform cron.schedule('files-sweep', '*/5 * * * *', 'select public.files_tick(''sweep'')');
    perform cron.schedule('files-nightly', '0 20 * * *', 'select public.files_tick(''nightly'')');
  end if;
  insert into settings (key, value) values ('files_mode', to_jsonb(p_mode)) on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Alerts for the super admins. They follow the approval emails switch and use the same outbox and mailer.
-- Below, claim_emails, email_kind_on, email_counts and email_payload are as they were, plus the new kind or line.
-- ════════════════════════════════════════════════════════════════════════
alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('daily_digest', 'monday_summary', 'test', 'approval_requested', 'approval_decided', 'proposal', 'tariff_changed', 'files_alert'));
alter table public.email_outbox drop constraint if exists email_about;
alter table public.email_outbox add constraint email_about
  check ((kind in ('approval_requested', 'approval_decided', 'proposal', 'tariff_changed', 'files_alert')) = (about_id is not null));

-- What is wrong now, one line per document. Nothing while files are switched off
create or replace function public.document_problems() returns table (document_id uuid, problem text)
language sql stable security definer set search_path = public as $$
  select * from (
    select d.id, case
        when d.state = 'accepted' and f.missing_since is not null then 'missing_main'
        when d.state = 'accepted' and f.backup_problem is not null then 'backup_' || f.backup_problem
        when d.state = 'accepted' and coalesce(f.checked_at, d.decided_at) < now() - interval '48 hours' then 'unchecked'
        when d.state in ('rejected', 'infected', 'unreadable') and f.purged_at is null and d.updated_at < now() - interval '4 hours' then 'not_deleted'
        when d.state in ('scanning', 'accepting') and d.updated_at < now() - interval '4 hours' then 'stuck' end as problem
      from documents d join document_files f on f.document_id = d.id where files_mode() <> 'off') x
   where x.problem is not null
$$;

create or replace function public.email_kind_on(p_kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_kind = 'test' then true
              when p_kind in ('daily_digest', 'monday_summary') then emails_on()
              when p_kind in ('approval_requested', 'approval_decided', 'tariff_changed', 'files_alert') then coalesce((select value = 'true'::jsonb from settings where key = 'approval_emails_on'), false)
              when p_kind = 'proposal' then coalesce((select value in ('"team"'::jsonb, '"clients"'::jsonb) from settings where key = 'proposal_emails'), false)
              else false end
$$;

create or replace function public.email_counts(p jsonb) returns jsonb
language sql immutable as $$
  select case when p ->> 'kind' = 'daily_digest' then jsonb_build_object('overdue', p #> '{overdue,n}', 'today', p #> '{today,n}', 'week', p -> 'week', 'approvals', p -> 'approvals')
    when p ->> 'kind' in ('approval_requested', 'approval_decided', 'proposal', 'tariff_changed', 'files_alert') then jsonb_build_object('ref', p -> 'ref')
    else jsonb_build_object('late', (select coalesce(sum((o ->> 'n')::int), 0) from jsonb_array_elements(p -> 'late') o), 'in_time', p #> '{first_contact,in_time}',
                            'counted', p #> '{first_contact,counted}', 'approvals', p #> '{approvals,n}', 'failed_emails', p -> 'failed_emails') end
$$;

create or replace function public.claim_emails(p_secret text, p_limit int)
returns table (id uuid, kind text, to_email text, payload jsonb, app_url text)
language plpgsql security definer set search_path = public as $$
declare e email_outbox; n int := 0; v_kinds text[]; v_instant boolean;
begin
  perform check_mailer_secret(p_secret);
  select array_agg(k) into v_kinds from unnest(array['test', 'daily_digest', 'monday_summary', 'approval_requested', 'approval_decided', 'proposal', 'tariff_changed', 'files_alert']) k where email_kind_on(k);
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

-- An alert must never stand in the way of what it is about, so every part catches its own faults, as queue_tariff_email does
create or replace function public.queue_files_alert(p_about uuid, p_data jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare u staff_users; v_payload jsonb; v_reason text;
begin
  begin
    if not email_kind_on('files_alert') then return false; end if;
    for u in select * from staff_users s where s.status = 'active' and s.role = 'super_admin' order by s.email loop
      v_reason := case when is_made_up_address(u.email) then 'test_address' when not address_allowed(lower(trim(u.email))) then 'not_allowed' end;
      v_payload := case when v_reason is null then p_data || jsonb_build_object('kind', 'files_alert', 'ref', 'Files', 'name', split_part(trim(u.full_name), ' ', 1),
                                                                               'hour', extract(hour from now() at time zone 'Asia/Kolkata')::int) end;
      insert into email_outbox (kind, key, about_id, for_day, user_id, to_email, payload, counts, status, reason, finished_at)
      values ('files_alert', 'files_alert:' || gen_random_uuid(), p_about, today_ist(), u.user_id, lower(trim(u.email)), v_payload, '{"ref": "Files"}',
              case when v_reason is null then 'queued' else 'skipped' end, v_reason, case when v_reason is not null then now() end);
    end loop;
  exception when others then
    raise warning 'A file alert could not be recorded (%).', sqlstate;
    return false;
  end;
  perform call_mailer();
  return true;
end $$;

-- Tells each problem once: again only when it changes, or comes back after it was put right
create or replace function public.files_alerts() returns void
language plpgsql security definer set search_path = public as $$
declare v_rows jsonb; v_n int; v_about uuid;
begin
  update document_files f set told = null where f.told is not null and not exists (select 1 from document_problems() p where p.document_id = f.document_id);
  select count(*), min(x.id::text)::uuid, jsonb_agg(jsonb_build_object('customer', x.name, 'customer_id', x.customer_id, 'kind', x.kind, 'version', x.version_no, 'problem', x.problem)
                                                    order by x.n) filter (where x.n <= 10)
    into v_n, v_about, v_rows
    from (select d.id, c.name, d.customer_id, d.kind, d.version_no, p.problem, row_number() over (order by c.name, d.created_at, d.id) as n
            from document_problems() p join document_files f on f.document_id = p.document_id join documents d on d.id = p.document_id join customers c on c.id = d.customer_id
           where f.told is distinct from p.problem) x;
  if v_n = 0 then return; end if;
  if queue_files_alert(v_about, jsonb_build_object('what', 'problems', 'n', v_n, 'rows', v_rows)) then
    update document_files f set told = p.problem from document_problems() p where p.document_id = f.document_id and f.told is distinct from p.problem;
  end if;
end $$;

create or replace function public.files_tick(p_action text) returns void
language plpgsql security definer set search_path = public as $$
declare v_url text := (select value #>> '{}' from settings where key = 'files_url');
begin
  delete from cron.job_run_details where jobid in (select jobid from cron.job where jobname in ('files-sweep', 'files-nightly')) and start_time < now() - interval '30 days';
  if files_mode() = 'off' or v_url is null then return; end if;
  if p_action = 'sweep' then
    begin perform files_alerts(); exception when others then raise warning 'File alerts could not be worked out (%).', sqlstate; end;
  end if;
  if p_action = 'sweep' and jsonb_array_length(documents_to_do(1)) = 0 then return; end if;
  -- Nothing about a document in the call. The function asks the database what there is to do
  perform net.http_post(url := v_url, body := jsonb_build_object('action', p_action), timeout_milliseconds := 120000,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-files-secret', files_secret()));
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Asked as the person
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.document_start(p_customer uuid, p_entity uuid, p_kind text, p_replaces uuid, p_file_name text, p_type text, p_size bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare c customers; e legal_entities; o documents; v_id uuid := gen_random_uuid(); v_version int := 1;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can add documents.');
  if files_mode() = 'off' then perform refuse('files_off', 'Documents can''t be added yet.'); end if;
  if p_kind is null or p_kind not in ('incorporation', 'entity_pan', 'gst', 'udyam', 'signing_authority', 'company_other') then
    perform refuse('kind_not_yet', 'This kind of document can''t be added yet.');
  end if;
  if coalesce(p_type, '') not in ('application/pdf', 'image/jpeg', 'image/png') then perform refuse('file_type', 'Choose a PDF, JPG or PNG file.'); end if;
  if coalesce(p_size, 0) not between 1 and 10485760 then perform refuse('file_size', 'The file is empty or larger than 10 MB.'); end if;
  if length(trim(coalesce(p_file_name, ''))) not between 1 and 200 or p_file_name ~ '[[:cntrl:]]' then perform refuse('file_name', 'Give the file a name of up to 200 characters.'); end if;
  c := customer_lock(p_customer);                          -- so two people can't add the same version
  select * into e from legal_entities where id = p_entity and customer_id = c.id;
  perform require(found, 'Legal entity not found.');
  if p_kind = 'entity_pan' and e.company_type is null then perform refuse('company_type_needed', 'Set the company type first.'); end if;
  if p_kind = 'entity_pan' and e.company_type = 'proprietorship' then perform refuse('proprietor_pan', 'A proprietor''s PAN is a person''s number. It can''t be added yet.'); end if;
  if p_replaces is not null then
    select * into o from documents where id = p_replaces and customer_id = c.id;
    perform require(found, 'Document not found.');
    perform require(o.kind = p_kind and o.entity_id = p_entity, 'A new version must be the same kind of document for the same legal entity.');
    -- Trying again after an upload that failed on the way: that try is given up
    update documents set state = 'unfinished', updated_at = now() where series_id = o.series_id and state = 'uploading' and created_by = auth.uid();
    if exists (select 1 from documents where series_id = o.series_id and version_no > o.version_no and state not in ('rejected', 'infected', 'unreadable', 'unfinished')) then
      perform refuse('document_replaced', 'Someone has added a newer version already.');
    end if;
    select max(version_no) + 1 into v_version from documents where series_id = o.series_id;
  end if;
  insert into documents (id, customer_id, entity_id, kind, series_id, version_no, replaces, file_name, content_type, size_bytes, created_by)
  values (v_id, c.id, p_entity, p_kind, coalesce(o.series_id, v_id), v_version, p_replaces, trim(p_file_name), p_type, p_size, auth.uid());
  insert into document_files (document_id) values (v_id);
  perform log_event('DOCUMENT_ADDED', c.id, 'document', v_id, jsonb_build_object('kind', p_kind, 'version', v_version));
  return v_id;
end $$;

-- May this person ask how a document is doing? Its state
create or replace function public.document_check(p_document uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_state text;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can see documents.');
  if files_mode() = 'off' then perform refuse('files_off', 'Documents can''t be used yet.'); end if;
  select state into v_state from documents where id = p_document;
  perform require(found, 'Document not found.');
  return v_state;
end $$;

-- A refusal is an answer, not an error: an error would undo the record of the try
create or replace function public.document_open(p_document uuid, p_purpose text, p_words text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_state text; v_purpose text; v_words text := nullif(trim(coalesce(p_words, '')), ''); v_code text;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can open documents.');
  select state into v_state from documents where id = p_document;
  perform require(found, 'Document not found.');
  perform pg_advisory_xact_lock(hashtext('public.document_access'), hashtext(auth.uid()::text));   -- one try at a time per person, so the count holds
  if p_purpose in ('verification', 'agreement', 'client_request', 'audit', 'other') then v_purpose := p_purpose; end if;
  v_code := case
    when not public.is_kyc_verifier() then 'not_a_verifier'
    when files_mode() = 'off' then 'files_off'
    when not public.mfa_fresh(10) then 'code_not_fresh'
    when v_purpose is null or (v_purpose = 'other' and v_words is null) then 'purpose_needed'
    when v_state not in ('review', 'accepting', 'accepted') then 'document_not_ready'
    when not files_available() then 'files_unavailable'
    when (select count(*) from document_access where person_id = auth.uid() and result = 'allowed' and at > now() - interval '1 hour') >= 20 then 'too_many_opened'
  end;
  if v_code = 'too_many_opened' and not exists (select 1 from document_access where person_id = auth.uid() and result = v_code and at > now() - interval '1 hour') then
    perform queue_files_alert(p_document, jsonb_build_object('what', 'opened_many', 'person', staff_name(auth.uid())));
  end if;
  insert into document_access (document_id, person_id, purpose, words, result) values (p_document, auth.uid(), v_purpose, left(v_words, 200), coalesce(v_code, 'allowed'));
  if v_code is null then return jsonb_build_object('ok', true); end if;
  return jsonb_build_object('ok', false, 'code', v_code, 'message', case v_code
    when 'not_a_verifier' then 'Only a KYC verifier or a super admin can open documents.'
    when 'files_off' then 'Documents can''t be used yet.'
    when 'code_not_fresh' then 'Enter your authenticator code again to continue.'
    when 'purpose_needed' then 'Choose why you are opening it. For "Other", say why.'
    when 'document_not_ready' then 'This document can''t be opened.'
    when 'files_unavailable' then 'Some files are missing from the store, so nothing can be opened until they are back.'
    else 'You have opened 20 documents in the last hour. Try again later.' end);
end $$;

-- The document, locked, for someone who may decide about it
create or replace function public.document_for_decision(p_document uuid) returns public.documents
language plpgsql security definer set search_path = public as $$
declare d documents;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can review documents.');
  if not public.is_kyc_verifier() then perform refuse('not_a_verifier', 'Only a KYC verifier or a super admin can review documents.'); end if;
  if files_mode() = 'off' then perform refuse('files_off', 'Documents can''t be used yet.'); end if;
  if not public.mfa_fresh(10) then perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.'); end if;
  select * into d from documents where id = p_document for update;
  perform require(found, 'Document not found.');
  return d;
end $$;

-- Recorded first; the files function then copies the file and says so. Safe to ask again if it was interrupted
create or replace function public.document_accept(p_document uuid) returns text
language plpgsql security definer set search_path = public as $$
declare d documents := document_for_decision(p_document);
begin
  if d.state in ('accepting', 'accepted') then return d.state; end if;
  if d.state = 'rejected' then perform refuse('document_decided', 'This document was rejected. Add a new version.'); end if;
  if d.state <> 'review' then perform refuse('document_not_ready', 'This document isn''t ready for review.'); end if;
  update documents set state = 'accepting', decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = d.id;
  return 'accepting';
end $$;

create or replace function public.document_reject(p_document uuid, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare d documents := document_for_decision(p_document);
begin
  perform need_reason(p_reason);
  if d.state = 'rejected' then return d.state; end if;
  if d.state in ('accepting', 'accepted') then perform refuse('document_decided', 'This document was accepted. Add a new version instead.'); end if;
  if d.state <> 'review' then perform refuse('document_not_ready', 'This document isn''t ready for review.'); end if;
  update documents set state = 'rejected', reject_reason = left(trim(p_reason), 1000), decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = d.id;
  perform log_event('DOCUMENT_REJECTED', d.customer_id, 'document', d.id, jsonb_build_object('kind', d.kind, 'version', d.version_no));
  return 'rejected';
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- The files function's own part (service_role)
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.document_work(p_document uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', d.id, 'state', d.state, 'content_type', d.content_type, 'size', d.size_bytes, 'created_at', d.created_at,
                            's3_name', f.s3_name, 'first_version', f.first_version, 'sha256', f.sha256, 'accepted_version', coalesce(f.restored_version, f.accepted_version), 'purged', f.purged_at is not null)
    from documents d join document_files f on f.document_id = d.id where d.id = p_document
$$;

-- What has happened to a file. Returns the state it is in now: a step told twice, or too late, changes nothing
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
    update document_files set purged_at = now() where document_id = d.id and purged_at is null;
  end if;
  return (select state from documents where id = d.id);
end $$;

create or replace function public.documents_to_do(p_limit int) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(document_work(id) order by created_at), '[]')
    from (select d.id, d.created_at from documents d join document_files f on f.document_id = d.id
           where f.purged_at is null and d.state <> 'review' order by d.created_at limit least(p_limit, 500)) x
$$;

create or replace function public.documents_accepted(p_after uuid, p_limit int) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 's3_name', s3_name, 'version', coalesce(restored_version, accepted_version), 'size', size_bytes, 'sha256', sha256, 'key', key_id) order by id), '[]')
    from (select d.id, d.size_bytes, f.* from documents d join document_files f on f.document_id = d.id
           where d.state = 'accepted' and (p_after is null or d.id > p_after) order by d.id limit least(p_limit, 1000)) x
$$;

-- What the nightly check found. backup: ok, missing, different, or none where there is no backup to look at.
-- version: the one in the bucket now, sent only when its content is right
create or replace function public.documents_checked(p jsonb) returns void
language sql security definer set search_path = public as $$
  update document_files f set checked_at = now(),
         restored_version = case when r ->> 'version' is distinct from f.accepted_version then coalesce(r ->> 'version', f.restored_version) end,
         missing_since = case when r ->> 'main' = 'ok' then null else coalesce(f.missing_since, now()) end,
         backup_seen_at = case when r ->> 'backup' = 'ok' then coalesce(f.backup_seen_at, now()) else f.backup_seen_at end,
         backup_problem = case r ->> 'backup' when 'ok' then null when 'different' then 'different'
           when 'missing' then case when f.backup_seen_at is not null then 'missing' when d.decided_at < now() - interval '24 hours' then 'late' end
           else f.backup_problem end
    from jsonb_array_elements(p) r, documents d
   where f.document_id = (r ->> 'id')::uuid and d.id = f.document_id and d.state = 'accepted'
$$;

-- ════════════════════════════════════════════════════════════════════════
-- Row-level security and privileges
-- ════════════════════════════════════════════════════════════════════════
do $$ declare t text; begin
  foreach t in array array['documents', 'document_files', 'document_access'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists require_aal2 on public.%I', t);
    execute format('create policy require_aal2 on public.%I as restrictive for all to authenticated using ((select public.is_aal2()))', t);
  end loop;
end $$;
drop policy if exists staff_read on public.documents;
create policy staff_read on public.documents for select to authenticated using ((select public.is_staff()));
drop policy if exists super_read on public.document_access;
create policy super_read on public.document_access for select to authenticated using ((select public.is_super()));

revoke all on public.documents, public.document_files, public.document_access, public.document_overview from public, anon, authenticated, service_role;
grant select on public.documents, public.document_access, public.document_overview to authenticated;

revoke all on function public.document_kept_guard(), public.document_guard(), public.document_file_guard(), public.document_access_guard(),
  public.files_mode(), public.files_secret(), public.files_tick(text), public.document_for_decision(uuid),
  public.document_problems(), public.queue_files_alert(uuid, jsonb), public.files_alerts()
  from public, anon, authenticated, service_role;
do $$ declare f text; begin
  foreach f in array array['public.set_files_mode(text, text, text)', 'public.files_available()',
    'public.document_start(uuid, uuid, text, uuid, text, text, bigint)', 'public.document_check(uuid)', 'public.document_open(uuid, text, text)',
    'public.document_accept(uuid)', 'public.document_reject(uuid, text)'] loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.check_files_secret(text)', 'public.document_work(uuid)', 'public.document_moved(uuid, text, jsonb)',
    'public.documents_to_do(int)', 'public.documents_accepted(uuid, int)', 'public.documents_checked(jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
