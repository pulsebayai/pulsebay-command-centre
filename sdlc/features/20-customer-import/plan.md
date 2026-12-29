# Plan: Customer import (20)
Status: approved by the project coordinator, subject to the owner's answers to F1 to F8 · 2026-12-29 · Spec: ./spec.md

**Not to be built yet.** After 17 is on `main`; 18 and 19 aren't needed, though [F4] only makes sense once 18 is live. Branch `feat/20-customer-import` from `main`, one pull request, schema lock from step 2.

**The real file is never used outside production, and never sent in chat.** Claude sees only the headings.

Each step is a failing `test:` commit, then the code. Every database step also confirms that each new test fails for its stated reason and no other.

- [ ] **0. Go-ahead.** Coordinator: documents, T1 to T12, C1 to C4. Sankar: F1 to F8 and the headings [H]. If the headings aren't there, build with the guessed list: step 1 is the only one that changes. Baseline: every command in `CLAUDE.md` once.
- [ ] **1. The made-up file, reading and columns.** AC-1, AC-2, AC-4. No database. Red: module not found.
- [ ] **2. Sharing 14's and 17's functions.** T4, T5, T6. No new behaviour: 14's and 17's tests run unedited, before and after. New tests first for "an existing number is kept". Red: verifying a customer that has a number is refused.
- [ ] **3. Check, start, settle.** AC-3, AC-5 to AC-8, AC-10, AC-18, AC-21a, AC-22. C1. Red: `function check_import does not exist`.
- [ ] **4. Bring in, take back.** AC-9, AC-19, AC-21. A race script: the same location twice, and a lead won for the same company at that moment. Red: `function bring_in does not exist`.
- [ ] **5. Totals, numbers, sign-off.** AC-11 to AC-13, AC-16, AC-17. C2. A race script with a verification in 17. Red: `function location_is_right does not exist`.
- [ ] **6. Papers to collect.** AC-14, AC-15. C3, C4. The page's and the mailer's wording together. Old and new `action_items` compared over all test data.
- [ ] **7. Screens.** AC-20. Match columns, rows, side by side, location, sign-off, the customer page's state. Red: module not found.
- [ ] **8. Browser test.** AC-23.
- [ ] **9. Review.** Full suite, `REVIEW.md`'s three passes. Draft pull request.
- [ ] **10.** Dev, dev regression, merge, staging. **Rehearsal on staging by both super admins with the made-up file,** from start to signature.
- [ ] **11. Close.** `architecture.md`: imported customers, the one way a number is made. Roadmap. A guide for the real import. Lines in `before-production.md`: the notice to imported people by 13 May 2027.

**In production, by the owners, after 1b is live:** headings matched and the file checked · settling, by staff, over some days · the smallest location first, to its numbers · the others · White Town · signatures · the columns protected in the sheet · collection started, one location at a time.

## Files that change
`supabase/migrations/*_customer_import.sql` · `web/src/staff/import/**` (new; `columns.ts` holds the headings) · `web/src/staff/customers/**` · `web/src/staff/actions/**` · `supabase/functions/mailer/render.ts` · `tests/customer-import.sql`, `tests/customer-import-race.sh`, the lists in C1 to C4 · `web/e2e/fixtures/made-up-master.csv`, `web/e2e/specs/customer-import.spec.ts`

## Risks
| Risk | Answer |
|---|---|
| The sheet looks nothing like the guess | columns are matched on the screen, and the guess is one file. The headings alone settle most of it |
| Two customers are joined by mistake | nothing is joined without a person; undo until the location is checked; the signature comes after the totals |
| Numbers are given in the wrong order or to copies | the order is shown first, and numbers come only after the totals. A number can't be taken back |
| A real file ends up on dev or in the repository | the guide says production only; the import page on dev and staging says "Made-up data only" in its heading |
| Imported customers are taken for verified ones | their own state, everywhere it shows, and AC-13 |
| Staff are flooded with papers to collect | nothing starts by itself, 5 a week for each owner |
| The sheet changes while rows are being settled | the owners stop changing customer columns on the day of the download. A second download can be checked against the first: it shows changed rows, and changes nothing |

## Session log
**2026-12-29.** Spec and plan drafted on recommended answers, before the headings are known. Nothing built, no card posted.
**2026-12-29, 21:36 IST.** The coordinator approved the spec and plan, T1 to T12 and C1 to C4, subject to F1 to F8 and the headings.
