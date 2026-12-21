# Dev regression 48763545314, attempt 2 (re-run of the failed job; 8b evidence)

Result: **passed**. Job 149920474236. First full dev run after 04's 8a dev push, on merged `main` 9bd7a69. Used as 8b evidence in place of the first nightly (Sankar, 2026-12-11: don't wait for 02:00).

## Regression summary: dev

- Target: dev
- Tested commit: 9bd7a695e5a795853cfb45c11dcbf75e3e5a15b7
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48763545314
- Run attempt: 2
- Date: 2026-12-11 16:26 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 283 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 62 | 0 | 0 | 0 |
| smoke | 7 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 11 | 0 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 9 of 9 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 666 lines |
| Parity: grants match the migrations | pass | 0 differences in 107 lines |
| Speed: leads list under 3 s | pass | median 1,554 ms (1,732 / 1,554 / 1,542); 2,067 rows |
| Speed: Home under 3 s | pass | median 1,743 ms (1,830 / 1,743 / 1,282); 2,067 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against dev) |
