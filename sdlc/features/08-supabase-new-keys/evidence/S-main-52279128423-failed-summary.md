## Regression summary: staging

- Target: staging
- Tested commit: 33dbd17d48ed56c850f06b91db6ff824e97ba9e5
- Base URL: https://pulsebay-aw8twnarr-pulsebay-ai.vercel.app
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/52279128423
- Date: 2026-12-28 16:24 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 521 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 0 | 3 | 0 | 0 |
| e2e | 0 | 0 | 103 | 0 |
| smoke | 10 | 0 | 0 | 0 |
| speed-data | 0 | 0 | 1 | 0 |
| hosted | 0 | 0 | 14 | 0 |
| csp | 0 | 0 | 16 | 0 |

## Hosted checks (staging)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | fail | — |
| Parity: no unrecorded objects | fail | — |
| Parity: grants match the migrations | fail | — |
| Speed: leads list under 3 s | fail | — |
| Speed: Home under 3 s | fail | — |
| Hosted: public sign-up off | fail | — |
| Hosted: email code on | fail | — |
| Hosted: authenticator (TOTP) on | fail | — |
| Hosted: admin function deployed | fail | — |
| Hosted: RLS with real tokens | fail | — |
| Hosted: SMTP sign-in email accepted | fail | — |
| Hosted: email job ran | fail | — |
| Hosted: test email accepted by SES | fail | — |
| Hosted: sample proposal accepted by SES | fail | — |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |
