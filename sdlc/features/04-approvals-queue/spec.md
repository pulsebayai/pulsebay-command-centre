# Spec: Approvals queue (04)
Intent: ./intent.md (approved 2026-12-10) · Status: approved (Sankar, 2026-12-10) · Authors: sdlc-architect (technical sections), sdlc-designer (UX flows & screens) · Date: 2026-12-10

> **Who owns what.** The architect owns the technical sections and FR-1. The designer owns "UX flows & screens", every piece of copy (including the database messages and lead-history notes in FR-1, which use the designer's wording), and AC-U1 to AC-U10. "Test strategy" is the tester's.
> **Gate (Sankar, 2026-12-10, "confirm all").** Every question below is answered as recommended (Q1–Q9), with trims (a)–(e) applied: no landlord lead-URL screen; the Decided list is fixed at the last 50; no "why flagged", "extended n times before" or S-Q-NOT-FLAGGED on queue cards; no S-CE-MISSING; C4 is tested at unit level only. The shared `Sheet` fix is in scope (FR-5), and planner gaps 1–6 are ACs (AC-20 to AC-25, plus audit rows in AC-5, AC-9 and AC-10). FR-1 is unchanged by the gate.
> **Locks.** 04 holds the schema lock ("approvals tables and lead_overview extension", claimed 2026-12-10 on `main`) for **exactly one migration**, FR-1. There is no architecture lock, so `architecture.md` changes are listed under "Proposed architecture changes".
> **FR-1 is proven.** It was run on Postgres 16.16 (container `postgres:16`), 2026-12-10, from `tests/shim.sql` plus every migration, with FR-1 last. Every migration was then run twice more with no error, and the full existing DB suite was run. The only failure was the expected policy-count check, and with its equally strict 38 → 40 update all 362 checks passed, including "the act aggregate runs once". A behavioural smoke run (made-up data, two-session race included) passed. Details are under FR-1 "Proof".
> **FR-1 amended at Stage 5 (architect, 2026-12-11; reviewer findings N4 and N5).** Before any hosted push, so it is amended in place and the builder copies the block again. Two functions change, nothing else: `decide_approval` locks the lead row before the request and refuses a decision on a lead that is no longer open (T8), and `working_days_between` is capped at 3,660 days and is no longer security definer (T9). `lead_overview`'s columns, every other object, every grant and all copy are unchanged. Re-proved on Postgres 16 (FR-1 "Proof", Stage 5 amendment).

## Design decisions (architect; technical, under Sankar's standing pre-approval)
- **T1. One table, `approval_requests`, with write-once decision columns guarded by a trigger.** I chose this over a separate append-only decisions table.
  - Request columns are frozen. The decision and the void are each written once, and delete and truncate are refused.
  - Status is worked out, not typed (principle 2): `approval_overview` derives `waiting`, `approved`, `rejected`, `withdrawn`, `no_longer_needed` or `voided`.
  - Why: one row lock (`select … for update`) gives "first decision wins". The audit trigger already records before, after and reason. The 05 check reads one row.
- **T2. The approved amounts are stored; the commercial-effect text is worked out.** `terms` (paise, months, names) is frozen with the request. The text comes from a pure web function (FR-3).
- **T3. New types are added later** by a migration that replaces the named constraints (`approval_type_known`, `approval_target_known`, `approval_commercial_shape`) and adds its own request function. The queue, decide, withdraw and the views don't change.
- **T4. `lead_overview` keeps exactly migration 4's columns.** Only `unanswered_attempts` and `close_or_extend` get new expressions, through a joined `ext` aggregate. The per-lead extension facts are in a new view, `lead_extension_state`.
  - Found in the proof: appending columns to `lead_overview` makes the second run of migration 4 fail ("cannot drop columns from view"), because every migration runs twice.
  - See also "Proposed architecture changes" item 4: this also affects the existing rule about adding lead columns.
- **T5. Won or lost closes waiting requests** through an `after update of stage` trigger on `leads`. `close_lead_lost` and `mark_lead_won` stay byte for byte as migration 4 made them, and 07's import is covered too.
- **T6. No `service_role` access to the new objects.** Every request writes a `lead_activities` note in the same transaction, and the e2e run scope already checks that table. `tests/grants.sql` stays unedited and green.
- **T7. Refusals the screens tell apart carry a code in the error hint.** A new internal helper, `refuse(code, message)`, raises `42501` with `hint = code`. PostgREST passes the hint to the client, and the web `rpc()` keeps it (FR-2). The message is the designer's copy, built in the database with names, India times and the decider's reason, so S-DEC-ALREADY-DECIDED needs no second read.
- **T8. Lock order: the lead row, then the request** (added at Stage 5, finding N4). Asking (`request_lead_extension`, lead `for update`) and marking a lead won or lost (the `update` of `leads`, then the `leads_close_waiting_approvals` trigger on its requests) already take the lead first. `decide_approval` now does the same: it reads the request's `lead_id` without a lock (the guard freezes it), takes the lead `for share`, then the request `for update`.
  - Effect: a decision and a won or lost close on the same lead never overlap. Whichever comes second waits; a decision that waited on a close then gets the AC-8 closed text (`approval_already_closed`), and a close that waited on a decision leaves the decided request alone (AC-10).
  - A decision on a request whose lead is no longer open is refused with the same closed text even if the request is somehow still waiting (any type, approve or reject). Before this, a reject went through and an approve got `lead_closed`.
  - No deadlock: `for share` lets two decisions on one lead run side by side, and is compatible with the `for key share` that `withdraw_approval`'s history note takes on the lead (withdraw locks only the request first). `void_approval` locks only the request.
  - Why: with only the request locked first, the outcome was already serial (the won/lost trigger must wait for the request lock), but only through the trigger's side effect. The explicit lead lock states the rule, covers the "lead closed, request still waiting" case, and costs one row lock.
- **T9. `working_days_between` is capped and runs as the caller** (added at Stage 5, finding N5). It counts at most 3,660 days (about ten years) after `p_from`, and it is no longer `security definer`.
  - The grant to `authenticated` stays: `approval_overview` is `security_invoker`, so its readers need EXECUTE. The web never calls it directly (no use in `web/src`).
  - It needs no privilege of its own: `is_working_day` (migration 3) is already `security definer` and granted to `authenticated`, so it reads `holidays` for any caller, as before.
  - No `is_staff()` or `aal2` gate inside it: DB checks and the metric-5 query call it as `postgres` (no claims), and the view rows it runs on are already filtered by RLS. An `aal1` caller can still call it directly; the cap bounds that call to 3,660 holiday look-ups (about 20 ms measured), and it reveals only what `is_working_day` already reveals.
  - A range longer than the cap returns the count for its first 3,660 days (over 3,000), so `overdue` stays true for anything that old.

## User stories & acceptance criteria
Stories:
- As a staff user, I want to ask for more time on a flagged lead that is worth keeping, so the flag means something again.
- As Sankar or Raja, I want one queue of waiting requests, each with its reason and commercial effect, so I can decide on any device and the decision is recorded.
- As the 05 builder, I want one documented check, "is this proposal version approved?".

All test data is made up (`@example.test`). Quoted copy is exact. `{date}` is `ist_date_text` ("2 Jan 2027"), and `{time}` is `ist_time_text` ("3 Dec 2026, 4:10 pm", India time). `{name}` is the full name, else the email.

### Functional (architect)
**AC-1 Ask for more time.** Given an open lead that `lead_overview` flags `close_or_extend`, when any active staff user or super admin (not only the owner) calls `request_lead_extension` with an end date from tomorrow up to `today + close_or_extend_silent_days` (IST) and a reason of 10–1,000 characters, then:
- one `approval_requests` row is `waiting`, with an `AP-NNNNN` ref, the requester, the reason, the time and `extend_until`;
- the lead history gains "Asked for more time until {date}: {reason}";
- `audit_events` has the insert with that reason, and `business_events` has `APPROVAL_REQUESTED`;
- `lead_extension_state.extension_waiting` is true, and the lead is **still flagged**.

**AC-2 Asking is refused**, nothing is written, and the hint code is set where shown:
- the lead is won or lost: "This lead was closed, so it can't be extended." (`lead_closed`);
- a request is already waiting: "{requester} already asked for more time on this lead. Withdraw that request first if it needs changing." (`approval_waiting_exists`);
- the lead isn't flagged, or is still extended: "This lead isn't flagged any more, so it doesn't need more time." (`lead_not_flagged`). This also means no further extension can be asked for before the current one ends (Q8);
- the date is today or earlier, or beyond the window: "Pick a date between tomorrow and {max date}." (`date_out_of_range`);
- the reason is under 10 characters: "Add a reason of at least 10 characters to send.";
- the caller is a landlord, disabled, `aal1`, or has no staff account: refused, with no hint.

**AC-3 Approve.** Given a waiting extension, when a super admin who is not the requester approves it with an authenticator code from the last 10 minutes and a reason of 3 characters or more, then:
- decision, reason, decider and time are recorded;
- `close_or_extend` is false on every day up to and including `extend_until`;
- `lead_extension_state.extension_active` is true and `extension_count` goes up by 1;
- the history gains "Extension until {date} approved by {decider}: {reason}";
- the audit row carries the reason, and `APPROVAL_APPROVED` is logged.

**AC-4 The flag comes back.** Given an approved extension:
- from `extend_until + 1`, the lead is flagged again if it still meets a threshold;
- unanswered attempts count only after the later of the last reply and the approval time;
- days of silence still count from the last reply (or creation);
- for example, a lead silent since day 0, extended on day 31 until day 45, is unflagged on days 31–45 and flagged on day 46 (Q1, confirmed);
- rejected, withdrawn and closed requests never unflag a lead.

**AC-5 Reject and ask again.** Rejecting (super admin, not the requester, fresh code, reason) has these results:
- the lead stays flagged;
- `approval_overview` shows `status = 'rejected'`, the reason and the decider to every staff user;
- the history gains "Extension request rejected by {decider}: {reason}";
- `audit_events` has an `update` on `approval_requests` for that request, with `reason` = the decider's reason;
- `APPROVAL_REJECTED` is logged.

A new request is then accepted. There is no limit on asking again, and all requests stay.

**AC-6 No self-decision.** A super admin can't approve or reject a request they raised: "You can't decide your own request. {other super admins} decides it." (`approval_self`). The other super admin can. A table constraint enforces the same rule for direct SQL.

**AC-7 Who can decide.**
- Staff, landlords, `aal1` sessions and users with no account are refused.
- A super admin whose code is older than 10 minutes gets "Enter your authenticator code again to continue." (`code_not_fresh`).
- On approve, if `extend_until` is today or earlier: "The date asked for ({date}) has passed, so approving it would change nothing. Reject it with a reason; {requester} can ask again." (`date_passed`; Q4, confirmed).

**AC-8 The first decision wins.** When two super admins decide at the same moment, exactly one decision is recorded (proved with two real sessions). The second caller gets:
- approved or rejected: "{decider} already {approved | rejected} this request at {time}: "{their reason}". Nothing was changed." (`approval_already_decided`);
- withdrawn: "This request was withdrawn by {person} at {time}. Nothing was changed." (`approval_already_closed`);
- no longer needed: "This request closed because the lead was {won | lost}. Nothing was changed." (`approval_already_closed`).

A decision on a request whose lead is no longer open gets that same "no longer needed" text (`approval_already_closed`), for approve and reject alike, even if the request is still waiting; nothing is written (T8, Stage 5).

**AC-9 Withdraw.** The requester or any super admin can withdraw a waiting request with a reason (no fresh code). Other staff get "Only the person who asked, or a super admin, can withdraw this request." The result:
- `status = 'withdrawn'`;
- the history gains "Extension request withdrawn: {reason}";
- `audit_events` has an `update` on `approval_requests` for that request, with `reason` = the withdrawal reason and `actor` = the person withdrawing;
- `APPROVAL_WITHDRAWN` is logged, and the lead stays flagged.

Withdrawing a decided request gets "{decider} already {approved | rejected} this request at {time}, so it can't be withdrawn." (`approval_already_decided`). Withdrawing a closed request gets the AC-8 closed messages.

**AC-10 No longer needed.** When a lead with a waiting request is marked won (`mark_lead_won`) or lost (`close_lead_lost`):
- the request gets `decision = 'no_longer_needed'`, with the reason "The lead was won" or "The lead was lost";
- `decided_by` is the user who closed the lead, and `approval_overview.closed_because` is `won` or `lost`;
- the history gains "Extension request closed without a decision because the lead was {won | lost}";
- `audit_events` has an `update` on `approval_requests` for that request, with `reason` = "The lead was won" or "The lead was lost";
- the lead's own audit row is unchanged by this: the previous `pb.reason` is restored after the close;
- `APPROVAL_CLOSED` is logged.

Decided requests are untouched. Closing a flagged lead as lost needs no approval, and both functions behave as before.

**Won or lost while a decision is in progress (T8, Stage 5).** Deciding locks the lead row before the request, as asking and closing do. So:
- a decision that starts while the lead is being marked won or lost waits, then gets the AC-8 "no longer needed" text, and nothing is decided;
- a won or lost call that starts while a decision is in progress waits; the request keeps that decision and is not closed;
- neither order deadlocks, and nothing is ever approved or rejected after its lead was closed.

**AC-11 Nothing can be rewritten.** These are refused even for direct SQL as the table owner:
- changing any request column;
- changing a recorded decision or void;
- voiding without an approval;
- `delete` and `truncate`.

`authenticated` has `SELECT` only on the new table and views.

**AC-12 Who sees what.**
- `approval_requests`, `approval_overview` and `lead_extension_state` show every row to super admins and staff.
- They show none to landlords, disabled staff, `aal1` sessions, signed-out callers or users with no staff account.
- Both new policies call their helpers only as `(select public.fn())`.

**AC-13 Overdue by working days.**
- `waiting_working_days` is the number of working days (not Sundays, not `holidays`) after the IST request date, up to and including today.
- A request is `overdue` when that number is **greater than** `escalation_working_days` (default 3). For example, a request sent on Monday 14 Dec 2026 is overdue from Friday 18 Dec. That matches the designer's "longer than 3 working days" (Q2, confirmed).
- A holiday in between moves the day on by one.
- Decided requests have `waiting_working_days = null`, never show overdue, and carry `decision_working_days`.
- `working_days_between` counts at most 3,660 days after its first date: a longer range gives the count for the first 3,660 days. It is not `security definer`, and staff still read `waiting_working_days` and `decision_working_days` through `approval_overview` (T9, Stage 5).

**AC-14 Price, deposit and notice types are ready for 05 (DB only, made-up data).** Via the internal functions:
- valid `price_exception`, `deposit_change` and `notice_change` terms on a `proposal_version` are accepted;
- these are refused: no line below tariff; fractional or negative paise; a deposit equal to the tariff; a notice not shorter than the tariff's; an unknown terms key; a second waiting request for the same version;
- once approved, `approved_request_for(…, version)` returns the id; after `void_approval` it returns null, as it does for any other version;
- an extension can't be voided.

**AC-15 Commercial-effect text (unit, made-up data).** `commercialEffect()` (FR-3) produces the designer's C4 lines exactly:
- one price line below tariff, with 6 seats;
- three lines, one at tariff ("At tariff"), plus the "Overall" line;
- a deposit lower and a deposit higher;
- a shorter notice (in months; see the copy notes).

Percentages are rounded to one decimal place, without a trailing ".0". Its rendering is AC-21.

**AC-16 Unchanged behaviour.**
- A lead with no approved extension is flagged exactly as before, so `tests/leads.sql` passes unedited.
- `tests/rls.sql` section 3 (the `act` aggregate runs once) passes unedited.
- `tests/grants.sql` passes unedited.
- The leads list and Home stay under 3 s on dev (nightly).
- Every migration, **including migration 4 after FR-1**, runs a second time without error.
- No test is weakened.

**AC-17 End to end (intent metric 4)**, at desktop size and at phone size:
1. A staff fixture flags a run-tagged lead with four "no answer" calls and asks for more time.
2. The super-admin fixture rejects it on `/approvals`, giving a fresh code and a reason.
3. The staff user sees the reason on the lead page.
4. A second request is approved.
5. "Close or extend" clears on the lead page and in Home's count.

**AC-18 Counts.**
- "Waiting for your approval" (Home tile and nav count, super admins only) counts waiting requests the viewer didn't raise. "Overdue" counts those of them that are overdue.
- "My requests" shows the viewer's waiting requests, oldest first, then those decided in the last 14 days, newest first, 5 rows at most (Q5, confirmed).

**AC-19 Refusal codes reach the screen.** For each coded refusal in AC-2, AC-6, AC-7, AC-8 and AC-9, the web `rpc()` throws an error whose `message` is the database text and whose `hint` is the code. That lets each sheet pick its state (S-ASK-ERROR, S-DEC-ALREADY-DECIDED, S-DEC-ALREADY-CLOSED, S-DEC-SELF, S-DEC-STALE-CODE, S-WD-ALREADY-DECIDED) without parsing text.

**AC-20 The queue page (`/approvals`, super admins).**
- **Waiting** lists every waiting request, oldest first (`requested_at` ascending).
- Each card shows:
  - the type label and the lead title, linked to the lead, with its ref;
  - what is asked ("More time until {end date} ({n} days from today)"), or the C4 block for commercial types;
  - the requester's reason;
  - "Asked by {requester} · Lead owner {owner}", or "Asked by {requester} (lead owner)";
  - "Sent {date-time} · Waiting {n working days}", with the "Overdue" badge and "— overdue" when `overdue`.
- Approve and Reject show on others' requests.
- Own requests show S-Q-OWN (no Approve or Reject; Withdraw stays).
- A request whose date is today or earlier shows S-Q-DATE-PASSED (Approve disabled, with the note).
- **Decided** shows the last 50 decided requests, newest decision first, with no paging. Each row shows the status, type, lead link, requester and sent date, who acted and when (or "No longer needed: the lead was {won | lost}"), the decision reason and "Decided after {n working days}".
- The page states are S-Q-LOADING, S-Q-ERROR, S-Q-EMPTY-WAITING, S-Q-EMPTY-ONLY-OWN and S-Q-EMPTY-DECIDED, each with the UX section's exact copy.
- Cards show nothing about why the lead is flagged and nothing about earlier extensions (trim c).

**AC-21 The commercial-effect block renders (unit only; trim e).** A component test renders the C4 block for a made-up `price_exception` with one line below tariff for 6 seats, and for a deposit change and a notice change. It checks that:
- the visible text equals FR-3's lines;
- every arrow is `aria-hidden`, and the accessible text reads "changed to" in its place;
- "less", "more", "below tariff" and "shorter" are words, not colour only.

No e2e covers C4 in 04.

**AC-22 A second extension.** Given a lead whose first approved extension has ended and which is flagged again:
- a second request is accepted and approved;
- `lead_extension_state.extension_count` becomes 2, and `extended_until` is the second end date;
- unanswered attempts count only after the **second** approval time; attempts between the two approvals no longer count;
- the lead is unflagged until the second end date.

Asking while the first extension is still active is refused with `lead_not_flagged` (Q8). The Extensions card's sub-line reads "Extended 2 times".

**AC-23 Lead page: banner states and the Extensions card.** For an open lead, the banner shows the state that matches the data:
- **S-L-FLAG:** flagged, no request yet; "Ask for more time".
- **S-L-FLAG-AFTER-REJECT:** flagged, latest request rejected; the decider, date and reason; "Ask again".
- **S-L-FLAG-AFTER-EXTENSION:** flagged again after an approved extension ended.
- **S-L-WAITING:** a request is waiting.
  - "Withdraw request" only for the requester and super admins.
  - "Decide in Approvals" only for super admins, and not on their own request.
  - The "Overdue" badge when `overdue`.
- **S-L-EXTENDED:** an extension is active; an info strip, not the flag.
- **No banner:** not flagged and not extended.

The old sentence "Super-admin extensions arrive with the approvals queue." is gone. The Extensions card's sub-line is "No extensions yet", "Extended once" or "Extended {n} times", from `extension_count`, and it lists every request newest first. The Won and Lost sheets add "The waiting request for more time will close as no longer needed." only while a request is waiting.

**AC-24 Navigation and Home per role.**

| Role | Nav "Approvals" | `/approvals` | Home |
|---|---|---|---|
| Super admin | shown; count pill only when > 0 (name "Approvals, {n} waiting"), else no pill | the queue | "Approvals" card and "My requests" |
| Staff | not shown | S-Q-NOPERM-STAFF | "My requests" only |
| Landlord | not shown | S-Q-NOPERM-LANDLORD | nothing new |

A landlord opening a lead's address keeps today's behaviour (trim a).

**AC-25 Proof of done includes speed of CI.** The feature's final PR run is fully green, and the PR CI median stays at 10 minutes or less (intent success metric 6), measured on the feature's last 3 code runs and cited in the PR's evidence.

**Note (not an AC): the query behind intent metric 5.** Metric 5 ("no open lead stays flagged for more than 5 working days without being closed, extended or having a request waiting") is reported at the R1a review, not gated here. Its query reads the date a lead became flagged from `lead_activities` and `lead_overview`, and checks for a waiting or approved request in `approval_requests`, using `working_days_between`. 04 adds no column for it. The median time from request to decision is `approval_overview.decision_working_days` for approved and rejected rows.

### UX and accessibility (designer)
- **AC-U1 Labels.** Every text box, date and drop-down in the new sheets is a single control wrapped by `Field`'s `<label>`: "Keep it open until", "Why it's worth keeping", "Why you're withdrawing", "Reason for approving", "Reason for rejecting". The "Show" filter on `/approvals` is a `role="group"` with `aria-labelledby` (`Field` with `Pills`). Each queue card's actions are a `role="group"` labelled by the card heading. No `<label>` wraps more than one control.
- **AC-U2 No colour-only meaning.** Every status (Waiting, Overdue, Approved, Rejected, Withdrawn, No longer needed) shows its word and an icon. Overdue says "Overdue" and "— overdue". The commercial effect says "less"/"more", "below tariff" and "shorter" in words. Red numbers on Home tiles always sit next to a label. A unit test renders each status and checks the text is present.
- **AC-U3 Dialog focus.** When any sheet opens, focus moves into it. On wide screens (`md` and up) it goes to the first field (the date in "Ask for more time", the reason elsewhere). On narrow screens it goes to the sheet's heading, so the phone keyboard doesn't open over the summary. Tab and Shift+Tab stay inside the open sheet. Escape closes only the topmost open sheet (so Escape in "Confirm it's you" doesn't also close the decision sheet underneath), and does nothing while the sheet is `busy` (saving). On close, focus returns to the button that opened it. If that button is gone (the card left the list after a decision), focus goes to the next waiting card's heading, or to the "Approvals" page heading when the list is empty. When "Confirm it's you" closes, focus returns to the decision sheet's Approve or Reject button. This is met by the shared `Sheet` change in FR-5 (in scope for 04, step 1), so every sheet in the app gains it.
- **AC-U4 Keyboard.** Every action (ask, withdraw, approve, reject, filter, links to leads) works with the keyboard alone, in visual order, with the visible focus ring. Enter in a reason box adds a new line; it doesn't submit.
- **AC-U5 Announcements.** Success messages use the existing toast live region. In-sheet outcomes that block the action (S-DEC-ALREADY-DECIDED, S-DEC-ALREADY-CLOSED, S-DEC-SELF, S-WD-ALREADY-DECIDED, S-ASK-ERROR) have `role="alert"`, so they're read out without moving focus.
- **AC-U6 Counts have words.** The nav item's accessible name is "Approvals, {n} waiting". Home tiles read as "{n} Waiting for your approval" and "{n} Overdue". Loading shows "–" with an accessible "Loading".
- **AC-U7 Structure.** `/approvals` has one `h1` "Approvals". Each request card has a heading naming the type and lead. Dates and times are in `<time dateTime=…>`.
- **AC-U8 Disabled buttons explain themselves.** When "Send request", "Approve" or "Reject" is disabled, a visible text line says what is missing ("Add a reason to approve.", "The date asked for has passed…").
- **AC-U9 Phone.** At 390 × 844, `/approvals`, the decision sheets, the lead page's flag banner and Extensions card, and both Home cards have no horizontal scroll. Every button is at least 44 px tall. Approve and Reject can be reached without zooming. This is covered by the e2e phone project (intent success metric 4).
- **AC-U10 Refusals, not blanks.** Staff on `/approvals` see S-Q-NOPERM-STAFF. Landlords on `/approvals` see S-Q-NOPERM-LANDLORD. Neither sees an empty list or a spinner that never ends.

## Functional requirements

### FR-1 Migration (builder; needs the schema lock; the only migration in 04)
**File:** `supabase/migrations/20261210000009_approval_requests.sql`. Use exactly this name, whatever the build date. Copy this block **byte for byte**. It is the text proven below.

```sql
-- Pulsebay Command Centre — 04: approvals queue
--   * One approval request record for every type (PRD v1.2 ApprovalRequest): lead extensions now;
--     price exception, deposit change and notice period are defined here and wired to proposal versions in 05
--   * Requests are never edited or deleted. A guard trigger lets the decision and the void each be written
--     once; the audit log keeps every change with its reason (pb.reason)
--   * Super admins decide, never their own request, with a reason and a fresh authenticator code;
--     the first decision wins
--   * lead_overview: an approved extension clears "Close or extend" until its end date (same columns);
--     lead_extension_state holds each lead's extension facts
--   * A lead marked won or lost closes its waiting requests as "no longer needed"
-- Staff and super admins read requests; landlords never do. Writes only through the functions below.
-- Refusals the screens tell apart carry a code in the error hint (spec 04, API / interfaces).
-- Runs in one transaction and is safe to run twice.

begin;

-- ════════════════════════════════════════════════════════════════════════
-- Table
-- ════════════════════════════════════════════════════════════════════════
create sequence if not exists public.approval_ref_seq;

create table if not exists public.approval_requests (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique default ('AP-' || lpad(nextval('public.approval_ref_seq')::text, 5, '0')),
  type            text not null,
  lead_id         uuid references public.leads on delete restrict,
  target_type     text not null,
  target_id       uuid not null,
  target_version  int,
  extend_until    date,                              -- lead_extension: not flagged up to and including this India date
  terms           jsonb not null default '{}',       -- approved amounts (paise, months); '{}' for an extension
  reason          text not null,
  requested_by    uuid not null references public.staff_users on delete restrict,
  requested_at    timestamptz not null default now(),
  decision        text,                              -- null = waiting
  decision_reason text,
  decided_by      uuid references public.staff_users on delete restrict,
  decided_at      timestamptz,
  voided_at       timestamptz,                       -- an approval that no longer counts (05: the version changed)
  void_reason     text,
  constraint approval_type_known check (type in ('lead_extension', 'price_exception', 'deposit_change', 'notice_change')),
  constraint approval_target_known check (target_type in ('lead', 'proposal_version')),
  constraint approval_reason_given check (length(trim(reason)) between 3 and 1000),
  constraint approval_extension_shape check (type <> 'lead_extension' or (
    target_type = 'lead' and lead_id is not null and target_id = lead_id and target_version is null
    and extend_until is not null and terms = '{}'::jsonb)),
  constraint approval_commercial_shape check (type = 'lead_extension' or (
    target_type = 'proposal_version' and target_version >= 1 and extend_until is null
    and jsonb_typeof(terms) = 'object'
    and terms ? (case type when 'price_exception' then 'lines' when 'deposit_change' then 'deposit' else 'notice' end))),
  constraint approval_decision_known check (decision is null or decision in ('approved', 'rejected', 'withdrawn', 'no_longer_needed')),
  constraint approval_decision_complete check (
    (decision is null and decision_reason is null and decided_by is null and decided_at is null) or
    (decision is not null and decided_at is not null and length(trim(coalesce(decision_reason, ''))) between 3 and 1000
     and (decided_by is not null or decision = 'no_longer_needed'))),
  constraint approval_not_self_decided check (decision is null or decision not in ('approved', 'rejected') or decided_by <> requested_by),
  constraint approval_void_shape check ((voided_at is null and void_reason is null) or
    (decision = 'approved' and type <> 'lead_extension' and length(trim(coalesce(void_reason, ''))) between 3 and 1000))
);

-- One waiting extension per lead; one waiting and one live approval per commercial target version
create unique index if not exists approval_requests_one_waiting_extension on public.approval_requests (lead_id)
  where type = 'lead_extension' and decision is null;
create unique index if not exists approval_requests_one_waiting_per_version on public.approval_requests (target_type, target_id, target_version)
  where type <> 'lead_extension' and decision is null;
create unique index if not exists approval_requests_one_live_per_version on public.approval_requests (target_type, target_id, target_version)
  where type <> 'lead_extension' and decision = 'approved' and voided_at is null;
create index if not exists approval_requests_lead_idx on public.approval_requests (lead_id, requested_at desc);
create index if not exists approval_requests_waiting_idx on public.approval_requests (requested_at) where decision is null;
create index if not exists approval_requests_requester_idx on public.approval_requests (requested_by, requested_at desc);

-- A request is a record: request fields never change; the decision and the void are each written once
create or replace function public.approval_request_guard() returns trigger
language plpgsql as $$
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Approval requests are kept. Withdraw a waiting request instead.' using errcode = '42501';
  end if;
  if (to_jsonb(new) - array['decision', 'decision_reason', 'decided_by', 'decided_at', 'voided_at', 'void_reason'])
     is distinct from (to_jsonb(old) - array['decision', 'decision_reason', 'decided_by', 'decided_at', 'voided_at', 'void_reason']) then
    raise exception 'A request can''t be changed after it is sent. Withdraw it and send a new one.' using errcode = '42501';
  end if;
  if old.decision is not null and (new.decision, new.decision_reason, new.decided_by, new.decided_at)
       is distinct from (old.decision, old.decision_reason, old.decided_by, old.decided_at) then
    raise exception 'This request was already decided. Decisions can''t be changed.' using errcode = '42501';
  end if;
  if old.decision is null and new.voided_at is not null then
    raise exception 'Only an approved request can be cancelled.' using errcode = '42501';
  end if;
  if old.voided_at is not null and (new.voided_at, new.void_reason) is distinct from (old.voided_at, old.void_reason) then
    raise exception 'This approval was already cancelled.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists approval_requests_guard on public.approval_requests;
create trigger approval_requests_guard before update or delete on public.approval_requests
  for each row execute function public.approval_request_guard();
drop trigger if exists approval_requests_no_truncate on public.approval_requests;
create trigger approval_requests_no_truncate before truncate on public.approval_requests
  for each statement execute function public.approval_request_guard();
drop trigger if exists approval_requests_audit on public.approval_requests;
create trigger approval_requests_audit after insert or update or delete on public.approval_requests
  for each row execute function public.audit_row('id');

-- ════════════════════════════════════════════════════════════════════════
-- Helpers
-- ════════════════════════════════════════════════════════════════════════
-- Refuse with a readable message and a code the screens can tell apart (PostgREST passes the hint)
create or replace function public.refuse(p_code text, p_msg text) returns void
language plpgsql as $$ begin
  raise exception '%', p_msg using errcode = '42501', hint = p_code;
end $$;

create or replace function public.approval_type_label(p text) returns text
language sql immutable as $$
  select case p when 'lead_extension' then 'Lead extension' when 'price_exception' then 'Price exception'
                when 'deposit_change' then 'Deposit change' when 'notice_change' then 'Notice period' else p end
$$;

-- A person as the screens show them: full name, else email
create or replace function public.staff_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(full_name, ''), email) from staff_users where user_id = p_user
$$;

-- The active super admins other than p_user, joined with "or" ("Sankar or Raja")
create or replace function public.other_super_admins(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(string_agg(coalesce(nullif(full_name, ''), email), ' or ' order by coalesce(nullif(full_name, ''), email)),
                  'the other super admin')
    from staff_users where role = 'super_admin' and status = 'active' and user_id is distinct from p_user
$$;

-- India date and time as the screens print them: "2 Jan 2027", "3 Dec 2026, 4:10 pm"
create or replace function public.ist_date_text(p date) returns text
language sql immutable as $$ select to_char(p, 'FMDD Mon YYYY') $$;
create or replace function public.ist_time_text(p timestamptz) returns text
language sql stable as $$ select to_char(p at time zone 'Asia/Kolkata', 'FMDD Mon YYYY, FMHH12:MI am') $$;

-- A JSON number as numeric, else null (never raises)
create or replace function public.json_num(p jsonb) returns numeric
language sql immutable as $$ select case when jsonb_typeof(p) = 'number' then (p #>> '{}')::numeric end $$;

-- Working days after p_from, up to and including p_to (Sundays and holidays skipped; PRD 7.5).
-- Counts at most 3,660 days (about ten years) after p_from, so no caller can make it walk a huge range.
-- Not security definer: is_working_day reads the holidays, and the views call it as the reader.
create or replace function public.working_days_between(p_from date, p_to date) returns int
language sql stable set search_path = public as $$
  select count(*)::int from generate_series(1, least(greatest(p_to - p_from, 0), 3660)) i where public.is_working_day(p_from + i)
$$;

-- A request that is no longer waiting can't be acted on; say who acted, when and why
create or replace function public.refuse_if_decided(r public.approval_requests, p_action text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if r.decision is null then return; end if;
  if r.decision in ('approved', 'rejected') then
    perform refuse('approval_already_decided',
      case p_action when 'withdraw'
        then format('%s already %s this request at %s, so it can''t be withdrawn.',
                    staff_name(r.decided_by), r.decision, ist_time_text(r.decided_at))
        else format('%s already %s this request at %s: "%s". Nothing was changed.',
                    staff_name(r.decided_by), r.decision, ist_time_text(r.decided_at), r.decision_reason) end);
  elsif r.decision = 'withdrawn' then
    perform refuse('approval_already_closed', format('This request was withdrawn by %s at %s. Nothing was changed.',
                                                     staff_name(r.decided_by), ist_time_text(r.decided_at)));
  else
    perform refuse('approval_already_closed', format('This request closed because the lead was %s. Nothing was changed.',
                                                     case r.decision_reason when 'The lead was won' then 'won' else 'lost' end));
  end if;
end $$;

-- The approved amounts for price, deposit and notice requests (05 fills them from the proposal version)
--   {"lines":   [{"service": text, "location": text, "per": text, "period": text, "quantity": int?,
--                 "tariff_paise": int, "requested_paise": int}, …],
--    "deposit": {"tariff_paise": int, "requested_paise": int, "tariff_months": number?, "requested_months": number?},
--    "notice":  {"tariff_months": number, "requested_months": number}}
create or replace function public.check_approval_terms(p_type text, p_terms jsonb) returns void
language plpgsql stable set search_path = public as $$
declare v jsonb;
begin
  perform require(jsonb_typeof(p_terms) = 'object', 'The approval terms are missing.');
  perform require(not exists (select 1 from jsonb_object_keys(p_terms) k where k not in ('lines', 'deposit', 'notice')),
                  'Unknown approval terms.');
  if p_type = 'price_exception' or p_terms ? 'lines' then
    perform require(jsonb_typeof(p_terms -> 'lines') = 'array' and jsonb_array_length(p_terms -> 'lines') between 1 and 50,
                    'List the priced lines (1 to 50).');
    for v in select e from jsonb_array_elements(p_terms -> 'lines') e loop
      perform require(jsonb_typeof(v) = 'object'
                      and length(trim(coalesce(v ->> 'service', ''))) >= 2 and length(trim(coalesce(v ->> 'location', ''))) >= 2
                      and length(trim(coalesce(v ->> 'per', ''))) >= 2 and length(trim(coalesce(v ->> 'period', ''))) >= 2
                      and coalesce(json_num(v -> 'tariff_paise') between 1 and 1e12, false)
                      and json_num(v -> 'tariff_paise') = round(json_num(v -> 'tariff_paise'))
                      and coalesce(json_num(v -> 'requested_paise') between 1 and 1e12, false)
                      and json_num(v -> 'requested_paise') = round(json_num(v -> 'requested_paise'))
                      and (not v ? 'quantity' or (coalesce(json_num(v -> 'quantity') between 1 and 2000, false)
                                                  and json_num(v -> 'quantity') = round(json_num(v -> 'quantity')))),
                      'Each priced line needs the service, location, unit, period, and the tariff and asked prices in whole paise.');
    end loop;
  end if;
  if p_type = 'price_exception' then
    perform require(exists (select 1 from jsonb_array_elements(p_terms -> 'lines') e
                            where json_num(e -> 'requested_paise') < json_num(e -> 'tariff_paise')),
                    'A price exception needs at least one line below the tariff.');
  end if;
  if p_type = 'deposit_change' or p_terms ? 'deposit' then
    v := p_terms -> 'deposit';
    perform require(jsonb_typeof(v) = 'object'
                    and coalesce(json_num(v -> 'tariff_paise') between 0 and 1e12, false)
                    and json_num(v -> 'tariff_paise') = round(json_num(v -> 'tariff_paise'))
                    and coalesce(json_num(v -> 'requested_paise') between 0 and 1e12, false)
                    and json_num(v -> 'requested_paise') = round(json_num(v -> 'requested_paise'))
                    and (not v ? 'tariff_months' or coalesce(json_num(v -> 'tariff_months') between 0 and 24, false))
                    and (not v ? 'requested_months' or coalesce(json_num(v -> 'requested_months') between 0 and 24, false)),
                    'The deposit needs the tariff and asked amounts in whole paise.');
    perform require(json_num(v -> 'requested_paise') <> json_num(v -> 'tariff_paise'),
                    'The asked deposit is the same as the tariff deposit.');
  end if;
  if p_type = 'notice_change' or p_terms ? 'notice' then
    v := p_terms -> 'notice';
    perform require(jsonb_typeof(v) = 'object'
                    and coalesce(json_num(v -> 'tariff_months') between 0 and 24, false)
                    and coalesce(json_num(v -> 'requested_months') between 0 and 24, false),
                    'The notice period needs the tariff and asked months.');
    perform require(json_num(v -> 'requested_months') < json_num(v -> 'tariff_months'),
                    'A notice change must be shorter than the tariff''s notice.');
  end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- What staff see
-- ════════════════════════════════════════════════════════════════════════
-- Each lead with its follow-up and close-or-extend state. Exactly migration 4's columns, names, order and types:
-- only unanswered_attempts and close_or_extend have new expressions. No column may be added here, because
-- re-running migration 4 (every migration runs twice) must still be able to replace this view.
-- The extension columns live in lead_extension_state below.
create or replace view public.lead_overview with (security_invoker = true) as
with act as (
  select a.lead_id,
         max(a.at) filter (where a.kind in ('call', 'whatsapp', 'email', 'meeting', 'site_visit')) as last_attempt_at,
         max(a.at) filter (where a.outcome in ('reached', 'replied') or a.kind in ('meeting', 'site_visit')) as last_reply_at,
         count(*) filter (where a.kind in ('call', 'whatsapp', 'email', 'meeting', 'site_visit')) as attempts
    from public.lead_activities a group by a.lead_id
),
ext as (
  select r.lead_id,
         max(r.extend_until) filter (where r.decision = 'approved') as extended_until,
         max(r.decided_at)   filter (where r.decision = 'approved') as extended_at
    from public.approval_requests r
   where r.type = 'lead_extension'
   group by r.lead_id
)
select l.*,
       s.full_name as owner_name,
       act.last_attempt_at,
       act.last_reply_at,
       coalesce(act.attempts, 0) as attempts,
       (select count(*) from public.lead_activities u
         where u.lead_id = l.id and u.kind in ('call', 'whatsapp', 'email')
           and u.outcome is distinct from 'reached' and u.outcome is distinct from 'replied'
           and u.at > coalesce(greatest(act.last_reply_at, ext.extended_at), '-infinity'::timestamptz)) as unanswered_attempts,
       (public.today_ist() - (coalesce(act.last_reply_at, l.created_at) at time zone 'Asia/Kolkata')::date) as silent_days,
       public.is_open_stage(l.stage) as is_open,
       case when not public.is_open_stage(l.stage) then null
            when l.next_followup < public.today_ist() then 'overdue'
            when l.next_followup = public.today_ist() then 'today'
            else 'later' end as followup_state,
       public.is_open_stage(l.stage)
         and (ext.extended_until is null or ext.extended_until < public.today_ist())
         and ((select count(*) from public.lead_activities u
                where u.lead_id = l.id and u.kind in ('call', 'whatsapp', 'email')
                  and u.outcome is distinct from 'reached' and u.outcome is distinct from 'replied'
                  and u.at > coalesce(greatest(act.last_reply_at, ext.extended_at), '-infinity'::timestamptz))
                >= public.setting_int('close_or_extend_attempts', 4)
              or (public.today_ist() - (coalesce(act.last_reply_at, l.created_at) at time zone 'Asia/Kolkata')::date)
                >= public.setting_int('close_or_extend_silent_days', 30)) as close_or_extend
  from public.leads l
  join public.staff_users s on s.user_id = l.owner_id
  left join act on act.lead_id = l.id
  left join ext on ext.lead_id = l.id;

-- Per lead with any extension request: until when it is extended, how often, and whether a request waits
-- (a lead with no request has no row: read it as not extended, 0 extensions, nothing waiting)
create or replace view public.lead_extension_state with (security_invoker = true) as
select r.lead_id,
       max(r.extend_until) filter (where r.decision = 'approved') as extended_until,
       max(r.decided_at)   filter (where r.decision = 'approved') as extended_at,
       coalesce(max(r.extend_until) filter (where r.decision = 'approved') >= public.today_ist(), false) as extension_active,
       count(*) filter (where r.decision = 'approved') as extension_count,
       bool_or(r.decision is null) as extension_waiting
  from public.approval_requests r
 where r.type = 'lead_extension'
 group by r.lead_id;

-- The queue, history, lead card and Home cards read this
create or replace view public.approval_overview with (security_invoker = true) as
select r.id, r.ref, r.type, r.lead_id, r.target_type, r.target_id, r.target_version, r.extend_until, r.terms,
       r.reason, r.requested_by, r.requested_at, r.decision, r.decision_reason, r.decided_by, r.decided_at,
       r.voided_at, r.void_reason,
       coalesce(nullif(rq.full_name, ''), rq.email) as requester_name,
       coalesce(nullif(dc.full_name, ''), dc.email) as decider_name,
       l.ref as lead_ref, l.contact_name as lead_contact_name, l.company as lead_company, l.stage as lead_stage,
       l.owner_id as lead_owner_id, coalesce(nullif(o.full_name, ''), o.email) as lead_owner_name,
       case when r.decision is null then 'waiting' when r.voided_at is not null then 'voided' else r.decision end as status,
       case when r.decision = 'no_longer_needed'
            then case r.decision_reason when 'The lead was won' then 'won' else 'lost' end end as closed_because,
       w.waiting_working_days,
       coalesce(w.waiting_working_days > public.setting_int('escalation_working_days', 3), false) as overdue,
       case when r.decision is not null
            then public.working_days_between((r.requested_at at time zone 'Asia/Kolkata')::date,
                                             (r.decided_at at time zone 'Asia/Kolkata')::date) end as decision_working_days
  from public.approval_requests r
  join public.staff_users rq on rq.user_id = r.requested_by
  left join public.staff_users dc on dc.user_id = r.decided_by
  left join public.leads l on l.id = r.lead_id
  left join public.staff_users o on o.user_id = l.owner_id
  cross join lateral (select case when r.decision is null
                                  then public.working_days_between((r.requested_at at time zone 'Asia/Kolkata')::date, public.today_ist())
                             end as waiting_working_days) w;

-- ════════════════════════════════════════════════════════════════════════
-- Internal (no browser access): shared insert, 05's check and void
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.insert_approval_request(p_type text, p_lead uuid, p_target_type text, p_target_id uuid,
  p_target_version int, p_extend_until date, p_terms jsonb, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can ask for approval.');
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000, 'Give a reason for the request.');
  if p_type <> 'lead_extension' then perform check_approval_terms(p_type, p_terms); end if;
  perform set_reason(trim(p_reason));
  begin
    insert into approval_requests (type, lead_id, target_type, target_id, target_version, extend_until, terms, reason, requested_by)
    values (p_type, p_lead, p_target_type, p_target_id, p_target_version, p_extend_until, coalesce(p_terms, '{}'),
            trim(p_reason), auth.uid())
    returning id into v_id;
  exception when unique_violation then
    perform refuse('approval_waiting_exists', 'A request for this is already waiting.');
  end;
  perform log_event('APPROVAL_REQUESTED', null, 'approval_request', v_id,
                    jsonb_build_object('type', p_type, 'lead_id', p_lead));
  return v_id;
end $$;

-- 05: "is this version approved?" The live approval's id, or null
create or replace function public.approved_request_for(p_target_type text, p_target_id uuid, p_target_version int) returns uuid
language sql stable security definer set search_path = public as $$
  select id from approval_requests
   where target_type = p_target_type and target_id = p_target_id and target_version = p_target_version
     and type <> 'lead_extension' and decision = 'approved' and voided_at is null
$$;

-- 05: an approval stops counting (for example, its version was replaced)
create or replace function public.void_approval(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests;
begin
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000, 'Give a reason for cancelling the approval.');
  select * into r from approval_requests where id = p_request for update;
  perform require(found, 'Request not found.');
  perform require(r.type <> 'lead_extension', 'An extension can''t be cancelled.');
  perform require(r.decision = 'approved' and r.voided_at is null, 'Only a live approval can be cancelled.');
  perform set_reason(trim(p_reason));
  update approval_requests set voided_at = now(), void_reason = trim(p_reason) where id = p_request;
  perform log_event('APPROVAL_VOIDED', null, 'approval_request', p_request,
                    jsonb_build_object('type', r.type, 'lead_id', r.lead_id));
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Actions
-- ════════════════════════════════════════════════════════════════════════
-- Any Pulsebay staff user or super admin, on any open, flagged lead
create or replace function public.request_lead_extension(p_lead uuid, p_until date, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cur leads; v_days int := public.setting_int('close_or_extend_silent_days', 30); v_who uuid; v_id uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can ask for more time.');
  select * into cur from leads where id = p_lead for update;
  perform require(found, 'Lead not found.');
  if not public.is_open_stage(cur.stage) then
    perform refuse('lead_closed', 'This lead was closed, so it can''t be extended.');
  end if;
  select requested_by into v_who from approval_requests where lead_id = p_lead and type = 'lead_extension' and decision is null;
  if found then
    perform refuse('approval_waiting_exists',
                   staff_name(v_who) || ' already asked for more time on this lead. Withdraw that request first if it needs changing.');
  end if;
  if not coalesce((select close_or_extend from lead_overview where id = p_lead), false) then
    perform refuse('lead_not_flagged', 'This lead isn''t flagged any more, so it doesn''t need more time.');
  end if;
  if p_until is null or p_until <= public.today_ist() or p_until > public.today_ist() + v_days then
    perform refuse('date_out_of_range', 'Pick a date between tomorrow and ' || ist_date_text(public.today_ist() + v_days) || '.');
  end if;
  perform require(length(trim(coalesce(p_reason, ''))) >= 10, 'Add a reason of at least 10 characters to send.');
  v_id := insert_approval_request('lead_extension', p_lead, 'lead', p_lead, null, p_until, '{}', p_reason);
  perform lead_note(p_lead, 'Asked for more time until ' || ist_date_text(p_until) || ': ' || trim(p_reason));
  return v_id;
end $$;

-- Super admins only, never on their own request; a fresh authenticator code; the first decision wins.
-- Locks the lead row before the request, as asking and marking a lead won or lost do, so a decision
-- and a won or lost close never overlap: whichever comes second waits and then sees the first.
create or replace function public.decide_approval(p_request uuid, p_decision text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_lead uuid; v_stage text; v_me text := public.staff_name(auth.uid());
begin
  perform require(public.is_super(), 'Only a super admin can approve or reject requests.');
  if not public.mfa_fresh(10) then
    perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.');
  end if;
  perform require(p_decision in ('approved', 'rejected'), 'Choose approve or reject.');
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000,
                  'Add a reason to ' || case p_decision when 'approved' then 'approve' else 'reject' end || '.');
  select lead_id into v_lead from approval_requests where id = p_request;   -- lead_id never changes (guard)
  perform require(found, 'Request not found.');
  if v_lead is not null then
    select stage into v_stage from leads where id = v_lead for share;
  end if;
  select * into r from approval_requests where id = p_request for update;
  perform refuse_if_decided(r, 'decide');
  if v_lead is not null and not public.is_open_stage(v_stage) then
    perform refuse('approval_already_closed', format('This request closed because the lead was %s. Nothing was changed.',
                                                     case v_stage when 'won' then 'won' else 'lost' end));
  end if;
  if r.requested_by = auth.uid() then
    perform refuse('approval_self', 'You can''t decide your own request. ' || other_super_admins(auth.uid()) || ' decides it.');
  end if;
  if r.type = 'lead_extension' and p_decision = 'approved' and r.extend_until <= public.today_ist() then
    perform refuse('date_passed', 'The date asked for (' || ist_date_text(r.extend_until) || ') has passed, so approving it would change nothing. Reject it with a reason; '
                                  || staff_name(r.requested_by) || ' can ask again.');
  end if;
  perform set_reason(trim(p_reason));
  update approval_requests set decision = p_decision, decision_reason = trim(p_reason), decided_by = auth.uid(), decided_at = now()
   where id = p_request;
  if r.lead_id is not null then
    perform lead_note(r.lead_id,
      case when r.type = 'lead_extension' and p_decision = 'approved'
             then 'Extension until ' || ist_date_text(r.extend_until) || ' approved by ' || v_me
           when r.type = 'lead_extension'
             then 'Extension request rejected by ' || v_me
           when p_decision = 'approved'
             then approval_type_label(r.type) || ' approved by ' || v_me
           else approval_type_label(r.type) || ' request rejected by ' || v_me end
      || ': ' || trim(p_reason));
  end if;
  perform log_event(case p_decision when 'approved' then 'APPROVAL_APPROVED' else 'APPROVAL_REJECTED' end,
                    null, 'approval_request', p_request, jsonb_build_object('type', r.type, 'lead_id', r.lead_id));
end $$;

-- The requester or a super admin, while it is waiting
create or replace function public.withdraw_approval(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can withdraw requests.');
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000, 'Give a reason for withdrawing it.');
  select * into r from approval_requests where id = p_request for update;
  perform require(found, 'Request not found.');
  perform refuse_if_decided(r, 'withdraw');
  perform require(r.requested_by = auth.uid() or public.is_super(),
                  'Only the person who asked, or a super admin, can withdraw this request.');
  perform set_reason(trim(p_reason));
  update approval_requests set decision = 'withdrawn', decision_reason = trim(p_reason), decided_by = auth.uid(), decided_at = now()
   where id = p_request;
  if r.lead_id is not null then
    perform lead_note(r.lead_id, case r.type when 'lead_extension' then 'Extension' else approval_type_label(r.type) end
                                 || ' request withdrawn: ' || trim(p_reason));
  end if;
  perform log_event('APPROVAL_WITHDRAWN', null, 'approval_request', p_request,
                    jsonb_build_object('type', r.type, 'lead_id', r.lead_id));
end $$;

-- A lead marked won or lost closes its waiting requests (any path that closes a lead, including 07's import)
create or replace function public.close_approvals_on_lead_closed() returns trigger
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_prev text := coalesce(current_setting('pb.reason', true), '');
        v_why text := case new.stage when 'won' then 'The lead was won' else 'The lead was lost' end;
begin
  perform set_config('pb.reason', v_why, true);
  for r in update approval_requests set decision = 'no_longer_needed', decision_reason = v_why,
                                        decided_by = auth.uid(), decided_at = now()
            where lead_id = new.id and decision is null
        returning * loop
    perform lead_note(new.id, case r.type when 'lead_extension' then 'Extension' else approval_type_label(r.type) end
                              || ' request closed without a decision because the lead was '
                              || case new.stage when 'won' then 'won' else 'lost' end);
    perform log_event('APPROVAL_CLOSED', null, 'approval_request', r.id,
                      jsonb_build_object('type', r.type, 'lead_id', new.id, 'stage', new.stage));
  end loop;
  perform set_config('pb.reason', v_prev, true);
  return null;
end $$;
drop trigger if exists leads_close_waiting_approvals on public.leads;
create trigger leads_close_waiting_approvals after update of stage on public.leads
  for each row when (new.stage in ('won', 'lost') and old.stage is distinct from new.stage)
  execute function public.close_approvals_on_lead_closed();

-- ════════════════════════════════════════════════════════════════════════
-- Row-level security and privileges
-- ════════════════════════════════════════════════════════════════════════
alter table public.approval_requests enable row level security;
drop policy if exists require_aal2 on public.approval_requests;
create policy require_aal2 on public.approval_requests as restrictive for all to authenticated using ((select public.is_aal2()));
drop policy if exists staff_read on public.approval_requests;
create policy staff_read on public.approval_requests for select to authenticated using ((select public.is_staff()));

revoke all on public.approval_requests, public.approval_overview, public.lead_extension_state from anon, authenticated, service_role;
grant select on public.approval_requests, public.approval_overview, public.lead_extension_state to authenticated;
revoke all on sequence public.approval_ref_seq from anon, authenticated, service_role;

revoke all on function public.approval_request_guard(), public.close_approvals_on_lead_closed(),
  public.refuse(text, text), public.refuse_if_decided(public.approval_requests, text),
  public.approval_type_label(text), public.staff_name(uuid), public.other_super_admins(uuid),
  public.ist_date_text(date), public.ist_time_text(timestamptz), public.json_num(jsonb),
  public.check_approval_terms(text, jsonb),
  public.insert_approval_request(text, uuid, text, uuid, int, date, jsonb, text),
  public.approved_request_for(text, uuid, int), public.void_approval(uuid, text)
  from public, anon, authenticated, service_role;
do $$ declare f text; begin
  foreach f in array array[
    'public.working_days_between(date, date)',
    'public.request_lead_extension(uuid, date, text)', 'public.decide_approval(uuid, text, text)',
    'public.withdraw_approval(uuid, text)'] loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
```

**Notes the builder must not "improve":**
- `lead_overview` keeps migration 4's structure, including the two correlated `unanswered_attempts` sub-selects that `tests/rls.sql` section 3 expects as SubPlans.
- No column may be added to `lead_overview` (T4). `create or replace view` keeps its grants.
- With no approved extension, `greatest(last_reply_at, null)` is `last_reply_at`, so today's flag is unchanged.
- The `no_longer_needed` reasons "The lead was won" and "The lead was lost" are read back by `approval_overview.closed_because` and by `refuse_if_decided`. Change them only together.
- `refuse()` is only for refusals that have a code in API / interfaces. Every other check stays `require()`.

**Proof (architect, 2026-12-10; commands for the record).** On a scratch copy of `supabase/` and `tests/` in the session scratchpad, with FR-1 added as `20261210000009`:
```bash
docker run -d --rm --name pb-04arch -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:5434:5432 postgres:16
export PGHOST=127.0.0.1 PGPORT=5434
./tests/reset.sh                                   # shim + every migration in order + seed: "db ready"
for pass in 2 3; do for f in supabase/migrations/*.sql; do psql -U postgres -d cctest -v ON_ERROR_STOP=1 -q -f $f; done; done   # no error
./tests/run.sh                                     # exit 3: only rls.sql "exactly the 38 policies" (extra: the 2 approval_requests policies)
# same, with that check updated 38 -> 40 on the scratch copy only: exit 0, 362 ok, "every migration ran a second time without error"
docker stop pb-04arch
```
- **What the first draft got wrong:** appending four columns to `lead_overview` made migration 4's second run fail ("cannot drop columns from view"). Fixed by T4.
- **Behavioural smoke run** (scratch SQL, made-up data, not a deliverable), all passed:
  - asking: out-of-range date, short reason and a second waiting request refused with the designer's copy; still flagged while waiting;
  - deciding: staff and stale code refused; approval clears the flag and counts attempts from the approval;
  - first decision wins: a second decision is refused, and a **real two-session race** waited on the row lock and returned "… already approved this request at …";
  - the guard refuses update, delete and truncate as owner; self-decision is refused;
  - won closes the request (`closed_because = won`), and deciding afterwards is refused;
  - price terms are validated, and approve → `approved_request_for` → void works;
  - landlords see 0 rows and staff see all;
  - notes, events and audit reasons are written;
  - overdue is false at 3 working days and true at 4; reject and withdraw work, including their refusals;
  - `working_days_between(Mon 14 Dec, Thu 17 Dec) = 3` and `(Sat 12, Mon 14) = 1`.
- **Stage 5 amendment proof (architect, 2026-12-11; N4, N5).** On a scratch copy of `supabase/` and `tests/` with the amended block, on `postgres:16` (container `pb-04n4`, port 5434):
  - `./tests/run.sh`: exit 0, **551 ok** (today's whole suite, every existing check unedited, race script included), ending with "every migration ran a second time without error".
  - Lead closed with the request still waiting (the trigger disabled as owner, inside a rollback), won and lost: approve and reject both get "This request closed because the lead was {won | lost}. Nothing was changed." with hint `approval_already_closed`. **The 2026-12-10 text fails this**: approve gets `lead_closed`, and reject is accepted.
  - Lock order (two sessions): with the lead held `for no key update` (what a won/lost `update` takes), `decide_approval` waits and hits a 2 s `lock_timeout`. **The 2026-12-10 text doesn't wait** and decides at once.
  - Decide held open, then `mark_lead_won`: won waits; result approved and won. `mark_lead_won` held open, then decide: decide waits, then gets the "lead was won" closed text; result `no_longer_needed`.
  - Five waves of 150 leads, four sessions in random order (decide as Super A, decide as Super B, withdraw as the requester, `mark_lead_won`): no deadlock, no unexpected error, no request approved or rejected after its lead closed, none left waiting on a closed lead.
  - `working_days_between('2000-01-01', '2100-01-01')` equals the count for the first 3,660 days (3,137); `('0001-01-01', '9999-12-31')` takes 18 ms (**the 2026-12-10 text: 15.6 s**); `prosecdef` is false; staff at `aal2` read `waiting_working_days` through `approval_overview` as before.
- **Rollback.** Before any hosted push: delete the file. After a hosted push the file is never edited, and a new migration (architect-specified, Sankar's OK) does this:
  1. drops the trigger `leads_close_waiting_approvals`;
  2. restores `lead_overview` with migration 4's exact text (same columns, so `create or replace` works);
  3. drops `approval_overview`, `lead_extension_state`, the new functions, `approval_requests` and `approval_ref_seq`.

  Request data is lost, which is acceptable only on dev and staging.

### FR-2 Web data layer (builder)
- **`web/src/shared/supabase.ts`:** `rpc()` throws an `RpcError extends Error` with `hint?: string`, taken from the PostgREST error's `hint`. The `message` stays `friendly(error.message)`. Existing callers are unaffected.
- **`web/src/staff/leads/data.ts`:**
  - `Lead`, `LEADS_COLUMNS` and `LeadRow` are unchanged.
  - New `useLeadExtension(id)` reads `lead_extension_state` (`maybeSingle`; a missing row means not extended, 0, nothing waiting).
  - `LeadDetail`'s `REFRESH` gains `"approvals"` and `"lead_extension_state"`, because won and lost now close requests.
- **New `web/src/staff/approvals/data.ts`:**
  - Type `ApprovalRow`: every `approval_overview` column. `type` is the four-value union, `status` the six-value union, and `closed_because` is `"won" | "lost" | null`.
  - Hooks (query keys under `["approvals", …]`):
    - `useApprovalQueue()`: `status = waiting`, order `requested_at.asc`.
    - `useApprovalHistory()`: `status <> waiting`, order `decided_at.desc, id.asc`, `.limit(50)`. The last 50 only, with no paging (trim b).
    - `useLeadApprovals(leadId)`: order `requested_at.desc`.
    - `useMyRequests(userId)`: `requested_by = userId` and (`status = waiting` or `decided_at >= now − 14 days`). Waiting first (`requested_at.asc`), then decided (`decided_at.desc`), 6 rows read, so "{n} more" can be told apart; `count: "exact"` for n.
    - `useWaitingForMe(userId, isSuper)`: two head counts on `approval_overview`. One is `status = waiting` and `requested_by <> userId`; the other adds `overdue = true`. Enabled only for super admins, with `refetchInterval: 120_000`, `refetchOnWindowFocus: true`, and invalidated by every approval mutation (answer to A-6).
  - Mutations through `useAction`, refreshing `["approvals", "leads", "lead_activities", "lead_extension_state"]`:
    - `request_lead_extension { p_lead, p_until, p_reason }`;
    - `decide_approval { p_request, p_decision, p_reason }` with `fresh: true`. On `hint === "code_not_fresh"` it re-runs `useFresh()` once and retries (S-DEC-STALE-CODE);
    - `withdraw_approval { p_request, p_reason }`.
- **Routes and nav:** the `approvals` route goes in `web/src/main.tsx`. `Layout.tsx` adds the item and count for super admins only. Staff and landlords get the refusal screens on `/approvals`.
- **No client-side status maths.** `status`, `overdue`, `waiting_working_days`, `decision_working_days`, `extension_active` and `close_or_extend` come from the views. The exceptions are the date picker's min and max, and the Approve button's "date passed" check (`extend_until <= todayIST()`), which only mirrors the server refusal `date_passed`.
- **`{deciders}`:** from `usePeople()` (active super admins, minus the requester), as the designer specifies. The database builds the same list for its own messages with `other_super_admins()`.

### FR-3 Commercial-effect text (builder; pure function, unit-tested)
`web/src/staff/approvals/effect.ts` exports `commercialEffect(terms): { rows: { line1: string; line2: string }[]; overall?: string }`, following the designer's C4 exactly. `t` is `tariff_paise`, `r` is `requested_paise`, and `q` is `quantity ?? 1`. Price lines:
- `line1 = "{service} at {location}: Tariff {rupees(t)} per {per} a {period} → Requested {rupees(r)} per {per} a {period}"`.
- `line2` when `r < t`: `"{rupees(t−r)} less per {per} a {period} · {pct}% below tariff"`. When `q > 1`, add `" · {rupees((t−r)·q)} less a {period} across {plural(q, per)}"`.
- `line2` when `r > t`: "more" and "above tariff" instead.
- `line2` when `r = t`: `"At tariff"`.
- `pct = Math.round(|t − r| / t × 1000) / 10`, printed without a trailing ".0".

The overall line appears only when there are 2 or more lines: `"Overall: {rupees(|Σ(t−r)·q|)} {less | more} a {period} than tariff ({pct of Σt·q}%)"`. It uses the first line's period, so every line must share a period, as 05's proposals do.

Deposit:
- `line1 = "Deposit: Tariff {rupees(t)}{ (plural(tariff_months, 'month'))?} → Requested {rupees(r)}{ (plural(requested_months, 'month'))?}"`;
- `line2 = "{rupees(|t − r|)} {less | more} than the tariff deposit"`.

Notice (months, see the copy notes):
- `line1 = "Notice: Tariff {plural(tm, 'month')} → Requested {plural(rm, 'month')}"`;
- `line2 = "{plural(tm − rm, 'month')} shorter than the tariff"`.

The arrow is rendered by the component with `aria-hidden` and screen-reader text "changed to". The function returns the plain "→".

### FR-4 Owner and orchestrator steps
- After merge, apply the migration to dev with `supabase db push --remote` (Sankar, or the orchestrator under the dev pre-approval). Until then, nightly parity reports the dev side one migration behind.
- Staging and prod get it when they exist (00c, then R1a).
- Apply "Proposed architecture changes" on `main` after the merge, with Sankar's OK.

### FR-5 Shared `Sheet` (builder; in scope for 04, plan step 1; AC-U3)
`web/src/shared/ui.tsx` `Sheet` gains:
- **Stack-aware Escape.** A module-level stack of open sheets. Escape closes only the top one. Today, Escape on "Confirm it's you" stacked over a decision sheet closes both.
- **Focus moved in on open.** The first focusable field on `md` and wider, or the sheet heading (`tabIndex={-1}`) on narrow screens.
- **Tab and Shift+Tab trapped** inside the top sheet.
- **Focus returned to the opener** on close. The opener is `document.activeElement` at open time. If it is gone, the caller may pass `returnFocus` (a ref or a function), as the queue does when a card leaves the list.
- **A `busy?: boolean` prop.** While true, Escape and a backdrop click don't close the sheet.

Every existing caller keeps working without changes (Team, Leads, Settings, `Reverify`). `Reverify` passes `busy` while verifying. Characterization tests come first (`ui.test.tsx`), with e2e smoke on the existing sheets.

## Non-functional requirements
- **Performance (NFR-02):**
  - `lead_overview` gains one aggregate over `approval_requests`, hash-joined once per statement.
  - The leads list and Home stay under 3 s at 2,000 leads; the nightly speed rows prove it, with about 0.8 s of margin last measured in 00b.
  - In the proof, the `rls.sql` section 3 plan check passed unedited at 2,018 leads. The tester adds the same "Actual Loops = 1" check for the `ext` aggregate.
  - The queue (waiting rows) should answer in under 1 s at 500 requests. That's an estimate.
- **Security:**
  - Writes only through the security-definer functions, each starting with `require()` or `refuse()`.
  - `authenticated` has `SELECT` only. No `anon` access, and no `service_role` access on anything new (T6).
  - Restrictive `aal2` on the new table. Deciding needs `is_super()` plus `mfa_fresh(10)`.
  - Self-decision is blocked by both the function and a constraint.
  - Internal functions aren't executable by any API role: `insert_approval_request`, `void_approval`, `approved_request_for`, `check_approval_terms`, `refuse`, `refuse_if_decided`, `staff_name`, `other_super_admins`, `ist_*_text`, `json_num`, `approval_type_label` and the two trigger functions.
  - Landlords read no request, so no prices.
- **Integrity:**
  - Request columns are frozen, and the decision and void are each written once.
  - Delete and truncate are refused.
  - Every write carries `pb.reason` into `audit_events`.
  - Concurrency: one lock order, the lead row then the request (T8). Request and won/lost lock the lead first (`for update`, and the `update` of `leads`); decide locks the lead `for share`, then the request `for update`; withdraw and void lock only the request; the won/lost trigger then locks the waiting requests. Partial unique indexes are the backstop.
  - Bounded work: `working_days_between` counts at most 3,660 days (T9).
- **Dates:** India dates (`today_ist()`, `requested_at at time zone 'Asia/Kolkata'`); timestamps in UTC; money in paise as whole JSON numbers below 10¹².
- **Privacy:** reasons are visible to all staff. `terms` holds amounts and names only. Fixtures are made up. No email in 04.
- **Accessibility and phone:** AC-U1 to AC-U10. Technically, the queue is one read of `approval_overview` (plus the Decided list's 50 rows), not one per card. Sheets meet AC-U3 through FR-5.

## Data model changes
Needs the schema lock (held by 04). One migration, FR-1:
- **Table `approval_requests`:** 18 columns, 9 named checks, 3 partial unique and 3 plain indexes, and triggers for guard, no-truncate and audit. RLS: `require_aal2` (restrictive) and `staff_read`, both wrapped.
- **Sequence `approval_ref_seq`** for `AP-NNNNN`. No API role can use it.
- **Views** (security invoker):
  - `approval_overview`: explicit columns, plus `status`, `closed_because`, `waiting_working_days`, `overdue` and `decision_working_days`;
  - `lead_extension_state`: `lead_id`, `extended_until`, `extended_at`, `extension_active`, `extension_count`, `extension_waiting`.
- **`lead_overview`:** the same 43 columns; `unanswered_attempts` and `close_or_extend` re-expressed.
- **Trigger on `leads`:** `leads_close_waiting_approvals` (after update of stage, won or lost only).
- **Functions:**
  - for `authenticated`: `request_lead_extension(uuid, date, text) → uuid`, `decide_approval(uuid, text, text)`, `withdraw_approval(uuid, text)`, `working_days_between(date, date) → int` (security invoker, at most 3,660 days; T9);
  - internal: as listed under NFR Security.
- **`business_events`:** `APPROVAL_REQUESTED`, `APPROVAL_APPROVED`, `APPROVAL_REJECTED`, `APPROVAL_WITHDRAWN`, `APPROVAL_CLOSED` and `APPROVAL_VOIDED`. Each has `record_type 'approval_request'`, `record_id` set to the request, and `data {type, lead_id}` (`APPROVAL_CLOSED` adds `stage`).
- **`pb.reason`:** the typed reason for request, decide, withdraw and void; "The lead was won" or "The lead was lost" for closes (the previous `pb.reason` is restored afterwards).
- **Lead-history notes** (`kind = 'update'`, by the acting user), in the designer's copy:
  - "Asked for more time until {date}: {reason}"
  - "Extension until {date} approved by {decider}: {reason}"
  - "Extension request rejected by {decider}: {reason}"
  - "Extension request withdrawn: {reason}"
  - "Extension request closed without a decision because the lead was {won | lost}"

  Other types use their label ("Price exception approved by …", "Deposit change request rejected by …").
- **No new settings keys.** It uses `close_or_extend_silent_days`, `close_or_extend_attempts` and `escalation_working_days`.

## Existing code affected
| File | Change | Owner | Coverage today |
|---|---|---|---|
| `supabase/migrations/20261210000009_approval_requests.sql` | new (FR-1) | builder | new `tests/approvals.sql` |
| `lead_overview` (migration 4; replaced in FR-1) | two expressions | builder | `tests/leads.sql` close-or-extend, `tests/rls.sql` matrix and plan: all pass **unedited** (proved) |
| `leads` (new trigger) | won and lost close waiting requests | builder | `tests/leads.sql` won/lost (unedited, proved) |
| `tests/approvals.sql` (name is the tester's), `tests/run.sh` | new; runs after `tests/rls.sql` | tester | — |
| `tests/rls.sql` section 1 "exactly the 38 policies" | **equally strict update to 40**: add `('approval_requests', 's')`. Proved to be the only failing check | tester (technical pre-approval) | itself |
| `tests/db-junit.mjs` `MIN_CHECKS` (362), `tests/tools/db-junit.test.mjs` `pass.txt`/`short.txt` | raise to the new real count; `short.txt` = floor − 1 | tester | itself |
| `tests/grants.sql`, `tests/parity/manifest.sql`, `web/e2e/helpers/parity.ts`, `run-scope.teardown.ts` | no change (T6; the reference is built from the migrations) | — | proved green / nightly |
| `web/e2e/specs/approvals.spec.ts` | new (AC-17), desktop and phone | tester | — |
| `web/src/staff/approvals/*.test.ts(x)` | new (AC-15, AC-18, AC-19, AC-U2) | tester | — |
| `web/src/shared/supabase.ts` | `RpcError` with `hint` (FR-2) | builder | any `rpc` unit tests stay green; new AC-19 case |
| `web/src/shared/ui.tsx` (`Sheet`) | FR-5: stack-aware Escape, focus in, trap, return, `busy` (in scope; plan step 1) | builder | `ui.test.tsx` (characterization first); every existing sheet via e2e |
| `web/src/staff/leads/data.ts` | `useLeadExtension`; `LEADS_COLUMNS` unchanged | builder | `data.test.ts` (FR-10 cases unedited) |
| `web/src/staff/leads/LeadDetail.tsx` | flag banner states, Extensions card, sheets, Won/Lost sheet line, `REFRESH` (landlord behaviour unchanged) | builder | e2e `leads.spec.ts`, `landlord.spec.ts` |
| `web/src/staff/pages/Home.tsx` | Approvals card (super), My requests card | builder | e2e Home, speed Home row |
| `web/src/staff/Layout.tsx`, `web/src/main.tsx` | nav item and count (super), `approvals` route | builder | e2e session and landlord specs |
| `web/src/staff/approvals/{ApprovalsPage.tsx,data.ts,effect.ts}` | new | builder | new tests |
| `close_lead_lost`, `mark_lead_won`, `reopen_lead`, `set_setting`, `audit_row`, `require`, `mfa_fresh`; `seed.sql`, `config.toml`, the `admin` function, CI, hooks | no change | — | existing |

## Backward compatibility & data migration
- **Data:** none to move. Every existing lead is flagged exactly as before until an extension is approved.
- **`lead_overview` readers:** no column change. `useLeads` and `useLead` are unaffected.
- **Lead functions:** `close_lead_lost` and `mark_lead_won` keep their signatures and bodies. The trigger writes only when a request is waiting.
- **`rpc()` callers:** same `message`; the new `hint` property is ignored by existing code.
- **Hosted:** dev after merge (FR-4). No `service_role` change.
- **No feature flag.** Before 05, only extensions can be raised from the app.

## API / interfaces
- **RPC (browser, `authenticated`):**
  - `request_lead_extension(p_lead uuid, p_until date, p_reason text) → uuid`
  - `decide_approval(p_request uuid, p_decision 'approved'|'rejected', p_reason text) → void`
  - `withdraw_approval(p_request uuid, p_reason text) → void`
  - `working_days_between(p_from date, p_to date) → int`
- **Client-only code** (not a database code; added at the Stage 3a architect review, 2026-12-10): `CODE_NOT_FRESH_AGAIN = "code_not_fresh_again"`, exported from `web/src/staff/approvals/data.ts`. `useDecide` throws it when the forced fresh-code retry still gets `code_not_fresh`. No file under `supabase/migrations` may contain this string.
- **Refusal codes** (`hint`; the errcode is always `42501`):

  | Code | Raised by |
  |---|---|
  | `lead_closed` | request (decide no longer raises it: Stage 5, T8) |
  | `approval_waiting_exists` | request |
  | `lead_not_flagged` | request |
  | `date_out_of_range` | request |
  | `code_not_fresh` | decide |
  | `approval_self` | decide |
  | `date_passed` | approve (extension) |
  | `approval_already_decided` | decide, withdraw |
  | `approval_already_closed` | decide (also when the request's lead is no longer open), withdraw |

  Everything else has no hint and shows as an ordinary `ErrorNote`.
- **Read:** `approval_overview`, `lead_extension_state`, and `lead_overview` as before.
- **05 interface (fixed):**
  - **Raise**, from 05's own security-definer function: `insert_approval_request(<type>, <lead id>, 'proposal_version', <proposal id>, <version no>, null, <terms>, <reason>)`.
    - Raise one request per version, with `terms` carrying every deviation (`lines`, `deposit`, `notice`).
    - The type is `price_exception` if any line is below tariff, else `deposit_change`, else `notice_change`.
    - 05 must not raise a line without a tariff (`check_approval_terms` refuses it; there is no "tariff not found" display). 05 writes its own "asked" note.
  - **Check:** `approved_request_for('proposal_version', <id>, <version>)` returns the approval id, or null. 05 stores it as `proposal_versions.approval_id uuid references approval_requests`.
  - **Void:** `void_approval(<id>, <reason>)`.
  - **Note for the 05 spec (Stage 5 review finding N8).** `void_approval` has no permission check of its own: it relies only on having no EXECUTE grant for any API role (checked in `approvals.sql` §14). `insert_approval_request` checks `is_staff()`; `approved_request_for` only reads. So 05 must:
    1. call `void_approval` only from its own `security definer` function that has already checked permission with `require()` (the proposal's owner or a super admin, `aal2`), and log its own reason;
    2. never grant `void_approval`, `insert_approval_request` or `approved_request_for` to `authenticated`, `anon` or `service_role`;
    3. if 05 ever needs a browser path to void, add a `require()` inside `void_approval` in 05's migration (with a DB check that staff without the right are refused), rather than granting it as it is.
  - **05 must keep T8's lock order:** any 05 function that writes both a lead (or proposal tied to a lead) and an approval request locks the lead first.
  - **`PROPOSAL_APPROVED`:** 05 adds an `after update of decision` trigger on `approval_requests` for `proposal_version` approvals.
  - **Display:** 05 adds a "Voided" status word for the designer's status table (04 never shows one, because extensions can't be voided).
- **06 interface:**
  - the `APPROVAL_REQUESTED`, `APPROVAL_APPROVED` and `APPROVAL_REJECTED` events drive the two emails;
  - `approval_overview.overdue` and `waiting_working_days` drive escalation;
  - 06 adds any role grants it needs, explicitly.

## UX flows & screens
Designer's text (sdlc-designer, 2026-12-10), verbatim. The designer's §7 ACs are under "UX and accessibility" above. §8 (data needs) and §9 (questions) are answered in "Answers to the designer" below.

### 0. Conventions used here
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

### 1. Where things live
| Who | Navigation | Home | Lead page | `/approvals` |
|---|---|---|---|---|
| Super admin | "Approvals" item with a count | "Approvals" card (Waiting for your approval, Overdue) and "My requests" | Ask, withdraw, history; no approve or reject here | Full queue: approve, reject, withdraw |
| Staff | no Approvals item | "My requests" | Ask, withdraw (own requests), history | Refusal screen (S-Q-NOPERM-STAFF) |
| Landlord | no Approvals item | nothing new | unchanged (today's "Lead not found") | Refusal screen (S-Q-NOPERM-LANDLORD) |

Decisions are made only on `/approvals`. The lead page links there for super admins ("Decide in Approvals"), so there is one place where the "Confirm it's you" check and the "already decided" handling live.

### 2. Flow A: ask for more time on a flagged lead (any staff user, any open flagged lead)
1. A staff user opens a lead flagged "Close or extend". The flag banner offers **"Ask for more time"** next to the existing Lost button.
2. The sheet "Ask for more time" opens. They pick a date up to 30 days ahead and give a reason.
3. **"Send request"** → the sheet closes, the toast says "Request sent to {deciders}", and the banner changes to "Waiting for a decision".
4. The lead stays flagged and fully workable (log contacts, move follow-ups, close as lost) while it waits.
5. A super admin decides it in `/approvals` (Flow C). The requester sees the result on the lead page and in "My requests" on Home.

#### A1. Flag banner on the lead page (replaces today's banner copy)
The banner keeps its look (Flag icon, heading "Close or extend"). Its body depends on the extension state:

| State | Banner body | Actions in the banner |
|---|---|---|
| **S-L-FLAG** flagged, nothing waiting, no previous request | "{4 attempts without a reply \| No reply for 32 days}. Close it as lost with a reason, or ask {deciders} for more time if there's a real chance." | "Ask for more time" (outline) |
| **S-L-FLAG-AFTER-REJECT** flagged, latest request rejected | Same first line, then: "Your last request was rejected by {decider} on {date}: "{decision reason}"" (when someone else asked: "The last request, from {requester}, was rejected by …") | "Ask again" (outline) |
| **S-L-FLAG-AFTER-EXTENSION** flagged again after an approved extension ended | "The extension until {end date} has ended and there's still no reply. Close it as lost, or ask for more time again." | "Ask for more time" (outline) |
| **S-L-WAITING** flagged, a request is waiting | "{reason line}. {requester} asked {deciders} for more time until {end date} on {sent date}. Waiting {n working days}." Overdue adds the "Overdue" badge and: "It has waited longer than 3 working days." | "Withdraw request" (ghost; only for the requester and super admins). Super admins also get "Decide in Approvals" (quiet link to `/approvals`), except on their own request. |

Remove the old sentence "Super-admin extensions arrive with the approvals queue."

#### A2. Extended lead (not flagged)
**S-L-EXTENDED.** Where the flag banner used to be, a calm info strip (border `line`, white, `CalendarCheck` icon):
- Heading: "Extended until {end date}"
- Body: "Approved by {decider} on {date}: "{decision reason}". The lead isn't flagged until then. Unanswered attempts are counted again from {approval date}."
- No actions. The lead still needs a next follow-up date, which works as today.

#### A3. Sheet "Ask for more time"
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

#### A4. Withdraw (requester or super admin, waiting requests only)
- Trigger: "Withdraw request" on the lead banner, in the Extensions card row, or "Withdraw" on the queue card.
- **Sheet title:** "Withdraw request"
- **Text:** "The request for more time until {end date} closes without a decision. You can ask again later."
- **Field "Why you're withdrawing"** (one `Textarea`, required, at least 3 characters). Placeholder: "e.g. They replied, so the lead isn't silent any more".
- **Footer:** "Keep it" (outline) · "Withdraw request" (danger).
- **S-WD-SUCCESS:** toast "Request withdrawn"; the request shows "Withdrawn" everywhere; the banner returns to S-L-FLAG (or no banner if the lead isn't flagged).
- **S-WD-ALREADY-DECIDED:** in-sheet note (`role="alert"`): "{decider} already {approved | rejected} this request at {time}, so it can't be withdrawn." The footer becomes "Close"; the page refreshes.
- **S-WD-ERROR:** "Couldn't withdraw the request. Try again."
- Withdrawing needs no fresh authenticator code (it decides nothing).

### 3. Lead page: "Extensions" card and history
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

#### "No longer needed"
**S-L-NOLONGER.** When a lead with a waiting request is won or lost, the request shows "No longer needed" on the lead, in the queue's Decided list and in "My requests". The Won and Lost sheets get one extra line when a request is waiting: "The waiting request for more time will close as no longer needed." Reopening the lead does not bring the request back.

### 4. Flow C: the super-admin queue (`/approvals`)
1. A super admin sees "Approvals 3" in the navigation, or the Home card, and opens `/approvals`.
2. "Waiting" shows requests oldest first. Each card says what is asked, why, by whom, for which lead and how long it has waited.
3. **"Approve"** or **"Reject"** opens the decision sheet. A reason is required.
4. If their authenticator code is older than 10 minutes, "Confirm it's you" opens on top. After the code, the decision is saved.
5. The card leaves "Waiting" and appears under "Decided". The navigation and Home counts drop by one.

#### C1. Page layout
- **PageTitle:** "Approvals". Sub: "Requests that need a super admin's decision. Either of you can decide, but not your own requests."
- **Filter** (`Pills` in a group labelled "Show"): "Waiting ({n})" · "Decided". Default "Waiting".
- **Waiting list:** oldest first, all types. One `Card` per request:
  - **Heading line (h2):** type label, then the target: for an extension, the lead title linked to `/leads/{id}` ("Priya Raman · Acme Labs"), with the ref ("LD-0042") in grey.
  - **What is asked:**
    - extension: "More time until {end date} ({n} days from today)".
    - price exception, deposit change, notice period: the Commercial effect block (C4).
  - **Reason:** "Reason" label, then the requester's text.
  - **People:** "Asked by {requester} · Lead owner {owner}". When they are the same person: "Asked by {requester} (lead owner)".
  - **Waiting:** "Sent {date-time} · Waiting {n working days}" ("Waiting since today" on day 0, "Waiting 1 working day"). When over 3 working days: the "Overdue" badge with `AlertTriangle`, and the line ends "— overdue".
  - **Actions** (a group labelled by the heading): "Approve" (go) · "Reject" (outline) · "Withdraw" (quiet, right-aligned).
  - **Own request (S-Q-OWN):** no Approve or Reject. Instead, a note with `Info` icon: "This is your request. You can't approve your own requests, so {other super admin} decides it." "Withdraw" stays.
  - **Date passed (S-Q-DATE-PASSED):** if the end date asked for is today or earlier, "Approve" is disabled and a note says: "The date asked for ({end date}) has passed, so approving it would change nothing. Reject it with a reason; {requester} can ask again." (Q4, confirmed.)
- **Decided list:** the last 50 decisions, newest first, with no paging in 04. Each row (compact, no actions): status badge, type, target link, "Asked by {requester} · {sent date}", "{Approved | Rejected | Withdrawn} by {person} · {date-time}" or "No longer needed: the lead was {won | lost}", and the decision reason. Time to decision: "Decided after {n working days}".

#### C2. Page states
- **S-Q-LOADING:** `Spinner` with "Loading approvals…"
- **S-Q-ERROR:** `ErrorNote` "Couldn't load approvals." and an outline "Try again" button.
- **S-Q-EMPTY-WAITING:** `Empty` title "Nothing waiting for a decision". Body: "New requests from the team show up here, oldest first."
- **S-Q-EMPTY-ONLY-OWN:** every waiting request is the viewer's own: the list shows those cards (S-Q-OWN) and, above them, "Nothing waiting for your decision. Your own requests are below; {other super admin} decides them."
- **S-Q-EMPTY-DECIDED:** `Empty` title "No decisions yet". Body: "Approved, rejected and withdrawn requests are kept here."
- **S-Q-LIST:** as C1.
- **S-Q-NOPERM-STAFF:** `Empty` title "Only super admins decide approvals". Body: "You can ask for more time on a flagged lead from the lead's page, and follow your requests under My requests on Home." Action: link "Go to Home".
- **S-Q-NOPERM-LANDLORD:** `Empty` title "Approvals are for the Pulsebay team". Action: link "Go to Home".
- **Phone (S-Q-PHONE):** cards are full width; the lines stack; "Approve" and "Reject" sit side by side at the bottom of each card, each half the width and 44 px tall; "Withdraw" goes under them as a quiet link. No horizontal scroll at 390 px. Decision sheets are bottom sheets.

#### C3. Decision sheet (Approve or Reject)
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

#### C4. Commercial effect block (price exception, deposit change, notice period)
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
- **States for tests (made-up data):** **S-CE-PRICE-ONE** one price line below tariff; **S-CE-PRICE-MANY** three lines, one at tariff (shown as "At tariff", no difference); **S-CE-DEPOSIT-LOWER**; **S-CE-DEPOSIT-HIGHER**; **S-CE-NOTICE**. These are tested at unit level only (trim e); there is no tariff-not-found state, because the database refuses such terms (trim d).
- The proposal reference ("Proposal {ref}, version {n}") slot is left for 05.

### 5. Home
Landlords see no new cards. Order: "Your leads" (existing), then "Approvals" (super admins), then "My requests", then "Coming in the next releases".

#### H1. "Approvals" card (super admins only)
- **Heading:** "Approvals", with link "Open approvals →" to `/approvals`.
- **Tiles** (same style as "Your leads"): "Waiting for your approval" (count of waiting requests the viewer may decide; own requests excluded) and "Overdue" (those waiting over 3 working days). The number is red only when above 0, and the label always says what it is.
- **S-H-APPROVALS-LOADING:** numbers show "–".
- **S-H-APPROVALS-EMPTY:** both tiles "0", and the line "Nothing waiting for you."
- **S-H-APPROVALS-ERROR:** tiles replaced by "Couldn't load approvals." and a "Try again" quiet button.

#### H2. "My requests" card (anyone who has asked; staff and super admins)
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

#### H3. "Coming in the next releases"
No change (the "Proposals" card already mentions approval).

### 6. Navigation
- Super admins only: a new item **"Approvals"** (`ClipboardCheck` icon) after "Leads" and "Enquiries", before "Settings".
- When the viewer has requests to decide, a count pill follows the label: "Approvals 3". The pill is white text on the existing nav, with the number as text. Accessible name: "Approvals, 3 waiting". At 0, no pill and the name is "Approvals".
- The count is the same number as the Home tile "Waiting for your approval". It refreshes after any decision, when the window regains focus, and every few minutes (architect to choose; see A-6).
- Staff and landlords: no item. Typing `/approvals` shows the refusal screens (S-Q-NOPERM-*).
- **Phone:** the nav already scrolls sideways; the Approvals item must be reachable, and the count must stay next to its label.

### Answers to the designer (architect)
- **A-1: yes.** At most one waiting extension per lead: a partial unique index, plus a lead-row lock in `request_lead_extension`. The refusal is `approval_waiting_exists`, with the requester's name in your copy.
- **A-2: in the database functions.** Your note texts are used exactly (Data model: lead-history notes). Dates print as "2 Jan 2027".
- **A-3: on the server.**
  - `approval_overview.waiting_working_days` and `overdue` are holiday-aware, and `decision_working_days` feeds "Decided after {n working days}".
  - Overdue means waiting is **greater than** `escalation_working_days`, which matches your "longer than 3". Sankar confirmed it (Q2).
- **A-4: yes, in the message itself.**
  - The refusal text is your S-DEC-ALREADY-DECIDED copy, built in the database with the decider's name, India time and reason. The `hint` is `approval_already_decided`. No second read is needed, though the sheet still refreshes the list on Close.
  - S-DEC-ALREADY-CLOSED, S-DEC-SELF and S-WD-ALREADY-DECIDED work the same way.
- **A-5: yes, always true.** A trigger on `leads` closes waiting requests in the same transaction as any won or lost change. The Won and Lost sheets' extra line shows when `lead_extension_state.extension_waiting` is true.
- **A-6:** the nav and Home counts refetch on window focus, every 2 minutes, and after any approval action (FR-2 `useWaitingForMe`).
- **§8 data needs:** all met.
  - Per request: `approval_overview`.
  - Per lead: `lead_extension_state` and `useLeadApprovals`.
  - The viewer's counts: `useWaitingForMe`.
  - Refusals: hint codes.
  - Service and location names for C4 travel in `terms`, because 05 writes them.

### Copy alignment (architect)
Every database message and lead-history note in FR-1 now uses the designer's wording, except these:
1. **Notice period in days (C4).** The tariff stores notice in months (`tariffs.notice_months`), so `terms.notice` and the effect text use months ("Notice: Tariff 2 months → Requested 1 month", "1 month shorter than the tariff"). The designer's day-based copy can't be produced without inventing a month length.
2. **S-CE-MISSING (tariff not found)** was removed at the gate (trim d). It can't happen: `check_approval_terms` requires a tariff on every price line.
3. **Numbers fixed in the copy.** "longer than 3 working days", "over 3" and "Up to 30 days from today" come from `escalation_working_days` and `close_or_extend_silent_days`. The screens should fill them from the settings, as the database messages do (`date_out_of_range` uses the setting).
4. **Month abbreviations in database text.** Postgres prints "Sep", while `fmtDate`'s `en-IN` format may print "Sept". Other months match. This is cosmetic, and only in database-built messages and notes.
5. **Messages the designer didn't word** stay as written in FR-1:
   - "Only a super admin can approve or reject requests."
   - "Only the person who asked, or a super admin, can withdraw this request."
   - "Give a reason for withdrawing it."
   - "Add a reason to approve." / "Add a reason to reject." (taken from the designer's disabled-button hint)
   - the terms messages (05 only)
   - "Request not found." / "Lead not found."
   - the guard-trigger messages (only reachable by direct SQL)
6. **Client-side texts**, by design: the generic "Couldn't …" errors and S-DEC-STALE-CODE's second-failure text.

### Designer readings (confirmed at the gate, 2026-12-10)
- **Decisions are made only on `/approvals`.** FR-1 doesn't depend on where the button is. Supported and confirmed.
- **P-3: Approve is off once the asked date is today or earlier.** FR-1 refuses with `date_passed` and the designer's copy. This tightened the first draft, which allowed approving on the date itself. Q4, confirmed.
- **P-2: a reply while a request waits still allows approval.** FR-1 doesn't check the flag when deciding. Q3, confirmed. The queue no longer shows S-Q-NOT-FLAGGED (trim c), so the decider sees the lead's state by opening the lead.

## Test strategy
Author: sdlc-tester · 2026-12-10. Stage 2 draft (a84332b), updated after the spec gate (Sankar, "confirm all"; architect 6c3d2d8). Mapped against AC-1 to AC-25 and AC-U1 to AC-U10 as approved, with Q1–Q9 answered and trims (a)–(e) applied. No test is written yet. They come at Stage 3b, red first, with one `test:` commit per plan step.

00a and 00b's conventions carry over unchanged:
- exact strings;
- HTTP 200 asserted before every "0 rows" REST check;
- waits on state only, with no `waitForTimeout` or sleep (the TOTP window helper is the one exception);
- `retries: 0`, `forbidOnly`, `workers: 1`, and no `skip`/`fixme`/`.only`;
- made-up data and `@example.test` only;
- the service key stays in Node.

### What the gate changed here
- **Added rows:** AC-20 to AC-25, FR-5 (Sheet), and the audit-row checks in AC-5, AC-9 and AC-10.
- **Changed rows:** AC-2 (Q8), AC-4 (Q1, confirmed), AC-15 (now pure text; rendering is AC-21), AC-U3 (FR-5), AC-U4 (no "show more") and AC-U10 (no landlord lead-URL screen).
- **Removed:** the landlord lead-URL step (trim a); Decided paging and "Show more" (trim b); S-Q-NOT-FLAGGED, "extended n times before" and `useQueueLeadStates` (trim c); S-CE-MISSING (trim d); C4 in e2e, S-CE-PHONE included (trim e).
- E1–E6 are approved.

### Levels and where each lives
| Level | Runner | Files (new unless marked) | Planned size |
|---|---|---|---|
| DB | `tests/run.sh` → `npm run test:db` (Postgres 16, PR CI and the local workstation; never hosted) | `tests/approvals.sql`, run after `tests/rls.sql`; `tests/approvals-race.sh`, called by `run.sh` after `approvals.sql` and before the migration re-run; `tests/rls.sql` (one check updated, E1) | about 150 `ok` lines in `approvals.sql`, 3 in the race script. The exact count is captured from the first green run |
| Unit | Vitest + jsdom + Testing Library (`npm test`) | `web/src/shared/supabase.test.ts`; `web/src/shared/ui.test.tsx` (new `describe` blocks only); `web/src/staff/auth/Reverify.test.tsx`; `web/src/staff/approvals/{effect.test.ts,CommercialEffect.test.tsx,status.test.tsx,data.test.ts,ApprovalsPage.test.tsx}`; `web/src/staff/leads/{LeadFlag,Extensions}.test.tsx`; `web/src/staff/pages/Home.test.tsx`; `web/src/staff/Layout.test.tsx` | about 150 cases. The Sheet cases run ×2 (plain and StrictMode), as in today's file |
| a11y | in the unit files above (roles, names, `role="alert"`, focus, `<time>`), plus keyboard, focus and phone checks in e2e | as above, plus `approvals.spec.ts` and `sheets.spec.ts` | about 60 of the unit cases (38 of them are Sheet cases) and about 10 e2e tests. No axe-core: adding it would change `web/package.json`, which only the builder may do through the plan. It isn't needed to prove AC-U1 to AC-U10 |
| e2e | Playwright, `e2e` project (local stack in PR CI; dev nightly) | `web/e2e/specs/approvals.spec.ts`, `approvals-access.spec.ts`, `leads-flag.spec.ts` (characterization), `sheets.spec.ts` (FR-5 on the existing sheets); `web/e2e/helpers/approvals.ts` | about 33 tests |
| Smoke | Playwright, `smoke` project | `web/e2e/smoke/smoke.spec.ts`: one new test appended | 1 |
| CI evidence | `gh run list` on the PR workflow | none (cited in the PR) | AC-25 |

**No new Playwright project.** The phone runs (AC-17, AC-U9, and FR-5's narrow-screen focus) use `test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })` inside a `describe`, on Chromium. So `playwright.config.ts` and `tests/tools/playwright-projects.test.mjs` stay unedited. AC-U9's "e2e phone project" means these `describe` blocks.

### AC → test map
"Red first" gives the expected reason the verifier must see before the builder starts. Every row joins the regression suite (PR CI, and nightly on dev for e2e) unless it says otherwise. No row is safe for prod smoke except the smoke test itself.

| AC | Level | Test file | Check (one line) | Red first (expected reason) |
|---|---|---|---|---|
| 1 Ask | DB | `tests/approvals.sql` §1 | A non-owner staff user and a super admin each ask on a flagged lead. Each gets one `waiting` row (`ref ~ '^AP-\d{5}$'`, requester, reason, `requested_at`, `extend_until`), the exact note "Asked for more time until {date}: {reason}", an `audit_events` insert carrying the reason, `APPROVAL_REQUESTED` with `{type, lead_id}`, `extension_waiting` true, and `close_or_extend` **still true**. A 10-character reason is accepted (Q9) | `function public.request_lead_extension(uuid, date, text) does not exist` |
| 2 Ask refused (incl. Q8) | DB | `approvals.sql` §2 | Each refusal is checked by a new helper, `_refused(sql, message, hint)`: exact `sqlerrm`, exact `hint` (or null), and **nothing written** (the counts of `approval_requests`, `lead_activities`, `audit_events` and `business_events` are unchanged). Cases:<br>• won lead and lost lead (`lead_closed`);<br>• a second ask (`approval_waiting_exists`, naming the first requester);<br>• an unflagged lead (`lead_not_flagged`);<br>• **a lead whose approved extension is still active, even though its attempts or silence would flag it** (`lead_not_flagged`, Q8);<br>• today, yesterday and `today + silent_days + 1` (`date_out_of_range`, with `{max date}` from the setting);<br>• a 9-character reason;<br>• landlord, disabled staff, `aal1`, a user with no staff account, and anon (no claims), each refused with no hint | as AC-1 |
| 3 Approve | DB | `approvals.sql` §3 | Super B approves Super A's request, and a staff request (fresh code, reason "ok!", the 3-character boundary). Decision, reason, decider and time are set. `close_or_extend` is false. `extension_active` is true and `extension_count` goes 0 → 1. The note is exact, the audit row's reason is the decision reason, and `APPROVAL_APPROVED` is logged | `decide_approval` does not exist |
| 4 Flag returns (Q1) | DB | `approvals.sql` §4 (dated rows inserted as table owner; the check constraints still apply) | Lead silent since day −46. Approved extension ending today: not flagged (the last day counts). Ending today − 1: flagged straight away (Q1, confirmed). Unanswered attempts before `decided_at` aren't counted, and four after it flag the lead again. A reply after approval resets the count from the reply. `silent_days` still counts from the last reply, not from the approval. Rejected, withdrawn and `no_longer_needed` rows never unflag | `relation "public.approval_requests" does not exist` |
| 5 Reject, ask again (+ audit) | DB | `approvals.sql` §5 | After a reject: still flagged; `approval_overview` gives `status = 'rejected'`, the reason and `decider_name` to a staff reader; the note "Extension request rejected by {decider}: {reason}"; `APPROVAL_REJECTED`; and **an `audit_events` `update` row on `approval_requests` for this request with `reason` = the decider's reason**. A second ask then succeeds, and both rows remain | as AC-3 |
| 6 No self-decision (Q7) | DB | `approvals.sql` §6 | Super A deciding their own request gets the exact `approval_self` message (`{other super admins}` built by the test's own query: active super admins other than the caller, full name else email, sorted, joined with " or "). Super B can decide it. Super A **can** decide a staff request on a lead Super A owns (Q7: only the requester is blocked). The owner's direct `insert` or `update` setting `decided_by = requested_by` with approved or rejected is refused by `approval_not_self_decided` | as AC-3 |
| 6 (screen) | e2e + unit | `approvals.spec.ts` "own request"; `ApprovalsPage.test.tsx` S-Q-OWN, S-DEC-SELF | The e2e super's own request shows the S-Q-OWN note and no Approve or Reject in that card's group, and isn't counted in the nav or Home tile. A server `approval_self` refusal shows S-DEC-SELF with `role="alert"` and footer "Close" | page and component don't exist |
| 7 Who decides | DB | `approvals.sql` §7 | Staff, landlord, `aal1`, no-account and anon are refused with "Only a super admin can approve or reject requests." A super admin at `aal2` (code 30 minutes old) gets `code_not_fresh`. Approve with `extend_until = today` gets `date_passed` with the exact copy, while reject on the same row succeeds. A reason under 3 characters gets "Add a reason to approve." / "Add a reason to reject." Each is checked for nothing written | as AC-3 |
| 7 (screen) | unit + e2e | `ApprovalsPage.test.tsx` S-DEC-STALE-CODE; `approvals.spec.ts` fresh-code step | `code_not_fresh` re-runs `useFresh()` exactly once, then shows the second-failure text. In e2e, the page clock moves 11 minutes, "Confirm it's you" opens on top of the decision sheet, and the reason is kept | as above |
| 8 First decision wins | DB | `approvals.sql` §8 (sequential); `tests/approvals-race.sh` (two real sessions) | Sequential: a second decide on approved, rejected, withdrawn and both no-longer-needed rows gets the exact `approval_already_decided` / `approval_already_closed` texts, and the row is unchanged. **Race** (detail below): session A decides and holds the row; session B is proved blocked on the row lock; A commits; B gets A's "already approved … Nothing was changed." with hint `approval_already_decided`; exactly one decision is recorded, A's | race: `decide_approval` does not exist (session A fails first) |
| 8 (screen) | e2e | `approvals.spec.ts` "already decided in another tab" | Two pages from the super's saved sign-in. Page A opens Approve and types a reason. Page B approves the same request. Page A submits and sees S-DEC-ALREADY-DECIDED (`role="alert"`, exact text naming E2E Super, the time and B's reason), and the footer is "Close". Closing shows the card under Decided | page doesn't exist |
| 9 Withdraw (+ audit) | DB | `approvals.sql` §9 | The requester withdraws without a fresh code (`aal2`). A super admin withdraws someone else's request. Another staff user is refused with the exact text. The result: `status = 'withdrawn'`, the note, `APPROVAL_WITHDRAWN`, still flagged, and **an `audit_events` `update` row with `reason` = the withdrawal reason and `actor` = the person withdrawing** (checked for both the requester and the super admin case). Withdrawing a decided request gets the withdraw-form `approval_already_decided` text; withdrawing a closed one gets the AC-8 closed texts | `withdraw_approval` does not exist |
| 9 (screen) | e2e + unit | `approvals.spec.ts` "withdraw from the lead page"; `LeadFlag.test.tsx` S-WD-* | The staff user withdraws from the banner, sees the toast "Request withdrawn", the banner returns to S-L-FLAG, and the Extensions row says "Withdrawn". S-WD-ALREADY-DECIDED has `role="alert"` | banner has no "Withdraw request" |
| 10 No longer needed (+ audit) | DB | `approvals.sql` §10 | `mark_lead_won` and `close_lead_lost` (unchanged calls) each close the waiting request: `decision = 'no_longer_needed'`, the exact reason, `decided_by` = the closer, `closed_because` won or lost, the note, and `APPROVAL_CLOSED` with `stage`. Audit, checked for both won and lost:<br>• the request's `audit_events` `update` row has `reason` "The lead was won" / "The lead was lost";<br>• **the lead's own `update` audit row keeps the reason given to the won or lost call**, proving `pb.reason` was restored;<br>• `current_setting('pb.reason')` after the call equals the caller's reason.<br>A decided request on the same lead is untouched. Reopening doesn't revive it. A lost close needs no approval | as AC-1 |
| 11 Nothing rewritten | DB | `approvals.sql` §11 (as table owner) | Updating each request column (`type`, `lead_id`, `target_*`, `extend_until`, `terms`, `reason`, `requested_by`, `requested_at`, `ref`) is refused with the exact guard text. So are changing a decision, changing a void, voiding a waiting row, `delete` and `truncate`. `authenticated` holds exactly `SELECT` on the table and both views, and nothing on `approval_ref_seq` (grants.sql check 4 also covers this, unedited) | as AC-1 |
| 12 Who sees what | DB + e2e | `approvals.sql` §12 (inside `begin … rollback`); `approvals-access.spec.ts` | DB: row counts on the three relations. Super admin and staff see every row. Landlord, disabled staff, `aal1`, signed-out and no-account see 0 rows each. The policy form is covered by `rls.sql` §2, unedited, and the policy set by `rls.sql` §1 (E1). e2e: the landlord token gets HTTP 200 and `[]` from all three relations, while the staff token reads the same request (**not** the service client, which has no access to the new objects: T6). The landlord's `rpc/request_lead_extension` is refused with "Only the Pulsebay team can ask for more time.", and the staff read count is unchanged | DB as AC-1; e2e: REST answers 404 (relation not found), not 200 |
| 13 Overdue (Q2) | DB | `approvals.sql` §13 | `working_days_between`: (Mon 14 Dec 2026, Thu 17 Dec) = 3; (Mon 14, Fri 18) = 4; (Sat 12, Mon 14) = 1 (Sunday skipped); (d, d) = 0; a reversed range = 0. With a made-up holiday on Wed 16 Dec 2026, (Mon 14, Fri 18) = 3. A precondition check fails if a seeded holiday falls in that week. `approval_overview` relative to today: back-date `requested_at` to the IST day d3 with exactly 3 working days to today (found by walking back with `is_working_day`), giving `overdue` false; d4 gives true; with `escalation_working_days` set to 2 (as owner, inside a rollback), d3 is true. Decided rows have `waiting_working_days` null, `overdue` false and the expected `decision_working_days`. The last is also metric 5's median input (the note under AC-25) | `working_days_between` does not exist |
| 14 Price, deposit, notice | DB | `approvals.sql` §14 (called as `postgres` with `_as()` claims, because the functions are internal) | Valid `price_exception`, `deposit_change` and `notice_change` terms are accepted. Refused, each with its exact message: every line at tariff; 350000.5 paise; −1 paise; deposit equal to tariff; notice equal to and longer than tariff; key `discount`; a second waiting request for the same version. Approve → `approved_request_for` returns the id; another version returns null; after `void_approval` it returns null; voiding twice is refused; voiding an extension is refused. **Not executable by API roles:** `authenticated` and `service_role` hold no EXECUTE on any of the 14 internal functions (exact list), and hold EXECUTE on exactly the 4 browser functions | `function public.insert_approval_request(...) does not exist` |
| 15 Effect text | unit | `web/src/staff/approvals/effect.test.ts` | Pure `commercialEffect()` output, exact `toEqual` on `{ rows, overall }` with the plain "→":<br>• S-CE-PRICE-ONE (6 seats);<br>• S-CE-PRICE-MANY (three lines, one "At tariff", plus "Overall: … (8.3%)");<br>• S-CE-DEPOSIT-LOWER and S-CE-DEPOSIT-HIGHER;<br>• S-CE-NOTICE (months);<br>• one line above tariff;<br>• rounding 12.5 / 8.3 / "13%" (no ".0"). | `Failed to resolve import "./effect"` |
| 16 Unchanged | DB + nightly | `tests/leads.sql`, `tests/grants.sql`, `tests/rls.sql` §2–3, `tests/foundation.sql`, `tests/settings.sql` **unedited**; `run.sh`'s "every migration ran a second time" (migration 4 re-run after FR-1); new `approvals.sql` §16 plan check; nightly `hosted/speed.spec.ts` | `approvals.sql` §16 sets up 2,018 made-up leads, an approved extension on 20 of them, and aal2 staff (inside a rollback). `explain analyze` of the lead page then shows the `ext` aggregate over `approval_requests` running once (Actual Loops = 1), alongside `act`. Speed: the first nightly after Sankar's dev push (FR-4) is the evidence. It can't be red-first | `ext` check: `relation "public.approval_requests" does not exist` |
| 17 End to end | e2e | `approvals.spec.ts` "journey" at 1280 × 800 and at 390 × 844 | Each size uses its own run-tagged lead owned by the staff fixture, flagged by four `no_answer` calls logged with the staff token. Then:<br>1. The staff user asks in the UI.<br>2. The super admin rejects on `/approvals` (fresh code, reason).<br>3. The staff user sees "Your last request was rejected by E2E Super on {date}: "{reason}"".<br>4. The staff user asks again.<br>5. The super admin approves.<br>6. The lead page shows "Extended until {date}" with no flag banner, and the staff user's Home "Close or extend" tile drops by exactly 1 from the value read before. | `/approvals` route missing; no "Ask for more time" button |
| 18 Counts (Q5) | unit + e2e | `approvals/data.test.ts`, `Home.test.tsx`, `Layout.test.tsx`; `approvals.spec.ts` | Unit, with the fake PostgREST:<br>• `useWaitingForMe` sends exactly two head counts (`status=eq.waiting&requested_by=neq.{me}`, and the same plus `overdue=is.true`), none for non-super users, with `refetchInterval` 120000;<br>• `useMyRequests` returns waiting oldest-first, then decided in the last 14 days newest-first (system time fixed; a row decided 15 days ago is excluded), at most 5 rows plus "{n} more".<br>e2e: the nav name equals "Approvals, {n} waiting", where n is the staff token's REST count of waiting requests not raised by E2E Super (HTTP 200 first). Raising one more makes it n + 1; the super's own request leaves it at n | hooks and components don't exist |
| 19 Codes reach the screen | unit | `web/src/shared/supabase.test.ts` | For each of the 9 codes, a stubbed PostgREST 400/403 body `{message, hint: code}` makes `rpc()` reject with an `RpcError` that is `instanceof Error`, whose `message` is the database text unchanged and whose `hint` is the code. With no hint, `hint` is undefined | `expected undefined to be 'lead_closed'` (today's `Error` carries no hint) |
| 20 Queue page | unit + e2e | `ApprovalsPage.test.tsx` (fake PostgREST, made-up rows); `approvals.spec.ts` (journey) | Unit:<br>• Waiting is in `requested_at` ascending order (rows served out of order).<br>• Each card has: the type label; the lead link to `/leads/{id}` with its ref; "More time until {date} ({n} days from today)" (system time fixed); the reason; "Asked by X · Lead owner Y" and the same-person form "Asked by X (lead owner)"; "Sent {date-time} · Waiting {n working days}", including "Waiting since today" and "Waiting 1 working day"; and the Overdue badge plus "— overdue" only when `overdue`.<br>• Approve and Reject appear only on others' requests. S-Q-OWN appears on own requests. S-Q-DATE-PASSED shows Approve disabled with the exact note.<br>• Decided: the request asks `limit=50` and `order=decided_at.desc,id.asc`, with no `offset` and no "Show more" button; each row has its status, who acted and when, or "No longer needed: the lead was won", the reason and "Decided after {n working days}".<br>• States S-Q-LOADING, S-Q-ERROR (with "Try again" refetching), S-Q-EMPTY-WAITING, S-Q-EMPTY-ONLY-OWN and S-Q-EMPTY-DECIDED, each with exact copy.<br>• Trim c: a card contains none of "attempts without a reply", "No reply for", "Extended" and "extensions before". | `Failed to resolve import "./ApprovalsPage"` |
| 21 C4 block renders | unit | `web/src/staff/approvals/CommercialEffect.test.tsx` | Rendering the block for S-CE-PRICE-ONE (6 seats), S-CE-DEPOSIT-LOWER and S-CE-NOTICE gives:<br>• visible text (`textContent` with `aria-hidden` nodes kept) equal to FR-3's lines;<br>• every "→" inside an `aria-hidden="true"` element;<br>• the accessible text (aria-hidden removed) reading "… changed to …" in its place;<br>• "less", "below tariff" and "shorter" present as text.<br>No e2e (trim e). | import fails |
| 22 Second extension | DB + unit | `approvals.sql` §22 (dated rows as owner, then the real functions); `Extensions.test.tsx` | DB, on a lead whose first approval (back-dated) ended yesterday and which is flagged again:<br>• `request_lead_extension` and `decide_approval` (Super B, fresh) succeed;<br>• `extension_count` = 2, and `extended_until` = the second end date;<br>• attempts dated between the two approvals no longer count (`unanswered_attempts` = only those after the second `decided_at`);<br>• not flagged up to and including the second end date.<br>A further ask while the second extension is active gets `lead_not_flagged`. Unit: the sub-line reads "No extensions yet" / "Extended once" / "Extended 2 times" for counts 0 / 1 / 2 | DB as AC-1; unit: import fails |
| 23 Lead banner and Extensions card | unit + e2e | `web/src/staff/leads/LeadFlag.test.tsx`, `Extensions.test.tsx`; `leads-flag.spec.ts` (after the build), `approvals.spec.ts` | Unit, one case per state with made-up data: S-L-FLAG, S-L-FLAG-AFTER-REJECT (decider, date, reason; "Ask again"; the "The last request, from {requester}, …" form when someone else asked), S-L-FLAG-AFTER-EXTENSION, S-L-WAITING, S-L-EXTENDED (info strip, no flag heading), and no banner. In S-L-WAITING:<br>• "Withdraw request" shows for the requester and for a super admin, but not for another staff user;<br>• "Decide in Approvals" shows for a super admin on someone else's request only;<br>• the Overdue badge shows only when `overdue`.<br>Every state's text is checked to exclude "Super-admin extensions arrive with the approvals queue.". The Extensions card lists every request newest first. The Won and Lost sheets show "The waiting request for more time will close as no longer needed." only when `extension_waiting` is true. e2e: S-L-FLAG, S-L-WAITING, S-L-FLAG-AFTER-REJECT and S-L-EXTENDED are each seen in the AC-17 journey | import fails; e2e: no "Ask for more time" |
| 24 Nav and Home per role | unit + e2e | `Layout.test.tsx`, `Home.test.tsx`; `approvals-access.spec.ts` | Nav link lists, exact and in order:<br>• super admin: ["Home", "Leads", "Enquiries", "Approvals", "Settings", "Team"], with the pill only when n > 0;<br>• staff: ["Home", "Leads", "Enquiries", "Settings"];<br>• landlord: ["Home"].<br>Home cards: the super admin sees "Your leads", "Approvals", "My requests", then "Coming in the next releases"; staff see no "Approvals" card; a landlord sees neither new card. `/approvals` per role: the queue, S-Q-NOPERM-STAFF, S-Q-NOPERM-LANDLORD. e2e repeats the three nav lists and the two refusals with the real sign-ins. **Trim a:** the landlord on `/leads/{id}` still sees "Lead not found" (characterization, green before and after) | super nav has no "Approvals" |
| 25 CI speed in proof of done | CI evidence | the PR's evidence table | The final PR run is fully green. The median wall-clock duration (created → updated) of the PR workflow over the feature's last 3 code runs (not docs-only skips) is ≤ 10 minutes, read with `gh run list --branch feat/04-approvals-queue --json databaseId,createdAt,updatedAt,conclusion`. The run ids and minutes are cited in the PR body. No test file: it is a measurement, recorded by the verifier at Stage 5 | n/a (measurement) |
| U1 Labels | unit | `LeadFlag.test.tsx`, `ApprovalsPage.test.tsx` | `getByLabelText` finds exactly one control for each of the five labels. Every `<label>` in the new sheets contains one `input`/`textarea`/`select`. "Show" is `role="group"` with `aria-labelledby`. Each card's actions are a group named by the card heading | components don't exist |
| U2 No colour only | unit | `web/src/staff/approvals/status.test.tsx` | Each of the six statuses renders its exact word plus an `svg`. Overdue renders "Overdue", and the card line ends "— overdue". (The effect's words are AC-21) | import fails |
| U3 Dialog focus (FR-5) | unit + e2e | `ui.test.tsx`, `Reverify.test.tsx`, `ApprovalsPage.test.tsx`; `sheets.spec.ts`, `approvals.spec.ts` | See "FR-5: the shared Sheet" below | see below |
| U4 Keyboard | e2e + unit | `approvals.spec.ts`; `ApprovalsPage.test.tsx` | A whole ask (Tab, type, Enter on the button) and a whole reject use the keyboard only, and the Waiting/Decided filter switches with the keyboard. Enter in a reason box adds a newline and sends nothing (unit: no rpc call). There is no "show more" (trim b) | page doesn't exist |
| U5 Announcements | unit | `ApprovalsPage.test.tsx`, `LeadFlag.test.tsx` | Each blocking in-sheet outcome (ALREADY-DECIDED, ALREADY-CLOSED, SELF, WD-ALREADY-DECIDED, ASK-ERROR) is inside `role="alert"`, and `document.activeElement` doesn't change when it appears | as above |
| U6 Counts with words | unit + e2e | `Layout.test.tsx`, `Home.test.tsx`; `approvals.spec.ts` | The nav link's accessible name is "Approvals, 3 waiting", or "Approvals" at 0. The tiles read "3 Waiting for your approval" and "1 Overdue". Loading shows "–" with accessible name "Loading" | as above |
| U7 Structure | unit | `ApprovalsPage.test.tsx` | Exactly one `h1` "Approvals". Each card has a heading containing the type label and lead title. Every date is in a `<time>` with a valid `dateTime` | as above |
| U8 Disabled explains | unit | `ApprovalsPage.test.tsx`, `LeadFlag.test.tsx` | "Send request" disabled → "Add a reason of at least 10 characters to send." is visible. Approve or Reject disabled → "Add a reason to approve." / "…reject." Date passed → the date-passed text | as above |
| U9 Phone | e2e | `approvals.spec.ts` phone `describe` | At 390 × 844, `document.documentElement.scrollWidth <= innerWidth` on `/approvals`, the open decision sheet, the lead page (banner and Extensions card) and Home. The Approve and Reject bounding boxes are ≥ 44 px tall and inside the viewport without zoom. C4 isn't checked here (trim e) | route missing |
| U10 Refusals | e2e + unit | `approvals-access.spec.ts`; `ApprovalsPage.test.tsx` | Staff on `/approvals` see "Only super admins decide approvals" and the "Go to Home" link. Landlords see "Approvals are for the Pulsebay team". No spinner remains (`.animate-spin` count 0) | the route renders nothing |

### FR-5: the shared Sheet (plan step 1; AC-U3)
**Characterization first.** `ui.test.tsx` gets a new `describe("Sheet (characterization)")`, ×2 modes, committed green before any `ui.tsx` change. It must stay green after FR-5:
- the sheet is `role="dialog"` with `aria-modal` and `aria-label` = the title;
- the title is an `h2`;
- the "Close" button calls `onClose`;
- a backdrop click calls `onClose` (no `busy` given);
- Escape with one sheet open calls `onClose` once;
- the footer renders only when given;
- `open={false}` renders nothing.

The four existing scroll-lock cases and the three Field cases are unedited. **A constraint for the builder:** they query the lower sheet with `getByRole("dialog", { name: "New lead" })` while "Confirm it's you" is open on top. So FR-5 must not hide the lower sheet from the accessibility tree (no `aria-hidden` or `inert` on it). The trap is a focus trap only.

Today's focus behaviour and Escape-closes-both are deliberately **not** locked in, because FR-5 changes them.

**New behaviour (red first), `ui.test.tsx` `describe("Sheet focus and stack (FR-5)")`, ×2 modes.** The harness reuses `TwoSheets`, adding an opener button and two fields. The screen width comes from a `window.matchMedia` stub (jsdom has none), with `(min-width: 768px)` as Tailwind's `md`. Cases:
1. Wide screen: on open, the first field is focused.
2. Narrow screen: on open, the `h2` heading is focused, and it has `tabIndex = -1`.
3. Tab from the last focusable element goes to the first. Shift+Tab from the first goes to the last. Both stay inside the top sheet when two are open.
4. Escape with two sheets open calls only the top sheet's `onClose`. The lower sheet stays open with its typed value.
5. A second Escape then closes the lower sheet.
6. On close, focus returns to the opener button.
7. If the opener was removed while the sheet was open, focus goes to `returnFocus` (given as a ref).
8. The same, with `returnFocus` given as a function.
9. With `busy` true, Escape doesn't call `onClose`.
10. With `busy` true, a backdrop click doesn't call `onClose`.
11. With `busy` true, the "Close" button is disabled or calls nothing. The architect should confirm which.
12. When `busy` goes back to false, Escape closes again.
13. When the inner "Confirm it's you" closes, focus returns to the lower sheet's button that opened it.

Red reasons: 1, 2, 3, 6, 7, 8 and 13 fail with focus on `body`. 4 fails because both `onClose`s are called. 9 and 10 fail because `onClose` is called. 11 and 12 fail because there is no `busy` prop yet (a type error at typecheck).

**`Reverify` passes `busy` (`web/src/staff/auth/Reverify.test.tsx`, new).** `supabase.auth.mfa` is mocked with `vi.mock` and a verify promise held open. While it is pending, Escape and a backdrop click leave "Confirm it's you" open. After it resolves, the sheet closes and focus goes back to the button that triggered `useFresh()`. Red: Escape closes it.

**Existing sheets in a real browser (`web/e2e/specs/sheets.spec.ts`, new; desktop unless marked).** Nothing is saved: each test ends with Cancel or Escape, and no row is written.
- **Team, "Invite someone" (super):**
  - opening focuses the email field;
  - Tab cycles inside the sheet;
  - Escape closes it, and focus returns to "Invite someone".
- **Reverify stacked over a form (Team):**
  1. Clock +11 minutes, fill the invite and press "Send invite", so "Confirm it's you" opens on top.
  2. Escape closes only "Confirm it's you". The invite sheet is still open with the typed email, and focus is back on its submit button.
  3. Cancel. No invite was created (super token REST count unchanged, HTTP 200).
- **Prices, "Price for {service}" (super), the same stack:** "Confirm it's you" opens over the price sheet. Escape leaves the price sheet open with its values. Cancel. The tariff count is unchanged.
- **Leads, "New lead" (staff):** focus moves into the sheet, and Escape returns focus to "New lead".
- **Leads, "Log a contact" (staff), on a run-tagged lead:** focus moves into the sheet, Shift+Tab is trapped, and Escape closes the sheet with nothing logged.
- **Settings, "Add a location" (super):** focus moves into the sheet, and Escape returns focus to its opener.
- **Narrow screen (390 × 844), Leads, "New lead":** the sheet's heading is focused, not the first field.

Red: focus isn't inside the sheet, and Escape on the stacked "Confirm it's you" also closes the form.

The existing `team.spec.ts`, `prices.spec.ts` and `leads.spec.ts` stay **unedited and green**. That is the evidence that every existing caller keeps working without changes. None of them presses Escape or relies on focus today.

### Detail: DB checks
- **FR-1's proof run is not a test deliverable** (architect's note, kept). Nothing in it is copied into the suite. The checks are written fresh from the ACs.
- **`tests/approvals.sql` shape.** It follows `rls.sql`: `\set ON_ERROR_ROLLBACK on`, every `set role` paired with its own `reset role`, and results carried back with `set_config`.
  - §1–§11, §13 (except the setting change), §14 and §22 are committed. That way the migration re-run at the end of `run.sh` runs with approval rows present, which also proves FR-1 is idempotent over data. The rows are made up and append-only by design, in a throwaway `cctest`.
  - §12, §16 and §13's setting change run inside `begin … rollback`.
- **Personas (made-up):**
  - `ap-super-a@example.test` "E2E Approvals Super A" and `ap-super-b@example.test` "E2E Approvals Super B": the two super admins for AC-6, AC-8, AC-22 and the race;
  - `ap-staff@example.test` "E2E Approvals Staff" (lead owner) and `ap-staff-2@example.test` "E2E Approvals Staff Two" (non-owner requester; also the "other staff" refused withdraw);
  - `ap-landlord@example.test` (linked to a made-up location `APRX`), `ap-disabled@example.test` (status disabled) and `ap-unknown@example.test` (no staff account).

  Leads are "E2E Approvals Contact n" at "E2E Approvals Co", with `ap-lead-n@example.test` emails and no phone numbers.
- **`ok` lines are fixed strings.** Exact-copy comparisons happen inside the check, and only a failure message prints the values. This matters for two reasons:
  - `{other super admins}` includes `foundation.sql`'s bootstrap users (`@pulsebay.in`, recorded local-only debt);
  - `tests/tools/fixtures/run-sh/pass.txt` is captured from a green run and sits under `fixture-hygiene.test.mjs` rule 1, so no `@pulsebay.in` address may reach an `ok` line.
- **`_refused(sql, msg, hint)`** is defined in `approvals.sql` (tester-owned). It runs the statement and reads `PG_EXCEPTION_HINT` through `get stacked diagnostics`. Then it asserts the exact message and hint (null where AC-2 says "no hint"), and the four row counts before and after. The existing `_fails` can't see hints or messages, so it isn't used for coded refusals.
- **Audit checks (AC-5, AC-9, AC-10).**
  - Each finds the `audit_events` row by table `approval_requests` and record id, `op = 'update'`, after a watermark (`max(id)` before the call). The test doesn't rely on row counts.
  - It asserts `reason` and, for AC-9, `actor`.
  - AC-10 also finds the lead's own `update` row from the same call and asserts that its reason is the caller's.
  - [Likely] The audit column names (`op`, `table_name`, `record_id`, `actor`, `reason`) are read from migration 1 when the test is written. This is a naming detail, not a design question.
- **Fresh code and time.**
  - `_as(email, 'fresh' | 'aal2' | 'aal1')` from `foundation.sql` controls `mfa_fresh`: 'aal2' is 30 minutes old, so stale.
  - Dates use the real `today_ist()`. Time-based states (AC-4, AC-13, AC-22) are built by inserting dated rows as the table owner. The check constraints still police those rows.
  - No test depends on the weekday it runs on: the d3 and d4 days are computed, and fixed-date cases call `working_days_between` directly.
- **Race, `tests/approvals-race.sh`.** It runs three `psql` sessions on `cctest` with `run.sh`'s `PGHOST`/`PGPORT`, printing `## tests/approvals-race.sh` when `TESTS_FILE_MARKERS=1`, and `ok  …` / `ERROR:  FAIL …` lines in db-junit's format. The steps:
  1. Session C takes `pg_advisory_lock(4204)`.
  2. Session A (Super A, fresh) runs `begin; select decide_approval(r, 'approved', 'E2E race A'); select pg_advisory_lock(4204); commit;`. It now holds the row lock and waits on C.
  3. Session B (Super B, fresh) calls `decide_approval(r, 'rejected', 'E2E race B')`. It blocks on A's row lock.
  4. C polls `pg_locks`/`pg_stat_activity` until B's backend waits on a `Lock` (a `transactionid` or `tuple` lock). The poll is bounded at 10 s and fails with "session B never waited on the row lock". It waits on state, like `expect.poll`; no fixed sleep decides the outcome.
  5. C releases the advisory lock. A commits.
  6. B's stderr holds the exact "E2E Approvals Super A already approved this request at {time}: "E2E race A". Nothing was changed." and `HINT:  approval_already_decided`.
  7. Checks: one decision, `approved` by A; B's error as above; B's session ended cleanly.

  A trap kills the background sessions on any exit, so a failed step can't hang CI.
- **Why the e2e "already decided" isn't a race.** Two Playwright pages can't make two HTTP requests reach the row lock in the same instant, deterministically. So the e2e step proves the screen path, and the race script proves "exactly one decision" with real concurrent sessions.
- **Stage 5 amendment: checks to add (architect, 2026-12-11; findings N4, N5; the tester writes them, red first against today's migration file, before the builder copies the amended FR-1).** All made-up data, fixed-string `ok` lines, no existing check edited. Names below are suggestions; the tester owns the final wording.
  - **`approvals.sql` §8 or §10, "decide on a closed lead that still has a waiting request" (AC-8, AC-10, T8).** Inside `begin … rollback`, as the table owner: `alter table leads disable trigger leads_close_waiting_approvals`, mark a lead with a waiting extension won with a direct `update` (stage, `won_note`, `next_followup = null`, `closed_at`), then, as Super A with a fresh code, `_refused` approve and `_refused` reject, each with "This request closed because the lead was won. Nothing was changed." and hint `approval_already_closed`, nothing written. Repeat for lost (`lost_reason` from an active `lost_reason` ref item). **Red today:** approve gets `lead_closed` with "This lead was closed, so it can't be extended."; reject is accepted ("should have been refused").
  - **`approvals-race.sh`, "decide waits for the lead row lock" (T8).** Session C (postgres) runs `begin; select 1 from leads where id = <lead> for no key update;` on a lead with a waiting request and holds it (advisory-lock pattern as today). Session D (Super B, fresh) calls `decide_approval(<its request>, 'approved', …)`. Poll `pg_stat_activity` (bounded, 10 s) until D waits on a `Lock`; fail with "decide never waited on the lead row lock" if D finishes first. C rolls back; D then succeeds and the request is `approved`. **Red today:** D decides at once (`for no key update` doesn't conflict with the history note's `for key share`, and today's decide takes no lead lock).
  - **`approvals-race.sh`, both orders with `mark_lead_won` (AC-10, T8; regression guards, green today and after).** (1) A decides and holds; B calls `mark_lead_won` and is seen waiting; A commits; B succeeds; the request stays `approved` by A and the lead is `won`. (2) A calls `mark_lead_won` and holds; B decides and is seen waiting; A commits; B gets "This request closed because the lead was won. Nothing was changed." with hint `approval_already_closed`; the request is `no_longer_needed`. Neither session gets `40P01` (deadlock).
  - **`approvals.sql` §13, "working_days_between is bounded" (AC-13, T9).** `working_days_between(date '2000-01-01', date '2100-01-01') = working_days_between(date '2000-01-01', date '2000-01-01' + 3660)`; and `not prosecdef` for `public.working_days_between(date, date)`. **Red today:** the 100-year count is larger, and `prosecdef` is true. (Optional: the same 100-year call inside `set local statement_timeout = '2s'` succeeds; today's text takes about 15 s for year 1 to 9999.)
  - **`approvals.sql` §12 or §13, "staff read the working-day columns through the view" (T9; green today and after).** As `ap-staff@example.test` at `aal2` under `set role authenticated`, a waiting request in `approval_overview` has a non-null `waiting_working_days`, and a decided one a non-null `decision_working_days`. This guards the security-invoker path: dropping the EXECUTE grant would break it.
  - The §14 EXECUTE list stays as it is (`working_days_between` still `true` for browsers).
  - Then raise `MIN_CHECKS` and the captures (E2–E4 pattern) to the new real count; the `CLAUDE.md` and verifier floor text follows (orchestrator, as at step 3a).

### Detail: e2e journeys (`approvals.spec.ts`, `approvals-access.spec.ts`, `leads-flag.spec.ts`)
Each `describe` creates its own run-tagged lead (`runCompany()` naming), owned by the staff fixture, and flags it with four `no_answer` calls through `rpcAs(staffToken, …)`.
- **Journey (AC-17, AC-3, AC-5, AC-20, AC-23), at desktop and phone sizes:** the six steps in the AC-17 row. They are `test.describe.serial` steps sharing the lead, so one failure stops the rest.
- **Withdraw (AC-9):** the staff user asks, then withdraws from the banner.
- **Already decided (AC-8 screen):** two pages, as described in the AC-8 row.
  - Both pages share the super's saved sign-in, and page A must also pass "Confirm it's you".
  - The two TOTP entries use different 30-second windows (the TOTP window helper), because [Uncertain] GoTrue may refuse a code that was already used.
- **Own request (AC-6 screen, AC-18):** the super admin asks on their own flagged lead. `/approvals` shows S-Q-OWN, and the nav count is unchanged. The super admin then withdraws it from the queue card.
- **Keyboard (AC-U3, AC-U4):** a whole reject done with the keyboard only.
  - On close, focus goes to the next waiting card's heading, or to the "Approvals" `h1` when the list is empty (`toBeFocused()`).
  - When "Confirm it's you" closes, focus returns to the decision sheet's Reject button.
- **Access and roles (`approvals-access.spec.ts`; AC-12, AC-24, AC-U10):**
  - staff on `/approvals` see the refusal;
  - `rpc/decide_approval` with the staff token is refused with "Only a super admin can approve or reject requests.";
  - the landlord is refused on `/approvals`, gets 0 rows (HTTP 200) from the three relations, and is refused by the ask RPC;
  - the three nav lists are exact;
  - the landlord on `/leads/{id}` still sees "Lead not found" (trim a).
- **Clean-up:** every `describe`'s `afterAll` closes its lead as lost with the staff token. That closes any waiting request as "no longer needed", so dev's queue doesn't fill with E2E requests.
  - There is no sweep of earlier runs' leftovers. Writing a note on another run's lead would break the run-scope teardown ("lead_activities on a run-tagged lead" means this run).
  - So a crashed run can leave a waiting request on dev. Tests tolerate that: cards are found by this run's lead ref, and counts are asserted as deltas or against a REST count, never as absolute numbers.
- **Expected copy built by the test:**
  - Database-built dates use Postgres' month abbreviations ("Sep"), through a helper in `helpers/approvals.ts`. Screen-built dates use the app's `fmtDate`. This keeps a September nightly from failing on the "Sep"/"Sept" difference (copy alignment item 4).
  - `{deciders}` comes from a service-client read of active super admins (`staff_users` is granted to `service_role` since 00b).
- **Run scope:** no change to `run-scope.teardown.ts`. Every request writes a `lead_activities` note on this run's run-tagged lead, which the teardown already checks (T6). `sheets.spec.ts` writes nothing except the "Log a contact" test's run-tagged lead, which is closed as lost in `afterAll`.
- **Smoke (prod-safe):** one new test appended to `smoke.spec.ts`: "3b. no console errors or page errors on /approvals". Signed out, it renders the sign-in form, and the write listener records no Supabase write.

### Joins the regression suite / smoke-safe
- **Regression (every PR, and nightly on dev where the level runs there):**
  - every new DB check and the race script, in PR CI only (SQL never runs against a hosted project);
  - every unit case;
  - every e2e spec above, including `sheets.spec.ts`. They run in PR CI on the local stack and nightly on dev, where they write made-up, run-tagged rows that are never purged (decision 2026-12-02);
  - the smoke test.
- **Prod-smoke-safe:** only the new `smoke.spec.ts` test (read-only, signed out, with the write listener). None of the approvals or sheets e2e tests is prod-safe: they sign in with fixtures and most of them write.
- **AC-25** isn't a suite member. It is a measurement taken at Stage 5.

### Characterization before touching untested code (committed green, before the builder's step)
1. **`rpc()` (`web/src/shared/supabase.test.ts`, new).** Today:
   - it returns `data` on success;
   - it throws an `Error` whose `message` is `friendly(error.message)`, so "JWT expired" → "Your session expired. Please sign in again.", "permission denied for table x" → "You don't have access to do that.", "Failed to fetch" → "No connection. Check your internet and try again.", and any other message passes through unchanged.

   These stay green after FR-2. AC-19's cases are then added red.
2. **Shared `Sheet`:** see "FR-5: the shared Sheet" above. The existing sheets' e2e specs stay unedited.
3. **LeadDetail banner (`web/e2e/specs/leads-flag.spec.ts`, new).** A run-tagged lead with four `no_answer` calls shows the "Close or extend" heading, then "4 attempts without a reply." as the start of the banner text. A lead with a reply shows no banner. "Lost" closes a flagged lead with a reason and no approval step.
   - It doesn't assert the sentence "Super-admin extensions arrive with the approvals queue."
   - **No existing test asserts that sentence.** Its only occurrence is `web/src/staff/leads/LeadDetail.tsx:68`. So no existing test changes because of the banner.
4. **Home (same spec, staff fixture).**
   - The "Your leads" tiles keep their four labels in order ("Overdue follow-ups", "Due today", "Close or extend", "My open leads"), and "Close or extend" counts the flagged lead.
   - "Coming in the next releases" keeps its five cards.
   - **A constraint for the builder:** `hosted/speed.spec.ts` (unedited) treats Home as ready when exactly one `<p>` has each of the texts "Overdue follow-ups", "Due today" and "Close or extend", each with a numeric previous sibling. The new cards must not add another `<p>` with exactly those texts. The Approvals tile "Overdue" is a different text, so it is fine.
5. **Nav and the landlord lead URL.** `landlord.spec.ts` ("the nav is Home only") and `team.spec.ts` step 5b stay unedited and green.
   - New, in `leads-flag.spec.ts`: the staff nav is exactly ["Home", "Leads", "Enquiries", "Settings"], and a landlord on `/leads/{id}` sees "Lead not found". Both stay green after 04 (AC-24, trim a).
   - The super admin's nav changes, so it isn't characterized. Its new shape is red in `Layout.test.tsx`.

### Changes to existing tests (approved: Sankar's standing technical pre-approval, recorded at the spec gate 2026-12-10)
| # | File | Change | Why it is needed | Why it is equally strict |
|---|---|---|---|---|
| E1 | `tests/rls.sql` §1 "the policy set" | Add `('approval_requests', 's')` to the `t(rel, grp)` list. Change `n = 38` to `n = 40`. The message becomes "public holds exactly the 40 policies of 00b FR-11 and 04 FR-1 (name, table, command, kind, roles; no WITH CHECK)" | FR-1 adds exactly two policies (`require_aal2` restrictive and `staff_read` permissive select, both `{authenticated}`). The architect's proof shows this is the only existing check that fails | It is still exact set equality on name, table, command, kind and roles, with no WITH CHECK. The two added expected lines are the two FR-1 policies, and nothing is widened. Any other extra or missing policy still fails and is named. The rest of `rls.sql` is unedited |
| E2 | `tests/db-junit.mjs` `MIN_CHECKS` | 362 → the real `ok` count of the first green CI run after FR-1 (about 515) | The floor must cover the new checks, so a lost file can't pass quietly | The floor only goes up (the file's own rule). The parsing and failure logic are unchanged |
| E3 | `tests/tools/db-junit.test.mjs` | Its `MIN_CHECKS` constant to the same value; the literal "361" in the `short.txt` suite title and assertion (lines 401, 412) to the new floor − 1 | It mirrors E2 | Same assertions on the same captures; only the numbers move with the floor |
| E4 | `tests/tools/fixtures/run-sh/pass.txt`, `short.txt` | Re-capture `pass.txt` from that real green run's log. `short.txt` = `pass.txt` with exactly one `ok` line removed | The captures must match the new floor. This is the procedure 00b used | They are real output, not hand-edited. `fixture-hygiene.test.mjs` still scans them, and that is why approvals `ok` lines carry no addresses |
| E5 | `tests/run.sh` | Add `tests/approvals.sql` after `tests/rls.sql`, and call `tests/approvals-race.sh` after it, before the manifest and the migration re-run | It runs the new checks | It is additive: no existing step is removed, reordered or relaxed, and the migration re-run stays last |
| E6 | `web/e2e/smoke/smoke.spec.ts` | Append test "3b" (`/approvals` signed out) | It is the read-only check for the new route | It is additive. Tests 1–4 and the write listener are untouched |

Not changed, with the reason:
- `tests/leads.sql`, `grants.sql`, `foundation.sql` and `settings.sql` (proved green unedited, AC-16, T6);
- `tests/parity/manifest.sql` and `web/e2e/helpers/parity.ts` (the reference is built from the migrations);
- `web/src/staff/leads/data.test.ts` (`LEADS_COLUMNS` is unchanged);
- the existing `ui.test.tsx` cases (FR-5 must keep them green; see its constraint);
- `landlord.spec.ts`, `team.spec.ts`, `prices.spec.ts` and `leads.spec.ts` (none asserts the banner sentence, the super admin's nav, focus or Escape);
- `hosted/speed.spec.ts` (see the Home constraint);
- `playwright.config.ts` and `playwright-projects.test.mjs` (no new project);
- `fixtures/users.ts`, `reset.ts` and `run-scope.teardown.ts`.

### Fixtures
- **Made-up only.** Names start with "E2E Approvals" (DB) or use the existing E2E fixtures (e2e). Emails are `@example.test` only. The DB leads carry no phone numbers, and the e2e leads use `runMobile()`. Reasons are plain made-up sentences.
- **No regulated data.** There is no Aadhaar, PAN, GSTIN, CIN, bank detail or real name anywhere. Price terms in `approvals.sql` §14, `effect.test.ts` and `CommercialEffect.test.tsx` use made-up names ("E2E Hot Desk at E2E Centre") and round paise amounts.
- **Two super admins.** These are DB personas only (Super A and Super B), for AC-6, AC-8, AC-22 and the race.
  - The e2e suite keeps the one super fixture. A second one would mean another bootstrap-list entry on dev, another TOTP enrolment, and changes to `users.ts`, `reset.ts` and the protected-row checks. Nothing in 04 needs that: S-Q-OWN uses the super admin's own request, and "already decided" uses two pages of one sign-in. The server-side self refusal between two different super admins is proved in the DB.
- **Working days and holidays.**
  - DB: one made-up holiday, "E2E Approvals Holiday" on 2026-12-16, for the fixed-date cases. A precondition check confirms no other holiday falls in 14–18 Dec 2026. The relative overdue cases use computed d3/d4 days, and a made-up holiday inserted between d4 and today inside a rollback.
  - e2e moves only the page clock (+11 minutes for the fresh code). It never sets dates or holidays. On-screen overdue and the date-passed state are covered by unit tests with `overdue: true` rows and `vi.setSystemTime`.
- **Service key.** It is used only in Node, for the `{deciders}` read and the existing guard and reset. The approval objects get no `service_role` grant (T6), so the tests never read them with the service client.

### Open points for the plan (tester)
- [Likely] **Component tests need a seam for `useMe()` and `useFresh()`.** `AuthCtx` isn't exported today. The plan should give the builder a small export (for example a `MeProvider` used by `AuthProvider`, or exporting the context) in the first UI step.
- [Likely] **How the Sheet tells wide from narrow.** The unit tests stub `window.matchMedia("(min-width: 768px)")`. If FR-5 reads the width another way (for example `innerWidth`), the plan must say so before the red tests are written.
- [Uncertain] **`busy` and the "Close" button.** FR-5 says `busy` blocks Escape and the backdrop. Unit case 11 needs to know whether the × button is also disabled while busy. The architect decides, in the plan.
- [Uncertain] **Order of `{deciders}` in screen copy.** The database sorts by name (`other_super_admins`). FR-2's `usePeople()` order isn't specified. The tests assume the screens sort the same way.
- [Uncertain] **`useMyRequests`: one query or two.** The unit tests assert the returned order and the 5-row cap, not the request shape.
- [Uncertain] **Reusing an authenticator code.** I don't know whether GoTrue refuses a reused TOTP code, so the e2e uses separate 30-second windows.
- **Step order for the planner:**
  1. FR-5: the Sheet characterization (green), then the FR-5 unit cases, `Reverify.test.tsx` and `sheets.spec.ts` (red).
  2. The other characterization: `rpc()`, `leads-flag.spec.ts` (green).
  3. DB red (`approvals.sql`, the race, E1, E5) before FR-1.
  4. E2–E4 after FR-1 is green.
  5. `rpc()` AC-19 red before FR-2.
  6. Unit red before each screen step.
  7. e2e red before the last UI step.
  8. AC-25 measured at Stage 5.

## Proposed architecture changes
No rule changes. The orchestrator applies these on `main` after the merge, with Sankar's OK:
1. **Core entities:** "`approval_requests` (AP- ref; one record for every approval type; decision and void written once; read through `approval_overview`); `lead_extension_state` per lead; `lead_overview`'s flag honours an approved extension".
2. **Decision log:** "2026-12-10 | Approvals: one `approval_requests` table with write-once decision columns (guard trigger); status derived in a view; amounts stored, effect text derived; won and lost close waiting requests by trigger on `leads`; refusals the UI distinguishes carry a code in the error hint (`refuse()`); one lock order, the lead row then the request (Stage 5) | One row lock gives first-decision-wins; the audit log already holds history; lead functions unchanged; screens pick states without parsing text; one lock order cannot deadlock | 04".
3. **Known debt, "Version guard and audit triggers" row:** add the approval guard.
4. **Known debt, `lead_overview` row: correct the rule.** Today's rule says "adding lead columns means recreating the view in the same migration". The proof showed that **no migration can change `lead_overview`'s column list**, because migration 4 runs a second time on every CI run and must still be able to replace the view.
   - Adding columns fails with "cannot drop columns from view".
   - Adding a `leads` column also shifts `l.*`, so migration 4's re-run fails too.
   - New rule: derived lead facts go in a separate view, as `lead_extension_state` does.
   - A real `leads` column (07 may want one) needs an architect decision first. One option is to replace `select l.*` with an explicit list in a migration that also leaves migration 4's re-run working. This needs Sankar's attention before 07.
5. **Known debt, new low row:** "`tests/rls.sql` policy-set check and `tests/grants.sql` exact lists must be updated, equally strictly, by every migration that adds a policy or an API-role grant".
6. **Known debt, new row (Stage 5 finding N6, accepted for 04):** "Refusal text built in the database (`refuse_if_decided`) | low | `approvals.sql` §8 | quotes the decider's free-text reason and staff names, and Postgres logs every `ERROR` message, so they reach the hosted Postgres log. Accepted: reasons are staff-visible business notes, and the log is visible only to project owners. Rule: no refusal message may quote KYC, ID numbers, bank details or a lead's contact details; any later refusal that would need them names a record instead, and the screen reads the detail through RLS. Revisit before 1b adds KYC-related approvals".
7. **Known debt, new row (found while fixing N5; pre-existing, migration 3):** "`add_working_days(date, int)` | low | `tests/settings.sql` | `security definer`, granted to `authenticated`, and loops once per day with no cap on `p_days`, so one call can run until the role's statement timeout (hosted `authenticated`, likely 8 s). Cap `p_days` (as 04 capped `working_days_between`) in the next migration that touches working days, at the latest in 06, whose scheduler uses it".

## Risks & areas of concern
- **[Certain] The `lead_overview` column freeze** (architecture change 4) will constrain 07 and any later lead column.
- **[Likely] Speed:** the leads list has about 0.8 s of headroom. The `ext` join costs milliseconds in the proof. If a nightly row goes over 2.5 s: `Blocked - needs architect`.
- **[Likely] Message text in the database** couples copy to the migration. A wording change after a hosted push needs a new migration that re-creates the function. Mitigation: the hint codes keep logic independent of wording, and the screen can override text per code if needed.
- **Waiting with one super admin away:** a super admin's own request waits for the other indefinitely (Q1 of the intent, accepted). There is no expiry.
- **Timeline ties:** the won or lost note and the "closed without a decision" note share the same `now()`, so their order is arbitrary. This is cosmetic.
- **`no_longer_needed` without a decider** when a lead is closed outside a user session (07's import). This is allowed only for that outcome.
- **Dev parity** is one migration behind until the FR-4 push. That is expected.
- **[Certain] Free text in the Postgres log (Stage 5 finding N6, accepted).** `refuse_if_decided`'s "already approved … : "{reason}"" refusal puts the decider's reason and staff names into the `ERROR` text, which Postgres logs. Not fixed in 04: changing it would change the designer's AC-8 copy and screens. Recorded as known debt (Proposed architecture changes item 6) for the 8c docs PR.

## Out of scope
- Proposals, proposal versions, the `approval_id` link and `PROPOSAL_APPROVED` (05). 04 provides the interface only.
- Every email, escalation timers and the digest (06).
- Raising price, deposit or notice requests from the app. Before 05 they exist only in DB tests.
- Deposit deferral or waiver, KYC exceptions, clause edits, and activation or exit exceptions (1b and 1c).
- Editing a sent request, approving with changes, partial approvals and delegation.
- `service_role` grants, new settings keys, and new `leads` or `lead_overview` columns.
- Trimmed at the gate: a landlord refusal screen on lead addresses (landlords keep "Lead not found"); paging in the Decided list (last 50 only); "why flagged", "extended n times before" and "no longer flagged" notes on queue cards; a "tariff not found" display; C4 in e2e.
- An "Extended" badge in the leads list. If wanted later, it reads `lead_extension_state`, not `LEADS_COLUMNS`.

## Questions answered by Sankar (spec gate, 2026-12-10: "confirm all")
- **Q1. Re-flag after an extension ends?** **Answer: yes.** A lead that is still silent is flagged again the day after its extension ends. Silence counts from the last reply, and only unanswered attempts restart from the approval (AC-4, AC-22).
- **Q2. When is a waiting request overdue?** **Answer: once it has waited more than 3 working days** (`escalation_working_days`). A request sent on Monday is overdue from Friday (AC-13; FR-1 `overdue` uses `>`).
- **Q3. Does a lead reply close a waiting request?** **Answer: no.** The decider chooses. Only won and lost close a request (AC-10; FR-1 doesn't check the flag when deciding).
- **Q4. What if nobody decides before the asked date?** **Answer:** Approve is off once the date is today or earlier, and the decider rejects so the team can ask again (AC-7, AC-20; FR-1 `date_passed`).
- **Q5. What does "My requests" show?** **Answer:** your waiting requests plus those decided in the last 14 days, 5 at most (AC-18; FR-2 `useMyRequests`).
- **Q6. Landlord on a lead's address?** **Answer: dropped (trim a).** Landlords keep today's "Lead not found".
- **Q7. Who is blocked from approving?** **Answer: only the person who asked**, not the lead's owner (AC-6).
- **Q8. Can a further extension be asked for before the current one ends?** **Answer: no.** People can ask only when the lead is flagged, and an extended lead isn't flagged. AC-2's `lead_not_flagged` refusal already does this, and AC-22 covers the second round.
- **Q9. Reason minimums?** **Answer:** 10 characters to ask for more time, and 3 to approve, reject or withdraw (AC-1, AC-2, AC-3, AC-5, AC-9; FR-1 and the designer's A3, A4 and C3 match).

## Planner / scope notes
- **P-1 (shared `Sheet`): in scope for 04, as plan step 1** (gate, 2026-12-10). This is FR-5: stack-aware Escape, focus moved in (the heading on narrow screens), Tab trapped, focus returned to the opener, and a `busy` prop. Characterization tests come first (`ui.test.tsx`), with e2e smoke on the existing sheets (Team, Leads, Settings, Reverify), because every sheet in the app changes behaviour.
- **Size after the trims:** about 2 weeks (planner's estimate), with the Sheet step included.
- **Refusal hint in `rpc()`** (FR-2) is a shared-code change too. It is small and backward compatible, but it gets its own unit test.
- **`MIN_CHECKS` and the 38 → 40 policy update** are tester steps that come before the migration step.
