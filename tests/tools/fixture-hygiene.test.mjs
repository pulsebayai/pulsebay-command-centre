// Fixture hygiene policy: spec 00b Test strategy "Fixtures and hygiene"; architecture.md
// "Regulated data never in fixtures". Tester-owned. A policy check: it passes on a clean tree,
// and its non-vacuity is the verifier's negative control (a planted file with an
// x@pulsebay.in address under a fixtures/ folder makes it fail), plus the in-memory detector
// cases at the end of this file.
//
// Scope (walked on disk, so an untracked planted file is seen too; node_modules, .git, dist,
// test-results, playwright-report and the git-ignored web/e2e/.auth sign-ins are skipped):
//   fixture files   every file with a `fixtures` folder in its path (web/e2e/fixtures/**,
//                   tests/tools/fixtures/**, and any new one).
//   other e2e files web/e2e/** outside a fixtures folder, and tests/parity/**.
// tests/*.sql is out of scope (its @pulsebay.in users are recorded known debt and run only
// against the local cctest database).
//
// Rules:
//   1. Fixture files: every email address is @example.test, except the guard-negative strings
//      named in GUARD_NEGATIVES for the one file that holds them (they test that the guard
//      refuses non-fixture addresses). regression@pulsebay.in is never in a fixture file
//      (FR-5: never in users.ts).
//   2. Other e2e files: every email address ends in .test, except regression@pulsebay.in,
//      the one real address (FR-5, a Pulsebay-owned alias, not a fixture), and only in the
//      files in REAL_ADDRESS_FILES (hosted.spec.ts sends it the nightly code; fixtures.setup.ts
//      and helpers/service.ts assert it is in dev's non-fixture snapshot, plan 3c).
//      (Settled at 7c/7d: the @example.test rule applies to fixture files only.)
//   3. Every scanned file: no PAN-, GSTIN-, CIN-, IFSC- or Aadhaar-shaped string (12 digits,
//      plain or grouped 4-4-4, or masked as XXXX XXXX 1234). One exception: the app's own
//      GSTIN placeholder (APP_EXAMPLE_GSTIN, made-up: Sankar, 2026-12-09) inside its refusal
//      text in the run-sh CI captures (APP_EXAMPLE_LINE).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'test-results', 'playwright-report', '.auth']);

const REAL_ADDRESS = 'regression@pulsebay.in';
const REAL_ADDRESS_FILES = new Set(['web/e2e/hosted/hosted.spec.ts', 'web/e2e/fixtures.setup.ts', 'web/e2e/helpers/service.ts']);

/** Guard-negative strings: the guard must refuse each one (fixtures/guard.spec.ts only). */
const GUARD_NEGATIVES = new Map([
  [
    'web/e2e/fixtures/guard.spec.ts',
    new Set([
      'e2e-staff@example.com',
      'e2e-staff@notexample.test',
      'e2e-staff@example.test.evil.example',
      'e2e-other@example.com',
      'jaqwsprupfztbsondmpc.supabase.co@evil.example',
      'a@x.test',
      'b@x.test',
    ]),
  ],
]);

// An address: local part, "@", dotted domain whose last label starts with a letter (so npm
// specifiers such as pkg@1.2.3 are not addresses).
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z][A-Za-z0-9-]*/g;

const REGULATED = [
  ['PAN', /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g],
  ['GSTIN', /\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]\b/g],
  ['CIN', /\b[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}\b/g],
  ['IFSC', /\b[A-Z]{4}0[A-Z0-9]{6}\b/g],
  // "-" also bounds the plain and grouped forms, so the last group of a uuid is not a match.
  ['Aadhaar', /(?<![0-9A-Za-z-])[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}(?![0-9A-Za-z-])/g],
  ['masked Aadhaar', /(?<![0-9A-Za-z-])[Xx*]{4}[ -]?[Xx*]{4}[ -]?[0-9]{4}(?![0-9A-Za-z-])/g],
];

/**
 * The one known regulated-shaped string: the app's own GSTIN example in its "That GSTIN
 * doesn't look right." refusal (migration 20261128000003 and Billing.tsx), captured verbatim
 * from CI in the run-sh fixtures (accepted at 00a). Sankar confirmed on 2026-12-09 that it is
 * not any firm's real GSTIN. Allowed only as that exact GSTIN-shaped match, on a line holding
 * that refusal text, in those files (narrowed at 9c from "any GSTIN or PAN shape", verifier 9b).
 */
const APP_EXAMPLE_LINE = "That GSTIN doesn't look right.";
const APP_EXAMPLE_GSTIN = '34AAACP1234A1Z5';
const isAppExample = (path, kind, match, line) =>
  /^tests\/tools\/fixtures\/run-sh\/[^/]+\.txt$/.test(path) && kind === 'GSTIN' && match === APP_EXAMPLE_GSTIN && line.includes(APP_EXAMPLE_LINE);

/** Repo-relative paths with "/" separators. */
const rel = (abs) => relative(REPO, abs).split(sep).join('/');
const isFixtureFile = (p) => p.split('/').slice(0, -1).includes('fixtures');
const inScope = (p) => isFixtureFile(p) || p.startsWith('web/e2e/') || p.startsWith('tests/parity/');

function walk(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) walk(abs, out);
    else if (entry.isFile() && inScope(rel(abs))) out.push(rel(abs));
  }
  return out;
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

/** Every policy problem in one file's text, as `<path>:<line>: <reason>`. Pure. */
function problemsIn(path, text) {
  const problems = [];
  const fixture = isFixtureFile(path);
  for (const m of text.matchAll(EMAIL)) {
    const email = m[0];
    const lower = email.toLowerCase();
    const at = `${path}:${lineOf(text, m.index)}`;
    if (fixture) {
      if (lower.endsWith('@example.test')) continue;
      if (GUARD_NEGATIVES.get(path)?.has(email)) continue;
      problems.push(`${at}: ${email} is not an @example.test address (fixture file)`);
    } else {
      if (lower.endsWith('.test')) continue;
      if (lower === REAL_ADDRESS && REAL_ADDRESS_FILES.has(path)) continue;
      problems.push(`${at}: ${email} does not end in .test`);
    }
  }
  const lines = text.split('\n');
  for (const [kind, re] of REGULATED) {
    for (const m of text.matchAll(re)) {
      const n = lineOf(text, m.index);
      if (isAppExample(path, kind, m[0], lines[n - 1])) continue;
      problems.push(`${path}:${n}: ${kind}-shaped string`);
    }
  }
  return problems;
}

test('fixture hygiene: no non-fixture address, no regulated-data shapes in fixtures, web/e2e or tests/parity', () => {
  const files = walk(REPO, []).sort();
  // Non-vacuity of the walk: the files the rules are about are in scope.
  for (const must of ['web/e2e/fixtures/users.ts', 'web/e2e/fixtures/guard.spec.ts', 'web/e2e/hosted/hosted.spec.ts', 'web/e2e/fixtures.setup.ts', 'tests/parity/manifest.sql']) {
    assert.ok(files.includes(must), `${must} is scanned`);
  }
  assert.ok(files.some((p) => p.startsWith('tests/tools/fixtures/')), 'tests/tools/fixtures/** is scanned');
  assert.ok(files.some((p) => p.startsWith('web/e2e/fixtures/hosted/')), 'web/e2e/fixtures/hosted/** is scanned');
  assert.ok(!files.some((p) => p.split('/').includes('node_modules')), 'node_modules is not scanned');

  const problems = [];
  for (const p of files) {
    const buf = readFileSync(join(REPO, p));
    if (buf.includes(0)) continue; // binary
    problems.push(...problemsIn(p, buf.toString('utf8')));
  }
  assert.deepStrictEqual(problems, [], `${problems.length} problem(s) in ${files.length} scanned files`);
});

test('every allowed exception is still present (no stale allowlist entry)', () => {
  for (const [path, negatives] of GUARD_NEGATIVES) {
    const text = readFileSync(join(REPO, path), 'utf8');
    for (const s of negatives) assert.ok(text.includes(s), `${path} no longer holds the guard-negative ${s}; remove it from GUARD_NEGATIVES`);
  }
  const run = readdirSync(join(REPO, 'tests/tools/fixtures/run-sh')).filter((f) => f.endsWith('.txt'));
  assert.ok(
    run.some((f) =>
      readFileSync(join(REPO, 'tests/tools/fixtures/run-sh', f), 'utf8')
        .split('\n')
        .some((l) => l.includes(APP_EXAMPLE_LINE) && l.includes(APP_EXAMPLE_GSTIN)),
    ),
    `no run-sh capture holds "${APP_EXAMPLE_LINE}" with the placeholder; remove the app-example exception`,
  );
  for (const path of REAL_ADDRESS_FILES) {
    assert.ok(readFileSync(join(REPO, path), 'utf8').includes(REAL_ADDRESS), `${path} no longer holds ${REAL_ADDRESS}; remove it from REAL_ADDRESS_FILES`);
  }
});

// Detector cases on in-memory text. The regulated shapes are assembled at run time from
// repeated characters, so no PAN-, GSTIN-, CIN-, IFSC- or Aadhaar-shaped literal sits in
// this file.
test('detectors: the policy flags what it is meant to flag', () => {
  const F = 'web/e2e/fixtures/new-fixture.json';
  const S = 'web/e2e/specs/new.spec.ts';
  const H = 'web/e2e/hosted/hosted.spec.ts';
  const count = (p, t) => problemsIn(p, t).length;

  // Fixture files: @example.test only.
  assert.equal(count(F, '{"email":"e2e-x@example.test"}'), 0);
  assert.deepStrictEqual(problemsIn(F, '{\n"email":"x@pulsebay.in"}'), [`${F}:2: x@pulsebay.in is not an @example.test address (fixture file)`]);
  assert.equal(count(F, '"x@other.test"'), 1, 'a .test address that is not @example.test, in a fixture');
  assert.equal(count(F, `"${REAL_ADDRESS}"`), 1, 'the real address in a fixture');
  assert.equal(count('web/e2e/fixtures/users.ts', `"${REAL_ADDRESS}"`), 1, 'the real address in users.ts');
  assert.equal(count('tests/tools/fixtures/summary/x.md', 'Owner: someone@gmail.com'), 1);
  assert.equal(count(F, '"e2e-staff@example.com"'), 1, 'a guard negative outside guard.spec.ts');

  // Other e2e files: .test, or the real address only where allowed.
  assert.equal(count(S, '"a@x.test"'), 0);
  assert.equal(count(S, '"x@pulsebay.in"'), 1);
  assert.equal(count(S, `"${REAL_ADDRESS}"`), 1, 'the real address in a file not in REAL_ADDRESS_FILES');
  assert.equal(count(H, `"${REAL_ADDRESS}"`), 0);
  assert.equal(count(H, '"sankar@pulsebay.in"'), 1, 'another real address in hosted.spec.ts');
  assert.equal(count('tests/parity/x.sql', "-- owner@pulsebay.in"), 1);

  // Not addresses.
  assert.equal(count(S, 'import { test } from "@playwright/test"; // pkg@1.2.3'), 0);

  // Regulated shapes.
  const pan = 'A'.repeat(5) + '0'.repeat(4) + 'A';
  const gstin = '00' + pan + '0Z0';
  const cin = 'U' + '0'.repeat(5) + 'AA' + '0'.repeat(4) + 'AAA' + '0'.repeat(6);
  const ifsc = 'A'.repeat(4) + '0' + 'A'.repeat(6);
  const aad = '2' + '0'.repeat(11);
  const aadGrouped = `${aad.slice(0, 4)} ${aad.slice(4, 8)} ${aad.slice(8)}`;
  const masked = `${'X'.repeat(4)} ${'X'.repeat(4)} ${'0'.repeat(4)}`;
  for (const [kind, text] of [['PAN', pan], ['GSTIN', gstin], ['CIN', cin], ['IFSC', ifsc], ['Aadhaar', aad], ['Aadhaar', aadGrouped], ['masked Aadhaar', masked]]) {
    for (const p of [F, S]) {
      assert.ok(problemsIn(p, `x ${text} y`).some((m) => m.endsWith(`: ${kind}-shaped string`)), `${kind} (${p})`);
    }
  }
  // The app-example exception is narrow: only the placeholder itself, only on its refusal
  // line, only in run-sh captures.
  const R = 'tests/tools/fixtures/run-sh/x.txt';
  assert.equal(count(R, `ok  refused [${APP_EXAMPLE_LINE} like ${APP_EXAMPLE_GSTIN}.]`), 0);
  assert.equal(count(R, `ok  stored ${APP_EXAMPLE_GSTIN}`), 1, 'the placeholder off its refusal line');
  assert.equal(count(F, `[${APP_EXAMPLE_LINE} like ${APP_EXAMPLE_GSTIN}.]`), 1, 'the placeholder outside run-sh');
  assert.equal(count(R, `ok  refused [${APP_EXAMPLE_LINE} like ${gstin}.]`), 1, 'another GSTIN shape on the refusal line');
  assert.equal(count(R, `ok  refused [${APP_EXAMPLE_LINE} like ${pan}.]`), 1, 'a PAN shape on the refusal line');
  assert.equal(count('tests/tools/fixtures/run-sh/x.txt', `[${APP_EXAMPLE_LINE} ${aad}]`), 1, 'an Aadhaar shape on the refusal line');
  // A uuid's last group is not Aadhaar-shaped.
  assert.equal(count(F, '"00000000-0000-4000-8000-000000000001"'), 0);
  // Longer digit runs (migration versions, run ids, epoch ms) are not Aadhaar-shaped.
  assert.equal(count(S, '20261208000007 48226846456 1765432109876'), 0);
});
