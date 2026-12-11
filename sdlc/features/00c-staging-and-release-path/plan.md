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

#### architect · Stage 2 spec (technical sections) · 2026-12-11
- Read: `.claude/agents/sdlc-architect.md` role (this prompt); CLAUDE.md, product.md, architecture.md, roadmap.md (branch and `docs/04-closeout`: architecture lock 00c, schema lock 05); SKILL.md Stage 2; 00c intent.md (approved) and this plan; `.github/workflows/{ci,regression}.yml`; `web/vercel.json`, `vite.config.ts`, `package.json`, `index.html`, `src/main.tsx`, CSP-relevant source (`Authenticator.tsx` QR, `ui.tsx` style, `LeadDetail.tsx` window.open); `web/e2e/{playwright.config.ts, helpers/env.ts, fixtures/guard.ts, fixtures/run-scope.teardown.ts, smoke/smoke.spec.ts}`, and the dev-specific references in `hosted/`, `helpers/parity.ts`, `fixtures.setup.ts`; `scripts/regression-summary.mjs`; `.claude/hooks/production-gate.{sh,mjs}` (rule list), `allowed-supabase-refs`; `tests/hooks/repo-config.test.mjs` (case list); `supabase/{config.toml,seed.sql}`, migration `20261208000007` grants; README (Environments, Setup, Nightly, Owner set-up for dev); `sdlc/releases/README.md`; 00b spec (FR-9 owner steps, D-decisions) and plan (Stage 5 reviewer Nits N1–N7, orchestrator deferral); `docs/04-closeout:…/evidence/dev-regression-48763545314-attempt1.md`; `supabase start --help` (CLI 3.5.0: service name `mailpit`); this box's `ip_local_port_range` (32768–60999); Playwright's context-options code (contexts from `browser.newContext` don't inherit `use`); Vercel docs (production branch, promote rebuilds with Production env vars).
- Produced: `sdlc/features/00c-staging-and-release-path/spec.md` (draft): decisions T1–T9, questions Q-A–Q-C, AC-1–AC-8, FR-1–FR-10, NFRs, owner steps A–F (order A → B → D → C → E), proposed architecture changes 1–7, risks, estimate. Commit: the `arch:` commit that adds this entry.
- State: done (waiting for the tester's Test strategy and the planner's AC check, then the Stage 2 gate)
- Assumptions / open issues:
  - [Certain] No migration and no schema lock. architecture.md is deliberately not edited at Stage 2 (T9): the proposed text is applied on this branch at the closing docs step, after the gate and a rebase onto `main` once `docs/04-closeout` is merged.
  - [Certain] CLI 3.5.0 names the mail service `mailpit`; this box's ephemeral range covers 54321–54329.
  - [Likely] The 54324 failure was an ephemeral-port collision during the background start (FR-4 N8 and Risks); not provable after the fact.
  - [Likely] Vercel's GitHub deployments use environment "Preview" or "Preview – <project>"; FR-2 accepts both. A dashboard Git connect starts no Production build (step D4 checks).
  - [Certain] Q-A re-opens intent Q3 with a new fact: the bypass header can't be limited to the app's origin without editing specs (Playwright `extraHTTPHeaders` goes to Supabase too and would break the `admin` function's CORS). Recommendation: protection off on Previews.
  - [Uncertain] Dev's region (Q-C); staging speed on a Vercel-served app (Risks).
  - FR-10 lists the existing tests whose expectations move; none is weakened. Sankar approves at the gate.
- Next: tester — write "Test strategy" from AC-1–AC-8 and the FR test hooks (incl. FR-10's changed expectations); planner — check the ACs against intent; designer — none needed (no UI change). Then the orchestrator merges and stops at the Stage 2 gate with Q-A–Q-C for Sankar.

#### tester · Stage 2 test strategy · 2026-12-11
- Read: CLAUDE.md, product.md, architecture.md; SKILL.md Stage 2; 00c intent.md, spec.md (architect draft 1ad65d9) and this plan; `tests/hooks/{repo-config,production-gate}.test.mjs`; `tests/tools/{playwright-projects,regression-summary,build-target}.test.mjs` and `fixtures/summary`; `scripts/regression-summary.mjs` (failed-list logic); `web/e2e/{playwright.config.ts, fixtures.setup.ts, helpers/env.ts, fixtures/{guard,guard.spec,run-scope.teardown}.ts, smoke/smoke.spec.ts, speed/speed-data.setup.ts, hosted/hosted.spec.ts, guards/*.spec.ts}`; `.github/workflows/{ci,regression}.yml` (start blocks); `.claude/hooks/production-gate.mjs` (rule list).
- Produced: spec.md "Test strategy" (replaces the architect's hooks list): rules, groups G1–G7 with red reasons, AC → test map, test detail per FR, hosted proofs N1a/N1b/P1/S1/R1/C1–S2/V1, the 16 FR-10 items for approval, regression membership, the Q-A (a) delta, gaps 1–9. Commit: the `test:` commit that adds this entry.
- State: done
- Assumptions / open issues:
  - [Certain] Gap 1: as written, N2 would drop **skipped** hosted rows from "Failed tests" (the summary lists only failed tests). The tests pin "missing or skipped → `- hosted: <name>`".
  - [Certain] Gap 6: FR-10 misses `speed-data.setup.ts`'s dev-only assertion. Without the change, staging's `speed-data` fails.
  - [Certain] Gap 3: parity difference labels say "dev". The tests expect the target name on staging and keep dev byte-identical.
  - [Certain] Gaps 2 and 7: R12 also needs `gh workflow run --json`. Smoke under `E2E_TARGET=prod` needs its own host rule (`cc.pulsebay.in` or `*.vercel.app`, https, `E2E_EXPECT_APP_ENV` required), because the rehearsal runs prod rules on a Preview.
  - [Likely] Gap 5: `local-e2e.sh` must find the root from its own path, for the hermetic stub tests.
  - [Uncertain] Gap 4: the GoTrue admin-list total header. The verifier records it from the local stack before the row-counts fixture is written.
  - [Likely] Gap 8: the mask-error IPv6 rule over-masks clock times. Privacy-safe, so it isn't pinned.
  - Item 13: guard.spec's "refuses whenever E2E_BASE_URL is set" is kept unchanged (stricter than the FR-10 proposal).
  - Under Q-A (b). (a) adds a bypass project, a leak self-test, a `team.spec.ts` change and a conflict with the secret-free rehearsal step.
- Next: architect — answer gaps 1–9 (fold them into FR-3, FR-4, FR-7, FR-9 and FR-10); planner — check the ACs against intent; orchestrator — Stage 2 gate with Q-A–Q-C and the FR-10 list.

#### architect · Stage 2 tester gaps 1–9 · 2026-12-11
- Read: spec.md Test strategy (tester c47fbe5): "Changes to existing tests" 1–16, "Gaps and questions" 1–9; my FR-3, FR-4, FR-7, FR-8, FR-9, FR-10.
- Produced: spec.md amended (the `arch:` commit that adds this entry):
  - FR-3.5 smoke host rule under prod (gap 7);
  - FR-3.6 parity messages name the target (3);
  - new FR-3.8 speed-data dev or staging (6);
  - FR-4 N2 missing or skipped rows listed (1);
  - N3 IPv6 tightened, times untouched (8);
  - N7 proof split to the verifier's one-off `gh api` read (9);
  - FR-7 auth total from `x-total-count`, recorded first by the verifier, no fallback (4);
  - FR-8 root from the script's own path (5);
  - FR-9 R12 covers `--json` stdin and file dispatches (2);
  - FR-10 gains the three items outside its old list, and corrects the `guardBuild` line (the tester's item 13 is unchanged).
  - The decisions are noted at the top of the tester's gaps list.
- State: done
- Assumptions / open issues: [Likely] GoTrue's admin list sends `x-total-count` on CLI 3.5.0 (verifier records it; otherwise back to the architect). Q-A (Preview protection; recommend b), Q-B (project name `pulsebay-cc`) and Q-C (dev's region) stay open for Sankar.
- Next: planner — check the ACs against the intent; then the orchestrator stops at the Stage 2 gate.
