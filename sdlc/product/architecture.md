# Architecture: Pulsebay Command Centre
Status: approved · Updated: 2026-12-08
Detail lives in the PRD v1.2 and the technical design (Claude Docs, Pulsebay Coworking project; see `docs/README.md`). This file holds the rules every session needs.

## Stack (as built)
- **Web:** React 19.3, Vite 8.3, TypeScript 7, Tailwind 4.3, TanStack Query 5, React Router 7, lucide-react. Same as Pulsebay Hub, so one way of working.
- **Tests:** oxlint 1.96 (lint; typescript-eslint doesn't support TS 7), Vitest 5 + jsdom + Testing Library (unit), Playwright 1.65 (e2e, smoke), `node --test` (hook and tool tests), Postgres DB checks with JUnit output.
- **Backend:** Supabase. Postgres with row-level security; Auth with email code and authenticator app; Deno edge functions (`admin`); pg_cron and pg_net for timed rules (from 06).
- **Hosting:** Vercel, one project, root `web/`. One app serves `cc.pulsebay.in` (staff) and `onboard.pulsebay.in` (portal) by hostname.
- **Email:** Amazon SES, Mumbai region, from `hi@mail.pulsebay.in`.
- **Files (from 1b):** S3 Mumbai, SSE-KMS customer key, GuardDuty malware scan, `verified/` copied to a locked backup in a second AWS account.

## Core entities
- `staff_users` (role super_admin | staff | landlord; kyc_verifier flag) → `staff_user_locations`; `staff_invites`.
- `locations` → `location_billing_models` (dated) → `operating_entities`; `landlords` → `landlord_locations`.
- `services` → `tariffs` (dated versions; a location's own price overrides the all-locations price).
- `ref_items` (lead sources, lost reasons), `aggregators`, `holidays`, `settings` (day counts).
- `leads` (LD- ref, one owner) → `lead_activities` (append-only); `short_term_enquiries` → optional lead.
- `audit_events` (who changed what, append-only) and `business_events` (what happened).
- From 1b: customers (PBC- IDs), legal entities, contacts, proposals, subscriptions, agreements, deposits, invoice periods.

## Auth & permissions model
- Sign-in by email code; there is no public sign-up, and accounts come only from a super-admin invite through `admin`. Then an authenticator code.
- A restrictive `aal2` policy on every table, so nothing is readable before the second step.
- Sensitive actions also need the authenticator code entered within the last 10 minutes (`mfa_fresh`).
- Browsers only read, through RLS. Every write goes through a `security definer` function that checks permission with `require()`. Tables grant no insert, update or delete to browsers.
- **super_admin:** Sankar and Raja, set in `seed.sql`; can't be changed in the app.
- **staff:** every location; KYC files only if a KYC verifier.
- **landlord:** own locations only; no leads, settings or KYC.
- A 60-minute idle sign-out.

## Cross-cutting rules
- **Money** in paise (bigint). **Dates** are India calendar dates (`today_ist()`); timestamps are stored in UTC and shown in Asia/Kolkata.
- **Versioned rows** (tariffs, billing models) are never edited: a guard trigger blocks it, and a change starts a new version. History tables are append-only.
- **Privileged changes** carry a reason (`pb.reason`) into `audit_events`.
- **Migrations** are additive, idempotent, one transaction each, named `YYYYMMDDNNNNNN_slug.sql`. Never edit one that has run on any hosted project; add a new one.
- **UI:**
  - plain-English copy;
  - every list has empty, loading and error states;
  - a `<label>` only wraps a single text box or drop-down, and rows of options are labelled groups;
  - no colour-only meaning;
  - desktop first, phone-aware.
- **Privacy:** no unmasked Aadhaar; no KYC in Hub; logs carry no sensitive content.

## External integrations
- **SES** (SMTP for sign-in codes now; API for the outbox from 06).
- **Pulsebay Hub** (from 1b): Hub edge functions `cc-projection` and `cc-tickets`, plus `companies.cc_customer_ref`. Hub has only production, so dev and staging use a fake Hub.
- **S3/KMS/GuardDuty** (1b). **Zoho Books** (Phase 2; IDs stored from 1d).

## Environments & deploy
| Env | Supabase | Web | Data |
|---|---|---|---|
| dev | `pulsebay-cc-dev` (Gmail account, ref jaqwsprupfztbsondmpc) | laptop `npm run dev`; CI-built app for nightly | made-up only |
| staging | `pulsebay-cc-staging` (Gmail account), created in 00 | Vercel Preview | made-up only |
| prod | `pulsebay-cc` (Pro, ai@pulsebay.in), created before the R1a release | Vercel Production, cc. and onboard.pulsebay.in | **real data only here** |

Code reaches prod only through Stage 5b:
1. PR → Sankar merges to `main`.
2. Migrations run per environment with `supabase db push --remote` by Sankar.
3. Staging regression and checklist.
4. Sign-off, then promote.

Claude's workspace can't run Docker or reach Supabase, so hosted checks run in GitHub Actions.

## Release & regression policy (every release)
Regression is the whole suite: lint, typecheck, unit, DB/security, e2e and build. Tests accumulate and are never edited to pass.
1. **Every PR:**
   - The full suite runs in GitHub Actions, and a PR merges only when green. The PR carries the AC → test → result table.
   - Jobs run in parallel with a target of about 10 minutes.
   - DB tests use a Postgres 16 service container built only from `tests/shim.sql` plus the migration files, and every migration is run twice.
   - E2E tests use their own ephemeral Supabase built from the migrations, so no shared database or secrets are needed. It is started by Supabase CLI 3.5.0 in GitHub Actions; `config.toml` auth settings are for that stack only (never `supabase config push`).
   - A schema change that only works on dev fails CI, by design.
2. **Nightly at 02:00 IST, plus manual dispatch:** the full suite against dev, with failures emailed to Sankar. It also covers what PR CI can't prove:
   - (a) **migration parity:** dev has every migration file applied and no unrecorded objects or grant differences (a pending-migrations check plus a schema-object and role-grant comparison for `anon`, `authenticated` and `service_role`);
   - (b) **speed:** key lists under 3 s on a realistic made-up volume (300 customers, 2,000 leads; NFR-02);
   - (c) **hosted-only behaviour:** public sign-up off, email code and TOTP enabled, SMTP sending, the `admin` function deployed, and RLS with real tokens.

   **Docs-only skip:** a change touching only `sdlc/**`, `docs/**` or `*.md` runs the "what changed" job and skips the suites. A code PR's last commit before merge must have a full green run, and evidence cites that run.
3. **Release gate before prod:** (a) `main` green · (b) regression passes against staging's deployed URL · (c) manual checklist signed off on staging · (d) Sankar approves. After the prod deploy, run **smoke tests only**. No data-writing test ever runs against prod.
4. **Evidence:** every CI and regression run uploads JUnit and Playwright JSON/HTML results, kept for **30 days**. Each release commits `sdlc/releases/<Rn>.md` and copies result summaries to `sdlc/releases/<Rn>/evidence/`, kept permanently.

**Release sign-off:** Sankar · **Evidence retention:** 30 days (full results), summaries permanently · **Regulated data never in fixtures:** Aadhaar (any form), PAN, GSTIN, CIN or bank details of real people or firms, KYC documents, real customer or lead names and contacts. Fixtures use made-up names and `@example.test` emails, and the app never sends email to `.test` addresses.

**Test paths** (tester only; builder never edits): `tests/**`, `web/e2e/**`, `web/src/**/*.test.ts(x)`, `**/fixtures/**`. `web/e2e/playwright.config.ts`, `tests/db-junit.mjs`, `tests/hooks/**` and `tests/tools/**` are tester-owned.

## Known debt & fragile areas
| Area | Risk | Coverage | Rule |
|---|---|---|---|
| ~~No CI~~ | covered by 00a | full suite on every PR | — |
| ~~Browser checks outside the repo~~ | covered by 00a | e2e for every must-not-break flow | — |
| Hosted `service_role` grants | high | none until 00b | Hosted projects don't grant `service_role` table access on `public`, while the local stack and CI do. Any `service_role` table access must be granted explicitly in a migration and covered by a DB check (fix in 00b) |
| No CSP header in `vercel.json` | medium | — | add in 00b or 1b |
| No code guard against emailing `.test` addresses | medium | — | the 06 outbox must add one |
| Production-gate hook is a guard against mistakes, not a security boundary | medium | `tests/hooks/production-gate.test.mjs` | Residual bypasses (interpreters and script files, runtime-built commands, existing aliases, `export` in an earlier call, `builtin`/`command export`, `pg_restore`/`pg_dump` to hosted hosts, R9's substring match) are listed in the 00 spec, FR-12. Never the only control: no prod secrets in Claude's workspace, Sankar's explicit OK for merges and deploys, prod migrations run only by Sankar. A new bypass found in review gets a hook test and a fix, or a line here |
| 5 React Compiler advisories, lint rules off | low | — | revisit when touching those files |
| RLS, `aal2`, `mfa_fresh`, `require` helpers (migration 1) | high | DB tests | DB tests first for any change |
| Version guard and audit triggers | high | DB tests | never bypass; new migration only |
| `lead_overview` is `select l.*` | medium | DB tests | adding lead columns means recreating the view in the same migration |
| Local DB tests use `@pulsebay.in` test users | low | local only | hosted runs use `.test` fixtures |
| Supabase CLI defaults to a local stack | low | — | always add `--remote` |
| Foundation gate (PRD 14.1): counsel and CA sign-offs, entity details, restore drill | high | — | must be done before the R1a release |

## Decision log
| Date | Decision | Reason | Feature |
|---|---|---|---|
| 2026-11-28 | Own Supabase project per environment, separate from Hub | Hub's sign-up trigger; a restore rolls back a whole project | 01 |
| 2026-11-28 | KYC and agreement files in S3 Mumbai (KMS, GuardDuty, locked replica of `verified/`, 90 days) | Cheaper than Supabase Storage; meets the scanning and immutable-backup needs | 1b |
| 2026-11-28 | Dev and staging use a fake Hub; the link is turned on in prod after a one-company test | Hub has only production | 1b |
| 2026-11-28 | Separate staff sign-ins for Hub and Command Centre | Different user sets and risk levels | 01 |
| 2026-11-28 | Prices follow pulsebay.in, not the tariff PDF | The website is kept current | 03 |
| 2026-12-01 | Virtual office no longer offered; Annex location closed; White Town is a proprietorship; billing models dated from 2026-04-01 | Owner decisions | 03 |
| 2026-12-01 | Adopt the AI-Native SDLC. All seven roles on Opus 5.5 (`claude-opus-5-5`); the builder is the first to move to a smaller model if cost bites | Separation of duties and stored evidence | 00 |
| 2026-12-01 | Evidence retention 30 days for full results; release summaries kept in the repo permanently | Owner decision, below the 90-day default; summaries outlive the artifacts | 00 |
| 2026-12-01 | No GitHub branch protection (free plan, private repo). Sankar explicitly OKs every merge, and the production-gate hook blocks pushes to `main` | Cost; the risk is accepted with these controls | 00 |
| 2026-12-01 | Hosted checks (dev, staging, prod smoke) run in GitHub Actions | Claude's workspace has no Docker and can't reach Supabase | 00 |
| 2026-12-02 | oxlint instead of ESLint | typescript-eslint doesn't support TS 7 | 00 |
| 2026-12-02 | E2E email codes via `generateLink` plus request interception; TOTP via the "type a key" secret; clock control for the 60- and 10-minute rules | No inbox needed; deterministic sign-in | 00 |
| 2026-12-02 | Dev fixture super admin via the bootstrap list | Super admins can't be made in the app | 00 |
| 2026-12-02 | Dev regression: one lane, writes only from CI, no purge (a clean dev means a rebuild) | History is append-only | 00 |
| 2026-12-02 | The production-gate hook also blocks `supabase config push` | Hosted auth settings are set by hand, not from the local `config.toml` | 00 |
| 2026-12-05 | The hook blocks `supabase link` to any non-allowed ref, and `supabase projects delete` always | Simpler than tracking a linked ref across commands; keeps `.temp/project-ref` safe for Sankar's Terminal | 00 |
| 2026-12-05 | The dev regression run (AC-8) moves to 00b | Hosted `service_role` lacks table grants; the fix needs a migration, which 00a forbids | 00 |
