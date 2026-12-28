-- 11 (AC-3, AC-5 to AC-8): the billing firm on every proposal, in the database.
-- Runs after instant-emails.sql. Run: ./tests/run.sh. Nothing is sent: the shim's net.http_post only writes down the call.
-- Everything here is made up and rolled back at the end. `ok` lines are fixed strings; only a failure prints the values.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

begin;

create function public._bf_is(p_got text, p_want text, p_label text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL: % (got: %; want: %)', p_label, coalesce(p_got, 'null'), coalesce(p_want, 'null');
  end if;
  raise notice 'ok  %', p_label;
end $$;
-- Runs a statement as the made-up staff member in the browser's role: 'not refused', or the SQLSTATE and the hint
create function public._bf_try(p_sql text) returns text language plpgsql as $$
declare h text;
begin
  execute p_sql; return 'not refused';
exception when others then get stacked diagnostics h = pg_exception_hint; return sqlstate || coalesce(nullif(' ' || h, ' '), '');
end $$;
grant execute on function public._bf_try(text) to authenticated;
create function public._bf_as(p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform _as('bf-one@pulsebay.in', 'aal2');
  set local role authenticated;
  r := _bf_try(p_sql);
  reset role;
  perform set_config('request.jwt.claims', '', false);
  return r;
end $$;

insert into auth.users (email) values ('bf-one@pulsebay.in');
insert into public.staff_users (user_id, email, full_name, role, status) select id, email, 'Bfone Example', 'staff', 'active' from auth.users where email = 'bf-one@pulsebay.in';
insert into public.settings (key, value) values ('proposal_emails', '"clients"') on conflict (key) do update set value = excluded.value;
insert into public.services (code, name, term, price_basis) values ('bf_seat', 'E2E Firm Seat', 'long', 'per_seat');
insert into public.tariffs (service_code, unit, price_paise, deposit_kind, deposit_months, min_commitment_months, min_quantity, effective_from, reason)
values ('bf_seat', 'month', 400000, 'months', 1.0, 0, 1, public.today_ist() - 30, 'E2E Firm catalogue');
insert into public.operating_entities (code, legal_name, kind, gstin, pan, bank_name, bank_account_no, address) values
  ('BFOLD', 'E2E Old Firm', 'partnership', '34AAAAA0000A1Z5', 'AAAAA0000A', 'E2E Bank', '000000000001', 'E2E address'),
  ('BFNEW', 'E2E New Firm', 'private_limited', null, null, null, null, '');
-- CHG changed firm today; ENDED's firm ended yesterday; LATER's starts tomorrow; NONE never had one
insert into public.locations (code, name) values ('BFCHG', 'E2E Firm Changed'), ('BFEND', 'E2E Firm Ended'), ('BFLAT', 'E2E Firm Later'), ('BFNON', 'E2E Firm None');
insert into public.location_billing_models (location_id, operating_entity_id, model, effective_from, effective_to, reason)
select l.id, e.id, 'pulsebay_billed', public.today_ist() + v.f, public.today_ist() + v.t, 'E2E'
  from (values ('BFCHG', 'BFOLD', -30, -1), ('BFCHG', 'BFNEW', 0, null), ('BFEND', 'BFOLD', -30, -1), ('BFLAT', 'BFNEW', 1, null)) v(loc, ent, f, t)
  join public.locations l on l.code = v.loc join public.operating_entities e on e.code = v.ent;

create function public._bf_loc(p text) returns uuid language sql stable as $$ select id from public.locations where code = p $$;
create function public._bf_k(p text) returns uuid language sql stable as $$ select current_setting('bf.' || p)::uuid $$;
-- A new proposal with one line per location; its first version is kept as bf.<name>
create function public._bf_prop(p_n text, p_codes text[]) returns void language plpgsql as $$
declare v_lead uuid; v_pr uuid;
begin
  insert into public.leads (contact_name, company, email, mobile, source, owner_id, next_followup)
  select 'E2E Firm ' || p_n, 'E2E Firm Co', 'client-' || p_n || '@bf-client.in', '+919876500000', 'website', user_id, public.today_ist() + 1
    from public.staff_users where email = 'bf-one@pulsebay.in' returning id into v_lead;
  perform _as('bf-one@pulsebay.in', 'aal2');
  v_pr := public.create_proposal(v_lead, jsonb_build_object('availability_note', '', 'lines',
    (select jsonb_agg(jsonb_build_object('service_code', 'bf_seat', 'location_id', _bf_loc(c), 'quantity', 2, 'price_paise', null) order by o) from unnest(p_codes) with ordinality x(c, o))));
  perform set_config('request.jwt.claims', '', false),
          set_config('bf.' || p_n, (select id::text from public.proposal_versions where proposal_id = v_pr), true);
end $$;
-- Everything a refused send must leave alone
create function public._bf_facts(p text) returns text language sql stable as $$
  select md5(concat_ws('|', to_jsonb(v), to_jsonb(l), (select count(*) from public.email_outbox where about_id = v.id), (select count(*) from public.lead_activities where lead_id = l.id)))
    from public.proposal_versions v join public.proposals p on p.id = v.proposal_id join public.leads l on l.id = p.lead_id where v.id = _bf_k($1) $$;
create function public._bf_send(p text, p_how text) returns text language plpgsql as $$
declare v_before text := _bf_facts(p); r text;
begin
  r := _bf_as(case p_how when 'email' then format('select email_proposal(%L, null, %L, '''')', _bf_k(p), 'client-' || p || '@bf-client.in')
                         when 'again' then format('select email_proposal_again(%L, %L, '''')', _bf_k(p), 'client-' || p || '@bf-client.in')
                         when 'mark' then format('select mark_proposal_sent(%L, null, null)', _bf_k(p))
                         else format('select record_proposal_sent(%L, null, %L, null)', _bf_k(p), p_how) end);
  return r || case when _bf_facts(p) = v_before then ', unchanged' else ', changed' end;
end $$;

-- ── Which firm, on which day (AC-5, AC-6) ──
select _bf_is(concat_ws(', ', billing_firm_on(_bf_loc('BFCHG'), today_ist() - 30), billing_firm_on(_bf_loc('BFCHG'), today_ist() - 1), billing_firm_on(_bf_loc('BFCHG'), today_ist())),
              'E2E Old Firm, E2E Old Firm, E2E New Firm', '11 AC-5: the firm is the one in force that day, first and last days included');
select _bf_is((select string_agg(_bf_try(format('select billing_firm_on(%L, today_ist() + %s)', _bf_loc(c), d)), ', ' order by o) from (values (1, 'BFNON', 0), (2, 'BFEND', 0), (3, 'BFLAT', 0), (4, 'BFCHG', -31), (5, 'BFLAT', 1)) v(o, c, d)),
              '42501 billing_firm_missing, 42501 billing_firm_missing, 42501 billing_firm_missing, 42501 billing_firm_missing, not refused',
              '11 AC-6: none, one that ended yesterday and one that starts tomorrow are all "no firm"');
select _bf_is((select count(billing_firm_on(id, today_ist()))::text from public.locations where code in ('HQ', 'ECR', 'MDP', 'BLVD', 'WT')), '5', '11: each of the five real locations has a firm');

-- ── Sending without a firm is refused, by every route (AC-6) ──
select _bf_prop('none', array['BFNON']), _bf_prop('ended', array['BFEND']), _bf_prop('later', array['BFLAT']), _bf_prop('mixed', array['BFCHG', 'BFNON']), _bf_prop('good', array['BFCHG']);
select _bf_is((select string_agg(_bf_send(n, h), '; ') from (values ('none', 'email'), ('none', 'whatsapp'), ('ended', 'email'), ('later', 'paper'), ('mixed', 'email'), ('mixed', 'other')) v(n, h)),
              (select string_agg('42501 billing_firm_missing, unchanged', '; ') from generate_series(1, 6)),
              '11 AC-6: emailing and marking sent are refused when any location has no firm, and nothing changes');

-- ── The email's content (AC-3, AC-5, AC-7) ──
select _bf_is(_bf_send('good', 'email'), 'not refused, changed', '11: with a firm, it is sent');
select _bf_is((select payload #>> '{locations,0,billed_by}' from public.email_outbox where about_id = _bf_k('good')), 'E2E New Firm', '11 AC-3: the email names the firm of the day it is sent');
select _bf_is((select string_agg(k, ',' order by k) from public.email_outbox o, jsonb_object_keys(o.payload #> '{locations,0}') k where o.about_id = _bf_k('good')),
              'address,amenities,billed_by,id,maps_url,name,photos_url', '11 AC-7: a location gains the firm''s name and nothing else');
alter table public.proposal_versions disable trigger user;
update public.proposal_versions set sent_on = public.today_ist() - 1 where id = _bf_k('good');
alter table public.proposal_versions enable trigger user;
select _bf_is((select email_client_payload(_bf_k('good'), user_id, '') #>> '{locations,0,billed_by}' from public.staff_users where email = 'bf-one@pulsebay.in'), 'E2E Old Firm',
              '11 AC-5: a version sent before the change still names the old firm');
select _bf_is((select (email_client_payload(_bf_k('good'), user_id, '')::text ~ '34AAAAA0000A1Z5|AAAAA0000A|E2E Bank|000000000001|E2E address')::text from public.staff_users where email = 'bf-one@pulsebay.in'), 'false',
              '11 AC-7: no tax number, bank detail or address of the firm is in it');
-- Sent before this rule existed, on a day without a firm: it can't be emailed again
update public.email_outbox set status = 'skipped', reason = 'x', payload = null, finished_at = now() where about_id = _bf_k('good');
alter table public.proposal_versions disable trigger user;
update public.proposal_versions set sent_on = public.today_ist() - 40 where id = _bf_k('good');
alter table public.proposal_versions enable trigger user;
select _bf_is(_bf_send('good', 'again'), '42501 billing_firm_missing, unchanged', '11 AC-6: emailing again is refused too');

-- ── The sample email, and who can call what (AC-8) ──
select _bf_is((select string_agg(k, ',' order by k) from jsonb_object_keys(email_sample('proposal') #> '{locations,0}') k) || ' ' || (email_sample('proposal') #>> '{locations,0,billed_by}'),
              'address,amenities,billed_by,id,maps_url,name,photos_url Example Firm', '11 FR-5: the sample proposal has a real one''s location fields and a made-up firm');
select _bf_is((select string_agg(k, ',' order by k) from jsonb_object_keys(email_sample('approval_decided')) k), (select string_agg(k, ',' order by k) from jsonb_object_keys(email_sample('approval_requested') - 'terms' || '{"decision": 1, "ready": 1}') k),
              '11: the other samples are as before');
select _bf_is((select string_agg(r || ' ' || has_function_privilege(r, f, 'execute'), ', ' order by r, f) from unnest(array['anon', 'authenticated', 'service_role']) r,
                 unnest(array['public.billing_firm_on(uuid, date)', 'public.proposal_firm_guard()', 'public.email_client_payload(uuid, uuid, text)', 'public.email_sample(text)']) f where has_function_privilege(r, f, 'execute')), null,
              '11 AC-8: no API role can call the inner functions');

rollback;
