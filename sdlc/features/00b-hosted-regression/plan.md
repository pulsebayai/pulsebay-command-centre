# Plan: Hosted regression on dev (00b)
Spec: ./spec.md · Status: stub (the planner fills this at Stage 3a)

## Session log

### 2026-12-08

#### architect · Stage 2 spec · 2026-12-08
- Read: `.claude/agents/sdlc-architect.md`; CLAUDE.md, product.md, architecture.md (on-disk, updated 2026-12-08), roadmap.md (schema lock 00b: service_role grants migration; architecture lock none); 00b intent.md (approved, Decisions 1–9); 00a spec.md (AC-7, AC-8, FR-5, FR-8–FR-12, Test strategy rows 7–9, Risks) and plan.md (S13, architect "AC-8 to 00b" options 1–4, reviewer N2/N3, Stage 5 nits decision); `supabase/migrations/*` (every grant/revoke, tables, functions), `seed.sql`, `config.toml`, `functions/admin/index.ts`; `tests/shim.sql`, `run.sh`, `reset.sh`, `db-junit.mjs`; `.github/workflows/{ci,regression}.yml`; `web/e2e/**` (config, guard, reset, users, fixtures.setup, run-scope teardown, service/rest/run-tag helpers, prices/leads/landlord specs, smoke); `scripts/regression-summary.mjs`; `web/src/staff/leads/data.ts`, `Home.tsx`, `LeadsPage.tsx`; `web/vite.config.ts`; `.claude/hooks/allowed-supabase-refs`; Supabase changelog 45329 (hosted default privileges).
- Produced: `sdlc/features/00b-hosted-regression/spec.md` (Status: draft): ACs 1–8, FR-1 to FR-9 (exact grants migration `20261208000007_service_role_grants.sql`, shim and `tests/grants.sql`, N2/N3/run-scope fixes, parity design with options A/B/C, hosted-only checks, speed data and timing, workflow, summary rows, owner steps), NFRs, data model, code affected, compatibility, interfaces, proposed architecture changes, risks, decisions D1–D6. This plan.md stub. Commit: see the `arch:` commit that adds both files.
- State: done
- Assumptions / open issues:
  - [Certain] The harness's grant needs, re-derived from `web/e2e/**`, match the 2026-12-05 list (15 table privileges, no sequences, `apply_invite_for_existing` already granted). The `admin` function needs no table grant.
  - [Certain] `useLeads` reads all of `lead_overview` unpaged. At 2,000 leads, PostgREST's max rows truncates it (D2). This conflicts with intent metric 6 together with "no app-code changes".
  - [Likely] Dev's hosted defaults are as documented (tables: only TRUNCATE/REFERENCES/TRIGGER(/MAINTAIN) for the API roles; sequences: UPDATE). FR-9 step 1 confirms them before the shim is written.
  - [Likely] Supavisor accepts a custom `parity_reader.<ref>` login from GitHub runners (D1 = B); fallback A.
  - [Likely] The local CLI stack applies migrations as `postgres` and deparses like dev (same major, 17).
  - [Uncertain] Every dev migration is recorded in `supabase_migrations.schema_migrations` (FR-9 step 1).
  - Conflicts with the intent: D2 (above); metric 4's "planted differences" are planted on the reference side (D5); metric 5's "five settings" are six rows (email code and TOTP split); D1 = A would need the schema-lock text widened; the FR-1 migration also revokes (never grants) sequence and default privileges for `anon`/`authenticated` (D4).
- Next: designer not needed (no user-facing change) · tester: "Test strategy" in spec.md from AC-1…AC-8 · planner: check the ACs against intent · orchestrator: merge and list conflicts, then the Stage 2 gate with Sankar's decisions D1–D6.

#### tester · Stage 2 test strategy · 2026-12-08
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md, product.md, architecture.md, roadmap.md; 00b intent.md (approved) and spec.md (architect draft, 7800b8b, D1–D6); 00a spec.md Test strategy; `tests/{shim.sql,run.sh,reset.sh,db-junit.mjs,foundation.sql}`, `tests/hooks/repo-config.test.mjs`, `tests/tools/{db-junit,regression-summary}.test.mjs`; `web/e2e/{playwright.config.ts,fixtures.setup.ts,fixtures/*,helpers/run-tag.ts}`; `.github/workflows/regression.yml`; `supabase/migrations/*` (service_role and `norm_company` uses), `supabase/config.toml` (no `max_rows`, so 1,000 locally); `web/src/staff/leads/data.ts` (`useLeads`, also used by Home).
- Produced: spec.md "## Test strategy" only (AC → test map; per-AC detail; open questions 1–9; alternatives for D1–D6; test-first order; hygiene; where tests run). No test files yet. Commit: this `test:` commit.
- State: done
- Assumptions / open issues:
  - [Certain] `tests/grants.sql` check 0 (`select` on `staff_users` as service_role) reproduces dev's `permission denied for table staff_users` once the shim mimics the hosted defaults; refusal checks must match `permission denied for table`, because the version-guard and append-only triggers would otherwise make them pass vacuously.
  - [Certain] Raising `MIN_CHECKS` changes an existing test's constant and captures in `tests/tools/db-junit.test.mjs`: proposal for Sankar (open question 1).
  - [Certain] The shim can't be written until Sankar pastes the FR-9 step 1 output (open question 2).
  - [Likely] With D2 (a), `useLeads` returns 1,000 of 2,014 rows today against a 1,000-row cap; the unit repro shows `expected 1000 to be 2014`.
  - [Uncertain] The SMTP row's red proof only shows that a non-200 fails; Sankar's arrival confirmation is the real evidence (open question 7).
  - D2 = b would conflict with AC-2 ("`hosted` passes").
- Next: planner (check ACs; take the test-first order into "Tests first:" lines) · architect: open questions 3, 4, 5, 9 · orchestrator: open questions 1, 2, 6, 8 with D1–D6 at the Stage 2 gate.

#### architect · Stage 2 gate amendments · 2026-12-08
- Read: `.claude/agents/sdlc-architect.md`; spec.md (draft 7800b8b + tester 7cc2b36, incl. "Open questions from the tester"); this session log; `supabase/migrations/*` (indexes, function revokes, `leads` columns); `web/src/staff/leads/data.ts`; `tests/shim.sql`; FR-9 step 1 output from dev (Sankar, 2026-12-08, held by the orchestrator in the session scratchpad as `dev-fr9-step1.md`).
- Produced: spec.md Status approved; new "Decisions (Sankar, 2026-12-08)" list (D1 = B with option A and `20261208000008` rejected, D2 = a, D3 = landlord at HQ, D4 = as FR-1, D5 = a, D6 = a, MIN_CHECKS approval, size guardrails, dev facts, schema lock); AC-2 reworded to the five projects; AC-4 fallback and an "AC-4/5/6 together" full-nightly AC; AC-6 paging bullet; FR-2 exact shim lines from dev (MAINTAIN only on Postgres 17+; withdrawn sequence/function default grants; PUBLIC EXECUTE default revoked); FR-4 D1 decided, cleaner index-only P1 plants with exact expected rows, `platform-default` lines (informational, never fail); FR-6 completeness before the ready wait and load-order detail; FR-9 step 1 done, no `migration repair`; new FR-10 (`useLeads` offset paging, `id` tie-break); data model, code affected, API, proposed architecture changes and risks aligned; tester questions 1–9 marked settled or acknowledged. Commit: this `arch:` commit.
- State: done
- Assumptions / open issues:
  - [Certain] Indexes carry no privileges, so the P1 plants each show in exactly one parity row.
  - [Certain] With the shim copying dev, pre-FR-1 CI checks 2 (sequences), 3 (functions) and 4 (anon/authenticated) pass already; only checks 0, 1, 5 and 6a are red before FR-1.
  - [Likely] supabase-js `.range()` sends `offset`/`limit`, which the tester's fake supports; the fake must honour a two-key `order`.
  - [Uncertain] The local CLI stack's own default ACLs match dev's for functions (PUBLIC EXECUTE); a mismatch shows in row 3 on the first dispatch → `Blocked - needs architect`.
  - CI `db` stays Postgres 16 in 00b; moving it to 17 is proposed as known debt.
- Next: tester — update the Test strategy body (AC-1 expected-red list, P1 expected rows, platform-default comparator cases, FR-10 paging fake, speed detail example), then write tests first · planner — plan.md steps from the approved spec.

#### tester · Stage 2 test strategy update · 2026-12-08
- Read: `.claude/agents/sdlc-tester.md`; CLAUDE.md, product.md, architecture.md, roadmap.md; spec.md (approved, bcacd26: Decisions, FR-2 shim lines, FR-4 proof and `platform-default`, FR-6, FR-10, AC-2, AC-4, "AC-4/5/6 together", settled tester questions); `dev-fr9-step1.md`; this session log (architect · Stage 2 gate amendments); `supabase/migrations/*` (grants and revokes, `business_events_type_idx`); `tests/run.sh`.
- Produced: spec.md "## Test strategy" only: header matches D1–D6; AC-1 expected red is exactly checks 0, 1, 5, 6a (CI stops at 0; `MAINTAIN` named only on Postgres 17+), with 2, 3, 4, 6b green before FR-1 and a negative control each; `MIN_CHECKS` re-capture marked approved; AC-2 judged on the five projects; new "AC-4/5/6 together" map row; P1 index-only plants with exact rows (1 / 2 index lines / `audit_events` line), `norm_company` drop withdrawn, day-7 fallback; comparator cases for `platform-default` (informational suffix, never failing) and the PUBLIC default line; fake PostgREST with the two-key order, tie shuffling, the exactly-2,000 empty-page case, sequential/no-count/de-dup/error cases; speed detail `(1,790 / 2,100 / 1,840)` in load order; "If Sankar decides otherwise" removed; open questions marked settled; test-first order rewritten (7 steps). No test files yet. Commit: this `test:` commit.
- State: done
- Assumptions / open issues:
  - [Certain] Migration 1 revokes `anon`/`authenticated` on all tables and grants `service_role` EXECUTE on the two invite functions, so with the FR-2 shim checks 2, 3 and 4 pass before FR-1; they are characterization checks proven by negative controls.
  - [Certain] `run.sh` uses `ON_ERROR_STOP=1`, so the PR `db` job shows only check 0; checks 1, 5 and 6a are listed from a never-merged CI run of a copy with it off (the workspace has no Postgres).
  - [Likely] supabase-js `.range()` sends `offset`/`limit` as FR-10 states; the fake also accepts `Range` in case it does not.
  - [Uncertain] The `platform-default` detail format `0 differences in <n> lines; platform defaults: <k> differences (informational)` is the tester's choice of join; FR-4 fixes only the suffix text. Architect to object if a different join is wanted.
- Next: planner — plan.md steps with "Tests first:" lines from the test-first order · then tester — step 1 tests red (shim, `grants.sql`, `run.sh`), verifier confirms red for the expected reason.
