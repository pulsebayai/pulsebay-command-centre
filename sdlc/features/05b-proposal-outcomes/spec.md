# Spec: Proposal outcomes (05b)
Intent: ./intent.md · Status: approved (project coordinator, 2026-12-24) · Date: 2026-12-24
Base: `../05-proposals/ux.md` (approved 2026-12-21) and `../05-proposals/spec.md` (T13, AC-9, AC-10, AC-U1–U13). Where this file says "as ux §x", that text is the exact copy to build. This file lists only what 05b adds or changes.

## Decisions
Points where `ux.md` was silent or its rule gives a wrong result. None changes the PRD.

| # | Question | Decision | Why |
|---|---|---|---|
| B1 | §3 shows the accepted strip when "the latest outcome on any of the lead's proposals is accepted". If a client accepts proposal A and staff then record B as declined, the strip would vanish. | Show the strip for the **most recently accepted** proposal, whatever happens to the others. One strip at most. | Declining the alternative is the normal next step after accepting one. |
| B2 | §9.5's approved row always ends "Ready to send." The row stays for 14 days, so it would still say that after the version was sent, replaced or discarded, or the lead closed. | "Ready to send." shows only when the version's `status` is `approved` and `send_blocker` is null. | Home must not state something false. |
| B3 | §7.4 allows Discard on frozen unsent versions, but §6.2's action lists leave it out. | Drafts: in "Draft actions" (§4.6). Approved, rejected, withdrawn, closed and voided: a quiet "Discard", last in the status panel. | §7.4 is the more specific rule, and the database allows it. |
| B4 | 05's spec (I1) asks 05b to design a later unsent version of an accepted proposal, for example v1 accepted while v2 is a draft. | New state S-P-ACCEPTED-LATER (below): read-only, "Discard" as the way out. | Today v2 opens in the editor, and every save is refused. |
| B5 | After "Discard", §7.4 returns to version {m} but AC-U3 puts focus on the status panel heading. | Whole proposal: focus on the panel heading. A later version: the page moves to version {m} and focus goes to its `h1`, as for every other version change. | A changed URL always focuses the `h1` in 05a. |

### The 05 text behind each decision
Quoted from `../05-proposals/ux.md` (approved 2026-12-21) unless another file is named.

- **B1 departs from** §3: "When the latest outcome on any of the lead's proposals is "accepted" and the lead is open, a calm info strip shows under the stage track" and "It is gone once the lead is won or lost, or once a later version of that proposal is sent." (The last case can't happen since T13: nothing can be sent after an acceptance.)
- **B2 departs from** §9.5: "approved: "Proposal {ref}, version {n} approved by {decider} · {date}. Ready to send.""
- **B3 settles a conflict between** §7.4: "Shown only for a draft, approved (including a carried draft), rejected, withdrawn, closed or voided current version (never sent, nothing waiting)." and §6.2, whose actions for those states are, for example, approved: ""Make changes" (quiet)" and rejected: ""Make changes" (primary) · "Ask again" (outline)", with no "Discard". §4.6 places it for drafts: ""Discard" (quiet, right-aligned), only on a saved draft."
- **B4 completes** `../05-proposals/spec.md`, "FR-1 amendment I1": "05b needs: (1) a status-panel state for a current unsent version whose `send_blocker` is `accepted` (for example "Version {latest_sent_version_no} was accepted" with only "Discard", or "Withdraw" when waiting), with no Edit, Ask or Mark as sent; (2) the Accepted sheet on version n, when `current_version_no > version_no`, says that version {current_version_no} won't be sendable afterwards and can be discarded; (3) the lead card line for such a proposal." This is not a departure; only the wording is new.
- **B5 settles a conflict between** §7.4: "a discarded later version returns the page to version {m}" and §11 AC-U3, which says both "A route change (new proposal saved, version started, version picked) moves focus to the page `h1`." and "After "Mark as sent", accept, decline, withdraw or discard, focus goes to the status panel heading."

## User stories & acceptance criteria
- As a staff user, I want to record what the client said about a proposal, so that everyone sees what was agreed or why it was refused.
- As a staff user, I want to set aside a version that won't be sent, so that the lead shows only live work.
- As the person who asked for an approval, I want Home to name the proposal, so that I can go and send it.

**AC-1 Who sees the buttons.** Given a version with `status = sent` and `version_no = latest_sent_version_no` on an open lead, then "Accepted" (go) and "Declined" (outline) show in its panel before "Make changes". This includes a sent version with a later unsent draft, where "Make changes" stays hidden. They don't show when the version is expired, replaced or already has an outcome, or when the lead is closed.

**AC-2 Accept.** Given the "Mark as accepted" sheet (ux §7.2), when the note has at least 3 characters after trimming and staff confirm, then `record_proposal_outcome(version, 'accepted', null, null, note)` runs once, the toast and S-P-ACCEPTED show, the lead is "In discussion", its next follow-up is unchanged, and its history has the note. When `current_version_no > version_no`, the sheet adds: "Version {current} can't be sent after this. You can discard it."

**AC-3 Decline.** Given the "Mark as declined" sheet (ux §7.3), when a reason, its detail (at least 2 characters, only when the reason needs it) and a note are given, then the function runs once with them, S-P-DECLINED shows the reason, and the lead stays open. A detail typed for a reason that is then changed to one without detail is not sent.

**AC-4 Refusals.** Given any coded refusal (`proposal_expired`, `outcome_recorded`, `version_not_current`, `not_sent`, `lead_closed`), the sheet shows the database text in `role="alert"`, its only button is "Close", and closing reads the proposal again. A failure with no code shows "Couldn't save. Check your connection and try again." with the footer and typed text kept.

**AC-5 Accepted version.** S-P-ACCEPTED offers "Mark won" (go) on an open lead only. It opens the existing WonSheet, with the same waiting-request lines as on the lead page. After it, the page shows the closed-lead line.

**AC-6 Declined version.** S-P-DECLINED offers "Make changes" (outline) when it is the current version and the lead is open.

**AC-7 Copy again.** Accepted and declined versions show the "Copy or print again" panel with the stored valid-until date, on open and closed leads (as sent and expired versions do).

**AC-8 Discard.** Given a current, never-sent version that isn't waiting, on an open lead, "Discard" shows where B3 says and opens ux §7.4's sheet with the title and text for its case. Confirming runs `discard_proposal_version(version, reason)` once. If nothing was ever sent, the page shows S-P-DISCARDED; else it opens version {m} (B5). Waiting, sent, replaced and discarded versions, a new unsaved proposal and closed leads have no "Discard". Refusals (`approval_waiting_exists`, `already_sent`, `version_not_current`, `proposal_discarded`, `lead_closed`) follow AC-4; with no code: "Couldn't discard it. Try again."

**AC-9 Approval line in the Discard sheet.** For status `approved`, "Its approval is cancelled." shows unless `applicable_approval_id` equals the latest sent version's `approval_id`.

**AC-10 S-P-ACCEPTED-LATER (B4).** Given an unsent current version whose `send_blocker` is `accepted`:
- the page shows the read-only view, not the builder, with no send panel;
- heading "Version {m} was accepted", where {m} is `latest_sent_version_no`; body "Accepted is final for this proposal, so version {n} can't be changed or sent. For a changed deal, start a new proposal from the lead.";
- action "Discard" (outline). If the version is waiting: "Withdraw request" (requester and super admins) instead, with the note "To discard it, withdraw the request first.";
- on the lead card, its third line is "Version {m} was accepted, so version {n} can't be sent.", and an approved one doesn't say "Ready to send".

**AC-11 Accepted strip (S-L-ACCEPTED).** Given an open lead with an accepted version, the strip shows under the stage track with ux §3's text for the most recently accepted one (B1). "Mark won" opens the WonSheet. It is absent on a closed lead, and while proposals load or fail.

**AC-12 Home "My requests".** For requests with `target_type = 'proposal_version'`, the second line follows ux §9.5 with B2, and "Proposal {ref}, version {n}" links to that version. The first link stays the lead. While the proposal read is loading or has failed, "version {n} of a proposal" replaces the name, still linked, and "Ready to send." is left out. Extension rows are unchanged. No new `<p>` holds exactly "Overdue follow-ups", "Due today" or "Close or extend" (the nightly speed check relies on it).

**AC-13 Re-priced note (S-ED-REPRICED).** Given a draft that hasn't been saved since "Make changes" created it (`updated_at = created_at`, version above 1), when a line's tariff version differs from the same service and location in the version it was copied from (the highest lower version not discarded), then a `role="status"` note tops "What you're offering" with ux §7.5's text: one sentence per changed tariff, dated by the new tariff's `effective_from`, then the closing sentence once. It goes after the first save. If either extra read fails, the note is left out and the editor works.

**AC-14 No reservation wording.** S-P-ACCEPTED, S-L-ACCEPTED and the Accepted sheet each carry "reserved" only as "Space isn't reserved until the security deposit is received." or §7.2's reminder, and none of AC-U12's banned phrases. A typed note containing "booked" is shown as written.

**AC-15 Accessibility and phone.** As ux §11: each field is one labelled control (AC-U1); disabled buttons say why, "Add a note to save.", "Pick a reason.", "Add the detail.", "Add a note." (AC-U8); after an outcome, focus goes to the status panel heading (AC-U3); at 390 px, no side scroll and 44 px targets (AC-U6).

## Functional requirements
- **FR-1 Data hooks** (`proposals/data.ts`): `useRecordProposalOutcome` and `useDiscardProposalVersion`, through `useAction` with `PROPOSAL_REFRESH`; `useProposalVersionStates(proposalIds)`, one read of `proposal_version_overview` (`proposal_id,version_no,ref,status,send_blocker`) for Home.
- **FR-2 Sheets**: `AcceptSheet`, `DeclineSheet` and `DiscardSheet` in a new `proposals/outcomes.tsx`, using `sheets.tsx`'s shared refusal helpers, which become exports. Note and reason boxes have `maxLength` 1,000, the database's limit.
- **FR-3 Won from two places**: `LeadDetail.tsx` exports `WonSheet` and `waitingProposalRequests`. The proposal page reads the lead, its extension state and approvals to open it.
- **FR-4** Accepted strip: a new `proposals/AcceptedStrip.tsx`, mounted by `LeadDetail`, using `useLeadProposals` (already read by the card, so no extra request).

## Non-functional requirements
- **Security:** no new grant, policy or function. Both functions already check `is_staff()`, and AAL2 applies to every read. Hiding a button is never the control.
- **Performance:** Home gains one read of at most five proposals, only when a proposal request is listed (05a measured 3–6 ms for one lead's versions). The nightly Home budget (3 s) is unchanged.
- **Privacy:** nothing new is stored or logged by the web app.

## Data model changes
None.

## Existing code affected
| File | Change | Coverage today |
|---|---|---|
| `proposals/ProposalPage.tsx` | panels, actions, sheets, B4, AC-7 | `ProposalPage.test.tsx` |
| `proposals/ProposalEditor.tsx` | "Discard", re-priced note | `ProposalEditor.test.tsx` |
| `proposals/ProposalsCard.tsx`, `status.tsx` | AC-10's line; badge without "Ready to send" | `ProposalsCard.test.tsx`, `status.test.tsx` |
| `proposals/sheets.tsx`, `data.ts` | exports, three hooks | `sheets.test.tsx`, `data.test.ts` |
| `leads/LeadDetail.tsx` | exports, strip | `ProposalsCard.test.tsx`, `LeadFlag.test.tsx` |
| `pages/Home.tsx` | `requestLine` for proposals | `Home.test.tsx` |

## Backward compatibility & data migration
None needed. Accepted, declined and discarded versions made by tests on dev show the new panels.

## API / interfaces
Existing: `record_proposal_outcome(p_version, p_outcome, p_reason, p_detail, p_note)` and `discard_proposal_version(p_version, p_reason)`. Unchanged.

## UX flows & screens
Copy and states: ux §3 (S-L-ACCEPTED), §4.6, §6.2, §6.3, §7.2–§7.5, §8, §9.5, plus B1–B5 and AC-10 above. Loading and error states are 05a's; the additions are in AC-4, AC-11, AC-12 and AC-13.

## Test strategy
| AC | Test | File |
|---|---|---|
| 1, 5, 6, 7, 10 | unit | `outcomes.test.tsx` (new), `ProposalPage.test.tsx` (changed cases below) |
| 2, 3, 4, 8, 9, 14 | unit | `outcomes.test.tsx` |
| 10 (card), 11 | unit | `outcomes.test.tsx`, `ProposalsCard.test.tsx` (changed case below) |
| 12 | unit | `Home.test.tsx`, new `describe` |
| 13 | unit | `outcomes.test.tsx` |
| 2, 3, 5, 8, 11, 15 | e2e | `web/e2e/specs/proposals-outcomes.spec.ts` (new) |

- The database rules are already proven by `tests/proposals.sql` §9, §9b and §10; no DB check is added.
- e2e set-up goes through 05a's helpers (`makeRunLead`, `createDraftAs`, `proposalScope`), which respect each environment's minimum term. Five tests, to protect the 10-minute CI target: accept through to the strip and WonSheet (cancelled); decline; discard; the phone sizes of the three sheets; accept with a later draft, then discard it.
- All join the regression suite. None is smoke-safe: they write data.

### Changes to existing tests (approved by Sankar, 2026-12-24)
05a wrote these as placeholders asserting that 05b's controls are absent; `05-proposals/ux.md` §15.1 plans their replacement with Sankar's OK. Each is turned into a check that the control is present. None is deleted.

| # | File | Case | Becomes |
|---|---|---|---|
| P1 | `ProposalPage.test.tsx` | draft has no "Discard" | draft has "Save draft" and "Discard" |
| P2 | same | sent has no "Accepted" or "Declined" | has both, with "Make changes" |
| P3 | same | accepted has no "Mark won" or copy panel | has both |
| P4 | same | declined has no "Make changes" or copy panel | has both |
| P5 | same | later draft after acceptance shows the "Draft" panel | shows S-P-ACCEPTED-LATER; still no send or ask |
| P6 | `ProposalsCard.test.tsx` | accepted lead has no strip or "Mark won" | has both |

## Proposed architecture changes
None.

## Risks & areas of concern
- **CI time.** The last PR runs took about 9 min 40 s against a 10-minute target. Mitigation: five e2e tests with set-up through the API; the run time is reported before merge.
- **Overlap.** 06a also changes Home, so 05b merges first. PR #19 shares no file with 05b.
- **Irreversible actions.** Accepting, declining and discarding can't be undone. Each has a sheet that says what happens; Accepted and Declined need a note.

## Out of scope
As the intent.
