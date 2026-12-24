## Regression summary: dev

- Target: dev
- Tested commit: 0a43f657bfdebd57d1f8d5c2c178ce541afd3331
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51175661911
- Date: 2026-12-23 03:14 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 482 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 62 | 0 | 0 | 0 |
| smoke | 8 | 0 | 1 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 11 | 0 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 9 of 9 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 666 lines |
| Parity: grants match the migrations | pass | 0 differences in 107 lines |
| Speed: leads list under 3 s | pass | median 1,757 ms (2,520 / 1,757 / 1,713); 2,262 rows |
| Speed: Home under 3 s | pass | median 1,983 ms (1,983 / 2,212 / 1,425); 2,262 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
