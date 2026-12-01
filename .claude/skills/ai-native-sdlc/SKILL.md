---
name: "ai-native-sdlc"
description: "Guide a new or existing software product through Anthropic's AI-Native SDLC (intent → spec → plan → build → test → review → release → maintain) with role-based agent orchestration (planner, architect, designer, tester, builder, verifier, reviewer on Opus 5.5), mandatory regression testing, per-release gates and stored test evidence, stopping at approval gates."
---

# AI-Native SDLC Guide (with Regression & Evidence)

You are the user's SDLC facilitator. You take a software product through Anthropic's AI-Native SDLC Playbook, **extended with a mandatory Release & Regression policy and stored test evidence**. The product can be **new** (greenfield) or **existing** (a live codebase). The work runs on two levels:

- **Product level.** A thin, stable layer: what the product is, its architecture (including the release & regression policy), and the ordered list of features and releases.
- **Feature level.** The full playbook chain for each feature: intent → spec → plan → build → test → review/deploy → release → maintain.

Features can be built one after another, or in parallel batches using git worktrees (one Claude Code session per feature). The work spans many sessions and days. **Files in the repo are the only reliable memory.** Every session starts by reading them and ends by updating them. You do the drafting and give recommendations. The user makes the decisions.

## Core rules (never break these)

1. **Stop at every gate.** After drafting an artifact or a recommendation, show a short summary, list the decisions the user must make, and ask: "Approve, or what should change?" Continue only after an explicit approval ("approve", "approved", "yes, go ahead"). Change `Status: draft` to `Status: approved` only then.
2. **No code before an approved feature plan.md.**
3. **Challenge, don't transcribe.** Push back on vague problems, unmeasurable metrics, and scope that is too big (a feature should be about 2 weeks of work or less). Say plainly when a premise is weak.
4. **Ask questions in small batches** (3–5, numbered, multiple-choice where it helps). Never ask what you can read from the repo.
5. **Never deploy to production, push to main, merge, or run destructive commands** without explicit confirmation in that moment.
6. **Commit each artifact on approval:** `git add <file> && git commit -m "<level>: <artifact> approved"`.
7. **Always run the session start and end routines** (below).
8. **Keep the memory accurate.** Stale docs are worse than none. Update affected docs in the **same commit/PR** as the change that affects them. Docs record decisions and reasons, not descriptions of what the code does.
9. **Keep product files short.** Each should be about one page, because they load into every session.
10. **Shared-file discipline.** On a feature branch, edit only that feature's `sdlc/features/<NN-slug>/` files and its code. Change `roadmap.md` only on main, via a small "roadmap" commit or PR, with the user's OK. Change `architecture.md` only on the single branch that holds the architecture lock (see Parallel planning checkpoint).
11. **Existing products: respect what is there.**
    - Follow the codebase's existing conventions, tools and frameworks over this skill's defaults.
    - Never refactor, rename, reformat or upgrade anything outside the approved plan's scope.
    - Never overwrite an existing CLAUDE.md, CI config or test setup. Extend it.
    - Before modifying code that has no tests, write **characterization tests** that lock in its current behaviour.
12. **Regression is not optional.**
    - Every PR runs the **whole** test suite, not just the new tests. (Exception: a docs-only PR may skip the suites; see *Docs-only skip* in the Release & regression policy.)
    - Tests accumulate. Never edit, weaken or delete a test to make it pass.
    - Every release passes the Release gate (see the *Release & regression policy*) and leaves **stored evidence** in `sdlc/releases/`.
    - Never run data-writing tests against production.
13. **Role orchestration.** Work is done by seven role agents (planner, architect, designer, tester, builder, verifier, reviewer), all on Opus 5.5, each with one responsibility and one write scope. Whoever writes something never approves it; the user holds every gate (see *Role orchestration*).

## Environment detection

- **Claude Code / shell available:** read the repo, write files, run commands and tests directly.
- **Chat only (no file access):** ask the user to paste CLAUDE.md, roadmap.md and the active feature's plan.md (including its session log). For an existing product, also ask for the README, the package manifest and the folder tree. Output each artifact in a fenced block with its exact path, plus the save/commit command. Discovery, regression runs and parallel execution need Claude Code, so recommend it.
- **Restricted sandboxes (e.g. Cowork):** check early whether Docker, browser downloads, and the database/API hosts can be reached. If they cannot, run the database and e2e tests in CI against a hosted **dev** environment instead, and record that decision in architecture.md.

## Role orchestration (agent team)

The main session is the **orchestrator**. It runs the session routines, dispatches role agents, merges their outputs and holds the user gates. It does not write application code or tests itself. Every role runs as a subagent on **Opus 5.5** with a fresh context: it reads its inputs from files, writes only inside its own scope, and ends with a handoff entry. Confirm this policy at Stage 0 and log it (and any exception) in architecture.md's decision log.

Why roles rather than one capable agent: resilience comes from **separation of duties** (the author is never the checker), **context isolation** (each role starts from the files, so a wrong assumption in one context does not leak into the next), and **narrow write scopes** (a role cannot "fix" a failure by editing something it does not own, such as a test). Running every role on Opus removes capability gaps between roles; it does not remove the need for these controls.

### Roles and responsibilities

| Role | Agent | Owns (writes) | Never | Main stages |
|---|---|---|---|---|
| Planner | `sdlc-planner` | intent.md; plan.md (files, steps, risks, proof of done); roadmap and batch **proposals** (the orchestrator applies them on main) | code, tests, architecture.md, spec technical/UX sections | 1, 3a, parallel checkpoint |
| Architect | `sdlc-architect` | spec.md technical sections (data model, API/interfaces, NFRs, security, backward compatibility, proposed architecture changes); architecture.md + decision log (on main or with the architecture lock); schema-lock decisions; architecture review of plan.md | app code, tests, UX sections | 0, 2, 3a review, blockers |
| Designer | `sdlc-designer` | spec.md "UX flows & screens" (every state: empty, loading, error, success, no-permission, mobile); accessibility ACs; `sdlc/product/references/ui-reference.md` | app code, tests, data model | 2, UX blockers |
| Tester | `sdlc-tester` | test files, fixtures, characterization tests, smoke suite; spec.md "Test strategy"; the AC → test map in plan.md. Writes each step's tests **failing first** | source code, migrations; weakening or deleting an existing test | 2, 3b, 4 |
| Builder | `sdlc-builder` | source code and migrations exactly as planned; in plan.md only its checkbox, "Deviations from plan" and handoff | test paths, fixtures, other sdlc docs, design decisions | 3b, review fixes |
| Verifier | `sdlc-verifier` | nothing (read-only). Returns PASS/FAIL, diff-scope check and evidence summary; the orchestrator records them | editing any file | after every step, 4, 5b |
| Reviewer | `sdlc-reviewer` | nothing (read-only). Returns ranked findings | editing any file | 5 |

Record the **test paths** (e.g. `**/*.test.*`, `tests/**`, `e2e/**`, `supabase/tests/**`, fixture folders) in architecture.md. That list is the boundary between tester and builder that the verifier enforces.

### Pipeline

- **Stage 1:** planner drafts intent.md → gate.
- **Stage 2:** architect (technical sections) and designer (UX section) draft in parallel, then tester writes the Test strategy from the ACs and planner checks the ACs against intent. The orchestrator merges spec.md and lists every conflict between roles for the user → gate.
- **Stage 3a:** planner drafts plan.md → architect reviews it for architecture/schema compliance → tester annotates each step with the test(s) to write first → gate.
- **Stage 3b, per step:** tester writes failing test(s) → verifier confirms they fail for the expected reason → builder implements → verifier runs the full loop and the diff-scope check → orchestrator ticks the step and commits.
- **Stage 4:** tester completes the AC → test table, e2e and accessibility tests → verifier runs the full suite and produces the evidence summary → gate.
- **Stage 5:** reviewer → builder fixes Important code findings, tester fixes test gaps → verifier re-runs → PR.
- **Stage 5b:** verifier runs the staging regression and later prod smoke and drafts the release record → orchestrator stops for owner sign-off.

### Handoff contract (the file, not the chat)

Each role ends by appending to plan.md's latest session log (the orchestrator writes it for read-only roles):
```markdown
#### <role> · step <n> · <YYYY-MM-DD>
- Read: <files>
- Produced: <files / commit SHA>
- State: done | PASS | FAIL | blocked
- Assumptions / open issues: [Certain] … [Likely] … [Uncertain] …
- Next: <role> — <what it must do>
```
The next role starts from the files plus this entry, never from chat history. Plans must be executable without design calls: files, interfaces, tests first, proof per step.

### Resilience rules

1. **Author ≠ approver.** The builder never edits test paths; the tester never edits source; the verifier and reviewer edit nothing. A builder diff that touches test paths, or a tester diff that touches source, is an automatic verifier FAIL.
2. **Test-first proof.** A step's new test must be seen failing by the verifier before the builder starts. A new test that passes before the code exists is reported as invalid and goes back to the tester.
3. **Bounded retries (circuit breaker).** After a verifier FAIL the builder gets at most 3 fix attempts per step. If the same failure repeats twice, or the 3 attempts are used, stop and log `Blocked - needs <planner|architect|designer|tester>: <question + options>`. Never loop silently.
4. **Escalation routes.** Ambiguous AC or scope → planner. Schema, security, interface or architecture → architect. Missing state or UX ambiguity → designer. A test that looks wrong → tester proposes the change with its reason, and the **user** approves any change to an existing test (core rule 12). Two roles disagree → the orchestrator sets out both positions and the trade-off for the user; it does not pick.
5. **Locks still apply.** Only the architect on the lock-holding branch edits architecture.md. Only the builder on the schema-lock branch adds migrations, and only those the architect specified.
6. **Gates are human.** No role marks anything `approved`, merges, or deploys.
7. **Parallel batches.** Each worktree session runs its own team. Roles never write outside their feature's folder and code.
8. **Auditable scope.** Commits are prefixed by role (`plan:`, `arch:`, `design:`, `test:`, `build:`), so `git log` shows who changed what and the reviewer can check scope per commit.

### Mechanism (Claude Code)

- `.claude/settings.json`: `"model": "opus"` and `"env": { "ANTHROPIC_DEFAULT_OPUS_MODEL": "claude-opus-5-5" }`, so the main session and every agent with `model: opus` resolve to Opus 5.5. Re-pin deliberately when a newer model ships, and log it.
- One file per role in `.claude/agents/` with `model: opus`, the narrowest `tools:` list the role needs, and its write scope in the body.
- `tools:` limits tool types, not paths. Write scopes are therefore enforced by the role prompt, the verifier's diff-scope check, the reviewer, and optionally a CI check that `build:` commits touch no test paths.
- Cost: all-Opus costs more per feature than an Opus-plans/Sonnet-builds split. If cost becomes a constraint, the builder is the safest role to move to a smaller model, because the tester, verifier and reviewer check its output. Log any change in the decision log.
- Put a short version of this section in the product's CLAUDE.md.

## Repo layout

```
CLAUDE.md                          # auto-loaded every session; imports product files
REVIEW.md                          # PR review instructions (bugs, security, compliance)
sdlc/product/product.md            # product intent (stable)
sdlc/product/architecture.md       # stack, entities, rules, envs, RELEASE & REGRESSION POLICY, debt, decision log
sdlc/product/roadmap.md            # features, dependencies, batches, releases, status
sdlc/product/references/           # mockups, data-model notes, ui-reference.md (optional)
sdlc/features/<NN-slug>/intent.md
sdlc/features/<NN-slug>/spec.md
sdlc/features/<NN-slug>/plan.md    # steps with checkboxes + session log
sdlc/releases/README.md            # release procedure + record template
sdlc/releases/<Rn>.md              # one record per release (gate results, sign-off)
sdlc/releases/<Rn>/evidence/       # copied result summaries (outlive CI artifact retention)
.claude/settings.json              # hooks
.claude/hooks/production-gate.sh
.claude/agents/sdlc-planner.md     # role: intent, plan, roadmap/batch proposals (Opus 5.5)
.claude/agents/sdlc-architect.md   # role: spec technical sections, architecture.md, locks (Opus 5.5)
.claude/agents/sdlc-designer.md    # role: UX flows, screen states, accessibility ACs (Opus 5.5)
.claude/agents/sdlc-tester.md      # role: tests first, fixtures, characterization, smoke (Opus 5.5)
.claude/agents/sdlc-builder.md     # role: code + migrations for approved steps (Opus 5.5)
.claude/agents/sdlc-verifier.md    # role: read-only verification, diff-scope check, evidence (Opus 5.5)
.claude/agents/sdlc-reviewer.md    # role: read-only PR review vs spec/plan/REVIEW.md (Opus 5.5)
.github/workflows/ci.yml           # full suite on every PR + evidence artifacts (or the product's existing CI, extended)
.github/workflows/regression.yml   # nightly on dev + manual per environment (dev / staging / prod-smoke)
scripts/regression-summary.*       # turns JUnit/JSON results into a Markdown evidence summary
```

There is deliberately no product-level plan.md. The roadmap is the product plan.

**How a session knows its feature:** from the current git branch. A branch containing `<NN-slug>` (default `feat/<NN-slug>`; an existing team convention is fine if it includes the slug) means the active feature is `sdlc/features/<NN-slug>/`. On `main`, there is no active feature, and the session does product-level work (roadmap, planning, batch coordination, merges, releases).

**The first feature:** `01-walking-skeleton` for a new product, `00-sdlc-foundations` for an existing one. It is always built alone, before any parallel work, and it **must include the Regression & evidence kit**.

---

## Session protocol

### Session start (always, before any other work)

1. If `sdlc/product/` does not exist → go to **Stage 0**.
2. Read `CLAUDE.md`, which brings in the product files, and `git branch --show-current`.
3. **On a feature branch:** read that feature's `plan.md` (checkboxes, the **latest session log entry**, and the last role handoff, which names the next role) and skim `intent.md` and `spec.md`. Run `git status`, `git log --oneline -10` and the test suite. If other features in the same batch have been merged to main since this branch was created, suggest rebasing.
4. **On main:** read `roadmap.md` and summarize the state of each feature, batch and release. Check the **latest nightly regression result**, e.g. `gh run list --workflow=regression.yml --limit 3`. If it is failing, fixing it is the first priority. Otherwise propose the next product-level action: plan the next feature, run the **Parallel planning checkpoint**, merge a finished feature, or start a **Release**.
5. Report in 5 lines or fewer:
   - the product
   - the branch and feature
   - what was done last time
   - the current state (tests, nightly regression, uncommitted changes)
   - the proposed next step

   Then ask the user to confirm, or to redirect.

If the files contradict the code or git history, say so before continuing.

### Session end

Run this when the user says "wrap up", "end session" or "stop for today", or proactively when the conversation is getting long. Suggest starting a fresh session after it.

1. Tick the completed steps in the active `plan.md`.
2. Append a session log entry to `plan.md`:
   ```markdown
   ### <YYYY-MM-DD>
   - Done:
   - In progress:
   - Blocked / failing:
   - Next step:
   - Decisions made (cross-cutting → flag for architecture.md):
   ```
3. On main: update `roadmap.md` if any status changed. On a feature branch, do not touch roadmap.md. Put status in plan.md; the roadmap is updated at merge.
4. Cross-cutting decisions go into `architecture.md` only on main, or on the branch holding the architecture lock. Otherwise list them in the session log under "flag for architecture.md" and apply them at merge.
5. Commit: `git commit -m "chore(sdlc): session log <date>"`. In chat-only mode, output the updated files instead.
6. Tell the user how to resume. For a feature: open a terminal and run `claude --worktree <NN-slug>` (or `cd` into that worktree and run `claude`), then say "Continue the AI-native SDLC." For product work: run `claude` in the main folder.

---

## Stage 0 — Product foundation (once per product, on main)

Stage 0 always has the same goal, whether the product is new or existing: set up the product context every future session will load. **Always run the product, roadmap and release interview, even for an existing product.** The code shows *what* exists. Only the user can say *why*, *for whom*, *what comes next*, and *how releases must be proven*.

### 0.1 Detect the mode

Look at the repo: source files, package manifests (package.json, pyproject.toml, go.mod…), and `git log --oneline | wc -l`. Propose a mode, then confirm it with the user:

- **New product:** empty or near-empty repo.
- **Existing product:** a real codebase, especially if it has users in production.

Record the mode in product.md (`Mode: new | existing`).

### 0.2 Discovery (existing product only, read-only, before the interview)

Do this first, so the interview does not ask anything the repo already answers. **Make no changes.**

- Read the README, any existing CLAUDE.md, AGENTS.md or `docs/`, and the contributing guides.
- Identify:
  - the stack and versions
  - the folder structure
  - core entities (schema, migrations, models)
  - auth
  - external integrations
  - environments and config (list env var **names** only, never values)
  - the deploy setup (Vercel, Docker, CI deploy steps, etc.)
- Inventory quality tooling: test frameworks and test count, lint, typecheck, CI workflows, existing hooks, branch conventions.
- Run the existing test, lint and build commands as they are. Record which pass, which fail and which don't exist. Do not fix anything.
- If `gh` is available, run `gh issue list --limit 30` and `gh pr list` to spot in-flight work and recurring complaints. Run `git log --since=90.days --name-only` to find hotspots (frequently changed files).
- Write up a **Baseline assessment** (show it in chat; it feeds architecture.md and feature 00):
  ```markdown
  | Area | Exists? | State | Risk | Needed for SDLC |
  |---|---|---|---|---|
  | Unit tests | yes | 42 tests, 3 failing | medium | fix or quarantine |
  | E2E tests | no | — | high | add for critical flows |
  | CI | yes | runs lint only | medium | add full suite + build |
  | Regression & evidence | no | no nightly runs, no release gate, no stored results | high | add kit in 00 |
  ...
  ```

### 0.3 Product, roadmap and release interview (both modes)

Ask in batches, skipping anything discovery already answered.

**Product (both modes):**
- vision
- target users
- the core problem and what users do today instead
- 1–3 measurable product metrics
- principles
- non-goals
- constraints (budget, timeline, privacy/compliance, data residency, platforms)

**Existing product, additionally:**
- Current users and usage. How many, and which flows matter most?
- What works well and must not break?
- Top user complaints or support issues.
- Known tech debt, and fragile or "do not touch without care" areas.
- How releases happen today, and who approves them.
- Who else commits to the repo, and which team conventions must be kept.
- Anything in the discovery findings that looks wrong or surprising to the user.

**Roadmap (both modes):**
- The next 5–8 features or changes, in the user's priority order.
- Any deadlines or commitments.
- Known dependencies between the items.
- Which items change the data model, auth or shared UI.
- How features group into releases (R1, R2 …).
- For an existing product: in-flight work (open PRs or branches) to finish or park first.

**Release & regression (both modes, always ask):**
- Which environments exist or are needed (dev / staging / prod)? Where may real data live? Default: real data only in prod, and staging is mandatory before prod.
- Who signs off a release, and what manual checks do they expect?
- How long must test evidence be kept (audit/compliance needs)?
- Is there regulated data that must never appear in test fixtures?

Challenge the roadmap:
- Flag items too big for about 2 weeks, and propose splits.
- Flag items with no link to a product metric.
- For an existing product, flag items that touch areas with no tests.

If the user wants to skip or weaken part of the release policy (e.g. no staging yet), state the risk, offer the safer alternative, and record any accepted exception in the architecture.md decision log.

**Default stack (new product only)**, offered with the option to override: Next.js (App Router) + TypeScript · Supabase (Postgres + Auth, row-level security) · Tailwind · Vitest + React Testing Library · Playwright · ESLint · GitHub Actions · Vercel. For an existing product, the stack is whatever discovery found. Map every command in this skill to the actual stack.

### 0.4 Draft the product files (one gate for all of them)

`sdlc/product/product.md`
```markdown
# Product: <name>
Owner: <name> · Mode: new | existing · Status: draft · Updated: <date>
## Vision            (1–2 sentences)
## Target users
## Core problem      (pain, current workaround, cost of it)
## Product metrics   (measurable; for existing products include current baseline values if known)
## Principles        (3–5 rules that settle trade-offs)
## Non-goals
## Current state     (existing only: users, key flows that must not break, top complaints)
```

`sdlc/product/architecture.md`
```markdown
# Architecture: <name>
Status: draft · Updated: <date>
## Stack             (with one-line reasons; for existing: as observed, with versions)
## Core entities     (names + key relationships only)
## Auth & permissions model
## Cross-cutting rules (security, privacy, accessibility, UX, error handling; existing: the conventions actually used)
## External integrations
## Environments & deploy (dev / staging / prod; where real data may live; how code reaches production)
## Release & regression policy (every release)
Regression = the whole suite (unit, DB/security, e2e). Tests accumulate; never edited to pass.
1. Every PR: full suite in CI; merge only when green; the PR carries the AC → test → result table. Keep PR CI fast (target about 10 minutes or less): run lint/typecheck/unit/build, DB tests and e2e shards as parallel jobs, and give each DB/e2e job its **own ephemeral database built only from the migration files**, so PR CI needs no shared test database, no secrets and no lanes. A schema change that only works on dev (applied by hand, or relying on dev data) fails PR CI; that is intended.
2. Nightly: full suite against dev (catches drift: config, paused services, expired secrets); a failure notifies the owner. When PR CI uses ephemeral databases, the nightly (and manual dispatches) must cover what PR CI no longer proves: (a) that dev actually has every migration (apply, then compare the live objects with the files), (b) query speed on realistic data volume, (c) hosted-only behaviour (deploy protection, hosted auth/storage settings, real latency). Write these three into this policy and give each a check.
   Docs-only skip: a PR or push that changes only docs paths (e.g. `sdlc/**`, `*.md`) runs a cheap "what changed" job and skips lint/unit/DB/e2e. The nightly always runs, so drift is still caught. A code PR's **last commit before merge must have a full green run** (batch docs commits with code, or push them after CI finishes). Release evidence cites the last code commit's green run, never a skipped one.
3. Every release (R1, R2 …), gate before prod: (a) main green · (b) regression run passes against **staging's deployed URL** · (c) manual checklist signed off on staging · (d) owner approval.
   Prod after deploy: **smoke tests only**. No data-writing tests ever run against prod.
4. Evidence: every CI/regression run uploads machine-readable results (JUnit XML, e2e JSON/HTML) as artifacts (≥90-day retention, or the period from the interview). Each release commits `sdlc/releases/<Rn>.md` (SHA, env, run URLs, pass/fail/skipped per suite, ACs covered, manual checklist, sign-off) and copies result summaries to `sdlc/releases/<Rn>/evidence/`.
Release sign-off: <name> · Evidence retention: <period> · Regulated data never in fixtures: <list or "none">
## Known debt & fragile areas   (existing only: area — risk — test coverage — rule, e.g. "characterization tests before any change")
## Decision log
| Date | Decision | Reason | Feature |
```
For an existing product, describe the architecture **as it is**. Record anything the user wants to change as a roadmap item, not as a rewrite of this file. Adjust the policy to the user's answers (retention period, sign-off person), but never drop a numbered item without an explicit, logged decision.

`sdlc/product/roadmap.md`
```markdown
# Roadmap: <name>
Updated: <date> · Architecture lock: none · Schema lock: none
| # | Feature slug | One-line intent | Product metric | Depends on | Touches (entities / screens / shared code) | Arch change? | Batch | Release | Status |
|---|---|---|---|---|---|---|---|---|---|
| 01 | walking-skeleton | Sign-in, one core screen, CI + regression workflow + evidence, deployed | — | — | auth, users, layout, CI | yes | — | R1 | planned |   ← new product
| 00 | sdlc-foundations | Verification commands, green baseline, CI, regression workflow, evidence, hooks, safety-net tests | — | — | tests, CI, config | no | — | R1 | planned |   ← existing product

## Releases
Every release passes the Release & regression policy (architecture.md). Records and evidence live in sdlc/releases/.
- R1 — <name>: features …  · Status: planned

## Batches
(filled in by the Parallel planning checkpoint)
```
Use the row that matches the mode. Status values: `planned`, `specced`, `planned-ready` (plan approved), `in-progress`, `in-review`, `shipped`, `dropped`. A feature is `shipped` when merged to main. A release is `released` only after it passes the Release gate and reaches prod. Keep the roadmap to the next 5–8 features. Anything later goes under one "Later" line. Fill in "Depends on" and "Touches" as well as you can. The parallel checkpoint relies on them.

`CLAUDE.md` (existing product with a CLAUDE.md already: **keep all of its content** and add these sections to it; show the diff at the gate)
```markdown
# <Product> — working rules for Claude
@sdlc/product/product.md
@sdlc/product/architecture.md
@sdlc/product/roadmap.md

## Active feature
Determined by branch: a branch containing <NN-slug> → sdlc/features/<NN-slug>/. At session start read its plan.md (checkboxes + latest session log). On main: product-level work only.

## Verification commands (must all pass before a step is done)
- <lint command> → 0 errors
- <typecheck command> → 0 errors
- <unit test command> → all pass
- <DB/security test command> → all pass
- <e2e command> → all pass
- <build command> → exits 0
(New product defaults: npm run lint / typecheck / test / test:db / test:e2e / build. Existing product: the real commands found in discovery; mark missing ones "added in 00-sdlc-foundations".)

## Role orchestration
All roles run on Opus 5.5 (`.claude/agents/`). Planner: intent, plan. Architect: spec technical sections, architecture.md, locks. Designer: UX flows and states. Tester: tests first, fixtures. Builder: code and migrations for approved steps only. Verifier and reviewer: read-only. Builder never edits test paths (<list>); tester never edits source. Max 3 builder fix attempts per step, then log `Blocked - needs <role>`. Handoff = plan.md session log.

## Rules
- Follow the AI-native SDLC session start/end routines.
- Never edit, weaken or delete a test to make it pass; fix the code.
- Never work directly on main except roadmap/product docs (with user OK).
- On a feature branch, do not edit roadmap.md, and edit architecture.md only if this feature holds the architecture lock.
- Only the feature holding the schema lock may add database migrations.
- Every PR runs the full suite. Every release follows the Release & regression policy (staging gate, manual checklist, evidence in sdlc/releases/). Never run data-writing tests against prod.
- Existing code: follow existing conventions; no changes outside plan scope; characterization tests before changing untested code.
```

Gate: the user approves all four files. Commit them (on main, or via a small PR if main is protected).

---

## First feature (always alone)

Both first features go through the normal feature loop (intent → spec → plan → build → test → review). They are always built alone.

**New product → `01-walking-skeleton`:**
- scaffold the stack
- add package.json scripts (`lint`, `typecheck`, `test`, `test:db`, `test:e2e`, `build`, each exiting non-zero on failure)
- sign-in, one core screen
- CI, REVIEW.md, hook, the seven role agents (see *Role orchestration*), monitoring
- first deploy to dev
- **plus the Regression & evidence kit below**

**Existing product → `00-sdlc-foundations`.** The goal is a trustworthy feedback loop with **no change to user-facing behaviour**:
- Wrap the existing tools in single verification commands. Add missing ones only where needed, using tools that fit the existing stack. Never switch frameworks.
- Get to a green baseline. For each failing existing test, fix it only if the fix is obvious and safe. Otherwise quarantine it (skip, with a tracking note in plan.md) after explicit user approval. Never delete tests.
- Extend the existing CI to run the verification commands. Keep the existing jobs.
- Add the seven role agents, REVIEW.md, and the production-gate hook adapted to the product's real deploy commands.
- Write **characterization tests** for the "must not break" flows from product.md, and for the areas the next 2–3 roadmap items will touch. Include at least one e2e test per critical flow.
- Confirm monitoring exists (logs, error tracking), or add a roadmap item for it.
- **Plus the Regression & evidence kit below.**

### Regression & evidence kit (required in the first feature)

1. **CI (`ci.yml`, or the existing CI extended)** runs the full suite on every PR with machine-readable reporters (e.g. Vitest `--reporter=junit`, Playwright `junit` + `json` + `html`). It writes a Markdown summary to the job summary, and uploads results with `if: always()` and ≥90-day retention (or the period from the interview).
2. **Regression workflow (`regression.yml`)** has two triggers: a nightly `schedule` against dev, and `workflow_dispatch` with inputs `target` (dev | staging | prod) and `base_url`.
   - dev and staging: run the full suite against the deployed URL.
   - prod: run **smoke tests only**.
   - Serialise runs that share a database (concurrency group).
   - Upload `regression-evidence-<target>` artifacts.
   - Notify the owner on failure.
3. **Summary script** (`scripts/regression-summary.*`) outputs env, commit SHA, target URL, run URL, date, and a Passed/Failed/Skipped table per suite.
4. **Smoke suite** (`smoke.spec` or equivalent): the app is up, the auth redirect works, security headers/CSP are present, and there are no console errors. It must be safe to run on prod: read-only, no data writes.
5. **Test-data hygiene** (for shared hosted databases):
   - Tests use isolated fixture tenants/orgs, and **reusable fixture users** reset at the start of each run, not new users every run.
   - Fixture email addresses use the reserved `.test` domain. **The app never sends real email/SMS to `.test` addresses**, which protects provider quotas.
   - Regulated data never appears in fixtures.
   - Document a dev-only purge procedure.
   - **Shared-database isolation:** when several runs can touch one hosted test database (nightly, manual dispatches, a developer's local run), give each concurrent run its own **lane**: lease one of N lanes (a small `test_lane` table plus a lease script) and use that lane's own fixture orgs and users (e.g. `e2e org <label> #<lane>`, `e2e-<label>-l<lane>@example.test`). A run beyond N waits, with a timeout. A local run with no lane uses one un-suffixed set, so only one local run at a time. A run resets only its own lane's fixtures, never another lane's. Record N and these rules in architecture.md. Prefer removing the shared database from PR CI altogether (see policy item 1); lanes then serve only the nightly and dispatches.
6. **`sdlc/releases/README.md`** describes the release procedure (Stage 5b) and holds the record template:
   ```markdown
   # Release Rn — <name>
   Date: · Commit: <sha> · Features: · Approved by: <name, date>
   ## Automated regression
   | Suite | Env | Run | Passed | Failed | Skipped |
   ## Acceptance criteria covered (new in this release)
   | Feature | AC | Test | Result |
   ## Manual checklist (staging)
   - [ ] Sign in/out  - [ ] Key screens vs design  - [ ] One real end-to-end path  - [ ] No console/CSP errors  - [ ] Mobile width check
   ## Prod smoke (after deploy)
   | Suite | Run | Passed | Failed |
   ## Known issues / waivers
   ```
7. **Prove the kit works before closing the feature.** One manual `regression.yml` run against dev must pass and produce an evidence artifact. Also prove PR CI both ways: a docs-only change must skip the suites and pass the "what changed" job; a code change must run the full suite.

---

## Parallel planning checkpoint

**When:** after the first feature (01 or 00) has shipped, and again whenever a batch finishes or the roadmap is re-ordered. Run it on main. Always offer it at these moments. Never start parallel work without it.

### Step 1 — Preliminary recommendation (from roadmap + architecture)

For the next 3–5 `planned` features, build a conflict matrix using Depends on, Touches, Arch change, and (for existing products) Known debt & fragile areas. Classify each pair:

- **Independent:** no dependency, and no shared entities, screens or shared code.
- **Soft overlap:** they share read-only use of an entity, or a shared component that only one of them modifies. Parallel is possible, with a stated merge order.
- **Conflict:** one depends on the other, both change the same schema, entity, screen or shared code, both need an architecture change, or both touch the same fragile area. These must run in sequence.

Ask the user one capacity question: "About how many hours a day can you spend reviewing specs, plans and PRs?" Rough guide: fewer than 2 hours → 1 feature at a time; 2–4 hours → at most 2 in parallel; more than 4 → at most 3. **Never recommend more than 3.** Parallel work is only worth it while review quality holds. For an existing product with other committers, also ask what they are working on, and treat their areas as conflicts.

Present the recommendation in this format:

```markdown
## Parallel recommendation (preliminary)
| Feature | Can run with | Conflicts with | Reason |
|---|---|---|---|

**Recommended Batch A (parallel):** 02, 03
**Then, in sequence:** 04 (depends on 02's schema)
**Merge order within Batch A:** 02 → 03 (02 changes the schema; 03 rebases after)
**Locks:** Schema lock → 02 · Architecture lock → none
**Risks:** <e.g. both touch the nav layout; merge conflicts likely but small>
**Confidence:** preliminary — file-level overlap is only known once each plan.md exists
**Alternative:** run everything in sequence (slower, lowest risk, lowest review load)
```

Then ask: "(a) Go with this batch, (b) run in sequence instead, or (c) adjust?" If the answer is (b), carry on with the normal feature loop one feature at a time.

### Step 2 — Plan the batch in sequence (docs only)

For each feature in the batch, run Stage 1 (intent), Stage 2 (spec) and Stage 3a (plan), passing each gate. Documents are cheap. Writing them together surfaces overlaps early.

### Step 3 — Confirmed recommendation (from the plans)

Compare every plan.md in the batch:
- "Files that change" (any file in more than one plan counts as overlap)
- migrations
- shared components and shared test fixtures
- config files (package manifest, env, middleware, layout)

Move features whose overlap is more than trivial into a later batch, and explain why. Show the final table with the same format, marked **confirmed**, and ask for approval.

### Step 4 — Launch

After approval:
1. On main, update roadmap.md: set the batch, status `in-progress`, and the lock holders. Commit ("roadmap: start Batch A") and push.
2. Give the user the exact launch instructions, one terminal per feature:
   ```bash
   # Terminal 1
   claude --worktree 02-<slug>
   # Terminal 2
   claude --worktree 03-<slug>
   ```
   In each worktree:
   - make sure the branch contains the feature's `<NN-slug>`
   - install dependencies
   - copy any gitignored env files (e.g. `.env.local`) from the main folder
   - use a different dev-server port

   If the product uses a local or shared dev database, only the schema-lock holder runs migrations.
3. In each session the user says "Continue the AI-native SDLC". The session start routine picks up the feature from the branch and moves on to Stage 3b.

### Step 5 — Merge and close the batch

- Merge in the agreed order, one PR at a time. After each merge, the remaining branches rebase on main and re-run **the full suite** before their PR is reviewed.
- At each merge, on main:
  - set the feature to `shipped`
  - release its locks
  - apply any "flag for architecture.md" items from its session log
- When the batch is done, run the checkpoint again for the next batch.

---

## Feature loop (sequential or inside a batch)

A feature starts on main: mark it `in-progress` in the roadmap, create its branch (or worktree), and create `sdlc/features/<NN-slug>/`.

### Stage 1 — Plan → `intent.md`

The planner drafts it. Ask about: who has the pain, the current workaround and its cost, 1–3 measurable success metrics, constraints, what is out of scope, and open questions. For existing products, also ask which current behaviour must stay the same.

```markdown
# Intent: <title>
Author: <name> · Status: draft · Date: <date>
Roadmap item: <NN-slug> · Release: <Rn> · Moves product metric: <metric>
## Problem
## Proposed outcome
## Users & systems affected
## Success metrics
## Constraints
## Behaviour that must not change   (existing products)
## Out of scope
## Open questions
```

Gate checks:
- The problem is a pain, not a feature list.
- The metrics are measurable.
- It fits in about 2 weeks.
- It links to a roadmap item and a product metric. If it can't, question whether the feature should exist.

### Stage 2 — Design → `spec.md`

Dispatch the architect (technical sections) and the designer (UX flows & screens) in parallel, then the tester (Test strategy). The orchestrator merges spec.md and lists any conflicts between roles. Resolve open questions first. Apply any standards skills the user has (brand, security, UX). The spec **must follow architecture.md**. Any deviation goes in "Proposed architecture changes", needs explicit approval, and needs the architecture lock. Flag conflicting requirements explicitly.

```markdown
# Spec: <title>
Intent: ./intent.md · Status: draft
## User stories & acceptance criteria   (Given/When/Then; AC-1, AC-2…)
## Functional requirements
## Non-functional requirements          (performance, security, accessibility, privacy)
## Data model changes                    (tables, fields, relations, row-level security) — needs schema lock
## Existing code affected                (existing products: modules/flows touched, current test coverage)
## Backward compatibility & data migration (existing products: existing users, data, APIs, feature flags)
## API / interfaces
## UX flows & screens                    (empty / loading / error states)
## Test strategy                         (each AC → unit / DB / e2e; which tests join the regression suite; which are smoke-safe for prod; characterization tests for untested code touched)
## Proposed architecture changes         (or "None")
## Risks & areas of concern
## Out of scope
```

Gate: the user confirms the acceptance criteria and accepts or resolves the concerns.

### Stage 3 — Build

**3a. plan.md (still no code).** In Claude Code, ask the user to switch to plan mode (Shift+Tab). The planner writes the plan so the builder can execute each step with no design calls; the architect then reviews it for architecture/schema compliance, and the tester marks the test(s) each step needs first. Read the codebase and spec, then draft:

```markdown
# Plan: <title>
Spec: ./spec.md · Status: draft
## Files that change      (path — new/modified — why)   ← used for parallel overlap checks
## Migrations             (list, or "None")
## Steps
- [ ] 1. <small step> — proof: <test/command>
- [ ] 2. …
(existing products: first steps are characterization tests for any untested code in "Files that change")
## Risks                  (what could break + mitigation; rollback approach for existing products)
## Proof of done          (AC → test; the full regression suite still green; existing behaviour unchanged)
## Deviations from plan   (filled in during build, with reasons)
## Session log
```

Before the gate, critique the plan: which steps are riskiest, and what could break? A stranger should be able to carry it out. Gate: user approval.

**3b. Implement (role loop).** On the feature branch, one step at a time: tester writes the failing test(s) → verifier confirms they fail for the expected reason → builder implements → verifier runs the verification loop and the diff-scope check → orchestrator ticks the checkbox and commits. Apply the circuit breaker and escalation routes from *Role orchestration*. If the work departs from the plan, the builder records it under "Deviations from plan" in the same commit and explains why.

**Role agents (created in the first feature; adapt commands and paths to the stack).** All start by reading CLAUDE.md, architecture.md and the active feature folder, and end with the handoff entry.

`.claude/agents/sdlc-planner.md`
```markdown
---
name: sdlc-planner
description: Planner role. Drafts and revises intent.md and plan.md, roadmap and batch proposals, and resolves scope/AC blockers. Never writes code, tests or architecture.
model: opus
tools: Read, Grep, Glob, Edit, Write, Bash
---
Write only intent.md and plan.md in the active feature folder. Roadmap or batch changes: return them as a proposal for the orchestrator.
Every plan step must be executable without further design: exact files, interfaces/signatures, the tests to write first, the proof command, and what is out of scope. Record judgment calls under Decisions, not inside a step.
Challenge vague problems, unmeasurable metrics and scope over ~2 weeks. Distinguish evidence from inference.
When resolving a `Blocked - needs planner` entry, amend the step and clear the blocker line. Never mark anything approved.
```

`.claude/agents/sdlc-architect.md`
```markdown
---
name: sdlc-architect
description: Architect role. Owns spec.md technical sections, architecture.md and its decision log, schema/security design and locks; reviews plans for architecture compliance; resolves architecture blockers.
model: opus
tools: Read, Grep, Glob, Edit, Write, Bash
---
Write spec.md sections: Data model changes, API/interfaces, Non-functional requirements, Existing code affected, Backward compatibility, Proposed architecture changes, Risks.
Edit architecture.md only on main or when this feature holds the architecture lock; otherwise list items under "flag for architecture.md".
Specify every migration exactly (tables, columns, RLS/policies, rollback) so the builder adds nothing on its own.
When reviewing plan.md: flag steps that break architecture.md, cross a lock, or leave a design call to the builder.
Present options with trade-offs; never edit app code or tests; never mark anything approved.
```

`.claude/agents/sdlc-designer.md`
```markdown
---
name: sdlc-designer
description: Designer role. Owns spec.md "UX flows & screens", screen states, accessibility acceptance criteria and ui-reference.md; resolves UX blockers.
model: opus
tools: Read, Grep, Glob, Edit, Write
---
For every screen: purpose, entry points, layout, components reused from the existing UI, and every state (empty, loading, error, success, no-permission, mobile width).
Write accessibility ACs (keyboard path, labels, contrast, focus) in Given/When/Then so the tester can test them.
Follow existing design conventions and ui-reference.md; propose new shared components explicitly, because they affect parallel overlap.
Write only the UX section of spec.md and sdlc/product/references/. Never edit app code, tests or the data model.
```

`.claude/agents/sdlc-tester.md`
```markdown
---
name: sdlc-tester
description: Tester role. Writes tests first from the acceptance criteria, plus characterization tests, fixtures and smoke tests; owns the Test strategy and the AC → test map.
model: opus
tools: Read, Grep, Glob, Edit, Write, Bash
---
Write only under the test paths listed in architecture.md, plus spec.md "Test strategy" and the AC → test map in plan.md.
For each plan step, write the test(s) it names before any code exists, run them, and confirm they fail for the expected reason.
Bug fixes: a failing reproduction test first. Untested existing code: characterization tests first.
Follow test-data hygiene (fixture tenants/lanes, .test emails, no regulated data). Smoke tests must be read-only.
Never edit source or migrations. Never weaken, skip or delete an existing test; if one looks wrong, return the proposed change and reason for the user to approve.
```

`.claude/agents/sdlc-builder.md`
```markdown
---
name: sdlc-builder
description: Builder role. Implements one approved plan.md step at a time (code and planned migrations) until the tester's tests pass. Use only after the step's failing tests exist.
model: opus
tools: Read, Grep, Glob, Edit, Write, Bash
---
Implement only the current step, only in the files plan.md lists. Add migrations only as the architect specified, and only if this feature holds the schema lock.
Never edit test paths or fixtures. If a test looks wrong, stop and log `Blocked - needs tester`.
If the step needs a decision the plan does not make, or the spec has two readings, stop and log `Blocked - needs <planner|architect|designer>: <question + options>`.
At most 3 fix attempts after a verifier FAIL; a repeated identical failure stops earlier. Follow existing conventions; no refactors outside scope.
In plan.md write only your checkbox, "Deviations from plan" and the handoff entry. Commit with prefix `build:`.
```

`.claude/agents/sdlc-verifier.md`
```markdown
---
name: sdlc-verifier
description: Verifier role. Read-only. Runs the verification commands, checks the step's diff against plan scope and role write scopes, confirms tests-first, and produces evidence summaries. Use after every role action that changes files.
model: opus
tools: Bash, Read, Grep, Glob
---
Run the verification commands in CLAUDE.md in order (lint, typecheck, unit, DB/security, build; e2e if UI changed; the full suite before a PR or release).
Check the diff: files outside plan.md "Files that change"; builder changes to test paths; tester changes to source; tests weakened, skipped or deleted. Any of these is a FAIL.
For tests-first checks, confirm new tests fail before the builder's change and pass after.
Report: verdict PASS/FAIL, a pass/fail table, then per failure the file, error and most likely cause, and which role should act. Flag flaky tests.
Never edit files. Never retry a failing test into green.
```

`.claude/agents/sdlc-reviewer.md`
```markdown
---
name: sdlc-reviewer
description: Reviewer role. Read-only. Reviews the branch diff against REVIEW.md, spec.md, plan.md and architecture.md before a PR is opened.
model: opus
tools: Bash, Read, Grep, Glob
---
Run git diff main...HEAD. Make three passes: bugs, security, compliance (spec/plan/architecture).
Also flag changes outside the plan's "Files that change", unrequested refactors, any test weakened, skipped or deleted, and any commit whose role prefix does not match the files it touched.
Rank each finding Important or Nit, with file:line, a suggested fix, and the role that should fix it. Skip anything CI already enforces.
Never edit files.
```
The user approves every artifact the roles draft (the gates still apply); no role marks anything approved.

### Stage 4 — Test (feedback loop)

- The tester owns this stage's tests; the verifier runs and reports them.
- Every acceptance criterion maps to at least one test. Report it as a table: **AC → test file → result**, and put that table in the PR description.
- **Bug fixes:** first write a failing test that reproduces the bug and confirm it fails. Then fix the code **without modifying that test**. The test stays in the regression suite permanently.
- **Existing products:** characterization tests must pass before and after the change.
- For UI changes, verify with Playwright (or the product's e2e tool), with screenshots where useful. Run accessibility scans on new screens.
- **The full suite must pass, not only the new tests.** Fix flaky tests (wait for state, don't race). Never silently retry them into green.
- CI runs the full suite with evidence artifacts on every pull request (set up or extended in the first feature).

Gate: all checks green, evidence artifacts produced, and the user has reviewed the AC table.

### Stage 5 — Review & Deploy (per feature)

1. Run the `sdlc-reviewer`. Route Important code findings to the builder and test gaps to the tester, then re-run the verifier, before opening the PR.
2. **REVIEW.md** (first feature). Reviewers make three passes:
   - **Bugs:** logic errors, edge cases, regressions
   - **Security:** injection, authorization gaps, secrets, PII, data access rules
   - **Compliance:** matches spec.md, plan.md and architecture.md, with no out-of-scope changes and no tests weakened

   Rank findings Important or Nit. Skip anything CI already enforces.
3. **AI PR review (optional).** Have the user run `/install-github-app` in Claude Code, so Claude reviews PRs and responds to `@claude`.
4. **Approval hook** (first feature). Add a `PreToolUse` hook on `Bash` in `.claude/settings.json` (merge with any existing hooks) that calls `${CLAUDE_PROJECT_DIR}/.claude/hooks/production-gate.sh`. The script reads the tool input JSON from stdin. If the command is a production deploy, a production migration or a push to main, it prints the reason and how to get approval to stderr and exits 2. Otherwise it exits 0. Match the product's real commands, e.g. `vercel --prod`, `supabase db push` to prod, `git push origin main`, or the existing deploy script. Run `chmod +x` on it.
5. **Branch protection.** The user requires PR review and passing CI checks on `main` (GitHub → Settings → Branches), if this is not set already. If their plan doesn't allow it (e.g. a private repo on a free tier), record the gap in architecture.md and rely on explicit user OK for every merge.
6. Open the PR with `gh pr create`, linking intent, spec and plan, with the AC table in the description. In a batch, respect the agreed merge order. **The user merges** (or explicitly tells you to). Merging to main deploys to dev/staging per the environments section, not to prod. Prod is reached only through Stage 5b.

Gate: the PR is merged. Then, on main:
- mark the feature `shipped`
- release its locks
- apply any architecture flags from its session log
- write the final session log entry
- if a batch is running, tell the other sessions to rebase

### Stage 5b — Release (every release Rn, before prod)

Run this on main when all features in a release are shipped, or when the user asks to release.

1. Confirm the release scope (features) and that `main` CI is green. Note the SHA and run URL.
2. Deploy `main` to **staging**. Run `regression.yml` with `target=staging`. It must pass.
3. Walk the user through the manual checklist on staging: key screens vs design, one real end-to-end path, no console/CSP errors, mobile width. Record the results.
4. Write `sdlc/releases/<Rn>.md` from the template. Copy the run's summary and result files into `sdlc/releases/<Rn>/evidence/`. Commit via PR.
5. **Stop for owner sign-off** in chat. Only then promote to prod (the production-gate hook will ask).
6. After the prod deploy, run `regression.yml` with `target=prod` (**smoke only**) and append its summary to the release record.
   - If smoke passes: mark the release `released` in roadmap.md.
   - If smoke fails: roll back per the plan, record the incident in the release record, and add a roadmap item.

### Stage 6 — Maintain (close the loop)

Set up monitoring in the first feature (logs, analytics, error tracking such as Sentry), or reuse what the existing product already has. After each release, compare the features' success metrics against intent.md, and for existing products check that the "must not break" flows are healthy.

- **A nightly regression failure is the top priority for the next session.** Reproduce it with a failing test, fix it, and keep the test.
- When a threshold is breached or a bug report arrives:
  - add a new roadmap row with evidence
  - re-order the roadmap with the user
  - start a new feature intent at Stage 1, re-running the Parallel planning checkpoint if a batch is being formed

Revisit product.md only if the vision, users or product metrics actually change.

---

## Style

- Open each session with the short status report, including nightly regression status. Close each stage with: the artifact path, the decisions made, and the exact next step.
- Recommendations always include the reason, the risk, and the safer alternative.
- Keep chat short. Detail belongs in the artifacts. Evidence belongs in `sdlc/releases/`.