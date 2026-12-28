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
- [x] 1. Database: failing tests (AC-1 to AC-7, AC-9), each checked for its stated reason, then the migration. Proof: `npm run test:db`.
- [x] 2. Mailer: failing test for the new wording, then `render.ts`. Proof: `npm run test:hooks`.
- [x] 3. Screens: failing unit tests, then the code. Proof: `npm test`, lint, typecheck, build.
- [x] 4. Browser tests. Proof: the pull request's e2e job.
- [x] 5. Documents, review against REVIEW.md in three passes, pull request, green CI.
- [x] 6. In an agreed slot: check that no dev run is in progress, bring main in, Migrate dev (preview, then apply), Deploy dev functions, full dev regression. Not after 23:00 IST.
- [x] 7. Tell the coordinator, merge before the next nightly, hand over for Update staging (one migration, `mailer`), then the staging regression.

## Risks
- Step 1 is the riskiest: it replaces `decide_approval` and three email functions. Each copy is compared line by line with the version it replaces, so only the intended lines differ.
- PR 52 and PR 53 touch the same area (email tests, the super admin page). Main is brought in after they merge.
- **Rollback:** a new migration that puts the check back. The old constraint can't return once a self-decided request exists; the check in the function can.

## Proof of done
Every AC has a test in the regression suite, one green dev and one green staging run copied into `evidence/`.

## Deviations from plan
- `web/src/staff/pages/Home.tsx` and `Layout.tsx` needed no change: both read the count from `approvals/data.ts`.
- `web/e2e/specs/approvals-access.spec.ts` changed too: it used the count helper that left out own requests.
- The floor in `tests/db-junit.mjs` stays at 897, as in the last features.

## Session log
**2026-12-28, documents.** The code, tests and emails were read; no code changed. The first look's list was right. It missed the 9 am email's count, the texts in the proposal editor and Proposals card, and that a self-decision would email the requester. Handoff: waits for the coordinator's approval.

**2026-12-28, approval.** The project coordinator approved the three documents, T1 to T4, the changes to existing tests and both locks (schema lock after PR 52 merges), under Sankar's messages of 2026-12-24 (full control to the coordinator; technical, CI and architecture decisions). The functional choice is Sankar's own, on the card of 2026-12-28. Condition: `decide_approval` itself, not only the trigger, refuses a super admin whose access is off, with a test. Asking and approving stay two steps.

**2026-12-28, steps 1 to 4.**
- Red, database: 17 checks. `approval_self` refused each decision ("You can't decide your own request…"), so nothing was kept, logged or emailed; `approval_self_guard()` was missing; the 9 am count was 1 where 2 is expected. Green from the start, as guard rails: a fresh code and a reason for an own request, and every refusal of staff and of a super admin whose access is off (the coordinator's condition: `is_super()` reads only active accounts).
- Red, screens and email: 19 unit tests on the old texts, counts and missing buttons, and `data.approvers is not a function`; the two email tests on the old subject.
- One mistake in my new tests, corrected: a check read the email's record in the same statement as the decision, which can't see it yet.
- One test was written after its code: "You can now send proposal …" on an own proposal request.
- Green locally: lint, typecheck, build, hooks and tools 1,312, database 1,240 with every migration run twice. Unit tests: 1,031, then the one above.
- The four replaced functions were compared with the versions they replace: only the intended lines differ.

**2026-12-28, review of the full diff against REVIEW.md.**
- *Bugs:* none open. Checked: the other super admin deciding first, a passed date, a sole super admin ("You can decide it"), an "asked" email still waiting when the request is decided (skipped as before), an own approval cancelled later when that person's access is off (the trigger looks only at decisions).
- *Security:* no new grant, policy or browser-callable function. `approval_self_guard()` can't be called by any API role. Staff stay refused twice. Refusal texts quote no personal data.
- *Compliance:* migration additive and safe to run twice; test and build commits are separate; no test skipped or loosened.

**Handoff:** pull request open as a draft. Next: green CI, then dev after PR 52 merges, in a slot agreed with "Build instant approval and proposal emails" and "Move to the new Supabase keys".

**2026-12-28, dev proof.** Main (with PR 52) was brought in. CI on `a239925` is green (run 52250813084; e2e 637 passed). Migrate dev previewed only `20261228000015_own_approvals.sql`, then applied it (run 52252416725), and Deploy dev functions ran (52252616636). The full dev regression on `a239925` is green at the first attempt: 652 passed, 0 failed, 14 of 14 hosted rows, 15 of 15 migrations, no parity differences (run 52252813715, `evidence/D-branch-52252813715-summary.md`). Both new browser tests of an own request passed there. After that run only documents changed: main's checklist (PR 55) and this close-out.

**Handoff:** merge after a green run on the last commit. Then Sankar runs "Update staging" once, for `20261228000014` and `20261228000015` plus `mailer`; then the staging regression, the checklist's row A13 and the roadmap status.

**2026-12-28, close-out.** Merged at 08:29 UTC (PR 54, `4ecddd9`) after a green run on its last commit. Staging has the migration and the mailer, and its full regression is green: 670 passed, 0 failed, 14 of 14 hosted rows, 16 of 16 migrations, no parity differences (run 52299947745 on `3fcdffa`, a branch commit that contains PR 54). Both browser tests of an own request passed there. The summary is kept once, in `sdlc/features/08-supabase-new-keys/evidence/S-branch-52299947745-old-keys-off-summary.md`. The go-live checklist's row A13 is closed by the release thread. Nothing is open.
