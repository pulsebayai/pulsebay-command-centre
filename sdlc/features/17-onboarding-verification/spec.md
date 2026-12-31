# Spec: Onboarding and verification (17)
Status: approved by the project coordinator, F1 to F3 answered by the owner · 2026-12-29 · Intent: ./intent.md
The owner allowed masked Aadhaar copies (F1), so FR-4a and AC-5a come from the version the coordinator approved for that answer.

## Requirements
### FR-1 The checklist
A card on the customer page, for each legal entity, worked out from its company type, its signatories and what the customer is taking.

| Item | Company, OPC | LLP | Partnership | Proprietorship | To be registered |
|---|---|---|---|---|---|
| Company details filled in | R | R | R | R | R (intended form, proposed name) |
| Incorporation certificate | R | R | – | – | after |
| Entity PAN | R | R | R | R (proprietor's) | after |
| Partnership deed | – | – | R | – | – |
| ID of each signatory | R | R | R | R | R (each promoter) |
| Signing authority | R (board resolution) | R (partners' resolution) | R (partners' letter) | – | – |
| Extra address proof | – | P | P | P | P (each promoter) |
| Local reference contact | – | – | – | P | P |
| GST, Udyam | O | O | O | O | after |

R required, O optional, P by the policy (FR-3), – not asked, "after" shows as "After registration" and never as missing.

- "Company details" means legal name and registered address; also the registration number for companies and LLPs, and the PAN for all but a proprietor. A proprietor's PAN is a paper only and is never typed.
- At least one signatory (or promoter) is needed, with an ID each.
- No company type yet: the card says "Set the company type first".

### FR-2 Item status
Worked out, never typed: **Pending** (nothing, or an upload that failed), **Uploaded** (being scanned or waiting for review), **Verified** (the newest decided version was accepted and hasn't expired), **Rejected** (with the reason), **Expired**, **Not applicable**, **After registration**.
- "Not applicable" needs a reason, a verifier or super admin, and a fresh code, because it counts towards verification. It can be undone while the customer has no number.
- A newer version waiting for review doesn't take away an accepted one.

### FR-3 The onboarding policy
Settings gets "Onboarding" for super admins: when the extra address proof and the local reference are asked for: **registration desk only** (default), **always**, or **never**. A change needs a reason and a fresh code, starts a new version, and applies to customers who have no number yet.
- "Taking a registration desk" is filled in from the accepted proposal and can be changed by staff with a reason.
- Staff can also ask one customer for either item, with a reason that is recorded.

### FR-4 People's papers
- New kinds: signatory's ID (passport, voter ID, driving licence or masked Aadhaar), address proof, proprietor's PAN, and partnership deed (a company paper). The first three belong to one contact, so they are listed under that person.
- Adding one asks: which person, which kind of ID, and a tick that the person gave it to us for this purpose. 18 adds the notice and the consent itself.
- **ID numbers are never typed.** The verifier records only what they checked: the name matches, and the expiry date for a passport or driving licence. A paper already expired can't be accepted.
- Opening, accepting, rejecting, the 60-second link and the access record are 16's, unchanged. Rejecting deletes the file at once.
- "It shows a full Aadhaar number" is a ready-made reason for rejecting any paper.

### FR-4a Masked Aadhaar
- Aadhaar is listed last, with "Any one of these will do" above the four kinds, so nobody is asked for it in particular.
- Adding one needs a second tick: "This copy is masked: only the last 4 digits show."
- Accepting one needs the verifier's own tick, "I checked that only the last 4 digits show", recorded with their name and the time.
- An unmasked copy is rejected. That deletes the file at once with every version, and it was never in the backup. Staff are told to ask for a masked copy or another ID, and to delete the email it came with.
- The number, or its last 4 digits, is never typed anywhere.

### FR-4b Undoing an acceptance (the coordinator, 2026-12-31)
- A KYC verifier or a super admin can remove an accepted document, of any kind, only when it shows a full Aadhaar number: a tick, a reason and a fresh code. No replacement is needed first. Every other accepted paper is kept.
- Every version of the file leaves the live storage at once. If Amazon doesn't answer, the job every 5 minutes carries on, and the files alert names it after 4 hours.
- The record stays, as rejected, with who, when and why. The audit log also keeps who had accepted it. The history says that an accepted document was removed, and names only the kind and version.
- The checklist asks for the paper again, unless another accepted version is there. A customer number already issued stays.
- **Limit:** the locked backup keeps its own copy for about 90 days after the removal. Nobody can delete it sooner, Pulsebay and Amazon included, and the app has no way to open it. The app puts a delete marker first, because S3 copies markers to the backup but not the removal of a version; without it the backup's copy would never leave.

### FR-5 Verifying
- "Verify and issue the number" appears for a verifier or super admin when every required item is Verified or Not applicable. It needs a fresh code.
- In one transaction: the number, who, when, the policy version and a copy of the item list as it stood. Numbers run PBC-00001, 00002 and so on across all locations, with no gaps, and are never reused.
- The number can't be taken back. 14 already refuses to undo a win that has one.

### FR-6 Verifying with exceptions
- Any staff member asks, listing each open required item with a reason, the person responsible and a due date (today or later, at most 90 days ahead).
- It goes to the Approvals page and by email, as every request does. Sankar or Raja approves or rejects with a reason and a fresh code. A super admin's own request may be decided by them (10).
- On approval the number is issued as in FR-5. If the checklist has changed so that something else is missing, approval is refused with "The checklist has changed", and staff ask again.
- An exception closes itself when its item becomes Verified or Not applicable. Past its due date it is overdue, and a super admin can give it a new date with a reason.
- A paper that has been uploaded but not yet reviewed can be an exception too.

### FR-7 Onboarding states
Shown on the customer page and as a filter on the list: **Not started**, **In progress**, **Under verification** (nothing more to send, something to review), **Needs correction**, **Ready to verify**, **Verified**, **Verified with exceptions** (while any is open). "Registration pending" shows beside the state for a company to be registered. 18 adds Invited and Submitted.

### FR-8 After the number
- A new entity, signatory or policy need puts its items on the checklist as "Still needed". The number stays.
- **A new signatory** shows "Not verified yet" until their ID and signing authority are verified. 1c offers only verified ones for an agreement.
- **A company that registers** keeps its customer and number: staff choose the real type, and the certificate, PAN and signing authority become needed.

### FR-9 Pondicherry GST
On each entity: not needed, to apply, applied (with the ARN), obtained (with a GSTIN that starts with 34). "To apply" and "applied" come up every 30 days; "Checked, still waiting" starts the next 30.

### FR-10 The action list
| Rule | When | Whose |
|---|---|---|
| Onboarding idle | started, no change for 5 days, no number | customer's owner |
| Papers to review | any waiting for review; due the next working day | every active KYC verifier; the super admins if there is none |
| Ready to verify | since that day | same |
| Exception due | its due date | the person named in it |
| Still needed | 30 days after it came up on a customer with a number | customer's owner |
| Paper expires | 30 days before | customer's owner |
| Pondicherry GST | every 30 days | customer's owner |
| Registration pending | every 30 days | customer's owner |

They show on Home, in the daily email and in "Overdue by owner", and open the customer page. The day counts are settings.

### FR-11 Access and records
- Staff see the checklist, statuses and reasons. Only verifiers and super admins open files or decide. Landlords, disabled users and half signed-in sessions get nothing.
- Local reference contacts (name, how they know the client, mobile) are personal data, seen by staff only.
- Every decision is in the audit log. Logs, emails and refusals name the kind of paper, never its content, number, file name or the person it belongs to.

## Data model (one migration, `<build date>000020_onboarding.sql`)
| Object | Holds |
|---|---|
| `onboarding_policies` | versions of FR-3: when each of the two items is asked for, who, when, reason. Never edited |
| `customer_verifications` | customer (primary key), who, when, policy version, item list as it stood, approval if with exceptions. Written once |
| `checklist_marks` | customer, entity, contact, item, mark (`not_applicable` or `asked_for`), reason, who, when, undone by and when |
| `kyc_exceptions` | customer, item, reason, responsible person, due date, approval. Date changes go to the audit log |
| `customer_references` | customer, name, relation, mobile |
| `customer_onboarding_facts` | registration desk or not, and the last "still waiting" checks |
| `documents` | gains contact, kind of ID, expiry date, what the verifier checked, given-by tick |
| `legal_entities` | gains Pondicherry GST status, ARN, GSTIN |
| `customer_contacts` | gains the role "promoter", for an entity to be registered |
| `customer_checklist` (view) | FR-1 and FR-2, one row per item |
| `customer_onboarding` (view) | FR-7, one row per customer |
| `action_items` (view) | re-made with FR-10's rules and customer columns |

Functions for browsers: `set_onboarding_policy`, `set_registration_desk`, `mark_checklist_item`, `undo_checklist_mark`, `save_customer_reference`, `verify_customer`, `request_kyc_exceptions`, `move_exception_date`, `set_pondy_gst`, `onboarding_checked`. `document_start` and `document_accept` get a second form with the new facts; the old forms stop working for people's kinds.

## Technical choices (for the coordinator)
- **T1 The checklist is a view, not stored rows.** The same reason as the action list (06a): nothing to fill or clear, and it can't disagree with the documents. The list as it stood is copied at verification, so later changes don't rewrite history.
- **T2 The number comes from the highest one plus one, under a lock,** not a sequence, which leaves gaps when a transaction fails. Customers are never deleted, so no number can come back.
- **T3 "Not applicable" is for verifiers,** where the PRD says staff. Otherwise any staff member could get round the super admins' approval of exceptions.
- **T4 Exceptions use `approval_requests`** with a new type `kyc_exception` and target `customer`. `approval_overview` keeps its columns; the page reads the customer's name separately. The two checks on that table are replaced by wider ones, and every old case stays refused.
- **T5 No encrypted field, so G3 isn't triggered.** No ID number is typed. The first such field is the bank account in 1d. 16's templates already carry the second key.
- **T6 `action_items` keeps every existing column and adds customer ones.** Lead rows are unchanged, proven by comparing old and new results over all test data. The wording exists on the page and in the mailer; both change together.
- **T7 People's papers get the storage area `identity`** in the database. In S3 the names stay random in the same two folders: an S3 name shouldn't say that a file is somebody's ID. PRD 10.3 asks for separate areas with their own policies; here the rule is enforced in the database, as only one key reads the bucket. Agreements (1c) get their own folder.
- **T8 Lock order:** customer, then approval request. A request about a customer never touches a lead, so it can't cross the existing order (lead, then request).
- **T9 No new address in the security header, no new edge function, no new kind of email.** The approval emails learn one more type.
- **T10 A fourth branch, stacked on 16's,** when building is allowed. Schema lock needed, architecture lock not.
- **T11 Who gets "papers to review":** one row per verifier. "Overdue by owner" then counts it for each of them; the wording says "waiting for any verifier".

## Acceptance criteria
- **AC-1** Every cell of FR-1's table, for each company type, with and without a registration desk. Near miss: an optional paper never blocks.
- **AC-2** Each status in FR-2 from real document states, including a newer version waiting beside an accepted one, and an accepted one that expires today and tomorrow.
- **AC-3** "Not applicable": refused for staff who aren't verifiers, without a reason, and with an old code; undone puts the item back; refused once there is a number.
- **AC-4** A policy change applies to customers without a number only; versions can't be edited; staff who aren't super admins are refused.
- **AC-5** People's papers: refused without a contact, for a contact who left, for a kind of ID not on the list, without the tick. An expired paper can't be accepted. A proprietor's PAN is accepted for a proprietorship only.
- **AC-5a** (PRD AC-05) A masked Aadhaar: refused without the first tick; can't be accepted without the verifier's; the check is on record with name and time; rejecting as unmasked removes every version, and the record that it came, was rejected and was deleted stays. Near miss: the ticks aren't asked for a passport.
- **AC-5b** Undoing an acceptance: refused for staff who aren't verifiers, with an old code, without the tick or a reason, and while the file is still being filed. Afterwards no version is in the live storage, whichever call to Amazon is lost, the backup has been told by one marker, the audit log has the reason, and nobody can open it. Near miss: no other accepted file can be brought back into the work.
- **AC-6** Verify: refused while one required item is open, for a non-verifier, with an old code, on a closed customer. Issues exactly one number.
- **AC-7** Two people verifying two customers at the same moment get two consecutive numbers; two verifying the same one get one number. A failed verification leaves no gap.
- **AC-8** Exceptions: every open required item must be listed; reason, active person and date needed; staff can't approve; approval issues the number; a changed checklist is refused and nothing is issued; a rejection issues nothing.
- **AC-9** An exception leaves the action list when its item is verified, and is overdue the day after its date.
- **AC-10** A new signatory after the number is "Not verified yet" and the number stays. A company to be registered gets a number with its promoters' papers, then keeps it when it registers.
- **AC-11** Pondicherry GST: each status and its needed field; a GSTIN from another state is refused; day 29 shows nothing, day 30 shows it, "still waiting" starts again.
- **AC-12** Every rule in FR-10 has a match and a near miss. A second read creates nothing. Every lead row is as before.
- **AC-13** Access as in FR-11, for every new table, view and function. A staff member who isn't a verifier can add an ID, sees its status, and can't open it (PRD AC-23).
- **AC-14** No refusal, email, event or audit label holds a person's name from a document, a file name, an ARN or a GSTIN.
- **AC-15** The screens: every state, empty, loading, error, 390 px, keyboard, labelled fields, no meaning by colour alone.
- **AC-16** The migration runs twice, with every earlier one run again before it.
- **AC-17** Browser journey: win a lead, fill in the details, add and accept each paper, verify, see the number; and a second one with an exception, approved.

## Changes to existing tests (for the coordinator)
No expectation is weakened.
- **C1** `rls.sql`, `grants.sql`, `audit-log.sql`, `customers.sql`: exact lists gain the new objects.
- **C2** `documents.sql`: "people's kinds are refused" becomes "refused without their person and tick". 16's spec said "until 17".
- **C3** `customers.sql`: "no function sets `customer_no`" becomes "only `verify_customer` and an approval do".
- **C4** Action list tests and `mail-wording.test.tsx` gain the new rules; existing rows stay as they are.
- **C5** `approvals.sql`: the exact list of types gains one.
- **C6** Fixtures: empty answers for the new views.

## Privacy
Identity papers are the most sensitive thing Pulsebay will hold. Test files are generated and marked "SPECIMEN, NOT A REAL DOCUMENT". **No real ID goes in before the file restore test is signed and 18's notice and consent are live;** 17 adds that line to `sdlc/releases/R1b/before-production.md`.

## Not settled
- Who the KYC verifiers are. A super admin names them in Team (built in 01) at go-live.
- The wording of a board resolution template. PRD 6.7 promises one; it comes with the agreement templates in 1c, unless the owner has one today.
