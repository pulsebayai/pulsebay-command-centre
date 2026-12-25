-- 09: functions that live only as long as the connection. Nothing is written.
-- `or replace`, because a pooler may hand the same connection out twice.
--   pg_temp.snapshot()       one line per table and per set of sign-in facts: rows and a hash
--   pg_temp.definitions()    one line per constraint and view in public. A restore from a dump rewrites
--                            these: it drops spare brackets and names unnamed columns inside a union.
--                            So brackets, spaces and "AS name" are left out of the hash (a view's
--                            column names are in the parity manifest's column lines)
--   pg_temp.sequence_lines() one line per sequence in public: its last value, 0 when unused
-- The settings make a row's text the same whatever the server's defaults are.
set timezone = 'UTC';
set datestyle = 'ISO, YMD';
set intervalstyle = 'postgres';
set extra_float_digits = 1;
set bytea_output = 'hex';

create or replace function pg_temp.hash_line(p_label text, p_query text) returns text language plpgsql as $$
declare n bigint; h text;
begin
  execute format('select count(*), md5(coalesce(string_agg(h, '''' order by h), '''')) from (select md5(t::text) as h from (%s) t) x', p_query) into n, h;
  return format('%s rows=%s md5=%s', p_label, n, h);
end $$;

create or replace function pg_temp.snapshot() returns setof text language plpgsql as $$
declare r record;
begin
  for r in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by c.relname collate "C" loop
    return next pg_temp.hash_line('table ' || r.relname, format('select * from public.%I', r.relname));
  end loop;
  return next pg_temp.hash_line('sign-in users', 'select id, email from auth.users');
  return next pg_temp.hash_line('sign-in authenticators', 'select id, user_id, factor_type::text, status::text, secret from auth.mfa_factors');
  return next pg_temp.hash_line('sign-in mailer secret', 'select name, decrypted_secret from vault.decrypted_secrets where name = ''mailer_secret''');
end $$;

create or replace function pg_temp.definitions() returns setof text language sql as $$
  with d as (
    select format('constraint %s.%s', c.relname, k.conname) as what, pg_get_constraintdef(k.oid) as text
      from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = 'public'::regnamespace
    union all
    select 'view ' || relname, pg_get_viewdef(oid) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('v', 'm'))
  select format('schema %s md5=%s', what, md5(regexp_replace(regexp_replace(text, '\sAS ("[^"]+"|\w+)', '', 'g'), '[()\s]', '', 'g'))) from d
$$;

create or replace function pg_temp.sequence_lines() returns setof text language sql as $$
  select format('%s %s', sequencename, coalesce(last_value, 0)) from pg_sequences where schemaname = 'public' order by sequencename collate "C"
$$;
