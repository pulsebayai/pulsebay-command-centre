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
  // 00c FR-10 item 7 (approved 2026-12-21), the --hosted-json half (the smoke_only half is 5a's):
  // unchanged names and order, plus --hosted-json web/test-results/hosted-rows.json (FR-4 N1).
  test('the summary step runs if: always(), passes the 11 --hosted-row names in FR-8 order, character for character, and --hosted-json web/test-results/hosted-rows.json', () => {
    const steps = stepBlocks(jobLines(readRepoFile(REGRESSION_YML), 'regression'));
    const summary = steps.filter((s) => s.includes('scripts/regression-summary.mjs'));
    assert.equal(summary.length, 1, 'exactly one step runs scripts/regression-summary.mjs');
    assert.match(stepValue(summary[0], 'if') ?? '', /^(\$\{\{\s*)?always\(\)(\s*\}\})?$/, 'summary step if: always()');
    const flags = summary[0].match(/--hosted-row\b/g) ?? [];
    const names = [...summary[0].matchAll(/--hosted-row\s+(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2]);
    assert.equal(names.length, flags.length, 'every --hosted-row value is quoted');
    assert.deepStrictEqual(names, HOSTED_ROW_NAMES);
    const json = [...summary[0].matchAll(/--hosted-json\s+(['"]?)([^\s'"]+)\1/g)].map((m) => m[2]);
    assert.deepStrictEqual(json, [HOSTED_ROWS_JSON], `the summary passes --hosted-json ${HOSTED_ROWS_JSON} once`);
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

/** The regression job's steps that read secrets.DEV_PARITY_DB_URL. */
const parityDevSteps = (text) => stepBlocks(jobLines(text, 'regression')).filter((s) => s.includes(PARITY_SECRET));

/** FR-7 step 6 / spec AC-7: DEV_PARITY_DB_URL only in the parity step's env. */
function paritySecretProblems(text) {
  const steps = parityDevSteps(text);
  if (steps.length === 0) return ['no step in the regression job reads secrets.DEV_PARITY_DB_URL (no parity step)'];
  const problems = [];
  if (steps.length > 1) problems.push(`secrets.DEV_PARITY_DB_URL is read in ${steps.length} steps`);
  const step = steps[0];
  const env = childOf(step.split('\n'), 'env');
  const envText = env ? env.lines.join('\n') : '';
  if (!/^\s*DEV_PARITY_DB_URL:\s*\$\{\{\s*secrets\.DEV_PARITY_DB_URL\s*\}\}\s*$/m.test(envText)) {
    problems.push('the parity step env has no "DEV_PARITY_DB_URL: ${{ secrets.DEV_PARITY_DB_URL }}" line');
  }
  const inStep = step.split(PARITY_SECRET).length - 1;
  const inEnv = envText.split(PARITY_SECRET).length - 1;
  if (inStep !== inEnv) problems.push('secrets.DEV_PARITY_DB_URL appears in the parity step outside its env');
  const total = codeOnly(text).split(PARITY_SECRET).length - 1;
  const inSteps = steps.reduce((n, s) => n + s.split(PARITY_SECRET).length - 1, 0);
  if (total !== inSteps) problems.push('secrets.DEV_PARITY_DB_URL appears outside the steps (workflow- or job-level)');
  const run = childOf(step.split('\n'), 'run');
  const runText = run ? [run.value, ...run.lines].join('\n') : '';
  for (const must of ['tests/parity/manifest.sql', 'dev.txt', 'dev.error.txt']) {
    if (!runText.includes(must)) problems.push(`the parity step's run does not mention ${must}`);
  }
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
 * Runs the step's run script with DEV_PARITY_DB_URL = devUrl and the fake psql.
 * mode: 'ok' (the dev URL answers a manifest) or 'fail' (exit 2, the URL in stderr).
 */
function runParityStep(step, devUrl, mode) {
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
    const ctx = { inputs: {}, github: { workspace: root, run_attempt: '1' }, env: { TARGET: 'dev' }, runner: { temp: root } };
    const env = {
      PATH: `${bin}:${process.env.PATH}`, HOME: root, LANG: 'C.UTF-8', TMPDIR: root,
      GITHUB_WORKSPACE: root, RUNNER_TEMP: root, TARGET: 'dev',
      FAKE_PSQL_LOG: log, FAKE_REFERENCE_URL: REFERENCE_URL, FAKE_DEV_URL: devUrl, FAKE_DEV_MODE: mode,
    };
    const stepEnv = childOf(step.split('\n'), 'env');
    for (const l of stepEnv ? stepEnv.lines : []) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*):\s*(.*?)\s*$/.exec(l);
      if (!m) continue;
      if (m[2].includes(PARITY_SECRET)) env[m[1]] = devUrl;
      else if (/\bsecrets\./.test(m[2])) env[m[1]] = '';
      else { try { env[m[1]] = ghRender(m[2], ctx); } catch { env[m[1]] = unquote(m[2]); } }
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
    return {
      status: r.status, output: `${r.stdout ?? ''}${r.stderr ?? ''}`, calls,
      devTxt: read('dev.txt'), devError: read('dev.error.txt'),
      continueOnError: unquote(stepValue(step, 'continue-on-error') ?? '') === 'true',
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Plan 6c (a): an empty DEV_PARITY_DB_URL writes dev.error.txt and never runs psql on dev. */
function emptySecretProblems(step) {
  const r = runParityStep(step, '', 'ok');
  const problems = [];
  if (r.status !== 0 && !r.continueOnError) problems.push(`the step exits ${r.status} with an empty DEV_PARITY_DB_URL (it must continue): ${r.output.trim().slice(0, 300)}`);
  if (r.devError === null) problems.push('no dev.error.txt with an empty DEV_PARITY_DB_URL');
  else if (r.devError.trim() !== 'DEV_PARITY_DB_URL is not set') problems.push(`dev.error.txt is "${r.devError.trim()}", not "DEV_PARITY_DB_URL is not set"`);
  if (r.devTxt !== null) problems.push(`dev.txt was written with an empty DEV_PARITY_DB_URL: "${r.devTxt.trim()}"`);
  const fallback = r.calls.filter((c) => !c.includes('--version') && !c.some((a) => a.includes(REFERENCE_URL)));
  if (fallback.length) problems.push(`psql ran without an explicit URL (it would read PG* variables or local defaults): psql ${fallback[0].map((a) => JSON.stringify(a)).join(' ')}`);
  return problems;
}

/** Plan 6c (c): psql -X -v ON_ERROR_STOP=1 into a temp file; dev.txt only on exit 0; stderr URL-stripped. */
function devRunProblems(step) {
  const problems = [];
  const ok = runParityStep(step, FAKE_DEV_URL, 'ok');
  if (ok.status !== 0 && !ok.continueOnError) problems.push(`success: the step exits ${ok.status}`);
  if (ok.devTxt !== 'relation dev kind=r owner=postgres rls=t force=f\n') problems.push(`success: dev.txt is ${JSON.stringify(ok.devTxt)}, not the dev manifest`);
  if (ok.devError !== null) problems.push('success: dev.error.txt was written');
  const devCall = ok.calls.find((c) => c.some((a) => a.includes(FAKE_DEV_URL)));
  if (!devCall) problems.push('success: psql never ran with DEV_PARITY_DB_URL');
  else {
    if (!devCall.includes('-X')) problems.push('the dev psql has no -X');
    if (!devCall.join(' ').includes('ON_ERROR_STOP=1')) problems.push('the dev psql has no ON_ERROR_STOP=1');
    if (!devCall.some((a) => a.endsWith('tests/parity/manifest.sql'))) problems.push('the dev psql does not run tests/parity/manifest.sql');
  }
  const bad = runParityStep(step, FAKE_DEV_URL, 'fail');
  if (bad.status !== 0 && !bad.continueOnError) problems.push(`failure: the step exits ${bad.status} (it must continue)`);
  if (bad.devTxt !== null) problems.push(`failure: dev.txt was written (${JSON.stringify(bad.devTxt)}); it must be moved into place only on exit 0`);
  if (bad.devError === null) problems.push('failure: no dev.error.txt');
  else {
    if (!bad.devError.includes('password authentication failed')) problems.push(`failure: dev.error.txt lacks psql's error: ${JSON.stringify(bad.devError)}`);
    for (const f of ['postgres://', 'postgresql://', 'not-a-real-password']) {
      if (bad.devError.toLowerCase().includes(f)) problems.push(`failure: dev.error.txt contains "${f}"`);
    }
    if (!bad.devError.includes('<url removed>')) problems.push('failure: dev.error.txt does not say <url removed> where the URL was');
  }
  return problems;
}

/** A parity step written as plan 6c describes it, for the self-checks only. */
const GOOD_STEP = [
  '      - name: Parity manifests',
  '        env:',
  '          DEV_PARITY_DB_URL: ${{ secrets.DEV_PARITY_DB_URL }}',
  '        run: |',
  '          mkdir -p web/test-results/parity',
  "          ls supabase/migrations/*.sql | sed -E 's#.*/([0-9]+)_.*#\\1#' > web/test-results/parity/files.txt",
  `          psql -X -v ON_ERROR_STOP=1 -At ${REFERENCE_URL} -f tests/parity/manifest.sql > web/test-results/parity/reference.txt`,
  '          if [ -z "$DEV_PARITY_DB_URL" ]; then',
  '            echo "DEV_PARITY_DB_URL is not set" > web/test-results/parity/dev.error.txt',
  '            exit 0',
  '          fi',
  '          tmp=$(mktemp)',
  '          if psql -X -v ON_ERROR_STOP=1 -At "$DEV_PARITY_DB_URL" -f tests/parity/manifest.sql > "$tmp" 2> "$tmp.err"; then',
  '            mv "$tmp" web/test-results/parity/dev.txt',
  '          else',
  "            sed -E 's#postgres(ql)?://[^[:space:]]*#<url removed>#g' \"$tmp.err\" > web/test-results/parity/dev.error.txt",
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

describe('00b S6a regression.yml: the parity step (FR-7 step 6; plan 6c a-c)', () => {
  test('DEV_PARITY_DB_URL only in the parity step env; no secret at workflow or job level', () => {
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
  const real = () => {
    const base = withoutParitySteps(readRepoFile(REGRESSION_YML));
    assert.deepStrictEqual(parityDevSteps(base), [], 'self-check base: no step reads secrets.DEV_PARITY_DB_URL');
    assert.deepStrictEqual(referenceProblems(base), ['no step writes reference.txt from tests/parity/manifest.sql'], 'self-check base: no reference step');
    return base;
  };

  test('the self-check base removes only the parity step from the real regression.yml', () => {
    const text = readRepoFile(REGRESSION_YML);
    const base = real();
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
  });

  test('secret placement: the secret also in E2E tests, at job level, inline in run, or in two steps is flagged', () => {
    const text = real();
    const lines = withStep(text, GOOD_STEP).split('\n');
    const e2eEnv = lines.findIndex((l, i) => i > lines.findIndex((x) => /- name: E2E tests\s*$/.test(x)) && /^\s+env:\s*$/.test(l));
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
    assert.match(GOOD_STEP[7], /-z "\$DEV_PARITY_DB_URL"/, 'self-check anchor: the empty check');
    assert.match(GOOD_STEP[9], /^\s+exit 0$/, 'self-check anchor: exit 0');
    const noEmpty = [...GOOD_STEP.slice(0, 7), ...GOOD_STEP.slice(11)];
    assert.ok(emptySecretProblems(onlyStep(withStep(real(), noEmpty))).some((p) => p.startsWith('psql ran without an explicit URL')), 'psql "" is flagged');
    const direct = replaceLine(GOOD_STEP, 'if psql -X', '          if psql -X -v ON_ERROR_STOP=1 -At "$DEV_PARITY_DB_URL" -f tests/parity/manifest.sql > web/test-results/parity/dev.txt 2> "$tmp.err"; then');
    const directStep = replaceLine(direct, 'mv "$tmp"', '            true');
    assert.ok(devRunProblems(onlyStep(withStep(real(), directStep))).some((p) => p.startsWith('failure: dev.txt was written')), 'a direct > dev.txt is flagged');
    const unstripped = replaceLine(GOOD_STEP, '<url removed>', '            cp "$tmp.err" web/test-results/parity/dev.error.txt');
    assert.ok(devRunProblems(onlyStep(withStep(real(), unstripped))).some((p) => p.includes('contains "postgresql://"')), 'an unstripped URL is flagged');
    const noX = replaceLine(GOOD_STEP, 'if psql -X', '          if psql -At "$DEV_PARITY_DB_URL" -f tests/parity/manifest.sql > "$tmp" 2> "$tmp.err"; then');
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
    const text = removeSteps(readRepoFile(REGRESSION_YML), 'regression', isGateStep);
    assert.deepStrictEqual(stepBlocks(jobLines(text, 'regression')).filter(isGateStep), [], 'self-check base: no gate step');
    const gateStep = (ifLine, run = GATE_RUN, extra = []) => ['', '      - name: Hosted-row gate', ...(ifLine ? [`        if: ${ifLine}`] : []), ...extra, `        run: ${run}`];
    const append = (add) => `${text.replace(/\s*$/, '')}\n${add.join('\n')}\n`;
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
      'another file': append(gateStep('always()', 'node scripts/hosted-gate.mjs --file web/test-results/other.json --expect 11')),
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
