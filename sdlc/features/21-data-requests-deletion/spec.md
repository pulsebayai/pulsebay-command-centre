# Spec: Data requests and deletion (21)
Status: approved by the project coordinator, subject to the owner's answers to F1 to F8 · 2026-12-29 · Intent: ./intent.md
**Every line marked [F1] to [F8] rests on a recommended answer that Sankar hasn't given yet.** "If the answer is different" at the end says what changes. F8 is new, found while writing this.

## In two parts
| Part | What it gives |
|---|---|
| **21a** | Requests on record with a due date, everything about one person in one place, removal of one person's details, the audit log included |
| **21b** | Holds, and the monthly list of what is due |

21a carries the hard part, removal. 21b only decides what is handed to it. If 1b runs late, 21b can wait: nothing is due before late December 2028.

## Requirements: 21a
### FR-1 Recording a request
- A new page, **Data requests**, in the menu for staff and super admins. Any staff member records a request the day it arrives [F1]: kind (see, correct, withdraw consent, delete, complain), the day it arrived, how (email, phone, WhatsApp, in person, portal), who asked, their phone or email, and what they said.
- It gets a reference, DR-00001, and is due **one month after the day it arrived**, not the day it was typed. From 31 January that is the last day of February.
- A lead's page gets "They asked us to delete their details", which records the request with the lead already picked. This is for a reply of STOP.
- Staff see that a request exists, its state and its due date. Only super admins see what was found, decide and close [F1].

### FR-2 Who is asking
- Before anything is sent, corrected or removed, a super admin records how identity was checked, one of [F2]:
  - an enquiry: it came from the phone number or email address on record;
  - a client's contact: the same, **and** a call back to a number that was on record before the request came;
  - another way, in words.
- "We couldn't confirm who this is" closes the request, with nothing sent and nothing removed.

### FR-3 Finding everything
- A search by phone, email and name over leads, enquiries, customer contacts, local references and portal people. Phone and email are compared as the duplicate check does.
- The super admin ticks which records are this person. The program never decides that.
- For each ticked record the page shows what is held and what can go, with the reason for what can't.

### FR-4 "See my data"
- A page to print or copy: their details as held, the contact made with them by date and kind, proposals sent, kinds and dates of papers held (never the file), the notice they agreed to, and who else holds the data: Supabase, Amazon, Vercel, and the aggregator if there is one.
- **Notes are left out until a super admin ticks each one,** because a note can name somebody else. The page says how many were left out.
- The app doesn't email it. It goes as a reply in the mailbox, from the address people wrote to.

### FR-5 "Correct it" and "withdraw consent"
- Correct: a link to the record. The old value stays in the audit log, as the PRD asks.
- Withdraw: ends portal access and marks the consent as withdrawn, both 18's. The page lists what the law makes us keep, for the reply.

### FR-6 Removing a person's details
| Record | What happens |
|---|---|
| Lost lead | Everything in "Removed" below goes |
| Open lead | It is first closed as lost, with a new lost reason, "Asked us to delete". Waiting approvals close, as they do today |
| Won lead | The contact's name, designation, phone numbers and email go. Notes, history and proposals stay for the 8 years, as background to the contract |
| Short-term enquiry | As a lost lead. An open one is closed first. One that became a lead goes with it |
| A client's contact who has left, never signed, and has no paper on file | Name, designation, phone numbers, email and note go |
| A client's contact who is still there | Can't go yet. The main contact moves to someone else first |
| A signatory, or anyone with an ID or address proof on file | Kept 3 years after the client leaves. The reply says so |
| Local reference contact | The same 3 years |
| Company details, agreements, deposits | Kept 8 years |

**Removed from a lead:** name, designation, company, client name, phone, WhatsApp, email, source detail, aggregator's reference, notes, availability note, why lost (the words), won note; every note in its history; the free words in its proposals and approvals; the address of a proposal email.
**Kept [F3]:** its LD- number, owner, location, service, seats, dates, stage, source, lost reason, budget, prices, and who did what and when. The name reads "Details removed".

- A preview counts what will go. The super admin types the reference, gives a reason and enters a fresh code. **It can't be undone.**
- Afterwards the lead can't be reopened, edited or logged on, and it no longer turns up in the duplicate check. If the person comes back they are new [F7].
- The audit log keeps who, what kind of change and when, and loses the same words.

### FR-7 Places outside Command Centre
A delete request can't be closed until each place is ticked by the person who looked, as "removed", "nothing there" or "kept, because": Gmail, WhatsApp and phone contacts, Google Drive, the old Converted Leads sheet, the Master sheet, Hub, the aggregator. Sending the person the answer is the last tick.

### FR-8 Closing
- The outcome is done, partly done, or refused, with what was kept and why, and the day the answer was sent.
- **The request itself holds a name and a phone number.** For a delete request they go when it is closed. For the others, one year after closing [F8]. The reference, kind, dates, who handled it and the outcome stay.

### FR-9 The action list
"Data request due" is on the list of every super admin from the day it arrives until it is closed, with its due date. It names the reference and the kind, never the person, on Home and in the daily email.

## Requirements: 21b
### FR-10 Holds
- A super admin can hold a lead, an enquiry or a customer: dispute, audit, tax case or other, with a reason. While it is held nothing about it is removed, by list or by request.
- When the matter ends its date is entered, and the record becomes due one year after that, or on its own date if that is later.
- A request to delete something held is answered with "partly done".

### FR-11 The monthly list
- **Due:** a lead that is lost, two years after the day it was last marked lost. A lead that was reopened and lost again counts from the second time.
- **Due:** a short-term enquiry, two years after it was closed. One nobody closed counts from its last change [F4].
- **With its lead:** a customer record closed because the win was undone (14), its people, and its papers with their files.
- On the first working day of a month with anything due, "Details due for removal" is on every super admin's list, with the count.
- The list shows reference, name, location and the day it became due. A super admin takes out what should stay, which puts a hold on it with a reason, and approves the rest in one go [F5] with a fresh code.
- What was approved is exactly what was on the screen. If the list has changed since, nothing is removed and it is shown again.
- Requests closed over a year ago lose their name and phone in the same run [F8].

### FR-12 After a restore
- A restored database brings removed people back. After each removal the super admins get an email with the **references only**, no name, and the page has "Copy the list" for when emails are off.
- The runbook gains a step after any restore: paste the references of the last 8 days into "Remove again". Supabase keeps 7 days of backups, so older ones can't come back.

## Technical choices (for the coordinator)
- **T1 Blank in place.** Rows are pointed to and counted, so they stay, with nothing personal left in them. No lawyer has confirmed that this meets the word "delete" in the policy.
- **T2 One map says what is personal.** A database function, `removal_map()`, lists table, column and the blank value. The removal, the preview, the audit log and the guard all read it, so they can't disagree.
- **T3 A test reads the database's own list of columns.** Every text, list and JSON column in `public` must be in the map or in the test's list of kept columns with a reason. A later feature that adds a column fails the test until someone decides.
- **T4 The guards check the change, not a flag.** Seven tables refuse changes by trigger (`audit_events`, `lead_activities`, `proposal_versions`, `approval_requests`, `email_outbox`, `documents`, and leads once removed). Each trigger lets one update through: the new row must be **exactly** the old row with the map's blanks, and the record must be in a removal approved in this same transaction. A flag alone could be set by any later function; this can't be used to write anything else.
- **T5 The order matters.** Blanking a lead makes the audit trigger write a new row that holds the old name. So the tables are blanked first and the audit log last, including the rows just written. A test looks for the made-up name in every column of every table afterwards.
- **T6 Free text goes whole.** Nothing searches inside a note. In the audit log the reason goes too, for these records only.
- **T7 In the audit log, rows are found by table and id,** which its index already serves, never by looking for a name.
- **T8 A removed lead is closed for good by one trigger on `leads`** and one on `lead_activities`, not by editing each lead function. Later functions are covered too.
- **T9 Emails:** a finished proposal email keeps its record; the address becomes `removed@removed.invalid`. The table refuses made-up addresses on purpose, so its check gains that one exact value, for finished emails only. A queued one is skipped first. If one is being sent at that moment, the removal is refused with "Try again in a minute".
- **T10 Files:** a paper gets the state `removed`, and 16's own delete job removes every version from both folders. The backup lets go 90 days later (G1), which the page says.
- **T11 `short_term_enquiries` gains `closed_on`,** set by trigger. Existing rows take their last change. `leads.closed_at` already holds the day a lead was lost, and reopening clears it.
- **T12 Lock order:** request, lead, customer, then the rest, as 14 does. At most 200 records in one run; the page offers the next 200.
- **T13 Portal sign-in:** if the person has no other customer, `admin` deletes the login. The record of what they agreed to stays, without the name.
- **T14 Locks:** schema and architecture for 21a, schema for 21b. The architecture rule changes from "append-only" to "append-only, except that an approved removal blanks named personal fields and records itself". The coordinator approved this on 2026-12-29.
- **T15 No table opens to browsers beyond reading.** Staff read requests through a view without the search results. No landlord and no client reads anything here.

## Data model
| Migration | Object | Holds |
|---|---|---|
| `…_data_requests.sql` (21a) | `data_requests` | reference, kind, arrived, due, how, who asked, contact, words, identity check (how, who, when), outcome, kept because, answered on, closed |
| | `data_request_records` | request, table, id: what was ticked |
| | `data_request_places` | request, place, result, words, who, when |
| | `removals` | run: request or monthly, who approved, when, how many. Written once |
| | `removal_records` | run, table, id, LD- reference, counts. **No personal data.** Kept for good |
| | `removal_map()`, `is_blanked(old, new)`, `removal_open(table, id)` | T2, T4 |
| | `email_outbox` | one more kind, `removal_record`, to super admins, under the approval email switch |
| `…_retention.sql` (21b) | `retention_holds` | record, why, reason, who, when, ended on |
| | `removals_due` (view) | FR-11, worked out live |
| | `short_term_enquiries.closed_on` | T11 |
| both | `action_items` (view) | re-made with the new rules |

Functions: `record_data_request`, `confirm_identity`, `find_person`, `tick_request_records`, `person_summary`, `preview_removal`, `remove_details`, `tick_place`, `close_data_request`, `remove_again`; then `hold_record`, `end_hold`, `approve_due_removals`.

## Acceptance criteria
21a
- **AC-1** (PRD AC-30) Each kind can be recorded and shows on every super admin's action list. Due dates: 15 January, 31 January, 29 February, a request typed three days late.
- **AC-2** Summary, removal and closing as done are refused before the identity check. "Couldn't confirm" closes with nothing removed.
- **AC-3** The search finds one person across all five places by phone, by WhatsApp number, by email in another case, and by name. Near miss: someone with the same first name is shown and not ticked.
- **AC-4** The summary holds each field of FR-4. Notes are out until ticked, and the number left out is right. No file, no other person's row.
- **AC-5** Removal: for each row of FR-6's table, what goes and what stays, field by field. Refused: staff, an old code, a wrong reference, a held record, a contact who is still there, a signatory.
- **AC-6** **After a removal, the made-up name, phone, email, company and every note word appear nowhere:** not in any column of any table, the audit log's three fields included.
- **AC-7** After it, who did what and when is the same as before in the audit log, row for row, and the figures on Home count the same.
- **AC-8** The audit log still refuses every other change: by the database owner directly, one more field, another value, another record, the same record in a later transaction, a delete, a truncate. The same for each table in T4.
- **AC-9** Every column is classified. Adding a text column to any table fails the test.
- **AC-10** A removed lead: reopen, edit, log a contact, win, propose, link are all refused with one sentence. It isn't found as a duplicate.
- **AC-11** Two people removing the same record, and a removal against a contact being logged at that moment: one wins, and nothing personal is left either way.
- **AC-12** Email being sent: refused and nothing changed. Queued: skipped. Finished: address blanked, record kept.
- **AC-13** A delete request can't be closed with a place not ticked. On closing, its own name and phone are gone.
- **AC-14** Remove again: the references blank the same records; an unknown one is named and changes nothing; running it twice changes nothing more.
- **AC-15** No name, phone, email or note in any refusal, action, email, event or log.

21b
- **AC-16** Due dates: two years less a day isn't listed, two years is. Reopened and lost again, won, open, already removed, held, a hold that ended 11 and 12 months ago.
- **AC-17** Enquiries: closed, changed after closing, never closed, turned into a lead.
- **AC-18** Undone win: the customer, its people and papers go with the lead; the files are gone from both folders. Won again since: nothing of it is listed.
- **AC-19** Approving: only what was shown; a changed list removes nothing; taking one out puts a hold on it; 200 in one run in under 10 seconds against 5,000 leads.
- **AC-20** The monthly action: first working day, none when nothing is due, gone after approval.

Both
- **AC-21** Access: each table, view and function for staff, super admin, landlord, client and signed out.
- **AC-22** Screens: every state, 390 px, keyboard, labels, no meaning by colour alone. The delete button says what it will do and that it can't be undone.
- **AC-23** Migrations run twice, with every earlier one run again before them.
- **AC-24** Browser journeys: STOP on a lead to a closed request; a client's contact who asks to see and then to delete; the monthly list with one taken out.

## Changes to existing tests (for the coordinator)
- **C1** Exact lists in `rls.sql`, `grants.sql`, `audit-log.sql` gain the new objects.
- **C2** The tests that say the audit log and the other tables refuse every change **stay as they are and must still pass.** AC-8 adds to them.
- **C3** Email kinds, action rules and `mail-wording.test.tsx` gain theirs.
- **C4** The list of lost reasons gains one.
- **C5** `documents.sql`: the list of states gains `removed`, reached only through a removal.

## If the answer is different
| | Then |
|---|---|
| F1 someone else decides | a check in each function; an hour |
| F2 a stricter check | one more line that must be ticked |
| F3 keep the company name | one line out of the map, and the policy's text must say so |
| F4 another period for enquiries | one number, and the policy's text |
| F5 one by one | the page loses "approve all" |
| F6 the old sheet isn't cleared | nothing here changes; it is done by hand |
| F7 remember who said STOP | a list of its own, kept against the person's wish. I advise against it |
| F8 another period for closed requests | one number |

## Not settled
- **F8, new for Sankar:** how long do we keep the name on a closed request? I recommend deleting it at once for a delete request, and after one year for the others, in case the person comes back to it.
- A request to delete within the first year, against rule 8(3)'s one-year minimum (intent, "For the spec" 7). A super admin decides each one; the lawyer's review in March 2027 settles it.
- Supabase keeps its own sign-in log with portal people's email addresses. Whether it can be cleared is checked when 21a is built; if not, the answer to the person says so.
