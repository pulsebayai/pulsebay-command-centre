## Regression summary: dev

- Target: dev
- Tested commit: 3b75b838668269a0bab0ccf1035b84b16c549067
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51269164799
- Date: 2026-12-23 12:27 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 283 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 84 | 0 | 0 | 0 |
| smoke | 8 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 11 | 0 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 10 of 10 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 902 lines |
| Parity: grants match the migrations | pass | 0 differences in 120 lines |
| Speed: leads list under 3 s | pass | median 2,214 ms (2,355 / 2,214 / 1,532); 2,323 rows |
| Speed: Home under 3 s | pass | median 1,298 ms (1,298 / 1,201 / 1,399); 2,323 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against dev) |
