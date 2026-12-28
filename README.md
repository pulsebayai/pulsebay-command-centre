# Pulsebay Command Centre

Pulsebay's internal system for the whole customer journey: leads → proposals → onboarding and KYC → agreements and deposits → subscriptions and dues → move-out. Staff use it at `cc.pulsebay.in`. Clients use the onboarding portal at `onboard.pulsebay.in`, which is the same app showing a different front door.

It is separate from Pulsebay Hub (`support.pulsebay.in`). It has its own database and its own sign-in. Later it will read a little from Hub (rooms, tickets) and send Hub the list of active companies, through two Hub edge functions.

- **Web app:** React + Vite + Tailwind + TanStack Query. Hosted on Vercel.
- **Backend:** Supabase (Postgres with row-level security, email-code sign-in plus authenticator app, edge functions, scheduled jobs).
- **Files (from release 1b):** Amazon S3 in Mumbai, encrypted with Pulsebay's own key, malware-scanned, with a locked backup copy.
- **Email:** Amazon SES (Mumbai), sending from `hi@mail.pulsebay.in`. This is the same sending domain Hub uses.

The PRD (v1.2) and the technical design are Claude Docs in the *Pulsebay Coworking* project. `docs/` explains where to find them.

```
web/                              React app (Vercel's root directory)
  src/staff/                      Staff app: sign-in, authenticator, team, and later leads, proposals…
  src/portal/                     Client onboarding portal (placeholder until 1b)
  src/shared/                     UI kit, Supabase helpers, logo
supabase/migrations/              Database: tables, security rules, actions (run in order)
supabase/seed.sql                 Starting data: settings, locations, the two super admins
supabase/functions/admin/         Edge function for account actions that need the service key
supabase/auth-email-template.html The "your sign-in code" email
tests/                            Local database tests (Postgres 16)
```

---

## Environments

| | Dev | Staging | Production |
|---|---|---|---|
| Supabase project | `pulsebay-cc-dev` | `pulsebay-cc-staging` | `pulsebay-cc` |
| Supabase account | free account (Gmail) | free account (Gmail) | Pro account `ai@pulsebay.in` |
| Web | `npm run dev` on a laptop | Vercel preview deployments | `cc.pulsebay.in`, `onboard.pulsebay.in` |
| Data | made-up only | made-up only | real customers |
| Hub link | fake Hub | fake Hub | real Hub, turned on after a one-company test |

**Never put real customer details, KYC or agreements in dev or staging.** The app shows a coloured strip on both as a reminder.

Free Supabase projects pause after about a week with no use. To wake one, open it in the dashboard and click **Restore**.

---

## Setup

Do steps 1–3 once for each of the three Supabase projects, starting with dev. Step 4 is once in total.

### 1. Create the Supabase project

1. Sign in to the right account (see the table above) → **New project**, in the **Mumbai (ap-south-1)** region. Use a long database password and keep it in the password manager.
2. **Database:** with the Supabase CLI installed:
   ```bash
   supabase link --project-ref <project-ref>
   supabase db push          # runs every file in supabase/migrations/ in order
   ```
   You can also paste each migration file into the SQL editor and run them in order.
3. **Starting data:** run `supabase/seed.sql` in the SQL editor. It sets the two super admins (`sankar@pulsebay.in`, `rajak@pulsebay.in`), the app addresses and the five locations. On dev and staging, change `app_url` to the address you'll use.

### 2. Authentication settings (dashboard)

1. **Authentication → Sign In / Providers → Email**
   - Email: on.
   - **Allow new users to sign up: off.** Accounts are made only by a super admin's invite (through the `admin` function) or by you in step 3.
   - Email OTP expiry: `600` seconds. Email OTP length: `6`.
2. **Authentication → Multi-Factor:** make sure **TOTP (authenticator app)** is enabled. The database refuses every staff read unless the session has passed the authenticator step.
3. **Authentication → Emails → Templates → Magic Link:** paste `supabase/auth-email-template.html` and use the subject written at the top of that file. The email then shows the 6-digit code instead of a link.
4. **Authentication → Emails → SMTP settings:** turn on custom SMTP.

   | Setting | Value |
   |---|---|
   | Host | `email-smtp.ap-south-1.amazonaws.com` |
   | Port | `587` |
   | Username / Password | SES SMTP credentials (see step 4) |
   | Sender email | `hi@mail.pulsebay.in` |
   | Sender name | `Pulsebay Command Centre` |

5. **Authentication → URL configuration:** set Site URL to the app address (`https://cc.pulsebay.in` in production).
6. **Production only:** under **Authentication → Rate limits**, keep the email limit low (for example 30 an hour). Under **Settings → Add-ons**, turn on **Point-in-time recovery** if the budget allows. Otherwise, daily backups on Pro are the minimum.

### 3. Edge function and first sign-in

```bash
supabase functions deploy admin --project-ref <project-ref>    # accounts and authenticators
supabase functions deploy mailer --project-ref <project-ref>   # sends the app's emails
```

Both get Supabase's own values (`SUPABASE_URL` and the keys) automatically. `mailer` also needs the project's Amazon key: add `SES_ACCESS_KEY_ID` and `SES_SECRET_ACCESS_KEY` under **Edge Functions → Secrets**.

Run `supabase/seed.sql` (step 1.3) before you make the logins: it says who becomes a super admin.

Then create the two super admin logins. Public sign-ups are off, so do it by hand:

1. **Authentication → Users → Add user → Create new user**: email `sankar@pulsebay.in`, any long random password (it is never used), and tick **Auto confirm user**.
2. Repeat for `rajak@pulsebay.in`.
3. Each of you opens the app, signs in with the emailed code, and sets up an authenticator app (Google Authenticator, Microsoft Authenticator or a password manager). Keep the authenticator's backup or a second device. If one of you loses your phone, the other resets it from **Team**. If both of you lose your phones, someone has to delete the factor in the Supabase dashboard.

Everyone else is invited from **Team** in the app.

### 4. Vercel, DNS and SES (once)

**SES.** The `mail.pulsebay.in` identity already exists for Hub. In IAM, create a separate user `pulsebay-cc-mailer` for Command Centre so each app can be cut off on its own:
- SMTP credentials for the sign-in emails: **SES → SMTP settings → Create SMTP credentials**. Use these in step 2.4 for each project.
- An access key for the email queue (used from release 1a, PR 4): attach only this policy:
  ```json
  { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Action": ["ses:SendEmail", "ses:SendRawEmail"], "Resource": "*",
    "Condition": { "StringEquals": { "ses:FromAddress": "hi@mail.pulsebay.in" } } }] }
  ```

**Vercel.** One project, `pulsebay-cc`, in the `pulsebay-ai` team, built from this repo with **Root directory `web`** and the **Vite** framework preset (set up in 00c; the exact steps are owner step D in `sdlc/features/00c-staging-and-release-path/spec.md`).

Vercel builds a Preview for every push, `main` included. The production branch is `vercel-production`: it exists on GitHub at a fixed commit and is never pushed, moved, renamed or deleted. So `main` never deploys to production. Three guards keep Production empty until the R1a promote: the production-gate hook (Claude can't push to that branch or run `vercel --prod`, promote, rollback or alias), `web/vercel.json`'s `git.deploymentEnabled` turned off for `vercel-production`, and the dashboard's **Ignored Build Step**, which cancels every Production build. The project's first deployment, which Vercel always makes Production, was cancelled by that guard.

Staging is the Preview of `main`: each commit has its own Preview URL, which the staging regression run tests, and the branch alias `pulsebay-cc-git-main-pulsebay-ai.vercel.app` is the address for people. Staging's Supabase project is changed only by Sankar, with the **Update staging** workflow (see "Updating staging from GitHub"), or from his own `../pulsebay-cc-staging` folder as a fallback.

Under **Settings → Environment Variables**:

| Variable | Production (set at R1a) | Preview |
|---|---|---|
| `VITE_SUPABASE_URL` | production project URL | staging project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | production's publishable key (`sb_publishable_…`), never the secret one | staging's publishable key |
| `VITE_APP_ENV` | `production` | `staging` |

The Production env vars wait for R1a: nothing is set for Production until then.

At R1a release step 6 (`sdlc/releases/README.md`), before the promote, Sankar sets the Ignored Build Step from the guard to **Automatic**, after the Production env vars. The PR that adds the prod Supabase host to the CSP is merged earlier, before the final staging test, so that the tested version is the one promoted. Production is then reached only by `vercel promote` of the staging-tested `main` Preview, which rebuilds it with the Production env vars.

Add the domains `cc.pulsebay.in` and `onboard.pulsebay.in` to the project. Both go to production.

**DNS** (wherever `pulsebay.in` is managed): add a CNAME for `cc` and another for `onboard`, each with the value that Vercel shows for it under **Settings → Domains** (it is specific to the project). In Cloudflare, set both to **DNS only**. This doesn't touch the Google Workspace or `mail.pulsebay.in` records.

### Updating Supabase from Terminal (Supabase CLI)

Once you've set it up, the database and the edge functions can be updated from the project folder, so you don't need to copy and paste into the SQL editor.

**One-time set-up on your Mac:**
```bash
brew install supabase/tap/supabase            # install the Supabase command-line tool
supabase login                                # sign in with the account that owns the project
cd ~/projects/pulsebay-command-centre        # go to the project folder
supabase link --project-ref <project-ref>     # dev: jaqwsprupfztbsondmpc
```
If a project's migrations were first run by pasting them into the SQL editor, record them once, so they aren't run again:
```bash
supabase migration repair --status applied <timestamp> <timestamp> --remote
```

**Each update:**
```bash
cd ~/projects/pulsebay-command-centre        # go to the project folder
git checkout <branch>                         # main, or the pull request's branch to try it first
git pull                                      # download the latest changes
supabase migration list --remote              # see which migrations the project hasn't had yet
supabase db push --remote                     # run them; check the project name in the prompt before saying yes
supabase functions deploy admin --use-api     # only when the release notes say it changed
supabase functions deploy mailer --use-api    # the same
```

Always add `--remote` to the database commands. Without it, the tool looks for a local copy of Supabase, which needs Docker.

**Before pushing to staging or production,** run `supabase link --project-ref <ref>` for that project. Then check the project name in the `db push` prompt. Production is under the `ai@pulsebay.in` account, so sign in with `supabase login` as that account first.

### Local development

```bash
cd web
cp .env.example .env.local     # put the dev project's URL and publishable key in it
npm install
npm run dev                    # http://localhost:5173  (the portal is at /portal)
```

---

## How access works

- **Sign-in has two steps:** a code by email, then a code from the person's authenticator app. Until the second step is done, the database returns nothing (a restrictive `aal2` rule on every table).
- **Sensitive actions** (inviting people, changing roles, turning access off, resetting an authenticator, and later approvals and KYC files) need the authenticator code to have been entered in the last 10 minutes. The app asks for it again when needed. The database checks this as well.
- **Idle timeout:** 60 minutes with no activity in any tab signs the person out.
- **Roles:** super admin (Sankar, Raja; set in `seed.sql`, not changeable in the app), Pulsebay staff (every location; KYC files only if marked as a KYC verifier), landlord (their locations' dues and status only; never KYC).
- **Writes** go only through database functions that check permissions. Browsers can't insert, update or delete tables directly.
- **Audit log:** every change to people, invites and settings is recorded with who made it, when, the before and after values, and the reason. The log can't be edited or deleted, even by an admin.

---

## Testing locally

The database tests run on a local Postgres 16 with a small stand-in for Supabase's `auth` schema (`tests/shim.sql`, the same approach as Hub).

```bash
# one time: a throwaway Postgres 16 on /tmp:5433 with trust auth
initdb -D /tmp/pg16 -A trust -U postgres && pg_ctl -D /tmp/pg16 -o "-p 5433 -k /tmp" -l /tmp/pg16.log start

tests/run.sh      # fresh database → every migration → every check → every migration again
```

The run ends with `ok  every migration ran a second time without error`. Any `FAIL` line stops the release.

The same checks, and the rest of the suite, run as npm scripts from `web/` (after `npm ci`):

```bash
cd web
npm run lint         # oxlint: 0 problems
npm run typecheck    # tsc for the app and for the e2e tests: 0 errors
npm test             # unit tests (Vitest)
npm run test:hooks   # production-gate hook and repo config tests (node:test)
npm run test:db      # tests/run.sh on Postgres 16 at /tmp:5433, with a JUnit file
npm run build        # production build
npm run test:e2e     # browser journeys (Playwright); runs in GitHub Actions, which has Docker
npm run test:e2e:local  # the same journeys on this machine against a throwaway local Supabase stack (needs Docker; never touches supabase/.temp)
npm run test:smoke   # read-only smoke checks (Playwright)
```

Results land in `web/test-results/` and `web/playwright-report/`, which git ignores. `npm run test:e2e:local` overwrites `web/dist` with a local-stack build, so run `npm run build` again before `npm run test:smoke` against dev.

---

## Nightly regression on dev

`.github/workflows/regression.yml` has three targets, one lane each: **dev** every night at 02:00 IST; **staging** on Wednesday and Sunday at 03:00 IST (21:30 UTC Tuesday and Saturday), and on demand before every release, against the Vercel Preview of the commit under test; and **prod**, smoke only with no secrets, started only by Sankar at a release. A missing or failed hosted check fails the run.

The whole browser suite runs against the dev project every night at **02:00 IST** (scheduled for 20:30 UTC). It builds the app for dev, runs every journey, checks that dev's database matches the migrations, times the leads list and Home, and checks the hosted settings (public sign-up off, email code and authenticator on, the `admin` function, row-level security, and that a sign-in email is accepted). It only ever writes made-up test data to dev, and never touches real people's rows.

Each run keeps its results for 30 days as the artifact `regression-evidence-dev` (`regression-evidence-dev-attempt-2` and so on for a re-run). **Re-run all jobs** deletes the earlier attempt's results, so download anything you need from them first. Re-run a failed run with `gh run rerun <run ID> --failed` (GitHub's **Re-run failed jobs**), which keeps them. Every attempt's log, which includes the summary table, is kept for 90 days. The run page shows a summary table with a line for each check.

When a browser test fails on dev, the step **Page text of failed tests** in the run's log shows what was on the page, for up to 5 tests. Codes, keys, web addresses and real email addresses are hidden. Staging and prod runs don't have it.

Only one regression run against dev happens at a time. If one is running, the next one waits, but only one run can wait: a newer waiting run replaces an older waiting one, which then shows as cancelled and sends no failure email. So don't start a run by hand against dev close to 02:00 IST, or the nightly run (or yours) may be dropped.

### Running it by hand

```bash
cd ~/projects/pulsebay-command-centre                                   # the project folder
git switch main                                                          # or the branch you want to test
git pull                                                                 # bring it up to date
gh workflow run regression.yml --ref main -f target=dev                  # start a run against dev
gh run list -w regression.yml -L 3                                       # see it and its result
```

To check that the failure email reaches you, start a run that fails on purpose at its first step, before it reads any secret or code:

```bash
cd ~/projects/pulsebay-command-centre                                   # the project folder
gh workflow run regression.yml --ref main -f target=dev -f prove_failure_email=true   # fails on purpose
```

If dev has paused (free projects pause after about a week with no use), the run stops at "Check dev is up". Restore dev in the Supabase dashboard and run it again.

### Who gets the failure emails

- **Turn the emails on (once):** on github.com, your profile picture → **Settings → Notifications → System → Actions**: tick **Email**, and choose **Only notify for failed workflows**.
- **Nightly runs** email the person who last changed the `cron:` line in `regression.yml`. Sankar's merge of the 00b pull request makes him that person. If someone else later edits that line, the emails go to them instead. To see who it is now:
  ```bash
  cd ~/projects/pulsebay-command-centre                                 # the project folder
  git log -L '/cron:/,+1:.github/workflows/regression.yml' --format='%an %ad'   # who last changed the schedule
  ```
- **Runs started by hand** email the person who started them.

### Owner set-up for dev (Sankar, once)

Never paste a password, key or connection address into a chat with Claude.

**1. Bring dev's database up to date.** When a feature adds a migration, run it on dev from that feature's branch only after its Stage 5 review has passed, only if that feature holds the schema lock, and before the next regression run. Wait for the review because once a migration has run on a hosted project its file can never be edited:
```bash
cd ~/projects/pulsebay-command-centre        # the project folder
git switch <branch>                           # the feature's branch
git pull                                      # bring it up to date
supabase link --project-ref jaqwsprupfztbsondmpc   # dev
supabase migration list --remote              # see which migrations dev hasn't had yet
supabase db push --remote                     # run them; check the project name in the prompt
```
Once a migration has run on dev it can never be edited; any correction is a new migration.

Or do it without a Terminal: see "Applying migrations to dev from GitHub" below.

**2. The regression mailbox.** `regression@pulsebay.in` is a Pulsebay alias whose mail reaches a Pulsebay mailbox. The nightly sends one real sign-in email to it, to prove dev's email sending works. On dev, invite it from **Team → Invite**: name "Regression mailbox", role **Landlord**, location **HQ** only. You don't need to finish its sign-in; the invite creates the account. Never use that account for anything else.

**3. The read-only `parity_reader` login.** The nightly uses it to read dev's list of tables, functions and permissions, and which migrations have run. It can't read or change any data. It is made by hand, not by a migration, because its password must not be in the repo.

1. Make a password in Terminal (64 letters and digits, safe in a connection address):
   ```bash
   openssl rand -hex 32                      # copy the output into your password manager
   ```
2. In dev's **SQL editor**, run this with the password in place of `<generated>`:
   ```sql
   create role parity_reader login password '<generated>';
   alter role parity_reader set default_transaction_read_only = on;
   alter role parity_reader set statement_timeout = '30s';
   grant usage on schema supabase_migrations to parity_reader;
   grant select on supabase_migrations.schema_migrations to parity_reader;
   ```
3. In dev's dashboard, **Connect → Session pooler**: copy the connection address. Change the user to `parity_reader.jaqwsprupfztbsondmpc`, put the password in, and add `?sslmode=require` at the end. Then save it as a GitHub secret (it asks for the value, so it never lands in your Terminal history):
   ```bash
   cd ~/projects/pulsebay-command-centre    # the project folder
   gh secret set DEV_PARITY_DB_URL           # paste the address when asked
   ```

**To change the `parity_reader` password** (whenever it may have been seen by someone else):
1. Make a new one with `openssl rand -hex 32`.
2. In dev's SQL editor: `alter role parity_reader with password '<new>';`
3. Run `gh secret set DEV_PARITY_DB_URL` again with the address carrying the new password.

The next run uses it. Until step 3 is done, the three "Parity" checks fail with a connection error; nothing else is affected.

### Applying migrations to dev from GitHub

The **Migrate dev** workflow (`.github/workflows/migrate-dev.yml`) applies a branch's waiting migrations to dev, with no Terminal or Supabase login. It can only reach dev: there is no environment to choose, and it stops before connecting if the saved address isn't dev's own. The rules of step 1 above still hold: after the feature's Stage 5 review, and only for the feature holding the schema lock.

**Set-up (Sankar, once).** Never paste the address or password into a chat with Claude.
1. Open the **dev** project in the Supabase dashboard (`pulsebay-cc-dev`) and choose **Connect → Session pooler**. Copy the address. It starts with `postgresql://postgres.jaqwsprupfztbsondmpc:` and has port `5432`.
2. Replace `[YOUR-PASSWORD]`, brackets included, with dev's database password. If you don't have it, make a new one under **Database → Settings → Reset database password**. Letters and digits only is simplest: other characters may need percent-encoding (`@` becomes `%40`).
3. On github.com, in this repository: **Settings → Secrets and variables → Actions → New repository secret**. Name: `DEV_MIGRATIONS_DB_URL`. Value: the address.

**To run it:** **Actions → Migrate dev → Run workflow**, and choose the branch. With **apply** off, it only lists what dev is missing. With it on, it applies them and checks that none is left. It waits if a dev regression run is in progress.

### Deploying edge functions to dev from GitHub

The **Deploy dev functions** workflow (`.github/workflows/deploy-dev-functions.yml`) puts a branch's edge functions (the small programs that run on Supabase) on dev, with no Terminal or Supabase login. It can only reach dev, and it never deletes a function.

**Set-up (Sankar, once).** Never paste the token into a chat with Claude.
1. In Supabase, signed in with the account that owns dev, open [Access Tokens](https://supabase.com/dashboard/account/tokens) and generate a new token named `github-dev-functions`. Limit it to the project **pulsebay-cc-dev** and to one permission, **Edge Functions: Read and write**. If it asks for an expiry date, choose the longest and tell Claude the date.
2. Copy the token (it starts with `sbp_fc`). On GitHub, open [repository secrets](https://github.com/pulsebayai/pulsebay-command-centre/settings/secrets/actions) and choose **New repository secret**. Name: `DEV_FUNCTIONS_TOKEN`. Value: the token.

**To run it:** **Actions → Deploy dev functions → Run workflow**, and choose the branch. With **apply** off, it only lists what dev has. With it on, it deploys every function in the branch and checks that each is running. Choose a branch that is up to date with `main`, or an older function could replace a newer one. It waits if a dev regression run is in progress.

### Updating staging from GitHub

The **Update staging** workflow brings the staging Supabase project up to the latest `main`: first the database changes (migrations), then the edge functions. Only Sankar starts it. It can't reach dev or production, and it stops before connecting if a saved secret is missing or belongs to another project.

**To run it, on every release:**
1. Open [Update staging](https://github.com/pulsebayai/pulsebay-command-centre/actions/workflows/update-staging.yml) and choose **Run workflow**. Leave the branch on `main` and the box unticked, then press the green **Run workflow** button.
2. After about a minute, open the new run at the top of the list. The page says in plain words what would change. Nothing has changed yet.
3. If it looks right, choose **Run workflow** again, this time with the box ticked.
4. When the page says **Staging is up to date**, tell Claude, who starts the staging test run. If it says **Staging update failed**, send Claude the link to the page.

It waits if a staging test run is in progress.

**Set-up (Sankar, once).** Never paste an address, password or token into a chat with Claude.

*Secret 1, the database address:*
1. Open the **staging** project in the Supabase dashboard (`pulsebay-cc-staging`) and choose **Connect → Session pooler**. Copy the address. It starts with `postgresql://postgres.texcenwknwziuqgunmzr:` and has port `5432`.
2. Replace `[YOUR-PASSWORD]`, brackets included, with staging's database password. If you don't have it, make a new one under **Database → Settings → Reset database password**. Letters and digits only is simplest: other characters may need percent-encoding (`@` becomes `%40`).
3. On GitHub, open [repository secrets](https://github.com/pulsebayai/pulsebay-command-centre/settings/secrets/actions) and choose **New repository secret**. Name: `STAGING_MIGRATIONS_DB_URL`. Value: the address.

*Secret 2, the token for edge functions:*
1. In Supabase, signed in with the account that owns staging, open [Access Tokens](https://supabase.com/dashboard/account/tokens) and generate a new token named `github-staging-functions`. Limit it to the project **pulsebay-cc-staging** and to one permission, **Edge Functions: Read and write**. If it asks for an expiry date, choose the longest and tell Claude the date.
2. Copy the token (it starts with `sbp_fc`). On the same GitHub page, add a second secret. Name: `STAGING_FUNCTIONS_TOKEN`. Value: the token.

### Scheduled emails

On working days at 9:00 am, everyone with something overdue or due today gets the **daily digest**. On the week's first working day, super admins also get the **Monday summary**. The database decides who gets what and keeps one record for each person and day (`email_outbox`); a job runs every 5 minutes and starts the `mailer` edge function, which sends through Amazon SES. The digest and the summary go out only on working-day mornings, never after 12 noon. Emails start **switched off** in every environment.

**Set-up for each environment (Sankar, once).** Never paste a key into a chat with Claude.
1. **AWS → IAM → Policies → Create policy → JSON.** For dev and staging, name it `pulsebay-cc-mailer-test`:
   ```json
   { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Action": "ses:SendEmail", "Resource": "*",
     "Condition": {
       "StringEquals": { "ses:FromAddress": "hi@mail.pulsebay.in" },
       "ForAllValues:StringLike": { "ses:Recipients": ["*@pulsebay.in", "*@simulator.amazonses.com"] } } }] }
   ```
   For production, name it `pulsebay-cc-mailer-prod`. It also sends proposals to clients, so it limits only the sender:
   ```json
   { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Action": "ses:SendEmail", "Resource": "*",
     "Condition": { "StringEquals": { "ses:FromAddress": "hi@mail.pulsebay.in" } } }] }
   ```
2. **IAM → Users → Create user**, with the same name, no console access and only that policy. Open it → **Security credentials → Create access key → Application running outside AWS**.
3. In the Supabase project, **Edge Functions → Secrets**, add `SES_ACCESS_KEY_ID` and `SES_SECRET_ACCESS_KEY`.
4. In the app, **Settings → Emails → Send me a test email**. When it arrives, choose **Turn on**. Don't turn it on in dev: its accounts are made up.

**What the results in Settings → Emails mean**

| Result | Meaning |
|---|---|
| Sent | Amazon accepted it |
| Waiting to send, Waiting to try again, Sending | on its way. A busy or misconfigured Amazon is tried up to 5 times that morning |
| Not sent: nothing due | the person had nothing overdue, due today or waiting for approval |
| Not sent: this address isn't on the allowed list | only `@pulsebay.in` addresses are allowed; ask Claude for the one line that adds another |
| Not sent: this is a made-up address | a test account |
| Failed: the Amazon key isn't set up | step 3 is missing |
| Failed: the Amazon key allows more than it should | the policy in step 1 isn't the only one on the user |
| Failed: Amazon SES refused it (code) | send Claude the code |
| Failed: too late in the day | it was still waiting at 12 noon |
| Failed: it didn't go within 3 hours | the same, for an approval or proposal email |
| Not sent: the request was no longer waiting | it was decided, withdrawn or closed before the email went |
| Not sent: the proposal was out of date by then | the lead closed, the client answered or a newer version was sent before the email went |
| Not confirmed | Amazon's answer never came. It may have arrived, so it is not sent again |

The regression on dev and staging checks that the job ran in the last hour and that Amazon accepts a test and a sample proposal to its own test mailbox.

### Approval emails and proposal emails

Both go out at once, at any hour, through the same `email_outbox` and `mailer`. Each has its own switch in **Settings → Emails**, and both start **off**.
- **Approval emails:** when someone asks for approval, every other active super admin gets an email. When it is approved or rejected, the person who asked gets the answer. An email problem never stops a request or a decision.
- **Proposal emails to clients:** **Off**, **Pulsebay addresses only** (to try it out) or **Clients**. When it isn't off, a proposal that is ready to send has a **Send by email** button. The email goes to the address on the lead, and the proposal is marked sent in the same step. The database writes the email from the saved proposal; the person sending adds only a short note.

"Accepted" means Amazon took the email, not that it arrived. If an address doesn't exist, Amazon's bounce message goes to `sankar@pulsebay.in`, not to `hello@pulsebay.in`: that is a Google Group, and Amazon's bounce messages didn't arrive there (28 December 2026). That mailbox needs a Gmail filter for `mailer-daemon` with **Never send it to Spam**, because the first one landed in spam. Replies go to the person who sent the proposal and to `hello@pulsebay.in`.

**Set-up (Sankar, once for the whole AWS account).** Amazon must be allowed to send bounces to `sankar@pulsebay.in`. In **Amazon SES → Identities**, in Asia Pacific (Mumbai), either `pulsebay.in` or `sankar@pulsebay.in` must be **Verified**. If neither is: **Create identity → Email address → sankar@pulsebay.in**, then click the link in the email Amazon sends there. Without it, Amazon refuses every proposal email.

**In production, at the R1a release:** use the production policy above, send yourself the three test emails, turn on approval emails, and set proposal emails to **Pulsebay addresses only**. Send one real proposal to a lead that has your own address. When it looks right, choose **Clients**.

### GitHub Actions minutes

The repo is private, so its Actions time counts against the account's monthly allowance. A nightly run can take up to 40 minutes (its time limit), so the nightly alone can use up to about 1,200 minutes a month, on top of the checks on every pull request. To see what's been used, and what's included: on github.com, the `pulsebayai` organisation → **Settings → Billing and licensing → Usage**, filtered to Actions. To see how long recent runs took:
```bash
cd ~/projects/pulsebay-command-centre                                   # the project folder
gh run list -w regression.yml -L 10 --json createdAt,updatedAt,conclusion   # start and end of each run
```

---

## Release notes

### Release 1a, PR 2: settings and reference data (`20261128000003_settings_reference.sql`)
Adds **Settings** (Pulsebay staff can view it; only super admins can change it): tariffs, locations, operating entities and billing, lead lists, follow-up rules and holidays, and landlords.

1. Take a backup (production only), then run the migration in the SQL editor. It fills in the starting data from `PulsebayTariff.pdf` and PRD 6.8, and it's safe to run twice.
2. In the app, under **Settings**:
   - **Entities & billing:** fill in each entity's GSTIN, PAN, address and bank account, then **Confirm** it once legal and finance have checked them. A location can only be switched to a confirmed entity.
   - **Tariffs:** set prices for the **registration desk** and the **virtual office**. The tariff sheet has none.
   - **Follow-ups & holidays:** add the year's public holidays.
   - **Landlords:** add each landlord and their locations.

### Release 1a, PR 3: leads (`20261128000004_leads.sql`, `20261128000005_website_prices.sql`, `20261201000006_stop_virtual_office.sql`)
Adds **Leads** and **Enquiries** for Pulsebay staff and super admins. Landlords don't see them.
- **Leads.**
  - One owner each and a required next follow-up date.
  - Stages: New → Requirement understood → Proposal sent → In discussion → Won or Lost.
  - Contact attempts with outcomes. The WhatsApp and email buttons log an attempt.
  - A duplicate check by mobile, email and company.
  - Lost reasons, with check-back dates.
  - A **close or extend** flag after 4 unanswered attempts or 30 days of silence. The lead is never closed automatically.
- **Short-term enquiries:** a separate register for day passes and meeting rooms, which can be turned into a lead.
- **Prices now follow pulsebay.in:**
  - registration desk ₹4,000 a month with a ₹18,000 deposit;
  - meeting rooms named by the number of people attending.
- **White Town** becomes a proprietorship.
- **The virtual office is no longer offered.** It's kept for history, but hidden from new leads, enquiries and proposals.

To release: run `supabase db push --remote`. The function hasn't changed.

## Releasing a change

1. **Every change goes through a pull request.** It is merged only when every check on its latest commit is green and its review is clean. Claude or Sankar does the merge (Sankar, 2026-12-24). Merging puts nothing live.
2. **Merging to `main` is not a release.** There is no production project yet. From 00b, production is reached only by `vercel promote` after the release gate (see `sdlc/releases/README.md`).
3. **Migrations reach staging and prod only when Sankar runs them:** staging with the Update staging workflow (see "Updating staging from GitHub" above), prod with `supabase db push --remote` for that project (see "Updating Supabase from Terminal"). Migrations are additive and safe to run twice. Never edit one once it has run on a hosted project; add a new one.
4. **Edge function changes** (`admin` and `mailer`) are deployed to each project as part of the release.
5. **Never run `supabase config push`.** The auth settings in `supabase/config.toml` are for the local test stack only.
