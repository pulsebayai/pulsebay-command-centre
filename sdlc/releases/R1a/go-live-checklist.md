# Release 1a: go-live checklist
27 December 2026 · The order in part 3 and the technical decisions in part 6 are approved by the project coordinator. Sankar approved F1 to F4 in part 5 the same day; F5 was answered on 31 December · Checked against `main` at `7481552`

**Where we stand:** **1a is live since 31 December 2026, 12:26 IST,** at https://cc.pulsebay.in, and the live check is green. Left, in this order: both super admins sign in (D6), Settings (D7), emails in stages (D8), the first daily backup (D9), then staff (E1) and the open leads (E2). The legal texts are approved by the owner on Claude's research, no lawyer consulted.

- Sankar's click-by-click steps are in `owner-steps.md` (numbered 1 to 9 there; "restore steps" means the owner's steps in `../restore-runbook.md`).
- Status words: **Done**, **Open** (already asked of Sankar), **To do**, **Parked**.

## 1. Is everything in 1a shipped?
Yes for the features. "Shipped" here means merged and proven on dev, not live. I read each run's result on GitHub.

| Item | State | Record |
|---|---|---|
| 01 foundation, 02 settings, 03 leads | Shipped | PRs 1, 2, 3; covered by every later full run |
| 00, 00b checks and nightly tests | Shipped | PRs 6, 12; the seven latest nightly runs on dev were green. The one red scheduled run since (52034951421, 27 December) was staging's, before Sankar updated it |
| 00c staging and release path | Shipped | PR 19; staging run 51550503922 |
| 04 approvals | Shipped | PR 16; run 48763545314 |
| 05a, 05b proposals and outcomes | Shipped | PRs 20, 24; runs 51269164799, 51552413451 |
| 06a action list | Shipped | PRs 28, 32; run 51624173303 |
| 06b daily and Monday emails | Shipped, also on staging | PR 34; runs 51750660951 (dev), 52047524024 (staging) |
| 06c approval and proposal emails | Shipped, also on staging | PR 41; runs 52050576954, 52053046527 (dev), 52237935207 (staging) |
| 07 import | Dropped by Sankar, 27 December | PR 47; leads are typed in (step E1) |
| 09 restore test | Passed 29 December 2026, 7 of 7 checks | `evidence/restore-test-2026-12-29.md` |
| 08 new Supabase keys | Shipped, also on staging. The old keys are off on dev and staging | PRs 49, 68; runs 52263902809 (dev), 52299947745 (staging) |
| 10 super admins decide their own requests | Shipped, also on staging. Sankar chose this on 28 December; it changes the approvals rule of feature 04 | PR 54; runs 52252813715 (dev), 52299947745 (staging) |
| 11 billing firm on proposals | Shipped, also on staging | PR 58; runs 52259233436 (dev), 52299947745 (staging) |

**Built differently from the PRD, inside 1a:**
1. When one super admin changes a tariff, the other isn't told (PRD 4.4 and AC-18). The change is recorded with its reason, but nothing is sent. See choice F1.
2. The audit log records everything, but no screen shows it (PRD 4.1 lists it for super admins). It can be read only in Supabase. See choice F1.
3. The import, dropped as above.

## 2. Problems in the written release steps
The procedure in `sdlc/releases/README.md` wouldn't work as written for the first release. The order in part 3 below corrects it, and `sdlc/releases/README.md` and README.md were corrected to match on 27 December.

| # | Problem | Correction |
|---|---|---|
| P1 | It tests staging first (step 2) and only later merges the change that lets the app talk to the production database (step 6). The version tested would not be the version released, and the tested one couldn't connect | Create production first, merge that change, then run the final staging test on that exact version |
| P2 | If the live check fails, it says to roll back. Vercel can return only to a version that has already been live, and at the first release there is none | Use "How to go back" (part 4) |
| P3 | It deploys only the `admin` function. Since 06b there is also `mailer`, without which no email is sent | Deploy both |
| P4 | It asks for a production backup just before release. Supabase's documentation describes daily backups and no button to make one | At the first release the database is empty, so nothing is at risk. Real leads wait until the first daily backup is listed (step D9) |
| P5 | It never says to run the starting data (`seed.sql`), without which nobody becomes super admin | Step B3 |
| P6 | README.md gives a general address for the web domains (`cname.vercel-dns.com`). Vercel now says to use the one it shows for the project | Step D2 |

## 3. The steps, in order
"Claude" can do its steps without asking Sankar, except where a step waits for him.

### A. Now, side by side
| # | Step | Who | Waits for | Done when | Status |
|---|---|---|---|---|---|
| A1 | Run **Update staging** for 06c | Sankar | Nothing. Best before Wednesday 30 December, 03:00 India time, or that night's staging test fails | The page says "Staging is up to date" | Done before the run in A2 |
| A2 | Run the staging tests | Claude | A1 | Run green, 14 of 14 hosted checks | Done: run 52237935207, 668 passed, for 06c and 08 |
| A3 | Look at all five test emails in a real inbox | Sankar | A1, for the three new ones | Sankar says they arrived and look right | Done: Sankar confirmed on 28 December |
| A4 | Prove that a bounced proposal reaches sankar@pulsebay.in (owner step 1). Bounces moved there on 28 December, because hello@ is a Google Group and none arrived | Sankar | **Update staging** once more, for the new bounce address | The bounce message is in that mailbox | Done: 28 December, on staging, from the app to Amazon's bounce address. Sankar: "bounce test passed", and proposal emails are back to Off |
| A5 | Database restore test: create the temporary project, restore, delete it | Sankar, then Claude | Restore steps, parts A and B | All seven checks pass and Sankar signs the record | Done 29 December: passed, signed, project deleted |
| A6 | CA's answers on GST (C2, C3). The legal questions for 1a (L2, L5, L6, L12) are settled: approved by the owner on Claude's research, no lawyer consulted | Sankar | The CA | The CA's answer is recorded | Done, 28 December: the CA's answer, as Sankar reported it, is 18% on all services, always as CGST and SGST, never IGST, even for clients registered outside Puducherry, because the service is supplied in Puducherry |
| A7 | L1, registration desk and anti-money-laundering | Sankar | Sankar returns to it | – | **Parked.** Sankar decided on 28 December that 1a goes live with it open and the desk stays on sale |
| A8 | Exact name, GSTIN, PAN, address and bank account of the three billing firms | Sankar, CA | C4 in A6 | Papers in hand. They are typed only into production (D7) | Papers ready with Sankar (28 December). Sankar types them into production in D7 |
| A9 | Move to the new Supabase keys, roadmap 08 (T1) | Claude | – | The app and both functions work with the new keys, on dev and staging. The old keys are off there. Owner steps 2 and 6 are already written for the new keys | Done, 28 December: staging run 52299947745: 670 passed, 14 of 14 hosted checks, 16 of 16 migrations, with the old keys off. An earlier run (52279128423) failed because Vercel had the setting `VITE_SUPABASE_PUBLISHABLE_KEY` ticked for Production instead of Preview; Sankar corrected it. Smoke test 6 now fails when the app holds an old key, on production too |
| A10 | Look into the browser test that failed once on `main` (T2) | Claude | – | Cause found, or shown to be the test's timing | Done, 27 December (T2) |
| A11 | Correct `sdlc/releases/README.md` and README.md (P1 to P6) | Claude | – | Merged | Done with this page |
| A12 | One page on what to do in a data incident, and the written rule for changing who is a super admin (PRD 10.6, 4.4) | Claude drafts, Sankar approves | Both owners' yes for the rule | Both approved: `../incident-runbook.md` and `../super-admin-rule.md` | Approved: the people by Sankar on 27 December (F2), and the rule by both owners on 28 December (Raja's yes as told by Sankar). Sankar approved the legal duties the same day, on Claude's research, no lawyer consulted |
| A13 | Let a super admin approve or reject their own requests in the app, with a reason kept | Claude | Coordinator, as its own piece of work | Merged, and proven on dev and staging | Done, 28 December: PR 54; staging run 52299947745: 670 passed, 14 of 14 hosted checks, 16 of 16 migrations |
| A14 | Approve the first message to a new lead and the wider privacy policy | Sankar | – | Both approved: `first-message-to-leads.md` and `privacy-policy-draft.md`, in the project's files, folder `release-1a` | Done, 28 December: approved by the owner on Claude's research, no lawyer consulted |
| A15 | Publish the privacy policy at pulsebay.in/privacy and add the company line to the home page | Claude | – | Both are live | Done, 28 December: live at [pulsebay.in/privacy](https://pulsebay.in/privacy/) (website PR 1). By Sankar's choice it is worded for the time before Command Centre starts; D10 changes it back |
| A16 | Name the billing firm on proposals (Sankar's decision of 28 December) | Claude | – | Merged, and proven on dev and staging | Done, 28 December: PR 58; staging run 52299947745: 670 passed, 14 of 14 hosted checks, 16 of 16 migrations |
| A17 | Send CERT-In the details of our contact person: template A in `../incident-runbook.md`, part 3. Someone reads mgmt@pulsebay.in every working day | Sankar | – | Sankar says it is sent | **Not needed for go-live** (Sankar, 31 December: "maybe after a week we can revisit, we dont need it for go live"). The project coordinator raises it again around 7 January. The email is drafted, with Sankar as the contact |
| A18 | Accept Google's Cloud Data Processing Addendum, and check that Vercel is on the Pro plan (owner step 9) | Sankar | – | Sankar says both are done | Done, 28 December: Sankar accepted Google's addendum, and Vercel shows Pro |
| A19 | Authority letter signed by Boulevard Coworking and by Coworking White Town (owner step 9) | Sankar | – | Both signed letters are kept with the company's papers | Done: Sankar has both letters (28 December) |

### B. Create production
| # | Step | Who | Waits for | Done when | Status |
|---|---|---|---|---|---|
| B1 | Sankar says yes to creating production | Sankar | A9, done. The sign-offs aren't needed yet: no real data goes in | Sankar's yes in the thread | Done, 29 December: "yes lets go ahead and create production". It covers creating it, without real data; going live is C5 |
| B2 | Create the Supabase project `pulsebay-cc` in Mumbai, on the Pro account (owner step 2) | Sankar | B1 | Claude has its Project ID | Project created, 29 December: `xjgkztbtkstgpnqeclkp`, neither dev's nor staging's. B3 checks its name before anything is written |
| B3 | Load the database, the starting data and both functions (owner step 3) | Sankar | B2 | Every migration on `main` shows on both sides (16 on 28 December); `admin` and `mailer` are listed | Done, by Sankar's word: `seed.sql` ran and the check shows 0 (29 December); production counts 16 migrations (31 December) |
| B4 | Sign-in settings, sign-in email and its own Amazon sign-in key (owner step 4) | Sankar | B2 | Public sign-up is off; authenticator is on; the code email is set | Done, by Sankar's word on 31 December ("from A to D, all done"), with the sign-in key made with the **IAM user** option. Claude has no access to check it. The first real sign-in (D6) proves it |
| B5 | Production's own Amazon key for the app's emails (owner step 4) | Sankar | B2 | Both values are in production's function secrets | Done, by Sankar's word on 31 December ("from A to D, all done"). Claude has no access to check it. The test emails in D8 prove it |
| B6 | Make the two super admin logins (owner step 4) | Sankar | B3, because the starting data decides who is super admin | Both appear under Authentication, Users | Done, by Sankar's word on 31 December ("from A to D, all done"). Claude has no access to check it |
| B7 | Let the app talk to production: its address goes in the security header | Claude | B2 | Merged, with a full green run | Done, 29 December: PR 77, tests first; full green run 52515010758 |

### C. Prove the exact version to be released
| # | Step | Who | Waits for | Done when | Status |
|---|---|---|---|---|---|
| C1 | **Update staging**, list only; tick the box if anything is waiting | Sankar | B7 and everything else meant for 1a merged | Nothing is waiting | Done. On 31 December without a new list from Sankar: the phone menu changed no database file and no function, so they are still those he put on staging (run 52277935302). The staging tests confirm it: 16 of 16 migrations, no differences |
| C2 | Full staging tests, then the rehearsal of the live check | Claude | C1, A9, A13, A16 | Both green on the release commit. From here nothing else joins this release | Done again, 31 December, on the new release commit `f940abc`: full tests 52911624363 (685 passed, 0 failed, 14 of 14 hosted checks), rehearsal 52911642360 (10 passed, no rows changed). First done on 29 December on `f5e85b2` (52516514734 and 52516535418). **From here nothing else joins this release** |
| C3 | Walk through the staging checklist (owner step 5) | Sankar | The tests of 28 December (C2). It may start before B7 and run beside B1 to B6 | Every line ticked, or its problem fixed and C1 to C3 repeated | Done. On 29 December "everything looks good", except use on a phone. The phone menu was fixed on 31 December (K1), and Sankar checked it on his phone the same day ("Menu works"). The rest wasn't repeated, because nothing else changed |
| C4 | Write the release record `sdlc/releases/R1a.md` with its evidence | Claude | C2, C3, A5 | Merged | Done: `../R1a.md` |
| C5 | **Sign-off to go live** | Sankar | A3 to A6, A12 to A16, A18, A19, C4 | Sankar's explicit yes in the thread. | **Given, 31 December, 11:47 IST:** "Menu works, go live today", real leads included. Asked first the same day; he then chose to fix the phone menu first |

**The release version: `f940abc313d38b68647a438162eff3a48ea243d2`** (31 December). It replaces `f5e85b2` and adds only the phone menu (PR 87). It is the one tested in C2 and the one to promote in D4. Later changes on `main`, documents included, are not part of 1a. If anything in the app or the database must still change for 1a, C1 to C3 start again.

**Scheduled tests on the version before the phone menu, `f5e85b2`.** Only documents had changed on `main` in those days. Staging's run of 30 December (52659823409) and dev's of the same day (52654516938) were green. Dev's run of 31 December (52876643935) failed one check: Home took 4.7 s against the 3 s limit, and the first load of the leads list took 7.3 s. Everything else passed, and the same code took 1.5 s the day before. It looks like one of dev's slow moments, which `architecture.md` lists with an unknown cause. That isn't proven. Dev is a separate, free project, so it doesn't stop the release.

**Problem found in the walk-through, now fixed:**

| # | Problem | Decision |
|---|---|---|
| K1 | **On a phone, the menu at the top was cut off after the Home icon,** so Leads, Enquiries, Approvals, Settings and Team couldn't be reached from it. The browser tests for phones opened each page by its address, so they didn't see it | **Fixed, 31 December (PR 87).** Sankar first called it not that important, then chose to fix it before going live. On phones and tablets the menu now has its own row, with every item in view. A new browser test taps every item at five screen widths, for each kind of user. Nothing changes from 1280 px up. Roadmap item 13 |

**Left from C3:** nothing. Sankar signed in on staging once more on 31 December.

### D. Go live (one morning, about two hours)
| # | Step | Who | Waits for | Done when | Status |
|---|---|---|---|---|---|
| D1 | Give Vercel production's three settings (owner step 6) | Sankar | C5 | Entries left over from staging are gone from Production first. All three show for Production only, with the exact names, and the key is production's own publishable key. No `VITE_SUPABASE_ANON_KEY` is set for Production | Done, 31 December, by Sankar. The live check confirms the address, `production` and the kind of key; D6 shows that the key is production's own |
| D2 | Connect cc.pulsebay.in and onboard.pulsebay.in (owner step 6) | Sankar | C5 | Vercel shows both as valid | cc.pulsebay.in done, 31 December: the live check ran on it. onboard.pulsebay.in isn't confirmed yet; nothing uses it before 1b |
| D3 | Check that `vercel-production` hasn't moved from `3739edd` | Claude | – | Same commit. It was, on 27 December | Done, 31 December: still `3739edd` |
| D4 | Allow production builds, then promote the release version, `f940abc` (owner step 6) | Sankar | D1 to D3 | The deployment is Ready and Current | Done, 31 December, 12:26 IST: GitHub's record shows `f940abc` built for Production and ready |
| D5 | Run the live check, which only reads (owner step 7) | Sankar | D4 | Run green, smoke test 6 included: the app was built with a new key. **D6 and everything after it wait for this.** If test 6 is red, correct D1 and promote again, because a changed setting counts only in a new build. The test sees the kind of key, not whose it is; D6 shows that it is production's own | Done, 31 December: run 52920324163, 10 passed, 0 failed, 1 skipped by design (the portal, 1b). Test 6 is green |
| D6 | Both super admins sign in and set up an authenticator | Sankar, Raja | D5 | Both see Home, and no test strip at the top | To do |
| D7 | Fill in Settings: billing firms, prices, proposal terms, holidays (owner step 7) | Sankar | D6, A6, A8 | Each firm shows Confirmed; prices match pulsebay.in; the standard terms are the approved text | To do |
| D8 | Turn on the emails in stages (owner step 7) | Sankar | D6, A3, A4 | See the three rows below | To do |
| D9 | Check that a daily backup is listed | Sankar | Usually the next day | A backup from after D7 shows under Database, Backups | To do |
| D10 | On go-live day, put the approved wording back in the live privacy policy, with a new date: the Supabase, Vercel and "How we protect it" passages of `privacy-policy-draft.md`. Until then they say that enquiries stay in Google email and documents. Keep the corrections made when it was published: Google Ads instead of Tag Manager, the trackers are on, and what the form really collects (`privacy-page-published-2026-12-28.html`, folder `release-1a`) | Claude, in the website's repository | D5, before E1a | The live page shows the approved wording and the new date | Done, 31 December: live at [pulsebay.in/privacy](https://pulsebay.in/privacy/) with the new date (website PR 5) |

D8 in stages:
1. **Daily and Monday emails:** on once the test email arrives.
2. **Approval emails:** on once the test email arrives.
3. **Proposal emails:** first **Pulsebay addresses only**, with one proposal to Sankar's own address. Then **Clients**, and the first one goes to a Gmail and an Outlook address that Sankar controls. Only production can reach Outlook, so this is the first chance to see it.

### E. Start using it
| # | Step | Who | Waits for | Done when | Status |
|---|---|---|---|---|---|
| E1 | Invite staff from **Team** (owner step 8). No landlords yet | Sankar | D7, F3 | Everyone who owns a lead has signed in once | To do |
| E1a | Staff save the first message as a quick reply in WhatsApp and a template in Gmail, and send it with every new lead's first message | Staff | D10, E1 | Every staff member who owns leads has it saved | To do |
| E2 | Type in the open leads, following [the guide](https://claude.ai/artifact/FNELeZVWQdx6Fg5ZjAQ2af), then make the sheet view-only | Team | E1, E1a, D9, and C5's yes to real data | Leads with no activity for 2 years are left out. Apart from those and duplicates, the counts match, and the sheet is Viewer for everyone | To do |
| E3 | Mark 1a released on the roadmap | Claude | D5 | Merged | Done, 31 December |
| E4 | Watch the first week: failed emails, bounces, backups, leads without contact | Sankar looks; Claude advises | E2 | A week without an open problem | To do |
| E5 | March 2027: a lawyer reviews the privacy policy and the first message, before the new data protection duties start on 13 May 2027. They include keeping some data for at least a year | Sankar | – | Reviewed, and corrected if needed | To do |

1a is accepted when the PRD's 14.2 list holds: every open lead has an owner and a next date, no below-tariff proposal goes out without approval, and leads are no longer tracked in the sheet.

**From go-live, when someone asks to be removed** (replies STOP, or says so in any words): staff send nothing more and tell Sankar the same day. The app can't delete a lead before 1b, so Sankar and Claude handle it by hand within one month, in the lead, its history, any proposal, the audit log, the old sheet and the messages.

## 4. How to go back
| If this goes wrong | Do this |
|---|---|
| **The live check fails, or the app doesn't open** (before real leads) | Nobody has been invited, so nothing is lost. Leave the sheet in use. In Vercel, remove the two domains from the project if the app shouldn't open there (Vercel's own address for it still works, but nobody can sign in without an account). Fix, then repeat C1 to D5 |
| **A fault in the app after leads are in** | If work can go on, fix it and release again through C and D. If not, tell staff to stop and remove the domains; the data stays safe in the database |
| **Same, from the second release on** | Vercel, **Instant Rollback**, to the version before. Seconds. The database isn't rolled back: its changes only add, so the older app should still work |
| **Wrong emails go out** | Settings, Emails, turn off that switch. If the app can't be opened, deactivate the production key in Amazon (user `pulsebay-cc-mailer-prod`); that stops all of the app's emails except sign-in codes |
| **Data is damaged or lost** | `sdlc/releases/restore-runbook.md`, part 2. It loses up to a day, so first ask whether a smaller repair would do. Backups go back 7 days |
| **Someone's account is misused** | Team, turn off their access, then follow `../incident-runbook.md`. The app can't turn off a super admin: see `../super-admin-rule.md` |
| **Giving up on 1a** | Make the sheet editable again. The app has no export button; Claude can prepare a query that Sankar runs in Supabase to list the leads added since. That is why the sheet is kept and not deleted |

## 5. Functional choices for Sankar
**Sankar approved F1 to F4 as recommended on 27 December 2026.** On F5, he wants to go live as soon as possible, not on a set day (31 December). The choice of sign-offs is already with him, so it isn't repeated here.

| # | Question | Recommendation |
|---|---|---|
| F1 | Go live without telling the other super admin about a tariff change, and without an audit log screen? | **Yes, for 1a.** There are two super admins, and every change is recorded. Build both in 1b |
| F2 | Who leads if data is exposed or an account is misused? | **Sankar, with Raja as stand-in.** The six-hour duty to report cyber incidents to CERT-In is already in force |
| F3 | Who gets a login on the first day? | **Only staff who own leads.** No landlords: their pages come in 1d |
| F4 | When may proposals be emailed to clients? | **The same day, once D8's trial looks right.** Copying the text works meanwhile |
| F5 | Which day to go live? | **A Tuesday, Wednesday or Thursday morning** when Sankar and Raja are both free. **Sankar, 31 December: as soon as possible.** The day follows his sign-off (C5) |

**The legal texts for 1a:** Sankar approved all five on 28 December 2026: the first message, the privacy policy, the proposal terms, the vendors' data terms and the incident guide. Record: **approved by the owner on Claude's research, no lawyer consulted**. It is not a lawyer's sign-off, and it departs from PRD 14.1 and 10.6, which ask for one before launch. Texts, reasons and risks: [Release 1a legal texts](https://claude.ai/artifact/V5nLrSGPpcSYqYfbxJC2GJ). The CA has answered the GST questions (A6). Claude still advises a lawyer the same day in a real incident.

**A risk that Sankar has accepted (28 December):** CERT-In's directions ask for system logs to be kept for 180 days. Supabase keeps 7 days, Vercel 1 day and Amazon 90, and we don't keep them longer. Command Centre's own audit log is kept for good. When an incident is noticed, the logs are saved by hand at once (`../incident-runbook.md`, part 2).

## 6. Technical decisions
All four approved by the project coordinator on 27 December 2026.

| # | Question | Decision |
|---|---|---|
| T1 | **Supabase's old keys (roadmap 08).** Its documentation says they are deprecated in early 2027. An older announcement from Supabase says that new projects don't get them at all. The app and `admin` use the old ones, so production might not work on the day it is made, or might stop soon after | **Do 08 before production is created.** Done on 28 December |
| T2 | **One failed run on `main`.** After 06c merged, the full run on `main` (52053039321) failed one of 632 browser tests: focus didn't return to the Invite button (`sheets.spec.ts:72`). The same code passed on the pull request and on dev. Later runs on `main` skipped the browser tests because only documents changed, so `main` looks green without a full pass | **Fixed: it was a small fault in the app, not in the test.** When Escape was pressed within a few thousandths of a second of "Confirm it's you" opening, the Invite button was still about to show that it was busy, and it lost the keyboard focus for good. A person could hardly do it; a fast test can. Repeating the test failed 3 times in about 85 before the fix, and 0 times in 120 after |
| T3 | **How production's database is loaded.** A GitHub workflow like Update staging would need production's password in GitHub, which our rules and a test forbid | **Use Sankar's Terminal once** (owner step 3), as was done for staging. No new code, and Claude never holds a production secret. He said he will use the machine if we need him to |
| T4 | **Nothing compares production's database with the code** after loading, as the nightly does for dev and staging | Accept for 1a: owner step 3 checks the list of migrations. Consider a read-only check later |

## 7. What I couldn't confirm
- **Anything inside Amazon, Supabase, Vercel or the domain settings.** I have no access. Sankar says the set-up list is done, which includes Amazon's permission to email anyone. Email feedback forwarding is on (Sankar, 28 December), and A4 proved that a bounce arrives.
- **Whether `cc.pulsebay.in` and `onboard.pulsebay.in` are already in use.** This workspace can't reach them.
- **Whether a new Supabase project still gets the old keys** (T1). Supabase's pages disagree. It no longer matters, because 08 is done: owner step 2 turns them off if they are there.
- **How many leads there are to type in.** The PRD counted 20 rows. With clearly more than 30 open ones, the import is worth another look.
- **When the first daily backup appears.** Supabase doesn't say.
- **That a promoted version is rebuilt with production's settings on our project.** Vercel documents it, but it has never been done here. D5 checks it.
- **That the browser button names in `owner-steps.md` are current.** They come from documentation, the repository and earlier steps, not from looking at the screens.

## Sources
PRD v1.2 (sections 1.2, 4, 6, 10 to 15), technical design, `sdlc/product/roadmap.md`, `sdlc/releases/`, README.md, the specs and plans of 00 to 09, and GitHub's run history. Vendor pages, in copies saved between 20 and 27 December: [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys), [Supabase key announcement](https://github.com/orgs/supabase/discussions/29260), [Supabase backups](https://supabase.com/docs/guides/platform/backups), [Vercel promote](https://vercel.com/docs/deployments/promoting-a-deployment), [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback), [Vercel domains](https://vercel.com/docs/domains/set-up-custom-domain).
