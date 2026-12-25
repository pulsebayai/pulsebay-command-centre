-- 06c (AC-1 to AC-6, AC-9 to AC-11, AC-14, AC-15, AC-18 to AC-25): the instant emails in the database.
-- Runs after emails.sql. Run: ./tests/run.sh. Nothing is sent: the shim's net.http_post only writes down the call.
-- Everything here is made up and rolled back at the end. The @pulsebay.in addresses are "ie-..." names that nobody has.
-- `ok` lines are fixed strings; only a failure prints the values. ON_ERROR_STOP is not set here: run.sh passes it.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

begin;

-- ── 0. People and helpers ─────────────────────────────────────────────────────────────
create function public._ie_is(p_got text, p_want text, p_label text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL: % (got: %; want: %)', p_label, coalesce(p_got, 'null'), coalesce(p_want, 'null');
  end if;
  raise notice 'ok  %', p_label;
end $$;
-- What a statement is refused with: the SQLSTATE, and the hint when there is one
create function public._ie_err(p_sql text) returns text language plpgsql as $$
declare h text;
begin
  execute p_sql; return 'not refused';
exception when others then get stacked diagnostics h = pg_exception_hint; return sqlstate || coalesce(nullif(' ' || h, ' '), '');
end $$;
grant execute on function public._ie_err(text) to authenticated;

update public.staff_users set status = 'disabled';   -- only this file's people are active here
insert into auth.users (email) values ('ie-super@pulsebay.in'), ('ie-boss@pulsebay.in'), ('ie-gone@pulsebay.in'), ('ie-one@pulsebay.in'),
  ('ie-two@pulsebay.in'), ('ie-landlord@pulsebay.in');
insert into public.staff_users (user_id, email, full_name, role, status)
select u.id, u.email, v.n, v.r::public.staff_role, v.s::public.user_status
  from auth.users u join (values
    ('ie-super@pulsebay.in', 'Iesuper Example', 'super_admin', 'active'), ('ie-boss@pulsebay.in', 'Ieboss Example', 'super_admin', 'active'),
    ('ie-gone@pulsebay.in', 'Iegone Example', 'super_admin', 'disabled'), ('ie-one@pulsebay.in', 'Ieone Example', 'staff', 'active'),
    ('ie-two@pulsebay.in', 'Ietwo Example', 'staff', 'active'), ('ie-landlord@pulsebay.in', 'Ieland Example', 'landlord', 'active')) v(e, n, r, s) on v.e = u.email;
create function public._ie_u(p text) returns uuid language sql stable security definer set search_path = public as
  $$ select user_id from staff_users where email = 'ie-' || p || '@pulsebay.in' $$;
-- Runs a statement as a signed-in person in the browser's role: 'not refused', or the refusal
create function public._ie_as(p text, p_sql text, p_level text default 'aal2') returns text language plpgsql as $$
declare r text;
begin
  perform _as('ie-' || p || '@pulsebay.in', p_level);
  set local role authenticated;
  r := _ie_err(p_sql);
  reset role;
  perform set_config('request.jwt.claims', '', false);
  return r;
end $$;
-- The one value a query gives that person
create function public._ie_get(p text, p_sql text, p_level text default 'aal2') returns text language plpgsql as $$
declare r text;
begin
  perform _as('ie-' || p || '@pulsebay.in', p_level);
  set local role authenticated;
  execute p_sql into r;
  reset role;
  perform set_config('request.jwt.claims', '', false);
  return r;
end $$;
create function public._ie_set(p_key text, p_value jsonb) returns void language sql as
  $$ insert into public.settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create function public._ie_secret() returns text language sql stable security definer as
  $$ select decrypted_secret from vault.decrypted_secrets where name = 'mailer_secret' $$;
-- A record written straight into the table. p_ago: how long it has waited
create function public._ie_put(p_kind text, p_to text, p_about uuid, p_status text default 'queued', p_ago interval default '0') returns uuid language sql as $$
  insert into public.email_outbox (kind, key, about_id, for_day, user_id, to_email, status, reason, payload, created_at, next_try_at, finished_at)
  values (p_kind, p_kind || ':' || gen_random_uuid(), p_about, public.today_ist(), public._ie_u('one'), p_to, p_status, case when p_status in ('queued', 'sending', 'sent') then null else 'x' end,
          case when p_status in ('queued', 'sending') then '{}'::jsonb end, now() - p_ago, now() - p_ago, case when p_status in ('queued', 'sending') then null else now() end)
  returning id $$;

-- ── 1. The record: new kinds, what each is about, and who can read it (AC-20, AC-25) ──
select _ie_is(_ie_err($$select _ie_put(k, 'client@ie-client.in', gen_random_uuid()) from unnest(array['approval_requested', 'approval_decided', 'proposal']) k$$), 'not refused',
              'the send record takes the three new kinds, with what each is about');
select _ie_is((select string_agg(_ie_err(format('select _ie_put(%L, %L, %s)', k, 'client@ie-client.in', a)), ', ') from
                (values ('proposal', 'null'), ('approval_requested', 'null'), ('test', 'gen_random_uuid()'), ('daily_digest', 'gen_random_uuid()'), ('other', 'gen_random_uuid()')) v(k, a)),
              '23514, 23514, 23514, 23514, 23514', 'an instant email says what it is about, a digest or test does not, and there are no other kinds');
select _ie_is(_ie_err($$select _ie_put('proposal', 'client@example.test', gen_random_uuid())$$) || ', ' || _ie_err($$select _ie_put('proposal', 'client@example.test', gen_random_uuid(), 'skipped')$$),
              '23514, not refused', 'AC-20: the table refuses a proposal email to a made-up address');
select _ie_is(_ie_err($$update public.email_outbox set about_id = gen_random_uuid() where kind = 'proposal' and status = 'queued'$$), '42501', 'what an email is about never changes');
select _ie_put('daily_digest', 'ie-one@pulsebay.in', null, 'sent'), _ie_put('test', 'ie-one@pulsebay.in', null, 'sent');
select _ie_is((select string_agg(p || ' ' || coalesce(_ie_get(p, 'select string_agg(distinct kind, '','' order by kind) from public.email_outbox', l), 'nothing'), '; ' order by n)
                 from (values (1, 'one', 'aal2'), (2, 'super', 'aal2'), (3, 'landlord', 'aal2'), (4, 'one', 'aal1'), (5, 'gone', 'aal2')) v(n, p, l)),
              'one proposal; super approval_decided,approval_requested,daily_digest,proposal,test; landlord nothing; one nothing; gone nothing',
              'AC-25: staff read the records of proposal emails and no others; landlords, half signed-in and disabled people read none');
select _ie_is((select string_agg(key || ' ' || value, ', ' order by key) from public.settings where key in ('approval_emails_on', 'proposal_emails', 'proposal_bounce_to')),
              'approval_emails_on false, proposal_bounce_to "hello@pulsebay.in", proposal_emails "off"', 'AC-22: both switches start off');
select _ie_is((select string_agg(_ie_as('super', format('select set_setting(%L, %L, ''E2E reason'')', k, v), 'fresh'), ', ') from (values ('approval_emails_on', 'true'), ('proposal_emails', '"clients"'), ('proposal_bounce_to', '"x@x.in"')) x(k, v)),
              '42501, 42501, 42501', 'the general settings function refuses these settings');

rollback;
