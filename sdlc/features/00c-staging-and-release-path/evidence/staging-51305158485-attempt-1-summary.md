## Regression summary: staging

- Target: staging
- Tested commit: 876250efd1e62c18452a40aa17eaae0753937cd8
- Base URL: https://pulsebay-rk6bhrggr-pulsebay-ai.vercel.app
- Run: https://github.com/pulsebayai/pulsebay-command-centre/actions/runs/51305158485
- Date: 2026-12-23 15:38 IST

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| smoke | 7 | 1 | 1 | 0 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against hosted projects) |

Failed tests (1):
- smoke: smoke/smoke.spec.ts › 5. security headers on /, /leads and /build-target.json
