# Plan: Name the billing firm on every proposal (11)
Spec: ./spec.md · Status: approved by the project coordinator · 2026-12-28 · Branch: `claude/project-thread-1an59d`
Locks: schema, after PR 54 merges. Architecture: a short note at close-out (email content and the new refusal).

One session. Each step has a `test:` commit that fails for the stated reason, then a code commit that touches no test path.

- [ ] **0. Go-ahead.** Coordinator: documents, T1 to T4, C1 to C7. Sankar: the client wording. Build on top of PR 54's branch point once it has merged; until then, work that doesn't overlap.
- [ ] **1. Migration (AC-5 to AC-8).** `supabase/migrations/20261228000016_proposal_billing_firm.sql`; tests in a new `tests/billing-firm.sql`, plus `tests/run.sh`, C4 and C5. Red: `function billing_firm_on does not exist`; a version without a firm is sent. Proof: `npm run test:db`, every migration twice.
- [ ] **2. Mailer (AC-3, AC-4).** `supabase/functions/mailer/render.ts`; C6. Red: "Billed by" is missing. Proof: `node --test tests/tools/mailer-render.test.mjs` and `mail-text.test.tsx`.
- [ ] **3. Copy text, printable page, editor, refusal (AC-1, AC-2, AC-4 to AC-6).** `text.ts`, `data.ts`, `email.tsx`, `PrintPage.tsx`, `ProposalPage.tsx`, `ProposalEditor.tsx`; C1 to C3, C7. Proof: `npx vitest run src/staff/proposals`.
- [ ] **4. Full suite and review.** Every command in `CLAUDE.md`; e2e in CI. `REVIEW.md`'s three passes. PR with the AC → test → result table. Screenshots of the page and the email go to the coordinator.
- [ ] **5. Dev proof.** Slot agreed with "Let super admins approve own requests" and "Move to the new Supabase keys". Migrate dev, Deploy dev functions, dev regression from the branch; merge before the next nightly.
- [ ] **6. Tell the coordinator, merge, close.** The owner runs "Update staging" (one migration and the mailer), then the staging tests. Docs: roadmap row 11, architecture note, go-live checklist (told to its thread).

## Risks
| Risk | Mitigation |
|---|---|
| Overlap with PR 54 (`render.ts`, `ProposalPage.tsx`, `ProposalEditor.tsx`, `instant-emails.sql`) | wait for its merge before steps 1 to 3 touch those files |
| Email and Copy text drift apart | the existing comparison test covers every case |
| The new refusal blocks a real proposal | all five locations have a firm; the message says who fixes it and where |
