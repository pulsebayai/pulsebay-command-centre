# Intent: Approvals queue (04)
Author: Sankar (drafted by sdlc-planner) · Status: approved · Date: 2026-12-09 · Approved by Sankar 2026-12-10 (all 9 recommendations confirmed)
Roadmap item: 04-approvals-queue · Release: R1a · Moves product metric: M1 (indirectly: a flagged lead gets a decision instead of staying flagged), and it is the approval gate that 05 needs for M3

Sources: the repo, plus PRD v1.2 facts read from Claude Docs by the orchestrator (quoted as "PRD v1.2 §…").

## Problem
Some decisions belong only to Sankar and Raja, and the system has nowhere to ask for them or record them.

1. **Prices below tariff go out without approval** (product.md, core problem). Staff quote by hand, and nothing records who agreed to a lower price or a different deposit, or why. The tariff screen already says "Deposits and notice follow the tariff unless Sankar or Raja approve otherwise". R1a is accepted only when "no below-tariff proposal goes out without approval" (PRD v1.2, R1a acceptance), and 05 can't meet that without an approval step.
2. **Flagged leads can only be closed.** Since 03, a lead is flagged "Close or extend" after 4 unanswered attempts or 30 days of silence (`lead_overview.close_or_extend`). The PRD says "It never closes automatically: the owner closes it with a lost reason, or a super admin approves an extension" (PRD v1.2 §6.2). There is no extension yet, so a lead worth keeping stays flagged for good, and Home's "Close or extend" count stops meaning anything.

The PRD names the risk "Approvals slow down deals". Its mitigation: instant approval emails, approvals on the phone dashboard, and either founder can approve (PRD v1.2, risk table).

Cost today: none so far (pre-launch, made-up data). Without 04, though, 05 can't ship and the close-or-extend rule is only half built.

## Proposed outcome
There is one Approvals queue, and both super admins see it (PRD v1.2 §6.1, §4.3).

- **Generic request record**, following the PRD's ApprovalRequest: approval_id, type, target record and version, approved amounts, requested_by, reason, commercial effect, decided_by, decision, decided_at and voided_at. A request is voided when the approved version changes. 04 builds the record and the queue so that later types plug in without needing a new queue.
- **Lead extension, end to end:**
  - A staff user asks from a flagged lead and gives a reason.
  - Sankar or Raja approves it, or rejects it.
  - Once approved, the flag clears for the agreed period.
- **Price exception and deposit change** (both in R1a scope, because proposals carry prices and a deposit; PRD v1.2 §4.3):
  - These two types are defined in the schema, with a "commercial effect" such as "₹4,000 → ₹3,500 per seat, 12.5% below tariff" (PRD v1.2 §6.1).
  - 05 connects them to proposal versions (see question 7).
- **The queue (super admins only):**
  - Waiting requests, oldest first. Each shows the request, the reason, the requester and the commercial effect (PRD v1.2 §6.1).
  - Each request can be approved or rejected, with a reason.
  - A history of past decisions.
- **Requester's view:** the request's status and the decision reason on the lead page, plus a "My requests" tile on Home.
- **Audit:** the audit log records every request and every decision (PRD v1.2, data model). Decisions can't be edited, and each one also appears in the lead's activity history.
- **Phones:** the queue works on phones (PRD v1.2 §6.1, NFR).

## Users & systems affected
- **Super admins (Sankar, Raja):** either one can approve (PRD v1.2 §4.3). They get a new queue page and a Home tile.
- **Staff:** they raise requests and see the outcomes. Staff "can't approve anything in 4.3" (PRD v1.2 §4.3).
- **Landlords:** no change. They never see requests, leads or prices.
- **Systems affected:**
  - one new migration: the request table, the request and decision functions, and RLS;
  - `lead_overview`, so that the flag respects an approved extension. The view is `select l.*`, so it may have to be recreated in the same migration (known debt);
  - the screens: `web/src/staff/leads/LeadDetail.tsx`, `web/src/staff/pages/Home.tsx`, a new approvals page and a navigation entry;
  - tests: DB checks, unit tests and e2e;
  - 00b's parity reference and the DB check-count floor, which pick up the new objects.

## Success metrics
These are checked before the feature closes. The product is pre-launch, so there is no baseline.
1. **Nothing is decided without a trace.** DB checks prove that:
   - every request has a requester, a reason and a time;
   - every decision has a decider, a time and a reason;
   - decisions can't be edited or deleted;
   - staff and landlords can't decide anything;
   - the rules from questions 1 and 6 hold.
2. **The flag means something.** DB checks prove that:
   - a flagged lead with an approved extension isn't flagged until the extension ends;
   - it is flagged again after that if it is still silent;
   - a rejected or withdrawn request leaves it flagged.
3. **Ready for 05.** The request record holds every PRD field (type, target and version, approved amounts, commercial effect, voided_at). A DB check proves that a voided approval no longer counts. 05's spec can rely on one documented check: "is this version approved?"
4. **End to end.** In an e2e test, a staff user requests an extension, a super admin rejects it with a reason, and the staff user sees the reason. A second request is then approved, and the flag clears. The test runs at desktop size and at phone size.
5. **After launch (reported at the R1a review, not a close-out gate):**
   - the median time from request to decision is under 1 working day;
   - no open lead stays flagged for more than 5 working days without being closed, extended or having a request waiting.
6. **No regressions.** The full suite stays green, with no test edited to make it pass. Every migration still runs twice, and the PR CI median stays at 10 minutes or less.

## Constraints
- **Schema lock.** 04 adds a table. roadmap.md still lists 00b as holding the lock, and 00b has merged, so the orchestrator moves the lock to 04 on `main` once Sankar OKs it.
- **Size** (estimate):
  - about 1.5 weeks with question 7 answered (b): table, functions and DB checks take 3–4 days; the queue, lead-page panel and Home tiles take 3 days; e2e and the phone layout take 1–2 days;
  - about 2 weeks with (a).
- **05 and 06 must fit without rework:**
  - 05 stores an approval reference on each proposal version, and it raises `PROPOSAL_APPROVED` (PRD v1.2 §6.3, data model).
  - 06 sends the "Approval request" and "Approval decided" emails (PRD v1.2, email table). Until 06 there is no email, only in-app signals. That fits the sequence, because 06 is also in R1a.
- **Existing rules apply:**
  - every write goes through `security definer` functions with `require()`;
  - every new table gets the restrictive `aal2` policy;
  - money is in paise, and dates are India dates;
  - history is append-only;
  - copy is plain English, every list has empty, loading and error states, and nothing relies on colour alone.
- **Fixtures:** made-up names and `@example.test` emails only. No data-writing test ever runs against prod.
- **Owner actions (Sankar):**
  - the schema-lock OK on `main`;
  - `supabase db push --remote` on dev after Stage 5;
  - the merge OK.

## Behaviour that must not change
- Two-step sign-in, the fresh-code check and the 60-minute idle sign-out.
- **Lead rules:**
  - every open lead has an owner and a next follow-up date;
  - the duplicate check;
  - append-only activity history;
  - the flag never closes a lead by itself.
- Staff can still close a flagged lead as lost, with a reason and without any approval. They can still log attempts on it and move its follow-ups.
- The close-or-extend thresholds stay as set in Settings. A lead without an approved extension is flagged exactly as it is today.
- Tariffs and billing models stay versioned and are never edited. An approval never changes a tariff.
- Super-admin team management and the audit log. Landlords never see leads, settings, prices or KYC.

## Out of scope
- Proposals, and the link from a proposal version to its approval (05).
- Every email, including the instant approval email and the decision email (06's outbox). The same goes for escalation timers (06's scheduler); 04 only shows how long a request has been waiting.
- Deposit deferral or waiver, KYC exceptions, commercial clause edits, and activation or exit exceptions, which come in 1b and 1c (PRD v1.2 §4.3). The record allows them to be added later.
- Editing a request after it has been sent. Instead, the requester withdraws it and sends a new one.
- Approving with changes: a decision is approve or reject only.

## Settled by PRD v1.2 (no longer questions)
- **Who approves:** "Approval requests show up in both super admins' approval queue, and either can approve" (§4.3). Staff can't approve anything (§4.3).
- **A rejected price exception:** "it can't be sent until Sankar or Raja approves. Rejection returns it to the owner with the reason" (§6.3).
- **What a price approval covers:** "one version of one proposal or subscription at the approved amounts. Any later change to a priced line, the deposit or a commercial clause cancels it, and a new approval is needed" (§4.3). So there is no lead-wide allowance, and approvers can't change the terms.
- **What needs approval in R1a:** a price below tariff, and a deposit that differs from the tariff default (§4.3). "Any line below tariff makes the proposal a price exception" (§6.3).
- **Notifications:** email for new requests and decisions (email table), delivered by 06. Until then, signals are in-app only.

## Questions for Sankar (answered 2026-12-10: every recommendation confirmed as written)
These are the functional decisions the PRD leaves open. Each one has a recommendation, so you can simply confirm it.

1. **Can a super admin approve their own request?** For example, Raja wants a lower price on a lead he owns.
   - **Recommend: no.** The other super admin decides it, and the request waits if they are away.
   - The alternative is "approved by self" with a reason. It is faster, but nobody checks it.
2. **Rejecting an extension, and reasons on every decision.** The PRD asks for a reason when a price is approved or rejected (§4.3), but doesn't say so for extensions.
   - **Recommend: every approve and every reject carries a reason**, for all types.
   - A rejected extension leaves the lead flagged. The owner then closes it, or asks again with a new reason. There is no limit on asking again, and the history keeps every attempt.
3. **What happens to a request nobody answers?** **Recommend:**
   - It never approves itself and never expires.
   - It shows how long it has been waiting. After 3 working days (the existing `escalation_working_days` setting), it is marked overdue in the queue and on Home.
   - If the lead is won or lost while a request is waiting, the request closes as "no longer needed".
4. **How long does an approved extension last?** **Recommend:**
   - The requester proposes an end date up to 30 days ahead (the `close_or_extend_silent_days` setting). The approver approves it or rejects it.
   - Until that date the lead isn't flagged, and unanswered attempts are counted again from the approval date.
   - The lead still needs a next follow-up date.
   - Extensions are unlimited, and the lead page shows how many the lead has had.
5. **Who sees a request's status?** **Recommend:**
   - All staff see requests and decisions on the lead's page. All staff can already see all leads.
   - The queue page, and the approve and reject buttons, are for super admins only.
   - The requester gets a "My requests" tile on Home.
   - Super admins get a "Waiting for your approval (n)" tile and a count in the navigation.
   - Landlords see nothing.
6. **Must an approver re-enter the authenticator code?** **Recommend: yes, for every approve and every reject.** This is the same 10-minute rule as inviting people. On a phone it means entering the code once per 10 minutes.
7. **Price exceptions and deposit changes before 05 exists?** The PRD ties a price approval to a proposal version (§4.3), and proposal versions only arrive with 05.
   - (a) A stand-alone request on the lead page now, which 05 later replaces. It would need its own rules for when an approval stops counting, which goes against §4.3.
   - (b) 04 builds the generic queue and record with lead extensions working end to end. The price-exception and deposit-change types are defined in the schema, and their commercial-effect display is built and tested with made-up data. 05 connects them to proposal versions.
   - **Recommend (b).** It follows §4.3 exactly, keeps 04 at about 1.5 weeks, and 05 inherits a tested queue. Until 05, quotes made by hand stay outside the system, as they are today.
8. **Notice period.** §4.3 names prices and deposits, but not notice. The tariff screen says notice "follows the tariff unless Sankar or Raja approve otherwise".
   - Should a notice period shorter than the tariff's also need approval?
   - **Recommend: yes, as part of 05's proposal approval**, so 04 only adds it as an allowed type. If you'd rather leave notice out of R1a, the tariff hint should be changed in 05.
9. **Withdrawing a request, and who can raise one.** **Recommend:**
   - The requester, or a super admin, can withdraw a waiting request, with a reason.
   - Any staff user can request an extension on any open, flagged lead, not just the owner.
   - The queue shows both the requester and the lead owner.

## Technical points for the architect (not decided here)
- **Schema lock** for 04. The orchestrator moves it from 00b on `main`, with Sankar's OK.
- **Table design**, starting from the PRD's ApprovalRequest fields:
  - how decisions are stored: as an append-only decisions table, so that status is worked out from events (principle 2), or as a status column with a guard trigger;
  - how voiding works (`voided_at` when the target version changes);
  - how a new type is added later;
  - whether the commercial effect is stored or worked out.
- **RLS:**
  - a restrictive `aal2` policy on every new table;
  - staff-only read policies, with helpers wrapped as `(select public.fn())` as in migration `20261209000008`;
  - no browser insert, update or delete grants, and no landlord access.
- **`lead_overview`:** how the flag takes an approved extension into account, and whether the view has to be recreated (`select l.*` debt). The leads list must stay under 3 s with 2,000 leads (00b's speed row).
- **05 interface:** the one check that 05 calls ("is this version approved?"), the `approval_id` on the proposal row, and `PROPOSAL_APPROVED`.
- **Concurrency:** if both super admins decide at once, the first decision wins, and the second person sees "already decided".
- **Hosted grants:** since 00b, new tables get no `service_role` access. If the e2e harness needs access, grant it explicitly and cover it with a DB check. Update the parity reference and the DB check-count floor.
- **Events:** which `business_events` types 04 adds (for example a lead extension requested or decided), and what the audit reason text holds.
