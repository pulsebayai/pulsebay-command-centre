# Plan: Proposals, part 05a
Spec: ./spec.md (Stage 2 gate approved by Sankar 2026-12-21; FR-1 sha256 `121bd29d4b7e44a9a1d6f2550d838d7824c7e49bff575776eb201191f5c5d4b0`) · UX: ./ux.md · Intent: ./intent.md (approved 2026-12-11) · Status: **draft for the architect's plan review and Sankar's plan gate** · Schema lock: 05 (exactly one migration, `20261211000010_proposals.sql`; held until 9a's first green dev proof from `main`, so a fix migration stays possible, then released in 9b, because 05b has no migration; architect review 2026-12-21) · Architecture lock: none (00c holds it)

**How to read this plan.** This branch (`feat/05-proposals`) builds **05a** only, as Sankar approved on 2026-12-21: the whole FR-1 migration with every DB check (outcomes and discard included), the builder, ask for approval, the N7 withdraw text, mark sent, copy text, make changes, the lead's Proposals card, the approvals card line, zero-net, D-6 (a) and (b) (tester's P7–P9), the AC-18 e2e, the landlord refusal and smoke 3c. **05b** (outcome sheets, discard screens, printable page, Home "My requests" proposal rows, the accepted strip) is a later feature with no migration. Steps 1–7 run on this branch; steps 8–9 are checkpoints, the dev push and after-merge work, not builder steps. Every copy string, state ID, SQL text and test row comes from spec.md and ux.md; this plan says where each piece goes and in what order, not what it says.

**Gate answers and FR-1 (planner check, 2026-12-21).**
- Sankar took every recommendation: D-1 offered rent with a fixed deposit per unit, D-2 carry-over, D-3 third sentence, D-4 frozen, D-5 no changes after accepted, D-6 (a) and (b) in 05a, D-7 no outcome after expiry, A-1 one notice per proposal (the longest), A-2 04's notes kept.
- **FR-1 needs no change for any of them.** I checked the FR-1 block in spec.md (its extract hashes to `121bd29d…f5c5d4b0`, as the spec states):
  - D-1: `proposal_write_draft` already uses `v_price` (the offered price) for a months deposit and `t.deposit_paise * v_qty` for a fixed one.
  - D-2 (carry), D-4 (frozen), D-5 (`proposal_accepted`), D-7 (`proposal_expired` for both outcomes), A-1 (`max(notice_months)`) and A-2 (04's functions not re-created, T8) are built as recommended.
- **D-3's third sentence lives in the web code only (FR-4), not in FR-1.** The {SPACE LINE} is a constant in `web/src/staff/proposals/text.ts`, as ux.md §0 gives it: "Prices are valid until {valid until}. Space is subject to availability on a first-come, first-served basis and is reserved only once the security deposit is received. A confirmation, purchase order or token payment doesn't reserve space." FR-1 mentions space only in two SQL comments. No database text, note or refusal carries the line. `text.test.ts` pins all three sentences (Test strategy "Detail: unit tests", D-3 dependent).
- **Nothing for the architect to change in FR-1.** Spec housekeeping only, for the architect or orchestrator before 1c: the spec header still says "Status: draft (Stage 2)" and "schema lock … not yet on `main`" (it is on `main` now, `39ead32`); FR-5's first bullet (merge `docs/04-closeout`) is done (PR #17); the Test strategy header says the gate answers are "not yet answered" (all went as recommended, so no check changes).

## Files that change
| Path | New/mod | Why | Owner | Step |
|---|---|---|---|---|
| `supabase/migrations/20261211000010_proposals.sql` | new | FR-1, byte for byte from the spec block | builder | 1 |
| `web/src/staff/approvals/effect.ts` | mod | FR-3 zero-net "Overall: same as tariff" | builder | 2 |
| `web/src/staff/approvals/data.ts` | mod (one line) | `APPROVAL_REFRESH` gains `"proposals"`, so 04's withdraw (from the proposal page) and decide (in the queue) refresh the proposal reads (architect review, A-R2) | builder | 6 |
| `web/src/staff/proposals/data.ts` | new | FR-2 types, reads, five 05a mutations, `PROPOSAL_REFRESH` | builder | 2 |
| `web/src/staff/proposals/text.ts` | new | FR-4 `proposalText()` and the {SPACE LINE} constant (D-3: three sentences) | builder | 2 |
| `web/src/staff/proposals/status.tsx` | new | the 13 version status badges (word + icon), line-result words and icons (AC-U2) | builder | 2 |
| `web/src/staff/proposals/ProposalsCard.tsx` | new | ux §3 lead-page card (S-LP-*) | builder | 3 |
| `web/src/staff/leads/LeadDetail.tsx` | mod | mount `ProposalsCard`; StageSheet helper text; the Won and Lost sheets' line per waiting proposal request; `REFRESH` gains `"proposals"` | builder | 3 |
| `web/src/staff/approvals/ApprovalsPage.tsx` | mod | ux §9.1 proposal line (one `useProposalRefs` read), §9.3 decision-sheet copy, §9.4 Voided row, §9.6 staff refusal (D-6 (b)) | builder | 3 |
| `web/src/staff/approvals/WithdrawSheet.tsx` | mod | N7 text and placeholder for the three commercial types (ux §7.6) | builder | 3 |
| `web/src/staff/pages/Home.tsx` | mod (`COMING` only) | D-6 (a): drop the "Proposals" card | builder | 3 |
| `web/src/staff/proposals/ProposalEditor.tsx` | new | ux §4 builder (lines, deposit, notice, term, note, summary, "Save draft", S-LN-*, S-ED-*) | builder | 4 |
| `web/src/staff/proposals/ProposalPage.tsx` | new (default export) | step 4: route shell, version picker, page states (S-P-LOADING, -ERROR, -NOT-FOUND, -NOPERM-LANDLORD), a draft renders the editor; step 5: read-only view, status panel, send panel, copy | builder | 4, 5 |
| `web/src/staff/proposals/NewProposalPage.tsx` | new (default export) | `/leads/:id/proposals/new` (the editor for an unsaved proposal) | builder | 4 |
| `web/src/main.tsx` | mod | lazy routes `leads/:id/proposals/new`, `proposals/:id`, `proposals/:id/versions/:n` (no print route in 05a; see Q-S1) | builder | 4 |
| `web/src/staff/proposals/sheets.tsx` | new | ux §5 Ask, §7.1 Mark as sent, §7.5 Make changes, §6.3 S-CT-FALLBACK "Copy the text"; the editor's "Save and ask for approval"; Withdraw wired to 04's sheet | builder | 6 |
| `tests/proposals.sql`, `tests/proposals-race.sh` | new | AC-1 to AC-14, AC-16 (hints), AC-17, AC-19, AC-20, NFR-02 plan check; the lock-order race (T5) | tester | 1 |
| `tests/rls.sql` | mod (P1 only) | policy set 40 → 46, equally strict | tester | 1 |
| `tests/run.sh` | mod (P5 only) | `proposals.sql` after `approvals.sql`; the race script after `approvals-race.sh`, before the manifest | tester | 1 |
| `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs`, `tests/tools/fixtures/run-sh/{pass,short}.txt` | mod (P2–P4) | floor to the real count of the first green run; re-captured fixtures | tester | 1 |
| `CLAUDE.md`, `.claude/agents/sdlc-verifier.md` | mod (floor text "≥ 569" → the new floor) | docs follow P2 (see Decision P-D8 for when) | orchestrator | 1 |
| `web/src/fixtures/proposals.ts` | new | made-up row builders for the fake PostgREST | tester | 2–6 |
| `web/src/staff/approvals/effect.test.ts` | mod (new cases only) | AC-15, plus the ₹1-net characterization | tester | 2 |
| `web/src/staff/proposals/{data.test.ts,text.test.ts,status.test.tsx}` | new | FR-2 shapes, FR-4 template, AC-U2, AC-U10, AC-U12 (text) | tester | 2 |
| `web/src/staff/proposals/ProposalsCard.test.tsx`, `web/src/staff/leads/LeadDetail.test.tsx` | new | S-LP-*, the Won/Lost line, StageSheet characterization then helper text | tester | 3 |
| `web/src/staff/approvals/WithdrawSheet.test.tsx` | new | extension-copy characterization, then N7 | tester | 3 |
| `web/src/staff/approvals/ApprovalsPage.test.tsx` | mod (new `describe("proposal requests (05)")` + P9) | §9.1–§9.4; D-6 (b) | tester | 3 |
| `web/src/staff/pages/Home.test.tsx` | mod (P7 only) | D-6 (a) | tester | 3 |
| `web/e2e/specs/leads-flag.spec.ts` | mod (P8 only, lines 38 and 159) | D-6 (a): "five" → "four" cards | tester | 3 |
| `web/src/staff/proposals/ProposalEditor.test.tsx` | new | ux §4, AC-U1/U3/U4/U5/U8/U11/U12 (hint) on the editor | tester | 4 |
| `web/src/staff/proposals/ProposalPage.test.tsx` | new | ux §6, S-SEND-BLOCKED, S-CT-*, AC-U9, AC-U13 | tester | 4, 5 |
| `web/src/staff/proposals/sheets.test.tsx` | new | ux §5, §7.1, §7.5 states, coded errors | tester | 6 |
| `web/e2e/specs/{proposals,proposals-access}.spec.ts`, `web/e2e/helpers/proposals.ts` | new | AC-18 journey ×2, AC-12 and AC-U9 in a browser, AC-U4, AC-U6 | tester | 7 |
| `web/e2e/smoke/smoke.spec.ts` | mod (P6: test "3c" appended) | read-only check of `/proposals/{zero uuid}` | tester | 7 |
| `sdlc/features/05-proposals/plan.md` | mod | ticks, deviations, session log | orchestrator and each role's handoff | all |

**Not in 05a** (05b, later): `PrintPage.tsx` and its route (unless Sankar answers Q-S1 with (c)), the Accepted, Declined and Discard sheets, the S-P-ACCEPTED, S-P-DECLINED and S-P-DISCARDED panels, S-L-ACCEPTED, Home "My requests" proposal rows (§9.5), the `record_proposal_outcome` and `discard_proposal_version` hooks, `PrintPage.test.tsx`, `outcomes.test.tsx`, `proposals-outcomes.spec.ts`, and `Home.test.tsx`'s new `describe`.

**Must not change all feature long** (verifier, every green check):
```bash
cd ~/projects/pulsebay-command-centre                       # the project folder (the verifier runs this in its worktree)
git diff --name-only origin/main...HEAD -- tests/foundation.sql tests/settings.sql tests/leads.sql tests/grants.sql tests/approvals.sql \
  tests/approvals-race.sh tests/shim.sql tests/parity tests/hooks tests/tools/playwright-projects.test.mjs \
  web/e2e/specs/team.spec.ts web/e2e/specs/prices.spec.ts web/e2e/specs/leads.spec.ts web/e2e/specs/landlord.spec.ts \
  web/e2e/specs/session.spec.ts web/e2e/specs/sign-in.spec.ts web/e2e/specs/sheets.spec.ts web/e2e/specs/approvals.spec.ts \
  web/e2e/specs/approvals-access.spec.ts web/e2e/playwright.config.ts web/e2e/fixtures web/e2e/hosted web/e2e/guards \
  web/e2e/helpers/parity.ts web/e2e/helpers/approvals.ts web/src/staff/leads/data.test.ts web/src/staff/leads/LeadFlag.test.tsx \
  web/src/staff/leads/Extensions.test.tsx web/src/staff/approvals/status.test.tsx web/src/staff/approvals/data.test.ts \
  web/src/staff/approvals/CommercialEffect.test.tsx web/src/shared web/package.json web/package-lock.json \
  .github supabase/config.toml supabase/seed.sql supabase/functions .claude/hooks
# prints nothing
git diff --name-only origin/main...HEAD -- supabase/migrations
# prints only supabase/migrations/20261211000010_proposals.sql (from step 1c)
git diff origin/main...HEAD -- web/src/staff/approvals/effect.test.ts web/src/staff/approvals/ApprovalsPage.test.tsx \
  web/src/staff/pages/Home.test.tsx web/e2e/specs/leads-flag.spec.ts web/e2e/smoke/smoke.spec.ts | grep -E '^-[^-]'
# prints only the P7, P8 and P9 lines (the old COMING list, comingCards list, "five" title, the old S-Q-NOPERM-STAFF sentence)
git diff --name-only origin/main...HEAD -- web/src | grep -vE '\.test\.tsx?$|/fixtures/'
# prints only the builder files in the table above, each from its own step onwards
```
No new npm dependency (no axe-core) and no new Playwright project (phone runs use `test.use({ viewport, hasTouch })` inside a `describe`).

## Migrations
Exactly one, under 05's schema lock:
- **`supabase/migrations/20261211000010_proposals.sql`**: the spec's FR-1 block, byte for byte, whatever the build date. One transaction, safe to run twice. It adds `proposals`, `proposal_versions`, `proposal_lines` (guard, no-truncate and audit triggers; RLS `require_aal2` and `staff_read`: 6 policies), `proposal_ref_seq`, the views `proposal_version_overview` and `proposal_price_list` (dropped and re-made, T9), the trigger `approval_requests_proposal_approved` and the partial index `approval_requests_proposal_target_idx` on 04's table, the seven browser actions plus `price_basis_word(text)`, and 14 internal functions. No `service_role` grant (T7). No 04 function is re-created (T8).
- Copy it with a tool, never by retyping. The verifier's byte check:
  ```bash
  diff <(awk '/^### FR-1 /{f=1} f&&/^```sql$/{g=1;next} g&&/^```$/{exit} g' sdlc/features/05-proposals/spec.md) \
       supabase/migrations/20261211000010_proposals.sql        # prints nothing
  sha256sum supabase/migrations/20261211000010_proposals.sql     # 121bd29d4b7e44a9a1d6f2550d838d7824c7e49bff575776eb201191f5c5d4b0
  ```
- Until the dev push (step 8d), the file may change only through an architect amendment of the spec block, re-proved, then copied again (as 04's Stage 5). From the dev push on it is never edited; a fix is a new migration with Sankar's OK (Risks R1).
- **Dev push (step 8d):** `supabase db push --remote` on dev after the Stage 5 review and CP2, announced first (CLAUDE.md standing permission; schema lock held). Staging and prod get it with their first push (00c, then the R1a release).

## Steps
**How every step runs** (Sankar's pace rules, 2026-12-09):
- **One group per step:** one tester pass, one builder pass, one verifier pass. The tester commits `test:` with the red evidence in the commit body (each new test, its failure line, the count). The builder commits `build:`. The orchestrator ticks boxes and commits the log as `chore(sdlc):`.
- **Red check.** Step 1 (migration, RLS, grants, `security definer` functions, money in paise) keeps a **separate verifier red check** before the builder starts. Step 2 keeps a **light separate red check** because `effect.ts` and `text.ts` print money (one `vitest run` of the two files). Steps 3–6 are screens: the tester's exact red messages are enough, and the verifier confirms them at the green check. Step 7's e2e is written after the screens; its red is a run on an earlier head (Decision P-D5).
- **Characterization before change.** Where a step changes untested code (`effect.ts`'s ₹1 net, `WithdrawSheet`'s extension copy, LeadDetail's StageSheet options, the `leads` and `lead_overview` column lists), the tester first commits characterization tests green on today's code, and the verifier proves non-vacuity by mutating the code in a scratch worktree.
- **Local loop (every verifier pass):**
  ```bash
  cd ~/projects/pulsebay-command-centre/web                                       # the verifier runs this in its own worktree
  npm run lint && npm run typecheck && npm test && npm run test:hooks && npm run build && npm run test:smoke
  docker run -d --rm --name pb-05db -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:5433:5432 postgres:16   # throwaway Postgres 16
  PGHOST=127.0.0.1 PGPORT=5433 npm run test:db     # ends with "ok  every migration ran a second time without error"
  docker stop pb-05db
  ```
  **Local e2e** (steps 3–7): if 00c's `npm run test:e2e:local` is on `main` and merged into this branch, use it. Otherwise 04's scratch-worktree method (04 plan, "How every step runs"): `git worktree add --detach <scratch>/e2e-wt HEAD`; in it `supabase start -x studio,imgproxy,storage-api,realtime,logflare,vector,supavisor,postgres-meta`, `supabase db reset --local`, build with `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` from `supabase status -o json`, `npm run test:e2e` with `E2E_TARGET=local` and `E2E_SUPABASE_URL`/`E2E_ANON_KEY`/`E2E_SERVICE_ROLE_KEY`; then `supabase stop` and remove the worktree. Never touch `supabase/.temp` in the main checkout.
- **GitHub runs (checkpoints only).** A full green PR run is needed only at **CP1** (before the reviewer), **CP2** (before the dev push and dispatch, and before merge). One unwaited push after step 1 (**CP0**) confirms the CI `db` count equals the local floor (P-D6); it is read at step 2's verifier pass. No other pushes; never push while a run is still going (`ci.yml` cancels it).
- **Retries.** At most 3 builder fix attempts per step after a verifier FAIL; the same failure twice stops early. Then `Blocked - needs <planner|architect|designer|tester>: <question + options>`.
- **Build days** count from the day step 1 starts. Estimate: about 11 build days to CP1, about 13–14 to merge (≈ 2 weeks with review), matching the spec's 05a size.

### Step 1 · Migration and DB checks (FR-1; AC-1 to AC-14, AC-16 DB, AC-17, AC-19, AC-20, NFR-02 plan) · build days 1–3
Migration, RLS, grants, definer functions and money: the separate red check stays.

- [ ] **1a · tester · `test:`.** Write `tests/proposals.sql` and `tests/proposals-race.sh` (executable) as the Test strategy's "Detail: DB checks" and "Detail: `tests/proposals-race.sh`" describe: personas and the made-up catalogue (`PPX1`–`PPX3`, Seat, Cabin, Desk, Suite, Day Pass), `_pp_` helpers, settings read into `set_config` (never "day 2"), §1–§16 with the committed/rollback split as written, the two fixture-only states (status `voided`, "Version {m} was sent instead") built through 04's own functions inside `begin … rollback`, §15's T6 existence and AC-19 checks. Include the AC-14 characterization (the `leads` and `lead_overview` column lists captured from `main`; green before FR-1 by design). Apply **P1** to `tests/rls.sql` and **P5** to `tests/run.sh`. `MIN_CHECKS` is not touched yet.
  - Tests first: `tests/proposals.sql`, `tests/proposals-race.sh`, `tests/rls.sql` (P1), `tests/run.sh` (P5) — must fail because FR-1 doesn't exist: <tester: exact red lines, e.g. `run.sh` stops at rls.sql §1 naming the 6 missing proposal policies; `psql -v ON_ERROR_STOP=0 -f tests/proposals.sql` lists each check failing on a missing 05 object, with the AC-14 column characterization printing `ok`; the race script fails "proposals-race setup: fixture … not found"> — seen failing by the local Postgres 16 run.
- [ ] **1b · verifier · red check.** On a fresh Postgres 16 container: confirm the red reasons above; every check in `foundation.sql`, `settings.sql`, `leads.sql`, `grants.sql`, `approvals.sql`, `approvals-race.sh` and `rls.sql` up to P1 prints `ok`; the AC-14 column characterization prints `ok` (non-vacuity: add a column to `leads` in the scratch DB and see it fail). Any other failure reason (syntax, helper name, persona clash, a catalogue collision with seed data) goes back to the tester. The race script's trap leaves no `psql` process.
  - Tests first: as 1a.
- [ ] **1c · builder · `build:`.** Create `supabase/migrations/20261211000010_proposals.sql` from the FR-1 block (copy, don't retype). Nothing else.
  - Out of scope: any other migration or earlier migration, `seed.sql`, `config.toml`, any grant not in FR-1. If a check fails because of FR-1's text: `Blocked - needs architect` (allowed to amend until the dev push; never the builder alone).
  - Tests first: 1a's files turn green — seen by local `test:db`.
- [ ] **1d · verifier · green check.** Byte check and sha256 (Migrations section). Local `test:db`: every check `ok`, including `rls.sql` §2 (the policy form now covers the six new policies), `leads.sql`, `grants.sql`, `approvals.sql` and `approvals-race.sh` **unedited**, the race script's six lines, the parity manifest line, and "every migration ran a second time without error" with proposal rows present. Record the exact passed count `<N>`. Full local loop and the "Must not change" commands.
  - Tests first: none new — green check of 1a.
- [ ] **1e · tester · `test:` (floor, P2–P4).** `MIN_CHECKS` in `tests/db-junit.mjs` and `tests/tools/db-junit.test.mjs` → `<N>`; the "568" literals → `<N>` − 1; re-capture `tests/tools/fixtures/run-sh/pass.txt` from a real green local run, `short.txt` = `pass.txt` minus exactly one `ok` line (00b and 04's procedure); the classnames list gains `tests/proposals.sql` and `tests/proposals-race.sh` if the capture forces it. In the same step the orchestrator changes the "≥ 569" text in `CLAUDE.md` and `.claude/agents/sdlc-verifier.md` to "≥ `<N>`" (P-D8; as 04's 3a), in its own `chore(sdlc):` commit. Then the orchestrator pushes (**CP0**, not waited on).
  - Tests first: `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs`, `tests/tools/fixtures/run-sh/{pass,short}.txt` — green after the change (they follow a real capture); `npm run test:hooks` and `test:db` both pass at `<N>`.

### Step 2 · Pure functions and the data layer (FR-2, FR-3, FR-4; AC-15, AC-U2, AC-U10, AC-U12 text) · build days 4–5
- [ ] **2a · tester · `test:` (two commits).**
  1. **Characterization (green today):** `effect.test.ts` gains the ₹1-net case (exact string captured from today's code). Existing cases stay byte for byte.
  2. **New behaviour (red):** `effect.test.ts` zero-net cases (S-CE-PRICE-NET-ZERO, equal and unequal quantities); `web/src/staff/proposals/text.test.ts` (one full literal fixture, then one case per rule; money from the view, one paisa off a naive sum; {SPACE LINE} with **all three sentences** (D-3); AC-U10 cases 1–3; AC-U12's text part); `data.test.ts` (exact request shapes for `useLeadProposals`, `useProposal`, `useProposalLines`, `usePriceList`, `useProposalRefs` (none for an empty list), `useProposalLocations`, `useProposalTariffs` (exact `select`, none for an empty list), and the five mutations' rpc names and args; `p_seen_at` byte-identical; `price_paise: null` at tariff; every line's `tariff_id`; invalidation of `PROPOSAL_REFRESH`); `status.test.tsx` (AC-U2: 13 words and icons incl. "Request closed" and "Approval cancelled"; "Approved" with "Ready to send"; line results). Row builders in `web/src/fixtures/proposals.ts`.
  - Tests first: `effect.test.ts` (₹1 characterization green; zero-net red: <tester: exact received string, e.g. `expected 'Overall: ₹0 less a month than tariff (0%)' to equal 'Overall: same as tariff'`>), `text.test.ts`, `data.test.ts`, `status.test.tsx` (red: <tester: `Failed to resolve import "./text"` / `"./data"` / `"./status"`>) — seen by `npm test`.
- [ ] **2b · verifier · light red check.** `cd web && npx vitest run src/staff/approvals/effect.test.ts src/staff/proposals/text.test.ts`: the reasons match 2a's; the ₹1 case is green (non-vacuity: change the Overall wording in a scratch worktree and see it fail). Read CP0's PR `db` job: its passed count equals `MIN_CHECKS`; if not, the tester re-captures from the CI log (equally strict) before 2c.
  - Tests first: as 2a.
- [ ] **2c · builder · `build:`.** Exactly these interfaces (names fixed here so the red tests can import them):
  - **`effect.ts` (FR-3):** one change: two or more lines with `Σ (tariff_paise − requested_paise) × quantity = 0` give `overall: "Overall: same as tariff"`. Nothing else changes.
  - **`proposals/data.ts` (FR-2):**
    ```ts
    export type ProposalStatus = "draft" | "waiting" | "approved" | "rejected" | "withdrawn" | "closed" | "voided"
      | "sent" | "expired" | "accepted" | "declined" | "replaced" | "discarded";
    export type SendBlocker = "lead_closed" | "discarded" | "sent" | "not_current" | "waiting" | "line_not_offered"
      | "tariff_changed" | "below_min_quantity" | "below_min_term" | "approval_needed";
    export type ProposalVersionRow = { /* every proposal_version_overview column; approval_terms: ApprovalTerms */ };
    export type ProposalLineRow = { /* every proposal_lines column */ };
    export type PriceListRow = { /* every proposal_price_list column */ };
    export type ProposalLocation = { id: string; name: string; address: string; amenities: string[]; maps_url: string | null; photos_url: string | null };
    export const PROPOSAL_REFRESH = ["proposals", "approvals", "leads", "lead_activities"];
    export const useLeadProposals = (leadId?: string) => …   // ["proposals", "lead", leadId]; order created_at (proposal), version_no
    export const useProposal = (proposalId?: string) => …    // ["proposals", "versions", proposalId]
    export const useProposalLines = (versionId?: string) => … // ["proposals", "lines", versionId]; order position
    export const usePriceList = (enabled: boolean) => …      // ["proposals", "price-list"]; order location_sort, service_sort
    export const useProposalRefs = (ids: string[]) => …      // ["proposals", "refs", …ids]; proposals?id=in.(…)&select=id,ref; disabled when empty
    export const useProposalLocations = (ids: string[]) => … // ["proposals", "locations", …ids]; locations: id,name,address,amenities,maps_url,photos_url only
    export const useProposalTariffs = (ids: string[]) => …   // ["proposals", "tariffs", …ids]; tariffs?id=in.(…)&select=id,effective_from,capacity_note; disabled when empty
                                                              // (ux §6.1 "Priced on the tariff from {date}" for a frozen version: proposal_lines keep tariff_id, not effective_from; FR-2; A-R1)
    export function useCreateProposal(opts) …            // rpc create_proposal { p_lead, p } → proposal id
    export function useSaveProposalDraft(opts) …         // save_proposal_draft { p_version, p, p_seen_at }
    export function useStartProposalVersion(opts) …      // start_proposal_version { p_proposal } → version id
    export function useRequestProposalApproval(opts) …   // request_proposal_approval { p_version, p_reason }
    export function useMarkProposalSent(opts) …          // mark_proposal_sent { p_version, p_valid_until, p_note }
    ```
    Each mutation through `useAction`, refreshing `PROPOSAL_REFRESH`. The editor's tariff line (ux §4.2) reads `effective_from` and `capacity_note` from `usePriceList` (today's tariff); only the read-only view of a saved version uses `useProposalTariffs`. Settings come from the existing `useSettings()`; `{deciders}` from 04's `deciders()`. The outcome and discard hooks come with 05b (P-D2). Never `manager_name` or `manager_phone` in the locations read.
  - **`proposals/text.ts` (FR-4):** `export const spaceLine = (validUntilText: string) => string` (the three sentences, D-3) and `export function proposalText(i: { version: ProposalVersionRow; lines: ProposalLineRow[]; contactName: string | null; company: string | null; locations: ProposalLocation[]; preparerName: string; validUntil: string; datePrepared: string }): string`, following ux §10.1 exactly. Pure: no fetch, no `Date.now()`.
  - **`proposals/status.tsx`:** `export function VersionBadge({ status }: { status: ProposalStatus })` (ux §0.1 word, tone, icon inside `Badge`; "Ready to send" sub-text for `approved`) and `export function LineResult({ tariff, price, per }: …)` (at tariff / below / above, words plus icon). If a lucide name isn't exported by the installed lucide-react, use its current name for the same glyph.
  - Out of scope: any screen, route, 04's `data.ts`, `CommercialEffect.tsx`, `must()`, `useAction`.
  - Tests first: 2a's red files turn green; the ₹1 characterization stays green — seen by `npm test`.
- [ ] **2d · verifier · green check.** Local loop (with `test:db` at `<N>`). Scope checks.
  - Tests first: none new.

### Step 3 · Existing screens: lead page, approvals queue, Home (ux §3, §7.6, §9.1–§9.4, §9.6, §9.7; P7–P9) · build days 5–6
- [ ] **3a · tester · `test:` (two commits).**
  1. **Characterization (green today):** `web/src/staff/approvals/WithdrawSheet.test.tsx` (the extension copy: title, text, label, placeholder, footer), unless `LeadFlag.test.tsx` already asserts all of it (then nothing new; say so in the commit body). `web/src/staff/leads/LeadDetail.test.tsx`: the StageSheet's offered stages exactly (no "Proposal sent").
  2. **New behaviour (red):** `ProposalsCard.test.tsx` (renders `LeadDetail` on the fake: S-LP-LOADING, -ERROR with "Try again", -EMPTY-OPEN with `{deciders}`, -EMPTY-CLOSED, -LIST's 13 line-3 variants and the "Client has version {m}" line, -CLOSED-LEAD; the Won and Lost sheets' proposal line per waiting proposal request beside 04's extension line; the Extensions card and banner list no proposal request); `LeadDetail.test.tsx` gains the new StageSheet helper sentence; `WithdrawSheet.test.tsx` N7 text and placeholder for the three commercial types; `ApprovalsPage.test.tsx` new `describe("proposal requests (05)")` (one `proposals?id=in.(…)` read per page, the line and link under the heading, in the decision summary and in Decided rows; C4 order; §9.3 copy; §9.4 Voided row); **P9**, **P7** and **P8** as listed in the Test strategy.
  - Tests first: <tester: exact red lines per file, e.g. `Unable to find text "Proposals"` on the lead page; the N7 text absent; no request to `proposals`; P7 `expected [5 items] to equal [4 items]`; P9's sentence missing; P8 red on local e2e> — seen by `npm test` and local e2e (`leads-flag.spec.ts`).
- [ ] **3b · builder · `build:`.**
  - **`ProposalsCard.tsx`:** `export function ProposalsCard({ lead }: { lead: Lead })`; reads `useLeadProposals(lead.id)`, picks each proposal's `is_current` row and its `latest_sent_version_no` row (selection, no status maths); ux §3 copy and states. "New proposal" links to `/leads/{id}/proposals/new` (the route lands in step 4; until then the link falls through to Home, which no test in this step follows).
  - **`LeadDetail.tsx`:** mount `<ProposalsCard lead={l} />` in the main column between the action buttons and History; StageSheet helper per ux §3; `WonSheet` and `LostSheet` add one line per waiting proposal request (`approval_overview` with `lead_id`, `target_type = proposal_version`, `status = waiting`; refs from `useProposalRefs`); `REFRESH` gains `"proposals"`. With the proposal relations missing (as in `LeadFlag.test.tsx`'s fake), the card shows S-LP-ERROR and nothing else on the page changes.
  - **`ApprovalsPage.tsx`:** one `useProposalRefs` for the page's `proposal_version` targets; the "Proposal {ref}, version {n}" line linked to `/proposals/{id}/versions/{n}`; §9.3 placeholders, hint and toasts; §9.4 Voided row; §9.6 staff refusal sentence. The card still renders C4 when the refs read fails (the existing card test's fake has no `proposals` table).
  - **`WithdrawSheet.tsx`:** pick the N7 text and placeholder by `request.type`; extension copy unchanged.
  - **`Home.tsx`:** `COMING` drops "Proposals". Nothing else in Home (Home's "Your leads" error debt stays with 06, P-D10).
  - Out of scope: any proposal page, the editor, Home "My requests" rows (05b), `approval_overview`, `CommercialEffect.tsx`.
  - Tests first: 3a's red tests turn green; characterization, `LeadFlag.test.tsx`, `Extensions.test.tsx` and the existing `ApprovalsPage.test.tsx` cases (except P9) stay green unedited — seen by `npm test` and local e2e.
- [ ] **3c · verifier · green check.** Local loop; local e2e (`leads-flag.spec.ts` with P8, `leads.spec.ts`, `landlord.spec.ts`, `approvals.spec.ts`, `approvals-access.spec.ts` unedited and green). Non-vacuity of the WithdrawSheet and StageSheet characterization in a scratch worktree. Scope checks.
  - Tests first: none new.

### Step 4 · The builder page and routes (ux §4, §6.4 page states; AC-U1, U3, U4, U5, U8, U11, U12 hint) · build days 6–8
The largest single builder session. If 4b can't finish in one session, the orchestrator splits it at "lines" vs "deposit, notice, term, summary" and logs a deviation; the tests don't change.
- [ ] **4a · tester · `test:`.** `ProposalEditor.test.tsx`: every builder row of the State map (lines §4.2, summary and page §4.3–§4.7) **except** "Save and ask for approval" and the ask sheet (step 6) and "Discard" (05b); AC-U1's editor labels and "Line {i}" groups; AC-U3 (add/remove line focus, first invalid field, `h1` on route change); AC-U4 (Enter); AC-U5 (live approval line, `role="alert"` for coded save refusals, ordinary `ErrorNote` otherwise, `aria-invalid`/`aria-describedby`); AC-U8; AC-U11 money input; the availability-note hint (AC-U12) and "{n} of 500"; S-ED-DRAFT-CHANGED sends `p_seen_at` back byte-identical; S-ED-CARRY-LOST and S-ED-APPROVAL-CARRIED. `ProposalPage.test.tsx` (first part): S-P-LOADING, S-P-ERROR, S-P-NOT-FOUND (both forms), S-P-NOPERM-LANDLORD (checked before any read: the fake records no `proposal*` request), and a draft version rendering the editor.
  - Tests first: <tester: `Failed to resolve import "./ProposalEditor"` / `"./ProposalPage"` / `"./NewProposalPage"`> — seen by `npm test`.
- [ ] **4b · builder · `build:`.**
  - **`ProposalEditor.tsx`:** `export function ProposalEditor({ lead, version, lines }: { lead: Lead; version?: ProposalVersionRow; lines?: ProposalLineRow[] })` (no `version` = new proposal). Lines from `usePriceList`; default lines from the lead's locations × long-term services; the live preview of totals and deviations is a preview only (FR-2 exceptions), confirmed by the server on save. "Save draft" calls `useCreateProposal` (first save; navigate to `/proposals/{id}`, toast "Draft saved as {ref}") or `useSaveProposalDraft` with the loaded `updated_at`. Coded refusals by `hint` (S-ED-NOT-DRAFT, -DRAFT-CHANGED, -TARIFF-CHANGED, -DISCARDED, -NOT-CURRENT, -LEAD-CLOSED; `below_min_*`, `line_not_offered` on the line). S-ED-LEAVE for in-app navigation with unsaved changes. "Cancel" on a new proposal returns to the lead.
  - **`NewProposalPage.tsx`:** reads the lead (`useLead`), landlord refusal first (S-ED-NOPERM-LANDLORD), S-ED-NO-LOCATIONS, then `ProposalEditor`.
  - **`ProposalPage.tsx` (shell):** route params `:id` and optional `:n`; role check first; `useProposal(id)`; the version picker (named `role="group"`); the page states above; a draft version renders `ProposalEditor`, every other status a placeholder heading only until step 5.
  - **`main.tsx`:** `lazy` imports for `NewProposalPage` and `ProposalPage`; routes `leads/:id/proposals/new`, `proposals/:id`, `proposals/:id/versions/:n` inside the `Layout` route.
  - Out of scope: status and send panels, sheets, print, outcome and discard UI.
  - Tests first: 4a's red tests turn green — seen by `npm test`.
- [ ] **4c · verifier · green check.** Local loop and local e2e (all existing specs green). Scope checks.
  - Tests first: none new.

### Step 5 · The proposal page: read-only view, status panel, send panel, copy text (ux §6.1–§6.3; AC-U7, AC-U9, AC-U12 S-P-SENT, AC-U13) · build days 8–9
- [ ] **5a · tester · `test:`.** `ProposalPage.test.tsx` (second part): the read-only view (incl. "Priced on the tariff from {date}" from one `tariffs?id=in.(…)` read for the page's lines); every 05a status panel of the State map (S-P-DRAFT-AT-TARIFF, -DRAFT-NEEDS-APPROVAL, -DRAFT-CARRIED, -WAITING, -APPROVED, -REJECTED, -WITHDRAWN, -NO-LONGER-NEEDED both forms, -VOIDED, -SENT, -EXPIRED, -REPLACED's sentences); the closed-lead line hiding actions; where "Make changes" and "Ask again" show (the buttons open sheets built in step 6, so here only presence and absence are asserted); the send panel's show/hide rule (`send_blocker` null and no unsaved changes), S-SEND-BLOCKED 4 × 2, the valid-until default, min, max and field error; S-CT-COPIED (clipboard gets exactly `proposalText()` for the page's date, no rpc call); S-CT-FALLBACK (AC-U13); the reduced panel for sent and expired; AC-U7 (`h1`, `h2`, `<time>`); for accepted, declined and discarded versions only what P-D4 says.
  - Tests first: <tester: exact red lines, e.g. `Unable to find role "heading" name "Send this version"`> — seen by `npm test`.
- [ ] **5b · builder · `build:`.** In `ProposalPage.tsx`: the read-only view (ux §6.1); `StatusPanel` and `SendPanel` (local components or a sibling file; the tests import only `ProposalPage`); copy through `navigator.clipboard.writeText(proposalText(…))` with the S-CT-FALLBACK sheet on a missing or rejected clipboard (the sheet lives in `sheets.tsx` as `CopyFallbackSheet`, built here because the send panel needs it). The Print button, the Accepted, Declined and Discard actions are not rendered (P-D4; Q-S1). "Make changes", "Ask again", "Mark as sent" and "Withdraw request" render as buttons whose sheets arrive in step 6 (until then they do nothing; no test presses them in this step).
  - Out of scope: sheets other than `CopyFallbackSheet`; outcome panels; print.
  - Tests first: 5a's red tests turn green — seen by `npm test`.
- [ ] **5c · verifier · green check.** Local loop and local e2e. Scope checks.
  - Tests first: none new.

### Step 6 · Sheets: ask, mark sent, make changes, withdraw (ux §5, §7.1, §7.5, §7.6; AC-U3, AC-U5, AC-U8 there; AC-16 on screen) · build day 10
- [ ] **6a · tester · `test:`.** `sheets.test.tsx`: S-ASKP-* (summary with C4 and `{deciders}`, the super-admin line, every coded S-ASKP-ERROR with stubbed messages different from the screen copy, the uncoded case, Cancel after "Save and ask" keeps the draft); S-MS-* (the "What happens next" list from the settings, every coded S-MS-ERROR incl. `date_out_of_range` resetting the date and the four readiness codes then showing S-SEND-BLOCKED); S-MC-* (four texts by state, the carry sentences, S-MC-EXISTS, coded S-MC-ERROR incl. `line_not_offered`'s added sentence); S-WD-SUCCESS from the proposal page (04's sheet), including that the version read (`proposal_version_overview`) is requested again after the withdraw (A-R2: red today, because 04's `APPROVAL_REFRESH` has no `"proposals"` key). `ProposalEditor.test.tsx` gains "Save and ask for approval" (shown only in S-ED-NEEDS-APPROVAL; saves, then opens the ask sheet). Focus after mark sent and withdraw on the status panel heading (AC-U3).
  - Tests first: <tester: `Failed to resolve import "./sheets"` for the new exports, or the button press opens no dialog> — seen by `npm test`.
- [ ] **6b · builder · `build:`.** `sheets.tsx`: `export function AskProposalSheet`, `MarkSentSheet`, `MakeChangesSheet` (plus the existing `CopyFallbackSheet`), each on the shared `Sheet` with `busy`, coded errors by `hint` in `role="alert"` with footer "Close" and a refetch, uncoded errors as an ordinary `ErrorNote`. Wire them to the step-5 buttons and the editor's "Save and ask for approval". Withdraw opens 04's `WithdrawSheet` with `onDone` focusing the status panel heading. In `approvals/data.ts`, `APPROVAL_REFRESH` gains `"proposals"` (one line, nothing else in that file; A-R2). `LeadFlag.test.tsx`, `Extensions.test.tsx` and `ApprovalsPage.test.tsx` stay green unedited (on the lead page the extra key only refetches the Proposals card; R7).
  - Out of scope: Accepted, Declined, Discard sheets (05b).
  - Tests first: 6a's red tests turn green — seen by `npm test`.
- [ ] **6c · verifier · green check.** Local loop and local e2e. Scope checks.
  - Tests first: none new.

### Step 7 · e2e and smoke (AC-18, AC-12 and AC-U9 in a browser, AC-U4, AC-U6; P6) · build day 11
- [ ] **7a · tester · `test:`.** `web/e2e/helpers/proposals.ts`, `web/e2e/specs/proposals.spec.ts` (the AC-18 journey `test.describe.serial`, run twice: staff 1280 × 800 with the super admin at 390 × 844, then the reverse, each on its own run lead; step 8 expects the carried draft, D-2) and `proposals-access.spec.ts`, exactly as "Detail: e2e" describes, incl. the spec-local proposal scope watermark (T7 decision 1) and every `afterAll` closing its lead as lost. **P6:** append smoke test "3c". TOTP: one `nextTotp()` per approval, budgeted as 04's F1.
  - Tests first: the three e2e files and smoke 3c — red on a scratch worktree of the **step-3 head** (data layer and card present, no proposal routes): <tester: e.g. "New proposal" leads to Home, not the builder `h1`; `/proposals/{id}` falls through to Home>; the access spec's security cases (landlord REST `[]`, `rpc/create_proposal` refused) are expected **green** there (red proved in step 1, `proposals.sql` §12); smoke 3c passes there too (a no-error check, green by design) — seen by local e2e on that worktree, then green on `HEAD`.
- [ ] **7b · builder · `build:` (only if 7c finds a defect).** Fix app code within steps 2–6's files only. No planned work.
  - Tests first: 7a's files — seen green by local e2e.
- [ ] **7c · verifier · red and green.** Red: 7a's specs on the step-3 worktree with the stated reasons. Green: the whole local e2e suite on `HEAD` (desktop and phone `describe`s), `npm run test:smoke`, and the full local loop with `test:db`. Record the local e2e duration and the number and seconds of TOTP waits. Any flake is reported, never retried into green.
  - Tests first: none new.

### Step 8 · Checkpoints, review, dev push, merge (orchestrator, reviewer, Sankar; not builder work)
- [ ] **8a · CP1 (orchestrator).** Push; watch the PR run to the end; every job and `all-green` green. If the e2e job pushes the run past 10 minutes, apply 04's 6d fallbacks (F1 TOTP ordering, then F2 sharding with its repo-config test change, tester first) before the reviewer; still over → `Blocked - needs architect`. F2 edits `.github/workflows/ci.yml`, which is on the "Must not change" list and is 00c's area (00c holds the architecture lock and is changing CI): before F2, `Blocked - needs architect` so it is sequenced with 00c (on `main` after 00c merges, or agreed with 00c's owner), and the "Must not change" `.github` line is relaxed for exactly that change (A-R4).
- [ ] **8b · verifier · evidence.** From CP1: the AC → test → result table (Proof of done) with run URL and job ids; the "Must not change" commands; `git diff origin/main...HEAD` shows no removed `expect`, `ok` check, `_t(` or `test(` in any existing test file except P1–P9's lines. Summaries of any run cited as evidence copied to `sdlc/features/05-proposals/evidence/` before any re-run.
- [ ] **8c · Stage 4 and 5.** The orchestrator reports the AC table to Sankar. The reviewer (read-only) runs Stage 5, **including a security pass over FR-1 before the dev push** (definer functions, `require()`, RLS, grants, refusal texts against the no-contact-details rule, N8). Fixes: builder for code, tester for test gaps, architect amendment for FR-1 (re-proved, re-copied, byte check), each with the verifier's local loop. **CP2**: a full green PR run on the last commit.
- [ ] **8d · dev push and dev proof (orchestrator, under the standing dev permission; announce first).** Only after 8c and CP2, and only once Sankar has said he will merge the same day, before 00:00 IST (P-D7). If he can't, use 04's order instead: Sankar merges first, then this push straight after, then the dispatch on `main`. The read-only lines are the orchestrator's; the apply line may be blocked for an agent by Claude Code's auto-mode check (it was in 04, 8a), in which case Sankar runs the whole block in his Terminal:
  ```bash
  cd ~/projects/pulsebay-command-centre                 # the project folder (main checkout; holds the dev link in supabase/.temp)
  git status --short                                     # must print nothing; commit or park any work first, never a bare git stash
  git fetch origin                                       # get CP2's commit
  git switch --detach origin/feat/05-proposals           # the 05a branch at CP2 (detached: the branch itself may be checked out in a Claude worktree)
  git log -1 --oneline                                   # must show CP2's commit
  cat supabase/.temp/project-ref                         # must print jaqwsprupfztbsondmpc (dev)
  supabase migration list --remote                       # 20261211000010 only on the local side
  supabase db push --remote --dry-run                    # must list only 20261211000010_proposals.sql
  supabase db push --remote                              # apply it to dev; answer Y
  supabase migration list --remote                       # all ten on both sides
  git switch -                                           # back to the branch the checkout was on
  gh workflow run regression.yml --ref feat/05-proposals -f target=dev   # dev regression from this branch (the workflow checks out the dispatched ref)
  ```
  The dispatched run must be green: parity `10 of 10 migrations` with rows 2 and 3 green (the reference is built from this branch's migrations), both speed rows under 3 s, 05a's e2e green on dev. Its summary goes to `evidence/` before any re-run (re-run failed jobs only). If the push errors: stop, don't retry, `Blocked - needs architect` (one transaction, so dev is unchanged). From this push on, FR-1 is never edited. If the dispatched run finds a defect: app code → builder fix, verifier local loop, a new CP2 run, re-dispatch; the migration → a new migration under the still-held schema lock with Sankar's OK (`Blocked - needs architect`), never an edit.
- [ ] **8e · merge (Sankar).** Sankar merges the PR with CP2 and the 8d run as evidence. If the merge lands after 02:00 IST following 8d, that night's nightly from `main` shows parity red ("applied on dev but has no file", objects "on dev only"); record it in 9a's evidence, never re-run it into green. Each further night without the merge adds one such red run.

### Step 9 · After merge, on `main` (orchestrator; Sankar OKs each docs PR)
- [ ] **9a · first nightly after the merge (verifier).** Parity `10 of 10`, rows 2 and 3 green; speed rows under 3 s; 05a's e2e green on dev. Summary to `evidence/`.
- [ ] **9b · docs PR on `main`.** The spec's "Proposed architecture changes" 1–6 in `architecture.md` (00c holds the architecture lock: the orchestrator sequences this PR with 00c's, or 00c's owner agrees, see Risks R6); roadmap: 05a shipped, schema lock released (only after 9a is green), 05b row as returned in this plan's handoff; the final session log. (The `CLAUDE.md` floor text merges with 05a, P-D8.)

## Decisions (technical, under Sankar's standing pre-approval; planner)
- **P-D1 Module names.** `web/src/staff/proposals/{data.ts, text.ts, status.tsx, ProposalsCard.tsx, ProposalEditor.tsx, ProposalPage.tsx, NewProposalPage.tsx, sheets.tsx}`, with the exports in steps 2–6, are fixed now so the tester's red tests import the right paths (the Test strategy's file names are kept; `LeadDetail.test.tsx` is added for the StageSheet characterization).
- **P-D2 Five mutation hooks in 05a.** `record_proposal_outcome` and `discard_proposal_version` get their hooks with 05b's screens, so 05a ships no unused code. Both functions are fully proven at DB level in step 1.
- **P-D3 "Save and ask for approval" is built in step 6** with the ask sheet, so step 4's editor has no button that opens nothing.
- **P-D4 05a's proposal page for 05b states.** Accepted, Declined, Discard and Print are not rendered in 05a. A version with status `accepted`, `declined` or `discarded` (reachable in 05a only by direct RPC or DB fixture) shows its status badge and the read-only view, with no status panel actions; the reduced copy panel shows for `sent` and `expired` only. The lead card's line 3 covers all 13 statuses from 05a (the State map marks S-LP-LIST 05a). [Likely] the designer confirms at plan review; any interim copy is the designer's (see Q-S1).
- **P-D5 e2e after screens.** As 04's D10: the screens are driven red-first by unit tests; the e2e specs' red is a run on the step-3 head; their security cases were proved red in step 1.
- **P-D6 Floor.** `MIN_CHECKS` and the run-sh captures come from the local Postgres 16 run (1d) and are confirmed against CP0's PR `db` count at 2b.
- **P-D7 Dev push before merge, timed to the merge.** CLAUDE.md allows the dev push from the branch after Stage 5 with the schema lock. Parity compares dev with the migrations of the ref that runs, so a pushed-but-unmerged migration turns the `main` nightly's parity rows red. Hence: CP2, then push, then a branch-ref dispatch as the dev proof, then the merge the same day.
  - *Architect review (2026-12-21): endorsed, with conditions.* Either order leaves a window: push-then-merge turns `main`'s parity red until the merge; 04's merge-then-push leaves `main`'s nightly running 05a's e2e and parity against a dev without the migration until the push. P-D7's order is preferred for 05a because the hosted proof (real tokens, `service_role` grants, parity of a 22-function migration) comes **before** the merge, while a failure still costs `main` nothing. Conditions, now in 8d: (1) start only when Sankar has said he will merge that day; otherwise use 04's order; (2) the apply may need Sankar's own Terminal (04's agent apply was blocked by auto mode); (3) the main checkout is switched detached to `origin/feat/05-proposals`, because `git switch feat/05-proposals` fails while a worktree has the branch checked out, and the plan's `git pull --ff-only` fails with no upstream; (4) the schema lock stays held until 9a, so a defect found by the dispatched run can be fixed by a new migration. Spec FR-5 is updated to match.
- **P-D8 `CLAUDE.md` floor text.** `main`'s suite reaches `<N>` only when 05a merges, so the "≥ 569" text in `CLAUDE.md` and `.claude/agents/sdlc-verifier.md` never changes on `main` before the merge. *Architect review (2026-12-21): decided, on this branch at 1e* (as 04 did at 3a), so the text and `MIN_CHECKS` merge atomically and no follow-up docs PR is needed; "≥ `<N>`" is true on this branch from 1e on. Because `CLAUDE.md` is the project's instruction file, Sankar's plan-gate OK covers this edit. If 00c merges first and touches the same `CLAUDE.md` lines, the orchestrator resolves the merge keeping both changes (R5). The 9b alternative is dropped.
- **P-D9 Pushes.** CP0 (unwaited, the `db` count), CP1, CP2. No others, to save Actions minutes.
- **P-D10 Home's "Your leads" error debt** (architecture.md: fix in "04 or 06, whichever next touches Home") is **not** taken on by 05a's one-line `COMING` change. It stays with 06, which reworks Home.

**Architect review (Stage 3a, 2026-12-21; technical, under the standing pre-approval).** Checked: one migration, named `YYYYMMDDNNNNNN_slug.sql` and sorting after `20261210000009`; its extract still hashes to `121bd29d…d4b0`; one transaction (`begin` … `commit`); every grant is explicit (SELECT for `authenticated` on the three tables and two views, EXECUTE for `authenticated` on the seven actions and `price_basis_word`, everything revoked from `public`, `anon` and `service_role`); no `service_role` grant, so `tests/grants.sql`'s generic rules hold unedited; six new policies in `(select …)` form, so `rls.sql` §2 covers them and §1 moves 40 → 46 (P1); no `leads` column and no change to `lead_overview`, `approval_overview` or any 04 function; the status and blocker unions in P-D1 match FR-1's view exactly; test paths are tester-owned and `CLAUDE.md` is orchestrator-owned; checkpoints CP1 and CP2 match the pace rules, and CP0 (one unwaited push for the `db` count) follows 04's D12/D13 precedent. Amended:
- **A-R1 Tariff dates on a saved version.** ux §6.1 shows "Priced on the tariff from {date}", but `proposal_lines` keep `tariff_id`, not `effective_from` (spec FR-2 names this read). Added `useProposalTariffs(ids)` to step 2c, its shape to 2a and its use to 5a. No schema change.
- **A-R2 Proposal reads after 04's actions.** 04's `APPROVAL_REFRESH` has no `"proposals"` key, so a withdraw from the proposal page (04's `WithdrawSheet`) or a decision in the queue would leave the version's status stale for up to 20 s (`staleTime`). Fix: `APPROVAL_REFRESH` gains `"proposals"` in step 6b, proved red first in 6a. `approvals/data.test.ts` doesn't assert the list (checked), so it stays unedited. Safer alternative if a 04 test turns red: invalidate `["proposals"]` in the proposal page's `onDone` only (queue decisions then rely on the 20 s refetch); a 04 test is never edited for it.
- **A-R3 Schema lock held to 9a**, not released at merge (header, 9b).
- **A-R4 F2 sharding touches CI**, which is 00c's area under the architecture lock: routed to the architect before any change (8a).
- **P-D7 and P-D8** decided as above; 8d's commands corrected (detached switch, no-upstream pull, apply possibly by Sankar).

## Questions for the plan gate
- **Q-S1 (Sankar, functional): where does the printable page go?** Several 05a panel bodies say "copy or print it below" (S-P-DRAFT-AT-TARIFF, S-P-DRAFT-CARRIED, S-P-APPROVED), the send panel names "Print or save as PDF" in step 2, and the reduced panel is "Copy or print again". With print in 05b, those words are wrong in the gap between merges, the same problem D-D fixed for Home.
  - (a) Keep print in 05b and ship the designer's words as written. Simplest, but the screens promise a button that isn't there.
  - (b) Keep print in 05b; the designer gives interim 05a wording without "print"; 05b restores it, changing those test assertions with Sankar's OK.
  - **(c) Recommend: move the printable page (ux §10.2, `PrintPage.tsx`, its route and `PrintPage.test.tsx`, about 0.5–1 day) into 05a, as a step 5 sub-part.** No interim copy, no later test edits, and 05a's send panel is complete. 05a grows to about 12 build days; 05b shrinks to about 3–4 days. 05b's e2e keeps the print check in its Flow P run.
- **Q-D1 (designer, at plan review):** confirm P-D4 (how 05a shows `accepted`, `declined`, `discarded` versions without their panels).

## Risks
**Riskiest steps (self-critique)**
1. **R1 · Step 1, the migration.** 22 functions, three guarded tables, carry and void, a trigger on 04's table.
   - What could break: 04's checks (proved unedited green by the architect, three times); the carry/void rules (the subtlest part: note-only carry, any commercial change voiding an unused approval, a used approval never voided); the lock order against `decide_approval` and won/lost (race script, two and three sessions); migration 4's re-run with proposal rows present; a refusal text leaking a contact detail (reviewer pass).
   - Mitigation: FR-1 proven three times on Postgres 16.16; byte check and sha256; separate red check; about 150 DB checks plus six race lines; the reviewer's security pass before 8d.
   - Rollback: before 8d, an architect amendment of the spec block (re-proved, re-copied). After 8d, never edited: a new migration as FR-1 "Rollback" (drop the trigger, the index, the two views, the 22 functions, the three tables and the sequence), with Sankar's OK and the schema lock; proposal data lost (dev and staging only); leads already at "Proposal sent" stay there.
2. **R2 · Step 4, the editor.** Live preview, 20 lines, money input, carry states, coded refusals and stale-draft handling in one component.
   - What could break: preview and server disagreeing (the server wins on save; FR-2's preview exceptions); `p_seen_at` re-serialised and always `draft_changed` (test pins the string); focus jumps on re-render.
   - Mitigation: about 60 unit cases; the split point named in step 4; the e2e journey drives it twice.
   - Rollback: app-only; revert the step-4 `build:` commit. The database is unaffected.
3. **R3 · Step 7, e2e time.** About 20 new e2e tests with two real approvals (TOTP) could push PR CI past 10 minutes (intent metric 8).
   - Mitigation: one `nextTotp()` per approval; the local duration recorded at 7c; 04's F1 then F2 (sharding) before the reviewer; no test dropped or loosened.
   - Rollback: F2 is reverted with its repo-config test change as a pair, with Sankar's OK.
4. **R4 · Step 8d, the dev push.** A pushed migration can't be edited, and a pre-merge push turns the `main` nightly's parity red.
   - Mitigation: only after Stage 5 and CP2; dry run first; same-day merge (P-D7); a red nightly recorded, not re-run.
   - Rollback: as R1 after the push.

**Other risks**
- **R5 · Floor and capture conflicts.** If 00c merges to `main` first and touches `tests/tools/**` or `run-sh` captures, merging `main` into this branch conflicts in P2–P4. Mitigation: after any `main` merge, the tester re-captures from a real green run (equally strict); the verifier re-reads the CI count at the next checkpoint.
- **R6 · Architecture lock.** 00c holds it, so 05a can't edit `architecture.md`; the six proposed changes wait for 9b, sequenced with 00c's own docs changes.
- **R7 · `LeadFlag.test.tsx` renders the whole `LeadDetail`** on a fake without proposal relations: the card must fall back to S-LP-ERROR silently. If a case fails, it's a builder fix or a proposal to Sankar, never a test edit.
- **R8 · `hosted/speed.spec.ts`'s Home readiness rule** (one `<p>` each for "Overdue follow-ups", "Due today", "Close or extend"): 05a's Home change touches only `COMING`.
- **R9 · Dev leftovers.** Proposals can't be deleted, so run-tagged proposals stay on dev; 06's scheduler must skip `@example.test` owners (existing architecture rule; 06's tests include one).
- **R10 · Copy in the database.** A wording change after 8d needs a new migration; screens key off hint codes.
- **R11 · The 05a–05b gap.** Staff can't record accepted or declined until 05b ships; expiry is derived, and the lead can be closed as lost. Nothing in 06 depends on outcomes yet.

## Proof of done (05a only)
| AC | Test / evidence | Step |
|---|---|---|
| 1 Build from tariffs | `proposals.sql` §1; `ProposalEditor.test.tsx` first save; `proposals.spec.ts` journey step 2 | 1, 4, 7 |
| 2 Editing a draft | `proposals.sql` §2 (`_pp_refused`); `ProposalEditor.test.tsx` S-ED-* coded states | 1, 4 |
| 3 What needs approval | `proposals.sql` §3 (₹47,000, D-1 offered rent, fixed deposit per unit) | 1 |
| 4 Ask for approval | `proposals.sql` §4; `sheets.test.tsx` S-ASKP-*; journey step 4 | 1, 6, 7 |
| 5 Decisions from 04 | `proposals.sql` §5 (A-2: 04's notes unchanged); journey step 5 | 1, 7 |
| 6 Mark as sent | `proposals.sql` §6; `sheets.test.tsx` S-MS-*; journey step 7 | 1, 6, 7 |
| 7 Start a new version | `proposals.sql` §7 (D-5 `proposal_accepted`); `sheets.test.tsx` S-MC-*; journey step 8 | 1, 6, 7 |
| 8 Carry and void | `proposals.sql` §8 (five reasons, cancelled note, fixture-only send case); journey step 8 (D-2) | 1, 7 |
| 9 Outcomes | `proposals.sql` §9 (D-7 both outcomes); screens in 05b | 1 |
| 10 Discard | `proposals.sql` §10; screens in 05b | 1 |
| 11 Nothing rewritten | `proposals.sql` §11 | 1 |
| 12 Who sees, who writes | `proposals.sql` §12; `rls.sql` §1 (P1) and §2; `grants.sql` unedited; `proposals-access.spec.ts` | 1, 7 |
| 13 Status worked out | `proposals.sql` §13 (13 statuses, blocker pairing); `status.test.tsx` | 1, 2 |
| 14 Lead rules unchanged | `proposals.sql` §14 (+ column characterization); `leads.sql` unedited; `LeadDetail.test.tsx` StageSheet | 1, 3 |
| 15 Zero-net Overall | `effect.test.ts` new cases; existing cases unedited | 2 |
| 16 Codes reach the screen | every `_pp_refused` hint; coded states in `ProposalEditor`, `ProposalPage`, `sheets` tests | 1, 4–6 |
| 17 Unchanged behaviour | `approvals.sql`, `approvals-race.sh`, `leads.sql`, `settings.sql`, `foundation.sql`, `grants.sql` unedited; "every migration ran a second time" | 1 |
| 18 End to end | `proposals.spec.ts` journey ×2 (desktop/phone, phone/desktop) | 7 |
| 19 M3 from day one | `proposals.sql` §15 | 1 |
| 20 Price list | `proposals.sql` §1 | 1 |
| NFR-02 | `proposals.sql` §16 plan check; 8d and 9a speed rows | 1, 8d, 9a |
| U1 Labels | `ProposalEditor`, `ProposalPage`, `sheets` tests (05a's 13 labels incl. "Proposal text") | 4–6 |
| U2 No colour only | `status.test.tsx` | 2 |
| U3 Focus | `ProposalEditor`, `ProposalPage`, `sheets` tests; journey | 4–7 |
| U4 Keyboard | `ProposalEditor.test.tsx` Enter; journey keyboard ask | 4, 7 |
| U5 Announcements | `ProposalEditor`, `ProposalPage`, `sheets` tests | 4–6 |
| U6 Phone | journey phone `describe`s (05a screens and the approval card) | 7 |
| U7 Structure | `ProposalEditor`, `ProposalPage` tests (print part: 05b, or 05a under Q-S1 (c)) | 4, 5 |
| U8 Disabled explains | `ProposalEditor`, `ProposalPage`, `sheets` tests | 4–6 |
| U9 Refusals | `ProposalPage.test.tsx`; `proposals-access.spec.ts` | 4, 7 |
| U10 No internal facts | `text.test.ts` cases 1–3 | 2 |
| U11 Money input | `ProposalEditor.test.tsx` | 4 |
| U12 No reservation wording | `text.test.ts`; `ProposalPage.test.tsx` S-P-SENT; editor hint | 2, 4, 5 |
| U13 Copy fallback | `ProposalPage.test.tsx` | 5 |
| D-6 (a), (b) | P7 `Home.test.tsx`, P8 `leads-flag.spec.ts`, P9 `ApprovalsPage.test.tsx` | 3 |
| Smoke | `smoke.spec.ts` 3c (P6) | 7 |

**Full suite green:** CP1 and CP2 (lint, typecheck, unit, hooks ≥ 300, DB at `<N>` ending with the migrations-twice line, e2e, smoke, build), every job green, and the 8d dev run green. **Existing behaviour unchanged:** every existing test file unedited except P1–P9 (P1–P6 under the technical pre-approval, P7–P9 approved by Sankar 2026-12-21); `effect.test.ts`, `ApprovalsPage.test.tsx` and `smoke.spec.ts` additions only (apart from P9); the "Must not change" commands print nothing; characterization green before and after.

**Orchestrator only:** every push (CP0, CP1, CP2), ticking this plan, the floor text (P-D8), the 8d dev push (announced) and dispatch, evidence copies, the 9b docs PR. **Sankar only:** the plan gate (incl. Q-S1), the merge, the 9b docs PR and the roadmap split PR, anything on staging or prod.

## Deviations from plan
(none yet)

## Session log

#### planner · Stage 1 intent draft · 2026-12-11
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md (worktree and `origin/main`); `.claude/skills/ai-native-sdlc/SKILL.md` (Stage 1); 04 intent.md, spec.md (T1–T9, FR-3, API "05 interface", N8 note, proposed architecture changes 1–7, out of scope) and plan.md (N7/N8 notes); migrations `…000003_settings_reference.sql` (services, tariffs, locations columns, proposal settings), `…000004_leads.sql` (stages, `set_lead_stage`), `…000009_approval_requests.sql` (`check_approval_terms`, `insert_approval_request`, `approved_request_for`, `void_approval`); `web/src/staff/approvals/effect.ts`, `WithdrawSheet.tsx`; proposal mentions in `LeadDetail.tsx`, `Home.tsx`, `Tariffs.tsx`, `Followups.tsx`, `Locations.tsx`. `origin/docs/04-closeout` doesn't exist, so 04's architecture rules were read from 04 spec "Proposed architecture changes". The PRD v1.2 (Claude Docs) wasn't reachable from this session.
- Produced: `sdlc/features/05-proposals/intent.md` (draft, 10 questions for Sankar), this stub. Branch `feat/05-proposals` from `origin/main` 9bd7a69 (upstream unset so a bare push can't target `main`).
- State: done (waiting at the intent gate)
- Assumptions / open issues: [Certain] roadmap.md on `main` still shows 04 holding the schema lock; it must move to 05 on `main` with Sankar's OK. [Certain] 04's 05-interface is fixed (one request per version, `approved_request_for`, `void_approval` only from a `require()`-guarded definer function, lead-first lock order, `lead_overview` column freeze). [Certain] Sankar's 2026-12-10 zero-net decision ("Overall: same as tariff") is carried in as an intent item and metric 6. [Likely] Size is at the 2-week limit; fallback split 05a/05b is named in Constraints. [Uncertain] Whether PRD §4.3/§6.3 already settle questions 4, 5, 7, 8 or 9 differently; the orchestrator should check before the gate.
- Next: orchestrator — check the questions against PRD v1.2 §4.3 and §6.3; Sankar — answer (or confirm) the 10 questions at the intent gate; then orchestrator moves the schema lock from 04 to 05 on `main` and dispatches Stage 2 (architect, designer, then tester), with the architect deciding whether the DB enforces "every line shares a period".

#### designer · Stage 2 UX flows & screens · 2026-12-11
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; 05 intent.md (approved); 04 spec.md (AC-U1–U10, FR-2, FR-3, FR-5, API "05 interface", UX §0–§6); `web/src/shared/ui.tsx`, `format.ts`; `web/src/staff/leads/LeadDetail.tsx`, `Extensions.tsx`, `LeadFlag.tsx`; `web/src/staff/approvals/ApprovalsPage.tsx`, `WithdrawSheet.tsx`, `CommercialEffect.tsx`, `effect.ts`, `status.tsx`, `data.ts`; `web/src/staff/pages/Home.tsx`; migration 3 (services, tariffs, settings seeds).
- Produced: `sdlc/features/05-proposals/ux.md` (flows P/Q/R; lead Proposals card; builder; proposal page with 13 version states; send panel with valid-until, copy text and print; sheets for ask, mark sent, accepted, declined, discard, make changes, N7 withdraw; 04 queue changes incl. "Overall: same as tariff" and "Voided"; client text template and printable page; AC-U1–AC-U13; history notes and refusal texts; 15 architect needs; questions D-1–D-7). Not committed: the designer has no shell; orchestrator commits with prefix `design:`.
- State: done
- Assumptions / open issues: [Certain] `sdlc/product/references/ui-reference.md` doesn't exist yet; 04's spec UX section served as the reference. [Certain] 04's extension-only history notes (withdraw, decide, won/lost trigger) would read wrongly for proposal requests (ux.md §13 item 8). [Likely] Valid-until is chosen at sending (not stored on drafts), so copy, print and mark-sent share one date (§6.3, §13 item 7). [Likely] Proposal and extension requests are kept apart on the lead page (Extensions card and flag banner show extensions only). [Uncertain] D-1 (deposit base), D-2 (approval carry-over for note-only change) and D-4 (rejected/withdrawn stays frozen vs intent Q10 wording) need Sankar; D-6 edits two existing test assertions and needs his OK.
- Next: architect — reconcile spec.md technical sections with ux.md §13 (read models, tariff read, draft concurrency, valid-until at send, 04 note texts, proposal ref on approval cards); orchestrator — merge ux.md into spec.md "UX flows & screens", list conflicts, and put D-1–D-7 to Sankar at the spec gate; tester — map every `S-…` state and AC-U1–AC-U13 in the Test strategy.

#### architect · Stage 2 spec (technical sections) · 2026-12-11 (committed by the orchestrator 2026-12-21)
- Read: as listed in spec.md's header and source note (intent, 04 spec and migration 9, migrations 3 and 4, ux.md §12–§14).
- Produced: `sdlc/features/05-proposals/spec.md` (draft): T1–T12, functional ACs, FR-1 (the one migration, proven on Postgres 16: 569 ok, re-run clean, with one equally strict policy-set count 40 → 46), FR-2–FR-5, reconciliation with ux.md (items 1–6), open points for the tester, proposed architecture changes 1–6, risks, questions D-1/D-2/D-4/D-5/D-7 and A-1/A-2 for Sankar, size check (about 3 weeks; recommends 05a/05b split with the whole migration in 05a).
- State: done. The session ended before this entry and the commit; the orchestrator found the file complete in the worktree on 2026-12-21 and committed it unchanged.
- Next: tester — Stage 2 Test strategy (incl. the open points); orchestrator — merge ux.md into spec "UX flows & screens"; then the Stage 2 gate with Sankar (D-1, D-2, D-4, D-5, D-7, A-1, A-2, D-6, the 05a/05b split).

#### tester · Stage 2 test strategy · 2026-12-21
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; `.claude/skills/ai-native-sdlc/SKILL.md` (Stage 2, Test strategy); 05 intent.md, spec.md (T1–T12, AC-1–AC-20, FR-1 incl. its functions, view and refusal texts, FR-2–FR-5, open points), ux.md (all `S-…` states, AC-U1–AC-U13, §12–§14); 04 spec "Test strategy" (format); `tests/run.sh`, `approvals.sql` (helpers, §14), `rls.sql` §1, `grants.sql` outline, `db-junit.mjs` and `tools/db-junit.test.mjs` floors; `web/e2e` (config projects, `run-scope.teardown.ts`, `helpers/approvals.ts`, `rest.ts`, `users.ts`, `smoke.spec.ts`, `leads-flag.spec.ts`); `ApprovalsPage.test.tsx`, `Home.test.tsx`, `LeadFlag.test.tsx`, `effect.test.ts`, `web/src/fixtures/postgrest.ts`.
- Produced: spec.md "## Test strategy" (replacing the placeholder and the architect's open points with decisions): rules; decisions on T7 (no `service_role` grant; a spec-local proposal scope check instead), T6, the §14-style check, settings and the race script; 05a/05b marking on every row; AC → test map for AC-1–AC-20 and NFR-02, AC-U1–AC-U13, and every `S-…` state; DB, race, unit and e2e detail; regression and smoke membership; characterization list; changes to existing tests P1–P9; gaps A1–A4, D-A–D-E. This entry. Commit "test: 05 Stage 2 test strategy".
- State: done
- Assumptions / open issues: [Certain] D-6(a) also moves `web/e2e/specs/leads-flag.spec.ts` (P8), which ux.md didn't list; P7–P9 need Sankar's OK at the gate, P1–P6 are additive or floor updates. [Certain] AC-16 gets no new `rpc()` unit case: it would pass before 05 exists (04's generic hint pass-through); it is proven by DB hints plus coded sheet states. [Likely] `expired` fixtures can be built by an owner's first write of the sent group with past dates (the version guard is `before update or delete`); fallback: disable the guard inside a rollback. [Likely] the NFR-02 plan check (no Seq Scan on the proposal tables at 4,000 versions) holds; if not, an Actual Rows bound replaces it before Stage 3b ends. [Uncertain] status `voided` may be unreachable through the seven actions (A3); `closed`/`voided` have no designer words (D-A); a draft carrying an approval has status `approved` with no designed panel (D-B); void-reason copy differs between ux §9.4 and FR-1 (D-E).
- Next: orchestrator — merge ux.md into spec "UX flows & screens"; put D-1–D-7, A-1, A-2, D-6 (P7–P9), the 05a/05b split and D-D to Sankar at the Stage 2 gate; architect — A1–A4; designer — D-A, D-B, D-C, D-E; then Stage 3a plan with the tester's step order.

#### architect · Stage 2 tester gaps A1–A4, D-E · 2026-12-21
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; 05 spec.md (T1–T12, ACs, FR-1, reconciliation, Test strategy incl. gaps A1–A4 and D-A–D-E), ux.md §4.4, §9.4, §13; plan.md session log; migration 9 (`other_super_admins`, `approved_request_for`, `void_approval`, `close_approvals_on_lead_closed`); `tests/rls.sql` policy-set check.
- Produced: spec.md only (ux.md not touched by the architect; it has uncommitted edits from the parallel designer pass, left unstaged). A1: the function now follows the view: `already_sent` is checked before currency in `request_proposal_approval`, `mark_proposal_sent` and `discard_proposal_version`; AC-6 and AC-13 state the blocker-to-code mapping. A2: availability note 500 (designer's limit) in the table check and `proposal_write_draft`; AC-2 updated. A3: `voided` confirmed unreachable through the seven actions and 04's actions; kept defensively; reconciliation item 1 and the risk line corrected. A4: confirmed (`other_super_admins` order and join; screens copy it). D-E: the designer's final §9.4 wording wins and is applied to FR-1 and AC-8 before the build (reconciliation item 7, with constraints). FR-1 re-proved on Postgres 16.16 (`pb-cctest05`): 569 ok with the 40 → 46 policy-set change on the scratch copy only, race green, every migration re-run clean, behavioural check of A1/A2 green; new sha256 `40e77a1c…f59670`. Commit "arch: 05 spec: tester gaps A1–A4 and D-E".
- State: done
- Assumptions / open issues: [Certain] The parity manifest now reports 1069 lines (1041 on 2026-12-11); it ran identical twice, so this reflects `main`'s merged changes, not FR-1. [Certain] Multi-cause line fixtures can't pin the function's code (it stops at the first failing line); single-cause fixtures do. [Likely] The designer's §9.4 wording needs a fourth form for a whole never-sent proposal discarded; flagged in item 7. [Uncertain] none.
- Next: designer — finish D-A to D-E in ux.md (incl. the void-reason forms and, optionally, the 500-character message); architect — apply the final void reasons to FR-1 and AC-8, re-prove, update the sha256; orchestrator — Stage 2 gate with Sankar.

#### designer · Stage 2 tester gaps D-A–D-E · 2026-12-21 (logged by the orchestrator; the designer has no shell)
- Read: ux.md, spec.md (design decisions, FR-1 copy, AC-8, reconciliation, Test strategy and gaps), intent.md, `Home.tsx` (`requestLine`).
- Produced: ux.md ("Changes 2026-12-21" at the top): D-A badges and panels for `closed` ("Request closed") and `voided` ("Approval cancelled", S-P-VOIDED); D-B carried draft shows the send panel (S-P-DRAFT-CARRIED, S-ED-APPROVAL-CARRIED, S-ED-CARRY-LOST, S-SEND-BLOCKED); D-C word bans cover only app-added text; D-E final void reasons per function in §12 and the note "Approval for proposal {ref}, version {n} cancelled: {reason}"; refusal codes renamed to the architect's, texts per code per sheet (S-ED-DISCARDED, S-ED-NOT-CURRENT); D-D recommends D-6 (a) and (b) in 05a (§9.8).
- State: done
- Next: architect — apply §12's five void reasons and the cancel note to FR-1 and AC-8, re-prove, new sha256; tester — update the AU2/U10/U12 and panel rows for the new states; orchestrator — Sankar's gate.

#### orchestrator · UX section · 2026-12-21
- Decision (process): spec.md's "UX flows & screens" stays a pointer to ux.md rather than a copy, so the designer's file is the single source and can't drift. The reconciliation items stay in spec.md.

#### architect · Stage 2 FR-1 final void wording and re-proof · 2026-12-21
- Read: ux.md §12 and §13 (5c41123); spec.md FR-1, T2, AC-8, reconciliation; migration 9 (`approval_overview`, `void_approval`); `tests/run.sh`, `tests/parity/manifest.sql`.
- Produced: spec.md only. FR-1's five void reasons and the "cancelled" lead note are now exactly ux §12's; T2 and AC-8 quote them; reconciliation item 7 (applied; every other §12 text re-checked against FR-1 after A1, A2 and this change: all match, with one reading note on `version_not_draft`'s template; FR-1's text stands) and new item 9 (ux §13 item 16: `voided` unreachable confirmed; item 17: reads confirmed, no new column). Re-proved on Postgres 16.16 (`pb-cctest05`, stopped after): 569 ok, race green, every migration re-run clean, "1069 lines"; four of the five void reasons checked in use; new sha256 `121bd29d…f5c5d4b0`. Commit "arch: 05 FR-1: final void wording (ux §12), re-proof".
- State: done
- Assumptions / open issues: [Certain] Correction to my previous entry: the parity count change isn't from `main` (that merge was docs-only). The 2026-12-11 FR-1 text itself gives 1069 today; the count is the schema (1021 with FR-1 on a fresh build) plus 48 lines of test helpers left by the DB checks; A1, A2 and the void wording change only hashes. The 1041 in the 2026-12-11 note can't be reproduced; the likely cause is a number taken from an earlier draft (Proof note). [Certain] "Version {m} was sent instead" can't be reached today, like status `voided`; kept on purpose. [Uncertain] none.
- Next: orchestrator — Stage 2 gate with Sankar (D-1, D-2, D-4, D-5, D-7, A-1, A-2, D-6, 05a/05b split, D-D); tester — write the AC-8 checks to the final reasons and pin `already_sent` per A1.

#### tester · Stage 2 test strategy, gaps resolved · 2026-12-21
- Read: ux.md "Changes 2026-12-21" and the changed sections (§0, §0.1, §3, §4.4–§4.7, §5, §6.2–§6.3, §7, §9.4, §10, §11, §12 void reasons, §13 items 16–17; 5c41123); spec.md "Decided:" lines on A1–A4 and D-E, reconciliation items 7–9, AC-2/6/8/13 and FR-1 "Proof" re-proofs 1 and 2 (e23b1f8, b935fe4; sha256 `121bd29d…d4b0`).
- Produced: spec.md "Test strategy" updated: new states mapped (S-P-VOIDED, S-P-NO-LONGER-NEEDED for `closed` incl. reopened actions, S-P-DRAFT-CARRIED, S-ED-APPROVAL-CARRIED, S-ED-CARRY-LOST, S-SEND-BLOCKED, S-ED-DISCARDED, S-ED-NOT-CURRENT, S-PR-NOT-READY additions, expanded coded S-ASKP/S-MS/S-MC/S-ACC/S-DEC-P/S-DIS errors, S-P-REPLACED's new sentences, the carried-draft Discard exception); AC-U2, AC-U5, AC-U10 (new "tariff in staff note prints unchanged" case), AC-U12 rows revised; AC-8 pinned to the five final void reasons and the "cancelled" note; AC-13 A1 pairing on single-cause fixtures plus the pinned v1-sent / v2-draft case; AC-2 note limit 500/501; `voided` and "Version {m} was sent instead" built by fixture only through 04's internal `void_approval` / `insert_approval_request` as postgres; AC-18 step 8 now expects the carried draft (D-2); P7–P9 marked 05a provisionally (D-D); a "Resolved:" line under each gap A1–A4, D-A–D-E. Commit "test: 05 test strategy: gaps resolved (new states, final void wording)".
- State: done
- Assumptions / open issues: [Certain] every tester gap is closed; what remains is Sankar's gate: D-1, D-2, D-3, D-5, D-7, A-1, A-2, D-6 (P7–P9) and its 05a placement (D-D), the 05a/05b split. [Likely] the "sent instead" fixture works with `insert_approval_request` on v1's below-tariff terms; the exact setup is settled at Stage 3b through 04's own functions. [Likely] the `expired` fixture by an owner's first write of the sent group (fallback unchanged). [Uncertain] the NFR-02 no-Seq-Scan plan check (fallback: an Actual Rows bound).
- Next: orchestrator — merge ux.md into spec "UX flows & screens" and take the Stage 2 gate to Sankar; then planner Stage 3a with the tester's step order.

#### orchestrator · Stage 2 gate · 2026-12-21
- Sankar approved every recommendation ("approve", 2026-12-21): D-1 offered rent (fixed deposit per unit), D-2 carry-over, D-3 third availability sentence added, D-4 frozen, D-5 no changes after accepted, D-6 (a) and (b) in 05a (tester's P7–P9 approved), D-7 no outcome after expiry, A-1 one notice per proposal (longest), A-2 04's notes kept; split into 05a (whole migration, ~2 weeks) and 05b (~4–5 days, no migration).
- FR-1 already follows every recommendation except D-3's added sentence, which is client text (FR-4 template), not migration SQL — the planner/architect confirm at Stage 3a.
- Roadmap split (05 → 05a, 05b) goes to `main` through a docs PR for Sankar to merge.
- Next: planner — Stage 3a plan for 05a; architect — plan review; tester — tests-first lines.

#### planner · Stage 3a plan (05a) · 2026-12-21
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; `.claude/skills/ai-native-sdlc/SKILL.md` (Stage 3a); 05 intent.md, spec.md (T1–T12, AC-1–AC-20, FR-1 block and proofs, FR-2–FR-5, data model, existing code, API, reconciliation, Test strategy with 05a/05b marks, P1–P9, step order), ux.md (§0, §1, §3, §4.6, §6, §9.8, §10, §14); this plan's session log (orchestrator's Stage 2 gate entry); 04 plan.md (format, local e2e method, 6d fallbacks, 8a); 00c plan (`test:e2e:local`, branch `feat/00c-staging-and-release-path`); code read-only: `web/src/main.tsx`, `staff/pages/Home.tsx` (`COMING`, `requestLine`), `staff/leads/data.ts`, `supabase/migrations/` list and migration 3 (`locations` columns), `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs`, `web/e2e/helpers/parity.ts` (rows 1–3), `.github/workflows/regression.yml` (dispatch input).
- Produced: this plan (files, migration, steps 1–9 as seven tester/builder/verifier groups plus checkpoints, decisions P-D1–P-D10, questions Q-S1 and Q-D1, risks R1–R11, proof of done for 05a). Commit "plan: 05a Stage 3a plan draft".
- State: done (draft for the architect's plan review and Sankar's plan gate)
- Assumptions / open issues:
  - [Certain] FR-1 needs no change for any gate answer. The extracted block hashes to `121bd29d…f5c5d4b0`. D-1 is `v_price` for months and `deposit_paise × qty` for fixed; D-2, D-4, D-5, D-7, A-1 and A-2 are built as recommended. D-3's third sentence is FR-4 client text (`text.ts`), not FR-1: the migration mentions space only in two SQL comments.
  - [Certain] A dev push before the merge turns the `main` nightly's parity rows red (the comparator diffs dev against the running ref's migration files). So 8d is CP2, then the push, then a branch-ref dispatch, then a same-day merge (P-D7).
  - [Certain] The "≥ 569" floor text in CLAUDE.md and the verifier agent must move with the merge, not on `main` before it, because `main`'s suite reaches the new count only when 05a merges (P-D8).
  - [Likely] The printable page belongs in 05a (Q-S1 (c)). Otherwise 05a's panels say "copy or print" with no print button. Sankar decides at the plan gate.
  - [Likely] Step 4 (the editor) is the one builder step that may need two sessions. Its split point is named.
  - [Uncertain] Whether 00c merges first and conflicts with P2–P4's captures (R5). If it does, re-capture.
  - Spec housekeeping for the architect or orchestrator: the spec's status line, the lock note and the Test strategy's "not yet answered" line are stale; FR-5's first bullet is done.
- Next: architect — plan review (P-D1 interfaces, P-D7, step 1); designer — Q-D1 (and the interim words if Sankar picks Q-S1 (b)); tester — fill the "Tests first:" red lines for steps 1–7; orchestrator — the roadmap split PR on `main` (row text in the planner's handoff), then Sankar's plan gate with Q-S1.

#### architect · Stage 3a plan review (05a) · 2026-12-21
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md (worktree and `origin/main`: schema lock 05 since `39ead32`); spec.md (FR-1 block re-extracted, sha256 `121bd29d…d4b0`; FR-2–FR-5, data model, API, NFRs, questions); ux.md §6.1, §13, §15 (f1a748b; not edited); this plan (86f8d13) and its session log; 04 plan.md 8a/8b (dev push order, the blocked agent apply); `supabase/migrations/` list; `.github/workflows/regression.yml` (dispatch on any ref, checkout of the dispatched ref, no environment gate); `tests/grants.sql` §4 (generic API-role rules), `tests/rls.sql`; `web/src/main.tsx` (`staleTime` 20 s), `staff/settings/data.ts` (`useAction`, `useSettings`), `staff/approvals/{data.ts,WithdrawSheet.tsx,effect.ts}`, `staff/leads/{data.ts,LeadDetail.tsx}`; migration 3 (`locations` columns).
- Produced: plan.md amended (header schema-lock release at 9a; files table row for `approvals/data.ts`; `useProposalTariffs` in 2a/2c/5a; 6a/6b `APPROVAL_REFRESH`; 8a F2 routing; 8d rewritten; 8e, 9b; P-D7 endorsed with conditions; P-D8 decided; new "Architect review" block A-R1–A-R4). spec.md housekeeping: header status approved 2026-12-21, lock line (on `main`, PR #17), FR-5 (first bullet done; dev-push timing per P-D7), FR-2 `APPROVAL_REFRESH` line, backward-compat and risk lines, gate answers noted under "Questions for Sankar". FR-1 untouched (hash re-checked). Test strategy's "not yet answered" left for the tester. Commit "arch: 05a Stage 3a plan review".
- State: done
- Assumptions / open issues:
  - [Certain] Compliant: one migration `20261211000010_proposals.sql` (sorts after `…000009`), one transaction, explicit grants only, no `service_role` grant, six `(select …)` policies (P1 40 → 46), no `leads`/`lead_overview` change, P-D1's status and blocker unions match FR-1's view, test paths tester-owned, CP1/CP2 as the pace rules, CP0 as 04's D12.
  - [Certain] Two gaps fixed: the read-only view's "Priced on the tariff from {date}" needs a `tariffs` read (A-R1); 04's `APPROVAL_REFRESH` lacks `"proposals"`, so withdraw and decide left proposal status stale (A-R2).
  - [Certain] The old 8d sequence would fail: `git switch feat/05-proposals` errors while a worktree holds the branch, and `git pull --ff-only` has no upstream. Replaced by a detached switch to `origin/feat/05-proposals` with a clean-tree check.
  - [Likely] Adding `"proposals"` to `APPROVAL_REFRESH` keeps every 04 test green (no test asserts the list; on the lead page it refetches only the card). If not, the safer alternative in A-R2 applies; no 04 test is edited.
  - [Likely] The dev apply needs Sankar's Terminal, as in 04 (auto-mode check).
  - [Uncertain] Q-S1 is still Sankar's (designer and planner both recommend (c)); if (c), `PrintPage.tsx` is the one place that also needs `useProposalTariffs`/`useProposalLocations`, no new interface.
- Next: tester — fill the "Tests first:" red lines for steps 1–7 (incl. A-R1 in 2a/5a and A-R2 in 6a) and the Test strategy's gate wording; orchestrator — Sankar's plan gate (Q-S1, P-D8's `CLAUDE.md` edit, P-D7's same-day merge condition), then step 1.

#### designer · 05a Stage 3a (Q-D1, Q-S1) · 2026-12-21 (logged by the orchestrator; the designer has no shell)
- Read: plan.md (P-D4, Q-D1, Q-S1), spec.md, ux.md.
- Produced: ux.md §15 "05a interim" and a Changes line (commit f1a748b): P-D4 confirmed with status panel heading and body (no actions) for accepted, declined, discarded (S-P-ACCEPTED-INTERIM, S-P-DECLINED-INTERIM, S-P-SENT-INTERIM); 05b controls not rendered; option (b) copy-only wording in §15.2.
- State: done
- Assumptions / open issues: [Certain] 05b only adds controls; no 05a interim text changes. [Likely] Sankar picks (c). [Uncertain] Under (b), FR-1's `approval_not_needed` and `already_approved` texts still mention print; recommend leaving them.
- Next: Sankar — Q-S1 at the plan gate; tester — use §15 state names, absent-control checks in one `describe` block "05a interim: 05b controls absent".
