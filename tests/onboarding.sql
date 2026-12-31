-- 17 onboarding and verification: the checklist, people's papers, the number, exceptions, Pondicherry GST and the action list.
-- Runs after documents.sql. Run: ./tests/run.sh. Everything is made up and rolled back at the end. Tax numbers follow the
-- format with obviously invented letters. From section 7 on the clock is stopped, as in action-list.sql.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

begin;

create function public._on_is(p_got text, p_want text, p_label text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL: % (got: %; want: %)', p_label, coalesce(p_got, 'null'), coalesce(p_want, 'null');
  end if;
  raise notice 'ok  %', p_label;
end $$;
-- What a query gives: its one value, or the refusal's code, or the message when there is no code
create function public._on_run(p_sql text) returns text language plpgsql as $$
declare h text; m text; r text;
begin
  if p_sql !~* '^select' then execute p_sql; return 'ok'; end if;
  execute p_sql into r; return coalesce(r, 'null');
exception when others then get stacked diagnostics h = pg_exception_hint, m = message_text;
  return coalesce(nullif(h, ''), m);
end $$;
grant execute on function public._on_run(text) to authenticated, anon, service_role;
-- As a browser does it: signed in as a person, at a level, the authenticator code p_age minutes old
create function public._on_as(p_who text, p_sql text, p_level text default 'aal2', p_age int default 0) returns text language plpgsql as $$
declare r text;
begin
  perform _as('on-' || p_who || '@example.test', p_level);
  if p_level = 'aal2' then
    perform set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}',
      jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint - p_age * 60)))::text, false);
  end if;
  if p_who = 'nobody' then perform set_config('request.jwt.claims', '', false); set local role anon; else set local role authenticated; end if;
  r := _on_run(p_sql);
  reset role;
  perform set_config('request.jwt.claims', '', false);
  return r;
end $$;
create function public._on_k(p text) returns uuid language sql stable as $$ select nullif(current_setting('ob.' || p, true), '')::uuid $$;
grant execute on function public._on_k(text) to authenticated, anon, service_role;
create function public._on_set(p text, v text) returns text language sql as $$ select set_config('ob.' || p, v, false) $$;

insert into auth.users (email) values ('on-super@example.test'), ('on-raja@example.test'), ('on-check@example.test'), ('on-staff@example.test'), ('on-lord@example.test'), ('on-off@example.test');
insert into public.staff_users (user_id, email, full_name, role, status, kyc_verifier)
select u.id, u.email, v.n, v.r::public.staff_role, v.s::public.user_status, v.k
  from (values ('on-super', 'E2E Onb Super', 'super_admin', 'active', false), ('on-raja', 'E2E Onb Other Super', 'super_admin', 'active', false),
               ('on-check', 'E2E Onb Verifier', 'staff', 'active', true), ('on-staff', 'E2E Onb Staff', 'staff', 'active', false),
               ('on-lord', 'E2E Onb Lord', 'landlord', 'active', false), ('on-off', 'E2E Onb Off', 'staff', 'disabled', true)) v(e, n, r, s, k)
  join auth.users u on u.email = v.e || '@example.test';
select _on_set(split_part(split_part(email, '@', 1), '-', 2), user_id::text) from public.staff_users where email like 'on-%';
insert into public.locations (code, name) values ('ONA', 'E2E Onb Centre');
insert into public.location_billing_models (location_id, operating_entity_id, model, effective_from, reason)
select l.id, e.id, 'pulsebay_billed', public.today_ist() - 400, 'E2E' from public.locations l, public.operating_entities e where l.code = 'ONA' and e.code = 'PBPL';
select _on_set('loc', id::text) from public.locations where code = 'ONA';

-- A customer with one legal entity of a type, its details filled in, and one signatory (a promoter while it isn't registered)
create function public._on_customer(p text, p_type text, p_details boolean default true, p_person boolean default true) returns void language plpgsql as $$
declare c uuid; e uuid; k uuid;
begin
  insert into customers (name, owner_id) values ('E2E Onb ' || p, _on_k('staff')) returning id into c;
  insert into customer_locations values (c, _on_k('loc'));
  insert into legal_entities (customer_id, is_main, company_type, legal_name, registered_address, registration_no, pan, intended_form, proposed_name)
  select c, true, p_type, case when d and p_type <> 'to_be_registered' then 'E2E Onb Legal ' || p else '' end, case when d then '1 Made Up Street' else '' end,
         case when d and p_type in ('private_limited', 'public_limited', 'opc') then 'U00000PY2020PTC000001' when d and p_type = 'llp' then 'AAA-0001' end,
         case when d and p_type not in ('proprietorship', 'to_be_registered') then 'ZZZZZ0000Z' end,
         case when d and p_type = 'to_be_registered' then 'private_limited' end, case when d and p_type = 'to_be_registered' then 'E2E Onb Proposed' else '' end
    from (select p_details as d) x returning id into e;
  insert into customer_contacts (customer_id, name, roles) values (c, 'E2E Onb Main', '{spoc}');
  if p_person then
    insert into customer_contacts (customer_id, name, roles, entity_id)
    values (c, 'E2E Onb Person ' || p, case when p_type = 'to_be_registered' then array['promoter'] else array['signatory'] end, e) returning id into k;
  end if;
  perform _on_set('c' || p, c::text), _on_set('e' || p, e::text), _on_set('k' || p, k::text);
end $$;
-- A paper that is already in a state. p_age: how long ago it was added and decided
create function public._on_doc(p text, p_kind text, p_state text default 'accepted', p_expires date default null, p_age interval default '0', p_id_kind text default 'voter_id', p_contact uuid default null) returns uuid
language sql as $$
  insert into documents (id, series_id, version_no, customer_id, entity_id, area, kind, contact_id, id_kind, given, said_masked, state, file_name, content_type, size_bytes, created_by, created_at, updated_at,
                         decided_by, decided_at, reject_reason, name_matched, expires_on, masked_checked)
  select i, i, 1, _on_k('c' || p), _on_k('e' || p), case when person then 'identity' else 'company' end, p_kind, case when person then coalesce(p_contact, _on_k('k' || p)) end,
         idk, person, coalesce(idk = 'masked_aadhaar', false), p_state, 'e2e.pdf', 'application/pdf', 10, _on_k('staff'), clock_timestamp() - p_age, clock_timestamp() - p_age,
         case when p_state in ('accepting', 'accepted', 'rejected') then _on_k('check') end, case when p_state in ('accepting', 'accepted', 'rejected') then clock_timestamp() - p_age end,
         case when p_state = 'rejected' then 'E2E blurred' end, ok and person, case when ok then p_expires end, ok and coalesce(idk = 'masked_aadhaar', false)
    from (select gen_random_uuid() as i, p_kind in ('signatory_id', 'address_proof', 'proprietor_pan') as person, p_state in ('accepting', 'accepted') as ok,
                 case when p_kind = 'signatory_id' then case when p_expires is not null and p_id_kind = 'voter_id' then 'passport' else p_id_kind end end as idk) x
  returning id $$;
create function public._on_items(p text, p_need text) returns text language plpgsql as $$ begin
  return (select string_agg(item, ' ' order by position) from customer_checklist where entity_id = _on_k('e' || p) and need = p_need); end $$;
-- The readers aren't `stable`, so they see what an earlier call in the same check did
create function public._on_item(p text, p_item text) returns text language plpgsql as $$ begin
  return (select string_agg(status, ' ' order by contact_id) from customer_checklist where entity_id = _on_k('e' || p) and item = p_item); end $$;
create function public._on_state(p text) returns text language plpgsql as $$ begin
  return (select state from customer_onboarding where customer_id = _on_k('c' || p)); end $$;
create function public._on_no(p text) returns text language plpgsql as $$ begin
  return (select coalesce(customer_no, 'no number') from customers where id = _on_k('c' || p)); end $$;

-- ── 1. Tables, guards and access (AC-13, AC-16) ─────────────────────────────────────────
create temp table on_rel (rel text);
insert into on_rel values ('onboarding_policies'), ('customer_verifications'), ('checklist_marks'), ('kyc_exceptions'), ('customer_references'), ('customer_onboarding_facts');
select _on_is((select string_agg(rel, ', ' order by rel) from on_rel where to_regclass('public.' || rel) is null), null, 'the six onboarding tables exist');
select _on_is((select address_proof || ' ' || reference || ' ' || version from onboarding_policies), 'registration_desk registration_desk 1', 'the first policy asks for both items for a registration desk only');
select _on_is((select string_agg(rel || ' ' || v.w, ', ') from on_rel, (values ('insert into public.%I default values'), ('update public.%I set reason = reason'), ('delete from public.%I')) v(w)
                where _on_as('super', format(replace(v.w, 'reason', case when rel in ('onboarding_policies', 'checklist_marks', 'kyc_exceptions') then 'reason' else 'customer_id' end), rel)) not like 'permission denied for table %'),
              null, 'AC-13 even a super admin''s browser can''t write to any of them');
select _on_is((select string_agg(rel || ' ' || r, ', ') from on_rel, (values ('anon'), ('service_role')) v(r) where has_table_privilege(r, 'public.' || rel, 'select')), null, 'AC-13 a visitor and the service key read none of them');
select _on_is((select string_agg(v, ', ') from unnest(array['customer_checklist', 'customer_onboarding']) v
                where not has_table_privilege('authenticated', 'public.' || v, 'select') or has_table_privilege('anon', 'public.' || v, 'select') or has_table_privilege('service_role', 'public.' || v, 'select')), null, 'AC-13 the two views are for signed-in people');

select _on_customer('pvt', 'private_limited');
select _on_is(_on_run('update onboarding_policies set reason = ''E2E changed''') || ' ' || _on_run('delete from onboarding_policies') || ' ' || _on_run('truncate onboarding_policies cascade'),
              'Onboarding records are kept as they are. Onboarding records are kept as they are. Onboarding records are kept as they are.', 'AC-4 a policy version can''t be changed or removed');
select _on_is(_on_as('lord', 'select count(*) from customer_checklist') || _on_as('off', 'select count(*) from customer_checklist') || _on_as('staff', 'select count(*) from customer_checklist', 'aal1')
           || _on_as('lord', 'select count(*) from customer_onboarding') || _on_as('off', 'select count(*) from customer_onboarding') || _on_as('staff', 'select count(*) from customer_onboarding', 'aal1'),
              '000000', 'AC-13 a landlord, a disabled user and a half signed-in one see no checklist and no state');
select _on_is(_on_as('nobody', 'select count(*) from customer_checklist'), 'permission denied for view customer_checklist', 'AC-13 nor does a visitor');
select _on_is((_on_as('staff', 'select count(*) from customer_checklist where customer_id = _on_k(''cpvt'')')::int > 0)::text, 'true', 'AC-13 staff see it');

-- ── 2. The checklist, one row per cell of the spec's table (AC-1) ───────────────────────
select _on_customer(t, t) from unnest(array['public_limited', 'opc', 'llp', 'partnership', 'proprietorship', 'to_be_registered']) t;
create temp table on_want (typ text, desk boolean, required text, optional text, after text);
insert into on_want values
  ('pvt',              false, 'company_details incorporation entity_pan signatory_id signing_authority', 'gst udyam', null),
  ('public_limited',   false, 'company_details incorporation entity_pan signatory_id signing_authority', 'gst udyam', null),
  ('opc',              false, 'company_details incorporation entity_pan signatory_id signing_authority', 'gst udyam', null),
  ('llp',              false, 'company_details incorporation entity_pan signatory_id signing_authority', 'gst udyam', null),
  ('partnership',      false, 'company_details entity_pan partnership_deed signatory_id signing_authority', 'gst udyam', null),
  ('proprietorship',   false, 'company_details proprietor_pan signatory_id', 'gst udyam', null),
  ('to_be_registered', false, 'company_details signatory_id', null, 'incorporation entity_pan gst udyam'),
  ('pvt',              true,  'company_details incorporation entity_pan signatory_id signing_authority', 'gst udyam', null),
  ('public_limited',   true,  'company_details incorporation entity_pan signatory_id signing_authority', 'gst udyam', null),
  ('opc',              true,  'company_details incorporation entity_pan signatory_id signing_authority', 'gst udyam', null),
  ('llp',              true,  'company_details incorporation entity_pan signatory_id signing_authority address_proof', 'gst udyam', null),
  ('partnership',      true,  'company_details entity_pan partnership_deed signatory_id signing_authority address_proof', 'gst udyam', null),
  ('proprietorship',   true,  'company_details proprietor_pan signatory_id address_proof reference', 'gst udyam', null),
  ('to_be_registered', true,  'company_details signatory_id address_proof reference', null, 'incorporation entity_pan gst udyam');
create function public._on_cells(p_desk boolean) returns void language sql as $$
  select _on_is(concat_ws(' | ', coalesce(_on_items(typ, 'required'), '-'), coalesce(_on_items(typ, 'optional'), '-'), coalesce(_on_items(typ, 'after'), '-')),
                concat_ws(' | ', coalesce(required, '-'), coalesce(optional, '-'), coalesce(after, '-')), 'AC-1 what is asked for: ' || typ || case when desk then ' with a registration desk' else '' end)
    from on_want where desk = p_desk $$;
select _on_cells(false);
select _on_is((select string_agg(_on_as('staff', format('select set_registration_desk(_on_k(%L), true, ''E2E takes a desk'')', 'c' || typ)), ',') from on_want where desk), ',,,,,,', 'staff say who takes a registration desk');
select _on_cells(true);
select _on_is(_on_as('staff', $$select set_registration_desk(_on_k('cllp'), true, 'E2E again')$$) || ' ' || _on_as('staff', $$select set_registration_desk(_on_k('cllp'), false, ' ')$$) || ' ' || _on_as('lord', $$select set_registration_desk(_on_k('cllp'), false, 'E2E no')$$),
              'That is how it is set already. Give a reason for the change. Only the Pulsebay team can change customers.', 'saying so needs a change, a reason and the team');
select _on_is((select reason || ' ' || (actor = _on_k('staff')) from audit_events where entity = 'customer_onboarding_facts' and entity_id = _on_k('cllp')::text order by id desc limit 1), 'E2E takes a desk true', 'and is in the audit log');

-- The desk comes from the accepted proposal until someone says otherwise
insert into leads (contact_name, company, email, source, owner_id, next_followup) values ('E2E Onb Lead', 'E2E Onb Co', 'on-lead@example.test', 'website', _on_k('staff'), today_ist() + 1);
insert into lead_customers (lead_id, customer_id, how) select id, _on_k('cpvt'), 'won_new' from leads where email = 'on-lead@example.test';
select _on_customer('prop', 'proprietorship');
with l as (insert into leads (contact_name, company, email, source, owner_id, next_followup) values ('E2E Onb Lead Two', 'E2E Onb Co', 'on-two@example.test', 'website', _on_k('staff'), today_ist() + 1) returning id),
p as (insert into proposals (lead_id, created_by) select id, _on_k('staff') from l returning id, lead_id),
k as (insert into lead_customers (lead_id, customer_id, how) select id, _on_k('cprop'), 'won_existing' from l),
v as (insert into proposal_versions (proposal_id, version_no, created_by) select id, 1, _on_k('staff') from p returning id)
insert into proposal_lines (version_id, position, service_code, location_id, tariff_id, service_name, location_name, per, quantity, tariff_paise, price_paise, gst_percent, tariff_deposit_paise, notice_months, min_commitment_months, min_quantity)
select v.id, 1, 'registration_desk', _on_k('loc'), (select id from tariffs where service_code = 'registration_desk' limit 1), 'Registration desk', 'E2E Onb Centre', 'desk', 1, 100, 100, 18, 0, 1, 1, 1 from v;
select _on_is(takes_registration_desk(_on_k('cprop'))::text, 'false', 'a desk in a proposal that nobody accepted counts for nothing');
update proposal_versions set frozen_at = now(), sent_at = now(), sent_by = _on_k('staff'), sent_on = today_ist(), valid_until = today_ist() + 30, followup_days = '{2}'
 where proposal_id in (select id from proposals where lead_id = (select id from leads where email = 'on-two@example.test'));
update proposal_versions set outcome = 'accepted', outcome_at = now(), outcome_by = _on_k('staff'), outcome_note = 'E2E'
 where proposal_id in (select id from proposals where lead_id = (select id from leads where email = 'on-two@example.test'));
select _on_is(takes_registration_desk(_on_k('cprop')) || ' ' || _on_items('prop', 'required'), 'true company_details proprietor_pan signatory_id address_proof reference', 'the accepted proposal says that they take a registration desk');

-- What "company details" means, and an entity nobody has described
select _on_customer('blank', null, false, false);
select _on_is((select string_agg(item || ' ' || status, ', ') from customer_checklist where entity_id = _on_k('eblank')), 'company_type pending', 'no company type yet: the only item is the type');
select _on_is((select string_agg(_on_item(t, 'company_details'), ' ') from unnest(array['pvt', 'llp', 'partnership', 'proprietorship', 'to_be_registered']) t), 'verified verified verified verified verified', 'AC-1 the details are filled in');
update legal_entities set registration_no = null where id in (_on_k('epvt'), _on_k('ellp'), _on_k('epartnership'));
select _on_is(_on_item('pvt', 'company_details') || ' ' || _on_item('llp', 'company_details') || ' ' || _on_item('partnership', 'company_details'), 'pending pending verified', 'AC-1 a company and an LLP need their registration number, a partnership doesn''t');
update legal_entities set registration_no = 'U00000PY2020PTC000001' where id = _on_k('epvt');
update legal_entities set pan = null where id = _on_k('epartnership');
update legal_entities set registered_address = '' where id = _on_k('eproprietorship');
update legal_entities set proposed_name = '' where id = _on_k('eto_be_registered');
select _on_is(_on_item('partnership', 'company_details') || ' ' || _on_item('proprietorship', 'company_details') || ' ' || _on_item('to_be_registered', 'company_details'), 'pending pending pending', 'AC-1 a partnership''s PAN, an address and a proposed name are needed');
update legal_entities set proposed_name = 'E2E Onb Proposed' where id = _on_k('eto_be_registered');
update legal_entities set registered_address = '1 Made Up Street' where id = _on_k('eproprietorship');

-- One ID for each signatory; one row that says so while there is none; nothing for someone who left
select _on_customer('two', 'opc', true, false);
select _on_is((select status || ' ' || (contact_id is null) from customer_checklist where entity_id = _on_k('etwo') and item = 'signatory_id'), 'pending true', 'AC-1 with no signatory named, the ID is still missing');
insert into customer_contacts (customer_id, name, roles, entity_id) values (_on_k('ctwo'), 'E2E Onb A', '{signatory}', _on_k('etwo')), (_on_k('ctwo'), 'E2E Onb B', '{signatory}', _on_k('etwo'));
select _on_is(_on_item('two', 'signatory_id'), 'pending pending', 'AC-1 one ID for each signatory');
update customer_contacts set left_on = today_ist() where customer_id = _on_k('ctwo') and name = 'E2E Onb B';
select _on_is(_on_item('two', 'signatory_id'), 'pending', 'none for a signatory who left');

-- ── 3. The status of an item (FR-2, AC-2) ───────────────────────────────────────────────
create function public._on_after(p text, p_kind text, p_state text, p_expires date default null, p_age interval default '0') returns text language plpgsql as $$
begin perform _on_doc(p, p_kind, p_state, p_expires, p_age); return _on_item(p, p_kind); end $$;
select _on_is(_on_item('two', 'incorporation'), 'pending', 'AC-2 nothing yet: pending');
select _on_is(_on_after('two', 'incorporation', 'uploading') || ' ' || _on_after('two', 'incorporation', 'unfinished') || ' ' || _on_after('two', 'incorporation', 'infected') || ' ' || _on_after('two', 'incorporation', 'unreadable'),
              'pending pending pending pending', 'AC-2 an upload under way, given up, with a virus or unreadable: still pending');
select _on_is(_on_after('two', 'incorporation', 'scanning', null, '9 hours'), 'uploaded', 'AC-2 being scanned: uploaded');
select _on_is(_on_after('two', 'entity_pan', 'review') || ' ' || _on_after('two', 'signing_authority', 'accepting') || ' ' || _on_after('two', 'gst', 'rejected') || ' ' || _on_after('two', 'udyam', 'accepted'), 'uploaded uploaded rejected verified', 'AC-2 waiting for review, being filed, rejected, accepted');
select _on_is((select reason from customer_checklist where entity_id = _on_k('etwo') and item = 'gst'), 'E2E blurred', 'AC-2 a rejected item says why');
select _on_is(_on_after('two', 'gst', 'review') || ' ' || _on_after('two', 'udyam', 'review'), 'uploaded verified', 'AC-2 a newer version waiting replaces a rejected one, and doesn''t take away an accepted one');
select _on_is(_on_after('two', 'udyam', 'rejected'), 'verified', 'AC-2 nor does a newer version that was rejected');
select _on_is(_on_after('pvt', 'signatory_id', 'accepted', today_ist() - 1, '3 hours') || ' ' || _on_after('pvt', 'signatory_id', 'accepted', today_ist(), '2 hours') || ' ' || _on_after('llp', 'signatory_id', 'accepted', today_ist() + 1),
              'expired verified verified', 'AC-2 it counts up to and including its last day');
select _on_is((select expires_on::text from customer_checklist where entity_id = _on_k('ellp') and item = 'signatory_id'), (today_ist() + 1)::text, 'the date it runs out');
select _on_is(_on_after('partnership', 'signatory_id', 'accepted', today_ist() - 1, '3 hours') || ' ' || _on_after('partnership', 'signatory_id', 'rejected', null, '2 hours') || ' ' || _on_after('partnership', 'signatory_id', 'review', null, '1 hour'),
              'expired rejected uploaded', 'AC-2 expired, then a bad copy, then a new one waiting');
select _on_is((select string_agg(distinct status, ' ') from customer_checklist where entity_id = _on_k('eto_be_registered') and need = 'after'), 'after_registration', 'AC-2 what comes after registration is never missing');
select _on_is((select bool_or(is_open)::text from customer_checklist where need <> 'required'), 'false', 'AC-1 an optional paper never blocks, nor one for after registration');

-- ── 4. Not applicable, and asking for one more (FR-2, FR-3, AC-3) ───────────────────────
create function public._on_mark(p text, p_item text, p_mark text default 'not_applicable', p_reason text default 'E2E reason', p_contact text default null) returns text language sql stable as $$
  select format('select mark_checklist_item(_on_k(%L), %s, %L, %L, %L)', 'e' || p, case when p_contact is null then 'null' else format('_on_k(%L)', p_contact) end, p_item, p_mark, p_reason) $$;
select _on_is(_on_as('staff', _on_mark('pvt', 'signing_authority')) || ' ' || _on_as('check', _on_mark('pvt', 'signing_authority'), 'aal2', 11) || ' ' || _on_as('check', _on_mark('pvt', 'signing_authority', 'not_applicable', ' ')) || ' ' || _on_as('lord', _on_mark('pvt', 'signing_authority')),
              'not_a_verifier code_not_fresh Give a reason for the change. Only the Pulsebay team can change customers.', 'AC-3 "not applicable" needs a verifier, a fresh code and a reason');
select _on_is((_on_set('m1', _on_as('check', _on_mark('pvt', 'signing_authority'))) ~ '^[0-9a-f-]{36}$') || ' ' || _on_item('pvt', 'signing_authority') || ' ' || _on_run($q$select reason from customer_checklist where na_id = _on_k('m1')$q$), 'true not_applicable E2E reason', 'AC-3 a verifier marks it, with the reason');
select _on_is(_on_as('check', _on_mark('pvt', 'signing_authority')), 'item_not_open', 'not twice');
select _on_is(_on_as('check', _on_mark('pvt', 'company_details')) || ' ' || _on_as('check', _on_mark('blank', 'company_type')) || ' ' || _on_as('check', _on_mark('blank', 'signatory_id')), 'This item can''t be marked as not applicable. This item can''t be marked as not applicable. This item can''t be marked as not applicable.', 'the company''s details, its type and naming a signatory always apply');
select _on_is(_on_as('staff', $$select undo_checklist_mark(_on_k('m1'))$$) || ' ' || _on_as('check', $$select undo_checklist_mark(_on_k('m1'))$$) || ' ' || _on_item('pvt', 'signing_authority') || ' ' || _on_as('check', $$select undo_checklist_mark(_on_k('m1'))$$),
              'not_a_verifier  pending This was undone already.', 'AC-3 undone, the item is back');
select _on_is(_on_run('update checklist_marks set reason = ''E2E other''') || ' ' || _on_run('delete from checklist_marks'), 'Onboarding records are kept as they are. Onboarding records are kept as they are.', 'a mark is kept as it was');
select _on_is(_on_as('staff', _on_mark('pvt', 'address_proof', 'asked_for', '')) || ' ' || _on_as('staff', _on_mark('pvt', 'gst', 'asked_for')) || ' ' || _on_as('staff', _on_mark('proprietorship', 'reference', 'asked_for')),
              'Give a reason for the change. Only an address proof or a local reference can be asked for. already_asked', 'FR-3 asking for one more item needs a reason, is for two items, and not twice');
select _on_set('m2', _on_as('staff', _on_mark('pvt', 'address_proof', 'asked_for', 'E2E address differs')));
select _on_is((select status || ' ' || asked_reason from customer_checklist where entity_id = _on_k('epvt') and item = 'address_proof'), 'pending E2E address differs', 'FR-3 any staff member asks one customer for an address proof, with the reason on record');
select _on_is(_on_as('staff', $$select undo_checklist_mark(_on_k('m2'))$$) || coalesce(_on_item('pvt', 'address_proof'), 'gone'), 'gone', 'and can take that back');
-- A local reference
select _on_is(_on_as('staff', $$select save_customer_reference(null, _on_k('cproprietorship'), '{"name":"","relation":"Brother","mobile":"9000000001"}')$$) || ' ' || _on_as('staff', $$select save_customer_reference(null, _on_k('cproprietorship'), '{"name":"E2E Ref","relation":"","mobile":"9000000001"}')$$)
           || ' ' || _on_as('staff', $$select save_customer_reference(null, _on_k('cproprietorship'), '{"name":"E2E Ref","relation":"Brother","mobile":"12"}')$$),
              'Enter the reference''s name. Say how they know the client. The mobile number should have 10 digits (or include the country code).', 'a reference needs a name, how they know the client and a mobile number');
select _on_set('r1', _on_as('staff', $$select save_customer_reference(null, _on_k('cproprietorship'), '{"name":"E2E Ref","relation":"Brother","mobile":"9000000001"}')$$));
select _on_is(_on_item('proprietorship', 'reference') || ' ' || (_on_as('staff', $$select save_customer_reference(_on_k('r1'), _on_k('cproprietorship'), '{"name":"E2E Ref","relation":"Cousin","mobile":"9000000001"}')$$) = _on_k('r1')::text) || ' ' || _on_run($q$select relation from customer_references where id = _on_k('r1')$q$),
              'verified true Cousin', 'with a reference saved the item is done, and it can be corrected');
select _on_is(_on_as('staff', $$select save_customer_reference(_on_k('r1'), _on_k('cpvt'), '{"name":"E2E Ref","relation":"Cousin","mobile":"9000000001"}')$$) || ' ' || _on_as('lord', 'select count(*) from customer_references') || ' ' || _on_run('delete from customer_references'),
              'Reference not found. 0 Customer records are kept. They can be closed, not deleted.', 'not through another customer, not for a landlord, and never deleted');

-- ── 5. The policy (FR-3, AC-4) ──────────────────────────────────────────────────────────
select _on_is(_on_as('check', $$select set_onboarding_policy('always', 'never', 'E2E')$$) || ' ' || _on_as('super', $$select set_onboarding_policy('always', 'never', 'E2E')$$, 'aal2', 11) || ' ' || _on_as('super', $$select set_onboarding_policy('always', 'never', '')$$)
           || ' ' || _on_as('super', $$select set_onboarding_policy('sometimes', 'never', 'E2E')$$) || ' ' || _on_as('super', $$select set_onboarding_policy('registration_desk', 'registration_desk', 'E2E')$$),
              'Only a super admin can change the onboarding policy. code_not_fresh Give a reason for the change. Choose when each item is asked for. That is how it is set already.', 'AC-4 a super admin, a fresh code, a reason, a known choice and a change');
-- One customer who has a number already, under version 1
select _on_customer('old', 'llp');
insert into customer_verifications (customer_id, verified_by, policy_version, items) values (_on_k('cold'), _on_k('check'), 1, '[]');
update customers set customer_no = 'PBC-00500' where id = _on_k('cold');
select _on_is((_on_as('super', $$select set_onboarding_policy('always', 'always', 'E2E stricter')$$)::int > 1)::text, 'true', 'AC-4 a change starts a new version');
select _on_is(coalesce(_on_item('old', 'address_proof'), 'not asked') || ' ' || _on_item('partnership', 'address_proof') || ' ' || coalesce(_on_item('two', 'address_proof'), 'not asked') || ' ' || coalesce(_on_item('llp', 'reference'), 'not asked'),
              'not asked pending not asked not asked', 'AC-4 it applies to customers without a number, and only where the table has a cell for it');
select _on_is((_on_as('super', $$select set_onboarding_policy('never', 'never', 'E2E looser')$$)::int > 2)::text || ' ' || coalesce(_on_item('prop', 'address_proof'), 'not asked') || ' ' || coalesce(_on_item('prop', 'reference'), 'not asked'), 'true not asked not asked', 'AC-4 "never" means not even for a registration desk');
select _on_as('super', $$select set_onboarding_policy('registration_desk', 'registration_desk', 'E2E back')$$);

-- ── 6. People's papers (FR-4, FR-4a, AC-5, AC-5a) ───────────────────────────────────────
update settings set value = '"test"' where key = 'files_mode';
create function public._on_add(p text, p_kind text, p_facts text, p_replaces text default null) returns text language sql stable as $$
  select format('select document_start(_on_k(%L), _on_k(%L), %L, %s, ''E2E secret name.pdf'', ''application/pdf'', 1000, %s)', 'c' || p, 'e' || p, p_kind,
                case when p_replaces is null then 'null' else format('_on_k(%L)', p_replaces) end, p_facts) $$;
create function public._on_facts(p_contact text, p_kind text default 'passport', p_more text default '{"given":true}') returns text language sql stable as $$
  select quote_literal((jsonb_build_object('contact_id', _on_k(p_contact), 'id_kind', p_kind) || p_more::jsonb)::text) $$;
select _on_customer('ppl', 'private_limited');
select _on_is((select string_agg(distinct _on_as('staff', _on_add('ppl', k, '''{"given":true}''')), ' ') from unnest(array['signatory_id', 'address_proof']) k), 'person_needed', 'AC-5 a person''s paper needs the person');
select _on_is(_on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kpvt'))) || ' ' || _on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl', 'ration_card'))) || ' ' || _on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl', 'aadhaar')))
           || ' ' || _on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl', 'passport', '{}'))) || ' ' || _on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl', 'passport', '{"given":"true"}'))),
              'Contact not found. id_kind_needed id_kind_needed given_needed given_needed', 'AC-5 not someone else''s contact, only the four kinds of ID, and only with the tick');
select _on_set('mainppl', id::text) from customer_contacts where customer_id = _on_k('cppl') and 'spoc' = any (roles);
select _on_is(_on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('mainppl'))), 'person_not_signatory', 'nobody''s ID but a signatory''s or promoter''s is taken');
select _on_is(_on_as('staff', _on_add('ppl', 'proprietor_pan', _on_facts('kppl'))) || ' ' || _on_as('staff', _on_add('ppl', 'partnership_deed', '''{}''')) || ' ' || _on_as('staff', _on_add('proprietorship', 'entity_pan', '''{}''')),
              'not_a_proprietorship not_a_partnership proprietor_pan', 'AC-5 a proprietor''s PAN is for a proprietorship only, a deed for a partnership, and a proprietor''s PAN isn''t a company''s');
select _on_is((select string_agg((r ~ '^[0-9a-f-]{36}$')::text, ' ') from (values (_on_as('staff', _on_add('proprietorship', 'proprietor_pan', _on_facts('kproprietorship')))), (_on_as('staff', _on_add('partnership', 'partnership_deed', '''{}'''))),
                 (_on_as('staff', _on_add('ppl', 'address_proof', _on_facts('kppl')))), (_on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl', 'voter_id')))), (_on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl', 'driving_licence'))))) v(r)), 'true true true true true', 'AC-5 near miss: the right ones are taken');
select _on_is(_on_as('lord', _on_add('ppl', 'signatory_id', _on_facts('kppl'))) || ' ' || _on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl')), 'aal1'), 'Only the Pulsebay team can add documents. Only the Pulsebay team can add documents.', 'AC-13 a landlord and a half signed-in one add none');

select _on_set('d1', _on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl'))));
select _on_is((select concat_ws(' ', area, kind, id_kind, given, said_masked, contact_id = _on_k('kppl'), name_matched) from documents where id = _on_k('d1')), 'identity signatory_id passport t f t f', 'whose it is and which kind are on record, in an area of its own');
select _on_is((select string_agg(data::text, ' ') from business_events where record_id = _on_k('d1')), '{"kind": "signatory_id", "version": 1}', 'AC-14 the event names the kind of paper and nothing else');
create function public._on_ready(p text) returns void language sql as $$
  select document_moved(_on_k(p), 'scanning', '{"version":"v1","size":10}'); select document_moved(_on_k(p), 'review', jsonb_build_object('sha256', repeat('a', 64))) $$;
select _on_ready('d1');
select _on_is(_on_as('staff', $$select document_open(_on_k('d1'), 'verification', '') ->> 'code'$$) || ' ' || _on_as('staff', $$select state from document_overview where id = _on_k('d1')$$) || ' ' || _on_as('staff', $$select document_accept(_on_k('d1'), '{"name_matches":true}')$$),
              'not_a_verifier review not_a_verifier', 'AC-13 who isn''t a verifier sees how it is doing, and can''t open or accept it');
create function public._on_accept(p text, p_checks text) returns text language sql as $$ select _on_as('check', format('select document_accept(_on_k(%L), %L)', p, p_checks)) $$;
select _on_is(_on_as('check', $$select document_accept(_on_k('d1'))$$) || ' ' || _on_accept('d1', '{"name_matches":"yes","expires_on":"2099-01-01"}') || ' ' || _on_accept('d1', '{"name_matches":true}') || ' ' || _on_accept('d1', '{"name_matches":true,"expires_on":"soon"}')
           || ' ' || _on_accept('d1', format('{"name_matches":true,"expires_on":"%s"}', today_ist() - 1)), 'name_check_needed name_check_needed expiry_needed expiry_needed paper_expired', 'AC-5 accepting needs the name checked and, for a passport, a date that hasn''t passed');
select _on_is(_on_accept('d1', format('{"name_matches":true,"expires_on":"%s"}', today_ist())) || ' ' || _on_accept('d1', '{}') || ' ' || _on_run($q$select concat_ws(' ', name_matched, expires_on = today_ist(), masked_checked) from documents where id = _on_k('d1')$q$),
              'accepting accepting t t f', 'AC-5 near miss: one that expires today is accepted, and asking again changes nothing');
select _on_is(_on_run('update documents set expires_on = today_ist() + 99 where id = _on_k(''d1'')') || ' ' || _on_run('update documents set contact_id = null where id = _on_k(''d1'')'), 'A document''s record can''t be changed. A document''s record can''t be changed.', 'what was checked can''t be changed later');
-- Masked Aadhaar
select _on_is(_on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl', 'masked_aadhaar'))) || ' ' || _on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl', 'masked_aadhaar', '{"given":true,"masked":false}'))), 'masked_needed masked_needed', 'AC-5a a masked Aadhaar needs the second tick');
select _on_set('d2', _on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl', 'masked_aadhaar', '{"given":true,"masked":true}'))));
select _on_ready('d2');
select _on_is(_on_accept('d2', '{"name_matches":true}') || ' ' || _on_accept('d2', '{"name_matches":true,"masked":true}') || ' ' || _on_run($q$select concat_ws(' ', masked_checked, decided_by = _on_k('check'), decided_at is not null, expires_on is null) from documents where id = _on_k('d2')$q$),
              'masked_check_needed accepting t t t t', 'AC-5a nor can it be accepted without the verifier''s own check, which is on record with their name and the time');
select _on_set('d3', _on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl', 'masked_aadhaar', '{"given":true,"masked":true}'))));
select _on_ready('d3');
select _on_is(_on_as('check', $$select document_reject(_on_k('d3'), 'It shows a full Aadhaar number')$$) || ' ' || _on_run($q$select (d ->> 'state') || ' ' || (d ->> 'purged') from jsonb_array_elements(documents_to_do(500)) d where d ->> 'id' = _on_k('d3')::text$q$) || ' ' || document_moved(_on_k('d3'), 'purged', '{}')
           || ' ' || _on_run($q$select (purged_at is not null)::text from document_files where document_id = _on_k('d3')$q$) || ' ' || _on_run($q$select reject_reason from documents where id = _on_k('d3')$q$),
              'rejected rejected false rejected true It shows a full Aadhaar number', 'AC-5a an unmasked copy is rejected and deleted, and the record that it came stays');
select _on_is(_on_run($$select _on_doc('ppl', 'signatory_id', 'accepted', null, '0', 'passport')$$) || ' ' || _on_run($$insert into documents (id, series_id, version_no, customer_id, entity_id, kind, file_name, content_type, size_bytes, created_by) select i, i, 1, _on_k('cppl'), _on_k('eppl'), 'signatory_id', 'x', 'image/png', 1, _on_k('staff') from gen_random_uuid() i$$),
              'new row for relation "documents" violates check constraint "document_checked" new row for relation "documents" violates check constraint "document_id_kind"', 'the table itself refuses an accepted passport without its date, and an ID kept as a company paper');
-- Undoing the acceptance of an unmasked copy (FR-4b)
create function public._on_undo(p_who text, p_yes text, p_reason text, p_mfa int default 0) returns text language sql as $$
  select _on_as(p_who, format('select document_undo_accept(_on_k(''d2''), %s, %L)', p_yes, p_reason), 'aal2', p_mfa) $$;
select _on_is(_on_undo('check', 'true', 'E2E full number'), 'document_not_ready', 'FR-4b while it is being filed there is nothing to undo yet');
select document_moved(_on_k('d2'), 'accepted', '{"version":"a1","key":"k1"}'), document_moved(_on_k('d2'), 'purged', '{"of":"accepted"}');
select _on_is(concat_ws(' ', _on_undo('staff', 'true', 'E2E full number'), _on_undo('check', 'true', 'E2E full number', 11), _on_undo('check', 'false', 'E2E full number'), _on_undo('check', 'null', 'E2E full number'), _on_undo('check', 'true', ' ')),
              'not_a_verifier code_not_fresh only_full_aadhaar only_full_aadhaar Give a reason for the change.', 'FR-4b it needs a verifier, a fresh code, the one reason it is for, and words');
select _on_is(_on_run($q$select concat_ws(' ', state, (select purged_at is not null from document_files where document_id = _on_k('d2'))) from documents where id = _on_k('d2')$q$), 'accepted t', 'and a refusal changes nothing');
select _on_is(_on_undo('check', 'true', 'E2E full number') || ' ' || _on_undo('super', 'true', 'E2E again'), 'rejected rejected', 'FR-4b a verifier undoes it; asking again changes nothing');
select _on_is(_on_run($q$select concat_ws('|', reject_reason, decided_by = _on_k('check'), name_matched, masked_checked, expires_on is null) from documents where id = _on_k('d2')$q$), 'It shows a full Aadhaar number. E2E full number|t|f|f|t', 'FR-4b who, why, and nothing that was checked stays');
select _on_is((select concat_ws('|', a.reason, a.before ->> 'state', a.after ->> 'state', a.before ->> 'decided_by' = _on_k('check')::text) from audit_events a where a.entity = 'documents' and a.entity_id = _on_k('d2')::text order by a.id desc limit 1),
              'E2E full number|accepted|rejected|t', 'FR-4b the audit log has the reason, and who had accepted it');
select _on_is((select string_agg(type || ' ' || data::text, ' ' order by id) from business_events where record_id = _on_k('d2') and type = 'DOCUMENT_REMOVED'), 'DOCUMENT_REMOVED {"kind": "signatory_id", "version": 1}', 'AC-14 the history names the kind of paper and nothing else');
select _on_is((select count(*)::text from jsonb_array_elements(documents_to_do(500)) d where d ->> 'id' = _on_k('d2')::text and d ->> 'purged' = 'false') || ' ' || (select count(*) from jsonb_array_elements(documents_accepted(null, 1000)) d where d ->> 'id' = _on_k('d2')::text),
              '1 0', 'FR-4b the job must delete the file now, and the nightly check doesn''t expect it');
select document_moved(_on_k('d2'), 'purged', '{"of":"accepted"}'), document_moved(_on_k('d2'), 'purged', '{}');
select _on_is((select (purged_at is null)::text from document_files where document_id = _on_k('d2')), 'true', 'FR-4b a call that still thought it was accepted can''t say that nothing is left');
select document_moved(_on_k('d2'), 'purged', '{"of":"rejected"}');
select _on_is((select (purged_at is not null)::text from document_files where document_id = _on_k('d2')) || ' ' || _on_as('check', $$select document_open(_on_k('d2'), 'verification', '') ->> 'code'$$), 'true document_not_ready', 'FR-4b the one that deleted it can, and nobody opens it any more');
select _on_is(_on_run('do $x$ begin update document_files set purged_at = now() where document_id = _on_k(''d1''); update document_files set purged_at = null where document_id = _on_k(''d1''); end $x$') || ' ' || _on_run('update documents set state = ''review'' where id = _on_k(''d2'')'),
              'Where a file is kept can''t be changed. A rejected document can''t become review.', 'near miss: no other file is brought back into the work, and a removed one never comes back');
-- A new version belongs to the same person
insert into customer_contacts (customer_id, name, roles, entity_id) values (_on_k('cppl'), 'E2E Onb Second', '{signatory}', _on_k('eppl'));
select _on_set('k2ppl', id::text) from customer_contacts where name = 'E2E Onb Second';
select _on_is(_on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('k2ppl'), 'd1')) || ' ' || (_on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('kppl', 'voter_id'), 'd1')) ~ '^[0-9a-f-]{36}$'), 'A new version must belong to the same person. true', 'a new version stays with its person, and may be another kind of ID');
update customer_contacts set left_on = today_ist() where id = _on_k('k2ppl');
select _on_is(_on_as('staff', _on_add('ppl', 'signatory_id', _on_facts('k2ppl'))), 'contact_has_left', 'AC-5 nothing is taken for someone who left');
-- The promoter role
select _on_is(_on_as('staff', $$select save_customer_contact(null, _on_k('cppl'), jsonb_build_object('name', 'E2E Onb Prom', 'roles', array['promoter'], 'entity_id', _on_k('eppl')))$$) || ' ' || _on_as('staff', $$select save_customer_contact(null, _on_k('cto_be_registered'), '{"name":"E2E Onb Prom","roles":["promoter"]}')$$)
           || ' ' || (_on_as('staff', $$select save_customer_contact(null, _on_k('cto_be_registered'), jsonb_build_object('name', 'E2E Onb Prom', 'roles', array['promoter'], 'entity_id', _on_k('eto_be_registered')))$$) ~ '^[0-9a-f-]{36}$'),
              'promoter_registered Pick which company they sign for. true', 'a promoter is for a company that is still to be registered');

-- ── 7. The number (FR-5, AC-6) ──────────────────────────────────────────────────────────
create function public._on_full(p text, p_type text default 'private_limited') returns void language plpgsql as $$
begin
  perform _on_customer(p, p_type);
  perform _on_doc(p, k, 'accepted', null, '1 hour') from unnest(case when p_type = 'to_be_registered' then array['signatory_id'] else array['incorporation', 'entity_pan', 'signatory_id', 'signing_authority'] end) k;
end $$;
\set verify 'select verify_customer(_on_k(''cfull''))'
select _on_full('full');
select _on_is(_on_state('full') || ' ' || (select open_items::text from customer_onboarding where customer_id = _on_k('cfull')), 'ready 0', 'everything verified: ready');
select _on_is(_on_as('staff', :'verify') || ' ' || _on_as('check', :'verify', 'aal2', 11) || ' ' || _on_as('check', $$select verify_customer(_on_k('cppl'))$$) || ' ' || _on_as('lord', :'verify') || ' ' || _on_as('check', $$select verify_customer(gen_random_uuid())$$),
              'not_a_verifier code_not_fresh checklist_open Only the Pulsebay team can change customers. Customer not found.', 'AC-6 a verifier, a fresh code and nothing open');
select _on_is(_on_as('check', :'verify'), 'PBC-00501', 'AC-6 the number is the highest one plus one');
select _on_is(_on_as('check', :'verify') || ' ' || _on_no('full'), 'customer_has_number PBC-00501', 'AC-6 exactly one');
select _on_is((select concat_ws(' ', verified_by = _on_k('check'), policy_version = (select max(version) from onboarding_policies), approval_id is null, (select string_agg(i ->> 'item', ',') from jsonb_array_elements(items) i where i ->> 'status' = 'verified')) from customer_verifications where customer_id = _on_k('cfull')),
              't t t company_details,incorporation,entity_pan,signatory_id,signing_authority', 'AC-6 who, which policy, and the list as it stood');
select _on_is((select items::text ~ 'E2E|e2e\.pdf' from customer_verifications where customer_id = _on_k('cfull'))::text, 'false', 'AC-14 the copy of the list names nobody');
select _on_is(_on_run('update customer_verifications set items = ''[]''') || ' ' || _on_run('delete from customer_verifications'), 'Onboarding records are kept as they are. Onboarding records are kept as they are.', 'and is kept as it is');
select _on_is((select string_agg(type || ' ' || data::text, ', ') from business_events where customer_id = _on_k('cfull') and type = 'CUSTOMER_VERIFIED'), 'CUSTOMER_VERIFIED {"customer_no": "PBC-00501", "with_exceptions": false}', 'what happened is on record');
select _on_is(_on_state('full') || ' ' || (select state from customer_overview where id = _on_k('cfull')), 'verified customer', 'a customer now');
select _on_full('shut');
update customers set closed_at = now(), closed_by = _on_k('staff'), closed_reason = 'E2E' where id = _on_k('cshut');
select _on_is(_on_as('check', $$select verify_customer(_on_k('cshut'))$$) || ' ' || coalesce(_on_state('shut'), 'no state'), 'customer_closed no state', 'AC-6 not a closed customer');
select _on_is(_on_as('check', _on_mark('full', 'signing_authority')), 'item_not_open', 'a verified item isn''t marked');

-- ── 8. States (FR-7) ────────────────────────────────────────────────────────────────────
select _on_customer('st', 'private_limited', false, false);
select _on_is(_on_state('st'), 'not_started', 'FR-7 nothing sent and nothing filled in: not started');
insert into customer_contacts (customer_id, name, roles, entity_id) values (_on_k('cst'), 'E2E Onb Signer', '{signatory}', _on_k('est'));
select _on_set('kst', id::text) from customer_contacts where name = 'E2E Onb Signer';
select _on_doc('st', 'incorporation', 'review');
select _on_is(_on_state('st'), 'in_progress', 'FR-7 something sent: in progress');
update legal_entities set legal_name = 'E2E Onb St', registered_address = '1 Made Up Street', registration_no = 'U00000PY2020PTC000002', pan = 'ZZZZZ0000Y' where id = _on_k('est');
select _on_doc('st', k, 'review') from unnest(array['entity_pan', 'signatory_id', 'signing_authority']) k;
select _on_is(_on_state('st') || ' ' || (select to_review::text from customer_onboarding where customer_id = _on_k('cst')), 'under_verification 4', 'FR-7 nothing more to send and something to review: under verification');
select _on_doc('st', 'entity_pan', 'rejected');
update documents set state = 'rejected', reject_reason = 'E2E no', decided_by = _on_k('check'), decided_at = now() where customer_id = _on_k('cst') and kind = 'entity_pan' and state = 'review';
select _on_is(_on_state('st'), 'needs_correction', 'FR-7 one rejected: needs correction');
select _on_is((select string_agg(registration_pending::text, ' ' order by registration_pending) from customer_onboarding where customer_id in (_on_k('cst'), _on_k('cto_be_registered'))), 'false true', 'FR-7 "Registration pending" beside a company to be registered');

-- ── 9. Exceptions (FR-6, AC-8) ──────────────────────────────────────────────────────────
select _on_customer('exc', 'private_limited');
select _on_doc('exc', 'incorporation'), _on_doc('exc', 'signatory_id', 'review');
create function public._on_open(p text, p_skip int default 0, p_more jsonb default '{}') returns text language sql stable as $$
  select format('select request_kyc_exceptions(_on_k(%L), %L)', 'c' || p, coalesce(jsonb_agg(jsonb_build_object('entity_id', entity_id, 'contact_id', contact_id, 'item', item, 'reason', 'E2E ' || item || ' later', 'responsible_id', _on_k('staff'), 'due_on', today_ist() + 10) || p_more), '[]'))
    from (select * from customer_checklist where customer_id = _on_k('c' || p) and is_open order by position offset p_skip) k $$;
select _on_is(_on_as('staff', _on_open('exc', 1)) || ' ' || _on_as('staff', $$select request_kyc_exceptions(_on_k('cexc'), '[]')$$) || ' ' || _on_as('staff', _on_open('exc', 0, '{"reason":" "}')) || ' ' || _on_as('staff', _on_open('exc', 0, jsonb_build_object('responsible_id', _on_k('off'))))
           || ' ' || _on_as('staff', _on_open('exc', 0, jsonb_build_object('due_on', today_ist() - 1))) || ' ' || _on_as('staff', _on_open('exc', 0, jsonb_build_object('due_on', today_ist() + 91))) || ' ' || _on_as('staff', _on_open('exc', 0, '{"due_on":null}')) || ' ' || _on_as('staff', _on_open('exc', 0, '{"item":"gst"}')),
              'items_missing items_missing Give a reason for each missing item. Pick who is responsible for each missing item. date_out_of_range date_out_of_range date_out_of_range checklist_changed',
              'AC-8 every open item, each with a reason, an active person and a date from today to 90 days ahead');
select _on_is(_on_as('staff', $$select request_kyc_exceptions(_on_k('cblank'), '[]')$$) || ' ' || _on_as('staff', $$select request_kyc_exceptions(_on_k('cfull'), '[]')$$) || ' ' || _on_as('lord', _on_open('exc')), 'basics_needed customer_has_number Only the Pulsebay team can ask for approval.', 'AC-8 not without a company type, not with a number, and only the team');
select _on_set('a1', _on_as('staff', _on_open('exc')));
select _on_is((select concat_ws(' ', type, target_type, target_id = _on_k('cexc'), lead_id is null, status, reason, (select string_agg(i ->> 'item', ',') from jsonb_array_elements(terms -> 'items') i)) from approval_overview where id = _on_k('a1')),
              'kyc_exception customer t t waiting E2E entity_pan later; E2E signatory_id later; E2E signing_authority later entity_pan,signatory_id,signing_authority', 'AC-8 the request waits on the Approvals page, a paper waiting for review among its items');
select _on_is(_on_as('check', _on_open('exc')) || ' ' || _on_as('check', $$select decide_approval(_on_k('a1'), 'approved', 'E2E fine')$$) || ' ' || _on_as('super', $$select decide_approval(_on_k('a1'), 'approved', 'E2E fine')$$, 'aal2', 11),
              'approval_waiting_exists Only a super admin can approve or reject requests. code_not_fresh', 'AC-8 one request at a time, and staff can''t approve, verifiers included');
-- The checklist changes: something else is missing now
insert into legal_entities (customer_id, is_main) values (_on_k('cexc'), false);
select _on_is(_on_as('super', $$select decide_approval(_on_k('a1'), 'approved', 'E2E fine')$$) || ' ' || _on_no('exc') || ' ' || _on_run($q$select count(*) from kyc_exceptions$q$) || ' ' || _on_run($q$select status from approval_overview where id = _on_k('a1')$q$),
              'checklist_changed no number 0 waiting', 'AC-8 approving is refused when something else is missing, and nothing is issued');
select _on_is(_on_as('super', $$select decide_approval(_on_k('a1'), 'rejected', 'E2E ask again')$$) || _on_no('exc'), 'no number', 'AC-8 a rejection issues nothing');
update legal_entities set company_type = 'proprietorship', legal_name = 'E2E Onb Side', registered_address = '1 Made Up Street' where customer_id = _on_k('cexc') and not is_main;
select _on_is(_on_as('staff', _on_open('exc')), 'basics_needed', 'AC-8 a company without anybody to sign for it can''t be an exception');
insert into customer_contacts (customer_id, name, roles, entity_id) select customer_id, 'E2E Onb Side Person', '{signatory}', id from legal_entities where customer_id = _on_k('cexc') and not is_main;
select _on_set('a2', _on_as('staff', _on_open('exc')));
-- One of them is verified while the request waits
select _on_doc('exc', 'signing_authority');
select _on_is(_on_as('super', $$select decide_approval(_on_k('a2'), 'approved', 'E2E fine')$$) || _on_no('exc') || ' ' || _on_run($q$select (verified_by = _on_k('super') and approval_id = _on_k('a2'))::text from customer_verifications where customer_id = _on_k('cexc')$q$)
           || ' ' || _on_run($q$select string_agg(item || ' ' || (reason = 'E2E ' || item || ' later') || ' ' || (due_on = today_ist() + 10), ', ' order by item) from kyc_exceptions where customer_id = _on_k('cexc')$q$),
              'PBC-00502 true entity_pan true true, proprietor_pan true true, signatory_id true true, signatory_id true true', 'AC-8 approved: the number, and an exception for each item that is still open');
select _on_is(_on_state('exc') || ' ' || (select open_exceptions::text from customer_onboarding where customer_id = _on_k('cexc')), 'verified_exceptions 4', 'FR-7 verified with exceptions while any is open');
select _on_doc('exc', 'entity_pan'), _on_doc('exc', 'signatory_id');
select _on_is((select open_exceptions::text from customer_onboarding where customer_id = _on_k('cexc')) || ' ' || (select count(*) from kyc_exceptions where customer_id = _on_k('cexc')), '2 4', 'AC-9 an exception closes itself when its item is verified, and stays on record');
-- A super admin's own request, everything verified while one waits, and a customer who is closed
select _on_customer('own', 'opc');
select _on_set('a3', _on_as('super', _on_open('own')));
select _on_is(_on_as('super', $$select decide_approval(_on_k('a3'), 'approved', 'E2E my own')$$) || _on_no('own'), 'PBC-00503', 'a super admin may approve their own request');
select _on_customer('late', 'opc');
select _on_set('a4', _on_as('staff', _on_open('late')));
select _on_doc('late', k) from unnest(array['incorporation', 'entity_pan', 'signatory_id', 'signing_authority']) k;
select _on_is(_on_as('check', $$select verify_customer(_on_k('clate'))$$) || ' ' || _on_run($q$select status || ' ' || decision_reason from approval_overview where id = _on_k('a4')$q$) || ' ' || _on_as('super', $$select decide_approval(_on_k('a4'), 'approved', 'E2E late')$$),
              'PBC-00504 no_longer_needed The customer was verified approval_already_closed', 'verified in the ordinary way, a waiting request closes itself');
select _on_customer('gone', 'opc');
select _on_set('a5', _on_as('staff', _on_open('gone')));
update customers set closed_at = now(), closed_by = _on_k('staff'), closed_reason = 'E2E' where id = _on_k('cgone');
select _on_is((select status || ' ' || decision_reason from approval_overview where id = _on_k('a5')), 'no_longer_needed The customer was closed', 'and so it does when the customer is closed');
select _on_customer('back', 'opc');
select _on_set('a6', _on_as('staff', _on_open('back')));
select _on_is(_on_as('staff', $$select withdraw_approval(_on_k('a6'), 'E2E not yet')$$) || (_on_as('staff', _on_open('back')) ~ '^[0-9a-f-]{36}$'), 'true', 'a request can be withdrawn, and another one sent');
select _on_is((select string_agg(split_part(_on_run(format('insert into approval_requests (type, target_type, target_id, target_version, terms, reason, requested_by) values (%s, ''E2E'', _on_k(''staff''))', v)), '"', 4), ' ') from unnest(array[
                $$'kyc_exception', 'lead', _on_k('cback'), null, '{"items":[]}'$$, $$'kyc_exception', 'customer', _on_k('cback'), 1, '{"items":[]}'$$, $$'kyc_exception', 'customer', _on_k('cback'), null, '{}'$$, $$'price_exception', 'customer', _on_k('cback'), 1, '{"lines":[]}'$$]) v),
              'approval_kyc_shape approval_kyc_shape approval_kyc_shape approval_commercial_shape', 'the table itself refuses a request of the wrong shape');
-- A new date
select _on_set('x1', id::text) from kyc_exceptions where customer_id = _on_k('cexc') and item = 'proprietor_pan';
select _on_is(_on_as('staff', $$select move_exception_date(_on_k('x1'), today_ist() + 20, 'E2E')$$) || ' ' || _on_as('super', $$select move_exception_date(_on_k('x1'), today_ist() + 20, '')$$) || ' ' || _on_as('super', $$select move_exception_date(_on_k('x1'), today_ist() + 91, 'E2E')$$) || ' ' || _on_as('super', $$select move_exception_date(_on_k('x1'), today_ist() + 20, 'E2E abroad')$$)
           || _on_run($q$select due_on - today_ist() || ' ' || (select reason from audit_events where entity = 'kyc_exceptions' and entity_id = _on_k('x1')::text order by id desc limit 1) from kyc_exceptions where id = _on_k('x1')$q$),
              'Only a super admin can move the date of an exception. Give a reason for the change. date_out_of_range 20 E2E abroad', 'a super admin gives an exception a new date, with a reason in the audit log');
select _on_is(_on_as('super', (select format('select move_exception_date(%L, today_ist() + 20, ''E2E'')', id) from kyc_exceptions where customer_id = _on_k('cexc') and item = 'entity_pan')) || ' ' || _on_run('update kyc_exceptions set reason = ''E2E other'''), 'item_not_open Onboarding records are kept as they are.', 'not one that is closed, and nothing else about it changes');

-- ── 10. After the number (FR-8, AC-10) ──────────────────────────────────────────────────
insert into customer_contacts (customer_id, name, roles, entity_id) values (_on_k('cfull'), 'E2E Onb New Signer', '{signatory}', _on_k('efull'));
select _on_set('knew', id::text) from customer_contacts where name = 'E2E Onb New Signer';
select _on_is((select string_agg(item || case when contact_id = _on_k('knew') then '*' else '' end, ' ' order by position) from customer_checklist where entity_id = _on_k('efull') and is_open) || ' ' || _on_state('full') || ' ' || _on_no('full'),
              'signatory_id* signing_authority verified PBC-00501', 'AC-10 a new signatory: their ID and a new signing authority are needed, and the number stays');
select _on_doc('full', 'signatory_id', 'accepted', null, '0', 'voter_id', _on_k('knew')), _on_doc('full', 'signing_authority');
select _on_is((select count(*)::text from customer_checklist where entity_id = _on_k('efull') and is_open), '0', 'AC-10 and then they are verified');
select _on_full('new', 'to_be_registered');
select _on_as('staff', $$select mark_checklist_item(_on_k('enew'), null, 'reference', 'asked_for', 'E2E ask')$$);
select _on_set('m4', _on_as('check', _on_mark('new', 'reference')));
select _on_is(_on_as('check', $$select verify_customer(_on_k('cnew'))$$) || ' ' || _on_run($q$select state || ' ' || registration_pending from customer_onboarding where customer_id = _on_k('cnew')$q$), 'PBC-00505 verified true', 'AC-10 a company to be registered gets its number with its promoters'' papers');
select _on_is(_on_as('check', $$select undo_checklist_mark(_on_k('m4'))$$), 'customer_has_number', 'AC-3 "not applicable" can''t be undone once there is a number');
select _on_as('staff', $$select save_legal_entity(_on_k('enew'), _on_k('cnew'), '{"company_type":"private_limited","legal_name":"E2E Onb New Pvt Ltd","registered_address":"1 Made Up Street","registration_no":"U00000PY2020PTC000009","pan":"ZZZZZ0009Z"}', 'E2E registered', true)$$);
select _on_is((select string_agg(item || case when contact_id is null then '' else '*' end, ' ' order by position) from customer_checklist where entity_id = _on_k('enew') and is_open) || ' ' || _on_no('new'),
              'incorporation entity_pan signatory_id signing_authority PBC-00505', 'AC-10 once registered it keeps its number, and the certificate, PAN, a signatory and their authority are needed');
update customer_contacts set roles = '{signatory}' where customer_id = _on_k('cnew') and 'promoter' = any (roles);
select _on_is(_on_item('new', 'signatory_id'), 'verified', 'the promoter who signs from now on needn''t send the ID again');

-- ── 11. Pondicherry GST (FR-9, AC-11) ───────────────────────────────────────────────────
create function public._on_gst(p text, p_status text, p_arn text default '', p_gstin text default '') returns text language sql as $$
  select _on_as('staff', format('select set_pondy_gst(_on_k(%L), %L, %L, %L)', 'e' || p, p_status, p_arn, p_gstin)) $$;
select _on_is(_on_gst('pvt', 'applied') || ' ' || _on_gst('pvt', 'applied', 'SHORT') || ' ' || _on_gst('pvt', 'obtained') || ' ' || _on_gst('pvt', 'obtained', '', '33ZZZZZ0000Z1ZZ') || ' ' || _on_gst('pvt', 'obtained', '', '34ZZZZZ0000Z') || ' ' || _on_gst('pvt', 'obtained', '', '34ZZZZZ0001Z1ZZ') || ' ' || _on_gst('pvt', 'maybe') || ' ' || _on_gst('to_be_registered', 'obtained', '', '34ZZZZZ0000Z1ZZ'),
              'arn_needed arn_format gstin_needed gstin_other_state gstin_format gstin_other_pan Choose how far the Pondicherry GST is. numbers_after_registration', 'AC-11 each status needs its field, and a GSTIN from another state or with another PAN is refused');
select _on_is(_on_gst('pvt', 'to_apply') || _on_gst('pvt', 'applied', 'aa3401270000001') || _on_run($q$select concat_ws(' ', pondy_gst, pondy_arn, pondy_checked_on = today_ist()) from legal_entities where id = _on_k('epvt')$q$), 'applied AA3401270000001 t', 'AC-11 applied, with its ARN');
select _on_is(_on_gst('pvt', 'obtained', 'AA3401270000001', '34zzzzz0000z1zz') || _on_run($q$select concat_ws(' ', pondy_gst, pondy_gstin, pondy_checked_on is null) from legal_entities where id = _on_k('epvt')$q$) || ' ' || _on_as('staff', $$select onboarding_checked(_on_k('epvt'), 'gst')$$), 'obtained 34ZZZZZ0000Z1ZZ t There is nothing to wait for here.', 'AC-11 obtained: nothing to wait for');
select _on_is(_on_gst('pvt', 'not_needed') || _on_run($q$select concat_ws(' ', pondy_gst, pondy_arn is null, pondy_gstin is null) from legal_entities where id = _on_k('epvt')$q$), 'not_needed t t', 'AC-11 not needed after all');

-- ── 12. The action list (FR-10, AC-9, AC-11, AC-12) ─────────────────────────────────────
-- A stopped clock. Only these customers from here on: the others are closed. 1 March 2027 is a Monday
update customers set closed_at = now(), closed_by = _on_k('staff'), closed_reason = 'E2E' where closed_at is null;
create or replace function public.today_ist() returns date language sql stable as $$ select current_setting('ob.today')::date $$;
select _on_set('today', '2027-03-08');
alter table documents disable trigger documents_guard; alter table legal_entities disable trigger user; alter table customer_contacts disable trigger user;
create function public._on_ts(p date) returns timestamptz language sql stable as $$ select (p + time '10:00') at time zone 'Asia/Kolkata' $$;
-- Everything about this customer last changed on p_day
create function public._on_moved(p text, p_day date) returns void language sql as $$
  update customers set updated_at = _on_ts(p_day) where id = _on_k('c' || p);
  update legal_entities set updated_at = _on_ts(p_day), type_since = _on_ts(p_day) where customer_id = _on_k('c' || p);
  update customer_contacts set updated_at = _on_ts(p_day), signs_since = case when entity_id is not null then _on_ts(p_day) end where customer_id = _on_k('c' || p);
  update documents set updated_at = _on_ts(p_day), created_at = _on_ts(p_day), decided_at = case when decided_at is not null then _on_ts(p_day) end where customer_id = _on_k('c' || p) $$;
create function public._on_acts(p text, p_day date default null) returns text language plpgsql as $$
begin
  perform _on_set('today', coalesce(p_day, '2027-03-08')::text);
  return (select string_agg(concat_ws(' ', rule, to_char(due_on, 'MM-DD'), bucket, split_part(owner_name, 'E2E Onb ', 2), item, n_items), '; ' order by rule, due_on, owner_name, item) from action_items where customer_id = _on_k('c' || p));
end $$;
update staff_users set kyc_verifier = false where email not like 'on-%';

select _on_customer('idle', 'opc'), _on_doc('idle', 'incorporation');
select _on_moved('idle', '2027-03-03');
select _on_is(coalesce(_on_acts('idle', '2027-03-07'), 'nothing') || ' | ' || _on_acts('idle') || ' | ' || _on_acts('idle', '2027-03-09'), 'nothing | onboarding_idle 03-08 today Staff | onboarding_idle 03-08 overdue Staff', 'AC-12 idle on the 5th day without a change, not on the 4th');
select _on_customer('quiet', 'opc', false, false);
select _on_moved('quiet', '2027-02-01');
select _on_is(coalesce(_on_acts('quiet'), 'nothing'), 'nothing', 'AC-12 near miss: not started isn''t idle');
select _on_customer('rev', 'opc'), _on_doc('rev', 'incorporation', 'review'), _on_doc('rev', 'entity_pan', 'review'), _on_doc('rev', 'gst', 'scanning');
select _on_moved('rev', '2027-03-06');
select _on_is(_on_acts('rev'), 'papers_to_review 03-08 today Verifier 2', 'AC-12 two papers wait for the verifier from the next working day (6 March is a Saturday), one still being scanned doesn''t');
update staff_users set kyc_verifier = true where email = 'on-raja@example.test';
select _on_is(_on_acts('rev'), 'papers_to_review 03-08 today Other Super 2; papers_to_review 03-08 today Verifier 2', 'AC-12 one row for each active verifier');
update staff_users set kyc_verifier = false where email in ('on-raja@example.test', 'on-check@example.test');
select _on_is((_on_acts('rev') like '%Other Super 2%Super 2%')::text || _on_run($q$select string_agg(distinct s.role::text, ' ') from action_items a join staff_users s on s.user_id = a.owner_id where a.rule = 'papers_to_review'$q$), 'truesuper_admin', 'AC-12 the super admins when there is no active verifier');
update staff_users set kyc_verifier = true where email = 'on-check@example.test';
select _on_full('rdy'), _on_moved('rdy', '2027-03-05');
select _on_is(_on_acts('rdy'), 'ready_to_verify 03-05 overdue Verifier', 'AC-12 ready to verify, since the day it became ready, and the owner isn''t told that it is idle');

select _on_customer('num', 'opc');
select _on_doc('num', 'incorporation'), _on_doc('num', 'signing_authority'), _on_doc('num', 'signatory_id', 'accepted', '2027-04-07', '0', 'passport');
select _on_moved('num', '2027-01-20');
insert into customer_verifications (customer_id, verified_by, verified_at, policy_version, items) values (_on_k('cnum'), _on_k('super'), _on_ts('2027-02-06'), (select max(version) from onboarding_policies), '[]');
insert into kyc_exceptions (customer_id, entity_id, item, reason, responsible_id, due_on, approval_id) values (_on_k('cnum'), _on_k('enum'), 'entity_pan', 'E2E', _on_k('raja'), '2027-03-07', gen_random_uuid());
select _on_is(coalesce(_on_acts('num', '2027-02-28'), 'nothing') || ' | ' || _on_acts('num', '2027-03-07') || ' | ' || _on_acts('num'),
              'nothing | exception_due 03-07 today Other Super entity_pan; paper_expires 03-08 week Staff signatory_id | exception_due 03-07 overdue Other Super entity_pan; paper_expires 03-08 today Staff signatory_id',
              'AC-9, AC-12 an exception on its day and overdue the day after, for the person named; a passport 30 days before it expires');
select _on_doc('num', 'entity_pan'), _on_doc('num', 'signatory_id', 'accepted', '2030-01-01');
select _on_is(coalesce(_on_acts('num'), 'nothing'), 'nothing', 'AC-9, AC-12 the item is verified and a new passport accepted: both rows are gone');
update documents set state = 'rejected', reject_reason = 'E2E', name_matched = false where customer_id = _on_k('cnum') and kind = 'incorporation';
select _on_is(coalesce(_on_acts('num', '2027-03-07'), 'nothing') || ' | ' || _on_acts('num') || ' | ' || _on_run($q$select key from action_items where rule = 'still_needed'$q$), 'nothing | still_needed 03-08 today Staff incorporation | still_needed:' || _on_k('enum') || '/incorporation:2027-03-08',
              'AC-12 still needed 30 days after the number, not on the 29th day');
select _on_customer('tbr', 'to_be_registered', false, false), _on_moved('tbr', '2027-02-06');
update legal_entities set pondy_gst = 'to_apply', pondy_checked_on = '2027-02-06' where id = _on_k('etbr');
select _on_is(coalesce(_on_acts('tbr', '2027-03-07'), 'nothing') || ' | ' || _on_acts('tbr'), 'nothing | pondy_gst 03-08 today Staff; registration_pending 03-08 today Staff', 'AC-11, AC-12 day 29 shows nothing, day 30 shows the GST and the registration');
select _on_is(_on_as('staff', $$select onboarding_checked(_on_k('etbr'), 'gst')$$) || _on_acts('tbr') || ' | ' || _on_as('staff', $$select onboarding_checked(_on_k('etbr'), 'registration')$$) || coalesce(_on_acts('tbr'), 'nothing') || ' | ' || coalesce(_on_acts('tbr', '2027-04-06'), 'nothing') || ' | ' || _on_acts('tbr', '2027-04-07'),
              'registration_pending 03-08 today Staff | nothing | nothing | pondy_gst 04-07 today Staff; registration_pending 04-07 today Staff', 'AC-11 "still waiting" starts the next 30 days for each');
select _on_set('today', '2027-03-08');
select _on_is((select count(*) = count(distinct key) from action_items)::text || ' ' || (select bool_and((lead_id is null) <> (customer_id is null))::text from action_items), 'true true', 'every row has its own key, and is about a lead or a customer');
select _on_is((select string_agg(distinct array_to_string(location_ids, ','), ' ') from action_items where customer_id is not null), _on_k('loc')::text, 'a customer''s rows carry its locations');
select _on_is((select sum(overdue + today + week) from action_summary)::text, (select count(*) from action_items)::text, 'the counts cover the customers'' rows');
select _on_is(_on_as('lord', 'select count(*) from action_items') || _on_as('off', 'select count(*) from action_items') || _on_as('staff', 'select count(*) from action_items', 'aal1'), '000', 'AC-13 nobody but the team sees them');
select _on_is((select string_agg(k || ' ' || _on_as('super', format('select set_setting(%L, ''45'', ''E2E'')', k)) || _on_as('super', format('select set_setting(%L, ''0'', ''E2E'')', k)), ', ') from unnest(array['still_needed_days', 'paper_expiry_days', 'onboarding_check_days']) k),
              'still_needed_days That value isn''t allowed for this setting., paper_expiry_days That value isn''t allowed for this setting., onboarding_check_days That value isn''t allowed for this setting.', 'the day counts are settings, from 1 day up');
update settings set value = '30' where key in ('still_needed_days', 'paper_expiry_days', 'onboarding_check_days');

-- ── 13. The emails (FR-10, FR-11, AC-14) ────────────────────────────────────────────────
select _on_is((select string_agg(concat_ws(' ', r ->> 'rule', r ->> 'customer', r ->> 'item', r ->> 'n', r ? 'customer_id'), '; ' order by r ->> 'rule') from jsonb_array_elements(email_payload('daily_digest', _on_k('check')) #> '{overdue,rows}' || (email_payload('daily_digest', _on_k('check')) #> '{today,rows}')) r),
              'papers_to_review E2E Onb rev 2 t; ready_to_verify E2E Onb rdy t', 'the daily email has the customers'' rows');
select _on_customer('mail', 'opc'), _on_doc('mail', 'incorporation');
select _on_set('a7', _on_as('staff', _on_open('mail')));
select _on_is((select concat_ws(' ', p ->> 'type', p ->> 'customer', p ->> 'person', p ? 'terms', p -> 'items') from (select email_approval_payload('approval_requested', _on_k('a7'), _on_k('super')) p) x),
              'kyc_exception E2E Onb mail E2E Onb Staff f [{"item": "entity_pan", "due_on": "2027-03-18", "responsible": "E2E Onb Staff"}, {"item": "signatory_id", "due_on": "2027-03-18", "responsible": "E2E Onb Staff"}, {"item": "signing_authority", "due_on": "2027-03-18", "responsible": "E2E Onb Staff"}]',
              'AC-14 an exception request by email: kinds of paper, dates and who is responsible, never whose paper');
select _on_as('raja', $$select decide_approval(_on_k('a7'), 'approved', 'E2E fine')$$);
select _on_is((select concat_ws(' ', p ->> 'decision', p ->> 'customer', p ->> 'customer_no') from (select email_approval_payload('approval_decided', _on_k('a7'), _on_k('staff')) p) x), 'approved E2E Onb mail ' || _on_no('mail'), 'and the decision with the number');
select _on_is((select string_agg(distinct e.type || ' ' || e.data::text, ', ') from business_events e where e.customer_id in (select id from customers where name like 'E2E Onb %') and e.data::text ~* 'e2e|secret|\.pdf|34Z|AA34'), null, 'AC-14 no event holds a name, a file name, an ARN or a GSTIN');

-- ── 14. Who may call what (AC-13) ───────────────────────────────────────────────────────
create temp table on_calls (q text);
insert into on_calls values ($$select set_registration_desk(_on_k('cmail'), true, 'E2E')$$), (_on_mark('mail', 'incorporation')), ($$select undo_checklist_mark(gen_random_uuid())$$), ($$select save_customer_reference(null, _on_k('cmail'), '{}')$$),
  ($$select verify_customer(_on_k('cmail'))$$), ($$select request_kyc_exceptions(_on_k('cmail'), '[]')$$), ($$select set_pondy_gst(_on_k('email'), 'to_apply', '', '')$$), ($$select onboarding_checked(_on_k('email'), 'gst')$$);
grant select on on_calls to authenticated, anon;
select _on_is((select string_agg(w || ' ' || q, ' | ') from on_calls, (values ('lord', 'aal2'), ('off', 'aal2'), ('staff', 'aal1')) p(w, l) where _on_as(w, q, l) not like 'Only the Pulsebay team can %'), null, 'AC-13 a landlord, a disabled user and staff before the second step can run none of them');
select _on_is((select string_agg(q, ' | ') from on_calls where _on_as('nobody', q) not like 'permission denied for function %'), null, 'AC-13 nor can a visitor');
select _on_is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
                 and p.proname in ('issue_customer_number', 'close_customer_approvals', 'entity_type_since', 'contact_signs_since', 'onboarding_record_guard', 'close_approvals_on_customer_closed')), null, 'the helpers can''t be called from a browser');

rollback;
