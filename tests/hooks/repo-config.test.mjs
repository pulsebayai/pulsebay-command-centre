// Static repo-config checks (spec FR-12, AC-10). node:test + node:assert only.
// Step 1a: the settings.json content and the hook's executable bit.
// Step 2a extends this file with the agents, REVIEW.md, releases README and README checks.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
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

// ---------------------------------------------------------------------------
// Step 2a: the rest of AC-10 (agents, REVIEW.md, sdlc/releases/README.md) and AC-11 (README).
// Content checks use the tokens the spec fixes (FR-12 role table, FR-12 REVIEW.md checks,
// FR-13 text, the skill's record template), not free wording.
// ---------------------------------------------------------------------------

/** Reads a repo file, failing with a plain "missing" message if it isn't there. */
function readRepoFile(rel) {
  const p = join(REPO, rel);
  assert.ok(existsSync(p), `${rel} is missing`);
  return readFileSync(p, 'utf8');
}

/** Asserts every pattern (string = exact substring, RegExp = match) appears in text; lists all misses. */
function assertMentions(text, patterns, where) {
  const missing = patterns.filter((p) => (typeof p === 'string' ? !text.includes(p) : !p.test(text)));
  assert.deepStrictEqual(
    missing.map(String),
    [],
    `${where} does not mention: ${missing.map(String).join(', ')}`,
  );
}

/**
 * Minimal frontmatter reader (no YAML dependency). Accepts `key: value`, `key: [a, b]`,
 * `key:` followed by `- item` lines, and `key: >` / `key: |` with indented continuation.
 */
function parseAgent(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  assert.ok(m, 'file does not start with a --- frontmatter block closed by ---');
  const fm = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    const key = kv[1];
    let value = kv[2].trim();
    if (value === '' || value === '>' || value === '|' || value === '>-' || value === '|-') {
      const block = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) block.push(lines[++i].trim());
      value = value === '' ? block.map((l) => l.replace(/^-\s*/, '')).join(', ') : block.join(' ');
    }
    fm[key] = value.replace(/^(['"])(.*)\1$/, '$2');
  }
  return { fm, body: m[2] };
}

/** Tool names from a `tools:` value: "Read, Grep", "[Read, Grep]" or "Bash(git status)" forms. */
function toolNames(value) {
  return value
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((t) => t.trim().replace(/^(['"])(.*)\1$/, '$2').replace(/\(.*\)$/, '').trim())
    .filter(Boolean);
}

/**
 * The parts of a body that state what the role must never do. Starting from every line
 * containing the word "never":
 * - a heading runs to the next heading;
 * - a short label line ("**Never**", "Never:", "- **Never:**") runs to the next heading
 *   or the next bold label line;
 * - a list item takes its more-indented continuation lines;
 * - any other line runs to the next blank line or heading.
 */
function neverText(body) {
  const lines = body.split(/\r?\n/);
  const isHeading = (l) => /^\s*#{1,6}\s/.test(l);
  const isBoldLabel = (l) => /^\s*(\*\*|__)[^*_]+(\*\*|__):?\s*$/.test(l);
  const indent = (l) => /^\s*/.exec(l)[0].length;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/\bnever\b/i.test(line)) continue;
    const words = line.replace(/[#*_:>`-]/g, ' ').trim().split(/\s+/).filter(Boolean);
    out.push(line);
    let j = i + 1;
    if (isHeading(line)) {
      while (j < lines.length && !isHeading(lines[j])) out.push(lines[j++]);
    } else if (words.length <= 5) {
      while (j < lines.length && !isHeading(lines[j]) && !isBoldLabel(lines[j])) out.push(lines[j++]);
    } else if (/^\s*([-*+]|\d+\.)\s/.test(line)) {
      const base = indent(line);
      while (j < lines.length && lines[j].trim() !== '' && indent(lines[j]) > base) out.push(lines[j++]);
    } else {
      while (j < lines.length && lines[j].trim() !== '' && !isHeading(lines[j])) out.push(lines[j++]);
    }
  }
  return out.join('\n');
}

const WRITE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];

// Test paths (architecture.md), named exactly as there.
const TEST_PATHS = ['tests/**', 'web/e2e/**', 'web/src/**/*.test.ts(x)', '**/fixtures/**'];

// FR-12 role table. `writes`: tokens the body must name for its write scope (plus commit prefix);
// `never`: tokens that must appear in the body's "never" statements.
const ROLES = {
  planner: {
    prefix: 'plan:',
    readOnly: false,
    writes: ['intent.md', 'plan.md', /roadmap/i, /batch/i, /propos/i, /orchestrator/i],
    never: [/\bcode\b/i, /\btests?\b/i, 'architecture.md', /technical/i, /\bUX\b/],
  },
  architect: {
    prefix: 'arch:',
    readOnly: false,
    writes: [/technical/i, 'architecture.md', /\block\b/i, /\bmain\b/],
    never: [/\bcode\b/i, /\btests?\b/i, /\bUX\b/],
  },
  designer: {
    prefix: 'design:',
    readOnly: false,
    writes: [/UX flows/i, 'sdlc/product/references/'],
    never: [/\bcode\b/i, /\btests?\b/i, /data model/i],
  },
  tester: {
    prefix: 'test:',
    readOnly: false,
    writes: [
      'web/e2e/**',
      'playwright.config.ts',
      'tests/**',
      'db-junit.mjs',
      'hooks/',
      'tools/',
      'web/src/**/*.test.ts(x)',
      /Test strategy/i,
      /AC\s*(→|->|to)\s*test/i,
    ],
    never: [/\bsource\b/i, /\bmigrations?\b/i, /\bconfig\b/i],
  },
  builder: {
    prefix: 'build:',
    readOnly: false,
    writes: [/\bsource\b/i, /\bconfig\b/i, /\bCI\b/, /\bdocs\b/i, 'plan.md', /checkbox/i, /Deviations/i],
    never: TEST_PATHS,
  },
  verifier: {
    prefix: null,
    readOnly: true,
    writes: [
      /read-only|writes? nothing|edits? nothing/i,
      /(npm run |`)lint\b/,
      /(npm run |`)typecheck\b/,
      /npm (run )?test(?![:\w])|`test`/,
      /(npm run |`)test:hooks\b/,
      /(npm run |`)test:db\b/,
      /(npm run |`)build\b/,
      /(npm run |`)test:smoke\b/,
      'gh run view',
      /\be2e\b/i,
    ],
    never: [/\bfiles?\b/i],
  },
  reviewer: {
    prefix: null,
    readOnly: true,
    writes: [/read-only|writes? nothing|edits? nothing/i, 'REVIEW.md'],
    never: [/\bfiles?\b/i],
  },
};

const AGENT_DIR = join('.claude', 'agents');

describe('AC-10 role agents', () => {
  test('.claude/agents holds exactly the seven sdlc-*.md agents', () => {
    const dir = join(REPO, AGENT_DIR);
    assert.ok(existsSync(dir), `${AGENT_DIR} is missing`);
    const found = readdirSync(dir).filter((f) => /^sdlc-.*\.md$/.test(f)).sort();
    const expected = Object.keys(ROLES).map((r) => `sdlc-${r}.md`).sort();
    assert.deepStrictEqual(found, expected);
  });

  for (const [role, spec] of Object.entries(ROLES)) {
    const rel = join(AGENT_DIR, `sdlc-${role}.md`);

    describe(`sdlc-${role}`, () => {
      test(`frontmatter has name: sdlc-${role}, a description, model: opus and a tools list`, () => {
        const { fm } = parseAgent(readRepoFile(rel));
        assert.equal(fm.name, `sdlc-${role}`, 'name');
        assert.ok((fm.description ?? '').length > 0, 'description is missing or empty');
        assert.equal(fm.model, 'opus', 'model');
        assert.ok(fm.tools !== undefined, 'tools: is missing (an omitted list grants every tool)');
        const tools = toolNames(fm.tools);
        assert.ok(tools.includes('Read'), `tools ${JSON.stringify(tools)} has no Read`);
        if (spec.readOnly) {
          const writers = tools.filter((t) => WRITE_TOOLS.includes(t));
          assert.deepStrictEqual(writers, [], `read-only role has file-writing tools ${writers.join(', ')}`);
        } else {
          assert.ok(
            tools.some((t) => t === 'Write' || t === 'Edit'),
            `tools ${JSON.stringify(tools)} has neither Write nor Edit`,
          );
        }
        if (role === 'verifier') {
          assert.ok(tools.includes('Bash'), `tools ${JSON.stringify(tools)} has no Bash to run the checks`);
        }
      });

      test('reads CLAUDE.md, architecture.md and the feature folder, and ends with the handoff entry', () => {
        const { body } = parseAgent(readRepoFile(rel));
        assertMentions(body, ['CLAUDE.md', 'architecture.md', 'sdlc/features/', /handoff/i], rel);
      });

      const writesName = spec.readOnly
        ? 'writes nothing (read-only) and names what it checks'
        : `names its writes from the FR-12 role table and the \`${spec.prefix}\` commit prefix`;
      test(writesName, () => {
        const { body } = parseAgent(readRepoFile(rel));
        assertMentions(body, spec.prefix ? [...spec.writes, spec.prefix] : spec.writes, rel);
      });

      test('states its "never" from the FR-12 role table', () => {
        const { body } = parseAgent(readRepoFile(rel));
        const never = neverText(body);
        assert.ok(never.length > 0, `${rel} has no "never" statement`);
        assertMentions(never, spec.never, `${rel} "never" statements`);
      });
    });
  }
});

describe('AC-10 REVIEW.md', () => {
  test('has the Bugs, Security and Compliance passes, ranked Important or Nit', () => {
    const text = readRepoFile('REVIEW.md');
    // Each pass is its own heading, list item or bold label, not just a word in a sentence.
    for (const pass of ['Bugs?', 'Security', 'Compliance']) {
      const re = new RegExp(`^\\s*(#{1,6}\\s+|[-*+]\\s+|\\d+\\.\\s+)?(\\*\\*|__)?${pass}\\b`, 'im');
      assert.match(text, re, `REVIEW.md has no "${pass.replace('?', '')}" pass`);
    }
    assertMentions(text, [/\bImportant\b/, /\bNit\b/], 'REVIEW.md');
  });

  test('lists the FR-12 review checks', () => {
    const text = readRepoFile('REVIEW.md');
    assertMentions(
      text,
      [
        'security definer',
        'require()',
        'aal2',
        'mfa_fresh',
        /\bpaise\b/i,
        /\bIST\b/,
        /versioned/i,
        /append-only/i,
        /additive/i,
        /idempotent/i,
        /one transaction/i,
        /\blabels?\b/i,
        /\bempty\b/i,
        /\bloading\b/i,
        /\berror\b/i,
        '.test',
        /regulated data/i,
        'secrets.',
        'regression.yml',
        'VITE_',
        /prefix/i,
        /weaken/i,
        'waitForTimeout',
      ],
      'REVIEW.md',
    );
  });
});

describe('AC-10 sdlc/releases/README.md', () => {
  const REL = join('sdlc', 'releases', 'README.md');

  test('holds the record template headings', () => {
    const text = readRepoFile(REL);
    const headings = [
      /^\s*# Release <?Rn>?\b/m,
      /^\s*## Automated regression\b/m,
      /^\s*## Acceptance criteria covered\b/m,
      /^\s*## Manual checklist \(staging\)/m,
      /^\s*## Prod smoke \(after deploy\)/m,
      /^\s*## Known issues \/ waivers\b/m,
    ];
    assertMentions(text, headings, `${REL} template`);
    assertMentions(text, [/Commit:/, /Approved by:/], `${REL} template header line`);
  });

  test('has the evidence line: summaries in sdlc/releases/<Rn>/evidence/, full results kept 30 days', () => {
    const text = readRepoFile(REL);
    assertMentions(text, ['sdlc/releases/<Rn>/evidence/', '30 days'], REL);
  });

  test('says "No release is possible until staging exists (00b)."', () => {
    const text = readRepoFile(REL);
    assert.ok(
      text.includes('No release is possible until staging exists (00b).'),
      `${REL} lacks "No release is possible until staging exists (00b)."`,
    );
  });

  test('gives the Stage 5b procedure in order, ending with prod smoke only', () => {
    const text = readRepoFile(REL);
    const steps = [
      ['main green', /\bmain\b/],
      ['staging regression', /staging[^\n]*regression|regression[^\n]*staging/i],
      ['staging checklist', /checklist/i],
      ["Sankar's sign-off", /Sankar[^\n]*sign[- ]?off|sign[- ]?off[^\n]*Sankar/i],
      ['vercel promote', /vercel promote/],
      ['prod smoke only', /smoke[^\n]*only|only[^\n]*smoke/i],
    ];
    let from = 0;
    for (const [name, re] of steps) {
      const m = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
      m.lastIndex = from;
      const hit = m.exec(text);
      assert.ok(hit, `${REL}: "${name}" is missing or out of order in the procedure`);
      from = hit.index + hit[0].length;
    }
  });
});

describe('AC-11 README "Releasing a change"', () => {
  /** The "## Releasing a change" section, up to the next level-1 or level-2 heading. */
  function releasingSection() {
    const text = readRepoFile('README.md');
    const lines = text.split(/\r?\n/);
    const start = lines.findIndex((l) => /^## Releasing a change\s*$/.test(l));
    assert.ok(start >= 0, 'README.md has no "## Releasing a change" section');
    let end = start + 1;
    while (end < lines.length && !/^#{1,2}\s/.test(lines[end])) end++;
    return lines.slice(start + 1, end).join('\n');
  }

  test('says merging to main is not a release', () => {
    assert.match(releasingSection(), /merging to `?main`? is not a release/i);
  });

  test('says there is no production project yet, and from 00b production is reached only by vercel promote after the release gate (sdlc/releases/README.md)', () => {
    const s = releasingSection();
    assertMentions(
      s,
      [/no production project yet/i, /\b00b\b/, /only by `?vercel promote`?/i, /release gate/i, 'sdlc/releases/README.md'],
      'README "Releasing a change"',
    );
  });

  test('says migrations reach staging and prod only when Sankar runs supabase db push --remote', () => {
    const s = releasingSection();
    assertMentions(
      s,
      [/migrations[^\n]*staging[^\n]*prod[^\n]*only when Sankar runs/i, 'supabase db push --remote'],
      'README "Releasing a change"',
    );
    const bare = s.match(/supabase db push(?![^\n`]*--remote)/g) ?? [];
    assert.equal(bare.length, 0, 'every `supabase db push` in the section must carry --remote');
  });

  test('"Vercel deploys production" is gone from README.md', () => {
    const text = readRepoFile('README.md');
    assert.ok(!/Vercel deploys production/i.test(text), 'README.md still says "Vercel deploys production"');
  });
});

// ---------------------------------------------------------------------------
// Stage 5 nits (2026-12-05; orchestrator "Stage 5 nits decision"): N5, N6, N7, N8, N9.
// Line-based workflow reading (no YAML dependency): a job is the lines under `  <id>:` in
// `jobs:`; a step is a `- ` item at the indent of the first item under `steps:`.
// ---------------------------------------------------------------------------

const WORKFLOW_DIR = join('.github', 'workflows');
const indentOf = (l) => /^\s*/.exec(l)[0].length;
const isBlankOrComment = (l) => l.trim() === '' || l.trim().startsWith('#');

/** The lines of job `id` (two-space indent under `jobs:`), up to the next job or top-level key. */
function jobLines(text, id) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l === `  ${id}:` || l.startsWith(`  ${id}: `));
  assert.ok(start >= 0, `job "${id}" not found`);
  let end = start + 1;
  while (end < lines.length && (isBlankOrComment(lines[end]) || indentOf(lines[end]) > 2)) end++;
  return lines.slice(start + 1, end);
}

/** Every step block (joined text) in the given lines, across all `steps:` keys. */
function stepBlocks(lines) {
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*steps:\s*$/.test(lines[i])) continue;
    const keyIndent = indentOf(lines[i]);
    let j = i + 1;
    while (j < lines.length && isBlankOrComment(lines[j])) j++;
    if (j >= lines.length || !/^\s*- /.test(lines[j])) continue;
    const d = indentOf(lines[j]);
    let cur = null;
    for (; j < lines.length; j++) {
      const l = lines[j];
      if (isBlankOrComment(l)) continue;
      const ind = indentOf(l);
      if (ind < d || (ind === d && !/^\s*- /.test(l)) || ind <= keyIndent && d > keyIndent) break;
      if (ind === d) { if (cur) blocks.push(cur.join('\n')); cur = [l]; } else cur.push(l);
    }
    if (cur) blocks.push(cur.join('\n'));
    i = j - 1;
  }
  return blocks;
}

function workflowFiles() {
  const dir = join(REPO, WORKFLOW_DIR);
  assert.ok(existsSync(dir), `${WORKFLOW_DIR} is missing`);
  const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
  assert.ok(files.length >= 2, `expected ci.yml and regression.yml in ${WORKFLOW_DIR}, found ${files.join(', ')}`);
  return files;
}

describe('Stage 5 N5 ci.yml summary cannot end green without the ci-summary artifact', () => {
  // Shape chosen: the ci-summary upload step runs always and fails when summary.md is absent.
  // If `changes` fails or is cancelled, neither summary step runs, no file exists, and the
  // upload (so the summary job) fails instead of ending green with nothing uploaded.
  test('the summary job uploads ci-summary with if: always() and if-no-files-found: error', () => {
    const text = readRepoFile(join(WORKFLOW_DIR, 'ci.yml'));
    const uploads = stepBlocks(jobLines(text, 'summary')).filter(
      (b) => /^\s*-?\s*uses:\s*actions\/upload-artifact@/m.test(b) && /^\s*name:\s*ci-summary\s*$/m.test(b),
    );
    assert.equal(uploads.length, 1, 'exactly one upload-artifact step named ci-summary in the summary job');
    const step = uploads[0];
    assert.match(step, /^\s*if:\s*(\$\{\{\s*)?always\(\)(\s*\}\})?\s*$/m, `ci-summary upload is not if: always():\n${step}`);
    assert.match(step, /^\s*if-no-files-found:\s*['"]?error['"]?\s*$/m, `ci-summary upload lacks if-no-files-found: error:\n${step}`);
  });
});

describe('Stage 5 N6 action pinning and checkout credentials', () => {
  test('every third-party action (not actions/*) in .github/workflows is pinned to a 40-hex commit SHA', () => {
    const unpinned = [];
    let thirdParty = 0;
    for (const f of workflowFiles()) {
      const lines = readRepoFile(join(WORKFLOW_DIR, f)).split(/\r?\n/);
      lines.forEach((l, i) => {
        const m = /^\s*(?:-\s+)?uses:\s*(['"]?)([^\s'"#]+)\1\s*(#.*)?$/.exec(l);
        if (!m) return;
        const ref = m[2];
        if (ref.startsWith('actions/') || ref.startsWith('./') || ref.startsWith('docker://')) return;
        thirdParty++;
        if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(ref)) unpinned.push(`${f}:${i + 1} ${ref}`);
      });
    }
    assert.ok(thirdParty >= 2, `expected at least dorny/paths-filter and supabase/setup-cli, found ${thirdParty}`);
    assert.deepStrictEqual(unpinned, [], `not pinned to a commit SHA: ${unpinned.join('; ')}`);
  });

  test('every actions/checkout step in regression.yml has persist-credentials: false', () => {
    const text = readRepoFile(join(WORKFLOW_DIR, 'regression.yml'));
    const checkouts = stepBlocks(text.split(/\r?\n/)).filter((b) => /^\s*-?\s*uses:\s*actions\/checkout@/m.test(b));
    assert.ok(checkouts.length >= 1, 'regression.yml has no actions/checkout step');
    for (const step of checkouts) {
      assert.match(step, /^\s*persist-credentials:\s*['"]?false['"]?\s*$/m, `checkout without persist-credentials: false:\n${step}`);
    }
  });
});

describe('Stage 5 N7 release record template has a Flaky column', () => {
  test('the "## Automated regression" table header in the template includes Flaky', () => {
    const text = readRepoFile(join('sdlc', 'releases', 'README.md'));
    const tpl = /```markdown\r?\n([\s\S]*?)\r?\n```/.exec(text);
    assert.ok(tpl, 'sdlc/releases/README.md has no ```markdown record template block');
    const lines = tpl[1].split(/\r?\n/);
    const h = lines.findIndex((l) => /^## Automated regression\b/.test(l));
    assert.ok(h >= 0, 'template has no "## Automated regression" heading');
    const header = lines.slice(h + 1).find((l) => l.trim().startsWith('|'));
    assert.ok(header, 'no table under "## Automated regression"');
    const cells = header.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    for (const c of ['Suite', 'Env', 'Run', 'Passed', 'Failed', 'Skipped']) assert.ok(cells.includes(c), `header lost ${c}: ${header}`);
    assert.ok(cells.includes('Flaky'), `header has no Flaky column: ${header}`);
  });
});

describe('Stage 5 N8 README Vercel setup waits for 00b', () => {
  test('section "### 4. Vercel, DNS and SES" says "Don\'t create the Vercel project until 00b"', () => {
    const lines = readRepoFile('README.md').split(/\r?\n/);
    const start = lines.findIndex((l) => /^### 4\. Vercel, DNS and SES\b/.test(l));
    assert.ok(start >= 0, 'README.md has no "### 4. Vercel, DNS and SES" section');
    let end = start + 1;
    while (end < lines.length && !/^#{1,3}\s/.test(lines[end])) end++;
    const section = lines.slice(start + 1, end).join('\n');
    assert.match(section, /(don['’]t|do not) create the Vercel project until 00b/i, 'README section 4 lacks the 00b note');
  });
});

describe('Stage 5 N9 test:hooks enforces a minimum test count', () => {
  test('web/package.json test:hooks ends with "&& node ../tests/min-tests.mjs --junit test-results/hooks/junit.xml --min <n>", n >= 300', () => {
    const pkg = JSON.parse(readRepoFile(join('web', 'package.json')));
    const script = pkg.scripts?.['test:hooks'];
    assert.equal(typeof script, 'string', 'web/package.json has no test:hooks script');
    const parts = script.split('&&').map((p) => p.trim());
    const runner = parts.findIndex((p) => /^node --test\b/.test(p));
    assert.ok(runner >= 0, `test:hooks has no "node --test" part: ${script}`);
    assert.ok(parts[runner].includes('--test-reporter-destination=test-results/hooks/junit.xml'), 'node --test no longer writes test-results/hooks/junit.xml');
    assert.ok(parts[runner].includes('"../tests/{hooks,tools}/*.test.mjs"'), 'node --test glob changed');
    const last = parts[parts.length - 1];
    const m = /^node \.\.\/tests\/min-tests\.mjs --junit test-results\/hooks\/junit\.xml --min (\d+)$/.exec(last);
    assert.ok(m, `test:hooks does not end with the min-tests floor: ${script}`);
    assert.ok(parts.length - 1 > runner, 'the floor must run after node --test');
    assert.ok(Number(m[1]) >= 300, `floor ${m[1]} is below 300`);
  });
});

describe('00b FR-3 N3 E2E_DIST_DIR is a local-only test override', () => {
  // guard.spec's child runs point the build guard at a temp build-target.json through
  // E2E_DIST_DIR. fixtures/guard.ts and smoke.spec.ts honour it only when E2E_TARGET=local
  // and CI and GITHUB_ACTIONS are unset; no workflow or npm script may set it, so a real
  // run always checks the web/dist the preview serves (verifier 00b step 3b).
  test('no file in .github/workflows and no web/package.json script mentions E2E_DIST_DIR', () => {
    const hits = [];
    for (const f of workflowFiles()) {
      readRepoFile(join(WORKFLOW_DIR, f)).split(/\r?\n/).forEach((l, i) => {
        if (l.includes('E2E_DIST_DIR')) hits.push(`${WORKFLOW_DIR}/${f}:${i + 1}`);
      });
    }
    const scripts = JSON.parse(readRepoFile(join('web', 'package.json'))).scripts ?? {};
    for (const [name, cmd] of Object.entries(scripts)) {
      if (String(cmd).includes('E2E_DIST_DIR')) hits.push(`web/package.json scripts.${name}`);
    }
    assert.deepStrictEqual(hits, [], `E2E_DIST_DIR is set outside the test files: ${hits.join('; ')}`);
  });
});

// ---------------------------------------------------------------------------
// 00b AC-7 (step 4a; spec FR-7 and "AC-7 in detail"): the nightly regression workflow.
// The parity-step cases (DEV_PARITY_DB_URL, dev.error.txt, PG* variables, the parity
// folder in the upload) come in S6a. Line-based reading as above (no YAML dependency);
// the artifact name (FR-3 N2c) is worked out with a small evaluator of GitHub's
// expression syntax, so any equivalent expression shape passes.
// ---------------------------------------------------------------------------

const REGRESSION_YML = join(WORKFLOW_DIR, 'regression.yml');
const HOSTED_ROW_NAMES = [
  'Parity: every migration applied',
  'Parity: no unrecorded objects',
  'Parity: grants match the migrations',
  'Speed: leads list under 3 s',
  'Speed: Home under 3 s',
  'Hosted: public sign-up off',
  'Hosted: email code on',
  'Hosted: authenticator (TOTP) on',
  'Hosted: admin function deployed',
  'Hosted: RLS with real tokens',
  'Hosted: SMTP sign-in email accepted',
];

/** The lines under a top-level key (`key:` at column 0), up to the next top-level key. */
function topLevelLines(text, key) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^['"]?${key}['"]?:\\s*(#.*)?$`).test(l));
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && (isBlankOrComment(lines[end]) || indentOf(lines[end]) > 0)) end++;
  return lines.slice(start + 1, end);
}

/** The value on a `key:` line, and the more-indented lines under it, at the shallowest match. */
function childOf(lines, key) {
  if (!lines) return null;
  const re = new RegExp(`^(\\s*)['"]?${key}['"]?:\\s*(.*?)\\s*$`);
  let best = -1;
  for (let i = 0; i < lines.length; i++) {
    if (isBlankOrComment(lines[i])) continue;
    if (re.test(lines[i]) && (best < 0 || indentOf(lines[i]) < indentOf(lines[best]))) best = i;
  }
  if (best < 0) return null;
  const base = indentOf(lines[best]);
  let end = best + 1;
  while (end < lines.length && (isBlankOrComment(lines[end]) || indentOf(lines[end]) > base)) end++;
  return { value: re.exec(lines[best])[2].replace(/\s+#.*$/, ''), lines: lines.slice(best + 1, end) };
}

const unquote = (v) => v.trim().replace(/^(['"])(.*)\1$/, '$2');
/** Text with whole-line comments removed (a comment may mention a pattern harmlessly). */
const codeOnly = (text) => text.split(/\r?\n/).filter((l) => !l.trim().startsWith('#')).join('\n');

/** A step's `key:` value (first line only), or null. */
function stepValue(step, key) {
  const m = new RegExp(`^\\s*(?:-\\s+)?${key}:\\s*(.*?)\\s*$`, 'm').exec(step);
  return m ? m[1] : null;
}
const stepName = (step) => {
  const v = stepValue(step, 'name');
  return v === null ? null : unquote(v);
};

// --- A small evaluator for GitHub Actions expressions (${{ … }}) ---
// Literals, contexts (a.b, a['b']), ! && || == != < <= > >=, parentheses and the functions
// format, contains, startsWith and endsWith. GitHub's rules: && and || return an operand;
// falsy is false, 0, '', null and NaN; == compares strings case-insensitively and coerces
// mixed types to numbers.
function ghTokens(src) {
  const out = [];
  const re = /\s*(?:('(?:[^']|'')*')|(\d+(?:\.\d+)?)|(&&|\|\||==|!=|<=|>=|[!<>()[\],.])|([A-Za-z_][\w-]*))/y;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new Error(`cannot read expression at "${src.slice(i)}"`);
    if (m[1] !== undefined) out.push({ t: 'str', v: m[1].slice(1, -1).replace(/''/g, "'") });
    else if (m[2] !== undefined) out.push({ t: 'num', v: Number(m[2]) });
    else if (m[3] !== undefined) out.push({ t: 'op', v: m[3] });
    else out.push({ t: 'id', v: m[4] });
    i = re.lastIndex;
  }
  return out;
}
const ghFalsy = (v) => v === false || v === 0 || v === '' || v === null || v === undefined || Number.isNaN(v);
const ghNum = (v) => (v === null || v === undefined ? 0 : typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'number' ? v : String(v).trim() === '' ? 0 : Number(v));
const ghStr = (v) => (v === null || v === undefined ? '' : String(v));
function ghEq(a, b) {
  a = a === undefined ? null : a;
  b = b === undefined ? null : b;
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase();
  if (typeof a === typeof b) return a === b;
  const x = ghNum(a);
  const y = ghNum(b);
  return !Number.isNaN(x) && !Number.isNaN(y) && x === y;
}
function ghEval(src, ctx) {
  const toks = ghTokens(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v) => peek()?.t === 'op' && peek().v === v;
  const take = (v) => {
    if (!isOp(v)) throw new Error(`expected "${v}" in ${src}`);
    p++;
  };
  const fns = {
    format: (f, ...args) => ghStr(f).replace(/\{\{|\}\}|\{(\d+)\}/g, (m, n) => (m === '{{' ? '{' : m === '}}' ? '}' : ghStr(args[Number(n)]))),
    contains: (a, b) => (Array.isArray(a) ? a.some((x) => ghEq(x, b)) : ghStr(a).toLowerCase().includes(ghStr(b).toLowerCase())),
    startswith: (a, b) => ghStr(a).toLowerCase().startsWith(ghStr(b).toLowerCase()),
    endswith: (a, b) => ghStr(a).toLowerCase().endsWith(ghStr(b).toLowerCase()),
  };
  function primary() {
    const tok = toks[p++];
    if (!tok) throw new Error(`unexpected end of ${src}`);
    if (tok.t === 'str' || tok.t === 'num') return tok.v;
    if (tok.t === 'op' && tok.v === '(') {
      const v = or();
      take(')');
      return v;
    }
    if (tok.t !== 'id') throw new Error(`unexpected "${tok.v}" in ${src}`);
    const low = tok.v.toLowerCase();
    if (low === 'true') return true;
    if (low === 'false') return false;
    if (low === 'null') return null;
    if (isOp('(')) {
      p++;
      const args = [];
      if (!isOp(')')) {
        args.push(or());
        while (isOp(',')) { p++; args.push(or()); }
      }
      take(')');
      const fn = fns[low];
      if (!fn) throw new Error(`unsupported function ${tok.v}() in ${src}`);
      return fn(...args);
    }
    let v = ctx[tok.v];
    for (;;) {
      if (isOp('.')) {
        p++;
        const k = toks[p++];
        v = v === null || v === undefined ? null : v[k.v];
      } else if (isOp('[')) {
        p++;
        const k = or();
        take(']');
        v = v === null || v === undefined ? null : v[k];
      } else break;
    }
    return v === undefined ? null : v;
  }
  function unary() {
    if (isOp('!')) { p++; return ghFalsy(unary()); }
    return primary();
  }
  function cmp() {
    let a = unary();
    while (peek()?.t === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(peek().v)) {
      const op = toks[p++].v;
      const b = unary();
      if (op === '==') a = ghEq(a, b);
      else if (op === '!=') a = !ghEq(a, b);
      else {
        const x = ghNum(a);
        const y = ghNum(b);
        a = op === '<' ? x < y : op === '<=' ? x <= y : op === '>' ? x > y : x >= y;
      }
    }
    return a;
  }
  function and() {
    let a = cmp();
    while (isOp('&&')) { p++; const b = cmp(); a = ghFalsy(a) ? a : b; }
    return a;
  }
  function or() {
    let a = and();
    while (isOp('||')) { p++; const b = and(); a = ghFalsy(a) ? b : a; }
    return a;
  }
  const v = or();
  if (p !== toks.length) throw new Error(`unread tokens after position ${p} in ${src}`);
  return v;
}
/** A YAML scalar with ${{ }} parts, as GitHub renders it. */
function ghRender(value, ctx) {
  return unquote(value).replace(/\$\{\{([\s\S]*?)\}\}/g, (_, e) => ghStr(ghEval(e, ctx)));
}

/** The env TARGET value as GitHub would set it (workflow- or job-level `TARGET:`), or null. */
function targetEnv(text, inputs) {
  const m = /^\s+TARGET:\s*(.+?)\s*$/m.exec(codeOnly(text));
  return m ? ghRender(m[1], { inputs, github: {}, env: {} }) : null;
}

describe('00b AC-7 regression.yml: nightly schedule, dispatch inputs and one lane (FR-7)', () => {
  test('on.schedule holds exactly one cron "30 20 * * *", and 20:30 UTC is 02:00 IST the next day', () => {
    const text = readRepoFile(REGRESSION_YML);
    const schedule = childOf(topLevelLines(text, 'on'), 'schedule');
    assert.ok(schedule, 'regression.yml has no on.schedule trigger');
    const crons = schedule.lines.map((l) => /^\s*-?\s*cron:\s*(.+?)\s*$/.exec(l)).filter(Boolean).map((m) => unquote(m[1]));
    assert.deepStrictEqual(crons, ['30 20 * * *'], 'exactly one cron line, "30 20 * * *"');
    const [minute, hour] = crons[0].split(/\s+/).map(Number);
    const ist = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', day: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(Date.UTC(2026, 11, 8, hour, minute)));
    const part = (t) => ist.find((x) => x.type === t).value;
    assert.equal(`${part('hour')}:${part('minute')}`, '02:00', 'the cron time is 02:00 in Asia/Kolkata');
    assert.equal(part('day'), '09', '02:00 IST falls on the next calendar day');
  });

  test('workflow_dispatch inputs: target a choice of [dev]; prove_failure_email a boolean, default false', () => {
    const text = readRepoFile(REGRESSION_YML);
    const inputs = childOf(childOf(topLevelLines(text, 'on'), 'workflow_dispatch')?.lines, 'inputs');
    assert.ok(inputs, 'regression.yml has no on.workflow_dispatch.inputs');
    const target = childOf(inputs.lines, 'target');
    assert.ok(target, 'no target input');
    assert.equal(unquote(childOf(target.lines, 'type')?.value ?? ''), 'choice', 'target type');
    const options = childOf(target.lines, 'options');
    assert.ok(options, 'target has no options');
    const list = options.value
      ? options.value.replace(/^\[|\]$/g, '').split(',').map(unquote).filter(Boolean)
      : options.lines.filter((l) => !isBlankOrComment(l)).map((l) => unquote(l.replace(/^\s*-\s*/, '')));
    assert.deepStrictEqual(list, ['dev'], 'target options');
    const prove = childOf(inputs.lines, 'prove_failure_email');
    assert.ok(prove, 'no prove_failure_email input');
    assert.equal(unquote(childOf(prove.lines, 'type')?.value ?? ''), 'boolean', 'prove_failure_email type');
    assert.equal(unquote(childOf(prove.lines, 'default')?.value ?? ''), 'false', 'prove_failure_email default');
  });

  test("concurrency.group is exactly regression-${{ inputs.target || 'dev' }}, cancel-in-progress: false", () => {
    const text = readRepoFile(REGRESSION_YML);
    const conc = topLevelLines(text, 'concurrency');
    assert.ok(conc, 'regression.yml has no top-level concurrency');
    assert.equal(unquote(childOf(conc, 'group')?.value ?? ''), "regression-${{ inputs.target || 'dev' }}", 'concurrency.group');
    assert.equal(unquote(childOf(conc, 'cancel-in-progress')?.value ?? ''), 'false', 'cancel-in-progress');
    // The scheduled run (no inputs) and a dispatch land in the same group.
    const group = unquote(childOf(conc, 'group').value);
    assert.equal(ghRender(group, { inputs: {} }), 'regression-dev');
    assert.equal(ghRender(group, { inputs: { target: 'dev' } }), 'regression-dev');
  });

  test('the regression job has timeout-minutes: 40', () => {
    const job = jobLines(readRepoFile(REGRESSION_YML), 'regression');
    const t = job.map((l) => /^ {4}timeout-minutes:\s*(\S+)\s*$/.exec(l)).filter(Boolean);
    assert.equal(t.length, 1, 'one job-level timeout-minutes');
    assert.equal(t[0][1], '40', 'timeout-minutes');
  });

  test("no inputs.target anywhere without || 'dev' (job name, group, summary target, artifact name)", () => {
    const code = codeOnly(readRepoFile(REGRESSION_YML));
    const all = [...code.matchAll(/inputs\.target\b/g)].length;
    const bare = code
      .split('\n')
      .map((l, i) => [l, i])
      .filter(([l]) => /inputs\.target\b(?!\s*\|\|\s*'dev')/.test(l))
      .map(([l]) => l.trim());
    assert.ok(all >= 1, 'regression.yml never reads inputs.target');
    assert.deepStrictEqual(bare, [], `inputs.target without || 'dev': ${bare.join(' ; ')}`);
  });
});

describe('00b AC-7 regression.yml: the deliberate-failure step (FR-7 step 1)', () => {
  test('the first step runs only on inputs.prove_failure_email, exits 1 with the message, reads no secret, and comes before actions/checkout', () => {
    const steps = stepBlocks(jobLines(readRepoFile(REGRESSION_YML), 'regression'));
    assert.ok(steps.length > 0, 'the regression job has no steps');
    const first = steps[0];
    const ifValue = stepValue(first, 'if');
    assert.ok(ifValue && /inputs\.prove_failure_email\b/.test(ifValue), `the first step has no if: on inputs.prove_failure_email:\n${first}`);
    assert.ok(ghFalsy(ghEval(ifValue.replace(/^\$\{\{|\}\}$/g, ''), { inputs: {} })), 'skipped on a scheduled run (no inputs)');
    assert.ok(ghFalsy(ghEval(ifValue.replace(/^\$\{\{|\}\}$/g, ''), { inputs: { prove_failure_email: false } })), 'skipped when false');
    assert.ok(!ghFalsy(ghEval(ifValue.replace(/^\$\{\{|\}\}$/g, ''), { inputs: { prove_failure_email: true } })), 'runs when true');
    assert.match(first, /Deliberate failure to prove the failure email/, 'the message');
    assert.match(first, /(^|[\s;&|])exit 1\b/m, 'exit 1');
    assert.ok(!/\bsecrets\./.test(first), `the first step reads a secret:\n${first}`);
    assert.ok(!/^\s*-?\s*uses:/m.test(first), 'the first step is a run step, not an action');
    const checkout = steps.findIndex((s) => /^\s*-?\s*uses:\s*actions\/checkout@/m.test(s));
    assert.ok(checkout > 0, `actions/checkout comes after the deliberate-failure step (index ${checkout})`);
  });
});

/**
 * Where the dev service key and other secrets may appear. Returns the problems found.
 * Used on the real file and, as a negative control, on mutated copies.
 */
function secretPlacementProblems(text) {
  const problems = [];
  const workflowEnv = childOf(topLevelLines(text, 'env') ? ['env:', ...topLevelLines(text, 'env')] : [], 'env');
  if (workflowEnv && workflowEnv.lines.some((l) => /\bsecrets\./.test(l))) problems.push('a secret in the workflow-level env');
  const job = jobLines(text, 'regression');
  const jobEnvStart = job.findIndex((l) => /^ {4}env:\s*$/.test(l));
  if (jobEnvStart >= 0) {
    for (let i = jobEnvStart + 1; i < job.length && (isBlankOrComment(job[i]) || indentOf(job[i]) > 4); i++) {
      if (/\bsecrets\./.test(job[i])) problems.push('a secret in the job-level env');
    }
  }
  const KEY = 'secrets.DEV_SUPABASE_SERVICE_ROLE_KEY';
  const steps = stepBlocks(job);
  const total = codeOnly(text).split(KEY).length - 1;
  let inE2eEnv = 0;
  for (const step of steps) {
    const env = childOf(step.split('\n'), 'env');
    const n = step.split(KEY).length - 1;
    if (n === 0) continue;
    if (stepName(step) !== 'E2E tests') problems.push(`the service key in step "${stepName(step) ?? '(unnamed)'}"`);
    else {
      const inEnv = env ? env.lines.join('\n').split(KEY).length - 1 : 0;
      if (inEnv !== n) problems.push('the service key in E2E tests outside its env');
      inE2eEnv += inEnv;
    }
  }
  if (total === 0) problems.push('the service key is never set');
  if (total !== inE2eEnv && !problems.length) problems.push('the service key outside the E2E tests step env');
  const allowedVite = new Map([
    ['VITE_SUPABASE_URL', '${{ secrets.DEV_SUPABASE_URL }}'],
    ['VITE_SUPABASE_ANON_KEY', '${{ secrets.DEV_SUPABASE_ANON_KEY }}'],
  ]);
  for (const step of steps) {
    for (const l of step.split('\n')) {
      const m = /^\s*(VITE_\w+):\s*(.*?)\s*$/.exec(l);
      if (!m || !/\bsecrets\./.test(m[2])) continue;
      if (stepName(step) !== 'Build' || allowedVite.get(m[1]) !== unquote(m[2])) problems.push(`${m[1]} reads a secret in step "${stepName(step)}"`);
    }
  }
  return problems;
}

describe('00b AC-7 regression.yml: where secrets live', () => {
  // Characterization (green on purpose; plan 4a): locks today's placement before 4c rewrites
  // the workflow. Non-vacuous by construction: the same check must flag each mutation below.
  test('the service key only in the E2E tests step env; no secret at workflow or job level; VITE_* secrets only the URL and anon key in Build', () => {
    const text = readRepoFile(REGRESSION_YML);
    assert.deepStrictEqual(secretPlacementProblems(text), []);
    const lines = text.split(/\r?\n/);
    const jobAt = lines.findIndex((l) => /^ {2}regression:\s*$/.test(l));
    const buildAt = lines.findIndex((l) => /^\s*- name: Build\s*$/.test(l));
    const buildEnvAt = lines.findIndex((l, i) => i > buildAt && /^\s+env:\s*$/.test(l));
    assert.ok(jobAt >= 0 && buildAt > jobAt && buildEnvAt > buildAt, 'mutation anchors found');
    const insert = (at, add) => [...lines.slice(0, at + 1), ...add, ...lines.slice(at + 1)].join('\n');
    const pad = ' '.repeat(indentOf(lines[buildEnvAt]) + 2);
    const mutations = {
      'job-level env': insert(jobAt, ['    env:', '      KEY: ${{ secrets.DEV_SUPABASE_SERVICE_ROLE_KEY }}']),
      'service key in Build': insert(buildEnvAt, [`${pad}EXTRA: \${{ secrets.DEV_SUPABASE_SERVICE_ROLE_KEY }}`]),
      'service key in a VITE_ variable': insert(buildEnvAt, [`${pad}VITE_SERVICE_KEY: \${{ secrets.DEV_SUPABASE_SERVICE_ROLE_KEY }}`]),
      'workflow-level env': ['env:', '  KEY: ${{ secrets.DEV_SUPABASE_URL }}', text].join('\n'),
    };
    for (const [name, mutated] of Object.entries(mutations)) {
      assert.notDeepStrictEqual(secretPlacementProblems(mutated), [], `negative control "${name}" was not flagged`);
    }
  });
});

describe('00b AC-7 regression.yml: summary and evidence (FR-7 step 9, FR-8, FR-3 N2c)', () => {
  test('the summary step runs if: always() and passes the 11 --hosted-row names in FR-8 order, character for character', () => {
    const steps = stepBlocks(jobLines(readRepoFile(REGRESSION_YML), 'regression'));
    const summary = steps.filter((s) => s.includes('scripts/regression-summary.mjs'));
    assert.equal(summary.length, 1, 'exactly one step runs scripts/regression-summary.mjs');
    assert.match(stepValue(summary[0], 'if') ?? '', /^(\$\{\{\s*)?always\(\)(\s*\}\})?$/, 'summary step if: always()');
    const flags = summary[0].match(/--hosted-row\b/g) ?? [];
    const names = [...summary[0].matchAll(/--hosted-row\s+(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2]);
    assert.equal(names.length, flags.length, 'every --hosted-row value is quoted');
    assert.deepStrictEqual(names, HOSTED_ROW_NAMES);
  });

  test('one upload step: if: always(), retention-days: 30, named regression-evidence-dev on attempt 1 and regression-evidence-dev-attempt-<n> after', () => {
    const text = readRepoFile(REGRESSION_YML);
    const uploads = stepBlocks(jobLines(text, 'regression')).filter((s) => /^\s*-?\s*uses:\s*actions\/upload-artifact@/m.test(s));
    assert.equal(uploads.length, 1, 'exactly one upload-artifact step');
    const step = uploads[0];
    assert.match(stepValue(step, 'if') ?? '', /^(\$\{\{\s*)?always\(\)(\s*\}\})?$/, 'upload if: always()');
    assert.equal(unquote(stepValue(step, 'retention-days') ?? ''), '30', 'retention-days');
    const withBlock = childOf(step.split('\n'), 'with');
    const name = withBlock && childOf(withBlock.lines, 'name');
    assert.ok(name, 'the upload has no with.name');
    const expected = (n) => (n === '1' ? 'regression-evidence-dev' : `regression-evidence-dev-attempt-${n}`);
    for (const inputs of [{}, { target: 'dev', prove_failure_email: false }]) {
      for (const attempt of ['1', '2', '3']) {
        const ctx = { inputs, github: { run_attempt: attempt }, env: { TARGET: targetEnv(text, inputs) } };
        assert.equal(
          ghRender(name.value, ctx),
          expected(attempt),
          `artifact name for ${Object.keys(inputs).length ? 'a dispatch' : 'a scheduled run'}, attempt ${attempt} (with.name: ${name.value})`,
        );
      }
    }
  });
});

describe('00b AC-7 ci.yml stays without a schedule', () => {
  // Characterization (green on purpose): the nightly belongs in regression.yml only; ci.yml
  // reads no secret (plan 4c proof). Negative control: the same check flags a mutated copy.
  const problems = (text) => {
    const out = [];
    if (childOf(topLevelLines(text, 'on'), 'schedule')) out.push('ci.yml has an on.schedule trigger');
    if (/\bsecrets\./.test(codeOnly(text))) out.push('ci.yml reads a secret');
    return out;
  };
  test('ci.yml has no on.schedule and reads no secrets.', () => {
    const text = readRepoFile(join(WORKFLOW_DIR, 'ci.yml'));
    assert.deepStrictEqual(problems(text), []);
    const mutated = text.replace(/^on:\s*$/m, 'on:\n  schedule:\n    - cron: "30 20 * * *"');
    assert.notEqual(mutated, text, 'mutation anchor "on:" found in ci.yml');
    assert.deepStrictEqual(problems(mutated), ['ci.yml has an on.schedule trigger']);
  });
});

describe('00b AC-7 the expression evaluator used above (self-check)', () => {
  test('|| and && return operands; == is case-insensitive and coerces numbers; format() fills {n}', () => {
    assert.equal(ghEval("inputs.target || 'dev'", { inputs: {} }), 'dev');
    assert.equal(ghEval("inputs.target || 'dev'", { inputs: { target: 'stage' } }), 'stage');
    assert.equal(ghEval("github.run_attempt == 1 && 'a' || 'b'", { github: { run_attempt: '1' } }), 'a');
    assert.equal(ghEval("github.run_attempt == '1' && 'a' || 'b'", { github: { run_attempt: '2' } }), 'b');
    assert.equal(ghEval("github.run_attempt > 1", { github: { run_attempt: '2' } }), true);
    assert.equal(ghEval("'ABC' == 'abc'", {}), true);
    assert.equal(ghEval("format('x-{0}-{1}', 'y', 2)", {}), 'x-y-2');
    assert.equal(ghRender("regression-evidence-${{ env.TARGET }}", { env: { TARGET: 'dev' } }), 'regression-evidence-dev');
    assert.throws(() => ghEval('hashFiles(\'x\')', {}), /unsupported function/);
  });
});
