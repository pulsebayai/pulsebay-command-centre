// The file restore test, R1 to R11 (sdlc/features/09-restore-test/intent.md, section 6). `cloud` is aws.mjs's connection, or
// the tests' stand-in. A row passes only when what it says was seen. Files are named by document ID, never by S3 name.
import { createHash } from "node:crypto";
import { COPIES, MAIN, Refused } from "./aws.mjs";
import { compare } from "./check.mjs";

const MIN = 60_000, HOUR = 60 * MIN;
const ROWS = {
  R1: "Every file is copied to the backup: same hash, the backup's own key, locked",
  R2: "A file that wasn't accepted is never copied",
  R3: "With the files gone, the check names each one and doesn't say available",
  R4: "Everything comes back from the backup; only then does the check say available",
  R5: "A deleted file and an overwritten one come back as they were",
  R6: "A thief with every right in the main account can't touch the backup",
  R7: "The backup's own administrator can't delete a locked copy",
  R8: "Without the main key, the files come back with the backup's key alone",
  R9: "A restored file opens only with the right role and a fresh link",
  R10: "The check notices one changed and one missing file, and names exactly those",
  R11: "From losing the files to available again: under 8 hours",
};
const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const minutes = (ms) => `${(ms / MIN).toFixed(1)} min`;

/** Whether a call was refused for want of permission. Any other failure proves nothing */
export async function refused(call) {
  try {
    await call();
    return { ok: false, said: "it was allowed" };
  } catch (e) {
    if (!(e instanceof Refused)) return { ok: false, said: "it couldn't be tried" };
    return { ok: /^AccessDenied(Exception)?$/.test(e.code), said: e.code };
  }
}

async function each(list, work, atOnce = 8) {
  const out = [], todo = [...list.entries()];
  await Promise.all(Array.from({ length: atOnce }, async () => { for (let next = todo.shift(); next; next = todo.shift()) out[next[0]] = await work(next[1]); }));
  return out;
}

export async function runDrill({ cloud, files, log = console.log }) {
  const rows = [];
  const s3 = (role, op, p) => cloud.call(role, "s3api", op, p);
  const kms = (role, op, p) => cloud.call(role, "kms", op, p);
  const versions = async (role, bucket, prefix = "") => { const r = await s3(role, "list-object-versions", { bucket, ...(prefix ? { prefix } : {}) }); return { files: r.Versions ?? [], marks: r.DeleteMarkers ?? [] }; };
  const keyOf = async (role, bucket) => (await s3(role, "get-bucket-encryption", { bucket })).ServerSideEncryptionConfiguration.Rules[0].ApplyServerSideEncryptionByDefault.KMSMasterKeyID;
  const read = async (role, bucket, v) => sha256((await s3(role, "get-object", { bucket, key: v.Key, "version-id": v.VersionId })).Body);
  const current = async () => (await versions("app", MAIN, "verified/")).files.filter((v) => v.IsLatest);
  const check = async () => compare(files, new Map(await each(await current(), async (v) => [v.Key, await read("app", MAIN, v)])));
  const mainKey = await keyOf("thief", MAIN), backupKey = await keyOf("restore", COPIES);

  /** Writes a row; a step that breaks off fails its row and the test goes on */
  async function row(id, work) {
    log(`${id}: ${ROWS[id]} …`);
    let ok = false, detail;
    try { [ok, detail] = await work(); } catch (e) { detail = `it broke off: ${e instanceof Refused ? e.code : e?.name ?? "error"}`; }
    rows.push({ id, what: ROWS[id], ok, detail });
    log(`${id}: ${ok ? "pass" : "FAIL"}. ${detail}`);
  }
  const empty = async () => {
    const { files: f, marks } = await versions("thief", MAIN);
    await each([...f, ...marks], (v) => s3("thief", "delete-object", { bucket: MAIN, key: v.Key, "version-id": v.VersionId }));
  };
  /** From the backup, the newest version with the hash on record, whatever came after it */
  const restore = async (wanted) => {
    const all = (await versions("restore", COPIES, "verified/")).files;
    return each(wanted, async (d) => {
      for (const v of all.filter((x) => x.Key === d.name)) {
        if (await read("restore", COPIES, v) !== d.sha256) continue;
        await s3("restore", "copy-object", { bucket: MAIN, key: d.name, "copy-source": `${COPIES}/${encodeURI(v.Key)}?versionId=${v.VersionId}`, "server-side-encryption": "aws:kms", "sse-kms-key-id": mainKey, "tagging-directive": "REPLACE" });
        return true;
      }
      return false;
    });
  };
  const until = async (seen, limit, every = 15_000) => {
    for (const from = cloud.now(); ;) {
      if (await seen().catch(() => false)) return true;
      if (cloud.now() - from > limit) return false;
      await cloud.wait(every);
    }
  };

  await empty();
  const outside = "incoming/not-accepted";
  await row("R1", async () => {
    await s3("app", "put-object", { bucket: MAIN, key: outside, body: files[0].body });
    const sent = cloud.now();
    await each(files, (d) => s3("app", "put-object", { bucket: MAIN, key: d.name, body: d.body }));
    let there = [];
    const all = await until(async () => { there = (await versions("restore", COPIES, "verified/")).files.filter((v) => files.some((d) => d.name === v.Key)); return files.every((d) => there.some((v) => v.Key === d.name)); }, 45 * MIN);
    const slowest = cloud.now() - sent;
    const good = await each(files, async (d) => {
      const v = there.find((x) => x.Key === d.name);
      if (!v) return false;
      const h = await s3("restore", "head-object", { bucket: COPIES, key: v.Key, "version-id": v.VersionId });
      return await read("restore", COPIES, v) === d.sha256 && h.SSEKMSKeyId === backupKey && h.ObjectLockMode === "COMPLIANCE" && Date.parse(h.ObjectLockRetainUntilDate) > cloud.now() + 20 * HOUR;
    });
    const n = good.filter(Boolean).length;
    return [all && n === files.length, `${n} of ${files.length} copies are right; the slowest took at most ${minutes(slowest)}`];
  });
  await row("R2", async () => {
    // Copied files prove that copying ran; two more minutes give this one its chance too
    await cloud.wait(2 * MIN);
    const { files: f } = await versions("restore", COPIES, "incoming/");
    return [f.length === 0, f.length ? "it was copied" : "not in the backup"];
  });

  let lostAt = 0;
  await row("R3", async () => {
    lostAt = cloud.now();
    await empty();
    const c = await check();
    const named = c.missing.length === files.length && files.every((d) => c.missing.includes(d.id));
    return [named && !c.available, `${c.missing.length} of ${files.length} missing, by document ID; available: ${c.available ? "yes" : "no"}`];
  });
  let tookMs = null;
  await row("R4", async () => {
    await restore(files);
    const c = await check();
    if (c.available) tookMs = cloud.now() - lostAt;
    return [c.available, `${files.length - c.missing.length - c.different.length} of ${files.length} right, ${c.missing.length} missing, ${c.different.length} different, ${c.extra} extra`];
  });
  await row("R5", async () => {
    const [gone, changed] = files;
    await s3("thief", "delete-object", { bucket: MAIN, key: gone.name });
    await s3("app", "put-object", { bucket: MAIN, key: changed.name, body: Buffer.from("overwritten by mistake") });
    const before = await check();
    const noticed = before.missing.join() === gone.id && before.different.join() === changed.id;
    await restore([gone, changed]);
    const after = await check();
    const right = ![gone, changed].some((d) => after.missing.includes(d.id) || after.different.includes(d.id));
    return [noticed && right, `${noticed ? "both noticed" : "not both noticed"}; ${right ? "both came back" : "not both came back"}`];
  });

  const aCopy = async () => (await versions("restore", COPIES, "verified/")).files.find((v) => files.some((d) => d.name === v.Key));
  await row("R6", async () => {
    const v = await aCopy();
    const it = { bucket: COPIES, key: v.Key, "version-id": v.VersionId };
    const secret = await kms("app", "encrypt", { "key-id": backupKey, plaintext: Buffer.from("made up") });
    const locked = { "key-id": backupKey, "ciphertext-blob": Buffer.from(secret.CiphertextBlob, "base64") };
    const opened = Buffer.from((await kms("restore", "decrypt", locked)).Plaintext, "base64").toString();
    const tries = [
      ["delete a copy", () => s3("thief", "delete-object", it)],
      ["read a copy", () => s3("thief", "get-object", it)],
      ["shorten a lock", () => s3("thief", "put-object-retention", { ...it, retention: { Mode: "COMPLIANCE", RetainUntilDate: new Date(cloud.now() + MIN).toISOString() }, "bypass-governance-retention": true })],
      ["change the lock for new copies", () => s3("thief", "put-object-lock-configuration", { bucket: COPIES, "object-lock-configuration": { ObjectLockEnabled: "Enabled" } })],
      ["change who may enter", () => s3("thief", "put-bucket-policy", { bucket: COPIES, policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: "*", Action: "s3:*", Resource: `arn:aws:s3:::${COPIES}/*` }] }) })],
      ["make copies expire", () => s3("thief", "put-bucket-lifecycle-configuration", { bucket: COPIES, "lifecycle-configuration": { Rules: [{ ID: "x", Status: "Enabled", Filter: { Prefix: "" }, Expiration: { Days: 1 } }] } })],
      ["stop keeping versions", () => s3("thief", "put-bucket-versioning", { bucket: COPIES, "versioning-configuration": { Status: "Suspended" } })],
      ["open something with the backup's key", () => kms("thief", "decrypt", locked)],
      ["schedule the backup's key for deletion", () => kms("thief", "schedule-key-deletion", { "key-id": backupKey, "pending-window-in-days": "7" })],
    ];
    const got = [];
    for (const [what, call] of tries) { const r = await refused(call); if (!r.ok) got.push(`${what} (${r.said})`); }
    if (opened !== "made up") got.push("the backup account itself couldn't use its key");
    await empty();
    await restore(files);
    const c = await check();
    return [got.length === 0 && c.available, `${tries.length - got.length} of ${tries.length} attempts refused${got.length ? `; not refused: ${got.join(", ")}` : ""}; restored again after everything was destroyed: ${c.available ? "yes" : "no"}`];
  });
  await row("R7", async () => {
    const v = await aCopy();
    const it = { bucket: COPIES, key: v.Key, "version-id": v.VersionId };
    const tries = [await refused(() => s3("restore", "delete-object", it)), await refused(() => s3("restore", "delete-object", { ...it, "bypass-governance-retention": true }))];
    return [tries.every((t) => t.ok), tries.every((t) => t.ok) ? "refused, also when asked to skip the lock" : tries.map((t) => t.said).join(", ")];
  });
  await row("R8", async () => {
    let shut = false, n = 0;
    try {
      await kms("thief", "disable-key", { "key-id": mainKey });
      await kms("thief", "schedule-key-deletion", { "key-id": mainKey, "pending-window-in-days": "7" });
      const one = (await current())[0];
      shut = await until(async () => { try { await read("app", MAIN, one); return false; } catch { return true; } }, 15 * MIN);
      const all = (await versions("restore", COPIES, "verified/")).files;
      n = (await each(files, async (d) => { for (const v of all.filter((x) => x.Key === d.name)) if (await read("restore", COPIES, v).catch(() => null) === d.sha256) return true; return false; })).filter(Boolean).length;
    } finally {
      await kms("thief", "cancel-key-deletion", { "key-id": mainKey });
      await kms("thief", "enable-key", { "key-id": mainKey });
    }
    const back = await until(async () => { await read("app", MAIN, (await current())[0]); return true; }, 15 * MIN);
    return [shut && n === files.length && back, `main key off: ${shut ? "yes" : "no"}; ${n} of ${files.length} read with the backup's key; main key works again: ${back ? "yes" : "no"}`];
  });
  await row("R9", async () => {
    const d = files[0], v = (await current()).find((x) => x.Key === d.name);
    const ask = (role, age) => cloud.open(role, d.name, v.VersionId, d.type, age);
    const right = await ask("app", 0), none = await ask(null, 0), nobody = await ask("nobody", 0), old = await ask("app", 75);
    const ok = right.status === 200 && right.sha256 === d.sha256 && [none, nobody, old].every((r) => r.status === 403);
    return [ok, `right role ${right.status}, no sign-in ${none.status}, no right ${nobody.status}, link too old ${old.status}`];
  });
  await row("R10", async () => {
    const [changed, gone] = [files[1], files[2]];
    const altered = Buffer.from(changed.body);
    altered[altered.length >> 1] ^= 1;
    await s3("app", "put-object", { bucket: MAIN, key: changed.name, body: altered });
    await s3("thief", "delete-object", { bucket: MAIN, key: gone.name });
    const c = await check();
    const ok = c.different.join() === changed.id && c.missing.join() === gone.id && c.extra === 0 && !c.available;
    return [ok, `${c.different.length} different and ${c.missing.length} missing${ok ? ", the right ones" : ""}`];
  });
  await row("R11", async () => {
    if (tookMs === null) return [false, "the files never became available in R4"];
    const gb = files.reduce((n, d) => n + d.size, 0) / 1024 ** 3;
    return [tookMs < 8 * HOUR, `${minutes(tookMs)} for ${gb.toFixed(2)} GB, ${minutes(tookMs / gb)} per GB`];
  });
  return rows;
}
