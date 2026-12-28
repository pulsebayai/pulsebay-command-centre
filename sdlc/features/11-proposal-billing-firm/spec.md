# Spec: Name the billing firm on every proposal (11)
Status: approved by the project coordinator · 2026-12-28 · Intent: ./intent.md

## Client wording (functional: needs Sankar's yes)
- Under each location: **"Billed by: Pulsebay Private Limited"** (that location's firm, by its legal name in Settings).
- After the paragraph on validity and availability: **"This proposal is not a binding offer. A contract needs a signed agreement."**

Both are fixed wording in code, like the availability paragraph. The firm's name comes from Settings.

## Requirements
- **FR-1 Which firm.** The firm whose billing row is in force at the location on the day the version was sent, or today if it hasn't been sent. A later change in Settings doesn't alter an earlier proposal.
- **FR-2 Three forms, same words.** Printable page, "Copy text" (and the preview in "Send by email"), and the email in HTML and plain text. A proposal with several locations names the firm under each one.
- **FR-3 Never without a firm.**
  - The database refuses to record a version as sent, by any route, when a location on it has no billing firm that day (code `billing_firm_missing`).
  - Before that, the proposal page and the printable page say so in place of "Copy text", "Print" and "Send": "*{Location}* has no billing firm yet, so this proposal can't go to a client. A super admin can set it in Settings, Entities & billing."
  - The mailer refuses a proposal without a firm, as it does for a bad amount.
- **FR-4 Editor.** "What the client also sees" shows the new sentence.
- **FR-5 Test email.** The sample proposal has a made-up firm, "Example Firm".

## Technical choices (for the coordinator)
- **T1 One migration, `20261228000016_proposal_billing_firm.sql`, and a mailer deploy.** The email is built in the database and the mailer reads only its queue, so the firm can reach it no other way. The migration has no new table, column, view, policy or browser grant:
  - `billing_firm_on(location, day)`, internal: the legal name in force that day;
  - `email_client_payload` replaced: each location gains `billed_by`, and nothing else changes;
  - `email_sample` replaced: the made-up firm;
  - a trigger on `proposal_versions`, only when `sent_at` is first written, for FR-3. One small trigger covers all sending routes without copying 05's 60-line `mark_proposal_sent`.
- **T2 The browser reads the firm with the location**, in the query it already makes: `location_billing_models(effective_from, effective_to, operating_entities(legal_name))`. Staff may already read both tables. Only the name is asked for, never bank details. No extra request, no CSP change.
- **T3 Looked up by date, not stored on the version.** Billing rows are dated and never overwritten, and location names and addresses on sent proposals are read live already. Accepted limits: a corrected legal name also shows on older proposals, and a billing change that starts on the same day shows on a proposal sent earlier that day. The email itself never changes once queued.
- **T4 Order of deploy:** migration, then mailer ("Update staging" already does this). The old mailer ignores the new field.

A billing change planned within a proposal's validity isn't announced on it: the proposal names the firm on the day it is sent.

## Acceptance criteria
- **AC-1** Copy text: "Billed by" under each location and the sentence after the availability paragraph, for one and for two locations with different firms.
- **AC-2** The printable page has the same words, for unsent and sent versions, on paper too.
- **AC-3** The email's text equals Copy text for every existing comparison case; the HTML has both; a firm's name can't inject HTML or add a line.
- **AC-4** With the standard terms empty, all three forms still carry everything.
- **AC-5** A version sent before a billing change names the old firm; an unsent one names today's.
- **AC-6** A location without a firm: marking sent, emailing and emailing again are refused with `billing_firm_missing`; the version, lead and outbox are unchanged; the page explains it and offers no copy, print or send. Near misses: a firm that ended yesterday, a firm that starts tomorrow, one of two locations missing.
- **AC-7** The email content's location holds `billed_by` and no other new field: no GSTIN, PAN or bank detail.
- **AC-8** Browser roles can't call the new functions; the migration runs twice without error.

## Changes to existing tests (for the coordinator)
No expectation is weakened.
- **C1** `text.test.ts`: the full expected text gains the new lines; cases that check what follows a location's heading gain "Billed by".
- **C2** `data.test.ts`: the exact column list of the locations query.
- **C3** Fixtures (`proposals.ts`, `proposal-editor.ts`, `proposal-page.ts`): made-up locations get a made-up firm.
- **C4** `instant-emails.sql`: the exact list of a location's fields gains `billed_by`.
- **C5** DB test set-up (`instant-emails.sql`, `proposals.sql`, `action-list.sql` and any race script that sends): their made-up locations get a billing row, because sending now needs one.
- **C6** `mailer-render.test.mjs`, `mail-text.test.tsx`: the made-up proposal gains `billed_by`.
- **C7** `proposals.spec.ts` (e2e): new checks only.
