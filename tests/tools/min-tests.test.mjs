// Stage 5 nit N9: tests/min-tests.mjs, the floor on the number of tests a JUnit file says ran.
// The fixtures reuse fixtures/summary/hooks.xml (node:test, nested suites, 5 testcases) and
// unit.xml (Vitest, 4 testcases, 1 skipped), plus inline files written to a temp folder.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "..", "min-tests.mjs");
const FX = join(HERE, "fixtures", "summary");
const T = { timeout: 10_000 };

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

function run(args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", timeout: 8_000 });
  return { status: r.status, out: r.stdout + r.stderr };
}
function tempFile(name, text) {
  const dir = mkdtempSync(join(tmpdir(), "min-tests-"));
  temps.push(dir);
  const p = join(dir, name);
  writeFileSync(p, text);
  return p;
}

describe("min-tests floor (Stage 5 N9)", () => {
  test("nested node:test JUnit: 5 testcases meet a floor of 5", T, () => {
    const r = run(["--junit", join(FX, "hooks.xml"), "--min", "5"]);
    assert.equal(r.status, 0, r.out);
    assert.ok(r.out.includes("5 tests ran"), r.out);
  });

  test("5 testcases are below a floor of 6: exit 1 naming the count and the floor", T, () => {
    const r = run(["--junit", join(FX, "hooks.xml"), "--min", "6"]);
    assert.equal(r.status, 1, r.out);
    assert.ok(r.out.includes("only 5 tests ran"), r.out);
    assert.ok(r.out.includes("the floor is 6"), r.out);
  });

  test("a skipped testcase does not count (Vitest unit.xml: 4 testcases, 1 skipped)", T, () => {
    assert.equal(run(["--junit", join(FX, "unit.xml"), "--min", "3"]).status, 0);
    assert.equal(run(["--junit", join(FX, "unit.xml"), "--min", "4"]).status, 1);
  });

  test("a JUnit file with no testcases (empty glob) fails", T, () => {
    const p = tempFile("empty.xml", '<?xml version="1.0" encoding="utf-8"?>\n<testsuites>\n\t<!-- tests 0 -->\n</testsuites>\n');
    const r = run(["--junit", p, "--min", "1"]);
    assert.equal(r.status, 1, r.out);
    assert.ok(r.out.includes("only 0 tests ran"), r.out);
  });

  test("a missing file fails with exit 1", T, () => {
    const r = run(["--junit", join(FX, "does-not-exist.xml"), "--min", "1"]);
    assert.equal(r.status, 1, r.out);
    assert.ok(r.out.includes("cannot read"), r.out);
  });

  test("bad usage exits 2: no --min, --min 0, --min abc, no --junit", T, () => {
    for (const args of [
      ["--junit", join(FX, "hooks.xml")],
      ["--junit", join(FX, "hooks.xml"), "--min", "0"],
      ["--junit", join(FX, "hooks.xml"), "--min", "abc"],
      ["--min", "5"],
    ]) assert.equal(run(args).status, 2, JSON.stringify(args));
  });
});
