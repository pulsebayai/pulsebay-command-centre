# 04 Approvals queue: UX flows & screens (draft for spec.md)
Author: sdlc-designer · Status: draft (Stage 2; the orchestrator merges this into spec.md) · Date: 2026-12-10
Source: intent.md (approved 2026-12-10; Q1–Q9 recommendations confirmed, Q7 = b). Existing UI: `web/src/shared/ui.tsx`, `staff/Layout.tsx`, `staff/pages/Home.tsx`, `staff/leads/LeadDetail.tsx`, `staff/leads/LeadsPage.tsx`, `staff/auth/Reverify.tsx`, `staff/pages/Team.tsx`, `staff/settings/SettingsPage.tsx`.

This section describes screens, states and copy only. Data is described in plain terms; the architect owns the model, functions and RLS. Needs and questions are listed at the end.

## 0. Conventions used here
- **State IDs** (`S-…`) name each state so the tester can turn it into a unit or e2e check. Copy in "quotes" is exact. `{braces}` are filled from data.
- **Names in copy.** `{deciders}` means the active super admins who can decide this request, joined with "or" (for example "Sankar or Raja"). If the requester is a super admin, it is the other super admin only (for example "Raja"). Names come from the team list staff can already read (`usePeople`); full name, else email.
- **Dates** use `fmtDate` ("2 Jan 2027") and `fmtDateTime` ("3 Dec 2026, 4:10 pm"), India time.
- **Working days** skip Sundays and the holidays list (same rule as follow-ups). "Waiting" counts working days from the day the request was sent.
- **UI kit only:** `Card`, `Badge`, `Button`, `Field`, `Input`, `Textarea`, `Pills`, `Sheet`, `Spinner`, `Empty`, `ErrorNote`, `PageTitle`, toasts and `useFresh` ("Confirm it's you"). No new colours. Sheets are bottom sheets on phones and centred dialogs on larger screens (existing `Sheet`).
- **Status words.** Every status shows a word and an icon, never colour alone:

| Status | Badge text | Badge tone | Icon (lucide) |
|---|---|---|---|
| waiting | "Waiting" | amber | `Hourglass` |
| waiting and overdue | "Overdue" (shown next to "Waiting") | red | `AlertTriangle` |
| approved | "Approved" | green | `CheckCircle2` |
| rejected | "Rejected" | red | `XCircle` |
| withdrawn | "Withdrawn" | grey | `Undo2` |
| no longer needed | "No longer needed" | grey | `MinusCircle` |

- **Request types** (label shown everywhere): lead extension → "Lead extension"; price exception → "Price exception"; deposit change → "Deposit change"; notice period (Q8, allowed type only) → "Notice period". Only "Lead extension" can be raised from a screen in 04.

## 1. Where things live
| Who | Navigation | Home | Lead page | `/approvals` |
|---|---|---|---|---|
| Super admin | "Approvals" item with a count | "Approvals" card (Waiting for your approval, Overdue) and "My requests" | Ask, withdraw, history; no approve or reject here | Full queue: approve, reject, withdraw |
| Staff | no Approvals item | "My requests" | Ask, withdraw (own requests), history | Refusal screen (S-Q-NOPERM-STAFF) |
| Landlord | no Approvals item | nothing new | Refusal screen (S-L-NOPERM-LANDLORD) | Refusal screen (S-Q-NOPERM-LANDLORD) |

Decisions are made only on `/approvals`. The lead page links there for super admins ("Decide in Approvals"), so there is one place where the "Confirm it's you" check and the "already decided" handling live.

## 2. Flow A: ask for more time on a flagged lead (any staff user, any open flagged lead)
1. A staff user opens a lead flagged "Close or extend". The flag banner offers **"Ask for more time"** next to the existing Lost button.
2. The sheet "Ask for more time" opens. They pick a date up to 30 days ahead and give a reason.
3. **"Send request"** → the sheet closes, the toast says "Request sent to {deciders}", and the banner changes to "Waiting for a decision".
4. The lead stays flagged and fully workable (log contacts, move follow-ups, close as lost) while it waits.
5. A super admin decides it in `/approvals` (Flow C). The requester sees the result on the lead page and in "My requests" on Home.

### A1. Flag banner on the lead page (replaces today's banner copy)
The banner keeps its look (Flag icon, heading "Close or extend"). Its body depends on the extension state:

| State | Banner body | Actions in the banner |
|---|---|---|
| **S-L-FLAG** flagged, nothing waiting, no previous request | "{4 attempts without a reply \| No reply for 32 days}. Close it as lost with a reason, or ask {deciders} for more time if there's a real chance." | "Ask for more time" (outline) |
| **S-L-FLAG-AFTER-REJECT** flagged, latest request rejected | Same first line, then: "Your last request was rejected by {decider} on {date}: "{decision reason}"" (when someone else asked: "The last request, from {requester}, was rejected by …") | "Ask again" (outline) |
| **S-L-FLAG-AFTER-EXTENSION** flagged again after an approved extension ended | "The extension until {end date} has ended and there's still no reply. Close it as lost, or ask for more time again." | "Ask for more time" (outline) |
| **S-L-WAITING** flagged, a request is waiting | "{reason line}. {requester} asked {deciders} for more time until {end date} on {sent date}. Waiting {n working days}." Overdue adds the "Overdue" badge and: "It has waited longer than 3 working days." | "Withdraw request" (ghost; only for the requester and super admins). Super admins also get "Decide in Approvals" (quiet link to `/approvals`), except on their own request. |

Remove the old sentence "Super-admin extensions arrive with the approvals queue."

### A2. Extended lead (not flagged)
**S-L-EXTENDED.** Where the flag banner used to be, a calm info strip (border `line`, white, `CalendarCheck` icon):
- Heading: "Extended until {end date}"
- Body: "Approved by {decider} on {date}: "{decision reason}". The lead isn't flagged until then. Unanswered attempts are counted again from {approval date}."
- No actions. The lead still needs a next follow-up date, which works as today.

### A3. Sheet "Ask for more time"
- **Title:** "Ask for more time"
- **Intro text:** "{deciders} will decide. Until then the lead stays flagged, and you can keep working it as normal."
- **If the requester is a super admin:** an extra line: "You can't approve your own request, so {other super admin} decides this one."
- **Field "Keep it open until"** (one date `Input`, wrapped by its `<label>`). Min tomorrow; max today + `close_or_extend_silent_days` (30). Default: the max. Hint: "Up to 30 days from today (latest {max date}). Pick an earlier date if you expect an answer sooner."
- **Field "Why it's worth keeping"** (one `Textarea`, 3 rows). Placeholder: "e.g. They're waiting for budget sign-off at their board meeting on 20 Dec". Hint: "Required. {deciders} see this when they decide."
- **Footer:** "Cancel" (outline) · "Send request" (primary). "Send request" is disabled until there is a valid date and a reason of at least 10 characters. While disabled because of the reason, the hint reads "Add a reason of at least 10 characters to send." (text, not only a greyed button).
- **States:**
  - **S-ASK-IDLE:** as above.
  - **S-ASK-SENDING:** "Send request" busy (spinner), fields read-only.
  - **S-ASK-SUCCESS:** the sheet closes; toast "Request sent to {deciders}"; the banner shows S-L-WAITING; the History timeline and the Extensions card gain the new entry.
  - **S-ASK-ERROR** (ErrorNote inside the sheet; entries stay as typed):
    - another request is already waiting: "{requester} already asked for more time on this lead. Withdraw that request first if it needs changing." The sheet offers "Close"; the page refreshes to S-L-WAITING.
    - the lead is no longer flagged (for example a reply was just logged): "This lead isn't flagged any more, so it doesn't need more time."
    - the lead was closed meanwhile: "This lead was closed, so it can't be extended."
    - the date is out of range (server check): "Pick a date between tomorrow and {max date}."
    - anything else: "Couldn't send the request. Check your connection and try again." (plus the server's friendly message if any).

### A4. Withdraw (requester or super admin, waiting requests only)
- Trigger: "Withdraw request" on the lead banner, in the Extensions card row, or "Withdraw" on the queue card.
- **Sheet title:** "Withdraw request"
- **Text:** "The request for more time until {end date} closes without a decision. You can ask again later."
- **Field "Why you're withdrawing"** (one `Textarea`, required, at least 3 characters). Placeholder: "e.g. They replied, so the lead isn't silent any more".
- **Footer:** "Keep it" (outline) · "Withdraw request" (danger).
- **S-WD-SUCCESS:** toast "Request withdrawn"; the request shows "Withdrawn" everywhere; the banner returns to S-L-FLAG (or no banner if the lead isn't flagged).
- **S-WD-ALREADY-DECIDED:** in-sheet note (`role="alert"`): "{decider} already {approved | rejected} this request at {time}, so it can't be withdrawn." The footer becomes "Close"; the page refreshes.
- **S-WD-ERROR:** "Couldn't withdraw the request. Try again."
- Withdrawing needs no fresh authenticator code (it decides nothing).

## 3. Lead page: "Extensions" card and history
A new card in the right-hand column, under "Owner", on every lead (open or closed).

- **Heading:** "Extensions". Sub-line: "No extensions yet" / "Extended once" / "Extended {n} times" (approved requests only).
- **List:** every request for this lead, newest first. Each row:
  - status badge (table in §0) and the type label;
  - "More time until {end date}";
  - "Asked by {requester} · {sent date-time}", then the reason in quotes;
  - when decided: "{Approved | Rejected} by {decider} · {date-time}", then the decision reason in quotes;
  - when withdrawn: "Withdrawn by {person} · {date-time}", then the reason;
  - when no longer needed: "Closed without a decision: the lead was {won | closed as lost} on {date}."
  - Waiting rows show "Waiting {n working days}" and, when over 3, the "Overdue" badge.
  - On a waiting row: "Withdraw" (quiet) for the requester and super admins.
- **States:**
  - **S-EXT-LOADING:** `Spinner` with "Loading requests…"
  - **S-EXT-EMPTY:** "No extension requests yet." Under it, on an open flagged lead: "Ask for more time from the Close or extend note above." On other leads: "You can ask for more time when a lead is flagged Close or extend."
  - **S-EXT-ERROR:** "Couldn't load extension requests." with a "Try again" quiet button. The rest of the lead page still works.
  - **S-EXT-LIST:** as above.
- **Lead history timeline.** Each step also appears in the existing History list as an "Update" entry, so the lead's story reads in one place. Proposed note text (the architect decides where the text is made):
  - "Asked for more time until {end date}: {reason}"
  - "Extension until {end date} approved by {decider}: {reason}"
  - "Extension request rejected by {decider}: {reason}"
  - "Extension request withdrawn: {reason}"
  - "Extension request closed without a decision because the lead was {won | lost}"

### "No longer needed"
**S-L-NOLONGER.** When a lead with a waiting request is won or lost, the request shows "No longer needed" on the lead, in the queue's Decided list and in "My requests". The Won and Lost sheets get one extra line when a request is waiting: "The waiting request for more time will close as no longer needed." Reopening the lead does not bring the request back.

### Landlord on a lead URL
**S-L-NOPERM-LANDLORD.** Today a landlord who opens `/leads/{id}` sees "Lead not found". Proposed: `Empty` with "Leads are for the Pulsebay team" (same wording pattern as Settings), and a "Back to Home" link. [Planner to confirm this is in scope; it's one line in LeadDetail, which 04 already touches.]

## 4. Flow C: the super-admin queue (`/approvals`)
1. A super admin sees "Approvals 3" in the navigation, or the Home card, and opens `/approvals`.
2. "Waiting" shows requests oldest first. Each card says what is asked, why, by whom, for which lead and how long it has waited.
3. **"Approve"** or **"Reject"** opens the decision sheet. A reason is required.
4. If their authenticator code is older than 10 minutes, "Confirm it's you" opens on top. After the code, the decision is saved.
5. The card leaves "Waiting" and appears under "Decided". The navigation and Home counts drop by one.

### C1. Page layout
- **PageTitle:** "Approvals". Sub: "Requests that need a super admin's decision. Either of you can decide, but not your own requests."
- **Filter** (`Pills` in a group labelled "Show"): "Waiting ({n})" · "Decided". Default "Waiting".
- **Waiting list:** oldest first, all types. One `Card` per request:
  - **Heading line (h2):** type label, then the target: for an extension, the lead title linked to `/leads/{id}` ("Priya Raman · Acme Labs"), with the ref ("LD-0042") in grey.
  - **What is asked:**
    - extension: "More time until {end date} ({n} days from today)". Below it, why the lead is flagged: "{4 attempts without a reply | No reply for 32 days}" and "Extended {n} times before" (or "No extensions before").
    - price exception, deposit change, notice period: the Commercial effect block (C4).
  - **Reason:** "Reason" label, then the requester's text.
  - **People:** "Asked by {requester} · Lead owner {owner}". When they are the same person: "Asked by {requester} (lead owner)".
  - **Waiting:** "Sent {date-time} · Waiting {n working days}" ("Waiting since today" on day 0, "Waiting 1 working day"). When over 3 working days: the "Overdue" badge with `AlertTriangle`, and the line ends "— overdue".
  - **Actions** (a group labelled by the heading): "Approve" (go) · "Reject" (outline) · "Withdraw" (quiet, right-aligned).
  - **Own request (S-Q-OWN):** no Approve or Reject. Instead, a note with `Info` icon: "This is your request. You can't approve your own requests, so {other super admin} decides it." "Withdraw" stays.
  - **Lead no longer flagged (S-Q-NOT-FLAGGED):** if the lead has had a reply since the request was sent, a note: "This lead isn't flagged any more: {a reply was logged on {date}}." Approve still works (see open question P-2).
  - **Date passed (S-Q-DATE-PASSED):** if the end date asked for is today or earlier, "Approve" is disabled and a note says: "The date asked for ({end date}) has passed, so approving it would change nothing. Reject it with a reason; {requester} can ask again." (See open question P-3.)
- **Decided list:** newest decision first, 50 at a time, with "Show more". Each row (compact, no actions): status badge, type, target link, "Asked by {requester} · {sent date}", "{Approved | Rejected | Withdrawn} by {person} · {date-time}" or "No longer needed: the lead was {won | lost}", and the decision reason. Time to decision: "Decided after {n working days}".

### C2. Page states
- **S-Q-LOADING:** `Spinner` with "Loading approvals…"
- **S-Q-ERROR:** `ErrorNote` "Couldn't load approvals." and an outline "Try again" button.
- **S-Q-EMPTY-WAITING:** `Empty` title "Nothing waiting for a decision". Body: "New requests from the team show up here, oldest first."
- **S-Q-EMPTY-ONLY-OWN:** every waiting request is the viewer's own: the list shows those cards (S-Q-OWN) and, above them, "Nothing waiting for your decision. Your own requests are below; {other super admin} decides them."
- **S-Q-EMPTY-DECIDED:** `Empty` title "No decisions yet". Body: "Approved, rejected and withdrawn requests are kept here."
- **S-Q-LIST:** as C1.
- **S-Q-NOPERM-STAFF:** `Empty` title "Only super admins decide approvals". Body: "You can ask for more time on a flagged lead from the lead's page, and follow your requests under My requests on Home." Action: link "Go to Home".
- **S-Q-NOPERM-LANDLORD:** `Empty` title "Approvals are for the Pulsebay team". Action: link "Go to Home".
- **Phone (S-Q-PHONE):** cards are full width; the lines stack; "Approve" and "Reject" sit side by side at the bottom of each card, each half the width and 44 px tall; "Withdraw" goes under them as a quiet link. No horizontal scroll at 390 px. Decision sheets are bottom sheets.

### C3. Decision sheet (Approve or Reject)
- **Title:** "Approve request" / "Reject request"
- **Summary block** (read-only, top of the sheet): type label; lead title and ref; "More time until {end date}" (or the commercial effect); "Asked by {requester}"; their reason in quotes.
- **Field** (one `Textarea`, required, at least 3 characters):
  - approve: label "Reason for approving"; hint "Shown on the lead and kept in the audit log."; placeholder "e.g. Budget sign-off is real; worth two more weeks".
  - reject: label "Reason for rejecting"; hint "{requester} sees this on the lead page."; placeholder "e.g. No reply in 6 weeks; close it and set a check-back date".
- **Footer:** "Cancel" (outline) · "Approve" (go) or "Reject" (danger). Disabled until the reason is filled in, with the hint "Add a reason to {approve | reject}." shown.
- **Flow on submit:**
  1. **S-DEC-CHECK:** `useFresh()` runs first. If the code is older than the limit, **"Confirm it's you"** (the existing sheet, unchanged copy) opens on top of the decision sheet.
     - Cancel there (**S-DEC-CODE-CANCELLED**): back to the decision sheet with the reason still typed. No toast and no error.
     - A wrong code shows the existing "That code didn't match. Enter the one showing now."
  2. **S-DEC-SAVING:** the button is busy and the reason is read-only.
  3. **S-DEC-SUCCESS:** the sheet closes and the card leaves Waiting. Toasts:
     - approve (extension): "Approved. {lead title} isn't flagged until {end date}."
     - reject: "Rejected. {requester} will see your reason on the lead."
  4. **S-DEC-ALREADY-DECIDED:** the other super admin got there first. In place of the field, a note (`role="alert"`, `Info` icon): "{decider} already {approved | rejected} this request at {time}: "{their reason}". Nothing was changed." The footer becomes "Close". Closing refreshes the list, and the card shows under Decided.
  5. **S-DEC-ALREADY-CLOSED:** withdrawn or no longer needed meanwhile: "This request was withdrawn by {person} at {time}. Nothing was changed." / "This request closed because the lead was {won | lost}. Nothing was changed." Footer "Close".
  6. **S-DEC-SELF:** if the server refuses a self-decision (for example the request was re-assigned or two tabs were open): "You can't decide your own request. {other super admin} decides it." Footer "Close".
  7. **S-DEC-STALE-CODE:** the server says the code isn't fresh (clock edge): the sheet re-runs step 1 once, keeping the reason. If it fails again: "Your authenticator check expired. Press {Approve | Reject} again to enter a new code."
  8. **S-DEC-ERROR:** "Couldn't save the decision. Check your connection and try again." The reason stays typed.

### C4. Commercial effect block (price exception, deposit change, notice period)
Built and tested in 04 with made-up data; no screen raises these until 05. It shows each changed line as words, not as colour.

Desktop: a small two-column list per line. Phone: label above value.

| Line type | Line 1 | Line 2 |
|---|---|---|
| Price below tariff | "{service} at {location}: Tariff {₹4,000} {per seat} a month → Requested {₹3,500} {per seat} a month" | "{₹500} less {per seat} a month · 12.5% below tariff" and, if seats > 1, "{₹3,000} less a month across {6} seats" |
| Deposit different | "Deposit: Tariff {₹24,000} ({2 months}) → Requested {₹12,000} ({1 month})" | "{₹12,000} less than the tariff deposit" (or "more than") |
| Notice shorter | "Notice: Tariff {60 days} → Requested {30 days}" | "{30 days} shorter than the tariff" |

- The arrow is decorative (`aria-hidden`); screen readers hear "changed to".
- Percentages are rounded to one decimal place; amounts use `rupees()` (paise in).
- **Several lines:** one row per line, then "Overall: {₹4,500} less a month than tariff ({8.3}%)". 05 decides whether the overall line is used.
- **States for tests (made-up data):** **S-CE-PRICE-ONE** one price line below tariff; **S-CE-PRICE-MANY** three lines, one at tariff (shown as "At tariff", no difference); **S-CE-DEPOSIT-LOWER**; **S-CE-DEPOSIT-HIGHER**; **S-CE-NOTICE**; **S-CE-MISSING** (tariff not found for the date): "Tariff not found for {service} at {location} on {date}. Check Settings → Tariffs before deciding."; **S-CE-PHONE** at 390 px with no horizontal scroll.
- The proposal reference ("Proposal {ref}, version {n}") slot is left for 05.

## 5. Home
Landlords see no new cards. Order: "Your leads" (existing), then "Approvals" (super admins), then "My requests", then "Coming in the next releases".

### H1. "Approvals" card (super admins only)
- **Heading:** "Approvals", with link "Open approvals →" to `/approvals`.
- **Tiles** (same style as "Your leads"): "Waiting for your approval" (count of waiting requests the viewer may decide; own requests excluded) and "Overdue" (those waiting over 3 working days). The number is red only when above 0, and the label always says what it is.
- **S-H-APPROVALS-LOADING:** numbers show "–".
- **S-H-APPROVALS-EMPTY:** both tiles "0", and the line "Nothing waiting for you."
- **S-H-APPROVALS-ERROR:** tiles replaced by "Couldn't load approvals." and a "Try again" quiet button.

### H2. "My requests" card (anyone who has asked; staff and super admins)
- Shows the viewer's waiting requests first (oldest first), then those decided in the last 14 days (newest first), 5 rows at most. Each row links to its lead. When there are more than 5, a last line says "{n} more. Open each lead to see its requests." (no separate page in 04).
- **Row:** status badge, lead title and ref, then:
  - waiting: "More time until {end date} · Waiting {n working days}" (+ "Overdue" badge when over 3);
  - approved: "Approved by {decider} · {date}. Extended until {end date}.";
  - rejected: "Rejected by {decider} · {date}: "{reason}"";
  - withdrawn / no longer needed: "Withdrawn · {date}" / "No longer needed: the lead was {won | lost}".
- **S-H-MINE-LOADING:** `Spinner` "Loading your requests…"
- **S-H-MINE-EMPTY:** "You have no requests waiting or decided in the last 14 days." (The card shows for all staff so they learn where requests appear.)
- **S-H-MINE-ERROR:** "Couldn't load your requests." + "Try again".
- **Phone:** rows stack; badge on its own line above the lead title.

### H3. "Coming in the next releases"
No change (the "Proposals" card already mentions approval).

## 6. Navigation
- Super admins only: a new item **"Approvals"** (`ClipboardCheck` icon) after "Leads" and "Enquiries", before "Settings".
- When the viewer has requests to decide, a count pill follows the label: "Approvals 3". The pill is white text on the existing nav, with the number as text. Accessible name: "Approvals, 3 waiting". At 0, no pill and the name is "Approvals".
- The count is the same number as the Home tile "Waiting for your approval". It refreshes after any decision, when the window regains focus, and every few minutes (architect to choose; see A-6).
- Staff and landlords: no item. Typing `/approvals` shows the refusal screens (S-Q-NOPERM-*).
- **Phone:** the nav already scrolls sideways; the Approvals item must be reachable, and the count must stay next to its label.

## 7. Accessibility ACs (proposed to the planner)
- **AC-U1 Labels.** Every text box, date and drop-down in the new sheets is a single control wrapped by `Field`'s `<label>`: "Keep it open until", "Why it's worth keeping", "Why you're withdrawing", "Reason for approving", "Reason for rejecting". The "Show" filter on `/approvals` is a `role="group"` with `aria-labelledby` (`Field` with `Pills`). Each queue card's actions are a `role="group"` labelled by the card heading. No `<label>` wraps more than one control.
- **AC-U2 No colour-only meaning.** Every status (Waiting, Overdue, Approved, Rejected, Withdrawn, No longer needed) shows its word and an icon. Overdue says "Overdue" and "— overdue". The commercial effect says "less"/"more", "below tariff" and "shorter" in words. Red numbers on Home tiles always sit next to a label. A unit test renders each status and checks the text is present.
- **AC-U3 Dialog focus.** When any new sheet opens, focus moves into it (the first field: the date in "Ask for more time", the reason elsewhere). Tab and Shift+Tab stay inside the open sheet. Escape closes it, except while saving. On close, focus returns to the button that opened it. If that button is gone (the card left the list after a decision), focus goes to the next waiting card's heading, or to the "Approvals" page heading when the list is empty. When "Confirm it's you" closes, focus returns to the decision sheet's Approve or Reject button. [The current `Sheet` doesn't move, trap or return focus. Meeting this needs a change to the shared `Sheet` in `ui.tsx`; see P-1.]
- **AC-U4 Keyboard.** Every action (ask, withdraw, approve, reject, filter, show more, links to leads) works with the keyboard alone, in visual order, with the visible focus ring. Enter in a reason box adds a new line; it doesn't submit.
- **AC-U5 Announcements.** Success messages use the existing toast live region. In-sheet outcomes that block the action (S-DEC-ALREADY-DECIDED, S-DEC-ALREADY-CLOSED, S-DEC-SELF, S-WD-ALREADY-DECIDED, S-ASK-ERROR) have `role="alert"`, so they're read out without moving focus.
- **AC-U6 Counts have words.** The nav item's accessible name is "Approvals, {n} waiting". Home tiles read as "{n} Waiting for your approval" and "{n} Overdue". Loading shows "–" with an accessible "Loading".
- **AC-U7 Structure.** `/approvals` has one `h1` "Approvals". Each request card has a heading naming the type and lead. Dates and times are in `<time dateTime=…>`.
- **AC-U8 Disabled buttons explain themselves.** When "Send request", "Approve" or "Reject" is disabled, a visible text line says what is missing ("Add a reason to approve.", "The date asked for has passed…").
- **AC-U9 Phone.** At 390 × 844, `/approvals`, the decision sheets, the lead page's flag banner and Extensions card, and both Home cards have no horizontal scroll. Every button is at least 44 px tall. Approve and Reject can be reached without zooming. This is covered by the e2e phone project (intent success metric 4).
- **AC-U10 Refusals, not blanks.** Staff on `/approvals` see S-Q-NOPERM-STAFF. Landlords on `/approvals` see S-Q-NOPERM-LANDLORD, and (if P-4 is accepted) S-L-NOPERM-LANDLORD on a lead URL. Neither sees an empty list or a spinner that never ends.

## 8. Data the screens need (plain terms, for the architect)
- **Per request:** type; the target lead (title, ref, owner); the end date asked for; reason; requester and when it was sent; status worked out as waiting, approved, rejected, withdrawn or no longer needed; who acted, when and why; for no longer needed, whether the lead was won or lost. For price, deposit and notice types: the tariff and requested values per line (paise, basis, seats, months, days), and the service and location names.
- **Waiting time** in working days (holidays aware) and an "overdue" yes/no against `escalation_working_days`. The browser can't see holidays the same way, so this is best worked out on the server.
- **Per lead:** is it extended and until when, by whom and why; the number of approved extensions; the latest request and its status; whether a request is waiting. The flag (`close_or_extend`) already takes the extension into account.
- **For the viewer:** how many waiting requests they can decide (excluding their own), and how many are overdue. Their own requests that are waiting or decided in the last 14 days.
- **The other super admins' names**, to fill `{deciders}`.
- **Distinguishable refusals** from the functions, so each maps to its copy: already decided (with who, when, decision and reason); already withdrawn or no longer needed; self-decision; code not fresh; another request already waiting; lead not flagged; lead closed; date out of range; not permitted.

## 9. Open questions
**For the architect**
- **A-1** Is there at most one waiting extension request per lead? The UX assumes yes (S-ASK-ERROR, first case).
- **A-2** Where is the activity-history note text (§3) made: in the database function or the screen?
- **A-3** Are waiting working days and "overdue" worked out on the server (recommended, holidays) and exposed on the request row or a view?
- **A-4** Can the decision functions return who decided, when, the decision and the reason when refusing with "already decided", so S-DEC-ALREADY-DECIDED needs no second read?
- **A-5** Is "no longer needed" written when the lead is won or lost (inside `mark_lead_won` / `close_lead_lost`), so the Won and Lost sheets' extra line is always true?
- **A-6** How the nav count refreshes: refetch on focus plus an interval (a suggested 2 minutes), or something else.

**For the planner (or Sankar, if functional)**
- **P-1** AC-U3 needs the shared `Sheet` to move, trap and return focus. That changes `web/src/shared/ui.tsx` and so affects every existing sheet (for the better). Is it in 04's scope, or should 04 meet AC-U3 only for its own sheets?
- **P-2** If a waiting extension's lead gets a reply and is no longer flagged, should the request close as "no longer needed" like won or lost? The intent names only won and lost, so the UX shows a note (S-Q-NOT-FLAGGED) and still allows approval. Recommend: keep as designed and let the decider choose.
- **P-3** If the end date asked for has passed before anyone decides, the UX disables Approve (S-Q-DATE-PASSED). The alternative is letting the approver set a new date, but that is "approving with changes", which the intent rules out. Recommend: keep as designed.
- **P-4** Landlord refusal on a lead URL (S-L-NOPERM-LANDLORD) instead of "Lead not found". It's one line in a file 04 already touches. Recommend: include.
- **P-5** "My requests" covers 14 days of decided requests, 5 rows at most. Confirm, or pick another window.
