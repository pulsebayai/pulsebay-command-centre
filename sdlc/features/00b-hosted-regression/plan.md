# Plan: Hosted regression on dev (00b)
Spec: ./spec.md · Intent: ./intent.md · Status: approved (Sankar, 2026-12-08) · Schema lock: 00b (`20261208000007_service_role_grants.sql`, plus `…000008_rls_policy_initplans.sql` from 2026-12-09, Sankar's D4 decision; the roadmap's lock wording follows in the 12c docs PR on `main`)

## Files that change
| Path | New/mod | Why | Owner |
|---|---|---|---|
| `supabase/migrations/20261208000007_service_role_grants.sql` | new | FR-1, exact text | builder |
| `supabase/migrations/20261209000008_rls_policy_initplans.sql` | new | FR-11 (RLS policy InitPlans), exact text: `alter policy` on all 38 `public` policies of the 19 RLS tables, helpers wrapped as `(select public.fn())`; the second and last migration in 00b (added 2026-12-09, S9g) | builder |
| `web/vite.config.ts` | mod | FR-3 N3: inline plugin writes `dist/build-target.json` (origin only) | builder |
| `web/src/staff/leads/data.ts` | mod (`useLeads` only) | FR-10 paging, D2 = a | builder |
| `.github/workflows/regression.yml` | mod | FR-7 (schedule, inputs, concurrency, timeout, deliberate-failure step, reference stack, parity step, `--hosted-row` names) and FR-3 N2c (artifact per attempt; 5d comment wording) | builder |
| `scripts/regression-summary.mjs` | mod | FR-8 `--hosted-row`, hosted section, `- Run attempt: <n>` | builder |
| `sdlc/features/00b-hosted-regression/evidence/*-summary.md` | new | FR-3 N2c evidence rule: permanent copies of each cited attempt's `summary.md` (5b, 5c, D3, D4 attempts 1 and 2, P1, D6; 12c after merge) | orchestrator |
| `README.md` | mod | FR-3 N2c re-run sentence (5d); FR-9 owner steps, the nightly, failure emails, `parity_reader` and its password rotation, "who gets scheduled-run emails" | builder |
| `tests/shim.sql` | mod | FR-2 hosted default privileges (exact lines), empty `supabase_migrations.schema_migrations` | tester |
| `tests/grants.sql` | new | FR-2 checks 0–6 | tester |
| `tests/rls.sql` (name is the tester's call; one new file) | new | FR-11: who-sees-what matrix (green before and after), every-policy `(select …)` form check, lead-page plan check on 2,018 made-up leads (S9e) | tester |
| `tests/run.sh` | mod | run `grants.sql` after `leads.sql`, then the S9e file after `grants.sql`; the parity manifest line (runs the manifest twice) | tester |
| `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs`, `tests/tools/fixtures/run-sh/{pass,short}.txt` | mod | `MIN_CHECKS` to the new floor (6g, and again at 9h for the S9e checks); `pass.txt` re-captured from a green CI log; `short.txt` = floor − 1 (Sankar-approved; assertions unchanged) | tester |
| `tests/parity/manifest.sql` | new | FR-4 line format, read-only catalog query | tester |
| `tests/tools/build-target.test.mjs` | new | vite characterization (S1) + N3 `build-target.json` cases | tester |
| `tests/tools/regression-summary.test.mjs`, `tests/tools/fixtures/summary/*` | mod / new samples | FR-8 cases | tester |
| `tests/hooks/repo-config.test.mjs` | mod | AC-7 workflow cases (FR-7) | tester |
| `tests/hooks/production-gate.test.mjs` | mod | `runHook` tolerates EPIPE only when the hook returned an exit status (pre-existing flake, found at 6b; added 2026-12-09) | tester |
| `CLAUDE.md`, `.claude/agents/sdlc-verifier.md` | mod | the `test:db` floor text 191 → 203, matching 6g's `MIN_CHECKS` (added 2026-12-09); again at 9h if the floor rises | orchestrator |
| `tests/tools/playwright-projects.test.mjs`, `tests/tools/fixture-hygiene.test.mjs` | new | project list per target; 11 titles = 11 workflow names; fixture hygiene policy | tester |
| `web/src/staff/leads/data.test.ts` | new | `useLeads` characterization (S1), then FR-10 paging cases (S8) | tester |
| `web/e2e/playwright.config.ts` | mod | `guards` widened to `guards/*.spec.ts`; `speed-data` and `hosted` only when `E2E_TARGET=dev`; `globalTimeout` 25 min on dev | tester |
| `web/e2e/helpers/run-tag.ts` | mod | N2a `runId()` with attempt | tester |
| `web/e2e/helpers/{scheduled-prices,parity,hosted-checks,speed}.ts` | new | pure helpers (N2b, FR-4, FR-5, FR-6) | tester |
| `web/e2e/guards/{run-tag,scheduled-prices,parity,hosted-checks,speed}.spec.ts` | new | Node-only cases in project `guards`, every PR | tester |
| `web/e2e/fixtures/{guard,guard.spec,users,reset,run-scope.teardown}.ts`, `web/e2e/fixtures.setup.ts` | mod | N3 `guardBuild`; run scope on dev; end-of-run re-hash; `regression@pulsebay.in` in the dev snapshot; `e2e-speed` fixture and speed-lead rule | tester |
| `web/e2e/fixtures/hosted/*.json` | new | synthetic recorded responses (FR-5) | tester |
| `web/e2e/helpers/service.ts` | mod | `protectedSnapshot` also returns `nonFixtureEmails` (in memory only) for the dev `regression@pulsebay.in` check (added at 3e; see Deviations) | tester |
| `web/e2e/smoke/smoke.spec.ts` | mod | N3 origin from `build-target.json` | tester |
| `web/e2e/specs/prices.spec.ts` | mod (additions only) | N2b leftover clean-up before `before`; `Scheduled` row filtered by this run's reason | tester |
| `web/e2e/hosted/{parity,hosted,speed}.spec.ts`, `web/e2e/speed/speed-data.setup.ts` | new | FR-4, FR-5, FR-6 | tester |
| `sdlc/features/00b-hosted-regression/plan.md` | mod | ticks, session log, evidence | orchestrator (planner wrote it) |

**Not on this branch (never merged, each deleted after its proof):**
- `proof/00b-grants-controls` (S2b and S2f; draft PR against the feature branch so `ci.yml` runs; tester commits only): run G1, `tests/run.sh` with `ON_ERROR_STOP` off for `grants.sql`, lists the exact pre-FR-1 reds; run G2, after FR-1, a `tests/zz-neg-controls.sql` run before `grants.sql` with the four negative-control grants. **This third proof branch is added by the planner** because the Test strategy requires "a never-merged CI run of a copy" and the workspace has no Postgres.
- `proof/00b-rerun-leftover` (S5c, P2; tester commit only; dispatched, no PR).
- `proof/00b-parity-hosted` (S10, P1; builder commits for the migration-file plant and the reference-side step, tester commits for the hosted and speed plants; dispatched, no PR). **Sankar never runs `supabase db push` from it.**

**Must not change all feature long** (verifier, every step):
```bash
git diff --name-only main...HEAD -- tests/foundation.sql tests/settings.sql tests/leads.sql .claude/hooks .github/workflows/ci.yml supabase/config.toml supabase/seed.sql supabase/functions
# prints nothing
git diff --name-only main...HEAD -- supabase/migrations
# prints only supabase/migrations/20261208000007_service_role_grants.sql (from S2c)
# and, from S9g, supabase/migrations/20261209000008_rls_policy_initplans.sql; nothing else
git diff --name-only main...HEAD -- web/src | grep -vE '\.test\.tsx?$'
# prints only web/src/staff/leads/data.ts (from S8c)
```

## Migrations
Exactly two, under the 00b schema lock (roadmap PR #11 on `main`; S0a brings it onto this branch; widened to the second file by Sankar on 2026-12-09):
- **`supabase/migrations/20261208000007_service_role_grants.sql`**: the FR-1 text byte for byte, whatever the build date. Privileges only: revokes all from `service_role` in `public`, grants the 15 table pairs and EXECUTE on the two invite functions, revokes sequence privileges from `anon`/`authenticated`, and clears `postgres`'s default privileges in `public` for the three API roles. One transaction, idempotent, runs twice in `tests/run.sh`.
- **`supabase/migrations/20261209000008_rls_policy_initplans.sql`** (exact name and text in spec FR-11 (RLS policy InitPlans); added 2026-12-09 after D4 attempt 1): the FR-11 block byte for byte. Policies only: inside `begin; … commit;`, `alter policy` on all 38 `public` policies of the 19 RLS tables, changing only the `using` expression so `is_aal2`, `is_staff`, `is_super` and `auth.uid` run once per statement as InitPlans (`(select …)`); `can_see_location(id)` stays per row. Names, permissive/restrictive, command and roles unchanged; no function, grant, view or table change. Idempotent: on `run.sh`'s second pass migrations 1, 3 and 4 recreate the old policies and `000008` re-wraps them.
- **No other migration.** `20261208000008_parity_manifest.sql` (option A) is rejected (D1 = B) and must not be written, even if the pooler connection fails; the `000008` number is now taken by the policy migration. The P1 plant file `20991231000099_parity_proof.sql` lives only on the never-merged proof branch. A second speed improvement after 9k (fewer columns or one larger request) is an app or hosted-setting change, not a migration.
- **Owner action:** Sankar runs `supabase db push --remote` on dev **after** the S2e review (FR-9 step 2), and again for `000008` **after** the S9i review (S9j). From each push on, that file can never be edited; any correction is a new migration (see Risks).

## Steps
**How every step runs.** Tester writes the failing test(s) and commits `test:` (expected reason in the commit body) → verifier confirms they fail for that reason → builder implements and commits `build:` → verifier runs the loop plus the diff-scope checks (only the step's files; builder touched no test path; tester touched no source; the "Must not change" commands above) → orchestrator ticks the box and commits the log as `chore(sdlc):`. Max 3 builder fix attempts per step, then `Blocked - needs <role>`. Where a helper is a test path (`web/e2e/**`), the tester writes it in a separate, later `test:` commit after the verifier's red check, as in 00a 4b/4c and 7b/7c.
- **Loop (workspace).** `cd web && npm run lint && npm run typecheck && npm test && npm run test:hooks && npm run build`, plus `npx playwright test -c e2e/playwright.config.ts --project=guards` (Node only, no browser), plus `npm run test:smoke` with the dummy `VITE_*` values where the workspace has Chrome. **`npm run test:db` and `npm run test:e2e` are [CI] only:** this workspace has no Postgres (no `psql`/`pg_ctl`, checked 2026-12-08) and no Docker, and nothing may be installed outside the project. So every DB check result comes from the PR `db` job. (Updated 2026-12-09: Docker now works on this box, so from 9c on the tester and verifier also run `test:db` locally against a throwaway Postgres 16 container, as in S9e–9k; the PR `db` job stays the proof of record.)
- **CI proof** ([CI]). The orchestrator pushes after **each** commit of a [CI] step, the tester's red commit included, and waits for the run to finish (`gh run watch <id>`) before the next push, because `ci.yml` cancels in-progress PR runs. The verifier reads `gh run list -w ci.yml -b feat/00b-hosted-regression -L 1 --json databaseId,conclusion,headSha`, `gh run view <id> --json jobs`, `gh run view <id> --log-failed`, and `gh run download <id> -n ci-summary`.
- **Hosted proof** ([hosted]). A dispatched `regression.yml` run against dev, started by **Sankar** (the workspace can't reach Supabase and the dispatches are his). `main` already holds the 00a `regression.yml`, so `--ref <branch>` runs that branch's own file at its head. The verifier reads `gh run list -w regression.yml -L 3 --json databaseId,headBranch,headSha,event,conclusion,attempt`, then downloads the evidence artifact. **Evidence rule (spec FR-3 N2c, amended 2026-12-08):** for every dispatch or attempt cited as evidence (D1 attempts 1–2, P2 attempts 1–2, D3, D4, P1, D6; after merge, the 3 scheduled runs in 12c), the orchestrator commits the downloaded `summary.md` byte for byte as `sdlc/features/00b-hosted-regression/evidence/<label>-<run id>-attempt-<n>-summary.md`, **before** any re-run of that run. A failed run is re-run only with `gh run rerun <id> --failed`; "Re-run all jobs" deletes earlier attempts' artifacts. Earlier attempts are cited by job id (their logs last 90 days). Wait for each dispatch to finish before the next (one lane per target; hosted rate limit about 30 verifications per 5 minutes).
- **Accepted interim reds** (logged, not failures of the step):
  - between each tester red commit and the green commit that follows, that suite is red by design;
  - from S2a until S2c, the PR `db` job is red (check 0) and `all-green` is red;
  - from S4c until S6/S7/S9 land, regression runs show some or all of the 11 hosted rows as `missing — counted as failed`, and the parity step writes `dev.error.txt` until `DEV_PARITY_DB_URL` exists. AC-2 is judged on the five projects only (spec AC-2), so this does not block S5.
- **Owner steps** are written in full in each step. Every Terminal sequence starts from `cd ~/Documents/pulsebay-command-centre` and switches to the right branch first. Never paste a key, password or connection URL into a chat with Claude.
- **Dispatches against dev** (all Sankar's): D1 = AC-2 (S5a, then its attempt 2 in S5b), D2 = P2 (S5c, two attempts), D3 = parity (S6e), D4 = hosted and speed (S9d, attempt 1; S9k, a new dispatch after the `000008` dev push), D5 = P1 (S10), D6 = closing evidence (S11a); after merge, the failure-email run (S12a).
- **Build days** count from the day S1 starts. Week 1 = build days 1–5. Target: AC-2 (S5a) by the end of build day 4, at the latest day 5.

### S0 Branch set-up (orchestrator; build day 1)
- [x] **0a · orchestrator.** The merge of `origin/main` (roadmap PR #11, schema lock 00b) is already done (7eb7ebf). Push `feat/00b-hosted-regression`. If no 00b PR exists, open it as a draft: `gh pr create --draft --base main --title "00b hosted regression on dev"` (Sankar's OK at the plan gate covers this).
  - Proof: `head -2 sdlc/product/roadmap.md` on the branch shows `Schema lock: 00b (service_role grants migration)`; the PR's first CI run is the docs-only path (`changes` `code=false`, `all-green` green).
  - Tests first: none — branch hygiene; proved by the roadmap header and the docs-only run.
- [x] **0b · Sankar (owner; any time before S5a).** Invite `regression@pulsebay.in` on dev and switch on GitHub's failure emails (FR-9 steps 3 and 5). Neither needs any code.
  1. Open the dev app (`npm run dev` on your laptop, or however you normally open dev) and sign in as yourself.
  2. **Team → Invite**: email `regression@pulsebay.in`, name "Regression mailbox", role **Landlord**, location **HQ** only. Save, enter your authenticator code when asked.
  3. Check the `regression@pulsebay.in` mailbox: the invite email should arrive. You don't need to finish the sign-in; the invite already creates the account the nightly needs. Never use that account for anything else.
  4. On github.com: your profile picture → **Settings → Notifications → System → Actions**: tick **Email**, and choose **Only notify for failed workflows**.
  5. Tell Claude "regression mailbox invited, Actions emails on".
  - Proof: the orchestrator records Sankar's confirmation in the session log. The S5a run's fixtures setup asserts the account is in the non-fixture snapshot (S3), which proves it exists.
  - Tests first: none — owner set-up; proved later by the S3 snapshot assertion on the S5a dispatch.

### S1 Characterization of untested code (workspace; build day 1)
Both files the builder changes in 00b have no tests today. These lock today's behaviour before any change, and are committed green.
- [x] **1a · tester · `test:`.** Write `web/src/staff/leads/data.test.ts` with the fake PostgREST (stubbed `globalThis.fetch`, dummy Supabase env via `vi.stubEnv` before a dynamic import; honours `select=*`, `offset`/`limit` and `Range`, a multi-key `order` including `nullslast`, at most 1,000 rows per response, `[]` past the end, deterministic shuffling of tied rows per request, records URLs, headers and in-flight count). Only the **characterization** cases now: reads `lead_overview` with `select=*`; rows ordered by `next_followup` ascending, nulls last; a PostgREST error rejects with its message; query key `["leads"]`.
  - Verifier: `cd web && npm test` passes on today's `data.ts`. Non-vacuity, in a throwaway `/tmp` worktree of `HEAD` with `node_modules` symlinked: change `ascending: true` to `false` → the order case fails; remove `must(...)` → the error case fails. Log both exit codes; the real checkout stays clean.
  - Tests first: `web/src/staff/leads/data.test.ts` (characterization only) — **green today by design**; its proof is the two worktree mutations above failing. — seen by: `cd web && npm test`.
- [x] **1b · tester · `test:`.** Write `tests/tools/build-target.test.mjs` (node:test, 60 s timeout, `vite build` once into a temp `--outDir`) with only the **characterization** cases now: the build exits 0; the output has `index.html`, one `assets/supabase-*.js` and one `assets/vendor-*.js` chunk referenced from `index.html`; the `VITE_SUPABASE_URL` value given is inlined in a JS asset; the anon key value appears nowhere except a JS asset.
  - Verifier: `cd web && npm run test:hooks` passes. Non-vacuity in a `/tmp` worktree: delete `manualChunks` → the chunk case fails. Log it.
  - Tests first: `tests/tools/build-target.test.mjs` (characterization only) — green today; proof is the `manualChunks` mutation failing. — seen by: `cd web && npm run test:hooks`.

### S2 Grants: shim, checks, migration, dev push [CI] (build days 1–2)
- [x] **2a · tester · `test:` [CI].** Append exactly the FR-2 lines to `tests/shim.sql` (bypassrls and schema usage for `service_role`; the tables default `truncate, references, trigger`; `maintain` inside the `server_version_num >= 170000` block; `revoke execute on functions from public`), plus the empty `supabase_migrations.schema_migrations (version text primary key, name text)`. Write `tests/grants.sql` (checks 0–6 of the Test strategy, check 0 first), **statement-isolated**: no file-wide `begin`/`commit`, and every `set role service_role` followed by its own `reset role` statement, so under G1's `ON_ERROR_STOP=0` one red check cannot cascade "current transaction is aborted" into later checks. Add it to the `tests/run.sh` loop after `tests/leads.sql`. The commit body quotes dev's three `defaclrole = postgres` rows from `dev-fr9-step1.md`. `MIN_CHECKS` is **not** touched yet.
  - Tests first: `tests/shim.sql` + `tests/grants.sql` + `tests/run.sh` — must fail because `20261208000007` doesn't exist: the PR `db` job stops at check 0 with `ERROR: permission denied for table staff_users` (the dev symptom of run 47472725995), after all 191 existing checks print `ok`. If the shim alone turns any existing check red: stop, `Blocked - needs architect` (never edit the check). — seen failing by: [CI] the PR `db` job log.
- [x] **2b · verifier, red check [CI].** Confirm check 0's error in the PR `db` job and that the 191 existing `ok` lines precede it. Then the orchestrator creates `proof/00b-grants-controls` from this head, the tester commits (`test:`) a `run.sh` change that runs `grants.sql` with `ON_ERROR_STOP=0`, and the orchestrator pushes it with a draft PR against the feature branch (run **G1**). The verifier lists the reds from G1's `db` log: **exactly checks 0, 1, 5 and 6a**, with 1 naming `TRUNCATE`, `REFERENCES`, `TRIGGER` on each of the 22 relations plus the 15 FR-1 pairs as missing, 5 naming the `postgres` tables default for the three roles, and no `MAINTAIN` (CI is Postgres 16). Any other red check → `Blocked - needs architect`. A "current transaction is aborted" cascade in G1 is a tester defect (fix the isolation, re-run G1), not an architect finding. Proof-branch conditions (architect): base is the feature branch, never `main`; tester commits only; never merged; closed with `--delete-branch` after G2.
  - Tests first: as 2a — seen failing by: [CI] PR `db` job (check 0) and G1's `db` job (checks 0, 1, 5, 6a exactly).
- [x] **2c · builder · `build:` [CI].** Write `supabase/migrations/20261208000007_service_role_grants.sql` with the FR-1 text exactly (copy the spec block; do not retype).
  - Proof [CI]: `db` green, every check in `grants.sql` `ok`, `ok  every migration ran a second time without error` prints; `e2e` green on the local stack with only the FR-1 grants (AC-1 bullet 3, sufficiency); `all-green` green. Verifier byte-diff: `diff <(awk '/^### FR-1/{f=1} f&&/^```sql$/{g=1;next} g&&/^```$/{exit} g' sdlc/features/00b-hosted-regression/spec.md) supabase/migrations/20261208000007_service_role_grants.sql` prints nothing.
  - Tests first: 2a's `grants.sql` (red since 2a) — seen turning green by: [CI] `db` and `e2e` jobs; the existing e2e journeys unchanged.
- [x] **2d · verifier, green check [CI].** Loop + [CI] run above + scope checks (`supabase/migrations` shows only the new file). The orchestrator merges the feature branch into `proof/00b-grants-controls`, the tester commits (`test:`) `tests/zz-neg-controls.sql` run before `grants.sql` with `grant usage on sequence public.lead_ref_seq to service_role; grant execute on function public.norm_company(text) to service_role; grant insert on public.holidays to anon; grant delete on public.tariffs to service_role;` (run **G2**). Expected reds, exactly: 1 (extra `tariffs.DELETE`), 2, 3, 4 (anon) and 6b (`delete from tariffs` no longer "permission denied"). Log, then the orchestrator closes the proof PR with `--delete-branch`.
  - Tests first: none new — G2 is the negative control for the "already green" checks 2, 3, 4 and 6b. — seen by: [CI] G2's `db` log.
- [x] **2e · reviewer (read-only).** Before the push to dev, read the migration file against FR-1 and the `web/e2e/**` derivation table, and confirm nothing grants to `anon`/`authenticated` and no write can bypass the version-guard, append-only or audit triggers. Verdict in the session log. An "Important" finding stops 2f and goes to the architect.
  - Tests first: none — review gate before a permanent action.
- [x] **2f · Sankar (owner) · push the grants migration to dev (FR-9 step 2).** Only after 2e passes and Claude says "ready for the dev push".
  ```bash
  cd ~/Documents/pulsebay-command-centre                  # the project folder
  git fetch origin                                         # get the latest branches from GitHub
  git switch feat/00b-hosted-regression                    # the 00b branch (never a proof/ branch)
  git pull                                                 # bring it up to date with the reviewed migration
  ls supabase/migrations                                   # the last file must be 20261208000007_service_role_grants.sql, with no 2099… file
  cat supabase/.temp/project-ref                           # must print jaqwsprupfztbsondmpc (dev); if not, run the next line
  supabase link --project-ref jaqwsprupfztbsondmpc         # only if the line above wasn't dev; asks for dev's database password
  supabase migration list --remote                         # dev shows the six old migrations; 20261208000007 only on the local side
  supabase db push --remote --dry-run                      # must list only 20261208000007_service_role_grants.sql; stop if anything else shows
  supabase db push --remote                                # apply it to dev; answer Y
  supabase migration list --remote                         # all seven now show on both sides
  ```
  **If `supabase db push --remote` reports an error:** stop, don't retry, and paste the error into the chat without the password. Claude logs `Blocked - needs architect`. FR-1 runs in one transaction, so dev is unchanged; `supabase migration list --remote` must still show `20261208000007` on the local side only. Only then may FR-1's text be corrected (architect amendment, Sankar's OK), because it never ran on a hosted project.

  Then, in dev's SQL editor, run FR-9 step 1's **first** query again (read-only) and paste the output into the chat (it holds no keys). Tell Claude "grants pushed to dev".
  - Proof: the verifier checks the pasted output shows `service_role` holding exactly the 15 FR-1 pairs (no `MAINTAIN`, `TRUNCATE`, `REFERENCES` or `TRIGGER`), `authenticated` only `SELECT`, `anon` nothing. Parity row 3 later confirms it (S6).
  - Tests first: none — owner action; proved by the read-only query and, later, parity row 3 = 0 differences.
### S3 Carried fixes N2, N3, run scope (build days 2–3)
- [x] **3a · tester · `test:`.** Red cases: `web/e2e/guards/run-tag.spec.ts`; `web/e2e/guards/scheduled-prices.spec.ts` (`classifyScheduled`); new `describe` blocks in `fixtures/guard.spec.ts` for `guardBuild`, the run-scope decision on dev, and the two child runs (fixtures and smoke with a mismatched build); the end-of-run re-hash comparison cases; the N3 cases added to `tests/tools/build-target.test.mjs`, including `VITE_SUPABASE_URL=not a url` → `"supabaseUrl": ""` (the plugin never throws; `guardBuild` then refuses). Widen `guards`' `testMatch` in `playwright.config.ts` to include `web/e2e/guards/*.spec.ts`.
  - Tests first: these files, each red for the reason given —
    - `web/e2e/guards/run-tag.spec.ts` — `expected "123" to be "123-2"` (`runId()` ignores `GITHUB_RUN_ATTEMPT=2`); attempt unset or `1` → `"123-1"` also red today (`"123"`).
    - `web/e2e/guards/scheduled-prices.spec.ts` — module not found: `../helpers/scheduled-prices` (`classifyScheduled` missing).
    - `web/e2e/fixtures/guard.spec.ts` new `describe` blocks: `guardBuild` → `guardBuild is not a function` / not exported; run scope on dev with no run-start record → expected a throw starting `Run scope: skipped on dev`, got a resolved promise; child runs (fixtures and smoke with a mismatched or missing `build-target.json`) → exit 0 / no `E2E guard refused: the built app points at` line; end-of-run re-hash comparison (same hash ok, changed hash throws naming the table) → helper not exported from `fixtures/reset.ts`. Every refusal case also asserts **0 fetch calls**.
    - `tests/tools/build-target.test.mjs` N3 cases — `ENOENT … dist/build-target.json` (no plugin), including `VITE_SUPABASE_URL=not a url` → `""`. The S1b characterization cases stay green.
    - `web/e2e/playwright.config.ts`: `guards` `testMatch` widened in this commit, so the red cases are collected (the verifier checks the listed count equals the cases written).
    - seen failing by: `cd web && npx playwright test -c e2e/playwright.config.ts --project=guards` and `npm run test:hooks`.
- [x] **3b · verifier, red check.** Each new case fails for its stated reason (module not found / exact assertion), syntax errors don't count; the existing guard cases still pass; test counts equal the cases written.
  - Tests first: as 3a — seen failing by the two commands above.
- [x] **3c · tester · `test:`.** The test-path code: `helpers/run-tag.ts` (N2a), `helpers/scheduled-prices.ts`, `fixtures/guard.ts` `guardBuild` called in `fixtures.setup.ts` after `guard()` and before `recordRunStart()`, `run-scope.teardown.ts` (dev throw; speed rule comes in S9), `smoke/smoke.spec.ts` origin from `build-target.json`, `prices.spec.ts` N2b clean-up (additions only), the snapshot hash stored in the run-start record and re-hashed at teardown, and on `E2E_TARGET=dev` the assertion that `regression@pulsebay.in` is in the non-fixture snapshot.
  - Tests first: 3a's `guards` cases turn green except the `build-target.json` and smoke-child cases, which wait for 3d. — seen by: `--project=guards`.
- [x] **3d · builder · `build:`.** In `web/vite.config.ts`, add the small inline plugin that on `vite build` writes `dist/build-target.json` = `{"supabaseUrl": <origin of VITE_SUPABASE_URL or "">, "appEnv": <VITE_APP_ENV or "dev">}`. An unset or unparsable `VITE_SUPABASE_URL` gives `""`; the plugin never throws. Nothing else in the build changes.
  - Proof: loop green; `build-target.test.mjs` fully green (S1b characterization still green); the smoke child run refuses as specified.
  - Tests first: 3a's N3 cases in `tests/tools/build-target.test.mjs`, the fixtures and smoke mismatched-build child-run cases in `web/e2e/fixtures/guard.spec.ts`, and S1b's characterization (must stay green) — seen turning green by: `npm run test:hooks` and `--project=guards`.
- [x] **3e · verifier, green check [CI].** Loop; [CI] `e2e` green on the local stack (run tag now `<run id>-<attempt>`, run scope ok, re-hash ok); AC-8 diff: `git diff main...HEAD -- web/e2e/specs` shows only additions in `prices.spec.ts` and no removed `expect`.
  - Tests first: none new — green check of S3's cases; seen green by the loop and [CI] `e2e`.

### S4 Summary, workflow and README (build day 4)
- [x] **4a · tester · `test:`.** FR-8 cases in `tests/tools/regression-summary.test.mjs` (+ sample JSON in `fixtures/summary/`); AC-7 cases in `tests/hooks/repo-config.test.mjs` **except** the parity-step ones (they come in S6a): schedule `30 20 * * *` (and 20:30 UTC = 02:00 IST), inputs `target` `[dev]` and `prove_failure_email` boolean default false, concurrency `regression-${{ inputs.target || 'dev' }}` with `cancel-in-progress: false`, `timeout-minutes: 40`, the deliberate-failure first step before `actions/checkout` with no `secrets.`, the service key only in `E2E tests`' env, the upload `if: always()`, `retention-days: 30` and the N2c name expression, the 11 `--hosted-row` names in FR-8 order, no `inputs.target` anywhere without `|| 'dev'`, `ci.yml` unchanged.
  - Tests first: `tests/tools/regression-summary.test.mjs` (FR-8 cases, samples in `tests/tools/fixtures/summary/`) and `tests/hooks/repo-config.test.mjs` (AC-7 cases above) — must fail because `--hosted-row` and `- Run attempt` don't exist (no hosted section, no attempt line), and `regression.yml` has no `schedule`, group `regression-${{ inputs.target }}`, no `prove_failure_email`, `timeout-minutes: 20`, a bare `inputs.target` in the job name, and no `--hosted-row` names. One **characterization** case is committed green on purpose: with no `--hosted-row`, the output (date and run URL fixed by env) equals a golden `tests/tools/fixtures/summary/no-hosted-row.md` captured from today's script; its non-vacuity is a `/tmp` worktree mutation (change one header word in the script → the case fails), logged by the verifier. — seen failing by: `cd web && npm run test:hooks`.
- [x] **4b · builder · `build:`.** `scripts/regression-summary.mjs` per FR-8. Still exits 0; with no `--hosted-row` the output is byte-identical to today.
  - Tests first: 4a's FR-8 summary cases turn green; the golden `no-hosted-row.md` case and every existing summary case stay green — seen by: `npm run test:hooks`.
- [x] **4c · builder · `build:`.** `regression.yml` per FR-7 steps 1, 3, 4, 7, 8 and 9 and N2c (no reference stack and no parity step yet; S6c adds them): triggers, `TARGET`, every `inputs.target` written `inputs.target || 'dev'` (including the job name, which can't read `env`, and the summary's target argument), concurrency, `timeout-minutes: 40`, the deliberate-failure step first, the summary with the 11 `--hosted-row` names and `E2E_PARITY_DIR`, the upload named `regression-evidence-dev` on attempt 1 and `regression-evidence-dev-attempt-<n>` after.
  - Proof: YAML parses; `npm run test:hooks` green; `grep -n 'secrets\.' .github/workflows/ci.yml` empty.
  - Tests first: 4a's repo-config cases — seen turning green by: `npm run test:hooks`.
- [x] **4d · builder · `build:`.** `README.md`: FR-9 owner steps in plain English (the dev push, the regression mailbox, `parity_reader` and how to rotate its password, the GitHub email setting), the nightly at 02:00 IST, who receives scheduled-run emails (whoever last changed the cron line), and Actions minutes (how to check usage). Existing repo-config README cases stay green.
  - Tests first: none new — docs; the existing README cases in `repo-config.test.mjs` stay green; the reviewer reads the wording at Stage 5.
- [x] **4e · verifier, green check [CI].** Loop + [CI] run green + scope checks.
  - Tests first: none new — green check of 4a's cases after 4b–4d.

### S5 First green dev run (AC-2) and re-run proofs [hosted] (build days 4–5)
- [x] **5a · Sankar (owner) · dispatch D1.** Needs 2f (grants on dev), 0b (mailbox invited), S3 and S4 pushed. The three `DEV_*` secrets from 00a stay as they are.
  ```bash
  cd ~/Documents/pulsebay-command-centre                                  # the project folder
  git fetch origin                                                         # get the latest branches
  git switch feat/00b-hosted-regression                                    # the 00b branch
  git pull                                                                 # bring it up to date
  gh secret list                                                           # must show DEV_SUPABASE_URL, DEV_SUPABASE_ANON_KEY, DEV_SUPABASE_SERVICE_ROLE_KEY
  gh workflow run regression.yml --ref feat/00b-hosted-regression -f target=dev   # start the dev run on the 00b code
  gh run watch                                                             # follow it; pick the Regression run if asked
  ```
  If the run says dev is paused: Supabase dashboard → **pulsebay-cc-dev** → **Restore**, wait until healthy, then run the last two lines again. Tell Claude "D1 done".
  - **Verifier proof (AC-2):** `headBranch` `feat/00b-hosted-regression`, `event` `workflow_dispatch`, `headSha` = branch head; in `regression-evidence-dev` (`expires_at` about 30 days out), the `guards`, `fixtures`, `auth`, `e2e` and `smoke` projects pass, the before/after hash and end-of-run re-hash pass, teardown line `Run scope: ok, … (run id <id>-1)`; smoke sent no POST/PUT/PATCH/DELETE to the dev host (00a FR-8, dev build). Judged on those five projects, not the run's conclusion; the hosted rows show `missing — counted as failed` and are expected.
  - If it fails on a hosted rate limit, wait 5 minutes and re-dispatch. Never retry a failing test into green. A `permission denied` on any table → `Blocked - needs architect` (FR-1 grant list), and see Risks R1.
  - Tests first: none — owner-dispatched run of S2–S4's tests against dev; proved by the evidence above.
- [x] **5b · Sankar (owner) · re-run D1 as attempt 2 (N2).**
  ```bash
  cd ~/Documents/pulsebay-command-centre                                  # the project folder
  git switch feat/00b-hosted-regression                                    # the 00b branch
  gh run list -w regression.yml -L 1                                       # note the run ID of D1
  gh run rerun <run ID>                                                    # "Re-run all jobs" = attempt 2
  gh run watch <run ID>                                                    # follow it
  ```
  - **Verifier proof:** attempt 2's five projects pass; tags `<id>-2`; summary has `- Run attempt: 2`; artifact `regression-evidence-dev-attempt-2`. *(Amended 2026-12-08, architect: "attempt 1's `regression-evidence-dev` still listed" is dropped. "Re-run all jobs" deletes it; see spec FR-3 N2c.)* Instead, attempt 1's job log is still downloadable: `gh api repos/pulsebayai/pulsebay-command-centre/actions/runs/<id>/attempts/1/jobs` gives the job id, and `gh api repos/pulsebayai/pulsebay-command-centre/actions/jobs/<job id>/logs` holds the printed summary and `(run id <id>-1)`. (Checked by the architect for D1: job 147560528602, 758 lines, still there after attempt 2.)
  - **Evidence copies (orchestrator, `chore(sdlc):`):** commit, byte for byte,
    - `/tmp/claude-1000/s/558617683574/scratchpad/d1/test-results/summary.md` → `sdlc/features/00b-hosted-regression/evidence/D1-48089940294-attempt-1-summary.md` (the 5a download, sha256 `9126d230…f175e`; identical to the summary printed in job 147560528602's log);
    - `/tmp/claude-1000/s/558617683574/scratchpad/d1a2/test-results/summary.md` → `sdlc/features/00b-hosted-regression/evidence/D1-48089940294-attempt-2-summary.md` (sha256 `77c0e8d7…f2f8`).
    Check each with `cmp` before committing. If the scratchpad copy of attempt 1 has gone, rebuild it from the job log (strip the leading timestamp from each line, starting at `## Regression summary: dev`, 47 lines) and say so in the commit body.
  - **Tick 5b** when both copies are committed: every other proof item passed in "verifier · step 5b attempt-2 evidence".
  - Tests first: none — re-run evidence for N2a/N2c.
- [x] **5c · tester `test:`, orchestrator, then Sankar · D2, proof P2 (`proof/00b-rerun-leftover`, never merged).** Orchestrator: branch from the feature head. Tester: in `prices.spec.ts`, throw `"P2: deliberate stop after scheduling"` right after "Scheduled" shows, only when `GITHUB_RUN_ATTEMPT === "1"`. Orchestrator: push (no PR). Sankar:
  ```bash
  cd ~/Documents/pulsebay-command-centre                                  # the project folder
  git fetch origin                                                         # get the proof branch
  git switch feat/00b-hosted-regression                                    # stay on the 00b branch; nothing is pushed to dev from here
  gh workflow run regression.yml --ref proof/00b-rerun-leftover -f target=dev   # attempt 1: stops after scheduling a price
  gh run watch                                                             # it should fail on "P2: deliberate stop after scheduling"
  gh run list -w regression.yml -L 1                                       # note the run ID
  ```
  Tell Claude "P2 attempt 1 done" with the run ID, and **stop there**. Don't re-run yet: Claude first saves attempt 1's evidence. *(Amended 2026-12-08, architect: spec FR-3 N2c.)* The verifier checks attempt 1 (fails only on the P2 throw) and downloads `regression-evidence-dev`; the orchestrator commits its `summary.md` as `sdlc/features/00b-hosted-regression/evidence/P2-<run ID>-attempt-1-summary.md` and says "ready for the P2 re-run". Then Sankar:
  ```bash
  cd ~/Documents/pulsebay-command-centre                                  # the project folder
  git switch feat/00b-hosted-regression                                    # stay on the 00b branch
  gh run rerun <run ID> --failed                                           # attempt 2, re-running only the failed job (keeps attempt 1's files); must clean up the leftover price and pass
  gh run watch <run ID>                                                    # follow it
  ```
  - **Verifier proof:** attempt 1 fails only on the P2 throw (from its downloaded evidence and job log); attempt 2's `prices.spec` passes, the tariff history shows reason `E2E cleanup <id>-2`, run scope ok, artifact `regression-evidence-dev-attempt-2`; the orchestrator commits attempt 2's summary as `…/evidence/P2-<run ID>-attempt-2-summary.md`. **Record, not a pass condition:** whether attempt 1's `regression-evidence-dev` is still listed after the `--failed` re-run (`gh api repos/pulsebayai/pulsebay-command-centre/actions/runs/<id>/artifacts`). If it is gone, log it for the architect (the README sentence from 5d is then corrected), but P2 still passes on the committed copy and the job log. Then `git push origin --delete proof/00b-rerun-leftover` (orchestrator).
  - Tests first: none new — exercises 3c's N2b clean-up against a real leftover.
- [x] **5d · builder · `build:` (wording only; added 2026-12-08 by the architect, spec FR-3 N2c).** Two sentences claim a re-run keeps attempt 1's results. Replace them exactly; change nothing else.
  - `.github/workflows/regression.yml`, the two comment lines above `- name: Upload regression evidence`, replaced by these three:
    ```yaml
          # FR-3 N2c: regression-evidence-dev on attempt 1, regression-evidence-dev-attempt-<n>
          # after, so attempts never share a name. "Re-run all jobs" still deletes earlier
          # attempts' artifacts; each attempt's job log (with the summary) is kept 90 days.
    ```
  - `README.md`, "## Nightly regression on dev", the paragraph starting "Each run keeps its results for 30 days", replaced by this text (without the leading `>`):
    > Each run keeps its results for 30 days as the artifact `regression-evidence-dev` (`regression-evidence-dev-attempt-2` and so on for a re-run). **Re-run all jobs** deletes the earlier attempt's results, so download anything you need from them first. Re-run a failed run with `gh run rerun <run ID> --failed` (GitHub's **Re-run failed jobs**), which keeps them. Every attempt's log, which includes the summary table, is kept for 90 days. The run page shows a summary table with a line for each check.
  - Proof: loop green; `npm run test:hooks` green (no test reads either sentence); `git diff` shows only those lines in those two files; YAML parses. Can run any time before 11a; it touches `regression.yml`, so it must land before D6.
  - Tests first: none — a comment and a docs sentence; no behaviour changes. The existing repo-config cases (upload name expression, `if: always()`, 30 days) must stay green.

### S6 Parity [CI + hosted] (build days 5–7)
- [x] **6a · tester · `test:`.** `web/e2e/guards/parity.spec.ts` (every comparator case of the Test strategy, including `platform-default` and the PUBLIC default line, the 20-of-25 cap, missing/empty files, `dev.error.txt` never echoing a URL; FR-4's "Detail annotations" list asserted exactly, including the singular `1 difference` and `1 of 1 migration`, plain integers, the row-3 suffix only when k > 0 and kept on failure, and no count annotation on missing, empty or error input); `tests/parity/manifest.sql`; the `tests/run.sh` manifest line (twice, byte-identical, every section present); the repo-config parity-step cases (`DEV_PARITY_DB_URL` only in the parity step's env; an empty `DEV_PARITY_DB_URL` writes `dev.error.txt` and skips psql; no `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` or `DATABASE_URL` at workflow or job level; upload includes `web/test-results/parity/`); `tests/tools/playwright-projects.test.mjs` with only its "`hosted` listed only when `E2E_TARGET=dev`" case (moved here from 9a, Stage 3a gate item a): `npx playwright test --list --reporter=json` lists no `hosted` project with `E2E_TARGET=local` and lists it with `E2E_TARGET=dev`.
  - Tests first: `web/e2e/guards/parity.spec.ts` must fail with module not found: `../helpers/parity`; the new `tests/hooks/repo-config.test.mjs` parity-step cases must fail because `regression.yml` has no parity step (no `DEV_PARITY_DB_URL`, no `dev.error.txt`, no `web/test-results/parity/` in the upload). `tests/parity/manifest.sql` + the `tests/run.sh` manifest line are test code with no builder change behind them, so they are expected **green** on their first [CI] run (they prove the query runs, is deterministic and covers every section, not a fix). Their non-vacuity is built into `run.sh`: the same section check is also fed a copy of the output with one section removed and must report `missing section <name>`, else `run.sh` exits non-zero. `tests/tools/playwright-projects.test.mjs` must fail on the dev half because `playwright.config.ts` has no `hosted` project (the local half passes today and stays green). — seen failing by: `--project=guards` and `npm run test:hooks`; [CI] `db` prints `ok  parity manifest ran: <n> lines, identical twice, every section present`.
- [x] **6b · verifier, red check.** Each comparator case fails with module-not-found; repo-config parity cases fail on the missing step; the `playwright-projects` case fails on the missing `hosted` project with `E2E_TARGET=dev`; [CI] `db` shows the manifest line `ok`.
  - Tests first: as 6a — seen failing by `--project=guards` and `npm run test:hooks`; manifest line seen `ok` in the [CI] `db` log.
- [x] **6c · tester `test:` then builder `build:`.** Tester: `helpers/parity.ts` and `web/e2e/hosted/parity.spec.ts` (three tests titled exactly as the FR-8 rows), the `hosted` project in `playwright.config.ts` (dev only). Builder: `regression.yml` FR-7 steps 2, 5 and 6 (`supabase/setup-cli` pinned as `ci.yml`, CLI 3.5.0, `major_version = 17`, background start at job start, 6-minute wait, `files.txt`, `reference.txt`, `dev.txt` with the secret in that step's env only, always continues). Exactly: (a) if `DEV_PARITY_DB_URL` is empty, write `dev.error.txt` = `DEV_PARITY_DB_URL is not set` and don't run psql (`psql ""` would fall back to `PG*` variables and could read the reference itself, a false green); (b) no `PG*` or `DATABASE_URL` at workflow or job level, and the reference uses its full explicit URL; (c) `psql -X -v ON_ERROR_STOP=1 -At "$DEV_PARITY_DB_URL" -f tests/parity/manifest.sql` into a temp file, moved to `dev.txt` only on exit 0; on failure, stderr goes to `dev.error.txt` through `sed -E 's#postgres(ql)?://[^[:space:]]*#<url removed>#g'`.
  - Tests first: 6a's cases (tester's `helpers/parity.ts` turns `guards/parity.spec.ts` green; the builder's parity step turns the repo-config parity cases green) — seen turning green by: `--project=guards` and `npm run test:hooks`. The tester's `hosted` project (dev only) turns 6a's `playwright-projects` case green. The three `hosted/parity.spec.ts` titles have no test until 9a adds the 11-name case to `playwright-projects.test.mjs`; the rows themselves are proved on D3.
- [x] **6d · Sankar (owner) · create `parity_reader` and its secret (FR-9 step 4).**
  ```bash
  cd ~/Documents/pulsebay-command-centre          # the project folder
  git switch feat/00b-hosted-regression            # the 00b branch
  openssl rand -hex 32                             # makes a password (letters and digits only, safe in a URL); copy it, never paste it into chat
  ```
  In the Supabase dashboard, **pulsebay-cc-dev → SQL editor**, paste and run (put your password between the quotes):
  ```sql
  create role parity_reader login password '<generated>';
  alter role parity_reader set default_transaction_read_only = on;
  alter role parity_reader set statement_timeout = '30s';
  grant usage on schema supabase_migrations to parity_reader;
  grant select on supabase_migrations.schema_migrations to parity_reader;
  ```
  Then **Connect → Session pooler**: copy the URI, change the user to `parity_reader.jaqwsprupfztbsondmpc`, put your password in place of `[YOUR-PASSWORD]`, and add `?sslmode=require` at the end. Back in Terminal:
  ```bash
  gh secret set DEV_PARITY_DB_URL                  # paste the URI when asked, then Enter
  gh secret list                                   # now shows four DEV_ names; values stay hidden
  ```
  Tell Claude "parity reader ready".
  - Tests first: none — owner set-up; proved by D3.
- [x] **6e · Sankar (owner) · dispatch D3 (by the end of build day 7).** The same lines as 5a (`gh workflow run regression.yml --ref feat/00b-hosted-regression -f target=dev`, then `gh run watch`).
  - **Verifier proof:** the three parity rows pass with FR-4's detail annotations: row 1 `7 of 7 migrations`; row 2 `0 differences in <n> lines`; row 3 `0 differences in <n> lines` (AC-1 bullet 4), with any `; platform defaults: <k> differences (informational)` suffix logged for the architect (non-blocking). The five AC-2 projects still pass.
  - A psql connection error in `dev.error.txt` → `Blocked - needs architect` with the error (no URL); **no switch to option A**. Owner-only or deparse-only differences on every line → `Blocked - needs architect`; never an allowlist without Sankar's OK.
  - Tests first: none new — hosted run of 6c's tests.
  - **D3 result (run 48226846456, 2026-12-09):** row 1 pass; rows 2 and 3 fail on real dev drift (architect, "D3 parity drift"). Fixed by 6h and proved by 6i; 6e is ticked when 6i's run shows all three rows green.
- [x] **6h · Sankar (owner) · repair the dev drift D3 found (spec FR-9 steps 7–8).** Needs Sankar's OK for E1 (`migration repair` on dev, not covered by the standing `db push` OK) and his choice on E2 (drop `rls_auto_enable`, recommended; or E2b, an allowlist the tester builds). Dev only.
  1. In the Supabase dashboard, **pulsebay-cc-dev → SQL editor**, run FR-9 step 7(a)'s read-only query **first** and paste the two rows into the chat (no keys in them).
  2. Then in Terminal:
  ```bash
  cd ~/Documents/pulsebay-command-centre                                   # the project folder
  git fetch origin                                                          # get the latest branches from GitHub
  git switch feat/00b-hosted-regression                                     # the 00b branch (never a proof/ branch)
  git pull                                                                  # bring it up to date
  ls supabase/migrations                                                    # seven files, the last 20261208000007_service_role_grants.sql, no 2099… file
  cat supabase/.temp/project-ref                                            # must print jaqwsprupfztbsondmpc (dev); if not, run the next line
  supabase link --project-ref jaqwsprupfztbsondmpc                          # only if the line above wasn't dev; asks for dev's database password
  supabase migration list --remote                                          # all seven on both sides
  supabase migration repair 20261128000002 --status reverted --remote       # marks only this one as not applied on dev; changes no schema
  supabase migration list --remote                                          # now only 20261128000002 is local-only
  supabase db push --remote --include-all --dry-run                         # must list ONLY 20261128000002_audit_actor_and_reset_reason.sql; stop if anything else shows
  supabase db push --remote --include-all                                   # re-runs that file on dev; answer Y
  supabase migration list --remote                                          # all seven on both sides again
  ```
  If `migration repair` rejects `--remote` as an unknown flag, use `--linked` in its place (the same linked dev project); nothing else changes.
  **If the push reports an error:** stop, don't retry. Run `supabase migration repair 20261128000002 --status applied --remote` (puts the history row back; dev's schema is unchanged because the file is one transaction), then paste the error into the chat without the password → `Blocked - needs architect`.
  3. If E2 (drop) is chosen: in dev's SQL editor, run FR-9 step 8's SQL (the `select` first; use the name it prints in the `drop event trigger` line). Tell Claude "dev drift fixed".
  - Proof: 6i.
  - Tests first: none — owner action on dev; proved by 6i.
- [x] **6i · orchestrator · dispatch D3 again (Sankar's standing OK for dev dispatches).** `gh workflow run regression.yml --ref feat/00b-hosted-regression -f target=dev`, then `gh run watch`; summary copied to `evidence/D3-<run id>-attempt-1-summary.md` before any re-run.
  - **Verifier proof:** 6e's proof exactly: row 1 `7 of 7 migrations`, row 2 `0 differences in 558 lines`, row 3 `0 differences in 100 lines` (no suffix: D3 had 48 identical `platform-default` lines on each side), unless 6i's head changes the line counts, in which case the counts equal `reference.txt`'s. Under E2b instead of E2, the same zeros plus whatever informational wording the tester's change defines. Any other difference → architect.
  - Tests first: none new.
- [x] **6f · checkpoint · orchestrator, then planner (end of build day 7).** If parity row 2 ("no unrecorded objects") is not green on a dev dispatch by the end of build day 7, stop and ask Sankar to move row 2 to 00c, as agreed in advance (intent decision 12, spec "Size guardrails"). If he agrees:
  - planner: amend this plan (S10's expected rows drop row 2; Proof of done AC-4 says rows 1 and 3) and log the change under Deviations;
  - tester (`test:`, Sankar approves, a change to existing tests): drop row 2's hosted test and the name from the repo-config 11-name case (and, if already written, `playwright-projects` and the summary cases), to 10 names;
  - builder (`build:`): drop the name from `regression.yml`'s `--hosted-row` list;
  - orchestrator: a roadmap proposal adding row 2 to 00c's scope, applied on `main` with Sankar's OK.
  The comparator cases and the manifest line stay in 00b either way. Do not start S10 until he answers.
  - Tests first: none — checkpoint (orchestrator; date check against the session log).

- [x] **6g · tester · `test:` [CI] (Sankar-approved change to an existing test).** Raise `MIN_CHECKS` in `tests/db-junit.mjs` and `tests/tools/db-junit.test.mjs` to the new floor (191 + the new `ok` lines in `grants.sql` + the manifest line; one re-capture covering both, so the floor moves once), re-capture `tests/tools/fixtures/run-sh/pass.txt` from the first green CI `db` log after 6a lands (it then holds both `grants.sql` and the manifest line; 6c is not a [CI] step) (with `TESTS_FILE_MARKERS=1`, `@example.test` addresses only in CONTEXT lines), regenerate `short.txt` as floor − 1. Every assertion stays as strict; only numbers and captures change.
  - Verifier: `git diff` of `db-junit.test.mjs` shows only the constant line(s); `npm run test:hooks` green; [CI] `db` green with `passed` ≥ the new floor in `results-db`.
  - Tests first: none new — floor update; proof is the diff check plus `test:hooks` and [CI] `db`.

### S7 Hosted-only checks (build day 8)
- [x] **7a · tester · `test:`.** Synthetic recorded responses in `web/e2e/fixtures/hosted/*.json` (no real key or token) and `web/e2e/guards/hosted-checks.spec.ts`: each helper passes on the good response and fails on each bad one with its exact message, status asserted before body.
  - Tests first: `web/e2e/guards/hosted-checks.spec.ts` with `web/e2e/fixtures/hosted/*.json` — must fail with module not found: `../helpers/hosted-checks` (every case, including the sign-up-on, email-code-off and TOTP-off recorded responses that prove those three rows can fail). — seen failing by: `--project=guards`.
- [x] **7b · verifier, red check.**
  - Tests first: as 7a — every new case fails with module not found (no syntax errors); the existing `guards` cases still pass; count equals the cases written.
- [x] **7c · tester · `test:`.** `helpers/hosted-checks.ts` and `web/e2e/hosted/hosted.spec.ts` (six tests titled exactly as the FR-8 rows; Node `fetch` only; the OTP post only for `regression@pulsebay.in` with `create_user: false` and only when `E2E_TARGET=dev`).
  - Tests first: 7a's cases — seen turning green by: `--project=guards`. The hosted rows are proved on D4/D6.
- [x] **7d · verifier, green check.** Loop + `guards` + scope.
  - Tests first: none new — green check of 7a's cases.

### S8 Leads list paging, FR-10 (build day 8)
- [x] **8a · tester · `test:`.** Add the FR-10 paging cases to `web/src/staff/leads/data.test.ts` (S1a's characterization cases untouched): 2,014 rows with 300 ties and 14 nulls → all, each id once, in order; exactly 2,000 rows → 3 requests (offsets 0, 1000, 2000, last `[]`); 999 → 1 request; 0 → 1 request and `[]`; every request `order=next_followup.asc.nullslast,id.asc` and `limit=1000`, no `Prefer: count`; at most 1 in flight; second-page error rejects with its message; a lead moved between pages appears once.
  - Tests first: `web/src/staff/leads/data.test.ts` (FR-10 cases) — red today: 2,014 rows → **`expected 1000 to be 2014`**; exactly 2,000 → **`expected 1000 to be 2000`**; order/limit → the URL lacks `id.asc` and `limit=1000`; second-page error → resolves instead of rejecting. Green today **by design** (single request) and kept as guards on the paged code: 999 → 1 request, 0 → 1 request and `[]`, no `Prefer: count`, at most 1 in flight; their non-vacuity is checked in 8d by mutation. The moved-lead case depends on a second request, so its pre-8c result is logged as found (red or green) and its non-vacuity is the 8d de-dup mutation. — seen failing by: `cd web && npm test`.
- [x] **8b · verifier, red check.** Exact messages above; S1a cases still green.
  - Tests first: as 8a — the four red cases fail with exactly those reasons; the green-by-design cases are listed by name in the log.
- [x] **8c · builder · `build:`.** `useLeads` only, per FR-10: `LEADS_PAGE = 1000`, sequential `.range()` pages with the two-key order, stop after the first short page, de-dup by `id` keeping the first, errors through `must()`. Query key, `select("*")`, return type and every other hook unchanged.
  - Proof: loop green; [CI] `e2e` journeys unchanged and green; `git diff main...HEAD -- web/src | grep -v test` touches only `useLeads`.
  - Tests first: 8a's cases — seen turning green by: `cd web && npm test`.
- [x] **8d · verifier, green check [CI].**
  - Tests first: none new — 8a's cases green. Non-vacuity of the green-by-design cases, in a `/tmp` worktree of the 8c head: drop the stop-after-short-page rule → the 999 case fails; fetch pages with `Promise.all` → the in-flight case fails; remove the `id` de-dup → the moved-lead case fails. Log each exit code; the real checkout stays clean.

### S9 Speed data and measurement (build day 9)
- [x] **9a · tester · `test:`.** `web/e2e/guards/speed.spec.ts` (median, strict < 3,000, exact detail `median 1,840 ms (1,790 / 2,100 / 1,840); 2,014 rows`, exact truncation message, `missingNumbers`, the run-scope speed-lead rule); `tests/tools/playwright-projects.test.mjs`, adding to 6a's case (`speed-data` per target and `globalTimeout` per target; `hosted` titles = the 11 FR-8 names = the 11 names in `regression.yml`); `tests/tools/fixture-hygiene.test.mjs`.
  - Tests first: `web/e2e/guards/speed.spec.ts` must fail with module not found: `../helpers/speed`; `tests/tools/playwright-projects.test.mjs` must fail because `speed-data` isn't a project on dev, `globalTimeout` is 12 min (expected 25 min on dev), and the `hosted` titles are 9 of the 11 FR-8 names (the two speed rows are missing until `hosted/speed.spec.ts`). `tests/tools/fixture-hygiene.test.mjs` passes today (policy check); its proof is the verifier's negative control (a temp file with `x@pulsebay.in` makes it fail). — seen failing by: `--project=guards` and `npm run test:hooks`.
- [x] **9b · verifier, red check** (plus the fixture-hygiene negative control in a `/tmp` worktree).
  - Tests first: as 9a — seen failing by the two commands above; the negative control's exit code logged.
- [x] **9c · tester · `test:`.** `helpers/speed.ts`; `e2e-speed@example.test` in `users.ts` (not in `roleKeys`) and created by `reset.ts`; the speed-lead rule in `run-scope.teardown.ts`; `web/e2e/speed/speed-data.setup.ts` (via `create_lead` and `log_lead_activity` with the staff fixture's token, concurrency 4, resumable); `web/e2e/hosted/speed.spec.ts` (completeness before the ready wait, in-page `performance.now()`); `playwright.config.ts` `speed-data` project (dev only, depends on `auth`), `hosted` depends on `auth` and `speed-data`, `globalTimeout` 25 min on dev.
  - Tests first: 9a's cases — seen turning green by: `--project=guards` and `npm run test:hooks`; [CI] `e2e` still green (local target lists no `speed-data`/`hosted`).
- [ ] **9d · Sankar (owner) · dispatch D4.** As 5a. The first `speed-data` run adds 5–10 minutes (2,000 made-up leads, kept on dev).
  - **Verifier proof:** `speed-data` annotation `created 2000 leads, 2000 activities; 2000 present` (or the remainder); both speed rows pass with medians and `2,000+` rows in the detail; the six hosted rows pass; the parity rows still pass. A speed fail from runner distance (spec Risks) goes to Sankar; the threshold is never loosened silently.
  - Tests first: none new — hosted run of S7 and S9.
  - **Attempt 1 ran (2026-12-09, annotated by the planner):** run 48261372947 on 6455bc2, evidence `evidence/D4-48261372947-attempt-1-summary.md`. `speed-data`, the six hosted rows and the three parity rows passed (`7 of 7 migrations`); **both speed rows failed** (leads list median 9,164 ms, Home 8,894 ms; 2,018 rows). Cause: the RLS policy helpers make the planner re-run the `lead_activities` aggregate once per lead (architect, "D4 speed failure"). Sankar decided to fix it inside 00b with a second migration (database only). This box stays **unticked**; its proof moves to **9k** (D4 attempt 2, a new dispatch), and the orchestrator ticks 9d and 9k together when 9k passes. Do not re-run 48261372947.

**S9e–9k: RLS policy InitPlans, spec FR-11 (added 2026-12-09; about 1 build day, build day 10; S10 and S11 move one day later).** Local DB checks are now possible on this box: a throwaway Postgres 16 container (`docker run -d --rm --name pb-cctest -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:5433:5432 postgres:16`, then `cd web && PGHOST=127.0.0.1 PGPORT=5433 npm run test:db`, then `docker stop pb-cctest`). The PR `db` job stays the proof of record ([CI]). From 9e's push until 9g's, the PR `db` job and `all-green` are red by design (accepted interim red). No dev dispatch between the 9g push and 9j: until `000008` is on dev, parity row 1 would read `7 of 8` and row 2 would list the 38 policy lines.

- [x] **9e · tester · `test:` [CI].** One new DB check file (`tests/rls.sql` unless the tester names it otherwise), added to `tests/run.sh`'s loop after `tests/grants.sql`, statement-isolated as `grants.sql` (every `set role` followed by its own `reset role`), made-up `@example.test` data only, everything written inside rolled-back blocks. In this order:
  1. **Who-sees-what matrix (characterization; passes before and after).** Row counts per persona for all 19 RLS tables plus `lead_overview`, `current_tariffs` and `current_billing_models`. Personas: no claims, aal1 staff, aal2 super admin, aal2 staff, aal2 landlord (one location), aal2 disabled staff, aal2 user not in `staff_users`. Expected counts come from the rules, not from a run: super admin all; staff all but `staff_invites` and `audit_events`; landlord only its own `staff_users` row, its own `staff_user_locations`, its own `locations`, nothing else (no leads, settings or KYC); aal1 and unknown nothing; disabled staff only its own `staff_users` and `staff_user_locations` rows (spec FR-11 item 1). Restate (or point to `grants.sql`) that `authenticated` has no insert, update or delete on any `public` table.
  2. **Every-policy form check.** Every policy on a `public` table calls `is_aal2`, `is_staff`, `is_super`, `is_landlord` or `auth.uid` only inside `( SELECT … )` (from `pg_policies`); it reports `<k> of 38`. It also guards future tables (04's approvals table).
  3. **Lead-page plan check.** In a rolled-back block, 2,018 made-up leads with one `call`/`no_answer` activity each (D4's shape; `E2E Speed Co NNNN`-style names, `@example.test` addresses), `analyze`, then as aal2 staff `explain (analyze, format json)` the FR-10 page query (`select * from lead_overview order by next_followup asc nulls last, id asc offset 0 limit 1000`). Asserts no plan node over `lead_activities` runs more than once (loops = 1 for the `act` aggregate). A timing bound is optional and only if the tester judges it stable on CI (architect: today ~1.3 s, after ~50 ms locally).
  - Tests first: `tests/rls.sql` + `tests/run.sh` — must fail because `000008` doesn't exist: check 1 prints `ok` for every persona × relation on today's seven migrations (it is the before half of "unchanged"); check 2 fails with **`0 of 38`** policies in the `(select …)` form; check 3 fails with the `act` aggregate at **2,018 loops**. Under `run.sh`'s `ON_ERROR_STOP=1` the run stops at check 2, after the 203 existing checks and check 1's lines. If check 1 is red on today's migrations: the expected counts are wrong (tester fixes them against the rules) or a real rule gap (`Blocked - needs architect`); never fit the counts to the output. — seen failing by: local `test:db` (Postgres 16 container) and [CI] the PR `db` job log.
- [x] **9f · verifier, red check [CI].** Local: start the container above, `cd web && PGHOST=127.0.0.1 PGPORT=5433 npm run test:db` → the 203 existing checks and every check-1 line `ok`, then check 2's `0 of 38` error and the stop. To see check 3's red too, in a scratch worktree of the 9e head (removed afterwards; the real checkout stays clean), run the new file with `ON_ERROR_STOP=0` and confirm check 3 fails naming 2,018 loops and nothing else in the file is red. Non-vacuity of check 1 in the same scratch worktree: change one policy (for example `staff_invites_read` to `is_staff()`) in a throwaway migration copy → the matrix fails naming `staff_invites` for aal2 staff. [CI]: the PR `db` job shows the same first red (check 2) after the same `ok` lines. Scope: test paths only, the new file and `run.sh`; no `@pulsebay.in` or real names. Any other red → `Blocked - needs tester` (wrong test) or `architect` (rule gap).
  - Tests first: as 9e — seen failing by: local `test:db`, the scratch `ON_ERROR_STOP=0` run, and [CI] PR `db`.
- [ ] **9g · builder · `build:` [CI].** Write `supabase/migrations/20261209000008_rls_policy_initplans.sql` with the spec FR-11 (RLS policy InitPlans) migration block exactly (copy the spec block; do not retype; the exact file name is the one in FR-11). Nothing else changes: no function, grant, view, table, app or workflow file.
  - Proof: local `test:db` green (container), then [CI] `db` green with every check in the new file `ok` (`38 of 38`, loops = 1), `ok  every migration ran a second time without error`; `e2e` green on the local stack with the journeys unchanged; `all-green` green. Verifier byte-diff: `diff <(awk '/^### FR-11 /{f=1} f&&/^```sql$/{g=1;next} g&&/^```$/{exit} g' sdlc/features/00b-hosted-regression/spec.md) supabase/migrations/*000008_rls_policy_initplans.sql` prints nothing.
  - Tests first: 9e's checks 2 and 3 (red since 9e) — seen turning green by: local `test:db` and [CI] `db`; check 1 still green (the after half of "unchanged").
- [x] **9h · tester `test:` (if the floor rises), then verifier, green check [CI].** Floor: if the new `ok` lines take `db` above 203, the tester raises `MIN_CHECKS` in `tests/db-junit.mjs` and `tests/tools/db-junit.test.mjs` to 203 + the new `ok` lines, re-captures `tests/tools/fixtures/run-sh/pass.txt` from the first green CI `db` log after 9g (with `TESTS_FILE_MARKERS=1`, `@example.test` addresses only in CONTEXT lines) and regenerates `short.txt` as floor − 1, exactly as 6g (a Sankar-approved change to an existing test: only numbers and captures change, every assertion stays as strict). The orchestrator then moves the floor text in `CLAUDE.md` and `.claude/agents/sdlc-verifier.md` to the new number. Verifier: loop + local `test:db` with `passed` ≥ the new floor and the run-twice line + [CI] full PR run green (`db` `passed` ≥ the floor in `results-db`, `e2e` 23/23) + scope checks: `git diff` of `db-junit.test.mjs` shows only numbers and capture-forced lines; the "Must not change" commands print only the allowed lines (`supabase/migrations` = `000007` and `000008`); the builder touched no test path and the tester no source.
  - Tests first: none new — green check of 9e; the floor change is proved by the diff check, `test:hooks` and [CI] `db`.
- [x] **9i · reviewer (read-only) · security review before the dev push.** Read the `000008` file against FR-11 and the policies it replaces in migrations 1, 3 and 4: every one of the 38 policies keeps its name, restrictive or permissive kind, command and roles; only `using` changes; each helper is wrapped as `(select public.fn())` and `auth.uid()` as `(select auth.uid())`; `can_see_location(id)` stays per row; no `with check` added or dropped; no grant, function, view or table change; one transaction, idempotent on a second run. Confirm 9e's matrix covers every persona, including landlord (never leads, settings or KYC), aal1 and disabled staff. Verdict in the session log. An "Important" finding stops 9j and goes to the architect.
  - Tests first: none — review gate before a permanent action.
- [x] **9j · Sankar (owner) · push the policy migration to dev.** Only after 9i passes and Claude says "ready for the dev push". On this Ubuntu box:
  ```bash
  cd ~/projects/pulsebay-command-centre                     # the project folder on this computer
  git fetch origin                                           # get the latest branches from GitHub
  git switch feat/00b-hosted-regression                      # the 00b branch (never a proof/ branch)
  git pull                                                   # bring it up to date with the reviewed migration
  ls supabase/migrations                                     # the last two files must be 20261208000007_service_role_grants.sql and the …000008_rls_policy_initplans.sql file, with no 2099… file
  cat supabase/.temp/project-ref                             # must print jaqwsprupfztbsondmpc (dev); if not, run the next line
  supabase link --project-ref jaqwsprupfztbsondmpc           # only if the line above wasn't dev; asks for dev's database password
  supabase migration list --remote                           # dev shows the seven applied migrations; …000008 only on the local side
  supabase db push --remote --dry-run                        # must list only the …000008_rls_policy_initplans.sql file; stop if anything else shows
  supabase db push --remote                                  # apply it to dev; answer Y
  supabase migration list --remote                           # all eight now show on both sides
  ```
  **If `supabase db push --remote` reports an error:** stop, don't retry, and paste the error into the chat without the password. Claude logs `Blocked - needs architect`. FR-11 runs in one transaction, so dev is unchanged; `supabase migration list --remote` must still show `000008` on the local side only. Only then may FR-11's text be corrected (architect amendment, Sankar's OK), because it never ran on a hosted project. Tell Claude "policy migration pushed to dev".
  - Proof: the pasted last `migration list --remote` shows eight migrations on both sides; 9k's parity rows confirm it on dev.
  - Tests first: none — owner action; proved by 9k's parity rows.
- [ ] **9k · Sankar (owner) · D4 attempt 2 (a new dispatch, not a re-run).** After 9j. A re-run of 48261372947 would test the old commit 6455bc2, whose migration files no longer match dev, so start a new run:
  ```bash
  cd ~/projects/pulsebay-command-centre                                    # the project folder on this computer
  git fetch origin                                                          # get the latest branches
  git switch feat/00b-hosted-regression                                     # the 00b branch
  git pull                                                                  # bring it up to date (includes …000008)
  gh workflow run regression.yml --ref feat/00b-hosted-regression -f target=dev   # a new dev run on the 00b code; never `gh run rerun 48261372947`
  gh run watch                                                              # follow it; pick the Regression run if asked
  ```
  If the run says dev is paused: Supabase dashboard → **pulsebay-cc-dev** → **Restore**, wait until healthy, then run the last two lines again. Tell Claude "D4 attempt 2 done".
  - **Verifier proof:** `headBranch` `feat/00b-hosted-regression`, `event` `workflow_dispatch`, `headSha` = branch head (holding `000008`); the orchestrator commits the summary as `evidence/D4-<run id>-attempt-1-summary.md` before any re-run. Parity rows: `8 of 8 migrations`, `0 differences in <n> lines`, `0 differences in <n> lines`; the six hosted rows pass; `speed-data` says `created 0 leads, 0 activities; 2000 present`; the five suite projects pass with hashes and run scope ok; **both speed rows pass**, and the verifier records both medians and their three timings.
  - **Follow-up rule (Sankar, 2026-12-09):** if both medians are under 2,500 ms, 9d and 9k are done and S10 is next. If either median is 2,500 ms or more (passing or not), stop: `Blocked - needs architect` to set out the second improvement (fewer columns in the leads read, or one larger request with PostgREST "Max rows" and `LEADS_PAGE` raised), Sankar picks, and the planner adds the steps. Either median at 3,000 ms or more means AC-6 stays open until that improvement lands. The 3,000 ms threshold is never changed. A failure for another reason (hosted rate limit, paused dev) is re-dispatched as in 5a; a failing test is never retried into green.
  - Tests first: none new — hosted run of S7, S9 and FR-11 on dev.

### S10 D5, proof P1 (`proof/00b-parity-hosted`, never merged) [hosted] (build day 10)
- [ ] **10 · orchestrator, builder `build:`, tester `test:`, then Sankar.** Orchestrator: branch from the feature head. Builder: add `supabase/migrations/20991231000099_parity_proof.sql` (only `create index if not exists zz_parity_proof_idx on public.holidays (name);`) and a proof-only `regression.yml` step on the reference, before the manifest: `drop index public.business_events_type_idx; revoke select on public.audit_events from service_role;`. Tester: admin function name `admin-parity-proof-missing`; RLS staff control expects 0 rows; SMTP address `nobody-p1@example.test`; speed limit 1 ms. Orchestrator: push (no PR). Sankar:
  ```bash
  cd ~/Documents/pulsebay-command-centre                                  # the project folder
  git fetch origin                                                         # get the proof branch
  git switch feat/00b-hosted-regression                                    # stay on the 00b branch; NEVER switch to the proof branch and NEVER run supabase db push for it
  gh workflow run regression.yml --ref proof/00b-parity-hosted -f target=dev   # the proof run; dev itself is not changed
  gh run watch                                                             # follow it; it is meant to fail
  ```
  - **Verifier proof, recorded verbatim:** row 1 detail `8 of 9 migrations` (`files.txt` holds the eight real versions, `000008` included, plus the plant; amended 2026-12-09) with exactly 1 difference (`20991231000099` "not applied on dev"); row 2 detail `2 differences in <n> lines`, exactly the 2 (the `index holidays.zz_parity_proof_idx …` line "missing on dev" and `index business_events.business_events_type_idx …` "on dev only"); row 3 detail `1 difference in <n> lines` (plus `; platform defaults: <k> differences (informational)` when k > 0), exactly the `grant relation audit_events to service_role: SELECT` line "on dev only"; admin, RLS and SMTP rows fail as planted; both speed rows fail naming their medians. Any other line is a finding for the architect. Then the orchestrator runs `git push origin --delete proof/00b-parity-hosted`, and the verifier runs `git ls-remote origin 'refs/heads/proof/*'` (prints nothing once every proof branch is deleted, at feature end at the latest) and re-runs the `supabase/migrations` "Must not change" diff (only `20261208000007` and the `000008` policy file). D6's row 1 reading `8 of 8 migrations` (S11a) is the proof that dev never received `20991231000099`.
  - Under the 6f fallback: rows 1 and 3 only, as above.
  - Tests first: none new — non-vacuity proof of S6, S7 and S9's tests against dev.

### S11 Closing evidence on the final code (build days 10–11)
- [ ] **11a · Sankar (owner) · dispatch D6 (AC-4/5/6 together).** As 5a, on the feature branch's final code. Then check the `regression@pulsebay.in` mailbox and tell Claude the time the sign-in code email arrived (AC-5, once).
  - **Verifier proof:** every suite row and all 11 hosted rows `pass` on this one run (10 under the fallback); parity row 1 reads `8 of 8 migrations` (dev has `000008` and never received the P1 plant); `speed-data` says `created 0 leads, 0 activities; 2000 present` (AC-6 idempotency); AC-8: the non-fixture hash unchanged. If any later commit (Stage 5 fixes) touches `web/e2e/**`, `regression.yml`, `scripts/regression-summary.mjs`, `web/src/**` or `web/package*.json`, Sankar repeats this dispatch and the verifier repeats the proof.
  - Tests first: none new.
- [ ] **11b · Sankar (owner) · Actions minutes check before merge.** github.com → the account that owns `pulsebay-command-centre` → **Settings → Billing and licensing → Usage**, filter Actions. Tell Claude this month's total. If the month's projection (about 1,100 of 2,000 by the spec's estimate) looks tight, say so before merging.
  - Tests first: none — owner billing check; no code or test behaviour.
- [ ] **11c · verifier, then orchestrator · timing and AC table.** Median of the last 3 completed `code=true` PR runs ≤ 10:00 (00a S14 method); `git diff main...HEAD --stat` AC-8 checks; the AC → test → result table with run URLs (and job ids for earlier attempts) into the PR body; the verifier checks every cited attempt has its summary copy in `evidence/` (FR-3 N2c rule 3). The PR stays a draft until the Stage 4 gate, then Stage 5 (reviewer). **Sankar merges.**
  - If the median is over 10:00: `Blocked - needs architect` with the levers; no silent tuning.
  - Tests first: none — evidence assembly from runs already made (AC-8 timing, AC table).

### S12 After merge, on `main` (post-merge; nothing here can run before the merge)
- [ ] **12a · Sankar (owner) · prove the failure email (AC-7).**
  ```bash
  cd ~/Documents/pulsebay-command-centre                                  # the project folder
  git switch main                                                          # the main branch
  git pull                                                                 # includes the merged 00b
  gh workflow run regression.yml --ref main -f target=dev -f prove_failure_email=true   # a run that fails on purpose before reading any secret
  gh run watch                                                             # it fails at its first step
  ```
  Tell Claude the time the failure email arrived.
  - **Verifier proof:** conclusion `failure`; `gh run view <id> --json jobs` shows the deliberate step failed and `actions/checkout` never ran; arrival within 15 minutes of `updatedAt`; `git log -L '/cron:/,+1:.github/workflows/regression.yml' main` names Sankar's merge (the scheduled-run email route; accepted limit, spec question 6).
  - Tests first: none — post-merge owner dispatch; the deliberate-failure step's placement is already locked by S4a's repo-config cases.
- [ ] **12b · verifier · 3 scheduled runs (AC-7, after merge).** `gh run list -w regression.yml --event schedule --json databaseId,createdAt,conclusion,updatedAt` shows 3 consecutive runs created between 20:30 and 21:00 UTC, each with its artifact (download each `summary.md` within its 30 days, for 12c), and no overlap with any dispatch in the window. A failing scheduled run is logged and triaged (it is also the first real proof of the scheduled email route).
  - Tests first: none — after-merge evidence; the cron line and concurrency group are locked by S4a's repo-config cases.
- [ ] **12c · orchestrator (with Sankar's OK) · docs on `main`.** The spec's "Proposed architecture changes" to `architecture.md` (decision-log rows dated at merge), the roadmap (00b shipped; schema lock released, its wording first noting the second migration `000008_rls_policy_initplans`; row 2 added to 00c if 6f moved it), the 3 scheduled runs' summaries as `sdlc/features/00b-hosted-regression/evidence/S12b-<run id>-attempt-1-summary.md` (FR-3 N2c rule 3), and the final session log. Sankar merges the docs PR.
  - Tests first: none — docs only (the docs-only CI path).

## Risks
**Riskiest steps (self-critique)**
1. **S2c–2f (the grants migration and its dev push) — R1.**
   - What could break: a missing grant (the e2e harness or a hosted path needs a privilege the local derivation missed, for example through a trigger, default or FK that behaves differently on hosted); a grant the platform owns that `postgres` can't revoke (a `supabase_admin` grantor, a warning, not an error); prod later inheriting a mistake, because migrations can't differ per environment.
   - Mitigation: the derivation table re-checked against `web/e2e/**`; check 6 tests real behaviour as `service_role`; the PR `e2e` job proves sufficiency on the local stack before the push (2c); the reviewer reads the file before the push (2e); Sankar's `--dry-run` shows only this file; the read-only query after the push; parity row 3 on D3.
   - Rollback: **the file can never be edited once pushed to dev.** (Exception: if the push itself errors, FR-1's one transaction leaves dev unchanged; when `migration list --remote` still shows `20261208000007` as local-only, FR-1's text may be corrected with the architect's amendment and Sankar's OK; see 2f.) Once applied, a wrong or incomplete grant is fixed by a **new, additive follow-up migration** named `<YYYYMMDD>000009_service_role_grants_fix.sql` (`000008` is now the policy migration; next free number) (the date it is written; never the rejected `parity_manifest` slug). `run.sh` replays migrations in file order, so `000007`'s revoke-all followed by the fix's grants stays safe to run twice. It needs the architect to amend FR-1, Sankar's OK, and the schema-lock text on `main` widened beyond "single grants migration" (orchestrator, roadmap). `tests/grants.sql` changes with it, test first. The app is not affected in the meantime: it never uses the service key, and the `admin` function only calls `auth.admin.*` and `apply_invite_for_existing` (still granted). Only regression runs on dev go red until the fix is pushed. Staging and prod don't exist yet, so nothing else carries the mistake. Never fix it by hand in dev's SQL editor (that is unrecorded drift that parity would then report).
2. **S6 (parity on dev) — R2.**
   - What could break: Supavisor refuses `parity_reader.<ref>` from GitHub runners; the local CLI stack and dev differ in owners, deparse or function defaults (PUBLIC EXECUTE), making row 2 or 3 red on every line; the reference stack start eats the timeout.
   - Mitigation: the manifest line in PR CI catches SQL errors and non-determinism before the first dispatch; `dev.error.txt` makes a connection failure a clear row failure; the day-7 checkpoint (6f); `Blocked - needs architect` for any systematic difference, never an allowlist.
   - Rollback: the role and secret are outside the migrations. Sankar can `drop role parity_reader;` in dev's SQL editor and `gh secret delete DEV_PARITY_DB_URL`. Row 2 moves to 00c under the agreed fallback.
3. **S9d (2,000 speed leads written to hosted dev) — R3.**
   - What could break: the data step writes untagged or wrongly owned rows; the run-scope rule is too loose; the speed rows fail from runner distance rather than app speed; Home or the leads list on dev becomes slow for Sankar's manual testing.
   - Mitigation: `create_lead` with the staff token (all rules run); the run-scope speed rule proven in `guards`; `@example.test` only; resumable and idempotent (proved on D6); the before/after and end-of-run hashes protect non-fixture rows; the paging fix lands before the first speed dispatch (S8 before S9).
   - Rollback: history is append-only and there is no purge, so the 2,000 leads stay (accepted by intent decision 8). A speed fail goes to Sankar to decide on the 3 s threshold or a closer runner; never a silent loosening.

4. **S9g–9k (the RLS policy migration and its dev push) — R4, added 2026-12-09.**
   - What could break: a rewritten `using` expression that widens or narrows who sees what (for example a landlord seeing leads, or staff losing a table); a policy missed, leaving mixed state; dev on Postgres 17 planning differently from CI's 16; the fix not being enough, because the remaining ~2.3–2.6 s is network from the US runner (architect's estimate).
   - Mitigation: 9e's who-sees-what matrix, written from the rules and green before the change; the every-policy form check (38 of 38, and future tables); the plan check on 2,018 made-up leads; the byte-diff against FR-11; the run-twice line; the reviewer before the push (9i); Sankar's `--dry-run` shows only `000008`; D4 attempt 2's parity rows (`8 of 8`, policy lines identical to the reference); the ≥ 2,500 ms follow-up rule in 9k.
   - Rollback: once pushed, `000008` can never be edited. A wrong policy is fixed by a new additive migration (`000009` or later) that alters the policies again, with the architect's amendment, Sankar's OK, a test first in the S9e file, and its own dev push. If the push errors, dev is unchanged (one transaction) and FR-11's text may be corrected first (see 9j). Never hand-edit policies in dev's SQL editor (parity row 2 would then report the drift).

**Other risks**
- **P1's migration-file plant** sits in `supabase/migrations` on a pushed branch. A `supabase db push --remote` from that branch would apply `20991231000099` to dev (unrecorded drift, and a migration that can never be removed). Mitigation: Sankar's sequences never switch to a proof branch; S2f's `ls` check; the orchestrator deletes the branch right after D5.
- **Hosted rate limit** (about 30 verifications per 5 minutes): one lane per target; wait for each dispatch to finish; P2's two attempts and D1's two attempts are run one after the other.
- **Dev paused**: "Check dev is up" fails early with the restore message (5a).
- **Postgres 16 in CI vs 17 on dev**: the shim handles `MAINTAIN`; logged as known debt by the architect.
- **Actions minutes**: about 1,100 of 2,000 a month (inference); 11b checks before merge. Running out stops PR CI as well.
- **Interim hosted-row failures** on D1 and D3 could be read as regressions. They are listed above and judged per step.
- **Password characters**: `openssl rand -hex 32` (URL-safe), now FR-9 step 4 (architect, 131470a).
- **Dispatch between 9g and 9j**: parity row 1 would read `7 of 8 migrations` and row 2 would list 38 policy differences, because the reference is built from the files. Not a regression; no dispatch is planned in that window.
- **Speed rows on dev never shown red for truncation**: the Test strategy mentions a pre-paging speed dispatch red with `list truncated: 1000 of 2014 rows`, but its own test-first order (item 3) puts the paging fix before the first speed dispatch, which this plan follows. The truncation message is proven by `guards/speed.spec.ts` and FR-10 by `data.test.ts`; non-vacuity of the speed rows on dev comes from P1's 1 ms limit.

## Proof of done
| AC | Test / evidence | Step |
|---|---|---|
| 1 Grants | `tests/grants.sql` red at check 0 in the PR `db` job and exactly 0, 1, 5, 6a in G1; green after FR-1; G2 negative controls; PR `e2e` green on the local stack with only the FR-1 grants; parity row 3 = 0 differences on dev | S2, S6e |
| 2 First green dev run, N2 | D1 (run 48089940294): `guards`, `fixtures`, `auth`, `e2e`, `smoke` pass, hashes and run scope ok; attempt 1 = job 147560528602's log + `evidence/D1-48089940294-attempt-1-summary.md` (its 30-day artifact was deleted by the re-run, FR-3 N2c); attempt 2 with `<id>-2`, `regression-evidence-dev-attempt-2` (ID 16186916328) + `evidence/D1-48089940294-attempt-2-summary.md`; P2 leftover clean-up; `guards/run-tag.spec.ts`, `guards/scheduled-prices.spec.ts`, `prices.spec.ts` N2b clean-up; `regression@pulsebay.in` in the non-fixture snapshot | S0b, S2f, S3, S4, S5 |
| 3 Guards not vacuous | `web/e2e/fixtures/guard.spec.ts` (`guardBuild`, run scope on dev, fixtures and smoke child runs, 0 fetch calls); `tests/tools/build-target.test.mjs` (incl. unparsable URL → `""`) | S1b, S3 |
| 4 Parity | `web/e2e/guards/parity.spec.ts` (comparator, FR-4 detail annotations); `tests/parity/manifest.sql` + `tests/run.sh` manifest line (with its built-in missing-section control); `repo-config.test.mjs` parity-step cases; `playwright-projects.test.mjs` `hosted`-only-on-dev case; D3 three rows green; D4 attempt 2 three rows green with `8 of 8 migrations`; P1 exact rows, row 1 `8 of 9 migrations` (rows 1 and 3 only under the 6f fallback); D6 row 1 `8 of 8 migrations` | S6, S9k, S10, S11a |
| 5 Hosted-only checks | `guards/hosted-checks.spec.ts` (recorded responses); six rows green on D4/D6; admin, RLS, SMTP red on P1; Sankar's email-arrival note | S7, S9d, S10, S11a |
| 6 Speed | `web/src/staff/leads/data.test.ts` (characterization, then paging red → green, 8d mutations); `web/e2e/guards/speed.spec.ts` (median, threshold, truncation message, speed-lead rule); FR-11 DB checks (who-sees-what matrix green before and after; `0 of 38` → `38 of 38` policy form; lead-page plan 2,018 loops → 1); D4 attempt 1 red (run 48261372947, 9,164 / 8,894 ms, evidence kept); both speed rows green on D4 attempt 2 (medians recorded; ≥ 2,500 ms on either triggers the follow-up rule) and D6; `created 0` on D4 attempt 2 and D6; both red on P1 | S1a, S8, S9, S9d, S9e–9k, S10, S11a |
| 4/5/6 together | D6: every suite row and all 11 hosted rows `pass` on one run (10 under the fallback) | S11a |
| 7 Nightly, failure email | `tests/hooks/repo-config.test.mjs` workflow cases (schedule, concurrency, `prove_failure_email`, timeout, `|| 'dev'`); `tests/tools/playwright-projects.test.mjs`; `prove_failure_email` dispatch with the arrival time; 3 scheduled runs on time, no overlap (**after merge**) | S4, S9, S12a, S12b |
| 9 RLS helpers once per statement (spec AC-9, FR-11; added 2026-12-09) | the S9e DB checks: who-sees-what matrix green before and after; policy form `0 of 38` → `38 of 38`; lead-page plan `act` aggregate 2,018 loops → 1; run-twice line; reviewer 9i; dev push 9j; D4 attempt 2 parity `8 of 8` with 0 differences and both speed rows green | S9e–9k |
| 8 No regressions | PR median ≤ 10:00; all existing DB checks and e2e journeys green, no `expect` removed; FR-11's who-sees-what matrix unchanged across `000008` (S9e–9h); S1 characterization of `data.ts` and `vite.config.ts` stays green; `tests/tools/db-junit.test.mjs` at the new floor; `regression-summary.test.mjs` FR-8 cases and the `no-hosted-row.md` golden; end-of-run re-hash (`guard.spec.ts` cases, then every dev run); `fixture-hygiene.test.mjs`; "Must not change" diffs; `test:hooks` floor | S1, S3, S4, S6g, S9, S11a, S11c, every step |

**Orchestrator-only throughout:** every `git push` (feature and proof branches), pushing the S0a merge (7eb7ebf), opening the draft PR and the `proof/00b-grants-controls` draft PR, deleting proof branches, ticking this plan. **Sankar alone:** the dev pushes (2f, 9j), the mailbox invite and email setting (0b), `parity_reader` and its secret (6d), every dispatch and re-run (D1, D1 attempt 2, P2 ×2, D3, D4 attempts 1 and 2, P1, D6, the failure-email run), the minutes check (11b), every gate and the merge.

## Note for the architect's plan review
All three **accepted** by the architect (131470a): the row-3 wording is now FR-4's "Detail annotations" list; `-hex 32` is in FR-9 step 4; the third proof branch stands with the conditions in 2b. Kept below for the record.
- **Parity row 3 detail with platform defaults (tester's open wording item, carried from the Test strategy).** The tester chose the join `0 differences in <n> lines; platform defaults: <k> differences (informational)` (`<n>` counts only `grant` and `default` lines; no suffix when `<k>` = 0; a failing row 3 keeps the suffix and never lists the platform lines among its differences). FR-4 fixes only the suffix text. The comparator cases in 6a assert this exact string, so object now if a different join is wanted; otherwise it becomes the interface.
- **`openssl rand -hex 32` instead of `-base64 32`** in FR-9 step 4 (see Risks): confirm.
- **Third proof branch `proof/00b-grants-controls`** for the G1 red list and the G2 negative controls (the workspace has no Postgres): confirm.

## Deviations from plan
- 2026-12-08 · S5b (architect, 5b evidence blocker): "Re-run all jobs" deleted attempt 1's artifact `regression-evidence-dev` (ID 16181083764) on run 48089940294, so 5b's "attempt 1's artifact still listed" clause could not hold. Spec FR-3 N2c amended (no workflow or test change): earlier attempts are evidenced by their job logs (90 days) and by `summary.md` copies committed to `evidence/` before any re-run; failed runs are re-run with `--failed`. 5b's proof, 5c's sequence (split, with `--failed`), the Hosted-proof rule, 11c, 12b, 12c and Proof of done AC-2 amended; new step 5d fixes two false sentences (README, a `regression.yml` comment). Under Sankar's technical pre-approval.
- 2026-12-08 · S3c (tester, 7651c46): `web/e2e/helpers/service.ts` changed but was not listed in "Files that change". `protectedSnapshot` also returns `nonFixtureEmails`, which is kept in memory only, for the dev `regression@pulsebay.in` check that the 3c step requires. It is a test path, nothing in it is weakened, and the verifier found it at 3e. Added to "Files that change" by the orchestrator under Sankar's technical pre-approval.

- 2026-12-09 · S6c (builder): the "Wait for reference Supabase" step (FR-7 step 5) has the same script as `ci.yml`'s wait but `continue-on-error: true`, so a reference stack that fails to start doesn't stop the dev regression; the parity step then writes no `reference.txt` and the three parity rows fail with "reference.txt is missing" (FR-4: rows fail with the reason). The parity step also writes `reference.txt` through a temp file moved into place only on exit 0 (tester 6c handoff), and runs `psql --version || sudo apt-get install -y postgresql-client` (FR-7).
- 2026-12-09 · S6c (tester, 828dd8c): `tests/hooks/production-gate.test.mjs` changed but was not listed in "Files that change". The "node missing from PATH" case failed about 1 run in 5 under load with `the hook did not run (EPIPE)` (found by the verifier at 6b; pre-existing since 24b1e8e). `runHook` now tolerates EPIPE only with a non-null exit status and no signal; every caller's exact exit-code and stderr assertions are unchanged (equally strict, verifier 6c). Added to "Files that change" by the orchestrator under Sankar's technical pre-approval, as at 3e.
- 2026-12-09 · S6g (tester, 43c5fe3): 6g's proof says the `db-junit.test.mjs` diff shows "only the constant line(s)". It also moves the capture-derived counts 190 → 202 (with their titles and one comment) and adds `tests/grants.sql` and `tests/parity/manifest.sql` to the exact classnames `deepEqual`. Each is forced by the new capture and still exact (verifier 6g), which fits the step's "only numbers and captures change". The floor text in `CLAUDE.md` and `sdlc-verifier.md` moves to ≥ 203 in the same feature (docs follow the change).
- 2026-12-09 · S6e (architect, D3 parity drift): D3 failed rows 2 and 3 on real dev drift (`20261128000002` recorded but not in effect; Supabase's `rls_auto_enable()` on dev). New owner step 6h (spec FR-9 steps 7–8: `migration repair --status reverted` + `db push --remote --include-all` of the unchanged file; drop `rls_auto_enable` if Sankar picks E2) and 6i (D3 again). No new migration, no test or workflow change, schema lock unchanged. 6f not triggered: the cause is known and the fix is one owner sequence; the day-7 checkpoint stands as written.
- 2026-12-09 · S9d (planner, after architect "D4 speed failure" and Sankar's D4 speed decisions): D4 attempt 1 (run 48261372947) failed both speed rows (9,164 / 8,894 ms) on an RLS planner misestimate, not on paging or the network. Sankar widened 00b's schema lock to a second migration, `…000008_rls_policy_initplans.sql` (spec FR-11 (RLS policy InitPlans)), database fix only. New steps 9e–9k (tester DB checks, red, migration, green and floor, review, Sankar's dev push, D4 attempt 2 as a new dispatch); 9d stays unticked and its proof moves to 9k. Knock-on: header lock text, "Files that change", Migrations, "Must not change" (allows `000008`), Risks (R4; R1's fallback name moves to `000009`), S10 P1 row 1 `8 of 9 migrations`, S11a and Proof of done `8 of 8`, 12c roadmap lock wording. A second speed improvement only if either D4 attempt 2 median is ≥ 2,500 ms; the 3 s threshold unchanged. About 1 build day.
- 2026-12-09 · S7c (architect, 7a design calls): 7c also adds `dependencies: ["auth"]` to the `hosted` project in `web/e2e/playwright.config.ts` (FR-5's "the auth project passed"); S9c then makes it `["auth", "speed-data"]` as planned. Spec FR-5 gains a "Settled at 7b" note (strict anon rule, `detail` annotation, auth dependency, P1 plant mechanics). Under Sankar's technical pre-approval.

## Session log

### 2026-12-08

#### architect · Stage 2 spec · 2026-12-08
- Read: `.claude/agents/sdlc-architect.md`; CLAUDE.md, product.md, architecture.md (on-disk, updated 2026-12-08), roadmap.md (schema lock 00b: service_role grants migration; architecture lock none); 00b intent.md (approved, Decisions 1–9); 00a spec.md (AC-7, AC-8, FR-5, FR-8–FR-12, Test strategy rows 7–9, Risks) and plan.md (S13, architect "AC-8 to 00b" options 1–4, reviewer N2/N3, Stage 5 nits decision); `supabase/migrations/*` (every grant/revoke, tables, functions), `seed.sql`, `config.toml`, `functions/admin/index.ts`; `tests/shim.sql`, `run.sh`, `reset.sh`, `db-junit.mjs`; `.github/workflows/{ci,regression}.yml`; `web/e2e/**` (config, guard, reset, users, fixtures.setup, run-scope teardown, service/rest/run-tag helpers, prices/leads/landlord specs, smoke); `scripts/regression-summary.mjs`; `web/src/staff/leads/data.ts`, `Home.tsx`, `LeadsPage.tsx`; `web/vite.config.ts`; `.claude/hooks/allowed-supabase-refs`; Supabase changelog 45329 (hosted default privileges).
- Produced: `sdlc/features/00b-hosted-regression/spec.md` (Status: draft): ACs 1–8, FR-1 to FR-9 (exact grants migration `20261208000007_service_role_grants.sql`, shim and `tests/grants.sql`, N2/N3/run-scope fixes, parity design with options A/B/C, hosted-only checks, speed data and timing, workflow, summary rows, owner steps), NFRs, data model, code affected, compatibility, interfaces, proposed architecture changes, risks, decisions D1–D6. This plan.md stub. Commit: see the `arch:` commit that adds both files.
- State: done
- Assumptions / open issues:
  - [Certain] The harness's grant needs, re-derived from `web/e2e/**`, match the 2026-12-05 list (15 table privileges, no sequences, `apply_invite_for_existing` already granted). The `admin` function needs no table grant.
  - [Certain] `useLeads` reads all of `lead_overview` unpaged. At 2,000 leads, PostgREST's max rows truncates it (D2). This conflicts with intent metric 6 together with "no app-code changes".
  - [Likely] Dev's hosted defaults are as documented (tables: only TRUNCATE/REFERENCES/TRIGGER(/MAINTAIN) for the API roles; sequences: UPDATE). FR-9 step 1 confirms them before the shim is written.
  - [Likely] Supavisor accepts a custom `parity_reader.<ref>` login from GitHub runners (D1 = B); fallback A.
  - [Likely] The local CLI stack applies migrations as `postgres` and deparses like dev (same major, 17).
  - [Uncertain] Every dev migration is recorded in `supabase_migrations.schema_migrations` (FR-9 step 1).
  - Conflicts with the intent: D2 (above); metric 4's "planted differences" are planted on the reference side (D5); metric 5's "five settings" are six rows (email code and TOTP split); D1 = A would need the schema-lock text widened; the FR-1 migration also revokes (never grants) sequence and default privileges for `anon`/`authenticated` (D4).
- Next: designer not needed (no user-facing change) · tester: "Test strategy" in spec.md from AC-1…AC-8 · planner: check the ACs against intent · orchestrator: merge and list conflicts, then the Stage 2 gate with Sankar's decisions D1–D6.

#### tester · Stage 2 test strategy · 2026-12-08
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md, product.md, architecture.md, roadmap.md; 00b intent.md (approved) and spec.md (architect draft, 7800b8b, D1–D6); 00a spec.md Test strategy; `tests/{shim.sql,run.sh,reset.sh,db-junit.mjs,foundation.sql}`, `tests/hooks/repo-config.test.mjs`, `tests/tools/{db-junit,regression-summary}.test.mjs`; `web/e2e/{playwright.config.ts,fixtures.setup.ts,fixtures/*,helpers/run-tag.ts}`; `.github/workflows/regression.yml`; `supabase/migrations/*` (service_role and `norm_company` uses), `supabase/config.toml` (no `max_rows`, so 1,000 locally); `web/src/staff/leads/data.ts` (`useLeads`, also used by Home).
- Produced: spec.md "## Test strategy" only (AC → test map; per-AC detail; open questions 1–9; alternatives for D1–D6; test-first order; hygiene; where tests run). No test files yet. Commit: this `test:` commit.
- State: done
- Assumptions / open issues:
  - [Certain] `tests/grants.sql` check 0 (`select` on `staff_users` as service_role) reproduces dev's `permission denied for table staff_users` once the shim mimics the hosted defaults; refusal checks must match `permission denied for table`, because the version-guard and append-only triggers would otherwise make them pass vacuously.
  - [Certain] Raising `MIN_CHECKS` changes an existing test's constant and captures in `tests/tools/db-junit.test.mjs`: proposal for Sankar (open question 1).
  - [Certain] The shim can't be written until Sankar pastes the FR-9 step 1 output (open question 2).
  - [Likely] With D2 (a), `useLeads` returns 1,000 of 2,014 rows today against a 1,000-row cap; the unit repro shows `expected 1000 to be 2014`.
  - [Uncertain] The SMTP row's red proof only shows that a non-200 fails; Sankar's arrival confirmation is the real evidence (open question 7).
  - D2 = b would conflict with AC-2 ("`hosted` passes").
- Next: planner (check ACs; take the test-first order into "Tests first:" lines) · architect: open questions 3, 4, 5, 9 · orchestrator: open questions 1, 2, 6, 8 with D1–D6 at the Stage 2 gate.

#### architect · Stage 2 gate amendments · 2026-12-08
- Read: `.claude/agents/sdlc-architect.md`; spec.md (draft 7800b8b + tester 7cc2b36, incl. "Open questions from the tester"); this session log; `supabase/migrations/*` (indexes, function revokes, `leads` columns); `web/src/staff/leads/data.ts`; `tests/shim.sql`; FR-9 step 1 output from dev (Sankar, 2026-12-08, held by the orchestrator in the session scratchpad as `dev-fr9-step1.md`).
- Produced: spec.md Status approved; new "Decisions (Sankar, 2026-12-08)" list (D1 = B with option A and `20261208000008` rejected, D2 = a, D3 = landlord at HQ, D4 = as FR-1, D5 = a, D6 = a, MIN_CHECKS approval, size guardrails, dev facts, schema lock); AC-2 reworded to the five projects; AC-4 fallback and an "AC-4/5/6 together" full-nightly AC; AC-6 paging bullet; FR-2 exact shim lines from dev (MAINTAIN only on Postgres 17+; withdrawn sequence/function default grants; PUBLIC EXECUTE default revoked); FR-4 D1 decided, cleaner index-only P1 plants with exact expected rows, `platform-default` lines (informational, never fail); FR-6 completeness before the ready wait and load-order detail; FR-9 step 1 done, no `migration repair`; new FR-10 (`useLeads` offset paging, `id` tie-break); data model, code affected, API, proposed architecture changes and risks aligned; tester questions 1–9 marked settled or acknowledged. Commit: this `arch:` commit.
- State: done
- Assumptions / open issues:
  - [Certain] Indexes carry no privileges, so the P1 plants each show in exactly one parity row.
  - [Certain] With the shim copying dev, pre-FR-1 CI checks 2 (sequences), 3 (functions) and 4 (anon/authenticated) pass already; only checks 0, 1, 5 and 6a are red before FR-1.
  - [Likely] supabase-js `.range()` sends `offset`/`limit`, which the tester's fake supports; the fake must honour a two-key `order`.
  - [Uncertain] The local CLI stack's own default ACLs match dev's for functions (PUBLIC EXECUTE); a mismatch shows in row 3 on the first dispatch → `Blocked - needs architect`.
  - CI `db` stays Postgres 16 in 00b; moving it to 17 is proposed as known debt.
- Next: tester — update the Test strategy body (AC-1 expected-red list, P1 expected rows, platform-default comparator cases, FR-10 paging fake, speed detail example), then write tests first · planner — plan.md steps from the approved spec.

#### tester · Stage 2 test strategy update · 2026-12-08
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md, product.md, architecture.md, roadmap.md; spec.md (approved, bcacd26: Decisions, FR-2 shim lines, FR-4 proof and `platform-default`, FR-6, FR-10, AC-2, AC-4, "AC-4/5/6 together", settled tester questions); `dev-fr9-step1.md`; this session log (architect · Stage 2 gate amendments); `supabase/migrations/*` (grants and revokes, `business_events_type_idx`); `tests/run.sh`.
- Produced: spec.md "## Test strategy" only: header matches D1–D6; AC-1 expected red is exactly checks 0, 1, 5, 6a (CI stops at 0; `MAINTAIN` named only on Postgres 17+), with 2, 3, 4, 6b green before FR-1 and a negative control each; `MIN_CHECKS` re-capture marked approved; AC-2 judged on the five projects; new "AC-4/5/6 together" map row; P1 index-only plants with exact rows (1 / 2 index lines / `audit_events` line), `norm_company` drop withdrawn, day-7 fallback; comparator cases for `platform-default` (informational suffix, never failing) and the PUBLIC default line; fake PostgREST with the two-key order, tie shuffling, the exactly-2,000 empty-page case, sequential/no-count/de-dup/error cases; speed detail `(1,790 / 2,100 / 1,840)` in load order; "If Sankar decides otherwise" removed; open questions marked settled; test-first order rewritten (7 steps). No test files yet. Commit: this `test:` commit.
- State: done
- Assumptions / open issues:
  - [Certain] Migration 1 revokes `anon`/`authenticated` on all tables and grants `service_role` EXECUTE on the two invite functions, so with the FR-2 shim checks 2, 3 and 4 pass before FR-1; they are characterization checks proven by negative controls.
  - [Certain] `run.sh` uses `ON_ERROR_STOP=1`, so the PR `db` job shows only check 0; checks 1, 5 and 6a are listed from a never-merged CI run of a copy with it off (the workspace has no Postgres).
  - [Likely] supabase-js `.range()` sends `offset`/`limit` as FR-10 states; the fake also accepts `Range` in case it does not.
  - [Uncertain] The `platform-default` detail format `0 differences in <n> lines; platform defaults: <k> differences (informational)` is the tester's choice of join; FR-4 fixes only the suffix text. Architect to object if a different join is wanted.
- Next: planner — plan.md steps with "Tests first:" lines from the test-first order · then tester — step 1 tests red (shim, `grants.sql`, `run.sh`), verifier confirms red for the expected reason.

#### planner · Stage 3a plan · 2026-12-08
- Read: `.claude/agents/sdlc-planner.md`; CLAUDE.md, product.md, architecture.md, roadmap.md (branch: schema lock none; `origin/main`: schema lock 00b, PR #11); 00b intent.md (approved, decisions 1–13), spec.md (approved: Decisions, FR-1–FR-10, ACs, Test strategy incl. the 7-step test-first order), `dev-fr9-step1.md`, this session log; 00a plan.md (format model, S6c/S7e/S12/S13/S14); `web/src/staff/leads/data.ts`, `web/vite.config.ts`, `.github/workflows/regression.yml`, `web/package.json` scripts, `tests/run.sh`, `tests/db-junit.mjs`, `web/e2e/playwright.config.ts`, `supabase/functions/admin/index.ts` (invite creates the auth user), `supabase/migrations/20261128000001_foundation.sql` (`staff_invites` uses no sequence).
- Produced: plan.md (Status: draft) above this log: Files that change, Migrations (only `20261208000007`), Steps S0–S12 (49 checkboxes; build days 1–11; AC-2 dispatch D1 on build day 4), Risks (top 3 with rollback, incl. a follow-up migration if FR-1 is wrong after the dev push), Proof of done, a note for the architect's review, Deviations (empty). Commit: this `plan:` commit.
- State: done
- Assumptions / open issues:
  - [Certain] The workspace has no Postgres (`psql`, `pg_ctl` not found, 2026-12-08), so `test:db` is [CI] only; the G1 red list and G2 negative controls therefore need a third never-merged branch, `proof/00b-grants-controls`, with a draft PR (the task named only P1 and P2).
  - [Certain] The feature branch's roadmap still says "Schema lock: none"; S0a merges `origin/main` (PR #11) before any migration work.
  - [Certain] The `admin` invite calls `auth.admin.createUser`, so inviting `regression@pulsebay.in` (S0b) is enough for `POST /otp` with `create_user: false`; no first sign-in needed.
  - [Likely] The `MIN_CHECKS` floor moves once (S6g), covering the grants checks and the manifest line, instead of twice.
  - [Likely] `openssl rand -hex 32` replaces `-base64 32` for the `parity_reader` password (URL-safe); architect to confirm.
  - [Uncertain] The Test strategy's "pre-paging speed dispatch shows `list truncated`" conflicts with its own test-first item 3 (paging before the first speed dispatch); the plan follows item 3, and P1's 1 ms limit is the speed rows' red on dev.
  - Carried for the architect: the tester's row-3 detail wording `0 differences in <n> lines; platform defaults: <k> differences (informational)` (see "Note for the architect's plan review").
- Next: architect — plan review (the three notes above, FR-1 rollback path) · tester — Stage 3a annotation of the "Tests first:" lines · orchestrator — plan gate with Sankar (OK for S0a's draft PR, the three proof branches and the owner-action order).

#### architect · Stage 3a plan review · 2026-12-08
- Read: `.claude/agents/sdlc-architect.md`; CLAUDE.md, product.md, architecture.md, roadmap.md (head 7eb7ebf: architecture lock none, schema lock 00b, service_role grants migration); 00b intent.md, spec.md (approved), `dev-fr9-step1.md`, plan.md (draft 766db57) incl. "Note for the architect's plan review"; `.github/workflows/{ci,regression}.yml`, `tests/run.sh`, `supabase/config.toml` (`major_version = 17`), `supabase/functions/admin/index.ts`, `supabase/migrations/*` (extensions).
- **Verdict: CHANGES NEEDED** (minor; no second architect review needed if the planner applies items 1–9 below as written and the orchestrator confirms).
  - architecture.md: compliant. No browser write path is added; no grant to `anon`/`authenticated`; `service_role` writes still fire the version-guard, append-only and audit triggers (only RLS is bypassed, as before); `lead_overview` is untouched; fixtures are `.test`; the one real address receives only a sign-in code; landlords stay blind to leads and settings (RLS row).
  - Locks: compliant. Exactly one migration (`20261208000007`), byte-checked against FR-1 in 2c, and the "Must not change" diff confirms it. The P1 plant `20991231000099_parity_proof.sql` is a spec'd proof artefact (FR-4) on a never-merged branch, applied only to the local reference stack; it is not a lock breach.
  - Role scopes: compliant. Every `tests/**`, `web/e2e/**`, `*.test.*` and `**/fixtures/**` file is the tester's (incl. `tests/run.sh`, `tests/db-junit.mjs`, `playwright.config.ts`, the G1/G2 controls); the builder has only the migration, `vite.config.ts`, `data.ts`, `regression.yml`, the summary script, README and the P1 plants outside test paths.
  - Owner commands: every `supabase` database command has `--remote` (`migration list`, `db push --dry-run`, `db push`); `supabase link` is not a database command. No sequence switches to a proof branch; 2f's `ls` check and the dry run stop a 2099 file reaching dev.
  - FR-1 rollback (R1): sound. Follow-up additive migration, architect amends FR-1, Sankar's OK, schema-lock text widened on `main`; `grants.sql` changes test-first; the app is unaffected meanwhile; never a hand fix in the SQL editor. One gap, item 3 below (a failed push).
- **Planner's notes:**
  1. Row-3 wording: **accepted.** FR-4 now has a "Detail annotations" list: row 1 `<a> of <f> migrations`; rows 2/3 `<d> differences in <n> lines` (`<n>` = that row's lines in `reference.txt`; row 3 counts `grant` and `default` only); row-3 suffix `; platform defaults: <k> differences (informational)` only when k > 0, kept on failure, never counted in `<d>`; plain integers; singular when the count is 1; no count annotation on missing/empty/error input.
  2. `openssl rand -hex 32`: **accepted.** FR-9 step 4 amended, with the rotation steps and a note that `default_transaction_read_only` is defence in depth only.
  3. `proof/00b-grants-controls`: **accepted.** Needed because `run.sh` stops at check 0 (`ON_ERROR_STOP=1`) and the workspace has no Postgres. `ci.yml`'s `pull_request:` has no branch filter, so a draft PR based on the feature branch runs the full suite, and its concurrency group (`ci-refs/pull/<n>/merge`) does not cancel the feature PR's run. Conditions: base is the feature branch (never `main`), tester commits only, never merged, closed with `--delete-branch` after G2.
- **Step changes for the planner (numbered):**
  1. **S0a:** the merge is already done (7eb7ebf; the branch's roadmap header shows the 00b schema lock). 0a becomes: push, then open the draft PR. Proof unchanged.
  2. **S2a/S2b:** `tests/grants.sql` must be statement-isolated: no file-wide `begin`/`commit`, and every `set role service_role` followed by its own `reset role` statement, so under G1's `ON_ERROR_STOP=0` one red check cannot cascade "current transaction is aborted" into later checks. A cascade in G1 is a tester defect to fix, not an architect finding.
  3. **S2f and Risks R1:** add "If `supabase db push --remote` reports an error: stop, don't retry, paste the error (no password) → `Blocked - needs architect`. FR-1 runs in one transaction, so dev is unchanged; `supabase migration list --remote` must still show `20261208000007` on the local side only. Only then may FR-1's text be corrected (architect amendment, Sankar's OK), because it never ran on a hosted project." In R1, name the follow-up `<YYYYMMDD>000008_service_role_grants_fix.sql` (date it is written; never the rejected `parity_manifest` slug), and note that `run.sh`'s replay in file order keeps `000007`'s revoke-all then the fix's grants safe to run twice.
  4. **S3a/S3d:** an unparsable `VITE_SUPABASE_URL` gives `"supabaseUrl": ""` (the plugin never throws; `guardBuild` then refuses). The tester adds one `build-target.test.mjs` case (`VITE_SUPABASE_URL=not a url` → `""`).
  5. **S4a/S4c:** every `inputs.target` in `regression.yml` becomes `inputs.target || 'dev'`, including the job name (line 27 today: `regression (${{ inputs.target }})` reads "regression ()" on a scheduled run; a job `name` can't read `env`) and the summary's target argument. The tester adds a repo-config case: no `inputs.target` without `|| 'dev'`.
  6. **S6a/S6c, parity step (FR-7 step 6):**
     - (a) if `DEV_PARITY_DB_URL` is empty, write `dev.error.txt` = `DEV_PARITY_DB_URL is not set` and don't run psql. `psql ""` falls back to `PG*` variables and local defaults and could read the reference itself, a false green;
     - (b) no `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` or `DATABASE_URL` at workflow or job level. The reference uses its full explicit URL;
     - (c) psql runs as `psql -X -v ON_ERROR_STOP=1 -At "$DEV_PARITY_DB_URL" -f tests/parity/manifest.sql` into a temp file, moved to `dev.txt` only on exit 0. On failure, stderr goes to `dev.error.txt` through `sed -E 's#postgres(ql)?://[^[:space:]]*#<url removed>#g'`;
     - the tester adds repo-config cases for (a) and (b).
  7. **S6a/S6e:** the comparator cases assert FR-4's "Detail annotations" list exactly (incl. the singular `1 difference` and `1 of 1 migration`, and no annotation on missing input). 6e's and S10's expected details follow it (P1: row 1 `7 of 8 migrations`, since `files.txt` holds the seven real versions plus `20991231000099`; row 2 `2 differences in <n> lines`; row 3 `1 difference in <n> lines`, plus the suffix when k > 0).
  8. **S6g:** re-capture `pass.txt` from "the first green CI `db` log after 6a lands" (it then holds both `grants.sql` and the manifest line); 6c is not a [CI] step.
  9. **S10:** after deleting the branch, the verifier runs `git ls-remote origin 'refs/heads/proof/*'` (prints nothing at feature end) and re-runs the `supabase/migrations` "Must not change" diff. D6's row 1 `7 of 7 migrations` is the proof that dev never received `20991231000099`.
- Produced: spec.md amendments (Decisions bullet; FR-4 "Detail annotations"; FR-9 step 4 hex password, rotation, read-only note). This entry. Commit: this `arch:` commit.
- State: done
- Assumptions / open issues:
  - [Certain] `ci.yml` triggers on every `pull_request` with no base filter, so the G1/G2 draft PR against the feature branch runs CI.
  - [Certain] Job names can't read the `env` context, hence `inputs.target || 'dev'` in item 5.
  - [Likely] The `MIN_CHECKS` floor lagging at 191 from S2 to S6g (about 5 build days) is acceptable: `grants.sql` reds still fail the `db` job; only a silently dropped file would go unnoticed meanwhile. Not a change request.
  - [Likely] Supavisor accepts `parity_reader.<ref>` (unchanged from Stage 2; first proven on D3).
  - [Uncertain] The pooler error text may include the pooler host and the `parity_reader.<ref>` user. Neither is a secret, and item 6(c) strips any URL.
- Next: planner applies step changes 1–9 → orchestrator confirms them and takes the plan to the Stage 3a gate with Sankar · tester: Stage 3a annotation of the "Tests first:" lines (incl. items 2, 4, 5, 6, 7).

#### planner · Stage 3a plan, architect review changes · 2026-12-08
- Read: architect · Stage 3a plan review (131470a) and the amended spec.md (FR-4 "Detail annotations", FR-9 step 4); this plan.
- Produced: plan.md changes 1–9 applied as written (S0a push-only; 2a/2b statement-isolated `grants.sql` and proof-branch conditions; 2f failed-push stop and R1 `<YYYYMMDD>000008_service_role_grants_fix.sql`; 3a/3d unparsable URL → `""`; 4a/4c `inputs.target || 'dev'` everywhere; 6a/6c empty-secret, no `PG*`, `psql -X … ON_ERROR_STOP=1` temp-file and URL-stripping rules; 6a/6e/S10 exact detail annotations, P1 `7 of 8 migrations`; 6g re-capture after 6a; S10 `git ls-remote` and migrations diff, D6 `7 of 7`). Notes marked accepted. Status stays draft. Commit: this `plan:` commit.
- State: done
- Assumptions / open issues: [Certain] step count unchanged (49 checkboxes). [Likely] no further architect review needed (architect's verdict), pending the orchestrator's confirmation.
- Next: orchestrator — confirm the changes and take the plan to the Stage 3a gate · tester — Stage 3a annotation of the "Tests first:" lines (incl. items 2, 4, 5, 6, 7).

#### tester · Stage 3a annotations · 2026-12-08
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md, product.md, architecture.md, roadmap.md; spec.md (approved; ACs, Test strategy incl. AC → test map and the 7-step test-first order); this plan (49 steps, architect review 131470a and the planner's follow-up 1c9dbd9); `tests/tools/regression-summary.test.mjs` (no golden of today's output); `tests/tools/fixtures/`; `web/e2e/playwright.config.ts` (`guards` `testMatch`, `globalTimeout` 12 min).
- Produced: plan.md "Tests first:" lines only, plus the Proof of done (AC → test map). All 49 steps now carry a "Tests first:" line (11 were missing: 6b, 7b, 7d, 8b, 8d, 9b, 11b, 11c, 12a, 12b, 12c). Sharpened: 3a (exact files with per-file red reasons, re-hash cases placed in `fixtures/guard.spec.ts` with the helper in `fixtures/reset.ts`); 3d (names the child-run cases that wait for the plugin); 4a/4b (a golden `tests/tools/fixtures/summary/no-hosted-row.md` characterization, committed green, locks "byte-identical with no `--hosted-row`", with a mutation as its non-vacuity); 6a (manifest line is green-first test code; its non-vacuity is built into `run.sh`, which feeds the section check a copy with one section removed); 6c (the `hosted` project and parity titles are untested until 9a); 8a/8b/8d (which paging cases are red today, which are green by design, and the 8d mutations that prove those); 9a (`hosted` titles 9 of 11 before `hosted/speed.spec.ts`). Proof of done: full test paths, S0b/S2f on AC-2, S11a on AC-4, S9d on AC-6, S6 dropped from AC-7 (parity-step cases are AC-4), S1/S3/S9/S11a on AC-8. Every AC 1–8 and "4/5/6 together" maps to a step. Commit: this `test:` commit.
- State: done
- Order vs the Test strategy's test-first order: items 1, 2 and 6 match. Items 3–5 run in a different order (S4 workflow/summary, S6 parity, S7 hosted, S8 paging, S9 speed, instead of paging → workflow → all helpers). Accepted: item 3's only constraint, paging before the first speed dispatch, holds (S8 before D4), and D1 runs no speed project.
- For the planner (outside the tester's scope):
  1. 6c adds the `hosted` project to `playwright.config.ts` without a test until 9a. Either move the "`hosted` listed only when `E2E_TARGET=dev`" case of `tests/tools/playwright-projects.test.mjs` into 6a, or accept the gap (it's a test-path config, and D3 exercises it). Tester's preference: move that one case to 6a.
  2. 4a adds `tests/tools/fixtures/summary/no-hosted-row.md`; the Files table's `fixtures/summary/*` already covers it. No change needed unless the planner wants it named.
  3. Spec Test strategy, AC-6 row still mentions a pre-paging dev dispatch showing `list truncated: 1000 of 2014 rows`; the plan (rightly) has none. The tester will correct that row in the spec at the next spec touch, with the orchestrator's OK, since the spec is approved.
  4. 3c's `regression@pulsebay.in` snapshot assertion has no PR-time case (it runs only on `E2E_TARGET=dev`); its proof is D1. Acceptable; noting it.
- Assumptions / open issues: [Certain] every step has a "Tests first:" line; each tester step names exact files and its red reason; each builder step names the tests that turn green. [Likely] the 8a moved-lead case is green today (single request); logged as found at 8b either way. [Uncertain] whether supabase-js sends `offset`/`limit` or `Range` for `.range()`; the fake accepts both.
- Next: verifier — none until S1; orchestrator — the planner items above, then the Stage 3a gate with Sankar · tester — S1a/S1b characterization once the plan is approved.

#### orchestrator · Stage 3a gate · 2026-12-08
- **Sankar approved plan.md (chat, 2026-12-08).** Tester's annotation items for the planner are accepted: (a) the "`hosted` only on dev" case of `playwright-projects.test.mjs` moves into 6a (tester owns it); (b) the spec AC-6 Test strategy row's pre-paging "list truncated" dev dispatch is removed at the tester's next spec touch; (c) noted: 3c's `regression@pulsebay.in` snapshot assertion is proved only by D1.
- **0b done (Sankar, 2026-12-08).** `regression@pulsebay.in` invited on dev as Landlord at HQ, account created from Team ("Create account"), first sign-in completed (email code received, authenticator set up; the landlord correctly sees "Only super admins can manage the team" on /team). GitHub Actions failure emails on ("Only notify for failed workflows").
  - Correction to 0b step 3: Command Centre sends **no invite email**. An invite becomes an account only when a super admin clicks **Create account** on Team (the `admin` function's `create_account`, `email_confirm: true`); the first email is the sign-in code. README/FR-9 wording should say this (builder, S4).
- Next: orchestrator 0a (push, draft PR), then tester 1a and 1b.


#### tester · steps 1a–1b · 2026-12-08
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md (product, architecture, roadmap); spec.md Test strategy, "AC-6 in detail" and FR-10; this plan ("How every step runs", S1, S6a–6c, S9a, Proof of done, the last two session-log entries); `web/src/staff/leads/data.ts`, `web/src/shared/supabase.ts`, `web/vite.config.ts`, `web/vitest.config.ts`, `web/package.json`; existing tests `web/src/shared/ui.test.tsx`, `tests/tools/regression-summary.test.mjs`.
- Produced:
  - 1a `0b48040`: `web/src/staff/leads/data.test.ts`, 4 characterization cases on the fake PostgREST (select=*, next_followup asc nulls last, error message, query key `["leads"]`). `npm test`: 2 files, 18 passed.
  - 1b `bf8a897`: `tests/tools/build-target.test.mjs`, 4 characterization cases (build exits 0; one `supabase-*.js` and one `vendor-*.js` referenced from `index.html`; URL inlined in a JS asset; anon key only in JS assets). `npm run test:hooks`: 371 passed (floor 300).
  - Gate items (a) and (b) `666ba05`: plan 6a/6b/6c/9a and Proof of done AC-4 carry the `playwright-projects` "`hosted` only on dev" case in 6a; spec AC-6 Test strategy row no longer mentions a pre-paging "list truncated" dispatch.
  - lint 0, `tsc -b` 0, `tsc -p e2e/tsconfig.json` 0.
- Non-vacuity, pre-checked by the tester in a throwaway worktree (scratchpad, `node_modules` symlinked, removed afterwards). The verifier repeats these:
  - `ascending: true` → `false`: only the order case fails.
  - `must(...)` removed (the result cast to `Lead[]`): the error case and the order case both fail. The order case fails because `data` becomes the response object.
  - `build.rollupOptions.manualChunks` (the whole `build` block) deleted: only the chunk case fails. Vite 8 (rolldown) still honours `rollupOptions.output.manualChunks`, and today's `index.html` references both chunks as `modulepreload`.
- State: done
- Assumptions / open issues:
  - [Certain] Both files are green on today's code. No source, config or existing test was touched.
  - [Likely] The fake's paging features (offset/limit, Range, 1,000 cap, `[]` past the end, tie shuffling that differs per request for a one-key order and is stable for the two-key order, in-flight count) were checked once in a scratch case that was not committed. The S8a paging cases exercise them for real.
  - [Likely] Plan Risks line "Speed rows on dev never shown red for truncation" (planner's text) now describes a spec row that no longer exists. It is harmless and left for the planner.
  - [Uncertain] none.
- Next: verifier — confirm 1a and 1b are green and run the three mutations above (each should be red for the stated case) · orchestrator — tick 1a/1b.

#### verifier · steps 1a–1b · 2026-12-08
- Read: verifier role; CLAUDE.md and product docs; plan.md (Must not change, How every step runs, S1, Stage 3a gate, tester 1a–1b handoff); spec.md Test strategy; commits 0b48040, bf8a897, 666ba05, ef04ac5; `data.ts`, `vite.config.ts`.
- Produced: nothing (read-only).
  - Scope: 0b48040 = `web/src/staff/leads/data.test.ts` only; bf8a897 = `tests/tools/build-target.test.mjs` only; 666ba05 = plan.md (6a, 6b, 6c, 9a, Proof of done AC-4; gate item (a), accepted by Sankar) + spec.md AC-6 Test strategy row (gate item (b)); ef04ac5 = session log. No source, config, migration or workflow change. "Must not change" commands print nothing.
  - Loop: lint 0; typecheck 0; `npm test` 18/18; `test:hooks` 371 (floor 300); build 0; guards 22/22.
  - Non-vacuity (throwaway worktree, removed): `ascending` flip → order case fails (exit 1); `must(...)` removed → error case fails, order case too (expected); `manualChunks` removed → chunk case fails. Real checkout clean.
  - Build test writes nothing in the repo (`git status --porcelain --ignored` identical before/after).
- State: PASS
- Assumptions / open issues: [Likely] the fake's paging and tie-shuffle are first exercised in S8a. CI on these commits follows the push.
- Next: tester — S2a.


#### tester · step 2a · 2026-12-08
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md (product, architecture, roadmap); spec.md FR-1, FR-2, AC-1 Test strategy row and "AC-1 in detail"; `dev-fr9-step1.md`; this plan ("How every step runs", S2 2a–2d); `tests/shim.sql`, `run.sh`, `reset.sh`, `foundation.sql`, `settings.sql`, `leads.sql`, `db-junit.mjs`; migrations 1–6 (privilege sections, `audit_row`, relation and function lists).
- Produced: `83e86d9`: `tests/shim.sql` (FR-2 lines byte-identical to the spec block, plus empty `supabase_migrations.schema_migrations`), `tests/grants.sql` (checks 0, 1, 2, 3, 4a, 4b, 5, 6a, 6b ×3 = 11 `ok` lines when green), `tests/run.sh` (loop gains `grants.sql` after `leads.sql`), spec "AC-1 in detail" 6a wording. `MIN_CHECKS` untouched. lint 0; `test:hooks` 371 (floor 300).
- State: done
- Assumptions / open issues:
  - [Certain] Expected red: the PR `db` job stops at check 0 with `ERROR:  permission denied for table staff_users` after the 191 existing `ok` lines. Not run here (no Postgres); the SQL was self-reviewed only.
  - [Certain] 6a deviates from the spec's earlier text: `set updated_at = now()` instead of `full_name = full_name`, because `audit_row()` returns early when old = new, so no audit row would ever appear and 6a would stay red after FR-1. Spec text updated (Test strategy is tester-owned).
  - [Certain] `grants.sql` does not `\set ON_ERROR_STOP` (psql always defines it, so a default can't be detected); `run.sh` passes `-v ON_ERROR_STOP=1`, and G1 only has to pass 0 for this file. Work as `service_role` records its outcome with `set_config` and is checked by `_t` as `postgres`, because with the shim's function default `service_role` can't execute `_t`. 6b runs in `do` blocks that always end in an exception, so a write that got through (G2) is rolled back.
  - [Likely] The shim changes no existing check: every function in migrations 1–6 has an explicit grant or revoke, all 22 relations are revoked/granted explicitly for `anon`/`authenticated`, and no existing check uses `service_role` or `anon`. If an existing check turns red: `Blocked - needs architect`.
  - [Uncertain] none.
- Next: verifier — confirm red for the expected reason in the PR `db` job (check 0, after 191 `ok`); then G1 (tester commits the `ON_ERROR_STOP=0` `run.sh` change on `proof/00b-grants-controls`).

#### verifier · step 2b red check (PR) · 2026-12-08
- Read: verifier role; CLAUDE.md and product docs; spec.md FR-1, FR-2, AC-1 Test strategy; `dev-fr9-step1.md`; plan.md S2; commits 83e86d9, 53eabd7; `tests/shim.sql`, `tests/grants.sql`, `tests/run.sh`; migrations 1–2 (`audit_row`); CI 48037396562 (head 53eabd7) and 48036460203 (previous green).
- Produced: nothing (read-only).
  - Scope: test paths only plus the spec Test strategy 6a line and the plan log. Shim lines match the FR-2 block byte for byte. "Must not change" prints nothing.
  - 6a deviation (`set updated_at = now()`) is sound: `audit_row()` skips no-op updates, so the spec's version would stay red after FR-1; actor is null as 6a expects.
  - CI [48037396562](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48037396562): db failed at `psql:tests/grants.sql:13: ERROR:  permission denied for table staff_users` (check 0); web, e2e, summary green; all-green red (accepted interim red S2a–S2c). Postgres 16.16.
  - 190 `ok` lines precede the error (foundation 54, settings 81, leads 55), identical to the green run's first 190. The 191st (`every migration ran a second time without error`) prints after the loop, so it can't precede check 0. No existing check red.
  - Loop: lint 0; `test:hooks` 371/371.
- State: PASS
- Assumptions / open issues: [Certain] "191 ok lines before the error" in the plan/spec wording should read 190 (the migrations-twice line comes last); intent met. [Certain] grants.sql is statement-isolated; safe under ON_ERROR_STOP=0. G1 will show about 6 ERROR lines for 4 red checks (0 and 6a print two each); count by check. [Likely] checks 2, 3, 4a, 4b green in G1.
- Next: orchestrator — create `proof/00b-grants-controls`; tester — `ON_ERROR_STOP=0` run.sh change there; G1.

#### builder · step 2c · 2026-12-08
- Read: `.claude/agents/sdlc-builder.md`; CLAUDE.md (product, architecture, roadmap); spec.md FR-1 (block, derivation, other `service_role` users); plan.md "Must not change", Migrations, "How every step runs", S2 2a–2e, latest session log (verifier 2b); `tests/grants.sql`, `tests/shim.sql` (read-only); grant/revoke lines of migrations 1–6.
- Produced: `supabase/migrations/20261208000007_service_role_grants.sql`, extracted from spec.md FR-1 with the plan's awk (not retyped); the plan's byte-diff prints nothing. Commit 387aed2 (`build:`), migration file only.
  - Loop (workspace): lint, typecheck, `npm test`, `test:hooks`, build all exit 0. `test:db` and `test:e2e` are [CI] only.
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] the file is byte-identical to FR-1; no other migration and no test path touched. [Likely] grants.sql checks 0, 1, 5 and 6a turn green and 2, 3, 4, 6b stay green: FR-1 sets exactly the 15 pairs and two functions those checks list, clears the `postgres` defaults check 5 reads, and the existing migrations already keep `anon`/`authenticated` off every relation. [Uncertain] e2e sufficiency (AC-1 bullet 3) is proven only by the PR `e2e` job.
- Next: orchestrator pushes; verifier — full step check (PR `db`, `e2e`, `all-green`; byte-diff; "Must not change").

#### verifier · step 2b G1 · 2026-12-08
- Read: verifier role; plan.md S2 and the PR red-check entry; `tests/grants.sql`, `tests/db-junit.mjs`; commit 2c87949; CI [48039087487](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48039087487) (proof/00b-grants-controls, draft PR #13 against the feature branch).
- Produced: nothing (read-only).
  - Scope: 2c87949 = `tests/run.sh` only (+6): grants.sql with ON_ERROR_STOP=0, others unchanged, exit 1 if any ERROR. Proof-branch conditions hold.
  - grants.sql per check (11): **0 FAIL** (permission denied on staff_users); **1 FAIL** (extra REFERENCES/TRIGGER/TRUNCATE on all 22 relations; missing exactly the 15 FR-1 pairs); 2 ok; 3 ok; 4a ok; 4b ok; **5 FAIL** (postgres tables default gives the 3 roles REFERENCES/TRIGGER/TRUNCATE); **6a FAIL** (permission denied); 6b ×3 ok. No MAINTAIN (PG 16.16), no "current transaction is aborted".
  - 190 existing `ok` lines precede grants.sql, identical to the green run; migrations-twice line prints. db-junit 198 passed, 4 failed, 2 errors, 1 skipped (the "skipped" is db-junit's generic label after a non-zero exit; every check ran).
- State: PASS — reds exactly 0, 1, 5, 6a.
- Next: builder — 2c (FR-1); then 2d (green, then G2 on the proof branch).

#### verifier · step 2d green check · 2026-12-08
- Read: verifier role; CLAUDE.md and product docs; spec.md FR-1; plan.md (Files that change, Must not change, S2, session log); commits 387aed2, 91bdc9a, 36e166b; CI [48040234032](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48040234032) (head 36e166b) vs 48036460203.
- Produced: nothing (read-only).
  - Scope: 387aed2 (`build:`) adds only `supabase/migrations/20261208000007_service_role_grants.sql` (35 lines); 91bdc9a (`build:`) is the builder's plan.md log entry; no test path. "Must not change": only the new migration file; no `web/src` or `web/e2e` change.
  - Byte-diff against spec FR-1: empty (35 = 35 lines).
  - CI: all 6 jobs success. db (PG 16.16): all 11 grants.sql checks ok; 202 ok lines incl. `every migration ran a second time without error`; db-junit 202 passed. e2e 55 passed on the local stack with the new migration (guards 22, fixtures 1, auth 3, e2e 23, smoke 6; 0 flaky) — AC-1 bullet 3 (sufficiency). Unit 18, hooks 371, lint, typecheck, build success.
  - Workspace loop: lint 0, typecheck 0, `npm test` 18, `test:hooks` 371, build 0, guards 22.
- State: PASS
- Assumptions / open issues: [Certain] MIN_CHECKS target for S6g: 202 now, 203 with the manifest line. [Certain] Minor process gap: 387aed2 and 91bdc9a were pushed with 36e166b (plan.md only), so run 48040234032 is the evidence for both.
- Next: G2 on the proof branch (verifier second half of 2d); then reviewer 2e.

#### orchestrator · step 2d G2 · 2026-12-08
- G2: tester commit 73a2ebb on `proof/00b-grants-controls` (`tests/zz-neg-controls.sql` with the four control grants, run before grants.sql). CI [48041371477](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48041371477): db red with exactly 5 FAILs, as expected — check 1 (`extra: tariffs.DELETE; missing: none`), the sequences check (`found: lead_ref_seq.USAGE`), the functions check (`extra: norm_company(text)`), the anon check (`found: holidays.INSERT`), and 6b tariffs (`got: Past versions are kept…` instead of permission denied). All other checks ok; migrations-twice line prints; db-junit 197 passed, 5 failed. web and e2e green. The "already green" checks 2, 3, 4 and 6b are shown able to fail.
- PR #13 closed with `--delete-branch`; proof worktree removed. Never merged.
- Next: reviewer 2e (running), then Sankar 2f (dev push).

#### reviewer · step 2e · 2026-12-08
- Read: REVIEW.md; CLAUDE.md, product.md, architecture.md; spec.md FR-1 (block, derivation table), FR-2, FR-6, Docs; intent decision 2; `dev-fr9-step1.md`; plan.md S2 and log; the migration; grant/revoke lines and trigger functions of migrations 1–6; every `service()` call in `web/e2e/**`; `supabase/functions/admin/index.ts`; CI 48040234032, 48041371477.
- Produced: nothing (read-only) · **0 Important, 4 Nit · State: PASS.**
  - Byte-identical to FR-1; the 15 pairs and 2 functions match `web/e2e/**` exactly. Nothing granted to anon/authenticated; no revoke touches authenticated SELECT or EXECUTE (line 28's sequence revoke is safe: sequences are used only inside owner-run functions). Every service_role write lands on an audited table; none on versioned/append-only tables. Removing service_role TRUNCATE/TRIGGER is a security improvement. Idempotent, one transaction; push expected to succeed on dev (postgres is owner and grantor; `revoke all` covers MAINTAIN on 17).
  - Nit 1 (G2 not logged): done — see "orchestrator · step 2d G2".
  - Nit 2 (architect, before prod): prod's service_role gains read on 9 tables and 5 write privileges on 4 tables, incl. `staff_users.role` and `settings.bootstrap_super_admins`, so a prod service-key holder could make a super admin without `require()`/`mfa_fresh` (audited, actor null). Intent said "about 3–4 tables". State exactly in architecture.md's decision log. **Raised with Sankar 2026-12-08.**
  - Nit 3 (architect then tester, before S9): FR-6 speed-data lookups (`ref_items`, `services`, `today_ist()`) must use the staff fixture token; service_role has no access and the schema lock allows no second migration. Make FR-6 and 9a explicit.
  - Nit 4: run-twice proven on PG 16 only (known debt).
- Next: Sankar 2f (dev push).


#### orchestrator · Sankar decision on reviewer Nit 2 · 2026-12-08
- Told Sankar the exact service_role scope (read 9 tables; write staff_users, staff_invites, staff_user_locations, settings; a prod service-key holder could make a super admin without `require()`/`mfa_fresh`, audited with actor null; offset: the key already has auth-admin power, no CI job holds the prod key, and TRUNCATE/TRIGGER are removed). **Sankar chose (a): proceed with Option 1 as approved.** The architect records the exact scope in architecture.md's decision log at merge (flag for architecture.md).
- Next: Sankar 2f (dev push). Orchestrator pauses edits on this branch until he reports.

#### orchestrator · step 2f (Sankar's dev push) · 2026-12-08
- Sankar ran the 2f sequence and pushed `20261208000007_service_role_grants.sql` to dev (`supabase db push --remote`; local CLI 3.4.0, an update notice only). From now on the file can never be edited.
- Read-only query 1 afterwards (recorded in `dev-fr9-step1.md`): service_role holds exactly the 15 FR-1 pairs and nothing else (no MAINTAIN/TRUNCATE/REFERENCES/TRIGGER); authenticated SELECT on all 22 relations; anon nothing. Matches the 2f proof line. Parity row 3 confirms later (S6).
- Next: tester S3a.


#### tester · step 3a · 2026-12-08
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md (product, architecture, roadmap); spec.md FR-3 (N2a, N2b, N3, run scope on dev), AC-3, AC-8, Test strategy rows 2, 3, 8 and "AC-2 and N2", "AC-3", "AC-8 in detail"; this plan ("How every step runs", S3 3a–3e, latest log); `web/e2e/playwright.config.ts`, `fixtures/{guard,guard.spec,reset,run-scope.teardown,users}.ts`, `fixtures.setup.ts`, `helpers/{run-tag,service,env}.ts`, `smoke/smoke.spec.ts`, `specs/prices.spec.ts` (reasons only), `tests/tools/build-target.test.mjs`, `web/vite.config.ts`, `web/src/shared/supabase.ts` (read-only).
- Produced: `a521bd8`: new `web/e2e/guards/run-tag.spec.ts` (18 cases) and `guards/scheduled-prices.spec.ts` (9); new `describe` blocks in `fixtures/guard.spec.ts` (38: `guardBuild` 15, run-scope decision 10, teardown with a record path 3, end-of-run re-hash 8, child runs 2; existing cases and assertions untouched, two namespace imports added); N3 block in `tests/tools/build-target.test.mjs` (6); `guards` `testMatch` widened to `guards/*.spec.ts`.
  - Lint 0, typecheck 0.
  - `--project=guards`: **87 tests, 33 passed, 54 failed** = 22 existing guard cases green, 11 characterization green (teardown local skip 1, run-tag 3, `isRunTagged` 7), 54 red for the reasons in the commit body (`… is not a function`, `Cannot find module …/helpers/scheduled-prices.ts`, `expected "123-2" got "123"`, child output lacks `E2E guard refused: the built app points at`). No syntax or compile error.
  - `test:hooks`: **377 tests, 372 passed, 5 failed** (the 5 N3 cases, `ENOENT …/build-target.json`); S1b's 4 cases green; "each N3 build exits 0" green by design (plugin must never throw). Floor 300 not reached as an issue (the run stops on the 5 reds before min-tests).
  - Every refusal case (guardBuild, dev decision, dev teardown) asserts 0 fetch calls.
- State: done
- Assumptions / open issues:
  - [Certain] Interfaces fixed in the test headers for 3c: `guardBuild({ supabaseUrl, distDir })`, all refusals prefixed `E2E guard refused: the built app points at ` (incl. missing file and `E2E_BASE_URL` set); `runScopeDecision(target, start, runId, supabaseUrl)` → `{ run: true } | { run: false, message }`, default export takes `{ recordPath? }`; `assertProtectedUnchanged(atStart, now)` in `reset.ts` with exact messages; `classifyScheduled(rows, fixtureIds)` → `{ leftovers (latest first), foreign: ["tariffs id=… effective_from=… reason=<JSON>"] }`.
  - [Certain] Test-only override `E2E_DIST_DIR` (default `web/dist`) for `guardBuild` in `fixtures.setup.ts` and for smoke, so the child runs use a temp build and never touch `web/dist`. Not in the spec text; tester-owned files only. Architect may want it noted in FR-3 N3.
  - [Certain] For 3d (builder): write `build-target.json` into the configured `outDir`; empty `VITE_APP_ENV` → `"dev"` (matches `APP_ENV`'s `|| "dev"`); the test passes "unset" as `""` because vite gives process env priority over `web/.env.local`.
  - [Likely] Child runs need `web/dist` for the config's preview server (CI="" so a running one is reused); the loop and CI build first. The smoke child is red here partly because the workspace has no Playwright Chrome; it turns green from a load-time refusal, which needs no browser. Port 9 is closed, so the red child runs reach no Supabase.
  - [Uncertain] none.
- Next: verifier — confirm red for the expected reason (3b): the two commands above, counts 87/33/54 and 377/372/5.

#### verifier · step 3b red check · 2026-12-08
- Read: verifier role; CLAUDE.md; spec.md FR-3 N3, Test strategy row 3, "AC-3 in detail"; plan.md S3 and "tester · step 3a"; commits a521bd8, a5d6738; `guard.spec.ts`, `playwright.config.ts`, `smoke.spec.ts`, `build-target.test.mjs`.
- Produced: nothing (read-only).
  - Scope: a521bd8 = test paths only (build-target.test.mjs, guard.spec.ts, guards/run-tag.spec.ts, guards/scheduled-prices.spec.ts, playwright.config.ts testMatch + comment); a5d6738 = plan.md. "Must not change" clean.
  - `--project=guards`: 87 tests, 33 pass (22 existing + 11 characterization), 54 fail, each for its stated reason (`guardBuild`/`runScopeDecision`/`assertProtectedUnchanged` not a function; module not found for scheduled-prices; run tag `"123"` vs `"123-2"`; no "E2E guard refused: the built app points at" line). No syntax/compile errors. Every in-process refusal asserts 0 fetch calls.
  - Smoke child-run: a valid red. With local Chrome it runs 6/6 against a mismatched build and exits 0, failing at `expect(child.status).not.toBe(0)`; without Chrome it still fails on the refusal-line assertion.
  - `test:hooks`: 377, 372 pass, 5 fail (all N3 build-target.json; 4 ENOENT, 1 deepEqual from the same cause). S1b green. Lint 0, typecheck 0.
- State: PASS
- Assumptions / open issues: [Certain] `E2E_DIST_DIR` appears only in guard.spec.ts child-run env; no workflow sets it. [Likely] Risk for 3c: if setup/smoke honour `E2E_DIST_DIR` unconditionally, a real run could check a different build-target.json than the served app → honour it only when `E2E_TARGET=local` and `CI`/`GITHUB_ACTIONS` unset, plus a repo-config case that no workflow sets it; architect notes it in FR-3 N3 (with reviewer Nit 3, before S9). [Likely, optional] child cases could also assert no "fetch failed" in child output.
- Next: tester 3c.

#### tester · step 3c · 2026-12-08
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md (product, architecture, roadmap); spec.md FR-3 (N2a, N2b, N3, run scope on dev), AC-3, AC-8, Test strategy ("AC-2 and N2", "AC-3", "AC-8 in detail", fixtures and hygiene); this plan (S3, "tester · step 3a", "verifier · step 3b red check"); `web/e2e/{playwright.config,fixtures.setup}.ts`, `fixtures/{guard,guard.spec,reset,run-scope.teardown,users}.ts`, `helpers/{run-tag,service,env,clock,page-format,auth-files}.ts`, `smoke/smoke.spec.ts`, `specs/prices.spec.ts`, `tests/hooks/repo-config.test.mjs`; `web/src/staff/auth/Reverify.tsx`, `staff/settings/Tariffs.tsx` (read-only).
- Produced: `7651c46` (test paths only): `helpers/run-tag.ts` (N2a), new `helpers/scheduled-prices.ts`, `fixtures/guard.ts` (`guardBuild`, `buildDistDir`), `fixtures.setup.ts` (guard → guardBuild → snapshot → on dev `regression@pulsebay.in` check → `recordRunStart` with the snapshot → reset), `fixtures/run-scope.teardown.ts` (`runScopeDecision`, `{ recordPath }`, end-of-run re-hash), `fixtures/reset.ts` (`assertProtectedUnchanged`), `helpers/service.ts` (snapshot also returns `nonFixtureEmails`, in memory only), `smoke/smoke.spec.ts` (origin from `build-target.json`), `specs/prices.spec.ts` (N2b, +68/−0 lines), `guard.spec.ts` (+8 `buildDistDir` cases; child cases also assert no "fetch failed"), `repo-config.test.mjs` (+1: no workflow or npm script sets `E2E_DIST_DIR`).
  - Lint 0, typecheck 0.
  - `--project=guards`: **95 tests, 95 passed** (87 from 3a + 8 `buildDistDir`).
  - `test:hooks`: **378 tests, 373 passed, 5 failed** (the 5 N3 `build-target.json` cases, ENOENT; they wait for 3d).
- State: done
- Assumptions / open issues:
  - [Certain] Differs from the plan's expectation: the two child-run cases are **already green**, not waiting for 3d. Locally they read the temp `build-target.json` through `E2E_DIST_DIR`. In CI (`GITHUB_ACTIONS=true` is inherited, so the override is ignored) they read `web/dist` and refuse on the missing file (before 3d) or on the origin mismatch (after 3d). Both paths were run here. The plugin itself is proven only by `build-target.test.mjs`.
  - [Certain] `E2E_DIST_DIR` confinement as the verifier asked: honoured only when `E2E_TARGET=local` and `CI` and `GITHUB_ACTIONS` are unset **or empty** (the child run sets `CI=""`). The rule appears twice, in `guard.ts` `buildDistDir` and a copy in `smoke.spec.ts`, because smoke must stay self-contained. The 8 `buildDistDir` cases cover only the `guard.ts` copy. They were written alongside the code, so there was no red phase. Architect: please note the confinement in FR-3 N3.
  - [Certain] For the architect: the spec's fixture-hygiene text says `regression@pulsebay.in` "appears only in `hosted.spec.ts`". The 3c plan line now puts it in `fixtures.setup.ts` as well, as the dev snapshot check. When I write `fixture-hygiene.test.mjs`, its allow-list must include `fixtures.setup.ts`, and the spec text should be amended to match. The check is a boolean, so a failure doesn't print other staff emails.
  - [Likely] Two interpretations within "additions only" in `prices.spec.ts`:
    - "Scheduled row filtered by this run's reason" is an added assertion, `scheduledRow.filter({ hasText: scheduleReason })` count 1. The existing `const scheduledRow` line is unchanged.
    - Leftovers are cancelled in a separate browser context (same saved super sign-in, its own page clock). This avoids a second `clock.install` on the journey's page. The clean-up path runs only with a leftover, so its proof is P2 (S5c).
  - [Likely] The run-start record now holds the bootstrap list (the super admins' work emails) in `test-results/e2e/run-scope.json`, which goes into the evidence. It holds no other staff emails.
  - [Uncertain] none.
- Next: verifier: 3c scope and results (guards 95/95, test:hooks 378/373/5), then builder 3d.
- Follow-up (coordinator, privacy), `test:` commit SHA in git log after 3449e76: the run-start record stores only digests (non-fixture staff_users hash and count, the bootstrap list's sha256 and count), and the teardown compares the digests. Offender lines show non-`.test` emails as a short sha256. The dev regression-account label names no address. +10 guard cases, red first. guards 105/105, test:hooks 378/373/5, lint 0, typecheck 0. Open: two existing 00a setup assertions (the bootstrap `toEqual` and `toContain` around the reset) would print the list on failure; they are unchanged, and changing them needs Sankar's OK.

#### builder · step 3d · 2026-12-08
- Read: `.claude/agents/sdlc-builder.md`; CLAUDE.md (product, architecture, roadmap); spec.md FR-3 N3; plan.md S3 step 3d, "tester · step 3c" and its follow-up; `web/vite.config.ts`; `tests/tools/build-target.test.mjs` (read-only).
- Produced: `web/vite.config.ts` only: inline plugin `pulsebay-build-target` (`apply: "build"`) reads the resolved `config.env` (process env over `.env*`, as vite resolves it) and, in `generateBundle`, emits the asset `build-target.json` at the top of the configured outDir (so a custom `--outDir` is honoured) as `{"supabaseUrl": <new URL(...).origin, or "" when unset, unparsable or an opaque "null" origin>, "appEnv": <VITE_APP_ENV || "dev">}`. The URL parse is in a try/catch; it never throws. `manualChunks` and everything else unchanged. Commit: this `build:` commit.
  - Lint 0; typecheck 0; `npm test` 18/18; `test:hooks` **378/378** (the 5 N3 cases now green; S1b's 4 characterization cases green); `npm run build` exit 0, `dist/build-target.json` = the dev project's origin with `appEnv` `dev`; `--project=guards` **105/105**.
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] Checkbox left for the orchestrator, as with 3a–3b. [Likely] `new URL` of a non-hierarchical scheme gives origin `"null"`; mapped to `""` so `guardBuild` refuses rather than comparing against "null". [Uncertain] none.
- Next: verifier — full step check.

#### orchestrator · S3 CI and Sankar decision · 2026-12-08
- CI [48048713281](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48048713281) on head 6931637 (3c, the 3c privacy follow-up b75930d, 3d): all 6 jobs success.
- **Sankar approved (a) (chat, 2026-12-08):** the two existing 00a reset-check assertions that can print the real bootstrap emails on failure may change **only their failure message** to show a short hash instead of the address. The check itself stays exactly as strict (core rule: no test weakened). Tester does it; verifier confirms the assertion logic is unchanged.
- Blocked - needs Sankar (via orchestrator), decision (a), 2026-12-08: changing only the failure message won't hide the addresses. Playwright's `expect(value, message)` prints the message and then the full received and expected values anyway. Checked on 1.65.2: `toEqual` prints the diff of both lists, and `toContain` prints "Received array: [...]". The "no non-`.test` @ in the failure message" case would stay red. No change made. Options: (b) the same checks on digests, `expect(sha256(after.bootstrap.slice(0, n))).toBe(sha256(before.bootstrap))` and `expect(after.bootstrap.includes(superEmail)).toBe(true)`; strictness is unchanged, but the call shape changes, not only the message; or (c) leave both as they are and accept that a failed reset prints the list into 30-day evidence. Tester recommends (b).

#### orchestrator · masking follow-up · 2026-12-08
- Tester's "Blocked - needs Sankar" (59227b6): a message-only change can't hide the emails (Playwright prints both lists after the custom message). Options put to Sankar: (a) compare hashes instead (rewrites the assertion; equally strict), (b) leave as is. Sankar deferred the wider process questions and asked to continue; no OK was given to rewrite an existing assertion, so **the two 00a assertions stay unchanged (option b) for now**. Logged as an open item: if a reset check ever fails, the bootstrap emails appear in that run's evidence (30 days). Revisit when Sankar answers.
- Next: verifier 3e.

#### verifier · step 3e green check · 2026-12-08
- Read: verifier role; CLAUDE.md and product docs; plan.md (Files that change, Must not change, S3, the log from "tester · step 3a" onward); spec.md N3 and line 617; commits a521bd8…3441c64; CI [48050768196](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48050768196) (head 3441c64, attempt 2) and [48048713281](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48048713281) (head 6931637).
- Produced: nothing (read-only).
  - Local (Ubuntu): lint 0, typecheck 0, unit 18/18, test:hooks 378/378, build exit 0, guards 105/105, smoke 6/6.
  - CI 48050768196: all 6 jobs green. e2e 138 passed. Run id `48050768196-2`. "Run scope: ok"; "Protected rows: unchanged since run start". db 202, ending with the migrations-twice line.
  - Attempt 1 failed at Supabase start on "port 54324 already in use". That was infrastructure: no tests ran, and the orchestrator re-ran only the failed jobs.
  - AC-8: `prices.spec.ts` +68/−0, no removed `expect`. No test deleted, skipped or weakened. The two 00a reset assertions (`fixtures.setup.ts:49`, `:52`) are unchanged. Must-not-change is clean.
- State: FAIL on scope only. `web/e2e/helpers/service.ts` (test path, changed in 7651c46) was not in "Files that change".
- Assumptions / open issues: [Certain] For the architect: `E2E_DIST_DIR` confinement needs adding to FR-3 N3, and spec.md:617 needs amending for `regression@pulsebay.in` in `fixtures.setup.ts` (the `fixture-hygiene.test.mjs` allow-list). [Likely] Two tester nits: the stale comment at `fixtures.setup.ts:9–11` (the record now holds digests only), and the option letters differ between two log entries.
- Next: planner/orchestrator to record service.ts; then scope re-check.

#### orchestrator · 3e scope fix, Sankar's pre-approval, Ubuntu · 2026-12-08
- **Sankar (chat, 2026-12-08):** standing pre-approval for all technical, testing, CI and regression recommendations. Functional requirements still need his decision. Merges, pushes to `main`, staging and prod deploys, and secrets stay with him. The CLAUDE.md wording will follow in a docs PR on `main`.
- Work now runs on an always-on Ubuntu machine (`~/projects/pulsebay-command-centre`). The verifier saw no difference from the Mac.
- `web/e2e/helpers/service.ts` added to "Files that change" and logged under Deviations. Scope re-check: `git diff --name-only a521bd8~1..HEAD` lists 17 files, every one now in "Files that change". **3e PASS.** 3c, 3d and 3e ticked.
- The two 00a reset assertions: under the pre-approval, the tester's option, a hash comparison that is equally strict and changes the call shape only, is taken. The tester does it in S4a's commit set, with its own red check: the "no real address in the failure output" case fails first. The verifier confirms the strictness is unchanged.
- Next: tester 4a.

#### tester · step 4a · 2026-12-08
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md (product, architecture, roadmap); spec.md FR-3 N2c, FR-7, FR-8, AC-7, "AC-7 in detail", "AC-8 in detail", Test strategy; this plan (S4 4a–4e, S6a, the log from "verifier · step 3e green check"); `scripts/regression-summary.mjs`, `.github/workflows/regression.yml` and `ci.yml` (read-only); `tests/tools/regression-summary.test.mjs`, `tests/hooks/repo-config.test.mjs`, `web/e2e/fixtures.setup.ts`, `fixtures/{guard.spec,reset,run-scope.teardown}.ts`.
- Produced:
  - `86528e9` (A, red): FR-8 `describe` in `regression-summary.test.mjs` (16 cases) with `fixtures/summary/hosted.json` (made-up; projects guards, e2e, hosted; one hosted test per status; a same-title test in e2e) and the golden `fixtures/summary/no-hosted-row.md` (today's output, date line normalised); AC-7 cases in `repo-config.test.mjs` (11), parity-step cases left for S6a. The N2c artifact name is checked by evaluating the `with.name` expression (a small GitHub-expression evaluator in the test, with its own self-check), so any equivalent expression passes.
    - `npm run test:hooks`: **405 tests, 382 passed, 23 failed** (was 378/378).
    - Red, summary (15), all because `--hosted-row` and `- Run attempt` don't exist: heading/header, heading names `--target`, 11 rows in order, argument order, status mapping, `hosted` project only, detail rules, unknown name, missing JSON, `- hosted: <name>` in Failed tests, the 20-name cap, `Run attempt: 2`, `Run attempt: 3`, output otherwise unchanged, exit 0 throughout (the hosted-rows part).
    - Red, repo-config (8), each against today's `regression.yml`: no `on.schedule`; no `prove_failure_email` input; group `regression-${{ inputs.target }}`; `timeout-minutes` 20; bare `inputs.target` in the group and the job name; first step is `actions/checkout`; no `--hosted-row` names; static artifact name on attempt 2.
    - Green on purpose (4): the `no-hosted-row.md` golden (verifier's `/tmp` mutation is its non-vacuity); secret placement (service key only in `E2E tests` env; no workflow/job-level secrets; `VITE_*` secrets only URL and anon key in `Build`); `ci.yml` has no schedule and no `secrets.`; the evaluator self-check. The secret-placement and `ci.yml` cases carry built-in negative controls (mutated copies must be flagged).
  - `b951b98` (B, red): `guard.spec.ts` privacy `describe` (18): 1 characterization green (the 00a shapes print a non-`.test` address); 17 red (helpers missing in `reset.ts`; `fixtures.setup.ts` still has the old shapes). guards 123: 106 passed, 17 failed.
  - `ad32d55` (B, change): `reset.ts` `expectBootstrapEntriesKept` (sha256 of the list prefix in order) and `expectSuperOnBootstrap` (`includes` → `toBe(true)`); `fixtures.setup.ts` calls them at lines 49 and 52; the appended-entries check and the order are unchanged; the stale 1b comment now says digests only. guards **123/123**; lint 0; typecheck 0.
- State: done
- Assumptions / open issues:
  - [Certain] Strictness of the two reset checks is unchanged: 14 input pairs give the same verdict for the old and new shapes (unchanged, appended, removed, reordered, changed, case, trailing space, emptied, empty, super in front, comma inside an entry). The verifier can confirm on `b951b98` (red) → `ad32d55` (green).
  - [Likely] For the builder (4b): failed and missing hosted rows are **added** to "Failed tests" as `- hosted: <name>` on top of the existing per-project lines (`- hosted: hosted/x.spec.ts › <name>`), so the total grows by exactly the number of failed hosted rows (6 in the fixture). Detail comes from the test-level `annotations` (the fixture also carries them in `results[].annotations`); the error line is from `results[last].error.message` / `errors[0].message`. The hosted section must be followed by a table separator line `|---|---|---|` (any `:-` alignment).
  - [Likely] For the builder (4c): exactly one `actions/upload-artifact` step and one summary step in the job; `TARGET` may be referenced as `env.TARGET` in the artifact name (the test evaluates the workflow's `TARGET:` line). The deliberate-failure step must be a `run` step with `exit 1`, the message, and an `if:` that is false with no inputs.
  - [Uncertain] none.
- Next: verifier — confirm red for the expected reason (4a): `npm run test:hooks` 405/382/23 on `86528e9`; `--project=guards` 106/17 on `b951b98` then 123/123 on `ad32d55`; the golden mutation check.

#### verifier · step 4a red check · 2026-12-08
- Read: CLAUDE.md, architecture.md; spec.md FR-7, FR-8, AC-7, "AC-7 in detail", "AC-8 in detail"; plan.md S4, "Files that change", "Must not change", and the log from "orchestrator · 3e scope fix" to "tester · step 4a"; commits 86528e9, b951b98, ad32d55, 8ca01c8 (local, unpushed).
- Produced: nothing (read-only).
  - **Scope:** test paths and plan.md only, all in "Files that change". Must-not-change clean.
  - **`test:hooks`:** 405 tests, 382 pass, 23 fail. 15 summary: no `## Hosted checks` heading, no `- Run attempt` line, Failed-tests total not grown. 8 repo-config: no schedule, no `prove_failure_email`, bare group, timeout 20, bare `inputs.target`, first step checkout, `[]` hosted-row names, static artifact name. 27 new cases = 405 − 378.
  - **The 4 cases that pass on purpose are real checks:**
    - the golden file fails when one header word is mutated;
    - the secret-placement and `ci.yml` cases flag 5 extra mutations;
    - the evaluator accepts 3 equivalent artifact-name expressions and rejects 3 wrong ones.
  - **Parity-step cases:** absent, as planned for S6a.
  - **B:** at b951b98 guards 123 tests, 106 passed, 17 failed, each for its stated reason. At HEAD 123/123.
  - **ad32d55 strictness:** the sha256 of the ordered prefix and `includes(super)` give the same verdicts as the 00a shapes (14 input pairs). The appended-entries line is unchanged and the order is kept. No address reaches any failure output.
  - No test weakened, skipped or deleted. Lint 0, typecheck 0.
- State: PASS
- Assumptions / open issues: [Certain] Guards runs must build first and leave `E2E_BASE_URL` unset; with it set, the two child-run cases fail. [Likely] The in-test evaluator is case-sensitive on context names. The builder should write `github.run_attempt`, `env.TARGET` and `inputs.target` in lower case. [Uncertain] none.
- Next: builder 4b–4d, then verifier 4e [CI]. The builder starts after the session restart (Docker install).

#### builder · steps 4b–4d · 2026-12-08
- Read: `.claude/agents/sdlc-builder.md`; CLAUDE.md (product, architecture, roadmap); spec.md FR-3 N2c, FR-7, FR-8, FR-9, AC-7, "AC-7 in detail", "AC-8 in detail"; plan.md (Files that change, Must not change, S0b, S4, the log from "tester · step 4a"); `tests/tools/regression-summary.test.mjs` and `fixtures/summary/{hosted.json,no-hosted-row.md}`, `tests/hooks/repo-config.test.mjs` (read-only); `scripts/regression-summary.mjs`, `regression.yml`, `ci.yml`, `README.md`.
- Produced:
  - `7aeb645` (4b) `scripts/regression-summary.mjs`: repeatable `--hosted-row`; `## Hosted checks (<target>)` with `| Check | Result | Detail |` and `|---|---|---|` right after the suite table (before the job table); match on the exact spec title in project `hosted` (first match across every readable `--playwright-json`); result from the last attempt's status (`passed` → pass, anything else fail; no results → test status `expected`); detail = test-level `detail` annotation, else the last result's, else the first error line (ANSI removed, ≤ 200), else `—`; missing or unreadable JSON → `missing — counted as failed`. Failed and missing rows are added to "Failed tests" as `- hosted: <name>` after the existing entries, inside the 20-name cap. `- Run attempt: <n>` under `- Run:` when `GITHUB_RUN_ATTEMPT` > 1. Still exits 0. With no `--hosted-row` the output is byte-identical to the previous script (diffed over 5 input sets × attempt unset/1; with attempt 2 only the new attempt line differs). `regression-summary.test.mjs` 44/44.
  - `6e8531b` (4c) `.github/workflows/regression.yml`: `schedule` `30 20 * * *`; dispatch inputs `target` [dev] and `prove_failure_email` (boolean, default false); workflow-level `env.TARGET: ${{ inputs.target || 'dev' }}`; group `regression-${{ inputs.target || 'dev' }}`, no cancel; job name with the same fallback; `timeout-minutes: 40`; first step the deliberate failure (`if: ${{ inputs.prove_failure_email }}`, no secret, before checkout); Playwright browser cache as `ci.yml`; `E2E_PARITY_DIR: test-results/parity` in the `E2E tests` env (the service key still only there); summary `--target "$TARGET"` plus the 11 `--hosted-row` names; upload `regression-evidence-${{ env.TARGET }}${{ github.run_attempt > 1 && format('-attempt-{0}', github.run_attempt) || '' }}`, `if: always()`, 30 days, now also `web/test-results/parity/*.txt`. No reference stack, no parity step, no psql (S6c). Proof: YAML parses (PyYAML); `grep -n 'secrets\.' .github/workflows/ci.yml` empty; `ci.yml` not in the diff.
  - `6f78577` (4d) `README.md`: new "## Nightly regression on dev" (after "Testing locally"): the 02:00 IST nightly and what it checks, evidence per attempt, one lane; running by hand and the `prove_failure_email` run; who gets failure emails (whoever last changed the cron line, with a `git log -L` to check; dispatcher for manual runs) and the GitHub email setting; owner set-up: the dev `db push --remote`, the `regression@pulsebay.in` invite (Landlord, HQ), `parity_reader` (`openssl rand -hex 32`, the FR-9 SQL, the session pooler secret) and its password rotation; Actions minutes (up to about 1,200 a month for the nightly; where to see usage; `gh run list` for run times).
  - Loop at 6f78577: lint 0; typecheck 0; `npm test` 18/18; `test:hooks` **405/405** (397/405 after 4b, the 8 remaining were the 4c workflow cases); build exit 0; `--project=guards` 123/123. Must-not-change commands clean; `git diff --name-only 58502b1..HEAD` lists only the three step files. No test path touched.
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] plan.md ticks and this entry are left uncommitted for the orchestrator's `chore(sdlc):` commit. Nothing pushed.
  - [Likely] On a `prove_failure_email=true` run the `always()` summary step also fails (no checkout, so no script) and the upload finds no files (a warning). The run still fails at its first step and checkout never runs, as AC-7 needs; the 4a case requires the summary `if:` to be exactly `always()`, so I left it. If the extra failed step is unwanted in the evidence, that is a tester/architect call.
  - [Likely] `E2E_TARGET` stays the literal `dev` ("unchanged env"), not `$TARGET`; fine while the only option is `dev`. 00c should switch it when staging is added.
  - [Uncertain] The GitHub billing menu path in the README ("Settings → Billing and licensing → Usage" for the `pulsebayai` organisation) and the notification path ("Settings → Notifications → System → Actions", taken from S0b) follow GitHub's current UI as far as I know. The reviewer should check the wording at Stage 5.
- Next: verifier — 4e (loop + [CI] run + scope checks).

#### verifier · step 4e green check · 2026-12-08
- Read: CLAUDE.md, architecture.md; spec.md FR-7, FR-8, N2c, AC-7, "AC-7 in detail", open question 6; plan.md "Files that change", "Must not change", S4, the log from "verifier · step 4a red check" to "builder · steps 4b–4d"; commits 7aeb645, 6e8531b, 6f78577, 9324feb; PR CI run [48085618643](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48085618643) (headSha 9324feb).
- Produced: nothing (read-only).
  - **Local loop:** lint 0; typecheck 0; `npm test` 18/18; `test:hooks` 405/405; build exit 0; `--project=guards` 123/123 (built first, `E2E_BASE_URL` unset).
  - **CI 48085618643:** success. changes, web, db, e2e, summary and all-green all green. ci-summary: unit 18, hooks 405, db 202, guards 123, fixtures 1, auth 3, e2e 23, smoke 6, 0 failed. The db log ends "every migration ran a second time without error", then "db-junit: 202 passed". About 5m23s. No infrastructure failures.
  - **Scope:** `git diff --name-only 58502b1..HEAD` lists only regression.yml, README.md, scripts/regression-summary.mjs and plan.md. Each build commit touches one step file and no test path. `ci.yml` has no diff against main, and has no `secrets.`. Must-not-change clean. No test weakened, skipped or deleted.
  - **regression.yml against FR-7 1, 3, 4, 7, 8, 9 and N2c:** matches. No reference stack or parity step yet (S6c).
  - **Byte-identical:** old (58502b1) and new script outputs match byte for byte on the golden inputs and two more sets covering every summary fixture plus a missing JSON, with attempt unset or 1. With attempt 2, the only difference is `- Run attempt: 2`.
- State: PASS
- Assumptions / open issues:
  - [Certain] With `prove_failure_email=true`, the `always()` summary step also fails (no checkout) and the upload warns that no files were found. Consistent with AC-7: the first failing step is the deliberate one, no secret is read, and the run fails. Optional clean-up `always() && !inputs.prove_failure_email` would need the 4a repo-config cases (lines 930, 942) changed.
  - [Likely] `E2E_PARITY_DIR` is not read by any test yet; the S6 helpers will use it.
- Next: orchestrator — tick 4e; then S5a (Sankar's dispatch D1 on dev).

#### orchestrator · S4 done · 2026-12-08
- 4e PASS; 4a–4e ticked. Pushed (head 9324feb + this log).
- Decision (technical pre-approval): **no change** to the `always()` summary/upload conditions. The second failure annotation on a `prove_failure_email` run is harmless; S12a's evidence notes it. The 4a tests stay as they are.
- Next: Sankar — 5a, dispatch D1 on dev. Then verifier checks the AC-2 evidence; then 5b (re-run as attempt 2).

#### verifier · step 5a D1 evidence · 2026-12-08
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; plan.md 5a (Verifier proof AC-2) and "orchestrator · S4 done"; spec.md AC-2, FR-3 N2a/N2c, "AC-2 and N2 in detail"; `web/e2e/smoke/smoke.spec.ts`, `web/e2e/fixtures.setup.ts`, `scripts/regression-summary.mjs`, `.github/workflows/regression.yml`; run [48089940294](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48089940294) (attempt 1, head 68fb363 = origin/feat/00b-hosted-regression); artifact `regression-evidence-dev` (ID 16181083764) and its 4 files; job log.
- Produced: nothing (read-only). Counts: guards 123/0, fixtures 1/0, auth 3/0, e2e 23/0, smoke 6/0 (156 passed, 0 failed/flaky/skipped).
- State: PASS
- Evidence: workflow_dispatch on feat/00b-hosted-regression, headSha 68fb363, run_attempt 1; `regression-evidence-dev` expires 2027-01-07T15:13:15Z (30 days); fixtures before/after hash passed; "Protected rows: unchanged since run start (5 non-fixture staff_users row(s) …; bootstrap list kept)"; "Run scope: ok, 12 row(s) created since run start, all fixture or run-tagged (run id 48089940294-1)"; smoke write listener passed on all 5 checks plus its self-test against the dev-built preview; summary has "## Hosted checks (dev)" with 11 rows "missing — counted as failed" and no "- Run attempt" line.
- Assumptions / open issues:
  - [Certain] Conclusion 'success' is as designed: the Playwright config has only the 5 projects (hosted/speed-data arrive in S6/S9); the E2E step exited 0; `regression-summary.mjs` always exits 0 and only reports. Not a masked failure.
  - [Certain] Privacy: no JWTs, sb_ keys, TOTP secrets or bootstrap/@pulsebay.in emails in the summary or artifact. Playwright's gitCommit metadata carries the commit author email and the co-author line (same as git history), and the report names the dev host (ref already public in architecture.md). Neither is a breach.
  - [Certain] Node 20 annotation (actions/cache, checkout, setup-node, upload-artifact @v4): warning only, already run on forced Node 24. No risk to 00b. Version bumps are a later chore for the planner to place.
  - [Likely] `gh run view --json attempt` isn't supported by this gh version; read `run_attempt` via the REST API. S5b's proof uses the same.
- Next: orchestrator — tick 5a; Sankar — 5b.

#### orchestrator · 5a done · 2026-12-08
- 5a ticked; AC-2 evidence is run 48089940294.
- Flag for the planner at merge (roadmap, on `main`): bump the four `@v4` GitHub actions to their Node-24 majors as a debt line or a 00c item.
- Next: Sankar — 5b (re-run D1 as attempt 2); then verifier checks the attempt-2 evidence.

#### verifier · step 5b attempt-2 evidence · 2026-12-08
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; plan.md 5b (Verifier proof), 5c, "verifier · step 5a D1 evidence", "orchestrator · 5a done"; spec.md FR-3 N2a/N2b/N2c, "AC-2 and N2 in detail"; run [48089940294](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48089940294) via REST (run_attempt 2, attempts/1), its artifacts list, artifact `regression-evidence-dev-attempt-2` (ID 16186916328); attempt-1 and attempt-2 job logs. Repo head ae68b76.
- Produced: nothing (read-only). Counts: guards 123/0, fixtures 1/0, auth 3/0, e2e 23/0, smoke 6/0 (156 passed; 0 failed, flaky or skipped).
- State: FAIL (one proof item). Everything else PASS: workflow_dispatch, headSha 68fb363, run_attempt 2; `regression-evidence-dev-attempt-2` expires 2027-01-07T16:03:14Z; before/after hash and "Protected rows: unchanged … bootstrap list kept"; "Run scope: ok, 7 row(s) … (run id 48089940294-2)"; tags `-2` only; "- Run attempt: 2"; smoke write listener and self-test pass; 11 hosted rows "missing — counted as failed" as expected; N2a: attempt-1 rows outside attempt 2's window, no interaction; privacy clean.
- Failure: attempt 1's `regression-evidence-dev` (ID 16181083764, uploaded 15:13:16Z per the attempt-1 log) is gone after "Re-run all jobs": 404 by ID; absent by run, by name and repo-wide. N2c's "attempt 1's evidence is kept" doesn't hold on GitHub.
- Assumptions / open issues:
  - [Certain] Not a builder or test fault: the N2c name was applied correctly.
  - [Certain] Attempt 1's evidence survives only in its job log and in the 5a session-log entry. The AC-2 artifact cited in 5a is gone.
  - [Likely] GitHub deletes an earlier attempt's artifacts on "Re-run all jobs".
- Next: Blocked - needs architect (FR-3 N2c / AC-2 evidence): (a) amend N2c and the 5b proof to accept replacement, attempt-1 evidence = job log + 5a log, and copy the attempt-2 summary into the feature's evidence; (b) make attempt-1 evidence durable by design (`$GITHUB_STEP_SUMMARY` per attempt, or a repo copy before any re-run), with builder change and tests; (c) re-cite AC-2 on attempt 2's artifact and drop the "still listed" clause.

#### architect · 5b evidence blocker · 2026-12-08
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; spec.md (Decisions, AC-2, AC-7, FR-3, FR-7, "AC-2 and N2 in detail", "AC-7 in detail", Proposed architecture changes); plan.md (S5, S11, S12, Proof of done, the log from "verifier · step 5a D1 evidence"); `regression.yml`, `scripts/regression-summary.mjs` (stdout and `$GITHUB_STEP_SUMMARY`), `README.md` "Nightly regression on dev", `tests/hooks/repo-config.test.mjs` (what it asserts); REST: run 48089940294 (attempts 1 and 2, artifacts, artifact 16181083764 = 404, attempt-1 job 147560528602 and its log, check-run output), CI run 48050768196 (attempts, artifacts), the repo's artifact-and-log retention (90 days); actions/upload-artifact README; GitHub docs on re-running workflows, the artifacts REST API and job summaries; community discussion 17854 (GitHub Support, relayed) and upload-artifact issue 585.
- Produced: spec.md (Decisions note; AC-2 bullet 1; FR-3 N2c amended with "What GitHub keeps" and the four-part evidence rule; "AC-2 and N2 in detail": P2 uses `--failed`, attempt-1 artifact no longer expected, AC-2 citation; "AC-7 in detail" scheduled-run summaries copied; Proposed architecture changes item 4 reworded, new item 6). plan.md (Files that change: `evidence/` row, README and `regression.yml` rows; the Hosted-proof evidence rule; 5b proof and evidence copies; 5c split into two owner sequences with `gh run rerun <id> --failed` and an informational artifact check; new 5d builder wording step with exact text; 11c, 12b, 12c, Proof of done AC-2; Deviations). Commit: see `arch:` commit after this entry.
- Decision: **option (a), sharpened, with no workflow, code or test change.**
  - Verified: "Re-run all jobs" deleted attempt 1's artifact on 48089940294 (REST 404; only `regression-evidence-dev-attempt-2` listed). "Re-run failed jobs" kept attempt 1's artifacts on CI run 48050768196, including `ci-summary` from the `summary` job, which was itself re-run (two `ci-summary` artifacts, 11:35 and 14:17 UTC). The attempt-1 job log is still downloadable after the re-run. Log and artifact retention is 90 days. `regression-summary.mjs` already prints the summary to stdout and appends it to `$GITHUB_STEP_SUMMARY`. The attempt-1 summary printed in the log is byte-identical to the 5a download in the scratchpad. The check-run `output.summary` is null.
  - Not verifiable from official docs: none of the upload-artifact README, the re-run docs or the artifacts REST docs mention re-runs. The deletion rule comes from GitHub Support, as relayed in community discussion 17854: "re-run all jobs" removes and replaces the artifacts; a subset re-run doesn't delete them. Issue 585 reports per-attempt names don't help. Our run confirms the first point.
  - Inferred: that `--failed` keeps attempt 1's artifact for a **one-job** workflow. The ci.yml evidence is from a multi-job run. P2 records it, but the outcome doesn't affect pass or fail. Also inferred: that the run page keeps a job summary per attempt. GitHub documents no retention or API for it, so it is never evidence.
  - Why not (b): a new `$GITHUB_STEP_SUMMARY` write is already there and isn't durable or machine-readable. Uploading elsewhere or committing from CI would add secrets or write access for no gain over the job log plus a repo copy. Why not (c) alone: it would leave attempt 1 uncited and the N2c and README claims false.
- State: done
- Assumptions / open issues:
  - [Certain] 5b can be ticked once the orchestrator commits the two D1 summary copies (sources and target paths in 5b); every other proof item passed in the verifier's attempt-2 entry.
  - [Certain] 5d is wording only. No test reads either sentence; the repo-config upload cases stay green.
  - [Likely] `gh run rerun <id> --failed` keeps attempt 1's artifact on P2; if it doesn't, the 5d README sentence needs one more correction (architect), and P2 still passes on the committed copy.
  - [Uncertain] intent.md line 38 still says the artifact "is kept about 30 days"; true at upload, planner may add the same parenthesis. Non-blocking.
  - **Flag for architecture.md** (no lock; also written as spec "Proposed architecture changes" item 6 and item 4's last bullet, for the orchestrator on `main` after merge, with Sankar's OK): Release & regression policy item 4 gains "'Re-run all jobs' deletes earlier attempts' artifacts; job logs, including the printed summary, are kept 90 days per attempt; any run cited as evidence has its summary copied into the repo (feature `evidence/` or `sdlc/releases/<Rn>/evidence/`) before it is re-run; failed runs are re-run with 'Re-run failed jobs'; the run page's job summary is not evidence." The decision-log row "evidence per run attempt" is reworded to match. `sdlc/releases/README.md` should gain the same "copy before re-running" line (00c or the R1a release prep; tester-checked file, so test first).
- Next: orchestrator — copy the two D1 summaries per 5b (`cmp` each), commit `chore(sdlc):`, tick 5b, push; then builder 5d (any time before 11a) with verifier check; then 5c per the amended sequences (orchestrator branches, tester commit, Sankar's attempt 1, stop for the evidence copy, then `--failed`).

#### orchestrator · 5b done · 2026-12-08
- Copied the two D1 summaries into `evidence/` per the amended N2c: `D1-48089940294-attempt-1-summary.md` (sha256 9126d230…, from the 5a download) and `D1-48089940294-attempt-2-summary.md` (77c0e8d7…, from the 5b download). `cmp` identical to the sources; no `@`, `eyJ`, `sb_` or `supabase.co` in either.
- 5b ticked under the amended proof (attempt-1 artifact no longer expected; job log 147560528602 + repo copy cite it).
- Next: builder 5d (wording), then verifier; orchestrator + tester start 5c (P2).

#### builder · step 5d · 2026-12-08
- Read: CLAUDE.md (and imports); plan.md 5d, "architect · 5b evidence blocker", "orchestrator · 5b done"; `.github/workflows/regression.yml` (upload step); `README.md` "## Nightly regression on dev".
- Produced: 1e01853 `build: 00b S5d: re-run evidence wording (FR-3 N2c)` — `regression.yml`: the two comment lines above `- name: Upload regression evidence` replaced by the plan's three (indented 6 spaces, matching the step; the plan's code block's extra indent is the markdown list's); `README.md`: the "Each run keeps its results for 30 days" paragraph replaced by the plan's text verbatim. `git diff` touched only those lines (2 files, +3/−2). This tick and entry are in a separate `chore(sdlc):` commit.
- Proof: YAML parses (PyYAML `safe_load`); lint 0, typecheck 0, unit 18/18, `test:hooks` 405/405 (repo-config upload cases green). Not pushed.
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] wording only; no behaviour change. [Likely] if P2 (5c) shows `--failed` does not keep attempt 1's artifact, the README sentence "which keeps them" needs the architect's correction (as the architect's entry notes).
- Next: verifier — full step check

#### tester · step 5c P2 throw · 2026-12-08
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; plan.md step 5c; spec.md FR-3 N2a/N2b/N2c and "AC-2 and N2 in detail" (Proof P2); `web/e2e/specs/prices.spec.ts`.
- Produced: `web/e2e/specs/prices.spec.ts` on `proof/00b-rerun-leftover` (never merged): 4 added lines, no removals; `if (process.env.GITHUB_RUN_ATTEMPT === "1") throw new Error("P2: deliberate stop after scheduling");` after the save, its service read-back and the History "Scheduled" checks, before this run's cancel. Commit 76f7add, pushed by the orchestrator (no PR). typecheck and lint exit 0.
- State: done
- Assumptions / open issues: [Certain] Attempt 1 leaves one scheduled all-locations monthly `dedicated_workstation` version with reason `E2E scheduled price <run id>-1`, created by the super fixture user. [Certain] On attempt 2 the N2b clean-up reason is `E2E cleanup <run id>-2`. [Likely] Serial mode: on attempt 1, "saved staff sign-in" in prices.spec.ts is skipped (one failure plus one skip); both pass on attempt 2. [Uncertain] Not run against dev here; the proof is the D2 dispatch.
- Next: Sankar — P2 attempt 1; verifier checks it; orchestrator saves the summary; then `gh run rerun <id> --failed`.

#### verifier · step 5d · 2026-12-08
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; plan.md 5d, "architect · 5b evidence blocker", "builder · step 5d"; commits 1e01853, 04ef89c, f6233cf; proof branch 76f7add against dfa978c; PR #12; CI run [48103303878](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48103303878) (headSha f6233cf).
- Produced: nothing (read-only).
  - **Scope:** 1e01853 = regression.yml (+2/−1) and README.md (+1/−1), no test paths; 04ef89c and f6233cf = plan.md only.
  - **Wording:** exact-text `diff` of both replacements against plan lines 206–208 and 211: identical.
  - **Local:** YAML parses (regression.yml, ci.yml); lint 0, typecheck 0, unit 18/18, hooks 405/405.
  - **CI 48103303878:** full suite (changes, web, db, e2e, all-green, summary all success); db 202 passed plus the migrations-twice line; e2e 156 passed.
  - **Proof branch:** only `web/e2e/specs/prices.spec.ts`, 4 added, 0 removed.
- State: PASS
- Assumptions / open issues: [Uncertain] The README says `--failed` "keeps" the earlier attempt's results; unproven until P2 records it. If not, the architect corrects the sentence (5c).
- Next: Sankar — P2 attempt 1 on `proof/00b-rerun-leftover`; stop for the attempt-1 evidence copy before the `--failed` re-run.

#### verifier · step 5c P2 attempt 1 · 2026-12-08
- Read: CLAUDE.md (and imports); plan.md 5c (as amended), "architect · 5b evidence blocker", "tester · step 5c P2 throw"; spec.md FR-3 N2a/N2b/N2c and "AC-2 and N2 in detail" (P2); run [48104539320](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48104539320) via REST (attempt 1, job 147612592431 and its log); artifact `regression-evidence-dev` (ID 16187748578); commit 76f7add.
- Produced: nothing (read-only). Counts: guards 123, fixtures 1, auth 3, e2e 21 passed + 1 failed + 1 skipped, smoke 6. Total 154 passed, 1 failed (P2 throw), 1 did not run (serial), 0 flaky.
- State: PASS
- Assumptions / open issues:
  - [Certain] The only failure is `prices.spec.ts:135`, "P2: deliberate stop after scheduling", at the E2E tests step; the only skip is `prices.spec.ts:216` (serial mode). Setup, build, summary and upload steps succeeded.
  - [Certain] Hash unchanged (sha256 f9eecffd…db63). "Run scope: ok, 8 row(s) … (run id 48104539320-1)".
  - [Certain] Leftover reason `E2E scheduled price 48104539320-1`, scheduled from 5 Dec 2036 (report error context and trace). No `E2E cleanup` text anywhere.
  - [Certain] summary.md (sha256 f88d6746…49e9) has 0 addresses, `eyJ`, `sb_` or `supabase.co`, and matches the job log.
  - [Certain] Artifact ID 16187748578, expires_at 2027-01-07T16:23:45Z.
  - [Uncertain] Whether `--failed` keeps artifact 16187748578; recorded in the attempt-2 check.
- Next: orchestrator — commit the attempt-1 summary; Sankar — `gh run rerun 48104539320 --failed`.

#### orchestrator · P2 attempt-1 evidence saved · 2026-12-08
- `evidence/P2-48104539320-attempt-1-summary.md` committed; `cmp` identical to the download, sha256 f88d6746…, no `@`, `eyJ`, `sb_` or `supabase.co`.
- Next: Sankar — `gh run rerun 48104539320 --failed`; then verifier — attempt-2 check, including whether artifact 16187748578 is still listed.

#### verifier · step 5c P2 attempt 2 · 2026-12-08
- Read: CLAUDE.md (and imports); plan.md 5c (as amended), "verifier · step 5c P2 attempt 1", "orchestrator · P2 attempt-1 evidence saved"; spec.md FR-3 N2a/N2b/N2c and "AC-2 and N2 in detail" (P2). Run [48104539320](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48104539320) via REST (run_attempt 2; job 147634899288 and its log); the run's artifacts list; `GET /actions/artifacts/16187748578`; artifact `regression-evidence-dev-attempt-2` (ID 16191665992); attempt 1's trace.
- Produced: nothing (read-only). Counts: guards 123, fixtures 1, auth 3, e2e 23, smoke 6. Total 156 passed, 0 failed, 0 skipped, 0 flaky.
- State: PASS
- Assumptions / open issues:
  - [Certain] Attempt 2: head 76f7add, conclusion success. `prices.spec.ts:135` (super) and `:216` (staff) passed with retry 0.
  - [Certain] The N2b clean-up ran: the foreign-version check passed, then `Fill "E2E cleanup 48104539320-2"`, then "the leftover scheduled version 261b4597-… is gone". That ID is attempt 1's row with reason `E2E scheduled price 48104539320-1`, from 2036-12-05. Exactly one leftover cancelled. Proof from the report's step data, not a dev query.
  - [Certain] "Run scope: ok, 7 row(s) … (run id 48104539320-2)". "Protected rows: unchanged … sha256 f9eecffd…db63; bootstrap list kept", same as attempt 1.
  - [Certain] Artifact ID 16191665992, expires 2027-01-07T16:54:43Z. summary.md sha256 c90f18d2…c400, has `- Run attempt: 2`, no `@`, `eyJ`, `sb_` or `supabase.co`.
  - [Certain] Record: after `gh run rerun --failed`, attempt 1's `regression-evidence-dev` (ID 16187748578) is still listed and returns 200. The 5d README sentence holds for this one-job workflow; nothing for the architect.
- Next: orchestrator — commit the attempt-2 summary, tick 5c, delete the proof branch.

#### orchestrator · 5c done; S5 complete · 2026-12-08
- `evidence/P2-48104539320-attempt-2-summary.md` committed (`cmp` identical, sha256 c90f18d2…, no `@`, `eyJ`, `sb_` or `supabase.co`). 5c ticked. `proof/00b-rerun-leftover` deleted on origin and its local worktree removed.
- S5 (5a–5d) done. Next: tester 6a (parity tests, red), per the plan.

### 2026-12-08 (session end)
- Done: S4 (4a–4e) and S5 (5a–5d). D1 dev run 48089940294 green (AC-2), re-run evidence rule amended by the architect (re-run with `--failed`; summaries copied to `evidence/` before any re-run), P2 proof 48104539320 green, proof branch deleted. CI green on the feature head.
- In progress: tester 6a was stopped part-way when Sankar shut the machine down. Its unreviewed, uncommitted work is in `git stash` as "00b 6a tester WIP (stopped mid-step 2026-12-08, unreviewed)" (partial `parity.spec.ts`, `tests/parity/`, `playwright-projects.test.mjs`, `run.sh` and `repo-config.test.mjs` edits). Next session: restore it with `git stash pop` and have the tester review and finish 6a from there (or drop it and start 6a fresh). Nothing from it is committed.
- Blocked / failing: none.
- Next step: tester 6a (finish), verifier 6b. Sankar: 6d (`parity_reader` and the `DEV_PARITY_DB_URL` secret) any time; instructions are in step 6d (run from `~/projects/pulsebay-command-centre`).
- Decisions made (cross-cutting, flag for architecture.md at merge): the evidence rule (re-run failed runs with "Re-run failed jobs"; copy a cited run's summary into the repo before any re-run; "Re-run all jobs" deletes earlier attempts' artifacts; job logs are kept 90 days); bump the four `@v4` actions to their Node-24 majors (debt line or 00c); the CLAUDE.md and architecture.md Mac/no-Docker wording is out of date (Ubuntu with Docker since 2026-12-08).

### 2026-12-09

#### tester · step 6a · 2026-12-09
- Read: CLAUDE.md (product, architecture, roadmap); spec.md FR-4 (incl. "Platform defaults", "Detail annotations"), FR-7, FR-8, Test strategy "AC-4 in detail" and "AC-7 in detail"; this plan (How every step runs, S6 6a–6g, architect Stage 3a review item 6, the 2026-12-08 session end); `.github/workflows/regression.yml`, `tests/run.sh`, `tests/shim.sql`, `tests/db-junit.mjs`, `tests/hooks/repo-config.test.mjs`, `web/e2e/playwright.config.ts`, `web/e2e/guards/scheduled-prices.spec.ts` (dynamic-import precedent). Reviewed the restored, unreviewed 6a WIP and kept, fixed or finished each file as below.
- Produced: this `test:` commit.
  - `tests/parity/manifest.sql` (WIP kept, reviewed): every FR-4 line shape; md5 for bodies, views, policies, constraints, indexes, triggers; `begin transaction read only`, `search_path = pg_catalog`, sorted `collate "C"`, QUIET so only manifest lines print. Postgres 16 and 17 give the same 666 lines on the CI shim.
  - `tests/run.sh` manifest block (WIP rewritten): psql stderr captured and reported as `ERROR:  FAIL parity manifest: psql failed on run <n>`; byte-identical twice; sorted (C); only known first words; the six sections; non-vacuity now asserts the control copy (policy lines removed) reports exactly `missing section policy` (the WIP printed `missing section: <name>` and only checked a non-zero return). Local Postgres 16 (Docker): `ok  parity manifest ran: 666 lines, identical twice, every section present`; `db-junit` 203 passed, 0 failed (floor 191). Mutations each turn it red: no QUIET (not sorted), no policy lines (`missing section policy`), random suffix (the two runs differ), unsorted, SQL error (psql failed on run 1), a stray line, a section check that always passes (control not reported).
  - `web/e2e/guards/parity.spec.ts` (WIP kept, two cases added): plain integers (`1200 of 1200 migrations`, `1001 differences in 1234 lines`, `(20 of 1001 differences listed)`) and singular `line` (`0 differences in 1 line`, `1 difference in 1 line`). 60 cases. Red: all 60 `Error: Cannot find module '…/web/e2e/helpers/parity.ts' imported from …/guards/parity.spec.ts`; the other 123 guard cases pass. Consistency: a throwaway implementation (scratch only, not committed) passes all 60; 6 mutations of it (always plural, `toLocaleString`, suffix at k = 0, platform lines in row 3, no URL strip, no 20-cap) each fail 1–13 cases.
  - `tests/hooks/repo-config.test.mjs` (WIP had imports only): new `describe` "00b S6a regression.yml: the parity step" (5) and a self-check `describe` (5). The step's `run:` is executed under `bash -eo pipefail` with a fake `psql` (no network, no DB), so (a) and (c) are behaviour, not text. Red (4), each because there is no parity step: secret placement (`no step in the regression job reads secrets.DEV_PARITY_DB_URL (no parity step)`); empty secret and dev psql (`exactly one step reads secrets.DEV_PARITY_DB_URL (found 0: regression.yml has no parity step)`); PG*/reference (`no step writes reference.txt from tests/parity/manifest.sql`). Green on arrival (1): the upload already lists `web/test-results/parity/*.txt` (4c). Self-checks green (5): a synthetic step written as plan 6c says passes every check; job-, workflow-level, inline, E2E-env and two-step secrets, each PG* variable at both levels, a reference without the full URL, no empty check (`psql ""`), a direct `> dev.txt`, unstripped stderr, missing `-X`/`ON_ERROR_STOP=1`, a failing exit, and a dropped upload path are each flagged.
  - `tests/tools/playwright-projects.test.mjs` (WIP kept): one case; local half passes, dev half fails `E2E_TARGET=dev lists no hosted project: guards, fixtures, auth, e2e, smoke` (about 1.5 s).
  - `npm run test:hooks`: 416 tests, 411 pass, 5 fail (the 4 parity-step cases + playwright-projects), floor 300. lint 0, typecheck 0.
- State: done
- Assumptions / open issues:
  - [Certain] Plan 6a's red reason "no `web/test-results/parity/` in the upload" is out of date: 4c already uploads `web/test-results/parity/*.txt`, so that case is green on arrival (its non-vacuity is the self-check).
  - [Certain] The repo-config cases add (c) of plan 6c (dev psql `-X`, `ON_ERROR_STOP=1`, temp file, `dev.txt` only on exit 0, URL-stripped `dev.error.txt`) on top of the (a) and (b) the plan names, since 6c fixes that behaviour exactly. The builder's step must take the dev URL from `env.DEV_PARITY_DB_URL`, write under `web/test-results/parity/`, and exit 0 (or set `continue-on-error: true`) when the dev side fails.
  - [Certain] The manifest line (`ok  … 666 lines …`) adds 1 `ok` line to the `db` job; 6g raises `MIN_CHECKS` from the first green CI `db` log after this commit.
  - [Likely] Pre-existing flake, not from this step: `production-gate.test.mjs` "node missing from PATH" failed once in 4 local `test:hooks` runs with `the hook did not run (EPIPE)` (the hook exits before reading stdin). It passes alone and in the other 3 runs. A fix (treat EPIPE with an exit status as a result) is a change to an existing test, so it is a proposal for Sankar, not made here.
  - [Uncertain] Whether the hosted reference (Supabase CLI stack, Postgres 17) and dev give identical `grant schema public …` and owner lines is only proven on D3.
- Next: verifier — confirm red for the expected reason (6b): `--project=guards` 183 tests, 123 pass, 60 fail (module not found); `npm run test:hooks` 416/411/5; [CI] `db` prints the manifest `ok` line.

#### orchestrator · 0a ticked · 2026-12-09
- Proof checked: the branch's roadmap header shows `Schema lock: 00b (service_role grants migration)`; draft PR #12 exists; its first CI run 48035226111 (c233116) took the docs-only path (`changes`, `summary`, `all-green` success; `web`, `e2e`, `db` skipped).
- Next: orchestrator pushes a2b315b for the 6a [CI] `db` proof; verifier — 6b red check.

#### verifier · step 6b red check · 2026-12-09
- Read: CLAUDE.md and product docs; plan.md (How every step runs, Must not change, S6 6a–6c and 6g, tester 6a and orchestrator 0a entries); commits a2b315b, dcef824; CI 48217216798 (head dcef824; jobs db 148008071737, web 148008071677, e2e 148008071661).
- Produced: nothing (read-only). Scope: a2b315b = 5 test-path files + plan.md log; no deletions apart from 2 widened import lines in repo-config.test.mjs; run.sh additions only; dcef824 = plan.md only. guards 183/123/60 (all 60 parity.spec.ts, module not found ../helpers/parity); test:hooks 416/411/5 (4 parity-step "no parity step", 1 playwright-projects "no hosted project"); lint 0, typecheck 0, unit 18/18, build 0. CI: failure as expected; db green, `ok  parity manifest ran: 666 lines, identical twice, every section present`, migrations-twice ok, db-junit 203 passed; web only test:hooks red (same 5); e2e 156 passed / 60 failed (parity.spec.ts only).
- State: PASS
- Assumptions / open issues: [Certain] 6g floor: 203 (n = 666). [Certain] The upload case is green on arrival because 4c built it; a self-check shows it can fail; plan 6a red-reason text is stale (planner). [Certain] The extra (c) dev-psql case matches 6c exactly; planner adds it to 6a's list. [Certain] production-gate.test.mjs:335 "node missing from PATH" EPIPE flake predates this step: 3 of 15 local runs (4 of 19 with the tester's); not seen in CI; tester proposes a fix, Sankar approves.
- Next: tester — 6c `helpers/parity.ts`, the `hosted` project (dev only) and `hosted/parity.spec.ts`; then builder — the `regression.yml` parity step (6c a–c).

#### tester · step 6c · 2026-12-09
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md (product, architecture, roadmap); spec.md FR-4 (Comparison, Platform defaults, Detail annotations), FR-7 step 6, FR-8 (row names, detail fallback), "AC-4 in detail"; this plan S6 6a–6c and the tester 6a / verifier 6b entries; `web/e2e/guards/parity.spec.ts` (interface, unchanged), `web/e2e/playwright.config.ts`, `tests/tools/playwright-projects.test.mjs`, `.github/workflows/regression.yml` and `scripts/regression-summary.mjs` (read-only).
- Produced: this `test:` commit.
  - `web/e2e/helpers/parity.ts`: `ROW_TITLES`, `readParityInputs(dir)`, `compareParity(inputs)` per the interface in `guards/parity.spec.ts` (multiset diff, routing by first word, FR-4 detail wording, 20-line cap, input problems in the order files, reference, dev; `dev.error.txt` wins over `dev.txt`; every `postgres://`/`postgresql://` URL replaced by `<url removed>`).
  - `web/e2e/hosted/parity.spec.ts`: three top-level tests titled exactly "Parity: every migration applied", "Parity: no unrecorded objects", "Parity: grants match the migrations". Each sets one `detail` annotation (only when the detail is not null), attaches `parity-row-<n>.txt` (message, every difference, row 3's informational platform-default lines), then fails with `new Error(row.message)` when the row fails. Reads `E2E_PARITY_DIR` resolved against `web/` (default `test-results/parity`).
  - `web/e2e/playwright.config.ts`: `hosted` project (testMatch `e2e/hosted/*.spec.ts`, no dependencies, no browser) only when `E2E_TARGET=dev`; header comment updated.
  - Results: lint 0, typecheck 0; build with dummy `VITE_*` 0; `--project=guards` 183 passed (the 60 parity cases now green); `npm run test:hooks` 416 / 412 pass / 4 fail, exactly the 4 repo-config parity-step cases ("no parity step" / "no step writes reference.txt from tests/parity/manifest.sql"); `playwright-projects.test.mjs` green. Local hosted check (scratch folder, `E2E_TARGET=dev --project=hosted`): a grant plant gives rows 1–2 pass with details `2 of 2 migrations`, `0 differences in 1 line`, row 3 fails with detail `1 difference in 1 line; platform defaults: 1 difference (informational)`; a `dev.error.txt` holding a URL fails all three with no annotation and the URL absent from `results.json`.
- **What the builder's parity step must produce** (FR-7 step 6; the helper reads nothing else):
  - Folder `web/test-results/parity/` (the `E2E tests` step already sets `E2E_PARITY_DIR: test-results/parity`, relative to `web/`). The step must run **before** `E2E tests` (the `hosted` project reads the files during that step) and always let the job continue.
  - `files.txt`: one migration version per line, the digits before the first `_` of each `supabase/migrations/*.sql` file name (e.g. `20261128000001`). Any order; `\n` endings; nothing else on the line.
  - `reference.txt`: the raw stdout of `psql -X -v ON_ERROR_STOP=1 -At postgresql://postgres:postgres@127.0.0.1:54322/postgres -f tests/parity/manifest.sql` on the reference stack (full explicit URL). If the reference fails, leave the file absent or empty (rows then fail "reference.txt is missing/empty"); don't write partial output (temp file then move is safest).
  - `dev.txt`: the raw stdout of the same manifest on dev via `"$DEV_PARITY_DB_URL"` (from the step's `env` only), written through a temp file and moved to `dev.txt` only on exit 0.
  - `dev.error.txt`: only when the dev side fails. Empty secret → exactly `DEV_PARITY_DB_URL is not set` (psql not run). psql failure → its stderr through `sed -E 's#postgres(ql)?://[^[:space:]]*#<url removed>#g'`. The helper trims it and fails every row with `dev manifest failed: <text>`; it also strips URLs itself (defence in depth). If `dev.error.txt` exists, `dev.txt` is ignored.
  - No other format: lines are compared byte for byte (only `\r`/`\n` endings and blank lines are tolerated), so no headers, `psql` footers or trimming.
- State: done
- Assumptions / open issues:
  - [Certain] Playwright prefixes a failing test's error with `Error: `, so a null-detail row's FR-8 fallback reads `Error: dev manifest failed: …` (or `Error: files.txt is missing`). The reason is still the first line; no summary change proposed.
  - [Certain] With `E2E_TARGET=dev` and no `fixtures` project in the run, the run-scope teardown reports "Run scope: skipped on dev …" (FR-3 behaviour). The nightly runs all projects, so it doesn't arise there; it only affects local `--project=hosted` runs.
  - [Certain] The three `hosted/parity.spec.ts` titles have no title test until 9a (as planned); the rows are proved on D3.
  - [Likely] `production-gate.test.mjs` "node missing from PATH" EPIPE flake (pre-existing) did not show in this step's run.
- Next: builder — `regression.yml` FR-7 steps 2, 5 and 6 (6c a–c); then verifier — the 4 repo-config parity-step cases turn green.

#### builder · step 6c · 2026-12-09
- Read: `.claude/agents/sdlc-builder.md` brief; CLAUDE.md (product, architecture, roadmap); spec.md FR-4 "Reference", FR-7; plan.md S6 6a–6c, tester 6a, verifier 6b and tester 6c entries; `.github/workflows/ci.yml` (setup-cli pin, background start, wait); `.github/workflows/regression.yml`; `supabase/config.toml` (`[db] major_version = 17` already, unchanged); `tests/hooks/repo-config.test.mjs` lines 575–1340 (read-only).
- Produced: this `build:` commit. `.github/workflows/regression.yml` only: after checkout, `supabase/setup-cli@1dedf2c611547ede7232d26866dd3c56ab903bbb` (v1.7.3) with `version: 3.5.0` and "Start reference Supabase (background)" (same `-x` list and exit-file pattern as `ci.yml`); after "Check dev is up", "Wait for reference Supabase" (360 × 1 s, as `ci.yml`, `continue-on-error: true`, see Deviations) and "Parity manifests" (before Build and E2E tests): `DEV_PARITY_DB_URL: ${{ secrets.DEV_PARITY_DB_URL }}` in its env only; `files.txt` from `supabase/migrations/*.sql` versions; `reference.txt` from `psql -X -v ON_ERROR_STOP=1 -At postgresql://postgres:postgres@127.0.0.1:54322/postgres -f tests/parity/manifest.sql` via temp file; (a) empty secret → `dev.error.txt` = `DEV_PARITY_DB_URL is not set`, no dev psql, exit 0; (b) no `PG*`/`DATABASE_URL` anywhere; (c) dev psql `-X -v ON_ERROR_STOP=1 -At "$DEV_PARITY_DB_URL"` into a temp file, `mv` to `dev.txt` only on exit 0, else stderr through `sed -E 's#postgres(ql)?://[^[:space:]]*#<url removed>#g'` to `dev.error.txt`; always exits 0. Existing steps unchanged.
- Results: YAML parses (PyYAML); lint 0; typecheck 0; build (dummy `VITE_*`) 0; `npm run test:hooks` 416 / 412 pass / 4 fail. The 5 real-file cases of "00b S6a regression.yml: the parity step" are all green (the 4 that were red now pass). The 4 failures are the self-checks in "00b S6a parity-step checks (self-check on synthetic steps)", each because the real `regression.yml` now has a parity step: they insert `GOOD_STEP` into the real file, so `onlyStep` finds 2 steps (`2 !== 1`) and `paritySecretProblems` reports `secrets.DEV_PARITY_DB_URL is read in 2 steps`; `referenceProblems(real())` is also asserted to be flagged ("no reference step is flagged"), which can't hold once the step exists. No compliant `regression.yml` can make these green. The production-gate EPIPE flake did not show.
- State: blocked · fix attempts used: 0
- ~~Blocked - needs tester~~ **Resolved 2026-12-09 by tester `0abb0ea` (option 1; see `tester · 6c unblock and flake fix`).** Was: the S6a self-checks (`tests/hooks/repo-config.test.mjs` ~1264–1328) assume `regression.yml` has no parity step. Options: (1) build the self-check base from `real()` with the real parity step removed (drop the step block that reads `secrets.DEV_PARITY_DB_URL`, and use that stripped text for `referenceProblems(...)`'s "no reference step" control and the 'no step at all' mutation); or (2) use a fixed synthetic workflow text (a copy of the pre-6c `regression.yml`) as the base. Either keeps every assertion as strict. Tester proposes, Sankar approves (pre-approved as technical).
- Assumptions / open issues: [Certain] Only `regression.yml` changed; `ci.yml` and `config.toml` untouched. [Likely] `ubuntu-latest` ships `psql` (16) that reads a Postgres 17 server non-interactively; the `apt-get` fallback covers its absence. [Uncertain] Whether the reference stack and the dev Playwright run fit the runner's memory together; if D3 shows pressure, a `supabase stop` after the parity step is a candidate (planner/architect).
- Next: tester — fix the S6a self-check base; then verifier — full 6c check.

#### tester · 6c unblock and flake fix · 2026-12-09
- Read: `.claude/agents/sdlc-tester.md` brief; CLAUDE.md (product, architecture, roadmap); this plan S6 6c, the verifier 6b red check (flake note) and builder 6c (blocked) entries; `.github/workflows/regression.yml` (read-only, as of `beb639d`); `tests/hooks/repo-config.test.mjs` (S6a parts); `tests/hooks/production-gate.test.mjs` (`runHook`, R10); `.claude/hooks/production-gate.sh` (read-only).
- Produced:
  - `0abb0ea` `test: 00b 6c self-check base excludes the real parity step` (`tests/hooks/repo-config.test.mjs` only). Builder's option 1: new `withoutParitySteps(text)` drops each regression-job step that reads `secrets.DEV_PARITY_DB_URL` or writes `reference.txt` from `tests/parity/manifest.sql` (the reference start/wait steps don't match either and stay). The self-checks' `real()` now returns that base and asserts it has no parity-secret step and that `referenceProblems` reports exactly `no step writes reference.txt from tests/parity/manifest.sql`. Every existing assertion unchanged; the 5 real-file cases untouched. One new self-check: the base removes exactly one contiguous block starting `- name: Parity manifests` that reads the secret, keeps every other step name in order, is a no-op on text with no parity step, and strips `GOOD_STEP` again.
  - `test: 00b production-gate harness tolerates EPIPE when the hook exits early` (`tests/hooks/production-gate.test.mjs` only; this commit). `runHook` accepts `r.error.code === 'EPIPE'` only when `r.status !== null` and `r.signal === null`; any other error, or EPIPE without a status, still fails "the hook did not run". Callers still assert the exact exit code and stderr. Hook untouched.
- Results:
  - Mutation proof for task 1 (scratch copies, deleted): base not stripped → 4 original self-checks + the upload self-check + the base check fail; each of `paritySecretProblems`, `pgVarProblems`, `referenceProblems` (URL check), `emptySecretProblems`, `devRunProblems`, `parityUploadProblems` forced to `[]` → its self-check fails; a base that also strips "Wait for reference Supabase" → the base check fails.
  - Flake: before the fix, 2 of 10 full `npm run test:hooks` runs failed with EPIPE. After: 20 consecutive full runs, 417/417 each, 0 failures. Instrumented copy, 120 runs of the R10 case under 8-way load: the EPIPE path was taken 31 times, each with status 2 and the "Node.js is not on PATH" stderr, all passing. Negative controls: expected exit 3 → 80/80 runs fail (29 through the EPIPE path, "expected exit 3 (blocked), got 2"); forged EPIPE with null status → fails "the hook did not run (EPIPE)"; forged non-EPIPE error with a status → fails "the hook did not run (EACCES)".
  - `npm run test:hooks` 417/417 pass; lint 0; typecheck 0.
- State: done
- Assumptions / open issues: [Certain] The EPIPE tolerance applies to every case, not only R10; it cannot hide a hook that never ran (a status is required), and an early exit with a small stdin was already a timing race, so no case got weaker. [Certain] No source, workflow, config or hook change; no boxes ticked. [Likely] The EPIPE never showed in CI because the runners are less loaded; it now can't fail either way.
- Next: verifier — full 6c check (the 4 real-file parity-step cases green on `beb639d`'s `regression.yml`, the self-checks green, `test:hooks` 417).

#### verifier · step 6c green check · 2026-12-09
- Read: CLAUDE.md and product docs; spec.md FR-4, FR-7; plan.md (Files that change, Must not change, S6 6a–6c, Deviations, 2026-12-09 entries); commits fa8f501, beb639d, 0abb0ea, 828dd8c; CI 48220648386 (head 828dd8c; db 148019713628, web 148019713557, e2e 148019713570).
- Produced: nothing (read-only).
  - Scope: fa8f501 = parity.ts, hosted/parity.spec.ts, playwright.config.ts, plan.md; beb639d = regression.yml and plan.md only; 0abb0ea = repo-config.test.mjs only; 828dd8c = production-gate.test.mjs and plan.md. Must-not-change clean. b1800fe..828dd8c: no removed assertions, no skip/only/fixme.
  - Strictness: repo-config self-checks keep every assertion; the base adds two asserts and one new base case; the 5 real-file cases untouched. production-gate `runHook` tolerates EPIPE only with `r.status !== null && r.signal === null`; callers' exact status and stderr asserts unchanged.
  - regression.yml parity step matches 6c (a)(b)(c); extracted script run with a fake psql: empty secret → `DEV_PARITY_DB_URL is not set`, no dev psql; psql failure → `<url removed>`, no dev.txt. Deviation (`continue-on-error` on the wait step) accepted: FR-7 "always continues", rows still fail ("reference.txt is missing"), no false green.
  - Local: lint 0, typecheck 0, unit 18/18, build 0, test:hooks 417/417 × 5 (no EPIPE), guards 183/183. `E2E_TARGET=dev --list`: hosted with exactly the three FR-8 parity titles; unset/local: none.
  - CI 48220648386: all 6 jobs success; db 203 passed, manifest `ok … 666 lines, identical twice, every section present`; hooks 417; e2e 216.
- State: FAIL on scope only (`tests/hooks/production-gate.test.mjs` not in "Files that change"); every functional check PASS.
- Assumptions / open issues: [Certain] Nit: 828dd8c edited the builder's 6c log line (resolved marker); accurate, logs are the orchestrator's. [Likely] `apt-get install` without `update` under `-e` would fail the job if psql were ever missing; ubuntu-latest has it (builder/architect at D3). [Likely] FR-7's `hosted` dependencies (auth, speed-data) arrive with S7/S9. [Uncertain] Runner memory with reference stack plus dev run: D3.
- Next: orchestrator — record the file, scope re-check.

#### orchestrator · 6c scope fixed; 6c done · 2026-12-09
- `tests/hooks/production-gate.test.mjs` added to "Files that change" (tester, test path) and logged under Deviations, under Sankar's technical pre-approval, as at 3e. Scope re-check: every file in b1800fe..828dd8c is now listed and owned by the committing role → 6c PASS, ticked. The tester's edit to the builder's blocked line is accepted as accurate.
- Next: Sankar — 6d (`parity_reader` and `DEV_PARITY_DB_URL`; run from `~/projects/pulsebay-command-centre` on Ubuntu). Then orchestrator dispatches D3 (dev regression, pre-approved). Meanwhile S7 (tester 7a) can start; 6g after D3.

#### tester · step 6g · 2026-12-09
- Read: CLAUDE.md and product docs; plan.md S6 6g and the 2026-12-09 verifier 6b/6c entries; spec.md FR-1 "MIN_CHECKS" note; `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs`, `tests/run.sh`, fixtures `run-sh/` and their history (5a8b1b3, 001bb51); CI 48220648386 db job 148019713628 log.
- Produced: `MIN_CHECKS` 191 → 203 in `tests/db-junit.mjs` and `tests/tools/db-junit.test.mjs`; `tests/tools/fixtures/run-sh/pass.txt` re-captured from the db job log (lines from `## tests/foundation.sql` to the migrations line, GitHub `db\tDB checks\t<timestamp> ` prefix stripped; its first 193 lines are byte-identical to the old capture, then `## tests/grants.sql` + 11 `ok`, `## tests/parity/manifest.sql` + the manifest `ok`); `short.txt` = pass.txt minus the same "15 prices" line as before (202 `ok`). Test numbers follow the capture: short and "pass minus the migrations line" counts 190 → 202. Commit: this `test:` commit.
- State: done. `npm run test:hooks` 417/417 (floor 300); `node --test tests/tools/db-junit.test.mjs` 102/102.
- Assumptions / open issues: [Certain] 203 = 191 + 11 `grants.sql` ok lines + 1 manifest line, matching CI's `db-junit: 203 passed`. [Certain] One non-numeric change: the pass.txt classnames `deepEqual` now lists `tests/grants.sql` and `tests/parity/manifest.sql` (and its title says so); the capture forces it, and it stays an exact deepEqual. [Certain] fail.txt (190, an older real run) is unchanged; its assertions don't depend on the floor. [Certain] No `@` addresses in the new lines. [Certain] Out of my scope, still say 191: CLAUDE.md line 16 (`test:db` ≥ 191), `.claude/agents/sdlc-verifier.md` line 25 (≥ 191); spec.md 433/456 describe the history and may stay.
- Next: verifier — confirm green at the new floor (and CI db job still 203 ≥ 203); orchestrator — CLAUDE.md and verifier-agent floor text.

#### verifier · step 6g · 2026-12-09
- Read: CLAUDE.md and product docs; plan.md S6 6g, "Files that change", tester 6g and verifier 6b/6c entries; commit 43c5fe3; CI 48222100776 (head 43c5fe3; db 148024823013).
- Produced: nothing (read-only). Scope: 5 files, all in "Files that change", all test paths. db-junit.mjs: MIN_CHECKS 191→203 only. db-junit.test.mjs: MIN_CHECKS 191→203; derived counts 190→202; classnames deepEqual gains tests/grants.sql and tests/parity/manifest.sql — all 1:1, forced by the capture, none removed or loosened. pass.txt: first 193 lines byte-identical; + grants.sql 11 ok + manifest 1 ok; 203 ok lines; no CR, no `@`, no secrets; byte-identical to the CI db log capture. short.txt = pass.txt minus line 57, 202 ok. Local: db-junit tests 102/102; test:hooks 417/417. CI: all 6 jobs green; db "203 passed, 0 failed" against floor 203.
- State: PASS
- Assumptions / open issues: [Certain] proof wording understates the diff (Deviations note). [Certain] CLAUDE.md and sdlc-verifier.md floor text said 191. [Likely] Zero margin 203/203 is intended.
- Next: orchestrator — tick 6g, Deviations note, floor text.

#### orchestrator · 6g done · 2026-12-09
- 6g ticked. Deviations note added. `CLAUDE.md` line 16 and `.claude/agents/sdlc-verifier.md` line 25 now say ≥ 203 (listed in "Files that change"); the Mac/no-Docker wording stays for the docs PR on `main` (flagged 2026-12-08).
- S6 left: 6d (Sankar), 6e D3 (orchestrator dispatches after 6d), 6f checkpoint. Next in parallel: tester 7a (hosted-check helpers, red).

#### tester · step 7a · 2026-12-09
- Read: `.claude/agents/sdlc-tester.md` brief; CLAUDE.md (product, architecture, roadmap); spec.md FR-5, FR-8 (row names), "AC-5 in detail", Test strategy row 5; this plan (Files that change, S7 7a–7d, the 2026-12-09 entries); `web/e2e/playwright.config.ts`, `guards/{parity,scheduled-prices}.spec.ts` (dynamic-import precedent), `helpers/{rest,auth-files,signin,env}.ts`, `fixtures/users.ts`.
- Produced: this `test:` commit.
  - `web/e2e/fixtures/hosted/*.json` (22, synthetic, hand-written): `settings-{ok,signup-on,email-off,401}`; `claims-{aal2-totp,aal1,aal2-no-totp}` (made-up JWT payloads; the spec wraps them in an unsigned `alg: none` token); `admin-options-{200,404}`, `admin-post-{401,200}`; `rls-anon-{401,200-rows}`, `rls-landlord-{200-empty,200-one-row,401}`, `rls-staff-{200-rows,200-empty}`; `otp-{200,422,429,500}`. Response files are `{ status, body }` (the `RestResult` shape). Scan: only `@example.test` addresses; no `eyJ`, `sb_`, `supabase.co`, project ref, `pulsebay`, PAN- or 12-digit-shaped strings.
  - `web/e2e/guards/hosted-checks.spec.ts`: 53 cases. The header fixes the interface for `helpers/hosted-checks.ts` (7c): `HOSTED_ROW_TITLES` (six FR-8 names, FR-8 order), `RLS_LANDLORD_TABLES` (seven FR-5 tables, FR-5 order), `checkSignupOff`, `checkEmailCodeOn`, `checkTotpToken(accessToken)`, `checkAdminDeployed({ name, options, post })`, `checkRls({ anon, landlord, staff })`, `checkOtpAccepted`, each pure and returning `{ pass, message }` (message = the detail annotation on pass, the reason on fail). Status is checked before the body in every helper, with explicit cases where a bad status carries a good body (settings 401/503 with the good body; landlord 401 with `[]`; staff 401 with `[]`).
- Results: lint 0, typecheck 0; `--project=guards` 236 tests: 183 passed (unchanged: guard 96, parity 60, run-tag 18, scheduled-prices 9), 53 failed, all `hosted-checks.spec.ts`, each with `Error: Cannot find module '…/web/e2e/helpers/hosted-checks.ts' imported from …/web/e2e/guards/hosted-checks.spec.ts`. `npm run test:hooks` 417/417. Consistency: a throwaway implementation (scratch only, deleted, not committed) passes all 53; mutations of it each turn cases red (landlord rows before status 3, anon accepts any refusal-or-empty 1, settings without a status check 4, no aal check 3, OTP 429 accepted 1).
- State: done
- Assumptions / open issues (verifier/architect to check; the spec leaves these to the tester):
  - [Likely] Exact messages chosen: `GET /auth/v1/settings answered <s>, expected 200`; `… answered 200 but the body is not a JSON object`; `public sign-up is not off: disable_signup is <v>`; `email code sign-in is not on: external.email is <v>`; `the saved token is not a JWT`; `the saved token is not two-step: aal is <v>, expected "aal2"`; `the saved token has no totp sign-in: amr methods are <json>`; `OPTIONS /functions/v1/<name> answered <s>, expected 200`; `POST /functions/v1/<name> with only the anon key answered <s>, expected 401`; RLS problems joined with `; ` (anon, landlord tables in FR-5 order, staff); `POST /auth/v1/otp answered <s>, expected 200[: <msg>]`. Pass details are in the spec file. A value renders as `missing` or `JSON.stringify`.
  - [Likely] RLS anon is strict: status 401 or 403 **and** body `code` `"42501"`; a 200 with `[]` also fails (FR-5 says "expect 401/403, code 42501"). If dev's anon answer differs (e.g. another code), the row fails on D4 and the architect decides.
  - [Likely] The SMTP helper is status-only (200 passes whatever the body), per FR-5's "→ 200"; GoTrue's `msg` (else `message`) is appended to the failure.
  - [Certain] The P1 "staff control expects 0 rows" plant is not a helper option; 7c/S10 decides how hosted.spec plants it. The admin helper takes the function name so P1's message names `admin-parity-proof-missing`.
  - [Certain] Every added file is in "Files that change" (`web/e2e/fixtures/hosted/*.json`, `web/e2e/guards/{…,hosted-checks}.spec.ts`). No source, workflow or config change; no existing test touched.
- Next: verifier — 7b red check: `--project=guards` 236 / 183 pass / 53 fail, all module not found `../helpers/hosted-checks.ts`.

#### verifier · step 7b red check · 2026-12-09
- Read: CLAUDE.md, architecture.md, spec.md (FR-5, FR-8, AC-5, "AC-5 in detail", Test strategy row 5), plan.md (Files that change, Must not change, S7, tester 7a); commit f82dc2e; CI run 48223922780 (head f82dc2e).
- Produced: nothing (read-only). guards 236 = 183 passed + 53 failed, all in hosted-checks.spec.ts, all `Cannot find module '…/web/e2e/helpers/hosted-checks.ts'`; 53 = cases written. lint 0, typecheck 0, test:hooks 417/417. Scope: 24 files, test paths + plan.md log, all in "Files that change"; must-not-change clean. Hygiene: no eyJ/sb_/supabase.co/project ref/pulsebay; only @example.test; only URL `made-up-project.example.test`; no regulated shapes. CI 48223922780: only e2e guards red (53 module-not-found, accepted interim red); unit 18, hooks 417, db 203, fixtures 1, auth 3, e2e 23, smoke 6 green.
- State: PASS
- Assumptions / open issues: [Certain] titles, landlord tables, admin OPTIONS-then-POST-401, SMTP status-only, status-before-body all match FR-5/FR-8. [Likely] architect to confirm: strict anon rule (401/403 with code 42501; 200 [] fails). [Uncertain] architect to confirm: combined RLS failure message may exceed FR-8's 200-char cut on the error fallback. [Certain] for 7c: TOTP row also needs "auth project passed" (FR-5); P1 staff-expects-0 plant lives in hosted.spec.ts and must name the count. [Certain] `tests/tools/fixture-hygiene.test.mjs` not written yet (S9a); hygiene checked by hand.
- Next: architect — confirm the three design calls; then tester 7c.

#### architect · 7a design calls · 2026-12-09
- Read: CLAUDE.md (product, architecture, roadmap); spec.md FR-5, FR-7, FR-8, "AC-5 in detail", Test strategy row 5; plan.md S7, S9c, S10, Deviations, tester 7a and verifier 7b entries; `web/e2e/guards/hosted-checks.spec.ts`, `fixtures/hosted/rls-*.json`, `hosted/parity.spec.ts`, `playwright.config.ts`, `helpers/auth-files.ts`; `scripts/regression-summary.mjs` (hosted rows); migrations 1, 4, 20261208000007 and `tests/grants.sql` §4 for `anon`; PostgREST's error table (42501 → 403 if authenticated, else 401).
- Produced: spec.md FR-5 "Settled at 7b" note; one Deviations line (S7c); this entry; `arch:` commit.
- Decisions:
  1. **Anon rule: strict, as 7a wrote it** (401 or 403 and code `"42501"`; 200 `[]` fails; other codes fail). Reason: `anon` has no privilege on any `public` relation after 20261208000007 (§4 of `tests/grants.sql`), so a correctly set dev answers PostgREST's 42501, 401 for the anon role. A 200 `[]` means a grant reappeared and only RLS is hiding rows (the defence-in-depth this row exists to prove); a 401 with `PGRST301` or no code means the request was refused before the grant check, so it proves nothing. FR-5's "(expect 401/403, code 42501)" is read as the requirement.
  2. **Full RLS detail through the `detail` annotation**, not the error fallback. FR-8 already prefers the annotation and cuts only the error line, so no FR-8 or summary change. The combined four-problem message (about 260 characters) is shown uncut; the summary's `cell()` escapes pipes. No attachment needed.
  3. **P1 staff plant lives in `hosted/hosted.spec.ts`, on the proof branch only**, as a tester `test:` commit there; no env var, flag or dormant code in the merged file (a switch in merged test code is a way to make a row fail or pass by configuration). Its failure must name the real count.
  4. **TOTP "auth passed": project dependency.** `hosted` gets `dependencies: ["auth"]` in 7c (S9c extends it to `["auth", "speed-data"]`, matching FR-7). Playwright skips dependants when a dependency fails, and FR-8 counts skipped rows as failed, so it fails closed. Reading another project's result from inside a test has no supported API, and a saved `.auth/staff.json` can exist even when another auth test failed. Accepted cost: an `auth` failure also fails the parity and SMTP rows as "skipped"; the `auth` suite row names the cause.
- Exact instructions for tester 7c:
  - `web/e2e/helpers/hosted-checks.ts`: pure; implement 7a's interface exactly; no network, clock or fs.
  - `web/e2e/hosted/hosted.spec.ts`: one `test` per `HOSTED_ROW_TITLES` entry, titled from that constant. Node `fetch` only. Module constants `ADMIN_FUNCTION = "admin"` and `OTP_EMAIL = "regression@pulsebay.in"` (the two P1 values change only there on the proof branch). In every test: run the helper, `testInfo.annotations.push({ type: "detail", description: result.message })` on pass and on fail, then `if (!result.pass) throw new Error(result.message)`. A network exception before the helper is left to throw (FR-8 falls back to its first line).
  - Requests: settings `GET {url}/auth/v1/settings` with `apikey: <anon>`; admin `OPTIONS` then `POST {}` to `/functions/v1/${ADMIN_FUNCTION}` with `apikey` only, no `Authorization` header (a legacy anon key is itself a valid JWT, so sending it as a bearer would pass `verify_jwt` and test the function's own check instead); RLS anon `GET /rest/v1/leads?select=id&limit=1` with `apikey` only (no user token); landlord: the seven `RLS_LANDLORD_TABLES`, `select=*&limit=1` each, `apikey` + the landlord's saved access token; staff `GET /rest/v1/leads?select=id&limit=5` with the staff token; OTP `POST /auth/v1/otp` `{ email: OTP_EMAIL, create_user: false }` with `apikey`. Parse bodies as JSON when possible, else keep the text, into `{ status, body }`.
  - TOTP: take the staff access token from `readAuthFile("staff")`'s storage (same lookup as `helpers/rest.ts`) and pass it to `checkTotpToken`. Never log a token.
  - SMTP: if `E2E_TARGET !== "dev"`, throw `SMTP check runs only against dev` before any request (the project exists only on dev; this is belt and braces). Never post for any other address on the feature branch.
  - `web/e2e/playwright.config.ts`: `hosted` gets `dependencies: ["auth"]`; update the header comment. Nothing else in the config moves in 7c.
  - P1 (S10, later, proof branch only): set `ADMIN_FUNCTION = "admin-parity-proof-missing"` and `OTP_EMAIL = "nobody-p1@example.test"`; in the RLS test only, after `checkRls`, count the staff rows and fail with `P1 plant: staff read <n> lead(s), expected 0` (singular at 1), pushed as the `detail` annotation (prefixed with the helper's pass message and `; `). Nothing else changes on that commit.
  - Results: `--project=guards` 236/236; lint 0; typecheck 0; `test:hooks` unchanged; with `E2E_TARGET=dev npx playwright test --list` the `hosted` titles include the six FR-8 names exactly.
- State: done
- Assumptions / open issues: [Certain] `anon` has no relation grants in `public` after 20261208000007 (`tests/grants.sql` §4, 203 checks green). [Likely] dev answers anon `GET leads` with 401 and code 42501 ("permission denied for table leads"); D4 proves it. If D4 shows another status or code, it is `Blocked - needs architect`, never a relaxed rule. [Likely] the saved staff token stays valid for the hosted project (default 1-hour JWT, run timeout 25 minutes). [Uncertain] whether dev's anon key is a legacy JWT or an `sb_publishable_` key; the anon RLS call sends `apikey` only, so it is role `anon` either way.
- Next: tester — 7c as above; then verifier 7d.

#### tester · step 7c · 2026-12-09
- Read: `.claude/agents/sdlc-tester.md` brief; CLAUDE.md (product, architecture, roadmap); spec.md FR-5 (incl. "Settled at 7b"), FR-7, FR-8, AC-5, "AC-5 in detail"; this plan (Files that change, S7, Deviations, tester 7a, verifier 7b, architect 7a design calls); `guards/hosted-checks.spec.ts` and `fixtures/hosted/*.json` (read-only), `hosted/parity.spec.ts`, `playwright.config.ts`, `helpers/{rest,auth-files,env,parity}.ts`, `tests/tools/playwright-projects.test.mjs`, `supabase/functions/admin/index.ts` (OPTIONS handling, read-only).
- Produced: this `test:` commit.
  - `web/e2e/helpers/hosted-checks.ts` (new): 7a's interface exactly (`HOSTED_ROW_TITLES`, `RLS_LANDLORD_TABLES`, the six `check*` functions, plus exported `Recorded`/`CheckResult`/`RlsInput` types). Pure: no network, clock or fs (`Buffer` only, to decode the token payload). Status before body everywhere; anon rule strict (401/403 and code `"42501"`).
  - `web/e2e/hosted/hosted.spec.ts` (new): six tests titled from `HOSTED_ROW_TITLES`; Node `fetch` only; `ADMIN_FUNCTION = "admin"`, `OTP_EMAIL = "regression@pulsebay.in"`. Requests as the architect set them: settings GET (`apikey`); admin OPTIONS then POST `{}` (`apikey` only, no Authorization); anon `GET leads?select=id&limit=1` (`apikey` only); landlord token on the seven `RLS_LANDLORD_TABLES` (`select=*&limit=1`); staff token `GET leads?select=id&limit=5`; OTP `{ email: OTP_EMAIL, create_user: false }`, thrown with `SMTP check runs only against dev` before any request unless `E2E_TARGET=dev`. Tokens through `savedAccessToken(role)` (`helpers/rest.ts`, which reads `readAuthFile(role)`); never logged. Each test pushes one `detail` annotation with the helper's whole message (pass and fail), then throws `new Error(message)` on fail. No P1 plant, switch or env var.
  - `web/e2e/playwright.config.ts`: `hosted` gets `dependencies: ["auth"]`; header comment updated. Nothing else moved.
- Results: lint exit 0; typecheck exit 0; `--project=guards` 236/236 passed (the 53 `hosted-checks.spec.ts` cases now green; `guards/hosted-checks.spec.ts` unchanged); `npm run test:hooks` 417/417 (incl. `tests/tools/playwright-projects.test.mjs` 1/1 with the new dependency); `E2E_TARGET=dev … --list`: `hosted` lists the six FR-8 hosted titles and the three parity titles; with `E2E_TARGET` unset, 0 `[hosted]` tests. Request shapes checked once against a throwaway local mock (scratch only, not committed, dummy key): methods, paths, bodies as above, `apikey` on every call, no Authorization on settings, admin, anon and OTP calls; TOTP and RLS tests failed with "No saved sign-in … the auth project (auth.setup.ts) must pass first" as no `.auth` exists locally.
- State: done
- Assumptions / open issues: [Certain] Every changed file is in "Files that change" (`helpers/{…,hosted-checks,…}.ts`, `hosted/{parity,hosted,speed}.spec.ts`, `playwright.config.ts`; the dependency is the S7c Deviations line). No source, workflow or other config change; no existing test touched. [Likely] Supabase's gateway answers the admin OPTIONS (no JWT) with 200 as the function's own CORS branch does; D4 proves it. [Likely] `regression@pulsebay.in` in `hosted.spec.ts` is spec-mandated (FR-5) and is not a fixture; S9a's `fixture-hygiene.test.mjs` must scope its `@example.test` rule to fixture files, not `hosted/*.spec.ts`. [Uncertain] the hosted rows are proved only on D4/D6.
- Next: verifier — 7d green check of 7a's cases (`--project=guards` 236/236) and the scope checks.

#### verifier · step 7d · 2026-12-09
- Read: CLAUDE.md (test:db ≥ 203), architecture.md, spec.md FR-5 (incl. "Settled at 7b"), FR-8; plan.md Files that change, Must not change, S7, Deviations (S7c), architect 7a design calls, tester 7c; commits 9a1a43a (arch:) and fce57d3 (test:); CI run 48225463630 (head fce57d3, merge ae53ed0) and its ci-summary.
- Produced: nothing (read-only). lint 0; typecheck 0; npm test 18/18; build 0; test:hooks 417/417; guards 236/236; `E2E_TARGET=dev --list` → [hosted] 9 (6 FR-8 hosted + 3 parity); unset → 0. Scope: fce57d3 = helpers/hosted-checks.ts, hosted/hosted.spec.ts, playwright.config.ts (only `dependencies: ["auth"]` + header comment), plan.md log; guards/hosted-checks.spec.ts unchanged; 9a1a43a = spec.md + plan.md only; must-not-change clean. Conformance with architect 7c: helper pure; titles from HOSTED_ROW_TITLES; constants; apikey-only calls; seven landlord tables; OTP regression@pulsebay.in, create_user:false, dev-only throw; one detail annotation then throw; no P1 plant; no keys or URLs. CI 48225463630: all jobs success; unit 18, hooks 417, db 203, guards 236, fixtures 1, auth 3, e2e 23, smoke 6; 0 failed/skipped/flaky.
- State: PASS
- Assumptions / open issues: [Likely] S9a fixture-hygiene rule limited to fixture files (hosted.spec.ts carries regression@pulsebay.in by FR-5). [Uncertain] hosted rows proved only on D4/D6; a different anon/OPTIONS answer → Blocked - needs architect.
- Next: orchestrator — tick 7c, 7d; then tester 8a.

#### tester · step 8a · 2026-12-09
- Read: `.claude/agents/sdlc-tester.md` brief; CLAUDE.md (product, architecture, roadmap); spec.md FR-10, "AC-6 in detail" and Test strategy row 6; this plan (S1a, S8 8a–8d, tester and verifier 1a–1b, the latest log through verifier 7d); `web/src/staff/leads/data.ts` (read-only); `web/src/staff/leads/data.test.ts`.
- Produced: this `test:` commit. `web/src/staff/leads/data.test.ts` only: new `describe("useLeads paging (FR-10)")` with 9 cases on the S1a fake. The four S1a characterization cases are unchanged and green. Additive fake change: `responseRows` records each lead_overview response's row count (`null` for an error response); header comment updated. Made-up data only (`E2E Contact n`, `E2E Test Co n`, fake uuids; no email).
- New cases and their result on today's `data.ts` (`cd web && npm test`: 2 files, 27 tests, 5 failed, 22 passed; lint exit 0; typecheck exit 0):
  1. `2,014 rows with 300 ties and 14 nulls: returns all, each id once, in next_followup then id order` → red: **`expected 1000 to be 2014 // Object.is equality`** (the expected order is worked out independently of the fake).
  2. `exactly 2,000 rows: 3 requests at offsets 0, 1000, 2000, the last returns [] and the loop stops` → red: **`expected 1000 to be 2000 // Object.is equality`**.
  3. `999 rows: exactly 1 request` → green by design.
  4. `0 rows: exactly 1 request and []` → green by design.
  5. `every request carries order=next_followup.asc.nullslast,id.asc and limit=1000` → red: `expected [ Array(1) ] to deeply equal [ Array(1) ]`, diff `- "order=next_followup.asc.nullslast,id.asc&limit=1000"` / `+ "order=next_followup.asc.nullslast&limit=null"` (lacks `id.asc` and `limit=1000`).
  6. `no request asks for a count (no Prefer: count=…)` → green by design.
  7. `pages are sequential: at most 1 request in flight` → green by design.
  8. `an error on the second page rejects with that error's message` → red: `expected 'success' to be 'error' // Object.is equality` (resolves instead of rejecting; then asserts the message `canceling statement due to statement timeout (page 2)`).
  9. `a lead moved between two page requests appears once, first occurrence kept` → **red as found**: `expected 1 to be 2 // Object.is equality` (its precondition that the move happened between two page requests; today there is only one request). Then: the moved lead appears once with its page-1 date `2026-01-01`, and no id repeats.
- Tester pre-check, scratch worktree of HEAD (removed; real checkout clean except this commit): a reference FR-10 `useLeads` (two-key order, `.range()`, 1,000 per page, stop on short page, de-dup by id) → 13/13 green. 8d mutations on that reference: stop only on an empty page → 999 case and moved-lead case fail; `Promise.all` of two pages → in-flight case fails (`expected 2 to be 1`, also 2,000/999/0/moved-lead); de-dup removed → moved-lead case fails.
- State: done
- Assumptions / open issues: [Certain] supabase-js `.range()` sends `offset`/`limit` query params (reference run). [Certain] only `data.test.ts` and this log changed; no source or config. [Likely] case 5's message is Vitest's array summary; the diff lines above are the meaningful part. [Uncertain] none.
- Next: verifier — 8b, confirm red for the expected reasons (cases 1, 2, 5, 8, 9) and the four green-by-design cases (3, 4, 6, 7); S1a cases still green.

#### verifier · step 8b red check · 2026-12-09
- Read: CLAUDE.md and product docs; spec.md FR-10 and Test strategy row 6; plan.md Must not change, S1a, S8, tester 8a; commit 3074946; `web/src/staff/leads/data.ts` (read-only); CI 48226706960 (head 3074946; web job 148040354000).
- Produced: nothing (read-only). `npm test`: 27 tests, 5 failed, 22 passed (data.test.ts 13: 4 S1a + 9 new). Red as stated: case 1 `expected 1000 to be 2014`; case 2 `expected 1000 to be 2000`; case 5 URL lacks `id.asc` and `limit=1000`; case 8 `expected 'success' to be 'error'`; case 9 `expected 1 to be 2`. Green by design, each non-vacuous: 999 → 1 request; 0 → 1 request and []; no `Prefer: count`; at most 1 in flight. S1a unchanged and green; `responseRows` additive. Scope: data.test.ts + plan.md log only. lint 0, typecheck 0. CI: only web "Run npm test" red (the 5 cases); db, e2e, hooks, build green.
- State: PASS
- Assumptions / open issues: [Likely] each green-by-design case fails under its 8d mutation (8d runs them).
- Next: builder — 8c.

#### orchestrator · 6d done; D3 dispatched · 2026-12-09
- Sankar confirmed "parity reader ready"; `gh secret list` shows `DEV_PARITY_DB_URL` (four `DEV_` names). 6d ticked. 8a and 8b ticked.
- D3 dispatched by the orchestrator (Sankar's standing OK for dev dispatches): run 48226846456 on head 3074946. Verifier reads it when done; summary copied to `evidence/` before any re-run.

#### builder · step 8c · 2026-12-09
- Read: `.claude/agents/sdlc-builder.md` brief; CLAUDE.md (product, architecture, roadmap); spec.md FR-10; plan.md S8 and the log entries `tester · step 8a`, `verifier · step 8b red check`; `web/src/staff/leads/data.ts`, `web/src/shared/supabase.ts` (`must`), `web/src/staff/leads/data.test.ts` (read-only).
- Produced: this `build:` commit. `web/src/staff/leads/data.ts`, `useLeads` only: module constant `LEADS_PAGE = 1000`; pages fetched one after another from offset 0 with `.select("*").order("next_followup", { ascending: true, nullsFirst: false }).order("id", { ascending: true }).range(from, from + LEADS_PAGE - 1)`, each through `must()`; loop stops after the first page with fewer than `LEADS_PAGE` rows (including 0); rows concatenated in page order and de-duplicated by `id`, first occurrence kept. No `count` option. Query key `["leads"]`, return type `Lead[]` and every other hook unchanged.
- Proof (`cd web`): `npm test` 2 files, 27/27 passed (data.test.ts 13/13; the 5 red 8a cases now green); `npm run lint` exit 0; `npm run typecheck` exit 0; `npm run build` exit 0 (dummy `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`); `npm run test:hooks` 417 passed, 0 failed (floor 300).
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] only `data.ts` and this log changed; no test path touched. [Likely] `LEADS_PAGE` is not exported (spec says a module constant; nothing imports it). [Uncertain] none.
- Next: verifier — 8d, full step check incl. the three mutations in a `/tmp` worktree.

#### architect · D3 parity drift · 2026-12-09
- Read: CLAUDE.md (product, architecture, roadmap); spec.md FR-4 (rows 2/3, platform defaults, detail annotations), FR-9, Risks, Proposed architecture changes; plan.md S2f, S6 (6e, 6f), Deviations, 2026-12-08/09 log; `evidence/D3-48226846456-attempt-1-summary.md`; D3 artifacts `files.txt`, `reference.txt`, `dev.txt` and the sorted diff (read only); `web/e2e/helpers/parity.ts`; `supabase/migrations/*` and `git log` per file; `supabase/functions/admin/index.ts`; `tests/foundation.sql`; `dev-fr9-step1.md`; Supabase docs on event triggers / auto-enable RLS.
- **Counts reconcile.** reference 713 = 7 migration + 558 object + 100 grant/default + 48 platform-default lines; dev 715 = the same + 2. Row 2 (7): `apply_staff_invite` ×2 and `audit_row` ×2 (same signature, body hash differs: one "on dev only", one "missing on dev" each), `check_authenticator_reset` ×2 (different identity args), `rls_auto_enable()` ×1 on dev only. Row 3 (3): the `check_authenticator_reset` EXECUTE line ×2 and `rls_auto_enable()` EXECUTE to `authenticated` ×1. Platform-default lines identical (48 each), so k = 0 and no suffix: correct.
- **Cause 1, three functions (dev history says a migration ran that didn't take effect; not an edited migration, not a comparator defect).** md5 of each `$$` body in the files: migration 1 `audit_row` 2ba45c08…, `apply_staff_invite` 28001d55…, `check_authenticator_reset(uuid)` 261af9b9… = dev's hashes exactly; migration 2's 6864f845…, 4fc41e69…, 78e87a9a… = the reference's exactly. So dev holds the foundation versions and none of `20261128000002`'s effects, while its version is recorded (row 1 7 of 7; FR-9 step 1 query 3). Both files were committed once (56e63d2, 90d53a5, 2026-11-28) and never changed, and no later migration touches these functions. A hand re-run of foundation can't explain it (it would leave the two-argument function in place). Mechanism (history written without running, or a pre-commit draft ran) is settled by FR-9 step 7(a)'s read-only `statements` query, run **before** the repair; the fix is the same either way. This also proves the manifest is non-vacuous on real drift.
- **Cause 2, `rls_auto_enable()` (platform object).** Installed by Supabase's "automatically enable RLS for new tables" project option with an event trigger; owner `postgres`, `security definer`, `search_path=pg_catalog`. Not created by any migration, so rows 2 and 3 are right to report it. Harmless to call (an event-trigger function can't be invoked directly) but it is a `security definer` function in the API schema and makes hosted DDL behave differently from CI.
- **Decisions / recommendations:**
  - E1 (recommended): no new migration. Re-run the unchanged `20261128000002` on dev with `migration repair --status reverted` then `db push --remote --include-all` (spec FR-9 step 7; plan 6h). Safe: one transaction, idempotent; after `000007`, the new function gets only the file's `authenticated` grant, matching the reference. Alternative: `20261209000008_reapply_audit_actor_and_reset_reason.sql` = header + lines 5–66 of `000002` byte for byte; not chosen (permanent no-op outside dev, widens the schema lock on `main`).
  - E2 (recommended): drop `rls_auto_enable()` and its event trigger on dev (FR-9 step 8); 00c repeats it for staging and prod or unticks the option at creation. E2b (keep it; tester classifies it as a platform object by name and body hash, informational like `platform-default`) **is an allowlist and needs Sankar's explicit OK**; not recommended.
  - 6f: **not triggered.** Row 3 fails on the same drift and stays in 00b anyway, so moving row 2 would not avoid the fix; the cause is known and the fix is one owner sequence plus one dispatch. The end-of-day-7 checkpoint stands: if 6i is not green on row 2 by then, ask Sankar as written.
- **Security (dev only, made-up data; fix promptly, not urgent).** No reset without a reason is possible: `admin` calls `check_authenticator_reset(p_user, p_reason)`, which doesn't exist on dev, so PostgREST errors and `admin` returns 403 before touching any factor; authenticator reset is simply broken on dev (fails closed). Residuals: the old one-argument function is still RPC-callable by a super admin with a fresh code and writes an `authenticator_reset` audit row with the fixed reason "Lost or new phone" without resetting anything (misleading audit); invite-created accounts on dev, incl. `regression@pulsebay.in`, were audited with no actor (append-only, left as is). Staging and prod don't exist and will be built only by `db push`. Coverage gap: no e2e journey resets an authenticator (only `tests/foundation.sql` in CI), so this went unseen; follow-up for the tester, outside 00b.
- Produced: spec.md (Decisions bullet "D3 parity drift"; FR-9 steps 7–8; Data model note on the not-chosen migration; Risks: found-on-D3 detail, security effect, coverage gap, platform objects; Proposed architecture changes: two Known-debt lines). plan.md (6e D3 result note; new 6h owner step and 6i re-dispatch; Deviations line; this entry). Commit: this `arch:` commit. No test, source, workflow or migration change; architecture.md and roadmap.md untouched.
- State: done (owner steps pending)
- Assumptions / open issues: [Certain] counts and hashes above; files unchanged since their only commit. [Likely] the version was recorded without running (step 7(a) confirms); `supabase_migrations.schema_migrations.statements` exists on dev; the event trigger is named `ensure_rls` (step 8's `select` prints the real name). [Uncertain] whether CLI 3.x accepts `--remote` on `migration repair` (6h gives `--linked` as the fallback); whether Supabase re-installs `rls_auto_enable` later (the nightly would show it).
- Next: orchestrator — ask Sankar for (1) OK to run 6h with `migration repair` on dev (E1) and (2) E2 (drop, recommended) or E2b (allowlist); then Sankar runs 6h, orchestrator runs 6i, verifier checks 6e/6i proof.

#### orchestrator · Sankar's D3 drift decisions · 2026-12-09
- Sankar: "yes to e1 and e2" — E1 (re-run `20261128000002` on dev via `migration repair --status reverted` then `db push --remote --include-all`) and E2 (drop `public.rls_auto_enable()` and its event trigger on dev). E2b (allowlist) not chosen. Dev only.
- Next: Sankar — 6h (step-7(a) query rows pasted, Terminal sequence, step-8 SQL), then "dev drift fixed"; orchestrator — 6i (D3 again).

#### orchestrator · 6h step 7(a) result · 2026-12-09
- Sankar pasted (dev SQL editor, read-only): `20261128000001 foundation statements=85 has_reset_reason=true`; `20261128000002 audit_actor_and_reset_reason statements=8 has_reset_reason=true`.
- Reading per FR-9 7(a): `000002` ran with its reset-reason text, and dev was **changed by hand afterwards** (not the architect's [Likely] "recorded without running"). The fix (E1) is the same; Sankar proceeds with 6h step 2.
- Open for the architect after 6i: how dev was changed by hand (e.g. part of `000001` re-run in the SQL editor), and whether a guard or note is needed so staging and prod are only ever built by `db push`.

#### verifier · step 8d · 2026-12-09
- Read: CLAUDE.md and product docs; spec.md FR-10; plan.md Must not change, S8, tester 8a, verifier 8b, builder 8c; commit c916f47; CI 48227827294 (c916f47, cancelled in e2e by a later push), 48228436798 (26c2d6d, cancelled), 48228831042 (69a662b, cancelled), 48228958413 (53c9e3b, success; only plan.md and spec.md changed since c916f47).
- Produced: nothing (read-only). Scope: c916f47 = `data.ts` (`LEADS_PAGE` + `useLeads` only) + plan.md log; no test path; query key, `select("*")`, `Lead[]`, other hooks unchanged. Must-not-change as expected. Loop: lint 0, typecheck 0, `npm test` 27/27, build 0, test:hooks 417/417, guards 236. Mutations (scratch worktree, removed): (a) stop only on empty page → fails 999-row, moved-lead; (b) `Promise.all` → fails 2,000, 999, 0-row, in-flight; (c) no de-dup → fails moved-lead; (d, extra) `count: "exact"` → fails no-count. Every green-by-design case fails under at least one mutation. CI 48228958413: all jobs success; unit 27, hooks 417, db 203, guards 236, fixtures 1, auth 3, e2e 23, smoke 6.
- State: PASS
- Assumptions / open issues: [Certain] the green run is on 53c9e3b, a docs-only descendant of c916f47. [Likely] cancellations came from the PR concurrency group on each push. Process: the orchestrator now batches log commits and pushes them only when no code run is in flight.
- Next: orchestrator — tick 8c, 8d (S8 done).

#### orchestrator · 6h done; 6i D3 re-run · 2026-12-09
- Sankar ran 6h: E1 (`migration repair 20261128000002 --status reverted`, `db push --remote --include-all`) and E2 (dropped `rls_auto_enable` and its event trigger) on dev; "dev drift fixed".
- 6i: D3 run 48229385771 (head 53c9e3b). Attempt 1 (`evidence/D3-48229385771-attempt-1-summary.md`): parity rows 1–3 pass (`7 of 7 migrations`, `0 differences in 558 lines`, `0 differences in 100 lines`); six hosted rows pass; speed rows missing (S9); **e2e `team.spec.ts` step 1 failed** (toast not shown in 10 s; trace: `invite_staff` 200, then `POST /functions/v1/admin` got no response at all within the timeout), 5 serial steps skipped. Re-run with `gh run rerun --failed` after the summary was committed. Attempt 2 (`evidence/D3-48229385771-attempt-2-summary.md`): e2e 23/23, all parity and hosted rows pass.
- Flake logged (not hidden): dev `admin` function once took > 10 s on `create_account` right after E1. Watch in the nightlies; if it repeats, triage with the function's logs (architect). Not retried into green silently.

#### tester · step 9a · 2026-12-09
- Read: `.claude/agents/sdlc-tester.md` brief; CLAUDE.md (product, architecture, roadmap); spec.md FR-5, FR-6, FR-7 "Playwright config", FR-8, Test strategy ("AC-6 in detail", "AC-7 in detail", "Fixtures and hygiene"); this plan (Files that change, S9 9a–9d, tester 7c and verifier 7d notes on hygiene scope); `web/e2e/playwright.config.ts`, `fixtures/{users,run-scope.teardown,guard.spec}.ts`, `guards/{parity,hosted-checks}.spec.ts`, `tests/tools/playwright-projects.test.mjs`, `.github/workflows/regression.yml` (read-only), migration 4 (`leads` columns).
- Produced: commit 6c2eabc (`test:`), three test files, all in "Files that change": `web/e2e/guards/speed.spec.ts` (new), `tests/tools/playwright-projects.test.mjs` (4 cases added below the unchanged S6a case, plus one `readFileSync` import and the header note), `tests/tools/fixture-hygiene.test.mjs` (new). No source, config or workflow change.
- `guards/speed.spec.ts` (33 cases; interface for `helpers/speed.ts` fixed in its header, dynamic import as in parity/hosted-checks): `SPEED_ROW_TITLES`, `SPEED_LIMIT_MS` 3000, `SPEED_LEAD_COUNT` 2000; `median` (middle not mean, input not reordered, `[]` throws `median of no values`); `speedResult` (FR-6 detail exactly `median 1,840 ms (1,790 / 2,100 / 1,840); 2,014 rows`, load order; readings rounded to whole ms before judging; 2,999 passes, 3,000 fails with `…; not under 3,000 ms`; P1 `limitMs: 1`; grouping `123,456`; `1 row`); `checkComplete` (exactly `list truncated: 1000 of 2014 rows`; non-200 page named before counting; more-than-count; no response); `speedCompany`/`missingNumbers` (none → 1…2000; all → []; gaps; `E2E Speed Co 1`, `02000`, `0000`, `2001`, spacing, case are not speed leads); `isSpeedLead`/`speedActivityInScope` (regex `^E2E Speed Co \d{4}$`, owner = speed fixture, creator a fixture; wrong owner, non-fixture or null creator, 3/5 digits, null owner id → fail; activity only with its lead).
- Red, as found locally (`npx playwright test -c e2e/playwright.config.ts --project=guards`, exit 1): **236 passed, 33 failed**, every failure in `speed.spec.ts` with `Error: Cannot find module '/…/web/e2e/helpers/speed.ts' imported from /…/web/e2e/guards/speed.spec.ts` (33 of 33); no other file fails.
- Red, as found locally (`npm run test:hooks`, exit 1): **424 tests, 421 pass, 3 fail** (417 before + 4 playwright-projects + 3 hygiene):
  1. `` `speed-data` is listed only when E2E_TARGET=dev (with `hosted`); neither when local or unset `` → `E2E_TARGET=dev lists exactly one speed-data project (got guards, fixtures, auth, e2e, smoke, hosted)`, actual 0, expected 1.
  2. `globalTimeout is 25 minutes when E2E_TARGET=dev and 12 minutes otherwise` → `E2E_TARGET=dev globalTimeout (ms)`, actual 720000, expected 1500000 (local and unset 720000 hold).
  3. `` the `hosted` test titles are exactly the 11 FR-8 names, each once `` → `hosted titles on dev (9)`, `missing: ['Speed: leads list under 3 s', 'Speed: Home under 3 s']`, `extra: []`, count 9 vs 11.
  - Green by design: `the 11 FR-8 names are the 11 --hosted-row names in regression.yml, in order` (ties case 3's list to the workflow; a renamed row in either fails one of the two). S6a case unchanged, green.
- `fixture-hygiene.test.mjs` (3 cases, green today by design): walks the disk (not `git ls-files`, so an untracked planted file counts), skipping node_modules, .git, dist, test-results, playwright-report, `.auth`; scope = any path with a `fixtures` folder + `web/e2e/**` + `tests/parity/**` (82 files; asserts users.ts, guard.spec.ts, hosted.spec.ts, fixtures.setup.ts, manifest.sql and both fixtures trees are scanned). Rules: **fixture files** — every address `@example.test`, except the 7 guard-negative strings in `fixtures/guard.spec.ts` (named exactly); **other e2e files** — `.test`, or `regression@pulsebay.in` only in `hosted/hosted.spec.ts`, `fixtures.setup.ts`, `helpers/service.ts`; **all scanned** — no PAN, GSTIN, CIN, IFSC, Aadhaar (12 digits plain or 4-4-4) or masked-Aadhaar shapes, a uuid's last group excluded. A stale-allowlist case fails if an exception's string disappears. Detector cases run on in-memory text (regulated shapes built from repeated characters, no such literal in the file).
- Negative control (scratch worktree of 6c2eabc under `/tmp/claude-1000/s/424093129607/scratchpad/hyg-nc`, removed; real checkout clean): planted `web/e2e/fixtures/planted.json` with `x@pulsebay.in` → **exit 1**, `1 problem(s) in 82 scanned files`, `web/e2e/fixtures/planted.json:1: x@pulsebay.in is not an @example.test address (fixture file)`; planted `web/e2e/specs/planted.spec.ts` with `someone@pulsebay.in` → exit 1; plants removed → exit 0.
- lint exit 0; typecheck exit 0.
- State: done
- Assumptions / open issues:
  - [Certain] The spec's "regression@pulsebay.in appears only in hosted.spec.ts" is already untrue: 3c put it in `fixtures.setup.ts` and `helpers/service.ts` (the dev snapshot assertion). The hygiene test allows exactly those three files; architect may want the spec's Fixtures line updated.
  - [Certain] One regulated-shaped string exists in scope: the app's own GSTIN placeholder (`Billing.tsx`, migration 3's refusal text, `tests/settings.sql`), captured verbatim in `tests/tools/fixtures/run-sh/{pass,fail,short}.txt` (accepted at 00a). Allowed only on a run-sh line holding `That GSTIN doesn't look right.`; the literal is not repeated in the test. Whether that placeholder belongs to a real firm is outside 9a (source and `settings.sql` are not tester-editable); flag for the architect if wanted.
  - [Likely] 9c must make `--project=guards` pass on these exact strings; the interface choices beyond the spec (rounding before judging, `not under <limit> ms` failure suffix, `checkComplete`'s non-200/over-count/no-response messages, `speedCompany`) are mine, fixed in the header.
  - [Uncertain] Playwright's `--list` JSON carries no project `dependencies`, so `hosted` → `["auth", "speed-data"]` and `speed-data` → `auth` are not asserted here; they are proved by D4 (a failed `speed-data` skips the hosted rows).
- Next: verifier — 9b, confirm red for the expected reasons and repeat the fixture-hygiene negative control.

#### verifier · 6e/6i D3 evidence · 2026-12-09
- Read: CLAUDE.md and product docs; spec.md FR-3 N2c, FR-4, FR-8; plan.md "Hosted proof", 6e, 6h, 6i, log from "architect · D3 parity drift"; commits 78c4948, 6abd92a, 12c6fc4; runs 48226846456 (attempt 1, 3074946; job 148040579252) and 48229385771 (attempt 1 job 148049065827; attempt 2 job 148051430212; 53c9e3b); artifacts 16247464252, 16249743554, 16249483105.
- Produced: nothing (read-only). Three summaries byte-identical to their artifacts; no `@`/`eyJ`/`sb_`/`supabase.co`. 6i attempts 1 and 2: row 1 `7 of 7 migrations`, row 2 `0 differences in 558 lines`, row 3 `0 differences in 100 lines`, no suffix (k = 0); full manifest diff 0 lines; rls_auto_enable absent. Attempt 2: guards 236, fixtures 1, auth 3, e2e 23/23, smoke 6, six hosted rows pass; run scope ok; protected rows unchanged. Evidence rule kept: attempt-1 summary committed 04:38:46Z before the `--failed` re-run at 04:39:11Z; attempt-1 artifact still listed.
- State: PASS
- Assumptions / open issues: [Likely] attempt-1 team.spec failure = admin-function latency (no DB error; same DB passed on attempt 2); AC-2 projects green on attempt 2 after one disclosed flake. [Likely] the event trigger is gone (inferred). Open for the architect: (1) admin timeout if it repeats; (2) a run with "missing — counted as failed" hosted rows ended success — decide whether S9/S11 needs a guard; (3) how dev was changed by hand.
- Next: orchestrator — tick 6e, 6h, 6i; 6f not triggered.

#### orchestrator · S6 done · 2026-12-09
- 6e, 6h, 6i ticked (D3 green on 48229385771). 6f ticked as **not triggered**: row 2 green on a dev dispatch on 2026-12-09, within build day 7; no move to 00c.
- Architect items queued (one dispatch after 9b): the three open items above, the spec Fixtures line (`regression@pulsebay.in` is also in `fixtures.setup.ts` and `helpers/service.ts`), and whether the GSTIN-shaped placeholder `34AAACP1234A1Z5` (app placeholder, migration 3 refusal text, `tests/settings.sql`, run-sh captures) is made-up — Sankar asked to confirm.

#### orchestrator · GSTIN placeholder confirmed made-up · 2026-12-09
- Sankar: `34AAACP1234A1Z5` is not a real GSTIN of any firm (including Pulsebay's). It may stay in the app placeholder, migration 3's refusal text, `tests/settings.sql` and the run-sh captures; the fixture-hygiene exception for it stands.

#### verifier · step 9b red check · 2026-12-09
- Read: CLAUDE.md and product docs; spec.md FR-6, FR-7, FR-8, Test strategy "AC-6 in detail", "Fixtures and hygiene"; plan.md Files that change, Must not change, S9, tester 9a; commits 6c2eabc, bdb329e, 782144f; CI 48231714467 (head 782144f).
- Produced: nothing (read-only). Scope clean (three test files + plan.md log; S6a case body unchanged). lint 0; typecheck 0. Guards 236 passed, 33 failed (all speed.spec.ts, module-not-found `../helpers/speed.ts`). test:hooks 424/421/3: speed-data missing; dev globalTimeout 720000 vs 1500000; hosted titles 9 of 11. 11-name tie case and 3 hygiene cases pass. Negative control (scratch worktree, removed): planted `x@pulsebay.in` fixture → exit 1 with the stated message; planted spec, real address in tests/tools/fixtures and an altered guard negative → exit 1; removed → exit 0. Allow-lists exact. CI 48231714467: only the accepted interim reds.
- State: PASS
- Assumptions / open issues: [Likely] rounding before judging is stricter than FR-6's literal "< 3,000" (architect). [Certain] tester nit: run-sh exception also allows PAN shapes; narrow to GSTIN. [Certain] spec Fixtures line out of date (architect). [Uncertain] 10 s timeout on playwright-projects `--list` cases under CI load. GSTIN question answered by Sankar (made-up).
- Next: tester — 9c (+ nit); architect — queued spec items.

#### tester · step 9c · 2026-12-09
- Read: `.claude/agents/sdlc-tester.md` brief; CLAUDE.md (product, architecture, roadmap); spec.md FR-5, FR-6, FR-7 "Playwright config", FR-8, Test strategy ("AC-6 in detail", "Fixtures and hygiene"); this plan (S9 9a–9d, tester 9a, verifier 9b, GSTIN confirmation); `guards/speed.spec.ts`, `tests/tools/{playwright-projects,fixture-hygiene}.test.mjs`; migration 4 (`lead_overview`, `create_lead`, `log_lead_activity`, `check_lead_fields`), `web/src/staff/{leads/LeadsPage,leads/data,pages/Home}.tsx`, `web/src/shared/ui.tsx` (read-only).
- Produced: commit 910b95a (`test:`): `web/e2e/helpers/speed.ts`, `web/e2e/speed/speed-data.setup.ts`, `web/e2e/hosted/speed.spec.ts` (new); `web/e2e/fixtures/{users,reset,run-scope.teardown}.ts`, `web/e2e/fixtures.setup.ts`, `web/e2e/playwright.config.ts`, `tests/tools/fixture-hygiene.test.mjs` (changed). No source, config outside test paths, migration or workflow change.
  - Reviewed the earlier uncommitted draft against 9c and the spec; fixed: (1) typecheck TS2739 in `run-scope.teardown.ts`: each new `leads` row is now mapped explicitly to `SpeedLeadRow` (`company`, `owner_id`, `created_by`, all selected), no cast; (2) `speed-data` annotation now reads exactly `created <a> leads, <b> activities; <n> present` (Test strategy), and the step asserts exactly 2,000 speed leads (not only "none missing"), each with ≥ 1 activity.
  - Verifier 9b nit: the run-sh exception in `fixture-hygiene.test.mjs` now allows only the exact GSTIN placeholder (`APP_EXAMPLE_GSTIN`, confirmed made-up) on its refusal line in run-sh captures; PAN shapes and any other GSTIN shape on that line are flagged (two new detector cases); the stale-allowlist case requires a line holding both. Mutation (placeholder constant changed, scratch copy, removed): 2 of 3 cases fail naming `run-sh/{fail,pass}.txt:103`, `short.txt:102`.
- Results (local): lint 0; typecheck 0; `npm test` 27/27; `npm run test:hooks` 424/424; `--project=guards` 269 passed (9a's 33 speed cases green); build exit 0. `--list` with `E2E_TARGET=local` and unset: guards 269, fixtures 1, auth 3, e2e, smoke 6; no `speed-data` or `hosted`. With `E2E_TARGET=dev`: `[speed-data]` 1 and `[hosted]` 11 (6 hosted + 3 parity + 2 speed).
- State: done
- Assumptions / open issues:
  - [Certain] `speed-data` skips the `aggregator` and `consultant` sources when picking "the first active lead source by sort", since `check_lead_fields` refuses them without an aggregator; a spec FR-6 wording point for the architect.
  - [Certain] A speed lead whose `next_followup` has passed when its activity is logged (only a part-way run finished on a later day) gets `p_next_followup` null, because `log_lead_activity` refuses a past date.
  - [Likely] The `hosted` project now uses the Chromium settings (needed by `hosted/speed.spec.ts`); the Node-only hosted and parity rows ignore them.
  - [Uncertain] The speed ready conditions (the "All open (N)" pill; Home tiles showing digits) and the lead_overview response listener are proved only on D4.
- Next: verifier — 9c green check (`--project=guards`, `npm run test:hooks`, local `--list`; [CI] `e2e` still green).

#### verifier · step 9c green check · 2026-12-09
- Read: CLAUDE.md and product docs; spec.md FR-5, FR-6, FR-7, FR-8; plan.md Files that change, Must not change, S9, tester 9a, verifier 9b, tester 9c; migration 4 (`check_lead_fields`, `create_lead`, `log_lead_activity`, `is_open_stage`), migration 20261208000007 (grants), `Home.tsx`, `LeadsPage.tsx`, `ui.tsx` Pills, `data.ts` useLeads (read-only); commits 910b95a, 007a8d1; CI 48254911688 (headSha 007a8d1, merge 37810d0); for comparison 48231714467 and 48232623453 web logs.
- Produced: nothing (read-only). Local: lint 0; typecheck 0; npm test 27/27; test:hooks 424/424; `--project=guards` 269 passed (speed.spec.ts 33/33); build exit 0. `--list`: local and unset → guards 269, fixtures 1, auth 3, e2e 23, smoke 6, no speed-data or hosted, globalTimeout 720000; dev → plus [speed-data] 1 and [hosted] 11 (the 11 FR-8 titles exactly), globalTimeout 1500000. Scope: 910b95a = 9 test-path files, all in "Files that change"; 007a8d1 = plan.md, additions only; guards/speed.spec.ts and playwright-projects.test.mjs unchanged since 9a; the three Must-not-change commands print only the allowed lines; the fixture-hygiene change only narrows the exception (exact placeholder, GSTIN only, refusal line, run-sh only; 2 new detector cases; stale-allowlist case now needs placeholder and refusal text on one line, which is stricter). CI 48254911688: unit 27, db 203, guards 269, fixtures 1, auth 3, e2e 23/23, smoke 6, lint/typecheck/build success; **hooks 423 passed, 1 failed** → web job failure, all-green failure.
- Failure: `the hosted test titles are exactly the 11 FR-8 names, each once` → `hosted titles on dev (0): []`. Cause reproduced locally: test:hooks runs before `npm run build` in the CI web job, so `dist/build-target.json` is missing; smoke.spec.ts refuses at load and Playwright `--list` returns no suites (errors 1). With `dist/` moved aside, local test:hooks = 423/1, same case. Same `(0): []` already in 9b's CI runs 48231714467 and 48232623453, so 9b's "only accepted interim reds" was wrong for this case in CI. With `--project=hosted` the list loads with no `dist/` (errors 0, 6 suites).
- State: FAIL
- Assumptions / open issues: [Certain] Defect in 9a's tester-owned case (environment-dependent `--list` of all projects), not in 9c code; ci.yml is Must-not-change, so the fix is in the test. [Certain] Spec FR-6 conformance: e2e-speed not in roleKeys, created and aligned by reset.ts, asserted in fixtures.setup.ts; speed-data uses the staff token for create_lead, log_lead_activity, ref_items, services and today_ist; concurrency 4; resumable; annotation exact; asserts 2,000 present, each with an activity; hosted/speed.spec.ts checks completeness before the ready wait and reads performance.now() in the page (rAF init script); hosted depends on auth and speed-data. [Likely] Tester open issues are not D4 risks (lead source skip correct; null next date on resume correct; a hand-dispatched run crossing IST midnight could fail setup once and resume next run; Node-only hosted rows open no browser). [Uncertain] Ready selectors and the response listener are proved only on D4.
- Next: tester — fix the 11-title case so it doesn't depend on a built `dist/` (e.g. add `--project=hosted` to that case's list), then `test:` commit; verifier — re-check CI on the new head (hooks 424/424).

#### tester · step 9c CI fix · 2026-12-09
- Read: verifier's report on CI run 48254911688 (test:hooks 423/424, hosted titles `(0): []`); `tests/tools/playwright-projects.test.mjs`; `.github/workflows/ci.yml` web job order (read-only).
- Produced: commit 651cea0 (`test:`), `tests/tools/playwright-projects.test.mjs` only. Cause: the CI `web` job runs test:hooks before the build, so `smoke.spec.ts` refuses at load (no `dist/build-target.json`) and an all-project `--list` has 1 error and no suites. Every `--list` now selects one project (`guards` for the project-list and globalTimeout cases, `hosted` for the titles case) and asserts no load errors and at least one suite. Titles assertion unchanged (exactly the 11 FR-8 names, each once).
  - Why the S6a and 9a project/globalTimeout cases passed in CI: they read `config.projects` and `config.globalTimeout`, which Playwright reports from the config even when a spec fails to load. They were correct but tolerated load errors; they now fail on them too.
- Results: test:hooks 424/424 with `web/dist` moved aside (to the scratchpad) and 424/424 with it put back; lint 0. Mutation (listing `smoke`, dist aside, scratch copy removed): 3 cases fail with `playwright --list reported load errors`.
- State: done
- Assumptions / open issues: [Certain] 9b's CI red for the titles case was `(0): []` (load error), not the local `9 of 11`; the local red reason was right. [Uncertain] the 10 s per-case timeout under CI load (verifier 9b note); single-project listings are lighter.
- Next: verifier — 9c green check again ([CI] test:hooks 424/424, `e2e` green).

#### verifier · step 9c green check (re-run) · 2026-12-09
- Read: plan.md S9 9c, verifier 9c FAIL (fb070de), tester CI-fix entry (7135a90); commit 651cea0; `tests/tools/playwright-projects.test.mjs`; `.github/workflows/ci.yml` db job (read-only); CI 48256238233 (PR head 7135a90, merge 94e054b).
- Produced: nothing (read-only). Scope: 651cea0 = `tests/tools/playwright-projects.test.mjs` only (+25/−37); 7135a90 = plan.md only. Assertions no weaker: the S6a hosted-per-target, speed-data-per-target and globalTimeout (720000 / 720000 / 1500000) cases are unchanged; the titles case is still exactly the 11 FR-8 names, each once (only its listing now selects `hosted`); the 11-names = regression.yml case is unchanged; `listProjects` now reuses `listReport`, which adds two checks: no load errors and at least one suite. Probe: `--project=guards` still reports every configured project in `config.projects` (local: 5; dev: 7 incl. speed-data and hosted), errors 0, 6 suites. Non-vacuity (scratch copy, removed): the titles case pointed at `smoke` with `web/dist` moved aside fails with `E2E_TARGET=dev --project=smoke: playwright --list reported load errors`; plain `--project=smoke` with no dist gives errors 2 and suites 0. Local test:hooks: 424/424 with `web/dist` moved aside, 424/424 with it back. Local test:db (new: Docker 29.1.3 works): throwaway `postgres:16` container, trust auth, 127.0.0.1:5433, `PGHOST=127.0.0.1 PGPORT=5433 npm run test:db` → exit 0, `203 passed, 0 failed, 0 errors, 0 skipped`, ending with "every migration ran a second time without error"; container removed. CI 48256238233: changes, web, db, e2e, summary, all-green all success; unit 27, hooks 424/0, db 203, guards 269, fixtures 1, auth 3, e2e 23/0, smoke 6, lint/typecheck/build success; no failed, skipped or flaky.
- State: PASS
- Assumptions / open issues: [Certain] The 9c code checks from the first 9c green check stand; only the test-harness defect was fixed. [Certain] Local DB tests now run on this machine via Docker (psql 18 client against a 16 server); CLAUDE.md's "this Mac has no Postgres" is out of date (docs follow-up on main). [Uncertain] The speed ready conditions and the response listener are proved only on D4.
- Next: orchestrator — tick 9c; Sankar — 9d / D4.

#### orchestrator · 9c done · 2026-12-09
- 9c ticked (CI 48256238233 green on 7135a90). D4 commands given to Sankar (from `~/projects/pulsebay-command-centre`). From now on tester and verifier run `test:db` (Postgres 16 container) locally before pushing.

#### orchestrator · Sankar OK: local-tooling docs update after merge · 2026-12-09
- Sankar approved: after 00b merges, fold into the 12c docs PR on `main` the Ubuntu move: CLAUDE.md paths (`~/projects/pulsebay-command-centre`, not `~/Documents/...`), DB tests runnable locally (Postgres 16 in Docker; "this Mac has no Postgres" removed), architecture.md "Claude's workspace can't run Docker" corrected (still no Supabase hosted access or prod secrets here). Sankar merges that PR as usual.
- Local tooling (no repo change): Sankar to run `sudo npx playwright install --with-deps chromium`; orchestrator to prove local `test:e2e` with the Supabase stack after D4.

#### architect · D4 speed failure · 2026-12-09
- Read: CLAUDE.md (product, architecture, roadmap); spec.md Decisions (schema lock), FR-6, FR-10, NFRs, Data model changes, Risks; plan.md Migrations, S8–S11, Risks R1, Proof of done, log from verifier 9c; evidence `D4-48261372947-attempt-1-summary.md`; D4 trace network summary (orchestrator's `net.py`); migrations 1 (`jwt_claims`, `is_aal2`, `my_role`, `is_staff`, policies), 3 (policy loop), 4 (`leads`, `lead_activities`, indexes, `setting_int`, `lead_overview`, policies); `tests/run.sh`, `tests/reset.sh`, `tests/shim.sql`, `tests/foundation.sql` (`_as`), `tests/leads.sql` head.
- Method (local, nothing in the repo changed): a throwaway `postgres:16` container on 127.0.0.1:5434, built by `tests/reset.sh` (shim + 7 migrations + seed). Made-up data inserted as `postgres`: staff `e2e-staff@example.test`, owner `e2e-speed@example.test`, landlord `e2e-landlord@example.test`; 2,018 leads `E2E Speed Co NNNN` / `speed-N@example.test`, one `call`/`no_answer` activity each (D4's shape); `analyze`. Then `set role authenticated`, `request.jwt.claims` = aal2 staff, and the exact page query `select * from lead_overview order by next_followup asc nulls last, id asc offset N limit 1000`, plus a PostgREST-shaped `json_agg` form. Candidate fixes were tested inside rolled-back transactions. Container removed afterwards.
- Measured (per page, local):
  | Case | 2,018 leads / 2,018 activities | 5,999 leads / 17,946 activities |
  |---|---|---|
  | Today's policies, aal2 staff | 1,308–1,315 ms (EXPLAIN ANALYZE 1,521 ms) | 22,267–22,607 ms |
  | Same query as `postgres` (RLS bypassed) | 47 ms | — |
  | Fix A (helpers wrapped in `(select …)`) | 48–55 ms; PostgREST `json_agg` form 51–68 ms | 171 ms; `json_agg` form 186 ms |
  - Dev comparison: D4's last page (18 rows, 19 KB) waited 2,334–2,617 ms with a ~270 ms round trip (`rpc/whoami`), so ~2.1–2.3 s of database time against 1.31 s locally. Dev's database is ~1.6–1.8× slower than this machine.
- Root cause [Certain]: the hypothesis was partly right. The policy helpers are evaluated per row, but that direct cost is small. The damage is what they do to the planner:
  - `is_aal2()` inlines to a jsonb comparison, and `is_staff()` inlines to that plus `my_role()`, which is `security definer` so it can't be inlined, and the planner can't estimate it.
  - So the RLS filter on `leads` and on `lead_activities` is estimated at **rows=1** (actual 2,018).
  - On that estimate the planner joins `leads` to the `act` CTE (GROUP BY over all of `lead_activities`) with a **nested loop that re-runs the aggregate once per lead**: "loops=2018" and "Rows Removed by Join Filter: 2,035,153". That accounts for ~1.36 s of the 1.52 s.
  - The cost grows with leads × leads: 1.3 s at 2k rows, 22.5 s at 6k rows. Every page pays it, including the 18-row last page, because the sort sits above the join.
  - Not material: the two correlated `unanswered_attempts` subqueries (~8 ms per page; index scans), `setting_int`/`today_ist` (all computed columns for 6k rows in ~5 ms), and the `act` CTE itself once it is hashed (~2 ms). Paging and `select=*` are not the database problem.
- Proposed fix (Fix A; smallest; no view, table, grant or app change):
  - One new migration, `supabase/migrations/<YYYYMMDD>000008_rls_policy_initplans.sql`, dated the day it is written (next free number; not the R1 `service_role_grants_fix` slug).
  - Inside `begin; … commit;`, `alter policy` (keeps each policy's name, permissive/restrictive, command and roles; idempotent) on **all 38 `public` policies of the 19 RLS tables**, changing only the `using` expression:
    - `require_aal2` on all 19 tables → `using ((select public.is_aal2()))`;
    - `staff_read` (12 tables), `settings_read` and `business_events_read` → `using ((select public.is_staff()))`;
    - `staff_invites_read` and `audit_events_read` → `using ((select public.is_super()))`;
    - `staff_users_read` and `staff_user_locations_read` → `using ((select public.is_staff()) or user_id = (select auth.uid()))`;
    - `locations_read` → `using ((select public.is_staff()) or public.can_see_location(id))` (`can_see_location` takes a column, so it stays per row).
  - Semantics are identical:
    - all four helpers are `stable` and read only the request's JWT GUC and a `staff_users` lookup, so one value per statement equals the per-row value;
    - each helper is evaluated as an InitPlan, once per statement, and the planner then estimates correctly (Hash Join, HashAggregate run once);
    - no function, grant, view or `lead_overview` column changes, so the `select l.*` rule is untouched.
  - Covering every table, not just the lead path, means one rule everywhere and no mixed state.
  - Re-run safety: on `run.sh`'s second pass, migrations 1/3/4 recreate the old policies, then `000008` re-wraps them.
  - Checked locally:
    - all 201 checks in `foundation.sql`, `settings.sql`, `leads.sql` and `grants.sql` pass with the scratch version of this migration applied (the manifest and run-twice lines make 203);
    - the full migration set runs a second time without error;
    - 38 of 38 policies show the `SELECT` form;
    - spot checks: landlord reads 0 from `lead_overview` and `leads` and only its own `staff_users` row; aal1 reads 0.
- Expected D4 after Fix A (estimate):
  - Basis: dev's database time per page ≈ 80–120 ms; each 1 MB page ≈ 270 ms round trip + ~100 ms database + ~250 ms receive; the last page ≈ 0.4 s; three sequential pages ≈ 1.6–1.7 s; plus `whoami` (~0.3 s) and app start (~0.45 s from navigation start, from the trace gap).
  - Projected median ≈ **2.3–2.6 s** for both rows: under 3 s, but with only ~0.4–0.7 s of headroom. The remaining time is network from the US runner, not the database.
  - Further levers, not proposed now: each changes FR-10 or a hosted setting, so each needs its own decision.
    - (1) select only the columns the list and Home use: about half the bytes, ~0.25 s per full page;
    - (2) raise PostgREST "Max rows" in every environment and `LEADS_PAGE` to 2,500: one request instead of three, ~0.7 s;
    - (3) [Uncertain] whether dev's API gateway compresses responses.
  - The 3 s threshold stays as it is.
- Scope recommendation: **inside 00b**, as a new step between S9d and S10.
  - Why: AC-6 (and AC-4/5/6 together, D6) can't pass without it; 00b already holds the schema lock and the D4 setup; the change is one mechanical migration with test-first DB checks (~1 build day).
  - A separate item would leave 00b unable to close.
  - It needs Sankar to widen 00b's schema lock from "the single grants migration" to "plus `000008_rls_policy_initplans`". Spec Decisions "No other migration is allowed in 00b", plan line 2 and line 56, and the roadmap header text all change; the roadmap edit is the orchestrator's, on `main`.
  - The size guardrail (parity row 2 by day 7) is unaffected.
- Tests first (tester), to add to `tests/` (DB) when the plan is amended:
  1. **Semantics characterization, green before and after:** a persona × table row-count matrix over all 19 RLS tables plus `lead_overview`, `current_tariffs` and `current_billing_models`. Personas: no claims, aal1 staff, aal2 super, aal2 staff, aal2 landlord (one location), aal2 disabled staff, aal2 sub not in `staff_users`. Expected counts come from the rules (super all; staff all but `staff_invites`/`audit_events`; landlord own `staff_users` row, own `staff_user_locations`, own `locations`, nothing else; aal1, unknown and disabled nothing). Also the write side: `authenticated` still has no insert/update/delete on any `public` table (already in `grants.sql`; restate if needed). Committed green on today's migrations, so it proves the change keeps them.
  2. **Shape check, red first:** every policy on a `public` table calls `is_aal2`/`is_staff`/`is_super`/`is_landlord`/`auth.uid` only inside `( SELECT … )` (`pg_policies.qual` regex). Red today: 0 of 38. Green after: 38 of 38. It also guards future tables (04's approvals table).
  3. **Plan check, red first:** in a rolled-back block, ~2,000 made-up leads with one activity each (`@example.test`), then as aal2 staff `explain (analyze, format json)` the FR-10 page query. Assert no plan node over `lead_activities` runs more than once (loops = 1 for the `act` aggregate). Red today: loops = 2,018. Optional loose time bound (e.g. < 500 ms: today ~1.3 s, after ~50 ms on this machine); the tester decides whether a timing bound is stable on CI. Made-up data only.
  - The hosted proof is D4 attempt 2 on dev (both speed rows < 3,000 ms), then D6.
- Plan steps to add (planner, after Sankar's decision):
  - **9e tester** — tests 1–3 above (`test:`), with the local `test:db` run.
  - **9f verifier** — red check: 1 green, 2 and 3 red for the stated reasons.
  - **9g builder** — the migration exactly as above (`feat:` or `fix:`).
  - **9h verifier** — green check: `test:db` ≥ 206 (203 + the new checks), run-twice line, full PR CI green.
  - **9i reviewer** — security review of the policy diff.
  - **9j Sankar** — `supabase db push --remote` to dev, with the R1-style stop-on-error rule; `migration list --remote` shows `000008` on both sides.
  - **9k Sankar** — D4 attempt 2. The verifier records both medians, and the three parity rows must read `8 of 8 migrations` and zero differences.
  - Knock-on text changes:
    - S10 P1 row 1 `7 of 8` → `8 of 9 migrations`, and its "Must not change" diff allows `000008`;
    - S11a/D6 and Proof of done AC-4 `7 of 7` → `8 of 8`;
    - spec Data model changes, Existing code affected and the FR-4 example detail;
    - `tests/tools/regression-summary.test.mjs` uses `7 of 7` only as fixture text (no change needed).
  - Architecture (after merge, on `main`, with Sankar's OK; I'll draft it under the spec's "Proposed architecture changes" once he decides):
    - a rule: "RLS policies call helper functions as `(select public.fn())` so they run once per statement; only column-taking helpers such as `can_see_location(id)` run per row";
    - a Known-debt row for `lead_overview`'s O(n) full sort per page (fine to ~10k leads at ~0.2–0.3 s; keyset paging if it grows);
    - a decision-log line.
- State: blocked (needs Sankar's decision)
- Assumptions / open issues: [Certain] measured numbers and plans above (Postgres 16.16; dev is Postgres 17, where InitPlans and pseudoconstant gating behave the same [Likely]). [Likely] the projected 2.3–2.6 s on D4 attempt 2; the D4 runs themselves varied by about ±0.3 s. [Uncertain] response compression on dev. No repo file changed except this log entry.
- Next: Sankar decides:
  - (a) widen 00b's schema lock to the new policy migration and fix it inside 00b (recommended), or move it to its own item before 04;
  - (b) fix the database only and re-measure, adding lever (1) or (2) only if D4 attempt 2 has a median ≥ 2,500 ms on either row (recommended), or add one of those levers now for more headroom.
  - Then planner amends spec and plan; tester 9e.

#### orchestrator · Sankar's D4 speed decisions · 2026-12-09
- Q1: fix inside 00b. 00b's schema lock widens to a second migration (`…000008_rls_policy_initplans.sql`, per "architect · D4 speed failure"); roadmap's lock wording updated in the 12c docs PR on `main`.
- Q2: database fix only, then re-measure on D4 attempt 2. A second improvement (fewer columns, or one larger request) only if either speed row comes in at ≥ 2,500 ms. The 3 s threshold is unchanged.
- Next: architect — spec amendments (schema lock wording, FR-1/AC/Must-not-change/P1 `8 of 9`, D6 `8 of 8`, the ≥ 2,500 ms follow-up rule); planner — steps 9e–9k in plan.md from the architect's entry.

#### planner · D4 speed steps · 2026-12-09
- Read: CLAUDE.md (product, architecture, roadmap); plan.md (Files that change, Must not change, Migrations, Steps intro, S2, S6g, S9–S12, Risks, Proof of done, Deviations; log entries verifier 9c re-run, architect "D4 speed failure", orchestrator "Sankar's D4 speed decisions"); `evidence/D4-48261372947-attempt-1-summary.md`; `tests/run.sh`; `supabase/migrations/` listing. spec.md not edited (architect amending in parallel).
- Produced: this plan amendment (commit `chore(sdlc): 00b plan steps 9e–9k for the RLS policy InitPlans fix`): steps 9e–9k in S9; 9d annotated (attempt 1 ran, proof moves to 9k, left unticked); header lock text; "Files that change" (the `000008` migration, the new DB check file, floor files, D4 attempt 2 evidence); Migrations (exactly two); "Must not change" (allows `000008`); Dispatches line; Risks R4, R1 fallback `000009`, the 9g–9j dispatch window; S10 P1 row 1 `8 of 9 migrations` and its diff check; S11a `8 of 8`; Proof of done AC-4, AC-6, AC-8; Sankar-alone list; 12c roadmap lock wording; Deviations line.
- State: done
- Assumptions / open issues:
  - [Certain] The spec FR id is written "FR-11 (RLS policy InitPlans)" as instructed; if the architect assigns another id, the orchestrator replaces it in 9e, 9g, 9i, 9j, Files that change, Migrations and the 9g `awk` pattern (`/^### FR-11 /`, which assumes the migration is the first `sql` block under that heading).
  - [Certain] The migration file name is written `20261209000008_rls_policy_initplans.sql`; the exact name is the spec's.
  - [Likely] The new DB check file is `tests/rls.sql`; the tester may name it otherwise (one file, after `grants.sql`). Its `ok` line count sets the new `MIN_CHECKS` floor at 9h.
  - [Likely] 9e–9k take about 1 build day; S10 and S11 move one day later.
  - [Uncertain] Whether D4 attempt 2 lands under 2,500 ms (architect projects 2.3–2.6 s), so the follow-up branch in 9k may trigger.
- Next: architect — confirm the FR id and file name in spec.md; tester — 9e (DB checks, red at check 2 `0 of 38`, check 3 at 2,018 loops), then verifier 9f.

#### architect · FR-11 spec amendment (Sankar's D4 speed decisions) · 2026-12-09
- Read: plan.md log ("architect · D4 speed failure", "orchestrator · Sankar's D4 speed decisions", planner 6464a3a); spec.md in full; migrations 1, 3, 4 (policy loops, helpers, `lead_overview`); `tests/run.sh`, `tests/reset.sh`, `tests/foundation.sql` (`_t`, `_as`); `tests/db-junit.mjs` (`MIN_CHECKS` 203).
- Produced: spec.md (c05fb6c): **FR-11** RLS policy InitPlans with the copy-exactly `supabase/migrations/20261209000008_rls_policy_initplans.sql` (`alter policy` on all 38 `public` policies, `USING` only; `can_see_location(id)` stays per row), safety notes, owner push step (dry-run lists only `000008`; stop on error), tests-first design (who-sees-what matrix green before/after incl. the 38-policy list; policy-form check red `0 of 38`; plan check on ~2,000 made-up leads, `act` aggregate loops = 1, SubPlans excluded); **AC-9**; AC map row 9 and test-first item 6a; Decisions (schema lock = two migrations; D4 speed fix with the ≥ 2,500 ms follow-up rule; size guardrail); FR-4 row 1 `8 of 8`, P1 `8 of 9 migrations`; AC-4/5/6 (D6) `8 of 8`; NFR performance; data model; code affected; compatibility; Proposed architecture changes 3 (two Known-debt rows, helper-row rule), 7 (cross-cutting rule), 8 (decision log); roadmap lock wording for 12c; Risks (policy change, thin margin 2.3–2.6 s).
- Checked locally (throwaway `postgres:16`, removed after; repo unchanged): the FR-11 block extracted from spec.md runs twice without error after the 7 migrations; 38 of 38 policies show the `( SELECT … AS …)` form, 0 `WITH CHECK`, 19 tables; all 201 checks in `foundation/settings/leads/grants.sql` pass with it applied; the full migration set plus `000008` runs a second time without error.
- State: done
- Assumptions / open issues: [Certain] planner's file name and S9e–9k match FR-11/AC-9. [Likely] dev's Postgres 17 plans the InitPlans as 16 does; D4 attempt 2 is the proof. [Uncertain] D4 attempt 2 median vs 2,500 ms.
- Next: tester — S9e per FR-11 "Tests first" (cite FR-11, AC-9); then verifier 9f.

#### tester · step 9e · 2026-12-09
- Read: CLAUDE.md and product docs; spec.md FR-11, AC-9, Test strategy (AC map row 9); plan.md S9e–9h and the log entries "architect · D4 speed failure", "orchestrator · Sankar's D4 speed decisions", "planner · D4 speed steps", "architect · FR-11 spec amendment"; migrations 1, 3, 4 (helpers, policies, views); `tests/run.sh`, `tests/reset.sh`, `tests/shim.sql`, `tests/foundation.sql` (`_t`, `_as`), `tests/grants.sql`, `tests/db-junit.mjs`.
- Produced: 0f11310 — `tests/rls.sql` (new), `tests/run.sh` (runs it after `grants.sql`), spec Test strategy AC-9 row confirmed and adjusted.
  - Design: one transaction ending in `rollback` with psql `ON_ERROR_ROLLBACK on` (each statement its own savepoint, so `ON_ERROR_STOP=0` sees every red); every `set role authenticated` has its own `reset role`; persona counts travel back by `set_config`. Personas `rls-{super,staff,landlord,disabled,unknown}@example.test`, location `RLSX` "E2E RLS Centre", one made-up invite, business event, holiday, lead, activity and enquiry; plan data `E2E Plan Co NNNN` / `plan-NNNN@example.test`, topped up to exactly 2,018 leads. Nothing survives the file (checked: 0 `.test` users, 0 `_rls*` functions after a run).
  - Check 1: 156 `ok` lines (non-vacuity line, 7 × 22 persona × relation lines, the 38-policy list). Check 2: `<k> of <n>` over every `public` policy, `qual` and `with_check`. Check 3: page-size guard (`1000 out of 2018 leads`) then `act` aggregate (Aggregate over `lead_activities`, not inside a SubPlan) `Actual Loops = 1`. No time bound.
- Local results (Postgres 16 container on 5435, removed after):
  - `npm run test:db`: exit 3, `db-junit: 357 passed, 1 failed, 0 errors, 1 skipped`; every check-1 line `ok`; stop at `psql:tests/rls.sql:204: ERROR:  FAIL: every public policy calls is_aal2, is_staff, is_super, is_landlord, my_role and auth.uid only as (select ...): 0 of 38 (bare: aggregators.require_aal2, … tariffs.staff_read)` (all 38 listed).
  - `rls.sql` with `ON_ERROR_STOP=0`, three runs: the same check-2 error and `FAIL: lead page plan: the act aggregate over lead_activities runs once per statement (Actual Loops = 1) (got 1 act aggregate node(s), loops: 2018; leads: 2018)`; nothing else red; 157 `ok` each time.
  - Scratch green (copy of `tests/` + `supabase/` with the FR-11 block extracted from spec.md as `20261209000008_rls_policy_initplans.sql`; not committed): `run.sh` exit 0, 362 `ok` (203 + 159), `38 of 38`, loops = 1, check 1's 156 lines byte-identical to the red run, manifest and `every migration ran a second time without error` lines present.
  - Negative control (scratch): `alter policy staff_read on public.leads using (true)` → `FAIL: who sees what: aal2 landlord; leads: expected 0 (no row), got 3` (and the disabled and no-staff-account rows). In a full `run.sh`, `leads.sql:97` fails first, so run `rls.sql` alone with `ON_ERROR_STOP=0` for this control.
  - lint 0, typecheck 0, `test:hooks` 424/424.
- State: done
- Assumptions / open issues:
  - [Certain] The new floor after 9g is 362 (203 + 159 new `ok` lines), for 9h's `MIN_CHECKS`, `pass.txt` and `short.txt` (361).
  - [Certain] Disabled staff expects its own `staff_users` and `staff_user_locations` rows (spec FR-11 item 1, the actual `user_id = auth.uid()` term); plan 9e's "disabled nothing" is read as shorthand, not a different rule.
  - [Likely] CI's Postgres 16 plans the same 2,018-loop nested loop as the local 16 container (stable over three local runs; the plan check asserts shape, not time).
  - [Uncertain] none.
- Next: verifier — confirm red for the expected reason (9f).

#### verifier · step 9f red check · 2026-12-09
- Read: CLAUDE.md and product docs; spec.md AC-9, FR-11 (migration block, "Tests first" 1–3), Test strategy row 9; plan.md S9e–9h, "Must not change", tester 9e entry; migration 1 helpers and policies, the migration 3/4 policy loops; commits 0f11310, 8b240f6; tests/rls.sql, tests/run.sh, tests/reset.sh, tests/db-junit.mjs; CI run 48268463899 (head 8b240f6, db job 148180029042).
- Produced: nothing (read-only). Scope: 0f11310 = tests/rls.sql (new), tests/run.sh (rls.sql after grants.sql only), spec Test strategy row 9 only; 8b240f6 = plan.md log. No source, migration, config, grants.sql, db-junit.mjs or tests/tools change. "Must not change" commands print only the allowed lines. Privacy: only `@example.test`, "E2E RLS …"/"E2E Plan Co NNNN".
- Local test:db (Postgres 16 container): exit 3, `357 passed, 1 failed`: 201 existing file `ok` lines (byte-identical to run-sh pass.txt), 156 check-1 lines, then `rls.sql:204: FAIL: … 0 of 38 (bare: …)` with all 38 policies named. Scratch `ON_ERROR_STOP=0`: exactly two reds, check 2 `0 of 38` and check 3 `loops: 2018; leads: 2018`. Negative controls: `staff_invites_read` → `is_staff()` fails `aal2 staff; staff_invites: expected 0 (no row), got 5`; `leads.staff_read` → `true` fails for landlord, disabled and unknown. Independent FR-11 apply (plan 9g `awk` extraction, 42 lines): run.sh exit 0, 362 `ok`, `38 of 38`, `Actual Loops = 1`, run-twice line; check 1's 156 lines byte-identical (`cmp`). [CI] 48268463899: db red at the same check-2 error after the same 357 `ok` lines (accepted interim red); changes, web, e2e green.
- State: PASS
- Assumptions / open issues: [Certain] "203 existing" in 9e/9f is shorthand: 201 file checks run before rls.sql; the manifest and run-twice lines come after the loop. [Certain] Disabled staff sees its own staff_users and staff_user_locations rows, per spec FR-11 item 1 and the policies; plan 9e line corrected by the orchestrator. [Certain] Matrix expected values match the policies; check 3 asserts plan structure only (no wall time). [Likely] Check 3 depends on the planner's row estimate, consistent with the diagnosis.
- Next: builder — 9g (only `20261209000008_rls_policy_initplans.sql`, via the plan's `awk` extraction; expect 362 passed); tester — 9h floor 362 (`short.txt` 361).

#### orchestrator · 9e, 9f done · 2026-12-09
- 9e and 9f ticked. Plan 9e matrix line aligned with spec FR-11 item 1 (disabled staff sees its own `staff_users`/`staff_user_locations` rows), as the verifier asked; no rule changed.

#### builder · step 9g · 2026-12-09
- Read: CLAUDE.md and product docs; plan.md S9e–9h and the verifier 9f entry; spec.md FR-11 migration block.
- Produced: `supabase/migrations/20261209000008_rls_policy_initplans.sql` (42 lines, extracted with the plan's 9g `awk`; the 9g byte-diff prints nothing) · commit e331671. No other file changed; no test path touched.
- Local checks: test:db (Postgres 16 container) exit 0, `362 passed, 0 failed`, `38 of 38`, `Actual Loops = 1`, `ok  every migration ran a second time without error`; lint 0, typecheck 0, npm test 27/27, test:hooks 424/424 (floor 300), build 0.
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] Matches the verifier's independent FR-11 apply in 9f (362 ok). [Likely] CI `db` goes green with the same count; `MIN_CHECKS` still 203 until 9h. [Uncertain] none.
- Next: orchestrator push; verifier — 9g [CI] check (db, e2e, all-green); tester — 9h floor 362.

#### tester · step 9h · 2026-12-09
- Read: CLAUDE.md and product docs; plan.md S9h, "Files that change", the tester and verifier 6g entries, the builder 9g entry; `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs`, `tests/run.sh`, fixtures `run-sh/`; CI 48269909109 (head 7a04e1e, the first run on 9g's head), db job 148185156753 log (`db-junit: 362 passed, 0 failed, 0 errors, 0 skipped`).
- Produced: `MIN_CHECKS` 203 → 362 in `tests/db-junit.mjs` and `tests/tools/db-junit.test.mjs`; `tests/tools/fixtures/run-sh/pass.txt` re-captured from the db job log (lines `## tests/foundation.sql` to the migrations line, the timestamp prefix stripped; 368 lines, 362 `ok`, 6 markers; its first 205 lines and last 2 lines are byte-identical to the old capture, with `## tests/rls.sql` and its 159 `ok` lines in between); `short.txt` = pass.txt minus the same "15 prices" line 57 (361 `ok`). Test numbers follow the capture: short and "pass minus the migrations line" counts 202 → 361. Commit: this `test:` commit.
- State: done. `node --test tests/tools/db-junit.test.mjs` 102/102; `npm run test:hooks` 424/424 (floor 300); lint 0; local `test:db` (Postgres 16 container, port 5438, stopped after) `362 passed, 0 failed` against floor 362, ending with the run-twice line.
- Assumptions / open issues: [Certain] 362 = 203 + 159 `tests/rls.sql` ok lines, the same in CI and locally. [Certain] One non-numeric change, as at 6g: the pass.txt classnames `deepEqual` gains `tests/rls.sql` (its title says "five SQL files"); the capture forces it, and it stays an exact deepEqual. [Certain] fail.txt and the other captures are unchanged. [Certain] The new capture has no `@` and no CR. [Likely] CI 48269909109 e2e was still running when I committed (changes, web, db green); the verifier's [CI] check confirms the full run. [Certain] Still 203 and out of my scope: CLAUDE.md line 16 and `.claude/agents/sdlc-verifier.md` line 25.
- Next: verifier — 9h green check at floor 362 (local + CI on this commit); orchestrator — CLAUDE.md and verifier-agent floor text 203 → 362.

#### reviewer · step 9i · 2026-12-09
- Read: CLAUDE.md and product docs; REVIEW.md; spec.md FR-11 (migration block, "The 38 policies", "Why it is safe", Tests first 1–3, reviewer focus) and D3 drift note; plan.md S9e–9j, tester 9e, verifier 9f, builder 9g entries; migrations 1, 3, 4 (helpers and policies), 2/5/6/7 (no policies); `20261209000008_rls_policy_initplans.sql`; tests/rls.sql, tests/run.sh; commits e331671, 7a04e1e; CI run 48269909109 (head 7a04e1e).
- Produced: nothing (read-only) · 0 Important, 2 Nit
- State: PASS
- Checked: the file is byte-identical to spec FR-11's block; 38 policies (19 require_aal2 + 12 staff_read + 7 foundation) match migrations 1/3/4 by name and table; no to/as/for/with check clause, so kind, command and roles are unchanged; every USING is the old expression with is_aal2/is_staff/is_super wrapped as (select public.fn()) and auth.uid() as (select auth.uid()); can_see_location(id) stays per row; no function/grant/view/table change (supabase/ diff = 000007 + 000008 only); one transaction; idempotent; build: commits touch no test path.
- Assumptions / open issues:
  - [Certain] InitPlan caching can't change results: jwt_claims reads request.jwt.claims (no public function sets it), my_role reads the caller's own staff_users row; both are fixed within a statement; browsers can't write; no FORCE RLS.
  - [Certain] Dev holds exactly these 38 public policies (D3 attempt 2 parity row 2, 0 differences in 558 lines); rls_auto_enable was dropped at 6h and does not fire on ALTER POLICY.
  - [Certain] 9e's matrix covers no claims, aal1, super admin, staff, landlord (0 in every lead relation, settings, staff_invites, audit_events and reference data; KYC tables don't exist until 1b), disabled staff and an unknown user, over 22 relations with a non-empty precondition.
  - [Likely] Dev's Postgres 17 deparses the wrapped expressions the same way the reference does; D4 attempt 2 parity row 2 is the proof.
  - Nits: (1) tests/rls.sql has no aal1 super admin or landlord persona (optional, tester); (2) ALTER POLICY takes a brief ACCESS EXCLUSIVE lock on 19 tables: keep 9j away from any dev dispatch.
- Next: verifier — 9h green check; then orchestrator tells Sankar "ready for the dev push" (9j).

#### orchestrator · 9i ticked; floor text moved · 2026-12-09
- 9i ticked (reviewer PASS, 0 Important). Floor text moved 203 → 362 in `CLAUDE.md` and `.claude/agents/sdlc-verifier.md` (9h). Reviewer Nit 1 (aal1 super admin persona) deferred as optional; Nit 2 noted in the 9j instructions.

#### verifier · step 9h green check · 2026-12-09
- Read: CLAUDE.md and product docs; plan.md "Files that change", "Must not change", S9e–9i, builder 9g, tester 9h, reviewer 9i and orchestrator entries; commits e331671, 7a04e1e, 504a765, 1bf8243; `tests/db-junit.mjs`, `tests/tools/db-junit.test.mjs`, `tests/tools/fixtures/run-sh/{pass,short}.txt`; CI run 48269909109 (head 7a04e1e; db job 148185156753 log); CI run 48270797664 (head 1bf8243).
- Produced: nothing (read-only). Local: lint 0; typecheck 0; npm test 27/27; test:hooks 424/424; build 0; guards 269; test:smoke 6/6; test:db (Postgres 16 container) `362 passed, 0 failed` against floor 362, ending with the run-twice line. Scope: e331671 = the 000008 migration only; 504a765 = db-junit.mjs, db-junit.test.mjs, run-sh pass/short, plan.md (tester touched no source); 1bf8243 = floor text in CLAUDE.md and sdlc-verifier.md + plan.md. db-junit.test.mjs diff: numbers only plus the capture-forced classnames `deepEqual` gaining `tests/rls.sql` ("five SQL files"); still exact. "Must not change": migrations = 000007 and 000008; web/src = data.ts. `pass.txt` = CI db log of job 148185156753 exactly (368 lines, 362 `ok`, no `@`, no CR); `short.txt` = pass minus the line-57 prices line.
- [CI]: 48269909109 db `362 passed`, but its e2e was **cancelled** by the next push (not failed; not cited as green). 48270797664 (head 1bf8243): every job success; unit 27, hooks 424, db 362, guards 269, fixtures 1, auth 3, e2e 23/23, smoke 6; results-db junit `tests="362" failures="0"`.
- State: PASS
- Assumptions / open issues: [Certain] The green proof for 9g + 9h is run 48270797664. [Certain] No separate CI run for 504a765 (pushed with 1bf8243).
- Next: orchestrator — tick 9h; Sankar — 9j dev push (000008 only), with no dev dispatch in that window.

#### orchestrator · 9h done; ready for the dev push · 2026-12-09
- 9h ticked (CI 48270797664 green). 9e–9i complete; Sankar told "ready for the dev push" (9j).

#### orchestrator · 9j done (Sankar's dev push) · 2026-12-09
- Sankar pushed `20261209000008_rls_policy_initplans.sql` to dev. His pasted `supabase migration list --remote` shows all eight migrations (20261128000001 … 20261209000008) on both Local and Remote. No error reported. Next: 9k, D4 attempt 2 as a new dispatch on the feature head.

#### orchestrator · 9k D4 attempt 2 result · 2026-12-09
- Run 48327420852 (workflow_dispatch, feat/00b-hosted-regression, head e95322b holding 000008): success. Summary saved as `evidence/D4-48327420852-attempt-1-summary.md` (d075d1e). guards 269, fixtures 1, auth 3, e2e 23, smoke 6, speed-data 1, hosted 11/11. Parity `8 of 8 migrations`, `0 differences in 558 lines`, `0 differences in 100 lines`. Six hosted rows pass.
- Speed: leads list **median 2,784 ms** (2,509 / 2,859 / 2,784); Home **median 2,563 ms** (3,012 / 2,563 / 2,551); 2,020 rows. Both rows pass (< 3,000 ms), down from 9,164 / 8,894 ms on attempt 1, but **both medians ≥ 2,500 ms** and one Home reading was 3,012 ms.
- Per Sankar's follow-up rule: `Blocked - needs architect` to set out the second improvement (fewer columns, or one larger request); Sankar picks; planner adds steps. 9d and 9k stay unticked. No traces in this run (traces only on failure), so no per-request breakdown.

#### orchestrator · Sankar: Claude starts dev regression runs · 2026-12-09
- Sankar (2026-12-09): Claude may start dev regression runs (`gh workflow run regression.yml … -f target=dev`) without asking. From now on the orchestrator does the dev dispatches in S10 (D5 / P1) and S11 (D6), and reports results; the evidence rule (attempt-1 summary committed before any re-run) is unchanged. Owner-only steps that stay with Sankar: mailbox check (11a), Actions minutes (11b), failure-email proof (12a), merges, and anything on staging or prod. Dev `supabase db push --remote`: standing OK from 2026-12-08 (not yet used by Claude); Claude will still announce each dev push before running it.

#### architect · D4 attempt 2 speed follow-up · 2026-12-09
- Read: spec.md Decisions (D4 speed fix, Size guardrails, schema lock), FR-6, FR-10, FR-11; plan.md log "orchestrator · 9k D4 attempt 2 result"; evidence `D4-48327420852-attempt-1-summary.md`; D4 attempt-1 traces (response headers and timings of every `rest/v1` request); `web/src/staff/leads/data.ts`, `LeadsPage.tsx`, `pages/Home.tsx`, `settings/data.ts` (`refresh` → prefix invalidation); `web/src/staff/leads/data.test.ts` case list and fake; `web/e2e/hosted/speed.spec.ts` (completeness listener).
- Evidence from the attempt-1 traces (headers I hadn't used before):
  - dev already compresses: `content-encoding: gzip`; a 1,000-row page is 1,085 KB decoded and **87 KB on the wire**; the 18-row page is 3.5 KB;
  - `x-envoy-upstream-service-time` gives server time per request (2,064–2,364 ms for each `lead_overview` page then; 2–11 ms for `whoami`);
  - small request: wait minus server = 266–307 ms, the fixed round trip;
  - full page: wait minus server = 495–583 ms, plus 237–534 ms receive; so **~450–550 ms per full page depends on size**, over and above the round trip;
  - Cloudflare edge `SEA` (Seattle), origin Mumbai.
- Model, calibrated on attempt 2:
  - Inputs: three sequential pages, about 2 × 810 ms (full) + 360 ms (short) ≈ 1.98 s; app start, `whoami` and render ≈ 0.8 s for `/leads` and ≈ 0.58 s for Home.
  - Result: 2,784 / 2,563 ms, which matches attempt 2.
  - My earlier 2.3–2.6 s estimate missed the size-dependent cost by ~0.2 s.
  - The database is no longer the bottleneck. The time goes on three waits in a row of ~270 ms each across the ocean, plus ~0.45 s of transfer per full page.
- Local measurements (Postgres 16 container, 8 migrations incl. FR-11, 2,018 made-up leads `@example.test`, aal2 staff; container removed):
  | Read (1,000 rows) | JSON decoded | gzip -6 | Fast streaming gzip (level 1, 4 KB window; reproduces dev's 87 KB) | Server, `json_agg` form |
  |---|---|---|---|---|
  | `select=*` (42 columns) | 1,062 KB | 44 KB | 77–106 KB | 63–69 ms |
  | 18 list columns (below) | 442 KB | 39 KB | 46–54 KB | 47–53 ms |
  | 4 Home columns | 119 KB | 0.6 KB | — | 40–45 ms (filtered to one owner) |
  - 2,500 rows in one read: `*` 2,150 KB decoded / 89 KB gzip -6, server 78–85 ms; 18 columns 899 KB / 78 KB, server 56–59 ms.
  - PostgREST-style exact count of the view: 1–2 ms (`select 1` form) to 48–54 ms (whole-row form).
  - The 18 columns the list renders, searches and counts (Home uses 4 of them): `id,ref,kind,contact_name,company,mobile,whatsapp,email,aggregator_ref,source,owner_id,owner_name,stage,next_followup,closed_at,is_open,followup_state,close_or_extend`. Home: `owner_id,is_open,followup_state,close_or_extend`. Lead detail keeps `useLead` (`select=*`).
- Options (expected medians on dev for leads list / Home; no option needs a migration):
  - **(a) Fewer columns:** `useLeads` selects the 18 columns; the type becomes `LeadRow = Pick<Lead, …>`, so typecheck catches any column a screen uses but the read drops.
    - Effect: decoded −58%; wire −40 to −50% [Likely, from dev's 87 KB matching fast streaming gzip], only −12% if dev compressed well [Uncertain]; server −15 ms per page.
    - Expected ≈ **2.3 / 2.1 s** (range up to 2.6 / 2.4). Real leads carry notes and availability text that speed data lacks, so in production the saving is larger than measured here.
    - Changes:
      - tester: `data.test.ts` "reads lead_overview with select=*" becomes "…with exactly these 18 columns" (equally strict; the fake already projects);
      - builder: `data.ts`, plus prop types in `LeadsPage.tsx` (`FollowupDate`) and `Home.tsx`;
      - spec: FR-10's "Unchanged: select('*')".
    - Risk to the lead rules: none (all writes are database functions, untouched); only a missing column, which typecheck and e2e catch. Effort: 4 steps (tester, verifier red, builder, verifier green), then reviewer and D4 attempt 3. About half a day. **Not enough on its own** for clear headroom.
  - **(a2) Home reads only "my open leads":** `lead_overview?select=owner_id,is_open,followup_state,close_or_extend&owner_id=eq.<me>&is_open=is.true`, paged as FR-10; query key `["leads","mine",<me>]`, still refreshed by every `refresh: ["leads"]`.
    - Expected Home ≈ **0.9–1.0 s**; list unchanged.
    - Changes:
      - FR-6's Home completeness check becomes "rows = service count of the staff fixture's open leads", so the Home row no longer reads 2,000 rows; it measures what Home really reads;
      - Home no longer warms the list cache, so going from Home to Leads shows a spinner instead of the cached list;
      - tester: `speed.spec.ts` and new `data.test` cases; builder: `data.ts` and `Home.tsx`.
    - Optional add-on only.
  - **(b) One larger request:**
    - What it needs: Sankar raises PostgREST "Max rows" by hand to e.g. 5,000 on dev now, on staging in 00c and on prod at the R1a gate (Dashboard → Settings → API; not in migrations, parity or `config.toml`); `LEADS_PAGE` goes to 2,500.
    - Expected ≈ **1.8–2.1 / 1.6–1.9 s** (one ~270 ms wait and one ~175 KB transfer instead of three requests).
    - **Risk: silent truncation.** With FR-10's stop rule, any environment still at 1,000 returns 1,000 rows (< 2,500) and the loop stops, so staff would see 1,000 of N leads. That breaks "every open lead visible" (M1) in exactly the environment the nightly doesn't watch (prod).
    - Safe only if the stop rule also changes (read a `count=exact` total and keep paging until the total is reached). It needs a manual-checklist line per environment, and past 2,500 leads it goes back to two requests.
    - Changes: the fake's max rows, the `data.test` request-count cases, `speed.spec.ts` `LIST_PAGE`, FR-10, the release checklist; three owner steps. About 1 day plus the owner steps. **Not recommended.**
  - **(c) Pages in parallel, batches of 3, no count:** `useLeads` sends offsets 0, 1,000 and 2,000 together; if the last page of a batch is full, it sends the next batch.
    - Kept from FR-10: rows concatenated in page order, de-duplicated by `id`; the first short page in page order ends the read; any page error rejects the query.
    - No count request, so the "no `Prefer: count`" case stays.
    - Expected ≈ **1.6–1.8 / 1.4–1.6 s** (one wave instead of three; +0.2 s if the parallel responses share bandwidth badly).
    - Scales: one wave up to 3,000 leads, two up to 6,000. Cost: two extra cheap requests when there are fewer than 2,000 leads (each still sorts the view, ~50–90 ms of server time); three statements at once per page load.
    - No hosted setting; Max rows ≥ 1,000 stays the only invariant.
    - Changes:
      - tester: `data.test.ts` "999 rows: exactly 1 request", "0 rows: exactly 1 request" and "pages are sequential: at most 1 request in flight" become the batch contract ("3 requests, at most 3 in flight, next batch only after a full last page"); the 2,000-row and 2,014-row cases keep their assertions; plus a new case for a batch whose middle page errors;
      - tester: `speed.spec.ts` `collectList`, because it now resolves on the first short page in *arrival* order. With parallel pages the short page can arrive before a full one and cause a false "list truncated". It must wait for the app's settled flag or for every page sent up to the short page in *offset* order;
      - builder: `data.ts` (~15 lines); spec: FR-10 method, the "one after another" sentence and the test strategy.
    - Risk to the lead rules: none on writes. The completeness risk is covered by the existing 2,014-row tie and null cases and the nightly completeness check.
    - Effort: tester, verifier red, builder, verifier green, reviewer, then D4 attempt 3 (Claude may dispatch, Sankar's OK 2026-12-09). About 1 day.
  - **Considered and set aside:**
    - turning on compression: already on (gzip at the gateway); nothing to switch;
    - a `count=exact` request first, then parallel pages: one extra wait compared with (c), for no gain at this volume;
    - a summary function for Home: it would need a migration, which Sankar's D4 decision rules out;
    - PostgREST aggregates: a hosted setting, off by default;
    - measuring from closer to Mumbai: a self-hosted runner in India would show what users see (~1.2 s), but the spec fixes the GitHub-hosted runner and the 3 s threshold, and a self-hosted runner on a private repo holding dev secrets is Sankar's call. Not proposed.
- **Recommendation: (c) parallel batches + (a) fewer columns, together, as one step on `useLeads`.**
  - Expected ≈ **1.4–1.6 s** list / **1.2–1.4 s** Home, well under 3 s.
  - App-only, test first, no migration and no hosted setting.
  - Smallest acceptable alternative: (c) alone (≈ 1.6–1.8 / 1.4–1.6 s).
  - (a) alone probably leaves less than 0.5 s of headroom. (b) adds a hand setting per environment and a silent-truncation hazard.
- Plan steps if Sankar picks (c)+(a) (planner writes them):
  - **9l tester** — the `data.test.ts` changes above, committed red: 3 batch-contract cases red, the 18-column case red; plus the `speed.spec.ts` listener in offset order.
  - **9m verifier** — red check.
  - **9n builder** — `data.ts`, `LeadsPage.tsx`/`Home.tsx` prop types.
  - **9o verifier** — green check, full PR CI.
  - **9p reviewer.**
  - **9q** — D4 attempt 3 (orchestrator dispatches); the verifier records both medians.
  - Spec: FR-10 rewritten (architect, after the decision); the Size-guardrails line "if either median is still ≥ 3,000 ms after it → `Blocked - needs architect`" stands.
- State: blocked (needs Sankar's choice)
- Assumptions / open issues: [Certain] trace headers and local measurements above. [Likely] dev compresses with a fast streaming gzip, so fewer columns cut wire bytes by ~40–50%; parallel responses on one HTTP/2 connection don't serialise. [Uncertain] the exact medians: ranges are from a model fitted to two runs whose loads varied by about ±0.3 s; I didn't simulate latency locally (the trace timings are better evidence than a local netem setup without the Cloudflare/Envoy path).
- Next: Sankar picks (c)+(a) (recommended), (c) alone, (a) alone, (b), or adds (a2) → architect amends FR-10/FR-6 → planner adds the steps → tester 9l.

#### orchestrator · Sankar's second speed improvement decision · 2026-12-09
- Sankar chose the architect's recommendation: **parallel page batches of three + fewer columns** in `useLeads` (app-only; no migration, no hosted setting). Expected ≈ 1.4–1.6 s leads list, 1.2–1.4 s Home on dev.
- Home keeps reading the full list (option a2 declined); Home's speed check still covers all leads.
- 3,000 ms threshold unchanged. Next: architect amends FR-10 / FR-6; planner adds steps 9l–9q (tester red, verifier, builder, verifier, reviewer, D4 attempt 3 dispatched by the orchestrator).
