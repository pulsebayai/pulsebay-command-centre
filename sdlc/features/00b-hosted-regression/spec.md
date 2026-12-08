# Spec: Hosted regression on dev (00b)
Intent: ./intent.md · Status: draft · Author: sdlc-architect · Date: 2026-12-08

> Sections owned here: user stories and ACs (draft, for the planner to check against intent), functional and non-functional requirements, data model, existing code, backward compatibility, API/interfaces, proposed architecture changes, risks, out of scope. "Test strategy" is the tester's. Decisions for Sankar are marked **D1–D6** and listed at the end of "Risks".

## User stories & acceptance criteria
Stories: as Sankar, I want hosted dev checked every night against `main`, so that drift, broken hosted settings and slow lists reach me by email before they reach a release. As a role agent, I want one nightly result to read at session start.

**AC-1 Grants (intent metric 1).**
- Given `tests/shim.sql` mimics the hosted default privileges (FR-2) and migration `20261208000007_service_role_grants.sql` does not exist yet, when the `db` job runs, then the new grants checks in `tests/grants.sql` fail, naming the unexpected `service_role` privileges (red check, before the migration).
- Given the migration exists, when the `db` job runs, then every check in `tests/grants.sql` passes, every existing DB check still passes, and every migration runs a second time without error.
- Given the migration exists, when the PR `e2e` job runs on the local Supabase stack, then the whole e2e suite passes with `service_role` holding only the FR-1 grants (proof that the grant list is enough).
- Given Sankar has run `supabase db push --remote` on dev, when the parity check runs, then the "Parity: grants match the migrations" row passes with 0 differences.

**AC-2 First green dev run (intent metric 2; 00a AC-8 in full, and 00a AC-7 for dev).**
- Given the three `DEV_*` secrets and the migration applied on dev, when Sankar dispatches `regression.yml` with `target=dev` on the feature branch, then `guards`, `fixtures`, `auth`, `e2e`, `smoke`, `speed-data` and `hosted` pass, the before/after hash passes, the run-scope teardown reports "ok", and `regression-evidence-dev` is kept about 30 days with the FR-8 summary.
- Smoke against the preview built for dev sends no POST/PUT/PATCH/DELETE to the dev Supabase host and passes FR-8 of 00a.
- Given that run, when Sankar clicks "Re-run all jobs" (attempt 2), then attempt 2 also passes, its rows carry the tag `<run id>-2`, and its evidence is uploaded as `regression-evidence-dev-attempt-2` (N2).

**AC-3 Guards are not vacuous (intent metric 3).**
- Given `E2E_TARGET=dev` and no run-start record for this run, when the run-scope teardown runs, then it throws "Run scope: skipped on dev …" and makes no network call.
- Given `web/dist/build-target.json` names a Supabase URL whose origin differs from `E2E_SUPABASE_URL`, or the file is missing, when the `fixtures` project starts, then the guard refuses with "E2E guard refused: the built app points at …" before any network call; smoke refuses the same way before opening a page.
- Both are tester-owned cases in the `guards` project, so they run on every PR.

**AC-4 Parity (intent metric 4).**
- Given dev matches the migrations, when the nightly runs, then the three parity rows pass: every migration applied, no unrecorded objects, grants match.
- Given a never-merged proof branch with three planted differences (FR-4 "Proof"): a migration file not applied on dev, an object on dev that the migrations don't create, and a grant on dev that the migrations don't make, when it is dispatched against dev, then each parity row fails and names its difference (file name, object line, grant line).
- The comparator's own cases (each difference class, empty input, missing file) pass in the `guards` project on every PR.

**AC-5 Hosted-only checks (intent metric 5).**
- Given dev, when the nightly runs, then the summary has one pass/fail row for each of: public sign-up off, email code on, authenticator (TOTP) on, `admin` function deployed, RLS with real tokens, SMTP sign-in email accepted.
- The SMTP row passes only when `POST /auth/v1/otp` for `regression@pulsebay.in` returns 200. Sankar confirms once, in the session log, that the email arrived.
- On the proof branch, the `admin`, SMTP and RLS rows are shown failing (FR-5 "Proof"). The sign-up, email-code and TOTP rows can't be failed without changing dev's dashboard, so their assertions are proven failing against recorded responses in the `guards` project.

**AC-6 Speed (intent metric 6).**
- Given dev holds 2,000 leads `E2E Speed Co 0001`…`2000` owned by `e2e-speed@example.test`, when the nightly runs, then "Speed: leads list under 3 s" and "Speed: Home under 3 s" each pass with the median of 3 browser loads under 3,000 ms, and the detail shows all three times and the row counts.
- The leads list response holds every lead visible to the signed-in staff fixture. A truncated response fails the row with "list truncated: <n> of <m> rows" (see D2).
- Given the 2,000 leads already exist, when `speed-data` runs again, then it creates 0 leads and 0 activities.

**AC-7 Nightly and failure email (intent metric 7; after merge).**
- Given the workflow on `main`, then 3 consecutive scheduled runs start within 30 minutes of 02:00 IST (cron `30 20 * * *` UTC) and each uploads its evidence.
- Given a dispatch with `prove_failure_email=true`, then the run fails at its first step, before any secret is read, and Sankar's failure email arrives within 15 minutes.
- A dispatched run and a scheduled run never run at the same time (one concurrency group `regression-dev`).

**AC-8 No regressions (intent metric 8).**
- PR CI median ≤ 10 minutes over the last 3 completed code runs; `all-green` passes; every existing DB check passes and the migrations-twice line prints; the existing e2e journeys pass with no test edited to pass; `test:hooks` passes with its floor; `.claude/hooks/*` unchanged.
- Non-fixture `staff_users` rows (including the `regression@pulsebay.in` account) and the existing `bootstrap_super_admins` entries are identical before and after every dev run.

## Functional requirements

### FR-1 Grants migration (builder; needs the schema lock)
File: `supabase/migrations/20261208000007_service_role_grants.sql`. Use exactly this name, whatever the build date. Exact content:

```sql
-- Pulsebay Command Centre — 00b: explicit privileges for the API roles in public
--   * service_role gets exactly the table access the e2e harness needs, and nothing else.
--     Its writes bypass RLS but still fire the version-guard, append-only and audit triggers.
--   * No API role (anon, authenticated, service_role) uses a sequence directly.
--   * Objects that postgres creates in public from now on start with no access for the API
--     roles; every migration grants what it needs explicitly (as all migrations already do).
-- Local stack, CI and hosted projects end in the same state whatever their platform defaults.
-- Runs in one transaction and is safe to run twice.

begin;

-- 1. service_role: start from nothing on every object in public
revoke all on all tables    in schema public from service_role;
revoke all on all sequences in schema public from service_role;
revoke all on all functions in schema public from service_role;

-- 2. Exactly what web/e2e/** needs (spec 00b FR-1); reads also cover the WHERE of each update/delete
grant select, update         on public.settings             to service_role;
grant select                 on public.locations            to service_role;
grant select, update         on public.staff_users          to service_role;
grant select, insert, update on public.staff_invites        to service_role;
grant select, insert, delete on public.staff_user_locations to service_role;
grant select on public.leads, public.lead_activities, public.tariffs, public.audit_events to service_role;
-- As migration 1 granted (the admin edge function and the harness call apply_invite_for_existing)
grant execute on function public.apply_staff_invite(uuid, text), public.apply_invite_for_existing(text) to service_role;

-- 3. Sequences: inserts happen inside security definer functions, as the owner
revoke all on all sequences in schema public from anon, authenticated;

-- 4. Future objects created by postgres in public: no access for the API roles by default
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;

commit;
```

Derivation (re-checked against `web/e2e/**` on 2026-12-08, not copied):

| Table | Needed | Where |
|---|---|---|
| `settings` | select, update | `reset.ts` `readBootstrap`, `ensureBootstrap` |
| `locations` | select | `reset.ts` `locationIdsByCode`; `service.ts` embed `locations(code)` |
| `staff_users` | select, update | `service.ts` snapshot and `fixtureState`; `reset.ts` `staffRow`, align; `run-scope.teardown.ts` |
| `staff_invites` | select, insert, update | `reset.ts` `createInvite`, `revokeOpenInvites`; `service.ts`; `team.spec`; teardown |
| `staff_user_locations` | select, insert, delete | `reset.ts` `alignLocations`; `service.ts` |
| `leads` | select | `leads.spec`, `landlord.spec`, teardown; 00b `speed-data` count and `hosted` speed count |
| `lead_activities` | select | `leads.spec`, teardown; 00b `speed-data` |
| `tariffs` | select | `prices.spec`, teardown |
| `audit_events` | select | `team.spec` |

Not needed: any sequence; `lead_overview` or other views; `delete` on `staff_users` (the invitee goes through `auth.admin.deleteUser`, whose cascade runs as the table owner); inserts into `leads` or `lead_activities` (the speed data goes through `create_lead` and `log_lead_activity` with the staff fixture's token, FR-6).

Other `service_role` users, checked:
- **`admin` edge function** (`supabase/functions/admin/index.ts`): with the service key it calls only `auth.admin.*` (GoTrue, not PostgREST) and `rpc("apply_invite_for_existing")`, which keeps its grant. Unaffected.
- **Triggers** (`handle_new_user` on `auth.users`, audit, version guard, append-only): EXECUTE on a trigger function is checked when the trigger is created, not when it fires, and the bodies are `security definer` or need no privilege. Unaffected.
- **RLS helper functions** (`is_aal2`, `is_staff`, …): `service_role` bypasses RLS, so policies are not evaluated for it. Unaffected.
- **No other caller** of the service key exists in `web/src` (the app never holds it), `supabase/` or `scripts/`.

Effect by environment: on hosted dev (and later staging and prod) it adds the listed grants and removes `TRUNCATE`, `REFERENCES`, `TRIGGER` (and `MAINTAIN` on Postgres 17) from `service_role`. On the local CLI stack it removes the default full access. In the CI shim it reaches the same end state. Rollback: none needed (privileges only, no data); if ever required, a new migration re-grants.

### FR-2 Shim and DB check (tester)
- **`tests/shim.sql`** mimics the hosted default privileges so CI fails the way dev did. Add after the existing lines:
  ```sql
  alter role service_role bypassrls;   -- reset.sh creates the roles without it
  grant usage on schema public to service_role;
  -- Hosted default privileges for objects postgres creates in public (pulsebay-cc-dev, read <date>):
  alter default privileges for role postgres in schema public grant truncate, references, trigger on tables to anon, authenticated, service_role;
  alter default privileges for role postgres in schema public grant update on sequences to anon, authenticated, service_role;
  alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated, service_role;
  ```
  The three `alter default privileges` lines are the documented hosted defaults (Supabase changelog 45329: new projects revoke select/insert/update/delete on tables and usage/select on sequences). Before the tester writes them, Sankar runs the read-only query in FR-9 step 1 on dev; the shim copies what dev shows for `defaclrole = postgres` in `public` (Postgres 16 has no `MAINTAIN`, so it is left out). A differing result goes to the architect, not into the shim silently.
- **`tests/grants.sql`** (new file, added to the loop in `tests/run.sh` after `tests/leads.sql`; `MIN_CHECKS` in `tests/db-junit.mjs` raised by the number of new checks). Checks, each one `_t` line:
  1. `service_role`'s privileges on relations in `public` (from `aclexplode(coalesce(relacl, acldefault('r', relowner)))`, relkinds `r, p, v, m, f`) equal exactly the 15 pairs of FR-1, and none elsewhere. On failure the message lists the extra and missing pairs.
  2. `service_role` has no privilege on any sequence in `public`.
  3. `service_role` can execute exactly `apply_staff_invite(uuid, text)` and `apply_invite_for_existing(text)` among functions in `public` (direct grants, not via PUBLIC; plus `parity_manifest()` only if D1 = A).
  4. `anon` has no privilege on any relation or sequence in `public`; `authenticated` has only SELECT on relations and nothing on sequences.
  5. `pg_default_acl` rows for `defaclrole = 'postgres'` in `public` grant nothing to `anon`, `authenticated` or `service_role`.
  6. Behaviour as `service_role` (`set role service_role`): `update staff_users` on one row succeeds and writes an `audit_events` row with `actor` null; `delete from tariffs` and `update audit_events` are refused with "permission denied"; `insert into leads` is refused.
- Red before FR-1, green after (AC-1). No existing check in `tests/{foundation,settings,leads}.sql` is edited.

### FR-3 Carried fixes from 00a
- **N2a: run id per attempt** (tester, `web/e2e/helpers/run-tag.ts`). `runId()`: `E2E_RUN_ID` if set; else, when `GITHUB_RUN_ID` is set, `${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT || "1"}`; else `local-<epoch>`. The company, mobile and email rules are unchanged (the mobile takes the last 8 digits of the id's digits, so each attempt differs). `isRunTagged` is unchanged. The `ci.yml` e2e job picks this up with no workflow change.
- **N2b: leftover scheduled price** (tester, `web/e2e/specs/prices.spec.ts`). Before reading `before`, the super test reads (service) the all-locations monthly `dedicated_workstation` versions with `effective_from > today`:
  - each whose `created_by` is a fixture user and whose `reason` starts with `E2E scheduled price ` is a leftover from an earlier failed attempt. Cancel it through the UI (History → reason `E2E cleanup <run id>` → "Cancel this scheduled price" → code), latest first;
  - any other scheduled version fails the test, naming its id, start date and reason. A real scheduled price is never cancelled;
  - `before` is read after the clean-up. The `Scheduled` row locator is filtered by this run's reason.
- **N2c: evidence per attempt** (builder, `regression.yml`): the artifact is `regression-evidence-dev` on attempt 1 and `regression-evidence-dev-attempt-<n>` on attempt n > 1, so attempt 1's evidence is kept. The summary writes `- Run attempt: <n>` under the run URL when `GITHUB_RUN_ATTEMPT` > 1.
- **N3: the built app's Supabase URL.**
  - Builder, `web/vite.config.ts`: a small inline plugin that, on `vite build`, writes `dist/build-target.json` = `{"supabaseUrl": <origin of VITE_SUPABASE_URL, or "">, "appEnv": <VITE_APP_ENV or "dev">}`. Origin only, no path, no key. Nothing else in the build changes.
  - Tester, `web/e2e/fixtures/guard.ts`: new `guardBuild({ supabaseUrl, distDir })`, called by `fixtures.setup.ts` right after `guard()` and before `recordRunStart()`. It refuses when `E2E_BASE_URL` is set (remote app targets come in 00c), when `web/dist/build-target.json` is missing or unparsable, or when its origin differs from the origin of `E2E_SUPABASE_URL`. File reads only; no network.
  - Tester, `web/e2e/smoke/smoke.spec.ts`: `SUPABASE_ORIGIN` comes from `web/dist/build-target.json` when `E2E_BASE_URL` is unset (still self-contained: `node:fs` only). If `E2E_SUPABASE_URL` is also set and differs, smoke fails before opening a page. With `E2E_BASE_URL` set, smoke keeps today's env fallback (00c replaces it with a GET of `<base>/build-target.json`).
- **Run scope on dev** (tester, `run-scope.teardown.ts`): when `E2E_TARGET=dev` and there is no run-start record, or it belongs to another run id or URL, throw `Run scope: skipped on dev (the fixtures project recorded no run start for this run)` instead of logging. `local` keeps today's skip (guard.spec's child run depends on it). Non-local/dev targets keep the skip.

### FR-4 Migration parity
**What is compared.** One read-only catalog query, `tests/parity/manifest.sql` (tester-owned), returns one text line per fact, sorted. It runs unchanged on the reference and on dev. Scope: schema `public` (objects not owned by an extension), plus triggers on `auth.users` whose function is in `public`, plus `supabase_migrations.schema_migrations`. Supabase-managed schemas and roles are out of scope. Line shapes:

| Section | Line |
|---|---|
| migrations | `migration <version>` |
| objects | `relation <name> kind=<relkind> owner=<role> rls=<t/f> force=<t/f>` |
| | `column <table>.<column> <format_type> notnull=<t/f> default=<pg_get_expr or none> identity=<a/d/-> generated=<s/->` |
| | `constraint <table>.<name> md5=<md5(pg_get_constraintdef)>` · `index <table>.<name> md5=<md5(pg_get_indexdef)>` |
| | `view <name> md5=<md5(pg_get_viewdef(oid, true))>` · `sequence <name> <type> start=<n> increment=<n> cycle=<t/f>` |
| | `policy <table>.<name> cmd=<c> permissive=<t/f> roles=<sorted> using=<md5> check=<md5>` |
| | `function <name>(<identity args>) returns <result> lang=<l> secdef=<t/f> volatility=<v> config=<proconfig> owner=<role> body=<md5(prosrc)>` |
| | `trigger <schema>.<table>.<name> enabled=<tgenabled> md5=<md5(pg_get_triggerdef)>` (non-internal) · `type <name> kind=<typtype> labels=<enum labels in order>` |
| grants | `grant <relation|sequence|function|schema> <name> to <grantee|PUBLIC>: <privilege>` from `aclexplode(coalesce(acl, acldefault(<kind>, owner)))`, every grantee except the owner |
| | `default <tables|sequences|functions> in public for postgres to <grantee>: <privilege>` from `pg_default_acl` |

Bodies, view and policy expressions are hashed (`md5`), so the evidence carries no source text. No row data is read except migration versions.

**Reference.** In the regression job, a throwaway local Supabase (`supabase/setup-cli` pinned as in `ci.yml`, CLI 3.5.0, `[db] major_version = 17` like dev, same `-x` list as `ci.yml`) is started in the background at the job's start. It applies the migrations and `seed.sql`. Then `psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -At -f tests/parity/manifest.sql > web/test-results/parity/reference.txt`. `supabase/migrations/*.sql` versions are listed into `web/test-results/parity/files.txt`.

**Dev side: catalog access route (D1).** The service key can't read the catalog through REST. Options:

| | A. Read-only RPC | **B. Read-only database role (recommended)** | C. Management API / CLI token |
|---|---|---|---|
| How | Migration `20261208000008_parity_manifest.sql`: `public.parity_manifest() returns setof text`, plpgsql, `stable security definer set search_path = public`, body = the manifest query (with `to_regclass` guarding `supabase_migrations`); `revoke all … from public, anon, authenticated; grant execute … to service_role`. `hosted/parity.spec.ts` calls it with `service()`. | Sankar creates `parity_reader` once per environment (FR-9 step 4): `login`, read-only by default, `statement_timeout 30s`, `usage` on `supabase_migrations` + `select` on `schema_migrations` only. Catalogs are readable by any role. The workflow runs the same `manifest.sql` with `psql "$DEV_PARITY_DB_URL"` through the Supavisor session pooler (IPv4; the direct host is IPv6-only on free projects). | A personal access token (`SUPABASE_ACCESS_TOKEN`): `supabase migration list --remote`, `db diff`, or `POST /v1/projects/{ref}/database/query`. |
| New secret | none (uses `DEV_SUPABASE_SERVICE_ROLE_KEY`) | `DEV_PARITY_DB_URL` (reads catalog and migration history; no table data, no writes) | `SUPABASE_ACCESS_TOKEN`: account-wide, can run any SQL as `postgres`, change auth settings, delete projects |
| Ships to prod | a function that lists the schema to `service_role` (low sensitivity) | nothing; the role is created by hand where wanted | nothing |
| Schema lock | a second migration: the lock text must be widened | none beyond FR-1 | none |
| Manual steps | none | one SQL snippet + one secret per environment; password rotation | one token |
| Later prod parity (00c) | impossible without the prod service key, which no CI job may hold | possible with a prod `parity_reader` (catalog only) | possible, but the token is far too powerful |
| Self-trust | the function reports on itself (an edit on dev shows as its own body hash) | none | none |
| Risk | low | low; [Likely] Supavisor accepts `parity_reader.<ref>`, proven by the first dispatch | high: rejected for the same reason as 00a option 4 |

**Recommendation: B.** Least power for the new secret, no prod-shipped function, no second migration, and it can later prove prod parity without the prod service key. **Fallback: A** if the pooler connection fails on the first dispatch (log `Blocked - needs architect`). C is not recommended.

With B, a workflow step (FR-7) writes `web/test-results/parity/dev.txt`; on a connection failure it writes the error to `dev.error.txt` and continues, so the parity rows fail with the reason. With A, `parity.spec.ts` writes `dev.txt` itself.

**Comparison** (tester): `web/e2e/helpers/parity.ts` (pure, no network) and `web/e2e/hosted/parity.spec.ts` (project `hosted`, reads `E2E_PARITY_DIR`, default `test-results/parity`). Three tests, titled exactly as the summary rows:
1. **"Parity: every migration applied"**: dev `migration` lines equal `files.txt`. Names each file "not applied on dev" and each version "applied on dev but has no file".
2. **"Parity: no unrecorded objects"**: dev object lines equal the reference's. Names each line "on dev only" (unrecorded) or "missing on dev".
3. **"Parity: grants match the migrations"**: same for `grant` and `default` lines.

Each failure lists up to 20 differences plus the total. A missing or empty input file fails all three with its reason. The detail annotation holds the counts ("7 of 7 migrations"; "0 differences in 612 lines"). The comparator's cases (each class missing/extra, ordering-insensitive, empty, missing file) run in the `guards` project (no browser, no network).

**Proof (AC-4)**, on a never-merged branch based on the feature branch, dispatched against dev, then closed. Every plant is on the reference side, so dev is never changed:
1. **A migration file not applied:** add `supabase/migrations/20991231000099_parity_proof.sql` (`create table if not exists public.zz_parity_proof (id int);`). The reference applies it; dev doesn't. Row 1 names the file; row 2 names the table as "missing on dev". Sankar must never `db push` from this branch.
2. **An unrecorded object on dev:** a proof-only step drops `public.norm_company(text)` from the local reference before the manifest, so dev appears to carry an extra function. Row 2 names it.
3. **An extra grant on dev:** a proof-only step revokes `select on public.audit_events from service_role` on the reference. Row 3 names the grant as "on dev only".

If Sankar prefers a real plant on dev (D5), he adds and later removes a harmless object and grant in the SQL editor (`create function public.zz_probe() returns int language sql as 'select 1'`; `grant select on public.holidays to service_role`), never a grant to `anon` or `authenticated`.

**Fallback (intent):** if parity runs long, the planner may move row 2 ("no unrecorded objects") to 00c. Rows 1 and 3 stay in 00b. The manifest query is written in full either way; only row 2's test and proof move.

### FR-5 Hosted-only checks (tester; `web/e2e/hosted/hosted.spec.ts`, project `hosted`)
None needs a Management API token. Each test title is the summary row name. Anon-key calls use Node `fetch`, never Playwright's `request` fixture.

| Row (test title) | How | Secret | Can fail on the proof branch? |
|---|---|---|---|
| Hosted: public sign-up off | `GET {url}/auth/v1/settings` (anon key): 200 and `disable_signup === true` | anon | no (dashboard); recorded-response case in `guards` |
| Hosted: email code on | same response: `external.email === true` | anon | no; recorded-response case |
| Hosted: authenticator (TOTP) on | the `auth` project passed, and the saved staff token's claims have `aal = "aal2"` and an `amr` entry `totp` | none new | no; recorded-token case |
| Hosted: admin function deployed | `OPTIONS {url}/functions/v1/admin` → 200, and `POST` with only the anon key → 401 (`verify_jwt` on) | anon | yes: proof branch points at `admin-parity-proof-missing` |
| Hosted: RLS with real tokens | anon key alone: `GET rest/v1/leads` is not 200-with-rows (expect 401/403, code 42501); landlord token: 200 and `[]` from `leads`, `lead_overview`, `lead_activities`, `short_term_enquiries`, `settings`, `staff_invites`, `audit_events`; staff token: 200 and ≥ 1 lead (positive control) | anon | yes: proof branch expects 0 rows for the staff token |
| Hosted: SMTP sign-in email accepted | `POST {url}/auth/v1/otp` `{email: "regression@pulsebay.in", create_user: false}` (anon key) → 200. GoTrue sends synchronously through the dev SMTP (SES) and answers 500 if sending fails | anon | yes: proof branch uses an address with no account (422) |

- `regression@pulsebay.in` is a Pulsebay-owned alias (intent decision 9), not a fixture. It is never in `users.ts` and never touched with the service key. The run-scope rules and the before/after hash cover its `staff_users` row (unchanged).
- The account comes from Sankar's super-admin invite on dev (FR-9 step 3). Role: **D3**, recommended landlord at HQ (least privilege; the nightly code lands in a shared mailbox).
- One email a night stays far below the hosted email limits. No `.test` address is ever emailed: the sign-in OTP interception stays as in 00a.

### FR-6 Speed (tester; projects `speed-data` and `hosted`)
**Data, created once.**
- New fixture user **`e2e-speed@example.test`**, "E2E Speed Owner", role staff, no locations (D6). The reset creates and aligns it like the staff fixture (invite, then `createUser`). It never signs in, so it has no MFA factor. It is added to `users.ts` (so the guard and the run-scope fixture rules cover it) but not to `roleKeys`.
- Project **`speed-data`** (`web/e2e/speed/speed-data.setup.ts`; depends on `auth`; defined only when `E2E_TARGET=dev`):
  1. Reads the existing speed leads (service: `leads` where `owner_id` = the speed fixture and `company` like `E2E Speed Co %`).
  2. For each missing number n in 0001…2000, calls `create_lead` **with the staff fixture's saved token** (`rpcAs`), so `require()`, the duplicate check, `log_event` and the audit trigger all run: `{contact_name: "Speed Lead <n>", company: "E2E Speed Co <n>", email: "speed-<n>@example.test", source: <first active lead_source by sort>, service_codes: [<first active long-term service>], owner_id: <speed fixture>, next_followup: today_ist + (n mod 60) days}`. No mobile. `p_duplicates_checked = false`.
  3. For each speed lead with no activity, calls `log_lead_activity(lead, "call", "no_answer", "Speed data", <its next_followup>)` with the staff token, so `lead_overview` has history to aggregate.
  4. Concurrency 4. Resumable: a run that stops part-way is finished by the next. A complete set costs one read.
- The leads stay (append-only history, no purge). As dates pass they turn overdue and later close-or-extend, which is the realistic worst case for Home.
- **Run scope** (tester, `run-scope.teardown.ts`): a lead passes if it is run-tagged, or if its company matches `^E2E Speed Co \d{4}$`, its `owner_id` is the speed fixture and its `created_by` is a fixture user. A `lead_activities` row passes if its lead passes.

**Measurement** (`web/e2e/hosted/speed.spec.ts`, project `hosted`, depends on `speed-data`; staff storageState):
- Two tests, **"Speed: leads list under 3 s"** (`/leads`) and **"Speed: Home under 3 s"** (`/`). Each does 3 loads, each in a new page, with no clock install.
- Timer: in the page, `performance.now()` at the first animation frame where the ready condition holds (`page.waitForFunction(…, { polling: "raf" })`), which is milliseconds from navigation start. Ready for `/leads`: the "All open (<N>)" control shows N = the service count of open leads. Ready for Home: the overdue, today and flagged counts show digits (not "–").
- Completeness: a `page.on("response")` listener counts the rows in the `rest/v1/lead_overview` response; it must equal the service count of all leads. If not, the test fails with "list truncated: <n> of <m> rows" (D2).
- Pass: median of the 3 loads < 3,000 ms. Detail annotation: `median 1,840 ms (1,790 / 1,840 / 2,100); 2,014 rows`.
- Measured from a GitHub-hosted runner, so network latency to dev's region is included (pessimistic for users in India; see Risks).

### FR-7 Regression workflow (builder; `.github/workflows/regression.yml`)
- **Triggers:** `schedule: - cron: "30 20 * * *"` (20:30 UTC = 02:00 IST next day) and `workflow_dispatch` with inputs `target` (choice `[dev]`) and `prove_failure_email` (boolean, default false).
- **Target:** `env.TARGET: ${{ inputs.target || 'dev' }}` (schedule has no inputs).
- **Concurrency:** `group: regression-${{ inputs.target || 'dev' }}`, `cancel-in-progress: false`. Without the `|| 'dev'`, scheduled runs would get group `regression-` and could overlap a dispatch, hitting the hosted rate limit.
- **Timeout:** `timeout-minutes: 40` (the first `speed-data` run adds about 5–10 minutes).
- **Steps, in order:**
  1. If `inputs.prove_failure_email`: `echo "::error::Deliberate failure to prove the failure email"; exit 1`. This runs before checkout, so no secret is read.
  2. Checkout (`persist-credentials: false`); `supabase/setup-cli` (same SHA and version as `ci.yml`); start the local reference stack in the background (as in `ci.yml`).
  3. Node, `npm ci`, the Playwright browser cache (as `ci.yml`), Chromium.
  4. "Check dev is up" (unchanged).
  5. Wait for the local stack (as `ci.yml`, 6 minutes).
  6. **Parity manifests:** `files.txt` and `reference.txt` (FR-4). With D1 = B, `dev.txt` from `psql "$DEV_PARITY_DB_URL"`, with the secret in this step's `env` only; on failure, `dev.error.txt` with the psql error text and no URL. Always continues.
  7. Build (unchanged; writes `dist/build-target.json`).
  8. E2E tests (unchanged env, plus `E2E_PARITY_DIR`). The service key stays in this step only.
  9. `always()`: summary with the FR-8 `--hosted-row` list; upload the evidence (FR-3 N2c name) including `web/test-results/parity/` (`*.txt`, no secrets), `retention-days: 30`.
- `psql` comes from the runner image (`psql --version || sudo apt-get install -y postgresql-client`).
- **Playwright config** (tester): projects `speed-data` (depends on `auth`) and `hosted` (depends on `auth` and `speed-data`) exist only when `E2E_TARGET=dev` (config-level, so no `skip` is added). `globalTimeout` is 25 minutes when `E2E_TARGET=dev`, 12 otherwise.
- `ci.yml` is unchanged.

### FR-8 Summary (builder; `scripts/regression-summary.mjs`)
- New repeatable argument `--hosted-row "<name>"`. When at least one is given, after the suite rows write:
  ```
  ## Hosted checks (<target>)
  | Check | Result | Detail |
  ```
  One row per `--hosted-row`, in argument order. Result is `pass` or `fail` from the Playwright test in project `hosted` whose title equals the name exactly (`fail` for failed, timed out or interrupted; `skipped` counts as fail). Detail is the test's annotation of type `detail`, else the first line of its error (ANSI removed, ≤ 200 characters), else "—". A name with no matching test gives `| <name> | missing — counted as failed | — |`.
- Failed hosted rows join the "Failed tests" list as `- hosted: <name>` under the 20-name cap.
- `- Run attempt: <n>` under the run URL when `GITHUB_RUN_ATTEMPT` > 1.
- `regression.yml` passes the 11 names in this order: "Parity: every migration applied", "Parity: no unrecorded objects", "Parity: grants match the migrations", "Speed: leads list under 3 s", "Speed: Home under 3 s", "Hosted: public sign-up off", "Hosted: email code on", "Hosted: authenticator (TOTP) on", "Hosted: admin function deployed", "Hosted: RLS with real tokens", "Hosted: SMTP sign-in email accepted".
- Still always exits 0; no other output changes. Tests first in `tests/tools/regression-summary.test.mjs`.

### FR-9 Owner steps (Sankar; plain English goes in the plan and README)
1. **Before the shim is written:** read-only queries in dev's SQL editor; paste the output (no keys) for the tester:
   ```sql
   select c.relname, a.grantee::regrole, a.privilege_type
     from pg_class c join pg_namespace n on n.oid = c.relnamespace,
          aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    where n.nspname = 'public' and a.grantee in ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole)
    order by 1, 2, 3;
   select defaclrole::regrole, defaclnamespace::regnamespace, defaclobjtype, defaclacl from pg_default_acl order by 1, 2, 3;
   select version, name from supabase_migrations.schema_migrations order by 1;
   ```
   If the third query doesn't list all six migrations (some were pasted into the SQL editor), Sankar records them with `supabase migration repair --status applied <version> --remote` before the first parity run.
2. **After FR-1 is reviewed:** `supabase db push --remote` on dev from the feature branch. From then on the file can never be edited.
3. **Invite `regression@pulsebay.in`** on dev from the Team page (role per D3). Set up the alias so its mail reaches a Pulsebay mailbox.
4. **D1 = B:** generate a password in Terminal (`openssl rand -base64 32`, never pasted into chat), then in dev's SQL editor:
   ```sql
   create role parity_reader login password '<generated>';
   alter role parity_reader set default_transaction_read_only = on;
   alter role parity_reader set statement_timeout = '30s';
   grant usage on schema supabase_migrations to parity_reader;
   grant select on supabase_migrations.schema_migrations to parity_reader;
   ```
   Then `gh secret set DEV_PARITY_DB_URL` with the session pooler URL from the dashboard's Connect panel, user `parity_reader.jaqwsprupfztbsondmpc`, `?sslmode=require`. The role is deliberately outside the migrations (a password can't live in the repo); roles are outside parity's scope.
5. **GitHub email:** github.com → Settings → Notifications → Actions: Email on, "Only notify for failed workflows". Scheduled-run emails go to the user who last changed the cron line, so Sankar's merge of this PR makes him the recipient. Dispatched runs notify the user who dispatched them.
6. Dispatches: the first green run, attempt 2, the proof branch, and `prove_failure_email=true` after merge.

## Non-functional requirements
- **Duration:** typical nightly ≤ 25 minutes (estimate 15–20: about 3 minutes of setup with the local stack overlapping, 8–10 minutes of e2e against dev, about 2 minutes for hosted and speed). The first `speed-data` run adds 5–10 minutes. Job timeout 40.
- **Actions minutes** (inference; check before merge): nightly about 17 billable minutes × 30 ≈ 510 a month. PR CI is about 14 billable minutes per code run (each job rounds up to a minute: changes 1, web 3, db 2, e2e 6, summary 1, all-green 1), so about 40 code runs ≈ 560. Total ≈ 1,100 of the 2,000 minutes included for private repos on GitHub Free. With a $0 spending limit, Actions stop when the minutes run out, which would also stop PR CI. How to check: github.com → the account or org that owns `pulsebay-command-centre` → Settings → Billing and licensing → Usage, filtered to Actions; per run, `gh run view <id> --json jobs --jq '.jobs[] | {name, startedAt, completedAt}'`. [Uncertain] the billing API path differs by account type, so the web page is the source of truth.
- **Security:**
  - the service key stays only in the E2E step's env;
  - `DEV_PARITY_DB_URL` (D1 = B) only in the parity step's env;
  - no secret in `VITE_*`, `build-target.json`, artifacts or logs;
  - parity files hold schema facts and md5 hashes only;
  - `prove_failure_email` fails before checkout;
  - no grant is added for `anon` or `authenticated`;
  - every `service_role` write still fires the triggers.
- **Privacy:** made-up data only; `@example.test` for every fixture, including `e2e-speed` and the `speed-NNNN` lead emails; the only real address is the Pulsebay alias, which receives a sign-in code and nothing else; no mobiles in speed data.
- **Reliability:** `retries: 0`; one lane per target; hosted verifications per run stay about 15–20 (FR-5 adds none; `/otp` counts against the email limit, not verifications).
- **Accessibility / UX:** none (no user-facing change).

## Data model changes
Needs the schema lock (held by 00b: "service_role grants migration").
- **`20261208000007_service_role_grants.sql`** (FR-1): privileges only. No tables, columns, RLS or policies change, and no data.
- **Only if D1 = A:** `20261208000008_parity_manifest.sql`, adding `public.parity_manifest() returns setof text` (FR-4). The orchestrator must then widen the roadmap's lock text with Sankar's OK.
- No change to `lead_overview`, so it is not recreated.

## Existing code affected
| File | Change | Owner | Coverage today |
|---|---|---|---|
| `supabase/migrations/20261208000007_service_role_grants.sql` | new | builder | new `tests/grants.sql` |
| `tests/shim.sql`, `tests/run.sh`, `tests/db-junit.mjs` (`MIN_CHECKS`), `tests/grants.sql` | mod / new | tester | DB checks run twice |
| `tests/parity/manifest.sql` | new | tester | proof run + comparator cases |
| `web/e2e/helpers/run-tag.ts` | N2a | tester | every e2e journey |
| `web/e2e/specs/prices.spec.ts` | N2b clean-up (assertions unchanged, never loosened) | tester | itself |
| `web/e2e/fixtures/{guard,guard.spec,users,reset,run-scope.teardown}.ts`, `fixtures.setup.ts`, `smoke/smoke.spec.ts` | N3, run scope on dev, speed fixture | tester | `guards`, fixtures, smoke |
| `web/e2e/playwright.config.ts` | dev-only projects, dev `globalTimeout` | tester | — |
| `web/e2e/{speed,hosted}/**`, `web/e2e/helpers/parity.ts` | new | tester | new |
| `web/vite.config.ts` | `build-target.json` plugin | builder | `guards` N3 cases; build in CI |
| `.github/workflows/regression.yml` | FR-7 | builder | `repo-config.test.mjs` (checkout credentials); dispatch runs |
| `scripts/regression-summary.mjs`, `tests/tools/regression-summary.test.mjs` | FR-8 | builder / tester | tool tests |
| `README.md` (setup and regression sections: FR-9, nightly, failure emails, `parity_reader`) | mod | builder | `repo-config.test.mjs` reads README |
| `web/src/staff/leads/data.ts` | **only if D2 = a**: `useLeads` pages through `lead_overview` | builder | none today: a characterization unit test first (tester) |
| `.claude/hooks/*`, `ci.yml`, `supabase/config.toml`, `seed.sql` | none | — | — |

**Hook (item 7): no change.** `allowed-supabase-refs` already holds dev, and staging is 00c's. The gate only sees Claude's Bash commands; CI is not hooked. Sankar runs `db push`, `migration repair` and the SQL himself. If Claude ever needed `psql` to the dev pooler, R9 already allows the dev ref (it doesn't need to: no Supabase access from the workspace).

## Backward compatibility & data migration
- **Users:** none affected; no screen, copy or flow changes (with D2 = a, the leads list shows every lead past 1,000 instead of silently stopping, and nothing else changes).
- **The app:** never uses the service key. The `admin` function is unaffected (FR-1).
- **Hosted:** dev gets the migration (by Sankar), about 2,000 tagged leads with 2,000 activities, the `e2e-speed` fixture, the `regression@pulsebay.in` account and, with D1 = B, the `parity_reader` role. Staging and prod get the same migration when they exist (intent decision 2). Prod's `service_role` gains the FR-1 table access and loses its platform defaults.
- **Developers:** `supabase start` locally gives `service_role` only the FR-1 grants; any local script that reads other tables with the service key must use an RPC or a new grant migration. `tests/run.sh` gains `grants.sql`.
- **CI:** PR runs carry the run tag `<run id>-<attempt>` instead of `<run id>`. Rows from older runs keep their old tags and still pass the run-scope rules (the teardown checks only rows created after the run's watermark).
- **Future features (rule):** any new `service_role` access (for example 06's scheduler) needs an explicit grant in its migration and a line in `tests/grants.sql`; any new table, sequence or function needs explicit grants for `authenticated` (all migrations already do this).

## API / interfaces
- **E2E environment:** `E2E_RUN_ID` (now `<GITHUB_RUN_ID>-<GITHUB_RUN_ATTEMPT>` by default in CI); new `E2E_PARITY_DIR`. Unchanged: `E2E_TARGET`, `E2E_BASE_URL`, `E2E_SUPABASE_URL`, `E2E_ANON_KEY`, `E2E_SERVICE_ROLE_KEY`, `E2E_CHROME_PATH`.
- **Build output:** `web/dist/build-target.json` `{supabaseUrl, appEnv}`.
- **Playwright projects:** `guards`, `fixtures`, `auth`, `e2e`, `smoke` (all targets); `speed-data`, `hosted` (dev only).
- **Fixture users:** the four from 00a, plus `e2e-speed@example.test` (D6).
- **Workflow:** `regression.yml` inputs `target`, `prove_failure_email`; schedule `30 20 * * *`; concurrency `regression-dev`; artifacts `regression-evidence-dev` and `regression-evidence-dev-attempt-<n>`.
- **Secrets:** `DEV_SUPABASE_URL`, `DEV_SUPABASE_ANON_KEY`, `DEV_SUPABASE_SERVICE_ROLE_KEY` (existing); `DEV_PARITY_DB_URL` (new, D1 = B).
- **Summary CLI:** `--hosted-row "<name>"` (repeatable). The 11 row names in FR-8 are a fixed interface.
- **Parity line format** (FR-4): a fixed interface between `manifest.sql` and the comparator.

## UX flows & screens
None (no user-facing change). The run summary rows are specified under FR-8.

## Test strategy
(tester)

## Proposed architecture changes
No architecture lock is taken. The orchestrator applies these on `main` after the 00b merge, with Sankar's OK.

**architecture.md**
1. **Auth & permissions model:** add "`service_role` has no default access in `public`. Its table, sequence and function privileges are granted explicitly in migrations and asserted by `tests/grants.sql`. Objects `postgres` creates in `public` give the API roles nothing by default, so every migration grants what it needs."
2. **Release & regression policy, item 2:**
   - "Nightly at 02:00 IST" becomes "Nightly at 02:00 IST (`30 20 * * *` UTC, from `main`), plus manual dispatch, in one lane per target."
   - (a) add: "compared line by line with a reference built from the migrations on a local Supabase stack, through `tests/parity/manifest.sql` and a read-only `parity_reader` role" (or "the `parity_manifest()` RPC" if D1 = A).
   - (b) add: "2,000 tagged leads `E2E Speed Co NNNN` owned by `e2e-speed@example.test` on dev, created once through `create_lead`; median of 3 browser loads, from a GitHub runner, with a completeness check."
   - (c) add: "read without a Management API token: `/auth/v1/settings`, the `admin` function, REST with fixture tokens, and one nightly sign-in email to `regression@pulsebay.in`."
   - Add: "Failures email Sankar through GitHub's built-in Actions notifications."
3. **Known debt:**
   - mark "Hosted `service_role` grants" covered by 00b (`tests/grants.sql`);
   - add "Leads list loads every lead in one request; PostgREST's max rows (1,000 by default) truncates it silently | high | 00b speed completeness check | page the request or filter server-side before 07's import" (closed instead if D2 = a);
   - add "2,000 speed-test leads on dev | low | — | 06's scheduler and digest must skip `@example.test` owners and `.test` emails".
4. **Decision log (dated at merge):**
   - Option 1 targeted `service_role` grants; prod carries them; no CI job holds the prod key;
   - default privileges in `public` revoked for the API roles;
   - parity route (D1);
   - SMTP proven by a nightly sign-in email to `regression@pulsebay.in`;
   - failure emails through GitHub's built-in notifications to Sankar;
   - evidence per run attempt.
5. **Environments:** the dev row gains "nightly regression at 02:00 IST keeps it awake".

**roadmap.md** (orchestrator): if D1 = A, widen the schema lock text to "(service_role grants and parity manifest migrations)". If D2 = b, add a small item before 07.

## Risks & areas of concern
- **Leads list cap (high).** `useLeads` (`web/src/staff/leads/data.ts`) selects all of `lead_overview` with no paging, and Home uses the same query. PostgREST's max rows (1,000 by default on hosted and local) cuts the response silently. With 2,000 speed leads, both the leads list and Home's counts would be wrong, and a speed check without the completeness test would pass while showing half the data. [Likely] dev's "Max rows" is 1,000 (Dashboard → Settings → API). This conflicts with intent metric 6 together with "no app-code changes". **D2.**
- **Platform defaults are partly unknown.** The documented hosted change covers tables and sequences; functions and Postgres 17's `MAINTAIN` are inferred. FR-1 makes the end state independent of the defaults; FR-9 step 1 confirms the shim before it is written. [Uncertain] a grant on our objects whose grantor is `supabase_admin` would survive `postgres`'s revoke (with a warning). Parity row 3 would show it.
- **Reference vs dev catalog details.** [Likely] the local CLI stack applies migrations as `postgres`, like `db push`, so `owner=` matches. [Likely] the same Postgres major deparses defaults, views and policies identically. If the first dispatch shows owner-only or deparse-only differences on every line, the builder logs `Blocked - needs architect`; never an allowlist without Sankar's OK.
- **Migration history on dev.** If migrations were ever pasted into the SQL editor, `schema_migrations` lacks them and row 1 fails on the first run. The fix is `migration repair` by Sankar (FR-9 step 1), not a code change.
- **The migration is permanent once pushed.** FR-9 step 2 pushes from the feature branch before merge, so reviewer eyes go on FR-1's file before that push.
- **Speed is measured from GitHub's runners**, mostly in the US, while dev's region and users are in India. Each load carries the round-trip latency for about 2–3 MB of `lead_overview` JSON. A fail may reflect the runner's distance rather than the app. If that happens, Sankar decides whether to keep 3 s or measure from a closer runner; the test is never loosened silently.
- **Hosted rate limits:** unchanged per run. The concurrency fix (FR-7) is what stops a nightly and a dispatch from overlapping.
- **Scheduled-run notifications** go to whoever last changed the cron line. If someone else edits it later, emails move to them. Recorded in README.
- **Free dev pause:** a missed night is harmless. The nightly keeps the project awake; "Check dev is up" fails early with the restore message.
- **Actions minutes:** about 1,100 of 2,000 a month (inference). Exhausted minutes stop PR CI too. Check usage before merge and monthly.
- **Future scheduler (06)** will see 2,000 open leads owned by a `.test` fixture. 06 must skip them or rely on its `.test` guard (Known debt).
- **Scope and size:** FR-4 carries most of the uncertainty, as the intent expected. The parity fallback (row 2 to 00c) is pre-agreed.

**Decisions for Sankar**
- **D1 Parity route:** A read-only RPC (migration) · **B read-only `parity_reader` role + `DEV_PARITY_DB_URL` (recommended)** · C Management API token (not recommended). Risk of B: the pooler connection is unproven until the first dispatch. Safer fallback: A.
- **D2 Leads list cap:** **(a) fix `useLeads` paging in 00b (recommended; about half a day, characterization test first, no visible change)** · (b) a separate small item before 07, with the speed rows red every night until then · (c) raise dev's Max rows in the dashboard (not recommended: it hides the bug, is unrecorded drift, and must match on prod).
- **D3 `regression@pulsebay.in` role on dev:** **landlord at HQ (recommended, least privilege)** · staff.
- **D4 Grants migration breadth:** **as FR-1 (recommended): also revoke sequence privileges from `anon`/`authenticated` and clear the default privileges for all three API roles** · `service_role` only (then parity must ignore the identity-sequence and default-privilege differences for `anon`/`authenticated`, which differ between local and hosted).
- **D5 Parity proof plants:** **on the reference side (recommended; dev never changes)** · on dev itself through the SQL editor, then removed.
- **D6 Speed-lead owner:** **new fixture `e2e-speed@example.test` (recommended; keeps the e2e staff's own lists clean)** · the existing `e2e-staff@example.test`.

## Out of scope
- Everything the intent moves to 00c: staging, Vercel and the header/CSP checks, `target=staging` and `target=prod`, prod smoke and its guard, remote `E2E_BASE_URL` targets (FR-3 refuses them for now), Sentry.
- Parity for extensions, Supabase-managed schemas, roles, auth settings beyond FR-5, storage and edge-function source.
- A dev purge tool; customer volume in the speed check (R1b); SES or any outbox step; branch protection; the PRD 14.1 foundation gate.
- Reviewer residuals N1 and N4, the React Compiler advisories, and app refactors (except D2 = a, if chosen).
