# Spec: Approvals queue (04)
Intent: ./intent.md (approved 2026-12-10) · Status: draft · Authors: sdlc-architect (technical sections), sdlc-designer (UX flows & screens) · Date: 2026-12-10

> **Who owns what.** The architect owns the technical sections and FR-1. The designer owns "UX flows & screens", every piece of copy (including the database messages and lead-history notes in FR-1, which use the designer's wording), and AC-U1 to AC-U10. "Test strategy" is pending: tester.
> **Locks.** 04 holds the schema lock ("approvals tables and lead_overview extension", claimed 2026-12-10 on `main`) for **exactly one migration**, FR-1. There is no architecture lock, so `architecture.md` changes are listed under "Proposed architecture changes".
> **FR-1 is proven.** It was run on Postgres 16.16 (container `postgres:16`), 2026-12-10, from `tests/shim.sql` plus every migration, with FR-1 last. Every migration was then run twice more with no error, and the full existing DB suite was run. The only failure was the expected policy-count check, and with its equally strict 38 → 40 update all 362 checks passed, including "the act aggregate runs once". A behavioural smoke run (made-up data, two-session race included) passed. Details are under FR-1 "Proof".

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
- the lead isn't flagged (or is extended): "This lead isn't flagged any more, so it doesn't need more time." (`lead_not_flagged`);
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
- for example, a lead silent since day 0, extended on day 31 until day 45, is unflagged on days 31–45 and flagged on day 46 (see question Q1);
- rejected, withdrawn and closed requests never unflag a lead.

**AC-5 Reject and ask again.** Rejecting (super admin, not the requester, fresh code, reason) has these results:
- the lead stays flagged;
- `approval_overview` shows `status = 'rejected'`, the reason and the decider to every staff user;
- the history gains "Extension request rejected by {decider}: {reason}";
- `APPROVAL_REJECTED` is logged.

A new request is then accepted. There is no limit on asking again, and all requests stay.

**AC-6 No self-decision.** A super admin can't approve or reject a request they raised: "You can't decide your own request. {other super admins} decides it." (`approval_self`). The other super admin can. A table constraint enforces the same rule for direct SQL.

**AC-7 Who can decide.**
- Staff, landlords, `aal1` sessions and users with no account are refused.
- A super admin whose code is older than 10 minutes gets "Enter your authenticator code again to continue." (`code_not_fresh`).
- On approve, if `extend_until` is today or earlier: "The date asked for ({date}) has passed, so approving it would change nothing. Reject it with a reason; {requester} can ask again." (`date_passed`; designer reading P-3, question Q4).

**AC-8 The first decision wins.** When two super admins decide at the same moment, exactly one decision is recorded (proved with two real sessions). The second caller gets:
- approved or rejected: "{decider} already {approved | rejected} this request at {time}: "{their reason}". Nothing was changed." (`approval_already_decided`);
- withdrawn: "This request was withdrawn by {person} at {time}. Nothing was changed." (`approval_already_closed`);
- no longer needed: "This request closed because the lead was {won | lost}. Nothing was changed." (`approval_already_closed`).

**AC-9 Withdraw.** The requester or any super admin can withdraw a waiting request with a reason (no fresh code). Other staff get "Only the person who asked, or a super admin, can withdraw this request." The result:
- `status = 'withdrawn'`;
- the history gains "Extension request withdrawn: {reason}";
- `APPROVAL_WITHDRAWN` is logged, and the lead stays flagged.

Withdrawing a decided request gets "{decider} already {approved | rejected} this request at {time}, so it can't be withdrawn." (`approval_already_decided`). Withdrawing a closed request gets the AC-8 closed messages.

**AC-10 No longer needed.** When a lead with a waiting request is marked won (`mark_lead_won`) or lost (`close_lead_lost`):
- the request gets `decision = 'no_longer_needed'`, with the reason "The lead was won" or "The lead was lost";
- `decided_by` is the user who closed the lead, and `approval_overview.closed_because` is `won` or `lost`;
- the history gains "Extension request closed without a decision because the lead was {won | lost}";
- `APPROVAL_CLOSED` is logged.

Decided requests are untouched. Closing a flagged lead as lost needs no approval, and both functions behave as before.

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
- A request is `overdue` when that number is **greater than** `escalation_working_days` (default 3). For example, a request sent on Monday 14 Dec 2026 is overdue from Friday 18 Dec. That matches the designer's "longer than 3 working days" (question Q2).
- A holiday in between moves the day on by one.
- Decided requests have `waiting_working_days = null`, never show overdue, and carry `decision_working_days`.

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

Percentages are rounded to one decimal place, without a trailing ".0".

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
- "My requests" shows the viewer's waiting requests, oldest first, then those decided in the last 14 days, newest first, 5 rows at most.

**AC-19 Refusal codes reach the screen.** For each coded refusal in AC-2, AC-6, AC-7, AC-8 and AC-9, the web `rpc()` throws an error whose `message` is the database text and whose `hint` is the code. That lets each sheet pick its state (S-ASK-ERROR, S-DEC-ALREADY-DECIDED, S-DEC-ALREADY-CLOSED, S-DEC-SELF, S-DEC-STALE-CODE, S-WD-ALREADY-DECIDED) without parsing text.

### UX and accessibility (designer)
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

-- Working days after p_from, up to and including p_to (Sundays and holidays skipped; PRD 7.5)
create or replace function public.working_days_between(p_from date, p_to date) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from generate_series(1, greatest(p_to - p_from, 0)) i where public.is_working_day(p_from + i)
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

-- Super admins only, never on their own request; a fresh authenticator code; the first decision wins
create or replace function public.decide_approval(p_request uuid, p_decision text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_me text := public.staff_name(auth.uid());
begin
  perform require(public.is_super(), 'Only a super admin can approve or reject requests.');
  if not public.mfa_fresh(10) then
    perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.');
  end if;
  perform require(p_decision in ('approved', 'rejected'), 'Choose approve or reject.');
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000,
                  'Add a reason to ' || case p_decision when 'approved' then 'approve' else 'reject' end || '.');
  select * into r from approval_requests where id = p_request for update;
  perform require(found, 'Request not found.');
  perform refuse_if_decided(r, 'decide');
  if r.requested_by = auth.uid() then
    perform refuse('approval_self', 'You can''t decide your own request. ' || other_super_admins(auth.uid()) || ' decides it.');
  end if;
  if r.type = 'lead_extension' and p_decision = 'approved' then
    if not (select public.is_open_stage(stage) from leads where id = r.lead_id) then
      perform refuse('lead_closed', 'This lead was closed, so it can''t be extended.');
    end if;
    if r.extend_until <= public.today_ist() then
      perform refuse('date_passed', 'The date asked for (' || ist_date_text(r.extend_until) || ') has passed, so approving it would change nothing. Reject it with a reason; '
                                    || staff_name(r.requested_by) || ' can ask again.');
    end if;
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
    - `useApprovalHistory(page)`: `status <> waiting`, order `decided_at.desc, id.asc`, 50 per page using `.range()`.
    - `useLeadApprovals(leadId)`: order `requested_at.desc`.
    - `useMyRequests(userId)`: `requested_by = userId` and (`status = waiting` or `decided_at >= now − 14 days`). Waiting first (`requested_at.asc`), then decided (`decided_at.desc`), 6 rows read, so "{n} more" can be told apart; `count: "exact"` for n.
    - `useWaitingForMe(userId, isSuper)`: two head counts on `approval_overview`. One is `status = waiting` and `requested_by <> userId`; the other adds `overdue = true`. Enabled only for super admins, with `refetchInterval: 120_000`, `refetchOnWindowFocus: true`, and invalidated by every approval mutation (answer to A-6).
    - `useQueueLeadStates(leadIds)`: `lead_overview` `select=id,close_or_extend,unanswered_attempts,silent_days,last_reply_at` with `.in("id", ids)`, plus `lead_extension_state` for the same ids. Feeds the queue card's "why flagged", "Extended n times before" and S-Q-NOT-FLAGGED.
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
  - Concurrency: the request row is locked by decide, withdraw, void and the won/lost trigger; the lead row is locked by request; partial unique indexes are the backstop.
- **Dates:** India dates (`today_ist()`, `requested_at at time zone 'Asia/Kolkata'`); timestamps in UTC; money in paise as whole JSON numbers below 10¹².
- **Privacy:** reasons are visible to all staff. `terms` holds amounts and names only. Fixtures are made up. No email in 04.
- **Accessibility and phone:** AC-U1 to AC-U10. Technically, the queue needs two reads (the queue and the lead states), not one per card.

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
  - for `authenticated`: `request_lead_extension(uuid, date, text) → uuid`, `decide_approval(uuid, text, text)`, `withdraw_approval(uuid, text)`, `working_days_between(date, date) → int`;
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
| `web/src/shared/ui.tsx` (`Sheet`) | only if P-1 is accepted (focus move, trap and return) | builder | `ui.test.tsx` |
| `web/src/staff/leads/data.ts` | `useLeadExtension`; `LEADS_COLUMNS` unchanged | builder | `data.test.ts` (FR-10 cases unedited) |
| `web/src/staff/leads/LeadDetail.tsx` | flag banner states, Extensions card, sheets, Won/Lost sheet line, `REFRESH`, landlord refusal (if P-4) | builder | e2e `leads.spec.ts`, `landlord.spec.ts` |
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
- **Refusal codes** (`hint`; the errcode is always `42501`):

  | Code | Raised by |
  |---|---|
  | `lead_closed` | request; approve (extension) |
  | `approval_waiting_exists` | request |
  | `lead_not_flagged` | request |
  | `date_out_of_range` | request |
  | `code_not_fresh` | decide |
  | `approval_self` | decide |
  | `date_passed` | approve (extension) |
  | `approval_already_decided` | decide, withdraw |
  | `approval_already_closed` | decide, withdraw |

  Everything else has no hint and shows as an ordinary `ErrorNote`.
- **Read:** `approval_overview`, `lead_extension_state`, and `lead_overview` as before.
- **05 interface (fixed):**
  - **Raise**, from 05's own security-definer function: `insert_approval_request(<type>, <lead id>, 'proposal_version', <proposal id>, <version no>, null, <terms>, <reason>)`.
    - Raise one request per version, with `terms` carrying every deviation (`lines`, `deposit`, `notice`).
    - The type is `price_exception` if any line is below tariff, else `deposit_change`, else `notice_change`.
    - 05 must not raise a line without a tariff (see C4's S-CE-MISSING in the copy notes). 05 writes its own "asked" note.
  - **Check:** `approved_request_for('proposal_version', <id>, <version>)` returns the approval id, or null. 05 stores it as `proposal_versions.approval_id uuid references approval_requests`.
  - **Void:** `void_approval(<id>, <reason>)`.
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
| Landlord | no Approvals item | nothing new | Refusal screen (S-L-NOPERM-LANDLORD) | Refusal screen (S-Q-NOPERM-LANDLORD) |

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

#### Landlord on a lead URL
**S-L-NOPERM-LANDLORD.** Today a landlord who opens `/leads/{id}` sees "Lead not found". Proposed: `Empty` with "Leads are for the Pulsebay team" (same wording pattern as Settings), and a "Back to Home" link. [Planner to confirm this is in scope; it's one line in LeadDetail, which 04 already touches.]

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
- **States for tests (made-up data):** **S-CE-PRICE-ONE** one price line below tariff; **S-CE-PRICE-MANY** three lines, one at tariff (shown as "At tariff", no difference); **S-CE-DEPOSIT-LOWER**; **S-CE-DEPOSIT-HIGHER**; **S-CE-NOTICE**; **S-CE-MISSING** (tariff not found for the date): "Tariff not found for {service} at {location} on {date}. Check Settings → Tariffs before deciding."; **S-CE-PHONE** at 390 px with no horizontal scroll.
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
  - Overdue means waiting is **greater than** `escalation_working_days`, which matches your "longer than 3". Question Q2 confirms it.
- **A-4: yes, in the message itself.**
  - The refusal text is your S-DEC-ALREADY-DECIDED copy, built in the database with the decider's name, India time and reason. The `hint` is `approval_already_decided`. No second read is needed, though the sheet still refreshes the list on Close.
  - S-DEC-ALREADY-CLOSED, S-DEC-SELF and S-WD-ALREADY-DECIDED work the same way.
- **A-5: yes, always true.** A trigger on `leads` closes waiting requests in the same transaction as any won or lost change. The Won and Lost sheets' extra line shows when `lead_extension_state.extension_waiting` is true.
- **A-6:** the nav and Home counts refetch on window focus, every 2 minutes, and after any approval action (FR-2 `useWaitingForMe`).
- **§8 data needs:** all met.
  - Per request: `approval_overview`.
  - Per lead: `lead_extension_state` and `useLeadApprovals`.
  - The queue's "why flagged": `useQueueLeadStates`.
  - The viewer's counts: `useWaitingForMe`.
  - Refusals: hint codes.
  - Service and location names for C4 travel in `terms`, because 05 writes them.

### Copy alignment (architect)
Every database message and lead-history note in FR-1 now uses the designer's wording, except these:
1. **Notice period in days (C4).** The tariff stores notice in months (`tariffs.notice_months`), so `terms.notice` and the effect text use months ("Notice: Tariff 2 months → Requested 1 month", "1 month shorter than the tariff"). The designer's day-based copy can't be produced without inventing a month length.
2. **S-CE-MISSING (tariff not found).** This can't happen with 04's data: `check_approval_terms` requires a tariff on every price line. My recommendation is that 05 refuses to raise a request without one, and the state is dropped or kept as a defensive display only.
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

### Designer readings, supported by FR-1 (for the gate; not decided here)
- **Decisions are made only on `/approvals`.** FR-1 doesn't depend on where the button is. It is supported.
- **P-3: Approve is off once the asked date is today or earlier.** FR-1 refuses with `date_passed` and the designer's copy. This tightened the first draft, which allowed approving on the date itself. See Q4.
- **P-2: a reply while a request waits still allows approval.** FR-1 doesn't check the flag when deciding, so it is supported. The queue reads the lead's state to show S-Q-NOT-FLAGGED. See Q3.

## Test strategy
Pending: tester. To be written from AC-1 to AC-19 and AC-U1 to AC-U10.
- Time-based ACs (AC-4, AC-13) can be tested in DB checks by inserting dated rows as table owner, which the check constraints still police.
- FR-1's proof run above is not a test deliverable.

## Proposed architecture changes
No rule changes. The orchestrator applies these on `main` after the merge, with Sankar's OK:
1. **Core entities:** "`approval_requests` (AP- ref; one record for every approval type; decision and void written once; read through `approval_overview`); `lead_extension_state` per lead; `lead_overview`'s flag honours an approved extension".
2. **Decision log:** "2026-12-10 | Approvals: one `approval_requests` table with write-once decision columns (guard trigger); status derived in a view; amounts stored, effect text derived; won and lost close waiting requests by trigger on `leads`; refusals the UI distinguishes carry a code in the error hint (`refuse()`) | One row lock gives first-decision-wins; the audit log already holds history; lead functions unchanged; screens pick states without parsing text | 04".
3. **Known debt, "Version guard and audit triggers" row:** add the approval guard.
4. **Known debt, `lead_overview` row: correct the rule.** Today's rule says "adding lead columns means recreating the view in the same migration". The proof showed that **no migration can change `lead_overview`'s column list**, because migration 4 runs a second time on every CI run and must still be able to replace the view.
   - Adding columns fails with "cannot drop columns from view".
   - Adding a `leads` column also shifts `l.*`, so migration 4's re-run fails too.
   - New rule: derived lead facts go in a separate view, as `lead_extension_state` does.
   - A real `leads` column (07 may want one) needs an architect decision first. One option is to replace `select l.*` with an explicit list in a migration that also leaves migration 4's re-run working. This needs Sankar's attention before 07.
5. **Known debt, new low row:** "`tests/rls.sql` policy-set check and `tests/grants.sql` exact lists must be updated, equally strictly, by every migration that adds a policy or an API-role grant".

## Risks & areas of concern
- **[Certain] The `lead_overview` column freeze** (architecture change 4) will constrain 07 and any later lead column.
- **[Likely] Speed:** the leads list has about 0.8 s of headroom. The `ext` join costs milliseconds in the proof. If a nightly row goes over 2.5 s: `Blocked - needs architect`.
- **[Likely] Message text in the database** couples copy to the migration. A wording change after a hosted push needs a new migration that re-creates the function. Mitigation: the hint codes keep logic independent of wording, and the screen can override text per code if needed.
- **Waiting with one super admin away:** a super admin's own request waits for the other indefinitely (Q1 of the intent, accepted). There is no expiry.
- **Timeline ties:** the won or lost note and the "closed without a decision" note share the same `now()`, so their order is arbitrary. This is cosmetic.
- **`no_longer_needed` without a decider** when a lead is closed outside a user session (07's import). This is allowed only for that outcome.
- **Dev parity** is one migration behind until the FR-4 push. That is expected.

## Out of scope
- Proposals, proposal versions, the `approval_id` link and `PROPOSAL_APPROVED` (05). 04 provides the interface only.
- Every email, escalation timers and the digest (06).
- Raising price, deposit or notice requests from the app. Before 05 they exist only in DB tests.
- Deposit deferral or waiver, KYC exceptions, clause edits, and activation or exit exceptions (1b and 1c).
- Editing a sent request, approving with changes, partial approvals and delegation.
- `service_role` grants, new settings keys, and new `leads` or `lead_overview` columns.
- An "Extended" badge in the leads list. If wanted later, it reads `lead_extension_state`, not `LEADS_COLUMNS`.

## Open questions for Sankar
Each has a recommendation, so you can simply confirm it.
- **Q1. When an extension ends and the lead is still silent, should it be flagged again straight away?** As built, the 30 days of silence still count from the last reply, so a silent lead is flagged again the day after its extension ends. Only the unanswered attempts restart from the approval.
  - **Recommend: yes, flag it again straight away.** The extension was for a reply, and none came. This matches your intent's "flagged again after that if it is still silent".
  - The alternative is to restart the silence count at the approval too, which gives the lead another 30 days.
- **Q2. When does a waiting request count as overdue?**
  - **Recommend: once it has waited longer than 3 working days.** A request sent on Monday is overdue from Friday. This matches the designer's wording ("waited longer than 3 working days").
  - The alternative is from the 3rd working day (Thursday).
- **Q3 (designer P-2). If the lead replies while a request is waiting, should the request close by itself?**
  - **Recommend: no.** The queue shows "This lead isn't flagged any more", and the decider chooses, so they can still approve or reject with a reason. Only won and lost close a request automatically.
- **Q4 (designer P-3). What happens if nobody decides before the asked date arrives?**
  - **Recommend:** Approve is switched off once the date is today or earlier, and the decider rejects it so the team can ask again.
  - Letting the approver pick a new date would be "approving with changes", which you ruled out.
- **Q5 (designer P-5). How much should "My requests" on Home show?**
  - **Recommend:** your waiting requests plus those decided in the last 14 days, 5 rows at most, with "{n} more" pointing to the leads.
- **Q6 (designer P-4). What should a landlord see on a lead's web address?**
  - **Recommend:** "Leads are for the Pulsebay team" with a link home, instead of today's "Lead not found". It is a one-line change in a file 04 already touches.
- **Q7. Who exactly is blocked from approving?** The rule blocks the person who **asked**. Your example in the intent ("Raja wants a lower price on a lead he owns") could also mean blocking the lead's **owner**, even when a staff member asked.
  - **Recommend: block only the person who asked**, as you confirmed.
  - The alternative also blocks the owner, so Raja couldn't approve a request on his own lead.

## Planner / scope notes
- **P-1 (shared `Sheet` focus).** AC-U3 needs the shared `Sheet` in `web/src/shared/ui.tsx` to move, trap and return focus. That improves every existing sheet but widens 04 beyond its screens.
  - Architect view: do it in 04, characterization tests first (`ui.test.tsx`). The risk is low and doing it once beats a per-sheet workaround.
  - The planner decides the scope; it isn't a Sankar question unless it changes the size estimate.
- **Sheet focus change:** if P-1 is accepted, the Stage 3a plan needs a separate first step for the shared `Sheet`, with e2e smoke on the existing sheets (Team, Leads, Settings), because every sheet in the app changes behaviour (focus moves in and returns on close).
- **Refusal hint in `rpc()`** (FR-2) is a shared-code change too. It is small and backward compatible, but it gets its own unit test.
- **`MIN_CHECKS` and the 38 → 40 policy update** are tester steps that come before the migration step.
