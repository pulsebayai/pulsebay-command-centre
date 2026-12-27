// Playwright projects per target: spec 00b FR-7 "Playwright config", Test strategy "AC-7 in
// detail" (tests/tools/playwright-projects.test.mjs). Tester-owned.
//
// S6a holds one case (moved from 9a at the Stage 3a gate, item a): the `hosted` project
// exists only when E2E_TARGET=dev. 9a adds, below the S6a case: `speed-data` per target,
// globalTimeout per target, and the `hosted` titles = the 14 FR-8 names (11, 06b's 2 and 06c's 1) = the 14 names in
// regression.yml.
//
// Reads `playwright test --list --reporter=json --project=<one>`. Spec files are loaded but
// no test runs, no web server starts and nothing touches the network. `config.projects`
// always lists every configured project, whichever project is selected.
//
// Each listing selects one project so it never loads a spec that needs a built app: smoke
// refuses at load when web/dist has no build-target.json, as in the CI `web` job, which runs
// test:hooks before the build (9c CI fix, run 48254911688: an all-project --list then had
// one load error and no suites, so the hosted titles read as 0). The project-list and
// globalTimeout cases list `guards` (Node-only helper cases, on every target); the titles
// case lists `hosted` (with its dependencies `auth` and `speed-data`). Every listing fails
// loudly if the report carries any load error, rather than showing an empty list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('../../web/', import.meta.url));
const BASE_PROJECTS = ['guards', 'fixtures', 'auth', 'e2e', 'smoke'];

/** The configured project names for a target (listing only `guards`; see the header). */
async function listProjects(target) {
  return (await listReport(target)).names;
}

// 00c FR-10 item 14 (approved 2026-12-21): `hosted` and `speed-data` on dev and staging (once
// each), never on local, unset or prod; globalTimeout 25 minutes for dev and staging, 12 for the
// rest. prod is read with listProd() below (only `smoke` exists there, so `guards` can't be listed).
test('`hosted` is listed only when E2E_TARGET is dev or staging (once each); never local, unset or prod', { timeout: 15_000 }, async () => {
  const [local, unset, dev, staging, prod] = await Promise.all([listProjects('local'), listProjects(undefined), listProjects('dev'), listProjects('staging'), listProd()]);
  for (const [label, names] of [['local', local], ['unset', unset], ['prod', prod.names]]) {
    assert.ok(!names.includes('hosted'), `E2E_TARGET=${label} lists a hosted project: ${names.join(', ')}`);
  }
  for (const [label, names] of [['dev', dev], ['staging', staging]]) {
    assert.equal(names.filter((n) => n === 'hosted').length, 1, `exactly one hosted project on ${label} (got ${names.join(', ')})`);
  }
});

// ── 9a additions (spec 00b FR-7 "Playwright config", FR-8, Test strategy "AC-7 in detail") ──

const REGRESSION_YML = fileURLToPath(new URL('../../.github/workflows/regression.yml', import.meta.url));

/** FR-8, 06b AC-22 and 06c AC-26: the 14 hosted row names, in the order regression.yml passes them. */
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
  'Hosted: email job ran',
  'Hosted: test email accepted by SES',
  'Hosted: sample proposal accepted by SES',
];

/**
 * The JSON report of `playwright test --list --project=<project>` for a target (undefined:
 * E2E_TARGET unset). E2E_*, PLAYWRIGHT_*, CI and GITHUB_ACTIONS are removed from the child's
 * environment. Fails if the report has no JSON, any load error, no suites, or misses a base
 * project.
 */
function listReport(target, project = 'guards', extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (k.startsWith('E2E_') || k.startsWith('PLAYWRIGHT_') || k === 'CI' || k === 'GITHUB_ACTIONS') delete env[k];
  }
  if (target !== undefined) env.E2E_TARGET = target;
  Object.assign(env, extra);
  const label = `E2E_TARGET=${target ?? '(unset)'}${Object.entries(extra).map(([k, v]) => ` ${k}=${v}`).join('')} --project=${project}`;
  const args = ['playwright', 'test', '-c', 'e2e/playwright.config.ts', '--list', '--reporter=json', `--project=${project}`];
  return new Promise((resolve, reject) => {
    execFile('npx', args, { cwd: WEB, env, encoding: 'utf8', timeout: 9_500, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      try {
        let report;
        try {
          report = JSON.parse(stdout);
        } catch {
          assert.fail(`${label}: playwright --list printed no JSON report (${err?.message ?? 'exit 0'}):\n${(stderr || stdout).slice(0, 2000)}`);
        }
        const errors = (report.errors ?? []).map((e) => (e.message ?? String(e)).split('\n')[0]);
        assert.deepStrictEqual(errors, [], `${label}: playwright --list reported load errors`);
        assert.ok((report.suites ?? []).length > 0, `${label}: playwright --list listed no suites`);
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

test('`speed-data` is listed only when E2E_TARGET is dev or staging (with `hosted`); never local, unset or prod', { timeout: 15_000 }, async () => {
  const [local, unset, dev, staging, prod] = await Promise.all([listReport('local'), listReport(undefined), listReport('dev'), listReport('staging'), listProd()]);
  for (const [label, { names }] of [['local', local], ['unset', unset], ['prod', prod]]) {
    assert.ok(!names.includes('speed-data'), `E2E_TARGET=${label} lists a speed-data project: ${names.join(', ')}`);
    assert.ok(!names.includes('hosted'), `E2E_TARGET=${label} lists a hosted project: ${names.join(', ')}`);
  }
  for (const [label, { names }] of [['dev', dev], ['staging', staging]]) {
    assert.equal(names.filter((n) => n === 'speed-data').length, 1, `E2E_TARGET=${label} lists exactly one speed-data project (got ${names.join(', ')})`);
    assert.equal(names.filter((n) => n === 'hosted').length, 1, `exactly one hosted project on ${label}`);
  }
});

test('globalTimeout is 25 minutes for dev and staging, and 12 minutes for local, unset and prod', { timeout: 15_000 }, async () => {
  const [local, unset, dev, staging, prod] = await Promise.all([listReport('local'), listReport(undefined), listReport('dev'), listReport('staging'), listProd()]);
  assert.equal(local.report.config?.globalTimeout, 720_000, 'E2E_TARGET=local globalTimeout (ms)');
  assert.equal(unset.report.config?.globalTimeout, 720_000, 'E2E_TARGET unset globalTimeout (ms)');
  assert.equal(dev.report.config?.globalTimeout, 1_500_000, 'E2E_TARGET=dev globalTimeout (ms)');
  assert.equal(staging.report.config?.globalTimeout, 1_500_000, 'E2E_TARGET=staging globalTimeout (ms)');
  assert.equal(prod.report?.config?.globalTimeout, 720_000, 'E2E_TARGET=prod globalTimeout (ms)');
});

test('the `hosted` test titles are exactly the 14 names, each once', { timeout: 10_000 }, async () => {
  const { report } = await listReport('dev', 'hosted');
  const titles = titlesIn(report, 'hosted');
  const missing = FR8_HOSTED_ROWS.filter((n) => !titles.includes(n));
  const extra = titles.filter((t) => !FR8_HOSTED_ROWS.includes(t));
  assert.deepStrictEqual(
    { missing, extra, count: titles.length },
    { missing: [], extra: [], count: FR8_HOSTED_ROWS.length },
    `hosted titles on dev (${titles.length}): ${JSON.stringify(titles)}`,
  );
});

test('the 14 names are the 14 --hosted-row names in regression.yml, in order', () => {
  const code = readFileSync(REGRESSION_YML, 'utf8')
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');
  const flags = code.match(/--hosted-row\b/g) ?? [];
  const names = [...code.matchAll(/--hosted-row\s+(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2]);
  assert.equal(names.length, flags.length, 'every --hosted-row value is quoted');
  assert.deepStrictEqual(names, FR8_HOSTED_ROWS);
});

// ── 00c step 5a (spec 00c FR-3.4, AC-1, AC-4; Test strategy "Config (playwright-projects.test.mjs)") ──
// prod defines only `smoke`, so it is listed through `--project=smoke` with the env a real prod
// smoke run carries (E2E_BASE_URL, E2E_EXPECT_APP_ENV); smoke's load-time rules make no request
// (guard.spec.ts proves that), and --list runs nothing. The config's throws are read from the
// child's output: a config that throws loads no project, so there is no JSON report.

const PROD_LIST_ENV = { E2E_BASE_URL: 'https://cc.pulsebay.in', E2E_EXPECT_APP_ENV: 'production' };
// 00c 9c-fix-a (spec FR-10 item 18): the prod listing below passes it through smoke's load-time host
// rule, which accepts only https://*-pulsebay-ai.vercel.app after Stage 5 N2; same cases, real shape.
const PREVIEW = 'https://pulsebay-abc123def-pulsebay-ai.vercel.app';

/** A raw `playwright test --list` child: { code, stdout, stderr, report|null }. Never fails by itself. */
function listRaw(vars, project) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (k.startsWith('E2E_') || k.startsWith('PLAYWRIGHT_') || k.startsWith('VITE_') || k === 'CI' || k === 'GITHUB_ACTIONS') delete env[k];
  }
  Object.assign(env, vars);
  const args = ['playwright', 'test', '-c', 'e2e/playwright.config.ts', '--list', '--reporter=json', `--project=${project}`];
  return new Promise((resolve) => {
    execFile('npx', args, { cwd: WEB, env, encoding: 'utf8', timeout: 9_500, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      let report = null;
      try { report = JSON.parse(stdout); } catch { report = null; }
      resolve({ code: err ? (err.code ?? 1) : 0, stdout, stderr, report });
    });
  });
}

/** prod's project names, read through --project=smoke. */
async function listProd(vars = PROD_LIST_ENV) {
  const r = await listRaw({ E2E_TARGET: 'prod', ...vars }, 'smoke');
  const names = (r.report?.config?.projects ?? []).map((p) => p.name);
  return { ...r, names };
}

test('E2E_TARGET=staging (no E2E_EXPECT_VERCEL_HEADERS) lists exactly guards, fixtures, auth, e2e, smoke, speed-data, hosted', { timeout: 15_000 }, async () => {
  // The `csp` case with E2E_EXPECT_VERCEL_HEADERS=1 is step 7a's; this one never changes.
  const [plain, preview] = await Promise.all([listReport('staging'), listReport('staging', 'guards', { E2E_BASE_URL: PREVIEW })]);
  const want = ['guards', 'fixtures', 'auth', 'e2e', 'smoke', 'speed-data', 'hosted'];
  assert.deepStrictEqual(plain.names, want, 'E2E_TARGET=staging');
  assert.deepStrictEqual(preview.names, want, `E2E_TARGET=staging E2E_BASE_URL=${PREVIEW}`);
});

test('characterization: E2E_TARGET=dev lists no csp project, even with E2E_EXPECT_VERCEL_HEADERS=1', { timeout: 15_000 }, async () => {
  const { names } = await listReport('dev', 'guards', { E2E_EXPECT_VERCEL_HEADERS: '1' });
  assert.deepStrictEqual(names, ['guards', 'fixtures', 'auth', 'e2e', 'smoke', 'speed-data', 'hosted']);
});

test('E2E_TARGET=prod with E2E_BASE_URL lists exactly [smoke], with no load error (AC-4)', { timeout: 15_000 }, async () => {
  for (const vars of [PROD_LIST_ENV, { E2E_BASE_URL: PREVIEW, E2E_EXPECT_APP_ENV: 'staging' }]) {
    const r = await listProd(vars);
    const label = `E2E_TARGET=prod E2E_BASE_URL=${vars.E2E_BASE_URL}`;
    assert.deepStrictEqual(r.names, ['smoke'], `${label}: configured projects`);
    assert.deepStrictEqual((r.report?.errors ?? []).map((e) => (e.message ?? String(e)).split('\n')[0]), [], `${label}: load errors`);
    assert.ok((r.report?.suites ?? []).length > 0, `${label}: smoke's tests are listed`);
  }
});

test('E2E_TARGET=prod without E2E_BASE_URL: the config throws "E2E_TARGET=prod needs E2E_BASE_URL"', { timeout: 15_000 }, async () => {
  const r = await listRaw({ E2E_TARGET: 'prod' }, 'smoke');
  assert.notEqual(r.code, 0, 'the listing fails');
  assert.ok(`${r.stdout}\n${r.stderr}`.includes('E2E_TARGET=prod needs E2E_BASE_URL'), `output:\n${`${r.stdout}\n${r.stderr}`.slice(0, 2000)}`);
});

test('a remote E2E_BASE_URL with E2E_TARGET=local or dev: the config throws, naming the URL and "only E2E_TARGET=staging or prod"', { timeout: 15_000 }, async () => {
  const results = await Promise.all(['local', 'dev'].map((t) => listRaw({ E2E_TARGET: t, E2E_BASE_URL: PREVIEW }, 'guards')));
  ['local', 'dev'].forEach((t, i) => {
    const out = `${results[i].stdout}\n${results[i].stderr}`;
    assert.notEqual(results[i].code, 0, `E2E_TARGET=${t}: the listing fails`);
    assert.ok(out.includes('only E2E_TARGET=staging or prod') && out.includes(PREVIEW), `E2E_TARGET=${t} output:\n${out.slice(0, 2000)}`);
  });
});

test('characterization: E2E_TARGET=local with E2E_BASE_URL=http://127.0.0.1:4173 (today\'s local preview reuse) is allowed', { timeout: 15_000 }, async () => {
  const { names } = await listReport('local', 'guards', { E2E_BASE_URL: 'http://127.0.0.1:4173' });
  assert.deepStrictEqual(names, BASE_PROJECTS);
});

// ── 00c step 7a (spec 00c FR-3.4, FR-6.7; Test strategy "Config (playwright-projects.test.mjs)") ──
// The `csp` project (csp/csp.spec.ts, read-only, depends on `auth`) is defined only when
// E2E_TARGET=staging and E2E_EXPECT_VERCEL_HEADERS=1. Red before 7a's config change: no `csp`
// project exists. The never-listed case guards the change (green before and after).

const FLAG = { E2E_EXPECT_VERCEL_HEADERS: '1' };
const CSP_SELF_CHECK = 'self-check: the deployed CSP header fires one inline-script event in the listener';

test('E2E_TARGET=staging with E2E_EXPECT_VERCEL_HEADERS=1 lists csp (once), after guards, fixtures, auth, e2e, smoke, speed-data, hosted', { timeout: 15_000 }, async () => {
  const [plain, preview] = await Promise.all([listReport('staging', 'guards', FLAG), listReport('staging', 'guards', { ...FLAG, E2E_BASE_URL: PREVIEW })]);
  const want = ['guards', 'fixtures', 'auth', 'e2e', 'smoke', 'speed-data', 'hosted', 'csp'];
  assert.deepStrictEqual(plain.names, want, 'E2E_TARGET=staging E2E_EXPECT_VERCEL_HEADERS=1');
  assert.deepStrictEqual(preview.names, want, `E2E_TARGET=staging E2E_EXPECT_VERCEL_HEADERS=1 E2E_BASE_URL=${PREVIEW}`);
});

test('the csp project loads csp/csp.spec.ts with no load error, depends on auth (and so fixtures) only, and its first test is the self-check', { timeout: 15_000 }, async () => {
  const { report } = await listReport('staging', 'csp', { ...FLAG, E2E_BASE_URL: PREVIEW });
  // The JSON report carries no `dependencies` field; `--project=csp` lists csp's dependencies' tests too.
  const listed = ['guards', 'fixtures', 'auth', 'e2e', 'smoke', 'speed-data', 'hosted', 'csp'].filter((p) => titlesIn(report, p).length > 0);
  assert.deepStrictEqual(listed, ['fixtures', 'auth', 'csp'], '--project=csp runs fixtures, auth and csp only');
  const titles = titlesIn(report, 'csp');
  assert.ok(titles.length > 1, `the csp project lists the self-check and the route tests (got ${JSON.stringify(titles)})`);
  assert.equal(titles[0], CSP_SELF_CHECK, `first csp test (titles: ${JSON.stringify(titles)})`);
  assert.equal(titles.filter((t) => t === CSP_SELF_CHECK).length, 1, 'the self-check is listed once');
});

test('guard: csp is never listed for dev (with the flag), local, unset or prod (with or without the flag), or staging without the flag', { timeout: 15_000 }, async () => {
  const [dev, local, localFlag, unset, unsetFlag, staging, prod, prodFlag] = await Promise.all([
    listReport('dev', 'guards', FLAG),
    listReport('local'),
    listReport('local', 'guards', FLAG),
    listReport(undefined),
    listReport(undefined, 'guards', FLAG),
    listReport('staging'),
    listProd(),
    listProd({ ...PROD_LIST_ENV, ...FLAG }),
  ]);
  const rows = [
    ['dev E2E_EXPECT_VERCEL_HEADERS=1', dev.names],
    ['local', local.names],
    ['local E2E_EXPECT_VERCEL_HEADERS=1', localFlag.names],
    ['unset', unset.names],
    ['unset E2E_EXPECT_VERCEL_HEADERS=1', unsetFlag.names],
    ['staging (no flag)', staging.names],
    ['prod', prod.names],
    ['prod E2E_EXPECT_VERCEL_HEADERS=1', prodFlag.names],
  ];
  for (const [label, names] of rows) {
    assert.ok(names.length > 0, `E2E_TARGET=${label}: some project is listed (no load failure)`);
    assert.ok(!names.includes('csp'), `E2E_TARGET=${label} lists a csp project: ${names.join(', ')}`);
  }
  assert.deepStrictEqual(prodFlag.names, ['smoke'], 'prod with the flag: exactly [smoke]');
});
