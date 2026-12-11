# Dev regression 48763545314, attempt 1 (manual dispatch after the 8a dev push)

Result: **failed (infrastructure, not 04)**. The reference Supabase stack on the runner didn't start: `failed to bind host port 0.0.0.0:54324/tcp: address already in use` (inbucket). Migrations 1–9 had applied to the reference before the container error. With no `reference.txt`, the three parity rows failed; every other row passed. Saved before re-running the failed job (architecture.md evidence rule).

Summary as printed by the run (job 149909361842):

## Regression summary: dev

- Target: dev
- Tested commit: 9bd7a695e5a795853cfb45c11dcbf75e3e5a15b7
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48763545314
- Date: 2026-12-11 16:06 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 283 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 62 | 0 | 0 | 0 |
| smoke | 7 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 8 | 3 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | fail | Error: reference.txt is missing |
| Parity: no unrecorded objects | fail | Error: reference.txt is missing |
| Parity: grants match the migrations | fail | Error: reference.txt is missing |
| Speed: leads list under 3 s | pass | median 1,858 ms (1,761 / 2,034 / 1,858); 2,041 rows |
| Speed: Home under 3 s | pass | median 1,640 ms (1,640 / 1,695 / 1,182); 2,041 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against dev) |

Failed tests (6):
- hosted: hosted/parity.spec.ts › Parity: every migration applied
- hosted: hosted/parity.spec.ts › Parity: no unrecorded objects
- hosted: hosted/parity.spec.ts › Parity: grants match the migrations
