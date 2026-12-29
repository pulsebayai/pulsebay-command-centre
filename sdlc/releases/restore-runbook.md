# Backup and restore runbook

Two parts: the **restore test** (made-up data, a temporary project) and a **real restore** of production. The file part is added with onboarding (release 1b), when the app first stores files.

**Approved by Sankar on 26 December 2026:**
- **Targets:** at most 24 hours of data lost, and back within 8 business hours. The first test met both on 29 December 2026 (`R1a/evidence/restore-test-2026-12-29.md`).
- **People:** Sankar and Raja are the two who can carry out a restore.
- **Order:** the database restore test passes before release 1a. The file restore test passes before customer onboarding (1b) takes its first real document. PRD 14.1 asks for the whole restore drill before 1a, but 1a stores no files; the order here is the owner's decision.

## Part 1: the database restore test
It proves that a Supabase backup brings everything back, and measures how long that takes. Repeat it every quarter, and after any major change.

"Owner" is whoever can open the Pro account. Claude can start the workflow; only the owner does the steps in Supabase. The workflow accepts only the project named in `scripts/restore-test.mjs`, and never dev, staging or production.

| # | Who | Step |
|---|---|---|
| 1 | Owner | Create the temporary project **pulsebay-cc-drill** (A below) |
| 2 | Owner | Save its address on GitHub and send Claude its Project ID (B below) |
| 3 | Claude | Set `DRILL_REF` in `scripts/restore-test.mjs` by pull request |
| 4 | Claude | Run **Restore test** with `prepare`. Note the baseline time |
| 5 | Owner | When a backup newer than the baseline shows, usually the next day, send Claude its time (C below) |
| 6 | Claude | Run it with `damage` and the backup's time, within 24 hours of that backup. Keep the damage code it prints |
| 7 | Owner | Restore that same backup (D below) |
| 8 | Claude | Run it with `verify`, the damage code and the time from step 7 |
| 9 | Claude | Copy the table it prints into the release's evidence folder, with the date, the commit and the run link |
| 10 | Owner | Read and sign the record, then delete the project and the secret (E below) |
| 11 | Claude | Empty `DRILL_REF` again by pull request |

### The owner's steps, click by click
About 30 minutes in all, over two days or so. The project costs about 1.3 US cents an hour, so two or three days come to a dollar or less. Supabase bills it until it is deleted. Button names can change; if one isn't there, stop and ask Claude.

**Take care:** the same account can hold real projects. Before you press Restore or Delete, check that the project name at the top of the page is **pulsebay-cc-drill**. Never paste the password or the address into a chat.

**A. Create the project** (10 minutes, day 1)
1. Sign in at supabase.com with the Pro account and open its organisation. It must show **Pro**: free projects have no backups to restore.
2. Press **New project**. Name: `pulsebay-cc-drill`. Region: **South Asia (Mumbai)**, `ap-south-1`. Leave the compute size at the smallest.
3. Database password: press **Generate a password** and save it in your password manager. It must be letters and digits only; if it has any other character, generate another.
4. If there is an option called **Enable automatic RLS** (or similar), untick it. Leave everything else as it is.
5. Press **Create new project** and wait until it is ready. Add nothing to it.

**B. Give GitHub the address** (10 minutes, day 1)
1. In the project, press **Connect** at the top and choose **Session pooler**. Copy the address. It starts with `postgresql://postgres.` and has `:5432/` near the end. If it has `:6543/`, that is the wrong one.
2. Paste it into a blank note and replace `[YOUR-PASSWORD]`, brackets included, with the password.
3. On GitHub, open the repository's [Actions secrets](https://github.com/pulsebayai/pulsebay-command-centre/settings/secrets/actions). Press **New repository secret**. Name: `DRILL_DB_URL`. Secret: the address from your note. Press **Add secret**, then delete the note.
4. In Supabase, open **Settings → General** and copy the **Project ID** (20 letters; it isn't a secret). Send Claude only that.
5. Claude then loads the made-up data and tells you the baseline time. Until the test is over, don't open the project's tables or change its settings.

**C. Look for the backup** (2 minutes, day 2)
1. In the project, open **Database → Backups**. Supabase doesn't say at what time it takes them.
2. When one is listed that is later than the baseline time, send Claude its date and time exactly as shown, with the time zone if the page shows one. A screenshot is fine.
3. Pick a moment when you can do D within the hour: the test works only within 24 hours of that backup.

**D. Restore** (5 minutes, day 2, after Claude says that the data is damaged)
1. Check that the name at the top is **pulsebay-cc-drill**.
2. In **Database → Backups**, press **Restore** beside the same backup, and confirm.
3. Send Claude the time you confirmed it. The project can't be reached while it restores.
4. Tell Claude when the project is ready again. Claude checks everything and sends you the record.

**E. Clean up** (3 minutes, after you have signed the record)
1. In the project, check the name again. Open **Settings → General**, press **Delete project**, and type what it asks for. This also deletes its backups and stops the cost.
2. On GitHub, delete the `DRILL_DB_URL` secret on the same page as in B3.
3. Tell Claude that both are gone.

**It passes only when all seven checks, D1 to D7, say pass.** If one fails, keep the project as it is until the cause is known.

| Message | What to do |
|---|---|
| "Something changed since the baseline" | Nothing was damaged. Find out what wrote to the project; then start again with a new project |
| "That backup is from before the baseline" | Wait for the next daily backup |
| "password authentication failed", just after a restore | Wait two minutes and run `verify` again. It happened in the first test and cleared by itself |
| "still the damaged database" | The restore hasn't happened or hasn't finished |
| "before the baseline, so it can't be compared" (after the restore) | An older backup was restored. Restore the right one and run `verify` again |
| "a scheduled job has not run since the restore" | Look at **Integrations → Cron** in the project before running it again |

## Part 2: a real restore of production
The restore test passed on 29 December 2026. The targets and the two people are approved (above).

1. **Decide.** Sankar or Raja calls it; the other agrees before anything is overwritten. Write down what went wrong and when. A restore loses everything saved after the backup, so first ask whether a smaller repair would do.
2. **Look first, if there is time.** Restore the backup to a *new* project to see what is in it. Its scheduled jobs start at once, and it doesn't get the edge functions, sign-in settings or API keys. Delete it afterwards: it holds real data.
3. **Close the app** to users and tell staff.
4. **Pick the moment.** Finish outside 09:00 to 12:00 India time. The restored database doesn't know which emails went out after the backup, and its jobs restart immediately, so in those hours the morning's emails could go twice. At any hour, an approval or proposal email that was still waiting when the backup was taken can go again, if the restore finishes within 3 hours of it. If it can't wait, tell staff to expect a repeat.
5. **Restore in place** from **Database → Backups**. Note the start and finish times. For a minute or two afterwards the database may refuse its own password: wait and try again before changing anything. In place, the app's address, sign-in settings and functions stay as they are.
6. **Bring it up to date:** apply any migration newer than the backup, and reset the password of any database role made by hand.
7. **Check before opening:** the newest lead, proposal and audit entry are what the backup's time suggests; one super admin and one staff member can sign in; Settings, Emails is as it should be.
8. **Enter again** what was lost since the backup, from emails and notes. References given out after the backup may be used again for different records, so check any that were already sent to a client.
9. **Reopen, tell staff, and write the record.** If personal data was exposed or lost, the incident duties in PRD 10.6 also apply, with their own deadlines.

**Limits today:** daily backups are kept for 7 days, so damage noticed later can't be undone from them. Deleting the Supabase project deletes its backups too.
