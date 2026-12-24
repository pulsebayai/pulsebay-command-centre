# 06a D-main · dev regression run 51618538794, attempt 1 · summary

- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51618538794 (`main`, 602256887f4a48dc8e55401f4448808956edd470, target dev)
- Conclusion: failure, one row: "Speed: leads list under 3 s" (6,679 / 4,550 / 3,655 ms). Everything else passed, all three parity rows included. Investigated, not re-run: see plan.md, session log.
- Copied by: the project thread, 2026-12-24, from the job's log (artifact downloads are blocked from this workspace)

## Regression summary as printed in the job log
## Regression summary: dev

- Target: dev
- Tested commit: 602256887f4a48dc8e55401f4448808956edd470
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51618538794
- Date: 2026-12-24 21:34 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 490 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 93 | 0 | 0 | 0 |
| smoke | 9 | 0 | 1 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 10 | 1 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 11 of 11 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 947 lines |
| Parity: grants match the migrations | pass | 0 differences in 125 lines |
| Speed: leads list under 3 s | fail | median 4,550 ms (6,679 / 4,550 / 3,655); 2,442 rows; not under 3,000 ms |
| Speed: Home under 3 s | pass | median 1,921 ms (2,736 / 1,921 / 1,810); 2,442 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
