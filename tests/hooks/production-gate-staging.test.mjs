// Production gate, rule R13: Claude never starts the "Update staging" workflow, which runs
// migrations and deploys functions on staging. Only Sankar starts it, on GitHub.
//
// The hook runs as Claude Code runs it: JSON on stdin, exit 2 blocks, exit 0 allows.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const HOOK = join(REPO, '.claude', 'hooks', 'production-gate.sh');
const SLUG = 'repos/pulsebayai/pulsebay-command-centre';

function runHook(command) {
  const r = spawnSync(HOOK, [], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: REPO }),
    encoding: 'utf8',
    timeout: 20000,
    env: { ...process.env, CLAUDE_PROJECT_DIR: REPO },
  });
  if (r.error || r.status === null) assert.fail(`the hook did not run: ${r.error?.message ?? r.signal}`);
  return r;
}

const BLOCKED = [
  'gh workflow run update-staging.yml --ref main -f apply=true',
  'gh workflow run update-staging.yml',
  'gh workflow run --ref main update-staging.yml',
  'gh workflow run .github/workflows/update-staging.yml --ref main',
  'gh workflow run "Update staging" -f apply=true',
  'gh workflow run "update staging"',
  'gh workflow run Update-Staging.yml',
  'gh -R pulsebayai/pulsebay-command-centre workflow run update-staging.yml',
  'cd /tmp && gh workflow run update-staging.yml --ref main',
  "bash -c 'gh workflow run update-staging.yml'",
  `gh api -X POST ${SLUG}/actions/workflows/update-staging.yml/dispatches -f ref=main`,
  `gh api -X POST ${SLUG}/actions/workflows/update-staging.yml/dispatches -f ref=main -F 'inputs[apply]=true'`,
  `gh api https://api.github.com/${SLUG}/actions/workflows/update-staging.yml/dispatches -f ref=main`,
  `gh api -X POST ${SLUG}/actions/workflows/update%2Dstaging.yml/dispatches -f ref=main`,
  `echo '{"ref":"main"}' | gh api -X POST ${SLUG}/actions/workflows/update-staging.yml/dispatches --input -`,
];

const ALLOWED = [
  'gh workflow run regression.yml --ref main -f target=staging',
  'gh workflow run migrate-dev.yml --ref feat/x -f apply=true',
  'gh workflow run regression.yml --ref feat/update-staging -f target=dev',
  `gh api -X POST ${SLUG}/actions/workflows/regression.yml/dispatches -f ref=main -f 'inputs[target]=staging'`,
  `gh api ${SLUG}/actions/workflows/update-staging.yml/runs`,
  'gh run list -w update-staging.yml',
  'cat .github/workflows/update-staging.yml',
];

describe('R13: Claude never starts "Update staging" (exit 2)', () => {
  for (const command of BLOCKED) {
    test(command, () => {
      const r = runHook(command);
      assert.equal(r.status, 2, `expected exit 2 (blocked), got ${r.status}. stderr: ${r.stderr}`);
      assert.match(r.stderr, /^Blocked by the production gate: .*Update staging.*\(rule R13\)/);
    });
  }
});

describe('R13: everything near it still runs (exit 0)', () => {
  for (const command of ALLOWED) {
    test(command, () => {
      const r = runHook(command);
      assert.equal(r.status, 0, r.stderr);
    });
  }
});
