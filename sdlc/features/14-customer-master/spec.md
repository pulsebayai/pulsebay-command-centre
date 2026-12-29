# Spec: Customer master (14)
Status: approved by the project coordinator · 2026-12-29 · Intent: ./intent.md

## Requirements
### FR-1 Winning a lead
"Mark as won" asks, besides "What did they sign up for?":
- **New customer** or **existing customer**. An expansion lead already linked to a customer shows that customer and doesn't ask.
- For a new customer: customer name (filled from the lead's company, else the contact's name), main contact's name (from the lead), location or locations (from the accepted proposal, else the lead's preferred ones; at least one), and company type, which may stay "Not known yet".
- One database transaction marks the lead won, creates or links the customer and logs both. If any part fails, nothing changes.
- The main contact takes the lead's designation, mobile, WhatsApp and email. The lead's company goes in as the *trade* name. The legal name stays empty until someone enters it, because a lead's company name is often not the registered one.
- The customer's owner is the lead's owner.

### FR-2 Already a customer?
The check compares mobile and email with active contacts, and company with customer name, legal name and trade name, using the same rules as the lead check. Matches show the customer's name, owner and what matched.
- **Winning:** a match must be used, or ticked as "a different customer", before a new one is created. The database enforces it.
- **New lead form:** a match offers "It's for this customer", which turns the lead into an expansion for them.
- **Legal entity form:** the same PAN, GSTIN or registration number on another customer is a match too, with the same tick.

### FR-3 Expansion leads
- "Existing client wants more" picks a customer from a list. Someone not in Command Centre yet can still be typed in, until 20 has brought everyone across.
- The lead page links to the customer, and the customer page lists its leads. A typed-in expansion lead can be linked later.
- Changing a lead back to "New enquiry" removes the link, with a note in the lead's history. A won lead's link can't be changed this way.

### FR-4 Leads won during 1a
They have no customer. The Customers page shows "N won leads have no customer record yet" above the list. Each opens its lead, where "Create customer record" runs the same form.

### FR-5 Undoing a win
- Any staff member may do it, with a reason (Sankar, 2026-12-29).
- From the won lead: "This didn't go ahead", with a reason and a next follow-up date.
- The lead returns to In discussion. A customer this win created is closed, not deleted. A link this win made to an existing customer is removed; an expansion lead keeps its link.
- Refused when the customer it created has a PBC- number (`customer_has_number`) or another lead (`customer_has_other_leads`).
- **An accepted proposal stays accepted.** It records what the client agreed to that day, and accepted is final for a proposal (05). The lead's "Proposal accepted" strip shows again, because the lead is open. If the terms change, staff make a new proposal on the lead.
- **Winning the same lead again as a new customer reopens the closed record**, with everything already typed in. The form starts from that record's name, contact, company type and locations, not from the proposal's. If a proposal was accepted after the undo, its locations are used instead. What staff save replaces the record's locations.
- **The duplicate check of FR-2 runs then too**, because someone may have created the same customer from another lead in the meantime. The closed record itself never counts as a match. Staff use the match, or tick "a different customer" to reopen the closed one. If they use the match, the closed record stays closed.

### FR-6 Customers page
- "Customers" in the menu, for staff and super admins.
- Views: Mine, All, Closed. Each row: name, legal name if different, number or "Provisional", locations, main contact, owner.
- Search by name, legal name, trade name, contact name, mobile, email or PBC- number. Works on a phone (NFR-09).
- Empty, loading and error states.

### FR-7 Customer page
- **Header:** name, state, number or "Provisional: the number is issued when their documents are verified", owner, locations. Name, owner and locations can be changed. At least one location stays.
- **Legal entities:** one is the main one. Fields: company type, legal name, trade name, registration number (CIN, LLPIN or firm's number), PAN, GSTIN, Udyam number, registered and billing address ("same as registered"). More can be added, and another made the main one.
- **To be registered:** asks for the intended form and proposed name. Registration number, PAN and GSTIN read "After registration", never "missing" (PRD 6.5). Choosing a real type later keeps the same customer and its history.
- **Formats are checked:** PAN, GSTIN (and that it contains the PAN, when both are given), CIN, LLPIN, Udyam. Nothing is looked up online.
- **Proprietorship:** the PAN field isn't offered yet. It is a person's own number, so 17 asks for it with the documents.
- Changing a legal name, registration number, PAN or GSTIN that already has a value needs a reason.
- **Leads:** the customer's leads with stage and date.
- **History:** created, linked, closed, reopened, contact left, signatory added.

### FR-8 Contacts
- Name (required), designation, mobile, WhatsApp, email, and one or more roles: Main contact (SPOC), Communications, Finance, HR, Authorised signatory. One person holding several roles replaces "same as SPOC", so nothing is typed twice. A signatory belongs to one of the legal entities.
- An open customer always has exactly one active main contact. Giving the role to someone else moves it.
- **"Left the company"** takes a date, today or earlier. If they were the main contact, a new one is chosen in the same step. They stay visible under "Left" and aren't offered for new roles. A mistake can be put right with "Still works there".

### FR-9 Access and records
- Staff and super admins read and write. Landlords, disabled users and sessions before the second step get nothing. Browsers write only through functions.
- Every change is in the audit log with before and after.
- Nothing is deleted. A PBC- number, once set, can't be changed or cleared, and no function in this feature sets one.

## Data model (one migration, `<build date>000017_customers.sql`)
| Object | Holds |
|---|---|
| `customers` | `customer_no` (null; `PBC-` and five or more digits; unique; write-once), `name`, `owner_id`, `source_lead_id`, `closed_at`, `closed_by`, `closed_reason`, created and updated |
| `customer_locations` | customer, location |
| `legal_entities` | customer, `is_main` (one per customer), `company_type` (null = not known yet), names, `intended_form`, `registration_no`, `pan`, `gstin`, `udyam`, addresses |
| `customer_contacts` | customer, `entity_id` (signatories), names and numbers, `roles text[]`, `left_on`, `left_note` |
| `lead_customers` | lead (primary key, so at most one customer), customer, `how` (`won_new`, `won_existing`, `expansion`), who and when |
| `customer_overview` | the list: main entity, main contact, locations, searchable contact text, and the state worked out: `closed`, `provisional` or `customer` |

Functions for browsers: `win_lead`, `create_customer_for_won_lead`, `undo_won_lead`, `link_lead_customer`, `find_duplicate_customers`, `save_customer`, `set_customer_owner`, `save_legal_entity`, `set_main_entity`, `save_customer_contact`, `contact_left`, `contact_still_here`.

## Technical choices (for the coordinator)
- **T1 A link table, not `leads.customer_id`.** A new column on `leads` shifts `lead_overview` and breaks migration 4's second run (architecture.md, known debt).
- **T2 `win_lead` is new and `mark_lead_won` stays as it is.** Existing database tests keep calling the old one, and a browser tab left open during a release keeps working. The app stops using it. A win through it simply shows up under FR-4.
- **T3 `create_lead` and `update_lead` are replaced**, same signatures. The only additions: they read `customer_id` from the payload, and creating a lead also refuses an unticked customer match. A payload without `customer_id` behaves as today, except for that refusal.
- **T4 State is worked out in the view.** `customer_overview` is dropped and re-made, so 17 and 1c can add Onboarding and Active in their own migrations.
- **T5 Company tax numbers are stored as plain text**, readable by staff only, like the billing firms' numbers today. The design encrypts bank accounts and people's ID numbers; none is stored here, so G3 (the second key) isn't triggered.
- **T6 Lock order:** lead, then customer, then its entities or contacts. It extends the existing order (lead, then request) and can't deadlock with it.
- **T7 `service_role` gets nothing**, and the browser roles get select only.
- **T8 No email, no scheduled job, no new outside address.** The security header and mailer don't change.

## Acceptance criteria
- **AC-1** Winning as a new customer creates one customer, one main entity, one main contact, its locations and one link, and logs `LEAD_WON` and `CUSTOMER_CREATED`. A failure in any part leaves the lead open and nothing created.
- **AC-2** Winning an expansion lead adds no customer. The lead shows on the existing customer's page (PRD AC-02).
- **AC-3** Creating a customer who matches on mobile, email, company or tax number is refused until ticked. Near misses that must not match: a different mobile, a contact who has left, a closed customer.
- **AC-4** Two people winning the same lead at once produce one customer; the second is told that the lead is already won.
- **AC-5** Undo: the lead is In discussion with a follow-up date, the customer is closed with the reason; both refusals leave everything unchanged. The accepted proposal stays accepted with nothing on it changed. Winning again reopens the same record with its saved locations, or with those of a proposal accepted after the undo. If another lead created the same customer in the meantime, reopening is refused until ticked; using the match links to it and leaves the first record closed.
- **AC-6** A lead won before this feature shows under FR-4 and gets a customer through the same form.
- **AC-7** An open customer can't end up without a main contact or with two, by any function, nor without a main entity or a location.
- **AC-8** A contact who left isn't offered as signatory or main contact; a date in the future is refused; "Still works there" restores them.
- **AC-9** Each number format: a valid value, a wrong length, wrong letters, and a GSTIN that contains another PAN. "To be registered" accepts none of the three numbers. A proprietor's PAN is refused.
- **AC-10** Changing a filled-in legal name, registration number, PAN or GSTIN without a reason is refused; the audit log holds before, after and reason.
- **AC-11** A landlord, a disabled user, a session before the second step and a signed-out visitor read no row and can run no function. Direct inserts, updates and deletes are refused for staff too.
- **AC-12** `customer_no` can't be changed or cleared once set, and none of the new functions sets it.
- **AC-13** A lead payload without `customer_id` behaves as before. Changing a lead to "New enquiry" removes the link; a won lead's link stays.
- **AC-14** List and page: empty, loading, error; search by each field; 390 px with no sideways scroll; reachable by keyboard, with labelled fields.
- **AC-15** The migration runs twice without error, with every earlier migration run again before it.

## Changes to existing tests (for the coordinator)
No expectation is weakened.
- **C1** `outcomes.test.tsx` and `ProposalsCard.test.tsx`: the call after "Mark won" is `win_lead`, with the customer's details, instead of `mark_lead_won`.
- **C2** `tests/rls.sql`: the exact policy list and the who-sees-what matrix gain five tables and one view.
- **C3** Fixtures (`signed-in.tsx`, `postgrest.ts`): empty answers for the new tables.
- **C4** Any exact list of menu items gains "Customers".
- **C5** `tests/run.sh` runs the new files. Counts only go up.

## Privacy
Contacts are personal data, as leads are: seen by staff only, never in logs or refusal messages, blanked by 21. A closed provisional customer will follow the lost-lead rule (2 years). Test data is made up: `@example.test` addresses, and tax numbers that follow the format but use obviously invented letters.
