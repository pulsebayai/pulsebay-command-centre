# Plan: Approvals queue (04)
Spec: ./spec.md (approved 2026-12-10, c9bec27) · Intent: ./intent.md (approved 2026-12-10) · Status: approved for build (architect review 2026-12-10; technical pre-approval) · Schema lock: 04 (exactly one migration, `20261210000009_approval_requests.sql`) · Architecture lock: none

**How to read this plan.** Steps 1–7 run on `feat/04-approvals-queue`. Step 8 runs after the merge and is not builder work. Every copy string, state ID and SQL text comes from spec.md; this plan says where each piece goes, not what it says. When a step says "the spec's copy", the builder copies the quoted text from the named spec section exactly.

## Files that change
| Path | New/mod | Why | Owner | Step |
|---|---|---|---|---|
| `supabase/migrations/20261210000009_approval_requests.sql` | new | FR-1, byte for byte from the spec block | builder | 2 |
| `web/src/shared/ui.tsx` | mod (`Sheet` only) | FR-5: stack-aware Escape, focus in, Tab trap, focus return, `busy`, `returnFocus` | builder | 1 |
| `web/src/staff/auth/Reverify.tsx` | mod | pass `busy` to its `Sheet` (step 1); `ensureFresh(opts?: { force?: boolean })` and export the fresh-code context as `FreshCtx` (step 3) | builder | 1, 3 |
| `web/src/shared/supabase.ts` | mod | FR-2: `RpcError` with `hint`; `rpc()` throws it | builder | 3 |
| `web/src/staff/auth/AuthContext.tsx` | mod | export `AuthCtx` and its value type `AuthValue` (test seam, decision D4) | builder | 3 |
| `web/src/staff/leads/data.ts` | mod (additions only) | `LeadExtension` type and `useLeadExtension(id)`; `Lead`, `LEADS_COLUMNS`, `LeadRow` unchanged | builder | 3 |
| `web/src/staff/approvals/data.ts` | new | FR-2 types, read hooks, action hooks, `deciders()` | builder | 3 |
| `web/src/staff/approvals/effect.ts` | new | FR-3 `commercialEffect()` and the terms types | builder | 3 |
| `web/src/staff/approvals/status.tsx` | new | status and overdue badges (word + icon), type labels, working-day and date text helpers | builder | 4 |
| `web/src/staff/approvals/WithdrawSheet.tsx` | new | A4 "Withdraw request" sheet, shared by the lead page and the queue | builder | 4 |
| `web/src/staff/leads/LeadFlag.tsx` | new | A1 banner states, A2 extended strip, A3 "Ask for more time" sheet | builder | 4 |
| `web/src/staff/leads/Extensions.tsx` | new | §3 "Extensions" card | builder | 4 |
| `web/src/staff/leads/LeadDetail.tsx` | mod | use `LeadFlag` and `Extensions`; Won/Lost sheet line; `REFRESH` gains `"approvals"`, `"lead_extension_state"`; export `WonSheet` and `LostSheet` | builder | 4 |
| `web/src/staff/approvals/CommercialEffect.tsx` | new | C4 block (AC-21) | builder | 5 |
| `web/src/staff/approvals/ApprovalsPage.tsx` | new (default export) | `/approvals`: C1–C3, every S-Q and S-DEC state | builder | 5 |
| `web/src/staff/pages/Home.tsx` | mod | H1 "Approvals" card (super admins), H2 "My requests" card | builder | 5 |
| `web/src/staff/Layout.tsx` | mod | §6 nav item and count pill (super admins) | builder | 5 |
| `web/src/main.tsx` | mod | lazy `approvals` route | builder | 5 |
| `web/src/shared/ui.test.tsx` | mod (new `describe` blocks only) | FR-5 characterization, then FR-5 behaviour | tester | 1 |
| `web/src/staff/auth/Reverify.test.tsx` | new | `busy` on "Confirm it's you" | tester | 1 |
| `web/e2e/specs/sheets.spec.ts` | new | FR-5 on the existing sheets in a real browser | tester | 1 |
| `tests/approvals.sql`, `tests/approvals-race.sh` | new | AC-1 to AC-14, AC-16 plan check, AC-22; the two-session race | tester | 2 |
| `tests/rls.sql` | mod (E1 only) | policy set 38 → 40, equally strict | tester | 2 |
| `tests/run.sh` | mod (E5 only) | run `approvals.sql` after `rls.sql`, then the race script, before the manifest | tester | 2 |
| `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs`, `tests/tools/fixtures/run-sh/{pass,short}.txt` | mod (E2–E4) | floor to the real count; re-captured fixtures | tester | 3 |
| `CLAUDE.md`, `.claude/agents/sdlc-verifier.md` | mod (approved by Sankar 2026-12-10; see "Sankar OKs" below) | the `test:db` floor text "≥ 362" → the new floor (docs follow the change, as in 00b 6g) | orchestrator | 3 |
| `web/src/shared/supabase.test.ts` | new | `rpc()` characterization, then AC-19 | tester | 3 |
| `web/e2e/specs/leads-flag.spec.ts` | new | characterization: banner, Home tiles, staff nav, landlord on a lead URL | tester | 3 |
| `web/src/staff/approvals/{effect.test.ts,data.test.ts}` | new | AC-15, AC-18 hooks, query shapes | tester | 3 |
| `web/src/fixtures/**` (for example `postgrest.ts`, `signed-in.tsx`) | new, optional | shared unit-test helpers (fake PostgREST, signed-in wrapper). Under `**/fixtures/**`, so tester-owned and scanned by `fixture-hygiene.test.mjs` | tester | 3–5 |
| `web/src/staff/approvals/status.test.tsx`, `web/src/staff/leads/{LeadFlag,Extensions}.test.tsx` | new | AC-U2, AC-22 unit, AC-23, AC-U1/U5/U8 on the lead page | tester | 4 |
| `web/src/staff/approvals/{CommercialEffect.test.tsx,ApprovalsPage.test.tsx}`, `web/src/staff/pages/Home.test.tsx`, `web/src/staff/Layout.test.tsx` | new | AC-6/7 screen, AC-18, AC-20, AC-21, AC-24, AC-U1–U8, AC-U10 | tester | 5 |
| `web/e2e/specs/{approvals,approvals-access}.spec.ts`, `web/e2e/helpers/approvals.ts` | new | AC-17 journeys, AC-6/8/9/12/18/24 screens, AC-U3/U4/U9/U10 | tester | 6 |
| `web/e2e/smoke/smoke.spec.ts` | mod (E6: one test appended) | "3b. no console errors or page errors on /approvals" | tester | 6 |
| `.github/workflows/ci.yml` | mod, **only if step 6d's F2 is applied** | shard the `e2e` job 2 ways, merge reports in `summary`, `all-green` needs both shards (R4 fallback) | builder | 6d |
| `tests/hooks/repo-config.test.mjs` | mod, **only with F2** | its `ci.yml` cases updated, equally strictly, for the sharded job | tester | 6d |
| `sdlc/features/04-approvals-queue/plan.md` | mod | ticks, deviations, session log | orchestrator (and each role's own handoff) | all |

**Must not change all feature long** (verifier, every green check):
```bash
cd ~/projects/pulsebay-command-centre
git diff --name-only main...HEAD -- tests/foundation.sql tests/settings.sql tests/leads.sql tests/grants.sql tests/shim.sql tests/parity tests/hooks \
  web/e2e/specs/team.spec.ts web/e2e/specs/prices.spec.ts web/e2e/specs/leads.spec.ts web/e2e/specs/landlord.spec.ts \
  web/e2e/specs/session.spec.ts web/e2e/specs/sign-in.spec.ts web/e2e/playwright.config.ts web/e2e/fixtures web/e2e/hosted \
  web/e2e/helpers/parity.ts web/src/staff/leads/data.test.ts web/package.json web/package-lock.json \
  .github supabase/config.toml supabase/seed.sql supabase/functions .claude/hooks tests/tools/playwright-projects.test.mjs
# prints nothing; exception: with step 6d's F2 only, .github/workflows/ci.yml and tests/hooks/repo-config.test.mjs
grep -rl code_not_fresh_again supabase/migrations
# prints nothing (the hint is client-only)
git diff --name-only main...HEAD -- supabase/migrations
# prints only supabase/migrations/20261210000009_approval_requests.sql (from step 2)
git diff main...HEAD -- web/src/shared/ui.test.tsx web/src/staff/leads/data.ts | grep -E '^-[^-]'
# prints nothing (additions only: existing ui.test.tsx cases and LEADS_COLUMNS untouched)
git diff --name-only main...HEAD -- web/src | grep -vE '\.test\.tsx?$|/fixtures/'
# prints only the builder files in the table above, each from its own step onwards
```
No new npm dependency (no axe-core). Nothing in `web/package.json` changes.

## Migrations
Exactly one, under 04's schema lock:
- **`supabase/migrations/20261210000009_approval_requests.sql`**: the spec's FR-1 block, byte for byte, whatever the build date. One transaction, safe to run twice. It adds `approval_requests` (guard, no-truncate and audit triggers; RLS `require_aal2` and `staff_read`), `approval_ref_seq`, the views `approval_overview` and `lead_extension_state`, re-expresses two columns of `lead_overview` (same 43 columns), adds the trigger `leads_close_waiting_approvals`, the four browser functions and the internal helpers. No `service_role` grant (T6).
- Copy it with a tool, never by retyping. The verifier's byte check:
  ```bash
  diff <(awk '/^### FR-1 /{f=1} f&&/^```sql$/{g=1;next} g&&/^```$/{exit} g' sdlc/features/04-approvals-queue/spec.md) \
       supabase/migrations/20261210000009_approval_requests.sql      # prints nothing
  ```
- **Owner action (after merge, step 8a):** `supabase db push --remote` on dev only. From that push on, the file can never be edited; any fix is a new migration (Risks R2).
- Staging and prod get it when they exist (00c, then the R1a release).

## Steps
**How every step runs** (Sankar's process speed-ups, 2026-12-09):
- One tester pass, one builder pass, one verifier pass per step. The tester commits `test:` with the red evidence in the commit body (each new test, its failure line, and the count). The builder commits `build:`. The orchestrator ticks the boxes and commits the log as `chore(sdlc):`.
- **Red check.** Steps 1, 3, 4 and 5 are UI or app-code steps: the tester's red evidence is enough, and the verifier confirms it at the green check (the listed tests exist, they now pass, and the commit body named a red reason for each). **Step 2 (migration, RLS, grants, security-definer functions, fresh-code rule) keeps a separate verifier red check before the builder starts.**
- **Characterization before change.** Where a step changes untested code, the tester first commits characterization tests that are green on today's code, with a non-vacuity proof (the verifier mutates the code in a scratch worktree and sees the case fail). Then the red tests.
- **Local loop (every verifier pass):**
  ```bash
  cd ~/projects/pulsebay-command-centre/web
  npm run lint && npm run typecheck && npm test && npm run test:hooks && npm run build && npm run test:smoke
  # DB: Postgres 16 in Docker (the host psql 18 is only the client)
  docker run -d --rm --name pb-04db -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:5433:5432 postgres:16
  PGHOST=127.0.0.1 PGPORT=5433 npm run test:db      # ends with "ok  every migration ran a second time without error"
  docker stop pb-04db
  ```
  **Local e2e** (steps that touch UI or e2e): the scratch-worktree method that worked on 2026-12-09 (316 passed): `git worktree add --detach <scratch>/e2e-wt HEAD`, then in it `supabase start -x studio,imgproxy,storage-api,realtime,logflare,vector,supavisor,postgres-meta`, then `supabase db reset --local` (a leftover local volume can hold an older migration set), build with `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` from `supabase status -o json`, run `npm run test:e2e` with `E2E_TARGET=local` and `E2E_SUPABASE_URL`/`E2E_ANON_KEY`/`E2E_SERVICE_ROLE_KEY`, then `supabase stop` and remove the worktree. Never touch `supabase/.temp` in the main checkout.
- **GitHub runs.** A full green PR run is required only at **CP1** (before the reviewer, end of step 7) and **CP2** (before merge). The orchestrator also pushes, without waiting, after step 2 (early CI signal on the migration) and after 6c (the first code run with step 6's full test set). AC-25 is measured only on code runs that include step 6's tests: the step-6 run, CP1 and CP2. `ci.yml` cancels an in-progress PR run on a new push, so no push is made while a run is still going.
- **Retries.** At most 3 builder fix attempts per step after a verifier FAIL; the same failure twice stops early. Then `Blocked - needs <planner|architect|designer|tester>: <question + options>`.
- **Build days** count from the day step 1 starts. Estimate: about 10 build days in total.

### Step 1 · Shared `Sheet` (FR-5, AC-U3) · build days 1–2
Every sheet in the app gains the new behaviour, so this goes first and alone.

- [x] **1a · tester · `test:` (two commits).**
  1. **Characterization (green today).** In `web/src/shared/ui.test.tsx`, append `describe("Sheet (characterization)")` ×2 modes (plain, StrictMode) with the Test strategy's seven cases (dialog role, `aria-modal`, `aria-label` = title; title is an `h2`; "Close" calls `onClose`; backdrop click calls `onClose`; Escape with one sheet open calls `onClose` once; footer only when given; `open={false}` renders nothing). The existing four scroll-lock and three Field cases stay byte for byte.
  2. **New behaviour (red).** Append `describe("Sheet focus and stack (FR-5)")` ×2 modes with the Test strategy's 13 cases, using the decisions below (D1, D2, D3). Write `web/src/staff/auth/Reverify.test.tsx` (mock `supabase.auth.mfa` with `vi.mock`, hold the verify promise open), including the case "force prompts even when the code is recent" (`ensureFresh({ force: true })` opens "Confirm it's you" with a token whose code is 1 minute old). Write `web/e2e/specs/sheets.spec.ts` with the Test strategy's cases on Team, Prices, Leads and Settings, including Reverify stacked over the invite and price sheets and the 390 × 844 "New lead" heading focus. Nothing is saved; the "Log a contact" lead is run-tagged and closed as lost in `afterAll`.
  - Tests first: `web/src/shared/ui.test.tsx` (the characterization block, 7 cases ×2 modes, green on today's code; then the FR-5 block, 13 cases ×2, red for these reasons. Cases 1 and 2: focus is not moved into the sheet. Case 3: Tab and Shift+Tab are not trapped. Case 4: both `onClose`s are called (`[1, 1]`, expected `[0, 1]`). Case 5: the first Escape also closes the lower sheet. Cases 6, 7, 8 and 13: focus is on `body` after the close (each test first puts focus inside the sheet, so today's "focus never moved" can't pass them by accident). Cases 9 and 10: `onClose` is called while busy. Case 11: the × button is not disabled. Case 12: Escape closes while busy (`[1, 2]`, expected `[0, 1]`). `npm run typecheck` also fails on the unknown `busy` and `returnFocus` props until 1b). `web/src/staff/auth/Reverify.test.tsx` (3 cases, red: Escape and a backdrop click close "Confirm it's you" while the code is being checked; after a good code, focus is on `body`, not on the button that asked). **The case "force prompts even when the code is recent" is written at 3a, not here:** it can only pass after 3b, and committing it now would keep `npm test` and `typecheck` red through 1c and step 2. `web/e2e/specs/sheets.spec.ts` (7 tests, red on the local stack. Tab leaves the invite sheet. Focus is not returned to the opener. Escape on the stacked "Confirm it's you" also closes the invite and price sheets. The price, location and Log a contact sheets don't move focus in. At 390 × 844 the "New lead" heading isn't focused, because the Name field's `autoFocus` wins) — seen by `cd web && npm test` and local e2e.
- [x] **1b · builder · `build:`.** `web/src/shared/ui.tsx`, `Sheet` only. New signature:
  ```ts
  export function Sheet({ open, onClose, title, children, footer, busy, returnFocus }: {
    open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode;
    busy?: boolean;
    returnFocus?: React.RefObject<HTMLElement | null> | (() => void);
  })
  ```
  Behaviour, exactly:
  - **Stack.** A module-level array of open sheets (one token per mounted, open `Sheet`, for example from `useId()`). Push when `open` becomes true; remove that token in the effect's cleanup. StrictMode's double effect must leave the stack balanced.
  - **Keys.** One `keydown` listener on `document` per open sheet. It acts only when this sheet is the top of the stack at the moment of the event. Escape: if `busy` is true, do nothing; else call the latest `onClose` (keep today's `closeRef` pattern; read `busy` through a ref too). Tab and Shift+Tab: trap focus inside this sheet's panel. Focusable elements are those matching `a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])` inside the panel. Tab on the last one, or from an element not in that list, goes to the first; Shift+Tab on the first, or from an element not in the list, goes to the last; `preventDefault()` in those cases only.
  - **Focus in (D1).** In the open effect, after pushing: remember `document.activeElement` as the opener. Wide means `window.matchMedia("(min-width: 768px)").matches`; when `window.matchMedia` doesn't exist (jsdom without a stub), treat the screen as wide. On wide screens, focus the first `input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])` in the panel; if none, the first focusable element other than the × button; if none, the heading. On narrow screens, focus the heading. The heading is always `<h2 tabIndex={-1}>` with `focus:outline-none` added to its classes. The sheet's focus move overrides any `autoFocus` inside it (Reverify's code box is the first field anyway).
  - **Focus return.** In the cleanup: if the opener is still in the document (`isConnected`), focus it; else, if `returnFocus` is a function, call it; else focus `returnFocus.current` when set.
  - **busy (D2).** While `busy` is true: Escape does nothing, a backdrop click does nothing, and the × button is `disabled`.
  - **No hiding (D3).** Never set `aria-hidden` or `inert` on a lower sheet or on the page. The trap is a focus trap only. The existing scroll-lock code is unchanged.

  `web/src/staff/auth/Reverify.tsx`: pass `busy={busy}` to its `Sheet`. Nothing else in that file in this step. No other caller changes.
  - Out of scope: any other UI kit component, any sheet's content, `ErrorNote`, the toast region, React Compiler lint advisories.
  - Tests first: 1a's red cases (26 in `ui.test.tsx`, 3 in `Reverify.test.tsx`, 7 in `sheets.spec.ts`) turn green, and `npm run typecheck` passes again. The characterization block and the existing seven `ui.test.tsx` cases stay green — seen by `npm test` and local e2e.
- [x] **1c · verifier · green check.** Local loop (no DB change, so `test:db` may be skipped this step) plus local e2e: `sheets.spec.ts` green, and `team.spec.ts`, `prices.spec.ts`, `leads.spec.ts` **unedited and green** (the evidence that existing callers still work). Non-vacuity of the characterization block in a scratch worktree of 1a's first commit: drop `aria-modal` → a case fails; drop the backdrop `onClick` → a case fails. Scope: builder touched only `ui.tsx` and `Reverify.tsx`; the tester touched only the three test files.
  - Tests first: none new — green check of 1a.

### Step 2 · Migration and DB checks (FR-1; AC-1 to AC-14, AC-16, AC-22) · build days 2–4
Security, RLS, grants and a migration: the separate red check stays.

- [x] **2a · tester · `test:`.** Write `tests/approvals.sql` and `tests/approvals-race.sh` (executable) exactly as the Test strategy's "Detail: DB checks" describes: personas Super A, Super B, Staff, Staff Two, Landlord (location `APRX`), Disabled, Unknown (`@example.test`, "E2E Approvals …"); a local `_refused(sql, msg, hint)` helper; §1–§11, §13 (setting change inside a rollback), §14 and §22 committed; §12, §16 inside `begin … rollback`; fixed-string `ok` lines with no email address in them; the made-up holiday 2026-12-16 with its precondition check. Apply **E1** to `tests/rls.sql` (add `('approval_requests', 's')`, `n = 38` → `n = 40`, the message as in the E1 row) and **E5** to `tests/run.sh` (append `tests/approvals.sql` to the file loop after `tests/rls.sql`; call `tests/approvals-race.sh` right after the loop, before the manifest; the migration re-run stays last). `MIN_CHECKS` is not touched yet.
  - Tests first: `tests/rls.sql` (E1), `tests/approvals.sql`, `tests/approvals-race.sh`, `tests/run.sh` (E5) — must fail because FR-1 doesn't exist: `tests/run.sh` stops at the E1 check naming the two missing `approval_requests` policies, after every earlier check prints `ok`; `psql -f tests/approvals.sql` on that database fails first with `relation "public.approval_requests" does not exist` or `function public.request_lead_extension(uuid, date, text) does not exist`; `tests/approvals-race.sh` fails with `decide_approval` does not exist (session A). — seen failing by the local Postgres 16 run.
- [x] **2b · verifier · red check.** On a fresh Postgres 16 container, confirm the three red reasons above, and that `tests/foundation.sql`, `settings.sql`, `leads.sql`, `grants.sql` and `rls.sql` up to E1 all print `ok`. A failure for any other reason (syntax, a helper name, a persona clash) goes back to the tester. Confirm the race script's trap leaves no `psql` process behind.
  - Tests first: as 2a.
- [x] **2c · builder · `build:`.** Create `supabase/migrations/20261210000009_approval_requests.sql` from the FR-1 block (copy, don't retype). Nothing else.
  - Out of scope: any other migration, any change to an earlier migration, `seed.sql`, any grant not in FR-1. If a check fails because of FR-1's text: `Blocked - needs architect` (FR-1 hasn't run on a hosted project, so an architect amendment is allowed; never an edit by the builder alone).
  - Tests first: 2a's files turn green — seen by local `test:db`.
- [x] **2d · verifier · green check.** Byte check (Migrations section) prints nothing. Local `test:db`: every check `ok`, including `rls.sql` §2 and §3 and `tests/leads.sql`, `tests/grants.sql` unedited, the race script's three lines, and "every migration ran a second time without error" (migration 4 re-run after FR-1). Record the exact passed count for step 3's floor. Full local loop and the "Must not change" commands. Then the orchestrator pushes the branch (no waiting; the PR's `db` job is read at 3d).
  - Tests first: none new — green check of 2a.

### Step 3 · Web data layer (FR-2, FR-3; AC-15, AC-18 hooks, AC-19) and the floor · build days 4–5
- [x] **3a · tester · `test:` (three commits).**
  1. **Floor (E2–E4).** `MIN_CHECKS` in `tests/db-junit.mjs` and `tests/tools/db-junit.test.mjs` → the passed count recorded at 2d. Re-capture `tests/tools/fixtures/run-sh/pass.txt` from a real green local run (same procedure as 00b), `short.txt` = `pass.txt` minus exactly one `ok` line; the "361" literals → floor − 1; the exact classnames list gains `tests/approvals.sql` and `tests/approvals-race.sh` if the capture forces it (equally strict, as 00b 6g). The orchestrator updates the "≥ 362" text in `CLAUDE.md` and `.claude/agents/sdlc-verifier.md` in the same step.
  2. **Characterization (green today).** `web/src/shared/supabase.test.ts`: `rpc()` returns `data`; throws an `Error` whose message is `friendly(...)` for the four Test strategy cases. `web/e2e/specs/leads-flag.spec.ts`: the Test strategy's characterization items 3, 4 and 5 (banner heading and "4 attempts without a reply." start, no banner after a reply, Lost needs no approval; Home's four "Your leads" labels in order and the five "Coming" cards; staff nav exactly ["Home", "Leads", "Enquiries", "Settings"]; landlord on `/leads/{id}` sees "Lead not found"). Neither asserts the sentence "Super-admin extensions arrive with the approvals queue."
  3. **New behaviour (red).** In `supabase.test.ts`, AC-19's nine hint codes plus the no-hint case. `web/src/staff/approvals/effect.test.ts` (AC-15, exact `toEqual`). `web/src/staff/approvals/data.test.ts` (AC-18: `useWaitingForMe` sends exactly two head counts and none for non-super; `useMyRequests` order, the 14-day cut with system time fixed, at most 5 rows plus `more`; `useApprovalQueue` and `useApprovalHistory` query shapes, including `limit=50` and `order=decided_at.desc,id.asc`; `useLeadApprovals`; the `deciders()` text cases). The hooks are tested against the signatures below.
  - Tests first: `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs`, `tests/tools/fixtures/run-sh/{pass,short}.txt` (E2–E4; green after the change, as they follow a real capture); `web/src/shared/supabase.test.ts` (characterization green; AC-19 red: `expected undefined to be 'lead_closed'`. The no-hint case also asserts `instanceof RpcError`, so it is red today too, not a case that passes before the code); `web/src/staff/auth/Reverify.test.tsx` gains "force prompts even when the code is recent" (moved from 1a; red: `ensureFresh({ force: true })` with a code 1 minute old resolves without opening "Confirm it's you", and typecheck fails with "Expected 0 arguments"); `web/e2e/specs/leads-flag.spec.ts` (green today; non-vacuity: the verifier deletes the banner block in a scratch worktree and the banner case fails); `web/src/staff/approvals/effect.test.ts` and `data.test.ts` (red: `Failed to resolve import "./effect"` / `"./data"`) — seen by `npm test`, `npm run test:hooks`, local e2e.
- [x] **3b · builder · `build:`.** Exactly these interfaces:
  - **`web/src/shared/supabase.ts`:**
    ```ts
    export class RpcError extends Error {
      hint?: string;
      constructor(message: string, hint?: string) { super(message); this.name = "RpcError"; this.hint = hint; }
    }
    // rpc(): if (error) throw new RpcError(friendly(error.message), error.hint || undefined);
    ```
    `must()`, `admin()` and `friendly()` unchanged.
  - **`web/src/staff/auth/AuthContext.tsx` (D4):** rename the internal type `Ctx` to `export type AuthValue` and export the context as `export const AuthCtx`. Nothing else changes. Component tests render inside `<AuthCtx.Provider value={…}>` with a made-up `Me`.
  - **`web/src/staff/auth/Reverify.tsx` (D4):** `export type EnsureFresh = (opts?: { force?: boolean }) => Promise<void>`; `ensureFresh` takes `opts` and, when `opts?.force` is true, skips the age check and always opens "Confirm it's you". Rename `const Ctx` to `export const FreshCtx = createContext<EnsureFresh>(async () => {})`; `useFresh` returns `EnsureFresh`. Existing callers (`useAction`, Team) call it with no argument and are unchanged. Component tests supply a spy through `<FreshCtx.Provider value={spy}>`.
  - **`web/src/staff/leads/data.ts` (additions only):**
    ```ts
    export type LeadExtension = { lead_id: string; extended_until: string | null; extended_at: string | null;
      extension_active: boolean; extension_count: number; extension_waiting: boolean };
    export const useLeadExtension = (id?: string) => useQuery({ queryKey: ["lead_extension_state", id], enabled: !!id,
      queryFn: async () => must(await supabase.from("lead_extension_state").select("*").eq("lead_id", id!).maybeSingle()) as LeadExtension | null });
    ```
  - **`web/src/staff/approvals/effect.ts` (FR-3):**
    ```ts
    export type PriceLine = { service: string; location: string; per: string; period: string; quantity?: number;
      tariff_paise: number; requested_paise: number };
    export type ApprovalTerms = { lines?: PriceLine[];
      deposit?: { tariff_paise: number; requested_paise: number; tariff_months?: number; requested_months?: number };
      notice?: { tariff_months: number; requested_months: number } };
    export function commercialEffect(terms: ApprovalTerms): { rows: { line1: string; line2: string }[]; overall?: string };
    ```
    Rows in this order: each price line, then the deposit, then the notice. Text exactly as FR-3 (plain "→"; `rupees()` and `plural()` from `shared/format.ts`; `pct = Math.round(|t − r| / t × 1000) / 10`, printed with `String()`).
  - **`web/src/staff/approvals/data.ts` (FR-2):**
    ```ts
    export type ApprovalType = "lead_extension" | "price_exception" | "deposit_change" | "notice_change";
    export type ApprovalStatus = "waiting" | "approved" | "rejected" | "withdrawn" | "no_longer_needed" | "voided";
    export type ApprovalRow = { id: string; ref: string; type: ApprovalType; lead_id: string | null;
      target_type: "lead" | "proposal_version"; target_id: string; target_version: number | null; extend_until: string | null;
      terms: ApprovalTerms; reason: string; requested_by: string; requested_at: string;
      decision: "approved" | "rejected" | "withdrawn" | "no_longer_needed" | null; decision_reason: string | null;
      decided_by: string | null; decided_at: string | null; voided_at: string | null; void_reason: string | null;
      requester_name: string; decider_name: string | null; lead_ref: string | null; lead_contact_name: string | null;
      lead_company: string | null; lead_stage: Stage | null; lead_owner_id: string | null; lead_owner_name: string | null;
      status: ApprovalStatus; closed_because: "won" | "lost" | null; waiting_working_days: number | null; overdue: boolean;
      decision_working_days: number | null };
    export const APPROVAL_REFRESH = ["approvals", "leads", "lead_activities", "lead_extension_state"];
    export const useApprovalQueue = (enabled: boolean) => …        // ["approvals", "queue"]; status=eq.waiting; order requested_at.asc
    export const useApprovalHistory = (enabled: boolean) => …      // ["approvals", "history"]; status=neq.waiting; order decided_at.desc, id.asc; limit 50
    export const useLeadApprovals = (leadId?: string) => …         // ["approvals", "lead", leadId]; lead_id=eq.{id}; order requested_at.desc
    export const useMyRequests = (userId: string, enabled: boolean) => …   // ["approvals", "mine", userId] → { rows: ApprovalRow[]; more: number }
    export const useWaitingForMe = (userId: string, isSuper: boolean) => … // ["approvals", "waiting-for-me", userId] → { waiting: number; overdue: number }
    export function useRequestExtension(opts: { done?: string; onDone?: () => void }) // useAction<{ p_lead: string; p_until: string; p_reason: string }>, refresh APPROVAL_REFRESH
    export function useDecide(opts: { onDone?: () => void })                         // see below
    export function useWithdraw(opts: { done?: string; onDone?: () => void })        // useAction<{ p_request: string; p_reason: string }>, refresh APPROVAL_REFRESH
    export function deciders(people: Person[] | undefined, excludeId: string | null): string
    ```
    All reads use `approval_overview` and `must()`; `select("*")`.
    - **`useMyRequests` (D6): one query.** `select("*", { count: "exact" })`, `.eq("requested_by", userId)`, `.or('status.eq.waiting,decided_at.gte."<iso>"')` where `<iso>` = `new Date(Date.now() − 14 × 86 400 000).toISOString()` computed inside `queryFn`, `.order("decided_at", { ascending: false, nullsFirst: true }).order("requested_at", { ascending: true })`, `.limit(6)`. Returns `{ rows: data.slice(0, 5), more: Math.max(0, (count ?? 0) − 5) }`. Waiting rows have a null `decided_at`, so they come first, oldest first; then decided rows, newest decision first.
    - **`useWaitingForMe`:** two head counts (`select("id", { count: "exact", head: true })`) on `approval_overview`: `status=eq.waiting` and `requested_by=neq.{userId}`; the same plus `overdue=is.true`. `enabled: isSuper`, `refetchInterval: 120_000`, `refetchOnWindowFocus: true`.
    - **`useDecide`:** captures `const ensureFresh = useFresh()` in the hook body, then `useAction<{ p_request: string; p_decision: "approved" | "rejected"; p_reason: string }>` with `fresh: true` and refresh `APPROVAL_REFRESH`. Its function calls `rpc("decide_approval", a)`; if that throws an `RpcError` with `hint === "code_not_fresh"`, it calls `await ensureFresh({ force: true })` (always prompts, whatever the client thinks of the token's age), then `rpc` once more; if that second call also throws `code_not_fresh`, it throws `new RpcError("Your authenticator check expired. Press " + ("Approve" | "Reject") + " again to enter a new code.", CODE_NOT_FRESH_AGAIN)`. No other retry. `export const CODE_NOT_FRESH_AGAIN = "code_not_fresh_again"` in this file; the hint is client-only and never sent by the database.
    - **`deciders()` (D5):** active super admins (`role === "super_admin" && status === "active"`) other than `excludeId`, each `full_name || email`, sorted with `a.localeCompare(b, "en")` (the same name order as the database's `other_super_admins()`), joined with `" or "`; when the list is empty, `"the other super admin"` (the database's fallback).
  - Out of scope: any screen, `LEADS_COLUMNS`, `useLeads`, `useLead`, `must()`, `useAction` itself.
  - Tests first: 3a's red files turn green; the characterization stays green — seen by `npm test`.
- [x] **3c · verifier · green check.** Local loop including `test:db` (now with the raised floor: `test:db` passes and `test:hooks` passes on the new captures) and local e2e for `leads-flag.spec.ts`. Read the step-2 push's PR `db` job: its passed count equals `MIN_CHECKS`; if it differs, the tester re-captures from the CI log (equally strict) before step 4. Scope checks.
  - Tests first: none new.

### Step 4 · Screens, part 1: the lead page (AC-1/5/9 screens, AC-22 unit, AC-23, AC-U1/U2/U5/U8 there) · build days 5–7
- [x] **4a · tester · `test:`.** `web/src/staff/approvals/status.test.tsx` (AC-U2: six statuses each render the word plus an `svg`; "Overdue"; `waitingText` and `decidedAfterText`). `web/src/staff/leads/LeadFlag.test.tsx` (AC-23 states one by one with made-up rows; who sees "Withdraw request" and "Decide in Approvals"; the Ask sheet's labels, the disabled hint, `role="alert"` refusals per hint, the Enter-adds-a-newline case; S-WD-ALREADY-DECIDED; the Won and Lost sheets' extra line only when `extension_waiting`, through the exported `WonSheet` and `LostSheet`; no state contains the old sentence; the A3 super-admin-only line "You can't approve your own request, so {other super admin} decides this one." shown to a super admin and not to staff; fields read-only while sending; D8's lead-page focus: after a successful Ask the focus is on the banner heading "Close or extend" when the banner is still shown, else on the Extensions heading, one case each, and after a successful Withdraw the same, one case each). `web/src/staff/leads/Extensions.test.tsx` (sub-line "No extensions yet" / "Extended once" / "Extended 2 times"; rows newest first; S-EXT-LOADING, S-EXT-EMPTY (both texts), S-EXT-ERROR with "Try again"). Signed-in user through `AuthCtx.Provider` (D4).
  - Tests first: the three files — red with `Failed to resolve import "./LeadFlag"` / `"./Extensions"` / `"./status"`, and for the Won/Lost cases `WonSheet is not exported` — seen by `npm test`.
- [x] **4b · builder · `build:`.**
  - **`web/src/staff/approvals/status.tsx`:**
    ```ts
    export const TYPE_LABEL: Record<ApprovalType, string>;            // spec §0 "Request types"
    export function StatusBadge({ status }: { status: ApprovalStatus }): JSX.Element;   // spec §0 table: word, tone, lucide icon inside Badge
    export function OverdueBadge(): JSX.Element;                       // "Overdue", red, AlertTriangle
    export function TimeText({ iso, withTime }: { iso: string; withTime?: boolean }): JSX.Element; // <time dateTime={iso}>{fmtDate | fmtDateTime}</time>
    export function waitingText(n: number | null): string;  // 0 → "Waiting since today"; 1 → "Waiting 1 working day"; n → "Waiting {n} working days"
    export function decidedAfterText(n: number | null): string; // "Decided after " + plural(n, "working day")
    ```
    `voided` (never shown in 04) renders "Voided", grey, `Ban`. If a lucide name from the spec's table isn't exported by lucide-react 1.67, use its current name for the same glyph (for example `TriangleAlert`); the tests check for an `svg`, not the name.
  - **`web/src/staff/approvals/WithdrawSheet.tsx`:** `export function WithdrawSheet({ request, onClose }: { request: ApprovalRow; onClose: () => void })`. Spec A4 copy, field "Why you're withdrawing" (≥ 3 characters), footer "Keep it" · "Withdraw request" (danger). Uses `useWithdraw({ done: "Request withdrawn", onDone })`, where the caller's `onDone` closes the sheet and moves focus as D8 says. `Sheet busy={isPending}`; the field is `readOnly` while `isPending`. Error mapping: `hint` `approval_already_decided` or `approval_already_closed` → the server message inside `<div role="alert">` in place of the field, footer becomes "Close" (closing invalidates `["approvals"]`); any other error → `ErrorNote` "Couldn't withdraw the request. Try again.".
  - **`web/src/staff/leads/LeadFlag.tsx`:** `export function LeadFlag({ lead, ext, requests, people }: { lead: Lead; ext: LeadExtension | null | undefined; requests: ApprovalRow[] | undefined; people: Person[] | undefined })`. It owns the Ask and Withdraw sheets. Reads `useMe()` and `useSettings()` (`close_or_extend_attempts`, default 4; `close_or_extend_silent_days`, default 30; `escalation_working_days`, default 3). State, decided in this order (D7):
    1. lead not open → nothing;
    2. `ext` or `requests` still `undefined` (loading or failed) and `lead.close_or_extend` → today's banner look with the heading and the first line only, no actions; if not flagged → nothing;
    3. `lead.close_or_extend` and a `waiting` request → **S-L-WAITING**;
    4. `lead.close_or_extend` and the newest non-waiting request is `rejected` → **S-L-FLAG-AFTER-REJECT** ("Your last request …" when `requested_by` is the viewer, else "The last request, from {requester}, …");
    5. `lead.close_or_extend` and `ext.extension_count > 0` → **S-L-FLAG-AFTER-EXTENSION**;
    6. `lead.close_or_extend` → **S-L-FLAG**;
    7. not flagged and `ext.extension_active` → **S-L-EXTENDED** (from the approved request whose `extend_until` equals `ext.extended_until`);
    8. otherwise → nothing (including a waiting request on a lead that is no longer flagged; that request shows in the Extensions card with its Withdraw).

    **Focus after a successful Ask or Withdraw (D8, lead page):** in the action's `onDone`, after awaiting the `APPROVAL_REFRESH` invalidation, focus the banner heading "Close or extend" (rendered `tabIndex={-1}`) if the banner is still shown, else the Extensions card heading (`tabIndex={-1}`). Cancel and errors keep the `Sheet`'s normal return to the opener.
    The first line is today's expression with the setting in place of the literal 4 (`unanswered_attempts >= attempts ? "{n} attempts without a reply" : "No reply for {n} days"`, `attempts` = `close_or_extend_attempts`, default 4). The rest is the spec's A1/A2/A3 copy, including the A3 intro "{deciders} will decide. Until then the lead stays flagged, and you can keep working it as normal.", the super-admin-only line "You can't approve your own request, so {other super admin} decides this one." and both field hints; `{deciders}` from `deciders(people, request?.requested_by ?? me.user_id)`; the "3" and "30" from the settings. "Decide in Approvals" is a `Link` to `/approvals`. **Ask sheet (A3):** date `Input type="date"` (min tomorrow, max today + silent days, default the max, all via `todayIST()`/`addDays()`), reason `Textarea rows={3}`; "Send request" disabled until a valid date and ≥ 10 characters, with the visible hint; both fields `readOnly` while `isPending` (S-ASK-SENDING); `Sheet busy={isPending}`; success toast "Request sent to {deciders}". Errors: a `hint` in {`approval_waiting_exists`, `lead_not_flagged`, `lead_closed`, `date_out_of_range`} → the server message in `<div role="alert"><ErrorNote/></div>`, entries kept, and for `approval_waiting_exists` the footer becomes "Close" (which invalidates `APPROVAL_REFRESH`); no hint → "Couldn't send the request. Check your connection and try again." followed by the server's message.
  - **`web/src/staff/leads/Extensions.tsx`:** its heading `h2` "Extensions" has `tabIndex={-1}` (D8 focus target). `export function Extensions({ lead, extensionCount, requests, loading, error, onRetry }: { lead: Lead; extensionCount: number; requests: ApprovalRow[] | undefined; loading: boolean; error: unknown; onRetry: () => void })`. Spec §3 copy and states; rows use `StatusBadge`, `OverdueBadge`, `TimeText`, `waitingText`; "Withdraw" (quiet) on waiting rows for the requester and super admins opens `WithdrawSheet`.
  - **`web/src/staff/leads/LeadDetail.tsx`:** replace the `l.close_or_extend` banner block with `<LeadFlag lead={l} ext={ext.data} requests={reqs.data} people={people.data} />` (`ext = useLeadExtension(id)`, `reqs = useLeadApprovals(id)`); put `<Extensions …/>` in the right column under the Owner card (`extensionCount = ext.data?.extension_count ?? 0`); `REFRESH = ["leads", "lead_activities", "approvals", "lead_extension_state"]`; `export` `WonSheet` and `LostSheet` and give each a `requestWaiting: boolean` prop (`!!ext.data?.extension_waiting`) that adds the spec's line "The waiting request for more time will close as no longer needed." as a `<p className="text-sm text-ink-3">` at the top of the sheet body. The landlord path ("Lead not found") is unchanged.
  - Out of scope: `/approvals`, Home, nav; any decision UI on the lead page; the leads list; any "Extended" badge in the list.
  - Tests first: 4a's files turn green; `leads-flag.spec.ts` stays green — seen by `npm test` and local e2e.
- [x] **4c · verifier · green check.** Local loop; local e2e (`leads-flag.spec.ts` and the existing `leads.spec.ts`, `landlord.spec.ts` unedited and green). `grep -rn "Super-admin extensions arrive" web/src` prints nothing. Scope checks.
  - Tests first: none new.

### Step 5 · Screens, part 2: `/approvals`, Home, nav (AC-6/7/8 screens, AC-18, AC-20, AC-21, AC-24, AC-U1–U8, AC-U10) · build days 7–9
- [x] **5a · tester · `test:`.** `web/src/staff/approvals/CommercialEffect.test.tsx` (AC-21; the "visible text" helper removes `.sr-only` nodes, the "accessible text" helper removes `aria-hidden` nodes). `web/src/staff/approvals/ApprovalsPage.test.tsx` (AC-20 order, card content, S-Q-OWN, S-Q-DATE-PASSED, Decided list request shape and rows; S-Q-LOADING/ERROR/EMPTY-WAITING/EMPTY-ONLY-OWN/EMPTY-DECIDED/NOPERM-STAFF/NOPERM-LANDLORD; S-DEC-ALREADY-DECIDED, -ALREADY-CLOSED, -SELF with `role="alert"` and footer "Close"; S-DEC-STALE-CODE re-runs the fresh check exactly once through a `FreshCtx` spy, asserting the spy was called with `{ force: true }`, then the second-failure text; AC-U1 labels and groups, AC-U3 focus after a decision (D8), AC-U4 Enter adds a newline, AC-U5, AC-U7 one `h1` and `<time>`, AC-U8; trim c's absent texts). `web/src/staff/pages/Home.test.tsx` (card order per role; tiles "3 Waiting for your approval", "1 Overdue"; "–" with accessible "Loading"; H1/H2 states; "{n} more. …"; the "Your leads" labels unchanged and no second `<p>` with "Overdue follow-ups", "Due today" or "Close or extend"). `web/src/staff/Layout.test.tsx` (the three nav lists exactly; accessible name "Approvals, 3 waiting", or "Approvals" at 0 with no pill).
  - Tests first: the four files — red with `Failed to resolve import "./ApprovalsPage"` / `"./CommercialEffect"`, and for Home and Layout `expected […] to equal […, "Approvals", …]` / no "Approvals" card — seen by `npm test`.
- [x] **5b · builder · `build:`.**
  - **`web/src/staff/approvals/CommercialEffect.tsx`:** `export function CommercialEffect({ terms }: { terms: ApprovalTerms })`. One row per `commercialEffect()` row, then `overall` when present. Each `line1` is split on `" → "` and rendered as `{before}{" "}<span aria-hidden="true">→</span><span className="sr-only">changed to</span>{" "}{after}`. Desktop: two-column list per row; phone: label above value (Tailwind `md:` classes only).
  - **`web/src/staff/approvals/ApprovalsPage.tsx`** (default export):
    - Role first: landlord → S-Q-NOPERM-LANDLORD; staff → S-Q-NOPERM-STAFF (both `Empty` with a `Link` "Go to Home"); hooks are called with `enabled = me.isSuper`, so no request and no spinner for other roles.
    - The page root is a `div` with a ref (`pageRef`). `PageTitle` "Approvals" with the spec's sub, unchanged; when focus must go to the title, `focusAfterDecision` takes `pageRef.current.querySelector("h1")`, sets its `tabIndex = -1` and focuses it. `PageTitle` itself is not changed.
    - Filter: `Field label="Show"` around `Pills` ("Waiting ({n})" · "Decided"), default Waiting; `useApprovalHistory(isSuper && filter === "decided")`.
    - Waiting cards (`Card`, one per row, oldest first, rows in a local `gone: Set<string>` hidden): heading `h2` (`tabIndex={-1}`) with the type label and the lead link `/leads/{lead_id}` plus the ref; "More time until {date} ({n} days from today)" with `n` = calendar days from `todayIST()` to `extend_until` via `plural(n, "day")`, the bracket omitted when `n ≤ 0` (D9); `CommercialEffect` for other types; the reason; the people line; "Sent … · {waitingText}" plus `OverdueBadge` and "— overdue" when `overdue`. Actions in `<div role="group" aria-labelledby={headingId}>`: "Approve" (go) and "Reject" (outline) unless own request (then the S-Q-OWN note), "Withdraw" (quiet). Approve is disabled with the S-Q-DATE-PASSED note when `type === "lead_extension" && extend_until <= todayIST()`. S-Q-EMPTY-ONLY-OWN note above the cards when every waiting row is the viewer's. **S-Q-PHONE:** below `md`, Approve and Reject sit side by side at the bottom of each card, each half the width and at least 44 px tall (`h-11`, the `Button` default), with Withdraw below them as a quiet link; from `md` up, the C1 layout.
    - Decided list: compact rows per C1, `StatusBadge`, `TimeText`, `decidedAfterText(decision_working_days)`; "No longer needed: the lead was {won | lost}" from `closed_because`.
    - **Decision sheet** (local component, one instance at page level, state `{ row, decision } | null`): spec C3 summary, field and footer; the reason is `readOnly` while `isPending` (S-DEC-SAVING); `useDecide`; `Sheet busy={isPending} returnFocus={focusAfterDecision}`. Outcomes: success → add the id to `gone` and close in the same update, toast per C3; `hint` `approval_already_decided`, `approval_already_closed` or `approval_self` → the server message in `<div role="alert">` (with the `Info` icon) in place of the field, footer "Close", and "Close" adds the id to `gone` (not for `approval_self`), invalidates `["approvals"]` and closes; `hint` `CODE_NOT_FRESH_AGAIN` → that message in an `ErrorNote`, reason kept; `"Cancelled."` → nothing (S-DEC-CODE-CANCELLED; `useAction` already hides it); any other hint → the server message in an `ErrorNote`; no hint → "Couldn't save the decision. Check your connection and try again.". Withdraw from a card uses `WithdrawSheet` with the same `gone` and `returnFocus` handling on success.
    - **`focusAfterDecision` (D8):** focus the heading of the waiting card now at the decided card's former index; else the last waiting card's heading; else the page `h1` (found inside `pageRef`, as above).
  - **`web/src/staff/pages/Home.tsx`:** after `MyLeads`, `{me.isSuper && <ApprovalsCard userId={me.user_id} />}` then `{!me.isLandlord && <MyRequestsCard userId={me.user_id} />}`, each a `Card className="p-4 mt-4"` with an `h2`. `ApprovalsCard`: heading "Approvals" with the link "Open approvals →" to `/approvals` (same markup as "Your leads"' link);  `useWaitingForMe`; two tiles in the "Your leads" style, labels "Waiting for your approval" and "Overdue", number `text-alert` only when > 0; loading → `<span aria-hidden="true">–</span><span className="sr-only">Loading</span>`; H1 empty and error states. `MyRequestsCard`: `useMyRequests(me.user_id, true)`; rows per H2 with `StatusBadge`, lead link, `TimeText`; below `md`, the badge sits on its own line above the lead title; "{n} more. Open each lead to see its requests." when `more > 0`; H2 states. `MyLeads` and `COMING` unchanged.
  - **`web/src/staff/Layout.tsx`:** for super admins, insert `{ to: "/approvals", label: "Approvals", icon: ClipboardCheck }` after Enquiries and before Settings; count `n = useWaitingForMe(me.user_id, me.isSuper).data?.waiting ?? 0`; when `n > 0`, the link gets `aria-label={`Approvals, ${n} waiting`}` and a pill `<span aria-hidden="true" className="…">{n}</span>` after the label. Staff and landlord items unchanged.
  - **`web/src/main.tsx`:** `const Approvals = lazy(() => import("./staff/approvals/ApprovalsPage"));` and `<Route path="approvals" element={<Approvals />} />` inside the `Layout` route.
  - Out of scope: decisions anywhere but `/approvals`; any change to `PageTitle`, `Badge`, `ErrorNote`, `Pills`; email; queue-card flag notes (trim c); Decided paging (trim b).
  - Tests first: 5a's files turn green; every earlier unit test stays green — seen by `npm test`.
- [x] **5c · verifier · green check.** Local loop and local e2e (all existing specs plus `sheets.spec.ts` and `leads-flag.spec.ts`; the nightly-only `hosted/speed.spec.ts` is unchanged and its Home constraint is covered by `Home.test.tsx`). Scope checks. Then the orchestrator pushes (no waiting).
  - Tests first: none new.

### Step 6 · e2e and smoke (AC-17, AC-6/8/9/12/18/24 in a browser, AC-U3/U4/U9/U10; E6) · build days 9–10
The screens were driven red-first by step 4 and 5's unit tests. The e2e specs are written after them, so their red proof is a run against the pre-screens code (D10).
- [x] **6a · tester · `test:`.** `web/e2e/helpers/approvals.ts` (run-tagged flagged lead via four `no_answer` calls with `rpcAs(staffToken, …)`; Postgres-style "Sep" dates for database-built text; `{deciders}` for **screen copy only** from a service-client read of active super admins sorted as `deciders()`; database-built messages and notes are read and compared as the database returns them, never rebuilt with the client sort; card lookup by this run's lead ref). `web/e2e/specs/approvals.spec.ts`: the journey as `test.describe.serial` at 1280 × 800 and at 390 × 844 (`test.use({ viewport, hasTouch: true })`); withdraw from the banner; "already decided" with two pages; own request (S-Q-OWN, count unchanged, withdraw from the card); keyboard-only reject with the focus checks; AC-U9 scroll-width and 44 px checks; counts asserted as deltas. Each fresh code is a separate 30-second TOTP window through `nextTotp()` (D11). `web/e2e/specs/approvals-access.spec.ts`: staff and landlord refusals, staff `rpc/decide_approval` refused, landlord REST 200 with `[]` on the three relations and the ask RPC refused, the three nav lists, landlord "Lead not found". Every `describe` closes its lead as lost in `afterAll`. Specs use only spec copy and roles, never builder test ids. **F1 ordering:** each `describe` puts its decisions inside one 9-minute fresh window after a single `nextTotp()`; budget at most 1 TOTP wait per viewport journey, plus 1 for "already decided in another tab" and 1 for the keyboard reject. **E6:** append test "3b. no console errors or page errors on /approvals" to `web/e2e/smoke/smoke.spec.ts` (signed out, write listener on).
  - Tests first: the three e2e files and the smoke test. They include two tester annotations: the journey asserts S-L-FLAG, S-L-WAITING, S-L-FLAG-AFTER-REJECT and S-L-EXTENDED each by its exact copy (AC-23), and the keyboard test also switches the Waiting and Decided filter with the keyboard (AC-U4) — red on a scratch worktree of the step-3 head (migration and data layer present, no screens): `/approvals` falls through to Home (no `h1` "Approvals"), no "Ask for more time" button, the super nav has no "Approvals"; smoke 3b passes there too (it is a no-error check, green by design; its non-vacuity is the write listener's existing self-test); the security cases in `approvals-access.spec.ts` (staff `rpc/decide_approval` refused, landlord REST `[]`, landlord ask refused) are expected **green** there, because their red was proved in step 2 (`approvals.sql` §7, §12) — seen by local e2e on that worktree, then green on `HEAD`.
- [x] **6b · builder · `build:` (only if 6c finds a defect).** Fix app code within the step-4 and step-5 files only. No planned work.
  - Tests first: 6a's files — seen green by local e2e.
- [x] **6c · verifier · red and green.** Red: run 6a's specs on the step-3 worktree and confirm the stated reasons. Green: the whole local e2e suite on `HEAD` (every spec, desktop and phone `describe`s), `npm run test:smoke`, and the full local loop with `test:db`. Record the local e2e duration and the count and total seconds of `nextTotp()` waits (budget per F1). The security cases in `approvals-access.spec.ts` are expected green on the step-3 worktree (red proved in step 2). Any flake is reported, never retried into green. Then the orchestrator pushes, without waiting (the first AC-25 run).
  - Tests first: none new.

- [ ] **6d · optional, R4 fallback.** Apply before CP1 if 6c's local e2e takes over 8 minutes, or if 7b's provisional check fails.
  - **F1 (tester):** re-order the e2e `describe`s so decisions share one fresh window, within the 6a budget; nothing removed or loosened.
  - **F2 (builder, `.github/workflows/ci.yml`; tester, `tests/hooks/repo-config.test.mjs`):** the `e2e` job gets `strategy.matrix.shard: [1, 2]` and runs `--shard=${{ matrix.shard }}/2` with the blob reporter; setup unchanged, so each shard starts its own ephemeral Supabase; `workers: 1`, retries unchanged, `timeout-minutes: 15` per shard; `summary` runs `npx playwright merge-reports` into one evidence artifact; `all-green` needs both shards. This is the named exception to "Must not change" for `ci.yml`. The tester updates the repo-config cases that read `ci.yml`, equally strictly, first (red), then the builder.
  - Proof: local loop, `npm run test:hooks`, and the next CI run with both shards green and one merged report.
  - Tests first: `tests/hooks/repo-config.test.mjs` sharding cases (F2 only) — red until `ci.yml` has the matrix.

### Step 7 · Evidence and CP1 · build day 10
- [x] **7a · orchestrator · push and wait (CP1).** Push, `gh run watch` the PR run to the end. Every job green, `all-green` green.
- [x] **7b · verifier · evidence.** From CP1: the AC → test → result table (Proof of done below, with run URL and job ids). AC-25, provisional: the step-6 run and CP1 each ≤ 10:00 (`gh run list --branch feat/04-approvals-queue --json databaseId,createdAt,updatedAt,conclusion`); if either is over, apply 6d first, and if still over: `Blocked - needs architect` (no silent tuning). The "Must not change" commands; `git diff main...HEAD` shows no removed `expect`, `ok` check, `_t(` or `test(` in any existing test file except E1's two lines. The table goes in the PR body.
  - Tests first: none — evidence from runs already made.
- [x] **7c · Stage 4 and 5.** The orchestrator reports the AC table to Sankar; the reviewer (read-only) runs Stage 5, including a security pass over FR-1 before any hosted push; the builder fixes Important code findings and the tester fixes test gaps (each with the verifier's local loop); **CP2**: a final full green PR run on the last commit. The final AC-25 median of the step-6 run, CP1 and CP2 (all three include step 6's tests) goes in the PR body. **Sankar merges.**
  - Tests first: none new.

### Step 8 · After merge, on `main` (not builder work; nothing here runs before the merge)
- [x] **8a · dev push (Sankar, or the orchestrator under the standing dev pre-approval; spec FR-4).** Immediately after the merge, before any other action, because from the merge on the nightly runs 04's e2e and parity against dev. If the merge lands after 00:00 IST, push anyway, expect one red nightly, and record it in 8b's evidence; never re-run it into green.
  ```bash
  cd ~/projects/pulsebay-command-centre            # the project folder
  git switch main                                  # the main branch
  git pull                                         # includes the merged 04
  ls supabase/migrations                           # the last file is 20261210000009_approval_requests.sql
  cat supabase/.temp/project-ref                   # must print jaqwsprupfztbsondmpc (dev)
  supabase migration list --remote                 # 20261210000009 only on the local side
  supabase db push --remote --dry-run              # must list only 20261210000009_approval_requests.sql
  supabase db push --remote                        # apply it to dev; answer Y
  supabase migration list --remote                 # all nine on both sides
  ```
  If the push errors: stop, don't retry, `Blocked - needs architect`. FR-1 is one transaction, so dev is unchanged.
- [x] **8b · verifier · first nightly after 8a.** Parity row 1 `9 of 9 migrations` with rows 2 and 3 green; both speed rows under 3 s (AC-16; over 2.5 s → `Blocked - needs architect`); 04's e2e green on dev. Summary saved to `sdlc/features/04-approvals-queue/evidence/`.
- [ ] **8c · orchestrator · docs PR on `main` (Sankar OKs the merge).** The spec's "Proposed architecture changes" 1–5 in `architecture.md`, **including the rewrite of the `lead_overview` known-debt rule** (no migration can change its column list; derived lead facts go in a separate view; a real `leads` column needs an architect decision first); the roadmap: 04 shipped, schema lock released, and **a note on the 07 row** that the `lead_overview` column freeze needs an architect decision before 07 adds any lead column; the final session log. This is the orchestrator's job, not a builder step.

## Decisions (technical, under Sankar's standing pre-approval)
- **D1** The `Sheet` tells wide from narrow with `window.matchMedia("(min-width: 768px)")` (Tailwind's `md`); no `matchMedia` → wide. Narrow focuses the heading.
- **D2** `busy` also disables the × button, and blocks the backdrop and Escape.
- **D3** FR-5 never hides lower sheets from screen readers: no `aria-hidden`, no `inert`. The existing scroll-lock tests query the lower sheet by role while "Confirm it's you" is open.
- **D4** Component tests get the signed-in user through the exported **`AuthCtx`** (with **`AuthValue`**, the renamed `Ctx` type) in `AuthContext.tsx`, and the fresh-code function through the exported **`FreshCtx`** in `Reverify.tsx`. No new provider component.
- **D5** Other super admins' names in screen copy are sorted by name (`localeCompare(…, "en")`), as the database sorts them in `other_super_admins()`; the empty fallback is "the other super admin", as in the database.
- **D6** `useMyRequests` is **one query**: waiting or decided in the last 14 days, ordered `decided_at desc nulls first, requested_at asc`, 6 rows read with an exact count, 5 returned, `more = count − 5` (FR-2's shape).
- **D7** Lead banner state order as in step 4b. A waiting request on a lead that is no longer flagged shows no banner (the designer's table defines S-L-WAITING as "flagged, a request is waiting"; A4 says "or no banner if the lead isn't flagged"); the request stays visible, with Withdraw, in the Extensions card. While the lead's request data is loading or failed, a flagged lead shows the banner heading and first line only, without actions. Confirmed by the designer, 2026-12-10.
- **D8** After a decision or withdraw on `/approvals`, the card is hidden in the same update that closes the sheet, so the opener is gone and `returnFocus` runs: the next card now at that index, else the last card, else the `h1`. On the lead page, after a successful Ask or Withdraw, focus goes to the flag banner's heading ("Close or extend", `tabIndex={-1}`) when the banner is still shown, else to the Extensions card heading (`tabIndex={-1}`). This is done in the action's `onDone` after the refresh, not through the opener, because the opener is still on the page when the sheet closes and is removed only by the refetch. Cancel and errors keep today's return to the opener. (Architect confirmed; designer addition 2026-12-10.)
- **D9** "({n} days from today)" is omitted when the asked date is today or earlier (the S-Q-DATE-PASSED note says it instead).
- **D10** e2e specs are written in step 6, after the screens; their red proof is a run against the step-3 head. The screens themselves are driven red-first by unit tests in steps 4 and 5. The specs use only spec copy and roles, never builder test ids. The security cases in `approvals-access.spec.ts` are expected green on the step-3 head, because their red was proved in step 2 (`approvals.sql` §7, §12).
- **D11** The e2e uses separate 30-second TOTP windows for each fresh code (`nextTotp()`), because GoTrue may refuse a reused code.
- **D12** Two extra pushes, not waited on: after step 2 (early CI signal on the migration) and after 6c. AC-25 counts only code runs with step 6's full test set: the step-6 run, CP1 and CP2. CP1 and CP2 are the only waited-on runs.
- **D14** `useDecide`'s stale-code retry forces the prompt: `ensureFresh({ force: true })` skips the client's age check, so a token the client thinks is fresh but the database refuses still gets a new code. The second-failure hint `CODE_NOT_FRESH_AGAIN` is client-only; no migration contains it.
- **D13** The `db-junit` floor and captures (E2–E4) are taken from the local Postgres 16 run and confirmed against the step-2 push's PR `db` count at 3c.

## Risks
**Riskiest steps (self-critique)**
1. **Step 1, the shared `Sheet` (R1).** Every sheet in the app changes behaviour at once.
   - What could break: focus moved away from a field the user was typing in when a sheet re-renders (the effect must depend on `open` only, not on `busy` or children); StrictMode's double effect leaving the stack unbalanced, so Escape stops working; Escape closing two sheets because the lower listener runs after the top one has already left the stack (the check must use the stack at event time, before React commits the close); the trap swallowing Tab inside native date inputs or selects; returning focus to an opener that has scrolled out of view; a React Compiler lint advisory on the new refs.
   - Mitigation: the characterization block committed green first; 13 cases ×2 modes; `Reverify.test.tsx`; `sheets.spec.ts` on Team, Prices, Leads, Settings and the stacked "Confirm it's you"; `team`, `prices`, `leads` specs unedited and green.
   - Rollback: app-only; `git revert` of 1b's `build:` commit restores today's `Sheet`. The FR-5 tests would then be red, so they are reverted with it only with Sankar's OK, as a pair.
2. **Step 2, the migration (R2).** It changes the expression behind every lead's "Close or extend" flag and adds a trigger on `leads`.
   - What could break: a flag change for leads with no extension (guarded by `tests/leads.sql` unedited); the leads list slowing past 3 s on dev (one hash-joined aggregate; `approvals.sql` §16 plan check; the first nightly after 8a); the won/lost trigger changing the lead's own audit reason (AC-10 restore checks); migration 4's re-run failing ("every migration ran a second time"); a race letting two decisions through (row lock plus the race script).
   - Mitigation: FR-1 already proven by the architect on Postgres 16.16; byte check; separate red check; local `test:db`; the step-2 push's CI `db` job; reviewer security pass before 8a.
   - Rollback: before 8a, the file can be corrected only by an architect amendment (it never ran on a hosted project). After 8a it is never edited: a new migration as spec FR-1 "Rollback" (drop the trigger, restore migration 4's `lead_overview` text, drop the new views, functions, table and sequence), with Sankar's OK and the schema lock. Request data is lost; acceptable on dev only.
3. **Step 5, the decision flow (R3).** Fresh code, first-decision-wins, focus after decision and the nav count meet in one sheet.
   - What could break: the decision sheet closing while "Confirm it's you" is open (it is `busy` during `ensureFresh`, so Escape and the backdrop are ignored, and Escape goes to the top sheet only); a double submit (button `busy`); the stale-code retry looping (one retry, then `code_not_fresh_again`); focus lost to `body` when the card leaves the list (D8); the nav count lagging (invalidated by every approval action, 2-minute refetch).
   - Mitigation: `ApprovalsPage.test.tsx` states; the e2e "already decided" and keyboard journeys; DB race script for the server side.
   - Rollback: app-only; revert the step-5 `build:` commit. The database keeps working; requests can still be read on lead pages.
4. **Step 6, e2e cost and dev leftovers (R4).** About 33 new e2e tests with real TOTP windows could push PR CI past 10 minutes (AC-25), and a crashed nightly can leave a waiting request on dev.
   - Mitigation: a fresh code is needed at most once per 9 minutes per page, so most decisions don't prompt; the local e2e duration is recorded at 6c and the CI time at CP1; counts are deltas and cards are found by this run's lead ref.
   - Fallback (step 6d): **F1** one fresh window per `describe` (budget: 1 TOTP wait per viewport journey, plus 1 for "already decided" and 1 for keyboard; 6c records the count and seconds); **F2** shard the `e2e` job 2 ways in `ci.yml` (own ephemeral Supabase per shard, merged report, `all-green` needs both). Applied before CP1 if 6c's local e2e is over 8 minutes or the provisional AC-25 check fails. If still over 10:00: `Blocked - needs architect`. No test is dropped or loosened.
   - Rollback: none needed for leftovers (append-only by design). F2 is reverted with its repo-config test change as a pair, with Sankar's OK.

**Other risks**
- **Between the merge and 8a**, a nightly would run 04's e2e and parity against a dev without the migration and fail. Mitigation: 8a immediately after the merge; a merge after 00:00 IST means one expected red nightly, recorded in 8b, never re-run into green.
- **"Sep" vs "Sept"** in database-built text vs `fmtDate`: the e2e builds database text with Postgres months (helper), screens with `fmtDate`. Cosmetic.
- **Copy in the database** couples wording to the migration; a wording change after 8a needs a new migration. Screens key off hint codes, not text.
- **Local and CI `db` output** could differ in the passed count (psql 18 client locally). 3c compares with the CI count before step 4.
- **lucide icon names** in lucide-react 1.67 may differ from the spec's table; step 4b allows the current name for the same glyph.
- **A super admin's own request waits** when the other is away (accepted at the intent gate).

## Proof of done
| AC | Test / evidence | Step |
|---|---|---|
| 1 Ask | `tests/approvals.sql` §1; `approvals.spec.ts` journey; `LeadFlag.test.tsx` Ask sheet | 2, 4, 6 |
| 2 Ask refused (incl. Q8) | `approvals.sql` §2 (`_refused`: message, hint, nothing written); `LeadFlag.test.tsx` S-ASK-ERROR per hint | 2, 4 |
| 3 Approve | `approvals.sql` §3; `approvals.spec.ts` journey step 5 | 2, 6 |
| 4 Flag returns | `approvals.sql` §4 | 2 |
| 5 Reject, ask again (+ audit) | `approvals.sql` §5; `approvals.spec.ts` journey steps 2–4 | 2, 6 |
| 6 No self-decision | `approvals.sql` §6; `ApprovalsPage.test.tsx` S-Q-OWN, S-DEC-SELF; `approvals.spec.ts` own request | 2, 5, 6 |
| 7 Who decides | `approvals.sql` §7; `ApprovalsPage.test.tsx` S-DEC-STALE-CODE; `approvals.spec.ts` fresh-code step | 2, 5, 6 |
| 8 First decision wins | `approvals.sql` §8; `tests/approvals-race.sh`; `approvals.spec.ts` "already decided in another tab" | 2, 6 |
| 9 Withdraw (+ audit) | `approvals.sql` §9; `LeadFlag.test.tsx` S-WD-*; `approvals.spec.ts` withdraw | 2, 4, 6 |
| 10 No longer needed (+ audit) | `approvals.sql` §10; `LeadFlag.test.tsx` Won/Lost line | 2, 4 |
| 11 Nothing rewritten | `approvals.sql` §11; `tests/grants.sql` unedited | 2 |
| 12 Who sees what | `approvals.sql` §12; `rls.sql` §1 (E1) and §2; `approvals-access.spec.ts` | 2, 6 |
| 13 Overdue | `approvals.sql` §13; `status.test.tsx`, `ApprovalsPage.test.tsx` overdue rows | 2, 4, 5 |
| 14 Price, deposit, notice | `approvals.sql` §14 (incl. no EXECUTE on the 14 internal functions) | 2 |
| 15 Effect text | `effect.test.ts` | 3 |
| 16 Unchanged | `tests/leads.sql`, `grants.sql`, `foundation.sql`, `settings.sql`, `rls.sql` §2–3 unedited and green; `approvals.sql` §16 (`ext` Actual Loops = 1); "every migration ran a second time"; first nightly speed rows after 8a | 2, 8b |
| 17 End to end | `approvals.spec.ts` journey at 1280 × 800 and 390 × 844 | 6 |
| 18 Counts | `data.test.ts`; `Home.test.tsx`; `Layout.test.tsx`; `approvals.spec.ts` nav delta | 3, 5, 6 |
| 19 Codes reach the screen | `supabase.test.ts` | 3 |
| 20 Queue page | `ApprovalsPage.test.tsx`; `approvals.spec.ts` | 5, 6 |
| 21 C4 renders | `CommercialEffect.test.tsx` | 5 |
| 22 Second extension | `approvals.sql` §22; `Extensions.test.tsx` | 2, 4 |
| 23 Banner and Extensions card | `LeadFlag.test.tsx`; `Extensions.test.tsx`; `approvals.spec.ts` states seen in the journey | 4, 6 |
| 24 Nav and Home per role | `Layout.test.tsx`; `Home.test.tsx`; `approvals-access.spec.ts`; `leads-flag.spec.ts` (staff nav, landlord "Lead not found") | 3, 5, 6 |
| 25 CI speed | provisional: step-6 run and CP1 each ≤ 10:00 (7b); final: median of the step-6 run, CP1 and CP2 ≤ 10:00, cited in the PR (7c) | 7b, 7c |
| U1 Labels | `LeadFlag.test.tsx`; `ApprovalsPage.test.tsx` | 4, 5 |
| U2 No colour only | `status.test.tsx`; `CommercialEffect.test.tsx` | 4, 5 |
| U3 Dialog focus (FR-5) | `ui.test.tsx` FR-5 block; `Reverify.test.tsx`; `sheets.spec.ts`; `ApprovalsPage.test.tsx` D8; `approvals.spec.ts` keyboard | 1, 5, 6 |
| U4 Keyboard | `approvals.spec.ts` keyboard; `ApprovalsPage.test.tsx` Enter | 5, 6 |
| U5 Announcements | `ApprovalsPage.test.tsx`; `LeadFlag.test.tsx` | 4, 5 |
| U6 Counts with words | `Layout.test.tsx`; `Home.test.tsx`; `approvals.spec.ts` | 5, 6 |
| U7 Structure | `ApprovalsPage.test.tsx` | 5 |
| U8 Disabled explains | `ApprovalsPage.test.tsx`; `LeadFlag.test.tsx` | 4, 5 |
| U9 Phone | `approvals.spec.ts` phone `describe` | 6 |
| U10 Refusals | `approvals-access.spec.ts`; `ApprovalsPage.test.tsx` | 5, 6 |
| FR-5 existing sheets | `ui.test.tsx` characterization; `team`, `prices`, `leads` specs unedited and green | 1 |

**Full suite green:** CP1 and CP2 PR runs (lint, typecheck, unit, hooks ≥ 300, DB at the new floor ending with the migrations-twice line, e2e, smoke, build), every job green. **Existing behaviour unchanged:** every existing test file unedited except E1–E6 (approved at the spec gate as equally strict); `ui.test.tsx` and `leads/data.ts` additions only; the "Must not change" commands print nothing; characterization (`ui.test.tsx` block, `supabase.test.ts` first block, `leads-flag.spec.ts`) green before and after.

**Orchestrator only:** every `git push`, ticking this plan, the `CLAUDE.md`/verifier floor text (3a), CP1/CP2 waits, the AC table in the PR body, 8a under the standing dev pre-approval (or Sankar), 8b's evidence copy, 8c's docs PR. **Sankar only:** every gate, the merge of the feature PR and of the 8c docs PR; anything on staging or prod.

**Docs after merge (not a builder step):** the `architecture.md` `lead_overview` rule rewrite and the 07 roadmap note go in the 8c docs PR on `main`, by the orchestrator, with Sankar's OK.

## Sankar OKs
- **Floor text (step 3a, orchestrator), on this branch: approved by Sankar 2026-12-10.** `<N>` is the passed count recorded at 2d and confirmed at 3c.
  - `CLAUDE.md` line 16, before: ``- `cd web && npm run test:db` → ≥ 362 passed, ending with "every migration ran a second time without error" (Postgres 16; runs in CI, as this Mac has no Postgres)``
    after: ``- `cd web && npm run test:db` → ≥ <N> passed, ending with "every migration ran a second time without error" (Postgres 16; runs in CI, as this Mac has no Postgres)``
  - `.claude/agents/sdlc-verifier.md` line 25, before: ``- `npm run test:db` (Postgres 16 on `/tmp:5433`; ≥ 362 passed, ending with the migrations-twice line)``
    after: ``- `npm run test:db` (Postgres 16 on `/tmp:5433`; ≥ <N> passed, ending with the migrations-twice line)``
- The feature PR merge, the 8c docs PR merge, and every gate.

## Note for the architect's plan review
Reviewed 2026-12-10. The architect approved once Must-fix 1–3 were in (now: D14 and step 3b `useDecide`; D12 and 7b/7c AC-25; 6d with F1/F2), and confirmed D4, D6, D8, D9 and D13. The designer confirmed D7 and D9, and D8 with the lead-page focus addition. The architect adds the client-only `code_not_fresh_again` note to spec API/interfaces.

## Deviations from plan
- **Step 1b (builder, 2026-12-10), `Sheet` opener capture and focus return.** The plan says to remember `document.activeElement` in the open effect and focus the opener in the cleanup. Two changes, both inside `Sheet` in `ui.tsx`. Reason: Chromium moves focus to `<body>` when a focused button becomes `disabled`. Team "Invite" and Tariffs "Save new price" are `busy` (so `disabled`) while "Confirm it's you" is open, and the first local e2e run failed `sheets.spec.ts` "focus is back on the sheet's Invite button" and "focus is back on Save new price".
  1. The opener is read during the render that opens the sheet, before a child's `autoFocus` runs. If that is `<body>`, the last focused element is used, but only when it is still connected and now `:disabled`.
  2. On close, if the opener is connected but disabled, focus moves to it when it is enabled again, but only if focus is still on `<body>`. The watch stops after 10 s.

  No change to the rest of the spec'd behaviour, no other file, no test edited.
  **Accepted by the orchestrator (2026-12-10)** after the 1c verifier found it within AC-U3: a disabled opener can't keep focus in Chromium, and step 5's Approve and Reject buttons need the same fallback.
- **Step 4b (builder, 2026-12-10), `WithdrawSheet` gains an optional `onDone?: () => void`.** The plan's signature is `{ request, onClose }`, but its text has "the caller's `onDone`" close the sheet and move focus (D8). `onDone` runs on success and falls back to `onClose`. Accepted by the orchestrator after 4c; step 5's cards use it the same way.
- **Step 5b (builder, 2026-12-11), focus after a withdraw from a queue card.** The plan says Withdraw uses `WithdrawSheet` "with the same `gone` and `returnFocus` handling". `WithdrawSheet` has no `returnFocus` prop and isn't a 5b file, so its `onDone` hides the card, closes the sheet and records the card's index; a page effect then runs `focusAfterDecision(index)` after the commit that removed the card (the tester's 5a note allows this). Same target as D8. The decision sheet uses `returnFocus` exactly as planned. No other file, no test edited. **Accepted by the orchestrator (2026-12-11)** after the 5c verifier found the same target as D8 and AC-U3 (`ApprovalsPage.test.tsx:648`).
- **Stage 5 (architect, 2026-12-11), FR-1 amended in place (reviewer findings N4, N5; orchestrator's technical decision under Sankar's pre-approval).** The migration has not run on any hosted project (8a comes after the merge), so per Risks R2 the spec's FR-1 block is amended and the builder copies it again; the file is never hand-edited. Two functions change, nothing else (spec T8, T9):
  1. `decide_approval` locks the lead `for share` before the request (the lock order asking and won/lost already use) and refuses a decision on a lead that is no longer open with the AC-8 closed text (`approval_already_closed`), for approve and reject. Decide no longer raises `lead_closed`; the decision sheet already treats `approval_already_closed` as final (S-DEC-ALREADY-CLOSED), so no web change.
  2. `working_days_between` counts at most 3,660 days and is no longer `security definer`; the `authenticated` grant stays (the `security_invoker` `approval_overview` needs it).
  - Order: tester red checks first (spec Test strategy, "Stage 5 amendment: checks to add"), verifier red check, then the builder copies the block (byte check), verifier green check (local `test:db` at the new floor), then CP2. No other file changes; `lead_overview` columns, grants, copy and the web are unchanged.
  - N6 (free text in refusal messages reaches the Postgres log) is accepted for 04 and N8 (`void_approval` relies only on having no grant) is a note for the 05 spec; both are in the spec. 8c now carries "Proposed architecture changes" **1–7** (6: N6 known debt; 7: the uncapped `add_working_days` from migration 3, found while fixing N5).
- **Stage 5 (builder, 2026-12-11), I1 fix in the shared `ui.tsx` beyond the `Sheet`.** The plan limits `ui.tsx` changes to `Sheet`; I1 (AC-U9) also needs the shared `Pills` buttons at 44 px on phones. Changes: the `Sheet` × is `inline-flex items-center justify-center size-11 md:size-9` (was `p-2`, 36 px) and `Pills` buttons are `h-11 md:h-9` (was `h-9`). Desktop sizes unchanged. The LeadFlag, Extensions and Home buttons are not touched (their `Button` `h-11` already wins). No test edited. **Accepted by the orchestrator in the Stage 5 triage entry (2026-12-11).**

## Session log

#### planner · Stage 1 intent draft · 2026-12-09
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; `.claude/skills/ai-native-sdlc/SKILL.md` (Stage 1); 00b intent.md and plan.md (format, lock wording); migrations `…000001_foundation.sql` (`require`, `mfa_fresh`, `is_super`, `business_events`), `…000003_settings_reference.sql` (tariffs, `set_setting` keys and defaults), `…000004_leads.sql` (`lead_overview.close_or_extend`, close/won/reopen/follow-up functions), `…000008_rls_policy_initplans.sql`; `web/src/staff/leads/LeadDetail.tsx`, `web/src/staff/pages/Home.tsx`, `web/src/staff/auth/Reverify.tsx`, `web/src/staff/settings/Tariffs.tsx`, `web/src/staff/settings/Followups.tsx`. The PRD v1.2 (Claude Docs) wasn't reachable from this session.
- Produced: `sdlc/features/04-approvals-queue/intent.md` (draft), this stub.
- State: done (waiting at the intent gate)
- Assumptions / open issues: [Certain] There is no extend action today; the flag is derived in `lead_overview` and only "Lost" clears it. [Certain] roadmap.md still lists the schema lock as 00b; it must move to 04 on `main` with Sankar's OK. [Likely] The tariff hint ("Deposits and notice follow the tariff unless Sankar or Raja approve otherwise") means price exceptions cover price, deposit and notice. [Uncertain] Whether PRD 4.3 / 6.2 / 6.3 / 7 already settle questions 2, 5, 6 or 7 differently.
- Next: Sankar — answer the 13 "Questions for Sankar" in intent.md (or confirm the recommendations) at the intent gate; then orchestrator moves the schema lock to 04 on `main` and dispatches Stage 2 (architect and designer).

#### planner · Stage 1 intent revised against PRD v1.2 · 2026-12-09
- Read: PRD v1.2 facts relayed by the orchestrator (§4.3 permissions and scope rule, §6.1 Home queue, §6.2/6.3 close-or-extend and price exception, data model ApprovalRequest, email table, risk table, R1a acceptance); intent.md (first draft).
- Produced: intent.md revised. PRD quotes added; a "Settled by PRD v1.2" section (who approves, rejected price, approval scope and voiding, R1a types, notifications); questions cut from 13 to 9; Q7 now recommends (b), extension end to end with price/deposit types defined for 05; notice period is an open question; deposit change is in R1a scope.
- State: done (waiting at the intent gate)
- Assumptions / open issues: [Certain] A price approval is tied to one proposal version (§4.3), so it can't be wired before 05. [Likely] Notice belongs with 05's proposal approval. [Uncertain] Whether the PRD wants a reason on extension decisions (§4.3 says only "Approve").
- Next: Sankar answers or confirms the 9 questions in intent.md; then the orchestrator moves the schema lock to 04 on `main` and dispatches Stage 2.

#### orchestrator · session end · 2026-12-09
- Intent (b2f0e6f, revised against PRD v1.2 in 00367e5) waits at the intent gate: 9 questions for Sankar, each with a recommendation. Not pushed.
- Next session: Sankar answers the 9 questions; after docs PR #14 merges (schema lock released), claim the schema lock for 04 on `main`, then Stage 2 (architect + designer).
- Open from 00b: 12a email arrival time (run 48356498185); 12b three scheduled nightlies from 2026-12-10 02:00 IST (save each summary to 00b `evidence/`).
- Local e2e now works from a worktree without `supabase/.temp` (316 passed, 3.3 min).

#### orchestrator · intent gate · 2026-12-10
- Sankar confirmed all 9 recommendations in intent.md as written (Q7 = option b; Q8 = notice approval with 05). intent.md status → approved.
- Sankar is merging docs PR #14 (00b closeout, releases the schema lock). Next: a docs PR on `main` that moves the schema lock to 04, then Stage 2 (architect + designer in parallel; tester writes the test strategy).
- Note: no scheduled Regression run fired at 02:00 IST on 2026-12-10 (GitHub shows 0 schedule-event runs). Recheck after the 2026-12-11 02:00 IST slot; if it's missing again, investigate under 00b 12b.

#### designer · Stage 2 UX flows & screens · 2026-12-10
- Read: CLAUDE.md, product.md, architecture.md (UI rules), intent.md (approved), this plan's log; `web/src/shared/ui.tsx`, `shared/format.ts`, `staff/Layout.tsx`, `staff/pages/Home.tsx`, `staff/pages/Team.tsx`, `staff/leads/LeadDetail.tsx`, `staff/leads/LeadsPage.tsx`, `staff/auth/Reverify.tsx`, settings refusal pattern. `sdlc/product/references/` doesn't exist, so no ui-reference.md was created or changed.
- Produced: `sdlc/features/04-approvals-queue/spec-ux.draft.md` (flows A ask, A4 withdraw, C queue and decision; lead-page banner, Extensions card and history; Home "Approvals" and "My requests"; nav count; commercial-effect block; named states S-…; exact copy; AC-U1–AC-U10; data needs; open questions A-1–A-6, P-1–P-5). Commit pending: the designer has no shell, so the orchestrator commits it with this entry.
- State: done
- Assumptions / open issues: [Certain] Decisions happen only on `/approvals`, so the fresh-code check and "already decided" handling live in one place; the lead page links there. [Certain] The old banner sentence "Super-admin extensions arrive with the approvals queue." is removed; any test asserting it must be updated by the tester. [Likely] One waiting extension per lead (A-1). [Likely] AC-U3 (focus moves, is trapped and returns) needs a change to the shared `Sheet` (P-1). [Uncertain] Behaviour when a waiting lead stops being flagged, or its date passes before a decision (P-2, P-3); the draft recommends notes and a disabled Approve, not auto-closing.
- Next: orchestrator — commit the draft and this entry, merge the draft into spec.md's "UX flows & screens"; architect — answer A-1–A-6; planner — take AC-U1–AC-U10 into the AC list and settle P-1–P-5 (P-2, P-3, P-5 are functional, so they go to Sankar).

#### architect · Stage 2 technical draft · 2026-12-10
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md (main: schema lock 04); intent.md (approved), this plan's log; migrations 000001–000008 (`require`, `mfa_fresh`, `is_super`, `audit_row`, `log_event`, `set_reason`, working-day helpers, `setting_int`, `lead_overview`, close/won functions, 00b grants and InitPlan policies); `tests/{run.sh,reset.sh,shim.sql,grants.sql,rls.sql,leads.sql}`, `tests/db-junit.mjs` (MIN_CHECKS 362), `tests/parity/manifest.sql`, `regression.yml` parity step, `web/e2e` run-scope and service-client use; `LeadDetail.tsx`, `Home.tsx`, `leads/data.ts`, `Layout.tsx`, `main.tsx`, `Reverify.tsx`; 00b spec (format).
- Produced: `sdlc/features/04-approvals-queue/spec-arch.draft.md` (ACs 1–18, FR-1 full migration `20261210000009_approval_requests.sql`, FR-2–4, NFRs, data model, existing code, back-compat, API incl. the 05 and 06 interfaces, proposed architecture.md items, risks, out of scope).
- State: done
- Assumptions / open issues: [Certain] One table with write-once decision columns (guard trigger), status derived in `approval_overview`; won/lost close waiting requests by trigger on `leads`, so lead functions stay unchanged; no `service_role` grants, so `tests/grants.sql` stays unedited. [Certain] `tests/rls.sql`'s "exactly 38 policies" check must be updated, equally strictly, to 40, and `MIN_CHECKS` raised. [Likely] Q4 read as: silence isn't reset by an extension, so a still-silent lead is flagged again on `extend_until + 1`; overdue from the 3rd working day after the request (Mon → Thu). [Uncertain] Self-approval blocks only the requester, not the lead owner (Q1's example is ambiguous). [Uncertain] FR-1 SQL wasn't executed (no Postgres server in this workspace); the tester's first red run proves it, and fixes before any hosted push are an architect amendment.
- Next: orchestrator — merge with the designer's UX section into spec.md, list conflicts (copy of DB messages, any leads-list "Extended" badge, the three functional readings above) for Sankar's gate; then tester writes the Test strategy against AC-1–18.

#### architect · Stage 2 merge and FR-1 proof · 2026-12-10
- Read: `spec-ux.draft.md` (e7bca1f), `spec-arch.draft.md` (725e8d2), `web/src/shared/{supabase.ts,format.ts,ui.tsx}`, `web/src/staff/settings/data.ts` (`useAction`), `tests/foundation.sql` helpers.
- Produced: `sdlc/features/04-approvals-queue/spec.md` (both drafts merged; drafts deleted). FR-1 revised to the designer's copy, with hint codes (`refuse()`), `lead_extension_state`, `closed_because`, `decision_working_days`, overdue `>` setting, Approve refused once the date is today or earlier (P-3), reason ≥ 10 for asking. A-1 to A-6 answered; copy alignment and the designer's readings listed; 7 open questions for Sankar; planner notes (P-1).
- Proof: Postgres 16.16 in Docker (`pb-04arch`, port 5434, stopped afterwards), scratch copy only. Shim + all 9 migrations + seed applied; every migration re-run twice with no error; `tests/run.sh` failed only on rls.sql "exactly 38 policies" (as specified); with the equally strict 38 → 40 update on the scratch copy, exit 0 and 362 ok, including the `act`-aggregate plan check. Behavioural smoke run (made-up data, incl. a two-session decide race) all passed. The first draft failed the proof: appending columns to `lead_overview` broke migration 4's second run ("cannot drop columns from view"); fixed by moving those columns to `lead_extension_state`.
- State: done
- Assumptions / open issues: [Certain] No migration may change `lead_overview`'s column list while migration 4 is re-run in CI; architecture.md's `lead_overview` rule is wrong as written (Proposed architecture changes item 4) and matters for 07. [Likely] Database-built copy couples wording to the migration; the hint codes keep screen logic independent. [Uncertain] The `en-IN` "Sept" vs Postgres "Sep" mismatch (cosmetic).
- Next: orchestrator — Stage 2 gate with Sankar on Q1–Q7 in spec.md; planner rules on P-1 scope; tester writes the Test strategy (AC-1 to AC-19, AC-U1 to AC-U10), including the rls.sql 38 → 40 update and the new `MIN_CHECKS`.

#### tester · Stage 2 test strategy · 2026-12-10
- Read: CLAUDE.md, product.md, architecture.md (release & regression policy, test paths), intent.md, spec.md (f547b5e), this log; 00b spec "Test strategy" (format); `tests/{run.sh,db-junit.mjs,rls.sql,grants.sql,leads.sql,foundation.sql}` (helpers `_t`, `_fails`, `_as`), `tests/tools/{db-junit,fixture-hygiene}.test.mjs`, `tests/tools/fixtures/run-sh/`; `web/e2e/{playwright.config.ts,fixtures/users.ts,fixtures/run-scope.teardown.ts,helpers/{clock,rest}.ts,specs/*,smoke/smoke.spec.ts,hosted/speed.spec.ts}`; `web/src/shared/{ui.test.tsx,supabase.ts,ui.tsx}`, `web/src/staff/{Layout.tsx,pages/Home.tsx,leads/LeadDetail.tsx,auth/AuthContext.tsx}`.
- Produced: spec.md "Test strategy" (only that section): levels and files, an AC → test map for AC-1 to AC-19 and AC-U1 to AC-U10 with the expected red reasons, DB detail (including the two-session race script `tests/approvals-race.sh`), e2e journeys, regression and smoke-safe lists, characterization (rpc, Sheet, banner, Home, nav), existing-test changes E1–E6 for Sankar's approval, fixtures, gate-answer dependencies, and open points for the plan. The commit SHA is in git (`chore(sdlc): 04 spec test strategy (Stage 2)`).
- State: done
- Assumptions / open issues: [Certain] No existing test asserts "Super-admin extensions arrive with the approvals queue." (its only occurrence is `LeadDetail.tsx:68`), so the banner needs no existing-test change. [Certain] `approvals.sql` `ok` lines must be fixed strings: `{other super admins}` includes `foundation.sql`'s `@pulsebay.in` bootstrap users, and `pass.txt` is under fixture-hygiene rule 1. [Certain] The e2e can't sweep earlier runs' leftover requests without breaking the run-scope teardown, so each `describe` closes its own lead in `afterAll`, and counts are asserted as deltas. [Certain] `hosted/speed.spec.ts` constrains Home: there must be no second `<p>` with exactly "Overdue follow-ups", "Due today" or "Close or extend". [Likely] Component tests need a `useMe`/`useFresh` seam (`AuthCtx` isn't exported), and AC-U3's "not while saving" needs a named `Sheet` prop; the plan should fix both. [Uncertain] Whether GoTrue refuses a reused TOTP code (the e2e uses separate windows); the `{deciders}` sort order on screens; `useMyRequests` request shape.
- Next: orchestrator — Stage 2 gate: Sankar answers Q1–Q7 and approves the existing-test changes E1–E6; then planner (Stage 3a) writes each step's "Tests first:" line from this strategy.

#### planner · Stage 2 AC check (written by orchestrator; planner was report-only) · 2026-12-10
- Read: intent.md, spec.md (f547b5e), plan.md, product.md, web/src/shared/ui.tsx (Sheet) and callers.
- Produced: report only. All 9 confirmed answers and PRD-settled items trace to ACs. Gaps: (1) queue page has no AC (order, card content incl. lead owner, Decided list, empty states); (2) C4 display not rendered in any test; (3) second extension round (count 2, attempts restart) uncovered; (4) audit row + reason missing from AC-5/9/10; (5) lead-page banner states and nav visibility per role lack ACs; (6) CI ≤ 10 min not in proof of done; metric 5 query not noted. Creep: landlord lead-URL screen (Q6), queue-card extras (S-Q-NOT-FLAGGED, "extended n times before"), reason minimum lengths. Size ≈ 2 weeks; cuts proposed (drop Q6; Decided list fixed last 50; defer queue-card extras; drop S-CE-MISSING; C4 tests unit only). P-1: Sheet change in 04 as step 1 (Escape on stacked Reverify closes both sheets today). Missing question: a further extension before the current one ends.
- State: done
- Next: orchestrator — spec gate with Sankar; then architect + designer + tester close gaps 1–6 and apply his answers before Stage 3a.

#### orchestrator · spec gate · 2026-12-10
- Sankar: "confirm all". Approved: spec.md with trims (a) drop the landlord lead-URL screen (old Q6); (b) Decided list fixed at the last 50, no paging; (c) defer S-Q-NOT-FLAGGED and "extended n times before" on queue cards (drop useQueueLeadStates); (d) drop S-CE-MISSING; (e) C4 display tested at unit level only. Questions confirmed as recommended: re-flag the day after an extension ends; overdue after more than 3 working days; a lead reply doesn't close a waiting request; Approve is off once the asked date is today or earlier; My requests = waiting + decided in the last 14 days, max 5; self-approval blocks only the requester; no further extension before the current one ends (ask only when flagged); reason minimums 10 (ask) and 3 (decide/withdraw).
- Technical (pre-approved): planner gaps 1–6 become ACs; the Sheet fix is step 1 of 04; existing-test changes E1–E6 as equally strict; the lead_overview debt-rule rewrite goes in a docs PR on main after 04 merges, with a 07 note.
- Next: architect applies answers, trims and gap ACs to spec.md; tester updates the Test strategy; then Stage 3a (planner → architect review → tester annotations).

#### architect · spec gate answers applied · 2026-12-10
- Read: plan.md "planner · Stage 2 AC check" and "orchestrator · spec gate" entries (c6056b8); spec.md (a84332b tester section).
- Produced: spec.md, status approved (Sankar, 2026-12-10). Q1–Q9 recorded as answered (Q8 and Q9 new). Trims (a)–(e) applied: no landlord lead-URL screen, Decided list fixed at the last 50, no queue-card flag notes (`useQueueLeadStates` dropped), no S-CE-MISSING, C4 unit only. New AC-20 (queue page), AC-21 (C4 render, "changed to"), AC-22 (second extension), AC-23 (banner states and Extensions card), AC-24 (nav, `/approvals` and Home per role), AC-25 (CI ≤ 10 min in the proof of done), and a note on metric 5's query. AC-5, AC-9 and AC-10 now require the audit row with its reason. AC-U3 rewritten, and new FR-5 (shared `Sheet`: stack-aware Escape, focus in (heading on narrow screens), trap, return, `busy`). AC-U4 and AC-U10 trimmed. A change list for the tester sits at the top of "Test strategy" (the section itself is untouched).
- FR-1: unchanged (every answer was already in it: overdue `>`, `date_passed` on or before the date, `lead_not_flagged` while extended, reason minimums 10 and 3, no auto-close on reply), so no re-proof was needed.
- State: done
- Assumptions / open issues: [Certain] No AC number was removed. [Likely] AC-25's "last 3 code runs" is how the median is measured; the tester may pick the evidence form. Proposed architecture change item 4 is unchanged (the orchestrator's docs PR after merge).
- Next: tester — update "Test strategy" against the change list (AC-20 to AC-25, AC-U3/FR-5, the audit rows, removed states); then Stage 3a (planner → architect review → tester annotations).

#### tester · test strategy after the spec gate · 2026-12-10
- Read: spec.md at 6c3d2d8 (the architect's change list, AC-20 to AC-25, FR-5, the changed ACs, the trims), this log's "orchestrator · spec gate" and "architect · spec gate answers applied" entries; every `<Sheet` caller in `web/src` (Team, Leads, LeadDetail, Enquiries, Settings: Locations, Billing, Lists, Landlords, Tariffs; Reverify); `web/src/shared/ui.test.tsx` (existing harness); `web/e2e/specs/{team,prices,leads}.spec.ts` (no Escape or focus use).
- Produced: spec.md "Test strategy" only. AC-20 to AC-25 are mapped. AC-2 (Q8), 4, 5/9/10 (audit rows), 15/21, U3, U4 and U10 are updated. The trimmed tests are removed: the landlord lead-URL screen (now a "Lead not found" characterization), Decided paging, S-Q-NOT-FLAGGED, "extended n times before", `useQueueLeadStates`, S-CE-MISSING, and C4 in e2e. There is a new FR-5 block: Sheet characterization, 13 behaviour cases ×2 modes, `Reverify.test.tsx`, and `sheets.spec.ts` on Team, Prices, Leads and Settings, including Reverify stacked over a form and narrow-screen focus. The architect's change list is folded in and removed. E1–E6 are marked approved. Counts: DB about 150 + 3 race (`MIN_CHECKS` about 515), unit about 150, e2e about 33, smoke 1, AC-25 as CI evidence.
- State: done
- Assumptions / open issues: [Certain] FR-5 must not hide the lower sheet from the accessibility tree: the existing scroll-lock tests query it by role while "Confirm it's you" is open. [Likely] Component tests need a `useMe`/`useFresh` seam. [Likely] The unit tests assume FR-5 detects narrow screens with `matchMedia("(min-width: 768px)")`. [Uncertain] Whether `busy` also disables the × button; the `{deciders}` sort order; `useMyRequests` request shape; TOTP reuse.
- Next: Stage 3a — planner writes the plan with each step's "Tests first:" line from this strategy (step 1 = FR-5), then the architect reviews and the tester annotates.

#### planner · Stage 3a plan draft · 2026-12-10
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; `.claude/skills/ai-native-sdlc/SKILL.md` (Stage 3a template, role rules); intent.md; spec.md (c9bec27) in full, incl. FR-1 to FR-5 and the Test strategy; this log; 00b plan.md (format); memory notes on the 2026-12-09 speed-ups and technical pre-approval; `web/src/shared/{ui.tsx,ui.test.tsx,supabase.ts,format.ts}`, `web/src/staff/{Layout.tsx,auth/AuthContext.tsx,auth/Reverify.tsx,leads/data.ts,leads/LeadDetail.tsx,pages/Home.tsx,settings/data.ts}`, `web/src/main.tsx`, `tests/run.sh`, `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs`, `web/e2e/{playwright.config.ts,helpers/*,smoke/smoke.spec.ts}`, `.github/workflows/ci.yml` triggers.
- Produced: plan.md above the session log (Status: draft (Stage 3a)): Files that change, Migrations (FR-1 only, byte check), Steps 1–8, Decisions D1–D13, Risks R1–R4 with rollback, Proof of done (AC-1–25, U1–U10, FR-5), architect-review notes, empty Deviations. Commit: `chore(sdlc): 04 plan draft (Stage 3a)`.
- State: done
- Assumptions / open issues: [Certain] Steps: 1 Sheet (FR-5), 2 migration + DB checks (separate red check), 3 data layer + floor E2–E4, 4 lead page, 5 `/approvals` + Home + nav, 6 e2e + smoke, 7 evidence and CP1, 8 after merge (dev push, nightly evidence, docs PR with the `lead_overview` rule rewrite and the 07 note). Screens are split into two steps to keep each to one builder session. [Certain] The orchestrator's decisions (a)–(g) are recorded as D1–D6 and D11. [Likely] D7 (no banner when a waiting request's lead is no longer flagged) follows the designer's table; the designer should confirm. [Likely] D10: e2e written after the screens, red proved against the step-3 head; unit tests drive the screens red-first. [Uncertain] Whether the local and CI `db` counts match exactly (3c checks); whether 33 e2e tests keep the PR median ≤ 10 min (AC-25; measured at 7b).
- Next: architect — review the plan for architecture and schema compliance (see "Note for the architect's plan review"); designer — confirm D7; tester — annotate or adjust each step's "Tests first:" line; then the plan gate.

#### planner · Stage 3a review fixes · 2026-12-10
- Read: the orchestrator's message carrying the architect's review (Must-fix 1–3, items 4–8, D10, `code_not_fresh_again`) and the designer's review (D7, D8, D9, copy, readOnly, phone layouts, Home H1); plan.md (c006c3c); `CLAUDE.md` line 16 and `.claude/agents/sdlc-verifier.md` line 25 (floor text); `ci.yml` job names; `tests/hooks/repo-config.test.mjs` (reads `ci.yml`).
- Produced: plan.md amended. `ensureFresh({ force })`, the forced retry and `CODE_NOT_FRESH_AGAIN` (3b, D14, plus 1a and 5a test cases, and a migrations grep in "Must not change"); AC-25 on step-6-inclusive runs only (push after 6c, provisional check at 7b, final median at 7c, D12, proof table); step 6d with F1 and F2 and its `ci.yml` exception (Files, Must not change, R4); 8a immediately after the merge; a "Sankar OKs" section with the before and after floor text; the `close_or_extend_attempts` setting in the first line; e2e reads database text as returned; D10 notes in 6a and 6c; D7 confirmed; D8 lead-page focus with 4a cases; A3 copy; readOnly while pending; S-Q-PHONE; Home H1 heading and link; MyRequests phone badge. Commit: `chore(sdlc): 04 plan: architect and designer review fixes`.
- State: done
- Assumptions / open issues: [Certain] I left the status as draft ("the orchestrator sets the approval status") instead of writing "approved for build". The planner role never marks anything approved; the orchestrator records the approval under Sankar's technical pre-approval. [Certain] The floor text change needs Sankar's OK (listed under "Sankar OKs"). [Likely] `useAction` doesn't await its invalidations, so D8's lead-page focus needs the caller's `onDone` to await `qc.invalidateQueries` itself before focusing; this is within step 4b's files.
- Next: orchestrator — set the plan status, get Sankar's OK on the floor text, then start step 1 (tester).

#### planner · Sankar OK recorded · 2026-12-10
- Read: the orchestrator's message relaying Sankar's "ok" (2026-12-10) to raising the "≥ 362" floor text.
- Produced: "Sankar OKs" floor-text item and its Files row marked "approved by Sankar 2026-12-10". Commit: `chore(sdlc): 04 plan: record Sankar's OK on the floor text`.
- State: done
- Assumptions / open issues: [Certain] The approval is Sankar's, as relayed by the orchestrator; the planner only records it. The plan status is still for the orchestrator to set.
- Next: orchestrator — set the plan status, then step 1 (tester).

#### orchestrator · plan approved for build · 2026-12-10
- Architect review (Must-fix 1–3, suggestions 4–8) and designer review (D7–D9, five step-text gaps) are applied (526b9fc); Sankar OK'd the floor-text change (b65dbc3). Plan status → approved for build under the standing technical pre-approval (plan steps aren't a Sankar gate).
- Run the new way (process speed-ups, 2026-12-09): grouped steps; local verification (test:db in Postgres 16 Docker, local e2e); GitHub full run only at checkpoints; separate verifier red check kept for step 2 (migration/RLS/auth).
- Next: tester — confirm the "Tests first:" lines for every step (Stage 3a annotation), then write step 1a (Sheet characterization + FR-5 red tests).

#### tester · Stage 3a annotations and step 1a · 2026-12-10
- Read: plan.md (d0492b0) in full, including D1–D14, "Note for the architect's plan review" and the log; spec.md Test strategy and FR-5; `web/src/shared/ui.tsx` (`Sheet`), `ui.test.tsx`; `web/src/staff/auth/Reverify.tsx`; the Team, Tariffs, Locations, LeadForm and LeadDetail sheets; `web/e2e/specs/{team,prices,leads,landlord}.spec.ts` and helpers; `web/tsconfig.json`, `vitest.config.ts`, `.oxlintrc.json`.
- Produced:
  - 2cb64fa `chore(sdlc)`: "Tests first:" annotations on 1a, 1b, 3a and 6a.
    - The Reverify "force prompts even when the code is recent" case moves from 1a to 3a. It can only pass after 3b, so committing it in step 1 would keep `npm test` and typecheck red through 1c and step 2.
    - Cases 6, 7, 8, 12 and 13 are worded so they can't pass on today's code.
    - The 3a no-hint `rpc()` case also asserts `instanceof RpcError`, so it is red before FR-2.
    - 6a now lists the AC-23 banner states and the AC-U4 keyboard filter.
  - 45603b9 `test:`: the Sheet characterization block in `ui.test.tsx` (7 cases ×2), green on today's code. `ui.test.tsx` ran 28 passed (14 existing + 14 new). It is appended only: `git diff main -- web/src/shared/ui.test.tsx` has no removed line.
  - ab3cb26 `test:`: the FR-5 block in `ui.test.tsx` (13 cases ×2), `web/src/staff/auth/Reverify.test.tsx` (3 cases) and `web/e2e/specs/sheets.spec.ts` (7 tests). This is followed by a `test:` commit that makes the staff `describe` in `sheets.spec.ts` non-serial.
- Red evidence:
  - **Unit:** `cd web && npx vitest run` gives Test Files 2 failed | 1 passed (3); Tests 29 failed | 50 passed (79). Every failure is an `AssertionError` about missing behaviour; there is no import or syntax error. The per-case reasons are in ab3cb26's body.
  - **Typecheck:** red only on `ui.test.tsx` (TS2322: no `busy`/`returnFocus` prop, 7 errors). `tsc -p e2e/tsconfig.json` passes. Lint is clean.
  - **e2e:** red on the local stack (scratch worktree, supabase 3.5.0; the repo's own `supabase/.temp` was not touched, and the stack was stopped and the worktree removed). 7 failed, 4 passed (fixtures and auth set-up), and run scope ok. Each failure is a missing FR-5 behaviour; the lines are in the follow-up commit's body.
- Green evidence: the characterization block passes on today's `Sheet`, and the existing 14 `ui.test.tsx` cases and `data.test.ts` (22) still pass.
- State: done
- Assumptions / open issues:
  - [Certain] Until 1b, `npm run typecheck` and `npm run build` (which runs `tsc -b`, including test files) fail on the `busy` and `returnFocus` props, by design. A local e2e run of the red state needs `npx vite build`.
  - [Certain] **For the builder, about the opener:** a child's `autoFocus` (Reverify's code box, Team's "Full name", LeadForm's "Name") runs in React's commit phase before the `Sheet`'s effects. So `document.activeElement` read in the open effect is already inside the panel, not the opener. Capture the opener before the child's autoFocus runs, or ignore an active element that is inside the panel. Otherwise the Reverify focus-return case and `sheets.spec` "New lead" stay red.
  - [Certain] **For the builder, about the backdrop:** the tests find the backdrop as the dialog's direct child that doesn't contain the `h2`. Keep the backdrop as its own direct child of the `role="dialog"` element.
  - [Certain] **For the builder, about the × button:** the Tab-trap case expects the × button to be the panel's first focusable element and the footer's last enabled button to be the last.
  - [Likely] The verifier's 1c non-vacuity checks (drop `aria-modal`; drop the backdrop `onClick`) each turn a characterization case red.
- Next: builder — 1b (`ui.tsx` `Sheet` and `Reverify.tsx` `busy` only). No separate verifier red check is needed for step 1 (process speed-ups); then the 1c verifier green check.

#### builder · step 1b · 2026-12-10
- Read: CLAUDE.md, architecture.md, plan.md (step 1, D1–D3, D14, "Must not change", the tester's 1a handoff), spec.md FR-5, AC-U3 and the FR-5 test strategy; `web/src/shared/ui.test.tsx`, `web/src/staff/auth/Reverify.test.tsx`, `web/e2e/specs/sheets.spec.ts` (read-only); `ui.tsx`, `Reverify.tsx`, Team and Tariffs sheets.
- Produced: 3b64040 `build: 04 step 1b shared Sheet focus, stack-aware Escape, busy (FR-5)`. It changes only `web/src/shared/ui.tsx` (`Sheet`) and `web/src/staff/auth/Reverify.tsx` (`busy={busy}`). No `ensureFresh({ force })`: that is step 3b.
- Results (final code, repo checkout):
  - `npm run lint`: 0 warnings, 0 errors.
  - `npm run typecheck`: exit 0.
  - `npm test`: 3 files, 79 passed (`ui.test.tsx` 54, `Reverify.test.tsx` 3, `data.test.ts` 22).
  - `npm run test:hooks`: 424 passed, 0 failed (floor 300).
  - `npm run build`: exit 0.
  - `test:db`: skipped (no DB change in step 1).
- e2e: full `npm run test:e2e` on the local stack (supabase 3.5.0, `db reset --local`), run in a scratch worktree with no `supabase/.temp`. The repo's `.temp` was not touched; the stack was stopped and the worktree removed.
  - Run 1 (first code): 321 passed, 2 failed. The failures were `sheets.spec.ts` focus-return over Team invite and Tariffs price (busy, so disabled, opener; see Deviations).
  - Run 2 (final code): **323 passed, 0 failed, 0 flaky.** This includes `sheets.spec.ts` 7/7 and the unedited team, prices, leads, landlord, session and sign-in specs. Run scope ok.
  - Note: the harness reads `E2E_ANON_KEY` and `E2E_SERVICE_ROLE_KEY`, not `E2E_SUPABASE_ANON_KEY` and `E2E_SUPABASE_SERVICE_ROLE_KEY`.
- State: done · fix attempts used: 1
- Assumptions / open issues:
  - [Certain] No `aria-hidden` or `inert`; scroll lock unchanged; the backdrop is still a direct child of the dialog; × is the first focusable element.
  - [Likely] The disabled-opener fallback (Deviations) matches AC-U3's intent: focus returns to the button that opened the sheet. The verifier may want to confirm.
  - [Uncertain] The opener is captured during render, which is a ref write during render. `react/refs` is off in `.oxlintrc.json`, and `closeRef` already does this.
- Next: verifier — 1c green check.

#### verifier · step 1 green check (1c) · 2026-12-10
- Read: plan.md step 1, D1–D3, Deviations, the 1a and 1b handoffs; spec.md AC-U3; commits 45603b9, ab3cb26, 0741f2c, 3b64040.
- Produced: nothing (read-only). At HEAD 294137c: lint 0; typecheck 0; `npm test` 79 passed (`ui.test.tsx` 54, `Reverify.test.tsx` 3, `data.test.ts` 22); `test:hooks` 424 passed; build exit 0; `test:smoke` 6 passed; `test:db` skipped (no DB change). Local e2e (scratch worktree, `db reset --local`, migrations 1–8): **323 passed, 0 failed, 0 flaky**, 3.0 min; `sheets` 7/7, `team` 6/6, `prices` 2/2, `leads` 6/6, `landlord` 4/4, `session` 2/2, `sign-in` 3/3; run scope ok. Non-vacuity at 45603b9: dropping `aria-modal` fails 2 cases, dropping the backdrop `onClick` fails 2 cases. Scope: builder only `ui.tsx` and `Reverify.tsx` (one line); tester only the three test files; no removed line in any existing test file. Red reasons named for all 36 new tests, all now green.
- State: PASS
- Assumptions / open issues: [Likely] The 1b disabled-opener fallback is within AC-U3 (accepted, see Deviations). [Uncertain] That fallback is covered only by e2e, not unit tests (low). [Certain] The verifier's `supabase --version` in the main checkout refreshed the gitignored `supabase/.temp/cli-latest` version cache; `project-ref` and `linked-project.json` are unchanged (low, no effect on the link).
- Next: orchestrator.

#### orchestrator · step 1 done · 2026-12-10
- Ticked 1a and 1c. Accepted the 1b deviation. Fixed the local e2e env var names in "How every step runs" (`E2E_ANON_KEY`, `E2E_SERVICE_ROLE_KEY`, as the harness reads them).
- Next: tester — step 2a (`tests/approvals.sql`, `tests/approvals-race.sh`, E1 on `rls.sql`, E5 on `run.sh`), then the separate verifier red check 2b.

#### tester · step 2a · 2026-12-10
- Read: plan.md (step 2, Migrations, D1–D14, Risks, the step 1 log); spec.md AC-1 to AC-22, FR-1 (the SQL block), and the Test strategy (AC → test map, "Detail: DB checks", E1–E6, Fixtures); `tests/run.sh`, `reset.sh`, `shim.sql`, `foundation.sql`, `leads.sql`, `grants.sql`, `rls.sql`, `db-junit.mjs`, `tools/fixture-hygiene.test.mjs`; migrations 1–4 (audit_row, require, set_reason, lead_note, the lead functions, holidays, settings).
- Produced: 09c892d `test:`, which holds:
  - `tests/approvals.sql`: 186 checks, AC-1 to AC-14, AC-16 plan and AC-22;
  - `tests/approvals-race.sh`: executable, 3 checks;
  - E1 in `tests/rls.sql`;
  - E5 in `tests/run.sh`.

  `MIN_CHECKS` is untouched.
- Red evidence (local Postgres 16 container):
  - `npm run test:db`: exit 3, 356 passed, 1 failed. Every earlier check prints `ok` (foundation 54, settings 81, leads 55, grants 11, rls 155). It then stops at E1, naming the two missing `approval_requests` policies.
  - `psql -f tests/approvals.sql` fails at line 169 with `function public.request_lead_extension(uuid, date, text) does not exist`.
  - `tests/approvals-race.sh` gives `FAIL race: session A could not decide and hold the row: function public.decide_approval(uuid, text, text) does not exist`, exit 1. No `psql` process and no `race-*` backend is left.
- Green proof (scratch copy only): with FR-1 extracted by the plan's awk, `tests/run.sh` exits 0 with 551 `ok` lines (362 + 186 + 3), ending "every migration ran a second time without error". It was repeated 3 times, all green. **551 is the local candidate for the E2 floor** (D13: confirm it against the step-2 push's CI `db` count at 3c).
- State: done
- Assumptions / open issues:
  - [Certain] `_refused` takes a fourth argument, a fixed `ok` label, so no message text (the other-super-admins text holds foundation's `@pulsebay.in` users) reaches an `ok` line. The new `ok` lines hold no address and no regulated shape (checked).
  - [Certain] The race script finds the waiting request that `approvals.sql` §8 leaves, by its reason. Its look-up is guarded with `to_regclass`, so before FR-1 the first failure is session A on `decide_approval`, as 2a names. After FR-1, a missing request makes session A fail with "Request not found.".
  - [Certain] AC-2's "anon (no claims)" is checked as `authenticated` with empty claims, as in `rls.sql`'s "no claims" persona. The `anon` role itself is covered by §14's EXECUTE check (no new function) and §11's grant check (no privilege on the new relations).
  - [Certain] Q8's "extension still active" lead and the AC-4, AC-13 and AC-22 dated rows are inserted as the table owner, with check constraints applying.
  - [Likely] The relative overdue checks (§13) and every "today" comparison assume the run doesn't cross IST midnight. That edge is accepted, as in `leads.sql`.
  - [Uncertain] The race script polls with `sleep 0.1` while it waits on state (bounded at 10 s), and every session has a 60 s `timeout`. The outcome never depends on time, but CI load could make the 10 s bound tight. I haven't seen this locally.
- Next: verifier — 2b: confirm red for the expected reason, on a fresh Postgres 16 container.

#### verifier · step 2 red check (2b) · 2026-12-10
- Read: plan.md (step 2, Migrations, "Must not change", the 2a handoff); spec.md AC-1–AC-14, AC-16, AC-22, "Detail: DB checks", E1/E5, Fixtures; commits 09c892d, c9a29d0, ecb4453.
- Produced: nothing (read-only). Fresh postgres:16 (16.16), stopped afterwards.
  - Red at ecb4453: `test:db` exit 3, 356 passed, 1 failed (foundation 54, settings 81, leads 55, grants 11, rls 155, then rls.sql:185 E1 naming the two missing `approval_requests` policies). `approvals.sql`: 2 setup ok, then line 169 `function public.request_lead_extension(uuid, date, text) does not exist`. Race: fails at session A on missing `decide_approval`, exit 1. No other failure reason.
  - Trap: 0 psql processes and 0 backends left, also after a forced mid-race failure.
  - Green (scratch copy, FR-1 by the plan's awk as 20261210000009): **551 passed, 0 failed**, ending "every migration ran a second time without error".
  - Mutations of FR-1 in scratch, each caught: fresh-code check removed → §7; `for update` removed → race; `staff_read using (true)` → §12; `approval_self` refusal removed → §6; EXECUTE on `void_approval` → §14.
  - 189 new ok lines: no address, no regulated shape, no duplicates, stable. Fixtures `ap-…@example.test` only. `test:hooks` 424 passed. Scope: only the four planned files; E1 and E5 lines only; `MIN_CHECKS` 362.
- State: PASS
- Assumptions / open issues: [Certain] 551 is the local E2 floor candidate; confirm against CI's `db` count at 3c (D13). [Certain] rls.sql §2's ok line now reads "40 of 40", so 3a's pass.txt re-capture (E4) differs there too. [Likely] `_refused`'s row-count check adds little once the statement raises; the exact message and hint checks carry it (low). [Uncertain] On an already-failed race run, session B's decision can commit in the throwaway `cctest` DB; nothing is left running (low).
- Next: builder — 2c.

#### builder · step 2c · 2026-12-10
- Read: CLAUDE.md, product.md, architecture.md; plan.md (step 2, Migrations and its byte check, "Must not change", the 2a and 2b handoffs); spec.md FR-1 (via the plan's awk extraction).
- Produced: a59eb1c `build:`, `supabase/migrations/20261210000009_approval_requests.sql` (523 lines), extracted with the plan's awk command, not retyped. No other file.
  - Byte check: prints nothing. `grep -rl code_not_fresh_again supabase/migrations`: nothing.
  - Local loop: lint 0, typecheck 0, `npm test` 79 passed, `test:hooks` 424 passed, build exit 0.
  - `test:db` on postgres:16 in Docker: exit 0, **551 passed, 0 failed**, ending "every migration ran a second time without error"; container stopped.
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] Checkbox 2c left for the orchestrator to tick. [Certain] supabase CLI not run; `supabase/.temp` untouched; nothing pushed. [Likely] 551 matches the 2a/2b floor candidate; CI's `db` count still to confirm at 3c (D13).
- Next: verifier — 2d full step check.

#### verifier · step 2 green check (2d) · 2026-12-10
- Read: plan.md (step 2, Migrations, "Must not change", the 2a/2b/2c handoffs); commits a59eb1c, aef3bb1, 2ab7228.
- Produced: nothing (read-only).
  - Byte check prints nothing. a59eb1c adds only the migration-9 file (523 lines); one `begin;`/`commit;`; every create `if not exists`/`or replace`, `drop … if exists` before each trigger and policy; nothing earlier dropped; `service_role` only in revokes. "Must not change" (1)–(5) as expected.
  - Local loop: lint 0, typecheck 0, `npm test` 79, `test:hooks` 424, build 0, `test:smoke` 6.
  - `test:db` on fresh postgres:16 (16.16): **551 passed, 0 failed** (foundation 54, settings 81, leads 55, grants 11, rls 159, approvals 186, race 3, manifest 2); rls §2 "exactly the 40 policies", §3 "40 of 40"; ends "every migration ran a second time without error".
  - Local e2e with migration 9 applied: **323 passed**, none flaky, retried or skipped.
- State: PASS
- Assumptions / open issues: [Certain] **551 is the step-3 floor** (E2); confirm against CI's `db` count at 3c (D13). [Certain] The local stack restored a stale volume (migrations 1–8); `supabase db reset --local` fixed it, and the local e2e method now says to reset. [Uncertain] The race script's 10 s bound under CI load is unproven; read it at 3c.
- Next: orchestrator.

#### orchestrator · step 2 done, branch pushed · 2026-12-10
- Ticked 2a–2d. Added `supabase db reset --local` to the local e2e method. Pushed the branch (no waiting; the PR's `db` job is read at 3c).
- Next: tester — 3a.

#### tester · step 3a · 2026-12-10
- Read: plan.md (step 3 3a/3b/3c, D4–D6, D13, D14, E-edits, "Sankar OKs", the 2a–2d log); spec.md FR-2, FR-3, AC-2/6/7/8/9 texts, AC-15, AC-18, AC-19, C4, A1, H1–H3, Test strategy (AC → test map, Characterization 1/3/4/5, E2–E4, Fixtures); `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs`, the run-sh captures, `fixture-hygiene.test.mjs`; `web/src/shared/supabase.ts`, `Reverify.tsx`, `AuthContext.tsx`, `leads/data.ts`, `settings/data.ts` (`useAction`), `LeadDetail.tsx`, `Home.tsx`, `Layout.tsx`; the e2e helpers and `leads`/`landlord`/`sheets` specs.
- Produced:
  - cc38d2b `test:` E2–E4: `MIN_CHECKS` 362 → **551** in both files; `pass.txt` re-captured from a real green local run (postgres:16, `TESTS_FILE_MARKERS=1 tests/run.sh`, exit 0, twice byte-identical), `short.txt` = `pass.txt` minus the same `ok` line as before (550); "361" → 550 (3 tests and a title); the classnames list gains `tests/approvals.sql` and `tests/approvals-race.sh` (the race prints its own marker). Diff from the old capture: rls §1 (38 → 40) and §2 ("40 of 40"), the two new blocks, and the manifest line (666 → 820 lines).
  - 843fa00 `test:` characterization (green): `web/src/shared/supabase.test.ts` "rpc() (characterization)" 5 cases; `web/e2e/specs/leads-flag.spec.ts` 7 tests (banner heading and "4 attempts without a reply." start, no banner after a reply, Home's four labels and the flagged count vs a staff REST count, five Coming cards, staff nav, Lost with no approval, landlord "Lead not found"). The removed sentence isn't asserted.
  - e0695c9 `test:` red: AC-19 (9 codes + no-hint) in `supabase.test.ts`; "force prompts even when the code is recent" in `Reverify.test.tsx`; `web/src/staff/approvals/effect.test.ts` (9, AC-15); `web/src/staff/approvals/data.test.ts` (18, AC-18 hooks, D5, D6); shared fake `web/src/fixtures/postgrest.ts`.
- Red evidence: `npm test` Test Files 4 failed | 2 passed; Tests 11 failed | 84 passed (effect and data fail at import, so their 27 cases aren't counted). Reasons: `expected undefined to be '<code>'` ×9; no-hint `isRpcError: false`; force `{ open: false, result: "Result: fresh" }`; `Failed to resolve import "./effect"` / `"./data"`. Typecheck: TS2307 ×3 and TS2554 ×1, only in these test files. Lint 0. `test:hooks` 424/424.
- Green evidence: local `test:db` 551 passed, ending with the migrations-twice line. Local e2e (scratch worktree, `db reset --local`, migrations 1–9): `leads-flag.spec.ts` 7/7, run scope ok. Non-vacuity: with the banner block disabled (scratch only), the banner case fails `toHaveCount` expected 1, received 0. Achievability (scratch only): a minimal implementation of exactly the 3b interfaces turns all 6 unit files green (122 passed), and `tsc -b` exits 0. Stack stopped, worktree removed, main checkout's `supabase/.temp` not touched.
- **D13:** PR #16 run 48579419563 (db job 149268881372) finished green: "db-junit: 551 passed", and its log's `##`/`ok` lines are byte-identical to the new `pass.txt`. So the floor and capture already match CI.
- State: done
- Assumptions / open issues:
  - [Certain] Until 3b, `npm run typecheck` and `npm run build` (`tsc -b`) fail on the four errors above, by design (as in 1a). A local e2e run before 3b needs `npx vite build`.
  - [Certain] The orchestrator still owes the "≥ 362" → "≥ 551" text in `CLAUDE.md` and `.claude/agents/sdlc-verifier.md` (approved, "Sankar OKs").
  - [Certain] **For the builder:** `data.test.ts` pins the 3b request shapes exactly: `overdue=is.true` (`.is`, not `.eq`); `select=id` with `head: true` for the counts; `useMyRequests` uses `.or('status.eq.waiting,decided_at.gte."<iso>"')` with `<iso>` from `Date.now()` inside `queryFn`, then the two `.order`s and `.limit(6)`; `useApprovalHistory` uses `.order("decided_at", { ascending: false }).order("id", { ascending: true }).limit(50)`. `useLeadApprovals(undefined)` and the disabled hooks send nothing.
  - [Likely] The fake PostgREST compares ISO timestamps as instants, so `+00:00` and `Z` forms both work.
  - [Uncertain] The `Reverify.test.tsx` change is append-only apart from adding `waitFor` to the import line.
- Next: builder — 3b. Then 3c verifier green check: the CI half of D13 is already confirmed.

#### builder · step 3b · 2026-12-10
- Read: CLAUDE.md, product.md, architecture.md; plan.md (step 3, D4–D6, D13, D14, "Must not change", Files table, the 3a handoff); spec.md FR-2, FR-3, AC-15, AC-18, AC-19; `supabase.test.ts`, `Reverify.test.tsx`, `approvals/{effect,data}.test.ts`, `fixtures/postgrest.ts` (read-only); `settings/data.ts` (`useAction`), the migration-9 function signatures.
- Produced: 69858f0 `build:`. `web/src/shared/supabase.ts` (`RpcError`, `rpc()` throws it), `web/src/staff/auth/AuthContext.tsx` (`AuthValue`, `AuthCtx` exported), `web/src/staff/auth/Reverify.tsx` (`EnsureFresh`, `ensureFresh({ force })`, `FreshCtx`), `web/src/staff/leads/data.ts` (additions only: `LeadExtension`, `useLeadExtension`), new `web/src/staff/approvals/effect.ts` and `web/src/staff/approvals/data.ts`, exactly the 3b interfaces.
  - Local loop: lint 0, typecheck 0, `npm test` 6 files / 122 passed, `test:hooks` 424 passed, build exit 0, `test:smoke` 6 passed.
  - `test:db` on postgres:16 in Docker: **551 passed, 0 failed**, ending "every migration ran a second time without error"; container stopped.
  - Local e2e (scratch worktree with the step's files, `supabase db reset --local`, migrations 1–9): **330 passed**, incl. `leads-flag.spec.ts` 7/7; run scope ok. Stack stopped, worktree removed; main checkout's `supabase/.temp` untouched.
  - `grep -rl code_not_fresh_again supabase/migrations`: nothing. `leads/data.ts` diff has no removed lines.
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] No test path edited; nothing pushed; checkbox 3b left for the orchestrator. [Likely] `useWaitingForMe` calls `must()` on each head count for errors and reads `count` (data is null for head requests). [Uncertain] `commercialEffect()`'s Overall line says "less" when the lines net to exactly zero (FR-3 doesn't define that case; DB refuses all-at-tariff lines, so it can't occur with a real request).
- Next: verifier — 3c green check.

#### verifier · step 3 green check (3c) · 2026-12-10
- Read: plan.md (step 3, D4–D6, D13, D14, "Must not change", "Sankar OKs", the 3a and 3b handoffs); spec.md FR-3; migration 9 `check_approval_terms`; commits cc38d2b, 843fa00, e0695c9, 8b54b3b, 69858f0; PR #16 run 48579419563 (head 2538ea2), db job 149268881372.
- Produced: nothing (read-only). At 04d3a36: lint 0; typecheck 0; `npm test` 122 passed; `test:hooks` 424 (new captures); build 0; `test:smoke` 6. `test:db` on fresh postgres:16: **551 passed**, migrations-twice line, `ok`/`##` lines byte-identical to `pass.txt`. Local e2e (`db reset --local`, migrations 1–9): **330 passed**, none flaky/retried/skipped; `leads-flag.spec.ts` 7/7; non-vacuity shown. Red reasons reproduced at e0695c9; characterization green at 843fa00 and HEAD. **D13:** CI db "551 passed" = `MIN_CHECKS`, CI lines byte-identical to `pass.txt`. Scope clean.
- State: PASS
- Assumptions / open issues:
  - [Certain] The race script's third check takes about 60 s (CI 59.46 s, local the same): session C's psql inherits fd 3 (its own FIFO, read-write), never sees EOF, and ends only at `timeout 60` (exit 124, ignored). "Every session ended" leans on the timeout. Not on AC-25's critical path.
  - [Certain] The database accepts price lines that net to zero (one line below tariff is enough; no net check), and spec FR-3's `{less | more}` doesn't define Σ = 0, so `commercialEffect()` prints "₹0 less … (0%)". No 04 screen can show it (price requests start in 05). The database also doesn't enforce FR-3's "every line shares a period".
  - [Likely] Step 3's code first runs in CI at the next push.
- Next: orchestrator.

#### orchestrator · step 3 done · 2026-12-10
- Ticked 3a–3c.
- **Race script (technical, pre-approved):** the tester fixes the fd-3 inheritance in `tests/approvals-race.sh` as a separate `test:` commit with step 4a, at least as strict (the "every session ended" check must fail if a session needs the timeout). Recorded under the standing technical pre-approval, so no Sankar gate.
- **Zero-net "Overall" copy (functional, Sankar's):** raised with Sankar. It doesn't block 04 (no 04 screen shows price requests). The copy and the one-period rule go to the designer and architect before 05; logged here and to carry into 05's intent.
- Next: tester — race-script fix, then 4a.

#### tester · race-script fix and step 4a · 2026-12-10
- Read: CLAUDE.md, product.md, architecture.md; plan.md (step 4, D4, D7–D9, the 3c verifier and "step 3 done" entries); spec.md AC-1/5/9 screens, AC-22, AC-23, AC-U1/U2/U4/U5/U8, UX §0, §2 A1–A4, §3; `tests/approvals-race.sh`; `approvals/data.ts`, `leads/data.ts`, `LeadDetail.tsx`, `AuthContext.tsx`, `Reverify.tsx`, `shared/ui.tsx`, `settings/data.ts` (read-only); `fixtures/postgrest.ts`.
- Produced:
  - d6818c1 `test:` race script: A, B and C launch with `3>&-`; C's exit code must be 0 (124 = timed out now fails), each session's process must be gone, the `pg_stat_activity` check stays. ok lines unchanged, so `pass.txt` is byte-identical. Postgres 16 Docker: `test:db` 551 passed in 4 s. Mutation (C's `3>&-` removed): "FAIL race: session C did not end on its own (exit 124 …)", 548 passed, 1 failed. Technical decision under the standing pre-approval.
  - d1c8e30 `test:` 4a: `approvals/status.test.tsx` (17), `leads/LeadFlag.test.tsx` (42), `leads/Extensions.test.tsx` (13), new helper `web/src/fixtures/signed-in.tsx`. Red: the three files fail with `Failed to resolve import "./status"` / `"./Extensions"` / `"./LeadFlag"`, and once LeadFlag exists the Won/Lost cases fail with `WonSheet is not exported` / `LostSheet is not exported`. The 122 existing unit tests pass, and `test:hooks` passes 424. Typecheck and lint are red for those reasons only. A throwaway scratch implementation of 4b's interfaces made all 72 green (3 runs; lint and typecheck 0; 194 unit tests), and 7 mutations were each caught.
- State: done
- Assumptions / open issues:
  - [Certain] The settings in LeadFlag tests are 3 / 25 / 5, not the defaults, so a literal 4, 30 or 3 fails. One case covers the defaults when the settings have no rows.
  - [Certain] Fields are found by the `Field` label's caption span plus its single control, because the hint inside `<label>` defeats `getByLabelText`'s exact match. This also checks AC-U1.
  - [Likely] **D8 timing for the builder:** awaiting `invalidateQueries` resolves before React commits the refetched data. Choosing the target straight away picks the old banner heading, which is then removed (focus falls to `body`). Choose it after the re-render, for example after a macrotask turn, or from the refetched lead data. The page cases catch this.
  - [Likely] `Extensions` sorts its rows newest first itself (the test passes them oldest first; spec §3). The A4 "Withdraw request" button is disabled under 3 trimmed characters, as in the Won sheet. The banner heading "Close or extend" is found by exact text with `tabindex="-1"`, so it need not be an `h*`.
  - [Uncertain] The no-hint Ask error checks only the text, not `role="alert"`, because step 4b wraps only hinted errors and AC-U5 lists S-ASK-ERROR as a whole. If the designer wants `role="alert"` there too, it's a one-line test addition.
- Next: verifier — confirm red for the stated reasons (and the race script's speed and strictness); then builder 4b.

#### builder · step 4b · 2026-12-10
- Read: CLAUDE.md, product.md, architecture.md; plan.md (step 4, D7–D9, Files table, "Must not change", the 3b/3c/4a entries); spec.md UX §0, §2 A1–A4, §3, "No longer needed", Answers to the designer, Copy alignment; `status.test.tsx`, `LeadFlag.test.tsx`, `Extensions.test.tsx`, `fixtures/signed-in.tsx`, `fixtures/postgrest.ts` (read-only); `LeadDetail.tsx`, `approvals/data.ts`, `leads/data.ts`, `shared/ui.tsx` (`Sheet`), `settings/data.ts` (`useAction`, `useSettings`), `shared/format.ts`, `leads-flag.spec.ts`.
- Produced: 9c61b60 `build:`. New `web/src/staff/approvals/status.tsx`, `web/src/staff/approvals/WithdrawSheet.tsx`, `web/src/staff/leads/LeadFlag.tsx`, `web/src/staff/leads/Extensions.tsx`; `web/src/staff/leads/LeadDetail.tsx` modified as 4b says.
  - Local loop: lint 0, typecheck 0, `npm test` 9 files / 194 passed, `test:hooks` 424 passed, build exit 0.
  - Local e2e (scratch worktree, `supabase db reset --local`, migrations 1–9): **330 passed**, 0 failed/flaky/skipped; `leads-flag` 7/7, `leads` 6/6, `landlord` 4/4, `sheets` 7/7, smoke 6/6; run scope ok. Stack stopped, worktree removed; main checkout's `supabase/.temp` untouched.
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] `grep -rn "Super-admin extensions arrive" web/src` prints one line: the tester's `OLD_SENTENCE` constant in `LeadFlag.test.tsx` (the absence check itself). No source file contains it. The 4c check should read `grep -rn … web/src --exclude='*.test.tsx'` or accept that one test line; not changed by me.
  - [Certain] `WithdrawSheet` has one optional prop beyond the plan's signature, `onDone?: () => void` (runs on success instead of `onClose`), so the caller can close and move focus (D8) as the plan's "the caller's `onDone`" describes. Step 5 can pass its `gone`/`returnFocus` handling the same way.
  - [Certain] D8: `useFocusAfterLeadAction` (exported from `LeadFlag.tsx`, used by `Extensions`) awaits the `APPROVAL_REFRESH` invalidations (`cancelRefetch: false`, so it joins `useAction`'s refetch), picks the target from the refetched `["leads", id]` cache (open and flagged → banner heading, else Extensions heading), then focuses it on a later macrotask (up to 20 turns) via `data-focus-target`. The banner heading is an `h2` with `tabIndex={-1}`, in the same tree position in every flagged state, so its node survives the state change.
  - [Likely] The first line ("{n} attempts without a reply." / "No reply for {n} days.") also leads S-L-FLAG-AFTER-EXTENSION's body (the 4a test waits for it there); the spec's table lists that row's body without it.
  - [Likely] An Ask refusal with a hint outside the four listed ones is shown as the generic "Couldn't send the request…" text plus the server message, like no hint.
- Next: verifier — 4c green check.

#### orchestrator · Sankar decision: zero-net "Overall" copy · 2026-12-10
- Sankar chose option A: when price lines net to exactly zero, the line reads **"Overall: same as tariff"**.
- Not built in 04: no 04 screen shows price requests, and spec FR-3 is frozen for this build. Carry into 05: the spec gets the Σ = 0 case, the tester adds an `effect.test.ts` case, and the builder updates `commercialEffect()`. The architect also decides in 05 whether the database enforces FR-3's "every line shares a period".

#### verifier · step 4 green check (4c) · 2026-12-10
- Read: plan.md (step 4, D7–D9, "Must not change", Files table, latest entries); spec.md UX §0, A1–A4, §3, FR-2 refusal codes, Copy alignment; commits d6818c1, d1c8e30, 9c61b60 (at 5826024).
- Produced: nothing (read-only). Lint 0; typecheck 0; `npm test` 194 passed (72 new); `test:hooks` 424; build 0; `test:smoke` 6. `test:db` on fresh postgres:16: **551 passed**, migrations-twice line, 5 s total, lines byte-identical to `pass.txt`, nothing left behind. Race fix at least as strict; the tester's mutation reproduced (exit 124 → FAIL). Local e2e: **330 passed**, none failed/flaky/retried/skipped; leads-flag, leads, landlord, sheets unedited and green. `grep "Super-admin extensions arrive" web/src`: only the tester's `OLD_SENTENCE` constant in `LeadFlag.test.tsx`; none in source. Red reasons confirmed; scope clean.
- State: PASS (fix attempts 0)
- Assumptions / open issues: [Certain] S-L-FLAG-AFTER-EXTENSION starts with the first line ("{n} attempts without a reply." / "No reply for {n} days."), which spec A1's row (spec.md line 1003) leaves out; the 4a test requires it (LeadFlag.test.tsx:158–163). Copy decision for Sankar. [Certain] `WithdrawSheet` `onDone` accepted (Deviations). [Certain] Unknown-hint ask refusals go to the generic text, as A3's "anything else" says. [Likely] Future grep checks should exclude `*.test.tsx`.
- Next: orchestrator.

#### orchestrator · step 4 done · 2026-12-10
- Ticked 4c; recorded the `onDone` deviation. The AFTER-EXTENSION copy question is with Sankar; it doesn't block step 5 (step 6's e2e doesn't check that state's copy). Once he answers, either the designer amends A1 (keep) or the tester changes that case equally strictly and the builder drops `{firstLine}` from that branch (follow the spec).
- Next: tester — 5a.

#### orchestrator · Sankar decision: AFTER-EXTENSION banner copy · 2026-12-10
- Sankar chose **A, follow the spec**: S-L-FLAG-AFTER-EXTENSION shows only "The extension until {end date} has ended and there's still no reply. Close it as lost, or ask for more time again." (spec A1, line 1003), with no first line.
- Order: after 5a, the tester changes that `LeadFlag.test.tsx` case equally strictly (waits on the spec text and asserts the first line is absent), as a `test:` commit citing this decision; then the builder drops `{firstLine}` from that branch of `LeadFlag.tsx` together with 5b. The 5c verifier checks it.

#### tester · step 5a · 2026-12-10
- Read: CLAUDE.md, product.md, architecture.md; plan.md (step 5 5a/5b/5c, D4, D8, D9, D14, Deviations incl. `WithdrawSheet` `onDone`, the 4a–4c entries and both Sankar copy decisions); spec.md AC-6/7/8, AC-13, AC-18, AC-20, AC-21, AC-24, AC-U1–U10, UX §0, §4 C1–C4, §5 H1–H3, §6, Test strategy (AC → test map, characterization 4 and 5); `Home.tsx`, `Layout.tsx`, `main.tsx`, `approvals/{data,effect,status,WithdrawSheet}.ts(x)`, `shared/ui.tsx`, `Reverify.tsx`, `AuthContext.tsx`, `settings/data.ts` (`useAction`), `leads/data.ts`; `fixtures/{signed-in.tsx,postgrest.ts}`, `LeadFlag.test.tsx`, `effect.test.ts`, `data.test.ts`.
- Produced:
  - 7a1f138 `test:` characterization (green today): `web/src/staff/pages/Home.test.tsx` (5: "Your leads" labels, order and own counts for staff and super admin; exactly one `<p>` per speed-spec label with a numeric previous sibling; the five Coming cards; landlord sees only Coming and reads nothing) and `web/src/staff/Layout.test.tsx` (3: staff and landlord nav exact with hrefs, no approval reads; header name, role, Sign out). Non-vacuity: 8 scratch mutations of today's Home/Layout, each caught (listed in the commit body).
  - 7adb740 `test:` red: `web/src/staff/approvals/CommercialEffect.test.tsx` (17), `web/src/staff/approvals/ApprovalsPage.test.tsx` (50), `Home.test.tsx` (+14), `Layout.test.tsx` (+3).
- Red evidence: `npm test` 4 files failed | 9 passed; 17 failed | 202 passed (the two new files fail at import: `Failed to resolve import "./ApprovalsPage"` / `"./CommercialEffect"`). Home: `expected [ 'Your leads', …(1) ] to deeply equal [ 'Your leads', 'Approvals', …(2) ]`, `expected one h2 "Approvals"` / `"My requests"`, `found 0`. Layout: `Unable to find role="link" and name "Approvals, 3 waiting"` / `"Approvals"`. Typecheck: TS2307 for those two modules only. Lint 0. `test:hooks` 424/424.
- Achievability: a plain scratch implementation of 5b's interfaces (never committed) made all 286 unit tests green, 3 runs; lint 0, `tsc -b` 0; 20 mutations of it each caught. Worktree removed.
- State: done
- Assumptions / open issues:
  - [Certain] **For the builder, what the tests pin:** cards are a `Card` (`<section>`) with an `h2` naming the type; the action group's `aria-labelledby` equals that `h2`'s `id`; the "Show" filter is `Field label="Show"` around `Pills`; the decision reason is a `Textarea` inside `Field` (caption span first, hint after). The D8 tests press the card's button after focusing it (as a browser click does), so the opener is the card's Approve/Reject/Withdraw and `returnFocus` runs once the card is hidden. `WithdrawSheet` has no `returnFocus`, so from a card the focus move has to happen in `onDone` (after the commit, for example on the next macrotask), or `WithdrawSheet` gains an optional `returnFocus` passed to its `Sheet`.
  - [Certain] The fake's RPCs leave the tables unchanged unless a case says so, so a card that leaves after a decision, ALREADY-DECIDED/ALREADY-CLOSED Close or a withdraw is hidden by the page's own `gone` set (D8), not by a refetch. After S-DEC-SELF's Close the card stays.
  - [Certain] STALE-CODE: the `FreshCtx` spy is called twice (once by `useAction`'s `fresh: true` with no argument, then exactly once with `{ force: true }`), and `decide_approval` is called twice.
  - [Likely] "Waiting ({n})" counts every waiting card shown, the viewer's own included (C1 doesn't define it; the test with 3 others' cards and the empty case agree with either reading, but the EMPTY-WAITING case pins "Waiting (0)").
  - [Likely] The approve toast's {lead title} is tested with an empty company ("Approved. E2E Queue Contact 1 isn't flagged until …"), so it doesn't pin whether the title includes " · {company}". The card heading must contain contact, company and ref.
  - [Likely] AC-U7: the date asked for ("More time until …") is also in a `<time>` (dateTime starting with `extend_until`), as well as the sent date-time; the plan's 5b text didn't say this for the date.
  - [Likely] H2 rows: `{date}` is `fmtDate(decided_at)`; Decided rows use `fmtDateTime(decided_at)` and `fmtDate(requested_at)`.
  - [Uncertain] Phone layout (S-Q-PHONE, H2 badge on its own line, C4 label above value) isn't unit-testable in jsdom; it is left to step 6's phone `describe` (AC-U9), C4 excepted (trim e).
  - Not in 5a: the AFTER-EXTENSION `LeadFlag.test.tsx` change from Sankar's decision (236f45f) is the next tester item, before 5b.
- Next: tester — the AFTER-EXTENSION `LeadFlag.test.tsx` change (236f45f); then builder — 5b. The verifier confirms the red reasons at 5c.

#### tester · AFTER-EXTENSION copy (Sankar decision, 236f45f) · 2026-12-10
- Produced: `test:` commit "04 AFTER-EXTENSION banner follows spec A1". `LeadFlag.test.tsx`'s S-L-FLAG-AFTER-EXTENSION case now waits on spec A1's text (line 1003). The banner body, without the heading and buttons, must equal that text exactly, and the banner contains neither "attempts without a reply" nor "No reply for". The settings are proved through the Ask sheet's "Up to 25 days from today (latest …)." because the body no longer has settings-driven text.
- Red: `expected 'No reply for 12 days. The extension u…' to be 'The extension until 30 Nov 2026 has e…'`; `npm test` 18 failed | 201 passed. A scratch check, never committed, showed that dropping `{firstLine}` from that branch of `LeadFlag.tsx` turns `src/staff/leads` green (77).
- State: done. The coordinator accepted "Waiting (n)" counting own cards and the `<time>` for the asked date as readings of the spec; 5c checks them.
- Next: builder — 5b, including dropping `{firstLine}` from the AFTER-EXTENSION branch.

#### builder · step 5b · 2026-12-11
- Read: CLAUDE.md, product.md, architecture.md; plan.md (step 5, D4, D5, D8, D9, D14, Deviations, the 4b–5a entries and both Sankar copy decisions); spec.md UX §0, §1, §4 C1–C4, §5 H1–H3, §6, AC-U1–U10; `CommercialEffect.test.tsx`, `ApprovalsPage.test.tsx`, `Home.test.tsx`, `Layout.test.tsx`, `LeadFlag.test.tsx`, `fixtures/{signed-in.tsx,postgrest.ts}` (read-only); `approvals/{data,effect,status,WithdrawSheet}.ts(x)`, `shared/ui.tsx`, `shared/format.ts`, `settings/data.ts` (`useAction`), `leads/{data.ts,LeadFlag.tsx,Extensions.tsx}`, `Home.tsx`, `Layout.tsx`, `main.tsx`.
- Produced: d47efb3 `build:`. New `web/src/staff/approvals/CommercialEffect.tsx` (picked up from the interrupted session, checked against the plan and its test) and `web/src/staff/approvals/ApprovalsPage.tsx`; modified `web/src/staff/pages/Home.tsx`, `web/src/staff/Layout.tsx`, `web/src/main.tsx`, and `web/src/staff/leads/LeadFlag.tsx` (`{firstLine}` dropped from the AFTER-EXTENSION branch only; `firstLine` is still used by the other branches).
  - Local loop: lint 0, typecheck 0, `npm test` 13 files / **286 passed** (3 runs), `test:hooks` 424 passed, build exit 0, `test:smoke` 6 passed. No DB change, so `test:db` and local e2e were not run (5c).
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] Withdraw focus from a card goes through a page effect after the commit, not `returnFocus` (Deviations).
  - [Certain] `useDecide` takes no `done`, so the C3 success toasts are raised in the decision sheet's `onDone` with `useToast`. Approve on a non-extension type (not reachable in 04) toasts "Approved.".
  - [Certain] The role checks render `PageTitle` "Approvals" above the refusal `Empty`; queue and history hooks are called with `enabled = me.isSuper` before them, and `usePeople` is only called on the super admin's queue, so staff and landlords read nothing.
  - [Likely] Toast lead title = contact name, else company, else ref (as `leadTitle()`); card headings show "contact · company" plus the ref.
  - [Likely] "Waiting ({n})" counts every waiting card shown, own ones included (the coordinator's reading at 5a).
  - [Uncertain] S-Q-PHONE, the H2 phone row and the C4 phone layout are Tailwind classes only, unverified until step 6's phone `describe`.
- Next: verifier — 5c green check.

#### verifier · step 5 green check (5c) · 2026-12-11
- Read: plan.md (step 5, D8, D9, D14, Deviations, "Must not change", the 5a, AFTER-EXTENSION and 5b entries); spec.md AC-U1–U10, UX §4 C1–C4, §5 H1–H3, §6; commits 7a1f138, 7adb740, 281de65, d47efb3, 71b5b34, d750699.
- Produced: nothing (read-only; this entry recorded by the orchestrator from the verifier's report). Red at 281de65 (scratch worktree, removed): 18 failed | 201 passed. Failures are the import errors for ./ApprovalsPage and ./CommercialEffect, Home's missing "Approvals"/"My requests" h2 and order, Layout's missing "Approvals, 3 waiting"/"Approvals" link, and the AFTER-EXTENSION copy mismatch. All as stated. Green at d750699: lint 0; typecheck 0; `npm test` 286 passed; `test:hooks` 424; build 0; `test:smoke` 6. `test:db` on fresh postgres:16: **551 passed**, migrations-twice line. Local e2e (`db reset --local`, 9 migrations): **330 passed** in 3.2 min, none failed/flaky/retried/skipped; sheets 7/7, leads-flag 7/7, leads, landlord, team, prices, session and sign-in unedited and green. Stack stopped, worktree removed. Scope clean: d47efb3 touches only the five 5b files plus LeadFlag.tsx (one line, authorised by the AFTER-EXTENSION decision); no test path; the "Must not change" commands print the expected output.
- State: PASS (fix attempts 0)
- Assumptions / open issues: [Certain] The Withdraw-from-card focus goes through `onDone` plus a page effect, not `returnFocus`; same target as D8; acceptable (already in Deviations). [Certain] C3 toasts are raised in the sheet via `useToast` with no double toast; the NOPERM screens show PageTitle "Approvals" with no reads (AC-U7, AC-U10); the asked date is in `<time>` (AC-U7). All acceptable. [Uncertain] "Waiting ({n})" counts own cards, so it can differ from the nav pill and Home tile, which exclude them; C1 is silent, and the designer may confirm. [Uncertain] S-Q-PHONE, the H2 phone row and C4's phone layout are unverified until step 6.
- Next: orchestrator.

#### orchestrator · step 5 done · 2026-12-11
- Ticked 5c; marked the 5b focus deviation accepted. "Waiting ({n})" counting own cards stays as the 5a reading (a technical UX reading, no functional change); raised with the reviewer at Stage 5 if it matters. Pushed the branch (no waiting).
- Next: tester — 6a.

#### orchestrator · Sankar decision: "Waiting ({n})" count · 2026-12-11
- Sankar chose **keep it as built**: the `/approvals` filter "Waiting ({n})" counts every waiting card shown, the viewer's own included. The nav pill and Home tile still exclude own requests (§6, H1). Not a review finding; no change.

#### tester · step 6a · 2026-12-11
- Read: CLAUDE.md, product.md, architecture.md; plan.md (step 6 incl. F1, D8, D10, D11, E6, Risks R4, Deviations, the 3a–5c entries and Sankar's decisions); spec.md AC-1 to AC-25, AC-U1 to AC-U10, UX §0–§6, Copy alignment, Test strategy (AC → test map, "Detail: e2e journeys", Fixtures); migration 9's functions and messages; `ApprovalsPage.tsx`, `LeadFlag.tsx`, `Extensions.tsx`, `WithdrawSheet.tsx`, `status.tsx`, `data.ts`, `Home.tsx`, `Layout.tsx`, `Reverify.tsx`, `shared/{ui,format,supabase}.ts(x)` (read-only); the e2e config, helpers, fixtures, `leads-flag`/`sheets`/`team`/`landlord` specs and `smoke.spec.ts`.
- Produced: a00a3a5 `test:` — new `web/e2e/helpers/approvals.ts`, `web/e2e/specs/approvals.spec.ts` (17 tests), `web/e2e/specs/approvals-access.spec.ts` (7 tests); `web/e2e/smoke/smoke.spec.ts` test "3b" appended (E6, no line removed). Only spec copy and roles; no builder test ids.
  - **Green on HEAD** (scratch worktree, `supabase db reset --local`, 9 migrations): full local e2e **355 passed in 5.0 min** (330 in 3.2 min before), 0 failed/flaky/skipped, run scope ok; the new specs alone passed 3 more times (1.7–2.0 min); smoke 7 passed; lint 0, typecheck 0, `test:hooks` 424.
  - **F1 / TOTP:** full run **4 codes, 4 waits, 69.8 s** (4.1 + 21.7 + 18.2 + 25.8; a repeat run: 4 codes, 3 waits, 67.6 s), within the budget (1 per viewport journey, 1 keyboard, 1 already decided). Each code is recorded as a `totp` annotation in `results.json`.
  - **Red on the step-3 head** (5e1e449): 8 failed, 12 did not run (serial followers), 15 passed. Reasons: super nav `toHaveCount` expected 6, received 5; `/approvals` has no `h1` "Approvals" (staff and landlord); the S-L-FLAG line and the "Ask for more time" button are missing (journeys, withdraw, own request, keyboard ask). Green there by design: staff decide refused, landlord REST `[]`, landlord ask refused (red proved in step 2), landlord "Lead not found", smoke 3b.
  - Stack stopped, both worktrees removed; main checkout's `supabase/.temp` untouched. No app defect found, so nothing for 6b.
- State: done
- Assumptions / open issues:
  - [Certain] F1 design: the super page's clock moves +11 min before a describe's first decision, so "Confirm it's you" opens for certain; later decisions run in a new context built from that context's fresh storage on the real clock. "Already decided" sits in the keyboard describe (serial) so page B decides with the keyboard reject's fresh session and only page A enters a code. The two pages are two contexts sharing one sign-in, not two tabs of one context (deterministic either way; one code fewer).
  - [Certain] AC-U9 says "every button is at least 44 px", but the approved test row checks Approve and Reject only; the tests check the card's Approve/Reject and the sheet's Reject/Cancel. Banner "Ask for more time"/"Ask again"/"Withdraw request" (`h-9`, 36 px), the Extensions "Withdraw" (`h-8`), Pills and Home "Try again" (`h-9`) are under 44 px. Not tested; for the reviewer/designer at Stage 5.
  - [Likely] Dates use today in India; a run that crosses IST midnight mid-journey would fail on "Waiting since today" and the sent date (as with other date-based specs).
  - [Likely] Dev nightly: `{deciders}` reads the real super admins' names from `staff_users` at run time (never stored in a fixture).
- Next: verifier — 6c (red on the step-3 worktree, green on HEAD, local e2e duration and the TOTP count).

#### verifier · step 6 red and green (6c) · 2026-12-11
- Read: plan.md (step 6 incl. F1, D10, D11, E6, R4/6d, "Must not change", the 5c, Sankar "Waiting (n)" and 6a entries); spec.md AC-8, AC-U9, the AC-8 and U9 test rows, "Detail: e2e journeys"; commits a00a3a5, 3954803, b0e685a; step-3 head 5e1e449 (its code is identical to 69858f0; the next code commit is 9c61b60).
- Produced: nothing (read-only; this entry recorded by the orchestrator from the verifier's report).
  - Red (scratch worktree at 5e1e449 plus a00a3a5's four files, `db reset --local`, 9 migrations): 6a's specs **8 failed, 12 did not run, 15 passed**, as the tester stated; 24 e2e cases (17 + 7). Reasons: super nav expected 6 links, received 5; staff and landlord `/approvals` have no `h1` "Approvals"; S-L-FLAG line missing (both journeys); S-L-WAITING missing (withdraw); "Ask for more time" missing (own request, keyboard ask). Green there by design: staff decide refused, landlord REST `[]`, landlord ask refused, landlord "Lead not found", smoke 3b.
  - Green at b0e685a: full local e2e **355 passed in 5:12**, 0 failed/flaky/retried/skipped. **TOTP: 4 codes, 4 waits, 81.5 s**, exactly F1's budget. Lint 0; typecheck 0; `npm test` 286; `test:hooks` 424; build 0; `test:smoke` 7 (incl. 3b). `test:db` on fresh postgres:16: **551 passed**, migrations-twice line.
  - Scope: a00a3a5 touches only the four 6a files (smoke.spec.ts +10, no removed lines); no source. "Must not change" commands print the expected output.
- State: PASS (fix attempts 0). 6b not needed. 6d not triggered locally (5:12 < 8:00); 7b's CI check still decides.
- Assumptions / open issues:
  - [Certain] "Already decided" uses two browser contexts from one saved sign-in, inside the keyboard serial group; matches spec AC-8's row and F1; fails loudly if the keyboard reject fails. Accepted.
  - [Certain] AC-U9 "every button ≥ 44 px": banner Ask/Ask again/Withdraw request (36 px), Extensions Withdraw (32 px), the filter pills and Home "Try again" (36 px) are untested and under 44 px. For designer/planner at Stage 5.
  - [Likely] A run crossing IST midnight mid-journey would fail on today's date (low exposure). For the reviewer.
  - [Uncertain] The two contexts share one refresh token; a rotation clash is possible in CI; not seen locally.
- Next: orchestrator.

#### orchestrator · step 6 done · 2026-12-11
- Ticked 6a, 6c; 6b not needed (no defect). Pushed; this run is CP1 (7a), watched to the end.

#### orchestrator · CP1 (7a) · 2026-12-11
- PR #16 had stopped running checks: it conflicted with `main` (one line, CLAUDE.md's `test:db` floor: 04 raised it to 551, `main`'s 00b close-out reworded it). Merged `origin/main` into the branch (125a63d): `main`'s wording with 04's floor 551. Nothing pushed to `main`.
- The step-6 push and CP1 are the same run, because the conflict blocked the earlier one: run 48705901636 at 125a63d, **every job green**, `all-green` green; 03:27:19 → 03:35:27 UTC = **8:08** (e2e job 7:40). Under the 10:00 target, so 6d not needed.
- Next: verifier — 7b.

#### verifier · step 7b evidence · 2026-12-11
- Read: plan.md (step 7, Proof of done, "Must not change", D12, 6d, the 6a/6c/CP1 entries); spec.md AC-1–AC-25, AC-U1–U10, E1–E6; CP1 run 48705901636 (PR #16, head 125a63d, tested as merge ref f1b4c93, same tree); jobs web 149716945394, db 149716945423, e2e 149716945376, all-green 149720222982; artifacts; merge commit 125a63d.
- Produced: nothing (read-only; recorded by the orchestrator from the verifier's report). CP1 every job green: lint 0; typecheck and build ok; unit 286; hooks 424; db **551 passed** (= MIN_CHECKS), migrations-twice line; e2e 355 in 5.1 min incl. smoke 7; 0 unexpected, flaky, skipped or retried. Every AC-1–25 and AC-U1–U10 has a passing test in CP1 (table in the PR #16 body). AC-25 provisional 8:08 ≤ 10:00; 6d not triggered. "Must not change" commands as expected. Removed lines in existing test files: E1 in `rls.sql`; `db-junit.test.mjs` E3's 1:1 renumbering (129 assertion lines before and after). Merge 125a63d brought only main's 4 docs files; CLAUDE.md line 16 is main's wording with ≥ 551.
- State: PASS
- Assumptions / open issues: [Certain] 7b's wording "except E1's two lines" should read E1–E4. [Certain] AC-U9 buttons under 44 px (banner Ask / Ask again / Withdraw request 36 px, Extensions Withdraw 32 px, filter pills, Home "Try again" 36 px) untested; for Stage 5. [Uncertain] AC-16 dev speed rows and AC-25 final median open until 8b and CP2.
- Next: orchestrator.

#### orchestrator · Stage 4 · 2026-12-11
- AC table put in the PR #16 body (title now "04 approvals queue", still draft). Reported to Sankar. Stage 4 is a test gate (pre-approved), so the reviewer starts Stage 5 now.
- Next: reviewer — Stage 5 (7c).

#### architect · Stage 5 FR-1 amendment · 2026-12-11
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md header (schema lock: 04); plan.md (Migrations, step 2, Risks R2, Deviations, the 6a–Stage 4 entries); spec.md (T1–T7, AC-1–AC-14, FR-1, NFR, API / interfaces, Test strategy DB rows and race detail, Proposed architecture changes, Risks); `supabase/migrations/20261210000009_approval_requests.sql`, migrations 1, 3 and 4 (`is_working_day`, `add_working_days`, `lead_note`, `mark_lead_won`, `close_lead_lost`); `tests/approvals.sql`, `tests/approvals-race.sh`, `tests/run.sh`, `tests/reset.sh`; `web/src` use of `working_days_between` (none) and the decide/withdraw sheets' hint sets.
- Produced: spec.md amended (header note; T8 lock order; T9 `working_days_between`; AC-8, AC-10, AC-13 clauses; FR-1 block, now byte-identical to the proven text; FR-1 "Stage 5 amendment proof"; NFR concurrency; data model; API refusal table and the 05 notes for N8 and the lock order; Test strategy "Stage 5 amendment: checks to add"; Proposed architecture changes 2, 6, 7; Risks N6). plan.md Deviations entry and this log. Commit `arch: 04 Stage 5 FR-1 amendment (N4 lock order, N5 working_days_between cap)`.
  - Proof on `postgres:16` from a scratch copy with the amended block: `tests/run.sh` exit 0, 551 ok, migrations-twice line. New behaviour proved and the old text shown failing: closed lead with a waiting request (approve and reject refused with `approval_already_closed`; old: `lead_closed` and reject accepted); decide waits on a `for no key update` lead lock (old: does not wait); decide/won both orders correct; 5 waves × 150 leads × 4 random-order sessions, no deadlock; 100-year `working_days_between` equals the 3,660-day count, 18 ms for year 1–9999 (old 15.6 s), `prosecdef` false; staff still read the working-day columns through `approval_overview`.
- State: done
- Assumptions / open issues:
  - [Certain] The migration file is not edited here; the builder copies the new FR-1 block (byte check in Migrations).
  - [Certain] No copy change: the new decide refusal reuses AC-8's designer text; `lead_closed` remains for asking only. No web change needed (`approval_already_closed` is already final in the decision sheet).
  - [Likely] N4 as reported could not actually record a decision after a committed won/lost (the won/lost trigger must wait for the request's row lock), so the old outcome was already serial; the fix makes the order explicit and closes the "lead closed, request still waiting" gap, which is what turns the new checks red today.
  - [Likely] Hosted `authenticated` has an 8 s statement timeout, which already bounded N5's cost per call on hosted projects; the cap makes it bounded everywhere.
  - [Uncertain] The new DB check count; `MIN_CHECKS`, the captures and the CLAUDE.md/verifier floor text rise with it (orchestrator, as at 3a).
- Next: tester — write the red checks in spec Test strategy "Stage 5 amendment: checks to add" (`approvals.sql` §8/§10 and §13, `approvals-race.sh`); verifier red check; builder — copy the amended FR-1 block into `supabase/migrations/20261210000009_approval_requests.sql` (copy, not retype; nothing else); verifier green check and byte check; then CP2.

#### reviewer · Stage 5 review · 2026-12-11
- Read: CLAUDE.md, product.md, architecture.md, REVIEW.md; spec.md (FR-1–FR-5, AC-1–AC-25, AC-U1–AC-U10, Test strategy, Fixtures), plan.md; `git diff origin/main...HEAD` (51 files), every commit's prefix vs files, migration 9 vs the FR-1 block (byte-identical); PR #16 checks at 125a63d (all green).
- Produced: nothing (read-only; recorded by the orchestrator) · 1 Important, 8 Nit
- State: FAIL
- Assumptions / open issues:
  - [Certain] FR-1 security pass clean: restrictive aal2 + InitPlan policies, security_invoker views, SELECT-only for authenticated, nothing for anon/service_role, all 18 functions revoked/granted, require()/is_super()/mfa_fresh(10)/self-block/landlord exclusion, pb.reason audit, append-only guard, idempotent single transaction, row-lock first-decision-wins.
  - [Certain] I1 (Important): AC-U9 "every button ≥ 44 px" not met: LeadFlag.tsx:75/85/91/97 (h-9), Extensions.tsx:26/64 (h-8), /approvals filter Pills (ui.tsx:293), Home.tsx:109/157 (h-9), Sheet × (ui.tsx:235, ~36 px).
  - Nits: N1 IST-midnight e2e date flake; N2 shared refresh token in "already decided" (spec-approved; fails red); N3 `friendly()` can replace a coded refusal whose embedded reason says "permission denied"; N4 decide vs won/lost lock order; N5 `working_days_between` uncapped and callable by aal1/landlord; N6 reasons in refusal messages reach the Postgres log; N7 WithdrawSheet copy extension-only (05); N8 `void_approval` relies on no grant (05 note).
- Next: orchestrator.

#### orchestrator · Stage 5 triage · 2026-12-11
- Fix now (technical, pre-approved; told Sankar): **I1** per AC-U9 as written (phone `h-11`, desktop unchanged; Pills and the Sheet × in `ui.tsx` are an accepted deviation of the "Sheet only" rule); **N3** (builder: skip `friendly()` when `error.hint` is set); **N4, N5** in FR-1 (architect amended 2cda7cc; migration not yet on any hosted project). Record only: N1, N2 (known test-timing/flake risks, fail red never green), N6 and `add_working_days` (known-debt lines for 8c), N7 and N8 (notes for 05).
- Order: tester (red: DB checks per the spec's "Stage 5 amendment: checks to add", N3 unit test, AC-U9 phone check over every button on the listed surfaces, floors) → builder (copy FR-1 block; I1; N3) → verifier (local loop, byte check) → CP2.
- Next: tester.

#### tester · Stage 5 red tests (N4, N5, N3, I1) · 2026-12-11
- Read: CLAUDE.md, product.md, architecture.md; plan.md (the reviewer Stage 5 review, architect Stage 5 FR-1 amendment and orchestrator Stage 5 triage entries); spec.md (header note, T8, T9, FR-1 incl. "Stage 5 amendment proof", AC-8, AC-10, AC-13, AC-U9, Test strategy "Stage 5 amendment: checks to add", "Detail: e2e journeys"); migration 9 vs the architect's proven copy (`decide_approval`, `working_days_between`); `tests/approvals.sql`, `tests/approvals-race.sh`, `tests/run.sh`, `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs` and the run-sh fixtures; `web/src/shared/{supabase,ui}.ts(x)` and `supabase.test.ts`; `LeadFlag.tsx`, `Extensions.tsx`, `ApprovalsPage.tsx`, `WithdrawSheet.tsx`, `Home.tsx` (read-only); `approvals.spec.ts` and `helpers/approvals.ts`.
- Produced:
  - 4d04519 `test:` DB (N4, N5), exactly the spec's list: `approvals.sql` §8 decide on a closed lead (approve and reject, won and lost, `approval_already_closed`; 3 setup lines incl. 3 waiting requests for the races), §13 cap (3,660 days), `prosecdef` false, year 1–9999 within a 2 s `statement_timeout`, staff read `waiting_working_days`/`decision_working_days` through `approval_overview` (green guards); `approvals-race.sh` decide-then-won and won-then-decide with no deadlock (green guards) and "decide waits for the lead row lock". **MIN_CHECKS 551 → 569** (+12 SQL, +6 race); `pass.txt` re-captured (twice byte-identical; only the 18 new `ok` lines differ), `short.txt` = pass minus the same line (568), derived counts 550 → 568.
  - f452fca `test:` unit (N3): three `approval_already_decided` refusals whose reason contains "permission denied", "JWT expired" or "Failed to fetch" keep the database text; a hint-less "permission denied …" still maps to "You don't have access to do that.".
  - 2e7ca7d `test:` e2e (I1 / AC-U9): `expectAllTouchTargets` over every visible button/pill/radio/tab/switch, phone journey only: every banner state reached (S-L-FLAG, S-L-WAITING ×2, S-L-FLAG-AFTER-REJECT), the ask sheet (twice), the withdraw sheet (opened from the banner, left with "Keep it"), the Extensions card (Withdraw), `/approvals` (pills and cards), the Reject and Approve sheets with ×, "Confirm it's you"; new describe "phone error states" (approval_overview → 500 via `page.route`): "Try again" on both Home cards, `/approvals` and the Extensions card. No assertion removed.
  - **Red** (fresh postgres:16; local stack `db reset --local`):
    - `tests/run.sh` exit 3, 444 ok, first failure: `FAIL: AC-8 (T8): approving a waiting request on a won lead is refused as closed (approval_already_closed) (message: This lead was closed, so it can't be extended.; want: This request closed because the lead was won. Nothing was changed.; hint: lead_closed; want: approval_already_closed; …)`. With `ON_ERROR_STOP` off, every new red: approve won/lost (`lead_closed`), reject won/lost `FAIL (should have been refused)`, the cap, `prosecdef`, "canceling statement due to statement timeout", and the race script `ERROR:  FAIL race: decide never waited on the lead row lock`. Green by design: 3 setup lines, 2 staff view reads, race orders (1) and (2).
    - `npm test`: 3 failed | 287 passed; received "You don't have access to do that.", "Your session expired. Please sign in again.", "No connection. Check your internet and try again." instead of the database text.
    - e2e phone (11 cases): 2 failed, 5 did not run, 4 passed: `the Ask for more time sheet: "Close" is at least 44 px tall … Received: 36`; `/approvals (load error): "Waiting (0)" is at least 44 px tall … Received: 36`.
  - **Green (achievability, scratch worktree only, removed):** architect's proven migration copy → `run.sh` exit 0, **569 ok** ×3, `test:db` "569 passed, 0 failed"; `rpc()` passing `error.message` unchanged when `error.hint` is set → `npm test` 290 passed; Sheet × `inline-flex items-center justify-center size-11 md:size-9` and Pills `h-11 md:h-9` → the 11 phone cases pass, **full local e2e 356 passed in 5.3 min**. Lint 0, typecheck 0, `test:hooks` 424.
- State: done
- Assumptions / open issues:
  - [Certain] **New DB floor N = 569.** CLAUDE.md's `test:db` line and the verifier floor text follow (orchestrator).
  - [Certain] **I1 is narrower than reported:** only the shared Sheet × (36 px) and `Pills` (36 px) are under 44 px. The LeadFlag (`h-9`), Extensions (`h-8`) and Home "Try again" (`h-9`) buttons already render 44 px at every size, because `Button`'s own `h-11` wins (Tailwind emits `.h-11` after `.h-8`/`.h-9`), so those classes are dead. The builder needs to change only `ui.tsx` (Sheet ×, Pills). Adding `h-11 md:h-9` to the LeadFlag/Extensions/Home buttons would shrink them to 36 px on desktop, which they aren't today. Not needed for AC-U9; removing the dead classes is optional tidy-up.
  - [Certain] The race checks set up their own three waiting requests in `approvals.sql` §8 (found by reason), so `approvals-race.sh` still needs only `approvals.sql` to have run. On red, `run.sh` stops in `approvals.sql`, so the race red shows only when `approvals.sql` runs with `ON_ERROR_STOP` off (as above) or after the builder's copy.
  - [Likely] "Confirm it's you" is included as one of AC-U9's "decision sheets"; its buttons are `Button` (44 px), so only the shared × fix applies.
  - [Likely] The spec's AC → test map rows for AC-U9 and AC-19 (N3) still name the 6a tests only; a one-line update is the tester's at the next spec touch, or the orchestrator's PR table can cite these commits.
- Next: verifier — confirm red for the expected reasons (DB on postgres:16, `npm test`, the e2e phone describes on the local stack), then builder — copy the amended FR-1 block; `rpc()` hint skip; Sheet × and Pills in `ui.tsx`.

#### orchestrator · Stage 5 floor raise · 2026-12-11
- Tester's Stage 5 red tests in (4d04519, f452fca, 2e7ca7d; handoff 5d2e17f). New DB floor **569**: CLAUDE.md line 16 and `.claude/agents/sdlc-verifier.md` line 25 raised 551 → 569 (same edit Sankar approved at step 3a; told him).
- I1 narrowed by the tester's finding: the LeadFlag, Extensions and Home buttons already render 44 px (Button's `h-11` wins over the dead `h-8`/`h-9`), so the builder changes only the Sheet × and `Pills` in `ui.tsx` (accepted deviation from "Sheet only"). Builder must not add `md:h-9` to those buttons.
- Next: builder — copy the amended FR-1 block; ui.tsx × and Pills; N3 in `rpc()`.

#### builder · Stage 5 fixes (N4, N5, I1, N3) · 2026-12-11
- Read: CLAUDE.md, product.md, architecture.md; plan.md (Migrations and its byte check, Deviations, the architect Stage 5 FR-1 amendment, reviewer Stage 5, orchestrator triage, tester Stage 5 and floor-raise entries); spec.md FR-1 (via the plan's awk extraction); `web/src/shared/ui.tsx`, `web/src/shared/supabase.ts`.
- Produced:
  - 3387e1e `build:` migration 9 replaced with the amended FR-1 block, extracted with the plan's awk command (not retyped). The diff against the old file was only `working_days_between` (cap, not security definer) and `decide_approval` (lead lock first, `approval_already_closed`). Byte check prints nothing.
  - 6f59604 `build:` `ui.tsx`: Sheet × `inline-flex items-center justify-center size-11 md:size-9`; `Pills` `h-11 md:h-9` (Deviations entry). `supabase.ts` `rpc()`: `error.hint ? error.message : friendly(error.message)`; `friendly()` unchanged.
  - Local loop: lint 0; typecheck 0; `npm test` 290 passed; `test:hooks` 424; build 0. `test:db` on fresh postgres:16: **569 passed**, 0 failed, "every migration ran a second time without error"; container stopped.
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] No test path edited; LeadFlag, Extensions and Home buttons untouched (their dead `h-8`/`h-9` classes left in place).
  - [Likely] The AC-U9 phone e2e cases pass with these exact classes (the tester's scratch run used the same ones); not run here, no local e2e or `test:smoke` in this pass.
- Next: verifier — local loop, byte check, local e2e for the phone describes; then CP2.

#### verifier · Stage 5 fixes · 2026-12-11
- Read: CLAUDE.md, product.md, architecture.md; plan.md (reviewer Stage 5, triage, architect FR-1 amendment 2cda7cc, tester Stage 5, floor raise 51f6049, builder Stage 5); commits 4d04519, f452fca, 2e7ca7d, 5d2e17f, 51f6049, 3387e1e, 6f59604, 62307de.
- Produced: nothing (read-only; recorded by the orchestrator).
  - Red at 51f6049: `tests/run.sh` exit 3, 444 ok, first FAIL AC-8 (T8) `lead_closed` vs `approval_already_closed`; with ON_ERROR_STOP off, approve/reject won/lost, cap, prosecdef, statement timeout and race "decide never waited on the lead row lock" all red; vitest 3 failed / 287 (N3); e2e phone 2 failed (Close 36, "Waiting (0)" 36).
  - Green at 62307de: lint 0; typecheck 0; npm test 290; test:hooks 424; build 0; test:smoke 7; test:db (fresh postgres:16) **569 passed**, migrations-twice line; byte check prints nothing. Local e2e **356 passed in 5.2 min**, 0 flaky/retries; TOTP 4 waits, 73.8 s.
  - Scope: builder only migration, ui.tsx, supabase.ts, plan.md; tester only test paths; 51f6049 only the two floor lines plus plan.md. "Must not change" clean.
- State: PASS
- Assumptions / open issues: [Certain] ui.tsx changes only the Sheet × and Pills; desktop unchanged. [Certain] LeadFlag, Extensions and Home buttons are ≥ 44 px on phones unchanged. [Certain] No assertion weakened in 4d04519, f452fca, 2e7ca7d.
- Next: orchestrator — CP2.

#### orchestrator · CP2 pushed · 2026-12-11
- Stage 5 Important (I1) and the fixed Nits (N3, N4, N5) closed. Pushed for CP2.

#### orchestrator · CP2, merge and dev push (7c, 8a) · 2026-12-11
- CP2: run 48712761914 at b054a9a, every job green: unit 290, hooks 424, db **569 passed** with the migrations-twice line, e2e **356 passed**, wall time **7:48**. AC-25: the step-6 run and CP1 are one run (8:08), as the conflict blocked the earlier push, so two runs carry step 6's tests: 8:08 and 7:48, both ≤ 10:00 (median of the planned three, 8:08). The CP2 results and the Stage 5 summary are in the PR #16 body; this entry wasn't pushed before the merge, to avoid another full run on a plan-only commit.
- **Merge:** Sankar merged PR #16 himself in Terminal (`gh pr merge 16 --merge`; the production-gate hook blocks Claude) → `main` at 9bd7a69, 2026-12-11 ~15:40 IST.
- **8a dev push:** the orchestrator ran the read-only checks: `supabase/.temp/project-ref` = jaqwsprupfztbsondmpc; `migration list --remote` showed 1–8 on both sides and 20261210000009 local only; `db push --remote --dry-run` listed only `20261210000009_approval_requests.sql`. The apply itself (`--yes` from an agent run) was blocked by Claude Code's auto-mode check, so **Sankar ran `supabase db push --remote` himself** (~15:50 IST). `migration list --remote` afterwards: all nine on both sides. Before 00:00 IST, so tonight's 02:00 nightly is the first 04 run against dev.
- Next: verifier — 8b on the first nightly (2026-12-12 02:00 IST); then orchestrator — 8c docs PR from this branch (`docs/04-closeout`).

#### orchestrator · 8b dev proof · 2026-12-11
- Sankar (2026-12-11) asked not to wait for the 02:00 nightly, so the orchestrator dispatched `regression.yml` target dev on `main` 9bd7a69 (run 48763545314). **Attempt 1 failed on infrastructure, not 04:** the reference Supabase stack on the runner couldn't bind host port 54324 (inbucket, "address already in use"), so the three parity rows had no `reference.txt`; every other row passed, including 04's e2e on dev and both speed rows. The summary was committed before re-running (`evidence/dev-regression-48763545314-attempt1.md`), and the failed job was re-run (`--failed`). The port cause and fix are 00c's FR-4 N8.
- **Attempt 2 passed** (job 149920474236; `evidence/dev-regression-48763545314-attempt2.md`): parity row 1 **9 of 9 migrations**, rows 2 and 3 **0 differences** (666 and 107 lines); speed leads list **1,554 ms**, Home **1,743 ms** (both under 2.5 s, AC-16 met); 04's e2e green on dev (62 e2e, 7 smoke); all hosted rows pass. 8b met. Deviation from plan: a manual dispatch stands in for "the first nightly" (same commit, same checks); tonight's nightly only has to stay green.
- **8c:** this branch (`docs/04-closeout`) carries the spec's proposed architecture changes 1–7, the roadmap (04 shipped; schema lock to 05, architecture lock to 00c, both approved by Sankar 2026-12-11; the 07 note; Sentry out of 00c) and this log. 8c is ticked when Sankar merges it.
- **04 done.**

### 2026-12-25 (follow-up: the save goes first after a fresh code)
- Started by the project coordinator under Sankar's standing OK for technical decisions. On dev, the approvals journey (desktop, step 2) waited over 10 s for a rejection to save, twice (runs 51720953127 and 51748666964).
- **Confirmed**, with the built app in Chromium against a stand-in for Supabase: a good code made `AuthContext` reload every query on the page, so `whoami`, both waiting counts and `action_summary` were sent before `decide_approval`, and the queue with it. On a local Postgres 16 with 2,000 leads, those reads took about 60 ms (`action_summary` about 50) and the save about 13 ms. With the database held to one busy core, the reload made the save 1.3 to 2 times slower.
- **Not confirmed:** that this alone caused the 10 s. In run 51748666964 a step that needs no code was also slow (step 4 at phone size, 10.2 s; usually about 3 s), so dev itself was slow at the time. This fix removes the app's own share.
- **Fix:** a code entered in a session already past the second step no longer reloads anything. No policy or view uses code freshness, only the functions that save, so there is nothing new to read. Finishing sign-in still reloads everything, and each action still refreshes its own data after it saves. One place covers every action that asks for a fresh code: approvals, tariffs, billing and entities, team and invites. The approval and fresh-code rules, and all existing tests and time limits, are unchanged.
- **Red check** (`AuthContext.test.tsx`, 6 tests): 3 failed because the reads ran after the code (the save test got `read, whoami, save, read` for `save, read`); the 3 that describe sign-in and another person's session passed before and after.
- **Checks:** lint and typecheck 0 errors; unit 879, hooks 1,163, DB 990 with the migrations-twice line; build passes.
- **Review** against REVIEW.md, three passes: no finding.
