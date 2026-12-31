# Plan: Onboarding and verification (17)
Status: approved by the project coordinator, F1 to F3 answered by the owner · 2026-12-29 · Spec: ./spec.md

## Where it is built
Branch `claude/17-onboarding-verification`, stacked on `claude/16-file-storage` (pull request 81), as a draft. The coordinator asked for this on 2026-12-31, in place of waiting for 14 to 16 to reach `main`. Merge order: 78, 79, 81, then this one. Schema lock held with 14 to 16. A fix to 1a that touches the action list or the approvals table has to be carried into this branch by hand.

## Files that change
| Path | New or changed | Step |
|---|---|---|
| `supabase/migrations/20261231000020_onboarding.sql` | new | 1–5 |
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

- [x] **0. Go-ahead.** Coordinator: documents, T1 to T11, C1 to C6, and when to build. Sankar: F1 to F3 (answered 2026-12-29). Every command in `CLAUDE.md` once, as the baseline.
- [x] **1. Tables, guards, access.** AC-13, AC-16. Red: `relation "customer_verifications" does not exist`.
- [x] **2. Policy, checklist and states.** AC-1 to AC-4. Every cell of the table is a row in the test. Red: `relation "customer_checklist" does not exist`.
- [x] **3. People's papers in the database.** AC-5, AC-5a. C2. Red: an ID with its person is still refused `kind_not_yet`.
- [x] **4. Verify, number, exceptions, approvals.** AC-6 to AC-10. C3, C5. The race script uses two real sessions. Red: `function verify_customer does not exist`.
- [x] **5. Pondicherry GST and the action list.** AC-11, AC-12. First a comparison of every existing row, saved before the view is changed and green on the old view. Red: no `onboarding_idle` row.
- [x] **6. The files function.** AC-5, AC-13. Against the stand-in S3. Red: the person never reaches the database.
- [x] **7. Emails.** AC-14. C4. Red: "Unknown rule" for each new one, in both places.
- [x] **8. Checklist card, verify, Settings.** AC-15. C6. Red: module not found.
- [x] **9. Exceptions, references, Pondicherry GST, new signatory, list filter, Approvals and Home.** AC-15. Red: module not found; the request shows no customer.
- [x] **10. Browser tests.** AC-17, a staff member who isn't a verifier, 390 px.
- [x] **11. Full suite and review.** Every command in `CLAUDE.md`, `REVIEW.md`'s three passes, a security pass of its own for people's papers, draft pull request, screenshots to the coordinator.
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

**2026-12-31, steps 0 to 11.** The coordinator asked to build now, stacked on 81, as a draft. Baseline on 81: 1,694 database checks and everything else green.

Red, before the code:
- Steps 1 to 5: `relation "public.customer_verifications" does not exist`, `relation "public.onboarding_policies" does not exist`, `relation "customer_checklist" does not exist`, `function takes_registration_desk(uuid) does not exist`, `got: kind_not_yet; want: person_needed`, `got: null; want: issue_customer_number`, a `contact_roles_known` violation, and the audit log's list missing six tables.
- Step 6: 2 failed, "Expected values to be strictly deep-equal" on `p_facts` and `p_checks`.
- Step 7: "unknown type of approval" and "not an id" in the mailer; the action list said "Follow up" for a customer's row; `Failed to resolve import "../customers/items"`.
- Steps 8 and 9: 50 failed, 324 passed, such as `Unable to find role="region" and name "Onboarding"`, `…"It shows a full Aadhaar number"`, `…group "Extra address proof"`.
- Step 10: the browser tests were written after the screens and passed the first time, so they have no red run. The parts they cover each failed first in steps 1 to 9.

Green: 1,903 database checks, every migration run twice, and the race script with two real sessions; 1,446 tool tests; 1,236 unit tests; `onboarding.spec.ts` on a local stack. The full browser suite runs on the pull request. In the cloud workspace `AuditLog.test.tsx` can't load `tests/audit-log.sql` ("Denied ID"). No file of this branch is involved; it passes on GitHub.

Speed with 300 customers and 2,400 papers: checklist 31 ms, states for all customers 33 to 38 ms, one customer 18 ms, action list 85 ms. All 239 lead rows of the action list are the same in the old and the new view.

Real bugs the tests found: `verified_at` was the start of the transaction, so a signatory saved just before counted as new; a promoter's ID counted for the "nobody named yet" row.

Decided while building:
- A rejected replacement doesn't take away an earlier accepted paper. A paper is valid through its expiry date.
- Papers are taken only from a signatory or promoter of that company, and are added from the checklist, not from "Add a document".
- After the number, a new signatory needs a signing authority accepted after they were added.
- An exception can't be asked for until the company type is set and someone is named to sign. Marks can't be undone once there is a number.
- "Onboarding idle" isn't shown while only a verifier has something to do.
- The request's reason is made from the items' reasons. An email names the kind of paper, never whose it is.
- `read-rule.ts` needed no change: the new pages read tables and views only.

Existing tests changed, besides C1 to C6, each an exact list that gains one entry: the Settings tabs (`SettingsPage.test.tsx`) and the types of request (`status.test.tsx`).

Review, three passes over the whole difference from 81 and a security pass for people's papers. No Important finding is open. Fixed: the history said "Approval approved"; an exception's reasons were shown twice on the Approvals card; the checklist's buttons weren't in line with the text; the ticks were too small to touch on a phone.

Known limits:
- An unmasked Aadhaar that was accepted by mistake can be removed from the live storage (FR-4b), but its copy stays in the locked backup for about 90 days (16's rule).
- An address proof or a proprietor's PAN still counts after the person it belongs to has left.
- A customer's history shows how an exception was decided, not that it was asked for; the Onboarding card shows that.
- Home's "Coming in the next releases" still names onboarding. An existing test asserts it; it changes with the 1b release.
- `onboarding.spec.ts` runs on the local stack only, like `documents.spec.ts`, because it needs the stand-in for S3.

**Waiting:** steps 12 and 13, until the coordinator lifts the hold on 1b. The migration goes to an environment before its `files` and `mailer` functions and its app. The real test bucket is proven with 16's step 12.

**2026-12-31, FR-4b, undoing the acceptance of an unmasked copy (asked for by the coordinator).**
- Red first (`400751c`): "No function matches the given name and argument types" (database); "Unknown action." 400 for 200 (files function); the store still held `verified/name1`; "Unable to find role="button" and name "Remove GST certificate""; the history said "Document removed" (its fallback) for "Accepted document removed: Signatory's ID, version 2". The AWS check failed because the app's user couldn't put a delete marker.
- Existing expectations changed: the exact lists of callable functions in `documents.sql` and `customers.sql` gain `document_undo_accept`, and in `aws-templates.test.mjs` the app's user may now call `s3:DeleteObject`, on `verified/` in its own folder only. It could already delete any version there; this adds only the marker. `incoming/` and `lists/` stay refused, and so does any delete in the backup account.
- `document_guard`, `document_file_guard` and `document_moved` are made again in 17's migration, each with one more case. 16's file isn't touched.
