# Release 1a: Sankar's steps, click by click
27 December 2026 · **Don't start a step until Claude asks for it in the thread.** The order matters. Production is not created (step 2) until the app has moved to Supabase's new kind of keys (roadmap 08). Steps 2 and 6 are already written for the new keys.

**Take care**
- Never paste a password, key or database address into a chat.
- The Pro account can hold several projects. Check the project name at the top of the page before you change anything.
- If a button isn't there or a page looks different, stop and tell Claude.

| Step | What | Time |
|---|---|---|
| 1 | Bounce test on staging | 10 min |
| 2 | Create production | 10 min |
| 3 | Load the database (Terminal) | 20 min |
| 4 | Sign-in, Amazon keys, two logins | 40 min, plus 15 for E |
| 5 | Staging checklist | 45 min |
| 6 | Go live | 30 min, plus waiting for the domains |
| 7 | Live check, settings, emails | 60 min |
| 8 | Invite staff | 2 min each |

Times are estimates.

## 1. Bounce test on staging
After "Update staging" has run again, for the new bounce address. Bounces now go to sankar@pulsebay.in. Ask Claude first that no staging test is running or about to start.
1. In Gmail for sankar@pulsebay.in, make a filter: **From** `mailer-daemon`, **Never send it to Spam**. Amazon's test bounce went to spam.
2. Open [staging](https://pulsebay-cc-git-main-pulsebay-ai.vercel.app) and sign in.
3. **Settings → Emails → Change proposal emails**: choose **Clients**, give a reason, **Save**. This is safe on staging only: its Amazon key can send to nobody but @pulsebay.in and Amazon's test address.
4. Add a made-up lead with the email `bounce@simulator.amazonses.com`, Amazon's test address that always bounces.
5. Make a proposal for it at the normal price, and press **Send by email**.
6. Within about 15 minutes, look for a delivery failure message in sankar@pulsebay.in. Tell Claude whether it came.
7. Set proposal emails back to **Off**, whatever the result.

## 2. Create production
1. Sign in at supabase.com with the Pro account (`ai@pulsebay.in`). The organisation must show **Pro**: free projects have no backups.
2. **New project**. Name `pulsebay-cc`, region **South Asia (Mumbai)**. Look at the monthly price it shows.
3. **Generate a password** and save it in your password manager. If there is an option **Enable automatic RLS**, untick it.
4. **Create new project** and wait until it is ready.
5. In the Data API settings, check that **Max rows** is 1000 or more.
6. Open **Settings → API Keys**. There must be a publishable and a secret key, both named `default`; press **Create new API keys** if they are missing. If legacy `anon` and `service_role` keys are listed, disable them now: nothing in production uses them. Don't send any key.
7. **Settings → General**: copy the **Project ID** (20 letters, not a secret) and send it to Claude.

## 3. Load the database
**This is the one time the Ubuntu machine is needed.** Everything else is done in the browser. Production's database password never goes to GitHub or to Claude, so its first loading runs from your own Terminal.

It uses a folder of its own, so your dev and staging folders don't change. Claude gives you the two values in `<…>`.
```bash
cd ~/projects/pulsebay-command-centre                              # the project folder
git switch main                                                    # the main branch
git pull                                                           # latest from GitHub
git worktree add --detach ../pulsebay-cc-production <commit>       # a separate folder for production
cd ../pulsebay-cc-production                                       # work there from now on
supabase login                                                     # sign in as ai@pulsebay.in, the Pro account
supabase link --project-ref <project-id>                           # links only this folder; asks for the database password
cat supabase/.temp/project-ref                                     # must print production's Project ID; if not, stop
supabase db push --remote --dry-run                                # lists 14 files; changes nothing
supabase db push --remote                                          # loads them; check the project name, then answer Y
supabase migration list --remote                                   # all 14 now on both sides
supabase functions deploy admin --project-ref <project-id>         # the account function
supabase functions deploy mailer --project-ref <project-id>        # the email function
```
Then, in production's **SQL editor**:
1. Open [seed.sql](https://github.com/pulsebayai/pulsebay-command-centre/blob/main/supabase/seed.sql), copy all of it, paste and **Run**. It names you and Raja as super admins.
2. Run this. It must show 0:
   ```sql
   select count(*) from pg_proc where proname = 'rls_auto_enable';
   ```

`supabase login` replaces the account this machine was signed in with. That is fine: dev and staging are now updated from GitHub.

If a migration fails, stop and send Claude the message without any address or password in it. The number of files may grow if something is added before the release; Claude confirms it.

## 4. Sign-in, Amazon keys and the two logins
**A. Sign-in settings** (Supabase, project **pulsebay-cc**, **Authentication**)
1. **Sign In / Providers → Email**: on. **Allow new users to sign up**: **off**. OTP expiry `600`, OTP length `6`.
2. **Multi-Factor**: authenticator app (TOTP) enabled.
3. **Emails → Templates → Magic Link**: paste [this file](https://github.com/pulsebayai/pulsebay-command-centre/blob/main/supabase/auth-email-template.html). Its first lines give the subject.
4. **URL configuration → Site URL**: `https://cc.pulsebay.in`
5. **Rate limits**: leave emails at about 30 an hour.

**B. Sign-in emails through Amazon**
1. AWS console, region **Asia Pacific (Mumbai)**, **Amazon SES → SMTP settings → Create SMTP credentials**. Name `pulsebay-cc-production-smtp`.
2. In Supabase, **Authentication → Emails → SMTP settings**: host `email-smtp.ap-south-1.amazonaws.com`, port `587`, the new user name and password, sender `hi@mail.pulsebay.in`, name `Pulsebay Command Centre`.

**C. The app's own emails**
1. AWS, **IAM → Policies → Create policy → JSON**. Name `pulsebay-cc-mailer-prod`:
   ```json
   { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Action": "ses:SendEmail", "Resource": "*",
     "Condition": { "StringEquals": { "ses:FromAddress": "hi@mail.pulsebay.in" } } }] }
   ```
2. **IAM → Users → Create user**, same name, no console access, only that policy.
3. Open the user, **Security credentials → Create access key → Application running outside AWS**.
4. Supabase, **pulsebay-cc → Edge Functions → Secrets**: add `SES_ACCESS_KEY_ID` and `SES_SECRET_ACCESS_KEY`. Save both in your password manager and close the AWS page.

**D. The two super admins** (only after step 3)
1. **Authentication → Users → Add user → Create new user**: `sankar@pulsebay.in`, any long random password (it is never used), tick **Auto confirm user**.
2. The same for `rajak@pulsebay.in`.

**E. Keep the logs for longer** (about 15 minutes). **Waiting for your yes:** skip this part until Claude says in the thread that you have approved it. The first item can cost a few cents a month (Claude's estimate); the second is free.

India's cyber incident rules ask for logs to be kept for 180 days. Amazon keeps its own for 90.

1. **Amazon's record of what was done in the account**
   1. AWS console, region **Asia Pacific (Mumbai)**, **CloudTrail → Trails → Create trail**. If a trail is already listed there, stop and tell Claude: only the first one is free.
   2. Name `pulsebay-account-log`. Choose **Create new S3 bucket**, and note the bucket's name.
   3. **Log file SSE-KMS encryption**: turn it **off**. The files are still encrypted, with Amazon's own key, which costs nothing.
   4. **Log file validation**: **Enabled**. Leave CloudWatch Logs and SNS off. **Next**.
   5. Event type: **Management events** only, with **Read** and **Write** both ticked. **Next**, then **Create trail**.
   6. **S3**, open that bucket, **Management → Create lifecycle rule**. Name `delete-after-200-days`, apply to all objects, **Expire current versions of objects** after `200` days. Save.
2. **Sign-in records in our database.** Supabase, project **pulsebay-cc**, **Authentication → Audit Logs**: turn on **Write audit logs to the database**, if it isn't on already.

Tell Claude when both are done.

## 5. Staging checklist
On [staging](https://pulsebay-cc-git-main-pulsebay-ai.vercel.app), with made-up data. Tell Claude about anything that looks wrong.
- [ ] Sign out and in again: email code, then authenticator code.
- [ ] Look at Home, Leads, a lead, a proposal, Approvals, Team and each Settings tab.
- [ ] Add a lead without a follow-up date: it is refused. Add one with a date: it is saved.
- [ ] Add the same mobile number again: it warns that the lead may already exist.
- [ ] Log a contact and set the next follow-up.
- [ ] Make a proposal at the normal price, mark it sent, then record it as accepted.
- [ ] Make one below the normal price: it can't be sent. Raja approves it, and then it can. (Raja needs a staging login. If he has none, ask Claude for the steps.)
- [ ] Record another proposal as declined, with a reason.
- [ ] Open the printable proposal page.
- [ ] Do Home, Approvals and one lead again on your phone.
- [ ] The test emails arrived and looked right.

## 6. Go live
Only after you have given your sign-off in the thread. Claude tells you which version to promote.

**A. Production's settings** (vercel.com, project **pulsebay-cc**, **Settings → Environment Variables**). Add three, each for **Production only**:

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | production's address: `https://<project-id>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | production's publishable key, which starts with `sb_publishable_`. **Never** the one that starts with `sb_secret_`: this value is visible to anyone who opens the site |
| `VITE_APP_ENV` | `production` |

**B. Domains**
1. **Settings → Domains**: add `cc.pulsebay.in` and `onboard.pulsebay.in`, both for Production.
2. Vercel shows a CNAME record for each. Add them where pulsebay.in is managed (Cloudflare, by our design document). In Cloudflare, set each to **DNS only**.
3. Change no other record. If `cc` or `onboard` already exists there, stop and tell Claude.
4. Wait until Vercel shows both as valid.

**C. Promote**
1. **Settings → Build and Deployment → Ignored Build Step**: **Automatic**. Without this, the next step ends as "Canceled".
2. **Deployments**: find the version Claude names. Open its **…** menu, **Promote to Production**. Check that the box lists both domains, and confirm.
3. Wait until it shows **Ready** and **Current**. Tell Claude.

## 7. Live check, settings and emails
**A. Live check** (it only reads)
1. Open [Regression](https://github.com/pulsebayai/pulsebay-command-centre/actions/workflows/regression.yml), **Run workflow**, branch `main`, environment **prod**. Leave both boxes unticked.
2. When it is green, tell Claude. If it is red, send Claude the link and go no further.

**B. Sign in**
1. You and Raja each open https://cc.pulsebay.in, sign in with the emailed code and set up an authenticator. Keep its backup or a second device: if both of you lose your phones, only the Supabase dashboard can let you back in.
2. There must be no coloured test strip at the top.

**C. Settings** (in the app)
1. **Entities & billing:** for each of the three firms, fill in GSTIN, PAN, address and bank account from the papers. Press **Confirm** once the CA has checked them.
2. **Tariffs:** compare every price with pulsebay.in.
3. **Locations:** check addresses, managers and phone numbers, and add the map and photo links.
4. **Follow-ups & holidays:** add the 2027 public holidays. Sundays are already days off and Saturdays count as working days. Replace **Standard terms on proposals** with the lawyer's wording.

**D. Emails** (**Settings → Emails**)
1. Under **Test email**, send yourself each of the five. Check that all arrive.
2. **Turn on** scheduled emails. Before noon on a working day, that day's emails go out within minutes.
3. **Turn on** approval emails.
4. **Change proposal emails → Pulsebay addresses only.** Send one real proposal to a lead that has your own address, and read it as a client would.
5. When it looks right: **Change proposal emails → Clients**. Send the first to a Gmail address and an Outlook address of your own, and check the spam folders.
6. Afterwards, close the leads you made for the trial as lost, with the remark "trial".

**E. Backup** (the next day): Supabase, **pulsebay-cc → Database → Backups**. Send Claude the date and time of the newest one. Real leads go in after that.

## 8. Invite staff
1. **Team → Invite**: full name, their `@pulsebay.in` address, role **Pulsebay staff**. Leave **KYC verifier** off.
2. The app doesn't send an invitation. Tell them to open https://cc.pulsebay.in and sign in with that address, with an authenticator app ready on their phone.
3. Don't invite landlords yet.

4. Before any lead is typed in, the wider privacy policy must be live on pulsebay.in, and staff must have the first-message text saved as a quick reply in WhatsApp and a template in Gmail. They send it with the first message to every new lead.
5. Tell staff: if anyone replies STOP or asks to be removed, send nothing more and tell you the same day.

Then the team types in the open leads, following [the guide](https://claude.ai/artifact/FNELeZVWQdx6Fg5ZjAQ2af).
