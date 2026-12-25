## Regression summary: dev

- Target: dev
- Tested commit: 6f1a5447e22431bae07e8010c616e7090835f987
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51720953127
- Date: 2026-12-25 09:43 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 518 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 90 | 1 | 4 | 0 |
| smoke | 9 | 0 | 1 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 12 | 1 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 12 of 12 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 1003 lines |
| Parity: grants match the migrations | pass | 0 differences in 131 lines |
| Speed: leads list under 3 s | pass | median 1,983 ms (2,051 / 1,983 / 1,785); 2,557 rows |
| Speed: Home under 3 s | pass | median 1,430 ms (1,642 / 1,430 / 1,388); 2,557 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |
| Hosted: email job ran | pass | the email job last ran 0.1 hours ago |
| Hosted: test email accepted by SES | fail | policy_open: the AWS key could send from another address, or to an outside one |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |

Failed tests (2):
- e2e: specs/approvals.spec.ts › journey at 1280 × 800 › 2. the super admin rejects it on /approvals with a fresh code and a reason
- hosted: hosted/emails.spec.ts › Hosted: test email accepted by SES
