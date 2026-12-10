# Spec (technical sections, draft): Approvals queue (04)
Intent: ./intent.md (approved 2026-12-10) · Status: draft for the Stage 2 merge · Author: sdlc-architect · Date: 2026-12-10

> The orchestrator merges this into `spec.md`. The UX section ("UX flows & screens") and its accessibility ACs belong to the designer, and "Test strategy" belongs to the tester. Copy quoted here (database error messages and lead-history notes) is the interface the database returns. If the designer's copy differs, the orchestrator lists the difference as a conflict, and the version Sankar picks goes into the migration before it is built.
> Schema lock: held by 04 (roadmap on `main`: "approvals tables and lead_overview extension, claimed 2026-12-10") for **exactly one migration**, FR-1. Architecture lock: none, so `architecture.md` is not edited here (see "Proposed architecture changes").

## Design decisions (architect; technical, under Sankar's standing pre-approval)
- **T1. One table, `approval_requests`, with write-once decision columns guarded by a trigger.** I chose this over a separate append-only decisions table. Each request row holds its own outcome. A guard trigger lets the decision be written once and the void be written once. Every other column is frozen at insert, and delete and truncate are refused.
  - Status is still worked out, not typed (principle 2). The view `approval_overview` derives `waiting`, `approved`, `rejected`, `withdrawn`, `no_longer_needed` or `voided` from the columns, and the audit log keeps every change with its reason.
  - Why: one row lock gives "first decision wins" without a unique-violation race. The 05 check reads a single row. The audit trigger already records before and after. The alternative needs two tables, a unique index across them, and a join on every read.
- **T2. The approved amounts are stored; the commercial-effect text is worked out.** `terms` (jsonb, paise and months) is frozen with the request, because it is what was approved and the tariff may change later. The text "₹4,000 → ₹3,500 per seat, 12.5% below tariff" is built by a pure web function (FR-3). No stored prose can drift from the numbers.
- **T3. New types are added by a later migration** that replaces the named check constraints (`approval_type_known`, `approval_target_known`, `approval_commercial_shape`) and adds its own request function. The queue, the decide and withdraw functions and the views don't change.
- **T4. The extension changes `lead_overview` only through a joined aggregate (`ext`)**, so `leads` gains no columns. The view is replaced with `create or replace view`: the same columns in the same order, two of them with new expressions, and four new columns at the end. Grants are kept.
- **T5. Closing waiting requests when a lead is won or lost is an `after update of stage` trigger on `leads`**, not an edit to `close_lead_lost` or `mark_lead_won`. Those functions stay byte for byte as migration 4 created them, and any future path that closes a lead (07's import) is covered too.
- **T6. No `service_role` access to the new objects.** The e2e run scope is already covered without it, because every request writes a `lead_activities` note on its lead in the same transaction, and the run-scope teardown already checks that table. As a result, `tests/grants.sql` stays unedited and green. If the tester finds a real need, it comes back to the architect as a blocker. It is not added by the builder.

## User stories & acceptance criteria
Stories:
- As a staff user, I want to ask for an extension on a flagged lead that is worth keeping, so the flag means something again.
- As Sankar or Raja, I want one queue of waiting requests, each with its reason and commercial effect, so I can decide it on any device and the decision is recorded.
- As the 05 builder, I want one documented check, "is this proposal version approved?", so a below-tariff proposal can't go out without approval.

The designer adds the UX and accessibility ACs separately. All data in tests is made up (`@example.test`).

**AC-1 Request an extension.** Given an open lead that `lead_overview` flags `close_or_extend`, when any active staff user or super admin (not only the owner) calls `request_lead_extension` with an end date from tomorrow up to `today + close_or_extend_silent_days` (IST) and a reason of 3–1,000 characters, then:
- one `approval_requests` row exists, with `type = 'lead_extension'`, an `AP-NNNNN` ref, the requester, the reason, `requested_at` and `extend_until`;
- the lead's history gains "Extension requested until <DD Mon YYYY>: <reason>";
- `audit_events` has an `insert` on `approval_requests` with that reason;
- `business_events` has `APPROVAL_REQUESTED`;
- `lead_overview` shows `extension_waiting = true`, and the lead is **still flagged**.

**AC-2 Requests that are refused.** Each of these is refused with the FR-1 message, and nothing is written:
- the lead isn't flagged, or is already extended;
- the lead is won or lost;
- an extension request for the lead is already waiting;
- the end date is today, in the past, or more than `close_or_extend_silent_days` ahead;
- the reason is missing or shorter than 3 characters;
- the caller is a landlord, a disabled user, an `aal1` session or a user with no staff account.

**AC-3 Approve.** Given a waiting extension, when a super admin who is not the requester calls `decide_approval(id, 'approved', reason)` with an authenticator code from the last 10 minutes and a reason of 3 characters or more, then:
- the decision, reason, decider and time are recorded;
- `lead_overview.close_or_extend` is false on every day up to and including `extend_until`;
- `extension_active` is true and `extension_count` goes up by 1;
- the history gains "Extension approved until <date>: <reason>";
- the audit row carries the reason;
- `business_events` has `APPROVAL_APPROVED`.

**AC-4 The flag comes back.** Given an approved extension:
- On `extend_until + 1`, the lead is flagged again if it still meets a threshold.
- Unanswered attempts are counted only after the later of the last reply and the approval time. Attempts made before the approval don't count again.
- Days of silence are still counted from the last reply (or from creation), as today.
- So, in this example, a lead with no reply since day 0, extended on day 31 until day 45, is unflagged on days 31–45 and flagged on day 46.
- Rejected, withdrawn and closed requests never unflag a lead.

**AC-5 Reject and ask again.** Given a waiting extension, when a super admin who is not the requester rejects it with a fresh code and a reason, then:
- the lead stays flagged;
- `approval_overview` shows `status = 'rejected'`, the reason and the decider to every staff user;
- the history gains "Extension rejected: <reason>";
- `APPROVAL_REJECTED` is logged.

A new request on the same lead is then accepted, and both requests stay in the history. There is no limit on asking again.

**AC-6 No self-approval.** A super admin can't approve or reject a request they raised: "You asked for this, so the other super admin decides it." The other super admin can. The same rule is a table constraint, so it also holds for direct SQL.

**AC-7 Who can decide.** `decide_approval` is refused for staff, landlords, `aal1` sessions and users with no account. It is also refused for a super admin whose authenticator code is older than 10 minutes, with "Enter your authenticator code again to continue."

**AC-8 The first decision wins.** When two super admins decide the same waiting request at the same moment, exactly one decision is recorded. The second caller gets "This request was already <approved | rejected | withdrawn | closed as no longer needed> by <name>. Refresh to see it." The same applies to deciding after a withdrawal, and to withdrawing after a decision.

**AC-9 Withdraw.** Given a waiting request, its requester or any super admin can withdraw it with a reason (no fresh code needed). Other staff are refused with "Only the person who asked, or a super admin, can withdraw this request." The result:
- `status = 'withdrawn'`;
- the history gains "Extension request withdrawn: <reason>";
- `APPROVAL_WITHDRAWN` is logged;
- the lead stays flagged.

A decided request can't be withdrawn.

**AC-10 No longer needed.** Given a waiting request on a lead, when the lead is marked won (`mark_lead_won`) or lost (`close_lead_lost`), then:
- the request is closed with `decision = 'no_longer_needed'`;
- the reason is "No longer needed: the lead was marked won" or "No longer needed: the lead was closed as lost", and `decided_by` is the user who closed the lead;
- the history gains "Extension request closed: no longer needed (lead won | lost)";
- `APPROVAL_CLOSED` is logged.

Requests that were already decided are untouched. Closing a flagged lead as lost still needs no approval, and both functions behave as before.

**AC-11 Nothing can be rewritten.** Each of these is refused, even for direct SQL as the table owner:
- any `update` that changes a request column (type, lead, target, terms, reason, requester, time, end date);
- any change to a recorded decision;
- any change to a recorded void;
- voiding without an approval;
- `delete` and `truncate`.

`authenticated` has `SELECT` only on the new table and view. Browser `insert`, `update` and `delete` are refused by privilege.

**AC-12 Who sees what.** `approval_requests`, `approval_overview` and the new `lead_overview` columns follow these rules:
- super admins and staff see every row;
- landlords, disabled staff, `aal1` sessions, signed-out callers and users with no staff account see none;
- both new policies call their helpers only as `(select public.fn())`.

**AC-13 Overdue by working days.**
- A waiting request's `waiting_working_days` is the number of working days (not Sundays, not `holidays`) after its IST request date, up to and including today.
- It is `overdue` once that number reaches `escalation_working_days` (default 3). For example, a request made on Monday 14 Dec 2026, with no holidays, is overdue from Thursday 17 Dec.
- A holiday in between moves the day on by one.
- Decided requests have `waiting_working_days = null` and are never overdue.
- Changing the setting changes the result straight away.

**AC-14 Price, deposit and notice types are ready for 05 (made-up data, DB only).** Using the internal functions as table owner:
- `insert_approval_request` accepts valid `price_exception`, `deposit_change` and `notice_change` terms on a `proposal_version` target.
- It refuses these: no line below tariff; fractional or negative paise; a deposit equal to the tariff; a notice not shorter than the tariff's; an unknown terms key; a second waiting request for the same target version.
- After approval, `approved_request_for(target_type, target_id, version)` returns the request id. After `void_approval`, it returns null, and so does any other version.
- An extension can't be voided.

**AC-15 Commercial-effect text (unit, made-up data).** `commercialEffect()` (FR-3) turns:
- tariff 400000 → asked 350000 "per seat" into "₹4,000 → ₹3,500 per seat, 12.5% below tariff";
- 300000 → 270000 into "…, 10% below tariff" (no trailing ".0");
- a deposit and a notice change into the FR-3 strings;
- an extension into "Not flagged until <DD Mon YYYY>".

Lines at tariff are left out.

**AC-16 Unchanged behaviour.**
- A lead with no approved extension is flagged exactly as before, so `tests/leads.sql` passes with no edits.
- `lead_overview`'s `act` aggregate still runs once per statement, so `tests/rls.sql` section 3 passes with no edits.
- The leads list and Home stay under 3 s on dev (nightly speed rows).
- Every migration still runs twice.
- The full suite is green with no test weakened.
- `tests/grants.sql` passes with no edits.

**AC-17 End to end (intent metric 4).** At desktop size and at phone size:
1. A staff fixture flags a run-tagged lead with four "no answer" calls.
2. They request an extension.
3. The super-admin fixture rejects it with a reason, giving a fresh code.
4. The staff user sees the reason on the lead page.
5. A second request is approved.
6. "Close or extend" clears on the lead page and in Home's count.

**AC-18 Counts.**
- "Waiting for your approval (n)" (Home tile and navigation count, super admins only) counts waiting requests that the viewer did **not** raise.
- "My requests" lists the viewer's own requests, waiting ones first.
- Both read `approval_overview`. Neither counts anything for staff or landlords that they couldn't otherwise see.

## Functional requirements

### FR-1 Migration (builder; needs the schema lock; the only migration in 04)
**File:** `supabase/migrations/20261210000009_approval_requests.sql`. Use exactly this name, whatever the build date. Copy the block below exactly. If the tester's first red run (`tests/run.sh`, or the CI `db` job) finds a syntax or semantic error, the builder logs `Blocked - needs architect` with the error, and the architect amends this block. That is allowed only while the file has run on no hosted project. I couldn't execute it here, because this workspace has no Postgres server.

```sql
-- Pulsebay Command Centre — 04: approvals queue
--   * One approval request record for every type (PRD v1.2 ApprovalRequest): lead extensions now;
--     price exception, deposit change and notice change are defined here and wired to proposal versions in 05
--   * Requests are never edited or deleted. A guard trigger lets the decision and the void each be written
--     once; the audit log keeps every change with its reason (pb.reason)
--   * Super admins decide, never their own request, with a reason and a fresh authenticator code;
--     the first decision wins
--   * lead_overview: an approved extension clears "Close or extend" until its end date
--   * A lead marked won or lost closes its waiting requests as "no longer needed"
-- Staff and super admins read requests; landlords never do. Writes only through the functions below.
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
create or replace function public.approval_type_label(p text) returns text
language sql immutable as $$
  select case p when 'lead_extension' then 'Extension' when 'price_exception' then 'Price exception'
                when 'deposit_change' then 'Deposit change' when 'notice_change' then 'Notice period change' else p end
$$;

create or replace function public.approval_decision_label(p text) returns text
language sql immutable as $$
  select case p when 'no_longer_needed' then 'closed as no longer needed' else p end
$$;

-- A JSON number as numeric, else null (never raises)
create or replace function public.json_num(p jsonb) returns numeric
language sql immutable as $$ select case when jsonb_typeof(p) = 'number' then (p #>> '{}')::numeric end $$;

-- Working days after p_from, up to and including p_to (Sundays and holidays skipped; PRD 7.5)
create or replace function public.working_days_between(p_from date, p_to date) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from generate_series(1, greatest(p_to - p_from, 0)) i where public.is_working_day(p_from + i)
$$;

-- The approved amounts for price, deposit and notice requests (05 fills them from the proposal version)
--   {"lines":   [{"label": text, "unit": text, "tariff_paise": int, "requested_paise": int, "quantity": int?}, …],
--    "deposit": {"tariff_paise": int, "requested_paise": int},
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
                      and length(trim(coalesce(v ->> 'label', ''))) >= 2 and length(trim(coalesce(v ->> 'unit', ''))) >= 2
                      and coalesce(json_num(v -> 'tariff_paise') between 1 and 1e12, false)
                      and json_num(v -> 'tariff_paise') = round(json_num(v -> 'tariff_paise'))
                      and coalesce(json_num(v -> 'requested_paise') between 1 and 1e12, false)
                      and json_num(v -> 'requested_paise') = round(json_num(v -> 'requested_paise'))
                      and (not v ? 'quantity' or (coalesce(json_num(v -> 'quantity') between 1 and 2000, false)
                                                  and json_num(v -> 'quantity') = round(json_num(v -> 'quantity')))),
                      'Each priced line needs a name, a unit, and the tariff and asked prices in whole paise.');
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
                    and json_num(v -> 'requested_paise') = round(json_num(v -> 'requested_paise')),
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
-- Each lead with its follow-up, extension and close-or-extend state. Same columns, same order and types as
-- migration 4 (unanswered_attempts and close_or_extend have new expressions), plus four columns at the end.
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
         max(r.decided_at)   filter (where r.decision = 'approved') as extended_at,
         count(*)            filter (where r.decision = 'approved') as extensions,
         bool_or(r.decision is null)                                as waiting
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
                >= public.setting_int('close_or_extend_silent_days', 30)) as close_or_extend,
       ext.extended_until,
       (public.is_open_stage(l.stage) and ext.extended_until >= public.today_ist()) is true as extension_active,
       coalesce(ext.extensions, 0) as extension_count,
       coalesce(ext.waiting, false) as extension_waiting
  from public.leads l
  join public.staff_users s on s.user_id = l.owner_id
  left join act on act.lead_id = l.id
  left join ext on ext.lead_id = l.id;

-- The queue, history, lead panel and Home tiles read this
create or replace view public.approval_overview with (security_invoker = true) as
select r.id, r.ref, r.type, r.lead_id, r.target_type, r.target_id, r.target_version, r.extend_until, r.terms,
       r.reason, r.requested_by, r.requested_at, r.decision, r.decision_reason, r.decided_by, r.decided_at,
       r.voided_at, r.void_reason,
       coalesce(nullif(rq.full_name, ''), rq.email) as requester_name,
       coalesce(nullif(dc.full_name, ''), dc.email) as decider_name,
       l.ref as lead_ref, l.contact_name as lead_contact_name, l.company as lead_company, l.stage as lead_stage,
       l.owner_id as lead_owner_id, coalesce(nullif(o.full_name, ''), o.email) as lead_owner_name,
       case when r.decision is null then 'waiting' when r.voided_at is not null then 'voided' else r.decision end as status,
       w.waiting_working_days,
       coalesce(w.waiting_working_days >= public.setting_int('escalation_working_days', 3), false) as overdue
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
    perform require(false, 'A request for this is already waiting.');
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
declare cur leads; v_days int := public.setting_int('close_or_extend_silent_days', 30); v_id uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can ask for an extension.');
  select * into cur from leads where id = p_lead for update;
  perform require(found, 'Lead not found.');
  perform require(public.is_open_stage(cur.stage), 'Only an open lead can be extended.');
  perform require(not exists (select 1 from approval_requests
                              where lead_id = p_lead and type = 'lead_extension' and decision is null),
                  'An extension request for this lead is already waiting.');
  perform require((select close_or_extend from lead_overview where id = p_lead),
                  'Only a lead flagged "Close or extend" can be extended.');
  perform require(p_until is not null and p_until > public.today_ist() and p_until <= public.today_ist() + v_days,
                  format('Pick an end date within the next %s days.', v_days));
  v_id := insert_approval_request('lead_extension', p_lead, 'lead', p_lead, null, p_until, '{}', p_reason);
  perform lead_note(p_lead, 'Extension requested until ' || to_char(p_until, 'DD Mon YYYY') || ': ' || trim(p_reason));
  return v_id;
end $$;

-- Super admins only, never on their own request; a fresh authenticator code; the first decision wins
create or replace function public.decide_approval(p_request uuid, p_decision text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_who text;
begin
  perform require(public.is_super(), 'Only a super admin can approve or reject requests.');
  perform require(public.mfa_fresh(10), 'Enter your authenticator code again to continue.');
  perform require(p_decision in ('approved', 'rejected'), 'Choose approve or reject.');
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000, 'Give a reason for your decision.');
  select * into r from approval_requests where id = p_request for update;
  perform require(found, 'Request not found.');
  if r.decision is not null then
    select coalesce(nullif(full_name, ''), email) into v_who from staff_users where user_id = r.decided_by;
    perform require(false, 'This request was already ' || approval_decision_label(r.decision)
                           || coalesce(' by ' || v_who, '') || '. Refresh to see it.');
  end if;
  perform require(r.requested_by <> auth.uid(), 'You asked for this, so the other super admin decides it.');
  if r.type = 'lead_extension' and p_decision = 'approved' then
    perform require((select public.is_open_stage(stage) from leads where id = r.lead_id), 'Only an open lead can be extended.');
    perform require(r.extend_until >= public.today_ist(),
                    'The end date of this extension has passed. Reject it; the team can ask again.');
  end if;
  perform set_reason(trim(p_reason));
  update approval_requests set decision = p_decision, decision_reason = trim(p_reason), decided_by = auth.uid(), decided_at = now()
   where id = p_request;
  if r.lead_id is not null then
    perform lead_note(r.lead_id, approval_type_label(r.type) || ' ' || p_decision
                                 || case when r.type = 'lead_extension' and p_decision = 'approved'
                                         then ' until ' || to_char(r.extend_until, 'DD Mon YYYY') else '' end
                                 || ': ' || trim(p_reason));
  end if;
  perform log_event(case p_decision when 'approved' then 'APPROVAL_APPROVED' else 'APPROVAL_REJECTED' end,
                    null, 'approval_request', p_request, jsonb_build_object('type', r.type, 'lead_id', r.lead_id));
end $$;

-- The requester or a super admin, while it is waiting
create or replace function public.withdraw_approval(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_who text;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can withdraw requests.');
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000, 'Give a reason for withdrawing it.');
  select * into r from approval_requests where id = p_request for update;
  perform require(found, 'Request not found.');
  if r.decision is not null then
    select coalesce(nullif(full_name, ''), email) into v_who from staff_users where user_id = r.decided_by;
    perform require(false, 'This request was already ' || approval_decision_label(r.decision)
                           || coalesce(' by ' || v_who, '') || '. Refresh to see it.');
  end if;
  perform require(r.requested_by = auth.uid() or public.is_super(),
                  'Only the person who asked, or a super admin, can withdraw this request.');
  perform set_reason(trim(p_reason));
  update approval_requests set decision = 'withdrawn', decision_reason = trim(p_reason), decided_by = auth.uid(), decided_at = now()
   where id = p_request;
  if r.lead_id is not null then
    perform lead_note(r.lead_id, approval_type_label(r.type) || ' request withdrawn: ' || trim(p_reason));
  end if;
  perform log_event('APPROVAL_WITHDRAWN', null, 'approval_request', p_request,
                    jsonb_build_object('type', r.type, 'lead_id', r.lead_id));
end $$;

-- A lead marked won or lost closes its waiting requests (any path that closes a lead, including 07's import)
create or replace function public.close_approvals_on_lead_closed() returns trigger
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_prev text := coalesce(current_setting('pb.reason', true), '');
        v_why text := case new.stage when 'won' then 'No longer needed: the lead was marked won'
                                     else 'No longer needed: the lead was closed as lost' end;
begin
  perform set_config('pb.reason', v_why, true);
  for r in update approval_requests set decision = 'no_longer_needed', decision_reason = v_why,
                                        decided_by = auth.uid(), decided_at = now()
            where lead_id = new.id and decision is null
        returning * loop
    perform lead_note(new.id, approval_type_label(r.type) || ' request closed: no longer needed (lead '
                              || case new.stage when 'won' then 'won' else 'lost' end || ')');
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

revoke all on public.approval_requests, public.approval_overview from anon, authenticated, service_role;
grant select on public.approval_requests, public.approval_overview to authenticated;
revoke all on sequence public.approval_ref_seq from anon, authenticated, service_role;

revoke all on function public.approval_request_guard(), public.close_approvals_on_lead_closed(),
  public.approval_type_label(text), public.approval_decision_label(text), public.json_num(jsonb),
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
- The `lead_overview` text keeps migration 4's structure, including the two correlated `unanswered_attempts` sub-selects that `tests/rls.sql` section 3 expects as SubPlans. Only the `coalesce(greatest(…))` bound, the `ext` CTE and join, the `extended_until` guard in `close_or_extend`, and the four trailing columns change.
- `create or replace view` (not `drop`) keeps `lead_overview`'s grants. Postgres allows it because the 43 existing columns (34 from `leads`, 9 derived) keep their names, types and order.
- With no approved extension, `greatest(last_reply_at, null)` is `last_reply_at`, so today's flag is unchanged (AC-16).
- `json_num` is a new generic helper. It is internal and not granted.
- **Rollback.** Before any hosted push: delete the file. After a hosted push, the file is never edited, and a new migration (architect-specified, Sankar's OK) does this:
  1. drops the `leads_close_waiting_approvals` trigger;
  2. recreates `lead_overview` exactly as in `20261128000004_leads.sql`, after `drop view` (columns can't be removed with `create or replace`), then re-grants `select` to `authenticated`;
  3. drops `approval_overview`, the new functions, `approval_requests` and `approval_ref_seq`.

  Request data is lost, which is acceptable only on dev and staging (made-up data).

### FR-2 Web data layer (builder)
- **`web/src/staff/leads/data.ts`:**
  - `Lead` gains `extended_until: string | null; extension_active: boolean; extension_count: number; extension_waiting: boolean`.
  - `LEADS_COLUMNS` and `LeadRow` don't change: the list reads `close_or_extend` as today. If the designer wants an "Extended" badge in the list, that adds `extension_active` to `LEADS_COLUMNS` and needs an equally strict update to the FR-10 column test. The orchestrator raises it as a conflict, and it is not done by default.
- **New `web/src/staff/approvals/data.ts`:**
  - Type `ApprovalRow`: every `approval_overview` column. `type` is the four-value union, `status` the six-value union, and `terms` is typed per FR-3.
  - Hooks, all reading `approval_overview`, with query keys under `["approvals", …]`:
    - `useApprovalQueue()`: `status = waiting`, `order requested_at.asc`.
    - `useApprovalHistory(page)`: `status <> waiting`, `order decided_at.desc, id.asc`, 50 rows per page using `.range()`.
    - `useLeadApprovals(leadId)`: `lead_id = leadId`, `order requested_at.desc`.
    - `useMyRequests(userId)`: `requested_by = userId`, `order requested_at.desc`, limit 20.
    - `useWaitingForMe(userId, enabled)`: `select("id", { count: "exact", head: true })`, `status = waiting`, `requested_by <> userId`. Enabled only when `me.isSuper`.
  - Mutations through `rpc()` with `useAction`, refreshing `["approvals", "leads", "lead_activities"]`:
    - `request_lead_extension { p_lead, p_until, p_reason }`;
    - `decide_approval { p_request, p_decision, p_reason }`, which **awaits `useFresh()` first**, as `Team.tsx` does;
    - `withdraw_approval { p_request, p_reason }`.
- **`LeadDetail.tsx`:** `REFRESH` gains `"approvals"`, because won and lost now close requests. The flag banner, request panel and request list follow the designer's UX section.
- **Routes:** `approvals` is added in `web/src/main.tsx`. The page renders only for `me.isSuper` and follows the designer's no-permission state for others. `Layout.tsx` shows the nav item and count only for super admins.
- **No client-side date or working-day maths for status.** `status`, `overdue`, `waiting_working_days`, `extension_active` and `close_or_extend` come from the views. The only exceptions are the date picker's min and max, computed from `todayIST()` and the `close_or_extend_silent_days` setting.

### FR-3 Commercial-effect text (builder; pure function, unit-tested)
`web/src/staff/approvals/effect.ts`, `export function commercialEffect(row: Pick<ApprovalRow, "type" | "terms" | "extend_until">): string[]`, one string per line:
- **`lead_extension`:** `Not flagged until ${fmtDate(extend_until)}`.
- **Each `terms.lines[i]`** where `requested_paise ≠ tariff_paise`: `${label}: ${rupees(t)} → ${rupees(r)} ${unit}, ${pct}% ${r < t ? "below" : "above"} tariff`.
  - `pct = Math.round(Math.abs(t − r) / t × 1000) / 10`, printed without a trailing `.0`.
  - If there is exactly one line, the `${label}: ` prefix is dropped, which gives the PRD's own example.
- **`terms.deposit`:** `Deposit: ${rupees(t)} → ${rupees(r)}, ${rupees(|t − r|)} ${r < t ? "below" : "above"} tariff`.
- **`terms.notice`:** `Notice: ${m(t)} → ${m(r)}`, where `m(x)` is `${x} ${plural(x, "month")}`. Whole numbers are printed without decimals.

Uses `rupees`, `fmtDate` and `plural` from `shared/format.ts`. The designer may change the wording in the UX section. The function's shape and the formula stay.

### FR-4 Owner and orchestrator steps
- After merge, apply the migration to dev with `supabase db push --remote`. Sankar runs it, or the orchestrator does under the dev pre-approval. Do it before the next nightly, or parity row 1 reports "8 of 9 migrations" and row 2 lists the new objects.
- Staging and prod get the migration when they exist (00c, then the R1a release).
- Apply the "Proposed architecture changes" below on `main` after the merge, with Sankar's OK.

## Non-functional requirements
- **Performance (NFR-02):**
  - `lead_overview` gains one aggregate over `approval_requests` (`ext`). It is hash-joined once per statement, like `act`.
  - The leads list and Home must stay under 3 s on dev at 2,000 leads; the nightly speed rows prove it. The last measured margin is about 0.8 s (00b, run 48343643647).
  - `tests/rls.sql` section 3, unedited, must still find the `act` aggregate at `Actual Loops = 1`. The tester adds the same check for the `ext` aggregate over `approval_requests`.
  - The queue (`approval_overview`, waiting rows) should answer in under 1 s at 500 requests. That's an estimate, not a gate: `working_days_between` costs one `holidays` lookup per day waited.
- **Security:**
  - Writes only through the security-definer functions, each starting with `require()`.
  - `authenticated` has `SELECT` only.
  - There is no `anon` access, and no `service_role` access on the new table, view, sequence or functions (T6).
  - Restrictive `aal2` on the new table.
  - Deciding needs `is_super()` plus `mfa_fresh(10)`.
  - Self-decision is blocked twice, in the function and in a table constraint.
  - Internal functions (`insert_approval_request`, `void_approval`, `approved_request_for`, `check_approval_terms`, both trigger functions and the label helpers) aren't executable by any API role.
  - Landlords can't read any request, which also keeps price terms away from them.
- **Integrity:**
  - Request columns are frozen, and the decision and void are each written once.
  - Delete and truncate are refused.
  - Every write carries `pb.reason` into `audit_events`.
  - Concurrency is settled by `select … for update` on the request row (decide, withdraw, void and the won/lost trigger all take it) and on the lead row (request), with the partial unique indexes as a backstop.
- **Dates:**
  - `extend_until`, the waiting-day count and overdue are India dates (`today_ist()`, `requested_at at time zone 'Asia/Kolkata'`).
  - Timestamps are UTC, shown in Asia/Kolkata.
  - Money is in paise, as whole JSON numbers below 10¹²; that is safe in JavaScript.
- **Privacy:**
  - Reasons are free text visible to all staff. The designer's hint should say not to type KYC or ID numbers in them.
  - `terms` holds amounts and labels only.
  - Fixtures use made-up names and `@example.test`.
  - No email in 04.
- **Accessibility and phone:** the designer's ACs. Technically, the queue reads one view and needs no extra request per row.

## Data model changes
Needs the schema lock (held by 04). One migration, FR-1:
- **New table `approval_requests`:** 18 columns, 9 named check constraints, 3 partial unique and 3 plain indexes, and 3 triggers (guard, no-truncate, audit). RLS has a restrictive `require_aal2` and a permissive `staff_read`, both wrapped.
- **New sequence `approval_ref_seq`** for the `AP-NNNNN` refs. No API role can use it.
- **New view `approval_overview`** (security invoker), with an explicit column list (no `select *`).
- **`lead_overview` replaced in place:** `unanswered_attempts` and `close_or_extend` get new expressions, and `extended_until`, `extension_active`, `extension_count` and `extension_waiting` are appended. It is still `select l.*` (known debt unchanged), and `leads` gains no columns.
- **New trigger on `leads`:** `leads_close_waiting_approvals` (after update of stage, won or lost only).
- **New functions:**
  - for `authenticated`: `request_lead_extension(uuid, date, text) → uuid`, `decide_approval(uuid, text, text)`, `withdraw_approval(uuid, text)`, `working_days_between(date, date) → int`;
  - internal: `insert_approval_request(text, uuid, text, uuid, int, date, jsonb, text) → uuid`, `approved_request_for(text, uuid, int) → uuid`, `void_approval(uuid, text)`, `check_approval_terms(text, jsonb)`, `approval_request_guard()`, `close_approvals_on_lead_closed()`, `approval_type_label(text)`, `approval_decision_label(text)`, `json_num(jsonb)`.
- **New `business_events` types:** `APPROVAL_REQUESTED`, `APPROVAL_APPROVED`, `APPROVAL_REJECTED`, `APPROVAL_WITHDRAWN`, `APPROVAL_CLOSED` and `APPROVAL_VOIDED`. Each has `record_type 'approval_request'`, `record_id` set to the request, and `data {type, lead_id}` (`APPROVAL_CLOSED` adds `stage`).
- **`pb.reason` in `audit_events`:**
  - request: the requester's reason;
  - approve or reject: the decider's reason;
  - withdraw: the withdrawer's reason;
  - won or lost: "No longer needed: the lead was marked won" or "No longer needed: the lead was closed as lost" (the previous `pb.reason` is restored afterwards);
  - void: 05's reason.
- **Lead-history notes** (`lead_activities`, `kind = 'update'`, by the acting user):
  - "Extension requested until DD Mon YYYY: …"
  - "Extension approved until DD Mon YYYY: …"
  - "Extension rejected: …"
  - "Extension request withdrawn: …"
  - "Extension request closed: no longer needed (lead won | lost)"

  For the other types, "Extension" is replaced by "Price exception", "Deposit change" or "Notice period change".
- **No settings keys are added.** It uses `close_or_extend_silent_days` (the end-date window), `close_or_extend_attempts` and `escalation_working_days`.

## Existing code affected
| File | Change | Owner | Coverage today |
|---|---|---|---|
| `supabase/migrations/20261210000009_approval_requests.sql` | new (FR-1) | builder | new `tests/approvals.sql` |
| `lead_overview` (from `20261128000004_leads.sql`; replaced in FR-1) | two expressions and four columns | builder | `tests/leads.sql` close-or-extend checks (AC-04 of 03), `tests/rls.sql` who-sees-what and section 3 plan check, e2e leads journeys: all must pass **unedited** |
| `leads` table (new trigger) | won and lost close waiting requests | builder | `tests/leads.sql` won and lost checks (unedited) |
| `tests/approvals.sql` (name is the tester's call), `tests/run.sh` | new; runs after `tests/rls.sql` | tester | — |
| `tests/rls.sql` section 1 "exactly the 38 policies" | **needs an equally strict update to 40:** add `('approval_requests', 's')` to its table list. The check was written to cover later tables, so a new table must fail it until it is listed | tester (technical pre-approval: equally strict) | itself |
| `tests/db-junit.mjs` `MIN_CHECKS` (362), `tests/tools/db-junit.test.mjs` `pass.txt` and `short.txt` | floor raised to the new real count, re-captured from a green run, `short.txt` = floor − 1 (as 00b) | tester | itself |
| `tests/grants.sql` | **no change** (T6); it must stay green, and it proves `service_role` got nothing | — | itself |
| `tests/parity/manifest.sql`, `web/e2e/helpers/parity.ts` | no change: the reference is built from the migrations at run time, so new objects appear on both sides once dev has the push (FR-4) | — | nightly |
| `web/e2e/fixtures/run-scope.teardown.ts` | no change needed (T6): every request writes a `lead_activities` row on its lead, which is already in scope. The tester may add `approval_requests` only by asking the architect for a `service_role` grant | tester | `guards` |
| `web/e2e/specs/approvals.spec.ts` | new (AC-17), desktop and phone projects | tester | — |
| `web/src/staff/approvals/effect.test.ts`, `data.test.ts` | new (AC-15, AC-18 filters) | tester | — |
| `web/src/staff/leads/data.ts` | `Lead` gains four fields; `LEADS_COLUMNS` unchanged | builder | `data.test.ts` (FR-10 cases stay green unedited) |
| `web/src/staff/leads/LeadDetail.tsx` | flag banner copy, extension panel, requests list, `REFRESH` | builder | e2e `leads.spec.ts` (characterization: flag banner and won/lost flows already covered) |
| `web/src/staff/pages/Home.tsx` | "Waiting for your approval (n)" (super) and "My requests" tiles; "Coming" list loses nothing (proposals are still coming) | builder | e2e Home and the speed Home row |
| `web/src/staff/Layout.tsx`, `web/src/main.tsx` | nav item with count (super only), `approvals` route | builder | e2e session and landlord specs (landlord nav unchanged) |
| `web/src/staff/approvals/{ApprovalsPage.tsx,data.ts,effect.ts}` | new | builder | new tests above |
| `close_lead_lost`, `mark_lead_won`, `reopen_lead`, `set_setting`, `audit_row`, `require`, `mfa_fresh` | **no change** | — | existing DB checks |
| `supabase/seed.sql`, `config.toml`, `admin` function, CI workflows, hooks | no change | — | — |

## Backward compatibility & data migration
- **Existing data:** none to move. The new table starts empty, and every existing lead is flagged exactly as before, until an extension is approved.
- **Readers of `lead_overview`:** the same columns, plus four at the end. `useLeads` (18 named columns) is unaffected, and `useLead` (`select *`) gets the new fields.
- **Writers:** `close_lead_lost` and `mark_lead_won` keep their signatures and bodies. The trigger adds rows to `approval_requests` and `lead_activities` only when a waiting request exists.
- **Hosted:** dev gets the migration after merge (FR-4). Until then the nightly parity rows fail by design. No `service_role` change, so 00b's grants stay exactly as proved.
- **No feature flag.** The queue is visible to super admins once deployed. Before 05, nothing in the app raises price, deposit or notice requests, so the only types the queue shows in real use are extensions.

## API / interfaces
- **RPC (browser, `authenticated`):**
  - `request_lead_extension(p_lead uuid, p_until date, p_reason text) → uuid`
  - `decide_approval(p_request uuid, p_decision 'approved'|'rejected', p_reason text) → void`
  - `withdraw_approval(p_request uuid, p_reason text) → void`
  - `working_days_between(p_from date, p_to date) → int`

  Errors come back as `42501` with the FR-1 messages, which `ErrorNote` shows as they are.
- **Read (browser):** `approval_overview` (FR-1 columns), and `lead_overview`'s four new columns.
- **05 interface (fixed, documented here so 05's spec can rely on it):**
  - **Raise:** from 05's own security-definer function (which checks the proposal and the caller), `insert_approval_request(<type>, <lead id>, 'proposal_version', <proposal id>, <version no>, null, <terms>, <reason>)`.
    - Raise **one request per proposal version**. Its `terms` carry every deviation: `lines`, `deposit` and `notice` as applicable.
    - `type` is `price_exception` if any line is below tariff, else `deposit_change` if the deposit differs, else `notice_change`.
    - 05 writes its own lead note.
  - **Check:** `approved_request_for('proposal_version', <proposal id>, <version no>)` returns the approval id, or null.
    - "Approved" means `decision = 'approved'` and `voided_at` is null, for that exact version.
    - 05 stores the returned id as `proposal_versions.approval_id uuid references approval_requests` and refuses to send a below-tariff version while the check returns null.
  - **Void:** `void_approval(<id>, <reason>)` when an approved version is superseded.
  - **Rejection:** returned to the owner with its reason through `approval_overview` (PRD §6.3).
  - **`PROPOSAL_APPROVED`:** 05 adds an `after update of decision` trigger on `approval_requests` (`when new.decision = 'approved' and new.target_type = 'proposal_version'`) that logs it. `decide_approval` doesn't change in 05.
  - **New target kinds** (1c subscriptions): a migration replaces `approval_target_known` and `approval_commercial_shape` by name (T3).
- **06 interface:**
  - The `APPROVAL_REQUESTED`, `APPROVAL_APPROVED` and `APPROVAL_REJECTED` business events are the triggers for the "Approval request" and "Approval decided" emails.
  - `approval_overview.overdue` and `waiting_working_days` are the escalation inputs.
  - 06 needs its own `service_role` (or scheduler-role) grants, which it must add explicitly.

## Proposed architecture changes
No rule changes. 04 follows every architecture.md rule as written. Items to flag for architecture.md, which the orchestrator applies on `main` after the merge with Sankar's OK (04 doesn't hold the architecture lock):
1. **Core entities:** add "`approval_requests` (AP- ref; one record for every approval type; decision and void written once; read through `approval_overview`)". Also add that `lead_overview`'s flag honours an approved extension.
2. **Decision log:** "2026-12-10 | Approvals: one `approval_requests` table with write-once decision columns (guard trigger), not a separate decisions table; status derived in `approval_overview`; amounts stored, effect text derived; won and lost close waiting requests by trigger on `leads` | One row lock gives first-decision-wins; the audit log already holds the history; the lead functions stay unchanged | 04".
3. **Known debt, "Version guard and audit triggers" row:** add the approval guard, so the "never bypass; new migration only" rule covers it.
4. **Known debt, `lead_overview` row:** add "depends on `approval_requests` (the `ext` aggregate); a change to either means recreating the view in the same migration".
5. **Known debt, new row (low):** "`tests/rls.sql` policy-set check and `tests/grants.sql` exact lists must be updated, equally strictly, by every migration that adds a policy or an API-role grant".

## Risks & areas of concern
- **[Uncertain] The SQL wasn't executed by the architect.** There is no Postgres server in this workspace. The first `tests/run.sh` or CI `db` run is the proof. A fix before any hosted push is an architect amendment to FR-1. Risky spots, in order:
  1. `create or replace view` accepting the replaced `lead_overview` (it should, because the columns are unchanged and appended);
  2. the `for … in update … returning` loop in the trigger;
  3. `terms ? (case …)` inside a check constraint.
- **[Likely] Re-flagging right after an extension ends (Q4 reading).** Silence is still counted from the last reply, so a lead that stays silent is flagged again on `extend_until + 1` (AC-4). That matches intent metric 2 ("flagged again after that if it is still silent"). The attempt recount from the approval date only matters when silence alone wouldn't re-flag. If Sankar meant silence to restart at the approval too, AC-4 and one expression change. This is a functional point for the gate.
- **[Likely] Overdue boundary.** "After 3 working days" is read as overdue **from** the third working day after the request date (Mon → Thu). That matches `add_working_days`, which 06 will use for escalation. The alternative, the day after (Fri), is a one-character change (`>=` to `>`). This is a functional point for the gate.
- **[Uncertain] Self-approval scope (Q1).** The rule blocks only the **requester**. Q1's example ("Raja wants a lower price on a lead he owns") could also be read as blocking the **lead owner**. As written, Raja could approve a request that a staff member raised on Raja's own lead. My recommendation is to keep it requester-only, as answered, and confirm at the gate.
- **[Likely] Withdraw needs no fresh code**, even when a super admin withdraws someone else's request. Q6 names only approve and reject. The audit log records who withdrew it and why.
- **Waiting with one super admin away.** A super admin's own request waits for the other indefinitely (Q1, accepted). There is no expiry (Q3).
- **Speed margin.** The leads list has about 0.8 s of headroom. The `ext` join should cost milliseconds, but the nightly is the proof. If either row goes over 2.5 s, stop: `Blocked - needs architect`.
- **Timeline ties.** A won or lost note and the "request closed" note share the same `now()`, so their order in the history is arbitrary. This is cosmetic, and the timeline already has such ties.
- **Decider on system closes.** `no_longer_needed` may have no `decided_by` when a lead is closed outside a user session (07's import as table owner). The constraint allows this for that outcome only. Intent metric 1 ("every decision has a decider") applies to approve and reject, which always have one.
- **Parity on dev** fails until the push (FR-4). This is expected and is the owner step.

## Out of scope
- Proposals, proposal versions, the `approval_id` link and `PROPOSAL_APPROVED` (05). 04 provides only the interface above.
- Every email, escalation timers, the daily digest and the outbox (06). 04 shows waiting days and overdue only.
- Raising price, deposit or notice requests from the app. Before 05 they exist only in DB tests, with made-up data.
- Deposit deferral or waiver, KYC exceptions, clause edits, and activation or exit exceptions (1b and 1c).
- Editing a sent request (withdraw and send a new one instead), approving with changes, partial approvals, and delegation.
- Any `service_role` grant (T6), new settings keys, and changes to `leads` columns.
- An "Extended" badge in the leads list. If the designer asks for one, it is raised as a conflict (FR-2).
