# 06a D-branch · dev regression run 51615898520 · summary

- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51615898520 (`claude/project-thread-mpons9`, 98af50f9af19556131957c8e9a12c86e3ae5eb19, target dev)
- Conclusion: success. 608 passed; hosted-row gate 11 of 11.
- Before it: Migrate dev previewed (run 51615452635) and applied (run 51615608727) `20261224000011_action_list.sql`, then found nothing left to apply.
- Copied by: the project thread, 2026-12-24, from the job's log (artifact downloads are blocked from this workspace)

## Regression summary as printed in the job log
## Regression summary: dev

- Target: dev
- Tested commit: 98af50f9af19556131957c8e9a12c86e3ae5eb19
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51615898520
- Date: 2026-12-24 21:18 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 490 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 93 | 0 | 0 | 0 |
| smoke | 9 | 0 | 1 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 11 | 0 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 11 of 11 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 947 lines |
| Parity: grants match the migrations | pass | 0 differences in 125 lines |
| Speed: leads list under 3 s | pass | median 2,434 ms (2,434 / 1,801 / 2,454); 2,419 rows |
| Speed: Home under 3 s | pass | median 2,248 ms (2,214 / 2,305 / 2,248); 2,419 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
