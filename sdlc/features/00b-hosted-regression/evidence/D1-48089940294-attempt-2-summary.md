## Regression summary: dev

- Target: dev
- Tested commit: 68fb363afed0e12643b566b42f8f519971a56dce
- Base URL: http://127.0.0.1:4173
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/48089940294
- Run attempt: 2
- Date: 2026-12-08 21:33 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 123 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 23 | 0 | 0 | 0 |
| smoke | 6 | 0 | 0 | 0 |

## Hosted checks (dev)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | missing — counted as failed | — |
| Parity: no unrecorded objects | missing — counted as failed | — |
| Parity: grants match the migrations | missing — counted as failed | — |
| Speed: leads list under 3 s | missing — counted as failed | — |
| Speed: Home under 3 s | missing — counted as failed | — |
| Hosted: public sign-up off | missing — counted as failed | — |
| Hosted: email code on | missing — counted as failed | — |
| Hosted: authenticator (TOTP) on | missing — counted as failed | — |
| Hosted: admin function deployed | missing — counted as failed | — |
| Hosted: RLS with real tokens | missing — counted as failed | — |
| Hosted: SMTP sign-in email accepted | missing — counted as failed | — |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against dev) |

Failed tests (11):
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
