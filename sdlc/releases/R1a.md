# Release R1a — Foundation and leads
Commit: `f940abc313d38b68647a438162eff3a48ea243d2` (fixed 31 December 2026) · Date live: 31 December 2026, 12:26 IST · Features: 01, 02, 03, 00, 00b, 00c, 04, 05a, 05b, 06a, 06b, 06c, 08, 09 (database part), 10, 11, 13 · Approved by: Sankar, 31 December 2026 ("Menu works, go live today")

Steps and open points: `R1a/go-live-checklist.md`. Evidence: the summaries in `R1a/evidence/`; full results are kept 30 days on GitHub.

## Automated regression
| Suite | Env | Run | Passed | Failed | Skipped | Flaky |
|---|---|---|---:|---:|---:|---:|
| Unit | CI | 52910379032 | 1043 | 0 | 0 | 0 |
| Hooks and tools | CI | 52910379032 | 1316 | 0 | 0 | 0 |
| Database and security, every migration twice | CI | 52910379032 | 1254 | 0 | 0 | 0 |
| Browser (guards, fixtures, auth, e2e, smoke) | CI | 52910379032 | 653 | 0 | 1 | 0 |
| Full regression | staging | 52911624363 | 685 | 0 | 0 | 0 |
| Hosted checks (part of the 685) | staging | 52911624363 | 14 | 0 | 0 | 0 |
| Rehearsal of the live check | staging | 52911642360 | 10 | 0 | 1 | 0 |

- Lint, typecheck and build passed in the CI run. It tested pull request 87 merged into `main`; its files are identical to the release commit's.
- The rehearsal created and removed no rows.
- Database restore test: passed, 7 of 7, on 29 December (`R1a/evidence/restore-test-2026-12-29.md`).

## Acceptance criteria covered (new in this release)
Everything is new in the first release. Each feature's spec lists its criteria and the tests for them, and its `evidence/` folder or plan holds the proof: `sdlc/features/`, folders 00, 00b, 00c, 04, 05, 05b, 06, 06b, 06c, 08, 09, 10, 11 and 13. Features 01 to 03 were built before those documents began; the full regression covers their flows. All those tests are in the runs above.

## Manual checklist (staging)
Done by Sankar on 29 December 2026: "I have done all the staging checklist, everything looks good except the last point which is to use in mobile browser."
- [x] Sign in and out
- [x] Key screens
- [x] One real path from start to finish: lead, proposal, approval, outcome
- [x] No content-security errors: by the automated checks (`csp`, 16 passed), not by hand
- [x] One more sign-in, after production's address was added: Sankar, 31 December, on `f5e85b2`
- [x] Mobile width: not passed on 29 December; fixed on 31 December (PR 87) and checked by Sankar on his phone the same day. Nothing else changed since his walk-through, so the other lines stand

## Prod smoke (after deploy)
| Suite | Run | Passed | Failed |
|---|---|---:|---:|
| Smoke, on https://cc.pulsebay.in | 52920324163 | 10 | 0 |

One test is skipped by design: the client portal, which comes in 1b. The run used the tests of `main` at `54743b5`; since the release commit only documents had changed.

## Known issues / waivers
- **K1, fixed:** on a phone, the menu was cut off after Home (roadmap 13). Fixed by PR 87 before sign-off, at Sankar's choice. The first release version, `f5e85b2`, is replaced for this reason; its test summaries stay in `R1a/evidence/`.
- **F1:** no notice to the other super admin about a tariff change, and no audit log screen. Accepted by Sankar on 27 December; both come in 1b.
- **Legal texts:** approved by the owner on Claude's research, no lawyer consulted. A lawyer reviews them in March 2027 (E5).
- **L1**, the registration desk and anti-money-laundering, is parked by Sankar.
- **Logs** are kept for less than CERT-In's 180 days: a risk Sankar accepted on 28 December.
- **Dev was slow on 31 December:** Home took 4.7 s against the 3 s limit in the scheduled run 52876643935. Staging, on the same app code, was green the day before (52659823409, 1.5 s).
- Production's database isn't compared with the code by an automatic check (T4).
