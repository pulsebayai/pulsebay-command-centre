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
  - **Amended by T10 (2026-12-21):** Vercel accepts only a production branch that exists, so `vercel-production` now exists at a fixed commit and is never pushed. The rest of T1 stands: `main` builds Previews only, and production is reached only by promoting a Preview.
- **T2 Finding the Preview URL: GitHub's deployment statuses, which Vercel posts.** For the commit under test, `scripts/find-preview.mjs` lists `GET /repos/{repo}/deployments?sha=<sha>`. It keeps only deployments whose `environment` matches `^Preview\b`, which covers both "Preview" and "Preview – pulsebay-cc", and never matches `Production`. It reads the latest status of each and returns the `environment_url` of a `success`. The URL is the **per-commit** deployment URL (`https://pulsebay-cc-<hash>-<team>.vercel.app`), so the run tests exactly the commit it checked out, never the moving branch alias. It needs only `GITHUB_TOKEN` with `deployments: read`, and no Vercel token. It polls every 15 s for up to 15 minutes.
  - **Amended at Stage 5 (2026-12-23, review I1 and N2).** The real per-commit URL is `https://pulsebay-<9 characters>-pulsebay-ai.vercel.app` [Certain: all 21 success statuses on this repo, read 2026-12-23, every one created by `vercel[bot]`]. `find-preview.mjs` trusts only records created by `vercel[bot]`, accepts only an exact `https://*-pulsebay-ai.vercel.app` origin and emits the parsed origin; workflows pass it to the shell only through step `env` (FR-1.3.17). The team suffix alone is not a trust boundary (anyone can name a Vercel project `x-pulsebay-ai`); the creator check is. The suffix narrows the hosts the harness will type fixture sign-in codes into.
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
- **T10 The production branch `vercel-production` exists at a fixed commit and is never pushed; three guards keep Production empty until the R1a promote** (2026-12-21, after owner step D; replaces T1's "a branch that never exists"; Sankar's part is Q-D).
  - **Facts found in step D:**
    - Vercel refuses a production branch that isn't on GitHub. `PATCH /v9/projects/pulsebay-cc/branch` answered 400 "Branch "vercel-production" not found in the connected Git repository", and the dashboard lists only existing branches. So today the production branch is `main`: `main` gets no Preview and no `…-git-main-…` alias, and a merge would build Production.
    - A new project's **first deployment is always Production**, whatever branch it comes from, and a cancelled or failed first deployment still counts as the first (Vercel docs, "Environments" › "First deployment"). Every design therefore has one Production record. The aim is that it is cancelled and never served.
    - "Promote to Production" of a Preview **rebuilds** it with the Production environment variables: "Vercel rebuilds the deployment with your Production environment variables, then assigns your production domains to it. Your Preview variables aren't used in the production build" (Vercel docs, "Environments" FAQ; "Promoting Deployments": "promote a preview deployment to production through a complete rebuild").
    - The Ignored Build Step decides "whether a Git deployment should build". Exit 0 cancels the deployment (state `CANCELED`), and "canceled builds are counted as full deployments". A dashboard **Redeploy** applies it unless "Use project's Ignore Build Step" is unticked (Vercel docs, "Project settings" › "Ignored Build Step"). The docs don't say whether a promote rebuild runs it [Uncertain].
    - `git.deploymentEnabled` in `vercel.json` names "branches that should not trigger a deployment upon commits"; a disabled branch creates no deployment at all (Vercel docs, "Git configuration"; the "Commits not triggering deployments" troubleshooting list).
  - **Design:**
    1. **The branch.** Sankar creates `vercel-production` once, from his own Terminal, at the commit `main` points to that day (owner step D4). It is Vercel's production branch from then on. Nobody pushes, moves, renames or deletes it. Every other branch, `main` included, builds Previews, so `main` has its `pulsebay-cc-git-main-<team>.vercel.app` alias again (Q-B, D6) and every `main` SHA has a per-commit Preview for FR-2.
    2. **Guard 1, the hook (FR-9, unchanged).** Claude can't push to, create, move, rename or delete `vercel-production`, and can't run `vercel --prod`, promote, rollback or alias (R5). GitHub's free plan has no branch protection for this private repo, so the hook is the GitHub-side control for Claude, and Sankar's habit is the control for him.
    3. **Guard 2, in the repo.** `web/vercel.json` gains `"git": { "deploymentEnabled": { "vercel-production": false } }`. A push of any commit carrying it to `vercel-production` creates no deployment. `main` and every other branch stay enabled. It is checked by repo-config, so unlike a dashboard setting it can't drift unseen. It doesn't cover the branch's own fixed commit, which predates it, but that commit is never re-pushed. `vercel.json` must not carry `ignoreCommand`: it would override guard 3.
    4. **Guard 3, the dashboard Ignored Build Step** (set by the orchestrator on 2026-12-21: cancel whenever `VERCEL_ENV` is `production`). It **stays until R1a release step 6**. It cancels the project's first deployment, which Vercel always makes Production (D4 expects it), and any other Production build before R1a, from any source. At R1a step 6, **before** the promote, Sankar sets it back to **Automatic**. The promote rebuild runs with `VERCEL_ENV=production`, and the docs don't say whether the step applies to it. If he forgets, the promote shows "Canceled" and production keeps serving what it served before: it fails safe. After R1a, guards 1 and 2 remain.
    5. **Releases** are unchanged from T1: Sankar promotes the `main` Preview that the staging run tested. That is a rebuild with Production env vars, so prod smoke (release step 7) checks the served build.
    6. **The one Production record** is the project's first deployment, cancelled. AC-2 counts it explicitly and allows no other.
    7. **Claude's Vercel access.** Step D1's `vercel login` ran on the workstation Claude uses, so Claude's shell holds Sankar's Vercel team login. The hook blocks R5's production commands, but not settings writes (`vercel env add … production`, `vercel git`, `vercel api` or `curl` to `api.vercel.com`), and those could move the production branch, clear guard 3 or add Production env vars. Claude needs no Vercel access after step D: Preview discovery reads GitHub (T2). So step D ends with `vercel logout` (Q-D). If Sankar prefers to keep the login, a known-debt row records it and review 9c checks it.
  - **Rejected:**
    - **Keep `main` as the production branch, with the ignore step for good.** Every merge would record a cancelled Production deployment, so AC-2 could never hold. `main` would get no Preview, so the Wednesday and Sunday staging runs and S3 would have nothing to test (FR-2 would time out), and the staging alias would have to come from a `staging` branch that someone pushes after every merge. The release would then be a Redeploy of `main` with the ignore step unticked, which is a Production build of a commit that staging never ran, not a promote of the tested Preview.
    - **Create the branch, select it, then delete it.** This is undocumented. If Vercel quietly fell back to its default (`main`), merges would build Production with no sign until the next deployment.
    - **A custom environment tracking `main`** (Pro includes one). GitHub's environment name would change, so FR-2's `^Preview` filter would need rework. Promoting from a custom environment isn't documented. It still needs an existing production branch.
    - **Git disconnected, with CLI deploys from CI.** It needs a Vercel token in CI (out of scope).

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
- **Q-D (new, 2026-12-21; T10): the Vercel production branch.** Vercel only lets the production branch be a branch that exists on GitHub. Until this is settled, a temporary setting cancels every Production build, and `main` gets no staging copy.
  - **(a) Recommend:**
    - You create the branch `vercel-production` once, from your Terminal, at `main`'s latest commit, and choose it as Vercel's production branch (owner step D4, about 5 minutes). Never push to it.
    - What you'll see: a branch called `vercel-production` in GitHub's branch list, which stays untouched, and one entry in Vercel's Deployments marked **Production · Canceled**. That entry is the project's first deployment: Vercel always makes a project's first deployment Production, and the temporary setting cancels it.
    - At the R1a release you have one extra click before promoting: Ignored Build Step → Automatic.
    - You also run `npx vercel@latest logout` at the end of step D, so Claude holds no Vercel login. You log in again at R1a to promote.
  - (b) Keep `main` as the production branch, with the temporary setting for good. Not recommended:
    - every merge leaves a cancelled Production entry;
    - `main` has no staging copy, so the twice-weekly staging runs can't test `main`;
    - the release would build `main` straight to production rather than promote the copy that staging tested.
  - If you want to keep the Vercel login on the workstation, say so. It is then recorded as a known risk, and the reviewer checks it.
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
- Given step D is done as T10 describes (the first-deployment id and commit and the `vercel-production` commit recorded at D4), and `main` has moved at least once after that, then:
  - Vercel's deployment list has **exactly one** Production entry: the project's first deployment, state **Canceled**, with the id recorded at D4. Every other entry is Preview. (Vercel always makes a new project's first deployment Production, so "0" is impossible under any design; T10.)
  - In GitHub's deployments for this repo, every deployment whose `environment` matches `^Production` is for the D4 first-deployment commit, and none has a `success` status. [Likely] Vercel records the cancelled one there too; zero is also a pass.
  - `git ls-remote origin vercel-production` prints the commit recorded at D4. The branch has not moved.
  - Sankar's description of the dashboard: the production branch is `vercel-production`; the Ignored Build Step is still the 2026-12-21 guard (until R1a step 6); `vercel.json`'s `git.deploymentEnabled` is in the deployed commit (it is in the repo).
  - Evidence: the `gh api` output (environment, SHA, newest state; no URLs), the `ls-remote` line and the dashboard description, in `evidence/no-production-<date>.md`.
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
- README's Vercel section matches T1 as amended by T10, and step D: `vercel-production` exists at a fixed commit and is never pushed; Production env vars and the Ignored Build Step change wait for R1a.
- `sdlc/releases/README.md` step 6 lists, before the promote: the Production env vars, the prod Supabase host in the CSP, and Ignored Build Step → Automatic (T10 guard 3).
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
   3. Checkout (`persist-credentials: false`), then setup-cli, then the **reference start** (background, FR-4 N8 command and retry). setup-cli, the reference start, step 6 and step 7 are skipped on a staging `smoke_only` run (`if: ${{ !(env.TARGET == 'staging' && inputs.smoke_only) }}`, Stage 5 N1): the rehearsal reads no parity URL and starts no reference stack. A dev dispatch with `smoke_only` still runs them (it ignores `smoke_only`).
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
       - `--base-url "$SUMMARY_BASE_URL"`, with the step's env `SUMMARY_BASE_URL: ${{ steps.preview.outputs.url || 'http://127.0.0.1:4173' }}` (the Preview URL on staging, `http://127.0.0.1:4173` on dev). The `smoke_only` summary step uses `SUMMARY_BASE_URL: ${{ steps.preview.outputs.url }}` the same way (Stage 5 I1);
       - `--job "db=not run (SQL checks never run against hosted projects)"`;
       - the 11 `--hosted-row` names, unchanged and in the same order (not passed when `smoke_only`);
       - new: `--hosted-json web/test-results/hosted-rows.json`.
   15. Upload evidence (unchanged name rule; on `smoke_only` the name gets the suffix `-smoke-only`).
   16. **Hosted-row gate** (N1; `if: always() && !smoke_only`): `node scripts/hosted-gate.mjs --file web/test-results/hosted-rows.json --expect 11`.
   17. **No `${{ }}` inside any `run:`** in any workflow (Stage 5 I1). A value from an expression (a step output, an input, `env.*`) reaches the shell only through the step's `env` and a quoted `"$NAME"`. Step `name:`, `if:`, `env:` and `with:` may use expressions.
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
  - **only Vercel's records count** (Stage 5 I1): a deployment, and a status, whose `creator.login` is not exactly `vercel[bot]` is ignored before the newest status is chosen. A forged status (anyone with `deployments: write`) is neither picked nor able to turn a run red;
  - **success:** a `success` status whose raw `environment_url` matches exactly `^https://[a-z0-9][a-z0-9-]*-pulsebay-ai\.vercel\.app/?$` (lower case, the team `pulsebay-ai` suffix, no path, query, fragment, port, user, quote, `$`, backtick or newline; Stage 5 I1 and N2) → print `new URL(raw).origin`, write it to `--out`, write `url=<origin>` to `$GITHUB_OUTPUT`, exit 0. Anything else is "not an https://*-pulsebay-ai.vercel.app address; ignored" and polling goes on;
  - **build failed:** `failure` or `error` → exit 1 with "Vercel's Preview build for <sha7> failed (state <s>): see the deployment on Vercel";
  - **no Preview yet:** none found → keep polling; at the timeout, exit 1 with "No Preview deployment for <sha7> after <n> minutes. Is Vercel connected (owner step D)?".
- It never prints the token. It prints only the deployment ids, the environments (always through `JSON.stringify`), the states (one of GitHub's `error`, `failure`, `inactive`, `in_progress`, `queued`, `pending`, `success`, else `unknown`) and the final origin, so no API value can start an output line with `::` (a workflow command).
- **Test hooks:** a fake `fetch` (injected through a test-only module export) with recorded JSON shapes:
  - success first time;
  - pending then success;
  - a `Production` deployment for the same SHA only, which must not be picked;
  - "Preview – pulsebay-cc" naming;
  - failure state;
  - a non-`vercel.app` or `http:` URL refused;
  - (Stage 5) the shell and `$GITHUB_OUTPUT` payloads, other teams' hosts, upper case, paths, a trailing newline; statuses and deployments not created by `vercel[bot]`; environment and state values carrying a newline and `::`;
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
     - requires `https:` and a host matching `^[a-z0-9][a-z0-9-]*-pulsebay-ai\.vercel\.app$` (for `staging`; the team suffix since Stage 5 N2, refusal "… is not an https://*-pulsebay-ai.vercel.app Preview"), or exactly `cc.pulsebay.in` (for prod smoke);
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
   - **Host rule under `E2E_TARGET=prod`** (smoke doesn't import `guard.ts`, so it holds its own copy; settled 2026-12-11, tester gap 7). Refused at load, before any page opens, unless all of these hold:
     - `E2E_BASE_URL` is `https:`;
     - its host is exactly `cc.pulsebay.in` or matches the FR-3.2 Preview rule, `*-pulsebay-ai.vercel.app` (the rehearsal runs prod rules against a Preview; Stage 5 N2). The refusal reads "E2E guard refused: under E2E_TARGET=prod, smoke runs only against https://cc.pulsebay.in or an https://*-pulsebay-ai.vercel.app Preview";
     - `E2E_EXPECT_APP_ENV` is set, to `production` or `staging`.

     `guardDeployed`'s "exactly `cc.pulsebay.in`" rule in FR-3.2 applies only to the data-writing projects, which never run under prod.
   - With `E2E_TARGET=prod` and a non-empty `E2E_SERVICE_ROLE_KEY`, it throws at load: "E2E guard refused: E2E_TARGET=prod must not carry a service key".
   - Adds the header test and CSP-violation listener of FR-6. Test 4's prod skip is unchanged.
6. **`helpers/parity.ts`:** reads `<target>.txt` and `<target>.error.txt` for `E2E_TARGET`, so dev's file names are unchanged. Every message that names the environment ("not applied on dev", "on dev only", "missing on dev", "dev manifest failed", and so on) uses the target's name instead. With `dev` or unset, the text stays byte-identical, so every existing `guards/parity.spec.ts` case passes unchanged (tester gap 3).
7. **`hosted/hosted.spec.ts`:** the SMTP row's guard allows `dev` and `staging`, and still throws for anything else.
8. **`speed/speed-data.setup.ts`:** its dev-only assertion becomes `isHostedTarget(e2eTarget())` ("the speed data is written only on dev or staging"). Without it, `speed-data` fails on staging and AC-1 can't pass (tester gap 6; also listed in FR-10).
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
- **N2 Failed tests listed once.** A hosted row adds "- hosted: <name>" to "Failed tests" **only when it is missing or skipped**. A failed (or timed-out or interrupted) hosted test is already listed by its full title from the project rows, so it is not added again. Skipped tests are not listed by the project rows, so a skipped hosted row needs its own line, or it would vanish (tester gap 1). Identical "suite: name" lines are also collapsed. The count in the heading is the count of unique lines.
- **N3 Masking.** New `scripts/mask-error.mjs` (stdin to stdout, never fails; on an internal error it prints "<error text withheld>"). It replaces, in this order:
  1. URLs `postgres(ql)?://…` → `<url removed>` (as today);
  2. `parity_reader.<20 lowercase letters or digits>` → `parity_reader.<ref>`;
  3. host names ending `.supabase.co`, `.supabase.com` or `.amazonaws.com`, and any `server at "<…>"` quoted host → `<host>`;
  4. IPv4 addresses → `<ip>`, and IPv6 addresses → `<ip>`. An IPv6 address is a run of hex groups joined by `:` that either contains `::` or has exactly 8 groups. So clock times such as `20:30:00` (three decimal groups, no `::`) are left alone (tester gap 8: tightened, with a case that a time stays unchanged);
  5. any remaining 20-character lowercase token preceded by `.` or `@` → `<ref>`.

  The parity step pipes the psql stderr through it into `<target>.error.txt`.
- **N4** The comment above `concurrency:` reads: "One run per target at a time. A run started while another is running waits. Only one run can wait per target: a newer waiting run replaces (cancels) an older waiting one." Nothing else changes.
- **N7 and the Node-24 bumps.**
  - Every `uses:` in `ci.yml` and `regression.yml`, `actions/*` included, is `owner/repo@<40-hex>  # vX.Y.Z`.
  - Each `actions/*` action moves to the latest release whose `action.yml` at that SHA declares `runs.using: node24`: `checkout`, `setup-node`, `cache`, `upload-artifact`, `download-artifact`.
  - `dorny/paths-filter` and `supabase/setup-cli` stay pinned. They are bumped only if their pinned release still declares `node20`.
  - The builder resolves tags with `gh api repos/<o>/<r>/git/ref/tags/<tag>`, dereferencing annotated tags, and lists each `<action> <tag> <sha> <runs.using>` in its log entry.
  - **Proof split (tester gap 9):** tests have no network, so repo-config checks only the shape (`owner/repo@<40-hex>  # vX.Y.Z` on every `uses:`, and one SHA per action across both files). The `runs.using: node24` proof is the verifier's one-off `gh api repos/<o>/<r>/contents/action.yml?ref=<sha>` read for each pinned action, logged in the session log. It is repeated only when a pin changes.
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
- The production branch is `vercel-production` (T1, T10). It exists on GitHub at the commit recorded at D4 and is never pushed, moved, renamed or deleted.
- **Ignored Build Step** (dashboard, T10 guard 3): cancel when `VERCEL_ENV` is `production`, from 2026-12-21 until R1a release step 6, then **Automatic**.
- `web/vercel.json` gains a top-level `"git": { "deploymentEnabled": { "vercel-production": false } }` (T10 guard 2; builder, step 6d). It has exactly that one key, and no `ignoreCommand` key.
- **Environment variables:**
  - Preview: `VITE_SUPABASE_URL` (staging URL), `VITE_SUPABASE_ANON_KEY` (staging anon key) and `VITE_APP_ENV=staging`;
  - Production: **none** until the R1a release.
- Vercel Toolbar off for Preview. It injects a `vercel.live` script, which the CSP would refuse.
- Deployment Protection as Q-A decides.
- `vercel.json` keeps the rewrite and the five headers byte for byte, and adds the CSP (FR-6) and the `git` key above.
- **Test hooks (tester, step 6a; T10):** a repo-config case that `vercel.json`'s `git` is exactly `{ "deploymentEnabled": { "vercel-production": false } }`, with no other branch or pattern and no `ignoreCommand` key. It has two negative controls, each planted in a copy: `"main": false` added, and an `ignoreCommand` added.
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
  - For auth users, it calls `GET /auth/v1/admin/users?page=1&per_page=1` and reads the total from the **`x-total-count` response header** (GoTrue's pagination header) after checking for status 200. A missing or non-numeric header is an error naming it; there is no fallback to counting the body (tester gap 4). [Likely] the local CLI 3.5.0 stack sends it. Before the test is written, the verifier records the real response headers once from the local stack into the fixture. If the header isn't there, it goes back to the architect, not to a guess.
  - It writes `{ table: count }`.
  - `audit_events` is the catch-all: every write function in the app records one.
  - **Limit (Stage 5 N5, accepted):** tables the hosted `service_role` can't read (04's approvals, 05's proposals, enquiries, the Settings lists) are not counted directly. A write to one shows only through `audit_events`, and smoke itself fails on any POST, PUT, PATCH or DELETE the browser sends to the Supabase origin. A migration that grants `service_role` select on a table adds it to this list, test first (architecture.md known debt).
- `compare <before> <after>` exits 1 on any difference, printing "<table>: <before> → <after>". Otherwise it prints "Row counts: 0 rows created or removed (10 tables)".
- **Test hooks:** a fake `fetch` (count parsing, a refused host with 0 calls, a missing `Content-Range`, which is an error), and compare cases.

### FR-8 Local e2e in one command (builder; `scripts/local-e2e.sh`, `web/package.json` script `test:e2e:local`)
- **Repo root:** the script finds the root from its own path (`root=$(cd "$(dirname "$0")/.." && pwd)`), never from `git rev-parse` or the current directory, and runs every step relative to it. It works from any folder and in the tester's hermetic copy (tester gap 5).
- The steps, `set -euo pipefail`:
  1. Refuse unless `docker info` works and `supabase --version` is 3.5.0.
  2. Refuse, before anything is copied or started, in either of these cases (checked in this order):
     - (a) a container named `supabase_*_pulsebay-command-centre` is **running** (`docker ps`). Sankar's own stack, or another worktree's, is never touched, and it holds the ports in `config.toml` that the scratch stack needs. Message (unchanged): `local-e2e: a local Supabase stack for this project is already running (<first name>). Stop it first; this script will not touch it.`
     - (b) any **container, running or stopped** (`docker ps -a --format '{{.Names}}'`), or any **volume** (`docker volume ls --format '{{.Name}}'`), is named `supabase_*_pulsebay-cc-local-e2e`. That is either another `local-e2e` run in progress (a second worktree or agent) or the leftovers of a crashed run. The script never removes them itself, because it can't tell the two apart and removing a live run's stack is exactly the 6e bug. Message, exactly (the first matching name, containers before volumes):

       `local-e2e: a scratch stack named pulsebay-cc-local-e2e already exists (<first name>). Another local-e2e run may be in progress; if none is, remove the leftovers with: docker ps -a --format '{{.Names}}' | grep -E '^supabase_.*_pulsebay-cc-local-e2e$' | xargs -r docker rm -f; docker volume ls --format '{{.Name}}' | grep -E '^supabase_.*_pulsebay-cc-local-e2e$' | xargs -r docker volume rm`

     Stacks of other projects (other names, other ports) are not checked. If one holds a port the scratch stack needs, `start` fails and the trap stops only the scratch project, which is safe.
  3. Record `sha256sum` of every file under `supabase/.temp` (or "absent").
  4. `scratch=$(mktemp -d)`, then copy `supabase/` there with `.temp` left out (`rsync -a --exclude .temp`, or `tar --exclude`).
  4a. **Scratch project name (added 2026-12-22, after the 6e volume loss).** In the scratch copy only, replace the `project_id` line of `"$scratch/supabase/config.toml"` with `project_id = "pulsebay-cc-local-e2e"` (one constant in the script, `scratch_project=pulsebay-cc-local-e2e`), then check that the file now holds exactly one `project_id` line and that it equals `project_id = "pulsebay-cc-local-e2e"`; otherwise refuse with `local-e2e: could not set project_id in the scratch config.toml.` before any `start`. Every container and volume the script creates, and every one the trap's `stop --no-backup` removes, is then named `supabase_*_pulsebay-cc-local-e2e`. They never share names with `pulsebay-command-centre`, so a stack left stopped with kept volumes (as the 05a tester's was) can't be reused or deleted. All other `config.toml` lines (ports included) stay byte-identical in the copy.
     - The repo's `supabase/config.toml` is **not changed**: it keeps `project_id = "pulsebay-command-centre"`, which CI's e2e job and Sankar's own checkout use. The script never writes to any file under `<root>/supabase/`.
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
  - the npm script exists;
  - the scratch `project_id` rewrite targets `"$scratch/supabase/config.toml"` only, and comes before the `start`.
- The real proof is the AC-6 run on the workstation (verifier). From 2026-12-22 that run also shows `docker ps -a` and `docker volume ls` filtered to `pulsebay-command-centre` identical before and after, with no `pulsebay-cc-local-e2e` name left afterwards.

### FR-9 Production-gate hook (builder; `.claude/hooks/production-gate.mjs`)
- **R1, R3 and R4:** a destination of `vercel-production`, `heads/vercel-production` or `refs/heads/vercel-production` counts exactly like `main`, including `gh api` ref creation (`POST …/git/refs` with that ref) and contents writes with `branch: vercel-production`.
- **New R12:** block when:
  - a `gh workflow run` (or `gh api … /actions/workflows/…/dispatches`) command carries `target=prod` in any form (`-f`, `-F`, `--field`, `--raw-field`, or JSON `"target":"prod"`);
  - or the inputs come as JSON on stdin (`gh workflow run … --json`). Blocked when the command text (including a piped `echo`, `printf` or heredoc) holds `"target"` and `"prod"` as a key and value pair, with any spacing. Also blocked: any `--json` dispatch of `regression.yml` whose stdin is a redirected file (`< file`) or comes from a command the hook can't read, since the hook can't see the file (tester gap 2).

  The message is the standard suffix: Sankar runs prod smoke himself.
- The allowed-refs list is unchanged: the staging ref is **not** added (intent Q5), so R6, R7, R9 and R11 block every staging `supabase` and `psql` command from Claude.
- **Test hooks:** new allowed and blocked cases in `tests/hooks/production-gate.test.mjs`:
  - `git push origin HEAD:vercel-production`, `git push -u origin vercel-production` (on a branch of that name), `gh api -X POST repos/o/r/git/refs -f ref=refs/heads/vercel-production`, each `target=prod` dispatch form, `echo '{"target": "prod"}' | gh workflow run regression.yml --json` and `gh workflow run regression.yml --json < in.json` are **blocked**;
  - `echo '{"target":"staging"}' | gh workflow run regression.yml --json` is **allowed**;
  - `gh workflow run regression.yml -f target=staging` and `-f target=dev` are **allowed**.
- **T10 note:** now that `vercel-production` exists on GitHub, deleting it matters too: Vercel's behaviour with a deleted production branch is undocumented. The hook already blocks `git push origin --delete vercel-production`, `-d` and `git push --delete origin vercel-production` (checked on 2026-12-21, exit 2). The tester pins those three as named block cases if the generated mirror doesn't already hold a `--delete` form. This is a characterization of current behaviour, not a red case.
- Add the new rules to architecture.md's known-debt "production-gate" line only if review finds a bypass.
- **Step 2 outcome (2026-12-21, applied to architecture.md at 8f, 2026-12-23):** gaps G1–G7, G9, G10, B1–B9 and F1–F3 were tested and fixed. Known debt, not blocked: a re-run of a prod-smoke run (G8; the hook can't see a run's inputs, and blocking re-runs would stop "Re-run failed jobs" on dev); a heredoc fed to `sh`/`bash`; `gh alias set m pr && gh m merge 5`; `createRef(input:$i)` with an unrelated `name:` literal. Deliberate over-blocks are listed in the same architecture.md row.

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
  - "README Vercel setup waits for 00b" becomes "Vercel's production branch is `vercel-production`, which exists at a fixed commit and is never pushed (T10)". The Test strategy's item 11 wording "must never be created" is superseded. The tester rewrites that line at 8b (flagged 2026-12-21).
- `fixtures/guard.spec.ts`: the run-scope skip messages name `local, dev or staging`, and `staging` moves from "skip" to "runs like dev". The `guardBuild` case for a set `E2E_BASE_URL` stays as it is (see the last item).
- `tests/tools/playwright-projects.test.mjs`: the project lists per target (prod: smoke only; staging: plus `csp`).
- `tests/tools/regression-summary.test.mjs`: the "Failed tests" expectations that today list a failed hosted test twice. Missing **and skipped** hosted rows add `- hosted: <name>`, and the 20-name cap counts unique lines.
- `speed/speed-data.setup.ts`: the dev-only assertion becomes dev or staging (FR-3.8).
- `hosted/hosted.spec.ts`: "SMTP check runs only against dev" becomes "only against dev or staging" (FR-3.7).
- `fixtures.setup.ts`: the `target === "dev"` check that `regression@pulsebay.in` is in the snapshot becomes dev or staging (FR-3.2).
- **Stage 5 (step 9c-fix; architect, 2026-12-23), each stricter or equally strict:**
  17. `tests/tools/find-preview.test.mjs`: the accepted `PREVIEW_URL` becomes `https://pulsebay-abc123def-pulsebay-ai.vercel.app` (the real shape, `pulsebay-<hash>-pulsebay-ai`); the old `…-example-team.vercel.app` value moves to the refused list. `fixtures/github/deployment.json` and `deployment-status.json`: `creator.login` becomes `vercel[bot]` (type `Bot`), as on all 21 of this repo's deployments and statuses read on 2026-12-23. No assertion changes.
  18. `fixtures/guard.spec.ts`: `PREVIEW_URL_EXAMPLE` becomes the `-pulsebay-ai` form; the `isDeployedHostAllowed` row `https://pulsebay-cc-git-feat-00c-team.vercel.app → staging true` becomes `false`, with `https://pulsebay-cc-git-main-pulsebay-ai.vercel.app → true` added; `PROD_HOST_REFUSED` and the staging refusal text name `https://*-pulsebay-ai.vercel.app`. Any other accepted-Preview constant (`PREVIEW` in `playwright-projects.test.mjs`) moves the same way if a host rule reads it.
  19. `smoke/smoke.spec.ts`: `PROD_HOST_REFUSED` text as FR-3.5 (harness).
  20. `tests/hooks/repo-config.test.mjs` › FR-10 item 7's `--base-url` check: the value is `"$SUMMARY_BASE_URL"` and the step env renders to the Preview URL on staging and `http://127.0.0.1:4173` on dev (same values as before, now through env). `tests/hooks/fixtures/regression-fr1.yml` follows FR-1.3 steps 3, 14 and 17.
- The tester's Test strategy, "Changes to existing tests", lists all 16 items (items 17–20 above are listed here only). Its item 13 (`guardBuild`'s refusal when `E2E_BASE_URL` is set) is **unchanged**: `guardBuild` keeps refusing, and `guardDeployed` gets new cases. That corrects this list's earlier wording.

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
- **Vercel:** the first deployment, from D4's branch creation or else the next push, is Production and is cancelled by guard 3 (T10). Every deployment after it is a Preview. Nothing is served in production until the R1a `vercel promote`. Before it, release step 6 sets the Production env vars, adds the prod host to the CSP, and sets the Ignored Build Step to Automatic.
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

**D. Vercel** (dashboard plus a few Terminal lines; about 30 minutes). **Status 2026-12-21:** D1–D3 are done, except the Toolbar, with these differences. The project is in the existing Pro team `pulsebay-ai`. The settings, protection off and the Preview env vars were set through Vercel's API and CLI. The orchestrator added the temporary Ignored Build Step guard: cancel when `VERCEL_ENV` is `production`. **D4 replaces the old "Branch Tracking" line** (T10).
1. Create the project without deploying anything. Importing from the dashboard would build `main` as Production at once.
   ```bash
   cd ~/projects/pulsebay-command-centre                             # the project folder
   npx vercel@latest login                                           # sign in to the Pro account in the browser
   npx vercel@latest project add pulsebay-cc                         # creates an empty project; deploys nothing (add --scope <team> if you have more than one team)
   ```
   The production-gate hook does not apply to your own Terminal, and neither command deploys.
2. vercel.com → project `pulsebay-cc` → **Settings**:
   - **Build and Deployment:** Framework Preset **Vite**; Root Directory `web`; Install Command `npm ci`; Build Command `npm run build`; Output Directory `dist`; Node.js Version **22.x**. Save.
   - **Build and Deployment → Ignored Build Step:** keep the guard (cancel when `VERCEL_ENV` is `production`) until R1a release step 6 (T10 guard 3).
   - (Branch Tracking moved to D4: Vercel needs the branch to exist first.)
   - **Environment Variables:** add three, each ticked for **Preview only**: `VITE_SUPABASE_URL` (staging's Project URL from Supabase → Settings → API), `VITE_SUPABASE_ANON_KEY` (staging's anon public key) and `VITE_APP_ENV` = `staging`. Add nothing for Production.
   - **Deployment Protection:** if Q-A is (b), set **Vercel Authentication** to **Disabled**. If Q-A is (a), keep it on **Standard Protection**, then **Protection Bypass for Automation → Add**, and copy the secret for step E.
   - **General → Vercel Toolbar:** set **Preview** to **Off**.
3. **Settings → Git → Connect Git Repository:** pick `pulsebayai/pulsebay-command-centre`, and allow Vercel's GitHub app on that repo if asked. Leave the other Git settings at their defaults.
4. **The production branch** (T10, Q-D). In Terminal (the production-gate hook doesn't apply to your own Terminal):
   ```bash
   cd ~/projects/pulsebay-command-centre                                  # the project folder
   git fetch origin                                                       # latest from GitHub
   git push origin origin/main:refs/heads/vercel-production               # creates vercel-production at main's latest commit; never push to it again
   git ls-remote origin vercel-production                                 # one line: <commit>  refs/heads/vercel-production
   ```
   Then vercel.com → `pulsebay-cc` → **Settings → Environments → Production → Branch Tracking**: pick `vercel-production`, then **Save**.
   Then open **Deployments**. Expect exactly one entry, **Production · Canceled**. It is the project's first deployment, which Vercel always makes Production, and the guard cancelled it. Send Claude the `ls-remote` commit and that deployment's id (`dpl_…`, under the deployment's details). Neither is secret.
   If Deployments is empty, the first deployment will be the next push: Claude's next feature-branch push, cancelled the same way, which then gets no Preview until the push after it. Tell Claude, and it records that deployment instead.
5. Tell Claude "Vercel connected". Claude pushes nothing to `main`. Every later entry in **Deployments** must say **Preview**.
6. The staging address is `main`'s branch alias, `pulsebay-cc-git-main-pulsebay-ai.vercel.app` [Likely; Vercel builds it from the project and team names]. It appears with the first `main` Preview after your next merge (for example `docs/04-closeout`). Confirm it there (Deployments → the deployment → **Domains**, the `…-git-main-….vercel.app` one). It isn't a secret. C5 can use the expected address before that, and it is checked after the merge.
7. **Log Claude's shell out of Vercel** (T10 point 7, Q-D):
   ```bash
   cd ~/projects/pulsebay-command-centre                                  # the project folder
   npx vercel@latest logout                                               # removes the workstation's Vercel login; log in again at R1a to promote
   ```

**C. Staging settings** (dashboard; about 30 minutes). Repeat README "Setup" step 2 on staging, with these values:
1. **Authentication → Sign In / Providers → Email:** Email on; **Allow new users to sign up: off**; OTP expiry `600`; OTP length `6`.
2. **Authentication → Multi-Factor:** TOTP enabled.
3. **Authentication → Emails → Templates → Magic Link:** paste `supabase/auth-email-template.html` and its subject.
4. **SMTP for staging** (intent Q8: separate credentials). AWS console → **SES** (Mumbai) → **SMTP settings → Create SMTP credentials**, name `pulsebay-cc-staging-smtp`. This creates its own IAM user, so it can be revoked on its own. Then in Supabase → **Authentication → Emails → SMTP settings**: host `email-smtp.ap-south-1.amazonaws.com`, port `587`, the new username and password, sender `hi@mail.pulsebay.in`, name `Pulsebay Command Centre (staging)`.
5. **Authentication → URL configuration:** Site URL = the staging alias from D6.
6. **SQL editor:** point the app's links at staging (replace `<alias>` with the address from D6, keeping the quotes):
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
- at the R1a release, in this order: the prod CSP host PR; the Production env vars; **Settings → Build and Deployment → Ignored Build Step → Automatic** (T10 guard 3; without it, the promote shows "Canceled" and nothing changes); `npx vercel@latest login`; `vercel promote` of the staging-tested `main` Preview; and
  ```bash
  cd ~/projects/pulsebay-command-centre                                    # the project folder
  gh workflow run regression.yml --ref main -f target=prod                 # prod smoke only; the hook stops Claude from running this
  ```

## Proposed architecture changes (00c holds the architecture lock; applied on this branch at the closing docs step, after the spec gate and a rebase on `main`; decision-log rows dated at merge)
1. **Environments & deploy table:**
   - staging row becomes: `pulsebay-cc-staging` (Gmail account, ref `<staging-ref>`, same region as dev) | Vercel Preview of `main`: project `pulsebay-cc`, per-commit Preview URL for regression, branch alias `pulsebay-cc-git-main-<team>.vercel.app` for people | made-up only;
   - prod row's Web cell adds "reached only by `vercel promote` (a rebuild with Production env vars)".
2. **Deploy steps** gain:
   - "Vercel builds a Preview for every push. The production branch is `vercel-production`. It exists on GitHub at a fixed commit and is never pushed, and three guards keep it from building: the production-gate hook, `vercel.json`'s `git.deploymentEnabled` for that branch, and, until the R1a promote, an Ignored Build Step that cancels Production builds. So `main` never deploys to production. The project's first deployment, which Vercel always makes Production, is cancelled";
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
   - item 3 adds "Production env vars set, the prod Supabase host added to the CSP, and the Ignored Build Step set to Automatic before the first promote; `vercel-production` still at its recorded commit and still Vercel's production branch".
4. **Cross-cutting rules, UI or security:** "`web/vercel.json` carries an enforced CSP (`default-src 'none'`, scripts and styles `'self'` only, `connect-src` naming each Supabase host). A new external origin is added to the CSP in the same PR, test first. `/build-target.json` is public on every deployment (Supabase origin and app env only)."
5. **Known debt:**
   - strike "No CSP header in `vercel.json`" (fixed in 00c);
   - strike "Hosted `service_role` grants" (fixed in 00b; stale);
   - add "`connect-src` lists Supabase hosts by name | medium | smoke header check | the prod host is added in the R1a release PR; S3 uploads (1b) and any monitoring add theirs, test first";
   - add "Supabase CLI ports 54321–54329 lie inside Linux's ephemeral port range on GitHub runners | low | repo-config | both workflows reserve 54320–54329 before any network step; the reference stack leaves Mailpit out; a start retries once on 'address already in use'";
   - add "Prod smoke can't run until R1a (no `cc.pulsebay.in` app) | low | guard tests and the staging rehearsal | first real run at R1a release step 7";
   - add "Local e2e (`npm run test:e2e:local`) overwrites `web/dist` with a local-stack build | low | — | run `npm run build` before `test:smoke` against dev";
   - add "`vercel-production` is an unprotected branch (GitHub free plan, private repo) | medium | hook tests (push, create, move, rename, delete); repo-config (`git.deploymentEnabled`); AC-2 evidence | nobody pushes, moves or deletes it; the release checklist checks its commit; Vercel settings (production branch, Ignored Build Step) are changed only by Sankar, and Claude's shell holds no Vercel login after 00c step D" (if Sankar keeps the login under Q-D, the last clause instead reads "Claude's shell holds Sankar's Vercel login; settings writes are not covered by the hook").
6. **Decision log rows** (dated at merge):
   - "Vercel production branch is `vercel-production`, created once at a fixed commit and never pushed; guarded by the hook, `git.deploymentEnabled` and (until the R1a promote) an Ignored Build Step; production only by promoting the staging-tested Preview, a rebuild with Production env vars | Vercel accepts only an existing branch; `main` as production branch would lose `main`'s Previews and leave a cancelled Production deployment per merge; a new project's first deployment is always Production, so it is cancelled | 00c (T1, T10)";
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
  - that D4's branch creation is the push that makes the first deployment, which is Production and cancelled (if not, the next push does; D4 says what to do). Don't delete the cancelled first deployment: if every deployment is deleted, Vercel treats the next one as the first again;
  - that a promote rebuild skips or runs the Ignored Build Step [Uncertain]. T10 removes the question by setting it to Automatic at R1a step 6, before the promote;
  - that `git.deploymentEnabled` is read from the pushed commit's `vercel.json` [Likely]. Guard 3 covers the time before any such commit exists, and the hook covers Claude throughout;
  - that `vercel promote` of a Preview rebuilds with Production env vars (Vercel docs say so, quoted in T10; confirmed at R1a).
- **Speed on staging** goes through Vercel's CDN plus a US runner to a Mumbai database. [Likely] it is similar to dev's 1.6–1.9 s medians. A fail is handled by 00b's rule: never loosen silently; Sankar decides.
- **CSP surprises:** Vite or React output that injects an inline style or script, or a future dependency that does. Phase 1 (report-only) exists to find these without breaking staging. A finding goes to the architect, and `'unsafe-inline'` is never added without Sankar's OK.
- **Report-only header and the browser:** if Chromium didn't fire `securitypolicyviolation` for report-only, phase 1 would see nothing. The `guards` project can't prove that. The first staging run includes a deliberate check: `csp.spec.ts` appends one inline `<script>` element in a page under the real header and asserts that exactly one `script-src` event is recorded, then clears it. That proves the listener works on the real header, in either phase.
- **Prod-rules rehearsal and concurrent use:** the row counts compare whole tables, so Sankar clicking on staging during the rehearsal would show as rows created. The rehearsal is dispatched when he isn't using staging. It takes about 6 minutes.
- **Free Supabase limits:** two active projects per organisation, and pausing after about a week. The twice-weekly runs prevent pausing. The "Check staging is up" step fails clearly if it has paused.
- **Parallel work with 05–07:** the shared files are `smoke.spec.ts`, `playwright.config.ts`, `guard.ts`, `guard.spec.ts`, `repo-config.test.mjs` and `regression.yml`. Whichever merges second rebases and re-runs the full suite. 05 is likely to add a smoke route, so the tester keeps smoke changes additive.
- **Scheduled-run email recipient** changes if someone else's commit last touched a `cron:` line (see Backward compatibility).
- **Out-of-repo drift:** Vercel settings (production branch, Ignored Build Step, protection, Toolbar) aren't in code. The controls are AC-2's evidence, the release checklist ("`vercel-production` is still at its recorded commit and is Vercel's production branch; Ignored Build Step as expected"), guard 2 being in the repo (T10), and no Vercel login in Claude's shell after step D (Q-D).

## Out of scope
As in the intent, plus:
- a Vercel API token in CI;
- GitHub environments;
- a CSP reporting endpoint;
- trimming more services from the reference stack beyond Mailpit (it would need a parity proof);
- moving the dev job to the Vercel Preview (dev keeps the runner build, so the nightly doesn't depend on Vercel);
- Sentry or other error monitoring (roadmap "Later").

## Test strategy
Owner: sdlc-tester · Date: 2026-12-11 · Updated: 2026-12-21 (Stage 3b, step 1a: the owed Stage 3a items, the G1 test-only interface and the exact G1 case lists) · Written against the architect's draft (commit 1ad65d9) and **Q-A = (b)** (Preview protection off; Sankar chose (b) at the Stage 2/3a gate, 2026-12-21). The section "If Q-A is (a)" lists what changes otherwise.

### Rules for this feature
- **Red first, with the reason written down.** Each group below commits its tests red, and the commit body names the reason (for example "scripts/hosted-gate.mjs does not exist", or "R12 not implemented: hook exits 0"). A new test that passes before the code exists is invalid and is rewritten.
- **Separate verifier red check** (security or prod-safety) for G2 (hook), G4 (harness guards, prod-smoke job, secret placement) and G5 (CSP checker). Also, confirmed by the orchestrator on 2026-12-21: G1's `mask-error.test.mjs` (privacy of hosted error text), G3's `row-counts` host-refusal and service-key cases and `find-preview`'s token cases (prod safety, secrets), and 8b's two CSP-enforcement cases. Each is one command. For the rest of G1 and G3 the tester's red evidence is enough under the 2026-12-09 process change, and the verifier's green run confirms it.
- **The harness is tester code.** FR-3 and the FR-6 checker, listener and `csp` project live in `web/e2e/**`. For these the tester commits the cases red, the verifier confirms red, and then the tester (not the builder) changes the harness in a separate `test:` commit. The verifier diff-checks that the second commit leaves the first commit's assertions untouched.
- **Deterministic:** no sleeps. `find-preview.mjs` and `row-counts.mjs` take an injected `{ fetch, sleep, now }` through a test-only export, so the polling and timeout cases run on a fake clock. Fixtures use made-up refs (`abcdefghijklmnopqrst`), documentation IPs (`192.0.2.0/24`, `2001:db8::/32`) and `@example.test` emails only.
- **Hosted proofs run in GitHub Actions only.** Staging and proof-branch runs are dispatched as listed under "Hosted proofs". Claude may dispatch `dev` and `staging`, and never `prod` (R12).
- **Counts:** `npm run test:hooks` must still report ≥ 300 passed. The new tool and hook files add about 150 cases. The verifier reads the count and doesn't trust the exit code alone.

### Groups and order (each group = one tester pass, then one builder or tester pass, then one verifier pass)
| Group | Needs | Tests first (files) | Red because |
|---|---|---|---|
| G1 Nightly hardening | nothing | `tests/tools/{hosted-gate,mask-error,start-retry}.test.mjs` (new); `regression-summary.test.mjs` (N1 `--hosted-json`, N2 cases, FR-10 edits); `repo-config.test.mjs` N4, N7, N8 blocks | scripts missing; `--hosted-json` unknown (no file written); duplicates still listed; no reserve step, no `mailpit` in `-x`, no retry; `actions/*` unpinned |
| G2 Production-gate hook | nothing | `tests/hooks/production-gate.test.mjs` (R12 and `vercel-production` block cases; allow cases) | hook exits 0 for every new block case |
| G3 Local e2e and tools | nothing | `tests/tools/local-e2e.test.mjs`, `tests/tools/find-preview.test.mjs`, `tests/tools/row-counts.test.mjs` (new) | scripts missing |
| G4 Targets and prod smoke | staging ref (step A5) for the staging host constant only | `fixtures/guard.spec.ts` (pairing, `guardDeployed`, run scope, prod child runs); `guards/parity-target.spec.ts` (new); `tests/tools/playwright-projects.test.mjs`; `repo-config.test.mjs` FR-1 blocks (targets, secrets, `prod-smoke` job, staging-constant equality) | `staging` refused by `e2eTarget()`; `guardDeployed` missing; config lists every project under `prod`; workflow has no `staging`, `prod`, `smoke_only` or `prod-smoke` |
| G5 Headers and CSP | staging ref (CSP text) | `guards/headers.spec.ts` (new), `smoke/headers.ts` checker cases; smoke self-test "the CSP listener records an inline-script violation"; `repo-config.test.mjs` `vercel.json` block | `smoke/headers.ts` missing; `vercel.json` has no CSP; smoke has no CSP listener |
| G6 Staging runs | owner steps A–E | `csp/csp.spec.ts` (new, incl. the listener self-check on the real header) | runs only on staging; its red proof is the self-check (below) |
| G7 Phase 2 and docs | G6 green, click-through | `repo-config.test.mjs`: no `E2E_CSP_REPORT_ONLY` in any workflow, CSP under `Content-Security-Policy`; AC-7 README and release-README blocks | workflow still sets report-only; README still says "until staging exists" |

### AC → test map
"PR" = runs on every PR (and in `npm run test:hooks`, `npm test` or the `guards`/`smoke` projects locally). "Staging" = only in a `target=staging` run. "Proof" = a one-off dispatch whose summary is committed as evidence.

| AC | Test (file › case) | Level | Runs | Red before the code because |
|---|---|---|---|---|
| AC-1 | `playwright-projects.test.mjs` › "E2E_TARGET=staging lists guards, fixtures, auth, e2e, smoke, speed-data, hosted, and csp only with E2E_EXPECT_VERCEL_HEADERS=1" | tool | PR | `staging` lists no `hosted` today |
| AC-1 | `guard.spec.ts` › pairing table (staging rows); `guardDeployed` cases; "run scope on staging behaves as on dev" | harness | PR | `staging` refused; `guardDeployed` missing |
| AC-1 | `guards/parity-target.spec.ts` › staging wording and file names (see FR-3.6) | harness | PR | parity reads only `dev.txt` |
| AC-1 | `repo-config` › FR-1 blocks (target expression, Find-Preview step, staging E2E env, summary `--base-url`, `--hosted-json`, gate step) | config | PR | none of it exists |
| AC-1 | **Proof S1:** the first green `target=staging` run; summary committed as `evidence/staging-<run>-attempt-<n>-summary.md` | hosted | Proof | needs staging |
| AC-2 | `production-gate.test.mjs` › "R1/R3/R4 vercel-production" block cases and the allow cases (FR-9 below) | hook | PR | hook allows them today |
| AC-2 | **Proof V1:** `gh api repos/{o}/{r}/deployments --paginate --jq '[.[].environment] | group_by(.) | map({env: .[0], n: length})'` → no `^Production` entry; Sankar's Deployments-list description; `evidence/no-production-<date>.md` | hosted | Proof | — |
| AC-3 | `guards/headers.spec.ts` › the passing set from `vercel.json`, and each planted set refused with its exact problem line | harness | PR | checker missing |
| AC-3 | `smoke.spec.ts` › "5. security headers on /, /leads and /build-target.json" (only with `E2E_EXPECT_VERCEL_HEADERS=1`) | smoke | Staging, prod | test absent |
| AC-3 | `smoke.spec.ts` › "self-test: the CSP listener records an inline-script violation (report-only and enforced)" | smoke | PR, staging, prod | listener absent |
| AC-3 | `auth.setup.ts` › enrol-screen case (plan P2, step 7a): with `E2E_EXPECT_VERCEL_HEADERS=1`, the shared `smoke/csp-listener.ts` is installed with `page.addInitScript` before the authenticator enrol page opens, and the set-up fails on any `securitypolicyviolation` event there; on every target, `img[alt="QR code for your authenticator app"]` has `naturalWidth > 0`. Existing `auth.setup.ts` assertions stay byte-identical | e2e set-up | Staging (listener); every run (QR loaded) | no PR red: the QR check passes locally today (a guard); the listener is proven by smoke's self-test on every PR and live by S1 and S2 |
| AC-3 | **Negative control (step 6e, run once):** `cd web && E2E_EXPECT_VERCEL_HEADERS=1 npm run test:smoke` against `vite preview` must fail test 5 with the five missing-header lines and the CSP line (preview sends none), proving test 5 isn't vacuous. The normal loop runs without the flag | smoke | Local, once | — |
| AC-3 | `csp/csp.spec.ts` › "listener self-check on the real header", then one read-only page test per route | e2e | Staging | project absent |
| AC-3 | `repo-config` › "`vercel.json`: rewrite and five headers byte-identical to 00b; CSP value exactly FR-6.1" | config | PR | no CSP |
| AC-3 | **Proof C1:** Sankar's click-through (FR-6.3) recorded in `evidence/csp-click-through-<date>.md`; then **Proof S2**, a green staging run with the enforced header | hosted | Proof | — |
| AC-4 | `playwright-projects.test.mjs` › "E2E_TARGET=prod lists exactly [smoke]"; "prod without E2E_BASE_URL: the config throws 'E2E_TARGET=prod needs E2E_BASE_URL'"; "prod: globalTimeout 12 minutes" | tool | PR | every project listed under prod |
| AC-4 | `guard.spec.ts` › "child run E2E_TARGET=prod --project=<p> exits non-zero naming the project" for `fixtures`, `auth`, `e2e`, `speed-data`, `hosted`, `csp`; "child run E2E_TARGET=prod with a service key: smoke refuses at load, 0 tests passed"; "run scope with E2E_TARGET=prod: skip line, 0 fetch calls" | harness | PR | projects exist; no key check |
| AC-4 | `repo-config` › `prod-smoke` block (below) | config | PR | job absent |
| AC-4 | `row-counts.test.mjs` | tool | PR | script missing |
| AC-4 | **Proof R1:** `target=staging smoke_only=true` → green, and "Row counts: 0 rows created or removed (10 tables)" in the log; summary committed | hosted | Proof | needs staging |
| AC-5 N1 | `hosted-gate.test.mjs`; `regression-summary.test.mjs` › `--hosted-json` cases; `repo-config` › "Hosted-row gate step: last, if: always() && !smoke_only, --expect 11" | tool | PR | script and flag missing |
| AC-5 N1 | **Proofs N1a, N1b** (dev, proof branch) | hosted | Proof | — |
| AC-5 N2 | `regression-summary.test.mjs` › N2 cases (below) | tool | PR | duplicates listed |
| AC-5 N3 | `mask-error.test.mjs`; `repo-config` › "the parity step pipes psql stderr through node scripts/mask-error.mjs into the .error.txt file; no inline sed" and "the real parity step: a hosted-shaped psql failure leaves no host name, IP address or ref in dev.error.txt" | tool | PR | script missing; the inline `sed` leaves host, IP and ref |
| AC-5 N4 | `repo-config` › "the comment above concurrency: is exactly the N4 text" | config | PR | old comment |
| AC-5 N7 | `repo-config` › "every uses: in ci.yml and regression.yml is owner/repo@<40-hex>  # vX.Y.Z"; "one SHA per action across both files"; Node 24 checked by the verifier (Gap 9) | config | PR | `actions/*` on tags |
| AC-5 N8 | `repo-config` › reserve step, `-x … mailpit` (regression only), retry present; `start-retry.test.mjs` runs the real `run:` text with a stub `supabase` | config, tool | PR | none present |
| AC-5 N8 | **Proof P1** (planted listener on 54324, dev, proof branch) | hosted | Proof | — |
| AC-6 | `local-e2e.test.mjs` (static and stubbed runs) | tool | PR | script missing |
| AC-6 | **Proof L1:** the verifier's workstation run of `npm run test:e2e:local`, including the printed checksums | local | Proof | needs Docker |
| AC-7 | `repo-config` › AC-10/AC-11 replacements (FR-10) | config | PR | old text |
| AC-8 | The full suite; FR-10 edits approved here; `playwright-projects` › "the 11 FR-8 names are the 11 --hosted-row names in regression.yml, in order" (unchanged); `repo-config` › "dev artifact names unchanged"; median of 3 PR runs read by the verifier; dev nightly runs through the feature | all | PR, nightly | — |

### Test detail per FR

**FR-1 `regression.yml` (repo-config, new blocks; each check has a negative control that mutates the real file and must be flagged, as 00b did)**
- Triggers: exactly two crons, `30 20 * * *` (02:00 IST next day) and `30 21 * * 2,6` (03:00 IST Wednesday and Sunday, computed, not hard-coded); `target` a choice of exactly `[dev, staging, prod]`, default `dev`; `smoke_only` a boolean, default `false`; `prove_failure_email` unchanged.
- The target expression: every occurrence of a target in `env.TARGET`, the concurrency group and the job names is byte-equal to FR-1.1's expression. The expression evaluator (00b self-check) gives `dev` for the 02:00 schedule, `staging` for the 03:00 schedule, and the input on a dispatch. No bare `inputs.target` elsewhere (negative control: a job name using `inputs.target` alone).
- Secrets: every `secrets.` in `regression` uses the selection-rule form (regex for the three-part `||`); the service key appears only in "E2E tests", "Row counts before" and "Row counts after and compare"; `DEV_PARITY_DB_URL`/`STAGING_PARITY_DB_URL` only in the parity step; no `secrets.` at workflow or job level; the string `PROD_` nowhere under `.github/workflows/`. Negative controls: the service key in "Find the Preview", in "Smoke under prod rules", and a `PROD_SUPABASE_URL` read.
- Staging steps: "Find the Preview" has `if` for staging only, `GH_TOKEN: ${{ github.token }}` and no other secret, and runs exactly FR-1.3.8's command; the job's `permissions` are exactly `contents: read` and `deployments: read`; the staging E2E env has `E2E_BASE_URL: ${{ steps.preview.outputs.url }}` and `E2E_EXPECT_VERCEL_HEADERS: "1"`.
- `smoke_only`: "Smoke under prod rules" has the same `run` and env keys as the `prod-smoke` smoke step (compared key by key), except `E2E_BASE_URL` and `E2E_EXPECT_APP_ENV: staging`, and has **no** `secrets.`; the row-count steps run only when `smoke_only`; the summary passes no `--hosted-row` and the artifact name ends `-smoke-only`.
- `prod-smoke` job: `if` is exactly FR-1.5's; `permissions` exactly `{ contents: read }`; no `secrets.` anywhere in its subtree (negative control: one added to its checkout step); steps exactly checkout (`persist-credentials: false`), setup-node, `npm ci`, Chromium, smoke, summary, upload; no step runs `supabase`, `psql`, `npm run build` or `vite`; smoke env exactly the FR-1.5 five keys and values, with `run: npm run test:smoke`.
- Dev unchanged: the 11 `--hosted-row` names in order (existing test); artifact names `regression-evidence-dev` and `-attempt-<n>` (existing test, re-pointed at the new name expression with `TARGET=dev`); the dev E2E step still has no `E2E_BASE_URL`.

**FR-2 `find-preview.mjs` (`tests/tools/find-preview.test.mjs`, fake fetch and fake clock; GitHub shapes recorded from the API docs' example bodies, values made up)**
- Success first time: prints and writes the URL; `--out` file holds it; `$GITHUB_OUTPUT` (a temp file) gains exactly `url=<value>`; exit 0.
- Pending, then success on the third poll: exactly 3 list calls, sleeps of `interval` seconds on the fake clock.
- Only a `Production` deployment (and a `Production – pulsebay-cc` one) for the SHA, with a `success` status: never picked; times out.
- `Preview – pulsebay-cc` naming: picked.
- Newest status wins: statuses `[success (older), failure (newest)]` → failure.
- `failure` and `error`: exit 1 with exactly "Vercel's Preview build for abc1234 failed (state failure): see the deployment on Vercel".
- URL refused: `http://…vercel.app`, `https://example.test`, `https://x.vercel.app.example.test` → not success; keeps polling, then times out.
- Timeout (900 s on the fake clock, no deployments): exit 1 with exactly "No Preview deployment for abc1234 after 15 minutes. Is Vercel connected (owner step D)?".
- 401 on the first call: exit 1 at once, 1 call only.
- Arguments: a SHA that isn't 40 hex, or no `--repo`, exits 1 before any call.
- Token never printed: `GH_TOKEN=ghs_canary0000000000` absent from stdout, stderr and the `--out` file in every case; every request carries `Authorization: Bearer <token>` and `Accept: application/vnd.github+json`, and goes only to `https://api.github.com`.
- **Test-only interface (tester, step 3b):** the module exports `async function run(argv, { env, fetch, sleep, now, stdout, stderr })`, which returns the exit code. `argv` is the arguments after the script name; `env` holds every variable it reads (`GH_TOKEN`, `GITHUB_OUTPUT`), never `process.env`; `sleep(ms)` and `now()` are the fake clock; `stdout`/`stderr` have `write(string)`. Importing the module runs nothing; run as a script, it calls `run()` with the real globals and sets the exit code. Also pinned in 3b: newest status by `created_at` whatever the array order; only `/^Preview\b/` environments (`github-pages`, `Previews`, `staging` not picked); no `GH_TOKEN` exits 1 before any call.

**FR-3 Harness targets (`fixtures/guard.spec.ts` and new cases; tester-implemented)**
- `e2eTarget()`: `local`, `dev`, `staging` returned; `prod`, `smoke`, `""` and unset throw a message containing "local, dev or staging". `isHostedTarget`: true for `dev` and `staging` only.
- Pairing table (`guard()`), every target × host × CI value:

  | Host | local | dev | staging |
  |---|---|---|---|
  | `http://127.0.0.1:54321`, `http://localhost:54321` | allow | refuse | refuse |
  | `https://jaqwsprupfztbsondmpc.supabase.co` CI=true | refuse | allow | refuse |
  | `https://<staging-ref>.supabase.co` CI=true | refuse | refuse | allow |
  | either hosted host with CI unset, `"false"` or `"1"` | refuse | refuse | refuse |
  | `https://abcdefghijklmnopqrst.supabase.co`, `http://` forms of the hosted hosts, a suffix trick (`…supabase.co.example.test`) | refuse | refuse | refuse |

  Every refusal has 0 fetch calls (existing stub).
- `guardDeployed`, against a local static server on 127.0.0.1 (the test's own `node:http` server; the test injects the allowed-host check so `127.0.0.1` stands in for `*.vercel.app`, and a separate pure case checks the host rule itself): good file → resolves; missing (404), non-JSON, `supabaseUrl` another origin, `appEnv` other than expected, `appEnv` missing → each rejects with a message starting "E2E guard refused: the deployed app points at "; base `http:`, host `example.test`, host `vercel.app.example.test` → refused before any request (server hit count 0); in every case the fetch stub records 0 calls to any Supabase origin (only the base host is contacted).
- Existing `guardBuild` case "refuses whenever E2E_BASE_URL is set, even with a matching build" **stays unchanged** (see FR-10); a new case checks `fixtures.setup.ts` calls `guardDeployed` when `E2E_BASE_URL` is set and `guardBuild` otherwise (static read, like the existing "fixtures.setup.ts uses the two helpers" case).
- Run scope: `staging` with no record, another run id, or another URL throws `DEV_SKIP_MESSAGE` with 0 fetch calls; with this run's record it runs; `prod`, `smoke` and unset return "Run scope: skipped (E2E_TARGET is <t>, not local, dev or staging)".
- Config (`playwright-projects.test.mjs`, `--list` child runs): `local` and unset → guards, fixtures, auth, e2e, smoke; `dev` → plus speed-data, hosted (no csp, even with `E2E_EXPECT_VERCEL_HEADERS=1`); `staging` → plus speed-data, hosted, and csp only with the flag; `prod` with a base URL → exactly `[smoke]`; `prod` without → throws with the message; `local` or `dev` with `E2E_BASE_URL=https://pulsebay-cc-abc-team.vercel.app` → throws; `local` with `E2E_BASE_URL=http://127.0.0.1:4173` → allowed (today's local preview reuse); `globalTimeout` 25 minutes for dev and staging, 12 otherwise.
- Smoke (child runs and pure cases): with `E2E_BASE_URL` set to the local static server, the Supabase origin comes from its `/build-target.json` (the write listener watches that origin; a routed POST to it is flagged by the existing self-test); `E2E_EXPECT_APP_ENV=production` against a file saying `staging` → refuses at load, 0 tests passed; `E2E_TARGET=prod` with a non-empty `E2E_SERVICE_ROLE_KEY` → non-zero exit with exactly "E2E guard refused: E2E_TARGET=prod must not carry a service key", 0 tests passed; test 4 still skipped on prod.
- Parity (`guards/parity-target.spec.ts`, new): with `E2E_TARGET=staging` the helper reads `staging.txt` and `staging.error.txt`, and its difference labels say "staging" in place of "dev". With `dev` (or unset), every existing `guards/parity.spec.ts` case passes **unchanged**. See Gap 3.
- `speed-data.setup.ts` and `hosted.spec.ts` SMTP guard: allow `dev` and `staging`, throw for `local` and `prod` (pure case on an exported guard function).
- **Test-only interfaces (tester, step 5a; written in full at the top of 5a's section in `fixtures/guard.spec.ts` and `guards/parity-target.spec.ts`):**
  - `guard({ supabaseUrl, emails, ci, target })`: `target` is optional; given, it enforces the pairing table; omitted, 00a's rule stands (so every existing guard case is unchanged and the staging host needs an explicit `target`). Every `guard({ … })` caller in `web/e2e` passes `target`, and `resetFixtures` passes its `target` on.
  - `isDeployedHostAllowed(baseUrl, "staging" | "prod")` (pure host rule) and `guardDeployed({ baseUrl, supabaseUrl, expectAppEnv, target = "staging", allowHost })`, where `allowHost` is the test-only injection that lets `127.0.0.1` stand in for a Preview.
  - `helpers/hosted-checks.ts` `assertSmtpTarget(target)` (the SMTP guard's pure function; `hosted.spec.ts` calls it first). The speed-data guard is FR-10 item 16's exact line plus the `isHostedTarget` cases.
  - `readParityInputs(dir, target = "dev")` and `compareParity(inputs, target = "dev")`; the target side keeps the `dev`/`devError` fields.
  - Smoke: under `prod` the key, host and `E2E_EXPECT_APP_ENV` rules run at load and make no request, so `--list` under `prod` touches no network; with `E2E_BASE_URL` set, `/build-target.json` is read once per worker before any page opens (not at load), and the write-listener self-test records the origin it watches as the annotation `supabase-origin`. The prod child runs use `playwright test --list` for this reason.
  - The config throws "E2E_TARGET=prod needs E2E_BASE_URL", and for a remote base (any host but `127.0.0.1`/`localhost`) with `local` or `dev`, a message naming the URL and "only E2E_TARGET=staging or prod".
- **FR-1 fixture (tester, step 5a):** `tests/hooks/fixtures/regression-fr1.yml`, a test input written as FR-1 says. Every FR-1 check runs on it (green), on its mutations (each flagged) and on the real `regression.yml` (red until 5d); the mutations also run on the real file once it passes. The checks render each kind of run (two nightlies, dev and staging dispatches, staging `smoke_only`, a dev dispatch with `smoke_only`, prod) the way GitHub would, so the builder's file need not match the fixture line for line. Empty rendered env values count as unset (the harness reads `E2E_BASE_URL` and the flags with `||` and `if`).
- **Test-only interfaces (tester, step 6a):** `checkSecurityHeaders`'s exact problem lines are fixed in the header of `web/e2e/guards/headers.spec.ts` (five headers in FR-6.4's order as `<Name>: missing, expected "<v>"` or `<Name>: got "<a>", expected "<v>"`; then the CSP presence line; then one line per directive problem, `exact` directives reported once as `is "<a>", expected "<v>"`, other directives as `allows "<source>"`). The smoke listener records events in `window.__cspViolations` (`{ violatedDirective, blockedURI, disposition }`) and console lines containing "Content Security Policy" in the test-scoped `cspConsole` fixture; the self-test clears both. Smoke reaches `smoke/headers.ts` through `securityHeadersChecker()`, so before 6c only test 5 fails.

**FR-4 Nightly hardening**
- N1 `hosted-gate.test.mjs`: missing file; unreadable (not JSON, a folder, no read permission, empty); `rows` not an array; 10 of 11; 12 of 11; 0 rows; one `fail`; one `missing — counted as failed`; any result other than the exact string `pass`; `--expect` absent, without a value or not a positive integer; `--file` absent → exit 1 (fail closed); 11 of 11 pass → exit 0 and exactly "Hosted-row gate: 11 of 11 rows passed". Each exit-1 case names every offending row once, a missing or unreadable file case names the file, and no exit-1 case may be a crash (no "Cannot find module", no stack trace). End to end with `regression-summary.mjs --hosted-json`: `hosted.json` gives a red gate naming its 6 non-pass rows; an unwritable `--hosted-json` path leaves the summary at exit 0 and the gate red on the missing file.
- N1 `regression-summary.test.mjs`, `--hosted-json`: the file for `hosted.json` holds the 11 rows in argument order with `result` equal to the table cell (`pass`, `fail`, `missing — counted as failed`) and `detail` equal to the table detail; `target` is the `--target`; no `--hosted-row` → no file written; an unwritable path → still exit 0, and the gate then fails on the missing file.
- N2: the real attempt-1 shape (three failed parity tests, recorded in a new made-up `hosted-attempt1.json`) gives 3 "Failed tests" lines, not 6; a missing row gives one `- hosted: <name>` line; a **skipped** hosted row still gives one `- hosted: <name>` line (Gap 1); two identical `suite: name` lines collapse to one, and the heading count equals the listed unique lines (under the cap).
- N3 `mask-error.test.mjs` (CLI via stdin, plus the exported function). **Test-only interface (tester, step 1a):** the module exports `maskError(text)`, which returns the masked string, and `"<error text withheld>"` for a non-string; importing the module runs nothing (it reads stdin only when run as a script; a case imports it with stdin left open and expects a clean exit and no output). Exact expected text for each:
  - `postgresql://parity_reader.abcdefghijklmnopqrst:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres` → `<url removed>`;
  - `connection to server at "aws-0-ap-south-1.pooler.supabase.com" (192.0.2.10), port 5432 failed: FATAL:  password authentication failed for user "parity_reader.abcdefghijklmnopqrst"` → `connection to server at "<host>" (<ip>), port 5432 failed: FATAL:  password authentication failed for user "parity_reader.<ref>"`;
  - `db.abcdefghijklmnopqrst.supabase.co`, `x.amazonaws.com` → `<host>`;
  - `2001:db8::1` and `2001:db8:0:0:0:0:0:1` → `<ip>`;
  - `role "x" does not exist` → unchanged; empty input → empty output;
  - a remaining `@abcdefghijklmnopqrst` → `@<ref>`;
  - **gap 8 (FR-4 N3, supersedes "times not pinned"):** clock times stay unchanged: `20:30:00`, `the run started at 20:30:00 UTC`, `02:00 IST`, `at 20:30:00.123 the server closed the connection`;
  - more shapes: `postgres://` inside a sentence → `<url removed>` with the rest kept; a `.supabase.com` host on its own → `<host>`; `server at "pooler.example.test"` (not a Supabase or AWS name) → `server at "<host>"`; IPv4 alone and in parentheses; IPv6 inside a `server at` message; `tenant.<ref>` → `tenant.<ref>`; several lines keep their line breaks and final newline;
  - the exported function given a non-string (undefined, null, a number, an object, an array) returns "<error text withheld>"; the CLI exits 0 on 1 MB of deterministic pseudo-random bytes and never prints the planted `parity_reader.<ref>`.
  - **Privacy gaps from the verifier's 1a red check, added before 1b (orchestrator, "mask-error gaps", 2026-12-21). Rules for the architect to fold into FR-4 N3:**
    - **G1 libpq key=value strings:** the value of `password=` (bare or single-quoted) → `password=<removed>`; the value of `host=` (any host) → `host=<host>`; `hostaddr=` holds an IP → `<ip>`. Cases: `host=aws-0-ap-south-1.pooler.supabase.com port=5432 user=parity_reader.<ref> password=… dbname=postgres sslmode=require` → `host=<host> port=5432 user=parity_reader.<ref> password=<removed> dbname=postgres sslmode=require`; a quoted password with `host=pooler.example.test`; `hostaddr=192.0.2.44`.
    - **G2 IPv6 edge forms, one `<ip>` each:** `::1`; IPv4-mapped `::ffff:192.0.2.1` (no half address left, so it is not `::ffff:<ip>`); upper-case hex (`2001:DB8::ABCD`, 8-group `2001:DB8:0:0:0:0:0:FF`); bracketed `[2001:db8::1]:5432` → `[<ip>]:5432`. Clock times stay untouched, also next to these forms, and `12:34` and `1:2:3` stay unchanged.
    - **G3 URLs:** `http://` and `https://` URLs → `<url removed>`, like postgres URLs (e.g. `https://<ref>.supabase.co/rest/v1/leads?select=id&apikey=…`, `http://192.0.2.5:54321/…`).
    - **G4 bare ref:** a 20-lowercase-letter token at the start of a line or after a space, `"` or `'` → `<ref>` (decided: over-masking is acceptable, as with gap 8).
    - **G5 the CLI's own fallback:** when reading stdin fails, the CLI writes exactly `<error text withheld>` (one optional newline) to stdout, prints no stack trace, and exits 0. The test triggers it with no hook: stdin is a descriptor opened write-only, so every read fails with `EBADF`. A self-check proves that trigger on a plain stdin reader.
    - **G6 the sweep:** every input in the spec cases, the extra shapes and G1–G4 goes through both `maskError` and the CLI, and no output contains (case-insensitively) the ref, `supabase.co`, `supabase.com`, `amazonaws.com`, `pooler.example.test`, `192.0.2.`, `198.51.100.`, `2001:db8`, `::ffff`, `::1`, a `postgres://`, `postgresql://`, `http://` or `https://` scheme, or any planted password or key. A second check proves every forbidden substring occurs in some input.
- N4, N7: repo-config as in the map. Tests have no network, so the N7 case checks the `owner/repo@<40-hex>  # vX.Y.Z` shape on every `uses:`, and that the same action carries the same SHA everywhere. The builder lists `<action> <tag> <sha> <runs.using>` in its log, and the verifier checks each SHA's `action.yml` once with `gh api` (Gap 9).
- N8 repo-config: in `regression.yml` the reserve step is the first step after the deliberate-failure step, and in `ci.yml` it is the `e2e` job's first step; it runs exactly `sudo sysctl -w net.ipv4.ip_local_reserved_ports=54320-54329` and prints the value back (`sysctl net.ipv4.ip_local_reserved_ports` or `cat /proc/sys/net/ipv4/ip_local_reserved_ports`); it comes before the reference start, checkout and `npm ci`, reads no secret and is a `run` step. Every `-x` list in the background start is exactly the 8 services plus `mailpit` in `regression.yml`, and exactly the 8 in `ci.yml`; both blocks contain the "address already in use" retry and `supabase stop --no-backup`. Negative controls insert their own step into a base with any reserve step removed, so they hold before and after 1b.
- N1 repo-config: the last step of the regression job is "Hosted-row gate", running exactly `node scripts/hosted-gate.mjs --file web/test-results/hosted-rows.json --expect 11`, with no `working-directory`, `continue-on-error`, `env` or secret; its `--file` equals the summary's `--hosted-json`. **Phase-aware `if`:** exactly `always()` while `regression.yml` has no `smoke_only` input; once it has one (step 5), `always() && <expr>` where `<expr>` is falsy on a staging `smoke_only` dispatch and truthy on a staging dispatch without it and on a scheduled run. So step 5 never rewrites a 1a assertion.
- N8 `start-retry.test.mjs` (new; extracts the real background-start `run:` text from each workflow and runs it under `bash` with a stub `supabase` on `PATH` and a temp log and exit file; no Docker):
  - first start fails with "address already in use" → `supabase stop --no-backup` then a second start; both attempts in the log; exit file `0`;
  - first fails with another error → no retry, exit file holds that code;
  - both fail with "address already in use" → two starts only, exit file holds the second code;
  - first succeeds → one start, exit file `0`.

  If the builder can't make the block runnable standalone, it says so in its log and the planner routes it (Blocked - needs tester).

**FR-5 and FR-6 Headers and CSP**
- `guards/headers.spec.ts` (Node only): the passing set (the five headers and CSP copied from `vercel.json` at test time, CSP under the key for the phase) returns `[]`. Each plant returns exactly one problem line that names the header or directive: each of the five headers missing (5 cases); each with a wrong value (5); `'unsafe-inline'` in `script-src`; `'unsafe-eval'` in `script-src`; `*` in `connect-src`; `https:` in `connect-src`; `http://127.0.0.1:54321` in `connect-src`; `https://evil.example.test` in `connect-src`; the app's Supabase origin missing from `connect-src`; `default-src 'self'`; `object-src`, `base-uri` and `frame-ancestors` each missing; report-only present when enforced is expected, and the reverse; both CSP headers present; header names in any case are matched case-insensitively.
- The checker file imports nothing from `helpers/` or `fixtures/` (static check, like smoke's).
- Smoke test 5: Node `fetch` (not Playwright `request`) of `/`, `/leads` and `/build-target.json` on the base URL; status 200 asserted first; the checker returns `[]` for each; `/build-target.json`'s `content-type` contains `application/json`.
- Smoke listener: every smoke test fails on any recorded `securitypolicyviolation` event or console message containing "Content Security Policy". The permanent self-test routes a page on the base origin (`page.route`, fulfilled locally, no network) twice: once with FR-6.1's policy as `Content-Security-Policy-Report-Only`, once as `Content-Security-Policy`. Each page has one inline `<script>`. Each must record exactly one event whose `violatedDirective` is `script-src` or `script-src-elem` and whose `disposition` is `report` or `enforce` respectively. The test then clears the record so the auto-fixture passes.
- `csp/csp.spec.ts` first test, the real-header self-check: on `/` under the deployed header, append one inline `<script>` that sets `window.__cspProbe = 1`, then expect exactly one `script-src`/`script-src-elem` event with `blockedURI` `inline`. Its `disposition` must be `report` when `E2E_CSP_REPORT_ONLY=1` and `enforce` otherwise. `window.__cspProbe` must be `1` in report-only and `undefined` when enforced, which proves the phase from the browser's side. Then clear. The route tests follow, as FR-6.7, read-only: the existing write listener is reused, and every response under `/rest/v1` must be a GET. **Read rule as built (tester, step 7a):** smoke's write listener can't be imported (smoke stays self-contained), so `csp.spec.ts` holds its own watcher on the whole Supabase origin, with the rule as a pure function in `csp/read-rule.ts` proven by `guards/csp-read-rule.spec.ts` on every PR (tightened 2026-12-23 after verifier 7b): every request on the origin is a GET or HEAD (HEAD: the approvals badge count), except exactly `POST /rest/v1/rpc/whoami` (a `stable` read the app makes on every page; supabase-js sends RPCs as POST) and `POST /auth/v1/token?grant_type=refresh_token` (the session refresh), so `/auth/v1` writes such as `POST /auth/v1/logout` or `PUT /auth/v1/user` are flagged; anything under `/functions/v1` is flagged whatever the method; and at least one `/rest/v1` request is seen per test. The first lead comes from a GET of `lead_overview?select=id&order=id.asc&limit=1` with the role's saved token (200 first); with no lead, the test notes it and opens `/leads`. Each settings tab link is read from the page and must equal SettingsPage's six tabs.
- repo-config: the rewrite and five headers in `vercel.json` byte-equal to today's (copied into the test as literals now, before the builder edits it); the CSP value exactly FR-6.1's text with the staging ref; exactly one CSP key; G7 adds "no workflow sets `E2E_CSP_REPORT_ONLY`" and "the key is `Content-Security-Policy`".

**FR-7 `row-counts.mjs` (`row-counts.test.mjs`, fake fetch)**
- Host rule: the staging host and `127.0.0.1`/`localhost` allowed; the dev host, `cc.pulsebay.in` and `https://abcdefghijklmnopqrst.supabase.co` refused with 0 calls.
- Snapshot: exactly 9 `HEAD /rest/v1/<t>?select=*` calls in FR-7's table order with `Prefer: count=exact`, plus one auth call; the status must be 200 or 206 **before** `Content-Range` is read (a 401 carrying a good header fails, naming the table and status); `0-24/25` → 25, `*/0` → 0; a missing header, or `0-24/*`, is an error naming the table. The auth total is read from the header the local CLI 3.5.0 stack actually sends, recorded once by the verifier into the fixture before the test is written (Gap 4). The output file holds exactly the 10 keys. The service key appears in no output.
- **Test-only interface (tester, step 3b):** the same `run(argv, { env, fetch, sleep, now, stdout, stderr })` export as `find-preview.mjs` (row-counts uses only `env`, `fetch`, `stdout`, `stderr`). The snapshot's auth key is `auth.users`. The fixture `tests/tools/fixtures/row-counts/auth-admin-users.json` holds 3a's header names in order with `X-Total-Count: 5`; other values made up. Every request carries the key as `apikey`.
- Compare: equal files → exit 0 and exactly "Row counts: 0 rows created or removed (10 tables)"; `leads` 5 → 6 → exit 1 and "leads: 5 → 6"; a key missing on one side → exit 1 naming it; an unreadable file → exit 1.
- repo-config: the staging host constant in `row-counts.mjs` equals `guard.ts`'s and the host in `vercel.json`'s `connect-src`.
- Positive control in Proof L1: on the local stack, snapshot, create one lead through the fixtures, snapshot, compare → exit 1, "leads: n → n+1".

**FR-8 `local-e2e.sh` (`local-e2e.test.mjs`)**
- Static: `set -euo pipefail`; `trap` covers EXIT, INT and TERM and runs `supabase --workdir "$scratch" stop --no-backup`; every `supabase` call carries `--workdir "$scratch"`; `supabase/.temp` named only in the checksum reads and the copy exclusion; the start's `-x` list equals `ci.yml`'s; `test:e2e:local` exists in `web/package.json` and runs the script; no key value is echoed (no `echo` of `*_KEY` variables).
- Stubbed runs (hermetic). The test copies the script into a temp tree with `scripts/`, `supabase/config.toml`, `supabase/.temp/project-ref` (made-up ref) and `web/`, then puts stub `docker`, `supabase` and `npm` on `PATH`. This needs the script to find the root from its own path (Gap 5):
  - happy path → exit 0; every stub `supabase` call's `--workdir` is the scratch folder, never `<root>/supabase`; `.temp` checksums are printed twice and are equal; the scratch folder is gone afterwards;
  - stub `npm` fails → non-zero exit; `stop --no-backup` still called; the scratch folder is gone;
  - SIGINT during the stub `npm` → the same;
  - a stub `supabase start` that writes into `<root>/supabase/.temp/project-ref` (the planted leak) → non-zero exit and a message naming the checksum difference;
  - `supabase --version` printing 3.4.0, `docker info` failing, or `docker ps` listing `supabase_db_pulsebay-command-centre` → refuses before any `start`.
- **Scratch `project_id` (added 2026-12-22, FR-8 step 4a; red until the builder's fix).** The stub `docker` gains `ps -a --format …` (from `STUB_DOCKER_PS_ALL`, default empty) and `volume ls --format …` (from `STUB_DOCKER_VOLUMES`, default empty), each a comma-separated list printed one name per line. `ps` without `-a` keeps printing `STUB_DOCKER_PS` only, so the running and all-containers answers stay separate. The hermetic tree's `supabase/config.toml` gets a second line after `project_id` (for example `[db]` then `major_version = 17`), so "only the `project_id` line changes" is checkable.
  - Happy path: when the stub `supabase` receives `start`, it copies `<workdir>/supabase/config.toml` into the stub log. The test asserts that copy has exactly one line matching `^project_id`, equal to `project_id = "pulsebay-cc-local-e2e"`, and every other line byte-identical to the tree's config. The `--workdir` is the scratch folder (as today).
  - Happy path: after the run, `<root>/supabase/config.toml` is byte-identical to before (same sha256) and still holds `project_id = "pulsebay-command-centre"`.
  - Ordering: the stub log shows the config copy taken at `start`, and no `start` call ever saw `pulsebay-command-centre`.
  - Refusal (b), three cases, each with no `start`, no `stop`, `.temp` untouched and no scratch folder left in the test's `TMPDIR`. Each exits non-zero with stderr containing `a scratch stack named pulsebay-cc-local-e2e already exists (<name>)` and the literal cleanup text `xargs -r docker rm -f` and `xargs -r docker volume rm`:
    - `STUB_DOCKER_PS_ALL=supabase_db_pulsebay-cc-local-e2e` (a stopped container), name `supabase_db_pulsebay-cc-local-e2e`;
    - `STUB_DOCKER_VOLUMES=supabase_db_pulsebay-cc-local-e2e` (a kept volume), name `supabase_db_pulsebay-cc-local-e2e`;
    - `STUB_DOCKER_PS_ALL=supabase_kong_pulsebay-cc-local-e2e` with `STUB_DOCKER_VOLUMES=supabase_db_pulsebay-cc-local-e2e` → names the container (containers first).
  - Not refused (guards against over-matching): `STUB_DOCKER_PS_ALL=supabase_db_pulsebay-command-centre` (stopped, not running) and `STUB_DOCKER_VOLUMES=supabase_db_pulsebay-command-centre,supabase_edge_runtime_pulsebay-command-centre` (the 6e situation) → exit 0, with `stop --no-backup` called once, with the scratch `--workdir`. No `docker volume rm` or `docker rm` call appears in the stub log.
  - The existing refusal case (`docker ps` running `supabase_db_pulsebay-command-centre`) keeps its message unchanged.
  - Static: the script contains `pulsebay-cc-local-e2e`, and no line of it writes to `$root/supabase/config.toml` (no `sed -i`, `>` or `tee` naming it).
- Proof L1: the real run on the workstation (AC-6).

**FR-9 Hook (`production-gate.test.mjs`, new tables in the existing block/allow structure)**
- **`vercel-production` mirror (block):** every existing R1, R1b, R3 and R4 block case whose command targets `main` is repeated with `main` → `vercel-production` (generated from the existing tables, so new main cases are mirrored automatically), plus these named cases:
  - `git push origin HEAD:vercel-production`;
  - `git push origin +HEAD:refs/heads/vercel-production`;
  - `git push origin feat/x:heads/vercel-production`;
  - `git push -u origin vercel-production` and bare `git push` on a fixture repo whose current branch is `vercel-production` (R3);
  - `gh api -X POST repos/o/r/git/refs -f ref=refs/heads/vercel-production -f sha=abc`;
  - `gh api -X PATCH repos/o/r/git/refs/heads/vercel-production -f sha=abc`;
  - `gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -f branch=vercel-production`.
- **R12 (block):**
  - `gh workflow run regression.yml -f target=prod` and `--ref main -f target=prod`;
  - the field forms `-F target=prod`, `--field target=prod`, `--field=target=prod`, `--raw-field target=prod`, `-f "target=prod"` and `-f 'target=prod'`;
  - by name or id: `gh workflow run "Regression" -f target=prod` and `gh workflow run 123456 -f target=prod`;
  - with a prefix: `cd web && gh workflow run regression.yml -f target=prod` and `GH_HOST=github.com gh workflow run regression.yml -f target=prod`;
  - `echo '{"target": "prod"}' | gh workflow run regression.yml --json` and `gh workflow run regression.yml --json < in.json` (Gap 2);
  - `gh api -X POST repos/o/r/actions/workflows/regression.yml/dispatches -f ref=main -f 'inputs[target]=prod'`, and the same with `-F`;
  - `gh api …/dispatches --input body.json`;
  - `gh workflow run regression.yml -f target=PROD`.
- **Allow:**
  - `gh workflow run regression.yml -f target=staging`, `-f target=dev`, and `-f target=staging -f smoke_only=true`;
  - `gh workflow run ci.yml`;
  - `gh run list --workflow regression.yml`, `gh run view 1`, `gh workflow view regression.yml`;
  - `gh api …/dispatches -f ref=main -f 'inputs[target]=staging'`;
  - `git commit -m "docs: prod smoke is target=prod"` and `grep -n "target=prod" .github/workflows/regression.yml`;
  - `git push origin feat/00c-staging-and-release-path`, `git push origin HEAD:feat/vercel-production-notes` and `git push origin vercel-production-docs`.
- Every block message ends with the standard suffix. Existing cases unchanged.

### Hosted proofs (dispatched in GitHub Actions; each summary committed byte for byte under `evidence/`)
| Id | Target and branch | Plant | Pass condition |
|---|---|---|---|
| N1a | dev, never-merged branch `proof/00c-n1-rename` | rename one hosted test title (`Hosted: email code on` → `Hosted: email code on (renamed)`) | Playwright green; summary shows the row "missing — counted as failed"; run red at "Hosted-row gate"; failure email received (Sankar confirms) |
| N1b | dev, `proof/00c-n1-skip` | `test.skip()` on `Hosted: email code on` | Playwright green (1 skipped); gate red naming that row |
| P1 | dev, `proof/00c-n8-port` | step `python3 -m http.server 54324 --bind 0.0.0.0 &` before the reference start, plus `ss -ltn` printed | reference starts; the 3 parity rows pass; the log shows the reserved-ports value 54320-54329 |
| D1 | dev, the branch head (`feat/00c-staging-and-release-path`), after CP2 and before S1 (architect, Stage 3a) | none | green; the 11 dev row names unchanged; "Hosted-row gate: 11 of 11 rows passed"; parity read from `dev.txt`; artifact `regression-evidence-dev`; proves step 5d's rewrite of the dev job before the merge makes it the 02:00 job |
| S1 | staging, the branch head's Preview (plan P1: `regression.yml`'s staging support exists only on the branch until merge) | none | AC-1 in full, except "Tested commit" is the branch head |
| R1 | staging `smoke_only=true`, the branch head (plan P1) | none | green; the row-count line exactly "Row counts: 0 rows created or removed (10 tables)"; the smoke step's env has no secret (checked in the run's log of env names) |
| C1 / S2 | staging, the branch head after the phase-2 commit (plan P1) | none | click-through record; S1's conditions again with the enforced header; the `csp` self-check reports `enforce` |
| S3 | staging, `main` after the merge (plan 10b; same migration precondition as S1) | none | AC-1 as literally written: "Tested commit" is the `main` SHA |
| V1 | GitHub API | none | AC-2 evidence |

Proof branches are deleted after their summaries are committed. Only the tester's test files and one workflow step (P1) differ from `main`; P1's planted step is in the proof branch only, and the **builder** commits it (`build:` on `proof/00c-n8-port`; orchestrator, 2026-12-21), because workflows are outside the tester's paths even on a proof branch.

### Changes to existing tests (FR-10, for approval at this gate; each equally strict or stricter)
1. `repo-config.test.mjs` › "on.schedule holds exactly one cron "30 20 * * *"…" → "on.schedule holds exactly two crons, "30 20 * * *" (02:00 IST) and "30 21 * * 2,6" (03:00 IST Wed and Sun)". Still exact.
2. › "workflow_dispatch inputs: target a choice of [dev]; prove_failure_email…" → "target a choice of exactly [dev, staging, prod], default dev; smoke_only boolean default false; prove_failure_email unchanged".
3. › "concurrency.group is exactly regression-${{ inputs.target || 'dev' }}…" → exactly `regression-${{ <FR-1.1 expression> }}`, `cancel-in-progress: false`, plus the N4 comment.
4. › "no inputs.target anywhere without || 'dev'…" → "no target spelled any way but the FR-1.1 expression" (same places, plus `env.TARGET`).
5. › "the service key only in the E2E tests step env…" → the same check with the allowed set {E2E tests, Row counts before, Row counts after and compare} for both service-key secrets. Its negative controls are kept, and one is added (key in Find the Preview).
6. › "DEV_PARITY_DB_URL only in the parity step env…" → both parity secrets only there. The two dev-specific behaviour cases ("an empty DEV_PARITY_DB_URL writes dev.error.txt …", "dev psql: -X and ON_ERROR_STOP=1 …") keep dev's exact file names and text, and gain staging twins with `staging.*`. The URL-stripping assertion moves from the inline `sed` to "stderr piped through `node scripts/mask-error.mjs`". The self-check block's "unstripped stderr" mutation becomes "stderr not piped through mask-error.mjs". **Split (tester, step 1a, 2026-12-21):** step 1b already pipes the parity step through `mask-error.mjs`, so 1a carries the mask-error half: the parity-step harness copies `scripts/mask-error.mjs` into its scratch folder when it exists (no change to any assertion), the fake `psql` gains a `fail-hosted` mode (additive), and new cases check the pipe and the masked result (AC-5 N3 row). The existing "unstripped stderr" self-check stays as it is (it uses the synthetic step) and new self-checks flag the inline `sed`. The staging twins and `<target>.txt` move with 5a.
7. › "the summary step runs if: always() and passes the 11 --hosted-row names…" → unchanged names and order, plus `--hosted-json web/test-results/hosted-rows.json`, and no `--hosted-row` when `smoke_only`.
8. › "one upload step … regression-evidence-dev on attempt 1 and …-attempt-<n> after" → evaluated per target (`dev`, `staging`, and `staging` + `smoke_only`), with dev's names byte-identical.
9. › "every third-party action (not actions/*) … pinned to a 40-hex commit SHA" → "every action, actions/* included, pinned to a 40-hex SHA with a `# vX.Y.Z` comment" (wider).
10. › 'says "No release is possible until staging exists (00b)."' → three AC-7 cases: the sentence is absent; step 2 names `../pulsebay-cc-staging`, `target=staging` and the Preview URL; step 7 contains `gh workflow run regression.yml --ref main -f target=prod`. "gives the Stage 5b procedure in order…" is unchanged.
11. › Stage 5 N8 'section "### 4. Vercel, DNS and SES" says "Don't create the Vercel project until 00b"' → the section says the production branch is `vercel-production`, that it must never be created, and that Production env vars wait for R1a.
12. `fixtures/guard.spec.ts` › the run-scope skip lines (`smoke`, `prod`, unset) → "… not local, dev or staging)". The `staging` case moves from "skip" to "runs like dev" (stricter).
13. `fixtures/guard.spec.ts` › "refuses whenever E2E_BASE_URL is set, even with a matching build" → **unchanged** (the architect listed it; `guardBuild` keeps refusing, and `guardDeployed` is new cases). Only the message text after the fixed prefix changes, which the test doesn't assert.
14. `tests/tools/playwright-projects.test.mjs` › "`hosted` is listed only when E2E_TARGET=dev" → "…only when dev or staging (once each); never local, unset or prod". "`speed-data` is listed only when E2E_TARGET=dev…" → the same for dev or staging. "globalTimeout is 25 minutes when E2E_TARGET=dev and 12 otherwise" → "25 for dev and staging, 12 for local, unset and prod".
15. `tests/tools/regression-summary.test.mjs` › 'failed and missing hosted rows join "Failed tests" as "- hosted: <name>"; passing rows do not' → missing **and skipped** rows add `- hosted: <name>`; failed rows are listed once by their full title; the total equals the unique lines. › "hosted failures count toward the 20-name cap" → the same counting.
16. **Not in FR-10 (Gap 6):** `speed/speed-data.setup.ts` `expect(e2eTarget(), "the speed data is written only on dev").toBe("dev")` → `expect(isHostedTarget(e2eTarget()), "the speed data is written only on dev or staging").toBe(true)`. `hosted/hosted.spec.ts` "SMTP check runs only against dev" → "only against dev or staging" (FR-3.7 already says so). `fixtures.setup.ts`'s `target === "dev"` snapshot branch → dev or staging (FR-3.2).

No other existing assertion changes. Every existing `guards/parity.spec.ts`, smoke, journey and DB case stays byte-identical.

### Regression membership and prod safety
- **Every PR:** all of `tests/hooks` and `tests/tools` (new files included); the `guards` project (incl. `headers.spec.ts` and `parity-target.spec.ts`); smoke incl. the CSP listener self-test.
- **Staging runs:** everything in dev's nightly, plus smoke test 5 and the `csp` project.
- **Prod smoke (Sankar only):** the `smoke` project, tests 1–5 (4 skipped) and both self-tests (routed, no network writes). No other test is prod-safe.
- **Never against a hosted project:** SQL checks; `local-e2e.sh`; `row-counts.mjs` against dev or prod (refused by the host rule).

### If Q-A is (a) (protection kept on)
- New `vercel-bypass` setup project and `fixtures/bypass.ts`. Tests:
  - a request listener in every project asserts the `x-vercel-protection-bypass` header and the `_vercel_jwt` cookie never go to the Supabase origin (a self-test plants one);
  - `playwright-projects` lists `vercel-bypass` only on staging;
  - repo-config: `VERCEL_AUTOMATION_BYPASS_SECRET` only in the staging E2E step and never in `prod-smoke`.
- Every saved sign-in carries the bypass cookie (an auth-setup case).
- `specs/team.spec.ts:180` changes (a context without saved sign-in gains the cookie). That is an existing-test change for Sankar's approval.
- The smoke under prod rules needs the bypass too. That conflicts with "no secret in that step", so the rehearsal would no longer prove the prod job's shape exactly (to the architect if (a) is chosen).

### Gaps and questions (tester → architect unless marked)
> **Architect's decisions, 2026-12-11 (all technical, pre-approved; folded into the FRs):**
> 1. Accepted: missing **or skipped** hosted rows are listed (FR-4 N2).
> 2. Accepted: R12 covers `--json` on stdin, and any `--json` dispatch from a file (FR-9).
> 3. Accepted: parity messages name the target, and dev's text is byte-identical (FR-3.6).
> 4. Decided: the auth total comes from the `x-total-count` header, recorded first from the local stack by the verifier, with no fallback (FR-7).
> 5. Accepted: the script finds the root from its own path (FR-8).
> 6. Accepted: added as FR-3.8 and to FR-10.
> 7. Accepted as the smoke host rule under prod (FR-3.5).
> 8. Tightened: IPv6 means it contains `::` or has exactly 8 groups; times stay unchanged, with a test case (FR-4 N3).
> 9. Accepted: the verifier's one-off `gh api` read, logged (FR-4 N7).

1. **N2 drops skipped hosted rows** [Certain]. FR-4 N2 says a hosted row is listed "only when it is missing", because a failed or skipped test "is already listed by its full title". But `regression-summary.mjs` lists only failed tests, not skipped ones, so a skipped hosted row would vanish from "Failed tests". The tests pin "missing or skipped → `- hosted: <name>`" instead. Architect to confirm.
2. **R12 and `gh workflow run --json`** [Certain]. `gh workflow run` takes JSON inputs on stdin with `--json`, not `--input`. The tests block `--json` dispatches of `regression.yml` whose text holds `"target": "prod"` (any spacing), and any `--json` read from a redirected file. FR-9 should say so.
3. **Parity wording on staging** [Certain]. `helpers/parity.ts` writes "not applied on dev", "on dev only" and "missing on dev". On staging these would be wrong. The tests expect the target name (dev's text byte-identical). Architect to add this to FR-3.6.
4. **Auth user total** [Uncertain]. FR-7 doesn't say which header or field GoTrue's admin list returns the total in (likely `x-total-count`). The verifier records it from the local stack first, and the fixture uses that recording.
5. **`local-e2e.sh` root** [Likely]. The hermetic tests need the script to find the repo root from its own path (`$(dirname "$0")/..`), not from `git rev-parse` or the current directory. Builder interface note for the plan.
6. **FR-10 misses** `speed-data.setup.ts`'s dev-only assertion (item 16 above). Without the change, `speed-data` fails on staging and AC-1 can't pass.
7. **Smoke host rule under `E2E_TARGET=prod`** [Certain]. FR-3.2 gives `guardDeployed` an "exactly `cc.pulsebay.in` for prod" rule, but smoke doesn't call `guard.ts`, and the rehearsal runs prod rules against a `*.vercel.app` Preview. The tests pin these rules for smoke under `prod`:
   - `https:` only;
   - host `cc.pulsebay.in` or ending `.vercel.app`;
   - `E2E_EXPECT_APP_ENV` required (`production` or `staging`);
   - anything else refused at load.
8. **`mask-error` IPv6 rule** [Likely]. "Two or more `:` groups of hex" also matches clock times such as `20:30:00`. Over-masking is privacy-safe, so the tests don't pin times either way. Architect to tighten it or accept.
9. **N7's Node-24 check needs the network**, so repo-config checks only the shape and the version comment. The `runs.using: node24` proof is the verifier's one-off `gh api` read, logged in the session log.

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
