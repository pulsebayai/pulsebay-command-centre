# Plan: Move to Supabase's new keys (08)
Spec: ./spec.md · Status: draft, for the project coordinator · Branch: `claude/project-thread-ell39k`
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
| `web/src/shared/supabase-key.test.ts`, `tests/tools/admin-handle.test.mjs`, `tests/tools/build-key-guard.test.mjs` | new | AC-1 to AC-5 |
| `tests/hooks/repo-config.test.mjs`, `tests/hooks/fixtures/regression-fr1.yml`, `tests/tools/mailer-send.test.mjs`, `tests/tools/local-e2e.test.mjs` | mod | C1 to C3 |
| `sdlc/features/08-supabase-new-keys/**` | new | documents, evidence |

`sdlc/releases/README.md` is also on the list of the thread "Prepare the first release" (its A11). Only the key names change here.

## Migrations
None.

## Steps
- [ ] 1. `admin`: tests of today's answers (AC-4), then `handle.ts` with no change in behaviour. Proof: `npm run test:hooks`.
- [ ] 2. `admin`: failing tests for AC-2 and AC-3 and C2, then the code and `config.toml`. Sign-in code, so each new test is confirmed to fail for its stated reason.
- [ ] 3. App and build guard: failing tests for AC-1 and AC-5, then the code. Proof: `npm test`, `npm run test:hooks`.
- [ ] 4. Workflows and local script: C1, C3 and the "no old names" check, then the changes. Proof: `npm run test:hooks`, a full local browser run.
- [ ] 5. Documents (FR-6), full local loop, pull request, green CI.
- [ ] 6. **After the owner's sitting 1:** deploy the functions to dev (Deploy dev functions), full dev regression from the branch, copy its summary. Review in three passes, bring main in, tell the coordinator, merge.
- [ ] 7. **After Update staging:** full staging regression, then the rehearsal of the live check (`smoke_only`).
- [ ] 8. **After the owner's sitting 2:** dev and staging regressions again, with the old keys off.
- [ ] 9. Close-out documents: evidence, roadmap, architecture.md, project memory. Tell "Prepare the first release" that A9 is done.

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
None yet.

## Session log
**2026-12-27, documents.** Supabase's guides read; what they leave open is in the intent. The new keys tried on a throwaway local stack (results in the spec); nothing hosted touched and no code changed. Handoff: waits for the coordinator's approval of T1 to T8 and C1 to C3.
