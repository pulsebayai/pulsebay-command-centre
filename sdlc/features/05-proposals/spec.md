# Spec: Proposals (05)
Intent: ./intent.md (approved 2026-12-11) · Status: approved (Stage 2 gate, Sankar, 2026-12-21; every recommendation taken; split into 05a and 05b) · Authors: sdlc-architect (technical sections), sdlc-designer (UX flows & screens, in ./ux.md) · Date: 2026-12-11 · Updated: 2026-12-21

> **Who owns what.** The architect owns the design decisions, the functional ACs, FR-1 to FR-5 and the technical sections. The designer owns "UX flows & screens" (./ux.md), every piece of copy (including the database messages and lead-history notes in FR-1, which use the designer's ux.md §12 wording except where "Reconciliation with ux.md" says otherwise) and the UX ACs. "Test strategy" is the tester's.
> **Locks.** 05 holds the schema lock ("proposal tables and approval link", claimed 2026-12-11; on `main` in roadmap.md since PR #17, `39ead32`) for **exactly one migration**, FR-1, built in 05a. 05b adds no migration; the lock is released after 05a's first green dev proof from `main` (plan.md 9a, 9b). There is no architecture lock (00c holds it), so `architecture.md` changes are listed under "Proposed architecture changes".
> **FR-1 is proven** (re-proved three times on 2026-12-21: after the tester's gaps A1 and A2, after the designer's final void wording from ux §12, and after the null-safe shape checks, with the tester's `tests/proposals.sql` and `tests/proposals-race.sh`; see FR-1 "Proof"). It was first run on Postgres 16.16 (container `postgres:16`), 2026-12-11, from `tests/shim.sql` plus every migration, with FR-1 last. Every migration was then run twice more with no error (also with proposal data present), and the full existing DB suite passed with one equally strict test change (the policy set, 40 → 46): **569 ok**, race script included, ending "every migration ran a second time without error". A behavioural smoke run (58 checks, made-up data, two-session lock check included) passed. Details under FR-1 "Proof".
> **Amended 2026-12-23 (architect, Stage 5 finding I1; not yet on any hosted project).** D-5 is now enforced on save, ask and send as well as start (T13), `proposal_line_guard` pins `search_path` (N2), and the approval reason is passed trimmed (N4). New sha256 `483738c1…4a74db4`; re-proved (FR-1 "Re-proof 4"). See "FR-1 amendment I1".
> **Source note.** The PRD v1.2 (Claude Docs) wasn't reachable from this session; §4.3, §6.3 and the ProposalVersion row were taken from the intent's quotes. The orchestrator should check them before the gate, as for 04.

## Design decisions (architect; technical, under Sankar's standing pre-approval)
- **T1. Three tables, frozen by guard triggers.** `proposals` (PR- ref, one lead, nothing mutable), `proposal_versions` (numbered; content plus write-once lifecycle groups) and `proposal_lines` (priced lines with the tariff version and a snapshot of its terms).
  - A version is a **draft** until it is first asked for approval or marked sent; that sets `frozen_at` and its content and lines never change again. Any change after that is a new version (intent; designer D-4: a rejected or withdrawn version stays frozen, and the owner asks again or makes changes).
  - The lifecycle groups (sent, outcome, discard) are each written once. Delete and truncate are refused on all three tables, even for the table owner.
  - The **current version** is the highest that isn't discarded. Only it is edited, asked for, sent or discarded; outcomes go on the latest *sent* version. One open draft per proposal (`draft_exists`).
- **T2. One approval per version (04's interface), carried while nothing commercial changes, voided when it can no longer be used.**
  - A version asks once at a time through `insert_approval_request(type, lead, 'proposal_version', proposal id, version no, null, terms, reason)`, and is sendable under `approved_request_for('proposal_version', proposal id, version no)`.
  - **Carry (intent Q5 and Q9; designer D-2):** a new version starts with `carried_approval_id` set to the previous version's usable approval. Every save compares the version's *commercial key* (each line's service, location, quantity, price and tariff version; deposit; notice; term) with the approved version's. Any difference clears the carry. So a change only to the availability note or the valid-until date needs no new approval; anything else does.
  - **Void (PRD §4.3, N8):** after every write, `proposal_settle_approvals` voids each live approval on the proposal that was never used to send a version and no longer applies to its current version (changed, replaced or discarded). It writes the note "Approval for proposal {ref}, version {n} cancelled: {reason}", with the reasons in AC-8 (ux §12). An approval that *was* used to send a version is never voided: it stays the record of what went out.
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

- **T13. Accepted is final for the whole proposal (D-5, enforced everywhere; Stage 5 finding I1, 2026-12-23).** Once any version of a proposal has the outcome `accepted`, `save_proposal_draft`, `request_proposal_approval` and `mark_proposal_sent` refuse every version of it with `proposal_accepted` ("Version {n} was accepted. Start a new proposal for a changed deal.", {n} the accepted version), as `start_proposal_version` already did. The view's `send_blocker` gives `accepted` for the current unsent version (after `not_current`, before `waiting`).
  - Recording `accepted` is not blocked by a later unsent version, and nothing is discarded or voided automatically. A later unsent version can still be discarded (`discard_proposal_version` is unchanged), which voids its unused approval through `proposal_settle_approvals` as today.
  - Why this option: it is D-5 as Sankar approved it ("accepted is final for that proposal; a changed deal is a new proposal") and adds no step for the user. Refusing the outcome while a later draft exists (option a) would make staff discard first, a new step in 05b's Accepted flow. Discarding later versions on accept (option b) is a hidden side effect, and can't handle a waiting request: 04's `void_approval` only cancels approved requests, and closing a waiting one would need a new 04 path.
  - Only the latest sent version can be accepted, and nothing can be sent after it, so "any version accepted" and "the latest sent version accepted" (start's existing test) are the same condition; start is not re-written.
  - Known residue (accepted, no change): a request for a later version that was already waiting when the outcome was recorded stays in 04's queue and can still be decided; the version can't be sent either way. Staff withdraw it (04) or, once decided, discard the version. 05b's screens say so (see "FR-1 amendment I1", UX).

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
- a service and location twice; a short-term or unknown service; a quantity outside 1–2,000 or not whole; a price below 1 paisa or not whole; a deposit below 0; a notice outside 0–24 or not in halves; a term outside 1–120; an availability note over 500 characters after trimming (ux §4.4; "Keep the availability note under 500 characters.");
- the version is not current (`version_not_current`) or was discarded (`proposal_discarded`); a version of the proposal was accepted (`proposal_accepted`, T13); the lead is won or lost (`lead_closed`); the caller is a landlord, disabled, `aal1` or has no account (no hint).

**AC-3 What needs approval.** After each save, `approval_type` and `approval_terms` are:
- `price_exception` with every line in `lines` when any line is below its tariff (also when the deposit or notice differ, which are added to the same terms);
- else `deposit_change` when the deposit differs from the tariff deposit (T12), with `tariff_months` and `requested_months` only as T12 says;
- else `notice_change` when the notice is shorter than the longest tariff notice;
- else null (`needs_approval` false). A longer notice or a price above tariff needs no approval.
- `check_approval_terms` accepts every terms object built this way.

**AC-4 Ask for approval.** `request_proposal_approval(version, reason)` on the current, unsent version, with a reason of 10 characters or more:
- freezes the version (`frozen_at`), and one `approval_requests` row is `waiting`, with the version's type and terms, `target_type 'proposal_version'`, `target_id` = the proposal, `target_version` = its number, and the lead;
- writes "Proposal {ref}, version {n}: asked {deciders} for approval: {reason}"; 04 logs `APPROVAL_REQUESTED`, and the audit row carries the reason;
- is refused with `proposal_accepted` (T13; checked after currency, before the rest), `approval_not_needed` (at tariff), `approval_waiting_exists`, `already_approved` (a usable approval exists, own or carried), `already_sent`, `tariff_changed`, `line_not_offered`, `below_min_quantity`, `below_min_term`, `version_not_current`, `proposal_discarded`, `lead_closed`, or with "Add a reason of at least 10 characters to send." (no hint).

**AC-5 Decisions come from 04.** A super admin approves or rejects in 04's queue, unchanged (fresh code, not their own request, first decision wins). Then:
- approved: `PROPOSAL_APPROVED` is logged once, with `{lead_id, proposal_id, version_no, approval_id}` and `record_id` = the version; the version's status is `approved` and it can be sent;
- rejected, withdrawn (04's `withdraw_approval`), or closed because the lead was won or lost: the version stays frozen, with status `rejected`, `withdrawn` or `closed`. The owner may ask again for the same version, with no limit, or start a new version.

**AC-6 Mark as sent.** `mark_proposal_sent(version, valid_until, note)` on the current version:
- needs no approval at tariff; needs a usable approval otherwise (`approval_needed`, "This version needs an approval before it can be sent. {deciders} haven't approved it, or the approval was cancelled.");
- `valid_until` defaults to today + `proposal_validity_days`; outside tomorrow to today + 120 it is refused with `date_out_of_range`;
- stores `sent_at`, `sent_by`, `sent_on`, `valid_until`, `followup_days` (the setting at that moment, e.g. `{2,5,10,20}`) and `approval_id` (the approval used, else null), and freezes the version;
- moves the lead to `proposal_sent` from any open stage (`stage_changed_at` changes only if the stage changes) and sets `next_followup = sent_on + followup_days[1]`;
- writes "Proposal {ref}, version {n} marked sent. Valid until {date}. Next follow-up {date}.[ {note}]", and logs `PROPOSAL_SENT` with `{lead_id, proposal_id, version_no, sent_on, valid_until, followup_days, approval_id}`;
- is refused with `already_sent` (any sent version, current or not: checked before currency, as in the view), `proposal_accepted` (a version of the proposal was accepted: T13; checked right after currency), `approval_waiting_exists`, `tariff_changed`, `line_not_offered`, `below_min_quantity`, `below_min_term`, `version_not_current` ("Version {m} is newer, so this version can't be sent."), `proposal_discarded` or `lead_closed`.
- A later setting change doesn't change a stored plan.

**AC-7 Start a new version.** `start_proposal_version(proposal)` on a proposal whose current version is frozen:
- creates version n+1 (one more than the highest, discarded included) as a draft copy, checked against today's tariff: lines that were at tariff take today's price; own prices stay; a deposit or notice equal to the tariff's follows the tariff; quantities, term and the availability note are copied; quantities and term below a new minimum are kept (and block asking and sending);
- carries the previous version's usable approval when nothing commercial changed (T2);
- the previous version shows `replaced` once version n+1 exists (if it was never sent) or once n+1 is sent (if it was);
- is refused with `draft_exists` ("{name} already started version {n} at {time}."), `approval_waiting_exists`, `proposal_accepted` (D-5: the latest sent version was accepted, which is the only version that can be; T13), `proposal_discarded`, `line_not_offered` (a line can't be priced today) or `lead_closed`;
- writes no lead note.

**AC-8 Carry and void (T2).**
- A version copied with only the availability note changed (or sent with a different valid-until date) is sent under the same approval: both versions' `approval_id` is the same request.
- Changing any line's service, location, quantity, price or tariff version, the deposit, the notice or the term clears the carry.
- A live approval that was never used to send and no longer applies to the current version is voided at once, with the reason (ux §12, final 2026-12-21; no full stop; stored in `void_reason` and as the audit `pb.reason`) set by the action that caused it:
  - `save_proposal_draft`: "Version {m} changed the prices or terms" ({m} is the saved version);
  - `start_proposal_version`: "Version {m} started on a changed tariff" ({m} is the new version; without a tariff change the copy is identical and carries the approval, so this is the only cause here);
  - `mark_proposal_sent`: "Version {m} was sent instead" ({m} is the sent version);
  - `discard_proposal_version`, an earlier version was sent: "Version {n} was discarded" ({n} is the version the user discarded);
  - `discard_proposal_version`, nothing was ever sent: "The proposal was discarded".
- `approval_overview` shows `voided`, 04 logs `APPROVAL_VOIDED`, and the lead gets "Approval for proposal {ref}, version {n} cancelled: {reason}" ({n} is the voided request's version).
- An approval used to send a version is never voided.

**AC-9 Outcomes.** `record_proposal_outcome(version, outcome, reason, detail, note)` on the latest sent version, with a note of 3–1,000 characters:
- **accepted**: the outcome, time, person and note are stored; the lead moves to `in_discussion` if it isn't there; "Proposal {ref}, version {n} accepted: {note}"; `PROPOSAL_ACCEPTED`;
- **declined**: as accepted, plus an active lost reason (and its detail when the reason needs one); "Proposal {ref}, version {n} declined ({label}[: {detail}]): {note}"; `PROPOSAL_DECLINED` with the reason;
- refused: not sent (`not_sent`); already recorded (`outcome_recorded`); a later version was sent (`version_not_current`); **past its valid-until date, for both outcomes** (`proposal_expired`, D-7); "Pick a reason." / "Add the detail." / "Add a note of at least 3 characters."; a closed lead (`lead_closed`).
- `next_followup` is not changed by an outcome. Accepting doesn't mark the lead won (Q7).
- Accepting is allowed while a later version is unsent (draft, waiting, approved or refused); from then on that version can't be saved, asked for or sent (`proposal_accepted`, T13), only discarded.

**AC-10 Discard.** `discard_proposal_version(version, reason)` on the current, unsent version with nothing waiting (the reason is optional, up to 1,000 characters):
- discards every unsent version after the latest sent one, or every version if none was sent; they stay, marked discarded, and the latest sent version becomes current again;
- writes "Proposal {ref} discarded[: {reason}]" (nothing was sent) or "Proposal {ref}, version {n} discarded[: {reason}]"; logs `PROPOSAL_DISCARDED`; voids any approval that no longer applies (AC-8);
- refused: `already_sent`, `approval_waiting_exists`, `version_not_current`, `proposal_discarded`, `lead_closed`.
- A fully discarded proposal can't be changed again (`proposal_discarded` on start).
- After a version is accepted, a later unsent version can still be discarded (T13); the accepted version becomes current again.

**AC-11 Nothing is rewritten.** Even as the table owner, by direct SQL:
- a frozen version's content can't change; a written sent, outcome or discard group can't change; a discarded version can't change at all; a version's proposal, number and author never change;
- a frozen or discarded version's lines can't be inserted, changed or deleted; a line can't move version;
- proposals can't be updated; `delete` and `truncate` are refused on all three tables;
- the check constraints refuse a sent version without a plan (null or empty), with a plan day that is null or outside 1–90 or a plan of more than one dimension, without a valid-until or with one on or before the send date, an outcome on an unsent version, outcome fields without an outcome, a declined outcome without a reason, a discarded sent version, a sent version that needed approval without `approval_id`, and approval terms without an approval type. Each shape check tests a nullable column with `is [not] null` before using it, because a check passes when its expression is null.
- A later tariff change leaves every saved line's `tariff_id`, prices and terms unchanged.

**AC-12 Who sees what, and who can write.**
- `proposals`, `proposal_versions`, `proposal_lines`, `proposal_version_overview` and `proposal_price_list` show every row to staff and super admins at `aal2`, and none to landlords, disabled users, `aal1` sessions or users with no account.
- `authenticated` has `SELECT` only on them; `anon` and `service_role` have nothing; no API role uses `proposal_ref_seq`.
- `authenticated` can execute exactly the seven actions in "API / interfaces" plus `price_basis_word(text)`; no API role can execute the 14 internal functions, `void_approval`, `insert_approval_request` or `approved_request_for`.
- All six new policies call their helpers only as `(select public.fn())`.

**AC-13 Status is worked out, never typed.** `proposal_version_overview.status` is exactly one of `draft`, `waiting`, `approved`, `rejected`, `withdrawn`, `closed`, `voided`, `sent`, `expired`, `accepted`, `declined`, `replaced`, `discarded`, by the precedence in FR-1. `expired` is a sent version without an outcome whose `valid_until` is before `today_ist()`. `send_blocker` is null exactly when `mark_proposal_sent` would succeed (for the caller's lead state), else the first of `lead_closed`, `discarded`, `sent`, `not_current`, `accepted`, `waiting`, `line_not_offered`, `tariff_changed`, `below_min_quantity`, `below_min_term`, `approval_needed` (11; `accepted` added by T13). The function's refusal for each blocker is: `lead_closed` → `lead_closed`, `discarded` → `proposal_discarded`, `sent` → `already_sent`, `not_current` → `version_not_current`, `accepted` → `proposal_accepted`, `waiting` → `approval_waiting_exists`, and the same name for the other five. For a version with one cause, the view's blocker and the function's code always match; with several causes in the line checks (`line_not_offered`, `tariff_changed`, `below_min_quantity` on different lines) the function stops at the first failing line in line order, so only single-cause fixtures pin that mapping.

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
**File:** `supabase/migrations/20261211000010_proposals.sql`. Use exactly this name, whatever the build date. Copy this block **byte for byte**. It is the text proven below (sha256 of the file: `483738c1089c6ec5f485f0c18177ce5092745570c20e4821752a9ec924a74db4`; re-proved 2026-12-21 after the A1 and A2 decisions, the designer's final void wording, and the null-safe shape checks found by the 05a step 1a DB checks; amended and re-proved 2026-12-23 for Stage 5 finding I1 with N2 and N4, "Re-proof 4". The previous text, as committed in the migration up to 3a853e1, was `7876bd93…adcdaccb`).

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
--   * Once a version is accepted the proposal is final: no version of it can be changed, asked for or sent again
--     (a changed deal is a new proposal). A later unsent version can still be discarded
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
    and length(availability_note) <= 500 and length(terms_text) <= 4000),
  -- The shape checks test each nullable column with "is [not] null" before using it: a check passes on null
  constraint proposal_version_approval_shape check (
    (approval_type is null and approval_terms = '{}'::jsonb) or
    (approval_type is not null and approval_type in ('price_exception', 'deposit_change', 'notice_change')
     and jsonb_typeof(approval_terms) = 'object' and approval_terms <> '{}'::jsonb)),
  constraint proposal_version_sent_shape check (
    (sent_at is null and sent_by is null and sent_on is null and valid_until is null and followup_days is null
     and approval_id is null) or
    (sent_at is not null and sent_by is not null and sent_on is not null and valid_until is not null and valid_until > sent_on
     and frozen_at is not null and followup_days is not null and array_ndims(followup_days) = 1
     and cardinality(followup_days) between 1 and 8 and array_position(followup_days, null) is null
     and 1 <= all (followup_days) and 90 >= all (followup_days)
     and (approval_type is null or approval_id is not null))),
  constraint proposal_version_outcome_shape check (
    (outcome is null and outcome_at is null and outcome_by is null and outcome_reason is null and outcome_detail is null
     and outcome_note is null) or
    (outcome is not null and outcome in ('accepted', 'declined') and sent_at is not null and outcome_at is not null and outcome_by is not null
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
language plpgsql set search_path = public as $$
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
  perform require(length(trim(coalesce(p ->> 'availability_note', ''))) <= 500, 'Keep the availability note under 500 characters.');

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
    perform lead_note(r.lead_id, format('Approval for proposal %s, version %s cancelled: %s', v_ref, r.target_version, p_reason));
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
            when cur.accepted_no is not null then 'accepted'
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
                             max(x.version_no) filter (where x.sent_at is not null) as sent_no,
                             max(x.version_no) filter (where x.outcome = 'accepted') as accepted_no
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
declare v proposal_versions; r approval_requests; v_acc int;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can prepare proposals.');
  v := proposal_lock(p_version);
  perform proposal_check_current(v, 'changed');
  -- D-5: once a version is accepted, no version of the proposal is changed, asked for or sent
  select max(version_no) into v_acc from proposal_versions where proposal_id = v.proposal_id and outcome = 'accepted';
  if v_acc is not null then
    perform refuse('proposal_accepted', format('Version %s was accepted. Start a new proposal for a changed deal.', v_acc));
  end if;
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
  perform proposal_settle_approvals(v.proposal_id, format('Version %s changed the prices or terms', v.version_no));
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
  perform proposal_settle_approvals(p_proposal, format('Version %s started on a changed tariff', v_no));
  return v_new;
end $$;

-- Ask the super admins to approve the current version (one request per version; 04's interface)
create or replace function public.request_proposal_approval(p_version uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; pr proposals; v_who uuid; v_id uuid; v_acc int;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can ask for approval.');
  v := proposal_lock(p_version);
  select * into pr from proposals where id = v.proposal_id;
  -- a sent version answers already_sent whether or not it is current (the view's send_blocker order)
  if v.sent_at is not null then
    perform refuse('already_sent', format('%s already marked this version sent at %s. Nothing was changed.',
                                          staff_name(v.sent_by), ist_time_text(v.sent_at)));
  end if;
  perform proposal_check_current(v, 'changed');
  -- D-5: once a version is accepted, no version of the proposal is changed, asked for or sent
  select max(version_no) into v_acc from proposal_versions where proposal_id = v.proposal_id and outcome = 'accepted';
  if v_acc is not null then
    perform refuse('proposal_accepted', format('Version %s was accepted. Start a new proposal for a changed deal.', v_acc));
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
                                  v.approval_terms, trim(p_reason));
  perform lead_note(pr.lead_id, format('Proposal %s, version %s: asked %s for approval: %s', pr.ref, v.version_no,
                                       other_super_admins(auth.uid()), trim(p_reason)));
  return v_id;
end $$;

-- Staff sent the current version themselves: freeze it, store the plan, move the lead (Q5, Q6)
create or replace function public.mark_proposal_sent(p_version uuid, p_valid_until date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v proposal_versions; pr proposals; v_app uuid; v_valid date; v_days int[]; v_today date := public.today_ist(); v_acc int;
begin
  perform require(public.is_staff(), 'Only the Pulsebay team can send proposals.');
  v := proposal_lock(p_version);
  select * into pr from proposals where id = v.proposal_id;
  -- a sent version answers already_sent whether or not it is current (the view's send_blocker order)
  if v.sent_at is not null then
    perform refuse('already_sent', format('%s already marked this version sent at %s. Nothing was changed.',
                                          staff_name(v.sent_by), ist_time_text(v.sent_at)));
  end if;
  perform proposal_check_current(v, 'sent');
  -- D-5: once a version is accepted, no version of the proposal is changed, asked for or sent
  select max(version_no) into v_acc from proposal_versions where proposal_id = v.proposal_id and outcome = 'accepted';
  if v_acc is not null then
    perform refuse('proposal_accepted', format('Version %s was accepted. Start a new proposal for a changed deal.', v_acc));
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
  perform proposal_settle_approvals(pr.id, format('Version %s was sent instead', v.version_no));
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
  -- a sent version answers already_sent whether or not it is current (the view's send_blocker order)
  if v.sent_at is not null then
    perform refuse('already_sent', format('%s already marked this version sent at %s. Nothing was changed.',
                                          staff_name(v.sent_by), ist_time_text(v.sent_at)));
  end if;
  perform proposal_check_current(v, 'changed');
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
  perform proposal_settle_approvals(pr.id, case when v_sent is null then 'The proposal was discarded'
                                                else format('Version %s was discarded', v.version_no) end);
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
# "parity manifest ran: 1041 lines …" (not reproducible: see "Parity manifest" below; the same text gives 1069), "every migration ran a second time without error"
docker stop pb-05arch
```
- **What the first draft got wrong:**
  - foreign keys from `proposal_versions` to `approval_requests` made 04's AC-11 truncate check fail (T6);
  - `requested_months` came out as `0.50000000000000000000` (now rounded to one decimal place).
- **Re-proof, 2026-12-21 (A1 and A2).** Changes from the 2026-12-11 text (sha256 `8146290…c8d1f`): the availability-note limit 1,000 → 500 in the `proposal_version_amounts` check and in `proposal_write_draft` (counted after trimming, as stored), and the `already_sent` refusal moved before `proposal_check_current` in `request_proposal_approval`, `mark_proposal_sent` and `discard_proposal_version` (a sent version can't be discarded, so only its order against `version_not_current` changes). The SQL block was extracted from this spec into a scratch copy (the old block's extract matched the old sha256, so the method is faithful). Container `pb-cctest05`, `postgres:16` (16.16), port 5434: `tests/reset.sh` "db ready"; every migration run twice more with no error; `tests/run.sh` exit 3 with only rls.sql's "exactly the 40 policies" failing (extra: the 6 proposal policies); with that check updated 40 → 46 on the scratch copy only, exit 0, **569 ok**, race script green, "parity manifest ran: 1069 lines, identical twice, every section present", "every migration ran a second time without error". A scratch behavioural check (as `ap-staff` at `aal2`, inside a rollback) passed: a 501-character note refused with "Keep the availability note under 500 characters.", 500 accepted; with version 1 sent and version 2 a draft, version 1's `send_blocker` is `sent` and `mark_proposal_sent`, `request_proposal_approval` and `discard_proposal_version` on version 1 each refuse with hint `already_sent`; version 2's blocker is null; after discarding version 2, sending it gives `proposal_discarded` and the view `discarded`.
- **Re-proof 2, 2026-12-21 (final void wording, ux §12 at 5c41123).** Changes from re-proof 1 (sha256 `40e77a1c…f59670`): the five `proposal_settle_approvals` reasons ("Version {m} changed the prices or terms" from save, "Version {m} started on a changed tariff" from start, "Version {m} was sent instead" from send, "Version {n} was discarded" and "The proposal was discarded" from discard) and the lead note "Approval for proposal {ref}, version {n} cancelled: {reason}" (was "voided"). Same method and container name (`pb-cctest05`, `postgres:16`, 16.16, port 5434; stopped after): "db ready"; every migration twice more with no error; with the scratch-only 40 → 46 policy-set change, `tests/run.sh` exit 0, **569 ok**, race script green, "parity manifest ran: 1069 lines, identical twice, every section present", "every migration ran a second time without error". A scratch behavioural check (made-up data, staff `ap-staff` and super admin `ap-super-b` at `aal2`, inside a rollback) passed for four of the five reasons, each stored in `void_reason`, carried as the audit `pb.reason` (one audit row on the request whose reason equals it) and appended to the lead note: save ("Approval for proposal PR-00002, version 1 cancelled: Version 2 changed the prices or terms"), whole discard ("… version 1 cancelled: The proposal was discarded"), partial discard after a sent version 1 ("… version 2 cancelled: Version 3 was discarded"), and start after a new tariff dated today ("… version 1 cancelled: Version 2 started on a changed tariff"). **"Version {m} was sent instead" is not reachable today**, like status `voided` (gap A3): every write settles at once, so by the time a version is sent no live, unused approval other than the one it is sent under is left (an earlier approval is voided by the save or start that stopped it applying, and a request can't be decided while a later version exists, because a waiting request blocks start and discard). The send call site keeps the reason so the rule stays one line per action; the DB check for it is optional (built, if wanted, with an owner-inserted approval).
- **Re-proof 3, 2026-12-21 (null-safe shape checks; found by the tester's 05a step 1a DB checks, 5e48206).** A check constraint passes when its expression is null, so `proposal_version_sent_shape` accepted a sent version with a null `followup_days` (`cardinality(null) between 1 and 8` is null) or a null `valid_until` (`valid_until > sent_on` is null). Every check in FR-1 was reviewed for the same flaw; two more had it: `proposal_version_outcome_shape` accepted outcome fields with a null `outcome` (`outcome in (…)` is null, and so is the declined-reason equality), and `proposal_version_approval_shape` accepted non-empty `approval_terms` with a null `approval_type`. Changes: the sent group is now all-or-nothing (`valid_until is not null`, `followup_days is not null`, one dimension, 1 to 8 days, no null day, each day 1–90, the range `set_setting` allows for `followup_days_after_proposal`), `outcome is not null` and `approval_type is not null` lead their branches, and a comment states the rule. The discard group, `proposal_version_amounts` and every column check on `proposal_lines` were already null-safe (not-null columns, or `x is null or …`). No function changes. Same method, container `pb-cctest05` (`postgres:16`, 16.16, port 5434; stopped after), with the repo's tests at 5e48206 (`proposals.sql`, `proposals-race.sh`, and the policy set at 46 in `rls.sql`, P1): "db ready"; every migration twice more with no error; `tests/run.sh` exit 0, **859 ok, none failing** (the tester's scratch run had 858 passing plus the AC-11 failure), race scripts green, "parity manifest ran: 1293 lines, identical twice, every section present" (more lines than 1069 because `proposals.sql` leaves its own helpers), "every migration ran a second time without error". A scratch check as the table owner, with the version guard disabled inside the throwaway container, refused each new case with the named constraint (sent: null valid-until, null plan, a null day, day 0, day 91, a two-dimensional plan; outcome fields with no outcome; terms with no type) and accepted a valid plan `{1,90}`.
- **Re-proof 4, 2026-12-23 (Stage 5 finding I1, with N2 and N4).** Changes from re-proof 3 (sha256 `7876bd93…adcdaccb`, the committed migration): a header comment line pair on D-5; `set search_path = public` on `proposal_line_guard`; `accepted_no` in the view's `cur` lateral and the `accepted` blocker after `not_current` (no new view column); the D-5 check (`proposal_accepted`) after `proposal_check_current` in `save_proposal_draft`, `request_proposal_approval` and `mark_proposal_sent`; `trim(p_reason)` passed to `insert_approval_request`. No table, constraint, grant, policy or new function; `start_proposal_version`, `record_proposal_outcome` and `discard_proposal_version` unchanged. The block was extracted from this spec with `awk '/^### FR-1 /{f=1} f&&/^```sql$/{p=1;next} p&&/^```$/{exit} p'` (the same command gives `7876bd93…` on the previous text and on the committed file, so the method is faithful) into a scratch copy of `supabase/` and `tests/` at eecf533. Container `pb-05i1arch`, `postgres:16`, port 5437 (stopped after): `tests/run.sh` exit 0, **885 ok, none failing** (the existing suite, unedited), race scripts green, "parity manifest ran: 1300 lines, identical twice, every section present", "every migration ran a second time without error". A scratch behavioural check (made-up data through the test helpers `proposals.sql` leaves, as `pp-staff` at `aal2` and `pp-super-b` fresh, inside a rollback) passed: v1 sent at tariff, v2 a draft, v1 accepted → v2 `draft/accepted`, v1 `accepted/sent`; send, save and ask on v2 each refused with "Version 1 was accepted. Start a new proposal for a changed deal." and hint `proposal_accepted`, nothing written; discarding v2 works (v2 `discarded/discarded`, lead stays `in_discussion`). Second proposal: v2 saved below tariff and asked with a reason padded by spaces (stored trimmed), then v1 accepted → v2 `waiting/accepted`; Super B approves → `approved/accepted`; send refused `proposal_accepted`; discard v2 → v2's approval voided with "Version 2 was discarded".
- **Parity manifest: why 1069 lines now and 1041 in the 2026-12-11 note.** Measured on this container:
  - `run.sh` counts the manifest **after** the DB checks have run, so the count includes the test helpers they leave in `public`: 18 functions (`_t`, `_fails`, `_as` from `foundation.sql`; `_refused` and 14 `_ap_*` from `approvals.sql`) and their 30 grant lines, 48 lines in all. On a fresh build (`reset.sh` only) the schema gives 772 lines without FR-1 and 1021 with it, so FR-1 adds 249 lines (61 columns of `proposal_version_overview`, 34 of `proposal_versions`, 22 of `proposal_lines`, 21 of `proposal_price_list`, 5 of `proposals`, 35 constraints, 11 indexes (10 on the new tables, 1 on `approval_requests`), 6 policies, 10 triggers, 22 functions, 13 grants, and the relation, view and sequence lines); 1021 + 48 = 1069.
  - The 2026-12-11 FR-1 text (sha256 `8146290…c8d1f`, the one the note says was proven) gives **1069** today too: `run.sh` with it is exit 0, 569 ok, "1069 lines". Its fresh-build manifest has the same 1021 lines as the final text, line for line once md5 and body hashes are ignored; A1, A2 and the void wording change only hashes (a check expression and function bodies), never the line count. The `origin/main` merge was docs-only, and `tests/run.sh`, `tests/parity/manifest.sql`, the test helpers and every migration before FR-1 are unchanged since 2026-12-11, so they don't explain it either.
  - **So the 1041 can't be reproduced from the text it describes.** It is 28 lines fewer than that text gives, about one view's worth of columns. The likely cause is that the number was recorded from an earlier FR-1 draft, before the last columns were added (for example to `proposal_version_overview` when ux §13 was reconciled), and not updated when the sha256 was; the 2026-12-11 scratch copy no longer exists, so that can't be shown. It is an error in the 2026-12-11 note, not a schema change. The proof's other numbers (569 ok, re-run clean) reproduce exactly.
- **Behavioural smoke run, 2026-12-11** (scratch SQL, made-up data, run as `authenticated` with real claims; not a deliverable). All 58 checks passed:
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

### FR-1 amendment I1 (architect, 2026-12-23; Stage 5 finding I1, nits N2 and N4)
**Finding.** D-5 ("accepted is final for that proposal") was enforced only in `start_proposal_version`. With v1 sent and v2 already drafted, `record_proposal_outcome(v1, 'accepted')` succeeded and `mark_proposal_sent(v2)` then also succeeded: the lead went back to "Proposal sent" with a new plan, and v2 could still be asked for and get a below-tariff approval.

**Decision: option (c), alone** (T13). Save, ask and send refuse with `proposal_accepted` once any version of the proposal is accepted, and the view's `send_blocker` says `accepted`. Option (a) (refuse the outcome while a later version is unsent) adds a "discard first" step to 05b's Accepted sheet; option (b) (accept discards later versions and voids their approvals) is a hidden side effect and can't close a waiting request without a new 04 path. (c) changes no flow beyond what D-5 already says, so it needs no new product choice. Discard stays allowed, so staff can tidy a later version away.

**N2.** `proposal_line_guard` already reads `public.proposal_versions` fully qualified (FR-1 line "select frozen_at, discarded_at … from public.proposal_versions"). It is not `security definer`, so there was no hijack path; it now also has `set search_path = public`, like every other 05 function that reads a table. The other two guards read no table and are unchanged.

**N4.** 04's `insert_approval_request` already checks `trim(p_reason)` (3–1,000) and stores `trim(p_reason)` (migration 9), so the stored reason and the audit `pb.reason` were already trimmed. FR-1 now passes `trim(p_reason)` itself, so the 05 side doesn't rely on that; no behaviour change. (A reason over 1,000 characters still gets 04's "Give a reason for the request." with no hint, after 05's 10-character check; the ask sheet's own limit keeps it from the screen.)

**DB checks the tester adds first** (`tests/proposals.sql`, a new block at the end of §9 or a §9b "D-5 after accept (T13)"; committed fixtures like §9, made-up data, existing helpers). Each label below is the `ok` text; refusals use `_pp_refused` (exact message, exact hint, nothing written):
1. Setup `ia`: lead, `_pp_new('ia', _pp_two())` (at tariff), `_pp_send('ia', 1)`, `_pp_start('ia')`, `_pp_outcome('ia', 1, 'accepted', null, null, 'E2E accepted with a later draft')`.
   - `T13: accepting version 1 works while version 2 is a draft` — the outcome is stored, lead `in_discussion`.
   - `T13: after version 1 is accepted, version 2 shows send_blocker accepted` — `_pp_sb('ia', 2) = 'draft/accepted'` and `_pp_sb('ia', 1) = 'accepted/sent'`.
   - `T13: version 2 can't be sent after version 1 was accepted (proposal_accepted)` — `_pp_q_send('ia', 2)`; message "Version 1 was accepted. Start a new proposal for a changed deal.", hint `proposal_accepted`; lead stage and `next_followup` unchanged after it.
   - `T13: version 2 can't be saved after version 1 was accepted (proposal_accepted)` — `_pp_q_save('ia', 2, _pp_two(350000))`; same message and hint.
   - `T13: version 2 can't be asked for after version 1 was accepted (proposal_accepted)` — `_pp_q_ask('ia', 2)`; same message and hint (at tariff, so this also pins that the check comes before `approval_not_needed`).
   - `T13: version 2 can still be discarded after version 1 was accepted` — `_pp_discard('ia', 2)`; `_pp_sb('ia', 2) = 'discarded/discarded'`, `_pp_sb('ia', 1) = 'accepted/sent'`, the note "Proposal {ref}, version 2 discarded"; then `_pp_q_start('ia')` still refused `proposal_accepted` ("Version 1 was accepted. …").
2. Setup `ib`: lead, `_pp_new('ib', _pp_two())`, `_pp_send('ib', 1)`, `_pp_start('ib')`, save v2 below tariff (`_pp_save` with `_pp_two(350000)`), `_pp_ask('ib', 2, '   E2E Proposals: padded reason here   ')`, then `_pp_outcome('ib', 1, 'accepted', …)`.
   - `N4: the approval reason is stored trimmed` — `approval_requests.reason` for `_pp_req('ib', 2)` = 'E2E Proposals: padded reason here', and the lead note "Proposal {ref}, version 2: asked {deciders} for approval: E2E Proposals: padded reason here". (Green before and after the amendment: a characterization check, 04 already trims.)
   - `T13: a version waiting when its proposal was accepted shows waiting with send_blocker accepted` — `_pp_sb('ib', 2) = 'waiting/accepted'`.
   - Super B (fresh) approves v2 (`_pp_decide`; 04 unchanged, allowed): `T13: approving it doesn't make it sendable` — `_pp_sb('ib', 2) = 'approved/accepted'`, and `_pp_q_send('ib', 2)` refused `proposal_accepted`.
   - `T13: discarding it cancels its unused approval` — `_pp_discard('ib', 2)`; the request is voided with `void_reason` "Version 2 was discarded" and the note "Approval for proposal {ref}, version 2 cancelled: Version 2 was discarded".
3. Setup `ic`, **left committed in this state** so §13's pairing check meets an `accepted` blocker: lead, `_pp_new('ic', _pp_two())`, `_pp_send('ic', 1)`, `_pp_start('ic')`, `_pp_outcome('ic', 1, 'accepted', …)`; v2 stays a draft.
   - Inside `begin … rollback`: `mark_lead_won(_pp_k('l_ic'), 'E2E Proposals: signed')` (as `won31` does), then `T13: a closed lead answers lead_closed before proposal_accepted` — `_pp_sb('ic', 2) = 'draft/lead_closed'` and `_pp_q_send('ic', 2)` refused `lead_closed` with its existing text.
4. `N2: proposal_line_guard pins search_path` — `select proconfig from pg_proc where oid = 'public.proposal_line_guard()'::regprocedure` is `{search_path=public}`.
5. **`_pp_pairing()` (§13)**: add `when 'accepted' then 'proposal_accepted'` to its blocker-to-code `case`, so the AC-13 pairing check covers `ic` v2 (without it, its `else r.send_blocker` would want hint `accepted` and fail once the amendment is in). This extends an existing helper equally strictly (a new key, nothing removed); list it under "Changes to existing tests" as P11 (technical pre-approval).
- **Expected red on the current migration** (`7876bd93…`): check 1's blocker reads `draft/-` (want `draft/accepted`); send, save and ask on v2 print "FAIL (should have been refused)" (send succeeds and moves the lead back to `proposal_sent`); 2's `waiting/waiting` and `approved/-`; 4's `proconfig` is null; `_pp_pairing` stays green on the old migration (`ic` v2 has no blocker and sending it succeeds inside its savepoint), and with P11 it is green after the amendment. N4's check is green on both (characterization). This touches security rules and a migration, so it keeps the separate verifier red check (CLAUDE.md pace rule).

**Web (builder, 05a).** `web/src/staff/proposals/data.ts`: add `"accepted"` to `SendBlocker` (11 values). Nothing else is needed in 05a: `SendArea` already shows no send panel for a blocker outside `LINE_BLOCKERS`, `PrintPage` already says "It can't be sent yet…" for any non-null blocker, and every coded refusal already shows the database text (`ErrorNote` in the editor, `Refusal` in the sheets). In 05a an outcome can only be recorded by a direct call or a fixture (no Accepted screen until 05b), so a user can't reach this state yet. Tester: a page fixture with `send_blocker: "accepted"` (red by `npm run typecheck` until the union changes) and a unit case that the page shows no "Mark as sent" and no "Ask for approval" for it.

**UX and copy (designer, for 05b; nothing new in 05a).**
- The refusal text is the existing ux §12 `proposal_accepted` text, now raised by save, ask and send as well as start: "Version {n} was accepted. Start a new proposal for a changed deal." It reads correctly in the editor and the send and ask sheets; the designer confirms (no wording change is needed in FR-1).
- 05b needs: (1) a status-panel state for a current unsent version whose `send_blocker` is `accepted` (for example "Version {latest_sent_version_no} was accepted" with only "Discard", or "Withdraw" when waiting), with no Edit, Ask or Mark as sent; (2) the Accepted sheet on version n, when `current_version_no > version_no`, says that version {current_version_no} won't be sendable afterwards and can be discarded; (3) the lead card line for such a proposal. All read existing view columns (`send_blocker`, `current_version_no`, `latest_sent_version_no`); no new column.

### FR-2 Web data layer (builder)
- **New `web/src/staff/proposals/data.ts`:**
  - Types: `ProposalVersionRow` (every `proposal_version_overview` column; `status` the 13-value union, `send_blocker` the 11-value union (with `accepted`, T13) or null, `approval_type` 04's three commercial types or null, `approval_terms: ApprovalTerms` from `approvals/effect.ts`); `ProposalLineRow` (every `proposal_lines` column); `PriceListRow` (every `proposal_price_list` column).
  - Reads (query keys under `["proposals", …]`):
    - `useLeadProposals(leadId)`: every version of the lead's proposals, ordered by proposal `created_at`, then `version_no`. The card picks each proposal's `is_current` row and its `latest_sent_version_no` row (selection, not status maths).
    - `useProposal(proposalId)`: its versions; `useProposalLines(versionId)`: its lines by `position`; `usePriceList()`: `proposal_price_list` by `location_sort`, `service_sort`.
    - `useProposalRefs(proposalIds)`: `proposals?id=in.(…)&select=id,ref` for the 04 approval cards and Home rows (T9; `approval_overview` keeps its columns).
    - Location details for copy and print (address, amenities, map and photo links) from `locations`, and the tariff's capacity note and `effective_from` from `tariffs` by `tariff_id`. Settings (`proposal_validity_days`, `followup_days_after_proposal`, `proposal_terms`) from `settings` (staff can read them).
    - The request on a version: `approval_overview` by `request_id`. A waiting proposal request on a lead (the Won and Lost sheets' line): `approval_overview` with `lead_id`, `target_type = proposal_version`, `status = waiting`.
  - Mutations through `useAction`, refreshing `["proposals", "approvals", "leads", "lead_activities"]`: `create_proposal { p_lead, p }`, `save_proposal_draft { p_version, p, p_seen_at }` (`p_seen_at` is the `updated_at` the editor loaded, sent back unchanged as the ISO string PostgREST returned), `start_proposal_version { p_proposal }`, `request_proposal_approval { p_version, p_reason }`, `mark_proposal_sent { p_version, p_valid_until, p_note }`, `record_proposal_outcome { p_version, p_outcome, p_reason, p_detail, p_note }`, `discard_proposal_version { p_version, p_reason }`. Withdraw stays 04's `withdraw_approval`.
  - The editor sends each line's `tariff_id` from `usePriceList` (T11), and `price_paise: null` for "at tariff".
- **No client-side status maths.** `status`, `send_blocker`, `needs_approval`, `is_current`, `approval_type`, the totals and `first_followup_on` come from the view. Exceptions: the valid-until picker's range (tomorrow to today + 120, mirroring `date_out_of_range`), the plan dates shown before sending (today + each setting day, mirroring T10), and the builder's live preview of totals and deviations before saving. Each is shown as a preview and confirmed by the server on save.
- **Approvals (04 screens):** cards for `proposal_version` targets show "Proposal {ref}, version {n}" from `useProposalRefs`, linking to the version. `WithdrawSheet` picks the designer's N7 text by type. `TYPE_LABEL` and the "Voided" badge already exist. 04's `APPROVAL_REFRESH` gains `"proposals"`, so a withdraw or a decision refreshes the proposal reads (Stage 3a review, plan A-R2).
- **Routes:** in `web/src/main.tsx`, the designer's routes (ux.md §1). The printable page is inside the signed-in staff app (it needs `aal2` reads).

### FR-3 Commercial-effect text (builder; `web/src/staff/approvals/effect.ts`)
One change: when there are 2 or more lines and `Σ (tariff_paise − requested_paise) × quantity = 0`, `overall` is `"Overall: same as tariff"`. Otherwise the 04 behaviour is unchanged.

### FR-4 Copy text and printable page (builder; pure function, unit-tested)
`web/src/staff/proposals/text.ts` exports one pure function (designer ux.md §10 names it `proposalText`). It builds the client text from the version row, its lines, the lead's contact name and company, each location's details, the preparer's name, `terms_text` and the valid-until date, following the designer's template exactly. The fixed space line is a constant in the web code, never a setting and never editable. The printable page renders the same content. Money comes from the view and lines (paise), so the text and the database agree to the paisa. No internal fact appears: no tariff price, no approval, no reason. No email is sent (06).

### FR-5 Owner and orchestrator steps
- ~~Merge `docs/04-closeout` (roadmap: schema lock to 05) to `main`~~ Done: PR #17 (`39ead32`), 2026-12-11; the lock is on record on `main`.
- Apply the migration to dev with `supabase db push --remote` (the standing dev pre-approval), after 05a's Stage 5 review and its CP2 run, from the branch, and only when Sankar will merge the same day; then a dev regression dispatched from the branch is the hosted proof before the merge (plan.md P-D7, 8d). If he can't merge that day, 04's order: merge first, push straight after. Either way, `main`'s nightly is red for any night that falls between the push and the merge (or the merge and the push); record it, never re-run it into green.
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
- **Hosted:** dev on the merge day (FR-5). No `service_role` change. Staging and prod get it with their first push.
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
  | `proposal_accepted` | start, save, ask, send | a version of the proposal was accepted (D-5, T13) |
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
1. **Status values (§0.1).** The server's values are the designer's eleven, with `replaced` as named there, plus two the table lacks: `closed` (the request closed without a decision because the lead was won or lost) and `voided` (the version's own approval was cancelled). `voided` can't be reached through the seven 05 actions or 04's actions (gap A3): it is kept so the view never mislabels such a row. **The designer should add words for both**, e.g. "Request closed" and "Approval cancelled"; for `voided` a plain panel is enough.
2. **04's notes for decide, withdraw and won/lost close are kept** (T8). The designer's §12 wording for these three ("Proposal {ref}, version {n} approved by …" etc.) would mean re-creating three 04 functions in 05's migration, including `decide_approval`'s Stage 5 lock code. 04's notes already name the type ("Price exception approved by Sankar: …"). **Conflict for Sankar only if he wants the proposal ref in those three notes** (then about half a day more, plus re-proving 04's race checks).
3. **Refusal codes:** the designer's suggested names are used, except `not_latest_version` → `version_not_current` and `valid_until_out_of_range` → 04's `date_out_of_range`. Added: `proposal_discarded`, `already_approved`, `not_sent`, `proposal_accepted`. The designer's `lead_closed` text ("…so the proposal can't be sent. Reopen the lead first.") is used for every action.
4. **§13 needs, all met:** item 1 (`proposal_version_overview`; request details from `approval_overview` by `request_id`; the per-lead waiting flag from `approval_overview`); item 2 (lines, plus `locations` and `tariffs` reads); item 3 (`proposal_price_list`); item 4 (`draft_exists`, and copying re-prices as §7.5 says); item 5 (`p_seen_at` → `draft_changed`); item 6 (server re-prices on save; `tariff_changed` when the editor's `tariff_id` is stale); item 7 (T10); item 9 (`useProposalRefs`); item 11 (T12); items 12 and 13 (T2); items 14 and 15 (existing reads).
5. **Discard (§7.4)** discards every unsent version after the latest sent one, so "Version {m} stays as the one the client has" is always true (AC-10).
6. **D-5 and D-7 are built as the designer recommends** (`proposal_accepted`; no outcome after expiry). If Sankar picks either alternative, it is one refusal removed from FR-1 before the build.
7. **Void reasons (tester gap D-E): applied 2026-12-21 from ux.md §12 (commit 5c41123), byte for byte.** FR-1's five `proposal_settle_approvals` call sites now pass the designer's reasons ("Version {m} changed the prices or terms", "Version {m} started on a changed tariff", "Version {m} was sent instead", "Version {n} was discarded", "The proposal was discarded"), and `proposal_settle_approvals` writes "Approval for proposal {ref}, version {n} cancelled: {reason}". AC-8 and T2 quote them. Checked against the constraints: each is 3–1,000 characters and holds no contact, KYC or ID detail; each placeholder is a value the call site has; every void from save, start or send is of an earlier version's approval (gap A3), so "changed", "started on a changed tariff" and "sent instead" are true where used. Four of the five fire in use and were checked; "Version {m} was sent instead" can't be reached today (FR-1 "Proof", re-proof 2), and is kept so each action names its own cause. Re-proved (FR-1 "Proof"). The tester writes the AC-8 checks to these texts.
   - **Every other ux §12 text was re-checked against FR-1 after A1, A2 and this change** (lead notes; the refusal texts for all 20 codes, including `proposal_discarded` in both forms, `already_approved`, `not_sent`, `proposal_accepted`, and `proposal_expired` with "accepted" or "declined" from the outcome): all match. A1 moved one check, not a text. One reading note for the designer: §12's `version_not_draft` template "{name} already {asked for approval of | marked as sent} this version at {time}" would read "marked as sent this version" if filled literally; FR-1 builds "{name} already marked this version as sent at {time}, so it can't be changed. Your changes weren't saved.", which the designer confirmed as matching 42843b4. FR-1's text stands; the tester pins FR-1's text.
8. **Availability note (tester gap A2, 2026-12-21):** the database limit is now the designer's 500 (ux §4.4), with the message "Keep the availability note under 500 characters." The designer's final ux.md (5c41123) gives no wording for it, so FR-1's message stands (it reaches the screen only if the editor's own counter is bypassed).
9. **ux §13 items 16 and 17 (2026-12-21).**
   - **Item 16, `voided` reachability: confirmed.** The designer's reading of FR-1 is right. A current version's own live approval is always its applicable approval, so `proposal_settle_approvals` never voids it; a version's own approval is voided only once a later version is current, and discard then removes every unsent version after the latest sent one, so that version never becomes current again. 04's lead-close trigger closes only waiting requests, and `decide_approval` and `withdraw_approval` never void. So nothing in 04 or 05 produces status `voided` today; only a direct call to 04's `void_approval` does (the tester's fixture). The status stays in the view so such a row is never shown as `draft`, and S-P-VOIDED stays designed (tester gap A3).
   - **Item 17, what S-P-VOIDED, S-P-NO-LONGER-NEEDED and S-P-REPLACED read: confirmed, no new column.** `approval_overview` by `request_id` gives `decider_name`, `decided_at`, `voided_at`, `void_reason`, `closed_because` and `status`. "Its approval carried over to version {m}" is a later version's `carried_approval_id` or `approval_id` equal to this version's `request_id`, all in `proposal_version_overview`.

## Test strategy
Author: sdlc-tester · 2026-12-21 · Stage 2 draft (5864f79), updated the same day for the designer's and architect's answers to the tester's gaps (ux.md "Changes 2026-12-21", 5c41123; spec "Decided:" lines and reconciliation items 7–9, e23b1f8 and b935fe4; FR-1 sha256 `121bd29d…d4b0`). Written against AC-1 to AC-20 (architect), AC-U1 to AC-U13 and every `S-…` state in ux.md (designer), FR-1 as re-proved in b935fe4, and D-1 to D-7, A-1 and A-2 **answered as recommended by Sankar at the Stage 2 gate (2026-12-21)**, so every gate-dependent check below is pinned to that answer. Stage 3a (2026-12-21) added the 05a "Tests first:" lines in plan.md, ux §15's interim states, and Q-S1's conditional printable-page block (still with Sankar). No test is written yet. They come at Stage 3b, red first, with one `test:` commit per plan group. Where a check depends on a gate answer it says so; a different answer changes that check before it is written, never after.

**Rules (carried from 00a, 00b and 04, unchanged):**
- exact strings for every copy check; database texts compared inside the check, so `ok` lines are fixed strings with no names or addresses (`{deciders}` includes `foundation.sql`'s bootstrap `@pulsebay.in` users, and `run-sh/pass.txt` is captured from a green run and scanned by `fixture-hygiene.test.mjs`);
- HTTP 200 asserted before every "0 rows" REST check;
- waits on state only (web-first `expect`, `toHaveURL`, `expect.poll`; in SQL, `pg_stat_activity` polls with a 10 s bound); no `waitForTimeout` or sleep, the TOTP window helper being the one exception;
- `retries: 0`, `forbidOnly`, `workers: 1`, no `.only`, no `skip`/`fixme`;
- made-up data only: "E2E Proposals …" names, `@example.test` emails, no phone numbers in DB checks, `runMobile()` in e2e, round made-up amounts; no Aadhaar, PAN, GSTIN, CIN or bank details;
- the service key stays in Node; the proposal objects get no `service_role` grant (T7, decided below), so no test reads them with the service client;
- SQL never runs against a hosted project; no data-writing test runs against prod; smoke is the only prod suite;
- no existing test is weakened; every change to one is listed under "Changes to existing tests" for Sankar.

### Decisions on the architect's open points
1. **Run scope (T7): no `service_role` grant; `run-scope.teardown.ts` and `grants.sql` stay unedited.** Reasons:
   - least privilege: grants are the same in every environment (decision 2026-12-09), so a test-only read would reach prod, where no job needs it;
   - every ask, send, outcome and discard writes a `lead_activities` note on the proposal's lead in the same transaction, and that table is already scoped ("on a run-tagged lead");
   - the only unscoped write is a draft (`create_proposal`, `save_proposal_draft`, `start_proposal_version` write no note). e2e creates drafts only through `helpers/proposals.ts`, which takes a `RunLead` made earlier in the same run, or through the UI starting from that lead's page;
   - the residual gap is closed spec-locally, without a grant: each proposal spec reads, in `beforeAll`, the newest `proposals.created_at` visible to the staff fixture's token (HTTP 200; null if none), and in `afterAll` reads every proposal created after it and asserts each `lead_id` is one of that spec's run leads. `workers: 1` and one lane per target mean nothing else creates proposals in between. The residual (a spec that crashes before its `afterAll`) is accepted and written in the spec file's header.
2. **T6 existence check:** `tests/proposals.sql` §15 (below), with a non-vacuity precondition.
3. **05's internal functions in a §14-style check:** `tests/proposals.sql` §12, not an edit to `approvals.sql` §14 (which stays unedited and keeps covering `void_approval`, `insert_approval_request` and `approved_request_for`).
4. **Settings:** `settings.sql` leaves `followup_days_after_proposal = [3, 10, 21]` and `proposal_validity_days = 45` in `cctest`. `proposals.sql` reads both settings into `set_config` at the start and builds every expected date from them, so the checks also prove the plan isn't hard-coded to 2, 5, 10, 20. The "a later setting change doesn't rewrite a stored plan" check changes the setting inside `begin … rollback`. e2e reads the settings with the staff token (HTTP 200) and never assumes "day 2".
5. **Lock order (T5):** a new `tests/proposals-race.sh` in the `approvals-race.sh` pattern. `approvals-race.sh` stays unedited.
6. **AC-16 at the `rpc()` level gets no new unit case.** `rpc()` already passes any hint through unchanged (04's `supabase.test.ts`, 9 codes, generic), so a new case for 05's codes would pass before 05 exists, which makes it an invalid red test. AC-16 is proven where it can fail: each code's exact hint in the DB checks (`_pp_refused`), and each sheet's coded state chosen by `hint` in the component tests (a stubbed `{message, hint}` answer, with message text that differs from the screen copy, so a sheet that parses text fails).

### 05a / 05b
The spec recommends the split with the whole migration in 05a. Every row below is marked **a** (05a) or **b** (05b). All DB checks, the race script, the policy and floor updates, zero-net, the copy text, the builder, ask, withdraw (N7), mark sent, make changes, the Proposals card, the approvals card line, the AC-18 e2e and the landlord refusal are 05a. Outcome sheets, discard UI, the printable page, Home "My requests" proposal rows and S-L-ACCEPTED are 05b. **D-6 (P7, P8, P9) is in 05a** (Sankar, 2026-12-21, as ux §9.6 and §9.7 recommended, gap D-D). **The printable page is 05a only if Sankar answers Q-S1 with (c)** (the plan's recommendation, a step 5 sub-part); with (b), its rows stay 05b and 05a asserts ux §15.2's copy-only wording instead (plan step 5's conditional block). ux §15's interim states (S-P-ACCEPTED-INTERIM, S-P-DECLINED-INTERIM, S-P-SENT-INTERIM, and S-P-DISCARDED's panel without actions) are 05a; every check that a 05b control is **absent** sits in a `describe("05a interim: 05b controls absent")`, so 05b replaces exactly those checks, with Sankar's OK as for P7–P9. 05b adds no DB check (the outcome and discard functions are proven in 05a).

### Levels and where each lives
| Level | Runner | Files (new unless marked) | Part | Planned size |
|---|---|---|---|---|
| DB | `tests/run.sh` → `npm run test:db` (Postgres 16; PR CI and the workstation; never hosted) | `tests/proposals.sql`, run after `tests/approvals.sql`; `tests/proposals-race.sh`, run after `tests/approvals-race.sh` and before the manifest; `tests/rls.sql` §1 (one check updated, P1) | a | about 150 `ok` lines in `proposals.sql`, 6 in the race script; the exact count is captured from the first green run |
| Unit | Vitest + jsdom + Testing Library (`npm test`) | `web/src/staff/approvals/effect.test.ts` (new cases only); `web/src/staff/proposals/{text.test.ts, data.test.ts, status.test.tsx, ProposalsCard.test.tsx, ProposalEditor.test.tsx, ProposalPage.test.tsx, sheets.test.tsx}`; `web/src/staff/approvals/WithdrawSheet.test.tsx`; new `describe` blocks in `ApprovalsPage.test.tsx` | a | about 190 cases |
| Unit | as above | `web/src/staff/proposals/{PrintPage.test.tsx, outcomes.test.tsx}`; new `describe` blocks in `Home.test.tsx` | b | about 45 cases |
| a11y | in the unit files above (roles, names, `role="alert"`, `aria-live`, `aria-describedby`, focus, `<time>`), plus keyboard, focus and phone checks in e2e | as above | a, b | no axe-core (it would change `web/package.json`; not needed for AC-U1 to AC-U13) |
| e2e | Playwright `e2e` project (local stack in PR CI; dev nightly) | `web/e2e/specs/proposals.spec.ts`, `proposals-access.spec.ts`; `web/e2e/helpers/proposals.ts` | a | about 20 tests |
| e2e | as above | `web/e2e/specs/proposals-outcomes.spec.ts` | b | about 10 tests |
| Smoke | Playwright `smoke` project | `web/e2e/smoke/smoke.spec.ts`: one test appended (P6) | a | 1 |

Component file names are proposals; the Stage 3a plan fixes the real module names (the builder's) before the red tests are written, as 04's plan did. **No new Playwright project:** phone runs use `test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })` inside a `describe`, so `playwright.config.ts` and `tests/tools/playwright-projects.test.mjs` stay unedited.

### AC → test map (functional)
"Red first" is the reason the verifier must see before the builder starts. 05 touches RLS, grants, a migration and money, so **every DB row keeps the separate verifier red check** (CLAUDE.md pace rule). The verifier's red proof runs `psql -v ON_ERROR_STOP=0 -f tests/proposals.sql` once to list every red, each failing on a missing 05 object; `run.sh` itself stops at the first. Every row joins the regression suite.

| AC | Level | Test file | Check (one line) | Red first (expected reason) | Part |
|---|---|---|---|---|---|
| 1 Build from tariffs | DB | `proposals.sql` §1 | Staff and a super admin each create a two-line proposal on an open lead. `ref ~ '^PR-\d{5}$'`; version 1 is a draft by the caller; each line's `tariff_id` equals `tariff_on(service, location, 'month', today)` (the location's own price over the all-locations price, both cases); price, GST %, deposit, notice, minimums, names and unit word copied; a line with no price and the version's deposit and notice take the tariff's (T12); `PROPOSAL_CREATED` with `{lead_id, ref}`; **no** new `lead_activities` row | `function public.create_proposal(uuid, jsonb) does not exist` | a |
| 2 Editing a draft | DB | `proposals.sql` §2 | A save replaces content and lines (old lines gone, new ones priced on today's tariff). Each refusal through `_pp_refused` (exact message, exact hint or none, seven row counts unchanged): `version_not_draft` (asked; sent; both message forms), `draft_changed` (`p_seen_at` one microsecond off), `tariff_changed` (stale `tariff_id`), `line_not_offered` (service made inactive, inside a rollback), `below_min_quantity`, `below_min_term` (too short; missing when needed), duplicate service and location, short-term service, unknown service, quantity 0 / 2,001 / 1.5, price 0 / 0.5 paise, deposit −1, notice 25 / 1.3, term 0 / 121, an availability note of 501 non-whitespace characters refused with "Keep the availability note under 500 characters." (no hint) and one of exactly 500 accepted (A2: the database counts after trimming, the editor counts what's typed), `version_not_current`, `proposal_discarded`, `lead_closed`, and landlord, disabled, `aal1`, no account and anon (no hint) | `save_proposal_draft` does not exist | a |
| 3 What needs approval | DB | `proposals.sql` §3 | The matrix after each save: all at tariff → null and `'{}'`; one line below → `price_exception` with **every** line in `lines`; below + lower deposit + shorter notice → `price_exception` carrying all three; deposit lower and deposit higher → `deposit_change`; `tariff_months` present only when every line has the same months deposit; `requested_months` only for whole half-months, printed `0.5` (not `0.5000…`); notice shorter → `notice_change`; notice longer, price above tariff → null. The tariff deposit for the architect's fixture (6 seats at ₹3,500 with 1 month + 1 cabin at ₹13,000 with 2 months) is ₹47,000 = `4700000` paise (**D-1, answered: offered rent**); a fixed deposit counts per unit (D-1: 2 × "E2E Proposals Desk" at a made-up ₹18,000 fixed deposit = `3600000` paise); notice is the longest (a null tariff notice counts 0); `min_term_months` the longest. Every stored `(approval_type, approval_terms)` passes `check_approval_terms` (called as `postgres`) | as AC-2 | a |
| 4 Ask for approval | DB | `proposals.sql` §4 | One `waiting` row with the version's type and terms, `target_type 'proposal_version'`, `target_id` the proposal, `target_version` the number, the lead; `frozen_at` set; exact note "Proposal {ref}, version {n}: asked {deciders} for approval: {reason}"; `APPROVAL_REQUESTED`; the audit row carries the reason; a 10-character reason accepted, 9 refused ("Add a reason of at least 10 characters to send.", no hint). Refusals: `approval_not_needed`, `approval_waiting_exists`, `already_approved` (own; carried), `already_sent`, `tariff_changed`, `line_not_offered`, `below_min_quantity`, `below_min_term`, `version_not_current`, `proposal_discarded`, `lead_closed` | `request_proposal_approval` does not exist | a |
| 5 Decisions from 04 | DB | `proposals.sql` §5 | Super B (fresh) approves Staff's request: `PROPOSAL_APPROVED` exactly once with `{lead_id, proposal_id, version_no, approval_id}` and `record_id` = the version; status `approved`, `send_blocker` null. Rejected, withdrawn (04's `withdraw_approval`) and closed (lead won) give `rejected` / `withdrawn` / `closed`, frozen, no `PROPOSAL_APPROVED`; ask again on the same version succeeds (twice, no limit); 04's notes for these are unchanged ("Price exception approved by …", A-2, answered: 04's notes kept). The trigger tolerates requests with no version: no `PROPOSAL_APPROVED` exists whose `record_id` isn't a `proposal_versions` id (approvals.sql §14's proposal-type requests are present in `cctest`) and no extension approval logs one | as AC-4 | a |
| 6 Mark as sent | DB | `proposals.sql` §6 | At tariff: sent with no approval, `approval_id` null. Below tariff: `approval_needed` (exact text with `{deciders}`) before approval, sent after it with `approval_id` = the request. Default `valid_until` = today + the read validity setting; today → `date_out_of_range` (exact text with both dates), today + 1 and today + 120 accepted (separate versions), today + 121 refused. Stored: `sent_on` = `today_ist()`, `followup_days` = the read setting, sorted; lead moves to `proposal_sent` from `new` and from `in_discussion`; `stage_changed_at` unchanged when already `proposal_sent`; `next_followup` = `sent_on + followup_days[1]` (replacing an earlier date); exact note with and without the optional note; `PROPOSAL_SENT` data exact; the audit row's reason "Proposal {ref}, version {n} marked sent". Refusals: `already_sent` (also on a sent version that is no longer current, A1: checked before currency), `approval_waiting_exists`, `tariff_changed`, `line_not_offered`, `below_min_quantity`, `below_min_term`, `version_not_current` ("Version {m} is newer, so this version can't be sent.", on an unsent non-current version), `proposal_discarded`, `lead_closed`. Inside a rollback, changing the setting leaves the stored plan unchanged | `mark_proposal_sent` does not exist | a |
| 7 Start a new version | DB | `proposals.sql` §7 | From a sent version (and from rejected, withdrawn, approved, declined, expired): version n+1 = highest + 1 (discarded counted), a draft copy; with a new tariff set today inside a rollback, at-tariff lines take today's price, own prices stay, a deposit or notice equal to the tariff's follows it, quantity, term and note copied; a quantity and term below a new minimum are kept and then block asking and sending. The previous version shows `replaced` at once if unsent, only once n+1 is sent if sent. No lead note. Refusals: `draft_exists` (exact, naming the starter), `approval_waiting_exists`, `proposal_accepted` (**D-5, answered**), `proposal_discarded`, `line_not_offered`, `lead_closed` | `start_proposal_version` does not exist | a |
| 8 Carry and void | DB | `proposals.sql` §8 | Pinned to the final wording (ux §12; FR-1 at b935fe4; no ref, no full stop). (1) v1 approved and sent; v2 with only the availability note changed carries v1's approval and is sent with the **same** `approval_id`; a v2 sent with a different valid-until date likewise. (2) Each of service, location, quantity, price, tariff version, deposit, notice and term changed in turn clears the carry (one check each, inside savepoints). (3) **Save:** an approved, unsent v1 whose identical v2 copy is then saved with a quantity change: v1's request gets `void_reason` "Version 2 changed the prices or terms", `approval_overview.status = 'voided'`, `APPROVAL_VOIDED`, the audit `reason` the same text, and the lead note "Approval for proposal {ref}, version 1 cancelled: Version 2 changed the prices or terms". (4) **Start:** an approved, unsent v1 and a new tariff effective today (inside a rollback): `start_proposal_version` re-prices the copy and voids v1's request with "Version 2 started on a changed tariff" (and the matching cancelled note). (5) **Discard:** after a sent v1, an approved unsent v2 discarded → "Version 2 was discarded"; a never-sent proposal with an approved v1 discarded → "The proposal was discarded"; each with its cancelled note. (6) **Send:** "Version {m} was sent instead" can't be reached through the app (FR-1 re-proof 2), so it is built **by fixture only** (see "Detail: DB checks", fixture-only states): v2 sent → the orphan approval on v1 gets "Version 2 was sent instead" and the cancelled note. (7) An approval used to send a version is never voided, after a later change, a discard and a new send. Each reason is compared exactly inside the check; `ok` lines stay fixed strings | as AC-4 | a |
| 9 Outcomes | DB | `proposals.sql` §9 | Accepted: stored once with time, person, note; lead to `in_discussion` (and unchanged if already there); exact note; `PROPOSAL_ACCEPTED`; `next_followup` unchanged; lead not won. Declined: an active lost reason, detail when it needs one; exact note with and without detail; `PROPOSAL_DECLINED` carries the reason. Refusals: `not_sent`, `outcome_recorded` (exact, naming the recorder), `version_not_current`, `proposal_expired` for **both** outcomes (**D-7, answered**; the version back-dated, see "Detail"), "Pick a reason." (none; inactive), "Add the detail.", "Add a note of at least 3 characters." (2 characters), `lead_closed` | `record_proposal_outcome` does not exist | a |
| 10 Discard | DB | `proposals.sql` §10 | Never-sent proposal with two versions: both discarded, note "Proposal {ref} discarded: {reason}" and without a reason "Proposal {ref} discarded"; `start_proposal_version` then refused `proposal_discarded`. After a sent v1: discarding v3 discards v2 and v3, v1 is current again (`is_current`), note "Proposal {ref}, version 3 discarded[: …]"; `PROPOSAL_DISCARDED`; voids per AC-8 with "Version {n} was discarded" / "The proposal was discarded". Refusals: `already_sent` (including v1, sent and no longer current, A1), `approval_waiting_exists`, `version_not_current`, `proposal_discarded`, `lead_closed`; a 1,001-character reason refused | `discard_proposal_version` does not exist | a |
| 11 Nothing rewritten | DB | `proposals.sql` §11 (as table owner) | Each refused with its exact guard text: frozen content columns (one statement each), a sent, outcome or discard group written twice, any change to a discarded version, `proposal_id` / `version_no` / `created_by`; lines of frozen and of discarded versions: insert, update, delete; a line moved to another version; any `proposals` update; `delete` on all three tables; `truncate` on all three, plain and `cascade`. Each named check constraint refuses its bad row through `_pp_violates` (sent without plan; `valid_until <= sent_on`; outcome on unsent; declined without reason; discarded sent; sent needing approval without `approval_id`; approval shape; amounts). A new tariff version leaves every saved line's `tariff_id`, prices and terms byte-identical (snapshot before, compare after) | `relation "public.proposal_versions" does not exist` | a |
| 12 Who sees, who writes | DB + e2e | `proposals.sql` §12; `rls.sql` §1 (P1) and §2 (unedited: the policy form covers the six new policies); `proposals-access.spec.ts` | DB: row counts on the five relations for super, staff, landlord (**linked to the proposal's location**), disabled, `aal1`, no account and anon: every row for the first two, 0 for the rest. `authenticated` holds exactly `SELECT` on the five, `anon` and `service_role` nothing, no API role any privilege on `proposal_ref_seq`. EXECUTE: `authenticated` on exactly the seven actions plus `price_basis_word(text)`; no API role on the 14 internal functions (exact signatures); the set of `public` functions named `proposal_%` or one of the seven is exactly these 22 (catches a stray helper). Each of the seven actions called by the landlord is refused with its "Only the Pulsebay team …" text and nothing written. e2e: see the access spec | DB: relation missing; e2e: REST answers 404, not 200 | a |
| 13 Status worked out | DB | `proposals.sql` §13 | One fixture per status (13), each asserted from `proposal_version_overview`: `draft`, `waiting`, `approved` (own; carried, on an unfrozen draft), `rejected`, `withdrawn`, `closed`, `voided` (**by fixture only**: unreachable through 04's and 05's actions, architect A3; see "Detail: DB checks"), `sent`, `expired` (`valid_until` = yesterday; and `valid_until` = today is still `sent`), `accepted`, `declined`, `replaced` (unsent; sent), `discarded`. `send_blocker` (A1, as decided): on **every** fixture the view's blocker follows AC-13's order, and `send_blocker is null` ⇔ `mark_proposal_sent` succeeds (tried inside a savepoint and rolled back). **Code pairing:** each blocker has a **single-cause fixture** on which `mark_proposal_sent` (and, where the code applies, `request_proposal_approval` and `discard_proposal_version`) refuses with the paired hint: `lead_closed`→`lead_closed`, `discarded`→`proposal_discarded`, `sent`→`already_sent`, `not_current`→`version_not_current`, `waiting`→`approval_waiting_exists`, `line_not_offered`, `tariff_changed`, `below_min_quantity`, `below_min_term`, `approval_needed` by the same name. The A1 case is pinned: v1 sent, v2 a draft → v1's blocker `sent` and all three actions refuse `already_sent`; v2's blocker null; after v2 is discarded, sending it gives `proposal_discarded` and the view `discarded`. Multi-cause fixtures are asserted for the view only (the function's line checks stop at the first failing line) | relation missing | a |
| 14 Lead rules unchanged | DB | `proposals.sql` §14; `tests/leads.sql` **unedited** | `set_lead_stage(…, 'proposal_sent')` still refused ("That stage is set by other actions.") on a new lead and on one already at `proposal_sent`; Won, Lost and Reopen as today; marking won closes a waiting proposal request as `no_longer_needed` (status `closed`, blocker `lead_closed`); each of the seven actions on a won lead and on a lost lead is refused `lead_closed` with the exact text; after Reopen, `start_proposal_version` works. **Characterization (green before and after FR-1):** the column lists of `leads` and `lead_overview` equal the lists captured from `main` when the test is written | 05 checks: as AC-1; the column check is green first by design | a |
| 15 Zero-net Overall | unit | `web/src/staff/approvals/effect.test.ts` (new cases; existing cases unedited) | S-CE-PRICE-NET-ZERO: two lines, ₹500 below and ₹500 above for 6 seats each → rows as today and `overall: "Overall: same as tariff"` (exact `toEqual`). Zero with different quantities (₹300 below × 5, ₹500 above × 3) → the same. **Characterization (green first):** a net of ₹1 keeps 04's wording, exact string captured from today's code | `expected 'Overall: ₹0 less a month than tariff (0%)' to equal 'Overall: same as tariff'` [Likely; the exact received string is read when the test is written] | a |
| 16 Codes reach the screen | DB + unit | `proposals.sql` (every `_pp_refused` asserts the hint); the sheet and page component tests | See decision 6. For each of the 20 codes: the DB hint is exact; and at least one screen picks its state from the hint (the S-ED, S-ASKP, S-MS, S-MC, S-ACC, S-DEC-P and S-DIS rows below), with stubbed message text deliberately different from the screen copy | DB: function missing; unit: import fails | a (b for outcome and discard codes on screen) |
| 17 Unchanged behaviour | DB | `approvals.sql`, `approvals-race.sh`, `leads.sql`, `settings.sql`, `foundation.sql`, `grants.sql` **unedited**; `rls.sql` §1 updated (P1); `run.sh`'s "every migration ran a second time without error", now with proposal data present (`proposals.sql` commits its rows) | The suite itself | rls.sql §1: "missing: the 6 proposal policies" before FR-1 | a |
| 18 End to end | e2e | `proposals.spec.ts` "journey" ×2 | See "Detail: e2e". Staff at 1280 × 800 with the super admin at 390 × 844, then staff at 390 × 844 with the super admin at 1280 × 800, each on its own run lead | no "New proposal" button on the lead page | a |
| 19 M3 from day one | DB | `proposals.sql` §15 | Non-vacuity (≥ 3 sent versions in `cctest`), then the AC-19 query is true | relation missing | a |
| 20 Price list | DB | `proposals.sql` §1 | For the made-up locations and services: exactly the active location × active long-term service pairs with a monthly tariff today; each row's tariff id equals `tariff_on(…)`; `location_price` true for the own price and false for the all-locations fallback; an inactive location, a short-term service and a non-month tariff are absent; price, GST, deposit, notice, minimums, capacity note and dates match the tariff; the landlord reads 0 rows | relation missing | a |
| NFR-02 lead page | DB | `proposals.sql` §16 (inside `begin … rollback`) | 2,000 made-up leads, 4,000 versions, 8,000 lines inserted as the owner, `analyze`; as aal2 staff, `explain (analyze, format json)` of one lead's rows from `proposal_version_overview` has no Seq Scan node on `proposals`, `proposal_versions` or `proposal_lines`. No timing is asserted (flaky); the nightly is the timing evidence. [Uncertain] if the planner legitimately prefers a scan, the tester and architect replace the check with an Actual Rows bound, before Stage 3b ends | relation missing | a |

### AC → test map (UX, AC-U1 to AC-U13)
| AC | Level | Test file | Check | Red first | Part |
|---|---|---|---|---|---|
| U1 Labels | unit | `ProposalEditor.test.tsx`, `ProposalPage.test.tsx`, `sheets.test.tsx`, `outcomes.test.tsx` | `getByLabelText` finds exactly one control for each of the 17 labels (05a: 12; 05b: "What did they agree to?", "Why", "Note", "Why (optional)"; "Proposal text" is 05a, S-CT-FALLBACK); every `<label>` contains one `input`/`select`/`textarea`; each line is `role="group"` named "Line {i}" (two lines: two groups, each with its own "Location"); the version picker and each status panel's actions are named groups | import fails | a, b |
| U2 No colour only | unit | `web/src/staff/proposals/status.test.tsx` | Each of the 13 statuses renders its exact word and an `svg` with its icon, including `closed` "Request closed" (`MinusCircle`) and `voided` "Approval cancelled" (`Ban`); `approved` renders "Approved" with the sub-text "Ready to send" for both an own and a carried approval; each line result (at tariff, below, above) renders its words and an icon; "Overdue", "Needs approval", "Expired" are text. 04's request words on `/approvals` stay "Voided" and "No longer needed" (`status.test.tsx` in approvals, unedited) | import fails | a |
| U3 Focus | unit + e2e | `ProposalEditor.test.tsx`, `ProposalPage.test.tsx`, `sheets.test.tsx`; `proposals.spec.ts` | "Add a line" focuses the new "Location"; "Remove line {i}" focuses the next heading, else the previous, else "Add a line"; a save with errors focuses the first invalid field; a route change (first save, version started, version picked) focuses the `h1`; after mark sent, withdraw (and accept, decline, discard in b) focus is on the status panel heading. Sheets keep 04's `Sheet` rules (the shared tests stay unedited) | as above | a, b |
| U4 Keyboard | unit + e2e | `ProposalEditor.test.tsx`; `proposals.spec.ts` | Enter in a single-line field makes no rpc call and doesn't save; Enter in a `Textarea` adds a newline. e2e: one whole ask (Tab, type, Enter on the button) by keyboard only | as above | a |
| U5 Announcements | unit | `ProposalEditor.test.tsx`, `ProposalPage.test.tsx`, `sheets.test.tsx`, `outcomes.test.tsx` | The summary's approval line is `aria-live="polite"` and its text changes only when needed/not-needed flips (a price edit that keeps it "needed" leaves the node's text unchanged; S-ED-APPROVAL-CARRIED's line stays unchanged during unsaved edits). Inside `role="alert"`: S-ED-NOT-DRAFT, S-ED-DRAFT-CHANGED, S-ED-TARIFF-CHANGED, S-ED-DISCARDED, S-ED-NOT-CURRENT, S-MC-EXISTS, and every coded case of S-ASKP-ERROR, S-MS-ERROR and S-MC-ERROR (a); S-ACC-ERROR, S-DEC-P-ERROR and S-DIS-ERROR (b). Each uncoded case is checked to be an ordinary `ErrorNote` without `role="alert"` and with the footer unchanged. Field errors set `aria-invalid` and `aria-describedby` pointing at the error text | as above | a, b |
| U6 Phone | e2e | `proposals.spec.ts` phone `describe`s; `proposals-outcomes.spec.ts` (b) | At 390 × 844, `scrollWidth <= innerWidth` on the lead page's Proposals card, the builder, the proposal page, each 05a sheet and the approval card with its proposal line; "Remove line", the version pills, "Make changes", "Use the tariff deposit", "Try again" and each sheet's buttons ≥ 44 px tall (`expectTouchTarget`); the quantity and price inputs have `inputmode` numeric/decimal. b: the outcome sheets and the printable page | builder route missing | a, b |
| U7 Structure | unit | `ProposalEditor.test.tsx`, `ProposalPage.test.tsx`, `PrintPage.test.tsx` | One `h1` per page ("New proposal", "Proposal {ref}", "Proposal" on the refusal); sections `h2`, lines `h3`; every date in `<time>` with a valid `dateTime`; b: the print tables have `th scope="col"` and `document.title` is "Proposal {ref} v{n} – {company}" | as above | a, b |
| U8 Disabled explains | unit | `ProposalEditor.test.tsx`, `ProposalPage.test.tsx`, `sheets.test.tsx`, `outcomes.test.tsx` | Each disabled control has its visible line: "Add a reason of at least 10 characters to send.", "Save your changes first, so the client gets what's saved.", "To change it, withdraw the request first.", "A proposal can have up to 20 lines. Make a separate proposal for more.", "Pick a location first."; "Fix the {n} highlighted fields to save." with the buttons still enabled; b: "Add a note to save.", "Pick a reason." | as above | a, b |
| U9 Refusals | unit + e2e | `ProposalPage.test.tsx`, `ProposalEditor.test.tsx`; `proposals-access.spec.ts` | Landlord on every proposal route: S-P-NOPERM-LANDLORD, no spinner, and **no** request to any `proposal*` relation (the fake records none; e2e route listener records none); missing proposal or version: S-P-NOT-FOUND; closed lead: S-ED-LEAD-CLOSED and the closed-lead panel line | as above; e2e route missing | a |
| U10 The app adds no internal facts | unit | `web/src/staff/proposals/text.test.ts` | Case 1: a below-tariff line, a request reason and a lead ref in the inputs, and every staff free-text input (availability note, standard terms, amenities) set to neutral made-up text: the output contains the {SPACE LINE} with the date and none of "tariff", "approval", "approved", "discount", "exception", "below" (case-insensitive), the reason, the lead ref, or the tariff price "₹4,000". **Case 2 (D-C), "a tariff word in the staff note prints unchanged":** the availability note is made-up text containing "tariff" (e.g. "E2E note: same as the tariff sheet, 6 seats free"); the output contains that note byte for byte after "Availability: ", and "tariff" occurs exactly once (the app adds none). Case 3: terms and amenities containing a banned word likewise print unchanged | import fails | a |
| U11 Money input | unit | `ProposalEditor.test.tsx` | "3500", "3,500" and "₹3,500" each save `price_paise: 350000`; "abc" and "0" show "Enter a price above ₹0." (S-LN-NO-PRICE); the same for the deposit (₹0 allowed); "₹3,500.50" saves 350050 and shows "₹3,500.50"; whole rupees never show paise | as above | a |
| U12 The app adds no reservation wording | unit | `text.test.ts`, `ProposalPage.test.tsx` (S-P-SENT), `outcomes.test.tsx` (S-P-ACCEPTED, S-L-ACCEPTED, the accepted sheet) | With neutral made-up free text and a neutral outcome note: the space sentence (or {SPACE LINE}) is present, and none of "reserved for you", "booked", "held for", "blocked for", "confirmed space", "your space" appears (case-insensitive). Staff free text and typed notes are outside the check (one case shows a note containing "booked" rendered as written, so the test can't be satisfied by filtering). The availability-note hint is exactly "Shown to the client exactly as written. Don't promise to hold space here: the line about availability and the security deposit is added for you." (`ProposalEditor.test.tsx`) | as above | a (text, S-P-SENT, hint), b |
| U13 Copy fallback | unit | `ProposalPage.test.tsx` | `navigator.clipboard` undefined, and `writeText` rejecting: each opens "Copy the text" with the full `proposalText()` output in "Proposal text", selected (`selectionStart` 0, `selectionEnd` = length), and no error toast | as above | a |

### State map (every `S-…` in ux.md)
Each state is one `it` with exact copy, made-up rows on the fake PostgREST, and the system time fixed where dates matter, unless the row says e2e. "J" is the AC-18 journey.

| Screen | States → test | Part |
|---|---|---|
| Lead page card (§3) | `ProposalsCard.test.tsx` (rendering `LeadDetail` on the fake): S-LP-LOADING, S-LP-ERROR ("Try again" refetches; the rest of the page still renders), S-LP-EMPTY-OPEN (with `{deciders}`), S-LP-EMPTY-CLOSED, S-LP-LIST (one row per line-3 variant, 13, incl. the carried draft "… · Version {m}'s approval still applies · Ready to send", closed "Request closed on {date}: the lead was {won | lost}", voided "Approval cancelled on {date}: {void reason}", "Valid until today" and "(1 day left)", the Overdue badge, and the "Client has version {m}: …" line in its three forms, shown also under closed and voided latest versions), S-LP-CLOSED-LEAD (no "New proposal"). S-LP-PHONE: e2e J (phone). Also: the StageSheet helper text; the Won and Lost sheets show "The waiting approval request for proposal {ref}, version {n} will close as no longer needed." once per waiting proposal request, alongside 04's extension line (unchanged); the Extensions card and flag banner list no proposal request | a |
| | `outcomes.test.tsx`: S-L-ACCEPTED (heading, body, "Mark won" opens the WonSheet; gone when won, lost or a later version is sent) | b |
| Builder lines (§4.2) | `ProposalEditor.test.tsx`: S-LN-AT-TARIFF, S-LN-BELOW ("{₹500} below tariff per seat (12.5%). Needs approval."), S-LN-ABOVE, S-LN-BELOW-MIN-QTY, S-LN-NO-PRICE, S-LN-BAD-QTY (0, 2,001, 1.5), S-LN-DUPLICATE, S-LN-NO-SERVICES, S-LN-NOT-OFFERED (blocks saving until removed), S-LN-INCOMPLETE; default lines from the lead's locations × long-term services; the tariff line text; Remove hidden with one line; 20-line cap | a |
| Builder summary and page (§4.3–§4.7) | `ProposalEditor.test.tsx`: deposit, notice and term hints and differences (lower, higher, shorter, longer, "Tariff deposit: none", "Use the tariff deposit"), the term field error, the summary line with and without one GST rate, S-ED-NO-APPROVAL, S-ED-NEEDS-APPROVAL (each reason in words, one-line and n-line forms), S-ED-LOADING, S-ED-TARIFF-LOADING (fields read-only), S-ED-TARIFF-ERROR (saving off), S-ED-ERROR, S-ED-NOT-FOUND, S-ED-LEAD-CLOSED (page and on save, from `lead_closed`), S-ED-NO-LOCATIONS, S-ED-SAVING, S-ED-SAVED ("Draft saved as {ref}" then "Draft saved"; URL becomes the proposal's), S-ED-SAVE-ERROR (entries kept), S-ED-NOT-DRAFT (both forms, from `version_not_draft`), S-ED-DRAFT-CHANGED (from `draft_changed`; `p_seen_at` sent back byte-identical), S-ED-TARIFF-CHANGED (from `tariff_changed`), S-ED-LEAVE (in-app navigation with unsaved changes: "Stay" keeps entries, "Leave" navigates), S-ED-DISCARDED (from `proposal_discarded`: the database text plus "Your changes weren't saved.", `role="alert"`, "See the latest"), S-ED-NOT-CURRENT (from `version_not_current`: the database text, `role="alert"`, "Open version {m}" navigating to it), S-ED-APPROVAL-CARRIED (the summary line exactly as ux §4.5, no reasons list, "Save draft" primary and no "Save and ask for approval"; the line unchanged while there are unsaved edits), S-ED-CARRY-LOST (the screen compares the rows it read before and after the save, no status maths: toast "Draft saved. Version {m}'s approval no longer applies, so this version needs approval before it can be sent." and the page in S-P-DRAFT-NEEDS-APPROVAL; when the save made it at tariff, the plain "Draft saved" toast and S-P-DRAFT-AT-TARIFF), the availability note's counter "{n} of 500" and its hint (AC-U12 row), S-ED-NOPERM-LANDLORD. S-ED-PHONE: e2e J (phone) | a |
| Ask sheet (§5) | `sheets.test.tsx`: S-ASKP-IDLE (summary with C4 and "This is what {deciders} will see."; the super-admin line), S-ASKP-SENDING, S-ASKP-SUCCESS (toast "Sent to {deciders} for approval"), S-ASKP-ERROR: one case per code, each showing the database text with `role="alert"`, footer "Close" and a page refetch (`approval_waiting_exists`, `approval_not_needed`, `already_approved`, `already_sent`, `version_not_current`, `proposal_discarded`, `tariff_changed`, `line_not_offered`, `below_min_quantity`, `below_min_term`, `lead_closed`), and the uncoded case (generic text, reason kept, footer stays "Cancel" · "Send for approval"); Cancel after "Save and ask" keeps the draft (S-P-DRAFT-NEEDS-APPROVAL) | a |
| Proposal page panels (§6.2) | `ProposalPage.test.tsx`: S-P-DRAFT-AT-TARIFF, S-P-DRAFT-NEEDS-APPROVAL, S-P-WAITING (Withdraw for the requester and super admins only; "Decide in Approvals" for other super admins; Overdue text), S-P-APPROVED, S-P-REJECTED, S-P-WITHDRAWN, S-P-NO-LONGER-NEEDED (from status `closed`; lead still closed: no actions and the closed-lead line; lead reopened: the extra sentence "To send this version, ask for approval again or make changes." with "Ask again" primary and "Make changes" outline), S-P-VOIDED (from status `voided`: heading "Approval cancelled", the body with decider, both times, the void reason and "(Approvals shows it as Voided.)", "Ask again" outline · "Make changes" primary; rows from `approval_overview` by `request_id`), S-P-DRAFT-CARRIED (status `approved` on an unfrozen draft: heading "Draft: approved", body exactly as ux §6.2, builder actions without "Ask for approval"), S-P-SENT (with the planned follow-up dates from `followup_days`), S-P-EXPIRED, S-P-REPLACED (each optional sentence alone: "It was sent on {date}.", "Its approval carried over to version {m}." when a later version's `carried_approval_id` or `approval_id` equals this version's request, "Its approval was cancelled on {date}: {void reason}." when its own request is voided; a fixture with both conditions impossible in data is not built, and the two never render together); the closed-lead line hiding every action; "Make changes" only on the latest version and never on accepted, waiting, discarded or replaced; "Ask again" only on the current version in S-P-REJECTED, S-P-WITHDRAWN, S-P-NO-LONGER-NEEDED (reopened) and S-P-VOIDED, opening the ask sheet with an empty reason; "Make changes" never on a draft, including a carried draft | a |
| 05a interim (ux §15) | `ProposalPage.test.tsx`: S-P-ACCEPTED-INTERIM and S-P-DECLINED-INTERIM (heading and body exactly as S-P-ACCEPTED and S-P-DECLINED, incl. "Mark the lead won when they sign up." only on an open lead), S-P-DISCARDED (heading and body), each with the closed-lead line on a closed lead and the version pill ("Version 2 · Accepted"); S-P-SENT-INTERIM (S-P-SENT's body and "Make changes"). **`describe("05a interim: 05b controls absent")`**: S-P-SENT-INTERIM has no "Accepted"/"Declined"; S-P-ACCEPTED-INTERIM no "Mark won"; S-P-DECLINED-INTERIM no "Make changes"; accepted, declined and discarded show no copy panel; a draft has no "Discard" (that case lands with step 4); under Q-S1 (b) only, no "Print or save as PDF" and no print route. Each absence is asserted in the same `it` as a presence that is red before its step, so no absence check can pass before the code exists. The one lead-page absence (S-L-ACCEPTED, paired with the accepted card row) is in a `describe` of the same name in `ProposalsCard.test.tsx` (step 3); `grep -rn "05a interim: 05b controls absent" web/src` finds both | a |
| | `outcomes.test.tsx`: S-P-ACCEPTED, S-P-DECLINED, S-P-DISCARDED with their actions; "Accepted"/"Declined" only on the latest sent version before expiry; replaces the interim describe's checks | b |
| Send panel (§6.3) | `ProposalPage.test.tsx`: shown for DRAFT-AT-TARIFF and DRAFT-CARRIED (each saved, no unsaved changes) and APPROVED only; never for waiting, rejected, withdrawn, closed, voided, replaced-before-sending, discarded or a draft needing approval; a save that drops the carry removes it (S-ED-CARRY-LOST); **S-SEND-BLOCKED** instead of the panel for each of `tariff_changed`, `line_not_offered`, `below_min_quantity`, `below_min_term` (`h2` "Can't be sent yet", the blocker's sentence, then the draft sentence "Save the draft again to use today's tariff, or change the line." or the frozen sentence "Make changes to start version {n+1} on today's tariff.": 4 × 2 cases); the valid-until default (today + the setting), min and max, and the out-of-range field error; "Save your changes first…" disables the whole panel; "Copy or print again" with the stored date for sent, expired (and accepted, declined in b); S-CT-COPIED (the clipboard receives exactly `proposalText()` for the page's date); S-CT-FALLBACK (AC-U13); copying makes no rpc call | a |
| Page states (§6.4) | `ProposalPage.test.tsx`: S-P-LOADING, S-P-ERROR, S-P-NOT-FOUND (and the bad-version form with "Open the latest version"), S-P-NOPERM-LANDLORD (checked before any read). S-P-PHONE: e2e J (phone) | a |
| Mark as sent (§7.1) | `sheets.test.tsx`: the "What happens next" list (plan dates from the settings; "from {current date}" only when there is one; the "Version {m} is replaced" line only when an earlier version was sent), S-MS-SAVING, S-MS-SUCCESS (toast "Marked as sent. Next follow-up {d+first}."), S-MS-ERROR: one case per code with the database text, `role="alert"`, footer "Close" and a refetch (`approval_needed`, `already_sent`, `approval_waiting_exists`, `date_out_of_range` resetting the panel date, `lead_closed`, `version_not_current`, `proposal_discarded`; `tariff_changed`, `line_not_offered`, `below_min_quantity`, `below_min_term` then showing S-SEND-BLOCKED), and the uncoded case | a |
| Accepted, Declined, Discard (§7.2–§7.4) | `outcomes.test.tsx`: S-ACC-SUCCESS, S-ACC-ERROR (from `proposal_expired`, `outcome_recorded`, `version_not_current`, `not_sent`, `lead_closed`, each with `role="alert"`, footer "Close" and a refetch; no hint: generic, footer unchanged), S-DEC-P-SUCCESS, S-DEC-P-ERROR (the same codes; `proposal_expired` reads "…, so it can't be declined. …" (D-7, the version can expire while the sheet is open); the detail field only for reasons that need it), S-DIS-SUCCESS (both titles and texts; "Its approval is cancelled." for status `approved`, **except** a carried draft whose `applicable_approval_id` equals the sent version's `approval_id`, where the line is absent; offered for draft, approved, carried, rejected, withdrawn, closed and voided current versions), S-DIS-ERROR (generic; and coded, each with the database text, `role="alert"`, footer "Close" and a refetch: `approval_waiting_exists`, `already_sent`, `version_not_current`, `proposal_discarded`, `lead_closed`); Discard not offered while waiting | b |
| Make changes (§7.5) | `sheets.test.tsx`: the four texts by state (approved; sent or expired; rejected, withdrawn, closed or voided; declined), the carry sentence added only when `applicable_approval_id` is set, plus "If it needs approval again, version {n}'s approval is cancelled." only for an approved unsent version (D-2 as built), S-MC-SUCCESS (version URL, toast, `h1` focused), S-MC-EXISTS (from `draft_exists`; footer "Open version {n+1}" · "Close"), S-MC-ERROR (generic; and coded with the database text, `role="alert"`, footer "Close": `proposal_accepted`, `proposal_discarded`, `approval_waiting_exists`, `line_not_offered` with the added "Start a new proposal from the lead instead.", `lead_closed`) | a |
| Withdraw (§7.6) | `WithdrawSheet.test.tsx`: **characterization first** of the extension copy (title, text, label, placeholder, footer; green before the change), then N7: the text and placeholder for each of the three commercial types; S-WD-SUCCESS (toast "Request withdrawn"; the page shows S-P-WITHDRAWN). S-WD-ALREADY-DECIDED and S-WD-ERROR stay 04's (LeadFlag.test.tsx unedited) | a |
| Approvals queue (§9) | `ApprovalsPage.test.tsx`, new `describe("proposal requests (05)")`: the "Proposal {ref}, version {n}" line linked to `/proposals/{id}/versions/{n}` under the heading, in the decision sheet summary and in Decided rows, from **one** `proposals?id=in.(…)&select=id,ref` read for the page; the C4 order (price rows, Overall, deposit, notice) for a combined request; §9.3 placeholders, hint and both toasts; §9.4 the Voided row ("Voided {date-time}: {void reason}"). `effect.test.ts`: S-CE-PRICE-NET-ZERO (AC-15). **Constraint for the builder:** the existing card test "a price exception shows the commercial effect" stays unedited; its fake has no `proposals` table (404), so the card must still render C4 when the refs read fails | a |
| | `Home.test.tsx`, new `describe`: §9.5's six row forms and the second link; §9.6 and §9.7 are D-6 (P7–P9) | b |
| Printable page (§10.2) | **05a if Q-S1 = (c), else 05b.** `PrintPage.test.tsx`: S-PR-LOADING, S-PR-ERROR, S-PR-NOT-FOUND, S-PR-NOPERM-LANDLORD, S-PR-NOT-READY (both link texts; for each of draft needing approval, waiting, rejected, withdrawn, **closed**, **voided**, discarded, replaced before sending, and a never-sent version with a non-null `send_blocker` such as `tariff_changed`), S-PR-READY (content = `proposalText()`'s facts, the {SPACE LINE} in a bordered box, full map and photo URLs, the toolbar's button calls a stubbed `window.print` once), S-PR-EXPIRED-NOTE (screen only: inside an element hidden in print), S-PR-BAD-DATE (missing and out-of-range `valid_until`: falls back to today + the setting, with the note); a sent version ignores `?valid_until` | a if Q-S1 = (c); else b |

### Detail: DB checks (`tests/proposals.sql`)
- **Shape:** as `approvals.sql`. `\set ON_ERROR_ROLLBACK on`; every `set role authenticated` with its own `reset role`; results back through `set_config`. §1–§11, §13 (except back-dated and tariff-change fixtures), §14 and §15 are **committed**, so `run.sh`'s migration re-run runs with proposal rows present. §12's reads need no rollback; §16, every tariff or setting change, the service-made-inactive case and every back-dated fixture run inside `begin … rollback`.
- **Helpers (defined here, `_pp_` prefix; `foundation.sql`'s `_t`, `_fails` and `_as` reused, as `approvals.sql` does):** `_pp_refused(sql, msg, hint, label)` = 04's `_refused` with seven counts (`approval_requests`, `lead_activities`, `audit_events`, `business_events`, `proposals`, `proposal_versions`, `proposal_lines`) plus the lead's `stage` and `next_followup`; `_pp_violates(sql, constraint, label)`; `_pp_is(got, want, label)`; `_pp_d(date)` and `_pp_t(timestamptz)` for "2 Jan 2027" and "3 Dec 2026, 4:10 pm"; `_pp_deciders(caller)` built by the test's own query (active super admins other than the caller, full name else email, sorted, joined with " or "), never by calling `other_super_admins`. Anything that reads a 05 object is plpgsql, so it resolves at run time.
- **Personas (made-up):** `pp-super-a@example.test` "E2E Proposals Super A", `pp-super-b@example.test` "E2E Proposals Super B", `pp-staff@example.test` "E2E Proposals Staff" (lead owner), `pp-staff-2@example.test` "E2E Proposals Staff Two" (non-owner preparer; any staff may act, intent Q1), `pp-landlord@example.test` (linked to the made-up location the proposals price), `pp-disabled@example.test`, `pp-unknown@example.test` (no staff account). Leads "E2E Proposals Contact n" at "E2E Proposals Co", `pp-lead-n@example.test`, no phone.
- **Made-up catalogue,** so seed prices and other files' changes can't move a check: locations "E2E Proposals Centre" (`PPX1`), "E2E Proposals Annexe" (`PPX2`, no own prices: the all-locations fallback) and an inactive "E2E Proposals Closed" (`PPX3`); long-term services "E2E Proposals Seat" (per seat, 1-month deposit), "E2E Proposals Cabin" (per cabin, 2-month deposit, 2-month notice), "E2E Proposals Desk" (per desk, fixed deposit), "E2E Proposals Suite" (minimum 5, minimum commitment 12 months), and a short-term "E2E Proposals Day Pass". Tariffs are written the way `settings.sql` writes them (the tester checks the exact function at Stage 3b), with round made-up amounts matching the architect's smoke figures (₹4,000 seat, ₹13,000 cabin).
- **Time:** dates use the real `today_ist()`. `expired` and `proposal_expired` need a past `valid_until`: inside a rollback, the owner writes a draft's sent group once with a past `sent_on` and `valid_until` = yesterday (the version guard is `before update or delete` and allows the first write of a group; the check constraints still apply). [Likely] If the guard refuses it, the fallback is 04's Stage 5 pattern: disable `proposal_versions_guard` as owner inside the rollback.
- **Tariff changes** (AC-2, AC-6, AC-7, AC-11, T11): a new version of a made-up tariff effective today, inside a rollback.
- **Fixture-only states (unreachable through 04's and 05's actions; architect A3 and FR-1 re-proof 2).** Both are built inside `begin … rollback` with the real objects, never by editing rows the guards protect:
  - **Status `voided`:** Staff asks on v1 (below tariff), Super B (fresh) approves; then, as `postgres` with Super A's claims, 04's internal `void_approval(<that request>, 'E2E void: fixture only')` (the `approvals.sql` §14 pattern). v1 is still current, so the view gives `voided`, `send_blocker = approval_needed`, and `mark_proposal_sent` refuses `approval_needed`. The proposal UI test for S-P-VOIDED uses a made-up row of the same shape.
  - **"Version {m} was sent instead":** on a proposal whose v1 is frozen and v2 is a draft at tariff (no carried approval), an approved request for v1 is made through 04's internal `insert_approval_request('price_exception', lead, 'proposal_version', proposal, 1, null, <v1's terms>, …)` as `postgres` with Staff's claims and approved by Super B (fresh). It applies to no current version and was never used. Staff then sends v2: v1's request is voided with "Version 2 was sent instead", with the cancelled note and `APPROVAL_VOIDED`. [Likely] if `insert_approval_request` refuses because v1 is at tariff in its terms, v1 is first saved below tariff before it freezes; the tester settles the exact setup at Stage 3b, still through 04's own functions.
- **§15, the 04 interface:** after all committed checks: non-vacuity (≥ 1 non-null `approval_id` and ≥ 1 non-null `carried_approval_id`), then every non-null `approval_id` and `carried_approval_id` (T6) exists in `approval_requests`, with `target_type = 'proposal_version'`, `target_id` = the version's proposal, `target_version` ≤ the version's number and `decision = 'approved'` at the time it was used (for `approval_id`: `decided_at < sent_at`); then the AC-19 query.
- **`ok` lines** are fixed strings; failures print values.

### Detail: `tests/proposals-race.sh` (T5; two and three real sessions)
Same harness as `approvals-race.sh`: `run.sh`'s `PGHOST`/`PGPORT`, `## tests/proposals-race.sh` under `TESTS_FILE_MARKERS=1`, `ok`/`ERROR:  FAIL` lines, a holding session C with `pg_advisory_lock`, a bounded 10 s `pg_stat_activity` poll that fails with "session B never waited on the lead row lock", and a trap that kills background sessions. Fixtures are found by reason or note in the rows `proposals.sql` leaves.
1. **Send waits for a won or lost close's lock:** C holds the lead `for no key update`; B (staff) calls `mark_proposal_sent`; B is seen waiting; C rolls back; B succeeds (lead `proposal_sent`, next follow-up today + the first plan day).
2. **Send, then won:** A sends and holds; B calls `mark_lead_won` and is seen waiting; A commits; B succeeds; the version is `sent`, the lead `won`.
3. **Won, then send:** A marks the lead won and holds; B calls `mark_proposal_sent` and is seen waiting; A commits; B gets `lead_closed` with the exact text; nothing was sent.
4. **Decision vs a 05 action on the same lead:** P1's request is waiting; A (Super B, fresh) approves it and holds; B sends P2 (at tariff) on the same lead and is seen waiting; A commits; B succeeds. Then the reverse on a fresh pair: A sends P2 and holds; B decides P1 and is seen waiting; A commits; B succeeds. Neither ever gets `40P01`.
5. **Two starts on one proposal:** A starts version n+1 and holds; B starts and is seen waiting; A commits; B gets `draft_exists` naming A's user; exactly one new version.
6. **Two sends of one version:** B gets `already_sent`; exactly one `PROPOSAL_SENT`.
Red first: the setup reads fixtures `proposals.sql` never wrote (`create_proposal` does not exist); the script fails with "proposals-race setup: fixture … not found".

### Detail: unit tests
- **`text.test.ts` (FR-4; a pure function, so the cheapest proof):** one full fixture (two locations, three lines, one below tariff, a contact, a company, a preparer, made-up address, amenities and URLs, made-up terms) whose whole output is compared with a literal expected string (§10.1's template exactly). Then one case per rule: "Hello," without a contact; "for you" without a company; address, amenities, map and photos each left out when empty (no empty labels); no "Availability:" when the note is empty; "Security deposit: None" at ₹0; "1 month", "2 months", "1.5 months"; the GST rate shown only when every line shares it; `{date prepared}` = created date for a draft and an approved version, the sent date for a sent one; the unsent version uses the passed date and a sent one its stored date; `\n` only (no `\r`), no emoji (`\p{Extended_Pictographic}`), and none of `*`, `#`, `` ` ``, `_` added by the function. **Money comes from the view:** the fixture's view totals differ from a naive client sum of per-line GST by one paisa, and the output prints the view's. The {SPACE LINE} constant: **D-3, answered: all three sentences**, exactly "Prices are valid until {valid until}. Space is subject to availability on a first-come, first-served basis and is reserved only once the security deposit is received. A confirmation, purchase order or token payment doesn't reserve space." (`spaceLine()` and inside `proposalText()`).
- **`data.test.ts` (FR-2):** exact request shapes on the fake PostgREST: `useLeadProposals` (one read of `proposal_version_overview` by `lead_id`, ordered as FR-2 says), `useProposal`, `useProposalLines` (by `position`), `usePriceList` (by `location_sort`, `service_sort`), `useProposalRefs` (one `proposals?id=in.(…)&select=id,ref`, and **no** request for an empty list); each mutation's rpc name and exact args; `p_seen_at` is the loaded `updated_at` string unchanged (microseconds and offset kept); at-tariff lines send `price_paise: null` and every line its `tariff_id`; a success invalidates `proposals`, `approvals`, `leads` and `lead_activities`.
- **Seams:** the fake PostgREST (`web/src/fixtures/postgrest.ts`) and `renderSignedIn` (`web/src/fixtures/signed-in.tsx`) are reused; new made-up row builders go in `web/src/fixtures/proposals.ts` (tester-owned). The clipboard is stubbed with `vi.stubGlobal`. No new seam is needed in source: 04 already exported the auth seam.

### Detail: e2e
- **`helpers/proposals.ts`:** `makeRunLead(suffix)` (a plain run-tagged lead owned by the staff fixture, through `rpcAs(staffToken, 'create_lead', …)`); `priceRows()` (the staff token's `proposal_price_list`, HTTP 200; the journey picks one location with two rows it can use, a per-seat row for the below-tariff line, never a hard-coded price); `followupDays()` and `validityDays()` from `settings`; `proposalScope()` (decision 1's watermark and check); date helpers reused from `helpers/approvals.ts` (`pgDateText` for database-built text, the page's `fmtDate` for screen text).
- **Journey (AC-18), `test.describe.serial`, run twice** (staff desktop + super phone; staff phone + super desktop), each on its own run lead:
  1. Staff on the lead page: S-LP-EMPTY-OPEN, then "New proposal".
  2. Two lines at one location; line 1's price = its tariff − ₹500. S-LN-BELOW and S-ED-NEEDS-APPROVAL show. "Save draft" → toast "Draft saved as PR-NNNNN"; the URL becomes `/proposals/{id}`.
  3. No "Send this version" panel and no "Mark as sent" button; and `rpc/mark_proposal_sent` with the staff token is refused with hint `approval_needed` and the exact text (`{deciders}` from `decidersText`).
  4. "Ask for approval" by keyboard only (AC-U4) → toast "Sent to {deciders} for approval"; S-P-WAITING.
  5. Super in its own context at the other size: `/approvals`, the card for this lead shows "Proposal {ref}, version 1" (link to the version) and the C4 line built from the chosen price ("₹500 less per {unit} a month · …"); Approve with a reason, "Confirm it's you" (TOTP) → toast "Approved. E2E Staff can now send proposal {ref}, version 1."; at phone size: no side scroll and Approve ≥ 44 px.
  6. Staff: S-P-APPROVED; the send panel's date defaults to today + `validityDays()`; clipboard permission granted; "Copy text" → S-CT-COPIED; the clipboard text contains the {SPACE LINE} with that date and the offered price, and contains neither "tariff" nor the tariff price.
  7. "Mark as sent" → sheet → "Mark as sent" → toast "Marked as sent. Next follow-up {today + first day}."; S-P-SENT; the lead page's stage track marks "Proposal sent" as the current step, its next follow-up is today + the first day, and History has the exact "marked sent" note.
  8. "Make changes" → "Start version 2" → URL `/proposals/{id}/versions/2`, the `h1` focused, toast "Version 2 started as a draft". Nothing commercial changed, so version 2 carries version 1's approval (T2): badge "Approved" and the S-P-DRAFT-CARRIED panel ("Draft: approved"), with the send panel shown. Then a quantity change and "Save draft" give the S-ED-CARRY-LOST toast and S-P-DRAFT-NEEDS-APPROVAL (no ask; the lead is closed in `afterAll`). This is the one e2e proof of D-2 (answered: carry-over).
  - Phone run adds AC-U6's checks on the card, builder, proposal page and each 05a sheet.
- **`proposals-access.spec.ts` (AC-12, AC-U9; 05a):** the landlord on `/proposals/{id}`, `/proposals/{id}/versions/1` and `/leads/{id}/proposals/new` sees `PageTitle` "Proposal", "Proposals are for the Pulsebay team" and "Go to Home", no `.animate-spin`, and a route listener records no request to any `proposal*` relation; the landlord token gets HTTP 200 and `[]` from the five relations, while the staff token reads that proposal (non-vacuity); `rpc/create_proposal` with the landlord token is refused with "Only the Pulsebay team can prepare proposals." and the staff read count is unchanged. The landlord on `/leads/{id}` still sees "Lead not found" (characterization, unchanged).
- **`proposals-outcomes.spec.ts` (05b):** Flow P (at tariff, no approval) on a run lead: print page in a new tab (S-PR-READY, `th scope="col"`, `document.title`, the {SPACE LINE} box; `window.print` stubbed through `addInitScript` and called once); mark sent; "Accepted" with a note → the lead at "In discussion", S-L-ACCEPTED, "Mark won" opens the WonSheet (Cancel, nothing written). A second proposal: sent, then "Declined" with a lost reason → S-P-DECLINED, the lead still open. A third: a draft discarded → S-P-DISCARDED and the "Proposal {ref} discarded" note. Phone `describe`: no side scroll on the outcome sheets and the printable page. Staff on `/approvals` sees D-6(b)'s copy.
- **Clean-up:** every `describe`'s `afterAll` closes its lead as lost with the staff token (closing any waiting proposal request as no longer needed), then runs `proposalScope()`. Proposals can't be deleted, so run-tagged proposals stay on dev, like 04's requests (decision 2026-12-02). Tests find their rows by this run's lead and proposal ref and never assert absolute counts.
- **Not in e2e** (proved at DB and unit level, because they would need tariff or setting writes on dev, or two editors in one instant): `tariff_changed`, `draft_changed`, carry and void, `below_min_*`, expiry.
- **Smoke (prod-safe; P6):** "3c. no console errors or page errors on /proposals/{a zero uuid}": signed out, it renders the sign-in form, and the write listener records no Supabase write.

### Joins the regression suite / smoke-safe
- **Regression:** every DB check and the race script (PR CI only; never hosted); every unit case; every e2e spec above (PR CI on the local stack, and nightly on dev, where they write made-up run-tagged rows that are never purged); the smoke test.
- **Prod-smoke-safe:** only smoke test 3c. No proposal e2e test is prod-safe: each signs in with fixtures, and most write.
- **For 06:** e2e leaves sent proposals on run-tagged leads on dev, owned by the `@example.test` staff fixture. 06's scheduler must skip them (architecture.md's existing "skip `@example.test` owners" rule covers it; 06's tests should include one).

### Characterization before touching untested code (committed green, before the builder's step)
1. `effect.ts`: the ₹1-net case (AC-15 row). Existing cases unedited.
2. `WithdrawSheet.tsx`: the extension copy (Withdraw row), unless the tester finds at Stage 3b that `LeadFlag.test.tsx` already asserts all of it; then nothing new.
3. `leads` and `lead_overview` column lists (AC-14 row).
4. `LeadDetail.tsx`'s StageSheet: the options it offers today, captured exactly (staff can't pick "Proposal sent"), green before and after; only its helper sentence changes.
5. Already covered and staying unedited: `LeadFlag.test.tsx` and `Extensions.test.tsx` (the extension banner, the Won and Lost sheets' extension line), `ApprovalsPage.test.tsx` (extension cards), `leads.spec.ts`, `landlord.spec.ts`, `leads-flag.spec.ts` (except P8).
   - **Constraint for the builder:** `LeadFlag.test.tsx` renders the whole `LeadDetail` on a fake with no proposal relations, so the new reads answer 404 there. The page must still pass every existing case: the Proposals card shows S-LP-ERROR and nothing else changes. [Likely] green unedited; if a case fails, that is a builder fix, or a proposal to Sankar, never an edit.
   - **Constraint for the builder:** `hosted/speed.spec.ts` (unedited) treats Home as ready when exactly one `<p>` has each of "Overdue follow-ups", "Due today" and "Close or extend". The 05b "My requests" rows must not add another.

### Changes to existing tests (for Sankar's approval; none weakens a check)
| # | File | Change | Why | Why it is equally strict | Part |
|---|---|---|---|---|---|
| P1 | `tests/rls.sql` §1 "the policy set" | Add `('proposals','s')`, `('proposal_versions','s')`, `('proposal_lines','s')`; `n = 40` → `46`; message "… the 46 policies of 00b FR-11, 04 FR-1 and 05 FR-1 …" | FR-1 adds exactly six policies (proven the only failing check) | Still exact set equality on name, table, command, kind and roles with no WITH CHECK; the six added lines are FR-1's, nothing widened. Technical pre-approval applies; listed for the record | a |
| P2 | `tests/db-junit.mjs` `MIN_CHECKS` | 569 → the real count of the first green run after FR-1 (about 725) | The floor must cover the new checks | Only goes up; logic unchanged | a |
| P3 | `tests/tools/db-junit.test.mjs` | Its `MIN_CHECKS` and the "568" literal (lines 401, 412) to the new floor and floor − 1 | Mirrors P2 | Same assertions; only numbers move | a |
| P4 | `tests/tools/fixtures/run-sh/pass.txt`, `short.txt` | Re-captured from that real green run; `short.txt` = `pass.txt` minus one `ok` line | Mirrors P2 (00b and 04's procedure) | Real output; `fixture-hygiene.test.mjs` still scans them | a |
| P5 | `tests/run.sh` | Add `tests/proposals.sql` after `tests/approvals.sql`; call `./tests/proposals-race.sh` after `./tests/approvals-race.sh` | Runs the new checks | Additive; nothing removed, reordered or relaxed; the migration re-run stays last | a |
| P6 | `web/e2e/smoke/smoke.spec.ts` | Append test "3c" | Read-only check of the new route | Additive; tests 1–4, 3b and the write listener untouched | a |
| P7 | `web/src/staff/pages/Home.test.tsx` line 33 and the case at line 132 | `COMING` drops "Proposals" (four cards); the case title "five" → "four"; **one added assertion** in that case: `expect(ps("Proposals")).toHaveLength(0)` | **D-6(a)**: the card goes because proposals ship. Found at Stage 3a: the case filters the page's `<p>` texts through `COMING`, so dropping "Proposals" from the list alone would pass with the old card still on the page | Stricter than before: the same exact list and order, plus the removed card proved absent. Red before the `Home.tsx` change (`expected [ <p> ] to have a length of +0 but got 1`) | a (D-6, Sankar 2026-12-21) |
| P8 | `web/e2e/specs/leads-flag.spec.ts` lines 38 and 159 | `comingCards` drops "Proposals"; the title "five" → "four" | **D-6(a)**; the designer listed only `Home.test.tsx`, but this e2e asserts the same list | Same exact list and count assertion | a (D-6, Sankar 2026-12-21) |
| P9 | `web/src/staff/approvals/ApprovalsPage.test.tsx` line 140 | The S-Q-NOPERM-STAFF sentence → "You can ask for more time on a flagged lead, or for approval of a proposal, from the lead's page. Follow your requests under My requests on Home." | **D-6(b)** (ux §9.6) | Same exact `toContain` on the new sentence; the title, link, no-spinner and no-read assertions unchanged | a (D-6, Sankar 2026-12-21) |
| P11 | `tests/proposals.sql` §0 helper `_pp_pairing()` (§13's AC-13 pairing check) | One new key in its blocker-to-code `case`: `when 'accepted' then 'proposal_accepted'` ("FR-1 amendment I1", item 5) | T13 adds the blocker `accepted`, whose refusal code has a different name; without the key the `else r.send_blocker` branch would want hint `accepted` for `ic` v2 | A new key, nothing removed: every other blocker still maps as before, and the check still requires null ⇔ sending works on every version | a (technical pre-approval, 8c-fix) |

P7–P9 change functional copy; Sankar approved D-6 in 05a on 2026-12-21. P7's added assertion (Stage 3a) only strengthens the case and is listed for the record. P1–P6 are additive or floor updates under the standing technical pre-approval. `CLAUDE.md`'s "≥ 569" and the verifier's floor text follow P2 (orchestrator, as at 04's step 3a). **Not changed:** `approvals.sql`, `approvals-race.sh`, `leads.sql`, `settings.sql`, `foundation.sql`, `grants.sql`, `tests/parity/manifest.sql`, `web/e2e/helpers/parity.ts`, every existing `effect.test.ts` case, the existing `ApprovalsPage.test.tsx` cases except P9, `LeadFlag.test.tsx`, `Extensions.test.tsx`, `leads/data.test.ts`, `leads.spec.ts`, `landlord.spec.ts`, `hosted/speed.spec.ts`, `playwright.config.ts`, `playwright-projects.test.mjs`, `fixtures/users.ts`, `reset.ts`, `run-scope.teardown.ts`.

### Gaps and questions (for the architect, the designer and the planner)
- **A1 (architect).** `send_blocker`'s order differs from `mark_proposal_sent`'s refusal order for a sent version that is no longer current: the view gives `sent` (AC-13 order), the function `version_not_current` (it checks currency first). Both block, so "null exactly when" holds. The test asserts AC-13's order for the view, AC-6's code for the function, and the code mapping only for single-cause fixtures. Confirm this is intended, or align one of them in FR-1 before the build.
  - **Resolved (architect, 2026-12-21; FR-1 b935fe4):** the function now follows the view: `request_proposal_approval`, `mark_proposal_sent` and `discard_proposal_version` check `sent_at` before currency, so a sent, non-current version answers `already_sent`. Tests: the view's order on every fixture; each action's code by the AC-13 pairing on single-cause fixtures, plus the pinned v1-sent / v2-draft case (AC-6, AC-10, AC-13 rows); multi-cause fixtures for the view only.
  - **Decided (architect, 2026-12-21): aligned in FR-1, the function now follows the view.** A sent version answers `already_sent` whether or not it is current: `request_proposal_approval`, `mark_proposal_sent` and `discard_proposal_version` check `sent_at` before `proposal_check_current`. Reason: `already_sent` names who sent it and when, which is the better answer on a stale screen, and the three actions now agree. The view is unchanged. Tests pin: the view's `send_blocker` by AC-13's order on every fixture; each action's code by AC-13's mapping (`sent` → `already_sent`, `not_current` → `version_not_current`, `discarded` → `proposal_discarded`, `waiting` → `approval_waiting_exists`, `lead_closed` and the five readiness causes by the same name) on every fixture, including a sent version that is no longer current (version 1 sent, version 2 a draft: blocker `sent`, all three actions `already_sent`); multi-cause fixtures only for the view, because the function's line checks stop at the first failing line (AC-13). Re-proved (FR-1 "Proof", 2026-12-21).
- **A2 (architect).** The draft JSON allows a note up to 1,000 characters; ux §4.4 caps the field at 500. The DB test uses 1,000/1,001 and the editor test 500. Confirm both limits are intended.
  - **Resolved (architect, 2026-12-21):** 500 in both places (`proposal_write_draft` counts after trimming; the `proposal_version_amounts` check), message "Keep the availability note under 500 characters." (no hint). DB: 500 accepted, 501 non-whitespace refused (AC-2 row); editor: the counter "{n} of 500". Other 1,000 limits unchanged.
  - **Decided (architect, 2026-12-21): 500, the designer's limit, in both places.** No reason found for the database to allow more than the screen: the note goes into the copy text and the printable page, and one limit means one message. FR-1 now checks `length(trim(note)) <= 500` in `proposal_write_draft` ("Keep the availability note under 500 characters.", no hint) and `length(availability_note) <= 500` in the `proposal_version_amounts` check. The DB test uses 500 (accepted) and 501 (refused, non-whitespace characters; the database counts after trimming, the editor counts what's typed). Other 1,000 limits (send note, outcome note, discard reason, ask reason) are unchanged. Re-proved.
- **A3 (architect + designer).** Is status `voided` reachable through the seven actions? With AC-10's discard rule (every unsent version after the latest sent one), the frozen current version whose own approval is voided seems unreachable. The DB check produces it by calling 04's `void_approval` as `postgres` on the current version's approved request (status `voided`, blocker `approval_needed`). If it can't happen in use, say so in the spec; the screens still need a word for it (D-A).
  - **Resolved (architect and designer, 2026-12-21):** confirmed unreachable through 04's and 05's actions; the status stays in the view defensively, and the designer gave it a word, icon and panel (S-P-VOIDED). Built by fixture only ("Detail: DB checks", fixture-only states), as is the unreachable void reason "Version {m} was sent instead".
  - **Decided (architect, 2026-12-21): confirmed unreachable through the seven 05 actions and 04's actions; the status stays, defensively.** Why unreachable: `voided` needs the version to be current and its *own* approval voided. `proposal_settle_approvals` always keeps the current version's applicable approval, so a version's own approval is voided only once a later version is current; discard then removes every unsent version after the latest sent one, so that version is discarded too and never becomes current again; 04's lead-close trigger closes only waiting requests, and `decide_approval` and `withdraw_approval` never void. Why keep it: the view must classify every row it can be given; without the line, a current version with a voided own approval would fall through to `draft` and mislead, while its `send_blocker` correctly says `approval_needed`. A later path (a later migration, or an owner's repair) could produce it, and removing the line would change a proven view for no gain. The tester's fixture (04's `void_approval` called as `postgres` on the current version's approved request; status `voided`, blocker `approval_needed`) is the right check. Reconciliation item 1 is corrected to match. The designer still gives it a word and a panel (D-A); a plain panel is enough, as users should never see it.
- **A4 (architect, minor).** `{deciders}` order: the tests assume the screens sort super admins by name as `other_super_admins` does (as 04).
  - **Resolved (architect, 2026-12-21):** confirmed as in 04: the screens build `{deciders}` with `other_super_admins`' sort key, " or " join and "the other super admin" fallback; the unit tests assert that order.
  - **Decided (architect, 2026-12-21): confirmed, as in 04.** `other_super_admins(caller)` (migration 9, unchanged) joins the active super admins other than the caller with " or ", each as the full name, else the email, sorted by that same display text; with none it gives "the other super admin". The database texts in FR-1 call it directly, and the screens must build `{deciders}` the same way (the same sort key, the same " or " join and fallback) so a screen's text and a database text never disagree.
- **D-A (designer).** Words, icons and panels for statuses `closed` and `voided` (reconciliation item 1). S-P-NO-LONGER-NEEDED covers `closed`'s panel; `voided` has neither a word nor a panel. AC-U2 and the panel tests are blocked on this.
  - **Resolved (designer, 5c41123):** `closed` "Request closed" (`MinusCircle`), `voided` "Approval cancelled" (`Ban`); S-P-NO-LONGER-NEEDED maps to `closed` (with "Ask again" and "Make changes" once reopened); new S-P-VOIDED. Mapped in AC-U2 and the state map.
- **D-B (designer).** A **draft that carries an approval** (T2: an unfrozen draft with a usable carried approval) has status `approved`. Which panel shows (S-P-APPROVED, which says "Copy or print it below…", or S-P-DRAFT-AT-TARIFF), and does the send panel show while it is still an editable draft? The send-panel tests need the answer.
  - **Resolved (designer, 5c41123):** S-P-DRAFT-CARRIED and S-ED-APPROVAL-CARRIED; the send panel shows (saved, no unsaved changes); a commercial change gives S-ED-CARRY-LOST. Mapped in the state map.
- **D-C (designer, planner).** AC-U10 and AC-U12 forbid words in the client text, but the availability note, the standard terms (Settings) and location amenities are staff free text printed as written. The unit test proves the function adds none of the forbidden words; it can't police free text. Confirm that scope, or ask for a check on save.
  - **Resolved (designer, 5c41123):** the bans cover only text the app adds; staff free text prints as written. AC-U10 gains the "tariff in the staff note prints unchanged" case and AC-U12 a note containing "booked"; the availability-note hint is pinned.
- **D-D (planner).** D-6(a) sits in 05b, so between the 05a and 05b merges Home would still list "Proposals" under "Coming in the next releases" while proposals are live. Recommend moving D-6(a) (P7, P8) into 05a; it is a one-line source change.
  - **Resolved (Sankar, 2026-12-21):** D-6 in 05a; P7, P8 and P9 are 05a.
- **D-E (designer vs architect, copy).** Void reasons differ: ux §9.4 has "Replaced by version {m} before it was sent" and "Version {n} was discarded"; FR-1 and AC-8 have "{ref} changed after approval (version {n})", "{ref} version {n} was discarded" and "Proposal {ref} was discarded". The tests follow FR-1 (the text is built in the migration and can't change after a hosted push). Settle at this gate.
  - **Resolved (architect, 2026-12-21; reconciliation item 7):** the designer's wording wins and is in FR-1 (b935fe4, re-proved): "Version {m} changed the prices or terms", "Version {m} started on a changed tariff", "Version {m} was sent instead", "Version {n} was discarded", "The proposal was discarded", and the lead note "Approval for proposal {ref}, version {n} cancelled: {reason}". AC-8's checks are pinned to these. FR-1's `version_not_draft` text ("… marked this version as sent at …") stands over ux §12's template (reconciliation item 7); the tests pin FR-1's text.
  - **Decided (architect, 2026-12-21): the designer's wording wins.** Copy is the designer's, and the void reason is shown text (the 04 queue's "Voided" card and the lead note). The designer's final wording (ux.md §12, commit 5c41123) was applied to FR-1, T2 and AC-8 on 2026-12-21 and re-proved, with a new sha256; the DB checks are written to that wording (five reasons, and the lead note now says "cancelled"). See "Reconciliation with ux.md", item 7.
- **Gate answers (Sankar, 2026-12-21: every recommendation).** The dependent checks are pinned: D-1 (AC-3's ₹47,000 and the per-unit fixed deposit), D-2 (AC-8 carry, S-P-DRAFT-CARRIED, the Make-changes carry sentence, AC-18 step 8), D-3 (the three-sentence {SPACE LINE} in `text.test.ts`), D-4 (rejected and withdrawn stay frozen: AC-5), D-5 (`proposal_accepted`), D-7 (`proposal_expired` for both outcomes), A-1 (one notice per proposal, the longest: AC-3), A-2 (04's notes unchanged: AC-5), D-6 (P7–P9 in 05a). Still open: **Q-S1** (printable page; plan step 5 carries both branches).
- **Step order for the planner:** (1) characterization (green): AC-14 columns, effect ₹1, WithdrawSheet, StageSheet; (2) DB red: `proposals.sql`, `proposals-race.sh`, P1, P5, before FR-1; (3) P2–P4 after FR-1 is green; (4) unit red before each screen group (zero-net and `text.ts` first: pure, cheapest); (5) e2e red before the last 05a UI step, with P6; (6) P7–P9 with the 05a Home and approvals steps (provisional, D-D); (7) 05b: the 05b unit and e2e files, red before its build.

## Proposed architecture changes
No rule changes. The orchestrator applies these on `main` after the merge, with Sankar's OK:
1. **Core entities:** "`proposals` (PR- ref, one lead) → `proposal_versions` (frozen once asked for approval or sent; sent, outcome and discard each written once; read through `proposal_version_overview`) → `proposal_lines` (monthly only; tariff version recorded); approvals through `approval_requests` (one per version, carried while nothing commercial changes, voided when unusable)".
2. **Decision log:** "2026-12-11 | Proposals: three guarded tables; content frozen at the first ask or send; status and send blockers derived in a view; deviations and 04 terms stored by the database at each save; an approval carried to a version with identical commercial terms, and voided once it can no longer be used and was never used to send; the period rule in 05's tables, not in 04's terms check; no FK into `approval_requests`; views dropped and re-made | Matches PRD §4.3 (a change cancels an approval) and intent Q5/Q9 (validity and note changes need no approval); keeps every 04 check unedited; one lock order | 05".
3. **Known debt, `lead_overview` row: generalise the rule.** "No migration may change the column list of a view that an earlier migration made with `create or replace` (the earlier migration's re-run fails). From 05 on, a feature's own views are `drop view if exists` + `create view` in its migration, with their grants after, and no view may be built on another feature's view."
4. **Known debt, "Version guard and audit triggers" row:** add the proposal guards (proposals frozen; version content frozen at the first ask or send; lifecycle groups written once; lines of frozen or discarded versions fixed; no delete or truncate).
5. **Known debt, new low row:** "No foreign key into `approval_requests`: 04's DB check expects its guard to refuse a truncate, and an FK makes Postgres refuse first. References to requests are plain `uuid`s written only by definer functions, with a DB check that each exists."
6. **Known debt, new low row:** "Draft saves replace a version's lines, so each save adds one audit row per old and new line. Revisit if `audit_events` grows fast (check at the R1a review)."

7. **Known debt, new low row (Stage 5 nit N1, 2026-12-23):** "A tariff whose notice is over 24 months or whose minimum commitment is over 120 months can be saved in Settings, but a proposal line priced on it fails `proposal_version_amounts` with Postgres's raw check-violation message (no hint) instead of a coded refusal. No such tariff exists. Fix in the next migration that touches tariffs or proposals: cap `set_tariff` to the proposal ranges, or a coded refusal in `proposal_write_draft`."
8. **Decision log, appended to item 2's 05 row (or its own row):** "2026-12-23 | Accepted is final for the whole proposal: save, ask and send refuse `proposal_accepted` once any version is accepted; the view's send blocker says `accepted`; later versions are not discarded automatically | D-5 enforced on every path (Stage 5 finding I1) without adding a step for staff; a waiting request can't be voided by 04 | 05".

## Risks & areas of concern
- **[Likely] Size.** About 3 weeks as one feature (see the size check). Recommended split below.
- **[Certain] Copy lives in the migration.** The designer's notes and refusal texts are built in FR-1. A wording change after a hosted push needs a new migration that re-creates the function. Settle the wording at this gate. The hint codes keep the screens independent of wording.
- **[Likely] The carry-and-void rules are the subtlest part.** They are covered by the smoke run and need full DB checks: note-only carry, any commercial change voiding an unused approval, a used approval never voided, and a discard returning to the latest sent version (whose approval, used to send it, is never voided; a current version with a voided own approval can't be reached, gap A3).
- **[Certain] Location details aren't snapshotted.** Prices, tariff versions, terms text, availability note, deposit, notice and term are frozen with the version. The location's address, amenities and links are read live, so an old version's printable page shows today's address. Acceptable for R1a (addresses rarely change); snapshot them in 1c with agreements if needed.
- **[Likely] A copied version needs every line to be priced today.** If a service stops being offered at a location, "Make changes" is refused with `line_not_offered`, and staff start a new proposal. This is rare.
- **[Certain] Outcomes can't be undone.** A wrong "accepted" stays; D-5 then blocks new versions of that proposal, so staff start a new proposal. This is consistent with append-only history.
- **[Likely] Draft lines churn the audit log** (proposed change 6).
- **[Uncertain] PRD text not read directly** (source note). If §6.3 or the ProposalVersion row differs from the intent's quotes, the orchestrator flags it before the gate.
- **Timeline ties:** a send note and a void note in one transaction share `now()`, so their order is arbitrary. This is cosmetic, as in 04.
- **Dev parity** differs from `main` between the FR-5 push and the merge (or the reverse). Kept to one day (FR-5).

## Out of scope
- Proposal emails, the follow-up actions and expiry reminders (06). Branded PDFs (Phase 2).
- Short-term services in proposals; live availability; any reservation (Q5: space is reserved only once the deposit is received, from R1c).
- Approval types for minimum quantity or term (Q4); per-proposal terms text (Q9); approving with changes.
- Changing 04's functions, notes, `approval_overview` or `check_approval_terms` (T3, T8).
- `service_role` grants (T7), new settings keys, and `leads` or `lead_overview` columns.
- Capping `add_working_days` (architecture.md debt; 05 doesn't touch working days, so it is still due by 06).

## Questions for Sankar (functional only)
**Answered at the Stage 2 gate, 2026-12-21: Sankar approved every recommendation below** (D-1 offered rent with a fixed deposit per unit, D-2 carry-over, D-4 frozen, D-5 refused, D-7 both outcomes refused, A-1 confirmed, A-2 kept), plus the designer's D-3 (third availability sentence, FR-4 client text only) and D-6 (a) and (b) in 05a, and the 05a/05b split. FR-1 already builds every answer; it is unchanged (sha256 `121bd29d…d4b0`).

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
