# Plan: Move to Supabase's new keys (08)
Spec: ./spec.md · Status: approved by the project coordinator, 2026-12-27 · Branch: `claude/project-thread-ell39k`
Locks: architecture lock for step 9 only. No schema lock.

## Files that change
| Path | New/mod | Why |
|---|---|---|
| `web/src/shared/supabase.ts`, `web/vite.config.ts`, `web/.env.example` | mod | FR-1, FR-2 |
| `supabase/functions/admin/index.ts` | mod | FR-3 |
| `supabase/functions/admin/handle.ts` | new | FR-3 |
| `supabase/config.toml` | mod | FR-4 |
| `.github/workflows/regression.yml`, `.github/workflows/ci.yml`, `scripts/local-e2e.sh` | mod | FR-5 |
| `README.md`, `sdlc/releases/README.md` | mod | FR-6 |
| `web/src/shared/supabase-key.test.ts`, `tests/tools/admin-handle.test.mjs`, `tests/tools/build-key-guard.test.mjs`, `tests/tools/new-key-names.test.mjs`, `web/e2e/specs/admin-access.spec.ts` | new | AC-1 to AC-6 |
| `web/e2e/helpers/env.ts`, `web/e2e/playwright.config.ts` | mod | comments only (T6) |
| `tests/hooks/repo-config.test.mjs`, `tests/hooks/fixtures/regression-fr1.yml`, `tests/tools/mailer-send.test.mjs`, `tests/tools/local-e2e.test.mjs` | mod | C1 to C3 |
| `sdlc/features/08-supabase-new-keys/**` | new | documents, evidence |

`sdlc/releases/README.md` is also on the list of the thread "Prepare the first release" (its A11). Only the key names change here.

## Migrations
None.

## Steps
- [x] 1. `admin`: tests of today's answers (AC-4), then `handle.ts` with no change in behaviour. Proof: `npm run test:hooks`.
- [x] 2. `admin`: failing tests for AC-2 and AC-3 and C2, then the code and `config.toml`. Sign-in code, so each new test is confirmed to fail for its stated reason.
- [x] 3. App and build guard: failing tests for AC-1 and AC-5, then the code. Proof: `npm test`, `npm run test:hooks`.
- [x] 4. Workflows and local script: C1, C3 and the "no old names" check, then the changes. Proof: `npm run test:hooks`, a full local browser run.
- [x] 5. Documents (FR-6), full local loop, pull request, green CI.
- [x] 6. **After the owner's sitting 1:** deploy the functions to dev (Deploy dev functions), full dev regression from the branch, copy its summary. Review in three passes, bring main in, tell the coordinator, merge.
- [x] 7. **After Update staging:** full staging regression, then the rehearsal of the live check (`smoke_only`).
- [x] 8. **After the owner's sitting 2:** dev and staging regressions again, with the old keys off.
- [x] 9. Close-out documents: evidence, roadmap, architecture.md, project memory. Tell "Prepare the first release" that A9 is done.

Steps 1 to 5 need nothing from the owner.

## The owner's steps
In `owner-steps.md`: sitting 1 (five values), Update staging, sitting 2 (switch off). Production's changed steps are there too.

**Update staging and 06c:** this merge adds no migration, so the list still shows 06c's one migration and the same two functions. If the owner hasn't run it by then, one run does both. If they have, it is one more run. Staging works in between, because the old keys are still on.

## Risks
Riskiest is step 2, because `admin` creates logins and resets authenticators; hence step 1 first. Next is step 8, the first time anything runs without the old keys.
**Rollback:** old keys on again (owner), or revert the merge and redeploy `admin`.

## Proof of done
AC-1 to AC-6: tests in the spec's table, in the regression suite from now on. AC-7: four run summaries in `evidence/`, two per environment. No existing test removed.

## Deviations from plan
- C1 is 14 lines of `repo-config.test.mjs`, not 11: the staging guards build's dummy setting took the new name too, so that no workflow keeps an old one.
- `web/e2e/specs/admin-access.spec.ts` was added for the coordinator's condition on T3: the same refusals against the running function, on every pull request, dev and staging.
- `admin` now also answers 500, without using the secret key, if the database accepts a call but gives no email, and 400 for an empty JSON body (`null`), which was a 500.

## Session log
**2026-12-27, documents.** Supabase's guides read; what they leave open is in the intent. The new keys tried on a throwaway local stack (results in the spec); nothing hosted touched and no code changed. Handoff: waits for the coordinator's approval of T1 to T8 and C1 to C3.

**2026-12-27, approval.** The coordinator approved the intent, spec and plan with T1 to T8 and C1 to C3, on two conditions: a security review of `admin` of its own before the merge, with an expired token and a signed-in staff member among AC-3's cases, each making no call with the secret key; and no other dev run in progress when dev is used.

**2026-12-27, steps 1 to 5.**
- Step 1: 8 cases on today's answers, red with "supabase/functions/admin/handle.ts does not exist", then green with the logic moved and no answer changed.
- Step 2, red for the stated reasons: an expired, forged or nonsense token and a key in place of a sign-in got 403 with technical text ("JWT expired", "No suitable key or wrong key type", "Expected 3 parts in JWT; got 1", "permission denied for function check_invite_for_account") where 401 is expected (8 cases); an accepted call without an email made a login with `email: null`; "handle.ts has no apiKeys()" (2); `index.ts` and `config.toml` still as before (2). Green from the start, as today's code already did it: no sign-in, signed-in staff, and a super admin without a fresh code.
- Step 3, red: the app sent the old key or none (3 cases); "the build passed" (6).
- Step 4, red: 9 cases on the old names.
- Two mistakes in my new tests, corrected: an unset key was given as empty text, which has always made the library throw; and the key guard's builds clashed with `build-target.test.mjs`, because the `vite` command allows one build at a time.
- Green locally: lint, typecheck, unit 1,023, database 1,221, build. Hooks and tools: 1,305 passed and 5 failed from that clash; those two files then passed, 17 of 17, twice.
- Local browser run (`e2e`, `smoke`) with this branch's `admin`, the library bundled because the container can't download it: 115 passed, 1 skipped (the header check that needs Vercel), 0 failed. `admin-access.spec.ts` 4 of 4.
- By hand on that stack: a genuine but expired token gets 401, and a genuine one of somebody who isn't a super admin 403, for both actions.

**2026-12-27, security review of `admin` by itself (condition 1).** Read against REVIEW.md, for someone who can now reach the code without Supabase's check. No Important finding.
- *Can the secret key be used before the caller is accepted?* No. Its client is made in two places, both after `refusal()`; 12 cases, plus no sign-in, a database that is down and an answer without an email, each show that not even the client is made.
- *Who decides?* The database, with the caller's own token: signature and expiry by the Data API, then super admin, active, two-step and a fresh code by `check_invite_for_account` and `check_authenticator_reset`. The same check as before; only the outer copy of the signature check is gone.
- *Can the publishable key or the secret key stand in for a sign-in?* The first is refused by the database's grants. The second belongs to nobody, so it isn't a super admin; whoever holds it already has more power than this function gives.
- *Is the person checked the person changed?* Yes. The email comes from the database, and the user id that is checked is the one that is used.
- *What does a stranger learn?* "Sign in first." or "Your session expired." The technical texts no longer reach the caller.
- *Accepted:* a stranger's calls now cost a function run and one database call each. The Data API is already open to the same calls.

**Bugs and compliance passes, whole diff:** one finding, fixed: the clash between the two build tests (above). No migration, no lock used, every file in the plan or under "Deviations".

**Handoff:** pull request open. Step 6 waits for the owner's part 1. No dev or staging run may start from this branch before that: the new secrets don't exist yet.

**2026-12-27, CI and main.** Run on `7f26a87`: all checks green, browser tests 636 passed, 1 skipped, `admin-access.spec.ts` included. Main (PR 48) brought in; one conflict, in `sdlc/releases/README.md`: its text kept, with the new key name.

**2026-12-28, step 6.** The owner added the four secrets and the Vercel Preview setting (saved as Config: Vercel warns about the public prefix, and this value is public by design). With no other run in progress, `admin` and `mailer` were deployed to dev from the branch (run 52234754975). Dev regression from the branch at `bb65757`: 651 passed, 1 skipped (needs Vercel's headers), 14 of 14 hosted rows (run 52234848070, `evidence/D-branch-52234848070-summary.md`). CI green on the same commit, no open review comment, main already in. Coordinator told, then PR 49 merged (`81040e0`).

**Handoff:** step 7 waits for the owner's "Update staging", one run for 06c and 08. The list should show one migration and two functions. Then a full staging regression from `main` and the `smoke_only` rehearsal. The old keys stay on until both are green.

**2026-12-28, step 7.** The owner ran Update staging (52237541074, list first in 52237305087): 06c's migration applied, `admin` and `mailer` deployed, "Staging has every migration and function in this commit". Full staging regression from `main` at `81040e0`: 668 passed, 14 of 14 hosted rows (run 52237935207). Rehearsal of the live check: 9 passed, 1 skipped, 0 rows created or removed in 10 tables (run 52238062044). Summaries in `evidence/`. Both runs also prove 06c on staging.

**Handoff:** step 8 waits for the owner to switch the old keys off on dev and staging (owner-steps, part 3). Then both regressions from `main` again.

**2026-12-28, step 8 begun.** The owner switched the old keys off on dev at about 12:53 IST. The first dev regression after that, PR 52's from its branch at `08a801d` (which has PR 49), started at 13:00 IST: 651 passed, 1 skipped, 14 of 14 hosted rows, no key or 401 error (run 52248373031, `evidence/D-branch-52248373031-old-keys-off-summary.md`). Staging's old keys are still on. Order agreed with the coordinator: PR 54 on dev and merged, one Update staging for PR 52 and PR 54, the bounce test, staging's old keys off, then both full regressions from `main`.

**2026-12-28, step 8, dev.** Full dev regression from `main` at `1bbd3d6` (PRs 52, 54 and 58 in), old keys off: 652 passed, 1 skipped, 14 of 14 hosted rows (run 52263902809, `evidence/D-main-52263902809-old-keys-off-summary.md`). The leads list passed on its median (2,601 ms), but its first load took 5,279 ms: dev's known slow moments, worth watching. Staging waits for Update staging, the bounce test and its old keys off.

**2026-12-28, step 8, staging: failed.** The owner updated staging for PRs 52, 54 and 58 (run 52277935302), finished the bounce test and switched staging's old keys off. The full regression from `main` at `33dbd17` then failed (run 52279128423, `evidence/S-main-52279128423-failed-summary.md`): the email code was accepted, but the app stayed on "Checking your account…" for all three fixture users, so nothing after it ran.
- **Cause, confirmed:** Vercel's build carries the old `anon` key, not the publishable one. `VITE_SUPABASE_PUBLISHABLE_KEY` doesn't reach the build, and the app falls back to the old setting without a word. Step 7's green staging run therefore proved the new keys for the functions and the tests, not for the deployed app.
- **New check, test first:** smoke test 6 reads the app's own scripts and passes only with a publishable key and no old one. Green on a local new-key build, red on a local old-key build, and red on the Preview for the stated reason (run 52282656078, read only). It also runs in prod smoke.
- **Waits for the owner:** the Vercel setting. Then a new Preview, smoke on it, merge, and the full staging regression again.

**2026-12-28, the Vercel setting.** The owner found it: `VITE_SUPABASE_PUBLISHABLE_KEY` was ticked for Production, not Preview, and has corrected it. A setting reaches only new builds, so this commit's Preview is the first with it.

**2026-12-28, staging with the new Vercel setting.** Smoke on the new Preview at `1e876bf`: 10 passed, test 6 included, 0 rows changed (run 52296936468). Full regression on it, old keys off: 669 passed, 1 failed, 14 of 14 hosted rows (run 52297202437). Sign-in and everything that uses a key pass.
- **The one failure isn't about keys.** `emails.spec.ts` expected staff to read no email records. That was 06b's rule; 06c's AC-25 lets staff read those of proposal emails (policy `email_outbox_proposals_read`, checked exactly in `tests/rls.sql`). The day's bounce tests left the first such records on staging, and records are never deleted.
- **C4 (existing test changed; approved by the project coordinator, 2026-12-28, under Sankar's authority of 2026-12-24 for technical and test decisions):** the check becomes "staff read proposal records only". Nothing else in the test changes but its name. On dev and staging it first checks, as a super admin, that records of another kind exist (the coordinator's condition), so it can't pass on an empty table. `tests/rls.sql` keeps the exact rule.

**2026-12-28, step 8 done.** Full staging regression from the branch at `3fcdffa`, old keys off: 670 passed, none skipped, 14 of 14 hosted rows, smoke test 6 and C4 included (run 52299947745, `evidence/S-branch-52299947745-old-keys-off-summary.md`). The run before it, on `728919a`, was green too (52299779152). CI green on the same commit, no open comment, then PR 68 merged (`5fbf2ce`). Its code is the same as the branch's.

**Step 9, close-out.** Roadmap, and architecture.md with the architecture lock (taken and released here): the old-keys debt row is closed, one decision row for T1 to T4, and the fallbacks (T7) are on 1b's list.

**What to remember**
- A Vercel setting has an environment tick (Production, Preview) and reaches only new builds. Production needs its own publishable key there, ticked for Production only.
- A fallback hides a missing setting while the old value still works. Only switching the old keys off, or reading the deployed app, shows it.
- Optional for the owner: delete the four old GitHub secrets and Vercel's `VITE_SUPABASE_ANON_KEY`.
