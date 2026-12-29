# Plan: File storage for customer documents (16)
Status: approved by the project coordinator · 2026-12-29 · Spec: ./spec.md

Each step is a failing `test:` commit, then the code. Same merge rule as 14 and 15: nothing on `main`, dev or staging before 1a is live.

## Steps that need no AWS account
- [ ] 1. Migration 19: tables, guards, view, functions, switch. Tests: `tests/documents.sql`, plus C1. AC-1, 4, 6, 8, 10 to 13, 16 (database side).
- [ ] 2. `files`: signing (checked against Amazon's published example), form policy, type check, hash. Tests: `tests/tools/files-*.test.mjs`. AC-2, 3, 5, 7.
- [ ] 3. `files`: open, accept, reject, sweep, nightly, against a stand-in S3 that can fail at any step. AC-6, 8 to 11, 13.
- [ ] 4. Alert emails and the Monday summary line, wording in both places. C5.
- [ ] 5. The Documents card and the switch in Settings. AC-17.
- [ ] 6. Browser tests with the stand-in S3; CSP and workflow lists. C2 to C4.
- [ ] 7. The two AWS templates and their checks. AC-14.
- [ ] 8. 09's S4: file generator, compare script, drill workflow, runbook pages.
- [ ] 9. Full suite, three-pass review, a security review of its own for `files` and the templates, draft pull request.

## Steps that need the owner or a live 1a
- [ ] 10. O1 to O4. Click-by-click steps are written after step 7's review.
- [ ] 11. S5, the restore test on drill buckets. It touches no Supabase project, so it can run before 1a is live. AC-15.
- [ ] 12. After 1a is live, with 14 and 15: dev, hosted rows against the real test bucket (AC-2, 4, 5, 7, 9), staging, merge.
- [ ] 13. Production: buckets, key, nightly check seen green, then the switch, last.

## Files that change
`supabase/migrations/*_documents.sql`, `supabase/functions/files/**`, `supabase/functions/mailer/render.ts`, `supabase/config.toml`, `infra/aws/*.yaml`, `scripts/file-restore-test*`, `.github/workflows/{file-restore-test,deploy-dev-functions,update-staging,regression,ci}.yml`, `web/vercel.json`, `web/src/staff/customers/**`, `web/src/staff/settings/**`, `web/src/shared/**` (upload helper), tests as listed in the spec, `sdlc/releases/*` runbooks, `architecture.md` (with the lock, at close-out).

## Risks
| Risk | Answer |
|---|---|
| A lock set wrongly can't be undone for 90 days | The drill uses 1 day; the real template runs only after the drill passes |
| A rejected file reaches the backup | Only `verified/` is copied, and only the accept step writes there; R2 and AC-9 test it |
| Someone gets the app's AWS key | It can't touch the backup; R6 proves it by trying |
| A half-finished accept or reject | Every step can be repeated; AC-8 stops after each one |
| Real papers go in too early | The switch is off, and the release checklist holds it |

## Session log
**2026-12-29.** Intent, spec and plan drafted and approved by the coordinator (T1 to T11, C1 to C5). T9, a full database copy in the locked bucket, becomes a roadmap item of its own, to be decided before the files switch goes on in production. Steps 10 and 11 wait for the owner; nothing is created in AWS before that. Prices read from Amazon's price list for Mumbai.
