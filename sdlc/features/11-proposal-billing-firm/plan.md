# Plan: Name the billing firm on every proposal (11)
Spec: ./spec.md · Status: approved by the project coordinator · 2026-12-28 · Branch: `claude/project-thread-1an59d`
Locks: schema, after PR 54 merges. Architecture: a short note at close-out (email content and the new refusal).

One session. Each step has a `test:` commit that fails for the stated reason, then a code commit that touches no test path.

- [x] **0. Go-ahead.** Coordinator: documents, T1 to T4, C1 to C7. Sankar: the client wording. Build on top of PR 54's branch point once it has merged; until then, work that doesn't overlap.
- [x] **1. Migration (AC-5 to AC-8).** `supabase/migrations/20261228000016_proposal_billing_firm.sql`; tests in a new `tests/billing-firm.sql`, plus `tests/run.sh`, C4 and C5. Red: `function billing_firm_on does not exist`; a version without a firm is sent. Proof: `npm run test:db`, every migration twice.
- [x] **2. Mailer (AC-3, AC-4).** `supabase/functions/mailer/render.ts`; C6. Red: "Billed by" is missing. Proof: `node --test tests/tools/mailer-render.test.mjs` and `mail-text.test.tsx`.
- [x] **3. Copy text, printable page, editor, refusal (AC-1, AC-2, AC-4 to AC-6).** `text.ts`, `data.ts`, `email.tsx`, `PrintPage.tsx`, `ProposalPage.tsx`, `ProposalEditor.tsx`; C1 to C3, C7. Proof: `npx vitest run src/staff/proposals`.
- [x] **4. Full suite and review.** Every command in `CLAUDE.md`; e2e in CI. `REVIEW.md`'s three passes. PR with the AC → test → result table. Screenshots of the page and the email go to the coordinator.
- [x] **5. Dev proof.** Slot agreed with "Let super admins approve own requests" and "Move to the new Supabase keys". Migrate dev, Deploy dev functions, dev regression from the branch; merge before the next nightly.
- [x] **6. Tell the coordinator, merge, close.** The owner runs "Update staging" (one migration and the mailer), then the staging tests. Docs: roadmap row 11, architecture note, go-live checklist (told to its thread).

## Risks
| Risk | Mitigation |
|---|---|
| Overlap with PR 54 (`render.ts`, `ProposalPage.tsx`, `ProposalEditor.tsx`, `instant-emails.sql`) | wait for its merge before steps 1 to 3 touch those files |
| Email and Copy text drift apart | the existing comparison test covers every case |
| The new refusal blocks a real proposal | all five locations have a firm; the message says who fixes it and where |

## Deviations from plan
- Built from `main` before PR 54 merged, on the coordinator's OK. A trial merge with PR 54 has no conflict.
- `web/src/fixtures/postgrest.ts` (the tests' fake database) learned to answer an embedded table.
- The mailer refuses a location that is present without a firm. A location missing altogether can't come from the database, and an existing wording test covers that shape, so it still prints without a firm.
- `scripts/restore-test/made-up-data.sql`: the restore test's made-up locations get a billing firm, because its data marks proposals sent. Found by CI, which rehearses that test; not in the plan's file list.

## Session log
**2026-12-28, go-ahead.** Coordinator: documents, T1 to T4, C1 to C7, FR-3. Sankar: "Yes, use this wording" (decision card, 08:16 UTC). He also said that billing will slowly move to Pulsebay Private Limited; AC-5's tests cover a location that moves.

**2026-12-28, step 1 red:** `function billing_firm_on(uuid, date) does not exist`; versions without a firm were sent ("not refused, changed"); `billed_by` missing from the email content and the sample; emailing again not refused. **Green:** 1,235 database checks, every migration twice.

**Steps 2 and 3 red:** 2 mailer cases (the sentence and firm missing; "Missing expected rejection") and 15 web cases (texts missing, `billedBy is not a function`, the old column list). **Green:** unit 1,036, hooks and tools 1,313, lint and typecheck 0, build.

**Review, three passes over the full diff.** No Important finding.
- *Bugs:* every sending route writes `sent_at` in one update, so the trigger sees them all; dates are India dates on both sides; first and last days are included. Nit, accepted: a page already open when a super admin changes a firm may show the old one for up to 20 seconds, as for addresses. The email always reads the database.
- *Security:* no new grant, policy or table; the four inner functions are closed to every API role (tested); the browser asks for the firm's name and dates only; the refusal names a location and a date, nothing about a client. The firm's name is escaped and can't add a line.
- *Compliance:* `test:` and `build:` commits kept apart; no expectation weakened; the migration is additive and safe to run twice.

**First CI run (`d2b1ac5`):** the restore rehearsal failed with the new refusal; fixed as under Deviations, 27 of 27 locally.

**Added at the coordinator's request:** tests that standard terms over several lines keep their lines in Copy text, the email (HTML and text) and the printable page. All three already did. The builder's preview ran them together (red: no `whitespace-pre-line`); fixed. For the close-out: a roadmap row for the company's details as a fixed line that can't be emptied.

**PR 54 merged; `main` brought in with no conflict.** Its migration replaces none of the functions this one does. On the merged branch: 1,254 database checks, every migration twice; unit 1,043; hooks and tools 1,316; restore rehearsal 27; lint and typecheck 0; build. The commits made after the review (restore data, preview lines, their tests) were read against `REVIEW.md`: no finding.

**Step 5, dev proof.** PR run 52257394747 green on `846c4bb`, e2e included. Then Migrate dev (52259013047: one migration, none left), Deploy dev functions (52259139204) and the full dev regression (52259233436): everything passed, parity 16 of 16 migrations with 0 differences. Leads list median 2,518 ms, inside the 3 s limit but slower than the previous run's 1,607 ms; this change doesn't touch that page. Summary in `evidence/`.

**Step 6.** Merged as PR 58 (`1bbd3d6`) after a green run on `4f594e6`. Close-out documents: roadmap rows 11 and 12, architecture notes.

**Staging proof.** Sankar ran "Update staging". The full staging regression on `3fcdffa`, which includes PR 58, is green: 670 passed, 0 failed, 14 of 14 hosted rows, parity 16 of 16 migrations with 0 differences (run 52299947745, `evidence/S-main-52299947745-summary.md`).

**Handoff:** closed. It reaches production with release 1a. Row A16 of the go-live checklist is closed in the release's own work.
