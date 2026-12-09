## Regression summary: dev

- Target: dev
- Tested commit: 4f960e2488da76d03dd6c8ea761bbe946e763ab5
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48345704885
- Date: 2026-12-09 21:47 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 283 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 23 | 0 | 0 | 0 |
| smoke | 6 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 3 | 8 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | fail | 8 of 9 migrations |
| Parity: no unrecorded objects | fail | 2 differences in 558 lines |
| Parity: grants match the migrations | fail | 1 difference in 99 lines |
| Speed: leads list under 3 s | fail | median 1,768 ms (2,286 / 1,768 / 1,690); 2,024 rows; not under 1 ms |
| Speed: Home under 3 s | fail | median 1,890 ms (2,081 / 1,351 / 1,890); 2,024 rows; not under 1 ms |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | fail | OPTIONS /functions/v1/admin-parity-proof-missing answered 404, expected 200 |
| Hosted: RLS with real tokens | fail | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads; P1 plant: staff read 5 leads, expected 0 |
| Hosted: SMTP sign-in email accepted | fail | POST /auth/v1/otp answered 422, expected 200: Signups not allowed for otp |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against dev) |

Failed tests (16):
- hosted: hosted/hosted.spec.ts › Hosted: admin function deployed
- hosted: hosted/hosted.spec.ts › Hosted: RLS with real tokens
- hosted: hosted/hosted.spec.ts › Hosted: SMTP sign-in email accepted
- hosted: hosted/parity.spec.ts › Parity: every migration applied
- hosted: hosted/parity.spec.ts › Parity: no unrecorded objects
- hosted: hosted/parity.spec.ts › Parity: grants match the migrations
- hosted: hosted/speed.spec.ts › Speed: leads list under 3 s
- hosted: hosted/speed.spec.ts › Speed: Home under 3 s
- hosted: Parity: every migration applied
- hosted: Parity: no unrecorded objects
- hosted: Parity: grants match the migrations
- hosted: Speed: leads list under 3 s
- hosted: Speed: Home under 3 s
- hosted: Hosted: admin function deployed
- hosted: Hosted: RLS with real tokens
- hosted: Hosted: SMTP sign-in email accepted
