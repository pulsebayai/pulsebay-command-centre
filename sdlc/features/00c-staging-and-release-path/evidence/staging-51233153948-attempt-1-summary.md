## Regression summary: staging

- Target: staging
- Tested commit: 0a43f657bfdebd57d1f8d5c2c178ce541afd3331
- Base URL: https://pulsebay-ehxcqw004-pulsebay-ai.vercel.app
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51233153948
- Date: 2026-12-23 08:33 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 479 | 3 | 0 | 0 |
| fixtures | 0 | 1 | 0 | 0 |
| auth | 0 | 0 | 3 | 0 |
| e2e | 0 | 0 | 62 | 0 |
| smoke | 9 | 0 | 0 | 0 |
| speed-data | 0 | 0 | 1 | 0 |
| hosted | 0 | 0 | 11 | 0 |
| csp | 0 | 0 | 16 | 0 |
| playwright (outside tests) | — | 1 | — | — |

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

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |

Failed tests (16):
- guards: fixtures/guard.spec.ts › child runs refuse a mismatched build before any network call (N3, AC-3) › child playwright test --project=fixtures refuses with the build guard message
- guards: fixtures/guard.spec.ts › child runs refuse a mismatched build before any network call (N3, AC-3) › child playwright test --project=smoke refuses with the build guard message
- guards: fixtures/guard.spec.ts › smoke with E2E_BASE_URL: the origin comes from <base>/build-target.json (FR-3.5) › the write listener watches the file's origin (not E2E_SUPABASE_URL), read before any page opens
- fixtures: fixtures.setup.ts › reset the fixture users; nothing else changes
- playwright (outside tests): Error: Run scope: skipped on dev (the fixtures project recorded no run start for this run)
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
