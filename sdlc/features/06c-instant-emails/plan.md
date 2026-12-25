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
- [ ] **1. The record (AC-19, AC-20, AC-25, table part).** Kinds, `about_id`, the outbox guard, the staff policy, settings keys, C2. Red: `column "about_id" does not exist`; staff see 0 proposal rows. Near misses: staff reading a digest row, a landlord, `aal1`. Proof: `npm run test:db`, every migration twice.
- [ ] **2. The job, claiming and the warning (AC-3, AC-15, AC-18, AC-20, AC-21).** Replace `emails_tick`, `claim_emails` and `email_warning`; the all-day schedule; C1. Red: an instant email queued at 15:00 fails as `too_late`. Proof: `npm run test:db`, with 06b's other checks unedited.
- [ ] **3. Approval emails (AC-1, AC-2, AC-4 to AC-6, content).** Trigger, content and switch function. Red: no record after a request. Near misses: the asker is a super admin, a disabled super admin, switch off, the mailer call broken, the content broken. Proof: as step 2; 04's checks and race pass unedited.
- [ ] **4. Sending and "how" (AC-9 to AC-11, AC-14, AC-17, AC-19).** `sent_how`, the version guard, `record_proposal_sent`, `email_proposal`, `email_proposal_again`, the view, the race. Red: `function email_proposal does not exist`. Each refusal is followed by a check that the version, lead and outbox are unchanged. Proof: as step 2; 05's checks and race pass unedited.
- [ ] **5. The three emails (AC-2, AC-4, AC-12, FR-2, FR-4).** Red: `unknown kind of email`. Proof: `node --test tests/tools/mailer-*.test.mjs` and the wording test. Screenshots at desktop and 390 px go to the coordinator.
- [ ] **6. "How did you send it?" (AC-17, C4).** Red: no such group in the sheet. Proof: `npx vitest run src/staff/proposals`.
- [ ] **7. "Send by email" (AC-7, AC-8, AC-10, AC-13, AC-14).** Red: no such button. Proof: as step 6, with `ProposalPage.test.tsx` unedited, because its settings have the switch off.
- [ ] **8. Home warning (AC-16).** Red: no warning. Proof: `npx vitest run src/staff/pages`, existing cases unedited.
- [ ] **9. Settings (AC-22 to AC-24).** Red: no "Approval emails" card. Proof: `npx vitest run src/staff/settings`, existing cases unedited.
- [ ] **10. Hosted row, e2e and the full suite (AC-26, C3 to C5).** Red: 13 rows where 14 are expected. Proof: every command in `CLAUDE.md`; e2e in CI if no local stack can start.
- [ ] **11. Review and PR.** The three passes in `REVIEW.md`, with a security pass on the migration and the mailer: can anyone make Pulsebay's address say something that wasn't approved, or reach someone it shouldn't? Fixes test first. The PR carries the AC → test → result table.
- [ ] **12. Dev proof.** Needs owner step 1. Run "Migrate dev" and "Deploy dev functions", then the dev regression from the branch: 14 of 14 rows. Start after the 02:00 IST nightly and merge before the next one, or the nightly on `main` fails its parity check. Copy the summary to `evidence/`.
- [ ] **13. Merge and close.** As `CLAUDE.md`'s "Merging" rule. After the first green dev run from `main`: a docs PR with the roadmap (06c shipped, schema lock free) and the spec's architecture changes. Ask Sankar to run "Update staging", then dispatch the staging regression.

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
