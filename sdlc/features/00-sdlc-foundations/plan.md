# Plan: SDLC foundations (00a) — checks on every pull request
Spec: ./spec.md · Status: approved (Sankar, 2026-12-02)

## Files that change
| Path | New/mod | Why | Owner |
|---|---|---|---|
| `.claude/hooks/production-gate.sh`, `production-gate.mjs`, `allowed-supabase-refs` | new | FR-12 hook (R1–R10); `.sh` is 100755 | builder |
| `.claude/settings.json` | new | FR-12 Opus 5.5 pin + PreToolUse hook | builder |
| `.claude/agents/sdlc-{planner,architect,designer,tester,builder,verifier,reviewer}.md` | new | FR-12 role agents | builder |
| `REVIEW.md` | new | FR-12 review passes and checks | builder |
| `sdlc/releases/README.md` | new | FR-13 procedure + record template | builder |
| `README.md` | mod | FR-13 "Releasing a change" replaced; "Testing locally" gains npm scripts | builder |
| `web/package.json`, `web/package-lock.json` | mod | FR-1 scripts; exact devDependencies | builder |
| `web/.oxlintrc.json`, `web/vitest.config.ts` | new | FR-3, FR-4 | builder |
| `.gitignore` | mod | `web/test-results/`, `web/playwright-report/`, `web/e2e/.auth/` | builder |
| `supabase/config.toml` | mod | FR-5 local-stack auth settings, `[db] major_version = 17`, header line | builder |
| `.github/workflows/ci.yml` | new | FR-9 | builder |
| `.github/workflows/regression.yml` | mod (the S6c stub arrives from `main`; 10e replaces it) | FR-10 | builder |
| `scripts/regression-summary.mjs` | new | FR-11 | builder |
| `tests/run.sh`, `tests/reset.sh` | mod | FR-2 `PGHOST`/`PGPORT`, `TESTS_FILE_MARKERS` | tester |
| `tests/db-junit.mjs` | new | FR-2 JUnit wrapper | tester |
| `tests/hooks/production-gate.test.mjs`, `tests/hooks/repo-config.test.mjs` | new | AC-9, AC-10, AC-11 | tester |
| `tests/tools/db-junit.test.mjs`, `tests/tools/fixtures/run-sh/*` | new | AC-4 parser test + captured `run.sh` output | tester |
| `tests/tools/regression-summary.test.mjs`, `tests/tools/fixtures/summary/*` | new | AC-2 summary test + sample JUnit/Playwright JSON | tester |
| `web/src/shared/ui.test.tsx` | new | FR-7 bug reproductions | tester |
| `web/e2e/tsconfig.json`, `web/e2e/playwright.config.ts` | new | FR-5 config; needed by `typecheck` from S3 | tester |
| `web/e2e/fixtures/{users,guard,reset}.ts`, `fixtures/guard.spec.ts`, `fixtures/run-scope.teardown.ts`, `web/e2e/fixtures.setup.ts`, `web/e2e/auth.setup.ts`, `web/e2e/helpers/*.ts` | new | FR-5 harness, guard, reset, run scope | tester |
| `web/e2e/specs/{sign-in,session,team,prices,leads,landlord}.spec.ts` | new | FR-6 journeys | tester |
| `web/e2e/smoke/smoke.spec.ts` | new | FR-8 | tester |
| `sdlc/features/00-sdlc-foundations/plan.md` | mod | session log, ticks, evidence | orchestrator (planner wrote it) |

Not on this branch:
- `chore/00-regression-dispatch` → PR to `main`: only `.github/workflows/regression.yml` as the dispatch stub (S6c, builder; Sankar merges). It reaches this branch when the orchestrator merges `origin/main` before 10e.
- The proof branch `chore/00-docs-skip-proof` (S12, never merged): `docs/docs-skip-proof.md`, the old `web/src/shared/ui.tsx` (builder), `tests/leads.sql` (tester, proof branch only: the run B `test:db` fault, reverted in run C) and `web/e2e/specs/zz-untagged-lead.spec.ts` (tester, run C only).
- The after-merge updates on `main` (see Proof of done).
Must stay empty all feature long (AC-12 check, run by the verifier at every step):
```bash
git diff --name-only main...HEAD | grep -E '^(supabase/(migrations|functions)/|supabase/seed\.sql$|web/public/|web/(index\.html|vercel\.json|vite\.config\.ts|tsconfig\.json)$|web/src/)' | grep -vE '\.test\.tsx?$'
```

## Migrations
None.

## Steps
**How every step runs.** Tester writes the failing test(s) and commits `test:` → verifier confirms they fail for the stated reason → builder implements and commits `build:` → verifier runs the loop below plus the diff-scope check (only the step's files; builder touched no test path; tester touched no source; AC-12 check empty) → orchestrator ticks the box and logs it. Max 3 builder fix attempts, then `Blocked - needs <role>`.
- **Loop (workspace).** Before S3: `tests/run.sh` and `node --test tests/hooks/*.test.mjs`. From S3: `cd web && npm run lint && npm run typecheck && npm test && npm run test:hooks && npm run test:db && npm run build`, plus `npm run test:smoke` from S9 (preview with dummy `VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=dummy`, `E2E_CHROME_PATH=/usr/bin/google-chrome`, `E2E_TARGET=smoke`). Postgres 16 on `/tmp:5433` per README "Testing locally".
- **CI proof** (marked **[CI]**; Claude's workspace has no Docker and can't reach `*.supabase.co`). The orchestrator pushes the branch after **each** commit of a [CI] step, the tester's red commit included, so every red run is recorded. ci.yml cancels in-progress PR runs on a new push (FR-9 concurrency), so the orchestrator waits for that run to finish (`gh run watch <id>`) before pushing the next commit; a cancelled red run doesn't count. The verifier reads it: `gh run list -w ci.yml -b feat/00-sdlc-foundations -L 1 --json databaseId,conclusion,headSha`, then `gh run view <id> --json jobs` and `gh run view <id> --log-failed`. Summary text is read from the `ci-summary` artifact (`gh run download <id> -n ci-summary`), because `gh` can't read a job summary page.
- **Accepted interim reds** (logged when they happen, not failures of the step): `npm test` says "No test files found" from S3 until S5. `test:db` fails ("Cannot find module …/db-junit.mjs") from S3 until 4c. `typecheck` passes from S3 because the tester adds `web/e2e/tsconfig.json` + `playwright.config.ts` in S3a. `test:e2e` says "No tests found" until S7c, and `test:smoke` until S9. CI `all-green` is red from S7a until S7d. Between a tester's red commit and the builder's green commit, that suite is red by design (`test:hooks` after 4b and after 10a).
- **Order notes.** The intent's order is kept, with one change: the e2e CI job moves from "after smoke" into S7a, because nothing in S7–S9 can be proven without it. The later slot is dropped.

### S1 Production gate and model pin (workspace)
- [x] **1a · tester · `test:`.** Write `tests/hooks/production-gate.test.mjs` with every FR-12 block and allow case. It spawns `.claude/hooks/production-gate.sh` with a temporary `CLAUDE_PROJECT_DIR`. R3 uses temporary git repos (`main`; `feat/x` tracking `origin/main`; `feat/x` tracking `origin/feat/x`). R6/R7 write `supabase/.temp/project-ref` there. R10 uses stdin `not json` and a `PATH` without `node`. Also write `tests/hooks/repo-config.test.mjs` with only two checks for now: `.claude/settings.json` deep-equals FR-12, and `production-gate.sh` is `100755` in `git ls-files -s`.
  - Verifier, red: `node --test tests/hooks/*.test.mjs`. Every case fails because the files are missing (spawn error, or an exit code other than the expected 2/0). Syntax errors don't count.
  - Tests first: `tests/hooks/production-gate.test.mjs` (every FR-12 block case R1–R10 and every allow case) and `tests/hooks/repo-config.test.mjs` (the settings deep-equal and the 100755 check) — must fail because `.claude/hooks/production-gate.sh` and `.claude/settings.json` don't exist. The spawn helper treats a spawn error or a `null` status as a failure, never as exit 0, so allow cases can't pass by accident. R10's "no node" case runs `/bin/bash` with `PATH` set to a temp dir holding only a `dirname` symlink, so the script reaches `node` and not a missing `dirname`. — seen failing by: `node --test tests/hooks/*.test.mjs` (the verifier also checks the reported test count equals the cases written, because an empty glob exits 0).
- [x] **1b · builder · `build:`.** Write `production-gate.sh` (`exec node "$(dirname "$0")/production-gate.mjs"`, exit 2 if `node` is missing), `production-gate.mjs` and `allowed-supabase-refs` (`jaqwsprupfztbsondmpc`). Then `chmod 755` and `git add --chmod=+x`. Write `.claude/settings.json` **last**, only once the hook test is green.
  - Proof: `node --test tests/hooks/*.test.mjs` all pass. `git ls-files -s .claude/hooks/production-gate.sh` starts `100755`. This prints `0`: `echo '{"tool_name":"Bash","tool_input":{"command":"git status"},"cwd":"'"$PWD"'"}' | .claude/hooks/production-gate.sh; echo $?`.
  - Note: Claude Code loads hooks at session start, so the gate protects from the next session. The orchestrator restarts the session and confirms with `/hooks`.
  - Tests first: the 1a files, unchanged — red until this commit; green after. — seen passing by: `node --test tests/hooks/*.test.mjs` plus the `git ls-files -s` and `git status` checks above.

### S2 Agents, REVIEW.md, release kit, README (workspace)
- [x] **2a · tester · `test:`.** Extend `repo-config.test.mjs` with the rest of AC-10 and AC-11 as written in the spec's Test strategy rows 10 and 11: the seven agents, REVIEW.md's three passes, the releases README headings plus "30 days", and the README release wording, with "Vercel deploys production" gone.
  - Verifier, red: the new subtests fail (files missing; old README wording). The S1 subtests still pass.
  - Tests first: new subtests in `tests/hooks/repo-config.test.mjs` (Test strategy rows 10 and 11) — must fail because the seven agent files, `REVIEW.md` and `sdlc/releases/README.md` are missing, and README still says "Vercel deploys production" without the new statements. The S1 subtests stay green. — seen failing by: `node --test tests/hooks/*.test.mjs`.
- [x] **2b · builder · `build:`.** Write the seven `.claude/agents/sdlc-*.md`. Use the skill's texts, with this repo's commands and the FR-12 role table write scopes. The tester's file names `playwright.config.ts`, `db-junit.mjs`, `hooks/` and `tools/`; the verifier's names its local commands and `gh run view` for e2e. Proof: the agent subtests pass.
  - Tests first: the 2a agent subtests (red since 2a) — seen turning green by: `node --test tests/hooks/*.test.mjs`. Only the REVIEW, releases and README subtests stay red.
- [x] **2c · builder · `build:`.** Write `REVIEW.md` (FR-12 checks, Important/Nit) and `sdlc/releases/README.md` (FR-13: Stage 5b procedure, record template, the evidence line, "No release is possible until staging exists (00b)."). Proof: their subtests pass.
  - Tests first: the 2a REVIEW.md and releases-README subtests (red since 2a) — seen turning green by: `node --test tests/hooks/*.test.mjs`.
- [x] **2d · builder · `build:`.** In `README.md`, replace "Releasing a change" with FR-13 points 1–5. Proof: `node --test tests/hooks/*.test.mjs` is fully green. The reviewer reads the wording at Stage 5.
  - Tests first: the 2a README subtests (red since 2a) — seen turning green by: `node --test tests/hooks/*.test.mjs` (fully green).

### S3 Verification commands (workspace)
- [x] **3a · tester · `test:`.** Write `web/e2e/tsconfig.json` (includes `**/*.ts` under `web/e2e`, Node types, `noEmit`) and `web/e2e/playwright.config.ts`: the full FR-5 "Config" and "Serving" bullets, projects `guards`, `fixtures` → `auth` → `e2e`, `smoke`, the reporters and the timeouts from the Test strategy's flake controls.
  - Verifier, red: `cd web && npm run lint` → "Missing script".
  - Tests first: none for the scripts themselves (they are the suite). The red is the AC-1 "before FR-1" control: `cd web && npm run lint` → "Missing script", logged with its exit code. The tester's `playwright.config.ts` and `e2e/tsconfig.json` are proved in 3b by `npm run typecheck` (`tsc -p e2e/tsconfig.json`) and by `npx playwright test -c e2e/playwright.config.ts --list`, which must list the five projects with no config error.
- [x] **3b · builder · `build:`.**
  - Run `cd web && npm i -D -E oxlint@1.96.0 vitest@5.1.2 jsdom@31.0.1 @testing-library/react@16.3.3 @testing-library/dom@10.4.2 @playwright/test@1.65.2 otpauth@9.6.0 @types/node@22.20.7`.
  - Add the seven FR-1 scripts exactly as written, and leave `build` as it is.
  - Add `web/.oxlintrc.json` (FR-3, verbatim), `web/vitest.config.ts` (FR-4) and the `.gitignore` lines.
  - Add the npm scripts to README "Testing locally", keeping the `tests/run.sh` lines.
  - Proof: `npm run lint` (0 problems), `typecheck`, `build` and `test:hooks` each exit 0. `npm test`, `test:db` and `test:e2e` fail only with the interim reds listed above.
  - Tests first: none new — proved by `npm run lint` (0 problems), `typecheck`, `build` and `test:hooks` exiting 0, with 3a's "Missing script" as the before state. Each script's non-zero path is proved in S11.

### S4 DB runner and JUnit wrapper (workspace; all tester-owned per FR-2)
- [x] **4a · tester · `test:`.** In `tests/run.sh` and `tests/reset.sh`, replace `-h /tmp -p 5433` with `${PGHOST:-/tmp}`/`${PGPORT:-5433}`. With `TESTS_FILE_MARKERS=1`, `run.sh` prints `## <file>` before each SQL file. Nothing else changes.
  - Proof: `tests/run.sh > /tmp/after.txt` matches the same command run before the edit, saved as `/tmp/before.txt` (`diff` is empty: 191 `ok` lines, exit 0). `TESTS_FILE_MARKERS=1 tests/run.sh | grep '^## '` shows the 3 files. `git diff main...HEAD -- 'tests/*.sql'` is empty.
  - Tests first: none — this is a characterization edit of tester-owned runners. Proved by: `/tmp/before.txt` captured **before** the edit, and `diff /tmp/before.txt /tmp/after.txt` empty (191 `ok`, exit 0). The markers check and an empty `git diff main...HEAD -- 'tests/*.sql'`. Also `PGHOST=/tmp PGPORT=5433 tests/run.sh` gives the same output, proving the variables are read.
- [x] **4b · tester · `test:`.** Capture `pass.txt` from a real run, and `fail.txt` from a temp copy with `select _t(false,'negative control');` appended to `leads.sql` (exit 3). Hand-trim `refused`, `error`, `empty` (exit 2), `short` (190 passes, exit 0) and `escape` into `tests/tools/fixtures/run-sh/`, recording each exit code. Replace any non-`@example.test` address in CONTEXT lines (the seed's `@pulsebay.in` addresses included). Write `tests/tools/db-junit.test.mjs` with every assertion in Test strategy row 4.
  - Verifier, red: it fails because `tests/db-junit.mjs` is missing.
  - Tests first: `tests/tools/db-junit.test.mjs` with `tests/tools/fixtures/run-sh/{pass,fail,refused,error,empty,short,escape}.txt` plus their recorded exit codes. Capture `pass.txt` and `fail.txt` with `TESTS_FILE_MARKERS=1` (after 4a), because `db-junit.mjs` runs with markers on and the classname assertions depend on the `## <file>` lines. — must fail because `tests/db-junit.mjs` doesn't exist (every case: "Cannot find module" in the temp tree's copy step). — seen failing by: `node --test tests/tools/*.test.mjs` (or `cd web && npm run test:hooks`).
- [x] **4c · tester · `test:`.** Write `tests/db-junit.mjs` per FR-2 (`MIN_CHECKS = 191`).
  - Proof: `cd web && npm run test:hooks` passes. `npm run test:db` exits 0, and `web/test-results/db/junit.xml` has ≥ 191 passed testcases.
  - The tester writes both the test and the code here (the spec says so). The control is the verifier's red→green check plus the reviewer.
  - Tests first: the 4b test, unchanged (red since 4b) — seen turning green by: `cd web && npm run test:hooks` and `npm run test:db` (≥ 191 passed in `web/test-results/db/junit.xml`). **Flag:** the tester writes both the test (4b) and the code (4c). They are separate commits, and the control is the verifier's red→green check plus the reviewer. Not the same commit.

### S5 Bug reproductions (workspace; no builder)
- [x] **5 · tester · `test:`.** Write `web/src/shared/ui.test.tsx` per FR-7 and "How the cases are written". Every case runs plain and in `<StrictMode>`, with one assertion per `it`.
  - Verifier: run the spec's worktree block verbatim from the repo root, with `HEAD` = this commit. Against `29343fa`, it exits 1: "outer first" and "both in one act()" fail with `expected 'hidden' to be ''`, and the option-row cases fail. Against `146f3b3`, it exits 1: only the two option-row cases fail. "Field + Input stays a `<label>`" passes on all three. Today `npm test` passes. Paste the failing names and messages into the session log.
  - If "label click calls no onChange" passes on `146f3b3`, the test is invalid and goes back to the tester.
  - Tests first: `web/src/shared/ui.test.tsx` — today's `ui.tsx` already holds both fixes, so the test is green on `HEAD` by design. Its test-first proof is against the pre-fix code: "outer first" and "both in one act()" must fail against `29343fa` (`expected 'hidden' to be ''`), and "label click calls no onChange" plus "role=group + aria-labelledby" must fail against `146f3b3`. — seen failing by: the spec's `git worktree add --detach /tmp/repro HEAD` block, run verbatim (vitest exit 1 on each old version). Green today by `cd web && npm test`.

### S6 PR CI: web and db jobs, then changes and all-green [CI]
- [x] **6a · builder · `build:`.** Write `.github/workflows/ci.yml` per FR-9: triggers, concurrency, `permissions: contents: read`, and the `web` and `db` jobs. `web` gives its check steps ids `lint`, `typecheck`, `test`, `hooks`, `build`; each runs with `if: ${{ !cancelled() && steps.install.outcome == 'success' }}` so one failure doesn't hide the others (the job still fails), and the job outputs `lint`, `typecheck` and `build` from `steps.<id>.outcome`. Both upload `results-web` (`web/test-results/{unit,hooks}`) and `results-db` with `if: always()` and `retention-days: 30`.
  - Local check: `python3 -c "import yaml;yaml.safe_load(open('.github/workflows/ci.yml'))"`.
  - Orchestrator: push, then open the **00a PR as a draft** (`gh pr create --draft --base main`; CI runs only on pull requests). This needs Sankar's OK at the plan gate.
  - Proof [CI]: `web` and `db` succeed. `results-db` has ≥ 191 passed. The artifact's `expires_at` is about 30 days out (`gh api repos/pulsebayai/pulsebay-command-centre/actions/runs/<id>/artifacts`).
  - Tests first: none — CI config, proved by [CI] run: `web` and `db` green. `gh run download <id> -n results-db` holds `junit.xml` with ≥ 191 passed (count `<testcase` without `<failure`/`<error`/`<skipped`). Artifact `expires_at` about 30 days out. The suites it runs were each seen failing in S1–S5.
- [x] **6b · builder · `build:`.** Add `changes` (`dorny/paths-filter@v3`, `predicate-quantifier: every`, the FR-9 filter) and gate `web`/`db` on `code == 'true'`. Add `all-green` (`always()`). For now it needs `changes`, `web` and `db`; S7a adds `e2e`.
  - Proof [CI]: `changes` reports `code=true`, and `web`, `db` and `all-green` succeed.
  - Tests first: none — proved by [CI] run: `changes` `code=true`, `all-green` green. Its two other branches are proved later: the red branch by 7c's run (failed `e2e` → failed `all-green`), the docs-only branch by run A in S12.
- [x] **6c · builder, then orchestrator, then Sankar · dispatch stub on `main` (B1).** GitHub only dispatches a workflow whose file is on the default branch; with `--ref`, it then runs that ref's version of the file at that ref's head. So `main` gets a stub, and AC-8 runs the branch's real file before merge.
  - Orchestrator: `git switch -c chore/00-regression-dispatch origin/main`.
  - Builder (`build:`): add only `.github/workflows/regression.yml`, exactly:
    ```yaml
    name: Regression
    on:
      workflow_dispatch:
        inputs:
          target:
            description: Environment to test
            required: true
            type: choice
            options: [dev]
    permissions: {}
    jobs:
      placeholder:
        runs-on: ubuntu-latest
        timeout-minutes: 5
        steps:
          - run: |
              echo "::error::The regression workflow lands with 00a. Until then, dispatch it with --ref feat/00-sdlc-foundations."
              exit 1
    ```
    No checkout, no secrets. Local check: the YAML parses.
  - Orchestrator: `git push -u origin chore/00-regression-dispatch`, then `gh pr create --base main --title "chore: regression workflow dispatch stub (00a)"`. The body says it holds no code, reads no secrets, and runs no CI (ci.yml isn't on `main` yet). Switch back to `feat/00-sdlc-foundations`.
  - **Sankar** (owner action; his OK at the plan gate covers merging a PR with no CI run): merge it on GitHub (**Merge pull request**), or in Terminal:
    ```bash
    cd ~/Documents/pulsebay-command-centre                          # the project folder
    git fetch origin                                                 # get the latest from GitHub
    gh pr list --head chore/00-regression-dispatch                   # shows the stub PR's number
    gh pr merge <number> --merge --delete-branch                     # merge it into main and delete the branch
    ```
  - Proof: `gh workflow list` shows **Regression**. Not needed again until 10e, so the steps below carry on while it waits.
  - Tests first: none — proved by the YAML parse, then `gh workflow list` showing **Regression** after Sankar merges. The stub runs no tests and reads no secrets.

### S7 Throwaway Supabase, harness, guard, fixtures, auth journeys [CI, except 7b]
- [x] **7a · builder · `build:`.** Add the `e2e` job per FR-9, with `config.toml` unchanged:
  - checkout, `supabase/setup-cli@v1` with `version: 3.5.0`, then `supabase start -x …` (FR-5 list) in the background, before any other step;
  - `npm ci`, the Playwright cache, `npx playwright install --with-deps chromium`;
  - wait for the stack, failing with its log after 6 min;
  - keys from `supabase status -o json` (map the 3.5.0 key names here and record them under Deviations if they differ from the spec);
  - `OPTIONS $API_URL/functions/v1/admin` → 200, then the build with `VITE_*` and `VITE_APP_ENV=dev`;
  - `E2E_TARGET=local npm run test:e2e`, uploading `results-e2e` (`test-results/e2e`, `playwright-report`) with `if: always()` and 30 days;
  - add `e2e` to `all-green`'s needs, under the FR-9 rule;
  - 15-minute timeout.
  - Proof [CI]: the stack starts, the function check returns 200 and the build succeeds. `test:e2e` fails only with "No tests found".
  - Tests first: none — proved by [CI] run: stack up, `OPTIONS …/functions/v1/admin` 200, build green, `test:e2e` fails only with "No tests found" (accepted interim red, logged; not AC-2's red run).
- [x] **7b · tester · `test:` (workspace).** Write `web/e2e/fixtures/guard.spec.ts` (project `guards`) with every pure and reset case in Test strategy row 8: the stubbed `globalThis.fetch` with 0 calls, and the child `playwright test --project=fixtures` with the `.invalid` host.
  - Verifier, red: `cd web && npx playwright test -c e2e/playwright.config.ts --project=guards` fails because `guard.ts`/`reset.ts` are missing.
  - Tests first: `web/e2e/fixtures/guard.spec.ts` (Test strategy row 8: pure cases, reset cases with a recording `globalThis.fetch` stub that must see 0 calls, and the child `playwright test --project=fixtures` with `E2E_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co.invalid` and `E2E_BASE_URL=http://127.0.0.1:9`, so no `webServer` starts) — must fail because `fixtures/guard.ts` and `fixtures/reset.ts` don't exist (module not found). — seen failing by: `cd web && npx playwright test -c e2e/playwright.config.ts --project=guards`.
- [x] **7c · tester · `test:`.**
  - Write `fixtures/users.ts` (the FR-5 table) and `fixtures/guard.ts` (FR-5 Guard).
  - Write `fixtures/reset.ts`: FR-5 Reset steps 1–5, calling the guard first; service key in Node only, never through Playwright `request`.
  - Write `fixtures.setup.ts`: runs the reset, and hashes non-fixture `staff_users` rows and the existing `bootstrap_super_admins` entries before and after, which must be equal.
  - Write `auth.setup.ts` (TOTP set-up through "Can't scan? Type a key instead"; storageState to `e2e/.auth/<role>.json`).
  - Write `helpers/` for: OTP via `generateLink` plus the `**/auth/v1/otp*` route, with a hit counter; TOTP with the window rule; the clock; service reads.
  - Write `specs/sign-in.spec.ts` and `specs/session.spec.ts` (FR-6).
  - Proof (workspace): `--project=guards` passes.
  - Verifier, red [CI]: `auth.setup` fails for the expected reason: local TOTP enrolment is off and/or the auth settings are missing. Record this run as AC-2's red run (failed `e2e`, failed `all-green`) and as AC-1's negative control for `test:e2e`.
  - Tests first: in the workspace, 7b's `guard.spec.ts` turns green (`--project=guards`). In CI, `auth.setup.ts` must fail because TOTP enrolment is off on the unchanged local stack (`[auth.mfa.totp]` defaults), and `sign-in.spec`/`session.spec` don't run (dependency). `guards` and `fixtures` pass. — seen failing by: [CI] `gh run view <id> --log-failed`. The error must be the MFA enrol refusal. Any other failure (a selector, `generateLink`/`verifyOtp`, key names) is a harness bug: it goes back to the tester and doesn't count as the red run. **Flag:** `guard.ts`/`reset.ts` (test-path code) are written by the tester who wrote 7b. Separate commits, red→green checked by the verifier.
- [x] **7d · builder · `build:`.** Make the FR-5 `supabase/config.toml` additions exactly as listed, with the header line "Local stack only — never `supabase config push`." Use `[db] major_version = 17`.
  - Proof [CI]: `guards`, `fixtures`, `auth`, `sign-in.spec` and `session.spec` pass, including the OTP hit-counter assertions (only the unknown-email test reached GoTrue).
  - Tests first: 7c's `auth.setup.ts`, `sign-in.spec.ts` and `session.spec.ts`, unchanged (red in 7c's run) — seen turning green by: [CI] the `guards`, `fixtures`, `auth` and `e2e` projects pass, the OTP hit-counter asserts pass, and the before/after hash passes.
- [x] **7e · checkpoint · orchestrator.** If 7d is not green by the end of **build day 6** (counting from the day S1 starts), stop and ask Sankar to move AC-8 to 00b, as agreed in advance in the spec. That would also amend intent metric 4. Do not start S10 until he answers.
  - If he agrees, these move to 00b: 10c, 10e, run C in S12 and S13 (the S6c stub stays on `main`; it is harmless and 00b uses it). The rest continues: sign-in work until 7d is green, then S8, S9, 10a–10b, S11, S12 runs A–B and S14. AC-5 still has to pass before 00a closes.
  - Tests first: none — checkpoint (orchestrator; date check against the session log).

### S8 Remaining must-not-break journeys [CI]
- [x] **8 · tester · `test:`.** Write `specs/team.spec.ts` (steps 1–5), `prices.spec.ts`, `leads.spec.ts` and `landlord.spec.ts`, per FR-6 and "Characterization". Use exact strings. Every 0-row REST check asserts HTTP 200 first. Use the `E2E_RUN_ID` tag. No `waitForTimeout`, and the clock only where FR-5 says.
  - These lock in today's behaviour, so they are expected green. Their non-vacuity proof is run B (S12) for `team.spec` steps 1 and 3, and the HTTP-200 asserts.
  - Proof [CI]: the whole `e2e` project passes. Any test with a different result across runs is flagged as flaky and goes back to the tester.
  - Tests first: `web/e2e/specs/{team,prices,leads,landlord}.spec.ts` — characterization of today's behaviour, so they **cannot fail first** on this branch (no builder code follows). Non-vacuity: `team.spec` steps 1 and 3 must fail in run B (S12). Every 0-row REST check asserts HTTP 200 first, and the reviewer checks exact strings. — seen green by: [CI] `e2e` project. **Flag:** `prices`, `leads` and `landlord` get no red run in 00a; a mutation would need a migration or source change. Accepted gap, covered by review and by the DB checks for the same rules.

### S9 Smoke suite (workspace + CI)
- [x] **9 · tester · `test:`.** Write `web/e2e/smoke/smoke.spec.ts` per FR-8: the POST/PUT/PATCH/DELETE listener on the Supabase host, the permanent self-test with `page.route(...).fulfill(204)`, and the `/portal` skip only when `E2E_TARGET=prod`.
  - Verifier, red: before the file exists, `npm run test:smoke` says "No tests found". Log its non-zero exit code (AC-1's negative control for `test:smoke`).
  - Proof: `npm run test:smoke` passes in the workspace (loop settings), and the `smoke` project passes in CI.
  - Tests first: `web/e2e/smoke/smoke.spec.ts` — characterization, no builder code. Red before the file exists: `npm run test:smoke` → "No tests found" (exit code logged; AC-1 negative control). The write listener proves itself: the permanent self-test fails if the listener misses its routed `POST`. — seen green by: `npm run test:smoke` in the workspace (dummy `VITE_*`; signed-out pages make no Supabase network call: `getSession` reads storage only and `/portal` calls nothing, checked 2026-12-02), and the `smoke` project in [CI]. Agrees with the architect: in CI, `npm run test:smoke` as a command is only exercised through `test:e2e`.

### S10 Summary script, run scope, regression workflow
**Summary rules fixed here (architect, 2026-12-02), so 10a and 10b make no design calls.** They use only the FR-11 arguments.
- `--job <name>=<result>` splits at the **first** `=`. The result is printed verbatim (spaces, parentheses and colons kept) in the job-result rows. A job row never changes a suite row and is never counted as a failure.
- "Docs-only change: suites skipped" is written when no `--junit` or `--playwright-json` is given and every `--job` result is `skipped`. With no input files there are no "missing — counted as failed" rows.
- **B2:** the "SQL checks never run against dev" statement is a job row that `regression.yml` passes: `--job "db=not run (SQL checks never run against dev)"`.

- [x] **10a · tester · `test:` (workspace).** Write `tests/tools/regression-summary.test.mjs` and `tests/tools/fixtures/summary/*` with every assertion in Test strategy row 2, plus the rules above. In particular, `--job "db=not run (SQL checks never run against dev)"` prints a row `db | not run (SQL checks never run against dev)`, and the docs-only call below prints the docs-only line and no "missing" rows.
  - Verifier, red: it fails because the script is missing.
  - Tests first: `tests/tools/regression-summary.test.mjs` with `tests/tools/fixtures/summary/*` (row 2 assertions, plus: `--job` split at the first `=` and printed verbatim; a job row never alters a suite row; the B2 row `db | not run (SQL checks never run against dev)`; the docs-only call prints the docs-only line and no "missing" rows; a missing `--junit` file → "missing — counted as failed"; `Flaky` counted from `stats.flaky` with names; exit 0) — must fail because `scripts/regression-summary.mjs` doesn't exist. — seen failing by: `cd web && npm run test:hooks`.
- [x] **10b · builder · `build:`.** Write `scripts/regression-summary.mjs` per FR-11 and the rules above. Add the `summary` job to `ci.yml`: `needs: [changes, web, db, e2e]`, `if: always()`, 5-minute timeout, run from the repo root.
  - When `needs.changes.outputs.code == 'true'`: `actions/download-artifact@v4` into `artifacts/` (one folder per artifact), then `node scripts/regression-summary.mjs --target local --base-url http://127.0.0.1:4173 --out summary/summary.md --junit unit=<results-web unit junit.xml> --junit hooks=<results-web hooks junit.xml> --junit db=<results-db junit.xml> --playwright-json <results-e2e results.json> --job lint=${{ needs.web.outputs.lint || 'not run' }}` (and the same for `typecheck` and `build`). The paths are wherever download-artifact puts those files; record them under Deviations.
  - When it is `'false'`: no download; `--target local --base-url http://127.0.0.1:4173 --out summary/summary.md --job web=skipped --job db=skipped --job e2e=skipped`.
  - Upload `summary/summary.md` as `ci-summary` with `if: always()` and `retention-days: 30`.
  - Proof: `npm run test:hooks` passes. [CI]: `ci-summary`'s `summary.md` has the rows for unit, hooks, db, `fixtures`, `auth`, `e2e`, `guards` and `smoke`, plus the lint/typecheck/build rows.
  - Tests first: the 10a test, unchanged (red since 10a) — seen turning green by: `cd web && npm run test:hooks`, then [CI] `gh run download <id> -n ci-summary` showing the unit, hooks, db, `guards`, `fixtures`, `auth`, `e2e` and `smoke` rows and the lint/typecheck/build rows.
- [x] **10c · tester · `test:` [CI].** Write `fixtures/run-scope.teardown.ts` (`globalTeardown`, per Test strategy row 8 "Run scope") and wire it in `playwright.config.ts`. It is expected green on the local stack. Its non-vacuity proof is run C in S12, on the never-merged proof branch, so this branch never gets a test added and then removed. S13 needs run C first.
  - Tests first: `web/e2e/fixtures/run-scope.teardown.ts` (+ `globalTeardown` in `playwright.config.ts`) — **cannot fail first on this branch**; it is expected green on the local stack. Its red is run C in S12 (the untagged lead must be named, and `e2e`/`all-green` must fail). Take "run start" from the database (for example, the latest `audit_events` time read before the reset), not the runner clock, so dev clock skew can't hide rows. — seen green by: [CI] `e2e` job; red by run C.
- [x] **10d · orchestrator.** Needs S6c merged. Run `git fetch origin && git fetch origin main:main && git merge --no-edit origin/main` on `feat/00-sdlc-foundations`, then push. The stub `regression.yml` is now on this branch, and the AC-12 check still prints nothing. If S6c isn't merged yet, carry on with S11 and S12, and come back.
  - Tests first: none — orchestrator merge, proved by `git log -1 --format=%s` (merge of `origin/main`), the stub `regression.yml` present, and the AC-12 check printing nothing.
- [x] **10e · builder · `build:`.** Replace the stub `.github/workflows/regression.yml` with the FR-10 workflow: `name: Regression`, `workflow_dispatch` only with the same `target` input (choice `[dev]`), `permissions: contents: read`, concurrency `regression-${{ inputs.target }}` with `cancel-in-progress: false`, one job with a 20-minute timeout. Steps:
  - checkout, Node 22 with the npm cache, `npm ci`, `npx playwright install --with-deps chromium`;
  - the health `curl` with the paused-project message;
  - the build with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the dev secrets, and `VITE_APP_ENV=dev`;
  - `CI=true E2E_TARGET=dev … npm run test:e2e`. `DEV_SUPABASE_SERVICE_ROLE_KEY` is set only in this step's `env` (as `E2E_SERVICE_ROLE_KEY`), never at job level, in the build step or in any `VITE_*`;
  - with `if: always()`: `node scripts/regression-summary.mjs --target dev --base-url http://127.0.0.1:4173 --out web/test-results/summary.md --playwright-json web/test-results/e2e/results.json --job "db=not run (SQL checks never run against dev)"` (B2), then upload `regression-evidence-dev` (`web/test-results/e2e/junit.xml`, `web/test-results/e2e/results.json`, `web/playwright-report/`, `web/test-results/summary.md`) with `retention-days: 30`.
  - `secrets.*` appear only in this file.
  - Proof: the YAML parses. `grep -rn 'secrets\.' .github/workflows/ci.yml` prints nothing. `git diff origin/main -- .github/workflows/regression.yml` shows the stub replaced. Dispatch proof is S13.
  - Tests first: none — workflow config; it can't run before S13. Proved by: the YAML parse, `grep -rn 'secrets\.' .github/workflows/ci.yml` empty, `secrets.DEV_SUPABASE_SERVICE_ROLE_KEY` appearing only in the test step's `env` (`grep -n` shows one line), and the S13 dispatch.

### S11 Negative controls per script (workspace; verifier; no commit except the log)
- [x] **11 · verifier.** In a throwaway `/tmp` worktree of `HEAD` with `node_modules` symlinked, inject one fault at a time and record each exit code in the session log (orchestrator commits the log as `chore(sdlc):`):
  - an oxlint correctness error → `lint`;
  - a type error → `typecheck`;
  - `expect(1).toBe(2)` → `test`;
  - a flipped hook case → `test:hooks`;
  - `select _t(false,'negative control');` → `test:db`;
  - a broken import → `build`.
  - For `test:e2e`, cite 7c's red CI run. For `test:smoke`, cite S9's red run ("No tests found", with its exit code). Then remove the worktree.
  - Tests first: none — this step **is** AC-1's negative-control proof. Each fault goes in the throwaway worktree only:
    - lint: a new `src/neg.ts` with `const a = 1; a = 2;`;
    - typecheck: `const n: number = "x"`;
    - test: a new `src/neg.test.ts` with `expect(1).toBe(2)`;
    - test:hooks: one allow case flipped to expect 2;
    - test:db: `_t(false,…)` appended to `tests/leads.sql`;
    - build: an import of `./missing` in `src/main.tsx`.

    Each script must exit non-zero, and the verifier logs the exit code and the first error line. The real checkout must stay clean (`git status --short` empty, apart from plan.md).

### S12 Docs-only skip proof PR (orchestrator; [CI])
- [x] **12 · orchestrator (branch, pushes, PR), builder and tester (commits).** Run B needs S8 green; run C needs 10c. Wait for each run to finish before the next push (concurrency would cancel it).
  1. Orchestrator: create `chore/00-docs-skip-proof` from the `feat/00-sdlc-foundations` head.
  2. Builder, commit 1 (`build:`): add `docs/docs-skip-proof.md` (one line). Orchestrator: push, then `gh pr create --draft --base feat/00-sdlc-foundations`. This gives run A: `changes` `code=false`; `web`/`db`/`e2e` skipped; `all-green` passes; `ci-summary` says "Docs-only change: suites skipped".
  3. Builder, commit 2 (`build:`): `git show 29343fa:web/src/shared/ui.tsx > web/src/shared/ui.tsx` (checked 2026-12-02: `tsc -b` passes with it). Tester, commit 2b (`test:`, owner decision a, 2026-12-05): append `select _t(false,'negative control');` to the end of `tests/leads.sql`. Orchestrator: push once, after both. This gives run B: every suite runs; `web` fails on `ui.test.tsx` (only its `test` step); `team.spec` steps 1 and 3 fail; every other journey passes. Also: the `db` job fails; `tests/run.sh` exits 3; the `results-db` JUnit shows 190 passed, 1 failed (`tests/leads.sql`, "FAIL: negative control"), 1 skipped; `ci-summary` shows the db row red.
  4. Run C (run-scope non-vacuity, 10c). Builder, commit 3 (`build:`): `git checkout feat/00-sdlc-foundations -- web/src/shared/ui.tsx`. Tester, commit 4 (`test:`): add `web/e2e/specs/zz-untagged-lead.spec.ts`, which signs in as staff and creates one lead with company "Untagged Proof Co", a made-up `+91 97…` mobile and no run tag. Tester, commit 4b (`test:`): revert the run B fault with `git checkout feat/00-sdlc-foundations -- tests/leads.sql`, so run C starts green on `db`. Orchestrator: push once, after commits 3, 4 and 4b. Expected: every project passes, the run-scope teardown fails naming that lead, so `e2e` and `all-green` fail.
  5. Orchestrator: record the three run URLs in the session log and the 00a PR, then `gh pr close <n> --delete-branch` (never merged).
  - Tests first: no new test on this branch. Its proofs are reds of earlier tests:
    - run A: the docs-only path;
    - run B: `ui.test.tsx` and `team.spec` steps 1 and 3 must fail. In `web`, only the `test` step should fail; lint, typecheck and build stay green. The verifier records which steps failed. Run B is also AC-1's `test:db` negative control in CI (closes the gap left open in S11): the `db` job must fail on "FAIL: negative control" in `tests/leads.sql`. `tests/leads.sql` on the feature branch never changes; the fault lives only on the proof branch, which is closed unmerged;
    - run C: tester commit 4 `web/e2e/specs/zz-untagged-lead.spec.ts` must pass itself while the run-scope teardown fails, naming "Untagged Proof Co".

    Seen by: [CI] `gh run view <id> --json jobs`, `--log-failed` and the `ci-summary` download for each run. All three URLs are logged.

### S13 Dev regression run (**owner action**, then verifier) [hosted] — moved to 00b
- [ ] ~~13~~ → **moved to 00b (owner decision a, 2026-12-05).** Why: dev dispatch run https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/47472725995 (`workflow_dispatch`, head 32992d2) failed in `fixtures.setup` at its first read (`Run scope: reading the latest staff_users.created_at failed: permission denied for table staff_users`). On pulsebay-cc-dev, `service_role` has only TRUNCATE, REFERENCES and TRIGGER on `public.staff_users`, unlike the local stack. Fixing that needs a migration, which AC-12 forbids in 00a. `guards` (22) and `smoke` (6) passed on that run, and nothing on dev was written (the failure came before the reset). The app is unaffected (`admin` uses only RPCs and auth admin). 10c, 10e and run C are done and stay in 00a; only this step moves. The text below is kept unchanged for 00b to reuse after the grants fix.
- ~~**13 · Sankar, then verifier.**~~ *(original text, for 00b)* Needs S6c merged, 10e pushed, and run C (S12) recorded. B1: the stub on `main` makes the workflow dispatchable, and `--ref feat/00-sdlc-foundations` runs the branch's own `regression.yml` against the branch head.
  - **Sankar's steps** (plain English):
    1. Open the Supabase dashboard and pick **pulsebay-cc-dev**. If it says *Paused*, click **Restore** and wait until it shows as healthy.
    2. Open **Project Settings → API Keys** and keep the tab open. You need three values: the **Project URL** (`https://jaqwsprupfztbsondmpc.supabase.co`), the **anon public** key and the **service_role secret** key. If the page shows new-style keys, they are under the "Legacy API keys" tab. Never paste these into a chat with Claude.
    3. In Terminal:
       ```bash
       cd ~/Documents/pulsebay-command-centre                 # the project folder
       git fetch origin                                        # get the latest branches from GitHub
       git switch feat/00-sdlc-foundations                     # the 00a branch
       git pull                                                # bring it up to date
       gh auth status                                          # check you're signed in to GitHub (if not: gh auth login)
       gh secret set DEV_SUPABASE_URL                          # paste the Project URL when asked, then Enter
       gh secret set DEV_SUPABASE_ANON_KEY                     # paste the anon public key when asked, then Enter
       gh secret set DEV_SUPABASE_SERVICE_ROLE_KEY             # paste the service_role secret key when asked, then Enter
       gh secret list                                          # shows the three names; the values stay hidden
       gh workflow run regression.yml --ref feat/00-sdlc-foundations -f target=dev   # start the dev regression run
       gh run watch                                            # follow it; choose the Regression run if asked
       ```
       In the browser instead: GitHub → the repo → **Settings → Secrets and variables → Actions → New repository secret**, once per name.
    4. Tell Claude "dev regression run done".
  - **Verifier proof (AC-8):**
    - It is the branch's code: `gh run list -w regression.yml -L 1 --json databaseId,headBranch,headSha,event,conclusion` shows `headBranch` `feat/00-sdlc-foundations`, `event` `workflow_dispatch` and `headSha` equal to `git rev-parse origin/feat/00-sdlc-foundations`. `gh run view <id> --json jobs` lists the real job, not `placeholder`.
    - The run is green and runs `guards`, `fixtures`, `auth`, `e2e` and `smoke`. The before/after hash and the run-scope teardown passed.
    - `regression-evidence-dev` has `expires_at` about 30 days out. Its `summary.md` (`gh run download <id> -n regression-evidence-dev`) has env, SHA, target, run URL, IST date, Passed/Failed/Skipped/Flaky per suite, and the row `db | not run (SQL checks never run against dev)` (B2).
    - Record the run URL.
  - If the run fails on a hosted rate limit, wait 5 minutes before re-dispatching. Never retry a failing test into green.
  - If a later commit (Stage 5 fixes) touches `web/e2e/**`, `regression.yml`, `scripts/regression-summary.mjs` or `web/package*.json`, Sankar re-dispatches (only the last command in step 3) and the verifier repeats this proof on the new head.
  - Tests first: none — owner-dispatched run of the existing suites against dev. Proved by the verifier checks above: `headBranch`/`headSha`, the real job name, the green projects, the before/after hash and run-scope teardown passing, `regression-evidence-dev` with about 30 days left, and the B2 row.

### S14 Timing evidence and AC table (verifier, then orchestrator)
- [x] **14.** The verifier takes the last 3 completed, non-cancelled `code=true` runs on the 00a PR: `gh run list -w ci.yml -b feat/00-sdlc-foundations --json databaseId,conclusion,createdAt,updatedAt,event`.
  - The median `updatedAt − createdAt` must be ≤ 10:00. `gh run view <id> --json jobs` shows that the `web`/`db`/`e2e` start times overlap.
  - If the median is over 10:00: stop with `Blocked - needs architect: 10-min target missed (levers: workers: 2 after a fixture review (needs a tester change); trim the stack; or accept and log)`. Do not tune silently.
  - S14 does not depend on S13 (owner decision a, 2026-12-05: S13 moved to 00b). The AC table marks AC-8 "partly met in 00a; the dev run moves to 00b" and cites the failed dispatch run 47472725995 as the reason, alongside the 00a evidence for AC-8 (`guard.spec`, before/after hash, run-scope teardown run C, the 10e workflow). AC-7 cites `smoke.spec` in CI and locally; the dev smoke run moves with S13.
  - The orchestrator writes the AC → test → result table (Proof of done) into the PR body with the run URLs. The PR stays a draft until the Stage 4 gate, then goes to Stage 5 (reviewer). **Sankar merges.**
  - Tests first: none — timing and evidence only. Proved by the `gh run list`/`gh run view` median and overlap. The same 3 runs double as the flake check: any test whose result differs across them is flagged to the tester.

## Risks
**Riskiest steps (self-critique)**
1. **S7 (e2e sign-in on the throwaway stack).**
   - What could break: `generateLink`'s `email_otp` may not verify as `type: "email"`. CLI 3.5.0's `status -o json` keys or the TOTP set-up path may differ. The stack start may eat the 10-min budget. Every one of these needs a CI round-trip.
   - Mitigation: the guard and reset are proven in the workspace first (7b). One CI push per hypothesis. The Mailpit fallback (owner decision 4). The day-6 checkpoint (7e).
   - Rollback: `config.toml` changes affect only the local stack, so `git revert` of 7d.
2. **S1 (the hook).**
   - What could break: a bug that exits 2 on every input blocks all Bash in every session. A bug that exits 0 lets a prod push through.
   - Mitigation: every FR-12 block **and** allow case is tested, and `settings.json` is written last, after green. The orchestrator confirms with `/hooks` in a fresh session.
   - Rollback: the hook matches Bash only, so the Edit tool (or Sankar in Terminal) can empty `.claude/settings.json`'s `hooks`. Never by weakening a test case.
3. **S13 (writes to hosted dev).**
   - What could break: a guard gap writes to another project; fixture drift touches real dev rows; the rate limit (about 30 verifications per 5 min); dev paused; the S6c stub not merged in time (S13 waits; nothing else does).
   - Mitigation: an exact-host allow plus `CI=true`, guard tests with 0 fetch calls, the before/after hash, the run-scope teardown, one lane, and the health check message.
   - Rollback: only fixture rows exist and history is append-only, so there is no purge. Worst case, dev (made-up data) is rebuilt by Sankar.

**Other risks**
- The 10-min median (S14): images can't be layer-cached on free runners. Levers are in S14.
- Run B depends on the old `ui.tsx` compiling. Checked green on 2026-12-02; re-check if S1–S11 touch callers (they shouldn't, per AC-12).
- Interim reds (S3–S7) could be mistaken for regressions. They are listed above and logged as they happen.
- `node --test` exits 0 when a glob matches nothing (checked in the workspace). A deleted hooks folder would pass silently. The verifier checks the test count in the `test:hooks` output (≥ the cases written).
- `gh` in Claude's workspace currently fails auth (`GH_TOKEN` invalid, 2026-12-02). Pushes, PRs and CI reads need it fixed before S6.

## Proof of done
| AC | Evidence | Step |
|---|---|---|
| 1 | The scripts exit 0 in the workspace and in CI; negative-control exit codes in the session log; 7c red run | S3, S11, S7c |
| 2 | Parallel jobs; `all-green` red run (7c); 30-day artifacts; summary rows (`regression-summary.test.mjs`); median ≤ 10:00 | S6, S7, S10b, S14 |
| 3 | Proof PR runs A and B | S12 |
| 4 | `results-db` ≥ 191 passed; `db-junit.test.mjs`; `git diff main...HEAD -- 'tests/*.sql'` empty | S4, S6 |
| 5 | `auth.setup`, `sign-in`, `session`, `team`, `prices`, `leads` and `landlord` specs green in CI | S7d, S8 |
| 6 | Worktree red output (S5); run B (`team.spec` steps 1 and 3 red); green today | S5, S12 |
| 7 | `smoke.spec` green locally and in CI; the self-test flags the write. (The dev smoke run moves to 00b with S13.) | S9 |
| 8 | **In 00a:** `guard.spec`, before/after hash, run-scope teardown (run C red), the FR-10 `regression.yml` (10e). **Moved to 00b (owner decision a, 2026-12-05):** the green dispatch run on dev and `regression-evidence-dev`; reason: run 47472725995 (`service_role` lacks SELECT on `staff_users` on dev; the fix needs a migration, which AC-12 forbids in 00a) | S6c, S7b–c, S10c–e, S12 (S13 → 00b) |
| 9 | `production-gate.test.mjs` | S1 |
| 10, 11 | `repo-config.test.mjs`; the reviewer reads the README | S1, S2 |
| 12 | The AC-12 check prints nothing at every step and before the PR | all |
| — | The full suite is green on the PR's last code commit; the 191 DB checks are unchanged; no user-facing change | S14 |

**After merge, on `main`** (orchestrator, with Sankar's OK, per the spec's "Proposed architecture changes"):
- **architecture.md:** the stack line; policy item 1 sentence; the test-paths sentence; the four known-debt changes; the five decision-log rows dated 2026-12-02.
- **CLAUDE.md "Verification commands":** `npm run typecheck`; add `test:hooks`; `test:db` with ≥ 191 passed; e2e marked CI-only; remove the "(added in 00…)" notes.
- **roadmap.md:** 00 becomes `shipped` (00a), and add the 00b row (or mark it next).

**Orchestrator-only throughout:** every `git push` (feature, stub and proof branches), merging `origin/main` into the feature branch (10d), opening the draft 00a PR, the stub PR (S6c), the proof PR and closing it, and ticking the plan. **Merging into `main` is Sankar's alone:** the stub PR (S6c) and the 00a PR. He also adds the secrets and dispatches the dev run (S13, now in 00b).

## Deviations from plan
- **3b proof wording (builder, 2026-12-02; approved by the orchestrator on the tester's and verifier's 3a findings).** S3's "`npx playwright test -c e2e/playwright.config.ts --list` must list the five projects" can't hold yet: `--list` shows tests, not projects, and with no spec files it prints "Error: No tests found" and exits 1 until S7c/S9. Proof used instead: `npx playwright test -c e2e/playwright.config.ts --list --pass-with-no-tests` exits 0 with no config error; `npm run typecheck` (which runs `tsc -p e2e/tsconfig.json`) exits 0; and from `web/`, `node --experimental-strip-types -e "import('./e2e/playwright.config.ts').then(m=>console.log(m.default.projects.map(p=>p.name+'<'+(p.dependencies||[]).join(','))))"` prints `guards<`, `fixtures<`, `auth<fixtures`, `e2e<auth`, `smoke<`. The plain `--list` showing the five projects is first possible from S7c/S9.

- **Existing DB checks edited (owner request, 2026-12-02 session 3).** Sankar confirmed Ramya, Delphine and Nivetha are real people and asked for made-up names. Commit `001bb51` swaps them for Meera, Celine and Kavitha in `tests/{foundation,settings,leads}.sql` and `tests/tools/fixtures/run-sh/{pass,fail,short}.txt`, and changes the phone on `settings.sql:178` from `9360408452` to `9000000001`. No assertion, check count or other text changed (verifier: reverse-substitution diff empty). So the Test strategy's "No existing check in `tests/*.sql` is edited" and AC-4's evidence "`git diff main...HEAD -- 'tests/*.sql'` is empty" become: "the only `tests/*.sql` diff is the name and phone swap in `001bb51`". Not changed, by Sankar's decision: the location contacts in migration `20261128000003` and the `LeadDetail.tsx` placeholder; Kumar and Vignesh landlord test users stay.

- **`changes` job gets `pull-requests: read` (6b, owner-approved 2026-12-02 session 3).** FR-9 sets `permissions: contents: read` for the workflow and is silent per job. On pull requests `dorny/paths-filter@v3` lists the PR's files through the API, which needs `pull-requests: read`. The `changes` job alone has `permissions: { contents: read, pull-requests: read }`; every other job keeps `contents: read`. Alternative rejected: `token: ''` (git diff against the base, strictly `contents: read`) — equivalent result, more moving parts. Sankar chose the recommendation. Architect to fold this into FR-9 the next time the spec is touched.

- **10b summary job: artifact paths and two small choices (builder, 2026-12-03).** `actions/download-artifact@v4` with no `name` puts each artifact in `artifacts/<artifact name>/`, keeping the paths below the upload root (the common folder of the uploaded paths). Checked by downloading run 47086407108 (`gh run download`, same layout) into the scratchpad: `artifacts/results-web/unit/junit.xml`, `artifacts/results-web/hooks/junit.xml`, `artifacts/results-db/junit.xml`, `artifacts/results-e2e/test-results/e2e/results.json` (also `…/test-results/e2e/junit.xml` and `…/playwright-report/`). Choices not named in 10b: (1) the download step has `continue-on-error: true`, so an artifact that was never uploaded (a suite that died early) becomes a "missing — counted as failed" row rather than stopping the summary; (2) the lint/typecheck/build outcomes reach the command through step `env` (`--job "lint=$LINT"`), so `not run` keeps its space. `summary` is **not** added to `all-green`'s `needs`: FR-9's `all-green` row names only `changes` and the three suites. The script creates the `--out` folder (`mkdir -p` not needed).

- **10c: `fixtures.setup.ts` edited (tester, 2026-12-05; copied here from the session log, reviewer N10).** S7c's `fixtures.setup.ts` gained one line after `guard()` and before the reset, `recordRunStart(service(), url)`, so the run-scope teardown has a per-table watermark. Nothing removed or loosened (commit 05a803a; verifier PASS).

- **S12 commit 4b pushed with run B2-i, not run C (orchestrator, 2026-12-05; copied here from the session log, reviewer N10).** The `tests/leads.sql` revert (55f5206) went out with the B2-i push, so B2-i and C both started green on `db`. Same end state as planned; proof PR #8 only.

## Session log
### 2026-12-02
- Done: plan.md drafted (planner).
- In progress: —
- Blocked / failing: B1 and B2 below (need architect).
- Next step: architect reviews the plan; tester annotates the steps; then the Stage 3a gate.
- Decisions made (cross-cutting → flag for architecture.md): none new. The step order moves the e2e CI job into S7a (planning only).

Resolved by architect, 2026-12-02 (see the architect handoff):
- B1 → option (a) with a **stub**: S6c puts a secret-free `regression.yml` stub on `main`, 10d brings it into this branch, 10e replaces it, and S13 dispatches with `--ref feat/00-sdlc-foundations`. The verifier checks `headBranch`/`headSha` and the job names, so AC-8 runs the branch's code before the merge.
- B2 → option (a): `regression.yml` passes `--job "db=not run (SQL checks never run against dev)"`. This needs no FR-11 interface change; the summary rules above 10a fix the parsing and the docs-only trigger.

#### planner · plan · 2026-12-02
- Read: CLAUDE.md; sdlc/product/{product,architecture,roadmap}.md; .claude/skills/ai-native-sdlc/SKILL.md; intent.md; spec.md; web/package.json, web/tsconfig.json, web/vite.config.ts, web/vercel.json, .gitignore, supabase/config.toml, tests/run.sh, tests/reset.sh, tests/foundation.sql (head), README.md (Testing locally, Releasing a change), docs/README.md, web/src/shared/ui.tsx exports; git log for 29343fa/146f3b3/58ef958/f0ef533.
- Produced: sdlc/features/00-sdlc-foundations/plan.md
- State: done
- Assumptions / open issues:
  - [Certain] `29343fa` = `58ef958^` and `146f3b3` = `f0ef533^`; both old `ui.tsx` versions pass `tsc -b` with today's code. `node --test` handles `{hooks,tools}` braces and a missing folder (exit 0). PyYAML is available. No Supabase CLI or Docker daemon is in the workspace, and `*.supabase.co` is refused. `tests/run.sh` hard-codes `/tmp:5433` today.
  - [Likely] Vitest 5 exits 1 with no test files (interim red S3–S5). The hook takes effect only in a new session.
  - [Uncertain] The CLI 3.5.0 `status -o json` key names; whether `generateLink`'s `email_otp` verifies as `type: "email"`; which dashboard key names Sankar sees (legacy vs new). The workspace `gh` token is invalid. Opening the 00a PR as a draft at S6 needs Sankar's OK at the gate.
- Next: architect — review plan.md for architecture/spec compliance and answer B1 and B2; then tester — annotate each step with the tests to write first.

#### architect · plan review · 2026-12-02
- Read: CLAUDE.md; sdlc/product/{product,architecture,roadmap}.md; .claude/skills/ai-native-sdlc/SKILL.md (core rules, role orchestration, first feature + regression kit, Stage 3); intent.md; spec.md; plan.md (planner draft); tests/run.sh, tests/reset.sh, web/tsconfig.json, README "Releasing a change"; the branch's upstream and `origin/main`'s tree (no `.github/` yet); GitHub docs "Manually running a workflow".
- Produced: plan.md (B1/B2 resolved; review edits): new S6c (dispatch stub PR to `main`) and 10d (merge `origin/main`); old 10d is now 10e and is fully specified; summary rules above 10a; summary job arguments in 10b; run-scope non-vacuity moved from a verifier-made throwaway commit to run C on the S12 proof PR; S12 commits given to builder/tester; S13 proves the run is the branch's code; wait-for-run rule before each push; `ci-summary` artifact as the readable summary evidence; `test:smoke` negative control from S9; interim reds completed; day-6 fallback says what moves. Not committed.
- State: done
- Assumptions / open issues:
  - [Certain] The feature branch tracks `origin/feat/00-sdlc-foundations`, so a bare `git push` passes R3. `run.sh` already passes `-U postgres`, so the `db` job needs no `PGUSER`. `origin/main` has no `.github/`, so the S6c stub PR runs no CI.
  - [Likely] With the stub on `main`, `gh workflow run --ref <branch>` runs the branch's file at the branch head (GitHub docs only confirm the default-branch requirement and `--ref`). S13's `headSha` and job-name checks prove it either way.
  - [Uncertain] Where `download-artifact@v4` puts the files inside each artifact (10b records it). Whether Sankar merges S6c before 10e; S11 and S12 can run while it waits.
  - Owner items for the gate: OK to merge the S6c stub PR with no CI run; OK to add run C (commits 3–4) to the approved proof PR; opening the draft 00a PR at S6a; `gh` auth in the workspace must be fixed before S6.
  - Spec findings (no spec edit made): FR-11 doesn't say what triggers the docs-only line or how `--job` parses (the plan fixes this without an interface change; fold it into FR-11 at the next spec touch). AC-1 says `test:smoke` is proven in CI, but FR-9 runs smoke only as a project inside `test:e2e`; accept that reading or add a `test:smoke` step to the `e2e` job.
- Next: tester — annotate each step with the test(s) to write first (10a now includes the B2 row and the docs-only rule; S12 commit 4 is a tester commit).

#### tester · plan annotation (Stage 3a) · 2026-12-02
- Read: plan.md (planner draft + architect review: S6c stub, 10a summary rules incl. B2 and docs-only, 10d/10e, S12 runs A–C, S13 branch-code proof, wait-for-run rule, ci-summary evidence, interim reds); spec.md (whole, incl. my Test strategy); web/src/portal/Portal.tsx and the auth context (signed-out Supabase calls).
- Produced: a `Tests first:` line on all 31 steps of plan.md and this entry. Nothing else edited; not committed.
- State: done
- Assumptions / open issues:
  - [Certain] **Tests that cannot fail first on this branch:**
    - S5 `ui.test.tsx`: the fixes are already in, so its red is the worktree run against `29343fa`/`146f3b3`;
    - S8 `team`/`prices`/`leads`/`landlord` (characterization): only `team` steps 1 and 3 get a red (run B); `prices`, `leads` and `landlord` get none in 00a, an accepted gap covered by review and the DB checks;
    - S9 smoke (characterization): self-proving through the write-listener self-test;
    - 10c run-scope teardown: its red is run C on the proof branch.
  - [Certain] **Test and code by the same role, in separate commits (never the same commit):** 4b→4c (`db-junit`) and 7b→7c (`guard.ts`/`reset.ts`), because both sit in test paths. The control is the verifier's red→green check plus the reviewer. No step writes a test in the same commit as the code it proves.
  - [Certain] **Corrections made in the annotations:**
    - 4b captures must be taken with `TESTS_FILE_MARKERS=1`, because `db-junit` runs with markers and the classname assertions need the `## <file>` lines;
    - R10's "no node" case needs `PATH` to hold `dirname`, or the script fails before reaching `node`;
    - 7b's child run needs `E2E_BASE_URL` set, so no `webServer` starts;
    - 10c takes "run start" from the database, not the runner clock;
    - the 1a spawn helper must treat a spawn error as a failure, so allow cases can't pass by accident.
  - [Likely] 7c's red is valid only if the failure is the TOTP-enrolment refusal (local TOTP is off by default, per the spec's evidence). Any other cause is a harness bug that goes back to the tester and is not AC-2's red run. A `globalTeardown` that throws makes Playwright exit non-zero, and run C confirms it.
  - [Uncertain] Run B: whether oxlint passes on the old `ui.tsx` (tsc does, per the planner). The verifier records which `web` steps fail; only `test` is expected to.
  - Agree with the architect's finding: in CI, `npm run test:smoke` as a command is only exercised through `test:e2e`'s `smoke` project.
- Next: orchestrator — plan gate

#### orchestrator · plan gate · 2026-12-02
- Sankar approved plan.md with three OKs: the draft 00a PR at S6a; the S6c dispatch stub PR merged to `main` with no CI run; run C added to the already-approved proof PR.
- Sankar accepted the gap: `prices`, `leads` and `landlord` journeys are characterization tests with no red run in 00a (covered by the DB checks and review).
- Spec reading accepted: in CI, `test:smoke` runs as the `smoke` project inside `test:e2e`. FR-11's summary rules (plan 10a) are folded into the spec the next time it is touched.
- Workspace `gh` and `git push` to origin work (checked 2026-12-02), so S6 isn't blocked.
- Next: tester — step 1a

#### tester · step 1a · 2026-12-02
- Read: plan.md step 1a + Tests first; spec.md FR-12 (R1–R10, allow cases, settings.json content).
- Produced: `tests/hooks/production-gate.test.mjs` (38 block + 12 allow cases), `tests/hooks/repo-config.test.mjs` (settings.json deep-equal, script mode 100755) · commit `026e6b9`.
- State: done
- Assumptions / open issues: [Certain] spawn errors count as failures, so allow cases can't pass by accident. [Certain] R10 "no node" keeps `dirname` on PATH.
- Next: verifier — confirm red for the expected reason.

#### verifier · step 1 red check · 2026-12-02
- Run by the orchestrator, read-only (no separate verifier dispatch for the red check; noted as a minor deviation).
- `node --test tests/hooks/*.test.mjs` → 52 tests, 0 pass, 52 fail: ENOENT for the hook, exit 127, "not tracked". Expected reason (no hook yet).
- State: PASS (valid red)
- Next: builder — step 1b.

#### builder · step 1b · 2026-12-02
- Read: plan.md step 1b; spec.md FR-12; the 1a tests.
- Produced: `.claude/hooks/production-gate.sh` (100755), `.claude/hooks/production-gate.mjs` (rule engine; splits compound commands, looks inside subshells, `$()`, backticks, `bash -c`, `eval`; blocks on internal error), `.claude/hooks/allowed-supabase-refs`, `.claude/settings.json` written last · commit `8e5c031`.
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] stricter than the spec in places (blocks `--branches`, an undeterminable branch, `push.default=matching`, a GraphQL merge, `vercel --target production`, `secrets unset`, `--workdir`); all stay inside FR-12's intent. [Likely] the gate takes effect only from the next session start.
- Next: verifier — full step check.

#### verifier · step 1 green check · 2026-12-02
- Run by the orchestrator, read-only.
- `node --test tests/hooks/*.test.mjs` → 52 pass, 0 fail. Diff scope of `8e5c031`: the 4 `.claude` files only, no test paths. `git ls-files -s` shows `production-gate.sh` at 100755.
- State: PASS
- Open: confirm with `/hooks` at the next session start that the PreToolUse hook is loaded.
- Next: tester — step 2a.

#### tester · step 2a · 2026-12-02
- Produced: `tests/hooks/repo-config.test.mjs` +39 subtests (agents ×7 × 4 checks + folder, REVIEW.md ×2, releases README ×4, README ×4) · commit `321246d`.
- State: done. Checked the other way in a throwaway folder: spec-compliant fakes pass, 8 deliberate faults each caught.
- Assumptions / open issues: [Likely] beyond the spec's literal list: agents need `description` and `tools:`; verifier/reviewer have no Write/Edit; reviewer mentions REVIEW.md; every `supabase db push` in the README section carries `--remote`. [Uncertain] REVIEW.md pass words must start a heading, list item or bold label.
- Next: verifier — red check.

#### verifier · step 2 red check · 2026-12-02
- Run by the orchestrator, read-only. 91 tests: 52 pass, 39 fail (missing files; old README wording). Production-gate file alone: 50 pass. Diff of `321246d`: only `repo-config.test.mjs`, one changed line outside the appended block (the `node:fs` import).
- State: PASS (valid red) · Next: builder — 2b–2d.

#### builder · steps 2b–2d · 2026-12-02
- Produced: seven `.claude/agents/sdlc-*.md` · `452a8ea` (81/91); `REVIEW.md`, `sdlc/releases/README.md` · `b83d995` (87/91); README "Releasing a change" · `4b7b8e6` (91/91).
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] agents use `tests/run.sh` and `node --test tests/hooks/*.test.mjs` until the npm scripts land in S3. [Likely] frontmatter loads as written; confirm with `/agents` next session. [Uncertain] reviewer has Bash (for `git diff`/`gh pr view`); read-only rests on its prompt and the diff-scope check. Releases README adds two lines the spec doesn't name (R1a foundation-gate pre-check; Sankar's backup, `supabase db push --remote` and `admin` deploy before `vercel promote`); the six required steps stay in order. For the reviewer: README Setup 1.2 still shows `supabase db push` without `--remote` (outside 2d's section).
- Next: verifier — green check.

#### verifier · step 2 green check · 2026-12-02
- Run by the orchestrator, read-only. `node --test tests/hooks/*.test.mjs` → 91 pass, 0 fail. Diff `321246d..4b7b8e6`: exactly the 10 allowed files; no test paths, `.claude/hooks/**` or `.claude/settings.json` changed since `8e5c031`.
- State: PASS
- Open: confirm `/hooks` and `/agents` at the next session start. Reviewer nit (README Setup 1.2 `--remote`) carried to Stage 5.
- Next: tester — step 3a.

#### orchestrator · session end · 2026-12-02
- Done: S1 (production-gate hook, settings.json) and S2 (seven role agents, REVIEW.md, release kit README, README release section). 91/91 hook and repo-config tests green.
- In progress: —
- Blocked / failing: none. PR 5 (Stage 0) still awaits Sankar's merge.
- Next step: new session (loads the hook and agents) → check `/hooks` and `/agents` → tester, step 3a.
- Decisions made (cross-cutting → flag for architecture.md): none. Minor process deviation: the orchestrator ran the verifier's red and green checks itself (read-only) instead of dispatching `sdlc-verifier`. From step 3 the real `sdlc-verifier` agent exists and is used.

### 2026-12-02 (session 2)

#### tester · step 3a · 2026-12-02
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md; sdlc/product/architecture.md; spec.md (FR-1, FR-5 "Config" and "Serving", FR-9, API / interfaces, Test strategy incl. flake controls and "Which tests run where"); plan.md (S3, 7b, 10c, accepted interim reds, latest handoffs); web/package.json (`"type": "module"`), web/tsconfig.json (`include: ["src"]`, so `tsc -b` never sees `e2e/`), .gitignore.
- Produced: `web/e2e/tsconfig.json` (includes `**/*.ts`, `types: ["node"]`, `noEmit`; other options mirror web/tsconfig.json, with the DOM lib kept for `page.evaluate` callbacks) and `web/e2e/playwright.config.ts` (projects `guards`, `fixtures` → `auth` → `e2e` (`specs/**`), `smoke`; Chromium 1280×800 on `auth`/`e2e`/`smoke` only; `workers: 1`, `retries: 0`, `forbidOnly: !!CI`; trace `retain-on-failure`; `outputDir` `test-results/e2e/artifacts`; reporters `list`, `junit` → `test-results/e2e/junit.xml`, `json` → `test-results/e2e/results.json`, `html` → `playwright-report` with `open: "never"`; test 60 s, `expect` 10 s, action and navigation 15 s, `fixtures`/`auth` 90 s, `globalTimeout` 12 min; `webServer` `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort` only when `E2E_BASE_URL` is unset; `E2E_CHROME_PATH` → `launchOptions.executablePath`) · commit: see `git log -1 -- web/e2e/playwright.config.ts`.
- Red control (AC-1 "before FR-1"): `cd web && npm run lint` → `npm error Missing script: "lint"`, exit 1.
- State: done
- Assumptions / open issues:
  - [Certain] All output paths resolve from `web/` (not the config's folder), so CI's `web/test-results/e2e/*` and `web/playwright-report` upload paths hold. Checked in a scratch copy with `@playwright/test@1.65.2`, `@types/node@22.20.7`, `typescript@7.0.2` and `oxlint@1.96.0` (nothing installed in `web/`): `tsc -p e2e/tsconfig.json` 0 errors; `oxlint --deny-warnings e2e` 0 problems; with placeholder files, `--list` put each file in the right project and ignored non-test files (`fixtures/users.ts`, `helpers/*.ts`); `--project=e2e` ran `fixtures` → `auth` → `e2e` in order; `forbidOnly` refused `test.only` with `CI=1`; with `E2E_BASE_URL` unset the `webServer` started.
  - [Certain] For 3b's proof: `playwright test --list` with no test files prints "Error: No tests found" and exits 1, and `--list` shows tests, not projects. So "lists the five projects" can't be shown until spec files exist. Suggested 3b proof: `npx playwright test -c e2e/playwright.config.ts --list --pass-with-no-tests` exits 0 with no config error, plus `npm run typecheck`. The five projects are first listed from S7c/S9 on.
  - [Likely] `E2E_TARGET` ("anything else = smoke only") is not enforced in the config, so `--project=guards` and the 7b child `--project=fixtures` work on any target. Protection on a non-local, non-dev target comes from the guard (FR-5 host allowlist) failing `fixtures`, which stops `auth` and `e2e` as dependants. If the architect wants the config to drop `fixtures`/`auth`/`e2e` for other targets, that's a config change in a later tester step.
  - [Likely] Note for 7b: the child `playwright test --project=fixtures` must pass `--reporter=line --output=<temp dir>`. Otherwise it empties the parent's `test-results/e2e/artifacts` and writes over the junit/json/html outputs (checked: `--reporter` replaces all four reporters).
  - [Uncertain] `globalTeardown` isn't wired yet; 10c adds it with `run-scope.teardown.ts`. No `timezoneId`/`locale` is set, because the app formats with an explicit `Asia/Kolkata` (`src/shared/format.ts`) and the spec names none.
- Next: verifier — confirm red for the expected reason (`npm run lint` → "Missing script"); then builder — 3b.

#### verifier · step 3a red check · 2026-12-02
- Read: .claude/agents/sdlc-verifier.md; CLAUDE.md; architecture.md; plan.md (S3, interim reds, tester 3a handoff); spec.md (FR-1, FR-5 Config/Serving, FR-9, API / interfaces, flake controls); commit 42ae462 (parent 3369b35); web/e2e/playwright.config.ts, web/e2e/tsconfig.json.
- Produced: nothing (read-only; entry written by the orchestrator) · `git show --stat 42ae462`: 3 files, all in scope · `cd web && npm run lint`: "Missing script: \"lint\"", exit 1 · `node --test tests/hooks/*.test.mjs`: 91/91 pass · `tests/run.sh`: exit 0, 191 ok, ends with "every migration ran a second time without error".
- State: PASS (valid red)
- Assumptions / open issues: [Certain] the config matches FR-5 Config and Serving and the flake-control timeouts; output paths are built from web/ and match the results-e2e upload paths. [Certain] `--list` can't show projects with no tests ("No tests found", exit 1); the 3b proof becomes `--list --pass-with-no-tests` + `npm run typecheck` + a `node --experimental-strip-types` one-liner printing the 5 project names and their dependencies (builder logs it under Deviations). [Likely] `E2E_TARGET` isn't enforced in the config; the guard failing `fixtures` is the protection (architect to confirm at Stage 5 review). [Certain] `--project=guards` still starts vite preview when `E2E_BASE_URL` is unset; harmless. Tester warning for 7b: the child run must pass `--reporter=line --output=<temp dir>`.
- Next: builder — 3b.

#### builder · step 3b · 2026-12-02
- Read: `.claude/agents/sdlc-builder.md`; CLAUDE.md; sdlc/product/architecture.md; plan.md (S3, Files that change, accepted interim reds, tester 3a and verifier 3a handoffs); spec.md (FR-1, FR-3, FR-4, Existing code affected, Backward compatibility, API / interfaces); web/package.json, web/vite.config.ts, web/e2e/playwright.config.ts, web/e2e/tsconfig.json (read-only), .gitignore, README.md "Testing locally".
- Produced: `web/package.json` (seven FR-1 scripts verbatim, `build` unchanged; the eight devDependencies at exact versions), `web/package-lock.json` (86 entries added; no existing package changed version or was removed), `web/.oxlintrc.json` (FR-3 verbatim), `web/vitest.config.ts` (FR-4: `mergeConfig` of `./vite.config` with the `test` block), `.gitignore` (+ `web/test-results/`, `web/playwright-report/`, `web/e2e/.auth/`), README "Testing locally" (the npm scripts added after the `tests/run.sh` lines, which stay) · commit: see `git log -1 -- web/vitest.config.ts`.
- Proof (from `web/`, Node 22.23.5): `npm run lint` exit 0, 0 diagnostics (`--format=json`: 33 files, 101 rules) · `npm run typecheck` exit 0 · `npm run build` exit 0 · `npm run test:hooks` exit 0, 91/91 pass · `npx playwright test -c e2e/playwright.config.ts --list --pass-with-no-tests` exit 0, "Total: 0 tests in 0 files", no config error · the strip-types one-liner printed `[ 'guards<', 'fixtures<', 'auth<fixtures', 'e2e<auth', 'smoke<' ]`, exit 0 · `npx tsc -b` exit 0.
- Interim reds (accepted, as listed under Steps): `npm test` exit 1, "No test files found, exiting with code 1" (until S5) · `npm run test:db` exit 1, "Cannot find module '…/tests/db-junit.mjs'" (until 4c) · `npm run test:e2e` exit 1, "Error: No tests found" (until S7c).
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] `npm i` resolved every pinned version from the registry; `playwright install` was not run (Playwright 1.65.2 found the pre-installed Chromium). [Certain] `web/test-results/` (unit and hooks JUnit files from these runs) is ignored by git. [Likely] `vitest.config.ts` is linted by oxlint but not type-checked (`tsc -b` includes only `src`, as the spec intends). [Uncertain] oxlint prints nothing at all when clean in a non-TTY shell; the 0-problem count was read from `--format=json`.
- Next: verifier — full step check.

#### verifier · step 3b green check · 2026-12-02
- Read: .claude/agents/sdlc-verifier.md; CLAUDE.md; architecture.md; plan.md (S3, Files that change, accepted interim reds, Deviations, tester 3a / verifier 3a / builder 3b handoffs); spec.md (FR-1, FR-3, FR-4); commit 533f4ba (parent e541c12).
- Produced: nothing (read-only; entry written by the orchestrator) · `git show --stat 533f4ba`: 7 files, all in scope, no test path; AC-12 check empty · package.json: 7 scripts = FR-1 verbatim, `build` unchanged, 8 devDependencies exact at plan versions · `.oxlintrc.json` = FR-3 byte-identical · `vitest.config.ts` per FR-4 · .gitignore +3 lines · README keeps the `tests/run.sh` lines · lockfile vs e541c12: 0 removed, 0 changed, 86 added · from web/ (Node 22.23.5): `npm run lint` exit 0 (JSON: 0 diagnostics, 33 files, 101 rules) · `typecheck` exit 0 · `build` exit 0 · `test:hooks` exit 0, 91/91 · `npx tsc -b` exit 0 · `playwright test --list --pass-with-no-tests` exit 0, 0 tests, no config error · strip-types one-liner → `guards<, fixtures<, auth<fixtures, e2e<auth, smoke<` · interim reds: `npm test` exit 1 "No test files found", `test:db` exit 1 "Cannot find module …/tests/db-junit.mjs", `test:e2e` exit 1 "No tests found" · `tests/run.sh` exit 0, 191 ok, ends "every migration ran a second time without error" · lint non-vacuity: 33 linted = 33 tracked TS files in web/; scratch file outside the repo with `a == NaN` → eslint(use-isnan), exit 1.
- State: PASS
- Assumptions / open issues: [Certain] the interim reds are exactly the accepted ones in plan.md. [Certain] `npm run lint` picks up `.oxlintrc.json` without `-c`. [Likely] `vitest.config.ts` is linted but not type-checked (`tsc -b` covers `src` only), as the spec intends. [Uncertain] the five projects show in plain `--list` only from S7c/S9, as logged under Deviations. Process note: the builder ticked 3b itself; the orchestrator confirms the tick after this PASS.
- Next: tester — 4a.

#### tester · step 4a · 2026-12-02
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md; sdlc/product/architecture.md; plan.md (S4 4a–4c with Tests first, accepted interim reds, latest handoffs); spec.md (FR-2, AC-4, API / interfaces, Test strategy row 4, Fixtures and hygiene); tests/run.sh, tests/reset.sh, tests/foundation.sql (`_t`/`_fails`).
- Produced: `tests/run.sh` (`-h "${PGHOST:-/tmp}" -p "${PGPORT:-5433}"` on both psql lines; `## <file>` echoed before each SQL file when `TESTS_FILE_MARKERS=1`), `tests/reset.sh` (same host/port defaults in `P`) · commit: see `git log -1 -- tests/reset.sh`.
- Proof (Postgres 16 on `/tmp:5433`): `before.txt` captured before the edit (191 `ok`, exit 0) · `tests/run.sh > after.txt` exit 0, `diff before.txt after.txt` empty · `TESTS_FILE_MARKERS=1 tests/run.sh | grep '^## '` → `## tests/foundation.sql`, `## tests/settings.sql`, `## tests/leads.sql`, exit 0, and with those 3 lines removed the output equals `before.txt` · `PGHOST=/tmp PGPORT=5433 tests/run.sh` exit 0, same output as `before.txt` · extra: `PGPORT=5499 tests/run.sh` exit 2 with `connection to server on socket "/tmp/.s.PGSQL.5499" failed`, so the variable is really read · `git diff main...HEAD -- 'tests/*.sql'` and `git diff -- 'tests/*.sql'` empty. Captures kept in the session scratchpad, not the repo.
- State: done
- Assumptions / open issues: [Certain] markers are off unless the value is exactly `1`; the default output is byte-identical to before. [Certain] `reset.sh` keeps `P` unquoted (word-split as before), so a `PGHOST` with spaces is unsupported, as it was. [Likely] the plan's `/tmp/before.txt` paths were replaced by the session scratchpad; same commands.
- Next: tester — 4b (no verifier red for 4a: characterization edit, proved by the diff above).

#### tester · step 4b · 2026-12-02
- Read: plan.md (4b, 4c, accepted interim reds); spec.md (FR-1 `test:hooks`/`test:db`, FR-2, AC-4, Test strategy row 4, Fixtures and hygiene); `tests/foundation.sql` (`_t`, `_fails`).
- Produced: `tests/tools/db-junit.test.mjs` (8 suites, 102 tests) and `tests/tools/fixtures/run-sh/{pass,fail,refused,error,empty,short,escape}.txt` + `exit-codes.json` · commit: see `git log -1 -- tests/tools/db-junit.test.mjs`.
- Fixtures, all captured with `TESTS_FILE_MARKERS=1` (after 4a). Exit codes in `exit-codes.json`:
  - `pass` 0: a real run, untouched (3 markers + 191 `ok`).
  - `fail` 3: a real run of a scratch copy (outside the repo) with `select _t(false,'negative control');` appended to `leads.sql`. Untouched: 190 `ok` + `ERROR:  FAIL: negative control` + CONTEXT.
  - `refused` 3 and `error` 3: real runs of scratch copies (`_fails('select 1', …)`; `select nosuch_column from leads;`), hand-trimmed to the 3 markers, 2 `ok` lines each and the real ERROR with its CONTEXT, or its LINE and caret.
  - `empty` 2: no output.
  - `short` 0: `pass` minus one `ok` line (the first `settings.sql` check), so 190 passes.
  - `escape` 3: a real run of a scratch copy with `<&"'> ]]>` in a pass, a refusal and a FAIL raised through `execute` (so the CONTEXT block repeats the text), trimmed to the `leads.sql` tail.
  - No CONTEXT line holds an address, and no capture contains `@`, so nothing needed replacing (the seed's `@pulsebay.in` addresses never reach the output).
- What the test does: each suite copies `tests/db-junit.mjs` into a temp tree whose `run.sh` replays the capture and exits with the recorded code. It runs from `<tmp>/web` with `--out test-results/db/junit.xml`, as `npm run test:db` does, with `TESTS_FILE_MARKERS` removed from the environment.
- Common checks in every suite:
  - run.sh saw `TESTS_FILE_MARKERS=1`;
  - every line is echoed in order;
  - the file is written, with its folders created;
  - the XML passes a strict reader (raw `<`/`&` in text or attributes, raw `]]>`, unknown entities, control characters and unbalanced tags are all refused; 9 self-checks of the reader);
  - the `<testsuite>` `tests`/`failures`/`errors`/`skipped` totals match;
  - each `ok` line gives one passed testcase with name = text and classname = the `## ` file, or `migrations` for the last line.
- Row 4 assertions:
  - `pass`: 191 passed, no others, exit 0.
  - `fail`: 190 passed; exactly 1 failed testcase, its message containing `FAIL: negative control` and its body the CONTEXT line, classname `tests/leads.sql`; exactly 1 skipped testcase named "checks after the first failure did not run"; 0 errors; exit 3.
  - `refused`: the same shape, with the should-have-been-refused message.
  - `error`: 1 error testcase (not a failure), with the message and the LINE line; 1 skipped; exit 3.
  - `empty`: 1 error testcase, 1 skipped, exit 2.
  - `short`: 1 floor error naming 190 and 191; no skipped; exit 1.
  - `escape`: text decodes back exactly, and no raw `<&"` reaches the XML.
- Red: `node --test tests/tools/*.test.mjs` exit 1: tests 102, pass 0, fail 102, cancelled 0. All 102 fail with `Cannot find module '…/tests/db-junit.mjs' (copy step: tests/db-junit.mjs is missing)`. `cd web && npm run test:hooks` exit 1: 193 tests, 91 pass (all the existing hook and repo-config tests), 102 fail. `node --test tests/hooks/*.test.mjs` 91/91. `git diff main...HEAD -- 'tests/*.sql'` empty.
- State: done
- Assumptions / open issues:
  - [Certain] Not vacuous. In a scratch tree outside the repo, a throwaway reference `db-junit.mjs` (not committed; 4c writes the real one) passes 102/102. 16 faulty variants each fail ≥ 1 test: no escaping, no `"` escaping, a CDATA body, no floor, floor 190, no skipped, markers not set, "last ok line = migrations", every ERROR a failure, always exit 0, last 60 lines, no echo, wrong `errors` total, CONTEXT/LINE-prefixed lines only. One variant passed: finding `run.sh` from the cwd instead of next to the script, because the temp tree's `web/../tests/run.sh` is the same file. That FR-2 detail rests on review.
  - [Certain] Setup runs lazily inside each test, so a missing script fails every test rather than cancelling them through a failed `before` hook.
  - [Likely] Beyond the literal fixture list: a ninth case built in the test from `pass.txt` minus its last line, exit 3. It proves "the last 50 lines", because `empty.txt` has no lines to show it. The `escape` body check needs the CONTEXT continuation lines in the body, not only lines starting `CONTEXT:`/`LINE`. Each `<testsuite>` must carry `tests`/`failures`/`errors`/`skipped`.
  - [Uncertain] FR-2 doesn't say whether `run.sh`'s stderr goes into the last-50-lines buffer. The real `reset.sh`/migration-rerun failures print there. The replay `run.sh` writes only stdout, so the test leaves this to 4c.
  - [Uncertain] The `pass` check names keep the existing test personas (Ramya, Delphine, Nivetha) and the app's sample GSTIN `34AAACP1234A1Z5`, verbatim from `tests/*.sql` and the migration copy. The GSTIN's check digit is wrong (a valid one would end `A`), so it is a placeholder, not a real firm's. Sankar to confirm the first names are personas.
- Next: verifier — confirm red for the expected reason (every case "Cannot find module", 91 existing hook tests still green); then tester — 4c.

#### verifier · steps 4a–4b check · 2026-12-02
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md; sdlc/product/architecture.md (test paths, regulated-data rule); plan.md (S4 4a–4c, Tests first, accepted interim reds, AC-12 command, tester 4a and 4b handoffs); spec.md (FR-2, Test strategy row 4, Fixtures and hygiene); commits `06ceea9` (4a, parent `55464c4`) and `5a8b1b3` (4b); `tests/tools/db-junit.test.mjs`, `tests/tools/fixtures/run-sh/*`.
- Produced: nothing (read-only; entry written by the orchestrator).
  - **Scope.** 06ceea9 = `tests/run.sh`, `tests/reset.sh`, plan.md (handoff only); 5a8b1b3 = `tests/tools/**`, plan.md (handoff only). Both `test:`, no source/config/package.json. `git diff main...HEAD -- 'tests/*.sql'` empty; AC-12 check empty.
  - **4a.** Only the 3 `-h/-p` swaps and the marker echo. The 55464c4 runner and the current one both exit 0 with 191 `ok`, empty diff. `TESTS_FILE_MARKERS=1` → exactly 3 `## tests/<file>.sql` lines, rest equals the old output; `=yes` → 0 markers. `PGHOST=/tmp PGPORT=5433` identical; `PGPORT=5499` and `PGHOST=/nonexistent` → exit 2.
  - **4b red.** `node --test tests/tools/*.test.mjs` exit 1: 102 tests, 0 pass, 102 fail, all "Cannot find module '…/tests/db-junit.mjs' (copy step …)". Hooks 91/91.
  - **Fixtures.** Exit codes pass 0, fail 3, refused 3, error 3, empty 2, short 0 (db-junit expected exit 1), escape 3. `pass.txt` byte-identical to a fresh marker run; `fail.txt` reproduced byte-for-byte.
  - **Hygiene.** No `@`, no 12-digit, phone or ≥8-digit numbers. Only PAN/GSTIN hit: `34AAACP1234A1Z5`, verbatim from the GSTIN refusal message in migration 20261128000003 (the app's made-up sample).
  - **web/.** `lint`, `typecheck`, `tsc -b`, `build` exit 0. `test:hooks` 193 tests, 91 pass, 102 fail (interim red until 4c); `test:db` and `npm test` accepted interim reds.
- State: PASS (4a characterization proven; 4b valid red)
- Assumptions / open issues: [Certain] every Test strategy row 4 assertion is present, plus extras gated so they can't pass early. [Likely] nits: the "no raw `<&\"`" check matches only the literal sequence (the strict parser covers the risk); classname not asserted in `refused`/`escape`. [Uncertain] "finds run.sh next to itself" vs cwd-relative isn't distinguished (reviewer checks 4c); FR-2 doesn't say whether stderr enters the last-50-lines buffer. [Uncertain] Ramya, Delphine, Nivetha are verbatim from `tests/*.sql` check text (staff test personas); Sankar to confirm.
- Next: tester — 4c (`tests/db-junit.mjs`, 4b test unchanged); then verifier green check.

#### tester · step 4c · 2026-12-02
- Read: plan.md (4c, verifier 4a–4b entry); spec.md (FR-1 `test:db`, FR-2, Test strategy row 4); `tests/run.sh`, `tests/reset.sh`; `tests/tools/db-junit.test.mjs` (read-only, unchanged since `5a8b1b3`).
- Produced: `tests/db-junit.mjs` (Node, no dependencies, `MIN_CHECKS = 191`) · commit: see `git log -1 -- tests/db-junit.mjs`. `tests/tools/**` untouched (`git diff 5c30421 -- tests/tools` empty).
- Proof (Postgres 16 on `/tmp:5433`):
  - `node --test tests/tools/*.test.mjs` exit 0, 102/102;
  - `cd web && npm run test:hooks` exit 0, 193/193;
  - `npm run test:db` exit 0. `web/test-results/db/junit.xml` has 191 testcases, all passed, with 0 failure, 0 error and 0 skipped. Classnames: foundation 54, settings 81, leads 55, migrations 1;
  - `npm run lint` exit 0 (it covers `web/` only, 33 files, not `tests/`). `web/node_modules/.bin/oxlint --deny-warnings -c web/.oxlintrc.json tests/db-junit.mjs` exit 0 · `npx tsc -b` exit 0.
- Extra checks on the real `run.sh`, run from `/` so the current folder doesn't matter:
  - scratch copy with the negative control: exit 3; 190 passed, 1 failed (`FAIL: negative control`), 1 skipped;
  - `PGPORT=5499`: exit 2; 1 error testcase whose body holds `reset.sh`'s stderr (`psql: error: connection … failed`), plus the skipped testcase;
  - no `--out`: usage message, exit 2;
  - a BEL and U+FFFE in a name become U+FFFD; `<&>` are escaped.
- State: done
- Assumptions / open issues:
  - [Certain] `run.sh` is found next to the script (`new URL("./run.sh", import.meta.url)`) and run as `bash <path>` with cwd = repo root and `TESTS_FILE_MARKERS=1`. It never uses the caller's folder (the gap the 4b test can't see, noted for the reviewer). `--out` resolves against the caller's folder, as FR-1's `test:db` needs, and its folders are created.
  - [Likely] stderr: echoed to stderr and kept in the last-50-lines buffer in arrival order, but never parsed into testcases. Reason: `run.sh` sends each SQL file's output to stdout (`2>&1`), so stdout is the check stream. `reset.sh` and the migration re-run report only on stderr (shown by the `PGPORT=5499` run), and without stderr the "no captured case" error would be empty for exactly the failures FR-2 means it for. The order across the two streams is approximate.
  - [Likely] classname `migrations` is matched on run.sh's last-line text (`every migration ran a second time without error`), not on position, so a failed run's last `ok` keeps its file. Synthetic testcases (floor, no captured case, skipped) use classname `tests/run.sh`. A failed or error testcase's body starts with the ERROR line, followed by every line up to the next `ok`/`##`/ERROR (CONTEXT, LINE, caret and CONTEXT continuations).
  - [Likely] a run.sh killed by a signal, or one that can't be started, counts as exit 1, with the reason in the messages.
  - [Uncertain] none on FR-2 itself. Process: the tester wrote both the 4b test and this code (separate commits), so the control is the verifier's red→green check plus the reviewer.
- Next: verifier — green check (4b test unchanged, red → green).

#### verifier · step 4c green check · 2026-12-02
- Read: plan.md (4c, tester 4c handoff); spec.md FR-2; commit `472865d` (parent `5c30421`); `tests/db-junit.mjs`.
- Produced: nothing (read-only; entry written by the orchestrator).
  - **Scope.** `472865d`: `tests/db-junit.mjs` (new) + plan.md (handoff only), prefix `test:`. `git diff 5c30421 472865d -- tests/tools` empty (the 4b test is unchanged).
  - **Red → green.** `node --test tests/tools/*.test.mjs` 102/102 (was 0/102 at 5a8b1b3). Hooks 91/91. `cd web && npm run test:hooks` 193/193.
  - **`npm run test:db`.** Exit 0. `web/test-results/db/junit.xml`: 191 testcases, all passed; 0 failure/error/skipped; classnames foundation 54, settings 81, leads 55, migrations 1; parses as XML.
  - **Negative controls** (scratch copies outside the repo): failing check → exit 3, 190 passed, 1 failure (`tests/leads.sql`), 1 skipped; one check deleted → exit 1, "only 190 checks passed; MIN_CHECKS = 191"; `PGPORT=5499` → exit 2, 1 error with reset.sh's stderr, 1 skipped; decoy `../tests/run.sh` in the working folder → ignored; a copy beside a decoy `run.sh` → uses the decoy. So `run.sh` is found next to the script.
  - **Loop.** `lint`, `typecheck`, `tsc -b`, `build` exit 0. `tests/run.sh` 191 ok, identical to the pre-4a output. Interim reds as accepted: `npm test` (until S5), `npm run test:e2e` (until S7c).
- State: PASS
- Assumptions / open issues: [Certain] meets FR-2. [Likely] stderr in the last-50-lines buffer, never parsed into testcases, fits FR-2 and is needed (reset.sh reports only on stderr). [Likely] reviewer nits: a failure needs the message to start with `FAIL`; an unanchored `\bERROR:` would open a second testcase if a CONTEXT line contains "ERROR:".
- Next: tester — step 5.

#### orchestrator · session end · 2026-12-02 (session 2)
- Done: brought `feat/00-sdlc-foundations` into this session's branch `claude/amazing-feynman-tusozr` (merge commit 3369b35 also merges `origin/main`, i.e. Stage 0 PR 5; the same merge plan step 10d needs later for S6c). Pushes go to both branches (Sankar's OK). S3 (Playwright config, npm verification scripts, oxlint, vitest config, pinned devDependencies) and S4 (PGHOST/PGPORT and file markers in the DB runner, JUnit wrapper with 102 tests) done and verified.
- In progress: —
- Blocked / failing: none. Accepted interim reds: `npm test` (until S5) and `npm run test:e2e` (until S7c).
- Next step: tester — step 5 (`web/src/shared/ui.test.tsx` bug reproductions), then verifier with the spec's worktree block against `29343fa` and `146f3b3`.
- Decisions made (cross-cutting → flag for architecture.md): none. Plan deviation logged: 3b proof wording (`--list --pass-with-no-tests` plus a project-list one-liner). Process notes: role agents ran as general-purpose agents given their `.claude/agents/*.md` prompt, because this session started before the agent files existed on its branch; the builder ticked 3b itself (confirmed by the orchestrator after the verifier PASS). Owner question: confirm Ramya, Delphine and Nivetha (in DB check messages, copied into `tests/tools/fixtures/run-sh/`) are made-up test personas. Local Postgres needs starting as user `postgres` in this container (`initdb`/`pg_ctl` refuse root).

### 2026-12-02 (session 3)

#### tester · real staff names in DB checks (owner-approved test change) · 2026-12-02
- Read: `.claude/agents/sdlc-tester.md` (role file as given); CLAUDE.md; sdlc/product/architecture.md (test paths, regulated-data rule); plan.md (S4, S5, session 2 log incl. the owner question on Ramya, Delphine, Nivetha); spec.md (Test strategy row 4, Fixtures and hygiene); `tests/{foundation,settings,leads}.sql`; `tests/tools/db-junit.test.mjs`; `tests/tools/fixtures/run-sh/*`.
- Produced: commit `001bb51`. Sankar confirmed the three are real people and approved the change. Pure string substitution in `tests/foundation.sql`, `tests/settings.sql`, `tests/leads.sql` and `tests/tools/fixtures/run-sh/{pass,fail,short}.txt` (the only fixtures holding them; `refused`, `error`, `empty`, `escape` checked, none): Ramya → Meera, Delphine → Celine (incl. "Delphine Mary" → "Celine Mary"), Nivetha → Kavitha, case and email local part kept (`'Ramya@Pulsebay.in '` → `'Meera@Pulsebay.in '`). `tests/settings.sql:178` location contact phone `9360408452` → `9000000001`. 57 lines changed, 57 for 57; no assertion logic, check count or domain changed.
- Proof: `grep -rniE "ramya|delphine|nivetha|9360408452" tests` empty · `node --test tests/tools/*.test.mjs` 102/102 · `cd web && npm run test:hooks` 193/193 · `tests/run.sh` / `npm run test:db`: not run locally (no Postgres; runs in GitHub Actions from S6).
- State: done
- Assumptions / open issues:
  - [Certain] `db-junit.test.mjs` doesn't reference the names or line lengths; it compares fixture lines to the echoed output and to testcase names, so a consistent substitution keeps it green.
  - [Likely] the fixtures still match what `run.sh` prints: no check orders by name or email, the three new emails sort the same way relative to each other, and no `[refused: …]` message in the fixtures carries a name. The first CI `db` job (S6) proves it: `pass.txt` must equal a fresh marker run byte-for-byte.
  - [Certain] **Conflicts with the spec as written:** Test strategy says "No existing check in `tests/*.sql` is edited" and AC-4's evidence is `git diff main...HEAD -- 'tests/*.sql'` empty. Neither holds after `001bb51`. The planner/architect should record this under Deviations (owner-approved, names and one phone only), and the verifier's AC-4 evidence should become "the diff is only the name/phone substitution".
  - [Certain] **Out of my scope, for the builder via a new migration:** `supabase/migrations/20261128000003_settings_reference.sql:668-671` seeds location contacts `'Ramya'` and `'Nivetha'` with phone `9360408452` (applied on dev, so it can't be edited; a new migration would update the rows). `web/src/staff/leads/LeadDetail.tsx:301` has placeholder text "e.g. ECR leads go to Nivetha". Sankar to say whether `9360408452` is a real number.
  - [Uncertain] `vignesh@landlord.in` in `tests/foundation.sql:55` is not `@example.test`; Sankar to confirm it's made up.
- Next: verifier — confirm the diff is substitution only; then step 5.

#### tester · step 5 · 2026-12-02
- Read: plan.md (S5 with Tests first, accepted interim reds); spec.md (FR-7, AC-6, Test strategy row 6, "Bug reproductions (AC-6)" and "How the cases are written"); `web/src/shared/ui.tsx` at HEAD, `29343fa`, `146f3b3`; call sites `staff/auth/Reverify.tsx`, `staff/leads/LeadsPage.tsx` / `LeadForm.tsx`, `staff/pages/Team.tsx`; `web/vitest.config.ts`, `web/tsconfig.json`, `web/.oxlintrc.json`.
- Produced: `web/src/shared/ui.test.tsx` · commit `69ecb73`. 7 cases × {plain render, StrictMode} = 14, one assertion each. Sheet cases: "two open sheets lock page scrolling" (non-vacuity: without it the `""` checks pass if `Sheet` never locks), "outer first", "inner first (characterization)", "both in one act()". Field cases: "label click calls no onChange", "role=group named by aria-labelledby", "Field + Input stays a <label>". Harness: a conditionally mounted "New lead" sheet with an inline `onClose` under an always-mounted "Confirm it's you" sheet with a toggled `open`, rendered after it (as ReverifyProvider does); each closed through its own Close button. "Both in one act()" is one click handler that sets both states inside an explicit `act()`. The Role Field with hint around Pills `value="landlord"` copies Team.tsx.
- Proof:
  - HEAD: `cd web && npm test` exit 0, 1 file, 14/14.
  - Spec worktree block (run in the session scratchpad, not `/tmp`, with this file copied in before the commit; same commands): `29343fa` exit 1, 10 failed / 4 passed — "outer first", "inner first", "both in one act()" → `expected 'hidden' to be '' // Object.is equality` in both modes; "label click calls no onChange" → `expected "vi.fn()" to not be called at all, but actually been called 1 times`; "role=group named by aria-labelledby" → `expected null not to be null`. `146f3b3` exit 1, 4 failed / 10 passed — only the two option-row cases, same messages, both modes; every Sheet case passes. HEAD copy: 14/14. "Field + Input stays a <label>" passes on all three.
  - `npm run lint` exit 0 (JSON: 0 diagnostics, 34 files) · `npx tsc -b` 0 errors · `npm run typecheck` and `npm run build` exit 0 · `npm run test:hooks` 193/193 · `tests/run.sh` / `npm run test:db`: not run locally (no Postgres; runs in GitHub Actions from S6). `npm run test:e2e`: accepted interim red until S7c, not run.
- State: done
- Assumptions / open issues:
  - [Certain] the label-click case is valid: it fails on `146f3b3` (jsdom forwards the label click to the first pill), so it doesn't go back to the tester.
  - [Certain] "inner first" also fails on `29343fa` (`expected 'hidden' to be ''`): with an inline `onClose`, closing one sheet re-renders the parent and re-runs the other sheet's old effect, which saves `"hidden"`. The spec calls it characterization only and makes no claim for `29343fa`, so this is extra, not a mismatch. The verifier should expect 10 failures there, not 8.
  - [Certain] Vitest globals are off, so the file calls Testing Library's `cleanup()` in `afterEach` and resets `body.style.overflow` before and after each case; without the cleanup, `ui.tsx`'s module-level sheet count would leak between cases.
  - [Likely] for the verifier running the spec block in zsh: write `"${c}:web/…"` if looping over commits, because zsh reads `$c:w` as a modifier and empties the file. The verbatim block uses literal SHAs and is unaffected.
- Next: verifier — run the spec's worktree block with `HEAD` = `69ecb73` and record the failing names and messages.

#### verifier · step 5 red/green check + name-swap scope check · 2026-12-02
- Read: CLAUDE.md; architecture.md; plan.md (S5, session 3 tester handoffs); spec.md (FR-7, AC-4, AC-6, Test strategy); commits 001bb51 (parent 094bfc8), 69ecb73, 55e314d.
- Produced: nothing (read-only; entry written by the orchestrator).
  - **Scope.** 001bb51: test paths only; names swapped back and diffed against 094bfc8 → empty except `settings.sql:178` phone. Old-name grep over `tests/` empty. 69ecb73: `web/src/shared/ui.test.tsx` only. 55e314d: plan.md only. AC-12 command printed nothing.
  - **Tests first (spec worktree block, verbatim).** HEAD 14/14. `29343fa` exit 1, 10 failed / 4 passed: "outer first", "inner first", "both in one act()" → `expected 'hidden' to be '' // Object.is equality`; "label click calls no onChange" → `expected "vi.fn()" to not be called at all, but actually been called 1 times`; "role=group named by aria-labelledby" → `expected null not to be null`; each plain and StrictMode. `146f3b3` exit 1, 4 failed / 10 passed: only the two option-row cases. "Field + Input stays a <label>" passes on all three. Worktree removed.
  - **Loop.** lint 0, `tsc -b` 0, typecheck 0, `npm test` 14/14 (interim red cleared), test:hooks 193/193, build 0, `node --test tests/tools` 102/102. `tests/run.sh` / `test:db`: not run locally (no Postgres on this Mac; runs in GitHub Actions from S6). test:e2e: accepted interim red until S7c.
- State: PASS
- Assumptions / open issues: [Certain] "inner first" failing on 29343fa is extra, not a mismatch. [Certain] AC-4 deviation recorded under Deviations (owner-approved). [Likely] `pass.txt`/`fail.txt` still match a fresh run.sh; the first S6 `db` job proves it.
- Next: builder — step 6a (`ci.yml` web and db jobs), then orchestrator opens the 00a PR as a draft.

#### builder · step 6a · 2026-12-02
- Read: `.claude/agents/sdlc-builder.md` (role brief as given); CLAUDE.md; sdlc/product/architecture.md; plan.md (S6 6a/6b, Files that change, session 3 handoffs); spec.md (FR-1, FR-2, FR-9, Test strategy rows 2 and 4, artifacts list); `web/package.json`, `tests/run.sh`, `tests/reset.sh`, `tests/db-junit.mjs` (read-only).
- Produced: `.github/workflows/ci.yml` (new) · commit: see `git log -1 -- .github/workflows/ci.yml`.
  - Triggers `pull_request` and push to `main`; concurrency `ci-${{ github.ref }}`, `cancel-in-progress` only when `github.event_name == 'pull_request'`; `permissions: contents: read`; no secrets.
  - `web` (10 min, `working-directory: web`): checkout → setup-node 22.x (`check-latest`, npm cache on `web/package-lock.json`) → `install` (`npm ci`) → `lint`, `typecheck`, `test`, `hooks` (`test:hooks`), `build`, each `if: ${{ !cancelled() && steps.install.outcome == 'success' }}` → upload `results-web` (`web/test-results/unit`, `web/test-results/hooks`), `if: always()`, 30 days. Outputs `lint`, `typecheck`, `build` = `steps.<id>.outcome`.
  - `db` (10 min): `postgres:16` service (`POSTGRES_HOST_AUTH_METHOD: trust`, 5432:5432, `pg_isready -U postgres` health) → checkout → setup-node 22.x → `psql --version || sudo apt-get install -y postgresql-client` (FR-9 verbatim) → `PGHOST=localhost PGPORT=5432 node tests/db-junit.mjs --out web/test-results/db/junit.xml` from the repo root → upload `results-db` (`web/test-results/db`), `if: always()`, 30 days.
  - No `changes` job, no `code` gate, no `all-green` (6b).
- Proof (local): PyYAML is not installed and no YAML parser is in `web/node_modules`, so the parse used macOS's built-in Ruby (`ruby -ryaml`, `YAML.safe_load`): parses, jobs `[web, db]`, web step ids `install, lint, typecheck, test, hooks, build`. `cd web`: `npm run lint` exit 0 · `npx tsc -b` exit 0 · `npm test` 14/14 · `npm run test:hooks` 193/193. [CI] proof pending the orchestrator's push and draft PR.
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] The `db` job runs the FR-9 command line (`node tests/db-junit.mjs` from the root) rather than `npm run test:db`: same script and same output file, and it avoids an `npm ci` in `db`.
  - [Likely] `actions/setup-node@v4` in `db` is added though FR-9's db row doesn't list it, so `db-junit.mjs` runs on Node 22 as FR-1 says CI uses, not on the runner's preinstalled Node. Action tags are major versions (`checkout@v4`, `setup-node@v4`, `upload-artifact@v4`), matching the spec's `download-artifact@v4`; the spec pins no SHAs.
  - [Likely] `results-web` is uploaded from two paths, so the artifact root is `web/test-results/` and it holds `unit/junit.xml` and `hooks/junit.xml` (relevant to 10b's summary paths).
  - [Uncertain] The apt fallback has no `apt-get update` (FR-9 verbatim); ubuntu-latest ships `psql`, so it should never run. If it does and 404s, that is a spec question for the architect.
- Next: orchestrator — push and open the 00a PR as a draft; verifier — [CI] check of `web`, `db`, `results-db` ≥ 191 passed and artifact `expires_at` about 30 days out.

#### verifier · step 6a green check [CI] · 2026-12-02
- Read: CLAUDE.md; architecture.md; plan.md (S6 6a, Files that change, AC-12, builder 6a handoff); spec.md FR-9; commit fbbdd57 (parent b5fce4b); draft PR #6 (head fbbdd57); CI run 46906714602 (pull_request, headSha fbbdd57).
- Produced: nothing (read-only; entry written by the orchestrator).
  - **Scope.** fbbdd57 `build:`: `.github/workflows/ci.yml` (new, listed in Files that change) and the plan.md builder handoff only; no test paths. AC-12 command printed nothing.
  - **ci.yml vs FR-9 / 6a.** Triggers `pull_request` + push `main`; concurrency `ci-${{ github.ref }}`, cancel for PRs only; `permissions: contents: read`; no secrets. `web`: step ids lint/typecheck/test/hooks/build, each `if: ${{ !cancelled() && steps.install.outcome == 'success' }}`; outputs lint/typecheck/build from `steps.<id>.outcome`. `db`: postgres:16 service (trust, 5432, pg_isready), FR-9 psql line and db-junit command verbatim. `results-web` / `results-db` with `if: always()`, `retention-days: 30`. All conform.
  - **[CI] run 46906714602:** success; `web` and `db` success (all steps); `--log-failed` empty. `results-db` junit.xml: 191 testcases, 0 failure/error/skipped; log ends `ok  every migration ran a second time without error`, server PostgreSQL 16.16. First DB run after the 001bb51 name swap: all pass. `results-web`: unit 14/14, hooks 193/193. Artifacts expire 2027-01-01T14:47:50Z / 14:47:55Z (30 days).
  - **Loop (workspace).** lint 0, typecheck 0, `npm test` 14/14, test:hooks 193/193, build 0. test:db not run locally (no Postgres on this Mac; proved in CI above).
- State: PASS
- Assumptions / open issues:
  - [Certain] Builder's calls conform: direct `node tests/db-junit.mjs` is FR-9 verbatim; `setup-node` in `db` gives Node 22 per FR-1; `@v4` tags (spec pins no SHAs); `results-web` root holds `unit/junit.xml` and `hooks/junit.xml` (10b must use these paths).
  - [Certain] The apt fallback (no `apt-get update`) did not run (ubuntu-latest has psql 18.7). If it ever 404s, route to the architect.
  - [Uncertain] Runner warns that checkout/setup-node/upload-artifact @v4 target the deprecated Node 20 (forced to Node 24). Warning only; architect may bump later.
  - [Likely] `pass.txt`/`fail.txt` byte-for-byte against a fresh run.sh is not proved by this run (only 191/191 pass); left to the AC-4 check.
- Next: builder — step 6b (`changes` job, `code` gate, `all-green`).

#### builder · step 6b · 2026-12-02
- Read: CLAUDE.md; sdlc/product/architecture.md; plan.md (S6 6b, S7a, S12, Risks, session 3 log incl. builder 6a and verifier 6a); spec.md FR-9 and AC-2/AC-3; `.github/workflows/ci.yml` (6a).
- Produced: `.github/workflows/ci.yml` · commit: see `git log -1 -- .github/workflows/ci.yml`.
  - `changes` (5 min): checkout → `dorny/paths-filter@v3` (id `filter`), `predicate-quantifier: every`, filter `code: ['**','!sdlc/**','!docs/**','!**/*.md']`; job output `code`.
  - `web` and `db`: `needs: changes`, `if: ${{ needs.changes.outputs.code == 'true' }}`; otherwise unchanged from 6a.
  - `all-green` (5 min): `if: always()`, `needs: [changes, web, db]`. One shell step: fails unless `needs.changes.result == success` and either `code == true` with every suite `success`, or `code == false` with every suite `skipped`. Any other mix (failed, cancelled, one skipped with code=true, missing output) fails, naming the job. Suites are a `SUITES` list (`web=… db=…`) so S7a adds `e2e` to `needs` and one line to `SUITES`.
- Proof (local): `ruby -ryaml` `YAML.safe_load` parses; jobs `changes, web, db, all-green` with the needs/if above. The all-green script, extracted from the parsed YAML and run with bash: exit 0 for (success,true,success,success) and (success,false,skipped,skipped); exit 1 for a failed suite, a cancelled suite, both skipped with code=true, one run with code=false, changes failed, changes cancelled, empty code. `cd web`: lint 0 · `npx tsc -b` 0 · `npm test` 14/14. [CI] proof pending the orchestrator's push.
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Likely] **Permissions (spec silent at job level; needs architect/orchestrator ack).** FR-9 sets workflow `permissions: contents: read`. On `pull_request`, paths-filter lists PR files via the API (`pulls.listFiles`), which needs `pull-requests: read`; without it the job fails with "Resource not accessible by integration" (paths-filter README). So `changes` alone has job-level `permissions: { contents: read, pull-requests: read }`; the workflow level and every other job stay `contents: read`. Alternative if the architect prefers no extra scope: `token: ''` makes paths-filter diff with git against the base branch (it fetches the base), keeping `contents: read` only.
  - [Certain] `changes` runs `actions/checkout@v4` because on push to `main` paths-filter diffs with git against `github.event.before`.
  - [Certain] all-green follows FR-9's stricter rule (all succeeded, or all skipped), not just "nothing failed or cancelled".
- Next: orchestrator — push; verifier — [CI] check: `changes` `code=true`, `web`, `db`, `all-green` success.

#### verifier · step 6b green check · 2026-12-02
- Read: CLAUDE.md; architecture.md; plan.md (S6 6b, Files that change, AC-12, Deviations "changes job gets pull-requests: read", builder 6b handoff); spec.md FR-9; commits fbc28fe (parent ff19503) and a2aff8a; CI run 46907635698 (pull_request, PR #6, head fbc28fe).
- Produced: nothing (read-only; entry written by the orchestrator).
  - **Scope.** fbc28fe `build:`: `ci.yml` (+71) and plan.md handoff only; no test path. `web`/`db` gain only `needs: changes` and the `code == 'true'` gate. a2aff8a `chore(sdlc):` plan.md only. AC-12 check printed nothing.
  - **ci.yml vs FR-9.** `changes`: paths-filter@v3, `predicate-quantifier: every`, FR-9 filter exactly, output `code`. `all-green`: `if: always()`, needs [changes, web, db]; fails on changes≠success, code not true/false, or any suite ≠ success (code=true) / ≠ skipped (code=false). Workflow `contents: read`; only `changes` adds `pull-requests: read` (runner token logs confirm).
  - **CI.** Run 46907635698 success, all 4 jobs. `changes`: 43 files from the PR API, "Filter code = true" (`.md` and `sdlc/**` correctly excluded). `all-green`: CODE=true, web=success db=success → "All green.". `db` 191 passed, 0 failed. Artifacts expire 2027-01-01 (30 days).
- State: PASS
- Assumptions / open issues: [Certain] code=false path proved later by S12 run A; push-to-main path first exercised after merge. [Certain] Architect to fold the `pull-requests: read` deviation into FR-9 next time the spec is touched.
- Next: builder — step 6c (dispatch stub on `chore/00-regression-dispatch`).

#### builder · step 6c · 2026-12-02
- Read: plan.md 6c (via `git show feat/00-sdlc-foundations:…`), on branch `chore/00-regression-dispatch` (from origin/main).
- Produced: `.github/workflows/regression.yml` only, commit `fa96458` (`build:`). Diff against the plan's block empty; YAML parses; no checkout, no secrets, `permissions: {}`.
- State: done
- Assumptions / open issues: [Certain] none.
- Next: orchestrator — push and open the stub PR (done: PR #7, no CI by design); Sankar merges it.

#### orchestrator · step 6c proof · 2026-12-02
- Sankar merged PR #7 (merge commit 75298d5, 2026-12-02T15:52:24Z). `gh workflow list` shows **Regression** (active).
- State: done
- Next: builder — step 7a (`e2e` job); 10d (merge origin/main into this branch) is now unblocked.

#### builder · step 7a · 2026-12-02
- Read: `.claude/agents/sdlc-builder.md`; CLAUDE.md; sdlc/product/architecture.md; plan.md (S7 7a, accepted interim reds, Deviations, session 3 log incl. builder/verifier 6b and 6c); spec.md FR-5 (Stack, Serving, Config), FR-9, API / interfaces, Open questions; `.github/workflows/ci.yml` (6b); `web/e2e/playwright.config.ts` (read-only); `supabase/functions/admin/index.ts` (OPTIONS returns 200 with CORS headers).
- Produced: `.github/workflows/ci.yml` (`supabase/config.toml` unchanged) · commit: see `git log -1 -- .github/workflows/ci.yml`.
  - `e2e` (15 min, `needs: changes`, `if: ${{ needs.changes.outputs.code == 'true' }}`, workflow-level `contents: read`): checkout → `supabase/setup-cli@v1` `version: 3.5.0` → `supabase start -x studio,imgproxy,storage-api,realtime,logflare,vector,supavisor,postgres-meta` in a background subshell, log and exit code to `$RUNNER_TEMP` → setup-node 22.x (npm cache) → `npm ci` → `actions/cache@v4` `~/.cache/ms-playwright` keyed on `web/package-lock.json` → `npx playwright install --with-deps chromium` → wait up to 360 s for the exit file (non-zero exit or timeout prints the start log and fails) → `keys`: `supabase status -o json`, requires `API_URL`, `ANON_KEY`, `SERVICE_ROLE_KEY` (a missing one fails, listing key names only), masks both keys, step outputs → `OPTIONS $API_URL/functions/v1/admin` must return 200 (up to 30 tries, 2 s apart, for edge-runtime warm-up) → `npm run build` with `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_ENV=dev` → `npm run test:e2e` with `E2E_TARGET=local`, `E2E_SUPABASE_URL`, `E2E_ANON_KEY`, `E2E_SERVICE_ROLE_KEY` (service key in this step's env only) → upload `results-e2e` (`web/test-results/e2e`, `web/playwright-report`), `if: always()`, 30 days.
  - `all-green`: `needs: [changes, web, db, e2e]`; `SUITES` gains `e2e=${{ needs.e2e.result }}`. Script otherwise unchanged.
- Proof (local): `ruby -ryaml` `YAML.safe_load` parses; jobs `changes, web, db, e2e, all-green` with the needs/if/timeouts above. Every step script `bash -n` clean. all-green script extracted and run: exit 0 for (success,true,s,s,s) and (success,false,skipped×3); exit 1 for e2e failure, e2e cancelled, e2e skipped with code=true, e2e success with code=false, web failure, changes failure, changes cancelled, empty code, all skipped with code=true. Start/wait/keys scripts run against a stub `supabase` binary: start rc 0 → wait passes and outputs written; start rc 3 → wait fails printing the log; status JSON without `ANON_KEY` → keys fails naming the keys present. `cd web`: lint 0 · `npx tsc -b` 0 · `npm test` 14/14. [CI] proof pending the orchestrator's push; expected red is the accepted interim "No tests found" in `test:e2e` (all-green red from S7a until S7d).
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Uncertain] CLI 3.5.0 `status -o json` key names: used `API_URL`, `ANON_KEY`, `SERVICE_ROLE_KEY` (the env-style names the spec implies; not verifiable here: no Docker, no web). Confirmed on the first CI run; if they differ, the keys step fails listing the real names, and the mapping goes under Deviations.
  - [Likely] Background processes started in one step keep running for later steps in the same job (standard runner behaviour); the start subshell's output goes to a file so the step doesn't wait on it.
  - [Likely] The function check retries for up to ~60 s, since edge-runtime may still be booting when `supabase start` returns; FR-9 states only "returns 200".
  - [Certain] `E2E_RUN_ID` is not set by the job (plan 7a doesn't list it); `web/e2e` doesn't read it yet. The tester's fixtures can default to `GITHUB_RUN_ID` per FR-5, or a later step adds it.
  - [Certain] No supabase log artifact is uploaded on failure; the wait step prints it to the job log instead.
- Next: orchestrator — push; verifier — [CI] check: stack up, keys mapped, function 200, build green, `test:e2e` fails only with "No tests found", `results-e2e` uploaded (30 days), all-green red naming e2e.

#### verifier · step 7a green check · 2026-12-02
- Read: .claude/agents/sdlc-verifier.md; CLAUDE.md; architecture.md; plan.md (S7 7a, Files that change, AC-12, accepted interim reds, builder 7a handoff); spec.md FR-5 and FR-9; commit d312db7 (parent 0697e0a); CI run 46920651939 (pull_request, PR #6, head d312db7).
- Produced: nothing (read-only; entry written by the orchestrator).
  - **Scope.** d312db7 `build:`: `ci.yml` (+137/−2) and the plan.md builder handoff only; no test path; `supabase/config.toml` unchanged. AC-12 check printed nothing.
  - **ci.yml vs FR-5/FR-9/7a.** `e2e`: `code == 'true'` gate, 15 min; setup-cli 3.5.0; `supabase start -x` with FR-5's 8 services, in the background before node/npm ci/Playwright; wait 360 s failing with the start log; keys from `status -o json` (names only on failure, both masked); `OPTIONS …/functions/v1/admin` 200; build with `VITE_*` and `VITE_APP_ENV=dev`; `E2E_TARGET=local npm run test:e2e`; `results-e2e` `if: always()`, 30 days. `all-green` needs e2e. Builder additions fit the spec: function-check retry (still fails on non-200); service key only in the test step env.
  - **CI.** changes/web/db success. e2e: stack up after ~31 s of waiting; keys `API_URL`/`ANON_KEY`/`SERVICE_ROLE_KEY` present (3.5.0 names match the spec, no Deviation); admin → 200; build passed; test:e2e only "Error: No tests found" (accepted interim red until S7c). all-green: "e2e is failure; expected success (code=true)" (accepted red S7a–S7d). Keys masked; no key strings in the log. Artifacts expire 2027-01-01 (30 days). e2e 2 min 12 s; run ~2.5 min.
- State: PASS
- Assumptions / open issues: [Certain] Playwright cache saves only on job success, so Chromium install (~61 s) repeats until S7d. [Likely] migrations and seed applied (start log not printed on success); S7c fixtures are the first direct proof. [Certain] `E2E_RUN_ID` not set yet; for the tester at 7c.
- Next: tester — step 7b (`web/e2e/fixtures/guard.spec.ts`).

#### orchestrator · process note · 2026-12-02 (session 3)
- The `sdlc-*` agent types dropped out of this session after 6c. From 7a, roles run as general-purpose agents given their `.claude/agents/sdlc-*.md` file as the role prompt (as in session 2). Write scopes and checks unchanged.

#### tester · step 7b · 2026-12-02
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md; sdlc/product/architecture.md; plan.md (Files that change, accepted interim reds, S7 7b–7d, tester 3a annotation, verifier 3a and 7a handoffs); spec.md (FR-5 Guard, Reset, Config, fixture users and lane rule; API / interfaces; Test strategy row 8 and "Which tests run where"); `web/e2e/playwright.config.ts`, `web/e2e/tsconfig.json`, `web/package.json`.
- Produced: `web/e2e/fixtures/guard.spec.ts` (project `guards`, 18 tests) · commit: see `git log -1 -- web/e2e/fixtures/guard.spec.ts`.
  - **Interface fixed for 7c** (header comment): `guard({ supabaseUrl, emails, ci })` throws with "E2E guard refused"; `ci` defaults to `process.env.CI`. `resetFixtures({ supabaseUrl, serviceRoleKey, ci, users })` calls the guard first; `users` defaults to `fixtureUsers` (`users.ts`: `super`, `staff`, `landlord`, `invitee`, each with `email`). Extensionless imports (`./guard`); checked with a throwaway probe that Playwright resolves them once the file exists (probe deleted, not committed).
  - **Pure, refused hosts (7):** `abcdefghijklmnopqrst.supabase.co` with CI=true; dev host with CI unset; dev host with CI=false; `jaqwsprupfztbsondmpc.supabase.co.evil.example`; `evil.example/jaqwsprupfztbsondmpc`; `jaqwsprupfztbsondmpc.supabase.co@evil.example`; an unparsable URL (extra to row 8).
  - **Pure, refused emails (3):** `@example.com`, `@notexample.test`, `@example.test.evil.example`, each added to the four fixture emails on `127.0.0.1`.
  - **Pure, allowed (3):** `127.0.0.1`, `localhost`, exact dev host with CI=true.
  - **Reset (3):** a stub self-test (the recording `globalThis.fetch` records 1 call, so the 0-call checks aren't vacuous); non-allowed host → rejects with the guard message, 0 fetch calls; non-`.test` staff email on `127.0.0.1` → rejects, 0 fetch calls. The real fetch is restored after each test.
  - **Child run (1):** `node …/@playwright/test/cli.js test -c e2e/playwright.config.ts --project=fixtures --reporter=line --output=<temp dir>` with `E2E_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co.invalid`, `E2E_BASE_URL=http://127.0.0.1:9` (no `webServer`), dummy keys, `E2E_TARGET=local` → no spawn error, exit ≠ 0, output contains "E2E guard refused". 120 s timeout.
  - **Red:** `cd web && npx playwright test -c e2e/playwright.config.ts --project=guards` → exit 1: `Error: Cannot find module '…/web/e2e/fixtures/guard' imported from …/web/e2e/fixtures/guard.spec.ts`, then `Error: No tests found`. No browser needed or installed.
  - **Loop:** `npm run lint` exit 0 · `npx tsc -b` exit 0 · `npm run typecheck` exit 1, only `TS2307: Cannot find module` for `./guard`, `./reset`, `./users` (guard.spec.ts lines 26–28).
- State: done
- Assumptions / open issues:
  - [Certain] `npm run typecheck` is red from this commit until 7c, because `e2e/tsconfig.json` includes `**/*.ts`. It isn't in the plan's accepted interim reds (the "tester's red commit → builder's green commit" clause doesn't fit: the green commit here is the tester's 7c, and typecheck isn't the suite under test). Orchestrator to log it as an accepted interim red or decide otherwise. If 7b is pushed before 7c, CI's `web` job fails on typecheck too.
  - [Certain] The spec also imports `./users` (the FR-5 table, written in 7c with guard.ts/reset.ts), so the reset email case can override one email. The red is still module-not-found; the first missing module reported is `./guard`.
  - [Likely] In 7c the child run's red→green depends on `fixtures.setup.ts` existing and calling the reset; until then `--project=fixtures` would say "No tests found" (exit 1, no guard message), so the message assertion is what keeps it honest.
- Next: verifier — confirm red for the expected reason

#### verifier · step 7b red check · 2026-12-02
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md; architecture.md; plan.md (S7 7b–7d, accepted interim reds, tester 7b handoff); spec.md (FR-5, Test strategy row 8); `web/e2e/fixtures/guard.spec.ts`; `playwright.config.ts`; `ci.yml`; commit `d7c21bd` (parent `d28c379`).
- Produced: nothing (read-only; entry written by the orchestrator).
  - **Scope:** `test:`, `guard.spec.ts` (+157) and plan.md (append-only). No source. AC-12 check prints nothing.
  - **Coverage:** every row-8 pure and reset case present; extras (unparsable URL, CI=false, 3 email variants, stub self-test) fine. Child run uses the `.invalid` host and `127.0.0.1:9` and needs "E2E guard refused", so it can't pass vacuously.
  - **Red:** `--project=guards` exit 1, `Cannot find module '…/web/e2e/fixtures/guard'`, then "No tests found". Correct reason.
  - **Loop:** lint 0 · `tsc -b` 0 · typecheck exit 1, only TS2307 for `./guard`, `./reset`, `./users` · `npm test` 14/14 · test:hooks 193/193 · tests/tools 102/102. test:db not run locally (no Postgres).
- State: FAIL (test design; the red itself is valid)
- Assumptions / open issues:
  - [Certain] **Blocking:** "refuses the dev host without CI" passes `ci: undefined`, but the header's interface says `ci` defaults to `process.env.CI`. An explicit `undefined` takes the default, so under GitHub Actions (`CI=true`) the guard would allow the dev host and the test would fail. Checked with `CI=true node -e …` → `"true"`.
  - [Likely] the child run inherits CI=true; provable only in 7c. [Uncertain] `run-scope.teardown.ts` (10c) also runs in the child and must stay network-free.
- Next: tester — fix the "without CI" case (see orchestrator decision below), then verifier re-checks red.

#### orchestrator · decisions on 7b · 2026-12-02
- Builder-retry rule applied to the tester: attempt 1 of 3.
- **Accepted interim red:** `npm run typecheck` (TS2307 for `./guard`, `./reset`, `./users` only) from 7b until 7c. 7b is not pushed alone; it goes up with 7c so CI's `web` job never runs on it.
- Fix direction for the tester: keep the `process.env.CI` default in the interface and make the "without CI" cases set the environment explicitly (delete `process.env.CI` / set it to `false`, restored after), plus pass `ci` explicitly in every other case — so each case means the same under local and CI runs.

#### tester · step 7b fix (attempt 1 of 3) · 2026-12-02
- Read: plan.md (verifier 7b red check, orchestrator decisions on 7b); `web/e2e/fixtures/guard.spec.ts`.
- Produced: `web/e2e/fixtures/guard.spec.ts` (now 22 tests) · commit: see `git log -1 -- web/e2e/fixtures/guard.spec.ts`.
  - Interface unchanged except that `ci` is now optional on `guard()` (still defaults to `process.env.CI`).
  - Every case that isn't about the default passes `ci` explicitly. Refused dev-host cases are now CI=`false`, `""` and `1`; email cases use `false`; allowed cases are 127.0.0.1 and localhost with `false`, 127.0.0.1 with `true`, and the dev host with `true`; reset cases use `true` (host) and `false` (email).
  - New "ci defaults to process.env.CI" group (3): `ci` omitted with `process.env.CI` deleted → refuses dev host; set to `false` → refuses; set to `true` → allows. `withProcessCI()` sets or deletes it and restores the runner's own value in `finally`.
  - Child `--project=fixtures` run now sets `CI=true` explicitly, so it behaves the same locally and in Actions. That's the stricter case (forbidOnly on), and the guard must still refuse the `.invalid` host.
  - **Red, CI unset** and **red, `CI=true`**: both exit 1 with only `Error: Cannot find module '…/web/e2e/fixtures/guard' imported from …/guard.spec.ts`, then `Error: No tests found`.
  - **Loop:** lint 0 · `tsc -b` 0 · `tsc -p e2e/tsconfig.json` exit 1, only TS2307 for `./guard`, `./reset`, `./users` (accepted interim red until 7c).
- State: done
- Assumptions / open issues: [Uncertain] the verifier's note stands: 10c's `run-scope.teardown.ts` also runs in the child and must stay network-free when the guard refuses.
- Next: verifier — re-check red under CI unset and `CI=true`

#### verifier · step 7b red re-check (after fix attempt 1) · 2026-12-02
- Read: `.claude/agents/sdlc-verifier.md`; plan.md (verifier 7b red check, orchestrator decisions, tester 7b fix); `web/e2e/fixtures/guard.spec.ts`; `git diff bd85065 bb2de57`.
- Produced: nothing (read-only; entry written by the orchestrator).
  - **Scope:** `test:`, `guard.spec.ts` (+62/−8) and plan.md (append-only). No source. AC-12 check prints nothing.
  - **Defect fixed:** no `ci: undefined` left; every case passes `ci` explicitly except 3 default cases (`CI` deleted → refuse, `false` → refuse, `true` → allow), which restore `process.env.CI` in `finally`. Child run sets `CI=true`. No case depends on the runner env.
  - **Coverage:** row 8 complete, 22 tests.
  - **Red:** `--project=guards` exit 1 with CI unset and with `CI=true`; only `Cannot find module '…/web/e2e/fixtures/guard'`, then "No tests found".
  - **Loop:** lint 0 · `tsc -b` 0 · typecheck exit 1, only TS2307 (accepted interim red until 7c) · `npm test` 14/14 · test:hooks 193/193 · tests/tools 102/102. test:db not run locally (no Postgres).
- State: PASS
- Assumptions / open issues: [Certain] changing `process.env.CI` in tests is safe only with `workers: 1`/`fullyParallel: false`; keep `guards` serial. [Certain] 7c's guard must read `process.env.CI` at call time. [Uncertain] 10c's `run-scope.teardown.ts` runs in the child and must stay network-free when the guard refuses.
- Next: tester — step 7c, separate commit from 7b. 7b stays unpushed until 7c.

#### orchestrator · session end · 2026-12-02 (session 3)
- Done: this session ran on Sankar's Mac (`npm ci` in `web/`; no Postgres, and by Sankar's decision nothing is installed outside the project folder, so DB checks are "not run locally" and run in GitHub Actions). Real staff names in DB checks and run.sh fixtures swapped for made-up ones (001bb51, owner-approved, logged under Deviations). S5 (ui.test.tsx bug reproductions), S6a–6c (ci.yml `changes`/`web`/`db`/`all-green`; draft PR #6; dispatch stub PR #7 merged by Sankar, Regression listed), S7a (`e2e` job on a throwaway local Supabase) and S7b (guard.spec.ts, 22 cases, red) done and verified.
- In progress: —
- Blocked / failing: accepted interim reds: `npm run typecheck` (TS2307 for `./guard`, `./reset`, `./users`) and `npm run test:e2e` until 7c; CI `all-green` red until 7d. Sankar chose to push 7b at session end, so PR #6's next run shows `web` red on typecheck by design (this replaces "7b not pushed alone").
- Next step: tester — step 7c (users.ts, guard.ts, reset.ts, fixtures.setup.ts, auth.setup.ts, helpers, sign-in/session specs), proved in CI. Carry the verifier's notes: guard reads `process.env.CI` at call time; keep `guards` serial; 10c's teardown must stay network-free in the child run.
- Decisions made (cross-cutting → flag for architecture.md): `changes` job gets `pull-requests: read` (Deviations; architect to fold into FR-9). Owner decisions: location contacts in migration `20261128000003` and the `LeadDetail.tsx` placeholder keep real names; Kumar and Vignesh landlord test users stay. Process: from 7a, roles ran as general-purpose agents given their `.claude/agents/sdlc-*.md` file. Possible later: bump actions from `@v4` (Node 20 deprecation warning).

#### tester · step 7c · 2026-12-02
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md; architecture.md; plan.md (S7 7c–7d, S8, 10c, session 3 log incl. verifier 7b notes); spec.md (FR-5, FR-6, API / interfaces, Test strategy rows 5 and 8, Characterization, Fixtures and hygiene, Flake controls); `web/e2e/fixtures/guard.spec.ts`, `playwright.config.ts`; read-only: `web/src/main.tsx`, `staff/auth/{SignIn,Authenticator,IdleTimeout,AuthContext}.tsx`, `shared/{supabase.ts,ui.tsx}`, `staff/Layout.tsx`, `staff/pages/Home.tsx`, `supabase/functions/admin/index.ts`, `supabase/seed.sql`, migrations `20261128000001`/`02`, `supabase/config.toml`, `.gitignore`.
- Produced: two `test:` commits.
  - `72c8748` (guard/reset, red→green on 7b): `fixtures/users.ts` (FR-5 table: E2E Super/Staff/Landlord/Invitee, `@example.test`; landlord → ECR), `fixtures/guard.ts` (exact-host allow; dev needs `ci === "true"`, default `process.env.CI` read at call time; no userinfo; `@example.test` only), `fixtures/reset.ts` (steps 1–5; guard first; supabase-js in Node; writes only on change), `fixtures.setup.ts` (guard → before snapshot → reset → after snapshot: sha256 of every non-fixture `staff_users` row and count, existing bootstrap entries unchanged in order, only the super fixture may be appended; then each fixture's reset state), `helpers/{env,service}.ts`.
  - `63162d1` (journeys): `auth.setup.ts`, `helpers/{otp,totp,clock,signin,auth-files}.ts`, `specs/sign-in.spec.ts` (3 tests), `specs/session.spec.ts` (2 tests).
- Proof (workspace): `--project=guards` 22/22 with CI unset and with `CI=true`; the child `--project=fixtures` run prints `Error: E2E guard refused: host abcdefghijklmnopqrst.supabase.co.invalid is not the local stack or dev`. lint 0 · `npm run typecheck` 0 (interim red cleared) · `tsc -b` 0 · `npm test` 14/14 · test:hooks 193/193 · tests/tools 102/102 · `npm run build` 0 · `--list` shows all 5 projects (31 tests). AC-12 check empty. Throwaway probes (scratchpad, not committed) against `vite preview` with dummy `VITE_*` and system Chrome: the sign-in selectors resolve and the `/otp` route intercepts (routed 1, seen 1, CORS preflight fine); `codeAtCounter` matches the RFC 6238 SHA1 vector (287082).
- State: done
- Assumptions / open issues:
  - [Certain] `.gitignore` already has `web/e2e/.auth/`. The `.auth/<role>.json` file is the storageState plus `secret`, `lastTotpCounter` and `lastTotpCode` (Playwright accepts the extra keys — probed), so the window rule holds across worker processes.
  - [Certain] Expected CI red: `auth.setup` fails with `MFA enrol refused for e2e-super@example.test: POST /auth/v1/factors returned <status> <GoTrue body>`. Other harness failures are reported distinctly: `Email code refused … /auth/v1/verify …` (generateLink/verify problem), `No authenticator set-up request … The page shows: …`, `Reset: <step> failed: …`, `Missing E2E_…`.
  - [Likely] `generateLink({ type: "magiclink" })`'s `email_otp` verifies with `verifyOtp({ type: "email" })` (plan risk 1); first proved in 7d's run, since 7c's run stops at enrolment after the verify.
  - [Likely] GoTrue refuses `nobody@example.test` with a 4xx whose message matches the app's `/not allowed|not found|signups/` ("Signups not allowed for otp"), giving the exact unknown-email text.
  - [Likely] the service role can update `settings`, `staff_users`, `staff_invites`, `staff_user_locations` through REST (Supabase default grants; the migrations revoke only from anon/authenticated).
  - [Uncertain] idle while open: `fastForward("61:00")` also fires supabase-js's refresh tick; harmless (fresh landlord session, signed out anyway). Each session.spec test signs in fresh because `signOut({ scope: "local" })` ends the session on the server, which would break saved sign-ins for S8.
  - [Certain] `E2E_RUN_ID` isn't used yet (no run-tagged data in 7c); S8/10c add it.
  - [Certain] guard.spec.ts unchanged.
- Next: orchestrator — push; verifier — check `72c8748` turns 7b green (both CI modes) and read the [CI] run: `guards` and `fixtures` pass, `auth.setup` fails only with the MFA enrol refusal (AC-2 red run, AC-1 `test:e2e` negative control).

#### orchestrator · session end · 2026-12-02 (session 3, part 2)
- Done: tester wrote 7c (72c8748 guard/reset/users/fixtures.setup; 63162d1 auth.setup, sign-in and session specs, helpers; 06142ef handoff). Locally: `--project=guards` 22/22 with CI unset and CI=true; typecheck green again (7b interim red cleared); lint, unit 14/14, hooks 193/193, tools 102/102, build all pass. Pushed to origin.
- In progress: 7c's CI red run. **No Actions run was created for 06142ef**: GitHub Actions had a major outage (githubstatus.com, 2026-12-02 ~17:00 UTC).
- Blocked / failing: waiting on GitHub. Verifier 7c checks (workspace red→green on 72c8748; CI red = MFA enrol refusal only) not yet run.
- Next step (orchestrator, first thing): check `gh api "repos/pulsebayai/pulsebay-command-centre/actions/runs?head_sha=06142ef…"`. If no CI run exists, re-run it **without a docs-only push** (a plan.md-only push would make the latest run skip the suites): `gh workflow run` doesn't apply to pull_request, so push an empty code-scope commit only if needed, or close/reopen draft PR #6 to retrigger. Then verifier — 7c.
- Decisions made: none. This log entry is committed locally and pushed together with the next code commit.

### 2026-12-03

#### verifier · step 7c red check [CI] · 2026-12-03
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md; architecture.md; plan.md (Files that change, AC-12, accepted interim reds, S7 7b–7d, tester 7c handoff, orchestrator session end session 3 part 2); commits 72c8748 (parent 1139d05), 63162d1, 06142ef, 4d66d3c; CI run 46930979660 (pull_request, PR #6, head 06142ef, latest ci.yml run on the branch).
- Produced: nothing (read-only) · commands run and their counts:
  - **Scope.** 72c8748 `test:` has 6 files, all under `web/e2e/` (fixtures.setup.ts, fixtures/{guard,reset,users}.ts, helpers/{env,service}.ts). 63162d1 `test:` has 8 files, all under `web/e2e/` (auth.setup.ts, helpers/{auth-files,clock,otp,signin,totp}.ts, specs/{sign-in,session}.spec.ts). All are test paths listed in Files that change; no source or config. `guard.spec.ts` diff 72c8748^..HEAD is empty. 06142ef and 4d66d3c touch plan.md only. `supabase/config.toml` is unchanged. The AC-12 check prints nothing.
  - **Workspace (7b red→green).** `--project=guards` 22/22, exit 0, with CI unset and with CI=true. lint 0 · `tsc -b` 0 · typecheck 0 (7b interim red cleared) · `npm test` 14/14 · hooks 91/91 + tools 102/102 (= test:hooks 193) · build 0 · `--list` exit 0, 31 tests in 5 files (guards 22, fixtures 1, auth 3, e2e 5). test:db not run locally (no Postgres; CI `db` job green).
  - **CI 46930979660.** changes/web/db success. e2e "E2E tests" exit 1: guards 22/22 and fixtures 1/1 pass (reset plus before/after hash). `auth.setup` fails for super, staff and landlord, each with `POST /auth/v1/factors returned 422 {"code":"mfa_totp_enroll_not_enabled","message":"MFA enroll is disabled for TOTP"}` and nothing else. "3 failed, 5 did not run, 23 passed": sign-in (3) and session (2) did not run (dependency). all-green: "e2e is failure; expected success (code=true)", exit 1. No key strings in the log.
- State: PASS. Run 46930979660 is AC-2's red run (failed `e2e`, failed `all-green`) and AC-1's negative control for `test:e2e` (exit 1).
- Assumptions / open issues: [Certain] the red is the expected TOTP enrolment refusal on the unchanged local stack, and no harness error (selector, generateLink/verifyOtp, key names, reset) appears before it. [Certain] the email-code step got through in CI for all 3 roles, because enrolment is reached only after the sign-in verify. [Likely] `generateLink` plus `verifyOtp({ type: "email" })` works (plan risk 1); fully proved only in 7d's run. [Uncertain] the OTP hit-counter asserts and the unknown-email GoTrue message are first exercised in 7d.
- Next: builder — step 7d: make the FR-5 `supabase/config.toml` additions exactly as listed, with the header line and `[db] major_version = 17`. Change no test path. Proof [CI]: guards, fixtures, auth and e2e projects pass, including the OTP hit-counter asserts and the before/after hash.

#### builder · step 7d · 2026-12-03
- Read: `.claude/agents/sdlc-builder.md`; CLAUDE.md; architecture.md; plan.md (S7 7d, Deviations from plan, verifier 7c red check [CI] handoff); spec.md (FR-5 `supabase/config.toml` additions, owner decision 3); `supabase/config.toml`.
- Produced: `supabase/config.toml` only (commit below, `build:`). Added the header line "Local stack only — never `supabase config push`.", `[db] major_version = 17`, `[auth] site_url = "http://127.0.0.1:4173"`, `additional_redirect_urls = []`, `enable_signup = false`, `[auth.email] otp_length = 6`, `otp_expiry = 600`, `max_frequency = "1s"`, `enable_confirmations = false`, `[auth.mfa.totp] enroll_enabled = true`, `verify_enabled = true`, `[auth.rate_limit] token_verifications = 300`, `sign_in_sign_ups = 300`. Existing comments, `project_id` and `[functions.admin] verify_jwt = true` unchanged. No test path touched.
- Local proof: lint 0 · `npx tsc -b` 0 · `npm test` 0 · build 0 · `node --test tests/hooks/*.test.mjs tests/tools/*.test.mjs` 193/193.
- State: done (local); [CI] proof pending the orchestrator's push · fix attempts used: 0
- Assumptions / open issues: [Certain] every key is the spec's exact list; no other setting added. [Likely] CLI 3.5.0 merges these over its built-in defaults, so unlisted auth settings keep their defaults (all keys are standard CLI config names). [Uncertain] whether `enable_signup = false` interacts with `generateLink({ type: "magiclink" })` for existing fixture users; expected fine because those users exist before the link is made. First seen in 7d's CI run.
- Next: verifier — full step check, including the [CI] run: guards, fixtures, auth and e2e projects pass (OTP hit-counter asserts, before/after hash), all-green green.

#### tester · step 7d harness fix (attempt 1) · 2026-12-03
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md; plan.md (tester 7c, verifier 7c, builder 7d handoffs); spec.md FR-5 (idle while open); `web/e2e/helpers/clock.ts`; playwright-core `coreBundle.js` time-string parser; CI run 47075394765 failure (`session.spec.ts:20 › idle while open: 61 minutes without activity signs out` → `Error: clock.fastForward: Invalid time 61:00`).
- Produced: `15a6f46` (`test:`), `web/e2e/helpers/clock.ts` only: `goIdle` now calls `page.clock.fastForward("01:01:00")` (hh:mm:ss, exactly 3660 s = 61 min), with a one-line comment on why. Test, assertion and elapsed time unchanged. `makeCodeStale`'s `"11:00"` is valid mm:ss (660 s = 11 min) and is unchanged. A grep of `web/e2e` for `fastForward`/`runFor`/`setSystemTime`/`"N:NN"` strings finds no others. Local: lint 0 · `npx tsc -b` 0 · `--project=guards` 22/22.
- State: done (local); [CI] proof pending the orchestrator's push
- Assumptions / open issues:
  - [Certain] Playwright's parser rejects any colon field >= 60 and accepts at most `hh:mm:ss`, so `"01:01:00"` is the exact equivalent of the intended 61 minutes.
  - [Certain] spec.md FR-5 ("while open: `page.clock.install()` before `goto`, then `fastForward("61:00")`") has the same typo. Flag for the architect at Stage 5: correct it to `fastForward("01:01:00")`. spec.md not edited by the tester.
  - [Likely] with the clock string fixed, the idle test reaches the sign-out assertion; the [Uncertain] note in tester 7c (supabase-js refresh tick firing on fast-forward) still applies and is expected harmless.
  - [Certain] no builder fix attempt was used; this was a harness bug in a test path.
- Next: orchestrator — push; verifier — re-check 7d's [CI] run: guards, fixtures, auth and e2e projects all pass (31/31), including `session.spec.ts:20`, and all-green green.

#### verifier · step 7d green check [CI] · 2026-12-03
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md; architecture.md; plan.md (S7 7c–7e, Files that change, AC-12, accepted interim reds, verifier 7c, builder 7d, tester 7d harness fix handoffs); spec.md FR-5 (`config.toml` additions, idle while open); commits a2b3d95, 15a6f46, 27d60f9 (7c base 63162d1); `web/e2e/helpers/{clock,otp,signin}.ts`, `web/e2e/specs/sign-in.spec.ts`, `web/e2e/fixtures.setup.ts`, `web/e2e/playwright.config.ts`; CI runs 47076271489 (pull_request, head 27d60f9, latest ci.yml on the branch) and 47075394765 (head a2b3d95).
- Produced: nothing (read-only). Commands: `git show --stat` ×3; `git diff --stat 63162d1 HEAD -- web/e2e` (clock.ts only); AC-12 check (empty); `gh run list/view --json jobs/--log/--log-failed`. CI: changes/web/db/e2e/all-green success; e2e 31/31 (guards 22, fixtures 1, auth 3, e2e 5), retries 0, no flaky; db 191 ok + migrations-twice line; no key strings in the log (masked; only the script's variable names appear). Local `web/`: lint 0 · `npx tsc -b` 0 · `npm test` 14/14 · build 0; `node --test tests/hooks/*.test.mjs tests/tools/*.test.mjs` 193/193.
- State: PASS
- Assumptions / open issues:
  - [Certain] a2b3d95 adds exactly the FR-5 `config.toml` list (header line, `[db] major_version = 17`) and touches no test path. 15a6f46 is an equivalent time string (61:00 → 01:01:00 = 3660 s) with no weakened assertion. 7c's `auth.setup.ts`, `sign-in.spec.ts` and `session.spec.ts` are unchanged since 63162d1.
  - [Certain] Run 47075394765's only failure (`session.spec.ts:20`, `clock.fastForward: Invalid time 61:00`) was a bug in a test helper. Builder fix attempts used: 0.
  - [Certain] The OTP hit-counter asserts (`signin.ts:56-57`) and the fixtures before/after hash ran and passed. `generateLink` + `verifyOtp({ type: "email" })` works (plan risk 1 closed).
  - [Certain] 7e's day-6 checkpoint is moot: 7d went green on build day 2 (S1 started 2026-12-02).
  - [Likely] spec.md FR-5 still says `fastForward("61:00")`; architect to correct it at Stage 5 (the tester flagged this).
  - [Uncertain] `session.spec.ts:11` (idle on load) took 28.2 s against under 1 s for the other e2e tests. It passed, but may be waiting on a timeout; watch it in S8 runs.
  - `tests/run.sh` was not run locally (no Postgres; nothing installed). The CI db job is the evidence.
- Next: tester — step 8 (write the failing tests first, as the plan says).

#### orchestrator · steps 7d–7e · 2026-12-03
- Ticked 7d (verifier PASS, run 47076271489) and 7e (checkpoint not triggered: 7d green on build day 2; AC-8 stays in 00a; no question to Sankar).
- Flag for Stage 5: architect corrects spec.md FR-5 `fastForward("61:00")` → `"01:01:00"`.
- This entry is committed locally and pushed with step 8's first code commit (no docs-only push).

#### tester · step 8 · 2026-12-03
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md; architecture.md; plan.md (S7–S8, S12 run B, Risks, session log incl. verifier 7d note on `session.spec.ts:11`); spec.md (FR-5, FR-6, Characterization, Fixtures and hygiene, Flake controls, Bug reproductions); `web/e2e/**` harness; read-only: `web/src/main.tsx`, `staff/{Layout,pages/Team,pages/Home,auth/Reverify,auth/IdleTimeout,auth/AuthContext}.tsx`, `staff/settings/{SettingsPage,Tariffs,data}.tsx`, `staff/leads/{LeadsPage,LeadForm,LeadDetail,data}.tsx`, `shared/{ui,format,supabase}.ts(x)`, `29343fa:web/src/shared/ui.tsx`, commit `58ef958`; migrations `20261128000001`/`03`/`04`/`05`/`06` (RLS, grants, `invite_staff`, `update_staff`, `set_staff_status`, `set_tariff`, `cancel_scheduled_tariff`, `create_lead`, `find_duplicate_leads`, `close_lead_lost`, ref_items seed).
- Produced: `e2f77c3` (`test:`). `specs/team.spec.ts` 6 tests (steps 1, 2, 3, 4, 5a, 5b), `specs/prices.spec.ts` 2, `specs/leads.spec.ts` 6, `specs/landlord.spec.ts` 4 (18 new; the `e2f77c3` commit body says "7 tests" for team.spec, which is a typo for 6; `--list` now 49 tests in 9 files: guards 22, fixtures 1, auth 3, e2e 23). New helpers only: `helpers/run-tag.ts`, `rest.ts`, `page-format.ts`, `signin-email.ts`. No existing test or helper changed.
- Local proof: lint 0 · `npx tsc -b` 0 · `tsc -p e2e/tsconfig.json` 0 · `--list` 49 · `--project=guards` 22/22. No `waitForTimeout`, `.only`, `skip` or `fixme`. The real run is [CI].
- State: done (local); [CI] proof pending the orchestrator's push
- Assumptions / open issues:
  - [Certain] Characterization, so these can't fail first on this branch. Non-vacuity is run B: on `29343fa`'s `ui.tsx`, step 1 fails at `body.style.overflow` (`"hidden"`, not `""`) and step 3 fails because the Role label click presses "Pulsebay staff". Why step 1 is red there: the MFA verify fires `onAuthStateChange`, StaffGate re-renders, and the inline `onClose` re-runs the old Invite sheet effect while "Confirm it's you" is open, so it captures `"hidden"` as its saved overflow.
  - [Certain] Clock only in team step 1 and prices (`installClock` before `goto`, `makeCodeStale` before the action). Steps 2 and 4 use a fresh sign-in with no clock, because a saved sign-in older than 9 minutes would prompt and make them non-deterministic. Nothing signs out, so `e2e/.auth` stays valid.
  - [Certain] Run tag: `E2E_RUN_ID` (or `GITHUB_RUN_ID`, or `local-<epoch>`) gives company "E2E Test Co <id>", mobile `+91 98<last 8>` and email `lead-<id>@example.test`. The landlord lead is "E2E Test Co <id> landlord", with no mobile or email, and is closed Lost in `afterAll`, so it never trips leads.spec's duplicate check. **For 10c:** treat a lead as run-tagged when `company = 'E2E Test Co <id>'` or it starts with `'E2E Test Co <id> '`. The invitee (`@example.test`) is the only invite row created; step 3 types `e2e-option-row@example.test` and cancels.
  - [Likely] PostgREST answers the staff token's DELETE/PATCH on `lead_activities` with 403 and code `42501`, since migration 4 revokes all but select from `authenticated`. If CI shows another refusal status, it goes back to me; I won't loosen it to `>= 400` without Sankar's OK.
  - [Likely] Playwright `fill` on the date inputs (`Next follow-up`, `Starts on`) triggers React's `onChange`, because Playwright sets the value from its own isolated world. First proved in CI.
  - [Likely] `session.spec.ts:11`'s 28 s (verifier 7d) is the TOTP window wait. It was the first e2e test after `auth.setup` and reused staff's 30-s window, so `nextTotp` waited for the next window; no timeout was involved. From now on, landlord/leads/prices run first (files run alphabetically), so it should drop. Tests with two code entries (team 1, prices) may each wait up to 30 s once, which is within the 60 s test timeout.
  - [Uncertain] The scroll check sets the viewport to 1280×300 after both sheets close, and asserts the page is taller than the viewport before the wheel, so it can't pass vacuously. It assumes the Team page on the local stack (4 people) is taller than 300 px.
  - [Uncertain] `browser.newContext({ baseURL })` for the invitee in step 4 gets no other `use` options (default 1280×720 viewport); nothing in that check depends on the size.
- Next: orchestrator — push; verifier — [CI] `e2e` project green (23 tests), no flaky, and check exact strings and the HTTP-200-first rule; then S9.

#### tester · step 8 fix (attempt 1) · 2026-12-03
- Read: `.claude/agents/sdlc-tester.md`; plan.md (tester step 8 handoff); CI run 47079945741 failure (`leads.spec.ts:81`, `locator.selectOption` timeout on `getByLabel('Where did it come from?', { exact: true })`); `web/src/shared/ui.tsx` (`Field`, `Select`, `Pills`, `Sheet`, toasts); `web/src/staff/leads/{LeadForm,LeadDetail,LeadsPage,data}.tsx`; migrations `20261128000003` (lead sources, lost reasons) and `20261128000004` (`find_duplicate_leads`, `create_lead`); all four step 8 specs and helpers.
- Produced: `e81968c` (`test:`). New `web/e2e/helpers/field.ts` with `selectName(label)` (exact label text at the start, then a space or the end). `specs/leads.spec.ts`: the source and lost-reason drop-downs are now `getByRole("combobox", { name: selectName(...) })`, and each choice is also asserted (`toHaveValue("website")`; checked option "Plans changed or not looking now"). No assertion loosened. Local: lint 0 · `npx tsc -b` 0 · `tsc -p e2e/tsconfig.json` 0 · `--list` 49 tests in 9 files · `--project=guards` 22/22.
- State: done (local); [CI] proof pending the orchestrator's push
- Assumptions / open issues:
  - [Certain] Orchestrator diagnosis confirmed: `Field` wraps a single `<select>` in its `<label>`, so its name is "<label> <chosen option>" (accname embedded-control rule). Not an app defect. Builder fix attempts used: 0 (harness bug in a test path).
  - [Certain] Scan: these were the only two `<select>`s targeted by an exact label. prices "Applies to" already uses `/^Applies to/`; team and landlord target no select; the owner select in New lead is not touched.
  - [Likely] The 4 leads tests that did not run match the source: toast strings ("Lead added", "Logged", "Lead closed as lost"), the duplicate list item text, `KIND_LABEL`/`OUTCOME_LABEL`, the "Lost: <label>" line, and "Website"/`plans_changed` having no needed detail. `find_duplicate_leads` matches company exactly, so earlier runs' leads don't block the first test.
  - [Likely] (unchanged from step 8) the staff-token DELETE/PATCH on `lead_activities` answers 403 with `42501`; first exercised in this run.
- Next: orchestrator — push; verifier — [CI] `e2e` project green (23 tests), no flaky.

#### tester · step 8 fix (attempt 2) · 2026-12-03
- Read: `.claude/agents/sdlc-tester.md`; plan.md (tester step 8 and fix attempt 1 handoffs); CI run 47081417505 failure (`leads.spec.ts:190 › the lead is then marked Lost`, strict mode violation: `getByText('Lost: Plans changed or not looking now', exact)` resolved to 2 elements); `web/src/staff/leads/LeadDetail.tsx` (Lost card, `LostReason`, `Timeline`, `LostSheet`); `web/src/shared/ui.tsx` (`Card` is a `<section>`); migration `20261128000004` (`close_lead_lost`, `lead_note`); all four step 8 specs.
- Produced: `d81581a` (`test:`), `web/e2e/specs/leads.spec.ts` only. The single page-wide check is replaced by two scoped ones: the Lost status card (the `main` section holding the Reopen button, count 1) shows "Lost: Plans changed or not looking now", and the History card has exactly one list item with that note, labelled "Update". Adds an assertion; nothing loosened, no `.first()`. Local: lint 0 · `npx tsc -b` 0 · `tsc -p e2e/tsconfig.json` 0 · `--list` 49 tests in 9 files · `--project=guards` 22/22.
- State: done (local); [CI] proof pending the orchestrator's push
- Assumptions / open issues:
  - [Certain] Both matches are current behaviour: `LeadDetail.tsx` renders `<p><b>Lost:</b> <LostReason/></p>` in the status card, and `close_lead_lost` calls `lead_note(..., 'Lost: ' || label ...)`, an `update` activity shown in the timeline. Not an app defect. Builder fix attempts used: 0.
  - [Certain] Scan of leads, team, prices and landlord specs: the other `getByText` calls are toasts, run-tagged values, or scoped to a row, card or dialog; none can repeat as data accumulates within a run (each CI run has a fresh stack).
  - [Likely] `leads.spec.ts:120` `getByText("New").first()` (from step 8) is a blind `.first()`; it passed, and "New" also appears in the stage track. Not changed here; a scoped locator (the stage track's current step) could replace it in a later tidy-up if Sankar wants.
- Next: orchestrator — push; verifier — [CI] `e2e` project green (23 tests), no flaky.

#### tester · step 8 tighten (owner-approved) · 2026-12-03
- Read: `.claude/agents/sdlc-tester.md`; plan.md (tester step 8 fix attempt 2 handoff); `web/src/staff/leads/{LeadDetail,data,LeadForm,LeadsPage}.tsx` (header badge, `StageTrack`, `STAGE_LABEL`); `web/src/shared/ui.tsx` (`Badge`); `web/src/staff/Layout.tsx` (`main`); `web/e2e/specs/leads.spec.ts`.
- Produced: `90420af` (`test:`), `web/e2e/specs/leads.spec.ts` only. Sankar approved this change in chat on 2026-12-03. The blind `getByText("New").first()` is replaced by two scoped checks: (1) the header row (the h1 "E2E Lead Contact" and its row) holds exactly one "New", which is the stage badge; (2) the stage track (the one list holding "Won / Lost") lists exactly "New", "Requirement understood", "Proposal sent", "In discussion", "Won / Lost" in that order and has 0 `svg` check icons. Stricter: it fails if the stage is anything other than New. Local: lint 0 · `npx tsc -b` 0 · `tsc -p e2e/tsconfig.json` 0 · `--list` 49 tests in 9 files · `--project=guards` 22/22.
- State: done (local); [CI] proof pending the orchestrator's push
- Assumptions / open issues:
  - [Certain] UX gap for the designer: `StageTrack` shows the current step by colour only (`bg-ink text-white`), with no `aria-current`, text or icon. A step that comes later looks the same apart from colour (a white background with a border). That conflicts with the "no colour-only meaning" rule. The header badge does show the stage as text, so sighted users get the meaning, but the track itself does not. The check icons are lucide SVGs, which are normally `aria-hidden`, so done steps aren't announced to screen readers either. Suggested fix, out of 00's scope: `aria-current="step"` on the current `<li>` plus visually hidden "done" text. If the app adds that, this test can move to `getByRole("listitem", { current: "step" })` through a proposal.
  - [Certain] The no-icon check uses the code as it is today: `done && !current` draws `Check`. With stage `new`, idx is 0, so no step is done; for any later stage, "New" gets a check. For won or lost, `closed` makes every step done except the current one, so checks appear there too.
  - [Likely] `locator("xpath=../..")` from the h1 is the header row `div` (h1 → `div.flex-1` → the row with the `Badge`). This depends on the DOM layout, not on styling. If LeadDetail's header is restructured, the check fails loudly (count 0) and never passes by accident.
- Next: orchestrator — push; verifier — [CI] `e2e` project green (23 tests), no flaky.

#### verifier · step 8 green check [CI] · 2026-12-03
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md; architecture.md (test paths, regulated data); plan.md (Files that change, AC-12 command, S8, session log: tester step 8, fix attempts 1 and 2, owner-approved tighten); spec.md (FR-6, Characterization, Fixtures and hygiene, Flake controls); commits `e2f77c3`, `ea6a2e3`, `e81968c`, `0b08bd6`, `d81581a`, `b960f0d`, `90420af`, `dc9a6c6`; the four step-8 specs and five new helpers, plus `helpers/totp.ts`, `fixtures/users.ts` and `e2e/playwright.config.ts` (read only); CI runs 47083672716, 47082727828, 47081417505 and 47079945741 (jobs, full logs, the results-e2e/db/web artifacts).
- Produced: nothing (read-only). Commands and counts:
  - Scope: 9 new test-path files and plan.md (append-only); AC-12 check empty.
  - Run 47083672716 (`dc9a6c6`): all 5 jobs success; e2e 49/49 (guards 22, fixtures 1, auth 3, e2e 23), retries 0, flaky 0.
  - Run 47082727828 (`b960f0d`): identical results, so no test differs across the two runs.
  - Key scan of both logs and artifacts: 0 hits.
  - Local: lint 0 diagnostics over 58 files · `npx tsc -b` 0 · e2e tsc 0 · `npm test` 14/14 · build 0 · hooks+tools 193/193 · `--list` 49 in 9 files · guards 22/22.
- State: PASS
- Assumptions / open issues:
  - [Certain] The two reds (47079945741 `leads.spec.ts:81` selectOption timeout; 47081417505 `leads.spec.ts:190` strict mode, 2 elements) were test-locator bugs. Builder fix attempts used: 0. No fix weakened an assertion.
  - [Certain] `session.spec.ts:11` now takes 0.9–1.0 s (was 28.2 s), which fits the tester's explanation.
  - [Certain] Characterization specs can't go red on this branch. Non-vacuity for team steps 1 and 3 waits on run B (S12). prices, leads and landlord have no red run, an accepted gap.
  - [Likely] The prefix-regex label locators and the `toContainText` history-row checks in prices.spec are acceptable under the exact-strings rule. Left for the reviewer. Also for the reviewer: `landlord.spec.ts:64` builds `new RegExp(company)` unescaped (safe today: letters, digits, spaces).
  - [Uncertain] Timing margin: tests that enter two codes are close to the 60 s test timeout (prices 36.6 s / 30.0 s; team step 1 31.0 s; steps 2 and 4 about 29.6 s). Each code may wait up to about 30 s for a new TOTP window. Watch durations in the S12 runs; nothing has been flaky so far.
  - [Uncertain] `playwright-report/index.html` (embedded data) not decoded in the key scan. The logs, JUnit and `results.json` were clean.
  - `tests/run.sh` was not run locally (no Postgres, nothing installed). The CI db job is the evidence.
- Next: verifier — step 9 red check (`npm run test:smoke` → "No tests found", log exit code); then tester — step 9.

#### orchestrator · step 8 · 2026-12-03
- Ticked 8 (verifier PASS, runs 47082727828 and 47083672716).
- Owner decision (Sankar, chat, 2026-12-03): tighten `leads.spec.ts` "New" `.first()` now (done in 90420af).
- Flag for after 00 (designer → new roadmap item on main, not 00's scope): the lead page `StageTrack` (`web/src/staff/leads/LeadDetail.tsx`) marks the current step by colour only — breaks architecture.md "no colour-only meaning". Suggested fix: `aria-current="step"` on the current item plus visually hidden "done" text on finished steps; the test could then use `getByRole("listitem", { current: "step" })` via an owner-approved test change.

#### verifier · step 9 red check · 2026-12-03
- Read: `.claude/agents/sdlc-verifier.md`; plan.md (S9, the loop settings, Accepted interim reds); `web/package.json`; `web/e2e/playwright.config.ts`; HEAD 3e7a16f, clean tree.
- Produced: nothing (read-only) · `web/e2e/smoke/smoke.spec.ts` absent; `web/e2e/smoke/` doesn't exist; no tracked smoke file · from `web/` (Node v26.13.1), `VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=dummy E2E_CHROME_PATH=/usr/bin/google-chrome E2E_TARGET=smoke npm run test:smoke` → `Error: No tests found`, **exit 1** · same with no env vars → exit 1 · `test:smoke` = `playwright test -c e2e/playwright.config.ts --project=smoke`; the `smoke` project matches `e2e/smoke/*.spec.ts`, no dependencies, Chromium.
- State: PASS — AC-1's negative control for `test:smoke` (exit 1).
- Assumptions / open issues: [Certain] no network call and no browser needed: Playwright stops at "No tests found" before `webServer` or Chromium start. [Likely] workspace Node is v26.13.1 (3b recorded 22.23.5); the green check should state the Node version used.
- Next: tester — step 9: write `web/e2e/smoke/smoke.spec.ts` per FR-8, in a `test:` commit that touches only that file.

#### tester · step 9 · 2026-12-03
- Read: CLAUDE.md; `.claude/agents/sdlc-tester.md`; plan.md (S9, loop settings, verifier step 9 red check); spec.md (FR-8, Test strategy row 7, "Which tests run where", Risks "No CSP", Out of scope); `web/e2e/playwright.config.ts`; `web/e2e/helpers/env.ts`; `web/vercel.json`; `web/index.html`; `web/src/main.tsx`, `staff/auth/SignIn.tsx`, `portal/Portal.tsx`, `shared/supabase.ts`, `shared/EnvBanner.tsx` (read-only); `.github/workflows/ci.yml` (e2e env).
- Produced: `web/e2e/smoke/smoke.spec.ts` · 929ecca (`test:`, that file only). 6 tests: FR-8 1 (`/` 200 + `<div id="root"></div>`), 2 ("Sign in" heading, "Email me a code" button), 3 (no console/page errors on `/` and `/leads`, two tests), 4 (`/portal` "Welcome to Pulsebay", skipped only when `E2E_TARGET=prod`), and the permanent self-test (in-page `fetch(POST)` to `<origin>/rest/v1/rpc/smoke_write_listener_self_test`, `page.route(...).fulfill(204)`; listener must record exactly `POST <url>`). The write listener is an auto fixture on the browser context: any POST/PUT/PATCH/DELETE to the Supabase origin fails the test at teardown. Self-contained (imports nothing from helpers/ or fixtures/; no service key, no `request` fixture).
- Workspace proof (Node v26.13.1; Chrome via `E2E_CHROME_PATH=/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`, as `/usr/bin/google-chrome` doesn't exist on this Mac; `npm run build` first with `VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=dummy`): `E2E_TARGET=smoke npm run test:smoke` → 6 passed, exit 0 · `E2E_TARGET=prod` → 5 passed, 1 skipped · `npm run lint` exit 0 · `npx tsc -b` exit 0 · `npm run typecheck` exit 0 · `--list` → "Total: 55 tests in 10 files", exit 0 · `--project=guards` → 22 passed.
- Negative controls (throwaway copies in `e2e/smoke/`, deleted, not committed): listener method set emptied → self-test fails (`expect.poll` Expected 1, Received 0); drain removed → teardown fails "smoke is read-only: no POST/PUT/PATCH/DELETE to http://127.0.0.1:54321".
- State: done
- Assumptions / open issues: [Certain] No header or CSP assertion anywhere: FR-8 has none, spec Risks says "No CSP, so smoke checks no headers in 00a", and the `vercel.json` header check (`E2E_EXPECT_VERCEL_HEADERS`) is 00b. vite preview doesn't serve the `vercel.json` headers, so they could only be proven on a Vercel URL anyway. [Certain] Origin comparison includes the port, so the local stack (127.0.0.1:54321) is distinct from preview (127.0.0.1:4173). [Likely] In CI the smoke project gets `E2E_SUPABASE_URL` from the `test:e2e` step env (ci.yml line 269), the same `api_url` the build used; the spec throws a clear error if neither `E2E_SUPABASE_URL` nor `VITE_SUPABASE_URL` is set (00b's prod-smoke target must set one). [Uncertain] The listener watches the env-configured origin, not the URL baked into the build; a build pointed elsewhere would make it vacuous. A bundle-content check was tried and dropped (the client lives in a split chunk; brittle). Not in FR-8; raise with the architect for 00b if wanted. [Uncertain] An attempted console-error control (build with empty anon key) crashed the app before render, so tests failed on visibility rather than on the error list; test 3's error collection isn't independently proven red.
- Next: verifier — green check: `npm run test:smoke` in the workspace (loop settings) and the `smoke` project in [CI]; S9 has no builder step (the red was the missing file, 9f7ec09).

#### verifier · step 9 green check · 2026-12-03
- Read: `.claude/agents/sdlc-verifier.md`; plan.md (S9, loop settings, Accepted interim reds, verifier step 9 red check, tester step 9); spec.md (FR-8, Test strategy row 7, "Which tests run where" smoke row, Risks "No CSP", Out of scope); `web/e2e/smoke/smoke.spec.ts`; `web/index.html`, `web/src/staff/auth/SignIn.tsx`, `web/src/portal/Portal.tsx` (strings); commits 929ecca and 9d937b7; CI run 47086407108 (head 9d937b7) and its artifacts.
- Produced: nothing (read-only) · scope: 929ecca = `web/e2e/smoke/smoke.spec.ts` only, 9d937b7 = plan.md only · workspace (Node v26.13.1): build with dummy `VITE_*` exit 0; `E2E_TARGET=smoke npm run test:smoke` (Chrome from /Applications) 6 passed; `E2E_TARGET=prod` 5 passed, 1 skipped (`/portal`); lint 0; `tsc -b` 0; typecheck 0; `npm test` 14/14; hooks+tools 193/193; `--list` 55 tests in 10 files (6 smoke) · CI 47086407108: changes/web/e2e/db/all-green success; e2e 55 passed (guards 22, fixtures 1, auth 3, e2e 23, smoke 6), 0 skipped, 0 flaky, 0 retries; no key strings in artifacts (embedded report zip decoded) or the log.
- State: PASS
- Assumptions / open issues: [Certain] read-only spec; port-aware origin listener; `page.route(...).fulfill(204)` self-test; only skip is `/portal` on `E2E_TARGET=prod`; FR-8 and spec Risks exclude header/CSP checks in 00a. [Likely] no `ci-summary` artifact yet (10a/10b add it). [Uncertain] the listener watches the env-configured origin, not the URL baked into the build; the console-error collection has no independent red control. Neither is required by FR-8 — for the architect to consider in 00b's prod-smoke target (flag).
- Next: tester — step 10a.

#### tester · step 10a · 2026-12-03
- Read: CLAUDE.md, `.claude/agents/sdlc-tester.md`; plan.md (S10 "Summary rules fixed here", 10a, 10b, Accepted interim reds, B2 resolution, verifier step 9 green check); spec.md (FR-11, Test strategy row 2, timeouts); `tests/tools/db-junit.test.mjs` (conventions); `web/package.json` `test:hooks` glob (`../tests/{hooks,tools}/*.test.mjs`, so the new file is picked up); artifact shapes from run 47086407108 (`results-web` unit + hooks JUnit, `results-db` JUnit, `results-e2e` `results.json`), downloaded to the scratchpad only.
- Produced: `tests/tools/regression-summary.test.mjs` (19 cases) and `tests/tools/fixtures/summary/` (`unit.xml` Vitest shape, `hooks.xml` node:test nested shape with a `failure` attribute + child, `db.xml` db-junit shape, `many-failures.xml` 25 failures, `results.json` Playwright JSON with the 5 projects, nested describes, 1 flaky (failed then passed on retry), 2 unexpected, 2 skipped, `stats` consistent; `not-json.json` truncated JSON) · commit 75d1e51.
- Red: `cd web && npm run test:hooks` → exit 1, 212 tests, 193 pass, 19 fail; all 19 with "Cannot find module '…/scripts/regression-summary.mjs' (scripts/regression-summary.mjs is missing)". `npm run lint` 0, `npm run typecheck` 0. A throwaway implementation in the scratchpad (not committed) passed 19/19, so the cases are satisfiable.
- State: done
- Assumptions / open issues: [Certain] Table read as markdown pipe rows: a suite row has exactly 5 cells (Suite | Passed | Failed | Skipped | Flaky), a job row exactly 2 (name | result); surrounding backticks or `**` on the first cell are tolerated. So the Flaky cell must start with the count (names may follow elsewhere), and the "missing — counted as failed" row may have any cell count but its first cell is the suite name. [Certain] Every case strips `GITHUB_*` from the child env (the CI runner sets `GITHUB_STEP_SUMMARY`), then sets fake `GITHUB_SHA`/`SERVER_URL`/`REPOSITORY`/`RUN_ID` where needed. [Likely] Design reading I fixed in the test: a flaky test counts in Flaky, not in Passed (Playwright's `stats.expected` excludes flaky too; "a flaky pass is never reported as plain green"); `expected`→Passed, `unexpected`→Failed, `skipped`→Skipped per `tests[].projectName`. JUnit: a `<testcase>` with a `<failure>` or `<error>` child is failed, with `<skipped>` is skipped. The IST date is asserted as `YYYY-MM-DD` plus the text "IST". [Likely] The failed-names cap is checked as exactly 20 of 25 distinct names present, while the unit row still counts 25 failed. [Uncertain] Unreadable Playwright JSON is only asserted to exit 0 and write `--out`; FR-11 doesn't say how it's reported. A missing `--playwright-json` only asserts the "missing — counted as failed" text, not the row name, since FR-11 names no suite for it. The script must create no `--out` parent directory in these tests (the temp dir exists); 10b's CI job writes `summary/summary.md`, so the builder needs `mkdir -p` or the script must create it.
- Next: verifier — confirm red for the expected reason (`npm run test:hooks`: 193 pass, 19 fail on the missing script).

#### verifier · step 10a red check · 2026-12-03
- Read: `.claude/agents/sdlc-verifier.md`, CLAUDE.md, architecture.md; plan.md (Files that change, AC-12, Accepted interim reds, S10 rules, 10a, 10b, tester 10a handoff); spec.md FR-11 and Test strategy row 2; commits 75d1e51, 55b5e83; `tests/tools/regression-summary.test.mjs` and the six fixtures.
- Produced: nothing (read-only) · scope: 75d1e51 = the test file + 6 fixtures in `tests/tools/fixtures/summary/`; 55b5e83 = plan.md only; AC-12 empty · fixture scan: no emails, keys, JWTs, PAN/Aadhaar patterns, real names or local paths · `scripts/regression-summary.mjs` absent · `cd web && npm run test:hooks` exit 1: 212 tests, 193 pass, 19 fail — all 19 in `regression-summary.test.mjs`, each "Cannot find module '…/scripts/regression-summary.mjs'" · lint 0, typecheck 0, tree clean.
- State: PASS
- Assumptions / open issues:
  - [Certain] every Test strategy row 2 item and S10 rule has a test; tests strip `GITHUB_*` from the child env; nothing contradicts FR-11.
  - [Likely] builder must follow: (a) suite rows exactly 5 pipe cells, numbers first, header exactly `Suite | Passed | Failed | Skipped | Flaky`; job rows exactly 2 cells under a different header; (b) failed/flaky names as a bullet list, never pipe rows; (c) flaky counts under Flaky only (Playwright `expected`→Passed, `unexpected`→Failed, `skipped`→Skipped, grouped by `projectName`); (d) JUnit testcase with `<failure>`/`<error>` child = failed, `<skipped/>` = skipped, counted once; (e) date `YYYY-MM-DD` Asia/Kolkata with "IST" in the output; (f) missing JUnit suite = exactly one pipe line with the suite name first; (g) no input files → the word "missing" appears nowhere; (h) unreadable Playwright JSON → exit 0 and `--out` still written.
  - [Likely] the 20-name cap may be overall or per suite. [Uncertain] the row name for a missing `--playwright-json` is the builder's choice; CI needs `mkdir -p summary` or the script creates the folder.
- Next: builder — step 10b.

#### builder · step 10b · 2026-12-03
- Read: CLAUDE.md, `.claude/agents/sdlc-builder.md`, architecture.md; plan.md (Files that change, How every step runs, Accepted interim reds, S10 rules, 10a, 10b, Deviations, tester 10a and verifier 10a red check handoffs, notes (a)–(h)); spec.md FR-9 (job table), FR-11, Test strategy row 2; `.github/workflows/ci.yml`; `tests/tools/regression-summary.test.mjs` and `tests/tools/fixtures/summary/*` (read-only); artifacts of run 47086407108 (downloaded to the scratchpad only, not committed).
- Produced: `scripts/regression-summary.mjs` (new, Node built-ins only) and the `summary` job in `.github/workflows/ci.yml`; Deviations entry "10b summary job" (artifact paths) · commit: see `git log -1` (`build: 10b regression-summary script and CI summary job`).
- Proof (workspace): `cd web && npm run test:hooks` 212/212 pass (19/19 in `regression-summary.test.mjs`); `npm run lint` 0; `npx tsc -b` 0; `npm run typecheck` 0; `npm test` 14/14; `npm run build` 0. `ci.yml` parses (Ruby YAML): `permissions: {contents: read}`, `summary` needs `[changes, web, db, e2e]`, `if: always()`, 5 min; `grep 'secrets\.' ci.yml` empty. Hand run on the real run-47086407108 artifacts with the job's exact command: rows unit 14, hooks 193, db 191, guards 22, fixtures 1, auth 3, e2e 23, smoke 6 (all 0 failed/skipped/flaky; Playwright total 55 = `stats.expected`), plus lint/typecheck/build rows; the docs-only call prints "Docs-only change: suites skipped" and the three skipped job rows. `test:db`/`test:smoke` not run here (not in this step's proof; no change to their inputs).
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] Verifier notes (a)–(h) followed: 5-cell suite rows under `Suite | Passed | Failed | Skipped | Flaky`, 2-cell job rows under `Job | Result`, names as bullets, flaky in Flaky only, `<failure>`/`<error>` child = failed, IST date `YYYY-MM-DD HH:MM IST`, a missing file is one 5-cell row `| <suite> | — | missing — counted as failed | — | — |`, no "missing" text without input files, unreadable files → `unreadable — counted as failed`, exit 0 always (`process.exitCode`, so piped stdout isn't cut). [Likely] The 20-name cap is overall (heading says "first 20 of N"); a missing/unreadable `--playwright-json` row is named `playwright`; docs-only also needs at least one `--job` (an empty call is not called docs-only); Playwright top-level `errors` are noted as a line, not counted in a row. [Uncertain] If `changes` itself fails, neither summary step runs and the upload warns "no files found"; `all-green` already fails that run. The [CI] half of the proof (`gh run download <id> -n ci-summary`) needs the orchestrator's push.
- Next: verifier — full step check (workspace loop, then [CI] `ci-summary` after the push).

### 2026-12-05

#### verifier · step 10b green check [CI] · 2026-12-05
- Read: `.claude/agents/sdlc-verifier.md`, CLAUDE.md, architecture.md; plan.md (Files that change, AC-12, S10 rules, 10a, 10b, Deviations "10b summary job", tester 10a, verifier 10a red check notes (a)–(h), builder 10b); spec.md FR-9 and FR-11; commit 0f04a5a (parent 908ce11); `scripts/regression-summary.mjs`; `.github/workflows/ci.yml`; CI run 47089588477 (pull_request, headSha 0f04a5a) and all its artifacts (scratchpad only).
- Produced: nothing (read-only) · scope: 0f04a5a `build:` = `scripts/regression-summary.mjs` (new), `.github/workflows/ci.yml` (+58), plan.md (Deviations + handoff); no test path; `git diff 75d1e51 HEAD -- tests/` empty; AC-12 empty · `summary` job: needs [changes, web, db, e2e], `if: always()`, 5 min, repo root, code=='true' download + full args (paths as in Deviations), code=='false' docs-only call, `ci-summary` upload `if: always()` retention 30; top-level `permissions: contents: read`; no secrets; script uses `node:fs`/`node:path` only and always exits 0 · workspace (Node v26.13.1): `test:hooks` 212/212 (red 193/19 at 10a → green), lint 0, `tsc -b` 0, typecheck 0, `npm test` 14/14, build 0 · CI 47089588477: changes/web/db/e2e/summary/all-green success; `ci-summary` rows unit 14, hooks 212, db 191, guards 22, fixtures 1, auth 3, e2e 23, smoke 6 (0 failed/skipped/flaky) + lint/typecheck/build success; every count matches the JUnit/`results.json` artifacts; e2e retries 0, flaky 0, errors 0; run URL present; no key strings in artifacts (embedded report decoded) or the log.
- State: PASS
- Assumptions / open issues: [Certain] the builder's three choices fit FR-9/FR-11: `continue-on-error` on download (missing artifact → "missing — counted as failed" row), outcomes through step `env`, `summary` left out of `all-green`'s needs (FR-9 names only `changes` + the three suites). [Certain] the summary's "Commit" is `GITHUB_SHA` = PR merge commit 66027e4 ("Merge 0f04a5a into 75298d5"), not the branch head; FR-11-compliant but can mislead release evidence → architect: (a) accept, and evidence cites the run's headSha, or (b) also print `github.event.pull_request.head.sha`. Raised with Sankar 2026-12-05. [Likely] the job summary page got the content (stdout in the log, no append error; no API exposes step summaries). [Likely] because `summary` is not gating, a broken summary job would not block a merge; the release evidence still needs `ci-summary`.
- Next: tester — step 10c.

#### tester · step 10c · 2026-12-05
- Read: `.claude/agents/sdlc-tester.md`, CLAUDE.md, architecture.md; plan.md (10c, S12 run C, verifier 7b note on the child run, tester S8 note on run tags, latest handoffs); spec.md FR-5, Test strategy row 8 "Run scope", Fixtures and hygiene; `web/e2e/playwright.config.ts`, `fixtures/{guard,reset,users,guard.spec}.ts`, `fixtures.setup.ts`, `helpers/{service,env,run-tag,rest}.ts`, `specs/{team,prices,leads,landlord,sign-in,session}.spec.ts`; `.github/workflows/ci.yml` (e2e job); migrations `…01` (staff_users, staff_invites, audit_events, handle_new_user), `…03` (tariffs, set_tariff, cancel_scheduled_tariff), `…04` (leads, lead_activities, create_lead, log_lead_activity, close_lead_lost).
- Produced: `05a803a` (`test:`): new `web/e2e/fixtures/run-scope.teardown.ts`; `playwright.config.ts` (+`globalTeardown`, and `runId()` called once in the runner so workers inherit the same `E2E_RUN_ID`); `fixtures.setup.ts` (+1 line after `guard()`, before the reset: `recordRunStart(service(), url)`; nothing removed or loosened).
- How it works:
  - Run start is a per-table database watermark: before the reset, the latest `created_at` (`lead_activities.at`) already stored in each of the 5 tables, kept as the database's own string (no ms truncation), written with the run id and Supabase URL to `web/test-results/e2e/run-scope.json` (gitignored; inside the uploaded `results-e2e` artifact). The teardown reads rows with a time strictly after the watermark (all rows if the table was empty), paged. Every timestamp comes from the database's `now()`, so runner or dev clock skew can't hide a row; a per-table watermark also avoids flagging an earlier run's rows on dev, which "latest `audit_events` time" alone would (lead activities aren't audited).
  - Rules: `staff_users` email is a fixture email; `staff_invites` email is a fixture email, or ends `@example.test` and `invited_by` is a fixture user; `leads` company is `E2E Test Co <run id>` or starts with it plus a space; `lead_activities` sit on such a lead; `tariffs` `created_by` is a fixture user. "Created by a fixture" is deliberately not enough for a lead, otherwise run C's lead (made by the staff fixture) would pass.
  - Failure: throws `Run scope: <n> row(s) created since run start are not fixture or run-tagged (run id <id>):` then one line per row, e.g. `leads id=<uuid> ref="LD-000nn" company="Untagged Proof Co"`. Success prints `Run scope: ok, <n> row(s) …`.
  - No-op, no network: `E2E_TARGET` not local/dev (smoke, prod, unset); no `run-scope.json`, or one for another run id or Supabase URL (guards-only, smoke-only, and guard.spec's child `--project=fixtures` with the `.invalid` host, whose guard refuses before anything is recorded). Otherwise `guard()` runs before the client is made; the service key stays in Node; read-only.
  - Step-8 data checked by reading the specs and SQL: leads.spec lead (tagged), its call activity (on it), landlord lead "E2E Test Co <id> landlord" and its Lost note (tagged), prices schedule (created by the super fixture, then deleted by cancel), team invite and accepted invitee (fixture email), reset-created fixture users and invites (fixture emails), `e2e-option-row@example.test` (cancelled, no row). `audit_events` isn't in the table list.
- Local proof (Node v26.13.1): lint 0 · `npx tsc -b` 0 · `tsc -p e2e/tsconfig.json` 0 · `--list` 55 tests in 10 files (with dummy `E2E_SUPABASE_URL`) · `--project=guards` 22/22, teardown printed "skipped (E2E_TARGET is unset…)" · the child command by hand (`CI=true E2E_TARGET=local E2E_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co.invalid … --project=fixtures`) exits 1 with the guard message and "Run scope: skipped (the fixtures project recorded no run start for this run)" · `npm run build` (dummy `VITE_*`) then `E2E_TARGET=smoke npm run test:smoke` with Chrome from /Applications: 6 passed, exit 0, teardown "skipped (E2E_TARGET is \"smoke\"…)" · a throwaway scratchpad check of `findOffenders` against an in-memory fake client (not committed) named exactly the 4 planted rows: "Untagged Proof Co", "E2E Test Co 1234" for run id 123 (prefix without a space), an activity on an old untagged lead, a tariff with no fixture creator; fixture and tagged rows passed.
- State: done
- How run C (S12) makes it fail: on the proof branch, tester commit 4 adds `web/e2e/specs/zz-untagged-lead.spec.ts` (project `e2e`, so `fixtures` runs first and records run start). It signs in as staff (saved sign-in) and creates one lead with company "Untagged Proof Co", a made-up `+91 97…` mobile, no email and no run tag, and asserts it exists, so the spec itself passes. After all projects pass, the teardown reads that lead (created after the `leads` watermark), its company doesn't carry `E2E Test Co <GITHUB_RUN_ID>`, so it throws `Run scope: 1 row(s) … leads id=<uuid> ref="LD-…" company="Untagged Proof Co"`; Playwright exits 1, so the `e2e` job and `all-green` fail. Expected JUnit/`results.json`: every test passed, the failure is in the log and as a top-level error. The lead stays open on the CI throwaway stack only (never dev), so nothing needs cleaning. If run C comes out green, the teardown is vacuous (for example the record wasn't written or the run ids differ); that goes back to the tester.
- Assumptions / open issues:
  - [Certain] Cannot fail first on this branch; expected green in CI's `e2e` job. Red is run C.
  - [Likely] Playwright reports a throwing `globalTeardown` as an error and exits non-zero (the [Likely] in the tester S3 annotation); run C confirms it.
  - [Likely] Workers inherit `E2E_RUN_ID` from the runner, so locally (`local-<epoch>`) the specs and the teardown use one id; in CI it's `GITHUB_RUN_ID` either way.
  - [Uncertain] On dev (00b nightly), anyone writing to these tables during the run (for example a real lead added at 02:00 IST) would fail the run by design. A row committed by a transaction that began before the watermark read but committed after it could be missed; negligible here.
- Next: verifier — check 10c (expected green in CI's `e2e` job; red proof is run C in S12).

#### orchestrator · owner decision · 2026-12-05
- Sankar chose option (b) on the summary "Commit" line: also print the PR head SHA (`github.event.pull_request.head.sha`, passed through step `env`) next to `GITHUB_SHA`, so release evidence matches a branch commit. Do it with the Stage 5 review fixes: architect amends FR-11 → tester adds a failing case to `regression-summary.test.mjs` → builder changes `scripts/regression-summary.mjs` and `ci.yml`.

#### verifier · step 10c green check [CI] · 2026-12-05
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md; architecture.md; plan.md (Files that change, AC-12, 10c, S12 run C, tester 10c handoff, orchestrator owner decision 2026-12-05); spec.md Test strategy row 8 "Run scope", FR-5; commits 05a803a, 49d7b15, 5bb11de; `web/e2e/fixtures/run-scope.teardown.ts`, `fixtures.setup.ts`, `playwright.config.ts`, `helpers/{run-tag,env,service}.ts`, `fixtures/{reset,users}.ts`; migrations …01, …03 (`cancel_scheduled_tariff` deletes), …04 (`lead_activities.at` default `now()`; `lead_note`); CI run 47466097478 (pull_request, headSha 5bb11de): jobs, full log, results-e2e and ci-summary (scratchpad only).
- Produced: nothing (read-only) · scope: 05a803a `test:` = `run-scope.teardown.ts` (new), `playwright.config.ts` (+7: `globalTeardown`, `runId()` once in the runner), `fixtures.setup.ts` (+4: import, 1b comment, `await recordRunStart(service(), url)` after `guard()` and before snapshot/reset; nothing removed; before/after hash intact; read-only); 49d7b15 and 5bb11de plan.md only; AC-12 empty · workspace (Node v26.13.1): lint 0, `tsc -b` 0, e2e tsc 0, `npm test` 14/14, `test:hooks` 212/212, build 0, guards 22/22 (teardown skipped), `test:smoke` 6/6 (teardown skipped) · CI 47466097478: changes/web/db/e2e/all-green/summary success; e2e 55 passed, unexpected 0, flaky 0, retries 0; db 191; "Run scope: ok, 12 row(s) created since run start, all fixture or run-tagged (run id 47466097478)"; 12 = staff_users 4 + invites 3 + leads 2 + activities 3 + tariffs 0 (cancel deletes); ci-summary present and consistent; no key strings in the log or artifacts.
- State: PASS
- Assumptions / open issues:
  - [Certain] Plan deviation (logged below): 10c also touched `web/e2e/fixtures.setup.ts` — test path, tester-owned, additive, read-only, weakens nothing.
  - [Certain] Per-table database watermark meets "run start from the database" and is stronger than the audit_events example (lead_activities aren't audited).
  - [Certain] The teardown is stricter than the row 8 wording (leads must carry the tag; invites must be `.test` and sent by a fixture), as run C needs → architect aligns the row 8 wording at the next spec touch.
  - [Likely] A run that fails before `recordRunStart` only logs "skipped" — harmless in the normal flow (fixtures fails the run; auth/e2e depend on it), but `--no-deps` would skip silently → flag for 00b: the dev nightly should fail on "Run scope: skipped" when `E2E_TARGET=dev`.
  - [Certain] ci-summary "Commit" is the merge SHA; covered by owner decision (b).
  - [Uncertain] Non-vacuity unproven until run C (S12).
- Next: orchestrator — step 10d.

#### orchestrator · step 10c · 2026-12-05
- Ticked 10c (verifier PASS, run 47466097478).
- Deviation from plan (tester, test path): 10c also changed `web/e2e/fixtures.setup.ts` (+4, additive: records run start after `guard()`, before the reset). Verifier confirmed nothing weakened.
- Stage 5 list for the architect: FR-5 `"61:00"` → `"01:01:00"`; Test strategy row 8 wording to match the stricter teardown; FR-11 head SHA (owner decision b). Flags for 00b: nightly fails on "Run scope: skipped" when `E2E_TARGET=dev`; smoke listener origin vs the built URL.

#### orchestrator · step 10d · 2026-12-05
- `git fetch origin && git fetch origin main:main && git merge --no-edit origin/main` → merge c5f1f59 brings PR #7's stub `.github/workflows/regression.yml` (fa96458) into the branch; it is identical to `main`'s. AC-12 check prints nothing. Pushed with this entry (the merge adds a workflow file, so CI runs the full suite).
- Next: builder — step 10e (replace the stub with the FR-10 workflow).

#### builder · step 10e · 2026-12-05
- Read: CLAUDE.md, `.claude/agents/sdlc-builder.md`, architecture.md; plan.md (10e, S13, Deviations, verifier 10b/10c and orchestrator 10c/10d entries); spec.md FR-5 (E2E env), FR-10, FR-11, AC-8, the secrets rule; `web/e2e/helpers/env.ts` (reads `E2E_TARGET`, `E2E_SUPABASE_URL`, `E2E_ANON_KEY`, `E2E_SERVICE_ROLE_KEY`); the stub `regression.yml`; `ci.yml` (e2e job conventions).
- Produced: `.github/workflows/regression.yml` replaced (stub → FR-10): `name: Regression`; `workflow_dispatch` only, `target` choice `[dev]`; `permissions: contents: read`; concurrency `regression-${{ inputs.target }}`, `cancel-in-progress: false`; one job `regression`, 20 min. Steps: checkout; Node 22.x with npm cache (as `ci.yml`); `npm ci`; `npx playwright install --with-deps chromium`; health `curl -sf "$DEV_SUPABASE_URL/auth/v1/health" -H "apikey: $DEV_SUPABASE_ANON_KEY"` failing with "Dev is unreachable or paused. Restore it in the Supabase dashboard and re-run."; build with `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` from the dev secrets and `VITE_APP_ENV=dev`; `npm run test:e2e` with step env `CI=true`, `E2E_TARGET=dev`, `E2E_SUPABASE_URL`, `E2E_ANON_KEY`, `E2E_SERVICE_ROLE_KEY=${{ secrets.DEV_SUPABASE_SERVICE_ROLE_KEY }}`; `if: always()` the 10e summary command verbatim (B2 db row), then upload `regression-evidence-dev` (the four paths) with `retention-days: 30`. Commit: see the `build: 10e` commit.
- Proof (workspace, Node v26.13.1): Ruby YAML parse OK (name, trigger, permissions, concurrency, one job); `grep -rn 'secrets\.' .github/workflows/ci.yml` prints nothing; `grep -n DEV_SUPABASE_SERVICE_ROLE_KEY .github/workflows/regression.yml` → one line (74), inside the E2E tests step's `env`; `git diff origin/main -- .github/workflows/regression.yml` shows the stub replaced (+85/−6); `npm run test:hooks` 212/212; lint 0; build 0.
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] Secrets Sankar must set for S13: `DEV_SUPABASE_URL`, `DEV_SUPABASE_ANON_KEY`, `DEV_SUPABASE_SERVICE_ROLE_KEY` (repository secrets), as S13 step 3 lists.
  - [Certain] `E2E_BASE_URL` is left unset, so Playwright's `webServer` serves the dev-built preview on 127.0.0.1:4173 (matching `--base-url` in the summary). `CI: "true"` is set explicitly in the test step, as 10e writes it, although Actions sets it anyway (the guard needs it for the dev host).
  - [Certain] Not added (not in FR-10/10e): the Playwright browser cache, any schedule or other targets, and the 00b flags (fail on "Run scope: skipped" when `E2E_TARGET=dev`; smoke listener origin).
  - [Likely] The DEV URL and anon key appear in the health, build and test steps' env (step level, not job level); only the service key is confined to the test step, which is what 10e requires.
  - [Uncertain] Dispatch behaviour is proved only by S13.
- Next: verifier — full step check of 10e; then orchestrator pushes, and S13 waits on run C (S12).

#### verifier · steps 10d–10e check · 2026-12-05
- Read: `.claude/agents/sdlc-verifier.md`; plan.md (Files that change, AC-12, 10d, 10e, S13, orchestrator 10d, builder 10e); spec.md FR-10, FR-11; `web/e2e/helpers/env.ts`; `web/e2e/playwright.config.ts`; `.github/workflows/regression.yml` at a81f93f and fa96458; commits c5f1f59, 1b433e6, a81f93f; CI runs 47467225299 and 47467076916; ci-summary of 47467225299.
- Produced: nothing (read-only) · 10d: merge c5f1f59 brings only `regression.yml` (+18), identical to main (fa96458); AC-12 empty against main and origin/main · 10e: a81f93f = `regression.yml` (+91/−6) + plan.md; stub fully replaced; Ruby YAML OK (1 job, 9 steps); `workflow_dispatch` only (target choice [dev]); `contents: read`; concurrency `regression-${{ inputs.target }}`, no cancel; 20 min; no job-level env; step order per FR-10; health curl with the exact FR-10 message; build env VITE_* from DEV_* secrets + `VITE_APP_ENV=dev`, no service key; test env names match env.ts; `DEV_SUPABASE_SERVICE_ROLE_KEY` once (line 74, test step env); summary verbatim incl. B2 db row; `regression-evidence-dev` with the four paths, retention 30; `${{ }}` never in a `run:` line; no secret echoed; `secrets.` absent from ci.yml · workspace: test:hooks 212/212, lint 0, `tsc -b` 0, build 0 · CI 47467225299 (a81f93f): all 6 jobs success; e2e 55 passed, 0 flaky; db 191; no regression.yml runs.
- State: PASS
- Assumptions / open issues: [Certain] run 47467076916 (10d push) was cancelled by the 10e push; 47467225299 covers both and is green — orchestrator waits for each run in later [CI] steps. [Certain] ci-summary Commit = PR merge ref (owner decision b, Stage 5). [Certain] DEV URL/anon key in three step envs (allowed); only the service key is confined. [Likely] `gh workflow run --ref feat/00-sdlc-foundations` runs the branch's file — proved in S13. [Uncertain] hosted dev behaviour unproven until S13.
- Next: verifier — S11 negative controls.

#### verifier · step 11 negative controls · 2026-12-05
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md; architecture.md; spec.md AC-1; plan.md S11, S12, Accepted interim reds, tester 4b, verifier 7c red check [CI], verifier step 9 red check; `tests/tools/fixtures/run-sh/{fail.txt,exit-codes.json}`; `tests/hooks/production-gate.test.mjs`; `web/package.json`; HEAD 98a9525; CI run 46930979660 and the 17 `ci.yml` runs 46906714602–47467225299 (db job conclusions).
- Produced: nothing (read-only) · throwaway worktree of 98a9525 in the session scratchpad, `web/node_modules` symlinked, removed (`--force` + `git worktree prune`) · clean baselines (Node v26.13.1): lint, typecheck, test, test:hooks 212/212, build all exit 0 · one fault at a time, reverted between runs:

  | Script | Fault | Exit | First error line |
  |---|---|---|---|
  | lint | `src/neg.ts` `const a = 1; a = 2;` | 1 | `src/neg.ts:1:7: error eslint(no-unused-vars)` (+ `no-const-assign`) |
  | typecheck / `tsc -b` | `src/negtype.ts` `export const n: number = "x";` | 1 / 1 | `TS2322: Type 'string' is not assignable to type 'number'` |
  | test | `src/neg.test.ts` `expect(1).toBe(2)` | 1 | `AssertionError: expected 1 to be 2` (1 failed, 14 passed) |
  | test:hooks | allow case "ls" run through `expectBlock` | 1 | `expected exit 2 (blocked), got 0` (211/212) |
  | build | `import "./missing";` in `src/main.tsx` | 1 | `TS2882: Cannot find module … './missing'`; `vite build` alone: `[UNRESOLVED_IMPORT]` |
  | test:db | `_t(false,'negative control')` appended to `tests/leads.sql` | 127 | `psql: command not found` — fault never ran (no Postgres here) |
  | test:e2e | cited CI 46930979660 | 1 | auth.setup 422 `mfa_totp_enroll_not_enabled` |
  | test:smoke | cited S9 red check | 1 | `Error: No tests found` |

  Real checkout: `git status --short` empty, HEAD 98a9525. Vite/vitest cache files were written under the symlinked (git-ignored) `node_modules`; no package files changed.
- State: PASS for lint, typecheck, test, test:hooks, build; test:e2e and test:smoke cited. **test:db not yet proven by a live negative control** — best evidence is the 4b capture `fail.txt` (real run, exit 3, `ERROR: FAIL: negative control`) and its 4c replay; no CI `db` job has ever been red (17/17 success).
- Assumptions / open issues: [Certain] each local red is attributable (same worktree green on clean HEAD just before). [Likely] 7c's red was an environment red, accepted by the plan. [Uncertain] how to prove test:db red in CI: fold a tester `test:` commit appending `select _t(false,'negative control');` to `tests/leads.sql` into S12 run B on the never-merged proof branch, or a separate run B′. Needs a plan amendment and Sankar's OK.
- Next: orchestrator — S12, after Sankar decides the test:db option.

#### orchestrator · step 11 · 2026-12-05
- Ticked 11 for the five local scripts plus the cited e2e/smoke reds. AC-1's test:db negative control stays open until it is seen red in CI (S12, option pending Sankar).

#### planner · S12 amendment (owner decision a) · 2026-12-05
- Read: `.claude/agents/sdlc-planner.md`; CLAUDE.md; architecture.md; plan.md S11, S12, S13, verifier step 11 negative controls, orchestrator step 11.
- Produced: plan.md S12 items 3 and 4 and the run B "Tests first" line amended (commit `plan: S12 run B also proves test:db red in CI (owner decision a)`). Nothing else changed.
- State: done
- Assumptions / open issues: [Certain] tester commit 2b goes in with builder commit 2 (one push, run B); tester commit 4b reverts it with commits 3 and 4 (one push, run C), so run C's `db` job must be green. [Certain] `tests/leads.sql` on `feat/00-sdlc-foundations` is untouched; the proof branch is closed unmerged. [Likely] JUnit counts 190/1/1 hold for the branch head at the time of run B; if the DB suite grows before then, the verifier checks "exactly 1 failed, the negative control" rather than the absolute pass count. [Uncertain] none.
- Next: orchestrator — S12 item 1 (create `chore/00-docs-skip-proof` from the feature head).

#### orchestrator · S12 proof PR · 2026-12-05
- Branch `chore/00-docs-skip-proof` from ffa6fab; draft PR #8 (base `feat/00-sdlc-foundations`). Commits: e97f5dc `build:` docs file (run A) · 768a174 `build:` 29343fa ui.tsx + 2528589 `test:` `tests/leads.sql` fault (run B) · 55f5206 `test:` revert the fault + 4abc34d `build:` today's Field with the 29343fa Sheet (run B2-i) · 38e3f23 `build:` restore ui.tsx + 7747c59 `test:` zz-untagged-lead spec (run C).
- Owner decisions (Sankar, chat, 2026-12-05): **(a)** fold the DB negative control into run B; **(b)** after run B showed team step 1 failing at line 77 (Field naming) with step 3 not run (serial), add run B2-i to prove step 1's scroll-lock assertion in a real browser; step 3's browser red is an accepted gap (unit-covered), option (c) declined.
- Deviation from the amended S12 text: commit 4b (revert `tests/leads.sql`, 55f5206) went out with the B2-i push, not with run C, so B2-i and C both start green on db.
- Runs: A https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/47468651240 · B …/47468782647 · B2-i …/47469809600 · C …/47470388296 (listed on PR #8 too). PR #8 closed unmerged with `--delete-branch`.

#### verifier · S12 runs A, B, B2-i and C · 2026-12-05
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md; architecture.md; plan.md S12 (amended), 10c, tester 10c, verifier 10c and step 11; proof-branch commits e97f5dc, 768a174, 2528589, 55f5206, 4abc34d, 38e3f23, 7747c59 (via refs/pull/8/head); 29343fa:web/src/shared/ui.tsx; CI runs 47468651240, 47468782647, 47469809600, 47470388296 (jobs, logs, ci-summary, scratchpad only); PR #8 state.
- Produced: nothing (read-only) · results:
  - **Run A** 47468651240 (docs only): `changes` code=false; web/db/e2e skipped; all-green success; ci-summary "Docs-only change: suites skipped". PASS.
  - **Run B** 47468782647: db failed on "FAIL: negative control" (exit 3; 190/1/1) — closes AC-1's test:db negative control in CI. web failed only at its test step (ui.test 10/14 red: the bug reproductions). team step 1 red at line 77 on the old Field naming bug; leads.spec:175 red, a genuine catch of the same bug; step 3 not run (serial). all-green failed. PASS, step 1 scroll lock and step 3 unproven.
  - **Run B2-i** 47469809600: db success (191). web red only at "Run npm test": exactly the 6 Sheet scroll-lock cases; Field cases pass. team step 1 ✘ at team.spec.ts:97 `Expected: "" Received: "hidden"`; steps 2–5b not run; leads 6/6; 49 passed; all-green failed. PASS.
  - **Run C** 47470388296: web/db success; e2e 56/56 passed incl. zz spec; teardown threw `Run scope: 1 row(s) … leads id=70316e63-… ref="LD-00003" company="Untagged Proof Co"`; e2e and all-green failed. PASS (10c non-vacuity).
  - Diff scope: every `build:` commit source-only, every `test:` commit test-path-only; proof branch vs feature at 7747c59 = docs file + zz spec only. No key in any log. PR #8 closed, not merged, branch deleted.
- State: PASS
- Assumptions / open issues: [Certain] S12 proved the docs-only skip (A), AC-1 test:db red in CI (B), unit Field/Sheet reproductions (B, B2-i), team step 1 non-vacuous on both bugs (B line 77; B2-i line 97 in a real browser), leads.spec catches the Field bug (B), run-scope teardown non-vacuous (C). [Certain] Accepted gap: team step 3 never red in a browser (serial; unit-covered by "label click calls no onChange"); owner chose b, not c. [Certain] prices and landlord still have no red run (accepted in S8).
- Next: Sankar — S13 (set DEV_SUPABASE_URL, DEV_SUPABASE_ANON_KEY, DEV_SUPABASE_SERVICE_ROLE_KEY; dispatch `regression.yml` on `--ref feat/00-sdlc-foundations`); then verifier reads the run.

#### planner · S13 moved to 00b (owner decision a) · 2026-12-05
- Read: `.claude/agents/sdlc-planner.md`; CLAUDE.md; product.md; architecture.md; roadmap.md; intent.md (success metrics); plan.md (7e fallback, S13, S14, Risks, Proof of done, latest log entries); spec.md AC-8 and the scope fallback (read-only).
- Produced: intent.md success metric 4 struck through and marked moved to 00b, with the reason, run URL and date. plan.md: S13 marked `~~13~~ → moved to 00b` with the reason and run URL, original text kept for 00b; S14 states it does not depend on S13 and how the AC table reports AC-7/AC-8; Proof of done rows 7 and 8 split into "in 00a" and "moved to 00b"; the owner-actions line notes S13 is now in 00b. Commit `plan: move S13 dev regression run to 00b (owner decision a)`.
- State: done
- Assumptions / open issues:
  - [Certain] Only S13 moves. 10c, 10e and run C stay done in 00a, unlike the 7e list. The S6c stub and the 10e `regression.yml` stay on the branch; 00b reuses them.
  - [Certain] AC-5 and every other AC are unchanged; AC-8 is partly met in 00a (guard, hash, teardown, workflow) and its dev run is 00b's.
  - [Likely] The fix is a new 00b migration granting `service_role` the table privileges the fixtures need on `public` tables (at least SELECT on `staff_users`), or changing the fixtures to use RPCs. The architect decides; both need the schema lock in 00b.
  - [Uncertain] Whether other tables the fixtures touch on dev lack the same grants; only `staff_users` was checked. 00b's architect should list them all before the migration.
  - [Uncertain] The spec's AC-8 text and the scope-fallback note are the architect's to amend (not touched here).
  - **Roadmap proposal for the orchestrator** (apply on `main` at the 00a merge, with Sankar's OK; not now): 00b's one-line intent gains "first dev regression run (AC-8 from 00a) and the service_role grants fix (architect)"; its Touches column gains "migration (service_role grants on dev)"; its Arch change stays "no" unless the architect rules otherwise. 00b then needs the schema lock.
- Next: verifier — S14 (timing median and overlap on the last 3 code runs); then orchestrator writes the AC table with AC-8 marked "dev run moved to 00b".

#### architect · AC-8 to 00b; dev service_role grants · 2026-12-05
- Read: `.claude/agents/sdlc-architect.md`; CLAUDE.md; architecture.md; spec.md (AC-8, FR-10, Test strategy row 8, Risks, scope fallback); plan.md latest entries (incl. planner `bdfddae`); `supabase/migrations/*` grant/revoke lines (000001 l.435–443, 000003 l.623–649, 000004 l.477–492); `web/e2e/**` service-client calls. Facts from the orchestrator: run https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/47472725995 (head `32992d2`) failed at `fixtures.setup` with `permission denied for table staff_users`; Sankar's read-only query on dev shows `service_role` has only TRUNCATE, REFERENCES, TRIGGER on `public.staff_users`.
- Produced: spec.md — AC-8 marked moved to 00b (date, reason, run URL; criterion text kept for 00b); Test strategy row 8 notes the guard tests stay in 00a; the `service_role` assumption struck as false on hosted and a "Hosted vs local grants differ" risk added; the scope-fallback line marked invoked. FR-10 unchanged (the workflow ships in 00a). Commit: see the `arch:` commit after `bdfddae`.
- **Flag for architecture.md** (orchestrator applies on `main` at the 00a merge, with Sankar's OK; not on this branch):
  - **(a) Known debt row:** "Hosted `service_role` grants | high | none until 00b | Hosted projects (dev confirmed; staging and prod likely, as new projects) don't grant `service_role` SELECT/INSERT/UPDATE/DELETE on `public` tables, while the local CLI stack and CI do. Migrations assume the local defaults (they only revoke from `anon`/`authenticated`). Risk: the test harness, and any future edge function or job that reads tables with the service key, works in CI and fails on hosted. Rule: any `service_role` table access must be granted explicitly in a migration and covered by a DB check."
  - **(b) 00b design note — fixing the harness on hosted.** Harness needs today (from `web/e2e/**`): `staff_users` select, update · `staff_invites` select, insert, update · `staff_user_locations` select, insert, delete · `settings` select, update (`bootstrap_super_admins` row) · select only on `leads`, `lead_activities`, `tariffs`, `audit_events`, `locations`. No sequences; the RPC `apply_invite_for_existing` is already granted to `service_role`. Migrations can't be per-environment, so whatever is chosen also lands on prod.
    - **Option 1 — targeted grants (converging).** One additive, idempotent migration: `revoke all on all tables in schema public from service_role;` then grant exactly the list above (plus `alter default privileges for role postgres in schema public revoke all on tables from service_role;` so new tables start without access everywhere). Pros: least privilege; local, CI and hosted converge, so CI fails if a future feature forgets a grant (a gap found here only by luck); no harness rewrite. Cons: prod's `service_role` gains direct write on 3–4 tables; harness changes need a grant migration. Writes bypass RLS but still fire the version-guard, append-only and audit triggers (actor null, as for any service write). Risk: low. A leaked prod service key is already catastrophic (auth admin can create users and remove factors), and prod CI never holds the key, since prod runs smoke only.
    - **Option 2 — blanket grant + default privileges.** `grant select, insert, update, delete on all tables in schema public to service_role` plus matching default privileges. Pros: simplest; matches the local default, so no more surprises. Cons: the broadest prod privilege, including direct DML on `audit_events`, `lead_activities` and versioned tables, guarded only by triggers; it hides future gaps instead of surfacing them. Not least privilege.
    - **Option 3 — test-only `security definer` functions** (e.g. `e2e_reset_staff`, `e2e_snapshot`), executable by `service_role` only, with no table grants. Pros: no direct table DML for `service_role` anywhere; each action is narrow and auditable. Cons: test-reset code ships to prod. It needs a runtime gate, e.g. a `settings` flag set only on dev/staging, which is itself data that can drift. Also a sizeable harness rewrite (tester and builder), and more code in the high-risk area of migration 1.
    - **Option 4 — grants outside migrations** (a dev/staging-only SQL run by Sankar) or a harness on a direct Postgres URL. Rejected/not recommended: it breaks migration parity (the nightly check would flag it, or need an allowlist), and a DB-password secret in CI is more powerful than the service key.
    - **Recommendation: Option 1**, in 00b under the schema lock. A tester-first DB check asserts `service_role`'s exact table grants (and that it has none elsewhere). It runs on the CI service container after the shim, and the shim should mimic the hosted default (no `service_role` DML) so CI reproduces this failure first. Also accept and record it in the decision log: "prod carries the harness grants; no CI job holds the prod service key". Safer alternative if Sankar wants zero `service_role` table DML on prod: Option 3 with the settings gate. Sankar decides.
  - **(c) 00b nightly migration parity** must include role grants: compare `information_schema.role_table_grants`, `role_routine_grants` and `pg_default_acl` for `anon`, `authenticated` and `service_role` on schema `public` between the hosted project and a migrations-built reference, and fail on any difference. Also extend the parity list in architecture.md's Release & regression policy 2(a) ("…no unrecorded objects **or grant differences**").
- State: done
- Assumptions / open issues: [Certain] The app is unaffected: `admin` uses RPCs and auth admin only, and no migration grants or needs `service_role` table access. [Certain] The 00a deliverables stand: FR-10's workflow and the guard tests; guards 22 and smoke 6 passed on dev with no writes. [Likely] Staging and prod (new projects) show the same grants as dev; 00b confirms with the same read-only query before the migration. [Likely] Every table the harness touches lacks DML on dev, not only `staff_users`; 00b's first step is to run the read-only grants query for all `public` tables. [Uncertain] Whether intent metric 4 needs amending; that is the planner's call.
- Next: orchestrator — commit order is fine as is; at the 00a merge, apply items (a) and (c) to architecture.md on `main` with Sankar's OK, and carry (b) into 00b's spec for Sankar's decision (Option 1 recommended).

#### verifier · step 14 timing and AC table · 2026-12-05
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md; architecture.md (Release & regression policy); plan.md (Files that change, S14, Proof of done, Deviations, session logs 2026-12-03 and 2026-12-05); spec.md AC-1…AC-12 (AC-8 moved to 00b); CI runs 47473705960 (91675d9), 47471199121 (32992d2), 47468612596 (ffa6fab), 47467225299 (a81f93f): jobs, logs, artifacts (scratchpad only); evidence runs 46930979660, 47468651240, 47468782647, 47469809600, 47470388296, 47472725995; PR #6.
- Produced: nothing (read-only) · per-test comparison of unit 14, hooks 212, db 191, Playwright 55 across 4 runs: 0 differing, 0 flaky, 0 retries; artifacts expire after 30 days; AC-12 check empty.
- State: PASS
- Timing (last 3 completed code=true PR runs): 47473705960 5:08 · 47471199121 5:38 · 47468612596 5:40 → **median 5:38** (≤ 10:00). web/db/e2e start in the same second; e2e (~5 min) sets the wall time.
- Assumptions / open issues:
  - [Certain] On PR #6, `changes` uses the whole PR diff against main, so docs-only commits still give code=true and run every suite; the docs-only skip applies to PRs whose whole diff is docs-only (run A, PR #8).
  - [Certain] PR head 91675d9 fully green in 47473705960; any later push (Stage 5 fixes) needs its own green run and the evidence cites that run.
  - [Certain] Accepted gaps: team step 3 no browser red (owner decision b); prices/landlord no red run (S8); AC-4's only tests/*.sql diff is the owner-approved 001bb51 swap; AC-8 partly met, dev run → 00b (47472725995).
  - [Certain] Stage 5 items: ci-summary head SHA (owner decision b); FR-5 "61:00" → "01:01:00"; Test strategy row 8 wording; reviewer reads AC-11 README wording.
  - [Likely] Timing margin: prices test 46.1 s / 45.6 s in two runs against the 60 s timeout (authenticator-window waits) — tester to watch.
- Next: orchestrator — AC table into the PR #6 body, then the Stage 4 gate (Sankar).

#### orchestrator · step 14 · 2026-12-05
- Ticked 14. All build steps done (S13 moved to 00b). AC table written into PR #6's body. PR stays a draft. Waiting for Sankar's Stage 4 gate.

#### orchestrator · Stage 4 gate · 2026-12-05
- Sankar approved the Stage 4 test results (chat, 2026-12-05): AC table in PR #6, median 5:38, 0 flaky, accepted gaps as listed. Next: reviewer (Stage 5), then builder/tester fixes incl. the queued items (ci-summary head SHA, FR-5 typo, row 8 wording), then verifier, then PR ready for Sankar's merge.

#### reviewer · Stage 5 review · 2026-12-05
- Read: `.claude/agents/sdlc-reviewer.md`, REVIEW.md, CLAUDE.md, product.md, architecture.md, roadmap.md; spec.md, plan.md; `git diff main...HEAD` (79 files), `git log main..HEAD` per-commit `--stat`; workflows, scripts, hook, settings, config.toml, web/e2e/**, README, sdlc/releases/README.md; CI runs 47474362750, 47473705960; PR #6.
- Produced: nothing (read-only) · 5 Important, 10 Nit
- State: FAIL
- Important:
  - **I1** production gate: pushes to main get through via `git -c remote.origin.push=HEAD:main push` / `-c push.default=matching`, `HEAD:heads/main`, wildcard refspecs, the `:` refspec, and `gh api` non-GET on `git/refs/heads/main` or `contents/` with `branch=main` (`production-gate.mjs` ~400–466).
  - **I2** production gate R6: `supabase link --project-ref <prod> && supabase db push` in one command; linked ref read only from `$CLAUDE_PROJECT_DIR`, not the command's cwd; `migration up/down --linked`, `functions delete`, `projects delete` not covered (~373–381, 495–529).
  - **I3** `regression-summary.mjs` shows all projects green when Playwright fails outside a test (globalTeardown / webServer `errors` only produce a note) — e.g. run C's summary; add an "outside tests" failed row and list the errors.
  - **I4** queued (owner decision b): print `PR head: $PR_HEAD_SHA` (from `github.event.pull_request.head.sha` via step env in both ci.yml summary steps) next to `Tested commit: $GITHUB_SHA`; FR-11 amend; two failing tests first.
  - **I5** spec drift: FR-5 `"61:00"` → `"01:01:00"`; Test strategy row 8 → the stricter per-table rules, DB watermark, skip conditions; FR-9 add `pull-requests: read` for `changes` (6b deviation); AC-4 / row 4 → "the only diff is the owner-approved 001bb51 swap".
- Nits: N1 hook residuals (`vc` in R5, GraphQL `-F query=@file`, R9 dev-ref match; record interpreter/alias bypasses as known debt) · N2 dev re-runs (`E2E_RUN_ID` + attempt; leftover scheduled price) → 00b · N3 guard vs built app URL → 00b · N4 Vitest import-error JUnit shape [Uncertain] · N5 ci.yml summary fallback when `changes` fails · N6 pin third-party actions to SHAs; `persist-credentials: false` in regression.yml · N7 Flaky column in the release template · N8 README Vercel setup note (don't create until 00b) · N9 floor on `test:hooks` count · N10 copy two deviations into "Deviations from plan".
- Assumptions / open issues: [Certain] AC-12 empty; role prefixes match files; no test weakened (only 001bb51); secrets confined; fixtures `.test`-only; AC-11 wording accurate. [Certain] I1/I2/I3 follow from the code (hook not executed). [Likely] exact Supabase CLI 3.5.0 subcommand names. [Uncertain] N4.
- Next: architect — FR-12 (R1/R3/R4/R6), FR-11 (PR head SHA, outside-tests row), FR-5, row 8, FR-9, AC-4/row 4; tester — failing cases for I1–I4; builder — hook, summary script, ci.yml; verifier — full suite + fresh green CI on the last code commit.

#### architect · Stage 5 spec amendments · 2026-12-05
- Read: `.claude/agents/sdlc-architect.md`; CLAUDE.md; product.md; architecture.md; roadmap.md (no locks); spec.md (AC-4, FR-5, FR-9, FR-11, FR-12, Test strategy rows 2/4/8/9, Proposed architecture changes); plan.md "reviewer · Stage 5 review" (I1–I5, N1) and Deviations (6b); `.claude/hooks/production-gate.mjs`; `scripts/regression-summary.mjs`; `.github/workflows/ci.yml` (changes, summary) and `regression.yml` (summary); `web/e2e/fixtures/run-scope.teardown.ts`; `web/e2e/helpers/clock.ts`; `tests/hooks/production-gate.test.mjs` (setup only); `tests/tools/regression-summary.test.mjs` (SHA assertions); `git log main..HEAD -- 'tests/*.sql'` (only 001bb51); Supabase CLI reference (db push, db reset, migration repair/up/down, functions delete, projects delete, link).
- Produced: spec.md amendments, each marked "(Stage 5, 2026-12-05)", with an index under the owner decisions. Commit: the `arch:` commit after 4b0ae8d.
  - **I1:** R1 destinations (`main`, `heads/main`, `refs/heads/main`, any `*`, bare `:`; `--repo` makes every positional a refspec); new **R1b** (`-c`/`--config-env` with `push.default`, `remote.*.push`, `branch.*.merge` before `push`; `alias.*` with any subcommand; `GIT_CONFIG_*` variables; `git config` writes of those keys); R3 adds a configured `remote.<r>.push` to main and `push.default=matching` (the code already had the latter); R4 adds non-GET REST on `git/refs/heads/main`, `branches/main/**` and `contents/*` (blocked unless `branch` ≠ main is given; no branch means main), plus GraphQL `updateRef(s)`, `deleteRef`, `createCommitOnBranch`.
  - **I2:** the linked ref is found by walking up from the tracked cwd (`supabase/config.toml` or `supabase/.temp/project-ref` marks the root), falling back to `$CLAUDE_PROJECT_DIR`; new **R11** blocks `supabase link` to a non-allowed or missing ref outright (reason in FR-12); `--remote=<ref|url>` (CLI 3.x) and `SUPABASE_*` prefixes join the allowed-ref condition; `functions delete` and `secrets unset` → R6; `migration up`/`migration down` with a remote flag → R7; `projects delete` → R8 (always).
  - **N1, adopted:** `vc`/`npx vc` join R5; GraphQL `-F query=@file` is read and checked (unreadable or `@-` → block). The residual bypasses are listed in FR-12 and as known debt (Proposed architecture changes item 4). R9's substring match stays as debt and is not fixed.
  - **I3/I4:** FR-11 adds the `playwright (outside tests)` row and error lines; `- Tested commit:` replaces `- Commit:`, and `- PR head:` appears only when `PR_HEAD_SHA` is non-empty. FR-9: `PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}` on both ci.yml summary steps; `changes` gets `pull-requests: read`.
  - **I5:** FR-5 `fastForward("01:01:00")`; row 8 now states the teardown's per-table rules, DB watermark and skips; AC-4 and row 4 say the only `tests/*.sql` diff is 001bb51.
- **Tests the tester writes first** (all must fail against today's code before the builder starts):
  - `tests/hooks/production-gate.test.mjs`. Every FR-12 case marked "Stage 5" must give the stated exit code:
    - R1 block, 8 cases: `HEAD:heads/main`, `heads/main`, `:main`, `'refs/heads/*:refs/heads/*'`, `'feat/*'`, `:`, `+:`, `--repo=origin main`.
    - R1b block, 13 cases: `-c remote.origin.push=HEAD:main push`, `-c push.default=matching push origin`, `-c Push.Default=current push`, `--config-env=…` and `--config-env …` push, `-c branch.feat/x.merge=refs/heads/main push`, `-c alias.ship='push origin HEAD:main' ship`, the `GIT_CONFIG_COUNT/KEY_0/VALUE_0` prefix, `env GIT_CONFIG_PARAMETERS=… git push origin`, and four `git config` writes.
    - R3 block, 3 cases: bare and `origin` push with repo config `remote.origin.push=HEAD:main`; bare push with `push.default=matching`.
    - R4 block, 11 cases: PATCH, DELETE and implied-POST on `git/refs/heads/main`; contents PUT with `branch=main`, with no branch, with `?branch=main` DELETE, and with `--input`; `branches/main/rename`; GraphQL `updateRef`; `query=@merge.graphql`; `query=@missing.graphql`.
    - R5 block, 3 cases: `vc --prod`, `npx vc deploy --prod`, `vc promote <url>`.
    - R6 block, 9 cases: `cd <proj-other> && …`; cwd `<proj-other>/web`; `--remote=<other>`; `--remote <other>`; `--remote=postgresql://…`; `SUPABASE_PROJECT_ID=` prefix; `env SUPABASE_DB_URL=`; `functions delete` linked to other; `secrets unset` linked to other.
    - R7 block, 4 cases: `migration up --linked` and `migration down --remote` linked to other; `migration down --last 2 --db-url`; `db reset --remote=<other>`.
    - R8 block, 2 cases: `projects delete <other> --yes`; `projects delete <dev>`.
    - R11 block, 4 cases: `link --project-ref <other>`; `link <other>`; `link` with no ref; `link --project-ref <other> && supabase db push --remote` linked to dev.
    - Allow cases: every Stage 5 allow case in FR-12 (git 11, gh 12, vercel 2, supabase 10).
    - Fixtures: `web/` subdirectories in proj-dev and proj-other; two git repos (`remote.origin.push=HEAD:main`; `push.default=matching`); `merge.graphql`, `viewer.graphql` and `body.json` in the case's cwd.
  - `tests/tools/regression-summary.test.mjs`:
    - I3, 4 cases: one error gives the row, a single ANSI-free line, and a test failure listed first; two errors give `2` and two lines; `errors: []` and a missing key give no row and no old note; exit 0.
    - I4, 4 cases: `Tested commit` with `PR head` on the next line; unset, `""` and whitespace give no "PR head"; no `- Commit:` line; the docs-only invocation shows both lines.
  - No new tests for I5. `web/e2e/helpers/clock.ts` already uses `"01:01:00"`, and row 8 now describes the existing teardown.
- **Flag for architecture.md** (the orchestrator applies it on `main` at the 00a merge, with Sankar's OK): the known-debt row "Production-gate hook is a guard against mistakes, not a security boundary", worded as in spec Proposed architecture changes item 4. Also suggested for the decision log: "2026-12-05 · The production gate blocks `supabase link` to any non-allowed ref and `supabase projects delete` always · simpler than tracking a linked ref across commands, and keeps `.temp/project-ref` safe for Sankar's Terminal · 00".
- State: done
- Assumptions / open issues:
  - [Certain] No schema or app change. The hook, summary script and ci.yml are builder-owned; the hook and summary tests are tester-owned.
  - [Certain] The summary script's "Commit:" label changes to "Tested commit:". The existing test checks only that the SHA appears, so it stays green.
  - [Likely] CLI names and flags were checked against the current Supabase CLI reference: `migration up`/`down` (`--remote[=<ref|branch|url>]`, `--last`), `functions delete <name>` (defaults to the linked project), `projects delete [ref]` (`--yes`), `link [ref-or-branch]`/`--project-ref`, and `--linked`/`--db-url`/`--project-ref` deprecated in v3 but still working. Not checked against 3.5.0's own `--help`. `migration up`/`down` being local by default is [Likely].
  - [Likely] Cobra treats `--remote` as an optional-value flag, so only `--remote=<v>` carries a value. The spec also treats the next word after a bare `--remote` as the value when it looks like a ref or URL, to be safe.
  - [Uncertain] Which `SUPABASE_*` variables the CLI honours for targeting. The spec blocks any `SUPABASE_` prefix on a gated command, so the exact names don't matter.
  - [Certain] N2–N10 are untouched here: N2/N3 go to 00b; N4–N10 are the planner's or builder's.
- Next: tester — write the failing cases above (hook and summary tests), run them red, and log them. Then builder: hook (R1, R1b, R3, R4, R5, R6, R7, R8, R11, walk-up), `regression-summary.mjs` (I3, I4) and ci.yml (`PR_HEAD_SHA` on both summary steps). Then verifier: full suite and a fresh green CI run on the last code commit.

#### tester · Stage 5 failing tests · 2026-12-05
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md, product.md, architecture.md; plan.md "reviewer · Stage 5 review" and "architect · Stage 5 spec amendments"; spec.md FR-11, FR-12 (R1, R1b, R3, R4, R5, R6, R7, R8, R11, allow cases), Test strategy rows 2 and 9; `.claude/hooks/production-gate.mjs` and `scripts/regression-summary.mjs` (read-only); `tests/hooks/production-gate.test.mjs`, `tests/tools/regression-summary.test.mjs` and `tests/tools/fixtures/summary/`.
- Produced: 8100baf (`test:`). `tests/hooks/production-gate.test.mjs` (+57 block, +35 allow, new fixtures); `tests/tools/regression-summary.test.mjs` (+4 I3, +4 I4); fixtures `tests/tools/fixtures/summary/outside-one-error.json`, `outside-two-errors.json`, `no-errors-key.json`.
- Run: `cd web && npm run test:hooks` → 312 tests, 251 pass, 61 fail. New: 100 (61 red, 39 pass today). Pre-existing: 212, all pass. `npm run lint` 0 errors.
  - Gate block, 54 red, each "expected exit 2 (blocked), got 0": R1 7, R1b 13, R3 2, R4 11, R5 3, R6 8, R7 4, R8 2, R11 4.
  - Gate block, 3 already pass (today's code covers them): `git push origin :main` (dst is `main`), bare push with `push.default=matching` (R3), `supabase secrets unset X` linked to other (R6).
  - Gate allow, 35 pass today (git 11, gh 12, vercel 2, supabase 10); they guard against over-blocking.
  - Summary I3, 3 red ("exactly one suite row for \"playwright (outside tests)\""); 1 passes today (`errors: []` / no key give no row, no old note).
  - Summary I4, 4 red (no `- Tested commit:` line; `- Commit:` still printed).
- State: done
- Assumptions / open issues:
  - [Certain] The architect's block total is 57 (8+13+3+11+3+9+4+2+4), not 55 as in the brief; all 57 are written.
  - [Certain] No existing assertion conflicts with the amended spec: the header test checks only that the SHA appears, so `- Commit:` → `- Tested commit:` keeps it green. No existing case changed; `runHook` gained only "a command may be a function" (for temp paths made in `before()`).
  - [Certain] The hook is only consulted, never runs the command; the R1b `git config …` cases and the R3 repos touch only temp repos with `GIT_CONFIG_GLOBAL=/dev/null`.
  - [Likely] Builder notes: (1) the R3 repo-config repos are clones on `feat/x` tracking `origin/feat/x`; `remote.origin.push`/`push.default` are in the repo's local config, read in the input `cwd`. (2) The walk-up fixtures have only `supabase/.temp/project-ref` (no `config.toml`); `proj-*/web` has no `supabase/`. The "no Supabase above" cwd is `<tmp>/no-supabase-here/deeper`. (3) `query=@<file>` resolves against the input `cwd` (`<tmp>/gh-files`). (4) Summary: the outside error's first line is taken after ANSI removal, at the first non-empty line, trimmed, then cut to 200 chars; the second fixture error has only `value`. Failed-test order is JUnit failures, then Playwright test failures, then outside errors; the cap test expects "Failed tests (first 20 of 28):" with no outside line shown. (5) `PR_HEAD_SHA` of only spaces must print no "PR head" line.
  - [Uncertain] Nothing.
- Next: verifier — confirm red for the expected reason (61 red, reasons as above; 212 pre-existing green). Then builder: hook, `regression-summary.mjs`, ci.yml `PR_HEAD_SHA`.

#### orchestrator · Stage 5 nits decision · 2026-12-05
- Sankar agreed (chat, 2026-12-05) with the recommendation on the reviewer's nits:
  - **Fix now (00a):** N5 summary job fails loudly when it has nothing to summarise; N6 pin third-party actions (`dorny/paths-filter`, `supabase/setup-cli`) to commit SHAs and `persist-credentials: false` in regression.yml; N7 Flaky column in the `sdlc/releases/README.md` template; N8 README note: don't create the Vercel project until 00b; N9 a minimum count for `test:hooks`; N10 two deviations copied into "Deviations from plan" (done in this commit).
  - **Already adopted by the architect:** N1 (`vc` in R5, GraphQL `-F query=@file`; the rest recorded as known debt).
  - **Check first:** N4 Vitest import-error JUnit shape — tester writes a fixture; fix only if confirmed.
  - **Moved to 00b:** N2 (`E2E_RUN_ID` + attempt on re-runs; leftover scheduled price on dev), N3 (guard checks the built app's Supabase URL).
- Next: after the verifier's red check, tester writes failing checks for N4/N5/N6/N7/N9 where testable; then builder does I1–I4 and the nits together.

#### verifier · Stage 5 red check · 2026-12-05
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md, product docs; plan.md (reviewer, architect, tester Stage 5 entries); spec.md FR-11, FR-12, Test strategy rows 2 and 9; commits 52eb8d5, 8100baf, ed80a2f; `git diff 4b0ae8d 8100baf -- tests/`.
- Produced: nothing (read-only) · scope by `git show --stat` (arch: spec+plan; test: test paths only; plan-only chore); AC-12 empty; only 2 lines changed in existing test code (`existsSync` import; `runHook` accepts a function, strings pass through unchanged); `test:hooks` 312: 251 pass, 61 fail (54 gate block cases "expected exit 2 (blocked), got 0"; 3 outside-tests summary cases; 4 commit-line cases); 212 pre-existing pass; 3 block + 35 allow + 1 summary new cases already pass (guard against over-blocking); cases word for word the spec examples; no real external commands (temp repos, `GIT_CONFIG_GLOBAL=/dev/null`); lint 0, typecheck 0.
- State: PASS
- Next: tester — failing checks for nits N4/N5/N6/N7/N9 where testable; then builder — I1–I4 + nits.

#### tester · Stage 5 nit checks · 2026-12-05
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md, product.md, architecture.md; plan.md "reviewer · Stage 5 review", "orchestrator · Stage 5 nits decision", "verifier · Stage 5 red check"; `.github/workflows/ci.yml`, `regression.yml`, `web/package.json`, `README.md` section 4, `sdlc/releases/README.md`, `scripts/regression-summary.mjs` (read-only); `tests/hooks/repo-config.test.mjs`, `tests/tools/regression-summary.test.mjs`, `tests/db-junit.mjs` (floor precedent).
- Produced: 702fb94 (`test:`). `tests/hooks/repo-config.test.mjs` (+6 cases, N5–N9); `tests/min-tests.mjs` (new floor checker, tester-owned) and `tests/tools/min-tests.test.mjs` (+6); `tests/tools/regression-summary.test.mjs` (+1, N4) with fixture `tests/tools/fixtures/summary/unit-import-error.xml`.
- Run: `cd web && npm run test:hooks` → 325 tests, 258 pass, 67 fail. Prior 312 unchanged (251 pass, 61 red Stage 5 I1–I4). New 13: 6 red, 7 pass. `npm run lint` 0, `npx tsc -b` 0.
  - Red, each for the stated reason: N5 "ci-summary upload lacks if-no-files-found: error"; N6 "not pinned to a commit SHA: ci.yml:37 dorny/paths-filter@v3; ci.yml:163 supabase/setup-cli@v1"; N6 "checkout without persist-credentials: false"; N7 "header has no Flaky column"; N8 "README section 4 lacks the 00b note"; N9 "test:hooks does not end with the min-tests floor".
  - Each red check went green with the intended fix applied temporarily to the builder files (reverted, not committed): 264 pass, the 61 I1–I4 reds remain.
- What the builder implements:
  - **N5** `ci.yml` job `summary`, step "Upload ci-summary": add `if-no-files-found: error` under `with:`; keep `if: always()`. (Chosen shape: least brittle. When `changes` fails or is cancelled neither summary step writes the file, so the upload and the job fail.)
  - **N6** pin `dorny/paths-filter` and `supabase/setup-cli` to their full 40-hex commit SHAs, `@<sha> # v3` / `# v1` comment allowed; add `with: persist-credentials: false` to every `actions/checkout` in `regression.yml`. `actions/*` need not be pinned.
  - **N7** `sdlc/releases/README.md` template: `| Suite | Env | Run | Passed | Failed | Skipped | Flaky |` under "## Automated regression" (and its separator row).
  - **N8** README "### 4. Vercel, DNS and SES (once)": the phrase "Don't create the Vercel project until 00b" (regex accepts "Do not"/curly apostrophe, case-insensitive).
  - **N9** `web/package.json` `test:hooks`: append exactly ` && node ../tests/min-tests.mjs --junit test-results/hooks/junit.xml --min 300` after the unchanged `node --test …` part.
  - **N4** nothing.
- State: done
- Assumptions / open issues:
  - [Certain] N4 is not a bug: real Vitest 5.1.2 JUnit for a file that fails to import has a synthetic `<testcase name="<file>">` with a `<failure>`, and today's script counts it as 1 failed and names it. The case stays as a guard. The fixture is that real output with the host name and paths made up.
  - [Certain] The floor checker counts every non-skipped `<testcase>` and exits 1 below the floor, on a missing file or on 0 testcases; the floor is only ever raised. Today it reports 325 against 300.
  - [Likely] A JUnit with `failures="1"` but no `<testcase>` (the reviewer's hypothetical shape) would be counted as 0; Vitest 5.1.2 does not produce it, so no red case was written (orchestrator: fix only if confirmed).
  - [Uncertain] Nothing.
- Next: verifier — confirm red for the expected reason (6 new red, 61 prior red, 258 pass). Then builder: I1–I4 and N5–N9 as above.

#### verifier · Stage 5 nit red check · 2026-12-05
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md, product docs; plan.md "orchestrator · Stage 5 nits decision", "verifier · Stage 5 red check", "tester · Stage 5 nit checks"; commits 702fb94, 42c6a43; `git diff 7deeca0 702fb94 -- tests/`; `tests/min-tests.mjs`, `tests/tools/fixtures/summary/unit-import-error.xml`.
- Produced: nothing (read-only) · 702fb94 `test:` = 5 files under `tests/**`; 42c6a43 plan.md only; no existing test line removed; AC-12 empty; `git status` clean and no commit since 7deeca0 touches `.github/`, `sdlc/releases/`, `README.md` or `web/package.json`; `test:hooks` 325: 258 pass, 67 fail (61 prior I1–I4 reds unchanged; 6 new nit reds for the stated reasons: N5 if-no-files-found, N6 unpinned dorny/paths-filter@v3 + supabase/setup-cli@v1, N6 persist-credentials, N7 Flaky column, N8 README 00b note, N9 min-tests floor); 7 new passes valid; lint 0, `npx tsc -b` 0.
- State: PASS
- Assumptions / open issues:
  - [Certain] **Process issue:** the tester edited builder-owned files in the working tree to show its checks can pass, then reverted (nothing committed; tree and history clean). The tester must not edit source, even temporarily; in future use a throwaway worktree only where the plan allows it, or leave the proof to the green check.
  - [Certain] N4 needs no builder change (real Vitest 5.1.2 import-error output is already counted as failed).
  - [Likely] Floor 300 vs 325 today; only ever raised.
- Next: builder — I1–I4 and N5–N9 per "tester · Stage 5 nit checks"; then verifier green check (325/325, min-tests 325 ≥ 300) and a fresh green CI run.

#### builder · Stage 5 fixes · 2026-12-05
- Read: `.claude/agents/sdlc-builder.md`; CLAUDE.md, product.md, architecture.md, roadmap.md; spec.md AC-12, FR-9, FR-11, FR-12 (Stage 5 amendments); plan.md reviewer, architect, tester (failing tests, nit checks) and both verifier Stage 5 entries; `tests/hooks/production-gate.test.mjs`, `tests/hooks/repo-config.test.mjs`, `tests/tools/regression-summary.test.mjs` and fixtures (read-only).
- Produced: ad9b34f (`build:`), 7 files, no test path touched:
  - `.claude/hooks/production-gate.mjs`: R1 main destinations (`heads/main`, `*`, bare `:`, `--repo`); R1b (`-c`/`--config-env` keys, `alias.*`, `GIT_CONFIG_*` assignments collected before stripping, `git config` writes); R3 repo `remote.<r>.push` to main; R4 non-GET REST on `git/refs/heads/main`, `branches/main/**`, `contents/*` (branch from fields or query; none or main → block; `--input` → block) and GraphQL `updateRef(s)`/`deleteRef`/`createCommitOnBranch`, `query=@file` read against the tracked cwd (unreadable, `@-`, `--input` → block); R5 `vc`; R6 `functions delete`; R7 `migration up/down` with a remote flag; R8 `projects delete`; R11 `link`; `--remote=<v>`/`--remote <ref|url>`; `SUPABASE_*` assignments; linked ref by walk-up from the tracked cwd with `$CLAUDE_PROJECT_DIR` fallback, cached per directory. The hook still only decides. `.sh` wrapper unchanged.
  - `scripts/regression-summary.mjs`: `playwright (outside tests)` row after the file's project rows and one line per error (message, else value; ANSI removed; first non-empty line; trimmed; 200 chars), listed after all test failures within the 20-name cap; old note removed. `- Tested commit:` (or `not set`), then `- PR head:` only when `PR_HEAD_SHA` is non-blank.
  - `.github/workflows/ci.yml`: `PR_HEAD_SHA` env on both summary steps (new env block on the docs-only one); `changes` keeps `pull-requests: read`; ci-summary upload `if-no-files-found: error`, `if: always()` kept; `dorny/paths-filter@0e4a8c6effa4802afeda77dc8d303f8176d7dfad # v3` (annotated tag `v3` dereferenced), `supabase/setup-cli@1dedf2c611547ede7232d26866dd3c56ab903bbb # v1 (v1.7.3)`.
  - `.github/workflows/regression.yml`: `persist-credentials: false` on the checkout. `sdlc/releases/README.md`: Flaky column and separator row. `README.md` section 4: "Don't create the Vercel project until 00b" with the reason. `web/package.json`: `test:hooks` ends with the min-tests floor (300).
- Loop: `npm run lint` 0; `npx tsc -b` 0 (`npm run typecheck` 0); `npm test` 14/14; `npm run test:hooks` 325/325, min-tests 325 ≥ 300; `npm run build` exit 0; AC-12 filter prints nothing. DB and e2e not run locally (no Postgres/Docker); they run in CI.
- State: done · fix attempts used: 0 (all reds went green on the first build; one extra hardening below)
- Assumptions / open issues:
  - [Certain] Deviation (N6): `supabase/setup-cli` has no `v1` tag; `@v1` resolves to the `v1` **branch**, whose head is the commit of tag `v1.7.3`. Pinned to that commit, so behaviour is unchanged; the comment says `# v1 (v1.7.3)`.
  - [Certain] Small hardening beyond the tests: a malformed `%` escape in a contents endpoint's `?branch=` is used as-is instead of falling into the gate's "internal error" block.
  - [Likely] `GIT_CONFIG_*` and `SUPABASE_*` assignments are checked only when the program they prefix is `git` / a gated `supabase` command, as the spec reads; `export X=… && git push` in the same command is not tracked (FR-12 lists `export` in an earlier call as a residual bypass; same-call `export` is not mentioned either way).
  - [Uncertain] Nothing.
- Next: verifier — full step check (325/325, floor, lint, tsc, build, AC-12) and a fresh green CI run on ad9b34f after the orchestrator pushes.

#### verifier · Stage 5 green check · 2026-12-05
- Read: `.claude/agents/sdlc-verifier.md`; product docs; spec.md FR-9, FR-11, FR-12 (Stage 5 amendments, residual bypasses); plan.md entries "reviewer · Stage 5 review" through "builder · Stage 5 fixes"; commits ad9b34f, 588abdf; `production-gate.mjs`; CI run 47478322063; `gh api` on supabase/setup-cli and dorny/paths-filter tags.
- Produced: nothing (read-only) · scope: ad9b34f `build:` = the 7 listed builder files, no test path; 588abdf plan.md only; AC-12 empty · local: lint 0, `npx tsc -b` 0, `npm test` 14/14, `test:hooks` 325/325 + min-tests 325 ≥ 300, build 0 · pins verified (setup-cli `1dedf2c…` = tag v1.7.3 = v1 branch head; paths-filter `0e4a8c6…` = commit behind annotated v3) · hook spot-check: 18 spec block → 2, 12 spec allow → 0 · CI [47478322063](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/47478322063) (head 588abdf) all 6 jobs success, 5:43, parallel; unit 14, hooks 325, db 191 + migrations-twice, Playwright 55 (0 flaky, no outside-tests row); ci-summary "Tested commit: 49626f0…" + "PR head: 588abdf…".
- State: PASS
- Assumptions / open issues:
  - [Certain] (c) `export GIT_CONFIG_*=… && git push` / `export SUPABASE_*=… && supabase db push` in one command exit 0: a gap in R1b(c) and the allowed-ref condition (FR-12 accepts only `export` in an earlier tool call). Not a builder fault (no test).
  - [Certain] (b) undecodable `?branch=` values (`ma%in`, `%`) now exit 0 (previously blocked via the internal-error path). [Uncertain] whether GitHub rejects or writes to main.
  - [Likely] empty branch (`-f branch=`, `?branch=`) and `-F branch=@file` exit 0 and may write to main.
- Next: architect — decide (c) and the R4 branch-value edges (fix now tests-first, or residual list).

#### architect · Stage 5 hook edges · 2026-12-05
- Read: `.claude/agents/sdlc-architect.md`; CLAUDE.md, product.md, architecture.md, roadmap.md (no locks); spec.md FR-12 (allowed-ref condition, R1b, R4, R6, R7, allow cases, residual bypasses); plan.md "builder · Stage 5 fixes" and "verifier · Stage 5 green check"; `.claude/hooks/production-gate.mjs` (`checkGit`, `checkGh` contents branch, `checkSupabase`, `analyseCommand`); `tests/hooks/production-gate.test.mjs` (existing `branch=` cases, read-only); workflow `env:` names.
- Produced: spec.md (header note; FR-12 "Same-command variables" bullet, allowed-ref condition, R1b (c), R4 branch values, block cases in R1b/R4/R6/R7 and allow cases marked "Stage 5 edges", residual bypasses) · commit below (`arch:`).
- Decision: **fix both now, fail-closed, tests first.** Neither blocks an everyday command: nobody here sets `GIT_CONFIG_*` or `SUPABASE_*` by hand (the repo's names are `VITE_SUPABASE_*`, `E2E_SUPABASE_URL`, `DEV_SUPABASE_*`), and every real contents write names `-f branch=feat/…`.
  - (c) One name set per hook run, add-only, shared across `&&`/`;`/`|`/newlines/subshells/`bash -c`/`eval`. Names come from operands of `export`, `declare`, `typeset`, `local`, `readonly` (any flags) and stand-alone `NAME=v` commands, and apply only to later commands. `GIT_CONFIG_*` → R1b (c) for any later `git`; `SUPABASE_*` → allowed-ref condition fails for later R6/R7-gated `supabase`.
  - (b+) Only a body field `branch` (`-f`/`-F`/`--field`/`--raw-field`) can name a non-main branch; query-only `?branch=feat/x` on a write now blocks (gh sends fields as the body). Block when any value is `main`/`heads/main`/`refs/heads/main`, empty or spaces, a query value that won't decode (or decodes to one of these), starts with `@`, or is a `-F` typed value (`true`/`false`/`null`/integer).
- Tester cases (all in `tests/hooks/production-gate.test.mjs`; block → 2, allow → 0):
  - R1b block: `export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.push GIT_CONFIG_VALUE_0=HEAD:main && git push origin feat/x`; `export GIT_CONFIG_PARAMETERS="'push.default'='matching'"; git push`; `declare -x GIT_CONFIG_COUNT=1 && git push origin feat/x`; `typeset -x GIT_CONFIG_GLOBAL=/tmp/g && git push origin feat/x`; `GIT_CONFIG_COUNT=1; export GIT_CONFIG_COUNT; git push origin feat/x`; `cd web && export GIT_CONFIG_COUNT=1 && git status`; `bash -c 'export GIT_CONFIG_COUNT=1; git push origin feat/x'`; `(export GIT_CONFIG_COUNT=1) && git push origin feat/x`.
  - R6 block (linked to dev): `export SUPABASE_DB_URL=postgresql://x; supabase db push`; `export SUPABASE_PROJECT_ID=abcdefghijklmnopqrst && supabase db push --remote`; `declare -x SUPABASE_ACCESS_TOKEN=x && supabase functions deploy admin`; `typeset -x SUPABASE_DB_URL=postgresql://x && supabase secrets set X=1`; `SUPABASE_PROJECT_ID=abcdefghijklmnopqrst; export SUPABASE_PROJECT_ID; supabase db push --remote`; `bash -c 'export SUPABASE_DB_URL=postgresql://x; supabase db push'`. R7 block: `export SUPABASE_DB_URL=postgresql://x && supabase db reset --linked` linked to dev.
  - R4 block: the 13 "Stage 5 edges" cases in the R4 row (`?branch=ma%in`, `?branch=%`, `?branch=ma%69n` with `-f branch=feat/x`, query-only `?branch=feat/x`, `?branch=`, `-f branch=`, `-f 'branch= '`, `-F branch=@b.txt` with a `b.txt` fixture holding `feat/x`, `-F branch=@-`, `-F branch=null`, `-F branch=123`, `-f branch=heads/main`, `-f branch=feat/x -f branch=main`).
  - Allow: the 8 same-command and 7 contents-write cases under FR-12 "Stage 5 edges (2026-12-05), must stay allowed" (the `-f branch=feat/x` one is already tested).
- State: done
- Assumptions / open issues:
  - [Certain] No existing test allows a query-only branch on a write, so dropping it breaks no test (checked `branch=` cases at test lines 414, 420, 513).
  - [Likely] GitHub reads a contents write's branch from the JSON body, not the query; the query-only block is fail-closed either way.
  - [Likely] `gh -F` turns `true`/`false`/`null`/integers into JSON types and reads `@file`/`@-`; blocking them on `-f` too is deliberate simplicity.
  - [Uncertain] Whether the hook's shell parser exposes `export`/`declare` operands as plain words; if not, the builder may need a small parse change inside `production-gate.mjs` only (no interface change).
- Next: tester — add the cases above (red first), then builder — implement in `.claude/hooks/production-gate.mjs` only; verifier — red then green; `test:hooks` floor stays ≥ 300.

#### tester · Stage 5 hook edges · 2026-12-05
- Read: `.claude/agents/sdlc-tester.md`; spec.md FR-12 "Stage 5 edges" (Same-command variables, R1b (c), R4 branch values, R6, R7, allow lists); plan.md "verifier · Stage 5 green check" and "architect · Stage 5 hook edges"; `tests/hooks/production-gate.test.mjs`.
- Produced: `tests/hooks/production-gate.test.mjs`, add-only (new `STAGE5_EDGE_BLOCK_CASES` / `STAGE5_EDGE_ALLOW_CASES` and a second `before()` that writes the `b.txt` fixture, `feat/x`, in `ghFiles`) · commit 24b1e8e (`test:`). No existing case changed; no builder file touched.
  - Block 28: R1b 8, R6 6, R7 1, R4 13. Allow 14: 8 same-command, 6 contents-write. Skipped as already present: `gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== -f branch=feat/x`.
  - Red on today's hook (cde06e1): `npm run test:hooks` 367 tests, 341 pass, 26 fail, all with "expected exit 2 (blocked), got 0". The 325 earlier tests all pass. Lint 0.
  - New block cases that already pass (2): `?branch=ma%69n … -f branch=feat/x` (query decodes to main) and `-f branch=feat/x -f branch=main`. All 14 new allow cases pass.
- State: done
- Assumptions / open issues:
  - [Certain] The min-tests floor didn't run on the red run (`node --test` exits 1 first). When green it should report 367 ≥ 300.
  - [Likely] `cd web && export GIT_CONFIG_COUNT=1 && git status` runs with cwd `projDev`, which has a `web/` folder, so the `cd` is valid and only the export can cause the block.
  - [Uncertain] Nothing.
- Next: verifier, to confirm red for the expected reason (26 × "expected exit 2 (blocked), got 0"). Then builder, to implement in `.claude/hooks/production-gate.mjs` only.

### 2026-12-08

#### verifier · Stage 5 hook edges red check · 2026-12-08
- Read: `.claude/agents/sdlc-verifier.md`; CLAUDE.md, product.md, architecture.md, roadmap.md; spec.md FR-12 "Same-command variables", R1b (c), R4 (Stage 5 edges), R6, R7, "Stage 5 edges (2026-12-05), must stay allowed"; plan.md "architect · Stage 5 hook edges" and "tester · Stage 5 hook edges"; commits cde06e1, 24b1e8e, b526b58; `tests/hooks/production-gate.test.mjs`.
- Produced: nothing (read-only).
  - Scope: 24b1e8e (`test:`) touches only `tests/hooks/production-gate.test.mjs` (+158/−0), add-only: one new `before()` (`b.txt` fixture), two case tables, two `describe` blocks; no existing case changed, removed or skipped. cde06e1 (`arch:`) changes `spec.md` (+16/−6) and appends the architect handoff to `plan.md` (+19/−0). b526b58 changes only `plan.md`.
  - Case list matches the architect's: block 28 (R1b 8, R6 6, R7 1, R4 13); allow 14 (8 same-command, 6 contents-write; the 7th is already at test line 513).
  - `npm run test:hooks`: 367 tests, 341 pass, 26 fail, 0 skipped. All 26 are Stage 5 edge block cases (R1b 8, R6 6, R7 1, R4 11), each "expected exit 2 (blocked), got 0". The 325 earlier tests and all 14 new allow cases pass. The min-tests floor did not run (expected on red).
  - The 2 new block cases already passing are real blocks (R4 message; controls with `feat/x`/`feat/y` exit 0).
  - `npm run lint`: exit 0. Working tree clean.
- State: PASS
- Assumptions / open issues: [Certain] Red for the stated reason (hook ran, exited 0). [Likely] Green should report 367 passed, floor 367 ≥ 300. [Uncertain] None.
- Next: builder — implement in `.claude/hooks/production-gate.mjs` only; then verifier green check (local loop plus a CI run on the builder's head).

#### builder · Stage 5 hook edges · 2026-12-08
- Read: `.claude/agents/sdlc-builder.md`; CLAUDE.md, product.md, architecture.md, roadmap.md; spec.md FR-12 ("Same-command variables", allowed-ref condition, R1b (c), R4 branch values, R6, R7, "Stage 5 edges (2026-12-05), must stay allowed", residual bypasses); plan.md "verifier · Stage 5 green check", "architect · Stage 5 hook edges", "tester · Stage 5 hook edges", "verifier · Stage 5 hook edges red check"; `tests/hooks/production-gate.test.mjs` (read-only).
- Produced: 0b04ffb (`build:`), `.claude/hooks/production-gate.mjs` only; `.sh` wrapper, tests and every other file unchanged.
  - Same-command variables: one add-only `ctx.setVars` per hook run, shared through `analyseScript` (so across `&&`/`;`/`|`/newlines, subshells, `bash -c`, `eval`). Names come from operands of `export`/`declare`/`typeset`/`local`/`readonly` (words starting `-` or `+` are flags; the leading identifier of each other word is the name) and from stand-alone `NAME=v` commands. They are added after the current command is checked, so they only affect later commands. `checkGit` blocks any `git` when a `GIT_CONFIG_*` name is in the set (R1b (c)); `checkSupabase` adds an allowed-ref problem for gated R6/R7 commands when a `SUPABASE_*` name is in the set.
  - R4 contents writes: fields now record whether they came from `-F`/`--field` (typed). A write blocks when no body field has the key `branch` exactly, or when any body `branch` value is `main`/`heads/main`/`refs/heads/main`, empty or only spaces, starts with `@`, or (typed only) is `true`/`false`/`null`/an integer; and when any query `branch` value can't be percent-decoded or decodes to one of those. Query-only `?branch=feat/x` now blocks.
- Loop: `npm run lint` 0; `npx tsc -b` 0; `npm test` 14/14; `npm run test:hooks` 367/367, min-tests 367 ≥ 300; `npm run build` 0. DB and e2e not run locally (no Postgres/Docker); they run in CI.
- State: done · fix attempts used: 0 (all 26 reds went green on the first build)
- Assumptions / open issues:
  - [Certain] No deviation from plan. Main values are compared exactly as given (no trimming), as the spec says.
  - [Likely] Two small fail-closed readings inside the spec's wording: the `@` prefix check also applies to query `branch` values ("any branch value"), and a query key is percent-decoded before comparing with `branch` (so `?br%61nch=main` still counts). Neither changes any allow case.
  - [Uncertain] Nothing.
- Next: verifier — green check (local loop, 367/367 and floor, scope = one hook file) and a CI run on the builder's head after the orchestrator pushes.

#### verifier · Stage 5 hook edges green check (local) · 2026-12-08
- Read: verifier role; CLAUDE.md and product docs; spec.md FR-12 (allowed-ref condition, Same-command variables, R1b (c), R4 Stage 5 edges, R6, R7, allow lists, residual bypasses); plan.md from "architect · Stage 5 hook edges"; commits 0b04ffb, de37e9e; diff of `.claude/hooks/production-gate.mjs`.
- Produced: nothing (read-only).
  - Scope: 0b04ffb (`build:`) touches only `.claude/hooks/production-gate.mjs` (+56/−14); `.sh` wrapper and `allowed-supabase-refs` unchanged. de37e9e touches only plan.md (append-only). AC-12 prints nothing. Tree clean.
  - Loop (`web/`, Node v26.13.1): lint 0; `npx tsc -b` 0; `npm test` 14/14; `test:hooks` 367/367, 70 suites, min-tests 367 ≥ 300; build 0. DB and smoke not run locally (CI is the evidence).
  - Direct hook runs (scratch projects linked to dev and to another ref, removed afterwards): 42/42 block cases exit 2 (all 28 spec edges plus fail-closed variants and controls) with the right rule in the message; 50/50 allow cases exit 0, including `git push origin feat/00-sdlc-foundations`, bare `git push` on a tracking feature branch, `git status`, `npm test`, `export FOO=1 && git push origin feat/x`, `gh pr view`, `supabase db push --remote` linked to dev, and all Stage 5 edge allow cases.
  - Regression probes (all exit 0): unrelated names set earlier (`FOO`, `PATH`, `NODE_ENV`, `CI`, `E2E_*`, `VITE_*`, `DEV_SUPABASE_URL`, `GIT_CONFIGX`, `MY_GIT_CONFIG_COUNT`); gated names before tools they don't gate; plain-text `-f branch=123`, `-f branch=release-123`, `-F sha=123`.
- State: PASS (local)
- Assumptions / open issues:
  - [Certain] The builder's two readings fit the spec: the `@` check on query branch values ("any branch value, in a field or the query"), and percent-decoded query keys (can only add blocks).
  - [Certain] A same-command name applies only to later commands (`git push origin feat/x && export GIT_CONFIG_COUNT=1` stays allowed).
  - [Likely] `-F branch=-5` (signed integer) also blocks; fail-closed, not an issue.
  - [Uncertain] `builtin export …` / `command export …` may not be recognised as declarers; not probed, not in the residual list. Not a blocker; one line for the architect if the list should be complete.
- Next: verifier — read CI run 47999417920 (head de37e9e): all-green, `results-db` ≥ 191, hooks 367.

#### verifier · Stage 5 hook edges green check (CI) · 2026-12-08
- Read: verifier role; CLAUDE.md and product docs; plan.md from "verifier · Stage 5 green check" (2026-12-05); CI runs [47999417920](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/47999417920) (head de37e9e), 47478322063 (head 588abdf), 47474362750 (head 47b4eda): jobs, logs, artifacts.
- Produced: nothing (read-only).
  - Run 47999417920 (pull_request, attempt 1, head de37e9e, tested merge commit a166a9a onto `main` 75298d5): all 6 jobs success; "Filter code = true"; db/web/e2e started together at 06:06:11Z; duration **5:26**.
  - unit 14/14; hooks 367/367, floor "367 … (floor 300)"; db "191 passed, 0 failed", then "every migration ran a second time without error"; Playwright 55 expected, 0 unexpected, 0 flaky, 0 skipped (guards 22, fixtures 1, auth 3, e2e 23, smoke 6); no "outside tests" row; lint/typecheck/build success. ci-summary "Tested commit: a166a9a…", "PR head: de37e9e…".
  - Artifacts results-web, results-db, results-e2e, ci-summary expire 2027-01-07 (30 days).
  - Last 3 code runs: 5:26, 5:43, 5:27 → **median 5:27** (≤ 10:00). No test changed result across them (hooks grew 212 → 325 → 367, all passing).
- State: PASS
- Assumptions / open issues: [Certain] The run was for de37e9e. [Likely] Later plan.md-only commits are docs-only; this run stays the evidence until the next code commit. [Uncertain] `builtin export` / `command export` (carried over, not a blocker).
- Next: orchestrator — Stage 5 gate: update the PR body (AC → test → result, run URLs), mark it ready, and ask Sankar to review and merge.

#### orchestrator · Stage 5 gate and merge · 2026-12-08
- Done: Stage 5 hook edges (red check c653771, build 0b04ffb, local and CI green checks; CI [47999417920](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/47999417920), last head [48000544674](https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48000544674) full suite green). PR #6 body updated (timing median 5:27, AC-9/10/11 evidence, Stage 5 changes, 00b items) and marked ready. **Sankar merged PR #6 on 2026-12-08 (merge 93485e1); `main` CI green.**
- Post-merge (approved by Sankar 2026-12-08, docs PR #9): roadmap 00 → shipped; product.md "Built so far"; CLAUDE.md verification commands; architecture.md stack Tests line, policy items 1 and 2(a), tester-owned files, known debt (incl. hosted `service_role` grants and hook residuals), 7 decision-log rows.
- Carried to 00b: S13 dev regression run (AC-8) after the `service_role` grants fix (architect options 1–4, Option 1 recommended, Sankar decides at 00b spec); N2, N3; dev smoke run (AC-7); nightly "Run scope: skipped"; grant parity in the nightly; CSP header (or 1b).
- Next: 00b on `main` — mark in-progress, branch `feat/00b-hosted-regression`, planner drafts intent.md (Stage 1).
