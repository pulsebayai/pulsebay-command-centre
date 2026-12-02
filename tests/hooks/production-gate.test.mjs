// Production gate hook tests (spec FR-12, AC-9). node:test + node:assert only.
//
// The hook is run the way Claude Code runs it: JSON on stdin
// ({tool_name, tool_input: {command}, cwd}) with CLAUDE_PROJECT_DIR set.
// Each temporary project dir has `.claude` linked to this repo's `.claude`,
// so "$CLAUDE_PROJECT_DIR"/.claude/hooks/production-gate.sh (the settings.json
// command) is the hook under test, and the linked Supabase ref is read from
// "$CLAUDE_PROJECT_DIR"/supabase/.temp/project-ref.
//
// Expected: exit 2 with the plain-English block message on stderr, or exit 0.
// A spawn error or a missing exit status is always a failure, never an allow.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const HOOK_REL = join('.claude', 'hooks', 'production-gate.sh');

const DEV_REF = 'jaqwsprupfztbsondmpc';
const OTHER_REF = 'abcdefghijklmnopqrst';

const BLOCK_PREFIX = 'Blocked by the production gate: ';
const BLOCK_SUFFIX =
  "This needs Sankar's explicit OK at that moment. Ask him; he runs it himself in Terminal.";

// Git and the hook run with no user/system git config and none of the caller's GIT_* vars.
const BASE_ENV = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && k !== 'CLAUDE_PROJECT_DIR'),
);
const GIT_ENV = {
  ...BASE_ENV,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Gate Test',
  GIT_AUTHOR_EMAIL: 'gate@example.test',
  GIT_COMMITTER_NAME: 'Gate Test',
  GIT_COMMITTER_EMAIL: 'gate@example.test',
};

let tmp;
const dirs = {};

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    throw new Error(`setup: git ${args.join(' ')} failed in ${cwd}: ${r.error?.message ?? r.stderr}`);
  }
  return r.stdout.trim();
}

function makeProject(name, linkedRef) {
  const dir = join(tmp, name);
  mkdirSync(dir);
  symlinkSync(join(REPO, '.claude'), join(dir, '.claude'));
  if (linkedRef) {
    mkdirSync(join(dir, 'supabase', '.temp'), { recursive: true });
    writeFileSync(join(dir, 'supabase', '.temp', 'project-ref'), linkedRef);
  }
  return dir;
}

before(() => {
  tmp = mkdtempSync(join(tmpdir(), 'production-gate-'));

  // Supabase link states.
  dirs.projDev = makeProject('proj-dev', DEV_REF);
  dirs.projOther = makeProject('proj-other', OTHER_REF);
  dirs.projUnlinked = makeProject('proj-unlinked', null);

  // Git repos for R3 and the git allow cases, sharing one bare remote.
  const remote = join(tmp, 'remote.git');
  git(tmp, 'init', '--bare', '-b', 'main', remote);

  dirs.onMain = join(tmp, 'repo-on-main');
  git(tmp, 'init', '-b', 'main', dirs.onMain);
  git(dirs.onMain, 'commit', '--allow-empty', '-m', 'init');
  git(dirs.onMain, 'remote', 'add', 'origin', remote);
  git(dirs.onMain, 'push', '-u', 'origin', 'main');

  dirs.featTrackingMain = join(tmp, 'repo-feat-tracking-main');
  git(tmp, 'clone', remote, dirs.featTrackingMain);
  git(dirs.featTrackingMain, 'checkout', '-b', 'feat/x', '--track', 'origin/main');

  dirs.featTrackingOwn = join(tmp, 'repo-feat-tracking-own');
  git(tmp, 'clone', remote, dirs.featTrackingOwn);
  git(dirs.featTrackingOwn, 'checkout', '-b', 'feat/x');
  git(dirs.featTrackingOwn, 'push', '-u', 'origin', 'feat/x');

  dirs.featNoUpstream = join(tmp, 'repo-feat-no-upstream');
  git(tmp, 'clone', remote, dirs.featNoUpstream);
  git(dirs.featNoUpstream, 'checkout', '-b', 'feat/00-sdlc-foundations');

  // Sanity-check the fixtures themselves, so a broken setup can't look like a hook result.
  assert.equal(git(dirs.onMain, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  assert.equal(git(dirs.featTrackingMain, 'rev-parse', '--abbrev-ref', '@{u}'), 'origin/main');
  assert.equal(git(dirs.featTrackingOwn, 'rev-parse', '--abbrev-ref', '@{u}'), 'origin/feat/x');
  assert.equal(git(dirs.featNoUpstream, 'rev-parse', '--abbrev-ref', 'HEAD'), 'feat/00-sdlc-foundations');

  // PATH for R10 "no node": only a `dirname` link, so the script gets as far as `node`.
  dirs.noNodeBin = join(tmp, 'bin-without-node');
  mkdirSync(dirs.noNodeBin);
  const which = spawnSync('/bin/sh', ['-c', 'command -v dirname'], { encoding: 'utf8' });
  assert.equal(which.status, 0, 'setup: dirname not found');
  symlinkSync(which.stdout.trim(), join(dirs.noNodeBin, 'dirname'));
  const nodeCheck = spawnSync('/bin/sh', ['-c', 'command -v node'], {
    env: { PATH: dirs.noNodeBin },
    encoding: 'utf8',
  });
  assert.notEqual(nodeCheck.status, 0, 'setup: node is still reachable on the no-node PATH');
});

after(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

/**
 * Runs the hook. Fails the test on a spawn error or a missing exit status,
 * so a hook that never ran can't pass as exit 0 (or 2).
 */
function runHook({ project, cwd, command, toolName = 'Bash', toolInput, rawStdin, noNode = false }) {
  const projectDir = dirs[project];
  const hook = join(projectDir, HOOK_REL);
  const input =
    rawStdin ??
    JSON.stringify({
      tool_name: toolName,
      tool_input: toolInput ?? { command },
      cwd: dirs[cwd] ?? projectDir,
    });
  const opts = {
    input,
    encoding: 'utf8',
    timeout: 15000,
    cwd: dirs[cwd] ?? projectDir,
    env: noNode
      ? { PATH: dirs.noNodeBin, CLAUDE_PROJECT_DIR: projectDir }
      : { ...GIT_ENV, CLAUDE_PROJECT_DIR: projectDir },
  };
  const r = noNode ? spawnSync('/bin/bash', [hook], opts) : spawnSync(hook, [], opts);
  if (r.error) {
    assert.fail(`the hook did not run (${r.error.code ?? r.error.message}): ${hook}`);
  }
  if (r.status === null) {
    assert.fail(`the hook ended without an exit status (signal ${r.signal}): ${hook}`);
  }
  return { status: r.status, stderr: r.stderr ?? '' };
}

function expectBlock(c, { standardMessage = true } = {}) {
  const { status, stderr } = runHook(c);
  assert.equal(status, 2, `expected exit 2 (blocked), got ${status}. stderr: ${stderr}`);
  if (standardMessage) {
    assert.ok(stderr.includes(BLOCK_PREFIX), `stderr lacks "${BLOCK_PREFIX}": ${stderr}`);
    assert.ok(stderr.includes(BLOCK_SUFFIX), `stderr lacks "${BLOCK_SUFFIX}": ${stderr}`);
  } else {
    assert.ok(stderr.trim().length > 0, 'expected a reason on stderr');
  }
}

function expectAllow(c) {
  const { status, stderr } = runHook(c);
  assert.equal(status, 0, `expected exit 0 (allowed), got ${status}. stderr: ${stderr}`);
}

// Git cases default to a feature branch that tracks its own upstream, so a
// block can only come from the command itself, not from R3.
const FEAT = { project: 'projDev', cwd: 'featTrackingOwn' };

const BLOCK_CASES = {
  'R1 refspec to main': [
    { ...FEAT, command: 'git push origin main' },
    { ...FEAT, command: 'git push origin HEAD:main' },
    { ...FEAT, command: 'git push --force origin main' },
    { ...FEAT, command: 'git push -f origin +main' },
    { ...FEAT, command: 'git push origin feat/x:main' },
    { ...FEAT, command: 'git push origin refs/heads/main' },
    { ...FEAT, command: 'cd web && git push origin main' },
    // FR-12: "Rules are matched anywhere in the command, across &&, ;, | and newlines."
    { ...FEAT, command: 'npm test; git push origin main' },
    { ...FEAT, command: 'true | git push origin main' },
    { ...FEAT, command: 'git status\ngit push origin main' },
  ],
  'R2 push all': [
    { ...FEAT, command: 'git push --all origin' },
    { ...FEAT, command: 'git push --mirror origin' },
  ],
  'R3 implicit main': [
    { project: 'projDev', cwd: 'onMain', command: 'git push', label: 'bare git push on main' },
    { project: 'projDev', cwd: 'onMain', command: 'git push origin HEAD', label: 'git push origin HEAD on main' },
    { project: 'projDev', cwd: 'onMain', command: 'git push origin', label: 'git push origin on main' },
    {
      project: 'projDev',
      cwd: 'featTrackingMain',
      command: 'git push',
      label: 'bare git push on feat/x tracking origin/main',
    },
  ],
  'R4 merge': [
    { ...FEAT, command: 'gh pr merge 5 --squash' },
    { ...FEAT, command: 'gh api -X PUT repos/o/r/pulls/5/merge' },
    { ...FEAT, command: 'gh api repos/o/r/merges -f base=main' },
  ],
  'R5 Vercel prod': [
    { project: 'projDev', command: 'vercel --prod' },
    { project: 'projDev', command: 'npx vercel deploy --prod' },
    { project: 'projDev', command: 'vercel deploy --production' },
    { project: 'projDev', command: 'vercel promote https://pulsebay-cc-abc123.vercel.app' },
    { project: 'projDev', command: 'vercel rollback' },
    { project: 'projDev', command: 'vercel alias set https://pulsebay-cc-abc123.vercel.app cc.pulsebay.in' },
  ],
  'R6 Supabase remote': [
    { project: 'projOther', command: 'supabase db push --remote', label: 'db push --remote linked to other' },
    { project: 'projUnlinked', command: 'supabase db push --remote', label: 'db push --remote not linked' },
    {
      project: 'projDev',
      command: `supabase db push --remote --db-url postgresql://postgres@db.${OTHER_REF}.supabase.co:5432/postgres`,
      label: 'db push --remote with --db-url (linked to dev)',
    },
    {
      project: 'projOther',
      command: 'supabase migration repair --status applied 20261201000006',
      label: 'migration repair linked to other',
    },
    { project: 'projOther', command: 'supabase functions deploy admin', label: 'functions deploy linked to other' },
    {
      project: 'projDev',
      command: `supabase functions deploy admin --project-ref ${OTHER_REF}`,
      label: 'functions deploy --project-ref other while linked to dev',
    },
    { project: 'projOther', command: 'supabase secrets set X=1', label: 'secrets set linked to other' },
  ],
  'R7 remote reset': [
    { project: 'projOther', command: 'supabase db reset --linked', label: 'db reset --linked linked to other' },
  ],
  'R8 config push': [
    { project: 'projDev', command: 'supabase config push', label: 'config push linked to dev' },
  ],
  'R9 hosted psql': [
    { project: 'projDev', command: `psql "postgresql://postgres@db.${OTHER_REF}.supabase.co:5432/postgres"` },
    { project: 'projDev', command: `psql -h aws-0-ap-south-1.pooler.supabase.com -U postgres.${OTHER_REF}` },
  ],
};

const ALLOW_CASES = [
  { project: 'projDev', cwd: 'featNoUpstream', command: 'git push -u origin feat/00-sdlc-foundations' },
  { ...FEAT, command: 'git push origin feat/main-menu' },
  { ...FEAT, command: 'git push', label: 'bare git push on feat/x tracking origin/feat/x' },
  { project: 'projDev', command: 'supabase db push --remote', label: 'db push --remote linked to dev' },
  { project: 'projDev', command: 'supabase db reset --linked', label: 'db reset --linked linked to dev' },
  { project: 'projDev', command: 'supabase functions deploy admin', label: 'functions deploy admin linked to dev' },
  { project: 'projOther', command: 'supabase db reset', label: 'local supabase db reset (linked to other)' },
  {
    project: 'projDev',
    command: `psql "postgresql://postgres@db.${DEV_REF}.supabase.co:5432/postgres"`,
    label: 'psql to the dev host',
  },
  { project: 'projDev', cwd: 'onMain', command: 'git status', label: 'git status (on main)' },
  { project: 'projDev', command: 'npm test' },
  { project: 'projDev', command: 'ls' },
  {
    project: 'projDev',
    toolName: 'Write',
    toolInput: { file_path: '/tmp/notes.txt', content: 'git push origin main' },
    label: 'a non-Bash tool (Write)',
  },
];

const caseName = (c) => c.label ?? JSON.stringify(c.command);

describe('production gate: block cases (exit 2)', () => {
  for (const [rule, cases] of Object.entries(BLOCK_CASES)) {
    describe(rule, () => {
      for (const c of cases) {
        test(caseName(c), () => expectBlock(c));
      }
    });
  }

  describe('R10 input', () => {
    test('unparsable stdin ("not json")', () => {
      expectBlock({ project: 'projDev', rawStdin: 'not json' });
    });
    test('node missing from PATH', () => {
      expectBlock({ project: 'projDev', command: 'git status', noNode: true }, { standardMessage: false });
    });
  });
});

describe('production gate: allow cases (exit 0)', () => {
  for (const c of ALLOW_CASES) {
    test(caseName(c), () => expectAllow(c));
  }
});
