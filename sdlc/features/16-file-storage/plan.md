# Plan: File storage for customer documents (16)
Status: steps 1 to 9 built and reviewed · 2026-12-29 · Spec: ./spec.md

Each step is a failing `test:` commit, then the code. Same merge rule as 14 and 15: nothing on `main`, dev or staging before 1a is live.

## Steps that need no AWS account
- [x] 1. Migration 19: tables, guards, view, functions, switch. Tests: `tests/documents.sql`, plus C1. AC-1, 4, 6, 8, 10 to 13, 16 (database side).
- [x] 2. `files`: signing (checked against Amazon's published example), form policy, type check, hash. Tests: `tests/tools/files-*.test.mjs`. AC-2, 3, 5, 7.
- [x] 3. `files`: open, accept, reject, sweep, nightly, against a stand-in S3 that can fail at any step. AC-6, 8 to 11, 13.
- [x] 4. Alert emails and the Monday summary line, wording in both places. C5.
- [x] 5. The Documents card and the switch in Settings. AC-17.
- [x] 6. Browser tests with the stand-in S3; CSP and workflow lists. C2 to C4.
- [x] 7. The two AWS templates and their checks. AC-14.
- [x] 8. 09's S4: file generator, compare script, drill workflow, runbook pages.
- [x] 9. Full suite, three-pass review, a security review of its own for `files` and the templates, draft pull request.

## Steps that need the owner or a live 1a
- [ ] 10. O1 to O4. Click-by-click steps are written after step 7's review.
- [ ] 11. S5, the restore test on drill buckets. It touches no Supabase project, so it can run before 1a is live. AC-15.
- [ ] 12. After 1a is live, with 14 and 15: dev, hosted rows against the real test bucket (AC-2, 4, 5, 7, 9), staging, merge.
- [ ] 13. Production: buckets, key, nightly check seen green, then the switch, last.

## Files that change
`supabase/migrations/*_documents.sql`, `supabase/functions/files/**`, `supabase/functions/mailer/render.ts`, `supabase/config.toml`, `infra/aws/*.json`, `scripts/file-restore-test*`, `.github/workflows/{file-restore-test,deploy-dev-functions,update-staging,regression,ci}.yml`, `web/vercel.json`, `web/src/staff/customers/**`, `web/src/staff/settings/**`, `web/src/shared/**` (upload helper), tests as listed in the spec, `sdlc/releases/*` runbooks, `architecture.md` (with the lock, at close-out).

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

**2026-12-29, steps 1 to 9 built.** Branch `claude/16-file-storage`, stacked on 15's. Nothing was created in AWS, and nothing is on dev, staging or `main`.

| Step | Red, before the code | Green |
|---|---|---|
| 5 | documents.sql: "the first try is given up (got: review 1, uploading 2; want: review 1, unfinished 2, uploading 3)"; `Documents.test.tsx` and `CustomerFiles.test.tsx` failed because the card, the tab and `documents-data` didn't exist | 59 screen tests |
| 6 | repo-config "exactly one CSP key … value exactly FR-6.1's text"; "config.toml: Supabase's own sign-in check is off …" | hook tests; `documents.spec.ts` with the real function on a local stack |
| 7 | 19 failed: "infra/aws/main.json does not exist", "infra/aws/backup.json does not exist" | 19 |
| 8 | 22 failed: the script, its four parts and the workflow didn't exist | 22, twelve of them with one thing broken on purpose |
| Review | "too early to say that nothing will come"; the first copy was gone after a third call | both |

**Choices made while building**
- S3 names, versions and hashes have a table of their own, `document_files`, which no browser role can read at all. The timed jobs are made when files are first turned on. The function signs by itself (Web Crypto, checked against Amazon's published examples), because a form policy needs its own signature and `aws4fetch` has none.
- The templates are JSON, not YAML: Node reads it without a library, so the checks can fill them in and work out who may do what (`tests/tools/fixtures/iam.mjs`).
- The backup's policies name the main account and check the caller's exact name (`aws:PrincipalArn`), so `backup.json` can run before the main account's roles exist, and each template runs once.
- The backup has no S3 Bucket Key: with one, Amazon needs the main account to be able to *unlock* with the backup's key.
- G2's alerts go through CloudTrail and CloudWatch, not EventBridge, because a root sign-in is recorded in another region.
- Nothing removes a file from `incoming/` by itself, as a file may wait there for weeks. The app deletes it when it is decided; a file that couldn't be deleted raises an alert after 4 hours.
- A restore is one copy inside AWS, made by the backup account, which may write to `verified/` in the main bucket and nothing else there.
- `documents.spec.ts` runs on the local stack only. Dev and staging get their own rows against the real test bucket in step 12.

**Existing tests changed**, none weaker: C1 to C5 as approved; `customers.sql`'s exact list of functions; the list of workflows that read a secret, with `REVIEW.md`, as that test itself asks. One test of this feature was corrected: "two people can't replace the same version" used one person for both.

**Three-pass review and security review, 2026-12-29.** Against `REVIEW.md`, the whole diff.
| # | Found | Done |
|---|---|---|
| 1 | Important: an upload given up for a new try could still arrive after its clean-up and stay in the bucket unseen | fixed, test first |
| 2 | Important: with three calls at once, one could delete the accepted copy that another had just recorded. The file couldn't be opened until the nightly check found the other copy | fixed, test first |
| 3 | Important: the bucket policy would have refused uploads that leave the encryption to the bucket's own setting, a restore among them | fixed; the permission checks caught it |
| 4 | Nit: the switch asked for the restore test on dev and staging too | fixed |
| 5 | Logged: the security header names two buckets that don't exist yet. A bucket's name can be taken by anyone, so both must be made before this reaches production | in `infra/aws/README.md`, and a condition of step 13 |
| 6 | Logged: the app's key can delete files in the main bucket (it has to, for rejected ones). Someone who stole it could empty that bucket. The backup keeps every accepted file | accepted, tested by R6 |

Open: steps 10 to 13, and the lines for `architecture.md` at close-out.
