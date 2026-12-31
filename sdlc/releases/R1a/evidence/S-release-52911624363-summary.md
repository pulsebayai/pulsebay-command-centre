## Regression summary: staging

- Target: staging
- Tested commit: f940abc313d38b68647a438162eff3a48ea243d2
- Base URL: https://pulsebay-po533dpfg-pulsebay-ai.vercel.app
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/52911624363
- Date: 2026-12-31 11:38 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 521 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 118 | 0 | 0 | 0 |
| smoke | 11 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 14 | 0 | 0 | 0 |
| csp | 16 | 0 | 0 | 0 |

## Hosted checks (staging)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 16 of 16 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 1046 lines |
| Parity: grants match the migrations | pass | 0 differences in 136 lines |
| Speed: leads list under 3 s | pass | median 1,812 ms (1,812 / 1,769 / 2,693); 2,326 rows |
| Speed: Home under 3 s | pass | median 1,286 ms (1,759 / 1,286 / 1,160); 2,326 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |
| Hosted: email job ran | pass | the email job last ran 0.1 hours ago |
| Hosted: test email accepted by SES | pass | the key was refused another sender and an outside address, then SES accepted the test email |
| Hosted: sample proposal accepted by SES | pass | SES accepted a sample proposal, with its reply and bounce addresses |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
