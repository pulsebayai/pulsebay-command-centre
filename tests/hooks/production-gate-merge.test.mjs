// Production gate, rule R4's one allowed merge (Sankar, 2026-12-24: "PR 26 and later ones").
//
// Claude may merge a pull request to main in exactly one form, and only when the gate itself
// reads from GitHub that it is ready: open, not a draft, into main, from this repo, no conflict,
// the named commit is its latest, every check on that commit is green, and no reviewer is
// asking for changes. Anything else, and anything the gate can't read, still blocks.
//
// The hook runs as Claude Code runs it, with a fake `gh` first on PATH that answers from JSON
// files, so no request leaves the machine. Every call the fake gets is logged, to prove that the
// gate only reads.

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const HOOK = join(REPO, '.claude', 'hooks', 'production-gate.sh');
const SLUG = 'pulsebayai/pulsebay-command-centre';
const SHA = '0123456789abcdef0123456789abcdef01234567';
const OTHER_SHA = 'fedcba9876543210fedcba9876543210fedcba98';
const MERGE = `gh api -X PUT repos/${SLUG}/pulls/26/merge -f merge_method=merge -f sha=${SHA}`;

const BLOCK_PREFIX = 'Blocked by the production gate: ';
const BLOCK_SUFFIX = "This needs Sankar's explicit OK at that moment. Ask him; he runs it himself in Terminal.";

let tmp;
let bin;
let log;
let data;

const run = (name, conclusion = 'success', extra = {}) => ({
  name, status: 'completed', conclusion, app: { slug: 'github-actions' }, ...extra,
});

/** GitHub's answers for a pull request that is ready to merge. */
function ready() {
  return {
    pull: {
      number: 26, state: 'open', merged: false, draft: false, mergeable: true,
      base: { ref: 'main', repo: { full_name: SLUG } },
      head: { ref: 'feat/x', sha: SHA, repo: { full_name: SLUG } },
    },
    checks: { total_count: 4, check_runs: [run('changes'), run('web'), run('e2e'), run('all-green')] },
    status: { state: 'success', total_count: 1 },
    reviews: [],
  };
}

const FAKE_GH = `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(args) + '\\n');
const d = JSON.parse(readFileSync(process.env.FAKE_GH_DATA, 'utf8'));
const path = String(args[1]).split('?')[0];
const key = /\\/pulls\\/26$/.test(path) ? 'pull'
  : /\\/commits\\/[0-9a-f]{40}\\/check-runs$/.test(path) ? 'checks'
  : /\\/commits\\/[0-9a-f]{40}\\/status$/.test(path) ? 'status'
  : /\\/pulls\\/26\\/reviews$/.test(path) ? 'reviews' : null;
if (args[0] !== 'api' || !key || d[key] === undefined) { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }
process.stdout.write(typeof d[key] === 'string' ? d[key] : JSON.stringify(d[key]));
`;

before(() => {
  tmp = mkdtempSync(join(tmpdir(), 'production-gate-merge-'));
  bin = join(tmp, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), FAKE_GH);
  chmodSync(join(bin, 'gh'), 0o755);
  log = join(tmp, 'gh.log');
  data = join(tmp, 'gh.json');
});
after(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); });
beforeEach(() => { rmSync(log, { force: true }); });

function runHook(command, answers = ready()) {
  writeFileSync(data, JSON.stringify(answers));
  const r = spawnSync(HOOK, [], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: tmp }),
    encoding: 'utf8',
    timeout: 20000,
    cwd: tmp,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CLAUDE_PROJECT_DIR: tmp, FAKE_GH_LOG: log, FAKE_GH_DATA: data },
  });
  if (r.error || r.status === null) assert.fail(`the hook did not run: ${r.error?.message ?? r.signal}`);
  return r;
}

const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);

function expectBlock(command, answers, reason) {
  const r = runHook(command, answers);
  assert.equal(r.status, 2, `expected exit 2 (blocked), got ${r.status}. stderr: ${r.stderr}`);
  assert.ok(r.stderr.includes(BLOCK_PREFIX) && r.stderr.includes(BLOCK_SUFFIX), r.stderr);
  if (reason) assert.match(r.stderr, reason);
}

describe('R4 allowed merge: the one form, on a pull request that is ready (exit 0)', () => {
  test('every check green', () => {
    const r = runHook(MERGE);
    assert.equal(r.status, 0, r.stderr);
  });
  test('the gate only reads: each gh call is `gh api <path>` with no method, field or input', () => {
    runHook(MERGE);
    const seen = calls();
    assert.equal(seen.length, 4, 'pull request, check runs, commit status, reviews');
    for (const c of seen) {
      assert.equal(c.length, 2, c.join(' '));
      assert.equal(c[0], 'api');
      assert.ok(c[1].startsWith(`repos/${SLUG}/`), c[1]);
    }
  });
  test('a docs-only pull request: suites skipped, all-green green', () => {
    const a = ready();
    a.checks.check_runs = [run('changes'), run('web', 'skipped'), run('e2e', 'skipped'), run('all-green')];
    assert.equal(runHook(MERGE, a).status, 0);
  });
  test('no commit status at all', () => {
    const a = ready();
    a.status = { state: 'pending', total_count: 0 };
    assert.equal(runHook(MERGE, a).status, 0);
  });
  test('a reviewer who asked for changes and then approved', () => {
    const a = ready();
    a.reviews = [
      { user: { login: 'r' }, state: 'CHANGES_REQUESTED' }, { user: { login: 'r' }, state: 'APPROVED' },
      { user: { login: 'r' }, state: 'COMMENTED' },
    ];
    assert.equal(runHook(MERGE, a).status, 0);
  });
});

describe('R4 allowed merge: a pull request that is not ready blocks (exit 2)', () => {
  const cases = [
    ['a draft', (a) => { a.pull.draft = true; }, /draft/],
    ['closed', (a) => { a.pull.state = 'closed'; }, /not open/],
    ['into another branch', (a) => { a.pull.base.ref = 'vercel-production'; }, /not into main/],
    ['from a fork', (a) => { a.pull.head.repo.full_name = 'someone/pulsebay-command-centre'; }, /another repository/],
    ['from a deleted fork', (a) => { a.pull.head.repo = null; }, /another repository/],
    ['a newer commit than the one named', (a) => { a.pull.head.sha = OTHER_SHA; }, /latest commit/],
    ['a conflict', (a) => { a.pull.mergeable = false; }, /conflict/],
    ['mergeability not worked out yet', (a) => { a.pull.mergeable = null; }, /conflict/],
    ['a failed check', (a) => { a.checks.check_runs[2] = run('e2e', 'failure'); }, /"e2e"/],
    ['a cancelled check', (a) => { a.checks.check_runs[1] = run('web', 'cancelled'); }, /"web"/],
    ['a check still running', (a) => { a.checks.check_runs[2] = { ...run('e2e', null), status: 'in_progress' }; }, /"e2e"/],
    ['no checks at all', (a) => { a.checks = { total_count: 0, check_runs: [] }; }, /all-green/],
    ['no all-green check', (a) => { a.checks.check_runs.pop(); a.checks.total_count = 3; }, /all-green/],
    ['all-green skipped', (a) => { a.checks.check_runs[3] = run('all-green', 'skipped'); }, /all-green/],
    ['all-green from another app', (a) => { a.checks.check_runs[3] = run('all-green', 'success', { app: { slug: 'someone-else' } }); }, /all-green/],
    ['more checks than one page holds', (a) => { a.checks.total_count = 101; }, /can't read/],
    ['a failed commit status', (a) => { a.status = { state: 'failure', total_count: 1 }; }, /commit status/],
    ['a pending commit status', (a) => { a.status = { state: 'pending', total_count: 1 }; }, /commit status/],
    ['a reviewer asking for changes', (a) => { a.reviews = [{ user: { login: 'r' }, state: 'APPROVED' }, { user: { login: 'r' }, state: 'CHANGES_REQUESTED' }]; }, /asking for changes/],
  ];
  for (const [name, change, reason] of cases) {
    test(name, () => {
      const a = ready();
      change(a);
      expectBlock(MERGE, a, reason);
    });
  }
  for (const key of ['pull', 'checks', 'status', 'reviews']) {
    test(`GitHub doesn't answer for ${key}`, () => {
      const a = ready();
      delete a[key];
      expectBlock(MERGE, a, /can't read/);
    });
    test(`GitHub's answer for ${key} isn't JSON`, () => expectBlock(MERGE, { ...ready(), [key]: '<html>' }, /can't read/));
  }
});

describe('R4: every other merge still blocks, even when the pull request is ready (exit 2)', () => {
  const others = [
    'gh pr merge 26 --merge',
    `gh pr merge 26 --merge --match-head-commit ${SHA}`,
    `gh api -X PUT repos/${SLUG}/pulls/26/merge`,
    `gh api -X PUT repos/${SLUG}/pulls/26/merge -f merge_method=merge`,
    `gh api -X PUT repos/${SLUG}/pulls/26/merge -f merge_method=squash -f sha=${SHA}`,
    `gh api -X PUT repos/${SLUG}/pulls/26/merge -f merge_method=merge -f sha=${SHA.slice(0, 7)}`,
    `gh api -X PUT repos/${SLUG}/pulls/26/merge -f merge_method=merge -f sha=$SHA`,
    `gh api -X PUT repos/someone/else/pulls/26/merge -f merge_method=merge -f sha=${SHA}`,
    `gh api -X PUT repos/${SLUG}/pulls/26/ccr/auto_merge -f merge_method=merge`,
    `gh api -X POST repos/${SLUG}/merges -f base=main -f head=feat/x`,
    `${MERGE} -f commit_title=x`,
    `${MERGE} && git push origin main`,
    `${MERGE}; vercel promote https://pulsebay-abc.vercel.app`,
    `${MERGE}\ngit push origin main`,
    `${MERGE} | cat`,
    `cd web && ${MERGE}`,
    `GH_HOST=example.test ${MERGE}`,
    `bash -c '${MERGE}'`,
  ];
  for (const c of others) test(c, () => expectBlock(c));
});

describe('the other gates are untouched by the merge rule (exit 2)', () => {
  const others = [
    'git push origin main',
    'git push origin HEAD:vercel-production',
    'vercel --prod',
    'vercel promote https://pulsebay-abc.vercel.app',
    'gh workflow run regression.yml -f target=prod',
    'supabase config push',
    `gh api -X PATCH repos/${SLUG}/git/refs/heads/main -f sha=${SHA}`,
  ];
  for (const c of others) test(c, () => expectBlock(c));
});
