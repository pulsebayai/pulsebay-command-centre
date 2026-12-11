# UX flows & screens: Proposals (05)
Author: sdlc-designer · Date: 2026-12-11 · Status: draft for the spec gate (merged into spec.md "UX flows & screens" by the orchestrator)
Intent: ./intent.md (approved 2026-12-11, every recommendation accepted, Q5 amended: space is reserved only once the security deposit is received)

> **Ownership.** The designer owns every flow, state and piece of copy here, including the lead-history notes and database refusal texts in §12. Where text is built is the architect's call. The architect owns the data model, functions, refusal codes and RLS. §13 lists what the screens need from them. The tester turns each `S-…` state into a unit or e2e check.
> **Patterns reused from 04** (04 spec, "UX flows & screens"): the §0 conventions, the status-badge table, the A3 ask sheet, the A4 withdraw sheet, the C1–C4 queue, decision sheet and commercial-effect block, and H2 "My requests". Nothing here restyles a screen outside 05's scope.

---

## 0. Conventions
- **State IDs** (`S-…`) name each state for tests. Copy in "quotes" is exact. `{braces}` are filled from data. `[square brackets]` are optional parts, shown only when the data exists.
- **Names.** `{deciders}` is as in 04 §0: the active super admins who can decide, joined with "or" ("Sankar or Raja"), or only the other super admin when the requester is one. `{name}` is the full name, else the email.
- **Dates** use `fmtDate` ("2 Jan 2027") and `fmtDateTime` ("3 Dec 2026, 4:10 pm"), India time, inside `<time dateTime=…>`.
- **Money** uses `rupees()` ("₹13,000"). Every price on staff screens and in client text excludes GST unless it says "incl. GST".
- **Units.** A line's unit word comes from the service's `price_basis`: per_seat "seat", per_cabin "cabin", per_desk "desk", per_office "office", and flat "plan" (no long-term flat service exists today). Plurals use `plural()`: "6 seats", "1 cabin".
- **Numbers from Settings, never fixed in code:** the validity days (`proposal_validity_days`, 30), the follow-up plan (`followup_days_after_proposal`, 2, 5, 10 and 20), the standard terms (`proposal_terms`) and the 120-day validity ceiling (intent Q5). Copy below shows the defaults.
- **`{ref}`** is the proposal reference the architect picks (examples use "PR-00012"). "Proposal {ref}, version {n}" is the standard way to name a version everywhere, including the 04 approval-card slot.
- **UI kit only:** `Card`, `Badge`, `Button`, `Field`, `Input`, `Select`, `Textarea`, `Pills`, `Sheet`, `Spinner`, `Empty`, `ErrorNote`, `PageTitle`, toasts and `useFresh`. No new colours. Sheets are bottom sheets on phones and centred dialogs on wider screens (the existing `Sheet`, with 04's FR-5 focus rules).
- **Fixed availability wording.** Wherever this document says **{SPACE LINE}**, the exact text is:
  > "Prices are valid until {valid until}. Space is subject to availability on a first-come, first-served basis and is reserved only once the security deposit is received. A confirmation, purchase order or token payment doesn't reserve space."
  The first two sentences are Sankar's (intent Q5), unchanged. The third sentence is my recommendation (question D-3), because Sankar ruled that a confirmation, PO or token doesn't reserve space and that the text "must say so". If he declines it, drop only the third sentence. It is never editable per proposal.
- **Nothing may suggest a sent or accepted proposal reserves space.** These words and phrases never appear on any 05 screen, toast, note or client text: "reserved for you", "booked", "held for", "blocked for", "confirmed space", "your space". "Accepted" always comes with the reminder in §8.3. (AC-U12.)

### 0.1 Version status words
Every status shows a word and an icon, never colour alone. The word is worked out by the server (principle 2), never typed.

| Status (server) | Badge text | Tone | Icon (lucide) | Meaning |
|---|---|---|---|---|
| draft | "Draft" | grey | `FilePen` | Being written. The only state that can be edited. |
| waiting | "Waiting for approval" | amber | `Hourglass` | Sent to the super admins. Frozen. |
| approved | "Approved" | green | `CheckCircle2` | Approved, not sent yet. Frozen. Sub-text "Ready to send". |
| rejected | "Rejected" | red | `XCircle` | Can't be sent. Frozen. |
| withdrawn | "Request withdrawn" | grey | `Undo2` | The approval request was withdrawn. Frozen. |
| sent | "Sent" | blue | `Send` | Marked sent and still within its valid-until date. |
| accepted | "Accepted" | green | `ThumbsUp` | The client agreed to price and terms. Not a reservation. |
| declined | "Declined" | red | `ThumbsDown` | The client said no. |
| expired | "Expired" | grey | `CalendarX` | Sent, no outcome, past its valid-until date. |
| replaced | "Replaced" | grey | `History` | A later version exists. |
| discarded | "Discarded" | grey | `Trash2` | Never sent; set aside with a reason. |

The approval request's own status keeps 04's table (Waiting, Overdue, Approved, Rejected, Withdrawn, No longer needed) plus **"Voided"** (grey, `Ban`), already in `status.tsx`.

---

## 1. Where things live

| Who | Lead page | Proposal pages | `/approvals` | Home |
|---|---|---|---|---|
| Super admin | "Proposals" card; New proposal; every action | Build, ask, withdraw, copy, print, mark sent, outcomes, discard; "Decide in Approvals" on others' requests | Decide price, deposit and notice requests (04 queue with the proposal line) | "Approvals" and "My requests" (with proposal rows) |
| Staff | Same as super admin | Same, except deciding | Refusal (04 S-Q-NOPERM-STAFF, copy updated in §9.6) | "My requests" (with proposal rows) |
| Landlord | Unchanged (today's "Lead not found") | Refusal S-P-NOPERM-LANDLORD | Refusal (04, unchanged) | Nothing new |

**Routes** (the builder may rename them; the states must stay):
- `/leads/{lead id}/proposals/new`: the builder for a new proposal (nothing is saved until "Save draft").
- `/proposals/{proposal id}`: the proposal page showing its latest version.
- `/proposals/{proposal id}/versions/{n}`: a given version.
- `/proposals/{proposal id}/versions/{n}/print`: the printable page (no app navigation).

Decisions stay only on `/approvals` (04's rule). The proposal page links there for super admins.

---

## 2. Flow overview

**Flow P (at tariff or above).**
1. On an open lead, "New proposal".
2. The builder opens with lines from the lead's locations and services at today's tariff.
3. Adjust quantities, the availability note and so on, then "Save draft".
4. Nothing needs approval, so the "Send this version" panel is active. Pick or keep the valid-until date, then "Copy text" or "Print".
5. Send it yourself by email or WhatsApp, then "Mark as sent".
6. The lead moves to "Proposal sent", and the next follow-up becomes send date + 2 days.

**Flow Q (below tariff, a different deposit or a shorter notice).**
1. Steps 1–3 as in Flow P. The builder shows "Needs approval" with the reasons in words.
2. "Ask for approval", with a reason. The version freezes and shows "Waiting for approval". Copy, print and mark-sent are off.
3. A super admin decides on `/approvals` (04 Flow C). The card shows "Proposal {ref}, version {n}" and the commercial effect.
4. If approved, the "Send this version" panel turns on, and the flow continues as in Flow P from step 4.
5. If rejected, the reason shows. Use "Make changes" (starts version n+1) or "Ask again".

**Flow R (after sending).**
- "Accepted" or "Declined", with a note; the lead moves to "In discussion".
- Or the version expires on its own at the end of its valid-until date.
- Any change starts a new version ("Make changes"). Sending that version restarts the follow-up plan.

---

## 3. Lead page: the "Proposals" card
**Placement.** In the main (left) column, between the action buttons and "History", on every lead, open or closed. It is a work item, not a side fact, so it sits with History. It never goes in the right-hand column.

**Header.** `h2` "Proposals". Sub-line: "No proposals yet" / "1 proposal" / "{n} proposals" (discarded ones count). Right: **"New proposal"** (outline button, `FilePlus` icon), only on open leads.

**List.** One row per proposal, newest first (by the latest version's activity). Each row:
- Line 1: the status badge of the **latest version** (§0.1), then the link **"{ref} · Version {n}"** to `/proposals/{id}`.
- Line 2 (summary): "{location names, joined with ", "} · {monthly total} a month + GST".
- Line 3, by status:
  - draft: "Draft by {preparer} · last saved {date-time}". If it needs approval, add " · Needs approval before sending".
  - waiting: "Asked {deciders} on {date} · {waiting text}" (04's "Waiting 2 working days"), with the "Overdue" badge when overdue.
  - approved: "Approved by {decider} on {date} · Ready to send".
  - rejected: "Rejected by {decider} on {date}: "{decision reason}"".
  - withdrawn: "Request withdrawn on {date}".
  - sent: "Sent {date} by {name} · Valid until {date} ({n} days left)". On the last day: "Valid until today". With 1 day left: "(1 day left)".
  - accepted: "Accepted on {date}. Space isn't reserved until the security deposit is received."
  - declined: "Declined on {date}: {lost reason label}".
  - expired: "Expired on {valid until}. Make changes to send a new version."
  - discarded: "Discarded on {date}".
- **When the latest version is a draft, waiting, approved, rejected or withdrawn and an earlier version was sent**, an extra line keeps the client-facing fact visible: "Client has version {m}: sent {date}, valid until {date}" (or "…, expired on {date}", or "…, accepted on {date}").

**States**
- **S-LP-LOADING:** `Spinner` with "Loading proposals…"
- **S-LP-ERROR:** "Couldn't load proposals." and a quiet "Try again" (44 px on phones). The rest of the lead page still works.
- **S-LP-EMPTY-OPEN:** "No proposals yet." Under it: "Build one from today's tariff with New proposal. Anything below tariff goes to {deciders} for approval first."
- **S-LP-EMPTY-CLOSED:** "No proposals yet." Under it: "Proposals can be made while a lead is open."
- **S-LP-LIST:** as above.
- **S-LP-CLOSED-LEAD:** on a won or lost lead, rows show as above, there is no "New proposal", and under the header: "This lead is closed. Reopen it to work on proposals."
- **S-LP-PHONE:** rows stack. The badge sits on its own line above the link, and "New proposal" goes full width under the header. No horizontal scroll at 390 px.

**Accepted strip (S-L-ACCEPTED).** When the latest outcome on any of the lead's proposals is "accepted" and the lead is open, a calm info strip shows under the stage track (same look as 04's S-L-EXTENDED: white, border `line`, `ThumbsUp` icon):
- Heading: "Proposal {ref} accepted"
- Body: "{contact} agreed to the prices and terms in version {n} on {date}. Space isn't reserved until the security deposit is received. Mark the lead won when they sign up."
- Action: "Mark won" (go), which opens the existing WonSheet.
- It is gone once the lead is won or lost, or once a later version of that proposal is sent.

**Other lead-page copy changes**
- StageSheet helper text, replacing "(coming next)": ""Proposal sent" is set when you mark a proposal sent. Use Won or Lost to close a lead."
- Won and Lost sheets: when a proposal approval request is waiting on this lead, add a line per request, like 04's WAITING_LINE: "The waiting approval request for proposal {ref}, version {n} will close as no longer needed." 04's extension line stays as it is.
- The Requirement card's "Location details and photos fill in on proposals." stays.
- **The "Extensions" card and the flag banner show extension requests only.** Proposal requests on the lead appear in the Proposals card and on the proposal page, never in Extensions (S-EXT-* copy is about extensions).

---

## 4. The builder (draft version)
Used for a new proposal (`/leads/{id}/proposals/new`) and for any draft version on the proposal page. It is a full page, not a sheet, because it holds several lines.

### 4.1 Page header
- Back link: "← {lead title}" to the lead page.
- **`h1`:** "New proposal" (not saved yet), else "Proposal {ref}".
- **Sub:** "For {contact name}[ · {company}] · {lead ref}". On a saved proposal, the badge "Draft" and "Version {n}" follow.
- **Version picker** (saved proposals with more than one version): `Field` "Version" with `Pills` (a labelled group): "Version 3 · Draft", "Version 2 · Sent", "Version 1 · Replaced". The default is the latest. Each pill navigates to that version's URL.

### 4.2 Section "Lines" (`h2` "What you're offering")
Intro (small text): "Each line starts at today's tariff for that location. Prices are per month and exclude GST."

Each line is a bordered block, a `role="group"` labelled by its heading **"Line {i}"** (`h3`). Fields, each a single control in its own `Field` `<label>`:
1. **"Location"** (`Select`): active locations. The first option is "Pick a location" (disabled).
2. **"Service"** (`Select`): active long-term services that have a current tariff for the chosen location (the location's own price, else the all-locations price). Short-term services are never listed (intent Q3). Disabled until a location is picked, with the hint "Pick a location first."
3. **"Quantity"** (`Input`, `inputMode="numeric"`). The hint is the unit, for example "Seats". The default is the lead's seat count for per-seat services, else the tariff's minimum quantity (1).
4. **"Price per {unit} a month (₹)"** (`Input`, `inputMode="decimal"`, accepts "3,500" and "₹3,500"). Defaults to the tariff price.

Under the fields, a read-only **tariff line** (small, `text-ink-3`): "Tariff: {₹4,000} per {seat} a month, from {1 Apr 2026}[ · Minimum {5 seats}][ · Minimum term {12 months}][ · {capacity note}]".

Then the **line result**, in words with an icon (never colour only), and the line total on the right:
- **S-LN-AT-TARIFF:** `Check` "At tariff" · "{₹24,000} a month"
- **S-LN-BELOW:** `AlertTriangle` "{₹500} below tariff per {seat} ({12.5}%). Needs approval." · "{₹21,000} a month"
- **S-LN-ABOVE:** `ArrowUp` "{₹500} above tariff per {seat}" · total. No approval needed.
- **S-LN-BELOW-MIN-QTY** (field error, blocks saving): "The minimum for {service} is {5 seats}. A super admin can change the minimum in Settings → Tariffs." (intent Q4: enforced, no approval route).
- **S-LN-NO-PRICE** (field error): "Enter a price above ₹0."
- **S-LN-BAD-QTY** (field error): "Enter a whole number from 1 to 2,000."
- **S-LN-DUPLICATE** (field error on Service): "{service} at {location} is already on line {j}. Change the quantity there instead."
- **S-LN-NO-SERVICES** (hint under Service): "{location} has no long-term prices yet. Ask a super admin to add them under Settings → Tariffs."
- **S-LN-NOT-OFFERED** (a saved draft line whose service or location was turned off): "{service} at {location} isn't offered any more. Remove this line." It blocks saving until the line is removed.
- **S-LN-INCOMPLETE:** location or service not picked: "Pick a location and a service." It blocks saving.

**Remove** (per line): an icon button `Trash2`, accessible name "Remove line {i}", 44 × 44 px. It is hidden when there is only one line. It removes at once, with no confirmation (the draft isn't saved until "Save draft"), and a toast "Line {i} removed".

**"Add a line"** (outline, `Plus`): adds an empty line and moves focus to its "Location". With 20 lines it is disabled, with the text "A proposal can have up to 20 lines. Make a separate proposal for more." (20 is the designer's limit, inside 04's 50; the architect may set it.)

**Default lines (new proposal).** One line per lead location × lead long-term service that has a tariff, in the lead's order. If the lead has none, there is one empty line. A note above the lines on a new proposal: "Lines are filled in from the lead's requirement. Change anything before saving."

### 4.3 Section "Deposit, notice and term" (`h2`)
Each is one `Input` in its own `Field`:
- **"Security deposit (₹)"**, `inputMode="decimal"`.
  - Default: the tariff deposit for the lines, using the rule in question D-1. Until the user types in it, it follows the lines as they change.
  - Hint: "Tariff deposit: {₹26,000}[ ({2 months}' rent)]".
  - When it differs: "{₹13,000} less than the tariff deposit. Needs approval." / "{₹13,000} more than the tariff deposit. Needs approval." (04 counts any difference as a deposit change.)
  - A quiet button "Use the tariff deposit" shows only when it differs.
- **"Notice period (months)"**, `inputMode="decimal"`, steps of 0.5.
  - Default: the longest tariff notice among the lines.
  - Hint: "Tariff: {2 months}".
  - Shorter: "{1 month} shorter than the tariff. Needs approval."
  - Longer: "{1 month} longer than the tariff." (no approval).
- **"Minimum term (months)"**, `inputMode="numeric"`.
  - Default: the larger of the lead's duration and the lines' longest minimum commitment, at least 1.
  - Hint: "The shortest commitment the client signs up for.[ The tariff minimum is {12 months}.]"
  - Below the minimum (field error, blocks saving): "The minimum term for {service} is {12 months}." (intent Q4: enforced).
- When the lines have no deposit in the tariff, the hint reads "Tariff deposit: none".

### 4.4 Section "Availability note and terms" (`h2`)
- **"Availability note (optional)"** (`Textarea`, 3 rows, up to 500 characters, with a counter "{n} of 500").
  - Placeholder: "e.g. 6 seats free on the first floor from 1 February".
  - Hint: "Shown to the client as written. The line about availability and the security deposit is added for you."
- **"What the client also sees"** (read-only, `text-ink-2`, not a form control):
  - the {SPACE LINE}, with "{valid until}" shown as "the valid-until date you pick when sending";
  - "Standard terms (from Settings):" followed by `proposal_terms`.
  - Staff can't edit either here (intent Q9).

### 4.5 Totals and approval summary (`h2` "Summary")
On desktop it sits under the sections in the main column, not sticky, because the page is long and a sticky panel would cover fields on small laptops.
- "Monthly total: {₹45,000} + GST {₹8,100}[ (18%)] = **{₹53,100} a month**". The rate shows only when every line shares one GST rate.
- "Security deposit: {₹26,000}" · "Notice: {2 months}" · "Minimum term: {11 months}".
- **Approval line** (`aria-live="polite"`; announced only when the needed or not-needed state changes):
  - **S-ED-NO-APPROVAL:** `CheckCircle2` "No approval needed. Everything is at tariff or above."
  - **S-ED-NEEDS-APPROVAL:** `AlertTriangle` "Needs approval from {deciders} before it can be sent:", then a list in words, one item per reason: "{n} lines below tariff" (or "{service} at {location} is below tariff" for one line), "a lower deposit" or "a higher deposit", "a shorter notice period".

### 4.6 Builder actions (bottom of the page)
A `role="group"` labelled "Draft actions":
- **"Save draft"** (outline when approval is needed, primary when not). Saves and stays. Toast "Draft saved" (first save: "Draft saved as {ref}"; the URL becomes the proposal's).
- **"Save and ask for approval"** (primary), shown only in S-ED-NEEDS-APPROVAL. It saves, then opens §5 "Ask for approval".
- **"Discard"** (quiet, right-aligned), only on a saved draft. Opens §7.4.
- "Cancel" (quiet), only on a new unsaved proposal; it returns to the lead.
- Disabled-state text (AC-U8): when a field error blocks saving, a line above the buttons reads "Fix the {n} highlighted fields to save." and focus moves to the first error on a save attempt. The buttons stay enabled, so the press can explain what is wrong.

### 4.7 Builder page states
- **S-ED-LOADING:** `Spinner` "Loading proposal…"
- **S-ED-TARIFF-LOADING:** the lines show `Spinner` "Loading today's tariff…"; the fields are read-only.
- **S-ED-TARIFF-ERROR:** `ErrorNote` "Couldn't load today's tariff, so prices can't be filled in." with an outline "Try again". Saving is off.
- **S-ED-ERROR:** `ErrorNote` "Couldn't load the proposal." with "Try again".
- **S-ED-NOT-FOUND:** `Empty` "Proposal not found" with the link "Back to leads".
- **S-ED-LEAD-CLOSED** (new proposal on a closed lead, or the lead closed while editing): `Empty` "This lead is closed" with the body "Reopen the lead to make or change a proposal." and the link "Back to the lead". On save, the server refusal shows the same text in an `ErrorNote`.
- **S-ED-NO-LOCATIONS** (no active location has a long-term tariff): `Empty` "No prices to quote from" with the body "Ask a super admin to add long-term prices under Settings → Tariffs."
- **S-ED-SAVING:** the pressed button is busy and the fields are read-only.
- **S-ED-SAVED:** toast as above; the page shows the saved draft.
- **S-ED-SAVE-ERROR:** an `ErrorNote` above the actions: "Couldn't save the draft. Check your connection and try again." Entries stay as typed.
- **S-ED-NOT-DRAFT** (someone else asked for approval or marked it sent meanwhile): `ErrorNote` (`role="alert"`): "{name} already {asked for approval of | marked as sent} this version at {time}, so it can't be changed. Your changes weren't saved." with the button "See the latest" (reloads).
- **S-ED-DRAFT-CHANGED** (someone else saved this draft after you opened it): "{name} saved changes to this draft at {time}. Your changes weren't saved. See the latest, then make your changes again." with "See the latest".
- **S-ED-TARIFF-CHANGED** (a tariff on the draft changed since it was priced): `role="alert"` note at the top of "Lines": "The tariff for {service} at {location} changed on {date}. Lines that were at tariff now show today's price; check the others before saving." The architect decides when this is detected (on load or on save, §13 item 6).
- **S-ED-LEAVE** (leaving with unsaved changes, in-app navigation): a sheet "Leave without saving?" with the text "Your changes to this draft will be lost." and the footer "Stay" (outline) · "Leave" (danger). A browser reload or tab close uses the browser's own prompt.
- **S-ED-NOPERM-LANDLORD:** as S-P-NOPERM-LANDLORD (§6.4).
- **S-ED-PHONE** (390 × 844):
  - each line block is full width, with its fields stacked;
  - the tariff line and the line result wrap under the fields;
  - "Remove line" sits in the line heading row, on the right;
  - the actions stack full width, primary first, then "Save draft", then "Discard" as a quiet link;
  - every button is at least 44 px tall, and there is no horizontal scroll.

---

## 5. Ask for approval (sheet)
Opened by "Save and ask for approval" (after a successful save), or by "Ask for approval" / "Ask again" on a saved version that needs one.

- **Title:** "Ask for approval"
- **Intro:** "{deciders} will decide. Until then this version can't be changed or sent. You can keep working the lead as normal."
- **Super-admin requester:** an extra line: "You can't approve your own request, so {other super admin} decides this one."
- **Summary block** (read-only, `bg-mist`):
  - "Proposal {ref}, version {n}";
  - the 04 C4 commercial-effect block for this version's terms;
  - the note "This is what {deciders} will see."
- **Field "Why it's worth it"** (one `Textarea`, 3 rows).
  - Placeholder: "e.g. 12 seats for 11 months; they have an offer from another space at ₹3,400 a seat".
  - Hint: "Required. {deciders} see this when they decide."
- **Footer:** "Cancel" (outline) · "Send for approval" (primary). Disabled until the reason has at least 10 characters, with the visible hint "Add a reason of at least 10 characters to send."
- **States:**
  - **S-ASKP-IDLE**, **S-ASKP-SENDING** (button busy, reason read-only).
  - **S-ASKP-SUCCESS:** the sheet closes; toast "Sent to {deciders} for approval"; the page shows S-P-WAITING; the lead's Proposals card and History gain the entry.
  - **S-ASKP-ERROR** (`ErrorNote` in the sheet, reason kept):
    - a request is already waiting: "{requester} already asked for approval of this version." Footer "Close"; the page refreshes.
    - nothing needs approval any more (for example the tariff dropped): "This version is at tariff now, so it doesn't need approval. Close this, then copy or print it and mark it sent."
    - the version isn't the latest or isn't askable: "This version can't be sent for approval any more. See the latest version."
    - lead closed: "This lead was closed, so the proposal can't be sent. Reopen the lead first."
    - anything else: "Couldn't send the request. Check your connection and try again."
- **Cancel after "Save and ask"** keeps the saved draft (toast "Draft saved" already shown). The page shows S-P-DRAFT-NEEDS-APPROVAL with "Ask for approval".

---

## 6. The proposal page (any version)
`/proposals/{id}` and `/proposals/{id}/versions/{n}`. A draft shows the builder (§4). Every other version shows a read-only view with the same sections and headings, plus a **status panel** at the top and, where it applies, the **"Send this version" panel**.

### 6.1 Read-only view
- The header as in §4.1, with the version's status badge.
- "What you're offering": a list of lines. Each line reads "{service} at {location}: {quantity} {unit plural} at {₹price} per {unit} a month = {₹total} a month", with the line result in words underneath ("At tariff" / "{₹500} below tariff per seat (12.5%)" / "above tariff"). The tariff version: "Priced on the tariff from {date}". Staff screens may show tariff facts; client text never does.
- "Deposit, notice and term", "Availability note and terms" (as sent: the stored standard terms) and "Summary", as in §4.
- "Prepared by {name} on {date}".
- On phone: sections stack; line text wraps; no tables.

### 6.2 Status panel (one per version state)
A `Card` with a heading and body. Actions sit in a `role="group"` labelled by the panel heading. "{n+1}" is the next version number.

| State | Heading | Body | Actions |
|---|---|---|---|
| **S-P-DRAFT-AT-TARIFF** | "Draft" | "No approval needed. Save any changes, then copy or print it below and mark it sent." | (builder actions §4.6) |
| **S-P-DRAFT-NEEDS-APPROVAL** | "Draft: needs approval" | "{reasons in words, as §4.5}. {deciders} must approve it before it can be sent." | "Ask for approval" (primary; when there are no unsaved changes) |
| **S-P-WAITING** | "Waiting for approval" | "{requester} asked {deciders} on {date-time}. {waiting text}." Overdue adds the "Overdue" badge and "It has waited longer than {3} working days." Then "Reason: "{reason}"". | "Withdraw request" (outline; requester and super admins only). Super admins who didn't ask: "Decide in Approvals" (quiet link to `/approvals`). Note: "To change it, withdraw the request first." |
| **S-P-APPROVED** | "Approved: ready to send" | "Approved by {decider} on {date-time}: "{decision reason}". Copy or print it below, send it yourself, then mark it sent." | "Make changes" (quiet) |
| **S-P-REJECTED** | "Rejected" | "{decider} rejected it on {date-time}: "{decision reason}". This version can't be sent. Make changes to start version {n+1}, or ask again with more detail." | "Make changes" (primary) · "Ask again" (outline) |
| **S-P-WITHDRAWN** | "Approval request withdrawn" | "{name} withdrew the request on {date-time}: "{reason}". This version can't be sent unless you ask again." | "Ask again" (outline) · "Make changes" (outline) |
| **S-P-NO-LONGER-NEEDED** | "Request closed" | "The approval request closed without a decision because the lead was {won \| lost} on {date}." | none (reopening the lead doesn't bring the request back; use "Make changes" after reopening) |
| **S-P-SENT** | "Sent" | "{name} marked it sent on {date}. Prices are valid until {valid until} ({n} days left). Space isn't reserved: it stays subject to availability until the security deposit is received." Then "Planned follow-ups: {date}, {date}, {date} and {date}." | "Accepted" (go) · "Declined" (outline) · "Make changes" (quiet) |
| **S-P-ACCEPTED** | "Accepted" | "{name} recorded on {date}: "{note}". {contact} agreed to the prices and terms in this version. Space isn't reserved until the security deposit is received." When the lead is open: "Mark the lead won when they sign up." | "Mark won" (go; open leads only, opens the existing WonSheet) |
| **S-P-DECLINED** | "Declined" | "{name} recorded on {date}: {lost reason label}[ ({detail})]. "{note}"" | "Make changes" (outline: a revised offer) |
| **S-P-EXPIRED** | "Expired" | "The prices were valid until {valid until}, and no outcome was recorded. To offer again, make changes: version {n+1} is checked against today's tariff." | "Make changes" (primary) |
| **S-P-REPLACED** | "Replaced by version {m}" | "This is an earlier version, kept as it was.[ It was sent on {date}.][ Its approval was voided when version {m} started.]" | "Open version {m}" (quiet link) |
| **S-P-DISCARDED** | "Discarded" | "{name} discarded it on {date}[: "{reason}"]. It was never sent." | none |

- **On a closed lead** (won or lost), every action except links is hidden, and the panel adds: "This lead is closed. Reopen it to work on this proposal."
- **"Make changes"** shows only on the latest version, and never on accepted, waiting, discarded or replaced versions (question D-5 covers accepted).
- **"Accepted" and "Declined"** show only on the latest sent version, before its valid-until date ends. Once it has expired, no outcome can be recorded (intent Q5); the lead can still be closed as lost.

### 6.3 "Send this version" panel
Shown under the status panel for **S-P-DRAFT-AT-TARIFF** (saved, no unsaved changes) and **S-P-APPROVED**. For sent, accepted, declined and expired versions a reduced panel, **"Copy or print again"**, offers only "Copy text" and "Print" (with the stored date, no date field). It is never shown for a version that can't be sent (waiting, rejected, withdrawn, voided, replaced-before-sending, discarded), and never for a draft that needs approval: client text with unapproved prices must not leave the system.

- **`h2`:** "Send this version"
- **Steps** as an ordered list:
  1. **Field "Prices valid until"** (one date `Input`). Default today + {30} days. Min tomorrow; max today + 120 days. Hint: "{30} days from today by default. The client text uses this date." Out of range (field error): "Pick a date between {tomorrow} and {max}."
  2. **"Copy text"** (outline, `Copy`) and **"Print or save as PDF"** (outline, `Printer`; opens §10 in a new tab with this date).
  3. **"Mark as sent"** (primary), with the text beside it: "Do this after you've sent it yourself."
- **Unsaved changes** (draft only): the whole panel is disabled, with the line "Save your changes first, so the client gets what's saved."
- **S-CT-COPIED:** toast "Copied. Paste it into your email or WhatsApp, then mark it sent."
- **S-CT-FALLBACK** (the clipboard is blocked or unavailable): a sheet "Copy the text" with a read-only `Textarea` ("Proposal text", 14 rows, text pre-selected) and the line "Select all and copy it (Ctrl+C, or press and hold on a phone)." Footer "Done".
- Copying and printing record nothing (no history note), so a test copy is harmless.

### 6.4 Proposal page states
- **S-P-LOADING:** `Spinner` "Loading proposal…"
- **S-P-ERROR:** `ErrorNote` "Couldn't load the proposal." + outline "Try again".
- **S-P-NOT-FOUND:** `Empty` "Proposal not found" + link "Back to leads". This also covers a bad version number ("Version {n} of {ref} doesn't exist." + link "Open the latest version").
- **S-P-NOPERM-LANDLORD:** `PageTitle` "Proposal", then `Empty` "Proposals are for the Pulsebay team" + link "Go to Home". It is checked from the role before any data is read, so a landlord never sees a spinner or an empty page.
- **S-P-PHONE:**
  - status panel actions are full width and stacked, 44 px;
  - version pills wrap;
  - the "Send this version" steps stack, with the date field full width and the buttons full width;
  - no horizontal scroll at 390 px.

---

## 7. Sheets on the proposal page

### 7.1 Mark as sent
- **Title:** "Mark as sent"
- **Text:** "Do this once you've sent version {n} to {contact name} yourself, by email, WhatsApp or on paper."
- **Summary** (read-only, `bg-mist`): "Proposal {ref}, version {n}" · "{monthly total} a month + GST" · "Prices valid until {date}" (from §6.3; read-only here).
- **"What happens next"** (a list):
  - "The lead moves to Proposal sent."
  - "Follow-ups are planned for {d+2}, {d+5}, {d+10} and {d+20}. The next follow-up changes[ from {current date}] to {d+2}."
  - "Version {n} can't be changed after this. Any change starts version {n+1}."
  - When an earlier version of this proposal was sent: "Version {m} is replaced, and its follow-up plan stops."
- **Field "Note (optional)"** (one `Input`). Placeholder: "e.g. Sent by email to the founder; they'll reply after Monday's meeting".
- **Footer:** "Cancel" (outline) · "Mark as sent" (primary).
- **S-MS-SAVING:** button busy.
- **S-MS-SUCCESS:** the sheet closes; toast "Marked as sent. Next follow-up {d+2}."; the page shows S-P-SENT; the lead's stage, next follow-up, History and Proposals card update.
- **S-MS-ERROR** (`ErrorNote` in the sheet; the coded ones use `role="alert"` and switch the footer to "Close"):
  - not approved, or the approval was voided or rejected meanwhile: "This version needs an approval before it can be sent. {deciders} haven't approved it, or the approval was cancelled."
  - already sent: "{name} already marked this version sent at {time}. Nothing was changed."
  - the date is out of range (for example the sheet was left open overnight): "Pick a valid-until date between {tomorrow} and {max}." The footer becomes "Close", and the panel's date is reset.
  - lead closed: "This lead was closed, so the proposal can't be sent. Reopen the lead first."
  - not the latest version: "Version {m} is newer, so this version can't be sent."
  - anything else: "Couldn't mark it sent. Check your connection and try again."
- No fresh authenticator code is needed (marking sent decides nothing commercial; the approval already did).

### 7.2 Accepted
- **Title:** "Mark as accepted"
- **Text:** "Record that {contact name} agreed to the prices and terms in version {n}."
- **Reminder** (`Info` icon, always shown): "This doesn't reserve any space. Space is reserved only once the security deposit is received."
- **Field "What did they agree to?"** (one `Textarea`, required, at least 3 characters). Placeholder: "e.g. Agreed on a call; they'll pay the deposit next week".
- **"What happens next":** "The lead moves to In discussion. Mark it won when they sign up."
- **Footer:** "Cancel" · "Mark as accepted" (go). Disabled until 3 characters, with the hint "Add a note to save."
- **S-ACC-SUCCESS:** toast "Marked as accepted. Mark the lead won when they sign up."; S-P-ACCEPTED; the lead shows S-L-ACCEPTED.
- **S-ACC-ERROR:**
  - "This version expired on {date}, so it can't be accepted. Make changes to send a new version."
  - "{name} already recorded "{outcome}" for this version at {time}. Nothing was changed." (footer "Close")
  - lead closed (as §7.1)
  - "Couldn't save. Check your connection and try again."

### 7.3 Declined
- **Title:** "Mark as declined"
- **Text:** "Record that {contact name} said no to version {n}. The lead moves to In discussion and stays open; close it as lost if it's over."
- **Field "Why"** (one `Select`): the active lost reasons (the same list as "Close as lost"). The first option is "Pick a reason" (disabled).
- **Field `{detail hint}`** (one `Input`), only when the reason needs detail (as in LostSheet).
- **Field "Note"** (one `Textarea`, required, at least 3 characters). Placeholder: "e.g. Went with a space nearer their clients".
- **Footer:** "Cancel" · "Mark as declined" (danger). Disabled until there is a reason (plus detail when needed) and a note; the hint says what is missing: "Pick a reason." / "Add the detail." / "Add a note."
- **S-DEC-P-SUCCESS:** toast "Marked as declined. The lead stays open."; S-P-DECLINED.
- **S-DEC-P-ERROR:** as §7.2, without the expired case (a sent version that has expired shows no Declined button).

### 7.4 Discard
Shown only for a draft, approved, rejected or withdrawn latest version (never sent, nothing waiting).
- **Title:** "Discard proposal" when no version of it was ever sent; else "Discard version {n}".
- **Text:**
  - Proposal: "Proposal {ref} won't be sent. It stays on the lead as Discarded and can't be brought back."
  - Version: "Version {n} won't be sent. Version {m} stays as the one the client has."
  - Approved version: add "Its approval is cancelled."
- **Field "Why (optional)"** (one `Input`). Placeholder: "e.g. They chose the other location, see the other proposal".
- **Footer:** "Keep it" (outline) · "Discard" (danger).
- **While a request is waiting**, "Discard" isn't offered. The status panel says "To change it, withdraw the request first." (S-P-WAITING).
- **S-DIS-SUCCESS:** toast "Proposal discarded" / "Version {n} discarded". A discarded proposal stays on its page (S-P-DISCARDED); a discarded later version returns the page to version {m}.
- **S-DIS-ERROR:** "Couldn't discard it. Try again." Coded refusals ("{name} already asked for approval of this version…", "already marked as sent…") show as in §4.7 S-ED-NOT-DRAFT, with footer "Close".

### 7.5 Make changes (start a new version)
- **Title:** "Start version {n+1}"
- **Text, by the current version's state:**
  - sent or expired: "Version {n} stays exactly as sent. Version {n+1} starts as a draft copy, checked against today's tariff. When you mark it sent, the lead's follow-up plan starts again."
  - approved (not sent): "Version {n} won't be sent, and its approval is cancelled. Version {n+1} starts as a draft copy, checked against today's tariff, and needs its own approval if it's still below tariff." Question D-2 may change this sentence for note-only changes.
  - rejected or withdrawn: "Version {n} stays as it was. Version {n+1} starts as a draft copy, checked against today's tariff."
  - declined: "Version {n} stays declined. Version {n+1} starts as a draft copy for a revised offer, checked against today's tariff."
- **"Checked against today's tariff" means:**
  - lines that were at tariff move to today's tariff price;
  - lines with their own price keep it and show how it compares now;
  - the deposit follows the same rule, and so does the notice.
  - The new draft opens with S-ED-TARIFF-CHANGED's note if anything moved.
- **Footer:** "Cancel" · "Start version {n+1}" (primary).
- **S-MC-SUCCESS:** the page opens the new draft (version URL); toast "Version {n+1} started as a draft"; focus goes to the `h1`.
- **S-MC-EXISTS** (someone already started a draft): "{name} already started version {n+1} at {time}." The footer becomes "Open version {n+1}" (primary) · "Close".
- **S-MC-ERROR:** "Couldn't start a new version. Try again."

### 7.6 Withdraw request (04's sheet; N7 copy for proposal requests)
04's `WithdrawSheet` picks its text by request type. The extension text is unchanged.
- **Title:** "Withdraw request" (unchanged).
- **Text** for price exception, deposit change or notice period: "The request to approve proposal {ref}, version {n} closes without a decision. This version can't be sent unless you ask again or make changes."
- **Field "Why you're withdrawing"** (unchanged label). Placeholder for these types: "e.g. The client now wants 8 seats, so I'm changing the proposal".
- **Footer, S-WD-ALREADY-DECIDED and S-WD-ERROR:** unchanged from 04.
- **S-WD-SUCCESS:** toast "Request withdrawn" (unchanged); the proposal shows S-P-WITHDRAWN.

---

## 8. Outcomes and the lead
### 8.1 What each action does to the lead (shown in the sheets)
| Action | Lead stage | Next follow-up | History note (§12) |
|---|---|---|---|
| Ask for approval | unchanged | unchanged | yes |
| Approved, rejected, withdrawn | unchanged | unchanged | yes |
| Mark as sent | Proposal sent (from any open stage) | send date + first plan day | yes |
| Accepted | In discussion | unchanged | yes |
| Declined | In discussion | unchanged | yes |
| Expired | unchanged | unchanged | none (worked out) |
| Discard, start a version | unchanged | unchanged | yes (discard); none (start) |

### 8.2 Several proposals on one lead
Each proposal is separate (intent Q2). Accepting one says nothing about the others; they keep their own status. The lead card lists them all.

### 8.3 The "accepted" reminder
Wherever "Accepted" shows with a sentence (the lead card row, S-L-ACCEPTED, S-P-ACCEPTED, the Accepted sheet), the same idea appears: "Space isn't reserved until the security deposit is received." Badges alone (status words in lists) don't repeat it.

---

## 9. Approvals queue changes (04 screens)
### 9.1 Card heading and proposal line (C1 slot)
Under the card heading ("{type label} · {lead title} {lead ref}", unchanged), commercial requests add the line **"Proposal {ref}, version {n}"**, linked to `/proposals/{id}/versions/{n}`. Then comes the C4 block. The same line goes in the decision sheet's summary, in Decided rows and in "My requests" rows.

### 9.2 C4 commercial effect: "Overall: same as tariff"
04's table stands, with one change for 2 or more price lines:
- the net difference is above 0: "Overall: {₹4,500} less a month than tariff ({8.3}%)" (unchanged);
- below 0: "Overall: {₹4,500} more a month than tariff ({8.3}%)" (unchanged);
- **exactly 0: "Overall: same as tariff"** (Sankar, 2026-12-10). No amount and no percentage.
- **S-CE-PRICE-NET-ZERO** (unit, made-up data): two lines, one ₹500 below and one ₹500 above for the same quantity, give the rows as today and the overall line "Overall: same as tariff". The existing S-CE-* cases are unchanged.

A version may carry price lines, a deposit and a notice in one request (04 interface). The block then shows every price row, the Overall line (2 or more price lines), the deposit row, then the notice row, in that order. The card's type label is the one 04 picks (price, else deposit, else notice).

### 9.3 Decision sheet copy for commercial requests (C3)
- Approve placeholder: "e.g. 12 seats for 11 months is worth the discount". Hint unchanged.
- Reject placeholder: "e.g. Too far below tariff; offer ₹3,800 a seat instead". Hint: "{requester} sees this on the proposal and the lead."
- Approve toast: "Approved. {requester} can now send proposal {ref}, version {n}."
- Reject toast: "Rejected. {requester} will see your reason on the proposal."
- Every other C3 state (already decided, closed, self, stale code, error) is unchanged.

### 9.4 Decided list and "Voided"
A Decided row for a voided approval reads: status badge "Voided"; type; lead link; "Proposal {ref}, version {n}"; "Approved by {decider} · {date-time}", then the decision reason; then "Voided {date-time}: {void reason}".
The void reasons, written by 05's functions:
- "Replaced by version {m} before it was sent"
- "Version {n} was discarded"

### 9.5 Home "My requests" rows (H2)
For commercial requests, the row's second line reads:
- waiting: "Proposal {ref}, version {n} · {waiting text}" (+ "Overdue" badge)
- approved: "Proposal {ref}, version {n} approved by {decider} · {date}. Ready to send."
- rejected: "Proposal {ref}, version {n} rejected by {decider} · {date}: "{reason}""
- withdrawn: "Proposal {ref}, version {n} · Withdrawn · {date}"
- voided: "Proposal {ref}, version {n} · Approval voided · {date}"
- no longer needed: unchanged ("No longer needed: the lead was {won | lost}")

The row's link stays the lead (as today). The proposal line adds a second link to the proposal.

### 9.6 Staff refusal copy on `/approvals`
S-Q-NOPERM-STAFF's body becomes: "You can ask for more time on a flagged lead, or for approval of a proposal, from the lead's page. Follow your requests under My requests on Home." (The title and link are unchanged.) This changes an existing assertion; see question D-6.

### 9.7 Home "Coming in the next releases"
Remove the "Proposals" card; it ships in 05. This changes the `COMING` list in `Home.test.tsx`, so it needs Sankar's OK (question D-6).

---

## 10. Copy text and printable page (client-facing)
One pure function builds the content for both (§13 item 9). **Never included:** a tariff price next to an offered price, the words "tariff", "approval", "discount", "exception" or "below", any reason, any decider, the lead ref, the lead source, or anything internal.

### 10.1 Copy text (plain text, exact template)
```
Hello {contact name},

Thank you for your interest in Pulsebay. Here is our proposal for {company, else "you"}.

Proposal {ref}, version {n} · {date prepared}

{Location name}
{Location address}
Amenities: {amenity 1}, {amenity 2}, …
Map: {maps_url}
Photos: {photos_url}

- {Service}: {quantity} {unit plural} at {₹price} per {unit} a month = {₹line total} a month
- …

(repeat the block for each location, in line order)

Monthly total: {₹total} + GST {₹gst}[ at {18}%] = {₹total incl. GST} a month
Security deposit: {₹deposit}
Notice period: {n months}
Minimum term: {n months}

{SPACE LINE}

Availability: {availability note}

Terms: {proposal_terms}

{preparer name}
Pulsebay
```
Rules:
- "Hello {contact name}," falls back to "Hello," when there is no contact name.
- Lines with no address, amenities, map or photos are left out (no empty labels).
- "Availability:" is left out when the note is empty.
- "Security deposit: None" when the deposit is ₹0.
- Months print as "1 month", "2 months" or "1.5 months".
- "{date prepared}" is the version's created date for drafts and approved versions, and the sent date for sent ones.
- Line endings are `\n`. There are no emoji and no markdown symbols other than "-" bullets, so WhatsApp and email both show it cleanly.

### 10.2 Printable page
`/proposals/{id}/versions/{n}/print?valid_until={date}` (the date applies only to an unsent version; a sent version always prints its stored date).
- **Screen-only toolbar** (hidden in print): "← Back to proposal" (link) · **"Print or save as PDF"** (primary, calls `window.print()`).
- **`document.title`:** "Proposal {ref} v{n} – {company, else contact name}", so a saved PDF gets a sensible file name.
- **Content (A4 portrait, black on white, no app navigation, no colour needed to read it):**
  - Top: "Pulsebay" as text (no logo artwork; branded PDFs are Phase 2). Right: "Proposal {ref} · version {n}" and "{date prepared}".
  - "For {contact name}[, {company}]".
  - Per location: `h2` location name, the address, "Amenities: …", and the map and photo links printed as their full URLs (a printed link must be readable).
  - A table per location, with column headers `th scope="col"`: "Service" · "Quantity" · "Price a month (excl. GST)" · "Amount a month". On narrow screens each row stacks as label and value.
  - Summary block: "Monthly total", "GST[ at 18%]", "Total a month incl. GST", "Security deposit", "Notice period", "Minimum term".
  - The {SPACE LINE}, in a bordered box so it can't be missed.
  - "Availability" (if any), then "Terms".
  - Footer: "Prepared by {preparer name} · Pulsebay".
- **States:**
  - **S-PR-LOADING:** "Loading proposal…"
  - **S-PR-ERROR:** "Couldn't load the proposal." + "Try again"
  - **S-PR-NOT-FOUND:** "Proposal not found"
  - **S-PR-NOPERM-LANDLORD:** as S-P-NOPERM-LANDLORD
  - **S-PR-NOT-READY** (draft needing approval, waiting, rejected, withdrawn, discarded, or replaced before sending): `Empty` "This version can't be printed" with the body "Only a version that's ready to send, or already sent, can be printed. {Get approval first. | Open the latest version.}" and the link "Back to proposal"
  - **S-PR-READY**
  - **S-PR-EXPIRED-NOTE** (screen only, not printed): "This version expired on {date}. To send it again, make changes and send a new version."
  - **S-PR-BAD-DATE** (unsent version, date missing or out of range): it falls back to today + {30} and shows (screen only): "The valid-until date was missing or out of range, so {date} is used. Go back to change it."
- **Phone:** readable at 390 px with no horizontal scroll; the toolbar button is 44 px; the browser's print or share sheet does the rest.

---

## 11. Accessibility acceptance criteria (proposed to the planner)
- **AC-U1 Labels.** Every text box, number box, date and drop-down is a single control inside `Field`'s `<label>`: "Location", "Service", "Quantity", "Price per {unit} a month (₹)", "Security deposit (₹)", "Notice period (months)", "Minimum term (months)", "Availability note (optional)", "Prices valid until", "Why it's worth it", "Note (optional)", "What did they agree to?", "Why", "Note", "Why (optional)", "Why you're withdrawing", "Proposal text". Each builder line is a `role="group"` with `aria-labelledby` its "Line {i}" heading, so repeated labels are told apart. The version picker and every status panel's actions are `role="group"`s labelled by a visible heading. No `<label>` wraps more than one control.
- **AC-U2 No colour-only meaning.** Every version status (§0.1), approval status and line result shows its word and an icon. "below tariff", "above tariff", "less", "more", "shorter", "longer", "Needs approval", "Expired" and "Overdue" are words. A unit test renders each status and line result and checks the text.
- **AC-U3 Focus.** Every sheet follows 04's AC-U3 (`Sheet` FR-5): focus in on open, trapped, Escape closes only the top sheet and not while busy, and focus returns to the opener. In addition:
  - "Add a line" moves focus to the new line's "Location".
  - "Remove line {i}" moves focus to the next line's heading, else the previous one's, else "Add a line".
  - A save attempt with errors moves focus to the first field in error.
  - A route change (new proposal saved, version started, version picked) moves focus to the page `h1`.
  - After "Mark as sent", accept, decline, withdraw or discard, focus goes to the status panel heading.
- **AC-U4 Keyboard.** Every action works by keyboard alone in visual order with a visible focus ring. Enter in a single-line field doesn't submit or save (no implicit form submit). Enter in a `Textarea` adds a new line.
- **AC-U5 Announcements.** Success messages use the toast live region. The summary's approval line is `aria-live="polite"` and changes only when needed/not-needed flips. Blocking refusals in sheets and on the page (S-ED-NOT-DRAFT, S-ED-DRAFT-CHANGED, S-ED-TARIFF-CHANGED, S-ASKP-ERROR coded cases, S-MS-ERROR coded cases, S-MC-EXISTS) have `role="alert"`. Field errors are tied to their control with `aria-describedby` and `aria-invalid`.
- **AC-U6 Phone (390 × 844).** The lead page Proposals card, the builder, the proposal page, every 05 sheet, the approval card with a proposal line, and the printable page have no horizontal scroll. Every button and link-button is at least 44 px tall, including the sheet's × (already `size-11` below `md`), "Remove line", the version pills, quiet buttons ("Try again", "Make changes", "Use the tariff deposit", which must not use 04's `h-8` below `md`) and the print toolbar. Number fields open a numeric keyboard (`inputMode`). This is covered by the e2e phone project (intent metric 5: the super admin approves at phone size).
- **AC-U7 Structure.** One `h1` per page ("New proposal", "Proposal {ref}", "Proposal" on the refusal). Sections are `h2`s; lines are `h3`s. Dates are `<time dateTime=…>`. The printable page's tables have `th scope="col"` and the page has a meaningful `document.title`.
- **AC-U8 Disabled controls explain themselves.** Every disabled button has a visible line saying why: "Add a reason of at least 10 characters to send.", "Save your changes first, so the client gets what's saved.", "To change it, withdraw the request first.", "A proposal can have up to 20 lines…", "Add a note to save.", "Pick a reason.", "Pick a location first.".
- **AC-U9 Refusals, not blanks.** A landlord on any proposal route sees S-P-NOPERM-LANDLORD (no spinner left running, no empty page, no data request needed). A missing proposal or version shows S-P-NOT-FOUND. A closed lead shows S-ED-LEAD-CLOSED or the closed-lead panel text.
- **AC-U10 Client text has no internal facts.** A unit test of the text builder (§10) with made-up data, including a below-tariff line, checks that the output contains the {SPACE LINE} with the date, and none of: "tariff", "approval", "approved", "discount", "exception", "below", the request reason, the lead ref, or any tariff price that differs from the offered price.
- **AC-U11 Money and number input.** Price and deposit fields accept "3500", "3,500" and "₹3,500" (`toPaise`). A bad value shows the field error in words. Paise never show unless the amount has them.
- **AC-U12 No reservation wording.** A unit test over the copy-text output and the rendered S-P-SENT, S-P-ACCEPTED, S-L-ACCEPTED and accepted-sheet text checks that "Space isn't reserved until the security deposit is received" (or the {SPACE LINE}) is present, and that none of "reserved for you", "booked", "held for", "blocked for", "confirmed space" or "your space" appears.
- **AC-U13 Copy fallback.** When `navigator.clipboard.writeText` is missing or rejects, S-CT-FALLBACK opens with the full text selected; no error toast is shown.

---

## 12. Lead-history notes and refusal texts (designer's wording; the architect decides where they're built)
**History notes** (`lead_activities`, kind "update"):
- "Proposal {ref}, version {n}: asked {deciders} for approval: {reason}"
- "Proposal {ref}, version {n} approved by {decider}: {reason}"
- "Proposal {ref}, version {n} rejected by {decider}: {reason}"
- "Approval request for proposal {ref}, version {n} withdrawn: {reason}"
- "Approval request for proposal {ref}, version {n} closed without a decision because the lead was {won | lost}"
- "Approval for proposal {ref}, version {n} voided: {void reason}"
- "Proposal {ref}, version {n} marked sent. Valid until {date}. Next follow-up {date}.[ {note}]"
- "Proposal {ref}, version {n} accepted: {note}"
- "Proposal {ref}, version {n} declined ({lost reason label}[: {detail}]): {note}"
- "Proposal {ref} discarded[: {reason}]" / "Proposal {ref}, version {n} discarded[: {reason}]"
- Saving a draft and starting a version write no note (too noisy); the proposal itself keeps those dates.

**Refusals the screens tell apart** (suggested codes; the architect names them):
- version_not_draft: "{name} already {asked for approval of | marked as sent} this version at {time}, so it can't be changed. Your changes weren't saved."
- draft_changed: "{name} saved changes to this draft at {time}. Your changes weren't saved. See the latest, then make your changes again."
- tariff_changed: "The tariff for {service} at {location} changed on {date}. See the latest prices before saving."
- approval_waiting_exists: "{requester} already asked for approval of this version."
- approval_not_needed: "This version is at tariff now, so it doesn't need approval. Close this, then copy or print it and mark it sent."
- approval_needed: "This version needs an approval before it can be sent. {deciders} haven't approved it, or the approval was cancelled."
- already_sent: "{name} already marked this version sent at {time}. Nothing was changed."
- not_latest_version: "Version {m} is newer, so this version can't be {sent | changed}."
- valid_until_out_of_range: "Pick a valid-until date between {tomorrow} and {max}."
- proposal_expired: "This version expired on {date}, so it can't be accepted. Make changes to send a new version."
- outcome_recorded: "{name} already recorded "{accepted | declined}" for this version at {time}. Nothing was changed."
- draft_exists: "{name} already started version {n+1} at {time}."
- lead_closed (reused from 04; new text for proposals): "This lead was closed, so the proposal can't be sent. Reopen the lead first."
- below_min_quantity: "The minimum for {service} is {n} {units}." · below_min_term: "The minimum term for {service} is {n months}."
- line_not_offered: "{service} at {location} isn't offered any more. Remove this line."
- Everything else: an ordinary `ErrorNote` with the generic copy given for each state.

---

## 13. What the architect must support (open questions for the architect)
1. **A per-version read model** (a view, `security_invoker`, staff only, no landlord rows) with:
   - the proposal id, ref and lead id;
   - the version number and the worked-out status (§0.1, including replaced and expired, from `today_ist()`);
   - the preparer (name), created and last-saved times and who saved last (S-ED-DRAFT-CHANGED);
   - the request id and its 04 status, requester, decider, reasons and times; the void time and reason;
   - sent at and by, valid until, the stored follow-up plan dates;
   - the outcome, its note, lost reason and detail, and who and when;
   - discarded by, when and why;
   - the monthly total, GST and total incl. GST (paise), deposit, notice months, minimum term, availability note, and the standard-terms snapshot.
   Also a per-lead list for the Proposals card, holding the latest version plus the latest **sent** version (the "Client has version {m}" line), and a per-lead flag for "a proposal request is waiting" (the Won/Lost sheet line). `lead_overview` stays frozen (04 change 4).
2. **Per-line data:**
   - service name, unit word (`price_basis`) and location name;
   - the location's address, amenities, `maps_url` and `photos_url`;
   - the tariff id and `effective_from`, tariff price, GST %, deposit kind/months/paise, notice months, minimum quantity, minimum commitment and capacity note;
   - quantity and offered price.
3. **Today's tariff for the builder:** a read (view or function) giving, per active location × active long-term service, the effective tariff (the location's own price over the all-locations price) with the fields above, so the builder can fill lines without guessing.
4. **One open draft per proposal**, and "start version n+1" copying the latest version and re-pricing as §7.5 describes (at-tariff lines follow today's tariff; own prices stay). Refusal draft_exists.
5. **Optimistic check on saving a draft** (a version stamp or `updated_at`), so two people editing one draft get S-ED-DRAFT-CHANGED rather than a silent overwrite.
6. **Tariff change between opening and saving:** decide whether saving re-prices on the server and refuses with tariff_changed, or the builder simply re-reads on load. The UX supports either (S-ED-TARIFF-CHANGED).
7. **Valid-until is chosen at sending, not stored on a draft.** "Mark as sent" takes `p_valid_until` (range tomorrow to today + 120) and stores it with the send date and the plan (2, 5, 10, 20 at that moment). Copy and print take the date from the page.
8. **04 texts that are extension-only today** and would be wrong for proposal requests:
   - `withdraw_approval`'s note "Extension request withdrawn: …";
   - `decide_approval`'s notes "Extension until … approved by …" and "Extension request rejected by …";
   - the won/lost trigger's "Extension request closed without a decision …".
   05 needs the §12 proposal wording for these. Replacing 04 functions in 05's migration is the architect's call; the UX only needs the right text.
9. **The 04 approval card needs the proposal ref** for "Proposal {ref}, version {n}". `approval_overview` has `target_id` (the proposal id) and `target_version`, but no ref. Appending a column to `approval_overview` may hit the same rerun problem as `lead_overview` (04 T4), so a client-side join to the proposal view may be safer. The architect decides.
10. **A pure web text builder** (`proposalText(version, validUntil)`) shared by "Copy text" and the printable page, unit-tested (AC-U10, AC-U12). The builder owns it; it needs the location details in item 2 and the preparer's name.
11. **The proposal-level deposit** across several lines (question D-1): the sum of each line's tariff deposit, computed on the rule Sankar picks, with `tariff_months` set in 04's terms only when every line uses a months deposit with the same months. **The notice** across lines: the longest tariff notice. **The minimum term:** the longest minimum commitment.
12. **Voiding** (N8) when an approved, unsent version is replaced or discarded, with the void reasons in §9.4, from 05's own `require()`-guarded function.
13. **Approval carry-over** for an availability-note-only change (question D-2), if Sankar picks it.
14. **The lost-reason list** is reused for "Declined" (`ref_items` list `lost_reason`, active only).
15. **Staff can read `settings`** for `proposal_validity_days`, `followup_days_after_proposal` and `proposal_terms` (the builder previews the plan dates and terms).

---

## 14. Functional questions for Sankar (each with a recommendation)
- **D-1. What is the "tariff deposit" when a price is below tariff?** Tariff deposits are in months of rent (for example 2 months).
  - **Recommend:** months × the **offered** rent. A discounted proposal's deposit falls in line with its rent, and only a deposit changed on its own counts as a deposit change. The price approval already covers the lower rent.
  - Alternative: months × the **tariff** rent. Then every discounted proposal also shows a "deposit higher than 2 months' rent" to the client, or needs a deposit approval to bring it down.
- **D-2. A change only to the availability note on an approved, unsent version.** You decided a note change needs no approval (Q9), but a new version normally needs its own approval when it's below tariff.
  - **Recommend:** the approval carries over to the new version when prices, deposit, notice and term are unchanged, so a note fix doesn't go back to the queue. This depends on the architect confirming it fits 04's one-approval-per-version rule.
  - Alternative (simpler build): every new version of a below-tariff proposal is asked again.
- **D-3. The fixed availability line.** Your sentence is used word for word.
  - **Recommend** adding a third sentence: "A confirmation, purchase order or token payment doesn't reserve space." It matches your ruling and heads off "but we confirmed" disputes.
  - Alternative: your two sentences only.
- **D-4. A rejected or withdrawn version.** The intent says withdrawing "returns the version to draft", but it also says a version sent for approval is frozen (success metric 3).
  - **Recommend:** it stays frozen. The page offers "Ask again" (same version, new reason) or "Make changes" (version n+1). Version numbers may skip in the client's eyes (they might get version 3 first), which is harmless.
  - Alternative: it becomes an editable draft again under the same number. That conflicts with metric 3.
- **D-5. After "Accepted", can staff make changes?**
  - **Recommend no:** accepted is final for that proposal. A changed deal is a new proposal. After "Declined", "Make changes" is allowed (a revised offer).
  - Alternative: allow "Make changes" after accepted too.
- **D-6. Two existing screens and tests change.** Both need your OK, because they edit existing test assertions:
  - (a) remove "Proposals" from Home's "Coming in the next releases" (it ships now);
  - (b) reword the staff refusal on `/approvals` to mention proposals (§9.6).
  - **Recommend yes to both.**
- **D-7. No outcome after expiry.** Once a version expires, it can't be marked accepted or declined; staff send a new version or close the lead as lost.
  - **Recommend yes**, as the intent says for "accepted", extended to "declined" to keep one rule.
  - Alternative: allow "Declined" after expiry for the record.
