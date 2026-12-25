# Intent: Scheduled emails (06b)
Author: Claude (project thread) · Status: approved (project coordinator, 2026-12-24), F1–F8 approved by Sankar as recommended (2026-12-24); Q1 answered: yes · Date: 2026-12-24
Roadmap item: 06b-scheduled-emails · Release: R1a · Moves product metrics: M2, M3

## Problem
06a's action list only helps people who open Command Centre.
1. **Nobody is reached.** If a staff member doesn't open the app, an overdue follow-up stays unseen. PRD §7.5 and §11.4 promise each user a daily email at 09:00 IST.
2. **Sankar and Raja have to go and look** to learn what is slipping and whose it is. PRD §7.5 promises a Monday summary.
3. **The app can't send email at all.** Today only Supabase's sign-in codes go out. 06c (approval emails, sending proposals) needs a safe way to send, with a record.

## Proposed outcome
- **A daily digest at 09:00 IST** for each staff member and super admin: what is overdue and what is due today, with a link to each lead or proposal.
- **A Monday summary at 09:00 IST** for Sankar and Raja: late work by owner, how quickly new leads are contacted, and approvals waiting.
- **A send record.** Super admins see, for each day and person, whether an email was sent, skipped (and why) or failed.
- **An on/off switch and a "Send me a test email" button** for super admins.
- **A sending queue that 06c can reuse**, and that can't email a made-up or outside address by mistake.

## Users & systems affected
- Staff and super admins. Landlords get no email: nothing on the action list is theirs in R1a.
- Database: one migration (needs the schema lock after 06a). A new edge function, `mailer`. Amazon SES. Web: a new Settings tab and one line on Home.
- Sankar: a short set-up in AWS, Supabase and GitHub (spec, "Owner set-up").

## Success metrics
1. **No duplicates (PRD AC-27):** running the job any number of times gives each person at most one digest a day and one summary a week.
2. **On time:** at least 95% of a working day's digests are accepted by SES by 09:10 IST, measured from the send record over the first 20 working days after launch.
3. **Nothing silent:** every active staff member and super admin has a record for every working day, and a failure shows on the super admins' Home.
4. **No email ever goes to a made-up address:** the database refuses it, proven by a check on every run.

## Constraints
- About 2 weeks (roadmap). Documents only until the coordinator says to build.
- Build starts after 06a (PR #28) is merged, has passed on dev and has released the schema lock.
- No secret value in the repository, a log or a chat. No real email is sent by any automated test.
- PRD §9.2: emails never contain KYC.

## Behaviour that must not change
- Sign-in codes: they keep their own path (Supabase's SMTP settings).
- The action list, its rules and its counts: the emails only read them.
- No lead, proposal or approval is changed by the job.

## Out of scope
- Approval requested and decided emails, and "Send by email" for proposals (06c).
- Emails to clients or landlords. WhatsApp (PRD: not provided).
- The rest of the Sales dashboard (roadmap "Later"), and rules from later releases, which join the digest through `action_items`.
- Handling bounces beyond SES's own suppression list.

## Open questions
Functional choices for Sankar. The spec is written to the recommendations.

| # | Question | Recommendation | The alternative |
|---|---|---|---|
| F1 | **On which days does the digest go out?** The PRD says daily. | Working days: Monday to Saturday, except the holidays in Settings. Work that falls due on a Sunday or holiday is in the next digest as overdue. | Every day, Sundays and holidays included. |
| F2 | **What if someone has nothing overdue or due today?** | No email. The send record says "Nothing due". An email then always means there is something to do. | A short "Nothing due today" email every morning. |
| F3 | **How much does the digest show?** | The overdue and due-today items, at most 15 of each with "and 6 more", then one line counting the next 6 days. Each item has the lead's name, company and reference, but no phone, email, price or note. | Counts and one link only: no client names in inboxes, but people must open the app to learn anything. |
| F4 | **Should Sankar's and Raja's daily digest also mention approvals waiting for them?** | Yes, one line with the number and a link. It also triggers a digest on a day they have no leads of their own due. | No. Approvals show only on Home, and in 06c's instant emails. |
| F5 | **What goes in the Monday summary?** The PRD fixes only the "overdue by owner" part. | Late work by owner (more than 3 working days), new leads contacted in time over the last 30 days, approvals waiting, and any emails that failed last week. It is sent even when all is well. | Also last week's new leads, proposals sent, won and lost. About a day more, and it starts the Sales dashboard that you moved to "Later". |
| F6 | **What if Monday is a holiday?** | The summary goes out on the week's next working day. | Always on Monday. |
| F7 | **Can someone turn their own digest off?** | Not in this release. Super admins can switch all scheduled emails off. | A personal switch for each person. About a day more, and follow-ups can go unseen again. |
| F8 | **If something is down at 09:00, how late may the digest still go out?** | Until 12:00. After that the day is recorded as failed, because the list would be out of date. | Until the end of the day. |

**One fact is needed from Sankar (Q1):** will every staff member sign in with an `@pulsebay.in` address? The spec sends staff emails only to `@pulsebay.in`. Anyone using another address would be skipped until that address is added. **Answer (Sankar, 2026-12-24): yes, all of them.**
