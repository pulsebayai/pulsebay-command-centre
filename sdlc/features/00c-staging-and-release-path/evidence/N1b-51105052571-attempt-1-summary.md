## Regression summary: dev

- Target: dev
- Tested commit: ae9969ff747cddc308ef38ef7901d74716c5e4c2
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51105052571
- Date: 2026-12-22 21:49 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 283 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 62 | 0 | 0 | 0 |
| smoke | 7 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 10 | 0 | 1 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 9 of 9 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 666 lines |
| Parity: grants match the migrations | pass | 0 differences in 107 lines |
| Speed: leads list under 3 s | pass | median 2,658 ms (2,448 / 2,658 / 2,790); 2,236 rows |
| Speed: Home under 3 s | pass | median 1,673 ms (1,673 / 1,383 / 1,919); 2,236 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | fail | — |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against dev) |

Failed tests (1):
- hosted: Hosted: email code on
