# Intent: Data requests and deletion (21)
Status: approved by the project coordinator, subject to the owner's answers to F1 to F8 · 2026-12-29 · Release 1b · Depends on 17; uses 18's consent records

## Problem
Pulsebay's privacy policy has been live since 28 December 2026. It promises that people can see, correct or delete their details, that we answer within one month, and that an enquiry's details go 2 years after it is closed. Today each of those is done by hand and nothing shows that it was done. The audit log also keeps a copy of every name and number, by design, and can't be changed. From 13 May 2027 the data protection law adds duties and penalties.

## Outcome
- Every request is on record with its kind, who asked, how their identity was checked, a due date, what was done and when. It shows on the action list until it is closed.
- For one person, staff can gather everything Command Centre holds, in one place, and send a plain summary.
- A lost lead's name and contact details are removed 2 years after the day it was marked lost, **in the audit log too**. What remains can't be tied to a person.
- Once a month the super admins see what is due and approve it. Nothing is removed without them.
- Something under a dispute, an audit or a tax case is kept until a year after it ends.

## What is decided already
| Decision | From |
|---|---|
| Lost leads go after 2 years, counted from the day they are marked lost in Command Centre, and are blanked in the audit log too. Nothing is due before late December 2028 | Sankar, 2026-12-28 |
| Agreements, invoices, deposits and company papers: 8 years after the financial year in which the client leaves | Sankar, 2026-12-28 |
| IDs, address proofs and local references: 3 years, counted the same way | PRD 10.5 |
| One month to answer | the published policy. The PRD's 90 days for a complaint is longer, so one month is used for everything |
| Contact: mgmt@pulsebay.in, with Sankar named | the published policy |
| Database backups kept by the vendor for 7 days, file backup 90 days | architecture |

## What it covers
| Request | What Command Centre does |
|---|---|
| See my data | Gathers it: leads, contact records, proposals, customer contacts, papers held (kind and date, never the file), who it is shared with. Staff read it before it goes |
| Correct it | A link to the record. The old value stays in the audit log |
| Withdraw consent | Recorded with the date; portal access ends; what the law makes us keep is listed for the answer |
| Delete it | Removes what may go now, and lists what stays and why |
| Complaint | Logged, answered, closed |

**A reply of "STOP"** to a first message is a request to delete, as that message says.

## Functional questions for Sankar
| # | Question | Recommended |
|---|---|---|
| F1 | Who may record a request, and who decides? | Any staff member records it the day it arrives. A super admin decides and closes it |
| F2 | How do we check who is asking? | For an enquiry: it comes from the phone number or email address we have on record. For a client's contact: the same, and a call back to a number on record before anything is sent or deleted |
| F3 | What stays of a deleted enquiry? | Location, service, dates, source, prices offered and why it was lost, so your figures stay right. Name, company, phone, email, notes and what was said all go |
| F4 | How long are short-term enquiries kept (day passes, meeting rooms)? Nothing was decided | The same 2 years, from the day they are closed |
| F5 | Is the monthly deletion approved one by one? | One yes for the whole list, after taking out any that should stay, with a reason |
| F6 | The old Converted Leads sheet still has the details of lost leads. What happens to them? | Clear the rows of leads lost more than 2 years ago now, and again each year, until the sheet is deleted. You or Raja do it by hand |
| F7 | May we keep the bare phone number or email of someone who said STOP, only to make sure nobody contacts them again? | No. Keeping it is what they asked us not to do. If they turn up in a new list, they are treated as new |
| F8 | How long do we keep the name and phone number on a closed request? (Added with the spec) | A delete request: removed when it is closed. The others: one year |

## What the PRD fixes
10.5 (audit and retention), 10.7 (requests), 8 (DataRequest, ConsentRecord), NFR-04, AC-30.

## Not included, and where it comes
| Left out | Comes in |
|---|---|
| Lists of clients' papers whose 3 or 8 years are up | 1d. The clock starts when a client leaves, and leaving is built there. No client in Command Centre can reach the end of 3 years before 2030 |
| Bank details: until the deposit is settled, plus 3 years | 1d |
| Requests made inside the portal | a link to the email address for now; the PRD names both routes, so the form is an addition for 1c |
| Hub, Gmail, Drive, WhatsApp and phones | done by hand. Each request carries a checklist of these places, ticked by the person who looked |

## For the spec
1. **The audit log must stay trustworthy and still forget.** Today nothing can change or delete a row in it. The one exception would be a function that replaces named personal fields with "removed", leaves who did what and when, and records itself. It is the only way in, it runs only for an approved deletion, and a test proves that no other change is possible. This changes a rule in `architecture.md`, so it needs the architecture lock.
2. **Blank in place, don't delete rows.** Proposals, approvals and events point to a lead, and the figures count it. The policy says "delete": a row with nothing personal left in it meets that, in my reading. No lawyer has confirmed it.
3. **Free text is the hard part.** Notes, reasons and proposal wording can hold a name anywhere, so they are blanked whole, not searched.
4. **Every place that holds personal data must be listed once,** and a test must fail when a new column is added without saying what happens to it at deletion. Otherwise the next feature reopens the gap.
5. **A restored backup brings deleted people back.** The runbook gets a step: apply the deletions again, from a list that holds record numbers and dates only.
6. **A customer record closed after an undone win** (14) follows the lead's 2 years, and its papers and their files go too. The file backup lets go 90 days later.
7. **Keep for a year against delete on request.** From May 2027, rule 8(3) wants certain data and logs kept for one year. A person who asks to be deleted sooner is a conflict that the lawyer's list already raises for Aadhaar (L11). Until someone confirms it, the answer to such a request goes to a super admin, and the review in March 2027 settles it.
8. **The summary for "see my data"** must not show other people's details, such as a colleague's name in a note.

## Timing
Nothing is due for deletion before late December 2028, so the monthly list is not urgent. Requests can arrive any day, and the law's duties start on 13 May 2027. If 1b runs late, build the requests first and the monthly list after.

## Measures
- Requests answered within one month: 100%.
- Personal fields left in any table or log for a deleted person: 0, checked by a test on every run.

## Rough size
About 2 weeks: requests 1, deletion and the audit log 1.
