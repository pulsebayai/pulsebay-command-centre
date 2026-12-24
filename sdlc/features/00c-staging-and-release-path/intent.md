# Intent: Staging and the release path (00c)
Author: Sankar (drafted by sdlc-planner) · Status: approved (Sankar, 2026-12-11) · Date: 2026-12-11
Roadmap item: 00c-staging-and-release-path · Release: R1a (needed at the release gate) · Moves product metric: none directly. It makes R1a releasable and protects M1–M4 by proving that the hosted copy we release from matches the code.

Sources: the repo on `origin/main` at 9bd7a69 (04 merged), the 00b intent, spec and plan (out-of-scope list, Stage 5 review Nits N1–N7, decisions 5–7), `sdlc/releases/README.md`, `.github/workflows/{ci,regression}.yml`, `web/vercel.json`, `web/e2e/**`, `.claude/hooks/production-gate.mjs` and `allowed-supabase-refs`. The PRD and the technical design (Claude Docs) weren't read in this session.

## Problem
**R1a can't be released today, and nothing outside dev is checked.**

1. **The release gate can't run.** `sdlc/releases/README.md` says "No release is possible until staging exists". Release steps 2, 3 and 7 need three things:
   - a staging copy built only by `supabase db push`;
   - a regression run against staging's *deployed* URL;
   - a smoke-only run against prod.

   None of these exist. `regression.yml` offers only `target=dev`. It tests an app built on the GitHub runner, never a Vercel deployment. The e2e guard refuses every remote app URL (`E2E_BASE_URL`).
2. **Vercel isn't set up for this repo** (00 spec: "No Vercel project is connected to this repo today"). Nothing yet proves the rule "a push to `main` never reaches production". Nothing checks that the five security headers in `web/vercel.json` actually arrive in the browser.
3. **There is no Content-Security-Policy.** This is known debt (medium), originally "add in 00b or 1b". Without one, an injected script could read the sign-in session, and R1b brings KYC.
4. **Gaps in the nightly from 00b's review** (deferred, because fixing them in 00b would have forced the closing run to be repeated):
   - **N1:** a hosted row that is "missing" or fails to report can still end in a green nightly, so Sankar would get no email. This matters most.
   - **N2:** duplicate names in the summary's "Failed tests".
   - **N3:** `dev.error.txt` may contain host names, IPs or the `parity_reader.<ref>` user name.
   - **N4:** the comment about concurrency in `regression.yml` is wrong.
   - **N7:** `actions/cache` isn't pinned to an exact version (SHA).
5. **Local e2e is only half solved.** It works on the workstation, but only through a manual set of steps that the 04 verifiers typed by hand each time:
   - a scratch worktree with no `supabase/.temp`;
   - `supabase start` with a list of services left out (`-x`);
   - `db reset --local`;
   - a build with keys read from `supabase status`;
   - then `E2E_TARGET=local npm run test:e2e`.

   CLAUDE.md and architecture.md still say local e2e "doesn't yet" work and send everyone to CI. What's left is to make it one repeatable command and correct those two documents. The `supabase/.temp` pinning itself is no longer a blocker.

Cost today: nothing has been lost. The product is pre-launch with made-up data. But every feature from 05 to 07 lands on `main` with no staging check. The R1a release would stall at its gate, and the CSP would be added at the last minute.

## Proposed outcome
1. **Staging exists and passes.**
   - A `pulsebay-cc-staging` Supabase project, built only by `supabase db push --remote` and set up like dev (see "Owner actions").
   - `regression.yml target=staging` runs the full suite against the **Vercel Preview deployment of a `main` commit**, not a runner build. That includes the 11 hosted rows (parity, speed and hosted-only settings) for staging.
   - A green run's summary is kept as evidence.
2. **Vercel is connected.**
   - There is one project in Sankar's Pro account, with root `web/`.
   - Preview deployments use the staging Supabase.
   - **A push to `main` creates no Production deployment.** Production is reached only by `vercel promote` at the release gate, which the production-gate hook already reserves for Sankar.
   - CI finds the Preview URL for a commit by itself, so nobody pastes URLs.
3. **Headers and CSP are checked.**
   - Smoke checks the five `vercel.json` headers on any deployed URL (`E2E_EXPECT_VERCEL_HEADERS`).
   - A CSP is added. It starts in report-only mode on staging and is switched to enforced once staging is clean (00b decision 6).
   - Smoke and e2e fail on any CSP violation in the browser console.
4. **There is a prod-smoke target.**
   - `regression.yml target=prod` runs **smoke only**. It holds no service key, runs no fixtures, auth, e2e, speed or hosted project, and writes nothing.
   - A guard test proves all of that.
   - The prod project is created just before the R1a release (00b decision 7). Until then, the target is proven by the guard test and by one smoke-only run under prod rules against staging, which must write 0 rows.
5. **Nightly hardening (N1, N2, N3, N4, N7).**
   - A missing or failed hosted row fails the run, so the failure email goes out (N1).
   - "Failed tests" lists each name once (N2).
   - `*.error.txt` masks hosts, IPs and the ref suffix (N3).
   - The concurrency comment is corrected (N4).
   - Every third-party action is pinned by SHA (N7). Also, the four `@v4` actions move to their Node-24 versions, as flagged at 00b's merge.
6. **Local e2e in one command** on the workstation. It never touches Sankar's `supabase/.temp`, and CLAUDE.md and architecture.md are corrected to match.
7. **Sentry, if question 6 keeps it** (see that question). It would run on staging and dev only, with personal data stripped. Prod builds would have no DSN.

## Users & systems affected
- **Sankar:**
  - the owner steps below (about 3–4 hours in total, spread across the feature);
  - a staging URL for the release checklist;
  - failure emails for staging runs.
- **Raja, staff and landlords:** nothing changes in the app. The only differences anyone could notice are the CSP (it is meant to be invisible) and, if kept, Sentry.
- **Systems:**
  - `.github/workflows/regression.yml` (targets `staging` and `prod`, a gate step, finding the Preview URL) and `ci.yml` (action pins and bumps);
  - `scripts/regression-summary.mjs`;
  - `web/vercel.json` (CSP);
  - the e2e harness: `web/e2e/helpers/env.ts`, `fixtures/guard.ts`, `playwright.config.ts`, `smoke/smoke.spec.ts`, `tests/tools/*` (tester);
  - a local-e2e script (`scripts/`) and an npm script;
  - `sdlc/releases/README.md`;
  - if Sentry is kept, `web/src/main.tsx`, `web/package.json` and a new `web/src/shared/` module.
- **Not touched:** migrations, `supabase/seed.sql`, `supabase/config.toml`, `supabase/functions/**`, every lead, approval and settings screen, and the PR CI's ephemeral-Supabase design.

## Success metrics
These are checked before the feature closes. Each one is proven by a run or a test, not by a claim.
1. **Staging green.** One `target=staging` dispatch against the Preview URL of a `main` commit passes every suite row and all 11 hosted rows:
   - parity row 1 reads "N of N migrations";
   - parity rows 2 and 3 show 0 differences;
   - both speed rows are under 3 s;
   - run scope is ok.

   The summary is committed in `evidence/`.
2. **No accidental production.** After `main` moves at least once during 00c, Vercel's deployment list and GitHub's deployments for this repo show **0 Production deployments**. A screenshot or API read goes in `evidence/`.
3. **Headers and CSP.**
   - Smoke on staging asserts the five headers and the enforced CSP.
   - A planted case shows that the check catches a missing header (no false pass).
   - A full staging run with the CSP enforced has 0 CSP console errors.
4. **Prod smoke is safe.**
   - The guard tests prove that `E2E_TARGET=prod` refuses every data-writing project and fails if a service key is present.
   - A smoke-only run under prod rules against staging is green, and its run-scope check shows 0 rows created.
5. **The nightly can't stay green by mistake (N1).**
   - A planted missing or failed hosted row turns the run red. This is proven the way 00b's P1 proof was, on a throwaway branch.
   - The N2 and N3 cases have tests that fail first.
6. **Local e2e.**
   - The single command runs the whole e2e suite green on the workstation.
   - A checksum of `supabase/.temp` taken before and after the run is identical.
7. **No regressions.**
   - The full suite stays green, and no test is edited to make it pass.
   - The median PR CI time stays at 10 minutes or less.
   - The dev nightly stays green through the feature.
8. **(Only if Sentry is kept.)**
   - One test error each from dev and from staging arrives in Sentry. Neither carries an email, name, phone number, token, key, IP or query string.
   - PR CI and nightly builds send nothing.

## Constraints
- **Schema lock: not needed.** 00c adds no migration. Staging is built from the existing files, and the `parity_reader` role is created by hand, outside the migrations, as it was on dev. If the first staging run uncovers something that only a migration can fix, that's `Blocked - needs architect`. 00c would then have to wait for the schema lock, which 05 is likely to hold.
- **Architecture lock: recommended** (nobody holds it today). 00c changes "Environments & deploy" (staging is created, the Vercel set-up, how local e2e runs), the Release & regression policy (targets, nightly lanes), "External integrations" (Sentry, if kept) and "Known debt" (CSP). 00b got by without the lock by flagging its changes for the docs PR after merge, and that would work here too. Holding the lock is cleaner, because 05–07 don't need it. The orchestrator claims it on `main`, with Sankar's OK.
- **Running alongside 05–07:**
  - Shared files: `web/e2e/smoke/smoke.spec.ts`, `playwright.config.ts`, `fixtures/guard.ts`, `tests/tools/*` captures and, if Sentry is kept, `web/src/main.tsx`.
  - Whichever feature merges second rebases and re-runs the full suite (Batch rule).
  - 00c makes no change to any spec under `web/e2e/specs/`.
- **Owner-only actions:** everything on staging, Vercel, Sentry, secrets and DNS belongs to Sankar (CLAUDE.md, the production-gate hook). Claude has no hosted access beyond dispatching dev runs.
- **Actions minutes:** the budget is set (00b 11b). A staging run costs about as much as the dev nightly, roughly 20 minutes (see question 4).
- **Free Supabase plan:** about two active free projects per account [Likely], and dev is one of them. A free project pauses after about a week without use (see question 4).
- **Size:**
  - about 2 weeks with Sentry (10–11 build days);
  - about 1.5 weeks without it (8 build days);
  - plus Sankar's owner steps. Staging-dependent steps can't start until owner steps A–C are done, so N1–N7 and local e2e are built first.
  - Size guardrail: if staging isn't green by build day 7, Sentry (if kept) moves out of 00c rather than stretching it.
- **Fixtures:** made-up names and `@example.test` emails only. Staging holds made-up data only. No data-writing test ever runs against prod.

## Behaviour that must not change
- Every must-not-break flow from product.md:
  - two-step sign-in, the 10-minute fresh-code check and the 60-minute idle sign-out;
  - team management and the audit log;
  - versioned prices;
  - the lead rules;
  - the approvals rules from 04;
  - landlords never see leads, settings or KYC.
- **PR CI:**
  - an ephemeral Supabase built from the migrations, with no secrets;
  - every migration run twice;
  - the docs-only skip;
  - the `all-green` gate;
  - a median of 10 minutes or less.
- **The dev nightly:**
  - 02:00 IST from `main`;
  - one lane per target;
  - the same 11 hosted row names (a fixed interface);
  - failure emails to Sankar;
  - the evidence rule (per-attempt artifacts, summaries committed before a re-run).
- The five existing `vercel.json` headers and the SPA rewrite.
- **The production gate:**
  - no `--prod`, `promote`, `rollback` or `alias` from Claude;
  - no `supabase` commands against a ref that isn't on the allowed list;
  - no `config push`.
- **No test weakened.** The e2e guard still refuses every Supabase host it doesn't know, and "remote app URL" is added only for staging and prod.

## Out of scope
- **The prod Supabase project, prod secrets, `cc.pulsebay.in` and `onboard.pulsebay.in` DNS, and the real `vercel promote`.** These happen at the R1a release (00b decision 7). 00c only makes them ready to do.
- **The PRD 14.1 foundation gate:** counsel and CA sign-offs, entity details and the restore drill.
- **Parity on prod.** It would need a prod `parity_reader` URL as a GitHub secret. Sankar decides that at the release, not now.
- **The fake Hub** (1b).
- **S3, KMS and GuardDuty** (1b).
- **The `.test` email guard** (06).
- **Sentry on prod:** prod builds have no DSN (00b decision 5).
- **Moving CI's DB tests to Postgres 17** (separate known debt).
- **Raising PostgREST Max rows.** Staging stays at the default of 1,000 or more; it is only checked.

## Settled earlier (not questions)
From 00b's intent (2026-12-08):
- 00b decision 5: Sentry on the free plan, dev and staging only.
- 00b decision 6: the CSP runs report-only on staging first, then is enforced.
- 00b decision 7: the prod project is created just before R1a.
- Staging is a free Supabase project in the Gmail account that holds dev. The Vercel project is in Sankar's Pro account.
- Failure emails go to Sankar only, through GitHub's built-in notifications.

## Questions for Sankar

> **Answered at the intent gate (Sankar, 2026-12-11): "confirm the rest".** Every recommendation below is accepted as written: Q6 is (a), Sentry moves out of 00c to an error-monitoring item (prod included) decided before R1b. 00c takes the architecture lock; it needs no schema lock.
These are functional and owner decisions. Each has a recommendation, so you can simply confirm it.

1. **Staging project details.** Where does staging live?
   - **Recommend:**
     - the free plan, in the same Gmail Supabase account as dev;
     - the same region as dev (Mumbai, if dev is there), so the speed figures can be compared;
     - "automatically enable RLS" unticked at creation (architecture.md, known debt).
   - **Please check:** the account has room for a second active free project. If another free project already exists there, it has to be paused or moved first.
2. **The staging web address.**
   - (a) **Recommend:** Vercel's fixed address for the `main` branch (`…-git-main-….vercel.app`). It needs no DNS and costs nothing.
   - (b) `staging.cc.pulsebay.in`. This needs a DNS record from you and adds nothing for a made-up-data copy.
3. **Who can open staging.**
   - (a) **Recommend:** keep Vercel's Preview protection on, so only people signed in to your Vercel team can open it. CI gets in with Vercel's "Protection Bypass for Automation" secret, which you create. Raja can use a Vercel share link when he needs to look.
   - (b) Turn protection off. This is simpler, but anyone with the URL reaches the sign-in page. They still can't sign in without an invite.
4. **How often staging is tested, and who starts the runs.**
   - **Schedule. Recommend:**
     - a full staging run **twice a week** (Wednesday and Sunday, 03:00 IST);
     - a run on demand before every release.

     Twice a week keeps the free project from pausing for about 40 extra Actions minutes a week. A nightly staging run doubles the nightly cost (about 600 minutes a month) without much gain, because dev already runs every night.
   - **Who starts them. Recommend:** Claude may start staging regression runs itself, as it does for dev. They write only made-up, tagged fixture data. Everything else on staging stays yours alone: `db push`, settings, secrets and the function deploy.
   - **Prod smoke:** started only with your OK at that moment, as release step 7 says.
5. **Keep staging off Claude's allowed list.**
   - **Recommend:** don't add the staging ref to `.claude/hooks/allowed-supabase-refs`. The hook then blocks every `supabase db push`, `migration repair`, `functions deploy` and `psql` against staging from Claude's Terminal. Staging changes only from your Terminal.
   - 00b's out-of-scope note had said the opposite, so this is a change. Your owner steps use a separate staging folder (see "Owner actions"), so your dev link in `supabase/.temp` never moves.
6. **Is Sentry still worth doing in 00c?** This challenges 00b decision 5. With prod builds carrying no DSN, Sentry only ever sees errors from you and the test runs on dev and staging. Those errors are already visible: smoke and e2e fail on any console error, and the CSP violations will show up the same way.
   - (a) **Recommend:** move Sentry out of 00c. Decide on error monitoring once, for prod included, before R1b, when real client contacts use the portal. 00c then takes about 1.5 weeks. The cost is that R1a launches with no error reporting on prod, as it would have under decision 5 anyway.
   - (b) Keep it as decided (about 2 more days). If you do, I recommend:
     - a Sentry account under `ai@pulsebay.in`, so it's company-owned;
     - the EU data region (there's no India region);
     - "Prevent storing IP addresses" switched on;
     - a DSN only in the staging Preview and your laptop's `.env.local`;
     - no DSN in CI-built apps, so test runs don't use up the free quota.

     Note: the free plan has one user, so only you would see it.
7. **When the CSP is enforced.**
   - **Recommend:** enforce it within 00c, once one full staging run and your own click-through on staging show no CSP errors in report-only mode. Waiting a set number of days adds calendar time but no evidence, because staging has no other users.
   - The alternative is report-only for a week on staging, then enforce.
8. **Staging accounts and email.** **Recommend:**
   - the same bootstrap super admins as dev (you and Raja);
   - the e2e fixture super admin added to the bootstrap list, as on dev (decision 2026-12-02);
   - a `regression@pulsebay.in` landlord account at HQ on staging, so each staging run sends one sign-in email to the same alias;
   - **separate SES SMTP credentials for staging**, so either environment's credentials can be revoked on its own;
   - staging's `app_url` setting pointing at the staging address. Otherwise invite emails from staging would link to `cc.pulsebay.in`.

## Owner actions (Sankar)
The exact sequences go into plan.md at Stage 3a, after Stage 2 settles the details. This is their shape and order, so you can plan your time. Every Terminal sequence starts from `cd ~/projects/pulsebay-command-centre`.

- **A. Create the staging project** (Supabase dashboard, Gmail account; about 15 minutes):
  1. New project `pulsebay-cc-staging`, in the region from question 1, with "automatically enable RLS" unticked.
  2. Save the database password in your password manager.
  3. Under Settings → API, check that Max rows is 1,000 or more.
  4. Send Claude the project ref only (it isn't a secret). Never send keys.
- **B. Build staging from the migrations** (Terminal; about 20 minutes). This uses a separate folder, so your dev link never moves:
  ```bash
  cd ~/projects/pulsebay-command-centre                          # the project folder (linked to dev)
  git switch main && git pull                                    # latest main
  git worktree add --detach ../pulsebay-cc-staging main          # a second folder for staging only (main is already checked out here)
  cd ../pulsebay-cc-staging                                      # work there from now on
  supabase link --project-ref <staging-ref>                      # links only this folder to staging
  cat supabase/.temp/project-ref                                 # must print the staging ref
  supabase db push --remote --dry-run                            # lists every migration file
  supabase db push --remote                                      # builds staging; answer Y
  supabase migration list --remote                               # every migration on both sides
  supabase functions deploy admin                                # the admin function on staging
  ```
  Then:
  - run the seed in staging's SQL editor, with `app_url` set as in question 8;
  - add the fixture super admin to the bootstrap list, as on dev.
- **C. Staging settings by hand** (dashboard; about 30 minutes):
  - copy dev's Auth settings: sign-up off, email code, TOTP and the email template;
  - SMTP with the staging SES credentials;
  - create `parity_reader` exactly as on dev (00b FR-9 step 4);
  - invite `regression@pulsebay.in` from staging's Team page.
- **D. Vercel** (dashboard; about 30 minutes):
  1. Import the repo into the Pro account with root `web/`.
  2. Set it so a push to `main` makes no Production deployment. The exact setting comes from the architect at Stage 2.
  3. Set the Preview environment variables to staging's URL and anon key. Leave Production empty.
  4. Set Preview protection as answered in question 3, plus the bypass secret.
- **E. GitHub secrets** (Terminal; about 10 minutes). The exact names come at Stage 2:
  ```bash
  cd ~/projects/pulsebay-command-centre    # the project folder
  gh secret set STAGING_SUPABASE_URL       # paste when asked; never in chat
  ```
  The same goes for the staging anon key, service key, parity URL and the Vercel bypass secret.
- **F. Merge OK** at the end. Claude can't merge.
- **G. Only if Sentry is kept:**
  - create the Sentry organisation and project;
  - switch IP storage off;
  - put the DSN in Vercel Preview and your `.env.local`.

## Technical points for the architect (not decided here; pre-approved, so they are logged rather than gated)
- **Vercel:** how "no Production deployment from `main`" is enforced. Options include a separate production branch name, or `git.deploymentEnabled` while `main` still builds Previews. The rule must be testable through the deployments API.
- **Finding the Preview URL:** for a commit, through GitHub's deployment statuses, which Vercel posts. That needs only `GITHUB_TOKEN` with `deployments: read`, not a Vercel token.
- **E2E harness:**
  - `E2E_TARGET` gains `staging` (data-writing allowed) and `prod` (smoke only);
  - remote `E2E_BASE_URL` is allowed only with those targets;
  - `build-target.json` is replaced by a check against the deployed app;
  - the guard's host allowlist gains the staging ref only;
  - `E2E_TARGET` in `regression.yml` becomes `$TARGET` (00b note).
- **Speed data on staging:** 2,000 tagged leads, created once, as on dev.
- **CSP:**
  - one `vercel.json` serves Preview and Production. Report-only versus enforced is a step in time, not a per-environment split, unless the architect chooses a host-conditional header;
  - `connect-src` must list the staging Supabase host now and prod's later;
  - Sentry's ingest host is added only if Sentry is kept.
- **N1–N4 and N7** as written in the 00b reviewer entry. The four `@v4` actions are bumped to their Node-24 majors and every action is pinned by SHA.
- **Local e2e:** a script that runs the proven scratch-worktree method (or `supabase --workdir` on a temporary copy):
  - it stops the stack and removes the worktree on exit;
  - it never touches `supabase/.temp`;
  - it prints the 04 env var names.

  The CLAUDE.md "Verification commands" line for e2e changes with Sankar's approval (CLAUDE.md is an oversight file), through the docs PR on `main`.
- **Release kit:** `sdlc/releases/README.md` is updated:
  - drop "No release is possible until staging exists";
  - name the staging folder;
  - add the bypass header;
  - add the `target=prod` command.

## Estimate
- **With Sentry (question 6b):** about 10–11 build days (about 2 weeks):
  - N1–N7, action bumps and local e2e: 1.5 days;
  - harness targets, the remote URL, finding the Preview URL and the prod guard: 3 days;
  - headers and CSP (report-only, then enforced): 1.5 days;
  - Sentry: 2 days;
  - the first green staging run, the schedule, evidence and fixes: 2 days;
  - review: 0.5–1 day.
- **Without Sentry (question 6a, recommended):** about 8 build days (about 1.5 weeks).
- **Sankar's owner time:** about 3–4 hours across steps A–F.
- **Calendar risk:** the staging-dependent work waits for steps A–E. Doing A–C in the first two days keeps the estimate.
