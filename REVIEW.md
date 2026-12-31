# Review instructions — Pulsebay Command Centre

For the `sdlc-reviewer` at Stage 5, and for any AI review of a pull request. Read the feature's `spec.md` and `plan.md` and `sdlc/product/architecture.md` first; this file is the checklist on top of them.

## How to report
- Make three passes over the diff (`git diff main...HEAD`): **Bugs**, **Security**, **Compliance**.
- Rank every finding:
  - **Important:** a bug, a security or privacy gap, a broken rule below, out-of-scope change, or a weakened test. It is fixed before the PR is opened (builder for code, tester for tests).
  - **Nit:** minor wording, naming or tidiness. Optional.
- For each finding give the file and line, what is wrong, and a concrete failure scenario (input or state → wrong result).
- Skip anything CI already enforces (lint, types, failing tests). Do flag a check that didn't run on the PR's last code commit.

## Bugs
Logic errors, edge cases and regressions, plus:
- **Must-not-break flows** (`product.md`): two-step sign-in, the fresh-code check, the 60-minute idle sign-out, team management and the audit log, versioned prices, the lead rules, landlord visibility.
- **Money in paise** (`bigint`), never rupees in floats. **Dates in IST**: India calendar dates come from `today_ist()`; timestamps are stored in UTC and shown in Asia/Kolkata.
- **History is kept:** versioned rows (tariffs, billing models) and append-only tables (`lead_activities`, `audit_events`, `business_events`) are never updated or deleted; a change starts a new version or adds a row.
- **UI states:** every list has empty, loading and error states.
- **UI structure:** a `<label>` wraps only a single text box or drop-down; rows of options are labelled groups (`role="group"` with `aria-labelledby`). No colour-only meaning.

## Security
- **Writes** go only through `security definer` functions that check permission with `require()`. No new table grant of insert, update or delete to browsers (`anon`, `authenticated`).
- **`aal2` and `mfa_fresh` intact:** every table keeps its restrictive `aal2` policy; sensitive actions still need `mfa_fresh`. No policy loosened, no browser grants added.
- **Roles:** landlords never see leads, settings or KYC; KYC files only for KYC verifiers. No unmasked Aadhaar anywhere. No KYC in Hub.
- **Secrets:** `secrets.*` appear only in `.github/workflows/regression.yml`, `.github/workflows/migrate-dev.yml` (`DEV_MIGRATIONS_DB_URL` alone, in one step), `.github/workflows/deploy-dev-functions.yml` (`DEV_FUNCTIONS_TOKEN` alone, in one step), `.github/workflows/restore-test.yml` (`DRILL_DB_URL` alone, in one step), `.github/workflows/file-restore-test.yml` (`DRILL_MAIN_ACCOUNT` and `DRILL_BACKUP_ACCOUNT`, account numbers, in one step) and `.github/workflows/update-staging.yml` (`STAGING_MIGRATIONS_DB_URL` and `STAGING_FUNCTIONS_TOKEN`, in one step), never in `ci.yml`, never in a `VITE_*` variable, the browser bundle, a trace or a log. The service key stays in the Node test process and never goes through Playwright's `request` fixture.
- **Fixtures:** `.test`-only emails (`@example.test`) and made-up names. No regulated data: Aadhaar in any form, PAN, GSTIN, CIN or bank details of real people or firms, KYC documents, real customer or lead names and contacts. The app never sends email to `.test` addresses.
- **Logs** carry no sensitive content.
- **Production gate:** `.claude/hooks/**` and `.claude/settings.json` are not weakened; nothing pushes to `main`, merges except through the gate's one checked form (CLAUDE.md, Merging), deploys, or runs `supabase db push` against staging or prod.

## Compliance
- **Matches the spec and plan:** every change traces to an FR or a plan step; files outside `plan.md` "Files that change" are Important unless logged under "Deviations from plan".
- **Migrations:** additive, idempotent (safe to run twice), one transaction each, named `YYYYMMDDNNNNNN_slug.sql`, added only by the schema-lock feature. No edit to a migration that has run on a hosted project. New lead columns recreate `lead_overview` in the same migration.
- **Role prefix matches the files touched** (`git log --format='%h %s' main..HEAD` and `git show --stat <sha>`): `build:` never touches a test path (`tests/**`, `web/e2e/**`, `web/src/**/*.test.ts(x)`, `**/fixtures/**`); `test:` never touches source, migrations or config outside the test paths; `plan:`, `arch:` and `design:` touch only their docs.
- **Tests:** no test weakened, loosened, skipped or deleted to pass. No `waitForTimeout` or sleeps in `web/e2e` (the TOTP window helper is the one exception). `retries: 0`; no `.only`; any `skip` or `fixme` the spec doesn't name is Important.
- **Shared files:** on a feature branch, no edit to `roadmap.md`, and none to `architecture.md` without the architecture lock.
- **Docs:** docs affected by the change are updated in the same PR; copy is plain English.
