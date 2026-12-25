## Regression summary: dev

- Target: dev
- Tested commit: 8e42552bbbcd68b5a18600e9a7ae6f04df30c841
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51717908328
- Date: 2026-12-25 09:16 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 518 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 95 | 0 | 0 | 0 |
| smoke | 9 | 0 | 1 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 12 | 1 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 12 of 12 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 1003 lines |
| Parity: grants match the migrations | pass | 0 differences in 131 lines |
| Speed: leads list under 3 s | pass | median 1,732 ms (1,732 / 1,690 / 2,283); 2,534 rows |
| Speed: Home under 3 s | pass | median 1,917 ms (1,968 / 1,917 / 1,403); 2,534 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |
| Hosted: email job ran | pass | the email job last ran 0.0 hours ago |
| Hosted: test email accepted by SES | fail | policy_open: the AWS key could send from another address, or to an outside one |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |

Failed tests (1):
- hosted: hosted/emails.spec.ts › Hosted: test email accepted by SES
