-- 14 customer master: tables, guards and access (AC-7 to AC-15 as far as the database goes).
-- Runs after billing-firm.sql. Run: ./tests/run.sh. Everything is made up and rolled back at the end.
-- The tax numbers follow the format with obviously invented letters. Only a failure prints values.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

begin;

create function public._cu_is(p_got text, p_want text, p_label text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL: % (got: %; want: %)', p_label, coalesce(p_got, 'null'), coalesce(p_want, 'null');
  end if;
  raise notice 'ok  %', p_label;
end $$;
-- What a statement does: 'ok', or the hint (the refusal's code), or the message when there is no hint
create function public._cu_run(p_sql text) returns text language plpgsql as $$
declare h text; m text;
begin
  execute p_sql; return 'ok';
exception when others then get stacked diagnostics h = pg_exception_hint, m = message_text;
  return coalesce(nullif(h, ''), m);
end $$;
grant execute on function public._cu_run(text) to authenticated, anon;
-- The same as a browser would do it: signed in as a person, at a level, in the browser's role
create function public._cu_as(p_who text, p_sql text, p_level text default 'aal2') returns text language plpgsql as $$
declare r text;
begin
  perform _as(p_who || '@example.test', p_level);
  if p_who = 'nobody' then perform set_config('request.jwt.claims', '', false); set local role anon; else set local role authenticated; end if;
  r := _cu_run(p_sql);
  reset role;
  perform set_config('request.jwt.claims', '', false);
  return r;
end $$;
create function public._cu_k(p text) returns uuid language sql stable as $$ select nullif(current_setting('cu.' || p, true), '')::uuid $$;
grant execute on function public._cu_k(text) to authenticated, anon;

insert into auth.users (email) values ('cu-super@example.test'), ('cu-one@example.test'), ('cu-two@example.test'), ('cu-lord@example.test'), ('cu-off@example.test');
insert into public.staff_users (user_id, email, full_name, role, status)
select u.id, u.email, v.n, v.r::public.staff_role, v.s::public.user_status
  from (values ('cu-super', 'E2E Cust Super', 'super_admin', 'active'), ('cu-one', 'E2E Cust One', 'staff', 'active'), ('cu-two', 'E2E Cust Two', 'staff', 'active'),
               ('cu-lord', 'E2E Cust Lord', 'landlord', 'active'), ('cu-off', 'E2E Cust Off', 'staff', 'disabled')) v(e, n, r, s)
  join auth.users u on u.email = v.e || '@example.test';
insert into public.locations (code, name) values ('CUA', 'E2E Cust Alpha'), ('CUB', 'E2E Cust Beta'), ('CUC', 'E2E Cust Gamma');
insert into public.staff_user_locations (user_id, location_id)
select (select user_id from public.staff_users where email = 'cu-lord@example.test'), id from public.locations where code = 'CUA';
select set_config('cu.' || lower(code), id::text, false) from public.locations where code like 'CU_';
select set_config('cu.' || split_part(split_part(email, '@', 1), '-', 2), user_id::text, false) from public.staff_users where email like 'cu-%';

-- ── 1. Tables, guards and access (AC-11, AC-12) ─────────────────────────────────────────
create temp table cu_rel (rel text);
insert into cu_rel values ('customers'), ('customer_locations'), ('legal_entities'), ('customer_contacts'), ('lead_customers');
select _cu_is((select string_agg(rel, ', ' order by rel) from cu_rel where to_regclass('public.' || rel) is null), null, 'the five customer tables exist');
select _cu_is(to_regclass('public.customer_overview')::text, 'customer_overview', 'the customers list view exists');

insert into public.leads (contact_name, company, email, source, owner_id, next_followup) values ('E2E Raw', 'E2E Raw Co', 'raw@example.test', 'website', _cu_k('one'), today_ist() + 1);
insert into public.customers (id, name, owner_id, source_lead_id)
select '00000000-0000-4000-8000-0000000000c1', 'E2E Raw Customer', _cu_k('one'), id from public.leads where email = 'raw@example.test';
select set_config('cu.raw', '00000000-0000-4000-8000-0000000000c1', false);
insert into public.customer_locations (customer_id, location_id) values (_cu_k('raw'), _cu_k('cua'));
insert into public.legal_entities (id, customer_id, is_main, legal_name) values ('00000000-0000-4000-8000-0000000000e1', _cu_k('raw'), true, 'E2E Raw Legal');
insert into public.customer_contacts (customer_id, name, roles) values (_cu_k('raw'), 'E2E Raw Person', '{spoc}');
insert into public.lead_customers (lead_id, customer_id, how) select id, _cu_k('raw'), 'won_new' from public.leads where email = 'raw@example.test';

-- Who reads
create function public._cu_counts(p_who text, p_level text) returns text language plpgsql as $$
declare r text; n bigint; out text := '';
begin
  perform _as(p_who || '@example.test', p_level);
  set local role authenticated;
  foreach r in array array['customers','customer_locations','legal_entities','customer_contacts','lead_customers','customer_overview'] loop
    execute format('select count(*) from public.%I', r) into n;
    out := out || case when n > 0 then '1' else '0' end;
  end loop;
  reset role; perform set_config('request.jwt.claims', '', false);
  return out;
end $$;
select _cu_is(_cu_counts('cu-one', 'aal2'), '111111', 'AC-11 staff read every customer table and the list');
select _cu_is(_cu_counts('cu-super', 'aal2'), '111111', 'AC-11 a super admin reads every customer table and the list');
select _cu_is(_cu_counts('cu-one', 'aal1'), '000000', 'AC-11 staff before the second step read no customer');
select _cu_is(_cu_counts('cu-lord', 'aal2'), '000000', 'AC-11 a landlord reads no customer, not even at their own location');
select _cu_is(_cu_counts('cu-off', 'aal2'), '000000', 'AC-11 a disabled user reads no customer');
select _cu_is((select string_agg(distinct _cu_as('nobody', format('select 1 from public.%I', rel)), ' | ') from (select rel from cu_rel where rel <> 'x' union select 'customer_overview') x(rel)
                where _cu_as('nobody', format('select 1 from public.%I', rel)) not like 'permission denied for %'), null, 'AC-11 a signed-out visitor may not read any of them');
-- Who writes: nobody directly
select _cu_is((select string_agg(rel || ' ' || v.w, ', ') from cu_rel, (values ('insert into public.%I default values'), ('update public.%I set customer_id = customer_id'), ('delete from public.%I')) v(w)
                where _cu_as('cu-super', replace(format(v.w, rel), case when rel = 'customers' then 'set customer_id = customer_id' else '~' end, 'set name = name')) not like 'permission denied for table %'),
              null, 'AC-11 even a super admin''s browser can''t insert, update or delete in a customer table');

-- The number: a format, unique, written once
select _cu_is(split_part(_cu_run($$update public.customers set customer_no = 'PBC-1' where id = _cu_k('raw')$$), '"', 4), 'customer_no_format', 'AC-12 a number needs PBC- and at least five digits');
select _cu_is(_cu_run($$update public.customers set customer_no = 'PBC-00001' where id = _cu_k('raw')$$), 'ok', 'AC-12 a number can be written once');
select _cu_is(_cu_run($$update public.customers set customer_no = 'PBC-00002' where id = _cu_k('raw')$$), 'A customer number can''t be changed once it is issued.', 'AC-12 a number can''t be changed');
select _cu_is(_cu_run($$update public.customers set customer_no = null where id = _cu_k('raw')$$), 'A customer number can''t be changed once it is issued.', 'AC-12 a number can''t be cleared');
select _cu_is((_cu_run($$insert into public.customers (name, owner_id, customer_no) values ('E2E Twin', _cu_k('one'), 'PBC-00001')$$) like 'duplicate key%')::text, 'true', 'AC-12 two customers can''t share a number');
-- Kept for good
select _cu_is((select string_agg(distinct _cu_run(format('delete from public.%I', r)), ' | ') from unnest(array['customers','legal_entities','customer_contacts']) r),
              'Customer records are kept. They can be closed, not deleted.', 'customers, entities and contacts can''t be deleted, even by the database owner');
select _cu_is(_cu_run('truncate public.customers cascade'), 'Customer records are kept. They can be closed, not deleted.', 'nor truncated');
-- One main of each, and a signatory's entity is the customer's own
select _cu_is((_cu_run($$insert into public.legal_entities (customer_id, is_main) values (_cu_k('raw'), true)$$) like 'duplicate key%')::text, 'true', 'AC-7 a customer can''t have two main entities');
select _cu_is((_cu_run($$insert into public.customer_contacts (customer_id, name, roles) values (_cu_k('raw'), 'E2E Second', '{spoc}')$$) like 'duplicate key%')::text, 'true', 'AC-7 a customer can''t have two main contacts');
insert into public.customers (id, name, owner_id) values ('00000000-0000-4000-8000-0000000000c2', 'E2E Raw Other', _cu_k('one'));
select _cu_is((_cu_run($$insert into public.customer_contacts (customer_id, name, roles, entity_id) values ('00000000-0000-4000-8000-0000000000c2', 'E2E Sig', '{signatory}', '00000000-0000-4000-8000-0000000000e1')$$) like '%foreign key%')::text,
              'true', 'a signatory can''t belong to another customer''s entity');
select _cu_is((_cu_run($$insert into public.customer_contacts (customer_id, name, roles) values (_cu_k('raw'), 'E2E Sig', '{signatory}')$$) like '%contact_signatory_entity%')::text, 'true', 'a signatory needs an entity');
select _cu_is((_cu_run($$insert into public.customer_contacts (customer_id, name, roles) values (_cu_k('raw'), 'E2E Odd', '{boss}')$$) like '%contact_roles_known%')::text, 'true', 'an unknown role is refused');
-- The state is worked out; the audit log has it all
select _cu_is((select state from public.customer_overview where id = _cu_k('raw')), 'customer', 'with a number the state is customer');
select _cu_is((select state from public.customer_overview where id = '00000000-0000-4000-8000-0000000000c2'), 'provisional', 'without one it is provisional');
select _cu_is((select string_agg(entity, ',' order by entity) from (select distinct entity from public.audit_events where entity in (select rel from cu_rel) and action = 'insert') x),
              'customer_contacts,customer_locations,customers,lead_customers,legal_entities', 'every insert is in the audit log');

rollback;
