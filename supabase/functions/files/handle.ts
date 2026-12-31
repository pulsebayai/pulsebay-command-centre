// What the files function does with one call. The database, Amazon and the clock are passed in, so the tests run it
// in Node. Every question goes to the database first, as the person who asks: what they may do is decided there.
//
// Each step of a file's way is recorded in the database only after it is done, and every step can be done again. So
// a call that is cut off anywhere leaves nothing wrong: the page, or the job every 5 minutes, carries on from there.
// The log holds document ids and result codes only, never a name, a link or a message from elsewhere.
import { isWhatItSays, type S3, S3Error, sha256, type Version } from "./s3.ts";

type Db = (fn: string, args: Record<string, unknown>) => Promise<Response>;
export type Deps = {
  /** Calls a database function with the person's own session */
  asCaller: (authorization: string, fn: string, args: Record<string, unknown>) => Promise<Response>;
  /** Calls one of the files function's own database functions, with the project's secret key */
  service: Db;
  /** Null when this environment's storage settings are missing */
  s3: S3 | null;
  now: () => number;
  log: (line: string) => void;
};
type Work = {
  id: string; state: string; content_type: string; size: number; created_at: string; s3_name: string;
  first_version: string | null; sha256: string | null; accepted_version: string | null; purged: boolean;
};
type Kept = { id: string; s3_name: string; version: string; size: number; sha256: string; key: string };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
/** No new document or page is started after this; Supabase stops a call at 150 seconds */
const WORK_FOR_MS = 90_000;
const GIVE_UP_MS = 15 * 60_000;

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

/** The database's answer to the person, or the refusal to send them */
class Refused extends Error {
  answer: Response;
  constructor(answer: Response) { super("refused"); this.answer = answer; }
}
async function answerOf(res: Response): Promise<unknown> {
  if (res.ok) return res.json();
  if (res.status === 401) throw new Refused(reply(401, { error: "Your session expired. Please sign in again." }));
  const e = await res.json().catch(() => ({}));
  // 42501 is the rules' own refusal, written for people. Anything else is technical and isn't passed on
  if (e?.code === "42501" && typeof e.message === "string") throw new Refused(reply(403, { error: e.message, ...(e.hint ? { code: e.hint } : {}) }));
  throw new Error("database");
}

export async function handle(req: Request, { asCaller, service, s3, now, log }: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });
  const secret = req.headers.get("x-files-secret");
  const auth = req.headers.get("Authorization") ?? "";
  if (!secret && !auth.startsWith("Bearer ")) return reply(401, { error: "Sign in first." });

  let body: Record<string, unknown>;
  try { body = (await req.json()) ?? {}; } catch { return reply(400, { error: "Bad request." }); }
  const action = String(body.action);
  if (!(secret ? ["sweep", "nightly"] : ["start", "status", "open", "accept", "reject", "undo"]).includes(action)) return reply(400, { error: "Unknown action." });
  if (!s3) return reply(503, { error: "File storage isn't set up here yet.", code: "files_not_set_up" });

  const until = now() + WORK_FOR_MS;
  const { folder, kmsKey, backupBucket } = s3.config;
  const incoming = (d: { s3_name: string }) => `${folder}incoming/${d.s3_name}`;
  const verified = (d: { s3_name: string }) => `${folder}verified/${d.s3_name}`;
  const why = (e: unknown) => (e instanceof S3Error ? `s3_${e.status}_${e.code}` : e instanceof Error ? e.name : "unknown");

  async function own<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const res = await service(fn, args);
    if (!res.ok) throw new Error("database");
    return res.json();
  }
  const work = (id: string) => own<Work>("document_work", { p_document: id });
  const moved = (d: Work, to: string, p: Record<string, unknown> = {}) => own<string>("document_moved", { p_document: d.id, p_to: to, p });
  const versionsOf = async (key: string) => (await s3!.versions(key)).filter((v) => v.key === key);

  /** The accepted copy: one that is there already from a call that was cut off, or a new one. Never one with other content */
  async function acceptedCopy(d: Work): Promise<string> {
    const same = async (version: string) => (await sha256(await s3!.read(verified(d), version))) === d.sha256;
    let good: string | undefined;
    // Two calls may have copied at the same moment. Both copies are right, and either may be the one on record, so only a wrong one goes
    for (const v of await versionsOf(verified(d))) {
      if (!v.marker && await same(v.id)) good ??= v.id;
      else await s3!.remove(verified(d), v.id);
    }
    if (good) return good;
    const version = await s3!.copy(incoming(d), d.first_version!, verified(d));
    if (await same(version)) return version;
    await s3!.remove(verified(d), version);
    throw new S3Error(200, "CopyDiffers");
  }

  /** The accepted copy goes from the live bucket, every version of it. The marker comes first, so the backup is told even if this is cut off */
  async function clearAccepted(d: Work) {
    const all = await versionsOf(verified(d)), files = all.filter((v) => !v.marker);
    if (!files.length) return;
    if (!all.some((v) => v.latest && v.marker)) await s3!.mark(verified(d));
    for (const v of files) await s3!.remove(verified(d), v.id);
  }

  /** One step along a document's way. False when there is nothing to do now */
  async function step(d: Work): Promise<boolean> {
    switch (d.state) {
      case "uploading": {
        // The first version is the one that counts: a second upload through the same form can't take its place
        const first = (await versionsOf(incoming(d))).filter((v) => !v.marker).at(-1);
        if (first) await moved(d, "scanning", { version: first.id, size: first.size });
        else if (now() - Date.parse(d.created_at) > GIVE_UP_MS) await moved(d, "unfinished");
        else return false;
        return true;
      }
      case "scanning": {
        const result = await s3!.scanResult(incoming(d), d.first_version!);
        if (!result) return false;
        if (result === "THREATS_FOUND") { await moved(d, "infected"); return true; }
        // Only one answer means clean. Password-protected, failed or unknown: it can't be used
        if (result !== "NO_THREATS_FOUND") { await moved(d, "unreadable"); return true; }
        const bytes = await s3!.read(incoming(d), d.first_version!);
        if (isWhatItSays(d.content_type, bytes)) await moved(d, "review", { sha256: await sha256(bytes) });
        else await moved(d, "unreadable");
        return true;
      }
      case "accepting":
        // Accepted by another call and undone since: this call's copy goes too
        if ((await moved(d, "accepted", { version: await acceptedCopy(d), key: kmsKey })) === "rejected") await clearAccepted(d);
        return true;
      case "review":
        return false;
      default:   // It has ended one way or the other: nothing stays where it was uploaded
        if (d.purged) return false;
        // Given up for a new try, its upload may still be on the way. The job comes back for it
        if (d.state === "unfinished" && now() - Date.parse(d.created_at) <= GIVE_UP_MS) return false;
        for (const v of await versionsOf(incoming(d))) await s3!.remove(incoming(d), v.id);
        if (d.state === "rejected" && d.accepted_version) await clearAccepted(d);
        await moved(d, "purged", { of: d.state });
        return true;
    }
  }
  async function carryOn(d: Work): Promise<Work> {
    for (let i = 0; i < 5; i++) {
      const before = d.state;
      if (!(await step(d))) break;
      d = await work(d.id);
      if (d.state === before && d.purged) break;
    }
    return d;
  }

  /** For a person: what they asked for is recorded already, so a problem with Amazon isn't their error. The job tries again */
  async function onwards(id: string, state: string): Promise<Response> {
    try {
      state = (await carryOn(await work(id))).state;
    } catch (e) {
      log(`${id} ${state} ${why(e)}`);
      try { state = (await work(id)).state; } catch { /* the state we know */ }
    }
    return reply(200, { state });
  }

  async function sweep(): Promise<Response> {
    let done = 0, failed = 0;
    for (const d of await own<Work[]>("documents_to_do", { p_limit: 200 })) {
      if (now() > until) break;
      try { await carryOn(d); done++; } catch (e) { failed++; log(`${d.id} ${d.state} ${why(e)}`); }
    }
    return reply(200, { done, failed });
  }

  /** Every accepted file against what is in the bucket and in the backup, and the day's list of files */
  async function nightly(): Promise<Response> {
    const newest = async (bucket?: string) => new Map((await s3!.versions(`${folder}verified/`, bucket)).filter((v) => v.latest).map((v): [string, Version] => [v.key, v]));
    // Both lists are read in full first: a bucket that can't be read must not look like missing files
    const [main, backup] = [await newest(), backupBucket ? await newest(backupBucket) : null];
    const files: { id: string; name: string; version: string; sha256: string; size: number; key: string }[] = [];
    let after: string | null = null, wrong = 0;
    for (;;) {
      const page: Kept[] = await own("documents_accepted", { p_after: after, p_limit: 1000 });
      if (!page.length) break;
      const found: Record<string, unknown>[] = [];
      for (const d of page) {
        const here = main.get(verified(d)), copy = backup?.get(verified(d));
        let state = !here || here.marker ? "missing" : here.id === d.version ? "ok" : "different";
        if (state === "different") {
          // Put back from the backup, a file has a new version. It is the same file only if its content is
          if (now() > until) continue;   // no time to read it now: say nothing rather than something wrong
          if ((await sha256(await s3!.read(verified(d), here!.id))) === d.sha256) state = "ok";
        }
        const version = state === "ok" ? here!.id : d.version;
        const kept = !backup ? "none" : !copy || copy.marker ? "missing" : copy.size === d.size && [d.version, version].includes(copy.id) ? "ok" : "different";
        if (state !== "ok" || kept === "missing" || kept === "different") { wrong++; log(`${d.id} main ${state} backup ${kept}`); }
        found.push({ id: d.id, main: state, backup: kept, ...(state === "ok" ? { version } : {}) });
        files.push({ id: d.id, name: verified(d), version, sha256: d.sha256, size: d.size, key: d.key });
      }
      await own("documents_checked", { p: found });
      after = page[page.length - 1].id;
    }
    const day = new Date(now() + 5.5 * 3_600_000).toISOString().slice(0, 10);   // India's date
    await s3!.write(`${folder}lists/${day}.json`, new TextEncoder().encode(JSON.stringify({ day, files })));
    return reply(200, { checked: files.length, wrong });
  }

  try {
    if (secret) {
      const ok = await service("check_files_secret", { p_secret: secret });
      if (!ok.ok) return reply(401, { error: "Not allowed." });
      return action === "sweep" ? await sweep() : await nightly();
    }
    const ask = async (fn: string, args: Record<string, unknown>) => answerOf(await asCaller(auth, fn, args));
    const id = body.id as string;
    switch (action) {
      case "start": {
        const made = await ask("document_start", { p_customer: body.customer, p_entity: body.entity, p_kind: body.kind, p_replaces: body.replaces ?? null, p_file_name: body.file_name, p_type: body.type, p_size: body.size,
          p_facts: { contact_id: body.contact ?? null, id_kind: body.id_kind ?? null, given: body.given === true, masked: body.masked === true } });
        const d = await work(made as string);
        return reply(200, { id: d.id, ...(await s3.uploadForm(incoming(d), d.content_type)) });
      }
      case "status":
        return onwards(id, String(await ask("document_check", { p_document: id })));
      case "open": {
        const a = (await ask("document_open", { p_document: id, p_purpose: body.purpose ?? "", p_words: body.words ?? "" })) as { ok?: unknown; code?: string; message?: string } | null;
        if (a?.ok !== true) return reply(403, { error: a?.message ?? "This document can't be opened.", code: a?.code });
        const d = await work(id);
        const [key, version] = d.accepted_version ? [verified(d), d.accepted_version] : [incoming(d), d.first_version!];
        return reply(200, { url: await s3.link(key, version, d.content_type) });
      }
      case "accept":
        return onwards(id, String(await ask("document_accept", { p_document: id, p_checks: { name_matches: body.name_matches === true, expires_on: body.expires_on ?? null, masked: body.masked === true } })));
      case "undo":
        return onwards(id, String(await ask("document_undo_accept", { p_document: id, p_full_aadhaar: body.full_aadhaar === true, p_reason: body.reason ?? "" })));
      default:
        return onwards(id, String(await ask("document_reject", { p_document: id, p_reason: body.reason ?? "" })));
    }
  } catch (e) {
    if (e instanceof Refused) return e.answer;
    log(`${action} ${why(e)}`);
    return reply(500, { error: "Something went wrong. Please try again." });
  }
}
