# Spec: Customer import (20)
Status: approved by the project coordinator, subject to the owner's answers to F1 to F8 · 2026-12-29 · Intent: ./intent.md
**Every line marked [F1] to [F8] rests on a recommended answer that Sankar hasn't given yet. Lines marked [H] rest on the sheet's headings, which nobody has sent yet.** "If the answer is different" at the end says what changes.

## The path of a row
| Step | Who | Result |
|---|---|---|
| 1. Check the file | super admin | nothing saved, a list of what is wrong with the file |
| 2. Start the import | super admin | the rows are saved for review, still no customers |
| 3. Settle | staff | each row: comes in, belongs to another row, is a customer we have, or is left out |
| 4. Bring in | super admin | customers, one location at a time |
| 5. Check the location | super admin | totals match, then the numbers are given |
| 6. Sign off | Sankar and Raja | the import closes for good |

## Requirements
### FR-1 The file and its columns [H]
- A CSV file, up to 500 rows and 2 MB, downloaded from the sheet. The browser reads it. Commas in quotes, line breaks in a cell, empty rows and a byte-order mark are handled, as 07's design has it.
- **"Match the columns":** the page lists the file's headings, each with a choice of what it means. Known headings are filled in, and the super admin corrects the rest. So a heading we didn't expect needs a click, not a change to the app. The choice is saved with the import.
- What a column can mean: location, company, legal name, company type, registration number, PAN, GSTIN, Udyam, registered address, contact name, designation, mobile, WhatsApp, email, a second contact's four, service, start date, end date, status, deposit, KYC, notes, **or "Don't bring this in"**, which is where unknown headings start.
- Needed: location and company. Everything else may be missing.
- **What is not brought in never leaves the browser.** A cell that looks like a full Aadhaar number is emptied there, whatever its column, and the page says in which row. So is the PAN of a proprietor, which 17 takes only as a paper.

### FR-2 Checking
Each row gets one state, with reasons in plain words:
- **Ready;**
- **Look at this:** it resembles another row or a customer we have; status and dates disagree ("Active", but the end date has passed); or it is on the leave-out side of FR-3;
- **Something can't be read:** a date without a year, an unknown location, a GSTIN with a wrong digit. **Nothing is guessed.** The value is shown as it stands in the sheet, and someone types the right one or presses "Leave it empty".

An empty or unreadable optional value never stops a row. A location that can't be read does.
₹1 deposits and "KYC: Yes" are shown as the sheet has them and mean nothing here.

While an import is open, a newer download can be checked against it. That lists rows that were added, changed or are gone, and saves nothing; staff settle those by hand. On dev and staging the page's heading says "Made-up data only".

### FR-3 Who comes in [F2]
- Suggested **in:** running, on notice, or left with a deposit or bill still open.
- Suggested **out:** left, with nothing open. It stays in the closed sheet.
- The suggestion comes from the dates. Where the typed status says something else, a person decides, and the row keeps the reason.

### FR-4 Settling
- Any staff member can settle a row. Two people can work at once; the second to save the same row is told.
- Choices: **Same customer as row 41**, **Is PBC-00012** (a customer already here), **A customer of its own**, **Leave out** with a reason.
- Similar rows stand side by side with what they share: number, phone, email or name. **The program joins nothing.** Rows with the same registration number or GSTIN can be confirmed together, after they are listed.
- Joined rows make one customer at several locations. Where they disagree, one value is picked for each field. Different legal names with different numbers become two legal entities of one customer.
- A choice can be undone until the row's location is checked.

### FR-5 Bringing in
- For one location: a super admin sees how many customers will be made and how many rows wait, gives a fresh code and presses "Bring in". All of it is saved or nothing.
- A customer gets a name, a main legal entity, contacts, locations and an owner: the staff member chosen for that location [F6].
- 14's checks hold for every value. No contact, or none with a phone or email, comes in all the same and shows "Main contact missing".
- The customer page says **"Imported on 12 February 2027, from rows 41 and 97"**.
- A row that a customer won after go-live is joined to that customer, and only empty fields are filled.

### FR-6 White Town and others missing from the sheet
- "Add an existing customer" in the import: the same fields typed by a super admin, and **"How do we know?"** in words. It becomes a row with no file line, and takes the same path.
- PRD 12.1 asks for the owners' review first: the entry is made by one super admin and confirmed by the other.

### FR-7 Totals and numbers
- For each location: rows in the file = brought in + joined + left out, and none open. Beside it, the number of customers a super admin counted in the sheet, typed in. A difference needs an explanation in words.
- "This location is right" gives the numbers, with a fresh code: PBC-00013 onwards, by start date, oldest first; those without a start date last, by name [F7]. The order is shown first.
- The locations' order is chosen by the super admin. A customer at several locations gets one number, at the first of them.
- **Numbers are given here and not earlier,** so a copy found while checking costs no number. A copy found later is closed as "Copy of PBC-00020", and its number is never used again.

### FR-8 "Imported" is not "Verified"
- An imported customer shows **Imported, papers to collect**, with the count of what is missing from 17's checklist. It is never shown as Verified, and the KYC column of the sheet changes nothing.
- When everything required is there, a verifier verifies as in 17. The customer keeps the number.
- 1c refuses a new final agreement for one that isn't verified, unless an exception is approved. 20 provides the state it reads.

### FR-9 Collecting papers, spread over time [F3]
- A super admin starts a location, with a day. Until then an imported customer puts nothing about papers on anyone's list.
- Then one line for each customer, "Papers to collect", 5 a week for each owner (a setting): registration desks first, then by end date, the nearest first. It closes when nothing required is missing.
- 17's own reminders, "Still needed" and "Onboarding idle", stay quiet for an imported customer until it is verified, so nobody gets two lines for one thing.
- **No email or portal invite goes to a client by itself** [F4]. Staff invite from the customer page when the turn comes. The page shows how many people have not had the notice; all must by 13 May 2027.
- Papers from Drive and inboxes are added one customer at a time through 17, and the old copy is then deleted by hand [F5]. The line reminds of it.

### FR-10 Sign-off
- When every location is right, Sankar and Raja each sign, with a fresh code. After the second, nothing in the import can change.
- "Copy numbers for the sheet" gives the row number and the PBC- number, and no name, for a new column in the sheet. It is recorded as an export.
- The page then shows the next step for the sheet, as a sentence set in one place [F1]: *"Company names, contacts, tax numbers and KYC are now changed only here. Protect those columns. Services, prices, dates, deposits, agreements and invoices stay in the sheet until 1c and 1d."* **The app has no hold on the sheet;** protecting columns is done by hand.
- The rows' content is deleted 90 days after the second signature [F8]. The row number, its result and the customer it belongs to stay.

### FR-11 Access
Staff see and settle. Only super admins check a file, start, bring in, give numbers, start a location and sign. Landlords and clients see nothing of it. One import can be open at a time.

## Technical choices (for the coordinator)
- **T1 The check and the import use the same database function,** as in 07. What the check shows is what is brought in.
- **T2 The columns' meanings are one list in one file,** with the headings that are known for each. When the headings arrive, that file is the only change [H].
- **T3 Rows are kept as cells by meaning,** not by heading, so a second download with other headings fits. Corrected values stand beside the originals.
- **T4 Customers are made by 14's own checks.** Its functions are split so that a win and the import share them, as 18 does for the portal. 14's tests stay unedited.
- **T5 Numbers come through 17's function,** split so that its lock and "highest plus one" are the only way a number is made. A new record, `imported_customers`, says that this number came without verification; `customer_verifications` is written only when a verifier verifies.
- **T6 A second verification must not give a second number.** 17's `verify_customer` keeps an existing one.
- **T7 At most 100 customers at a time,** because Supabase stops a browser's request after 8 seconds by default. The limit is read again when this is built. A larger location is brought in in parts.
- **T8 Comparing rows** uses 14's rules for phone, email and company name, on indexed columns, so 500 rows are compared within the file and against all customers in one go.
- **T9 A customer taken back before its location is checked is closed,** not deleted, because customer records are kept (14). The row can then make another one.
- **T10 21's map covers the two row tables.** Whichever of 20 and 21 is built second adds them.
- **T11 No new edge function, email kind or address in the security header.** Schema lock needed, architecture lock not.
- **T12 The tests' file is made up** and holds every problem in PRD 12.2 once, and is never derived from the real sheet.

## Data model (one migration, `…_customer_import.sql`)
| Object | Holds |
|---|---|
| `customer_imports` | who, when, the file's fingerprint, column choices, state, two signatures |
| `customer_import_rows` | import, row number or "typed in", cells, corrected cells, state, reasons, decision (what, who, when, why), row or customer it belongs to, how we know |
| `customer_import_locations` | import, location, owner, order, counted in the sheet, explanation, right since and by, papers start on |
| `imported_customers` | customer, import, main row, start and end dates **as the sheet has them**, number given when |
| `customer_import_totals` (view) | FR-7 |
| `customer_onboarding` (17's view) | gains "Imported, papers to collect" |
| `action_items` (view) | re-made with one more rule and 17's two quietened |

Functions: `check_import`, `start_import`, `settle_row`, `correct_row`, `add_known_customer`, `confirm_known_customer`, `bring_in`, `take_back`, `location_is_right`, `start_collecting`, `sign_import`, `import_numbers`; a nightly job empties cells after 90 days.

The sheet's start and end dates are used only for the order of numbers and of papers. **1c doesn't take them as contract dates without a look at the contract.**

## Acceptance criteria
- **AC-1** Reading: each oddity in FR-1; not CSV, no headings, 501 rows, two columns with one meaning. Nothing is sent before "Start".
- **AC-2** Columns: known headings filled in; an unknown one starts as "Don't bring this in"; its cells aren't in what the browser sends. The same for a full Aadhaar number and a proprietor's PAN.
- **AC-3** Each problem of PRD 12.2 gets its state and its words: passed end date with "Active", "15-Jan", ₹1 deposit, KYC "Yes", several services in one row, blank and NA.
- **AC-4** Dates: 05/06/2026 is 5 June (India's order), two-digit years, text months, Excel's day numbers; without a year is never filled in.
- **AC-5** Who comes in, each case of FR-3, with today, yesterday and tomorrow as the end date.
- **AC-6** Similar rows by each of the five signs; near misses for each; nothing is joined without a person; the same person saving late is told.
- **AC-7** Joining: two locations make one customer; two legal names with two numbers make two entities; undo before the location is checked, refused after.
- **AC-8** A customer already here is offered, filled only where empty, and never copied. The lead form then finds imported customers as duplicates.
- **AC-9** Bring in: all or nothing with one bad row; pressed twice, or by two people at once, makes one set; every value passes 14's checks; no contact still comes in.
- **AC-10** White Town: refused without "how do we know", and until the other super admin confirms.
- **AC-11** (PRD 12.1) Totals: every row counted once, for each location. A difference without words is refused. An open row refuses the location.
- **AC-12** Numbers: in the order shown, no gap, none twice, a number that 17 gives at the same moment included. A copy's number isn't used again.
- **AC-13** (PRD 6.6) **No path in the import writes "Verified".** An imported customer that is verified later keeps its number.
- **AC-14** Papers: nothing before the location starts; 5 a week in the right order; one line for each customer; gone when complete; 17's two rules quiet, and unchanged for customers who weren't imported.
- **AC-15** No email is queued by any step.
- **AC-16** Sign-off: both, each once, a fresh code, not the same person twice; then every change is refused.
- **AC-17** The numbers' copy holds no name; it is on record. Cells are empty on day 90, not on day 89, and the results stay.
- **AC-18** Access as in FR-11 for each table, view and function.
- **AC-19** 500 rows checked in under 10 seconds and 100 customers brought in within the request limit, against 2,000 leads and 300 customers.
- **AC-20** Screens: every state, keyboard, labels, no meaning by colour alone. Settling works at 390 px; checking a file is for a computer, and says so on a phone.
- **AC-21** No refusal, event, action or log holds a name, number, phone or cell of the file.
- **AC-21a** A newer download: added, changed and missing rows are listed, also when rows moved, and nothing is saved. "Made-up data only" shows on dev and staging and not in production.
- **AC-22** The migration runs twice, with every earlier one run again before it.
- **AC-23** Browser journey with the made-up file: match, check, settle one of each kind, bring in two locations, numbers, sign by two people, collect.

## Changes to existing tests (for the coordinator)
- **C1** Exact lists in `rls.sql`, `grants.sql`, `audit-log.sql`, `customers.sql` gain the new objects.
- **C2** 17's "only `verify_customer` and an approval give a number" gains `location_is_right`.
- **C3** 17's tests for "Still needed" and "Onboarding idle" stay unedited; new ones cover imported customers.
- **C4** Action rules and `mail-wording.test.tsx` gain "Papers to collect".

## If the answer is different
| | Then |
|---|---|
| F1 another way to close the sheet | the sentence in FR-10. If everything must close at 1b, 20 waits for 1c and 1d |
| F2 others come in too | the suggestion changes, not the path. Those who left long ago need 21's 8-year rule soon after |
| F3 all papers at once | the setting is raised; no code |
| F4 invites go out by themselves | a job and a limit, about 2 days, and the notice's text must be approved first |
| F5 papers moved in bulk | a feature of its own; I advise against it, because nobody would have looked at them |
| F6 one owner for all, or by row | the location's owner, or one more column |
| F7 another order | one line, before the first numbers are given. **It can't be changed afterwards** |
| F8 another period | one number |
| [H] headings are other than expected | the list in T2 |
| [H] one tab for each location | "Match the columns" gains "All rows are for this location"; half a day |

## Needed from the owner, when 20 is ready
The answers above · the sheet's headings and a rough count of rows, with no customer details · who owns each location's customers · who knows the White Town clients · an afternoon for Sankar and Raja to sign.

## Not settled
- Hub's companies are matched in 19. If 19 comes later, it matches against imported customers; nothing here waits for it.
- Whether people whose details are in the sheet today need the notice before the import or only by 13 May 2027. My reading is the second; no lawyer has confirmed it.
