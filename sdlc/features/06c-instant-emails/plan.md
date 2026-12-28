# Plan: Instant emails (06c)
Spec: ./spec.md · Status: approved (project coordinator, 2026-12-25), F1–F7 approved by Sankar as recommended (2026-12-25); Q1 answered: yes · Date: 2026-12-25
Branch: `claude/project-thread-udf4l0`. Locks: schema (needed; 06b holds it today). Architecture: not needed to build.

**Working method.** No role agents: one session does the work. Each step has a `test:` commit whose new tests fail for the stated reason, then a `build:` commit that touches no test path. Steps 1 to 4 also get a recorded red run and a separate security pass.

## Files that change
| Path | New/mod | Why | Step |
|---|---|---|---|
| `supabase/migrations/<date>000013_instant_emails.sql` | new | FR-1 | 1–4 |
| `tests/instant-emails.sql`, `tests/instant-emails-race.sh` | new | DB checks | 1–4 |
| `tests/run.sh`, `tests/emails.sql`, `tests/rls.sql` | mod | run the new files; C1, C2 | 1, 2 |
| `supabase/functions/mailer/render.ts`, `send.ts` | mod | FR-2 | 5 |
| `tests/tools/mailer-render.test.mjs`, `mailer-send.test.mjs` | mod | new cases only | 5 |
| `web/src/staff/proposals/mail-text.test.tsx` | new | FR-4 | 5 |
| `web/src/staff/proposals/email.tsx`, `email.test.tsx` | new | sheet and status line | 7 |
| `web/src/staff/proposals/{ProposalPage,sheets}.tsx`, `data.ts` | mod | button, "how", hooks | 6, 7 |
| `web/src/staff/proposals/{sheets.test.tsx,data.test.ts}`, `web/src/fixtures/proposal-page.ts` | mod | C4 | 6 |
| `web/src/staff/pages/ProposalEmailWarning.tsx`, `.test.tsx` | new | AC-16 | 8 |
| `web/src/staff/pages/Home.tsx`, `Home.test.tsx` | mod | show it; new cases | 8 |
| `web/src/staff/settings/Emails.tsx`, `emails-data.ts`, `Emails.test.tsx` | mod | AC-22 to AC-24; new cases | 9 |
| `web/e2e/hosted/emails.spec.ts`, `web/e2e/helpers/email-checks.ts`, `web/e2e/guards/email-checks.spec.ts` | mod | AC-26, C5 | 10 |
| `.github/workflows/regression.yml`, `tests/hooks/repo-config.test.mjs`, `tests/hooks/fixtures/regression-fr1.yml`, `tests/tools/playwright-projects.test.mjs` | mod | C3 | 10 |
| `web/e2e/specs/proposals.spec.ts`, `emails.spec.ts` | mod | C4; new cases | 6, 10 |
| `README.md` | mod | FR-5 | 10 |
| `sdlc/features/06c-instant-emails/**` | new | documents, evidence | all |

**Overlap.** With 06b: the outbox, the mailer and the Emails tab, so 06c starts after it merges. With 07 (import): the schema lock only; its documents can be written while 06c is built.

## Migrations
One. Its date is set when step 1 starts, after 06b's. It isn't pushed to dev before the review in step 11.

## Steps
"Proof" always includes lint and typecheck with 0 errors.

- [x] **0. Go-ahead.** Coordinator: intent, spec, plan, T1–T9, C1–C5. Sankar: F1–F7 and Q1. 06b merged, proven on dev, schema lock passed to 06c. Merge `main`, compare 06b's merged functions with the ones the spec replaces, and run every command in `CLAUDE.md` for a baseline.
- [x] **1. The record (AC-19, AC-20, AC-25, table part).** Kinds, `about_id`, the outbox guard, the staff policy, settings keys, C2. Red: `column "about_id" does not exist`; staff see 0 proposal rows. Near misses: staff reading a digest row, a landlord, `aal1`. Proof: `npm run test:db`, every migration twice.
- [x] **2. The job, claiming and the warning (AC-3, AC-15, AC-18, AC-20, AC-21).** Replace `emails_tick`, `claim_emails` and `email_warning`; the all-day schedule; C1. Red: an instant email queued at 15:00 fails as `too_late`. Proof: `npm run test:db`, with 06b's other checks unedited.
- [x] **3. Approval emails (AC-1, AC-2, AC-4 to AC-6, content).** Trigger, content and switch function. Red: no record after a request. Near misses: the asker is a super admin, a disabled super admin, switch off, the mailer call broken, the content broken. Proof: as step 2; 04's checks and race pass unedited.
- [x] **4. Sending and "how" (AC-9 to AC-11, AC-14, AC-17, AC-19).** `sent_how`, the version guard, `record_proposal_sent`, `email_proposal`, `email_proposal_again`, the view, the race. Red: `function email_proposal does not exist`. Each refusal is followed by a check that the version, lead and outbox are unchanged. Proof: as step 2; 05's checks and race pass unedited.
- [x] **5. The three emails (AC-2, AC-4, AC-12, FR-2, FR-4).** Red: `unknown kind of email`. Proof: `node --test tests/tools/mailer-*.test.mjs` and the wording test. Screenshots at desktop and 390 px go to the coordinator.
- [x] **6. "How did you send it?" (AC-17, C4).** Red: no such group in the sheet. Proof: `npx vitest run src/staff/proposals`.
- [x] **7. "Send by email" (AC-7, AC-8, AC-10, AC-13, AC-14).** Red: no such button. Proof: as step 6, with `ProposalPage.test.tsx` unedited, because its settings have the switch off.
- [x] **8. Home warning (AC-16).** Red: no warning. Proof: `npx vitest run src/staff/pages`, existing cases unedited.
- [x] **9. Settings (AC-22 to AC-24).** Red: no "Approval emails" card. Proof: `npx vitest run src/staff/settings`, existing cases unedited.
- [x] **10. Hosted row, e2e and the full suite (AC-26, C3 to C5).** Red: 13 rows where 14 are expected. Proof: every command in `CLAUDE.md`; e2e in CI if no local stack can start.
- [x] **11. Review and PR.** The three passes in `REVIEW.md`, with a security pass on the migration and the mailer: can anyone make Pulsebay's address say something that wasn't approved, or reach someone it shouldn't? Fixes test first. The PR carries the AC → test → result table.
- [x] **12. Dev proof.** Needs owner step 1. Run "Migrate dev" and "Deploy dev functions", then the dev regression from the branch: 14 of 14 rows. Start after the 02:00 IST nightly and merge before the next one, or the nightly on `main` fails its parity check. Copy the summary to `evidence/`.
- [x] **13. Merge and close.** As `CLAUDE.md`'s "Merging" rule. After the first green dev run from `main`: a docs PR with the roadmap (06c shipped, schema lock free) and the spec's architecture changes. Ask Sankar to run "Update staging", then dispatch the staging regression.

Turning the switches on in production is Sankar's step at the R1a release, not part of this plan.

## Risks
| Risk | Mitigation |
|---|---|
| A client gets something wrong or unapproved (most serious) | the database builds the content from the frozen version and runs 05's sending rules in the same transaction; the switch starts off; dev and staging keys can't reach clients |
| Approvals break because email breaks | T3, with tests that break the mailer call and the content |
| Replacing 06b's functions changes the digest | 06b's DB checks run unedited except C1 |
| Amazon refuses the bounce address | AC-26 on dev, before merge |
| A staff member presses Send twice, or after a network error | the second press gets `already_sent`; the sheet says to check first |

**Riskiest steps:** 2 (replacing the job and the claim) and 4 (sending). **Rollback:** the switches stop these emails at once. Reverting the merge leaves an unused column, view and idle kinds.

## Estimate
**[Guess]** Within the roadmap's 1.5 weeks. The unknowns are 06b's final shape and the bounce address.

## Proof of done
Every AC maps to a passing test in the spec's table; the full regression is green in CI and on dev with 14 hosted rows; no existing test changed except C1–C5; Sankar has seen all three emails in a real inbox (before R1a).

## Deviations from plan
- **Home's 06b warning (AC-21)** counts a failed instant email on the day it ended, as it does a failed digest.
- **`problem` (AC-16) also covers "skipped"**, when the version can still be emailed: an email stopped by the switch needs the sender's attention as much as a failed one. The warning's words differ: "didn't reach Amazon", "may not have reached Amazon" or "wasn't emailed".
- **Extra refusal codes** for "Email it again": `overtaken`, `email_on_its_way`, `too_many_emails`. An expired version also counts as overtaken.
- **A proposal still goes if its sender's account is disabled** in the minutes before it is sent. The client was promised it, and the version is already marked sent.
- **AC-7, unsaved changes:** "Send by email" shows but can't be pressed, like "Copy text" and "Mark as sent" beside it, so the panel doesn't jump while someone types.
- **AC-14's label** is "Email it to the client" on a version that was never emailed from here, and "Email it again" after that.
- **AC-10, `client_email_changed`:** the sheet stays open with the new address, and a second press sends to it. Every other refusal leaves only "Close".
- **"Mark as sent" is an outline button** when "Send by email" is offered, so the panel has one main button.
- **"Not sent: overtaken" reads** "Not sent: the proposal was out of date by then".
- **`web/src/fixtures/postgrest.ts`** (not in the files table) learned `alias:column->>key` in a select, for the records' reference.

## Session log
### 2026-12-25
- Order confirmed from the roadmap: 06c is next, depends only on 06b, and 07 runs last in R1a "so the import uses the final lead model". 06c is about 1.5 weeks and touches the database, the mailer and three screens, so it isn't too small to plan alone.
- Done: read the SDLC skill, PRD v1.2 (§4.3, §6.3, §7.5, §9.2, §11.4, §13), the technical design, 04's and 05's notes for 06, their migrations and screens, and 06b's branch at `a9b0edd`. Wrote intent, spec and plan.
- Checked on a scratch Postgres 16 with a trial migration (not kept, not hosted): results are in the spec under "Decisions".
- Not checked: Amazon's behaviour with the bounce address, and whether `pulsebay.in` is verified there. Only Sankar can see AWS.
- No application code, migration or test written. No email sent. 06b's branch not touched.
- Decisions proposed: T1–T9, C1–C5 (coordinator); F1–F7 and Q1 (Sankar).
- Next step: approval of the documents. Code waits until the coordinator says that 06b has merged.
- The coordinator (not Sankar) approved the intent, spec, plan, T1–T9 and C1–C5 on 2026-12-25, subject to Sankar's answers on F1–F7. C4's "how" step depends on F7. F1–F7 and Q1 put to Sankar the same day. Turning on any of the three switches in production stays with Sankar.
- Code still waits: 06b hasn't merged and holds the schema lock.
- Sankar approved F1–F7, all as recommended (decision card, 2026-12-25), so C4 stands. Only 06b is still awaited before step 0 can finish.
- Sankar answered Q1 (decision card, 2026-12-25): `hello@pulsebay.in` is read every working day. No design change.
- **Step 0, go-ahead.** 06b merged (PR 34, `ff0d764`) after a fully green dev run, and the coordinator passed the schema lock to 06c and said to build. `main` merged into this branch. Nothing outside `sdlc/` changed between `a9b0edd`, which the spec was written against, and `main`, so the spec stands as written.
- Baseline on the merged code: lint and typecheck 0 errors; unit tests, build and hook tests (1,223) pass; database 1,096 passed, every migration twice. E2e was not run here: the code is the same as `main`, and PR 34's checks were green on it.
- **Step 1, the record.** Red: `column "about_id" of relation "email_outbox" does not exist`, and no staff policy. Built: 1,103 database checks pass, every migration twice.
- **Step 2, the job, claiming and the warning.** Red: an instant email ended `too_late` at any hour, nothing was claimed, and the job still had 06b's schedule. Built: 1,124 pass. 06b's checks are unedited except C1.
- **Step 3, approval emails.** Red: no record after a request, and `set_instant_emails` missing. Built: 1,153 pass; 04's checks and race unedited.
- **Step 4, sending and "how".** Red: `sent_how`, `record_proposal_sent`, `email_proposal`, `email_proposal_again` and `proposal_email_state` missing. Built: 1,221 pass; 05's checks and race unedited. `proposal_email_state` takes about 3 ms for one proposal, and for one sender's problems, with 2,400 emails (limit 10 ms).
- Corrections to my own new tests, each in its own `test:` commit: a query can't see its own claim, an alias clash, the race's proposal looked up in a query of its own, and the payload's lines in order. No assertion was loosened.
- **Step 5, the three emails.** Red: `unknown kind of email`, and `effect` and `emailText` missing (17 of 81 mailer tests, 17 of 17 wording tests). Built: all pass. Screenshots at 900 and 390 px sent to the coordinator.
- **Step 6, "How did you send it?".** Red: 27 of 533, each for no group named "How did you send it?", no "Sent by …" words, or a call to `mark_proposal_sent` instead of `record_proposal_sent`. Built: 533 pass.
- **Step 7, "Send by email".** Red: 39 of 47: no "Send by email", no status line, no "Email it again". The other 8 are step 6's, and the cases where the page must stay as it was. Built: all pass, `ProposalPage.test.tsx` unedited.
- **Step 8, the warning on Home.** Red: 8 of 9 (no link; the check is never asked). The ninth, a landlord sees nothing, was already true. Built: all pass, `Home.test.tsx` and `EmailWarning.test.tsx` unedited.
- **Step 9, Settings.** Red: 12 of 43, each for a missing card, button or reference. Three "reads as words" cases already passed, because step 7 added those words. Built: 53 pass; 06b's cases unedited, only the shared set-up gained a `settings` option.
- **Step 10, the hosted row, e2e and README.** Red: 4 of 148 hook and tool tests: 13 rows in the workflow where 14 are expected. C5's two files are both test files, so they changed together. Built: 148 pass. Home and Settings make no new database function call on load (the new reads are GETs), so `web/e2e/csp/read-rule.ts` needs no new line.
- **Local e2e, whole suite** (Docker, Supabase images from Docker Hub): 626 passed, 1 failed, 5 not run after it. The failure is `team.spec.ts` step 1, known in this workspace since 06a (the `admin` function's container can't fetch its package here). The pull request's run covers it.
- **The new screens on a real local stack** (a throwaway script, not kept): with proposal emails set to Clients by SQL, a draft was emailed from the page. The version became sent with `sent_how = app`, the record was queued with the note, "Sending…" turned into the result by itself, "Email it again" warned about two copies, and Home showed the warning. Seen at 1280 and 390 px with no sideways scroll. No email could leave: the stack has no mailer address.
- **Step 11, review** in `REVIEW.md`'s three passes, over the whole diff, with a security pass on the migration and the mailer.
  - *Security, no Important finding.* A browser can choose only the version, the date and a note of up to 500 characters: the address is read under the lead's lock and the content is built from the saved version. The mailer's kinds, the switch and the address are checked when queueing and when claiming. The builders, the trigger function and the address checks have no grants. Staff read `proposal` records only, landlords none.
  - *Accepted:* a staff member can change a lead's email and send a ready proposal there, as F3 approved. The lead's history, the audit log and the record name them, and 5 emails per version is the limit.
  - *Bugs, fixed:* a real address in the e2e helpers (the hygiene check found it); a toast outliving its test page; a warning on Home whose icon sat on its own line on a phone; a reason too long for the records on a desktop; two main buttons in one panel.
  - *Nits, left:* the Sent panel still says "marked it sent" for a version emailed from here, above "Emailed to …"; the draft panel's sentence still names only copy and print.
  - *Compliance:* no `build:` commit touches a test path and no `test:` commit touches source. The only existing tests changed are C1 to C5.
- After the review: lint and typecheck 0 errors, unit 1,019 passed, hooks 1,244 passed, build exit 0, database 1,221 passed (migration unchanged since). One unit run under heavy load failed `Layout.test.tsx` "a landlord: nothing is read"; it passed alone and in the next full run, and this branch doesn't touch it.
- **Step 12, dev proof (2026-12-27).** Sankar verified `hello@pulsebay.in` in Amazon SES as an email address, not the whole domain; whether feedback forwarding is on for `mail.pulsebay.in` is asked, not confirmed (it is Amazon's default). The night's dev run (52027589448) had finished, green, and pull request 41's checks were green on `d883d77`.
  - Migrate dev: the preview (52049371862) listed only `20261225000013_instant_emails.sql`; it was then applied (52050399018), with none left. It can't be edited from here on. Deploy dev functions: `admin` and `mailer` (52050508046).
  - Dev regression from the branch at `d883d77` (52050576954): 647 passed, 14 of 14 hosted rows, parity 0 differences, leads list 1.9 s, Home 1.4 s. Summary in `evidence/`.
  - Not proven: that a bounced proposal reaches `hello@pulsebay.in`, and how the three emails look in a real inbox. The hosted rows prove only that SES accepted them.
  - After that run, only documents changed on this branch (this log, the evidence and `main`'s own).
- **Step 13, merge and close (2026-12-27).** Pull request 41 merged as `d443f98`, every check green on `30449d7`. The closing dev run from `main` (52053046527) is green: 647 passed, 14 of 14 hosted rows, leads list 2.6 s, Home 2.1 s. Summary in `evidence/`. Roadmap and architecture notes updated; the schema lock and the architecture lock are free.
  - Left, so step 13 stays unticked: Sankar runs "Update staging" (06c's migration and `mailer`), then the staging regression.
  - Before the switches go on in production: see the three emails in real Gmail and Outlook inboxes, and a real bounce arriving at `hello@pulsebay.in`.
- **Follow-up, the bounce mailbox (2026-12-28).** Sankar's bounce test on staging: the app emailed `bounce-test-1a@pulsebay.in` and Amazon put that address on its suppression list, so Amazon saw the bounce, but nothing reached `hello@pulsebay.in`. Feedback forwarding is on. Google's log shows neither the test address nor `mailer-daemon`. `hello@` is delivered through a Google Group, and users report that Google Groups refuse Amazon's bounces, whose return address is empty. Likely cause, not proven.
  - Change: migration `20261228000014_bounce_mailbox.sql` moves `proposal_bounce_to` to an ordinary mailbox. The mailbox is the one open value, written `BOUNCE_MAILBOX` in the migration, the test and README. A new check refuses anything that isn't a Pulsebay address, so the branch can't go green until it is filled in.
  - Test change **C6** (needs the coordinator's approval): three checks in `tests/instant-emails.sql` that expected `hello@pulsebay.in` as the bounce address expect the new mailbox, exactly as strictly.
  - Red: the switches check, with the old address still set. With the placeholder, only the new check fails. With a made-up mailbox in a scratch copy, everything passes, every migration twice.
  - Waits for: Sankar's choice, a test bounce arriving in that mailbox, and a slot agreed with 08 (dev and staging tests).
  - **Mailbox: `sankar@pulsebay.in`.** Amazon's simulated bounce, sent from that address in the Amazon SES console, arrived there, in spam (Sankar, 2026-12-28). The coordinator suggested this mailbox and told Sankar it will be used unless Sankar objects. It needs a Gmail filter that keeps bounces out of spam.
  - **Merged and on dev (2026-12-28).** The coordinator approved C6 and the schema lock. Migrate dev previewed and applied only `20261228000014_bounce_mailbox.sql` (52246902653, 52248267771). Dev regression from the branch at `08a801d` (52248373031): 651 passed, 14 of 14 hosted rows, with Supabase's old keys already off on dev. Pull request 52 merged as `8373ace`; `main` had moved by documents only (PR 53). Summary in `evidence/`.
  - Left: one "Update staging" together with PR 54, then the bounce test from the app on staging (switch to Clients, a made-up lead with `bounce@simulator.amazonses.com`, then back to Off).
  - **Bounce test from the app: passed (Sankar, 2026-12-28, 16:18 IST).** After "Update staging" (52277935302), a proposal to Amazon's bounce address was emailed from staging and the bounce reached the new mailbox. Sankar set proposal emails back to Off.
  - Step 13 is done: 06c's staging regression was green on 2026-12-28 (52237935207, run by 08), and the owner confirmed that the test emails arrived and read well. The full staging run with the new bounce address is 08's next one.
