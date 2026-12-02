# Intent: SDLC foundations — a trustworthy feedback loop
Author: Sankar (drafted by sdlc-planner) · Status: draft · Date: 2026-12-02
Roadmap item: 00-sdlc-foundations · Release: R1a · Moves product metric: none directly (protects M1–M4 by catching regressions)

## Problem
Nothing checks a change before it reaches `main`. The 191 database checks run only when Claude runs them by hand in its own workspace; there is no CI, no lint, no unit tests and no browser tests in the repo (`web/package.json` has only `dev`, `build`, `preview`). The two real bugs found so far, the page that stopped scrolling after a save (58ef958) and the option rows that picked the first option on any click (fixed in f0ef533), were caught by throwaway browser scripts that no longer exist, so nothing stops them coming back. There is no staging project, so there is no safe place to prove a release before real customer data exists, and no stored evidence that a release was tested. With 04–07 adding approvals, proposals, timed emails and a bulk import, every later change will be riskier and Sankar has no way to see, without reading code, whether it is safe to merge.

## Proposed outcome
A change cannot reach `main` without the whole suite running on it, and Sankar can see the result as a green tick and a plain summary on the pull request:
- single commands for lint, typecheck, unit, DB, e2e and build, all wired into GitHub Actions on every PR, with a docs-only skip;
- e2e tests (Playwright) for every must-not-break flow, run against a throwaway Supabase built from the migrations, plus a read-only smoke suite safe for prod;
- a regression workflow (nightly and manual) against dev and later staging, with the three hosted checks (migration parity, speed, hosted-only settings), evidence artifacts and a summary script;
- the release kit (`sdlc/releases/README.md` and template), the seven role agents, `REVIEW.md` and a production-gate hook;
- a staging project, and error tracking;
- README's "Releasing a change" section brought in line with the new policy (today it says merging to `main` deploys production).

## Users & systems affected
Sankar (merges, signs off, gets failure emails) and the Claude role agents. Systems: GitHub Actions (new), `web/package.json` and config, `tests/**`, new `web/e2e/**`, `supabase/config.toml` (local-stack auth settings for e2e only), new staging Supabase project, Vercel (not set up yet), Sentry (new). Pulsebay staff and landlords: none.

## Success metrics (all checked before the feature closes)
1. Every code PR runs all six suites in GitHub Actions in ≤ 10 minutes wall-clock (median of the last 3 runs), and uploads JUnit/Playwright results kept 30 days.
2. A docs-only PR passes the "what changed" job and skips the suites; a code PR on the same branch runs them (both runs linked as evidence).
3. At least one e2e test per must-not-break flow in product.md (5 flows), plus reproduction tests for the scroll-lock and option-row bugs, all green on the PR.
4. One manual regression run against dev passes and produces a `regression-evidence-dev` artifact with the Passed/Failed/Skipped summary.
5. A test shows the production-gate hook refusing `git push origin main`, `vercel --prod` and `supabase db push` against prod, and allowing a feature-branch push.
6. All 191 existing DB checks still pass, now in CI, and every migration still runs twice without error.
7. Zero user-facing change: no migration added, no screen or copy changed (diff of `web/src/**` outside `*.test.*` limited to error-tracking setup).

## Constraints
- Claude's workspace has no Docker and can't reach Supabase, so anything hosted runs in GitHub Actions; Sankar does the dashboard and account steps.
- Free plans only (GitHub, Supabase staging, Sentry). Free Supabase projects pause after about a week idle; the nightly run should keep dev awake (inference).
- Fixtures: made-up names and `@example.test` only; no Aadhaar, PAN, GSTIN, CIN or bank details. Smoke tests write nothing.
- Fit the existing stack (Vite, React, TypeScript): ESLint, Vitest, Playwright; no framework changes.
- A failing DB check stops `tests/run.sh` at the first failure (`_t` raises an exception), so the JUnit report needs a small wrapper without weakening any check (evidence: `tests/foundation.sql` line 6).
- The "300 customers" speed volume can't be seeded yet: the customers table arrives in R1b (architecture.md, core entities). 00 can measure 2,000 leads only (inference).

## Behaviour that must not change
- Two-step sign-in (email code, then authenticator), the 10-minute fresh-code check and the 60-minute idle sign-out.
- Super-admin team management and the append-only audit log.
- Versioned prices and billing models, never overwritten.
- Lead rules: owner and follow-up date on every open lead, the duplicate check, append-only history.
- Landlords never see leads, settings or KYC.
- No user-facing change at all, and no new or edited migration. If a test-only database helper turns out to be unavoidable, it comes back as a question, not a migration.

## Out of scope
New product features; any schema change; creating the prod Supabase project or the cc./onboard. domains (before R1a release); the PRD 14.1 foundation gate; refactors or upgrades of existing code; GitHub branch protection (not on the free plan).

## Open questions
1. **Size: split 00?** All of the above is, in my estimate, 3–4 weeks, over the ~2-week limit. The hard parts are e2e sign-in with email code plus authenticator on a throwaway Supabase, and the hosted nightly checks.
   (a) **Split (recommended):** 00a = verification commands, lint and unit tests, e2e and smoke, PR CI with evidence and docs-only skip, a manual regression run against dev, release kit, role agents, REVIEW.md, hook. 00b = staging project and Vercel preview, nightly schedule with the three hosted checks, speed seed, prod-smoke target, error tracking. 00a gives a safety net on every PR within ~2 weeks; 00b must ship before the R1a release, not before 04. Trade-off: nightly drift checks and staging arrive later.
   (b) Keep one feature: one gate and one review, but 3–4 weeks before 04 can start.
   (c) Split differently (say how).
2. **If split, when does 00b run?** (a) **Straight after 00a, alone (recommended):** lowest review load and staging exists early. (b) Alongside 04 after the parallel planning checkpoint: faster, little overlap (CI and Vercel vs approvals schema), but two features to review at once.
3. **Vercel for staging.** Vercel isn't set up, and by default it deploys `main` to production. (a) **Create the Vercel project now with previews only, production deploys switched off and no domains until R1a (recommended):** staging gets a real URL and nothing reaches production by accident. (b) Defer Vercel: staging regression runs against an app built inside GitHub Actions, like dev. Cheaper now, but staging won't test the real hosting or security headers.
4. **Signing in during hosted tests.** Nightly and staging runs must sign in fixture users without a real inbox. (a) **Store the dev and staging service keys as GitHub Actions secrets, used only by the regression workflow to reset fixture users and fetch their sign-in codes (recommended):** enables the "RLS with real tokens" check; made-up data only, never the prod key. (b) No secrets: hosted runs do signed-out and smoke checks only, and check (c) of the nightly policy is dropped (needs a logged exception).
5. **Error tracking.** (a) **Sentry free plan on dev and staging now, prod when it exists, with personal data stripped from reports (recommended):** catches browser errors the tests miss. (b) Defer to a roadmap item before R1a: less to do now, no error visibility until then.
