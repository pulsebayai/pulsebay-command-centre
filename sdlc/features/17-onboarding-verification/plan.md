# Plan: Onboarding and verification (17)
Status: approved by the project coordinator, F1 to F3 answered by the owner · 2026-12-29 · Spec: ./spec.md

**Not to be built yet.** Building starts when 14, 15 and 16 (pull requests 78, 79 and 81) are on `main` (coordinator, 2026-12-29). This plan needs no AWS account and nothing more from the owner.

## Where it is built
Branch `claude/17-onboarding-verification`, restarted from `main` once 14 to 16 are merged. Schema lock from step 1 until merged. The reason for waiting: 17 re-makes the action list and widens the approvals table, both live in 1a, so a fix to 1a in the meantime would have to be carried by hand into a fourth stacked branch.

## Files that change
| Path | New or changed | Step |
|---|---|---|
| `supabase/migrations/<date>000020_onboarding.sql` | new | 1–5 |
| `tests/onboarding.sql`, `tests/onboarding-race.sh` | new | 1–5 |
| `tests/{run.sh,rls.sql,grants.sql,audit-log.sql,customers.sql,documents.sql,approvals.sql,action-list.sql}` | changed (C1 to C5) | 1–5 |
| `supabase/functions/files/handle.ts` and its tests | changed: passes on the person, the kind of ID and what was checked | 6 |
| `supabase/functions/mailer/render.ts`, `mail-wording.test.tsx`, `mail-text.test.tsx` | changed: new rules, exception requests | 7 |
| `web/src/staff/customers/{Checklist,VerifySheet,ExceptionSheet,References,PondyGst}.tsx`, `onboarding-data.ts` and tests | new | 8, 9 |
| `web/src/staff/customers/{CustomerPage,CustomersPage,Documents,ContactSheet}.tsx` | changed | 8, 9 |
| `web/src/staff/settings/Onboarding.tsx` | new | 8 |
| `web/src/staff/approvals/**`, `web/src/staff/actions/**` | changed: one more type, new rows | 7, 9 |
| `web/e2e/specs/onboarding.spec.ts`, `web/e2e/csp/read-rule.ts` | new, changed | 10 |

## Steps
Each is a failing `test:` commit, then the code. Steps 1 to 6 also confirm that each new test fails for its stated reason and no other (security rules, migration).

- [ ] **0. Go-ahead.** Coordinator: documents, T1 to T11, C1 to C6, and when to build. Sankar: F1 to F3 (answered 2026-12-29). Every command in `CLAUDE.md` once, as the baseline.
- [ ] **1. Tables, guards, access.** AC-13, AC-16. Red: `relation "customer_verifications" does not exist`.
- [ ] **2. Policy, checklist and states.** AC-1 to AC-4. Every cell of the table is a row in the test. Red: `relation "customer_checklist" does not exist`.
- [ ] **3. People's papers in the database.** AC-5, AC-5a. C2. Red: an ID with its person is still refused `kind_not_yet`.
- [ ] **4. Verify, number, exceptions, approvals.** AC-6 to AC-10. C3, C5. The race script uses two real sessions. Red: `function verify_customer does not exist`.
- [ ] **5. Pondicherry GST and the action list.** AC-11, AC-12. First a comparison of every existing row, saved before the view is changed and green on the old view. Red: no `onboarding_idle` row.
- [ ] **6. The files function.** AC-5, AC-13. Against the stand-in S3. Red: the person never reaches the database.
- [ ] **7. Emails.** AC-14. C4. Red: "Unknown rule" for each new one, in both places.
- [ ] **8. Checklist card, verify, Settings.** AC-15. C6. Red: module not found.
- [ ] **9. Exceptions, references, Pondicherry GST, new signatory, list filter, Approvals and Home.** AC-15. Red: module not found; the request shows no customer.
- [ ] **10. Browser tests.** AC-17, a staff member who isn't a verifier, 390 px.
- [ ] **11. Full suite and review.** Every command in `CLAUDE.md`, `REVIEW.md`'s three passes, a security pass of its own for people's papers, draft pull request, screenshots to the coordinator.
- [ ] **12. After 1a is live and 14 to 16 are on dev:** Migrate dev, functions, dev regression, merge, staging.
- [ ] **13. Close.** Architecture notes, roadmap row, line in `before-production.md`.

## Risks
| Risk | Answer |
|---|---|
| Re-making `action_items` breaks 1a's list or emails | step 5 compares every lead row before and after; 06a's tests stay unedited except for additions |
| Wider checks on `approval_requests` let a bad old request through | every refused shape in `approvals.sql` stays refused |
| The checklist view is slow on the customers list | it is read for one customer; the list reads `customer_onboarding`. Speed is measured with 300 customers and 2,400 papers in step 2 |
| Verified by mistake | the number stays, the paper can be replaced, and what was there at the time is on record |
| Someone adds an ID before the notice exists | files are off in production until the conditions in `before-production.md` are met |
| Someone sends an unmasked Aadhaar | two ticks, a recorded check, deletion at once with every version (FR-4a) |

## Session log
**2026-12-29.** Intent, spec and plan drafted. F1 to F3 asked in one card. Nothing built. The coordinator approved the documents, T1 to T11 and C1 to C6, and tells the owner about T3 and the board resolution template, which change what the PRD promises. Building waits until 14, 15 and 16 are on `main`.

**2026-12-29, the owner's answer.** Masked Aadhaar is allowed beside the other three IDs; the deed is required; one person may add and check a paper. FR-4a and AC-5a added, about half a step more in steps 3, 6 and 8.
