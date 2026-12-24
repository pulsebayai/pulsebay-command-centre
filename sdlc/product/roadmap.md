# Roadmap: Pulsebay Command Centre
Updated: 2026-12-24 · Architecture lock: free (released by 00c, 2026-12-24) · Schema lock: 06a (action-list tables; claimed 2026-12-23 after 05a released it; released after 06a's first green dev check from `main`)

| # | Feature slug | One-line intent | Product metric | Depends on | Touches (entities / screens / shared code) | Arch change? | Batch | Release | Status |
|---|---|---|---|---|---|---|---|---|---|
| 01 | foundation | Two-step staff sign-in, roles, invites, Team, audit log | — | — | staff_users, invites, audit; layout, ui kit | yes | — | R1a | shipped |
| 02 | settings | Tariffs, locations, entities and billing, lead lists, follow-up rules, landlords | M1 | 01 | settings tables; Settings | no | — | R1a | shipped |
| 03 | leads | Leads, contact attempts, duplicates, close-or-extend, short-term enquiries | M1, M2 | 02 | leads, lead_activities, enquiries; Leads, Home | no | — | R1a | shipped |
| 00 | sdlc-foundations | 00a — checks on every pull request: verification commands, lint and unit tests, e2e for every must-not-break flow and smoke in the repo, PR CI with the full suite and evidence, one manual regression run on dev, release kit, role agents, REVIEW.md, production-gate hook | — | 01–03 | tests, CI, config, `web/package.json` | no | — | R1a | shipped |
| 00b | hosted-regression | Hosted `service_role` grants fix, first green dev regression run and dev smoke, nightly regression on dev at 02:00 IST with the three hosted checks (parity incl. grants, speed, hosted-only settings), failure emails to Sankar | — | 00 | migrations (service_role grants; RLS policy InitPlans), CI, `regression.yml`, e2e harness, `useLeads` (18 columns, parallel pages) | no | — | R1a | shipped (merged 2026-12-09; nightly proof in progress) |
| 00c | staging-and-release-path | Staging (Supabase free + Vercel Preview in the Pro account), header and CSP checks, prod-smoke target, carried from 00b review: a hosted-row gate so a missing or failed hosted row fails the nightly (N1), no duplicate names in "Failed tests" (N2), mask hosts, IPs and the ref suffix in `dev.error.txt` (N3), the `regression.yml` concurrency comment (N4), pin `actions/cache` by SHA (N7); local e2e on the Ubuntu workstation in one command (never touching `supabase/.temp`); Node-24 action bumps and every third-party action pinned by SHA. Sentry moved out (Sankar, 2026-12-11). Added while building: the Supabase port reservation in both workflows (N8) | — | 00b | CI, Vercel, `vercel.json`, app start-up | yes (architecture lock) | — | R1a | shipped (merged 2026-12-24, PR 19) |
| 04 | approvals-queue | One approvals queue for Sankar and Raja: price exceptions and close-or-extend extensions, each with a reason and audit | M1 | 00b | new approvals table; Home; lead page | no | — | R1a | shipped (merged 2026-12-11; dev proof green, run 48763545314) |
| 05a | proposals | Proposal builder from tariffs: versions, validity, availability note, below-tariff approval through 04, copy text and printable page, mark sent (lead moves to Proposal sent, follow-up plan starts), make changes; the whole proposals migration, outcome and discard functions included (their screens in 05b) | M3 | 04 | new proposal tables (schema lock); leads stage; lead page; approvals cards; Home "Coming" card | no | — | R1a | shipped (merged 2026-12-23; dev proof green, run 51269164799) |
| 05b | proposal-outcomes | Accepted and declined sheets, discard, Home "My requests" proposal rows, accepted strip; no migration | M3 | 05a | lead page, proposal page, Home | no | — | R1a | shipped (merged 2026-12-24, PR #24; dev proof green, run 51552413451) |
| 06a | action-list-scheduler | Action list on Home (Overdue, Today, This week): every R1a timed rule as action items (first contact, proposal days 2/5/10/20, close or extend, check-backs, proposal expiry), super admins' "Overdue by owner", in-app count, first-contact figure by location, `add_working_days` cap; no email, no pg_cron | M2, M3 | 05a (05b may run alongside; both touch Home, 05b merges first) | action-list tables (schema lock), settings; Home | no | — | R1a | in-progress (Stage 2) |
| 06b | scheduled-emails | SES outbox with templates and a send record, `.test` guard and non-prod allow-list, sender function, pg_cron and pg_net, daily digest at 09:00 IST, Monday summary to Sankar and Raja, nightly hosted checks; owner set-up per environment | M2, M3 | 06a | outbox (schema lock), settings, `regression.yml` | no (pg_cron, pg_net, SES already in the design) | — | R1a | planned |
| 06c | instant-emails | Approval requested and decided emails; "Send by email" for proposals (how it was sent recorded) | M3 | 06b | outbox, proposal page (small migration, schema lock) | no | — | R1a | planned |
| 07 | converted-leads-import | Import the Converted Leads sheet with a dry run and duplicate report; make the sheet read-only | M4 | 03 (00 for the checks) | leads; import screen; **`lead_overview` column freeze: an architect decision is needed before 07 adds any lead column (architecture.md known debt)** | no | — | R1a | planned |

Later: the rest of the super-admin Sales dashboard (PRD §11.2: open leads, proposals awaiting reply, won and lost, conversion, lost reasons, attempts per staff member; not in §14.2's R1a list; 06a builds only the first-contact figure, Sankar 2026-12-23) · error monitoring (Sentry or similar, prod included; decide before R1b; moved out of 00c on 2026-12-11) · R1b customers, onboarding and KYC (S3, portal, Hub link) · R1c subscriptions, agreements and activation · R1d invoices, landlords, Customer 360 and exit · Phase 2 (Zoho sync, PDFs, commission reports).

**Notes on scope**
- 00 was split on 2026-12-02 because the full foundations list was estimated at 3–4 weeks. 00b runs straight after 00a, alone, before 04.
- 00b was split on 2026-12-08 (also 3–4 weeks). 00b (grants, dev regression, nightly) comes before 04, which is the next feature to add a table. 00c is needed only at the R1a release gate; it touches no lead or approval tables, so it may run alongside 04–07.
- 05 was split on 2026-12-21 (Sankar): 05a (about 2.5 weeks, printable page included) carries the whole migration and alone meets R1a's approval rule and M3; 05b (about 3–4 days) adds no migration. Folder `sdlc/features/05b-proposal-outcomes/`, branch `feat/05b-proposal-outcomes`.
- 05 is the largest item. Proposal **emails** are deliberately left to 06's outbox so 05 fits in about 2 weeks. Until then, 05 offers copy text and a printable view.
- 04 comes before 05 because a below-tariff proposal must not go out without approval (R1a acceptance).
- 06 was split on 2026-12-23 (Sankar; about 5.5 weeks as one): 06a action list (about 2 weeks; folder `sdlc/features/06-action-list-scheduler/`, branch `feat/06-action-list-scheduler`), 06b scheduled emails (about 2 weeks), 06c instant emails (about 1.5 weeks).
- 07 touches leads data in bulk. It runs last in R1a so the import uses the final lead model.

## Releases
Every release passes the Release & regression policy (architecture.md). Records and evidence live in `sdlc/releases/`.
- **R1a — Foundation and leads:** 01, 02, 03, 00, 00b, 00c, 04, 05a, 05b, 06a, 06b, 06c, 07. Also needs the PRD 14.1 foundation gate (counsel and CA sign-offs, confirmed entity details, restore drill) and the production project · Status: in progress (01–03, 00, 00b, 00c, 04 and 05a shipped to dev).
- R1b — Customers, onboarding and KYC · Status: planned
- R1c — Subscriptions, agreements and activation · Status: planned
- R1d — Invoices, landlords, Customer 360 and exit · Status: planned

## Batches
(Filled in by the Parallel planning checkpoint after 00 ships.)
