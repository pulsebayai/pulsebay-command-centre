# Plan: Customer master (14)
Spec: ./spec.md · Status: approved by the project coordinator · 2026-12-29 · Branch: `claude/project-thread-zvgzkl`
Locks: schema (free; taken at step 1). Architecture: a note at close-out (entities, T1, T4, T6).

**Keeping 1a safe.** This feature has a migration, so its code stays on the branch until 1a is live (agreed with the coordinator, 2026-12-29). No dev or staging migration before the coordinator says so. Only documents merge.

One session. Each step has a `test:` commit that fails for its stated reason, then a code commit that touches no test path. Steps 1 to 4 also confirm that each new test fails for that reason and no other (permissions, migration).

## Files that change
| Path | New or changed | Step |
|---|---|---|
| `supabase/migrations/<date>000017_customers.sql` | new | 1–4 |
| `tests/customers.sql`, `tests/customers-race.sh` | new | 1–4 |
| `tests/run.sh`, `tests/rls.sql` | changed (C2, C5) | 1 |
| `web/src/staff/customers/{data.ts,CustomersPage,CustomerPage,EntitySheet,ContactSheet,CustomerFields}.tsx` and their tests | new | 5–7 |
| `web/src/staff/leads/{LeadDetail,LeadForm}.tsx`, `data.ts` | changed | 6 |
| `web/src/staff/proposals/{outcomes,ProposalsCard}.test.tsx`, `web/src/fixtures/**` | changed (C1, C3) | 5, 6 |
| `web/src/staff/Layout.tsx`, `web/src/main.tsx` | changed: menu item, two pages | 5 |
| `web/e2e/specs/customers.spec.ts`, `customers-access.spec.ts` | new | 8 |
| `web/e2e/csp/csp.spec.ts` | changed: the two new pages | 8 |

## Steps
"Proof" always includes lint and typecheck with 0 errors.

- [ ] **0. Go-ahead.** Coordinator: documents, T1 to T8, C1 to C5 (approved 2026-12-29). Sankar: who may undo a win (any staff member, 2026-12-29). Every command in `CLAUDE.md` once, as the baseline.
- [ ] **1. Tables, guards and access (AC-11, AC-12, part of AC-15).** Red: `relation "customers" does not exist`. Proof: `npm run test:db`.
- [ ] **2. Winning, linking and duplicates (AC-1 to AC-4, AC-6).** Red: `function win_lead does not exist`. The race script uses two real sessions, as 04's does. Proof: as step 1.
- [ ] **3. Undo, and the lead functions (AC-5, AC-13).** `tests/leads.sql` passes unedited. Red: `function undo_won_lead does not exist`; a `customer_id` in the payload makes no link.
- [ ] **4. Entities and contacts (AC-7 to AC-10).** Red: functions missing. Proof: as step 1, every migration twice.
- [ ] **5. Customers list and menu (FR-4, FR-6, AC-14).** Needs 15's phone menu first, or "Customers" can't be reached on a phone. Red: no "Customers" link; module not found. Proof: `npx vitest run src/staff/customers src/staff/Layout.test.tsx`.
- [ ] **6. Won sheet, lead form, lead page (FR-1 to FR-5).** C1. Red: `win_lead` is never called; no customer picker. Proof: `npx vitest run src/staff/leads src/staff/proposals`.
- [ ] **7. Customer page (FR-7, FR-8).** Red: module not found. Proof: `npx vitest run src/staff/customers`.
- [ ] **8. Browser tests.** Lead to won to customer page; expansion; undo; landlord refused; 390 px. Proof: `npm run test:e2e:local`.
- [ ] **9. Full suite and review.** Every command in `CLAUDE.md`; `REVIEW.md`'s three passes over the full diff; draft PR with the AC → test → result table; screenshots to the coordinator.
- [ ] **10. After 1a is live, on the coordinator's word.** Merge `main` in, Migrate dev, dev regression from the branch, merge before the next nightly, then ask Sankar for "Update staging".
- [ ] **11. Close.** Architecture notes, roadmap row.

## Risks
| Risk | What we do |
|---|---|
| The branch waits for 1a and drifts from `main` | merge `main` in at each step; only documents and 1a fixes are expected there |
| Replacing `create_lead` changes 1a behaviour | the added lines are the only difference; `tests/leads.sql` and the lead browser tests stay unedited |
| Won gets slower for staff | everything is filled in from the lead; only the note must be typed, as today |
| 15 and 14 both change `Layout.tsx` | 15's phone menu is built first |

## Deviations from plan
None yet.

## Session log
**2026-12-29.** Read the PRD (v1.2), the technical design, architecture.md and the 1a code. The coordinator agreed the order of 1b's features (14 to 21) and the rule on merging. Documents drafted. The question on undoing a win went to Sankar on a decision card.
- The coordinator approved the three documents, T1 to T8 and C1 to C5, with two points for the spec, both now in FR-5 and AC-5: an accepted proposal stays accepted after an undo, and the duplicate check runs when a closed customer is reopened. Sankar chose: any staff member may undo a win, with a reason (11:26 UTC).
- Next: 15's phone menu, then step 1.
