// 16: the drill's two AWS accounts in memory, for tests/tools/file-restore-test.test.mjs. It answers the same calls as
// scripts/file-restore-test/aws.mjs, copies verified/ and lists/ to the locked bucket, and refuses what the real one should refuse.
// `fault` breaks one thing, so that each check can be seen to fail.
import { createHash } from "node:crypto";
import { Refused } from "../../../scripts/file-restore-test/aws.mjs";

const MAIN = "pulsebay-cc-files-drill", COPIES = "pulsebay-cc-files-drill-backup", DAY = 86_400_000;
const sha = (b) => createHash("sha256").update(b).digest("hex");

export function fakeCloud({ fault = {}, copyAfter = 2 } = {}) {
  let clock = Date.parse("2027-01-10T04:00:00Z"), n = 0;
  const buckets = { [MAIN]: [], [COPIES]: [] };   // newest first
  const keys = { main: "Enabled", backup: "Enabled" };
  const calls = [], waiting = [];
  const key = (b) => (b === MAIN ? "main" : "backup");
  const add = (b, v) => { const x = { id: `v${++n}`, at: clock, key: key(b), ...v }; buckets[b].unshift(x); return x; };
  const latest = (b, name) => buckets[b].find((v) => v.name === name);
  const copy = (v) => { if (/^(verified|lists)\//.test(v.name) || fault.copiesEverything) waiting.push({ v, polls: copyAfter }); };
  const poll = () => { for (const w of [...waiting]) if (w.polls-- <= 0) { waiting.splice(waiting.indexOf(w), 1);
    if (fault.neverCopies && w.v.name.endsWith(fault.neverCopies())) continue;
    add(COPIES, { ...w.v, id: undefined, ...{ id: `c${++n}` }, body: fault.badCopy && w.v.body && w.v.name.endsWith(fault.badCopy()) ? Buffer.from("x") : w.v.body, key: fault.wrongKey ? "main" : "backup", until: fault.noLock ? undefined : clock + DAY }); } };
  const no = (code = "AccessDenied") => { throw new Refused(code); };
  const RIGHTS = { app: { main: ["put-object", "get-object", "list-object-versions", "delete-object"], backup: ["list-object-versions"] }, nobody: { main: [], backup: [] }, thief: { main: ["*"], backup: fault.thief ?? [] },
    restore: { main: ["put-object", "copy-object", "list-object-versions"], backup: ["*"] } };
  const may = (role, where, op) => RIGHTS[role][where].some((a) => a === "*" || a === op);

  function s3(role, op, p) {
    const b = p.bucket;
    if (!buckets[b]) no("NoSuchBucket");
    if (!may(role, key(b), op)) no();
    const v = p["version-id"] ? buckets[b].find((x) => x.id === p["version-id"] && x.name === p.key) : latest(b, p.key);
    switch (op) {
      case "list-object-versions": {
        poll();
        const all = buckets[b].filter((x) => x.name.startsWith(p.prefix ?? ""));
        const seen = new Set(), rows = all.map((x) => { const first = !seen.has(x.name); seen.add(x.name); return { Key: x.name, VersionId: x.id, IsLatest: first, Size: x.body?.length, LastModified: new Date(x.at).toISOString(), marker: !x.body }; });
        return { Versions: rows.filter((r) => !r.marker), DeleteMarkers: rows.filter((r) => r.marker) };
      }
      case "get-bucket-encryption": return { ServerSideEncryptionConfiguration: { Rules: [{ ApplyServerSideEncryptionByDefault: { KMSMasterKeyID: `key-${key(b)}` } }] } };
      case "head-object": if (!v?.body) no("404"); return { SSEKMSKeyId: `key-${v.key}`, ObjectLockMode: v.until ? "COMPLIANCE" : undefined, ObjectLockRetainUntilDate: v.until && new Date(v.until).toISOString() };
      case "get-object": if (!v?.body) no("NoSuchKey"); if (keys[v.key] !== "Enabled") no("KMS.DisabledException"); return { Body: fault.badRead?.(role, v) ?? v.body };
      case "put-object": { if (keys[key(b)] !== "Enabled") no("KMS.DisabledException"); const x = add(b, { name: p.key, body: p.body }); if (b === MAIN) copy(x); return { VersionId: x.id }; }
      case "copy-object": {
        const [, from, name, id] = p["copy-source"].match(/^([^/]+)\/(.+)\?versionId=(.+)$/);
        if (!may(role, key(from), "get-object")) no();
        const src = buckets[from].find((x) => x.name === decodeURIComponent(name) && x.id === id);
        if (!src?.body) no("NoSuchKey");
        if (p["sse-kms-key-id"] !== "key-main") no("wrong key given");
        const x = add(b, { name: p.key, body: fault.badRestore?.() && p.key.endsWith(fault.badRestore()) ? Buffer.from("y") : src.body });
        if (b === MAIN) copy(x);
        return { VersionId: x.id };
      }
      case "delete-object": {
        if (!p["version-id"]) { const x = add(b, { name: p.key, body: null }); if (b === MAIN) copy(x); return { DeleteMarker: true }; }
        if (v?.until > clock && !fault.deletableLock) no();
        if (!v) no("NoSuchVersion");
        buckets[b].splice(buckets[b].indexOf(v), 1);
        return {};
      }
      case "put-object-retention": if (fault.deletableLock) return {}; return no();
      default: return {};
    }
  }
  function kms(role, op, p) {
    const where = p["key-id"] === "key-main" ? "main" : "backup";
    const allowed = where === "backup" ? { app: ["encrypt"], thief: fault.thiefDecrypts ? ["decrypt"] : [], restore: ["*"], nobody: [] }[role] : { thief: ["*"] }[role] ?? [];
    if (!allowed.some((a) => a === "*" || a === op)) no("AccessDeniedException");
    if (op === "encrypt") return { CiphertextBlob: Buffer.from(p.plaintext).toString("base64") };
    if (op === "decrypt") return { Plaintext: Buffer.from(p["ciphertext-blob"]).toString("base64") };
    if (op === "disable-key") keys[where] = "Disabled";
    if (op === "schedule-key-deletion") keys[where] = "PendingDeletion";
    if (op === "cancel-key-deletion") keys[where] = "Disabled";
    if (op === "enable-key") { if (fault.keyStaysOff) no("KMSInvalidStateException"); keys[where] = "Enabled"; }
    return { KeyMetadata: { KeyState: keys[where] } };
  }
  return {
    calls, buckets, keys,
    call: async (role, service, op, p = {}) => { calls.push({ role, op, ...p }); return structuredClone(service === "s3api" ? s3(role, op, p) : kms(role, op, p)); },
    /** Opens a link that `role` (null: nobody signed in) made `ageS` seconds ago */
    open: async (role, name, version, type, ageS = 0) => {
      const v = buckets[MAIN].find((x) => x.name === name && x.id === version);
      const ok = fault.openToAll || (role === "app" && ageS <= 60);
      return ok ? { status: 200, sha256: sha(v.body) } : { status: 403 };
    },
    now: () => clock,
    wait: async (ms) => { clock += ms; },
  };
}
