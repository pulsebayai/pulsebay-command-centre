# Database restore test, 29 December 2026
Result: **passed, 7 of 7 checks.** Signed off by Sankar on 29 December 2026, 10:05 India time ("approved", in the project thread). Sankar deleted the temporary project and the GitHub secret `DRILL_DB_URL` the same day, confirmed in the thread at 10:11; Claude has no access to check either.

Made-up data on the temporary Supabase project `pulsebay-cc-drill` (Pro account, Mumbai). Dev, staging and production were not touched. Steps: `sdlc/releases/restore-runbook.md`, part 1.

| Step | India time | Run (commit) |
|---|---|---|
| Baseline: 13 migrations applied, 525 rows | 28 December, 12:15:52 | 52241698245 (`3f5acea`) |
| Backup taken by Supabase, as its dashboard showed it (02:09:40 +0000) | 29 December, 07:39:40 | |
| Data damaged on purpose | 29 December, 09:59:32 | 52449003624 (`dff754b`) |
| Restore pressed in Supabase by Sankar | after 09:59:43; the exact time wasn't noted | |
| Sankar reported it complete | 10:01:06 | |
| First check: the database refused its password, nothing was checked | 10:01:53 | 52449318588 (`dff754b`) |
| Second check: passed | 10:03:52 | 52449559937 (`dff754b`) |

Copied from the job log of run 52449559937:

| # | Check | Result | Detail |
|---|---|---|---|
| D1 | Every table is back | pass | 24 tables equal the baseline |
| D2 | Sign-in users, authenticators and the mailer's secret are back | pass | Equal to the baseline |
| D3 | Schema, permissions and policies are back | pass | 0 differences |
| D4 | History can't be edited, browsers can't write, and references continue | pass | All refused; the next reference is new |
| D5 | Scheduled jobs restarted, and no email was sent | pass | Jobs run again; no email, no outgoing call |
| D6 | The comparison notices one altered row | pass | Noticed: audit_events, leads |
| D7 | Within 24 hours of data and 8 hours of time | pass | Backup 2.3 hours old at the damage; 0.1 hours from the start of the restore to this check |

## What to know about this result
- **The restore time is a safe estimate.** The exact moment Restore was pressed wasn't noted, so `verify` was given 09:59:50, just after the damage run ended, which can only make the restore look slower. All of it, checks included, took about 4 minutes.
- **A real restore will take longer.** This database is tiny, and Supabase says that downtime grows with size.
- **The password was refused at first.** About a minute and a half later the same password worked, with nothing changed. The likely reason is that Supabase was still re-applying credentials after the restore; its changelog describes that step. Not confirmed. The runbook now says to wait and try again.
- **Not covered:** edge functions, sign-in settings and the web app, which a restore in place doesn't touch; and files, which are tested before 1b takes its first real document.
