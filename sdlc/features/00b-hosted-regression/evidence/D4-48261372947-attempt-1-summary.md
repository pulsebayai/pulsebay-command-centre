## Regression summary: dev

- Target: dev
- Tested commit: 6455bc238c89455533963d36221aeb9db17b49c8
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48261372947
- Date: 2026-12-09 14:11 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 269 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 23 | 0 | 0 | 0 |
| smoke | 6 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 9 | 2 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 7 of 7 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 558 lines |
| Parity: grants match the migrations | pass | 0 differences in 100 lines |
| Speed: leads list under 3 s | fail | median 9,164 ms (9,214 / 8,939 / 9,164); 2,018 rows; not under 3,000 ms |
| Speed: Home under 3 s | fail | median 8,894 ms (8,893 / 9,107 / 8,894); 2,018 rows; not under 3,000 ms |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against dev) |

Failed tests (4):
- hosted: hosted/speed.spec.ts › Speed: leads list under 3 s
- hosted: hosted/speed.spec.ts › Speed: Home under 3 s
- hosted: Speed: leads list under 3 s
- hosted: Speed: Home under 3 s
