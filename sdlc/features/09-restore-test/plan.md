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
- [ ] 1. Failing tests: target check, workflow, rehearsal.
- [ ] 2. Scripts and SQL until they pass.
- [ ] 3. Workflow, CI step, `REVIEW.md`, runbook.
- [ ] 4. Full local loop, review in three passes, PR, merge when green.
- [ ] 5. Documents PR: roadmap item 09, architecture notes, G1 and G3 for 1b.

S3 to S5 of the intent are not part of this plan.

## Rollback
Revert the merge. Nothing else depends on it.

## Deviations from plan
None.

## Session log
