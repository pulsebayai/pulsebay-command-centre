# Plan: Data requests and deletion (21)
Status: approved by the project coordinator, subject to the owner's answers to F1 to F8 · 2026-12-29 · Spec: ./spec.md

**Not to be built yet.** After 18 is on `main`. Branches: `feat/21-data-requests-deletion` for 21a, `feat/21b-retention` for 21b, each from `main`. 21a holds the architecture and schema locks from step 1, 21b the schema lock.

If 20 is built first, its two tables go into the map in step 1; if after, 20's own pull request adds them, because AC-9 fails until it does.

Each step is a failing `test:` commit, then the code. Every database step also confirms that each new test fails for its stated reason and no other. **Removal can't be undone, so steps 2 and 3 get a review of their own before any screen is built.**

## 21a
- [ ] **0. Go-ahead.** Coordinator: documents, T1 to T15, C1 to C5, the split. Sankar: F1 to F8. Baseline: every command in `CLAUDE.md` once.
- [ ] **1. The map.** AC-9, against every table that exists then. Red: `function removal_map() does not exist`; then one failure for each unclassified column, which is the list to work through.
- [ ] **2. The guards.** AC-8 first, with the existing refusals unedited (C2). They are green before and must stay green after each trigger changes. Red: the one allowed update is refused with "The audit log can't be changed or deleted".
- [ ] **3. Removal.** AC-5 to AC-7, AC-10 to AC-12, AC-14. A race script. Red: `function remove_details does not exist`; then, on purpose, the version that blanks the audit log first must fail AC-6, which proves T5's test works.
- [ ] **4. Review of steps 1 to 3** against `REVIEW.md`, security pass first.
- [ ] **5. Requests.** AC-1 to AC-4, AC-13, AC-15, AC-21. C1. Red: `relation "data_requests" does not exist`.
- [ ] **6. Emails and actions.** AC-1, AC-15. C3, C4. The page's and the mailer's wording together.
- [ ] **7. Papers and portal logins.** The `removed` state, the delete job, `admin`'s delete. C5. Against the stand-in S3.
- [ ] **8. Screens.** AC-22. Red: module not found.
- [ ] **9. Browser tests.** The first two journeys of AC-24.
- [ ] **10. Full review,** draft pull request.

## 21b
- [ ] **11. Holds and due dates.** AC-16 to AC-18, with dates moved in the test, never by waiting. Red: `relation "retention_holds" does not exist`.
- [ ] **12. Approving the list.** AC-19, AC-20.
- [ ] **13. Screen, browser test, review.** AC-22, AC-24.

## Both
- [ ] **14.** Dev (migrations, then `admin`, `files`, `mailer`), dev regression, merge, staging. On staging: one made-up lead removed from start to end, and the restore step tried on the temporary project of 09's file test, if it is still there.
- [ ] **15. Close.** `architecture.md`: the audit log rule, the map, "a new text column is classified in the same pull request". Runbook: "Remove again" after a restore. Roadmap. The guide "What happens after STOP" points to the page.

## Files that change
`supabase/migrations/*_data_requests.sql`, `*_retention.sql` · `supabase/functions/{admin,files,mailer}/**` · `web/src/staff/privacy/**` · `web/src/staff/leads/**` (one button, the "Details removed" state) · `web/src/staff/Layout.tsx`, `actions/**` · `tests/data-requests.sql`, `tests/removal.sql`, `tests/removal-race.sh`, the lists in C1 to C5 · `web/e2e/specs/data-requests*.spec.ts` · `sdlc/releases/restore-runbook.md`

## Risks
| Risk | Answer |
|---|---|
| The opening in the audit log is used for something else | T4: only the exact blanked row, only in the approving transaction. AC-8 tries the other ways as the database owner |
| The wrong person's details are removed | identity check, records ticked by a person, a preview, the reference typed, a fresh code. A backup up to 7 days old is the last resort, as a restore into a separate project |
| Something personal is left behind | AC-6 looks through every column of every table, and AC-9 covers columns added later |
| The audit log is slow once it is large | rows are found by its index (T7); AC-19 measures it |
| Someone removes a lead with a live dispute | holds come only in 21b. In 21a the page asks "Is there a dispute or an open tax matter?" and stops at yes |
| A restore brings people back and nobody remembers | it is a numbered step in the runbook, and the references are in the super admins' mail |

## Session log
**2026-12-29.** Spec and plan drafted on recommended answers. F8 added. Found: blanking a lead writes the old name into the audit log again, so the order and AC-6 are fixed in the spec. Nothing built, no card posted.
**2026-12-29, 21:36 IST.** The coordinator approved the spec and plan, T1 to T15, C1 to C5 and the split into 21a and 21b, subject to F1 to F8. 21b may follow later if 1b runs late.
