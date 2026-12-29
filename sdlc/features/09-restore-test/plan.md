# Plan: Database restore test (09, steps S1 and S2)
Spec: ./spec.md · Status: approved by the project coordinator, 2026-12-25 · Branch: `claude/project-thread-18nwv0`
Locks: none needed. No migration. Files changed by PR 41 (06c) are avoided, so the steps live in the runbook and not in `README.md`.

## Files that change
| Path | New/mod | Why |
|---|---|---|
| `scripts/restore-test.mjs` | new | the command, the drill project's ref |
| `scripts/restore-test/{target,steps}.mjs` | new | target check; prepare, damage, verify |
| `scripts/restore-test/{snapshot,made-up-data,damage}.sql` | new | SQL they run |
| `.github/workflows/restore-test.yml` | new | the workflow |
| `.github/workflows/ci.yml` | mod | the rehearsal, in the `db` job |
| `tests/tools/restore-test.test.mjs` | new | AC-1, AC-6 |
| `tests/restore/rehearsal.mjs` | new | AC-2 to AC-5, on a throwaway local Postgres |
| `tests/tools/push-dev-migrations.test.mjs`, `REVIEW.md` | mod | the lists of workflows that may read a secret |
| `sdlc/releases/restore-runbook.md` | new | owner's steps and the restore runbook |
| `sdlc/features/09-restore-test/**` | new | documents |

## Steps
- [x] 1. Failing tests: target check, workflow, rehearsal.
- [x] 2. Scripts and SQL until they pass.
- [x] 3. Workflow, CI step, `REVIEW.md`, runbook.
- [x] 4. Full local loop, review in three passes, PR, merge when green.
- [x] 5. Documents PR: roadmap item 09, architecture notes, G1 and G3 for 1b.

S3 to S5 of the intent are not part of this plan.

## Rollback
Revert the merge. Nothing else depends on it.

## Deviations from plan
- FR-2's rule for views and constraints was added after the first rehearsal (session log).

## Session log

**2026-12-25 — steps 1 to 3.**
- Red, before any code: `tests/tools/restore-test.test.mjs` 32 of 32 failed ("scripts/restore-test/target.mjs does not exist" 25, "scripts/restore-test.mjs does not exist" 4, "restore-test.yml does not exist" 2, and one that reads the missing script); `tests/restore/rehearsal.test.mjs` failed to load (`Cannot find module …/restore-test/steps.mjs`); the list of workflows that may read secrets failed on `restore-test.yml`.
- First rehearsal: D3 failed on `view action_items` and `constraint proposal_version_amounts`. Compared the texts before and after: a dump and restore drops spare brackets and names unnamed columns in a union; a second round changes nothing more. The comparison ignores exactly that. The test was right to fail and wasn't changed; a case for a really changed view and constraint was added.
- D4 first failed for two mistakes of mine: the new lead was looked up in the statement that made it, and a sequence behind stopped the check with an error in place of a failed row. Both fixed in the code.
- Green: rehearsal 27 of 27 in about 17 s, also with 06c's migration (PR 41) added; hooks and tools 1,255; DB 1,096; unit tests, lint, typecheck and build pass. e2e runs in CI (no local stack here).
- Not shown yet: anything on Supabase itself. That is S3, which waits for the coordinator.

**2026-12-25 — step 4, review of PR 42 against `REVIEW.md`.**
- Bugs: one Important finding. D5 counted only pg_net's queue, which empties as calls are sent, so a call that had gone would have passed. Red: the new case gave `'' !== 'D5'`. Fixed: the answers pg_net keeps are counted too.
- Security: none open. The address is checked before `psql` or the CLI starts, the password reaches `psql` through its environment, and inputs reach the shell as quoted variables. Until production's address is in `web/vercel.json`, production is protected by the fixed `DRILL_REF` and by `prepare` refusing a project that isn't empty.
- Compliance: none. No migration and no file of PR 41. Two existing files outside `sdlc/` changed besides `ci.yml`: the list of workflows that may read a secret, in the test and in `REVIEW.md`, both in the plan.
- First CI run (51839025732): the `db` job failed in the rehearsal, not in the restore test's own code. The runner's `pg_dump` is version 18 and its database 16, and `pg_restore` stopped at `unrecognized configuration parameter "transaction_timeout"`. The rehearsal now reads the dump back as SQL without that one line, and still stops at any error.
- **2026-12-26 (IST), CI on 23c0069:** `web` and `db` (with the restore rehearsal) green; `e2e` 623 passed, 3 failed in `action-list.spec.ts` (06a's tests, not this feature's code). Cause: the run started on a Saturday in India. The test leads' follow-up was tomorrow (Sunday) and the first contact was due on Monday, so by 06a's rule the list showed both rows (`Expected: 1, Received: 2`). The coordinator approved one change to test data: `makeRunLead` takes an optional follow-up date, and `action-list.spec.ts` sets it 14 days ahead for its own leads. The list reaches 6 days ahead, so the two rows can't both show. No check changed; other callers keep tomorrow's date; no other browser test reads the action list.
- **2026-12-26 (IST), S1 and S2 merged:** PR 42, merge `b6ac6dd`. CI run on `9e9aa67`: every check green, `e2e` 626 passed, including the three action list tests on a Saturday; `db` green with the restore rehearsal. Close-out documents: roadmap item 09, and "Rules waiting for 1b" in architecture.md (G1, G2, G3, G5).
- **Handoff:** nothing has run on Supabase yet. S3 to S5 (temporary project, the test itself, evidence) wait for the coordinator. The first step of S3 is a pull request that names the temporary project in `DRILL_REF`; until then the workflow refuses every address. The file test waits for the owner's answer on its timing (F1).
- **2026-12-26, owner's answers:** Sankar approved F1, F2 and F3 as recommended ("Approve all three", 07:43 UTC). Recorded in the runbook, roadmap, architecture.md and the release gate. The owner's steps (O1) are now click by click in the runbook, checked against Supabase's documentation and the script's own address check; the dashboard itself couldn't be opened from here. Next: the owner does steps A and B, then S3 starts.
- **2026-12-28, S3 starts:** Sankar created the temporary project and sent its Project ID (12:02 IST). `DRILL_REF` now names it; the 32 target and workflow tests pass. Next: merge, then run `prepare` from `main`.
- **2026-12-28, `prepare` passed:** PR 51 merged (`3f5acea`), run 52241698245 from `main`: 13 migrations applied, nothing left to push, baseline of 525 rows at 2026-12-28T06:45:52Z (12:15 IST). Waiting for a backup later than that; then `damage` with its time.
- **To fix at close-out:** the runbook's "finish outside 09:00 to 12:00" was written before 06c. The email job now runs all day, so an approval or proposal email that was queued in the backup and sent after it could go again at any hour. Part 2 step 4 must say so.
- **2026-12-29, `damage` passed:** run 52449003624 (`dff754b`), 09:59 IST, on the backup of 2026-12-29T02:09:40Z that Sankar read from the dashboard. Damage code: `RT1_20261229T042932Z_20261229T020940Z_a5a539e74dfdcb9827bf7f0c1891c1f70d530701e15f11f86b395e9de54a1537`. Sankar was asked to restore that backup. Next: `verify` with this code and the time Restore was confirmed.
- **2026-12-29, `verify` passed:** 7 of 7, run 52449559937. The first try (52449318588) couldn't connect: "password authentication failed" right after the restore; the second, about a minute and a half later, worked with nothing changed. Record: `sdlc/releases/R1a/evidence/restore-test-2026-12-29.md`. `DRILL_REF` is empty again, so the workflow refuses every run. The runbook has the password note and the corrected email note (06c).
- **Signed off by Sankar**, 2026-12-29 10:05 IST. Sankar confirmed at 10:11 IST that the project and `DRILL_DB_URL` are deleted. The database part is closed. **Left:** the file part (S4, S5), which waits for 1b.
