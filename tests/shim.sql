-- Minimal stand-ins for the Supabase pieces the migrations rely on (local testing only)
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role supabase_auth_admin nologin;
create schema auth;
create schema extensions;
create schema storage;
grant usage on schema public, auth, storage, extensions to anon, authenticated;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                     nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
grant select, insert, delete on storage.objects to authenticated;
alter role service_role bypassrls;   -- reset.sh creates the roles without it
grant usage on schema public to service_role;
-- Hosted default privileges for objects postgres creates in public (pulsebay-cc-dev, read 2026-12-08, FR-9 step 1 query 2):
--   r {postgres=arwdDxtm/postgres,anon=Dxtm/postgres,authenticated=Dxtm/postgres,service_role=Dxtm/postgres}
--   S {postgres=rwU/postgres}  (built-in default: nothing to copy)
--   f {postgres=X/postgres}    (EXECUTE revoked from PUBLIC)
alter default privileges for role postgres in schema public grant truncate, references, trigger on tables to anon, authenticated, service_role;
do $$ begin
  if current_setting('server_version_num')::int >= 170000 then   -- MAINTAIN exists from Postgres 17 (hosted dev); CI's db container is 16
    execute 'alter default privileges for role postgres in schema public grant maintain on tables to anon, authenticated, service_role';
  end if;
end $$;
alter default privileges for role postgres in schema public revoke execute on functions from public;
-- The migration history table the Supabase CLI keeps (empty here; read by the parity manifest, spec 00b AC-4)
create schema supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key, name text);
-- 06b: stand-ins for pg_cron, pg_net and Supabase Vault, with the names and columns the migration uses (C1)
create schema cron;
create table cron.job (jobid bigint generated always as identity primary key, schedule text, command text, jobname text unique, active boolean default true);
create table cron.job_run_details (jobid bigint, runid bigint generated always as identity primary key, command text, status text,
  return_message text, start_time timestamptz, end_time timestamptz);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values ($1, $2, $3)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
create schema net;
create table net.http_request_queue (id bigint generated always as identity primary key, method text, url text, headers jsonb, body jsonb, timeout_milliseconds int);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
  headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 5000) returns bigint language sql as $$
  insert into net.http_request_queue (method, url, headers, body, timeout_milliseconds) values ('POST', $1, $4, $2, $5) returning id $$;
create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, description text, secret text);
create view vault.decrypted_secrets as select id, name, description, secret, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '') returns uuid language sql as $$
  insert into vault.secrets (secret, name, description) values ($1, $2, $3) returning id $$;
