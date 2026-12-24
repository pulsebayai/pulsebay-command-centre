# Plan: Proposal outcomes (05b)
Spec: ./spec.md · Status: approved (project coordinator, 2026-12-24) · Date: 2026-12-24
Branch: `claude/project-thread-rxfou6` (the project thread's branch; the roadmap's `feat/05b-proposal-outcomes` was never pushed). Locks: none needed.

**Working method.** No role agents (Sankar, 2026-12-24): one session does the work. Separation is kept through commits. Each step has a `test:` commit whose new tests fail for the stated reason, then a `build:` commit that touches no test path. The review in step 7 is a separate pass against `REVIEW.md`.

## Files that change
| Path | New/mod | Why | Step |
|---|---|---|---|
| `web/src/staff/proposals/data.ts` | mod | FR-1 hooks | 1, 5 |
| `web/src/staff/proposals/outcomes.tsx` | new | three sheets | 1, 2 |
| `web/src/staff/proposals/sheets.tsx` | mod | export `codedOf`, `Refusal`, `useRereadClose` | 1 |
| `web/src/staff/proposals/ProposalPage.tsx` | mod | actions, sheets, copy panel, AC-10 | 1, 2, 3 |
| `web/src/staff/proposals/ProposalEditor.tsx` | mod | "Discard", re-priced note | 2, 6 |
| `web/src/staff/proposals/AcceptedStrip.tsx` | new | S-L-ACCEPTED | 4 |
| `web/src/staff/proposals/ProposalsCard.tsx`, `status.tsx` | mod | AC-10 on the card | 3 |
| `web/src/staff/leads/LeadDetail.tsx` | mod | exports, strip | 1, 4 |
| `web/src/staff/pages/Home.tsx` | mod | AC-12 | 5 |
| `web/src/staff/proposals/outcomes.test.tsx` | new | tests | 1–3, 6 |
| `web/src/staff/proposals/AcceptedStrip.test.tsx` | new | tests for the strip and the card line | 4 |
| `ProposalPage.test.tsx`, `ProposalsCard.test.tsx` | mod | P1–P6 only | 1–4 |
| `web/src/staff/pages/Home.test.tsx` | mod | new `describe` only | 5 |
| `web/e2e/specs/proposals-outcomes.spec.ts` | new | e2e | 7 |
| `sdlc/features/05b-proposal-outcomes/**` | new | documents, evidence | all |

## Migrations
None.

## Steps
"Proof" always includes lint and typecheck with 0 errors.

- [x] **0. Go-ahead.** Spec and plan approved; Sankar's OK for P1–P6. Without that OK, steps 1–4 can't go green, because P1–P6 assert the opposite.
- [x] **1. Accept and decline.** `AcceptSheet`, `DeclineSheet`, "Accepted" and "Declined" on S-P-SENT, "Mark won" on S-P-ACCEPTED, "Make changes" on S-P-DECLINED, the copy panel for both.
  - The buttons' condition is `status === "sent" && version_no === latest_sent_version_no`, not `is_current` (a later draft makes the sent version non-current).
  - The page's `OpenSheet` type gains `accept`, `decline`, `won`; `doneAndFocus` handles focus.
  - Red: `outcomes.test.tsx` can't import `./outcomes`; P2–P4 fail on the missing buttons. Proof: `npx vitest run src/staff/proposals`.
- [x] **2. Discard.** `DiscardSheet`; the editor takes an `onDiscard` prop and shows the button only on a saved draft; the panel button per B3. After discarding a later version, re-read the versions, then navigate to `/versions/{m}` with `{ focus: "h1" }`, as `MakeChangesSheet` does.
  - Red: no "Discard" button (P1 and new cases). Proof: as step 1.
- [x] **3. Later version of an accepted proposal (AC-10).** In `ProposalView`, `send_blocker === "accepted"` picks the read-only view; `StatusPanel` replaces the panel after the status switch, as `unsentClosed` does; card line and badge.
  - Red: P5 and new cases find "Draft". Proof: as step 1.
- [x] **4. Accepted strip (AC-11).** Red: P6 and new cases. Proof: `npx vitest run src/staff/proposals src/staff/leads`.
- [x] **5. Home rows (AC-12).** Red: new cases find "Approved by" without the proposal. Proof: `npx vitest run src/staff/pages`; every existing Home case passes unedited.
- [x] **6. Re-priced note (AC-13).** Reads the source version's lines and the new lines' tariffs only when `version_no > 1` and `updated_at === created_at`. Red: no `status` note. Proof: `npx vitest run src/staff/proposals`.
- [x] **7. e2e, full suite, review.** Write the five e2e tests and check they are red against `main`'s app where a local stack is available, else record the reason. Then every command in `CLAUDE.md`, the three review passes, and fixes test-first. Open the PR with the AC → test → result table. CI must be green, under 10 minutes or explained.
- [x] **8. Dev proof.** Dispatch the dev regression from the branch (the new e2e must hold on dev's data). Copy both run summaries to `evidence/`.
- [x] **9. Merge and close.** Sankar merges. Then a docs PR on `main`: roadmap 05b shipped, final session log. Tell 06a's thread that Home is free.

## Risks
| Risk | Mitigation |
|---|---|
| Buttons keyed on the wrong field hide "Accepted" when a later draft exists (most likely mistake) | AC-1 has its own case, plus the fifth e2e test |
| `ProposalPage` importing `LeadDetail` pulls the lead page into its chunk or makes an import cycle | `LeadDetail` imports only `ProposalsCard` and `data`, so there is no cycle; check the build's chunk sizes. If it grows noticeably, move `WonSheet` to its own file as a logged deviation |
| Unsaved edits are lost when discarding a draft | Intended; the sheet says it can't be brought back |
| Existing tests break beyond P1–P6 | Stop and ask; never edit them |

**Rollback:** revert the merge commit. There is no schema change, and recorded outcomes stay valid because 05a's screens already show them.

## Proof of done
Every AC maps to a test in the spec's table and passes; baseline on 2026-12-24 at `1f7b52e`: 739 unit tests pass and typecheck is clean. The full regression suite is green in CI and on dev; no existing test changed except P1–P6.

## Deviations from plan
- Steps 1–3 and steps 4–6 each went through as one red `test:` commit and one `build:` commit (the grouping rule in `CLAUDE.md`).
- The strip and card-line tests are in their own file, `AcceptedStrip.test.tsx`, because they render the lead page, not the proposal page.
- `ProposalPage` imports `WonSheet` from `LeadDetail` as planned; the build keeps them as separate chunks (39 kB and 37 kB), so a proposal page also loads the lead page's chunk.
- AC-12's fallback starts the sentence, so it reads "Version {n} of a proposal" with a capital V. A voided approval's Home row shows the date it was voided, not the date it was approved.
- The e2e tests' red run against `main`'s app was not done: the local Supabase stack can't start here (its container image hosts are outside this workspace's network list). They run in CI.

## Session log
### 2026-12-24
- Done: read the SDLC skill, 05's documents, PRD v1.2 §6.3 and the 05a code; wrote intent, spec and plan drafts.
- Checked: last nightly on `main` green (run 51474625495). Baseline unit tests and typecheck green.
- Sankar approved changing the six existing tests P1–P6 (decision card, 2026-12-24). No other existing test may change.
- Gates: the project coordinator approved intent, spec and plan, B1–B5 and both guesses, with the control Sankar gave them (2026-12-24). List B1 and B2 in the PR description, because they change UX text Sankar approved. Before the dev dispatch, check that no other run is using dev.
- Decisions made: B1–B5 in the spec. Nothing to flag for architecture.md.
- Sankar confirmed B1 and B2 on a card (07:28 UTC), and said technical, CI, regression and architecture decisions don't come to them; only functional ones do (07:26 UTC).
- Built steps 1–6, tests first. Red: 54 unit cases for steps 1–3 and 17 for steps 4–6, each for the missing button, heading or text.
- Checks here: lint and typecheck 0 errors; unit 823 passed (739 before); hook and tool tests 424 (5 `build-target` cases failed once because a build ran at the same moment and held Vite's lock; that file passes 10 of 10 alone); DB checks 897 passed, every migration ran twice; build exits 0.
- Review (three passes against `REVIEW.md`, by the same session, since role agents are off): no Important findings. No migration, grant, policy, workflow or hook change; no existing test changed except P1–P6.
- PR #24. First CI run (51537208088) had one failure, in the new e2e file: the declined test looked for the reason list by its exact label text, which includes the list's options. The test now finds it by role; the app is unchanged. CI run 51538622232 is green (8 min 47 s) and the dev run 51540048750 from the branch is green, both on `c1ffaa0`; summaries are in `evidence/`.
- Gate: merging needs Sankar's explicit OK, which hasn't been given for this PR.
- Next step: PR #19 merges first; then merge `main` into this branch, get a full green run, and merge PR #24 once Sankar OKs it. Then step 9.

### 2026-12-24 (close-out)
- Sankar said "Ok to merge" (08:57 UTC) for PR #19 and then PR #24. After PR #19, `main` was merged into the branch; full CI run 51550651641 was green on `999053c`, and PR #24 merged as `2855ad5`.
- Dev from `main`, run 51552413451: attempt 1 failed one row, the leads list speed (3,987 / 10,946 / 3,001 ms). 05b changes no migration, query or screen of that list, and Home, which reads the same leads, passed in the same run. The failed job was re-run once and attempt 2 is green (1,843 ms). The cause of the slow spell on dev is not known. If the row fails again, treat it as a real problem in the leads list.
- Evidence: CP1 and CP2 (CI), D-branch and D-main attempts 1 and 2 (dev).
- The 06a thread was told that Home is free.
- Next: nothing left in 05b. Sankar's hands-on check of the screens is part of the R1a staging checklist.
