# When data may have been exposed, lost or misused

> **The people in part 1 are approved** (Sankar, 27 December 2026: Sankar leads, Raja is the stand-in). The duties in part 3 are **approved by the owner on Claude's research, no lawyer consulted** (28 December 2026). **In a real incident, call a lawyer the same day.**

Use this page when you suspect any of these: someone saw data that they shouldn't have, a login or key was lost or misused, records were deleted or locked, or a company we use (Supabase, Vercel, Amazon, Google, GitHub) reports a problem that touches our data. **A suspicion is enough. The clock starts when anyone at Pulsebay notices, not when we are sure.**

## 1. Who does what
| Role | Who | Stand-in |
|---|---|---|
| **Incident lead:** decides, keeps the record | Sankar | Raja |
| **Security lead:** stops the harm, finds the cause, with Claude's help | Sankar | Raja |
| **Legal and privacy lead:** decides with the lawyer who must be told | Sankar | Raja |
| **Speaks to clients, staff and press** (nobody else does) | Sankar | Raja |
| **Contact person for CERT-In** | Sankar | Raja |
| Mailbox for questions and replies: mgmt@pulsebay.in | read every working day | |
| Lawyer | name and phone: keep them on your phones, not here | |

Staff have one job: tell Sankar or Raja at once, by phone. Delete nothing, and don't write to the client.

If the suspicion is about one of the two, the other one leads.

## 2. The first hour
1. **Write down the time** you noticed, who noticed and what they saw. This starts the 6 hours in part 3.
2. **Stop the harm** with the table below.
3. **Save the logs by hand, at once.** They are not kept anywhere else, and the oldest entries disappear every day. In this order:
   - **Vercel keeps 1 day:** project **pulsebay-cc → Logs**.
   - **Supabase keeps 7 days:** project **pulsebay-cc → Logs**, one kind at a time: API, Postgres, Auth, Edge Functions.
   - **Amazon keeps 90 days:** **CloudTrail → Event history**, region Mumbai. The list is separate for each region.
   - Download them if the page offers it; otherwise take screenshots with the time showing. Command Centre's own audit log is kept for good and can't be edited.
   - Don't delete accounts, records or emails.
4. **Work out** whose data it is, what kind, how many people, and whether it is still going on.
5. **Send the report to CERT-In** within the 6 hours (part 3, template B). Call a lawyer the same day, but don't wait for them. If in doubt, report: it can be corrected later.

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

## 3. Whom to tell, by when, and what to send
### In short
1. **Within 6 hours** of anyone at Pulsebay noticing, email CERT-In (template B). Send what you know; the rest can follow.
2. **The same day, if you can,** tell the people whose details were affected (template C).
3. **From 13 May 2027,** also tell the Data Protection Board at once, and send it a full report within 72 hours (template D).

The 6 hours run at night and on holidays too. Sankar sends the report. If Sankar can't be reached, Raja does.

### Whom to tell

| | CERT-In, the government's cyber security team | The people affected | Data Protection Board of India |
|---|---|---|---|
| **Required** | Now | From 13 May 2027. Do it now anyway | From 13 May 2027 |
| **By when** | 6 hours after noticing, or being told | Without delay | First notice without delay, full report within 72 hours |
| **Where** | `incident@cert-in.org.in` · phone 1800-11-4949 (free) · fax 1800-11-6969 | Their email or phone number in Command Centre | Not confirmed. Claude found no published form or address, and couldn't open the Board's website, dpbi.gov.in. Check again in April 2027 |

If money was stolen or someone committed a crime, also report it to the police cyber crime service: phone 1930 or cybercrime.gov.in. That doesn't replace the report to CERT-In.

### Which incidents to report to CERT-In
CERT-In lists 20 kinds. These could happen to us:
- someone got into an account, system or data they had no right to, including our social media accounts;
- client or lead details were stolen, leaked, or sent to the wrong people;
- a virus or ransomware;
- fake emails or websites pretending to be Pulsebay, or a staff member tricked by one;
- our website changed by someone else, or knocked offline by an attack;
- an attack on Supabase, Vercel, Amazon or Google that touches our data. We must report it ourselves, even if they also do.

CERT-In's own answers to questions limit the 6-hour rule to serious incidents, **but data breaches and leaks are always included**. A lost phone that was locked, or a fake email nobody opened, normally needs no report. **If in doubt, report.**

### What to send

#### A. Send now, once: our contact person
CERT-In asks every company to name one. Send it again whenever the person or the details change.

> **To:** info@cert-in.org.in
> **Subject:** Point of Contact: Pulsebay Private Limited
>
> As required by the CERT-In directions of 28 April 2022, our Point of Contact is:
>
> Name: [full name]
> Designation: [title]
> Organisation name: Pulsebay Private Limited
> Office address: 388 Vazhudavur Main Road, Shanmugapuram, Puducherry 605009
> Email ID: mgmt@pulsebay.in
> Mobile no.: [number]
> Office phone: [number]
> Office fax: none

#### B. Within 6 hours: report to CERT-In
The headings follow CERT-In's incident form. The current form is at cert-in.org.in. If you have time, fill it in and attach it. **Don't wait for it: send this email first.** Write "not known yet" where you don't know.

> **To:** incident@cert-in.org.in
> **Subject:** Incident report: Pulsebay Private Limited, [date]
>
> This is our first report. We will send more as we learn it.
>
> 1. **Reported by:** [name, title], Pulsebay Private Limited, 388 Vazhudavur Main Road, Shanmugapuram, Puducherry 605009. Mobile [number], email mgmt@pulsebay.in
> 2. **Sector:** Other (coworking and office space)
> 3. **When it happened:** [date and time, IST]
> 4. **When we noticed, and how:** [date and time, IST; who or what told us]
> 5. **Kind of incident:** [for example: unauthorised access / data breach / data leak / phishing / ransomware]
> 6. **What happened:** [three or four plain sentences]
> 7. **Systems affected:** [for example: our customer system at cc.pulsebay.in, hosted on Supabase (Mumbai) and Vercel; or: one staff laptop, with its make and Windows or Mac version]
> 8. **Is the system critical to our work:** [yes / no]
> 9. **IP addresses, web addresses or email addresses involved:** [ours and the attacker's, if known]
> 10. **People and data affected:** [about how many people; what kind of details, such as names and phone numbers]
> 11. **Has this happened before:** [yes / no]
> 12. **What we have done so far:** [for example: access turned off, passwords and keys changed, app closed]
> 13. **Others we have told:** [police / Supabase / the people affected / nobody yet]
> 14. **Logs:** [saved from (date) to (date), and will be sent on request / being collected]

**Don't put clients' names, phone numbers or identity numbers in this email.** CERT-In needs numbers and kinds, not a list of people.

#### C. To each person affected
Send it by email, one message per person. Never put several people in the To or Cc line.

> **Subject:** About your details held by Pulsebay
>
> Dear [name],
>
> On [date] we found that [what happened, in one plain sentence]. It happened on [date and time].
>
> **Your details involved:** [for example: your name, phone number and email address]. [Your identity documents and bank details were not involved. *Delete this line unless you are sure.*]
>
> **What this could mean for you:** [for example: you may get calls or emails from people pretending to be Pulsebay.]
>
> **What we have done:** [for example: we closed the access the same day and reported it to CERT-In.]
>
> **What you can do:** Don't share codes or passwords with anyone who contacts you about this. Check with us before paying to a new bank account. [Anything else that fits.]
>
> **Questions:** [name], mgmt@pulsebay.in, [phone]
>
> We are sorry that this happened.
>
> [name], Pulsebay Private Limited

#### D. From 13 May 2027: to the Data Protection Board
**First notice, without delay:**

> 1. What happened: [nature of the breach]
> 2. How big: [number of people, kinds of details]
> 3. When and where it happened: [date, time, system]
> 4. Likely effect on the people: [in one or two sentences]
> 5. Contact: [name], mgmt@pulsebay.in, [phone]

**Full report, within 72 hours of learning of it:**

> 1. Updated details of everything in the first notice
> 2. The facts and reasons that led to the breach
> 3. What we did, or plan to do, to reduce the harm
> 4. Anything we found out about who caused it
> 5. What we changed so that it doesn't happen again
> 6. How and when we told the people affected, and how many

If 72 hours isn't enough, ask the Board in writing for more time before they run out.

### After sending
1. Save each email you sent, any CERT-In reference number, and the times.
2. Answer CERT-In's questions by the date it gives. A missed date counts as not complying.
3. Send the missing facts as soon as you have them, as a reply to the same email.

**If we don't follow CERT-In's directions,** the law allows up to one year in prison, a fine of up to ₹1 crore, or both.

### Not checked by a lawyer
Questions for when one is consulted (L12):
- both duties as written here, and which of our incidents count;
- the contact person we name to CERT-In (template A);
- CERT-In's directions ask for system logs to be kept for 180 days in India. Our audit log is kept for good, in Mumbai, but Supabase keeps its logs for 7 days, Vercel for 1 and Amazon for 90. Sankar decided on 28 December not to keep them longer. What does that mean for us if CERT-In asks for them?

## 4. Afterwards
1. Before opening again: the cause is fixed, the leaked keys are replaced, and both super admins have signed in and looked at **Team** for anyone who shouldn't be there.
2. Within a week, write one page: what happened, times, whose data, who was told and when, the cause, and what changes. Use no names or details of the people affected. Keep it with the company's papers; only the lesson goes on the roadmap.
3. Read this page together once a year, and after every incident.

## Sources
PRD v1.2, 10.6. Read on 28 December 2026.
- [CERT-In directions of 28 April 2022](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf): the 6 hours, contacts, list of incidents, contact person's details and logs.
- [CERT-In incident form](https://cscoe.itewb.gov.in/upload/pages/certinirform.pdf): an older copy on a West Bengal government website. Claude couldn't open the current one, so compare the headings with it.
- [CERT-In's published answers, May 2022](https://www.cert-in.org.in/PDF/FAQs_on_CyberSecurityDirections_May2022.pdf): each company reports for itself (questions 13 and 31), which companies are covered (25), serious incidents and partial reports (30), logs abroad (35).
- [Digital Personal Data Protection Rules 2025, rule 7](https://www.dpdpa.com/dpdparules/rule7.html), an unofficial copy, and [its start date](https://dpdprules.org/rules/7).
- [AZB & Partners on section 70B(7)](https://www.azbpartners.com/bank/reforming-cyber-law-the-it-acts-move-towards-decriminalization/): the penalty. A [compliance website](https://grc.radiatus.com/frameworks/cert-in-directions) says that the 2022 directions were unchanged on 9 December 2026.
- Police cyber crime service: [number 1930](https://dot.gov.in/accessservices/switching-over-new-shorter-code-1930-ministry-home-affairs-government-india-national) and [cybercrime.gov.in](https://en.wikipedia.org/wiki/National_Cybercrime_Reporting_Portal), from search results; the pages weren't opened.
