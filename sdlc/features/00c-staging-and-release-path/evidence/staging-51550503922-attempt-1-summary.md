## Regression summary: staging

- Target: staging
- Tested commit: 4d8f745fe80b0837d3412ac1efb8b27945aa6909
- Base URL: https://pulsebay-8u640u554-pulsebay-ai.vercel.app
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51550503922
- Date: 2026-12-24 14:41 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 490 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 84 | 0 | 0 | 0 |
| smoke | 10 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 11 | 0 | 0 | 0 |
| csp | 16 | 0 | 0 | 0 |

## Hosted checks (staging)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 10 of 10 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 902 lines |
| Parity: grants match the migrations | pass | 0 differences in 120 lines |
| Speed: leads list under 3 s | pass | median 2,101 ms (2,242 / 2,005 / 2,101); 2,071 rows |
| Speed: Home under 3 s | pass | median 1,520 ms (1,520 / 1,229 / 1,864); 2,071 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
