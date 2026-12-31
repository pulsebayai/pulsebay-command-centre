# Release 1a: Sankar's steps, click by click
27 December 2026 · **Don't start a step until Claude asks for it in the thread.** The order matters. In step 5 (staging) only the phone check is left. Steps 2 to 4 (production) are done. Steps 6 to 8 wait for your sign-off.

**Take care**
- Never paste a password, key or database address into a chat.
- The Pro account can hold several projects. Check the project name at the top of the page before you change anything.
- If a button isn't there or a page looks different, stop and tell Claude.

| Step | What | Time |
|---|---|---|
| 1 | Bounce test on staging | Done |
| 2 | Create production | Done |
| 3 | Load the database (Terminal) | Done |
| 4 | Sign-in, Amazon keys, two logins | Done |
| 5 | Staging checklist | Done |
| 6 | Go live | 30 min, plus waiting for the domains |
| 7 | Live check, settings, emails | 60 min |
| 8 | Invite staff | 2 min each |
| 9 | Email to CERT-In. Not needed for go-live; Claude raises it again around 7 January | 5 min |

Times are estimates.

## 1. Bounce test on staging
Done on 28 December: the bounce reached sankar@pulsebay.in, and proposal emails on staging are back to Off.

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

It uses a folder of its own, so your dev and staging folders don't change.
```bash
cd ~/projects/pulsebay-command-centre                              # the project folder
git switch main                                                    # the main branch
git pull                                                           # latest from GitHub
git worktree add --detach ../pulsebay-cc-production cfdddfe       # a separate folder for production
cd ../pulsebay-cc-production                                       # work there from now on
supabase login                                                     # sign in as ai@pulsebay.in, the Pro account
supabase projects list                                             # xjgkztbtkstgpnqeclkp must be named pulsebay-cc, not Pulsebay Hub; if not, stop
supabase link --project-ref xjgkztbtkstgpnqeclkp                           # links only this folder; asks for the database password
cat supabase/.temp/project-ref                                     # must print production's Project ID; if not, stop
supabase db push --remote --dry-run                                # lists every file, 16 on 28 December; changes nothing
supabase db push --remote                                          # loads them; check the project name, then answer Y
supabase migration list --remote                                   # all of them now on both sides
supabase functions deploy admin --project-ref xjgkztbtkstgpnqeclkp         # the account function
supabase functions deploy mailer --project-ref xjgkztbtkstgpnqeclkp        # the email function
```
Then, in production's **SQL editor**:
1. Open [seed.sql](https://github.com/pulsebayai/pulsebay-command-centre/blob/main/supabase/seed.sql), copy all of it, paste and **Run**. It names you and Raja as super admins.
2. Run this. It must show 0:
   ```sql
   select count(*) from pg_proc where proname = 'rls_auto_enable';
   ```

The database files and functions in `cfdddfe` are the same as in the release version, `f940abc`.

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
1. AWS console, region **Asia Pacific (Mumbai)**, **Amazon SES → SMTP settings → Create SMTP credentials**. If Amazon offers a choice, take the **IAM user** option, not **Mail Manager**, although Amazon recommends that one: [its credentials](https://docs.aws.amazon.com/ses/latest/dg/smtp-credentials-mail-manager.html) work only with a server address of their own, not with the host in point 2. Name `pulsebay-cc-production-smtp`.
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

## 5. Staging checklist
**Done on 29 December, except the phone.** The menu has been fixed since, so only the phone line below is left.

On [staging](https://pulsebay-cc-git-main-pulsebay-ai.vercel.app), with made-up data. Tell Claude about anything that looks wrong.
- [x] Sign out and in again: email code, then authenticator code.
- [x] Look at Home, Leads, a lead, a proposal, Approvals, Team and each Settings tab.
- [x] Add a lead without a follow-up date: it is refused. Add one with a date: it is saved.
- [x] Add the same mobile number again: it warns that the lead may already exist.
- [x] Log a contact and set the next follow-up.
- [x] Make a proposal at the normal price, mark it sent, then record it as accepted.
- [x] Make one below the normal price: it can't be sent. Ask for approval, then approve it yourself in Approvals, with a reason and your authenticator code. Then it can be sent. (Raja isn't needed for this.)
- [x] Record another proposal as declined, with a reason.
- [x] Open the printable proposal page: it shows **Billed by** with the right firm, and says that it is not a binding offer.
- [ ] On your phone, open staging and sign in. All six items (Home, Leads, Enquiries, Approvals, Settings, Team) are in view in a row under the logo. Tap each one: its page opens. Open one lead too.
- [x] The test emails arrived and looked right (you confirmed this on 28 December).

## 6. Go live
Only after you have given your sign-off in the thread. The version to promote is `f940abc`, not the older `f5e85b2`.

**A. Production's settings** (vercel.com, project **pulsebay-cc**, **Settings → Environment Variables**).

First look for entries that are already there with one of the names below. If one is ticked for **Production**, untick Production, leave Preview ticked and save: it holds staging's value. If an entry has only Production ticked, stop and tell Claude.

Then add three new entries, each for **Production only**:

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | production's address: `https://xjgkztbtkstgpnqeclkp.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | production's publishable key, which starts with `sb_publishable_`. **Never** the one that starts with `sb_secret_`: this value is visible to anyone who opens the site |
| `VITE_APP_ENV` | `production` |

Before you go on, check each of these. On staging, one setting that didn't reach the app stopped everyone from signing in.
1. The names are exactly as above, in capitals, with no spaces before or after the name or the value.
2. Each one shows **Production**, and only Production.
3. The key is the one from the **production** project: open **pulsebay-cc** in Supabase, **Settings → API Keys**, and compare. Staging's and dev's keys look alike.
4. There is no `VITE_SUPABASE_ANON_KEY` for Production. If there is, stop and tell Claude.

The live check in step 7 sees that the key is of the right kind, not whose it is, so point 3 is up to you.

A setting reaches only builds made after you save it. If you correct something after step C, do step C again.

**B. Domains**
1. **Settings → Domains**: add `cc.pulsebay.in` and `onboard.pulsebay.in`, both for Production.
2. Vercel shows a CNAME record for each. Add them where pulsebay.in is managed (Cloudflare, by our design document). In Cloudflare, set each to **DNS only**.
3. Change no other record. If `cc` or `onboard` already exists there, stop and tell Claude.
4. Wait until Vercel shows both as valid.

**C. Promote**
1. **Settings → Build and Deployment → Ignored Build Step**: **Automatic**. Without this, the next step ends as "Canceled".
2. **Deployments**: find the version `f940abc` on `main`. Open its **…** menu, **Promote to Production**. Check that the box lists both domains, and confirm.
3. Wait until it shows **Ready** and **Current**. Tell Claude.

## 7. Live check, settings and emails
**A. Live check** (it only reads)
1. Open [Regression](https://github.com/pulsebayai/pulsebay-command-centre/actions/workflows/regression.yml), **Run workflow**, branch `main`, environment **prod**. Leave both boxes unticked.
2. When it is green, tell Claude. If it is red, send Claude the link and go no further: don't sign in, invite anyone or turn on emails. One of its tests checks that the app was built with the right kind of key.

**B. Sign in**
1. You and Raja each open https://cc.pulsebay.in, sign in with the emailed code and set up an authenticator. Keep its backup or a second device: if both of you lose your phones, only the Supabase dashboard can let you back in.
2. There must be no coloured test strip at the top.

**C. Settings** (in the app)
1. **Entities & billing:** for each of the three firms, fill in GSTIN, PAN, address and bank account from the papers. Press **Confirm** once the CA has checked them.
2. **Tariffs:** compare every price with pulsebay.in.
3. **Locations:** check addresses, managers and phone numbers, and add the map and photo links.
4. **Follow-ups & holidays:** add the 2027 public holidays. Sundays are already days off and Saturdays count as working days. Replace **Standard terms on proposals** with the text in `proposal-standard-terms.md` (project's files, folder `release-1a`), once proposals show **Billed by**.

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

4. Before any lead is typed in, the privacy policy on pulsebay.in must be back to your approved wording (Claude tells you when), and staff must have the first-message text saved as a quick reply in WhatsApp and a template in Gmail. They send it with the first message to every new lead.
5. Tell staff: if anyone replies STOP or asks to be removed, send nothing more and tell you the same day.

Then the team types in the open leads, following [the guide](https://claude.ai/artifact/FNELeZVWQdx6Fg5ZjAQ2af).

## 9. Email to CERT-In
You approved the texts on 28 December. They are in the project's files, folder `release-1a`, and in [Release 1a legal texts](https://claude.ai/artifact/V5nLrSGPpcSYqYfbxJC2GJ).
**Done on 28 December:** the privacy policy and the company line are live on pulsebay.in, you have both partner letters, Google's data terms are accepted, and Vercel is on Pro. On go-live day Claude puts your approved wording back; until then the team doesn't use the first message.

**Not needed for go-live, as you decided on 31 December:** send CERT-In your details as our contact person (template A of the incident page, `incident-runbook.md`, part 3). Claude raises it again around 7 January; nothing to do until then.
