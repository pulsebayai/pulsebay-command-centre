# Spec: Proposals (05)
Intent: ./intent.md (approved 2026-12-11) · Status: draft (Stage 2) · Authors: sdlc-architect (technical sections), sdlc-designer (UX flows & screens, in ./ux.md until the orchestrator merges it) · Date: 2026-12-11

> **Who owns what.** The architect owns the design decisions, the functional ACs, FR-1 to FR-5 and the technical sections. The designer owns "UX flows & screens" (./ux.md), every piece of copy (including the database messages and lead-history notes in FR-1, which use the designer's ux.md §12 wording except where "Reconciliation with ux.md" says otherwise) and the UX ACs. "Test strategy" is the tester's.
> **Locks.** 05 holds the schema lock ("proposal tables and approval link", claimed 2026-12-11; recorded on `docs/04-closeout`, not yet on `main`) for **exactly one migration**, FR-1. There is no architecture lock (00c holds it), so `architecture.md` changes are listed under "Proposed architecture changes".
> **FR-1 is proven.** It was run on Postgres 16.16 (container `postgres:16`), 2026-12-11, from `tests/shim.sql` plus every migration, with FR-1 last. Every migration was then run twice more with no error (also with proposal data present), and the full existing DB suite passed with one equally strict test change (the policy set, 40 → 46): **569 ok**, race script included, ending "every migration ran a second time without error". A behavioural smoke run (58 checks, made-up data, two-session lock check included) passed. Details under FR-1 "Proof".
> **Source note.** The PRD v1.2 (Claude Docs) wasn't reachable from this session; §4.3, §6.3 and the ProposalVersion row were taken from the intent's quotes. The orchestrator should check them before the gate, as for 04.

## Design decisions (architect; technical, under Sankar's standing pre-approval)
- **T1. Three tables, frozen by guard triggers.** `proposals` (PR- ref, one lead, nothing mutable), `proposal_versions` (numbered; content plus write-once lifecycle groups) and `proposal_lines` (priced lines with the tariff version and a snapshot of its terms).
  - A version is a **draft** until it is first asked for approval or marked sent; that sets `frozen_at` and its content and lines never change again. Any change after that is a new version (intent; designer D-4: a rejected or withdrawn version stays frozen, and the owner asks again or makes changes).
  - The lifecycle groups (sent, outcome, discard) are each written once. Delete and truncate are refused on all three tables, even for the table owner.
  - The **current version** is the highest that isn't discarded. Only it is edited, asked for, sent or discarded; outcomes go on the latest *sent* version. One open draft per proposal (`draft_exists`).
- **T2. One approval per version (04's interface), carried while nothing commercial changes, voided when it can no longer be used.**
  - A version asks once at a time through `insert_approval_request(type, lead, 'proposal_version', proposal id, version no, null, terms, reason)`, and is sendable under `approved_request_for('proposal_version', proposal id, version no)`.
  - **Carry (intent Q5 and Q9; designer D-2):** a new version starts with `carried_approval_id` set to the previous version's usable approval. Every save compares the version's *commercial key* (each line's service, location, quantity, price and tariff version; deposit; notice; term) with the approved version's. Any difference clears the carry. So a change only to the availability note or the valid-until date needs no new approval; anything else does.
  - **Void (PRD §4.3, N8):** after every write, `proposal_settle_approvals` voids each live approval on the proposal that was never used to send a version and no longer applies to its current version (changed, replaced or discarded). It writes the note "Approval for proposal {ref}, version {n} voided: {reason}". An approval that *was* used to send a version is never voided: it stays the record of what went out.
  - `void_approval` is called only from that function, which runs only inside 05's `security definer` actions, each starting with `require(is_staff())` (N8). No grant on any 04 internal function changes.
- **T3. "Every line shares a period" is enforced in 05's own tables, not in `check_approval_terms`.** `proposal_lines.period` has a check (`= 'month'`), and lines are priced only from a tariff with `unit = 'month'` on a `term = 'long'` service (intent Q3). Terms reach `insert_approval_request` only from these lines.
  - Why not 04's function: 04's committed DB check AC-14 ("valid price exception … terms are accepted") uses a request with a month line and an hour line. Adding the rule there would fail an existing test, which would then need editing. 04's function also has no browser grant, so 05 is its only caller.
  - `effect.ts`'s Overall line therefore always has one period for proposal requests.
- **T4. The deviations are worked out and stored by the database at each save.** `approval_type` and `approval_terms` (04's terms JSON), `tariff_deposit_paise`, `tariff_notice_months` and `min_term_months` are written by `proposal_write_draft` and frozen with the version. The screens preview the C4 block from `approval_terms` with 04's `CommercialEffect` before asking. `needs_approval = approval_type is not null`.
  - The type is `price_exception` if any line is below tariff, else `deposit_change`, else `notice_change`; `terms` carries every deviation (04's interface). Lines are included only for a price exception, and then all of them (for C4's "At tariff" rows and the Overall line).
- **T5. One lock order: the lead row, then the version, then any request (04 T8).** Every 05 action locks the lead `for update` first (`proposal_lock`), so all proposal writes on a lead are serial. `decide_approval` takes the lead `for share` first and the 05 trigger it fires takes no lock, so a decision and a proposal action never deadlock. Proven with two sessions (FR-1 "Proof").
- **T6. No foreign keys into `approval_requests`.** `proposal_versions.approval_id` and `carried_approval_id` are plain `uuid`s, written only by 05's functions from `approval_requests` ids.
  - Found in the proof: an FK makes Postgres refuse `truncate approval_requests` with its own FK message before 04's guard runs, so 04's committed check AC-11 ("the owner cannot truncate the requests") fails.
  - Requests can't be deleted (04's guard), so a reference can't dangle. The tester adds a DB check that every non-null id exists.
- **T7. No `service_role` access to anything new.** `tests/grants.sql` stays unedited and green. Every send, ask, outcome and discard writes a `lead_activities` note on the lead in the same transaction, which the e2e run scope already checks. Creating or saving a draft writes no note (designer §12). If the tester wants the run scope to read proposals, that is one explicit grant plus a `grants.sql` change, added to FR-1 before the build (see "Open points for the tester").
- **T8. 04's functions are not re-created.** `decide_approval`, `withdraw_approval`, `close_approvals_on_lead_closed`, `check_approval_terms` and `void_approval` stay byte for byte as migration 9 made them.
  - Their notes for proposal requests already name the type: "Price exception approved by {decider}: {reason}", "Price exception request rejected by …", "Price exception request withdrawn: …", "Price exception request closed without a decision because the lead was won". The designer's ux.md §13 item 8 assumed they were extension-only; they aren't. The designer's §12 wording for those three notes, which adds the proposal ref, is **not adopted** (see "Reconciliation with ux.md", item 2).
  - 05 adds one trigger on `approval_requests` (`after update of decision`, approved proposal requests only) that logs `PROPOSAL_APPROVED`. It tolerates requests with no matching version (04's DB checks raise such requests).
- **T9. 05's views are dropped and re-made, not `create or replace`d.** 04 found that a view first made by an earlier migration can never change its columns, because that migration re-runs on every CI run ("cannot drop columns from view"). `proposal_version_overview` and `proposal_price_list` are made with `drop view if exists` and then `create view`, so a later migration may change their columns. Nothing may be built on them (a dependent view would make the drop fail, loudly). `approval_overview` and `lead_overview` keep their columns: the approval card reads the proposal ref with a second read (FR-2), and no per-lead column is added (04's freeze).
- **T10. The valid-until date and the follow-up plan are fixed at sending.** `mark_proposal_sent(version, valid_until, note)` stores `sent_on` (India date), `valid_until` (tomorrow to today + 120; default today + `proposal_validity_days`), `followup_days` (`followup_days_after_proposal` at that moment, sorted) and `approval_id`, all at once (check constraint). It moves the lead to `proposal_sent` and sets `next_followup = sent_on + followup_days[1]` (calendar days, Q6), replacing any earlier date. Drafts store no valid-until; copy text, print and the sheet use the date on the page (designer §13 item 7).
- **T11. Stale tariffs block asking and sending.** Lines record the tariff version they were priced on. Asking and sending re-check every line against `tariff_on(service, location, 'month', today)`. A different version gives `tariff_changed`, and none gives `line_not_offered`. A draft is re-priced by saving it again (a save always prices on today's tariff). A frozen version is re-priced by starting a new version. The editor can send each line's `tariff_id` to get `tariff_changed` when the tariff moved while the page was open (designer §13 item 6). The view's `send_blocker` shows the same.
- **T12. Version-level deposit, notice and term (designer §13 item 11).**
  - **Tariff deposit** = the sum over lines of: months × the **offered** monthly price × quantity (a months deposit), or the fixed deposit × quantity, or 0. This follows the designer's recommended answer to **D-1**; if Sankar picks the tariff price instead, it is one expression in `proposal_write_draft` (`v_price` → `t.price_paise`), changed in FR-1 before the build.
  - `tariff_months` goes into 04's deposit terms only when every line has the same months deposit. `requested_months` goes in only when the asked deposit is a whole number of half-months of the monthly total.
  - **Notice** = the longest tariff notice among the lines (a null tariff notice counts as 0). Staff may offer any notice from 0 to 24 months in halves; only a shorter one needs approval.
  - **Term** = optional, whole months from 1 to 120, at least the longest tariff minimum commitment (Q4). A quantity below a line's tariff minimum is refused (Q4). Neither is an approval type. In a copied version (new version), both are kept as they were and then block asking or sending until fixed (`below_min_quantity`, `below_min_term`).

## User stories & acceptance criteria
Stories:
- As a staff user, I want to build a proposal for a lead from today's tariffs and get approval when I go below tariff, so that I can send a correct quote quickly and the follow-ups start.
- As Sankar or Raja, I want every below-tariff, deposit or notice concession to reach the approvals queue with its proposal reference and commercial effect, so that nothing below tariff goes out unapproved.
- As the 06 builder, I want each sent version's send date, valid-until date, plan days and lead, so that the day 2, 5, 10 and 20 follow-ups can run.

All test data is made up (`@example.test`). `{date}` is `ist_date_text` ("2 Jan 2027"), `{time}` is `ist_time_text` ("3 Dec 2026, 4:10 pm"), `{name}` is the full name, else the email, and `{deciders}` is `other_super_admins(caller)`. The database texts are the designer's (ux.md §12), as built in FR-1.

### Functional (architect)
**AC-1 Build from tariffs.** Given an open lead, when any active staff user or super admin calls `create_proposal(lead, p)` with 1 to 20 lines (each a long-term service, still offered, at an open location, with a monthly tariff today), then:
- a proposal with a `PR-NNNNN` ref and version 1 (a draft) exist, prepared by the caller;
- each line records the tariff version from `tariff_on` (the location's own price over the all-locations price), its price, GST %, deposit, notice and minimums, the service and location names, and the unit word (`seat`, `cabin`, `desk`, `room`, `office`, `plan`);
- a line with no price, and the deposit and notice when not given, take the tariff's (T12);
- `PROPOSAL_CREATED` is logged, and no lead note is written.

**AC-2 Editing a draft.** `save_proposal_draft(version, p, seen_at)` replaces the draft's content and lines. It is refused, with nothing written:
- the version was asked for or sent: `version_not_draft` ("{name} already {asked for approval of | marked as sent} this version at {time}, so it can't be changed. Your changes weren't saved.");
- `seen_at` isn't the version's `updated_at`: `draft_changed` ("{name} saved changes to this draft at {time}. …");
- a line's `tariff_id` isn't today's tariff version: `tariff_changed`; a line not offered: `line_not_offered`;
- a quantity below the tariff minimum: `below_min_quantity` ("The minimum for {service} is {n} {units}."); a term below the longest minimum commitment, or no term when one is needed: `below_min_term`;
- a service and location twice; a short-term or unknown service; a quantity outside 1–2,000 or not whole; a price below 1 paisa or not whole; a deposit below 0; a notice outside 0–24 or not in halves; a term outside 1–120; a note over 1,000 characters;
- the version is not current (`version_not_current`) or was discarded (`proposal_discarded`); the lead is won or lost (`lead_closed`); the caller is a landlord, disabled, `aal1` or has no account (no hint).

**AC-3 What needs approval.** After each save, `approval_type` and `approval_terms` are:
- `price_exception` with every line in `lines` when any line is below its tariff (also when the deposit or notice differ, which are added to the same terms);
- else `deposit_change` when the deposit differs from the tariff deposit (T12), with `tariff_months` and `requested_months` only as T12 says;
- else `notice_change` when the notice is shorter than the longest tariff notice;
- else null (`needs_approval` false). A longer notice or a price above tariff needs no approval.
- `check_approval_terms` accepts every terms object built this way.

**AC-4 Ask for approval.** `request_proposal_approval(version, reason)` on the current, unsent version, with a reason of 10 characters or more:
- freezes the version (`frozen_at`), and one `approval_requests` row is `waiting`, with the version's type and terms, `target_type 'proposal_version'`, `target_id` = the proposal, `target_version` = its number, and the lead;
- writes "Proposal {ref}, version {n}: asked {deciders} for approval: {reason}"; 04 logs `APPROVAL_REQUESTED`, and the audit row carries the reason;
- is refused with `approval_not_needed` (at tariff), `approval_waiting_exists`, `already_approved` (a usable approval exists, own or carried), `already_sent`, `tariff_changed`, `line_not_offered`, `below_min_quantity`, `below_min_term`, `version_not_current`, `proposal_discarded`, `lead_closed`, or with "Add a reason of at least 10 characters to send." (no hint).

**AC-5 Decisions come from 04.** A super admin approves or rejects in 04's queue, unchanged (fresh code, not their own request, first decision wins). Then:
- approved: `PROPOSAL_APPROVED` is logged once, with `{lead_id, proposal_id, version_no, approval_id}` and `record_id` = the version; the version's status is `approved` and it can be sent;
- rejected, withdrawn (04's `withdraw_approval`), or closed because the lead was won or lost: the version stays frozen, with status `rejected`, `withdrawn` or `closed`. The owner may ask again for the same version, with no limit, or start a new version.

**AC-6 Mark as sent.** `mark_proposal_sent(version, valid_until, note)` on the current version:
- needs no approval at tariff; needs a usable approval otherwise (`approval_needed`, "This version needs an approval before it can be sent. {deciders} haven't approved it, or the approval was cancelled.");
- `valid_until` defaults to today + `proposal_validity_days`; outside tomorrow to today + 120 it is refused with `date_out_of_range`;
- stores `sent_at`, `sent_by`, `sent_on`, `valid_until`, `followup_days` (the setting at that moment, e.g. `{2,5,10,20}`) and `approval_id` (the approval used, else null), and freezes the version;
- moves the lead to `proposal_sent` from any open stage (`stage_changed_at` changes only if the stage changes) and sets `next_followup = sent_on + followup_days[1]`;
- writes "Proposal {ref}, version {n} marked sent. Valid until {date}. Next follow-up {date}.[ {note}]", and logs `PROPOSAL_SENT` with `{lead_id, proposal_id, version_no, sent_on, valid_until, followup_days, approval_id}`;
- is refused with `already_sent`, `approval_waiting_exists`, `tariff_changed`, `line_not_offered`, `below_min_quantity`, `below_min_term`, `version_not_current` ("Version {m} is newer, so this version can't be sent."), `proposal_discarded` or `lead_closed`.
- A later setting change doesn't change a stored plan.

**AC-7 Start a new version.** `start_proposal_version(proposal)` on a proposal whose current version is frozen:
- creates version n+1 (one more than the highest, discarded included) as a draft copy, checked against today's tariff: lines that were at tariff take today's price; own prices stay; a deposit or notice equal to the tariff's follows the tariff; quantities, term and the availability note are copied; quantities and term below a new minimum are kept (and block asking and sending);
- carries the previous version's usable approval when nothing commercial changed (T2);
- the previous version shows `replaced` once version n+1 exists (if it was never sent) or once n+1 is sent (if it was);
- is refused with `draft_exists` ("{name} already started version {n} at {time}."), `approval_waiting_exists`, `proposal_accepted` (D-5: the latest sent version was accepted), `proposal_discarded`, `line_not_offered` (a line can't be priced today) or `lead_closed`;
- writes no lead note.

**AC-8 Carry and void (T2).**
- A version copied with only the availability note changed (or sent with a different valid-until date) is sent under the same approval: both versions' `approval_id` is the same request.
- Changing any line's service, location, quantity, price or tariff version, the deposit, the notice or the term clears the carry.
- A live approval that was never used to send and no longer applies to the current version is voided at once, with the reason "{ref} changed after approval (version {n})", "{ref} version {n} was discarded" or "Proposal {ref} was discarded". `approval_overview` shows `voided`, 04 logs `APPROVAL_VOIDED`, and the lead gets "Approval for proposal {ref}, version {n} voided: {reason}".
- An approval used to send a version is never voided.

**AC-9 Outcomes.** `record_proposal_outcome(version, outcome, reason, detail, note)` on the latest sent version, with a note of 3–1,000 characters:
- **accepted**: the outcome, time, person and note are stored; the lead moves to `in_discussion` if it isn't there; "Proposal {ref}, version {n} accepted: {note}"; `PROPOSAL_ACCEPTED`;
- **declined**: as accepted, plus an active lost reason (and its detail when the reason needs one); "Proposal {ref}, version {n} declined ({label}[: {detail}]): {note}"; `PROPOSAL_DECLINED` with the reason;
- refused: not sent (`not_sent`); already recorded (`outcome_recorded`); a later version was sent (`version_not_current`); **past its valid-until date, for both outcomes** (`proposal_expired`, D-7); "Pick a reason." / "Add the detail." / "Add a note of at least 3 characters."; a closed lead (`lead_closed`).
- `next_followup` is not changed by an outcome. Accepting doesn't mark the lead won (Q7).

**AC-10 Discard.** `discard_proposal_version(version, reason)` on the current, unsent version with nothing waiting (the reason is optional, up to 1,000 characters):
- discards every unsent version after the latest sent one, or every version if none was sent; they stay, marked discarded, and the latest sent version becomes current again;
- writes "Proposal {ref} discarded[: {reason}]" (nothing was sent) or "Proposal {ref}, version {n} discarded[: {reason}]"; logs `PROPOSAL_DISCARDED`; voids any approval that no longer applies (AC-8);
- refused: `already_sent`, `approval_waiting_exists`, `version_not_current`, `proposal_discarded`, `lead_closed`.
- A fully discarded proposal can't be changed again (`proposal_discarded` on start).

**AC-11 Nothing is rewritten.** Even as the table owner, by direct SQL:
- a frozen version's content can't change; a written sent, outcome or discard group can't change; a discarded version can't change at all; a version's proposal, number and author never change;
- a frozen or discarded version's lines can't be inserted, changed or deleted; a line can't move version;
- proposals can't be updated; `delete` and `truncate` are refused on all three tables;
- the check constraints refuse a sent version without a plan, a valid-until on or before the send date, an outcome on an unsent version, a declined outcome without a reason, a discarded sent version, and a sent version that needed approval without `approval_id`.
- A later tariff change leaves every saved line's `tariff_id`, prices and terms unchanged.

**AC-12 Who sees what, and who can write.**
- `proposals`, `proposal_versions`, `proposal_lines`, `proposal_version_overview` and `proposal_price_list` show every row to staff and super admins at `aal2`, and none to landlords, disabled users, `aal1` sessions or users with no account.
- `authenticated` has `SELECT` only on them; `anon` and `service_role` have nothing; no API role uses `proposal_ref_seq`.
- `authenticated` can execute exactly the seven actions in "API / interfaces" plus `price_basis_word(text)`; no API role can execute the 14 internal functions, `void_approval`, `insert_approval_request` or `approved_request_for`.
- All six new policies call their helpers only as `(select public.fn())`.

**AC-13 Status is worked out, never typed.** `proposal_version_overview.status` is exactly one of `draft`, `waiting`, `approved`, `rejected`, `withdrawn`, `closed`, `voided`, `sent`, `expired`, `accepted`, `declined`, `replaced`, `discarded`, by the precedence in FR-1. `expired` is a sent version without an outcome whose `valid_until` is before `today_ist()`. `send_blocker` is null exactly when `mark_proposal_sent` would succeed (for the caller's lead state), else the first of `lead_closed`, `discarded`, `sent`, `not_current`, `waiting`, `line_not_offered`, `tariff_changed`, `below_min_quantity`, `below_min_term`, `approval_needed`.

**AC-14 Lead rules are unchanged.**
- `set_lead_stage` still refuses `proposal_sent` ("That stage is set by other actions."); Won, Lost and Reopen behave as today.
- Marking a lead won or lost closes a waiting proposal request as `no_longer_needed` (04's trigger), and the version shows `closed`.
- Every 05 write on a won or lost lead is refused with `lead_closed` ("This lead was closed, so the proposal can't be sent. Reopen the lead first.").
- `lead_overview` and `leads` keep their columns; `tests/leads.sql` passes unedited.

**AC-15 Zero-net Overall line (Sankar, 2026-12-10).** When a price request has two or more lines whose differences (× quantity) sum to exactly zero, `commercialEffect()` returns `overall: "Overall: same as tariff"`. Every existing `effect.test.ts` case passes unedited.

**AC-16 Refusal codes reach the screen.** For each coded refusal in "API / interfaces", the web `rpc()` throws an `RpcError` whose `message` is the database text and whose `hint` is the code (04 FR-2), so each sheet picks its state without parsing text.

**AC-17 Unchanged behaviour.** `tests/approvals.sql`, `tests/approvals-race.sh`, `tests/leads.sql`, `tests/settings.sql`, `tests/foundation.sql` and `tests/grants.sql` pass unedited. `tests/rls.sql`'s policy-set check is updated, equally strictly, from 40 to 46 (the only failing check, proven). Every migration runs a second time without error. No test is weakened.

**AC-18 End to end (intent metric 5)**, desktop and phone projects: a staff fixture builds a two-line proposal on a run-tagged lead with one line below tariff; "Mark as sent" is refused or unavailable; they ask for approval; the super-admin fixture approves it on `/approvals` at phone size, and the card shows "Proposal {ref}, version 1" and the C4 block; the staff user copies the text (contains the fixed space line), marks it sent, and sees the lead at "Proposal sent" with the next follow-up on day 2; "Make changes" then opens version 2 as a draft.

**AC-19 M3 from day one.** `select count(*) filter (where cardinality(followup_days) >= 1) = count(*) from proposal_versions where sent_at is not null` is true on any data (also guaranteed by `proposal_version_sent_shape`).

**AC-20 The builder's price list.** `proposal_price_list` returns, for every active location × active long-term service with a monthly tariff today, the tariff `tariff_on` picks (`location_price` true when it is the location's own), with its price, GST, deposit, notice, minimums, capacity note and dates. Landlords read none.

**Note (not an AC): queries for later.** Intent metric 7's "median time from lead creation to first proposal sent" is `min(sent_at) - leads.created_at` per lead from `proposal_versions` joined through `proposals`. 06's follow-up actions read `proposal_version_overview where status = 'sent'` (the plan stops when the version is replaced, gets an outcome, expires, or the lead closes).

### UX and accessibility (designer)
See ux.md §11 (AC-U1 to AC-U13), merged here by the orchestrator.

## Functional requirements

### FR-1 Migration (builder; needs the schema lock; the only migration in 05)
**File:** `supabase/migrations/20261211000010_proposals.sql`. Use exactly this name, whatever the build date. Copy this block **byte for byte**. It is the text proven below (sha256 of the file: `8146290388807540a255a6df3216e5bd2e128512a765e82dba71e048f66c8d1f`).

```sql
-- Pulsebay Command Centre — 05: proposals
--   * A proposal (PR- ref) belongs to one lead and has numbered versions. Each version has priced lines,
--     taken from the monthly tariff of a long-term service at a location (the location's own price first),
--     and records the tariff version each line was priced on
--   * A draft version can be edited. Asking for approval or marking it sent freezes it; any change after
--     that starts a new version. Proposals, versions and frozen lines are never edited or deleted
--   * A line below tariff, a deposit that differs from the tariff's, or a shorter notice needs a super
--     admin's approval (04's approval_requests) before the version can be marked sent. An approval moves
--     to a new version only while nothing commercial changed; otherwise it is cancelled (voided)
--   * Marking a version sent moves the lead to "Proposal sent", stores the follow-up plan and sets the
--     lead's next follow-up to the first plan day. Accepted and declined move the lead to "In discussion"
--   * Every line is priced per month
-- Staff and super admins read proposals; landlords never do. Writes only through the functions below.
-- Refusals the screens tell apart carry a code in the error hint (spec 05, API / interfaces).
-- Runs in one transaction and is safe to run twice.

begin;

-- ════════════════════════════════════════════════════════════════════════
-- Tables
-- ════════════════════════════════════════════════════════════════════════
create sequence if not exists public.proposal_ref_seq;

create table if not exists public.proposals (
  id         uuid primary key default gen_random_uuid(),
  ref        text not null unique default ('PR-' || lpad(nextval('public.proposal_ref_seq')::text, 5, '0')),
  lead_id    uuid not null references public.leads on delete restrict,
  created_by uuid not null references public.staff_users on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists proposals_lead_idx on public.proposals (lead_id, created_at desc);

create table if not exists public.proposal_versions (
  id                   uuid primary key default gen_random_uuid(),
  proposal_id          uuid not null references public.proposals on delete restrict,
  version_no           int not null check (version_no >= 1),
  created_by           uuid not null references public.staff_users on delete restrict,
  created_at           timestamptz not null default now(),
  -- Content: written by the draft functions, frozen once the version is asked for approval or sent
  deposit_paise        bigint not null default 0,
  notice_months        numeric(4,1) not null default 0,
  term_months          int,
  availability_note    text not null default '',
  terms_text           text not null default '',          -- the standard terms (setting proposal_terms) when last saved
  tariff_deposit_paise bigint not null default 0,          -- the tariff deposit for these lines
  tariff_notice_months numeric(4,1) not null default 0,    -- the longest tariff notice among the lines
  min_term_months      int not null default 0,             -- the longest tariff minimum commitment among the lines
  approval_type        text,                               -- null: nothing needs approval
  approval_terms       jsonb not null default '{}',        -- 04's terms for that request ('{}' when nothing needs approval)
  carried_approval_id  uuid,                              -- an earlier version's approval, kept while nothing commercial changed (no FK: T6)
  updated_by           uuid references public.staff_users on delete restrict,
  updated_at           timestamptz not null default now(),
  -- Lifecycle: each group is written once
  frozen_at            timestamptz,
  sent_at              timestamptz,
  sent_by              uuid references public.staff_users on delete restrict,
  sent_on              date,                               -- India date
  valid_until          date,                               -- prices held until this India date (space is not held)
  followup_days        int[],                              -- followup_days_after_proposal when sent (calendar days)
  approval_id          uuid,                               -- the approval it was sent under (04's interface; no FK: T6)
  outcome              text,
  outcome_at           timestamptz,
  outcome_by           uuid references public.staff_users on delete restrict,
  outcome_reason       text,                               -- declined: a lost_reason code
  outcome_detail       text,
  outcome_note         text,
  discarded_at         timestamptz,
  discarded_by         uuid references public.staff_users on delete restrict,
  discard_reason       text,
  constraint proposal_version_no_unique unique (proposal_id, version_no),
  constraint proposal_version_amounts check (
    deposit_paise between 0 and 1000000000000 and tariff_deposit_paise between 0 and 1000000000000
    and notice_months between 0 and 24 and tariff_notice_months between 0 and 24
    and min_term_months between 0 and 120 and (term_months is null or term_months between 1 and 120)
    and length(availability_note) <= 1000 and length(terms_text) <= 4000),
  constraint proposal_version_approval_shape check (
    (approval_type is null and approval_terms = '{}'::jsonb) or
    (approval_type in ('price_exception', 'deposit_change', 'notice_change') and jsonb_typeof(approval_terms) = 'object'
     and approval_terms <> '{}'::jsonb)),
  constraint proposal_version_sent_shape check (
    (sent_at is null and sent_by is null and sent_on is null and valid_until is null and followup_days is null
     and approval_id is null) or
    (sent_at is not null and sent_by is not null and sent_on is not null and valid_until > sent_on and frozen_at is not null
     and cardinality(followup_days) between 1 and 8 and (approval_type is null or approval_id is not null))),
  constraint proposal_version_outcome_shape check (
    (outcome is null and outcome_at is null and outcome_by is null and outcome_reason is null and outcome_detail is null
     and outcome_note is null) or
    (outcome in ('accepted', 'declined') and sent_at is not null and outcome_at is not null and outcome_by is not null
     and length(trim(coalesce(outcome_note, ''))) between 3 and 1000 and (outcome = 'declined') = (outcome_reason is not null))),
  constraint proposal_version_discard_shape check (
    (discarded_at is null and discarded_by is null and discard_reason is null) or
    (discarded_at is not null and discarded_by is not null and sent_at is null
     and (discard_reason is null or length(trim(discard_reason)) between 1 and 1000)))
);
create index if not exists proposal_versions_approval_idx on public.proposal_versions (approval_id) where approval_id is not null;
create index if not exists proposal_versions_sent_idx on public.proposal_versions (sent_on) where sent_at is not null;

create table if not exists public.proposal_lines (
  id                    uuid primary key default gen_random_uuid(),
  version_id            uuid not null references public.proposal_versions on delete restrict,
  position              int not null check (position between 1 and 20),
  service_code          text not null references public.services on delete restrict,
  location_id           uuid not null references public.locations on delete restrict,
  tariff_id             uuid not null references public.tariffs on delete restrict,   -- the tariff version it was priced on
  service_name          text not null,
  location_name         text not null,
  per                   text not null,                    -- what one unit is: seat, cabin, desk, room, office, plan
  period                text not null default 'month',
  quantity              int not null check (quantity between 1 and 2000),
  tariff_paise          bigint not null check (tariff_paise > 0),
  price_paise           bigint not null check (price_paise between 1 and 1000000000000),
  gst_percent           numeric(5,2) not null check (gst_percent between 0 and 40),
  deposit_months        numeric(4,1),                     -- the tariff's deposit in months, if it is set in months
  tariff_deposit_paise  bigint not null check (tariff_deposit_paise >= 0),
  notice_months         numeric(4,1) not null check (notice_months between 0 and 24),
  min_commitment_months int not null check (min_commitment_months >= 0),
  min_quantity          int not null check (min_quantity >= 1),
  monthly_paise         bigint generated always as (price_paise * quantity) stored,
  tariff_monthly_paise  bigint generated always as (tariff_paise * quantity) stored,
  gst_paise             bigint generated always as (round(price_paise * quantity * gst_percent / 100)::bigint) stored,
  -- Every line shares one period: a month (spec 05 T3)
  constraint proposal_line_monthly check (period = 'month'),
  constraint proposal_line_position_unique unique (version_id, position),
  constraint proposal_line_once unique (version_id, service_code, location_id)
);

-- ════════════════════════════════════════════════════════════════════════
-- Guards: proposals and versions are kept; content is frozen once asked for approval or sent
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.proposal_guard() returns trigger
language plpgsql as $$
begin
  raise exception 'Proposals are kept. Discard a draft version instead.' using errcode = '42501';
end $$;
drop trigger if exists proposals_guard on public.proposals;
create trigger proposals_guard before update or delete on public.proposals
  for each row execute function public.proposal_guard();
drop trigger if exists proposals_no_truncate on public.proposals;
create trigger proposals_no_truncate before truncate on public.proposals
  for each statement execute function public.proposal_guard();

create or replace function public.proposal_version_guard() returns trigger
language plpgsql as $$
declare
  c_life text[] := array['frozen_at', 'sent_at', 'sent_by', 'sent_on', 'valid_until', 'followup_days', 'approval_id',
                         'outcome', 'outcome_at', 'outcome_by', 'outcome_reason', 'outcome_detail', 'outcome_note',
                         'discarded_at', 'discarded_by', 'discard_reason'];
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Proposal versions are kept. Discard a draft instead.' using errcode = '42501';
  end if;
  if (new.id, new.proposal_id, new.version_no, new.created_by, new.created_at)
     is distinct from (old.id, old.proposal_id, old.version_no, old.created_by, old.created_at) then
    raise exception 'A version''s proposal, number and author can''t change.' using errcode = '42501';
  end if;
  if old.discarded_at is not null and to_jsonb(new) is distinct from to_jsonb(old) then
    raise exception 'This version was discarded, so it can''t change.' using errcode = '42501';
  end if;
  if old.frozen_at is not null and ((to_jsonb(new) - c_life) is distinct from (to_jsonb(old) - c_life)
                                    or new.frozen_at is distinct from old.frozen_at) then
    raise exception 'This version was sent for approval or sent, so it can''t be changed. Start a new version.' using errcode = '42501';
  end if;
  if old.sent_at is not null and (new.sent_at, new.sent_by, new.sent_on, new.valid_until, new.followup_days, new.approval_id)
       is distinct from (old.sent_at, old.sent_by, old.sent_on, old.valid_until, old.followup_days, old.approval_id) then
    raise exception 'This version was already sent.' using errcode = '42501';
  end if;
  if old.outcome is not null and (new.outcome, new.outcome_at, new.outcome_by, new.outcome_reason, new.outcome_detail, new.outcome_note)
       is distinct from (old.outcome, old.outcome_at, old.outcome_by, old.outcome_reason, old.outcome_detail, old.outcome_note) then
    raise exception 'This version''s outcome was already recorded.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists proposal_versions_guard on public.proposal_versions;
create trigger proposal_versions_guard before update or delete on public.proposal_versions
  for each row execute function public.proposal_version_guard();
drop trigger if exists proposal_versions_no_truncate on public.proposal_versions;
create trigger proposal_versions_no_truncate before truncate on public.proposal_versions
  for each statement execute function public.proposal_version_guard();

-- A draft's lines are replaced on every save; a frozen or discarded version's lines never change
create or replace function public.proposal_line_guard() returns trigger
language plpgsql as $$
declare v_id uuid; v_frozen timestamptz; v_discarded timestamptz;
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Proposal lines are kept.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then v_id := old.version_id; else v_id := new.version_id; end if;
  if tg_op = 'UPDATE' and new.version_id is distinct from old.version_id then
    raise exception 'A line can''t move to another version.' using errcode = '42501';
  end if;
  select frozen_at, discarded_at into v_frozen, v_discarded from public.proposal_versions where id = v_id;
  if v_frozen is not null or v_discarded is not null then
    raise exception 'This version was sent for approval, sent or discarded, so its lines can''t change. Start a new version.'
      using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists proposal_lines_guard on public.proposal_lines;
create trigger proposal_lines_guard before insert or update or delete on public.proposal_lines
  for each row execute function public.proposal_line_guard();
drop trigger if exists proposal_lines_no_truncate on public.proposal_lines;
create trigger proposal_lines_no_truncate before truncate on public.proposal_lines
  for each statement execute function public.proposal_line_guard();

drop trigger if exists proposals_audit on public.proposals;
create trigger proposals_audit after insert or update or delete on public.proposals
  for each row execute function public.audit_row('id');
drop trigger if exists proposal_versions_audit on public.proposal_versions;
create trigger proposal_versions_audit after insert or update or delete on public.proposal_versions
  for each row execute function public.audit_row('id');
drop trigger if exists proposal_lines_audit on public.proposal_lines;
create trigger proposal_lines_audit after insert or update or delete on public.proposal_lines
  for each row execute function public.audit_row('id');

-- 06 and the version view look requests up by target; 04's indexes cover only waiting and live rows
create index if not exists approval_requests_proposal_target_idx on public.approval_requests (target_id, target_version, requested_at desc)
  where target_type = 'proposal_version';

-- ════════════════════════════════════════════════════════════════════════
-- Helpers (internal)
-- ════════════════════════════════════════════════════════════════════════
-- What one unit of a service is, as a word
create or replace function public.price_basis_word(p text) returns text
language sql immutable as $$
  select case p when 'per_seat' then 'seat' when 'per_cabin' then 'cabin' when 'per_desk' then 'desk'
                when 'per_room' then 'room' when 'per_office' then 'office' else 'plan' end
$$;

-- The version that is worked on: the highest that isn't discarded (or the highest, if all are)
create or replace function public.proposal_current_no(p_proposal uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(max(version_no) filter (where discarded_at is null), max(version_no))
    from proposal_versions where proposal_id = p_proposal
$$;

-- Lock order (04 T8): the lead row first, then the version. Refuses a closed lead.
create or replace function public.proposal_lock(p_version uuid) returns public.proposal_versions
language plpgsql security definer set search_path = public as $$
declare v_lead uuid; v_stage text; v proposal_versions;
begin
  select p.lead_id into v_lead from proposal_versions pv join proposals p on p.id = pv.proposal_id where pv.id = p_version;
  perform require(found, 'Proposal not found.');
  select stage into v_stage from leads where id = v_lead for update;
  if not public.is_open_stage(v_stage) then
    perform refuse('lead_closed', 'This lead was closed, so the proposal can''t be sent. Reopen the lead first.');
  end if;
  select * into v from proposal_versions where id = p_version for update;
  return v;
end $$;

-- Only the current version of a proposal is worked on. p_action: 'sent' or 'changed'
create or replace function public.proposal_check_current(v public.proposal_versions, p_action text) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_cur int := proposal_current_no(v.proposal_id);
begin
  if v.discarded_at is not null then
    perform refuse('proposal_discarded', 'This version was discarded, so it can''t be ' || p_action || '.');
  end if;
  if v.version_no <> v_cur then
    perform refuse('version_not_current', format('Version %s is newer, so this version can''t be %s.', v_cur, p_action));
  end if;
end $$;

-- Who asked, if a request for approval of this version is waiting (else null)
create or replace function public.proposal_waiting_requester(v public.proposal_versions) returns uuid
language sql stable security definer set search_path = public as $$
  select requested_by from approval_requests
   where target_type = 'proposal_version' and target_id = v.proposal_id and target_version = v.version_no and decision is null
$$;

-- The approval this version can be sent under: its own live approval (04's check), else a live approval
-- carried from the version it was copied from. Null if there is none.
create or replace function public.proposal_applicable_approval(v public.proposal_versions) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(public.approved_request_for('proposal_version', v.proposal_id, v.version_no),
                  (select id from approval_requests
                    where id = v.carried_approval_id and decision = 'approved' and voided_at is null))
$$;

-- Everything commercial about a version: lines (service, location, quantity, price, tariff version), deposit,
-- notice and term. An approval moves to a new version only if this is identical.
create or replace function public.proposal_commercial_key(p_version uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'lines', (select coalesce(jsonb_agg(jsonb_build_array(l.service_code, l.location_id, l.quantity, l.price_paise, l.tariff_id)
                                        order by l.service_code, l.location_id), '[]'::jsonb)
                from proposal_lines l where l.version_id = v.id),
    'deposit', v.deposit_paise, 'notice', v.notice_months, 'term', v.term_months)
  from proposal_versions v where v.id = p_version
$$;

-- "The minimum for Custom space is 5 seats." / "The minimum term for Custom space is 12 months."
create or replace function public.proposal_min_text(p_service text, p_n int, p_unit text, p_term boolean) returns text
language sql immutable as $$
  select case when p_term then format('The minimum term for %s is %s month%s.', p_service, p_n, case when p_n = 1 then '' else 's' end)
              else format('The minimum for %s is %s %s%s.', p_service, p_n, p_unit, case when p_n = 1 then '' else 's' end) end
$$;

-- Ready to ask or send: every line still on today's tariff, quantities and term at least the tariff minimums
create or replace function public.proposal_check_ready(v public.proposal_versions) returns void
language plpgsql stable security definer set search_path = public as $$
declare l proposal_lines; t tariffs;
begin
  for l in select * from proposal_lines pl where pl.version_id = v.id order by pl.position loop
    t := public.tariff_on(l.service_code, l.location_id, 'month', public.today_ist());
    if t.id is null then
      perform refuse('line_not_offered', format('%s at %s isn''t offered any more. Remove this line.', l.service_name, l.location_name));
    end if;
    if t.id <> l.tariff_id then
      perform refuse('tariff_changed', format('The tariff for %s at %s changed on %s. See the latest prices before saving.',
                                              l.service_name, l.location_name, ist_date_text(t.effective_from)));
    end if;
    if l.quantity < l.min_quantity then
      perform refuse('below_min_quantity', proposal_min_text(l.service_name, l.min_quantity, l.per, false));
    end if;
  end loop;
  if v.min_term_months > 0 and coalesce(v.term_months, 0) < v.min_term_months then
    perform refuse('below_min_term', proposal_min_text(
      (select pl.service_name from proposal_lines pl where pl.version_id = v.id order by pl.min_commitment_months desc, pl.position limit 1),
      v.min_term_months, null, true));
  end if;
end $$;

-- Write a draft's content from the editor's JSON (spec 05, API / interfaces). p_strict = false when copying a
-- version: quantities and a term below the tariff minimums are kept, and asking or sending refuses them.
--   {"lines": [{"service_code": text, "location_id": uuid, "quantity": int, "price_paise": int | null,
--               "tariff_id": uuid?}, …],
--    "deposit_paise": int | null, "notice_months": number | null, "term_months": int | null, "availability_note": text}
-- A null price, deposit or notice means "the tariff's". A line's tariff_id, when sent, is the tariff the editor
-- showed; saving is refused if today's tariff is a different version.
create or replace function public.proposal_write_draft(p_version uuid, p jsonb, p_strict boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v proposal_versions; e jsonb; i int := 0; s services; loc locations; t tariffs; v_qty int; v_price bigint;
  v_dep bigint; v_notice numeric; v_term int; v_tdep bigint; v_tnotice numeric; v_minterm int; v_monthly bigint;
  v_dep_months numeric; v_terms jsonb := '{}'; v_type text; v_src uuid;
begin
  select * into v from proposal_versions where id = p_version;
  perform require(jsonb_typeof(p) = 'object', 'The proposal details are missing.');
  perform require(jsonb_typeof(p -> 'lines') = 'array' and jsonb_array_length(p -> 'lines') between 1 and 20,
                  'Add between 1 and 20 lines.');
  delete from proposal_lines where version_id = p_version;
  for e in select x from jsonb_array_elements(p -> 'lines') x loop
    i := i + 1;
    perform require(jsonb_typeof(e) = 'object' and coalesce(e ->> 'location_id', '') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$'
                    and (coalesce(e ->> 'tariff_id', '') = '' or (e ->> 'tariff_id') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$'),
                    'Pick a service and a location for each line.');
    select * into s from services where code = e ->> 'service_code';
    perform require(found and s.term = 'long', 'Pick a long-term service for each line.');
    select * into loc from locations where id = (e ->> 'location_id')::uuid;
    perform require(found, 'Pick a location for each line.');
    if s.active and loc.active then
      t := public.tariff_on(s.code, loc.id, 'month', public.today_ist());
    else
      t := null;
    end if;
    if t.id is null then
      perform refuse('line_not_offered', format('%s at %s isn''t offered any more. Remove this line.', s.name, loc.name));
    end if;
    if coalesce(e ->> 'tariff_id', '') <> '' and (e ->> 'tariff_id')::uuid <> t.id then
      perform refuse('tariff_changed', format('The tariff for %s at %s changed on %s. See the latest prices before saving.',
                                              s.name, loc.name, ist_date_text(t.effective_from)));
    end if;
    perform require(not exists (select 1 from proposal_lines where version_id = p_version and service_code = s.code and location_id = loc.id),
                    format('%s at %s is on the proposal twice. Change the quantity instead.', s.name, loc.name));
    perform require(coalesce(json_num(e -> 'quantity') between 1 and 2000, false) and json_num(e -> 'quantity') = round(json_num(e -> 'quantity')),
                    'Enter a whole quantity from 1 to 2,000 on each line.');
    v_qty := json_num(e -> 'quantity')::int;
    if p_strict and v_qty < t.min_quantity then
      perform refuse('below_min_quantity', proposal_min_text(s.name, t.min_quantity, price_basis_word(s.price_basis), false));
    end if;
    if jsonb_typeof(e -> 'price_paise') is null or jsonb_typeof(e -> 'price_paise') = 'null' then
      v_price := t.price_paise;
    else
      perform require(coalesce(json_num(e -> 'price_paise') between 1 and 1000000000000, false)
                      and json_num(e -> 'price_paise') = round(json_num(e -> 'price_paise')),
                      'Enter a price above zero on each line.');
      v_price := json_num(e -> 'price_paise')::bigint;
    end if;
    insert into proposal_lines (version_id, position, service_code, location_id, tariff_id, service_name, location_name, per,
                                quantity, tariff_paise, price_paise, gst_percent, deposit_months, tariff_deposit_paise,
                                notice_months, min_commitment_months, min_quantity)
    values (p_version, i, s.code, loc.id, t.id, s.name, loc.name, price_basis_word(s.price_basis),
            v_qty, t.price_paise, v_price, t.gst_percent,
            case when t.deposit_kind = 'months' then t.deposit_months end,
            -- Deposit basis (spec 05 T12, question D-1): months of the offered monthly price; a fixed deposit for each unit
            case t.deposit_kind when 'months' then round(t.deposit_months * v_price * v_qty)::bigint
                                when 'fixed' then t.deposit_paise * v_qty else 0 end,
            coalesce(t.notice_months, 0), t.min_commitment_months, t.min_quantity);
  end loop;

  select sum(tariff_deposit_paise), max(notice_months), max(min_commitment_months), sum(monthly_paise),
         case when bool_and(deposit_months is not null) and count(distinct deposit_months) = 1 then max(deposit_months) end
    into v_tdep, v_tnotice, v_minterm, v_monthly, v_dep_months
    from proposal_lines where version_id = p_version;

  if jsonb_typeof(p -> 'deposit_paise') is null or jsonb_typeof(p -> 'deposit_paise') = 'null' then
    v_dep := v_tdep;
  else
    perform require(coalesce(json_num(p -> 'deposit_paise') between 0 and 1000000000000, false)
                    and json_num(p -> 'deposit_paise') = round(json_num(p -> 'deposit_paise')),
                    'Enter the deposit as an amount of zero or more.');
    v_dep := json_num(p -> 'deposit_paise')::bigint;
  end if;
  if jsonb_typeof(p -> 'notice_months') is null or jsonb_typeof(p -> 'notice_months') = 'null' then
    v_notice := v_tnotice;
  else
    perform require(coalesce(json_num(p -> 'notice_months') between 0 and 24, false)
                    and json_num(p -> 'notice_months') * 2 = round(json_num(p -> 'notice_months') * 2),
                    'Enter the notice in months, from 0 to 24 (halves allowed).');
    v_notice := json_num(p -> 'notice_months');
  end if;
  if jsonb_typeof(p -> 'term_months') is null or jsonb_typeof(p -> 'term_months') = 'null' then
    v_term := null;
  else
    perform require(coalesce(json_num(p -> 'term_months') between 1 and 120, false)
                    and json_num(p -> 'term_months') = round(json_num(p -> 'term_months')),
                    'Enter the term as whole months, from 1 to 120.');
    v_term := json_num(p -> 'term_months')::int;
  end if;
  if p_strict and v_minterm > 0 and coalesce(v_term, 0) < v_minterm then
    perform refuse('below_min_term', proposal_min_text(
      (select service_name from proposal_lines where version_id = p_version order by min_commitment_months desc, position limit 1),
      v_minterm, null, true));
  end if;
  perform require(length(coalesce(p ->> 'availability_note', '')) <= 1000, 'Keep the availability note under 1,000 characters.');

  -- What would need approval (04's terms): every line if any is below tariff; the deposit if it differs; a shorter notice
  if exists (select 1 from proposal_lines where version_id = p_version and price_paise < tariff_paise) then
    v_terms := v_terms || jsonb_build_object('lines', (
      select jsonb_agg(jsonb_build_object('service', service_name, 'location', location_name, 'per', per, 'period', period,
                                          'quantity', quantity, 'tariff_paise', tariff_paise, 'requested_paise', price_paise)
                       order by position)
        from proposal_lines where version_id = p_version));
  end if;
  if v_dep <> v_tdep then
    v_terms := v_terms || jsonb_build_object('deposit', jsonb_build_object('tariff_paise', v_tdep, 'requested_paise', v_dep)
      || case when v_dep_months is not null then jsonb_build_object('tariff_months', v_dep_months) else '{}'::jsonb end
      || case when v_dep_months is not null and v_monthly > 0 and (v_dep * 2) % v_monthly = 0 and v_dep * 2 / v_monthly <= 48
              then jsonb_build_object('requested_months', round((v_dep * 2 / v_monthly)::numeric / 2, 1)) else '{}'::jsonb end);
  end if;
  if v_notice < v_tnotice then
    v_terms := v_terms || jsonb_build_object('notice', jsonb_build_object('tariff_months', v_tnotice, 'requested_months', v_notice));
  end if;
  v_type := case when v_terms ? 'lines' then 'price_exception' when v_terms ? 'deposit' then 'deposit_change'
                 when v_terms ? 'notice' then 'notice_change' end;

  update proposal_versions
     set deposit_paise = v_dep, notice_months = v_notice, term_months = v_term,
         availability_note = trim(coalesce(p ->> 'availability_note', '')),
         terms_text = coalesce((select value #>> '{}' from settings where key = 'proposal_terms'), ''),
         tariff_deposit_paise = v_tdep, tariff_notice_months = v_tnotice, min_term_months = v_minterm,
         approval_type = v_type, approval_terms = v_terms, updated_by = auth.uid(), updated_at = now()
   where id = p_version;

  -- A carried approval stays only while everything commercial matches the version it approved (Q5, Q9; D-2)
  if v.carried_approval_id is not null then
    select pv.id into v_src from approval_requests r
      join proposal_versions pv on pv.proposal_id = r.target_id and pv.version_no = r.target_version
     where r.id = v.carried_approval_id;
    if proposal_commercial_key(p_version) is distinct from proposal_commercial_key(v_src) then
      update proposal_versions set carried_approval_id = null where id = p_version;
    end if;
  end if;
end $$;

-- Cancel (void) every live approval on this proposal that was never used to send a version and no longer
-- applies to its current version (PRD 4.3: a change after approval cancels it). Called last by each write.
create or replace function public.proposal_settle_approvals(p_proposal uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare cur proposal_versions; v_keep uuid; r approval_requests; v_ref text;
begin
  select ref into v_ref from proposals where id = p_proposal;
  select * into cur from proposal_versions where proposal_id = p_proposal and version_no = proposal_current_no(p_proposal);
  if cur.discarded_at is null then v_keep := proposal_applicable_approval(cur); end if;
  for r in select a.* from approval_requests a
            where a.target_type = 'proposal_version' and a.target_id = p_proposal and a.type <> 'lead_extension'
              and a.decision = 'approved' and a.voided_at is null and a.id is distinct from v_keep
              and not exists (select 1 from proposal_versions s where s.approval_id = a.id)
            order by a.requested_at loop
    perform void_approval(r.id, p_reason);
    perform lead_note(r.lead_id, format('Approval for proposal %s, version %s voided: %s', v_ref, r.target_version, p_reason));
  end loop;
end $$;

-- PROPOSAL_APPROVED: a super admin approved a request for a proposal version (06 tells the owner)
create or replace function public.proposal_approval_decided() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from proposal_versions where proposal_id = new.target_id and version_no = new.target_version;
  if found then
    perform log_event('PROPOSAL_APPROVED', null, 'proposal_version', v_id,
                      jsonb_build_object('lead_id', new.lead_id, 'proposal_id', new.target_id, 'version_no', new.target_version,
                                         'approval_id', new.id));
  end if;
  return null;
end $$;
drop trigger if exists approval_requests_proposal_approved on public.approval_requests;
create trigger approval_requests_proposal_approved after update of decision on public.approval_requests
  for each row when (new.target_type = 'proposal_version' and new.decision = 'approved' and old.decision is null)
  execute function public.proposal_approval_decided();

-- ════════════════════════════════════════════════════════════════════════
-- What staff see
-- ════════════════════════════════════════════════════════════════════════
-- One row per version, with its totals, the request for it, the approval it can be sent under, its status
-- and what (if anything) stops it being sent. Views here are dropped and re-made, so a later migration may change
-- their columns (no other view may be built on them).
drop view if exists public.proposal_version_overview;
create view public.proposal_version_overview with (security_invoker = true) as
select v.id, v.proposal_id, p.ref, p.lead_id, v.version_no, v.created_by, v.created_at,
       coalesce(nullif(cb.full_name, ''), cb.email) as prepared_by_name,
       v.deposit_paise, v.notice_months, v.term_months, v.availability_note, v.terms_text,
       v.tariff_deposit_paise, v.tariff_notice_months, v.min_term_months, v.approval_type, v.approval_terms,
       v.carried_approval_id, v.updated_by, coalesce(nullif(ub.full_name, ''), ub.email) as updated_by_name, v.updated_at,
       v.frozen_at, v.sent_at, v.sent_by, coalesce(nullif(sb.full_name, ''), sb.email) as sent_by_name, v.sent_on, v.valid_until,
       v.followup_days, v.sent_on + v.followup_days[1] as first_followup_on, v.approval_id,
       v.outcome, v.outcome_at, v.outcome_by, coalesce(nullif(ob.full_name, ''), ob.email) as outcome_by_name,
       v.outcome_reason, v.outcome_detail, v.outcome_note,
       v.discarded_at, v.discarded_by, v.discard_reason,
       tot.line_count, tot.monthly_paise, tot.tariff_monthly_paise, tot.gst_paise, tot.monthly_paise + tot.gst_paise as total_paise,
       l.ref as lead_ref, l.contact_name as lead_contact_name, l.company as lead_company, l.stage as lead_stage,
       l.owner_id as lead_owner_id,
       cur.no as current_version_no,
       (cur.no = v.version_no and v.discarded_at is null) as is_current,
       cur.sent_no as latest_sent_version_no,
       later.no as later_sent_version_no,
       rq.id as request_id,
       rq.decision as request_decision,
       app.id as applicable_approval_id,
       v.approval_type is not null as needs_approval,
       case when v.discarded_at is not null then 'discarded'
            when v.outcome is not null then v.outcome
            when v.sent_at is not null and later.no is not null then 'replaced'
            when v.sent_at is not null and v.valid_until < public.today_ist() then 'expired'
            when v.sent_at is not null then 'sent'
            when cur.no <> v.version_no then 'replaced'
            when rq.id is not null and rq.decision is null then 'waiting'
            when v.approval_type is not null and app.id is not null then 'approved'
            when v.frozen_at is not null and rq.decision = 'rejected' then 'rejected'
            when v.frozen_at is not null and rq.decision = 'withdrawn' then 'withdrawn'
            when v.frozen_at is not null and rq.decision = 'no_longer_needed' then 'closed'
            when v.frozen_at is not null and rq.decision = 'approved' then 'voided'
            else 'draft' end as status,
       case when not public.is_open_stage(l.stage) then 'lead_closed'
            when v.discarded_at is not null then 'discarded'
            when v.sent_at is not null then 'sent'
            when cur.no <> v.version_no then 'not_current'
            when rq.id is not null and rq.decision is null then 'waiting'
            when tc.not_offered then 'line_not_offered'
            when tc.tariff_changed then 'tariff_changed'
            when tot.below_min_quantity then 'below_min_quantity'
            when v.min_term_months > 0 and coalesce(v.term_months, 0) < v.min_term_months then 'below_min_term'
            when v.approval_type is not null and app.id is null then 'approval_needed'
       end as send_blocker
  from public.proposal_versions v
  join public.proposals p on p.id = v.proposal_id
  join public.leads l on l.id = p.lead_id
  left join public.staff_users cb on cb.user_id = v.created_by
  left join public.staff_users ub on ub.user_id = v.updated_by
  left join public.staff_users sb on sb.user_id = v.sent_by
  left join public.staff_users ob on ob.user_id = v.outcome_by
  cross join lateral (select coalesce(max(x.version_no) filter (where x.discarded_at is null), max(x.version_no)) as no,
                             max(x.version_no) filter (where x.sent_at is not null) as sent_no
                        from public.proposal_versions x where x.proposal_id = v.proposal_id) cur
  cross join lateral (select max(x.version_no) as no from public.proposal_versions x
                       where x.proposal_id = v.proposal_id and x.sent_at is not null and x.version_no > v.version_no) later
  cross join lateral (select count(*) as line_count, coalesce(sum(pl.monthly_paise), 0) as monthly_paise,
                             coalesce(sum(pl.tariff_monthly_paise), 0) as tariff_monthly_paise, coalesce(sum(pl.gst_paise), 0) as gst_paise,
                             coalesce(bool_or(pl.quantity < pl.min_quantity), false) as below_min_quantity
                        from public.proposal_lines pl where pl.version_id = v.id) tot
  left join lateral (select r.id, r.decision from public.approval_requests r
                      where r.target_type = 'proposal_version' and r.target_id = v.proposal_id and r.target_version = v.version_no
                      order by r.requested_at desc limit 1) rq on true
  left join lateral (select r.id from public.approval_requests r
                      where r.type <> 'lead_extension' and r.decision = 'approved' and r.voided_at is null
                        and ((r.target_type = 'proposal_version' and r.target_id = v.proposal_id and r.target_version = v.version_no)
                             or r.id = v.carried_approval_id)
                      order by (r.id = v.carried_approval_id) nulls first limit 1) app on true
  cross join lateral (select coalesce(bool_or(t.id is null), false) as not_offered,
                             coalesce(bool_or(t.id is not null and t.id <> pl.tariff_id), false) as tariff_changed
                        from public.proposal_lines pl
                        cross join lateral (select (public.tariff_on(pl.service_code, pl.location_id, 'month', public.today_ist())).id) t(id)
                       where v.sent_at is null and pl.version_id = v.id) tc;

-- Today's monthly price for every long-term service still offered at every open location (the builder's price list):
-- the location's own price, else the all-locations price
drop view if exists public.proposal_price_list;
create view public.proposal_price_list with (security_invoker = true) as
select loc.id as location_id, loc.code as location_code, loc.name as location_name, loc.sort as location_sort,
       s.code as service_code, s.name as service_name, s.sort as service_sort, public.price_basis_word(s.price_basis) as per,
       t.id as tariff_id, t.location_id is not null as location_price, t.price_paise, t.gst_percent, t.deposit_kind,
       t.deposit_months, t.deposit_paise, coalesce(t.notice_months, 0) as notice_months, t.min_commitment_months,
       t.min_quantity, t.capacity_note, t.effective_from, t.effective_to
  from public.locations loc
  cross join public.services s
  cross join lateral public.tariff_on(s.code, loc.id, 'month', public.today_ist()) t
 where loc.active and s.active and s.term = 'long' and t.id is not null;

-- ════════════════════════════════════════════════════════════════════════
-- Actions (any Pulsebay staff user or super admin, on any open lead; spec 05 Q1)
-- ════════════════════════════════════════════════════════════════════════
-- A new proposal with version 1 as a draft. Returns the proposal id.
create or replace function public.create_proposal(p_lead uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_stage text; v_pid uuid; v_ref text; v_vid uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can prepare proposals.');
  select stage into v_stage from leads where id = p_lead for update;
  perform require(found, 'Lead not found.');
  if not public.is_open_stage(v_stage) then
    perform refuse('lead_closed', 'This lead was closed, so the proposal can''t be sent. Reopen the lead first.');
  end if;
  insert into proposals (lead_id, created_by) values (p_lead, auth.uid()) returning id, ref into v_pid, v_ref;
  insert into proposal_versions (proposal_id, version_no, created_by, updated_by) values (v_pid, 1, auth.uid(), auth.uid())
  returning id into v_vid;
  perform proposal_write_draft(v_vid, p, true);
  perform log_event('PROPOSAL_CREATED', null, 'proposal', v_pid, jsonb_build_object('lead_id', p_lead, 'ref', v_ref));
  return v_pid;
end $$;

-- Save the current draft version. p_seen_at is the updated_at the editor loaded: a save over someone
-- else's newer save is refused (draft_changed).
create or replace function public.save_proposal_draft(p_version uuid, p jsonb, p_seen_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; r approval_requests;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can prepare proposals.');
  v := proposal_lock(p_version);
  perform proposal_check_current(v, 'changed');
  if v.sent_at is not null then
    perform refuse('version_not_draft', format('%s already marked this version as sent at %s, so it can''t be changed. Your changes weren''t saved.',
                                               staff_name(v.sent_by), ist_time_text(v.sent_at)));
  end if;
  if v.frozen_at is not null then
    select * into r from approval_requests
     where target_type = 'proposal_version' and target_id = v.proposal_id and target_version = v.version_no
     order by requested_at limit 1;
    perform refuse('version_not_draft', format('%s already asked for approval of this version at %s, so it can''t be changed. Your changes weren''t saved.',
                                               staff_name(r.requested_by), ist_time_text(r.requested_at)));
  end if;
  if p_seen_at is distinct from v.updated_at then
    perform refuse('draft_changed', format('%s saved changes to this draft at %s. Your changes weren''t saved. See the latest, then make your changes again.',
                                           staff_name(v.updated_by), ist_time_text(v.updated_at)));
  end if;
  perform proposal_write_draft(p_version, p, true);
  perform proposal_settle_approvals(v.proposal_id,
    format('%s changed after approval (version %s)', (select ref from proposals where id = v.proposal_id), v.version_no));
end $$;

-- Start the next version as a draft copy of the current one, checked against today's tariff: lines at tariff
-- move to today's price, own prices stay; the same for the deposit and the notice. Returns the new version's id.
create or replace function public.start_proposal_version(p_proposal uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare pr proposals; v_stage text; cur proposal_versions; latest proposal_versions; v_who uuid; v_new uuid; v_no int;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can prepare proposals.');
  select * into pr from proposals where id = p_proposal;
  perform require(found, 'Proposal not found.');
  select stage into v_stage from leads where id = pr.lead_id for update;
  if not public.is_open_stage(v_stage) then
    perform refuse('lead_closed', 'This lead was closed, so the proposal can''t be sent. Reopen the lead first.');
  end if;
  select * into cur from proposal_versions where proposal_id = p_proposal and version_no = proposal_current_no(p_proposal) for update;
  if cur.discarded_at is not null then
    perform refuse('proposal_discarded', 'This proposal was discarded. Start a new proposal instead.');
  end if;
  if cur.frozen_at is null then
    perform refuse('draft_exists', format('%s already started version %s at %s.', staff_name(cur.created_by), cur.version_no,
                                          ist_time_text(cur.created_at)));
  end if;
  v_who := proposal_waiting_requester(cur);
  if v_who is not null then
    perform refuse('approval_waiting_exists', staff_name(v_who) || ' already asked for approval of this version.');
  end if;
  -- D-5: an accepted proposal is final; a changed deal is a new proposal
  select * into latest from proposal_versions where proposal_id = p_proposal and sent_at is not null order by version_no desc limit 1;
  if latest.outcome = 'accepted' then
    perform refuse('proposal_accepted', format('Version %s was accepted. Start a new proposal for a changed deal.', latest.version_no));
  end if;
  select max(version_no) + 1 into v_no from proposal_versions where proposal_id = p_proposal;
  insert into proposal_versions (proposal_id, version_no, created_by, updated_by, carried_approval_id)
  values (p_proposal, v_no, auth.uid(), auth.uid(), proposal_applicable_approval(cur))
  returning id into v_new;
  perform proposal_write_draft(v_new, jsonb_build_object(
    'lines', (select jsonb_agg(jsonb_build_object('service_code', service_code, 'location_id', location_id, 'quantity', quantity,
                                                  'price_paise', case when price_paise = tariff_paise then null else price_paise end)
                               order by position)
                from proposal_lines where version_id = cur.id),
    'deposit_paise', case when cur.deposit_paise = cur.tariff_deposit_paise then null else cur.deposit_paise end,
    'notice_months', case when cur.notice_months = cur.tariff_notice_months then null else cur.notice_months end,
    'term_months', cur.term_months, 'availability_note', cur.availability_note), false);
  perform proposal_settle_approvals(p_proposal, format('%s changed after approval (version %s)', pr.ref, v_no));
  return v_new;
end $$;

-- Ask the super admins to approve the current version (one request per version; 04's interface)
create or replace function public.request_proposal_approval(p_version uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; pr proposals; v_who uuid; v_id uuid;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can ask for approval.');
  v := proposal_lock(p_version);
  select * into pr from proposals where id = v.proposal_id;
  perform proposal_check_current(v, 'changed');
  if v.sent_at is not null then
    perform refuse('already_sent', format('%s already marked this version sent at %s. Nothing was changed.',
                                          staff_name(v.sent_by), ist_time_text(v.sent_at)));
  end if;
  if v.approval_type is null then
    perform refuse('approval_not_needed', 'This version is at tariff now, so it doesn''t need approval. Close this, then copy or print it and mark it sent.');
  end if;
  v_who := proposal_waiting_requester(v);
  if v_who is not null then
    perform refuse('approval_waiting_exists', staff_name(v_who) || ' already asked for approval of this version.');
  end if;
  if proposal_applicable_approval(v) is not null then
    perform refuse('already_approved', 'This version is already approved. Copy or print it and mark it sent.');
  end if;
  perform proposal_check_ready(v);
  perform require(length(trim(coalesce(p_reason, ''))) >= 10, 'Add a reason of at least 10 characters to send.');
  perform set_reason(trim(p_reason));
  if v.frozen_at is null then
    update proposal_versions set frozen_at = now() where id = p_version;
  end if;
  v_id := insert_approval_request(v.approval_type, pr.lead_id, 'proposal_version', v.proposal_id, v.version_no, null,
                                  v.approval_terms, p_reason);
  perform lead_note(pr.lead_id, format('Proposal %s, version %s: asked %s for approval: %s', pr.ref, v.version_no,
                                       other_super_admins(auth.uid()), trim(p_reason)));
  return v_id;
end $$;

-- Staff sent the current version themselves: freeze it, store the plan, move the lead (Q5, Q6)
create or replace function public.mark_proposal_sent(p_version uuid, p_valid_until date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; pr proposals; v_app uuid; v_valid date; v_days int[]; v_today date := public.today_ist();
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can send proposals.');
  v := proposal_lock(p_version);
  select * into pr from proposals where id = v.proposal_id;
  perform proposal_check_current(v, 'sent');
  if v.sent_at is not null then
    perform refuse('already_sent', format('%s already marked this version sent at %s. Nothing was changed.',
                                          staff_name(v.sent_by), ist_time_text(v.sent_at)));
  end if;
  if proposal_waiting_requester(v) is not null then
    perform refuse('approval_waiting_exists', staff_name(proposal_waiting_requester(v)) || ' already asked for approval of this version.');
  end if;
  perform proposal_check_ready(v);
  if v.approval_type is not null then
    v_app := proposal_applicable_approval(v);
    if v_app is null then
      perform refuse('approval_needed', format('This version needs an approval before it can be sent. %s haven''t approved it, or the approval was cancelled.',
                                               other_super_admins(auth.uid())));
    end if;
  end if;
  v_valid := coalesce(p_valid_until, v_today + public.setting_int('proposal_validity_days', 30));
  if v_valid <= v_today or v_valid > v_today + 120 then
    perform refuse('date_out_of_range', format('Pick a valid-until date between %s and %s.', ist_date_text(v_today + 1), ist_date_text(v_today + 120)));
  end if;
  perform require(length(coalesce(p_note, '')) <= 1000, 'Keep the note under 1,000 characters.');
  select array_agg((x #>> '{}')::int order by (x #>> '{}')::int) into v_days
    from settings, jsonb_array_elements(value) x where key = 'followup_days_after_proposal';
  v_days := coalesce(v_days, '{2,5,10,20}'::int[]);
  perform set_reason(format('Proposal %s, version %s marked sent', pr.ref, v.version_no));
  update proposal_versions
     set frozen_at = coalesce(frozen_at, now()), sent_at = now(), sent_by = auth.uid(), sent_on = v_today,
         valid_until = v_valid, followup_days = v_days, approval_id = v_app
   where id = p_version;
  update leads
     set stage = 'proposal_sent', stage_changed_at = case when stage = 'proposal_sent' then stage_changed_at else now() end,
         next_followup = v_today + v_days[1], updated_at = now()
   where id = pr.lead_id;
  perform lead_note(pr.lead_id, format('Proposal %s, version %s marked sent. Valid until %s. Next follow-up %s.%s', pr.ref, v.version_no,
                                       ist_date_text(v_valid), ist_date_text(v_today + v_days[1]),
                                       case when coalesce(trim(p_note), '') <> '' then ' ' || trim(p_note) else '' end));
  perform log_event('PROPOSAL_SENT', null, 'proposal_version', p_version,
                    jsonb_build_object('lead_id', pr.lead_id, 'proposal_id', pr.id, 'version_no', v.version_no, 'sent_on', v_today,
                                       'valid_until', v_valid, 'followup_days', to_jsonb(v_days), 'approval_id', v_app));
  perform proposal_settle_approvals(pr.id, format('%s changed after approval (version %s)', pr.ref, v.version_no));
end $$;

-- The client accepted or declined the latest sent version (Q7). Recorded once; not after it expired (D-7).
create or replace function public.record_proposal_outcome(p_version uuid, p_outcome text, p_reason text, p_detail text, p_note text)
returns void
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; pr proposals; v_later int; ri ref_items; v_text text;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can record outcomes.');
  v := proposal_lock(p_version);
  select * into pr from proposals where id = v.proposal_id;
  perform require(p_outcome in ('accepted', 'declined'), 'Choose accepted or declined.');
  if v.sent_at is null then
    perform refuse('not_sent', 'Only a sent version can be accepted or declined.');
  end if;
  if v.outcome is not null then
    perform refuse('outcome_recorded', format('%s already recorded "%s" for this version at %s. Nothing was changed.',
                                              staff_name(v.outcome_by), v.outcome, ist_time_text(v.outcome_at)));
  end if;
  select max(version_no) into v_later from proposal_versions
   where proposal_id = v.proposal_id and sent_at is not null and version_no > v.version_no;
  if v_later is not null then
    perform refuse('version_not_current', format('Version %s is newer, so this version can''t be changed.', v_later));
  end if;
  if v.valid_until < public.today_ist() then
    perform refuse('proposal_expired', format('This version expired on %s, so it can''t be %s. Make changes to send a new version.',
                                              ist_date_text(v.valid_until), p_outcome));
  end if;
  if p_outcome = 'declined' then
    select * into ri from ref_items where list = 'lost_reason' and code = p_reason and active;
    perform require(found, 'Pick a reason.');
    perform require(not ri.needs_detail or length(trim(coalesce(p_detail, ''))) >= 2, 'Add the detail.');
  end if;
  perform require(length(trim(coalesce(p_note, ''))) between 3 and 1000, 'Add a note of at least 3 characters.');
  perform set_reason(trim(p_note));
  update proposal_versions
     set outcome = p_outcome, outcome_at = now(), outcome_by = auth.uid(),
         outcome_reason = case when p_outcome = 'declined' then p_reason end,
         outcome_detail = case when p_outcome = 'declined' then nullif(trim(coalesce(p_detail, '')), '') end,
         outcome_note = trim(p_note)
   where id = p_version;
  update leads set stage = 'in_discussion', stage_changed_at = now(), updated_at = now()
   where id = pr.lead_id and stage <> 'in_discussion';
  v_text := case when p_outcome = 'accepted'
                 then format('Proposal %s, version %s accepted: %s', pr.ref, v.version_no, trim(p_note))
                 else format('Proposal %s, version %s declined (%s%s): %s', pr.ref, v.version_no, ri.label,
                             case when coalesce(trim(p_detail), '') <> '' then ': ' || trim(p_detail) else '' end, trim(p_note)) end;
  perform lead_note(pr.lead_id, v_text);
  perform log_event(case p_outcome when 'accepted' then 'PROPOSAL_ACCEPTED' else 'PROPOSAL_DECLINED' end, null, 'proposal_version',
                    p_version, jsonb_build_object('lead_id', pr.lead_id, 'proposal_id', pr.id, 'version_no', v.version_no,
                                                  'reason', case when p_outcome = 'declined' then p_reason end));
end $$;

-- Discard what was never sent (Q10): every unsent version after the latest sent one, or the whole proposal if
-- nothing was ever sent. They stay, marked discarded; the latest sent version becomes current again.
create or replace function public.discard_proposal_version(p_version uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; pr proposals; v_sent int; v_why text := nullif(trim(coalesce(p_reason, '')), '');
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can discard proposals.');
  v := proposal_lock(p_version);
  select * into pr from proposals where id = v.proposal_id;
  perform proposal_check_current(v, 'changed');
  if v.sent_at is not null then
    perform refuse('already_sent', format('%s already marked this version sent at %s. Nothing was changed.',
                                          staff_name(v.sent_by), ist_time_text(v.sent_at)));
  end if;
  if proposal_waiting_requester(v) is not null then
    perform refuse('approval_waiting_exists', staff_name(proposal_waiting_requester(v)) || ' already asked for approval of this version.');
  end if;
  perform require(length(coalesce(v_why, '')) <= 1000, 'Keep the reason under 1,000 characters.');
  select max(version_no) into v_sent from proposal_versions where proposal_id = pr.id and sent_at is not null;
  perform set_reason(coalesce(v_why, 'Discarded'));
  update proposal_versions set discarded_at = now(), discarded_by = auth.uid(), discard_reason = v_why
   where proposal_id = pr.id and discarded_at is null and sent_at is null and version_no > coalesce(v_sent, 0);
  perform lead_note(pr.lead_id, case when v_sent is null then format('Proposal %s discarded', pr.ref)
                                     else format('Proposal %s, version %s discarded', pr.ref, v.version_no) end
                                || coalesce(': ' || v_why, ''));
  perform log_event('PROPOSAL_DISCARDED', null, 'proposal_version', p_version,
                    jsonb_build_object('lead_id', pr.lead_id, 'proposal_id', pr.id, 'version_no', v.version_no,
                                       'whole_proposal', v_sent is null));
  perform proposal_settle_approvals(pr.id, case when v_sent is null then format('Proposal %s was discarded', pr.ref)
                                                else format('%s version %s was discarded', pr.ref, v.version_no) end);
end $$;

-- ════════════════════════════════════════════════════════════════════════
-- Row-level security and privileges
-- ════════════════════════════════════════════════════════════════════════
do $$ declare t text; begin
  foreach t in array array['proposals', 'proposal_versions', 'proposal_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists require_aal2 on public.%I', t);
    execute format('create policy require_aal2 on public.%I as restrictive for all to authenticated using ((select public.is_aal2()))', t);
    execute format('drop policy if exists staff_read on public.%I', t);
    execute format('create policy staff_read on public.%I for select to authenticated using ((select public.is_staff()))', t);
  end loop;
end $$;

revoke all on public.proposals, public.proposal_versions, public.proposal_lines, public.proposal_version_overview,
  public.proposal_price_list from anon, authenticated, service_role;
grant select on public.proposals, public.proposal_versions, public.proposal_lines, public.proposal_version_overview,
  public.proposal_price_list to authenticated;
revoke all on sequence public.proposal_ref_seq from anon, authenticated, service_role;

revoke all on function public.proposal_guard(), public.proposal_version_guard(), public.proposal_line_guard(),
  public.proposal_approval_decided(), public.price_basis_word(text), public.proposal_current_no(uuid),
  public.proposal_lock(uuid), public.proposal_check_current(public.proposal_versions, text),
  public.proposal_waiting_requester(public.proposal_versions), public.proposal_applicable_approval(public.proposal_versions),
  public.proposal_commercial_key(uuid), public.proposal_min_text(text, int, text, boolean),
  public.proposal_check_ready(public.proposal_versions), public.proposal_write_draft(uuid, jsonb, boolean),
  public.proposal_settle_approvals(uuid, text)
  from public, anon, authenticated, service_role;
-- price_basis_word is read by proposal_price_list, so its readers need it (immutable, no data)
grant execute on function public.price_basis_word(text) to authenticated;
do $$ declare f text; begin
  foreach f in array array[
    'public.create_proposal(uuid, jsonb)', 'public.save_proposal_draft(uuid, jsonb, timestamptz)',
    'public.start_proposal_version(uuid)', 'public.request_proposal_approval(uuid, text)',
    'public.mark_proposal_sent(uuid, date, text)', 'public.record_proposal_outcome(uuid, text, text, text, text)',
    'public.discard_proposal_version(uuid, text)'] loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
```

**Notes the builder must not "improve":**
- No foreign key from `proposal_versions` to `approval_requests` (T6).
- Views are `drop view if exists` then `create view`, and their grants follow in the same migration (T9). Don't build another view on them.
- Don't re-create any 04 function here (T8), and don't add the period rule to `check_approval_terms` (T3).
- `refuse()` only for refusals with a code in "API / interfaces"; every other check stays `require()`.
- The texts are the designer's (ux.md §12). A wording change after a hosted push needs a new migration, so settle wording at the spec gate.
- `proposal_write_draft`'s deposit expression is the D-1 answer (T12). If Sankar picks the tariff price, change `v_price` to `t.price_paise` in that one `case`, re-run the proof, and update the sha256 here.

**Proof (architect, 2026-12-11; commands for the record).** On a scratch copy of `supabase/` and `tests/` in the session scratchpad, with FR-1 added as `20261211000010`:
```bash
docker run -d --rm --name pb-05arch -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:5435:5432 postgres:16   # 16.16
export PGHOST=127.0.0.1 PGPORT=5435
./tests/reset.sh                                   # shim + every migration in order + seed: "db ready"
for pass in 2 3; do for f in supabase/migrations/*.sql; do psql -U postgres -d cctest -v ON_ERROR_STOP=1 -q -f $f; done; done   # no error
./tests/run.sh                                     # exit 3: only rls.sql "exactly the 40 policies" (extra: the 6 proposal policies)
# same, with that check updated 40 -> 46 on the scratch copy only: exit 0, 569 ok, race script green,
# "parity manifest ran: 1041 lines …", "every migration ran a second time without error"
docker stop pb-05arch
```
- **What the first draft got wrong:**
  - foreign keys from `proposal_versions` to `approval_requests` made 04's AC-11 truncate check fail (T6);
  - `requested_months` came out as `0.50000000000000000000` (now rounded to one decimal place).
- **Behavioural smoke run** (scratch SQL, made-up data, run as `authenticated` with real claims; not a deliverable). All 58 checks passed:
  - create: two HQ lines (6 seats at ₹3,500 against ₹4,000, one cabin at tariff), so a price exception with both lines; a tariff deposit of ₹47,000 (1 month × ₹3,500 × 6 + 2 months × ₹13,000) and a notice of 2 months; ₹34,000 a month + ₹6,120 GST;
  - sending is refused before approval (`approval_needed`); a short reason is refused; asking freezes it (`version_not_draft` on save); the version is `waiting`;
  - Super B approves: `PROPOSAL_APPROVED` once; `approved` and sendable;
  - sent with the default date: valid for 30 days, plan `{2,5,10,20}`, lead at `proposal_sent`, next follow-up today + 2; `PROPOSAL_SENT` carries the plan; 121 days is refused; `set_lead_stage(…, 'proposal_sent')` is still refused;
  - version 2 with a note-only change carries the approval and is sent under the same request; version 1 shows `replaced`;
  - version 3 with a price change drops the carry, and the used approval stays `approved` (not voided); discarding version 3 makes version 2 current again;
  - outcome on version 1 refused (`version_not_current`); version 2 accepted, so the lead is `in_discussion`; a second outcome refused (`outcome_recorded`); a new version after accepted refused (`proposal_accepted`);
  - a deposit-and-notice deviation gives `deposit_change` with both in terms (`tariff_months 1.0`, `requested_months 0.5`); after approval, an identical copy keeps it live; a quantity change voids it ("{ref} changed after approval (version 2)"), with the void note; a stale save gives `draft_changed`; a second draft gives `draft_exists`; discarding the never-sent proposal discards both versions, with the note;
  - guards as the table owner: frozen content, delete, truncate (lines; proposals, plain and `cascade`), frozen lines and proposal updates are all refused;
  - a landlord and an `aal1` session read 0 rows; a landlord can't create; staff read every version; browsers can't call `void_approval` or insert into `proposals`;
  - minimum quantity and minimum term refusals; a short-term service is refused; an at-tariff draft is sendable at once;
  - a new MDP tariff set today (inside a rollback): `send_blocker = tariff_changed` and sending refused; saving again re-prices to the new tariff, which makes the line below tariff;
  - marking the lead won closes a waiting proposal request (status `closed`, blocker `lead_closed`), and a new version is then refused with `lead_closed`;
  - the M3 query is true.
- **Lock order (two sessions):** with the lead held `for no key update` (what a won or lost update takes), `mark_proposal_sent` waits and hits a 1.5 s `lock_timeout`; after the hold ends it succeeds (lead at `proposal_sent`, follow-up today + 2).
- **Migrations again with proposal data present:** every migration ran twice more with no error.
- **Speed** (2,000 extra leads, 4,000 versions, 8,000 lines, `analyze`, as staff at `aal2`): one lead's versions from `proposal_version_overview` in 3–6 ms; the whole view, filtered to `is_current`, in 50 ms.
- **Rollback.** Before any hosted push, delete the file. After a hosted push the file is never edited. A new migration (architect-specified, Sankar's OK) then drops the trigger `approval_requests_proposal_approved` and the index `approval_requests_proposal_target_idx`, the two views, the 22 new functions, the three tables and `proposal_ref_seq`. Leads already moved to "Proposal sent" stay there (a stage, not a column). Proposal data is lost, which is acceptable only on dev and staging. 04's objects are untouched either way.

### FR-2 Web data layer (builder)
- **New `web/src/staff/proposals/data.ts`:**
  - Types: `ProposalVersionRow` (every `proposal_version_overview` column; `status` the 13-value union, `send_blocker` the 10-value union or null, `approval_type` 04's three commercial types or null, `approval_terms: ApprovalTerms` from `approvals/effect.ts`); `ProposalLineRow` (every `proposal_lines` column); `PriceListRow` (every `proposal_price_list` column).
  - Reads (query keys under `["proposals", …]`):
    - `useLeadProposals(leadId)`: every version of the lead's proposals, ordered by proposal `created_at`, then `version_no`. The card picks each proposal's `is_current` row and its `latest_sent_version_no` row (selection, not status maths).
    - `useProposal(proposalId)`: its versions; `useProposalLines(versionId)`: its lines by `position`; `usePriceList()`: `proposal_price_list` by `location_sort`, `service_sort`.
    - `useProposalRefs(proposalIds)`: `proposals?id=in.(…)&select=id,ref` for the 04 approval cards and Home rows (T9; `approval_overview` keeps its columns).
    - Location details for copy and print (address, amenities, map and photo links) from `locations`, and the tariff's capacity note and `effective_from` from `tariffs` by `tariff_id`. Settings (`proposal_validity_days`, `followup_days_after_proposal`, `proposal_terms`) from `settings` (staff can read them).
    - The request on a version: `approval_overview` by `request_id`. A waiting proposal request on a lead (the Won and Lost sheets' line): `approval_overview` with `lead_id`, `target_type = proposal_version`, `status = waiting`.
  - Mutations through `useAction`, refreshing `["proposals", "approvals", "leads", "lead_activities"]`: `create_proposal { p_lead, p }`, `save_proposal_draft { p_version, p, p_seen_at }` (`p_seen_at` is the `updated_at` the editor loaded, sent back unchanged as the ISO string PostgREST returned), `start_proposal_version { p_proposal }`, `request_proposal_approval { p_version, p_reason }`, `mark_proposal_sent { p_version, p_valid_until, p_note }`, `record_proposal_outcome { p_version, p_outcome, p_reason, p_detail, p_note }`, `discard_proposal_version { p_version, p_reason }`. Withdraw stays 04's `withdraw_approval`.
  - The editor sends each line's `tariff_id` from `usePriceList` (T11), and `price_paise: null` for "at tariff".
- **No client-side status maths.** `status`, `send_blocker`, `needs_approval`, `is_current`, `approval_type`, the totals and `first_followup_on` come from the view. Exceptions: the valid-until picker's range (tomorrow to today + 120, mirroring `date_out_of_range`), the plan dates shown before sending (today + each setting day, mirroring T10), and the builder's live preview of totals and deviations before saving. Each is shown as a preview and confirmed by the server on save.
- **Approvals (04 screens):** cards for `proposal_version` targets show "Proposal {ref}, version {n}" from `useProposalRefs`, linking to the version. `WithdrawSheet` picks the designer's N7 text by type. `TYPE_LABEL` and the "Voided" badge already exist.
- **Routes:** in `web/src/main.tsx`, the designer's routes (ux.md §1). The printable page is inside the signed-in staff app (it needs `aal2` reads).

### FR-3 Commercial-effect text (builder; `web/src/staff/approvals/effect.ts`)
One change: when there are 2 or more lines and `Σ (tariff_paise − requested_paise) × quantity = 0`, `overall` is `"Overall: same as tariff"`. Otherwise the 04 behaviour is unchanged.

### FR-4 Copy text and printable page (builder; pure function, unit-tested)
`web/src/staff/proposals/text.ts` exports one pure function (designer ux.md §10 names it `proposalText`). It builds the client text from the version row, its lines, the lead's contact name and company, each location's details, the preparer's name, `terms_text` and the valid-until date, following the designer's template exactly. The fixed space line is a constant in the web code, never a setting and never editable. The printable page renders the same content. Money comes from the view and lines (paise), so the text and the database agree to the paisa. No internal fact appears: no tariff price, no approval, no reason. No email is sent (06).

### FR-5 Owner and orchestrator steps
- Merge `docs/04-closeout` (roadmap: schema lock to 05) to `main` with Sankar's OK before 05's PR, so the lock is on record where the build runs.
- After 05's merge, apply the migration to dev with `supabase db push --remote` (the standing dev pre-approval). Until then, nightly parity reports dev one migration behind.
- Apply "Proposed architecture changes" on `main` after the merge, with Sankar's OK.

## Non-functional requirements
- **Performance (NFR-02):**
  - `lead_overview`, the leads list and Home are untouched.
  - The lead page adds one read of `proposal_version_overview` by `lead_id` (3–6 ms measured at 4,000 versions). The queue adds one `proposals` read by id.
  - `proposal_version_overview` calls `tariff_on` once per line of each **unsent** version only.
  - The new partial index `approval_requests_proposal_target_idx` serves the view's per-version request read and 06's lookups.
- **Security:**
  - Writes only through the seven `security definer` actions, each starting with `require(is_staff())`, and each locking the lead first (T5).
  - Restrictive `aal2` and `staff_read` on all three tables (`(select …)` form). `authenticated` has `SELECT` only. No `anon` or `service_role` access (T7).
  - Internal functions aren't executable by any API role (AC-12). `void_approval` is reached only through `proposal_settle_approvals` (N8).
  - Landlords read no proposal, line, price list or request. No fresh authenticator code is needed for any 05 action: none decides anything commercial (the approval does).
- **Integrity:**
  - Guards freeze content after the first ask or send, and each lifecycle group is written once. No delete or truncate (AC-11).
  - Every lifecycle write carries `pb.reason`: the ask reason, "Proposal {ref}, version {n} marked sent", the outcome note, the discard reason (or "Discarded") and the void reason.
  - One lock order (T5). Unique `(proposal_id, version_no)` and `(version_id, service_code, location_id)` are the backstops.
- **Dates and money:** India dates (`today_ist()`); timestamps in UTC; money in paise (`bigint`); GST per line, `round(price × quantity × GST% / 100)`; totals are sums of line values.
- **Privacy:** lines carry service and location names and amounts only. Refusal texts quote staff names, refs, service and location names and dates, never a lead's contact details (architecture.md, refusal-text rule). Fixtures are made up. No email in 05.
- **Accessibility and phone:** ux.md §11 (AC-U1 to AC-U13). Technically, each screen is one read of the view plus its lines; nothing is fetched per row.

## Data model changes
Needs the schema lock (held by 05). One migration, FR-1:
- **`proposals`:** id, `ref` (PR-NNNNN from `proposal_ref_seq`), `lead_id`, `created_by`, `created_at`. Nothing mutable.
- **`proposal_versions`:**
  - identity: `proposal_id`, `version_no`, `created_by`, `created_at`;
  - content (frozen once `frozen_at` is set): `deposit_paise`, `notice_months`, `term_months`, `availability_note`, `terms_text`, `tariff_deposit_paise`, `tariff_notice_months`, `min_term_months`, `approval_type`, `approval_terms`, `carried_approval_id`, `updated_by`, `updated_at`;
  - lifecycle (each group written once): `frozen_at`; sent (`sent_at`, `sent_by`, `sent_on`, `valid_until`, `followup_days int[]`, `approval_id`); outcome (`outcome`, `outcome_at`, `outcome_by`, `outcome_reason`, `outcome_detail`, `outcome_note`); discard (`discarded_at`, `discarded_by`, `discard_reason`);
  - 5 named checks: amounts, approval shape, sent shape, outcome shape, discard shape. Unique `(proposal_id, version_no)`.
- **`proposal_lines`:** `version_id`, `position` (1–20), `service_code`, `location_id`, `tariff_id`, `service_name`, `location_name`, `per`, `period` (`'month'` only), `quantity`, `tariff_paise`, `price_paise`, `gst_percent`, `deposit_months`, `tariff_deposit_paise`, `notice_months`, `min_commitment_months`, `min_quantity`. Generated (stored): `monthly_paise`, `tariff_monthly_paise`, `gst_paise`. Unique `(version_id, position)` and `(version_id, service_code, location_id)`.
- **Triggers:** guard, no-truncate and audit on each of the three tables. On `approval_requests`: `approval_requests_proposal_approved` (after update of decision; approved proposal requests only).
- **Indexes:** `proposals (lead_id, created_at desc)`; `proposal_versions (approval_id)` and `(sent_on)`, both partial; `approval_requests (target_id, target_version, requested_at desc) where target_type = 'proposal_version'`.
- **Views** (security invoker, dropped and re-made: T9): `proposal_version_overview` (the version, names, totals, lead facts, `current_version_no`, `is_current`, `latest_sent_version_no`, `later_sent_version_no`, `request_id`, `request_decision`, `applicable_approval_id`, `needs_approval`, `status`, `send_blocker`, `first_followup_on`) and `proposal_price_list`.
- **RLS:** `require_aal2` (restrictive) and `staff_read` on each table: 6 new policies (40 → 46).
- **Functions:**
  - for `authenticated`: the seven actions in "API / interfaces", plus `price_basis_word(text)` (immutable; the price list reads it);
  - internal (no API role): `proposal_guard`, `proposal_version_guard`, `proposal_line_guard`, `proposal_approval_decided`, `proposal_current_no`, `proposal_lock`, `proposal_check_current`, `proposal_waiting_requester`, `proposal_applicable_approval`, `proposal_commercial_key`, `proposal_min_text`, `proposal_check_ready`, `proposal_write_draft`, `proposal_settle_approvals`.
- **`business_events`:** `PROPOSAL_CREATED` (`record_type 'proposal'`; `{lead_id, ref}`); `PROPOSAL_APPROVED`, `PROPOSAL_SENT`, `PROPOSAL_ACCEPTED`, `PROPOSAL_DECLINED` and `PROPOSAL_DISCARDED` (`record_type 'proposal_version'`, `record_id` = the version; data as in AC-5, AC-6, AC-9 and AC-10). 04's `APPROVAL_*` events are unchanged.
- **Lead-history notes** (`kind 'update'`, by the acting user): ask, marked sent, accepted, declined, discarded and voided, in the designer's §12 wording (FR-1). 04's decide, withdraw and close notes are unchanged (T8).
- **`leads`:** no column change. 05's functions set `stage` (`proposal_sent`, `in_discussion`), `stage_changed_at`, `next_followup` and `updated_at` directly; `set_lead_stage` is unchanged.
- **No new settings keys.** Uses `proposal_validity_days`, `followup_days_after_proposal` and `proposal_terms`.

## Existing code affected
| File | Change | Owner | Coverage today |
|---|---|---|---|
| `supabase/migrations/20261211000010_proposals.sql` | new (FR-1) | builder | new DB checks (tester) |
| `approval_requests` (migration 9) | one new trigger and one partial index; no column, constraint or function change | builder | `tests/approvals.sql` and the race script pass **unedited** (proved) |
| `tests/rls.sql` §1 "exactly the 40 policies" | **equally strict update to 46**: add the three tables with `'s'` | tester (technical pre-approval) | itself; proved to be the only failing check |
| `tests/db-junit.mjs` `MIN_CHECKS` (569), `tests/tools/db-junit.test.mjs` | raise to the new real count; `short.txt` = floor − 1 | tester | itself |
| new `tests/proposals.sql` (name is the tester's), `tests/run.sh` | DB checks for AC-1 to AC-14, AC-17, AC-19, AC-20; runs after `approvals.sql` | tester | — |
| `tests/grants.sql`, `tests/parity/manifest.sql`, `web/e2e/helpers/parity.ts` | no change (T7; the reference is built from the migrations) | — | proved green |
| `web/e2e/fixtures/run-scope.teardown.ts` | no change unless the tester adds proposals (needs a grant; see open points) | tester | — |
| `web/src/staff/approvals/effect.ts` | zero-net Overall (FR-3) | builder | `effect.test.ts` unedited plus one new case |
| `web/src/staff/approvals/{ApprovalsPage.tsx, WithdrawSheet.tsx, data.ts}` | proposal line on cards, N7 withdraw text, decision sheet copy (designer §9) | builder | `ApprovalsPage.test.tsx`; designer D-6(b) edits one existing assertion and needs Sankar's OK |
| `web/src/staff/leads/LeadDetail.tsx` | Proposals card; remove "(coming next)" copy; Won and Lost sheet line for a waiting proposal request | builder | e2e `leads.spec.ts`, `landlord.spec.ts` |
| `web/src/staff/pages/Home.tsx` | "My requests" proposal rows; "Coming in the next releases" (designer D-6(a)) | builder | e2e Home; D-6(a) edits an existing assertion |
| `web/src/staff/proposals/*` (new) | data, builder, proposal page, sheets, text, print | builder | new unit tests |
| `web/src/main.tsx` | routes | builder | e2e |
| `set_lead_stage`, `close_lead_lost`, `mark_lead_won`, `reopen_lead`, `lead_overview`, every 04 function, `tariff_on`, `set_setting`, `seed.sql`, `config.toml`, the `admin` function, CI, hooks | no change | — | existing |

## Backward compatibility & data migration
- **Data:** none to move. No lead changes until a proposal is sent.
- **`lead_overview`, `approval_overview`, `lead_extension_state`:** no column change. 04's screens read exactly what they read today, plus one `proposals` read for refs.
- **04 behaviour:** unchanged. Every 04 DB check passes unedited with FR-1 applied (proved). Extension requests never touch the new trigger (`target_type = 'lead'`).
- **Hosted:** dev after merge (FR-5). No `service_role` change. Staging and prod get it with their first push.
- **No feature flag.** Until the web ships, the functions exist with nothing calling them.

## API / interfaces
- **RPC (browser, `authenticated`):**
  - `create_proposal(p_lead uuid, p jsonb) → uuid` (the proposal id)
  - `save_proposal_draft(p_version uuid, p jsonb, p_seen_at timestamptz) → void`
  - `start_proposal_version(p_proposal uuid) → uuid` (the new version's id)
  - `request_proposal_approval(p_version uuid, p_reason text) → uuid` (the request id)
  - `mark_proposal_sent(p_version uuid, p_valid_until date, p_note text) → void` (`p_valid_until` null = today + `proposal_validity_days`)
  - `record_proposal_outcome(p_version uuid, p_outcome 'accepted'|'declined', p_reason text, p_detail text, p_note text) → void` (`p_reason` is a `lost_reason` code, declined only)
  - `discard_proposal_version(p_version uuid, p_reason text) → void` (reason optional)
  - and 04's `withdraw_approval` and `decide_approval`, unchanged.
- **The draft JSON `p`:**
  ```json
  {"lines": [{"service_code": "dedicated_workstation", "location_id": "<uuid>", "quantity": 6,
              "price_paise": 350000, "tariff_id": "<uuid, optional>"}],
   "deposit_paise": null, "notice_months": null, "term_months": 12, "availability_note": "6 seats free from 1 February"}
  ```
  1–20 lines. `price_paise`, `deposit_paise` and `notice_months` null (or absent) mean the tariff's. `term_months` null means none.
- **Refusal codes** (`hint`; the errcode is always `42501`; the message is the designer's text, built in the database):

  | Code | Raised by | Meaning |
  |---|---|---|
  | `lead_closed` | every action | the lead is won or lost |
  | `version_not_current` | save, ask, send, outcome, discard | a newer version exists (outcome: a newer *sent* version) |
  | `proposal_discarded` | save, ask, send, discard, start | the version or proposal was discarded |
  | `version_not_draft` | save | already asked for or sent |
  | `draft_changed` | save | someone saved after the editor loaded |
  | `draft_exists` | start | the current version is still a draft |
  | `proposal_accepted` | start | the latest sent version was accepted (D-5) |
  | `approval_waiting_exists` | ask, send, discard, start | a request for this version is waiting |
  | `approval_not_needed` | ask | at tariff |
  | `already_approved` | ask | a usable approval exists (own or carried) |
  | `approval_needed` | send | no usable approval |
  | `already_sent` | ask, send, discard | sent already |
  | `not_sent` | outcome | not sent yet |
  | `outcome_recorded` | outcome | recorded already |
  | `proposal_expired` | outcome | past its valid-until date (D-7) |
  | `date_out_of_range` | send | valid-until outside tomorrow to today + 120 (04's code) |
  | `tariff_changed` | save, ask, send | a line's tariff version isn't today's |
  | `line_not_offered` | save, ask, send, start | a line's service, location or monthly tariff is gone |
  | `below_min_quantity` | save, ask, send | under the tariff's minimum quantity |
  | `below_min_term` | save, ask, send | under the longest minimum commitment |

  Everything else has no hint and shows as an ordinary `ErrorNote`.
- **Read:** `proposal_version_overview`, `proposal_lines`, `proposal_price_list`, `proposals`; and `approval_overview`, `locations`, `tariffs`, `settings`, `ref_items` as today.
- **04 interface, as used:** one request per version through `insert_approval_request`; `approved_request_for` as the own-approval check (inside `proposal_applicable_approval`); `proposal_versions.approval_id` set at sending; `void_approval` only from `proposal_settle_approvals` (N8); lead-first lock order (T8 of 04, T5 here); `PROPOSAL_APPROVED` by an `after update of decision` trigger. Two deliberate differences from 04's note: `approval_id` has no FK (T6), and an approval may be carried to a version with identical commercial terms (T2).
- **06 interface:**
  - `PROPOSAL_SENT` (`{lead_id, proposal_id, version_no, sent_on, valid_until, followup_days, approval_id}`) and `PROPOSAL_APPROVED` drive the emails and the plan.
  - `proposal_version_overview` rows with `status = 'sent'` are the versions whose plan runs: `sent_on + followup_days[i]`. A plan stops when the version is replaced, gets an outcome, expires or its lead closes.
  - 06 adds any role grants it needs, explicitly.

## UX flows & screens
See ux.md (designer). The orchestrator merges it here.

### Reconciliation with ux.md (architect, for the orchestrator)
1. **Status values (§0.1).** The server's values are the designer's eleven, with `replaced` as named there, plus two the table lacks: `closed` (the request closed without a decision because the lead was won or lost) and `voided` (the version's own approval was cancelled, which can happen only after a later version was discarded or changed). **The designer should add words for both**, e.g. "Request closed" and "Approval cancelled".
2. **04's notes for decide, withdraw and won/lost close are kept** (T8). The designer's §12 wording for these three ("Proposal {ref}, version {n} approved by …" etc.) would mean re-creating three 04 functions in 05's migration, including `decide_approval`'s Stage 5 lock code. 04's notes already name the type ("Price exception approved by Sankar: …"). **Conflict for Sankar only if he wants the proposal ref in those three notes** (then about half a day more, plus re-proving 04's race checks).
3. **Refusal codes:** the designer's suggested names are used, except `not_latest_version` → `version_not_current` and `valid_until_out_of_range` → 04's `date_out_of_range`. Added: `proposal_discarded`, `already_approved`, `not_sent`, `proposal_accepted`. The designer's `lead_closed` text ("…so the proposal can't be sent. Reopen the lead first.") is used for every action.
4. **§13 needs, all met:** item 1 (`proposal_version_overview`; request details from `approval_overview` by `request_id`; the per-lead waiting flag from `approval_overview`); item 2 (lines, plus `locations` and `tariffs` reads); item 3 (`proposal_price_list`); item 4 (`draft_exists`, and copying re-prices as §7.5 says); item 5 (`p_seen_at` → `draft_changed`); item 6 (server re-prices on save; `tariff_changed` when the editor's `tariff_id` is stale); item 7 (T10); item 9 (`useProposalRefs`); item 11 (T12); items 12 and 13 (T2); items 14 and 15 (existing reads).
5. **Discard (§7.4)** discards every unsent version after the latest sent one, so "Version {m} stays as the one the client has" is always true (AC-10).
6. **D-5 and D-7 are built as the designer recommends** (`proposal_accepted`; no outcome after expiry). If Sankar picks either alternative, it is one refusal removed from FR-1 before the build.

## Test strategy
(Tester.)

### Open points for the tester
- Run scope (T7): proposals created by e2e aren't in `SCOPED_TABLES`. Every ask, send, outcome and discard writes a lead note, which is in scope; a draft created and abandoned on the wrong lead would not be caught. If you want proposals in scope, ask for `grant select on public.proposals to service_role` in FR-1 (with the `grants.sql` 15 → 16 update) before the build.
- A DB check that every non-null `approval_id` and `carried_approval_id` exists in `approval_requests` (T6).
- `tests/approvals.sql` §14's internal-function check covers 04's functions only; add 05's 14 (AC-12).
- Settings tests leave `followup_days_after_proposal` at `[3, 10, 21]` and `proposal_validity_days` at 45 in the shared database. Proposal checks should read the settings, or set their own inside a rollback.
- The race script's pattern can show T5 (a proposal send waiting on a won or lost close, and the other way round).

## Proposed architecture changes
No rule changes. The orchestrator applies these on `main` after the merge, with Sankar's OK:
1. **Core entities:** "`proposals` (PR- ref, one lead) → `proposal_versions` (frozen once asked for approval or sent; sent, outcome and discard each written once; read through `proposal_version_overview`) → `proposal_lines` (monthly only; tariff version recorded); approvals through `approval_requests` (one per version, carried while nothing commercial changes, voided when unusable)".
2. **Decision log:** "2026-12-11 | Proposals: three guarded tables; content frozen at the first ask or send; status and send blockers derived in a view; deviations and 04 terms stored by the database at each save; an approval carried to a version with identical commercial terms, and voided once it can no longer be used and was never used to send; the period rule in 05's tables, not in 04's terms check; no FK into `approval_requests`; views dropped and re-made | Matches PRD §4.3 (a change cancels an approval) and intent Q5/Q9 (validity and note changes need no approval); keeps every 04 check unedited; one lock order | 05".
3. **Known debt, `lead_overview` row: generalise the rule.** "No migration may change the column list of a view that an earlier migration made with `create or replace` (the earlier migration's re-run fails). From 05 on, a feature's own views are `drop view if exists` + `create view` in its migration, with their grants after, and no view may be built on another feature's view."
4. **Known debt, "Version guard and audit triggers" row:** add the proposal guards (proposals frozen; version content frozen at the first ask or send; lifecycle groups written once; lines of frozen or discarded versions fixed; no delete or truncate).
5. **Known debt, new low row:** "No foreign key into `approval_requests`: 04's DB check expects its guard to refuse a truncate, and an FK makes Postgres refuse first. References to requests are plain `uuid`s written only by definer functions, with a DB check that each exists."
6. **Known debt, new low row:** "Draft saves replace a version's lines, so each save adds one audit row per old and new line. Revisit if `audit_events` grows fast (check at the R1a review)."

## Risks & areas of concern
- **[Likely] Size.** About 3 weeks as one feature (see the size check). Recommended split below.
- **[Certain] Copy lives in the migration.** The designer's notes and refusal texts are built in FR-1. A wording change after a hosted push needs a new migration that re-creates the function. Settle the wording at this gate. The hint codes keep the screens independent of wording.
- **[Likely] The carry-and-void rules are the subtlest part.** They are covered by the smoke run and need full DB checks: note-only carry, any commercial change voiding an unused approval, a used approval never voided, a discard returning to a voided version.
- **[Certain] Location details aren't snapshotted.** Prices, tariff versions, terms text, availability note, deposit, notice and term are frozen with the version. The location's address, amenities and links are read live, so an old version's printable page shows today's address. Acceptable for R1a (addresses rarely change); snapshot them in 1c with agreements if needed.
- **[Likely] A copied version needs every line to be priced today.** If a service stops being offered at a location, "Make changes" is refused with `line_not_offered`, and staff start a new proposal. This is rare.
- **[Certain] Outcomes can't be undone.** A wrong "accepted" stays; D-5 then blocks new versions of that proposal, so staff start a new proposal. This is consistent with append-only history.
- **[Likely] Draft lines churn the audit log** (proposed change 6).
- **[Uncertain] PRD text not read directly** (source note). If §6.3 or the ProposalVersion row differs from the intent's quotes, the orchestrator flags it before the gate.
- **Timeline ties:** a send note and a void note in one transaction share `now()`, so their order is arbitrary. This is cosmetic, as in 04.
- **Dev parity** is one migration behind until the FR-5 push. That is expected.

## Out of scope
- Proposal emails, the follow-up actions and expiry reminders (06). Branded PDFs (Phase 2).
- Short-term services in proposals; live availability; any reservation (Q5: space is reserved only once the deposit is received, from R1c).
- Approval types for minimum quantity or term (Q4); per-proposal terms text (Q9); approving with changes.
- Changing 04's functions, notes, `approval_overview` or `check_approval_terms` (T3, T8).
- `service_role` grants (T7), new settings keys, and `leads` or `lead_overview` columns.
- Capping `add_working_days` (architecture.md debt; 05 doesn't touch working days, so it is still due by 06).

## Questions for Sankar (functional only)
The designer's D-1 to D-7 (ux.md §14) cover the functional choices FR-1 depends on. FR-1 is built on the designer's recommendation for each:
- **D-1 (deposit basis):** months × the **offered** rent. One expression changes if you pick the tariff rent (T12). Also confirm that a **fixed** deposit (the registration desk's ₹18,000) is per unit, so 2 desks need ₹36,000.
- **D-2 (carry-over):** carried when prices, deposit, notice and term are unchanged. Intent Q5 and Q9 already imply this.
- **D-4 (frozen after reject or withdraw):** frozen; the owner asks again or makes changes.
- **D-5 (no changes after accepted):** refused (`proposal_accepted`).
- **D-7 (no outcome after expiry):** both outcomes refused.

Two more from the architect, each with a recommendation:
- **A-1. Notice across lines.** One notice per proposal, defaulting to the **longest** tariff notice among its lines. A shorter notice needs approval, and a longer one doesn't. **Recommend: confirm.** Alternative: a notice per line (05 grows).
- **A-2. 04's three history notes for proposal requests** (approved, rejected, withdrawn, closed) stay as 04 writes them, for example "Price exception approved by Sankar: fine for six seats", without the proposal ref. **Recommend: keep them** (T8). Alternative: add the ref, about half a day more plus re-proving 04's checks.

## Size check (against about 2 weeks)
| Work | Estimate |
|---|---|
| FR-1 (copy and verify), DB checks for AC-1 to AC-14 (tester, about 120 checks), count and policy updates | 2.5–3 days |
| Data layer, routes, types | 1 day |
| Builder page (lines from the price list, deposit, notice, term, note, live preview, C4 preview, states) | 2.5 days |
| Proposal page, status panel, send panel with copy text (FR-4 text function and tests) | 2 days |
| Sheets: ask, mark sent, make changes, withdraw (N7) | 1 day |
| Outcome sheets (accepted, declined), discard | 1 day |
| Printable page | 0.5–1 day |
| Lead Proposals card, approvals card line, `effect.ts` zero-net, Home rows | 1 day |
| e2e (AC-18, desktop and phone; landlord refusal) | 1.5 days |
| Review and fixes | 1.5 days |
| **Total** | **about 14–16 working days (3 weeks)** |

**Recommendation: split, as the intent's fallback names it, with the whole migration in 05a.**
- **05a (about 2 weeks):** FR-1 and all its DB checks (including outcomes and discard, so 05b adds no migration and needs no schema lock); builder, ask, withdraw text, mark sent, copy text, make changes, the lead's Proposals card, the approvals card line, zero-net and the AC-18 e2e. 05a alone meets R1a's "no below-tariff proposal goes out without approval" and M3.
- **05b (about 4–5 days, no migration):** accepted and declined sheets, discard, printable page, Home "My requests" proposal rows, D-6 copy changes.
