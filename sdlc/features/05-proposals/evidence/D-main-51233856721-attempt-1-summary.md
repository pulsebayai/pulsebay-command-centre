## Regression summary: dev

- Target: dev
- Tested commit: f55855c6200478175e9052f9d9e2f8e429e054e0
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51233856721
- Date: 2026-12-23 08:36 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 283 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 2 | 1 | 0 | 0 |
| e2e | 0 | 0 | 84 | 0 |
| smoke | 8 | 0 | 0 | 0 |
| speed-data | 0 | 0 | 1 | 0 |
| hosted | 0 | 0 | 11 | 0 |

## Hosted checks (dev)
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

| Job | Result |
|---|---|
| db | not run (SQL checks never run against dev) |

Failed tests (12):
- auth: auth.setup.ts › authenticator set-up for landlord
- hosted: Parity: every migration applied
- hosted: Parity: no unrecorded objects
- hosted: Parity: grants match the migrations
- hosted: Speed: leads list under 3 s
- hosted: Speed: Home under 3 s
- hosted: Hosted: public sign-up off
- hosted: Hosted: email code on
- hosted: Hosted: authenticator (TOTP) on
- hosted: Hosted: admin function deployed
- hosted: Hosted: RLS with real tokens
- hosted: Hosted: SMTP sign-in email accepted
