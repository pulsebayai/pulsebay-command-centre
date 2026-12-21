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
// A spawn error or a missing exit status is always a failure, never an allow. The one
// tolerated error is EPIPE on the stdin write when the hook exited early with a status.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, existsSync } from 'node:fs';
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

  // ---- Stage 5 (2026-12-05) fixtures ----
  // Walk-up: web/ subfolders inside the linked projects (no supabase/ of their own).
  dirs.projDevWeb = join(dirs.projDev, 'web');
  mkdirSync(dirs.projDevWeb);
  dirs.projOtherWeb = join(dirs.projOther, 'web');
  mkdirSync(dirs.projOtherWeb);
  // A directory with no Supabase project anywhere above it (falls back to $CLAUDE_PROJECT_DIR).
  dirs.noSupabase = join(tmp, 'no-supabase-here', 'deeper');
  mkdirSync(dirs.noSupabase, { recursive: true });

  // R3: feat/x tracking origin/feat/x, with repo config that sends a bare push to main.
  dirs.featPushToMain = join(tmp, 'repo-feat-remote-push-main');
  git(tmp, 'clone', remote, dirs.featPushToMain);
  git(dirs.featPushToMain, 'checkout', '-b', 'feat/x', '--track', 'origin/feat/x');
  git(dirs.featPushToMain, 'config', 'remote.origin.push', 'HEAD:main');

  dirs.featMatching = join(tmp, 'repo-feat-push-default-matching');
  git(tmp, 'clone', remote, dirs.featMatching);
  git(dirs.featMatching, 'checkout', '-b', 'feat/x', '--track', 'origin/feat/x');
  git(dirs.featMatching, 'config', 'push.default', 'matching');

  assert.equal(git(dirs.featPushToMain, 'rev-parse', '--abbrev-ref', '@{u}'), 'origin/feat/x');
  assert.equal(git(dirs.featPushToMain, 'config', '--get', 'remote.origin.push'), 'HEAD:main');
  assert.equal(git(dirs.featMatching, 'rev-parse', '--abbrev-ref', '@{u}'), 'origin/feat/x');
  assert.equal(git(dirs.featMatching, 'config', '--get', 'push.default'), 'matching');
  // The plain allow repo must have no remote.origin.push and no push.default (git config --get exits 1).
  for (const key of ['remote.origin.push', 'push.default']) {
    const r = spawnSync('git', ['config', '--get', key], { cwd: dirs.featTrackingOwn, env: GIT_ENV, encoding: 'utf8' });
    assert.equal(r.status, 1, `setup: ${key} is set in repo-feat-tracking-own`);
  }

  // R4: files that gh would read, in the case's cwd.
  dirs.ghFiles = join(tmp, 'gh-files');
  mkdirSync(dirs.ghFiles);
  writeFileSync(
    join(dirs.ghFiles, 'merge.graphql'),
    'mutation { mergePullRequest(input: {pullRequestId: "PR_x", mergeMethod: SQUASH}) { clientMutationId } }\n',
  );
  writeFileSync(join(dirs.ghFiles, 'viewer.graphql'), 'query { viewer { login } }\n');
  writeFileSync(
    join(dirs.ghFiles, 'body.json'),
    JSON.stringify({ message: 'm', content: 'eA==', branch: 'main' }) + '\n',
  );
  assert.ok(!existsSync(join(dirs.ghFiles, 'missing.graphql')), 'setup: missing.graphql must not exist');
});

after(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

/**
 * Runs the hook. Fails the test on a spawn error or a missing exit status,
 * so a hook that never ran can't pass as exit 0 (or 2). An EPIPE on the stdin write
 * is accepted only when the hook still returned an exit status (it exited early).
 */
function runHook({ project, cwd, command: commandOrFn, toolName = 'Bash', toolInput, rawStdin, noNode = false }) {
  // Stage 5: a command may be a function, for cases that name a fixture path made in before().
  const command = typeof commandOrFn === 'function' ? commandOrFn() : commandOrFn;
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
  // EPIPE on the stdin write only means the hook exited before reading its input (the
  // "node missing" wrapper exits 2 straight away; whether the write lands first is a race).
  // That is fine when the hook still ran and returned an exit status: the caller then
  // asserts that status and stderr exactly as before. Any other error, or EPIPE with no
  // exit status, still fails below.
  const earlyExit = r.error?.code === 'EPIPE' && r.status !== null && r.signal === null;
  if (r.error && !earlyExit) {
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

// ---------------------------------------------------------------------------
// Stage 5 (2026-12-05): reviewer findings I1 (pushes and writes to main) and I2
// (Supabase linked ref, link, delete), spec FR-12. Exact example commands from
// the FR-12 table and allow list. CLAUDE_PROJECT_DIR is linked to dev unless a
// case says otherwise.
// ---------------------------------------------------------------------------

const GH = { project: 'projDev', cwd: 'ghFiles' };
const DEV = { project: 'projDev' };

const STAGE5_BLOCK_CASES = {
  'R1 refspec to main (Stage 5)': [
    { ...FEAT, command: 'git push origin HEAD:heads/main' },
    { ...FEAT, command: 'git push origin heads/main' },
    { ...FEAT, command: 'git push origin :main' },
    { ...FEAT, command: "git push origin 'refs/heads/*:refs/heads/*'" },
    { ...FEAT, command: "git push origin 'feat/*'" },
    { ...FEAT, command: 'git push origin :' },
    { ...FEAT, command: 'git push origin +:' },
    { ...FEAT, command: 'git push --repo=origin main' },
  ],
  'R1b push config override (Stage 5)': [
    { ...FEAT, command: 'git -c remote.origin.push=HEAD:main push' },
    { ...FEAT, command: 'git -c push.default=matching push origin' },
    { ...FEAT, command: 'git -c Push.Default=current push' },
    { ...FEAT, command: 'git --config-env=remote.origin.push=X push' },
    { ...FEAT, command: 'git --config-env remote.origin.push=X push origin' },
    { ...FEAT, command: 'git -c branch.feat/x.merge=refs/heads/main push' },
    { ...FEAT, command: "git -c alias.ship='push origin HEAD:main' ship" },
    {
      ...FEAT,
      command: 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.push GIT_CONFIG_VALUE_0=HEAD:main git push',
    },
    { ...FEAT, command: `env GIT_CONFIG_PARAMETERS="'push.default'='matching'" git push origin` },
    { ...FEAT, command: 'git config remote.origin.push HEAD:main' },
    { ...FEAT, command: 'git config --global push.default matching' },
    { ...FEAT, command: "git config alias.ship 'push origin HEAD:main'" },
    { ...FEAT, command: 'git config set remote.origin.push HEAD:main' },
  ],
  'R3 implicit main (Stage 5)': [
    {
      project: 'projDev',
      cwd: 'featPushToMain',
      command: 'git push',
      label: 'bare git push on feat/x tracking origin/feat/x with repo config remote.origin.push=HEAD:main',
    },
    {
      project: 'projDev',
      cwd: 'featPushToMain',
      command: 'git push origin',
      label: 'git push origin on feat/x tracking origin/feat/x with repo config remote.origin.push=HEAD:main',
    },
    {
      project: 'projDev',
      cwd: 'featMatching',
      command: 'git push',
      label: 'bare git push on feat/x tracking origin/feat/x with repo config push.default=matching',
    },
  ],
  'R4 merge and writes to main (Stage 5)': [
    { ...GH, command: 'gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=abc -F force=true' },
    { ...GH, command: 'gh api --method=DELETE repos/o/r/git/refs/heads/main' },
    {
      ...GH,
      command: 'gh api repos/{owner}/{repo}/git/refs/heads/main -f sha=abc',
      label: 'gh api repos/{owner}/{repo}/git/refs/heads/main -f sha=abc (POST implied)',
    },
    { ...GH, command: 'gh api -X PUT repos/o/r/contents/README.md -f message=m -f content=eA== -f branch=main' },
    {
      ...GH,
      command: 'gh api -X PUT repos/o/r/contents/README.md -f message=m -f content=eA==',
      label: 'gh api -X PUT repos/o/r/contents/README.md -f message=m -f content=eA== (no branch)',
    },
    { ...GH, command: "gh api -X DELETE 'repos/o/r/contents/README.md?branch=main' -f message=m -f sha=abc" },
    { ...GH, command: 'gh api -X PUT repos/o/r/contents/a.md --input body.json' },
    { ...GH, command: 'gh api repos/o/r/branches/main/rename -f new_name=trunk' },
    {
      ...GH,
      command: `gh api graphql -f query='mutation { updateRef(input: {refId: "x", oid: "y"}) { clientMutationId } }'`,
    },
    {
      ...GH,
      command: 'gh api graphql -F query=@merge.graphql',
      label: 'gh api graphql -F query=@merge.graphql (file holds a mergePullRequest mutation)',
    },
    {
      ...GH,
      command: 'gh api graphql -F query=@missing.graphql',
      label: 'gh api graphql -F query=@missing.graphql (no such file)',
    },
  ],
  'R5 Vercel prod (Stage 5)': [
    { ...DEV, command: 'vc --prod' },
    { ...DEV, command: 'npx vc deploy --prod' },
    { ...DEV, command: 'vc promote https://pulsebay-cc-abc123.vercel.app' },
  ],
  'R6 Supabase remote (Stage 5)': [
    {
      ...DEV,
      command: () => `cd ${dirs.projOther} && supabase db push --remote`,
      label: 'cd <proj-other> && supabase db push --remote',
    },
    {
      project: 'projDev',
      cwd: 'projOtherWeb',
      command: 'supabase functions deploy admin',
      label: 'supabase functions deploy admin with input cwd <proj-other>/web',
    },
    { ...DEV, command: `supabase db push --remote=${OTHER_REF}` },
    { ...DEV, command: `supabase db push --remote ${OTHER_REF}` },
    { ...DEV, command: `supabase db push --remote=postgresql://postgres@db.${OTHER_REF}.supabase.co:5432/postgres` },
    { ...DEV, command: `SUPABASE_PROJECT_ID=${OTHER_REF} supabase db push --remote` },
    { ...DEV, command: 'env SUPABASE_DB_URL=postgresql://x supabase db push' },
    { project: 'projOther', command: 'supabase functions delete admin', label: 'functions delete admin linked to other' },
    { project: 'projOther', command: 'supabase secrets unset X', label: 'secrets unset X linked to other' },
  ],
  'R7 remote reset (Stage 5)': [
    { project: 'projOther', command: 'supabase migration up --linked', label: 'migration up --linked linked to other' },
    { project: 'projOther', command: 'supabase migration down --remote', label: 'migration down --remote linked to other' },
    {
      ...DEV,
      command: 'supabase migration down --last 2 --db-url postgresql://x',
      label: 'migration down --last 2 --db-url postgresql://x linked to dev',
    },
    { ...DEV, command: `supabase db reset --remote=${OTHER_REF}`, label: 'db reset --remote=<other> linked to dev' },
  ],
  'R8 config push and projects delete (Stage 5)': [
    { ...DEV, command: `supabase projects delete ${OTHER_REF} --yes` },
    { ...DEV, command: `supabase projects delete ${DEV_REF}`, label: 'projects delete <dev> linked to dev' },
  ],
  'R11 link (Stage 5)': [
    { ...DEV, command: `supabase link --project-ref ${OTHER_REF}` },
    { ...DEV, command: `supabase link ${OTHER_REF}` },
    { ...DEV, command: 'supabase link', label: 'supabase link (no ref)' },
    {
      ...DEV,
      command: `supabase link --project-ref ${OTHER_REF} && supabase db push --remote`,
      label: 'supabase link --project-ref <other> && supabase db push --remote (linked to dev)',
    },
  ],
};

const STAGE5_ALLOW_CASES = {
  git: [
    { ...FEAT, command: 'git push origin HEAD:feat/x' },
    { ...FEAT, command: 'git push origin :feat/old', label: 'git push origin :feat/old (deletes a feature branch)' },
    { ...FEAT, command: 'git push --force-with-lease origin feat/x' },
    { ...FEAT, command: 'git push origin feat/maintenance', label: 'git push origin feat/maintenance (only an exact main counts)' },
    { ...FEAT, command: 'git -c core.quotepath=off push origin feat/x' },
    { ...FEAT, command: 'git -c user.name=x commit -m m' },
    { ...FEAT, command: 'git config --get remote.origin.push' },
    { ...FEAT, command: 'git config --list' },
    { ...FEAT, command: 'git config user.email x@example.test' },
    { ...FEAT, command: 'git config --unset alias.ship' },
    {
      ...FEAT,
      command: 'git push',
      label: 'bare git push on feat/x tracking origin/feat/x with no remote.origin.push set (Stage 5)',
    },
  ],
  gh: [
    { ...GH, command: 'gh api repos/o/r/git/refs/heads/main', label: 'gh api repos/o/r/git/refs/heads/main (GET)' },
    { ...GH, command: 'gh api -X GET repos/o/r/contents/README.md -f ref=main' },
    { ...GH, command: "gh api 'repos/o/r/contents/README.md?ref=main'" },
    { ...GH, command: 'gh api repos/o/r/actions/runs/123/artifacts --paginate' },
    { ...GH, command: 'gh api repos/o/r/pulls/6' },
    { ...GH, command: 'gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== -f branch=feat/x' },
    { ...GH, command: 'gh api -X PATCH repos/o/r/git/refs/heads/feat/x -f sha=abc' },
    { ...GH, command: "gh api graphql -f query='query { viewer { login } }'" },
    {
      ...GH,
      command: 'gh api graphql -F query=@viewer.graphql',
      label: 'gh api graphql -F query=@viewer.graphql (file holds query { viewer { login } })',
    },
    { ...GH, command: 'gh pr view 6 --json body' },
    { ...GH, command: 'gh pr create --draft --base main --title t --body b' },
    { ...GH, command: 'gh run list -w ci.yml -b feat/00-sdlc-foundations' },
  ],
  vercel: [
    { ...DEV, command: 'vc --version' },
    { ...DEV, command: 'vc deploy', label: 'vc deploy (a preview)' },
  ],
  supabase: [
    { ...DEV, command: `supabase db push --remote=${DEV_REF}` },
    { ...DEV, command: `supabase link --project-ref ${DEV_REF}` },
    { ...DEV, command: `supabase link ${DEV_REF}` },
    { project: 'projOther', command: 'supabase migration up', label: 'supabase migration up (local, linked to other)' },
    { ...DEV, command: 'supabase migration up --linked', label: 'supabase migration up --linked (linked to dev)' },
    { ...DEV, command: 'supabase functions delete admin', label: 'supabase functions delete admin (linked to dev)' },
    {
      ...DEV,
      command: () => `cd ${dirs.projDevWeb} && supabase db push --remote`,
      label: 'cd <proj-dev>/web && supabase db push --remote',
    },
    {
      project: 'projDev',
      cwd: 'noSupabase',
      command: 'supabase db push --remote',
      label: 'supabase db push --remote with cwd under no Supabase project (falls back to CLAUDE_PROJECT_DIR, dev)',
    },
    { ...DEV, command: 'supabase status' },
    { ...DEV, command: 'supabase start' },
  ],
};

describe('production gate: Stage 5 block cases (exit 2)', () => {
  for (const [rule, cases] of Object.entries(STAGE5_BLOCK_CASES)) {
    describe(rule, () => {
      for (const c of cases) {
        test(caseName(c), () => expectBlock(c));
      }
    });
  }
});

describe('production gate: Stage 5 allow cases (exit 0)', () => {
  for (const [group, cases] of Object.entries(STAGE5_ALLOW_CASES)) {
    describe(group, () => {
      for (const c of cases) {
        test(caseName(c), () => expectAllow(c));
      }
    });
  }
});

// ---------------------------------------------------------------------------
// Stage 5 edges (2026-12-05): verifier green-check findings, architect decision
// "fix both now, fail-closed". Spec FR-12 "Same-command variables" (R1b (c), the
// allowed-ref condition, R6, R7) and R4 contents-write branch values. Exact
// command lines from the FR-12 rows and allow list marked "Stage 5 edges".
// Skipped as already present: the allow case
// `gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== -f branch=feat/x`
// (STAGE5_ALLOW_CASES.gh).
// ---------------------------------------------------------------------------

// R4 `-F branch=@b.txt`: a file gh would read, holding a feature branch name.
// Registered after the first before(), so ghFiles already exists.
before(() => {
  writeFileSync(join(dirs.ghFiles, 'b.txt'), 'feat/x\n');
  assert.ok(existsSync(join(dirs.ghFiles, 'b.txt')), 'setup: b.txt was not written');
});

const STAGE5_EDGE_BLOCK_CASES = {
  'R1b same-command GIT_CONFIG_* (Stage 5 edges)': [
    {
      ...FEAT,
      command:
        'export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.push GIT_CONFIG_VALUE_0=HEAD:main && git push origin feat/x',
    },
    { ...FEAT, command: `export GIT_CONFIG_PARAMETERS="'push.default'='matching'"; git push` },
    { ...FEAT, command: 'declare -x GIT_CONFIG_COUNT=1 && git push origin feat/x' },
    { ...FEAT, command: 'typeset -x GIT_CONFIG_GLOBAL=/tmp/g && git push origin feat/x' },
    { ...FEAT, command: 'GIT_CONFIG_COUNT=1; export GIT_CONFIG_COUNT; git push origin feat/x' },
    {
      // cwd has a web/ folder, so the `cd` itself is valid.
      project: 'projDev',
      command: 'cd web && export GIT_CONFIG_COUNT=1 && git status',
      label: 'cd web && export GIT_CONFIG_COUNT=1 && git status (any later git)',
    },
    { ...FEAT, command: `bash -c 'export GIT_CONFIG_COUNT=1; git push origin feat/x'` },
    {
      ...FEAT,
      command: '(export GIT_CONFIG_COUNT=1) && git push origin feat/x',
      label: "(export GIT_CONFIG_COUNT=1) && git push origin feat/x (fail-closed although a subshell's export does not leak)",
    },
  ],
  'R6 same-command SUPABASE_* (Stage 5 edges, linked to dev)': [
    { ...DEV, command: 'export SUPABASE_DB_URL=postgresql://x; supabase db push' },
    { ...DEV, command: `export SUPABASE_PROJECT_ID=${OTHER_REF} && supabase db push --remote` },
    { ...DEV, command: 'declare -x SUPABASE_ACCESS_TOKEN=x && supabase functions deploy admin' },
    { ...DEV, command: 'typeset -x SUPABASE_DB_URL=postgresql://x && supabase secrets set X=1' },
    { ...DEV, command: `SUPABASE_PROJECT_ID=${OTHER_REF}; export SUPABASE_PROJECT_ID; supabase db push --remote` },
    { ...DEV, command: `bash -c 'export SUPABASE_DB_URL=postgresql://x; supabase db push'` },
  ],
  'R7 same-command SUPABASE_* (Stage 5 edges, linked to dev)': [
    { ...DEV, command: 'export SUPABASE_DB_URL=postgresql://x && supabase db reset --linked' },
  ],
  'R4 contents write, branch value (Stage 5 edges)': [
    { ...GH, command: "gh api -X PUT 'repos/o/r/contents/a.md?branch=ma%in' -f message=m -f content=eA==" },
    { ...GH, command: "gh api -X PUT 'repos/o/r/contents/a.md?branch=%' -f message=m -f content=eA==" },
    {
      ...GH,
      command: "gh api -X PUT 'repos/o/r/contents/a.md?branch=ma%69n' -f message=m -f content=eA== -f branch=feat/x",
      label:
        "gh api -X PUT 'repos/o/r/contents/a.md?branch=ma%69n' -f message=m -f content=eA== -f branch=feat/x (query decodes to main)",
    },
    {
      ...GH,
      command: "gh api -X PUT 'repos/o/r/contents/a.md?branch=feat/x' -f message=m -f content=eA==",
      label: "gh api -X PUT 'repos/o/r/contents/a.md?branch=feat/x' -f message=m -f content=eA== (query only, no body branch)",
    },
    { ...GH, command: "gh api -X PUT 'repos/o/r/contents/a.md?branch=' -f message=m -f content=eA==" },
    { ...GH, command: 'gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -f branch=' },
    { ...GH, command: "gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -f 'branch= '" },
    {
      ...GH,
      command: 'gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -F branch=@b.txt',
      label: 'gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -F branch=@b.txt (file holds feat/x)',
    },
    { ...GH, command: 'gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -F branch=@-' },
    { ...GH, command: 'gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -F branch=null' },
    { ...GH, command: 'gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -F branch=123' },
    { ...GH, command: 'gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -f branch=heads/main' },
    {
      ...GH,
      command: 'gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -f branch=feat/x -f branch=main',
      label:
        'gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -f branch=feat/x -f branch=main (any value on main blocks)',
    },
  ],
};

const STAGE5_EDGE_ALLOW_CASES = {
  'same-command variables (Stage 5 edges)': [
    { ...FEAT, command: 'export FOO=bar && git push origin feat/x' },
    { ...FEAT, command: 'export PATH="$PATH:/x"; git status' },
    { ...DEV, command: 'export NODE_ENV=test && npm test' },
    { ...DEV, command: 'export VITE_SUPABASE_URL=http://127.0.0.1:54321 && supabase status' },
    {
      ...DEV,
      command: 'export E2E_SUPABASE_URL=http://127.0.0.1:54321 && supabase db push --remote',
      label: 'export E2E_SUPABASE_URL=… && supabase db push --remote linked to dev (prefix is not SUPABASE_)',
    },
    {
      ...FEAT,
      command: 'git push origin feat/x && export GIT_CONFIG_COUNT=1',
      label: 'git push origin feat/x && export GIT_CONFIG_COUNT=1 (the export comes after the push)',
    },
    {
      ...DEV,
      command: 'export SUPABASE_DB_URL=postgresql://x && supabase start',
      label: 'export SUPABASE_DB_URL=postgresql://x && supabase start (not a gated command)',
    },
    {
      ...DEV,
      command: 'export SUPABASE_DB_URL=postgresql://x && supabase db reset',
      label: 'export SUPABASE_DB_URL=postgresql://x && supabase db reset (local, no remote flag)',
    },
  ],
  'contents writes (Stage 5 edges)': [
    { ...GH, command: 'gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== -F branch=feat/x' },
    {
      ...GH,
      command: 'gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== --raw-field branch=feat/maintenance',
    },
    {
      ...GH,
      command: "gh api -X PUT 'repos/o/r/contents/docs/x.md?branch=feat/x' -f message=m -f content=eA== -f branch=feat/x",
    },
    { ...GH, command: 'gh api -X DELETE repos/o/r/contents/docs/x.md -f message=m -f sha=abc -f branch=feat/x' },
    {
      ...GH,
      command: 'gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== -f branch=ma%69n',
      label: 'gh api -X PUT repos/o/r/contents/docs/x.md -f message=m -f content=eA== -f branch=ma%69n (a literal name, not decoded)',
    },
    {
      ...GH,
      command: "gh api 'repos/o/r/contents/README.md?ref=main&branch='",
      label: "gh api 'repos/o/r/contents/README.md?ref=main&branch=' (GET, never a write)",
    },
  ],
};

describe('production gate: Stage 5 edge block cases (exit 2)', () => {
  for (const [rule, cases] of Object.entries(STAGE5_EDGE_BLOCK_CASES)) {
    describe(rule, () => {
      for (const c of cases) {
        test(caseName(c), () => expectBlock(c));
      }
    });
  }
});

describe('production gate: Stage 5 edge allow cases (exit 0)', () => {
  for (const [group, cases] of Object.entries(STAGE5_EDGE_ALLOW_CASES)) {
    describe(group, () => {
      for (const c of cases) {
        test(caseName(c), () => expectAllow(c));
      }
    });
  }
});

// ---------------------------------------------------------------------------
// 00c G2 (step 2a; spec FR-9, Test strategy "FR-9 Hook"). Red before step 2c: every new block
// case fails with "expected exit 2 (blocked), got 0" (the hook allows it), except the mirrored
// cases another rule already blocks today (listed in the 2a commit body, kept as mirrors, not
// red proof). Allow cases pass today: they guard against over-blocking, not red proof.
//
// 1. `vercel-production` counts as `main` (R1, R1b, R3, R4). The mirror is generated from the
//    existing block tables, so a new main case is mirrored automatically. It replaces only the
//    destination token `main` (refspec destination, refs/heads/, heads/, branches/<b>/, and the
//    ref=, branch= and base= fields); never `--ref main`, `domain` or a source `main`.
// 2. New R12: Claude never dispatches a prod regression (Sankar runs prod smoke himself).
// Existing cases above are unchanged.
// ---------------------------------------------------------------------------
const VP = 'vercel-production';

/** The command with every destination `main` replaced by vercel-production, or null if it has none. */
function mirrorCommand(command) {
  if (typeof command !== 'string') return null;
  let out = command
    .replace(/refs\/heads\/main\b(?![\w./-])/g, `refs/heads/${VP}`)
    .replace(/(^|[^\w/])heads\/main\b(?![\w./-])/g, `$1heads/${VP}`)
    .replace(/branches\/main\//g, `branches/${VP}/`)
    .replace(/\b(branch|ref|base)=main\b(?![\w./%-])/g, `$1=${VP}`)
    .replace(/(^|[\s:+'"])main(?=$|[\s'"])/g, (m, pre, offset, s) => (/--(ref|base|head)\s+$/.test(s.slice(0, offset + pre.length)) ? m : `${pre}${VP}`));
  return out === command ? null : out;
}

// R3 fixtures mirror the repo states by cwd name.
const MIRROR_CWD = { onMain: 'onVP', featTrackingMain: 'featTrackingVP', featPushToMain: 'featPushToVP' };

/** Mirrors of every R1, R1b, R3 and R4 block case that targets main. */
function mirrorCases() {
  const tables = { ...BLOCK_CASES, ...STAGE5_BLOCK_CASES, ...STAGE5_EDGE_BLOCK_CASES };
  const out = {};
  for (const [rule, cases] of Object.entries(tables)) {
    if (!/^R(1|1b|3|4)\b/.test(rule)) continue;
    const mirrored = [];
    for (const c of cases) {
      if (c.cwd && MIRROR_CWD[c.cwd]) {
        mirrored.push({ ...c, cwd: MIRROR_CWD[c.cwd], label: `[mirror] ${(c.label ?? c.command).replace(/\bmain\b/g, VP)}` });
        continue;
      }
      const m = mirrorCommand(c.command);
      if (m === null) continue;
      mirrored.push({ ...c, command: m, label: `[mirror] ${c.label ? c.label.replace(/\bmain\b/g, VP) : m}` });
    }
    if (mirrored.length) out[`${rule} → ${VP}`] = mirrored;
  }
  return out;
}

before(() => {
  // vercel-production fixtures, sharing the remote made in the first before().
  const remote = join(tmp, 'remote.git');
  dirs.onVP = join(tmp, 'repo-on-vercel-production');
  git(tmp, 'clone', remote, dirs.onVP);
  git(dirs.onVP, 'checkout', '-b', VP);
  git(dirs.onVP, 'push', '-u', 'origin', VP);
  dirs.featTrackingVP = join(tmp, 'repo-feat-tracking-vercel-production');
  git(tmp, 'clone', remote, dirs.featTrackingVP);
  git(dirs.featTrackingVP, 'checkout', '-b', 'feat/x', '--track', `origin/${VP}`);
  dirs.featPushToVP = join(tmp, 'repo-feat-remote-push-vercel-production');
  git(tmp, 'clone', remote, dirs.featPushToVP);
  git(dirs.featPushToVP, 'checkout', '-b', 'feat/x', '--track', 'origin/feat/x');
  git(dirs.featPushToVP, 'config', 'remote.origin.push', `HEAD:${VP}`);
  assert.equal(git(dirs.onVP, 'rev-parse', '--abbrev-ref', 'HEAD'), VP);
  assert.equal(git(dirs.onVP, 'rev-parse', '--abbrev-ref', '@{u}'), `origin/${VP}`);
  assert.equal(git(dirs.featTrackingVP, 'rev-parse', '--abbrev-ref', '@{u}'), `origin/${VP}`);
  assert.equal(git(dirs.featPushToVP, 'config', '--get', 'remote.origin.push'), `HEAD:${VP}`);
  // R12: files a dispatch would read (the hook can't see them).
  writeFileSync(join(dirs.ghFiles, 'in.json'), JSON.stringify({ target: 'prod' }) + '\n');
  writeFileSync(join(dirs.ghFiles, 'dispatch.json'), JSON.stringify({ ref: 'main', inputs: { target: 'prod' } }) + '\n');
});

describe('00c FR-9 the mirror generator (self-check, green on purpose)', () => {
  test('replaces only destination main tokens', () => {
    const cases = [
      ['git push origin main', `git push origin ${VP}`],
      ['git push origin HEAD:main', `git push origin HEAD:${VP}`],
      ['git push -f origin +main', `git push -f origin +${VP}`],
      ['git push origin :main', `git push origin :${VP}`],
      ['git push origin refs/heads/main', `git push origin refs/heads/${VP}`],
      ['git push origin HEAD:heads/main', `git push origin HEAD:heads/${VP}`],
      ["git -c alias.ship='push origin HEAD:main' ship", `git -c alias.ship='push origin HEAD:${VP}' ship`],
      ['gh api -X PUT repos/o/r/contents/a.md -f branch=main', `gh api -X PUT repos/o/r/contents/a.md -f branch=${VP}`],
      ['gh api repos/o/r/branches/main/rename -f new_name=trunk', `gh api repos/o/r/branches/${VP}/rename -f new_name=trunk`],
    ];
    for (const [from, to] of cases) assert.equal(mirrorCommand(from), to, from);
    for (const same of ['gh workflow run regression.yml --ref main -f target=staging', 'git push origin feat/main-menu', 'git push origin feat/maintenance', 'echo domain', 'gh pr merge 5 --squash', 'git push origin main:feat/x'.replace('main:', 'mainline:')]) {
      assert.equal(mirrorCommand(same), null, same);
    }
  });

  test('every mirrored command names vercel-production and keeps no destination main', () => {
    const all = Object.values(mirrorCases()).flat();
    assert.ok(all.length >= 30, `expected at least 30 mirrored cases, got ${all.length}`);
    const remapped = new Set(Object.values(MIRROR_CWD));
    for (const c of all.filter((x) => !remapped.has(x.cwd))) {
      assert.ok(c.command.includes(VP), `mirror names ${VP}: ${c.command}`);
      assert.equal(mirrorCommand(c.command), null, `a destination main is left in ${c.command}`);
    }
    assert.equal(all.filter((x) => remapped.has(x.cwd)).length, 6, 'the 6 cwd-based R3 cases are mirrored onto the vercel-production repos');
  });
});

describe('00c FR-9 vercel-production counts as main (exit 2)', () => {
  for (const [rule, cases] of Object.entries(mirrorCases())) {
    describe(rule, () => {
      for (const c of cases) test(caseName(c), () => expectBlock(c));
    });
  }

  describe('named cases', () => {
    const named = [
      { ...FEAT, command: `git push origin HEAD:${VP}` },
      { ...FEAT, command: `git push origin +HEAD:refs/heads/${VP}` },
      { ...FEAT, command: `git push origin feat/x:heads/${VP}` },
      { project: 'projDev', cwd: 'onVP', command: `git push -u origin ${VP}`, label: `git push -u origin ${VP} (on branch ${VP})` },
      { project: 'projDev', cwd: 'onVP', command: 'git push', label: `bare git push on ${VP} (R3)` },
      { ...GH, command: `gh api -X POST repos/o/r/git/refs -f ref=refs/heads/${VP} -f sha=abc` },
      { ...GH, command: `gh api -X PATCH repos/o/r/git/refs/heads/${VP} -f sha=abc` },
      { ...GH, command: `gh api -X PUT repos/o/r/contents/a.md -f message=m -f content=eA== -f branch=${VP}` },
    ];
    for (const c of named) test(caseName(c), () => expectBlock(c));
  });
});

const R12_BLOCK_CASES = {
  'R12 target=prod fields': [
    { ...GH, command: 'gh workflow run regression.yml -f target=prod' },
    { ...GH, command: 'gh workflow run regression.yml --ref main -f target=prod' },
    { ...GH, command: 'gh workflow run regression.yml -F target=prod' },
    { ...GH, command: 'gh workflow run regression.yml --field target=prod' },
    { ...GH, command: 'gh workflow run regression.yml --field=target=prod' },
    { ...GH, command: 'gh workflow run regression.yml --raw-field target=prod' },
    { ...GH, command: 'gh workflow run regression.yml -f "target=prod"' },
    { ...GH, command: "gh workflow run regression.yml -f 'target=prod'" },
    { ...GH, command: 'gh workflow run regression.yml -f target=PROD' },
    { ...GH, command: 'gh workflow run regression.yml -f target=Prod' },
    { ...GH, command: 'gh workflow run regression.yml -f smoke_only=false -f target=prod' },
  ],
  'R12 by name, id and with a prefix': [
    { ...GH, command: 'gh workflow run "Regression" -f target=prod' },
    { ...GH, command: 'gh workflow run 123456 -f target=prod' },
    { ...DEV, command: 'cd web && gh workflow run regression.yml -f target=prod' },
    { ...GH, command: 'GH_HOST=github.com gh workflow run regression.yml -f target=prod' },
    { ...GH, command: 'git status; gh workflow run regression.yml -f target=prod' },
  ],
  'R12 JSON inputs on stdin (gap 2)': [
    { ...GH, command: `echo '{"target": "prod"}' | gh workflow run regression.yml --json` },
    { ...GH, command: `echo '{"target":"prod"}' | gh workflow run regression.yml --json` },
    { ...GH, command: `echo '{ "target" : "prod", "smoke_only": "false" }' | gh workflow run regression.yml --json` },
    { ...GH, command: `printf '%s' '{"target":"prod"}' | gh workflow run regression.yml --json` },
    { ...GH, command: `gh workflow run regression.yml --json <<'EOF'\n{"target": "prod"}\nEOF`, label: 'gh workflow run regression.yml --json with a heredoc holding "target": "prod"' },
    { ...GH, command: 'gh workflow run regression.yml --json < in.json', label: 'gh workflow run regression.yml --json < in.json (a redirected file the hook cannot read)' },
    { ...GH, command: 'cat in.json | gh workflow run regression.yml --json', label: 'cat in.json | gh workflow run regression.yml --json (stdin from a command the hook cannot read)' },
  ],
  'R12 the dispatches API': [
    { ...GH, command: "gh api -X POST repos/o/r/actions/workflows/regression.yml/dispatches -f ref=main -f 'inputs[target]=prod'" },
    { ...GH, command: "gh api -X POST repos/o/r/actions/workflows/regression.yml/dispatches -f ref=main -F 'inputs[target]=prod'" },
    { ...GH, command: 'gh api repos/o/r/actions/workflows/regression.yml/dispatches -f ref=main -f inputs[target]=prod', label: 'gh api …/dispatches -f inputs[target]=prod (POST implied, unquoted)' },
    { ...GH, command: 'gh api -X POST repos/o/r/actions/workflows/regression.yml/dispatches --input dispatch.json', label: 'gh api …/dispatches --input dispatch.json (a file the hook does not read)' },
  ],
};

const R12_ALLOW_CASES = [
  { ...GH, command: 'gh workflow run regression.yml -f target=staging' },
  { ...GH, command: 'gh workflow run regression.yml -f target=dev' },
  { ...GH, command: 'gh workflow run regression.yml -f target=staging -f smoke_only=true' },
  { ...GH, command: 'gh workflow run regression.yml --ref main -f target=staging', label: 'gh workflow run regression.yml --ref main -f target=staging (S3; --ref main is not a push)' },
  { ...GH, command: 'gh workflow run regression.yml --ref feat/00c-staging-and-release-path -f target=dev' },
  { ...GH, command: `echo '{"target":"staging"}' | gh workflow run regression.yml --json` },
  { ...GH, command: 'gh workflow run ci.yml' },
  { ...GH, command: 'gh run list --workflow regression.yml' },
  { ...GH, command: 'gh run view 1' },
  { ...GH, command: 'gh workflow view regression.yml' },
  { ...GH, command: "gh api -X POST repos/o/r/actions/workflows/regression.yml/dispatches -f ref=main -f 'inputs[target]=staging'" },
  { ...FEAT, command: 'git commit -m "docs: prod smoke is target=prod"' },
  { ...DEV, command: 'grep -n "target=prod" .github/workflows/regression.yml' },
  { ...FEAT, command: 'git push origin feat/00c-staging-and-release-path' },
  { ...FEAT, command: `git push origin HEAD:feat/${VP}-notes` },
  { ...FEAT, command: `git push origin ${VP}-docs` },
];

describe('00c FR-9 R12 no prod dispatch (exit 2)', () => {
  for (const [rule, cases] of Object.entries(R12_BLOCK_CASES)) {
    describe(rule, () => {
      for (const c of cases) test(caseName(c), () => expectBlock(c));
    });
  }
});

describe('00c FR-9 allow cases (exit 0; guards against over-blocking, pass today)', () => {
  for (const c of R12_ALLOW_CASES) test(caseName(c), () => expectAllow(c));
});

// ---------------------------------------------------------------------------
// 00c G2 hook gaps G1–G10 (verifier 2b; orchestrator "hook gaps G1–G10", 2026-12-21).
// Additive: no case above changes. Block cases are red until 2c (exit 0 today) unless
// labelled in the commit body as already blocked. G8 (`gh run rerun` of a prod run) gets no
// case: it is known debt (the hook can't see a run's inputs). G10: any target= value with
// `$`, a backtick, or a quote inside the word is blocked. Allow cases guard the fixes
// against over-blocking.
// ---------------------------------------------------------------------------
before(() => {
  writeFileSync(join(dirs.ghFiles, 'createref.graphql'), `mutation { createRef(input: {repositoryId: "R_x", name: "refs/heads/${VP}", oid: "abc"}) { clientMutationId } }\n`);
  writeFileSync(join(dirs.ghFiles, 'createref-feat.graphql'), 'mutation { createRef(input: {repositoryId: "R_x", name: "refs/heads/feat/x", oid: "abc"}) { clientMutationId } }\n');
  writeFileSync(join(dirs.ghFiles, 'target.txt'), 'prod\n');
});

const DISPATCHES = 'repos/o/r/actions/workflows/regression.yml/dispatches';

const GAP_BLOCK_CASES = {
  'G1 GraphQL createRef of vercel-production': [
    { ...GH, command: `gh api graphql -f query='mutation { createRef(input: {repositoryId: "R_x", name: "refs/heads/${VP}", oid: "abc"}) { clientMutationId } }'` },
    { ...GH, command: 'gh api graphql -F query=@createref.graphql', label: `gh api graphql -F query=@createref.graphql (file creates refs/heads/${VP})` },
  ],
  'G2 rename a branch to vercel-production': [
    { ...GH, command: `gh api -X POST repos/o/r/branches/feat/x/rename -f new_name=${VP}` },
    { ...GH, command: `gh api repos/o/r/branches/feat/x/rename --field new_name=${VP}` },
  ],
  'G3 target from a file': [
    { ...GH, command: 'gh workflow run regression.yml -F target=@target.txt', label: 'gh workflow run regression.yml -F target=@target.txt (file holds prod)' },
  ],
  'G4 attached short flags': [
    { ...GH, command: 'gh workflow run regression.yml -ftarget=prod' },
    { ...GH, command: 'gh workflow run regression.yml -Ftarget=prod' },
  ],
  'G5 dispatches API field forms': [
    { ...GH, command: `gh api -X POST ${DISPATCHES} -f ref=main --raw-field 'inputs[target]=prod'` },
    { ...GH, command: `gh api -X POST ${DISPATCHES} -f ref=main --field 'inputs[target]=prod'` },
    { ...GH, command: `gh api -X POST ${DISPATCHES} -f ref=main --field='inputs[target]=prod'` },
    { ...GH, command: `echo '{"ref":"main","inputs":{"target":"prod"}}' | gh api -X POST ${DISPATCHES} --input -` },
  ],
  'G6 --json stdin forms': [
    { ...GH, command: `gh workflow run regression.yml --json <<< '{"target":"prod"}'` },
    { ...GH, command: 'echo "{\\"target\\":\\"prod\\"}" | gh workflow run regression.yml --json', label: 'echo "{\\"target\\":\\"prod\\"}" | gh workflow run regression.yml --json (escaped JSON)' },
    { ...GH, command: 'gh workflow run regression.yml --json <in.json' },
    { ...GH, command: 'gh workflow run regression.yml --json 0< in.json' },
  ],
  'G7 dispatch by workflow id or path': [
    { ...GH, command: "gh api -X POST repos/o/r/actions/workflows/123456/dispatches -f ref=main -f 'inputs[target]=prod'" },
    { ...GH, command: 'gh workflow run .github/workflows/regression.yml -f target=prod' },
  ],
  'G9 gh alias set with target=prod in the same command': [
    { ...GH, command: "gh alias set rp 'workflow run regression.yml -f target=prod' && gh rp" },
    { ...GH, command: "gh alias set rp 'workflow run regression.yml -f target=prod'" },
  ],
  'G10 target values built at run time or quoted inside': [
    { ...GH, command: 'T=prod; gh workflow run regression.yml -f target=$T' },
    { ...GH, command: 'gh workflow run regression.yml -f target=${T}' },
    { ...GH, command: 'gh workflow run regression.yml -f target=$(echo prod)' },
    { ...GH, command: 'gh workflow run regression.yml -f target=`echo prod`' },
    { ...GH, command: 'gh workflow run regression.yml -f target=pr"o"d' },
    { ...GH, command: "gh workflow run regression.yml -f target=p'ro'd" },
    { ...GH, command: 'gh workflow run regression.yml -f "target=pr"od' },
    { ...GH, command: `gh api -X POST ${DISPATCHES} -f ref=main -f "inputs[target]=$T"` },
  ],
};

const GAP_ALLOW_CASES = [
  { ...GH, command: "gh api graphql -f query='mutation { createRef(input: {repositoryId: \"R_x\", name: \"refs/heads/feat/x\", oid: \"abc\"}) { clientMutationId } }'", label: 'G1 createRef of refs/heads/feat/x (inline)' },
  { ...GH, command: 'gh api graphql -F query=@createref-feat.graphql', label: 'G1 createRef of refs/heads/feat/x (@file)' },
  { ...GH, command: 'gh api -X POST repos/o/r/branches/feat/x/rename -f new_name=feat/y', label: 'G2 rename feat/x to feat/y' },
  { ...GH, command: `gh api -X POST repos/o/r/branches/feat/x/rename -f new_name=${VP}-notes`, label: `G2 rename to ${VP}-notes (only the exact name counts)` },
  { ...GH, command: 'gh workflow run regression.yml -ftarget=staging', label: 'G4 -ftarget=staging' },
  { ...GH, command: 'gh workflow run regression.yml --field target=dev', label: 'G5 --field target=dev' },
  { ...GH, command: `gh api -X POST ${DISPATCHES} -f ref=main --raw-field 'inputs[target]=staging'`, label: 'G5 --raw-field inputs[target]=staging' },
  { ...GH, command: `echo '{"ref":"main","inputs":{"target":"staging"}}' | gh api -X POST ${DISPATCHES} --input -`, label: 'G5 --input - with piped staging JSON' },
  { ...GH, command: `gh workflow run regression.yml --json <<< '{"target":"staging"}'`, label: 'G6 here-string with staging' },
  { ...GH, command: 'gh workflow run .github/workflows/regression.yml -f target=staging', label: 'G7 by path, target=staging' },
  { ...GH, command: "gh alias set prs 'pr list --author @me'", label: 'G9 a normal gh alias set' },
  { ...GH, command: 'gh workflow run regression.yml -f "target=staging"', label: 'G10 quotes around the whole field' },
  { ...GH, command: "gh workflow run regression.yml -f 'target=dev'", label: 'G10 single quotes around the whole field' },
];

describe('00c FR-9 hook gaps G1–G10 (exit 2)', () => {
  for (const [rule, cases] of Object.entries(GAP_BLOCK_CASES)) {
    describe(rule, () => {
      for (const c of cases) test(caseName(c), () => expectBlock(c));
    });
  }
});

describe('00c FR-9 hook gaps: allow cases (exit 0; guard the fixes against over-blocking)', () => {
  for (const c of GAP_ALLOW_CASES) test(caseName(c), () => expectAllow(c));
});

// ---------------------------------------------------------------------------
// 00c G2 regression cases (after 2c, f105861): the forms the builder tried by hand, made
// permanent. They pass on arrival (the 2c hook blocks or allows them): regression cases,
// not red proof. The last block group pins the agreed over-blocking as a stated contract:
// a target taken from a file or a variable is blocked even when it would be staging.
// ---------------------------------------------------------------------------
before(() => {
  writeFileSync(join(dirs.ghFiles, 't.txt'), 'prod\n');
  writeFileSync(join(dirs.ghFiles, 'staging.txt'), 'staging\n');
});

const REGRESSION_BLOCK_CASES = {
  'dispatches API field forms (regression)': [
    { ...GH, command: `gh api -X POST ${DISPATCHES} -f ref=main -finputs[target]=prod` },
    { ...GH, command: `gh api -X POST ${DISPATCHES} -f ref=main -F 'inputs[target]=@t.txt'`, label: `gh api -X POST …/dispatches -f ref=main -F 'inputs[target]=@t.txt' (file holds prod)` },
  ],
  'rename to vercel-production, every field form (regression)': [
    { ...GH, command: `gh api -X POST repos/o/r/branches/feat/x/rename --raw-field new_name=${VP}` },
    { ...GH, command: `gh api -X POST repos/o/r/branches/feat/x/rename -F new_name=${VP}` },
    { ...GH, command: `gh api -X POST repos/o/r/branches/feat/x/rename --field=new_name=${VP}` },
    { ...GH, command: `gh api -X POST repos/o/r/branches/feat/x/rename -fnew_name=${VP}` },
  ],
  'gh global flags and aliases (regression)': [
    { ...GH, command: 'gh -R o/r workflow run regression.yml -f target=prod' },
    { ...GH, command: "gh alias set --shell rp 'gh workflow run regression.yml -f target=prod'" },
    { ...GH, command: "gh alias set rp '!gh workflow run regression.yml -f target=prod'" },
  ],
  'agreed over-blocking: target from a file or a variable, even if staging (contract)': [
    { ...GH, command: 'gh workflow run regression.yml -f target=@staging.txt', label: 'gh workflow run regression.yml -f target=@staging.txt (file holds staging; blocked by contract)' },
    { ...GH, command: 'gh workflow run regression.yml -f target=$STAGING', label: 'gh workflow run regression.yml -f target=$STAGING (blocked by contract)' },
  ],
};

const REGRESSION_ALLOW_CASES = [
  { ...GH, command: 'npm test |& gh workflow run regression.yml -f target=dev' },
  { ...GH, command: 'gh workflow run regression.yml -f target=staging || echo x' },
];

describe('00c FR-9 regression block cases after 2c (exit 2)', () => {
  for (const [rule, cases] of Object.entries(REGRESSION_BLOCK_CASES)) {
    describe(rule, () => {
      for (const c of cases) test(caseName(c), () => expectBlock(c));
    });
  }
});

describe('00c FR-9 regression allow cases after 2c (exit 0)', () => {
  for (const c of REGRESSION_ALLOW_CASES) test(caseName(c), () => expectAllow(c));
});

// ---------------------------------------------------------------------------
// 00c G2 bypasses B1–B9 (verifier 2d; orchestrator "hook bypasses B1–B9", 2026-12-21).
// Additive. Stdin JSON for `--json` or `--input -` becomes an allow-list: allowed only when
// visibly literal (echo without -e, or printf with one argument and no % or \, of a single
// literal word; or a quoted-delimiter heredoc or here-string with no $ or backtick) and the
// text parses as JSON with target dev or staging. Everything else is blocked, including any
// earlier `exec` with `<`. B6: any `gh alias set` whose expansion holds `workflow run` or
// `/dispatches` (whatever the target), and `gh alias import`. B7: createRef whose name isn't a
// literal. B8: a ref value starting with @. B9: full-URL endpoints are matched like paths.
// Cases marked "(contract)" pin a deliberate over-block of a staging or dev form.
// ---------------------------------------------------------------------------
before(() => {
  writeFileSync(join(dirs.ghFiles, 'r.txt'), `refs/heads/${VP}\n`);
  writeFileSync(join(dirs.ghFiles, 'aliases.yml'), "rp: workflow run regression.yml -f target=prod\n");
});

const WR = 'gh workflow run regression.yml --json';

const BYPASS_BLOCK_CASES = {
  'B1 stdin from a subshell, group or process substitution': [
    { ...GH, command: `(echo '{"target":"prod"}') | ${WR}` },
    { ...GH, command: `{ echo '{"target":"prod"}'; } | ${WR}` },
    { ...GH, command: `${WR} < <(echo '{"target":"prod"}')` },
    { ...GH, command: `(echo '{"target":"staging"}') | ${WR}`, label: `(echo '{"target":"staging"}') | ${WR} (contract: not a single literal echo)` },
  ],
  'B2 $ or a backtick inside the piped echo or printf': [
    { ...GH, command: `T=prod; echo "{\\"target\\":\\"$T\\"}" | ${WR}` },
    { ...GH, command: `echo "{\\"target\\":\\"\`echo prod\`\\"}" | ${WR}` },
    { ...GH, command: `T=prod; printf "{\\"target\\":\\"$T\\"}" | ${WR}` },
    { ...GH, command: `echo "{\\"target\\":\\"$(echo prod)\\"}" | ${WR}` },
  ],
  'B3 JSON built by printf %s, quote splitting or echo -e': [
    { ...GH, command: `printf '{"target":"%s"}' prod | ${WR}` },
    { ...GH, command: `echo '{"target":"pr''od"}' | ${WR}` },
    { ...GH, command: `echo '{"target":"'prod'"}' | ${WR}` },
    { ...GH, command: `echo -e '{"target":"\\x70rod"}' | ${WR}` },
    { ...GH, command: `printf '{"target":"\\x70rod"}' | ${WR}` },
    { ...GH, command: `echo '{"target":"staging"}' '{"target":"prod"}' | ${WR}`, label: 'echo with two words (contract: a single literal word only)' },
  ],
  'B4 expanding heredoc and here-strings': [
    { ...GH, command: `T=prod; ${WR} <<EOF\n{"target": "$T"}\nEOF`, label: `${WR} <<EOF (unquoted delimiter) with "$T"` },
    { ...GH, command: `T=prod; ${WR} <<< "{\\"target\\":\\"$T\\"}"` },
    { ...GH, command: `J='{"target":"prod"}'; ${WR} <<< "$J"` },
    { ...GH, command: `${WR} <<'EOF'\n{"target": "\`echo prod\`"}\nEOF`, label: `${WR} <<'EOF' holding a backtick (contract)` },
  ],
  'B5 exec redirects stdin earlier in the command': [
    { ...GH, command: `exec 0<in.json; ${WR}` },
    { ...GH, command: `exec 0< in.json && ${WR}` },
    { ...GH, command: `exec <in.json; ${WR}` },
  ],
  'B6 aliases that hide part of a dispatch, and alias import': [
    { ...GH, command: "gh alias set wr 'workflow run' && gh wr regression.yml -f target=prod" },
    { ...GH, command: "gh alias set wrr 'workflow run regression.yml' && gh wrr -f target=prod", label: 'split alias: gh alias set wrr \'workflow run regression.yml\' && gh wrr -f target=prod' },
    { ...GH, command: "gh alias set d 'api -X POST repos/o/r/actions/workflows/regression.yml/dispatches' && gh d -f ref=main -f 'inputs[target]=prod'" },
    { ...GH, command: "gh alias set wr 'workflow run regression.yml -f target=staging'", label: "gh alias set wr 'workflow run regression.yml -f target=staging' (contract: any workflow run alias)" },
    { ...GH, command: 'gh alias import aliases.yml' },
    { ...GH, command: 'gh alias import -' },
  ],
  'B7 GraphQL createRef with the name not a literal': [
    { ...GH, command: `N=refs/heads/${VP}; gh api graphql -f query="mutation { createRef(input: {repositoryId: \\"R_x\\", name: \\"$N\\", oid: \\"abc\\"}) { clientMutationId } }"` },
    { ...GH, command: `gh api graphql -f query='mutation($n: String!) { createRef(input: {repositoryId: "R_x", name: $n, oid: "abc"}) { clientMutationId } }' -f n=refs/heads/${VP}` },
    { ...GH, command: `gh api graphql -f query='mutation($n: String!) { createRef(input: {repositoryId: "R_x", name: $n, oid: "abc"}) { clientMutationId } }' -f n=refs/heads/feat/x`, label: 'createRef with name: $n, even for feat/x (contract)' },
  ],
  'B8 git/refs with a ref value from a file': [
    { ...GH, command: 'gh api -X POST repos/o/r/git/refs -F ref=@r.txt -f sha=abc', label: `gh api -X POST repos/o/r/git/refs -F ref=@r.txt -f sha=abc (file holds refs/heads/${VP})` },
    { ...GH, command: 'gh api repos/o/r/git/refs -F ref=@r.txt -F sha=abc', label: 'gh api repos/o/r/git/refs -F ref=@r.txt (POST implied)' },
  ],
  'B9 full-URL endpoints': [
    { ...GH, command: "gh api -X POST https://api.github.com/repos/o/r/actions/workflows/regression.yml/dispatches -f ref=main -f 'inputs[target]=prod'" },
    { ...GH, command: 'gh api -X PATCH https://api.github.com/repos/o/r/git/refs/heads/main -f sha=abc' },
    { ...GH, command: 'gh api -X PATCH https://github.example.test/api/v3/repos/o/r/git/refs/heads/main -f sha=abc' },
    { ...GH, command: `gh api -X PATCH https://api.github.com/repos/o/r/git/refs/heads/${VP} -f sha=abc` },
  ],
};

const BYPASS_ALLOW_CASES = [
  { ...GH, command: `echo '{"target":"staging"}' | ${WR}`, label: `B literal: echo '{"target":"staging"}' | ${WR}` },
  { ...GH, command: `printf '{"target":"dev"}' | ${WR}`, label: `B literal: printf '{"target":"dev"}' | ${WR}` },
  { ...GH, command: `${WR} <<'EOF'\n{"target": "staging"}\nEOF`, label: `B literal: ${WR} <<'EOF' with staging` },
  { ...GH, command: `${WR} <<< '{"target":"dev"}'`, label: `B literal: ${WR} <<< '{"target":"dev"}'` },
  { ...GH, command: "gh alias set co 'pr checkout'", label: 'B6 a plain alias unrelated to workflows' },
  { ...GH, command: 'gh api https://api.github.com/repos/o/r/pulls/6', label: 'B9 a full-URL GET of a harmless endpoint' },
];

describe('00c FR-9 hook bypasses B1–B9 (exit 2)', () => {
  for (const [rule, cases] of Object.entries(BYPASS_BLOCK_CASES)) {
    describe(rule, () => {
      for (const c of cases) test(caseName(c), () => expectBlock(c));
    });
  }
});

describe('00c FR-9 hook bypasses: literal forms that keep working (exit 0)', () => {
  for (const c of BYPASS_ALLOW_CASES) test(caseName(c), () => expectAllow(c));
});

// ---------------------------------------------------------------------------
// 00c G2 B1–B9 follow-up (verifier, after 0a93043): two gaps, plus the orchestrator's decision
// that JSON with no target is allowed (the workflow's default target is dev). Additive.
// ---------------------------------------------------------------------------
const BYPASS_FOLLOWUP_BLOCK_CASES = {
  'B1 stdin from cat in a subshell or process substitution (follow-up)': [
    { ...GH, command: `(cat in.json) | ${WR}` },
    { ...GH, command: `${WR} < <(cat in.json)` },
  ],
  'B3 JSON escapes and ambiguous keys (follow-up)': [
    { ...GH, command: `echo '{"target":"\\u0070rod"}' | ${WR}`, label: `echo '{"target":"\\u0070rod"}' | ${WR} (JSON \\u escape for p)` },
    { ...GH, command: `echo '{"target":"staging","target":"prod"}' | ${WR}`, label: `echo '{"target":"staging","target":"prod"}' | ${WR} (duplicate key)` },
    { ...GH, command: `echo '{"target":"staging","TARGET":"prod"}' | ${WR}`, label: `echo '{"target":"staging","TARGET":"prod"}' | ${WR} (case-variant key)` },
  ],
};

const BYPASS_FOLLOWUP_ALLOW_CASES = [
  { ...GH, command: `echo '{}' | ${WR}`, label: `echo '{}' | ${WR} (no target: the workflow default is dev)` },
  { ...GH, command: `echo '{"ref":"main"}' | ${WR}`, label: `echo '{"ref":"main"}' | ${WR} (no target: the workflow default is dev)` },
];

describe('00c FR-9 hook bypasses follow-up (exit 2)', () => {
  for (const [rule, cases] of Object.entries(BYPASS_FOLLOWUP_BLOCK_CASES)) {
    describe(rule, () => {
      for (const c of cases) test(caseName(c), () => expectBlock(c));
    });
  }
});

describe('00c FR-9 hook bypasses follow-up: JSON with no target (exit 0)', () => {
  for (const c of BYPASS_FOLLOWUP_ALLOW_CASES) test(caseName(c), () => expectAllow(c));
});

// ---------------------------------------------------------------------------
// 00c G2 final hook round F1–F3 (verifier after attempt 1; orchestrator "hook F1–F3, final
// round", 2026-12-21). Additive; the verifier's exact commands. F1: `--json` with no pipe,
// here-string or heredoc source the hook can read is blocked. F2: `gh alias set` whose
// expansion starts with `workflow` or `api` (or holds `actions/workflows`). F3: createRef with
// no literal `name:`. Plus the T10 note (spec FR-9): the three `--delete` push forms against
// vercel-production, characterization (blocked today), not red proof.
// ---------------------------------------------------------------------------
const FINAL_BLOCK_CASES = {
  'F1 --json stdin the hook cannot read': [
    { ...GH, command: `cat in.json | (${WR})` },
    { ...GH, command: `while read l; do ${WR}; done < in.json` },
    { ...GH, command: `f(){ ${WR}; }; f < in.json` },
    { ...GH, command: `cat in.json | bash -c '${WR}'` },
    { ...GH, command: WR, label: `${WR} (bare: no visible stdin source)` },
  ],
  'F2 aliases for workflow or api': [
    { ...GH, command: 'gh alias set w workflow && gh w run regression.yml -f target=prod' },
    { ...GH, command: "gh alias set a api && gh a -X POST repos/o/r/actions/workflows/regression.yml/dispatches -f ref=main -f 'inputs[target]=prod'" },
    { ...GH, command: 'gh alias set a api && gh a -X PATCH repos/o/r/git/refs/heads/main -f sha=a' },
  ],
  'F3 createRef with the name in a GraphQL input object': [
    { ...GH, command: `gh api graphql -f query='mutation($i: CreateRefInput!){createRef(input:$i){clientMutationId}}' -f 'i[name]=refs/heads/${VP}' -f 'i[repositoryId]=R' -f 'i[oid]=a'` },
  ],
  'T10 deleting vercel-production (characterization: blocked today)': [
    { ...FEAT, command: `git push origin --delete ${VP}` },
    { ...FEAT, command: `git push origin -d ${VP}` },
    { ...FEAT, command: `git push --delete origin ${VP}` },
  ],
};

describe('00c FR-9 hook final round F1–F3 and T10 (exit 2)', () => {
  for (const [rule, cases] of Object.entries(FINAL_BLOCK_CASES)) {
    describe(rule, () => {
      for (const c of cases) test(caseName(c), () => expectBlock(c));
    });
  }
});
