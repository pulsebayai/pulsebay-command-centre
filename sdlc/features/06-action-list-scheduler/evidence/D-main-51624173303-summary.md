# 06a D-main · dev regression run 51624173303 · summary

- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51624173303 (`main`, c02a6c6993831fd82e8767bc9717bf8a693cc02e, target dev; a new run on new code, after PR #32)
- Conclusion: success. 608 passed; hosted-row gate 11 of 11. The leads list passed narrowly: 2,871 ms, limit 3,000.
- Copied by: the project thread, 2026-12-24, from the job's log (artifact downloads are blocked from this workspace)

## Regression summary as printed in the job log
## Regression summary: dev

- Target: dev
- Tested commit: c02a6c6993831fd82e8767bc9717bf8a693cc02e
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51624173303
- Date: 2026-12-24 22:08 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 490 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 93 | 0 | 0 | 0 |
| smoke | 9 | 0 | 1 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 11 | 0 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 11 of 11 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 947 lines |
| Parity: grants match the migrations | pass | 0 differences in 125 lines |
| Speed: leads list under 3 s | pass | median 2,871 ms (2,932 / 2,871 / 1,963); 2,465 rows |
| Speed: Home under 3 s | pass | median 1,687 ms (1,687 / 1,693 / 1,304); 2,465 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
