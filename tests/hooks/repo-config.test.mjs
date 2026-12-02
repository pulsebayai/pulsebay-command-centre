// Static repo-config checks (spec FR-12, AC-10). node:test + node:assert only.
// Step 1a: the settings.json content and the hook's executable bit.
// Step 2a extends this file with the agents, REVIEW.md, releases README and README checks.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../..', import.meta.url));

// Exactly the FR-12 `.claude/settings.json` content.
const EXPECTED_SETTINGS = {
  model: 'opus',
  env: { ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5-5' },
  hooks: {
    PreToolUse: [
      {
        matcher: 'Bash',
        hooks: [{ type: 'command', command: '"$CLAUDE_PROJECT_DIR"/.claude/hooks/production-gate.sh' }],
      },
    ],
  },
};

describe('AC-10 settings and hook', () => {
  test('.claude/settings.json deep-equals the FR-12 content', () => {
    const text = readFileSync(join(REPO, '.claude', 'settings.json'), 'utf8');
    assert.deepStrictEqual(JSON.parse(text), EXPECTED_SETTINGS);
  });

  test('.claude/hooks/production-gate.sh is mode 100755 in git ls-files -s', () => {
    const r = spawnSync('git', ['ls-files', '-s', '--', '.claude/hooks/production-gate.sh'], {
      cwd: REPO,
      encoding: 'utf8',
    });
    assert.ifError(r.error);
    assert.equal(r.status, 0, `git ls-files failed: ${r.stderr}`);
    const line = r.stdout.trim();
    assert.ok(line.length > 0, '.claude/hooks/production-gate.sh is not tracked by git');
    assert.match(line, /^100755 [0-9a-f]+ \d+\t\.claude\/hooks\/production-gate\.sh$/);
  });
});
