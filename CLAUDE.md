# Pulsebay Command Centre — working rules for Claude
@sdlc/product/product.md
@sdlc/product/architecture.md
@sdlc/product/roadmap.md

Process: the AI-Native SDLC skill in `.claude/skills/ai-native-sdlc/`. The PRD v1.2 and technical design are in Claude Docs (see `docs/README.md`).

## Active feature
Determined by branch: a branch containing `<NN-slug>` (default `feat/<NN-slug>`) → `sdlc/features/<NN-slug>/`. At session start read its plan.md (checkboxes, the latest session log and the last handoff). On `main`: product-level work only.

## Verification commands (must all pass before a step is done)
- `cd web && npm run lint` → 0 errors
- `cd web && npm run typecheck` → 0 errors
- `cd web && npm test` → all pass
- `cd web && npm run test:hooks` → all pass (at least 300 tests)
- `cd web && npm run test:db` → ≥ 897 passed, ending with "every migration ran a second time without error" (Postgres 16. Runs locally in a throwaway Docker container: `docker run -d --rm --name pb-cctest -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:5433:5432 postgres:16`, then `PGHOST=127.0.0.1 PGPORT=5433 npm run test:db`; also in CI)
- `cd web && npm run test:e2e` → all pass (CI for now: the local Supabase stack doesn't start while `supabase/.temp` pins dev's versions; fixing that is 00c)
- `cd web && npm run build` → exits 0

## Role orchestration
- **All roles run on Opus 5.5** (`.claude/agents/`, added in 00).
- **Who writes what:**
  - Planner: intent, plan.
  - Architect: spec technical sections, architecture.md, locks.
  - Designer: UX flows and states.
  - Tester: tests first, fixtures.
  - Builder: code and migrations for approved steps only.
  - Verifier and reviewer: read-only.
- **The builder never edits test paths** (`tests/**`, `web/e2e/**`, `web/src/**/*.test.ts(x)`, `**/fixtures/**`), and the tester never edits source.
- **Retries:** at most 3 builder fix attempts per step, then log `Blocked - needs <role>`.
- **Handoff:** the plan.md session log.
- **Pace (Sankar, 2026-12-09):**
  - Group related steps: one tester, one builder and one verifier pass per group.
  - Verifiers check in-between steps with the full local loop. A full green GitHub PR run is needed only at checkpoints: before a dev dispatch, before the reviewer, and before merge.
  - Low-risk steps need no separate verifier red check; the tester's exact red messages are enough, and the green check confirms them. Security rules, RLS, grants, migrations, money and sign-in keep the separate red check and the reviewer's security review.
  - Push in batches at checkpoints to save Actions minutes.

## Rules
- Follow the AI-Native SDLC session start and end routines. Stop at the gates that need Sankar: functional (product) decisions, and anything on staging or prod. Technical, test and CI gates are pre-approved (Sankar, 2026-12-08): decide, log the reason in the session log, and carry on.
- Never edit, weaken or delete a test to make it pass; fix the code.
- **Merging (Sankar, 2026-12-24):** Claude may merge a pull request to `main` without asking when every check is green on its latest commit and its review is clean: the full diff reviewed against `REVIEW.md`, no Important finding open, no unresolved review comment. Merge only with `gh api -X PUT repos/pulsebayai/pulsebay-command-centre/pulls/<n>/merge -f merge_method=merge -f sha=<full latest commit>`, as a command on its own. The production-gate hook checks the state on GitHub first and blocks every other form. If it blocks, fix the cause or ask Sankar; never work around it.
- Never push to `main` directly, deploy, or run `supabase db push` against staging or prod without Sankar's explicit OK at that moment. Claude may dispatch dev regression runs and run `supabase db push --remote` against dev (after the feature's Stage 5 review, with the schema lock), announcing each dev push first. There's no branch protection on the free plan, so this rule and the production-gate hook are the protection.
- On a feature branch, don't edit roadmap.md, and edit architecture.md only if the feature holds the architecture lock. Only the feature holding the schema lock may add migrations.
- Every PR runs the full suite. Every release follows the Release & regression policy: staging gate, manual checklist, evidence in `sdlc/releases/`. Never run data-writing tests against prod.
- Existing code: follow existing conventions (see architecture.md). No changes outside the plan's scope. Characterization tests come before changing untested code.
- Migrations: additive, idempotent, one transaction. Never edit one that has run on a hosted project.
- **Talking to Sankar:** plain English. When giving Terminal commands, give the full sequence from `cd ~/projects/pulsebay-command-centre` (the Ubuntu workstation), including switching branches, with a short note on each line. Always add `--remote` to `supabase` database commands.
