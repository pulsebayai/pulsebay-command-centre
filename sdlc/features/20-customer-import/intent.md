# Intent: Customer import (20)
Status: approved by the project coordinator, subject to the owner's answers to F1 to F8 · 2026-12-29 · Release 1b · Depends on 14 and 17. Works without 19 (see below)

## Problem
Pulsebay's existing customers live in the Master Companies sheet: 276 rows when the PRD was written in November 2026, and an inbox audit found about 24 White Town clients missing from it. Until they are in Command Centre there are two customer lists, "is this already a customer?" has no reliable answer, and nobody can say which customers have papers missing.

The sheet can't simply be copied. One company can fill several rows, dates lack a year, statuses are typed and sometimes wrong, and "KYC: Yes" says nothing about which paper.

## Outcome
- Each current customer is in Command Centre once, with legal entity, contacts, locations, an owner and a PBC- number.
- Every row of the sheet is accounted for: brought in, joined to another row, or left out with a reason. The totals match for each location.
- Papers nobody has seen in Command Centre are listed as missing. **Nothing is marked Verified because the sheet says so.**
- Sankar and Raja sign the result, and the customer part of the sheet is closed.

## How it would work
1. A super admin downloads the sheet as a file and picks it in Command Centre. **Checking saves nothing** and shows every row: ready, looks like another row, looks like a customer we have, or can't be read and why.
2. People settle the doubtful ones: same customer, different customer, or leave out. Similar names are never joined by the program.
3. The ready ones are brought in, location by location. Each keeps the number of its row in the sheet.
4. White Town's missing clients are typed in one by one from evidence, after the owners have looked at each.
5. A page shows the totals beside the sheet's, for the sign-off.

The file check comes from 07's approved design, which was never built. **The real file is used only in production, by Sankar or Raja.** Development, dev and staging use a made-up file with the same headings and the same kinds of mistakes.

## The Master sheet after 1b: a proposal
1b is accepted when "the sheet is read-only" (PRD 14.3). But subscriptions, deposits and agreements come to Command Centre in 1c, and invoices in 1d. If the whole sheet closes at 1b, billing has nowhere to live. So I propose closing it in three steps:

| When | Closes in the sheet | Still used in the sheet |
|---|---|---|
| 1b, after the sign-off | Company names, contacts, tax numbers, KYC columns. They are changed in Command Centre only | Services, seats, prices, dates, deposits, agreements, the invoice grid |
| 1c | Services, prices, dates, deposits, agreements | The invoice grid |
| 1d | The invoice grid. The sheet is read-only for good | Nothing |

A new column with the PBC- number ties each row to its customer, so 1c and 1d can bring in the rest without matching names again. New customers get their billing row in the sheet as today, with their number, and nothing else about them is typed there.

This departs from the PRD's acceptance line for 1b, so it needs the owner's yes (F1).

## Functional questions for Sankar
| # | Question | Recommended |
|---|---|---|
| F1 | Close the sheet in three steps, as above? | Yes |
| F2 | Which customers come in? | Everyone with a running contract or on notice, and those who left but still have a deposit or a bill open. The rest stay in the closed sheet until their papers' time is up |
| F3 | What happens about missing papers? Listing each one would put perhaps a thousand items on the action list on the first day | One line for each customer, "Papers to collect", spread over time: first registration desks, then by renewal date. An owner decides when each location starts |
| F4 | Do existing clients get the portal and the privacy notice? | Yes, in waves by location, when their papers are collected. From 13 May 2027 people whose data we already hold must be sent a notice, so all of them by then |
| F5 | What about the papers now in Drive and inboxes? | Not moved in bulk. Staff add a customer's papers when that customer's turn comes, a verifier checks them, and then the old copies are deleted. Unmasked Aadhaar copies are never added, and are deleted when found |
| F6 | Who looks after each imported customer? | One staff member for each location, changed for single customers as needed |
| F7 | In what order are numbers given? | By location and start date, oldest first, so that long-standing clients have low numbers. New customers verified before the import keep theirs |
| F8 | How long is the uploaded file's content kept? | Until 90 days after the sign-off, then deleted. The row number stays |

## Facts needed, without any customer's details
- The sheet's column headings, and which ones people still fill in.
- Which rows are old: how the sheet shows that a customer left.
- About how many rows there are today.
- Who knows the White Town clients.

## What the PRD fixes
12.1 and 12.2 (steps and known problems), 6.5 (numbers after duplicate review), 6.6 (missing papers as exceptions, nothing Verified without evidence), 14.3.

## Not included, and where it comes
| Left out | Comes in |
|---|---|
| Subscriptions, prices, deposits, agreements, renewal dates | 1c, by PBC- number |
| Invoice periods and invoice numbers | 1d |
| Matching Hub's companies | 19. It can run before or after: it matches customers by name and location once they are here |
| Repeated or automatic imports, Google Sheets connection | not planned |

## For the spec
1. **A number without verification.** 17 gives numbers only through verification or approved exceptions. The import is the one other way the PRD allows. It needs its own state, "Imported, papers to collect", so that nobody mistakes an imported customer for a verified one.
2. **Agreements in 1c.** An imported customer with no checked papers shouldn't get a new final agreement without an approved exception.
3. **Joining rows** must be possible to undo until the sign-off. A number that was given is never used again, even if its customer turns out to be a copy.
4. **A proprietor's PAN or a person's ID number in the sheet** is not brought in (17: ID numbers are never typed). The check points to those columns.
5. **Speed:** 276 rows checked in one go, in under 10 seconds.
6. **It can't be rehearsed with real data,** so the made-up file must contain every known problem of PRD 12.2.

## Measures
- Rows brought in, joined or left out = rows in the file: always.
- Customers in Command Centre without an owner or a location: 0.
- Customers with papers still to collect: shown for each location, falling each month.

## Rough size
About 2 weeks to build. The people's part is larger: settling doubtful rows, and then collecting papers over months.
