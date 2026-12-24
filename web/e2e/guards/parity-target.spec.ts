// Parity per target: spec 00c FR-3.6, AC-1, Test strategy "Parity (guards/parity-target.spec.ts,
// new)" and gap 3. Project `guards`: Node only, no browser, no network. Tester-owned.
//
// Interface fixed here for helpers/parity.ts (00c step 5c; the 00b interface in
// guards/parity.spec.ts stays as it is):
//   readParityInputs(dir, target = "dev"): reads files.txt, reference.txt, <target>.txt and
//     <target>.error.txt. The target side still lands in the `dev` and `devError` fields
//     (ParityInputs keeps its 00b shape); a file of another target is never read.
//   compareParity(inputs, target = "dev"): every message that names the environment uses the
//     target's name: "not applied on <t>", "applied on <t> but has no file", "missing on <t>",
//     "on <t> only", "<t> manifest failed: …", "<t>.txt is missing", "<t>.error.txt is empty".
//     With "dev" or no target, the result is byte-identical to 00b's, so every case in
//     guards/parity.spec.ts passes unchanged.
//   hosted/parity.spec.ts passes the run's target (E2E_TARGET) to both.
//
// The module is loaded with a dynamic import (as guards/parity.spec.ts does), so this file
// typechecks before 5c and each case fails on its own: today the second argument is ignored,
// so the helper reads dev.txt and says "dev" under staging.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

type ParityInputs = { files: string | null; reference: string | null; dev: string | null; devError: string | null };
type ParityRow = { title: string; pass: boolean; detail: string | null; differences: string[]; informational: string[]; message: string };
type ParityModule = {
  readParityInputs: (dir: string, target?: string) => ParityInputs;
  compareParity: (inputs: ParityInputs, target?: string) => { rows: ParityRow[] };
};

const MODULE = "../helpers/parity.ts";
const parity = async () => (await import(MODULE)) as ParityModule;

const H = (n: number) => n.toString(16).padStart(32, "0");
const VERSIONS = ["20261128000001", "20261128000002", "20261128000003"];
const OBJECTS = ["relation holidays kind=r owner=postgres rls=t force=f", `index holidays.holidays_pkey md5=${H(1)}`];
const GRANTS = ["grant relation holidays to authenticated: SELECT"];
const PLATFORM = "platform-default tables in public for supabase_admin to anon: SELECT";
const text = (lines: string[]) => lines.join("\n") + "\n";
const ALL = [...VERSIONS.map((v) => `migration ${v}`), ...OBJECTS, ...GRANTS];

/** Target side (staging) one version behind, one object and one grant short, one extra each. */
function drifted(): ParityInputs {
  const target = [
    ...VERSIONS.slice(0, 2).map((v) => `migration ${v}`),
    "migration 20261130000009",
    OBJECTS[0],
    "relation extra kind=r owner=postgres rls=t force=f",
    "grant relation extra to anon: SELECT",
  ];
  return {
    files: text(VERSIONS),
    reference: text([...ALL, PLATFORM]),
    dev: text(target),
    devError: null,
  };
}

test.describe("compareParity names the target (FR-3.6)", () => {
  test("staging: every difference label says staging, never dev", async () => {
    const { rows } = (await parity()).compareParity(drifted(), "staging");
    expect(rows[0].differences).toEqual([
      "20261128000003 (not applied on staging)",
      "20261130000009 (applied on staging but has no file)",
    ]);
    expect(rows[1].differences).toEqual([
      `index holidays.holidays_pkey md5=${H(1)} (missing on staging)`,
      "relation extra kind=r owner=postgres rls=t force=f (on staging only)",
    ]);
    expect(rows[2].differences).toEqual([
      "grant relation extra to anon: SELECT (on staging only)",
      "grant relation holidays to authenticated: SELECT (missing on staging)",
    ]);
    expect(rows[2].informational).toEqual([`${PLATFORM} (missing on staging)`]);
    for (const r of rows) expect(r.message, `row "${r.title}"`).not.toMatch(/\bdev\b/);
  });

  test("characterization (passes today; guards 5c): dev and no target give the same result, byte for byte, with dev's 00b labels", async () => {
    const m = await parity();
    const none = m.compareParity(drifted());
    expect(m.compareParity(drifted(), "dev")).toEqual(none);
    expect(none.rows[0].differences).toEqual([
      "20261128000003 (not applied on dev)",
      "20261130000009 (applied on dev but has no file)",
    ]);
    expect(none.rows[1].differences[0]).toBe(`index holidays.holidays_pkey md5=${H(1)} (missing on dev)`);
  });

  test('staging input problems: "staging manifest failed", "staging.txt is missing", "staging.error.txt is empty"', async () => {
    const m = await parity();
    const base = { files: text(VERSIONS), reference: text(ALL) };
    const failed = m.compareParity({ ...base, dev: null, devError: "psql: error: password authentication failed for user \"parity_reader.<ref>\"\n" }, "staging");
    expect(failed.rows.map((r) => r.message)).toEqual(Array(3).fill('staging manifest failed: psql: error: password authentication failed for user "parity_reader.<ref>"'));
    const missing = m.compareParity({ ...base, dev: null, devError: null }, "staging");
    expect(missing.rows[0].message).toBe("staging.txt is missing");
    const empty = m.compareParity({ ...base, dev: null, devError: "" }, "staging");
    expect(empty.rows[0].message).toBe("staging manifest failed: staging.error.txt is empty");
    const url = m.compareParity({ ...base, dev: null, devError: "failed for postgresql://parity_reader.x:pw@pooler.example.test:5432/postgres" }, "staging");
    expect(url.rows[0].message).toBe("staging manifest failed: failed for <url removed>");
  });
});

test.describe("readParityInputs reads the target's files only (FR-3.6)", () => {
  let dir = "";
  test.beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "cc-parity-target-"));
    writeFileSync(path.join(dir, "files.txt"), "20261128000001\n");
    writeFileSync(path.join(dir, "reference.txt"), "migration 20261128000001\n");
    writeFileSync(path.join(dir, "dev.txt"), "migration dev-side\n");
    writeFileSync(path.join(dir, "dev.error.txt"), "dev error\n");
  });
  test.afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("staging: staging.txt and staging.error.txt, never dev.txt or dev.error.txt", async () => {
    writeFileSync(path.join(dir, "staging.txt"), "migration staging-side\n");
    writeFileSync(path.join(dir, "staging.error.txt"), "staging error\n");
    expect((await parity()).readParityInputs(dir, "staging")).toEqual({
      files: "20261128000001\n",
      reference: "migration 20261128000001\n",
      dev: "migration staging-side\n",
      devError: "staging error\n",
    });
  });

  test("staging with no staging files: null and null, even though dev's files exist", async () => {
    const inputs = (await parity()).readParityInputs(dir, "staging");
    expect([inputs.dev, inputs.devError]).toEqual([null, null]);
  });

  test("characterization (passes today; guards 5c): dev and no target read dev.txt and dev.error.txt, as in 00b", async () => {
    const m = await parity();
    const want = { files: "20261128000001\n", reference: "migration 20261128000001\n", dev: "migration dev-side\n", devError: "dev error\n" };
    expect(m.readParityInputs(dir, "dev")).toEqual(want);
    expect(m.readParityInputs(dir)).toEqual(want);
  });
});

test.describe("hosted/parity.spec.ts passes the run's target (FR-3.6)", () => {
  test("readParityInputs(parityDir, <target>) and compareParity(…, <target>), the target from e2eTarget()", () => {
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "hosted", "parity.spec.ts");
    const src = readFileSync(file, "utf8");
    expect(src).toMatch(/readParityInputs\(\s*parityDir\s*,\s*target\s*\)/);
    expect(src).toMatch(/compareParity\(\s*readParityInputs\(\s*parityDir\s*,\s*target\s*\)\s*,\s*target\s*\)/);
    expect(src).toMatch(/const target = e2eTarget\(\);/);
  });
});
