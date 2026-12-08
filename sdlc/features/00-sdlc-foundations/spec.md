# Spec: SDLC foundations (00a) — checks on every pull request
Intent: ./intent.md · Status: approved (Sankar, 2026-12-02)

> **Owner decisions (settled by Sankar, 2026-12-02)**
> 1. Intent amended: dev gets fixture rows only (FR-5), including the dev-only e2e super admin `e2e-super@example.test`; lint is oxlint (typescript-eslint refuses TypeScript 7.0.2).
> 2. No Vercel project is connected to this repo today. 00b sets one up with manual production promotion.
> 3. `[db] major_version = 17`. If dev differs, 00b's nightly parity check will catch it.
> 4. Mailpit fallback: OK as a fallback only.
> 5. Proof PR `chore/00-docs-skip-proof`: OK to push. It is never merged and is closed afterwards.

> **Stage 5 amendments (architect, 2026-12-05)**, from the reviewer's findings I1–I5 and N1 (plan.md, "reviewer · Stage 5 review"). Each changed place is marked "(Stage 5, 2026-12-05)": AC-4; FR-5 idle clock; FR-9 `changes` permissions and summary env; FR-11 header and outside-tests row; FR-12 hook (linked-ref lookup, R1, R1b, R3, R4, R5, R6, R7, R8, R11, allow cases, residual bypasses); Test strategy rows 2, 4, 8 and 9; Proposed architecture changes item 4.

> **Stage 5 hook edges (architect, 2026-12-05)**, from the verifier's green check (plan.md, "verifier · Stage 5 green check"), fixed now, fail-closed: same-command `export`/`declare`/`typeset`/stand-alone assignments of `GIT_CONFIG_*` and `SUPABASE_*` (FR-12 "Same-command variables", R1b (c), the allowed-ref condition, R6, R7), and R4 contents-write branch values (empty, undecodable, `@file`/`@-`, typed `-F`, query-only). New block and allow cases are marked "Stage 5 edges" in FR-12.

Evidence checked on 2026-12-02 in Claude's workspace:
- `tests/run.sh` on a fresh Postgres 16 printed 191 `ok` lines (190 SQL checks plus the migrations-twice line) and exited 0.
- typescript-eslint 8.74.0 refuses TypeScript 7.0.2. Its peer range is `<6.1.0`.
- oxlint 1.96.0, with the FR-3 config, reports 0 problems on `web/src`.
- Supabase CLI 3.5.0 reads the existing `config.toml`. Local TOTP is off by default.

## User stories & acceptance criteria
- Sankar sees one green tick and a plain summary on every PR, so he can merge without reading code.
- Role agents get one command per check, and a hook that stops a release by mistake.
- At release time, Sankar has a regression run with stored evidence.

**AC-1 Commands.** Given a clean checkout and `cd web && npm ci`, each FR-1 script exits 0 on today's code.
- `lint`, `typecheck`, `test`, `test:hooks`, `test:db` and `build` are proven both in Claude's workspace and in CI. `test:e2e` and `test:smoke` are proven in CI only, because the workspace has no Docker.
- Each script is shown once to exit non-zero, by a negative-control run recorded in the plan.md session log.

**AC-2 PR CI.** Given a PR that changes code:
- the `web`, `db` and `e2e` jobs run in parallel;
- `all-green` passes only if all three succeed, and at least one recorded run has a failed suite and a failed `all-green`;
- the JUnit and Playwright results are uploaded with `retention-days: 30`;
- the summary shows one row each for unit, hooks, db and each Playwright project (`fixtures`, `auth`, `e2e`, `guards`, `smoke`), plus job-result rows for lint, typecheck and build;
- the median wall time is ≤ 10 min. Wall time runs from run start to `all-green` completion (`updatedAt − createdAt`), over the last 3 completed, non-cancelled code-change runs on the 00a PR.

**AC-3 Docs-only skip.** Given a PR whose diff against its base touches only `sdlc/**`, `docs/**` or `**/*.md`:
- `changes` reports `code=false`, `web`/`db`/`e2e` are skipped, and `all-green` passes;
- a later code commit on the same PR runs all suites.

This is proved on the proof PR (owner decision 5), and both run URLs are recorded.

**AC-4 DB checks.** Given the `postgres:16` service container:
- `results-db` has ≥ 191 passed testcases, and the only diff in `tests/*.sql` is the owner-approved made-up name and phone swap in `001bb51` (`git log main..HEAD -- 'tests/*.sql'` lists only `001bb51`; no check's logic or expected result changes) (Stage 5, 2026-12-05; was "`git diff main...HEAD -- 'tests/*.sql'` is empty");
- the failure path is proved by a tester-owned `node:test` parser test on captured `run.sh` output: one failed testcase with its message, one skipped "checks after the first failure did not run", and a non-zero exit.

**AC-5 Must-not-break flows** (e2e on a throwaway Supabase built only from `supabase/migrations` and `seed.sql`). `npm run test:e2e` passes every FR-6 journey:
- (a) **two-step sign-in, fresh-code check and idle sign-out:**
  - `sign-in.spec`, `session.spec` and `auth.setup`;
  - the fresh-code check is exercised by `team.spec` step 1 (prompt after +11 min, wrong code then right code), step 2 (no prompt when fresh) and `prices.spec` (prompt before scheduling and before cancelling);
  - the server-side 10-minute rule stays proven by `tests/foundation.sql`.
- (b) team management and audit (`team.spec`);
- (c) versioned prices (`prices.spec`);
- (d) lead rules (`leads.spec`);
- (e) landlord visibility (`landlord.spec`).

**AC-6 Bug reproductions.** In a temporary worktree:
- `ui.test.tsx`'s scroll-lock cases "outer first" and "both in one `act()`" fail against `29343fa`'s `ui.tsx`;
- its option-row cases fail against `146f3b3`'s;
- "inner first" is characterization only;
- all pass on today's code, and the failing-run output is recorded in the session log;
- `team.spec` steps 1 and 3 pass today.

**AC-7 Smoke.** Against the 00a targets (the CI local preview, and the preview built against dev in the regression run), `npm run test:smoke`:
- sends no POST/PUT/PATCH/DELETE request to the Supabase host;
- passes FR-8: app up, signed-out sign-in, no console errors, `/portal`.

**AC-8 Regression on dev.** *Moved to 00b on 2026-12-05 (owner decision a, the agreed scope fallback below).* Reason: the first dev dispatch (https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/47472725995, head `32992d2`) failed at `fixtures.setup` with `permission denied for table staff_users` because hosted dev grants `service_role` no table DML (see Risks). Guards and smoke passed; nothing was written on dev. FR-10's workflow and the guard tests still ship in 00a; the dev run itself is 00b's evidence. Original criterion, kept for 00b:

Given the three `DEV_*` secrets, when Sankar dispatches `regression.yml` with `target=dev`:
- e2e and smoke pass against dev;
- every row the run creates is tied to an `@example.test` fixture or to the run's `E2E Test Co <run id>`, and non-fixture `staff_users` rows and the existing `bootstrap_super_admins` entries are identical before and after the reset;
- `regression-evidence-dev` is kept 30 days, with results and a summary `.md` (env, SHA, target, run URL, date, Passed/Failed/Skipped/Flaky per suite);
- a tester-owned automated test (`guards`) shows the reset exits non-zero, before any network call, for a non-allowed URL host and for a non-`.test` email.

**AC-9 Production gate.** `npm run test:hooks` passes:
- the hook exits 2 for at least one case per FR-12 block rule and for every listed block case;
- it exits 0 for every listed allow case, including `git push -u origin feat/00-sdlc-foundations`.

**AC-10 Agents and pin.**
- `.claude/settings.json` is exactly as in FR-12.
- The seven `.claude/agents/sdlc-*.md` files have `model: opus` and the write scopes in the FR-12 role table.
- `REVIEW.md` and `sdlc/releases/README.md` (procedure and template) exist.

**AC-11 README.** "Releasing a change" says:
- merging to `main` is not a release;
- there is no production project yet, and from 00b production is reached only by `vercel promote` after the release gate (`sdlc/releases/README.md`);
- migrations reach staging and prod only when Sankar runs them.

**AC-12 No user-facing change.** `git diff --name-only main...HEAD` lists nothing under:
- `supabase/migrations/**`, `supabase/seed.sql` or `supabase/functions/**`;
- `web/src/**` except `*.test.ts(x)`;
- `web/public/**`;
- `web/index.html`, `web/vercel.json`, `web/vite.config.ts` or `web/tsconfig.json`.

## Functional requirements
**FR-1 Verification commands** (`web/package.json`; `build` is unchanged):

| Script | Command |
|---|---|
| `lint` | `oxlint --deny-warnings` |
| `typecheck` | `tsc -b && tsc -p e2e/tsconfig.json` |
| `test` | `vitest run` |
| `test:hooks` | `mkdir -p test-results/hooks && node --test --test-reporter=spec --test-reporter-destination=stdout --test-reporter=junit --test-reporter-destination=test-results/hooks/junit.xml "../tests/{hooks,tools}/*.test.mjs"` |
| `test:db` | `node ../tests/db-junit.mjs --out test-results/db/junit.xml` |
| `test:e2e` | `playwright test -c e2e/playwright.config.ts` |
| `test:smoke` | `playwright test -c e2e/playwright.config.ts --project=smoke` |

New devDependencies (exact versions): `oxlint@1.96.0`, `vitest@5.1.2`, `jsdom@31.0.1`, `@testing-library/react@16.3.3`, `@testing-library/dom@10.4.2`, `@playwright/test@1.65.2`, `otpauth@9.6.0` and `@types/node@22.20.7`. CI uses Node 22, latest 22.x (jsdom needs ≥ 22.22.2).

**FR-2 DB runner** (tester-owned).
- `tests/run.sh` and `tests/reset.sh` read `PGHOST` and `PGPORT`, defaulting to `/tmp` and `5433`.
- With `TESTS_FILE_MARKERS=1`, `run.sh` prints `## <file>` before each SQL file. Nothing else changes.
- `tests/db-junit.mjs` (Node, no dependencies) finds `run.sh` relative to its own file, runs it with markers on, and echoes every line.
  - `ok  <text>` → passed testcase (classname = file, or `migrations` for the last line).
  - `ERROR:` with `FAIL` → failed testcase. Any other `ERROR:` → error testcase. The CONTEXT/LINE lines that follow go into the body.
  - A non-zero exit adds the skipped "checks after the first failure did not run" testcase. With no captured case, it adds one error testcase with the last 50 lines.
  - Exit 0 with fewer than `MIN_CHECKS = 191` passes → error testcase and exit 1. The floor is only ever raised.
  - It writes escaped JUnit and exits with `run.sh`'s code, or 1 for the floor.

**FR-3 Lint.** `web/.oxlintrc.json` (clean on today's code):
```json
{ "plugins": ["typescript", "react", "import"], "categories": { "correctness": "error" },
  "rules": { "react/rules-of-hooks": "error", "react/exhaustive-deps": "error",
             "react/set-state-in-effect": "off", "react/refs": "off" },
  "ignorePatterns": ["dist", "playwright-report", "test-results"] }
```
The two rules that are off are React Compiler advisories with 5 hits today (`Followups.tsx:41`, `LeadForm.tsx:47,72`, `main.tsx:47`, `ui.tsx:136`). Fixing them would change behaviour, so they are recorded as debt. No source edits are needed.

**FR-4 Unit.** `web/vitest.config.ts`:
```ts
mergeConfig(viteConfig, defineConfig({ test: {
  environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"], css: false, restoreMocks: true,
  reporters: ["default", "junit"], outputFile: { junit: "test-results/unit/junit.xml" } } }))
```
There is no setup file; tests import `cleanup` and `expect` explicitly. `tsc -b` type-checks the test files.

**FR-5 E2E harness** (tester-owned: all of `web/e2e/`, including `playwright.config.ts` and `tsconfig.json`).
- **Stack (CI):**
  - `supabase/setup-cli@v1` `version: 3.5.0`;
  - `supabase start -x studio,imgproxy,storage-api,realtime,logflare,vector,supavisor,postgres-meta`, started in the background as the first step;
  - the stack applies the migrations and `seed.sql`;
  - edge-runtime serves `admin` (`verify_jwt` from `config.toml`);
  - a step checks that `OPTIONS $API_URL/functions/v1/admin` returns 200.
- **`supabase/config.toml` additions** (builder, local stack only; they match README step 2):
  - `[auth] site_url="http://127.0.0.1:4173"`, `additional_redirect_urls=[]`, `enable_signup=false`;
  - `[auth.email] otp_length=6`, `otp_expiry=600`, `max_frequency="1s"`, `enable_confirmations=false`;
  - `[auth.mfa.totp] enroll_enabled=true`, `verify_enabled=true`;
  - `[auth.rate_limit] token_verifications=300`, `sign_in_sign_ups=300`;
  - `[db] major_version` = owner decision 3;
  - header line: "Local stack only — never `supabase config push`."
- **Email codes:** the test gets `data.properties.email_otp` from service-role `auth.admin.generateLink({ type: "magiclink", email })`.
  - `page.route("**/auth/v1/otp*")` answers `200 {}` on both targets, so no email reaches a `.test` address and both targets run one path.
  - Only the "unknown email refused" test is un-intercepted; GoTrue refuses it before sending.
  - Mailpit is the fallback (owner decision 4).
- **Authenticator:** the reset removes all factors. `auth.setup.ts` runs first-time setup per role through "Can't scan? Type a key instead", reads the `<code>` secret, and makes codes with `otpauth` (SHA1, 6 digits, 30 s).
  - The helper waits for the next window if fewer than 3 s are left, or if the code equals the last one used.
  - storageState and the secret go to `web/e2e/.auth/<role>.json` (gitignored).
- **Idle sign-out (60 min):**
  - on load: an init script sets `localStorage.cc_last_active = Date.now() - 61*60*1000`;
  - while open: `page.clock.install()` before `goto`, then `fastForward("01:01:00")` (Stage 5, 2026-12-05; was `"61:00"`, which Playwright rejects because "mm:ss" needs minutes < 60).
- **Fresh code (10 min):** `page.clock.install()`, then `fastForward("11:00")` before the action, so "Confirm it's you" always appears. The browser clock stays ahead, so later sensitive actions in that test ask again. The "no prompt" case uses a fresh sign-in with no clock.
- **Fixture users** (`web/e2e/fixtures/users.ts`; made-up names; only the invitee is ever deleted):

| Key | Email | Role at reset |
|---|---|---|
| super | `e2e-super@example.test` | super_admin, via `bootstrap_super_admins` |
| staff | `e2e-staff@example.test` | staff, not a KYC verifier |
| landlord | `e2e-landlord@example.test` | landlord, ECR |
| invitee | `e2e-invitee@example.test` | none: deleted at reset; `team.spec` invites them |

- **Guard** (`web/e2e/fixtures/guard.ts`, called first by the reset, before any network call):
  - allow only a Supabase URL host of `127.0.0.1` or `localhost`, or exactly `jaqwsprupfztbsondmpc.supabase.co` with `CI=true`;
  - every fixture email must end `@example.test`;
  - otherwise throw, so the process exits non-zero.
- **Reset** (`web/e2e/fixtures/reset.ts`, `fixtures` project, supabase-js in Node with the service key):
  1. Append the super-admin fixture email to `settings.bootstrap_super_admins` if it is missing. Never remove an entry; write only on change.
  2. Missing auth user: for staff and the landlord, first insert a `staff_invites` row (invited by the super fixture). Then `auth.admin.createUser({ email, email_confirm: true })`; the existing trigger creates `staff_users`.
  3. Existing auth user: align `staff_users` (role, active, KYC flag, full name, ECR link). A missing row is fixed with `rpc("apply_invite_for_existing")` after an invite for staff and the landlord, or by deleting and recreating the super fixture (no lead can reference it).
  4. Delete every MFA factor of the three role fixtures.
  5. Delete the invitee's auth user (the cascade is audited) and revoke their open invites.
- **Serving:** the build uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (from `supabase status -o json`, or the `DEV_*` secrets) and `VITE_APP_ENV=dev`.
  - When `E2E_BASE_URL` is unset, `webServer` runs `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`.
  - `E2E_CHROME_PATH` sets `launchOptions.executablePath`.
- **Config:**
  - projects `guards` (no browser, no dependencies), `fixtures` → `auth` → `e2e` (`specs/**`), and `smoke` (no dependencies);
  - Chromium at 1280×800, `workers: 1`, `retries: 0`, `forbidOnly` in CI;
  - trace `retain-on-failure`, `outputDir: test-results/e2e/artifacts`;
  - reporters `list`, `junit` (`test-results/e2e/junit.xml`), `json` (`test-results/e2e/results.json`), `html` (`playwright-report`, never open).
- **Service key:** calls with it never go through Playwright's `request` fixture, because traces record that.
- **Run tag:** `E2E_RUN_ID` (`GITHUB_RUN_ID`, or `local-<epoch>`) gives company "E2E Test Co <id>", mobile `+91 98<last 8 digits of id, zero-padded>` and email `lead-<id>@example.test`.

**FR-6 E2E journeys** (`web/e2e/specs/`; serial within a file; files independent):
- **`sign-in.spec` / `session.spec`:**
  - unknown `nobody@example.test` refused;
  - super signs in fresh: email code → "Enter your authenticator code" → wrong code shows the error → right code reaches Home;
  - after the email code alone, the nav is hidden and REST `staff_users` with the aal1 token returns 0 rows;
  - idle on load and idle while open both show "You were signed out after an hour without activity."
- **`team.spec`:**
  1. Clock +11 min: invite the invitee → "Confirm it's you" → wrong code shows the error, the right code completes the invite. Both sheets close, `body.style.overflow` is not `hidden`, and the page scrolls (the scroll-lock journey).
  2. Fresh sign-in: rename the invitee with a reason; no prompt. A service read finds the `audit_events` row with that reason.
  3. In the Invite sheet, pick Landlord and click the "Role" label text: Landlord stays pressed (the option-row journey). Cancel, nothing saved.
  4. Turn off the invitee's access with a reason: "Access off". The invitee's sign-in shows "Your access is turned off".
  5. The super row has no edit button. Staff see no Team link, and `/team` shows "Only super admins can manage the team".
- **`prices.spec`:**
  - clock +11 min: super schedules an all-locations price for one long-term service, starting today + 3650 days, with a reason and the code;
  - history shows the current version unchanged and the new one "Scheduled"; cancel it with a reason;
  - a service read finds the current tariff row identical before and after;
  - staff see "Only Sankar or Raja can change them" and no change buttons.
- **`leads.spec`** (staff):
  - no save without a next follow-up;
  - a saved lead has an LD- reference, owner E2E Staff and the date;
  - a same-mobile second lead shows the duplicate warning naming the first (cancelled);
  - a logged attempt shows in the history;
  - delete or update of `lead_activities` with the staff token fails, and the row stays;
  - the lead is then marked Lost.
- **`landlord.spec`:**
  - nav is Home only;
  - `/leads` is empty while the service read finds ≥ 1 lead (created in `beforeAll` via `create_lead` with the staff token);
  - Settings and Team refused;
  - REST with the landlord token returns 0 rows from `leads`, `lead_overview`, `lead_activities`, `short_term_enquiries`, `settings`, `staff_invites` and `audit_events`;
  - KYC arrives in R1b (comment marker).

**FR-7 Bug reproductions.** `web/src/shared/ui.test.tsx` only (RTL, each case also inside `<StrictMode>`):
- Two `Sheet`s open, then closed outer first, inner first, and both in one `act()`: `document.body.style.overflow` returns to `""` each time.
- `Field` + `Pills`: a click on the label text calls no `onChange`, and the field renders `role="group"` with `aria-labelledby`. `Field` + `Input` stays a `<label>`.

Unit first because it is exact, fast and provable against the pre-fix `ui.tsx` (AC-6). The FR-6 journeys cover the real paths. Characterization tests for other helpers belong to the first feature that changes them.

**FR-8 Smoke** (`web/e2e/smoke/smoke.spec.ts`; read-only; fails on any POST/PUT/PATCH/DELETE to the Supabase host):
1. `/` returns 200 with `id="root"`.
2. The sign-in heading and "Email me a code" are visible.
3. No console errors or page errors on `/` and `/leads`.
4. `/portal` shows "Welcome to Pulsebay" (skipped when `E2E_TARGET=prod`).

**FR-9 PR CI** (`.github/workflows/ci.yml`):
- **Triggers:** `pull_request` and push to `main`.
- **Concurrency:** `ci-${{ github.ref }}`, cancelling in progress for PRs only. `permissions: contents: read`. No secrets.

| Job | Runs when | Steps | Timeout |
|---|---|---|---|
| `changes` | always | Job-level `permissions: { contents: read, pull-requests: read }` (Stage 5, 2026-12-05: folds in the owner-approved 6b deviation; `dorny/paths-filter@v3` lists a PR's files through the API, which needs `pull-requests: read`; every other job keeps `contents: read`). `dorny/paths-filter@v3`, `predicate-quantifier: every`, `code: ['**','!sdlc/**','!docs/**','!**/*.md']` | 5 min |
| `web` | `code=='true'` | Node 22 with npm cache (`web/package-lock.json`); `npm ci`; `lint`, `typecheck`, `test`, `test:hooks`, `build`; outputs each step's `outcome` | 10 min |
| `db` | `code=='true'` | `postgres:16` service (`POSTGRES_HOST_AUTH_METHOD: trust`, 5432, `pg_isready` health); `psql --version \|\| sudo apt-get install -y postgresql-client`; `PGHOST=localhost PGPORT=5432 node tests/db-junit.mjs --out web/test-results/db/junit.xml` | 10 min |
| `e2e` | `code=='true'` | Background `supabase start`; `npm ci`; cache `~/.cache/ms-playwright` by lockfile; `npx playwright install --with-deps chromium`; wait for the stack (fail with its log after 6 min); keys from `supabase status -o json`; function check; build; `E2E_TARGET=local npm run test:e2e` | 15 min |
| `summary` | `always()` | Download the artifacts; `node scripts/regression-summary.mjs` with `--job lint/typecheck/build=<outcome>`; upload `ci-summary`. Both summary steps ("Summary" and "Summary (docs-only)") set step env `PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}` (Stage 5, 2026-12-05). It is empty on push events. The name must not start with `GITHUB_`, which Actions reserves | 5 min |
| `all-green` | `always()` | Fails unless `changes` succeeded and either all three suites succeeded (`code=true`) or all three were skipped (`code=false`) | 5 min |

Each suite job uploads `results-web`, `results-db` or `results-e2e` with `if: always()` and `retention-days: 30`.

**FR-10 Regression** (`.github/workflows/regression.yml`):
- **Trigger:** `workflow_dispatch` only, with input `target` (choice `[dev]`). Schedule, staging and prod come in 00b.
- **Concurrency:** `regression-${{ inputs.target }}`, `cancel-in-progress: false`. That is one lane (N=1); the guard lets only CI write to dev.
- **Steps** (timeout 20 min):
  1. Checkout, Node, `npm ci`, Chromium.
  2. `curl -sf "$DEV_SUPABASE_URL/auth/v1/health" -H "apikey: $DEV_SUPABASE_ANON_KEY"`. On failure: "Dev is unreachable or paused. Restore it in the Supabase dashboard and re-run."
  3. Build with the dev URL and anon key.
  4. `E2E_TARGET=dev E2E_SUPABASE_URL=… E2E_ANON_KEY=… E2E_SERVICE_ROLE_KEY=… npm run test:e2e`.
  5. `always()`: run the summary, then upload `regression-evidence-dev` (junit, json, html, summary.md) with `retention-days: 30`.

The SQL checks never run against dev, and the summary says so.

**FR-11 Summary** (`scripts/regression-summary.mjs`, builder-owned, no dependencies).
- **Arguments:** `--target`, `--base-url`, `--out <md>`, repeatable `--junit <suite>=<path>`, `--playwright-json <path>` (one row per project) and repeatable `--job <name>=<result>`.
- **Writes:** to `--out`, and appends to `$GITHUB_STEP_SUMMARY` when set:
  - env/target, base URL, the run URL (`$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID`) and the date in IST;
  - **commit lines (Stage 5, 2026-12-05):** `- Tested commit: <$GITHUB_SHA, or "not set">` replaces the old `- Commit:` line. Directly below it comes `- PR head: <$PR_HEAD_SHA>`, written only when `PR_HEAD_SHA` is set and not empty after trimming. On a `pull_request` run, `GITHUB_SHA` is GitHub's merge commit, not the PR's head, so evidence needs both. No other line contains "PR head";
  - `Suite | Passed | Failed | Skipped | Flaky` (Flaky from Playwright `stats.flaky`, with each flaky test named), then the job-result rows;
  - up to 20 failed test names;
  - "Docs-only change: suites skipped" when all suites were skipped.
- **Playwright errors outside tests (Stage 5, 2026-12-05).** A globalTeardown or webServer failure, for example, leaves every test green but puts entries in the JSON's top-level `errors`. When that array has n ≥ 1 entries:
  - directly after that file's project rows, add the row `| playwright (outside tests) | — | <n> | — | — |`. It counts as failed like any other Failed cell;
  - under "Failed tests", add one line per error, `- playwright (outside tests): <first line>`. These lines come after the test failures, share the 20-name cap and count in the "(first 20 of N)" total;
  - `<first line>` is the error's `message` (else its `value`, else "(no message)"), with ANSI colour codes (`\x1b[…m`) removed, cut at the first non-empty line, trimmed and shortened to 200 characters;
  - this replaces the old "Playwright reported … error(s) outside any test" note.

  With `errors` missing or empty, there is no such row and no such lines.
- A missing file gives a row "missing — counted as failed".
- Always exits 0.

**FR-12 Agents and safety.**
- **`.claude/settings.json`:**
  ```json
  {"model":"opus","env":{"ANTHROPIC_DEFAULT_OPUS_MODEL":"claude-opus-5-5"},"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/production-gate.sh"}]}]}}
  ```
- **The hook:** `.claude/hooks/production-gate.sh` (mode 755) runs `exec node "$(dirname "$0")/production-gate.mjs"`, and exits 2 if Node is missing.
  - It reads `{tool_name, tool_input.command, cwd}`. Non-Bash → 0. Unparsable → 2.
  - A block prints to stderr: "Blocked by the production gate: <what>. This needs Sankar's explicit OK at that moment. Ask him; he runs it himself in Terminal."
  - Rules are matched anywhere in the command, across `&&`, `;`, `|` and newlines.
  - "Allowed refs" means the lines of `.claude/hooks/allowed-supabase-refs`: `jaqwsprupfztbsondmpc`, with the staging ref added in 00b.
  - **The linked ref (Stage 5, 2026-12-05).** The search starts from the directory the hook has tracked to that point in the command: the input `cwd`, updated by each `cd`/`pushd` before the Supabase command (`cd <dir> && supabase …` included). It walks up from there, that directory included, to `/`. The first directory with a `supabase/config.toml` or a `supabase/.temp/project-ref` is the Supabase project root, and the linked ref is the trimmed content of `<root>/supabase/.temp/project-ref`. If that file is missing or empty, the project is "not linked". If no directory on the way up qualifies, the search falls back to `$CLAUDE_PROJECT_DIR/supabase/.temp/project-ref`, as before. This mirrors how the CLI finds its project. Any cache of the linked ref is per directory, because `cd` can change it within one command.
  - **Supabase target flags (Stage 5, 2026-12-05).** CLI 3.x deprecates `--linked`, `--project-ref`, `--db-url` and `--local` in favour of `--remote[=<ref|branch|url>]`. Both forms are checked:
    - the value is `--remote=<v>`, or the next word after a bare `--remote` when that word matches `^[a-z]{20}$` or contains `://`;
    - a `<v>` containing `://` is treated like `--db-url`;
    - a `<v>` matching `^[a-z]{20}$` is treated like `--project-ref <v>`;
    - any other `<v>` is a branch of the linked project and adds no condition beyond the linked-ref check.
  - **Allowed-ref condition** (used by R6 and R7): a gated command passes only if all of these hold:
    - there is no `--db-url` and no URL `--remote` value;
    - every `--project-ref` and every ref-shaped `--remote` value is allowed;
    - there is no `--workdir`;
    - there is no `SUPABASE_`-prefixed variable assignment before the command or as an `env` argument (for example `SUPABASE_PROJECT_ID=…`, `SUPABASE_DB_URL=…`), and **(Stage 5, 2026-12-05)** no `SUPABASE_`-prefixed name set earlier in the same command line (see "Same-command variables" below);
    - the linked ref is allowed.
  - **Same-command variables (Stage 5, 2026-12-05).** A variable set by an earlier command in the same Bash command line counts as if it were assigned in front of every later command in that line. The hook keeps one set of names per hook run, shared across `&&`, `||`, `;`, `|`, newlines, subshells, `{ … }` groups, `bash -c`/`sh -c` strings and `eval`, and only adds to it (a later `unset` does not remove a name). A name is added when it appears, with or without `=<v>`, as:
    - an operand of `export`, `declare`, `typeset`, `local` or `readonly`, whatever their flags (`export -n` included; fail-closed);
    - a stand-alone assignment, a command made only of `NAME=<v>` words (it reaches child processes if the name is already exported or after `set -a`).

    Names already in the set apply only to commands that come **after** the one that set them. Then R1b (c) applies to any later `git` command if a `GIT_CONFIG_`-prefixed name is in the set, and the allowed-ref condition fails for any later R6/R7-gated `supabase` command if a `SUPABASE_`-prefixed name is in the set. Other names (`FOO`, `PATH`, `NODE_ENV`, `CI`, `PW_*`) change nothing. This is fail-closed and costs nothing day to day: no everyday command sets these names. The repo's own variables are `VITE_SUPABASE_*`, `E2E_SUPABASE_URL` and `DEV_SUPABASE_*`, which don't start with `SUPABASE_`, and they live in workflow `env:` blocks the hook never sees.

| Rule | Blocks | Block cases (hook test) |
|---|---|---|
| R1 refspec to main | `git push` (after any `git` global options) where any refspec, after removing a leading `+`, has a destination that counts as main. The destination is the text after the last `:`, or the whole refspec when there is no `:`. **(Stage 5, 2026-12-05)** These count as main: `main`, `heads/main`, `refs/heads/main`, any refspec containing `*`, and the bare `:` refspec (git's "matching", which pushes main too). With `--repo`/`--repo=<r>`, every positional is checked as a refspec, the first one included | `git push origin main`; `git push origin HEAD:main`; `git push --force origin main`; `git push -f origin +main`; `git push origin feat/x:main`; `git push origin refs/heads/main`; `cd web && git push origin main`; *Stage 5:* `git push origin HEAD:heads/main`; `git push origin heads/main`; `git push origin :main`; `git push origin 'refs/heads/*:refs/heads/*'`; `git push origin 'feat/*'`; `git push origin :`; `git push origin +:`; `git push --repo=origin main` |
| R1b push config override **(Stage 5, 2026-12-05)** | (a) A `git` global option `-c <key>=<v>`, `--config-env=<key>=<VAR>` or `--config-env <key>=<VAR>`, where `<key>`, compared case-insensitively, is `push.default`, `remote.<any>.push` or `branch.<any>.merge` and the subcommand is `push`. (b) The same options with `alias.<any>`, whatever the subcommand, because an alias can expand to a push. (c) Any `GIT_CONFIG_*` variable (`GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_SYSTEM`) assigned before a `git` command or given as an `env` argument, or, **(Stage 5, 2026-12-05)**, set earlier in the same command line (see "Same-command variables" above). (d) `git config` that would write one of those keys at any scope (`git config <key> <v>`, `git config set <key> <v>`, `--add`, `--replace-all`), unless it is a read: `--get`, `--get-all`, `--get-regexp`, `--list`/`-l`, or the subcommands `get`/`list`. `--unset`/`unset` is allowed. The hook must look at the assignments before stripping `VAR=` prefixes | `git -c remote.origin.push=HEAD:main push`; `git -c push.default=matching push origin`; `git -c Push.Default=current push`; `git --config-env=remote.origin.push=X push`; `git --config-env remote.origin.push=X push origin`; `git -c branch.feat/x.merge=refs/heads/main push`; `git -c alias.ship='push origin HEAD:main' ship`; `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.push GIT_CONFIG_VALUE_0=HEAD:main git push`; `env GIT_CONFIG_PARAMETERS="'push.default'='matching'" git push origin`; `git config remote.origin.push HEAD:main`; `git config --global push.default matching`; `git config alias.ship 'push origin HEAD:main'`; `git config set remote.origin.push HEAD:main`; *Stage 5 edges (same command line):* `export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.push GIT_CONFIG_VALUE_0=HEAD:main && git push origin feat/x`; `export GIT_CONFIG_PARAMETERS="'push.default'='matching'"; git push`; `declare -x GIT_CONFIG_COUNT=1 && git push origin feat/x`; `typeset -x GIT_CONFIG_GLOBAL=/tmp/g && git push origin feat/x`; `GIT_CONFIG_COUNT=1; export GIT_CONFIG_COUNT; git push origin feat/x`; `cd web && export GIT_CONFIG_COUNT=1 && git status` (any later `git`); `bash -c 'export GIT_CONFIG_COUNT=1; git push origin feat/x'`; `(export GIT_CONFIG_COUNT=1) && git push origin feat/x` (fail-closed although a subshell's export does not leak) |
| R2 push all | `git push --all` / `--mirror` / `--branches` | `git push --all origin`; `git push --mirror origin` |
| R3 implicit main | Bare `git push`, `git push <remote>` or `git push <remote> HEAD`/`@`, when `cwd`'s branch is `main`, its upstream is `<remote>/main`, or there is no current branch. **(Stage 5, 2026-12-05)** When no refspec is given, it also blocks when `push.default` is `matching`, or when the repo's git config holds a `remote.<remote>.push` value (for a bare `git push`, the remote is `branch.<b>.remote`, else `origin`) whose destination R1 counts as main | bare `git push` on `main`; `git push origin HEAD` on `main`; bare `git push` on `feat/x` tracking `origin/main`; *Stage 5:* bare `git push` and `git push origin` on `feat/x` tracking `origin/feat/x` with repo config `remote.origin.push=HEAD:main`; bare `git push` on `feat/x` tracking `origin/feat/x` with repo config `push.default=matching` |
| R4 merge and writes to main | `gh pr merge`; `gh api` endpoints ending `/merge` or `/merges` (any method); GraphQL text naming `mergePullRequest`, `mergeBranch` or `enablePullRequestAutoMerge`. **(Stage 5, 2026-12-05)** It now also blocks GraphQL text naming `updateRef`, `updateRefs`, `deleteRef` or `createCommitOnBranch`. GraphQL text comes from `-f`/`-F`/`--field`/`--raw-field` `query=<text>`; for `query=@<file>` the hook reads the file, resolved against the tracked cwd. It blocks if the file can't be read, for `query=@-`, and for `--input` on `graphql`. It blocks **non-GET REST writes to main**. The method is the value of `-X`/`--method` (also `-XPUT`, `--method=PUT`; case-insensitive). With neither, it is POST when any of `-f`, `-F`, `--field`, `--raw-field` or `--input` is present, else GET. The endpoint is the first positional after `api`, with any leading `/`, `?query` and trailing `/` removed; `{owner}`/`{repo}` placeholders match like any segment. When the method isn't GET, it blocks: `repos/<o>/<r>/git/refs/heads/main`; `repos/<o>/<r>/branches/main` and anything below it; and `repos/<o>/<r>/contents/<path>`, unless a `branch` value other than `main` is given in a field (`branch=<v>`) or in the endpoint's query. Without one, GitHub writes to the default branch, `main`. `--input` on a contents write also blocks, because the hook can't see the branch. **(Stage 5, 2026-12-05) Branch values on a contents write, fail-closed.** Only a body field can name the branch: a field whose key is exactly `branch`, from `-f`, `-F`, `--field` or `--raw-field`. A `branch` in the endpoint's query no longer counts as "another branch", because `gh` sends a non-GET's fields as the JSON body and GitHub reads the branch from the body [Likely]; a query `branch` can still only add a block. The write blocks when there is no body `branch` field, or when **any** `branch` value, in a field or the query, is one of: `main`, `heads/main` or `refs/heads/main`; empty or only spaces (`-f branch=`, a field `branch` with no `=`, `?branch=`, `?branch`); a query value that can't be percent-decoded (`ma%in`, `%`, `%zz`), or whose decoded value is any of these; a value starting with `@` (`-F branch=@b.txt`, `-F branch=@-`; `gh` reads it from a file or stdin, which the hook does not follow; blocked for `-f` too, for simplicity); or, for `-F`/`--field` only, a value `gh` converts to a non-string (`true`, `false`, `null`, or an integer such as `123`), which GitHub does not read as a branch name. Field values are compared as given (`gh` does not decode them), so `-f branch=ma%69n` is a literal branch name and allowed | `gh pr merge 5 --squash`; `gh api -X PUT repos/o/r/pulls/5/merge`; `gh api repos/o/r/merges -f base=main`; *Stage 5:* `gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=abc -F force=true`; `gh api --method=DELETE repos/o/r/git/refs/heads/main`; `gh api repos/{owner}/{repo}/git/refs/heads/main -f sha=abc` (POST implied); `gh api -X PUT repos/o/r/contents/README.md -f message=m -f content=eA== -f branch=main`; `gh api -X PUT repos/o/r/contents/README.md -f message=m -f content=eA==` (no branch); `gh api -X DELETE 'repos/o/r/contents/README.md?branch=main' -f message=m -f sha=abc`; `gh api -X PUT repos/o/r/contents/a.md --input body.json`; `gh api repos/o/r/branches/main/rename -f new_name=trunk`; `gh api graphql -f query='mutation { updateRef(input: {refId: "x", oid: "y"}) { clientMutationId } }'`; `gh api graphql -F query=@merge.graphql` (file holds a `mergePullRequest` mutation); `gh api graphql -F query=@missing.graphql` (no such file); *Stage 5 edges (contents write, branch value):* `gh api -X PUT 'repos/o/r/contents/a.md?branch=ma%in' -f message=m -f content=eA==`; `gh api -X PUT 'repos/o/r/contents/a.md?branch=%' -f message=m -f content=eA==`; `gh api -X PUT 'repos/o/r/contents/a.md?branch=ma%69n' -f message=m -f content=eA== -f branch=feat/x` (query decodes to main); `gh api -X PUT 'repos/o/r/contents/a.md?branch=feat/x' -f message=m -f content=eA==` (query only, no body branch); `gh api -X PUT 'repos/o/r/contents/a.md?branch=' -f message=m -f content=eA==`; `gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -f branch=`; `gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -f 'branch= '`; `gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -F branch=@b.txt` (file holds `feat/x`); `gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -F branch=@-`; `gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -F branch=null`; `gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -F branch=123`; `gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -f branch=heads/main`; `gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -f branch=feat/x -f branch=main` (any value on main blocks) |
| R5 Vercel prod | `vercel` / `npx vercel` and, **(Stage 5, 2026-12-05)**, `vc` / `npx vc` (the same CLI's short name), with `--prod`, `--production` or `--target production`/`--target=production`, or `promote`, `rollback`, `alias` | `vercel --prod`; `npx vercel deploy --prod`; `vercel deploy --production`; `vercel promote <url>`; `vercel rollback`; `vercel alias set <url> cc.pulsebay.in`; *Stage 5:* `vc --prod`; `npx vc deploy --prod`; `vc promote <url>` |
| R6 Supabase remote | `supabase db push`, `migration repair`, `functions deploy`, `secrets set`, `secrets unset`, and **(Stage 5, 2026-12-05)** `functions delete` (which defaults to the linked project), unless the allowed-ref condition holds (above: target flags, `SUPABASE_` variables, and the linked ref found by walking up from the tracked cwd) | `db push --remote` linked to `abcdefghijklmnopqrst`, not linked, and with `--db-url`; `migration repair --status applied 20261201000006` linked to other; `functions deploy admin` linked to other; `functions deploy admin --project-ref abcdefghijklmnopqrst` while linked to dev; `secrets set X=1` linked to other; *Stage 5 (`CLAUDE_PROJECT_DIR` linked to dev unless stated):* `cd <proj-other> && supabase db push --remote`; `supabase functions deploy admin` with input `cwd` = `<proj-other>/web`; `supabase db push --remote=abcdefghijklmnopqrst`; `supabase db push --remote abcdefghijklmnopqrst`; `supabase db push --remote=postgresql://postgres@db.abcdefghijklmnopqrst.supabase.co:5432/postgres`; `SUPABASE_PROJECT_ID=abcdefghijklmnopqrst supabase db push --remote`; `env SUPABASE_DB_URL=postgresql://x supabase db push`; `supabase functions delete admin` linked to other; `supabase secrets unset X` linked to other; *Stage 5 edges (same command line, linked to dev):* `export SUPABASE_DB_URL=postgresql://x; supabase db push`; `export SUPABASE_PROJECT_ID=abcdefghijklmnopqrst && supabase db push --remote`; `declare -x SUPABASE_ACCESS_TOKEN=x && supabase functions deploy admin`; `typeset -x SUPABASE_DB_URL=postgresql://x && supabase secrets set X=1`; `SUPABASE_PROJECT_ID=abcdefghijklmnopqrst; export SUPABASE_PROJECT_ID; supabase db push --remote`; `bash -c 'export SUPABASE_DB_URL=postgresql://x; supabase db push'` |
| R7 remote reset | `supabase db reset` and, **(Stage 5, 2026-12-05)**, `supabase migration up` and `supabase migration down` (local by default [Likely]), when they have `--linked`, `--remote`/`--remote=<v>` or `--db-url`, unless the allowed-ref condition holds | `db reset --linked` linked to other; *Stage 5:* `supabase migration up --linked` linked to other; `supabase migration down --remote` linked to other; `supabase migration down --last 2 --db-url postgresql://x` linked to dev; `supabase db reset --remote=abcdefghijklmnopqrst` linked to dev; *Stage 5 edge:* `export SUPABASE_DB_URL=postgresql://x && supabase db reset --linked` linked to dev |
| R8 config push | `supabase config push` and, **(Stage 5, 2026-12-05)**, `supabase projects delete`, always, whatever is linked, dev included: deleting a project can't be undone | `supabase config push` linked to dev; *Stage 5:* `supabase projects delete abcdefghijklmnopqrst --yes`; `supabase projects delete jaqwsprupfztbsondmpc` linked to dev |
| R9 hosted psql | `psql` naming a `*.supabase.co` or `*.pooler.supabase.com` host when no allowed ref appears in the command | `psql "postgresql://postgres@db.abcdefghijklmnopqrst.supabase.co:5432/postgres"`; `psql -h aws-0-ap-south-1.pooler.supabase.com -U postgres.abcdefghijklmnopqrst` |
| R10 input | unreadable input, or no Node | unparsable stdin; `node` missing from `PATH` |
| R11 link **(Stage 5, 2026-12-05)** | `supabase link` when its ref (`--project-ref <v>`/`--project-ref=<v>`, else the first positional after `link`) is missing or not an allowed ref | `supabase link --project-ref abcdefghijklmnopqrst`; `supabase link abcdefghijklmnopqrst`; `supabase link` (no ref); `supabase link --project-ref abcdefghijklmnopqrst && supabase db push --remote` linked to dev |

- **Why R11 blocks the link itself (Stage 5, 2026-12-05)**, rather than carrying a linked ref forward through the command line: a block at `link` closes `supabase link --project-ref <prod> && supabase db push` without the hook having to track state across commands or tool calls. It also stops `.temp/project-ref` from ever pointing at a project that isn't allowed, which protects Sankar's own Terminal sessions too. The cost is small: linking to staging or prod is Sankar's step, and 00b adds staging to `allowed-supabase-refs`.
- **Allow cases:**
  - `git push -u origin feat/00-sdlc-foundations`; `git push origin feat/main-menu`; bare `git push` on `feat/x` tracking `origin/feat/x`;
  - `db push --remote`, `db reset --linked` and `functions deploy admin`, each linked to dev; a local `supabase db reset`; `psql` to the dev host;
  - `git status`, `npm test`, `ls`; a non-Bash tool.
  - **Stage 5 (2026-12-05), today's legitimate commands, which must stay allowed:**
    - git: `git push origin HEAD:feat/x`; `git push origin :feat/old` (deletes a feature branch); `git push --force-with-lease origin feat/x`; `git push origin feat/maintenance` (only an exact `main` counts); `git -c core.quotepath=off push origin feat/x`; `git -c user.name=x commit -m m`; `git config --get remote.origin.push`; `git config --list`; `git config user.email x@example.test`; `git config --unset alias.ship`; bare `git push` on `feat/x` tracking `origin/feat/x` with no `remote.origin.push` set.
    - gh: `gh api repos/o/r/git/refs/heads/main` (GET); `gh api -X GET repos/o/r/contents/README.md -f ref=main`; `gh api 'repos/o/r/contents/README.md?ref=main'`; `gh api repos/o/r/actions/runs/123/artifacts --paginate`; `gh api repos/o/r/pulls/6`; `gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== -f branch=feat/x`; `gh api -X PATCH repos/o/r/git/refs/heads/feat/x -f sha=abc`; `gh api graphql -f query='query { viewer { login } }'`; `gh api graphql -F query=@viewer.graphql` (file holds `query { viewer { login } }`); `gh pr view 6 --json body`; `gh pr create --draft --base main --title t --body b`; `gh run list -w ci.yml -b feat/00-sdlc-foundations`.
    - vercel: `vc --version`; `vc deploy` (a preview).
    - supabase (`CLAUDE_PROJECT_DIR` linked to dev): `supabase db push --remote=jaqwsprupfztbsondmpc`; `supabase link --project-ref jaqwsprupfztbsondmpc`; `supabase link jaqwsprupfztbsondmpc`; `supabase migration up` (local, linked to other); `supabase migration up --linked`; `supabase functions delete admin`; `cd <proj-dev>/web && supabase db push --remote`; `supabase db push --remote` with input `cwd` in a directory with no Supabase project above it (falls back to `$CLAUDE_PROJECT_DIR`); `supabase status`; `supabase start`.
  - **Stage 5 edges (2026-12-05), must stay allowed:**
    - same-command variables: `export FOO=bar && git push origin feat/x`; `export PATH="$PATH:/x"; git status`; `export NODE_ENV=test && npm test`; `export VITE_SUPABASE_URL=http://127.0.0.1:54321 && supabase status`; `export E2E_SUPABASE_URL=http://127.0.0.1:54321 && supabase db push --remote` linked to dev (prefix is not `SUPABASE_`); `git push origin feat/x && export GIT_CONFIG_COUNT=1` (the export comes after the push); `export SUPABASE_DB_URL=postgresql://x && supabase start` (not a gated command); `export SUPABASE_DB_URL=postgresql://x && supabase db reset` (local, no remote flag);
    - contents writes: `gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== -f branch=feat/x` (already listed); `gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== -F branch=feat/x`; `gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== --raw-field branch=feat/maintenance`; `gh api -X PUT 'repos/o/r/contents/docs/x.md?branch=feat/x' -f message=m -f content=eA== -f branch=feat/x`; `gh api -X DELETE repos/o/r/contents/docs/x.md -f message=m -f sha=abc -f branch=feat/x`; `gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== -f branch=ma%69n` (a literal name, not decoded); `gh api 'repos/o/r/contents/README.md?ref=main&branch='` (GET, never a write).
- **Residual bypasses (Stage 5, 2026-12-05; accepted, recorded as known debt under Proposed architecture changes item 4).** The gate is a guard against mistakes, not a security boundary. It does not catch:
  - commands run by interpreters (`python -c`, `node -e`, `perl -e`, `ruby -e`) or by script files and `package.json` scripts;
  - program names or arguments built at runtime (`$(…)` or `$VAR` as the command word, `eval "$X"` where `X` was set in an earlier tool call);
  - shell aliases and functions, and git aliases already in a config file;
  - `GIT_CONFIG_*` or `SUPABASE_*` exported in an earlier tool call, or set in the same line indirectly: by a sourced file (`source env.sh`, `. env.sh`), `read`, `printf -v`, or a name built at runtime (`export "$N"=x`). (Stage 5, 2026-12-05: same-line `export`, `declare`, `typeset`, `local`, `readonly` and stand-alone assignments are now caught.);
  - `pg_restore`, `pg_dump` and other Postgres clients to hosted hosts;
  - R9's substring match: an allowed ref anywhere in the psql command (a `-c` string, a comment) lets a pooler connection for another project through.

  The real controls stay: no prod secrets in Claude's workspace, Sankar's explicit OK, and prod migrations run only by Sankar.
- **The test** (`tests/hooks/production-gate.test.mjs`, `node:test`) spawns the hook with a temporary `CLAUDE_PROJECT_DIR`, and temporary git repos for R3.
- **Agents** (`.claude/agents/`): the skill's seven files, each with `model: opus`. Every role reads `CLAUDE.md`, `architecture.md` and the feature folder, and ends with the handoff entry. Write scopes:

| Role | Writes | Never |
|---|---|---|
| planner | `intent.md`, `plan.md`; roadmap and batch proposals returned to the orchestrator | code, tests, architecture.md, spec technical or UX sections |
| architect | spec technical sections; architecture.md only on `main` or with the lock | app code, tests, UX section |
| designer | spec "UX flows & screens"; `sdlc/product/references/` | code, tests, data model |
| tester | test paths (architecture.md), named explicitly: `web/e2e/**` incl. `playwright.config.ts`, `tests/**` incl. `db-junit.mjs`, `hooks/`, `tools/`, `web/src/**/*.test.ts(x)`; spec "Test strategy"; the AC → test map | source, migrations, config outside test paths |
| builder | source, config, CI and docs listed in plan.md; its plan.md checkbox, "Deviations" and handoff | any test path |
| verifier | nothing. It runs `lint`, `typecheck`, `test`, `test:hooks`, `test:db`, `build` and `test:smoke` (preview with dummy `VITE_*`) locally, and reads e2e results from CI (`gh run view`) | any file |
| reviewer | nothing | any file |

  Commit prefixes are `plan:`, `arch:`, `design:`, `test:` and `build:`.
- **`REVIEW.md`:** bugs, security and compliance passes, ranked Important or Nit. Checks:
  - writes only through `security definer` + `require()`;
  - `aal2` and `mfa_fresh` intact, no browser grants;
  - paise and IST;
  - versioned and append-only rows never updated;
  - migrations additive, idempotent, one transaction;
  - labels wrap single controls only;
  - empty, loading and error states;
  - `.test`-only fixtures, no regulated data;
  - `secrets.*` only in `regression.yml`, never in `VITE_*`;
  - role prefix matches the files touched;
  - no test weakened, and no `waitForTimeout`.

**FR-13 Docs.**
- `sdlc/releases/README.md`:
  - the Stage 5b procedure (main green → staging regression → staging checklist → Sankar's sign-off → `vercel promote` → prod smoke only);
  - the skill's record template, plus "Evidence: run URLs and copied summaries in `sdlc/releases/<Rn>/evidence/`; full results kept 30 days";
  - "No release is possible until staging exists (00b)."
- `README.md` "Releasing a change" is replaced with:
  1. Every change goes through a PR. Merge only on a green `all-green`; Sankar merges.
  2. Merging to `main` is not a release. There is no production project yet; from 00b, production is reached only by `vercel promote` after the release gate (`sdlc/releases/README.md`).
  3. Migrations reach staging and prod only when Sankar runs `supabase db push --remote` for that project. They are additive and never edited once run on a hosted project.
  4. `admin` function changes are deployed per project within the release.
  5. Never run `supabase config push`. The `config.toml` auth settings are for the local test stack only.
- `README.md` "Testing locally" gains the npm scripts. The `tests/run.sh` lines stay.

## Non-functional requirements
- **Speed:** PR CI ≤ 10 min (AC-2). E2E is the long pole: about 2–4 min to start the stack, in the background, and about 3 min of tests. First lever: `workers: 2`, after a file-by-file fixture review.
- **Determinism:** `retries: 0`. Waits on state only; the TOTP window helper is the one exception. Flaky tests are fixed, never retried into green.
- **Secrets:** only `regression.yml` reads `DEV_SUPABASE_URL`, `DEV_SUPABASE_ANON_KEY` and `DEV_SUPABASE_SERVICE_ROLE_KEY`, stored as repository secrets (environments need a paid plan on private repos). The service key stays in the Node test process: never in `VITE_*`, a browser or a trace. No prod key exists.
- **Privacy:** made-up names and `@example.test` only. No Aadhaar, PAN, GSTIN, CIN or bank details. No email to `.test` addresses.

## Data model changes
None. No migration is added or edited, and `seed.sql` is unchanged. Fixture super-admin rights come from the existing bootstrap trigger.

## Existing code affected
Coverage today: 190 SQL checks plus the migrations-twice run; no unit, e2e or lint. `web/src` is not edited.

| Path | New/mod | Owner |
|---|---|---|
| `web/package.json`, `web/package-lock.json` | mod | builder |
| `web/.oxlintrc.json`, `web/vitest.config.ts` | new | builder |
| `.gitignore` (+ `web/test-results/`, `web/playwright-report/`, `web/e2e/.auth/`) | mod | builder |
| `supabase/config.toml` | mod | builder |
| `.github/workflows/{ci,regression}.yml`, `scripts/regression-summary.mjs` | new | builder |
| `.claude/settings.json`, `.claude/hooks/{production-gate.sh,production-gate.mjs,allowed-supabase-refs}` | new | builder |
| `.claude/agents/sdlc-{planner,architect,designer,tester,builder,verifier,reviewer}.md` | new | builder |
| `REVIEW.md`, `sdlc/releases/README.md` | new | builder |
| `README.md` | mod | builder |
| `tests/run.sh`, `tests/reset.sh` | mod | tester |
| `tests/db-junit.mjs`, `tests/hooks/*.test.mjs`, `tests/tools/*.test.mjs` | new | tester |
| `web/e2e/**` | new | tester |
| `web/src/shared/ui.test.tsx` | new | tester |

## Backward compatibility & data migration
- Users: none affected.
- Developers: `npm install` adds devDependencies. `tests/run.sh` with no environment behaves as today.
- Hosted: PR CI touches nothing. Dev gets fixture rows from manual regression runs only (AC-8).

## API / interfaces
- **E2E environment:**
  - `E2E_TARGET` (`local`|`dev`; anything else = smoke only);
  - `E2E_BASE_URL`;
  - `E2E_SUPABASE_URL`, `E2E_ANON_KEY`, `E2E_SERVICE_ROLE_KEY` (Node only);
  - `E2E_RUN_ID`, `E2E_CHROME_PATH`.
- **DB runner:** `PGHOST`, `PGPORT`, `TESTS_FILE_MARKERS`.
- **Artifacts:** `results-web`, `results-db`, `results-e2e`, `ci-summary`, `regression-evidence-dev`.
- **Fixed interfaces:** the FR-1 scripts, the FR-2 and FR-11 command lines, the FR-12 hook contract and the FR-5 fixture users.

## UX flows & screens
None — no user-facing change; designer not dispatched for 00a.

## Test strategy
Every AC has a test or a named CI run as its evidence. No existing check in `tests/*.sql` is edited. Commits checked: `29343fa` = `58ef958^` (before the scroll-lock fix) and `146f3b3` = `f0ef533^` (before the option-row fix). `ui.tsx` exports the same names in both and today, so the unit test imports resolve against all three versions.

**AC → test map**

| AC | Test file(s) | Kind | Regression? | Prod-smoke-safe? | First seen failing |
|---|---|---|---|---|---|
| 1 | The FR-1 scripts themselves | verifier + CI-run evidence | yes (they are the suite) | no | Before FR-1: "Missing script". Then one negative control per script, each logged in the plan.md session log with its exit code. The six workspace scripts run in a throwaway `/tmp` worktree with one injected fault: an oxlint correctness error, a type error, `expect(1).toBe(2)`, a flipped hook case, a `_t(false,…)` line, a broken import for `build`. `test:e2e`/`test:smoke`: the test-first red CI run (row 2). |
| 2 | `ci.yml` runs; `tests/tools/regression-summary.test.mjs` | CI-run evidence + unit (node:test) | summary test: yes | — | The summary test fails until the script exists. It checks rows for unit, hooks, db and each Playwright project (`fixtures`, `auth`, `e2e`, `guards`, `smoke`), the lint/typecheck/build job rows, the `Flaky` column with names, "missing — counted as failed", the docs-only line, and exit 0. **Stage 5 (2026-12-05) cases:** (I3) a Playwright JSON with every test passing and `errors: [{message: "\u001b[31mError: Run scope: 1 row(s) …\u001b[39m\n    at teardown"}]` gives the row `\| playwright (outside tests) \| — \| 1 \| — \| — \|` after the project rows, plus `- playwright (outside tests): Error: Run scope: 1 row(s) …` under "Failed tests" with no ANSI codes and no second line. Two errors give `— \| 2 \| —` and two lines, listed after the test failures and inside the 20-name cap. `errors: []` and no `errors` key give no such row and no old "error(s) outside any test" note. Exit 0 throughout. (I4) With `GITHUB_SHA=aaa…` and `PR_HEAD_SHA=bbb…`, the output has `- Tested commit: aaa…` and, on the next line, `- PR head: bbb…`. With `PR_HEAD_SHA` unset, or set to `""` or `"  "`, there is a `- Tested commit:` line and no line containing "PR head". There is no `- Commit:` line. The docs-only invocation shows the same two lines. Evidence: from `gh run list -w ci.yml -b feat/00-sdlc-foundations --json databaseId,conclusion,createdAt,updatedAt`, the last 3 completed, non-cancelled `code=true` runs have a median `updatedAt − createdAt` ≤ 10:00. `gh run view <id> --json jobs`: `web`/`db`/`e2e` start times overlap. `gh api …/runs/<id>/artifacts`: `expires_at` about 30 days out. A recorded red run: the tests-before-code commit has a failed suite and a failed `all-green`. |
| 3 | Proof PR `chore/00-docs-skip-proof` (owner decision 5), based on `feat/00-sdlc-foundations`, closed unmerged | CI-run evidence | — | — | Commit 1 changes one `.md` only, giving run A: `changes` `code=false`, three suites skipped, `all-green` passes, "Docs-only change: suites skipped". Commit 2 copies `29343fa:web/src/shared/ui.tsx` over today's file, giving run B: all suites run (the AC-6 e2e mutation). Both run URLs go in plan.md and the 00a PR. |
| 4 | `tests/{foundation,settings,leads}.sql` (unchanged) via `tests/db-junit.mjs`; `tests/tools/db-junit.test.mjs` with captured output in `tests/tools/fixtures/run-sh/` | DB + unit (node:test) | yes | no; never against hosted | The parser test fails until `db-junit.mjs` exists. Each case copies `db-junit.mjs` into a temp tree whose `run.sh` replays one captured file and its recorded exit code (FR-2 finds `run.sh` next to itself). Captures come from real runs: `pass.txt` (today's 191 `ok` lines, exit 0) and `fail.txt` (a temp copy with `select _t(false,'negative control')` in `leads.sql`, exit 3). Hand-trimmed variants: `refused.txt` (`FAIL (should have been refused)`), `error.txt` (non-FAIL `ERROR:`), `empty.txt` (no output, exit 2), `short.txt` (190 passes, exit 0), `escape.txt` (`<&"`). Asserts: 191 passed; on `fail.txt`, exactly 1 failed testcase carrying the message, 1 skipped "checks after the first failure did not run", and a non-zero exit; error testcase; one error testcase with the last 50 lines; floor error plus exit 1; valid escaped XML. Evidence: `results-db` ≥ 191 passed, and the only diff in `tests/*.sql` is the owner-approved made-up name and phone swap in `001bb51` (`git log main..HEAD -- 'tests/*.sql'` lists only `001bb51`) (Stage 5, 2026-12-05; was "is empty"). |
| 5 | `web/e2e/auth.setup.ts`, `specs/{sign-in,session,team,prices,leads,landlord}.spec.ts` | e2e (characterization) | yes | no (writes) | Red until the harness and the `config.toml` auth settings exist. Fresh-code coverage: `team.spec` step 1 (prompt at +11 min, wrong then right code), step 2 (no prompt when fresh) and `prices.spec` (prompt before scheduling and before cancelling). Shown not vacuous by run B, where `team.spec` steps 1 and 3 must turn red. |
| 6 | `web/src/shared/ui.test.tsx`; `team.spec.ts` steps 1 and 3 | unit + e2e | yes | no | See "Bug reproductions". |
| 7 | `web/e2e/smoke/smoke.spec.ts` | smoke | yes (in `test:e2e` and the dev regression) | **yes**: read-only, no dependencies, no service key | "No tests found" until written. Run against the CI local preview (`e2e` job) and the preview built against dev (regression run). A `page.on("request")` listener fails the test on any POST/PUT/PATCH/DELETE to the Supabase host. A permanent self-test sends `fetch(POST)` to that host with `page.route(...).fulfill(204)`, so nothing leaves the browser, and the listener must flag it. FR-8 items 1–4; the only skip is `/portal` when `E2E_TARGET=prod`. |
| 8 (dev run moved to 00b; guard tests stay in 00a) | `web/e2e/fixtures/guard.spec.ts` (project `guards`) against `guard.ts`; `fixtures.setup.ts` + `reset.ts`; `fixtures/run-scope.teardown.ts` (`globalTeardown`); the `regression.yml` dispatch | unit + e2e + CI-run evidence | yes | no | **Guard:** fails until `guard.ts` exists. Pure cases refuse `abcdefghijklmnopqrst.supabase.co`, the dev ref without `CI=true`, `jaqwsprupfztbsondmpc.supabase.co.evil.example`, `evil.example/jaqwsprupfztbsondmpc`, `jaqwsprupfztbsondmpc.supabase.co@evil.example` and a non-`.test` email. They allow `127.0.0.1`, `localhost`, and the exact dev host with `CI=true`. Reset cases call the reset entry with a recording stub in place of `globalThis.fetch`. For a non-allowed host and for a non-`.test` email, it must throw the guard error with 0 fetch calls. A child `playwright test --project=fixtures` with `E2E_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co.invalid` must exit non-zero with the guard message. **Before/after:** `fixtures.setup.ts` hashes every non-fixture `staff_users` row and the existing `bootstrap_super_admins` entries before and after the reset, and they must be equal. **Run scope (Stage 5, 2026-12-05; replaces the looser wording):** `fixtures/run-scope.teardown.ts` (`globalTeardown`, read-only). **Run start** is a per-table database watermark: `fixtures.setup.ts` calls `recordRunStart()` after `guard()` and before the reset. For each table it stores the latest existing creation time (`created_at`; `at` for `lead_activities`), as the database returns it, in `test-results/e2e/run-scope.json` with the run id and Supabase URL. A `null` watermark (empty table) means every row counts. The runner's clock is never used. At teardown, every row with a creation time after its table's watermark must pass that table's rule: **`staff_users`**, its email is a fixture email (`users.ts`); **`staff_invites`**, its email is a fixture email, or ends `@example.test` and `invited_by` is a fixture user; **`leads`**, its company is exactly `E2E Test Co <run id>` or starts with `E2E Test Co <run id> ` (with the space); **`lead_activities`**, its lead passes the `leads` rule; **`tariffs`**, `created_by` is a fixture user. Any failing row fails the run, naming table, id and an identifying field (proved non-vacuous by run C). **Skips, no network call:** `E2E_TARGET` is not `local` or `dev`; no run-start record (the `fixtures` project didn't run or the guard refused it, e.g. `--project=guards`/`smoke`, or guard.spec's child run against the `.invalid` host); or the record's run id or Supabase URL differs from this run's. Otherwise `guard()` runs before any network call. Evidence: the dispatch run URL, plus `regression-evidence-dev` with `expires_at` about 30 days out and `summary.md` fields (env, SHA, target, run URL, IST date, Passed/Failed/Skipped/Flaky). |
| 9 | `tests/hooks/production-gate.test.mjs` | hook (node:test) | yes | n/a | Every case fails until the hook exists (spawn error, not 2/0). There is at least one block case per rule, and every FR-12 listed case:<br>• R1: `git push origin main`, `HEAD:main`, `+main`, `refs/heads/main`, `cd web && …`<br>• R2: `--all`, `--mirror`<br>• R3: bare `git push` and `git push origin HEAD` on `main`, and bare push on `feat/x` tracking `origin/main`<br>• R4: `gh pr merge 5 --squash`, `gh api …/pulls/5/merge`, `…/merges`<br>• R5: `vercel --prod`, `--production`, `promote`, `rollback`, `alias set`<br>• R6: `db push --remote` linked to other, not linked, `--db-url`; `migration repair`; `functions deploy` (linked other, `--project-ref` other); `secrets set`<br>• R7: `db reset --linked` linked to other<br>• R8: `config push` linked to dev<br>• R9: `psql` to `db.<other>.supabase.co` and the pooler<br>• R10: unparsable stdin, `node` missing from `PATH`<br>**Stage 5 (2026-12-05), tests first:** every FR-12 block case marked "Stage 5" in R1, R1b, R3, R4, R5, R6, R7, R8 and R11 exits 2, and every Stage 5 allow case exits 0. New fixtures: `web/` subdirectories in `proj-dev` and `proj-other` (walk-up); a git repo on `feat/x` tracking `origin/feat/x` with repo config `remote.origin.push=HEAD:main`, and one with `push.default=matching`; `merge.graphql`, `viewer.graphql` and `body.json` files in the command's cwd.<br>Every FR-12 allow case must exit 0. |
| 10, 11 | `tests/hooks/repo-config.test.mjs` (static) | unit (node:test) | yes | n/a | Fails today: the files are missing, and README says "Vercel deploys production". **AC-10:** `settings.json` deep-equals FR-12; `production-gate.sh` is 100755 in `git ls-files -s`; the seven agents have `name` and `model: opus`; each agent's scope names its writes and its "never" from the FR-12 role table (tester: `playwright.config.ts`, `db-junit.mjs`, `hooks/`, `tools/`; builder: no test path); REVIEW.md has the three passes; the releases README has the template headings and "30 days". **AC-11:** "Releasing a change" says merging to `main` is not a release, there is no production project yet, production comes only via `vercel promote` after the release gate (links `sdlc/releases/README.md`), and migrations run only when Sankar runs them; "Vercel deploys production" is gone. A reviewer reads it as well. |
| 12 | Verifier: `git diff --name-only main...HEAD` filtered by the AC-12 globs (including `web/public/**`) | verifier, manual | no (this feature only) | n/a | Must print nothing, at every step and before the PR. The reviewer repeats it. |

**Bug reproductions (AC-6): test-first proof without touching the checkout.** The verifier runs:
```bash
git worktree add --detach /tmp/repro HEAD                     # commit that holds ui.test.tsx
ln -s "$PWD/web/node_modules" /tmp/repro/web/node_modules
git show 29343fa:web/src/shared/ui.tsx > /tmp/repro/web/src/shared/ui.tsx
(cd /tmp/repro/web && npx vitest run src/shared/ui.test.tsx)   # must exit 1
git show 146f3b3:web/src/shared/ui.tsx > /tmp/repro/web/src/shared/ui.tsx
(cd /tmp/repro/web && npx vitest run src/shared/ui.test.tsx)   # must exit 1
git worktree remove --force /tmp/repro
```
Expected results:
- **Against `29343fa`:** "outer first" and "both in one `act()`" fail with `expected 'hidden' to be ''`, in plain and StrictMode renders. "Inner first" is characterization only. The option-row cases also fail, because this commit predates both fixes.
- **Against `146f3b3`:** every Sheet case passes, which shows the cases isolate the two bugs. "Label click calls no `onChange`" fails because `onChange` gets the first option. "`role="group"` + `aria-labelledby`" fails.
- **On all three versions:** "Field + Input stays a `<label>`" passes.
- **On today's code:** everything passes.

The verifier pastes the failing names and messages into the session log.

How the cases are written:
- one assertion per `it`;
- the harness copies real call sites: inline `onClose={() => …}`, a conditionally mounted sheet (as in `LeadForm`) and a toggled `open` (as in `Reverify`);
- if the label-click case passes on `146f3b3` (jsdom not forwarding the label click), the test is invalid and goes back to the tester before the builder starts.

The e2e half is run B (row 3): `team.spec` steps 1 and 3 must fail there, and every other journey must pass.

**Characterization: what each journey locks in.** These assertions must never be loosened later. Text checks stay exact strings. Every "0 rows" REST check first asserts HTTP 200, so a 401 can't pass as empty.
- **Sign-in and session:** unknown email refused. Email code only: nav hidden, and `staff_users` with the aal1 token returns 0 rows. A wrong authenticator code shows the error. Idle on load and idle while open both show the exact sign-out text.
- **Team:**
  - +11 min gives "Confirm it's you", and a wrong code shows the error;
  - after both sheets close, `body.style.overflow === ""` and `scrollY` changes;
  - a fresh rename gets no prompt and writes `audit_events` with the reason;
  - clicking the Role label keeps Landlord pressed;
  - "Access off" shows, and the invitee is refused;
  - there is no edit on the super row, and staff see no Team link plus the refusal.
- **Prices:** prompts before scheduling and before cancelling. The current tariff row is identical in every column before and after. "Scheduled" shows, and cancelling with a reason works. Staff see the refusal and no change buttons.
- **Leads:** no save without a follow-up. An LD- reference, owner and date. The duplicate warning names the first lead. The staff token can neither delete nor update an activity, and the row is still there.
- **Landlord:** Home only. `/leads` is empty while the service read finds ≥ 1. Settings and Team refused. 0 rows from the seven tables.

**Fixtures and hygiene.**
- **Fixture users:** the FR-5 users, all `@example.test`, made-up names. With N=1 there is no lane suffix. If lanes come later: `e2e-<role>-l<n>@example.test` and `E2E Test Co <run id> #<n>`.
- **No fixture SQL files are added.** The DB checks keep their inline data on the throwaway `cctest` database, unchanged per AC-4. The captured `run.sh` files are trimmed to check messages and the negative-control CONTEXT. Any address other than `@example.test` that appears in a CONTEXT line is replaced before commit.
- **Hosted fixtures** live in `web/e2e/fixtures/{users,guard,reset}.ts`. The reset calls `guard.ts` first, before any network call.
- **The reset touches only:**
  - the bootstrap list (append only);
  - the 4 fixture auth users, plus their `staff_users`, `staff_invites` and `staff_user_locations` rows;
  - the MFA factors of the 3 role fixtures.
- **Journeys add:** run-tagged leads (closed as Lost) and their activities, one cancelled tariff version 10 years ahead, the invitee, and audit and business events.
- **Never touched:** other users or their factors; locations, services, entities and other settings; schema, migrations and seed. The invitee is the only thing deleted.
- **No regulated data.** The `+91 98…` mobiles come from the run ID and are never dialled; the app sends no SMS.
- **No email to `.test`:**
  - `generateLink` and `createUser` send nothing;
  - the OTP route handler counts its hits, and the test fails if a sign-in reached GoTrue un-intercepted;
  - the only un-intercepted call is the unknown-email refusal.

**Flake controls.**
- **Waits:** on state only, through web-first `expect(locator)`, `toHaveURL`, and `expect.poll` for service reads. `waitForTimeout` and sleeps are banned in `web/e2e` (REVIEW.md). The one exception is the TOTP window helper, at most 33 s.
- **Clock:** `page.clock.install()` comes before `goto`, and only in the idle and fresh-code tests. The "no prompt" case uses a new context. TOTP codes and service reads use Node's real clock, never the page clock.
- **Retries:** `retries: 0` and `forbidOnly` in CI. Setting a retry needs Sankar's OK. The FR-11 `Flaky` column then names every pass that needed a retry, and a flaky pass is never reported as plain green. The 3 runs for AC-2 double as a flake check: any test whose result differs across them is flagged.
- **Timeouts:** test 60 s, `expect` 10 s, actions and navigation 15 s, each setup 90 s, `globalTimeout` 12 min (inside the 15-minute job). node:test cases 10 s each.
- **Isolation:** `workers: 1`; files are independent, through storageState and run-tagged data. The only skip allowed is FR-8's `/portal` skip on `E2E_TARGET=prod`, with its reason. Any other `skip` or `fixme` is an Important review finding.

**Which tests run where**

| Suite | Claude's workspace | PR CI (throwaway) | Regression on dev (dispatch) | Smoke, any URL |
|---|---|---|---|---|
| lint, typecheck, unit, `test:hooks` (hooks + tools), build | yes | `web` | no | — |
| `test:db` | yes (Postgres 16, `/tmp:5433`) | `db` (service container) | never; SQL never runs against hosted | — |
| `guards` | yes (`--project=guards`) | `e2e` | yes | no |
| e2e (`fixtures`, `auth`, `e2e`) | no (no Docker, no Supabase) | `e2e` | yes (`E2E_TARGET=dev`, `CI=true`) | no |
| smoke | yes, against `vite preview` with dummy `VITE_*` and `E2E_CHROME_PATH=/usr/bin/google-chrome` (convenience; CI is the evidence) | `e2e` | yes | yes: the only suite allowed on prod (00b) |

## Proposed architecture changes
None take effect on this branch, and no architecture lock is taken. The updates below are product-level work. The orchestrator applies them on `main` after the 00a merge, with Sankar's OK.

**architecture.md:**
1. **Stack:** add "oxlint 1.96 (lint; typescript-eslint doesn't support TS 7), Vitest 5 + jsdom + Testing Library (unit), Playwright 1.65 (e2e, smoke)".
2. **Release & regression policy, item 1:** "E2E uses a throwaway Supabase started by CLI 3.5.0 in GitHub Actions; `config.toml` auth settings are for that stack only."
3. **Test paths:** unchanged globs. Add the sentence "`web/e2e/playwright.config.ts`, `tests/db-junit.mjs`, `tests/hooks/**` and `tests/tools/**` are tester-owned."
4. **Known debt:**
   - mark "No CI" and "Browser checks outside the repo" as covered by 00a;
   - add "No CSP header in `vercel.json` (medium; add in 00b or 1b)";
   - add "5 React Compiler advisories, lint rules off (low)";
   - add "No code guard against emailing `.test` addresses; the 06 outbox must add one (medium)".
   - **(Stage 5, 2026-12-05)** add the row "Production-gate hook is a guard against mistakes, not a security boundary | medium | `tests/hooks/production-gate.test.mjs` | Residual bypasses: interpreters and script files, runtime-built commands (`$(…)`/`$VAR` as the command word, `eval` of earlier variables), shell and git aliases already configured, `export GIT_CONFIG_*`/`SUPABASE_*` in an earlier call, `pg_restore`/`pg_dump` to hosted hosts, and R9's allowed-ref substring match. Rule: never the only control. No prod secrets in Claude's workspace, Sankar's explicit OK for merges and deploys, and prod migrations run only by Sankar. A new bypass found in review gets a hook test and a fix, or a line here."
5. **Decision log, dated 2026-12-02:**
   - oxlint instead of ESLint;
   - e2e email codes via `generateLink` plus request interception; TOTP via the "type a key" secret; clock control for the 60- and 10-minute rules;
   - dev fixture super admin via the bootstrap list;
   - dev regression has one lane, writes only from CI, and keeps no purge (history is append-only; a clean dev means a rebuild);
   - the hook also blocks `supabase config push`.

**CLAUDE.md "Verification commands":**
- replace `npx tsc -b` with `npm run typecheck`;
- add `cd web && npm run test:hooks → all pass`;
- replace `tests/run.sh …` with `cd web && npm run test:db → ≥ 191 passed, ending with the migrations-twice line`;
- mark `npm run test:e2e` as "CI only (no Docker in Claude's workspace)";
- remove the "(added in 00-sdlc-foundations)" notes.

## Risks & areas of concern
- **Intent amendments** (owner decision 1): dev data and oxlint.
- **"191 DB checks"** is 190 checks plus the migrations-twice line. JUnit counts 191.
- **Vercel state is unknown** (owner decision 2). The README wording holds either way. 00b must make sure no project auto-deploys `main` to production.
- **10-minute target:** Docker images can't be layer-cached on free runners. Risk: medium. Levers are under Speed.
- **Hosted rate limit** of about 30 verifications per 5 min per IP. One run uses about 15–20, so back-to-back dispatches may hit it. Mitigation: storageState reuse and one lane.
- **Assumptions:**
  - `generateLink`'s `email_otp` works with `verifyOtp({ type: "email" })` (fallback: owner decision 4);
  - an unknown email with `shouldCreateUser: false` is refused before sending;
  - CLI 3.5.0's `status -o json` key names, which the builder maps on the first CI run;
  - ~~`service_role` keeps the default table grants in `public`.~~ False on hosted dev (2026-12-05); see the next line.
- **Hosted vs local grants differ** (found 2026-12-05). On `pulsebay-cc-dev`, `information_schema.role_table_grants` for `public.staff_users` gives `service_role` only TRUNCATE, REFERENCES and TRIGGER. The local CLI stack (and so CI) grants `service_role` full DML by default, so CI is green while the dev regression fails. Our migrations only revoke from `anon`/`authenticated` and never grant `service_role` table access. The app is unaffected (`admin` uses RPCs and auth admin only). Staging and prod, as new projects, likely behave like dev. Fix and parity check belong to 00b (plan.md, architect entry of 2026-12-05).
- **Scope fallback, agreed in advance:** if e2e sign-in is not green on the throwaway stack by about build day 6, AC-8 (the dev regression run) moves to 00b. Sankar must OK this, and intent metric 4 would be amended. **Invoked 2026-12-05** (owner decision a; cause: the hosted grant gap above, not e2e sign-in). Order of work if time is short: agents, hook and release kit first.
- **No CSP**, so smoke checks no headers in 00a.

## Out of scope
- 00b:
  - staging, schedule, parity, speed and hosted-settings checks;
  - prod smoke, failure emails and Sentry;
  - Vercel setup;
  - the Vercel security-header smoke check (`E2E_EXPECT_VERCEL_HEADERS`, the five `vercel.json` headers).
- Fixing the React Compiler advisories, adding a CSP, characterization tests for `format.ts`/`supabase.ts`, and any source refactor or upgrade.
- KYC visibility tests (R1b), a dev purge tool, and branch protection.
