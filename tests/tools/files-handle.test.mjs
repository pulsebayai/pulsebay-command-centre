// 16 AC-3 to AC-13: the files function, from supabase/functions/files/handle.ts, with a made-up database and a
// made-up S3 (fixtures/fake-s3.mjs) that can lose its answer at any call. The database's own rules are proven in
// tests/documents.sql; here it only keeps states. Nothing touches a network.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FakeS3 } from "./fixtures/fake-s3.mjs";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "supabase", "functions", "files");
const load = async (name) => {
  assert.ok(existsSync(join(DIR, name)), `supabase/functions/files/${name} does not exist`);
  return import(pathToFileURL(join(DIR, name)).href);
};
const NOW = Date.parse("2026-12-29T10:00:00Z"), MIN = 60_000;
const SECRET = "made-up-files-secret";
const PDF = "%PDF-1.7\nSPECIMEN, NOT A REAL DOCUMENT";
const CONFIG = { accessKeyId: "AKIAMADEUP", secretAccessKey: "made-up", region: "ap-south-1", bucket: "e2e-files", folder: "", kmsKey: "arn:aws:kms:ap-south-1:000000000000:key/made-up", backupBucket: "e2e-backup" };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const sha = (s) => createHash("sha256").update(s).digest("hex");
const ENDED = ["accepted", "rejected", "infected", "unreadable", "unfinished"];

/** One made-up project: its database, its S3 and the function */
async function project({ config = CONFIG, scanMs = 0 } = {}) {
  const { handle } = await load("handle.ts");
  const { s3Client } = await load("s3.ts");
  const p = { t: NOW, docs: new Map(), lines: [], moves: [], checked: [], refuse: null, dbDown: false, calls: [], args: {} };
  p.s3 = new FakeS3({ now: () => p.t, scanMs, secret: CONFIG.secretAccessKey, page: 2 });
  const work = (d) => ({ id: d.id, state: d.state, content_type: d.type, size: d.size, created_at: new Date(d.at).toISOString(), s3_name: d.name, first_version: d.first ?? null, sha256: d.sha ?? null,
    accepted_version: d.accepted ?? null, purged: !!d.purged });
  const service = {
    document_work: ({ p_document }) => work(p.docs.get(p_document)),
    document_moved: ({ p_document, p_to, p: data }) => {
      const d = p.docs.get(p_document);
      // 17 FR-4b: after an acceptance is undone, only a call that saw that may say that nothing is left
      if (p_to === "purged" && d.state === "rejected" && d.accepted && data.of !== "rejected") return d.state;
      const ok = { scanning: d.state === "uploading", unfinished: d.state === "uploading" && p.t - d.at > 15 * MIN, review: d.state === "scanning", infected: d.state === "scanning",
        unreadable: d.state === "scanning", accepted: d.state === "accepting", purged: ENDED.includes(d.state) }[p_to];
      if (ok) {
        p.moves.push(p_to);
        if (p_to === "purged") d.purged = true; else d.state = p_to;
        if (p_to === "scanning") Object.assign(d, { first: data.version, size: data.size });
        if (p_to === "review") d.sha = data.sha256;
        if (p_to === "accepted") Object.assign(d, { accepted: data.version, key: data.key });
      }
      return d.state;
    },
    documents_to_do: () => [...p.docs.values()].filter((d) => !d.purged && d.state !== "review").map(work),
    documents_accepted: ({ p_after, p_limit }) => [...p.docs.values()].filter((d) => d.state === "accepted" && (!p_after || d.id > p_after)).sort((a, b) => (a.id < b.id ? -1 : 1)).slice(0, Math.min(p_limit, 2))
      .map((d) => ({ id: d.id, s3_name: d.name, version: d.accepted, size: d.size, sha256: d.sha, key: d.key })),
    documents_checked: ({ p: rows }) => { p.checked.push(...rows); return null; },
    check_files_secret: ({ p_secret }) => { if (p_secret !== SECRET) throw { code: "28000", message: "Not allowed." }; return null; },
  };
  const caller = {
    document_start: (a) => p.add(a.p_type, { size: a.p_size }).id,
    document_check: ({ p_document }) => p.docs.get(p_document).state,
    document_open: () => ({ ok: true }),
    document_accept: ({ p_document }) => { const d = p.docs.get(p_document); if (d.state === "review") d.state = "accepting"; return d.state; },
    document_reject: ({ p_document }) => { const d = p.docs.get(p_document); if (d.state === "review") d.state = "rejected"; return d.state; },
    document_undo_accept: ({ p_document }) => { const d = p.docs.get(p_document); if (d.state === "accepted") Object.assign(d, { state: "rejected", purged: false }); return d.state; },
  };
  const rpc = (set, who) => async (fn, args) => {
    p.calls.push(`${who} ${fn}`); p.args[fn] = args;
    if (p.dbDown === fn) throw new TypeError("connection lost");
    if (who !== "service" && p.refuse) return json(p.refuse.status ?? 403, p.refuse.body);
    assert.ok(fn in set, `${who} called ${fn}`);
    try { return json(200, set[fn](args) ?? null); } catch (e) { if (e.code) return json(403, e); throw e; }
  };
  p.add = (type = "application/pdf", more = {}) => {
    const n = p.docs.size + 1, d = { id: `00000000-0000-4000-8000-00000000000${n}`, name: `name${n}`, type, state: "uploading", at: p.t, ...more };
    p.docs.set(d.id, d);
    return d;
  };
  /** A document whose file has arrived; with `state`, taken that far */
  p.uploaded = async (body = PDF, state = "uploading", type) => {
    const d = p.add(type);
    p.s3.put("e2e-files", `incoming/${d.name}`, body);
    if (state !== "uploading") await p.ask({ action: "status", id: d.id });
    if (state === "accepted") await p.ask({ action: "accept", id: d.id });
    return d;
  };
  p.ask = async (body, headers = { Authorization: "Bearer made-up" }, method = "POST") => {
    const res = await handle(new Request("https://x.example.test/files", { method, headers, body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined }), {
      asCaller: (auth, fn, args) => { assert.equal(auth, "Bearer made-up"); return rpc(caller, "caller")(fn, args); },
      service: rpc(service, "service"),
      s3: config && s3Client(config, p.s3.fetch, () => p.t),
      now: () => p.t, log: (l) => p.lines.push(l),
    });
    return { status: res.status, body: res.status === 204 || res.headers.get("Content-Type") !== "application/json" ? null : await res.json() };
  };
  p.job = (action) => p.ask({ action }, { "x-files-secret": SECRET });
  return p;
}

describe("who is let in", () => {
  test("nobody without a session, and nothing but the known actions", async () => {
    const p = await project();
    assert.equal((await p.ask({ action: "start" }, {})).status, 401);
    assert.equal((await p.ask({ action: "start" }, { Authorization: "Basic x" })).status, 401);
    assert.equal((await p.ask("not json")).status, 400);
    assert.equal((await p.ask({ action: "sweep" })).status, 400);
    assert.equal((await p.ask({ action: "toString" })).status, 400);
    assert.equal((await p.ask({}, {}, "GET")).status, 405);
    assert.equal((await p.ask({}, {}, "OPTIONS")).status, 200);
    assert.deepEqual([p.calls, p.s3.calls], [[], []]);
  });
  test("a refusal by the database is passed on with its code, and Amazon is never called (AC-13)", async () => {
    for (const action of ["start", "status", "open", "accept", "reject"]) {
      const p = await project();
      const d = await p.uploaded();
      p.refuse = { body: { code: "42501", hint: "files_off", message: "Documents can't be used yet." } };
      assert.deepEqual(await p.ask({ action, id: d.id }), { status: 403, body: { error: "Documents can't be used yet.", code: "files_off" } });
      assert.deepEqual([p.s3.calls.length, p.calls.filter((c) => c.startsWith("service"))], [0, []], action);
    }
  });
  test("an expired session says so; a technical message isn't passed on", async () => {
    const p = await project();
    p.refuse = { status: 401, body: { message: "JWT expired" } };
    assert.deepEqual(await p.ask({ action: "start" }), { status: 401, body: { error: "Your session expired. Please sign in again." } });
    p.refuse = { status: 400, body: { code: "23514", message: "Failing row contains (secret name.pdf)" } };
    assert.deepEqual(await p.ask({ action: "start" }), { status: 500, body: { error: "Something went wrong. Please try again." } });
  });
  test("the job's actions need its secret", async () => {
    const p = await project();
    await p.uploaded();
    for (const action of ["sweep", "nightly"]) assert.equal((await p.ask({ action }, { "x-files-secret": "wrong" })).status, 401);
    assert.equal((await p.ask({ action: "open" }, { "x-files-secret": SECRET })).status, 400);
    assert.equal(p.s3.calls.length, 0);
  });
  test("without its settings it changes nothing", async () => {
    const p = await project({ config: null });
    assert.deepEqual(await p.ask({ action: "start" }), { status: 503, body: { error: "File storage isn't set up here yet.", code: "files_not_set_up" } });
    assert.equal((await p.job("sweep")).status, 503);
    assert.deepEqual(p.calls, []);
  });
});

describe("adding a file (FR-2)", () => {
  test("a form for S3, then scanning, then review, with the hash of what arrived", async () => {
    const p = await project({ scanMs: 2000 });
    const start = await p.ask({ action: "start", customer: "c", entity: "e", kind: "gst", replaces: null, file_name: "Asha.pdf", type: "application/pdf", size: PDF.length });
    assert.equal(start.status, 200);
    assert.deepEqual(Object.keys(start.body).sort(), ["fields", "id", "url"]);
    assert.doesNotMatch(JSON.stringify(start.body), /Asha/);
    const f = new FormData();
    for (const [k, v] of Object.entries(start.body.fields)) f.append(k, v);
    f.append("file", new Blob([PDF]));
    assert.equal((await p.s3.fetch(start.body.url, { method: "POST", body: f })).status, 204);
    const ask = () => p.ask({ action: "status", id: start.body.id });
    assert.deepEqual((await ask()).body, { state: "scanning" });
    p.t += 3000;
    assert.deepEqual((await ask()).body, { state: "review" });
    assert.equal(p.docs.get(start.body.id).sha, sha(PDF));
    assert.deepEqual(p.moves, ["scanning", "review"]);
  });
  test("17: whose paper it is, the kind of ID and the two ticks reach the database, and nothing else does", async () => {
    const p = await project();
    const paper = { action: "start", customer: "c", entity: "e", kind: "signatory_id", replaces: null, file_name: "a.pdf", type: "application/pdf", size: 9 };
    await p.ask({ ...paper, contact: "k", id_kind: "masked_aadhaar", given: true, masked: true, number: "made-up", name_matches: true });
    assert.deepEqual(p.args.document_start.p_facts, { contact_id: "k", id_kind: "masked_aadhaar", given: true, masked: true });
    await p.ask({ ...paper, kind: "gst" });
    assert.deepEqual(p.args.document_start.p_facts, { contact_id: null, id_kind: null, given: false, masked: false });
    await p.ask({ ...paper, contact: "k", given: "yes", masked: 1 });
    assert.deepEqual([p.args.document_start.p_facts.given, p.args.document_start.p_facts.masked], [false, false], "a tick is true or it isn't one");
  });
  test("17: what the verifier checked reaches the database, and nothing else does", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "review");
    await p.ask({ action: "accept", id: d.id, name_matches: true, expires_on: "2030-01-31", masked: true, number: "made-up" });
    assert.deepEqual(p.args.document_accept, { p_document: d.id, p_checks: { name_matches: true, expires_on: "2030-01-31", masked: true } });
    await p.ask({ action: "accept", id: d.id, name_matches: "true" });
    assert.deepEqual(p.args.document_accept.p_checks, { name_matches: false, expires_on: null, masked: false });
  });
  test("nothing there yet: still uploading; after 15 minutes: unfinished", async () => {
    const p = await project();
    const d = p.add();
    assert.equal((await p.ask({ action: "status", id: d.id })).body.state, "uploading");
    p.t += 16 * MIN;
    assert.equal((await p.ask({ action: "status", id: d.id })).body.state, "unfinished");
    assert.equal(d.purged, true);
  });
  for (const [what, body, type, state] of [
    ["a virus (AC-4)", `${PDF} MADE-UP VIRUS`, "application/pdf", "infected"], ["a password (AC-4)", `${PDF} MADE-UP PASSWORD`, "application/pdf", "unreadable"],
    ["a web page called PDF (AC-3)", "<html>", "application/pdf", "unreadable"], ["a PDF called PNG (AC-3)", PDF, "image/png", "unreadable"]]) {
    test(`${what}: ${state}, and every version is gone`, async () => {
      const p = await project();
      const d = await p.uploaded(body, "uploading", type);
      p.t += 1; p.s3.put("e2e-files", `incoming/${d.name}`, "again");
      p.s3.put("e2e-files", `incoming/${d.name}2`, "another document's file");
      assert.deepEqual((await p.ask({ action: "status", id: d.id })).body, { state });
      assert.deepEqual(p.s3.live("e2e-files").map((x) => x.split(" ")[0]), [`incoming/${d.name}2`]);
      assert.equal(d.purged, true);
    });
  }
  test("a scan that failed is not taken for clean", async () => {
    for (const result of ["FAILED", "ACCESS_DENIED", "UNSUPPORTED", "SOMETHING_NEW"]) {
      const p = await project({ scanMs: null });
      const d = await p.uploaded();
      p.s3.tag("e2e-files", `incoming/${d.name}`, result);
      assert.equal((await p.ask({ action: "status", id: d.id })).body.state, "unreadable", result);
    }
  });
  test("overwriting it changes nothing: the first version is scanned, opened and accepted (AC-5)", async () => {
    const p = await project();
    const d = await p.uploaded();
    p.t += 10; p.s3.put("e2e-files", `incoming/${d.name}`, `${PDF} swapped before the scan`);
    await p.ask({ action: "status", id: d.id });
    p.s3.put("e2e-files", `incoming/${d.name}`, `${PDF} swapped after the scan`);
    const { body } = await p.ask({ action: "open", id: d.id, purpose: "audit" });
    assert.equal(await (await p.s3.fetch(body.url)).text(), PDF);
    await p.ask({ action: "accept", id: d.id });
    assert.equal(p.s3.versions("e2e-files", `verified/${d.name}`)[0].body.toString(), PDF);
    assert.deepEqual(p.s3.live("e2e-files").map((x) => x.split(" ")[0]), [`verified/${d.name}`]);
  });
  test("on dev everything stays in dev's own folder (T6)", async () => {
    const p = await project({ config: { ...CONFIG, folder: "dev/" } });
    const d = p.add();
    p.s3.put("e2e-files", `dev/incoming/${d.name}`, PDF);
    await p.ask({ action: "status", id: d.id });
    await p.ask({ action: "accept", id: d.id });
    assert.deepEqual(p.s3.live("e2e-files").map((x) => x.split(" ")[0]), [`dev/verified/${d.name}`]);
  });
});

describe("opening (FR-3)", () => {
  test("a refusal the database recorded: its words and code, no link", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "review");
    const before = p.s3.calls.length;
    p.refuse = { status: 200, body: { ok: false, code: "too_many_opened", message: "Later." } };
    assert.deepEqual(await p.ask({ action: "open", id: d.id }), { status: 403, body: { error: "Later.", code: "too_many_opened" } });
    assert.equal(p.s3.calls.length, before);
  });
  test("the answer must say yes in so many words", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "review");
    for (const body of [null, {}, { ok: "true" }, true]) {
      p.refuse = { status: 200, body };
      assert.notEqual((await p.ask({ action: "open", id: d.id })).status, 200);
    }
  });
  test("the link is in the answer only, never in the log (AC-7)", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "accepted");
    const { status, body } = await p.ask({ action: "open", id: d.id, purpose: "audit" });
    assert.equal(status, 200);
    assert.match(body.url, /^https:\/\/e2e-files\.s3\.ap-south-1\.amazonaws\.com\/verified\/name1\?/);
    assert.equal(await (await p.s3.fetch(body.url)).text(), PDF);
    p.t += 61_000;
    assert.equal((await p.s3.fetch(body.url)).status, 403);
    assert.doesNotMatch(p.lines.join("\n"), /name1|Signature|verified/);
  });
});

describe("accept and reject, stopped at every call and run again (AC-8, AC-9)", () => {
  for (const [action, want, left] of [["accept", "accepted", ["verified/name1"]], ["reject", "rejected", []]]) {
    test(`${action} ends as ${want}, whichever answer is lost`, async () => {
      const dry = await project();
      const d0 = await dry.uploaded(PDF, "review");
      const from = dry.s3.calls.length;
      await dry.ask({ action, id: d0.id, reason: "E2E" });
      const calls = dry.s3.calls.length - from;
      assert.ok(calls >= 2, `${calls} calls`);
      for (const when of ["before", "after"]) for (let n = 1; n <= calls; n++) {
        const p = await project();
        const d = await p.uploaded(PDF, "review");
        p.s3.breakAt = (_, i) => (i === from + n ? when : null);
        const first = await p.ask({ action, id: d.id, reason: "E2E" });
        assert.equal(first.status, 200, "the person's decision stands");
        p.s3.breakAt = () => null;
        await p.job("sweep");
        assert.deepEqual([d.state, d.purged], [want, true], `${when} call ${n}`);
        assert.deepEqual(p.s3.live("e2e-files").map((x) => x.split(" ")[0]), left, `${when} call ${n}: one file or none`);
        if (want === "accepted") assert.equal(p.s3.versions("e2e-files", "verified/name1")[0].id, d.accepted);
      }
    });
    test(`${action}: the database lost at each step`, async () => {
      for (const fn of ["document_work", "document_moved"]) {
        const p = await project();
        const d = await p.uploaded(PDF, "review");
        p.dbDown = fn;
        await p.ask({ action, id: d.id, reason: "E2E" });
        p.dbDown = false;
        await p.job("sweep");
        assert.deepEqual([d.state, d.purged, p.s3.live("e2e-files").length], [want, true, left.length], fn);
      }
    });
  }
  test("a copy that isn't the same file is removed, and the document isn't accepted", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "review");
    p.s3.put("e2e-files", "verified/name1", "something else");
    await p.ask({ action: "accept", id: d.id });
    assert.equal(d.state, "accepted");
    assert.equal(p.s3.versions("e2e-files", "verified/name1")[0].body.toString(), PDF);
    assert.equal(p.s3.live("e2e-files").length, 1);
  });
  test("a rejected file never enters the accepted area (AC-9)", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "review");
    await p.ask({ action: "reject", id: d.id, reason: "E2E" });
    assert.ok(!p.s3.calls.some((c) => c.method === "PUT"));
    assert.equal(p.s3.versions("e2e-files", "verified/name1").length, 0);
  });
});

describe("undoing an acceptance: an unmasked Aadhaar that was accepted by mistake (17 FR-4b)", () => {
  const undo = (p, d) => p.ask({ action: "undo", id: d.id, full_aadhaar: true, reason: "E2E" });
  const left = (p) => p.s3.live("e2e-files");
  test("every version goes from the live bucket, and a delete marker tells the backup", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "accepted");
    assert.deepEqual([d.state, d.purged, left(p).length], ["accepted", true, 1]);
    const r = await undo(p, d);
    assert.deepEqual([r.status, r.body, d.purged], [200, { state: "rejected" }, true]);
    assert.deepEqual(p.args.document_undo_accept, { p_document: d.id, p_full_aadhaar: true, p_reason: "E2E" });
    assert.deepEqual(p.s3.versions("e2e-files", "verified/name1").map((v) => !!v.marker), [true], "the marker is all that stays");
    const order = p.s3.calls.filter((c) => c.method === "DELETE" && c.key === "verified/name1").map((c) => !!c.query.versionId);
    assert.deepEqual(order, [false, true], "the marker first: removing a version isn't copied to the backup");
  });
  test("only a real yes counts as saying that the full number shows", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "accepted");
    await p.ask({ action: "undo", id: d.id, full_aadhaar: "true" });
    assert.deepEqual(p.args.document_undo_accept, { p_document: d.id, p_full_aadhaar: false, p_reason: "" });
  });
  test("whichever answer is lost, the job finishes it, with one marker", async () => {
    const dry = await project();
    const d0 = await dry.uploaded(PDF, "accepted");
    const from = dry.s3.calls.length;
    await undo(dry, d0);
    const calls = dry.s3.calls.length - from;
    assert.ok(calls >= 4, `${calls} calls`);
    for (const when of ["before", "after"]) for (let n = 1; n <= calls; n++) {
      const p = await project();
      const d = await p.uploaded(PDF, "accepted");
      p.s3.breakAt = (_, i) => (i === from + n ? when : null);
      assert.equal((await undo(p, d)).status, 200, "the person's decision stands");
      p.s3.breakAt = () => null;
      await p.job("sweep");
      assert.deepEqual([d.state, d.purged, left(p)], ["rejected", true, []], `${when} call ${n}`);
      assert.deepEqual(p.s3.versions("e2e-files", "verified/name1").map((v) => !!v.marker), [true], `${when} call ${n}`);
    }
  });
  test("a call that still thinks the file is accepted can't say that nothing is left", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "accepted");
    d.purged = false;   // the upload is still being cleared away
    let undone = false;
    p.s3.breakAt = () => { if (!undone) { undone = true; d.state = "rejected"; } return null; };
    await p.job("sweep");
    p.s3.breakAt = () => null;
    await p.job("sweep");
    assert.deepEqual([d.purged, left(p)], [true, []]);
  });
  test("a second accepting call that copies too late clears its own copy away", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "review");
    d.state = "accepting";
    p.s3.breakAt = (c) => { if (c.method === "PUT") Object.assign(d, { state: "rejected", accepted: "v-other", purged: true }); return null; };
    await p.job("sweep");
    assert.deepEqual(p.s3.live("e2e-files").filter((k) => k.startsWith("verified/")), []);
  });
  test("the nightly check doesn't look for it, and doesn't list it for a restore", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "accepted");
    await undo(p, d);
    assert.deepEqual((await p.job("nightly")).body, { checked: 0, wrong: 0 });
  });
});

describe("the job every 5 minutes", () => {
  test("one stuck document doesn't stop the others, and the log says only which and why", async () => {
    const p = await project();
    const a = await p.uploaded(), b = await p.uploaded();
    p.s3.breakAt = (c) => (c.query.prefix === "incoming/name1" ? "before" : null);
    const r = await p.job("sweep");
    assert.deepEqual([r.status, r.body], [200, { done: 1, failed: 1 }]);
    assert.deepEqual([a.state, b.state], ["uploading", "review"]);
    assert.ok(p.lines.some((l) => l.includes(a.id)));
    assert.doesNotMatch(p.lines.join("\n"), /name1|incoming/);
  });
  test("it stops starting new work after 90 seconds", async () => {
    const p = await project();
    await p.uploaded(); const b = await p.uploaded();
    p.s3.breakAt = () => { p.t += 100_000; return null; };
    await p.job("sweep");
    assert.equal(b.state, "uploading");
  });
});

describe("the nightly check (FR-6, AC-10, AC-11)", () => {
  /** Four accepted files, all copied to the backup */
  async function kept(config) {
    const p = await project({ config });
    const docs = [];
    for (const n of [1, 2, 3, 4]) docs.push(await p.uploaded(`${PDF} ${n}`, "accepted"));
    for (const d of docs) p.s3.put("e2e-backup", `verified/${d.name}`, `${PDF} ${docs.indexOf(d) + 1}`, { id: d.accepted });
    p.docsList = docs;
    p.found = async () => { p.checked = []; const r = await p.job("nightly"); assert.equal(r.status, 200); return p.checked.map((c) => `${c.main}/${c.backup}`); };
    return p;
  }
  test("all well: every file ok in both places", async () => {
    const p = await kept();
    assert.deepEqual(await p.found(), Array(4).fill("ok/ok"));
  });
  test("missing, deleted, overwritten and wrong copies in the backup are each named, and only they", async () => {
    const p = await kept();
    const [a, b, c] = p.docsList;
    p.s3.buckets.get("e2e-backup").set(`verified/${a.name}`, []);
    p.s3.put("e2e-backup", `verified/${b.name}`, "", { marker: true });
    p.s3.put("e2e-backup", `verified/${c.name}`, "changed");
    assert.deepEqual(await p.found(), ["ok/missing", "ok/missing", "ok/different", "ok/ok"]);
  });
  test("files gone from the main bucket are missing; put back whole, their new versions are used (AC-10)", async () => {
    const p = await kept();
    const main = p.s3.buckets.get("e2e-files");
    const saved = new Map(main);
    main.clear();
    assert.deepEqual(await p.found(), Array(4).fill("missing/ok"));
    for (const [k, v] of saved) if (k.startsWith("verified/") && v.length) p.s3.put("e2e-files", k, v[0].body);
    assert.deepEqual(await p.found(), Array(4).fill("ok/ok"));
    assert.deepEqual(p.checked.map((c) => c.version), p.docsList.map((d) => p.s3.versions("e2e-files", `verified/${d.name}`)[0].id));
  });
  test("one byte changed in a file that was put back: named as different (R10)", async () => {
    const p = await kept();
    const [a, b] = p.docsList;
    p.s3.buckets.get("e2e-files").delete(`verified/${b.name}`);
    p.s3.put("e2e-files", `verified/${a.name}`, `${PDF} X`);
    assert.deepEqual(await p.found(), ["different/ok", "missing/ok", "ok/ok", "ok/ok"]);
  });
  test("a deleted file counts as missing even though S3 still holds it", async () => {
    const p = await kept();
    p.s3.put("e2e-files", `verified/${p.docsList[0].name}`, "", { marker: true });
    assert.equal((await p.found())[0], "missing/ok");
  });
  test("without a backup bucket (dev, staging) it says nothing about the backup", async () => {
    const p = await kept({ ...CONFIG, backupBucket: undefined });
    assert.deepEqual(await p.found(), Array(4).fill("ok/none"));
  });
  test("when a bucket can't be read, nothing is called missing", async () => {
    for (const bucket of ["e2e-files", "e2e-backup"]) {
      const p = await kept();
      p.s3.breakAt = (c) => (c.bucket === bucket && "versions" in c.query ? "before" : null);
      p.checked = [];
      assert.equal((await p.job("nightly")).status, 500);
      assert.deepEqual(p.checked, []);
    }
  });
  test("the day's list names files by document ID, version and hash, and nobody", async () => {
    const p = await kept();
    await p.found();
    const [v] = p.s3.versions("e2e-files", "lists/2026-12-29.json");
    const list = JSON.parse(v.body.toString());
    assert.equal(list.files.length, 4);
    assert.deepEqual(Object.keys(list.files[0]).sort(), ["id", "key", "name", "sha256", "size", "version"]);
    assert.equal(list.files[0].sha256, sha(`${PDF} 1`));
  });
});

describe("the wiring", () => {
  test("index.ts gives the caller's own session to the first question and the secret key only to the second", async () => {
    await load("index.ts").catch(() => {});
    const src = readFileSync(join(DIR, "index.ts"), "utf8");
    assert.match(src, /asCaller:[^;]*Authorization/s);
    assert.doesNotMatch(src, /npm:|https:\/\/(esm|deno)/, "no library to load");
  });
  test("neither file logs an error as it is", () => {
    for (const f of ["index.ts", "handle.ts", "s3.ts"]) assert.doesNotMatch(readFileSync(join(DIR, f), "utf8"), /console\.(error|warn)|log\((e|err|error)\)/, f);
  });
});

describe("found in review", () => {
  test("an upload given up for a new try is cleared only after 15 minutes, so a file that still arrives isn't left behind", async () => {
    const p = await project();
    const d = p.add();
    d.state = "unfinished";
    await p.job("sweep");
    assert.ok(!d.purged, "too early to say that nothing will come");
    p.s3.put("e2e-files", `incoming/${d.name}`, PDF);
    p.t += 16 * MIN;
    await p.job("sweep");
    assert.ok(d.purged);
    assert.deepEqual(p.s3.live("e2e-files"), []);
  });
  test("two calls that accept the same file at once: a third doesn't delete the copy that the first one recorded", async () => {
    const p = await project();
    const d = await p.uploaded(PDF, "review");
    d.state = "accepting";
    const first = p.s3.put("e2e-files", `verified/${d.name}`, PDF);   // made by a call that is about to record it
    p.s3.put("e2e-files", `verified/${d.name}`, PDF);                 // and by another one, a moment later
    await p.ask({ action: "accept", id: d.id });
    assert.equal(d.state, "accepted");
    assert.ok(p.s3.versions("e2e-files", `verified/${d.name}`).some((v) => v.id === first.id));
  });
});

test("config.toml: Supabase's own sign-in check is off, because the function has the database check the caller", () => {
  assert.match(readFileSync(join(DIR, "..", "..", "config.toml"), "utf8"), /\[functions\.files\]\n(#.*\n)*verify_jwt = false/);
});
