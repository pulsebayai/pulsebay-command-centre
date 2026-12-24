## Regression summary: staging

- Target: staging
- Tested commit: 64bbf64cac1de3a4a6b7740a4bd05cc696e68a60
- Base URL: https://pulsebay-qix5u7g36-pulsebay-ai.vercel.app
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51364710113
- Date: 2026-12-23 20:50 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 482 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 62 | 0 | 0 | 0 |
| smoke | 9 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 11 | 0 | 0 | 0 |
| csp | 16 | 0 | 0 | 0 |

## Hosted checks (staging)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 9 of 9 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 666 lines |
| Parity: grants match the migrations | pass | 0 differences in 107 lines |
| Speed: leads list under 3 s | pass | median 1,993 ms (1,993 / 2,467 / 1,712); 2,026 rows |
| Speed: Home under 3 s | pass | median 1,496 ms (1,616 / 1,431 / 1,496); 2,026 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
