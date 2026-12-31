# Release R1a — Foundation and leads
Commit: `f5e85b27cb7b02a1de61cebf1a94e80123f8b00f` (fixed 29 December 2026) · Date live: not yet · Features: 01, 02, 03, 00, 00b, 00c, 04, 05a, 05b, 06a, 06b, 06c, 08, 09 (database part), 10, 11 · Approved by: **not yet**

Steps and open points: `R1a/go-live-checklist.md`. Evidence: the summaries in `R1a/evidence/`; full results are kept 30 days on GitHub.

## Automated regression
| Suite | Env | Run | Passed | Failed | Skipped | Flaky |
|---|---|---|---:|---:|---:|---:|
| Unit | CI | 52515010758 | 1043 | 0 | 0 | 0 |
| Hooks and tools | CI | 52515010758 | 1316 | 0 | 0 | 0 |
| Database and security, every migration twice | CI | 52515010758 | 1254 | 0 | 0 | 0 |
| Browser (guards, fixtures, auth, e2e, smoke) | CI | 52515010758 | 638 | 0 | 1 | 0 |
| Full regression | staging | 52516514734 | 670 | 0 | 0 | 0 |
| Hosted checks (part of the 670) | staging | 52516514734 | 14 | 0 | 0 | 0 |
| Rehearsal of the live check | staging | 52516535418 | 10 | 0 | 1 | 0 |

- Lint, typecheck and build passed in the CI run. It tested pull request 77 merged into `main`; its files are identical to the release commit's.
- The rehearsal created and removed no rows.
- Database restore test: passed, 7 of 7, on 29 December (`R1a/evidence/restore-test-2026-12-29.md`).

## Acceptance criteria covered (new in this release)
Everything is new in the first release. Each feature's spec lists its criteria and the tests for them, and its `evidence/` folder or plan holds the proof: `sdlc/features/`, folders 00, 00b, 00c, 04, 05, 05b, 06, 06b, 06c, 08, 09, 10 and 11. Features 01 to 03 were built before those documents began; the full regression covers their flows. All those tests are in the runs above.

## Manual checklist (staging)
Done by Sankar on 29 December 2026: "I have done all the staging checklist, everything looks good except the last point which is to use in mobile browser."
- [x] Sign in and out
- [x] Key screens
- [x] One real path from start to finish: lead, proposal, approval, outcome
- [x] No content-security errors: by the automated checks (`csp`, 16 passed), not by hand
- [ ] Mobile width: **not passed**, known issue K1
- [ ] One more sign-in on the release commit

## Prod smoke (after deploy)
| Suite | Run | Passed | Failed |
|---|---|---:|---:|
| – | not run yet | – | – |

## Known issues / waivers
- **K1: on a phone, the menu is cut off after Home** (roadmap 13). The PRD asks for phone use (NFR-09). Sankar accepts it or not at sign-off.
- **F1:** no notice to the other super admin about a tariff change, and no audit log screen. Accepted by Sankar on 27 December; both come in 1b.
- **Legal texts:** approved by the owner on Claude's research, no lawyer consulted. A lawyer reviews them in March 2027 (E5).
- **L1**, the registration desk and anti-money-laundering, is parked by Sankar.
- **Logs** are kept for less than CERT-In's 180 days: a risk Sankar accepted on 28 December.
- **Dev was slow on 31 December:** Home took 4.7 s against the 3 s limit in the scheduled run 52876643935. Staging, on the same app code, was green the day before (52659823409, 1.5 s).
- Production's database isn't compared with the code by an automatic check (T4).
