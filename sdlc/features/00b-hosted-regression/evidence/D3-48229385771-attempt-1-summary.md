## Regression summary: dev

- Target: dev
- Tested commit: 53c9e3b601d22012108e8210e349177610d21eb5
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48229385771
- Date: 2026-12-09 10:08 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 236 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 17 | 1 | 5 | 0 |
| smoke | 6 | 0 | 0 | 0 |
| hosted | 9 | 0 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 7 of 7 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 558 lines |
| Parity: grants match the migrations | pass | 0 differences in 100 lines |
| Speed: leads list under 3 s | missing — counted as failed | — |
| Speed: Home under 3 s | missing — counted as failed | — |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against dev) |

Failed tests (3):
- e2e: specs/team.spec.ts › saved super sign-in › step 1: inviting after 11 minutes asks for the code; a wrong code shows the error, the right one invites; the page scrolls again
- hosted: Speed: leads list under 3 s
- hosted: Speed: Home under 3 s
