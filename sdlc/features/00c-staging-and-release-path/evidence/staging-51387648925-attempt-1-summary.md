## Regression summary: staging

- Target: staging
- Tested commit: 3222aaaa888ac8226071d1a6ec860c1174520683
- Base URL: https://pulsebay-56oaqqjm8-pulsebay-ai.vercel.app
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51387648925
- Date: 2026-12-23 22:37 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| guards | 490 | 0 | 0 | 0 |
| fixtures | 1 | 0 | 0 | 0 |
| auth | 3 | 0 | 0 | 0 |
| e2e | 62 | 2 | 20 | 0 |
| smoke | 10 | 0 | 0 | 0 |
| speed-data | 1 | 0 | 0 | 0 |
| hosted | 8 | 3 | 0 | 0 |
| csp | 16 | 0 | 0 | 0 |

## Hosted checks (staging)
| Check | Result | Detail |
|---|---|---|
| Parity: every migration applied | fail | 9 of 10 migrations |
| Parity: no unrecorded objects | fail | 236 differences in 902 lines |
| Parity: grants match the migrations | fail | 13 differences in 120 lines |
| Speed: leads list under 3 s | pass | median 1,829 ms (2,422 / 1,829 / 1,797); 2,039 rows |
| Speed: Home under 3 s | pass | median 1,573 ms (1,735 / 1,517 / 1,573); 2,039 rows |
| Hosted: public sign-up off | pass | disable_signup is true |
| Hosted: email code on | pass | external.email is true |
| Hosted: authenticator (TOTP) on | pass | aal is "aal2" and amr methods are ["totp","otp"] |
| Hosted: admin function deployed | pass | OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401 |
| Hosted: RLS with real tokens | pass | anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 5 leads |
| Hosted: SMTP sign-in email accepted | pass | POST /auth/v1/otp answered 200 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |

Failed tests (5):
- e2e: specs/proposals-access.spec.ts › landlord › on /proposals/{id}: "Proposal", "Proposals are for the Pulsebay team", "Go to Home"; no spinner and no request to any proposal relation
- e2e: specs/proposals.spec.ts › journey desk-staff: staff at 1280 × 800, super admin at 390 × 844 › 1. the staff user sees S-LP-EMPTY-OPEN on the lead page, with "New proposal"
- hosted: hosted/parity.spec.ts › Parity: every migration applied
- hosted: hosted/parity.spec.ts › Parity: no unrecorded objects
- hosted: hosted/parity.spec.ts › Parity: grants match the migrations
