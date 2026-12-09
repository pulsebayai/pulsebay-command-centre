# Spec: Hosted regression on dev (00b)
Intent: ./intent.md · Status: approved (Sankar, Stage 2 gate, 2026-12-08, with the amendments below) · Author: sdlc-architect · Date: 2026-12-08

> Sections owned here: user stories and ACs, functional and non-functional requirements, data model, existing code, backward compatibility, API/interfaces, proposed architecture changes, risks, out of scope. "Test strategy" is the tester's. Decisions **D1–D6** were taken at the Stage 2 gate (below); the options are kept at the end of "Risks" for the record.

## Decisions (Sankar, 2026-12-08)
- **D1 = B:** parity reads dev through a read-only `parity_reader` role and the `DEV_PARITY_DB_URL` secret. **Option A is rejected: no `parity_manifest()` function and no migration `20261208000008_parity_manifest.sql`.** The builder must not add it, even if the pooler connection fails; that failure is logged `Blocked - needs architect` and goes back to Sankar.
- **D2 = a:** `useLeads` pages through `lead_overview` in 00b (FR-10), characterization test first.
- **D3 = a:** `regression@pulsebay.in` is invited on dev as a **landlord at HQ**.
- **D4 = yes:** the grants migration is as FR-1 (it also revokes sequence privileges from `anon`/`authenticated` and clears the default privileges for all three API roles).
- **D5 = a:** parity proof plants are on the reference side only; dev is never changed (FR-4 "Proof").
- **D6 = a:** a new fixture user `e2e-speed@example.test` owns the speed leads.
- **Tester open question 1 approved:** raise `MIN_CHECKS` in `tests/db-junit.mjs` to the new floor, re-capture `pass.txt` from a real green `tests/run.sh` and regenerate `short.txt` as floor − 1 in `tests/tools/db-junit.test.mjs`; every assertion stays as strict, only the number moves up.
- **Size guardrails:** AC-2 covers only the `guards`, `fixtures`, `auth`, `e2e` and `smoke` projects (00a AC-8's original criterion), so dev is proven green early; the full 11-row nightly counts under AC-4, AC-5 and AC-6. If parity row 2 ("no unrecorded objects") is not green on dev by the end of build day 7, row 2 (its test, summary row and proof) moves to 00c; rows 1 and 3 stay in 00b. The FR-11 speed fix (added 2026-12-09) is about one build day (tests first, one mechanical migration, a review, Sankar's dev push and D4 attempt 2); it does not move the day-7 check. If D4 attempt 2 has either median ≥ 2,500 ms, the one follow-up improvement (D4 speed fix, above) is sized separately at that point; if either median is still ≥ 3,000 ms after it, the step stops `Blocked - needs architect` and goes back to Sankar.
- **Dev facts (FR-9 step 1, read by Sankar 2026-12-08):** dev is Postgres 17; the shim copies `postgres`'s defaults exactly, with `MAINTAIN` added only on Postgres 17+ (FR-2); CI's `db` job stays on Postgres 16 in 00b; `supabase_admin`'s defaults are compared by parity as informational `platform-default` lines that never fail a row (FR-4); all six migrations are recorded on dev, so no `migration repair` is needed.
- **Stage 3a plan review (architect, 2026-12-08), within the approved scope:** FR-4 row detail annotations fixed (the tester's row-3 wording accepted); FR-9 step 4 password made with `openssl rand -hex 32`, plus its rotation.
- **Evidence after a re-run (architect, 2026-12-08, under Sankar's technical pre-approval; 5b blocker):** "Re-run all jobs" deletes earlier attempts' artifacts, so FR-3 N2c no longer promises to keep them. No workflow or test change: per-attempt names stay; earlier attempts are evidenced by their job logs (90 days) and by summary copies committed to `evidence/` before any re-run; failed runs are re-run with `--failed`. AC-2's wording on the 30-day artifact is clarified to match (an evidence detail, not a functional change). Two false sentences (README, a `regression.yml` comment) are corrected in plan 5d.
- **Schema lock:** held by 00b for exactly two migrations: the grants migration `20261208000007_service_role_grants.sql` (roadmap PR #11) and, from 2026-12-09 (Sankar's D4 speed decision), the RLS policy migration `20261209000008_rls_policy_initplans.sql` (FR-11). No other migration is allowed in 00b. The roadmap's lock wording ("service_role grants migration") is widened by the orchestrator in the 12c docs PR on `main`.
- **D4 speed fix (Sankar, 2026-12-09; after D4 attempt 1, run 48261372947, failed both speed rows).** (1) The RLS policy InitPlan problem is fixed inside 00b with the second migration, FR-11 (AC-9). (2) Database fix only; then D4 attempt 2 re-measures. A second improvement (fewer columns in the leads query, or one larger request through a higher PostgREST Max rows) is added **only if either speed row's median is ≥ 2,500 ms** on D4 attempt 2; it would be an app or hosted-setting change, never another migration. The 3 s threshold is unchanged.
- **D4 second improvement (Sankar, 2026-12-09; after D4 attempt 2, run 48327420852: both rows passed, but at 2,784 / 2,563 ms, ≥ 2,500).** Sankar took the architect's recommendation: **parallel page batches of three, plus the 18 list columns**, both in `useLeads` (FR-10 as amended; AC-10).
  - App only: no migration, no hosted setting, Max rows stays at 1,000.
  - Home keeps reading the full list through the shared `["leads"]` query (option a2, "Home reads only my open leads", declined), so Home's speed row still reads every lead.
  - Rejected: a larger request through a higher Max rows (silent truncation in any environment left at 1,000), and fewer columns on their own (too little headroom).
  - The 3 s threshold and the GitHub-hosted runner are unchanged.
  - D4 attempt 3 is a new dispatch by the orchestrator (Sankar's OK, 2026-12-09, for Claude to start dev regression runs).
- **D3 parity drift (architect, 2026-12-09; owner steps await Sankar).** D3 (run 48226846456) found real drift on dev, not a comparator or manifest defect: dev's `audit_row()`, `apply_staff_invite(uuid, text)` and `check_authenticator_reset(uuid)` are byte for byte the bodies in `20261128000001_foundation.sql` (md5 of each `$$` body matches dev's hash exactly), so none of `20261128000002_audit_actor_and_reset_reason.sql`'s effects are on dev although its version is recorded. Separately, dev carries the platform's "auto-enable RLS" function `public.rls_auto_enable()`, which no migration creates. Fix: **no new migration** (the files are right; dev is wrong). FR-9 step 7 re-runs `20261128000002` on dev through `migration repair --status reverted` then `db push --remote --include-all` (E1); FR-9 step 8 drops `rls_auto_enable` and its event trigger on dev (E2, recommended) instead of teaching parity to ignore it (an allowlist, which needs Sankar's explicit OK). Both are Sankar's owner steps on dev only.

## User stories & acceptance criteria
Stories: as Sankar, I want hosted dev checked every night against `main`, so that drift, broken hosted settings and slow lists reach me by email before they reach a release. As a role agent, I want one nightly result to read at session start.

**AC-1 Grants (intent metric 1).**
- Given `tests/shim.sql` mimics the hosted default privileges (FR-2) and migration `20261208000007_service_role_grants.sql` does not exist yet, when the `db` job runs, then the new grants checks in `tests/grants.sql` fail, naming the unexpected `service_role` privileges (red check, before the migration).
- Given the migration exists, when the `db` job runs, then every check in `tests/grants.sql` passes, every existing DB check still passes, and every migration runs a second time without error.
- Given the migration exists, when the PR `e2e` job runs on the local Supabase stack, then the whole e2e suite passes with `service_role` holding only the FR-1 grants (proof that the grant list is enough).
- Given Sankar has run `supabase db push --remote` on dev, when the parity check runs, then the "Parity: grants match the migrations" row passes with 0 differences.

**AC-2 First green dev run (intent metric 2; 00a AC-8's original criterion, and 00a AC-7 for dev).**
- Given the three `DEV_*` secrets and the migration applied on dev, when Sankar dispatches `regression.yml` with `target=dev` on the feature branch, then the `guards`, `fixtures`, `auth`, `e2e` and `smoke` projects pass, the before/after hash passes, the run-scope teardown reports "ok", and `regression-evidence-dev` is uploaded with about 30 days' retention and the FR-8 summary. (A later "Re-run all jobs" deletes that artifact; the lasting record is the FR-3 N2c evidence rule: the attempt's job log and the summary copy in the feature's `evidence/` folder.)
- AC-2 is judged on those five projects' results in the evidence, not on the run's overall conclusion. The `speed-data` and `hosted` projects and the 11 hosted rows may still be red on this run; they are proven under AC-4, AC-5 and AC-6.
- Smoke against the preview built for dev sends no POST/PUT/PATCH/DELETE to the dev Supabase host and passes FR-8 of 00a.
- Given that run, when Sankar clicks "Re-run all jobs" (attempt 2), then attempt 2 also passes, its rows carry the tag `<run id>-2`, and its evidence is uploaded as `regression-evidence-dev-attempt-2` (N2).

**AC-3 Guards are not vacuous (intent metric 3).**
- Given `E2E_TARGET=dev` and no run-start record for this run, when the run-scope teardown runs, then it throws "Run scope: skipped on dev …" and makes no network call.
- Given `web/dist/build-target.json` names a Supabase URL whose origin differs from `E2E_SUPABASE_URL`, or the file is missing, when the `fixtures` project starts, then the guard refuses with "E2E guard refused: the built app points at …" before any network call; smoke refuses the same way before opening a page.
- Both are tester-owned cases in the `guards` project, so they run on every PR.

**AC-4 Parity (intent metric 4).**
- Given dev matches the migrations, when the nightly runs, then the three parity rows pass: every migration applied, no unrecorded objects, grants match.
- Given a never-merged proof branch with three differences planted on the reference side (FR-4 "Proof"; dev is never changed): a migration file not applied on dev, an object on dev that the reference lacks (simulating an unrecorded object), and a grant on dev that the reference lacks, when it is dispatched against dev, then each parity row fails and names exactly its planted difference(s) (file name, index lines, grant line) and nothing else.
- The comparator's own cases (each difference class, empty input, missing file) pass in the `guards` project on every PR.
- **Fallback (agreed):** if row 2 is not green on dev by the end of build day 7, row 2's test, summary row and proof move to 00c, and AC-4 is met by rows 1 and 3 (the summary then passes 10 `--hosted-row` names).

**AC-4/5/6 together: the full nightly.** Given dev after FR-9 and FR-11's push, and the feature branch's final code, when one dispatch of `regression.yml` runs (D6), then every suite row and all 11 hosted rows of FR-8 pass on that same run (10 under the AC-4 fallback), parity row 1 reads `8 of 8 migrations` (so dev never received the P1 plant), and the summary shows them. This is the closing evidence that 00a AC-8's full scope runs on dev; AC-2 does not depend on it.

**AC-5 Hosted-only checks (intent metric 5).**
- Given dev, when the nightly runs, then the summary has one pass/fail row for each of: public sign-up off, email code on, authenticator (TOTP) on, `admin` function deployed, RLS with real tokens, SMTP sign-in email accepted.
- The SMTP row passes only when `POST /auth/v1/otp` for `regression@pulsebay.in` returns 200. Sankar confirms once, in the session log, that the email arrived.
- On the proof branch, the `admin`, SMTP and RLS rows are shown failing (FR-5 "Proof"). The sign-up, email-code and TOTP rows can't be failed without changing dev's dashboard, so their assertions are proven failing against recorded responses in the `guards` project.

**AC-6 Speed (intent metric 6).**
- Given dev holds 2,000 leads `E2E Speed Co 0001`…`2000` owned by `e2e-speed@example.test`, when the nightly runs, then "Speed: leads list under 3 s" and "Speed: Home under 3 s" each pass with the median of 3 browser loads under 3,000 ms, and the detail shows all three times and the row counts.
- The leads list responses together hold every lead visible to the signed-in staff fixture. A truncated list fails the row with "list truncated: <n> of <m> rows", and a list page that answers with an error fails it with "lead_overview page <i> answered HTTP <status>"; both are checked before the ready wait (FR-6), so neither shows as a timeout.
- Given more than 1,000 leads, `useLeads` returns every lead exactly once in the FR-10 order (unit test; D2 = a).
- Given the 2,000 leads already exist, when `speed-data` runs again, then it creates 0 leads and 0 activities.

**AC-7 Nightly and failure email (intent metric 7; after merge).**
- Given the workflow on `main`, then 3 consecutive scheduled runs start within 30 minutes of 02:00 IST (cron `30 20 * * *` UTC) and each uploads its evidence.
- Given a dispatch with `prove_failure_email=true`, then the run fails at its first step, before any secret is read, and Sankar's failure email arrives within 15 minutes.
- A dispatched run and a scheduled run never run at the same time (one concurrency group `regression-dev`).

**AC-8 No regressions (intent metric 8).**
- PR CI median ≤ 10 minutes over the last 3 completed code runs; `all-green` passes; every existing DB check passes and the migrations-twice line prints; the existing e2e journeys pass with no test edited to pass; `test:hooks` passes with its floor; `.claude/hooks/*` unchanged.
- Non-fixture `staff_users` rows (including the `regression@pulsebay.in` account) and the existing `bootstrap_super_admins` entries are identical before and after every dev run.

**AC-9 RLS helpers run once per statement (FR-11; added 2026-12-09, Sankar's D4 speed decision; serves intent metric 6).**
- **Same visibility (characterization, green before and after).** Given today's migrations (before `20261209000008_rls_policy_initplans.sql` exists), when the DB checks run, then the who-sees-what matrix passes: for each persona and each of the 19 RLS tables plus `lead_overview`, `current_tariffs` and `current_billing_models`, the visible row count equals the rule's expected count. Given the migration exists, the same matrix passes unchanged (no expected value edited).
- **Same policy set.** Before and after, `public` holds exactly the 38 policies listed in FR-11, each with the same name, table, command, permissive/restrictive flag and roles (`{authenticated}`), and none has a `WITH CHECK` expression.
- **Policy form (red first).** Given today's migrations, the policy-form check fails naming the 38 policies whose expression calls a helper bare. Given the migration exists, it passes: in every `public` policy, every call to `is_aal2`, `is_staff`, `is_super`, `is_landlord`, `my_role` or `auth.uid` sits inside a scalar sub-select `( SELECT … )`. Only column-taking helpers (today `can_see_location(id)`) may be called bare.
- **Plan (red first).** Given about 2,000 made-up leads with one activity each (inside a rolled-back block), when an aal2 staff persona runs FR-10's first page query on `lead_overview` under `explain (analyze, format json)`, then the `act` aggregate over `lead_activities` runs exactly once (actual loops = 1). Today it runs once per lead (loops ≈ 2,000).
- **No regression.** Every existing DB check still passes, `ok  every migration ran a second time without error` still prints, and `tests/grants.sql` is unchanged and green (FR-11 changes no privilege).
- **Hosted.** Given Sankar has pushed the migration to dev, D4 attempt 2 (a new dispatch) passes both speed rows (median < 3,000 ms) and parity row 1 reads `8 of 8 migrations` with rows 2 and 3 at 0 differences. The medians decide the follow-up rule (Decisions, D4 speed fix: ≥ 2,500 ms on either row → one further improvement).

**AC-10 Leads list reads 18 columns in parallel batches (FR-10 as amended 2026-12-09; Sankar's second speed improvement; serves intent metric 6).**
- **Columns (red first).** Given more than 0 leads, every `lead_overview` list request from `useLeads` carries `select=` exactly the FR-10 column list: 18 names, in that order, comma-separated, no spaces. `useLead` (the lead page) still sends `select=*`.
- **Batches (red first).**
  - `useLeads` sends list pages three at a time (offsets 3b × 1,000, then +1,000, then +2,000); at most 3 requests are in flight.
  - The next batch starts only after every page of the current batch has answered, and only if all three were full (1,000 rows).
  - Exact request counts:

    | Leads | Requests |
    |---|---|
    | 0 | 3 (offsets 0, 1000, 2000) |
    | 999 | 3 |
    | 2,000 | 3 |
    | 2,014 | 3 |
    | 3,000 | 6 (second batch 3000, 4000, 5000) |
    | 3,001 | 6 |
- **Same result as before (green before and after, apart from the column projection).**
  - The rows come back in `next_followup` ascending, nulls last, then `id` order, each id once (the 2,014-row case with 300 ties and 14 nulls).
  - Rows after the first short page in offset order are ignored.
  - A lead moved between two page requests appears once (first occurrence kept).
  - The query key stays `["leads"]`.
  - No request carries `Prefer: count=…`.
- **Errors.** If any page of a batch fails, the query rejects with the error message of the failing page with the lowest offset. It doesn't return partial rows, and it starts no later batch.
- **No false truncation (FR-6).** The hosted speed check sums a load's list pages in offset order, up to and including the first short page. It waits until every page at a lower offset has answered, so a short page that arrives before a full one can't fail the row as "list truncated".
- **Hosted (D4 attempt 3, a new dispatch by the orchestrator on the final 9n code).** Both speed rows pass, each median < 3,000 ms on 2,000+ rows. Every other suite row and all hosted rows pass, and parity row 1 reads `8 of 8 migrations`.
  - Expected (estimate, not a gate): about 1.4–1.6 s for the leads list and 1.2–1.4 s for Home.
  - A median from 2,500 to 2,999 ms passes, and is logged for the architect as a non-blocking finding; no further improvement goes into 00b without Sankar.
  - A median ≥ 3,000 ms stops the step: `Blocked - needs architect`.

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

Effect by environment: on hosted dev (and later staging and prod) it adds the listed grants and removes `TRUNCATE`, `REFERENCES`, `TRIGGER` and `MAINTAIN` from `service_role` (confirmed on dev, Postgres 17, 2026-12-08). It does not touch `supabase_admin`'s default privileges, which `postgres` can't change (FR-4 "Platform defaults"). On the local CLI stack it removes the default full access. In the CI shim it reaches the same end state. Rollback: none needed (privileges only, no data); if ever required, a new migration re-grants.

### FR-2 Shim and DB check (tester)
- **`tests/shim.sql`** mimics dev's default privileges exactly, so CI fails the way dev did. Dev's values were read by Sankar on 2026-12-08 (FR-9 step 1, query 2) for `defaclrole = postgres`, namespace `public`:
  - tables `r`: `{postgres=arwdDxtm/postgres,anon=Dxtm/postgres,authenticated=Dxtm/postgres,service_role=Dxtm/postgres}`;
  - sequences `S`: `{postgres=rwU/postgres}` (owner only, the same as Postgres's built-in default);
  - functions `f`: `{postgres=X/postgres}` (EXECUTE revoked from PUBLIC).

  Add exactly these lines after the existing ones (the tester's commit body quotes the three rows above):
  ```sql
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
  ```
  The draft's `grant update on sequences` and `grant execute on functions` lines are withdrawn: dev shows no such defaults. `supabase_admin`'s defaults in `public` (full access for the three API roles) are **not** copied: no migration object is created by `supabase_admin`, and `postgres` can't change that role's defaults. If the shim alone turns any existing DB check red, stop and route to the architect (it would mean dev differs from CI in a way that matters), never edit the check.
- **`MAINTAIN` across Postgres 16 and 17 (decided 2026-12-08).** Hosted dev and the local reference stack (`major_version = 17`) are Postgres 17; CI's `db` job and `tests/run.sh` stay on Postgres 16 in 00b (`ci.yml` unchanged). Handling:
  - the shim adds `MAINTAIN` only on 17+, as above, so it copies dev exactly wherever `MAINTAIN` exists;
  - `tests/grants.sql` needs no exclusion: FR-1's `revoke all` removes `MAINTAIN` on 17 and there is none on 16, so "exactly the 15 pairs" and "no default grants" hold on both. Before FR-1, the red lists name `MAINTAIN` only on 17;
  - parity compares reference (17) with dev (17), so `MAINTAIN` is compared exactly, with no exclusion. On 16 the manifest runs only for its determinism line (AC-4), never compared with dev;
  - moving the CI `db` job to Postgres 17 is proposed as known debt for a later item (below), not done in 00b, because it changes `ci.yml` and the release policy text.
- **`tests/grants.sql`** (new file, added to the loop in `tests/run.sh` after `tests/leads.sql`; `MIN_CHECKS` in `tests/db-junit.mjs` raised by the number of new checks, with `pass.txt`/`short.txt` re-captured in `tests/tools/db-junit.test.mjs`, as Sankar approved). Checks, each one `_t` line:
  1. `service_role`'s privileges on relations in `public` (from `aclexplode(coalesce(relacl, acldefault('r', relowner)))`, relkinds `r, p, v, m, f`) equal exactly the 15 pairs of FR-1, and none elsewhere. On failure the message lists the extra and missing pairs.
  2. `service_role` has no privilege on any sequence in `public`.
  3. `service_role` can execute exactly `apply_staff_invite(uuid, text)` and `apply_invite_for_existing(text)` among functions in `public` (direct grants, not via PUBLIC; D1 = B, so no other function).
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
- **N2c: evidence per attempt** (builder, `regression.yml`): the artifact is `regression-evidence-dev` on attempt 1 and `regression-evidence-dev-attempt-<n>` on attempt n > 1, so no two attempts share an artifact name. The summary writes `- Run attempt: <n>` under the run URL when `GITHUB_RUN_ATTEMPT` > 1. *(Amended 2026-12-08, architect, after 5b: the name alone does not keep attempt 1's artifact.)*
  - **What GitHub keeps.** "Re-run all jobs" deletes every earlier attempt's artifacts, whatever their names (seen on run 48089940294: attempt 1's artifact 16181083764 returns 404 after attempt 2). "Re-run failed jobs" (`gh run rerun <id> --failed`) kept attempt 1's artifacts on CI run 48050768196, including one from a job it re-ran. Each attempt's job log is kept for the repo's log retention (90 days, checked through the API) and is not deleted by a re-run. The summary script already prints the full FR-8 summary to stdout (so it is in that log) and appends it to `$GITHUB_STEP_SUMMARY`. The run page's per-attempt job summary is a convenience only: GitHub documents no retention or API for it, so it is never cited as evidence.
  - **Evidence rule (no workflow change).** (1) The latest attempt's artifact is the 30-day full results. (2) For an earlier attempt, the durable record is its job log, cited by job id (`gh api repos/pulsebayai/pulsebay-command-centre/actions/runs/<id>/attempts/<n>/jobs`, then `…/actions/jobs/<job id>/logs`), for 90 days. (3) Any attempt cited as AC or proof evidence has its `summary.md` committed permanently at `sdlc/features/00b-hosted-regression/evidence/<label>-<run id>-attempt-<n>-summary.md` (`<label>` = D1…D6, P1 or P2), byte for byte as downloaded. The verifier downloads it **before** any re-run of that run is started, and the orchestrator commits it. (4) A failed regression run is re-run with `gh run rerun <id> --failed`. "Re-run all jobs" is used only on a green run, where there is no other way to re-run, and only after (3).
  - Builder corrections (plan 5d, wording only): the `regression.yml` comment above the upload step and `README.md`'s "Each run keeps its results…" sentence both say a re-run keeps attempt 1's results, which is false. The exact replacement text is in plan 5d.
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
| | `default <tables|sequences|functions> in public for postgres to <grantee|PUBLIC>: <privilege>` from `pg_default_acl` (`defaclrole = postgres`, namespace `public`); a revoke from PUBLIC shows as the absence of the PUBLIC line |
| platform | `platform-default <tables|sequences|functions> in public for <role> to <grantee|PUBLIC>: <privilege>` for every other `defaclrole` in `public` (today only `supabase_admin`) |

Bodies, view and policy expressions are hashed (`md5`), so the evidence carries no source text. No row data is read except migration versions.

**Reference.** In the regression job, a throwaway local Supabase (`supabase/setup-cli` pinned as in `ci.yml`, CLI 3.5.0, `[db] major_version = 17` like dev, same `-x` list as `ci.yml`) is started in the background at the job's start. It applies the migrations and `seed.sql`. Then `psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -At -f tests/parity/manifest.sql > web/test-results/parity/reference.txt`. `supabase/migrations/*.sql` versions are listed into `web/test-results/parity/files.txt`.

**Dev side: catalog access route (D1 = B, decided).** The service key can't read the catalog through REST. The options as weighed at the gate (A and C rejected; kept for the record):

| | A. Read-only RPC (**rejected**) | **B. Read-only database role (chosen)** | C. Management API / CLI token (rejected) |
|---|---|---|---|
| How | (Rejected; must not be built.) A second migration adding a `security definer` `public.parity_manifest()` RPC callable by `service_role`. | Sankar creates `parity_reader` once per environment (FR-9 step 4): `login`, read-only by default, `statement_timeout 30s`, `usage` on `supabase_migrations` + `select` on `schema_migrations` only. Catalogs are readable by any role. The workflow runs the same `manifest.sql` with `psql "$DEV_PARITY_DB_URL"` through the Supavisor session pooler (IPv4; the direct host is IPv6-only on free projects). | A personal access token (`SUPABASE_ACCESS_TOKEN`): `supabase migration list --remote`, `db diff`, or `POST /v1/projects/{ref}/database/query`. |
| New secret | none (uses `DEV_SUPABASE_SERVICE_ROLE_KEY`) | `DEV_PARITY_DB_URL` (reads catalog and migration history; no table data, no writes) | `SUPABASE_ACCESS_TOKEN`: account-wide, can run any SQL as `postgres`, change auth settings, delete projects |
| Ships to prod | a function that lists the schema to `service_role` (low sensitivity) | nothing; the role is created by hand where wanted | nothing |
| Schema lock | a second migration: the lock text must be widened | none beyond FR-1 | none |
| Manual steps | none | one SQL snippet + one secret per environment; password rotation | one token |
| Later prod parity (00c) | impossible without the prod service key, which no CI job may hold | possible with a prod `parity_reader` (catalog only) | possible, but the token is far too powerful |
| Self-trust | the function reports on itself (an edit on dev shows as its own body hash) | none | none |
| Risk | low | low; [Likely] Supavisor accepts `parity_reader.<ref>`, proven by the first dispatch | high: rejected for the same reason as 00a option 4 |

**Decision: B.** Least power for the new secret, no prod-shipped function, no second migration, and it can later prove prod parity without the prod service key. If the pooler connection fails on the first dispatch, the builder logs `Blocked - needs architect` with the psql error (no URL); there is **no automatic fallback to A**. Any route change goes back to Sankar, and A would also need the schema lock widened.

A workflow step (FR-7) writes `web/test-results/parity/dev.txt`; on a connection failure it writes the error to `dev.error.txt` and continues, so the parity rows fail with the reason.

**Comparison** (tester): `web/e2e/helpers/parity.ts` (pure, no network) and `web/e2e/hosted/parity.spec.ts` (project `hosted`, reads `E2E_PARITY_DIR`, default `test-results/parity`). Three tests, titled exactly as the summary rows:
1. **"Parity: every migration applied"**: dev `migration` lines equal `files.txt`. Names each file "not applied on dev" and each version "applied on dev but has no file".
2. **"Parity: no unrecorded objects"**: dev object lines equal the reference's. Names each line "on dev only" (unrecorded) or "missing on dev".
3. **"Parity: grants match the migrations"**: same for `grant` and `default` lines.

**Platform defaults (`platform-default` lines; decided 2026-12-08).** `supabase_admin`'s default privileges in `public` give `anon`, `authenticated` and `service_role` full access (dev: `r arwdDxtm`, `S rwU`, `f X`). They are set by the platform, not by any migration, and `postgres` can't change them; FR-1 deliberately leaves them alone. They are **compared but never fail a row**: the comparator counts any `platform-default` difference in row 3's detail annotation as `platform defaults: <k> differences (informational)` (exact format under "Detail annotations" below) and lists them in the evidence, and row 3's pass/fail depends only on `grant` and `default` lines. What they would affect is already caught: any object in `public` that `supabase_admin` created would appear in row 2 (unrecorded object) and its grants in row 3. A non-zero informational count on dev is logged in the session log for the architect; it does not block.

Each failure lists up to 20 differences plus the total. A missing or empty input file fails all three with its reason.

**Detail annotations** (a fixed interface between `helpers/parity.ts`, the summary and the evidence; settled at the Stage 3a plan review, 2026-12-08). Each row sets one `detail` annotation, on pass and on fail:
- **Row 1:** `<a> of <f> migrations`, where `<f>` is the number of versions in `files.txt` and `<a>` the number of those recorded on dev. Pass: `7 of 7 migrations` before FR-11; `8 of 8 migrations` once `20261209000008` is on the branch and pushed to dev (D4 attempt 2 and D6). (The comparator's unit cases use `7 of 7` as fixture text only; no change.)
- **Rows 2 and 3:** `<d> differences in <n> lines`, where `<d>` counts differences in both directions ("on dev only" plus "missing on dev") and `<n>` is the number of that row's lines in `reference.txt` (row 2: object lines; row 3: `grant` and `default` lines only, never `platform-default`). Pass: `0 differences in 612 lines`.
- **Row 3 suffix:** when `<k>` > 0, append `; platform defaults: <k> differences (informational)`, where `<k>` counts `platform-default` differences in both directions. Example: `0 differences in 612 lines; platform defaults: 2 differences (informational)`. No suffix when `<k>` = 0. A failing row 3 keeps the suffix, and platform lines are never counted in `<d>` or listed among its differences.
- **Wording:** numbers are plain integers (no thousands separator); a noun is singular when its count is exactly 1 (`1 difference`, `1 of 1 migration`).
- **Missing, empty or `dev.error.txt` input:** no count annotation; the summary detail falls back to the error's first line (FR-8).

The comparator's cases (each class missing/extra, ordering-insensitive, empty, missing file) run in the `guards` project (no browser, no network).

**Proof (AC-4; D5 = a)**, on a never-merged branch based on the feature branch, dispatched against dev, then closed. Every plant is on the reference side, so dev is never changed. The plants are **indexes**, which carry no privileges, so each plant shows in exactly one row (settles tester question 3):
1. **A migration file not applied:** add `supabase/migrations/20991231000099_parity_proof.sql` containing only `create index if not exists zz_parity_proof_idx on public.holidays (name);`. The reference applies it; dev doesn't. Row 1 names `20991231000099` "not applied on dev"; row 2 names the `index holidays.zz_parity_proof_idx …` line "missing on dev". No grant line changes. Sankar must never `db push` from this branch.
2. **An unrecorded object on dev (simulated):** a proof-only workflow step runs `drop index public.business_events_type_idx;` on the local reference before the manifest, so dev appears to carry an index the migrations don't create. Row 2 names the `index business_events.business_events_type_idx …` line "on dev only". This simulates an unrecorded object; nothing is created on dev (D5 = a, accepted).
3. **An extra grant on dev (simulated):** the same step runs `revoke select on public.audit_events from service_role;` on the reference. Row 3 names `grant relation audit_events to service_role: SELECT` "on dev only".

Expected result, exactly: row 1 one difference, detail `8 of 9 migrations` (`files.txt` holds the eight real versions, including FR-11's `20261209000008`, plus the plant; P1 runs after Sankar's FR-11 dev push); row 2 two differences (the two index lines above); row 3 one difference. Any other line in any row is a finding for the architect, not an accepted extra. (The earlier `norm_company(text)` drop is withdrawn: it also removed that function's grant lines from row 3.)

**Fallback (agreed at the gate):** if row 2 ("no unrecorded objects") is not green on dev by the end of build day 7, its test, summary row and proof move to 00c. Rows 1 and 3 stay in 00b. The manifest query is written in full either way.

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
- The account comes from Sankar's super-admin invite on dev (FR-9 step 3). Role: **landlord at HQ (D3 = a, decided)** (least privilege; the nightly code lands in a shared mailbox).
- One email a night stays far below the hosted email limits. No `.test` address is ever emailed: the sign-in OTP interception stays as in 00a.
- **Settled at 7b (architect, 2026-12-09):**
  - **Anon rule is strict:** 401 or 403 **and** body `code` `"42501"`; a 200 (even `[]`) fails, as does any other code. Migrations 1, 4 and 20261208000007 leave `anon` no privilege on any `public` relation (`tests/grants.sql` §4), and PostgREST maps 42501 to 401 for the anon role, 403 for an authenticated one. A 200 `[]` would mean a grant came back with RLS hiding it; a different code (e.g. `PGRST301`) means the request never reached the grant check. Neither proves the row.
  - **Detail:** each of the six tests pushes one `detail` annotation holding the helper's full `message`, on pass and on fail, then throws `new Error(message)` on fail (as `hosted/parity.spec.ts`). FR-8 uses the annotation uncut; its 200-character cut applies only when no annotation exists (an exception before the helper ran).
  - **TOTP "the auth project passed":** enforced by the `hosted` project's `dependencies` (`auth`, plus `speed-data` from S9c). If `auth` fails, Playwright skips every `hosted` test and FR-8 counts each skipped row as failed. The test also reads the token through `readAuthFile("staff")`, which throws naming the auth project if no saved sign-in exists.
  - **P1 test-side plants** are a tester commit on `proof/00b-parity-hosted` only; the merged `hosted.spec.ts` carries no switch, env var or dormant plant. The RLS plant makes the row fail with `P1 plant: staff read <n> lead(s), expected 0`, `<n>` being the real staff count.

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
- **Order within each load (settles tester question 5):**
  1. **Completeness first.** Before waiting for the ready condition, await the `rest/v1/lead_overview` list response(s) of that load (with FR-10 paging, every page up to and including the short page), assert each is HTTP 200, and sum their rows. The sum must equal the service count of all leads; if not, the test fails at once with `list truncated: <n> of <m> rows`. A truncated list therefore fails as "list truncated", never as a ready-condition timeout.
     - **Pages in offset order, not arrival order (amended 2026-12-09, AC-10; tester, `collectList` in `hosted/speed.spec.ts` and a pure helper in `helpers/speed.ts`).** With FR-10's parallel batches, a short page can answer before a full one, so "the first short response to arrive" no longer marks the end of the load. The listener records each list request when it is sent (Playwright `request` event: GET, path ends `/rest/v1/lead_overview`, no `id` parameter) and keys its response by the `offset` parameter (a missing `offset` counts as 0).
     - The load's list is **settled** when one of these holds:
       - (a) there is a response at some offset k that is an error (status ≠ 200) or short (< 1,000 rows), and every page sent at an offset below k has answered;
       - (b) the existing in-page "settled" fallback fires (`__speedSettled`), as today.
     - At that point, the pages counted are those at offsets 0, 1000, … up to and including the first error or short page in offset order. Pages above it are ignored: the app ignores them too, and they normally hold 0 rows. Completeness passes only if every counted page is HTTP 200, the counted offsets are consecutive from 0 with no gap, and their rows sum to the service count. Failure messages (`checkComplete` in `helpers/speed.ts`; orchestrator decision 2026-12-09, after verifier 9m):
       - a counted page that isn't HTTP 200 fails with `lead_overview page <i> answered HTTP <status>`, where `<i>` is the page's 1-based position in offset order (offset 0 is page 1). This is checked before the row sum;
       - otherwise, too few rows fail with `list truncated: <n> of <m> rows` (n = rows summed over the counted pages, or over the consecutive answered pages from 0 under (b));
       - more rows than the service count fail with `list has <n> rows, more than the <m> counted`.
     - Pure helper contract, for guard cases in `guards/speed.spec.ts`; the tester names it. It takes `{offset, status, rows}[]` in arrival order plus the offsets sent, and returns `settled` and, once settled, `{pass, rows, message}`. Cases:
       - offsets 2000 (18 rows) then 0 (1,000) then 1000 (1,000), all sent → not settled after the first two, settled and passing with 2,018 after the third;
       - 0 (1,000), 1000 (18), 2000 (0) → passes with 1,018, the empty page above the short one ignored;
       - 0 (1,000), 1000 (500, status 500) → settled, fails;
       - 1000 (1,000) and 2000 (18) answered but 0 never answered → not settled;
       - exactly 2,000 leads: 0 (1,000), 1000 (1,000), 2000 (0) → passes with 2,000;
       - the existing `list truncated: 1000 of 2014 rows` message is unchanged.
  2. **Then the timer:** in the page, `performance.now()` at the first animation frame where the ready condition holds (`page.waitForFunction(…, { polling: "raf" })`), which is milliseconds from navigation start. Ready for `/leads`: the "All open (<N>)" control shows N = the service count of open leads. Ready for Home: the overdue, today and flagged counts show digits (not "–"). Waiting on the responses first does not change the measurement, because the timer is read inside the page from navigation start.
- Pass: median of the 3 loads < 3,000 ms (strictly). Detail annotation, **times in load order, not sorted** (settles tester question 4): `median 1,840 ms (1,790 / 2,100 / 1,840); 2,014 rows`.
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
   **Done 2026-12-08** (output with the orchestrator, folded into FR-2 and FR-4): dev is Postgres 17; `service_role` holds only `MAINTAIN`, `REFERENCES`, `TRIGGER`, `TRUNCATE` on all 22 relations, `authenticated` only `SELECT`, `anon` nothing; `postgres`'s defaults are as FR-2 quotes; all six migrations are recorded, so **no `migration repair` is needed** (the repair branch of this step is closed).
2. **After FR-1 is reviewed:** `supabase db push --remote` on dev from the feature branch. From then on the file can never be edited.
3. **Invite `regression@pulsebay.in`** on dev from the Team page (role per D3). Set up the alias so its mail reaches a Pulsebay mailbox.
4. **D1 = B:** generate a password in Terminal with `openssl rand -hex 32` (64 characters, letters a–f and digits only; settled at the Stage 3a plan review: `-base64` can produce `/`, `+` and `=`, which break the connection URL unless percent-encoded). Never paste it into chat. Then in dev's SQL editor:
   ```sql
   create role parity_reader login password '<generated>';
   alter role parity_reader set default_transaction_read_only = on;
   alter role parity_reader set statement_timeout = '30s';
   grant usage on schema supabase_migrations to parity_reader;
   grant select on supabase_migrations.schema_migrations to parity_reader;
   ```
   Then `gh secret set DEV_PARITY_DB_URL` with the session pooler URL from the dashboard's Connect panel, user `parity_reader.jaqwsprupfztbsondmpc`, `?sslmode=require`. The role is deliberately outside the migrations (a password can't live in the repo); roles are outside parity's scope.
   - **Rotation:** a new `openssl rand -hex 32` password, `alter role parity_reader with password '<new>';` in dev's SQL editor, then `gh secret set DEV_PARITY_DB_URL` with the new URL.
   - `default_transaction_read_only` is defence in depth only (a session can switch it off); the real limit is that the role holds no privilege beyond what every role gets (catalog reads) plus `select` on `schema_migrations`.
5. **GitHub email:** github.com → Settings → Notifications → Actions: Email on, "Only notify for failed workflows". Scheduled-run emails go to the user who last changed the cron line, so Sankar's merge of this PR makes him the recipient. Dispatched runs notify the user who dispatched them.
6. Dispatches: the first green run, attempt 2, the proof branch, and `prove_failure_email=true` after merge.
7. **Re-apply `20261128000002` on dev (E1; added 2026-12-09 after D3).** Dev records version `20261128000002` but has none of its effects (see "Decisions": D3 parity drift). The file is correct and unchanged since its only commit (90d53a5, 2026-11-28), so it is re-run as written, not copied into a new migration. Order matters: the read-only diagnostic first, because `repair --status reverted` deletes the history row it reads.
   - **(a) Diagnostic, read-only, dev SQL editor** (records the cause; does not change the fix):
     ```sql
     select m.version, m.name,
            coalesce(cardinality(m.statements), 0)            as statements,
            coalesce(bool_or(s like '%p_reason%'), false)      as has_reset_reason
       from supabase_migrations.schema_migrations m
       left join lateral unnest(m.statements) s on true
      where m.version in ('20261128000001', '20261128000002')
      group by m.version, m.name, m.statements
      order by 1;
     ```
     Paste the two rows (they hold no keys). Reading for `20261128000002`: `statements = 0` → the version was recorded without running (a `migration repair --status applied` or a hand insert); `statements > 0` and `has_reset_reason = false` → an earlier draft of the file ran before its first commit; `has_reset_reason = true` → it ran and dev was later changed by hand. [Likely] the first. If the `statements` column doesn't exist, say so and go on; the fix is the same.
   - **(b) Re-run it** (Terminal, linked to dev, from the 00b branch): `supabase migration list --remote` (seven on both sides) → `supabase migration repair 20261128000002 --status reverted --remote` → `supabase migration list --remote` (only `20261128000002` now local-only) → `supabase db push --remote --include-all --dry-run` (must list **only** `20261128000002_audit_actor_and_reset_reason.sql`; stop if anything else shows) → `supabase db push --remote --include-all` → `supabase migration list --remote` (seven on both sides). `--include-all` is needed because the version is older than the last one applied.
   - **Why it is safe:** the file is one transaction and idempotent (`create or replace` ×2; `drop function if exists …(uuid)`; `create or replace …(uuid, text)`; `revoke`/`grant`). Re-run after `20261208000007` it reaches the reference's end state: `postgres`'s default privileges in `public` give the API roles nothing, so the new two-argument function gets only the migration's `grant execute … to authenticated`, as on the reference (where `000007` revoked `service_role`). Replacing `audit_row()` keeps every trigger that uses it. No data changes. If the push errors, the transaction leaves dev as it was; run `supabase migration repair 20261128000002 --status applied --remote` only to restore the history row, then stop and paste the error (no password) → `Blocked - needs architect`.
   - **Never** paste the file into the SQL editor instead: that runs the same SQL but leaves `statements` stale, and staging and prod must only ever be built by `db push`.
8. **Drop the platform's auto-enable-RLS function on dev (E2, recommended; added 2026-12-09 after D3).** Dev has `public.rls_auto_enable()` (`security definer`, owner `postgres`, `EXECUTE` for `authenticated`), installed by Supabase's "automatically enable RLS for new tables" project option with an event trigger (usually `ensure_rls`). No migration creates it, so parity rows 2 and 3 report it. Every migration already enables RLS explicitly and the DB checks assert it, so it adds nothing here, and it makes hosted behave differently from CI. In dev's SQL editor:
   ```sql
   select evtname from pg_event_trigger where evtfoid = 'public.rls_auto_enable()'::regprocedure;  -- expect one row
   begin;
   drop event trigger if exists ensure_rls;         -- use the name the line above printed
   drop function if exists public.rls_auto_enable(); -- no cascade: fails safely if another trigger still uses it
   commit;
   ```
   00c repeats this for staging and prod (or unticks the option when creating them). If the platform re-creates it, the nightly's row 2 reports it and it comes back to the architect.
   - **Alternative (E2b, needs Sankar's explicit OK: an allowlist):** keep it and have the tester classify `rls_auto_enable` as a platform object (manifest or comparator, by exact name and body hash), reported like `platform-default` lines and never failing a row. Not recommended: it exempts a `security definer` function in the API schema from the drift check, and staging and prod would need the same exemption.

### FR-10 Leads list paging (builder; D2 = a; settles tester question 9)
Files: `web/src/staff/leads/data.ts` (`useLeads`, the new `LeadRow` type and two constants), plus prop types only in `LeadsPage.tsx` and `Home.tsx` (amended 2026-12-09, AC-10). Tests first (tester, `web/src/staff/leads/data.test.ts`), then this change. The original sequential version (D2 = a) shipped in S8. The 2026-12-09 amendment (Sankar's second speed improvement) changes the select list and the request schedule only; order, de-duplication, errors and the stop rule keep their meaning.
- **Method: offset paging with a unique tie-break**, which the tester's fake PostgREST supports. Each page is
  `supabase.from("lead_overview").select(LEADS_COLUMNS).order("next_followup", { ascending: true, nullsFirst: false }).order("id", { ascending: true }).range(from, from + LEADS_PAGE - 1)`,
  which supabase-js sends as `select=<LEADS_COLUMNS>&order=next_followup.asc.nullslast,id.asc&offset=<from>&limit=<LEADS_PAGE>`. `id` (uuid primary key of `leads`) is the unique tie-break, so the order is total and pages neither overlap nor skip. Keyset paging is not used (the fake would need `gt` filters).
- **Columns (exact, in this order; a module constant `LEADS_COLUMNS`, one comma-separated string, no spaces):**
  `id,ref,kind,contact_name,company,mobile,whatsapp,email,aggregator_ref,source,owner_id,owner_name,stage,next_followup,closed_at,is_open,followup_state,close_or_extend`
  - These are exactly what the leads list renders, filters, searches and sorts on, and what Home counts. Home uses `owner_id`, `is_open`, `followup_state` and `close_or_extend`. `FollowupDate` uses `is_open`, `followup_state` and `next_followup`.
  - New exported type `LeadRow = Pick<Lead, <the same 18 keys>>`. `useLeads` returns `LeadRow[]`. Typecheck then refuses any list or Home code that reads a column outside the 18; the builder must not widen the type or cast around it.
  - Adding a column to the list later means adding it to `LEADS_COLUMNS`, `LeadRow` and the test's exact list together.
- **Schedule: batches of three, in parallel.**
  - `LEADS_PAGE = 1000` (a module constant, equal to PostgREST's default max rows); `LEADS_BATCH = 3` (a module constant).
  - For batch b = 0, 1, 2, …, send the pages at offsets `(3b)·1000`, `(3b+1)·1000` and `(3b+2)·1000` together, so at most 3 requests are in flight.
  - Wait until all three have answered (settled, not first-to-fail).
  - Then walk them **in offset order**:
    - if a page is an error, reject the query with that page's PostgREST error message, as `must()` does. This is the lowest-offset failing page: an error at a higher offset is not reported when a lower page also failed. No rows are returned and no later batch is sent;
    - otherwise append its rows;
    - if it has fewer than `LEADS_PAGE` rows (including 0), **stop**: ignore every later page of this batch, whatever it holds, and send no further batch.
  - If all three pages were full, send batch b + 1.
  - Exact request counts this implies: 0, 999, 2,000 or 2,014 leads → 3 requests; 3,000 or 3,001 leads → 6.
  - Pseudo-code, for the builder (shape, not literal code):
    ```
    for (let b = 0; ; b++) {
      const offs = [0, 1, 2].map(i => (b * LEADS_BATCH + i) * LEADS_PAGE);
      const res = await Promise.allSettled(offs.map(fetchPage));   // fetchPage = the query above with .range(o, o + LEADS_PAGE - 1)
      for (const r of res) {                                        // offset order
        if (r.status === "rejected") throw r.reason;                // lowest-offset error wins
        rows.push(...r.value);
        if (r.value.length < LEADS_PAGE) return dedupe(rows);
      }
    }
    ```
    `fetchPage` rejects through `must()` with the PostgREST error message, as today.
  - No `count=exact` request and no `Prefer: count=…` header.
- Rows are concatenated in page order and de-duplicated by `id`, keeping the first occurrence (a lead whose `next_followup` changes between two page requests could otherwise appear twice in one load).
- Unchanged: query key `["leads"]` (Home and the leads page share the cache, and Home still reads every lead: option a2 declined), `useLead` (still `select("*")`: the lead page reads every column), `useActivities` and every other hook. No screen, copy or flow changes.
- **Prop types (builder):** `FollowupDate` in `LeadsPage.tsx` takes `{ lead: LeadRow }`. `LeadDetail` passes a full `Lead`, which is assignable to `LeadRow`. Any `Lead` annotation on list rows in `LeadsPage.tsx` becomes `LeadRow`. `Home.tsx` needs a change only if typecheck asks for one (it uses inferred types today).
- **Server cost:** each request still sorts the whole view (offset paging). At 2,018 leads that is ~50 ms locally per request, three at a time. Below 2,000 leads, a load makes up to two extra requests that return `[]`.
- **Invariant:** each environment's PostgREST "Max rows" must be at least 1,000 (the default on hosted and local; `config.toml` sets none). A lower value would end the loop early; the nightly completeness check (FR-6) is what catches that on dev. Raising Max rows above 1,000 is harmless.
- **Accepted limit:** a lead created or re-dated while the pages load may be missed for that one load; the next refetch shows it.
  - With parallel pages (AC-10, reviewer 9p Nit 1), this applies to a re-date in **either** direction. A lead moved from a page not yet read to one already read, or from one already read to one not yet read, can be missed (or shown twice, which the de-duplication removes).
  - It happens only when there are more than 1,000 leads (more than one page) and only for that one load. Every write refreshes `["leads"]`, so the next refetch shows it. The sequential version had the same exposure, over a longer window.

### FR-11 RLS policy InitPlans (builder; needs the schema lock; added 2026-12-09, Sankar's D4 speed decision; AC-9)
**Why.** D4 attempt 1 (run 48261372947) failed both speed rows. Root cause (architect, "D4 speed failure", plan session log): the policies call `is_aal2()`, `is_staff()`, `is_super()` and `auth.uid()` per row. `is_staff()`/`is_super()` reach `my_role()`, which is `security definer` and can't be inlined or estimated, so the RLS filter on `leads` and `lead_activities` is estimated at 1 row (actual 2,018). On that estimate the planner joins `leads` to `lead_overview`'s `act` aggregate with a nested loop that re-runs the aggregate once per lead: about 1.3 s per page locally at 2,000 leads, 22 s at 6,000, and every page pays it. Wrapping each helper in a scalar sub-select makes Postgres evaluate it once per statement as an InitPlan; the planner then estimates the real row count and hashes the aggregate once (measured locally: 1.3 s → 50 ms per page).

**File:** `supabase/migrations/20261209000008_rls_policy_initplans.sql`. Use exactly this name, whatever the build date (it sorts after `20261208000007`; the `000008` number is no longer free for the rejected `parity_manifest` or the not-chosen `reapply_audit_actor_and_reset_reason` slugs). Copy this block exactly, byte for byte:

```sql
-- Pulsebay Command Centre — 00b: RLS policies call their helper functions once per statement
--   * Every policy in public wraps is_aal2(), is_staff(), is_super() and auth.uid() in a scalar
--     sub-select, so Postgres runs each one once per statement (an InitPlan) instead of once per
--     row, and the planner estimates the real row count (spec 00b FR-11).
--   * Only the USING expressions change. Policy names, tables, commands, permissive/restrictive
--     and roles stay as migrations 1, 3 and 4 created them. No WITH CHECK, function, grant,
--     view or table changes.
--   * can_see_location(id) takes a column, so it still runs per row.
-- Runs in one transaction and is safe to run twice.

begin;

-- 1. Two-step sign-in (restrictive, all commands) on all 19 RLS tables
do $$ declare t text; begin
  foreach t in array array['settings','locations','staff_users','staff_user_locations','staff_invites',
                           'audit_events','business_events',
                           'operating_entities','location_billing_models','landlords','landlord_locations',
                           'services','tariffs','ref_items','aggregators','holidays',
                           'leads','lead_activities','short_term_enquiries'] loop
    execute format('alter policy require_aal2 on public.%I using ((select public.is_aal2()))', t);
  end loop;
end $$;

-- 2. Staff read reference and lead data (migrations 3 and 4)
do $$ declare t text; begin
  foreach t in array array['operating_entities','location_billing_models','landlords','landlord_locations',
                           'services','tariffs','ref_items','aggregators','holidays',
                           'leads','lead_activities','short_term_enquiries'] loop
    execute format('alter policy staff_read on public.%I using ((select public.is_staff()))', t);
  end loop;
end $$;

-- 3. Foundation read policies (migration 1)
alter policy settings_read             on public.settings             using ((select public.is_staff()));
alter policy business_events_read      on public.business_events      using ((select public.is_staff()));
alter policy staff_invites_read        on public.staff_invites        using ((select public.is_super()));
alter policy audit_events_read         on public.audit_events         using ((select public.is_super()));
alter policy staff_users_read          on public.staff_users          using ((select public.is_staff()) or user_id = (select auth.uid()));
alter policy staff_user_locations_read on public.staff_user_locations using ((select public.is_staff()) or user_id = (select auth.uid()));
alter policy locations_read            on public.locations            using ((select public.is_staff()) or public.can_see_location(id));

commit;
```

**The 38 policies** (19 + 12 + 7), as `pg_policies` lists them before and after: `require_aal2` (restrictive, `ALL`, `{authenticated}`) on the 19 tables of section 1; `staff_read` (permissive, `SELECT`, `{authenticated}`) on the 12 tables of section 2; and the 7 of section 3 (permissive, `SELECT`, `{authenticated}`). No `public` policy exists outside this list today (migrations 2, 5, 6 and 7 create none).

**Why it is safe.**
- **Same meaning.** All four helpers are `stable` and read only the request's JWT claims (`request.jwt.claims`) and, through `my_role()`, the caller's own `staff_users` row, neither of which changes within a statement. One value per statement therefore equals the per-row value. `OR` with the per-row `user_id = …` and `can_see_location(id)` terms is unchanged.
- **Same shape.** `alter policy … using (…)` without `to` keeps each policy's roles; it can't change a policy's command or permissive/restrictive flag. No policy has a `WITH CHECK` today, and none is added (browsers hold no insert, update or delete grant; writes go through `security definer` functions as the owner, which RLS doesn't apply to).
- **Idempotent and re-run safe.** Running the file again sets the same expressions. On `tests/run.sh`'s second pass, migrations 1, 3 and 4 drop and recreate the old per-row policies, then this file wraps them again, so the end state is the same. If a policy were missing, `alter policy` errors and the one transaction leaves the database as it was.
- **Nothing else moves.** No function body, grant, view or column changes, so `lead_overview` is not recreated (the `select l.*` rule is untouched), `tests/grants.sql` stays green, and parity changes only the 38 `policy … using=<md5>` lines (the reference and dev both change once dev has the push; the line count is unchanged).
- **mfa_fresh and require()** are untouched: they live in the write functions, not in policies.

**Owner step (Sankar; plain English in the plan):** after the FR-11 review, `supabase db push --remote --dry-run` on dev from the feature branch must list **only** `20261209000008_rls_policy_initplans.sql`; then `supabase db push --remote`; then `supabase migration list --remote` shows eight migrations on both sides. If the push errors: stop, don't retry, paste the error (no password) → `Blocked - needs architect`; the transaction leaves dev unchanged, and only while the file has run on no hosted project may its text be corrected (architect amendment, Sankar's OK). From the push on, the file is never edited; a correction is a new migration. Until the push, any dispatch reads parity row 1 `7 of 8 migrations` and row 2 lists the 38 policy lines, so D4 attempt 2 is dispatched only after the push.

**Tests first (tester; one new DB file, e.g. `tests/rls.sql`, run after `tests/grants.sql` in `tests/run.sh`; plan S9e).** Made-up data only (`@example.test` for new users and lead emails; existing `tests/*.sql` users may be reused). No existing check in `tests/{foundation,settings,leads,grants}.sql` is edited.
1. **Who-sees-what matrix (characterization; green before FR-11 and unchanged after).** Personas through `_as()` or an equivalent claims setter: no claims; aal1 staff; aal2 super admin; aal2 staff; aal2 landlord with one location; aal2 disabled staff; aal2 `sub` with no `staff_users` row. Relations: the 19 RLS tables plus `lead_overview`, `current_tariffs` and `current_billing_models`. Expected counts come from the rules, computed as `postgres` (RLS bypassed) where needed: super admin sees every row; staff every row except `staff_invites` and `audit_events` (0); landlord only its own `staff_users` row, its own `staff_user_locations` rows and the `locations` those name, 0 elsewhere (including every lead relation, `settings`, `staff_invites` and `audit_events`); a disabled staff member sees only its own `staff_users` row and its own `staff_user_locations` rows (the `user_id = auth.uid()` term; `my_role()` ignores inactive rows), 0 elsewhere; aal1 and the unknown `sub` see 0 everywhere. The matrix needs at least one row in every relation it asserts as visible, so an empty table never passes vacuously. Also: the 38-policy list above (name, table, command, permissive, roles, no `WITH CHECK`) matches `pg_policies` exactly.
2. **Policy form (red first: 0 of 38 today; 38 of 38 after).** For every row of `pg_policies` with `schemaname = 'public'`, in both `qual` and `with_check`: every call of `is_aal2(`, `is_staff(`, `is_super(`, `is_landlord(`, `my_role(` or `uid(` (with or without a `public.`/`auth.` prefix, as `pg_get_expr` prints it for the session's `search_path`) appears only in the deparsed sub-select form `( SELECT [schema.]fn() AS fn)`. On failure the message lists the offending `table.policy` names, sorted. This also holds every later table to the rule (04's approvals table onward).
3. **Plan check (red first).** In a block that is rolled back: insert about 2,000 made-up leads (`E2E Plan Co NNNN`, `plan-NNNN@example.test`, no mobile) with one `call`/`no_answer` activity each, as `postgres`; `analyze public.leads, public.lead_activities` (allowed in a transaction; the statistics roll back with it); then as aal2 staff run `explain (analyze, format json)` of FR-10's first page: `select * from public.lead_overview order by next_followup asc nulls last, id asc offset 0 limit 1000`. Assert the aggregate node over `lead_activities` that builds the `act` CTE (not under a `SubPlan`) has `Actual Loops` = 1. The two correlated `unanswered_attempts` sub-selects are `SubPlan` index scans that run once per lead by design and are excluded. Red today with loops ≈ 2,000 (2,018 in the architect's run). A time bound is optional and the tester's call (local: ~1.3 s before, ~50 ms after); if one is added it must be loose enough to be stable on CI's Postgres 16 container (for example < 500 ms).
- `MIN_CHECKS` rises by the new `ok` lines, with `pass.txt` re-captured from a green CI log and `short.txt` = floor − 1, by the procedure Sankar approved at the Stage 2 gate (every assertion stays as strict). The local `test:db` floor becomes 203 + the new checks.
- Non-vacuity of 1 is that it is green on both sides of a change that touches every policy; the verifier also runs a negative control on a throwaway copy (for example `alter policy staff_read on public.leads using (true)` turns the landlord row red) and logs it.

**Reviewer focus:** the policy diff only. Each new expression equals the old one with helpers wrapped; no `to`, `as`, `for` or `with check` clause; 38 policies, no more, no fewer.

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
- **Performance (FR-11, NFR-02):** each `lead_overview` page costs O(leads) database time, not O(leads²): the `act` aggregate runs once per statement. Local measure at 2,018 leads: ~50 ms per page (was ~1.3 s); at 6,000 leads ~170 ms (was ~22 s). Expected on dev (estimate, D4 attempt 2): median 2.3–2.6 s for both speed rows, most of it network from the US runner. **Measured on D4 attempt 2:** 2,784 ms (leads list) and 2,563 ms (Home).
- **Performance (FR-10 as amended, AC-10):**
  - What D4 attempt 2 showed: the remaining time was three sequential requests, each with a ~270 ms round trip from the US runner to Mumbai, plus ~0.45 s of transfer per full 1,000-row page (dev already gzips: 87 KB on the wire per page).
  - The 18 columns cut each page from ~1,060 KB to ~440 KB unpacked (an estimated 40–50% fewer bytes on the wire) and cut server time ~15–25%. Parallel batches turn three waits into one.
  - Expected on dev (estimate, D4 attempt 3): about 1.4–1.6 s for the leads list and 1.2–1.4 s for Home.
  - **Measured on D4 attempt 3 (run 48343643647):** leads list median **1,975 ms**, Home **2,170 ms**. Both pass, with about 0.8 s of margin under 3 s. That is slower than the model (by ~0.4 s for the list and ~0.9 s for Home): the parallel pages likely don't save as much as modelled, and Home is now the slower row. No further improvement in 00b (Decisions); the margin is watched nightly.
  - Real leads carry notes and other text that speed data doesn't, so the saving from fewer columns is larger in production than in this test.

## Data model changes
Needs the schema lock (held by 00b for two migrations, FR-1 and FR-11; widened 2026-12-09).
- **`20261208000007_service_role_grants.sql`** (FR-1): privileges only. No tables, columns, RLS or policies change, and no data.
- **`20261209000008_rls_policy_initplans.sql`** (FR-11): RLS policy expressions only. The 38 `public` policies keep their names, tables, commands, permissive/restrictive flags and roles; only `USING` changes (helpers wrapped as `(select …)`). Who sees which row is unchanged. No tables, columns, functions, grants, views or data change; `lead_overview` is not recreated.
- **No other migration.** D1 = B, so `20261208000008_parity_manifest.sql` (option A) is rejected and must not be written. The `parity_reader` role is created by hand on dev (FR-9 step 4), outside the migrations. A second speed improvement after D4 attempt 2 (Decisions) is an app or hosted-setting change, not a migration. The chosen one (FR-10 as amended, AC-10) is app-only: no migration and no hosted setting.
- No change to `lead_overview`, so it is not recreated.
- **D3 drift (2026-12-09): still no new migration.** Dev is brought back to the files by re-running the existing `20261128000002` (FR-9 step 7) and dropping a platform object (FR-9 step 8). A follow-up migration re-creating the three functions was considered and not chosen: it would be a permanent no-op everywhere except dev and would need the schema-lock text widened on `main`. If Sankar prefers it anyway, it is `<date>000009_reapply_audit_actor_and_reset_reason.sql` (the `000008` number now belongs to FR-11): a two-line header comment, then lines 5–66 of `20261128000002_audit_actor_and_reset_reason.sql` byte for byte (`begin;` … `commit;`), so every body hash matches the reference.

## Existing code affected
| File | Change | Owner | Coverage today |
|---|---|---|---|
| `supabase/migrations/20261208000007_service_role_grants.sql` | new | builder | new `tests/grants.sql` |
| `supabase/migrations/20261209000008_rls_policy_initplans.sql` | new (FR-11) | builder | new FR-11 DB file (e.g. `tests/rls.sql`): matrix green before, form and plan checks red first |
| `tests/rls.sql` (name is the tester's call), `tests/run.sh` (runs it after `grants.sql`), `tests/db-junit.mjs` `MIN_CHECKS` and its `pass.txt`/`short.txt` | new / mod (FR-11) | tester | DB checks run twice |
| `tests/shim.sql`, `tests/run.sh`, `tests/db-junit.mjs` (`MIN_CHECKS`), `tests/grants.sql` | mod / new | tester | DB checks run twice |
| `tests/tools/db-junit.test.mjs` (`MIN_CHECKS` constant; `pass.txt` re-captured, `short.txt` = floor − 1) | mod, approved by Sankar 2026-12-08; assertions unchanged | tester | itself |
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
| `web/src/staff/leads/data.ts` | `useLeads` pages through `lead_overview` (FR-10; D2 = a). Amended 2026-12-09 (AC-10): `LEADS_COLUMNS` (the 18 columns), `LEADS_BATCH = 3`, parallel batches, new exported type `LeadRow`, `useLeads` returns `LeadRow[]`. `useLead` keeps `select("*")` (the lead page reads every column) | builder | `data.test.ts` (characterization, FR-10 cases); AC-10 cases red first (tester) |
| `web/src/staff/leads/LeadsPage.tsx` | prop type only (AC-10): `FollowupDate` takes `LeadRow`; list rows typed `LeadRow`. No markup, copy or behaviour change | builder | e2e leads journeys; typecheck |
| `web/src/staff/pages/Home.tsx` | none expected (inferred types); a `LeadRow` annotation only if typecheck asks | builder | e2e Home; typecheck |
| `web/e2e/hosted/speed.spec.ts` (`collectList`), `web/e2e/helpers/speed.ts` (offset-order completeness helper), `web/e2e/guards/speed.spec.ts` (its cases) | FR-6 amendment (AC-10): pages summed in offset order | tester | `guards` cases; D4 attempt 3 |
| `.claude/hooks/*`, `ci.yml`, `supabase/config.toml`, `seed.sql` | none | — | — |

**Hook (item 7): no change.** `allowed-supabase-refs` already holds dev, and staging is 00c's. The gate only sees Claude's Bash commands; CI is not hooked. Sankar runs `db push`, `migration repair` and the SQL himself. If Claude ever needed `psql` to the dev pooler, R9 already allows the dev ref (it doesn't need to: no Supabase access from the workspace).

## Backward compatibility & data migration
- **Users:** none affected; no screen, copy or flow changes (FR-10: the leads list and Home count every lead past 1,000 instead of silently stopping, and nothing else changes). The AC-10 amendment changes only how the list is fetched (18 columns, three pages at a time), so the lists appear sooner; the lead page still loads every field.
- **The app:** never uses the service key. The `admin` function is unaffected (FR-1).
- **Hosted:** dev gets the two migrations (by Sankar; FR-11 after its review, before D4 attempt 2), about 2,000 tagged leads with 2,000 activities, the `e2e-speed` fixture, the `regression@pulsebay.in` account and, with D1 = B, the `parity_reader` role. Staging and prod get the same migrations when they exist (intent decision 2). Prod's `service_role` gains the FR-1 table access and loses its platform defaults. FR-11 changes no visible row for any user; lists are faster.
- **Developers:** `supabase start` locally gives `service_role` only the FR-1 grants; any local script that reads other tables with the service key must use an RPC or a new grant migration. `tests/run.sh` gains `grants.sql`.
- **CI:** PR runs carry the run tag `<run id>-<attempt>` instead of `<run id>`. Rows from older runs keep their old tags and still pass the run-scope rules (the teardown checks only rows created after the run's watermark).
- **Future features (rule):** any new `service_role` access (for example 06's scheduler) needs an explicit grant in its migration and a line in `tests/grants.sql`; any new table, sequence or function needs explicit grants for `authenticated` (all migrations already do this). Any new RLS policy calls its helpers as `(select public.fn())` (FR-11); the FR-11 policy-form check fails otherwise.

## API / interfaces
- **E2E environment:** `E2E_RUN_ID` (now `<GITHUB_RUN_ID>-<GITHUB_RUN_ATTEMPT>` by default in CI); new `E2E_PARITY_DIR`. Unchanged: `E2E_TARGET`, `E2E_BASE_URL`, `E2E_SUPABASE_URL`, `E2E_ANON_KEY`, `E2E_SERVICE_ROLE_KEY`, `E2E_CHROME_PATH`.
- **Build output:** `web/dist/build-target.json` `{supabaseUrl, appEnv}`.
- **Playwright projects:** `guards`, `fixtures`, `auth`, `e2e`, `smoke` (all targets); `speed-data`, `hosted` (dev only).
- **Fixture users:** the four from 00a, plus `e2e-speed@example.test` (D6).
- **Workflow:** `regression.yml` inputs `target`, `prove_failure_email`; schedule `30 20 * * *`; concurrency `regression-dev`; artifacts `regression-evidence-dev` and `regression-evidence-dev-attempt-<n>`.
- **Secrets:** `DEV_SUPABASE_URL`, `DEV_SUPABASE_ANON_KEY`, `DEV_SUPABASE_SERVICE_ROLE_KEY` (existing); `DEV_PARITY_DB_URL` (new, D1 = B).
- **`useLeads`:** same signature and query key `["leads"]`; internally pages per FR-10 (`select=<LEADS_COLUMNS>`, `order=next_followup.asc.nullslast,id.asc`, `offset`/`limit`, page size 1,000, batches of 3 in parallel). **Return type changes (AC-10) from `Lead[]` to `LeadRow[]`** (`Pick<Lead, …18 keys>`, exported from `data.ts`); its only users are `LeadsPage.tsx` and `Home.tsx`. `useLead` is unchanged (`Lead`, `select=*`).
- **Summary CLI:** `--hosted-row "<name>"` (repeatable). The 11 row names in FR-8 are a fixed interface.
- **Parity line format** (FR-4): a fixed interface between `manifest.sql` and the comparator.

## UX flows & screens
None (no user-facing change). The run summary rows are specified under FR-8.

## Test strategy
Author: sdlc-tester · 2026-12-08, updated after the Stage 2 gate (architect bcacd26) · Matches the approved decisions D1 = B, D2 = a, D3 = landlord at HQ, D4 = as FR-1, D5 = a, D6 = a, the `MIN_CHECKS` approval and the size guardrails. Every tester open question is settled or acknowledged (below).

Every AC has a test or a named CI run as its evidence. No existing check in `tests/{foundation,settings,leads}.sql` and no assertion in `web/e2e/specs/**` is edited (N2b adds a clean-up before `prices.spec`'s existing assertions; none is removed or loosened). 00a's conventions carry over unchanged: exact strings, HTTP 200 asserted before every "0 rows" REST check, waits on state only, `retries: 0`, `forbidOnly`, `workers: 1`, no `skip`/`fixme`, node:test cases 10 s each (one stated exception below).

**New Node-only Playwright files run in the `guards` project** (no browser, no network, every PR). `playwright.config.ts` widens `guards`' `testMatch` from `fixtures/guard.spec.ts` to that file plus `web/e2e/guards/*.spec.ts`. They test pure helpers that the `hosted`, `speed-data`, `fixtures` and teardown code call, so the logic that decides pass/fail on dev is proven on every PR, and only the network call is left to the dispatch.

### AC → test map

| AC | Test file(s) | Kind | Regression? | Prod-smoke-safe? | First seen failing (expected reason) |
|---|---|---|---|---|---|
| 1 Grants | `tests/shim.sql` (hosted defaults), `tests/grants.sql` (new), `tests/run.sh` (adds `grants.sql` after `leads.sql`), `tests/db-junit.mjs` `MIN_CHECKS`; PR `e2e` run; first dev dispatch parity row 3 | DB + CI-run evidence | yes | no; SQL never runs against hosted | Shim and `grants.sql` land in one `test:` commit before FR-1. Before the migration, exactly checks **0, 1, 5 and 6a** are red, and checks 2, 3, 4 and 6b already pass (the shim copies dev). `MAINTAIN` is named in the red lists only on Postgres 17 or later, so never in CI's Postgres 16 `db` job. The `db` job stops at check 0 with **`ERROR: permission denied for table staff_users`**, the same error as dev run 47472725995. Every existing check (191) must still print `ok` before it; if the shim alone breaks an existing check, stop and route to the architect (it would be a hosted bug, not a test change). Details below. |
| 2 First green dev run, N2 | the `guards`, `fixtures`, `auth`, `e2e` and `smoke` projects via a `regression.yml` dispatch; `web/e2e/guards/run-tag.spec.ts`; `web/e2e/guards/scheduled-prices.spec.ts`; `prices.spec.ts` N2b clean-up | e2e + unit + CI-run evidence | yes | no (writes) | `run-tag.spec`: `runId()` gives `"123"` today, expected `"123-2"` with `GITHUB_RUN_ATTEMPT=2`. `scheduled-prices.spec`: helper missing. The dev run itself: dev has never passed (47472725995); the evidence is the first dispatch where those five projects pass, then "Re-run all jobs". `speed-data`, `hosted` and the 11 hosted rows may still be red on it (AC-4/5/6). Re-run proof of the leftover clean-up: proof branch P2 below. |
| 3 Guards not vacuous | `web/e2e/fixtures/guard.spec.ts` (new cases for `guardBuild`, run scope on dev, smoke origin, child runs); `tests/tools/build-target.test.mjs` | unit + child-run + node:test | yes | `guardBuild` and the smoke origin check: yes (file reads only) | `guardBuild` not exported; the teardown logs "Run scope: skipped …" and resolves instead of throwing; `build-target.json` not written (no plugin). Every refusal case also asserts **0 fetch calls**. |
| 4 Parity | `tests/parity/manifest.sql`; `web/e2e/helpers/parity.ts` via `web/e2e/guards/parity.spec.ts`; `web/e2e/hosted/parity.spec.ts`; `tests/run.sh` manifest line; proof branch P1 | unit + DB + hosted + CI-run evidence | comparator and manifest line: yes; hosted rows: nightly | no | Comparator cases (including `platform-default` lines and the PUBLIC default line) fail until `parity.ts` exists. Non-vacuity on dev: P1 dispatch with the three index-only plants: row 1 shows 1 difference, row 2 exactly the 2 index lines, row 3 exactly the `audit_events` line. |
| 5 Hosted-only checks | `web/e2e/hosted/hosted.spec.ts`; `web/e2e/helpers/hosted-checks.ts` via `web/e2e/guards/hosted-checks.spec.ts` with recorded responses in `web/e2e/fixtures/hosted/*.json`; proof branch P1 | hosted + unit + CI-run evidence | yes (nightly); recorded cases every PR | no (runs with fixture tokens; the OTP call sends a real email) | Recorded-response cases fail until the helpers exist. `admin`, RLS and SMTP rows red on P1. Sign-up, email code and TOTP rows are proven red only by recorded responses (dev's dashboard is never changed). |
| 6 Speed | `web/e2e/speed/speed-data.setup.ts`; `web/e2e/hosted/speed.spec.ts`; `web/e2e/helpers/speed.ts` via `web/e2e/guards/speed.spec.ts`; `web/src/staff/leads/data.test.ts` (D2 a) | hosted + unit + CI-run evidence | yes | no (writes on first run) | `data.test.ts` paging cases red today: **`expected 1000 to be 2014`** and **`expected 1000 to be 2000`** (rows returned by `useLeads`; the fake PostgREST honours the FR-10 two-key order and shuffles tied rows). Helper cases fail until `speed.ts` exists. Threshold non-vacuity: P1 sets the limit to 1 ms. |
| 4/5/6 together: the full nightly | one `regression.yml` dispatch on the feature branch's final code | CI-run evidence | yes (nightly) | no | Not red-first. Evidence: one run whose `summary.md` shows every suite row and all 11 hosted rows `pass` (10 under the AC-4 fallback, with row 2 absent from `--hosted-row`). The run is cited by id; AC-2 does not depend on it. |
| 7 Nightly, failure email | `tests/hooks/repo-config.test.mjs` (new `regression.yml` cases); `prove_failure_email` dispatch; 3 scheduled runs after merge | static + CI-run evidence | config cases: yes | n/a | Config cases red today: no `schedule`, concurrency group is `regression-${{ inputs.target }}`, no `prove_failure_email`, `timeout-minutes: 20`. |
| 8 No regressions | all existing suites; `tests/tools/db-junit.test.mjs`; `tests/tools/regression-summary.test.mjs` (FR-8); fixtures before/after + new end-of-run re-hash; verifier diff checks | unit + DB + e2e + CI-run evidence | yes | smoke only | FR-8 summary cases red until `--hosted-row` exists. End-of-run re-hash: pure comparison case red until written. |
| 9 RLS InitPlans (FR-11; drafted by the architect 2026-12-09, confirmed and adjusted by the tester in S9e) | `tests/rls.sql` (new; after `tests/grants.sql` in `tests/run.sh`; one transaction ending in `rollback`, `ON_ERROR_ROLLBACK on`, every `set role` with its own `reset role`, made-up `@example.test` personas and data only); `MIN_CHECKS` re-capture (9h); Sankar's dev push; D4 attempt 2 | DB + CI-run evidence | yes | no; SQL never runs against hosted | **Check 1, green before** FR-11 (characterization) and unchanged after: 156 `ok` lines = 1 non-vacuity line (all 22 relations hold rows; the landlord and the disabled staff member each own a `staff_user_locations` row) + 154 persona × relation lines (`ok  who sees what: <persona> sees <every row / no row / only its own rows / only its linked rows> in <relation>`; expected counts from the rules, counted as `postgres`) + `ok  public holds exactly the 38 policies of FR-11 (name, table, command, kind, roles; no WITH CHECK)`. The disabled staff persona expects its own `staff_users` and `staff_user_locations` rows (FR-11 item 1; plan 9e's "disabled nothing" is the shorthand). Negative control (local, 2026-12-09): `alter policy staff_read on public.leads using (true)` in a throwaway migration → `FAIL: who sees what: aal2 landlord; leads: expected 0 (no row), got 3` (also the disabled and no-staff-account rows); in a full `run.sh` `leads.sql:97` stops first, so the control runs `rls.sql` with `ON_ERROR_STOP=0`. **Check 2, red:** `FAIL: every public policy calls is_aal2, is_staff, is_super, is_landlord, my_role and auth.uid only as (select ...): 0 of 38 (bare: aggregators.require_aal2, … tariffs.staff_read)` (all 38 named, sorted); `run.sh` stops here. **Check 3, red** (seen with `ON_ERROR_STOP=0`): the fixture tops `leads` up to exactly 2,018 (one `call`/`no_answer` activity per made-up lead), then `ok  lead page plan: aal2 staff reads a full first page of 1000 out of 2018 leads` (guards against a vacuous 0-row plan) and `FAIL: lead page plan: the act aggregate over lead_activities runs once per statement (Actual Loops = 1) (got 1 act aggregate node(s), loops: 2018; leads: 2018)`. No time bound (plan shape only). **After FR-11** (spec block applied in a scratch copy): checks 2 and 3 `ok` (`38 of 38`, loops 1), check 1's 156 lines byte-identical, 362 `ok` in all (203 + 159; the 9h floor), `ok  every migration ran a second time without error` still prints, `tests/grants.sql` unchanged. Hosted: D4 attempt 2 both speed rows < 3,000 ms, parity row 1 `8 of 8 migrations`. |
| 10 Leads list: 18 columns, parallel batches (FR-10 as amended, FR-6 amendment; drafted by the architect 2026-12-09, **confirmed and adjusted by the tester in 9l**, see "AC-10 in detail") | `web/src/staff/leads/data.test.ts` (fake PostgREST: projects a column `select`, records in-flight counts and headers; 9l adds `failAt`/`pageAt` by offset, `ticksAt` arrival order in macrotask ticks, and records `answered`, `answeredBefore`, `responseIds`); `web/e2e/helpers/speed.ts` `listVerdict` via `web/e2e/guards/speed.spec.ts`; `web/e2e/hosted/speed.spec.ts` `collectList`; D4 attempt 3 | unit + hosted + CI-run evidence | yes | no (writes on first run) | **Red on S8's `data.ts`** (13 `data.test.ts` cases, exact messages in the 9l commit body): the 18-column `select` (got `*`); 999 rows and 0 rows → 3 requests (`expected 1 to be 3`); 3,000 and 3,001 rows → 6 (`expected 4 to be 6`); batches of 3 (`expected 1 to be 3`, in flight); reverse arrival (`answered` `[0, 1000, 2000]`, not `[2000, 1000, 0]`); stop rule, middle-page error, two errors (lowest offset), error past the stop and no-partial-result (each: offset 2000 never requested); moved lead (`expected 2 to be 3` requests). **Green before and after** (no expected value edited): 2,014 rows with ties and nulls in order, each id once; 2,000 rows → 3 requests, the third `[]`; `order=` and `limit=1000` on every request; no `Prefer: count`; query key `["leads"]`; ordered nulls last; first-page and second-page errors reject with that message; plus the new characterization `useLead` still sends `select=*`. **14 `listVerdict` guard cases** red until the helper exists (`listVerdict is not a function`). `LeadRow`: typecheck plus the verifier's grep, no test file. Hosted: D4 attempt 3, both speed rows < 3,000 ms. |

### AC-1 in detail: grants
**Shim (FR-2).** Exactly FR-2's lines, appended after the existing ones: `bypassrls` and schema usage for `service_role`; the tables default (`truncate, references, trigger` to the three API roles); `maintain` inside the `server_version_num >= 170000` block, so it is added only on Postgres 17 or later; and `revoke execute on functions from public`. No sequence or function grant lines. The commit body quotes dev's three `defaclrole = postgres` rows from `dev-fr9-step1.md` query 2. `supabase_admin`'s rows are not copied. The shim also gains the empty `supabase_migrations.schema_migrations` table for the manifest line (AC-4). `reset.sh` strips only `create role` lines, so these run.

**`tests/grants.sql`**, run as `postgres` on `cctest`. Each line is one `_t` or refusal check. Messages are fixed strings plus, on failure only, the lists that differ, so the `ok` text is identical every run.
- **0 (reproduces the dev failure, first in the file):** `set role service_role; select count(*) from staff_users; reset role;` → `ok  service_role can read staff_users`. Before FR-1 this raises `permission denied for table staff_users` (db-junit's error testcase), exactly the dev symptom.
- **1:** service_role's relation privileges in `public` (relkinds `r,p,v,m,f`, from `aclexplode(coalesce(relacl, acldefault('r', relowner)))`) equal exactly the 15 FR-1 pairs. Message `service_role table privileges are exactly the 15 of FR-1`, plus `(extra: <rel>.<PRIV>, …; missing: …)` on failure, sorted.
- **2:** no service_role privilege on any sequence in `public` (lists offenders).
- **3:** service_role has direct EXECUTE on exactly `apply_staff_invite(uuid, text)` and `apply_invite_for_existing(text)` among `public` functions (grantee = service_role, not PUBLIC).
- **4:** `anon`: no privilege on any relation or sequence in `public`. `authenticated`: only SELECT on relations, nothing on sequences. Two checks.
- **5:** `pg_default_acl` for `defaclrole = postgres`, namespace `public`: no entry grants anything to `anon`, `authenticated` or `service_role`.
- **6 (behaviour as service_role):**
  - 6a `update staff_users set updated_at = now() where email = <an existing row from foundation.sql>` succeeds (not `full_name = full_name`: `audit_row()` writes nothing for an update that changes nothing, so that form would stay red after FR-1; tester, S2a), and a new `audit_events` row exists for it with `actor is null` (actor taken by `max(id)`/`at` watermark before and after, not by count of all rows).
  - 6b `delete from tariffs where …`, `update audit_events set … where …`, `insert into leads …` are each refused **with an error starting `permission denied for table`**. A plain `_fails` is not enough: the version-guard and append-only triggers would also refuse, so without the message check these cases would pass even if FR-1 over-granted. These three pass before FR-1 too; they are labelled characterization ("stays refused"), and their non-vacuity is that a `grant delete on tariffs to service_role` in a throwaway copy turns 6b red (verifier negative control, logged).
- `MIN_CHECKS` rises by the number of `ok` lines added (grants checks plus the manifest line below). **This touches an existing test**: `tests/tools/db-junit.test.mjs` hard-codes `MIN_CHECKS = 191`, and its `pass.txt` (191 lines) and `short.txt` (190) captures sit at the old floor. Approved by Sankar at the Stage 2 gate: after FR-1 is green, re-capture `pass.txt` from a real green `run.sh` (CI log) with `grants.sql`, regenerate `short.txt` as floor − 1, and set the constant to the new floor, in one `test:` commit. Every assertion stays as strict; only the number moves up.
- **Expected red, exactly (in CI, Postgres 16, before the migration):** checks **0, 1, 5 and 6a** are red, and no other check:
  - 0: `permission denied for table staff_users` (the `db` job stops here; `ON_ERROR_STOP` ends the file);
  - 1: extras `TRUNCATE`, `REFERENCES`, `TRIGGER` on each of the 22 relations, and the 15 FR-1 pairs as missing;
  - 5: the `postgres` tables default granting `TRUNCATE`, `REFERENCES` and `TRIGGER` to `anon`, `authenticated` and `service_role`;
  - 6a: `permission denied for table staff_users`.

  `MAINTAIN` appears in the 1 and 5 lists only on Postgres 17 or later, never in CI. The verifier sees check 0 in the PR `db` job, then lists 1, 5 and 6a from a never-merged CI run of a copy with `ON_ERROR_STOP` off (Claude's workspace has no Postgres). Any other red check is a finding for the architect.
- **Already green before the migration (characterization, "stays"):** 2 (sequences are owner-only, as on dev), 3 (the two direct grants exist since migration 1, and the function default no longer gives PUBLIC EXECUTE), 4 (the migrations already revoke `anon` and `authenticated`), 6b. Each one's non-vacuity is a verifier negative control on a throwaway copy, logged: `grant usage on sequence public.lead_ref_seq to service_role` turns 2 red; `grant execute on function public.norm_company(text) to service_role` turns 3 red; `grant insert on public.holidays to anon` turns 4 red; `grant delete on public.tariffs to service_role` turns 6b red.
- **After FR-1:** every check green on Postgres 16 in CI (and on 17 if run there), and `ok  every migration ran a second time without error` still prints.
- **Sufficiency (AC-1 bullet 3):** the PR `e2e` job on the local stack after FR-1 (whose revoke runs there too) is the evidence that the 15 grants are enough; no red-first form (the local stack grants full access before FR-1). The first green dev dispatch repeats the proof with hosted defaults. Parity row 3 = 0 differences on that dispatch closes bullet 4.

### AC-2 and N2 in detail
- **`web/e2e/guards/run-tag.spec.ts`** (env saved and restored per case): `E2E_RUN_ID` set wins; `GITHUB_RUN_ID=47472725995`, `GITHUB_RUN_ATTEMPT=2` → `47472725995-2`; attempt unset → `-1`; neither → `/^local-\d+$/`; `runMobile()` differs between attempts 1 and 2 of the same run id (`+91 9827259951` vs `+91 9827259952`); `runCompany()` is `E2E Test Co 47472725995-2`; `isRunTagged` unchanged (existing behaviour, characterization).
- **N2b, `web/e2e/helpers/scheduled-prices.ts` via `guards/scheduled-prices.spec.ts`:** a pure `classifyScheduled(rows, fixtureIds)`:
  - fixture `created_by` + reason starting `E2E scheduled price ` → leftover;
  - fixture creator with any other reason, or a non-fixture creator → foreign, and the error names id, `effective_from` and reason exactly;
  - leftovers come out latest `effective_from` first;
  - empty input → nothing to do.
  `prices.spec.ts` calls it before reading `before`, cancels leftovers through the UI as FR-3 says, and filters the `Scheduled` row by this run's reason. Its existing assertions are untouched (the verifier diffs: no removed `expect`).
- **Proof P2 (re-run with a leftover)**, never-merged branch `proof/00b-rerun-leftover` from the feature branch. One tester commit: in `prices.spec.ts`, throw `"P2: deliberate stop after scheduling"` right after "Scheduled" shows, only when `GITHUB_RUN_ATTEMPT === "1"`. Dispatch: attempt 1 fails there (leaving a scheduled fixture price); the verifier downloads attempt 1's evidence and its summary is committed (FR-3 N2c rule 3); then "Re-run failed jobs" (`gh run rerun <id> --failed`; the workflow has one job, so it runs the whole job again with `GITHUB_RUN_ATTEMPT=2`): attempt 2 cancels it ("E2E cleanup <run id>-2" in the tariff history), `prices.spec` passes, run-scope ok. Closed unmerged. Without P2, attempt 2 of a green run never meets a leftover, so the clean-up path would be unproven.
- **AC-2 evidence** (CI-run): the dispatch URL; `regression-evidence-dev` with `expires_at` about 30 days out; `summary.md` and the JUnit/JSON results showing the `guards`, `fixtures`, `auth`, `e2e` and `smoke` projects passing and the before/after hash passing (judged on those, not on the run's overall conclusion; `speed-data`, `hosted` and the 11 hosted rows may be red and are proven under AC-4/5/6); the teardown line `Run scope: ok, <n> row(s) … (run id <id>-1)`. Attempt 2: same, with `(run id <id>-2)`, `- Run attempt: 2` in the summary, and artifact `regression-evidence-dev-attempt-2`. Attempt 1's artifact is **not** expected to survive "Re-run all jobs" (amended 2026-12-08; FR-3 N2c); instead attempt 1's job log is still downloadable by job id. Smoke row passes with the dev build (AC-7 of 00a for dev).
- **AC-2 citation (run [48089940294](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48089940294), head 68fb363):**
  - attempt 1: job 147560528602's log (90 days, to about 2027-03-08; holds the printed FR-8 summary, `156 passed`, `Run scope: ok, 12 row(s) … (run id 48089940294-1)` and the "Protected rows: unchanged" line), the verifier's 5a log entry (made while artifact 16181083764 still existed, `expires_at` 2027-01-07), and the permanent copy `sdlc/features/00b-hosted-regression/evidence/D1-48089940294-attempt-1-summary.md` (the 5a download; the architect checked it is identical to the summary printed in that job log);
  - attempt 2: artifact `regression-evidence-dev-attempt-2` (ID 16186916328, until 2027-01-07T16:03:14Z), job 147597079329's log, and the permanent copy `sdlc/features/00b-hosted-regression/evidence/D1-48089940294-attempt-2-summary.md`.

### AC-3 in detail: guards
In `web/e2e/fixtures/guard.spec.ts` (existing cases unchanged; new `describe` blocks). Each refusal case runs with a recording stub for `globalThis.fetch` and asserts 0 calls.
- **`guardBuild({ supabaseUrl, distDir })`** with a temp `distDir`:
  - refuses when `build-target.json` is missing, unparsable, or has no `supabaseUrl`;
  - refuses `https://abcdefghijklmnopqrst.supabase.co` against a target of `http://127.0.0.1:54321`, and `http://localhost:54321` against `http://127.0.0.1:54321` (origins compared, not hosts by name);
  - refuses whenever `E2E_BASE_URL` is set;
  - allows the same origin with a trailing slash or a path on either side;
  - message starts exactly `E2E guard refused: the built app points at `.
- **Run scope on dev:** the teardown's decision is exported as a pure function taking `(target, record | null, runId, supabaseUrl)` (tester's file), and the default export takes an optional record path for the test:
  - `dev` + no record → throws exactly `Run scope: skipped on dev (the fixtures project recorded no run start for this run)`, 0 fetch calls;
  - `dev` + record for another run id, and for another URL → same throw;
  - `local` + no record → resolves and logs today's skip line (characterization: guard.spec's child run depends on it);
  - `smoke`/unset/`prod` → today's skip, unchanged.
- **Child runs** (like the existing `.invalid` child case): `playwright test --project=fixtures` with a `dist` built for `127.0.0.1` and `E2E_SUPABASE_URL=http://localhost:54321`, `E2E_TARGET=local` → exit non-zero, output contains `E2E guard refused: the built app points at`, no run-start record written. `--project=smoke` with the same mismatch → non-zero, the smoke refusal message, and no page opened (the spec throws before `page.goto`).
- **`tests/tools/build-target.test.mjs`** (node:test; **60 s timeout**, the one exception to 10 s, because it runs `vite build` once into a temp `--outDir`): with `VITE_SUPABASE_URL=https://example.test/rest/v1?x=1`, `VITE_SUPABASE_ANON_KEY=dummy-anon-key-for-test`, `VITE_APP_ENV` unset → file deep-equals `{"supabaseUrl":"https://example.test","appEnv":"dev"}`; with the URL unset → `supabaseUrl: ""`; the file never contains the anon key string. Red: no file written.

### AC-4 in detail: parity
- **Comparator, `web/e2e/guards/parity.spec.ts`** on `helpers/parity.ts` (pure):
  - each of the three rows, for each class: missing file, extra file / version with no file; object line on dev only, missing on dev; grant and default lines both directions;
  - routing by prefix: `migration` lines only in row 1, `grant`/`default` only in row 3, everything else in row 2;
  - order-insensitive; trailing newline and CRLF tolerated; a duplicated line on one side counts as a difference;
  - 25 differences → message lists 20 and says 25 in total;
  - missing or empty `files.txt`, `reference.txt` or `dev.txt` → all three rows fail, naming the file and reason;
  - `dev.error.txt` present → all three fail with its text; a `postgres://` or `postgresql://` URL inside it is never echoed (defence in depth on top of FR-7's "no URL");
  - pass details are exact: `7 of 7 migrations`, `0 differences in 612 lines`;
  - **`platform-default` lines (FR-4):** routed to row 3's detail only, never to row 2 and never to a row's pass/fail. Cases: a `platform-default tables in public for supabase_admin to anon: SELECT` line on dev only, one on the reference only, and one of each → row 3 still **passes** and its detail is exactly `0 differences in <n> lines; platform defaults: <k> differences (informational)` (`<n>` counts only `grant` and `default` lines; `<k>` = 1, 1, 2). The informational lines are listed in the evidence file, not in the failure list. Zero platform differences → no suffix. A row-3 failure from a `grant` line keeps the suffix and never lists the platform lines among its differences. Row 2 passes in all these cases;
  - **PUBLIC default line:** `default functions in public for postgres to PUBLIC: EXECUTE` on the reference only (the local stack did not revoke it) → row 3 fails naming it "missing on dev"; on dev only → "on dev only". A `grant function <name>(<args>) to PUBLIC: EXECUTE` line routes to row 3 like any grantee.
- **Manifest in PR CI** (`tests/run.sh`, after the checks): runs `tests/parity/manifest.sql` twice on `cctest` and prints `ok  parity manifest ran: <n> lines, identical twice, every section present` only if both outputs are byte-identical (sorted, deterministic) and contain at least one `relation`, `column`, `function`, `policy`, `trigger` and `grant` line. The shim gains an empty `supabase_migrations.schema_migrations (version text primary key, name text)` so the query runs unchanged. This catches SQL errors and non-determinism on every PR instead of on the first dispatch; it never touches hosted.
- **Hosted rows, `web/e2e/hosted/parity.spec.ts`:** titles exactly the three FR-8 names; detail annotation per FR-4.
- **Proof P1** (never-merged `proof/00b-parity-hosted`, from the feature branch; dispatched against dev once; Sankar never `db push`es from it; dev is never changed, D5 = a). Builder commits (workflow and migration file are not test paths), all plants on the reference side and all indexes, which carry no privileges:
  - the file plant `supabase/migrations/20991231000099_parity_proof.sql`, containing only `create index if not exists zz_parity_proof_idx on public.holidays (name);`;
  - a proof-only step on the reference, before the manifest: `drop index public.business_events_type_idx;` and `revoke select on public.audit_events from service_role;`.

  Expected rows, exactly, recorded verbatim in the session log:
  - row 1 fails with **1 difference**: `20991231000099` "not applied on dev";
  - row 2 fails with **exactly 2 differences**: the `index holidays.zz_parity_proof_idx md5=…` line "missing on dev" and the `index business_events.business_events_type_idx md5=…` line "on dev only";
  - row 3 fails with **exactly 1 difference**: `grant relation audit_events to service_role: SELECT` "on dev only".

  Any other line in any row is a finding for the architect, not an accepted extra. (The earlier `norm_company(text)` drop is withdrawn: it also removed that function's grant lines from row 3.) The `platform-default` count in row 3's detail is logged as found. Then the next feature-branch dispatch shows all three green again.
- **Fallback (agreed):** if row 2 is not green on dev by the end of build day 7, row 2's hosted test, summary row and its P1 expectation move to 00c. P1 then expects rows 1 and 3 as above, and the summary passes 10 `--hosted-row` names (the repo-config and `playwright-projects` cases follow the 10 names). The comparator cases and the manifest line stay in 00b either way.

### AC-5 in detail: hosted-only checks
- **Recorded responses** in `web/e2e/fixtures/hosted/` (synthetic, hand-written, no real key or token; JWT payloads are unsigned made-up claims): `settings-ok.json`, `settings-signup-on.json`, `settings-email-off.json`, `settings-401.json`; `claims-aal2-totp.json`, `claims-aal1.json`, `claims-aal2-no-totp.json`; admin `OPTIONS` 404 / `POST` 200 pairs; RLS landlord response with 1 row, landlord 401 (must fail: 200 asserted before "0 rows"), anon 200 with rows, staff 200 `[]`; OTP 200, 422, 429, 500.
- **`guards/hosted-checks.spec.ts`:** each helper passes on the good response and fails on each bad one with its exact message. Status is asserted before the body every time.
- **`hosted/hosted.spec.ts`:** six tests titled exactly as the FR-8 rows. Node `fetch` only, never Playwright's `request` fixture. The SMTP test posts only for `regression@pulsebay.in` with `create_user: false`, and only when `E2E_TARGET=dev`.
- **Proof P1 (test-side plants, tester commit on the same branch):** admin function name `admin-parity-proof-missing` → the admin row fails on the OPTIONS status; RLS staff control expects 0 rows → fails naming the count; SMTP address `nobody-p1@example.test` (no account, so nothing is sent) → fails on 422. Each row's detail goes in the session log.
- **Limit, stated:** the SMTP proof shows that a non-200 fails the row, not that a broken SMTP setting gives a non-200. [Likely] GoTrue answers 500 on a send failure (FR-5). Sankar's one-time confirmation that the email arrived is the evidence that 200 means sent.

### AC-6 in detail: speed and the leads list cap
- **D2 = a, characterization first (`web/src/staff/leads/data.test.ts`, Vitest, committed green before any change to `data.ts`):** `renderHook(useLeads)` in a `QueryClientProvider`, with `globalThis.fetch` stubbed by a small fake PostgREST (Supabase URL and key from `vi.stubEnv` with dummy values before a dynamic import). The fake:
  - honours `select=*`, `offset`/`limit` and the `Range` header;
  - honours a multi-key `order`, including FR-10's exact two-key form `order=next_followup.asc.nullslast,id.asc` (keys applied left to right, `nullslast` on the first);
  - returns at most 1,000 rows per response, like the default max rows, and an empty array `[]` (HTTP 200) for an offset at or past the end;
  - **shuffles tied rows**: rows that tie on every key of the requested order come back in a different deterministic permutation per request (seeded by the request number), as Postgres may. With `id` as the last key there are no ties, so FR-10's order gives stable pages; a one-key order gives overlapping or skipped pages;
  - records each request's URL and headers and the number of requests in flight.

  Locked today:
  - it reads `lead_overview` with `select=*`;
  - rows come back ordered by `next_followup` ascending, nulls last;
  - a PostgREST error rejects the query with the error's message (as `must()` does today);
  - the query key is `["leads"]` (Home and the leads page share the cache).
- **Then the bug reproduction (red), FR-10's contract:**
  - 2,014 made-up rows, 300 sharing one `next_followup` and 14 with none → `useLeads` returns 2,014 rows, each id exactly once, in `next_followup` ascending, nulls last, then `id` order. Today: `expected 1000 to be 2014`;
  - **exactly 2,000 rows** → requests at offsets 0, 1000 and 2000; the third returns `[]` and the loop stops: 2,000 rows, exactly 3 requests. Today: `expected 1000 to be 2000`;
  - 999 rows → exactly 1 request; 0 rows → 1 request and `[]`;
  - every request carries `order=next_followup.asc.nullslast,id.asc` and `limit=1000`, and no request asks for a count (`Prefer: count=…` absent);
  - pages are sequential: at most 1 request in flight;
  - an error on the second page rejects the query with that error's message;
  - a lead moved by the fake between two page requests appears once (first occurrence kept).

  Keyset paging is not used (settled, FR-10), so the fake needs no `gt` filters.
- **`guards/speed.spec.ts`** on `helpers/speed.ts`: `median([1790, 2100, 1840]) = 1840`; pass is strictly below 3,000 (2,999 passes, 3,000 fails); detail is exactly `median 1,840 ms (1,790 / 2,100 / 1,840); 2,014 rows` (times in load order, not sorted, as FR-6 now says); truncation message exactly `list truncated: 1000 of 2014 rows`; `missingNumbers` for the resumable data step (0 existing → 0001…2000; all existing → none; gaps found; `E2E Speed Co 1` and `E2E Speed Co 02000` are not speed leads); the run-scope speed-lead rule (`^E2E Speed Co \d{4}$`, owner = speed fixture, `created_by` a fixture → pass; wrong owner, non-fixture creator, 3- or 5-digit numbers → fail; a `lead_activities` row passes only with its lead).
- **`hosted/speed.spec.ts`:** for each load, the completeness check runs **before** waiting for the ready condition: await every `rest/v1/lead_overview` page response of that load (FR-10, up to and including the short or empty page), assert each is HTTP 200, sum their rows, compare to the service count of all leads (HTTP 200 first), and fail with the truncation message. Otherwise a truncated list would only show as a ready-condition timeout (the "All open (N)" count would never match). Then the in-page `performance.now()` at the first ready frame. Three loads in new pages, no clock install.
- **`speed-data` idempotency (AC-6 bullet 3):** the setup annotates `created <a> leads, <b> activities; 2000 present`. Evidence: the first dispatch shows `created 2000 …` (or the remainder), and the next shows `created 0 leads, 0 activities; 2000 present`. Asserted in the test as well: after the step, the service count of speed leads is exactly 2,000 and each has ≥ 1 activity.
- **Proof P1:** the speed limit is set to 1 ms on the branch; both rows fail with their medians in the message.

### AC-7 in detail: nightly config and failure email
New cases in `tests/hooks/repo-config.test.mjs`, reusing its step-block parser:
- `on.schedule` holds exactly one `cron: "30 20 * * *"` (and the test checks that 20:30 UTC is 02:00 IST);
- `workflow_dispatch.inputs`: `target` a choice with options `[dev]`, `prove_failure_email` boolean, default false;
- `concurrency.group` is exactly `regression-${{ inputs.target || 'dev' }}`, and `cancel-in-progress: false`;
- `timeout-minutes: 40`;
- the job's first step has `if:` on `inputs.prove_failure_email`, runs `exit 1` with `Deliberate failure to prove the failure email`, comes before `actions/checkout`, and references no `secrets.`;
- `secrets.DEV_SUPABASE_SERVICE_ROLE_KEY` appears only in the `E2E tests` step's `env`, and `secrets.DEV_PARITY_DB_URL` only in the parity step's `env` (no job-level or workflow-level `env` secrets; no secret in any `VITE_*` other than the URL and anon key in `Build`);
- the upload step uses `if: always()`, `retention-days: 30`, the FR-3 N2c name expression, and includes `web/test-results/parity/`;
- the summary step passes the 11 `--hosted-row` names in FR-8 order, character for character (10 under the AC-4 fallback);
- `ci.yml` has no `schedule` and is otherwise unchanged (existing cases).

`tests/tools/playwright-projects.test.mjs` (node:test): `npx playwright test --list --reporter=json` with `E2E_TARGET=local` lists no `speed-data` or `hosted` project and `globalTimeout` 720000; with `E2E_TARGET=dev` it lists both, `globalTimeout` 1500000, and the `hosted` titles are exactly the set of the 11 FR-8 names, and equal the 11 names in `regression.yml`. This ties the summary interface to the real test titles.

**CI-run evidence (not red-first):**
- **Failure email:** a dispatch with `prove_failure_email=true`: conclusion `failure`; `gh run view <id> --json jobs` shows the deliberate step failed and `actions/checkout` never ran; Sankar records the email's arrival time, within 15 minutes of the run's `updatedAt`, in the session log. This proves the dispatcher route. The scheduled route ("who last changed the cron line") is shown by `git log -L` on the cron line naming Sankar's merge, and by the first real scheduled failure if one happens (see open question 6).
- **Nightly (after merge):** `gh run list -w regression.yml --event schedule --json databaseId,createdAt,conclusion`: 3 consecutive runs with `createdAt` between 20:30 and 21:00 UTC, each with its artifact, and each run's `summary.md` copied to the feature's `evidence/` folder (FR-3 N2c rule 3; done on `main` in plan 12c). The failure-email dispatch is cited by run id and its job list; it has no summary to copy. **No overlap:** across those runs and any dispatches in the same window, no two `[startedAt, updatedAt]` intervals overlap.

### AC-8 in detail
- Existing suites unchanged and green (PR CI on the last commit); median of the last 3 completed code runs ≤ 10:00 (00a's `gh run list` method).
- `git diff main...HEAD --stat -- tests/foundation.sql tests/settings.sql tests/leads.sql web/e2e/specs .claude/hooks` shows only `web/e2e/specs/prices.spec.ts` (N2b, additions only) — the verifier checks the diff has no removed `expect` line.
- **FR-8 summary (`tests/tools/regression-summary.test.mjs`, new `describe`):**
  - no `--hosted-row` → no hosted section (existing output byte-identical);
  - the section heading `## Hosted checks (dev)` and the table header exactly;
  - rows in argument order;
  - `passed` → `pass`; `failed`, `timedOut`, `interrupted` and `skipped` → `fail`;
  - only tests in project `hosted` match (the same title in `e2e` is ignored);
  - detail from the `detail` annotation, else the first error line ANSI-free and ≤ 200 characters, else `—`;
  - an unknown name → `| <name> | missing — counted as failed | — |`;
  - failed hosted rows appear as `- hosted: <name>` in "Failed tests" inside the 20-name cap;
  - `- Run attempt: 2` under the run URL when `GITHUB_RUN_ATTEMPT=2`, and absent for `1` or unset;
  - exit 0 throughout.
- **Non-fixture rows unchanged across the whole run** (intent: "unchanged by any run"; today the hash covers only the reset): `fixtures.setup.ts` stores the protected snapshot hash in the run-start record, and the teardown re-hashes and compares, naming the count and hash on a mismatch. On `E2E_TARGET=dev` the setup also asserts that `regression@pulsebay.in` is in the non-fixture snapshot, so the hash is never over a set that lacks it. Pure comparison cases in `guards`; red until written.

### Open questions from the tester (all settled or acknowledged, 2026-12-08)
1. **`MIN_CHECKS` and `db-junit.test.mjs`:** raising the floor changes an existing test's constant and its `pass.txt`/`short.txt` captures (see AC-1). Proposal above; needs Sankar's OK.
   - **Settled (Sankar, 2026-12-08):** approved as proposed; assertions stay as strict.
2. **The shim waits on FR-9 step 1.** The shim lines can't be written until Sankar pastes dev's default-ACL output. Step 1 of the test-first order is blocked until then.
   - **Acknowledged (architect, 2026-12-08):** owner step done; the exact shim lines are now in FR-2 (Postgres 17 `MAINTAIN` handled by a version check).
3. **P1 plant on the reference:** dropping `norm_company(text)` also removes its grant lines, so row 3 shows them as well as the `audit_events` plant. Either accept that (the verifier lists them), or choose a plant function with no grants. Also, FR-4 says "an object on dev that the migrations don't create"; the reference-side drop simulates that, it doesn't create it on dev (D5).
   - **Settled (architect, 2026-12-08):** cleaner plants. All three plants are indexes, which carry no grants (FR-4 "Proof"): the file plant creates `zz_parity_proof_idx` on `holidays`, the reference-side drop removes `business_events_type_idx`, and the grant plant revokes `select on audit_events` from `service_role`. Expected: row 1 one line, row 2 exactly the two index lines, row 3 exactly the `audit_events` line; anything else is a finding. The simulation (not a real object on dev) is accepted under D5 = a.
4. **Speed detail order:** FR-6's example `(1,790 / 1,840 / 2,100)` could be load order or sorted. The tests assume load order. Say if sorted is meant.
   - **Settled (architect, 2026-12-08):** load order, not sorted. FR-6's example now reads `(1,790 / 2,100 / 1,840)`.
5. **Speed ready condition vs truncation:** FR-6 waits for "All open (N)" = the service count. With a truncated list that never holds, so the row would time out rather than say "list truncated". The test checks completeness first (AC-6 above); the FR text should say so.
   - **Settled (architect, 2026-12-08):** FR-6 now says so: completeness (HTTP 200 on every `lead_overview` page, summed rows = service count) before the ready wait, failing with `list truncated: <n> of <m> rows`.
6. **Scheduled-run failure email:** the `prove_failure_email` dispatch proves the email to the person who dispatched it, not the scheduled route. AC-7's "a deliberately failing run reaches Sankar" is met by the dispatch; the scheduled route has only `git log -L` evidence until a real scheduled run fails. Accept, or add a one-off scheduled proof after merge (a temporary cron edit, which needs a PR).
   - **Acknowledged (architect, 2026-12-08):** accepted limit; the dispatch plus `git log -L` is the evidence, and the first real scheduled failure is logged when it happens. No temporary cron edit.
7. **SMTP red proof is weak** (AC-5 "Limit"): non-200 is proven to fail; an SMTP fault giving non-200 is not. Sankar's arrival confirmation covers it.
   - **Acknowledged (architect, 2026-12-08):** accepted limit; Sankar's one-time arrival confirmation in the session log is the evidence.
8. **AC-8 bullet 2 coverage:** today's before/after hash is around the reset only. The tests add an end-of-run re-hash so "unchanged by any run" is actually tested. Flag if that is not wanted.
   - **Acknowledged (architect, 2026-12-08):** the tester's end-of-run re-hash is adopted as AC-8 bullet 2's test.
9. **D2 (a) paging interface:** the unit test's fake PostgREST supports offset/limit and `Range` paging with a unique tie-break. If the builder needs keyset paging, the fake is extended first.
   - **Settled (architect, 2026-12-08):** offset paging, FR-10: `order=next_followup.asc.nullslast,id.asc`, `offset`/`limit` via supabase-js `.range()`, page size 1,000, sequential, stop after the first short page (incl. 0 rows), de-duplicate by `id`. The fake must honour the two-key order (with `id` as the unique tie-break); no keyset paging.

### AC-10 in detail (architect's draft 2026-12-09; confirmed by the tester in 9l with the adjustments below, every assertion at least as strict)
- **Changed by Sankar's 2026-12-09 decision (FR-10 amended).** These S8 `data.test.ts` cases encode the old contract and are rewritten to the new one in a `test:` commit. That is a contract change Sankar approved with the decision, not a test weakened to pass:
  - "reads lead_overview with select=*" → "reads lead_overview with exactly `select=id,ref,kind,contact_name,company,mobile,whatsapp,email,aggregator_ref,source,owner_id,owner_name,stage,next_followup,closed_at,is_open,followup_state,close_or_extend`" (string equality on the decoded `select` parameter of every list request);
  - "999 rows: exactly 1 request" → "999 rows: exactly 3 requests, at offsets 0, 1000, 2000, sent together; returns 999";
  - "0 rows: exactly 1 request and []" → "0 rows: exactly 3 requests and []";
  - "pages are sequential: at most 1 request in flight" → "pages go in batches of 3: at most 3 in flight; the batch at offsets 3000–5000 starts only after all of 0–2000 have answered".
  - Every other S8 case stays as it is, including the 2,000-row "3 requests, the third returns []" case, which holds under both contracts.
- **New cases (red first):**
  - 3,000 rows → exactly 6 requests (offsets 0…5000), 3,000 rows returned;
  - 3,001 rows → 6 requests, 3,001 rows;
  - **stop rule:** the fake answers offset 1000 with 10 rows and offset 2000 with 5 (rows that a later page would hold if a lead were inserted mid-load) → 1,010 rows returned; offset 2000's rows ignored; no fourth request;
  - **error order:** in one batch, the pages at offsets 1000 and 2000 both return PostgREST errors with different messages → the query rejects with offset 1000's message; with only offset 2000 failing and offset 1000 short → resolves with pages 0–1000 (the error lies past the stop);
  - **no partial result:** an error at offset 0 while 1000 and 2000 succeed → rejects, no data;
  - **arrival order doesn't matter:** the fake answers the pages of a batch in reverse order (offset 2000 first) → same rows, same order.
- **Tester adjustments in 9l (2026-12-09; each at least as strict as the draft):**
  - The "batches of 3" case runs on 3,500 rows: exactly 3 in flight (`maxInFlight` = 3, not just ≤ 3), offsets 0…5000, and each request of the second batch arrived when exactly offsets 0, 1000 and 2000 had answered (`answeredBefore`). The 999-row case also asserts the three requests were sent together (none had answered when any arrived) and the FR-10 order.
  - The moved-lead S8 case is adapted only as far as the batch forces: 3 requests at 0, 1000, 2000 (was 2), and it now also proves the moved lead really was served twice (`responseIds` `[1, 1, 0]`) and the page sizes `[1000, 500, 0]`.
  - Each new error and stop-rule case asserts the full first batch was requested (offsets 0, 1000, 2000) and no fourth request, so none can pass on sequential code. Two extra: the middle-page error runs on 3,500 rows (the other two pages full, so "no later batch" is tested); the two-errors case makes offset 2000's error answer first.
  - New characterization (green by design): `useLead` sends `select=*&id=eq.<id>`, so the builder can't narrow the lead page.
  - Error statuses are 500: postgrest-js retries a 503 on GET with backoff (found in 9l), which would time the case out rather than test the order.
  - **Helper name and contract:** `listVerdict({ sent, answered, expected, appSettled? })` → `{ settled: false }` or `{ settled: true, pass, rows, message }`; the full contract is in the header of `guards/speed.spec.ts`. Tester decision: a counted page that is not HTTP 200 keeps `checkComplete`'s existing message `lead_overview page <i> answered HTTP <status>` (i = 1-based position in offset order) instead of `list truncated: …`; every other failure, including a gap in the offsets sent, is `list truncated: <n> of <m> rows`, and the existing `list truncated: 1000 of 2014 rows` case is unchanged (now also reached through the fallback). Cases: FR-6's six plus the plan's two (2000 with 14 rows first; a short page 0 settling at once, with and without the rest of the batch sent), pages above the stop ignored (rows or an error), a full batch is not the end (3,000), the fallback counts only consecutive pages from 0, a gap fails, more rows than counted fails, and all six arrival orders give the same verdict without reordering the inputs.
- **`LeadRow` (typecheck, not a test file):** the builder's change must pass `npm run typecheck` with `useLeads` returning `LeadRow[]`. The verifier greps that `LeadRow` is `Pick<Lead, …>` over exactly the 18 keys, matching `LEADS_COLUMNS`.
- **Speed helper and `collectList`:** the FR-6 amendment's helper cases go in `guards/speed.spec.ts`; `hosted/speed.spec.ts` uses the helper. The existing truncation message and detail-format cases are unchanged.
- **Hosted proof (D4 attempt 3):**
  - a new `regression.yml` dispatch on the final 9n code, started by the orchestrator;
  - every suite row and all 11 hosted rows pass, parity row 1 `8 of 8 migrations`, `speed-data` `created 0 leads, 0 activities; 2000 present`;
  - both speed medians < 3,000 ms, each detail naming 2,000+ rows;
  - the verifier records both medians and the three load times each. A median from 2,500 to 2,999 ms is logged for the architect (non-blocking).

### Test-first order (for the planner's "Tests first:" lines)
Each step's tests are committed red (`test:`, expected reason in the body) and seen red by the verifier before the builder starts. Nothing waits on an owner step any more: FR-9 step 1 is done and the shim lines are fixed in FR-2.
1. **Grants:** shim (FR-2 lines + empty `schema_migrations`), `grants.sql`, `run.sh` loop → red on exactly checks 0, 1, 5 and 6a (CI `db` job stops at check 0); 2, 3, 4 and 6b green with negative controls. Then FR-1. Then, once green, the `MIN_CHECKS` / `pass.txt` / `short.txt` re-capture (approved).
2. **Carried fixes:** `run-tag.spec`, `scheduled-prices.spec`, `guardBuild` and run-scope-on-dev cases, smoke origin child run, `build-target.test.mjs` → red. `run-tag.ts`, `guard.ts`, the teardown, smoke and `prices.spec`'s clean-up are tester files, so the tester commits the red cases first and the helper change in a later `test:` commit, as in 00a; the vite plugin is the builder's.
3. **D2 = a paging:** `data.test.ts` characterization committed green on today's `data.ts`, then the FR-10 paging cases red (`expected 1000 to be 2014`, `expected 1000 to be 2000`) → then the `useLeads` change. Before the first speed dispatch, so `hosted` speed rows are not red only for truncation.
4. **Workflow and summary:** `regression-summary.test.mjs` FR-8 cases and `repo-config` workflow cases → red (then FR-7, FR-8).
5. **Parity, hosted, speed helpers:** comparator cases (incl. `platform-default` and PUBLIC default lines), `manifest.sql` + the `run.sh` manifest line, hosted-check recorded responses, speed helpers, `playwright-projects.test.mjs`, `fixture-hygiene.test.mjs` → red where a helper is missing; then the hosted specs and `speed-data`.
6. **Owner and CI-run proofs, in order:** Sankar's `db push --remote` of FR-1 on dev and the other FR-9 steps; the AC-2 dispatch (five projects) and its attempt 2; P2; P1 (index-only plants, exact rows); the AC-4/5/6 full-nightly dispatch (11 rows, or 10 under the fallback); `prove_failure_email`; after merge, 3 scheduled runs.
6a. **FR-11 (added 2026-12-09, after D4 attempt 1):** the FR-11 DB file → matrix green, form and plan checks red for the stated reasons → FR-11's migration → all green and `MIN_CHECKS` re-captured → reviewer on the policy diff → Sankar's dev push → D4 attempt 2 (a new dispatch). P1 and D6 come after the push.
6b. **AC-10 (added 2026-12-09, after D4 attempt 2):** `data.test.ts` rewrites and new cases plus the speed helper's guard cases → red for the stated reasons (verifier) → FR-10's amended `useLeads` and the prop types → all green, full PR CI → reviewer → D4 attempt 3 (orchestrator's dispatch). P1 and D6 come after D4 attempt 3 and run on the final code.
7. **Day-7 check (size guardrail):** if parity row 2 is not green on dev by the end of build day 7, the planner moves row 2's hosted test, summary row and P1 expectation to 00c; the 11-name cases in repo-config, `playwright-projects` and the summary drop to 10 names in a `test:` commit that Sankar approves (a change to an existing test).

### Fixtures and hygiene
- New fixture user: `e2e-speed@example.test`, "E2E Speed Owner". Speed leads: `E2E Speed Co 0001`…`2000`, contact `Speed Lead <n>`, `speed-<n>@example.test`, no mobile. Recorded responses are synthetic.
- **`regression@pulsebay.in` is the one real address.** It appears only in `web/e2e/hosted/hosted.spec.ts`, receives only the nightly sign-in code, is never in `users.ts`, and is never touched with the service key.
- `tests/tools/fixture-hygiene.test.mjs` (node:test, a policy check): in `web/e2e/**`, `tests/parity/**` and every `**/fixtures/**`, every email literal ends `.test`, or is one of the existing guard-negative strings, or is `regression@pulsebay.in` in `hosted.spec.ts`. There are no PAN (`[A-Z]{5}\d{4}[A-Z]`), GSTIN or 12-digit Aadhaar-shaped strings. `tests/*.sql` is excluded (its `@pulsebay.in` users are recorded known debt and run only on `cctest`). It passes today, so its non-vacuity is a negative control (a temp file with `x@pulsebay.in` makes it fail), logged by the verifier.
- Parity files hold schema facts and md5 hashes only; no row data except migration versions. No secret goes in any artifact.
- No data-writing test runs against prod; `hosted` and `speed-data` are defined only for `E2E_TARGET=dev`. Only smoke is prod-safe.

### Which tests run where (00b additions)
| Suite | Claude's workspace | PR CI | Regression on dev (nightly + dispatch) |
|---|---|---|---|
| `grants.sql`, FR-11 DB file, manifest line | yes (`tests/run.sh`) | `db` | never |
| `guards` (incl. new `guards/*.spec.ts`) | yes | `e2e` | yes |
| new node:test (`build-target`, `playwright-projects`, `fixture-hygiene`, repo-config, summary) | yes | `web` (`test:hooks`) | no |
| `data.test.ts` | yes | `web` (`npm test`) | no |
| `speed-data`, `hosted` | no | no | yes (dev only) |

## Proposed architecture changes
No architecture lock is taken. The orchestrator applies these on `main` after the 00b merge, with Sankar's OK.

**architecture.md**
1. **Auth & permissions model:** add "`service_role` has no default access in `public`. Its table, sequence and function privileges are granted explicitly in migrations and asserted by `tests/grants.sql`. Objects `postgres` creates in `public` give the API roles nothing by default, so every migration grants what it needs."
2. **Release & regression policy, item 2:**
   - "Nightly at 02:00 IST" becomes "Nightly at 02:00 IST (`30 20 * * *` UTC, from `main`), plus manual dispatch, in one lane per target."
   - (a) add: "compared line by line with a reference built from the migrations on a local Supabase stack, through `tests/parity/manifest.sql` and a read-only `parity_reader` role".
   - (b) add: "2,000 tagged leads `E2E Speed Co NNNN` owned by `e2e-speed@example.test` on dev, created once through `create_lead`; median of 3 browser loads, from a GitHub runner, with a completeness check."
   - (c) add: "read without a Management API token: `/auth/v1/settings`, the `admin` function, REST with fixture tokens, and one nightly sign-in email to `regression@pulsebay.in`."
   - Add: "Failures email Sankar through GitHub's built-in Actions notifications."
3. **Known debt:**
   - mark "Hosted `service_role` grants" covered by 00b (`tests/grants.sql`);
   - add "Leads list pages through `lead_overview` 1,000 rows at a time, three pages in parallel, reading 18 columns, and loads every lead | low | `data.test.ts`, nightly completeness check | each environment's PostgREST Max rows stays ≥ 1,000; a column the list needs is added to `LEADS_COLUMNS` and `LeadRow` together; filter server-side if lead volume grows past about 10,000";
   - add "2,000 speed-test leads on dev | low | — | 06's scheduler and digest must skip `@example.test` owners and `.test` emails";
   - add "CI's DB tests run Postgres 16; hosted and the local reference stack run 17 | low | shim adds `MAINTAIN` on 17+ only | move the `db` job and `tests/run.sh` to Postgres 17 in a later small item (changes `ci.yml` and this policy's 'Postgres 16' text)";
   - add "`supabase_admin`'s default privileges in `public` give the API roles full access | low | parity `platform-default` lines (informational) | never create objects in `public` as `supabase_admin`; migrations run as `postgres`";
   - add "Hosted history can say a migration ran when it didn't (dev, `20261128000002`, found by parity 2026-12-09) | medium | parity rows 2 and 3 nightly | hosted projects are built and changed only by `supabase db push --remote`; never `migration repair --status applied` without running the file, never paste a migration into the SQL editor; a fix is `repair --status reverted` then `db push --include-all`";
   - add "Supabase's 'auto-enable RLS' option installs `public.rls_auto_enable()` and an event trigger | low | parity rows 2 and 3 | untick it when creating a project, or drop both (FR-9 step 8); every migration enables RLS itself".
   - add (FR-11) "RLS policy helpers called per row made the planner misestimate (1 row) and re-run `lead_overview`'s activity aggregate once per lead: quadratic, 1.3 s per page at 2,000 leads (fixed in 00b, `20261209000008`) | high | FR-11 DB checks: who-sees-what matrix, policy form for every policy, lead-page plan | every policy calls `is_aal2`, `is_staff`, `is_super`, `is_landlord`, `my_role` and `auth.uid` as `(select …)`; new tables follow it, test first";
   - add (FR-11) "`lead_overview` sorts every lead on each page request (offset paging over the full view) | medium | nightly speed rows | fine to about 10,000 leads (~0.2–0.3 s database time per page); past that, keyset paging or server-side filters. 00b's D4 attempt 2 (2,784 / 2,563 ms) led to the list reading 18 columns in parallel batches of three (AC-10)".
   - add (reviewer 9p Nit 3, pre-existing, not 00b scope) "Home's 'Your leads' tiles show 0 instead of an error when the leads read fails (`MyLeads` in `Home.tsx` reads `leads.data ?? []` and ignores `leads.error`), so a failed load looks like 'nothing due' | medium | — | follow-up for 04 or 06 (whichever next touches Home): show the error state (`ErrorNote`) per the 'every list has empty, loading and error states' rule, with a unit or e2e case for a failed read";
   - change the existing "RLS, `aal2`, `mfa_fresh`, `require` helpers (migration 1)" row's rule to "DB tests first for any change; policies call helpers as `(select …)` (FR-11 form check)".
7. **Cross-cutting rules, a new bullet after "Browsers only read…" in Auth & permissions model (FR-11):** "RLS policies call helper functions as `(select public.fn())` (and `(select auth.uid())`), so each runs once per statement as an InitPlan and the planner sees real row counts. Only helpers that take a column, such as `can_see_location(id)`, run per row. Every new table's policies follow this; a DB check asserts it for every `public` policy."
8. **Decision log (FR-11, dated at merge):** "RLS policies wrap helpers in `(select …)`; one migration re-wraps all 38 existing policies | D4 found a quadratic nested loop from the per-row helpers (1.3 s per page at 2,000 leads; ~50 ms after); same visibility, proven by a who-sees-what matrix green before and after | 00b".
4. **Decision log (dated at merge):**
   - Option 1 targeted `service_role` grants; prod carries them; no CI job holds the prod key;
   - default privileges in `public` revoked for the API roles;
   - parity through a hand-created read-only `parity_reader` role and `DEV_PARITY_DB_URL` (D1 = B); no parity RPC, no Management API token;
   - the leads list pages with a unique tie-break (D2 = a);
   - SMTP proven by a nightly sign-in email to `regression@pulsebay.in`;
   - failure emails through GitHub's built-in notifications to Sankar;
   - evidence per run attempt: per-attempt artifact names; "Re-run all jobs" deletes earlier attempts' artifacts, so an attempt cited as evidence has its summary committed before any re-run, failed runs are re-run with `--failed`, and job logs (90 days) are the record for earlier attempts.
5. **Environments:** the dev row gains "nightly regression at 02:00 IST keeps it awake".
6. **Release & regression policy, item 4 (Evidence):** add "A re-run with 'Re-run all jobs' deletes the earlier attempts' artifacts; job logs, which include the printed summary, are kept 90 days per attempt. Any run cited as evidence has its summary copied into the repo (the feature's `evidence/` folder, or `sdlc/releases/<Rn>/evidence/`) before it is re-run; failed runs are re-run with 'Re-run failed jobs'. The run page's job summary is not evidence."

**roadmap.md** (orchestrator, 12c docs PR on `main`): the header's schema lock becomes "00b (service_role grants and RLS policy InitPlans migrations)" (Sankar's D4 decision, 2026-12-09), and 00b's "Touches" cell gains "migration (RLS policy InitPlans)". If parity row 2 moves under the day-7 fallback, add it to 00c's scope.

## Risks & areas of concern
- **Leads list cap (high).** `useLeads` (`web/src/staff/leads/data.ts`) selects all of `lead_overview` with no paging, and Home uses the same query. PostgREST's max rows (1,000 by default on hosted and local) cuts the response silently. With 2,000 speed leads, both the leads list and Home's counts would be wrong, and a speed check without the completeness test would pass while showing half the data. [Likely] dev's "Max rows" is 1,000 (Dashboard → Settings → API). **Resolved by D2 = a (FR-10)**; residual risk is a Max rows below 1,000 in some environment, caught on dev by the completeness check.
- **Platform defaults (now read from dev, 2026-12-08).** FR-2 copies `postgres`'s defaults exactly; FR-1 makes the end state independent of them. [Uncertain] the local CLI stack's own defaults (for example whether EXECUTE on functions is revoked from PUBLIC) may differ from dev's; for objects the migrations already grant or revoke explicitly this doesn't matter, but any function that relied on a default would show in row 3 on the first dispatch. That is `Blocked - needs architect`, never an allowlist without Sankar's OK. [Uncertain] a grant on our objects whose grantor is `supabase_admin` would survive `postgres`'s revoke (with a warning). Parity row 3 would show it.
- **Reference vs dev catalog details.** [Likely] the local CLI stack applies migrations as `postgres`, like `db push`, so `owner=` matches. [Likely] the same Postgres major deparses defaults, views and policies identically. If the first dispatch shows owner-only or deparse-only differences on every line, the builder logs `Blocked - needs architect`; never an allowlist without Sankar's OK.
- **Migration history on dev.** If migrations were ever pasted into the SQL editor, `schema_migrations` lacks them and row 1 fails on the first run. The fix is `migration repair` by Sankar (FR-9 step 1), not a code change.
  - **Found on D3 (2026-12-09):** the opposite case. `20261128000002` is recorded on dev but none of its effects are there (row 1 passes, rows 2 and 3 fail). Fix: FR-9 step 7. **Security effect on dev until then (low; dev holds made-up data only):** the `admin` function calls `check_authenticator_reset(p_user, p_reason)`, which doesn't exist on dev, so PostgREST returns an error and `admin` replies 403 before listing or deleting any factor: authenticator reset fails closed on dev, and no reset without a reason is possible. The old one-argument function is still callable over RPC by a super admin with a fresh code; it deletes nothing but writes an `authenticator_reset` audit row with the fixed reason "Lost or new phone", which would be misleading. Accounts created from invites on dev (including `regression@pulsebay.in`) were audited with no actor instead of the inviter; those rows are append-only and stay as they are. No other migration is affected (rows 2 and 3 list nothing else).
  - **Coverage gap it exposed:** no e2e journey resets an authenticator, so the hosted break went unseen; only `tests/foundation.sql` covers the function, and only in CI. A follow-up for the tester (not 00b scope).
- **Platform objects in `public`.** Supabase's "auto-enable RLS" project option installs `public.rls_auto_enable()` and an event trigger. FR-9 step 8 drops it on dev; 00c repeats this for staging and prod. A future platform-installed object in `public` shows the same way in rows 2 and 3 and comes to the architect; it is never allowlisted without Sankar's OK.
- **The migrations are permanent once pushed.** FR-9 step 2 pushes FR-1 from the feature branch before merge, and FR-11's push follows its review, so reviewer eyes go on each file before its push.
- **FR-11 changes every policy (medium; security-relevant).** A wrong expression could widen or narrow who sees what on every table. Mitigation: the copy-exactly block (only `USING`, helpers wrapped, no `to`/`as`/`for`/`with check`), the who-sees-what matrix committed green **before** the migration and green after with no expected value edited, the 38-policy list check, the form check, a reviewer pass on the policy diff, and parity rows 2 and 3 comparing dev's policy hashes with the reference after the push. [Likely] dev's Postgres 17 plans InitPlans and one-time filters as Postgres 16 did locally; D4 attempt 2 is the hosted proof. Rollback: a new migration restoring the old expressions (never an edit of the pushed file).
- **Speed margin after FR-11 is thin (medium).** The estimate for D4 attempt 2 is a median of **2.3–2.6 s** on both rows: under 3 s, with only about 0.4–0.7 s of headroom, and D4's own runs varied by about ±0.3 s. What remains is mostly network from the US runner (three sequential ~1 MB pages, `whoami`, app start), not the database. **Follow-up rule (Sankar, 2026-12-09):** if either row's median is **≥ 2,500 ms** on D4 attempt 2, 00b adds one improvement (fewer columns in the leads query, about 0.25 s per full page; or one larger request through a higher PostgREST Max rows in every environment and `LEADS_PAGE` 2,500, about 0.7 s), chosen by Sankar on the architect's recommendation; each changes FR-10 or a hosted setting, so it is specified then, tests first. A median ≥ 3,000 ms after that is `Blocked - needs architect`. The 3 s threshold is never loosened silently.
  - **Outcome (2026-12-09):** D4 attempt 2 measured 2,784 / 2,563 ms, so the follow-up rule applied. Sankar chose parallel batches of three plus the 18 list columns (AC-10).
- **AC-10 parallel batches and fewer columns (low–medium).**
  - **A column the list needs is left out:** a blank or wrong value on screen. Mitigation:
    - `LeadRow` is a `Pick` of exactly the 18 keys, so typecheck refuses a read outside them;
    - the e2e leads and Home journeys run on every PR;
    - the lead page keeps `select=*`.
    - [Certain] the 18 were read from `LeadsPage.tsx`, `Home.tsx` and `FollowupDate` on 2026-12-09; no other component uses `useLeads`.
  - **Completeness under parallel requests:**
    - a short page that arrives first could end the list early in the app or fail the speed check falsely. Mitigation: both walk pages in offset order (`data.test.ts` reverse-arrival case; the FR-6 helper cases);
    - an error on any page rejects the whole load, so no partial list is shown as complete;
    - the stop rule is unchanged. The accepted limit now covers a re-date in either direction between page reads (reviewer 9p Nit 1): above 1,000 leads only, for one load, fixed on the next refetch (FR-10).
  - **Load on the database:**
    - up to three concurrent `lead_overview` statements per page load (~50–100 ms each at 2,000 leads);
    - below 2,000 leads, up to two extra requests that return `[]`;
    - [Likely] negligible on dev and prod at Phase 1 volumes; the Known-debt row's ~10,000-lead limit is unchanged.
  - **Max rows below 1,000 in some environment:** pages come back short and the list stops early, as before. The nightly completeness check catches it on dev; staging is 00c's.
  - **Estimate risk:** the 1.4–1.6 / 1.2–1.4 s figures came from a model fitted to D4 attempts 1 and 2 (trace headers, ±0.3 s between loads), not from a run. A median ≥ 3,000 ms on D4 attempt 3 is `Blocked - needs architect`; from 2,500 to 2,999 ms it passes with a logged finding.
    - **Outcome:** D4 attempt 3 (run 48343643647) measured 1,975 ms (list) and 2,170 ms (Home). Both are under 2,500 ms, so there is no finding, but both are slower than estimated. The margin is ~0.8 s.
    - Residual (low–medium): lead growth, real notes text and runner variance eat into that margin. The nightly speed rows are the early warning. If either median reaches 2,500 ms on a nightly run, the next step is the architect's call (likely candidates: Home reads only its own open leads (the declined a2), or server-side filters), with Sankar deciding.
- **Speed is measured from GitHub's runners**, mostly in the US, while dev's region and users are in India. Each load carries the round-trip latency for about 2–3 MB of `lead_overview` JSON. A fail may reflect the runner's distance rather than the app. If that happens, Sankar decides whether to keep 3 s or measure from a closer runner; the test is never loosened silently.
- **Hosted rate limits:** unchanged per run. The concurrency fix (FR-7) is what stops a nightly and a dispatch from overlapping.
- **Scheduled-run notifications** go to whoever last changed the cron line. If someone else edits it later, emails move to them. Recorded in README.
- **Free dev pause:** a missed night is harmless. The nightly keeps the project awake; "Check dev is up" fails early with the restore message.
- **Actions minutes:** about 1,100 of 2,000 a month (inference). Exhausted minutes stop PR CI too. Check usage before merge and monthly.
- **Future scheduler (06)** will see 2,000 open leads owned by a `.test` fixture. 06 must skip them or rely on its `.test` guard (Known debt).
- **Scope and size:** FR-4 carries most of the uncertainty, as the intent expected. The parity fallback (row 2 to 00c if not green on dev by the end of build day 7) is agreed. AC-2 no longer waits on `hosted`/`speed-data`, so dev is proven green early. FR-11 adds about one build day (Size guardrails); a ≥ 2,500 ms follow-up would add more and is sized when it happens.
- **Pooler connection (D1 = B):** unproven until the first dispatch. A failure is `Blocked - needs architect`, never a switch to option A by the builder.

**Decisions taken at the gate (Sankar, 2026-12-08): D1 = B, D2 = a, D3 = a (landlord at HQ), D4 = as FR-1, D5 = a, D6 = a.** The options as presented, for the record:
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
- Reviewer residuals N1 and N4, the React Compiler advisories, and app refactors (except FR-10, D2 = a).
