# Spec: Staging and the release path (00c)
Intent: ./intent.md · Status: draft (architect sections, Stage 2) · Author: sdlc-architect · Date: 2026-12-11

> Sections owned here: acceptance criteria, functional and non-functional requirements, data model, existing code, backward compatibility, API and interfaces, proposed architecture changes, risks, out of scope, owner steps. "UX flows & screens" belongs to the designer (none expected: no screen changes). "Test strategy" belongs to the tester; this spec gives the **hooks** it must cover (the "Test hooks" under each FR and the list at the end).
>
> Inputs: intent.md (approved 2026-12-11; Q1–Q8 recommendations accepted, Sentry moved out, architecture lock to 00c, no schema lock); architecture.md; `.github/workflows/{ci,regression}.yml`; `web/vercel.json`; `web/e2e/**` (config, env, guard, run-scope, smoke, hosted, parity); `scripts/regression-summary.mjs`; `.claude/hooks/production-gate.mjs`; `tests/hooks/repo-config.test.mjs`; 00b spec and plan (FR-7–FR-9, reviewer Nits N1–N7); the dev regression evidence `dev-regression-48763545314-attempt1.md` (on `docs/04-closeout`); Supabase CLI 3.5.0 `start --help`; Vercel docs on the production branch and on promoting a Preview.

## Decisions (architect, under Sankar's technical pre-approval; logged, not gated)
Each one settles a "technical point for the architect" from the intent.

- **T1 No Production deployment from `main`: the Vercel production branch is `vercel-production`, a branch that never exists.** Vercel needs a production branch and builds every other branch as a Preview, so `main` builds Previews only. Production is reached only by `vercel promote <preview>`, which **rebuilds** the commit with the Production environment variables (Vercel docs). So the Preview's staging keys never reach production. The production-gate hook treats `vercel-production` exactly like `main` (FR-9), so Claude can't create that branch by pushing.
  - Rejected: `git.deploymentEnabled: { "main": false }` in `vercel.json`. It turns off Previews of `main` too, and the staging run needs those.
  - Rejected: an "ignored build step" that skips Production builds. It still records a cancelled Production deployment for every push, so the "0 Production deployments" proof would not hold. It might also skip the rebuild that `vercel promote` starts.
  - Rejected: only turning off "Auto-assign Custom Production Domains". That still creates a staged Production deployment on every push.
- **T2 Finding the Preview URL: GitHub's deployment statuses, which Vercel posts.** For the commit under test, `scripts/find-preview.mjs` lists `GET /repos/{repo}/deployments?sha=<sha>`. It keeps only deployments whose `environment` matches `^Preview\b`, which covers both "Preview" and "Preview – pulsebay-cc", and never matches `Production`. It reads the latest status of each and returns the `environment_url` of a `success`. The URL is the **per-commit** deployment URL (`https://pulsebay-cc-<hash>-<team>.vercel.app`), so the run tests exactly the commit it checked out, never the moving branch alias. It needs only `GITHUB_TOKEN` with `deployments: read`, and no Vercel token. It polls every 15 s for up to 15 minutes.
- **T3 Secrets: repository secrets with a target prefix.** GitHub environments (and their secrets) are not available for private repositories on the Free plan, so the names are:
  - `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`, `STAGING_SUPABASE_SERVICE_ROLE_KEY` and `STAGING_PARITY_DB_URL`, next to today's `DEV_*` four;
  - **no `PROD_*` secret at all.** Prod smoke reads the Supabase origin from the deployed app's `/build-target.json`, so it needs no secret;
  - `VERCEL_AUTOMATION_BYPASS_SECRET` **only if** Q-A below keeps Preview protection on.
- **T4 Prod smoke is its own job with no secrets.** `regression.yml` gets a second job, `prod-smoke`, that runs only on a dispatch with `target=prod`. Its YAML holds no `secrets.` at all. It has `permissions: contents: read`, and it runs only `npm run test:smoke` with `E2E_TARGET=prod`. Nothing in it can reach the service key, because it is never in that job's context. Only Sankar starts it: the hook blocks Claude from dispatching `target=prod` (FR-9).
- **T5 CSP: one policy in `web/vercel.json`, report-only first, then enforced** (00b decision 6; intent Q7: enforce within 00c after one clean full staging run and Sankar's click-through). Exact text in FR-6. `connect-src` lists Supabase hosts **by name**: staging's now, and prod's added in the R1a release PR. There are no wildcards.
- **T6 The CSP violation signal is the browser's `securitypolicyviolation` event**, collected by an init script. Console text is used only as a fallback. The event fires in both report-only and enforced mode and carries the directive and the blocked URI. Chromium's console wording is not a stable interface.
- **T7 Local e2e uses `supabase --workdir` on a temporary copy of `supabase/` without `.temp`**, so it runs from the current checkout (uncommitted work included) rather than a worktree of `HEAD`.
- **T8 The port 54324 failure (run 48763545314 attempt 1) is fixed in the nightly-hardening family (FR-4 N8)**: reserve the CLI's ports, leave Mailpit out of the reference stack, and retry once on "address already in use".
- **T9 architecture.md is not edited at Stage 2.** The text is in "Proposed architecture changes". It is applied on this branch, which holds the lock, in the plan's closing docs step, after the spec gate and after this branch has been rebased on `main` (once `docs/04-closeout` is merged). Editing it now would conflict with `docs/04-closeout`'s unmerged changes to the same file, and would write unapproved text into the shared rules.

## Questions for Sankar (functional or owner; each with a recommendation)
- **Q-A (re-opens intent Q3 with a new fact): Preview protection on staging.**
  - **The fact:** CI can't send Vercel's bypass secret to the app alone. Playwright's only global way is `extraHTTPHeaders`. It adds the header to **every** request, including the app's calls to Supabase. That would:
    - send the bypass secret to Supabase on every call;
    - add a custom header that the `admin` function's CORS list does not allow, so invites in the e2e journeys would fail.
  - The cookie form of the bypass is per browser context. Three spec files make their own contexts (`browser.newContext`: `prices`, `approvals`, `team`), and `team.spec.ts:180` uses no saved sign-in. So the cookie route means editing an existing journey test and threading a cookie through every saved sign-in.
  - **(b) Recommend: turn Vercel Authentication off for Previews.** Anyone with the URL reaches the sign-in page. Nobody can sign in without a super admin's invite and the authenticator step. The data is made up, and prod will be exactly as reachable. Staging then tests exactly what users will get. Raja can open it without a Vercel account. `noindex` is already in `index.html`.
  - (a) Keep protection on (as answered in the intent). This adds about 1 build day: a `vercel-bypass` setup project, the cookie in every saved sign-in, and one edit to `team.spec.ts` (an existing test, so it needs your approval). It also adds the `VERCEL_AUTOMATION_BYPASS_SECRET` secret.
- **Q-B: the staging web address for people.** Under intent Q2 (a), it is Vercel's branch alias for `main`. **Recommend naming the Vercel project `pulsebay-cc`**, so the alias stays short (`pulsebay-cc-git-main-<team>.vercel.app`). Vercel shortens aliases longer than 63 characters into an unreadable hash. Please confirm the name, or give the one you prefer.
- **Q-C: staging region.** Staging should match dev's region (intent Q1). README says Mumbai for every project, but dev's region is not recorded anywhere. Please check dev → **Settings → General → Region** during step A, and use the same region.
- No other functional question. Every other item below is technical and pre-approved.

## User stories & acceptance criteria
Stories:
- As Sankar, I want every release checked on a staging copy built only from the migrations, and against the actual Vercel deployment, before I promote it.
- As Sankar, I want a push to `main` never to reach production.
- As Sankar, I want a nightly that can't stay green by mistake.
- As a role agent, I want local e2e in one command.

**AC-1 Staging green (intent metric 1).**
- Given owner steps A–E are done and `main` has moved at least once since Vercel was connected, when `regression.yml` is dispatched with `target=staging`, then:
  - the run tests the per-commit Preview URL of the checked-out `main` SHA (summary "Base URL" is a `*.vercel.app` URL; "Tested commit" is that SHA);
  - every suite row passes (`guards`, `fixtures`, `auth`, `e2e`, `smoke`, `csp`, `speed-data`, `hosted`);
  - all 11 hosted rows pass: parity row 1 reads "N of N migrations", rows 2 and 3 show 0 differences, both speed medians are under 3,000 ms, and run scope is "ok";
  - the hosted-row gate (FR-4 N1) passes.
- The run's `summary.md` is committed byte for byte as `sdlc/features/00c-staging-and-release-path/evidence/staging-<run id>-attempt-<n>-summary.md` before any re-run.

**AC-2 No accidental production (intent metric 2).**
- Given Vercel is connected (step D) and `main` has moved at least once after that, then:
  - GitHub's deployments for this repo include no deployment whose `environment` matches `^Production`;
  - Vercel's deployment list for the project shows 0 Production deployments.
  - Evidence: `gh api` output (count and environment names only) plus a screenshot description, in `evidence/no-production-<date>.md`.
- Given Claude runs `git push origin HEAD:vercel-production` (or any FR-9 variant), then the production-gate hook blocks it (hook tests).

**AC-3 Headers and CSP (intent metric 3).**
- Given a deployed URL and `E2E_EXPECT_VERCEL_HEADERS=1`, when smoke runs, then it asserts:
  - the five `vercel.json` headers with their exact values on `/`, `/leads` and `/build-target.json`;
  - the CSP rules of FR-6 (enforced header, or report-only while `E2E_CSP_REPORT_ONLY=1`).
- Planted header sets (one header missing, a wrong value, `'unsafe-inline'` in `script-src`, a wildcard in `connect-src`, report-only when enforced is expected, the app's Supabase origin missing from `connect-src`) are each refused by the pure checker in the `guards` project on every PR (no false pass).
- Given the enforced CSP on staging, when a full staging run completes, then smoke and the `csp` project record 0 `securitypolicyviolation` events, and Sankar's click-through (FR-6 step 3) shows no CSP message in the console.

**AC-4 Prod smoke is safe (intent metric 4).**
- Guard cases (on every PR) prove that with `E2E_TARGET=prod`:
  - only the `smoke` project exists;
  - `fixtures`, `auth`, `e2e`, `speed-data`, `hosted` and `csp` cannot be selected;
  - smoke refuses to start if `E2E_SERVICE_ROLE_KEY` is non-empty;
  - the run-scope teardown makes no network call.
- Repo-config cases prove the `prod-smoke` job:
  - has no `secrets.` in its subtree;
  - has `permissions` of `contents: read` only;
  - runs only on `workflow_dispatch` with target `prod`;
  - runs no `supabase`, `psql` or build step.
- Given a dispatch with `target=staging` and `smoke_only=true` (the rehearsal), then:
  - smoke runs with `E2E_TARGET=prod` and no secret in its step;
  - FR-7's row counts before and after are equal ("0 rows created");
  - the run is green.

**AC-5 Nightly hardening (intent metric 5 and the 2026-12-11 infra failure).**
- **N1:** on a never-merged proof branch, a planted hosted-row rename (and, separately, a planted failing hosted row with Playwright otherwise green) turns the run red at the "Hosted-row gate" step, so the failure email goes out.
- **N2:** each failure appears once in "Failed tests".
- **N3:** `<target>.error.txt` contains no host name, IP address or `parity_reader.<ref>` suffix (tool cases fail first).
- **N4:** the concurrency comment states GitHub's actual rule.
- **N7:** every `uses:` in both workflows is pinned to a 40-hex SHA with a `# vX.Y.Z` comment, and each pinned `actions/*` release runs on Node 24.
- **N8:** the reference stack starts with Mailpit excluded and the CLI ports reserved. On a proof branch with a listener planted on 0.0.0.0:54324 before the start, the reference still starts and the three parity rows pass.

**AC-6 Local e2e in one command (intent metric 6).** Given Docker and Supabase CLI 3.5.0 on the workstation, when `cd web && npm run test:e2e:local` runs, then:
- the whole e2e suite passes;
- the script prints the SHA-256 of every file under `supabase/.temp` before and after, and they are identical;
- the stack is stopped and the temporary folder removed, even after a failure or Ctrl-C.

**AC-7 Release kit and docs.**
- `sdlc/releases/README.md`:
  - "No release is possible until staging exists" is gone;
  - step 2 names the staging folder `../pulsebay-cc-staging`, the `target=staging` dispatch and the Preview URL;
  - step 7 gives Sankar's `target=prod` command.
- README's Vercel section matches T1 and step D.
- The CLAUDE.md e2e verification line change is proposed to Sankar in the docs PR on `main` (CLAUDE.md is an oversight file).

**AC-8 No regressions (intent metric 7).**
- The full suite stays green. No test is weakened. Every existing test whose expectation changes is listed in FR-10 and approved at this gate.
- The median of the last 3 `code=true` PR runs is 10:00 or less.
- The dev nightly stays green through the feature, with every dev hosted-row name and the dev artifact names unchanged.

## Functional requirements

### FR-1 Regression workflow targets (builder; `.github/workflows/regression.yml`)
1. **Triggers and target.**
   - Schedules: the dev nightly stays at `30 20 * * *` (02:00 IST). The new staging schedule is `30 21 * * 2,6`: Tuesday and Saturday 21:30 UTC, which is **Wednesday and Sunday 03:00 IST** (intent Q4).
   - The dispatch input `target` becomes a choice of `[dev, staging, prod]`. A new boolean input `smoke_only` (default `false`) is honoured only for `staging`.
   - One expression decides the target, used for `env.TARGET`, the concurrency group and the job names:
     `inputs.target || (github.event.schedule == '30 21 * * 2,6' && 'staging') || 'dev'`.
     No other spelling of the target is allowed anywhere (repo-config).
2. **Concurrency:** `regression-<target>`, `cancel-in-progress: false`, unchanged in meaning. The comment is corrected (N4, FR-4).
3. **Job `regression`** (`if: target != 'prod'`). `permissions: contents: read, deployments: read`. `timeout-minutes: 40`. The steps, in order:
   1. Deliberate failure (unchanged; before checkout, no secret).
   2. **Reserve the CLI ports** (FR-4 N8): `sudo sysctl -w net.ipv4.ip_local_reserved_ports=54320-54329`, then print the value back.
   3. Checkout (`persist-credentials: false`), then setup-cli, then the **reference start** (background, FR-4 N8 command and retry).
   4. setup-node, `npm ci`, Playwright cache, Chromium.
   5. **Check `<target>` is up.** The same health call as today, reading `DEV_*` or `STAGING_*` (selection rule below). The message names the target.
   6. Wait for the reference (unchanged, `continue-on-error`).
   7. **Parity manifests.** As today, with three changes:
      - the target's parity URL comes from the selection rule;
      - the outputs are `<target>.txt` and `<target>.error.txt`, so dev keeps `dev.txt` and `dev.error.txt`;
      - failure text goes through `scripts/mask-error.mjs` (N3) instead of the inline `sed`.
   8. **Find the Preview** (staging only): `node scripts/find-preview.mjs --repo "$GITHUB_REPOSITORY" --sha "$GITHUB_SHA" --timeout 900 --out "$RUNNER_TEMP/preview-url"`, with `GH_TOKEN: ${{ github.token }}`. It sets the step output `url`.
   9. **Build** (dev only): unchanged; the app under test is the runner build.
   10. **Row counts before** (staging and `smoke_only` only): `node scripts/row-counts.mjs snapshot --out "$RUNNER_TEMP/rows-before.json"`. The staging URL and service key are in this step's env only.
   11. **E2E tests** (`smoke_only` false):
       - `E2E_TARGET: ${{ env.TARGET }}` (00b note);
       - `E2E_SUPABASE_URL`, `E2E_ANON_KEY` and `E2E_SERVICE_ROLE_KEY` from the selection rule;
       - `E2E_PARITY_DIR`;
       - on staging, also `E2E_BASE_URL: ${{ steps.preview.outputs.url }}` and `E2E_EXPECT_VERCEL_HEADERS: "1"`, plus `E2E_CSP_REPORT_ONLY: "1"` only during the report-only phase (FR-6);
       - command `npm run test:e2e`.
   12. **Smoke under prod rules** (`smoke_only` true): exactly the `prod-smoke` job's smoke step (same `run`, same env keys and values), except that `E2E_BASE_URL` is the Preview URL and `E2E_EXPECT_APP_ENV` is `staging`. **No secret** in this step.
   13. **Row counts after and compare** (`smoke_only` only): `snapshot --out …after.json`, then `compare` both files. Exit 1 on any difference, naming the table and the delta.
   14. **Summary** (`if: always()`):
       - `--target "$TARGET"`;
       - `--base-url` is the Preview URL on staging and `http://127.0.0.1:4173` on dev;
       - `--job "db=not run (SQL checks never run against hosted projects)"`;
       - the 11 `--hosted-row` names, unchanged and in the same order (not passed when `smoke_only`);
       - new: `--hosted-json web/test-results/hosted-rows.json`.
   15. Upload evidence (unchanged name rule; on `smoke_only` the name gets the suffix `-smoke-only`).
   16. **Hosted-row gate** (N1; `if: always() && !smoke_only`): `node scripts/hosted-gate.mjs --file web/test-results/hosted-rows.json --expect 11`.
4. **Secret selection rule** (one form, greppable). Every secret read in `regression` uses
   `${{ (env.TARGET == 'dev' && secrets.DEV_X) || (env.TARGET == 'staging' && secrets.STAGING_X) || '' }}`.
   - The service key appears only in E2E tests and the two row-count steps. The parity URL appears only in the parity step.
   - No `secrets.` at workflow or job level, and no `PROD_` anywhere in the repo's workflows.
5. **Job `prod-smoke`** (`if: github.event_name == 'workflow_dispatch' && inputs.target == 'prod'`).
   - `permissions: contents: read`; `timeout-minutes: 15`.
   - Steps:
     1. checkout (`persist-credentials: false`);
     2. setup-node and `npm ci`;
     3. Chromium;
     4. the smoke step, with env `CI: "true"`, `E2E_TARGET: prod`, `E2E_BASE_URL: https://cc.pulsebay.in`, `E2E_EXPECT_VERCEL_HEADERS: "1"` and `E2E_EXPECT_APP_ENV: production`, running `npm run test:smoke`;
     5. summary (`--target prod`, no `--hosted-row`);
     6. upload as `regression-evidence-prod…`.
   - **No `secrets.` anywhere in the job.**
   - Until the R1a release, a dispatch fails at smoke ("cc.pulsebay.in" doesn't resolve to the app yet). This is expected and documented; the rehearsal (AC-4) stands in for it.
6. **The dev job's behaviour is unchanged** apart from N1–N4, N7 and N8. The 11 row names, the artifact names, the cron, the failure-email step and the summary format stay fixed interfaces.

### FR-2 Preview discovery (builder; `scripts/find-preview.mjs`, Node built-ins and global `fetch` only)
- Usage: `--repo <owner/name> --sha <40-hex> [--timeout <s>=900] [--interval <s>=15] [--out <file>]`. It reads `GH_TOKEN`. Every request goes to `https://api.github.com` with `Accept: application/vnd.github+json`.
- Loop until the timeout:
  1. list the deployments for the SHA (`per_page=100`);
  2. keep those whose `environment` matches `/^Preview\b/`, and ignore any whose environment matches `/^Production\b/`;
  3. for each, read the newest status.
- Outcomes:
  - **success:** a `success` status with an `environment_url` that is `https:` and whose host ends `.vercel.app` → print it, write `--out`, write `url=<value>` to `$GITHUB_OUTPUT`, exit 0;
  - **build failed:** `failure` or `error` → exit 1 with "Vercel's Preview build for <sha7> failed (state <s>): see the deployment on Vercel";
  - **no Preview yet:** none found → keep polling; at the timeout, exit 1 with "No Preview deployment for <sha7> after <n> minutes. Is Vercel connected (owner step D)?".
- It never prints the token. It prints only the deployment ids, the environments, the states and the final URL.
- **Test hooks:** a fake `fetch` (injected through a test-only module export) with recorded JSON shapes:
  - success first time;
  - pending then success;
  - a `Production` deployment for the same SHA only, which must not be picked;
  - "Preview – pulsebay-cc" naming;
  - failure state;
  - a non-`vercel.app` or `http:` URL refused;
  - timeout;
  - a 401 from GitHub, which exits 1 at once and doesn't retry.

### FR-3 E2E harness targets (tester; test paths)
1. **`helpers/env.ts`:**
   - `E2ETarget = "local" | "dev" | "staging"`;
   - `e2eTarget()` throws for anything else, `prod` included, with the message naming `local, dev or staging`;
   - a new `isHostedTarget(t)` is true for `dev` and `staging`.
2. **`fixtures/guard.ts`:**
   - **Pairing:** `local` ⇔ `127.0.0.1` or `localhost`; `dev` ⇔ exactly `https://jaqwsprupfztbsondmpc.supabase.co` with `CI=true`; `staging` ⇔ exactly `https://<staging-ref>.supabase.co` with `CI=true`. Any other host, and any host that doesn't match the target, is refused. The staging ref is a constant added after step A (it isn't secret).
   - **`guardDeployed({ baseUrl, supabaseUrl, expectAppEnv })`** replaces `guardBuild` whenever `E2E_BASE_URL` is set. It:
     - requires `https:` and a host ending `.vercel.app` (for `staging`), or exactly `cc.pulsebay.in` (for prod smoke);
     - GETs `<base>/build-target.json` (app host only, never Supabase);
     - refuses unless `supabaseUrl`'s origin equals the target's origin and `appEnv === expectAppEnv`.

     Refusals start "E2E guard refused: the deployed app points at ". `guardBuild` stays as it is for runner builds.
   - `fixtures.setup.ts` calls `guard()`, then `guardBuild` or `guardDeployed`, then the snapshot and so on. The `regression@pulsebay.in` snapshot assertion runs on `dev` and `staging`.
3. **`run-scope.teardown.ts`:** `staging` behaves exactly like `dev` (it runs, and a missing or foreign record is an error). `runScopeDecision`'s skip message for other targets names `local, dev or staging`.
4. **`playwright.config.ts`:**
   - With `E2E_TARGET=prod`: **only** the `smoke` project is defined. There is no `webServer` (a remote `E2E_BASE_URL` is required, and the config throws "E2E_TARGET=prod needs E2E_BASE_URL" without it), and `globalTimeout` is 12 minutes.
   - With `dev` or `staging`: `speed-data` and `hosted` as today, plus the new `csp` project (FR-6) when `E2E_EXPECT_VERCEL_HEADERS=1`. `globalTimeout` is 25 minutes.
   - A remote `E2E_BASE_URL` is allowed only with `staging` or `prod`. With `local` or `dev` the config throws.
5. **`smoke/smoke.spec.ts`** (stays self-contained):
   - With `E2E_BASE_URL` set, the Supabase origin comes from a GET of `<base>/build-target.json`, before any page opens. This replaces today's env fallback.
   - If `E2E_EXPECT_APP_ENV` is set, `appEnv` must equal it.
   - With `E2E_TARGET=prod` and a non-empty `E2E_SERVICE_ROLE_KEY`, it throws at load: "E2E guard refused: E2E_TARGET=prod must not carry a service key".
   - Adds the header test and CSP-violation listener of FR-6. Test 4's prod skip is unchanged.
6. **`helpers/parity.ts`:** reads `<target>.txt` and `<target>.error.txt` for `E2E_TARGET`, so dev's file names are unchanged.
7. **`hosted/hosted.spec.ts`:** the SMTP row's guard allows `dev` and `staging`, and still throws for anything else.
- **Test hooks:**
  - the pairing table (every target × host, CI on and off);
  - `guardDeployed` against a local static server serving good, missing, non-JSON, wrong-origin and wrong-appEnv files, plus `http:` and non-allowed hosts, each refused before any Supabase call;
  - `--list` for `E2E_TARGET=prod` shows only `[smoke]`;
  - `--project=fixtures` with prod is refused;
  - prod with a service key: the smoke child run exits non-zero with the message;
  - the run-scope decision for `staging`.

### FR-4 Nightly hardening (builder for scripts and workflow; tester for their tests)
- **N1 Hosted-row gate.**
  - `regression-summary.mjs` gains `--hosted-json <path>`. When given, it writes `{ "target": …, "rows": [{ "name", "result", "detail" }] }` for every `--hosted-row`, in order, with the same result values as the table. The script still always exits 0.
  - New `scripts/hosted-gate.mjs --file <path> --expect <n>` exits 1, listing each offending row, when:
    - the file is missing or unreadable;
    - there are not exactly `n` rows;
    - any row's `result` is not `pass`.
  - Otherwise it prints "Hosted-row gate: <n> of <n> rows passed" and exits 0.
- **N2 Failed tests listed once.** A hosted row adds "- hosted: <name>" to "Failed tests" **only when it is missing** (no test with that title). A failed or skipped hosted test is already listed by its full title from the project rows. Identical "suite: name" lines are also collapsed. The count in the heading is the count of unique lines.
- **N3 Masking.** New `scripts/mask-error.mjs` (stdin to stdout, never fails; on an internal error it prints "<error text withheld>"). It replaces, in this order:
  1. URLs `postgres(ql)?://…` → `<url removed>` (as today);
  2. `parity_reader.<20 lowercase letters or digits>` → `parity_reader.<ref>`;
  3. host names ending `.supabase.co`, `.supabase.com` or `.amazonaws.com`, and any `server at "<…>"` quoted host → `<host>`;
  4. IPv4 addresses → `<ip>`, and IPv6 addresses (two or more `:` groups of hex) → `<ip>`;
  5. any remaining 20-character lowercase token preceded by `.` or `@` → `<ref>`.

  The parity step pipes the psql stderr through it into `<target>.error.txt`.
- **N4** The comment above `concurrency:` reads: "One run per target at a time. A run started while another is running waits. Only one run can wait per target: a newer waiting run replaces (cancels) an older waiting one." Nothing else changes.
- **N7 and the Node-24 bumps.**
  - Every `uses:` in `ci.yml` and `regression.yml`, `actions/*` included, is `owner/repo@<40-hex>  # vX.Y.Z`.
  - Each `actions/*` action moves to the latest release whose `action.yml` at that SHA declares `runs.using: node24`: `checkout`, `setup-node`, `cache`, `upload-artifact`, `download-artifact`.
  - `dorny/paths-filter` and `supabase/setup-cli` stay pinned. They are bumped only if their pinned release still declares `node20`.
  - The builder resolves tags with `gh api repos/<o>/<r>/git/ref/tags/<tag>`, dereferencing annotated tags, and lists each `<action> <tag> <sha> <runs.using>` in its log entry.
  - **Watch `download-artifact`:** a major bump may change the folder layout that `ci.yml`'s summary job reads (`artifacts/<name>/…`). PR CI's summary rows prove it; if the layout changes, the paths in `ci.yml` change, never the summary test.
- **N8 Reference-stack port collision** (from run 48763545314 attempt 1). The full analysis is under Risks.
  - (a) Both workflows reserve 54320–54329 from the kernel's ephemeral range (the step in FR-1.3.2), before any step that opens network connections. That is the first step after the deliberate-failure step in `regression.yml`, and the first step of `ci.yml`'s `e2e` job.
  - (b) The reference stack in `regression.yml` adds `mailpit` to `-x`, since parity reads only Postgres. In CLI 3.5.0 the service is named `mailpit` (`supabase start --help`).
  - (c) Both background starts retry once. If the first `supabase start` exits non-zero and its log contains `address already in use`, they run `supabase stop --no-backup` and start again, writing both attempts to the log. The exit file holds the last attempt's code.
  - `ci.yml`'s e2e stack keeps Mailpit (the local sign-in path may need SMTP). It gets only (a) and (c).
- **Test hooks:**
  - `regression-summary.test.mjs`: the N2 de-duplication from the real attempt-1 shape (three failed parity tests yield 3 lines, not 6), and the `--hosted-json` content for pass, fail, skipped and missing rows;
  - new `hosted-gate.test.mjs`: missing file, unreadable file, 10 of 11 rows, one fail, all pass;
  - new `mask-error.test.mjs`: a recorded psql pooler error (made-up ref `abcdefghijklmnopqrst`), IPv4 and IPv6, `server at "…"`, `db.<ref>.supabase.co`, and text with nothing to mask, which stays unchanged;
  - repo-config: the reserve step comes before the reference start and before `npm ci`; `-x` includes `mailpit` in `regression.yml` only; the retry is present in both workflows; the N4 comment text; every `uses:` is SHA-pinned with a version comment.

### FR-5 Vercel (owner step D; `web/vercel.json` is the builder's)
- The project is named `pulsebay-cc` (Q-B), with root directory `web`, framework Vite, install command `npm ci`, build `npm run build`, output `dist`, and Node 22.x.
- The production branch is `vercel-production` (T1). It must never exist in the repo.
- **Environment variables:**
  - Preview: `VITE_SUPABASE_URL` (staging URL), `VITE_SUPABASE_ANON_KEY` (staging anon key) and `VITE_APP_ENV=staging`;
  - Production: **none** until the R1a release.
- Vercel Toolbar off for Preview. It injects a `vercel.live` script, which the CSP would refuse.
- Deployment Protection as Q-A decides.
- `vercel.json` keeps the rewrite and the five headers byte for byte and adds the CSP (FR-6).
- Vercel serves a real file before applying rewrites, so `/build-target.json` is served as JSON. Smoke asserts its `content-type` contains `application/json`, which proves it.

### FR-6 Headers and CSP (builder for `vercel.json`; tester for the checks)
1. **Policy** (one line in `vercel.json`, directives in this order):
   ```
   default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://<staging-ref>.supabase.co; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'
   ```
   - `img-src data:` is needed by the authenticator QR code (Supabase returns a `data:image/svg+xml` URI; `Authenticator.tsx`).
   - React's `style={{…}}` (`ui.tsx`) sets styles through the DOM, which `style-src` doesn't block. There is no inline script or `eval`. Fonts are bundled by `@fontsource`.
   - There is no `wss:`, because realtime isn't used. There is no `report-uri` or `report-to` endpoint, since Sentry is out; the browser event is the signal (T6).
2. **Phase 1, report-only:** the header key is `Content-Security-Policy-Report-Only`, and `regression.yml`'s staging E2E step sets `E2E_CSP_REPORT_ONLY: "1"`. Smoke and `csp` still fail on any violation event. Report-only means a violation can't break staging for Sankar while it is being found.
3. **Phase 2, enforced** (intent Q7). After one full staging run with 0 violation events, plus Sankar's click-through on the staging alias with the browser console open, one commit:
   - renames the header key to `Content-Security-Policy`;
   - removes `E2E_CSP_REPORT_ONLY` from the workflow.

   The click-through covers: sign in; set up an authenticator on a fresh invite (the QR code); Home; Leads; one lead; Enquiries; Approvals; Team; each Settings tab. Then a full staging run must be green again.
4. **The checker** is a pure function in a new `web/e2e/smoke/headers.ts`. It imports nothing from `helpers/` or `fixtures/`.
   - Signature: `checkSecurityHeaders(headers, { supabaseOrigin, csp: "enforced" | "report-only" }) → string[]` (problems).
   - **Exact values:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Strict-Transport-Security: max-age=63072000; includeSubDomains`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`. The values are hard-coded in the checker, not read from `vercel.json`, so deleting a header from `vercel.json` fails the check.
   - **CSP:** exactly one of the two CSP headers is present, the expected one for the phase.
     - `default-src 'none'`;
     - `script-src` and `style-src` exactly `'self'`;
     - `object-src`, `base-uri` and `frame-ancestors` exactly `'none'`;
     - no `'unsafe-inline'`, `'unsafe-eval'`, `*`, `http:` or `https:` scheme source anywhere;
     - `connect-src` contains `'self'` and `supabaseOrigin`, and only `https://<20-char>.supabase.co` hosts besides.
5. **Smoke test 5** (only with `E2E_EXPECT_VERCEL_HEADERS=1`) runs the checker on the responses for `/`, `/leads` and `/build-target.json`.
6. **The violation listener.** Every smoke test adds an init script that records `securitypolicyviolation` events (`violatedDirective`, `blockedURI`, `disposition`) into `window`, plus a console fallback for messages containing "Content Security Policy". Each test fails if any were recorded. With no CSP (runner builds), it records nothing, so dev and local stay unchanged.
7. **New `csp` project** (`web/e2e/csp/csp.spec.ts`; depends on `auth`; defined only when `E2E_EXPECT_VERCEL_HEADERS=1` and the target is staging). Read-only. It writes nothing. With the saved super, staff and landlord sign-ins, it opens:
   - `/`, `/leads`, the first lead's page if any, `/enquiries`, `/approvals`, `/team`, `/settings` and each settings tab link;
   - as landlord, `/` only;
   - and fails on any violation event.

   Its first test is the listener self-check: it appends one inline `<script>` element and expects exactly one `script-src` event (see Risks), so a silent listener can't pass the project.
- **Test hooks:**
  - `guards/headers.spec.ts` with the planted header sets of AC-3, plus a passing set copied from `vercel.json`;
  - a repo-config case that `vercel.json`'s rewrite and five headers are byte-identical to today's, and the CSP value is exactly FR-6.1's text (in either header key);
  - a repo-config case that, after phase 2, no workflow sets `E2E_CSP_REPORT_ONLY`. The tester adds it at the phase-2 step.

### FR-7 Row counts for the prod-rules rehearsal (builder; `scripts/row-counts.mjs`)
- `snapshot --out <file>` reads `E2E_SUPABASE_URL` and `E2E_SERVICE_ROLE_KEY`, and refuses unless the host is exactly the staging host or `127.0.0.1`/`localhost`. Dev and prod are refused; the staging constant equals `guard.ts`'s (repo-config).
  - For each of `staff_users`, `staff_invites`, `staff_user_locations`, `settings`, `locations`, `leads`, `lead_activities`, `tariffs` and `audit_events` (every table the hosted `service_role` can read, per `20261208000007`), it sends `HEAD /rest/v1/<t>?select=*` with `Prefer: count=exact` and parses the total from `Content-Range`.
  - For auth users, it calls `GET /auth/v1/admin/users?page=1&per_page=1` and reads the total.
  - It writes `{ table: count }`.
  - `audit_events` is the catch-all: every write function in the app records one.
- `compare <before> <after>` exits 1 on any difference, printing "<table>: <before> → <after>". Otherwise it prints "Row counts: 0 rows created or removed (10 tables)".
- **Test hooks:** a fake `fetch` (count parsing, a refused host with 0 calls, a missing `Content-Range`, which is an error), and compare cases.

### FR-8 Local e2e in one command (builder; `scripts/local-e2e.sh`, `web/package.json` script `test:e2e:local`)
- The steps, `set -euo pipefail`:
  1. Refuse unless `docker info` works and `supabase --version` is 3.5.0.
  2. Refuse if any container named `supabase_*_pulsebay-command-centre` is running, so Sankar's own stack is never touched.
  3. Record `sha256sum` of every file under `supabase/.temp` (or "absent").
  4. `scratch=$(mktemp -d)`, then copy `supabase/` there with `.temp` left out (`rsync -a --exclude .temp`, or `tar --exclude`).
  5. `trap` on EXIT, INT and TERM: `supabase --workdir "$scratch" stop --no-backup || true`, `rm -rf "$scratch"`, then recompute the `.temp` checksums and fail loudly if they differ.
  6. `supabase --workdir "$scratch" start -x studio,imgproxy,storage-api,realtime,logflare,vector,supavisor,postgres-meta` (the CI list; Mailpit kept), then `supabase --workdir "$scratch" db reset --local`.
  7. Read `API_URL`, `ANON_KEY` and `SERVICE_ROLE_KEY` from `supabase --workdir "$scratch" status -o json`. The keys are never printed.
  8. `cd web`, then `VITE_SUPABASE_URL=… VITE_SUPABASE_ANON_KEY=… VITE_APP_ENV=dev npm run build`.
  9. `E2E_TARGET=local E2E_SUPABASE_URL=… E2E_ANON_KEY=… E2E_SERVICE_ROLE_KEY=… npm run test:e2e -- "$@"`, so extra Playwright arguments pass through.
  10. Print the env var **names** used (as the 04 method did) and the before/after checksums.
- It overwrites `web/dist` with a local-stack build and says so at the end; `npm run build` restores a dev build.
- **Test hooks** (static, `tests/tools/local-e2e.test.mjs`):
  - the trap covers EXIT, INT and TERM and stops the stack with `--workdir`;
  - no command in the script names `supabase/.temp` except the checksum reads;
  - every `supabase` call carries `--workdir "$scratch"`;
  - `--no-backup` is there;
  - the npm script exists.
- The real proof is the AC-6 run on the workstation (verifier).

### FR-9 Production-gate hook (builder; `.claude/hooks/production-gate.mjs`)
- **R1, R3 and R4:** a destination of `vercel-production`, `heads/vercel-production` or `refs/heads/vercel-production` counts exactly like `main`, including `gh api` ref creation (`POST …/git/refs` with that ref) and contents writes with `branch: vercel-production`.
- **New R12:** block when:
  - a `gh workflow run` (or `gh api … /actions/workflows/…/dispatches`) command carries `target=prod` in any form (`-f`, `-F`, `--field`, `--raw-field`, or JSON `"target":"prod"`);
  - or an `--input` file holds that target. The hook can't read the file, so any `--input` dispatch of `regression.yml` is blocked.

  The message is the standard suffix: Sankar runs prod smoke himself.
- The allowed-refs list is unchanged: the staging ref is **not** added (intent Q5), so R6, R7, R9 and R11 block every staging `supabase` and `psql` command from Claude.
- **Test hooks:** new allowed and blocked cases in `tests/hooks/production-gate.test.mjs`:
  - `git push origin HEAD:vercel-production`, `git push -u origin vercel-production` (on a branch of that name), `gh api -X POST repos/o/r/git/refs -f ref=refs/heads/vercel-production`, and each `target=prod` dispatch form are **blocked**;
  - `gh workflow run regression.yml -f target=staging` and `-f target=dev` are **allowed**.
- Add the new rules to architecture.md's known-debt "production-gate" line only if review finds a bypass.

### FR-10 Existing tests whose expectations change (tester; listed for approval at this gate)
None of these is weakened. Each moves to the new design and stays at least as strict.
- `repo-config.test.mjs`:
  - "inputs: target a choice of [dev]" becomes `[dev, staging, prod]` plus `smoke_only`;
  - "concurrency.group exactly regression-${{ inputs.target || 'dev' }}" and "no inputs.target without || 'dev'" become the T-expression of FR-1.1;
  - "on.schedule holds exactly one cron" becomes exactly the two crons, each with its IST check;
  - "the service key only in the E2E tests step env" also allows the two row-count steps;
  - "DEV_PARITY_DB_URL only in the parity step" also covers `STAGING_PARITY_DB_URL`;
  - the parity-step self-checks move to `<target>.txt` and `mask-error.mjs`;
  - "every third-party action pinned" widens to every action;
  - "sdlc/releases/README.md says No release is possible until staging exists" is replaced by AC-7's checks;
  - "README Vercel setup waits for 00b" becomes "Vercel's production branch is `vercel-production`".
- `fixtures/guard.spec.ts`: the `guardBuild` case "E2E_BASE_URL is set … remote app targets come in 00c" becomes the `guardDeployed` cases. The run-scope skip messages name `local, dev or staging`.
- `tests/tools/playwright-projects.test.mjs`: the project lists per target (prod: smoke only; staging: plus `csp`).
- `tests/tools/regression-summary.test.mjs`: the "Failed tests" expectations that today list a failed hosted test twice.

## Non-functional requirements
- **Security:**
  - no service key or parity URL outside the steps named in FR-1.4;
  - no `PROD_*` secret exists;
  - the prod job has no secrets;
  - the bypass secret (if Q-A = a) never reaches Supabase or a log;
  - `find-preview.mjs` and `row-counts.mjs` never print tokens or keys;
  - `<target>.error.txt` is masked (N3);
  - CSP as FR-6.
- **Privacy:** fixtures stay made-up with `@example.test`. Staging holds made-up data only. Evidence holds no email except `regression@pulsebay.in` (allow-listed as in 00b), and no key, token, password or IP.
- **Reliability:**
  - one lane per target;
  - `retries: 0` stays;
  - the reference start retries only on "address already in use";
  - Preview discovery times out at 15 minutes with a clear message;
  - staging is checked for being up before any test, as dev is.
- **Performance:** both speed rows stay under 3 s on staging. The PR CI median stays at 10:00 or less; the reserve-ports step adds under 1 s.
- **Cost:**
  - the staging runs add about 2 × 20 = 40 Actions minutes a week (about 175 a month), inside the budget set in 00b;
  - Vercel Pro builds one Preview per push, about 1 minute each;
  - Supabase staging stays on the free plan, and the twice-weekly runs keep it from pausing.
- **Accessibility:** no UI change.

## Data model changes
None. There is no migration and no schema lock. `parity_reader` on staging is created by hand, as on dev (step C).

## Existing code affected
| Area | Files | Today's coverage |
|---|---|---|
| Regression workflow | `.github/workflows/regression.yml` | `repo-config.test.mjs` (00b AC-7 blocks) |
| PR CI | `.github/workflows/ci.yml` (pins, bumps, reserve step, start retry) | `repo-config.test.mjs` N5, N6; every PR run |
| Summary | `scripts/regression-summary.mjs` | `regression-summary.test.mjs` |
| New scripts | `scripts/{find-preview,hosted-gate,mask-error,row-counts}.mjs`, `scripts/local-e2e.sh` | new tool tests |
| Vercel config | `web/vercel.json` | none today; FR-6 tests |
| npm scripts | `web/package.json` (`test:e2e:local` only) | `repo-config` N9 (the `test:hooks` line must stay as is) |
| Hook | `.claude/hooks/production-gate.mjs` | `production-gate.test.mjs` |
| E2E harness (tester) | `helpers/{env,parity}.ts`, `fixtures/{guard,guard.spec,run-scope.teardown}.ts`, `fixtures.setup.ts`, `playwright.config.ts`, `smoke/smoke.spec.ts`, new `smoke/headers.ts`, new `guards/headers.spec.ts`, new `csp/csp.spec.ts`, `hosted/hosted.spec.ts` (SMTP target) | `guards` project; `playwright-projects.test.mjs` |
| Docs | `README.md` (Vercel, staging, nightly, local e2e), `sdlc/releases/README.md` | `repo-config` AC-10/AC-11 blocks |

Not touched: migrations, `seed.sql`, `config.toml`, `supabase/functions/**`, `web/src/**` (no app code change), and every spec under `web/e2e/specs/` (if Q-A = b).

## Backward compatibility & data migration
- **Dev:** the nightly's interface is unchanged: cron, 11 row names, artifact names, `dev.txt` and `dev.error.txt`, failure email. New behaviour: it can now fail on a missing hosted row (N1), which is the intent.
- **Scheduled-run emails** go to whoever last changed a `cron:` line. 00c's commit adds the staging cron. Commits are authored under Sankar's git identity, so the merge keeps him as the recipient. The verifier checks `git log -L` after merge, as README describes.
- **Vercel:** the first push after connecting creates Previews only. Production stays empty until the R1a `vercel promote`, which needs the Production env vars set first (release step 6 gains that line).
- **Local:** `npm run test:e2e` with no env behaves as today. The new script is opt-in.
- No data migration.

## API / interfaces
- **Workflow:** `regression.yml` inputs `target ∈ {dev, staging, prod}` and `smoke_only: boolean`. Artifacts are `regression-evidence-<target>[-smoke-only][-attempt-<n>]`.
- **Secrets:** `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_PARITY_DB_URL` (and `VERCEL_AUTOMATION_BYPASS_SECRET` only if Q-A = a).
- **E2E env:**
  - `E2E_TARGET ∈ {local, dev, staging, prod}`;
  - `E2E_BASE_URL` (remote, staging or prod only);
  - `E2E_EXPECT_VERCEL_HEADERS=1`;
  - `E2E_CSP_REPORT_ONLY=1` (phase 1 only);
  - `E2E_EXPECT_APP_ENV ∈ {staging, production}`;
  - unchanged: `E2E_SUPABASE_URL`, `E2E_ANON_KEY`, `E2E_SERVICE_ROLE_KEY`, `E2E_PARITY_DIR`.
- **Deployed app:** `/build-target.json` (`{ supabaseUrl, appEnv }`) is now a public interface on every deployment. It holds only the Supabase origin, which is public in the bundle anyway.
- **Scripts:**
  - `find-preview.mjs --repo --sha [--timeout --interval --out]`;
  - `hosted-gate.mjs --file --expect`;
  - `mask-error.mjs` (stdin to stdout);
  - `row-counts.mjs snapshot --out | compare <a> <b>`;
  - `regression-summary.mjs --hosted-json <path>` (new flag);
  - `npm run test:e2e:local [-- <playwright args>]`.

## Owner steps (Sankar)
Order: **A → B → D → C → E.** D comes before C because staging's sign-in address (the Vercel alias) is needed for C. Never paste a password, key or connection address into a chat with Claude.

**A. Create the staging project** (Supabase dashboard; about 15 minutes)
1. Sign in at supabase.com with the Gmail account that owns `pulsebay-cc-dev`. Open the organisation's project list. Only dev should be active, because the free plan allows two active projects. If another free project is active, pause it first.
2. Open dev → **Settings → General**, and note its **Region** (Q-C).
3. **New project:**
   - name `pulsebay-cc-staging`;
   - region the same as dev's;
   - database password: click **Generate a password**, then save it in your password manager;
   - if a "Security" or "Advanced" section offers **Enable automatic RLS** (or similar), **untick it**.

   Then **Create new project**, and wait until it says the project is ready.
4. **Settings → API** (Data API settings): check that **Max rows** is 1000 or more. Leave it at the default 1000.
5. **Settings → General:** copy the **Project ID** (the 20-letter ref). Send only that to Claude: it isn't a secret, and Claude adds it to the guard and the CSP.

**B. Build staging from the migrations** (Terminal; about 20 minutes). This uses a second folder, so your dev link never moves.
```bash
cd ~/projects/pulsebay-command-centre                                # the project folder (linked to dev)
git fetch origin                                                     # latest from GitHub
git worktree add --detach ../pulsebay-cc-staging origin/main         # a second folder for staging, at main's latest commit
cd ../pulsebay-cc-staging                                            # work there from now on
supabase link --project-ref <staging-ref>                            # links only this folder; asks for the staging database password
cat supabase/.temp/project-ref                                       # must print the staging ref, not jaqwsprupfztbsondmpc
supabase migration list --remote                                     # every file shows on the left, nothing on the right yet
supabase db push --remote --dry-run                                  # lists every migration file; nothing runs
supabase db push --remote                                            # builds staging; check the project name, then answer Y
supabase migration list --remote                                     # every migration now on both sides
supabase functions deploy admin --project-ref <staging-ref>          # the admin function on staging
cd ~/projects/pulsebay-command-centre                                # back to the main folder
cat supabase/.temp/project-ref                                       # must still print jaqwsprupfztbsondmpc (dev)
```
Then, in staging's **SQL editor**:
1. paste the whole of `supabase/seed.sql` and click **Run**;
2. check that the auto-enable-RLS function is not there:
   ```sql
   select count(*) from pg_proc where proname = 'rls_auto_enable';    -- expect 0
   ```
   If it prints 1, run the four lines from 00b FR-9 step 8 (README, "Owner set-up for dev") against staging.

Later releases update staging from the same folder:
```bash
cd ~/projects/pulsebay-command-centre/../pulsebay-cc-staging         # the staging folder
git fetch origin && git checkout --detach origin/main                # the commit being released
supabase db push --remote --dry-run                                  # check what will run
supabase db push --remote                                            # run it
```

**D. Vercel** (dashboard plus two Terminal lines; about 30 minutes)
1. Create the project without deploying anything. Importing from the dashboard would build `main` as Production at once.
   ```bash
   cd ~/projects/pulsebay-command-centre                             # the project folder
   npx vercel@latest login                                           # sign in to the Pro account in the browser
   npx vercel@latest project add pulsebay-cc                         # creates an empty project; deploys nothing (add --scope <team> if you have more than one team)
   ```
   The production-gate hook does not apply to your own Terminal, and neither command deploys.
2. vercel.com → project `pulsebay-cc` → **Settings**:
   - **Build and Deployment:** Framework Preset **Vite**; Root Directory `web`; Install Command `npm ci`; Build Command `npm run build`; Output Directory `dist`; Node.js Version **22.x**. Save.
   - **Environments → Production → Branch Tracking:** set the branch to `vercel-production`, then Save. Never create a branch with that name.
   - **Environment Variables:** add three, each ticked for **Preview only**: `VITE_SUPABASE_URL` (staging's Project URL from Supabase → Settings → API), `VITE_SUPABASE_ANON_KEY` (staging's anon public key) and `VITE_APP_ENV` = `staging`. Add nothing for Production.
   - **Deployment Protection:** if Q-A is (b), set **Vercel Authentication** to **Disabled**. If Q-A is (a), keep it on **Standard Protection**, then **Protection Bypass for Automation → Add**, and copy the secret for step E.
   - **General → Vercel Toolbar:** set **Preview** to **Off**.
3. **Settings → Git → Connect Git Repository:** pick `pulsebayai/pulsebay-command-centre`, and allow Vercel's GitHub app on that repo if asked. Leave the other Git settings at their defaults.
4. Tell Claude "Vercel connected". Claude pushes nothing to `main`. The first Preview of `main` appears after your next merge, or Claude can show it on a feature branch's push. Then open **Deployments**: every entry must say **Preview**.
5. Copy the `main` branch's alias from any `main` Preview (Deployments → the deployment → **Domains**, the `…-git-main-….vercel.app` one). That is the staging address. Send it to Claude; it isn't a secret.

**C. Staging settings** (dashboard; about 30 minutes). Repeat README "Setup" step 2 on staging, with these values:
1. **Authentication → Sign In / Providers → Email:** Email on; **Allow new users to sign up: off**; OTP expiry `600`; OTP length `6`.
2. **Authentication → Multi-Factor:** TOTP enabled.
3. **Authentication → Emails → Templates → Magic Link:** paste `supabase/auth-email-template.html` and its subject.
4. **SMTP for staging** (intent Q8: separate credentials). AWS console → **SES** (Mumbai) → **SMTP settings → Create SMTP credentials**, name `pulsebay-cc-staging-smtp`. This creates its own IAM user, so it can be revoked on its own. Then in Supabase → **Authentication → Emails → SMTP settings**: host `email-smtp.ap-south-1.amazonaws.com`, port `587`, the new username and password, sender `hi@mail.pulsebay.in`, name `Pulsebay Command Centre (staging)`.
5. **Authentication → URL configuration:** Site URL = the staging alias from D5.
6. **SQL editor:** point the app's links at staging (replace `<alias>` with the address from D5, keeping the quotes):
   ```sql
   update public.settings set value = '"https://<alias>"'        where key = 'app_url';
   update public.settings set value = '"https://<alias>/portal"' where key = 'portal_url';
   ```
7. **`parity_reader`** (as on dev):
   - in Terminal, `openssl rand -hex 32`, and keep the output in your password manager;
   - in staging's SQL editor, the five lines from README "Owner set-up for dev" step 3.2, with that password;
   - **Connect → Session pooler:** copy the address, change the user to `parity_reader.<staging-ref>`, put the password in, and add `?sslmode=require` at the end. You'll paste it in step E.
8. **Your own sign-in on staging:** create your login as in README step 3 (**Authentication → Users → Add user**, `sankar@pulsebay.in`, Auto confirm), open the staging alias, sign in and set up an authenticator. Raja can be added the same way when he needs it.
9. **Invite `regression@pulsebay.in`** from staging's **Team → Invite**: name "Regression mailbox", role **Landlord**, location **HQ** only. You don't need to finish its sign-in.

**E. GitHub secrets** (Terminal; about 10 minutes). Each command asks for the value, so it never lands in your history.
```bash
cd ~/projects/pulsebay-command-centre                  # the project folder
gh secret set STAGING_SUPABASE_URL                     # staging's Project URL (https://<staging-ref>.supabase.co)
gh secret set STAGING_SUPABASE_ANON_KEY                # staging's anon public key
gh secret set STAGING_SUPABASE_SERVICE_ROLE_KEY        # staging's service_role key (Settings → API; secret)
gh secret set STAGING_PARITY_DB_URL                    # the parity_reader pooler address from C7
gh secret list                                         # the four STAGING_ names appear (values are never shown)
```
Only if Q-A is (a): also `gh secret set VERCEL_AUTOMATION_BYPASS_SECRET` (the secret from D2).

**F. Later, by Sankar only:**
- the phase-2 click-through (FR-6.3);
- the merge OK;
- at the R1a release: the Production env vars, `vercel promote`, the prod CSP host PR, and
  ```bash
  cd ~/projects/pulsebay-command-centre                                    # the project folder
  gh workflow run regression.yml --ref main -f target=prod                 # prod smoke only; the hook stops Claude from running this
  ```

## Proposed architecture changes (00c holds the architecture lock; applied on this branch at the closing docs step, after the spec gate and a rebase on `main`; decision-log rows dated at merge)
1. **Environments & deploy table:**
   - staging row becomes: `pulsebay-cc-staging` (Gmail account, ref `<staging-ref>`, same region as dev) | Vercel Preview of `main`: project `pulsebay-cc`, per-commit Preview URL for regression, branch alias `pulsebay-cc-git-main-<team>.vercel.app` for people | made-up only;
   - prod row's Web cell adds "reached only by `vercel promote` (a rebuild with Production env vars)".
2. **Deploy steps** gain:
   - "Vercel builds a Preview for every push. The production branch is `vercel-production`, which never exists and which the production-gate hook blocks, so `main` never deploys to production";
   - "Staging is changed only from Sankar's `../pulsebay-cc-staging` folder; the staging ref is not on Claude's allowed list".
3. **Release & regression policy:**
   - item 2 becomes "Nightly lanes":
     - dev at 02:00 IST;
     - staging Wednesday and Sunday at 03:00 IST, plus on demand before every release, dispatched by Claude or Sankar;
     - `regression.yml` targets `dev | staging | prod`;
     - staging tests the Vercel Preview of the tested `main` SHA, found through GitHub deployment statuses;
     - prod is a separate `prod-smoke` job with no secrets, started only by Sankar;
     - a missing or failed hosted row fails the run;
   - item 3(b) names `target=staging`;
   - item 3 adds "Production env vars set and the prod Supabase host added to the CSP before the first promote".
4. **Cross-cutting rules, UI or security:** "`web/vercel.json` carries an enforced CSP (`default-src 'none'`, scripts and styles `'self'` only, `connect-src` naming each Supabase host). A new external origin is added to the CSP in the same PR, test first. `/build-target.json` is public on every deployment (Supabase origin and app env only)."
5. **Known debt:**
   - strike "No CSP header in `vercel.json`" (fixed in 00c);
   - strike "Hosted `service_role` grants" (fixed in 00b; stale);
   - add "`connect-src` lists Supabase hosts by name | medium | smoke header check | the prod host is added in the R1a release PR; S3 uploads (1b) and any monitoring add theirs, test first";
   - add "Supabase CLI ports 54321–54329 lie inside Linux's ephemeral port range on GitHub runners | low | repo-config | both workflows reserve 54320–54329 before any network step; the reference stack leaves Mailpit out; a start retries once on 'address already in use'";
   - add "Prod smoke can't run until R1a (no `cc.pulsebay.in` app) | low | guard tests and the staging rehearsal | first real run at R1a release step 7";
   - add "Local e2e (`npm run test:e2e:local`) overwrites `web/dist` with a local-stack build | low | — | run `npm run build` before `test:smoke` against dev".
6. **Decision log rows** (dated at merge):
   - "Vercel production branch is `vercel-production`, never pushed; production only by `vercel promote` | Vercel needs a production branch; `git.deploymentEnabled` would stop `main`'s Previews; an ignored build step leaves cancelled Production deployments | 00c";
   - "CI finds the Preview through GitHub deployment statuses with `GITHUB_TOKEN` | no Vercel token in CI; per-commit URL | 00c";
   - "Repository secrets with target prefixes; no `PROD_*` secret; prod smoke reads the Supabase origin from `/build-target.json` | GitHub environments need a paid plan for private repos; the prod job holds nothing | 00c";
   - "CSP report-only on staging, then enforced in 00c after one clean run and a click-through; violations detected by the `securitypolicyviolation` event | 00b decision 6; no reporting endpoint without Sentry | 00c";
   - "Preview protection: <Q-A outcome> | <reason> | 00c";
   - "Staging regression Wednesday and Sunday 03:00 IST; Claude may dispatch staging runs; prod smoke only by Sankar (hook R12) | cost; keeps the free project awake | 00c";
   - "Local e2e via `supabase --workdir` on a temporary copy of `supabase/` | never touches `supabase/.temp` | 00c".
7. **CLAUDE.md** (oversight file: proposed to Sankar in the docs PR on `main`, not edited here): the e2e verification line becomes "`cd web && npm run test:e2e:local` → all pass (workstation; CI runs `npm run test:e2e` on every PR)".

## Risks & areas of concern
- **Port 54324 on the runner (the 2026-12-11 failure).** [Likely] cause:
  - GitHub's Ubuntu runners use the kernel's default ephemeral port range, 32768–60999 (as on this workstation). All of the Supabase CLI's default host ports (54321–54329) sit inside it.
  - `regression.yml` starts the reference in the background on purpose, so it overlaps `npm ci`, the Playwright download and the Docker image pulls, which open hundreds of outbound connections.
  - If one of them holds local port 54324 when Docker publishes Mailpit's port, the bind fails with "address already in use". That matches the log: the database and migrations 1–9 were up, and the Mailpit container came later.
  - Nothing else on a fresh runner listens on 54324. [Uncertain] I can't read the runner's port table after the fact.

  FR-4 N8 removes the cause (reservation), removes the exposure for the reference (no Mailpit), and absorbs any other transient (one retry). AC-5's planted-listener proof shows the reference no longer needs that port. `ci.yml`'s e2e job has the same exposure and gets the reservation and the retry.
- **Vercel facts not provable from here** [Likely]:
  - the exact `environment` naming on GitHub deployments (FR-2 accepts both forms);
  - that a dashboard "Connect Git Repository" doesn't itself start a Production build (step D4 checks the Deployments list; if one appears, delete it and note it in the evidence);
  - that `vercel promote` of a Preview rebuilds with Production env vars (Vercel docs say so; confirmed at R1a).
- **Speed on staging** goes through Vercel's CDN plus a US runner to a Mumbai database. [Likely] it is similar to dev's 1.6–1.9 s medians. A fail is handled by 00b's rule: never loosen silently; Sankar decides.
- **CSP surprises:** Vite or React output that injects an inline style or script, or a future dependency that does. Phase 1 (report-only) exists to find these without breaking staging. A finding goes to the architect, and `'unsafe-inline'` is never added without Sankar's OK.
- **Report-only header and the browser:** if Chromium didn't fire `securitypolicyviolation` for report-only, phase 1 would see nothing. The `guards` project can't prove that. The first staging run includes a deliberate check: `csp.spec.ts` appends one inline `<script>` element in a page under the real header and asserts that exactly one `script-src` event is recorded, then clears it. That proves the listener works on the real header, in either phase.
- **Prod-rules rehearsal and concurrent use:** the row counts compare whole tables, so Sankar clicking on staging during the rehearsal would show as rows created. The rehearsal is dispatched when he isn't using staging. It takes about 6 minutes.
- **Free Supabase limits:** two active projects per organisation, and pausing after about a week. The twice-weekly runs prevent pausing. The "Check staging is up" step fails clearly if it has paused.
- **Parallel work with 05–07:** the shared files are `smoke.spec.ts`, `playwright.config.ts`, `guard.ts`, `guard.spec.ts`, `repo-config.test.mjs` and `regression.yml`. Whichever merges second rebases and re-runs the full suite. 05 is likely to add a smoke route, so the tester keeps smoke changes additive.
- **Scheduled-run email recipient** changes if someone else's commit last touched a `cron:` line (see Backward compatibility).
- **Out-of-repo drift:** Vercel settings (production branch, protection, toolbar) aren't in code. AC-2's evidence and the release checklist ("Vercel production branch is still `vercel-production`") are the controls.

## Out of scope
As in the intent, plus:
- a Vercel API token in CI;
- GitHub environments;
- a CSP reporting endpoint;
- trimming more services from the reference stack beyond Mailpit (it would need a parity proof);
- moving the dev job to the Vercel Preview (dev keeps the runner build, so the nightly doesn't depend on Vercel);
- Sentry or other error monitoring (roadmap "Later").

## Test strategy (hooks for the tester; the tester owns this section)
Per AC, what must exist first. Exact cases are the tester's.
- **AC-1:** `playwright-projects.test.mjs` (staging project set); FR-3 guard cases; then the staging dispatch evidence.
- **AC-2:** `production-gate.test.mjs` (FR-9 cases); the `gh api` evidence read.
- **AC-3:** `guards/headers.spec.ts` (planted sets); smoke test 5; `csp.spec.ts` incl. the inline-script self-check; repo-config `vercel.json` byte checks.
- **AC-4:** guard and child-run cases (prod); repo-config `prod-smoke` job cases; `row-counts.test.mjs`; the rehearsal dispatch.
- **AC-5:**
  - N1: `hosted-gate.test.mjs`, the `--hosted-json` cases and the proof-branch dispatches (rename; planted fail);
  - N2: summary cases;
  - N3: `mask-error.test.mjs`;
  - N4, N7, N8: repo-config;
  - N8: a proof-branch dispatch with a planted listener on 54324 (`python3 -m http.server 54324 --bind 0.0.0.0 &` before the reference start).
- **AC-6:** `local-e2e.test.mjs` (static); the verifier's workstation run.
- **AC-7:** repo-config AC-10 and AC-11 replacements.
- **AC-8:** the full suite; the PR median; the dev nightly through the feature.
- **Which tests join regression:**
  - everything in `guards`, `tests/hooks` and `tests/tools` runs on every PR;
  - smoke test 5 and `csp` run on staging (and smoke test 5 on prod);
  - prod-safe: smoke only, as today.

## Estimate
About **8.5 build days** if Q-A is (b), or 9.5 if (a), plus Sankar's 3–4 hours for A–E:
- N1–N4, N7, N8 and the bumps: 1.5 days;
- local e2e: 0.5 day;
- the hook: 0.5 day;
- harness targets, `guardDeployed`, Preview discovery and prod guard: 2.5 days;
- headers, CSP checker, `csp` project, report-only then enforced: 1.5 days;
- row counts and the rehearsal: 0.5 day;
- the first green staging run, evidence and fixes: 1 day;
- docs and review: 0.5 day.

Work that needs staging waits for A–E, so N1–N8, local e2e, the hook and the pure checkers are built first.
