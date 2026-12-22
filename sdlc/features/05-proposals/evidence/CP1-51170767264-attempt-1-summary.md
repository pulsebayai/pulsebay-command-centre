# 05a CP1 · CI run 51170767264, attempt 1 · summary

- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51170767264 (ci.yml #126, `pull_request`, PR #20 "05a: proposals (draft, in progress)")
- Branch: feat/05-proposals · PR head 3a853e130bf66ab4b51553d970a83a7182d83602 · tested merge commit 9ed1ed60dcc420406178b8450f1af145866e9591 (parents: main 3739eddecc674193c30ec83c4fa267a9b388b9d2, head 3a853e1)
- Attempt: 1 (the only run on this branch) · Conclusion: success
- Created 2026-12-22T21:10:35Z, completed 21:19:24Z: 8 m 49 s overall, 8 m 39 s from first job start (10-minute target met; no F1/F2 fallback)
- Artifacts (expire 2027-01-21): results-db, results-web, results-e2e, ci-summary
- Copied by: verifier, step 8b, 2026-12-23

## Jobs
| Job | Job id | Result | Started (UTC) | Finished (UTC) |
|---|---|---|---|---|
| changes | 158039712020 | success | 21:10:44 | 21:10:50 |
| db | 158039897992 | success | 21:10:57 | 21:11:37 |
| e2e | 158039898017 | success | 21:10:57 | 21:19:08 (8 m 11 s) |
| web | 158039898065 | success | 21:10:58 | 21:12:29 |
| all-green | 158045949914 | success | 21:19:16 | 21:19:21 |
| summary | 158045950009 | success | 21:19:14 | 21:19:23 |

## ci-summary artifact (verbatim)
## Regression summary: local

- Target: local
- Tested commit: 9ed1ed60dcc420406178b8450f1af145866e9591
- PR head: 3a853e130bf66ab4b51553d970a83a7182d83602
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51170767264
- Date: 2026-12-23 02:49 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| unit | 738 | 0 | 0 | 0 |
| hooks | 424 | 0 | 0 | 0 |
| db | 885 | 0 | 0 | 0 |
| guards | 283 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 84 | 0 | 0 | 0 |
| smoke | 8 | 0 | 0 | 0 |

| Job | Result |
|---|---|
| lint | success |
| typecheck | success |
| build | success |

## Counts read from the artifacts
- **DB** (`results-db/junit.xml`): 885 tests, 0 failures, 0 errors, 0 skipped. The floor is `MIN_CHECKS` 885. Per file: foundation 54, settings 81, leads 55, grants 11, rls 159, approvals 198, approvals-race.sh 9, proposals 301, proposals-race.sh 15, parity manifest 1, migrations 1. The db job's last `ok` line is "every migration ran a second time without error", followed by "db-junit: 885 passed, 0 failed, 0 errors, 0 skipped".
- **Unit** (`results-web/unit/junit.xml`): 738 tests in 23 files, 0 failures. New 05a files: proposals/data 21, text 21, status 17, ProposalsCard 40, ProposalEditor 106, ProposalPage 111, PrintPage 50, sheets 62, leads/LeadDetail 5, approvals/WithdrawSheet 4. Changed files: effect 12, ApprovalsPage 58, Home 19.
- **Hooks** (`results-web/hooks/junit.xml`): 424 tests, 0 failures (≥ 300 required). Lint: "Found 0 warnings and 0 errors."
- **Playwright** (`results-e2e/test-results/e2e/results.json`): 379 expected, 0 unexpected, 0 flaky, 0 skipped, 0 retries; 373 s. Per project: guards 283, fixtures 1, auth 3, e2e 84, smoke 8. New specs: proposals.spec.ts 16/16 (journey desk-staff 8, journey phone-staff 8), proposals-access.spec.ts 6/6. Changed specs: approvals-access 7/7 (with P10), leads-flag 7/7 (with P8), smoke 8/8 (with 3c).
- **Run scope** (`run-scope.json`): runId 51170767264-1; the protected staff_users and bootstrap hashes were recorded.

## AC → test → result (CP1)
Jobs: db = 158039897992 · web = 158039898065 · e2e = 158039898017.

| AC | Test (file / case) | Job | Result |
|---|---|---|---|
| 1 Build from tariffs | `proposals.sql` AC-1 (9); `ProposalEditor.test.tsx` first save; `proposals.spec.ts` journeys ×2, step 2 | db, web, e2e | pass |
| 2 Editing a draft | `proposals.sql` AC-2 (32); `ProposalEditor.test.tsx` S-ED-* (39) | db, web | pass |
| 3 What needs approval | `proposals.sql` AC-3 (12) + D-1 (1) | db | pass |
| 4 Ask for approval | `proposals.sql` AC-4 (17); `sheets.test.tsx` S-ASKP-* (15); journeys step 4 | db, web, e2e | pass |
| 5 Decisions from 04 | `proposals.sql` AC-5 (10); journeys step 5 | db, e2e | pass |
| 6 Mark as sent | `proposals.sql` AC-6 (21); `sheets.test.tsx` S-MS-* (14); journeys step 7 | db, web, e2e | pass |
| 7 New version | `proposals.sql` AC-7 (14); `sheets.test.tsx` S-MC-* (8); journeys step 8 | db, web, e2e | pass |
| 8 Carry and void | `proposals.sql` AC-8 (18) + T6 (2); journeys step 8 | db, e2e | pass |
| 9 Outcomes | `proposals.sql` AC-9 (17); screens in 05b | db | pass |
| 10 Discard | `proposals.sql` AC-10 (11); screens in 05b | db | pass |
| 11 Nothing rewritten | `proposals.sql` AC-11 (55 + 1 control) | db | pass |
| 12 Who sees, who writes | `proposals.sql` AC-12 (35); `rls.sql` 46 policies, 46 of 46 `(select …)` (P1); `grants.sql` 11/11; `proposals-access.spec.ts` 6/6 | db, e2e | pass |
| 13 Status worked out | `proposals.sql` AC-13 (9 + 2); `status.test.tsx` (17) | db, web | pass |
| 14 Lead rules unchanged | `proposals.sql` AC-14 (21); `leads.sql` 55/55; `LeadDetail.test.tsx` (5) | db, web | pass |
| 15 Zero-net Overall | `effect.test.ts` S-CE-PRICE-NET-ZERO ×2, ₹1-net characterization; 9 existing cases unedited | web | pass |
| 16 Codes reach the screen | `_pp_refused` hint codes (56 checks); `sheets.test.tsx` AC-16 (21); editor and page coded states | db, web | pass |
| 17 Unchanged behaviour | approvals 198, approvals-race 9, leads 55, settings 81, foundation 54, grants 11; migrations-twice line | db | pass |
| 18 End to end | `proposals.spec.ts` desk-staff 8/8, phone-staff 8/8 | e2e | pass |
| 19 M3 from day one | `proposals.sql` AC-19 | db | pass |
| 20 Price list | `proposals.sql` AC-20 (2) | db | pass |
| NFR-02 | `proposals.sql` plan check at 2,000 leads / 4,000 versions / 8,000 lines | db | pass (plan); speed rows at 8d and 9a |
| U1–U13 | `ProposalEditor`, `ProposalPage`, `PrintPage`, `sheets`, `status`, `text` unit cases; journeys (U3 focus, U4 keyboard, U6 phone); access spec (U9) | web, e2e | pass |
| D-6 (a), (b) | P7 `Home.test.tsx`; P8 `leads-flag.spec.ts:159`; P9 `ApprovalsPage.test.tsx`; P10 `approvals-access.spec.ts:92` | web, e2e | pass |
| Smoke | `smoke.spec.ts` 3c (P6) | e2e | pass (8/8) |
