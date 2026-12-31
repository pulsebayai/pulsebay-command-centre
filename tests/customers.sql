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

-- ── 2. Winning, linking and duplicates (AC-1 to AC-4, AC-6) ──────────────────────────────
-- A lead, kept as cu.<name>. Mobile and email are its own unless given
create sequence public._cu_n;
create function public._cu_lead(p_n text, p jsonb default '{}') returns void language plpgsql as $$
declare v uuid; n int := nextval('public._cu_n');
begin
  insert into public.leads (contact_name, designation, company, mobile, whatsapp, email, source, owner_id, next_followup, kind, existing_client, location_ids)
  values ('E2E ' || p_n || ' Person', 'Director', coalesce(p ->> 'company', 'E2E ' || p_n || ' Works'), coalesce(p ->> 'mobile', '90000' || lpad(n::text, 5, '0')),
          coalesce(p ->> 'whatsapp', ''), coalesce(p ->> 'email', lower(p_n) || '@cust.example.test'), 'website', _cu_k('one'), public.today_ist() + 1,
          coalesce(p ->> 'kind', 'new'), coalesce(p ->> 'existing_client', ''), array[_cu_k('cua')])
  returning id into v;
  perform set_config('cu.' || lower(p_n), v::text, false);
end $$;
-- What the Won form sends for a new customer
create function public._cu_new(p_name text, p_more jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('name', p_name, 'contact_name', p_name || ' Contact', 'company_type', null, 'location_ids', jsonb_build_array(_cu_k('cua'), _cu_k('cub'))) || p_more $$;
create function public._cu_cust(p_lead text) returns uuid language sql stable security definer as $$ select customer_id from public.lead_customers where lead_id = _cu_k(p_lead) $$;
grant execute on function public._cu_new(text, jsonb), public._cu_cust(text) to authenticated, anon;

select _cu_lead(n) from unnest(array['Win', 'Bad', 'Same', 'Old', 'Diff']) n;
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('win'), 'Closed cabin for 6', _cu_new('E2E Win Customer'))$$), 'ok', 'AC-1 staff win a lead as a new customer');
select _cu_is((select stage || '/' || won_note || '/' || (closed_at is not null)::text || '/' || (next_followup is null)::text from leads where id = _cu_k('win')), 'won/Closed cabin for 6/true/true', 'AC-1 the lead is won, as mark_lead_won does it');
select _cu_is((select concat_ws('/', c.name, c.state, coalesce(c.customer_no, '-'), c.owner_id = _cu_k('one'), c.source_lead_id = _cu_k('win'), array_to_string(c.location_names, '+'), c.legal_name = '', c.trade_name, coalesce(c.company_type, '-'))
                 from customer_overview c where id = _cu_cust('win')),
              'E2E Win Customer/provisional/-/t/t/E2E Cust Alpha+E2E Cust Beta/t/E2E Win Works/-', 'AC-1 one provisional customer: the lead''s owner, both locations, the company as trade name, legal name empty');
select _cu_is((select string_agg(concat_ws('/', name, designation, (mobile = (select mobile from leads where id = _cu_k('win')))::text, email, array_to_string(roles, '+')), ' | ') from customer_contacts where customer_id = _cu_cust('win')),
              'E2E Win Customer Contact/Director/true/win@cust.example.test/spoc', 'AC-1 one main contact, with the lead''s designation, mobile and email');
select _cu_is((select count(*) || '/' || bool_and(is_main) from legal_entities where customer_id = _cu_cust('win')), '1/true', 'AC-1 one legal entity, the main one');
select _cu_is((select how from lead_customers where lead_id = _cu_k('win')), 'won_new', 'AC-1 the lead is linked to it');
select _cu_is((select string_agg(type, ',' order by type) from business_events where record_id = _cu_k('win') or customer_id = _cu_cust('win')), 'CUSTOMER_CREATED,LEAD_WON', 'AC-1 LEAD_WON and CUSTOMER_CREATED are recorded, once each');
select _cu_is((select string_agg(note, ' | ' order by note) from lead_activities where lead_id = _cu_k('win')), 'Customer record created: E2E Win Customer | Won: Closed cabin for 6', 'AC-1 the lead''s history says both');

-- Everything or nothing
create function public._cu_whole(p_lead text) returns text language sql stable as $$
  select concat_ws('/', (select stage from leads where id = _cu_k(p_lead)), (select count(*) from customers), (select count(*) from legal_entities), (select count(*) from customer_contacts),
                        (select count(*) from customer_locations), (select count(*) from lead_customers), (select count(*) from business_events), (select count(*) from lead_activities)) $$;
select set_config('cu.before', _cu_whole('bad'), false);
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('bad'), 'ok', _cu_new('E2E Bad'))$$), 'Say what they signed up for.', 'winning needs what they signed up for');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('bad'), 'Desk', _cu_new(' '))$$), 'Enter the customer''s name.', 'a new customer needs a name');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('bad'), 'Desk', _cu_new('E2E Bad', '{"contact_name":""}'))$$), 'Enter the main contact''s name.', 'and a main contact');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('bad'), 'Desk', _cu_new('E2E Bad', '{"location_ids":[]}'))$$), 'Pick at least one location.', 'and a location');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('bad'), 'Desk', _cu_new('E2E Bad', '{"location_ids":["00000000-0000-4000-8000-000000000999"]}'))$$), 'Unknown location.', 'which exists');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('bad'), 'Desk', _cu_new('E2E Bad', '{"company_type":"club"}'))$$), 'Unknown company type.', 'and a known company type, or none');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('bad'), 'Desk', '{"customer_id":"00000000-0000-4000-8000-000000000999"}')$$), 'Customer not found.', 'an existing customer must exist');
select _cu_is(_cu_whole('bad'), current_setting('cu.before'), 'AC-1 after every refusal the lead is open and nothing was created or logged');

-- AC-2: more business from a customer
select _cu_lead('More', jsonb_build_object('kind', 'expansion', 'existing_client', 'E2E Win Customer'));
select _cu_is(_cu_as('cu-two', $$select link_lead_customer(_cu_k('more'), _cu_cust('win'))$$), 'ok', 'an expansion lead can be linked to its customer');
select set_config('cu.before', (select count(*)::text from customers), false);
-- Postgres logs every refusal, so none may name a customer or a contact (spec 14, Privacy)
select _cu_is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname in ('customer_lock', 'customer_for_lead', 'win_lead', 'create_customer_for_won_lead', 'link_lead_customer', 'undo_won_lead', 'save_customer',
                      'set_customer_owner', 'save_legal_entity', 'set_main_entity', 'save_customer_contact', 'contact_left', 'contact_still_here')
                  and p.prosrc ~ 'perform (refuse|require)\([^;]*\m(c|cur|e)\.(name|mobile|whatsapp|email|legal_name|trade_name|pan|gstin)\M *(\|\||,)'), null, 'no refusal quotes a customer''s or a contact''s details');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('more'), 'Two more cabins', _cu_new('E2E Not wanted'))$$), 'This lead is already for another customer.', 'a linked expansion can''t make another customer');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('more'), 'Two more cabins', '{}')$$), 'ok', 'AC-2 winning a linked expansion asks nothing about the customer');
select _cu_is((select count(*)::text from customers) || '/' || (select how from lead_customers where lead_id = _cu_k('more')) || '/' || (_cu_cust('more') = _cu_cust('win'))::text, current_setting('cu.before') || '/expansion/true', 'AC-2 no customer is added, and the lead is on the existing one');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('same'), 'Meeting room pack', jsonb_build_object('customer_id', _cu_cust('win')))$$), 'ok', 'a new enquiry can be won for an existing customer');
select _cu_is((select how from lead_customers where lead_id = _cu_k('same')), 'won_existing', 'and is linked as such');
select _cu_is(_cu_as('cu-two', $$select link_lead_customer(_cu_k('bad'), _cu_cust('win'))$$), 'Only an "existing client wants more" lead can be linked here.', 'a new enquiry isn''t linked before it is won');
select _cu_is(_cu_as('cu-two', $$select link_lead_customer(_cu_k('more'), _cu_k('raw'))$$), 'customer_link_won', 'a won lead stays with its customer');

-- AC-3: already a customer?
create function public._cu_match(p_who text, p_args text) returns text language plpgsql as $$
declare r text;
begin
  perform _as(p_who || '@example.test', 'aal2'); set local role authenticated;
  execute format('select string_agg(name || '': '' || matched_on, '' | '' order by name) from find_duplicate_customers(%s)', p_args) into r;
  reset role; perform set_config('request.jwt.claims', '', false);
  return r;
end $$;
update customer_contacts set mobile = '+91 91111 00001', whatsapp = '91111 00002', email = 'win@cust.example.test' where customer_id = _cu_cust('win');
update legal_entities set legal_name = 'E2E Winner Holdings Private Limited', pan = 'ZZZZZ0000Z', gstin = '34ZZZZZ0000Z1Z5', registration_no = 'U00000PY2099PTC000000' where customer_id = _cu_cust('win');
select _cu_is(_cu_match('cu-two', $$p_mobile => '09111100001'$$), 'E2E Win Customer: mobile', 'AC-3 the same mobile in another format matches');
select _cu_is(_cu_match('cu-two', $$p_mobile => '9111100002'$$), 'E2E Win Customer: mobile', 'AC-3 so does their WhatsApp number');
select _cu_is(_cu_match('cu-two', $$p_email => 'WIN@cust.example.test '$$), 'E2E Win Customer: email', 'AC-3 the email matches regardless of capitals');
select _cu_is(_cu_match('cu-two', $$p_companies => array['e2e win customer pvt ltd']$$), 'E2E Win Customer: company', 'AC-3 the customer name matches');
select _cu_is(_cu_match('cu-two', $$p_companies => array['', 'E2E WINNER HOLDINGS']$$), 'E2E Win Customer: company', 'AC-3 the legal name matches');
select _cu_is(_cu_match('cu-two', $$p_companies => array['E2E Win Works LLP']$$), 'E2E Win Customer: company', 'AC-3 the trade name matches');
select _cu_is(_cu_match('cu-two', $$p_pan => 'ZZZZZ0000Z', p_gstin => '34ZZZZZ0000Z1Z5', p_registration_no => 'U00000PY2099PTC000000'$$), 'E2E Win Customer: PAN, GSTIN, registration number', 'AC-3 tax and registration numbers match');
select _cu_is(_cu_match('cu-two', $$p_mobile => '9111100003', p_email => 'other@cust.example.test', p_companies => array['E2E Winners', 'co'], p_pan => 'ZZZZZ0001Z'$$), null, 'AC-3 a different mobile, email, name and PAN match nobody');
select _cu_is(_cu_match('cu-two', format('p_email => ''win@cust.example.test'', p_exclude => %L::uuid', _cu_cust('win'))), null, 'a customer isn''t a duplicate of itself');
select _cu_is(_cu_match('cu-lord', $$p_email => 'win@cust.example.test'$$), null, 'AC-11 a landlord gets no match');
select _cu_lead('Twin', jsonb_build_object('email', 'win@cust.example.test'));
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('twin'), 'Cabin', _cu_new('E2E Twin Customer'))$$), 'customer_duplicate', 'AC-3 creating a customer who matches is refused');
select _cu_is((select stage from leads where id = _cu_k('twin')), 'new', 'and the lead stays open');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('bad'), 'Desk', _cu_new('E2E Win Customer'))$$), 'customer_duplicate', 'AC-3 the name typed in the form is checked too');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('twin'), 'Cabin', _cu_new('E2E Twin Customer'), true)$$), 'ok', 'AC-3 after ticking "a different customer" it goes through');
select _cu_is((select (count(*) = 2)::text from find_duplicate_customers(p_email => 'win@cust.example.test')), 'false', 'without a signed-in user the check returns nothing');
-- Near misses: a contact who left, a closed customer
update customer_contacts set left_on = today_ist() where customer_id = _cu_cust('twin');
select _cu_is(_cu_match('cu-two', $$p_email => 'win@cust.example.test'$$), 'E2E Win Customer: email', 'AC-3 a contact who has left doesn''t match');
update customer_contacts set left_on = null where customer_id = _cu_cust('twin');
update customers set closed_at = now(), closed_by = _cu_k('one'), closed_reason = 'E2E closed' where id = _cu_cust('twin');
select _cu_is(_cu_match('cu-two', $$p_email => 'win@cust.example.test'$$), 'E2E Win Customer: email', 'AC-3 a closed customer doesn''t match');
select _cu_is(_cu_as('cu-two', $$select win_lead(_cu_k('bad'), 'Desk', jsonb_build_object('customer_id', _cu_cust('twin')))$$), 'customer_closed', 'a closed customer can''t be picked');

-- AC-4 (one session; the race is in customers-race.sh)
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('win'), 'Again', _cu_new('E2E Again'), true)$$), 'lead_already_won', 'AC-4 a won lead can''t be won again');
update leads set stage = 'lost', lost_reason = 'no_response', next_followup = null where id = _cu_k('diff');
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('diff'), 'Again', _cu_new('E2E Again'), true)$$), 'Only an open lead can be won.', 'nor a lost one');

-- AC-6: won in release 1a, so no customer
select _cu_is(_cu_as('cu-one', $$select mark_lead_won(_cu_k('old'), 'Won in 1a')$$), 'ok', 'T2 mark_lead_won still works, and makes no customer');
select _cu_is(coalesce(_cu_cust('old')::text, 'none'), 'none', 'such a lead has no customer');
select _cu_is(_cu_as('cu-one', $$select create_customer_for_won_lead(_cu_k('bad'), _cu_new('E2E Too early'))$$), 'Only a won lead can get a customer record.', 'AC-6 not for an open lead');
select _cu_is(_cu_as('cu-one', $$select create_customer_for_won_lead(_cu_k('old'), _cu_new('E2E Old Customer'))$$), 'ok', 'AC-6 it gets a customer record through the same form');
select _cu_is((select c.name || '/' || x.how || '/' || l.won_note from lead_customers x join customers c on c.id = x.customer_id join leads l on l.id = x.lead_id where x.lead_id = _cu_k('old')), 'E2E Old Customer/won_new/Won in 1a', 'AC-6 and the win itself is unchanged');
select _cu_is(_cu_as('cu-one', $$select create_customer_for_won_lead(_cu_k('old'), _cu_new('E2E Old Twice'), true)$$), 'lead_has_customer', 'AC-6 only once');

-- ── 3. Undoing a win, and the lead functions (AC-5, AC-13) ───────────────────────────────
-- Anyone on the team may undo, with a reason (Sankar, 2026-12-29)
select _cu_lead(n) from unnest(array['Undo', 'Exist', 'Num', 'Busy', 'Busy2', 'Again']) n;
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('undo'), 'Cabin for 4', _cu_new('E2E Undo Customer', '{"company_type":"llp"}'))$$), 'ok', 'a lead to undo');
select set_config('cu.undoc', _cu_cust('undo')::text, false);
-- An accepted proposal on it, which must not change
insert into public.proposals (lead_id, created_by) values (_cu_k('undo'), _cu_k('one'));
insert into public.proposal_versions (proposal_id, version_no, created_by, frozen_at, sent_at, sent_by, sent_on, valid_until, followup_days, outcome, outcome_at, outcome_by, outcome_note)
select id, 1, _cu_k('one'), now(), now(), _cu_k('one'), today_ist(), today_ist() + 30, '{2,5}', 'accepted', now(), _cu_k('one'), 'E2E yes' from public.proposals where lead_id = _cu_k('undo');
create temp table cu_prop as select to_jsonb(v) as j from public.proposal_versions v join public.proposals p on p.id = v.proposal_id where p.lead_id = _cu_k('undo');

select _cu_is(_cu_as('cu-two', $$select undo_won_lead(_cu_k('undo'), ' ', today_ist() + 2)$$), 'Give a reason for the change.', 'AC-5 undoing needs a reason');
select _cu_is(_cu_as('cu-two', $$select undo_won_lead(_cu_k('undo'), 'Backed out', null)$$), 'Set the next follow-up date.', 'AC-5 and a follow-up date');
select _cu_is(_cu_as('cu-two', $$select undo_won_lead(_cu_k('undo'), 'Backed out', today_ist() - 1)$$), 'Set the next follow-up date.', 'AC-5 which isn''t in the past');
select _cu_is(_cu_as('cu-two', $$select undo_won_lead(_cu_k('exist'), 'Backed out', today_ist())$$), 'Only a won lead can be undone.', 'AC-5 only a won lead');
select _cu_is(_cu_as('cu-two', $$select undo_won_lead(_cu_k('undo'), 'Client backed out before starting', today_ist() + 2)$$), 'ok', 'AC-5 any staff member can undo a win');
select _cu_is((select concat_ws('/', stage, next_followup = today_ist() + 2, closed_at is null, won_note = '') from leads where id = _cu_k('undo')), 'in_discussion/t/t/t', 'AC-5 the lead is In discussion with its follow-up');
select _cu_is((select concat_ws('/', state, closed_reason, closed_by = _cu_k('two')) from customer_overview where id = _cu_k('undoc')), 'closed/Client backed out before starting/t', 'AC-5 the customer it created is closed with the reason');
select _cu_is(coalesce(_cu_cust('undo')::text, 'none'), 'none', 'AC-5 the lead has no customer now');
select _cu_is((select note from lead_activities where lead_id = _cu_k('undo') and note like 'Win undone%'), 'Win undone: Client backed out before starting', 'AC-5 the lead''s history says so');
select _cu_is((select string_agg(type, ',' order by type) from business_events where (record_id = _cu_k('undo') or customer_id = _cu_k('undoc')) and type in ('LEAD_WIN_UNDONE', 'CUSTOMER_CLOSED')), 'CUSTOMER_CLOSED,LEAD_WIN_UNDONE', 'AC-5 both are recorded');
select _cu_is((select reason from audit_events where entity = 'customers' and entity_id = _cu_k('undoc')::text and action = 'update' order by id desc limit 1), 'Client backed out before starting', 'AC-5 the audit log has the reason');
select _cu_is((select (j = (select to_jsonb(v) from public.proposal_versions v join public.proposals p on p.id = v.proposal_id where p.lead_id = _cu_k('undo')))::text from cu_prop), 'true', 'AC-5 the accepted proposal is unchanged');

-- Winning again: the same record, with what staff save
update legal_entities set legal_name = 'E2E Undo Legal LLP' where customer_id = _cu_k('undoc');
insert into customer_contacts (customer_id, name, roles) values (_cu_k('undoc'), 'E2E Undo Finance', '{finance}');
select set_config('cu.before', (select count(*)::text from customers), false);
-- Meanwhile another lead made the same customer
select _cu_lead('Rival', jsonb_build_object('email', 'undo@cust.example.test'));
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('rival'), 'Cabin', _cu_new('E2E Undo Customer'))$$), 'ok', 'a closed customer is no duplicate for another lead');
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('undo'), 'Cabin for 5', _cu_new('E2E Undo Customer'))$$), 'customer_duplicate', 'AC-5 reopening runs the duplicate check again');
select _cu_is((select state from customer_overview where id = _cu_k('undoc')) || '/' || (select stage from leads where id = _cu_k('undo')), 'closed/in_discussion', 'AC-5 and changes nothing when refused');
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('undo'), 'Cabin for 5', _cu_new('E2E Undo Renamed', jsonb_build_object('contact_name', 'E2E New Lead Person', 'company_type', 'llp', 'location_ids', jsonb_build_array(_cu_k('cuc')))), true)$$), 'ok', 'AC-5 ticked, it reopens');
select _cu_is((_cu_cust('undo') = _cu_k('undoc'))::text || '/' || ((select count(*) from customers) - current_setting('cu.before')::int), 'true/1', 'AC-5 it is the same record: the only new customer is the rival''s');
select _cu_is((select concat_ws('/', state, name, array_to_string(location_names, '+'), legal_name, company_type, contact_name, closed_reason is null) from customer_overview where id = _cu_k('undoc')),
              'provisional/E2E Undo Renamed/E2E Cust Gamma/E2E Undo Legal LLP/llp/E2E New Lead Person/t', 'AC-5 with the saved locations, name and contact, and the details typed earlier');
select _cu_is((select count(*)::text from customer_contacts where customer_id = _cu_k('undoc')), '2', 'AC-5 the other contact is still there');
select _cu_is((select count(*)::text from business_events where customer_id = _cu_k('undoc') and type = 'CUSTOMER_REOPENED'), '1', 'AC-5 CUSTOMER_REOPENED is recorded');
select _cu_is(_cu_as('cu-one', $$select undo_won_lead(_cu_k('undo'), 'Backed out again', today_ist())$$), 'ok', 'it can be undone again');
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('undo'), 'Cabin', jsonb_build_object('customer_id', _cu_cust('rival')))$$), 'ok', 'AC-5 or won for the matching customer');
select _cu_is((select state from customer_overview where id = _cu_k('undoc')), 'closed', 'AC-5 which leaves the first record closed');
-- A type that no longer fits the numbers already saved
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('again'), 'Cabin', _cu_new('E2E Again Customer', '{"company_type":"llp"}'))$$), 'ok', 'another lead won');
update legal_entities set registration_no = 'ZZZ-0000' where customer_id = _cu_cust('again');
select _cu_is(_cu_as('cu-one', $$select undo_won_lead(_cu_k('again'), 'Mistake', today_ist())$$), 'ok', 'undone');
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('again'), 'Cabin', _cu_new('E2E Again Customer', '{"company_type":"to_be_registered"}'))$$), 'company_type_has_numbers', 'reopening with another company type is refused when numbers are saved');
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('again'), 'Cabin', _cu_new('E2E Again Customer', '{"company_type":"llp"}'))$$), 'ok', 'and fine with the same one');

-- The other links
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('exist'), 'Desk', jsonb_build_object('customer_id', _cu_cust('win')))$$), 'ok', 'a win for an existing customer');
select _cu_is(_cu_as('cu-one', $$select undo_won_lead(_cu_k('exist'), 'Mistake', today_ist())$$), 'ok', 'AC-5 can be undone too');
select _cu_is(coalesce(_cu_cust('exist')::text, 'none') || '/' || (select state from customer_overview where id = _cu_cust('win')), 'none/provisional', 'AC-5 the link goes and the customer stays open');
select _cu_is(_cu_as('cu-one', $$select undo_won_lead(_cu_k('more'), 'Mistake', today_ist())$$), 'ok', 'AC-5 an expansion win can be undone');
select _cu_is((_cu_cust('more') = _cu_cust('win'))::text, 'true', 'AC-5 and the lead stays with its customer');
select _cu_is(_cu_as('cu-one', $$select mark_lead_won(_cu_k('exist'), 'Won in 1a')$$) || _cu_as('cu-one', $$select undo_won_lead(_cu_k('exist'), 'Mistake', today_ist())$$), 'okok', 'AC-5 a lead won in 1a, with no customer, can be undone');
-- Refusals
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('num'), 'Cabin', _cu_new('E2E Num Customer'))$$) || _cu_as('cu-one', $$select win_lead(_cu_k('busy'), 'Cabin', _cu_new('E2E Busy Customer'))$$)
              || _cu_as('cu-one', $$select win_lead(_cu_k('busy2'), 'Cabin', jsonb_build_object('customer_id', _cu_cust('busy')))$$), 'okokok', 'three more wins');
update customers set customer_no = 'PBC-00077' where id = _cu_cust('num');
select set_config('cu.before', _cu_whole('num') || _cu_whole('busy'), false);
select _cu_is(_cu_as('cu-one', $$select undo_won_lead(_cu_k('num'), 'Mistake', today_ist())$$), 'customer_has_number', 'AC-5 not once the customer has its number');
select _cu_is(_cu_as('cu-one', $$select undo_won_lead(_cu_k('busy'), 'Mistake', today_ist())$$), 'customer_has_other_leads', 'AC-5 nor while the customer has another lead');
select _cu_is(_cu_whole('num') || _cu_whole('busy'), current_setting('cu.before'), 'AC-5 both leave everything as it was');

-- create_lead and update_lead (AC-13)
create function public._cu_form(p_n text, p jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('contact_name', 'E2E ' || p_n, 'email', lower(p_n) || '@form.example.test', 'source', 'website', 'next_followup', public.today_ist() + 1) || p $$;
create function public._cu_id(p_n text) returns uuid language sql stable security definer as $$ select id from public.leads where email = lower(p_n) || '@form.example.test' $$;
grant execute on function public._cu_form(text, jsonb), public._cu_id(text) to authenticated, anon;
select _cu_is(_cu_as('cu-one', $$select create_lead(_cu_form('Plain'))$$), 'ok', 'AC-13 a lead without customer_id is added as before');
select _cu_is(coalesce(_cu_cust('x')::text, 'none') || (select count(*) from lead_customers where lead_id = _cu_id('plain')), 'none0', 'AC-13 with no customer');
select _cu_is(_cu_as('cu-one', $$select create_lead(_cu_form('Dup', '{"mobile":"9111100001"}'))$$), 'customer_duplicate', 'AC-3 adding a lead for someone who is a customer is refused until checked');
select _cu_is(_cu_as('cu-one', $$select create_lead(_cu_form('Dup', '{"mobile":"9111100001"}'), true)$$), 'ok', 'AC-3 and goes through when ticked');
select _cu_is(_cu_as('cu-one', $$select create_lead(_cu_form('Exp', jsonb_build_object('kind', 'expansion', 'mobile', '9111100001', 'customer_id', _cu_cust('win'))), true)$$), 'ok', 'FR-3 an expansion lead with its customer picked');
select _cu_is((select l.existing_client || '/' || x.how || '/' || (x.customer_id = _cu_cust('win')) from leads l join lead_customers x on x.lead_id = l.id where l.id = _cu_id('exp')), 'E2E Win Customer/expansion/true', 'FR-3 it is linked and carries the customer''s name');
select _cu_is(_cu_as('cu-one', $$select create_lead(_cu_form('Own', jsonb_build_object('kind', 'expansion', 'email', 'finance@own.example.test', 'company', 'E2E Num Customer', 'customer_id', _cu_cust('num'))))$$), 'ok', 'FR-3 the picked customer itself is no duplicate');
select _cu_is(_cu_as('cu-one', $$select create_lead(_cu_form('Odd', jsonb_build_object('customer_id', _cu_cust('win'))), true)$$), 'Only an "existing client wants more" lead can be linked here.', 'a new enquiry can''t name a customer');
select _cu_is(_cu_as('cu-one', $$select create_lead(_cu_form('Shut', jsonb_build_object('kind', 'expansion', 'customer_id', _cu_k('undoc'))), true)$$), 'customer_closed', 'nor an expansion a closed one');
select _cu_is(_cu_as('cu-one', $$select create_lead(_cu_form('Typed', '{"kind":"expansion","existing_client":"E2E Not here yet"}'))$$), 'ok', 'FR-3 a client who isn''t here yet can be typed in');
select _cu_is(_cu_as('cu-one', $$select update_lead(_cu_id('typed'), _cu_form('Typed', jsonb_build_object('kind', 'expansion', 'customer_id', _cu_cust('num'))))$$), 'ok', 'FR-3 and picked later');
select _cu_is((select customer_id::text from lead_customers where lead_id = _cu_id('typed')), _cu_cust('num')::text, 'FR-3 which links it');
select _cu_is(_cu_as('cu-one', $$select update_lead(_cu_id('typed'), _cu_form('Typed', '{"kind":"expansion","existing_client":"E2E Num Customer","notes":"E2E changed"}'))$$), 'ok', 'AC-13 a payload without customer_id');
select _cu_is((select count(*)::text from lead_customers where lead_id = _cu_id('typed')), '1', 'AC-13 leaves the link alone');
select _cu_is(_cu_as('cu-one', $$select update_lead(_cu_id('typed'), _cu_form('Typed', '{"kind":"expansion","existing_client":"E2E Someone else","customer_id":null}'))$$), 'ok', 'an empty customer_id');
select _cu_is((select count(*)::text from lead_customers where lead_id = _cu_id('typed')), '0', 'removes it');
select _cu_is(_cu_as('cu-one', $$select update_lead(_cu_id('exp'), _cu_form('Exp', '{"mobile":"9111100001"}'))$$), 'ok', 'AC-13 changing a lead to New enquiry');
select _cu_is((select count(*) from lead_customers where lead_id = _cu_id('exp')) || '/' || (select note from lead_activities where lead_id = _cu_id('exp') and note like 'No longer%'), '0/No longer linked to customer: E2E Win Customer', 'AC-13 removes the link, with a note');
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('more'), 'More cabins', '{}')$$), 'ok', 'the expansion lead is won again');
select _cu_is(_cu_as('cu-one', $$select update_lead(_cu_k('more'), _cu_form('More'))$$), 'ok', 'AC-13 changing a won lead to New enquiry');
select _cu_is((_cu_cust('more') = _cu_cust('win'))::text, 'true', 'AC-13 keeps its customer');
select _cu_is(_cu_as('cu-one', $$select update_lead(_cu_k('more'), _cu_form('More', jsonb_build_object('kind', 'expansion', 'customer_id', _cu_cust('num'))))$$), 'customer_link_won', 'AC-13 and it can''t be moved to another');

-- ── 4. The customer's details, entities and contacts (AC-7 to AC-11) ─────────────────────
select _cu_lead('Main');
select _cu_is(_cu_as('cu-one', $$select win_lead(_cu_k('main'), 'Cabin', _cu_new('E2E Main Customer'))$$), 'ok', 'a customer to work on');
select set_config('cu.m', _cu_cust('main')::text, false);
select set_config('cu.me', (select id::text from legal_entities where customer_id = _cu_k('m')), false);
select set_config('cu.p1', (select id::text from customer_contacts where customer_id = _cu_k('m')), false);

-- Name, locations, owner
select _cu_is(_cu_as('cu-one', $$select save_customer(_cu_k('m'), jsonb_build_object('name', ' E2E Main Renamed ', 'location_ids', jsonb_build_array(_cu_k('cub'), _cu_k('cuc'))))$$), 'ok', 'staff change a customer''s name and locations');
select _cu_is((select name || '/' || array_to_string(location_names, '+') from customer_overview where id = _cu_k('m')), 'E2E Main Renamed/E2E Cust Beta+E2E Cust Gamma', 'both are saved');
select _cu_is(_cu_as('cu-one', $$select save_customer(_cu_k('m'), '{"name":"E2E Main Renamed","location_ids":[]}')$$), 'Pick at least one location.', 'AC-7 a customer keeps at least one location');
select _cu_is(_cu_as('cu-one', $$select save_customer(_cu_k('m'), jsonb_build_object('name', 'x', 'location_ids', jsonb_build_array(_cu_k('cub'))))$$), 'Enter the customer''s name.', 'and a name');
select _cu_is(_cu_as('cu-one', $$select set_customer_owner(_cu_k('m'), _cu_k('two'), 'E2E handover')$$), 'ok', 'staff change the owner');
select _cu_is((select owner_name from customer_overview where id = _cu_k('m')) || '/' || (select reason from audit_events where entity = 'customers' and entity_id = _cu_k('m')::text order by id desc limit 1), 'E2E Cust Two/E2E handover', 'with the reason in the audit log');
select _cu_is(_cu_as('cu-one', $$select set_customer_owner(_cu_k('m'), _cu_k('lord'), 'E2E')$$), 'Pick an owner from the Pulsebay team.', 'a landlord can''t own a customer');
select _cu_is(_cu_as('cu-one', $$select set_customer_owner(_cu_k('m'), _cu_k('off'), 'E2E')$$), 'Pick an owner from the Pulsebay team.', 'nor can a disabled user');

-- AC-9: number formats, for the main entity
create function public._cu_ent(p jsonb, p_reason text default null) returns text language sql as $$
  select _cu_as('cu-one', format('select save_legal_entity(%L, %L, %L, %L)', _cu_k('me'), _cu_k('m'), p, p_reason)) $$;
create function public._cu_reg(p_type text, p_no text) returns text language sql as $$ select _cu_ent(jsonb_build_object('company_type', p_type, 'registration_no', p_no), 'E2E format') $$;
select _cu_is(_cu_reg('private_limited', ' u00000py2099ptc000001 '), 'ok', 'AC-9 a CIN, typed in small letters');
select _cu_is((select registration_no from legal_entities where id = _cu_k('me')), 'U00000PY2099PTC000001', 'AC-9 is kept in capitals');
select _cu_is((select string_agg(distinct _cu_reg('private_limited', n), '|') from unnest(array['U00000PY2099PTC00001', 'X00000PY2099PTC000001', 'U0000APY2099PTC000001', 'ZZZ-0000']) n), 'registration_no_format', 'AC-9 a CIN that is short, starts with another letter, has a letter among its digits, or is an LLPIN');
select _cu_is(_cu_reg('public_limited', 'L00000PY2099PLC000001') || _cu_reg('opc', 'U00000PY2099OPC000001'), 'okok', 'AC-9 a public company and a one-person company have a CIN too');
select _cu_is(_cu_reg('llp', 'zzz-0001'), 'ok', 'AC-9 an LLPIN');
select _cu_is((select string_agg(distinct _cu_reg('llp', n), '|') from unnest(array['ZZZ-001', 'ZZ-0001', 'ZZZ0001', 'U00000PY2099PTC000001']) n), 'registration_no_format', 'AC-9 an LLPIN that is short, has two letters, no dash, or is a CIN');
select _cu_is(_cu_reg('partnership', 'E2E/12/2099') || _cu_reg('partnership', null), 'okok', 'AC-9 a firm''s number is free text, and optional');
select _cu_is(_cu_ent('{"registration_no":"U00000PY2099PTC000001"}'), 'company_type_needed', 'AC-9 a registration number needs a company type');
select _cu_is(_cu_ent('{"company_type":"private_limited","pan":"zzzzz0001z","gstin":"34zzzzz0001z1z5","udyam":"udyam-py-00-0000001"}'), 'ok', 'AC-9 a PAN, a GSTIN that contains it, and an Udyam number');
select _cu_is((select string_agg(distinct _cu_ent(jsonb_build_object('company_type', 'private_limited', 'pan', n), 'E2E'), '|') from unnest(array['ZZZZZ0001', 'ZZZZ00001Z', '00000ZZZZZ']) n), 'pan_format', 'AC-9 a PAN that is short or has letters and digits in the wrong places');
select _cu_is((select string_agg(distinct _cu_ent(jsonb_build_object('company_type', 'private_limited', 'pan', 'ZZZZZ0001Z', 'gstin', n), 'E2E'), '|') from unnest(array['34ZZZZZ0001Z1Z', 'AAZZZZZ0001Z1Z5', '34ZZZZZ0001Z1A5']) n), 'gstin_format', 'AC-9 a GSTIN that is short, has no state number, or has no Z');
select _cu_is(_cu_ent('{"company_type":"private_limited","pan":"ZZZZZ0001Z","gstin":"34ZZZZZ0002Z1Z5"}', 'E2E'), 'gstin_other_pan', 'AC-9 a GSTIN that contains another PAN');
select _cu_is((select string_agg(distinct _cu_ent(jsonb_build_object('company_type', 'private_limited', 'udyam', n), 'E2E'), '|') from unnest(array['UDYAM-PY-00-000001', 'PY-00-0000001']) n), 'udyam_format', 'AC-9 an Udyam number that is short or has no prefix');
select _cu_is(_cu_ent('{"company_type":"proprietorship","pan":"ZZZZZ0001Z"}', 'E2E'), 'pan_is_personal', 'AC-9 a proprietor''s PAN is refused');
select _cu_is((select string_agg(distinct _cu_ent(jsonb_build_object('company_type', 'to_be_registered', 'intended_form', 'llp', 'proposed_name', 'E2E Soon LLP') || x, 'E2E'), '|')
                 from unnest(array['{"registration_no":"ZZZ-0001"}', '{"pan":"ZZZZZ0001Z"}', '{"gstin":"34ZZZZZ0001Z1Z5"}']::jsonb[]) x), 'numbers_after_registration', 'AC-9 a company to be registered has none of the three numbers');
select _cu_is(_cu_ent('{"company_type":"to_be_registered","proposed_name":"E2E Soon LLP"}', 'E2E'), 'Pick what it will be registered as.', 'it says what it will be');
select _cu_is(_cu_ent('{"company_type":"to_be_registered","intended_form":"to_be_registered"}', 'E2E'), 'Pick what it will be registered as.', 'which is a real form');
select _cu_is(_cu_ent('{"company_type":"to_be_registered","intended_form":"llp","proposed_name":"E2E Soon LLP"}', 'E2E not registered after all'), 'ok', 'a company to be registered, with its form and proposed name');
select _cu_is(_cu_ent('{"company_type":"llp","legal_name":"E2E Soon LLP","registration_no":"ZZZ-0009","pan":"ZZZZZ0009Z"}'), 'ok', 'once registered it takes its real type and numbers, no reason needed');
select _cu_is((select concat_ws('/', customer_id = _cu_k('m'), company_type, intended_form is null, proposed_name = '') from legal_entities where id = _cu_k('me')), 't/llp/t/t', 'the same customer and entity');

-- AC-10: changing what is filled in needs a reason
select set_config('cu.full', '{"company_type":"llp","legal_name":"E2E Soon LLP","registration_no":"ZZZ-0009","pan":"ZZZZZ0009Z","gstin":"34ZZZZZ0009Z1Z5","trade_name":"E2E Soon"}', false);
select _cu_is(_cu_ent(current_setting('cu.full')::jsonb), 'ok', 'AC-10 filling in an empty field needs no reason');
select _cu_is(_cu_ent(current_setting('cu.full')::jsonb || '{"trade_name":"E2E Sooner","registered_address":"1 E2E Street"}'), 'ok', 'AC-10 nor does another field');
select _cu_is((select string_agg(k || ': ' || _cu_ent(current_setting('cu.full')::jsonb || jsonb_build_object(k, v)), ' | ' order by k)
                 from (values ('legal_name', 'E2E Other LLP'), ('registration_no', 'ZZZ-0010'), ('gstin', '33ZZZZZ0009Z1Z5'), ('legal_name', '')) x(k, v)),
              'gstin: reason_needed | legal_name: reason_needed | legal_name: reason_needed | registration_no: reason_needed', 'AC-10 changing or clearing a legal name, registration number or GSTIN needs one');
select _cu_is(_cu_ent(current_setting('cu.full')::jsonb || '{"pan":"ZZZZZ0010Z","gstin":"34ZZZZZ0010Z1Z5"}'), 'reason_needed', 'AC-10 so does a PAN');
select _cu_is(_cu_ent(current_setting('cu.full')::jsonb || '{"legal_name":"E2E Other LLP"}', 'E2E name changed at the registrar'), 'ok', 'AC-10 with a reason it is saved');
select _cu_is((select concat_ws('/', before ->> 'legal_name', after ->> 'legal_name', reason) from audit_events where entity = 'legal_entities' and entity_id = _cu_k('me')::text order by id desc limit 1),
              'E2E Soon LLP/E2E Other LLP/E2E name changed at the registrar', 'AC-10 the audit log has before, after and reason');

-- The same number on another customer (FR-2), and more than one entity
select _cu_is(_cu_as('cu-one', $$select save_legal_entity(null, _cu_cust('win'), '{"company_type":"llp","legal_name":"E2E Copy","pan":"ZZZZZ0009Z"}', null)$$), 'customer_duplicate', 'AC-3 a PAN that another customer has is refused until checked');
select _cu_is(_cu_as('cu-one', $$select save_legal_entity(null, _cu_cust('win'), '{"company_type":"llp","legal_name":"E2E Copy","pan":"ZZZZZ0009Z"}', null, true)$$), 'ok', 'AC-3 and saved when ticked');
select _cu_is(_cu_as('cu-one', $$select save_legal_entity(null, _cu_k('m'), '{"legal_name":"E2E Second LLP","company_type":"llp"}', null)$$), 'ok', 'a second entity');
select set_config('cu.e2', (select id::text from legal_entities where legal_name = 'E2E Second LLP'), false);
select _cu_is((select string_agg(legal_name || ':' || is_main, ',' order by legal_name) from legal_entities where customer_id = _cu_k('m')), 'E2E Other LLP:true,E2E Second LLP:false', 'AC-7 the first stays the main one');
select _cu_is(_cu_as('cu-one', $$select set_main_entity(_cu_k('e2'))$$), 'ok', 'the other can be made the main one');
select _cu_is((select string_agg(legal_name || ':' || is_main, ',' order by legal_name) from legal_entities where customer_id = _cu_k('m')), 'E2E Other LLP:false,E2E Second LLP:true', 'AC-7 always exactly one');
select _cu_is(_cu_as('cu-one', $$select save_legal_entity(_cu_k('e2'), _cu_cust('win'), '{"legal_name":"E2E Moved"}', 'E2E')$$), 'Legal entity not found.', 'an entity can''t be saved under another customer');

-- Contacts (AC-7, AC-8)
create function public._cu_con(p_id uuid, p jsonb) returns text language sql as $$
  select _cu_as('cu-one', format('select save_customer_contact(%L, %L, %L)', p_id, _cu_k('m'), p)) $$;
create function public._cu_who() returns text language sql stable as $$
  select string_agg(name || ':' || coalesce(nullif(array_to_string(roles, '+'), ''), '-') || case when left_on is not null then ':left' else '' end, ', ' order by name) from customer_contacts where customer_id = _cu_k('m') $$;
select _cu_is(_cu_con(null, '{"name":"E2E B Finance","roles":["finance","hr","finance"],"mobile":"98765 00001","email":" B@cust.example.test "}'), 'ok', 'a contact with two roles');
select set_config('cu.p2', (select id::text from customer_contacts where name = 'E2E B Finance'), false);
select _cu_is((select array_to_string(roles, '+') || '/' || email from customer_contacts where id = _cu_k('p2')), 'finance+hr/b@cust.example.test', 'each role once');
select _cu_is(_cu_con(null, '{"name":" ","roles":["hr"]}') || ' | ' || _cu_con(null, '{"name":"E2E C","roles":[]}') || ' | ' || _cu_con(null, '{"name":"E2E C","roles":["boss"]}'), 'Enter the contact''s name. | Pick at least one role. | Unknown role.', 'a contact needs a name and a known role');
select _cu_is(_cu_con(null, '{"name":"E2E C","roles":["hr"],"mobile":"123"}'), 'The mobile number should have 10 digits (or include the country code).', 'a short mobile is refused');
select _cu_is(_cu_con(null, '{"name":"E2E C","roles":["hr"],"email":"nope"}'), 'Enter a valid email or leave it blank.', 'so is a wrong email');
select _cu_is(_cu_con(null, '{"name":"E2E C","roles":["signatory"]}'), 'Pick which company they sign for.', 'a signatory needs a company');
select _cu_is(_cu_con(null, jsonb_build_object('name', 'E2E C', 'roles', '["signatory"]'::jsonb, 'entity_id', (select id from legal_entities where customer_id = _cu_cust('win') limit 1))), 'Pick which company they sign for.', 'one of this customer''s');
select _cu_is(_cu_con(null, jsonb_build_object('name', 'E2E C Signs', 'roles', '["signatory"]'::jsonb, 'entity_id', _cu_k('e2'))), 'ok', 'an authorised signatory');
select set_config('cu.p3', (select id::text from customer_contacts where name = 'E2E C Signs'), false);
select _cu_is((select count(*)::text from business_events where customer_id = _cu_k('m') and type = 'SIGNATORY_ADDED'), '1', 'SIGNATORY_ADDED is recorded');
select _cu_is(_cu_con(_cu_k('p1'), '{"name":"E2E A Main","roles":["communications"]}'), 'main_contact_needed', 'AC-7 the main contact''s role can''t just be taken away');
select _cu_is(_cu_con(_cu_k('p1'), '{"name":"E2E A Main","roles":["spoc","communications"]}'), 'ok', 'the main contact, renamed');
select _cu_is(_cu_con(_cu_k('p2'), '{"name":"E2E B Finance","roles":["spoc","finance"]}'), 'ok', 'giving the role to someone else');
select _cu_is(_cu_who(), 'E2E A Main:communications, E2E B Finance:spoc+finance, E2E C Signs:signatory', 'AC-7 moves it');
create function public._cu_leave(p_id uuid, p_on date, p_new uuid default null) returns text language sql as $$ select _cu_as('cu-one', format('select contact_left(%L, %L, %L, %L)', p_id, p_on, 'E2E moved on', p_new)) $$;
select _cu_is(_cu_leave(_cu_k('p1'), public.today_ist() + 1) || ' | ' || _cu_leave(_cu_k('p1'), null), 'The date can be today or earlier. | Enter the date they left.', 'AC-8 a date in the future, or none, is refused');
select _cu_is(_cu_leave(_cu_k('p2'), public.today_ist()), 'main_contact_needed', 'AC-7 a main contact who leaves needs a successor');
select _cu_is(_cu_leave(_cu_k('p2'), public.today_ist(), _cu_k('p2')), 'main_contact_needed', 'AC-7 who isn''t the same person');
select _cu_is(_cu_leave(_cu_k('p1'), public.today_ist() - 3), 'ok', 'AC-8 another contact can just leave');
select _cu_is(_cu_leave(_cu_k('p2'), public.today_ist(), _cu_k('p1')), 'main_contact_needed', 'AC-8 someone who left can''t be the successor');
select _cu_is(_cu_leave(_cu_k('p2'), public.today_ist(), _cu_k('p3')), 'ok', 'AC-7 the successor is chosen in the same step');
select _cu_is(_cu_who(), 'E2E A Main:communications:left, E2E B Finance:spoc+finance:left, E2E C Signs:spoc+signatory', 'AC-7 one active main contact');
select _cu_is(_cu_con(_cu_k('p1'), '{"name":"E2E A Main","roles":["signatory"]}'), 'contact_has_left', 'AC-8 someone who left gets no new role');
select _cu_is(_cu_leave(_cu_k('p1'), public.today_ist()), 'contact_has_left', 'AC-8 nor leaves twice');
select _cu_is(_cu_as('cu-one', $$select contact_still_here(_cu_k('p2'))$$), 'ok', 'AC-8 a mistake is put right');
select _cu_is(_cu_who(), 'E2E A Main:communications:left, E2E B Finance:finance, E2E C Signs:spoc+signatory', 'AC-8 they are back, without taking the main role');
select _cu_is(_cu_as('cu-one', $$select contact_still_here(_cu_k('p2'))$$), 'They haven''t left.', 'only for someone who left');
select _cu_is((select string_agg(type, ',' order by type) from business_events where customer_id = _cu_k('m') and type like 'CONTACT%'), 'CONTACT_BACK,CONTACT_LEFT,CONTACT_LEFT', 'leaving and coming back are recorded');

-- A closed customer is read-only
select _cu_is((select string_agg(distinct _cu_as('cu-one', q), '|') from unnest(array[
                $$select save_customer(_cu_k('undoc'), jsonb_build_object('name', 'E2E Zombie', 'location_ids', jsonb_build_array(_cu_k('cua'))))$$,
                $$select set_customer_owner(_cu_k('undoc'), _cu_k('two'), 'E2E')$$,
                $$select save_legal_entity(null, _cu_k('undoc'), '{"legal_name":"E2E"}', null)$$,
                $$select save_customer_contact(null, _cu_k('undoc'), '{"name":"E2E","roles":["hr"]}')$$]) q), 'customer_closed', 'a closed customer can''t be changed');

-- AC-11: nobody but the team runs any of them
create temp table cu_calls (q text);
insert into cu_calls values ($$select win_lead(_cu_k('bad'), 'Desk', '{}')$$), ($$select create_customer_for_won_lead(_cu_k('bad'), '{}')$$), ($$select undo_won_lead(_cu_k('main'), 'E2E', today_ist())$$),
  ($$select link_lead_customer(_cu_k('bad'), _cu_k('m'))$$), ($$select save_customer(_cu_k('m'), '{}')$$), ($$select set_customer_owner(_cu_k('m'), _cu_k('one'), 'E2E')$$),
  ($$select save_legal_entity(null, _cu_k('m'), '{}', null)$$), ($$select set_main_entity(_cu_k('me'))$$), ($$select save_customer_contact(null, _cu_k('m'), '{}')$$),
  ($$select contact_left(_cu_k('p3'), today_ist(), '', null)$$), ($$select contact_still_here(_cu_k('p1'))$$);
grant select on cu_calls to authenticated, anon;
select _cu_is((select string_agg(w || ' ' || q, ' | ') from cu_calls, (values ('cu-lord', 'aal2'), ('cu-off', 'aal2'), ('cu-one', 'aal1')) p(w, l) where _cu_as(w, q, l) not like 'Only the Pulsebay team can %'), null,
              'AC-11 a landlord, a disabled user and staff before the second step can run none of the eleven');
select _cu_is((select string_agg(q, ' | ') from cu_calls where _cu_as('nobody', q) not like 'permission denied for function %'), null, 'AC-11 nor can a signed-out visitor');
select _cu_is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc like '%customer%' and has_function_privilege('authenticated', p.oid, 'execute') and p.proname not like '\_%'),
              'contact_left, contact_still_here, create_customer_for_won_lead, create_lead, decide_approval, document_reject, document_start, document_start, document_undo_accept, find_duplicate_customers, link_lead_customer, mark_checklist_item, move_exception_date, onboarding_checked, request_kyc_exceptions, save_customer, save_customer_contact, save_customer_reference, save_legal_entity, set_customer_owner, set_files_mode, set_main_entity, set_pondy_gst, set_registration_desk, takes_registration_desk, undo_checklist_mark, undo_won_lead, update_lead, verify_customer, win_lead',
              'AC-11 the browser can call these functions and no helper');
-- AC-12: one function issues a number (17), and only verifying and approving exceptions call it
select _cu_is((select string_agg(proname, ', ') from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* 'customer_no\s*=(?!=)|insert into customers[^;]*customer_no' and proname not like '\_%'), 'issue_customer_number', 'AC-12 one function sets a customer number');
select _cu_is((select string_agg(proname, ', ' order by proname) from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%issue_customer_number(%' and proname not like '\_%') || ' ' || has_function_privilege('authenticated', 'public.issue_customer_number(uuid, uuid)', 'execute'), 'decide_approval, verify_customer false', 'AC-12 only verifying and approving exceptions call it, and no browser can');
-- AC-7 over everything these tests did through the functions
select _cu_is((select string_agg(c.name, ', ') from customers c where c.closed_at is null and c.source_lead_id is not null and c.id <> _cu_k('raw')
                 and ((select count(*) from legal_entities where customer_id = c.id and is_main) <> 1 or not exists (select 1 from customer_locations where customer_id = c.id)
                   or (select count(*) from customer_contacts where customer_id = c.id and 'spoc' = any (roles) and left_on is null) <> 1)), null,
              'AC-7 every open customer has one main entity, one main contact and a location');

rollback;
