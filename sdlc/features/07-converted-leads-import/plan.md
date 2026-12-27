# Plan: Converted Leads import (07)
Spec: ./spec.md · Status: **dropped, not built** (Sankar chose to type the leads in, F1, 2026-12-27); the technical side had the project coordinator's approval · Date: 2026-12-27
Branch: `claude/project-thread-i6cer4`. Locks: schema (reserved for 07). Architecture: not needed to build.

**Working method.** No role agents: one session does the work. Each step has a `test:` commit whose new tests fail for the stated reason, then a `build:` commit that touches no test path. Steps 1 to 3 also get a recorded red run and a separate security pass.

## Files that change
| Path | New/mod | Why | Step |
|---|---|---|---|
| `supabase/migrations/<date>000014_lead_import.sql` | new | FR-1 | 1–3 |
| `tests/lead-import.sql`, `tests/lead-import-race.sh` | new | DB checks | 1–3 |
| `tests/run.sh`, `tests/rls.sql` | mod | run the new files; C1 | 1 |
| `web/src/staff/leads/import-file.ts`, `import-file.test.ts` | new | AC-1, AC-2, AC-4 | 4 |
| `web/src/staff/leads/ImportPage.tsx`, `import-data.ts`, `ImportPage.test.tsx` | new | the page | 5 |
| `web/src/staff/leads/LeadsPage.tsx`, `LeadsPage.test.tsx` | mod, new | the button | 6 |
| `web/src/main.tsx` | mod | the route | 6 |
| `web/e2e/specs/lead-import.spec.ts` | new | e2e | 7 |
| `web/e2e/csp/csp.spec.ts` | mod | C2 | 7 |
| `README.md` | mod | FR-5 | 7 |
| `sdlc/features/07-converted-leads-import/**` | new | documents, evidence | all |

**Overlap:** none. 09's remaining step (S3) changes no migration and no lead code.

## Migrations
One. Its date is set when step 1 starts. It isn't pushed to dev before the review in step 8.

## Steps
"Proof" always includes lint and typecheck with 0 errors.

- [ ] **0. Go-ahead.** Coordinator: intent, spec, plan, T1 to T8, C1 and C2. Sankar: F1 to F7 and Q1. If F1 is "type them in", stop here: the feature closes with a one-page guide. Otherwise add Q1's headings and words to FR-2, and run every command in `CLAUDE.md` for a baseline.
- [ ] **1. The record and the first-contact figure (AC-16, AC-18 database part).** Tables, triggers, policies, C1, `before` in the view and the function. Red: `relation "lead_imports" does not exist`; a lead contacted before it was added counts as `in_time` and makes the median negative. Proof: `npm run test:db`, every migration twice, `tests/action-list.sql` and `tests/emails.sql` unedited; the restore rehearsal (09) still passes with the new tables.
- [ ] **2. The check (AC-5 to AC-9, AC-11).** Red: `function check_lead_import does not exist`. Near misses as in the spec, one row for each reason, and a row with every reason at once. Proof: as step 1, plus 100 rows against 2,000 leads in under 5 s.
- [ ] **3. The import (AC-11 to AC-17).** The function and the race. Red: `function import_leads does not exist`. After each refusal, a check that leads, history, events and records are unchanged. Proof: as step 1.
- [ ] **4. Reading the file (AC-1, AC-2, AC-4).** Red: `Failed to resolve import "./import-file"`. Proof: `npx vitest run src/staff/leads`.
- [ ] **5. The page (AC-2, AC-3, AC-6, AC-8 to AC-12, AC-18, all states).** Red: `Failed to resolve import "./ImportPage"`. Proof: as step 4. Screenshots at 1280 and 390 px go to the coordinator.
- [ ] **6. Button and route (AC-11).** Characterization of `LeadsPage` first, green. Red: no "Import" button for a super admin. Proof: as step 4, characterization unedited.
- [ ] **7. e2e, C2, README and the full suite.** Red: no such page. Proof: every command in `CLAUDE.md`; e2e locally, with `team.spec.ts` left to CI as in 06c.
- [ ] **8. Review and PR.** The three passes in `REVIEW.md`, with a security pass: can anyone but a super admin read or start an import, can a file's text do anything but be shown, and can a row get round a lead rule? Fixes test first. The PR carries the AC → test → result table.
- [ ] **9. Dev proof.** Check that the night's dev run has finished, run "Migrate dev" (preview, then apply), then the dev regression from the branch. Merge before the next nightly. Copy the summary to `evidence/`.
- [ ] **10. Merge and close.** As `CLAUDE.md`'s "Merging" rule. After a green dev run from `main`: a docs PR with the roadmap (07 shipped, schema lock free) and the spec's architecture changes. Ask Sankar to run "Update staging", dispatch the staging regression, and rehearse the import on staging with a made-up file.

The real import is Sankar's step at the R1a release, not part of this plan.

## Risks
| Risk | Mitigation |
|---|---|
| Real lead data reaches dev, staging, GitHub or a chat | made-up files only; Q1 asks for headings and words, never rows; the real file is opened only in production |
| A wrong import can't be undone | the check, one row first, a backup (spec, "The real import") |
| Replacing 06a's view changes the figure for ordinary leads | 06a's checks run unedited; a check that no other lead is `before` |
| `create_lead` changes later and the import breaks | the import's DB checks run on every PR |

**Riskiest steps:** 1 (06a's view) and 3 (the import). **Rollback:** revert the merge. The tables stay, unused; the `before` state does no harm.

## Estimate
**[Guess]** About 1 week, as the intent says. The unknown is the sheet itself (Q1).

## Proof of done
Every AC maps to a passing test in the spec's table; the full regression is green in CI and on dev; no existing test changed except C1 and C2; the staging rehearsal is done.

## Deviations from plan
None yet.

## Session log
### 2026-12-27
- Done: read the SDLC skill, PRD v1.2 (6.2, 12, 14.2, 14.7), the technical design, the roadmap, 06a's and 06c's notes, and the lead, action list and email migrations. Wrote intent, spec and plan.
- The roadmap and the PRD agree on what 07 covers. The PRD adds an exception queue and a record for each import; both are in the spec. It also gives the size: 20 rows in November. That makes "type them in" a real option, so it is F1.
- The roadmap's open point, whether 07 may add a lead column, is answered by T1: none is needed.
- Checked on a scratch Postgres 16 with a trial migration (not kept, not hosted): results are in the spec under "Decisions". Baseline without it: 1,221 database checks pass.
- Not checked: the real sheet. It wasn't opened or searched for.
- No application code, migration or test written. Dev and staging not touched.
- Next step: approval of the documents. Code waits for step 0.
- The coordinator (not Sankar) approved the intent, spec, plan, T1 to T8, C1 and C2 on 2026-12-27, on condition that Sankar chooses to build. F1 went to Sankar on a card the same day, recommending typing on November's 20 rows, with the size of the tab asked beside it. F2 to F7, the headings and the words wait for that answer.
- If Sankar chooses typing: the one-page guide covers the first-contact reminder every typed lead gets and when the sheet becomes read-only; then the schema lock goes free.
- **Closed.** Sankar chose "Type them in" on the card (2026-12-27). The size of the tab wasn't given, so the choice rests on the PRD's 20 rows. F2 to F7 were never asked; the guide's advice on them (which rows, same-day closing) is a recommendation. Guide: https://claude.ai/artifact/FNELeZVWQdx6Fg5ZjAQ2af. No migration, code or test was written, and the schema lock is free. The steps above stay unticked because they won't be done.
