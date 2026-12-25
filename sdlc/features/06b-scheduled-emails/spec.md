# Spec: Scheduled emails (06b)
Intent: ./intent.md · Status: approved (project coordinator, 2026-12-24), F1–F8 approved by Sankar as recommended (2026-12-24); Q1 answered: yes · Date: 2026-12-24

## Decisions
Technical choices, approved by the project coordinator (2026-12-24). T1 and T2 depart from earlier documents.

| # | Decision | Why | Cost |
|---|---|---|---|
| T1 | **The job runs every 5 minutes from 09:00 to 12:00 IST, not once at 09:00.** Every run does the same thing and is safe to repeat. | One missed run would lose the day's emails. Repeats also serve as the retries. | About 40 short runs a day. |
| T2 | **When it isn't known whether SES took an email, it is not sent again.** The record says "Not confirmed". The technical design says failed emails are always retried. | SES has no way to recognise a repeat, and PRD AC-27 forbids duplicates. The action list still holds the work. Clear refusals and "too busy" answers are retried. | A digest can be lost in a rare crash. 06c can choose differently for its own emails. |
| T3 | **One address rule everywhere, production included:** scheduled emails go only to `@pulsebay.in`. Made-up addresses (`.test` and similar) are refused by a table constraint that no setting can lift. | The same rule in every environment means there is no "is this production?" switch to get wrong. | 06c needs its own rule for emails to clients. |
| T4 | **A second lock in AWS:** dev and staging use their own SES key, which can send only to `@pulsebay.in` and Amazon's test mailbox. | A code mistake there still can't reach a client. | One extra IAM user. |
| T5 | **The database makes the shared secret itself** and keeps it in Supabase Vault. The mailer passes it back to the database to be checked. | Nobody has to create, copy or see it. All it allows is "send what is already queued". | None. |
| T6 | **The mailer reads only its own database's queue.** The scheduled call carries no content. | If production is ever restored into another project, that copy's job can only nudge production's mailer, which finds nothing new. | None. |
| T7 | **Content is worked out when the email is queued and wiped once it is finished.** Only the counts stay. | Retries send the same text, and client names don't pile up in a second table. | An old email's text can't be read back in the app. |
| T8 | **SES's web API, not SMTP, signed with `aws4fetch` (exact version, its own retries off).** | The API gives a clear accepted or refused answer. The library's default retries would break T2. | One small dependency, in the mailer only. |
| T9 | **A dev-only "Deploy dev functions" workflow**, built like "Migrate dev" and sharing its helper script with "Update staging" (PR #30), with a Supabase token limited to the dev project. | Sankar no longer uses the Ubuntu machine, and this workspace has no Supabase login. | One more GitHub secret. |

## User stories & acceptance criteria
- As a staff member, I want an email each working morning with what I must do, so that I don't have to remember to look.
- As a super admin, I want a weekly picture of late work, so that I can step in.
- As a super admin, I want to know when emails didn't go out.

"Queued" means a row in the send record waiting to go. "Today" is the India date.

**Who and when**
- **AC-1 Daily digest.** Given a working day and scheduled emails switched on, when the job first runs at or after 09:00 IST, then every active staff member and super admin gets one record for today. It is queued if they own an overdue or due-today action, or are a super admin with approvals waiting that they can decide. Otherwise it is "skipped: nothing due" (F1, F2, F4).
- **AC-2 Not a working day.** On a Sunday or a holiday in Settings, nothing is queued or recorded.
- **AC-3 Monday summary.** On the first working day of the week (Monday to Sunday), each active super admin also gets one summary record, always queued (F5, F6).
- **AC-4 No duplicates (PRD AC-27).** Running the job twice, or in two sessions at once, adds no second record. Someone recorded as "nothing due" at 09:00 gets no digest later that day.
- **AC-5 Window.** Before 09:00 and from 12:00, the job queues nothing. A scheduled email still queued at 12:00 becomes "failed: too late" (F8). If the switch is turned on at 10:30, that day's emails go out then.
- **AC-6 Nobody else.** Landlords, disabled staff and people who haven't accepted an invite get no record. Someone disabled between queueing and sending becomes "skipped: no longer active".

**What it says**
- **AC-7 Digest content.** The rows equal that person's `action_items` with bucket `overdue` and `today`, ordered by due date. Each part shows at most 15, then "and {n} more" with the true number. Each row has the same action text as Home, the lead's contact name, company and ref, the due date, and a link. "This week" is one count line (F3).
- **AC-8 Approvals line.** For super admins: "{n} approvals are waiting for you", counting only requests they can decide (never their own), linked to Approvals.
- **AC-9 Summary content.**
  - Late by owner: each owner's items more than the setting's working days late and the oldest due date, most first, "(no longer active)" where that applies. It equals `action_summary`.
  - First contact, leads added in the last 30 days: "{x}% in time ({in_time} of {counted})" and the number late or missed, as Home defines them. No counted leads: "–".
  - Approvals waiting: the number and the oldest one's working days.
  - Scheduled emails that failed or weren't confirmed in the last 7 days: the number.
  - With nothing late: "Nothing is more than {n} working days late."
- **AC-10 Privacy.** No email or its subject holds a phone number, email address, price, note or approval reason. Subjects hold counts only, never a client's name.
- **AC-11 Safe text.** Names typed by people are escaped: a lead called `<b>A & B</b>` shows exactly that. Every email has a plain-text version with the same facts.

**Sending**
- **AC-12 Made-up addresses.** No row whose address ends in `.test`, `.example`, `.invalid`, `.localhost` or `@example.com/.net/.org` can be queued, sending or sent, whoever writes it: a table constraint refuses it. The job records such people as "skipped: test address".
- **AC-13 Allowed addresses.** Any address outside the `email_allowed` setting becomes "skipped: address not allowed". The setting starts as `@pulsebay.in` and Amazon's `success@simulator.amazonses.com`. If it is missing or empty, nobody is emailed. It is checked when queueing and again just before sending.
- **AC-14 Results.** SES accepts: "sent", with its message ID and time. Busy, paused or a set-up fault (429, 503, 403, missing key): queued again after 5, 15, 30 then 60 minutes, at most 5 tries (scheduled emails). SES refuses the message (other 4xx): "failed" at once. No answer, any other 5xx, or no result for 10 minutes: "not confirmed", never sent again (T2).
- **AC-15 Two mailers at once.** An email is claimed by one of them only.
- **AC-16 Only the job can start the mailer.** A call without the right secret gets 401 and changes nothing. The browser can't read the secret or call the queue functions.
- **AC-17 Clean-up.** When an email is finished, its content is wiped and its counts stay. Finished rows can't be changed, and no row can be deleted. The mailer's log holds record IDs and result codes only.

**Screens (super admins)**
- **AC-18 Emails tab.** Settings has "Emails", for super admins only. It shows the switch, the test button, and the last 14 days: day, person, email, result, time, and the reason in words. Newest first.
- **AC-19 Switch.** "Turn on" or "Turn off" needs a reason and a fresh authenticator code, and is in the audit log. It starts off in every environment. Turned off, queued scheduled emails wait, and fail at 12:00 like any other.
- **AC-20 Test email.** "Send me a test email" sends the caller today's digest or the summary, with "Test" in the subject, to their own address only (the hosted check may choose Amazon's test mailbox instead). It works while the switch is off and at any hour. At most 20 a day per person. It gets one try, and shows as failed if it hasn't gone within 10 minutes. The tab works that out from the time, because the job doesn't run in the afternoon. AC-12 and AC-13 still apply, and a refusal says why.
- **AC-21 Warning on Home.** Super admins see "Some of today's emails didn't go out" with a link to the tab, when a scheduled email today failed or wasn't confirmed, or when it is past 09:30 on a working day, the switch has been on since before 09:00, and there is no record for today. If the check itself fails, nothing is claimed either way.

**Dev and staging**
- **AC-22 Hosted checks.** Two new rows in the dev and staging regression: "Hosted: email job ran" (last successful run under 26 hours ago) and "Hosted: test email accepted by SES" (a test to Amazon's mailbox reaches "sent" within 90 seconds). Neither reaches a person.
- **AC-23 The AWS lock is real.** In the same hosted check, before its accepted send, the mailer tries two sends that the key's policy must refuse: from another `@mail.pulsebay.in` address to Amazon's test mailbox, and from the right address to `nobody@example.com`. Both must come back 403 (access denied). If Amazon accepts one, the row fails as "policy_open"; any other answer fails it as "unproven_" and Amazon's error name, because a wrong key needs a different fix (C9). These two run only for the hosted check, never for a person's test or a scheduled email.

## Functional requirements
- **FR-1 Migration** `<date>000012_scheduled_emails.sql`: the data model below; extensions `pg_cron`, `pg_net` and `supabase_vault`; the Vault secret `mailer_secret` (random, made only if absent); the job `emails-tick`, `*/5 3-6 * * *` UTC. The function itself keeps to 09:00–12:00 IST. If scheduling isn't possible the migration fails, so no environment can lack the job without anyone knowing.
- **FR-2 Edge function** `supabase/functions/mailer/`:
  - `index.ts`: reads the secret header, claims up to 20 emails, sends each, records each result.
  - `render.ts`: one template per kind, HTML and text. No network, no Deno calls.
  - `send.ts`: builds the SES request and turns its answer into a result. The network call is passed in, so tests never send.
  - `config.toml`: `[functions.mailer] verify_jwt = false`. AC-16's check replaces it.
  - Uses the project's new-style secret key when present, else the old `service_role` key.
- **FR-3 Sender:** `Pulsebay <hi@mail.pulsebay.in>`, reply-to `hello@pulsebay.in` (technical design), region `ap-south-1`, 10-second limit per call.
- **FR-4 Web:** `web/src/staff/settings/Emails.tsx` and its hooks, the tab entry, and `web/src/staff/pages/EmailWarning.tsx` on Home.
- **FR-5 Workflow:** `.github/workflows/deploy-dev-functions.yml`, started by hand. It runs `scripts/deploy-dev-functions.mjs`, which deploys every function in `supabase/functions` to dev's fixed project ref and then checks that each is active. With the box off, the default, it only lists. One secret, `DEV_FUNCTIONS_TOKEN`, in one step.
  - It reuses `runCli` (masked output) from `scripts/hosted-migrations.mjs`. The token check (`sbp_fc…`, limited tokens only) moves there from `update-staging.mjs`, unchanged, so both scripts share it. `readPoolerAddress` isn't needed, because this workflow never connects to the database.
  - It goes to `main` in its own small PR before 06b's main one: GitHub can start a workflow by hand only once its file is on `main`.
  - **Staging needs no change.** "Update staging" already deploys every function in the repository, `mailer` included.
- **FR-6 README:** the owner steps below, and what each result in the Emails tab means.

## Non-functional requirements
- **Speed:** tried on a scratch Postgres 16 with 2,000 made-up leads and 2,500 due rows, using 06a's migration from PR #28. Reading and packing every owner's rows took 32 ms, the counts 10 ms, the first-contact figure 4 ms.
- **Security:** the queue functions are `security definer`. `service_role` gets execute on exactly two, both of which also need the secret, and no table access. Browsers get execute on the three super-admin functions only.
- **Secret in transit:** Supabase warns that a database login can read a waiting `pg_net` request, header included. The secret only starts the mailer, so the exposure is small.
- **Accessibility:** results are words, not only colours; the switch is a labelled button; emails read properly as plain text and at 390 px.

## Data model changes (needs the schema lock)
**Table `email_outbox`**

| Column | Notes |
|---|---|
| `id` uuid | primary key |
| `kind` text | `daily_digest`, `monday_summary`, `test` (06c adds its own) |
| `key` text, unique | `daily_digest:<user>:<day>`, `monday_summary:<user>:<Monday's date>`, `test:<id>` |
| `for_day` date, `user_id` uuid, `to_email` text | who and when; `user_id` is set to null if the account is deleted |
| `payload` jsonb | the content; null once finished |
| `counts` jsonb | overdue, today and week, or the summary's figures |
| `status` text | `queued`, `sending`, `sent`, `failed`, `unsure`, `skipped` |
| `reason` text | a code: `nothing_due`, `test_address`, `not_allowed`, `inactive`, `too_late`, or SES's error name |
| `attempts`, `next_try_at`, `claimed_at`, `finished_at`, `ses_message_id`, `created_at` | |

- **Policies:** the restrictive `aal2` policy, plus read for super admins, in the `(select …)` form. No browser writes.
- **Guard trigger:** no delete or truncate; `kind`, `key`, `for_day` and `to_email` never change; a finished row never changes, except `user_id` becoming null.
- **Settings keys:** `emails_on` (starts false), `email_allowed`, `mailer_url`. The general "change a setting" function keeps refusing them.

**Functions**

| Function | Who | Does |
|---|---|---|
| `emails_due(timestamptz)` | internal | which kinds are due at that moment, from the hours, working days and first working day of the week |
| `queue_scheduled_emails(text)` | internal | one row per person for a kind, today |
| `email_payload(text, uuid)` | internal | the content, from `action_items`, `action_summary`, `lead_first_contact` and `approval_requests` |
| `emails_tick()` | the job | queue what is due, fail what is too late, call the mailer if anything is waiting, and remove this job's run history older than 30 days |
| `claim_emails(p_secret, p_limit)` | `service_role` | AC-13 to AC-16; returns the content and the app's address |
| `finish_email(p_secret, p_id, p_result, p_code, p_ses_id)` | `service_role` | AC-14; codes only, never SES's message text |
| `set_emails_on(p_on, p_project_url, p_reason)` | super admin, fresh code | AC-19 |
| `send_test_email(p_kind, p_project_url, p_simulator)` | super admin | AC-20; `p_simulator` sends to Amazon's test mailbox (AC-22) |
| `email_health()` | super admin | switch, last job run, today's results (AC-21, AC-22) |

The app passes its own Supabase address when switching on or testing, so nobody types it. Only `https://<20 letters>.supabase.co` is accepted.

06a's `first_contact_by_location` refuses the job, because it needs a signed-in super admin (tried). So the summary counts `lead_first_contact` itself, and a DB check compares the two.

**Rollback:** turn the switch off. This stops scheduled emails at once and needs no release. To remove the job: `select cron.unschedule('emails-tick')`. The table can stay.

## Existing code affected
| File | Change | Covered today by |
|---|---|---|
| `settings/SettingsPage.tsx` | one tab, super admins only | e2e only: a characterization test comes first |
| `pages/Home.tsx` | the warning, above the action list | `Home.test.tsx` |
| `supabase/config.toml` | the mailer entry | the e2e stack |
| `.github/workflows/regression.yml` | two hosted rows | `repo-config.test.mjs` |

## Backward compatibility & data migration
Nothing to migrate. Until the owner set-up is done and the switch is on, nothing is sent.

## UX flows & screens
**Digest**

> Subject: **3 overdue, 2 due today**
>
> Good morning Asha,
>
> **Overdue (3)**
> Make first contact: Example Person, Example Co (LD-00012). Due 20 Dec 2026
> Follow up on proposal PR-00004: … Day 2 and 5
>
> **Due today (2)** …
>
> 4 more are due in the next 6 days.
>
> [Open your action list]

The footer says "You get this on working days when something is due." With only approvals waiting, the subject is "2 approvals waiting".

**Summary.** Subject: "Monday summary: 7 items late" (or "nothing late"). When Monday was a holiday: "Weekly summary: …". Four short parts, in AC-9's order, each linked to Home or Approvals.

**Links** open the page after sign-in, because the app keeps the address while someone signs in.

**Emails tab states**
- Loading: spinner. Error: "Couldn't load the emails." with "Try again".
- Off: "Scheduled emails are off. Nobody gets the daily digest or the Monday summary."
- No records: "No emails yet. The first go out at 9:00 am on the next working day."
- Results: "Sent", "Waiting to send", "Not sent: nothing due", "Not sent: this address isn't on the allowed list", "Failed: Amazon SES refused it ({code})", "Failed: too late in the day", "Not confirmed: it may or may not have arrived".
- Phone: each record is a stacked card; targets are 44 px.

## Test strategy
| AC | Test | File |
|---|---|---|
| 1–6, 12–17, 19, 20 | DB | `tests/emails.sql` (new) |
| 4, 15 | DB, two real sessions | `tests/emails-race.sh` (new) |
| 7–9 (figures) | DB, against 06a's views and a hand-worked example | `tests/emails.sql` |
| 7–11 (text) | tool | `tests/tools/mailer-render.test.mjs` (new) |
| 14, 16, 17, 23 (mailer) | tool, with a fake SES | `tests/tools/mailer-send.test.mjs` (new) |
| 18–21 | unit | `Emails.test.tsx`, `EmailWarning.test.tsx`, `SettingsPage.test.tsx` (new), `Home.test.tsx` |
| 18, 19 | e2e | `web/e2e/specs/emails.spec.ts` (new, two tests) |
| 22, 23 | hosted | `web/e2e/hosted/emails.spec.ts` (new) |

- **No test sends to a person.** Only AC-22 and AC-23 reach SES. The accepted send goes to Amazon's test mailbox. The made-up address in AC-23 is refused by AWS, and `example.com` is reserved and belongs to nobody. The mailer tests fail if a real network call is attempted.
- **Any weekday, any hour:** `emails_due` takes the time as an argument, so Sundays, holidays and 08:59/09:00/12:00 are all tested whenever the suite runs.
- **What CI's Postgres can't prove:** it has no `pg_cron`, `pg_net` or Vault, so the shim gets small stand-ins. The e2e job applies the same migration to a real Supabase stack, and AC-22 proves the whole path on dev and staging.
- All join the regression suite. None is safe for prod smoke.
- **Action texts exist twice**, on Home and in the mailer, because the mailer is deployed on its own. A test compares them rule by rule.

### Changes to existing tests (approved by the project coordinator, 2026-12-24)
| # | File | Today | Becomes |
|---|---|---|---|
| C1 | `tests/shim.sql` | no scheduler, HTTP or Vault | stand-ins added; nothing removed |
| C2 | `tests/grants.sql` | `service_role` runs exactly 2 functions | exactly 4 |
| C3 | `tests/rls.sql` | 25 relations (after 06a) | 26 |
| C4 | `tests/hooks/repo-config.test.mjs`; `tests/tools/push-dev-migrations.test.mjs` | 11 hosted rows; three workflows may read secrets (since PR #30) | 13; four, adding `deploy-dev-functions.yml`, with `REVIEW.md` naming the same four |
| C5 | `web/e2e/csp/csp.spec.ts` | six Settings tabs | seven |
| C6 | `web/e2e/fixtures`, reset | – | fixtures never turn the switch on, on a hosted project |

Each is as strict as before, or stricter.

## Owner set-up (Sankar)
No new email provider and no DNS record: `mail.pulsebay.in` already sends the sign-in codes. **Never paste a key or token into a chat.** Steps 1 to 3 can be done now.

**1. Check that SES can email anyone (2 minutes).** AWS console → region **Asia Pacific (Mumbai)** → **Amazon SES** → **Account dashboard**. If it says the account is in the **sandbox**, choose **Request production access**: mail type **Transactional**, website `https://pulsebay.in`, and say that it sends sign-in codes and daily work reminders to staff. Amazon reviews the request, so start early. Hub already emails clients from this domain, so it is probably done. [Likely]

**2. Make the key for dev and staging (10 minutes).**
1. AWS console → **IAM** → **Policies** → **Create policy** → **JSON**. Paste this, and name it `pulsebay-cc-mailer-test`:
   ```json
   { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Action": "ses:SendEmail", "Resource": "*",
     "Condition": {
       "StringEquals": { "ses:FromAddress": "hi@mail.pulsebay.in" },
       "ForAllValues:StringLike": { "ses:Recipients": ["*@pulsebay.in", "*@simulator.amazonses.com"] } } }] }
   ```
2. **IAM** → **Users** → **Create user**, name `pulsebay-cc-mailer-test`, no console access. Attach only that policy.
3. Open the user → **Security credentials** → **Create access key** → **Application running outside AWS**. Keep the page open for the next step.
4. Supabase → project **pulsebay-cc-dev** → **Edge Functions** → **Secrets**. Add `SES_ACCESS_KEY_ID` and `SES_SECRET_ACCESS_KEY`. Do the same in **pulsebay-cc-staging**. Save the key in your password manager, then close the AWS page.

**3. Let GitHub deploy the mailer to dev (5 minutes).**
1. Supabase, signed in with the account that owns dev → your profile → **Account preferences** → **Access Tokens** → generate a new token. Name it `github-dev-functions`. Limit it to the project **pulsebay-cc-dev** and to the permission **Edge Functions: Read and write**, nothing else. If the form asks for an expiry, choose the longest and tell us the date.
2. GitHub → [repository secrets](https://github.com/pulsebayai/pulsebay-command-centre/settings/secrets/actions) → **New repository secret**. Name `DEV_FUNCTIONS_TOKEN`, value: the token.

06a's `DEV_MIGRATIONS_DB_URL` is also needed before 06b's migration can reach dev.

**4. Staging, once 06b has merged and passed on dev.** The "Update staging" workflow applies the migration and deploys the mailer. Only Sankar starts it.
1. Once only: add the two secrets `STAGING_MIGRATIONS_DB_URL` and `STAGING_FUNCTIONS_TOKEN`, as in `README.md`, "Updating staging from GitHub". Check that step 2's key is in **pulsebay-cc-staging**.
2. GitHub → [Update staging](https://github.com/pulsebayai/pulsebay-command-centre/actions/workflows/update-staging.yml) → **Run workflow**, on `main`, box unticked. It should list 06b's migration and `mailer: not on staging yet`.
3. Run it again with the box ticked. When the page says **Staging is up to date**, tell Claude, who starts the staging test run.

**5. Production, at the R1a release.**
1. Repeat step 2 with the names `pulsebay-cc-mailer-prod`, and put the key in the production project's secrets. The same policy fits while only staff are emailed. 06c will widen it.
2. In the app: **Settings → Emails → Send me a test email**. When it arrives, choose **Turn on**.
3. If anyone signs in with another address (Q1), we give you one line to run in the SQL editor to allow it.

## Proposed architecture changes
Applied at close-out by whoever holds the architecture lock:
1. **Entities:** `email_outbox`. **Jobs:** `pg_cron` starts one idempotent SQL function per concern, and pg_net calls carry no content.
2. **Email rule:** every app email goes through `email_outbox`. The table refuses made-up addresses.
3. **Decision log:** T1 to T9.
4. **Known debt:** close "No code guard against emailing `.test` addresses" and "2,000 speed-test leads". Add: action texts in two places; no bounce handling.
5. **Known debt, not caused by 06b:** Supabase's documentation says the old `anon` and `service_role` keys will be deprecated in early 2027. The app, the `admin` function and the test harness all use them, so moving needs its own roadmap item. The close-out PR adds that item (coordinator, 2026-12-24).

## Risks & areas of concern
- **The email repeats a mistake in 06a's rules.** The digest shows whatever the list shows. 06a's near-miss tests are the control.
- **The job stops without anyone noticing in production,** where no nightly runs. AC-21's warning covers it when a super admin opens Home, and so does a missing Monday summary.
- **"Sent" means that SES accepted it,** not that it was read or avoided spam. The staging checklist looks in a real inbox.
- **After 06b merges, the staging regression stays red** until Sankar has run "Update staging" and staging has its SES key (set-up steps 2 and 4). The route itself is settled (PR #30, merged 2026-12-24).

## Out of scope
As the intent.

## Sources
- Supabase: [scheduling functions](https://supabase.com/docs/guides/functions/schedule-functions), [new API keys](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys), [function secrets](https://supabase.com/docs/guides/functions/secrets), [limited access tokens](https://supabase.com/docs/guides/platform/personal-access-tokens), [jobs on a restored project](https://supabase.com/docs/guides/troubleshooting/how-to-stop-pg_cron-jobs-from-running-on-a-restored-project-or-branch)
- AWS: [SendEmail (v2)](https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_SendEmail.html), [limiting senders and recipients](https://docs.aws.amazon.com/ses/latest/dg/control-user-access.html), [test mailbox](https://docs.aws.amazon.com/ses/latest/DeveloperGuide/send-an-email-from-console.html), [leaving the sandbox](https://docs.aws.amazon.com/console/ses/sandbox)
