# 05b D-main · dev regression run 51552413451, attempt 1 · summary

- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51552413451 (dispatched from `main`, 2855ad521034f9a939d0cd027c3735e644b47572, target dev)
- Conclusion: failure, one row: "Speed: leads list under 3 s" (3,987 / 10,946 / 3,001 ms). Everything else passed.
- Reading: one slow spell on dev, not 05b. 05b changes no migration, query or screen of the leads list; the same code on dev measured 1,826 ms 75 minutes earlier (run 51540048750); Home reads the same leads and passed (1,790 ms) in this run; the list's median in the 19 earlier dev runs read was 1,575 to 2,658 ms. The failed job is re-run once.
- Copied by: the project thread, 2026-12-24, from the job's log (artifact downloads are blocked from this workspace)

## Regression summary as printed in the job log
## Regression summary: dev

- Target: dev
- Tested commit: 2855ad521034f9a939d0cd027c3735e644b47572
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51552413451
- Date: 2026-12-24 14:53 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 490 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 89 | 0 | 0 | 0 |
| smoke | 9 | 0 | 1 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 10 | 1 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | pass | 10 of 10 migrations |
| Parity: no unrecorded objects | pass | 0 differences in 902 lines |
| Parity: grants match the migrations | pass | 0 differences in 120 lines |
| Speed: leads list under 3 s | fail | median 3,987 ms (3,987 / 10,946 / 3,001); 2,377 rows; not under 3,000 ms |
| Speed: Home under 3 s | pass | median 1,790 ms (1,790 / 2,048 / 1,500); 2,377 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |

Failed tests (1):
- hosted: hosted/speed.spec.ts › Speed: leads list under 3 s
