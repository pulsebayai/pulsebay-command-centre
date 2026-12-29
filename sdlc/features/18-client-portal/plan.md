# Plan: Client portal (18)
Status: approved by the project coordinator, subject to F1 to F8 · 2026-12-29 · Spec: ./spec.md

**Not to be built yet.** After 17 is on `main`. Branches: `feat/18-client-portal` for 18a, `feat/18b-portal-papers` for 18b, each from `main`. The architecture and schema locks from 18a's step 1.

Each step is a failing `test:` commit, then the code. All database, sign-in and email steps also confirm that each new test fails for its stated reason and no other.

## 18a
- [ ] **0. Go-ahead.** Coordinator: documents, T1 to T11, C1 to C5, the split. Sankar: F1 to F8. Baseline: every command in `CLAUDE.md` once.
- [ ] **1. The wall, before the door.** AC-5: a client's session, with one and two steps, against every table, view and function that exists. It should be green at once; anything red is a hole in today's app and stops the work. Then the tables and `portal_gate`. AC-4, AC-7, AC-8, AC-21. Red: `relation "portal_access" does not exist`.
- [ ] **2. Inviting and the login.** AC-1, AC-3. C2, C5. A race script for the address taken twice. Red: `function invite_portal_user does not exist`; `admin` answers "Unknown action."
- [ ] **3. Notice and agreement.** AC-6, with a placeholder text marked as such. The switch refuses "Clients" while the newest notice is a placeholder. Red: a call before agreeing goes through.
- [ ] **4. Details, people, send.** AC-9, AC-10, AC-12. The rules stay in 14's functions, split so that staff and clients share the checks. 14's tests stay unedited. Red: `function portal_save_entity does not exist`.
- [ ] **5. Emails, switch and action rule.** AC-2, AC-11, AC-20. C3. Red: unknown kind.
- [ ] **6. Portal screens.** AC-19. Red: today's welcome page has no email box.
- [ ] **7. Staff's card and Settings.** AC-19. Red: module not found.
- [ ] **8. Browser tests.** The first half of AC-22. Phone first.
- [ ] **9. Review.** Full suite, `REVIEW.md`'s three passes, and a security review of its own: sign-in, `portal_gate`, every field a client reads. Draft pull request.

## 18b
- [ ] **10. Clients' papers in the database.** AC-13, AC-15 to AC-17. C1, C4. Red: a client's document is refused, because `created_by` must be staff.
- [ ] **11. The files function.** AC-13, AC-15. C2. Against the stand-in S3. Red: a client's session is refused.
- [ ] **12. Emails and reminders.** AC-14, AC-18, AC-20.
- [ ] **13. Screens.** Papers, camera, rejected and send again, open, aggregator, staff's card.
- [ ] **14. Browser tests and review,** as steps 8 and 9.

## Both
- [ ] **15.** Dev (migrations, then `admin`, `files`, `mailer`), dev regression, merge, staging. A rehearsal on staging with a Pulsebay address as the client.
- [ ] **16. Close.** `architecture.md`: the third kind of person, `portal_gate`, "a client reaches functions only". Roadmap. Lines in `before-production.md`.

## Files that change
`supabase/migrations/*21_portal.sql`, `*22_portal_papers.sql` · `supabase/functions/{admin,files,mailer}/**` · `web/src/portal/**` · `web/src/main.tsx`, `web/src/shared/supabase.ts` · `web/src/staff/customers/PortalCard.tsx`, `CustomerPage.tsx` · `web/src/staff/settings/**` · `web/src/staff/actions/**` · `tests/portal*.sql`, `tests/portal-race.sh`, the lists in C1 to C5 · `web/e2e/specs/portal*.spec.ts` · `web/e2e/csp/csp.spec.ts`

## Risks
| Risk | Answer |
|---|---|
| A later table or function is opened to clients by accident | AC-5 reads the database's own list, so a new object is tested without anyone remembering |
| `whoami` and a few helpers can be called by any signed-in person today | step 1 lists what they return to a client. They should say only "not known" |
| An invited client's mailbox is taken over | they see that customer's details, never an ID, and company papers only with a new code. Staff can remove the invite at once |
| Clients never agree, and customers can't be verified | the card shows who is waiting, reminders, and an exception isn't offered for the notice on purpose |
| Mail from Pulsebay's address reaches spam | the same address already sends proposals; bounces go to the same mailbox |
| Changing 14's functions breaks staff's screens | 14's database and screen tests run unedited |
| Too big for one go | that is why it is in two parts, and 18a is useful to test on staging alone |

## Session log
**2026-12-29.** Intent, spec and plan drafted. F8 was found while writing the spec. Nothing built, no card posted.
**2026-12-29, 21:31 IST.** The coordinator approved the documents, T1 to T11, C1 to C5 and the split into 18a and 18b, subject to F1 to F8. Verification waiting for the notice is approved on the same terms.
