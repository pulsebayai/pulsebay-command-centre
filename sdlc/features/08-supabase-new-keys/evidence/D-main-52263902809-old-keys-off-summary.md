## Regression summary: dev

- Target: dev
- Tested commit: 1bbd3d60a73b524dc563ad8e8220670e4ca5c24f
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/52263902809
- Date: 2026-12-28 14:57 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 521 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 103 | 0 | 0 | 0 |
| smoke | 9 | 0 | 1 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 14 | 0 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 16 of 16 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 1046 lines |
| Parity: grants match the migrations | pass | 0 differences in 136 lines |
| Speed: leads list under 3 s | pass | median 2,601 ms (5,279 / 1,971 / 2,601); 2,856 rows |
| Speed: Home under 3 s | pass | median 2,469 ms (2,469 / 2,671 / 1,542); 2,856 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |
| Hosted: email job ran | pass | the email job last ran 0.0 hours ago |
| Hosted: test email accepted by SES | pass | the key was refused another sender and an outside address, then SES accepted the test email |
| Hosted: sample proposal accepted by SES | pass | SES accepted a sample proposal, with its reply and bounce addresses |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
