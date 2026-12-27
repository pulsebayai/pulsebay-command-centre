# Architecture: Pulsebay Command Centre
Status: approved · Updated: 2026-12-26
Detail lives in the PRD v1.2 and the technical design (Claude Docs, Pulsebay Coworking project; see `docs/README.md`). This file holds the rules every session needs.

## Stack (as built)
- **Web:** React 19.3, Vite 8.3, TypeScript 7, Tailwind 4.3, TanStack Query 5, React Router 7, lucide-react. Same as Pulsebay Hub, so one way of working.
- **Tests:** oxlint 1.96 (lint; typescript-eslint doesn't support TS 7), Vitest 5 + jsdom + Testing Library (unit), Playwright 1.65 (e2e, smoke), `node --test` (hook and tool tests), Postgres DB checks with JUnit output.
- **Backend:** Supabase. Postgres with row-level security; Auth with email code and authenticator app; Deno edge functions (`admin`, `mailer`); pg_cron and pg_net for the scheduled emails (06b).
- **Hosting:** Vercel, one project, root `web/`. One app serves `cc.pulsebay.in` (staff) and `onboard.pulsebay.in` (portal) by hostname.
- **Email:** Amazon SES, Mumbai region, from `hi@mail.pulsebay.in`.
- **Files (from 1b):** S3 Mumbai, SSE-KMS customer key, GuardDuty malware scan, `verified/` copied to a locked backup in a second AWS account.

## Core entities
- `staff_users` (role super_admin | staff | landlord; kyc_verifier flag) → `staff_user_locations`; `staff_invites`.
- `locations` → `location_billing_models` (dated) → `operating_entities`; `landlords` → `landlord_locations`.
- `services` → `tariffs` (dated versions; a location's own price overrides the all-locations price).
- `ref_items` (lead sources, lost reasons), `aggregators`, `holidays`, `settings` (day counts).
- `leads` (LD- ref, one owner) → `lead_activities` (append-only); `short_term_enquiries` → optional lead.
- `approval_requests` (AP- ref; one record for every approval type; decision and void written once; read through `approval_overview`); `lead_extension_state` per lead; `lead_overview`'s flag honours an approved extension.
- `proposals` (PR- ref, one lead) → `proposal_versions` (frozen once asked for approval or sent; sent, outcome and discard each written once; read through `proposal_version_overview`) → `proposal_lines` (monthly only; tariff version recorded); approvals through `approval_requests` (one per version, carried while nothing commercial changes, voided when unusable).
- `action_items` (06a): the action list, worked out live in a view and never stored, so nothing fills it or clears it; one row per rule, record and due date. `action_summary` holds its counts, and `lead_first_contact` each lead's first contact. A later release adds its timed rules to `action_items`, each with a near-miss DB check.
- `email_outbox` (06b): one row per email, filled by the database's own job; one unique key per person and day, so nobody gets the same email twice. The content is wiped once the email is finished; the counts, result and SES id stay.
- `audit_events` (who changed what, append-only) and `business_events` (what happened).
- From 1b: customers (PBC- IDs), legal entities, contacts, proposals, subscriptions, agreements, deposits, invoice periods.

## Auth & permissions model
- Sign-in by email code; there is no public sign-up, and accounts come only from a super-admin invite through `admin`. Then an authenticator code.
- A restrictive `aal2` policy on every table, so nothing is readable before the second step.
- Sensitive actions also need the authenticator code entered within the last 10 minutes (`mfa_fresh`).
- Browsers only read, through RLS. Every write goes through a `security definer` function that checks permission with `require()`. Tables grant no insert, update or delete to browsers.
- RLS policies call helper functions as `(select public.fn())` (and `(select auth.uid())`), so each runs once per statement as an InitPlan and the planner sees real row counts. Only helpers that take a column, such as `can_see_location(id)`, run per row. Every new table's policies follow this; a DB check asserts it for every `public` policy.
- `service_role` has no default access in `public`. Its table, sequence and function privileges are granted explicitly in migrations and asserted by `tests/grants.sql`. Objects `postgres` creates in `public` give the API roles nothing by default, so every migration grants what it needs.
- **super_admin:** Sankar and Raja, set in `seed.sql`; can't be changed in the app.
- **staff:** every location; KYC files only if a KYC verifier.
- **landlord:** own locations only; no leads, settings or KYC.
- A 60-minute idle sign-out.

## Cross-cutting rules
- **Money** in paise (bigint). **Dates** are India calendar dates (`today_ist()`); timestamps are stored in UTC and shown in Asia/Kolkata.
- **Versioned rows** (tariffs, billing models) are never edited: a guard trigger blocks it, and a change starts a new version. History tables are append-only.
- **Privileged changes** carry a reason (`pb.reason`) into `audit_events`.
- **Migrations** are additive, idempotent, one transaction each, named `YYYYMMDDNNNNNN_slug.sql`. Never edit one that has run on any hosted project; add a new one.
- **UI:**
  - plain-English copy;
  - every list has empty, loading and error states;
  - a `<label>` only wraps a single text box or drop-down, and rows of options are labelled groups;
  - no colour-only meaning;
  - desktop first, phone-aware.
- **Privacy:** no unmasked Aadhaar; no KYC in Hub; logs carry no sensitive content.
- **Email:** every email the app sends goes through `email_outbox`, whose constraint refuses made-up addresses (`.test` and the like). Scheduled emails go only to `@pulsebay.in`. An email that may or may not have gone is never sent again. Sign-in codes are sent by Supabase Auth, not the outbox.
- **Timed jobs:** pg_cron starts one SQL function per concern, safe to run again, and a pg_net call carries no content.
- **Security headers:** `web/vercel.json` carries an enforced CSP (`default-src 'none'`, scripts and styles `'self'` only, `connect-src` naming each Supabase host). A new external origin is added to the CSP in the same PR, test first. `/build-target.json` is public on every deployment (Supabase origin and app env only).
- **Workflows:** no `${{ }}` inside a `run:` block; an expression's value (step output, input, `env.*`) reaches the shell only through the step's `env` as a quoted `"$NAME"` (repo-config checks every workflow). Values read from an API are validated against an exact pattern before they are written to `$GITHUB_OUTPUT` or printed.

## External integrations
- **SES** (SMTP for sign-in codes; web API for the outbox, through `mailer`). Dev and staging share a key whose AWS policy allows only `hi@mail.pulsebay.in` to `@pulsebay.in` and Amazon's test mailbox; the hosted check proves that limit on every run.
- **Pulsebay Hub** (from 1b): Hub edge functions `cc-projection` and `cc-tickets`, plus `companies.cc_customer_ref`. Hub has only production, so dev and staging use a fake Hub.
- **S3/KMS/GuardDuty** (1b). **Zoho Books** (Phase 2; IDs stored from 1d).

## Environments & deploy
| Env | Supabase | Web | Data |
|---|---|---|---|
| dev | `pulsebay-cc-dev` (Gmail account, ref jaqwsprupfztbsondmpc) | laptop `npm run dev`; CI-built app for nightly; nightly regression at 02:00 IST keeps it awake | made-up only |
| staging | `pulsebay-cc-staging` (Gmail account, ref `texcenwknwziuqgunmzr`, ap-south-1, same region as dev), created in 00c | Vercel Preview of `main`: project `pulsebay-cc` (team `pulsebay-ai`), per-commit Preview URL for regression, branch alias `pulsebay-cc-git-main-pulsebay-ai.vercel.app` for people | made-up only |
| prod | `pulsebay-cc` (Pro, ai@pulsebay.in), created before the R1a release | Vercel Production, cc. and onboard.pulsebay.in, reached only by `vercel promote` of the staging-tested `main` Preview (a rebuild with Production env vars) | **real data only here** |

Code reaches prod only through Stage 5b:
1. PR → merged to `main` by Claude or Sankar, only when every check is green and the review is clean.
2. Migrations run per environment, by Sankar: on staging through the Update staging workflow, on prod with `supabase db push --remote`. On dev, through the Migrate dev workflow, which Claude may start (`migrate-dev.yml`: previews by default, `apply` pushes and then checks nothing is left; its secret is `DEV_MIGRATIONS_DB_URL`), or with `supabase db push --remote`; a feature's migrations may be pushed there from its branch before merge, but only after that feature's Stage 5 review and only if it holds the schema lock (the file can't be edited once pushed).
3. Staging regression (`target=staging`) and checklist.
4. Sign-off, then promote.

Vercel builds a Preview for every push. The production branch is `vercel-production`. It exists on GitHub at a fixed commit and is never pushed, and three guards keep it from building: the production-gate hook, `vercel.json`'s `git.deploymentEnabled` for that branch, and, until the R1a promote, an Ignored Build Step that cancels Production builds. So `main` never deploys to production. The project's first deployment, which Vercel always makes Production, is cancelled.

Staging is changed only by Sankar, who starts the **Update staging** workflow on GitHub (`update-staging.yml`: `main` only, lists before it applies, migrations then edge functions). His `../pulsebay-cc-staging` folder is the fallback. The production-gate hook blocks Claude from starting that workflow (R13), and the staging ref is not on Claude's allowed list.

Claude's workspace is an always-on Ubuntu machine with Docker. Local DB tests (Postgres 16) and local e2e (`npm run test:e2e:local`, on a temporary copy of `supabase/` so `supabase/.temp` is never touched) run there. Claude has no hosted Supabase access beyond dispatching the dev and staging regression runs, and Migrate dev, in GitHub Actions, no Vercel login, and no prod secrets, so hosted checks run in GitHub Actions.

## Release & regression policy (every release)
Regression is the whole suite: lint, typecheck, unit, DB/security, e2e and build. Tests accumulate and are never edited to pass.
1. **Every PR:**
   - The full suite runs in GitHub Actions, and a PR merges only when green. The PR carries the AC → test → result table.
   - Jobs run in parallel with a target of about 10 minutes.
   - DB tests use a Postgres 16 service container built only from `tests/shim.sql` plus the migration files, and every migration is run twice.
   - E2E tests use their own ephemeral Supabase built from the migrations, so no shared database or secrets are needed. It is started by Supabase CLI 3.5.0 in GitHub Actions; `config.toml` auth settings are for that stack only (never `supabase config push`).
   - A schema change that only works on dev fails CI, by design.
2. **Nightly lanes** (`regression.yml`, targets `dev | staging | prod`, one concurrency lane per target):
   - **dev** at 02:00 IST (`30 20 * * *` UTC, from `main`), plus manual dispatch: the full suite against dev, with the app built on the runner.
   - **staging** Wednesday and Sunday at 03:00 IST (`30 21 * * 2,6` UTC, from `main`), plus on demand before every release, dispatched by Claude or Sankar: the full suite against the Vercel Preview of the tested `main` SHA, found through GitHub deployment statuses (only records created by `vercel[bot]`, and only an exact `https://*-pulsebay-ai.vercel.app` origin). A `smoke_only` dispatch rehearses prod smoke on that Preview and checks that no rows were created or removed.
   - **prod** is a separate `prod-smoke` job with no secrets, started only by Sankar: smoke only.
   - A missing or failed hosted row fails the run (the hosted-row gate).

   Failures email Sankar through GitHub's built-in Actions notifications. The dev and staging lanes also cover what PR CI can't prove:
   - (a) **migration parity:** the target has every migration file applied and no unrecorded objects or grant differences (a pending-migrations check plus a schema-object and role-grant comparison for `anon`, `authenticated` and `service_role`), compared line by line with a reference built from the migrations on a local Supabase stack, through `tests/parity/manifest.sql` and a read-only `parity_reader` role;
   - (b) **speed:** key lists under 3 s on a realistic made-up volume (300 customers, 2,000 leads; NFR-02). On dev: 2,000 tagged leads `E2E Speed Co NNNN` owned by `e2e-speed@example.test`, created once through `create_lead`; median of 3 browser loads, from a GitHub runner, with a completeness check;
   - (c) **hosted-only behaviour:** public sign-up off, email code and TOTP enabled, SMTP sending, the `admin` function deployed, and RLS with real tokens. Read without a Management API token: `/auth/v1/settings`, the `admin` function, REST with fixture tokens, and one nightly sign-in email to `regression@pulsebay.in`.

   **Docs-only skip:** a change touching only `sdlc/**`, `docs/**` or `*.md` runs the "what changed" job and skips the suites. A code PR's last commit before merge must have a full green run, and evidence cites that run.
3. **Release gate before prod:** (a) `main` green · (b) regression passes against staging's deployed URL (`target=staging`, testing the `main` Preview) · (c) manual checklist signed off on staging · (d) Sankar approves. Before the first promote: Production env vars set, the prod Supabase host added to the CSP, and the Ignored Build Step set to Automatic; `vercel-production` still at its recorded commit and still Vercel's production branch. After the prod deploy, run **smoke tests only** (`target=prod`, Sankar). No data-writing test ever runs against prod.
4. **Evidence:** every CI and regression run uploads JUnit and Playwright JSON/HTML results, kept for **30 days**. Each release commits `sdlc/releases/<Rn>.md` and copies result summaries to `sdlc/releases/<Rn>/evidence/`, kept permanently. A re-run with "Re-run all jobs" deletes the earlier attempts' artifacts; job logs, which include the printed summary, are kept 90 days per attempt. Any run cited as evidence has its summary copied into the repo (the feature's `evidence/` folder, or `sdlc/releases/<Rn>/evidence/`) before it is re-run; failed runs are re-run with "Re-run failed jobs". The run page's job summary is not evidence.

**Release sign-off:** Sankar · **Evidence retention:** 30 days (full results), summaries permanently · **Regulated data never in fixtures:** Aadhaar (any form), PAN, GSTIN, CIN or bank details of real people or firms, KYC documents, real customer or lead names and contacts. Fixtures use made-up names and `@example.test` emails, and the app never sends email to `.test` addresses.

**Test paths** (tester only; builder never edits): `tests/**`, `web/e2e/**`, `web/src/**/*.test.ts(x)`, `**/fixtures/**`. `web/e2e/playwright.config.ts`, `tests/db-junit.mjs`, `tests/hooks/**` and `tests/tools/**` are tester-owned.

## Rules waiting for 1b
Agreed while planning the restore test (09). 1b's spec takes each of these up as an acceptance criterion.
1. **Deletions in the file backup (G1).** The copy to the backup account includes delete markers, and the backup removes a version 90 days after it was deleted or replaced. A mistaken delete can be undone for 90 days, and a deletion the law requires completes by itself.
2. **Encrypted fields must survive the loss of the main account's key (G3).** Each encrypted field's data key is wrapped twice, with the main account's key and with the backup account's key. AWS keys can't be exported, so without this a restored database couldn't show bank or ID numbers. Settle it before the first such field is stored.
3. **The backup account is used only for restores**, and any delete there raises an alert (G2).
4. **The file restore test passes before 1b takes its first real document** (Sankar, 2026-12-26). It is planned in `sdlc/features/09-restore-test/intent.md`.
5. **A database copy in the locked bucket** is decided in 1b (G5): Supabase keeps daily backups for 7 days only, and deleting the project deletes them.

## Known debt & fragile areas
| Area | Risk | Coverage | Rule |
|---|---|---|---|
| ~~No CI~~ | covered by 00a | full suite on every PR | — |
| ~~Browser checks outside the repo~~ | covered by 00a | e2e for every must-not-break flow | — |
| ~~Hosted `service_role` grants~~ | covered by 00b | `tests/grants.sql`, nightly parity | Any `service_role` access is granted explicitly in a migration and covered by a DB check |
| ~~No CSP header in `vercel.json`~~ | covered by 00c (enforced `Content-Security-Policy`, staging proof run 51364710113) | repo-config CSP checks, `guards` planted header sets, smoke header check, `csp` project | see Cross-cutting rules, Security headers |
| `connect-src` lists Supabase hosts by name | medium | smoke header check | the prod host is added in the R1a release PR; S3 uploads (1b) and any monitoring add theirs, test first |
| The prod-rules rehearsal counts rows only in the 9 tables the hosted `service_role` can read, plus auth users (00c FR-7, Stage 5 N5) | low | `row-counts.test.mjs`; smoke's write-request listener | a write to another table (approvals, proposals, enquiries, Settings lists) shows only through `audit_events`, and smoke fails on any POST, PUT, PATCH or DELETE to the Supabase origin. A migration that grants `service_role` select on a table adds it to `row-counts.mjs`'s list, test first |
| ~~No code guard against emailing `.test` addresses~~ | covered by 06b (`email_outbox` constraint) | `tests/emails.sql` | — |
| Bounces and complaints from SES aren't read (06b) | low | — | "Sent" means that SES accepted the email. Decide before emails go to clients (06c) |
| The action wording is written twice, in `ActionList.tsx` and the mailer's `render.ts` (06b), because the mailer is deployed on its own | low | `mail-wording.test.tsx` compares them | a change to one changes both, test first |
| Supabase's old `anon` and `service_role` keys are due to be deprecated in early 2027 (its documentation, read 2026-12-24) | high | — | the app, the `admin` function and the test harness still use them; `mailer` prefers the new key. Roadmap item 08 |
| Production-gate hook is a guard against mistakes, not a security boundary | medium | `tests/hooks/production-gate.test.mjs` | Residual bypasses (interpreters and script files, runtime-built commands, existing aliases, `export` in an earlier call, `builtin`/`command export`, `pg_restore`/`pg_dump` to hosted hosts, R9's substring match) are listed in the 00 spec, FR-12. Added in 00c (FR-9, R12 and the `vercel-production` mirror): a re-run (`gh run rerun` or the rerun API) of a prod-smoke run isn't blocked, because the hook can't see a run's inputs and blocking every re-run would stop "Re-run failed jobs" on dev (prod smoke has no secrets and only reads); a heredoc fed to `sh`/`bash`; `gh alias set m pr && gh m merge 5`; `createRef(input:$i)` with an unrelated `name:` literal in the query. Deliberate over-blocks, so nobody "fixes" them: a stdin-JSON dispatch is allowed only when visibly literal with `dev` or `staging`; any `@file`, `$`, backtick or inner quote in a `target` value; any `gh alias set` for workflow, api, dispatches or `actions/workflows`, and `gh alias import`; a non-literal `createRef` name. Full-URL `gh api` endpoints are matched like paths. Never the only control: no prod secrets in Claude's workspace, Sankar's explicit OK for deploys, prod migrations run only by Sankar. The one allowed merge (R4) checks GitHub's state but can't see whether the diff was reviewed or a comment thread is unresolved; CLAUDE.md's merging rule covers those. R13 (Update staging) can't see a workflow named by its numeric id, or a re-run of an Update staging run, which repeats that run's own commit; REVIEW.md and CLAUDE.md's rule on staging cover those. A new bypass found in review gets a hook test and a fix, or a line here |
| `vercel-production` is an unprotected branch (GitHub free plan, private repo) | medium | hook tests (push, create, move, rename, delete); repo-config (`git.deploymentEnabled`); AC-2 evidence | nobody pushes, moves or deletes it (recorded commit `3739eddecc674193c30ec83c4fa267a9b388b9d2`); the release checklist checks its commit; Vercel settings (production branch, Ignored Build Step) are changed only by Sankar, and Claude's shell holds no Vercel login after 00c step D |
| 5 React Compiler advisories, lint rules off | low | — | revisit when touching those files |
| RLS, `aal2`, `mfa_fresh`, `require` helpers (migration 1) | high | DB tests | DB tests first for any change; policies call helpers as `(select …)` (FR-11 form check) |
| RLS policy helpers called per row made the planner misestimate (1 row) and re-run `lead_overview`'s activity aggregate once per lead: quadratic, 1.3 s per page at 2,000 leads (fixed in 00b, `20261209000008`) | high | FR-11 DB checks: who-sees-what matrix, policy form for every policy, lead-page plan | every policy calls `is_aal2`, `is_staff`, `is_super`, `is_landlord`, `my_role` and `auth.uid` as `(select …)`; new tables follow it, test first |
| Version guard and audit triggers (incl. the `approval_requests` guard: request fields frozen, decision and void written once; the proposal guards: proposals frozen, version content frozen at the first ask or send, lifecycle groups written once, lines of frozen or discarded versions fixed, no delete or truncate) | high | DB tests | never bypass; new migration only |
| `lead_overview` is `select l.*` | medium | DB tests | **No migration can change `lead_overview`'s column list:** migration 4 runs a second time on every CI run and must still replace the view (adding columns fails with "cannot drop columns from view", and a new `leads` column shifts `l.*`). Derived lead facts go in a separate view, as `lead_extension_state` does. A real `leads` column needs an architect decision first (e.g. an explicit column list in a migration that keeps migration 4's re-run working); Sankar's attention before 07. **Generalised (05):** no migration may change the column list of a view that an earlier migration made with `create or replace` (the earlier migration's re-run fails). From 05 on, a feature's own views are `drop view if exists` + `create view` in its migration, with their grants after, and no view may be built on another feature's view |
| `lead_overview` sorts every lead on each page request (offset paging over the full view) | medium | nightly speed rows | fine to about 10,000 leads (~0.2–0.3 s database time per page); past that, keyset paging or server-side filters. 00b's D4 attempt 2 (2,784 / 2,563 ms) led to the list reading 18 columns in parallel batches of three (AC-10) |
| Leads list pages through `lead_overview` 1,000 rows at a time, three pages in parallel, reading 18 columns, and loads every lead | low | `data.test.ts`, nightly completeness check | each environment's PostgREST Max rows stays ≥ 1,000; a column the list needs is added to `LEADS_COLUMNS` and `LeadRow` together; filter server-side if lead volume grows past about 10,000 |
| 2,000 speed-test leads on dev | low | — | the action list shows them like any lead; 06b never emails their owner, whose address is made up |
| ~~Home's "Your leads" tiles show 0 when the leads read fails~~ | covered by 06a ("Couldn't load your leads." and "Try again") | `ActionList.test.tsx` | — |
| CI's DB tests run Postgres 16; hosted and the local reference stack run 17 | low | shim adds `MAINTAIN` on 17+ only | move the `db` job and `tests/run.sh` to Postgres 17 in a later small item (changes `ci.yml` and this policy's "Postgres 16" text) |
| `supabase_admin`'s default privileges in `public` give the API roles full access | low | parity `platform-default` lines (informational) | never create objects in `public` as `supabase_admin`; migrations run as `postgres` |
| Hosted history can say a migration ran when it didn't (dev, `20261128000002`, found by parity 2026-12-09) | medium | parity rows 2 and 3 nightly | hosted projects are built and changed only by `supabase db push`: with `--remote`, or through the Migrate dev and Update staging workflows; never `migration repair --status applied` without running the file, never paste a migration into the SQL editor; a fix is `repair --status reverted` then `db push --include-all` |
| Supabase's "auto-enable RLS" option installs `public.rls_auto_enable()` and an event trigger | low | parity rows 2 and 3 | untick it when creating a project, or drop both; every migration enables RLS itself |
| Local DB tests use `@pulsebay.in` test users | low | local only | hosted runs use `.test` fixtures |
| Supabase CLI defaults to a local stack | low | — | always add `--remote` |
| Supabase CLI ports 54321–54329 lie inside Linux's ephemeral port range on GitHub runners | low | repo-config | both workflows reserve 54320–54329 before any network step; the reference stack leaves Mailpit out; a start retries once on "address already in use" |
| Prod smoke can't run until R1a (no `cc.pulsebay.in` app) | low | guard tests and the staging rehearsal | first real run at R1a release step 7 |
| Local e2e (`npm run test:e2e:local`) overwrites `web/dist` with a local-stack build | low | — | run `npm run build` before `test:smoke` against dev |
| `tests/rls.sql` policy-set check and `tests/grants.sql` exact lists | low | DB tests | every migration that adds a policy or an API-role grant updates them, equally strictly |
| Refusal text built in the database (`refuse_if_decided`) | low | `approvals.sql` §8 | quotes the decider's free-text reason and staff names, and Postgres logs every `ERROR` message, so they reach the hosted Postgres log. Accepted: reasons are staff-visible business notes, and the log is visible only to project owners. Rule: no refusal message may quote KYC, ID numbers, bank details or a lead's contact details; any later refusal that would need them names a record instead, and the screen reads the detail through RLS. Revisit before 1b adds KYC-related approvals |
| ~~`add_working_days(date, int)` has no cap on `p_days`~~ | covered by 06a (stops at 3,660 working days) | `tests/action-list.sql` | — |
| `action_items` repeats `lead_overview`'s close-or-extend rule and `proposal_version_overview`'s sent and expired rules (06a), because no view may be built on another feature's view | medium | `tests/action-list.sql` compares them over all test data | a change to either rule changes both places in one migration, test first |
| Dev's leads list speed row went over its 3 s limit twice on 2026-12-24 (3,987 and 4,550 ms; usually 1.6 to 2.8 s) when dev as a whole was slow; cause not confirmed | medium | nightly speed rows | if it fails, investigate before any re-run: dev's CPU graph in Supabase (Sankar has access) first, then reading fewer leads per page load. A count shown beside a page (such as Home's in the menu) loads after the page's own data, through `usePageLoaded()` |
| The `csp` project runs only on staging, so a page's new database function call fails there and not on the PR (06a, run 51632278372) | low | `guards/csp-read-rule.spec.ts` | a read-only function that a page calls on load gets its exact line in `web/e2e/csp/read-rule.ts` in the same PR, test first; never a function that writes |
| No foreign key into `approval_requests` (05) | low | `proposals.sql` | 04's DB check expects its guard to refuse a truncate, and an FK makes Postgres refuse first. References to requests are plain `uuid`s written only by definer functions, with a DB check that each exists |
| Draft proposal saves replace a version's lines (05) | low | — | each save adds one audit row per old and new line; revisit if `audit_events` grows fast (check at the R1a review) |
| Tariff notice over 24 months or minimum commitment over 120 months (05, Stage 5 N1) | low | — | can be saved in Settings, but a proposal line priced on it fails `proposal_version_amounts` with Postgres's raw check-violation message (no hint) instead of a coded refusal. No such tariff exists. Fix in the next migration that touches tariffs or proposals: cap `set_tariff` to the proposal ranges, or a coded refusal in `proposal_write_draft` |
| Foundation gate (PRD 14.1): counsel and CA sign-offs, entity details, database restore test | high | — | must be done before the R1a release |

## Decision log
| Date | Decision | Reason | Feature |
|---|---|---|---|
| 2026-11-28 | Own Supabase project per environment, separate from Hub | Hub's sign-up trigger; a restore rolls back a whole project | 01 |
| 2026-11-28 | KYC and agreement files in S3 Mumbai (KMS, GuardDuty, locked replica of `verified/`, 90 days) | Cheaper than Supabase Storage; meets the scanning and immutable-backup needs | 1b |
| 2026-11-28 | Dev and staging use a fake Hub; the link is turned on in prod after a one-company test | Hub has only production | 1b |
| 2026-11-28 | Separate staff sign-ins for Hub and Command Centre | Different user sets and risk levels | 01 |
| 2026-11-28 | Prices follow pulsebay.in, not the tariff PDF | The website is kept current | 03 |
| 2026-12-01 | Virtual office no longer offered; Annex location closed; White Town is a proprietorship; billing models dated from 2026-04-01 | Owner decisions | 03 |
| 2026-12-01 | Adopt the AI-Native SDLC. All seven roles on Opus 5.5 (`claude-opus-5-5`); the builder is the first to move to a smaller model if cost bites | Separation of duties and stored evidence | 00 |
| 2026-12-01 | Evidence retention 30 days for full results; release summaries kept in the repo permanently | Owner decision, below the 90-day default; summaries outlive the artifacts | 00 |
| 2026-12-01 | No GitHub branch protection (free plan, private repo). Sankar explicitly OKs every merge, and the production-gate hook blocks pushes to `main` | Cost; the risk is accepted with these controls | 00 |
| 2026-12-01 | Hosted checks (dev, staging, prod smoke) run in GitHub Actions | Claude's workspace has no Docker and can't reach Supabase | 00 |
| 2026-12-02 | oxlint instead of ESLint | typescript-eslint doesn't support TS 7 | 00 |
| 2026-12-02 | E2E email codes via `generateLink` plus request interception; TOTP via the "type a key" secret; clock control for the 60- and 10-minute rules | No inbox needed; deterministic sign-in | 00 |
| 2026-12-02 | Dev fixture super admin via the bootstrap list | Super admins can't be made in the app | 00 |
| 2026-12-02 | Dev regression: one lane, writes only from CI, no purge (a clean dev means a rebuild) | History is append-only | 00 |
| 2026-12-02 | The production-gate hook also blocks `supabase config push` | Hosted auth settings are set by hand, not from the local `config.toml` | 00 |
| 2026-12-05 | The hook blocks `supabase link` to any non-allowed ref, and `supabase projects delete` always | Simpler than tracking a linked ref across commands; keeps `.temp/project-ref` safe for Sankar's Terminal | 00 |
| 2026-12-05 | The dev regression run (AC-8) moves to 00b | Hosted `service_role` lacks table grants; the fix needs a migration, which 00a forbids | 00 |
| 2026-12-09 | Targeted `service_role` grants (option 1); prod carries them; no CI job holds the prod key. Default privileges in `public` revoked for the API roles | Hosted projects grant `service_role` nothing in `public`; explicit grants are the same everywhere and testable | 00b |
| 2026-12-09 | Parity through a hand-created read-only `parity_reader` role and `DEV_PARITY_DB_URL` (D1 = B); no parity RPC, no Management API token | Least privilege; no schema change and no account-wide token | 00b |
| 2026-12-09 | The leads list pages with a unique tie-break (D2 = a) | PostgREST's Max rows silently cut the list at 1,000 | 00b |
| 2026-12-09 | RLS policies wrap helpers in `(select …)`; one migration re-wraps all 38 existing policies | D4 found a quadratic nested loop from the per-row helpers (1.3 s per page at 2,000 leads; ~50 ms after); same visibility, proven by a who-sees-what matrix green before and after | 00b |
| 2026-12-09 | SMTP proven by a nightly sign-in email to `regression@pulsebay.in` (landlord at HQ on dev, D3 = a); failure emails through GitHub's built-in notifications to Sankar | No Management API token or extra mail service; least privilege | 00b |
| 2026-12-09 | Evidence per run attempt: per-attempt artifact names; an attempt cited as evidence has its summary committed before any re-run; failed runs re-run with `--failed`; job logs (90 days) are the record for earlier attempts | "Re-run all jobs" deletes earlier attempts' artifacts | 00b |
| 2026-12-09 | An Actions budget is set for the organisation, so runs continue past the included private-repo minutes; the repo stays private | The nightly plus PR runs project to about 2,000–2,400 of 2,000 included minutes; real emails and the security design stay private | 00b |
| 2026-12-09 | Claude's workspace moves to an always-on Ubuntu machine with Docker; local DB tests run there. Hosted checks stay in GitHub Actions, with no hosted Supabase access or prod secrets for Claude | Faster local checks; the hosted controls are unchanged | 00b |
| 2026-12-10 | Approvals: one `approval_requests` table with write-once decision columns (guard trigger); status derived in a view; amounts stored, effect text derived; won and lost close waiting requests by trigger on `leads`; refusals the UI distinguishes carry a code in the error hint (`refuse()`); one lock order, the lead row then the request (Stage 5) | One row lock gives first-decision-wins; the audit log already holds history; lead functions unchanged; screens pick states without parsing text; one lock order cannot deadlock | 04 |
| 2026-12-11 | Proposals: three guarded tables; content frozen at the first ask or send; status and send blockers derived in a view; deviations and 04 terms stored by the database at each save; an approval carried to a version with identical commercial terms, and voided once it can no longer be used and was never used to send; the period rule in 05's tables, not in 04's terms check; no FK into `approval_requests`; views dropped and re-made | Matches PRD §4.3 (a change cancels an approval) and intent Q5/Q9 (validity and note changes need no approval); keeps every 04 check unedited; one lock order | 05 |
| 2026-12-23 | Accepted is final for the whole proposal: save, ask and send refuse `proposal_accepted` once any version is accepted; the view's send blocker says `accepted`; later versions are not discarded automatically | D-5 enforced on every path (Stage 5 finding I1) without adding a step for staff; a waiting request can't be voided by 04 | 05 |
| 2026-12-24 | Vercel production branch is `vercel-production`, created once at a fixed commit and never pushed; guarded by the hook, `git.deploymentEnabled` and (until the R1a promote) an Ignored Build Step; production only by promoting the staging-tested Preview, a rebuild with Production env vars | Vercel accepts only an existing branch; `main` as production branch would lose `main`'s Previews and leave a cancelled Production deployment per merge; a new project's first deployment is always Production, so it is cancelled | 00c (T1, T10) |
| 2026-12-24 | CI finds the Preview through GitHub deployment statuses with `GITHUB_TOKEN` | No Vercel token in CI; per-commit URL | 00c |
| 2026-12-24 | The Preview URL is trusted only from `vercel[bot]` records and as an exact `https://*-pulsebay-ai.vercel.app` origin (the harness host rules match); workflows never put `${{ }}` in `run:` | Stage 5 I1: a forged deployment status could inject shell or `$GITHUB_OUTPUT` lines; the team suffix (N2) narrows the hosts that receive fixture sign-in codes, the creator check is the trust boundary | 00c |
| 2026-12-24 | Repository secrets with target prefixes; no `PROD_*` secret; prod smoke reads the Supabase origin from `/build-target.json` | GitHub environments need a paid plan for private repos; the prod job holds nothing | 00c |
| 2026-12-24 | CSP report-only on staging, then enforced in 00c after one clean run and a click-through; violations detected by the `securitypolicyviolation` event | 00b decision 6; no reporting endpoint without Sentry | 00c |
| 2026-12-24 | Preview protection: off for Previews (Vercel Authentication disabled; Q-A (b), Sankar 2026-12-21) | CI can't send Vercel's bypass secret to the app alone: Playwright's `extraHTTPHeaders` also reaches Supabase, leaking the secret and breaking the `admin` function's CORS; nobody signs in without a super admin's invite and the authenticator step; staging data is made up and prod will be equally reachable; `noindex` is set | 00c |
| 2026-12-24 | Staging regression Wednesday and Sunday 03:00 IST; Claude may dispatch staging runs; prod smoke only by Sankar (hook R12) | Cost; keeps the free project awake | 00c |
| 2026-12-24 | Role agents no longer used: one session per feature, the project coordinator approves technical gates; supersedes the 2026-12-01 row on the seven roles | Sankar's decision; the tests-first, red-check and review rules stay (CLAUDE.md) | 00c |
| 2026-12-24 | Local e2e via `supabase --workdir` on a temporary copy of `supabase/` | Never touches `supabase/.temp` | 00c |
| 2026-12-24 | Claude merges pull requests to `main` without asking each time, when every check is green on the latest commit and the review is clean. The production-gate hook allows one exact command and reads the pull request's state from GitHub first (open, not a draft, into `main`, this repo, latest commit named, no conflict, all checks green, no changes requested); it fails closed. The auto-merge endpoint is now blocked too. Supersedes "Sankar explicitly OKs every merge" (2026-12-01); production, deploys, direct pushes and functional decisions are unchanged | Sankar's decision ("PR 26 and later ones"): merging puts nothing live, and asking each time held up technical work | 00c |
| 2026-12-24 | Staging gets migrations and edge functions through one workflow, Update staging, started only by Sankar: `main` only, no environment to choose, staging's ref fixed in the script, secrets checked before anything connects, a function token limited to the staging project. The hook blocks Claude from starting it (R13) | The Ubuntu machine is no longer used, and 06a and 06b need a route to staging; without R13 the workflow would be a way round the block on staging pushes | 00c follow-up |
| 2026-12-24 | The action list is a live view (`action_items`), not rows inserted by a timed job. Replaces the technical design's stored items and `run_timed_rules()` | Nothing to fill, clear or duplicate, and no pg_cron needed; matches "statuses are worked out, not typed". No history of past items: 06b's emails keep their own send record, and its daily job can store a snapshot if lateness over time is ever wanted | 06a (T1) |
| 2026-12-24 | Migrations reach dev through one workflow, Migrate dev, which Claude may start: dev only, preview by default, one secret (`DEV_MIGRATIONS_DB_URL`) | The Ubuntu machine is no longer used; staging and prod are unchanged | 06a |
| 2026-12-24 | Scheduled emails: a job every 5 minutes from 09:00 to 12:00 IST, each run safe to repeat; an email whose fate is unknown is recorded as "Not confirmed" and never sent again, which replaces the technical design's "always retried"; content is worked out when queued and wiped when finished | One missed run doesn't lose the day; SES can't recognise a repeat, and duplicates are forbidden (PRD AC-27) | 06b (T1, T2, T7) |
| 2026-12-24 | One address rule in every environment (`@pulsebay.in` only for scheduled emails), and a second limit in AWS on the dev and staging key | No "is this production?" switch to get wrong; a code mistake there still can't reach a client | 06b (T3, T4) |
| 2026-12-24 | The database makes the mailer's secret itself and keeps it in Vault; the mailer reads only its own database's queue; SES's web API with `aws4fetch`, its own retries off | Nobody handles the secret; a restored copy of a project can't send anything; the library's retries could send twice | 06b (T5, T6, T8) |
| 2026-12-24 | Edge functions reach dev through one workflow, Deploy dev functions, which Claude may start: list by default, a Supabase token limited to dev | The Ubuntu machine is no longer used; staging and prod are unchanged | 06b (T9) |
| 2026-12-26 | Restore test: a hand-started workflow (`restore-test.yml`) that runs only against the project named in `scripts/restore-test.mjs`; dev, staging, production and any other address are refused, and with no project named everything is refused. Its steps are rehearsed on every PR in the `db` job | A test that damages a database must not be able to reach a real one | 09 |
| 2026-12-26 | Restores: at most 24 hours of data lost and back within 8 business hours; Sankar and Raja carry them out. The database restore test passes before R1a, and the file restore test before 1b's first real document. This departs from PRD 14.1, which asks for the restore drill before 1a | Sankar's decision: 1a stores no files, so there is nothing to restore yet | 09 (F1, F2, F3) |
