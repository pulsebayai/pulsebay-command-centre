# Intent: Customer master (14)
Status: approved by the project coordinator · 2026-12-29 · Release 1b · Branch: `claude/project-thread-zvgzkl`

## Problem
When a lead is won, Command Centre keeps only a sentence saying what they signed up for. Who the customer is, their legal name, tax numbers and contacts still live in the Master Companies sheet. An existing client who wants more seats is typed in as free text, so nothing ties the new request to them. Everything else in 1b (documents, the client portal, the Hub link, the import) needs a customer record to attach to.

## Outcome
- Winning a lead creates the customer in the same step, or links the lead to a customer we already have. Nothing is retyped.
- Each customer has one page: legal entities, contacts, locations, owner and the leads that led to it.
- A request from an existing customer is an expansion lead on that customer, never a second customer (PRD AC-02).
- Staff are warned before they create a customer who is already there.
- A contact who has left is marked so, with the date, and is no longer offered for anything new.

## Who it is for
Pulsebay staff and the two super admins. Landlords see no customers in this feature; their view comes in 1d.

## What the PRD fixes
6.5 (customer master), 5 (stages 3 and 8), 7.1 (Won), 7.4 (account state), 8 (CustomerAccount, LegalEntity, Contact), AC-02, and the contact part of AC-29.
- A customer is **provisional** until its number (PBC-00001) is issued. The number comes only with verification (17) or the reviewed import (20). This feature makes room for it and issues none.
- A customer comes only from a won lead or the reviewed import. There is no "add customer" button.

## Measures
- M1 (every open lead has an owner and a date) must not drop: undoing a win sets a new follow-up date.
- 1b's own acceptance, "Command Centre is the only customer master", starts here and is met with 20.

## Not included, and where it comes
| Left out | Comes in |
|---|---|
| Issuing PBC- numbers, checklists, documents, ID numbers of people, Pondicherry GST status and its reminders, checking a new signatory's ID | 17 |
| Portal invites and removing a departed contact's portal access (AC-29's other half) | 18 |
| Sending anything to Hub | 19 |
| Existing customers from the sheet; merging duplicates | 20 |
| Deleting or blanking personal data | 21 |
| Subscriptions, the Active and Notice states, "Archived" | 1c, 1d |

## Functional decision for Sankar
Who may undo a win made by mistake, or a client who backs out before starting: any staff member with a reason (recommended), or super admins only. Asked on a decision card on 2026-12-29. The documents assume the recommendation; the other answer changes one permission check and one button.
