# Intent: Proposals (05)
Author: Sankar (drafted by sdlc-planner) · Status: approved (Sankar, 2026-12-11) · Date: 2026-12-11
Roadmap item: 05-proposals · Release: R1a · Moves product metric: M3 (sent proposals that start the day 2, 5, 10 and 20 follow-up plan); also closes the R1a acceptance rule "no below-tariff proposal goes out without approval"

Sources: the repo (migrations 3, 4 and 9; 04's intent and spec, including its "05 interface" and the Stage 5 notes N7 and N8), and the PRD v1.2 facts that 04's intent quotes. The PRD v1.2 itself (Claude Docs) wasn't reachable from this session, so the orchestrator should check the questions below against PRD §4.3 and §6.3 before Sankar sees them, as was done for 04.

## Problem
Proposals are the step where a lead turns into a price, and today that step happens entirely outside the system.

1. **Prices go out with no check.** Staff work out a quote by hand from the tariff and send it from their own inbox or WhatsApp. Nothing stops a price below tariff, a smaller deposit or a shorter notice period, and nothing records who agreed to it or why (product.md, core problem). R1a is accepted only when "no below-tariff proposal goes out without approval" (PRD v1.2, R1a acceptance). 04 built the approval queue, but nothing can raise a price request yet.
2. **Follow-ups after a proposal depend on memory.** Settings already hold the follow-up plan (days 2, 5, 10 and 20 after sending) and a 30-day validity, but nothing uses them, because the system never learns that a proposal was sent. M3 can't be measured.
3. **The lead stage "Proposal sent" can't be reached.** Since 03 it is "set when a proposal is sent from Command Centre (coming next)" (`LeadDetail.tsx`; `set_lead_stage` refuses it). So the pipeline has a dead column, and a lead that has had a quote looks the same as one that hasn't.
4. **No record of what was offered.** When a client comes back weeks later, nobody can see which prices, deposit, notice and validity were quoted, or on which tariff version. Tariff screen copy already promises "proposals … keep the version they were priced on".

Cost today: none yet (pre-launch, made-up data). Without 05, though, R1a can't be accepted, and 06's proposal follow-ups have nothing to run on.

## Proposed outcome
A staff user builds a proposal for an open lead from the current tariffs, gets approval when the terms are below tariff, marks it sent, and the follow-up plan starts.

- **Builder from tariffs.** Pick location(s) and service(s); each line starts at the current tariff price for that location (the location's own price, else the all-locations price), with the quantity from the lead. The deposit and notice start from the tariff. The proposal records which tariff version each line was priced on.
- **Versions.** A proposal has numbered versions. A draft can be edited; once a version is sent (or sent for approval), it is frozen, and any change starts a new version. Older versions stay readable (principle 3).
- **Validity and availability note.** Each version has a "valid until" date, defaulting to `proposal_validity_days` (30) from the day it is sent, and a free-text availability note (for example "6 seats free from 1 February; subject to availability on confirmation").
- **Approval through 04.** If any line is below tariff, the deposit differs from the tariff, or the notice is shorter, the version needs approval before it can be marked sent. Staff ask from the proposal with a reason, and 04's queue shows the request with its commercial effect and the proposal reference. A rejection returns it to the owner with the reason (PRD v1.2 §6.3). Any change to a priced line, the deposit or a commercial clause after approval cancels the approval (PRD v1.2 §4.3, via 04's `void_approval`).
- **Copy or print.** Proposal emails wait for 06's outbox. Until then, each version offers "Copy text" (plain text ready to paste into an email or WhatsApp) and a printable page (the browser's print or Save as PDF). There is no generated PDF file (branded PDFs are Phase 2).
- **Mark as sent.** Staff mark a version sent once they have sent it themselves. That moves the lead to "Proposal sent", records the send date, sets the valid-until date, and starts the follow-up plan (see question 6).
- **Outcomes.** A sent proposal ends as accepted, declined (with a reason), or expired (worked out from the valid-until date, never typed: principle 2). An outcome note goes into the lead's history.
- **Lead page.** A "Proposals" card lists the lead's proposals, their latest version, status and valid-until date.
- **Carried in from 04:**
  - **"Overall: same as tariff"** (Sankar, 2026-12-10). When a price request's lines net to exactly zero, the approval card's Overall line reads "Overall: same as tariff" instead of today's "₹0 less … (0%)". This is a spec case, a tester case in `web/src/staff/approvals/effect.test.ts`, and a builder change in `web/src/staff/approvals/effect.ts`.
  - **N7:** the withdraw sheet's copy is about extensions only; 05 adds the wording for withdrawing a price, deposit or notice request.
  - **N8:** `void_approval` has no permission check of its own; 05 calls it only from its own `require()`-guarded `security definer` function and keeps the lead-first lock order (04 spec T8).
  - 04's display slots: the "Proposal {ref}, version {n}" line on approval cards, and a "Voided" status word.

## Users & systems affected
- **Staff:** build, ask for approval, copy or print, mark sent, record outcomes (see question 1 for who may act on whose lead).
- **Super admins (Sankar, Raja):** everything staff can do; they decide proposal requests in 04's queue, now with real price, deposit and notice requests.
- **Landlords:** no change. They never see leads, proposals or prices.
- **Client contacts:** none in R1a. They receive what staff paste or print.
- **Systems affected:**
  - one new migration (needs the schema lock): proposal tables (proposals, versions, lines; names are the architect's), the write functions, RLS, the `PROPOSAL_APPROVED` trigger on `approval_requests`, and the lead stage move;
  - `approval_requests` constraints only if the architect decides the DB enforces "every line shares a period" (see "Technical points");
  - screens: `web/src/staff/leads/LeadDetail.tsx` (Proposals card), a new proposal editor and printable page, `web/src/staff/approvals/*` (proposal line on cards, Voided word, withdraw copy, `effect.ts`), routes in `web/src/main.tsx`;
  - tests: DB checks, unit tests, e2e at desktop and phone size; 00b's parity reference and the DB check-count floor pick up the new objects.

## Success metrics
Checked before the feature closes. The product is pre-launch, so there is no baseline.
1. **M3, from day one.** DB checks prove that every version marked sent stores its follow-up plan (the days from `followup_days_after_proposal` at the time of sending, so a later settings change doesn't rewrite it) and sets the lead's next follow-up to the first plan date. A query over sent versions returns 100%. 06 then turns the plan into action items.
2. **R1a acceptance rule.** DB checks prove that a version with any line below tariff, a different deposit or a shorter notice can't be marked sent without a live approval for that exact version, and that a void, a rejection or a withdrawal blocks sending again.
3. **History is kept.** DB checks prove that a sent or submitted version can't be edited or deleted, that every line keeps its tariff version and prices, and that a later tariff change doesn't alter any saved version.
4. **The stage moves itself.** DB checks prove that marking a version sent moves the lead to "Proposal sent", that staff still can't pick that stage by hand, and that an outcome writes a lead-history note.
5. **End to end.** In an e2e test at desktop size, a staff user builds a two-line proposal with one line below tariff, asks for approval, and can't mark it sent. A super admin approves it at phone size, and the card shows the proposal reference and commercial effect. The staff user copies the text, marks it sent, and sees the lead at "Proposal sent" with the day-2 follow-up. Editing it afterwards starts version 2.
6. **Zero-net copy.** A unit test proves "Overall: same as tariff" when price lines net to zero, and the existing `effect.test.ts` cases still pass unedited.
7. **After launch (reported at the R1a review, not a close-out gate):**
   - 0 leads quoted outside Command Centre (spot check against inbox quotes for one month);
   - median time from a lead's creation to its first proposal sent, as a baseline for later releases.
8. **No regressions.** The full suite stays green, with no test edited to make it pass. Every migration still runs twice, and the PR CI median stays at 10 minutes or less.

## Constraints
- **Size.** This is the largest R1a item (about 2 weeks). It fits only with the trims under "Out of scope". If the spec grows past 2 weeks, the planner's fallback split is 05a (builder, versions, approval, mark sent, stage and follow-up start) and 05b (outcomes, printable page), with 05a alone enough to accept R1a's approval rule.
- **Schema lock.** 05 adds tables. On `main`, roadmap.md still shows 04 holding the lock ("claimed 2026-12-10"), although 04 has merged. Request: the orchestrator releases 04's lock and gives it to 05 ("proposal tables and approval link") on `main`, with Sankar's OK, before Stage 2's migration work.
- **04's interface is fixed** (04 spec, "05 interface"): one request per version through `insert_approval_request`, `terms` carrying every deviation, the type picked as price, else deposit, else notice; the check `approved_request_for('proposal_version', …)`; `proposal_versions.approval_id`; `void_approval` only from a `require()`-guarded function (N8); lead-first lock order (T8); no new grants on 04's internal functions.
- **The `lead_overview` column freeze** (04 spec, proposed architecture change 4): 05 must not add columns to `lead_overview` or `leads`. Any per-lead proposal fact goes in a separate view.
- **No email** from the app in 05 (06's outbox, with its `.test` guard). No server-side PDF.
- **Existing rules apply:** writes only through `security definer` functions with `require()`; restrictive `aal2` on every new table; money in paise; India dates; append-only history; plain-English copy; empty, loading and error states on every list; no colour-only meaning; the builder and approval screens work on phones.
- **Fixtures:** made-up names and `@example.test` emails only. No data-writing test against prod.
- **Owner actions (Sankar):** the schema-lock OK on `main`; the merge OK. Dev `supabase db push --remote` after merge is covered by the standing dev pre-approval.

## Behaviour that must not change
- Two-step sign-in, the fresh-code check and the 60-minute idle sign-out.
- **Lead rules:** every open lead has an owner and a next follow-up date; the duplicate check; append-only activity history; staff can't set "Proposal sent" by hand; Won, Lost and Reopen work as today.
- **04's queue:** extension requests, decisions, withdrawals and the won/lost close behave exactly as today; existing `effect.test.ts` cases still pass (only the zero-net case changes).
- **Tariffs and billing models** stay versioned and are never edited. A proposal never changes a tariff, and a tariff change never changes a saved proposal.
- Super-admin team management and the audit log. Landlords never see leads, proposals, settings, prices or KYC.

## Out of scope
- Proposal emails, the day 2/5/10/20 follow-up actions themselves, and reminders before expiry (06).
- Branded PDF files and commission reports (Phase 2).
- Live seat or cabin availability (product non-goal). The availability note is free text.
- Turning an accepted proposal into a customer or subscription (R1b and R1c). Accepting doesn't mark the lead won by itself (see question 7).
- Short-term bookings (meeting rooms, day passes) in proposals (see question 3).
- Approving with changes, partial approvals, or editing a request (as in 04).
- Clause editing beyond the standard terms text and the availability note (see question 9).
- Client-facing links or e-sign.

## Settled by PRD v1.2 or earlier decisions (no longer questions)
- **What needs approval:** a price below tariff and a deposit that differs from the tariff (PRD v1.2 §4.3); "Any line below tariff makes the proposal a price exception" (§6.3). A notice shorter than the tariff also needs approval, as part of the proposal approval (04 intent Q8, confirmed 2026-12-10).
- **What an approval covers:** one version of one proposal at the approved amounts. Any later change to a priced line, the deposit or a commercial clause cancels it (§4.3).
- **A rejected request:** the version can't be sent until approved; rejection returns it to the owner with the reason (§6.3).
- **Who decides:** either super admin, never the requester (04 Q1 and spec Q7).
- **Zero-net Overall line:** "Overall: same as tariff" (Sankar, 2026-12-10).

## Questions for Sankar

> **Answered at the intent gate (Sankar, 2026-12-11): "yes, deposit rule, and confirm the rest".** Every recommendation below is accepted as written, with Q5's space rule as amended (deposit only). 05 takes the schema lock.
These are the functional decisions left open. Each has a recommendation, so you can simply confirm it. Questions 1, 4, 6 and 7 matter most.

1. **Who can build and send a proposal?**
   - **Recommend:** any staff user (or super admin) on any open lead, as with extension requests in 04; the proposal records who prepared it, and the copy text is signed by that person. Landlords never.
   - Alternative: only the lead's owner (and super admins). Tighter, but blocks cover when the owner is away.
2. **One proposal per lead, or several?** A client may want to compare two locations.
   - **Recommend:** several proposals per lead are allowed, each with its own versions. The lines of one proposal are taken together (one total); alternatives, such as a second location, are a separate proposal.
   - Alternative: one proposal per lead with alternatives inside it. Harder to total and to approve.
3. **Which services can go on a proposal?**
   - **Recommend:** long-term services only, priced per month, so every line shares the "month" period (this also answers 04's open point for the Overall line). Short-term bookings stay on short-term enquiries.
4. **Minimum quantity and minimum commitment on the tariff.** Tariffs carry `min_quantity` and `min_commitment_months`, and 04 has no approval type for them.
   - **Recommend:** shown on the proposal and enforced: a line can't go below the tariff's minimum quantity, and the proposal's term can't be shorter than its minimum commitment. To go below, change the tariff (or ask for an approval type in a later release).
   - Alternative: allow it with a warning and no approval. Faster for staff, but an unchecked commercial concession.
5. **Validity.**
   - **Recommend:** "valid until" defaults to the send date plus `proposal_validity_days` (30). Staff can change it before sending, to any date from tomorrow up to 120 days ahead. Changing the date on a sent version starts a new version with no approval needed, unless prices, deposit or notice also change.
   - A version past its date shows "Expired" and can't be marked accepted; staff send a new version instead (it re-prices from the current tariff).
   - **Sankar, 2026-12-11:** the 30-day validity holds the **price only, not the space**. **Space is reserved only once the security deposit is received**; until then every proposal is subject to availability, first come, first served, and the same space may be offered to several clients at once. A confirmation, purchase order or token does not reserve space. The copy text and printable page must say so (a fixed line next to the valid-until date, not editable per proposal), and no screen may suggest that a sent or accepted proposal reserves space. 05 records no reservation: "Accepted" means the client agreed to price and terms only; deposit receipts (and any "reserved" state tied to them) come in R1c.
6. **What "sent" does to the follow-up date (M3).**
   - **Recommend:** marking a version sent sets the lead's next follow-up to the first plan day (send date + 2 calendar days, per the Settings hint "Days after sending"), replacing whatever date was there, and stores the whole plan (2, 5, 10, 20) on the version for 06. Sending a new version restarts the plan from its own send date.
   - Open point inside this: calendar days (as the Settings hint says) or working days (as the first-contact rule uses)? **Recommend calendar days**, matching the existing hint.
7. **Outcomes and the lead stage.**
   - **Recommend:**
     - **Accepted:** recorded on the version with a note; the lead moves to "In discussion" and the page offers "Mark won". Won stays a separate, deliberate action, because R1b adds customer creation at that point.
     - **Declined:** needs a reason from the existing lost-reasons list plus a note; the lead moves to "In discussion" and stays open (the owner closes it as lost if it is over).
     - **Expired:** worked out from the date, not typed; no stage change.
     - Sending a new version of any proposal moves the lead back to "Proposal sent" (from "In discussion" too).
   - Alternative: "Accepted" marks the lead won automatically. Saves a click, but mixes a quote outcome with the customer start.
8. **What goes into the copy text and the printable page?**
   - **Recommend:** the lead's contact name and company; for each location its name, address, amenities, map and photo links; each line (service, quantity, price per unit a month, excluding GST); the monthly total, GST at the tariff rate and the total including GST; the deposit and notice; the valid-until date; the availability note; the standard terms (`proposal_terms`); the preparer's name. Pulsebay's name at the top, no logo artwork or entity details (branded PDFs are Phase 2).
   - No internal facts appear: never the tariff price next to a lower price, the approval, or the reason.
   - Must include (Sankar, 2026-12-11, Q5): "Prices are valid until {date}. Space is subject to availability on a first-come, first-served basis and is reserved only once the security deposit is received." (designer finalises wording.)
9. **Which "commercial clauses" can staff change?** §4.3 says a clause change cancels an approval.
   - **Recommend:** in R1a the only editable clause is the availability note; the standard terms come from Settings and can't be edited per proposal. A changed availability note doesn't need approval but starts a new version if the version was already submitted or sent. (If you want per-proposal terms, they would need approval too, and 05 grows.)
10. **Withdrawing and cancelling.**
    - **Recommend:** the requester or a super admin can withdraw a waiting proposal request (as in 04, with a reason), which returns the version to draft. A sent proposal can't be unsent; it ends with an outcome or by expiring. A draft that was never sent can be discarded; it stays in the history as "Discarded".

## Technical points for the architect (not decided here)
- **Schema lock** for 05, moved from 04 on `main` with Sankar's OK.
- **Tables:** proposal, version and line design; frozen-after-submit enforcement (guard trigger, as for tariffs and `approval_requests`); the PR- (or similar) reference sequence; where the follow-up plan and send date live; how "expired" and "superseded" are worked out in a view.
- **"Every line shares a period"** (carried from 04, Sankar 2026-12-10): decide whether the DB enforces it, in 05's own proposal checks, in `check_approval_terms` (a constraint change on 04's function, needing a new migration), or both. If question 3 is answered as recommended, every line's period is "month".
- **Approval link:** raising one request per version with full `terms` (lines, deposit, notice); `approval_id` on the version from `approved_request_for`; voiding on change (N8: only from a `require()`-guarded `security definer` function, never granted to API roles, with a DB check); `PROPOSAL_APPROVED` through an `after update of decision` trigger; lead-first lock order (T8) in every function that writes both.
- **Lead stage:** moving to `proposal_sent` and `in_discussion` from 05's functions without changing `set_lead_stage`'s refusal; next follow-up set in the same transaction; the `lead_overview` column freeze (per-lead proposal facts in a separate view if needed).
- **Tariff resolution:** the location's own price over the all-locations price, for the version effective on the pricing date; deposit (months or fixed) turned into paise; notice in months (`numeric(4,1)` on tariffs, whole or decimal in 04's terms).
- **Withdraw copy (N7)** and the 04 card's proposal line: the designer's wording, the architect's data.
- **RLS:** restrictive `aal2`, staff-only read, no landlord access, no browser writes; no `service_role` access unless the e2e harness needs it (explicit grant plus a DB check). Update the parity reference, `tests/rls.sql`'s policy count and `tests/grants.sql` equally strictly.
- **Events:** `PROPOSAL_SENT`, `PROPOSAL_APPROVED`, outcome events; the data 06 needs (send date, plan days, valid-until, lead id).
- **Speed:** the lead page and the queue stay within NFR-02 at the nightly volume.
