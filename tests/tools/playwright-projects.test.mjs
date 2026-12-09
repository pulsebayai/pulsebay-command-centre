// Playwright projects per target: spec 00b FR-7 "Playwright config", Test strategy "AC-7 in
// detail" (tests/tools/playwright-projects.test.mjs). Tester-owned.
//
// S6a holds one case only (moved from 9a at the Stage 3a gate, item a): the `hosted` project
// exists only when E2E_TARGET=dev. 9a adds `speed-data`, globalTimeout per target, and the
// `hosted` titles = the 11 FR-8 names = the 11 names in regression.yml.
//
// Reads `config.projects` from `playwright test --list --reporter=json`. Spec files are
// loaded but no test runs, no web server starts and nothing touches the network. A spec
// may refuse at load (smoke refuses when web/dist has no build-target.json, as in the CI
// `web` job, which runs test:hooks before the build); that is reported in `errors` and
// does not change the project list, so it is not asserted here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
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
