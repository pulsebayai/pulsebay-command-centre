-- 16 file storage: documents, who opened them, the switch and the timed job (AC-1, 4, 6, 8, 10 to 13, 16: the database side).
-- Runs after customers.sql. Run: ./tests/run.sh. Everything is made up and rolled back at the end.
\set QUIET 1
\set ON_ERROR_ROLLBACK on
\pset tuples_only on
\o /dev/null

begin;

create function public._do_is(p_got text, p_want text, p_label text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL: % (got: %; want: %)', p_label, coalesce(p_got, 'null'), coalesce(p_want, 'null');
  end if;
  raise notice 'ok  %', p_label;
end $$;
-- What a query gives: its one value, or the refusal's code, or the message when there is no code
create function public._do_run(p_sql text) returns text language plpgsql as $$
declare h text; m text; r text;
begin
  execute p_sql into r; return coalesce(r, 'null');
exception when others then get stacked diagnostics h = pg_exception_hint, m = message_text;
  return coalesce(nullif(h, ''), m);
end $$;
grant execute on function public._do_run(text) to authenticated, anon, service_role;
-- As a browser or the files function does it: signed in as a person, at a level, the authenticator code p_age minutes old
create function public._do_as(p_who text, p_sql text, p_level text default 'aal2', p_age int default 0) returns text language plpgsql as $$
declare r text;
begin
  perform _as(p_who || '@example.test', p_level);
  if p_level = 'aal2' then
    perform set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}',
      jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint - p_age * 60)))::text, false);
  end if;
  if p_who = 'nobody' then perform set_config('request.jwt.claims', '', false); set local role anon; else set local role authenticated; end if;
  r := _do_run(p_sql);
  reset role;
  perform set_config('request.jwt.claims', '', false);
  return r;
end $$;
-- As the files function does its own part
create function public._do_srv(p_sql text) returns text language plpgsql as $$
declare r text;
begin set local role service_role; r := _do_run(p_sql); reset role; return r; end $$;
create function public._do_k(p text) returns uuid language sql stable as $$ select nullif(current_setting('do.' || p, true), '')::uuid $$;
grant execute on function public._do_k(text) to authenticated, anon, service_role;
create function public._do_state(p text) returns text language sql stable as $$ select state from documents where id = _do_k(p) $$;

insert into auth.users (email) values ('do-super@example.test'), ('do-check@example.test'), ('do-staff@example.test'), ('do-lord@example.test'), ('do-off@example.test');
insert into public.staff_users (user_id, email, full_name, role, status, kyc_verifier)
select u.id, u.email, v.n, v.r::public.staff_role, v.s::public.user_status, v.k
  from (values ('do-super', 'E2E Docs Super', 'super_admin', 'active', false), ('do-check', 'E2E Docs Verifier', 'staff', 'active', true),
               ('do-staff', 'E2E Docs Staff', 'staff', 'active', false), ('do-lord', 'E2E Docs Lord', 'landlord', 'active', false),
               ('do-off', 'E2E Docs Off', 'staff', 'disabled', true)) v(e, n, r, s, k)
  join auth.users u on u.email = v.e || '@example.test';
select set_config('do.' || split_part(split_part(email, '@', 1), '-', 2), user_id::text, false) from public.staff_users where email like 'do-%';

insert into public.customers (name, owner_id) values ('E2E Docs One', _do_k('staff')), ('E2E Docs Two', _do_k('staff')), ('E2E Docs Shut', _do_k('staff'));
select set_config('do.c' || lower(split_part(name, ' ', 3)), id::text, false) from public.customers where name like 'E2E Docs %';
update public.customers set closed_at = now(), closed_by = _do_k('staff'), closed_reason = 'E2E' where id = _do_k('cshut');
insert into public.legal_entities (customer_id, is_main, company_type) values (_do_k('cone'), true, 'private_limited'), (_do_k('ctwo'), true, 'proprietorship'), (_do_k('cshut'), true, 'llp');
insert into public.legal_entities (customer_id, is_main) values (_do_k('ctwo'), false);
select set_config('do.eone', id::text, false) from public.legal_entities where customer_id = _do_k('cone');
select set_config('do.etwo', id::text, false) from public.legal_entities where customer_id = _do_k('ctwo') and is_main;
select set_config('do.ewhat', id::text, false) from public.legal_entities where customer_id = _do_k('ctwo') and not is_main;
select set_config('do.eshut', id::text, false) from public.legal_entities where customer_id = _do_k('cshut');

create function public._do_start(p_cust text, p_ent text, p_kind text, p_rest text default '''e2e.pdf'', ''application/pdf'', 1000') returns text language sql as $$
  select format('select document_start(_do_k(%L), _do_k(%L), %L, null, %s)', p_cust, p_ent, p_kind, p_rest) $$;
grant execute on function public._do_start(text, text, text, text) to authenticated, anon;

-- ── 1. What exists, and who may see it (AC-12, AC-16) ───────────────────────────────────
select _do_is((select string_agg(r, ', ' order by r) from unnest(array['documents', 'document_files', 'document_access', 'document_overview']) r where to_regclass('public.' || r) is null),
              null, 'the document tables and the view exist');
select _do_is((select value #>> '{}' from settings where key = 'files_mode'), 'off', 'AC-13 files start switched off');
select _do_is(has_table_privilege('authenticated', 'public.document_files', 'select')::text || has_table_privilege('service_role', 'public.document_files', 'select')
           || has_table_privilege('service_role', 'public.documents', 'select') || has_table_privilege('service_role', 'public.document_access', 'select'), 'falsefalsefalsefalse',
              'AC-12 no browser and no key reads where a file is kept');
select _do_is((select string_agg(table_name || '.' || column_name, ', ' order by 1) from information_schema.columns
                where table_schema = 'public' and table_name in ('documents', 'document_access', 'document_overview') and column_name ~ 's3|sha|version_id|key'),
              null, 'AC-12 nothing a browser can read has an S3 name, version, hash or key');

-- ── 2. The switch (FR-7, AC-13) ─────────────────────────────────────────────────────────
select _do_is(_do_as('do-staff', _do_start('cone', 'eone', 'incorporation')), 'files_off', 'AC-13 switched off, nothing can be added');
select _do_is(_do_as('do-staff', $$select set_files_mode('test', 'https://abcdefghijklmnopqrst.supabase.co', 'E2E')$$), 'Only a super admin can turn customer files on or off.', 'staff can''t turn files on');
select _do_is(_do_as('do-super', $$select set_files_mode('test', 'https://abcdefghijklmnopqrst.supabase.co', 'E2E')$$, 'aal2', 11), 'code_not_fresh', 'turning files on needs a fresh code');
select _do_is(_do_as('do-super', $$select set_files_mode('test', 'https://abcdefghijklmnopqrst.supabase.co', ' ')$$), 'Give a reason for the change.', 'and a reason');
select _do_is(_do_as('do-super', $$select set_files_mode('maybe', 'https://abcdefghijklmnopqrst.supabase.co', 'E2E')$$), 'Choose off, test or on.', 'and a known mode');
select _do_is(_do_as('do-super', $$select set_files_mode('test', 'https://example.test', 'E2E')$$), 'Files can only be kept by a hosted Supabase project.', 'and a hosted project''s address');
select _do_is((select count(*)::text from cron.job where jobname like 'files-%'), '0', 'no job runs before files are first turned on');
select _do_is(_do_as('do-super', $$select set_files_mode('test', 'https://abcdefghijklmnopqrst.supabase.co', 'E2E files on')$$), '', 'a super admin turns files on');
select _do_is(_do_as('do-super', $$select set_files_mode('test', 'https://abcdefghijklmnopqrst.supabase.co', 'E2E')$$), 'That is how it is set already.', 'the same choice twice is refused');
select _do_is((select string_agg(value #>> '{}', ' ' order by key) from settings where key in ('files_mode', 'files_url')),
              'test https://abcdefghijklmnopqrst.supabase.co/functions/v1/files', 'the mode and the address are kept');
select _do_is((select reason || ' ' || (actor = _do_k('super')) from audit_events where entity = 'settings' and entity_id = 'files_mode' order by id desc limit 1), 'E2E files on true', 'the change is in the audit log with its reason');
select _do_is((select string_agg(concat_ws(' ', jobname, schedule, command), '; ' order by jobname) from cron.job where jobname like 'files-%'),
              'files-nightly 0 20 * * * select public.files_tick(''nightly''); files-sweep */5 * * * * select public.files_tick(''sweep'')', 'two jobs: every 5 minutes, and 01:30 India time');
select _do_is(_do_as('do-super', $$select set_setting('files_mode', '"on"', 'E2E')$$), 'This setting can''t be changed from the app.', 'the switch can''t be set round its own checks');

-- ── 3. Adding a document (FR-1, FR-2, AC-1) ─────────────────────────────────────────────
select _do_is((select string_agg(k || ' ' || r, ', ') from (select k, _do_as('do-staff', _do_start('cone', 'eone', k)) r
                 from unnest(array['incorporation', 'entity_pan', 'gst', 'udyam', 'signing_authority', 'company_other']) k) q where r !~ '^[0-9a-f-]{36}$'),
              null, 'AC-1 staff can add each kind of company paper');
select _do_is((select string_agg(distinct r, ', ') from (select _do_as('do-super', _do_start('cone', 'eone', k)) r
                 from unnest(array['person_pan', 'aadhaar', 'passport', 'driving_licence', 'voter_id', 'bank_proof', 'photo', '']) k) q),
              'kind_not_yet', 'AC-1 a number instead of a paper, bank papers and photos are refused, for super admins too');
-- 17: people's papers need their person, the tick and the kind of ID (tests/onboarding.sql has the rest)
select _do_is((select string_agg(distinct r, ', ') from (select _do_as('do-super', _do_start('cone', 'eone', k)) r from unnest(array['signatory_id', 'address_proof']) k) q),
              'person_needed', 'AC-1 people''s ID and address papers are refused without their person');
select _do_is(_do_as('do-staff', _do_start('cone', 'eone', 'gst', '''e2e.pdf'', ''application/pdf'', null')) || ' ' || _do_as('do-staff', _do_start('cone', 'eone', 'gst', '''e2e.pdf'', ''application/pdf'', 0'))
           || ' ' || _do_as('do-staff', _do_start('cone', 'eone', 'gst', '''e2e.pdf'', ''application/pdf'', 10485761')), 'file_size file_size file_size', 'no size, an empty file and one byte over 10 MB are refused');
select _do_is((_do_as('do-staff', _do_start('cone', 'eone', 'gst', '''e2e.pdf'', ''application/pdf'', 10485760')) ~ '^[0-9a-f-]{36}$')::text, 'true', 'exactly 10 MB is taken');
select _do_is((select string_agg(distinct r, ', ') from (select _do_as('do-staff', _do_start('cone', 'eone', 'gst', format('''e2e'', %L, 10', t))) r
                 from unnest(array['image/svg+xml', 'text/html', 'application/zip', 'image/heic', '']) t) q), 'file_type', 'only PDF, JPG and PNG');
select _do_is((select string_agg(distinct r, ', ') from (select _do_as('do-staff', _do_start('cone', 'eone', 'gst', format('%L, ''image/png'', 10', n))) r
                 from unnest(array['', '  ', repeat('x', 201), E'a\nb.png']) n) q), 'file_name', 'the file needs a sensible name');
select _do_is(_do_as('do-staff', _do_start('ctwo', 'etwo', 'entity_pan')), 'proprietor_pan', 'AC-1 a proprietor''s PAN is refused');
select _do_is(_do_as('do-staff', _do_start('ctwo', 'ewhat', 'entity_pan')), 'company_type_needed', 'AC-1 and a PAN while the company type isn''t known');
select _do_is(_do_as('do-staff', _do_start('cone', 'etwo', 'gst')), 'Legal entity not found.', 'another customer''s legal entity is refused');
select _do_is(_do_as('do-staff', _do_start('cshut', 'eshut', 'gst')), 'customer_closed', 'a closed customer takes no documents');
select _do_is(_do_as('do-lord', _do_start('cone', 'eone', 'gst')) || ' ' || _do_as('do-off', _do_start('cone', 'eone', 'gst')) || ' ' || _do_as('do-super', _do_start('cone', 'eone', 'gst'), 'aal1'),
              'Only the Pulsebay team can add documents. Only the Pulsebay team can add documents. Only the Pulsebay team can add documents.', 'a landlord, a disabled user and a half signed-in one add nothing');

-- One to follow through; its record
select set_config('do.d1', _do_as('do-staff', _do_start('cone', 'eone', 'incorporation', '''E2E first.pdf'', ''application/pdf'', 1234')), false);
select _do_is((select concat_ws(' ', state, version_no, series_id = id, replaces is null, area, file_name, size_bytes, created_by = _do_k('staff')) from documents where id = _do_k('d1')),
              'uploading 1 t t company E2E first.pdf 1234 t', 'the record holds what was asked for, and who asked');
select _do_is((select (s3_name ~ '^[0-9a-f]{32}$')::text || (position(replace(_do_k('d1')::text, '-', '') in s3_name) = 0) from document_files where document_id = _do_k('d1')), 'truetrue', 'its S3 name is random and says nothing');
select _do_is((select string_agg(type || ' ' || (customer_id = _do_k('cone')) || ' ' || data::text, ', ') from business_events where record_id = _do_k('d1')), 'DOCUMENT_ADDED true {"kind": "incorporation", "version": 1}', 'what happened is recorded without the file''s name');

-- ── 4. The way through, one step at a time (AC-4, AC-5, AC-8) ───────────────────────────
create function public._do_move(p text, p_to text, p_data text default '{}') returns text language sql as $$
  select _do_srv(format('select document_moved(_do_k(%L), %L, %L)', p, p_to, p_data)) $$;
select _do_is(_do_as('do-check', $$select document_open(_do_k('d1'), 'verification', '') ->> 'code'$$), 'document_not_ready', 'AC-4 before the scan a verifier can''t open it');
select _do_is(_do_move('d1', 'review', '{"sha256":"aa"}'), 'uploading', 'it can''t jump past the scan');
select _do_is(_do_move('d1', 'unfinished'), 'uploading', 'an upload isn''t given up in its first 15 minutes');
select _do_is(_do_move('d1', 'scanning', '{"version":"v1","size":1300}'), 'scanning', 'the file has arrived');
select _do_is(_do_move('d1', 'scanning', '{"version":"v2","size":9}'), 'scanning', 'told twice, nothing changes');
select _do_is((select first_version || ' ' || size_bytes from document_files f join documents d on d.id = f.document_id where d.id = _do_k('d1')), 'v1 1300', 'AC-5 the first S3 version is kept, with its real size');
select _do_is(_do_as('do-super', $$select document_open(_do_k('d1'), 'verification', '') ->> 'code'$$), 'document_not_ready', 'AC-4 while it is being scanned not even a super admin can open it');
select _do_is(_do_as('do-check', $$select document_accept(_do_k('d1'))$$), 'document_not_ready', 'or accept it');
select _do_is((_do_move('d1', 'review', '{"sha256":"short"}') like '%file_hash_format%')::text, 'true', 'a hash that isn''t one is refused');
select _do_is(_do_move('d1', 'review', jsonb_build_object('sha256', repeat('a', 64))::text), 'review', 'clean: it waits for review');
select _do_is(_do_move('d1', 'infected'), 'review', 'a late scan result can''t move it back');
select _do_is((select concat_ws(' ', w ->> 'state', w ->> 'content_type', w ->> 'first_version', w ->> 'sha256' = repeat('a', 64), w ? 'file_name', w ? 'customer_id')
                 from (select _do_srv($$select document_work(_do_k('d1'))$$)::jsonb w) q), 'review application/pdf v1 t f f', 'the files function gets what it needs, without the file''s name or the customer');

-- ── 5. Opening (FR-3, AC-6) ─────────────────────────────────────────────────────────────
create function public._do_open(p_who text, p_purpose text, p_words text default '', p_age int default 0, p_doc text default 'd1') returns text language sql as $$
  select coalesce(_do_as(p_who, format('select coalesce(document_open(_do_k(%L), %L, %L) ->> ''code'', ''allowed'')', p_doc, p_purpose, p_words), 'aal2', p_age), '') $$;
create temp table do_seen as select coalesce(max(id), 0) as n from document_access;
select _do_is(_do_open('do-check', 'verification') || ' ' || _do_open('do-super', 'audit'), 'allowed allowed', 'AC-6 a verifier and a super admin can open it');
select _do_is(_do_open('do-staff', 'verification'), 'not_a_verifier', 'AC-6 staff who aren''t verifiers can''t');
select _do_is(_do_open('do-check', 'verification', '', 11), 'code_not_fresh', 'AC-6 nor with an old code');
select _do_is(_do_open('do-check', '') || ' ' || _do_open('do-check', 'curious') || ' ' || _do_open('do-check', 'other', '  '), 'purpose_needed purpose_needed purpose_needed', 'AC-6 nor without a purpose, or "Other" without words');
select _do_is(_do_open('do-check', 'other', 'E2E asked by phone'), 'allowed', '"Other" with words is enough');
select _do_is((select string_agg(concat_ws(' ', s.email, coalesce(a.purpose, '-'), nullif(a.words, ''), a.result), '; ' order by a.id) from document_access a join staff_users s on s.user_id = a.person_id, do_seen where a.id > n),
              'do-check@example.test verification allowed; do-super@example.test audit allowed; do-staff@example.test verification not_a_verifier; do-check@example.test verification code_not_fresh; '
              || 'do-check@example.test - purpose_needed; do-check@example.test - purpose_needed; do-check@example.test other purpose_needed; do-check@example.test other E2E asked by phone allowed',
              'AC-6 every try is recorded, the refused ones too');
select _do_is(_do_open('do-lord', 'verification') || ' ' || _do_open('do-off', 'verification') || ' ' || _do_as('do-super', $$select document_open(_do_k('d1'), 'audit', '')::text$$, 'aal1'),
              'Only the Pulsebay team can open documents. Only the Pulsebay team can open documents. Only the Pulsebay team can open documents.', 'AC-6 a landlord, a disabled user and a half signed-in one are turned away');
select _do_is(_do_as('nobody', $$select document_open(_do_k('d1'), 'audit', '')::text$$), 'permission denied for function document_open', 'AC-6 and so is a visitor');
select _do_is(_do_as('do-check', $$select document_open(gen_random_uuid(), 'audit', '')::text$$), 'Document not found.', 'an unknown document');
-- The verifier has opened 2 so far
insert into document_access (document_id, person_id, purpose, result) select _do_k('d1'), _do_k('check'), 'audit', 'allowed' from generate_series(1, 17);
insert into document_access (document_id, person_id, purpose, result, at) select _do_k('d1'), _do_k('check'), 'audit', 'allowed', now() - interval '61 minutes' from generate_series(1, 5);
select _do_is(_do_open('do-check', 'audit') || ' ' || _do_open('do-check', 'audit') || ' ' || _do_open('do-super', 'audit'), 'allowed too_many_opened allowed', 'AC-6 the 20th in an hour opens, the 21st doesn''t, and another person isn''t held back');
select _do_is(_do_run('update document_access set result = ''allowed''') || ' ' || _do_run('delete from document_access') || ' ' || _do_run('truncate document_access'),
              'The record of who opened a document can''t be changed. The record of who opened a document can''t be changed. The record of who opened a document can''t be changed.', 'AC-12 nobody can change the record, the database owner included');
select _do_is(_do_as('do-super', 'select (count(*) > 0)::text from document_access') || ' ' || _do_as('do-check', 'select count(*) from document_access') || ' ' || _do_as('do-lord', 'select count(*) from document_access'),
              'true 0 0', 'only super admins read who opened what');

-- ── 6. Accept and reject (FR-4, AC-8) ───────────────────────────────────────────────────
select _do_is(_do_as('do-staff', $$select document_accept(_do_k('d1'))$$) || ' ' || _do_as('do-check', $$select document_accept(_do_k('d1'))$$, 'aal2', 11), 'not_a_verifier code_not_fresh', 'accepting is for the same people, with a fresh code');
select _do_is(_do_move('d1', 'accepted', '{"version":"w1","key":"k1"}'), 'review', 'nothing is accepted without a person''s say');
select _do_is(_do_as('do-check', $$select document_accept(_do_k('d1'))$$), 'accepting', 'a verifier accepts it');
select _do_is(_do_as('do-check', $$select document_accept(_do_k('d1'))$$), 'accepting', 'AC-8 asked again, it carries on');
select _do_is(_do_as('do-super', $$select document_reject(_do_k('d1'), 'E2E no')$$), 'document_decided', 'it can''t be rejected any more');
select _do_is(_do_open('do-super', 'audit'), 'allowed', 'it can still be opened while it is being filed');
select _do_is(_do_move('d1', 'accepted', '{"version":"w1"}') || ' ' || _do_state('d1'), 'The accepted copy needs its version and key. accepting', 'the copy''s version and key are both needed');
select _do_is(_do_move('d1', 'accepted', '{"version":"w1","key":"k1"}') || ' ' || _do_move('d1', 'accepted', '{"version":"w2","key":"k2"}'), 'accepted accepted', 'AC-8 filed; told twice, nothing changes');
select _do_is((select concat_ws(' ', accepted_version, key_id, purged_at is null) from document_files where document_id = _do_k('d1')), 'w1 k1 t', 'the accepted copy is the first one, and the original is still to be removed');
select _do_is(_do_as('do-check', $$select document_accept(_do_k('d1'))$$), 'accepted', 'AC-8 accepting what is accepted changes nothing');
select _do_is(_do_move('d1', 'purged'), 'accepted', 'the files function says the d1 file is deleted');
select _do_is((select (purged_at is not null)::text from document_files where document_id = _do_k('d1')), 'true', 'the original is gone');
select _do_is((select (decided_by = _do_k('check'))::text || (decided_at is not null) from documents where id = _do_k('d1')), 'truetrue', 'who accepted it, and when');

select set_config('do.d2', _do_as('do-staff', format('select document_start(_do_k(''cone''), _do_k(''eone''), ''incorporation'', _do_k(''d1''), ''E2E second.pdf'', ''application/pdf'', 10)')), false);
select _do_is((select concat_ws(' ', version_no, replaces = _do_k('d1'), series_id = _do_k('d1')) from documents where id = _do_k('d2')), '2 t t', 'a new version of a document, in the same series');
select _do_is(_do_as('do-check', $$select document_start(_do_k('cone'), _do_k('eone'), 'incorporation', _do_k('d1'), 'x.pdf', 'application/pdf', 10)$$), 'document_replaced', 'two people can''t replace the same version');
select _do_is(_do_as('do-staff', $$select document_start(_do_k('cone'), _do_k('eone'), 'gst', _do_k('d1'), 'x.pdf', 'application/pdf', 10)$$), 'A new version must be the same kind of document for the same legal entity.', 'a new version can''t change kind');
select _do_is(_do_move('d2', 'scanning', '{"version":"v1","size":10}') || _do_move('d2', 'review', jsonb_build_object('sha256', repeat('b', 64))::text), 'scanningreview', 'version 2 waits for review');
select _do_is(_do_as('do-staff', $$select document_reject(_do_k('d2'), 'E2E blurred')$$) || ' ' || _do_as('do-check', $$select document_reject(_do_k('d2'), 'E2E blurred')$$, 'aal2', 11) || ' ' || _do_as('do-check', $$select document_reject(_do_k('d2'), ' ')$$),
              'not_a_verifier code_not_fresh Give a reason for the change.', 'rejecting needs a verifier, a fresh code and a reason');
select _do_is(_do_as('do-check', $$select document_reject(_do_k('d2'), 'E2E blurred')$$) || ' ' || _do_as('do-super', $$select document_reject(_do_k('d2'), 'E2E other')$$), 'rejected rejected', 'AC-8 rejected; again changes nothing');
select _do_is((select reject_reason || ' ' || (decided_by = _do_k('check')) from documents where id = _do_k('d2')), 'E2E blurred true', 'the first reason and person stand');
select _do_is(_do_as('do-check', $$select document_accept(_do_k('d2'))$$) || ' ' || _do_open('do-super', 'audit', '', 0, 'd2'), 'document_decided document_not_ready', 'a rejected file can''t be accepted or opened');
select _do_is(_do_move('d2', 'purged'), 'rejected', 'the files function says the d2 file is deleted');
select _do_is((select (purged_at is not null)::text from document_files where document_id = _do_k('d2')), 'true', 'its deletion is recorded');
select set_config('do.d3', _do_as('do-staff', $$select document_start(_do_k('cone'), _do_k('eone'), 'incorporation', _do_k('d1'), 'E2E third.pdf', 'application/pdf', 10)$$), false);
select _do_is((select concat_ws(' ', version_no, replaces = _do_k('d1')) from documents where id = _do_k('d3')), '3 t', 'after a rejection the same version can be replaced again');
select _do_is(_do_move('d3', 'scanning', '{"version":"v1","size":10}') || ' ' || _do_move('d3', 'infected') || ' ' || _do_as('do-check', $$select document_accept(_do_k('d3'))$$), 'scanning infected document_not_ready', 'AC-4 a virus: it ends there');
select set_config('do.d4', _do_as('do-staff', $$select document_start(_do_k('cone'), _do_k('eone'), 'incorporation', _do_k('d1'), 'E2E fourth.pdf', 'application/pdf', 10)$$), false);
select _do_is(_do_move('d4', 'scanning', '{"version":"v1","size":10}') || ' ' || _do_move('d4', 'unreadable'), 'scanning unreadable', 'AC-4 a file that can''t be scanned ends in its own state');
select set_config('do.d5', _do_as('do-staff', $$select document_start(_do_k('cone'), _do_k('eone'), 'incorporation', _do_k('d1'), 'E2E fifth.pdf', 'application/pdf', 10)$$), false);
alter table documents disable trigger documents_guard;
update documents set created_at = now() - interval '16 minutes' where id = _do_k('d5');
alter table documents enable trigger documents_guard;
select _do_is(_do_move('d5', 'unfinished'), 'unfinished', 'an upload that never came is given up after 15 minutes');

select _do_is(_do_run('delete from documents') || ' ' || _do_run('truncate documents cascade'), 'Document records are kept. Document records are kept.', 'document records can''t be deleted');
select _do_is(_do_run('update documents set customer_id = _do_k(''ctwo'') where id = _do_k(''d1'')') || ' ' || _do_run('update documents set state = ''review'' where id = _do_k(''d2'')') || ' ' || _do_run('update documents set reject_reason = ''E2E changed'' where id = _do_k(''d2'')'),
              'A document''s record can''t be changed. A rejected document can''t become review. A document''s record can''t be changed.', 'nor rewritten');
select _do_is(_do_run('update document_files set first_version = ''v9'' where document_id = _do_k(''d1'')') || ' ' || _do_run('update document_files set sha256 = repeat(''c'', 64) where document_id = _do_k(''d1'')') || ' ' || _do_run('delete from document_files'),
              'Where a file is kept can''t be changed. Where a file is kept can''t be changed. Document records are kept.', 'AC-5 where a file is kept is written once');

-- An upload that failed on the way doesn't stop the same person from trying again
select set_config('do.t1', _do_as('do-staff', _do_start('cone', 'eone', 'udyam')), false);
select _do_move('t1', 'scanning', '{"version":"v1","size":10}');
select _do_move('t1', 'review', jsonb_build_object('sha256', repeat('e', 64))::text);
\set again 'select document_start(_do_k(''cone''), _do_k(''eone''), ''udyam'', _do_k(''t1''), ''x.pdf'', ''application/pdf'', 10)'
select set_config('do.t2', _do_as('do-staff', :'again'), false);
select _do_is(_do_as('do-super', :'again'), 'document_replaced', 'while one person uploads a new version, another can''t start one');
select set_config('do.t3', _do_as('do-staff', :'again'), false);
select _do_is((select string_agg(state || ' ' || version_no, ', ' order by version_no) from documents where series_id = _do_k('t1')), 'review 1, unfinished 2, uploading 3', 'the same person tries again: the first try is given up');

-- ── 7. What the team sees ───────────────────────────────────────────────────────────────
select _do_is(_do_as('do-staff', $$select string_agg(concat_ws(' ', version_no, state, is_latest, added_by_name, decided_by_name, reject_reason), '; ' order by version_no) from document_overview where series_id = _do_k('d1')$$),
              '1 accepted t E2E Docs Staff E2E Docs Verifier; 2 rejected f E2E Docs Staff E2E Docs Verifier E2E blurred; 3 infected f E2E Docs Staff; 4 unreadable f E2E Docs Staff; 5 unfinished f E2E Docs Staff',
              'the list shows every version, the one in use, and who did what');
select _do_is(_do_as('do-lord', 'select count(*) from document_overview') || ' ' || _do_as('do-off', 'select count(*) from document_overview') || ' ' || _do_as('do-staff', 'select count(*) from document_overview', 'aal1'), '0 0 0', 'nobody else sees it');
select _do_is(_do_as('do-staff', 'update documents set state = ''accepted''') || ' ' || _do_as('do-super', 'insert into document_access (document_id, person_id, result) values (_do_k(''d1''), _do_k(''super''), ''allowed'')'),
              'permission denied for table documents permission denied for table document_access', 'a browser writes to neither');

-- ── 8. The timed job (FR-2, FR-6, AC-10, AC-11, AC-13) ──────────────────────────────────
create function public._do_todo() returns text language sql as $$
  select string_agg(k || ' ' || (j ->> 'state'), ', ' order by k) from jsonb_array_elements(_do_srv('select documents_to_do(500)')::jsonb) j join unnest(array['d1', 'd2', 'd3', 'd4', 'd5']) k on _do_k(k) = (j ->> 'id')::uuid $$;
select _do_move('t2', 'purged');
select _do_is(_do_todo(), 'd3 infected, d4 unreadable, d5 unfinished', 'left to do: what still has a file to delete, and nothing that is finished');
select _do_move(k, 'purged') from unnest(array['d3', 'd4', 'd5']) k;
select _do_is(_do_todo(), null, 'and then nothing');
select _do_is((select count(*)::text from jsonb_array_elements(_do_srv('select documents_to_do(500)')::jsonb)), (select count(*)::text from documents where state = 'uploading'), 'uploads that haven''t arrived are looked for');
delete from net.http_request_queue;
select files_tick('sweep');
select _do_is((select string_agg(concat_ws(' ', url, body::text, length(headers ->> 'x-files-secret')), '; ') from net.http_request_queue), 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/files {"action": "sweep"} 64', 'the job calls the files function with its own secret and nothing about a document');
select _do_is(_do_srv(format('select check_files_secret(%L)', (select headers ->> 'x-files-secret' from net.http_request_queue limit 1))) || '|' || _do_srv($$select check_files_secret('wrong')$$) || '|' || _do_srv('select check_files_secret(null)'), '|Not allowed.|Not allowed.', 'only that secret is accepted');
select _do_is((select count(distinct decrypted_secret)::text from vault.decrypted_secrets where name in ('files_secret', 'mailer_secret')), '2', 'and it isn''t the mailer''s');
select _do_is((select string_agg(concat_ws(' ', j ->> 'version', j ->> 'size', j ->> 'key'), ', ') from jsonb_array_elements(_do_srv('select documents_accepted(null, 500)')::jsonb) j where (j ->> 'id')::uuid = _do_k('d1')), 'w1 1300 k1', 'the nightly check gets the accepted files');
select _do_is(_do_srv(format('select documents_accepted(%L, 500)', (select max(id::text) from documents))), '[]', 'page by page, to the end');

create function public._do_checked(p_main text, p_backup text, p_version text default null) returns text language sql as $$
  select _do_srv(format('select documents_checked(%L)', jsonb_build_array(jsonb_build_object('id', _do_k('d1'), 'main', p_main, 'backup', p_backup, 'version', p_version))::text)) $$;
select _do_is(_do_as('do-staff', 'select files_available()::text'), 'true', 'files are available');
select _do_checked('missing', 'ok');
select _do_is(_do_as('do-staff', 'select files_available()::text') || ' ' || _do_open('do-super', 'audit'), 'false files_unavailable', 'AC-10 an accepted file missing from the main bucket: not available, and nothing opens');
select _do_is((select string_agg(document_id::text, ',') from document_files where missing_since is not null), _do_k('d1')::text, 'AC-10 which one is known');
select _do_checked('different', 'ok');
select _do_is(_do_as('do-staff', 'select files_available()::text'), 'false', 'AC-10 a file that came back different isn''t back');
select _do_checked('ok', 'ok');
select _do_is(_do_as('do-staff', 'select files_available()::text') || ' ' || _do_open('do-super', 'audit'), 'true allowed', 'AC-10 back and the same: available again');
select _do_is((select (backup_seen_at is not null)::text || coalesce(backup_problem, '-') from document_files where document_id = _do_k('d1')), 'true-', 'its backup has been seen');
select _do_checked('ok', 'missing');
select _do_is((select (backup_seen_at is not null)::text || backup_problem from document_files where document_id = _do_k('d1')), 'truemissing', 'AC-11 a copy that has gone missing');
select _do_checked('ok', 'none');
select _do_is((select backup_problem from document_files where document_id = _do_k('d1')), 'missing', 'a run without a backup to look at (dev, staging) says nothing about it');
select _do_checked('ok', 'none', 'w7');
select _do_is((select concat_ws(' ', _do_srv($$select document_work(_do_k('d1'))$$)::jsonb ->> 'accepted_version', _do_srv('select documents_accepted(null, 500)')::jsonb #>> '{0,version}', accepted_version) from document_files where document_id = _do_k('d1')),
              'w7 w7 w1', 'AC-10 put back from the backup it has a new S3 version: that one is used, and the first is still on record');
select _do_checked('ok', 'none');
select _do_is(_do_srv($$select document_work(_do_k('d1')) ->> 'accepted_version'$$), 'w7', 'and it stays in use');

-- ── 8b. Alerts (FR-3, FR-4, FR-6, AC-6, AC-11) ─────────────────────────────────────────
update public.staff_users set status = 'disabled' where role = 'super_admin' and email <> 'do-super@example.test';
insert into auth.users (email) values ('do-mail@pulsebay.in');
insert into public.staff_users (user_id, email, full_name, role) select id, email, 'E2E Docs Mail', 'super_admin' from auth.users where email = 'do-mail@pulsebay.in';
insert into public.settings (key, value) values ('approval_emails_on', 'false'), ('mailer_url', '"https://abcdefghijklmnopqrst.supabase.co/functions/v1/mailer"') on conflict (key) do update set value = excluded.value;
create function public._do_mails() returns text language sql as $$
  select coalesce(string_agg(split_part(to_email, '@', 1) || ' ' || status || coalesce(' ' || reason, ''), ', ' order by to_email), 'none') from email_outbox where kind = 'files_alert' $$;
create function public._do_mail() returns jsonb language sql as $$ select payload from email_outbox where kind = 'files_alert' and payload is not null order by created_at desc, ctid desc limit 1 $$;
-- Moves a document's last change back in time, as if hours had passed
create function public._do_age(p text, p_hours int) returns void language sql as $$
  alter table documents disable trigger documents_guard;
  update documents set updated_at = now() - make_interval(hours => p_hours), decided_at = case when decided_at is not null then now() - make_interval(hours => p_hours) end where id = _do_k(p);
  alter table documents enable trigger documents_guard; $$;
create function public._do_new(p text) returns void language plpgsql as $$ begin
  perform set_config('do.' || p, _do_as('do-staff', _do_start('cone', 'eone', 'gst', format('''E2E %s.pdf'', ''application/pdf'', 10', p))), false); end $$;

select _do_checked('ok', 'ok');
select files_alerts();
select _do_is(_do_mails(), 'none', 'all well: no alert');
select _do_checked('missing', 'missing');
select files_alerts();
select _do_is(_do_mails(), 'none', 'with staff emails switched off nothing is queued');
update public.settings set value = 'true' where key = 'approval_emails_on';
delete from net.http_request_queue;
select files_tick('sweep');
select _do_is(_do_mails(), 'do-mail queued, do-super skipped test_address', 'AC-11 switched on: every super admin is told, and the job does it even when there is nothing else to do');
select _do_is((_do_mail() - 'hour')::text, jsonb_build_object('kind', 'files_alert', 'what', 'problems', 'name', 'E2E', 'ref', 'Files', 'n', 1, 'rows', jsonb_build_array(jsonb_build_object(
                'customer', 'E2E Docs One', 'customer_id', _do_k('cone'), 'kind', 'incorporation', 'version', 1, 'problem', 'missing_main')))::text, 'it names the customer and the kind of document, never the file');
select files_tick('sweep');
select _do_is((select count(*)::text from email_outbox where kind = 'files_alert'), '2', 'AC-11 the same problem is told once');
select _do_checked('ok', 'different');
select files_alerts();
select _do_is(_do_mail() #>> '{rows,0,problem}' || (select count(*) from email_outbox where kind = 'files_alert'), 'backup_different4', 'AC-11 another problem is told');
select _do_checked('ok', 'ok');
select files_alerts();
select _do_checked('ok', 'different');
select files_alerts();
select _do_is((select count(*)::text from email_outbox where kind = 'files_alert'), '6', 'put right and wrong again: told again');
select _do_checked('ok', 'ok');
select files_alerts();

select _do_new('a1'), _do_new('a2'), _do_new('a3'), _do_new('a4');
select _do_move(k, 'scanning', '{"version":"v1","size":10}') from unnest(array['a1', 'a2', 'a3', 'a4']) k;
select _do_move(k, 'review', jsonb_build_object('sha256', repeat('d', 64))::text) from unnest(array['a1', 'a3', 'a4']) k;
select _do_as('do-super', $$select document_reject(_do_k('a1'), 'E2E')$$), _do_as('do-super', $$select document_accept(_do_k('a3'))$$), _do_as('do-super', $$select document_accept(_do_k('a4'))$$);
select _do_move('a4', 'accepted', '{"version":"w1","key":"k1"}');
select _do_move('a4', 'purged');
select _do_age(k, 3) from unnest(array['a1', 'a2', 'a3']) k;
select _do_age('a4', 47);
select _do_is((select string_agg(problem, ',') from document_problems()), null, 'nothing is late after 3 hours, or unchecked after 47');
select _do_age(k, 5) from unnest(array['a1', 'a2', 'a3']) k;
select _do_age('a4', 49);
select _do_is((select string_agg(k || ' ' || problem, ', ' order by k) from document_problems() join unnest(array['a1', 'a2', 'a3', 'a4']) k on _do_k(k) = document_id),
              'a1 not_deleted, a2 stuck, a3 stuck, a4 unchecked', 'after 4 hours: a rejected file still there, a scan and a copy that got stuck; after 2 days: a file the nightly check never saw');
select files_alerts();
select _do_is(_do_mail() ->> 'n' || ' ' || jsonb_array_length(_do_mail() -> 'rows'), '4 4', 'one email for them all');
select _do_srv(format('select documents_checked(%L)', jsonb_build_array(jsonb_build_object('id', _do_k('a4'), 'main', 'ok', 'backup', 'missing'))::text));
select _do_is((select problem from document_problems() where document_id = _do_k('a4')), 'backup_late', 'AC-11 24 hours after it was accepted a copy that never came is late');

-- The 21st opening in an hour, told once
select set_config('do.mails', (select count(*)::text from email_outbox where kind = 'files_alert'), false);
insert into document_access (document_id, person_id, purpose, result) select _do_k('d1'), _do_k('super'), 'audit', 'allowed' from generate_series(1, 20);
select _do_open('do-super', 'audit');
select _do_is(_do_mail() ->> 'what' || ' ' || (_do_mail() ->> 'person'), 'opened_many E2E Docs Super', 'AC-6 the first refusal for opening too many is told to every super admin, whoever it was');
select _do_open('do-super', 'audit');
select _do_is(((select count(*) from email_outbox where kind = 'files_alert') - current_setting('do.mails')::int)::text, '2', 'AC-6 and only the first in an hour');

select _do_is(email_payload('monday_summary', _do_k('super')) ->> 'files', '4', 'the Monday summary counts the documents that need attention');
select _do_is(_do_run(format('select kind || (payload ? ''what'') from claim_emails(%L, 1)', (select decrypted_secret from vault.decrypted_secrets where name = 'mailer_secret'))), 'files_alerttrue', 'the mailer takes an alert');
select _do_is(_do_as('do-super', 'select * from document_problems()'), 'permission denied for function document_problems', 'the list of problems is for the emails only');

-- ── 9. Off again, and who may call what (AC-13) ─────────────────────────────────────────
select _do_is(_do_as('do-super', $$select set_files_mode('off', null, 'E2E files off')$$), '', 'files are turned off');
delete from net.http_request_queue;
select files_tick('sweep'), files_tick('nightly');
select files_alerts();
select _do_is((select count(*)::text from net.http_request_queue), '0', 'AC-13 switched off, the jobs call nobody');
select _do_is(_do_open('do-super', 'audit') || ' ' || _do_as('do-super', $$select document_accept(_do_k('d1'))$$) || ' ' || _do_as('do-super', $$select document_check(_do_k('d1'))$$), 'files_off files_off files_off', 'AC-13 nothing opens and nothing moves');
select _do_is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'document%' or p.proname like '%files%') and p.proname not like '\_%' and has_function_privilege('authenticated', p.oid, 'execute')),
              'document_accept, document_accept, document_check, document_open, document_reject, document_start, document_start, document_undo_accept, files_available, set_files_mode', 'a signed-in person can call these and no helper');
select _do_is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'document%' or p.proname like '%files%') and p.proname not like '\_%' and has_function_privilege('anon', p.oid, 'execute')), null, 'a visitor none');

rollback;
