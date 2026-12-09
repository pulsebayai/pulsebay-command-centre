// Playwright projects per target: spec 00b FR-7 "Playwright config", Test strategy "AC-7 in
// detail" (tests/tools/playwright-projects.test.mjs). Tester-owned.
//
// S6a holds one case (moved from 9a at the Stage 3a gate, item a): the `hosted` project
// exists only when E2E_TARGET=dev. 9a adds, below the S6a case: `speed-data` per target,
// globalTimeout per target, and the `hosted` titles = the 11 FR-8 names = the 11 names in
// regression.yml.
//
// Reads `config.projects` from `playwright test --list --reporter=json`. Spec files are
// loaded but no test runs, no web server starts and nothing touches the network. A spec
// may refuse at load (smoke refuses when web/dist has no build-target.json, as in the CI
// `web` job, which runs test:hooks before the build); that is reported in `errors` and
// does not change the project list, so it is not asserted here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('../../web/', import.meta.url));
const BASE_PROJECTS = ['guards', 'fixtures', 'auth', 'e2e', 'smoke'];

/** The configured project names for a target, from Playwright's JSON list output. */
function listProjects(target) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (k.startsWith('E2E_') || k.startsWith('PLAYWRIGHT_') || k === 'CI' || k === 'GITHUB_ACTIONS') delete env[k];
  }
  env.E2E_TARGET = target;
  const args = ['playwright', 'test', '-c', 'e2e/playwright.config.ts', '--list', '--reporter=json'];
  return new Promise((resolve, reject) => {
    // A non-zero exit (a spec refusing at load) still prints the report, so only the JSON counts.
    execFile('npx', args, { cwd: WEB, env, encoding: 'utf8', timeout: 9_500, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      try {
        let report;
        try {
          report = JSON.parse(stdout);
        } catch {
          assert.fail(`E2E_TARGET=${target}: playwright --list printed no JSON report (${err?.message ?? 'exit 0'}):\n${(stderr || stdout).slice(0, 2000)}`);
        }
        const names = (report.config?.projects ?? []).map((p) => p.name);
        for (const p of BASE_PROJECTS) assert.ok(names.includes(p), `E2E_TARGET=${target}: project "${p}" is listed (got ${names.join(', ')})`);
        resolve(names);
      } catch (e) {
        reject(e);
      }
    });
  });
}

test('`hosted` is listed only when E2E_TARGET=dev', { timeout: 10_000 }, async () => {
  const [local, dev] = await Promise.all([listProjects('local'), listProjects('dev')]);
  assert.ok(!local.includes('hosted'), `E2E_TARGET=local lists a hosted project: ${local.join(', ')}`);
  assert.ok(dev.includes('hosted'), `E2E_TARGET=dev lists no hosted project: ${dev.join(', ')}`);
  assert.equal(dev.filter((n) => n === 'hosted').length, 1, 'exactly one hosted project on dev');
});

// ── 9a additions (spec 00b FR-7 "Playwright config", FR-8, Test strategy "AC-7 in detail") ──

const REGRESSION_YML = fileURLToPath(new URL('../../.github/workflows/regression.yml', import.meta.url));

/** FR-8: the 11 hosted row names, in the order regression.yml passes them. */
const FR8_HOSTED_ROWS = [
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

/**
 * The JSON report of `playwright test --list` for a target (undefined: E2E_TARGET unset).
 * Same isolation as listProjects: E2E_*, PLAYWRIGHT_*, CI and GITHUB_ACTIONS removed.
 */
function listReport(target) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (k.startsWith('E2E_') || k.startsWith('PLAYWRIGHT_') || k === 'CI' || k === 'GITHUB_ACTIONS') delete env[k];
  }
  if (target !== undefined) env.E2E_TARGET = target;
  const label = `E2E_TARGET=${target ?? '(unset)'}`;
  const args = ['playwright', 'test', '-c', 'e2e/playwright.config.ts', '--list', '--reporter=json'];
  return new Promise((resolve, reject) => {
    execFile('npx', args, { cwd: WEB, env, encoding: 'utf8', timeout: 9_500, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      try {
        let report;
        try {
          report = JSON.parse(stdout);
        } catch {
          assert.fail(`${label}: playwright --list printed no JSON report (${err?.message ?? 'exit 0'}):\n${(stderr || stdout).slice(0, 2000)}`);
        }
        const names = (report.config?.projects ?? []).map((p) => p.name);
        for (const p of BASE_PROJECTS) assert.ok(names.includes(p), `${label}: project "${p}" is listed (got ${names.join(', ')})`);
        resolve({ report, names });
      } catch (e) {
        reject(e);
      }
    });
  });
}

/** Every listed test title in one project, from the report's suite tree. */
function titlesIn(report, project) {
  const out = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) if (t.projectName === project) out.push(spec.title);
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const s of report.suites ?? []) walk(s);
  return out;
}

test('`speed-data` is listed only when E2E_TARGET=dev (with `hosted`); neither when local or unset', { timeout: 10_000 }, async () => {
  const [local, unset, dev] = await Promise.all([listReport('local'), listReport(undefined), listReport('dev')]);
  for (const [label, { names }] of [['local', local], ['unset', unset]]) {
    assert.ok(!names.includes('speed-data'), `E2E_TARGET=${label} lists a speed-data project: ${names.join(', ')}`);
    assert.ok(!names.includes('hosted'), `E2E_TARGET=${label} lists a hosted project: ${names.join(', ')}`);
  }
  assert.equal(dev.names.filter((n) => n === 'speed-data').length, 1, `E2E_TARGET=dev lists exactly one speed-data project (got ${dev.names.join(', ')})`);
  assert.equal(dev.names.filter((n) => n === 'hosted').length, 1, 'exactly one hosted project on dev');
});

test('globalTimeout is 25 minutes when E2E_TARGET=dev and 12 minutes otherwise', { timeout: 10_000 }, async () => {
  const [local, unset, dev] = await Promise.all([listReport('local'), listReport(undefined), listReport('dev')]);
  assert.equal(local.report.config?.globalTimeout, 720_000, 'E2E_TARGET=local globalTimeout (ms)');
  assert.equal(unset.report.config?.globalTimeout, 720_000, 'E2E_TARGET unset globalTimeout (ms)');
  assert.equal(dev.report.config?.globalTimeout, 1_500_000, 'E2E_TARGET=dev globalTimeout (ms)');
});

test('the `hosted` test titles are exactly the 11 FR-8 names, each once', { timeout: 10_000 }, async () => {
  const { report } = await listReport('dev');
  const titles = titlesIn(report, 'hosted');
  const missing = FR8_HOSTED_ROWS.filter((n) => !titles.includes(n));
  const extra = titles.filter((t) => !FR8_HOSTED_ROWS.includes(t));
  assert.deepStrictEqual(
    { missing, extra, count: titles.length },
    { missing: [], extra: [], count: FR8_HOSTED_ROWS.length },
    `hosted titles on dev (${titles.length}): ${JSON.stringify(titles)}`,
  );
});

test('the 11 FR-8 names are the 11 --hosted-row names in regression.yml, in order', () => {
  const code = readFileSync(REGRESSION_YML, 'utf8')
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');
  const flags = code.match(/--hosted-row\b/g) ?? [];
  const names = [...code.matchAll(/--hosted-row\s+(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2]);
  assert.equal(names.length, flags.length, 'every --hosted-row value is quoted');
  assert.deepStrictEqual(names, FR8_HOSTED_ROWS);
});
