# Plan: Staff action list (06a)
Spec: ./spec.md · Status: draft · Date: 2026-12-24
Branch: `claude/project-thread-mpons9` (this thread's branch; the roadmap's `feat/06-action-list-scheduler` was never pushed). Locks: schema (held). Architecture: not held.

**Working method.** No role agents (Sankar, 2026-12-24): one session does the work. Each step has a `test:` commit whose new tests fail for the stated reason, then a `build:` commit that touches no test path. The database steps (1, 2) also get a recorded red run and a separate security pass, as `CLAUDE.md` requires for migrations and grants.

## Files that change
| Path | New/mod | Why | Step |
|---|---|---|---|
| `supabase/migrations/<date>000011_action_list.sql` | new | FR-1 | 1, 2 |
| `tests/action-list.sql` | new | DB checks | 1, 2 |
| `tests/run.sh`, `tests/rls.sql`, `tests/grants.sql` | mod | run it; C6; new grants | 1 |
| `web/src/staff/actions/data.ts` | new | FR-2 | 3 |
| `web/src/staff/actions/ActionList.tsx`, `OverdueByOwner.tsx`, `FirstContact.tsx` | new | FR-3 | 3, 5 |
| `web/src/staff/actions/*.test.tsx` | new | tests | 3, 5 |
| `web/src/staff/pages/Home.tsx` | mod | cards, error state | 3, 5 |
| `web/src/staff/Layout.tsx` | mod | count | 4 |
| `web/src/staff/settings/data.ts` | mod | T5 | 3 |
| `web/src/staff/settings/Followups.tsx` | mod | FR-4 | 4 |
| `web/src/staff/settings/Followups.test.tsx` | new | characterization | 4 |
| `web/src/staff/leads/LeadDetail.tsx` | mod | AC-17 | 6 |
| `Home.test.tsx`, `Layout.test.tsx`, `LeadDetail.test.tsx` | mod | C1–C4; new cases | 3–6 |
| `web/e2e/specs/action-list.spec.ts` | new | e2e | 7 |
| `web/e2e/specs/leads-flag.spec.ts` | mod | C5 | 3 |
| `sdlc/features/06-action-list-scheduler/**` | new | documents, evidence | all |

**Overlap.** 05b (PR #24) changes `Home.tsx`, `Home.test.tsx` and `LeadDetail.tsx`. 00c (PR #19) shares none of the files above. So the order is PR #19, PR #24, then step 0.

## Migrations
One: `<date>000011_action_list.sql`, from `migration.draft.sql`. The date is set when step 1 starts. It is not pushed to dev before the review in step 8.

## Steps
"Proof" always includes lint and typecheck with 0 errors.

- [ ] **0. Go-ahead.** Coordinator approves intent, spec, plan and C1–C6. Sankar answers F1–F7. PR #19 and PR #24 are merged; merge `main` into this branch and run every command in `CLAUDE.md` for a baseline.
- [ ] **1. The list in the database (AC-1 to AC-11, AC-20).** Write `tests/action-list.sql` first. Red: `relation "action_items" does not exist`. Then copy the draft migration's views and `add_working_days`. Proof: `npm run test:db`, at least 897 plus the new checks, every migration twice.
- [ ] **2. The two functions (AC-11, AC-16's figures, AC-17's refusals).** Red: `function set_lead_check_back does not exist`. The first-contact figures are checked against a hand-worked set of eight leads. Proof: as step 1.
- [ ] **3. The action list card (AC-12, AC-13, AC-18).** Hooks, card, `useAction`, "Your leads" error state, C1–C5. Red: no "Action list" heading. Proof: `npx vitest run src/staff/actions src/staff/pages`.
- [ ] **4. Menu count and Settings texts (AC-14, FR-4).** Write the `Followups` characterization test before touching it. Red: no pill; old texts. Proof: `npx vitest run src/staff/Layout.test.tsx src/staff/settings`; every existing Layout case passes unedited.
- [ ] **5. Super admins' cards (AC-15, AC-16).** Red: no "Overdue by owner" heading. Proof: `npx vitest run src/staff/actions src/staff/pages`.
- [ ] **6. Change check-back (AC-17).** Red: no "Change check-back" button. Proof: `npx vitest run src/staff/leads`.
- [ ] **7. e2e and full suite (AC-19).** Four tests, then every command in `CLAUDE.md`. e2e runs in CI if no local stack can start.
- [ ] **8. Review and PR.** The three passes in `REVIEW.md`, with a security pass on the migration; fixes test first. Open the PR with the AC → test → result table. CI green, under 10 minutes or explained.
- [ ] **9. Dev proof.** Dispatching the regression alone isn't enough: dev needs the migration first. See "Blocker" below. Then dispatch, and copy both run summaries to `evidence/`.
- [ ] **10. Merge and close.** Sankar's explicit OK to merge. After the first green dev run from `main`: a docs PR with the roadmap (06a shipped, schema lock free) and the spec's architecture changes. Tell the coordinator that 06b can start.

## Blocker to settle before step 9
Someone must run `supabase db push --remote` against dev. `CLAUDE.md` lets Claude do it, but this cloud workspace has no Supabase login, and Sankar no longer uses the Ubuntu machine that did. Until it is settled, the nightly on `main` would go red on migration parity after a merge.
- **Recommended:** a manually started GitHub Actions job that pushes migrations to dev only, using a dev-only database secret. It is a CI change, so it belongs in its own small PR after 00c. Sankar would add one secret.
- **Alternative:** Sankar runs one command on a machine with the Supabase login.

## Risks
| Risk | Mitigation |
|---|---|
| A clearing rule hides work that is still due (most serious) | near-miss case per rule; AC-9 compares with the existing views on every run |
| The Home merge with 05b goes wrong | build only after PR #24 merges; its tests stay unedited |
| Date-dependent tests fail on some weekdays | dates relative to `today_ist()`; Sundays and holidays set by the test |
| The view slows down as leads grow | plan check in the DB suite; nightly Home speed row |
| Existing tests break beyond C1–C6 | stop and ask the coordinator; never edit them |

**Riskiest steps:** 1 (the rules) and 9 (the dev push).

**Rollback:** revert the merge commit. The views may stay on dev, unused.

## Estimate
**[Guess]** Within the roadmap's 2 weeks. The database rules are already drafted and tried, which was the largest unknown.

## Proof of done
Every AC maps to a passing test in the spec's table; the full regression suite is green in CI and on dev; no existing test changed except C1–C6.

## Deviations from plan
None yet.

## Session log
### 2026-12-24
- Done: read the SDLC skill, PRD v1.2, the technical design, 04's and 05's hand-offs, PR #24's documents and Home diff, and the code. Wrote intent, spec, plan and the draft migration.
- Checked on a scratch Postgres 16, not on any hosted project: the draft runs twice; all migrations plus the draft re-run cleanly; the seven existing DB check files pass with it applied (the two race scripts and the parity manifest weren't run); no duplicate keys; no mismatch with `lead_overview`, proposal statuses or `working_days_between` on the suite's data plus 2,000 made-up leads.
- No application code or migration written.
- Decisions proposed: T1–T5 (coordinator), F1–F7 (Sankar).
- Flag for architecture.md: the spec's "Proposed architecture changes".
- Next step: step 0.
