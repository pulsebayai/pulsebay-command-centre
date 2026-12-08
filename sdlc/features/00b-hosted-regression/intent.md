# Intent: Hosted regression and staging (00b)
Author: Sankar (drafted by sdlc-planner) · Status: draft · Date: 2026-12-08
Roadmap item: 00b-hosted-regression · Release: R1a · Moves product metric: none directly (protects M1–M4 by proving the hosted projects match the code)

## Problem
00a proves every change on a throwaway Supabase built from the migration files. Nothing proves that the **hosted** projects match those files, and the gap has already caused a failure. CI was green while the first dev regression run (https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/47472725995) failed at its first read. Hosted dev gives `service_role` no table access on `public` (only TRUNCATE, REFERENCES and TRIGGER on `staff_users`), but the local stack grants it full access. So:
- **Dev has never passed a regression run.** AC-8 (the dev run) and the dev part of AC-7 (smoke against a dev build) were moved out of 00a and are still open.
- **Drift is invisible.** Sankar runs migrations on dev by hand. If one is skipped, half-applied or patched in the dashboard, nobody finds out until something breaks. From 04 on, every feature adds migrations, so the chance of drift grows with each one.
- **Hosted-only settings are unchecked.** Public sign-up off, email code and authenticator on, SMTP sending, the `admin` function deployed and RLS with real tokens are all dashboard state. No test covers them, and the free dev project pauses after about a week without use.
- **No release is possible.** The release gate needs a staging project, a staging regression run and a prod-smoke target (`sdlc/releases/README.md`: "No release is possible until staging exists (00b)"). None of them exist, and there is no Vercel project yet.
- **Errors in the browser go unseen.** Outside a test, nobody learns about a crash on dev or staging unless someone happens to be looking at the console.

Cost today: no lost data, because the product is pre-launch with made-up data only. But each feature merged from here on (04–07) adds hosted risk that nobody checks, and the R1a release can't happen until this work is done.

## Proposed outcome
The hosted projects are checked every night against the code on `main`, and Sankar gets an email when a check fails. Staging and the release path exist, so R1a can go through the Release & regression policy.

Scope as listed (the split proposed under Open questions decides what lands in this feature):
1. **Hosted grants fix** (needs the schema lock). One migration gives `service_role` exactly the table access the test harness needs (architect Options 1–4; Option 1 recommended). A DB check asserts those grants, and the CI shim mimics the hosted default so CI fails the same way dev did.
2. **First green dev regression run** (00a AC-8, original criterion unchanged) and **dev smoke** (00a AC-7 against the preview built for dev), each with its evidence artifact.
3. **Carried fixes from 00a:**
   - N2: a re-run of the same dev regression run (attempt 2) works: run tags include the attempt, and the leftover scheduled price is handled.
   - N3: the guard checks the built app's Supabase URL against the target, and the smoke request listener uses the built URL's host.
   - The run-scope teardown fails the run on "Run scope: skipped" when `E2E_TARGET=dev`.
4. **Nightly at 02:00 IST** (`regression.yml` gets a schedule), plus manual dispatch, against dev, with the three hosted checks reported as rows in the run summary:
   - (a) **migration parity:** every migration file is applied, there are no unrecorded objects, and the role grants for `anon`, `authenticated` and `service_role` match a reference built from the migrations;
   - (b) **speed:** the key lists load in under 3 s with realistic made-up volume (2,000 leads; customers arrive in R1b);
   - (c) **hosted-only behaviour:** public sign-up off, email code and TOTP on, SMTP sending, `admin` deployed, and RLS with real tokens.
5. **Failure emails** to the agreed recipients when a nightly or dispatched regression run fails.
6. **Staging:** the `pulsebay-cc-staging` Supabase project (free, in the Gmail account that holds dev), migrated, seeded and configured like dev. The staging ref is added to `.claude/hooks/allowed-supabase-refs`, and `regression.yml` gets `target=staging`.
7. **Vercel:** one project in Sankar's Pro account, root `web/`, with production auto-deploy off. Preview deployments use the staging Supabase project. Regression runs against the deployed Preview URL. The five `vercel.json` security headers get their smoke check (`E2E_EXPECT_VERCEL_HEADERS`).
8. **Prod-smoke target:** `regression.yml` gets `target=prod`, which runs the smoke suite only, never holds a service key and writes nothing.
9. **Sentry** on dev and staging (not prod yet), with personal data stripped before sending.
10. **CSP header** in `vercel.json`: in this feature or 1b (open question 6).

## Users & systems affected
- **Sankar:** creates the staging project and the Vercel project; runs `supabase db push --remote` on dev and staging; adds GitHub secrets; receives the failure emails; merges.
- **Raja:** possibly receives the failure emails (open question 4).
- **The Claude role agents:** a new nightly signal to read at session start.
- **Systems:** `.github/workflows/regression.yml`; `web/e2e/**`; `tests/**` (grant check, shim); one new migration (grants); `scripts/regression-summary.mjs`; `.claude/hooks/allowed-supabase-refs`; `web/vercel.json` (CSP, if in scope); `web/src` app start-up (Sentry, if in scope; no visible change); README setup and release sections; hosted dev and the new staging project; Vercel; Sentry (new account).
- **Not affected:** staff and landlords see no change. Dev gets only fixture data from regression runs, plus the speed-volume data (open question 8).

## Success metrics
Each is checked before the feature closes, unless marked "after merge".
1. **Grants:** a DB check asserting `service_role`'s exact table grants (and none elsewhere) fails in CI before the migration (verifier red check) and passes after it. After Sankar's `supabase db push --remote`, the parity check (metric 4) shows no grant difference on dev.
2. **Dev regression green:** one dispatched `regression.yml` run with `target=dev` meets 00a AC-8 in full: e2e and smoke pass, the before/after hash and the run-scope teardown pass, and `regression-evidence-dev` is kept about 30 days with the summary table. Re-running the same run (attempt 2) also passes (N2).
3. **Guards are not vacuous:** tester-owned tests show that the run fails on "Run scope: skipped" with `E2E_TARGET=dev`, and that the guard refuses a build whose Supabase URL differs from the target (N3). Both fail before any network call.
4. **Parity is not vacuous:** the parity check is green on dev. On a never-merged proof branch (like 00a's run C), it fails on each of three planted differences: a migration file not applied, an extra object, and an extra grant. It names each difference.
5. **Hosted-only checks:** the summary has one pass/fail row for each of the five settings. Each check that can be proven to fail is proven on the proof branch.
6. **Speed:** with 2,000 made-up leads on the target, the leads list and Home each render in under 3 s (median of 3 loads, measured in the browser and reported in the summary).
7. **Nightly (after merge):** `schedule` runs only from `main`, so this is measured after the merge. 3 consecutive scheduled runs start on time (within 30 minutes of 02:00 IST), and each uploads its evidence. A deliberately failing dispatch on a proof branch sends an email to every agreed recipient within 15 minutes.
8. **Staging and Vercel** (if in this feature): staging has every migration applied, and parity on staging is green. A `regression.yml` run with `target=staging` against the deployed Preview URL is green, including the header check. A push to `main` creates no Vercel production deployment (deployment list as evidence).
9. **Prod-smoke target:** a guard test shows that `target=prod` runs only the smoke project, has no service key in its environment and refuses any write. It can't run against a real prod until the prod project exists (open question 7).
10. **Sentry** (if in this feature): one deliberate test error from dev and one from staging arrive in Sentry. The stored event JSON contains no email, name, phone, token or Supabase key. Prod builds have no DSN.
11. **No regressions:** PR CI stays at a median of 10 minutes or less (last 3 code runs). All existing DB checks still pass, and every migration still runs twice. The existing e2e suite is green with no test edited to pass.

## Constraints
- **No Docker in Claude's workspace, and no access to Supabase.** Every hosted proof is a GitHub Actions run. Owner actions are Sankar's: creating projects, `supabase db push --remote`, secrets, dispatches, merges and restoring paused projects.
- **The schema lock is needed** for the grants migration. It must be additive and idempotent, run in one transaction and pass the run-twice check. Migrations can't differ per environment, so whatever grant is chosen also lands on prod.
- **`schedule` triggers run only on the default branch.** The nightly can be proven only after the merge. On the branch, dispatch is the proof.
- **Parity needs read access to hosted catalog data**, which the service key can't reach through the REST API. The architect must choose the route at Stage 2: a read-only RPC (a migration that ships to prod), a separate read-only database role and connection string, or the Supabase CLI or Management API with an access token. Each has a different secret-risk profile. Architecture option 4 (a DB-password secret for the harness) was already judged too powerful.
- **SMTP proof vs the `.test` rule.** The app never emails `.test` addresses, so proving that SMTP actually sends needs one real Pulsebay mailbox, or a weaker check that only looks at the setting (open question 9).
- **Free plans:**
  - Supabase free allows 2 active projects in the Gmail account (dev + staging fills it). Free projects pause after about a week without use, so the nightly must touch staging too, at least with a health ping.
  - GitHub Actions on a private repo on the free plan has a monthly minutes cap. A nightly of about 15–20 minutes uses roughly 450–600 minutes a month on top of PR CI (inference; check usage before merge).
  - Sentry's free plan has one user and an event cap (open question 5).
- **Hosted rate limit:** about 30 verifications per 5 minutes per IP. The dev and staging runs must not overlap (one lane per target already).
- **Vercel Preview protection:** a run against a Preview URL needs Vercel's automation bypass secret, or protection turned off. Turning it off makes staging public. This is a spec decision.
- **Fixtures:** made-up names and `@example.test` only. No Aadhaar, PAN, GSTIN, CIN or bank details. No data-writing test ever runs against prod.
- **Size (inference): the full list is about 3–4 weeks, well over the 2-week limit.**
  - Items 1–5 together are about 1.5–2 weeks. The parity check (catalog access plus a reference build) and the hosted-only checks carry most of the uncertainty.
  - Items 6–10 add about 1.5–2 weeks. Much of that is owner set-up and waiting on hosted behaviour (Preview protection, Sentry PII scrubbing, a CSP that doesn't break sign-in).
  - The split is under Open questions.

## Behaviour that must not change
- Two-step sign-in (email code, then authenticator), the 10-minute fresh-code check and the 60-minute idle sign-out.
- Super-admin team management and the append-only audit log.
- Versioned prices and billing models, never overwritten. The grants migration must not let any write bypass the version guard, append-only or audit triggers.
- Lead rules: an owner and follow-up date on every open lead, the duplicate check, and append-only history.
- Landlords never see leads, settings or KYC. RLS and the `aal2` policy stay as they are, and no grant is added for `anon` or `authenticated`.
- **No user-facing change:** no screen, copy or flow changes. The app itself never uses the service key. Sentry (if in scope) is invisible to users. A CSP (if in scope) must not block anything the app does today: smoke and e2e stay green on staging with it on.
- PR CI keeps its current checks, docs-only skip and 10-minute target. The production-gate hook keeps blocking production steps. Adding the staging ref must not allow anything for prod.
- Dev keeps only made-up data. Non-fixture `staff_users` rows and the existing `bootstrap_super_admins` entries are unchanged by any run.

## Out of scope
- The PRD 14.1 foundation gate (counsel and CA sign-offs, entity details, restore drill).
- Production domains and DNS (`cc.pulsebay.in`, `onboard.pulsebay.in`), and the prod Supabase project, unless open question 7 says otherwise.
- The SES email outbox and the guard against emailing `.test` addresses (06).
- Sentry on prod (before the R1a release, after a privacy check).
- Reviewer residuals N1 and N4, the 5 React Compiler advisories, and refactors or upgrades of app code.
- KYC visibility tests and the fake Hub (1b), a dev purge tool, and branch protection.
- Customer volume in the speed check (customers arrive in R1b).

## Open questions
1. **Split.** The full list is about 3–4 weeks. Options:
   - (a) **Split (recommended).** **00b, before 04 (about 1.5–2 weeks):** items 1–5, which are the grants fix, the first green dev run and dev smoke, N2/N3/run-scope, the nightly on dev with parity, hosted-only checks and speed, and failure emails. **New 00c "staging-and-release-path" (about 1.5–2 weeks):** items 6–10, which are staging, Vercel and the header check, the prod-smoke target, Sentry and CSP. 00c must ship before the R1a release. It touches CI, Vercel, `vercel.json` and app start-up, not lead or approval tables, so it could run alongside 04–07.
     - Why before 04: 04 is the first feature to add a table since the grants gap was found. The parity and grant checks should be in place before more migrations reach dev.
     - Why the rest can wait: staging, Vercel and prod-smoke are needed only at the release gate, and prod doesn't exist yet. Creating staging early also means keeping it awake for weeks with nothing to test.
   - (b) **Keep one 00b at about 3–4 weeks.** This delays 04 by about 2 more weeks.
   - (c) **One 00b without Sentry and CSP** (about 2.5–3 weeks; both move to 1b). This is still over the limit, and prod would launch without a CSP or error tracking.
2. **`service_role` grants.**
   - (a) **Option 1, targeted grants (architect's recommendation).** Prod's `service_role` gains direct access to about 3–4 tables, still behind the triggers. No CI job holds the prod key.
   - (b) **Option 3, test-only `security definer` functions** behind a settings flag set only on dev and staging. Prod gets no table access, but the test harness needs a rewrite, which adds about 3–5 days.
3. **Failure emails, how.**
   - (a) **GitHub's built-in Actions emails.** Free, with no code. For scheduled runs, they go to whoever last changed the schedule line (Likely), which is one person only.
   - (b) **A workflow step that sends email through SES.** Any list of recipients, but it needs SES keys as GitHub secrets.
   - (c) **Both.**
4. **Failure emails, to whom.**
   - (a) Sankar only.
   - (b) Sankar and Raja.
   - (c) A shared address such as ai@pulsebay.in.
5. **Sentry plan.**
   - (a) **Free plan.** One user, with a monthly event cap; enough for dev and staging.
   - (b) **Paid Team plan**, when more users or prod need it.
   - (c) **No Sentry before the R1a release.** Rely on the nightly and the console checks.

   Also say which data region (EU or US) is acceptable under DPDP, given that personal data is stripped.
6. **CSP header.**
   - (a) **In 00b/00c, enforced, after a report-only period on staging.**
   - (b) **In 1b with the portal and S3 uploads,** which change the allowed sources anyway. R1a would launch without a CSP.
   - (c) **In 00b/00c, enforced straight away,** proven by smoke and e2e on staging.
7. **The prod Supabase project.**
   - (a) **Created just before the R1a release (the plan of record).** The prod-smoke target is proven by guard tests and a smoke-only run against staging until then.
   - (b) **Created in 00b/00c,** so prod-smoke runs green against an empty prod early. Pro billing starts then.
8. **Where the 2,000 speed-test leads live.**
   - (a) **On dev, created once,** owned by a fixture user and tagged. History is append-only and there is no purge, so they stay. Sankar's dev lists get busier.
   - (b) **On staging only.** The speed check moves to the staging nightly, which needs 00c first.
   - (c) **In the CI throwaway stack only.** Cheap and clean, but it doesn't measure hosted speed, which NFR-02 is about.
9. **SMTP proof.**
   - (a) **One real sign-in email each night** to a Pulsebay-owned mailbox, for example a dedicated `regression@` alias. Say which mailbox.
   - (b) **Check only that SMTP is configured,** through the Management API. No email is sent, but delivery isn't proven.
