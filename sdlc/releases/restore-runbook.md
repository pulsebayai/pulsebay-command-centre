# Backup and restore runbook

Two parts: the **restore test** (made-up data, a temporary project) and a **real restore** of production. The file part is added with onboarding (release 1b), when the app first stores files.

## Part 1: the database restore test
It proves that a Supabase backup brings everything back, and measures how long that takes. Repeat it every quarter, and after any major change.

"Owner" is whoever can open the Pro account. Claude can start the workflow; only the owner does the steps in Supabase. The workflow accepts only the project named in `scripts/restore-test.mjs`, and never dev, staging or production.

| # | Who | Step |
|---|---|---|
| 1 | Owner | In Supabase, on the Pro account, create the project **pulsebay-cc-drill** in Mumbai, with "auto-enable RLS" unticked. Use a password of letters and digits only |
| 2 | Owner | Press **Connect**, choose **Session pooler**, copy the address and put the password in place of the placeholder. Save it on GitHub under **Settings → Secrets and variables → Actions** as `DRILL_DB_URL`. Send Claude the project's ref (the 20 letters after `postgres.`; it isn't a secret). Never paste the address or password into a chat |
| 3 | Claude | Set `DRILL_REF` in `scripts/restore-test.mjs` by pull request |
| 4 | Claude | Run **Restore test** with `prepare`. Note the baseline time |
| 5 | Owner | Wait for a backup taken after that time (**Database → Backups**), usually the next day. Change nothing in the project meanwhile. Send Claude the backup's time and its zone |
| 6 | Claude | Run it with `damage` and the backup's time, within 24 hours of that backup. Keep the damage code it prints |
| 7 | Owner | Press **Restore** on that same backup, note the time you pressed it, and tell Claude when it is done |
| 8 | Claude | Run it with `verify`, the damage code and the time from step 7 |
| 9 | Claude | Copy the table it prints into the release's evidence folder, with the date, the commit and the run link |
| 10 | Owner | Read and sign the record. Then delete the project and the `DRILL_DB_URL` secret |
| 11 | Claude | Empty `DRILL_REF` again by pull request |

**It passes only when all seven checks, D1 to D7, say pass.** If one fails, keep the project as it is until the cause is known.

| Message | What to do |
|---|---|
| "Something changed since the baseline" | Nothing was damaged. Find out what wrote to the project; then start again with a new project |
| "That backup is from before the baseline" | Wait for the next daily backup |
| "still the damaged database" | The restore hasn't happened or hasn't finished |
| "before the baseline, so it can't be compared" (after the restore) | An older backup was restored. Restore the right one and run `verify` again |
| "a scheduled job has not run since the restore" | Look at **Integrations → Cron** in the project before running it again |

## Part 2: a real restore of production
Draft until the restore test has passed once and the owner has approved the targets and the two people.

1. **Decide.** Either super admin calls it; the other agrees before anything is overwritten. Write down what went wrong and when. A restore loses everything saved after the backup, so first ask whether a smaller repair would do.
2. **Look first, if there is time.** Restore the backup to a *new* project to see what is in it. Its scheduled jobs start at once, and it doesn't get the edge functions, sign-in settings or API keys. Delete it afterwards: it holds real data.
3. **Close the app** to users and tell staff.
4. **Pick the moment.** Finish outside 09:00 to 12:00 India time. The restored database doesn't know which emails went out after the backup, and its jobs restart immediately, so in those hours the morning's emails could go twice. If it can't wait, tell staff to expect a repeat.
5. **Restore in place** from **Database → Backups**. Note the start and finish times. In place, the app's address, sign-in settings and functions stay as they are.
6. **Bring it up to date:** apply any migration newer than the backup, and reset the password of any database role made by hand.
7. **Check before opening:** the newest lead, proposal and audit entry are what the backup's time suggests; one super admin and one staff member can sign in; Settings, Emails is as it should be.
8. **Enter again** what was lost since the backup, from emails and notes. References given out after the backup may be used again for different records, so check any that were already sent to a client.
9. **Reopen, tell staff, and write the record.** If personal data was exposed or lost, the incident duties in PRD 10.6 also apply, with their own deadlines.

**Limits today:** daily backups are kept for 7 days, so damage noticed later can't be undone from them. Deleting the Supabase project deletes its backups too.
