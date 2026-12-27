## Regression summary: dev

- Target: dev
- Tested commit: d883d77d1ab7629c2a2a65074af964f4416b70be
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/52050576954
- Date: 2026-12-27 09:10 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 521 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 98 | 0 | 0 | 0 |
| smoke | 9 | 0 | 1 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 14 | 0 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 13 of 13 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 1042 lines |
| Parity: grants match the migrations | pass | 0 differences in 136 lines |
| Speed: leads list under 3 s | pass | median 1,880 ms (1,880 / 2,267 / 1,630); 2,695 rows |
| Speed: Home under 3 s | pass | median 1,445 ms (1,484 / 1,445 / 1,403); 2,695 rows |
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
