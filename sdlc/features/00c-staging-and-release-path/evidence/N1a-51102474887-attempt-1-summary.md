## Regression summary: dev

- Target: dev
- Tested commit: 95b5c1cbd3619e1c2f06128924285e2ec978513d
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51102474887
- Date: 2026-12-22 21:37 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 283 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 62 | 0 | 0 | 0 |
| smoke | 7 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 11 | 0 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 9 of 9 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 666 lines |
| Parity: grants match the migrations | pass | 0 differences in 107 lines |
| Speed: leads list under 3 s | pass | median 2,499 ms (2,611 / 2,499 / 2,278); 2,223 rows |
| Speed: Home under 3 s | pass | median 1,591 ms (1,591 / 1,415 / 2,047); 2,223 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | missing — counted as failed | — |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against dev) |

Failed tests (1):
- hosted: Hosted: email code on
