-- 15 part B (B-1 to B-5): the other super admins are told about every price change.
-- Runs after instant-emails.sql. Run: ./tests/run.sh. Nothing is sent: the shim's net.http_post only writes down the call.
-- Everything here is made up and rolled back at the end. `ok` lines are fixed strings; only a failure prints the values.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

begin;

create function public._tn_is(p_got text, p_want text, p_label text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL: % (got: %; want: %)', p_label, coalesce(p_got, 'null'), coalesce(p_want, 'null');
  end if;
  raise notice 'ok  %', p_label;
end $$;
create function public._tn_try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql; return 'not refused';
exception when others then return sqlstate;
end $$;
grant execute on function public._tn_try(text) to authenticated;
-- Runs a statement as a signed-in person in the browser's role: 'not refused', or the SQLSTATE
create function public._tn_as(p text, p_sql text, p_level text default 'fresh') returns text language plpgsql as $$
declare r text;
begin
  perform _as('tn-' || p || '@pulsebay.in', p_level);
  set local role authenticated;
  r := _tn_try(p_sql);
  reset role;
  perform set_config('request.jwt.claims', '', false);
  return r;
end $$;

update public.staff_users set status = 'disabled';   -- only this file's people are active here
insert into auth.users (email) values ('tn-one@pulsebay.in'), ('tn-two@pulsebay.in'), ('tn-three@pulsebay.in'), ('tn-gone@pulsebay.in'), ('tn-staff@pulsebay.in'),
  ('tn-landlord@pulsebay.in'), ('tn-made-up@example.test'), ('tn-outside@gmail.com');
insert into public.staff_users (user_id, email, full_name, role, status)
select u.id, u.email, v.n, v.r::public.staff_role, v.s::public.user_status
  from auth.users u join (values
    ('tn-one@pulsebay.in', 'Tnone Example', 'super_admin', 'active'), ('tn-two@pulsebay.in', 'Tntwo Example', 'super_admin', 'active'),
    ('tn-three@pulsebay.in', 'Tnthree Example', 'super_admin', 'active'), ('tn-gone@pulsebay.in', 'Tngone Example', 'super_admin', 'disabled'),
    ('tn-staff@pulsebay.in', 'Tnstaff Example', 'staff', 'active'), ('tn-landlord@pulsebay.in', 'Tnland Example', 'landlord', 'active')) v(e, n, r, s) on v.e = u.email;
insert into public.locations (code, name) values ('TNX1', 'E2E Notice Centre');
insert into public.services (code, name, term, price_basis) values ('tn_seat', 'E2E Notice Seat', 'long', 'per_seat'), ('tn_flat', 'E2E Notice Plan', 'long', 'flat');
insert into public.settings (key, value) values ('approval_emails_on', 'true'), ('mailer_url', '"https://abcdefghijklmnopqrst.supabase.co/functions/v1/mailer"') on conflict (key) do update set value = excluded.value;

delete from net.http_request_queue;

create function public._tn_loc() returns uuid language sql stable as $$ select id from public.locations where code = 'TNX1' $$;
create function public._tn_set(p_price bigint, p_from date, p_reason text, p_where uuid default null, p_service text default 'tn_seat', p_notice int default 2, p_gst int default 18) returns text language sql as $$
  select format('select set_tariff(%L, %L, ''month'', %s, ''months'', 2, null, %s, 0, 1, '''', %s, %L, %L)', p_service, p_where, p_price, p_notice, p_gst, p_from, p_reason) $$;
create function public._tn_id(p_price bigint) returns uuid language sql stable as $$ select id from public.tariffs where service_code like 'tn!_%' escape '!' and price_paise = p_price $$;
-- Who has a notice, and how it stands
create function public._tn_mail() returns text language sql stable as $$
  select coalesce(string_agg(concat_ws(' ', split_part(to_email, '@', 1), status, reason), ', ' order by to_email), 'none') from public.email_outbox where kind = 'tariff_changed' $$;
create function public._tn_last() returns jsonb language sql stable as $$
  select payload from public.email_outbox where kind = 'tariff_changed' and user_id = (select user_id from public.staff_users where email = 'tn-two@pulsebay.in') order by created_at desc, ctid desc limit 1 $$;
create function public._tn_values(p_price bigint, p_notice numeric default 2.0, p_gst numeric default 18.00) returns jsonb language sql immutable as $$
  select jsonb_build_object('price_paise', p_price, 'gst_percent', p_gst, 'deposit_kind', 'months', 'deposit_months', 2.0, 'deposit_paise', null, 'notice_months', p_notice,
                            'min_commitment_months', 0, 'min_quantity', 1) $$;

-- ── B-1, B-3: a first price ──
select _tn_is(_tn_as('one', _tn_set(400000, public.today_ist(), 'E2E first price')), 'not refused', 'a super admin sets a first price');
select _tn_is(_tn_mail(), 'tn-three queued, tn-two queued', 'B-1: every other active super admin is told; not the one who did it, staff, a landlord or anyone switched off');
select _tn_is((_tn_last() = jsonb_build_object('kind', 'tariff_changed', 'change', 'set', 'name', 'Tntwo', 'hour', extract(hour from now() at time zone 'Asia/Kolkata')::int, 'ref', 'E2E Notice Seat',
                 'person', 'Tnone Example', 'reason', 'E2E first price', 'service', 'E2E Notice Seat', 'location', null, 'per', 'seat', 'period', 'month', 'day', public.today_ist(),
                 'old', null, 'new', _tn_values(400000)))::text, 'true', 'B-3: who, what, where, from when and why; a first price has nothing before it');
select _tn_is((select string_agg(distinct concat_ws(' ', about_id = _tn_id(400000), counts), ';') from public.email_outbox where kind = 'tariff_changed'), 't {"ref": "E2E Notice Seat"}',
              'the record says which price it is about, and keeps the service''s name');
select _tn_is((select count(*)::text from net.http_request_queue), '1', 'the mailer is called at once, one time');

-- ── B-3: a change, for one location, ending, and cancelling ──
select _tn_is(_tn_as('one', _tn_set(450000, public.today_ist() + 30, 'E2E dearer', null, 'tn_seat', 1, 5)), 'not refused', 'a later price is set');
select _tn_is(concat_ws(' ', _tn_last() ->> 'change', (_tn_last() ->> 'day')::date - public.today_ist(), _tn_last() -> 'old' = _tn_values(400000), _tn_last() -> 'new' = _tn_values(450000, 1.0, 5.00)), 'set 30 t t',
              'B-3: the old and new values, terms included, and the first day');
select _tn_is(_tn_as('one', format('select cancel_scheduled_tariff(%L, ''E2E not now'')', _tn_id(450000))), 'not refused', 'it is cancelled before it starts');
select _tn_is(concat_ws(' ', _tn_last() ->> 'change', (_tn_last() ->> 'day')::date - public.today_ist(), _tn_last() ->> 'reason', _tn_last() -> 'old' = _tn_values(450000, 1.0, 5.00), _tn_last() -> 'new' = _tn_values(400000)), 'cancelled 30 E2E not now t t',
              'B-3: a cancelled price, when it would have started, and the one that carries on');
select _tn_is(_tn_as('one', _tn_set(380000, public.today_ist(), 'E2E own price', _tn_loc())), 'not refused', 'a location gets its own price');
select _tn_is(concat_ws(' ', _tn_last() ->> 'location', _tn_last() -> 'old', _tn_last() -> 'new' = _tn_values(380000)), 'E2E Notice Centre null t', 'B-3: a first price for a location says that there was none before');
select _tn_is(_tn_as('one', format('select end_tariff(%L, %L, ''E2E back to standard'')', _tn_id(380000), public.today_ist() + 5)), 'not refused', 'it is ended');
select _tn_is(concat_ws(' ', _tn_last() ->> 'change', (_tn_last() ->> 'day')::date - public.today_ist(), _tn_last() ->> 'location', _tn_last() -> 'old' = _tn_values(380000), _tn_last() -> 'new'), 'ended 5 E2E Notice Centre t null', 'B-3: an ended price and its last day');
select _tn_as('one', _tn_set(390000, public.today_ist() + 6, 'E2E again', _tn_loc())) as r1 \gset
select _tn_as('one', format('select cancel_scheduled_tariff(%L, ''E2E no'')', _tn_id(390000))) as r2 \gset
select _tn_is(:'r1' || ', ' || :'r2' || ', ' || _tn_as('one', format('select end_tariff(%L, %L, ''E2E ended twice'')', _tn_id(380000), public.today_ist() + 7)), 'not refused, not refused, not refused', 'a price that carries on after a cancelled change is ended again');
select _tn_is(_tn_last() ->> 'reason', 'E2E ended twice', 'and that is told too: one record for each change');
select _tn_as('one', _tn_set(700000, public.today_ist(), 'E2E plan', null, 'tn_flat')) as r1 \gset
select _tn_is(:'r1' || ' ' || (_tn_last() ->> 'per'), 'not refused plan', 'a flat price is per plan, as on proposals');
select _tn_is((select string_agg(n::text, ',') from (select count(*) as n from public.email_outbox where kind = 'tariff_changed' group by user_id) x), '9,9', 'B-1: nine changes, one email each per person');

-- Two earlier prices that end on the same day (one ended by hand, one closed by the next price): cancelling still works, as before
savepoint twins;
select _tn_as('one', _tn_set(500000, public.today_ist(), 'E2E ended by hand', _tn_loc(), 'tn_flat')) as r1 \gset
select _tn_as('one', format('select end_tariff(%L, %L, ''E2E ends'')', _tn_id(500000), public.today_ist() + 9)) as r2 \gset
select _tn_as('one', _tn_set(510000, public.today_ist() + 4, 'E2E starts sooner', _tn_loc(), 'tn_flat')) as r3 \gset
select _tn_as('one', _tn_set(520000, public.today_ist() + 10, 'E2E later', _tn_loc(), 'tn_flat')) as r4 \gset
select _tn_as('one', format('select cancel_scheduled_tariff(%L, ''E2E no'')', _tn_id(520000))) as r5 \gset
select _tn_is(concat_ws(', ', :'r1', :'r2', :'r3', :'r4', :'r5'), 'not refused, not refused, not refused, not refused, not refused', 'B-6: a price is cancelled even when two earlier ones end on the same day');
select _tn_is(_tn_last() #>> '{new,price_paise}', '510000', 'and the notice names the latest of them');
rollback to twins;

-- ── B-2: a refused change ──
create temp table _tn_before as select (select count(*) from public.email_outbox) as mails, (select count(*) from public.tariffs) as prices;
select _tn_is(concat_ws(', ', _tn_as('one', _tn_set(410000, public.today_ist() + 1, '')), _tn_as('one', _tn_set(410000, public.today_ist() + 1, 'E2E no code'), 'aal2'), _tn_as('staff', _tn_set(410000, public.today_ist() + 1, 'E2E staff')),
              _tn_as('landlord', format('select end_tariff(%L, %L, ''E2E landlord'')', _tn_id(400000), public.today_ist()))), '42501, 42501, 42501, 42501', 'no reason, no fresh code, staff and landlords are refused');
select _tn_is((select concat_ws(' ', mails = (select count(*) from public.email_outbox), prices = (select count(*) from public.tariffs)) from _tn_before), 't t', 'B-2: a refused change queues nothing and changes nothing');

-- ── The mailer's side ──
create function public._tn_claim() returns text language sql as $$
  select coalesce(string_agg(distinct split_part(to_email, '@', 1), ', '), 'none') from claim_emails((select decrypted_secret from vault.decrypted_secrets where name = 'mailer_secret'), 20) where kind = 'tariff_changed' $$;
savepoint claim;
update public.settings set value = 'false' where key = 'approval_emails_on';
select _tn_is(_tn_claim(), 'none', 'B-4: turned off after a change, the waiting notices are held');
update public.settings set value = 'true' where key = 'approval_emails_on';
update public.staff_users set role = 'staff' where email = 'tn-three@pulsebay.in';
select _tn_is(_tn_claim(), 'tn-two', 'the mailer takes them for people who are still super admins');
select _tn_is((select string_agg(distinct concat_ws(' ', status, reason), ',') from public.email_outbox where kind = 'tariff_changed' and to_email like 'tn-three%'), 'skipped inactive', 'and skips anyone who no longer is');
rollback to claim;
select _tn_is(_tn_as('two', 'do $x$ begin if (select count(*) from public.email_outbox where kind = ''tariff_changed'') <> 18 then raise exception ''x''; end if; end $x$') || ', '
              || _tn_as('staff', 'do $x$ begin if exists (select 1 from public.email_outbox where kind = ''tariff_changed'') then raise exception ''x''; end if; end $x$'), 'not refused, not refused', 'super admins see the records; staff see none');

-- ── B-4: the switch, and faults ──
savepoint off;
update public.settings set value = 'false' where key = 'approval_emails_on';
select _tn_as('one', _tn_set(420000, public.today_ist() + 1, 'E2E quiet')) as r1 \gset
select _tn_is(:'r1' || ' ' || (select count(*) from public.email_outbox where kind = 'tariff_changed'), 'not refused 18', 'B-4: with the switch off nothing is queued');
rollback to off;
alter function net.http_post(text, jsonb, jsonb, jsonb, integer) rename to http_post_away;
select _tn_as('one', _tn_set(420000, public.today_ist() + 1, 'E2E no call')) as r1 \gset
select _tn_is(:'r1' || ' ' || (select count(*) from public.email_outbox where kind = 'tariff_changed' and status = 'queued'), 'not refused 20', 'B-4: when the mailer can''t be called the price is saved, and the emails wait');
rollback to off;
create or replace function public.email_tariff_payload(p_change text, p_old jsonb, p_new jsonb, p_day date, p_reason text, p_user uuid) returns jsonb language plpgsql as $$ begin raise exception 'E2E broken content'; end $$;
select _tn_as('one', _tn_set(420000, public.today_ist() + 1, 'E2E no content')) as r1 \gset
select _tn_is(:'r1' || ' ' || (_tn_id(420000) is not null) || ' ' || (select string_agg(concat_ws(' ', status, reason), ',') from public.email_outbox where about_id = _tn_id(420000)),
              'not refused true failed content_error,failed content_error', 'B-4: when the content can''t be made the price is saved, and the record says so');
rollback to off;
create or replace function public.address_allowed(p_email text) returns boolean language plpgsql as $$ begin raise exception 'E2E broken queue'; end $$;
select _tn_as('one', _tn_set(420000, public.today_ist() + 1, 'E2E no queue')) as r1 \gset
select _tn_is(:'r1' || ' ' || (_tn_id(420000) is not null) || ' ' || (select count(*) from public.email_outbox where about_id = _tn_id(420000)), 'not refused true 0', 'B-4: even when nothing can be recorded the price is saved');
rollback to off;

-- ── B-5: made-up and outside addresses ──
insert into public.staff_users (user_id, email, full_name, role) select id, email, 'E2E Notice Other', 'super_admin' from auth.users where email in ('tn-made-up@example.test', 'tn-outside@gmail.com');
select _tn_as('one', _tn_set(420000, public.today_ist() + 1, 'E2E addresses'));
select _tn_is((select string_agg(concat_ws(' ', split_part(to_email, '@', 1), status, reason, payload is null), ', ' order by to_email) from public.email_outbox where about_id = _tn_id(420000)),
              'tn-made-up skipped test_address t, tn-outside skipped not_allowed t, tn-three queued f, tn-two queued f', 'B-5: a made-up or outside address is recorded as skipped, without content');
rollback to off;

-- ── A test email, and who may call what ──
select _tn_is(_tn_as('one', 'select send_test_email(''tariff_changed'', ''https://abcdefghijklmnopqrst.supabase.co'')', 'aal2'), 'not refused', 'a super admin can send themselves a sample');
select _tn_is((select concat_ws(' ', to_email, payload ->> 'test', payload ->> 'name', counts ->> 'ref', array(select k from jsonb_object_keys(payload - 'test') k order by 1) = array(select k from jsonb_object_keys(_tn_last()) k order by 1))
                 from public.email_outbox where kind = 'test' and payload ->> 'kind' = 'tariff_changed'), 'tn-one@pulsebay.in true Tnone Custom space t', 'made-up content with exactly a real one''s fields, to the caller only');
select _tn_is((select string_agg(p.proname || ' ' || r, ', ') from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r
                where p.pronamespace = 'public'::regnamespace and p.proname in ('email_tariff_payload', 'queue_tariff_email') and has_function_privilege(r, p.oid, 'execute')), null, 'no API role can call the new functions');
select _tn_is((select count(*)::text from pg_proc where pronamespace = 'public'::regnamespace and proname in ('email_tariff_payload', 'queue_tariff_email')), '2', 'and there are two of them');
select _tn_is((select indexdef from pg_indexes where indexname = 'audit_events_actor_idx'), 'CREATE INDEX audit_events_actor_idx ON public.audit_events USING btree (actor, id DESC)', 'C: the audit log can be read by person quickly');

rollback;
\o
