# Releases — Pulsebay Command Centre

How a release (R1a, R1b, …) reaches production, and the record each one leaves behind. This is Stage 5b of the AI-Native SDLC and the "Release gate" in `sdlc/product/architecture.md`.

No release is possible until staging exists (00b).

Merging to `main` is not a release. Production is reached only by `vercel promote` after the gate below, and the production-gate hook stops Claude from running any production step. Sankar runs those himself in Terminal.

## Before you start
- Every feature in the release is `shipped` in `roadmap.md`.
- For R1a: the PRD 14.1 foundation gate is done (counsel and CA sign-offs, confirmed entity details, a restore drill), and the production project `pulsebay-cc` exists.

## Procedure (in this order)
1. **`main` green.** Confirm the release scope and that the last CI run on `main` passed `all-green`. Note the commit SHA and the run URL.
2. **Staging regression.** Sankar runs the migrations on staging (`supabase db push --remote`, linked to `pulsebay-cc-staging`) and deploys the `admin` function there if it changed. `main` is deployed to staging (Vercel Preview). Run `regression.yml` with `target=staging` against staging's URL; the full regression must pass.
3. **Staging checklist.** Walk Sankar through the manual checklist below on staging and record each result.
4. **Release record.** Write `sdlc/releases/<Rn>.md` from the template below. Copy the run's summary and result files into `sdlc/releases/<Rn>/evidence/`. Commit it through a PR.
5. **Sankar's sign-off.** Stop and ask Sankar for his explicit sign-off in chat. Nothing goes to production without it.
6. **Promote.** Sankar takes a production backup, runs the migrations on production (`supabase db push --remote`, linked to `pulsebay-cc`), deploys the `admin` function if it changed, then runs `vercel promote <the staging-verified deployment>`.
7. **Prod smoke only.** Run `regression.yml` with `target=prod`: smoke tests only, read-only. No data-writing test ever runs against prod. Append its summary to the release record.
   - Smoke passes: the orchestrator marks the release `released` in `roadmap.md` on `main`.
   - Smoke fails: Sankar rolls back (`vercel rollback`; migrations are additive, so the database is fixed forward), the incident goes in the release record, and a roadmap item is added.

Evidence: run URLs and copied summaries in `sdlc/releases/<Rn>/evidence/`; full results kept 30 days (CI and regression artifacts). The copied summaries are kept permanently.

## Release record template
Copy into `sdlc/releases/<Rn>.md`:

```markdown
# Release Rn — <name>
Date: · Commit: <sha> · Features: · Approved by: <name, date>
Evidence: run URLs and copied summaries in `sdlc/releases/<Rn>/evidence/`; full results kept 30 days.

## Automated regression
| Suite | Env | Run | Passed | Failed | Skipped | Flaky |
|---|---|---|---:|---:|---:|---:|

## Acceptance criteria covered (new in this release)
| Feature | AC | Test | Result |

## Manual checklist (staging)
- [ ] Sign in/out  - [ ] Key screens vs design  - [ ] One real end-to-end path  - [ ] No console/CSP errors  - [ ] Mobile width check

## Prod smoke (after deploy)
| Suite | Run | Passed | Failed |

## Known issues / waivers
```
