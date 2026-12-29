// 16 step 8 (09's S4): the file restore test. The made-up files, the comparison, the eleven checks R1 to R11 against two made-up
// AWS accounts (fixtures/fake-cloud.mjs) that can be broken one way at a time, and the workflow that runs it. Nothing touches a network.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const load = async (path) => {
  assert.ok(existsSync(join(REPO, path)), `${path} does not exist`);
  return import(pathToFileURL(join(REPO, path)).href);
};
const part = (name) => load(`scripts/file-restore-test/${name}.mjs`);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const IDS = Array.from({ length: 11 }, (_, i) => `R${i + 1}`);

describe("the made-up files", () => {
  test("40 of them, four kinds, 10 KB to 10 MB, each marked as a specimen, really of its type, and the same again for the same run", async () => {
    const { makeFiles } = await part("files");
    const { isWhatItSays } = await load("supabase/functions/files/s3.ts");
    const files = makeFiles("r1");
    assert.equal(files.length, 40);
    assert.equal(new Set(files.map((f) => f.id)).size, 40);
    assert.equal(new Set(files.map((f) => f.kind)).size, 4);
    assert.deepEqual([...new Set(files.map((f) => f.type))].sort(), ["application/pdf", "image/jpeg", "image/png"]);
    for (const f of files) {
      assert.ok(f.body.length >= 10_000 && f.body.length <= 10 * 1024 * 1024, `${f.body.length}`);
      assert.ok(f.body.includes("SPECIMEN, NOT A REAL DOCUMENT"), f.kind);
      assert.ok(isWhatItSays(f.type, f.body), f.type);
      assert.deepEqual([f.sha256, f.size], [sha(f.body), f.body.length]);
      assert.match(f.name, /^verified\/r1\/[0-9a-f-]{36}$/);
      assert.doesNotMatch(f.body.subarray(0, 2000).toString("latin1"), /\d{4}\s?\d{4}\s?\d{4}/, "no number that looks like an ID");
    }
    assert.ok(Math.max(...files.map((f) => f.size)) > 9 * 1024 * 1024 && Math.min(...files.map((f) => f.size)) < 20_000);
    assert.equal(sha(Buffer.concat(makeFiles("r1").map((f) => f.body))), sha(Buffer.concat(files.map((f) => f.body))));
    assert.notEqual(makeFiles("r2")[0].id, files[0].id);
    const png = files.find((f) => f.type === "image/png").body, at = png.indexOf("IDAT");
    assert.ok(inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4))).length > 0, "a picture that opens");
  });
});

describe("the comparison", () => {
  const manifest = [{ id: "a", name: "verified/a", sha256: "1", size: 1 }, { id: "b", name: "verified/b", sha256: "2", size: 2 }];
  const found = (o) => new Map(Object.entries(o));
  test("available only when every file is there, equal, and nothing else is", async () => {
    const { compare } = await part("check");
    assert.deepEqual(compare(manifest, found({ "verified/a": "1", "verified/b": "2" })), { missing: [], different: [], extra: 0, available: true });
    assert.deepEqual(compare(manifest, found({ "verified/a": "1" })), { missing: ["b"], different: [], extra: 0, available: false });
    assert.deepEqual(compare(manifest, found({ "verified/a": "1", "verified/b": "9" })), { missing: [], different: ["b"], extra: 0, available: false });
    assert.deepEqual(compare(manifest, found({ "verified/a": "1", "verified/b": "2", "verified/c": "3" })), { missing: [], different: [], extra: 1, available: false });
    assert.equal(compare([], found({})).available, false, "an empty list proves nothing");
  });
});

describe("the eleven checks", () => {
  const run = async (fault = {}, more = {}) => {
    const { runDrill } = await part("steps");
    const { makeFiles } = await part("files");
    const { fakeCloud } = await import("./fixtures/fake-cloud.mjs");
    const files = makeFiles("r1", { count: 8, most: 40_000 });
    const lines = [];
    const f = typeof fault === "function" ? fault(files) : fault;
    const cloud = fakeCloud({ fault: f, ...more });
    const rows = await runDrill({ cloud, files, log: (l) => lines.push(l) });
    return { rows, cloud, files, lines, failed: rows.filter((r) => !r.ok).map((r) => r.id) };
  };
  test("a sound backup passes all eleven, in order, and leaves the main key working", async () => {
    const { rows, cloud } = await run();
    assert.deepEqual(rows.map((r) => r.id), IDS);
    assert.deepEqual(rows.filter((r) => !r.ok), []);
    assert.equal(cloud.keys.main, "Enabled");
    for (const r of rows) assert.ok(r.what && r.detail, r.id);
  });
  test("R3 names every missing file by its document, and R10 names exactly the two that were spoilt", async () => {
    const { rows, files } = await run();
    assert.match(rows[2].detail, new RegExp(`${files.length} of ${files.length} missing, by document ID`));
    assert.match(rows[9].detail, /1 different and 1 missing/);
  });
  test("the attacks were really made: on a copy that exists, with the thief's own rights", async () => {
    const { cloud } = await run();
    const on = (role, op) => cloud.calls.filter((c) => c.role === role && c.op === op && c.bucket === "pulsebay-cc-files-drill-backup");
    for (const op of ["delete-object", "put-object-retention", "put-bucket-policy", "put-bucket-lifecycle-configuration", "put-object-lock-configuration", "put-bucket-versioning", "get-object"]) assert.ok(on("thief", op).length >= 1, op);
    assert.ok(on("thief", "delete-object").every((c) => c["version-id"]), "a delete without a version would only add a marker");
    assert.ok(cloud.calls.some((c) => c.role === "thief" && c.op === "decrypt"));
    assert.ok(on("restore", "delete-object").some((c) => c["version-id"]), "R7");
  });
  const last = (files) => files.at(-1).id;
  for (const [name, fault, ids] of [
    ["one file is never copied", (f) => ({ neverCopies: () => last(f) }), ["R1"]],
    ["one copy is not the same", (f) => ({ badCopy: () => last(f) }), ["R1", "R4"]],
    ["copies aren't locked", { noLock: true }, ["R1", "R7"]],
    ["copies use the wrong key", { wrongKey: true }, ["R1", "R8"]],
    ["a file outside verified/ is copied too", { copiesEverything: true }, ["R2"]],
    ["one file comes back wrong", (f) => ({ badRestore: () => last(f) }), ["R4"]],
    ["the thief can delete copies", { thief: ["delete-object"], deletableLock: true }, ["R6", "R7"]],
    ["the thief can read copies", { thief: ["get-object"] }, ["R6"]],
    ["the thief can change the lock", { thief: ["put-object-lock-configuration"] }, ["R6"]],
    ["the thief can use the backup's key", { thiefDecrypts: true }, ["R6"]],
    ["anyone can open a file", { openToAll: true }, ["R9"]],
    ["the main key doesn't come back", { keyStaysOff: true }, ["R8"]],
  ]) test(`it fails when ${name}`, async () => {
    const { rows, failed } = await run(fault);
    assert.deepEqual(rows.map((r) => r.id), IDS, "every row is listed, also the ones that couldn't run");
    for (const id of ids) assert.ok(failed.includes(id), `${id} fails: ${JSON.stringify(rows.filter((r) => !r.ok))}`);
  });
  test("a call that fails for another reason isn't taken for a refusal", async () => {
    const { rows } = await run({}, { copyAfter: 0 });
    assert.ok(rows.every((r) => r.ok));
    const { refused } = await part("steps");
    const { Refused } = await part("aws");
    assert.equal((await refused(async () => { throw new Refused("AccessDenied"); })).ok, true);
    assert.equal((await refused(async () => { throw new Refused("AccessDeniedException"); })).ok, true);
    for (const f of [async () => ({}), async () => { throw new Refused("NoSuchKey"); }, async () => { throw new Refused("MalformedXML"); }, async () => { throw new Error("x"); }]) assert.equal((await refused(f)).ok, false);
  });
  test("nothing it says holds a file's S3 name or a version", async () => {
    const { rows, lines, cloud } = await run((f) => ({ badRestore: () => last(f) }));
    const said = [...rows.map((r) => `${r.what} ${r.detail}`), ...lines].join("\n");
    for (const v of cloud.buckets["pulsebay-cc-files-drill-backup"]) { assert.ok(!said.includes(v.name)); assert.ok(!new RegExp(`\\b${v.id}\\b`).test(said)); }
  });
});

describe("the command and its workflow", () => {
  const SCRIPT = join(REPO, "scripts", "file-restore-test.mjs"), WORKFLOW = join(REPO, ".github", "workflows", "file-restore-test.yml");
  const start = (env) => { assert.ok(existsSync(SCRIPT), "scripts/file-restore-test.mjs does not exist"); return spawnSync(process.execPath, [SCRIPT], { encoding: "utf8", env: { PATH: process.env.PATH, ...env }, timeout: 15_000 }); };
  const ONE = "1".repeat(12), TWO = "2".repeat(12);
  test("it refuses to start without two different account numbers, or outside GitHub", () => {
    for (const env of [{}, { DRILL_MAIN_ACCOUNT: ONE }, { DRILL_MAIN_ACCOUNT: ONE, DRILL_BACKUP_ACCOUNT: ONE }, { DRILL_MAIN_ACCOUNT: "x", DRILL_BACKUP_ACCOUNT: TWO }, { DRILL_MAIN_ACCOUNT: ONE, DRILL_BACKUP_ACCOUNT: TWO }]) {
      const r = start(env);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /^::error::/m);
      assert.ok(!r.stdout.includes(ONE) && !r.stdout.includes(TWO), "no account number is printed");
    }
  });
  test("it can only name the drill's buckets and roles", () => {
    for (const f of ["scripts/file-restore-test.mjs", ...["aws", "steps", "files", "check"].map((n) => `scripts/file-restore-test/${n}.mjs`)]) {
      const text = readFileSync(join(REPO, f), "utf8");
      for (const m of text.matchAll(/pulsebay-cc-files[\w-]*/g)) assert.match(m[0], /^pulsebay-cc-files-drill/, f);
    }
  });
  test("the workflow: by hand, from main, one at a time, with no stored key", () => {
    assert.ok(existsSync(WORKFLOW), ".github/workflows/file-restore-test.yml does not exist");
    const text = readFileSync(WORKFLOW, "utf8");
    assert.match(text, /^on:\n {2}workflow_dispatch:\n\n/m);
    assert.match(text, /^permissions:\n {2}contents: read\n {2}id-token: write$/m);
    assert.match(text, /^concurrency:\n {2}group: file-restore-test\n {2}cancel-in-progress: false$/m);
    assert.match(text, /if: \$\{\{ github\.ref == 'refs\/heads\/main' \}\}/);
    assert.deepEqual([...text.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]).sort(), ["DRILL_BACKUP_ACCOUNT", "DRILL_MAIN_ACCOUNT"]);
    assert.doesNotMatch(text, /AWS_(ACCESS|SECRET)/);
  });
});
