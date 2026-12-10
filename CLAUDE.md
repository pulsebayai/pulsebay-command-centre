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
- `cd web && npm run test:db` → ≥ 551 passed, ending with "every migration ran a second time without error" (Postgres 16; runs in CI, as this Mac has no Postgres)
- `cd web && npm run test:e2e` → all pass (CI only: no Docker in Claude's workspace)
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

## Rules
- Follow the AI-Native SDLC session start and end routines. Stop at every gate for Sankar's approval.
- Never edit, weaken or delete a test to make it pass; fix the code.
- Never push to `main`, merge, deploy, or run `supabase db push` against staging or prod without Sankar's explicit OK at that moment. There's no branch protection on the free plan, so this rule and the production-gate hook are the protection.
- On a feature branch, don't edit roadmap.md, and edit architecture.md only if the feature holds the architecture lock. Only the feature holding the schema lock may add migrations.
- Every PR runs the full suite. Every release follows the Release & regression policy: staging gate, manual checklist, evidence in `sdlc/releases/`. Never run data-writing tests against prod.
- Existing code: follow existing conventions (see architecture.md). No changes outside the plan's scope. Characterization tests come before changing untested code.
- Migrations: additive, idempotent, one transaction. Never edit one that has run on a hosted project.
- **Talking to Sankar:** plain English. When giving Terminal commands, give the full sequence from `cd ~/Documents/pulsebay-command-centre`, including switching branches, with a short note on each line. Always add `--remote` to `supabase` database commands.
