# Plan: Scheduled emails (06b)
Spec: ./spec.md · Status: approved (project coordinator, 2026-12-24), F1–F8 approved by Sankar as recommended (2026-12-24); Q1 answered: yes · Date: 2026-12-24
Branch: `claude/project-thread-97p2gp`. Locks: schema (needed; 06a holds it today). Architecture: not needed to build.

**Working method.** No role agents: one session does the work. Each step has a `test:` commit whose new tests fail for the stated reason, then a `build:` commit that touches no test path. Steps 1 to 3 (migration, grants, RLS, secret) also get a recorded red run and a separate security pass.

## Files that change
| Path | New/mod | Why | Step |
|---|---|---|---|
| `supabase/migrations/<date>000012_scheduled_emails.sql` | new | FR-1 | 1–3 |
| `tests/emails.sql`, `tests/emails-race.sh` | new | DB checks | 1–3 |
| `tests/shim.sql`, `tests/run.sh`, `tests/grants.sql`, `tests/rls.sql` | mod | C1–C3; run the new files | 1–3 |
| `supabase/functions/mailer/{index,render,send}.ts` | new | FR-2, FR-3 | 4, 5 |
| `supabase/config.toml` | mod | mailer entry | 5 |
| `tests/tools/mailer-render.test.mjs`, `mailer-send.test.mjs` | new | text and results | 4, 5 |
| `web/src/staff/settings/Emails.tsx`, `emails-data.ts` | new | FR-4 | 6 |
| `web/src/staff/settings/SettingsPage.tsx` | mod | the tab | 6 |
| `web/src/staff/settings/{Emails,SettingsPage}.test.tsx` | new | tests | 6 |
| `web/src/staff/pages/EmailWarning.tsx`, `EmailWarning.test.tsx` | new | AC-21 | 7 |
| `web/src/staff/pages/Home.tsx`, `Home.test.tsx` | mod | show it; new cases | 7 |
| `.github/workflows/deploy-dev-functions.yml`, `scripts/deploy-dev-functions.mjs` | new | FR-5 | 0a |
| `scripts/hosted-migrations.mjs`, `scripts/update-staging.mjs` | mod | the limited-token check, and reading the function names, move to the shared file, unchanged | 0a |
| `tests/tools/deploy-dev-functions.test.mjs` | new | FR-5 | 0a |
| `tests/tools/push-dev-migrations.test.mjs` | mod | C4: the list of workflows that may read secrets | 0a |
| `.github/workflows/regression.yml` | mod | two hosted rows | 8 |
| `tests/hooks/repo-config.test.mjs` and its fixtures | mod | C4: hosted rows | 8 |
| `web/e2e/hosted/emails.spec.ts`, `web/e2e/specs/emails.spec.ts` | new | AC-22; tab and switch | 8, 9 |
| `web/e2e/csp/csp.spec.ts`, `web/e2e/fixtures/**` | mod | C5, C6 | 9 |
| `README.md`, `REVIEW.md` | mod | FR-6; the fourth workflow with a secret (0a) | 0a, 8 |
| `sdlc/features/06b-scheduled-emails/**` | new | documents, evidence | all |

**Overlap with 06a (PR #28):** `Home.tsx`, `Home.test.tsx`, `tests/rls.sql`, `tests/run.sh`, and its views. So 06b starts after 06a merges. **With 06c:** the outbox and the mailer, so 06c comes after 06b.

## Migrations
One. Its date is set when step 1 starts, after 06a's. It isn't pushed to dev before the review in step 10.

## Steps
"Proof" always includes lint and typecheck with 0 errors.

- [x] **0. Go-ahead.** Coordinator approved intent, spec, plan, T1–T9 and C1–C6 (2026-12-24), on condition of F1–F8 and Q1. Sankar approved F1–F8 (2026-12-24); Q1: yes, all staff use `@pulsebay.in`. PR #28 is merged, proven on dev, and the schema lock is passed to 06b. Merge `main` and run every command in `CLAUDE.md` for a baseline.
- [x] **0a. "Deploy dev functions", in its own small PR (FR-5, C4's list).** First, because GitHub can start a workflow by hand only once its file is on `main`. Red: script not found; the secrets list names a workflow that doesn't exist. Proof: `npm run test:hooks`, with `tests/tools/update-staging.test.mjs` passing unedited. No migration, so no lock is needed. After the merge, a list-only run on dev proves the token, once Sankar has added it.
- [x] **1. The record and its guards (AC-12, AC-17).** Table, constraint, policies, guard trigger, C1, C3. Red: `relation "email_outbox" does not exist`. Proof: `npm run test:db`, every migration twice.
- [x] **2. Who, when and what (AC-1 to AC-10, figures).** `emails_due`, `email_payload`, `queue_scheduled_emails`, `emails_tick`, the job. Red: `function emails_due does not exist`. Near misses: 08:59 and 12:00, a Sunday, a Monday holiday, someone with only "this week" items, a super admin whose only waiting request is their own, a disabled owner. Proof: as step 1, plus the two-session race.
- [x] **3. Claiming, finishing and the super-admin functions (AC-13 to AC-16, AC-19, AC-20).** C2. Red: `function claim_emails does not exist`. Proof: as step 2.
- [x] **4. The email text (AC-7 to AC-11).** Red: `render.ts` not found. Proof: `node --test tests/tools/mailer-render.test.mjs`. Screenshots of both emails at desktop and 390 px go to the coordinator.
- [x] **5. The mailer (AC-14, AC-16, AC-17).** Red: `send.ts` not found. Every SES answer in AC-14 has a case, and so do AC-23's two refusals, with a fake SES. Proof: `node --test tests/tools/mailer-send.test.mjs`.
- [x] **6. Emails tab (AC-18 to AC-20).** The `SettingsPage` characterization test comes first. Red: no "Emails" tab. Proof: `npx vitest run src/staff/settings`.
- [x] **7. Home warning (AC-21).** Red: no warning. Proof: `npx vitest run src/staff/pages`; 06a's cases pass unedited.
- [x] **8. Hosted checks (AC-22, AC-23, C4's rows).** Red: 11 rows where 13 are expected. Proof: `npm run test:hooks`.
- [x] **9. e2e and the full suite (C5, C6).** Two tests, then every command in `CLAUDE.md`. e2e runs in CI if no local stack can start.
- [x] **10. Review and PR.** The three passes in `REVIEW.md`, with a security pass on the migration, the secret and the mailer. Fixes test first. The PR carries the AC → test → result table. CI green in about 10 minutes, or explained.
- [x] **11. Dev proof.** Needs owner steps 1 to 3 and `DEV_MIGRATIONS_DB_URL`. Run "Migrate dev", then "Deploy dev functions" (both from the branch, box ticked), then the dev regression from the branch. Both new rows must pass, with AC-23's two refused sends and one accepted send in the evidence. Copy the summary to `evidence/`.
- [x] **12. Merge and close.** Merge as `CLAUDE.md`'s "Merging" rule says (Sankar's standing OK, 2026-12-24): every check green on the latest commit, the review clean, and its one exact command. After the first green dev run from `main`: a docs PR with the roadmap (06b shipped, schema lock free, a new item for the end of Supabase's old `anon` and `service_role` keys) and the spec's architecture changes. Tell the coordinator that 06c can start, and that Sankar can run "Update staging" (spec, owner step 4). Claude never starts that workflow; Claude then dispatches the staging regression.

Turning emails on in production is Sankar's step at the R1a release, not part of this plan.

## Risks
| Risk | Mitigation |
|---|---|
| An email reaches someone it shouldn't (most serious) | table constraint, allowed list checked twice, AWS key limits, switch off by default, tests with a fake SES |
| Duplicate emails | unique key per person and day; claim by one mailer; nothing unconfirmed is sent again; library retries off |
| The migration behaves differently on a hosted project than in CI | the e2e stack applies it to real extensions; "Migrate dev" lists before it applies |
| The owner set-up isn't done when step 11 comes | steps 1 to 10 don't need it; the steps can be done now |
| 06a's views change during its review | the DB checks compare the emails with the views, so a change shows at once |
| CI takes longer | two short e2e tests only; time reported before merge |

**Riskiest steps:** 3 (secret and claiming) and 11 (first real use of the scheduler, Vault and SES).

**Rollback:** the switch stops scheduled emails at once. Reverting the merge leaves the table and an idle job, both harmless.

## Estimate
**[Guess]** Within the roadmap's 2 weeks. The unknowns are the owner set-up and the first hosted run.

## Proof of done
Every AC maps to a passing test in the spec's table; the full regression is green in CI and on dev with 13 hosted rows; no existing test changed except C1–C6; Sankar has seen both emails in a real inbox (staging checklist, before R1a).

## Deviations from plan
- Step 0a: besides the token check, the two small helpers that name the repository's functions and read `functions list` also moved to `scripts/hosted-migrations.mjs`, so they aren't copied. Update staging behaves as before; its tests pass unedited.

- Claiming: the mailer claims one email at a time, up to 20 a run, not 20 at once. If it stops midway, only one email is left unconfirmed.
- C4's row lists: the same 11 names also sit in `tests/tools/playwright-projects.test.mjs` and `tests/hooks/fixtures/regression-fr1.yml`, so those two change with `repo-config.test.mjs`, equally strictly.
- e2e: the switch is opened and cancelled, not used. A local stack's address is refused, and C6 forbids turning it on in a hosted project. The switch itself is covered by `tests/emails.sql` and `Emails.test.tsx`.
- AC-22's first row needs the job to have run once, so it can pass on dev and staging only after the first morning (08:30 IST) after the migration. Step 11 is timed for that.
- **C7, approved by the coordinator (2026-12-24, under Sankar's delegation of technical and regression decisions):** `SuperCards.test.tsx` line 102, from 06a, expected `first_contact_by_location` to be the only database function Home calls. AC-21's warning adds `email_health` for super admins. The test now compares only the calls to `first_contact_by_location`: still exactly one, with `p_days` 30. It no longer notices an unrelated new call on Home. This departs from step 7's "06a's cases pass unedited"; the alternative, a view made only to avoid the call, would have shaped the design around the test.
- **C8, approved by the coordinator (2026-12-24, under the same delegation):** `web/e2e/csp/read-rule.ts` allows one more exact line, `POST /rest/v1/rpc/email_health`, with cases in `guards/csp-read-rule.spec.ts` showing that similar names, other methods and 06b's writing functions are still flagged. Reason: the staging-only `csp` tests flag every database function except `whoami`, and a super admin's Home and Emails tab call this one. It is declared `stable`, so Postgres refuses a write in it. Found by staging run 51632278372, where 06a's `first_contact_by_location` failed the same rule; 06a changes the same files first, so `main` is merged again after that.
- Schema lock: free on `main` since PR #33 (06a, dev run 51624173303 green). 06b holds it from this commit, recorded here and in the PR. A feature branch may not edit `roadmap.md`, and no other schema work is under way, so the roadmap is updated once, at close-out.

## Session log
### 2026-12-24
- Done: read the SDLC skill, PRD v1.2 (§7.5, §9.2, §11, §13, §14), the technical design, 06a's documents and its built migration (PR #28), 04's and 05's notes for 06, the `admin` function, the workflows and the DB test set-up. Wrote intent, spec and plan.
- Checked on a scratch Postgres 16, not on any hosted project, with 06a's branch: its DB suite passes (990 checks); `action_items` can be read by a job with nobody signed in; `first_contact_by_location` can't; timings are in the spec.
- Not checked: `pg_cron`, `pg_net`, Vault and SES themselves. They can't run in this workspace. Taken from their documentation.
- No application code or migration written. No email sent.
- Decisions proposed: T1–T9 and C1–C6 (coordinator), F1–F8 and Q1 (Sankar).
- Flag for architecture.md: the spec's "Proposed architecture changes", including the end of Supabase's old API keys in early 2027.
- The coordinator (not Sankar) approved T1–T9, C1–C6 and the plan, on condition of F1–F8 and Q1. It asked for the AWS policy to be proven by refused sends as well as an accepted one (now AC-23), and for the old-keys item in the close-out.
- Next step: Sankar's answers on F1–F8 and Q1. Code waits until the coordinator says that 06a has merged, passed on dev and released the schema lock.
- PR #30 (Update staging) merged; `main` merged into this branch. Documents only: the staging route, owner step 4, FR-5, C4 and the risks now match it.
- Found while doing it: "Deploy dev functions" can't be started from this branch until its file is on `main`, so it is now step 0a, a small PR of its own.
- Next step unchanged.
- Step 0a built on the coordinator's go-ahead, and merged as PR #31 (6a07b53) with every check green. Red first: 20 tests failed on the missing script and workflow; then `test:hooks` 1,130 of 1,130.
- Not done yet: the list-only run on dev, which needs Sankar's `DEV_FUNCTIONS_TOKEN`. Steps 1 to 12 still wait for F1–F8, Q1 and 06a.
- Sankar approved all eight functional choices, F1–F8, as recommended (decision card, 16:24 IST). He also answered Q1: all staff will sign in with an `@pulsebay.in` address, so nobody needs to be added to the allowed list. No design change follows. Only 06a is still awaited before step 1.
- The coordinator said to start at 21:20 IST: 06a (PR #28) is merged and proven on dev. Steps 1 to 9 built, tests first. **The migration file is written and tested but not pushed**, because the 06a thread hasn't released the schema lock yet (its dev run from `main` is still going).
- Red runs: DB, `email_outbox` missing and two `service_role` functions missing; mailer, 20 and 37 tests on missing files; web, `Emails.tsx` missing, six tabs where seven are expected, no warning; rows, 7 tests on 11 where 13 are expected.
- Green: 1,096 DB checks, every migration twice, two-session races included; browser tests (`emails.spec.ts`, `action-list.spec.ts`) on a real local Supabase stack.
- On that stack, with real `pg_cron` 1.6.4, `pg_net` 0.20.4 and Vault 0.3.2: the job queued, started the real mailer through `pg_net`, and the mailer claimed and recorded the result. No Amazon key was present, so nothing was sent and the record says `no_ses_key`, as designed. SES itself is still unproven until step 11.
- `npm test`: 917 of 918 passed, the one failure being C7's test; 918 of 918 after C7. `test:hooks` 1,187 of 1,187; lint, typecheck and build clean.
- Own review, three passes over the branch and the unpushed migration: no Important finding. Accepted nit: `send_test_email` lets a super admin name any Supabase project address without a fresh code, so the mailer's secret could be sent there. It only starts the mailer; it can't claim, read or address an email.
- Next steps: when PR #32 (06a's speed fix) is on `main`, merge `main` and load `email_health` on Home only after the page's own data, through its `usePageLoaded()` hook, test first. When the 06a thread says that the schema lock is released, push the migration (copy in `/mnt/project-files/06b-scheduled-emails/draft/`) and open the PR.
- 06a released the schema lock (dev run 51624173303 on c02a6c6 green, checked on GitHub). `main` merged. The email check on Home now waits for the page's own data, test first. The migration is pushed; next is the PR.
- PR #34 opened; every check green on af40589. Sankar added the Amazon key and `DEV_FUNCTIONS_TOKEN` (2026-12-24, 22:24 IST). The token works: list-only run 51629104540. The key is proven only by the first test send.
- Step 11 is planned for 25 December from 08:00 IST: after the 02:00 nightly, so its parity check on `main` doesn't fail, and with the 08:30 job run in time for the new hosted row.

### 2026-12-25
- Step 11 started after the 02:00 nightly (51694285822, green). `main` merged in; PR #34 green on 1bc0733. Migrate dev: preview 51709826532 listed only 06b's file, apply 51709947145 left nothing waiting. Deploy dev functions: 51710133423 put `admin` and `mailer` on dev.
- Dev regression 51714497480 (1bc0733): 638 passed, 1 failed, 12 of 13 hosted rows. Parity clean, the email job ran, leads list 2,229 ms, Home 1,723 ms. **Failed: "Hosted: test email accepted by SES", `bad_content`**, so the mailer couldn't put the email together and never asked Amazon. Summary in `evidence/`.
- Likely cause, not confirmed because the workspace can't read dev: `render.ts` accepted only an https app address, and dev's `app_url` is set by hand to the laptop address (README, "Starting data"). Red: "a laptop's own address is accepted" failed with "the app address is missing or wrong". Fix: `http://localhost` and `http://127.0.0.1`, with or without a port, are accepted; everything the existing test refuses is still refused. The hosted row now names `app_url` on `bad_content`, so a different cause would show in the next run.
- Checks: `test:hooks` 1,188 of 1,188; lint and typecheck clean; guards 516 of 518. The two failures need a browser that a child process can't find in this workspace; both passed in run 51714497480 and run again on the PR.
- Reviewed the diff against REVIEW.md: no finding. The address comes only from the owner-set `app_url`, and only links use it.
- Next: PR green, deploy the functions to dev again, dev regression again, then merge.
- PR green on 8e42552; functions deployed again (51717800403). Dev regression 51717908328: 639 passed, 1 failed, 12 of 13 hosted rows. The app address was the cause of the first failure: the mailer now reaches Amazon. **New failure: `policy_open`** in the lock check (AC-23). That code covered both an open key and any other answer, such as a wrong key, so it doesn't say what to fix.
- C9, approved by the coordinator on 2026-12-25 under Sankar's delegation of technical and regression decisions (2026-12-24, 07:26 UTC); Sankar hasn't seen C9 itself. `policy_open` only when Amazon accepts a send that it should refuse; any other answer fails as `unproven_` and Amazon's error name (letters, digits and underscores only, 60 characters at most). Six cases of `mailer-send.test.mjs` changed to match and one case added for both checks; every case still fails closed. Red: eight cases got `policy_open`. AC-23 reworded.
- Next: PR green, deploy to dev, dev regression.
- C9 pushed; PR green on 6f1a544; functions deployed (51720877881). Dev regression 51720953127: 2 failed, 4 not run after the first, 12 of 13 hosted rows.
- **SES row: `policy_open`, which now means that Amazon accepted a send it should refuse.** The run doesn't say which of the two: another sender to Amazon's test mailbox, or our sender to `nobody@example.com`. Neither reaches a person. The policy in the spec uses the same conditions as AWS's own examples (docs, "Identity and access management in Amazon SES"), so the likely cause is that the key in dev has other permissions or belongs to another AWS user. Not confirmed: only Sankar can see AWS.
- **`approvals.spec.ts` journey at 1280 × 800, step 2: unexplained.** No "Rejected" message within 10 seconds of confirming the code. The same step passed at phone size in this run, and at both sizes in 51714497480 and 51717908328. This branch doesn't change approvals. If it fails again, investigate it before any re-run.
- **Blocked: needs Sankar to correct the Amazon key.** PR #34 doesn't merge without a green dev proof. If it hasn't merged by 02:00 IST, the nightly from `main` fails its parity rows, because dev has 06b's migration and `main` doesn't.
- Approvals failure in 51720953127, looked into without a new run. **Cause not confirmed.** What the logs show: the step took 17.5 s, and its last 10 s were spent waiting after "Confirm"; the whole step took 7.4 to 12.9 s in its five passing runs today. Step 1 just before it was slow too (14.1 s, against 7.4 and 8.1 s at the same size), so dev was slow at that moment. [Likely] a slow answer from dev; an error shown on the page (a refused code, for example) would look the same in the log.
  - Unlikely: a code used at the edge of its 30 seconds. By the timings, "Confirm" was pressed about 8 s into the window, and the helper never reuses a code.
  - 06b's job ticked at 04:05:00 UTC, about a second before the step began. Unlikely to be the cause: with emails off it touches only `email_outbox`, `settings` and its own run history, never leads or approvals, and tests running across the 04:10:00 tick passed.
  - The page's state at the failure is in the run's artifact (`regression-evidence-dev`, `error-context.md` and `trace.zip`, kept 30 days). This workspace's network can't download it.
- Sankar found that the limiting policy had never been created. He made it, and saved a new key in dev and staging (12:55 IST). `main` with PR #38 merged in; `test:hooks` 1,223 of 1,223; PR green on a9b0edd. `mailer` on dev is unchanged since 6f1a544.
- Dev regression 51748666964 (a9b0edd): **all 13 hosted rows green**. Amazon refused both sends it should refuse, then accepted the test email (AC-22, AC-23). One failure, 4 not run after it: the approvals journey at 1280 × 800, step 2, the same as in 51720953127.
- The page text (PR #38) shows what happened: the code was accepted ("Confirm it's you" had closed), "Reject request" was still saving, and there was no error. So the save hadn't finished within the 10 seconds that also cover checking the code.
  - Not 06b: its job last ran at 06:55 UTC, 47 minutes earlier, and nothing in 06b loads on `/approvals`.
  - Dev was slow at the time. The next three tests took 14.1, 17.6 and 14.4 s; the last two took 9.9 and 8.9 s in the last nightly (51694285822). Over the whole run dev wasn't slower: 537 s for the 100 tests common to six runs, against 443 to 558 s in the others.
  - [Likely] An accepted code makes the app reload every query on the page (`AuthContext.tsx`, `invalidateQueries()`), so the save competes with that burst. On a slow dev it can pass 10 s. This isn't new in 06b.
  - Follow-up for its own item: let the save go before the reload, or reload less. The test stays as it is.
- One more dev run, now that both failures have been looked into.
- Dev regression 51750660951 (f5f7e61): **640 passed, 0 failed, 13 of 13 hosted rows**; leads list 2,395 ms, Home 1,450 ms. PR #34 merged (ff0d764, 13:35 IST) with every check green, no review comment and `main` unmoved.
- The approvals failure has its own thread and fix (PR #39).
- Schema lock passed to 06c (coordinator, 2026-12-25). This PR updates the roadmap and architecture.md.
- Closing dev regression from `main` 51753948262 (f9f3ea9, PR #39 included): **640 passed, 0 failed, 13 of 13 hosted rows**; leads list 2,169 ms, Home 1,603 ms. The approvals journey's step 2 took 10.6 s at desktop size and 11.7 s at phone size, against 8.5 and 15.5 s in 51750660951. Step 4, which needs no code, took 11.9 s at desktop size (usually about 3 s), so dev still has slow moments of its own.
- Still to come: "Update staging" (Sankar), then the staging regression.
- 2026-12-27: Sankar ran "Update staging" (52046948261, then 52047086107 with the box ticked, 41bc9bf): 06b's migration applied, `admin` and `mailer` deployed. The scheduled staging run just before it (52034951421) failed 7 tests, all because staging didn't have 06b yet.
- Staging regression from `main` 52047524024 (41bc9bf): **657 passed, 0 failed, 13 of 13 hosted rows**; leads list 1,827 ms, Home 2,054 ms. The email job had run, and Amazon refused both sends it should refuse, then accepted the test email.
- **Still owed before R1a:** Sankar sees both emails in a real inbox (proof of done, staging checklist). The tests send only to Amazon's test mailbox.
