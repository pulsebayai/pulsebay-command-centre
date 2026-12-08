# Intent: SDLC foundations (00a) — checks on every pull request
Author: Sankar (drafted by sdlc-planner) · Status: approved · Date: 2026-12-02 · Amended 2026-12-02 (dev fixture data; oxlint), re-approved by Sankar
Roadmap item: 00-sdlc-foundations · Release: R1a · Moves product metric: none directly (protects M1–M4 by catching regressions)

## Problem
Nothing checks a change before it reaches `main`. The 191 database checks run only when Claude runs them by hand in its own workspace. The repo has no CI, no lint, no unit tests and no browser tests (`web/package.json` has only `dev`, `build` and `preview`). The two real bugs found so far were caught by throwaway browser scripts that no longer exist, so nothing stops them coming back: the page that stopped scrolling after a save (58ef958) and the option rows that picked the first option on any click (fixed in f0ef533). There is also no stored evidence that anything was tested. Features 04–07 add approvals, proposals, timed emails and a bulk import, and each will be riskier than the last. Today Sankar can't tell whether a change is safe to merge without reading the code.

## Proposed outcome
A change can't reach `main` without the whole suite running on it. Sankar sees the result as a green tick and a plain summary on the pull request.
- **One command per check:** lint (oxlint; ESLint's TypeScript support doesn't work with TypeScript 7), typecheck, unit (Vitest), DB (the existing `tests/run.sh`, plus a wrapper that writes a JUnit report), e2e (Playwright) and build.
- **E2E tests** for the 5 must-not-break flows and the 2 bug reproductions. In CI they run against a throwaway Supabase built from the migration files.
- **A read-only smoke suite**, written now and run against hosted targets in 00b.
- **PR CI** (`ci.yml`) with the docs-only skip. Results are kept 30 days and each run shows a summary.
- **A regression workflow** (`regression.yml`) with manual dispatch only, and one passing manual run against dev with its evidence artifact.
- **The release kit:** `sdlc/releases/README.md` with the record template.
- **Agent setup:** the seven role agents, the Opus 5.5 pin in `.claude/settings.json`, `REVIEW.md`, and the production-gate hook with a test.
- **README:** the "Releasing a change" section is corrected. Today it says merging to `main` deploys production.

## Users & systems affected
- **Sankar:** merges pull requests, reads the run summaries, and adds the GitHub secrets.
- **The Claude role agents.**
- **Systems:** GitHub Actions (new), `web/package.json` and lint/test config, `tests/**`, new `web/e2e/**`, `.claude/**`, and `supabase/config.toml` (auth settings for the throwaway Supabase only; the hosted projects keep their dashboard settings).
- **Not affected:** staff and landlords. The hosted dev project gets only fixture data, written by manual `regression.yml` runs: the e2e fixture users and their invites; one e2e super-admin email added to `bootstrap_super_admins` (dev only, never staging or prod); e2e leads, closed as Lost; cancelled far-future price versions; and the audit rows these create. Nothing else on dev is edited or deleted, except resetting the e2e fixtures themselves.

## Success metrics (checked before 00a closes)
1. Every code PR runs all six checks in GitHub Actions in 10 minutes or less (median of the last 3 runs) and uploads JUnit and Playwright results kept for 30 days.
2. A docs-only PR passes the "what changed" job and skips the suites. A code PR on the same branch runs them. Both runs are linked as evidence.
3. There is at least one e2e test for each of the 5 must-not-break flows, plus tests that reproduce the scroll-lock and option-row bugs. All are green on the PR.
4. ~~One manual `regression.yml` run against dev passes and produces a `regression-evidence-dev` artifact with a Passed/Failed/Skipped table.~~ **Moved to 00b (owner decision a, 2026-12-05).** The first dev run (https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/47472725995) stopped at its first read because `service_role` on dev has no SELECT on `staff_users`; fixing the grants needs a migration, which 00a forbids (AC-12). Nothing on dev was written. 00a still delivers the dispatchable `regression.yml`, its guard, before/after hash and run-scope teardown; 00b does the grants fix and the first green dev run with its `regression-evidence-dev` artifact.
5. A test shows the production-gate hook refusing `git push origin main`, `vercel --prod` and a prod `supabase db push`, and allowing a feature-branch push.
6. All 191 existing DB checks pass in CI, and every migration still runs twice without error.
7. Zero user-facing change: no migration is added or edited, and no screen or copy changes.

## Constraints
- Claude's workspace has no Docker and can't reach Supabase, so the throwaway Supabase and the dev run work only in GitHub Actions. Sankar adds the secrets and restores dev if the free project has paused.
- Free plans only. The stack stays as it is (Vite, React, TypeScript), and the new tools fit it: oxlint, Vitest and Playwright. ESLint was the first choice, but typescript-eslint refuses TypeScript 7.0.2 (checked 2026-12-02).
- Fixtures use made-up names and `@example.test` emails only. No Aadhaar, PAN, GSTIN, CIN or bank details. The smoke suite writes nothing.
- A failing DB check stops `tests/run.sh` at the first failure (`_t` raises an exception; evidence: `tests/foundation.sql` line 6). The JUnit wrapper must report this honestly and must not weaken any check.
- **Size: about 2 weeks, at the upper edge (inference).** The riskiest part is e2e sign-in with an email code and an authenticator on the throwaway Supabase, together with the 10-minute target. If it slips, the plan should put the role agents, hook and release kit first, because they are small and well understood.

## Behaviour that must not change
- Two-step sign-in (email code, then authenticator), the 10-minute fresh-code check and the 60-minute idle sign-out.
- Super-admin team management and the append-only audit log.
- Versioned prices and billing models, never overwritten.
- Lead rules: an owner and follow-up date on every open lead, the duplicate check, and append-only history.
- Landlords never see leads, settings or KYC.
- No user-facing change at all, and no new or edited migration. If a test-only database helper turns out to be unavoidable, it comes back as a question, not a migration.

## Out of scope
- New product features and any schema change.
- Prod Supabase and its domains (to be done before the R1a release), and the PRD 14.1 foundation gate.
- Refactors or upgrades of existing code, and branch protection (not available on the free plan).
- Everything listed under 00b below.

## After 00a: 00b (separate feature, straight after 00a, alone, before 04)
- The staging Supabase project.
- The nightly schedule with the three hosted checks: migration parity; speed with 2,000 leads (customers arrive in R1b); and hosted-only settings, including RLS with real tokens. These use the dev and staging service keys the owner approved.
- The prod-smoke target, nightly failure emails, and Sentry (free plan, dev and staging now, prod later, personal data stripped).
- **Decided (2026-12-02): Vercel.** One project in Sankar's existing Vercel Pro account. Preview deployments are staging and point at the staging Supabase project. Production serves cc.pulsebay.in and onboard.pulsebay.in and is promoted only after the release gate. The staging Supabase project goes in the free Gmail account that holds dev, which fills its limit of 2 active projects. The nightly runs keep both projects from pausing.

## Open questions
None for 00a. Decided 2026-12-02 by Sankar: the dev service key, dev URL and anon key are stored as GitHub Actions secrets in 00a, used only by the regression workflow against dev's made-up data. The prod key is never stored.
