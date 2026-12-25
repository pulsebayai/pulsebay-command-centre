# Plan: Staging and the release path (00c)
Spec: ./spec.md (draft, 6f8120b; Stage 2 gate pending) · Intent: ./intent.md (approved 2026-12-11) · Status: draft (Stage 3a) · Schema lock: none needed (no migration) · Architecture lock: 00c (Sankar, 2026-12-11)

**How to read this plan.**
- Steps 1–9 run on `feat/00c-staging-and-release-path`. Step 10 runs after the merge.
- Group order follows the tester's G1–G7 (spec "Test strategy"). Groups that need nothing from Sankar come first: G1 nightly hardening, G2 hook, G3 tools and local e2e. Owner steps A–E run alongside them; the table "Owner steps and what they gate" shows which group waits for which.
- Every interface, file name, message text and policy string comes from spec.md. This plan says where each goes and in which order, not what it says.
- **Assumes Q-A = (b): Vercel Preview protection off.** The section "If Q-A is (a)" lists what changes.
- **Pace (CLAUDE.md, 2026-12-09):**
  - one tester, one builder (or harness) and one verifier pass per group;
  - verifiers run the full local loop between steps;
  - a full green PR run only at checkpoints CP1–CP4;
  - pushes are batched at those checkpoints.
- **Separate verifier red checks:**
  - **kept** for G2 (hook), G4 (harness guards, prod-smoke job, secret placement) and G5 (CSP checker), because these are security and prod-safety work;
  - **not done** for G1 and G3, where the tester's exact red messages are enough and the green check confirms them.
- **The harness is tester code.** FR-3, the FR-6 checker and listener, and the `csp` project are under `web/e2e/**`. For these the order is:
  1. the tester commits the cases red;
  2. the verifier confirms the red;
  3. the tester implements the harness in a **separate** `test:` commit;
  4. the verifier diff-checks that commit 3 leaves commit 1's assertions untouched.

  The builder never touches `web/e2e/**` or `tests/**`.

**Local loop** (every verifier green check):
```bash
cd web && npm run lint && npm run typecheck && npm test && npm run test:hooks && npm run build && npm run test:smoke
```
- `test:hooks` must report at least 300 passed. The verifier reads the count, not only the exit code.
- From step 3d on, also run `npm run test:e2e:local` for any step that touches `web/e2e/**`. Before 3d, use the 04 scratch-worktree method (plan 04, "How every step runs").
- `test:db` is skipped (no SQL or migration change). It runs in every PR run.
- Commands in this plan are run from the repo root unless a `cd` is shown.

## Owner steps and what they gate (Sankar)
Exact click and Terminal sequences: spec.md "Owner steps (Sankar)", A–F. Order **A → B → D → C → E** (D before C, because C needs the staging address from D6). Never paste a password, key or connection address into a chat with Claude.

| Owner step | When | Gates | Takes |
|---|---|---|---|
| Answer **Q-A** (protection; this plan assumes b), **Q-B** (project name `pulsebay-cc`), **Q-C** (dev's region) | at the Stage 2/3a gate | Q-A: the G4 and G6 shape; Q-B: step D; Q-C: step A | 2 minutes |
| **A.** Create `pulsebay-cc-staging`; send the 20-character ref | as early as possible (day 1) | G4 (staging host constant) and G5 (CSP text); the `row-counts.mjs` host in G3 (see 3c) | 15 minutes |
| **B.** Build staging from the migrations in `../pulsebay-cc-staging`; deploy `admin`; seed | after A | G6 | 20 minutes |
| **D.** Vercel project `pulsebay-cc`: Preview env vars, protection off (Q-A b), Toolbar off, Git connect (D1–D3 done 2026-12-21 except the Toolbar); **D4 (spec T10, Q-D): create `vercel-production` at `main`'s commit, select it as the production branch, send the commit and the cancelled first deployment's id**; D6 the `main` alias; D7 `vercel logout` | after B; D4 after Q-D is answered | G6 (CI needs a Preview of the branch head; until D4, `main` and every first push build Production, which the temporary guard cancels) | 30 minutes, plus 5 for D4 |
| **C.** Staging Auth, SMTP (own SES credentials), Site URL, `app_url` and `portal_url`, `parity_reader`, own sign-in, invite `regression@pulsebay.in` | after D | G6 | 30 minutes |
| **E.** `gh secret set` for the four `STAGING_*` secrets | after C | G6 | 10 minutes |
| **Merge `docs/04-closeout`** (already-pending docs PR on `main`) | before step 8f | 8f: architecture.md can only be edited after this branch is rebased on it (spec T9) | 2 minutes |
| **N1a email**: tell the orchestrator when the failure email for the N1a proof run arrives | step 4 | AC-5 N1 evidence | 1 minute |
| **C1 click-through** on the staging alias with the browser console open (spec FR-6.3 route list) | after S1 | G7 (phase 2, enforced CSP) | 20 minutes |
| **Merge OK** | step 9 | — | — |
| After merge: describe Vercel's Deployments list ("every entry says Preview") | step 10a | AC-2 evidence | 2 minutes |
| **CLAUDE.md e2e line**: approve the proposed text | step 10d | — | 1 minute |

Nothing in G1–G3 waits for Sankar. If A arrives late, G4 and G5 start as soon as it lands; G1–G3 and CP1's dev proofs fill the time.

## Files that change
| Path | New/mod | Why | Owner | Step |
|---|---|---|---|---|
| `scripts/hosted-gate.mjs` | new | N1 gate | builder | 1 |
| `scripts/mask-error.mjs` | new | N3 masking | builder | 1 |
| `scripts/regression-summary.mjs` | mod | N1 `--hosted-json`; N2 unique "Failed tests" lines (missing and skipped rows listed) | builder | 1 |
| `.github/workflows/regression.yml` | mod | step 1: N1 gate step, N3 pipe, N4 comment, N7 pins and bumps, N8 reserve, `-x mailpit`, retry. Step 5: FR-1 targets, the `prod-smoke` job, Find the Preview, row counts, the summary flags. Step 6: report-only env. Step 8: remove the report-only env | builder | 1, 5, 6, 8 |
| `.github/workflows/ci.yml` | mod | N7 pins and Node-24 bumps; N8 reserve step and retry (Mailpit kept) | builder | 1 |
| `.claude/hooks/production-gate.mjs` | mod | FR-9: `vercel-production` treated as `main`; R12 | builder | 2 |
| `scripts/find-preview.mjs` | new | FR-2 | builder | 3 |
| `scripts/row-counts.mjs` | new | FR-7 | builder | 3 |
| `scripts/local-e2e.sh` | new | FR-8 | builder | 3 |
| `web/package.json` | mod (one script line) | `test:e2e:local`; the `test:hooks` line stays byte-identical | builder | 3 |
| `web/vercel.json` | mod | FR-6 CSP: report-only (step 6), then the key renamed (step 8). FR-5 / T10 guard 2: `git.deploymentEnabled` `{ "vercel-production": false }` (step 6). The rewrite and the five headers stay byte-identical | builder | 6, 8 |
| `README.md` | mod | Vercel section (T1, step D), staging, nightly lanes, local e2e | builder | 8 |
| `sdlc/releases/README.md` | mod | AC-7 | builder | 8 |
| `sdlc/product/architecture.md` | mod | spec "Proposed architecture changes" 1–6 (00c holds the lock) | architect | 8 |
| `tests/tools/{hosted-gate,mask-error,start-retry}.test.mjs`, `tests/tools/regression-summary.test.mjs` (+ made-up `fixtures/summary/hosted-attempt1.json`), `tests/hooks/repo-config.test.mjs` (N4, N7, N8 blocks; FR-10 items 7 and 15) | new/mod | G1 | tester | 1 |
| `tests/hooks/production-gate.test.mjs` | mod | G2 | tester | 2 |
| `tests/tools/{local-e2e,find-preview,row-counts}.test.mjs` (+ fixtures) | new | G3 | tester | 3 |
| `web/e2e/helpers/{env,parity}.ts`, `web/e2e/fixtures/{guard,guard.spec,run-scope.teardown}.ts`, `web/e2e/fixtures.setup.ts`, `web/e2e/playwright.config.ts`, `web/e2e/smoke/smoke.spec.ts`, `web/e2e/hosted/hosted.spec.ts`, `web/e2e/speed/speed-data.setup.ts`, new `web/e2e/guards/parity-target.spec.ts`; `tests/tools/playwright-projects.test.mjs`; `tests/hooks/repo-config.test.mjs` (FR-1 blocks; FR-10 items 1–6, 8, 12–14, 16) | mod/new | G4 (FR-3) | tester | 5 |
| new `web/e2e/smoke/headers.ts`, new `web/e2e/guards/headers.spec.ts`; `smoke.spec.ts` (test 5, the listener, the self-test); `repo-config.test.mjs` (`vercel.json` block) | new/mod | G5 (FR-6) | tester | 6 |
| new `web/e2e/csp/csp.spec.ts`; `web/e2e/auth.setup.ts` (violation listener on staging only; see AC check gap 2) | new/mod | G6 | tester | 7 |
| `tests/hooks/repo-config.test.mjs` (phase 2; AC-7 README blocks, FR-10 items 9–11) | mod | G7 | tester | 8 |
| `scripts/find-preview.mjs`, `.github/workflows/regression.yml` | mod | Stage 5 I1, N1, N2: `vercel[bot]` records only, exact `*-pulsebay-ai.vercel.app` origin emitted, printed values made safe; Summary base URL through step `env`; reference and parity steps skipped on `smoke_only` | builder | 9c-fix |
| `tests/tools/find-preview.test.mjs` (+ `fixtures/github/*.json` creator), `tests/hooks/repo-config.test.mjs`, `tests/hooks/fixtures/regression-fr1.yml`, `web/e2e/fixtures/guard.spec.ts`, `tests/tools/playwright-projects.test.mjs` (if a host rule reads its constant); harness `web/e2e/fixtures/guard.ts`, `web/e2e/smoke/smoke.spec.ts` | mod | Stage 5 I1, N1, N2 (spec FR-10 items 17–20) | tester | 9c-fix |
| `sdlc/features/00c-staging-and-release-path/evidence/*.md` | new | proofs N1a, N1b, P1, L1, S1, R1, C1, S2, S3, V1 | verifier (content) / orchestrator (commit) | 4, 7, 8, 10 |

**Must not change** (verifier, every green check, from the repo root):
```bash
git diff --name-only origin/main...HEAD -- supabase/ web/src/ web/e2e/specs/ web/index.html web/vite.config.ts
# prints nothing (Q-A b; with (a), only web/e2e/specs/team.spec.ts)
git diff --name-only origin/main...HEAD -- .claude/hooks/allowed-supabase-refs CLAUDE.md sdlc/product/roadmap.md
# prints nothing
git diff origin/main...HEAD -- web/package.json | grep '^[-+] ' | grep -v 'test:e2e:local'
# prints nothing
for c in $(git log --format=%h --grep='^build:' origin/main..HEAD); do git show --name-only --format= "$c"; done | grep -E '^(tests/|web/e2e/)|\.test\.tsx?$|/fixtures/'
# prints nothing (no build: commit touches a test path)
```

## Migrations
None. The `parity_reader` role on staging is created by hand in owner step C, as on dev.

## Steps

### Step 1 · G1 nightly hardening (FR-4 N1–N4, N7, N8; AC-5) · build days 1–2 · no Sankar action
- [x] **1a · tester · `test:`.** Write the G1 files from the Test strategy:
  - `hosted-gate.test.mjs` and `mask-error.test.mjs` (every case in "FR-4 Nightly hardening");
  - `start-retry.test.mjs`, which runs the real background-start `run:` text from both workflows with a stub `supabase`;
  - in `regression-summary.test.mjs`: the `--hosted-json` cases, the N2 cases from the made-up attempt-1 shape, and FR-10 item 15;
  - in `repo-config.test.mjs`: the N4 comment, the N7 shape (every `uses:` is `owner/repo@<40-hex>  # vX.Y.Z`, one SHA per action), the N8 reserve step and its position, `mailpit` in `-x` (regression only), the retry in both workflows, the gate step's position and `if:`, and FR-10 item 7.

  Commit red. The body lists each red reason (for example "scripts/hosted-gate.mjs does not exist").
  - Tests first: these are the tests. Red reasons (the commit body lists them; no separate verifier red check, except the N3 cases, see below):
    - `hosted-gate.test.mjs`, `mask-error.test.mjs`: every case fails with `ERR_MODULE_NOT_FOUND` for `scripts/hosted-gate.mjs` or `scripts/mask-error.mjs`. The script is loaded inside each case (spawned, or a dynamic import), so each case is red on its own and the count shows it. `mask-error` also pins the architect's gap-8 decision: `20:30:00` comes out unchanged (the Test strategy's "times not pinned" is superseded by FR-4 N3).
    - `start-retry.test.mjs`: one "address already in use" → 1 `start` call, expected 2, and no `stop --no-backup`; two of them → 1 start, expected 2, and the exit file holds the first code. "Another error" and "first start succeeds" pass today. They are characterization, labelled so in their titles and not counted as red proof. If the block can't be found, the extractor fails with "background-start block not found in <file>", never a silent pass.
    - `regression-summary.test.mjs`: `--hosted-json` cases fail with ENOENT on the JSON file, because the script prints `ignoring unknown argument "--hosted-json"`. N2: the attempt-1 shape gives 6 "Failed tests" lines (expected 3), duplicate `suite: name` lines aren't collapsed, and the heading count is wrong. Characterization (passes today, guards the builder): no `--hosted-row` → no file; an unwritable path → exit 0; a **skipped** hosted row → one `- hosted: <name>` line (today a skipped row is `fail`).
    - `repo-config.test.mjs`: the N4 comment is the old text; N7: `actions/*@v4` isn't 40-hex, and `dorny/paths-filter … # v3` and `supabase/setup-cli … # v1 (v1.7.3)` fail the `  # vX.Y.Z` comment shape, so the builder rewrites those two comments even without a bump; N8: no reserve step, `mailpit` missing from `-x`, no `address already in use` retry; no "Hosted-row gate" step; the summary has no `--hosted-json`.
    - **Phase-aware assertions** (so no later step rewrites a 1a assertion): the gate's `if` must be exactly `always()` while the workflow has no `smoke_only` input, and exactly FR-1.3.16's form once it has one.
    - **FR-10 edits** (only after the gate approves the list; each hunk named in the commit body): item 7 (the `--hosted-json` half; the `smoke_only` half is 5a's), item 9 (replaced by the N7 shape block, so 8b has no item 9), item 15.
    - **Separate red check, recommended:** the verifier also sees `mask-error.test.mjs` red before 1b. N3 is the privacy control on hosted error text, so it follows the security rule. One command: `node --test tests/tools/mask-error.test.mjs`.
- [x] **1b · builder · `build:`.**
  - `scripts/hosted-gate.mjs`, `scripts/mask-error.mjs` and the `regression-summary.mjs` changes, exactly per FR-4.
  - `regression.yml`:
    - the parity step pipes stderr through `node scripts/mask-error.mjs`, and the inline `sed` goes;
    - the summary gains `--hosted-json web/test-results/hosted-rows.json`;
    - the last step is "Hosted-row gate" (`if: always()`; the `!smoke_only` part comes in step 5);
    - the N4 comment;
    - the N8 reserve step right after the deliberate-failure step, `mailpit` added to `-x`, and the retry.
  - `ci.yml`: the N8 reserve step as the `e2e` job's first step, and the retry (Mailpit kept).
  - Both workflows: every `uses:` pinned by SHA with a `# vX.Y.Z` comment. Each `actions/*` action moves to its latest `node24` release; `dorny/paths-filter` and `supabase/setup-cli` are bumped only if their pin still declares `node20`.
  - The log entry lists `<action> <tag> <sha> <runs.using>` for every pin (resolved with `gh api`, annotated tags dereferenced).
  - Builder files only. If the background-start block can't be made runnable on its own for `start-retry.test.mjs`, log `Blocked - needs tester` (spec, Test strategy N8).
  - Tests first: 1a.
- [x] **1c · verifier · green check.**
  - The local loop; `test:hooks` count read.
  - The N7 Node-24 proof: `gh api repos/<o>/<r>/contents/action.yml?ref=<sha>` for each pinned action, with `runs.using` logged (spec FR-4 N7, gap 9).
  - The 1a assertions are unchanged by 1b (`git diff <1a>..HEAD -- tests/` prints nothing).
  - The "Must not change" commands.
  - Tests first: none (the green check of 1a). Each case red in 1a's commit body is now green, and the characterization cases are still green.

### Step 2 · G2 production-gate hook (FR-9; AC-2 hook part) · build day 2 · no Sankar action
- [x] **2a · tester · `test:`.** In `tests/hooks/production-gate.test.mjs`, add every case in the Test strategy's "FR-9 Hook":
  - the generated `main` → `vercel-production` mirror of the existing R1, R1b, R3 and R4 block tables, plus the named cases;
  - every R12 block form, including `--json` on stdin and from a redirected file, `gh api …/dispatches`, `--input` and `target=PROD`;
  - every allow case.

  Existing cases stay unchanged. Commit red.
  - Tests first: these are the tests. Red reason: every new block case fails with "expected exit 2, got 0" (the hook allows it). Details:
    - The mirror replaces only the destination token `main` (refspec destination, `refs/heads/`, `heads/`, the `ref=` and `branch=` fields). It never touches `--ref main`, `domain` or a source `main`.
    - R3's bare `git push` uses a new fixture repo whose current branch is `vercel-production`.
    - Any mirrored case that some other rule already blocks today (for example R2 or R1b) is listed in the commit body as "already blocked by Rn, kept as a mirror". It is not counted as red proof.
    - Allow cases pass today. They guard against over-blocking and aren't red proof.
    - The block message suffix is asserted exactly.
    - The `test:hooks` count rises, and the commit body gives the new total.
    - Separate verifier red check: **kept** (2b; the hook is a security control).
- [x] **2b · verifier · red check.** Every new block case fails because the hook exits 0, and every allow case passes. Any other failure reason goes back to the tester.
  - Tests first: none (the red check of 2a).
- [x] **2c · builder · `build:`.** `.claude/hooks/production-gate.mjs` only:
  - `vercel-production`, `heads/vercel-production` and `refs/heads/vercel-production` count as `main` in R1, R1b, R3 and R4;
  - new R12 per FR-9;
  - the rule list at the top of the file gains R12.

  `allowed-supabase-refs` is not touched (intent Q5).
  - Tests first: 2a.
- [x] **2d · verifier · green check.** The local loop; `production-gate.test.mjs` all pass with existing cases unchanged; the "Must not change" commands.
  - Tests first: none (the green check of 2a).

### Step 3 · G3 tools and local e2e (FR-2, FR-7, FR-8; AC-6, AC-4 tool part) · build days 3–4 · no Sankar action (except the staging host; see 3c)
- [x] **3a · verifier · record the auth total header (gap 4).** On the local stack (04 scratch-worktree method), record the response headers of `GET /auth/v1/admin/users?page=1&per_page=1` with the local service key. Write the header names and the total value, with no key, in the session log. If `x-total-count` is absent: `Blocked - needs architect`, and FR-7's auth count waits; the rest of G3 goes on.
  - Tests first: none. This is the input for 3b's auth fixture: header names and the total value only, never a key.
- [x] **3b · tester · `test:`.**
  - `find-preview.test.mjs` (fake fetch and fake clock; every case in "FR-2");
  - `row-counts.test.mjs` (every case in "FR-7"; the auth fixture uses 3a's recorded header);
  - `local-e2e.test.mjs` (static and hermetic stubbed runs; every case in "FR-8").

  Commit red.
  - Tests first: these are the tests. Red reasons:
    - `find-preview.test.mjs` and `row-counts.test.mjs`: every case fails with `ERR_MODULE_NOT_FOUND` for the script. It is dynamically imported inside each case, through the test-only `{ fetch, sleep, now }` export.
    - `local-e2e.test.mjs`: every static and stubbed case fails with ENOENT on `scripts/local-e2e.sh`, and "the npm script exists" fails because `web/package.json` has no `test:e2e:local`.
    - Fixtures, all made up:
      - GitHub deployment and status bodies;
      - the ref `abcdefghijklmnopqrst`;
      - the canary token `ghs_canary0000000000`;
      - the auth response headers exactly as 3a recorded them.
    - If 3a is blocked, the auth cases aren't written yet (not skipped). They are added red when the architect decides.
    - The staging-host case uses the real ref if owner step A has arrived; otherwise it moves to 5a (P3).
    - **Separate red check, recommended** for the prod-safety and secret cases only:
      - `row-counts`: the dev host, `cc.pulsebay.in` and another ref refused with 0 calls; the service key in no output; status checked before `Content-Range`;
      - `find-preview`: the canary token never printed; requests only to `https://api.github.com`.

      The reason: these are the host refusal and token handling the reviewer checks in 9c. `local-e2e` and the rest go by the tester's red messages.
- [x] **3c · builder · `build:`.**
  - `scripts/find-preview.mjs` (FR-2, with an injected `{ fetch, sleep, now }` through a test-only export);
  - `scripts/row-counts.mjs` (FR-7). Its staging host constant is the real `https://<staging-ref>.supabase.co` from owner step A. **If A hasn't arrived,** build it with only `127.0.0.1` and `localhost` allowed, and leave the staging host for step 5c (the tester's staging-host case moves to 5a). Log which way it went;
  - `scripts/local-e2e.sh` (FR-8: root from its own path, `--workdir "$scratch"` on every `supabase` call, the trap on EXIT, INT and TERM, the checksums);
  - the `test:e2e:local` line in `web/package.json`.
  - Tests first: 3b.
- [x] **3d · verifier · green check and Proof L1.**
  - The local loop.
  - **L1:** `cd web && npm run test:e2e:local` on the workstation. It passes the whole suite, the two `.temp` checksum blocks printed are identical, and afterwards `docker ps` shows no stack and the scratch folder is gone. Also run `sha256sum supabase/.temp/*` in the main folder before and after, by hand.
  - The row-counts positive control on the same local stack: snapshot, create one lead through the fixtures, snapshot, compare → exit 1 with "leads: n → n+1".
  - Summary saved as `evidence/local-e2e-L1-<date>.md` (counts, durations, checksums; no keys).
  - From here on, local e2e in every later step uses `npm run test:e2e:local`.
  - Tests first: none. This is the green check of 3b. L1 and the row-counts positive control are the local proof of FR-8 and FR-7 that tests can't give (Docker, a real stack).

### Step 4 · CP1 and the dev proofs (AC-5 N1, N8) · build day 4
- [x] **4a · orchestrator · CP1.** Push the branch and `gh run watch` the PR run to the end. Every job green, `all-green` green, PR CI time recorded.
  - Tests first: none.
- [x] **4b · tester · proof branches** (never merged; each forked from the CP1 head):
  - `proof/00c-n1-rename`: the hosted title rename (Test strategy "Hosted proofs" N1a);
  - `proof/00c-n1-skip`: `test.skip()` on "Hosted: email code on" (N1b);
  - `proof/00c-n8-port`: the planted listener step on 54324 plus the `ss -ltn` print, before the reference start (P1). This is a workflow edit, allowed on a proof branch only.
  - Tests first: none new. These are hosted plants of 1a's tests. N1a and N1b edit only `web/e2e/hosted/hosted.spec.ts` (tester, `test:`). **P1's planted step edits `.github/workflows/regression.yml`, which the tester may not edit** (tester role: no config outside the test paths, not even on a proof branch). **Decided (orchestrator, 2026-12-21): the builder commits the P1 plant (`build:` on `proof/00c-n8-port`).**
- [x] **4c · orchestrator · dispatch** `regression.yml -f target=dev` on each proof branch, one at a time (one lane). This uses the standing dev pre-approval. Tell Sankar to expect a failure email from N1a and N1b.
  - Tests first: none.
- [x] **4d · verifier · proof check.**
  - N1a: Playwright green, the row shows "missing — counted as failed", and the run is red at "Hosted-row gate".
  - N1b: 1 skipped, and the gate is red naming that row.
  - P1: the reserved-ports value is printed, the reference starts, and all 3 parity rows pass.
  - Each summary is committed byte for byte under `evidence/` **before** any re-run. Sankar's email arrival time for N1a is recorded. The proof branches are then deleted.
  - Tests first: none (hosted proofs of 1a's tests).

### Step 5 · G4 targets and prod smoke (FR-1, FR-3, FR-7 host; AC-1 harness part, AC-4) · build days 5–7 · **needs owner step A**
- [x] **5a · tester · `test:` (red).**
  - `fixtures/guard.spec.ts`: the pairing table with the real staging ref, the `guardDeployed` cases, run scope for `staging` and `prod`, the prod child runs, and FR-10 item 12. Item 13 is unchanged.
  - New `guards/parity-target.spec.ts`.
  - `playwright-projects.test.mjs`: the projects per target, the prod `--list`, the throws, and `globalTimeout`, plus FR-10 item 14.
  - `repo-config.test.mjs` FR-1 blocks, each with its negative control: triggers and the two crons, the target expression, the secret selection rule and placement, the Find the Preview step, the staging E2E env, `smoke_only`, the `prod-smoke` job, dev unchanged, the staging-constant equality across `guard.ts`, `row-counts.mjs` and (from step 6) `vercel.json`. Also FR-10 items 1–6 and 8.
  - The staging-host case for `row-counts.test.mjs`, if 3c left it out.

  Commit red with the reasons.
  - Tests first: these are the tests. Also in 5a (missing from the list above; in the Test strategy, FR-3):
    - smoke child runs in `guard.spec.ts`: under `E2E_TARGET=prod`, an `http:` base, a host that is neither `cc.pulsebay.in` nor `*.vercel.app`, or a missing `E2E_EXPECT_APP_ENV` → refused at load, 0 tests passed (gap 7). `E2E_EXPECT_APP_ENV=production` against a local `/build-target.json` saying `staging` → refused. The write listener's origin comes from that file;
    - `playwright-projects`: `local` or `dev` with `E2E_BASE_URL=https://pulsebay-cc-abc-team.vercel.app` → the config throws. `local` with `http://127.0.0.1:4173` → allowed (characterization);
    - pure cases on the exported SMTP guard (`hosted.spec.ts`) and the speed-data guard (FR-3.7, FR-3.8): dev and staging allowed; local and prod throw;
    - the static case that `fixtures.setup.ts` calls `guardDeployed` when `E2E_BASE_URL` is set and `guardBuild` otherwise.

    Red reasons:
    - `e2eTarget()` with `staging` throws today's "…run only with E2E_TARGET=local or dev…";
    - "guardDeployed is not a function" and "isHostedTarget is not a function". New interfaces are reached through the `as unknown as` pattern `guard.spec.ts` already uses, so `npm run typecheck` (which includes `web/e2e`) stays green and each case fails alone;
    - `--list` under `prod` shows every project;
    - "E2E_TARGET=prod needs E2E_BASE_URL" is not thrown;
    - `globalTimeout` is 12 for staging;
    - the smoke prod child runs pass tests instead of refusing;
    - parity reads `dev.txt` and says "dev" under staging;
    - repo-config finds no `staging`, `prod`, `smoke_only`, `prod-smoke` or Find the Preview;
    - every negative control flags its mutation (the control itself is green).

    Split so that no later step rewrites a 5a assertion:
    - `playwright-projects`' staging case asserts the exact list **without** `E2E_EXPECT_VERCEL_HEADERS` (guards, fixtures, auth, e2e, smoke, speed-data, hosted). The `csp` case with the flag is 7a's;
    - the staging-constant equality covers `guard.ts` ⇔ `row-counts.mjs` here. 6a adds the `vercel.json` leg.

    **FR-10 edits** (after the gate approves them): repo-config items 1–6 and 8, item 7's `smoke_only` half, and items 12, 14 and 16. Separate verifier red check: **kept** (5b).
- [x] **5b · verifier · red check.**
  - Each case fails for its stated reason: `staging` refused by `e2eTarget()`; `guardDeployed` missing; every project listed under prod; no `staging`, `prod`, `smoke_only` or `prod-smoke` in the workflow.
  - The negative controls flag their mutation.
  - Existing `guards/parity.spec.ts` cases still pass unchanged.
  - Tests first: none (the red check of 5a). `npm run typecheck` is green on the red commit.
- [x] **5c · tester · `test:` (harness, a separate commit).** FR-3.1–3.8:
  - `helpers/env.ts` (`staging`, `isHostedTarget`);
  - `fixtures/guard.ts` (the pairing, `guardDeployed`);
  - `fixtures.setup.ts` (`guardDeployed` when `E2E_BASE_URL` is set; the `regression@` snapshot on dev or staging);
  - `run-scope.teardown.ts`;
  - `playwright.config.ts` (prod: only `smoke`, no `webServer`, the throw; `csp` defined from step 7);
  - `smoke.spec.ts` (the origin from `/build-target.json`, `E2E_EXPECT_APP_ENV`, the prod host rule, the service-key refusal);
  - `helpers/parity.ts` (target file names and wording; dev byte-identical);
  - `hosted/hosted.spec.ts` (SMTP guard for dev or staging);
  - `speed/speed-data.setup.ts` (FR-10 item 16).
  - Tests first: 5a. This harness commit is tester code. It may change only the harness files listed here, not a 5a assertion (the verifier diffs it in 5e).
- [x] **5d · builder · `build:`.**
  - `regression.yml` per FR-1.1–1.6: the triggers and the staging cron `30 21 * * 2,6`; the target expression everywhere; `permissions` for the job; the secret selection rule; "Check `<target>` is up"; the parity outputs `<target>.txt` and `<target>.error.txt`; Find the Preview; Build (dev only); the row-count steps; the E2E env per target; Smoke under prod rules; the summary flags; the upload name; and the gate's `!smoke_only`.
  - The new `prod-smoke` job, with **no `secrets.` anywhere in it**.
  - In `scripts/row-counts.mjs`, the staging host if 3c left it out.
  - Builder files only.
  - Tests first: 5a.
- [x] **5e · verifier · green check.**
  - The local loop, and `npm run test:e2e:local` (local target unchanged; `guards` includes the new cases).
  - `git diff <5a>..<5c> -- <5a's files>` shows no change to any 5a assertion.
  - Secret placement read by eye as well as by repo-config: `grep -n 'secrets\.' .github/workflows/regression.yml`, with every hit in an allowed step and none in `prod-smoke`. `grep -rn 'PROD_' .github/workflows/` prints nothing.
  - The "Must not change" commands.
  - Tests first: none (the green check of 5a).

### Step 6 · G5 headers and CSP, report-only (FR-5, FR-6.1–6.6; AC-3 PR part) · build day 8 · **needs owner step A**
- [x] **6a · tester · `test:` (red).**
  - `guards/headers.spec.ts`: the passing set and every planted set.
  - The `smoke.spec.ts` cases: test 5 (Node `fetch`, `content-type` check) and the permanent listener self-test (routed page, report-only and enforced).
  - The `repo-config.test.mjs` `vercel.json` block: the rewrite and five headers byte-equal to today's (copied as literals **now**, before the builder edits the file), the CSP exactly FR-6.1 with the staging ref, and exactly one CSP key, `Content-Security-Policy-Report-Only` for now.
  - **T10 guard 2 (architect, 2026-12-21; spec FR-5 test hooks):** `vercel.json`'s `git` is exactly `{ "deploymentEnabled": { "vercel-production": false } }`, and there is no `ignoreCommand` key. Negative controls, each planted in a copy: `"main": false` added; an `ignoreCommand` added. Red reason: `vercel.json` has no `git` key. (The "no `ignoreCommand`" half passes today, as a guard.)

  Commit red.
  - Tests first: these are the tests. Red reasons:
    - `guards/headers.spec.ts`: each case fails with "Cannot find module" for `smoke/headers`. It uses a computed-path dynamic import, so typecheck stays green and each planted set is red on its own. The passing set also fails because `vercel.json` has no CSP to copy.
    - Smoke self-test: `window.__cspViolations` is undefined, so it expected 1 event per disposition and recorded none (no listener).
    - Smoke test 5 (only with `E2E_EXPECT_VERCEL_HEADERS=1`, as the spec names it): "checkSecurityHeaders is not a function".
    - repo-config `vercel.json` block: the rewrite and five-header byte literals pass today. They are characterization, captured before 6d. "Exactly one CSP key, value exactly FR-6.1 with the staging ref" is red: there is no CSP key.
    - The staging-constant equality gains the `vercel.json` `connect-src` leg. Red: no `connect-src`.
    - **Phase pairing, not a fixed key:** the key is `Content-Security-Policy-Report-Only` if and only if a workflow sets `E2E_CSP_REPORT_ONLY: "1"`. So 8b adds cases and never rewrites this one.
    - The listener goes in one module, `web/e2e/smoke/csp-listener.ts` (smoke still imports nothing from `helpers/` or `fixtures/`). 7a reuses it, so this self-test proves the code `csp` and `auth.setup.ts` use.

    Separate verifier red check: **kept** (6b).
- [x] **6b · verifier · red check.** `smoke/headers.ts` is missing; `vercel.json` has no CSP; smoke has no listener. Every planted set is red for that reason only.
  - Tests first: none (the red check of 6a).
- [x] **6c · tester · `test:` (harness, a separate commit).**
  - `web/e2e/smoke/headers.ts` (`checkSecurityHeaders`; imports nothing from `helpers/` or `fixtures/`);
  - the violation listener as an init script on every smoke test;
  - smoke test 5 (only with `E2E_EXPECT_VERCEL_HEADERS=1`);
  - the self-test.
  - Tests first: 6a. A harness commit: no 6a assertion changes.
- [x] **6d · builder · `build:`.**
  - `web/vercel.json`: add `Content-Security-Policy-Report-Only` with exactly FR-6.1's text, and the top-level `"git": { "deploymentEnabled": { "vercel-production": false } }` (T10 guard 2). The rewrite and the five headers stay byte-identical. No `ignoreCommand`.
  - `regression.yml`'s staging E2E env gains `E2E_CSP_REPORT_ONLY: "1"`.
  - Tests first: 6a.
- [x] **6e · verifier · green check.**
  - The local loop, including `test:smoke`: the self-test records exactly one event per disposition, and the runner build (no CSP) records none.
  - `npm run test:e2e:local`.
  - The 6a assertions are unchanged by 6c.
  - The "Must not change" commands.
  - Tests first: none (the green check of 6a). One negative control, run once: `cd web && E2E_EXPECT_VERCEL_HEADERS=1 npm run test:smoke` against `vite preview`. It must fail test 5 with the five missing-header lines and the CSP line (preview sends none), which proves test 5 isn't vacuous. The normal loop runs without the flag.

### Step 7 · G6 staging runs (AC-1, AC-3 staging part, AC-4 rehearsal) · build days 9–10 · **needs owner steps B, D, C, E**
- [x] **7.0 · FR-8 scratch `project_id` (spec FR-8 steps 2 and 4a; added by the architect 2026-12-22). Tester, then builder, then verifier, all before CP2 (7c).** It can run alongside 7a.
  - **7.0a · tester · `test:`.** The Test strategy's "Scratch `project_id`" cases in `tests/tools/local-e2e.test.mjs`, plus the three FR-6.4 characterization cases (orchestrator 6b follow-up). Red reasons:
    - the scratch-config case is red because `start` sees `project_id = "pulsebay-command-centre"`;
    - the three refusal (b) cases are red because the script starts anyway;
    - the "not refused" cases and the repo-config-unchanged case pass today. They guard the change.
  - **7.0b · verifier · separate red check** (the script stops and deletes Docker volumes, so it counts as risky). Exact red messages; the existing cases still green.
  - **7.0c · builder · `build:`.** `scripts/local-e2e.sh` only: step 2(b) and step 4a, plus the script's header comment. `supabase/config.toml` is not touched.
  - **7.0d · verifier · green check.** The local loop, then `npm run test:e2e:local` once, with `docker ps -a` and `docker volume ls` filtered to `pulsebay-command-centre` recorded before and after (identical), and no `pulsebay-cc-local-e2e` name left afterwards. Until 7.0d passes, agents run one local stack at a time and never leave a stopped stack with kept volumes.
- [x] **7a · tester · `test:`.**
  - New `web/e2e/csp/csp.spec.ts` (FR-6.7): the real-header self-check first, then the read-only route tests with the write listener, and the landlord `/` check. It is wired as the `csp` project in `playwright.config.ts` (depends on `auth`; only staging with `E2E_EXPECT_VERCEL_HEADERS=1`).
  - The `playwright-projects` case for `csp`.
  - **AC check gap 2:** when `E2E_EXPECT_VERCEL_HEADERS=1`, the `auth` setup also records `securitypolicyviolation` events during the authenticator enrol screen and fails on any. That screen is where the QR `data:` image appears, so `img-src data:` is proven by CI, not only by C1. The assertion is new; existing `auth.setup.ts` assertions stay unchanged.
  - Red proof: the `--list` case is red before the project exists. The csp self-check's red proof is its own planted inline script (spec Risks).
  - Tests first: these are the tests. Red reasons:
    - `playwright-projects`: "`staging` with `E2E_EXPECT_VERCEL_HEADERS=1` lists `csp` (once)" is red because no `csp` project exists. "`dev` with the flag, `local` and `prod` never list `csp`" passes today and guards the harness change. 5a's staging case without the flag is not touched.
    - `csp.spec.ts` runs only on staging, so it has no PR red. Its first test, the self-check, plants an inline script and fails if no event is recorded, so a silent listener can't pass. Seen live in S1 (`report`) and S2 (`enforce`).
    - P2, the `auth.setup.ts` enrol-screen case:
      - the listener comes from 6a's `smoke/csp-listener.ts`, installed with `page.addInitScript` before the enrol page opens (the architect's first condition). That module is proven red-and-green on every PR by smoke's self-test;
      - `img[alt="QR code for your authenticator app"]` must have `naturalWidth > 0` on every target (the second condition). It passes locally today, so it's a guard, not red proof; a CSP-blocked QR fails it on S2;
      - every existing `auth.setup.ts` assertion stays byte-identical (the verifier diffs it).
    - No separate verifier red check: the CSP checker's red check was 6b. 7b plus S1 confirm.
- [x] **7b · verifier · local green.** The local loop and `npm run test:e2e:local`. Locally `csp` isn't defined, so the only proof of the self-check is S1.
  - Tests first: none (the green check of 7a; the `--list` case red in 7a's body is now green).
- [x] **7c · orchestrator · CP2 and S1.**
  - Push. The push also triggers Vercel's Preview of the branch head.
  - Full green PR run (CP2).
  - Then `gh workflow run regression.yml --ref feat/00c-staging-and-release-path -f target=staging`. Claude may dispatch staging (intent Q4). Hook R12 allows it.
  - **Pre-merge S1 runs on the branch head, not `main`** (AC check gap 1). The Preview of that commit is built by Vercel with the Preview env vars (staging), so it is the same deployment shape as `main`'s.
  - **Precondition (architect, Stage 3a):** staging's migrations must equal the tested commit's `supabase/migrations/`. 00c adds none. But if `main` has gained migrations since owner step B (05 holds the schema lock), and this branch has been rebased onto them, Sankar first runs the spec's "Later releases update staging" sequence. Otherwise parity row 1 fails for a reason that isn't 00c's. The orchestrator compares `ls supabase/migrations` at the branch head with what step B pushed before dispatching.
  - **D1 (architect, Stage 3a): a dev dispatch on the branch head, after CP2 and before S1:** `gh workflow run regression.yml --ref feat/00c-staging-and-release-path -f target=dev`. Step 5d rewrites the dev job (target expression, secret selection, `<target>.txt` names, the gate), and repo-config checks only its text. D1 proves the dev nightly still runs green with its fixed interface before the merge makes it the 02:00 job.
  - Tests first: none new. D1 runs 1a's and 5a's assertions live on dev. S1 is the first live run of 5a, 6a and 7a on staging.
- [x] **7d · verifier · D1 and S1 checks.** **D1:**
  - green;
  - the 11 dev row names unchanged;
  - "Hosted-row gate: 11 of 11 rows passed";
  - parity read from `dev.txt`;
  - artifact `regression-evidence-dev`;
  - summary committed.

  **S1:** every AC-1 condition, except that "Tested commit" is the branch head:
  - Base URL is a `*.vercel.app` URL;
  - every suite row passes, including `csp`, `speed-data` and `hosted`;
  - all 11 hosted rows pass;
  - parity reads "N of N migrations", with 0 differences in rows 2 and 3;
  - both speed medians are under 3,000 ms;
  - run scope ok, and the gate passes;
  - the `csp` self-check reports disposition `report`;
  - 0 violation events elsewhere.

  The summary is committed byte for byte as `evidence/staging-<run>-attempt-<n>-summary.md` before any re-run.
  - **A first-run failure** follows the bounded-retry rule per cause:
    - an app or workflow defect → builder;
    - a harness defect → tester;
    - a staging set-up gap → Sankar (an owner step re-done; Claude never touches staging);
    - a CSP finding → architect (never `'unsafe-inline'` without Sankar's OK);
    - speed ≥ 3 s → architect, then Sankar decides (00b rule).
  - Tests first: none (hosted proof). A harness defect found here goes back to the tester as a failing case first, which stays in the suite.
- [x] **7c-fix · S1 attempt 1: guards on staging have no `web/dist` (architect, 2026-12-23; workflow defect).** See the session-log entry "architect · 00c S1 guard failures on staging".
  - **7c-fix-a · tester · `test:`.** `tests/hooks/repo-config.test.mjs` and `tests/hooks/fixtures/regression-fr1.yml` only:
    - FR-1.3 step matrix: a new step `Build for the guards` runs on the staging nightly and the staging dispatch, and on no other run (not dev, not staging `smoke_only`, not a dev `smoke_only` dispatch). `Build` stays dev only. Order: after `Build`, before `Row counts before`.
    - Its shape: `working-directory: web`; `run: npm run build`; env exactly `VITE_SUPABASE_URL: http://127.0.0.1:9`, `VITE_SUPABASE_ANON_KEY: guards-only-not-a-key`, `VITE_APP_ENV: dev` (quoted or not); no `secrets.` and no `${{` in the step at all.
    - Negative controls (each flagged): the step removed; its `if` dropped (runs on dev); it runs on staging `smoke_only`; `VITE_SUPABASE_URL` set from the selection rule (staging or dev secret); `VITE_SUPABASE_URL` any other literal (e.g. the staging host); an extra env key; `Build`'s `if` dropped (the existing "Build on staging too" control stays as it is).
    - The FR-1 fixture gains the step, so "regression-fr1.yml passes every FR-1 check" stays green. No existing assertion changes or is removed.
    - Red (exact, on the real `regression.yml`): `staging nightly: step "Build for the guards" does not run`, `staging dispatch: step "Build for the guards" does not run` and `steps not found: Build for the guards` (the tester records the exact strings as built); every other repo-config case still green.
  - **7c-fix-b · builder · `build:`.** `.github/workflows/regression.yml` only: add the step after `Build`, `if: ${{ env.TARGET == 'staging' && !inputs.smoke_only }}`, with exactly the shape above, and a comment: "Staging: a secret-free build pointed at a closed local port, only so the guards' child runs have a web/dist to serve. The suites test the Preview: with E2E_BASE_URL set there is no webServer and guardBuild refuses." Update the header comment's dev/staging lines to match. No other change.
  - **7c-fix-c · verifier · green check (no separate red check: no secret, RLS or grant changes, and the failure is reproduced below).**
    - Local reproduction of the cause: `rm -rf web/dist`, then the guards project with `E2E_TARGET=local` → exactly 3 failures, `guard.spec.ts:600` (fixtures, smoke) "Timed out waiting 60000ms from config.webServer" and `guard.spec.ts:1464` "Email me a code" not visible. Then `VITE_SUPABASE_URL=http://127.0.0.1:9 VITE_SUPABASE_ANON_KEY=guards-only-not-a-key VITE_APP_ENV=dev npm run build` and the guards project again → all green (482/482). Restore a normal build afterwards.
    - `test:hooks` green (the new count recorded); lint, typecheck, `npm test`, build.
    - `git diff` 7c-fix-b touches only `regression.yml`; the three guard tests and `playwright.config.ts` are byte-identical.
  - Then S1 attempt 2 (7c), after Sankar's set-up fix for `regression@pulsebay.in`. Live proof: in the staging run the 3 guards pass, `fixtures.setup.ts` reads `<Preview>/build-target.json` (guardDeployed), and the summary's Base URL is the Preview.
- [x] **7e · orchestrator, then verifier · R1 rehearsal.**
  - **Runs after 8e (S2 green, CSP enforced on the branch head's Preview)**, per the orchestrator's 2026-12-22 decision (option a) and 7e-fix below. Attempt 1 (run 51305158485) ran in phase 1 and failed only on that; its summary stays as committed evidence. Attempt 2 is a new dispatch, not a re-run.
  - Tell Sankar the time first: he must not use staging for about 6 minutes (spec Risks).
  - Dispatch `-f target=staging -f smoke_only=true` on the branch.
  - The verifier checks: green; the log line exactly "Row counts: 0 rows created or removed (10 tables)"; the smoke step's env names hold no secret.
  - Summary committed.
  - Tests first: none (hosted proof of 3b's `row-counts` tests and 5a's `smoke_only` and `prod-smoke` blocks).
- [x] **7e-fix · R1 attempt 1: the rehearsal ran in phase 1 (architect, 2026-12-23; a sequencing slip, not a code defect).** See the session-log entry "architect · 00c R1 smoke CSP disposition".
  - **Disposition: no code or test change. R1 moves after 8e** (7e above). "Smoke under prod rules" correctly expects the enforced header: it is `prod-smoke`'s step with only the URL and the app env swapped (FR-1.3.10, asserted env-for-env by repo-config), and prod will only ever serve the enforced key (8c lands before the merge, and prod isn't live until R1a). Staging still sends `-Report-Only` until 8c, so a phase-1 rehearsal is bound to fail test 5, exactly as the 6a/6c entries predicted.
  - Rejected: (b) a staging-only `E2E_CSP_REPORT_ONLY` on "Smoke under prod rules". It bends the FR-1.3.10 equality check, makes the rehearsal prove a shape `prod-smoke` never has, and 8b/8c would delete it a day later (three roles, a push and Actions minutes for a temporary line). (c) skipping test 5 on the rehearsal weakens a test: not allowed.
  - Step 8 already flips everything together: 8c removes `E2E_CSP_REPORT_ONLY` from the shared E2E step (the only place it is set) and renames the `vercel.json` key; 8b's "no workflow sets `E2E_CSP_REPORT_ONLY`" case keeps it gone. After 8c the full-suite step, "Smoke under prod rules" and `prod-smoke` all expect enforced. `prod-smoke` needs no change: it expects enforced today and that is right for prod.
  - **7e-fix-a · tester:** none. No assertion is wrong; repo-config, `smoke.spec.ts` and the FR-1 fixture stay as they are.
  - **7e-fix-b · builder:** none. `regression.yml` is unchanged.
  - **7e-fix-c · verifier · read-only confirmation (no separate red check: low risk, nothing changes).**
    - From run 51305158485's log and committed summary: the only failure is `smoke.spec.ts:317` test 5, with exactly `Content-Security-Policy: missing (Content-Security-Policy-Report-Only is set instead)` on /, /leads and /build-target.json and no other header problem; smoke otherwise 7 passed, 1 skipped (`/portal`); 0 CSP violation events in the other smoke tests; "Row counts before" read 10 tables; the "Smoke under prod rules" env names are `CI`, `E2E_TARGET`, `E2E_BASE_URL`, `E2E_EXPECT_VERCEL_HEADERS`, `E2E_EXPECT_APP_ENV`, with no secret.
    - Local proof that the line is the expected phase-1 refusal: the `guards` project's existing case "report-only present when enforced is expected" (`guards/headers.spec.ts:164`) passes; it asserts that same line.
    - Ticks 7e-fix. R1 attempt 2 then runs at 7e's new place, after 8e.

### Step 8 · G7 phase 2 (enforced CSP) and docs (AC-3 enforced, AC-7) · build days 10–11 · **needs Sankar's C1 click-through**
- [x] **8a · Sankar · C1 click-through.** On the staging alias, with the browser console open, follow FR-6.3's route list (sign in; set up an authenticator on a fresh invite; Home; Leads; one lead; Enquiries; Approvals; Team; each Settings tab). He reports "no CSP message", or pastes the console lines (they hold no secrets). The orchestrator writes `evidence/csp-click-through-<date>.md`. Any CSP line goes to the architect before 8b.
  - Tests first: none (an owner step).
- [x] **8b · tester · `test:` (red).** In `repo-config.test.mjs`:
  - no workflow sets `E2E_CSP_REPORT_ONLY`;
  - the CSP key is `Content-Security-Policy`;
  - the AC-7 blocks: FR-10 items 10 and 11 (the releases README sentence gone, step 2 names `../pulsebay-cc-staging`, `target=staging` and the Preview URL, step 7 has the `gh workflow run … -f target=prod` command, and the README Vercel section says `vercel-production`);
  - item 9 if it isn't already covered by step 1's N7 block.

  Commit red.
  - Tests first: these are the tests. Red reasons:
    - "no workflow sets `E2E_CSP_REPORT_ONLY`": `regression.yml` still sets `"1"`;
    - "the CSP key is `Content-Security-Policy`": the key is still `-Report-Only`. Once 8c drops the flag, 6a's pairing case also forces the rename, so 6a is not rewritten;
    - FR-10 item 10, three cases replacing the old one: the sentence "No release is possible until staging exists (00b)." is still present; step 2 lacks `../pulsebay-cc-staging`, `target=staging` and the Preview URL; step 7 lacks `gh workflow run regression.yml --ref main -f target=prod`;
    - FR-10 item 11 (reworded by the architect, 2026-12-21, T10): the README "### 4. Vercel, DNS and SES" section lacks `vercel-production`, "never pushed" (the branch exists at a fixed commit; the old "never be created" is superseded), and the Production env vars and the Ignored Build Step → Automatic change waiting for R1a;
    - AC-7's new line: `sdlc/releases/README.md` step 6 lists the Production env vars, the prod CSP host and Ignored Build Step → Automatic before the promote;
    - item 9 is already replaced by 1a's N7 block, so there is nothing here.

    Separate red check: **recommended** for the two CSP cases only (enforcing the CSP is security work; same rule as 6b, one `node --test` command). The AC-7 docs cases go by the tester's red messages.
- [x] **8c · builder · `build:`.**
  - `web/vercel.json`: the header key renamed to `Content-Security-Policy`, with the value unchanged.
  - `regression.yml`: `E2E_CSP_REPORT_ONLY` removed.
  - `README.md`: Vercel per T1 and step D, staging, the nightly lanes, `npm run test:e2e:local`.
  - `sdlc/releases/README.md` per AC-7, including "set the Production env vars, add the prod host to the CSP and set the Ignored Build Step to Automatic before the first promote; check `vercel-production` is still at its recorded commit and still Vercel's production branch" (spec T10, proposed architecture change 3).
  - Tests first: 8b.
- [x] **8d · verifier · local green.** The local loop, `npm run test:e2e:local` and the "Must not change" commands.
  - Tests first: none (the green check of 8b).
- [x] **8e · orchestrator, then verifier · S2.**
  - Push, then dispatch `target=staging` on the branch head.
  - The verifier checks S1's conditions again, with the `csp` self-check reporting `enforce`, `window.__cspProbe` undefined and 0 violation events.
  - The P2 enrol-screen case passes with the QR image loaded under the enforced header.
  - Summary committed.
  - Then 7e (R1 attempt 2, `smoke_only`) on the same head, once S2 is green (7e-fix).
  - Tests first: none (hosted proof).
- [x] **8f · orchestrator, then architect · architecture.md.**
  - After Sankar merges `docs/04-closeout`, the orchestrator rebases this branch on `origin/main` and the verifier re-runs the local loop.
  - Then the architect applies spec "Proposed architecture changes" 1–6 to `sdlc/product/architecture.md`, with the Q-A outcome filled into the decision row and decision-log rows dated "at merge". Commit `arch:`.
  - Item 7 (CLAUDE.md) is **not** applied here (step 10d).
  - Tests first: none (docs; no test reads architecture.md).

### Step 9 · Evidence, review and merge · build days 11–12
- [x] **9a · orchestrator · CP3.** Push and wait for a full green PR run on the last code commit.
  - Tests first: none.
- [x] **9b · verifier · evidence.**
  - The AC → test → result table (Proof of done below), with run URLs.
  - AC-8: the median of the last 3 `code=true` PR runs is 10:00 or less.
  - Every cited run has its summary in `evidence/`.
  - `git diff origin/main...HEAD` shows no removed `expect`, `assert`, `ok` or `test(` in any existing test file, except the FR-10 items.
  - The "Must not change" commands.
  - The table goes into the PR body.
  - Tests first: none (evidence). The removed-assertion grep is the check that no existing test was weakened.
- [x] **9c · reviewer · Stage 5.** A security pass over:
  - secret placement in `regression.yml` (FR-1.4) and the `prod-smoke` job;
  - hook R12 and the `vercel-production` mirror, looking for bypasses (a new one gets a hook test and a fix, or a known-debt line);
  - the CSP text;
  - `find-preview.mjs` and `row-counts.mjs` token handling;
  - masking;
  - the proof branches being gone.

  Then: the builder fixes Important code findings, the tester fixes test gaps, and the verifier re-runs the local loop.
  - Tests first: per finding. A code finding gets a failing case first, which stays in the suite:
    - a hook bypass → a red block case in `production-gate.test.mjs`, verifier red check;
    - a secret or host-rule gap → a repo-config, `row-counts` or `find-preview` case, verifier red check;
    - a CSP gap → a planted set in `headers.spec.ts`.

    Then the builder fixes it. A docs-only finding needs none.
- [x] **9c-fix · Stage 5 I1 with N1 and N2 (architect, 2026-12-23).** See the session-log entry "architect · 00c 9c-fix decisions". Security work: tester first, a separate verifier red check, then the builder.
  - **The rule (one, in three places).** A Preview is `https://<label>-pulsebay-ai.vercel.app` with `<label>` matching `[a-z0-9][a-z0-9-]*`, lower case, nothing after the host but an optional `/`. `find-preview.mjs` tests the **raw** `environment_url` against `^https://[a-z0-9][a-z0-9-]*-pulsebay-ai\.vercel\.app/?$` and emits `new URL(raw).origin`; `guard.ts` (`isDeployedHostAllowed`, staging) and smoke's prod host rule test the parsed hostname against `^[a-z0-9][a-z0-9-]*-pulsebay-ai\.vercel\.app$`. Every Preview URL this repo has had matches (21 success statuses read 2026-12-23, all `https://pulsebay-<9>-pulsebay-ai.vercel.app`), and so does the `main` alias `pulsebay-cc-git-main-pulsebay-ai.vercel.app`.
  - **Trust:** `find-preview.mjs` ignores any deployment and any status whose `creator.login` isn't exactly `vercel[bot]`, before choosing the newest status (all 21 real ones are `vercel[bot]`).
  - **9c-fix-a · tester · `test:` (red).** Tests first, exactly:
    - `tests/tools/find-preview.test.mjs`, new describe "find-preview: Stage 5 URL shape, creator and output" (every case uses a `vercel[bot]` Preview deployment unless it says otherwise):
      - refused (a `success` status with this `environment_url` → not success, keeps polling, times out with the exact timeout line; `--out` not written; `$GITHUB_OUTPUT` byte-identical to its earlier content; no stdout or stderr line starts with `::`; no output contains `$(`, a backtick or `evil`): `https://pulsebay-abc123def-pulsebay-ai.vercel.app/"$(id)"`; `…vercel.app/$(id)`; ``…vercel.app/`id` ``; `…vercel.app/` + newline + `url=https://evil.example.test`; `…vercel.app` + trailing newline; `…vercel.app/path`, `…/?x=1`, `…/#x`; `https://PULSEBAY-ABC123DEF-PULSEBAY-AI.vercel.app`; `https://pulsebay-cc-git-feat-example-branch-example-team.vercel.app` (another team); `https://pulsebay-ai.vercel.app`; `https://-pulsebay-ai.vercel.app`; `https://pulsebay-abc123def-pulsebay-ai.vercel.app.example.test`;
      - accepted: `https://pulsebay-abc123def-pulsebay-ai.vercel.app/` → stdout's last line, the `--out` file and `$GITHUB_OUTPUT` hold exactly the origin without the slash (`url=https://pulsebay-abc123def-pulsebay-ai.vercel.app\n`); `https://pulsebay-cc-git-main-pulsebay-ai.vercel.app` → accepted as is;
      - creator: a newer `success` by `octocat` (type `User`) with `https://evil-pulsebay-ai.vercel.app` over an older `vercel[bot]` success → the older URL is written; only a `success` by `github-actions[bot]` → never picked, times out; a newer `failure` by `octocat` over an older `vercel[bot]` success → exit 0 with the success; a status with no `creator` → ignored; a Preview deployment created by `octocat` with a `vercel[bot]` success → not picked, times out;
      - printing: environment `"Preview\n::error::forged"` (pending, then nothing) and state `"pending\n::warning::forged"` → no stdout or stderr line starts with `::`; the state prints as `unknown`;
      - FR-10 item 17: `PREVIEW_URL` becomes `https://pulsebay-abc123def-pulsebay-ai.vercel.app`; both `fixtures/github/*.json` get `creator: { login: "vercel[bot]", type: "Bot" }`; no existing assertion changes.
    - `tests/hooks/repo-config.test.mjs`:
      - new: "no `${{` inside any `run:` in any `.github/workflows/*.yml`" (inline, `|` and `>-` blocks). Negative controls on a correct in-memory copy, each flagged: `${{ steps.preview.outputs.url }}` back in a Summary `>-` line; `${{ env.TARGET }}` in a `run: |` line; an inline `run: echo ${{ inputs.target }}`. Positive controls, not flagged: `${{` in a step `name:`, `if:`, `env:` and `with:`. Today only the two Summary steps in `regression.yml` contain one (checked 2026-12-23; `ci.yml` has none), so the red lists exactly those two;
      - FR-10 item 20 (rewrites item 7's `--base-url` check, equally strict): `--base-url "$SUMMARY_BASE_URL"`, and the step env `SUMMARY_BASE_URL` renders to the Preview URL on staging and `http://127.0.0.1:4173` on dev, on both Summary steps. Controls: the env key missing; the URL as a literal; set from a secret;
      - N1, in the FR-1.3 step matrix: the `supabase/setup-cli` step (by `uses:`), "Start reference Supabase (background)", "Wait for reference Supabase" and "Parity manifests" run on every non-prod run except staging `smoke_only` (the dev dispatch with `smoke_only` still runs them). Controls: each one's `if` dropped; each with `if: ${{ !inputs.smoke_only }}`;
      - N1: on staging `smoke_only`, no running step's env names `STAGING_PARITY_DB_URL` or `DEV_PARITY_DB_URL`;
      - the host rule appears once in each of `scripts/find-preview.mjs`, `web/e2e/fixtures/guard.ts` and `web/e2e/smoke/smoke.spec.ts` (`-pulsebay-ai\.vercel\.app`), and none of them still has `endsWith(".vercel.app")` (like the staging-constant check);
      - `tests/hooks/fixtures/regression-fr1.yml` follows the new shape, so "regression-fr1.yml passes every FR-1 check" stays green.
    - `web/e2e/fixtures/guard.spec.ts` (FR-10 item 18): `PREVIEW_URL_EXAMPLE` becomes `https://pulsebay-abc123def-pulsebay-ai.vercel.app`; `isDeployedHostAllowed` rows `https://pulsebay-cc-git-feat-00c-team.vercel.app` and `https://pulsebay-cc-abc-team.vercel.app` → staging `false`; new `true` row for the `main` alias; new `false` rows `https://pulsebay-ai.vercel.app`, `https://evil.vercel.app`, `https://x-pulsebay-ai.vercel.app.example.test`; `PROD_HOST_REFUSED` and the staging refusal name `https://*-pulsebay-ai.vercel.app`; a prod child run with `https://pulsebay-cc-abc-team.vercel.app` is refused with `PROD_HOST_REFUSED`. `tests/tools/playwright-projects.test.mjs`'s `PREVIEW` moves the same way only if a host rule reads it.
    - Red (the tester records the exact strings): the find-preview shape, creator and printing cases; the repo-config `${{`-in-run case (two Summary steps), item 20, the N1 matrix and secret cases, the host-rule consistency case; the guard.spec `-team` rows and refusal texts. Every other case still green.
  - **9c-fix-b · tester · `test:` (harness, a separate commit).** `web/e2e/fixtures/guard.ts` (staging arm and refusal text) and `web/e2e/smoke/smoke.spec.ts` (host rule and `PROD_HOST_REFUSED`, FR-3.5) only. Then guards and smoke are green locally; the find-preview and workflow cases stay red for the builder.
  - **9c-fix-c · verifier · separate red check** (security; on the 9c-fix-a commit in a scratch worktree): each new case fails for the reason above and no other; every existing case passes; the `${{`-in-run case names exactly the two Summary steps.
  - **9c-fix-d · builder · `build:`.** `scripts/find-preview.mjs` and `.github/workflows/regression.yml` only:
    - find-preview: the creator filter; the raw-string rule; emit the origin (stdout, `--out`, `url=`); environment printed through `JSON.stringify`, state only from GitHub's list (`error`, `failure`, `inactive`, `in_progress`, `queued`, `pending`, `success`), else `unknown`; the "ignored" line says `https://*-pulsebay-ai.vercel.app`; header comment to match;
    - regression.yml: both Summary steps take `env: SUMMARY_BASE_URL:` (`${{ steps.preview.outputs.url || 'http://127.0.0.1:4173' }}` and `${{ steps.preview.outputs.url }}`) and `--base-url "$SUMMARY_BASE_URL"`; setup-cli, "Start reference Supabase (background)", "Wait for reference Supabase" and "Parity manifests" get `if: ${{ !(env.TARGET == 'staging' && inputs.smoke_only) }}`; the header comment's `smoke_only` line says it skips the reference stack, parity, the builds and the full suite. No other change.
    - Tests first: 9c-fix-a.
  - **9c-fix-e · verifier · green check.** The local loop (lint, typecheck, `npm test`, `test:hooks` with the new count, `test:db` ≥ 897 ending "every migration ran a second time without error", build) and `npm run test:e2e:local`; the "Must not change" commands; 9c-fix-d touches only the two files; 9c-fix-b touches only `guard.ts` and `smoke.spec.ts`.
  - Then 9d.
- [x] **9d · orchestrator · CP4 and the merge request.** A final full green PR run on the last commit. If a code file changed after S2, the verifier decides whether S2 is still valid: only workflow or `vercel.json` changes force a new staging dispatch. **Sankar merges.**
  - 9c-fix changes `regression.yml`, so S2 and R1 are re-proved on the 9c-fix head, one at a time (one lane), after CP4: **S2b** `-f target=staging` (S2's conditions; plus the "Find the Preview" log's last line is an origin matching the rule and equals the summary's Base URL, and the Summary step's log shows `SUMMARY_BASE_URL` in its env) and then **R1b** `-f target=staging -f smoke_only=true` (R1's conditions; plus setup-cli, the reference start and wait and "Parity manifests" show as skipped, and no step's env shows a `*_PARITY_DB_URL`). Tell Sankar the R1b time first (spec Risks). Each summary is committed byte for byte before any re-run.
  - The orchestrator fixes I2 first: PR #19's title (no "draft, in progress") and the AC table in the body.
  - Tests first: none.

### Step 10 · After merge, on `main` (not builder work)
- [x] **10a · orchestrator · V1 (AC-2).** The merge itself moves `main`, so wait about 5 minutes for Vercel's build of the merge commit, then:
  ```bash
  gh api repos/pulsebayai/pulsebay-command-centre/deployments --paginate --jq '[.[].environment] | group_by(.) | map({env: .[0], n: length})'
  ```
  **Pass (AC-2 as amended by T10):**
  - every `^Production` entry is for D4's first-deployment commit, and its newest status is not `success`. Read it with `gh api repos/pulsebayai/pulsebay-command-centre/deployments --paginate --jq '.[] | select(.environment|test("^Production")) | {id, sha, environment}'`, then each one's `/statuses?per_page=1`;
  - `git ls-remote origin vercel-production` equals D4's commit;
  - Sankar describes Vercel's Deployments list ("one Production · Canceled, the first; every other entry Preview"), the production branch (`vercel-production`) and the Ignored Build Step (still the guard).

  All of it goes into `evidence/no-production-<date>.md` (environments, SHAs and states only; no URLs) from the orchestrator, in the docs PR (10d).
  - Tests first: none (hosted evidence for AC-2; 2a's hook cases are the PR-level test).
- [x] **10b · orchestrator, then verifier · S3 (AC-1 as literally written).** Same migration precondition as 7c: if `main` holds migrations that staging doesn't (for example 05 merged first), Sankar runs the staging update sequence first. Dispatch `target=staging` on `main`. The Preview is the merge commit's, so "Tested commit" is the `main` SHA. The verifier checks every AC-1 condition, and the summary goes in the docs PR. Later scheduled runs (Wednesday and Sunday, 03:00 IST) are then the standing evidence.
  - Tests first: none (hosted proof; same precondition as 7c).
- [x] **10c · verifier · the first dev nightly after merge and the email recipient.**
  - The dev nightly is green with the 11 rows unchanged, "Hosted-row gate: 11 of 11 rows passed", and the artifact named `regression-evidence-dev`.
  - `git log -L '/cron:/,+1:.github/workflows/regression.yml' -1 origin/main` shows Sankar's identity, so he stays the email recipient (spec, Backward compatibility).
  - Tests first: none.
- [x] **10d · orchestrator · docs PR on `main` (Sankar OKs the merge).**
  - roadmap.md: 00c shipped; architecture lock released; 00c's row notes that Sentry moved out (Q6 a) and that N8 and the Node-24 bumps were added; a "Later" line "error monitoring (prod included), decided before R1b".
  - The CLAUDE.md e2e verification line (spec, proposed change 7) is proposed to Sankar in the PR body. It is applied only with his explicit OK, because CLAUDE.md is an oversight file.
  - The 10a, 10b and 10c evidence, and the final session log.
  - architecture.md: the decision-log cells dated "at merge" get the merge date (Stage 5 N4).
  - Tests first: none. Docs and evidence on `main`, with no change to a test path; no test reads roadmap.md or CLAUDE.md.

**Step count:** 10 steps and 44 sub-steps:
- 7 owner actions on Sankar's critical path: A, B, D, C, E, C1 and the merge, plus the `docs/04-closeout` merge;
- 4 PR checkpoints (CP1–CP4);
- 7 hosted proof dispatches before merge (N1a, N1b, P1, D1, S1, R1, S2), plus any re-runs;
- 1 hosted dispatch after merge (S3).

## Decisions (technical, under Sankar's standing pre-approval)
- **P1 (AC check gap 1)** The pre-merge staging proofs (S1, R1 and S2) run on the **branch head's** Preview, because `regression.yml`'s staging support exists only on the branch until merge. AC-1's "checked-out `main` SHA" is met after merge by S3 (10b). The orchestrator records this as a deviation from AC-1's wording, not its intent: the Preview shape and the env vars are identical.
- **P2 (AC check gap 2)** `auth.setup.ts` gains a staging-only CSP violation assertion on the enrol screen (step 7a). Without it, `img-src data:` (the QR code) is proven only by Sankar's click-through, because the `csp` project never opens an enrol screen.
  - *Architect, Stage 3a: accepted.* The addition is additive in a tester-owned set-up file, not under `web/e2e/specs/`, so the "Must not change" command stays as written.
  - Two conditions:
    - the listener is installed as an init script before the enrol page opens;
    - the case also asserts that the QR `<img>` has loaded (`naturalWidth > 0`), so a blocked image can't pass by firing no event.
- **P3** The `row-counts.mjs` staging host may slip from step 3 to step 5 if owner step A is late. This keeps G3 free of owner dependencies.
- **P4** Equally strict rewrites of existing tests (the 16 FR-10 items) are technical decisions under the 2026-12-08 pre-approval (MEMORY: technical pre-approval). They are reported to Sankar, not gated. Under Q-A (a), the `team.spec.ts` change is the same kind.

- **P5 (Stage 5 I1, N2; architect 2026-12-23)** One Preview rule in `find-preview.mjs`, `guard.ts` and smoke: an exact `https://*-pulsebay-ai.vercel.app` origin, trusted only from `vercel[bot]` records; no `${{ }}` in any workflow `run:` (step 9c-fix).
- **P6 (Stage 5 N1)** A staging `smoke_only` run skips setup-cli, the reference stack and the parity step: it never reads a parity URL, and the header comment becomes true. Proved by R1b.
- **P7 (Stage 5 N3)** Accepted, not masked: smoke's `supabase-origin` annotation names the target's Supabase origin (staging's ref) in the report. The origin is public in every deployment's CSP header, bundle and `/build-target.json`, and holds no key or data.
- **P8 (Stage 5 N5)** Accepted limit: the rehearsal's row counts cover the 9 `service_role`-readable tables plus auth users; other tables show only through `audit_events` and smoke's write-request listener. Recorded in spec FR-7 and architecture.md known debt. N4 (dates "at merge") is done in 10d.

## If Q-A is (a) (Preview protection kept on)
- **Owner:** D2 keeps Standard Protection and adds the "Protection Bypass for Automation" secret. E adds `gh secret set VERCEL_AUTOMATION_BYPASS_SECRET`.
- **Step 5 gains:**
  - 5a: the tester's bypass cases (the `vercel-bypass` setup project; the listener proving the header and the `_vercel_jwt` cookie never reach the Supabase origin; `playwright-projects` listing `vercel-bypass` only on staging; repo-config: the secret only in the staging E2E step, never in `prod-smoke`);
  - 5c: `fixtures/bypass.ts`, the cookie in every saved sign-in, and the `specs/team.spec.ts:180` change (an existing journey; an equally strict rewrite, logged per P4);
  - 5d: the secret in the staging E2E step's env.
- **Step 7e changes:** the rehearsal can't reach a protected Preview without the bypass. Its "no secret in the smoke step" check would then fail. This goes to the architect **before step 5** (`Blocked - needs architect`). The options are a bypass-only exception in the rehearsal step, or running the rehearsal against an unprotected deployment.
- **The "Must not change" command** allows `web/e2e/specs/team.spec.ts`.
- **Estimate:** about +1 build day (9.5 instead of 8.5).

## Risks (with rollback)
| Risk | Effect | Mitigation | Rollback |
|---|---|---|---|
| Owner steps A–E land late | G4–G7 wait | G1–G3 and CP1's dev proofs first; A is 15 minutes and is asked for on day 1 | none needed; the schedule moves |
| The first staging run fails on set-up (Auth, SMTP, `parity_reader`, Max rows) | S1 red | the verifier names the owner step; Sankar re-does it; Claude has no staging access by design (hook) | none; staging holds only made-up data |
| A CSP finding in report-only | S1 or C1 shows a violation | to the architect; the policy changes test first; never `'unsafe-inline'` without Sankar | report-only can't break staging; after phase 2, revert the key rename commit (one line) |
| N1 gate turns the dev nightly red after merge on an existing flaky hosted row | a red nightly and an email | intended behaviour; a real flake goes to the tester as a defect, never retried into green | revert the gate step commit on a branch, with Sankar's merge OK |
| A Node-24 action major changes the `download-artifact` folder layout | the PR summary job fails at CP1 | CP1 catches it; the paths in `ci.yml` change, the summary test doesn't | revert the bump for that action only |
| A Vercel setting drifts (production branch, Ignored Build Step, protection, Toolbar), or `vercel-production` is pushed or deleted | an accidental Production deployment, or a CSP violation from `vercel.live` | T10's three guards (hook; `git.deploymentEnabled` in the repo; the Ignored Build Step until R1a); V1 at 10a; the release checklist line (spec Risks); `vercel promote` blocked for Claude; no Vercel login in Claude's shell after D7 (Q-D) | Sankar deletes the Production deployment (never the cancelled first one), resets the branch setting, and re-creates `vercel-production` at its recorded commit |
| A concurrent merge from 05–07 touches `smoke.spec.ts`, `playwright.config.ts`, `guard.ts`, `repo-config.test.mjs` or `regression.yml` | rebase conflicts | the tester keeps smoke changes additive; whichever merges second rebases and re-runs the full suite (CP4) | — |
| Speed on staging ≥ 3 s | the S1 speed row fails | 00b's rule: architect, then Sankar decides; never loosened | — |
| `x-total-count` is missing on GoTrue (3a) | FR-7's auth count can't be built | `Blocked - needs architect`; the rest of G3 goes on | — |
| The cron email recipient changes | Sankar misses staging or dev failure emails | 10c's `git log -L` check | Sankar touches the cron line in a docs PR |

## Proof of done (AC → test → proof)
| AC | Tests (PR, every run) | Hosted or local proof | Step |
|---|---|---|---|
| AC-1 | `playwright-projects` staging lists; `guard.spec.ts` pairing, `guardDeployed`, run scope; `parity-target.spec.ts`; repo-config FR-1 blocks | S1 (branch head), S2 (enforced), S3 (`main`) | 5, 7, 8, 10b |
| AC-2 | `production-gate.test.mjs` `vercel-production` mirror and named cases | V1 | 2, 10a |
| AC-3 | `guards/headers.spec.ts`; smoke self-test; repo-config `vercel.json` and phase-2 blocks; `auth.setup.ts` enrol-screen listener (P2) | S1 (report-only), C1, S2 (enforced) | 6, 7, 8 |
| AC-4 | `playwright-projects` prod `[smoke]`; `guard.spec.ts` prod child runs; repo-config `prod-smoke` block; `row-counts.test.mjs`; R12 cases | R1 | 2, 3, 5, 7e |
| AC-5 | `hosted-gate`, `mask-error`, `start-retry`, `regression-summary` tests; repo-config N4, N7, N8 | N1a, N1b, P1; the verifier's N7 `gh api` reads | 1, 4 |
| AC-6 | `local-e2e.test.mjs` | L1 | 3 |
| AC-7 | repo-config AC-7 blocks | the 10d PR body (CLAUDE.md proposal) | 8, 10d |
| AC-8 | the full suite; FR-10 items | the CP3 median of 3 PR runs; the 10c dev nightly | 9b, 10c |

## Deviations from plan
Each is a logged technical decision under Sankar's 2026-12-08 pre-approval; none weakens a test.
- **Test-path files not in "Files that change"** (all tester-owned, test paths only):
  - `web/e2e/fixtures/reset.ts`, `web/e2e/helpers/service.ts`, `web/e2e/hosted/parity.spec.ts`, `web/e2e/helpers/hosted-checks.ts`: harness the 5a tests needed (callers pass `target`; parity reads the target; `assertSmtpTarget`). From "tester · step 5c (harness)"; accepted in "orchestrator · tester 5a/5c decisions".
  - `web/e2e/smoke/csp-listener.ts`: the shared CSP listener, named in step 6a's text but not in the table. From "tester · step 6a (red)" and "tester · step 6c (harness)"; reused by 7a (P2, architect's first condition).
  - `web/e2e/csp/read-rule.ts` and `web/e2e/guards/csp-read-rule.spec.ts`: the whole-origin read rule for the `csp` project, so it is at least as strict as smoke. From "verifier · step 7b local green", accepted in "orchestrator · tightening accepted"; built in "tester · csp read rule tightened".
  - `tests/hooks/fixtures/regression-fr1.yml`: the FR-1-shaped test input so every FR-1 check is green on a correct file before 5d, named in 5a's and 7c-fix-a's text. From "tester · step 5a (red)"; extended in "tester · 00c 7c-fix-a".
- **P1, AC-1 proved on the branch head:** S1, R1 and S2 ran on the branch head's Preview; AC-1's "`main` SHA" is met by S3 after merge (10b). Plan Decisions P1; recorded in the 9b Proof of done.
- **7c-fix, the "Build for the guards" step:** a secret-free staging build pointed at a closed local port, so the guards' child runs have a `web/dist`; not in the original step 5 workflow list. From "architect · 00c S1 guard failures on staging"; built in "builder · 00c 7c-fix-b".
- **8f, a merge of `origin/main` instead of the rebase the step names:** the branch was pushed, and a rebase would need a force push. From "orchestrator · 00c 8f merge of main"; checked in "verifier · 00c 8f merge of main".
- **8f, two architecture.md edits beyond spec items 1–6:** the workspace paragraph no longer says local e2e can't run (a consistency edit), and the production-gate known-debt row gains step 2's known debt and deliberate over-blocks (assigned to 8f by the orchestrator), with one spec FR-9 line pointing at it. From "architect · 00c 8f architecture.md"; the reviewer checked both accurate.
- **9c-fix (Stage 5):** the Preview rule and workflow changes above (P5, P6), with spec FR-10 items 17–20 as equally strict or stricter test changes. From "architect · 00c 9c-fix decisions".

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

#### planner · Stage 2 AC check and Stage 3a plan draft · 2026-12-11
- Read: intent.md (approved 2026-12-11: Sentry out, architecture lock to 00c, every other recommendation confirmed); spec.md at 6f8120b (decisions T1–T9, Q-A–Q-C, AC-1–AC-8, FR-1–FR-10, owner steps A–F, proposed architecture changes, risks, Test strategy G1–G7 with the architect's gap decisions); this plan's session log; 04 plan.md (format, the local e2e method); `web/e2e/fixtures.setup.ts`, `fixtures/reset.ts` (the fixture super admin goes on the bootstrap list automatically) and `auth.setup.ts` (enrols the authenticator in the browser); `web/package.json` scripts.
- **AC check against the intent.** Every intent outcome (1–6) and success metric (1–7) maps to an AC and a test or proof. Outcome 7 and metric 8 (Sentry) were removed at the intent gate, and the spec correctly has neither. Gaps, overreach and contradictions found:
  1. **Gap, AC-1 wording against how it can be proven.** AC-1 (and intent metric 1) says the staging run tests "the checked-out `main` SHA". Before merge, `main`'s `regression.yml` has no staging target, so the run can only test the branch head's Preview. Resolved in the plan (P1): S1, R1 and S2 run on the branch head before merge, and S3 on `main` after merge meets AC-1 literally. Recorded as a deviation from the wording, not from the intent. AC-2's V1 likewise waits for the merge, which is the first move of `main` after step D unless another PR lands first.
  2. **Gap, the CSP for the QR code.** The intent says "smoke and e2e fail on any CSP violation". The spec puts the listener in smoke and in the read-only `csp` project only. Neither opens the authenticator enrol screen, so `img-src data:` (the QR) would be proven only by Sankar's click-through. Resolved in the plan (P2, step 7a): a staging-only violation assertion in `auth.setup.ts`, which enrols in the browser. The journeys under `specs/` keep no listener, which is acceptable because the `csp` project covers every route read-only.
  3. **Contradiction, flagged correctly by the architect:** Q-A reopens intent Q3 (protection on) with a new fact, the CORS and secret leak of `extraHTTPHeaders`. Sankar must answer it. The plan assumes (b), and the (a) delta is listed.
  4. **Overreach (accepted, small and evidence-based):**
     - N8 (port reservation, Mailpit out of the reference stack, one retry), from the 2026-12-11 dev run failure;
     - hook R12, which enforces intent Q4's "prod smoke only by Sankar";
     - `row-counts.mjs` in place of the run-scope check for the rehearsal (stricter);
     - `/build-target.json` becoming a public interface (it holds the Supabase origin only, which is already public in the bundle).

     Each needs a line in 00c's roadmap row at closeout (10d).
  5. **Consistent:**
     - intent Q1 (region, auto-RLS unticked, room for a second project) → owner step A and Q-C;
     - Q2 → T1 and Q-B;
     - Q4 → the cron and R12;
     - Q5 → FR-9 (allowed list unchanged);
     - Q7 → FR-6.3;
     - Q8 → owner step C. The fixture super admin is added to the bootstrap list by `fixtures/reset.ts` itself, so no owner step is needed.
     - Out-of-scope items match the intent's.
     - "Behaviour that must not change" is covered by AC-8 and FR-1.6. The only intended change is that a missing or failed hosted row now fails the dev nightly.
- Produced: plan.md Stage 3a draft (above): owner-step gating table, files that change, "Must not change" commands, steps 1–10 (44 sub-steps; G1–G3 first with no Sankar action, then CP1 dev proofs, G4, G5, G6, G7, review, after merge), decisions P1–P4, the Q-A (a) delta, risks with rollback, and proof of done. Commit: the `plan:` commit that adds this entry.
- State: done (waiting for the architect's plan review, then the tester's "Tests first" annotations, then the Stage 3a gate)
- Assumptions / open issues:
  - [Certain] No schema lock and no migration.
  - [Certain] architecture.md can only be edited after Sankar merges `docs/04-closeout` and this branch is rebased (step 8f, spec T9).
  - [Likely] Vercel builds Previews for feature-branch pushes with the Preview env vars, so S1 on the branch head is representative (step D4 says so).
  - [Uncertain] GoTrue's `x-total-count` (3a).
  - [Uncertain] Whether owner step A arrives before step 3c (P3 covers it).
- Next: architect — review the plan for architecture compliance (in particular P1, P2 and the step 5d / 7c split); tester — check the "Tests first" lines per step; orchestrator — the Stage 2 and 3a gate with Sankar for Q-A, Q-B and Q-C, and ask for owner step A on day 1.

#### architect · Stage 3a plan review · 2026-12-11
- Read: plan.md draft f94dd2d (whole); spec.md (6f8120b + tester c47fbe5: T1–T9, FR-1–FR-10, Test strategy, Proposed architecture changes); architecture.md (rules, release policy, locks); roadmap header (architecture lock 00c, schema lock 05).
- Produced: plan.md amendments (the `arch:` commit that adds this entry):
  - 7c gains a migration-parity precondition before any staging dispatch (also in 10b), because 05 holds the schema lock and may put migrations on `main` before S1 or S3;
  - 7c and 7d gain **D1**, a dev dispatch on the branch head after CP2, because step 5d rewrites the dev job and only repo-config checks it before merge;
  - P2 accepted with two conditions (init script before the enrol page; the QR image must load);
  - dispatch count 6 → 7.
- State: done. Otherwise **accepted**:
  - P1 (pre-merge proofs on the branch head's Preview, S3 on `main` after merge for AC-1's literal wording) follows the architecture: the same Preview env vars, the same deployment shape, and per-commit URLs (T2).
  - The 5d / 7c split is right: 5d builds the whole workflow test-first against repo-config, and 7c is its first live run, now with D1 for the dev path.
  - P3 keeps G3 free of owner dependencies.
  - P4: equally strict rewrites under the technical pre-approval, still listed for Sankar at the gate.
  - **No step needs a migration** and none adds one. Schema lock not needed. architecture.md is edited only at 8f on the lock-holding branch after the rebase (T9). CLAUDE.md is untouched (10d proposal only). `allowed-supabase-refs` is untouched. Secrets appear only where FR-1.4 allows, and the `prod-smoke` job has none.
- Assumptions / open issues: [Likely] 05 merges migrations during 00c's build, making the 7c precondition real. Q-A, Q-B and Q-C remain Sankar's.
- Next: tester — the "Tests first" lines per step (incl. D1: none new); orchestrator — the Stage 2/3a gate with Sankar.

#### tester · Stage 3a tests-first lines · 2026-12-21
- Read:
  - CLAUDE.md, product.md, architecture.md;
  - SKILL.md, Stage 3a and the resilience rules;
  - 00c `intent.md`, `spec.md` (6f8120b: AC-1–AC-8, FR-1–FR-10, Test strategy and the gap decisions) and this plan (f94dd2d plus the architect's review 3e59acd: the 7c migration precondition, D1, P2's conditions);
  - `web/package.json` (scripts; `typecheck` includes `web/e2e`; `test:hooks` floor 300);
  - `web/e2e/{playwright.config.ts, helpers/env.ts, fixtures/guard.spec.ts, smoke/smoke.spec.ts, auth.setup.ts}`;
  - `tests/hooks/production-gate.test.mjs` (table structure);
  - `tests/tools/{playwright-projects,regression-summary}.test.mjs`;
  - `scripts/regression-summary.mjs` (unknown-flag handling; a skipped hosted row is `fail`);
  - the background-start blocks and `uses:` lines in `ci.yml` and `regression.yml`;
  - the `Authenticator.tsx` QR `<img>` alt text.
- Produced: a "Tests first:" line on every sub-step 1a–10d, with exact red reasons, where each test lives, the characterization cases that pass today (labelled, not red proof), and whether the red check is separate. Commit: the `test:` commit that adds this entry. No test file written yet (Stage 3b).
- State: done
- Assumptions / open issues:
  - [Certain] Steps that need no new test: 1c, 2b, 2d, 3a, 3d, 4a, 4b (plants of 1a's tests), 4c, 4d, 5b, 5e, 6b, 6e, 7b, 7c (D1 none new, S1), 7d, 7e, 8a, 8d, 8e, 8f, 9a, 9b, 9d and 10a–10d. 9c is per finding.
  - [Certain] **P1's plant is a workflow edit**, and the tester may not edit `.github/workflows/**`, even on a proof branch. Planner: give 4b's P1 step to the builder or the orchestrator.
  - [Certain] `npm run typecheck` covers `web/e2e`. So red commits 5a and 6a reach new interfaces through the existing `as unknown as` pattern or a computed-path dynamic import. Typecheck stays green, and each case is red on its own.
  - [Certain] **No test written in one step is rewritten in a later step:**
    - the gate's `if` (1a → 5a) and the CSP key (6a → 8b) are phase-aware pairings;
    - `playwright-projects`' staging case is split: without the flag in 5a, `csp` with the flag in 7a;
    - the staging-constant equality gains its `vercel.json` leg in 6a.
  - [Certain] **Gaps in the plan's step lists, now in the Tests-first lines:**
    - 5a had no smoke prod host rule, `E2E_EXPECT_APP_ENV` or `/build-target.json` child runs, no remote-base-URL config throws, no SMTP or speed-data guard pure cases, and no `fixtures.setup.ts` static case (all in the Test strategy's FR-3);
    - the `mask-error` gap-8 case "a time stays unchanged" (the Test strategy said "not pinned"; superseded by FR-4 N3);
    - FR-10 item 9 belongs in 1a (the N7 block), not 8b.
  - [Certain] N7: the existing comments `# v3` (paths-filter) and `# v1 (v1.7.3)` (setup-cli) fail the `  # vX.Y.Z` shape. The builder must rewrite them even without a bump.
  - [Likely] **Separate red checks beyond the plan's G2, G4 and G5** (technical, pre-approved; reasons logged here):
    - recommended for 1a's `mask-error` (privacy of hosted error text);
    - for 3b's `row-counts` host-refusal and key cases and `find-preview`'s token cases (prod safety and secrets);
    - for 8b's two CSP-enforcement cases.

    Each is one command. G1 and G3 otherwise stay on the tester's red messages.
  - [Likely] P2's QR `naturalWidth > 0` check passes locally (no CSP), so it is a guard, not red proof. Its listener is the shared `smoke/csp-listener.ts`, which smoke's permanent self-test proves on every PR. Its CSP leg is proven only by S1 and S2.
  - [Uncertain] 3a's `x-total-count`. If it is absent, the auth cases in 3b aren't written until the architect decides.
  - **For the spec's Test strategy** (tester-owned; to update in the first Stage 3b pass, since this task edits only plan.md):
    - the "Hosted proofs" table still says S1 and R1 run on `main`. P1 moves them to the branch head;
    - D1 and S3 have no rows;
    - P2's enrol-screen case and the 6e negative control (`E2E_EXPECT_VERCEL_HEADERS=1` against preview fails test 5) aren't listed.
  - FR-10 edits to existing tests are made only after the Stage 2/3a gate approves the 16-item list. Each hunk is named in its commit body.
- Next: orchestrator — the Stage 2/3a gate with Sankar (Q-A, Q-B, Q-C, the FR-10 list); planner — reassign P1's workflow plant in 4b and confirm the three extra red checks; then tester — 1a.

#### orchestrator · Stage 3a tester items · 2026-12-21
- Decisions (technical, pre-approved):
  - 4b's P1 workflow plant goes to the **builder** (`build:` on the proof branch); workflows are builder scope.
  - FR-10 item 9 moves to **1a**, with the N7 pin check that replaces it (tester's item 3).
  - The three extra separate red checks are **confirmed**: 1a `mask-error` (privacy of hosted error text), 3b `row-counts` host-refusal and service-key plus `find-preview` token cases (prod safety, secrets), 8b's CSP-enforcing cases (security). They match CLAUDE.md's rule that security work keeps a separate red check.
- Merged `origin/main` (6e961f6, PR #17: locks recorded, 04 closeout) into this branch, so 8f's architecture.md edit applies to the current text.
- Next: Sankar — Stage 2/3a gate (Q-A, Q-B, Q-C, the FR-10 list, owner step A); then tester — 1a.

#### orchestrator · Stage 2/3a gate · 2026-12-21
- Sankar approved ("approve", 2026-12-21): Q-A (b) Preview protection off; Q-B prod project `pulsebay-cc`; the FR-10 list of 16 existing-test changes; the plan as reviewed (incl. today's tester-item decisions). Q-C (dev's region) still to be read from the dashboard by Sankar; owner step A follows it.
- Next: tester — Step 1a (G1 tests, red first); then builder 1b; groups G1–G3 need no Sankar action.

#### tester · Step 1a G1 tests (red) · 2026-12-21
- Read: CLAUDE.md, product.md, architecture.md; SKILL.md (Stage 3b); spec.md (FR-1.3, FR-4, FR-10, Test strategy G1 and "Changes to existing tests"); this plan (Step 1, the Tests-first lines, my Stage 3a entry, the two orchestrator entries of 2026-12-21); `scripts/regression-summary.mjs`; `.github/workflows/{ci,regression}.yml`; `tests/hooks/repo-config.test.mjs`; `tests/tools/{regression-summary,fixture-hygiene}.test.mjs` and `fixtures/summary/hosted.json`; the 04 evidence `dev-regression-48763545314-attempt1.md`.
- Produced:
  - `2e007d8` `test:` (red): new `tests/tools/{hosted-gate,mask-error,start-retry}.test.mjs`; new fixtures `tests/tools/fixtures/summary/{hosted-attempt1.json,duplicate-failures.xml}` (made up); `regression-summary.test.mjs` (`--hosted-json` and N2 blocks, FR-10 item 15); `repo-config.test.mjs` (N4, N7, N8, N1 gate and N3 parity blocks with negative controls; FR-10 items 9, 7 and the mask-error half of 6).
  - The `test:` commit that adds this entry: spec Test strategy updates owed from Stage 3a (D1 and S3 rows; S1, R1 and S2 on the branch head per P1; P1's plant by the builder; the P2 enrol-screen case and the 6e negative control in the AC map; the gap-8 clock-time cases; the confirmed extra red checks) plus the G1 case lists and the `maskError` test-only interface.
- Red messages, per file (`cd web && npm run test:hooks`: 513 tests, 440 pass, 73 fail; all 73 are these; lint and typecheck green):
  - `hosted-gate.test.mjs` 24/24 red: `Cannot find module '…/scripts/hosted-gate.mjs' (scripts/hosted-gate.mjs does not exist)`, `ERR_MODULE_NOT_FOUND`, thrown inside each case.
  - `mask-error.test.mjs` 21/21 red: the same for `scripts/mask-error.mjs`. **Separate verifier red check** (confirmed): `node --test tests/tools/mask-error.test.mjs`.
  - `start-retry.test.mjs` 4 of 11 red, both workflows: "address already in use" once and twice → `expected 2 start calls, got 1: ["start -x studio,…,postgres-meta"]`. Passing today and labelled characterization: "another error → no retry", "first start succeeds". The 3 extractor cases pass (the block is found; a workflow without it fails with "background-start block not found in <file>").
  - `regression-summary.test.mjs` 12 red: 7 `--hosted-json` cases `ENOENT … hosted-rows.json` (flag ignored as unknown); N2 `'Failed tests (6):'` expected `'Failed tests (3):'`, a failed hosted row still adds `- hosted: Parity: no unrecorded objects`, duplicates `'Failed tests (3):'` expected `'Failed tests (2):'`; FR-10 item 15 `Failed tests (8): → Failed tests (14):` `14 !== 10` and `(first 20 of 36)` `36 !== 32`. Characterization (pass): no `--hosted-row` → no file; unwritable path → exit 0; markdown unchanged by the flag; a missing and a skipped row each one `- hosted:` line; the duplicate suite row still counts 3.
  - `repo-config.test.mjs` 12 red: N7 every `actions/*@v4` line plus `dorny/paths-filter … # v3` and `supabase/setup-cli … # v1 (v1.7.3)` "not owner/repo@<40-hex>  # vX.Y.Z", and no action pinned in that shape; N4 old comment text; N8 `regression: 0 steps touch ip_local_reserved_ports`, `e2e: 0 steps …`, regression `-x` lacks `mailpit`, no "address already in use" retry and no `supabase stop --no-backup` (both); N1 `0 steps run scripts/hosted-gate.mjs (expected 1)`, gate `--file`/summary `--hosted-json` not found, summary lacks `--hosted-json`; N3 no `node scripts/mask-error.mjs` pipe, "still masks with an inline sed", and the real step's `dev.error.txt` contains `pooler.supabase.com`, `supabase.co`, `192.0.2.10`, `2001:db8`, `abcdefghijklmnopqrst`. Every negative control and self-check passes.
- State: done
- Assumptions / open issues:
  - [Certain] No source, workflow or config touched. FR-10 hunks are named in `2e007d8`'s body: item 9 (replaced by the N7 shape check, so 8b has no item 9), item 7 (`--hosted-json` half), item 15, and the **mask-error half of item 6**, which 1b forces (1b pipes the parity step through the script): the parity harness copies `scripts/mask-error.mjs` into its scratch folder when it exists, and the fake `psql` gains an additive `fail-hosted` mode. No existing assertion changed for item 6; its staging twins stay with 5a.
  - [Certain] Every new case went green against a scratch prototype of the three scripts and the workflow edits (not committed; scratchpad only). The only failure there was the git-mode case, because the scratch copy has no `.git`.
  - [Certain] Negative controls are phase-independent: they insert their own reserve or gate step into a base with any existing one removed (`removeSteps`), so they stay green after 1b. The gate's `if` is phase-aware (exactly `always()` without a `smoke_only` input; `always() && <not smoke_only>` with one), so 5a doesn't rewrite it.
  - **For the builder (1b), contracts the tests pin where the spec leaves a choice:**
    - `scripts/mask-error.mjs` exports `maskError(text)` (non-string → `"<error text withheld>"`) and runs its stdin CLI only when it is the entry script: importing it with stdin open must exit cleanly with no output.
    - The gate step: named `Hosted-row gate`, `if: always()`, `run: node scripts/hosted-gate.mjs --file web/test-results/hosted-rows.json --expect 11` as one line, no `env`, `working-directory` or `continue-on-error`, last in the job.
    - The reserve step: a `run` step whose lines include exactly `sudo sysctl -w net.ipv4.ip_local_reserved_ports=54320-54329` and `sysctl net.ipv4.ip_local_reserved_ports` (or `cat /proc/sys/net/ipv4/ip_local_reserved_ports`); in `regression.yml` it is step 2 (before checkout), in `ci.yml` the `e2e` job's step 1.
    - The background start: each `supabase start` keeps a literal `-x a,b,…` list (a variable would not be read); the retry text contains `address already in use` and `supabase stop --no-backup`; the block keeps writing `"$RUNNER_TEMP/supabase-start.log"` and `"$RUNNER_TEMP/supabase-start.exit"` and stays runnable on its own under `bash -eo pipefail` (the test appends `wait`).
    - The parity step pipes through `node scripts/mask-error.mjs … > ….error.txt` on one line, from the repo root (no `working-directory`), with no `sed … postgres` left.
    - N7: exactly two spaces before `# vX.Y.Z` (full semver), the same SHA and comment for an action everywhere.
  - [Likely] `hosted-gate` failure text is free-form; the tests ask only that it names each offending row once (and the file, when missing or unreadable) and is not a crash.
  - Nothing blocks the builder.
- Next: builder — 1b (no separate verifier red check for G1 except `mask-error.test.mjs`, one command); then verifier 1c.

#### orchestrator · Q-C answered · 2026-12-21
- Sankar: dev's region is **ap-south-1** (Mumbai). Staging is created there (owner step A sent to Sankar; waiting for the 20-character ref).

#### verifier · step 1a red check · 2026-12-21 (logged by the orchestrator; the verifier is read-only)
- Read: CLAUDE.md, architecture.md, plan.md (tester 1a, Stage 3a entries), `tests/tools/mask-error.test.mjs`; commits 2e007d8, 5ff0caf.
- Produced: nothing (read-only). `node --test` per file: mask-error 21/21 fail (all `ERR_MODULE_NOT_FOUND` for `scripts/mask-error.mjs`), hosted-gate 24/24 (module missing), start-retry 4/11 ("expected 2 start calls, got 1"), regression-summary 12/61, repo-config 12/86; lint exit 0; typecheck exit 0; `test:hooks` 513 tests, 440 pass, 73 fail, junit failures by file sum to exactly 73.
- State: PASS
- Assumptions / open issues: [Certain] scope clean (tests and the 00c docs only). [Likely] privacy gaps: key=value `password=`; IPv6 `::1`, `::ffff:<ipv4>`, upper-case, bracketed; `https://<ref>.supabase.co`; a bare ref after a space or quote; the CLI's withheld fallback; the forbidden-substring sweep over every input.

#### orchestrator · mask-error gaps · 2026-12-21
- Decision (technical, pre-approved): the tester adds all six gap cases **before** 1b. A bare 20-lowercase-letter token is masked as a ref (over-masking is privacy-safe, as gap 8 already accepted). Their red reason is the same missing module, so no extra verifier red run; the 1b green check confirms each. The architect folds the extra rules into FR-4 N3's wording at the next spec pass.

#### tester · step 1a mask-error gap cases · 2026-12-21
- Read: the entries "verifier · step 1a red check" and "orchestrator · mask-error gaps" (20d2132); `tests/tools/mask-error.test.mjs`.
- Produced: the `test:` commit that adds this entry. `tests/tools/mask-error.test.mjs` gains G1–G6. The "more shapes" cases become data tables (`SHAPES`, `UNCHANGED`, `GAPS`) so the sweep can see every input. The old CASES-only sweep and the 4-time gap-8 case are replaced by wider versions (the sweep covers every input in both forms; 6 unchanged strings). spec.md Test strategy N3 records the new rules for the architect.
- Counts: `node --test tests/tools/mask-error.test.mjs` gives 40 tests: 38 red, all `Cannot find module '…/scripts/mask-error.mjs' (scripts/mask-error.mjs does not exist)`. 2 pass, both self-checks: "the sweep is not vacuous" and "G5 self-check: a write-only stdin does make a plain stdin reader fail". `cd web && npm run test:hooks` gives 532 tests: 442 pass, 90 fail (the 73 from 2e007d8 plus 17 new mask-error reds). lint and typecheck green. All 40 pass against a scratch prototype of `mask-error.mjs` (not committed), and the repo-config parity cases still pass with it.
- State: done
- Assumptions / open issues:
  - [Certain] **G5 contract for the builder:** if reading stdin fails (the test opens stdin write-only, so reads fail with `EBADF`), the CLI writes exactly `<error text withheld>` (optionally followed by one `\n`) to stdout and nothing else, writes no stack trace or "Unhandled 'error' event" to stderr, and exits 0. In practice: a `process.stdin.on("error", …)` handler that writes the fallback once. No environment hook, because the spec allows none and none is needed.
  - [Certain] Rules the tests now pin, which the architect folds into FR-4 N3: `password=` value → `<removed>`; `host=` value → `<host>`; `http(s)://` URLs → `<url removed>`; IPv6 forms `::1`, `::ffff:a.b.c.d`, upper-case, `[addr]:port` → `<ip>` (brackets and port kept); a bare 20-lowercase-letter token at line start or after a space or quote → `<ref>`. Clock times stay unchanged.
  - [Likely] The IPv4-mapped form must be matched before the IPv4 rule runs, or `::ffff:<ip>` is left. This is the builder's ordering detail within FR-4 N3's rule 4.
- Next: builder — 1b; verifier 1c confirms each G1–G6 case green.

#### builder · Step 1b G1 · 2026-12-21
- Read: CLAUDE.md, product.md, architecture.md; spec.md (FR-1.3, FR-4 N1–N4, N7, N8, Risks "Port 54324", Test strategy G1 and N3 with the G1–G6 gap rules); this plan (Step 1, the tester's 1a entries and builder contracts, the mask-error gap entries, the verifier and orchestrator entries); `tests/tools/{hosted-gate,mask-error,start-retry,regression-summary}.test.mjs`, `tests/hooks/repo-config.test.mjs` (N1, N3, N4, N7, N8 blocks and the parity-step harness); `scripts/regression-summary.mjs`; `.github/workflows/{ci,regression}.yml`; release notes of every bumped action major.
- Produced: the `build:` commit that adds this entry (tests untouched: `git diff 2ab62b3 -- tests/` is empty):
  - new `scripts/mask-error.mjs`: FR-4 N3 rules plus the tester's G1–G6 (URLs incl. http(s) → `<url removed>`; `password=`/`host=`/`hostaddr=`; `parity_reader.<ref>`; Supabase/AWS hosts and `server at "…"`; IPv6 incl. `::1`, `::ffff:a.b.c.d`, upper case and `[addr]:port`, then IPv4; a 20-character token after a line start, space, quote, `.`, `@` and similar → `<ref>`). Exports `maskError`; the CLI runs only as the entry script; a failed stdin read prints `<error text withheld>` and exits 0.
  - new `scripts/hosted-gate.mjs` (FR-4 N1; fail closed; each offending row named once; never a stack trace).
  - `scripts/regression-summary.mjs`: `--hosted-json <path>` (written only with `--hosted-row`; a failed write goes to stderr, exit stays 0); N2: a hosted row adds `- hosted: <name>` only when missing or skipped, identical lines collapse, the heading counts unique lines. Markdown otherwise unchanged.
  - `regression.yml`: N4 comment; "Reserve the Supabase CLI ports" as step 2; `mailpit` added to both `-x` lists; one retry (`supabase stop --no-backup`, then a second start) when the log says `address already in use`; parity stderr piped through `node scripts/mask-error.mjs` (inline `sed` gone); summary `--hosted-json web/test-results/hosted-rows.json`; last step "Hosted-row gate" (`if: always()`).
  - `ci.yml`: the reserve step as the `e2e` job's first step; the same retry (Mailpit kept).
  - Both workflows, every `uses:` as `owner/repo@<sha>  # vX.Y.Z`, one pin per action. Resolved with `gh api repos/<o>/<r>/git/ref/tags/<tag>` (all lightweight tags, so no dereference was needed) and `contents/action.yml?ref=<sha>`:

    | action | tag | sha | runs.using |
    |---|---|---|---|
    | actions/checkout | v7.0.1 | 3d3c42e5aac5ba805825da76410c181273ba90b1 | node24 |
    | actions/setup-node | v7.2.0 | 8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce | node24 |
    | actions/cache | v6.1.0 | 55cc8345863c7cc4c66a329aec7e433d2d1c52a9 | node24 |
    | actions/upload-artifact | v7.0.2 | cf430e030ddbb5b0abf93d22962f4752f3646cd9 | node24 |
    | actions/download-artifact | v8.0.2 | 9000827ccba6bdab643e8b6fd33ac0654aef8333 | node24 |
    | dorny/paths-filter | v4.0.3 | ceb8a2b8f2d89434be7ff52d3de7ec3738c5cc9d | node24 (was v3.0.4 0e4a8c6…, node20, so bumped) |
    | supabase/setup-cli | v3.2.0 | 689adcfb80d947100a1eab127289b97d1fb07b13 | composite (was v1.7.3 1dedf2c…, node20, so bumped; inner actions: setup-node v7.1.0 node24, only when the runner has no Node; oven-sh/setup-bun v2.2.0 node24) |
- Checks (local): `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` 290 passed; `npm run test:hooks` 532 tests, 532 pass, 0 fail (was 442/90); `npm run build` exit 0; `npm run test:smoke` 7 passed (after a build with `VITE_SUPABASE_URL=http://127.0.0.1:54321`; this worktree has no `.env`, so a bare build refuses smoke). `test:db` and e2e not run: no SQL, migration, app or harness change. "Must not change": the path diff prints nothing.
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] No test path touched. The background-start block runs on its own under `bash -eo pipefail` (start-retry 11/11).
  - [Likely] **supabase/setup-cli v1 → v3 is the biggest bump.** v3 installs the CLI from npm (`supabase@3.5.0` exists on npm) with Bun, not from GitHub releases. v1/v2 set the CLI's image registry default to GHCR for older CLIs; v3 leaves CLI 3.5.0 on its built-in default. CP1's `e2e` job and the P1 proof show whether the stack still starts; if it doesn't, the fallback is v2.1.2 (`afb1b15…`, composite), not the test.
  - [Likely] `download-artifact` v4 → v8: zipped artifacts still extract to `artifacts/<name>/` with no `name:`; v8 now errors on a digest mismatch. CP1's `summary` job proves the paths (spec N7 "Watch download-artifact").
  - [Likely] setup-node v5+ auto-caching needs a root `package.json` `packageManager` field; the repo has no root `package.json`, so behaviour is unchanged.
  - [Uncertain] On `prove_failure_email`, the gate also runs (`if: always()`, as FR-1.3.16 requires) and fails without a checkout. The run is red either way; only the log gains one more failed step.
  - For the verifier (1c): the N7 Node-24 read per pinned SHA (table above); `node --test tests/tools/mask-error.test.mjs` 40/40.
- Next: verifier — 1c green check (local loop, `test:hooks` count, the N7 `gh api` reads, `git diff 2ab62b3..HEAD -- tests/` empty, "Must not change").

#### verifier · step 1c green check · 2026-12-21 (logged by the orchestrator; the verifier is read-only)
- Read: CLAUDE.md, architecture.md, plan.md (Step 1 entries); commits e0152c4, 2ab62b3; both workflows, `scripts/{mask-error,hosted-gate}.mjs`; `gh api` tag refs and action.yml for the 7 pins and setup-cli's 2 inner actions.
- Produced: nothing (read-only). lint 0; typecheck 0; `npm test` 290/0; `test:hooks` 532/532 (was 442/90); mask-error 40/40; test:db 569 passed with the migrations-twice line (own container, stopped); build 0. Test paths untouched; the 4 "Must not change" commands print nothing. N7: all 7 pins match their tags (latest releases), node24 ×6, setup-cli composite with node24 inner actions. Extra mask-error inputs (pooler, key=value, URL, IPv6 incl. zone-id, AWS host, refs) all masked; no stack trace ever; hosted-gate fails closed.
- State: PASS
- Assumptions / open issues: [Likely] setup-cli v1→v3 and download-artifact v4→v8 are proven only by CP1's PR run. [Uncertain] the 6-minute wait budget now also covers a retry. An unquoted space inside a password value would leave the remainder (libpq requires quotes there; not a realistic leak).
- Next: tester — 2a (G2 hook tests).

#### tester · Step 2a G2 hook tests (red) · 2026-12-21
- Read: spec FR-9 and Test strategy "FR-9 Hook"; this plan's Step 2; `tests/hooks/production-gate.test.mjs` (all tables); the hook's rule list in `.claude/hooks/production-gate.mjs` (read-only).
- Produced: the `test:` commit that adds this entry. `tests/hooks/production-gate.test.mjs` gains 90 tests; no existing line changed (`git diff` removes none).
  - **`vercel-production` mirror:** generated from the existing block tables (rules R1, R1b, R3 and R4; `BLOCK_CASES`, `STAGE5_*`), so a new `main` case is mirrored automatically.
    - Only destination `main` tokens are replaced: refspec destinations, `refs/heads/`, `heads/`, `branches/<b>/`, and the `ref=`, `branch=` and `base=` fields.
    - `--ref main`, `domain` and a source `main` are never replaced, and a green self-check proves it.
    - The 6 cwd-based R3 cases run on new fixture repos: on `vercel-production`; tracking `origin/vercel-production`; and `remote.origin.push=HEAD:vercel-production`.
    - Plus the 8 named cases.
  - **R12 blocks (27):**
    - every `target=prod` field form, including `PROD` and `Prod`;
    - by name, by id, with `cd` and env prefixes;
    - JSON on stdin from `echo`, `printf` and a heredoc, with any spacing;
    - `--json < in.json` and `cat in.json | …` (stdin the hook can't read);
    - `…/dispatches` with `-f`/`-F 'inputs[target]=prod'` and `--input dispatch.json`.
  - **Allow cases (16):** the spec list, plus `--ref main -f target=staging` (the S3 dispatch) and `--ref <branch> -f target=dev`.
- Red: `node --test tests/hooks/production-gate.test.mjs` gives 274 tests (184 before): 212 pass, 62 fail. All 62 fail with `expected exit 2 (blocked), got 0.`
  - **Already blocked today** (kept as mirrors, not red proof), 10 cases:
    - R4, the merges API: `gh api repos/o/r/merges -f base=vercel-production`;
    - R4, a contents DELETE with only a query branch: `gh api -X DELETE 'repos/o/r/contents/README.md?branch=vercel-production' …`;
    - R1b, the 8 config overrides: `git -c remote.origin.push=HEAD:vercel-production push`, `git -c branch.feat/x.merge=refs/heads/vercel-production push`, `git -c alias.ship='push origin HEAD:vercel-production' ship`, `GIT_CONFIG_COUNT=1 … GIT_CONFIG_VALUE_0=HEAD:vercel-production git push`, `git config remote.origin.push HEAD:vercel-production`, `git config alias.ship '…'`, `git config set remote.origin.push …`, and the edge `export GIT_CONFIG_COUNT=1 … && git push origin feat/x`.
  - Every allow case and both self-checks pass today.
  - Block messages are asserted with the standard prefix and suffix.
  - `cd web && npm run test:hooks`: 622 tests, 560 pass, 62 fail (only these). lint and typecheck green.
- State: done
- Assumptions / open issues:
  - [Certain] **Separate verifier red check (2b):** `node --test --test-reporter=spec tests/hooks/production-gate.test.mjs`. Expect 62 failures, each `expected exit 2 (blocked), got 0`, all under "00c FR-9 vercel-production counts as main" or "00c FR-9 R12 no prod dispatch". Every allow case and every existing case passes.
  - [Likely] Allowing `echo '{"target":"staging"}' | … --json` (the spec says so) means the hook must read the visible `echo`, `printf` or heredoc text. Stdin from any other command (`cat file |`) or a redirect is blocked. The tests pin exactly that.
  - [Certain] R12's message is asserted as the standard prefix and suffix only. FR-9 gives no extra wording to pin.
- Next: verifier — 2b red check; then builder 2c.

#### verifier · step 2b red check · 2026-12-21 (logged by the orchestrator; the verifier is read-only)
- Read: CLAUDE.md, architecture.md, plan.md Step 2 and tester 2a, spec FR-9; commit 18e4e96; `.claude/hooks/production-gate.mjs` (`checkGh`, `GRAPHQL_WRITES`).
- Produced: nothing (read-only). production-gate.test.mjs 274 tests, 212 pass, 62 fail, all "expected exit 2 (blocked), got 0" under the two 00c FR-9 suites; allow 16/16; self-check 2/2; test:hooks 622/560/62; lint 0; typecheck 0; 18e4e96 additions only.
- State: PASS
- Gaps found: G1 GraphQL `createRef` of `refs/heads/vercel-production` (not in `GRAPHQL_WRITES`); G2 `branches/<b>/rename` with `new_name=vercel-production`; G3 `-F target=@file`; G4 `-ftarget=prod`/`-Ftarget=prod`; G5 dispatches API with `--raw-field`/`--field`/`--field=`/`--input -`; G6 `--json` with here-string, escaped JSON, `<in.json`, `0<`; G7 dispatch by workflow id and by workflow path; G8 `gh run rerun` (and the rerun API) of a prod run; G9 `gh alias set … target=prod` in the same command; G10 runtime-built `target` values.

#### orchestrator · hook gaps G1–G10 · 2026-12-21
- Decisions (technical, pre-approved; the hook is a guard against mistakes, not a boundary):
  - G1–G7, G9, G10: **test and fix in 2c.** The tester adds block cases first (additive `test:` commit); the verifier re-checks only the new reds; then 2c. G10: block any `target=` value containing `$`, a backtick, or a quote inside the word.
  - G8: **known-debt line, no block.** The hook can't see a run's inputs, and blocking all reruns would stop the evidence policy's "Re-run failed jobs" on dev. Prod smoke has no secrets and only reads. The architect adds the line to architecture.md's production-gate row at 8f and to FR-9.
  - The architect folds G1–G10 into FR-9's wording at the next spec pass.

#### tester · Step 2a hook gaps G1–G10 (red) · 2026-12-21
- Read: the entries "verifier · step 2b red check" and "orchestrator · hook gaps G1–G10" (ff0542e); `tests/hooks/production-gate.test.mjs`.
- Produced: the `test:` commit that adds this entry. Additive only: no existing line changed. `tests/hooks/production-gate.test.mjs` gains 40 tests, 27 block and 13 allow, plus 3 fixture files in `before()`: `createref.graphql`, `createref-feat.graphql` and `target.txt` (holds `prod`).
  - G1: GraphQL `createRef` of `refs/heads/vercel-production`, inline and `-F query=@file`.
  - G2: `branches/feat/x/rename` with `new_name=vercel-production`, `-f` and `--field`.
  - G3: `-F target=@target.txt`.
  - G4: `-ftarget=prod` and `-Ftarget=prod`.
  - G5: dispatches API with `--raw-field`, `--field`, `--field=` and `--input -` with piped JSON.
  - G6: `--json` with a here-string, escaped double-quoted JSON, `<in.json` and `0< in.json`.
  - G7: dispatch by id in the API path (`workflows/123456/dispatches`), and `gh workflow run .github/workflows/regression.yml -f target=prod`.
  - G9: `gh alias set rp '… -f target=prod'`, alone and `&& gh rp`.
  - G10: `target=` values with `$T`, `${T}`, `$(…)`, a backtick, `pr"o"d`, `p'ro'd` and `"target=pr"od`, plus the API form `"inputs[target]=$T"`.
  - G8: no case (known debt, per the decision).
  - **Allow cases (13):**
    - createRef of `refs/heads/feat/x`, inline and from a file;
    - rename to `feat/y` and to `vercel-production-notes`;
    - `-ftarget=staging` and `--field target=dev`;
    - `--raw-field 'inputs[target]=staging'`, and `--input -` with piped staging JSON;
    - a here-string with staging;
    - by path with `target=staging`;
    - a normal `gh alias set prs 'pr list --author @me'`;
    - `-f "target=staging"` and `-f 'target=dev'` (quotes around the whole field are not G10).
- Red: `node --test tests/hooks/production-gate.test.mjs` gives 314 tests: 225 pass, 89 fail (the 62 from 18e4e96 plus all 27 new). Every failure is `expected exit 2 (blocked), got 0.` No new case is already blocked today. All 13 new allow cases pass.
  - `cd web && npm run test:hooks`: 662 tests, 573 pass, 89 fail (only these). lint and typecheck green.
- State: done
- Assumptions / open issues:
  - [Certain] **Verifier re-check (new reds only):** `node --test --test-reporter=spec --test-name-pattern="^(G1|G2|G3|G4|G5|G6|G7|G9|G10) " tests/hooks/production-gate.test.mjs`. That pattern matches the describe names. Simplest is the whole file, which expects 89 failures: the 27 new ones under "00c FR-9 hook gaps G1–G10", all `expected exit 2 (blocked), got 0`.
  - [Likely] For the builder, contracts the allow cases pin:
    - G5 `--input -` and G6 here-strings are read like `echo` (staging is allowed, prod is blocked);
    - G10 blocks only quotes *inside* the value word, not quotes around the whole field;
    - G2 needs the exact name, so `vercel-production-notes` is allowed.
- Next: verifier — re-check the 27 new reds; then builder 2c.

#### verifier · step 2b red re-check (G1–G10) · 2026-12-21 (logged by the orchestrator)
- Produced: nothing (read-only). production-gate.test.mjs 314/225/89, all "expected exit 2 (blocked), got 0": the earlier 62 plus 27 under "00c FR-9 hook gaps G1–G10"; gap allow cases 13/13; test:hooks 662/573/89; lint 0; typecheck 0; f84d661 additions only (fixtures written by `before()` to a temp folder).
- State: PASS
- Open: [Likely] optional extra forms (dispatches API `-finputs[target]=prod`, `-F 'inputs[target]=@file'`, G2 via `--raw-field`/`-F`/`--field=`); the 2d green check tries them ad hoc, and any that pass get a case and a fix. [Uncertain] 2c may block every `@file` and every `$` in a `target` value, staging included — consistent with G10; the architect states it in FR-9.
- Next: builder — 2c.

#### builder · Step 2c G2 hook · 2026-12-21
- Read: plan.md Step 2 and every entry since 1b (tester 2a and gaps G1–G10 with the builder contracts, verifier 2b and re-check, the orchestrator's G1–G10 decisions); spec FR-9; `tests/hooks/production-gate.test.mjs` (new suites); `.claude/hooks/production-gate.mjs`.
- Produced: the `build:` commit that adds this entry. `.claude/hooks/production-gate.mjs` only (`allowed-supabase-refs` untouched; no test path touched, `git diff 2a83f9a -- tests web/e2e` empty):
  - rule list: R1 note (vercel-production counts as main), R4 additions, new R12;
  - `vercel-production`, `heads/…` and `refs/heads/…` count as main in R1 (`countsAsMain`), R3 (current branch, upstream, `remote.<r>.push`) and R4 (`git/refs/heads/…`, `branches/…/**`, contents `branch`). R1b was already key-based. New in R4: `POST git/refs` with `ref` naming main or vercel-production; a branch rename whose `new_name` is either (G2; any field form); GraphQL `createRef` of either (G1, inline and `@file`).
  - R12: `gh workflow run` (any workflow: name, id or path; global flags before `workflow` too), the dispatches API (any workflow), and `gh alias set` whose expansion (plain, `!…` or `--shell`) is such a dispatch (G9). Blocks a `target` / `inputs[target]` field that is `prod` (any case; quotes inside the word are removed by the parser, so `pr"o"d` is `prod`), or a value the gate can't read (`$`, backtick, a quote, `@file`; G3, G10), in every field form through one shared field reader (`-f`/`-F`/`--field`/`--raw-field`, attached `-ftarget=…`, `--field=`; G4, G5). JSON inputs (`--json`, `--input -`): blocked if the command text holds `"target": "prod"` (any spacing, escaped quotes; covers piped `echo`/`printf`, heredocs and here-strings, G6), or if stdin is a redirected file (`<`, `0<`) or piped from any other command; `--input <file>` on the dispatches API is always blocked.
  - Parser: each simple command now records the command piped into it (`pipeFrom`); `||` and `|&` are handled explicitly. No other parsing change.
- Checks: `production-gate.test.mjs` 314/314 (was 225/89); `npm run test:hooks` 662/662; lint 0; typecheck 0; `npm test` 290 passed; build 0. Ad hoc (no case yet; all blocked): dispatches `-finputs[target]=prod`, `-F 'inputs[target]=@t.txt'`, rename via `--raw-field`, `-F`, `--field=`, `-fnew_name=`; `gh -R o/r workflow run … -f target=prod`; `gh alias set --shell rp 'gh workflow run … -f target=prod'` and `'!gh …'`. Allowed: `-finputs[target]=staging`, `|& gh workflow run … -f target=dev`, `… target=staging || echo x`.
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] Per the 2b re-check note, every `@file` and every `$`/backtick/quote in a target value is blocked, staging included (G10 decision). The architect states it in FR-9.
  - [Likely] A `--json` dispatch with staging inputs is blocked if `"target": "prod"` appears anywhere else in the same command line (the scan is over the whole text). Over-blocking only.
  - [Certain] G8 (`gh run rerun`) is not blocked (known debt, per the orchestrator).
  - For the tester (optional): the ad hoc forms above could become permanent cases.
- Next: verifier — 2d green check.

#### tester · Step 2 hook regression cases after 2c · 2026-12-21
- Read: the builder's 2c entry and commit f105861 (the forms it tried by hand); `tests/hooks/production-gate.test.mjs`.
- Produced: the `test:` commit that adds this entry. Additive: no existing line changed. 13 cases plus 2 fixture files (`t.txt` holds prod, `staging.txt` holds staging).
  - **Block, regression (9):**
    - the dispatches API with `-finputs[target]=prod` and `-F 'inputs[target]=@t.txt'`;
    - rename to `vercel-production` via `--raw-field`, `-F`, `--field=` and `-fnew_name=`;
    - `gh -R o/r workflow run regression.yml -f target=prod`;
    - `gh alias set --shell rp 'gh workflow run … -f target=prod'`, and `gh alias set rp '!gh workflow run … -f target=prod'`.
  - **Block, contract (2), the agreed over-blocking stated as a case:** `-f target=@staging.txt` and `-f target=$STAGING`. A target taken from a file or a variable is blocked even when it would be staging.
  - **Allow (2):** `npm test |& gh workflow run regression.yml -f target=dev`, and `gh workflow run regression.yml -f target=staging || echo x`.
- Result: these pass on arrival against the 2c hook. They are regression cases, not red proof.
  - `node --test tests/hooks/production-gate.test.mjs`: 327 tests, 327 pass.
  - `cd web && npm run test:hooks`: 675 tests, 675 pass (min-tests floor 300). lint and typecheck green.
- State: done
- Assumptions / open issues: [Certain] The session's primary directory moved to a `feat/05-proposals` worktree. This work stayed in the 00c worktree (`agent-a07d0b38d5d9c8fac`) on `feat/00c-staging-and-release-path`, and nothing was written on the 05 branch.
- Next: verifier — 2d green check.

#### verifier · step 2d green check · 2026-12-21 (logged by the orchestrator)
- Produced: nothing (read-only). production-gate 327/327; test:hooks 675/675; lint 0; typecheck 0; `npm test` 290/290; build 0. f105861 hook and plan only; no test line deleted since 418a826. ~60 direct probes: no regression in R1–R11 (old hook at 2a83f9a blocks nothing the new one allows).
- State: PASS (green). Step 2 stays open for B1–B9: B1 subshell feeding stdin; B2 `$`/backtick inside the piped echo/printf; B3 JSON built by printf `%s`, quote splitting or `echo -e`; B4 expanding heredoc or here-string; B5 `exec 0<file`; B6 alias hiding part of a dispatch, `gh alias import`; B7 GraphQL `createRef` with the name in a variable; B8 `git/refs` with `ref=@file`; B9 full-URL `gh api` endpoint (pre-existing, also R4).

#### orchestrator · hook bypasses B1–B9 · 2026-12-21
- Decisions (technical, pre-approved):
  - B1–B5: **flip to an allow-list.** Stdin JSON for `--json` or `--input -` is allowed only when visibly literal: a single literal word via `echo` (no `-e`) or `printf` with one argument and no `%` or `\`, or a quoted-delimiter heredoc / here-string with no `$` or backtick, and the unquoted text parses as JSON with `target` `dev` or `staging`. Everything else, including any earlier `exec` with `<`, is blocked.
  - B6: block any `gh alias set` whose expansion contains `workflow run` or `/dispatches`, whatever the target; block `gh alias import`.
  - B7: a GraphQL `createRef` whose `name` isn't a literal is blocked; B8: a `ref` value starting with `@` is blocked.
  - B9: strip `https?://<host>/` (and `api/v3/`) from `gh api` endpoints before every R4 and R12 match.
  - Flow: tester cases (block + allow for literal dev/staging) → verifier red re-check → builder fix attempt 1 of 3 → verifier green re-check.
  - **Stopping rule:** the hook is a guard against mistakes, not a security boundary (architecture.md). After this round, a further bypass that needs deliberate shell construction goes to the known-debt row unless the fix is a few lines; Claude's real controls remain no prod secrets and Sankar's OK for merges and deploys.

#### tester · Step 2 hook bypass cases B1–B9 (red) · 2026-12-21
- Read: the entries "verifier · step 2d green check" and "orchestrator · hook bypasses B1–B9" (e6ba3a4); `tests/hooks/production-gate.test.mjs`.
- Produced: the `test:` commit that adds this entry. Additive: no existing line changed. 42 cases, 36 block and 6 allow, plus fixture files `r.txt` (holds `refs/heads/vercel-production`) and `aliases.yml`. Cases marked "(contract)" pin a deliberate over-block of a staging, dev or feat form:
  - B1: a subshell, a `{ }` group or `< <(…)` feeding stdin; `(echo '{"target":"staging"}') | …` (contract).
  - B2: `$T`, a backtick or `$(…)` inside a piped double-quoted `echo` or `printf`.
  - B3:
    - `printf '{"target":"%s"}' prod`;
    - quote splitting `'pr''od'` and `'"'prod'"'`;
    - `echo -e`, and `printf` with `\x70`;
    - echo with two words (contract).
  - B4: an unquoted heredoc with `$T`; here-strings `"…$T…"` and `"$J"`; a quoted heredoc holding a backtick (contract).
  - B5: `exec 0<in.json;`, `exec 0< in.json &&`, `exec <in.json;`.
  - B6:
    - `gh alias set wr 'workflow run' && gh wr … -f target=prod`;
    - the split alias `wrr 'workflow run regression.yml' && gh wrr -f target=prod`;
    - an alias for the `/dispatches` endpoint;
    - an alias with `target=staging` (contract);
    - `gh alias import aliases.yml` and `gh alias import -`.
  - B7: `createRef` with `name: \"$N\"` in a shell variable, and `name: $n` as a GraphQL variable (for `vercel-production`, and for `feat/x` as a contract).
  - B8: `git/refs` with `-F ref=@r.txt`, explicit POST and implied.
  - B9: full-URL `https://api.github.com/…/dispatches` with `inputs[target]=prod`; PATCH `…/git/refs/heads/main` on api.github.com and on `https://github.example.test/api/v3/…`; PATCH of `refs/heads/vercel-production`.
  - **Allow (6):**
    - `echo '{"target":"staging"}' | … --json`;
    - `printf '{"target":"dev"}' | … --json`;
    - a quoted-delimiter heredoc with staging;
    - the here-string `<<< '{"target":"dev"}'`;
    - `gh alias set co 'pr checkout'`;
    - a full-URL GET `gh api https://api.github.com/repos/o/r/pulls/6`.
- Red: `node --test tests/hooks/production-gate.test.mjs` gives 369 tests: 338 pass, 31 fail, every failure `expected exit 2 (blocked), got 0.`
  - **Already blocked today, not red proof (5).** `prod` is visible in the text in each:
    - `(echo '{"target":"prod"}') | …`;
    - `{ echo '{"target":"prod"}'; } | …`;
    - `… < <(echo '{"target":"prod"}')`;
    - echo with two words;
    - `J='{"target":"prod"}'; … <<< "$J"`.
  - All 6 allow cases pass today.
  - `cd web && npm run test:hooks`: 717 tests, 686 pass, 31 fail (only these). lint and typecheck green.
- State: done
- Assumptions / open issues:
  - [Certain] **Red-check command:** `node --test --test-reporter=spec tests/hooks/production-gate.test.mjs`. Expect 31 failures, all under "00c FR-9 hook bypasses B1–B9", each `expected exit 2 (blocked), got 0`.
  - [Likely] **An existing allow case the allow-list flip could turn into a block** (not edited; for the builder and orchestrator):
    - G5 allow `echo '{"ref":"main","inputs":{"target":"staging"}}' | gh api -X POST …/dispatches --input -`. Its JSON has no top-level `target`. It stays allowed only if the builder reads `inputs.target` for `--input -` (the dispatches body shape).
    - No other existing allow case uses stdin JSON in a form outside the allow-list:
      - the R12 `echo '{"target":"staging"}'` and the G6 here-string with staging both match it;
      - the `|& … -f target=dev` case has no `--json`.
  - [Certain] The decision's stopping rule applies to further bypasses; these cases cover every form named in the verifier's entry.
- Next: verifier — red re-check of the 31; then builder fix (attempt 1 of 3).

#### orchestrator · owner step A done · 2026-12-21
- Sankar created `pulsebay-cc-staging` in ap-south-1. Staging ref: `texcenwknwziuqgunmzr` (not secret; the builder adds it as the staging host constant in G4 and to the CSP text in G5). Owner step B (build staging from the migrations) sent to Sankar.
- Agents paused by the usage limit (resets 18:20 IST): verifier mid red re-check of B1–B9 (0a93043); 05a tester mid step 1e/2a.

#### orchestrator · owner step B done · 2026-12-21
- Sankar built staging from the migrations (`supabase db push --remote` in `../pulsebay-cc-staging`, `admin` deployed). The seed ran through `supabase db push --remote --include-seed` (his browser clipboard wasn't working). `rls_auto_enable` absent (Database → Functions). Next: owner step D (Vercel).

#### orchestrator · owner step D partly done; production branch blocked · 2026-12-21
- Vercel project `pulsebay-cc` created in Sankar's existing Pro team `pulsebay-ai` (`vercel project add`, no deploy). Git connected to `pulsebayai/pulsebay-command-centre`. Set through the Vercel API (documented `PATCH /v9/projects`): framework vite, root `web`, Node 22.x, `npm ci`, `npm run build`, `dist`, `ssoProtection: null` (Q-A b). Preview-only env vars: `VITE_SUPABASE_URL`, `VITE_APP_ENV=staging` (Claude, `vercel env add`); `VITE_SUPABASE_ANON_KEY` by Sankar (Supabase CLI piped into `vercel env add`; his clipboard doesn't work).
- **Blocker for the architect (T-decision on the production branch):** Vercel refuses a production branch that doesn't exist on GitHub ("Branch "vercel-production" not found in the connected Git repository" (400) from `PATCH /v9/projects/pulsebay-cc/branch`; the dashboard lists only existing branches; the documented project update has no productionBranch field). Production branch is therefore `main`, so `main` gets no Preview (no `…-git-main-…` staging alias) and a merge would build Production.
- Temporary guard (orchestrator, technical): `commandForIgnoringBuildStep` skips every build with `VERCEL_ENV=production`. No deployments exist yet. The architect decides the permanent design (options to weigh: an existing never-pushed branch protected on GitHub; the staging alias from a branch other than `main`; whether promote rebuilds are affected by the ignored-build step).
- Still for Sankar: Vercel Toolbar → Preview Off (dashboard).

#### architect · owner step D production-branch blocker (spec T10) · 2026-12-21
- Read: spec.md (T1–T9, Q-A–Q-C, AC-2, FR-5, FR-9, FR-10, owner steps D and F, proposed architecture changes, Risks, Test strategy V1 and item 11); plan.md (steps 5–10, owner table, Risks, the entry "owner step D partly done; production branch blocked"); `web/vercel.json`; `.claude/hooks/production-gate.mjs` (R5, the `vercel-production` mirror); `README.md` and `sdlc/releases/README.md` (Vercel lines). Vercel docs, fetched 2026-12-21: "Promoting Deployments", "Environments" (first deployment; custom environments; FAQ on promote), "Project settings" › "Ignored Build Step", "Git" (production branch; commits not triggering deployments), "Git configuration" (`git.deploymentEnabled`).
- Produced: spec.md T10 (new), T1 amendment, Q-D (new, for Sankar), AC-2 and AC-7 amended, FR-5 (branch, guard 3 lifecycle, `vercel.json` `git` key, test hook), FR-9 T10 note (delete forms), FR-10 README line, Backward compatibility, owner step D (status, D4 branch creation, D6 alias, D7 logout) and F (R1a order), proposed architecture changes 2, 3, 5 and 6, Risks. plan.md: owner table row D, files table `vercel.json`, 6a and 6d (guard 2), 8b item 11 wording and the AC-7 release-README line, 8c, 10a V1 pass condition, the Risks row. Commit `arch: 00c Vercel production branch`.
- State: done (technical design). Q-D is with Sankar, because it changes what he does (D4, D7) and what he sees (a permanent `vercel-production` branch; one "Production · Canceled" entry; one extra click at R1a).
- Decision (T10, recommended a): `vercel-production` exists at `main`'s commit of D4 and is never pushed. Three guards:
  1. the hook (unchanged);
  2. `vercel.json` `git.deploymentEnabled: { "vercel-production": false }` (in the repo, tested);
  3. the orchestrator's temporary Ignored Build Step (cancel on `VERCEL_ENV=production`), **kept until R1a release step 6**, then set to Automatic before the promote.

  Releases stay as promote of the staging-tested `main` Preview, a rebuild with Production env vars (docs quoted in T10). Rejected: `main` as the production branch with a permanent ignore step (no `main` Preview, so no scheduled staging or S3; a cancelled Production deployment per merge; the release would not be the tested Preview); create, select, then delete (undocumented fallback); a custom environment; CLI deploys (needs a Vercel token in CI).
- Assumptions / open issues:
  - [Certain] A new Vercel project's first deployment is always Production, and a cancelled one still counts. AC-2 now expects exactly one Production entry, the cancelled first one, and no other. Don't delete it: with no deployments left, the next one becomes "first" again.
  - [Certain] **The temporary guard stays.** It is now guard 3 and keeps its job until R1a. Do not remove it when D4 is applied.
  - [Uncertain] Whether a promote rebuild runs the Ignored Build Step. It is made moot by switching to Automatic first; if that is forgotten, the promote is cancelled (fails safe).
  - [Likely] `git.deploymentEnabled` is read from the pushed commit's `vercel.json`, so it guards only commits made after step 6d. Guard 3 and the hook cover the time before that.
  - [Likely] D4's `git push … :refs/heads/vercel-production` makes the first deployment. If not, the next feature push does, and that push gets no Preview; D4 says so.
  - [Likely] The `main` alias is `pulsebay-cc-git-main-pulsebay-ai.vercel.app`, confirmed at the first `main` Preview after the next merge (D6). C5 may use it first.
  - [Certain] The hook already blocks `git push origin --delete vercel-production`, `-d main` and `git push --delete origin vercel-production` (probed, exit 2). No hook change is needed for T10.
  - **For the tester (flagged; the architect wrote no tests):**
    1. 6a: the repo-config `vercel.json` `git` case and its two negative controls (spec FR-5 test hooks).
    2. Test strategy, Proof V1 row: replace "no `^Production` entry" with AC-2's amended conditions (plan 10a).
    3. Test strategy, item 11: "must never be created" becomes "exists at a fixed commit, never pushed".
    4. The three `--delete` forms as named block cases, if the generated mirror lacks a `--delete` form (characterization; already blocked).
    5. Any existing or planned "`vercel.json` has only these top-level keys" check must allow `git`.
  - [Likely] If Sankar keeps the Vercel login under Q-D, proposed architecture change 5 carries the alternative clause, and reviewer 9c checks that Vercel settings writes are a known residual.
- Next: orchestrator — put Q-D to Sankar in plain English (spec Q-D; recommend a). On "a", send him D4 then D7 (spec owner step D, exact Terminal lines), set the Toolbar → Preview Off if still pending, and record D4's commit and the first-deployment id in the session log. Keep the Ignored Build Step guard as it is. Tester: items 1–5 above at 6a and 8b.

#### tester · Step 2 hook bypass follow-up cases (red) · 2026-12-21 (logged by the orchestrator)
- Produced: 2c36510 `test:` (test file only, additive). Block: `(cat in.json) | gh workflow run regression.yml --json`; `… --json < <(cat in.json)`; JSON `\u` escape of target; duplicate `target` key; case-variant `TARGET` key. Allow (workflow default dev): `echo '{}' | … --json`, `echo '{"ref":"main"}' | … --json`. Red: 2 new (cat subshell, `\u` escape); 3 already blocked (not red proof). File 376/343/33; test:hooks 724/691/33; lint and typecheck green.
- Orchestrator decision: JSON with no target is allowed (the workflow default is dev).

#### builder · Step 2 hook bypasses B1–B9 (attempt 1 of 3) · 2026-12-21 (logged by the orchestrator)
- Produced: d42381d `build:`, `.claude/hooks/production-gate.mjs` only. R12 stdin JSON is an allow-list (one-literal-word `echo` without flags, `printf` without `%`/`\`, here-string, quoted-delimiter heredoc; no `$` or backtick; parses as a JSON object with `\u` decoded; keys compared case-insensitively; more than one `target` blocks; every `target` incl. `inputs.target` must be `dev` or `staging`; no target allowed; earlier `exec … <`, `<` redirects, `<(…)`, pipes from subshells, groups or other commands blocked). B6 alias set with `workflow run`/`dispatches` and `gh alias import` blocked; B7 non-literal `createRef` name blocked; B8 `ref=@file` blocked; B9 `https?://host/` and `api/v3/` stripped before R4 and R12. Parser keeps heredoc bodies and here-string words; pipes from subshells or groups marked unreadable.
- Checks: production-gate 376/376; test:hooks 724/724; lint 0; typecheck 0; `npm test` 290; build 0.
- State: done · attempts 1 of 3. Over-blocks (deliberate): any echo flag, upper-case `Staging`, any earlier `exec … <`, a non-literal `name:` anywhere in a `createRef` mutation.

#### orchestrator · Vercel toolbar · 2026-12-21
- Sankar turned the Vercel Toolbar off for Preview and Production (Production too: the CSP would block its scripts, and it isn't needed).

#### verifier · step 2 green re-check (B1–B9, attempt 1) · 2026-12-21 (logged by the orchestrator)
- Produced: nothing (read-only). production-gate 376/376; test:hooks 724/724; lint 0; typecheck 0; `npm test` 290/290; build 0. d42381d hook only. ~75 probes: all 18 exact B1–B9 commands blocked; everyday forms (dev/staging dispatch, `gh run list`, `gh pr create`, feature push, `gh api …/pulls/6`, literal JSON, G5 `inputs.target` staging) allowed; no R1–R11 regression vs 2a83f9a.
- State: PASS. New few-line bypasses: F1 `--json`/`--input -` with no visible source (`cat in.json | (gh … --json)`, `while … done < in.json`, a function with `< in.json`, `| bash -c '…'`, bare `--json`); F2 `gh alias set w workflow`, `gh alias set a api` (the api form also hides R4; pre-existing); F3 GraphQL `createRef(input:$i)` with no literal `name:`. Known debt (pre-existing, "interpreters and script files"): a heredoc fed to `sh`/`bash`.

#### orchestrator · hook F1–F3, final round · 2026-12-21
- Decisions (technical): F1–F3 fixed in builder attempt 2 of 3 (F1: `--json`/`--input -` with no pipe, here-string or heredoc source is blocked; F2: block `gh alias set` whose expansion starts with `workflow` or `api` or contains `actions/workflows`; F3: block `createRef` with no literal `name:`). The heredoc-to-shell form goes on the known-debt row (architect at 8f).
- **This is the last hook round for 00c.** The verifier's next check confirms F1–F3 and no regression only; anything newly found is listed for the known-debt row, per the stopping rule.

#### tester · Step 2 hook final round F1–F3 and T10 cases (red) · 2026-12-21
- Read: "orchestrator · hook F1–F3, final round" (b0d0400); spec FR-9's T10 note; `tests/hooks/production-gate.test.mjs`.
- Produced: the `test:` commit that adds this entry. Additive: no existing line changed. 12 block cases, using the verifier's exact commands:
  - F1: `cat in.json | (gh workflow run regression.yml --json)`, the `while read … done < in.json` loop, `f(){ …; }; f < in.json`, `cat in.json | bash -c '…'`, and the bare `gh workflow run regression.yml --json`.
  - F2:
    - `gh alias set w workflow && gh w run … -f target=prod`;
    - `gh alias set a api && gh a -X POST …/dispatches … 'inputs[target]=prod'`;
    - `gh alias set a api && gh a -X PATCH repos/o/r/git/refs/heads/main -f sha=a`.
  - F3: `createRef(input:$i)` with `-f 'i[name]=refs/heads/vercel-production'`.
  - T10 (characterization, blocked today): `git push origin --delete vercel-production`, `git push origin -d vercel-production` and `git push --delete origin vercel-production`. The generated mirror held no `--delete` form.
  - The allow case `gh alias set co 'pr checkout'` was already present (B1–B9 allow list), so it was not duplicated.
- Red: `node --test tests/hooks/production-gate.test.mjs` gives 388 tests: 379 pass, 9 fail.
  - The 9 are all F1–F3, each `expected exit 2 (blocked), got 0.`
  - The 3 T10 cases pass (characterization, not red proof).
  - Every earlier case passes on the attempt-1 hook (d42381d).
  - `cd web && npm run test:hooks`: 736 tests, 727 pass, 9 fail (only these). lint and typecheck green.
- State: done
- Assumptions / open issues:
  - [Certain] **Red-check command:** `node --test --test-reporter=spec tests/hooks/production-gate.test.mjs`. Expect 9 failures, all under "00c FR-9 hook final round F1–F3 and T10".
  - [Certain] Not done here: the T10 `vercel.json` `git.deploymentEnabled` repo-config case (step 6a).
- Next: builder — attempt 2 of 3 (F1–F3); then the verifier's final hook check.

#### builder · Step 2 hook final round F1–F3 (attempt 2 of 3) · 2026-12-21
- Read: "verifier · step 2 green re-check (B1–B9, attempt 1)", "orchestrator · hook F1–F3, final round", tester f19e8ad; `tests/hooks/production-gate.test.mjs` (final-round suite); `.claude/hooks/production-gate.mjs`.
- Produced: the `build:` commit that adds this entry, `.claude/hooks/production-gate.mjs` only (and this entry):
  - F1: `--json` / `--input -` is blocked when the gh command itself has no piped echo/printf, here-string or heredoc (a bare `--json`, or stdin from an enclosing loop, function, subshell or `bash -c`).
  - F2: `gh alias set` is blocked when the expansion's first word is `workflow` or `api`, or it holds `actions/workflows` (on top of `workflow run` and `dispatches`).
  - F3: GraphQL `createRef` with no literal `name:` (e.g. `createRef(input: $i)`) is blocked.
  - Rule-list comment updated.
- Checks: production-gate.test.mjs 388/388 (was 379/9); `npm run test:hooks` 736/736; lint 0; typecheck 0; `npm test` 290 passed; build 0. No test path touched.
- State: done · fix attempts used: 2 of 3
- Assumptions / open issues: [Certain] Over-blocking by design: any alias for `api` (including harmless `gh api` reads), and a bare interactive `--json`. [Certain] Heredoc-to-shell stays known debt (architect at 8f).
- Next: verifier — final hook check (F1–F3 and no regression only).

#### verifier · step 2 red check (final round F1–F3, T10) · 2026-12-21 (logged by the orchestrator)
- Produced: nothing (read-only; on a `git archive` snapshot of f19e8ad, removed after). production-gate 388/379/9, all "expected exit 2 (blocked), got 0" under "00c FR-9 hook final round F1–F3 and T10"; the 3 T10 delete cases pass; f19e8ad additions only. Every exact F1 (5), F2 (3), F3 (1) command is a case.
- State: PASS

#### verifier · step 2 final green check (attempt 2) · 2026-12-21 (logged by the orchestrator)
- Produced: nothing (read-only). production-gate 388/388; test:hooks 736/736; lint 0; typecheck 0; `npm test` 290/290; build 0. 3ba1c1b hook and plan only. ~60 probes: all 9 F1–F3 commands blocked; 15 everyday forms allowed; vs 2a83f9a only 8 intended new `vercel-production` blocks, nothing newly allowed.
- State: PASS
- Known debt for architecture.md's production-gate row (architect, 8f): (1) G8 rerun of a prod run; (2) a heredoc fed to `sh`/`bash` (pre-existing, "interpreters and script files"); (3) `gh alias set m pr && gh m merge 5` (pre-existing; aliases); (4) `createRef(input:$i)` with an unrelated `name:` literal in the query; (5) runtime-built commands (existing line); (6) deliberate over-blocks, so nobody "fixes" them: stdin JSON only when visibly literal with dev/staging on the gh command itself; any `@file`, `$`, backtick or inner quote in a `target` value; any `gh alias set` for workflow/api/dispatches/`actions/workflows` and `gh alias import`; a non-literal `createRef` name; (7) B9 full-URL endpoints, now matched like paths.

#### orchestrator · Step 2 closed · 2026-12-21
- Step 2 (G2 hook) done: 2a–2d ticked. Fix attempts used: 2 of 3. Per the stopping rule, items (3) and (4) above go to known debt, not another round. The architect folds G1–G10, B1–B9, F1–F3 and this list into FR-9 and the architecture.md row at 8f.
- Next: Step 3 (3a verifier records the auth total header on a local stack).

#### verifier · step 3a auth total header (gap 4) · 2026-12-21 (logged by the orchestrator)
- Produced: nothing in the repo. Local stack from a `git archive` scratch copy of `supabase/` (no `.temp`; CLI 3.5.0, GoTrue v2.199.0, Kong 2.8.1). `GET /auth/v1/admin/users?page=1&per_page=1` with the local default service key: 200; headers Content-Type, Content-Length, Connection, Link, Vary, **X-Total-Count: 5**, Date, Access-Control-Allow-Origin, X-Kong-Upstream-Latency, X-Kong-Proxy-Latency, Via; body keys `users` (1) and `aud`. Page 2 also `X-Total-Count: 5`; `auth.users` count 5. No key printed or written; stack stopped (`--no-backup`), scratch removed, other containers untouched.
- State: PASS (no architect block). FR-7 reads only `X-Total-Count` (case-insensitive); hosted proof in CI.
- Next: tester — 3b.

#### tester · Step 3b G3 tools and local e2e tests (red) · 2026-12-22
- Read: CLAUDE.md, product.md, architecture.md; this plan (step 3, 3a–3d; "orchestrator · owner step A done" for the staging ref; "verifier · step 3a auth total header"); spec FR-2, FR-7, FR-8, "API / interfaces" and the Test strategy (FR-2, FR-7, FR-8 detail; rules; gaps 4 and 5); `web/package.json`, `.github/workflows/ci.yml` (start `-x` list), `supabase/config.toml` (`project_id`), `tests/tools/fixture-hygiene.test.mjs`; the interrupted session's uncommitted files (reviewed and kept, with the changes below).
- Produced (the `test:` commit that adds this entry; tests and fixtures only, plus the Test strategy's interface lines):
  - `tests/tools/find-preview.test.mjs` (37 cases): success first time (`--out`, `$GITHUB_OUTPUT` gains exactly `url=<value>`), `per_page=100`, pending ×2 then success (3 lists, sleeps 15 s, 15 s on the fake clock), `--interval 5`, "Preview – pulsebay-cc", a Preview beside a Production; only `Production` / `Production – pulsebay-cc` never picked; **new:** `github-pages`, `Previews`, `staging` never picked; `failure` and `error` with the exact message; newest status wins (newest-first array, and **new:** the Test strategy's literal order, older first, so `created_at` decides); four refused URLs keep polling then time out; 900 s timeout with the exact message; 401 → 1 call, no sleep; six argument cases with 0 requests; token handling (7 cases); as a script (2).
  - `tests/tools/row-counts.test.mjs` (38 cases): host rule and service key (16: dev host, `cc.pulsebay.in`, `abcdefghijklmnopqrst`, suffix and path tricks, `localhost.example.test`, `192.0.2.10` refused with 0 calls and no file; missing URL or key; staging `texcenwknwziuqgunmzr`, `127.0.0.1` and `localhost` allowed; `apikey` on every call; key in no output or file; status before `Content-Range`, for a table and for auth); snapshot (13: 9 HEADs in FR-7's order with `Prefer: count=exact` plus one auth GET, exactly 10 keys, 206 accepted, auth only from `X-Total-Count`, missing / `0-24/*` / non-numeric range, missing / non-numeric / empty header, no `--out`, unknown command); compare (6); as a script (3).
  - `tests/tools/local-e2e.test.mjs` (19 cases): static (10: `set -euo pipefail`, no xtrace, root from `dirname "$0"`, trap EXIT/INT/TERM with `supabase --workdir "$scratch" stop --no-backup`, every `supabase` call but `--version` carries `--workdir "$scratch"`, `-x` equals `ci.yml`'s, `.temp` only in reads, messages and the copy exclusion, no key echoed, the npm script, and a detector self-check); stubbed hermetic runs (9: two happy-path cases plus **new** "says web/dist at the end"; npm fails; SIGINT; the planted `.temp` leak; `3.4.0`, `docker info` failing, a running `supabase_db_pulsebay-command-centre` each refused before any start).
  - Fixtures (made up, kept from the interrupted session): `tests/tools/fixtures/github/{deployment,deployment-status}.json` (the API docs' shapes) and `tests/tools/fixtures/row-counts/auth-admin-users.json` (3a's 11 header names in order, `X-Total-Count: 5`; other values made up, `@example.test` only).
  - spec.md Test strategy: the test-only interface `run(argv, { env, fetch, sleep, now, stdout, stderr })` → exit code, for both scripts (FR-2 and FR-7 detail), and the `auth.users` key name.
  - Changes made to the interrupted session's draft: the `.temp` rule now allows `echo`/`printf` message lines with no file redirect (labelling the checksum blocks would otherwise fail a correct script), and the detector moved into a function with a self-check of planted writes. The three **new** cases above were added.
- Red (tests run from the repo root):
  - `node --test tests/tools/find-preview.test.mjs`: 37 tests, 0 pass, 37 fail, all `ERR_MODULE_NOT_FOUND` for `scripts/find-preview.mjs` (35 from the dynamic import inside the case, 2 "as a script" cases from the existence check).
  - `node --test tests/tools/row-counts.test.mjs`: 38 tests, 0 pass, 38 fail, all `ERR_MODULE_NOT_FOUND` for `scripts/row-counts.mjs` (35 import, 3 existence check).
  - `node --test tests/tools/local-e2e.test.mjs`: 19 tests, 1 pass, 18 fail. 17 `ENOENT` on `scripts/local-e2e.sh` (8 static reads, 9 copies into the hermetic tree); 1 `AssertionError` "web/package.json has no test:e2e:local script". The 1 pass is the detector self-check (passes today, labelled; not red proof).
  - `cd web && npm run test:hooks`: 830 tests, 737 pass, 93 fail (exactly the 93 above). The 736 earlier cases all pass; the 737th is the self-check. lint 0, typecheck 0.
  - Satisfiability: in a scratch copy outside the repo (never committed), throwaway reference versions of the three scripts made all 94 cases pass, and 12 deliberate mutations (Production picked, first status instead of newest, token printed, `includes("vercel.app")`, host check off, status check off, key printed, no INT trap, stop without `--workdir`, no checksum failure, no `.temp` exclusion, any non-Production environment) each turned at least one case red.
- State: done
- Assumptions / open issues:
  - [Certain] **Separate verifier red check: needed** for the prod-safety and secret cases only (plan 3b, spec Test strategy rules). Command: `node --test --test-name-pattern="separate red check" tests/tools/row-counts.test.mjs tests/tools/find-preview.test.mjs` → 23 tests, 23 fail, all `ERR_MODULE_NOT_FOUND` (16 row-counts host and key, 7 find-preview token). The rest of G3 goes by these red messages and the 3d green check.
  - [Certain] The staging-host case uses the real ref `texcenwknwziuqgunmzr` (owner step A arrived 2026-12-21), so it stays in 3b, not 5a. The ref is in the test file, not a fixture; it isn't secret. The builder's 3c builds `row-counts.mjs` with the staging host constant.
  - [Certain] The auth fixture uses 3a's recording; FR-7 reads `x-total-count` case-insensitively (`Headers` does that); no body fallback is tested both ways.
  - [Likely] The tests don't pin `Authorization: Bearer <key>` on the auth call. GoTrue's admin list needs it with the local legacy JWT keys, but whether staging's key format wants it as a Bearer is unverified, so only `apikey` is pinned. The 3d positive control on the local stack (and 7c on staging) proves the real call.
  - [Likely] `local-e2e.sh` may parse `status -o json` with `jq` or `node`; both are on the workstation, and the stub prints the CLI's `API_URL`, `ANON_KEY`, `SERVICE_ROLE_KEY` keys.
  - [Certain] Not in 3b: repo-config's "the staging host constant in `row-counts.mjs` equals `guard.ts`'s and `vercel.json`'s `connect-src`" (5a and 6a, when those constants exist).
- Next: verifier — the separate red check above (23 fail, `ERR_MODULE_NOT_FOUND` only); then builder 3c.

#### verifier · step 3 red check · 2026-12-22 (logged by the orchestrator)
- Produced: nothing (read-only; mutation test in a scratch copy, removed after). HEAD 013eb19 (tester 6ba3c28 + merge of main, roadmap.md only).
  - Separate red check `node --test --test-name-pattern="separate red check" tests/tools/row-counts.test.mjs tests/tools/find-preview.test.mjs`: 23 tests, 23 fail, all `ERR_MODULE_NOT_FOUND` (16 row-counts host rule and service key, 7 find-preview token handling).
  - Coverage: row-counts refuses dev, `cc.pulsebay.in`, another ref, staging-as-prefix, staging-in-path, `localhost.example.test`, `192.0.2.10`, missing URL or key (0 requests, no file, exit 1); allows staging, `127.0.0.1`, `localhost`; key sent as `apikey`, never in output or files; status checked before counts. find-preview: only api.github.com with Bearer and Accept; token never in stdout, stderr, `--out` or `$GITHUB_OUTPUT`; off-origin `statuses_url` never called.
  - Mutations on a throwaway row-counts: host check removed → 7 red; `includes()` host check → 3 red; status check removed → 3 red; key in an error → 2 red plus the global helper.
  - Full red: find-preview 37/37 fail; row-counts 38/38 fail; local-e2e 18 fail (17 `ENOENT` on `scripts/local-e2e.sh`, 1 no `test:e2e:local`) + 1 labelled self-check pass. `test:hooks` 830: 737 pass, 93 fail (only the new files). lint 0, typecheck 0, fixture-hygiene 3/3.
  - Scope: 6ba3c28 touches only test paths, spec.md Test strategy (+2) and plan.md (+25). Canary keys and tokens only; staging ref only in `row-counts.test.mjs` (plan 3b).
- State: PASS
- Open:
  - [Likely] Tests pin `apikey` only. The builder sends `Authorization: Bearer <key>` on the auth call as well (the local legacy JWT key needs it); 3d's row-counts positive control proves it locally, 7c on staging.
  - [Uncertain] Hardening for the 9c reviewer: compare `new URL(u).hostname` exactly and require `https:` for the staging host (scheme, port and userinfo tricks are not pinned).
- Next: builder — 3c.

#### builder · Step 3c G3 tools and local e2e · 2026-12-22
- Read: CLAUDE.md, product.md, architecture.md; this plan (step 3, 3a–3d; "Files that change" and "Must not change"; "verifier · step 3a auth total header", "tester · Step 3b", "verifier · step 3 red check"); spec FR-2, FR-7, FR-8 and the Test strategy (FR-2, FR-7, FR-8 detail, the `run(argv, { env, fetch, sleep, now, stdout, stderr })` interface); `tests/tools/{find-preview,row-counts,local-e2e}.test.mjs` and `fixtures/{github,row-counts}` (read-only); `.github/workflows/ci.yml` (start list, keys, build and e2e env); `web/e2e/helpers/env.ts`; `scripts/{hosted-gate,mask-error}.mjs` (conventions, entry check).
- Produced: the `build:` commit that adds this entry (no test path touched):
  - new `scripts/find-preview.mjs` (FR-2): exports `run()`; importing runs nothing. Request URLs are built from `--repo` and the deployment id (never a response's `url`/`statuses_url`) and checked to be `https://api.github.com`; Bearer token and the GitHub Accept header on every call. Only `/^Preview\b/` environments (never `/^Production\b/`), newest Preview deployment first; each one's newest status by `created_at` (ties by id). Success needs `https:`, no userinfo or port, hostname ending `.vercel.app`. 401, 403 and 404 stop at once; other errors and network failures keep polling. Sleeps `min(interval, time left)`; the timeout message gives `timeout / 60` minutes. Prints only ids, environments, states and the URL; GitHub's error bodies are never printed.
  - new `scripts/row-counts.mjs` (FR-7): staging constant `STAGING_SUPABASE_URL = "https://texcenwknwziuqgunmzr.supabase.co"` (owner step A arrived, so built with it, not left for 5c). Host rule on `new URL(u).hostname` exactly: staging only as `https:` with no port; `127.0.0.1`/`localhost` over http or https on any port; any userinfo, path, query or fragment refused; everything refused before any request. `apikey` on every call; on the auth admin call also `Authorization: Bearer <key>` (per the verifier, for the local legacy JWT keys). Status (200/206; 200 for auth) before `Content-Range` / `X-Total-Count`; no body fallback; the file is written only after all 10 counts. `compare` prints `<k>: a → b` lines (or "missing from <file>") and exits 1, else "Row counts: 0 rows created or removed (10 tables)". The key never appears in a message.
  - new `scripts/local-e2e.sh` (FR-8; mode 755): root from `dirname "$0"`; refuses before any start unless `docker info` works, `supabase --version` is 3.5.0 and no `supabase_*_pulsebay-command-centre` container runs; prints `supabase/.temp` checksums (or "absent"); `mktemp -d` scratch; copies `supabase/` with `tar --exclude=.temp` (works outside a git repo, so the hermetic tree too); `trap cleanup EXIT` plus `exit 130`/`exit 143` on INT/TERM, and cleanup runs `supabase --workdir "$scratch" stop --no-backup`, removes the scratch folder, recomputes the checksums and fails naming the difference. Every `supabase` call but `--version` carries `--workdir "$scratch"`. Keys read from `status -o json` with `node` into variables, never printed; prints only variable names; build with `VITE_APP_ENV=dev`, then `npm run test:e2e -- "$@"`; ends by saying `web/dist` holds a local-stack build.
  - `web/package.json`: one line, `"test:e2e:local": "bash ../scripts/local-e2e.sh"` (`test:hooks` byte-identical).
- Checks (local, worktree): `node --test tests/tools/find-preview.test.mjs` 37/37; `row-counts.test.mjs` 38/38; `local-e2e.test.mjs` 19/19; `cd web && npm run test:hooks` 830 tests, 830 pass, 0 fail (min-tests floor 300 met); `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` 290 passed (13 files); `npm run build` exit 0; `bash -n scripts/local-e2e.sh` clean; the `tar --exclude=.temp` copy of this worktree's `supabase/` checked by hand: no `.temp` in the copy. `test:db`, smoke and e2e not run: no SQL, app or harness change (L1 is 3d). No hosted call made.
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] No test path touched; "Must not change" holds (`web/package.json` differs only by the `test:e2e:local` line).
  - [Likely] REST HEAD calls send only `apikey` (as the tests pin). The local Kong adds the Bearer from `apikey` for `/rest/v1`; 3d's positive control on the local stack proves it, and 7c on staging (where the key may be the new `sb_secret_` format, which is why the Bearer is sent only on the auth call).
  - [Likely] `local-e2e.sh` reads `status -o json` with stderr dropped and parses it with `node` (on PATH wherever npm is). If the real CLI prints anything but JSON on stdout, the script stops with "has no API_URL" and the trap still stops the stack; L1 shows it.
  - [Uncertain] The scratch stack uses the copied `config.toml`'s `project_id`, so its containers share the `supabase_*_pulsebay-command-centre` names; that is why the running-stack refusal comes first, and why stop goes by `--workdir` only.
- Next: verifier — 3d green check, Proof L1 (`cd web && npm run test:e2e:local`, two equal `.temp` checksum blocks, no stack and no scratch afterwards, `sha256sum supabase/.temp/*` by hand before and after) and the row-counts positive control on a local stack (snapshot, one lead through the fixtures, snapshot, compare → exit 1, "leads: n → n+1").

#### orchestrator · Q-D answered · 2026-12-22
- Sankar chose (a): `vercel-production` as Vercel's production branch (owner step D4), and Claude's workstation logs out of Vercel at the end of step D (D7). Proposed architecture change 5 takes the no-login wording; the alternative clause is dropped.
- Sent Sankar D4 (create the branch at `origin/main`, Branch Tracking, read the Production · Canceled first deployment) and D7 (logout). Waiting on: the `ls-remote` commit and the first deployment's `dpl_…` id to record here. Also asked him to disconnect the Vercel MCP plugin, which is a Vercel login too.
- The CP0 (05a) and G6 (00c) pushes wait for D4.

#### orchestrator · owner step D4 · 2026-12-22
- `git ls-remote origin vercel-production` → `3739eddecc674193c30ec83c4fa267a9b388b9d2` (= `main`, the PR #18 merge). This is the commit recorded for T10 and AC-7; the branch must never move.
- Sankar reports Deployments has **0 entries** after creating the branch, so the branch creation did not trigger a deployment. Per spec D4's fallback, the project's first deployment will be the next push (Claude's next feature-branch push): Production, cancelled by guard 3, and that push gets no Preview. The orchestrator records that deployment's `dpl_…` id here when it appears, and the push after it must be a Preview.
- Consequence for G6: the first checkpoint push (05a CP0 or 00c) is "spent" on the first deployment. Plan for one extra push before relying on a Preview of the branch head.
- D7 done 2026-12-22: `npx vercel@latest logout` → "Success! Logged out!"; `vercel whoami` → "Logged out." The Vercel MCP plugin connection is separate; Sankar disconnects it through `/mcp`.
- 2026-12-22: Sankar confirmed Branch Tracking = `vercel-production` (saved) and cleared the Vercel MCP plugin's login through `/mcp`. Step D is done except recording the first deployment's `dpl_…` id at the next push (D4 fallback). Claude holds no Vercel login.

#### verifier · step 3d green check and Proof L1 · 2026-12-22 (logged by the orchestrator)
- Produced: nothing in the repo (scratch stacks removed; redacted L1 log in the session scratchpad, no keys).
  - Tool tests 37/37, 38/38, 19/19. Local loop: lint 0; typecheck 0; `npm test` 290/290; `test:hooks` 830/830; build 0. Scope: 5c0ab5f only the three scripts (mode 755), one `web/package.json` line, plan.md; "Must not change" empty.
  - **Proof L1** (`cd web && npm run test:e2e:local`, once, not retried): exit 0, 353 s; Playwright **356 passed (5.3 m), 0 failed, 0 flaky, 0 skipped** (`retries: 0`). `supabase/.temp` sha256 identical before and after in the main checkout (9 files) and the worktree. Stack stopped, no `supabase_*` container or volume left, scratch removed; `pb-pg17`/`pb-pg16` untouched. A second run while the stack was up refused with exit 1 and no scratch folder.
  - **Row-counts positive control:** with the legacy JWT service key (what local-e2e and CI pass as `E2E_SERVICE_ROLE_KEY`): exit 1, "staff_users: status 401, expected 200 or 206", no file. Raw: REST with `apikey` only → treated as `anon` (401 / 42501); with `apikey` + Bearer → 200. Auth with `apikey` + Bearer → 200 `X-Total-Count`. With the local `sb_secret_` key, `apikey` alone works; snapshots, `compare` (staff_users 0 → 1, leads 0 → 1, audit_events 85 → 87, auth.users 0 → 1, exit 1) and self-compare (exit 0) all as specified; no key in any output or file.
- State: **FAIL**
  - **F1 (FR-7):** REST table calls must send `Authorization: Bearer <key>` as well as `apikey`; with a legacy JWT key the local gateway does not add it. The tests pin `apikey` only, so they missed it.
  - **F2 (FR-8 step 7):** `supabase --workdir "$scratch" start` prints its status JSON (ANON_KEY, SERVICE_ROLE_KEY, SECRET_KEY, PUBLISHABLE_KEY, JWT_SECRET) to stdout, into L1's output. They are the CLI's fixed local demo keys, but the rule is "never printed". The stub `supabase` prints nothing, so the tests missed it.
- Open:
  - [Likely] `supabase --version` run from the repo root writes `supabase/.temp/cli-latest` before the "before" checksums (not from `web/`). Fix: run `--version` with `--workdir "$(mktemp -d)"` or from a neutral folder. Low risk (version cache, not a pin).
  - [Uncertain] For 7c (architect note): whether staging's key is legacy JWT or `sb_secret_`, and whether hosted accepts `sb_secret_` as a Bearer (locally it does).
  - Evidence `evidence/local-e2e-L1-2026-12-22.md` is committed after the fixes, from the green re-run.
- Next: tester — red cases for F1 (Bearer on table calls) and F2 (a stub `start` printing a canary key must not reach stdout or stderr); builder — attempt 1 of 3; verifier — L1 and the positive control again with the legacy key.

#### tester · step 3d findings F1–F2 (red) · 2026-12-22
- Read: CLAUDE.md, product.md, architecture.md; this plan ("verifier · step 3d green check and Proof L1", "builder · Step 3c", "tester · Step 3b"); spec FR-7, FR-8; `tests/tools/{row-counts,local-e2e}.test.mjs`; `scripts/{row-counts.mjs,local-e2e.sh}` (read-only).
- Produced (the `test:` commit that adds this entry; test files only, additive; no existing case changed):
  - `tests/tools/row-counts.test.mjs` +3 cases, suite "row-counts: Bearer on every call (step 3d F1, separate red check)": with a JWT-shaped canary (built in the test from made-up JSON) and an `sb_secret_` canary, all 10 calls (9 REST HEADs + auth) send `apikey: <key>` and `Authorization: Bearer <key>`, exit 0, the file holds the 10 counts, and the key is in no output or file; a 401 on `staff_users` with the JWT canary: the first call carries the Bearer, exit 1, neither the key nor its signature printed, no file.
  - `tests/tools/local-e2e.test.mjs` +3 cases, suite "local-e2e: step 3d findings". The stub `supabase` gains two opt-in modes (existing cases unaffected): `STUB_START_KEYS=1` makes `start` print a status JSON and table lines carrying canaries for ANON_KEY, SERVICE_ROLE_KEY, SECRET_KEY, PUBLISHABLE_KEY and JWT_SECRET; `STUB_START_FAIL=1` prints the same and exits 1 with an error on stderr. It also logs a `supabase-cwd|<PWD>|<args>` row (parseLog ignores it). Cases: F2 success (exit 0, no canary on stdout or stderr, keys still reach build and e2e, cleanup); F2 failed start (non-zero, no canary on either stream, no npm, stop `--no-backup`, scratch gone); version check (the [Likely] item): run from `web/` as npm does, `supabase --version` runs with neither a `--workdir` nor a working folder inside the repo.
- Red (from the worktree root): `node --test --test-name-pattern="step 3d F1|^F2: " tests/tools/row-counts.test.mjs tests/tools/local-e2e.test.mjs` → 5 tests, 0 pass, 5 fail:
  - F1 ×2: `AssertionError: Authorization on HEAD http://127.0.0.1:54321/rest/v1/staff_users?select=*` (actual `null`); F1 error case: `AssertionError: the first REST call has no Bearer`.
  - F2 ×2: `AssertionError: key values printed on stdout`, actual `['ANON_KEY','SERVICE_ROLE_KEY','SECRET_KEY','PUBLISHABLE_KEY','JWT_SECRET']`.
  - Version check (not in the pattern): `AssertionError: supabase --version ran from <tmp>/repo/web, inside the repo, with no --workdir`.
  - Files: row-counts 41 tests, 38 pass, 3 fail; local-e2e 22 tests, 19 pass, 3 fail. `cd web && npm run test:hooks`: 836 tests, 830 pass, 6 fail (exactly the 6 new; all 830 earlier cases pass). lint 0, typecheck 0.
  - Satisfiability (scratch copy outside the repo, deleted): Bearer added to the REST headers, `--version` run as `(cd / && supabase --version)`, start's output sent to a file and on failure printed with key fields masked → all 63 cases in the two files pass; a mutation printing the raw start log on failure turns the failed-start case red.
- State: done
- Assumptions / open issues:
  - [Certain] **Separate verifier red check: needed.** F1 is a service-key header and F2 is secret handling (keys never printed), both under the spec's rule that security and secret cases get their own red check. Command above (5 fail for the stated reasons); the version check is low risk and goes by this message.
  - [Certain] Builder note (existing static case "every supabase call except the version check carries --workdir \"$scratch\""): its call detector does not see `if ! supabase …`, so write the start as `supabase --workdir "$scratch" start -x … >"$log" 2>&1 || start_rc=$?`; and keep `--version` on a line matching `supabase --version` (e.g. `(cd / && supabase --version)` or `supabase --version --workdir "$dir"`), not `supabase --workdir "$dir" --version`.
  - [Likely] Real `start` output may differ from the stub's lines; the fix should not print start's stdout at all on success, and on failure mask every key field (or show only stderr). L1's re-run proves it on the real CLI.
  - [Uncertain] Whether hosted staging accepts an `sb_secret_` key as a Bearer on REST (architect note for 7c); the tests pin both headers for both formats.
- Next: verifier — separate red check for F1–F2 (5 fail, messages above); then builder attempt 1 of 3.

#### builder · step 3d F1–F2 fix · 2026-12-22
- Read: CLAUDE.md, product.md, architecture.md; this plan ("verifier · step 3d green check and Proof L1", "tester · step 3d findings F1–F2 (red)" incl. its builder note); spec FR-7, FR-8; `tests/tools/{row-counts,local-e2e}.test.mjs` (read-only, e33730d); `scripts/{row-counts.mjs,local-e2e.sh}`. Finished an interrupted builder session's uncommitted edits to the two scripts after reviewing them; nothing discarded.
- Produced: the `build:` commit that adds this entry (only `scripts/row-counts.mjs`, `scripts/local-e2e.sh` and this entry; no test path touched):
  - **F1** `scripts/row-counts.mjs`: the 9 REST HEADs now send `Authorization: Bearer <key>` as well as `apikey` (the auth admin call already did); header comment updated. Key still never printed.
  - **F2** `scripts/local-e2e.sh`: `supabase --workdir "$scratch" start -x … >"$scratch/start.log" 2>&1 || start_rc=$?` (the form the tester's static case needs). Prints only "starting the scratch stack"; on success the log is deleted unread; on failure it prints the exit code and the log through `mask_secrets` (a `node` filter masking JSON fields named *KEY*/*SECRET*/*TOKEN*/*PASSWORD*/*JWT*, the rest of any line whose label names one, JWT-shaped and `sb_…_` tokens, and URL passwords), or a "could not be masked" line if the filter fails; then `exit 1`, so the trap still stops the stack and removes the scratch folder.
  - **Version check** ([Likely] item): `cli_version=$( (cd / && supabase --version …) …)`, so the CLI never runs inside the repo and cannot write `supabase/.temp/cli-latest`.
- Proof (worktree, local): `node --test tests/tools/row-counts.test.mjs tests/tools/local-e2e.test.mjs` 63 tests, 63 pass, 0 fail (row-counts 41, local-e2e 22, incl. the 6 step-3d cases); `bash -n scripts/local-e2e.sh` clean; `cd web`: `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` 290/290 (13 files); `npm run test:hooks` 836 tests, 836 pass, 0 fail; `npm run build` exit 0. `test:e2e:local` (L1) not run, per the orchestrator (verifier runs it); `test:db` not run (no SQL change). No hosted call.
- State: done · fix attempts used: 1
- Assumptions / open issues:
  - [Certain] Only the two scripts and plan.md changed; no test path, `web/package.json` unchanged.
  - [Likely] The real CLI's start output may use a table layout different from the stub; on success none of it is shown, so only a failed start relies on the masking. L1's re-run proves the success path on the real CLI (no key in the output).
  - [Likely] `db reset --local` and `stop` print no keys (L1's first run showed only start's status block); the L1 re-run confirms.
  - [Uncertain] Hosted staging with an `sb_secret_` key as a Bearer on REST (architect note for 7c), unchanged from the tester's entry.
- Next: verifier — green check + L1 re-run + row-counts positive control with the legacy JWT key.

#### verifier · step 3d F1–F2 separate red check · 2026-12-22 (run in parallel with the builder; logged by the orchestrator after d43cd23)
- Read: CLAUDE.md, architecture.md; this plan ("verifier · step 3d green check and Proof L1", "tester · step 3d findings F1–F2 (red)"); commit e33730d (test files and diff). Run in a detached scratch worktree at e33730d (removed afterwards); the 00c worktree untouched.
- Produced: nothing (read-only) · commands and counts:
  - `node --test --test-name-pattern="step 3d F1|^F2: " tests/tools/row-counts.test.mjs tests/tools/local-e2e.test.mjs` → 5 tests, 0 pass, 5 fail: F1 ×2 `Authorization on HEAD http://127.0.0.1:54321/rest/v1/staff_users?select=*` (actual null); F1 401 case `the first REST call has no Bearer`; F2 ×2 `key values printed on stdout` (all five key names).
  - Full files: row-counts 41 / 38 pass / 3 fail (the F1 cases); local-e2e 22 / 19 pass / 3 fail (two F2 cases plus the version check: `supabase --version ran from <tmp>/repo/web, inside the repo, with no --workdir`). 38 and 19 match the earlier green counts.
  - `node --test "../tests/{hooks,tools}/*.test.mjs"` from web/ → 836 / 830 pass / 6 fail, exactly the 6 new cases (needs `web/node_modules`; the first run without it failed the vite and playwright cases, which is the set-up, not the tests).
  - Diff: `git show --numstat e33730d` → +83 local-e2e test, +65 row-counts test, +19 plan.md, 0 deletions; existing cases unchanged; the stub's new modes only switch on with STUB_START_KEYS or STUB_START_FAIL. Test paths and plan only.
- State: PASS
- Assumptions / open issues:
  - [Certain] Each new case fails for the reason the tester gave, not a syntax or set-up error; no new case passes before the fix.
  - [Certain] The F2 failure messages show key names only. The F1 failure diffs print the expected `Bearer <canary>` value (made-up canaries built in the test). This shows only while red, is not a real key and not a fail reason. Orchestrator decision (technical, pre-approved): left as is; a made-up canary in a red diff is harmless and changing it now would churn green tests.
- Next: verifier — green check of d43cd23 (full local loop, scope check), then L1 again and the row-counts positive control with the legacy JWT key.

#### verifier · step 3d green check and Proof L1 (re-run after F1–F2) · 2026-12-22 (logged by the orchestrator)
- Read: CLAUDE.md, product.md, architecture.md; this plan (step 3, 3a–3d and the step-3d entries); commits d43cd23 and 9e97dd8; `scripts/{local-e2e.sh,row-counts.mjs}`.
- Produced: nothing (read-only; scratch stack and logs in the session scratchpad, no keys kept) · commands and counts:
  - Local loop (9e97dd8): lint 0; typecheck 0; `npm test` 290/290 (13 files); `test:hooks` 836/836; build 0. Tool tests 100/100 (find-preview 37, row-counts 41, local-e2e 22), incl. the 6 step-3d cases. `test:db` not run (no SQL change).
  - Scope: d43cd23 only `scripts/local-e2e.sh`, `scripts/row-counts.mjs`, plan.md; no test path. 9e97dd8 plan.md only.
  - **Proof L1** (`cd web && npm run test:e2e:local`, once, not retried): exit 0, 356 s; Playwright **356 passed (5.3 m)**, 0 failed, 0 flaky (`retries: 0`); run scope ok, protected rows unchanged. `.temp` checksums identical in the main checkout (9 files) and the worktree before, after L1 and after the control; the worktree `cli-latest` timestamp unchanged during L1. Output scanned for the real local key values and `eyJ…`/`sb_…_` tokens: none. Afterwards no `supabase_*` container, volume or network; scratch gone; `pb-pg16`/`pb-pg17` untouched.
  - **Row-counts positive control** (legacy JWT service key): snapshot 1 exit 0 (staff_users 4, was 401 before the fix); one `create_lead` → 200; `compare` → exit 1, "leads: 0 → 1", "audit_events: 98 → 99"; self-compare → exit 0. No key in any output or file.
  - Evidence: `evidence/local-e2e-L1-2026-12-22.md`.
- State: **PASS**
- Assumptions / open issues:
  - [Certain] F1 and F2 fixed on the real stack and CLI.
  - [Certain] The verifier's own manual `supabase --version` from the worktree root rewrote the git-ignored `cli-latest` with the same content (checksum unchanged); not the script.
  - [Uncertain] Unchanged for 7c (architect): staging's key format, and whether hosted REST accepts an `sb_secret_` key as a Bearer.
- Next: orchestrator — step 4a CP1 (push, PR run).

#### orchestrator · step 4a CP1 · 2026-12-22
- Pushed `feat/00c-staging-and-release-path` (first push) at 43a2c23 and opened draft PR #19 (checkpoint runs only; not for review).
- PR run 51100157249: **success**; jobs changes, db, e2e, web, summary, all-green all green. Wall time 15:46:35 → 15:54:31 UTC = **7 m 56 s**.
- Next: 4b — tester commits N1a and N1b on their proof branches, builder commits the P1 plant (decided 2026-12-21), each branch forked from 43a2c23; then 4c dispatches, one at a time.

#### tester · step 4b · 2026-12-22 (logged by the orchestrator)
- Read: CLAUDE.md; plan.md step 4 (4b–4d); spec.md Test strategy "Hosted proofs" (N1a, N1b); `web/e2e/hosted/hosted.spec.ts` and `web/e2e/helpers/hosted-checks.ts` (`HOSTED_ROW_TITLES`) at 43a2c23; `scripts/hosted-gate.mjs` header.
- Produced: `proof/00c-n1-rename` 95b5c1c (N1a: title "Hosted: email code on" → "Hosted: email code on (renamed)"), `proof/00c-n1-skip` ae9969f (N1b: `test.skip` on "Hosted: email code on"). Both from CP1 head 43a2c23, one `test:` commit each touching only `web/e2e/hosted/hosted.spec.ts`, pushed, never merged. oxlint on the file: 0 problems.
- State: done
- Assumptions / open issues: [Certain] `HOSTED_ROW_TITLES` unchanged, so the gate still expects "Hosted: email code on". [Likely] N1a: the "(renamed)" test may also appear in the summary as an extra row; the gate fails either way.
- Next: 4c dispatches; 4d verifier.

#### builder · step 4b (P1 plant) · 2026-12-22 (logged by the orchestrator)
- Read: CLAUDE.md, plan.md step 4 and P1, spec Test strategy "Hosted proofs" (N8/P1), `.github/workflows/regression.yml`, `tests/hooks/repo-config.test.mjs` (N8 block).
- Produced: `proof/00c-n8-port` from 43a2c23, commit 5b3a508 (`build:`), pushed: a "Proof P1: planted listener on 54324" step (`python3 -m http.server 54324 --bind 0.0.0.0 &`, then `ss -ltn`) right after checkout, before setup-cli and the reference start. YAML parses; `test:hooks` 836/836. No dispatch.
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] Placed after checkout, not before it: a plant before checkout breaks repo-config's N8 negative control (it expects the reserve step as step 2); after checkout still meets P1's "before the reference start". [Likely] The background listener holds 54324 until the job ends.
- Next: 4c dispatch on each branch, one lane; 4d verifier.

#### orchestrator · step 4c dispatch N1a · 2026-12-22
- Dispatched `regression.yml -f target=dev` on `proof/00c-n1-rename` (standing dev permission): run 51102474887, created 15:56:48 UTC. Sankar told to expect the failure email and report its arrival time. N1b and P1 follow one at a time after it ends.

#### orchestrator · step 4c N1a result and email · 2026-12-22
- Run 51102474887 (`proof/00c-n1-rename`): **failure**, 15:56:48 → 16:07:50 UTC; the only failed step is "Hosted-row gate" (as expected). Detail checks (Playwright green, "missing — counted as failed") are 4d's.
- **N1a email (AC-5 N1):** Sankar reported the GitHub failure email arrived at **21:38 IST (16:08 UTC)**, under a minute after the run ended (21:37:50 IST).
- N1b dispatched: run 51105052571, created 16:08:04 UTC; P1 follows when it ends.

#### orchestrator · step 4c N1b result and email; P1 dispatched · 2026-12-22
- Run 51105052571 (`proof/00c-n1-skip`): **failure**, 16:08:04 → 16:19:52 UTC; the only failed step is "Hosted-row gate" (as expected). Detail checks are 4d's.
- N1b failure email: Sankar reported it arrived at **21:50 IST (16:20 UTC)**, under a minute after the run ended (21:49:52 IST).
- P1 dispatched on `proof/00c-n8-port`: run 51107876993, created 16:20:14 UTC.

#### verifier · step 4d proof check · 2026-12-22 (logged by the orchestrator)
- Read: CLAUDE.md; architecture.md (Release & regression policy, evidence rules); plan.md step 4 (4b–4d) and the tester 4b, builder 4b P1 and orchestrator 4c entries; spec.md "Hosted proofs" N1a/N1b/P1, N1–N3. Runs (regression.yml, target dev, attempt 1 each): 51102474887 (`proof/00c-n1-rename` 95b5c1c, failure), 51105052571 (`proof/00c-n1-skip` ae9969f, failure), 51107876993 (`proof/00c-n8-port` 5b3a508, success).
- Produced (committed by the orchestrator, byte-identical to each artifact's `summary.md`, sha256 checked): `evidence/N1a-51102474887-attempt-1-summary.md`, `evidence/N1b-51105052571-attempt-1-summary.md`, `evidence/P1-51107876993-attempt-1-summary.md`.
  - Diff scope: each proof branch is one commit from 43a2c23 (N1a, N1b `test:` on `web/e2e/hosted/hosted.spec.ts` only; P1 `build:` on `.github/workflows/regression.yml` only).
  - **N1a: PASS.** Playwright 368 passed, 0 failed, 0 skipped. Summary row "Hosted: email code on | missing — counted as failed"; "Failed tests (1)" lists it once. Only "Hosted-row gate" red: "- Hosted: email code on: missing — counted as failed", exit 1. Failure email 21:38 IST (run ended 21:37:50 IST).
  - **N1b: PASS.** Playwright 367 passed, exactly 1 skipped ("Hosted: email code on"). The row reads "fail". Only the gate red, naming the row. Failure email 21:50 IST (run ended 21:49:52 IST).
  - **P1: PASS.** "net.ipv4.ip_local_reserved_ports = 54320-54329" printed; `ss -ltn` shows "0.0.0.0:54324 LISTEN" from the planted listener (started 9 s before the reference; held to job end). "Supabase is up after about 63s of waiting"; no "port was taken" / "address already in use". Parity 9 of 9 migrations, 0 of 666, 0 of 107; "Hosted-row gate: 11 of 11 rows passed"; 368 passed.
  - Masking: no dev ref, supabase host, JWT, `sb_secret_` key, DB credentials or non-loopback IP in any job log or summary; no `dev.error.txt` produced.
- State: PASS (N1a, N1b, P1)
- Assumptions / open issues:
  - [Likely] P1's reference started on the first try: inferred from timing and the absent retry text (the retry message is printed only on failure).
  - [Uncertain, for the reviewer at 9c] The Playwright HTML report in each artifact names the dev host 10 times (smoke step titles, guard messages). Pre-existing, outside N3, no keys or credentials. Whether staging/prod artifacts should mask hosts too.

#### orchestrator · step 4 closed · 2026-12-22
- Evidence committed; proof branches `proof/00c-n1-rename`, `proof/00c-n1-skip`, `proof/00c-n8-port` deleted locally and on origin. The HTML-report host note goes to the reviewer at 9c.
- Next: step 5 (G4 targets and prod smoke; owner step A done).

#### tester · step 5a (red) · 2026-12-22
- Read: CLAUDE.md, product.md, architecture.md (test paths, Release & regression policy, fixture rules); plan.md step 5 and the 4b–4d entries; spec.md FR-1, FR-3, FR-7, FR-10, AC-1, AC-4 and Test strategy; `web/e2e` (helpers/env.ts, fixtures/guard.ts, reset.ts, fixtures.setup.ts, run-scope.teardown.ts, playwright.config.ts, smoke/smoke.spec.ts, helpers/parity.ts, hosted/*.spec.ts, helpers/hosted-checks.ts, helpers/service.ts, speed/speed-data.setup.ts); `.github/workflows/regression.yml`; `tests/hooks/repo-config.test.mjs`, `tests/tools/{playwright-projects,fixture-hygiene}.test.mjs`.
- Produced (commit `test: 00c step 5a targets, prod smoke and guards (red)`):
  - `web/e2e/fixtures/guard.spec.ts`: a 5a section (its header holds the test-only interfaces for 5c) covering e2eTarget/isHostedTarget, the guard pairing table (6 targets × 9 hosts × 4 CI values), reset passing `target`, guardDeployed against a local server, isDeployedHostAllowed (19 rows), fixtures.setup.ts / hosted.spec.ts / speed-data static reads, run scope and teardown on staging and prod, prod child runs (`--list`: only smoke; key, host and app-env refusals), smoke reading its origin from `<base>/build-target.json`. FR-10 item 12 (run-scope skip text "not local, dev or staging)").
  - `web/e2e/guards/parity-target.spec.ts` (new): readParityInputs/compareParity with a target (FR-3.6).
  - `tests/tools/playwright-projects.test.mjs`: FR-10 item 14 (hosted and speed-data on dev and staging; globalTimeout 25 min dev/staging, 12 min otherwise); staging list, prod list `[smoke]`, the two config throws.
  - `tests/hooks/repo-config.test.mjs`: FR-10 items 1–8 (7: summary on every run, none of the hosted rows on smoke_only; 8: artifact names with `-smoke-only`); a new FR-1 section (checks render each kind of run as GitHub would: two nightlies, dev and staging dispatches, staging smoke_only, a dev dispatch with smoke_only, prod; on the success and failure paths), 60 negative controls in 11 groups, a fixture self-check, and the staging-constant check (guard.ts ⇔ scripts/row-counts.mjs).
  - `tests/hooks/fixtures/regression-fr1.yml` (new): an FR-1-shaped workflow, test input only, so every check and control is green on a correct file before 5d.
  - spec.md Test strategy: "Test-only interfaces (tester, step 5a)" and "FR-1 fixture" bullets.
- Red (exact):
  - Local loop: lint 0, typecheck 0, `npm test` 290/290, `test:hooks` 865 tests, 842 pass, **23 fail** (all new or FR-10 cases; every 00a/00b/1a–4 case still green).
  - guards project (local, no stack): 424 tests, 324 passed, **100 failed**. The reasons:
    - `TypeError: guardModule.isDeployedHostAllowed is not a function` (19);
    - `guardModule.guardDeployed is not a function` (12, plus 2 static reads);
    - `TypeError: envModule.isHostedTarget is not a function` (7);
    - pairing: `E2E guard refused: host texcenwknwziuqgunmzr.supabase.co is not the local stack or dev` where staging + the staging host must pass;
    - prod child runs: `Error: Project(s) "hosted" not found. Available projects: "guards", "fixtures", "auth", "e2e", "smoke"` (expected `Available projects: "smoke"`), and no "E2E guard refused: E2E_TARGET=prod must not carry a service key" in the output;
    - smoke with E2E_BASE_URL: `Smoke needs the Supabase URL the app was built with … set E2E_SUPABASE_URL` instead of "E2E guard refused";
    - run scope: the skip text still ends "not local or dev)";
    - parity-target: labels still say dev; readParityInputs reads dev.txt for staging.
  - playwright-projects (7):
    - "exactly one hosted project on staging (got guards, fixtures, auth, e2e, smoke)";
    - "E2E_TARGET=staging lists exactly one speed-data project" (0);
    - "E2E_TARGET=staging globalTimeout (ms)" 720000 vs 1500000;
    - staging list = the 5 base projects;
    - prod list = the 5 vs `['smoke']`;
    - prod without base: no "E2E_TARGET=prod needs E2E_BASE_URL";
    - remote base with local: "the listing fails" (exit 0).
  - repo-config (16):
    - crons `["30 20 * * *"]`;
    - `target options ["dev"]`, `no smoke_only input`;
    - `concurrency.group is "regression-${{ inputs.target || 'dev' }}"`, `staging nightly: group regression-dev`;
    - `staging nightly: env.TARGET is "dev", expected staging`;
    - `a secret outside the selection rule in step "Check dev is up": DEV_SUPABASE_URL: ${{ secrets.DEV_SUPABASE_URL }}` (and 7 more);
    - summary `--target is "dev"` on staging, `--base-url is "http://127.0.0.1:4173"`, `the summary passes 11 --hosted-row on smoke_only`, no `--job "db=not run (SQL checks never run against hosted projects)"`;
    - `staging nightly, attempt 1: artifact "regression-evidence-dev", expected regression-evidence-staging`, `…expected regression-evidence-staging-smoke-only`;
    - the parity step has 0 selection-rule lines; the staging twins write dev.txt;
    - `no prod-smoke job`, `prod dispatch: the regression job runs`;
    - Find the Preview, Smoke under prod rules and the row counts missing;
    - staging host: `scripts/row-counts.mjs` and `guard.ts` hold no staging ref.
- Satisfiability: in a scratch copy (deleted), with the FR-1 fixture as regression.yml and the staging constant in guard.ts and row-counts.mjs, repo-config went 108/109. The one failure, the production-gate.sh file mode, only happened because the copy isn't a git repo. Every FR-1 control also ran on that "real" file. The playwright-projects and guards cases are proven by 5c's harness (they need no workflow).
- **Needs the verifier's separate red check (5b), security-relevant:**
  - guard pairing (staging host only with `target: "staging"`; dev and local refuse it; CI rules);
  - reset target;
  - guardDeployed and isDeployedHostAllowed;
  - the prod child runs (only smoke; the service-key, host and app-env refusals; no "dummy-service-key" in output);
  - smoke's origin from build-target.json;
  - playwright-projects prod `[smoke]` and the two throws;
  - repo-config secrets (FR-1.4), prod-smoke (FR-1.5) and the smoke_only block (FR-1.3.10–13), with the staging-constant check.
  - Low-risk and covered by the exact messages above: e2eTarget, labels, globalTimeout, the summary and upload names, crons and inputs.
- State: done
- Assumptions / open issues:
  - [Certain] Pass-today cases are labelled "characterization" (dev e2eTarget rows, target dev + staging host refused, dev parity labels and files, the dev list without csp, the local 127.0.0.1 base, FR-1.4's "no PROD_").
  - [Certain] **Change to an existing test, for Sankar's approval (not in FR-10):** this feature's own 1a N1 gate negative-control test assumed the phase-1 file (no smoke_only input, regression the last job). Unchanged, it would go red at 5d on a correct file. Its base now removes the smoke_only input, and the gate is inserted after the regression job's last step instead of at the end of the file. Every assertion is unchanged and equally strict; two self-checks were added.
  - [Likely] The FR-1 checks compare rendered values, so the builder's YAML need not copy the fixture's layout. An empty rendered env value counts as unset (the harness reads those variables with `||`).
  - [Likely] The prod child runs use `--list`, so they need 5c's rule that smoke reads `build-target.json` per worker, not at config load.
  - [Uncertain] The staging check (`guard.ts` ⇔ `row-counts.mjs`) expects exactly one non-dev 20-letter ref in each file's code; 6a adds `vercel.json`.
  - Owner steps C/E (staging secrets, Vercel): nothing in 5a or 5c is blocked; the S1/R1 staging proofs need them.
- Next: verifier — 5b red check (the security cases above); then tester 5c (harness).

#### tester · step 5c (harness) · 2026-12-22
- Read: plan.md step 5; spec.md FR-3.1–3.8; the 5a interface header in `web/e2e/fixtures/guard.spec.ts` and `guards/parity-target.spec.ts`; the harness files below.
- Produced (commit `test: 00c step 5c harness for targets, prod smoke and guards`), harness files only:
  - `helpers/env.ts`: `staging` target and `isHostedTarget`;
  - `fixtures/guard.ts`: target pairing (`STAGING_HOST` texcenwknwziuqgunmzr.supabase.co), `isDeployedHostAllowed` and `guardDeployed` (GET `<base>/build-target.json` only, redirects refused);
  - `fixtures/reset.ts` and `helpers/service.ts`: pass `target`;
  - `fixtures.setup.ts`: guard with target, then `guardDeployed` if `E2E_BASE_URL` is set, else `guardBuild`; the hosted-account check on dev or staging;
  - `fixtures/run-scope.teardown.ts`: staging works as dev does; skip text "not local, dev or staging";
  - `playwright.config.ts`: prod has only smoke and no webServer, and throws "E2E_TARGET=prod needs E2E_BASE_URL"; a remote base only with staging or prod; hosted and speed-data on dev and staging; 25 or 12 minutes;
  - `smoke/smoke.spec.ts`: prod load-time rules (key, host, app env) with no request; with a base, the origin comes from `<base>/build-target.json` through a per-worker fixture; the `supabase-origin` annotation;
  - `helpers/parity.ts` and `hosted/parity.spec.ts`: target files and wording (dev byte-identical);
  - `helpers/hosted-checks.ts` `assertSmtpTarget`, and `hosted/hosted.spec.ts` calls it first;
  - `speed/speed-data.setup.ts`: FR-10 item 16 line.
- Results:
  - Local loop: lint 0, typecheck 0, `npm test` 290/290.
  - guards project 424/424 (was 324/424 at 5a).
  - `npm run test:smoke` against vite preview with dummy `VITE_*`: 7 passed.
  - `tests/tools/playwright-projects.test.mjs` 11/11.
  - `test:hooks` 865 tests, 850 pass, **15 fail**, all `regression.yml` cases waiting for builder 5d (crons, inputs, target expression, secrets, parity selection and staging twins, jobs, step matrix, target steps, smoke_only, summary, upload, prod-smoke). The staging-constant check is green now.
  - `git diff 0b54761 -- web/e2e/fixtures/guard.spec.ts web/e2e/guards/parity-target.spec.ts tests/` is empty: no 5a assertion changed.
- State: done
- Assumptions / open issues:
  - [Certain] Four of the changed files aren't in plan 5c's list: `fixtures/reset.ts`, `helpers/service.ts`, `hosted/parity.spec.ts` and `helpers/hosted-checks.ts`. They're all harness (test paths), and 5a's interfaces need them: the guard callers pass `target`, the parity spec reads the target, and `assertSmtpTarget` lives there.
  - [Certain] `guard()` with no target keeps 00a's rule, so every older guard case is unchanged. All harness callers now pass E2E_TARGET, so `E2E_TARGET=dev` with a local URL is refused (it used to be allowed). CI's local job uses `local`, so nothing changes there.
  - [Likely] `fixtures.setup.ts` calls `guardDeployed` with `expectAppEnv` set to the target, so the staging Preview must be built with `VITE_APP_ENV=staging` (FR-7, owner step C/E).
  - [Uncertain] The SMTP row on staging needs a staging regression account (owner step). The staging proofs S1 and R1 need owner steps C and E.
- Next: verifier — 5b red check on 0b54761 (then 5e checks this commit's diff); builder 5d after 5b.

#### orchestrator · tester 5a/5c decisions · 2026-12-22
- Decision (technical, pre-approved; not a Sankar gate): accept the tester's equally strict rewrite of 1a's hosted-row-gate negative-control base (drops the smoke_only input, inserts the gate after the regression job's last step; every assertion unchanged, two self-checks added). Reason: unchanged, it would fail at 5d on a correct workflow; CLAUDE.md counts an equally strict rewrite as technical.
- Decision (technical): accept 5c's four extra harness files (`fixtures/reset.ts`, `helpers/service.ts`, `hosted/parity.spec.ts`, `helpers/hosted-checks.ts`), all test paths the 5a tests need.
- Next: verifier 5b separate red check on 0b54761 (scratch worktree) in parallel with builder 5d on HEAD. To check before S1: the staging Preview is built with `VITE_APP_ENV=staging`.

#### builder · step 5d · 2026-12-22
- Read: CLAUDE.md, architecture.md; spec.md FR-1 (1.1–1.6), FR-3, FR-7; plan.md step 5 and the entries "tester · step 5a (red)", "tester · step 5c (harness)", "orchestrator · tester 5a/5c decisions"; `tests/hooks/fixtures/regression-fr1.yml` and the FR-1 checks in `tests/hooks/repo-config.test.mjs` (read-only); `.github/workflows/regression.yml`; `scripts/row-counts.mjs`.
- Produced (commit `build: 00c step 5d targets, prod smoke, staging host`): `.github/workflows/regression.yml` only, per FR-1.1–1.6:
  - the staging cron `30 21 * * 2,6`; inputs `target` [dev, staging, prod] and `smoke_only`; the FR-1.1 target expression in `env.TARGET`, the concurrency group, the job name and the job `if` (`!= 'prod'`); job `permissions` `contents: read`, `deployments: read`;
  - every secret read in the FR-1.4 selection-rule form, in step env only ("Check `<target>` is up", parity, Build, the two row-count steps, E2E tests); parity writes `<target>.txt` / `<target>.error.txt` (dev unchanged);
  - Find the Preview (staging only, `GH_TOKEN: ${{ github.token }}` only); Build dev only; Row counts before / after and compare (staging `smoke_only`); E2E tests skipped on `smoke_only`, with `E2E_TARGET: ${{ env.TARGET }}`, `E2E_BASE_URL` from the Preview and `E2E_EXPECT_VERCEL_HEADERS` "1" on staging; Smoke under prod rules (no secret, `E2E_EXPECT_APP_ENV: staging`); a Summary with the 11 hosted rows and a `smoke_only` Summary without them (`--job "db=not run (SQL checks never run against hosted projects)"`, Preview base URL on staging); upload name with `-smoke-only`; the hosted-row gate `always() && !smoke_only`;
  - the new `prod-smoke` job (dispatch with `prod` only; `contents: read`; 15 minutes; checkout, setup-node, `npm ci`, Chromium, smoke with the five FR-1.5 env keys, summary `--target prod`, upload `regression-evidence-prod…`); no `secrets.` in it.
  - Comments updated for the three targets. No `secrets.` or `PROD_` in any comment, so `grep -n 'secrets\.' .github/workflows/regression.yml` shows only the 13 step-env reads.
  - `scripts/row-counts.mjs`: no change (3c built it with the staging constant, `texcenwknwziuqgunmzr`); repo-config's staging-constant check is green.
- Proof (local): lint 0; typecheck 0; `npm test` 290/290; `npm run test:hooks` **865/865** (was 850/865); build exit 0; guards project (`E2E_TARGET=local`) 424/424; `npm run test:smoke` against vite preview with dummy `VITE_*` 7/7; YAML parses (PyYAML). With comments stripped the workflow equals the FR-1 fixture line for line.
- State: done · fix attempts used: 1 (a header comment containing the literal `PROD_` tripped the FR-1.4 "PROD_ nowhere" check; reworded).
- Assumptions / open issues:
  - [Certain] No test path, `web/src/**`, `supabase/**` or `web/package.json` touched; no workflow dispatched; nothing pushed.
  - [Certain] The Summary's `--base-url` renders `${{ steps.preview.outputs.url }}` inline in `run` (repo-config reads the rendered value). The value is only ever set by `find-preview.mjs`, which accepts only an `https:` URL on a `.vercel.app` host, so there's no script-injection path from it.
  - [Likely] Before S1, the staging Preview must be built with `VITE_APP_ENV=staging` (plus staging's `VITE_SUPABASE_URL` and anon key) in Vercel's Preview env vars (owner step D): `guardDeployed` and smoke compare `/build-target.json`'s `appEnv` with `staging`.
  - [Likely] Staging runs need owner steps C and E (the four `STAGING_*` secrets, the staging regression account for the SMTP row). Until E, a staging dispatch fails at "Check staging is up".
  - [Uncertain] The dev path is checked only by repo-config until D1 (a dev dispatch on the branch head after CP2, plan 7c/7d) runs it live.
- Next: verifier — 5e green check.

#### verifier · step 5b separate red check · 2026-12-22 (run in parallel with builder 5d; logged by the orchestrator)
- Read: CLAUDE.md, architecture.md; plan.md step 5, "tester · step 5a (red)", "tester · step 5c", "orchestrator · tester 5a/5c decisions"; spec FR-1, FR-3, FR-10, Test strategy; 0b54761 (in a detached scratch worktree, removed) and the 0b54761..956d3e4 diff.
- Produced: nothing (read-only). On 0b54761: lint 0; typecheck 0; `test:hooks` 865 / 842 pass / 23 fail (repo-config 16, playwright-projects 7); guards project (E2E_TARGET=local, no stack, dummy-VITE build) 424 / 324 / 100 fail. "Must not change" prints nothing.
- State: **PASS**
- Assumptions / open issues:
  - [Certain] Each security case fails for its stated reason: guard pairing (target ignored; staging host refused "is not the local stack or dev"); reset with target staging refused; `guardDeployed` (14) and `isDeployedHostAllowed` (19) "is not a function"; prod child runs list 5 projects, key/host/app-env refusal texts absent, "dummy-service-key" never in child output; smoke origin not from build-target.json; playwright-projects prod not `[smoke]`, no throws; repo-config 8 secrets outside the selection rule, no prod-smoke job, smoke_only not wired, staging constant `[]` in guard.ts.
  - [Certain] Characterization rows and all 60 FR-1 negative controls, the fixture self-check and the 1a/N3/S6a controls green; every older case green except the 3 run-scope skip lines (FR-10 item 12).
  - [Certain] No assertion loosened (00b secret controls all in `FR1_CONTROLS.secrets` plus 7 more; the 1a N1 base rewrite equally strict); 956d3e4 touches no 5a file.
  - [Likely] Wording nit: on staging a missing/foreign run record prints "Run scope: skipped on dev (…)" (FR-3.3 "staging behaves exactly like dev"). Not a fail; a target-named message may come later as an approved test change.
- Next: verifier 5e green check of fcfbd05.

#### verifier · step 5e green check · 2026-12-22 (logged by the orchestrator)
- Read: CLAUDE.md, architecture.md, plan.md step 5 and its entries; commits 0b54761, 956d3e4, fcfbd05, 20e60f8; `regression.yml`.
- Produced: nothing (read-only). lint 0; typecheck 0; `npm test` 290/290; `test:hooks` **865/865**; build 0; guards project (local, dummy build) **424/424**; `npm run test:smoke` **7/7**; `npm run test:e2e:local` once: exit 0, **497 passed** (5.3 min), run scope ok, protected rows unchanged; no `eyJ`/`sb_secret_`/`sb_publishable_`/`dummy-service-key` in the log; `.temp` checksums identical (main checkout 9 files, worktree); stack and scratch gone; other containers untouched.
- 5a files unchanged through HEAD; 956d3e4 only `web/e2e/**` harness (5c list + the 4 accepted extras); fcfbd05 only `regression.yml` and plan.md.
- Secrets by eye: 13 reads, all the FR-1.4 form, all in step `env:` (Check up, Parity, Build (dev), Row counts ×2, E2E tests); none at workflow/job level; "Smoke under prod rules", "Find the Preview" (`github.token` only) and the `prod-smoke` job read none; no `PROD_` in the workflows. YAML parses. "Must not change" prints nothing.
- State: **PASS**
- Assumptions / open issues:
  - [Certain] Only the `local` target ran live; dev, staging, prod and smoke_only paths are proven at D1, S1, R1 (7c–7e).
  - [Likely, reviewer 9c] Both Summary steps put `${{ steps.preview.outputs.url }}` inline in `run` (only `find-preview.mjs` sets it, `https:` `.vercel.app` only); a step env variable would be safer if repo-config allows.
  - [Likely] Before S1: the Preview built with `VITE_APP_ENV=staging` plus staging's URL and anon key; staging dispatches need owner steps C and E.
- Next: step 6 (tester 6a, G5 headers and CSP).

#### tester · step 6a (red) · 2026-12-22
- Read: CLAUDE.md, product.md, architecture.md (test paths, Release & regression policy, fixture rules); plan.md step 6 and the step 5 entries; spec.md FR-5, FR-6.1–6.7, AC-3, Test strategy ("FR-5 and FR-6"); `web/vercel.json`, `.github/workflows/regression.yml`, `web/e2e/smoke/smoke.spec.ts`, `web/e2e/playwright.config.ts`, `tests/hooks/repo-config.test.mjs`.
- Produced (commit `test: 00c step 6a headers, CSP checker and listener (red)`):
  - new `web/e2e/guards/headers.spec.ts` (36 cases): its header fixes `checkSecurityHeaders`'s exact problem lines; the passing set copied from `vercel.json` at test time; the FR-6.1 set under both phases; names in any case (lower, upper, `Headers`); another 20-letter supabase.co host allowed; 31 planted sets, each refused with exactly one exact line (5 missing, 5 wrong values, `'unsafe-inline'`/`'unsafe-eval'` in script-src, `*`, `https:`, `http://127.0.0.1:54321`, `https://evil.example.test`, a 19-letter supabase.co host, origin missing, `'self'` missing from connect-src, `default-src 'self'`, object-src/base-uri/frame-ancestors missing, `https:` in img-src, wrong phase both ways, both keys, no CSP); "no security headers" (6e's negative control: the five missing lines in order, then the CSP line); static reads: `smoke/headers.ts` and `smoke/csp-listener.ts` import nothing from helpers/ or fixtures/ (headers.ts: no node:fs, code never names vercel.json), and smoke.spec.ts likewise (characterization).
  - `web/e2e/smoke/smoke.spec.ts`: test 5 "5. security headers on /, /leads and /build-target.json" (skips unless `E2E_EXPECT_VERCEL_HEADERS=1`; Node fetch, 200 first, checker [] per path, phase from `E2E_CSP_REPORT_ONLY`, `/build-target.json` content-type `application/json`); the permanent "self-test: the CSP listener records an inline-script violation (report-only and enforced)"; the placeholder `cspConsole` fixture and the `securityHeadersChecker()` loader (6c replaces their bodies only).
  - `tests/hooks/repo-config.test.mjs`: the `vercel.json` block (rewrite and five header entries byte literals plus structure, characterization; exactly one CSP key with FR-6.1's exact text; the phase pairing; T10 guard 2 `git` exactly; no `ignoreCommand`, characterization; 21 negative controls on a correct in-memory copy with self-checks, including `"main": false` and an `ignoreCommand`), and the staging-constant `vercel.json` `connect-src` leg.
  - spec.md Test strategy: "Test-only interfaces (tester, step 6a)".
- Red (exact):
  - lint 0, typecheck 0, `npm test` 290/290.
  - `test:hooks` 872 tests, 868 pass, **4 fail**: `web/vercel.json has 0 CSP header(s) ([]), expected exactly one`; `web/vercel.json has 0 CSP header(s), expected exactly one` (pairing); `web/vercel.json has no git key`; `web/vercel.json has 0 connect-src directive(s), expected exactly one`. Every older case green; the 21 controls and both characterizations green.
  - guards project (local, dummy build) 460 tests, 425 passed, **35 failed**: 33 × `Error: Cannot find module '…/web/e2e/smoke/headers.ts' imported from …/guards/headers.spec.ts` (the passing set also shows the soft failure `web/vercel.json has exactly one CSP header to copy`, received length 0); 2 × `ENOENT … web/e2e/smoke/headers.ts` / `… smoke/csp-listener.ts`. The extra pass is the smoke.spec.ts characterization.
  - `npm run test:smoke` (vite preview, dummy `VITE_*`): 7 passed, 1 skipped (test 5), **1 failed**: the CSP self-test, `Expected: [{"blockedURI": "inline", "directive": "script-src", "disposition": "report"}]`, `Received: "window.__cspViolations is undefined (no listener)"`.
  - With `E2E_EXPECT_VERCEL_HEADERS=1`, test 5: `TypeError: checkSecurityHeaders is not a function`.
- **Separate verifier red check (6b): kept, all of it** (CSP and security headers are security work): the guards cases, the smoke self-test and test 5, and the repo-config CSP, pairing, `git` and connect-src cases.
- State: done
- Assumptions / open issues:
  - [Certain] A Chromium probe (scratch, outside the suite) showed one `script-src-elem` event (`blockedURI` "inline") and exactly one console line containing "Content Security Policy" per routed page, `info` for report-only and `error` for enforced; the self-test normalises `script-src-elem` to `script-src`.
  - [Likely, architect/orchestrator before 7e] **R1 would fail in phase 1:** "Smoke under prod rules" (and `prod-smoke`) set `E2E_EXPECT_VERCEL_HEADERS: "1"` without `E2E_CSP_REPORT_ONLY`, so test 5 expects the enforced header while `vercel.json` is report-only (steps 6d–8c). Options: (a) run R1 after 8c; (b) add `E2E_CSP_REPORT_ONLY: "1"` to "Smoke under prod rules" until 8c, which needs an approved change to the FR-1.3.10 repo-config check (it compares that step's env keys with `prod-smoke`'s); (c) leave test 5 out of the rehearsal. Recommend (a): R1's purpose (row counts, no secret) doesn't need the CSP phase, and 8c comes soon after.
  - [Certain] `prod-smoke` against cc.pulsebay.in can't run before R1a, by which time the CSP is enforced, so it is unaffected.
- Next: verifier — 6b red check; tester 6c (harness) follows in a separate commit.

#### tester · step 6a fix (pairing) · 2026-12-22
- Produced: commit `test: 00c step 6a pairing reads the per-target expression (fix before 6b)`, `tests/hooks/repo-config.test.mjs` only.
- Why: the satisfiability check (scratch copy, `vercel.json` as 6d writes it) found the 6a pairing accepted only a literal `E2E_CSP_REPORT_ONLY: "1"`. The E2E step is shared by dev and staging, so the builder can only set it per target, `${{ env.TARGET == 'staging' && '1' || '' }}` (a literal would also set it on dev, which 5a's FR-1 control "E2E_CSP_REPORT_ONLY on dev" flags, and FR-1 drops empty rendered values). The pairing now counts any value that renders "1" for dev, staging or prod. Equally strict: four more controls. Same red: "web/vercel.json has 0 CSP header(s), expected exactly one". The verifier's 6b checks this commit together with e46e63f.

#### tester · step 6c (harness) · 2026-12-22
- Read: plan.md step 6; spec.md FR-6.4–6.6; the 6a interface in `web/e2e/guards/headers.spec.ts` and `smoke.spec.ts`.
- Produced (commit `test: 00c step 6c headers checker and CSP listener harness`), harness files only:
  - new `web/e2e/smoke/headers.ts`: `checkSecurityHeaders` (pure, imports nothing, five values hard-coded);
  - new `web/e2e/smoke/csp-listener.ts`: `recordCspViolations` (init script), `isCspConsoleText`, `installCspListener(page, lines)`, `readCspViolations(page)`; imports only the Playwright `Page` type. 7a reuses it;
  - `smoke/smoke.spec.ts`: static imports of both; `securityHeadersChecker()` now returns the static import; a new auto fixture `cspListener` installs the listener before the page opens and fails at teardown on any event or CSP console line. The `cspConsole` placeholder, test 5 and the self-test are unchanged (`git diff 41fe2fa` shows only the imports, the loader body and the new fixture).
- Results (local, dummy `VITE_*` build): lint 0; typecheck 0; `npm test` 290/290; `test:hooks` 872, 868 pass, 4 fail (the 4 `vercel.json` cases waiting for 6d); guards project 460, **459 passed, 1 failed**: the passing set copied from `vercel.json` (no CSP until 6d); `npm run test:smoke` **8 passed, 1 skipped** (test 5).
  - 6e's negative control, run once: `E2E_EXPECT_VERCEL_HEADERS=1 npm run test:smoke` fails test 5 only, with the five `… missing, expected …` lines and `Content-Security-Policy: missing` on each of /, /leads and /build-target.json.
  - Teardown proof, run once in a temporary edit (restored): the self-test without its clearing fails with "no securitypolicyviolation events (window.__cspViolations)".
- Satisfiability (scratch copy outside the repo, deleted): with `vercel.json` given the FR-6.1 `Content-Security-Policy-Report-Only` entry after the five and the `git` key, and the staging E2E env given `E2E_CSP_REPORT_ONLY: ${{ env.TARGET == 'staging' && '1' || '' }}`, `test:hooks` was 871/872 (the one failure is the hook file-mode case, because the copy isn't a git repo) and the guards project 460/460. A probe (scratch, not a test) served that dist with the enforced FR-6.1 header: /, /leads and /portal signed out recorded 0 violations and 0 CSP console lines.
- State: done
- Assumptions / open issues:
  - [Certain] For 6d: the env must be the per-target expression above, not a literal "1".
  - [Likely] `readCspViolations` returns [] if the page is closed or mid-navigation; the console fallback (Node side, kept across navigations) still catches those. Events from an earlier document in the same test are caught only by the console fallback.
  - [Likely, carried from 6a] R1 (7e) runs "Smoke under prod rules" with `E2E_EXPECT_VERCEL_HEADERS: "1"` and no `E2E_CSP_REPORT_ONLY`, so test 5 fails while the CSP is report-only. Recommend R1 after 8c.
- Next: verifier — 6b red check on e46e63f + 41fe2fa; then builder 6d; 6e diffs this commit against 41fe2fa.

#### orchestrator · tester 6a/6c decisions · 2026-12-22
- Decision (technical, pre-approved): accept 41fe2fa (the 6a pairing case accepts any per-target expression that evaluates to "1" on staging; four negative controls added; equally strict). 6b's separate red check covers e46e63f and 41fe2fa together.
- Decision (technical): the R1 rehearsal (7e) runs **after 8c** (CSP enforced), option (a). R1 proves row counts and no secret, not the CSP phase; options (b) and (c) would weaken or bend an existing check.
- Next: verifier 6b on 41fe2fa (scratch worktree) in parallel with builder 6d on HEAD (`E2E_CSP_REPORT_ONLY: ${{ env.TARGET == 'staging' && '1' || '' }}` in the shared E2E step).

#### builder · step 6d · 2026-12-22
- Read: CLAUDE.md, architecture.md; spec FR-5, FR-6.1–6.6, T10; plan.md step 6 (6d) and the entries tester 6a, 6a fix, 6c, orchestrator 6a/6c decisions; `tests/hooks/repo-config.test.mjs` (`vercel.json` block, pairing), `web/e2e/smoke/smoke.spec.ts`, `web/vercel.json`, `.github/workflows/regression.yml`.
- Produced (commit `build: 00c step 6d report-only CSP, git key, CSP phase env`):
  - `web/vercel.json`: one `Content-Security-Policy-Report-Only` entry after the five headers, value exactly FR-6.1's text with `https://texcenwknwziuqgunmzr.supabase.co`; top-level `"git": { "deploymentEnabled": { "vercel-production": false } }`. Rewrite and five header entries unchanged (only the comma after Permissions-Policy). No `ignoreCommand`.
  - `regression.yml`, shared "E2E tests" step: `E2E_CSP_REPORT_ONLY: ${{ env.TARGET == 'staging' && '1' || '' }}`.
- Deviation from plan (6d text says `E2E_CSP_REPORT_ONLY: "1"`): the per-target expression instead, as the orchestrator's 6a/6c decision and tester 6c require; the step is shared by dev and staging, and a literal would set it on dev (FR-1 control "E2E_CSP_REPORT_ONLY on dev").
- Proof (local, dummy `VITE_*` build): lint 0; typecheck 0; `npm test` 290/290; `test:hooks` **872/872**; build exit 0; guards project (`E2E_TARGET=local`) **460/460**; `npm run test:smoke` 8 passed, 1 skipped (test 5, no `E2E_EXPECT_VERCEL_HEADERS`); `vercel.json` parses as JSON, `regression.yml` as YAML (PyYAML).
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] No test path touched; nothing pushed or dispatched.
  - [Likely] The first guards run failed to start the preview web server (exit 143, before any test); an immediate rerun with no change passed 460/460. Transient, not caused by this step.
  - [Certain, carried] R1 (7e) runs after 8c (orchestrator decision), since "Smoke under prod rules" expects the enforced header.
- Next: verifier — 6e green check

#### verifier · step 6b separate red check · 2026-12-22 (run in parallel with builder 6d; logged by the orchestrator)
- Read: CLAUDE.md, architecture.md; plan.md step 6 and its tester/orchestrator entries; spec FR-5, FR-6.1–6.7, Test strategy; e46e63f and 41fe2fa (detached scratch worktree at 41fe2fa, removed); diffs 753068c..41fe2fa and 41fe2fa..35f27cf.
- Produced: nothing (read-only). On 41fe2fa: lint 0; typecheck 0; `npm test` 290/290; build 0. `test:hooks` 872 / 868 / **4 fail** (the four `vercel.json` lines exactly as stated). guards 460 / 425 / **35 fail** (33 × missing `smoke/headers.ts`, 2 × ENOENT). `test:smoke` 7 pass, 1 skip, **1 fail** (CSP self-test: no listener). Test 5 with `E2E_EXPECT_VERCEL_HEADERS=1`: `checkSecurityHeaders is not a function`. Reason-only probe (temporary 6d-shaped `vercel.json` and env, restored): `test:hooks` 872/872, guards only the 35 missing-module errors, so no planted set is red for another reason. Scope: test paths + plan + tester-owned Test strategy only; "Must not change" prints nothing; 6c changes no 6a assertion.
- State: **PASS**
- Assumptions / open issues:
  - [Certain] 41fe2fa equally strict (detection widened; 2 self-checks and 2 flagged controls added).
  - [Certain] Control count wording only: 20 flagged mutations and 10 clean-copy self-checks, all green.
  - [Likely, optional] Not planted: a wrong `style-src`, an `http:` scheme source, `'unsafe-inline'` outside `script-src` (FR-6.4 requires the checker to catch them; it does, but no case pins them).

#### orchestrator · step 6b follow-up · 2026-12-22
- Decision (technical): the tester adds the three unplanted FR-6.4 cases (wrong `style-src`, `http:` source, `'unsafe-inline'` outside `script-src`) as characterization before CP2 (7c), so the reviewer sees them pinned. Not a blocker for 6e.

#### verifier · step 6e green check · 2026-12-22 (logged by the orchestrator)
- Read: CLAUDE.md, architecture.md; plan.md step 6 and its entries; spec FR-5, FR-6.1–6.7, FR-8; e6ea6f6, 35f27cf, 41fe2fa, d5605a0.
- Produced: nothing (read-only). lint 0; typecheck 0; `npm test` 290/290; `test:hooks` **872/872**; build 0; guards **460/460**; `test:smoke` 8 pass, 1 skip (CSP self-test passes; the listener records nothing elsewhere). Negative control `E2E_EXPECT_VERCEL_HEADERS=1 npm run test:smoke`: only test 5 fails, on /, /leads and /build-target.json, five missing-header lines then `Content-Security-Policy: missing`. `npm run test:e2e:local` once: **534 passed, 1 skipped** (smoke 5), 5.4 min; run scope ok; protected rows unchanged; no key in the log; `.temp` checksums identical (main 9 files, worktree 2); `docker ps -a` identical.
- `vercel.json`: rewrite and five headers byte-identical (comma only); exactly one `Content-Security-Policy-Report-Only` equal to FR-6.1 with the staging host; one `connect-src`; `git` = `{ "deploymentEnabled": { "vercel-production": false } }`; no `ignoreCommand`. `regression.yml` E2E step uses the per-target expression. e6ea6f6 no test path. "Must not change" prints nothing. 6c changes no 6a assertion.
- State: **PASS**
- Assumptions / open issues:
  - [Certain] **FR-8 isolation gap:** the run deleted another stack's kept volumes (`supabase_db_pulsebay-command-centre`, `supabase_edge_runtime_pulsebay-command-centre`, left stopped by the 05a tester's scratch stack). The scratch copy keeps `project_id = "pulsebay-command-centre"`, so `start` reuses the named volumes and the trap's `stop --no-backup` removes them. FR-8 step 2 refuses only while such a stack is running. Made-up data only, rebuilt from migrations; nothing lost of value.
  - [Likely, carried] The three FR-6.4 characterization cases (orchestrator 6b follow-up), before CP2.

#### orchestrator · step 6 closed; FR-8 volume gap · 2026-12-22
- Decision (technical, pre-approved): fix the FR-8 gap with option (b), a scratch-only `project_id` (`pulsebay-cc-local-e2e`) so the script never shares names or volumes with any other stack (also removes the running-stack clash); keep FR-8 step 2's refusal. Order: architect amends FR-8 → tester adds the case red (with the three FR-6.4 characterization cases) → builder → verifier green, all before CP2. Until then, agents run one local stack at a time and never leave a stopped stack with kept volumes.
- The loss affected only the 05a tester's scratch data (made-up, rebuilt from migrations); the 05a 7c verifier starts its own fresh stack.

#### architect · FR-8 scratch project_id · 2026-12-22
- Read: CLAUDE.md, architecture.md; spec FR-8 and its Test strategy detail; plan.md "verifier · step 6e" and "orchestrator · step 6 closed; FR-8 volume gap"; `scripts/local-e2e.sh`, `tests/tools/local-e2e.test.mjs`, `supabase/config.toml`.
- Produced: spec FR-8 step 2 split into (a) running `pulsebay-command-centre` containers (message unchanged) and (b) any container or volume named `supabase_*_pulsebay-cc-local-e2e` (new refusal with the cleanup command); new step 4a (scratch-only `project_id = "pulsebay-cc-local-e2e"`, checked before `start`; the repo's `config.toml` is unchanged); new static hook; Test strategy "Scratch `project_id`" cases; plan sub-step 7.0 (tester, red check, builder, verifier, before CP2).
- State: done
- Assumptions / open issues:
  - [Certain] The CLI names containers and volumes `supabase_<service>_<project_id>` from the workdir's `config.toml`, so the rename isolates both `start` and the trap's `stop --no-backup` (seen in 6e: the shared name is what reused and deleted the volumes).
  - [Certain] Leftovers are refused, not removed: the script can't tell a crashed run's stack from a concurrent run's in another worktree, and removing a live one repeats the 6e loss.
  - [Likely] Ports are not renamed: two stacks of this repo can't run at once anyway, which step 2(a) covers for `pulsebay-command-centre` and 2(b) covers for a concurrent `local-e2e` run. A clash with some other project's stack makes `start` fail safely.
  - [Uncertain] Whether `supabase stop --project-id … --no-backup` from a neutral folder would be a shorter cleanup command; the refusal uses plain `docker` commands, which are certain.
  - Treated as a security-relevant step (it deletes Docker volumes), so 7.0 keeps the separate red check.
- Next: tester — 7.0a (with the three FR-6.4 characterization cases); then verifier 7.0b, builder 7.0c, verifier 7.0d, all before 7c.

#### tester · step 7.0a (red) · 2026-12-23
- Read: CLAUDE.md, architecture.md; spec FR-8 (steps 2(a)/(b), 4a, static hooks), FR-6.4, Test strategy "Scratch `project_id`"; plan step 7.0 and the entries "verifier · step 6b separate red check", "orchestrator · step 6b follow-up", "orchestrator · step 6 closed; FR-8 volume gap", "architect · FR-8 scratch project_id"; `scripts/local-e2e.sh`, `supabase/config.toml`, `web/e2e/smoke/headers.ts` (read-only); the two test files.
- Produced: the `test:` commit that adds this entry; `tests/tools/local-e2e.test.mjs` and `web/e2e/guards/headers.spec.ts` only.
  - `local-e2e.test.mjs` (+14 cases, 36 in the file): stub `docker` answers `ps -a`/`--all` from `STUB_DOCKER_PS_ALL` and `volume ls` from `STUB_DOCKER_VOLUMES` (comma lists, one name per line; plain `ps` still answers only from `STUB_DOCKER_PS`); stub `supabase` copies `<workdir>/supabase/config.toml` into the log at every `start` (`startcfg` rows); the hermetic tree's `config.toml` gains `[db]` / `major_version = 17` after `project_id`. These fixture extensions keep the 22 older cases green. New block "7.0a scratch project_id": static (names `pulsebay-cc-local-e2e`; the rewrite names `"$scratch/supabase/config.toml"` before the start; no line writes the root config, with a detector self-check; the repo's `config.toml` still `project_id = "pulsebay-command-centre"`); stubbed (happy-path scratch config, root config sha unchanged, ordering, three refusal (b) cases asserting the spec's exact message, two not-refused cases, the (a) message exact).
  - `headers.spec.ts` (+3, characterization): wrong `style-src` (`'self' https://cdn.example.test`), `http:` in `font-src`, `'unsafe-inline'` in `img-src`; each refused with exactly one exact line.
- Red (exact), `node --test tests/tools/local-e2e.test.mjs`: 36 tests, 29 pass, **7 fail**:
  - static "names the scratch project": `the script never names pulsebay-cc-local-e2e`;
  - static "rewrite before start": `no line names "$scratch/supabase/config.toml"`;
  - happy-path scratch config: `start saw: ["project_id = \"pulsebay-command-centre\""]`;
  - ordering: `a start saw pulsebay-command-centre`;
  - the three refusal (b) cases: `the script started anyway: supabase start was called`.
- Green today (characterization, not red proof): root config sha unchanged (stubbed) and the repo config's `project_id`; the root-config write detector and its self-check; both not-refused cases (stopped `supabase_db_pulsebay-command-centre`; the 6e volumes); the (a) refusal's exact message; the three FR-6.4 cases.
- Satisfiability: a scratch copy outside the repo (deleted afterwards) with the (b) check after step 2(a) and a `sed` rewrite of the scratch `config.toml` plus the one-line check after the copy: 36/36.
- Local loop (dummy `VITE_*` build): lint 0; typecheck 0; `npm test` 290/290; `test:hooks` 886, 879 pass, **7 fail** (exactly the seven above); build exit 0; guards project (`E2E_TARGET=local`) **463/463**. `test:e2e:local` not run (a 05a verifier may hold the local stack).
- State: done
- Assumptions / open issues:
  - [Certain] The red cases fail for the stated reasons only; every older case is still green.
  - [Likely] The refusal (b) cases assert the spec's full message (with the cleanup command) byte for byte, so the builder must quote `'{{.Names}}'`, `'{{.Name}}'` and the `grep -E '…$'` patterns exactly as FR-8 step 2(b) prints them.
  - [Likely] The static "rewrite before start" case accepts any line naming `$scratch/supabase/config.toml` (or `${scratch}/…`), so a builder who assigns it to a variable first still passes.
  - [Uncertain] Real `docker ps -a` also lists running containers; the stub keeps running (`STUB_DOCKER_PS`) and all (`STUB_DOCKER_PS_ALL`) separate, as the Test strategy says. 2(a) is checked first, so a running scratch container is reported by (b) only if no `pulsebay-command-centre` container is running.
- Next: verifier — 7.0b separate red check

#### builder · step 7.0c · 2026-12-23
- Read: CLAUDE.md, architecture.md; spec FR-8 (steps 2(a)/(b), 4a, test hooks) and the Test strategy "Scratch `project_id`"; plan step 7.0 and the entries "architect · FR-8 scratch project_id" and "tester · step 7.0a (red)"; `scripts/local-e2e.sh`; `tests/tools/local-e2e.test.mjs` (read-only).
- Produced: this `build:` commit; `scripts/local-e2e.sh` only (plus this entry).
  - Constant `scratch_project=pulsebay-cc-local-e2e` next to `root`.
  - Step 2(b), after 2(a): `docker ps -a --format '{{.Names}}'` then `docker volume ls --format '{{.Name}}'`, each filtered by `^supabase_.*_pulsebay-cc-local-e2e$`; the first name (containers before volumes) goes into the spec's refusal, byte for byte with the cleanup command. Nothing is removed.
  - Step 4a, after the copy and before `start`: `sed -i` rewrites only `^project_id…` lines of `"$scratch/supabase/config.toml"`; then `grep -E '^project_id'` must return exactly `project_id = "pulsebay-cc-local-e2e"`, else refuse with `local-e2e: could not set project_id in the scratch config.toml.`. On that refusal the scratch folder is removed and `scratch` cleared first, so the trap does not run `stop --no-backup` with a copy that may still be named `pulsebay-command-centre` (the 6e harm). The repo's `supabase/config.toml` is never written.
  - Header comment describes both.
- Checks: `bash -n` OK; `node --test tests/tools/local-e2e.test.mjs` 36/36; lint 0; typecheck 0; `npm test` 290/290; `test:hooks` 886/886; build exit 0. `test:e2e:local` not run (verifier, 7.0d).
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] Only `scripts/local-e2e.sh` changed; no test path touched.
  - [Likely] The 4a refusal skipping the trap's `stop` is safe: nothing has been started at that point. Not covered by a stubbed case (no fixture makes the rewrite fail); a tester could add a config with no `project_id` line if wanted.
  - [Uncertain] none.
- Next: verifier — 7.0d green check incl. `test:e2e:local` with `docker ps -a` / `docker volume ls` before and after

#### verifier · step 7.0b separate red check · 2026-12-23 (run in parallel with builder 7.0c; logged by the orchestrator)
- Read: CLAUDE.md, architecture.md; spec FR-8 (amended c3acd0f) and its Test strategy; plan step 7.0, architect FR-8 and tester 7.0a entries; 261d8d7 (detached scratch worktree, removed).
- Produced: nothing (read-only). `node --test tests/tools/local-e2e.test.mjs` 36 / 29 / **7 fail**, each the tester's exact message (two static, happy-path scratch config `start saw: ["project_id = \"pulsebay-command-centre\""]`, ordering, refusal (b) ×3 `the script started anyway`). `test:hooks` 886 / 879 / 7 (the same). Guards project (local, dummy build) **463/463** incl. the three FR-6.4 cases. Guards green: root config unchanged, repo `project_id` unchanged, write detector, both "not refused" cases (no `docker rm`/`volume rm`), refusal (a) message, all 22 older cases. The 3 removed fixture lines only add stub behaviour; no older assertion changed. The docker stub never runs real `docker`.
- State: **PASS**
- Next: verifier 7.0d green check of 4241899 (builder 7.0c).

#### verifier · step 7.0d green check · 2026-12-23 (logged by the orchestrator)
- Read: CLAUDE.md, architecture.md; spec FR-8 (c3acd0f) and its Test strategy; plan step 7.0 and its entries; `git show 4241899` (`scripts/local-e2e.sh` +33/−2, plan.md).
- Produced: nothing (read-only). lint 0; typecheck 0; `npm test` 290/290; `test:hooks` 886/886; `local-e2e.test.mjs` 36/36; build 0. `npm run test:e2e:local`, one valid run 02:16–02:23 IST: **537 passed, 1 skipped** (smoke 5, Vercel-only), 0 failed, no flaky.
  - Isolation: `docker ps -a` / `docker volume ls` filtered to `pulsebay-command-centre|pulsebay-cc-local-e2e` identical before and after (the 05a agent's two kept `pulsebay-command-centre` volumes survived the trap's `stop --no-backup`). Mid-run, every container and volume of the scratch stack was named `…_pulsebay-cc-local-e2e`; none left after. `.temp` sha256 (main 9, worktree 2) and both `config.toml` identical. No key in the log.
  - An earlier attempt (~02:13) ended rc 1 before any test ran: a 05a agent started a `pulsebay-command-centre` stack seconds after the pre-check, and the shared scratchpad log was overwritten. No leftovers, `.temp` unchanged.
- State: **PASS**
- Open issues: [Certain] the builder's 4a-refusal cleanup is correct. [Likely] a tester case for a config with no or two `project_id` lines. [Likely] trap window (predates 7.0c): the trap is armed before the tar copy and 4a, so a failed copy or a hard `sed -i` failure would run `stop --no-backup` on a copy still named `pulsebay-command-centre`.

#### orchestrator · step 7.0 closed; trap window · 2026-12-23
- The cut-short attempt counts as an environment collision, not a retry (no test ran, no result was produced or discarded); 7.0d's one valid run stands. 7.0 ticked.
- Decision (technical, pre-approved): close the trap window before CP2, as **7.0e–g**: tester (red) adds the no/two-`project_id` refusal case and a case where the copy or `sed` fails (stub), expecting no `stop` call while the copy may still carry `pulsebay-command-centre`; builder makes the trap's `stop` run only after 4a passes (a flag); verifier green on the stubbed suite (no real stack needed). Reason: FR-8 4a says every `stop` the trap runs carries the scratch name.
- Process: each agent now uses its own log prefix in the scratchpad; the 05a agents are told not to leave a stopped stack with kept volumes.

#### tester · step 7.0e (red) · 2026-12-23
- Read: CLAUDE.md, architecture.md; spec FR-8 (steps 2, 4, 4a) and its Test strategy; plan entries "verifier · step 7.0d" and "orchestrator · step 7.0 closed; trap window"; `scripts/local-e2e.sh` (read-only); `tests/tools/local-e2e.test.mjs`.
- Produced: `tests/tools/local-e2e.test.mjs` +6 cases (commit below, prefix `test:`). Hermetic stubs only; no real docker, supabase or stack.
  - **4a refusal (characterization, green today):** hermetic `config.toml` with no `project_id` line, and with two → exit 1, stderr has `local-e2e: could not set project_id in the scratch config.toml.`, no start, no stop, no npm, TMPDIR empty, `.temp` and the repo `config.toml` unchanged.
  - **Trap window (red, 3 cases):** stub `tar` and `sed` first on PATH, pass-through to the real binaries unless told to fail. `STUB_TAR_FAIL=extract` (the extracting tar copies everything, then exits 2), `STUB_TAR_FAIL=create` (the creating tar writes its archive, then exits 2), `STUB_SED_FAIL=1` (`sed -i` exits 4 without touching the file). Each asserts the failure point was reached (stub log row), then no `supabase … stop`, non-zero exit, no start, no npm, TMPDIR empty, `.temp` unchanged.
  - **Stub transparency (characterization, green today):** with both stubs on PATH and no failure set, the happy path exits 0 with one stop carrying the scratch `--workdir`.
  - Exact red today (all three): `AssertionError [ERR_ASSERTION]: the trap ran supabase stop on a scratch copy that 4a had not renamed`, actual `['<TMPDIR>/tmp.XXXXXXXXXX --workdir <TMPDIR>/tmp.XXXXXXXXXX stop --no-backup']`, expected `[]`. Cause: `trap cleanup EXIT` is armed with `$scratch` set before the tar copy and the 4a `sed -i`, so `set -e`/`pipefail` hands a not-yet-renamed copy to the trap's stop.
  - Loop: lint 0; typecheck 0; `npm test` 290/290; `test:hooks` 892 (886 + 6): 889 pass, 3 fail, exactly the three trap-window cases. Logs `70e-*.log` in the scratchpad.
- State: done (red as expected)
- Assumptions / open issues: [Certain] the stubs match the script's calls (bare `tar … | tar …` under pipefail; bare `sed -i` as a plain command). [Likely] the fix (a flag set after 4a passes, gating only the stop; `rm -rf "$scratch"` still runs) turns all three green with no other case changing. [Uncertain] none.
- Next: builder 7.0f — the trap's stop runs only after 4a passes; then verifier 7.0g, stubbed green (no real stack needed).

#### builder · step 7.0f · 2026-12-23
- Read: CLAUDE.md, architecture.md; spec FR-8 (4a); plan entries "orchestrator · step 7.0 closed; trap window" and "tester · step 7.0e (red)"; `scripts/local-e2e.sh`; `tests/tools/local-e2e.test.mjs` (read-only).
- Produced: `scripts/local-e2e.sh` only (commit below, prefix `build:`). A `renamed=0` flag is set to 1 right after the 4a `project_id` check passes; the EXIT trap runs `supabase --workdir "$scratch" stop --no-backup` only when `renamed=1`, while `rm -rf "$scratch"` and the `.temp` checksum comparison still run on every exit. Header comment updated. The 4a refusal branch is unchanged (it still removes and forgets the copy itself).
- Proof: `bash -n` OK; `node --test tests/tools/local-e2e.test.mjs` 42/42 (the three trap-window cases now green); lint 0; typecheck 0; `npm test` 290/290; `test:hooks` 892/892; build exit 0. Logs `70f-*.log` in the scratchpad. No real stack started.
- State: done · fix attempts used: 0
- Assumptions / open issues: [Certain] no test path touched; the happy path still makes exactly one stop with the scratch `--workdir`. [Likely] none. [Uncertain] none.
- Next: verifier 7.0g — stubbed green (no real stack needed).

#### verifier · step 7.0e separate red check · 2026-12-23 (run in parallel with builder 7.0f; logged by the orchestrator)
- Read: CLAUDE.md; spec FR-8; the orchestrator trap-window and tester 7.0e entries; ce8f7e9 (detached scratch worktree, removed); `scripts/local-e2e.sh` at ce8f7e9 (trap armed at line 146 before tar at 149 and `sed -i` at 154).
- Produced: nothing (read-only). `local-e2e.test.mjs` 42 / 39 / **3 fail**: exactly the trap-window cases (tar extract, tar create, `sed -i`), each `the trap ran supabase stop on a scratch copy that 4a had not renamed` (line 795) after "the stubbed failure point was reached" passed (line 794). `test:hooks` 892 / 889 / 3. Green: both 4a refusal cases and stub transparency. Diff additive (+111/−0); stubs call `/usr/bin/tar` and `/usr/bin/sed` by absolute path and touch only the per-test temp folder.
- State: **PASS**
- Next: verifier 7.0g green check of 39de0cc.

#### verifier · step 7.0g green check · 2026-12-23 (logged by the orchestrator)
- Read: CLAUDE.md; spec FR-8 4a; plan from "orchestrator · step 7.0 closed; trap window"; `git show 39de0cc`; `scripts/local-e2e.sh`; the relevant cases in `local-e2e.test.mjs`.
- Produced: nothing (read-only). `bash -n` OK; `local-e2e.test.mjs` 42/42; lint 0; typecheck 0; `npm test` 290/290; `test:hooks` 892/892; build 0. Diff: `renamed=1` set right after the 4a check, before `start`; the stop runs only when `renamed=1`; `rm -rf "$scratch"` and the `.temp` comparison run on every exit; a failure after start still stops the stack (cases `STUB_NPM_FAIL`, SIGINT, `STUB_START_FAIL`, all green). Mutations (scratch copies): `renamed=1` before the copy → exactly the 3 trap-window cases red; stop removed → 11 red incl. stub transparency. Scope: `scripts/local-e2e.sh` + plan.md only.
- State: **PASS**
- Trap window closed. 7.0e–g done.

#### tester · step 7a · 2026-12-23
- Read: CLAUDE.md, product.md, architecture.md; spec FR-3.4, FR-6 (esp. FR-6.7), Risks ("Report-only header and the browser"), Test strategy (FR-3 config, FR-5/FR-6); plan step 7 and the entries from tester 6a to verifier 7.0g; `web/e2e/playwright.config.ts`, `auth.setup.ts`, `smoke/csp-listener.ts`, `smoke/smoke.spec.ts`, `helpers/{auth-files,rest,signin,env}.ts`, `tests/tools/playwright-projects.test.mjs`; app source read-only (`main.tsx`, `Authenticator.tsx`, `SettingsPage.tsx`, `ApprovalsPage.tsx`, `Team.tsx`, `shared/supabase.ts`, `approvals/data.ts`).
- Produced (the `test:` commit with this entry; test paths plus the Test strategy line):
  - new `web/e2e/csp/csp.spec.ts` (FR-6.7): first test `self-check: the deployed CSP header fires one inline-script event in the listener` (super on `/`; appends one inline `<script>` setting `window.__cspProbe = 1`; exactly one `script-src`/`script-src-elem` event, `blockedURI` "inline", disposition `report` with `E2E_CSP_REPORT_ONLY=1`, else `enforce`; `__cspProbe` 1 / undefined; exactly one CSP console line; then clears). Then, as super and as staff: `/`, `/leads`, the first lead's page (if any), `/enquiries`, `/approvals`, `/team`, `/settings` and the six tab links read from the page; as landlord `/` only (15 route tests). Auto fixtures: the `smoke/csp-listener.ts` listener (no event per document after each page, no CSP console line at teardown) and a read-only watcher (see assumptions).
  - `web/e2e/playwright.config.ts`: `csp` project (testMatch `e2e/csp/*.spec.ts`, depends on `auth`, Chromium) only when `E2E_TARGET=staging` and `E2E_EXPECT_VERCEL_HEADERS=1`; header comment. Nothing else changed.
  - `web/e2e/auth.setup.ts` (AC check gap 2), additive only (`diff` shows 0 removed or changed lines; the verifier diffs it): on every target, `img[alt="QR code for your authenticator app"]` visible, `complete`, then `naturalWidth > 0`; with `E2E_EXPECT_VERCEL_HEADERS=1`, `installCspListener` (page.addInitScript) runs before the first page opens, and the set-up fails on any recorded event or CSP console line once the QR has loaded (checked before `naturalWidth`, so a CSP-blocked QR names the CSP first).
  - `tests/tools/playwright-projects.test.mjs` +3 cases: staging + flag lists exactly `[…7, csp]` (also with a Preview `E2E_BASE_URL`); `--project=csp` loads with no load error, lists tests only for fixtures, auth and csp (the JSON report has no `dependencies` field, so this is how the auth dependency is proven), and the first csp title is the self-check, once; guard: no `csp` for dev + flag, local (±flag), unset (±flag), staging without the flag, prod (±flag; prod + flag is exactly `[smoke]`). 5a's staging-without-flag case untouched.
  - spec Test strategy: the csp read rule as built (one sentence appended to the `csp/csp.spec.ts` bullet).
- Red (exact, before the config change), `node --test tests/tools/playwright-projects.test.mjs`: 14 tests, 12 pass, **2 fail**:
  - staging + flag: `AssertionError [ERR_ASSERTION]: E2E_TARGET=staging E2E_EXPECT_VERCEL_HEADERS=1`, actual `[ 'guards', 'fixtures', 'auth', 'e2e', 'smoke', 'speed-data', 'hosted' ]`, expected `[ …, 'hosted', 'csp' ]`;
  - `--project=csp`: `playwright --list printed no JSON report … Error: Project(s) "csp" not found. Available projects: "guards", "fixtures", "auth", "e2e", "smoke", "speed-data", "hosted"`;
  - green before and after (guard): the never-listed case, and every older case.
  - Mutation (config dependency changed to `["auth", "speed-data"]`, restored): the `--project=csp` case red.
- Green after the harness (local, dummy `VITE_*` build): lint 0; typecheck 0; `npm test` 290/290; `test:hooks` **895/895** (892 + 3); build exit 0; guards project (`E2E_TARGET=local`) **463/463**; `npm run test:smoke` 8 passed, 1 skipped (test 5). `test:e2e:local` not run (7b; another agent may hold the local stack). Logs `7a00c-*.log` in the scratchpad.
- Probe (scratch, outside the suite): Chromium under FR-6.1's policy, a DOM-appended inline script gives one `script-src-elem`/"inline" event and one console line (`info` report-only, `error` enforced; probe ran only in report-only); a `data:image/svg+xml` image loads (naturalWidth 10) in both phases.
- State: done
- Assumptions / open issues:
  - [Certain] FR-6.7's "every response under `/rest/v1` must be a GET" can't hold literally: the app calls `whoami` as `POST /rest/v1/rpc/whoami` on every page (a `stable` function) and the approvals badge uses HEAD. The watcher allows GET, HEAD and exactly that RPC, flags anything else under `/rest/v1` and anything under `/functions/v1`, and must see at least one `/rest/v1` request per test. Smoke's write listener isn't imported (smoke stays self-contained). Recorded in the Test strategy; architect may tighten.
  - [Likely] The csp spec runs for the first time in S1; a harness defect found there goes back to the tester as a failing case first.
  - [Likely] `signInWithEmailCode`'s note "install nothing else on the page before calling this" is about routes; the flagged `addInitScript` adds no route, and runs only on staging.
  - [Uncertain] If staging has no lead visible to a role, the lead-page test notes it and opens `/leads` (the speed leads make that unlikely).
- Next: verifier 7b — local green (the local loop and `npm run test:e2e:local`; locally `csp` isn't defined, and the QR `naturalWidth` guard runs in `auth`).

#### verifier · step 7b local green · 2026-12-23 (logged by the orchestrator)
- Read: CLAUDE.md, product.md, architecture.md; spec FR-6 and Test strategy (incl. the tester's "Read rule as built" sentence); plan step 7; entry tester 7a; 3e7eb40; `smoke/csp-listener.ts`, smoke write listener, app RPC callers, `whoami`.
- Produced: nothing (read-only). lint 0; typecheck 0; `npm test` 290/290; `test:hooks` **895/895**; build 0; guards 463/463; `test:smoke` 8 pass, 1 skip; `npm run test:e2e:local` once **537 passed, 1 skipped**, 5.4 min, run scope ok, `.temp` unchanged. QR guard passed for super, staff and landlord. `--list`: `csp` only for staging + flag (16 tests); prod refuses it. `auth.setup.ts` +23/−0; `playwright.config.ts` −0; `csp.spec.ts` imports the listener and writes nothing. Scope: test paths + one spec Test strategy line + plan. "Must not change" prints nothing.
- State: **PASS**
- Open issues: [Certain] the read rule (GET, HEAD, `POST /rest/v1/rpc/whoami`; anything else under `/rest/v1` and `/functions/v1` flagged; ≥ 1 `/rest/v1` request per test) is sound. [Likely] optional tightening: flag every non-GET/HEAD request on the Supabase origin (so `/auth/v1` writes are caught, as smoke does), allowing only `POST /rest/v1/rpc/whoami` and `POST /auth/v1/token?grant_type=refresh_token`.

#### orchestrator · tightening accepted · 2026-12-23
- Decision (technical, pre-approved): take the verifier's tightening before CP2 so `csp` is at least as strict as smoke on the same origin. Tester changes `watchRest` (and the spec's Test strategy sentence); verifier re-runs `test:hooks`, guards and smoke (csp itself runs first in S1). Then 7c: push (CP2) and D1. S1 waits on owner steps C and E.

#### tester · csp read rule tightened · 2026-12-23
- Read: CLAUDE.md, product.md, architecture.md; plan entries "verifier · step 7b local green" and "orchestrator · tightening accepted"; spec Test strategy (FR-5/FR-6, "Read rule as built"); `web/e2e/csp/csp.spec.ts` (7a); `web/e2e/guards/headers.spec.ts` (guards conventions); `web/e2e/smoke/smoke.spec.ts` write listener; app auth/RPC callers (read-only).
- Produced (this `test:` commit; test paths plus the Test strategy sentence):
  - new `web/e2e/csp/read-rule.ts`: pure `classifySupabaseRequest(method, url, supabaseOrigin)` → `{ onOrigin, rest, flagged, line }`. On the Supabase origin: anything under `/functions/v1` flagged (any method); GET and HEAD allowed; every other method flagged except exactly `POST /rest/v1/rpc/whoami` and `POST /auth/v1/token?grant_type=refresh_token` (matched on path and query); `rest` for every `/rest/v1/` request. Other origins ignored. Not a spec file, so the `csp` project's testMatch doesn't pick it up.
  - `web/e2e/csp/csp.spec.ts`: `watchRest` now calls the rule for every request on the origin (was `/rest/v1` only); header comment and teardown message updated. The ≥ 1 `/rest/v1` request per test rule is unchanged.
  - new `web/e2e/guards/csp-read-rule.spec.ts` (guards project, 19 cases): allowed `POST /rest/v1/rpc/whoami`, `POST /auth/v1/token?grant_type=refresh_token`, a GET and a HEAD under `/rest/v1`, `GET /auth/v1/user`; flagged `POST /auth/v1/logout`, `PUT /auth/v1/user`, `POST /rest/v1/rpc/save_x`, GET/OPTIONS/POST `/functions/v1/admin`, PATCH/DELETE under `/rest/v1`, `POST /auth/v1/token?grant_type=password`, refresh with an extra query parameter, `POST /rest/v1/rpc/whoami_x`, `PUT /rest/v1/rpc/whoami`, `POST /auth/v1/factors/abc/verify`; another origin ignored.
  - spec Test strategy: the "Read rule as built" sentence rewritten to the whole-origin rule.
- Proof (local, dummy `VITE_*` build, no stack): lint 0; typecheck 0; `test:hooks` **895/895**; build 0; guards (`E2E_TARGET=local`) **482/482** (463 + 19); `npm run test:smoke` 8 passed, 1 skipped. Mutation (scratch, restored): the 7a rule (non-reads flagged only under `/rest/v1`) turns exactly 5 guard cases red, the `/auth/v1` writes (logout, `PUT /auth/v1/user`, password grant, refresh with extra query, factors verify). Logs `csp2-*.log` in the scratchpad.
- State: done
- Assumptions / open issues: [Certain] the app's only non-GET Supabase calls on the csp pages are `whoami` and supabase-js's session refresh; sign-in, MFA, sign-out and `admin` are not on those pages. [Likely] Playwright doesn't report CORS preflight (OPTIONS) requests as `request` events, so preflights don't trip the rule; if S1 shows otherwise, that is a failing case first and a proposal, not a silent allowance. [Uncertain] none.
- Next: verifier — re-run `test:hooks`, guards and smoke (csp itself first runs in S1); then 7c.

#### orchestrator · step 7c CP2 and D1 dispatch · 2026-12-23
- The csp read-rule tightening (0a43f65) is a low-risk test-only change: per the pace rule, no separate red check; the tester's mutation (5 `/auth/v1` cases red under the old rule) plus CP2 confirm it.
- Pushed 0a43f65. CP2: CI run 51173683627 **success** (changes, db, e2e 7 m 43 s, web, all-green, summary), head 0a43f657.
- D1 dispatched: `regression.yml --ref feat/00c-staging-and-release-path -f target=dev`, run 51175661911. S1 (staging) waits on owner steps C and E.

#### verifier · step 7d D1 · 2026-12-23 (logged by the orchestrator)
- Read: CLAUDE.md, product.md, architecture.md (evidence rules); plan 7c/7d; spec N3 and Test strategy; D1 run 51175661911 (attempt 1, head 0a43f657); comparison run 50952415309 (latest scheduled nightly on `main`, before 5d).
- Produced: nothing (read-only). "regression (dev)" success, prod-smoke skipped; Playwright 568 expected, 1 skipped (smoke 5, FR-6.5), 0 unexpected, 0 flaky, no retries. The 11 hosted row names identical in name and order to run 50952415309; "Hosted-row gate: 11 of 11 rows passed"; parity read from `dev.txt` (identical to `reference.txt`; 9 of 9; 0 in 666; 0 in 107); speed medians 1,757 ms and 1,983 ms on 2,262 rows; artifact `regression-evidence-dev` only; N3: every secret `***`, no ref, JWT, pooler host or credential URL in the log. Summary (sha256 5af43384…) copied to `evidence/D1-51175661911-attempt-1-summary.md`.
- State: **PASS (D1)**. S1 open (owner steps C and E pending).
- Open issue: [Likely] the artifact (not the log) holds dev's full Supabase origin incl. the ref, from smoke's `supabase-origin` annotation (`smoke.spec.ts:284`); staging and prod-smoke artifacts will too. Not an N3 breach (public in the bundle; private artifact, 30 days).

#### orchestrator · D1 closed · 2026-12-23
- Decision (technical, pre-approved): the annotation question goes to the reviewer at 9c with the architect, alongside the reviewer note that the Playwright HTML report names the dev host; decide there whether to mask both or accept and log it in known debt. Not blocking S1.

#### orchestrator · owner steps C and E done; S1 attempt 1 red · 2026-12-23
- Sankar finished owner step C (1–9) and ran `~/staging-setup.sh` (C6, C7, E). `gh secret list`: the four `STAGING_*` secrets set 2026-12-23 02:49–02:49:59 UTC.
- Precondition checked: branch head migrations end at `20261210000009`, the same set step B pushed (`main` unchanged since). S1 dispatched: `regression.yml --ref feat/00c-staging-and-release-path -f target=staging`, run 51233153948 on 0a43f65 (Preview `pulsebay-ehxcqw004-pulsebay-ai.vercel.app`). **Red** in 4 m 42 s. Summary copied byte for byte: `evidence/staging-51233153948-attempt-1-summary.md`. Not re-run.
- Failures, two causes:
  1. **Set-up gap (→ Sankar):** `fixtures.setup.ts` "the hosted-checks sign-in account is a non-fixture staff_users row on staging": `regression@pulsebay.in` has no `staff_users` row on staging, so fixtures, auth, e2e, hosted, speed and csp did not run (11 hosted rows fail through the gate, by design). The invite (C9) creates the row through `apply_staff_invite` when the auth user is made; either the invite wasn't sent or it failed. Claude has no staging access; Sankar checks Team and Authentication → Users.
  2. **Ours (→ architect):** 3 guards fail on staging only: `guard.spec.ts:600` (fixtures and smoke, child build-guard refusal: "Timed out waiting 60000ms from config.webServer") and `guard.spec.ts:1464` (smoke origin self-test). The workflow's Build step runs only for `TARGET == 'dev'`, so on staging there is no `web/dist` for the child runs' web server. These passed in D1 on dev. A workflow or harness fix; never a test weakened.

#### architect · 00c S1 guard failures on staging · 2026-12-23
- Read: CLAUDE.md, product.md, architecture.md; plan step 7 and the entry "orchestrator · owner steps C and E done; S1 attempt 1 red"; spec FR-1.3, FR-3, FR-10 and Test strategy; `.github/workflows/regression.yml`; `web/e2e/playwright.config.ts` (webServer); `web/e2e/fixtures/guard.spec.ts` 556–630 and 1383–1500; `web/vite.config.ts` (build-target.json); `web/src/shared/supabase.ts`; `tests/hooks/repo-config.test.mjs` (FR-1.3 step matrix, secret placement); `gh run view 51233153948 --log-failed`.
- **Cause (confirmed from the log and the code): the staging job has no `web/dist`.** `Build` runs only `if: env.TARGET == 'dev'` (FR-1.3.9, asserted by repo-config's "Build on dev only"). Both failing tests start a child Playwright run that needs the runner build, and both say so in their comments ("web/dist must exist … the loop and CI build it first"):
  - `guard.spec.ts:600` (fixtures and smoke): the child unsets `E2E_BASE_URL`, so the config starts its webServer, `vite preview` of `web/dist`. With no dist, nothing healthy answers on 127.0.0.1:4173 and the log shows `Error: Timed out waiting 60000ms from config.webServer.` before the build guard can refuse. The test's own dist (`E2E_DIST_DIR`) is only what `guardBuild` reads, not what preview serves.
  - `guard.spec.ts:1464`: `withDistServer` serves `web/dist/index.html`; with no file it answers 404, so the child's smoke self-test finds no "Email me a code" button (`smoke.spec.ts:289`, 10 s).
  - D1 (dev) passed because the dev job builds first. PR CI builds too. Nothing is wrong with the tests or the harness: their precondition is simply missing on one lane.
- **Decision (technical, pre-approved): option A, a secret-free "Build for the guards" step on staging (7c-fix).** It runs only for staging with `smoke_only` false, after `Build`, and builds `web/dist` with `VITE_SUPABASE_URL=http://127.0.0.1:9` (a closed port), a dummy anon key and `VITE_APP_ENV=dev`. Why it keeps every guard at least as strict:
  - The three guard tests stay byte-identical and get the same precondition they have in PR CI and on dev.
  - Staging still tests the Preview: with `E2E_BASE_URL` set the config defines no webServer, `fixtures.setup.ts` uses `guardDeployed` (reads `<Preview>/build-target.json`), and `guardBuild` refuses outright, so the real suites can't reach the local build. And if anything ever did serve it, its baked origin is a closed local port: it reaches no Supabase project.
  - No secret goes into the build. FR-1.4 and the workflow header ("no VITE_* except the dev build's URL and anon key") stay true, and repo-config gains controls that flag a secret, any other URL, an extra key or the step running on dev or on `smoke_only`.
- Rejected:
  - (B) run the existing `Build` on staging with the staging URL and anon key. That breaks FR-1.3.9 and the VITE_* rule, and leaves a staging-pointed second app on the runner that a future harness change could test instead of the Preview.
  - (C) skip the child-run tests when `web/dist` is absent. That weakens tests, so it's not allowed.
  - (D) have the tests build their own dist. That's a larger harness change (preview serves `web/dist` from the config's cwd), and nothing in the harness is defective.
- **Spec amendment** (technical section; I copy it into `spec.md` at the closing docs step under the architecture lock): FR-1.3 gains "9a. **Build for the guards** (staging, `smoke_only` false): `npm run build` in `web` with exactly `VITE_SUPABASE_URL: http://127.0.0.1:9`, `VITE_SUPABASE_ANON_KEY: guards-only-not-a-key`, `VITE_APP_ENV: dev`; no secret. It exists only so guard.spec's child runs have a `web/dist`; the app under test is still the Preview." FR-1.3.9 ("Build (dev only)") is unchanged.
- Roles and order: tester 7c-fix-a (repo-config and the FR-1 fixture; red on the real `regression.yml` with the missing-step lines), builder 7c-fix-b (`regression.yml` only), verifier 7c-fix-c (the local reproduction: `rm -rf web/dist` gives exactly the 3 failures, then a dummy build gives 482/482 guards; plus the local loop). Low risk under the pace rule: no secrets, RLS, grants or migrations, so the tester's exact red lines and the verifier's reproduction are enough, with no separate red check. Then push in the next batch and dispatch S1 attempt 2, once Sankar has fixed the `regression@pulsebay.in` row on staging. Attempt 1's evidence is already committed.
- State: done
- Assumptions / open issues:
  - [Certain] The cause is the missing `web/dist`, as above.
  - [Likely] `vite preview` without a dist either exits or serves 404s; either way the webServer wait times out, as logged. The verifier's local reproduction confirms which.
  - [Likely] The app loads with the dummy URL. Without a session, supabase-js makes no request on load, and dev's green 1464 run already used a different baked origin from the file's.
  - [Uncertain] none.
- Next: tester — 7c-fix-a; then builder 7c-fix-b; verifier 7c-fix-c (it may run alongside the builder only for the reproduction half).

#### tester · 00c 7c-fix-a · 2026-12-23
- Read: CLAUDE.md, product.md, architecture.md; plan sub-step 7c-fix and the entry "architect · 00c S1 guard failures on staging" (a4b6607); `tests/hooks/repo-config.test.mjs` (FR-1 checks, controls, secret placement); `tests/hooks/fixtures/regression-fr1.yml`; `.github/workflows/regression.yml` (read-only).
- Produced: `tests/hooks/repo-config.test.mjs` and `tests/hooks/fixtures/regression-fr1.yml` only (commit "test: 00c 7c-fix-a Build for the guards on staging (repo-config)"). Additions only; no existing assertion changed or removed:
  - `stepMatrixProblems` (FR-1.3): `Build for the guards` runs on the staging nightly and the staging dispatch only (not dev, not staging `smoke_only`, not a dev `smoke_only` dispatch); `Build` stays dev only; order after `Build`, before `Row counts before`.
  - New check `guardBuildProblems` (FR-1.3.9a), in `FR1_CHECKS` as `guardBuild` and a new real-file test: exactly one step; `working-directory: web`; `run` exactly `npm run build`; env exactly `VITE_SUPABASE_URL: http://127.0.0.1:9`, `VITE_SUPABASE_ANON_KEY: guards-only-not-a-key`, `VITE_APP_ENV: dev` (quoted or not); no `secrets.`; no `${{` on any line but the `if:`.
  - Negative controls, each flagged on the fixture: matrix +4 (step removed; its `if` dropped, runs on dev; runs on staging `smoke_only`; moved after `Row counts before`), "Build on staging too" kept as is; guardBuild 12 (removed; URL from the selection rule, the staging secret, the dev secret; URL the staging host; URL another local port; anon key from the selection rule; `VITE_APP_ENV: staging`; an extra key; an expression value; no working-directory; another run command).
  - The FR-1 fixture gains the step (with the builder's `if`), so "regression-fr1.yml passes every FR-1 check" stays green.
- Red on the real `regression.yml` (`cd web && npm run test:hooks`: 897 tests, 895 pass, 2 fail; was 895/895):
  - FR-1.3 step-matrix test: `staging nightly: step "Build for the guards" does not run`, `staging dispatch: step "Build for the guards" does not run`, `steps not found: Build for the guards`.
  - FR-1.3.9a shape test: `0 "Build for the guards" steps (expected 1)`.
  - Every other test green, including "check \"matrix\": 11 mutations, each flagged" and "check \"guardBuild\": 12 mutations, each flagged".
- Green proof of the target: with the step pasted into a scratch copy of `regression.yml` exactly as 7c-fix-b says (then reverted with `git checkout`; not committed), `repo-config.test.mjs` is 118/118, including the real-file halves of the matrix and guardBuild controls.
- State: done
- Assumptions / open issues:
  - [Certain] The plan says "no `${{` in the step at all", but 7c-fix-b's `if` is `${{ env.TARGET == 'staging' && !inputs.smoke_only }}`. The check allows `${{` on the `if:` line only (the matrix tests what the `if` does); everywhere else it is flagged. A bare `if:` without `${{` also passes.
  - [Certain] `secretPlacementProblems` needs no change: the step reads no secret, and any secret added to it is flagged there and by the shape check.
  - [Uncertain] none.
- Next: builder — 7c-fix-b (`regression.yml` only); verifier 7c-fix-c green check (no separate red check: low risk; these red lines stand).

#### builder · 00c 7c-fix-b · 2026-12-23
- Read: CLAUDE.md, product.md, architecture.md; plan sub-step 7c-fix; the entries "architect · 00c S1 guard failures on staging" (a4b6607) and "tester · 00c 7c-fix-a" (ccab236); `tests/hooks/repo-config.test.mjs` and `tests/hooks/fixtures/regression-fr1.yml` (read-only); `.github/workflows/regression.yml`.
- Produced: `.github/workflows/regression.yml` only (plus this entry); commit "ci: 00c 7c-fix-b build for the guards on staging".
  - New step `Build for the guards` after `Build`, before `Row counts before`: `if: ${{ env.TARGET == 'staging' && !inputs.smoke_only }}`, `working-directory: web`, env exactly `VITE_SUPABASE_URL: http://127.0.0.1:9`, `VITE_SUPABASE_ANON_KEY: guards-only-not-a-key`, `VITE_APP_ENV: dev`, `run: npm run build`; the architect's comment above it (with the FR-1.3.9a reference). No secret, and no `${{` except on the `if:` line.
  - Header comment: the staging line now says a secret-free build pointed at a closed local port exists only for the guards' child runs and the suites still test the Preview; the VITE_* rule line notes the staging guards build has fixed dummy values, no secret. Nothing else changed.
- Orchestrator decision (technical, pre-approved, 2026-12-23): the tester's reading is accepted. `${{ }}` is allowed on the step's `if:` line only, so the planned `if: ${{ env.TARGET == 'staging' && !inputs.smoke_only }}` stands; no `${{` or `secrets.` anywhere else in the step. This resolves the plan's "no `${{` in the step at all" wording against 7c-fix-b's own `if`.
- Checks: `npm run test:hooks` 897/897 (was 895 pass, 2 fail); `npm run lint` 0 errors; `npm run typecheck` 0 errors. No Supabase stack started; nothing pushed.
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] Only `regression.yml` changed among source files; guard tests, `playwright.config.ts` and the fixture are untouched.
  - [Likely] The app loads with the dummy origin (architect's note); the verifier's 7c-fix-c reproduction confirms it locally.
  - [Uncertain] none.
- Next: verifier — 7c-fix-c green check (local reproduction, full loop, diff scope).

#### verifier · 00c 7c-fix-c · 2026-12-23 (logged by the orchestrator; the verifier is read-only)
- Read: CLAUDE.md, product.md, architecture.md; plan sub-step 7c-fix and "Must not change"; entries "architect · 00c S1 guard failures on staging" (a4b6607), "tester · 00c 7c-fix-a" (ccab236), "builder · 00c 7c-fix-b" (0f0b502). Head 0f0b502. No Supabase stack started.
- Produced: nothing (read-only).
  - Reproduction with no `web/dist` and `E2E_BASE_URL=http://127.0.0.1:4173` (no parent web server, as on staging): 482 run, 479 passed, exactly 3 failed: `guard.spec.ts:600` fixtures and smoke ("Timed out waiting 60000ms from config.webServer") and `guard.spec.ts:1464` ("Email me a code" not visible). The plan's literal `E2E_TARGET=local` command stops earlier on the parent's own web server, so it can't show the 3 alone.
  - Fix: the step's exact build (`VITE_SUPABASE_URL=http://127.0.0.1:9`, `VITE_SUPABASE_ANON_KEY=guards-only-not-a-key`, `VITE_APP_ENV=dev`) exit 0; guards 482/482 staging-like and 482/482 with the literal command.
  - Local loop: lint 0 (`--deny-warnings`); typecheck 0; `npm test` 290/290; `test:hooks` 897/897; build 0; `test:smoke` 8 passed, 1 skipped (as before). `regression.yml` parses.
  - Scope: 0f0b502 only `regression.yml` and plan.md; ccab236 only `tests/hooks/repo-config.test.mjs`, `tests/hooks/fixtures/regression-fr1.yml` and plan.md; `git diff a4b6607 HEAD -- web/e2e` empty; the four "Must not change" commands print nothing (the `ci:` prefix checked the same way as `build:`).
- State: **PASS**
- Open: [Likely] staging behaves the same; the live proof is S1 attempt 2 (3 guards pass, `guardDeployed` reads the Preview's `build-target.json`, Base URL is the Preview).
- Next: orchestrator — push; S1 attempt 2 once Sankar confirms `regression@pulsebay.in` exists on staging.

#### orchestrator · S1 attempt 2 green · 2026-12-23
- Sankar re-sent the staging invite for `regression@pulsebay.in` (Landlord, HQ only, C9). S1 attempt 2 dispatched: `regression.yml --ref feat/00c-staging-and-release-path -f target=staging`, run 51301817227 on 6e8bf8a (Preview `pulsebay-3iltmhjtl-pulsebay-ai.vercel.app`). **Success**, attempt 1.
- Guards 482/0 (the 3 from attempt 1 now pass: 7c-fix proven live), fixtures 1, auth 3, e2e 62, smoke 9, speed-data 1, hosted 11/11, csp 16. Parity 9 of 9, 0 differences in 666 object lines and 107 grant lines. Speed: leads 1,835 ms, Home 1,425 ms medians (2,013 rows). Base URL is the Preview. Summary copied byte for byte: `evidence/staging-51301817227-attempt-1-summary.md`.
- 7c-fix ticked. Next: verifier 7d (S1 conditions, csp disposition `report`, 0 violation events) in parallel with 7e (R1 rehearsal, `smoke_only`; Sankar told not to use staging for ~6 minutes).

#### verifier · 00c 7d S1 · 2026-12-23 (logged by the orchestrator; the verifier is read-only)
- Read: run 51301817227 (json, full log, `regression-evidence-staging` artifact); `csp.spec.ts`, `fixtures.setup.ts`, `regression.yml` at 876250e (`git diff 6e8bf8a 876250e`: evidence and plan only).
- Every S1 condition met on attempt 1, head 6e8bf8a: Base URL the Preview (`Deployment … (Preview): success`); 585 passed, 0 unexpected, 0 flaky, 0 skipped, retry 0; hosted 11/11; parity 9 of 9, rows 2 and 3 0 differences (`staging.txt` = `reference.txt` by `cmp`); speed medians 1,835 / 1,425 ms; "Run scope: ok … run id 51301817227-1"; protected rows unchanged; "Hosted-row gate: 11 of 11 rows passed"; csp disposition `report` (self-check one `{script-src, inline, report}` event), 0 violation events in the 15 page tests; the 3 attempt-1 guards pass; "Build for the guards" ran with the fixed dummy env and no secret; summary byte-identical to the artifact (sha256 f8133831…14954).
- Open: [Likely] guardDeployed's fetch of `<Preview>/build-target.json` is shown by the code path and the passing fixtures/guard tests, not by a log line. [Likely] smoke's `supabase-origin` annotation in results.json holds staging's origin incl. ref (not in the log; already routed to the reviewer at 9c, as for D1).
- Deviation: the evidence files were named `S1-…`, while AC-1 and 7d say `staging-<run>-attempt-<n>-summary.md`.
- State: **PASS**

#### orchestrator · 7d closed · 2026-12-23
- Decision (technical, pre-approved): the two S1 summaries renamed to AC-1's form (`git mv`, bytes unchanged): `evidence/staging-51233153948-attempt-1-summary.md`, `evidence/staging-51301817227-attempt-1-summary.md`; references in this plan updated. D1's `D1-…` file keeps its name (AC-1 names only the staging file). 7d ticked (D1 checked earlier, S1 above).

#### orchestrator · 7e R1 rehearsal attempt 1 red · 2026-12-23
- Dispatched `regression.yml --ref feat/00c-staging-and-release-path -f target=staging -f smoke_only=true`, run 51305158485 on 876250e (Preview `pulsebay-rk6bhrggr-pulsebay-ai.vercel.app`). **Failure.** Summary copied byte for byte: `evidence/staging-51305158485-attempt-1-summary.md`. Not re-run.
- Smoke 7 passed, 1 failed, 1 skipped (`/portal`, as before): `smoke.spec.ts:317` "5. security headers on /, /leads and /build-target.json": "security headers on {path} (CSP enforced)" → "Content-Security-Policy: missing (Content-Security-Policy-Report-Only is set instead)" on all three paths. "Row counts before" ran (10 tables); the after-snapshot line is not in the log because the run stopped at the smoke failure.
- Cause (orchestrator's reading, for the architect): `E2E_CSP_REPORT_ONLY` is set to `'1'` on staging only in the full-suite step (`regression.yml:261`); the "Smoke under prod rules" step that the `smoke_only` path runs doesn't set it, so smoke expects the enforced header while staging is still in phase 1 (report-only, step 8 enforces). A workflow/harness defect, not an app defect; never a test weakened. → architect (7e-fix), then tester, builder, verifier, as 7c-fix.

#### architect · 00c R1 smoke CSP disposition · 2026-12-23
- Read: CLAUDE.md, product.md, architecture.md; plan steps 7c-fix, 7e and 8, the entries "tester · step 6a (red)", "tester · step 6c (harness)", "orchestrator · tester 6a/6c decisions", "architect · 00c S1 guard failures on staging" and "orchestrator · 7e R1 rehearsal attempt 1 red"; spec FR-1.3 (item 10 and the staging E2E env line), FR-6 (phases 1 and 2), FR-7, Proof R1; `.github/workflows/regression.yml` (shared E2E step, "Smoke under prod rules", `prod-smoke`); `web/e2e/smoke/smoke.spec.ts` (test 5), `web/e2e/smoke/headers.ts`, `web/e2e/guards/headers.spec.ts`; `tests/hooks/repo-config.test.mjs` (FR-1.3.10 check, phase-aware env, the 8b `E2E_CSP_REPORT_ONLY` helper); `gh run view 51305158485 --log-failed`.
- **Cause (confirmed): a sequencing slip, not a defect.** The log's only failure is test 5's `Content-Security-Policy: missing (Content-Security-Policy-Report-Only is set instead)` on /, /leads and /build-target.json. "Smoke under prod rules" is `prod-smoke`'s smoke step with only `E2E_BASE_URL` and `E2E_EXPECT_APP_ENV` swapped (spec FR-1.3.10; repo-config compares the env key for key), so it expects the enforced key, which is what prod will serve. Staging sends `-Report-Only` until 8c. Testers 6a and 6c flagged this, and the orchestrator decided on 2026-12-22 that R1 runs after 8c (option a); 7e's text didn't carry that, so it was dispatched early.
- **Decision (technical, pre-approved): uphold option (a).** No code, test or workflow change. 7e moves after 8e (S2 green on the same head); attempt 2 is a new dispatch, and attempt 1's summary stays as evidence. The plan now has 7e-fix (tester none, builder none, verifier read-only confirmation), a note at 7e and a line at the end of 8e.
  - Why not (b), a staging-only `E2E_CSP_REPORT_ONLY` on the smoke step: it bends the FR-1.3.10 equality check, so the rehearsal would no longer prove `prod-smoke`'s exact shape, which is AC-4's point. It would also last only until 8c deletes it (8b's "no workflow sets it" case). (c), skipping test 5, weakens a test.
  - Step 8 already switches both steps together: the flag is set in one place only (the shared E2E step, `regression.yml:261`), and 8c removes it and renames the `vercel.json` key in one commit. After that the full suite, the rehearsal and `prod-smoke` all expect enforced. `prod-smoke` stays as it is: enforced is correct for prod, and it can't run before R1a anyway (spec FR-1.3, "a dispatch fails at smoke until R1a").
- Spec: no amendment. FR-1.3 already limits `E2E_CSP_REPORT_ONLY` to the staging E2E step "during the report-only phase", and FR-1.3.10 makes the rehearsal match prod; Proof R1 names no phase. The order is plan-level only.
- State: done
- Assumptions / open issues:
  - [Certain] With the enforced key from 8c, test 5's three lines pass on the Preview: the header value is unchanged, and S1's csp project saw 0 violation events under the same policy.
  - [Likely] R1 attempt 2 then shows "Row counts: 0 rows created or removed (10 tables)": smoke writes nothing, and "Row counts before" already read 10 tables in attempt 1.
  - [Uncertain] none.
- Next: verifier — 7e-fix-c (read-only, can run now); orchestrator — carry on with 8a (Sankar's click-through) and 8b–8e, then 7e (R1 attempt 2) right after S2, telling Sankar the 6-minute window first.

#### verifier · 00c 7e-fix-c · 2026-12-23 (logged by the orchestrator; the verifier is read-only)
- Run 51305158485 (dispatch on 876250e, failure): the only failure is `smoke.spec.ts:317` test 5, one line per path, "Content-Security-Policy: missing (Content-Security-Policy-Report-Only is set instead)" on `/`, `/leads`, `/build-target.json`; 7 passed, 1 failed, 1 skipped (`/portal`), junit `tests="9" failures="1" skipped="1"`; 0 CSP violation events (listener teardown green, self-test green); "Row counts snapshot (10 tables)"; smoke step env `CI`, `E2E_TARGET`, `E2E_BASE_URL`, `E2E_EXPECT_VERCEL_HEADERS`, `E2E_EXPECT_APP_ENV`, no secret; summary byte-identical to the artifact (sha256 fcd2c005…414daab); e3930bc changes only plan.md. Local: `guards/headers.spec.ts:164` "report-only present when enforced is expected" 1 passed, no Supabase stack.
- State: **PASS**. 7e-fix ticked; 7e (R1 attempt 2) runs as a new dispatch on the S2-green head after 8e.

#### tester · 00c 8b · 2026-12-23
- Read: CLAUDE.md, product.md, architecture.md; plan step 8 (8a–8f), "architect · 00c R1 smoke CSP disposition", "verifier · 00c 7e-fix-c"; spec AC-7, FR-6 (phase 2), FR-10 items 10 and 11, Test strategy "Changes to existing tests" 10–11, T10, owner step F; `tests/hooks/repo-config.test.mjs` (6a vercel.json block, AC-10 releases README, Stage 5 N8); `web/vercel.json`, `.github/workflows/regression.yml`, `sdlc/releases/README.md`, `README.md` (read-only).
- Produced: `tests/hooks/repo-config.test.mjs` only (commit in this entry's `test:` commit).
  - New `00c FR-6 phase 2: the CSP is enforced (step 8b; AC-3)`: "no workflow sets E2E_CSP_REPORT_ONLY" (any non-comment workflow line naming it, so an empty value or an inline `run:` setting also fails); "the CSP key in web/vercel.json is Content-Security-Policy" (exactly one CSP header); a self-check with negative controls. 6a's phase-pairing case is not touched.
  - FR-10 item 10 (approved at the spec gate): the old 'says "No release is possible until staging exists (00b)."' is replaced by: the sentence is gone; step 2 names `../pulsebay-cc-staging`, `target=staging` and the Preview URL; step 7 has `gh workflow run regression.yml --ref main -f target=prod`. Plus AC-7's step 6 line: the Production env vars, the prod Supabase host in the CSP and Ignored Build Step → Automatic, each before `vercel promote`. Self-check for the step reader and the order check. "gives the Stage 5b procedure in order…" unchanged.
  - FR-10 item 11 (architect's T10 wording): Stage 5 N8 is replaced by `00c T10 README Vercel section`: section 4 names `vercel-production`, says "never pushed", ties the Production env vars to R1a and the Ignored Build Step → Automatic to R1a (same paragraph), and no longer carries "Don't create the Vercel project until 00b" or a "never (be) created / never exists" line. Self-check with negative controls.
  - Item 9: nothing (1a's N7 block).
- Red (exact, 7 failures, all new; every self-check green):
  - `sdlc/releases/README.md still says "No release is possible until staging exists (00b)."`
  - `sdlc/releases/README.md step 2 does not mention: ../pulsebay-cc-staging, /Preview(['’]s)? URL/i` (`target=staging` already there)
  - `sdlc/releases/README.md step 7 does not mention: gh workflow run regression.yml --ref main -f target=prod`
  - step 6: `step 6 does not list the Production env vars`, `step 6 does not list the prod Supabase host in the CSP`, `step 6 does not list Ignored Build Step → Automatic`
  - README: `README section 4 does not name the production branch vercel-production`, `… does not say vercel-production is "never pushed"`, `… does not say the Production env vars wait for R1a`, `… does not say the Ignored Build Step goes to Automatic at R1a`, `README section 4 still says "Don't create the Vercel project until 00b"`
  - `a workflow still sets E2E_CSP_REPORT_ONLY`: `regression.yml:261 E2E_CSP_REPORT_ONLY: ${{ env.TARGET == 'staging' && '1' || '' }}`
  - `web/vercel.json's CSP key is Content-Security-Policy-Report-Only, expected Content-Security-Policy (FR-6 phase 2, enforced)`
- Counts: repo-config 126 tests, 119 pass, 7 fail (was 118; +8 net: 2 old cases replaced by 7, 3 CSP cases added). `npm run test:hooks` 905 tests, 898 pass, 7 fail. lint 0, typecheck 0.
- State: done (red)
- Assumptions / open issues:
  - [Certain] No source, config, workflow or doc touched besides this entry. Only the two FR-10 cases (items 10, 11) were replaced, as approved at the spec gate; each replacement is stricter.
  - [Likely] After 8c, 6a's phase-pairing case goes green with the rename (flag gone, key enforced), as the plan says.
  - [Likely] 8c's README edit must keep "AC-11 README Releasing a change" green: it still asserts "no production project yet" and "00b" in that section (not in FR-10, so unchanged).
  - [Uncertain] 8c's extra release-README line ("`vercel-production` still at its recorded commit and still Vercel's production branch") is not in 8b's list, so no case asserts it; the architect may add one if wanted. If Sankar's 8a click-through changes the policy value, FR61_CSP (6a) moves with it, not these cases.
- Next: verifier — separate red check for the two CSP cases (`node --test tests/hooks/repo-config.test.mjs`); the AC-7 docs cases go by these messages. Then builder 8c.

#### verifier · 00c 8b separate red check · 2026-12-23 (logged by the orchestrator; the verifier is read-only)
- c4600f0: repo-config 126 / 119 / 7 (was 118 / 118); `test:hooks` 905 / 898 / 7; the 7 failures are plain assertions with the tester's exact messages (AC-7 README ×4, T10 README section 4, `regression.yml:261 E2E_CSP_REPORT_ONLY`, `vercel.json` CSP key). Self-checks and 6a's pairing case green. Non-vacuity (scratch worktree, removed): flag line deleted and key renamed → both CSP cases green, 126 / 121 / 5 (only the AC-7 docs cases left), `test:hooks` 905 / 900 / 5. Diff: test path and plan.md only; the replaced FR-10 item 10 and Stage 5 N8 cases are equally strict or stricter (spec-gate approved).
- Note: a fresh scratch worktree needs `web/node_modules` for the build/config hook tests.
- State: **PASS**. Orchestrator: builder 8c runs now, not pushed until Sankar's 8a click-through is in (a CSP line would go to the architect first).

#### builder · 00c 8c · 2026-12-23
- Read: CLAUDE.md, product.md, architecture.md; plan step 8 (8a–8e), "tester · 00c 8b", "verifier · 00c 8b separate red check", "architect · 00c R1 smoke CSP disposition"; spec T1/T10, FR-6 phase 2, AC-7, owner steps D and F, proposed architecture changes 2–3 and 5; `tests/hooks/repo-config.test.mjs` (8b cases, AC-11, 6a pairing; read-only).
- Produced (this `build:` commit):
  - `web/vercel.json`: header key `Content-Security-Policy-Report-Only` → `Content-Security-Policy`; value byte-for-byte unchanged.
  - `.github/workflows/regression.yml`: the `E2E_CSP_REPORT_ONLY` line removed from the shared "E2E tests" step (its only occurrence; no comment named report-only, so no comment change).
  - `sdlc/releases/README.md`: "No release is possible until staging exists (00b)." removed; step 2 names `../pulsebay-cc-staging`, the `target=staging` dispatch and the Preview URL; step 6 lists, before `vercel promote`, the prod Supabase host CSP PR, the Production env vars, Ignored Build Step → Automatic, and the `vercel-production` commit and production-branch check (T10, proposed architecture change 3); step 7 carries Sankar's `gh workflow run regression.yml --ref main -f target=prod` block.
  - `README.md`: section 4 rewritten per T1 as amended by T10 and step D (`vercel-production` at a fixed commit, never pushed; three guards; staging = `main` Preview and its alias; Production env vars and Ignored Build Step → Automatic wait for R1a); "Testing locally" adds `npm run test:e2e:local` and the `web/dist` note; the nightly section opens with the three lanes. "Releasing a change" untouched (AC-11 green).
- Checks: `test:hooks` 905 / 905 (was 898 / 7 fail); lint 0; typecheck 0; `npm test` 290 / 290 (13 files); build exit 0. `test:db` not run (no migration or SQL touched).
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] No test path touched. Not pushed: Sankar's 8a click-through is still pending; if it shows a CSP line, the architect decides before this goes out.
  - [Likely] The R1 rehearsal (7e) now expects enforced and staging will serve it once pushed; S2 (8e) must confirm the `csp` self-check reports `enforce`.
  - [Uncertain] README "Running it by hand" and "Who gets the failure emails" still use `~/Documents/pulsebay-command-centre`, not the workstation path; outside 8c's list, left for the closing docs step.
- Next: verifier — 8d local green (local loop, `npm run test:e2e:local`, "Must not change" commands).

#### verifier · 00c 8d · 2026-12-23 (logged by the orchestrator; the verifier is read-only)
- f10bb18: lint 0; typecheck 0; `npm test` 290/290; `test:hooks` 905/905 (8b's 7 red now green); `test:db` 569 passed (this branch's MIN_CHECKS 569), parity manifest 820 lines identical twice, ending "every migration ran a second time without error" (container stopped); build 0; `test:e2e:local` 556 passed, 1 skipped (smoke 5, no Vercel headers locally), run scope ok, protected rows unchanged, stack stopped, `supabase/.temp` checksums unchanged. "Must not change" commands print nothing. Diff: `regression.yml` (−1 line), `README.md`, `sdlc/releases/README.md`, `web/vercel.json` (value byte-identical apart from the key), plan.md; `E2E_CSP_REPORT_ONLY` gone from `.github/`.
- Open: enforced CSP on a real Preview is S2's proof (csp self-check `enforce`, `__cspProbe` undefined, 0 violations, enrol QR loads). README `~/Documents/...` paths in two sections → closing docs step.
- State: **PASS**. Push and 8e S2 wait for Sankar's 8a click-through.

#### orchestrator · 00c 8a · 2026-12-23
- Sankar ran the C1 click-through (FR-6.3 route list, fresh invitee's enrol screen included) on the Preview of e3930bc (report-only header confirmed by `curl -sI`) and reported "no CSP message". Recorded: `evidence/csp-click-through-2026-12-23.md`. 8a ticked; no CSP line, so nothing goes to the architect.
- Next: push c4600f0…this commit; dispatch 8e S2 (`regression.yml --ref feat/00c-staging-and-release-path -f target=staging`); verifier checks csp `enforce`, `__cspProbe` undefined, 0 violations, enrol QR; then 7e (R1 attempt 2, smoke_only) after warning Sankar.

#### verifier · 00c 8e S2 · 2026-12-23 (logged by the orchestrator; the verifier is read-only)
- Run 51364710113 (`regression.yml -f target=staging`), head 64bbf64 (f10bb18 included), attempt 1, success. Preview `pulsebay-qix5u7g36-pulsebay-ai.vercel.app`, appEnv staging.
- 585 passed (guards 482, fixtures 1, auth 3, e2e 62, smoke 9, speed-data 1, hosted 11, csp 16); unexpected 0, flaky 0, skipped 0, retry 0. Hosted-row gate 11 of 11. Parity 9 of 9, rows 2 and 3 0 differences in 666 and 107 lines, `staging.txt` = `reference.txt`. Speed medians 1,993 / 1,496 ms. Run scope ok (run id 51364710113-1); protected rows unchanged; guards build with the dummy env.
- Enforced: `curl -sI` on /, /leads, /build-target.json shows `content-security-policy` (no Report-Only), value byte-identical to `web/vercel.json`. csp self-check `[{script-src, inline, enforce}]`, `__cspProbe` undefined; 0 violation events in the 15 csp page tests and 9 smoke tests; `auth.setup.ts:42` enrol QR loaded with no violation for super, staff and landlord.
- Summary byte-identical to the artifact (sha256 5007ee1b…a4508a57).
- Open: [Likely] `main` now has a 10th migration (05a proposals); before S3 (10b) Sankar pushes it to staging, or parity row 1 fails as designed. [Likely] smoke's `supabase-origin` annotation carries staging's origin; for the reviewer at 9c.
- State: **PASS**. 8e ticked. Next: orchestrator — 7e R1 attempt 2 (smoke_only) after warning Sankar.

#### verifier · 00c 7e R1 attempt 2 · 2026-12-23 (logged by the orchestrator; the verifier is read-only)
- Sankar OK'd the 6-minute window. Run 51368783181 (`regression.yml -f target=staging -f smoke_only=true`), new dispatch on 79c569c (code = S2's 64bbf64), attempt 1, success, 2 min 28 s.
- Smoke only: E2E, builds, Summary and hosted-row gate skipped; row counts before/after, "Smoke under prod rules", "Summary (smoke only)" ran. 9 tests: 8 passed, 1 skipped (`smoke.spec.ts:273` /portal, "FR-8: /portal is not served on prod (E2E_TARGET=prod)"), retry 0.
- Enforced CSP: test 5 (`smoke.spec.ts:317`) passed; `curl -sI` on /, /leads, /build-target.json shows one `content-security-policy` header, value byte-identical to `web/vercel.json`. Step env has no secret and no `E2E_CSP_REPORT_ONLY`.
- No writes: 10-table row counts identical before and after ("0 rows created or removed").
- Summary byte-identical to the artifact (sha256 995641b8…ad814f6dd). Against attempt 1 (51305158485) only test 5 changed, red → green.
- Open for the reviewer at 9c: [Likely] "Parity manifests" also runs on smoke_only (read-only, extra work); [Likely] smoke's `supabase-origin` annotation names staging's origin.
- State: **PASS**. 7e ticked. Next: 8f (architecture.md, architect), then step 9.

#### orchestrator · 00c 8f merge of main · 2026-12-23
- Merged `origin/main` (1f7b52e: 05a proposals incl. `20261211000010`, 05a close-out, the 06 split) as a16c71f. A merge, not the rebase the step names: the branch is pushed and a rebase would need a force push (technical decision, pre-approved). One conflict, `web/e2e/smoke/smoke.spec.ts`, both sides adding tests at the same place; resolved as a pure union (both blocks verbatim), checked by the verifier below.

#### verifier · 00c 8f merge of main · 2026-12-23 (logged by the orchestrator; the verifier is read-only)
- Merge resolution: `diff a16c71f^1 a16c71f` on `smoke.spec.ts` adds only main's 12-line "3c … /proposals/0000…" block, byte-identical to base→main; 00c's "5. security headers…" and CSP self-test unchanged; no assertion changed. No other file conflicted.
- Local loop on a16c71f: lint 0; typecheck 0; `npm test` 739/739 (23 files); `test:hooks` 905/905; `test:db` 897 passed (MIN_CHECKS 897 from main), parity manifest 1,303 lines identical twice, ending "every migration ran a second time without error" (container stopped); build 0; `test:e2e:local` 579 passed, 1 skipped (smoke 5, by design without `E2E_EXPECT_VERCEL_HEADERS`), 10 migrations applied, run scope and protected rows ok, `supabase/.temp` checksums unchanged, stack removed, build re-run.
- No hook test counts smoke tests or migrations by number.
- Open: [Likely] CI hasn't run a16c71f; the full green PR run comes at CP3 (9a).
- State: **PASS**. Next: architect applies spec "Proposed architecture changes" 1–6 to architecture.md (`arch:`).

#### architect · 00c 8f architecture.md · 2026-12-23
- Read: CLAUDE.md, product.md, architecture.md (with 05a's 2026-12-23 close-out from the a16c71f merge); plan step 8f and the session log (Stage 2/3a gate: Q-A (b); Q-C ap-south-1; owner steps A, D4, D7; Q-D (a) and the logout; hook gaps G1–G10, F1–F3 and the step-2 known-debt list; the R1 disposition; 8a "no CSP message"; 8e S2 and 7e R1 attempt 2 verifier entries; the 8f merge); spec T1, T9, T10, Q-A, FR-9 and "Proposed architecture changes" 1–7; `web/vercel.json`, `regression.yml` (crons, targets, port reservation, start retry), `README.md` section 4 (read-only).
- Produced: the `arch:` commit that adds this entry. `sdlc/product/architecture.md`:
  - item 1: staging row (ref `texcenwknwziuqgunmzr`, ap-south-1, Vercel `pulsebay-cc` in team `pulsebay-ai`, per-commit Preview for regression, alias `pulsebay-cc-git-main-pulsebay-ai.vercel.app` as README has it, in place of the spec's `<team>`); prod row "reached only by `vercel promote` … (a rebuild with Production env vars)";
  - item 2: the `vercel-production` and three-guards paragraph and the `../pulsebay-cc-staging` line under the deploy steps; step 3 names `target=staging`;
  - item 3: release policy item 2 is now "Nightly lanes" (dev 02:00 IST; staging Wed and Sun 03:00 IST plus on demand, Preview found through deployment statuses, `smoke_only` rehearsal; `prod-smoke` with no secrets, Sankar only; hosted-row gate), parity (a) says "the target"; item 3(b) names `target=staging`; item 3 adds the before-first-promote line;
  - item 4: a "Security headers" cross-cutting rule;
  - item 5: "No CSP header" struck as covered by 00c (S2 run 51364710113); "Hosted `service_role` grants" was already struck, unchanged; five new rows (`connect-src` hosts, CLI ports, prod smoke before R1a, `web/dist` overwrite, `vercel-production` unprotected, with the no-login clause per Q-D (a) and the D4 commit);
  - item 6: seven decision rows dated literally "at merge", Q-A filled as "off for Previews (Vercel Authentication disabled; Q-A (b), Sankar 2026-12-21)" with the reason from the spec;
  - consistency edit: the workspace paragraph no longer says local e2e can't run; it names `npm run test:e2e:local`, staging dispatches and no Vercel login;
  - the production-gate row gains the step-2 known debt the orchestrator assigned to 8f (G8 re-run, heredoc to a shell, alias chain, `createRef` name literal) and the deliberate over-blocks.
  - spec FR-9 gains one "Step 2 outcome" line pointing at that row.
  - 05a's 2026-12-23 text (known-debt rows, decision row) unchanged. Item 7 (CLAUDE.md) not applied (10d). roadmap.md, tests and source untouched.
- State: done
- Assumptions / open issues:
  - [Certain] The decision-log date cell is the literal "at merge"; the orchestrator or 10d's docs PR may replace it with the merge date.
  - [Likely] The first deployment's `dpl_…` id is still not recorded in this log (D4 fallback); AC-2 at 10a needs it. Not an architecture.md item.
  - [Likely] For the reviewer at 9c, left unfixed: "Parity manifests" also runs on `smoke_only` dispatches (read-only, extra work); smoke's `supabase-origin` annotation names staging's origin. README's `~/Documents/...` paths remain for the closing docs step.
- Next: orchestrator — step 9a (CP3: push and a full green PR run on the last code commit); then verifier 9b and reviewer 9c.

#### orchestrator · 00c 9a CP3 · 2026-12-23
- Pushed b3d35e5 (8f architecture changes on top of the main merge). PR #19 CI run 51372941800: success (changes, e2e, web, db, all-green, summary). Summary copied byte for byte: `evidence/CP3-51372941800-attempt-1-summary.md`. 9a ticked.
- Next: verifier 9b (evidence), then reviewer 9c.

#### verifier · 00c 9b evidence · 2026-12-23 (logged by the orchestrator; the verifier is read-only)
- All 10 committed `*-attempt-1-summary.md` files byte-identical to fresh artifact downloads; every cited regression run is attempt 1.
- AC-8 median of the 3 `code=true` PR runs: 51100157249 7:56, 51173683627 8:27, 51372941800 9:22 → **8:27** (≤ 10:00).
- "Must not change" commands (and the `ci:` prefix check) print nothing. `build:`/`ci:` commits touch no test path; `test:` commits only test paths and sdlc. Test-path files beyond the plan table (`fixtures/reset.ts`, `helpers/service.ts`, `hosted/parity.spec.ts`, `helpers/hosted-checks.ts`, `csp/read-rule.ts`, `guards/csp-read-rule.spec.ts`) are all logged tester decisions.
- Removed-assertion grep: every removed line maps to FR-10 items 1–11, 14, 15, 16 with a replacement in HEAD; `smoke.spec.ts`'s two lines are the FR-3.5 rewording (same assertion, origin now a worker fixture). No test weakened.
- `vercel-production` = 3739edd (unmoved). R1 log: "Row counts: 0 rows created or removed (10 tables)". All 7 actions SHA-pinned in both workflows.
- **F1 (FAIL as first reported):** CP1 and CP2 summaries were missing from `evidence/`. Fixed by the orchestrator: `evidence/CP1-51100157249-attempt-1-summary.md` (sha256 10ad023a…) and `evidence/CP2-51173683627-attempt-1-summary.md` (sha256 690d6dc5…), both `cmp`-identical to fresh downloads and to the verifier's own copies, matching the verifier's hashes. With F1 closed, 9b passes.
- Not yet provable before merge: AC-1 S3 (10b; Sankar pushes `20261211000010` to staging first, or parity row 1 fails as designed); AC-2 V1 (10a; first deployment's `dpl_…` id still to record); AC-7 CLAUDE.md proposal (10d); AC-8 nightly clause (10c).
- Outside 00c: dev nightly 50185958719 (2026-12-17, 9bd7a69) red in `specs/approvals-access.spec.ts › landlord › a landlord on the lead's URL still sees Lead not found`, not recorded in any plan; routed to the orchestrator as an 04 item. Doesn't block 00c.
- 9d note: HEAD commits after b3d35e5 are docs only (skip run); 9d cites CP3 (51372941800) as the last code commit's full run.
- State: **PASS** (after F1). 9b ticked. Next: reviewer 9c.

**Proof of done (AC → test → result)**

| AC | Tests (PR, every run) | Hosted or local proof | Result |
|---|---|---|---|
| AC-1 Staging green | `playwright-projects` staging lists; `guard.spec.ts` pairing, `guardDeployed`, run scope; `guards/parity-target.spec.ts`; repo-config FR-1 blocks | S1 attempt 1 51233153948 red (kept) · S1 51301817227 green (585 passed, hosted 11/11, parity 9/0/0, speed 1,835 / 1,425 ms) · S2 51364710113 green enforced (speed 1,993 / 1,496 ms) · S3 on `main` | Met on the branch head; S3 pending (10b) |
| AC-2 No accidental production | `production-gate.test.mjs` `vercel-production` cases; repo-config `git.deploymentEnabled` | `vercel-production` = 3739edd, unmoved · V1 after merge | PR part met; V1 pending (10a) |
| AC-3 Headers and CSP | `guards/headers.spec.ts`; smoke CSP listener self-test; repo-config `vercel.json` and phase-2 blocks; `auth.setup.ts` enrol listener | S1 report-only, 0 violations · C1 `evidence/csp-click-through-2026-12-23.md` · S2 enforced: csp 16/16, `enforce`, 0 violations, enrol QR ×3 | Met |
| AC-4 Prod smoke is safe | `playwright-projects` prod `[smoke]`; `guard.spec.ts` prod refusals; repo-config `prod-smoke`; `row-counts.test.mjs`; hook R12 | R1 attempt 1 51305158485 red (kept) · R1 51368783181 green: smoke 8 + 1 skipped, no secret, 0 rows changed | Met |
| AC-5 Nightly hardening | `hosted-gate`, `mask-error`, `start-retry`, `regression-summary` tool tests; repo-config N4, N7, N8 | N1a 51102474887 and N1b 51105052571 red at the gate only, emails received · P1 51107876993 green · 7 actions SHA-pinned, Node 24 | Met |
| AC-6 Local e2e in one command | `local-e2e.test.mjs` | L1 `evidence/local-e2e-L1-2026-12-22.md` (356 passed; re-run at 8f: 579 passed, `.temp` unchanged) | Met |
| AC-7 Release kit and docs | repo-config AC-7 blocks | CLAUDE.md e2e line in the 10d PR | Repo part met; 10d pending |
| AC-8 No regressions | full suite; FR-10 items only | CP1 51100157249 7:56 · CP2 51173683627 8:27 · CP3 51372941800 9:22 → median 8:27 · D1 51175661911 dev green · first nightly after merge | PR part met; nightly pending (10c) |

#### reviewer · 00c Stage 5 · 2026-12-23 (logged by the orchestrator; the reviewer is read-only)
- Reviewed `git diff origin/main...HEAD` (69 files, base 1f7b52e), 105 commits, PR #19; three passes. State: **FAIL** — 3 Important, 5 Nit.
- **I1 (security):** script injection through the Preview URL. `find-preview.mjs:60-69,137,156-157` validates the parsed URL but emits the raw `environment_url` (stdout, `--out`, `url=` in `$GITHUB_OUTPUT`); `regression.yml:291,311` paste `${{ steps.preview.outputs.url }}` into `run:`. `https://a.vercel.app/"$(id)"` passes; a newline adds a `$GITHUB_OUTPUT` line. Needs a forged deployment status (deployments: write). Fix tester-first: `find-preview.test.mjs` cases (quote/`$(`/backtick/newline not accepted, nothing written to `$GITHUB_OUTPUT`), repo-config "no `${{ steps.` inside any `run:`"; builder: accept only `^https://[a-z0-9-]+\.vercel\.app/?$`, emit `u.origin`, pass the URL to both Summary steps through step `env`. Separate verifier red check; 9d needs a new staging dispatch (full + smoke_only).
- **I2:** PR #19 title still "draft, in progress" and body lacks the AC table. Orchestrator, before 9d.
- **I3:** "Deviations from plan" still "(none yet)": unlisted test-path files (`csp/read-rule.ts`, `guards/csp-read-rule.spec.ts`, `helpers/hosted-checks.ts`, `helpers/service.ts`, `hosted/parity.spec.ts`, `fixtures/reset.ts`, `smoke/csp-listener.ts`, `tests/hooks/fixtures/regression-fr1.yml`), P1 (AC-1 on the branch head), 8f merge instead of rebase, 7c-fix "Build for the guards", the architect's two 8f edits beyond items 1–6 (both checked accurate). Record fix.
- Nits: N1 parity/reference steps run on smoke_only for nothing (header comment wrong); N2 any `*.vercel.app` host accepted — tighten to `-pulsebay-ai.vercel.app`; N3 `supabase-origin` annotation — recommend accept (ref is public in the CSP header), one line to record; N4 "at merge" dates → merge date in 10d; N5 row counts cover only the 9 `service_role`-readable tables.
- Checked clean: secrets selection and scoping, prod-smoke (no secrets, read-only), production-gate hook (no new bypass), CSP text, tool scripts, SHA pins, `vercel-production` at 3739edd, commit prefixes, CP3 green on the PR head.
- Next: architect decides I1's exact rule and N1, N2, N3, N5, and writes the I3 deviations; tester then builder for I1 (+ accepted nits) with a separate verifier red check; orchestrator I2; then 9d (CP4 + new staging dispatch, full and smoke_only), Sankar's merge.

#### architect · 00c 9c-fix decisions · 2026-12-23
- Read: CLAUDE.md, REVIEW.md, architecture.md; spec T2, FR-1.3, FR-2, FR-3.2, FR-3.5, FR-7, FR-10; plan steps 9–10 and the entry "reviewer · 00c Stage 5"; `scripts/find-preview.mjs`, `scripts/row-counts.mjs`, `.github/workflows/{regression,ci}.yml`, `web/e2e/fixtures/guard.ts`, `web/e2e/smoke/smoke.spec.ts` (prod host rule), `tests/tools/find-preview.test.mjs` and its fixtures, `tests/hooks/repo-config.test.mjs` (step matrix, summary check), `web/e2e/fixtures/guard.spec.ts` host rows (all read-only). Read-only `gh api` of this repo's deployments and statuses: 21 Preview deployments, 21 `success` statuses, every one created by `vercel[bot]`, every URL `https://pulsebay-<9>-pulsebay-ai.vercel.app` with no trailing slash.
- Decisions (technical, pre-approved; reasons):
  - **I1 rule:** the raw `environment_url` must match `^https://[a-z0-9][a-z0-9-]*-pulsebay-ai\.vercel\.app/?$`; the script emits `new URL(raw).origin`. Refusing on the raw string (not on the parsed URL) matters: WHATWG parsing silently drops newlines, so a parsed-URL check would pass the `$GITHUB_OUTPUT` payload. Plus: only `vercel[bot]` deployments and statuses count, chosen before "newest". That is the real trust boundary: the reviewer's scenario needs a forged status, and a forged status carries the forger's login. Printed environment and state values are made safe so no API value can start a `::` workflow-command line (same class of bug as I1, found while reading line 134). Summary steps take the URL through step `env` as `"$SUMMARY_BASE_URL"`.
  - **repo-config form:** "no `${{` inside any `run:` in any workflow", wider than the reviewer's `${{ steps.`. Today only the two Summary steps break it (`ci.yml` has none; `Check ${{ env.TARGET }} is up` is a `name:`), so nothing else needs the same treatment. Becomes an architecture.md rule (Workflows).
  - **N2 accepted, in all three places** (`find-preview.mjs`, `guard.ts` staging arm, smoke's prod host rule), one suffix `-pulsebay-ai.vercel.app`. Every Preview URL in the log and evidence and the `main` alias match. The suffix is not a trust boundary on its own (anyone can name a Vercel project `x-pulsebay-ai`); it narrows the hosts the harness types fixture sign-in codes into. Rejected: suffix in `find-preview` only (two rules for one thing); the exact `pulsebay-<9>` shape (Vercel can change the hash length).
  - **N1: skip, not just the comment.** setup-cli, the reference start and wait and "Parity manifests" skip on staging `smoke_only`. Reasons: least privilege (the rehearsal stops reading `STAGING_PARITY_DB_URL`), about 3–4 Actions minutes saved, and R1b proves it at no extra cost since 9c-fix already forces a `smoke_only` dispatch. Repo-config cases first.
  - **N3 accepted** (plan P7): the origin is public in the CSP header, bundle and `/build-target.json`.
  - **N5 limit noted** in spec FR-7 and an architecture.md known-debt row, with the rule that a new `service_role` select grant adds the table to `row-counts.mjs`.
  - **N4** left for 10d (bullet added).
  - **I3** written: "Deviations from plan" lists the eight unlisted test-path files, P1, 7c-fix, the 8f merge, the two 8f architecture.md edits and 9c-fix, each with the session-log entry it comes from.
- Produced: plan.md (Files rows, step 9c-fix, 9d S2b/R1b and I2, 10d N4, Decisions P5–P8, Deviations from plan, this entry); spec.md (T2 amendment, FR-1.3 steps 3, 14 and new 17, FR-2, FR-3.2, FR-3.5, FR-7 limit, FR-10 items 17–20); architecture.md (staging lane wording, the Workflows rule, the N5 known-debt row, one decision row dated "at merge"). The `arch:` commit that adds this entry. No test or source touched.
- State: done
- Assumptions / open issues:
  - [Certain] With the new constants, every existing find-preview, guard and repo-config case still passes on today's code; red comes only from the new cases and the rewritten item 20 check.
  - [Likely] Vercel keeps posting statuses as `vercel[bot]`. If that changes, find-preview fails closed (times out with "ignored" lines), never open.
  - [Likely] `upload-artifact` with the parity glob matching nothing on `smoke_only` only warns, because other paths match; R1b shows it.
  - [Uncertain] Whether `playwright-projects.test.mjs`'s `PREVIEW` passes through a host rule at `--list` time; the tester checks and moves it only if so.
  - [Likely] For 10a: GitHub lists no `Production` deployment at all for this repo today (21 entries, all Preview), so 10a's "every `^Production` entry is D4's" may be vacuous; the orchestrator says so in the evidence rather than treating it as a failure.
- Next: tester — 9c-fix-a (red), then 9c-fix-b (harness); verifier 9c-fix-c (separate red check); builder 9c-fix-d; verifier 9c-fix-e; orchestrator I2, then 9d (CP4, S2b, R1b) and Sankar's merge.

#### tester · step 9c-fix-a and 9c-fix-b · 2026-12-23
- Read: CLAUDE.md, REVIEW.md, architecture.md; spec T2 amendment, FR-1.3 steps 3/14/17, FR-2, FR-3.2, FR-3.5, FR-7, FR-10 items 17–20; plan step 9c-fix, Decisions P5–P8, "reviewer · 00c Stage 5", "architect · 00c 9c-fix decisions"; `scripts/find-preview.mjs`, `.github/workflows/{regression,ci}.yml`, `tests/tools/find-preview.test.mjs` and `fixtures/github/*.json`, `tests/hooks/repo-config.test.mjs`, `tests/hooks/fixtures/regression-fr1.yml`, `web/e2e/fixtures/guard.ts`, `guard.spec.ts`, `web/e2e/smoke/smoke.spec.ts`, `tests/tools/playwright-projects.test.mjs` (source read-only).
- Produced:
  - **20aa746** `test:` 9c-fix-a (red). find-preview: new describe "find-preview: Stage 5 URL shape, creator and output" (26 cases: 13 refused URLs, 2 accepted, 8 creator, 2 printing; plus `Vercel[bot]`, `vercel`, `vercel[bot]-example` as "not exactly vercel[bot]", stricter than the step's list); `PREVIEW_URL` and both fixtures' `creator` (item 17). repo-config: `runExpressionProblems` ("no `${{` inside any `run:`", every workflow) with 5 negative and 4 positive controls; item 20 in `summaryProblems` (raw `--base-url "$SUMMARY_BASE_URL"`, env an expression on `steps.preview.outputs.url`, no secret, renders as before) with 6 new `summary` controls; `referenceSkipProblems` (N1 matrix + no parity secret in a running step's env on staging `smoke_only`) as FR-1 check `referenceSkip` with 10 controls and a real-file test; `hostRuleProblems` (rule once in each of the three files, no `endsWith(".vercel.app")`) with self-checks; the FR-1 fixture in the new shape. guard.spec (item 18): `PREVIEW_URL_EXAMPLE`, `PROD_HOST_REFUSED`, `-team` rows → false, main alias → true, 3 new false rows, 2 guardDeployed staging-refusal cases with the exact text, a prod `-team` refusal. playwright-projects `PREVIEW` moved (smoke's prod host rule reads it at `--list`, so it would break after 9c-fix-b otherwise).
  - **dfab37f** `test:` 9c-fix-b (harness): `guard.ts` and `smoke.spec.ts` only, `PREVIEW_HOST = /^[a-z0-9][a-z0-9-]*-pulsebay-ai\.vercel\.app$/` and the refusal texts.
- Red (on 20aa746): `test:hooks` 936 tests, 908 pass, 28 fail (was 905/905). find-preview 24: the 12 URL cases and 6 creator "times out" cases fail `0 !== 1` after "Deployment 1001 (Preview): success"; `.example.test` lacks the exact "Deployment 1001: its URL is not an https://*-pulsebay-ai.vercel.app address; ignored." line; accepted-with-slash last line `…vercel.app/`; octocat newer success last line `https://evil-pulsebay-ai.vercel.app`; octocat newer failure `1 !== 0`; printing `'::error::forged): pending'` and `'::warning::forged'` lines. repo-config 4: `${{`-in-run lists exactly `regression.yml: step "Summary"` and `regression.yml: step "Summary (smoke only)"`; item 20 (the 00b AC-7 summary test) per run kind; N1 `staging smoke_only: the supabase/setup-cli step runs`, `… Start reference Supabase (background) runs`, `… Wait for reference Supabase runs`, `… Parity manifests runs`, and `step "Parity manifests" has STAGING_PARITY_DB_URL / DEV_PARITY_DB_URL in its env`; host rule 0 times + `endsWith` in all three files. Guards (`E2E_TARGET=local`): 479 passed, 11 failed (4 staging rows `Expected: false / Received: true`; 2 guardDeployed refusals received "GET …/build-target.json returned 599", from the intercepted fetch; 5 prod refusals expecting the new `PROD_HOST_REFUSED`). Main alias accepted (find-preview and guard) and `x-pulsebay-ai.vercel.app.example.test` refused (guard) are green today, as positive and regression controls.
- After dfab37f: guards 490/490; `test:smoke` 9 passed, 1 skipped (dummy `VITE_*` build); lint 0; typecheck 0; `test:hooks` still 28 red, the host-rule case now only `scripts/find-preview.mjs`. A scratch worktree with the intended 9c-fix-d (creator filter, raw rule, origin, JSON-quoted environment, state list, ignored text; the four `if`s and the two Summary `env` blocks) gave `test:hooks` 936/936, including every FR-1 control on the real file; removed afterwards, nothing of it committed.
- State: done
- Assumptions / open issues:
  - [Certain] Every changed existing assertion is one of FR-10 items 17–20 and equally strict or stricter: item 17 `PREVIEW_URL` + fixture `creator`; item 18 `PREVIEW_URL_EXAMPLE`, `PROD_HOST_REFUSED`, the `pulsebay-cc-git-feat-00c-team` row true → false, `PREVIEW` in `playwright-projects.test.mjs`, and the rehearsal positive control's title (`*.vercel.app` → `*-pulsebay-ai.vercel.app`, same assertions); item 20 the `--base-url` check (kept, plus the raw and env checks). Nothing needs Sankar.
  - [Certain] N1 is a separate check (`referenceSkip`), not edited into `stepMatrixProblems`, so the existing FR-1.3 matrix test stays green and keeps its real-file controls.
  - [Likely] The builder's "ignored" line is exactly `Deployment <id>: its URL is not an https://*-pulsebay-ai.vercel.app address; ignored.` and the status line `Deployment <id> (<JSON.stringify(environment)>): <state>`; the tests pin both (exact strings), from today's wording with the spec's changes.
  - [Likely] `--out` keeps today's format, the origin plus a newline (pinned).
  - [Uncertain] none.
- Next: verifier — 9c-fix-c separate red check on 20aa746 (each new case fails for the reason above; the `${{`-in-run case names exactly the two Summary steps); then builder 9c-fix-d.

#### verifier · 00c 9c-fix-c separate red check · 2026-12-23 (logged by the orchestrator; the verifier is read-only)
- On 20aa746 (scratch worktree, removed): `test:hooks` 936 / 908 pass / 28 fail (24 find-preview, 4 repo-config), each an assertion failure with the commit body's reason; the `${{`-in-run case names exactly "Summary" and "Summary (smoke only)" in `regression.yml`; guards (local) 479 passed / 11 failed as stated. `guard.spec.ts`'s fetch intercept answers non-local URLs in-process (599), so no real request.
- Non-vacuous: a minimal intended fix turned all reds green (936/936) with every negative control still biting; removing each fix piece in turn re-reds find-preview cases (status creator filter 7, deployment creator 1, raw URL emitted 1, state list 1, raw environment 2).
- Changed existing assertions map only to FR-10 items 17, 18, 20 (and `regression-fr1.yml` per FR-1.3 steps 3, 14, 17); each equally strict or stricter.
- dfab37f: guards 490/490; `test:smoke` 9 passed, 1 skipped; lint 0; typecheck 0; touches only `guard.ts` and `smoke.spec.ts`. No commit touches `scripts/`, `.github/`, `web/src/`, `supabase/` or `package.json`; "Must not change" prints nothing.
- State: **PASS**. Next: builder 9c-fix-d (`scripts/find-preview.mjs`, `regression.yml` only); then verifier 9c-fix-e.

#### builder · step 9c-fix-d · 2026-12-23
- Read: CLAUDE.md, REVIEW.md, architecture.md; plan step 9c-fix, "architect · 00c 9c-fix decisions", "tester · step 9c-fix-a and 9c-fix-b", "verifier · 00c 9c-fix-c"; the red tests in 20aa746 (`tests/tools/find-preview.test.mjs`, `tests/hooks/repo-config.test.mjs`, `tests/hooks/fixtures/regression-fr1.yml`; read-only); `scripts/find-preview.mjs`, `.github/workflows/regression.yml`.
- Produced: the `build:` commit for 9c-fix-d (this entry rides in it), touching only `scripts/find-preview.mjs`, `.github/workflows/regression.yml` and this log.
  - find-preview: deployments and statuses count only when `creator.login === "vercel[bot]"`, filtered before choosing the newest status; the raw `environment_url` must match `^https://[a-z0-9][a-z0-9-]*-pulsebay-ai\.vercel\.app/?$` (the rule appears once in code), and `new URL(raw).origin` goes to stdout, `--out` (origin + newline) and `url=` in `$GITHUB_OUTPUT`; status lines print `Deployment <id> (<JSON.stringify(environment)>): <state>` with any state outside GitHub's list printed `unknown` (no status at all still prints `none`, as before); the ignored line names `https://*-pulsebay-ai.vercel.app`; header comment updated.
  - regression.yml: both Summary steps take `SUMMARY_BASE_URL` from step `env` (`steps.preview.outputs.url || 'http://127.0.0.1:4173'`; smoke only `steps.preview.outputs.url`) and run `--base-url "$SUMMARY_BASE_URL"`, so no `run:` holds `${{`; setup-cli, "Start reference Supabase (background)", "Wait for reference Supabase" and "Parity manifests" have `if: ${{ !(env.TARGET == 'staging' && inputs.smoke_only) }}` (none had an `if:` before); the header's `smoke_only` line says it skips the reference stack, parity, the builds and the full suite.
- Checks: lint 0 (exit 0); typecheck 0; `npm test` 739/739 (23 files); `test:hooks` 936/936; build exit 0. `test:db` and `test:e2e:local` not run (no SQL or app change; left to 9c-fix-e).
- State: done · fix attempts used: 0
- Assumptions / open issues:
  - [Certain] No test path touched; only the two named files plus this log are staged.
  - [Likely] `JSON.stringify` leaves U+2028/U+2029 unescaped; the runner splits workflow commands on `\n`, so an environment name cannot start a `::` line. Noted for the reviewer, no change (the step names `JSON.stringify`).
  - [Likely] On staging `smoke_only` the evidence upload's parity glob matches nothing and only warns (architect's note); R1b shows it.
  - [Uncertain] none.
- Next: verifier — 9c-fix-e full step check (local loop incl. `test:db` and `test:e2e:local`), then orchestrator 9d.

#### verifier · 00c 9c-fix-e · 2026-12-23 (logged by the orchestrator; the verifier is read-only)
- HEAD 80ed601: lint 0; typecheck 0; `npm test` 739/739; `test:hooks` 936/936; `test:db` 897 (MIN_CHECKS 897), parity manifest 1,303 lines identical twice, "every migration ran a second time without error" (container stopped); build 0; `test:e2e:local` 587 passed, 1 skipped, run scope ok, protected rows unchanged, `supabase/.temp` checksums unchanged (worktree and main checkout), stack stopped, default build restored. "Must not change" (and `ci:`) print nothing.
- Scope: 80ed601 only `find-preview.mjs`, `regression.yml`, plan.md; dfab37f only `guard.ts`, `smoke.spec.ts`; 20aa746 only the planned test paths; 1ec0425, 7a34b17 plan.md only.
- Re-read against I1/N1/N2: no `${{` in any `run:` (all workflows parsed); the raw-string rule runs before any output (probes with embedded/trailing newline, upper case, path, `-team` host all refused); only `vercel[bot]` creators trusted for deployments and statuses; the origin emitted everywhere; the four steps skipped on staging smoke_only and no parity secret read there; header comment accurate.
- U+2028/U+2029 in `JSON.stringify` output: not exploitable (runner splits only on `\n`/`\r`; each line starts with fixed `Deployment <id> (`); optional reviewer note.
- State: **PASS**. Next: orchestrator 9d — I2, CP4, S2b, then R1b after Sankar's OK.

#### orchestrator · 00c 9d CP4 and S2b attempt 1 · 2026-12-23
- PR #19 title and body updated (I2): title "00c: staging and release path", body with the 9b Proof-of-done table and the Stage 5 fixes.
- CP4: CI run 51387664682 on 3222aaa (code = 80ed601 + docs) **success**: unit 739, hooks 936, db 897, guards 490, e2e 84, smoke 9 + 1 skipped. Summary: `evidence/CP4-51387664682-attempt-1-summary.md`.
- S2b: regression run 51387648925 (`target=staging`) on 3222aaa, Preview `pulsebay-56oaqqjm8-pulsebay-ai.vercel.app` (accepted by the new rule). **Red**, attempt 1, kept as evidence (`evidence/staging-51387648925-attempt-1-summary.md`), not re-run. Guards 490/490, smoke 10/10, csp 16/16, speed 1,829 / 1,573 ms. Failures, all from one cause: staging lacks `20261211000010_proposals.sql` (05a), which the branch carries since the 8f merge of `main` — parity rows 1–3 (9 of 10 migrations; 236 and 13 differences, all proposals objects and grants) and two proposals e2e (`proposals answers 200 to the staff token (scope watermark)`, the relation missing on staging).
- Cause: my sequencing slip. The verifier flagged at 8e and 9b that staging needs the 05a migration before S3; it applies to S2b too once `main` was merged at 8f. No code change.
- Fix: Sankar pushes `20261211000010` to staging from `../pulsebay-cc-staging` (owner step, spec "later releases update staging from the same folder"), then S2b attempt 2 as a new dispatch, then R1b.

#### orchestrator · 00c session end · 2026-12-23
- Sankar pushed `20261211000010` to staging from `../pulsebay-cc-staging` and approved the R1b rehearsal for the night. S2b attempt 2 dispatched: run 51391692361 on ad93667, still running at session end (Sankar shut the workstation down), so R1b was not run.
- Resume: read run 51391692361; if green, copy its summary, verifier S2b check (Preview origin = summary Base URL, `SUMMARY_BASE_URL` in the Summary env); R1b `smoke_only` needs Sankar's OK again (the overnight window has lapsed); then 9d evidence and Sankar's merge.

#### session · 00c 9d S2b attempt 2 checked · 2026-12-24
- From here the feature is run without the role agents (Sankar, 2026-12-24); the project coordinator approves technical gates. Merges, production and any change to an existing test stay with Sankar.
- **S2b green.** Run 51391692361 (`target=staging`, a new dispatch, attempt 1) on ad93667, whose code is 80ed601's (`git diff 80ed601..ad93667` is this folder only). 616 passed, 0 failed, skipped or flaky: guards 490, fixtures 1, auth 3, e2e 84, smoke 10, speed-data 1, hosted 11, csp 16. Parity 10 of 10 migrations, 0 differences in 902 object lines and 120 grant lines. Speed medians 1,595 / 1,399 ms. "Hosted-row gate: 11 of 11 rows passed".
- 9c-fix proved live: "Find the Preview" ends with the origin `https://pulsebay-gr9ydyjyf-pulsebay-ai.vercel.app`, the same as the Summary step's `SUMMARY_BASE_URL` and the summary's Base URL.
- Summary: `evidence/staging-51391692361-attempt-1-summary.md`. The artifact host is blocked from this workspace, so it was taken from the job log's printed summary, not the artifact. The same extraction on run 51387648925's log is byte-identical to that run's committed artifact copy.
- PR CI on the branch head ac3a263 is also a full green run (51392362083, 9:41).
- Ticked 1a, 1c, 7c, 8b, 9c and 9c-fix: each has its PASS entry above, only the box was missed.
- `main` has not moved since 8f, and its migrations are the branch's.
- Left in 9d: R1b (`-f target=staging -f smoke_only=true`), which waits for Sankar's OK, then its summary, and Sankar's merge.

#### session · 00c 9d R1b green · 2026-12-24
- Sankar OK'd the window on a decision card in the project thread. **R1b green.** Run 51535208171 (`target=staging`, `smoke_only=true`), attempt 1, on 3d8b57d (code = 80ed601's), Preview `pulsebay-az7ind9oa-pulsebay-ai.vercel.app`.
- 9 passed, 1 skipped (`/portal`, not served on prod). "Row counts: 0 rows created or removed (10 tables)". The enforced security headers test passed.
- setup-cli, the reference start and wait, and "Parity manifests" show as skipped; no step's env shows a `*_PARITY_DB_URL`; the smoke step's env holds no secret.
- Summary: `evidence/staging-51535208171-attempt-1-summary.md`, taken from the job log as for S2b.
- Merge authority (Sankar, 2026-12-24, project chat): "Any technical , ci, regression, architect decisions, dont come to me, whatever you recommend please go ahead, i approve it. Only come to me for any functional decision making." The coordinator reads this as covering merges to `main` once the full checks are green and the review is clean. Production and real data still go to Sankar.
- Next: a full green PR run on this commit, then merge PR 19 and step 10.

#### session · 00c merged; 10a and 10b · 2026-12-24
- CI run 51535996191 on 03d63d1 was fully green. PR 19 merged as 4d8f745 on Sankar's "Ok to merge" (the action list thread, 2026-12-24). `main`'s own CI on 4d8f745 is green (51550481067).
- **10a (V1):** `main` built as a Preview, `vercel-production` is unmoved and its only build was cancelled. `evidence/no-production-2026-12-24.md`, which also says what could not be read.
- **10b (S3): green.** Run 51550503922, `target=staging` on `main` 4d8f745, attempt 1: 616 passed, 0 failed, skipped or flaky; hosted rows 11 of 11; parity 10 of 10 migrations with 0 differences; speed medians 2,101 / 1,520 ms. Summary: `evidence/staging-51550503922-attempt-1-summary.md`, taken from the job log. AC-1 is met on the `main` SHA.
- **10d (PR 25):** CLAUDE.md drops the role agents (Sankar, 2026-12-24; shown at the top of the PR body) and names the local e2e command; roadmap, architecture dates and README paths.
- **Follow-up (PR 30, merged as 3076b57):** the Update staging workflow, started only by Sankar, and gate rule R13. Sankar added both secrets and ran it on 2026-12-24 (run 51631231927 on `main` 912f85e): migration `20261224000011` applied and `admin` deployed. The staging regression after it passed (run 51637383826 on f2a5798).
- **10c (2026-12-25): green.** First scheduled dev nightly after the merge: run 51694285822 on `main` f2a5798, attempt 1. 612 passed, 0 failed or flaky, 1 skipped (`/portal`); hosted rows 11 of 11; parity 11 of 11 migrations with 0 differences; leads list 2,181 ms, Home 2,204 ms; artifact `regression-evidence-dev` present; the cron lines' last author is Sankar's account. Summary, taken from the job log: `evidence/dev-nightly-51694285822-attempt-1-summary.md`.
- 00c is complete once PR 25 merges, under the merging rule of PR 27 (merged as af82c8b).
