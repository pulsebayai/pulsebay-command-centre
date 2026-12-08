## Regression summary: dev

- Target: dev
- Tested commit: 0123456789abcdef0123456789abcdef01234567
- Base URL: http://127.0.0.1:4173
- Run: https://github.example.test/example-org/example-repo/actions/runs/4242
- Date: <date>

| Suite | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| unit | 2 | 1 | 1 | 0 |
| hooks | 4 | 1 | 0 | 0 |
| db | 6 | 1 | 1 | 0 |
| guards | 1 | 0 | 0 | 0 |
| e2e | 1 | 1 | 0 | 0 |
| hosted | 5 | 4 | 1 | 0 |

| Job | Result |
|---|---|
| db | not run (SQL checks never run against dev) |

Failed tests (8):
- unit: Field option rows > unit check that fails on purpose
- hooks: hook case that fails on purpose
- db: db check that fails on purpose
- e2e: specs/leads.spec.ts › Hosted: RLS with real tokens
- hosted: hosted/parity.spec.ts › Parity: no unrecorded objects
- hosted: hosted/parity.spec.ts › Parity: grants match the migrations
- hosted: hosted/speed.spec.ts › Speed: leads list under 3 s
- hosted: hosted/speed.spec.ts › Speed: Home under 3 s
