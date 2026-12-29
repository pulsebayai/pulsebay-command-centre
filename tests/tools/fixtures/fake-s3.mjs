// 16: a small stand-in for Amazon S3 and its virus scan, in memory. The node tests hand its `fetch` to the files
// function; the browser tests run it as a server on localhost (`node tests/tools/fixtures/fake-s3.mjs <port>`).
// It keeps versions and delete markers, checks an upload form as S3 does, and refuses to hand out a file under
// incoming/ that isn't marked clean, as the real bucket's policy does. Only made-up files go in.
import { createHash, createHmac, randomBytes } from "node:crypto";
import { createServer } from "node:http";

const xml = (s) => new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${s}`, { status: 200, headers: { "Content-Type": "application/xml" } });
const fail = (status, code) => new Response(`<?xml version="1.0"?><Error><Code>${code}</Code></Error>`, { status, headers: { "Content-Type": "application/xml" } });
const hmac = (key, s) => createHmac("sha256", key).update(s).digest();
const esc = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

export class FakeS3 {
  /** secret: checks form signatures when given. scanMs: how long a scan takes; null = it never finishes by itself */
  constructor({ secret = null, scanMs = 0, now = Date.now, page = 1000 } = {}) {
    Object.assign(this, { secret, scanMs, now, page });
    this.buckets = new Map();
    this.calls = [];
    /** (call, number) => "before" | "after" | null: lose the answer before or after the work is done */
    this.breakAt = () => null;
    this.fetch = this.fetch.bind(this);
  }
  versions(bucket, key) { return (this.buckets.get(bucket) ?? new Map()).get(key) ?? []; }
  live(bucket) { return [...(this.buckets.get(bucket) ?? new Map())].flatMap(([k, v]) => v.filter((x) => !x.marker).map((x) => `${k} ${x.id}`)); }
  put(bucket, key, body, more = {}) {
    if (!this.buckets.has(bucket)) this.buckets.set(bucket, new Map());
    const b = this.buckets.get(bucket);
    const v = { id: `v${randomBytes(6).toString("hex")}`, body: Buffer.from(body), at: this.now(), tags: {}, ...more };
    b.set(key, [v, ...(b.get(key) ?? [])]);
    return v;
  }
  tag(bucket, key, status, id) {
    const v = this.versions(bucket, key).find((x) => !id || x.id === id);
    v.tags.GuardDutyMalwareScanStatus = status;
  }
  scan(v, key) {
    if (!key.includes("incoming/") || v.tags.GuardDutyMalwareScanStatus || this.scanMs === null || this.now() - v.at < this.scanMs) return;
    const s = v.body.toString("latin1");
    v.tags.GuardDutyMalwareScanStatus = s.includes("MADE-UP VIRUS") ? "THREATS_FOUND" : s.includes("MADE-UP PASSWORD") ? "UNSUPPORTED" : "NO_THREATS_FOUND";
  }

  async fetch(input, init = {}) {
    const url = new URL(input);
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    const virtual = url.hostname.match(/^(.+)\.s3\.ap-south-1\.amazonaws\.com$/);
    const [, first, rest] = url.pathname.match(/^\/([^/]*)\/?(.*)$/);
    const bucket = virtual ? virtual[1] : first;
    const key = decodeURIComponent(virtual ? url.pathname.slice(1) : rest);
    const call = { method, bucket, key, query: Object.fromEntries(url.searchParams), headers: Object.fromEntries(headers), url: String(url) };
    this.calls.push(call);
    const cut = this.breakAt(call, this.calls.length);
    if (cut === "before") throw new TypeError("connection lost");
    const answer = await this.answer(call, init.body);
    if (cut === "after") throw new TypeError("connection lost");
    return answer;
  }

  async answer({ method, bucket, key, query, headers }, body) {
    if (method === "GET" && "versions" in query) return this.list(bucket, query);
    if (method === "POST") return this.form(bucket, body);
    const all = this.versions(bucket, key);
    if (method === "DELETE") {
      if (!query.versionId) { this.put(bucket, key, "", { marker: true }); return new Response(null, { status: 204 }); }
      this.buckets.get(bucket)?.set(key, all.filter((v) => v.id !== query.versionId));
      return new Response(null, { status: 204 });
    }
    if (method === "PUT") {
      const enc = headers["x-amz-server-side-encryption-aws-kms-key-id"];
      if (headers["x-amz-server-side-encryption"] !== "aws:kms" || !enc) return fail(403, "AccessDenied");
      const from = headers["x-amz-copy-source"];
      if (!from) return new Response(null, { status: 200, headers: { "x-amz-version-id": this.put(bucket, key, Buffer.from(await new Response(body).arrayBuffer()), { enc }).id } });
      const [, b, k, id] = from.match(/^\/([^/]+)\/(.+)\?versionId=(.+)$/);
      const source = this.versions(b, decodeURIComponent(k)).find((v) => v.id === id);
      if (!source) return fail(404, "NoSuchVersion");
      const copy = this.put(bucket, key, source.body, { enc });
      return new Response(`<CopyObjectResult><ETag>"x"</ETag></CopyObjectResult>`, { status: 200, headers: { "x-amz-version-id": copy.id } });
    }
    const v = query.versionId ? all.find((x) => x.id === query.versionId) : all[0];
    if (!v || v.marker) return fail(404, query.versionId ? "NoSuchVersion" : "NoSuchKey");
    this.scan(v, key);
    if ("tagging" in query) {
      return xml(`<Tagging><TagSet>${Object.entries(v.tags).map(([a, b]) => `<Tag><Key>${a}</Key><Value>${b}</Value></Tag>`).join("")}</TagSet></Tagging>`);
    }
    if (key.includes("incoming/") && v.tags.GuardDutyMalwareScanStatus !== "NO_THREATS_FOUND") return fail(403, "AccessDenied");
    if (query["X-Amz-Date"]) {
      const at = Date.parse(query["X-Amz-Date"].replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z"));
      if (this.now() > at + Number(query["X-Amz-Expires"]) * 1000) return fail(403, "AccessDenied");
    }
    return new Response(v.body, { status: 200, headers: { "Content-Type": query["response-content-type"] ?? "binary/octet-stream" } });
  }

  list(bucket, query) {
    const rows = [...(this.buckets.get(bucket) ?? new Map())].filter(([k, v]) => k.startsWith(query.prefix ?? "") && v.length).sort(([a], [b]) => (a < b ? -1 : 1))
      .flatMap(([k, v]) => v.map((x, i) => ({ k, x, latest: i === 0 })));
    const from = query["key-marker"] ? rows.findIndex((r) => r.k === query["key-marker"] && r.x.id === query["version-id-marker"]) + 1 : 0;
    const part = rows.slice(from, from + this.page), last = part.at(-1), more = from + this.page < rows.length;
    return xml(`<ListVersionsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>${more}</IsTruncated>${more ? `<NextKeyMarker>${esc(last.k)}</NextKeyMarker><NextVersionIdMarker>${last.x.id}</NextVersionIdMarker>` : ""}${
      part.map(({ k, x, latest }) => { const t = x.marker ? "DeleteMarker" : "Version";
        return `<${t}><Key>${esc(k)}</Key><VersionId>${x.id}</VersionId><IsLatest>${latest}</IsLatest><LastModified>${new Date(x.at).toISOString()}</LastModified>${x.marker ? "" : `<Size>${x.body.length}</Size>`}</${t}>`; }).join("")}</ListVersionsResult>`);
  }

  /** What S3 checks about a form before it keeps the file */
  async form(bucket, body) {
    const f = body instanceof FormData ? body : await new Response(body, { headers: { "Content-Type": this.formType } }).formData();
    const policy = JSON.parse(Buffer.from(String(f.get("policy")), "base64").toString());
    if (this.now() > Date.parse(policy.expiration)) return fail(403, "AccessDenied");
    if (this.secret) {
      const [, day, region, service] = String(f.get("x-amz-credential")).split("/");
      const k = [day, region, service, "aws4_request"].reduce(hmac, `AWS4${this.secret}`);
      if (hmac(k, String(f.get("policy"))).toString("hex") !== f.get("x-amz-signature")) return fail(403, "SignatureDoesNotMatch");
    }
    const file = Buffer.from(await f.get("file").arrayBuffer());
    const named = new Set(["policy", "x-amz-signature", "file"]);
    for (const c of policy.conditions) {
      if (Array.isArray(c) && c[0] === "content-length-range") {
        if (file.length > c[2]) return fail(400, "EntityTooLarge");
        if (file.length < c[1]) return fail(400, "EntityTooSmall");
        continue;
      }
      const [name, value] = Object.entries(c)[0];
      named.add(name);
      if ((name === "bucket" ? bucket : f.get(name)) !== value) return fail(403, "AccessDenied");
    }
    if ([...f.keys()].some((k) => !named.has(k))) return fail(403, "AccessDenied");
    const v = this.put(bucket, String(f.get("key")), file, { enc: f.get("x-amz-server-side-encryption-aws-kms-key-id"), sha: createHash("sha256").update(file).digest("hex") });
    return new Response(null, { status: 204, headers: { "x-amz-version-id": v.id } });
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()) && process.argv[2]) {
  const s3 = new FakeS3({ scanMs: 500 });
  createServer(async (req, res) => {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Expose-Headers": "x-amz-version-id" };
    if (req.method === "OPTIONS") { res.writeHead(204, cors).end(); return; }
    const parts = [];
    for await (const p of req) parts.push(p);
    const body = Buffer.concat(parts);
    s3.formType = req.headers["content-type"];
    try {
      const a = await s3.fetch(`http://localhost${req.url}`, { method: req.method, headers: req.headers, ...(body.length ? { body } : {}) });
      res.writeHead(a.status, { ...Object.fromEntries(a.headers), ...cors }).end(Buffer.from(await a.arrayBuffer()));
    } catch (e) { console.error(e); res.writeHead(500, cors).end(); }
  }).listen(Number(process.argv[2]), "0.0.0.0", () => console.log(`fake S3 on ${process.argv[2]}`));
}
