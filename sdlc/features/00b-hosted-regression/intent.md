# Intent: Hosted regression on dev (00b)
Author: Sankar (drafted by sdlc-planner) · Status: draft · Date: 2026-12-08
Roadmap item: 00b-hosted-regression · Release: R1a · Moves product metric: none directly (protects M1–M4 by proving the hosted projects match the code)

## Problem
00a proves every change on a throwaway Supabase built from the migration files. Nothing proves that the **hosted** projects match those files, and the gap has already caused a failure. CI was green while the first dev regression run (https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/47472725995) failed at its first read. Hosted dev gives `service_role` no table access on `public` (only TRUNCATE, REFERENCES and TRIGGER on `staff_users`), but the local stack grants it full access. So:
- **Dev has never passed a regression run.** AC-8 (the dev run) and the dev part of AC-7 (smoke against a dev build) were moved out of 00a and are still open.
- **Drift is invisible.** Sankar runs migrations on dev by hand. If one is skipped, half-applied or patched in the dashboard, nobody finds out until something breaks. From 04 on, every feature adds migrations, so the chance of drift grows with each one.
- **Hosted-only settings are unchecked.** Public sign-up off, email code and authenticator on, SMTP sending, the `admin` function deployed and RLS with real tokens are all dashboard state. No test covers them, and the free dev project pauses after about a week without use.
- **No release is possible yet.** The release gate needs staging, a staging regression run and a prod-smoke target (`sdlc/releases/README.md`). Those move to 00c (see Out of scope); 00b covers dev.

Cost today: no lost data, because the product is pre-launch with made-up data only. But each feature merged from here on (04–07) adds hosted risk that nobody checks.

## Proposed outcome
Hosted dev is checked every night against the code on `main`, and Sankar and Raja learn by email when a check fails. Dev passes its first regression run, so 04 starts on a dev project that is known to match the migrations.

1. **Hosted grants fix** (needs the schema lock). One migration gives `service_role` targeted table grants: exactly the table access the test harness needs (Option 1, decided). A DB check asserts those grants, and the CI shim mimics the hosted default so CI fails the same way dev did.
2. **First green dev regression run** (00a AC-8, original criterion unchanged) and **dev smoke** (00a AC-7 against the app built for dev), each with its evidence artifact.
3. **Carried fixes from 00a:**
   - N2: a re-run of the same dev regression run (attempt 2) works: run tags include the attempt, and the leftover scheduled price is handled.
   - N3: the guard checks the built app's Supabase URL against the target, and the smoke request listener uses the built URL's host.
   - The run-scope teardown fails the run on "Run scope: skipped" when `E2E_TARGET=dev`.
4. **Nightly at 02:00 IST** (`regression.yml` gets a schedule), plus manual dispatch, against dev, with the three hosted checks reported as rows in the run summary:
   - (a) **migration parity:** every migration file is applied, there are no unrecorded objects, and the role grants for `anon`, `authenticated` and `service_role` match a reference built from the migrations;
   - (b) **speed:** the key lists load in under 3 s with 2,000 made-up leads on dev, created once, owned by a fixture user and tagged (customers arrive in R1b);
   - (c) **hosted-only behaviour:** public sign-up off, email code and TOTP on, `admin` deployed, RLS with real tokens, and SMTP proven by one real sign-in email each night to a Pulsebay-owned mailbox (open item B).
5. **Failure emails** through GitHub's built-in Actions emails (no SES step) to Sankar and Raja when a nightly or dispatched regression run fails. How Raja receives them is open item A.

## Users & systems affected
- **Sankar:** runs `supabase db push --remote` on dev; adds GitHub secrets; dispatches proof runs; receives the failure emails; sets up the mailbox for the nightly sign-in email; merges.
- **Raja:** receives the failure emails (route in open item A).
- **The Claude role agents:** a new nightly signal to read at session start.
- **Systems:** `.github/workflows/regression.yml`; `web/e2e/**`; `tests/**` (grant check, shim); one new migration (grants); `scripts/regression-summary.mjs`; README setup and regression sections; hosted dev.
- **Not affected:** staff and landlords see no change. Dev gets only fixture data from regression runs, plus the 2,000 tagged speed-test leads, which stay (history is append-only and there is no purge), so Sankar's dev lists get busier.

## Success metrics
Each is checked before the feature closes, unless marked "after merge".
1. **Grants:** a DB check asserting `service_role`'s exact table grants (and none elsewhere) fails in CI before the migration (verifier red check) and passes after it. After Sankar's `supabase db push --remote`, the parity check (metric 4) shows no grant difference on dev.
2. **Dev regression green:** one dispatched `regression.yml` run with `target=dev` meets 00a AC-8 in full: e2e and smoke pass, the before/after hash and the run-scope teardown pass, and `regression-evidence-dev` is kept about 30 days with the summary table. Re-running the same run (attempt 2) also passes (N2).
3. **Guards are not vacuous:** tester-owned tests show that the run fails on "Run scope: skipped" with `E2E_TARGET=dev`, and that the guard refuses a build whose Supabase URL differs from the target (N3). Both fail before any network call.
4. **Parity is not vacuous:** the parity check is green on dev. On a never-merged proof branch (like 00a's run C), it fails on each of three planted differences: a migration file not applied, an extra object, and an extra grant. It names each difference.
5. **Hosted-only checks:** the summary has one pass/fail row for each of the five settings. Each check that can be proven to fail is proven on the proof branch. The SMTP row passes only when the nightly sign-in email is accepted for sending, and Sankar confirms once that it arrived in the agreed mailbox.
6. **Speed:** with the 2,000 made-up leads on dev, the leads list and Home each render in under 3 s (median of 3 loads, measured in the browser and reported in the summary).
7. **Nightly (after merge):** `schedule` runs only from `main`, so this is measured after the merge. 3 consecutive scheduled runs start on time (within 30 minutes of 02:00 IST), and each uploads its evidence. A deliberately failing run reaches both Sankar and Raja by email within 15 minutes (through the route chosen in open item A).
8. **No regressions:** PR CI stays at a median of 10 minutes or less (last 3 code runs). All existing DB checks still pass, and every migration still runs twice. The existing e2e suite is green with no test edited to pass.

## Decisions (Sankar, 2026-12-08)
1. **Split (a).** 00b keeps the dev items (outcome 1–5). Staging, Vercel and the header check, the prod-smoke target, Sentry and CSP move to a new feature 00c "staging-and-release-path" (see Out of scope).
2. **Grants (a):** Option 1, targeted `service_role` grants. Prod's `service_role` gains direct access to about 3–4 tables, still behind the triggers. No CI job holds the prod key.
3. **Failure emails, how (a):** GitHub's built-in Actions failure emails. No SES step.
4. **Failure emails, to whom (b):** Sankar and Raja. (Conflicts with 3a; see open item A.)
5. **Sentry (a):** free plan. Applies to 00c.
6. **CSP (a):** report-only on staging first, then enforced. Applies to 00c.
7. **Prod Supabase project (a):** created just before the R1a release. Applies to 00c.
8. **Speed-test leads (a):** 2,000 on dev, created once, owned by a fixture user and tagged.
9. **SMTP proof (a):** one real sign-in email each night to a Pulsebay-owned mailbox (mailbox to be named; open item B).

## Open items (to settle before approval)
- **A. Raja and the failure emails.** Answers 3a and 4b conflict. GitHub's built-in emails for a scheduled run go only to the user who last changed the schedule line (Sankar), so Raja would not get them. Options:
  - (1) **A Gmail filter in Sankar's mailbox** that forwards GitHub Actions failure emails to Raja. No code; Sankar sets it up once. (Recommended.)
  - (2) **3c: also add an SES step** to the workflow. Any recipient list, but SES keys become GitHub secrets and the feature grows by about 1–2 days.
  - (3) **Raja accepts Sankar-only** emails.
- **B. Which mailbox receives the nightly sign-in email**, for example a new `regression@pulsebay.in` alias. Sign-in has no public sign-up, so this address also needs a dev staff account created through a super-admin invite (a non-fixture row that the runs must leave untouched).

## Constraints
- **No Docker in Claude's workspace, and no access to Supabase.** Every hosted proof is a GitHub Actions run. Owner actions are Sankar's: `supabase db push --remote`, secrets, dispatches, merges, restoring a paused dev project, the mailbox and (if chosen) the Gmail filter.
- **The schema lock is needed** for the grants migration. It must be additive and idempotent, run in one transaction and pass the run-twice check. Migrations can't differ per environment, so the Option 1 grants also land on staging and prod.
- **`schedule` triggers run only on the default branch.** The nightly can be proven only after the merge. On the branch, dispatch is the proof.
- **Parity needs read access to hosted catalog data**, which the service key can't reach through the REST API. The architect must choose the route at Stage 2: a read-only RPC (a migration that ships to prod), a separate read-only database role and connection string, or the Supabase CLI or Management API with an access token. Each has a different secret-risk profile. Architecture option 4 (a DB-password secret for the harness) was already judged too powerful.
- **SMTP proof and the `.test` rule.** The app never emails `.test` addresses, so the nightly email goes to a real Pulsebay mailbox (open item B). One email a night stays far below the hosted email limits.
- **Free plans:**
  - The free dev project pauses after about a week without use; the nightly keeps it awake.
  - GitHub Actions on a private repo on the free plan has a monthly minutes cap. A nightly of about 15–20 minutes uses roughly 450–600 minutes a month on top of PR CI (inference; check usage before merge).
- **Hosted rate limit:** about 30 verifications per 5 minutes per IP. A nightly and a dispatched dev run must not overlap (one lane per target already).
- **Fixtures:** made-up names and `@example.test` only. No Aadhaar, PAN, GSTIN, CIN or bank details. No data-writing test ever runs against prod.
- **Size (inference): about 1.5–2 weeks, at the limit.**
  - Grants migration, shim and grant check: about 1–2 days. Carried fixes N2, N3 and run-scope: about 1–2 days. First green dev run and dev smoke: about 1–2 days, mostly waiting on owner pushes and dispatches.
  - Parity check (catalog access route plus a reference built from the migrations, and the proof branch): about 3–4 days. This carries most of the uncertainty.
  - Hosted-only checks including the nightly email: about 2 days. Speed data and measurement: about 1–2 days. Schedule and failure emails: under 1 day with GitHub's built-in emails (plus 1–2 days if open item A picks the SES step).
  - If parity runs long, the planner will propose moving the "no unrecorded objects" part of parity to 00c rather than stretch 00b.

## Behaviour that must not change
- Two-step sign-in (email code, then authenticator), the 10-minute fresh-code check and the 60-minute idle sign-out.
- Super-admin team management and the append-only audit log.
- Versioned prices and billing models, never overwritten. The grants migration must not let any write bypass the version guard, append-only or audit triggers.
- Lead rules: an owner and follow-up date on every open lead, the duplicate check, and append-only history.
- Landlords never see leads, settings or KYC. RLS and the `aal2` policy stay as they are, and no grant is added for `anon` or `authenticated`.
- **No user-facing change:** no screen, copy or flow changes. The app itself never uses the service key.
- PR CI keeps its current checks, docs-only skip and 10-minute target. The production-gate hook keeps blocking production steps.
- Dev keeps only made-up data. Non-fixture `staff_users` rows (including the mailbox account from open item B) and the existing `bootstrap_super_admins` entries are unchanged by any run.

## Out of scope
- **Moved to 00c "staging-and-release-path"** (must ship before the R1a release; it touches CI, Vercel, `vercel.json` and app start-up, not lead or approval tables, so it could run alongside 04–07):
  - **Staging:** the `pulsebay-cc-staging` Supabase project (free, in the Gmail account that holds dev), migrated, seeded and configured like dev; its ref in `.claude/hooks/allowed-supabase-refs`; `regression.yml` `target=staging`; the nightly keeps staging awake. Metric carried: staging parity green and a green `target=staging` run.
  - **Vercel:** one project in Sankar's Pro account, root `web/`, production auto-deploy off, Preview on the staging Supabase; regression against the Preview URL; the five `vercel.json` security headers checked by smoke (`E2E_EXPECT_VERCEL_HEADERS`); a push to `main` creates no production deployment. Preview protection (bypass secret or off) is a 00c spec decision.
  - **Prod-smoke target:** `target=prod` runs smoke only, holds no service key and writes nothing, proven by a guard test. Decision 7: the prod Supabase project is created just before the R1a release, so until then it is proven by the guard and a smoke-only run against staging.
  - **Sentry:** dev and staging only, personal data stripped; a test error from each arrives with no email, name, phone, token or key; prod builds have no DSN. Decision 5: free plan. The data region (EU or US) under DPDP is still to be chosen in 00c.
  - **CSP header** in `vercel.json`. Decision 6: report-only on staging first, then enforced, with smoke and e2e green on staging.
- The PRD 14.1 foundation gate (counsel and CA sign-offs, entity details, restore drill).
- Production domains and DNS (`cc.pulsebay.in`, `onboard.pulsebay.in`), and the prod Supabase project.
- The SES email outbox and the guard against emailing `.test` addresses (06).
- Sentry on prod (before the R1a release, after a privacy check).
- Reviewer residuals N1 and N4, the 5 React Compiler advisories, and refactors or upgrades of app code.
- KYC visibility tests and the fake Hub (1b), a dev purge tool, and branch protection.
- Customer volume in the speed check (customers arrive in R1b).
