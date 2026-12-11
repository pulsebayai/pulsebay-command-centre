# Plan: Staging and the release path (00c)
Spec: ./spec.md (not written yet) · Intent: ./intent.md · Status: stub (Stage 1; the plan is written at Stage 3a)

This file holds only the session log until Stage 3a.

## Session log

#### planner · Stage 1 intent draft · 2026-12-11
- Read:
  - CLAUDE.md, product.md, architecture.md and roadmap.md (all on `origin/main` 9bd7a69), plus `docs/04-closeout`'s roadmap header (schema lock to be released);
  - `.claude/skills/ai-native-sdlc/SKILL.md` (Stage 1);
  - from 00b: intent.md (decisions 5–7, out of scope), spec.md (FR-9 owner steps, the remote-target notes) and plan.md (reviewer Nits N1–N7, the decision on which Nits were deferred, the `@v4` flag);
  - from 04: plan.md (the local e2e method, the dev push sequence) and the Stage 1 commit b2f0e6f (format);
  - `.github/workflows/regression.yml` and `ci.yml` (the `uses:` pins);
  - `web/vercel.json`, `docs/README.md` and `sdlc/releases/README.md`;
  - from `web/e2e/`: `helpers/env.ts`, `playwright.config.ts`, `fixtures/guard.ts` and `smoke/smoke.spec.ts`;
  - `.claude/hooks/production-gate.mjs` (rule list) and `allowed-supabase-refs`;
  - `supabase/seed.sql` and `supabase/functions/admin/index.ts` (env);
  - `.gitignore`.
- Produced:
  - `sdlc/features/00c-staging-and-release-path/intent.md` (draft);
  - this stub;
  - branch `feat/00c-staging-and-release-path`, from `origin/main` 9bd7a69 (upstream unset, not pushed).
- State: done (waiting at the intent gate)
- Assumptions / open issues:
  - [Certain] 00c needs no schema lock: there is no migration, and `parity_reader` is created by hand as on dev.
  - [Certain] The production-gate hook doesn't block `gh workflow run`. So whether Claude may dispatch staging runs is a rule-and-permission question (question 4), not a hook question.
  - [Certain] Local e2e already works through the scratch-worktree method. What's left is a script plus the CLAUDE.md and architecture.md wording.
  - [Certain] `git worktree add` of `main` needs `--detach` while `main` is checked out in the main folder; the owner step uses it.
  - [Likely] The free Supabase account allows two active free projects. Sankar checks this in question 1.
  - [Likely] Vercel posts deployment statuses to GitHub, so CI can find the Preview URL with `GITHUB_TOKEN` alone.
  - [Likely] Chromium logs report-only CSP violations as console errors, so smoke and e2e can use them as the CSP signal without Sentry.
  - [Uncertain] The dev project's region, which staging should match.
  - [Uncertain] The exact Vercel setting that stops Production deployments from `main` while `main` still builds Previews. This is for the architect.
  - [Uncertain] What the PRD and the technical design (Claude Docs, not read) say about staging, Sentry or the CSP.
  - Proposed for the orchestrator on `main` (with Sankar's OK):
    - claim the architecture lock for 00c (free today);
    - mark 00c `in-progress`;
    - add the Node-24 action bumps to 00c's roadmap row;
    - if question 6 is (a), move Sentry out of the 00c row into a later "error monitoring (incl. prod)" item before R1b.
- Next: Sankar — answer or confirm questions 1–8 in intent.md at the intent gate. Then the orchestrator applies the roadmap proposals on `main` and dispatches Stage 2 (architect for the technical sections; the designer only if Sentry or the CSP needs user-facing copy, which is not expected).
