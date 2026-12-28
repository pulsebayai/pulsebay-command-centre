# Spec: Super admins approve their own requests (10)
Status: approved by the project coordinator · 2026-12-28 · Intent: ./intent.md

## Requirements
- **FR-1 Decide.** `decide_approval` no longer refuses the requester. Its other checks and their order stay: super admin, fresh code, approve or reject, reason, still waiting, lead still open, date not passed. The code `approval_self` disappears.
- **FR-2 Second lock.** The table constraint `approval_not_self_decided` is replaced by a trigger with the same name in its error. It refuses an approval or rejection by the person who asked, unless that person is an active super admin. A constraint can't look at a role.
- **FR-3 Counts.** "Waiting for your approval" and "Overdue" on Home, the number in the menu, and the approvals line of the 9 am email count every waiting request, own ones included.
- **FR-4 Emails** (only when approval emails are on).
  - *Asked:* no change. The other super admins are told, because they can decide it too.
  - *Decided by the requester:* no email to themselves. Each other active super admin gets one, for information.
  - *Decided by anyone else:* no change.
- **FR-5 Screens.** The new texts below. Staff see no change.

## Texts (viewer is a super admin; example: Sankar, with Raja as the other)
| Where | Today | New |
|---|---|---|
| Approvals, under the title | … Either of you can decide, but not your own requests. | … Either of you can decide, your own requests included. |
| Approvals, above own cards | Nothing waiting for your decision. Your own requests are below; … | removed |
| Own card | This is your request. You can't approve your own requests, so Raja decides it. | This is your request. You can decide it yourself. (Approve, Reject and Withdraw) |
| Own card, date passed | the general note is hidden | The date asked for (…) has passed, so approving it would change nothing. Reject it with a reason; you can ask again. |
| After approving own | Approved. Sankar can now send proposal … | Approved. You can now send proposal … |
| After rejecting own | Rejected. Sankar will see your reason on the … | Rejected. Your reason is kept on the … |
| Ask sheets (lead, proposal) | Raja will decide. … / You can't approve your own request, so Raja decides this one. | You or Raja can decide it in Approvals. … / second line removed |
| Ask sheets, reason hint | Required. Raja see this when they decide. | Required. It is kept with the request. |
| Proposal ask sheet, under the effect | This is what Raja will see. | This is what the request will show. |
| Ask sheets, confirmation | Request sent to Raja / Sent to Raja for approval | Request sent. You can decide it in Approvals. |
| Flagged lead | … or ask Raja for more time if there's a real chance. | … or ask for more time if there's a real chance. |
| Lead and proposal, own request waiting | Withdraw request | Withdraw request, and "Decide in Approvals" |
| Proposal draft | Raja must approve it before it can be sent. | You or Raja must approve it before it can be sent. |
| Proposal editor | Needs approval from Raja … / means asking Raja again | Needs approval from you or Raja … / means asking for approval again |
| Proposals card, none yet | Anything below tariff goes to Raja for approval first. | Anything below tariff needs approval from you or Raja first. |
| Email to the other super admin | – | Subject: "Approved by the person who asked: price exception (AP-00012)". First line: "Sankar approved their own request for proposal PR-00003, version 1. This is for your information." |

"You or Raja" is just "you" when there is no other active super admin. "Sankar asked Raja for more time …" stays: it says who was told.

## Acceptance criteria
- **AC-1** A super admin with a fresh code approves their own extension, and rejects another. Decision, reason, decider and time are kept, with the lead note, `APPROVAL_APPROVED` or `APPROVAL_REJECTED`, and the audit row. An approved extension clears the flag.
- **AC-2** A super admin approves their own below-tariff proposal, and it can then be marked sent.
- **AC-3** Without a fresh code (`code_not_fresh`), without a reason, or after the date (`date_passed`), their own request is refused as anyone's is, and nothing is written. A super admin whose access is off is refused by `decide_approval` itself (the coordinator's condition).
- **AC-4** Staff can't decide their own request, even with a fresh code. A direct update or insert deciding a request as its own staff requester, or as a super admin whose access is off, is refused by the table.
- **AC-5** The other super admin can still decide it, and the second decision is refused.
- **AC-6** Home, the menu and the 9 am email count own requests.
- **AC-7** Emails follow FR-4: one per other active super admin, none to the requester; made-up or outside addresses are recorded as skipped; if the content can't be made, the decision is still saved.
- **AC-8** Screens show the new texts; staff screens are unchanged. A super admin approves their own request in the browser from start to finish.
- **AC-9** The migration runs twice without error. Function rights, row-level security and table grants are unchanged.

## Data and interfaces
Migration `20261228000015_own_approvals.sql`, one transaction, safe to run twice. No new table, column, policy or grant to browsers.
1. Drop the constraint; add `approval_self_guard()` and its trigger, before insert or update of the decision. It raises `check_violation` with constraint name `approval_not_self_decided`.
2. Replace `decide_approval` (one check removed).
3. Replace `email_payload` (approvals count: `requested_by <> p_user` removed).
4. Replace `queue_approval_email` (who gets the decided email) and `email_approval_payload` (a field `own: true`, only in this email).

Key of the new email: `approval_decided:{request}:{user}`. All others keep theirs. `render.ts` words it, so the `mailer` function is deployed too.

**Order on a hosted project:** migration and function go together in Update staging. In between, the old mailer would word the new email as "approved your request", with approval emails off on staging and production anyway. If the web app is ahead of the database, the old refusal shows as text and nothing breaks.

## Technical choices for the coordinator
- **T1** Trigger instead of only dropping the constraint, so that the rule for staff keeps its second lock.
- **T2** The other super admin gets both the "asked" and the "decided" email. The first one is needed when the requester leaves the decision to them; the second tells them it is closed.
- **T3** The names in 05's notes ("asked Raja for approval") and refusals stay. They say who was told, and changing them would mean replacing two more functions.
- **T4** The architecture lock, for one decision-log row and the `approval_requests` line.

## Changes to existing tests
Only assertions of the old rule change; each is replaced by one just as strict.
| File | Change |
|---|---|
| `tests/approvals.sql` §6 | The two `approval_self` refusals become AC-1 and AC-3; the direct insert uses a staff requester; new AC-4 cases |
| `tests/emails.sql` AC-8 | expected digest counts include own requests |
| `tests/instant-emails.sql` AC-1 | the label "because they can't decide it" only; the expected result is unchanged |
| `ApprovalsPage.test.tsx` | S-Q-EMPTY-ONLY-OWN, S-Q-OWN, S-DEC-SELF, subtitle |
| `data.test.ts`, `Home.test.tsx`, `Layout.test.tsx` | the counts no longer send `requested_by=neq` |
| `supabase.test.ts` | the `approval_self` row goes |
| `LeadFlag.test.tsx`, `proposals/sheets.test.tsx`, `ProposalPage.test.tsx`, `ProposalEditor` and `ProposalsCard` tests | super-admin texts and the "Decide in Approvals" link |
| `web/e2e/specs/approvals.spec.ts`, `helpers/approvals.ts` | the own-request test expects the new texts and counts; its count helper counts all; a new approve-own journey |
| `tests/proposals.sql`, `tests/approvals.sql` function lists; `tests/db-junit.mjs` floor and its fixtures | the new function; the floor only goes up |

## Security
Fewer eyes on a super admin's own discount is the decision itself. What remains: a fresh code, a reason, an append-only record naming the same person as requester and decider, and the email to the other. A wrong use by staff is stopped twice (function and trigger).
