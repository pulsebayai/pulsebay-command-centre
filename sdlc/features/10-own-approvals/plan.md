# Plan: Super admins approve their own requests (10)
Spec: ./spec.md · Status: approved by the project coordinator, 2026-12-28 · Branch: `claude/project-thread-awfpzh`
Locks: schema lock after PR 52 merges; architecture lock for step 5.

## Files that change
| Path | Why |
|---|---|
| `supabase/migrations/20261228000015_own_approvals.sql` (new) | FR-1 to FR-4 |
| `supabase/functions/mailer/render.ts` | FR-4 wording |
| `web/src/staff/approvals/ApprovalsPage.tsx`, `approvals/data.ts` | FR-3, FR-5 |
| `web/src/staff/leads/LeadFlag.tsx`, `web/src/staff/proposals/{sheets,ProposalPage,ProposalEditor,ProposalsCard}.tsx` | FR-5 |
| `web/src/staff/pages/Home.tsx`, `web/src/staff/Layout.tsx` | FR-3 (call only) |
| Tests in the spec's table, `tests/tools/mailer-render.test.mjs` | AC-1 to AC-9 |
| `sdlc/product/roadmap.md`, `architecture.md`, `sdlc/releases/super-admin-rule.md` (rule 2's reason) | step 5 |
| `sdlc/features/10-own-approvals/**` | documents, evidence |

## Steps
- [ ] 1. Database: failing tests (AC-1 to AC-7, AC-9), each checked for its stated reason, then the migration. Proof: `npm run test:db`.
- [ ] 2. Mailer: failing test for the new wording, then `render.ts`. Proof: `npm run test:hooks`.
- [ ] 3. Screens: failing unit tests, then the code. Proof: `npm test`, lint, typecheck, build.
- [ ] 4. Browser tests. Proof: the pull request's e2e job.
- [ ] 5. Documents, review against REVIEW.md in three passes, pull request, green CI.
- [ ] 6. In an agreed slot: check that no dev run is in progress, bring main in, Migrate dev (preview, then apply), Deploy dev functions, full dev regression. Not after 23:00 IST.
- [ ] 7. Tell the coordinator, merge before the next nightly, hand over for Update staging (one migration, `mailer`), then the staging regression.

## Risks
- Step 1 is the riskiest: it replaces `decide_approval` and three email functions. Each copy is compared line by line with the version it replaces, so only the intended lines differ.
- PR 52 and PR 53 touch the same area (email tests, the super admin page). Main is brought in after they merge.
- **Rollback:** a new migration that puts the check back. The old constraint can't return once a self-decided request exists; the check in the function can.

## Proof of done
Every AC has a test in the regression suite, one green dev and one green staging run copied into `evidence/`.

## Deviations from plan

## Session log
**2026-12-28, documents.** The code, tests and emails were read; no code changed. The first look's list was right. It missed the 9 am email's count, the texts in the proposal editor and Proposals card, and that a self-decision would email the requester. Handoff: waits for the coordinator's approval.

**2026-12-28, approval.** The project coordinator approved the three documents, T1 to T4, the changes to existing tests and both locks (schema lock after PR 52 merges), under Sankar's messages of 2026-12-24 (full control to the coordinator; technical, CI and architecture decisions). The functional choice is Sankar's own, on the card of 2026-12-28. Condition: `decide_approval` itself, not only the trigger, refuses a super admin whose access is off, with a test. Asking and approving stay two steps.
