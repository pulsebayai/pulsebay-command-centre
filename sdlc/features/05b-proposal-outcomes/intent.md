# Intent: Proposal outcomes (05b)
Author: Claude (project thread) · Status: approved (project coordinator, 2026-12-24) · Date: 2026-12-24
Roadmap item: 05b-proposal-outcomes · Release: R1a · Moves product metric: M3 (indirectly, see "Success metrics")

> **About the earlier version.** PR #23 (merged 2026-12-23) records that Sankar approved a 05b intent that day. That file was never pushed, and Sankar confirmed on 2026-12-24 that nothing is left on the Ubuntu machine. This intent is rebuilt from what is on `main`: 05's approved intent (Q5, Q7, Q10), spec (T13, "FR-1 amendment I1") and `ux.md` (approved 2026-12-21), the roadmap row, and PRD v1.2 §6.3. Points that had to be guessed are marked **[Guess]**.

## Problem
Since 05a, staff can send a proposal but can't record what the client said.
1. **The answer is lost.** The database can store accepted and declined, but no screen calls it. A client's "yes" or "no" ends up in a free-text note, so nobody can later see which version was agreed, or why offers are refused (PRD §6.3 requires an outcome: Accepted, Declined with reason, or Expired).
2. **Dead drafts pile up.** A draft or refused version that nobody will send can't be set aside, so the lead's Proposals card keeps showing it as work to do.
3. **"My requests" on Home doesn't name the proposal.** A price request shows only "Approved by …", so the person who asked must open the lead to learn which proposal can now go out.
4. **Later releases need the accepted version.** R1c creates a subscription from it (PRD §6.3, §6.9; AC-24).

Workaround today: a note on the lead. There is no real use yet (pre-launch), so the cost is a gap in R1a, not lost data.

## Proposed outcome
- **Accepted:** on the latest sent version, before it expires, with a required note. The lead moves to "In discussion", and the proposal page and lead page offer "Mark won". Won stays a separate step.
- **Declined:** a reason from the lost-reasons list, detail when the reason needs it, and a note. The lead moves to "In discussion" and stays open. "Make changes" starts a revised offer.
- **Discard:** a version that was never sent can be set aside with an optional reason. It stays in the history.
- **Accepted strip** on the open lead's page.
- **Home "My requests"** names the proposal and version, and links to it.
- **Re-priced note:** when "Make changes" copies a version onto a changed tariff, the new draft says so. (`ux.md` §7.5 assigns this to 05b; the roadmap row doesn't mention it. **[Guess]** that the lost intent included it.)

## Users & systems affected
- Staff and super admins: the screens above. Landlords: no change, no access.
- Web only: `web/src/staff/proposals/*`, `leads/LeadDetail.tsx`, `pages/Home.tsx`. **No migration**: `record_proposal_outcome` and `discard_proposal_version` shipped and were proven in 05a, so 05b doesn't need the schema lock (06a holds it) or the architecture lock (00c holds it).

## Success metrics
**[Guess]** The lost intent's metrics are unknown; these are checkable before close-out.
1. In an e2e test, a sent proposal is marked accepted and another declined, and each shows its outcome, note and reason on the proposal and in the lead's history.
2. Every refusal the database can give for these two actions is shown in its own words, with nothing changed (unit tests, one per code).
3. No screen says or implies that an accepted proposal reserves space (AC-U12 word check).
4. M3 stays at 100%: recording an outcome or discarding leaves a sent version's follow-up plan as it was. 05b protects M3 rather than raising it.
5. After launch, at the R1a review: the share of sent proposals that end with a recorded outcome rather than expiring. This sets a baseline; no target yet.

## Constraints
- About 3–4 days (roadmap). No new database object, setting or dependency.
- 05b merges before 06a, because both touch Home (roadmap).
- Stay out of 00c's files (PR #19): CI, Playwright config, e2e fixtures and guards, `vercel.json`, `web/package.json`.
- No role agents (Sankar, 2026-12-24). Tests are still written first, in their own commits.
- Fixtures use made-up names and `@example.test`; e2e set-up must be valid on dev's tariffs too (the PR #21 lesson).

## Behaviour that must not change
- Everything in 05a: building, asking, sending, copying, printing, "Make changes", and all texts except the ones listed in the spec.
- Accepted is final for a proposal (D-5, T13). No outcome after expiry (D-7).
- The lead's next follow-up date is untouched by an outcome or a discard.
- 04's extension rows on Home and its queue; Won and Lost work as today.

## Out of scope
- Marking the lead won automatically (05 Q7), creating a customer or subscription (R1b, R1c), any reservation of space (R1c).
- Undoing an outcome or a discard: both are written once, by design.
- Follow-up reminders and what happens to them after an outcome (06a), emails (06b, 06c), reports on decline reasons (later Sales dashboard).
- Asking before leaving an unsaved draft on every in-app link (`ux.md` §13 item 18; needs a router change).

## Open questions
None changes what the PRD says. The spec's "Decisions" section lists five design points where `ux.md` was silent or didn't hold up, each with the choice taken.
