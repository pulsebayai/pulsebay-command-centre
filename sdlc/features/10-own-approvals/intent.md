# Intent: Super admins approve their own requests (10)
Status: approved by the project coordinator · 2026-12-28 · Release 1a · Branch: `claude/project-thread-awfpzh`

## Problem
A super admin who gives a below-tariff price, or wants more time on a flagged lead, has to wait for the other super admin. With one of them away, the deal waits. Sankar, 2026-12-28: "as super admin, we dont need another super admin approval".

## Decision already made
Sankar chose "On our own requests in the app" (card, 2026-12-28 07:34 UTC): a super admin may approve or reject their own below-tariff price or extension, with a reason kept. It reverses 04's intent question 1 and its AC-6.

## Outcome
- A super admin's own request has Approve and Reject, for all four types (price, deposit, notice period, extension).
- Everything else about a decision stays: a reason, a fresh authenticator code, the first decision is final, history and audit log.
- The other super admin can still decide it, and is told what was decided.

## Not included
- Staff still never decide anything, their own requests included.
- Changing who is a super admin still needs both owners. The app still refuses to reset your own authenticator.
- Asking and approving stay two steps, each with its reason. One button for both would be a later item, if wanted.

## Metric
M1 and M3: no request waits only because its requester is a super admin.
