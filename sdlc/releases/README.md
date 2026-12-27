# Releases — Pulsebay Command Centre

How a release (R1a, R1b, …) reaches production, and the record each one leaves behind. This is Stage 5b of the AI-Native SDLC and the "Release gate" in `sdlc/product/architecture.md`.

Merging to `main` is not a release. Production is reached only by `vercel promote` after the gate below, and the production-gate hook stops Claude from running any production step. Sankar runs those himself in Terminal.

## Before you start
- Every feature in the release is `shipped` in `roadmap.md`.
- **For R1a, follow `R1a/go-live-checklist.md`,** which puts everything in order, with Sankar's click-by-click steps in `R1a/owner-steps.md`. Before step 1 below:
  - the PRD 14.1 foundation gate is done (counsel and CA sign-offs, confirmed entity details, the database restore test passed: `restore-runbook.md`; the file restore test comes before 1b's first real document, Sankar, 2026-12-26), and `incident-runbook.md` and `super-admin-rule.md` are approved;
  - the production project `pulsebay-cc` exists, with every migration, then `supabase/seed.sql` (it names the super admins, so it runs before their logins are made), then the `admin` and `mailer` functions;
  - the PR that adds the prod Supabase host to the CSP (`connect-src` in `web/vercel.json`) is merged. The version that is tested must be the version that is promoted, and without this change it can't reach production's database.

## Procedure (in this order)
1. **`main` green.** Confirm the release scope and that the last CI run on `main` passed `all-green`. Note the commit SHA and the run URL.
2. **Staging regression.** Sankar starts **Update staging** on GitHub (README.md, "Updating staging from GitHub"): first with the box off to see what would change, then with it ticked. It runs the migrations and deploys the edge functions. The fallback is his own staging folder `../pulsebay-cc-staging` (`supabase db push --remote` and `supabase functions deploy`, linked to `pulsebay-cc-staging`). Vercel builds a Preview of every `main` commit, and that Preview is staging. Run `regression.yml` with `target=staging` on `main` (`gh workflow run regression.yml --ref main -f target=staging`, by Claude or Sankar): it finds the Preview URL of the tested `main` commit through GitHub's deployment statuses and runs the full regression against it. It must pass. Note the run URL and the Preview URL.
3. **Staging checklist.** Walk Sankar through the manual checklist below on staging and record each result.
4. **Release record.** Write `sdlc/releases/<Rn>.md` from the template below. Copy the run's summary and result files into `sdlc/releases/<Rn>/evidence/`. Commit it through a PR.
5. **Sankar's sign-off.** Stop and ask Sankar for his explicit sign-off in chat. Nothing goes to production without it.
6. **Promote.** Before the first promote (R1a), Sankar: checks that the prod Supabase host is in the CSP of the tested commit (see "Before you start"); sets the Production env vars in Vercel (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (the publishable key, never the secret one), `VITE_APP_ENV` = `production`); connects the two domains; sets **Settings → Build and Deployment → Ignored Build Step** to Automatic (without it the promote shows "Canceled" and nothing changes); and checks that `vercel-production` is still at its recorded commit (`git ls-remote origin vercel-production`) and still Vercel's production branch. Then, for every release:
   - **Backup:** check that a daily backup from the last 24 hours is listed under **Database → Backups**. Supabase takes them once a day; its documentation describes no way to make one on demand. At R1a the database is still empty, so this check comes before the first real lead instead.
   - **Database and functions:** run any new migrations on production (`supabase db push --remote`, linked to `pulsebay-cc`) and deploy `admin` and `mailer` if they changed.
   - **App:** promote the staging-verified deployment, in Vercel (**Deployments → … → Promote to Production**) or with `npx vercel@latest login` and `vercel promote <the staging-verified deployment>`. The promote rebuilds that commit with the Production env vars.
7. **Prod smoke only.** Sankar runs `regression.yml` with `target=prod` (the production-gate hook stops Claude from starting it):
   ```bash
   cd ~/projects/pulsebay-command-centre                                    # the project folder
   gh workflow run regression.yml --ref main -f target=prod                 # prod smoke only, read-only, no secrets
   ```
   Smoke tests only, read-only. No data-writing test ever runs against prod. Append its summary to the release record.
   - Smoke passes: the orchestrator marks the release `released` in `roadmap.md` on `main`.
   - Smoke fails: Sankar goes back, the incident goes in the release record, and a roadmap item is added.
     - **At R1a there is nothing to roll back to:** Vercel returns only to a version that has already been live. No one has been invited yet, so nobody is affected. Remove the two domains if the app shouldn't open there, fix, and repeat from step 1 (part 4 of `R1a/go-live-checklist.md`).
     - **From the second release on:** `vercel rollback`, or **Instant Rollback** in Vercel. Migrations are additive, so the database is fixed forward.
8. **R1a only, after a passing smoke: move the leads.** The team types the open leads from the Converted Leads sheet into production and makes the sheet view-only, following [the guide](https://claude.ai/artifact/FNELeZVWQdx6Fg5ZjAQ2af) (Claude Docs). First a daily backup must be listed (step 6). It replaces the import (07, dropped 2026-12-27).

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
