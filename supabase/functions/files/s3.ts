// How the files function talks to Amazon S3: signing (Signature Version 4), the upload form, links, and the few
// calls it needs. No library, so the tests check every signature in Node against Amazon's own examples.
// Nothing here logs. An error carries S3's code only, never an address, a name or a link.

export type Keys = { accessKeyId: string; secretAccessKey: string; region: string };
export type Config = Keys & {
  bucket: string; kmsKey: string;
  /** Dev and staging share a bucket with a folder each: "dev/". Empty in production */
  folder: string;
  /** The bucket in the backup account; none on dev and staging */
  backupBucket?: string;
  /** A stand-in for S3 on the test machine. Only localhost is ever accepted */
  endpoint?: string;
};
export type Version = { key: string; id: string; latest: boolean; marker: boolean; size: number };
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const MOST_BYTES = 10 * 1024 * 1024;
const LASTS_S = 60;
const ENDING: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

/** This environment's settings, or null when one is missing or not acceptable */
export function filesConfig(env: Record<string, string | undefined>): Config | null {
  const get = (k: string) => env[k]?.trim() || undefined;
  const accessKeyId = get("FILES_AWS_KEY_ID"), secretAccessKey = get("FILES_AWS_SECRET"), bucket = get("FILES_BUCKET"), kmsKey = get("FILES_KMS_KEY");
  const endpoint = get("FILES_S3_ENDPOINT"), folder = get("FILES_FOLDER")?.replace(/\/+$/, "");
  if (!accessKeyId || !secretAccessKey || !bucket || !kmsKey) return null;
  if (endpoint && !/^http:\/\/localhost:\d+$/.test(endpoint)) return null;
  return { accessKeyId, secretAccessKey, region: "ap-south-1", bucket, kmsKey, folder: folder ? `${folder}/` : "", backupBucket: get("FILES_BACKUP_BUCKET"), endpoint };
}

/** This project's keys: the browser's one, and the one that skips the database's row rules */
export function apiKeys(env: Record<string, string | undefined>): { publishable?: string; secret?: string } {
  const keyIn = (list: string | undefined) => {
    try {
      const key = JSON.parse(list || "{}")?.default;
      return typeof key === "string" && key ? key : undefined;
    } catch {
      return undefined; // Not readable
    }
  };
  return { publishable: keyIn(env.SUPABASE_PUBLISHABLE_KEYS), secret: keyIn(env.SUPABASE_SECRET_KEYS) };
}

/** Whether a file's first bytes are those of its type */
export function isWhatItSays(type: string, b: Uint8Array): boolean {
  const starts = (bytes: number[], at = 0) => bytes.every((x, i) => b[at + i] === x);
  switch (type) {
    case "application/pdf": return starts([0x25, 0x50, 0x44, 0x46, 0x2d], starts([0xef, 0xbb, 0xbf]) ? 3 : 0);
    case "image/jpeg": return starts([0xff, 0xd8, 0xff]);
    case "image/png": return starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    default: return false;
  }
}

// ── Signing ──
const utf8 = (s: string) => new TextEncoder().encode(s);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (b: BufferSource) => hex(await crypto.subtle.digest("SHA-256", b));
async function hmac(key: BufferSource, s: string) {
  return crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), utf8(s));
}
const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const stamp = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, "");

async function signature(k: Keys, time: string, what: string) {
  let key: BufferSource = utf8(`AWS4${k.secretAccessKey}`);
  for (const part of [time.slice(0, 8), k.region, "s3", "aws4_request"]) key = await hmac(key, part);
  return hex(await hmac(key, what));
}
const scope = (k: Keys, time: string) => `${time.slice(0, 8)}/${k.region}/s3/aws4_request`;

/** The part both kinds of signature share. `url` must be the address exactly as it will be asked for */
async function signRequest(k: Keys, method: string, url: URL, headers: Record<string, string>, bodyHash: string, time: string) {
  const path = decodeURIComponent(url.pathname).split("/").map(encode).join("/");
  const query = [...url.searchParams].map(([a, b]) => `${encode(a)}=${encode(b)}`).sort().join("&");
  const names = Object.keys(headers).sort();
  const asked = [method, path, query, ...names.map((n) => `${n}:${headers[n].trim()}`), "", names.join(";"), bodyHash].join("\n");
  return signature(k, time, ["AWS4-HMAC-SHA256", time, scope(k, time), await sha256(utf8(asked))].join("\n"));
}

export async function signedHeaders(k: Keys, method: string, url: URL, headers: Record<string, string>, bodyHash: string, at: number): Promise<Record<string, string>> {
  const time = stamp(at);
  const all: Record<string, string> = { ...headers, "x-amz-date": time, "x-amz-content-sha256": bodyHash };
  const signed = { ...all, host: url.host };
  const sig = await signRequest(k, method, url, signed, bodyHash, time);
  return { ...all, authorization: `AWS4-HMAC-SHA256 Credential=${k.accessKeyId}/${scope(k, time)},SignedHeaders=${Object.keys(signed).sort().join(";")},Signature=${sig}` };
}

export async function signedLink(k: Keys, to: URL, seconds: number, at: number): Promise<string> {
  const url = new URL(to), time = stamp(at);
  for (const [a, b] of [["X-Amz-Algorithm", "AWS4-HMAC-SHA256"], ["X-Amz-Credential", `${k.accessKeyId}/${scope(k, time)}`], ["X-Amz-Date", time],
    ["X-Amz-Expires", String(seconds)], ["X-Amz-SignedHeaders", "host"]]) url.searchParams.set(a, b);
  url.searchParams.set("X-Amz-Signature", await signRequest(k, "GET", url, { host: url.host }, "UNSIGNED-PAYLOAD", time));
  return url.href.replaceAll("+", "%20");   // as it was signed
}

// ── The calls ──
export class S3Error extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(`S3 ${status} ${code}`);
    this.status = status;
    this.code = code;
  }
}
const inXml = (s: string, tag: string) => s.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1].replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&amp;", "&");

export function s3Client(c: Config, fetch: Fetch, now: () => number) {
  const address = (bucket: string, key = "", query: Record<string, string> = {}) => {
    const url = new URL(c.endpoint ? `${c.endpoint}/${bucket}/` : `https://${bucket}.s3.${c.region}.amazonaws.com/`);
    url.pathname += key.split("/").map(encode).join("/");
    for (const [a, b] of Object.entries(query)) url.searchParams.set(a, b);
    return url;
  };
  const NO_BODY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

  async function ask(method: string, url: URL, headers: Record<string, string> = {}, body?: Uint8Array<ArrayBuffer>): Promise<Response> {
    const signed = await signedHeaders(c, method, url, headers, body ? await sha256(body) : NO_BODY, now());
    // From inside the local stack's container, the test machine has another name
    const to = c.endpoint ? url.href.replace("//localhost:", "//host.docker.internal:") : url.href;
    const res = await fetch(to, { method, headers: signed, body, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new S3Error(res.status, inXml(await res.text(), "Code") ?? "unknown");
    return res;
  }
  const encrypted = { "x-amz-server-side-encryption": "aws:kms", "x-amz-server-side-encryption-aws-kms-key-id": c.kmsKey };
  const versionOf = (res: Response) => {
    const id = res.headers.get("x-amz-version-id");
    if (!id || id === "null") throw new S3Error(res.status, "NoVersion");   // versioning is off: nothing here is safe without it
    return id;
  };

  return {
    config: c,
    /** What the browser sends straight to S3. Only a form lets S3 itself refuse a large file */
    async uploadForm(key: string, type: string) {
      const time = stamp(now());
      const fields: Record<string, string> = {
        key, "Content-Type": type, ...encrypted,
        "x-amz-algorithm": "AWS4-HMAC-SHA256", "x-amz-credential": `${c.accessKeyId}/${scope(c, time)}`, "x-amz-date": time,
      };
      const policy = btoa(JSON.stringify({
        expiration: new Date(now() + LASTS_S * 1000).toISOString(),
        conditions: [{ bucket: c.bucket }, ...Object.entries(fields).map(([k, v]) => ({ [k]: v })), ["content-length-range", 1, MOST_BYTES]],
      }));
      return { url: address(c.bucket).href, fields: { ...fields, policy, "x-amz-signature": await signature(c, time, policy) } };
    },
    link: (key: string, version: string, type: string) => signedLink(c, address(c.bucket, key, {
      versionId: version, "response-content-type": type, "response-content-disposition": `inline; filename="document.${ENDING[type] ?? "bin"}"`, "response-cache-control": "no-store",
    }), LASTS_S, now()),

    /** Every version and delete marker whose name starts with `prefix`, newest first within a name */
    async versions(prefix: string, bucket = c.bucket): Promise<Version[]> {
      const out: Version[] = [];
      let next: Record<string, string> = {};
      do {
        const text = await (await ask("GET", address(bucket, "", { versions: "", prefix, ...next }))).text();
        for (const [, kind, body] of text.matchAll(/<(Version|DeleteMarker)>(.*?)<\/\1>/gs)) {
          out.push({ key: inXml(body, "Key") ?? "", id: inXml(body, "VersionId") ?? "", latest: inXml(body, "IsLatest") === "true", marker: kind === "DeleteMarker", size: Number(inXml(body, "Size") ?? 0) });
        }
        next = inXml(text, "IsTruncated") === "true" ? { "key-marker": inXml(text, "NextKeyMarker") ?? "", "version-id-marker": inXml(text, "NextVersionIdMarker") ?? "" } : {};
      } while (next["key-marker"]);
      return out;
    },
    /** The virus scan's result, or null while there is none */
    async scanResult(key: string, version: string): Promise<string | null> {
      const text = await (await ask("GET", address(c.bucket, key, { tagging: "", versionId: version }))).text();
      return text.match(/<Tag>(?:(?!<\/Tag>).)*?<Key>GuardDutyMalwareScanStatus<\/Key>\s*<Value>([A-Z_]+)<\/Value>/s)?.[1] ?? null;
    },
    async read(key: string, version: string) {
      return new Uint8Array(await (await ask("GET", address(c.bucket, key, { versionId: version }))).arrayBuffer());
    },
    /** Without the first one's tags. Its version */
    async copy(from: string, version: string, to: string) {
      const res = await ask("PUT", address(c.bucket, to), {
        ...encrypted, "x-amz-copy-source": `/${c.bucket}/${from.split("/").map(encode).join("/")}?versionId=${encode(version)}`, "x-amz-tagging-directive": "REPLACE",
      });
      const id = versionOf(res);
      // S3 can answer 200 and then say in the body that it failed
      const text = await res.text();
      if (!text.includes("<CopyObjectResult")) throw new S3Error(200, inXml(text, "Code") ?? "NoCopy");
      return id;
    },
    async write(key: string, body: Uint8Array<ArrayBuffer>) {
      return versionOf(await ask("PUT", address(c.bucket, key), { ...encrypted, "content-type": "application/json" }, body));
    },
    /** A delete marker. The backup copies it, and its own copy then goes when its lock ends; removing a version isn't copied */
    async mark(key: string) {
      await ask("DELETE", address(c.bucket, key));
    },
    async remove(key: string, version: string) {
      await ask("DELETE", address(c.bucket, key, { versionId: version }));
    },
  };
}
export type S3 = ReturnType<typeof s3Client>;
