# When data may have been exposed, lost or misused

> **The people in part 1 are approved** (Sankar, 27 December 2026: Sankar leads, Raja is the stand-in). **The legal duties in part 3 are a draft** until the lawyer confirms them (question L12), which release 1a needs before real data goes in.

Use this page when you suspect any of these: someone saw data that they shouldn't have, a login or key was lost or misused, records were deleted or locked, or a company we use (Supabase, Vercel, Amazon, Google, GitHub) reports a problem that touches our data. **A suspicion is enough. The clock starts when anyone at Pulsebay notices, not when we are sure.**

## 1. Who does what
| Role | Who | Stand-in |
|---|---|---|
| **Incident lead:** decides, keeps the record | Sankar | Raja |
| **Security lead:** stops the harm, finds the cause, with Claude's help | Sankar | Raja |
| **Legal and privacy lead:** decides with the lawyer who must be told | Sankar | Raja |
| **Speaks to clients, staff and press** (nobody else does) | Sankar | Raja |
| **Contact person for CERT-In** | Sankar | Raja |
| Lawyer | name and phone: keep them on your phones, not here | |

Staff have one job: tell Sankar or Raja at once, by phone. Delete nothing, and don't write to the client.

If the suspicion is about one of the two, the other one leads.

## 2. The first hour
1. **Write down the time** you noticed, who noticed and what they saw. This starts the 6 hours in part 3.
2. **Stop the harm** with the table below.
3. **Keep the proof.** Take screenshots with the time showing. Don't delete accounts, records or emails. The app's audit log can't be edited, but the other logs run out: Vercel keeps 1 day, Supabase 7 days and Amazon 90. Save what they show today, Vercel's and Supabase's first.
4. **Work out** whose data it is, what kind, how many people, and whether it is still going on.
5. **Call the lawyer**, and decide on the report to CERT-In (part 3). If in doubt, report: it can be corrected later.

| What happened | Do this first |
|---|---|
| **A staff member's phone, laptop or password is lost** | Command Centre, **Team**: turn off their access. It stops working at once, even where they are signed in. Suspend their Google account in Google Workspace, because sign-in codes go to their email. Afterwards, reset their authenticator and turn access back on |
| **A staff account was used by someone else** | The same. Then ask Claude for a query that lists everything that account changed, and run it in Supabase: it is all in the audit log, and Claude can't see production. The log doesn't show what was only looked at |
| **Sankar's or Raja's account is lost or misused** | The app can't turn off a super admin. Follow "Turn a super admin off in an emergency" in `super-admin-rule.md`, and suspend the Google account |
| **A key or database password got out** | Replace it where it was made (Supabase, Amazon, GitHub or Vercel), then where it is used. Ask Claude which places. Deleting the message that leaked it is not enough |
| **Client or lead data went to the wrong person, or was seen by them** | Ask them in writing to delete it and confirm. If the app showed it, close the app (below) |
| **Wrong emails are going out** | **Settings, Emails:** turn off that switch. If the app can't be opened, deactivate the key of Amazon user `pulsebay-cc-mailer-prod` |
| **Records were deleted, damaged or locked (ransomware)** | Close the app. Don't pay and don't reply. Then `restore-runbook.md`, part 2 |
| **A company we use had a breach** | Save their notice, ask what of ours was touched, and replace every key they held. Our own duties in part 3 still apply |

**To close the app:** in Vercel, project **pulsebay-cc**, **Settings → Domains**, remove `cc.pulsebay.in` and `onboard.pulsebay.in`. Vercel's own address for the app still opens. If the data itself must be out of reach, switch off the **Data API** in the Supabase project's settings: every screen then stops working, for everyone. Switch it on again to reopen.

From release 1b, KYC files are added to this page: who opened them, and how to cut off access to the file store.

## 3. Who must be told, and by when
These are two separate duties. One doesn't replace the other.

| | CERT-In (cyber incidents) | Data protection law (personal data) |
|---|---|---|
| **Applies** | Now | From 13 May 2027 |
| **When** | Within **6 hours** of noticing, or of being told | The Data Protection Board and each affected person **without delay**; a detailed report to the Board within **72 hours** |
| **What for** | The kinds of incident on CERT-In's list, among them unauthorised access, data breach, data leak, malware, phishing, and attacks on servers or cloud systems | Any breach of personal data, however small |
| **How** | Email `incident@cert-in.org.in`, or phone 1800-11-4949. Form and details: [cert-in.org.in](https://www.cert-in.org.in) | The Board's own channel. People: by email, in plain words |
| **What to say** | What happened, when it was noticed, which systems, what we have done so far. Send what you know; add the rest later | What happened, what it may mean for them, what we have done, what they can do to protect themselves, and whom to ask |

Until May 2027, telling the people affected is still the right thing to do. Sankar decides with the lawyer.

**For the lawyer to confirm (L12):**
- both duties as written here, and which of our incidents count;
- the contact person: CERT-In's 2022 directions ask companies to send one's details to `info@cert-in.org.in` in advance;
- the same directions ask for system logs to be kept for 180 days in India. We keep the audit log for good, in Mumbai. Supabase keeps its logs for 7 days, Vercel for 1 day and Amazon for 90. We plan to keep Amazon's and Supabase's for about 200 days. Is that enough, and must it be in place before release 1a?

## 4. Afterwards
1. Before opening again: the cause is fixed, the leaked keys are replaced, and both super admins have signed in and looked at **Team** for anyone who shouldn't be there.
2. Within a week, write one page: what happened, times, whose data, who was told and when, the cause, and what changes. Use no names or details of the people affected. Keep it with the company's papers; only the lesson goes on the roadmap.
3. Read this page together once a year, and after every incident.

## Sources
PRD v1.2, 10.6. [CERT-In directions of 28 April 2022](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf). Digital Personal Data Protection Rules 2025, [rule 7](https://www.dpdpa.com/dpdparules/rule7.html) (an unofficial copy). Read on 27 December 2026.
