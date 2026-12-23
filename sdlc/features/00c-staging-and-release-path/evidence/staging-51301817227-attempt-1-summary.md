## Regression summary: staging

- Target: staging
- Tested commit: 6e8bf8a56a19e1d0c4decac7a1924a4535361ede
- Base URL: https://pulsebay-3iltmhjtl-pulsebay-ai.vercel.app
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51301817227
- Date: 2026-12-23 15:34 IST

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
| Speed: leads list under 3 s | pass | median 1,835 ms (1,835 / 1,606 / 2,087); 2,013 rows |
| Speed: Home under 3 s | pass | median 1,425 ms (1,425 / 1,783 / 1,270); 2,013 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
