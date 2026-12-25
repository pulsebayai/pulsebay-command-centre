# Plan: Staff action list (06a)
Spec: ./spec.md · Status: approved (project coordinator, 2026-12-24); functional choices F1 to F7 approved by Sankar, 2026-12-24 · Date: 2026-12-24
Branch: `claude/project-thread-mpons9` (this thread's branch; the roadmap's `feat/06-action-list-scheduler` was never pushed). Locks: schema (held). Architecture: not held.

**Working method.** No role agents (Sankar, 2026-12-24): one session does the work. Each step has a `test:` commit whose new tests fail for the stated reason, then a `build:` commit that touches no test path. The database steps (1, 2) also get a recorded red run and a separate security pass, as `CLAUDE.md` requires for migrations and grants.

## Files that change
| Path | New/mod | Why | Step |
|---|---|---|---|
| `supabase/migrations/<date>000011_action_list.sql` | new | FR-1 | 1, 2 |
| `tests/action-list.sql` | new | DB checks | 1, 2 |
| `tests/run.sh`, `tests/rls.sql`, `tests/grants.sql` | mod | run it; C6; new grants | 1 |
| `web/src/staff/actions/data.ts` | new | FR-2 | 3 |
| `web/src/staff/actions/ActionList.tsx`, `OverdueByOwner.tsx`, `FirstContact.tsx` | new | FR-3 | 3, 5 |
| `web/src/staff/actions/*.test.tsx` | new | tests | 3, 5 |
| `web/src/staff/pages/Home.tsx` | mod | cards, error state | 3, 5 |
| `web/src/staff/Layout.tsx` | mod | count | 4 |
| `web/src/staff/settings/data.ts` | mod | T5 | 3 |
| `web/src/staff/settings/Followups.tsx` | mod | FR-4 | 4 |
| `web/src/staff/settings/Followups.test.tsx` | new | characterization | 4 |
| `web/src/staff/leads/LeadDetail.tsx` | mod | AC-17 | 6 |
| `Home.test.tsx`, `Layout.test.tsx`, `LeadDetail.test.tsx` | mod | C1–C4; new cases | 3–6 |
| `web/e2e/specs/action-list.spec.ts` | new | e2e | 7 |
| `web/e2e/specs/leads-flag.spec.ts` | mod | C5 | 3 |
| `sdlc/features/06-action-list-scheduler/**` | new | documents, evidence | all |

**Overlap.** 05b (PR #24) changes `Home.tsx`, `Home.test.tsx` and `LeadDetail.tsx`. 00c (PR #19) shares none of the files above. So the order is PR #19, PR #24, then step 0.

## Migrations
One: `<date>000011_action_list.sql`, from `migration.draft.sql`. The date is set when step 1 starts. It is not pushed to dev before the review in step 8.

## Steps
"Proof" always includes lint and typecheck with 0 errors.

- [x] **0. Go-ahead.** Coordinator approved intent, spec, plan, T1–T5 and C1–C6 (2026-12-24), on condition of F1–F7. Sankar approved F1–F7 (2026-12-24). The coordinator says to start. PR #19 and PR #24 are merged; merge `main` into this branch and run every command in `CLAUDE.md` for a baseline.
- [x] **1. The list in the database (AC-1 to AC-11, AC-20).** Write `tests/action-list.sql` first. Red: `relation "action_items" does not exist`. Then copy the draft migration's views and `add_working_days`. Proof: `npm run test:db`, at least 897 plus the new checks, every migration twice.
- [x] **2. The two functions (AC-11, AC-16's figures, AC-17's refusals).** Red: `function set_lead_check_back does not exist`. The first-contact figures are checked against a hand-worked set of eight leads. Proof: as step 1.
- [x] **3. The action list card (AC-12, AC-13, AC-18).** Hooks, card, `useAction`, "Your leads" error state, C1–C5. Red: no "Action list" heading. Proof: `npx vitest run src/staff/actions src/staff/pages`.
- [x] **4. Menu count and Settings texts (AC-14, FR-4).** Write the `Followups` characterization test before touching it. Red: no pill; old texts. Proof: `npx vitest run src/staff/Layout.test.tsx src/staff/settings`; every existing Layout case passes unedited.
- [x] **5. Super admins' cards (AC-15, AC-16).** Red: no "Overdue by owner" heading. Proof: `npx vitest run src/staff/actions src/staff/pages`.
- [x] **6. Change check-back (AC-17).** Red: no "Change check-back" button. Proof: `npx vitest run src/staff/leads`.
- [x] **7. e2e and full suite (AC-19).** Four tests, then every command in `CLAUDE.md`. e2e runs in CI if no local stack can start.
- [x] **8. Review and PR.** The three passes in `REVIEW.md`, with a security pass on the migration; fixes test first. Open the PR with the AC → test → result table. CI green, under 10 minutes or explained.
- [x] **9. Dev proof.** Dispatching the regression alone isn't enough: dev needs the migration first (see "Getting the migration onto dev"). Then dispatch, and copy both run summaries to `evidence/`.
- [x] **10. Merge and close.** Sankar's explicit OK to merge. After the first green dev run from `main`: a docs PR with the roadmap (06a shipped, schema lock free) and the spec's architecture changes. Tell the coordinator that 06b can start.

## Getting the migration onto dev (before step 9)
This workspace has no Supabase login, and Sankar no longer uses the Ubuntu machine that did. The coordinator agreed (2026-12-24) to a manually started, dev-only GitHub Actions job, in its own PR after PR #19. It must be merged to `main` before it can be started. Built 2026-12-24: `.github/workflows/migrate-dev.yml` and `scripts/push-dev-migrations.mjs`; set-up steps in `README.md`, "Applying migrations to dev from GitHub".

**No existing secret will do** (names checked in the workflows on `main` and in PR #19; GitHub's own list of saved secrets can't be read from here):
| Secret | Why not |
|---|---|
| `DEV_PARITY_DB_URL` | the `parity_reader` login: read-only, and may read only the migration history |
| `DEV_SUPABASE_SERVICE_ROLE_KEY`, `DEV_SUPABASE_ANON_KEY`, `DEV_SUPABASE_URL` | the web API: can't create views or functions |

**One new repository secret: `DEV_MIGRATIONS_DB_URL`.** It holds dev's Session pooler connection address with the `postgres` user and its password, because migrations must run as `postgres`. It can change anything in the dev database, which holds made-up data only. The job refuses any address that isn't dev's project ref, and never prints it.

## Risks
| Risk | Mitigation |
|---|---|
| A clearing rule hides work that is still due (most serious) | near-miss case per rule; AC-9 compares with the existing views on every run |
| The Home merge with 05b goes wrong | build only after PR #24 merges; its tests stay unedited |
| Date-dependent tests fail on some weekdays | dates relative to `today_ist()`; Sundays and holidays set by the test |
| The view slows down as leads grow | plan check in the DB suite; nightly Home speed row |
| Existing tests break beyond C1–C6 | stop and ask the coordinator; never edit them |

**Riskiest steps:** 1 (the rules) and 9 (the dev push).

**Rollback:** revert the merge commit. The views may stay on dev, unused.

## Estimate
**[Guess]** Within the roadmap's 2 weeks. The database rules are already drafted and tried, which was the largest unknown.

## Proof of done
Every AC maps to a passing test in the spec's table; the full regression suite is green in CI and on dev; no existing test changed except C1–C6.

## Deviations from plan
- The dev migration job's PR also carries these approved documents: work is pushed only to this feature's branch, so they share one PR. The branch restarts from `main` after it merges.
- C7, approved by the coordinator during the build: the staff menu check in `leads-flag.spec.ts` compares accessible names, because Home now carries a number. Same order and count. Reason in the spec.
- `OverdueByOwner` and `FirstContact` share one test file, `SuperCards.test.tsx`; made-up rows are in `web/src/fixtures/actions.ts`, and `fixtures/postgrest.ts` gained two filters.
- C8, approved by the coordinator after 06a shipped (2026-12-24): the staging-only read rule (`csp/read-rule.ts`) also allows exactly `POST /rest/v1/rpc/first_contact_by_location`, which a super admin's Home calls. The function is `stable`, so Postgres refuses a write in it.

## Session log
### 2026-12-24
- Done: read the SDLC skill, PRD v1.2, the technical design, 04's and 05's hand-offs, PR #24's documents and Home diff, and the code. Wrote intent, spec, plan and the draft migration.
- Checked on a scratch Postgres 16, not on any hosted project: the draft runs twice; all migrations plus the draft re-run cleanly; the seven existing DB check files pass with it applied (the two race scripts and the parity manifest weren't run); no duplicate keys; no mismatch with `lead_overview`, proposal statuses or `working_days_between` on the suite's data plus 2,000 made-up leads.
- No application code or migration written.
- Decisions proposed: T1–T5 (coordinator), F1–F7 (Sankar).
- Flag for architecture.md: the spec's "Proposed architecture changes".
- The coordinator (not Sankar) approved T1–T5, C1–C6 and the plan, on condition of F1–F7, and asked for F4 to be made consistent. F4 now says that only the close-or-extend row goes while a request waits; AC-4, AC-4a, AC-6 and the near-miss check follow. The SQL already did this, so only a comment changed. Tried on the scratch database: the lead kept its first-contact row and lost only close-or-extend.
- Sankar approved F1–F7 as recommended (decision card, 08:32 UTC).
- Next step: PR #19 and PR #24 merge; the coordinator says to start.
- The dev-only migration job (after PR #19 merged): tests first, then `migrate-dev.yml` and its script. Preview is the default; `apply` pushes and then checks. For architecture.md at close-out (the lock isn't 06a's): migrations may reach dev through this job as well as by `supabase db push --remote`, and a second workflow now reads one secret, `DEV_MIGRATIONS_DB_URL`.
- Steps 1 to 7 built, tests first, after PR #24 merged. Local results: DB 990 passed, 0 failed (72 of them new; migrations twice, both race scripts, parity manifest); hook and tool tests 977 passed; lint, typecheck and build clean. Unit: 871 of 872 in the full run; the other, a new test, timed out under load and passes in its file's re-run (24 of 24) after a cheaper lookup, same assertions.
- Local e2e: 588 passed, the four new journeys among them. Two guard tests failed only because this machine's browser folder didn't match the pinned version; both pass with that set right. `team.spec.ts` step 1 failed when the `admin` function returned an error, so its 5 later steps didn't run. This branch doesn't change that function; cause found: the function's container couldn't download `@supabase/supabase-js` because it doesn't trust this cloud workspace's network certificate. With the certificate mounted at `/etc/ssl/certs/ca-certificates.crt` it starts and answers 401 "Sign in first." as it should. So it is the workspace, not the code. The PR's own e2e run must still show it green.
- Review, three passes with a security pass on the migration, done by the thread itself, not a separate reviewer: views are `security_invoker`, nothing granted to `anon` or `service_role`, both functions check permission first. No Important finding. One Nit fixed: "Try again" under "Your leads" is 44 px on phones.
- Merging: Sankar chose "PR 26 and later ones" (card, 2026-12-24 09:21 UTC): once all checks pass and the review is clean, Claude merges. Production and functional choices still go to him.
- Next step: merge PR #26, restart the branch from `main`, open the action list's PR (step 8), then the dev push (step 9), which needs the `DEV_MIGRATIONS_DB_URL` secret.
- Steps 8 and 9 (2026-12-24): PR #28 opened and green. Sankar added the `DEV_MIGRATIONS_DB_URL` secret (15:31 UTC). The dev push was announced in the project thread, previewed (only 06a's file was waiting), applied and checked. Dev regression on the branch green: 608 passed, 11 of 11 hosted rows. `evidence/D-branch-51615898520-summary.md`.
- Speed on dev in that run: Home 2,248 ms and the leads list 2,434 ms (medians, limit 3,000). Earlier the same day Home measured 1,406 and 1,790 ms, and 2,290 ms in 05b's CP2 run, so the action list's own cost can't be told apart from the usual spread yet. Watch the nightly rows.
- Step 10: PR #28 merged at 602256887f4a48dc8e55401f4448808956edd470 under Sankar's standing merge OK. Dev regression from `main` started (run 51618538794); green releases the schema lock.
- Next step: record that run, update the roadmap, and apply the spec's architecture changes once 00c's PR #25 has released the architecture lock.
- Dev regression from `main` (run 51618538794): 607 passed, 1 failed, "Speed: leads list under 3 s" at 4,550 ms (6,679 / 4,550 / 3,655). `evidence/D-main-51618538794-attempt-1-summary.md`. The schema lock stays with 06a.
- What the investigation found:
  - In 36 earlier dev and staging runs from 2026-12-09 (after the RLS fix) to 2026-12-24, the median stayed between 1,554 and 2,784 ms. It went over 3,000 ms only twice, both on 2026-12-24: in 05b's run at 09:09 UTC (3,987 ms, before 06a) and in this one. So 06a isn't needed for it to happen.
  - In both, "RLS with real tokens" a few seconds earlier was slow too (5.6 and 9.4 s; usually about 3), so dev as a whole was slow at that moment, not one query. [Guess] The free project's small server running out of burst CPU after several runs in one day; its CPU graph is only in the Supabase dashboard. Against it: slow RLS checks of 5.3 s on 2026-12-09 and 2026-12-24 00:36 UTC went with a normal leads list.
  - 06a does add load. The Home count reads `action_summary` on every page, next to the list's three pages. On a scratch Postgres 16 with 2,442 leads it costs as much as one of those pages (about 30 ms); with one CPU the list's last page came about a third later (133 to 139 ms without it, 178 to 181 ms with it).
- Fix, test first: the count is read only after the page's own data has loaded (`usePageLoaded`; spec AC-14). It removes 06a's share. It doesn't fix a slow dev server, so the row can still fail; the test and its limit are unchanged.
- Next step: PR, merge when green, then dev from `main` again on the new commit.
- PR #32 merged at c02a6c6993831fd82e8767bc9717bf8a693cc02e. Dev regression from `main` on it (run 51624173303) is green: 608 passed, 11 of 11 hosted rows. `evidence/D-main-51624173303-summary.md`. This releases the schema lock.
- Open: the leads list passed at 2,871 ms (2,932 / 2,871 / 1,963), close to the limit, on the seventh dev run of the day. PR #32 took away 06a's share, but dev's own slowness isn't explained. If the nightly fails on this row, look at dev's CPU graph in Supabase first (Sankar has access), then at reading fewer leads per page load (architecture.md, "`lead_overview` sorts every lead").
- Open: the spec's architecture changes wait for the architecture lock, which 00c holds until its PR #25 merges. They go in a small docs PR after that.
- Open: staging needs this migration before its next scheduled run (Sunday 27 December, 03:00 IST). Only Sankar can start Update staging; asked 2026-12-24.
- Handoff to 06b: the schema lock is free. Secondary counts load after the page's own data through `usePageLoaded()`.
- Staging has the migration (Sankar ran Update staging, run 51631231927). Staging regression 51632278372 on `main` 912f85e: 623 passed, 2 failed, 11 of 11 hosted rows. Both failures are in `csp/csp.spec.ts` (the self-check and "super: / (Home)"): the read-only watcher flagged 06a's `first_contact_by_location` call. No security-header event. The `csp` project runs only on staging, so neither the PR checks nor the dev runs could show it.
- Fix (C8), guard case first: the exact line is allowed, and a longer name, a query string and PUT stay flagged. Lesson: a new RPC that a page calls on load needs its line in `read-rule.ts` in the same PR.
- Next step: merge, then one staging run on `main`.
- PR #35 merged at f2a5798b6a1e5b5db8e05b7531397b9c6caeba2f. Staging regression from `main` on it (run 51637383826) is green: 629 passed, 11 of 11 hosted rows, leads list 1,740 ms, Home 1,442 ms. `evidence/S-main-51637383826-summary.md`; the failed run before it: `evidence/S-main-51632278372-attempt-1-summary.md`.
- Next step: the architecture changes, once 00c's PR #25 merges.

### 2026-12-25
- The scheduled dev run on f2a5798 is green (run 51694285822; summary in 00c's `evidence/`): leads list 2,181 ms, Home 2,204 ms.
- PR #25 merged and freed the architecture lock. The spec's architecture changes are in `architecture.md`, plus three notes from the build: the Migrate dev route, the unreliable leads list speed row on dev, and the staging-only read rule.
- 06a has no open work. Next: 06b.
