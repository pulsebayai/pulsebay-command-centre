## Regression summary: staging

- Target: staging
- Tested commit: f2a5798b6a1e5b5db8e05b7531397b9c6caeba2f
- Base URL: https://pulsebay-c70z92htj-pulsebay-ai.vercel.app
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51637383826
- Date: 2026-12-24 23:29 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 494 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 93 | 0 | 0 | 0 |
| smoke | 10 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 11 | 0 | 0 | 0 |
| csp | 16 | 0 | 0 | 0 |

## Hosted checks (staging)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 11 of 11 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 947 lines |
| Parity: grants match the migrations | pass | 0 differences in 125 lines |
| Speed: leads list under 3 s | pass | median 1,740 ms (1,980 / 1,740 / 1,673); 2,117 rows |
| Speed: Home under 3 s | pass | median 1,442 ms (1,582 / 1,442 / 1,371); 2,117 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
