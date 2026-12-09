# Intent: Approvals queue (04)
Author: Sankar (drafted by sdlc-planner) · Status: draft · Date: 2026-12-09
Roadmap item: 04-approvals-queue · Release: R1a · Moves product metric: M1 (indirectly: stale leads get a decision instead of sitting flagged), and is the gate for M3's proposals in 05

Sources: the repo only. The PRD v1.2 and technical design are Claude Docs and weren't reachable from this session, so anything below marked "(PRD?)" should be checked against PRD sections 4.3, 6.2, 6.3 and 7 at the gate.

## Problem
Two kinds of decision belong to Sankar and Raja, and today the system has no place for either.

1. **Prices below tariff go out without approval.** product.md names this as a core problem. Staff quote by hand (WhatsApp, email, calls), and nothing records who agreed to a lower price, a smaller deposit or a shorter notice period, or why. The tariff screen already promises "Deposits and notice follow the tariff unless Sankar or Raja approve otherwise", but there is no way to ask or approve. 05 (proposals) must not ship without this: the R1a acceptance says a below-tariff proposal can't go out unapproved.
2. **Flagged leads have no way out except "Lost".** Since 03, a lead is flagged "Close or extend" after 4 unanswered attempts or 30 days of silence (settings `close_or_extend_attempts`, `close_or_extend_silent_days`; worked out in `lead_overview.close_or_extend`). The lead page tells staff "Super-admin extensions arrive with the approvals queue". Until then a lead worth keeping stays flagged for ever, so the flag stops meaning anything, and Home's "Close or extend" count can't be cleared.

Cost today: pre-launch, made-up data only, so no lost money yet. Without 04, 05 can't ship and the close-or-extend rule is only half built.

## Proposed outcome
One queue where Sankar and Raja see every request waiting for them and decide each one with a recorded reason.

- **Request an extension** (staff, from a flagged lead): a reason and how long to keep going. Approved: the flag clears for the agreed period. Declined: the lead stays flagged and the owner closes it or asks again.
- **Request a price exception** (staff, from a lead): service, location, the price (and deposit or notice terms) being asked for, with the tariff shown next to it, and a reason. Approved: valid for that lead and those terms for a set time, and 05 uses it. Declined: the tariff stands.
- **The queue** (super admins only): waiting requests, oldest first, with lead, requester, what's asked versus the rule or tariff, and the reason. Approve or decline, each with a note. A history of decided requests.
- **Requester's view:** the request's status on the lead page and a "My requests" count on Home.
- **Audit:** every request and decision is append-only, in `audit_events` with its reason, and logged as a business event. Decisions also appear in the lead's activity history.
- Works on phones (principle 5: approvals are one of the three phone-aware screens).

## Users & systems affected
- **Super admins (Sankar, Raja):** decide requests; new queue page and Home tile.
- **Staff:** raise and withdraw requests; see outcomes on the lead page and Home.
- **Landlords:** no change; they never see requests, leads or prices beyond what they see today.
- **Systems:** a new migration (new table or tables, request/decide functions, RLS); possibly `lead_overview` (the flag must respect an approved extension; the view is `select l.*`, so it may need recreating in the same migration, per the known debt); `web/src/staff/leads/LeadDetail.tsx`, `web/src/staff/pages/Home.tsx`, a new approvals page and nav entry; DB checks, unit tests and e2e; the 00b parity reference and DB check-count floor pick up the new objects.

## Success metrics
Checked before the feature closes (pre-launch, so the baselines are "none"):
1. **Nothing decided without a trace:** DB checks prove every request and decision has a requester, a decider, a time and a non-empty reason or note; decisions can't be edited or deleted; a decision without a fresh authenticator code is refused; a requester can't decide their own request; a staff user or landlord can't decide anything.
2. **The flag means something:** DB checks prove a flagged lead with an approved extension isn't flagged until the extension ends, and is flagged again afterwards if still silent; a declined or withdrawn request leaves it flagged.
3. **Price exceptions are exact:** an approved exception covers only its lead, service, location, unit and terms (or terms closer to the tariff) until it expires; 05's spec can rely on one documented check ("is this price approved for this lead today?").
4. **End to end:** an e2e test has a staff user request an extension and a price exception, a super admin approve one and decline the other, and the staff user see both outcomes, on desktop and a phone-size viewport.
5. **After launch (reported at the R1a review, not a close-out gate):** median time from request to decision is under 1 working day, and no open lead is flagged for more than 5 working days without being closed, extended or having a request pending.
6. **No regressions:** the full suite stays green with no test edited to pass; every migration still runs twice; PR CI median stays at or under 10 minutes.

## Constraints
- **Schema lock.** 04 adds a table, so it needs the schema lock. roadmap.md still shows 00b holding it; 00b is merged, so the orchestrator should move the lock to 04 on `main` with Sankar's OK before Stage 2 ends.
- **Size:** about 1.5–2 weeks (inference): table, functions and DB checks 3–4 days; queue page, lead-page panel and Home tiles 3–4 days; e2e and phone layout 2 days. Building the price-exception request form now (question 9, option a) is about 2 days of that; leaving it to 05 brings 04 nearer 1.5 weeks.
- **Must fit 05 and 06 without rework:** 05 links proposals to approved exceptions; 06 adds email (new request, decision, reminders) and the daily digest. 04 sends no email.
- **Existing rules apply:** writes only through `security definer` functions with `require()`; the restrictive `aal2` policy on every new table; `mfa_fresh` for sensitive actions (`Reverify.tsx` already names approvals as one); money in paise; India dates; append-only history; plain-English copy; empty, loading and error states on every list; no colour-only meaning.
- **Fixtures:** made-up names and `@example.test` emails only. No data-writing test against prod.
- **Owner actions (Sankar):** schema-lock OK on `main`; `supabase db push --remote` on dev after Stage 5; merge OK.

## Behaviour that must not change
- Two-step sign-in, the fresh-code check and the 60-minute idle sign-out.
- Lead rules: an owner and next follow-up date on every open lead, the duplicate check, append-only activity history, and the flag **never closes a lead by itself**.
- Staff can still close a flagged lead as lost (with a reason) without any approval, and can still log attempts and move follow-ups on it.
- The close-or-extend thresholds stay as set in Settings; a lead without an approved extension is flagged exactly as today.
- Tariffs and billing models stay versioned and never edited; an approved exception never changes a tariff.
- Super-admin team management and the audit log; landlords never see leads, settings, prices or KYC.

## Out of scope
- Proposals, the proposal builder and linking a proposal to an exception (05).
- Any email or reminder about requests, and the daily digest (06's outbox).
- Escalation by timer (06's scheduler); 04 only shows how long a request has waited.
- Other approval types (refunds, deposit waivers on agreements, KYC exceptions) until R1b–R1d need them; the design should allow new types without a new queue.
- Editing a request after it's sent (withdraw and send a new one instead).
- Approving with changes (approve or decline only; see question 10).

## Questions for Sankar
Functional decisions only. A recommendation is given for each so you can just confirm.

1. **Who can approve?** (a) either super admin, one approval is enough; (b) both must approve; (c) only Sankar. **Recommend (a).** Two people, and the queue shouldn't stall when one is away.
2. **Can someone approve their own request?** **Recommend: never.** A staff request is decided by Sankar or Raja. When a super admin needs an exception themselves (for example quoting a lower price on their own lead), they still file it and the other super admin decides it. If the other is away, the request waits; no self-approval. Alternative: a super admin's own request is recorded as "approved by self" with a reason, which is faster but has no second pair of eyes.
3. **What happens when a request is declined?** **Recommend:** the decider must give a reason; the request closes as declined; the requester sees the reason. For an extension, the lead stays flagged and the owner closes it or asks again with a new reason. For a price, the tariff stands and the requester may ask again with different terms. No limit on asking again; the history shows every attempt.
4. **What happens to a request nobody answers?** **Recommend:** it never approves itself and never expires on its own. It shows how long it has waited, and after 3 working days (the existing `escalation_working_days` setting) it is marked overdue in the queue and on Home. The requester can withdraw it at any time. If the lead is won or lost while a request is waiting, the request closes as "no longer needed".
5. **How long does an approved extension last?** **Recommend:** the requester proposes a date up to 30 days ahead (the `close_or_extend_silent_days` setting), and the approver accepts it or declines. Until that date the lead isn't flagged, and unanswered attempts count again from the approval. After it, the normal rule applies. The owner must still keep a next follow-up date. No limit on the number of extensions; the lead page shows how many it has had.
6. **How long is an approved price exception valid, and for what?** **Recommend:** for that lead only, for the service, location and unit asked, at the approved terms or any terms closer to the tariff, for 30 days from approval (the existing `proposal_validity_days` setting). After that, ask again.
7. **What counts as an exception to the tariff?** **Recommend:** a monthly (or hourly or daily) price below the tariff on the day asked, a deposit below the tariff's deposit, or a notice period shorter than the tariff's. Anything else (free days, lock-ins, extra seats) goes in the reason text and is out of scope for 04. (PRD? check 6.3 for the full list.)
8. **Who sees a request's status?** **Recommend:** every staff user sees requests and decisions on the lead's page (all staff can see all leads already); the queue page and the approve/decline buttons are for super admins only; the requester gets a "My requests" tile on Home showing waiting and recently decided ones. Landlords see nothing.
9. **How are price exceptions requested before 05 exists?** (a) a "Ask for a price exception" form on the lead page now, which 05's proposal builder later fills in for you; (b) build only the queue and the extension type now, and add price exceptions with 05. **Recommend (a).** Staff quote prices by hand today, so it closes the "below tariff without approval" gap now, and 05 inherits a tested approval step. It adds about 2 days.
10. **Can an approver change the terms (for example approve a different price)?** **Recommend: no.** Approve or decline with a note ("I'd accept 7,500"); the requester sends a new request. This keeps "who asked for what" and "who agreed to what" the same record.
11. **Notifications before 06 sends email?** **Recommend:** in-app only. Super admins see a "Waiting for your approval (n)" tile on Home and a count in the navigation; requesters see outcomes on Home and the lead page. 06 adds email for new requests, decisions and the 09:00 digest.
12. **Must an approver re-enter the authenticator code?** **Recommend: yes, for every approve and decline** (the same 10-minute fresh-code rule as inviting people). On a phone that means entering the code once per 10-minute session.
13. **Can a staff user withdraw a request, and can someone other than the requester raise one?** **Recommend:** the requester (or a super admin) can withdraw a waiting request, with a reason. Any staff user may raise a request on any lead, not just its owner, because leads can be worked by a teammate; the queue shows both the requester and the lead owner.

## Technical points for the architect (not decided here)
- **Schema lock request** for 04 (moved from 00b on `main` by the orchestrator, with Sankar's OK).
- **Table design:** one generic requests table with a type and per-type details, or one table per type; how decisions are stored (a separate append-only decisions table so status is worked out from events, per principle 2, versus a status column with a guard trigger); how a type is added later without a new queue.
- **RLS:** a restrictive `aal2` policy and staff-only read policies on every new table, with helpers wrapped as `(select public.fn())` per migration `20261209000008`; no insert, update or delete grants to browsers; who may read the details (no landlord access).
- **`lead_overview`:** how the flag takes an approved extension into account, and whether the view must be recreated in the same migration (`select l.*` debt); keep the leads list under 3 s on 2,000 leads (00b speed row).
- **05 interface:** the one check 05 will call to ask "is this price approved for this lead today?", and how an exception links to a proposal line later.
- **Concurrency:** two super admins deciding the same request at once; the first decision wins and the second sees "already decided".
- **Hosted grants:** new tables get no `service_role` access by default since 00b; decide whether the e2e harness needs any, granted explicitly and covered by a DB check; update the parity reference and the DB check-count floor.
- **Events:** which `business_events` types (for 06's digest and later reports) and what the audit reason text holds.

## Open questions (non-functional)
- PRD v1.2 wasn't reachable here. The orchestrator or Sankar should confirm PRD 4.3 / 6.2 / 6.3 / 7 don't already settle questions 2, 5, 6 or 7 differently.
