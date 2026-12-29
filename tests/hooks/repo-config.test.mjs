// Static repo-config checks (spec FR-12, AC-10). node:test + node:assert only.
// Step 1a: the settings.json content and the hook's executable bit.
// Step 2a extends this file with the agents, REVIEW.md, releases README and README checks.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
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

/**
 * One numbered step of the "## Procedure" list in sdlc/releases/README.md: its first line ("n. …")
 * and every following blank or indented line, up to the next numbered step, heading or
 * unindented line (00c step 8b, AC-7).
 */
function releaseStep(text, n) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(`${n}. `));
  if (start < 0) throw new Error(`sdlc/releases/README.md has no procedure step ${n}`);
  let end = start + 1;
  while (end < lines.length && (lines[end].trim() === '' || /^\s/.test(lines[end])) && !/^\d+\.\s/.test(lines[end])) end++;
  while (end > start + 1 && lines[end - 1].trim() === '') end--;
  return lines.slice(start, end).join('\n');
}

/** AC-7 / T10 guard 3: step 6 names the three R1a settings, each before `vercel promote`. */
function releaseStep6Problems(step) {
  const promote = step.search(/vercel promote/);
  if (promote < 0) return ['step 6 has no "vercel promote"'];
  const items = [
    ['the Production env vars', /Production env(ironment)? var/i],
    ['the prod Supabase host in the CSP', /prod(uction)?[^\n.;]*host[^\n.;]*CSP|CSP[^\n.;]*prod(uction)?[^\n.;]*host/i],
    ['Ignored Build Step → Automatic', /Ignored Build Step[^\n.;]*Automatic/i],
  ];
  const problems = [];
  for (const [name, re] of items) {
    const at = step.search(re);
    if (at < 0) problems.push(`step 6 does not list ${name}`);
    else if (at > promote) problems.push(`step 6 lists ${name} after vercel promote`);
  }
  return problems;
}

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

  // 00c step 8b, FR-10 item 10 (approved at the spec gate): the old "No release is possible until
  // staging exists (00b)." case is replaced by AC-7's three cases, plus AC-7's step 6 line (T10).
  test('00c AC-7: "No release is possible until staging exists" is gone', () => {
    const text = readRepoFile(REL);
    assert.ok(
      !/No release is possible until staging exists/i.test(text),
      `${REL} still says "No release is possible until staging exists (00b)."`,
    );
  });

  test('00c AC-7: procedure step 2 names ../pulsebay-cc-staging, target=staging and the Preview URL', () => {
    assertMentions(releaseStep(readRepoFile(REL), 2), ['../pulsebay-cc-staging', 'target=staging', /Preview(['’]s)? URL/i], `${REL} step 2`);
  });

  test('00c AC-7: procedure step 7 gives "gh workflow run regression.yml --ref main -f target=prod"', () => {
    assertMentions(releaseStep(readRepoFile(REL), 7), ['gh workflow run regression.yml --ref main -f target=prod'], `${REL} step 7`);
  });

  test('00c AC-7 / T10 guard 3: procedure step 6 lists the Production env vars, the prod Supabase host in the CSP and Ignored Build Step → Automatic, all before vercel promote', () => {
    assert.deepStrictEqual(releaseStep6Problems(releaseStep(readRepoFile(REL), 6)), []);
  });

  test('00c AC-7 self-check: the step reader and the step 6 order check on synthetic text', () => {
    const doc = [
      '## Procedure (in this order)',
      '1. **One.** a',
      '2. **Two.** b',
      '   - sub of two',
      '',
      '   more of two',
      '3. **Three.** c',
      '',
      'Evidence: not a step.',
    ].join('\n');
    assert.equal(releaseStep(doc, 2), '2. **Two.** b\n   - sub of two\n\n   more of two');
    assert.equal(releaseStep(doc, 3), '3. **Three.** c');
    assert.throws(() => releaseStep(doc, 4), /has no procedure step 4/);
    const good = '6. **Promote.** Sankar sets the Production env vars, adds the prod Supabase host to the CSP and sets the Ignored Build Step to Automatic, then runs `vercel promote <x>`.';
    assert.deepStrictEqual(releaseStep6Problems(good), []);
    const flagged = (t, what) => assert.ok(releaseStep6Problems(t).length > 0, `not flagged: ${what}`);
    flagged('6. Sankar runs `vercel promote <x>`, then sets the Production env vars, adds the prod Supabase host to the CSP and sets the Ignored Build Step to Automatic.', 'all three after the promote');
    flagged(good.replace('Production env vars, ', ''), 'no Production env vars');
    flagged(good.replace('adds the prod Supabase host to the CSP and ', ''), 'no prod CSP host');
    flagged(good.replace(' to Automatic', ''), 'Ignored Build Step without Automatic');
    flagged(good.replace('then runs `vercel promote <x>`', 'then deploys'), 'no vercel promote');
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
  // 00c FR-10 item 9 (approved at the Stage 2/3a gate, 2026-12-21): the third-party-only pin
  // check widens to every action, actions/* included, with a "  # vX.Y.Z" comment (FR-4 N7).
  // Tests have no network, so this is the shape only; the node24 proof is the verifier's gh api
  // read (gap 9). Its negative controls are in the 00c N7 block below.
  test('every action in .github/workflows, actions/* included, is owner/repo@<40-hex>  # vX.Y.Z', () => {
    const { problems, seen } = pinProblems(workflowTexts());
    for (const must of N7_ACTIONS) assert.ok(seen.has(must), `${must} is used in a workflow (found ${[...seen].join(', ')})`);
    assert.deepStrictEqual(problems, []);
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

// 00c step 8b, FR-10 item 11 (approved at the spec gate; reworded by the architect for T10,
// 2026-12-21): the old "Don't create the Vercel project until 00b" case becomes this one.
/** README "### 4. Vercel, DNS and SES", up to the next heading of level 1-3. */
function readmeVercelSection(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^### 4\. Vercel, DNS and SES\b/.test(l));
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && !/^#{1,3}\s/.test(lines[end])) end++;
  return lines.slice(start + 1, end).join('\n');
}

/** T1 as amended by T10, and owner step D. */
function readmeVercelProblems(section) {
  if (section === null) return ['README.md has no "### 4. Vercel, DNS and SES" section'];
  const problems = [];
  const paras = section.split(/\n\s*\n/);
  if (!section.includes('vercel-production')) problems.push('README section 4 does not name the production branch vercel-production');
  if (!/never pushed/i.test(section)) problems.push('README section 4 does not say vercel-production is "never pushed"');
  if (!paras.some((p) => /Production env(ironment)? var/i.test(p) && /\bR1a\b/.test(p))) problems.push('README section 4 does not say the Production env vars wait for R1a');
  if (!paras.some((p) => /Ignored Build Step/i.test(p) && /Automatic/.test(p) && /\bR1a\b/.test(p))) problems.push('README section 4 does not say the Ignored Build Step goes to Automatic at R1a');
  if (/(don['’]t|do not) create the Vercel project until 00b/i.test(section)) problems.push('README section 4 still says "Don\'t create the Vercel project until 00b"');
  if (/never (be )?created|never exists/i.test(section)) problems.push('README section 4 still says the production branch is never created (superseded by T10)');
  return problems;
}

describe('00c T10 README Vercel section (FR-10 item 11; AC-7)', () => {
  test('section "### 4. Vercel, DNS and SES": the production branch is vercel-production, never pushed; Production env vars and Ignored Build Step → Automatic wait for R1a', () => {
    assert.deepStrictEqual(readmeVercelProblems(readmeVercelSection(readRepoFile('README.md'))), []);
  });

  test('self-check: a section written as T10 says is clean, and each mutation is flagged', () => {
    const good = [
      'Intro.',
      '',
      'Vercel builds a Preview for every push. The production branch is `vercel-production`: it exists on GitHub at a fixed commit and is never pushed.',
      '',
      'The Production env vars are set at R1a, and the Ignored Build Step goes from the guard to Automatic at R1a release step 6.',
    ].join('\n');
    assert.deepStrictEqual(readmeVercelProblems(good), []);
    assert.equal(readmeVercelSection('# A\n### 4. Vercel, DNS and SES (once)\nbody\n### 5. Next\nother'), 'body');
    assert.equal(readmeVercelSection('# A\nno section'), null);
    const flagged = (t, what) => assert.ok(readmeVercelProblems(t).length > 0, `not flagged: ${what}`);
    flagged(good.replaceAll('vercel-production', 'main'), 'no vercel-production');
    flagged(good.replace('never pushed', 'rarely pushed'), 'no "never pushed"');
    flagged(good.replace('The Production env vars are set at R1a, and the', 'The'), 'Production env vars not tied to R1a');
    flagged(good.replace(' to Automatic', ''), 'Ignored Build Step without Automatic');
    flagged(good.replace('Production env vars are set at R1a, and the Ignored', 'Production env vars are set at R1a.\n\nThe Ignored').replace(' at R1a release step 6', ''), 'Ignored Build Step not tied to R1a');
    flagged(`${good}\n\n**Don't create the Vercel project until 00b.**`, 'the stale 00b note');
    flagged(`${good}\n\nThe branch must never be created.`, 'the superseded "never be created"');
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
  'Hosted: email job ran',
  'Hosted: test email accepted by SES',
  'Hosted: sample proposal accepted by SES',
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
    // 00c step 5a: status functions, so a step's `if` can be evaluated on the success path
    // (ctx.__failed unset) and on the failure path (ctx.__failed true).
    always: () => true,
    success: () => !ctx.__failed,
    failure: () => Boolean(ctx.__failed),
    cancelled: () => false,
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

// 00c FR-10 items 1-4 (approved 2026-12-21): the two crons, the three targets plus smoke_only,
// and the FR-1.1 target expression in place of `inputs.target || 'dev'`. Checks are the FR-1
// functions in the 00c step 5a section at the end of this file (each with negative controls).
describe('00b AC-7 regression.yml: nightly schedule, dispatch inputs and one lane (FR-7; 00c FR-1.1)', () => {
  test('on.schedule holds exactly two crons, "30 20 * * *" (02:00 IST the next day) and "30 21 * * 2,6" (03:00 IST on Wednesday and Sunday)', () => {
    assert.deepStrictEqual(cronProblems(readRepoFile(REGRESSION_YML)), []);
  });

  test('workflow_dispatch inputs: target a choice of exactly [dev, staging, prod], default dev; smoke_only a boolean, default false; prove_failure_email a boolean, default false', () => {
    assert.deepStrictEqual(inputProblems(readRepoFile(REGRESSION_YML)), []);
  });

  test("concurrency.group is exactly regression-${{ <FR-1.1 expression> }}, cancel-in-progress: false, under the N4 comment", () => {
    const text = readRepoFile(REGRESSION_YML);
    assert.deepStrictEqual(concurrencyProblems(text), []);
    assert.equal(n4Comment(text), N4_TEXT);
  });

  test('the regression job has timeout-minutes: 40', () => {
    const job = jobLines(readRepoFile(REGRESSION_YML), 'regression');
    const t = job.map((l) => /^ {4}timeout-minutes:\s*(\S+)\s*$/.exec(l)).filter(Boolean);
    assert.equal(t.length, 1, 'one job-level timeout-minutes');
    assert.equal(t[0][1], '40', 'timeout-minutes');
  });

  test('no target spelled any way but the FR-1.1 expression (env.TARGET, the concurrency group, the job name and everywhere else)', () => {
    assert.deepStrictEqual(targetSpellingProblems(readRepoFile(REGRESSION_YML)), []);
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
 * 00c FR-10 item 5 (FR-1.4): where secrets may appear in regression.yml. Returns the problems.
 * Every `secrets.` in the regression job is the whole value of a step env line in the one
 * selection-rule form; none at workflow or job level and none in prod-smoke; no PROD_; the
 * service key only in E2E tests and the two row-count steps; VITE_* only the URL and anon key in
 * Build; nothing in Find the Preview or in any step that runs npm run test:smoke. The parity URL
 * is paritySecretProblems' (below). Used on the real file, the FR-1 fixture and their mutations.
 */
const SELECT_RE = /^\$\{\{ \(env\.TARGET == 'dev' && secrets\.DEV_([A-Z0-9_]+)\) \|\| \(env\.TARGET == 'staging' && secrets\.STAGING_\1\) \|\| '' \}\}$/;
const SERVICE_KEY_STEPS = ['E2E tests', 'Row counts before', 'Row counts after and compare'];
function secretPlacementProblems(text) {
  const problems = [];
  const code = codeOnly(text);
  if (/PROD_/.test(text)) problems.push('PROD_ appears in regression.yml');
  const wf = topLevelLines(text, 'env') ?? [];
  if (wf.some((l) => /\bsecrets\./.test(l))) problems.push('a secret in the workflow-level env');
  for (const job of ['regression', 'prod-smoke']) {
    if (job === 'prod-smoke' && !/^ {2}prod-smoke:/m.test(text)) continue;
    const lines = jobLines(text, job);
    const stepsAt = lines.findIndex((l) => /^ {4}steps:\s*$/.test(l));
    const head = stepsAt >= 0 ? lines.slice(0, stepsAt) : lines;
    if (head.some((l) => !isBlankOrComment(l) && /\bsecrets\./.test(l))) problems.push(`a secret at job level in ${job}`);
  }
  if (/^ {2}prod-smoke:/m.test(text) && jobLines(text, 'prod-smoke').some((l) => !isBlankOrComment(l) && /\bsecrets\./.test(l))) {
    problems.push('a secret in the prod-smoke job');
  }
  const steps = stepBlocks(jobLines(text, 'regression'));
  const keySteps = new Set();
  for (const step of steps) {
    const name = stepName(step) ?? '(unnamed)';
    const env = childOf(step.split('\n'), 'env');
    const envLines = new Set(env ? env.lines : []);
    for (const l of step.split('\n')) {
      if (isBlankOrComment(l) || !/\bsecrets\./.test(l)) continue;
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*):\s*(.*?)\s*$/.exec(l);
      const sel = m && envLines.has(l) ? SELECT_RE.exec(unquote(m[2])) : null;
      if (!sel) { problems.push(`a secret outside the selection rule in step "${name}": ${l.trim()}`); continue; }
      const y = sel[1];
      if (y === 'SUPABASE_SECRET_KEY') {
        keySteps.add(name);
        if (!SERVICE_KEY_STEPS.includes(name)) problems.push(`the service key in step "${name}"`);
      }
      if (/^VITE_/.test(m[1]) && !(name === 'Build' && ((m[1] === 'VITE_SUPABASE_URL' && y === 'SUPABASE_URL') || (m[1] === 'VITE_SUPABASE_PUBLISHABLE_KEY' && y === 'SUPABASE_PUBLISHABLE_KEY')))) {
        problems.push(`${m[1]} reads secrets.*_${y} in step "${name}"`);
      }
      if (y === 'PARITY_DB_URL' && !runOf(step).includes('tests/parity/manifest.sql')) problems.push(`the parity URL in step "${name}"`);
    }
    if ((name === 'Find the Preview' || /\bnpm run test:smoke\b/.test(runOf(step))) && /\bsecrets\./.test(step)) problems.push(`step "${name}" reads a secret`);
  }
  if (!keySteps.has('E2E tests')) problems.push('the service key is not set in E2E tests');
  const inSteps = steps.reduce((n, st) => n + (codeOnly(st).match(/\bsecrets\./g) ?? []).length, 0);
  const inProd = /^ {2}prod-smoke:/m.test(text) ? (codeOnly(jobLines(text, 'prod-smoke').join('\n')).match(/\bsecrets\./g) ?? []).length : 0;
  const total = (code.match(/\bsecrets\./g) ?? []).length;
  if (total !== inSteps + inProd && !problems.length) problems.push('a secret outside the regression steps');
  return problems;
}

describe('00b AC-7 regression.yml: where secrets live (00c FR-1.4)', () => {
  // 00c FR-10 item 5 (approved 2026-12-21): the allowed set for the service key is {E2E tests,
  // Row counts before, Row counts after and compare}, for both targets' keys, in the one
  // selection-rule form. Negative controls: fr1Controls('secrets') in the step 5a section.
  test('every secret in the selection-rule form; the service key only in E2E tests and the two row-count steps; none at workflow or job level, in prod-smoke or as PROD_; VITE_* only the URL and anon key in Build', () => {
    assert.deepStrictEqual(secretPlacementProblems(readRepoFile(REGRESSION_YML)), []);
  });
});

describe('00b AC-7 regression.yml: summary and evidence (FR-7 step 9, FR-8, FR-3 N2c; 00c FR-1.3.14, 1.3.15)', () => {
  // 00c FR-10 item 7 (approved 2026-12-21): unchanged names and order, plus --hosted-json
  // web/test-results/hosted-rows.json (1a), and no --hosted-row on a staging smoke_only run (5a).
  // Read per kind of run: exactly one summary step runs, on the success and the failure path.
  test('one summary step runs on every kind of run, even after a failure; it passes the 14 --hosted-row names in FR-8 order and --hosted-json web/test-results/hosted-rows.json, except on staging smoke_only, which passes no --hosted-row', () => {
    assert.deepStrictEqual(summaryProblems(readRepoFile(REGRESSION_YML)), []);
  });

  // 00c FR-10 item 8 (approved 2026-12-21): evaluated per target; dev's names byte-identical.
  test('one upload step runs on every kind of run, if: always(), retention-days: 30, named regression-evidence-<target>[-smoke-only] on attempt 1 and …-attempt-<n> after (dev: regression-evidence-dev, regression-evidence-dev-attempt-<n>)', () => {
    assert.deepStrictEqual(uploadProblems(readRepoFile(REGRESSION_YML)), []);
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

// ---------------------------------------------------------------------------
// 00b S6a: the parity step (FR-7 step 6, FR-4 "Reference" and "Dev side"; plan 6c (a)-(c)).
// Red until the builder adds the step in 6c. Each check is a function returning its
// problems, so a self-check (green now) can prove it on a synthetic good step and flags
// each bad variant; the real-file cases then assert no problems on regression.yml.
//
// Behaviour is checked by running the step's own `run:` script under bash (as GitHub does:
// `bash --noprofile --norc -eo pipefail`) in a scratch copy of the paths it reads, with a
// fake `psql` first on PATH. The fake answers the reference URL, the dev URL it is given,
// and anything else (an empty or missing URL, which real psql would resolve from PG*
// variables and local defaults) with a "fallback" manifest, so a false green is visible.
// Nothing touches the network or a database. Made-up URLs on .test hosts only.
// ---------------------------------------------------------------------------

const PARITY_SECRET = 'secrets.DEV_PARITY_DB_URL';
const REFERENCE_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const PG_VARS = ['PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'DATABASE_URL'];
const FAKE_DEV_URL = 'postgresql://parity_reader.abcdefghijklmnopqrst:not-a-real-password@pooler.example.test:5432/postgres?sslmode=require';
// 00c FR-10 item 6 (approved 2026-12-21): staging twins. The staging URL is another made-up one;
// the decoys are what the other target's secret holds, which the fake psql answers with its
// "fallback" manifest, so a step that reads the wrong target's secret is caught.
const STAGING_PARITY_SECRET = 'secrets.STAGING_PARITY_DB_URL';
const PARITY_SECRETS = [PARITY_SECRET, STAGING_PARITY_SECRET];
const FAKE_STAGING_URL = 'postgresql://parity_reader.abcdefghijklmnopqrst:not-a-real-password@pooler.example.test:6543/postgres?sslmode=require';
const DECOY_URL = { dev: 'postgresql://decoy-dev:not-a-real-password@decoy.example.test:5432/postgres', staging: 'postgresql://decoy-staging:not-a-real-password@decoy.example.test:5432/postgres' };
const PARITY_SELECT = "${{ (env.TARGET == 'dev' && secrets.DEV_PARITY_DB_URL) || (env.TARGET == 'staging' && secrets.STAGING_PARITY_DB_URL) || '' }}";

/** The regression job's steps that read either target's parity URL. */
const parityDevSteps = (text) => stepBlocks(jobLines(text, 'regression')).filter((s) => PARITY_SECRETS.some((p) => s.includes(p)));

/**
 * FR-7 step 6 / 00b AC-7, widened by 00c FR-10 item 6 (FR-1.3.7, FR-1.4): both targets' parity
 * URLs only in the parity step's env, on one line in the selection-rule form.
 */
function paritySecretProblems(text) {
  const steps = parityDevSteps(text);
  if (steps.length === 0) return ['no step in the regression job reads secrets.DEV_PARITY_DB_URL or secrets.STAGING_PARITY_DB_URL (no parity step)'];
  const problems = [];
  if (steps.length > 1) problems.push(`the parity URL is read in ${steps.length} steps`);
  const step = steps[0];
  const env = childOf(step.split('\n'), 'env');
  const envLines = env ? env.lines : [];
  const sel = envLines.filter((l) => { const m = /^\s*[A-Za-z_][A-Za-z0-9_]*:\s*(.*?)\s*$/.exec(l); return m && unquote(m[1]) === PARITY_SELECT; });
  if (sel.length !== 1) problems.push(`the parity step env has ${sel.length} lines "<NAME>: ${PARITY_SELECT}" (expected 1)`);
  for (const secret of PARITY_SECRETS) {
    const inStep = step.split(secret).length - 1;
    const inEnv = envLines.join('\n').split(secret).length - 1;
    if (inStep !== inEnv) problems.push(`${secret} appears in the parity step outside its env`);
    const total = codeOnly(text).split(secret).length - 1;
    const inSteps = steps.reduce((n, s) => n + s.split(secret).length - 1, 0);
    if (total !== inSteps) problems.push(`${secret} appears outside the steps (workflow- or job-level)`);
  }
  const run = childOf(step.split('\n'), 'run');
  const runText = run ? [run.value, ...run.lines].join('\n') : '';
  if (!runText.includes('tests/parity/manifest.sql')) problems.push("the parity step's run does not mention tests/parity/manifest.sql");
  return problems;
}

/** Plan 6c (b): no PG* or DATABASE_URL at workflow or job level. */
function pgVarProblems(text) {
  const problems = [];
  const key = (l) => /^\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?\s*:/.exec(l)?.[1];
  const wf = topLevelLines(text, 'env') ?? [];
  for (const l of wf) if (!isBlankOrComment(l) && PG_VARS.includes(key(l))) problems.push(`${key(l)} in the workflow-level env`);
  const job = jobLines(text, 'regression');
  const at = job.findIndex((l) => /^ {4}env:\s*$/.test(l));
  if (at >= 0) {
    for (let i = at + 1; i < job.length && (isBlankOrComment(job[i]) || indentOf(job[i]) > 4); i++) {
      if (!isBlankOrComment(job[i]) && PG_VARS.includes(key(job[i]))) problems.push(`${key(job[i])} in the job-level env`);
    }
  }
  return problems;
}

/** FR-4 "Reference": a step writes reference.txt from manifest.sql with the full explicit URL. */
function referenceProblems(text) {
  const steps = stepBlocks(jobLines(text, 'regression'));
  const ref = steps.filter((s) => s.includes('reference.txt') && s.includes('tests/parity/manifest.sql'));
  if (ref.length === 0) return ['no step writes reference.txt from tests/parity/manifest.sql'];
  if (!ref.some((s) => s.includes(REFERENCE_URL))) return [`the reference psql does not use the full URL ${REFERENCE_URL}`];
  return [];
}

/** Plan 6a: the evidence upload includes web/test-results/parity/. */
function parityUploadProblems(text) {
  const uploads = stepBlocks(jobLines(text, 'regression')).filter((s) => /^\s*-?\s*uses:\s*actions\/upload-artifact@/m.test(s));
  if (uploads.length !== 1) return [`expected one upload-artifact step, found ${uploads.length}`];
  const withBlock = childOf(uploads[0].split('\n'), 'with');
  const pathBlock = withBlock && childOf(withBlock.lines, 'path');
  const paths = pathBlock ? [pathBlock.value, ...pathBlock.lines].map((l) => unquote(l)).filter((l) => l && l !== '|') : [];
  return paths.some((p) => p.startsWith('web/test-results/parity/')) ? [] : ['the upload path does not include web/test-results/parity/'];
}

/** The step's run script, dedented (a `|` block or a one-line value). */
function runScript(step) {
  const run = childOf(step.split('\n'), 'run');
  assert.ok(run, 'the parity step has no run:');
  if (!/^\|[-+]?$/.test(run.value)) return unquote(run.value);
  const body = run.lines.filter((l) => l.trim() !== '');
  const min = Math.min(...body.map(indentOf));
  return body.map((l) => l.slice(min)).join('\n') + '\n';
}

const FAKE_PSQL = `#!/bin/bash
{ printf '%s\\n' "$@"; printf '%s\\n' '--end--'; } >> "$FAKE_PSQL_LOG"
for a in "$@"; do [ "$a" = --version ] && { echo "psql (PostgreSQL) 17.0"; exit 0; }; done
for a in "$@"; do case "$a" in *"$FAKE_REFERENCE_URL"*) echo "relation reference kind=r owner=postgres rls=t force=f"; exit 0;; esac; done
if [ -n "$FAKE_DEV_URL" ]; then
  for a in "$@"; do case "$a" in *"$FAKE_DEV_URL"*)
    if [ "$FAKE_DEV_MODE" = ok ]; then echo "relation dev kind=r owner=postgres rls=t force=f"; exit 0; fi
    if [ "$FAKE_DEV_MODE" = fail-hosted ]; then
      echo "psql: error: connection to server at \\"aws-0-ap-south-1.pooler.supabase.com\\" (192.0.2.10), port 5432 failed: FATAL:  password authentication failed for user \\"parity_reader.abcdefghijklmnopqrst\\"" >&2
      echo "connection to server at \\"db.abcdefghijklmnopqrst.supabase.co\\" (2001:db8::5), port 5432 failed: Network is unreachable" >&2
      exit 2
    fi
    echo "relation partial kind=r owner=postgres rls=t force=f"
    echo "psql: error: connection to server at \\"pooler.example.test\\" (192.0.2.1), port 5432 failed: FATAL:  password authentication failed for user \\"parity_reader\\"" >&2
    echo "while connecting with $FAKE_DEV_URL" >&2
    exit 2;;
  esac; done
fi
echo "relation fallback kind=r owner=postgres rls=t force=f"
`;

/**
 * Runs the step's run script with the target's parity URL = devUrl and the fake psql.
 * mode: 'ok' (the URL answers a manifest) or 'fail' (exit 2, the URL in stderr).
 * target (00c FR-10 item 6): 'dev' (default) or 'staging'. The step's env is rendered as GitHub
 * would, with env.TARGET = target, the target's parity secret = devUrl, the other target's
 * parity secret = its decoy and every other secret empty. It reads <target>.txt and
 * <target>.error.txt, and lists any other file the step wrote (`extra`).
 */
function runParityStep(step, devUrl, mode, target = 'dev') {
  const root = mkdtempSync(join(tmpdir(), 'parity-step-'));
  try {
    mkdirSync(join(root, 'supabase', 'migrations'), { recursive: true });
    writeFileSync(join(root, 'supabase', 'migrations', '20261128000001_example.sql'), 'select 1;\n');
    mkdirSync(join(root, 'tests', 'parity'), { recursive: true });
    writeFileSync(join(root, 'tests', 'parity', 'manifest.sql'), 'select 1;\n');
    mkdirSync(join(root, 'web'), { recursive: true });
    // 00c FR-10 item 6 (mask-error half): the step may pipe psql's stderr through
    // scripts/mask-error.mjs (FR-4 N3), so the scratch copy carries it when it exists.
    if (existsSync(join(REPO, MASK_SCRIPT))) {
      mkdirSync(join(root, 'scripts'), { recursive: true });
      writeFileSync(join(root, MASK_SCRIPT), readFileSync(join(REPO, MASK_SCRIPT)));
    }
    const bin = join(root, '.bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'psql'), FAKE_PSQL);
    chmodSync(join(bin, 'psql'), 0o755);
    const log = join(root, '.psql-calls');
    writeFileSync(log, '');
    const other = target === 'dev' ? 'staging' : 'dev';
    const secrets = new Proxy({ [`${target.toUpperCase()}_PARITY_DB_URL`]: devUrl, [`${other.toUpperCase()}_PARITY_DB_URL`]: DECOY_URL[other] }, { get: (o, k) => (k in o ? o[k] : '') });
    const ctx = { inputs: {}, github: { workspace: root, run_attempt: '1' }, env: { TARGET: target }, runner: { temp: root }, secrets };
    const env = {
      PATH: `${bin}:${process.env.PATH}`, HOME: root, LANG: 'C.UTF-8', TMPDIR: root,
      GITHUB_WORKSPACE: root, RUNNER_TEMP: root, TARGET: target,
      FAKE_PSQL_LOG: log, FAKE_REFERENCE_URL: REFERENCE_URL, FAKE_DEV_URL: devUrl, FAKE_DEV_MODE: mode,
    };
    const stepEnv = childOf(step.split('\n'), 'env');
    for (const l of stepEnv ? stepEnv.lines : []) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*):\s*(.*?)\s*$/.exec(l);
      if (!m) continue;
      try { env[m[1]] = ghRender(m[2], ctx); } catch { env[m[1]] = unquote(m[2]); }
    }
    const wd = stepValue(step, 'working-directory');
    const cwd = wd ? join(root, ghRender(wd, ctx)) : root;
    mkdirSync(cwd, { recursive: true });
    const script = join(root, '.step.sh');
    writeFileSync(script, ghRender(runScript(step), ctx));
    const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', script], { cwd, env, encoding: 'utf8', timeout: 8_000 });
    const dir = join(root, 'web', 'test-results', 'parity');
    const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null);
    const calls = readFileSync(log, 'utf8').split('--end--\n').filter((c) => c !== '').map((c) => c.replace(/\n$/, '').split('\n'));
    const known = new Set(['files.txt', 'reference.txt', `${target}.txt`, `${target}.error.txt`]);
    const extra = existsSync(dir) ? readdirSync(dir).filter((f) => !known.has(f)).sort() : [];
    return {
      status: r.status, output: `${r.stdout ?? ''}${r.stderr ?? ''}`, calls,
      devTxt: read(`${target}.txt`), devError: read(`${target}.error.txt`), extra,
      continueOnError: unquote(stepValue(step, 'continue-on-error') ?? '') === 'true',
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Plan 6c (a): an empty DEV_PARITY_DB_URL writes dev.error.txt and never runs psql on dev (00c: and the staging twin). */
function emptySecretProblems(step, target = 'dev') {
  const r = runParityStep(step, '', 'ok', target);
  const problems = [];
  const S = `${target.toUpperCase()}_PARITY_DB_URL`;
  if (r.status !== 0 && !r.continueOnError) problems.push(`the step exits ${r.status} with an empty ${S} (it must continue): ${r.output.trim().slice(0, 300)}`);
  if (r.devError === null) problems.push(`no ${target}.error.txt with an empty ${S}`);
  else if (r.devError.trim() !== `${S} is not set`) problems.push(`${target}.error.txt is "${r.devError.trim()}", not "${S} is not set"`);
  if (r.devTxt !== null) problems.push(`${target}.txt was written with an empty ${S}: "${r.devTxt.trim()}"`);
  if (r.extra.length) problems.push(`the step also wrote ${r.extra.join(', ')} (only ${target}.txt or ${target}.error.txt)`);
  const fallback = r.calls.filter((c) => !c.includes('--version') && !c.some((a) => a.includes(REFERENCE_URL)));
  if (fallback.length) problems.push(`psql ran without an explicit URL (it would read PG* variables or local defaults): psql ${fallback[0].map((a) => JSON.stringify(a)).join(' ')}`);
  return problems;
}

/** Plan 6c (c): psql -X -v ON_ERROR_STOP=1 into a temp file; dev.txt only on exit 0; stderr URL-stripped (00c: and the staging twin). */
function devRunProblems(step, target = 'dev') {
  const problems = [];
  const url = target === 'dev' ? FAKE_DEV_URL : FAKE_STAGING_URL;
  const S = `${target.toUpperCase()}_PARITY_DB_URL`;
  const ok = runParityStep(step, url, 'ok', target);
  if (ok.status !== 0 && !ok.continueOnError) problems.push(`success: the step exits ${ok.status}`);
  if (ok.devTxt !== 'relation dev kind=r owner=postgres rls=t force=f\n') problems.push(`success: ${target}.txt is ${JSON.stringify(ok.devTxt)}, not the ${target} manifest`);
  if (ok.devError !== null) problems.push(`success: ${target}.error.txt was written`);
  if (ok.extra.length) problems.push(`success: the step also wrote ${ok.extra.join(', ')}`);
  const devCall = ok.calls.find((c) => c.some((a) => a.includes(url)));
  if (!devCall) problems.push(`success: psql never ran with ${S}`);
  else {
    if (!devCall.includes('-X')) problems.push(`the ${target} psql has no -X`);
    if (!devCall.join(' ').includes('ON_ERROR_STOP=1')) problems.push(`the ${target} psql has no ON_ERROR_STOP=1`);
    if (!devCall.some((a) => a.endsWith('tests/parity/manifest.sql'))) problems.push(`the ${target} psql does not run tests/parity/manifest.sql`);
  }
  const bad = runParityStep(step, url, 'fail', target);
  if (bad.status !== 0 && !bad.continueOnError) problems.push(`failure: the step exits ${bad.status} (it must continue)`);
  if (bad.devTxt !== null) problems.push(`failure: ${target}.txt was written (${JSON.stringify(bad.devTxt)}); it must be moved into place only on exit 0`);
  if (bad.devError === null) problems.push(`failure: no ${target}.error.txt`);
  else {
    if (!bad.devError.includes('password authentication failed')) problems.push(`failure: ${target}.error.txt lacks psql's error: ${JSON.stringify(bad.devError)}`);
    for (const f of ['postgres://', 'postgresql://', 'not-a-real-password']) {
      if (bad.devError.toLowerCase().includes(f)) problems.push(`failure: ${target}.error.txt contains "${f}"`);
    }
    if (!bad.devError.includes('<url removed>')) problems.push(`failure: ${target}.error.txt does not say <url removed> where the URL was`);
  }
  if (bad.extra.length) problems.push(`failure: the step also wrote ${bad.extra.join(', ')}`);
  return problems;
}

/**
 * A parity step written as plan 6c describes it, for the self-checks only. 00c FR-10 item 6: in
 * the FR-1.4 selection-rule form, writing <target>.txt and <target>.error.txt (same line layout
 * as 00b's, so the self-checks' line indices hold). The inline sed stays: 1a's N3 self-check
 * proves the mask checks flag it.
 */
const GOOD_STEP = [
  '      - name: Parity manifests',
  '        env:',
  `          PARITY_DB_URL: ${PARITY_SELECT}`,
  '        run: |',
  '          mkdir -p web/test-results/parity',
  "          ls supabase/migrations/*.sql | sed -E 's#.*/([0-9]+)_.*#\\1#' > web/test-results/parity/files.txt",
  `          psql -X -v ON_ERROR_STOP=1 -At ${REFERENCE_URL} -f tests/parity/manifest.sql > web/test-results/parity/reference.txt`,
  '          if [ -z "$PARITY_DB_URL" ]; then',
  '            echo "$(echo "$TARGET" | tr a-z A-Z)_PARITY_DB_URL is not set" > "web/test-results/parity/$TARGET.error.txt"',
  '            exit 0',
  '          fi',
  '          tmp=$(mktemp)',
  '          if psql -X -v ON_ERROR_STOP=1 -At "$PARITY_DB_URL" -f tests/parity/manifest.sql > "$tmp" 2> "$tmp.err"; then',
  '            mv "$tmp" "web/test-results/parity/$TARGET.txt"',
  '          else',
  "            sed -E 's#postgres(ql)?://[^[:space:]]*#<url removed>#g' \"$tmp.err\" > \"web/test-results/parity/$TARGET.error.txt\"",
  '          fi',
];

/** regression.yml with `stepLines` inserted before the Build step. */
function withStep(text, stepLines) {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((l) => /^\s*- name: Build\s*$/.test(l));
  assert.ok(at > 0, 'mutation anchor "- name: Build" found in regression.yml');
  return [...lines.slice(0, at), ...stepLines, '', ...lines.slice(at)].join('\n');
}
const onlyStep = (text) => {
  const s = parityDevSteps(text);
  assert.equal(s.length, 1, 'the synthetic parity step is found');
  return s[0];
};
const replaceLine = (lines, from, to) => {
  const i = lines.findIndex((l) => l.includes(from));
  assert.ok(i >= 0, `self-check anchor "${from}"`);
  return [...lines.slice(0, i), ...[].concat(to), ...lines.slice(i + 1)];
};

describe('00b S6a regression.yml: the parity step (FR-7 step 6; plan 6c a-c; 00c FR-10 item 6)', () => {
  test('DEV_PARITY_DB_URL and STAGING_PARITY_DB_URL only in the parity step env, in the selection-rule form; no secret at workflow or job level', () => {
    const text = readRepoFile(REGRESSION_YML);
    assert.deepStrictEqual(paritySecretProblems(text), []);
    assert.deepStrictEqual(secretPlacementProblems(text), []);
  });

  test('an empty DEV_PARITY_DB_URL writes dev.error.txt = "DEV_PARITY_DB_URL is not set" and skips psql on dev', () => {
    const steps = parityDevSteps(readRepoFile(REGRESSION_YML));
    assert.equal(steps.length, 1, `exactly one step reads secrets.DEV_PARITY_DB_URL (found ${steps.length}: regression.yml has no parity step)`);
    assert.deepStrictEqual(emptySecretProblems(steps[0]), []);
  });

  test('dev psql: -X and ON_ERROR_STOP=1 into a temp file, dev.txt only on exit 0, failure text in dev.error.txt with every URL removed', () => {
    const steps = parityDevSteps(readRepoFile(REGRESSION_YML));
    assert.equal(steps.length, 1, `exactly one step reads secrets.DEV_PARITY_DB_URL (found ${steps.length}: regression.yml has no parity step)`);
    assert.deepStrictEqual(devRunProblems(steps[0]), []);
  });

  test('staging twin: an empty STAGING_PARITY_DB_URL writes staging.error.txt = "STAGING_PARITY_DB_URL is not set", skips psql, and writes no dev file', () => {
    const steps = parityDevSteps(readRepoFile(REGRESSION_YML));
    assert.equal(steps.length, 1, `exactly one parity step (found ${steps.length})`);
    assert.deepStrictEqual(emptySecretProblems(steps[0], 'staging'), []);
  });

  test('staging twin: psql -X and ON_ERROR_STOP=1 on the staging URL, staging.txt only on exit 0, masked failure text in staging.error.txt, no dev file', () => {
    const steps = parityDevSteps(readRepoFile(REGRESSION_YML));
    assert.equal(steps.length, 1, `exactly one parity step (found ${steps.length})`);
    assert.deepStrictEqual(devRunProblems(steps[0], 'staging'), []);
  });

  test('no PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE or DATABASE_URL at workflow or job level; the reference uses its full explicit URL', () => {
    const text = readRepoFile(REGRESSION_YML);
    assert.deepStrictEqual([...pgVarProblems(text), ...referenceProblems(text)], []);
  });

  test('the evidence upload includes web/test-results/parity/', () => {
    // Green on arrival: 4c already lists web/test-results/parity/*.txt. Non-vacuity in the self-check.
    assert.deepStrictEqual(parityUploadProblems(readRepoFile(REGRESSION_YML)), []);
  });
});

/**
 * regression.yml with every parity step removed from the regression job: each step that
 * reads secrets.DEV_PARITY_DB_URL or writes reference.txt from tests/parity/manifest.sql.
 * The self-checks insert GOOD_STEP into this base, so they don't depend on whether (or how)
 * the real file has a parity step. Blank and comment lines after a removed step are kept
 * (they belong to the next step). Every other line is kept byte for byte.
 */
function withoutParitySteps(text) {
  const lines = text.split(/\r?\n/);
  const job = lines.findIndex((l) => l === '  regression:' || l.startsWith('  regression: '));
  assert.ok(job >= 0, 'self-check base: job "regression" found');
  let jobEnd = job + 1;
  while (jobEnd < lines.length && (isBlankOrComment(lines[jobEnd]) || indentOf(lines[jobEnd]) > 2)) jobEnd++;
  const stepsAt = lines.findIndex((l, i) => i > job && i < jobEnd && /^\s*steps:\s*$/.test(l));
  assert.ok(stepsAt > 0, 'self-check base: the regression job has steps:');
  const starts = [];
  let d = -1;
  for (let i = stepsAt + 1; i < jobEnd; i++) {
    const l = lines[i];
    if (isBlankOrComment(l)) continue;
    if (d < 0) d = indentOf(l);
    if (indentOf(l) < d) break;
    if (indentOf(l) === d && /^\s*- /.test(l)) starts.push(i);
  }
  assert.ok(starts.length > 0, 'self-check base: the regression job has steps');
  const drop = new Set();
  starts.forEach((s, k) => {
    let end = k + 1 < starts.length ? starts[k + 1] : jobEnd;
    while (end > s + 1 && isBlankOrComment(lines[end - 1])) end--;
    const block = lines.slice(s, end).join('\n');
    const isParity = block.includes(PARITY_SECRET) || (block.includes('reference.txt') && block.includes('tests/parity/manifest.sql'));
    if (isParity) for (let i = s; i < end; i++) drop.add(i);
  });
  return lines.filter((_, i) => !drop.has(i)).join('\n');
}

describe('00b S6a parity-step checks (self-check on synthetic steps)', () => {
  // Green on purpose: proves each check above accepts a step written as plan 6c says and
  // flags each bad variant, so the real-file cases are red only for want of the step.
  // The base is the real regression.yml with its parity step (if any) removed, so the
  // checks below see exactly one parity step: the synthetic one they insert.
  // 00c FR-10 item 6: the base is the FR-1 fixture (tests/hooks/fixtures/regression-fr1.yml)
  // with its parity step removed, so the self-checks hold before and after step 5d rewrites the
  // real file. The first case still proves withoutParitySteps on the real regression.yml.
  const baseOf = (text) => {
    const base = withoutParitySteps(text);
    assert.deepStrictEqual(parityDevSteps(base), [], 'self-check base: no step reads a parity secret');
    assert.deepStrictEqual(referenceProblems(base), ['no step writes reference.txt from tests/parity/manifest.sql'], 'self-check base: no reference step');
    return base;
  };
  const real = () => baseOf(readRepoFile(FR1_FIXTURE));

  test('the self-check base removes only the parity step from the real regression.yml', () => {
    const text = readRepoFile(REGRESSION_YML);
    const base = baseOf(text);
    const tl = text.split(/\r?\n/);
    const bl = base.split('\n');
    // At most one contiguous block is removed; everything before and after it is unchanged.
    let i = 0;
    while (i < bl.length && tl[i] === bl[i]) i++;
    const k = tl.length - bl.length;
    assert.ok(k >= 0, 'the base is not longer than the real file');
    assert.deepStrictEqual(tl.slice(i + k), bl.slice(i), 'only one contiguous block is removed');
    const removed = tl.slice(i, i + k);
    // Every other step is still there, in order.
    const names = (t) => t.split(/\r?\n/).filter((l) => /^\s*- name:/.test(l)).map((l) => l.trim());
    assert.deepStrictEqual(names(base), names(text).filter((n) => n !== '- name: Parity manifests'));
    // Whatever was removed is one step block: it starts with its - name: line and reads the secret.
    if (removed.length) {
      assert.equal(removed[0].trim(), '- name: Parity manifests');
      assert.equal(removed.filter((l) => /^\s*- /.test(l)).length, 1, 'exactly one step block is removed');
      assert.ok(removed.some((l) => l.includes(PARITY_SECRET)), 'the removed block reads the secret');
    }
    // A text that already has no parity step is returned unchanged.
    assert.equal(withoutParitySteps(base), base);
    // GOOD_STEP inserted into the base is removed again, leaving the base (plus the blank separator).
    assert.equal(withoutParitySteps(withStep(base, GOOD_STEP)), withStep(base, []));
  });

  test('a step written as plan 6c says passes every check', () => {
    const text = withStep(real(), GOOD_STEP);
    assert.deepStrictEqual(paritySecretProblems(text), []);
    assert.deepStrictEqual(secretPlacementProblems(text), []);
    assert.deepStrictEqual(pgVarProblems(text), []);
    assert.deepStrictEqual(referenceProblems(text), []);
    assert.deepStrictEqual(emptySecretProblems(onlyStep(text)), []);
    assert.deepStrictEqual(devRunProblems(onlyStep(text)), []);
    assert.deepStrictEqual(emptySecretProblems(onlyStep(text), 'staging'), []);
    assert.deepStrictEqual(devRunProblems(onlyStep(text), 'staging'), []);
  });

  test("staging twins: a step that reads dev's URL or writes dev.txt on staging is flagged; dev keeps its exact names", () => {
    const devOnly = replaceLine(GOOD_STEP, 'PARITY_DB_URL: ${{', '          PARITY_DB_URL: ${{ secrets.DEV_PARITY_DB_URL }}');
    assert.notDeepStrictEqual(devRunProblems(onlyStep(withStep(real(), devOnly)), 'staging'), [], "dev's URL read on staging");
    const fixedNames = GOOD_STEP.map((l) => l.replace('"web/test-results/parity/$TARGET.txt"', 'web/test-results/parity/dev.txt').replace('"web/test-results/parity/$TARGET.error.txt"', 'web/test-results/parity/dev.error.txt').replace('\\"web/test-results/parity/$TARGET.error.txt\\"', 'web/test-results/parity/dev.error.txt'));
    assert.notDeepStrictEqual(fixedNames, GOOD_STEP, 'self-check anchor: the file names changed');
    assert.deepStrictEqual(devRunProblems(onlyStep(withStep(real(), fixedNames))), [], 'dev.txt names pass on dev');
    assert.ok(emptySecretProblems(onlyStep(withStep(real(), fixedNames)), 'staging').some((p) => p.startsWith('no staging.error.txt') || p.includes('also wrote')), 'dev file names flagged on staging (empty)');
    assert.ok(devRunProblems(onlyStep(withStep(real(), fixedNames)), 'staging').some((p) => p.includes('staging.txt is') || p.includes('also wrote')), 'dev file names flagged on staging (run)');
    const devText = replaceLine(GOOD_STEP, '_PARITY_DB_URL is not set', '            echo "DEV_PARITY_DB_URL is not set" > "web/test-results/parity/$TARGET.error.txt"');
    assert.ok(emptySecretProblems(onlyStep(withStep(real(), devText)), 'staging').some((p) => p.includes('not "STAGING_PARITY_DB_URL is not set"')), "dev's message on staging is flagged");
  });

  test('secret placement: the secret also in E2E tests, at job level, inline in run, or in two steps is flagged', () => {
    const text = real();
    const lines = withStep(text, GOOD_STEP).split('\n');
    const e2eEnv = lines.findIndex((l, i) => i > lines.findIndex((x) => /- name: E2E tests\s*$/.test(x)) && /^\s+env:\s*$/.test(l));
    assert.ok(e2eEnv > 0, 'mutation anchor: the E2E tests env');
    const jobAt = lines.findIndex((l) => /^ {2}regression:\s*$/.test(l));
    const insert = (at, add) => [...lines.slice(0, at + 1), ...add, ...lines.slice(at + 1)].join('\n');
    const mutations = {
      'also in E2E tests env': insert(e2eEnv, ['          DEV_PARITY_DB_URL: ${{ secrets.DEV_PARITY_DB_URL }}']),
      'job-level env': insert(jobAt, ['    env:', '      DEV_PARITY_DB_URL: ${{ secrets.DEV_PARITY_DB_URL }}']),
      'workflow-level env': ['env:', '  DEV_PARITY_DB_URL: ${{ secrets.DEV_PARITY_DB_URL }}', ...lines].join('\n'),
      'inline in run': replaceLine(lines, 'if psql -X', '          if psql -X -v ON_ERROR_STOP=1 -At "${{ secrets.DEV_PARITY_DB_URL }}" -f tests/parity/manifest.sql > "$tmp" 2> "$tmp.err"; then').join('\n'),
      'two steps': withStep(withStep(text, GOOD_STEP), GOOD_STEP.map((l) => l.replace('Parity manifests', 'Parity again'))),
      'no step at all': text,
    };
    for (const [name, mutated] of Object.entries(mutations)) {
      assert.notDeepStrictEqual(paritySecretProblems(mutated), [], `negative control "${name}" was not flagged`);
    }
  });

  test('PG* variables and the reference URL: job- or workflow-level PG* and a reference without the full URL are flagged', () => {
    const text = withStep(real(), GOOD_STEP);
    const lines = text.split('\n');
    const jobAt = lines.findIndex((l) => /^ {2}regression:\s*$/.test(l));
    const jobEnv = (k) => [...lines.slice(0, jobAt + 1), '    env:', `      ${k}: x`, ...lines.slice(jobAt + 1)].join('\n');
    for (const k of PG_VARS) {
      assert.deepStrictEqual(pgVarProblems(jobEnv(k)), [`${k} in the job-level env`], `job-level ${k}`);
      assert.deepStrictEqual(pgVarProblems(text.replace(/^env:\s*$/m, `env:\n  ${k}: x`)), [`${k} in the workflow-level env`], `workflow-level ${k}`);
    }
    const noUrl = replaceLine(GOOD_STEP, REFERENCE_URL, '          psql -X -v ON_ERROR_STOP=1 -At -h 127.0.0.1 -p 54322 -U postgres -f tests/parity/manifest.sql > web/test-results/parity/reference.txt');
    assert.notDeepStrictEqual(referenceProblems(withStep(real(), noUrl)), [], 'a reference psql without the full URL is flagged');
    assert.notDeepStrictEqual(referenceProblems(real()), [], 'no reference step is flagged');
  });

  test('behaviour: no empty check, a direct > dev.txt, unstripped stderr and a failing exit are each flagged', () => {
    // GOOD_STEP lines 7-10 are the empty-secret if-block; line 9 is its `exit 0`.
    assert.match(GOOD_STEP[7], /-z "\$PARITY_DB_URL"/, 'self-check anchor: the empty check');
    assert.match(GOOD_STEP[9], /^\s+exit 0$/, 'self-check anchor: exit 0');
    const noEmpty = [...GOOD_STEP.slice(0, 7), ...GOOD_STEP.slice(11)];
    assert.ok(emptySecretProblems(onlyStep(withStep(real(), noEmpty))).some((p) => p.startsWith('psql ran without an explicit URL')), 'psql "" is flagged');
    const direct = replaceLine(GOOD_STEP, 'if psql -X', '          if psql -X -v ON_ERROR_STOP=1 -At "$PARITY_DB_URL" -f tests/parity/manifest.sql > "web/test-results/parity/$TARGET.txt" 2> "$tmp.err"; then');
    const directStep = replaceLine(direct, 'mv "$tmp"', '            true');
    assert.ok(devRunProblems(onlyStep(withStep(real(), directStep))).some((p) => p.startsWith('failure: dev.txt was written')), 'a direct > dev.txt is flagged');
    const unstripped = replaceLine(GOOD_STEP, '<url removed>', '            cp "$tmp.err" "web/test-results/parity/$TARGET.error.txt"');
    assert.ok(devRunProblems(onlyStep(withStep(real(), unstripped))).some((p) => p.includes('contains "postgresql://"')), 'an unstripped URL is flagged');
    const noX = replaceLine(GOOD_STEP, 'if psql -X', '          if psql -At "$PARITY_DB_URL" -f tests/parity/manifest.sql > "$tmp" 2> "$tmp.err"; then');
    const p = devRunProblems(onlyStep(withStep(real(), noX)));
    assert.ok(p.includes('the dev psql has no -X') && p.includes('the dev psql has no ON_ERROR_STOP=1'), 'missing -X and ON_ERROR_STOP=1 are flagged');
    const failing = [...GOOD_STEP.slice(0, 9), '            exit 1', ...GOOD_STEP.slice(10)];
    assert.ok(emptySecretProblems(onlyStep(withStep(real(), failing))).some((x) => x.startsWith('the step exits 1')), 'a failing exit is flagged');
  });

  test('upload: dropping web/test-results/parity/ from the upload path is flagged', () => {
    const text = real();
    const mutated = text.split('\n').filter((l) => !l.includes('web/test-results/parity/')).join('\n');
    assert.notEqual(mutated, text, 'mutation anchor found');
    assert.deepStrictEqual(parityUploadProblems(mutated), ['the upload path does not include web/test-results/parity/']);
  });
});

// ---------------------------------------------------------------------------
// 00c G1 nightly hardening (step 1a; spec FR-4 N1, N3, N4, N7, N8; FR-1.3.2, FR-1.3.16).
// Each check is a function returning its problems, run on the real workflows (red until
// step 1b) and, as negative controls, on mutated copies (green now), as 00b did.
// Phase-aware: the gate's `if` must be exactly always() while regression.yml has no smoke_only
// input, and always() && <not smoke_only> once it has one (step 5), so step 5 never rewrites
// a 1a assertion.
// ---------------------------------------------------------------------------
const CI_YML = join(WORKFLOW_DIR, 'ci.yml');
const MASK_SCRIPT = join('scripts', 'mask-error.mjs');
const HOSTED_ROWS_JSON = 'web/test-results/hosted-rows.json';
const GATE_RUN = `node scripts/hosted-gate.mjs --file ${HOSTED_ROWS_JSON} --expect ${HOSTED_ROW_NAMES.length}`;
const N4_TEXT = 'One run per target at a time. A run started while another is running waits. Only one run can wait per target: a newer waiting run replaces (cancels) an older waiting one.';
const RESERVE = 'sudo sysctl -w net.ipv4.ip_local_reserved_ports=54320-54329';
const N7_ACTIONS = ['actions/checkout', 'actions/setup-node', 'actions/cache', 'actions/upload-artifact', 'actions/download-artifact', 'dorny/paths-filter', 'supabase/setup-cli'];
const START_EXCLUDED = ['studio', 'imgproxy', 'storage-api', 'realtime', 'logflare', 'vector', 'supavisor', 'postgres-meta'];

/** { file name: text } for every workflow. */
function workflowTexts() {
  return Object.fromEntries(workflowFiles().map((f) => [f, readRepoFile(join(WORKFLOW_DIR, f))]));
}

/** FR-4 N7: every `uses:` is owner/repo@<40-hex>  # vX.Y.Z, and one SHA (and tag) per action. */
function pinProblems(texts) {
  const problems = [];
  const actions = new Map(); // action → Set of "sha  # vX.Y.Z" (well-shaped pins only)
  const seen = new Set(); // every action used, pinned or not
  for (const [f, text] of Object.entries(texts)) {
    text.split(/\r?\n/).forEach((l, i) => {
      if (l.trim().startsWith('#') || !/^\s*(?:-\s+)?uses:/.test(l)) return;
      const ref = /^\s*(?:-\s+)?uses:\s*(['"]?)([^\s'"#]+)\1/.exec(l)?.[2] ?? '';
      if (ref.startsWith('./')) return;
      seen.add(ref.split('@')[0]);
      const m = /^\s*(?:-\s+)?uses:\s*([\w.-]+\/[\w.-]+(?:\/[\w./-]+)?)@([0-9a-f]{40}) {2}# (v\d+\.\d+\.\d+)$/.exec(l);
      if (!m) { problems.push(`${f}:${i + 1} not owner/repo@<40-hex>  # vX.Y.Z: ${l.trim()}`); return; }
      if (!actions.has(m[1])) actions.set(m[1], new Set());
      actions.get(m[1]).add(`${m[2]}  # ${m[3]}`);
    });
  }
  for (const [a, pins] of actions) if (pins.size > 1) problems.push(`${a} has ${pins.size} different pins: ${[...pins].join(' ; ')}`);
  return { problems, actions, seen };
}

/** FR-4 N4: the comment lines directly above the top-level `concurrency:`, joined. */
function n4Comment(text) {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((l) => /^concurrency:\s*$/.test(l));
  if (at < 0) return null;
  const out = [];
  for (let i = at - 1; i >= 0 && lines[i].startsWith('#'); i--) out.unshift(lines[i].replace(/^#\s?/, '').trim());
  return out.join(' ');
}

/** The run text of a step (a `|` block dedented, or a one-line value). */
function runOf(step) {
  const run = childOf(step.split('\n'), 'run');
  if (!run) return '';
  if (!/^[|>][-+]?$/.test(run.value)) return unquote(run.value);
  const body = run.lines.filter((l) => l.trim() !== '');
  const min = Math.min(...body.map(indentOf));
  return body.map((l) => l.slice(min)).join('\n');
}

const BG_START = /(^|[;&|(]|\bthen|\bdo)\s*supabase start(\s|$)/m;
const isBackgroundStart = (step) => BG_START.test(runOf(step)) && /"\$RUNNER_TEMP\/supabase-start\.exit"/.test(runOf(step));
const isNpmCi = (step) => /^npm ci\b/m.test(runOf(step));
const isCheckout = (step) => /^\s*-?\s*uses:\s*actions\/checkout@/m.test(step);

/** FR-4 N8 (a) / FR-1.3.2: the reserve step in `job` is step number `index`, before the start, checkout and npm ci. */
function reserveProblems(text, job, index) {
  const steps = stepBlocks(jobLines(text, job));
  const problems = [];
  const at = steps.map((s, i) => (s.includes('ip_local_reserved_ports') ? i : -1)).filter((i) => i >= 0);
  if (at.length !== 1) return [`${job}: ${at.length} steps touch ip_local_reserved_ports (expected exactly 1, the reserve step)`];
  const step = steps[at[0]];
  if (at[0] !== index) problems.push(`${job}: the reserve step is step ${at[0] + 1}, expected step ${index + 1}`);
  const run = runOf(step).split('\n').map((l) => l.trim());
  if (!run.includes(RESERVE)) problems.push(`${job}: the reserve step does not run exactly "${RESERVE}"`);
  const reads = run.some((l) => /^(sudo\s+)?sysctl\s+(-n\s+)?net\.ipv4\.ip_local_reserved_ports$/.test(l) || /^(sudo\s+)?cat\s+\/proc\/sys\/net\/ipv4\/ip_local_reserved_ports$/.test(l));
  if (!reads) problems.push(`${job}: the reserve step does not print the value back (sysctl net.ipv4.ip_local_reserved_ports)`);
  if (/\bsecrets\./.test(step)) problems.push(`${job}: the reserve step reads a secret`);
  if (/^\s*-?\s*uses:/m.test(step)) problems.push(`${job}: the reserve step is an action, not a run step`);
  for (const [what, pred] of [['the background supabase start', isBackgroundStart], ['actions/checkout', isCheckout], ['npm ci', isNpmCi]]) {
    const i = steps.findIndex(pred);
    if (i < 0) problems.push(`${job}: no ${what} step`);
    else if (i < at[0]) problems.push(`${job}: ${what} (step ${i + 1}) comes before the reserve step (step ${at[0] + 1})`);
  }
  return problems;
}

/** FR-4 N8 (b), (c): the -x list of every start in the background block, and the retry. */
function startProblems(text, job, excluded) {
  const steps = stepBlocks(jobLines(text, job)).filter(isBackgroundStart);
  if (steps.length !== 1) return [`${job}: ${steps.length} background supabase start steps (expected 1)`];
  const run = runOf(steps[0]);
  const problems = [];
  const lists = [...run.matchAll(/-x\s+([\w,-]+)/g)].map((m) => m[1].split(',').sort().join(','));
  const want = [...excluded].sort().join(',');
  if (lists.length === 0) problems.push(`${job}: supabase start has no -x list`);
  for (const l of lists) if (l !== want) problems.push(`${job}: -x ${l}, expected exactly ${want}`);
  if (!run.includes('address already in use')) problems.push(`${job}: the background start has no "address already in use" retry`);
  if (!/(^|[;&|(]|\bthen|\bdo)\s*supabase stop --no-backup(\s|$)/m.test(run)) problems.push(`${job}: the background start never runs "supabase stop --no-backup"`);
  return problems;
}

/** FR-1.3.16 / FR-4 N1: the Hosted-row gate is the regression job's last step. */
function gateProblems(text) {
  const steps = stepBlocks(jobLines(text, 'regression'));
  const gates = steps.filter((s) => s.includes('scripts/hosted-gate.mjs'));
  if (gates.length !== 1) return [`${gates.length} steps run scripts/hosted-gate.mjs (expected 1)`];
  const gate = gates[0];
  const problems = [];
  if (steps[steps.length - 1] !== gate) problems.push('the Hosted-row gate is not the last step of the regression job');
  if (stepName(gate) !== 'Hosted-row gate') problems.push(`the gate step is named ${JSON.stringify(stepName(gate))}, not "Hosted-row gate"`);
  if (runOf(gate).trim() !== GATE_RUN) problems.push(`the gate runs ${JSON.stringify(runOf(gate).trim())}, not "${GATE_RUN}"`);
  for (const k of ['working-directory', 'continue-on-error', 'uses', 'env']) if (stepValue(gate, k) !== null) problems.push(`the gate step has ${k}:`);
  if (/\bsecrets\./.test(gate)) problems.push('the gate step reads a secret');
  const raw = stepValue(gate, 'if');
  const cond = raw === null ? null : unquote(raw).replace(/^\$\{\{\s*/, '').replace(/\s*\}\}$/, '').trim();
  const inputs = childOf(childOf(topLevelLines(text, 'on'), 'workflow_dispatch')?.lines, 'inputs');
  const hasSmokeOnly = Boolean(inputs && childOf(inputs.lines, 'smoke_only'));
  if (cond === null) problems.push('the gate step has no if: (it must run even when an earlier step failed)');
  else if (!hasSmokeOnly) {
    if (cond !== 'always()') problems.push(`the gate's if is ${JSON.stringify(cond)}, expected exactly always() (no smoke_only input yet)`);
  } else {
    const m = /^always\(\)\s*&&\s*(.+)$/.exec(cond);
    if (!m) problems.push(`the gate's if is ${JSON.stringify(cond)}, expected always() && <not smoke_only>`);
    else {
      const evalIf = (inp) => !ghFalsy(ghEval(m[1], { inputs: inp, github: { event_name: Object.keys(inp).length ? 'workflow_dispatch' : 'schedule' }, env: { TARGET: targetEnv(text, inp) } }));
      if (evalIf({ target: 'staging', smoke_only: true })) problems.push('the gate runs on a staging smoke_only dispatch');
      if (!evalIf({ target: 'staging', smoke_only: false })) problems.push('the gate is skipped on a staging dispatch without smoke_only');
      if (!evalIf({})) problems.push('the gate is skipped on a scheduled run');
    }
  }
  return problems;
}

/** FR-4 N3 (static): the parity step pipes psql's stderr through scripts/mask-error.mjs into the error file; no inline sed. */
function maskPipeProblems(step) {
  const run = runOf(step);
  const problems = [];
  if (!run.split('\n').some((l) => /\bnode\s+scripts\/mask-error\.mjs\b/.test(l) && /\.error\.txt/.test(l))) {
    problems.push('the parity step does not pipe stderr through "node scripts/mask-error.mjs" into the .error.txt file');
  }
  if (/\bsed\b[^\n]*postgres/.test(run)) problems.push('the parity step still masks with an inline sed');
  if (stepValue(step, 'working-directory') !== null) problems.push('the parity step has a working-directory (scripts/mask-error.mjs is read from the repo root)');
  return problems;
}

/** FR-4 N3 (behaviour): a hosted-shaped psql failure leaves no host, IP or ref in dev.error.txt. */
function maskedErrorProblems(step) {
  const r = runParityStep(step, FAKE_DEV_URL, 'fail-hosted');
  const problems = [];
  if (r.status !== 0 && !r.continueOnError) problems.push(`the step exits ${r.status}: ${r.output.trim().slice(0, 300)}`);
  if (r.devError === null) return [...problems, 'no dev.error.txt after a failed dev psql'];
  if (!r.devError.includes('password authentication failed')) problems.push(`dev.error.txt lacks psql's error: ${JSON.stringify(r.devError)}`);
  for (const bad of ['pooler.supabase.com', 'supabase.co', '192.0.2.10', '2001:db8', 'abcdefghijklmnopqrst', 'postgresql://', 'not-a-real-password']) {
    if (r.devError.includes(bad)) problems.push(`dev.error.txt contains "${bad}"`);
  }
  return problems;
}

/**
 * `text` with every step of job `job` whose block matches `pred` removed (blank and comment
 * lines after a removed step are kept, as in withoutParitySteps). The negative controls insert
 * their own step into this base, so they hold before and after step 1b changes the real file.
 */
function removeSteps(text, job, pred) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l === `  ${job}:` || l.startsWith(`  ${job}: `));
  assert.ok(start >= 0, `self-check base: job "${job}" found`);
  let jobEnd = start + 1;
  while (jobEnd < lines.length && (isBlankOrComment(lines[jobEnd]) || indentOf(lines[jobEnd]) > 2)) jobEnd++;
  const stepsAt = lines.findIndex((l, i) => i > start && i < jobEnd && /^\s*steps:\s*$/.test(l));
  assert.ok(stepsAt > 0, `self-check base: job "${job}" has steps:`);
  const starts = [];
  let d = -1;
  for (let i = stepsAt + 1; i < jobEnd; i++) {
    const l = lines[i];
    if (isBlankOrComment(l)) continue;
    if (d < 0) d = indentOf(l);
    if (indentOf(l) < d) break;
    if (indentOf(l) === d && /^\s*- /.test(l)) starts.push(i);
  }
  const drop = new Set();
  starts.forEach((s0, k) => {
    let end = k + 1 < starts.length ? starts[k + 1] : jobEnd;
    while (end > s0 + 1 && isBlankOrComment(lines[end - 1])) end--;
    if (pred(lines.slice(s0, end).join('\n'))) for (let i = s0; i < end; i++) drop.add(i);
  });
  return lines.filter((_, i) => !drop.has(i)).join('\n');
}
const isReserveStep = (step) => step.includes('ip_local_reserved_ports');
const isGateStep = (step) => step.includes('scripts/hosted-gate.mjs');

describe('00c FR-4 N4 regression.yml: the concurrency comment', () => {
  test('the comment directly above concurrency: is exactly the N4 text', () => {
    assert.equal(n4Comment(readRepoFile(REGRESSION_YML)), N4_TEXT);
  });

  test('negative control: the reader sees a changed or missing comment', () => {
    const text = readRepoFile(REGRESSION_YML);
    assert.notEqual(n4Comment(text.replace(/^concurrency:\s*$/m, '# Something else.\nconcurrency:')), N4_TEXT);
    assert.equal(n4Comment('name: x\n\nconcurrency:\n  group: g\n'), '');
    assert.equal(n4Comment(`x: 1\n# ${N4_TEXT.slice(0, 60)}\n# ${N4_TEXT.slice(61)}\nconcurrency:\n`), N4_TEXT, 'a comment wrapped over lines is joined');
  });
});

describe('00c FR-4 N7 every action pinned by SHA with a version comment', () => {
  test('one SHA (and one version comment) per action across ci.yml and regression.yml', () => {
    const { problems, actions } = pinProblems(workflowTexts());
    assert.deepStrictEqual(N7_ACTIONS.filter((a) => !actions.has(a)), [], 'actions not pinned in the owner/repo@<40-hex>  # vX.Y.Z shape anywhere');
    assert.deepStrictEqual(problems.filter((p) => p.includes('different pins')), []);
  });

  test('negative controls: a tag, one space before #, "# v3", "# v1 (v1.7.3)", a short SHA and two SHAs for one action are each flagged', () => {
    const sha = (c) => c.repeat(40);
    const good = `      - uses: actions/checkout@${sha('a')}  # v5.0.0\n      - uses: dorny/paths-filter@${sha('b')}  # v3.0.2\n      - uses: ./local-action\n`;
    assert.deepStrictEqual(pinProblems({ 'x.yml': good }).problems, [], 'the good shape and a local ./ action pass');
    const bad = {
      tag: '      - uses: actions/checkout@v4\n',
      'one space': `      - uses: actions/checkout@${sha('a')} # v5.0.0\n`,
      'major only': `      - uses: dorny/paths-filter@${sha('b')}  # v3\n`,
      'old setup-cli comment': `      - uses: supabase/setup-cli@${sha('c')}  # v1 (v1.7.3)\n`,
      'no comment': `      - uses: actions/cache@${sha('d')}\n`,
      'short sha': '      - uses: actions/cache@1dedf2c  # v4.2.0\n',
      'uses: not in a list item': `        uses: actions/upload-artifact@v4\n`,
    };
    for (const [name, text] of Object.entries(bad)) assert.notDeepStrictEqual(pinProblems({ 'x.yml': text }).problems, [], `"${name}" was not flagged`);
    const two = { 'a.yml': `      - uses: actions/checkout@${sha('a')}  # v5.0.0\n`, 'b.yml': `      - uses: actions/checkout@${sha('e')}  # v5.0.0\n` };
    assert.ok(pinProblems(two).problems.some((p) => p.includes('2 different pins')), 'two SHAs for one action across files');
    const twoTags = { 'a.yml': `      - uses: actions/checkout@${sha('a')}  # v5.0.0\n      - uses: actions/checkout@${sha('a')}  # v5.0.1\n` };
    assert.ok(pinProblems(twoTags).problems.some((p) => p.includes('2 different pins')), 'one SHA with two version comments');
  });
});

describe('00c FR-4 N8 the reference-stack port collision', () => {
  test('regression.yml: the reserve step is step 2, right after the deliberate-failure step, before the reference start, checkout and npm ci', () => {
    assert.deepStrictEqual(reserveProblems(readRepoFile(REGRESSION_YML), 'regression', 1), []);
  });

  test("ci.yml: the reserve step is the e2e job's first step, before the start, checkout and npm ci", () => {
    assert.deepStrictEqual(reserveProblems(readRepoFile(CI_YML), 'e2e', 0), []);
  });

  test('regression.yml: every reference start excludes mailpit as well as the 8 services; the start retries once on "address already in use"', () => {
    assert.deepStrictEqual(startProblems(readRepoFile(REGRESSION_YML), 'regression', [...START_EXCLUDED, 'mailpit']), []);
  });

  test('ci.yml: the e2e start keeps Mailpit (exactly the 8 services in -x) and retries once on "address already in use"', () => {
    assert.deepStrictEqual(startProblems(readRepoFile(CI_YML), 'e2e', START_EXCLUDED), []);
  });

  test('negative controls: the reserve check flags a missing, late, wrong-range or silent reserve step and a wrong position', () => {
    const text = removeSteps(readRepoFile(REGRESSION_YML), 'regression', isReserveStep);
    assert.deepStrictEqual(stepBlocks(jobLines(text, 'regression')).filter(isReserveStep), [], 'self-check base: no reserve step');
    const lines = text.split(/\r?\n/);
    const checkoutAt = lines.findIndex((l) => /^\s*- uses: actions\/checkout@/.test(l));
    // setup-node comes after the reference start and before npm ci (FR-1.3.3, 1.3.4).
    const afterStartAt = lines.findIndex((l) => /^\s*- uses: actions\/setup-node@/.test(l));
    assert.ok(checkoutAt > 0 && afterStartAt > checkoutAt, 'mutation anchors (checkout, setup-node) found in regression.yml');
    const reserve = (cmds) => ['      - name: Reserve the CLI ports', '        run: |', ...cmds.map((c) => `          ${c}`), ''];
    const at = (i, add) => [...lines.slice(0, i), ...add, ...lines.slice(i)].join('\n');
    const good = at(checkoutAt, reserve([RESERVE, 'sysctl net.ipv4.ip_local_reserved_ports']));
    assert.deepStrictEqual(reserveProblems(good, 'regression', 1), [], 'a reserve step written as FR-1.3.2 says passes');
    assert.deepStrictEqual(reserveProblems(at(checkoutAt, reserve([RESERVE, 'cat /proc/sys/net/ipv4/ip_local_reserved_ports'])), 'regression', 1), [], 'printing with cat passes too');
    const flagged = {
      'no reserve step': text,
      'after the reference start': at(afterStartAt, reserve([RESERVE, 'sysctl net.ipv4.ip_local_reserved_ports'])),
      'another range': at(checkoutAt, reserve(['sudo sysctl -w net.ipv4.ip_local_reserved_ports=54321-54329', 'sysctl net.ipv4.ip_local_reserved_ports'])),
      'value not printed back': at(checkoutAt, reserve([RESERVE])),
      'two reserve steps': at(checkoutAt, [...reserve([RESERVE, 'sysctl net.ipv4.ip_local_reserved_ports']), ...reserve([RESERVE, 'sysctl net.ipv4.ip_local_reserved_ports'])]),
    };
    for (const [name, mutated] of Object.entries(flagged)) assert.notDeepStrictEqual(reserveProblems(mutated, 'regression', 1), [], `negative control "${name}" was not flagged`);
    assert.notDeepStrictEqual(reserveProblems(good, 'regression', 2), [], 'a wrong position is flagged');
  });

  test('negative controls: the start check flags a missing mailpit, an extra mailpit, a missing retry and a missing stop', () => {
    const job = (x, retry) => [
      'jobs:', '  j:', '    steps:', '      - name: Start (background)', '        run: |', '          (',
      '            rc=0', `            supabase start -x ${x} || rc=$?`,
      ...(retry ? [
        '            if [ "$rc" -ne 0 ] && grep -q "address already in use" "$RUNNER_TEMP/supabase-start.log"; then',
        ...(retry === 'no-stop' ? [] : ['              supabase stop --no-backup || true']),
        `              rc=0; supabase start -x ${x} || rc=$?`, '            fi'] : []),
      '            echo "$rc" > "$RUNNER_TEMP/supabase-start.exit"', '          ) >> "$RUNNER_TEMP/supabase-start.log" 2>&1 &', '',
    ].join('\n');
    const x8 = START_EXCLUDED.join(',');
    const x9 = `${x8},mailpit`;
    assert.deepStrictEqual(startProblems(job(x9, true), 'j', [...START_EXCLUDED, 'mailpit']), [], 'the regression shape passes');
    assert.deepStrictEqual(startProblems(job(x8, true), 'j', START_EXCLUDED), [], 'the ci shape passes');
    assert.notDeepStrictEqual(startProblems(job(x8, true), 'j', [...START_EXCLUDED, 'mailpit']), [], 'no mailpit is flagged (regression)');
    assert.notDeepStrictEqual(startProblems(job(x9, true), 'j', START_EXCLUDED), [], 'mailpit is flagged (ci keeps Mailpit)');
    assert.notDeepStrictEqual(startProblems(job(x9, false), 'j', [...START_EXCLUDED, 'mailpit']), [], 'no retry is flagged');
    assert.notDeepStrictEqual(startProblems(job(x9, 'no-stop'), 'j', [...START_EXCLUDED, 'mailpit']), [], 'a retry without supabase stop --no-backup is flagged');
    assert.notDeepStrictEqual(startProblems(job(x9, true).replace(`rc=0; supabase start -x ${x9}`, `rc=0; supabase start -x ${x8}`), 'j', [...START_EXCLUDED, 'mailpit']), [], 'a second start with another list is flagged');
  });
});

describe('00c FR-4 N1 regression.yml: the Hosted-row gate', () => {
  test(`the last step is "Hosted-row gate": run exactly "${GATE_RUN}", if: always() (and not on smoke_only once that input exists), no secret`, () => {
    assert.deepStrictEqual(gateProblems(readRepoFile(REGRESSION_YML)), []);
  });

  test('the gate reads the file the summary writes with --hosted-json', () => {
    const steps = stepBlocks(jobLines(readRepoFile(REGRESSION_YML), 'regression'));
    const summary = steps.find((s) => s.includes('scripts/regression-summary.mjs')) ?? '';
    const gate = steps.find((s) => s.includes('scripts/hosted-gate.mjs')) ?? '';
    const file = /--file\s+(\S+)/.exec(gate)?.[1];
    const json = /--hosted-json\s+(\S+)/.exec(summary)?.[1];
    assert.ok(file && json, `both paths found (gate --file ${file}, summary --hosted-json ${json})`);
    assert.equal(file, json);
  });

  test('negative controls: a gate that is missing, not last, not always(), wrong count, smoke_only-blind or reading a secret is flagged', () => {
    // The base is the phase-1 shape (no smoke_only input) on both sides of step 5d: the real file's
    // smoke_only input, once 5d adds it, is removed here, and phase 2 below adds it back (00c 5a).
    const noSmokeOnlyInput = (t) => t.replace(/^( +)smoke_only:\n(?:\1 +.*\n)*/m, '');
    const text = noSmokeOnlyInput(removeSteps(readRepoFile(REGRESSION_YML), 'regression', isGateStep));
    assert.deepStrictEqual(stepBlocks(jobLines(text, 'regression')).filter(isGateStep), [], 'self-check base: no gate step');
    assert.equal(childOf(childOf(childOf(topLevelLines(text, 'on'), 'workflow_dispatch')?.lines, 'inputs')?.lines, 'smoke_only'), null, 'self-check base: no smoke_only input');
    assert.equal(noSmokeOnlyInput(readRepoFile(FR1_FIXTURE)).includes('smoke_only:\n'), false, 'self-check: the input remover removes the FR-1 fixture\'s smoke_only input');
    const gateStep = (ifLine, run = GATE_RUN, extra = []) => ['', '      - name: Hosted-row gate', ...(ifLine ? [`        if: ${ifLine}`] : []), ...extra, `        run: ${run}`];
    // Appended after the regression job's last step (not at the end of the file: from 5d the prod-smoke job follows).
    const append = (add) => {
      const { lines: all, ranges } = stepRanges(text, 'regression');
      const end = ranges[ranges.length - 1].end;
      return [...all.slice(0, end), ...add, ...all.slice(end)].join('\n');
    };
    const good = append(gateStep('always()'));
    assert.deepStrictEqual(gateProblems(good), [], 'a gate written as FR-1.3.16 says (no smoke_only yet) passes');
    const lines = text.split(/\r?\n/);
    const summaryAt = lines.findIndex((l) => /^\s*- name: Summary\s*$/.test(l));
    assert.ok(summaryAt > 0, 'mutation anchor "- name: Summary" found');
    const flagged = {
      'no gate': text,
      'not last': [...lines.slice(0, summaryAt), ...gateStep('always()').slice(1), '', ...lines.slice(summaryAt)].join('\n'),
      'no if': append(gateStep(null)),
      'if: success()': append(gateStep('success()')),
      'if: ${{ always() }} && something extra without a smoke_only input': append(gateStep("always() && github.event_name == 'schedule'")),
      'expect 10': append(gateStep('always()', `node scripts/hosted-gate.mjs --file ${HOSTED_ROWS_JSON} --expect 10`)),
      'another file': append(gateStep('always()', 'node scripts/hosted-gate.mjs --file web/test-results/other.json --expect 14')),
      'continue-on-error': append(gateStep('always()', GATE_RUN, ['        continue-on-error: true'])),
      'a secret': append(gateStep('always()', GATE_RUN, ['        env:', '          X: ${{ secrets.DEV_SUPABASE_URL }}'])),
    };
    for (const [name, mutated] of Object.entries(flagged)) assert.notDeepStrictEqual(gateProblems(mutated), [], `negative control "${name}" was not flagged`);
    // Phase 2 (step 5): with a smoke_only input, always() alone is flagged and the FR-1.3.16 form passes.
    const withInput = (t) => t.replace(/^(\s+)prove_failure_email:\s*$/m, '$1smoke_only:\n$1  description: Smoke only\n$1  type: boolean\n$1  default: false\n$1prove_failure_email:');
    assert.notEqual(withInput(good), good, 'mutation anchor "prove_failure_email:" found');
    assert.notDeepStrictEqual(gateProblems(withInput(good)), [], 'always() alone is flagged once smoke_only exists');
    assert.deepStrictEqual(gateProblems(withInput(append(gateStep('${{ always() && !inputs.smoke_only }}')))), [], 'always() && !inputs.smoke_only passes once smoke_only exists');
    assert.notDeepStrictEqual(gateProblems(withInput(append(gateStep('always() && inputs.smoke_only')))), [], 'an inverted smoke_only test is flagged');
  });
});

describe('00c FR-4 N3 regression.yml: the parity step masks the error text', () => {
  test('the parity step pipes psql stderr through node scripts/mask-error.mjs into the .error.txt file; no inline sed', () => {
    const steps = parityDevSteps(readRepoFile(REGRESSION_YML));
    assert.equal(steps.length, 1, `exactly one parity step (found ${steps.length})`);
    assert.deepStrictEqual(maskPipeProblems(steps[0]), []);
  });

  test('the real parity step: a hosted-shaped psql failure leaves no host name, IP address or ref in dev.error.txt', () => {
    const steps = parityDevSteps(readRepoFile(REGRESSION_YML));
    assert.equal(steps.length, 1, `exactly one parity step (found ${steps.length})`);
    assert.deepStrictEqual(maskedErrorProblems(steps[0]), []);
  });

  test('self-check: the inline sed is flagged by both checks; a masked step and a mask-error pipe pass', () => {
    const base = withoutParitySteps(readRepoFile(REGRESSION_YML));
    const sedStep = onlyStep(withStep(base, GOOD_STEP));
    assert.ok(maskPipeProblems(sedStep).length >= 1, 'the inline sed is flagged (static)');
    assert.ok(maskedErrorProblems(sedStep).some((p) => p.includes('contains "pooler.supabase.com"')), 'the sed leaves the host (behaviour)');
    const pipe = replaceLine(GOOD_STEP, '<url removed>', '            node scripts/mask-error.mjs < "$tmp.err" > web/test-results/parity/dev.error.txt');
    assert.deepStrictEqual(maskPipeProblems(onlyStep(withStep(base, pipe))), [], 'a mask-error pipe passes the static check');
    const fixed = replaceLine(GOOD_STEP, '<url removed>', '            echo "psql: password authentication failed for user parity_reader.<ref>" > web/test-results/parity/dev.error.txt');
    assert.deepStrictEqual(maskedErrorProblems(onlyStep(withStep(base, fixed))), [], 'a fully masked error file passes the behaviour check');
  });
});

// ---------------------------------------------------------------------------
// 00c step 5a: FR-1 regression workflow targets (spec FR-1.1-1.6, AC-1, AC-4; Test strategy
// "FR-1 regression.yml"). Red until step 5d. Each check is a function returning its problems:
// it runs on the real regression.yml (red now), on tests/hooks/fixtures/regression-fr1.yml (a
// test input written as FR-1 says; green, so each check accepts a correct file) and on mutated
// copies (negative controls: every mutation must be flagged). The mutations are structural (by
// step name or by what a step runs), so they also apply to the real file once it passes; until
// then the real-file half is skipped, because the real file already fails the check.
//
// The checks read meaning, not text: each kind of run (dev nightly, staging nightly, dev and
// staging dispatches, staging smoke_only, a dev dispatch with smoke_only, a prod dispatch) is
// evaluated as GitHub would: which jobs and steps run (job and step `if`, success() implied,
// on the success and the failure path), each running step's env rendered with made-up secret
// placeholders (<secret:NAME>) and the Preview URL as the "preview" step's output.
// ---------------------------------------------------------------------------

const FR1_FIXTURE = join('tests', 'hooks', 'fixtures', 'regression-fr1.yml');
const T_EXPR = "inputs.target || (github.event.schedule == '30 21 * * 2,6' && 'staging') || 'dev'";
const DEV_CRON = '30 20 * * *';
const STAGING_CRON = '30 21 * * 2,6';
const PREVIEW_OUT = 'https://pulsebay-cc-git-feat-00c-team.vercel.app';
const PROD_IF = "github.event_name == 'workflow_dispatch' && inputs.target == 'prod'";
const FIND_PREVIEW_RUN = 'node scripts/find-preview.mjs --repo "$GITHUB_REPOSITORY" --sha "$GITHUB_SHA" --timeout 900 --out "$RUNNER_TEMP/preview-url"';
const ROWS_BEFORE_RUN = 'node scripts/row-counts.mjs snapshot --out "$RUNNER_TEMP/rows-before.json"';
const ROWS_AFTER_RUN = [
  'node scripts/row-counts.mjs snapshot --out "$RUNNER_TEMP/rows-after.json"',
  'node scripts/row-counts.mjs compare "$RUNNER_TEMP/rows-before.json" "$RUNNER_TEMP/rows-after.json"',
];
const SUMMARY_JOB = '--job "db=not run (SQL checks never run against hosted projects)"';
const PROD_SMOKE_ENV = { CI: 'true', E2E_TARGET: 'prod', E2E_BASE_URL: 'https://cc.pulsebay.in', E2E_EXPECT_VERCEL_HEADERS: '1', E2E_EXPECT_APP_ENV: 'production' };
const STAGING_REF = 'texcenwknwziuqgunmzr';
const DEV_REF = 'jaqwsprupfztbsondmpc';

const RUNS = {
  'dev nightly': { event: 'schedule', schedule: DEV_CRON, inputs: {} },
  'staging nightly': { event: 'schedule', schedule: STAGING_CRON, inputs: {} },
  'dev dispatch': { event: 'workflow_dispatch', inputs: { target: 'dev', smoke_only: false, prove_failure_email: false } },
  'dev dispatch with smoke_only': { event: 'workflow_dispatch', inputs: { target: 'dev', smoke_only: true, prove_failure_email: false } },
  'staging dispatch': { event: 'workflow_dispatch', inputs: { target: 'staging', smoke_only: false, prove_failure_email: false } },
  'staging smoke_only': { event: 'workflow_dispatch', inputs: { target: 'staging', smoke_only: true, prove_failure_email: false } },
  'prod dispatch': { event: 'workflow_dispatch', inputs: { target: 'prod', smoke_only: false, prove_failure_email: false } },
};
/** The target FR-1.1 gives each kind of run, and whether smoke_only is honoured (staging only). */
const expectedTarget = (run) => run.inputs.target ?? (run.schedule === STAGING_CRON ? 'staging' : 'dev');
const isSmokeOnly = (run) => expectedTarget(run) === 'staging' && run.inputs.smoke_only === true;

const SECRETS = new Proxy({}, { get: (_, k) => (typeof k === 'string' ? `<secret:${k}>` : undefined) });
const strip = (v) => unquote(v).replace(/^\$\{\{\s*/, '').replace(/\s*\}\}$/, '').trim();

/** The expression context for a kind of run, before env.TARGET is known. */
function baseCtx(run, { attempt = '1', failed = false } = {}) {
  return {
    inputs: run.inputs,
    github: { event_name: run.event, event: run.schedule ? { schedule: run.schedule } : { inputs: run.inputs }, run_attempt: attempt, token: '<github.token>', repository: 'example/pulsebay', sha: 'a'.repeat(40) },
    secrets: SECRETS,
    runner: { os: 'Linux', temp: '/runner/temp' },
    steps: {},
    env: {},
    __failed: failed,
  };
}
/** The workflow-level env TARGET as GitHub renders it for the run, or null. */
function renderedTarget(text, run) {
  const m = /^ {2}TARGET:\s*(.+?)\s*$/m.exec((topLevelLines(text, 'env') ?? []).join('\n'));
  return m ? ghRender(m[1], baseCtx(run)) : null;
}
function ctxFor(text, run, opts) {
  const ctx = baseCtx(run, opts);
  ctx.env = { TARGET: renderedTarget(text, run) };
  return ctx;
}
/** An `if:` as GitHub evaluates it: success() is implied unless a status function is used. */
function ifRuns(raw, ctx) {
  if (raw === null || raw === undefined) return !ctx.__failed;
  const e = strip(raw);
  const v = !ghFalsy(ghEval(e, ctx));
  return /\b(always|success|failure|cancelled)\s*\(/.test(e) ? v : v && !ctx.__failed;
}
const hasJob = (text, job) => new RegExp(`^ {2}${job}:\\s*$`, 'm').test(text);
function jobIf(text, job) {
  const m = jobLines(text, job).map((l) => /^ {4}if:\s*(.+?)\s*$/.exec(l)).find(Boolean);
  return m ? m[1] : null;
}
/** The env block of a step as GitHub renders it; empty values (unset for the harness) dropped. */
function renderedEnv(step, ctx) {
  const env = childOf(step.split('\n'), 'env');
  const out = {};
  for (const l of env ? env.lines : []) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*):\s*(.*?)\s*$/.exec(l);
    if (!m) continue;
    const v = ghRender(m[2], ctx);
    if (v !== '') out[m[1]] = v;
  }
  return out;
}
/** The run text rendered: ${{ }} evaluated, then $NAME and ${NAME} from the step env and env.TARGET. */
function renderedRun(step, env, ctx) {
  const vars = { ...ctx.env, ...env };
  return ghRender(runOf(step), ctx).replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (m, a, b) => (vars[a ?? b] ?? m));
}
/** The steps of `job` that run for the run, in order: { step, name, env, run, index }. */
function runningSteps(text, job, run, opts = {}) {
  const ctx = ctxFor(text, run, opts);
  const out = [];
  stepBlocks(jobLines(text, job)).forEach((step, index) => {
    if (!ifRuns(stepValue(step, 'if'), ctx)) return;
    const id = stepValue(step, 'id');
    const env = renderedEnv(step, ctx);
    out.push({ step, name: stepName(step), env, run: renderedRun(step, env, ctx), index });
    if (id && unquote(id) === 'preview') ctx.steps.preview = { outputs: { url: PREVIEW_OUT } };
    else if (id) ctx.steps[unquote(id)] = { outputs: {} };
  });
  return out;
}
const jobRuns = (text, job, run) => hasJob(text, job) && ifRuns(jobIf(text, job), ctxFor(text, run));
const runsTestE2e = (s) => /(^|\s)npm run test:e2e(\s|$)/m.test(s.run);
const runsTestSmoke = (s) => /(^|\s)npm run test:smoke(\s|$)/m.test(s.run);
const isSummary = (s) => s.run.includes('scripts/regression-summary.mjs');
const isUpload = (s) => /^\s*-?\s*uses:\s*actions\/upload-artifact@/m.test(s.step);

function istTimes(cron) {
  const [minute, hour, , , dow] = cron.split(/\s+/);
  const days = dow === '*' ? [2] : dow.split(',').map(Number);
  return days.map((d) => {
    let day = 1;
    while (new Date(Date.UTC(2026, 11, day)).getUTCDay() !== d) day++;
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(Date.UTC(2026, 11, day, Number(hour), Number(minute))));
    const p = (t) => parts.find((x) => x.type === t).value;
    return { weekday: p('weekday'), time: `${p('hour')}:${p('minute')}`, nextDay: Number(p('day')) === day + 1 };
  });
}

/** FR-1.1 triggers (FR-10 item 1): exactly the two crons, at 02:00 IST daily and 03:00 IST Wed and Sun. */
function cronProblems(text) {
  const schedule = childOf(topLevelLines(text, 'on'), 'schedule');
  if (!schedule) return ['regression.yml has no on.schedule trigger'];
  const crons = schedule.lines.map((l) => /^\s*-?\s*cron:\s*(.+?)\s*$/.exec(l)).filter(Boolean).map((m) => unquote(m[1]));
  const problems = [];
  if (JSON.stringify([...crons].sort()) !== JSON.stringify([DEV_CRON, STAGING_CRON].sort())) problems.push(`crons ${JSON.stringify(crons)}, expected exactly "${DEV_CRON}" and "${STAGING_CRON}"`);
  for (const c of crons) {
    if (c === DEV_CRON) {
      const [t] = istTimes(c);
      if (t.time !== '02:00' || !t.nextDay) problems.push(`${c} is not 02:00 IST the next day`);
    } else if (c === STAGING_CRON) {
      const ts = istTimes(c);
      if (JSON.stringify(ts.map((t) => `${t.weekday} ${t.time}`).sort()) !== JSON.stringify(['Sun 03:00', 'Wed 03:00'])) problems.push(`${c} is ${ts.map((t) => `${t.weekday} ${t.time}`).join(', ')} IST, not Wednesday and Sunday 03:00`);
    }
  }
  return problems;
}

/** FR-1.1 inputs (FR-10 item 2). */
function inputProblems(text) {
  const inputs = childOf(childOf(topLevelLines(text, 'on'), 'workflow_dispatch')?.lines, 'inputs');
  if (!inputs) return ['regression.yml has no on.workflow_dispatch.inputs'];
  const problems = [];
  const target = childOf(inputs.lines, 'target');
  if (!target) problems.push('no target input');
  else {
    if (unquote(childOf(target.lines, 'type')?.value ?? '') !== 'choice') problems.push('target is not a choice');
    const options = childOf(target.lines, 'options');
    const list = !options ? [] : options.value
      ? options.value.replace(/^\[|\]$/g, '').split(',').map(unquote).filter(Boolean)
      : options.lines.filter((l) => !isBlankOrComment(l)).map((l) => unquote(l.replace(/^\s*-\s*/, '')));
    if (JSON.stringify(list) !== JSON.stringify(['dev', 'staging', 'prod'])) problems.push(`target options ${JSON.stringify(list)}, expected [dev, staging, prod]`);
    if (unquote(childOf(target.lines, 'default')?.value ?? '') !== 'dev') problems.push('target default is not dev');
  }
  for (const [name, def] of [['smoke_only', 'false'], ['prove_failure_email', 'false']]) {
    const i = childOf(inputs.lines, name);
    if (!i) { problems.push(`no ${name} input`); continue; }
    if (unquote(childOf(i.lines, 'type')?.value ?? '') !== 'boolean') problems.push(`${name} is not a boolean`);
    if (unquote(childOf(i.lines, 'default')?.value ?? '') !== def) problems.push(`${name} default is not ${def}`);
  }
  return problems;
}

/** FR-1.2 (FR-10 item 3). */
function concurrencyProblems(text) {
  const conc = topLevelLines(text, 'concurrency');
  if (!conc) return ['regression.yml has no top-level concurrency'];
  const problems = [];
  const group = unquote(childOf(conc, 'group')?.value ?? '');
  if (group !== `regression-\${{ ${T_EXPR} }}`) problems.push(`concurrency.group is ${JSON.stringify(group)}`);
  if (unquote(childOf(conc, 'cancel-in-progress')?.value ?? '') !== 'false') problems.push('cancel-in-progress is not false');
  for (const [label, run] of Object.entries(RUNS)) {
    if (group && ghRender(group, baseCtx(run)) !== `regression-${expectedTarget(run)}`) problems.push(`${label}: group ${ghRender(group, baseCtx(run))}`);
  }
  return problems;
}

/** FR-1.1 (FR-10 item 4): one spelling of the target, and it gives the right target for every run. */
function targetSpellingProblems(text) {
  const problems = [];
  const wfEnv = /^ {2}TARGET:\s*(.+?)\s*$/m.exec((topLevelLines(text, 'env') ?? []).join('\n'));
  if (!wfEnv || unquote(wfEnv[1]) !== `\${{ ${T_EXPR} }}`) problems.push(`env.TARGET is ${wfEnv ? JSON.stringify(wfEnv[1]) : 'missing'}, expected \${{ ${T_EXPR} }}`);
  const name = /^ {4}name:\s*(.+?)\s*$/m.exec(jobLines(text, 'regression').join('\n'));
  const parts = name ? [...unquote(name[1]).matchAll(/\$\{\{\s*([\s\S]*?)\s*\}\}/g)].map((m) => m[1]) : [];
  if (parts.length === 0 || parts.some((p) => p !== T_EXPR)) problems.push(`the regression job name is ${name ? JSON.stringify(name[1]) : 'missing'}; every target in it must be the FR-1.1 expression`);
  codeOnly(text).split('\n').forEach((l) => {
    if (strip(l.replace(/^\s*if:\s*/, '')) === PROD_IF && /^\s*if:/.test(l)) return;
    const t = l.split(T_EXPR).length - 1;
    const a = (l.match(/\binputs\.target\b/g) ?? []).length;
    const sch = (l.match(/\bgithub\.event\.schedule\b/g) ?? []).length;
    if (a !== t || sch !== t) problems.push(`a target not spelled as the FR-1.1 expression: ${l.trim()}`);
  });
  for (const [label, run] of Object.entries(RUNS)) {
    const got = renderedTarget(text, run);
    if (got !== expectedTarget(run)) problems.push(`${label}: env.TARGET is ${JSON.stringify(got)}, expected ${expectedTarget(run)}`);
  }
  return problems;
}

function permissionsOf(text, job) {
  const lines = jobLines(text, job);
  const at = lines.findIndex((l) => /^ {4}permissions:/.test(l));
  if (at < 0) return null;
  const inline = /^ {4}permissions:\s*(.*?)\s*$/.exec(lines[at])[1];
  if (inline) return inline;
  const out = {};
  for (let i = at + 1; i < lines.length && (isBlankOrComment(lines[i]) || indentOf(lines[i]) > 4); i++) {
    const m = /^\s+([\w-]+):\s*(\S+)\s*$/.exec(lines[i]);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

/** FR-1.3 and FR-1.5: which job runs for which run, their permissions and timeouts. */
function jobProblems(text) {
  const problems = [];
  if (!hasJob(text, 'prod-smoke')) problems.push('no prod-smoke job');
  for (const [label, run] of Object.entries(RUNS)) {
    const prod = expectedTarget(run) === 'prod';
    if (jobRuns(text, 'regression', run) === prod) problems.push(`${label}: the regression job ${prod ? 'runs' : 'is skipped'}`);
    if (hasJob(text, 'prod-smoke') && jobRuns(text, 'prod-smoke', run) !== prod) problems.push(`${label}: prod-smoke ${prod ? 'is skipped' : 'runs'}`);
  }
  if (hasJob(text, 'prod-smoke') && strip(jobIf(text, 'prod-smoke') ?? '') !== PROD_IF) problems.push(`prod-smoke's if is ${JSON.stringify(jobIf(text, 'prod-smoke'))}, expected exactly ${PROD_IF}`);
  const rp = permissionsOf(text, 'regression');
  if (JSON.stringify(rp) !== JSON.stringify({ contents: 'read', deployments: 'read' })) problems.push(`the regression job's permissions are ${JSON.stringify(rp)}, expected exactly contents: read, deployments: read`);
  if (hasJob(text, 'prod-smoke')) {
    const pp = permissionsOf(text, 'prod-smoke');
    if (JSON.stringify(pp) !== JSON.stringify({ contents: 'read' })) problems.push(`prod-smoke's permissions are ${JSON.stringify(pp)}, expected exactly contents: read`);
    const t = jobLines(text, 'prod-smoke').map((l) => /^ {4}timeout-minutes:\s*(\S+)\s*$/.exec(l)).filter(Boolean);
    if (t.length !== 1 || t[0][1] !== '15') problems.push('prod-smoke has no timeout-minutes: 15');
  }
  return problems;
}

/** FR-1.3: which regression steps run for which run, and their order. */
function stepMatrixProblems(text) {
  const problems = [];
  const all = stepBlocks(jobLines(text, 'regression'));
  for (const [label, run] of Object.entries(RUNS)) {
    if (expectedTarget(run) === 'prod') continue;
    const staging = expectedTarget(run) === 'staging';
    const smoke = isSmokeOnly(run);
    for (const failed of [false, true]) {
      const path = failed ? `${label} (after a failed step)` : label;
      const steps = runningSteps(text, 'regression', run, { failed });
      const names = steps.map((s) => s.name);
      const count = (pred) => steps.filter(pred).length;
      if (count(isSummary) !== 1) problems.push(`${path}: ${count(isSummary)} summary steps run (expected 1)`);
      if (count(isUpload) !== 1) problems.push(`${path}: ${count(isUpload)} upload steps run (expected 1)`);
      if (count((s) => s.run.includes('scripts/hosted-gate.mjs')) !== (smoke ? 0 : 1)) problems.push(`${path}: the Hosted-row gate ${smoke ? 'runs' : 'does not run'}`);
      if (failed) continue;
      const want = {
        'Find the Preview': staging,
        Build: !staging,
        // 00c 7c-fix (FR-1.3.9a): a secret-free build for the guards' child runs, staging only.
        'Build for the guards': staging && !smoke,
        'Row counts before': smoke,
        'Row counts after and compare': smoke,
      };
      for (const [n, on] of Object.entries(want)) if (names.includes(n) !== on) problems.push(`${label}: step "${n}" ${on ? 'does not run' : 'runs'}`);
      if (count(runsTestE2e) !== (smoke ? 0 : 1)) problems.push(`${label}: ${count(runsTestE2e)} steps run npm run test:e2e (expected ${smoke ? 0 : 1})`);
      if (count(runsTestSmoke) !== (smoke ? 1 : 0)) problems.push(`${label}: ${count(runsTestSmoke)} steps run npm run test:smoke (expected ${smoke ? 1 : 0})`);
    }
  }
  const at = (pred) => all.findIndex(pred);
  const order = [
    ['the parity step', (s) => s.includes('tests/parity/manifest.sql') && PARITY_SECRETS.some((p) => s.includes(p))],
    ['Find the Preview', (s) => stepName(s) === 'Find the Preview'],
    ['Build', (s) => stepName(s) === 'Build'],
    ['Build for the guards', (s) => stepName(s) === 'Build for the guards'],
    ['Row counts before', (s) => stepName(s) === 'Row counts before'],
    ['E2E tests', (s) => stepName(s) === 'E2E tests'],
    ['Smoke under prod rules', (s) => stepName(s) === 'Smoke under prod rules'],
    ['Row counts after and compare', (s) => stepName(s) === 'Row counts after and compare'],
    ['the first summary step', (s) => s.includes('scripts/regression-summary.mjs')],
    ['the upload step', (s) => /^\s*-?\s*uses:\s*actions\/upload-artifact@/m.test(s)],
    ['Hosted-row gate', (s) => s.includes('scripts/hosted-gate.mjs')],
  ].map(([n, p]) => [n, at(p)]);
  const missing = order.filter(([, i]) => i < 0).map(([n]) => n);
  if (missing.length) problems.push(`steps not found: ${missing.join(', ')}`);
  else for (let k = 1; k < order.length; k++) if (order[k][1] < order[k - 1][1]) problems.push(`"${order[k][0]}" comes before "${order[k - 1][0]}" (FR-1.3 order)`);
  return problems;
}

// 00c 9c-fix-a (Stage 5 N1; spec FR-1.3 step 3): setup-cli, the reference start and wait and the
// parity step run on every non-prod run except staging smoke_only (a dev dispatch with smoke_only
// still runs them); on staging smoke_only no running step's env names a parity URL secret.
const REFERENCE_STEPS = [
  ['the supabase/setup-cli step', (b) => /^\s*-?\s*uses:\s*supabase\/setup-cli@/m.test(b)],
  ['Start reference Supabase (background)', (b) => stepName(b) === 'Start reference Supabase (background)'],
  ['Wait for reference Supabase', (b) => stepName(b) === 'Wait for reference Supabase'],
  ['Parity manifests', (b) => stepName(b) === 'Parity manifests'],
];
const PARITY_SECRET_NAMES = ['STAGING_PARITY_DB_URL', 'DEV_PARITY_DB_URL'];
function referenceSkipProblems(text) {
  const problems = [];
  const all = stepBlocks(jobLines(text, 'regression'));
  for (const [label, pred] of REFERENCE_STEPS) {
    const n = all.filter(pred).length;
    if (n !== 1) problems.push(`${n} steps match ${label} (expected 1)`);
  }
  for (const [runLabel, run] of Object.entries(RUNS)) {
    if (expectedTarget(run) === 'prod') continue;
    const smoke = isSmokeOnly(run);
    const steps = runningSteps(text, 'regression', run);
    for (const [label, pred] of REFERENCE_STEPS) {
      if (steps.some((s) => pred(s.step)) === smoke) problems.push(`${runLabel}: ${label} ${smoke ? 'runs' : 'does not run'}`);
    }
    if (!smoke) continue;
    for (const s of steps) {
      const env = childOf(s.step.split('\n'), 'env');
      const envText = (env ? env.lines : []).filter((l) => !isBlankOrComment(l)).join('\n');
      for (const name of PARITY_SECRET_NAMES) if (envText.includes(name)) problems.push(`${runLabel}: step "${s.name ?? '(unnamed)'}" has ${name} in its env`);
    }
  }
  return problems;
}

const selected = (target, y) => `<secret:${target.toUpperCase()}_${y}>`;

// 00c 7c-fix-a (architect, 2026-12-23; spec FR-1.3.9a): "Build for the guards" gives guard.spec's
// child runs a web/dist on staging. Secret-free, pointed at a closed local port. Its `if` is the
// step matrix's (staging, smoke_only false); its position is the FR-1.3 order (after Build,
// before Row counts before). This check reads its shape. `${{` may appear only on the `if:` line
// (the builder's `if: ${{ env.TARGET == 'staging' && !inputs.smoke_only }}`); nowhere else.
const GUARD_BUILD = 'Build for the guards';
const GUARD_BUILD_ENV = { VITE_SUPABASE_URL: 'http://127.0.0.1:9', VITE_SUPABASE_PUBLISHABLE_KEY: 'guards-only-not-a-key', VITE_APP_ENV: 'dev' };
function guardBuildProblems(text) {
  const steps = stepBlocks(jobLines(text, 'regression')).filter((s) => stepName(s) === GUARD_BUILD);
  if (steps.length !== 1) return [`${steps.length} "${GUARD_BUILD}" steps (expected 1)`];
  const step = steps[0];
  const code = codeOnly(step);
  const problems = [];
  if (unquote(stepValue(step, 'working-directory') ?? '') !== 'web') problems.push(`"${GUARD_BUILD}" does not run in web/`);
  if (runOf(step).trim() !== 'npm run build') problems.push(`"${GUARD_BUILD}" runs ${JSON.stringify(runOf(step).trim())}, expected exactly npm run build`);
  const env = childOf(step.split('\n'), 'env');
  const got = {};
  for (const l of env ? env.lines : []) {
    if (isBlankOrComment(l)) continue;
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*):\s*(.*?)\s*$/.exec(l);
    if (m) got[m[1]] = unquote(m[2].replace(/\s+#.*$/, ''));
  }
  const sortObj = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort()));
  if (sortObj(got) !== sortObj(GUARD_BUILD_ENV)) problems.push(`"${GUARD_BUILD}" env is ${sortObj(got)}, expected exactly ${sortObj(GUARD_BUILD_ENV)}`);
  if (/\bsecrets\./.test(code)) problems.push(`"${GUARD_BUILD}" reads a secret`);
  const exprLines = code.split('\n').filter((l) => l.includes('${{') && !/^\s*(?:-\s+)?if:/.test(l));
  for (const l of exprLines) problems.push(`"${GUARD_BUILD}" has an expression outside its if: ${l.trim()}`);
  return problems;
}
const guardBuildEnvLine = (re, to) => (t) => editStep(t, 'regression', byName(GUARD_BUILD), (b) => { const out = b.map((l) => (re.test(l) ? l.replace(/:\s*.*$/, `: ${to}`) : l)); return out.join() === b.join() ? null : out; });

/** FR-1.3.5, 1.3.8, 1.3.11: Check <target> is up, Find the Preview, and the E2E tests env per target. */
function targetStepProblems(text) {
  const problems = [];
  const previews = stepBlocks(jobLines(text, 'regression')).filter((s) => stepName(s) === 'Find the Preview');
  if (previews.length !== 1) problems.push(`${previews.length} "Find the Preview" steps (expected 1)`);
  else {
    const p = previews[0];
    if (unquote(stepValue(p, 'id') ?? '') !== 'preview') problems.push('Find the Preview has no id: preview');
    if (runOf(p).trim() !== FIND_PREVIEW_RUN) problems.push(`Find the Preview runs ${JSON.stringify(runOf(p).trim())}`);
    const env = childOf(p.split('\n'), 'env');
    const envLines = (env ? env.lines : []).filter((l) => !isBlankOrComment(l)).map((l) => l.trim());
    if (JSON.stringify(envLines) !== JSON.stringify(['GH_TOKEN: ${{ github.token }}'])) problems.push(`Find the Preview env is ${JSON.stringify(envLines)}, expected exactly GH_TOKEN: \${{ github.token }}`);
    if (/\bsecrets\./.test(p)) problems.push('Find the Preview reads a secret');
    if (stepValue(p, 'working-directory') !== null) problems.push('Find the Preview has a working-directory (scripts/ is at the repo root)');
  }
  for (const [label, run] of Object.entries(RUNS)) {
    const target = expectedTarget(run);
    if (target === 'prod') continue;
    const steps = runningSteps(text, 'regression', run);
    const up = steps.filter((s) => s.run.includes('/auth/v1/health'));
    if (up.length !== 1) problems.push(`${label}: ${up.length} health-check steps run (expected 1)`);
    else {
      const vals = Object.values(up[0].env).sort();
      const want = [selected(target, 'SUPABASE_PUBLISHABLE_KEY'), selected(target, 'SUPABASE_URL')].sort();
      if (JSON.stringify(vals) !== JSON.stringify(want)) problems.push(`${label}: the health check reads ${JSON.stringify(vals)}, expected ${JSON.stringify(want)}`);
      if (!up[0].run.toLowerCase().includes(target)) problems.push(`${label}: the health check's messages do not name ${target}`);
    }
    if (isSmokeOnly(run)) continue;
    const e2e = steps.filter(runsTestE2e);
    if (e2e.length !== 1) continue; // stepMatrixProblems reports it
    const want = {
      CI: 'true',
      E2E_TARGET: target,
      E2E_SUPABASE_URL: selected(target, 'SUPABASE_URL'),
      E2E_ANON_KEY: selected(target, 'SUPABASE_PUBLISHABLE_KEY'),
      E2E_SERVICE_ROLE_KEY: selected(target, 'SUPABASE_SECRET_KEY'),
      E2E_PARITY_DIR: 'test-results/parity',
      ...(target === 'staging' ? { E2E_BASE_URL: PREVIEW_OUT, E2E_EXPECT_VERCEL_HEADERS: '1' } : {}),
    };
    // Phase-aware (FR-6): E2E_CSP_REPORT_ONLY "1" may be set on staging only (steps 6 to 8).
    const got = { ...e2e[0].env };
    if (target === 'staging' && got.E2E_CSP_REPORT_ONLY === '1') delete got.E2E_CSP_REPORT_ONLY;
    const sortObj = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort()));
    if (sortObj(got) !== sortObj(want)) problems.push(`${label}: the E2E tests env is ${sortObj(e2e[0].env)}, expected ${sortObj(want)}`);
    if (unquote(stepValue(e2e[0].step, 'working-directory') ?? '') !== 'web') problems.push(`${label}: the E2E tests step does not run in web/`);
    if (e2e[0].name !== 'E2E tests') problems.push(`${label}: the step running npm run test:e2e is named ${JSON.stringify(e2e[0].name)}, not "E2E tests"`);
  }
  return problems;
}

/** The prod-smoke job's smoke step (the one running npm run test:smoke), or null. */
function prodSmokeStep(text) {
  if (!hasJob(text, 'prod-smoke')) return null;
  const s = runningSteps(text, 'prod-smoke', RUNS['prod dispatch']).filter(runsTestSmoke);
  return s.length === 1 ? s[0] : null;
}

/** FR-1.3.10, 1.3.12, 1.3.13: smoke under prod rules on a staging smoke_only run, with row counts around it. */
function smokeOnlyProblems(text) {
  const problems = [];
  const run = RUNS['staging smoke_only'];
  const steps = runningSteps(text, 'regression', run);
  const smoke = steps.filter(runsTestSmoke);
  const prod = prodSmokeStep(text);
  if (smoke.length !== 1) problems.push(`staging smoke_only: ${smoke.length} steps run npm run test:smoke (expected 1)`);
  if (!prod) problems.push('prod-smoke has no single smoke step to compare with');
  if (smoke.length === 1 && prod) {
    const s = smoke[0];
    if (s.name !== 'Smoke under prod rules') problems.push(`the smoke_only step is named ${JSON.stringify(s.name)}, not "Smoke under prod rules"`);
    if (/\bsecrets\./.test(s.step)) problems.push('Smoke under prod rules reads a secret');
    if (runOf(s.step).trim() !== runOf(prod.step).trim()) problems.push(`Smoke under prod rules runs ${JSON.stringify(runOf(s.step).trim())}, prod-smoke runs ${JSON.stringify(runOf(prod.step).trim())}`);
    if (unquote(stepValue(s.step, 'working-directory') ?? '') !== unquote(stepValue(prod.step, 'working-directory') ?? '')) problems.push('Smoke under prod rules runs in another folder than prod-smoke');
    const want = { ...prod.env, E2E_BASE_URL: PREVIEW_OUT, E2E_EXPECT_APP_ENV: 'staging' };
    const sortObj = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort()));
    if (sortObj(s.env) !== sortObj(want)) problems.push(`Smoke under prod rules env is ${sortObj(s.env)}, expected prod-smoke's with E2E_BASE_URL = the Preview and E2E_EXPECT_APP_ENV = staging: ${sortObj(want)}`);
  }
  const rowsEnv = { E2E_SUPABASE_URL: selected('staging', 'SUPABASE_URL'), E2E_SERVICE_ROLE_KEY: selected('staging', 'SUPABASE_SECRET_KEY') };
  const before = steps.find((s) => s.name === 'Row counts before');
  const after = steps.find((s) => s.name === 'Row counts after and compare');
  if (!before || !after) problems.push('staging smoke_only: the row-count steps do not both run');
  else {
    for (const s of [before, after]) {
      if (JSON.stringify(s.env) !== JSON.stringify(rowsEnv) && JSON.stringify(Object.fromEntries(Object.entries(s.env).sort())) !== JSON.stringify(Object.fromEntries(Object.entries(rowsEnv).sort()))) {
        problems.push(`"${s.name}" env is ${JSON.stringify(s.env)}, expected exactly the staging URL and service key`);
      }
      if (stepValue(s.step, 'working-directory') !== null) problems.push(`"${s.name}" has a working-directory (scripts/ is at the repo root)`);
    }
    if (runOf(before.step).trim() !== ROWS_BEFORE_RUN) problems.push(`Row counts before runs ${JSON.stringify(runOf(before.step).trim())}`);
    const afterLines = runOf(after.step).split('\n').map((l) => l.trim()).filter(Boolean);
    if (JSON.stringify(afterLines) !== JSON.stringify(ROWS_AFTER_RUN)) problems.push(`Row counts after and compare runs ${JSON.stringify(afterLines)}`);
    if (smoke.length === 1 && !(before.index < smoke[0].index && smoke[0].index < after.index)) problems.push('the row counts are not before and after the smoke step');
  }
  return problems;
}

/** FR-1.3.14 (FR-10 item 7). */
function summaryProblems(text) {
  const problems = [];
  for (const [label, run] of Object.entries(RUNS)) {
    const target = expectedTarget(run);
    if (target === 'prod') continue;
    for (const failed of [false, true]) {
      const path = failed ? `${label} (after a failed step)` : label;
      const s = runningSteps(text, 'regression', run, { failed }).filter(isSummary);
      if (s.length !== 1) { problems.push(`${path}: ${s.length} summary steps run (expected 1)`); continue; }
      const r = s[0].run;
      const flags = r.match(/--hosted-row\b/g) ?? [];
      const names = [...r.matchAll(/--hosted-row\s+(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2]);
      if (names.length !== flags.length) problems.push(`${path}: a --hosted-row value is not quoted`);
      const json = [...r.matchAll(/--hosted-json\s+(['"]?)([^\s'"]+)\1/g)].map((m) => m[2]);
      if (isSmokeOnly(run)) {
        if (flags.length) problems.push(`${path}: the summary passes ${flags.length} --hosted-row on smoke_only`);
      } else {
        if (JSON.stringify(names) !== JSON.stringify(HOSTED_ROW_NAMES)) problems.push(`${path}: --hosted-row names ${JSON.stringify(names)}`);
        if (JSON.stringify(json) !== JSON.stringify([HOSTED_ROWS_JSON])) problems.push(`${path}: --hosted-json ${JSON.stringify(json)}`);
      }
      const t = /--target\s+(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(r);
      if ((t?.[1] ?? t?.[2] ?? t?.[3]) !== target) problems.push(`${path}: --target is ${JSON.stringify(t?.[1] ?? t?.[2] ?? t?.[3])}`);
      // FR-10 item 20 (00c 9c-fix-a; spec FR-1.3.14 and 17): the value reaches the shell only through
      // the step env, as "$SUMMARY_BASE_URL"; the env is an expression on the Preview step's output
      // (no secret, no literal) and renders to the same values as before.
      const rawRun = runOf(s[0].step);
      const rb = /--base-url\s+(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(rawRun);
      const rawBase = rb ? (rb[1] !== undefined ? `"${rb[1]}"` : rb[2] !== undefined ? `'${rb[2]}'` : rb[3]) : null;
      if (rawBase !== '"$SUMMARY_BASE_URL"') problems.push(`${path}: the summary's run passes --base-url ${rawBase ?? '(none)'}, expected --base-url "$SUMMARY_BASE_URL"`);
      const envBlock = childOf(s[0].step.split('\n'), 'env');
      const envLine = (envBlock ? envBlock.lines : []).map((l) => /^\s*SUMMARY_BASE_URL:\s*(.*?)\s*$/.exec(l)).find(Boolean);
      if (!envLine) problems.push(`${path}: the summary step's env has no SUMMARY_BASE_URL`);
      else {
        const v = unquote(envLine[1]);
        if (!/^\$\{\{[\s\S]*\}\}$/.test(v) || !/\bsteps\.preview\.outputs\.url\b/.test(v)) problems.push(`${path}: SUMMARY_BASE_URL is ${JSON.stringify(v)}, expected an expression on steps.preview.outputs.url`);
        if (/\bsecrets\./.test(v)) problems.push(`${path}: SUMMARY_BASE_URL reads a secret`);
      }
      const b = /--base-url\s+(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(r);
      const base = b?.[1] ?? b?.[2] ?? b?.[3];
      const wantBase = target === 'staging' ? PREVIEW_OUT : 'http://127.0.0.1:4173';
      if (!failed && base !== wantBase) problems.push(`${path}: --base-url is ${JSON.stringify(base)}, expected ${wantBase}`);
      if (!failed && s[0].env.SUMMARY_BASE_URL !== wantBase) problems.push(`${path}: SUMMARY_BASE_URL renders to ${JSON.stringify(s[0].env.SUMMARY_BASE_URL ?? null)}, expected ${wantBase}`);
      if (!r.includes(SUMMARY_JOB)) problems.push(`${path}: the summary does not pass ${SUMMARY_JOB}`);
    }
  }
  return problems;
}

/** FR-1.3.15 (FR-10 item 8). */
function uploadProblems(text) {
  const problems = [];
  for (const [label, run] of Object.entries(RUNS)) {
    const target = expectedTarget(run);
    if (target === 'prod') continue;
    for (const attempt of ['1', '2', '3']) {
      for (const failed of [false, true]) {
        const ups = runningSteps(text, 'regression', run, { attempt, failed }).filter(isUpload);
        if (ups.length !== 1) { problems.push(`${label}, attempt ${attempt}${failed ? ', after a failure' : ''}: ${ups.length} upload steps run`); continue; }
        const step = ups[0].step;
        if (!/^(\$\{\{\s*)?always\(\)(\s*\}\})?$/.test(stepValue(step, 'if') ?? '')) problems.push(`${label}: the upload's if is not always()`);
        if (unquote(stepValue(step, 'retention-days') ?? '') !== '30') problems.push(`${label}: retention-days is not 30`);
        const name = childOf(childOf(step.split('\n'), 'with')?.lines, 'name');
        const want = `regression-evidence-${target}${isSmokeOnly(run) ? '-smoke-only' : ''}${attempt === '1' ? '' : `-attempt-${attempt}`}`;
        const got = name ? ghRender(name.value, ctxFor(text, run, { attempt })) : null;
        if (got !== want) problems.push(`${label}, attempt ${attempt}: artifact ${JSON.stringify(got)}, expected ${want}`);
      }
    }
  }
  return problems;
}

/** FR-1.5 and AC-4: the prod-smoke job. */
function prodSmokeProblems(text) {
  if (!hasJob(text, 'prod-smoke')) return ['no prod-smoke job'];
  const problems = [];
  const lines = jobLines(text, 'prod-smoke');
  if (lines.some((l) => !isBlankOrComment(l) && /\bsecrets\./.test(l))) problems.push('prod-smoke reads secrets.');
  if (lines.some((l) => !isBlankOrComment(l) && /PROD_/.test(l))) problems.push('prod-smoke mentions PROD_');
  const steps = stepBlocks(lines);
  const kinds = steps.map((s) => {
    const uses = /^\s*-?\s*uses:\s*([\w.-]+\/[\w.-]+)@/m.exec(s)?.[1];
    const r = runOf(s).trim();
    if (uses === 'actions/checkout') return 'checkout';
    if (uses === 'actions/setup-node') return 'setup-node';
    if (uses === 'actions/upload-artifact') return 'upload';
    if (r === 'npm ci') return 'npm ci';
    if (r === 'npx playwright install --with-deps chromium') return 'chromium';
    if (r === 'npm run test:smoke') return 'smoke';
    if (r.includes('scripts/regression-summary.mjs')) return 'summary';
    return `other: ${stepName(s) ?? uses ?? r.slice(0, 60)}`;
  });
  const want = ['checkout', 'setup-node', 'npm ci', 'chromium', 'smoke', 'summary', 'upload'];
  if (JSON.stringify(kinds) !== JSON.stringify(want)) problems.push(`prod-smoke steps are ${JSON.stringify(kinds)}, expected exactly ${JSON.stringify(want)}`);
  for (const s of steps) {
    const r = runOf(s);
    if (/(^|[\s;&|(])(supabase|psql|vite)(\s|$)/m.test(r) || /\bnpm run (build|preview)\b/.test(r)) problems.push(`prod-smoke runs ${JSON.stringify(r.trim().slice(0, 80))}`);
  }
  const checkout = steps.find((s) => /^\s*-?\s*uses:\s*actions\/checkout@/m.test(s));
  if (!checkout || unquote(childOf(childOf(checkout.split('\n'), 'with')?.lines, 'persist-credentials')?.value ?? '') !== 'false') problems.push('prod-smoke checkout has no persist-credentials: false');
  const smoke = prodSmokeStep(text);
  if (!smoke) problems.push('prod-smoke has no single step running npm run test:smoke');
  else {
    const sortObj = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort()));
    if (sortObj(smoke.env) !== sortObj(PROD_SMOKE_ENV)) problems.push(`prod-smoke smoke env is ${sortObj(smoke.env)}, expected exactly ${sortObj(PROD_SMOKE_ENV)}`);
    if (stepValue(smoke.step, 'if') !== null) problems.push('the prod smoke step has an if:');
  }
  const run = RUNS['prod dispatch'];
  for (const failed of [false, true]) {
    const running = runningSteps(text, 'prod-smoke', run, { failed });
    const summary = running.filter(isSummary);
    if (summary.length !== 1) problems.push(`prod${failed ? ' (after a failure)' : ''}: ${summary.length} summary steps run`);
    else {
      if (!/--target\s+(['"]?)prod\1(\s|$)/.test(summary[0].run)) problems.push('the prod summary does not pass --target prod');
      if (/--hosted-row\b/.test(summary[0].run)) problems.push('the prod summary passes --hosted-row');
    }
    const ups = running.filter(isUpload);
    if (ups.length !== 1) problems.push(`prod${failed ? ' (after a failure)' : ''}: ${ups.length} upload steps run`);
    else {
      const name = childOf(childOf(ups[0].step.split('\n'), 'with')?.lines, 'name');
      for (const attempt of ['1', '2']) {
        const got = name ? ghRender(name.value, ctxFor(text, run, { attempt })) : null;
        const want = attempt === '1' ? 'regression-evidence-prod' : `regression-evidence-prod-attempt-${attempt}`;
        if (got !== want) problems.push(`prod attempt ${attempt}: artifact ${JSON.stringify(got)}, expected ${want}`);
      }
    }
  }
  return problems;
}

/** FR-1.4: no PROD_ anywhere under .github/workflows. */
function prodSecretProblems(texts) {
  return Object.entries(texts).filter(([, t]) => /PROD_/.test(t)).map(([f]) => `${f} mentions PROD_`);
}

// ── Structural mutations for the negative controls. Each takes FR-1-shaped text and returns the
// mutated text, or null when its anchor isn't there (an error on the fixture; a skip on the real file).
function stepRanges(text, job) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l === `  ${job}:` || l.startsWith(`  ${job}: `));
  if (start < 0) return { lines, ranges: [] };
  let jobEnd = start + 1;
  while (jobEnd < lines.length && (isBlankOrComment(lines[jobEnd]) || indentOf(lines[jobEnd]) > 2)) jobEnd++;
  const stepsAt = lines.findIndex((l, i) => i > start && i < jobEnd && /^\s*steps:\s*$/.test(l));
  const starts = [];
  let d = -1;
  for (let i = stepsAt + 1; stepsAt > 0 && i < jobEnd; i++) {
    if (isBlankOrComment(lines[i])) continue;
    if (d < 0) d = indentOf(lines[i]);
    if (indentOf(lines[i]) < d) break;
    if (indentOf(lines[i]) === d && /^\s*- /.test(lines[i])) starts.push(i);
  }
  const ranges = starts.map((s0, k) => {
    let end = k + 1 < starts.length ? starts[k + 1] : jobEnd;
    while (end > s0 + 1 && isBlankOrComment(lines[end - 1])) end--;
    return { start: s0, end, block: lines.slice(s0, end).join('\n'), indent: d + 2 };
  });
  return { lines, ranges };
}
const byName = (n) => (block) => stepName(block) === n;
const byRun = (re) => (block) => re.test(runOf(block));
const byUses = (a) => (block) => new RegExp(`^\\s*-?\\s*uses:\\s*${a.replace('/', '\\/')}@`, 'm').test(block);
function editStep(text, job, pred, edit) {
  const { lines, ranges } = stepRanges(text, job);
  const r = ranges.find((x) => pred(x.block));
  if (!r) return null;
  const out = edit(lines.slice(r.start, r.end), ' '.repeat(r.indent));
  return out === null ? null : [...lines.slice(0, r.start), ...out, ...lines.slice(r.end)].join('\n');
}
/** Adds `KEY: value` to the step's env (creating env: when needed). */
const addEnv = (job, pred, kv) => (text) => editStep(text, job, pred, (block, pad) => {
  const at = block.findIndex((l) => l === `${pad}env:`);
  if (at >= 0) return [...block.slice(0, at + 1), `${pad}  ${kv}`, ...block.slice(at + 1)];
  return [block[0], `${pad}env:`, `${pad}  ${kv}`, ...block.slice(1)];
});
/** Sets (or, with null, removes) a one-line key of the step. */
const setKey = (job, pred, key, value) => (text) => editStep(text, job, pred, (block, pad) => {
  const at = block.findIndex((l, i) => (i === 0 ? new RegExp(`^\\s*-\\s+${key}:`).test(l) : l.startsWith(`${pad}${key}:`)));
  if (at < 0) return value === null ? null : [block[0], `${pad}${key}: ${value}`, ...block.slice(1)];
  if (value === null) {
    if (at === 0) return null;
    return [...block.slice(0, at), ...block.slice(at + 1)];
  }
  const next = [...block];
  next[at] = at === 0 ? block[0].replace(new RegExp(`${key}:.*$`), `${key}: ${value}`) : `${pad}${key}: ${value}`;
  return next;
});
/** Removes the step's lines matching `re`. */
const dropLines = (job, pred, re) => (text) => editStep(text, job, pred, (block) => {
  const out = block.filter((l) => !re.test(l));
  return out.length === block.length ? null : out;
});
const removeStep = (job, pred) => (text) => editStep(text, job, pred, () => []);
const appendStep = (job, stepLines) => (text) => {
  const { lines, ranges } = stepRanges(text, job);
  if (!ranges.length) return null;
  const last = ranges[ranges.length - 1];
  const pad = ' '.repeat(last.indent - 2);
  return [...lines.slice(0, last.end), '', ...stepLines.map((l) => pad + l), ...lines.slice(last.end)].join('\n');
};
const replaceText = (from, to) => (text) => (text.includes(from) ? text.replace(from, to) : null);
const regexText = (re, to) => (text) => (re.test(text) ? text.replace(re, to) : null);
const setJobLine = (job, key, value) => (text) => {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l === `  ${job}:`);
  if (start < 0) return null;
  let i = start + 1;
  while (i < lines.length && (isBlankOrComment(lines[i]) || indentOf(lines[i]) > 2)) {
    if (new RegExp(`^ {4}${key}:`).test(lines[i])) {
      if (value === null) return [...lines.slice(0, i), ...lines.slice(i + 1)].join('\n');
      lines[i] = `    ${key}: ${value}`;
      return lines.join('\n');
    }
    i++;
  }
  return null;
};
const sel = (y) => `\${{ (env.TARGET == 'dev' && secrets.DEV_${y}) || (env.TARGET == 'staging' && secrets.STAGING_${y}) || '' }}`;
const isParityStep = (b) => b.includes('tests/parity/manifest.sql') && PARITY_SECRETS.some((p) => b.includes(p));
const isHealth = (b) => runOf(b).includes('/auth/v1/health');
const isE2e = (b) => /(^|\s)npm run test:e2e(\s|$)/m.test(runOf(b));
const isSmokeStep = (b) => /(^|\s)npm run test:smoke(\s|$)/m.test(runOf(b));

/** Replaces `from` with `to` on the named step's lines (null when nothing changed). */
const summaryRunEdit = (name, from, to) => (t) => editStep(t, 'regression', byName(name), (b) => { const out = b.map((l) => l.split(from).join(to)); return out.join('\n') === b.join('\n') ? null : out; });
/** Sets the named step's SUMMARY_BASE_URL env value (null when it has none). */
const summaryEnvEdit = (name, value) => (t) => editStep(t, 'regression', byName(name), (b) => { const out = b.map((l) => (/^\s*SUMMARY_BASE_URL:/.test(l) ? l.replace(/:\s*.*$/, `: ${value}`) : l)); return out.join('\n') === b.join('\n') ? null : out; });

/** check name → [mutation name, mutation] (each must be flagged by that check). */
const FR1_CONTROLS = {
  triggers: [
    ['one cron only', (t) => dropLinesText(t, /cron: "30 21 \* \* 2,6"/)],
    ['the staging cron on another day', replaceText('"30 21 * * 2,6"', '"30 21 * * 3,6"')],
    ['target options without prod', regexText(/options: \[dev, staging, prod\]/, 'options: [dev, staging]')],
    ['smoke_only default true', (t) => editInput(t, 'smoke_only', 'default', 'true')],
    ['smoke_only a string', (t) => editInput(t, 'smoke_only', 'type', 'string')],
  ],
  target: [
    ['a job name with a bare inputs.target', setJobLine('regression', 'name', 'regression (${{ inputs.target }})')],
    ["the 00b concurrency group", regexText(/^ {2}group: .*$/m, "  group: regression-${{ inputs.target || 'dev' }}")],
    ['env.TARGET without the staging schedule', regexText(/^ {2}TARGET: .*$/m, "  TARGET: ${{ inputs.target || 'dev' }}")],
    ['a bare inputs.target in a step', setKey('regression', byName('Find the Preview'), 'if', "${{ inputs.target == 'staging' }}")],
  ],
  jobs: [
    ['the regression job also runs on prod', setJobLine('regression', 'if', null)],
    ['prod-smoke on a schedule too', setJobLine('prod-smoke', 'if', "github.event_name == 'schedule' || inputs.target == 'prod'")],
    ['the regression job without deployments: read', regexText(/^ {6}deployments: read\n/m, '')],
    ['prod-smoke with deployments: read', (t) => { const r = /(\n {2}prod-smoke:[\s\S]*?\n {4}permissions:\n {6}contents: read\n)/.exec(t); return r ? t.replace(r[1], `${r[1]}      deployments: read\n`) : null; }],
    ['prod-smoke with timeout-minutes: 30', setJobLine('prod-smoke', 'timeout-minutes', '30')],
  ],
  secrets: [
    ['the service key in Find the Preview', addEnv('regression', byName('Find the Preview'), `E2E_SERVICE_ROLE_KEY: ${sel('SUPABASE_SECRET_KEY')}`)],
    ['the service key in Smoke under prod rules', addEnv('regression', byName('Smoke under prod rules'), `E2E_SERVICE_ROLE_KEY: ${sel('SUPABASE_SECRET_KEY')}`)],
    ['the service key in Build', addEnv('regression', byName('Build'), `EXTRA: ${sel('SUPABASE_SECRET_KEY')}`)],
    ['the service key in a VITE_ variable', addEnv('regression', byName('Build'), `VITE_SERVICE_KEY: ${sel('SUPABASE_SECRET_KEY')}`)],
    ['a PROD_SUPABASE_URL read', addEnv('regression', isHealth, 'PROD_URL: ${{ secrets.PROD_SUPABASE_URL }}')],
    ['a bare secret outside the selection rule', addEnv('regression', isHealth, 'X_URL: ${{ secrets.DEV_SUPABASE_URL }}')],
    ['the selection rule with the targets swapped', addEnv('regression', isHealth, "X_URL: ${{ (env.TARGET == 'dev' && secrets.STAGING_SUPABASE_URL) || (env.TARGET == 'staging' && secrets.DEV_SUPABASE_URL) || '' }}")],
    ['the parity URL in E2E tests', addEnv('regression', isE2e, `X_PARITY: ${sel('PARITY_DB_URL')}`)],
    ['a secret in the job-level env', (t) => replaceText('\n  regression:\n', `\n  regression:\n    env:\n      KEY: ${sel('SUPABASE_URL')}\n`)(t)],
    ['a secret in the workflow-level env', regexText(/^env:\n/m, `env:\n  KEY: ${sel('SUPABASE_URL')}\n`)],
    ['a secret in the prod-smoke checkout', addEnv('prod-smoke', byUses('actions/checkout'), 'X: ${{ secrets.DEV_SUPABASE_URL }}')],
  ],
  parity: [
    ['the parity URL read with a bare secret', (t) => editStep(t, 'regression', isParityStep, (block, pad) => {
      const at = block.findIndex((l) => l.includes('secrets.DEV_PARITY_DB_URL'));
      return at < 0 ? null : [...block.slice(0, at), `${pad}  PARITY_DB_URL: \${{ secrets.DEV_PARITY_DB_URL }}`, ...block.slice(at + 1)];
    })],
    ['the parity URL in a second step', addEnv('regression', isHealth, `X_PARITY: ${sel('PARITY_DB_URL')}`)],
  ],
  matrix: [
    ['Find the Preview on every target', setKey('regression', byName('Find the Preview'), 'if', null)],
    ['Build on staging too', setKey('regression', byName('Build'), 'if', null)],
    // 00c 7c-fix-a: Build for the guards removed, on every target (dev too), on staging smoke_only.
    ['Build for the guards removed', removeStep('regression', byName(GUARD_BUILD))],
    ['Build for the guards without its if (runs on dev)', setKey('regression', byName(GUARD_BUILD), 'if', null)],
    ['Build for the guards on staging smoke_only', setKey('regression', byName(GUARD_BUILD), 'if', "${{ env.TARGET == 'staging' }}")],
    ['Build for the guards after Row counts before', (t) => {
      const { ranges } = stepRanges(t, 'regression');
      const r = ranges.find((x) => byName(GUARD_BUILD)(x.block));
      if (!r) return null;
      const without = removeStep('regression', byName(GUARD_BUILD))(t);
      return without && appendStep('regression', r.block.split('\n').map((l) => l.slice(r.indent - 2)))(without);
    }],
    ['the row counts on every staging run', setKey('regression', byName('Row counts before'), 'if', "${{ env.TARGET == 'staging' }}")],
    ['smoke_only honoured on dev', (t) => {
      const a = setKey('regression', isSmokeStep, 'if', '${{ inputs.smoke_only }}')(t);
      return a && setKey('regression', isE2e, 'if', '${{ !inputs.smoke_only }}')(a);
    }],
    ['the gate on smoke_only', setKey('regression', byRun(/scripts\/hosted-gate\.mjs/), 'if', 'always()')],
    ['the upload not after a failure', setKey('regression', byUses('actions/upload-artifact'), 'if', null)],
    ['the row counts after the summary', (t) => {
      const { ranges } = stepRanges(t, 'regression');
      const r = ranges.find((x) => byName('Row counts after and compare')(x.block));
      if (!r) return null;
      const without = removeStep('regression', byName('Row counts after and compare'))(t);
      return without && appendStep('regression', r.block.split('\n').map((l) => l.slice(r.indent - 2)))(without);
    }],
  ],
  referenceSkip: [
    ['setup-cli without its if', setKey('regression', byUses('supabase/setup-cli'), 'if', null)],
    ['Start reference Supabase without its if', setKey('regression', byName('Start reference Supabase (background)'), 'if', null)],
    ['Wait for reference Supabase without its if', setKey('regression', byName('Wait for reference Supabase'), 'if', null)],
    ['Parity manifests without its if', setKey('regression', byName('Parity manifests'), 'if', null)],
    ['setup-cli skipped on any smoke_only', setKey('regression', byUses('supabase/setup-cli'), 'if', '${{ !inputs.smoke_only }}')],
    ['Start reference Supabase skipped on any smoke_only', setKey('regression', byName('Start reference Supabase (background)'), 'if', '${{ !inputs.smoke_only }}')],
    ['Wait for reference Supabase skipped on any smoke_only', setKey('regression', byName('Wait for reference Supabase'), 'if', '${{ !inputs.smoke_only }}')],
    ['Parity manifests skipped on any smoke_only', setKey('regression', byName('Parity manifests'), 'if', '${{ !inputs.smoke_only }}')],
    ['the staging parity URL in Smoke under prod rules', addEnv('regression', byName('Smoke under prod rules'), 'X_PARITY: ${{ secrets.STAGING_PARITY_DB_URL }}')],
    ['the dev parity URL in Row counts before', addEnv('regression', byName('Row counts before'), 'X_PARITY: ${{ secrets.DEV_PARITY_DB_URL }}')],
  ],
  guardBuild: [
    ['Build for the guards removed', removeStep('regression', byName(GUARD_BUILD))],
    ['VITE_SUPABASE_URL from the selection rule', guardBuildEnvLine(/^\s*VITE_SUPABASE_URL:/, sel('SUPABASE_URL'))],
    ['VITE_SUPABASE_URL from the staging secret', guardBuildEnvLine(/^\s*VITE_SUPABASE_URL:/, '${{ secrets.STAGING_SUPABASE_URL }}')],
    ['VITE_SUPABASE_URL from the dev secret', guardBuildEnvLine(/^\s*VITE_SUPABASE_URL:/, '${{ secrets.DEV_SUPABASE_URL }}')],
    ['VITE_SUPABASE_URL the staging host', guardBuildEnvLine(/^\s*VITE_SUPABASE_URL:/, `https://${STAGING_REF}.supabase.co`)],
    ['VITE_SUPABASE_URL another local port', guardBuildEnvLine(/^\s*VITE_SUPABASE_URL:/, 'http://127.0.0.1:54321')],
    ['VITE_SUPABASE_PUBLISHABLE_KEY from the selection rule', guardBuildEnvLine(/^\s*VITE_SUPABASE_PUBLISHABLE_KEY:/, sel('SUPABASE_PUBLISHABLE_KEY'))],
    ['VITE_APP_ENV staging', guardBuildEnvLine(/^\s*VITE_APP_ENV:/, 'staging')],
    ['an extra env key', addEnv('regression', byName(GUARD_BUILD), 'VITE_EXTRA: "1"')],
    ['an env value from an expression', addEnv('regression', byName(GUARD_BUILD), 'X: ${{ env.TARGET }}')],
    ['no working-directory', setKey('regression', byName(GUARD_BUILD), 'working-directory', null)],
    ['another run command', setKey('regression', byName(GUARD_BUILD), 'run', 'npm run build && npm run preview')],
  ],
  targetSteps: [
    ['Find the Preview without id: preview', setKey('regression', byName('Find the Preview'), 'id', null)],
    ['Find the Preview with --timeout 600', (t) => editStep(t, 'regression', byName('Find the Preview'), (b) => { const out = b.map((l) => l.replace('--timeout 900', '--timeout 600')); return out.join() === b.join() ? null : out; })],
    ['Find the Preview with a token secret', (t) => editStep(t, 'regression', byName('Find the Preview'), (b) => { const out = b.map((l) => l.replace('${{ github.token }}', '${{ secrets.GH_PAT }}')); return out.join() === b.join() ? null : out; })],
    ['the staging E2E without E2E_EXPECT_VERCEL_HEADERS', dropLines('regression', isE2e, /E2E_EXPECT_VERCEL_HEADERS:/)],
    ['the dev E2E with E2E_EXPECT_VERCEL_HEADERS "1"', (t) => { const a = dropLines('regression', isE2e, /E2E_EXPECT_VERCEL_HEADERS:/)(t); return a && addEnv('regression', isE2e, 'E2E_EXPECT_VERCEL_HEADERS: "1"')(a); }],
    ['E2E_TARGET hard-coded dev', (t) => { const a = dropLines('regression', isE2e, /E2E_TARGET:/)(t); return a && addEnv('regression', isE2e, 'E2E_TARGET: dev')(a); }],
    ['E2E_CSP_REPORT_ONLY on dev', (t) => addEnv('regression', isE2e, 'E2E_CSP_REPORT_ONLY: "1"')(t)],
    ['the health check reading dev on staging', (t) => editStep(t, 'regression', isHealth, (b) => { const out = b.map((l) => (l.includes('_SUPABASE_URL:') ? l.replace(/:\s*\$\{\{.*\}\}\s*$/, ': ${{ secrets.DEV_SUPABASE_URL }}') : l)); return out.join() === b.join() ? null : out; })],
  ],
  smokeOnly: [
    ['a secret in Smoke under prod rules', addEnv('regression', byName('Smoke under prod rules'), `E2E_ANON_KEY: ${sel('SUPABASE_PUBLISHABLE_KEY')}`)],
    ['E2E_EXPECT_APP_ENV production on the rehearsal', (t) => editStep(t, 'regression', byName('Smoke under prod rules'), (b) => { const out = b.map((l) => l.replace(/E2E_EXPECT_APP_ENV:.*$/, 'E2E_EXPECT_APP_ENV: production')); return out.join() === b.join() ? null : out; })],
    ['E2E_TARGET staging on the rehearsal', (t) => editStep(t, 'regression', byName('Smoke under prod rules'), (b) => { const out = b.map((l) => l.replace(/E2E_TARGET:.*$/, 'E2E_TARGET: staging')); return out.join() === b.join() ? null : out; })],
    ['no compare after the smoke', dropLines('regression', byName('Row counts after and compare'), /row-counts\.mjs compare/)],
    ['the row counts reading dev', (t) => editStep(t, 'regression', byName('Row counts before'), (b) => { const out = b.map((l) => (l.includes('E2E_SUPABASE_URL:') ? l.replace(/:\s*\$\{\{.*\}\}\s*$/, ': ${{ secrets.DEV_SUPABASE_URL }}') : l)); return out.join() === b.join() ? null : out; })],
  ],
  summary: [
    ['hosted rows on smoke_only', (t) => { const a = removeStep('regression', (b) => b.includes('scripts/regression-summary.mjs') && !b.includes('--hosted-row'))(t); return a && setKey('regression', (b) => b.includes('--hosted-row'), 'if', 'always()')(a); }],
    ['the summary not after a failure', setKey('regression', (b) => b.includes('--hosted-row'), 'if', null)],
    ['the old --job text', (t) => { const out = t.split('SQL checks never run against hosted projects').join('SQL checks never run against dev'); return out === t ? null : out; }],
    // FR-10 item 20 (00c 9c-fix-a).
    ['SUMMARY_BASE_URL missing from the Summary env', dropLines('regression', byName('Summary'), /^\s*SUMMARY_BASE_URL:/)],
    ['SUMMARY_BASE_URL missing from the smoke-only Summary env', dropLines('regression', byName('Summary (smoke only)'), /^\s*SUMMARY_BASE_URL:/)],
    ['the Preview URL as a literal in the smoke-only Summary run', summaryRunEdit('Summary (smoke only)', '"$SUMMARY_BASE_URL"', `"${PREVIEW_OUT}"`)],
    ['the expression back in the Summary run', summaryRunEdit('Summary', '"$SUMMARY_BASE_URL"', `"\${{ steps.preview.outputs.url || 'http://127.0.0.1:4173' }}"`)],
    ['SUMMARY_BASE_URL a literal in the smoke-only Summary env', summaryEnvEdit('Summary (smoke only)', PREVIEW_OUT)],
    ['SUMMARY_BASE_URL from a secret', summaryEnvEdit('Summary', "${{ secrets.STAGING_BASE_URL || 'http://127.0.0.1:4173' }}")],
  ],
  upload: [
    ['the artifact name without -smoke-only', (t) => editStep(t, 'regression', byUses('actions/upload-artifact'), (b) => { const out = b.map((l) => (/^\s*name:/.test(l) ? l.replace(/-smoke-only/g, '') : l)); return out.join() === b.join() ? null : out; })],
    ['the artifact name hard-coded dev', (t) => editStep(t, 'regression', byUses('actions/upload-artifact'), (b) => { const out = b.map((l) => (/^\s*name:/.test(l) ? l.replace('${{ env.TARGET }}', 'dev') : l)); return out.join() === b.join() ? null : out; })],
  ],
  prodSmoke: [
    ['a secret in the prod-smoke checkout', addEnv('prod-smoke', byUses('actions/checkout'), 'X: ${{ secrets.DEV_SUPABASE_URL }}')],
    ['a supabase step in prod-smoke', appendStep('prod-smoke', ['- name: Start Supabase', '  run: supabase start'])],
    ['a build step in prod-smoke', appendStep('prod-smoke', ['- name: Build', '  working-directory: web', '  run: npm run build'])],
    ['a Playwright cache step in prod-smoke', appendStep('prod-smoke', ['- name: Playwright browser cache', '  uses: actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9  # v6.1.0'])],
    ['a service key in the prod smoke env', addEnv('prod-smoke', isSmokeStep, 'E2E_SERVICE_ROLE_KEY: x')],
    ['the prod smoke against a Preview', (t) => editStep(t, 'prod-smoke', isSmokeStep, (b) => { const out = b.map((l) => l.replace('https://cc.pulsebay.in', 'https://pulsebay-cc-abc-team.vercel.app')); return out.join() === b.join() ? null : out; })],
    ['checkout without persist-credentials: false', dropLines('prod-smoke', byUses('actions/checkout'), /persist-credentials/)],
    ['the prod summary with a hosted row', (t) => editStep(t, 'prod-smoke', byRun(/regression-summary\.mjs/), (b) => { const at = b.findIndex((l) => l.includes('--playwright-json')); return at < 0 ? null : [...b.slice(0, at + 1), `${b[at].match(/^\s*/)[0]}--hosted-row "Hosted: email code on"`, ...b.slice(at + 1)]; })],
  ],
};
function dropLinesText(text, re) {
  const lines = text.split('\n');
  const out = lines.filter((l) => !re.test(l));
  return out.length === lines.length ? null : out.join('\n');
}
function editInput(text, input, key, value) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => new RegExp(`^ {6}${input}:\\s*$`).test(l));
  if (at < 0) return null;
  for (let i = at + 1; i < lines.length && indentOf(lines[i]) > 6; i++) {
    if (new RegExp(`^ {8}${key}:`).test(lines[i])) { lines[i] = `        ${key}: ${value}`; return lines.join('\n'); }
  }
  return null;
}

const FR1_CHECKS = {
  triggers: (t) => [...cronProblems(t), ...inputProblems(t)],
  target: (t) => [...concurrencyProblems(t), ...targetSpellingProblems(t)],
  jobs: jobProblems,
  secrets: secretPlacementProblems,
  parity: paritySecretProblems,
  matrix: (t) => [...stepMatrixProblems(t), ...gateProblems(t)],
  guardBuild: guardBuildProblems,
  referenceSkip: referenceSkipProblems,
  targetSteps: targetStepProblems,
  smokeOnly: smokeOnlyProblems,
  summary: summaryProblems,
  upload: uploadProblems,
  prodSmoke: prodSmokeProblems,
};

/** Runs check `name`'s negative controls on `text`: returns the mutations that were NOT flagged (or whose anchor was missing). */
function unflagged(name, text, { anchorsRequired }) {
  const out = [];
  for (const [label, mutate] of FR1_CONTROLS[name]) {
    const mutated = mutate(text);
    if (mutated === null) { if (anchorsRequired) out.push(`${label} (mutation anchor not found)`); continue; }
    if (mutated === text) { out.push(`${label} (mutation changed nothing)`); continue; }
    if (FR1_CHECKS[name](mutated).length === 0) out.push(label);
  }
  return out;
}

describe('00c FR-1 the FR-1 fixture (self-check: every check accepts a file written as FR-1 says)', () => {
  test('tests/hooks/fixtures/regression-fr1.yml passes every FR-1 check, and every 00b and 1a check on regression.yml', () => {
    const fx = readRepoFile(FR1_FIXTURE);
    for (const [name, check] of Object.entries(FR1_CHECKS)) assert.deepStrictEqual(check(fx), [], `check "${name}" on the fixture`);
    assert.equal(n4Comment(fx), N4_TEXT, 'N4 comment');
    assert.deepStrictEqual(reserveProblems(fx, 'regression', 1), [], 'N8 reserve step');
    assert.deepStrictEqual(startProblems(fx, 'regression', [...START_EXCLUDED, 'mailpit']), [], 'N8 start');
    assert.deepStrictEqual(pinProblems({ 'regression-fr1.yml': fx }).problems, [], 'N7 pins');
    assert.deepStrictEqual(pgVarProblems(fx), [], 'PG* variables');
    assert.deepStrictEqual(referenceProblems(fx), [], 'reference URL');
    assert.deepStrictEqual(parityUploadProblems(fx), [], 'parity upload');
    const parity = parityDevSteps(fx);
    assert.equal(parity.length, 1, 'one parity step');
    assert.deepStrictEqual(maskPipeProblems(parity[0]), [], 'N3 mask pipe');
    assert.deepStrictEqual(maskedErrorProblems(parity[0]), [], 'N3 masked error');
    assert.deepStrictEqual(emptySecretProblems(parity[0]), [], 'empty DEV_PARITY_DB_URL');
    assert.deepStrictEqual(devRunProblems(parity[0]), [], 'dev psql');
    assert.deepStrictEqual(emptySecretProblems(parity[0], 'staging'), [], 'empty STAGING_PARITY_DB_URL');
    assert.deepStrictEqual(devRunProblems(parity[0], 'staging'), [], 'staging psql');
    const steps = stepBlocks(jobLines(fx, 'regression'));
    assert.ok(/inputs\.prove_failure_email/.test(stepValue(steps[0], 'if') ?? ''), 'the deliberate-failure step is first');
  });

  test('the evaluator: status functions and the implied success()', () => {
    const ctx = { __failed: false, env: { TARGET: 'staging' }, inputs: { smoke_only: true } };
    assert.equal(ifRuns(null, ctx), true);
    assert.equal(ifRuns(null, { ...ctx, __failed: true }), false);
    assert.equal(ifRuns('always()', { ...ctx, __failed: true }), true);
    assert.equal(ifRuns("${{ env.TARGET == 'staging' }}", { ...ctx, __failed: true }), false, 'success() is implied without a status function');
    assert.equal(ifRuns("${{ always() && !(env.TARGET == 'staging' && inputs.smoke_only) }}", ctx), false);
    assert.equal(ghEval(T_EXPR, { inputs: {}, github: { event: { schedule: STAGING_CRON } } }), 'staging');
    assert.equal(ghEval(T_EXPR, { inputs: {}, github: { event: { schedule: DEV_CRON } } }), 'dev');
    assert.equal(ghEval(T_EXPR, { inputs: { target: 'prod' }, github: { event: {} } }), 'prod');
  });
});

describe('00c FR-1 negative controls (each mutation of the fixture, and of the real file once it passes, is flagged)', () => {
  for (const name of Object.keys(FR1_CONTROLS)) {
    test(`check "${name}": ${FR1_CONTROLS[name].length} mutations, each flagged`, () => {
      const fx = readRepoFile(FR1_FIXTURE);
      assert.deepStrictEqual(FR1_CHECKS[name](fx), [], `the fixture passes check "${name}"`);
      assert.deepStrictEqual(unflagged(name, fx, { anchorsRequired: true }), [], `unflagged mutations of the fixture (check "${name}")`);
      const real = readRepoFile(REGRESSION_YML);
      if (FR1_CHECKS[name](real).length === 0) {
        assert.deepStrictEqual(unflagged(name, real, { anchorsRequired: false }), [], `unflagged mutations of the real regression.yml (check "${name}")`);
      }
    });
  }
});

describe('00c FR-1 regression.yml: targets, secrets, staging steps, smoke_only and prod-smoke (AC-1, AC-4)', () => {
  test('FR-1.3, FR-1.5: the regression job runs for dev and staging only; prod-smoke only on a prod dispatch, exactly that if; permissions exactly contents (and deployments) read; prod-smoke timeout 15', () => {
    assert.deepStrictEqual(jobProblems(readRepoFile(REGRESSION_YML)), []);
  });

  test('FR-1.3: per kind of run, Find the Preview on staging only, Build on dev only, row counts and smoke under prod rules on staging smoke_only only (a dev smoke_only dispatch runs as dev), E2E tests otherwise; summary and upload always, the gate unless smoke_only; in FR-1.3 order', () => {
    const text = readRepoFile(REGRESSION_YML);
    assert.deepStrictEqual([...stepMatrixProblems(text), ...gateProblems(text)], []);
  });

  // 00c 7c-fix-a (architect, 2026-12-23): red until 7c-fix-b adds the step.
  test('FR-1.3.9a: "Build for the guards" (staging, smoke_only false) runs npm run build in web with env exactly VITE_SUPABASE_URL http://127.0.0.1:9, VITE_SUPABASE_PUBLISHABLE_KEY guards-only-not-a-key, VITE_APP_ENV dev; no secret and no expression outside its if', () => {
    assert.deepStrictEqual(guardBuildProblems(readRepoFile(REGRESSION_YML)), []);
  });

  // 00c 9c-fix-a (Stage 5 N1): red until 9c-fix-d adds the four ifs.
  test('FR-1.3 step 3 (Stage 5 N1): setup-cli, "Start reference Supabase (background)", "Wait for reference Supabase" and "Parity manifests" run on every non-prod run except staging smoke_only (the dev dispatch with smoke_only still runs them); on staging smoke_only no running step\'s env names STAGING_PARITY_DB_URL or DEV_PARITY_DB_URL', () => {
    assert.deepStrictEqual(referenceSkipProblems(readRepoFile(REGRESSION_YML)), []);
  });

  test('FR-1.3.5, 1.3.8, 1.3.11: the health check reads the target\'s URL and anon key and names it; Find the Preview runs exactly the FR-1.3.8 command with GH_TOKEN: ${{ github.token }} only; the E2E tests env per target (staging adds the Preview URL and E2E_EXPECT_VERCEL_HEADERS "1")', () => {
    assert.deepStrictEqual(targetStepProblems(readRepoFile(REGRESSION_YML)), []);
  });

  test('FR-1.3.10, 1.3.12, 1.3.13 (AC-4 rehearsal): Smoke under prod rules is the prod-smoke smoke step with the Preview URL and E2E_EXPECT_APP_ENV staging, no secret; the row counts before and after it read only the staging URL and key', () => {
    assert.deepStrictEqual(smokeOnlyProblems(readRepoFile(REGRESSION_YML)), []);
  });

  test('FR-1.5 (AC-4): prod-smoke has no secrets., steps exactly checkout (persist-credentials: false), setup-node, npm ci, Chromium, smoke, summary, upload; no supabase, psql, build or vite; smoke env exactly the five FR-1.5 keys; summary --target prod with no --hosted-row; artifact regression-evidence-prod[-attempt-<n>]', () => {
    assert.deepStrictEqual(prodSmokeProblems(readRepoFile(REGRESSION_YML)), []);
  });

  test('characterization (passes today, guards 5d): FR-1.4: the string PROD_ appears nowhere under .github/workflows', () => {
    assert.deepStrictEqual(prodSecretProblems(workflowTexts()), []);
    assert.deepStrictEqual(prodSecretProblems({ 'x.yml': 'env:\n  X: ${{ secrets.PROD_SUPABASE_URL }}\n' }), ['x.yml mentions PROD_'], 'negative control');
  });
});

describe('00c FR-7 / FR-3.2: one staging host constant (guard.ts ⇔ row-counts.mjs; 6a adds vercel.json)', () => {
  /** The 20-letter Supabase refs other than dev's in a file's code (comments removed). */
  const refsIn = (rel) => {
    const code = readRepoFile(rel).split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    return [...new Set([...code.matchAll(/\b([a-z]{20})\.supabase\.co\b/g)].map((m) => m[1]).filter((r) => r !== DEV_REF && r !== 'abcdefghijklmnopqrst'))];
  };
  test('web/e2e/fixtures/guard.ts and scripts/row-counts.mjs each hold exactly one staging host, the same one: texcenwknwziuqgunmzr.supabase.co (owner step A)', () => {
    const guardRefs = refsIn(join('web', 'e2e', 'fixtures', 'guard.ts'));
    const rowRefs = refsIn(join('scripts', 'row-counts.mjs'));
    assert.deepStrictEqual(rowRefs, [STAGING_REF], 'scripts/row-counts.mjs');
    assert.deepStrictEqual(guardRefs, [STAGING_REF], 'web/e2e/fixtures/guard.ts');
  });
});

// ---------------------------------------------------------------------------
// 00c step 6a: web/vercel.json (FR-5, FR-6.1, FR-6.2; T10 guard 2; AC-3 PR part).
// The rewrite and the five headers are copied here as literals now, before step 6d edits the
// file, and must stay byte for byte. The CSP is exactly FR-6.1's text with the staging ref, under
// exactly one CSP key, and the key follows the phase: Content-Security-Policy-Report-Only if and
// only if a workflow sets E2E_CSP_REPORT_ONLY: "1" (so step 8b adds cases and never rewrites
// this one). Every check is a pure function with negative controls planted in an in-memory copy.
// ---------------------------------------------------------------------------
const VERCEL_JSON = join('web', 'vercel.json');
const VERCEL_REWRITE_LITERAL = '"rewrites": [{ "source": "/((?!assets/|icons/).*)", "destination": "/index.html" }]';
const VERCEL_HEADER_LITERALS = [
  '{ "key": "X-Content-Type-Options", "value": "nosniff" }',
  '{ "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" }',
  '{ "key": "X-Frame-Options", "value": "DENY" }',
  '{ "key": "Strict-Transport-Security", "value": "max-age=63072000; includeSubDomains" }',
  '{ "key": "Permissions-Policy", "value": "camera=(), microphone=(), geolocation=()" }',
];
const VERCEL_FIVE = [
  ['X-Content-Type-Options', 'nosniff'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ['X-Frame-Options', 'DENY'],
  ['Strict-Transport-Security', 'max-age=63072000; includeSubDomains'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
];
const CSP_KEYS = ['Content-Security-Policy', 'Content-Security-Policy-Report-Only'];
// R1a step B7: production's own Supabase project, listed after staging's. Both, exactly.
const PROD_REF = 'xjgkztbtkstgpnqeclkp';
// 16 T10: then the two buckets that uploads go to straight from the browser, by their exact names.
const FR61_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://texcenwknwziuqgunmzr.supabase.co https://xjgkztbtkstgpnqeclkp.supabase.co https://pulsebay-cc-files.s3.ap-south-1.amazonaws.com https://pulsebay-cc-files-test.s3.ap-south-1.amazonaws.com; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'";
const VERCEL_GIT = { deploymentEnabled: { 'vercel-production': false } };

/** Every { key, value } header entry in vercel.json, with its block's source. */
function vercelHeaderEntries(config) {
  return (Array.isArray(config.headers) ? config.headers : []).flatMap((b) => (Array.isArray(b?.headers) ? b.headers : []).map((h) => ({ source: b.source, key: h?.key, value: h?.value })));
}
const isCspKey = (k) => typeof k === 'string' && CSP_KEYS.some((c) => c.toLowerCase() === k.toLowerCase());

/** FR-5/FR-6: the rewrite and five headers byte-identical to 00b's, nothing else but one CSP. */
function vercelKeptProblems(text) {
  const problems = [];
  let config;
  try { config = JSON.parse(text); } catch { return ['web/vercel.json is not JSON']; }
  if (!text.includes(VERCEL_REWRITE_LITERAL)) problems.push(`the rewrite line is not byte-identical to ${VERCEL_REWRITE_LITERAL}`);
  if (JSON.stringify(config.rewrites) !== JSON.stringify([{ source: '/((?!assets/|icons/).*)', destination: '/index.html' }])) problems.push(`rewrites is ${JSON.stringify(config.rewrites)}`);
  for (const lit of VERCEL_HEADER_LITERALS) if (!text.includes(lit)) problems.push(`the header entry ${lit} is not byte-identical`);
  const blocks = Array.isArray(config.headers) ? config.headers : [];
  if (blocks.length !== 1 || blocks[0]?.source !== '/(.*)') problems.push(`headers has ${blocks.length} block(s) (sources ${JSON.stringify(blocks.map((b) => b?.source))}), expected exactly one for "/(.*)"`);
  const nonCsp = vercelHeaderEntries(config).filter((h) => !isCspKey(h.key)).map((h) => [h.key, h.value]);
  if (JSON.stringify(nonCsp) !== JSON.stringify(VERCEL_FIVE)) problems.push(`the non-CSP headers are ${JSON.stringify(nonCsp)}, expected exactly the five, in order`);
  return problems;
}

/** FR-6.1: exactly one CSP key (either spelling), on "/(.*)", value exactly FR-6.1's text. */
function vercelCspProblems(text) {
  let config;
  try { config = JSON.parse(text); } catch { return ['web/vercel.json is not JSON']; }
  const csp = vercelHeaderEntries(config).filter((h) => isCspKey(h.key));
  if (csp.length !== 1) return [`web/vercel.json has ${csp.length} CSP header(s) (${JSON.stringify(csp.map((h) => h.key))}), expected exactly one`];
  const problems = [];
  if (!CSP_KEYS.includes(csp[0].key)) problems.push(`the CSP key is spelled ${JSON.stringify(csp[0].key)}`);
  if (csp[0].source !== '/(.*)') problems.push(`the CSP is on ${JSON.stringify(csp[0].source)}, not "/(.*)"`);
  if (csp[0].value !== FR61_CSP) problems.push(`the CSP value is ${JSON.stringify(csp[0].value)}, expected exactly FR-6.1's ${JSON.stringify(FR61_CSP)}`);
  return problems;
}

/**
 * True if any workflow's code (comments removed) sets E2E_CSP_REPORT_ONLY to "1" for some run:
 * a literal 1, or a ${{ }} expression that renders "1" for env.TARGET dev, staging or prod (the
 * shared E2E step sets it per target, e.g. ${{ env.TARGET == 'staging' && '1' || '' }}).
 */
const setsReportOnly = (texts) => Object.values(texts).some((t) =>
  [...codeOnly(t).matchAll(/^\s*E2E_CSP_REPORT_ONLY:\s*(.*?)\s*$/gm)].some((m) =>
    ['dev', 'staging', 'prod'].some((TARGET) => ghRender(m[1], { inputs: {}, github: {}, env: { TARGET } }) === '1')));

/** FR-6.2/6.3: the key is Content-Security-Policy-Report-Only iff a workflow sets E2E_CSP_REPORT_ONLY "1". */
function cspPhaseProblems(text, texts) {
  let config;
  try { config = JSON.parse(text); } catch { return ['web/vercel.json is not JSON']; }
  const keys = vercelHeaderEntries(config).filter((h) => isCspKey(h.key)).map((h) => h.key);
  if (keys.length !== 1) return [`web/vercel.json has ${keys.length} CSP header(s), expected exactly one`];
  const reportOnly = setsReportOnly(texts);
  const want = reportOnly ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy';
  return keys[0] === want ? [] : [`the CSP key is ${keys[0]}, but ${reportOnly ? 'a workflow sets E2E_CSP_REPORT_ONLY "1"' : 'no workflow sets E2E_CSP_REPORT_ONLY "1"'}, so it must be ${want}`];
}

/** FR-5 / T10 guard 2: git is exactly { deploymentEnabled: { "vercel-production": false } }; no ignoreCommand. */
function vercelGitProblems(text) {
  let config;
  try { config = JSON.parse(text); } catch { return ['web/vercel.json is not JSON']; }
  const problems = [];
  if (!('git' in config)) problems.push('web/vercel.json has no git key');
  else if (JSON.stringify(config.git) !== JSON.stringify(VERCEL_GIT)) problems.push(`git is ${JSON.stringify(config.git)}, expected exactly ${JSON.stringify(VERCEL_GIT)}`);
  problems.push(...vercelIgnoreProblems(config));
  return problems;
}
const vercelIgnoreProblems = (config) => ('ignoreCommand' in config ? [`web/vercel.json has an ignoreCommand key (${JSON.stringify(config.ignoreCommand)})`] : []);

/** An in-memory copy of today's file made correct for 6d (CSP after the five, the git key), for the controls. */
function correctVercelCopy(key = 'Content-Security-Policy-Report-Only') {
  const config = JSON.parse(readRepoFile(VERCEL_JSON));
  const block = config.headers.find((b) => b.source === '/(.*)');
  block.headers = block.headers.filter((h) => !isCspKey(h.key));
  block.headers.push({ key, value: FR61_CSP });
  config.git = structuredClone(VERCEL_GIT);
  delete config.ignoreCommand;
  // Re-serialise in the file's own one-line-per-entry layout, so the byte literals still hold.
  const entries = block.headers.map((h) => `      { "key": ${JSON.stringify(h.key)}, "value": ${JSON.stringify(h.value)} }`).join(',\n');
  const extra = Object.keys(config).filter((k) => !['rewrites', 'headers'].includes(k)).map((k) => `,\n  ${JSON.stringify(k)}: ${JSON.stringify(config[k])}`).join('');
  return `{\n  ${VERCEL_REWRITE_LITERAL},\n  "headers": [\n    { "source": "/(.*)", "headers": [\n${entries}\n    ] }\n  ]${extra}\n}\n`;
}
const plantJson = (text, fn) => { const c = JSON.parse(text); fn(c); return JSON.stringify(c, null, 2); };

describe('00c FR-5 / FR-6 web/vercel.json (step 6a; AC-3, T10 guard 2)', () => {
  test('characterization (passes today, guards 6d): the rewrite and the five headers are byte-identical to 00b\'s, in one "/(.*)" block, and nothing but one CSP is added to it', () => {
    assert.deepStrictEqual(vercelKeptProblems(readRepoFile(VERCEL_JSON)), []);
  });

  test('FR-6.1: exactly one CSP key, on "/(.*)", value exactly FR-6.1\'s text with the staging ref', () => {
    assert.deepStrictEqual(vercelCspProblems(readRepoFile(VERCEL_JSON)), []);
  });

  test('FR-6.2/6.3 phase pairing: the CSP key is Content-Security-Policy-Report-Only if and only if a workflow sets E2E_CSP_REPORT_ONLY: "1"', () => {
    assert.deepStrictEqual(cspPhaseProblems(readRepoFile(VERCEL_JSON), workflowTexts()), []);
  });

  test('FR-5 / T10 guard 2: git is exactly { "deploymentEnabled": { "vercel-production": false } }', () => {
    assert.deepStrictEqual(vercelGitProblems(readRepoFile(VERCEL_JSON)), []);
  });

  test('characterization (passes today, a guard): web/vercel.json has no ignoreCommand key', () => {
    assert.deepStrictEqual(vercelIgnoreProblems(JSON.parse(readRepoFile(VERCEL_JSON))), []);
  });

  test('negative controls: each mutation of a correct copy is flagged (and the correct copy is clean)', () => {
    const ro = correctVercelCopy('Content-Security-Policy-Report-Only');
    const en = correctVercelCopy('Content-Security-Policy');
    const withRO = { 'regression.yml': 'jobs:\n  r:\n    steps:\n      - env:\n          E2E_CSP_REPORT_ONLY: "1"\n' };
    const withoutRO = { 'regression.yml': 'jobs:\n  r:\n    steps:\n      - env:\n          # E2E_CSP_REPORT_ONLY: "1"\n          CI: "true"\n' };
    const withROExpr = { 'regression.yml': "jobs:\n  r:\n    steps:\n      - env:\n          E2E_CSP_REPORT_ONLY: ${{ env.TARGET == 'staging' && '1' || '' }}\n" };
    const withEmpty = { 'regression.yml': "jobs:\n  r:\n    steps:\n      - env:\n          E2E_CSP_REPORT_ONLY: ''\n          E2E_X: ${{ env.TARGET == 'nowhere' && '1' || '' }}\n" };
    // Self-checks: the correct copies pass every check.
    for (const t of [ro, en]) {
      assert.deepStrictEqual(vercelKeptProblems(t), [], 'kept: correct copy');
      assert.deepStrictEqual(vercelCspProblems(t), [], 'csp: correct copy');
      assert.deepStrictEqual(vercelGitProblems(t), [], 'git: correct copy');
    }
    assert.deepStrictEqual(cspPhaseProblems(ro, withRO), [], 'phase: report-only with the env');
    assert.deepStrictEqual(cspPhaseProblems(en, withoutRO), [], 'phase: enforced without the env (a commented line does not count)');
    assert.deepStrictEqual(cspPhaseProblems(ro, withROExpr), [], 'phase: report-only with the per-target expression');
    assert.deepStrictEqual(cspPhaseProblems(en, withEmpty), [], 'phase: enforced when the env never renders "1"');
    const flagged = (problems, what) => assert.ok(problems.length > 0, `not flagged: ${what}`);
    // T10 guard 2 (spec FR-5 test hooks).
    flagged(vercelGitProblems(plantJson(ro, (c) => { c.git.deploymentEnabled.main = false; })), '"main": false added to git.deploymentEnabled');
    flagged(vercelGitProblems(plantJson(ro, (c) => { c.ignoreCommand = 'exit 0'; })), 'an ignoreCommand added');
    flagged(vercelGitProblems(plantJson(ro, (c) => { delete c.git; })), 'git removed');
    flagged(vercelGitProblems(plantJson(ro, (c) => { c.git.deploymentEnabled['vercel-production'] = true; })), 'vercel-production: true');
    flagged(vercelGitProblems(plantJson(ro, (c) => { c.git.deploymentEnabled = { 'vercel-*': false }; })), 'a branch pattern instead of vercel-production');
    // CSP.
    flagged(vercelCspProblems(plantJson(ro, (c) => { c.headers[0].headers.push({ key: 'Content-Security-Policy', value: FR61_CSP }); })), 'both CSP keys');
    flagged(vercelCspProblems(ro.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")), "'unsafe-inline' added");
    flagged(vercelCspProblems(ro.replace('texcenwknwziuqgunmzr', 'abcdefghijklmnopqrst')), 'another Supabase ref');
    flagged(vercelCspProblems(ro.replace("; object-src 'none'", '')), 'object-src dropped');
    flagged(vercelCspProblems(plantJson(ro, (c) => { c.headers[0].headers = c.headers[0].headers.filter((h) => !isCspKey(h.key)); })), 'no CSP');
    flagged(vercelCspProblems(ro.replace('"Content-Security-Policy-Report-Only"', '"content-security-policy-report-only"')), 'the key in lower case');
    // Phase pairing.
    flagged(cspPhaseProblems(ro, withoutRO), 'report-only key with no workflow setting E2E_CSP_REPORT_ONLY');
    flagged(cspPhaseProblems(en, withRO), 'enforced key while a workflow sets E2E_CSP_REPORT_ONLY');
    flagged(cspPhaseProblems(en, withROExpr), 'enforced key while the per-target expression sets E2E_CSP_REPORT_ONLY on staging');
    flagged(cspPhaseProblems(ro, withEmpty), 'report-only key while E2E_CSP_REPORT_ONLY never renders "1"');
    // Kept bytes.
    flagged(vercelKeptProblems(ro.replace('"DENY"', '"SAMEORIGIN"')), 'X-Frame-Options changed');
    flagged(vercelKeptProblems(ro.replace('{ "key": "X-Frame-Options", "value": "DENY" }', '{"key": "X-Frame-Options", "value": "DENY"}')), 'an entry reformatted');
    flagged(vercelKeptProblems(plantJson(ro, (c) => { c.headers[0].headers = c.headers[0].headers.filter((h) => h.key !== 'Permissions-Policy'); })), 'Permissions-Policy removed');
    flagged(vercelKeptProblems(plantJson(ro, (c) => { c.headers[0].headers.push({ key: 'X-Extra', value: '1' }); })), 'an extra header');
    flagged(vercelKeptProblems(ro.replace('/index.html', '/app.html')), 'the rewrite changed');
  });
});

describe('00c FR-6.1 / FR-3.2: the staging host constant, vercel.json leg (step 6a)', () => {
  test('web/vercel.json\'s connect-src holds exactly one staging host, the one in guard.ts and row-counts.mjs: texcenwknwziuqgunmzr.supabase.co', () => {
    const config = JSON.parse(readRepoFile(VERCEL_JSON));
    const csp = vercelHeaderEntries(config).filter((h) => isCspKey(h.key));
    const connect = csp.flatMap((h) => String(h.value).split(';').map((d) => d.trim()).filter((d) => /^connect-src(\s|$)/.test(d)));
    assert.equal(connect.length, 1, `web/vercel.json has ${connect.length} connect-src directive(s), expected exactly one`);
    const refs = [...new Set([...connect[0].matchAll(/\bhttps:\/\/([a-z]{20})\.supabase\.co\b/g)].map((m) => m[1]).filter((r) => r !== DEV_REF))];
    assert.deepStrictEqual(refs, [STAGING_REF, PROD_REF], 'web/vercel.json connect-src');
    const guardText = readRepoFile(join('web', 'e2e', 'fixtures', 'guard.ts'));
    const rowText = readRepoFile(join('scripts', 'row-counts.mjs'));
    assert.ok(guardText.includes(`${STAGING_REF}.supabase.co`) && rowText.includes(`${STAGING_REF}.supabase.co`), 'guard.ts and row-counts.mjs hold the same host');
  });
});

// ---------------------------------------------------------------------------
// 00c step 8b: G7 phase 2, the enforced CSP (FR-6 phase 2; AC-3 enforced). Step 8c removes
// E2E_CSP_REPORT_ONLY from the shared E2E step (its only place) and renames the vercel.json key;
// these two cases keep both that way. 6a's phase-pairing case stays as it is.
// ---------------------------------------------------------------------------
/** Every code line (comment lines skipped) in any workflow that names E2E_CSP_REPORT_ONLY, as "file:line text". */
function reportOnlyLines(texts) {
  return Object.entries(texts).flatMap(([f, t]) => t.split(/\r?\n/).flatMap((l, i) =>
    (!l.trim().startsWith('#') && /\bE2E_CSP_REPORT_ONLY\b/.test(l) ? [`${f}:${i + 1} ${l.trim()}`] : [])));
}

/** FR-6 phase 2: exactly one CSP header, and its key is Content-Security-Policy. */
function enforcedCspProblems(text) {
  let config;
  try { config = JSON.parse(text); } catch { return ['web/vercel.json is not JSON']; }
  const keys = vercelHeaderEntries(config).filter((h) => isCspKey(h.key)).map((h) => h.key);
  if (keys.length !== 1) return [`web/vercel.json has ${keys.length} CSP header(s) (${JSON.stringify(keys)}), expected exactly one`];
  return keys[0] === 'Content-Security-Policy' ? [] : [`web/vercel.json's CSP key is ${keys[0]}, expected Content-Security-Policy (FR-6 phase 2, enforced)`];
}

describe('00c FR-6 phase 2: the CSP is enforced (step 8b; AC-3)', () => {
  test('no workflow sets E2E_CSP_REPORT_ONLY', () => {
    assert.deepStrictEqual(reportOnlyLines(workflowTexts()), [], 'a workflow still sets E2E_CSP_REPORT_ONLY');
  });

  test('the CSP key in web/vercel.json is Content-Security-Policy', () => {
    assert.deepStrictEqual(enforcedCspProblems(readRepoFile(VERCEL_JSON)), []);
  });

  test('self-check: each check passes a correct copy and flags each mutation', () => {
    const clean = { 'regression.yml': 'jobs:\n  r:\n    steps:\n      - env:\n          # E2E_CSP_REPORT_ONLY was removed in 8c\n          CI: "true"\n' };
    assert.deepStrictEqual(reportOnlyLines(clean), [], 'a comment line does not count');
    assert.deepStrictEqual(reportOnlyLines({ 'a.yml': 'x:\n  E2E_CSP_REPORT_ONLY: "1"\n' }), ['a.yml:2 E2E_CSP_REPORT_ONLY: "1"']);
    assert.ok(reportOnlyLines({ 'a.yml': "      E2E_CSP_REPORT_ONLY: ${{ env.TARGET == 'staging' && '1' || '' }}\n" }).length === 1, 'not flagged: the per-target expression');
    assert.ok(reportOnlyLines({ 'a.yml': "      E2E_CSP_REPORT_ONLY: ''\n" }).length === 1, 'not flagged: an empty value');
    assert.ok(reportOnlyLines({ 'a.yml': 'run: E2E_CSP_REPORT_ONLY=1 npx playwright test\n' }).length === 1, 'not flagged: set inline in a run line');
    assert.deepStrictEqual(enforcedCspProblems(correctVercelCopy('Content-Security-Policy')), []);
    const flagged = (p, what) => assert.ok(p.length > 0, `not flagged: ${what}`);
    flagged(enforcedCspProblems(correctVercelCopy('Content-Security-Policy-Report-Only')), 'the report-only key');
    flagged(enforcedCspProblems(plantJson(correctVercelCopy('Content-Security-Policy'), (c) => { c.headers[0].headers.push({ key: 'Content-Security-Policy-Report-Only', value: FR61_CSP }); })), 'both keys');
    flagged(enforcedCspProblems(plantJson(correctVercelCopy('Content-Security-Policy'), (c) => { c.headers[0].headers = c.headers[0].headers.filter((h) => !isCspKey(h.key)); })), 'no CSP');
    flagged(enforcedCspProblems(correctVercelCopy('Content-Security-Policy').replace('"Content-Security-Policy"', '"content-security-policy"')), 'the key in lower case');
  });
});

// ---------------------------------------------------------------------------
// 00c step 9c-fix-a (Stage 5 I1; spec FR-1.3 step 17, architecture.md "Workflows"): no `${{`
// inside any `run:` in any workflow. A value from an expression reaches the shell only through
// the step's env as a quoted "$NAME". A step's name:, if:, env: and with: may use expressions.
// Red until 9c-fix-d: today exactly the two Summary steps in regression.yml break it.
// ---------------------------------------------------------------------------
/** The step name around line `at` (the `- ` line above it at `stepIndent`), or "(unnamed, line n)". */
function stepNameAround(lines, at, stepIndent) {
  let start = at;
  while (start > 0 && !(indentOf(lines[start]) === stepIndent && /^\s*- /.test(lines[start]))) start--;
  for (let i = start; i < lines.length; i++) {
    if (i > start && !isBlankOrComment(lines[i]) && indentOf(lines[i]) <= stepIndent) break;
    const m = /^\s*(?:-\s+)?name:\s*(.*?)\s*$/.exec(lines[i]);
    if (m && (i === start || indentOf(lines[i]) === stepIndent + 2)) return unquote(m[1]);
  }
  return `(unnamed, line ${at + 1})`;
}

/** Every `run:` (inline, `|` or `>-` block, or a plain scalar running on) holding `${{`, as "file: step "name"". */
function runExpressionProblems(texts) {
  const problems = [];
  for (const [file, text] of Object.entries(texts)) {
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = /^(\s*)(-\s+)?run:(?:\s(.*))?$/.exec(lines[i]);
      if (!m) continue;
      const keyCol = m[1].length + (m[2] ? m[2].length : 0);
      const body = [m[3] ?? ''];
      let j = i + 1;
      for (; j < lines.length; j++) {
        if (lines[j].trim() === '') continue;
        if (indentOf(lines[j]) <= keyCol) break;
        body.push(lines[j]);
      }
      if (body.some((l) => l.includes('${{'))) problems.push(`${file}: step "${stepNameAround(lines, i, keyCol - 2)}" has \${{ inside run:`);
      i = j - 1;
    }
  }
  return problems;
}

describe('00c FR-1.3.17 (Stage 5 I1): no ${{ inside any run: in .github/workflows/*.yml', () => {
  test('no workflow has ${{ inside a run: (inline, | or >- block); expressions only in name:, if:, env: and with:', () => {
    assert.deepStrictEqual(runExpressionProblems(workflowTexts()), []);
  });

  test('self-check: a correct copy is clean; each planted ${{ in a run is flagged; ${{ in name:, if:, env: and with: is not', () => {
    const fx = readRepoFile(FR1_FIXTURE);
    assert.deepStrictEqual(runExpressionProblems({ 'regression-fr1.yml': fx }), [], 'the FR-1 fixture (the correct copy) is clean');
    const flaggedOnce = (text, step, what) => assert.deepStrictEqual(runExpressionProblems({ 'x.yml': text }), [`x.yml: step "${step}" has \${{ inside run:`], `not flagged exactly once: ${what}`);
    // Negative controls on the correct copy.
    const summaryBack = editStep(fx, 'regression', byName('Summary (smoke only)'), (b) => { const out = b.map((l) => l.split('"$SUMMARY_BASE_URL"').join('"${{ steps.preview.outputs.url }}"')); return out.join('\n') === b.join('\n') ? null : out; });
    assert.ok(summaryBack, 'anchor: "$SUMMARY_BASE_URL" in the smoke-only Summary run');
    flaggedOnce(summaryBack, 'Summary (smoke only)', '${{ steps.preview.outputs.url }} back in a Summary >- line');
    const pipeBlock = editStep(fx, 'regression', isHealth, (b) => { const out = b.map((l) => l.replace('echo "$TARGET auth health check passed."', 'echo "${{ env.TARGET }} auth health check passed."')); return out.join('\n') === b.join('\n') ? null : out; });
    assert.ok(pipeBlock, 'anchor: the health check echo line');
    flaggedOnce(pipeBlock, 'Check ${{ env.TARGET }} is up', '${{ env.TARGET }} in a run: | line');
    const inline = appendStep('regression', ['- name: Echo the target', '  run: echo ${{ inputs.target }}'])(fx);
    flaggedOnce(inline, 'Echo the target', 'an inline run: echo ${{ inputs.target }}');
    const unnamed = appendStep('regression', ['- run: echo ${{ github.sha }}'])(fx);
    assert.equal(runExpressionProblems({ 'x.yml': unnamed }).length, 1, 'not flagged: an unnamed inline - run: step');
    const folded = appendStep('regression', ['- name: Folded', '  run: >-', '    echo one', '    ${{ env.TARGET }}'])(fx);
    flaggedOnce(folded, 'Folded', 'a ${{ on a later line of a >- block');
    // Positive controls: expressions outside run: are allowed.
    const allowed = [
      'jobs:',
      '  j:',
      '    if: ${{ inputs.target != \'prod\' }}',
      '    steps:',
      '      - name: Check ${{ env.TARGET }} is up',
      '        if: ${{ env.TARGET == \'staging\' }}',
      '        env:',
      '          URL: ${{ steps.preview.outputs.url }}',
      '          SUITES: >-',
      '            web=${{ needs.web.result }}',
      '            db=${{ needs.db.result }}',
      '        run: |',
      '          echo "$URL"',
      '          echo "$SUITES"',
      '      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9  # v7.0.2',
      '        with:',
      '          name: evidence-${{ env.TARGET }}',
      '      - name: After a run block',
      '        run: echo done',
      '        env:',
      '          X: ${{ github.sha }}',
      '',
    ].join('\n');
    assert.deepStrictEqual(runExpressionProblems({ 'ok.yml': allowed }), [], '${{ in name:, if:, env: (incl. a >- value) and with: is not flagged');
  });
});

// ---------------------------------------------------------------------------
// 00c step 9c-fix-a (Stage 5 N2; spec T2 amendment, FR-2, FR-3.2, FR-3.5): one Preview host rule,
// -pulsebay-ai\.vercel\.app, written once in each of the three places, and no `.vercel.app` suffix
// check left (like the staging-constant check above). Red until 9c-fix-b (guard.ts, smoke.spec.ts)
// and 9c-fix-d (find-preview.mjs).
// ---------------------------------------------------------------------------
const HOST_RULE_FILES = [join('scripts', 'find-preview.mjs'), join('web', 'e2e', 'fixtures', 'guard.ts'), join('web', 'e2e', 'smoke', 'smoke.spec.ts')];
const HOST_RULE_RE = /-pulsebay-ai\\{1,2}\.vercel\\{1,2}\.app/g;
function hostRuleProblems(texts) {
  const problems = [];
  for (const [file, text] of Object.entries(texts)) {
    const code = text.split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    const n = (code.match(HOST_RULE_RE) ?? []).length;
    if (n !== 1) problems.push(`${file}: the host rule -pulsebay-ai\\.vercel\\.app appears ${n} times in code (expected exactly once)`);
    if (/endsWith\(\s*["'`]\.vercel\.app["'`]\s*\)/.test(text)) problems.push(`${file}: still has endsWith(".vercel.app")`);
  }
  return problems;
}

describe('00c Stage 5 N2: one Preview host rule in find-preview.mjs, guard.ts and smoke.spec.ts', () => {
  test('each of scripts/find-preview.mjs, web/e2e/fixtures/guard.ts and web/e2e/smoke/smoke.spec.ts holds -pulsebay-ai\\.vercel\\.app exactly once, and none has endsWith(".vercel.app")', () => {
    assert.deepStrictEqual(hostRuleProblems(Object.fromEntries(HOST_RULE_FILES.map((f) => [f, readRepoFile(f)]))), []);
  });

  test('self-check: the rule once is clean; twice, missing, or with endsWith(".vercel.app") left is flagged', () => {
    const good = 'const PREVIEW_HOST = /^[a-z0-9][a-z0-9-]*-pulsebay-ai\\.vercel\\.app$/;\n// a comment may say https://*-pulsebay-ai.vercel.app or even -pulsebay-ai\\.vercel\\.app\n';
    assert.deepStrictEqual(hostRuleProblems({ 'a.ts': good }), []);
    assert.deepStrictEqual(hostRuleProblems({ 'a.mjs': 'const R = new RegExp("^https://[a-z0-9][a-z0-9-]*-pulsebay-ai\\\\.vercel\\\\.app/?$");\n' }), [], 'a RegExp string with doubled backslashes counts');
    const flagged = (t, what) => assert.ok(hostRuleProblems({ 'a.ts': t }).length > 0, `not flagged: ${what}`);
    flagged(`${good}const B = /-pulsebay-ai\\.vercel\\.app$/;\n`, 'the rule twice');
    flagged('const ok = host.endsWith(".vercel.app");\n', 'no rule, the old suffix check');
    flagged(`${good}const ok = host.endsWith('.vercel.app');\n`, 'the rule plus the old suffix check');
    flagged('const ok = /pulsebay-ai\\.vercel\\.app$/.test(host);\n', 'the suffix without its leading hyphen');
  });
});

// ---------------------------------------------------------------------------
// The page text of failed browser tests (scripts/failed-pages.mjs) reaches the log of a failed dev
// run only: never a staging or prod run (their output stays as it was), and with no secret in the
// step. Its hiding and size rules are in tests/tools/failed-pages.test.mjs.
// ---------------------------------------------------------------------------
const FAILED_PAGES_RUN = 'node scripts/failed-pages.mjs --target "$TARGET" --results web/test-results/e2e/results.json';
function failedPagesProblems(text) {
  const problems = [];
  const steps = stepBlocks(jobLines(text, 'regression'));
  const uses = steps.filter((s) => s.includes('failed-pages.mjs'));
  if (uses.length !== 1 || codeOnly(text).split('failed-pages.mjs').length !== 2) return [`${uses.length} failed-pages steps in the regression job (expected 1, and none elsewhere)`];
  if (runOf(uses[0]).trim() !== FAILED_PAGES_RUN) problems.push(`the step runs ${JSON.stringify(runOf(uses[0]).trim())}`);
  if (childOf(uses[0].split('\n'), 'env') || /\bsecrets\./.test(uses[0])) problems.push('the step has an env or reads a secret');
  for (const [label, run] of Object.entries(RUNS)) {
    if (expectedTarget(run) === 'prod') continue;
    for (const failed of [false, true]) {
      const running = runningSteps(text, 'regression', run, { failed });
      const at = running.findIndex((s) => s.run.includes('failed-pages.mjs'));
      const wanted = failed && expectedTarget(run) === 'dev';
      if ((at >= 0) !== wanted) problems.push(`${label}, ${failed ? 'failed' : 'green'}: the step ${at >= 0 ? 'runs' : 'does not run'}`);
    }
  }
  if (steps.indexOf(uses[0]) < steps.findIndex((s) => stepName(s) === 'E2E tests')) problems.push('the step is before E2E tests');
  return problems;
}

describe('regression.yml: the page text of failed browser tests, dev only', () => {
  test('one step after E2E tests, on failed dev runs only, with no secret', () => {
    assert.deepStrictEqual(failedPagesProblems(readRepoFile(REGRESSION_YML)), []);
  });

  test('negative controls: staging too, on green runs, a secret, and no step are each flagged', () => {
    const text = readRepoFile(REGRESSION_YML);
    const edit = (from, to) => {
      const out = editStep(text, 'regression', (b) => b.includes('failed-pages.mjs'), (b) => b.map((l) => l.replace(from, to)));
      assert.ok(out && out !== text, `mutation anchor not found: ${from}`);
      return out;
    };
    const flagged = (t, what) => assert.ok(failedPagesProblems(t).length > 0, `not flagged: ${what}`);
    flagged(edit(" && env.TARGET == 'dev'", ''), 'every target');
    flagged(edit('failure()', 'always()'), 'green runs');
    flagged(edit(/^(\s*)run: .*$/, '$&\n$1env:\n$1  KEY: ${{ secrets.DEV_SUPABASE_ANON_KEY }}'), 'a secret');
    flagged(edit('failed-pages.mjs', 'other.mjs'), 'no step');
  });
});
