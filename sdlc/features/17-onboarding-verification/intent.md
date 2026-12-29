# Intent: Onboarding and verification (17)
Status: approved by the project coordinator, subject to the owner's answers to F1 to F3 · 2026-12-29 · Release 1b · Branch: `claude/17-onboarding-verification`

## Problem
The Master sheet says "KYC: Yes" or "No" for each customer. It doesn't say which paper is missing, who checked it, or what was let through and until when. Customers have no number of their own. After 14 and 16, Command Centre has the customer and a safe place for files, but nothing says which files are needed or when a customer is ready for an agreement.

## Outcome
- Each customer has a checklist that follows from their company type and what they are taking. Nobody ticks it by hand: it reads the documents.
- A named KYC verifier or a super admin checks each paper. When everything required is there, they verify the customer and the number PBC-00001 is issued.
- A customer who is short of something goes ahead only if a super admin approves the named gaps, each with a reason, a person and a due date. Each gap stays on the action list until it is closed.
- Pondicherry GST, papers that expire and companies still being registered bring themselves up when it is time.

## What the PRD fixes
4.1 (KYC verifiers), 4.3 (exceptions), 6.5 (number, to be registered, new signatory), 6.6 and 6.7 (checklist, policy, statuses), 7.2 (states), 7.5 (timed rules), 10.2 (identity papers), the acceptance tests AC-05, AC-06 and AC-23 for people's papers.

## Not included, and where it comes
| Left out | Comes in |
|---|---|
| Invites, clients' own uploads, privacy notice and consent, "Invited" and "Submitted", the "onboarding submitted" email | 18 |
| Numbers for customers from the sheet, with missing papers listed as exceptions | 20, with this feature's functions |
| Deleting identity papers when their time is up | 21 |
| Bank details and cancelled cheque | 1d, when a refund is due |
| Agreements, and the papers Pulsebay gives a registration-desk client | 1c |
| Beneficial owners | parked with L1; the checklist can take another line later |

## Functional decisions, for Sankar in one card
| # | Question | Recommended |
|---|---|---|
| F1 | Which ID may a signatory give? The PRD says masked Aadhaar, passport or voter ID | Passport, voter ID or driving licence. No Aadhaar |
| F2 | Is a partnership deed asked for? The PRD leaves it out | Yes, required for a partnership firm |
| F3 | May the person who added a paper also verify it? The PRD doesn't say | Yes, and the record names both |

**Why F1.** The research for the lawyer (L7, 24 December 2026) found masked copies probably lawful if they are optional and the person agrees, but no rule that says so plainly, and called the position unclear. A second look on 29 December found nothing firmer. No lawyer has confirmed it, and the PRD wants that before it is collected. Leaving Aadhaar out removes the question, and it can be allowed later. Keeping it means a "this copy is masked" tick, a recorded check, and same-day deletion of unmasked files; the spec has that version ready.

## Measures
- Customers with a number and no open required paper or approved exception: 0.
- Days from win to number: shown, no target yet.
