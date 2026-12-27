## Regression summary: staging

- Target: staging
- Tested commit: 41bc9bf02c7b8aceca67653c2de4bbc2789dea06
- Base URL: https://pulsebay-lri0cgurb-pulsebay-ai.vercel.app
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/52047524024
- Date: 2026-12-27 08:42 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 518 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 95 | 0 | 0 | 0 |
| smoke | 10 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 13 | 0 | 0 | 0 |
| csp | 16 | 0 | 0 | 0 |

## Hosted checks (staging)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 12 of 12 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 1003 lines |
| Parity: grants match the migrations | pass | 0 differences in 131 lines |
| Speed: leads list under 3 s | pass | median 1,827 ms (1,952 / 1,827 / 1,740); 2,163 rows |
| Speed: Home under 3 s | pass | median 2,054 ms (2,319 / 2,054 / 1,479); 2,163 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |
| Hosted: email job ran | pass | the email job last ran 0.0 hours ago |
| Hosted: test email accepted by SES | pass | the key was refused another sender and an outside address, then SES accepted the test email |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
