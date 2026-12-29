// How the restore test talks to AWS: the AWS command line that GitHub's machines have, signed in through GitHub's own identity,
// so no key is stored. Four roles, all limited to the drill (infra/aws). An error keeps AWS's code and nothing else.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { signedLink } from "../../supabase/functions/files/s3.ts";

export const MAIN = "pulsebay-cc-files-drill", COPIES = "pulsebay-cc-files-drill-backup";
const REGION = "ap-south-1";

export class Refused extends Error {
  constructor(code) { super(code); this.code = code; }
}

export async function connect({ mainAccount, backupAccount, identity }) {
  const dir = await mkdtemp(join(tmpdir(), "file-restore-test-"));
  const roles = { app: `${mainAccount}:role/pulsebay-cc-files-drill-app`, nobody: `${mainAccount}:role/pulsebay-cc-files-drill-nobody`, thief: `${mainAccount}:role/pulsebay-cc-files-drill-thief`, restore: `${backupAccount}:role/pulsebay-cc-files-drill-restore` };
  const signedIn = new Map();
  let n = 0;

  const aws = (args, env = {}) => new Promise((done, failed) => {
    execFile("aws", [...args, "--region", REGION, "--output", "json"], { env: { PATH: process.env.PATH, HOME: dir, AWS_EC2_METADATA_DISABLED: "true", AWS_PAGER: "", AWS_MAX_ATTEMPTS: "5", ...env }, maxBuffer: 256 * 1024 * 1024 }, (e, out, err) => {
      if (!e) done(out.trim() ? JSON.parse(out) : {});
      else failed(new Refused(String(err).match(/An error occurred \(([\w.]+)\)/)?.[1] ?? "the call didn't run"));
    });
  });
  async function as(role) {
    const now = signedIn.get(role);
    if (now && (await now).until > Date.now() + 600_000) return now;
    const next = (async () => {
      const file = join(dir, `identity-${++n}`);
      await writeFile(file, await identity(), { mode: 0o600 });
      const { Credentials: c } = await aws(["sts", "assume-role-with-web-identity", "--role-arn", `arn:aws:iam::${roles[role]}`, "--role-session-name", "file-restore-test", "--web-identity-token", `file://${file}`]);
      await rm(file);
      return { id: c.AccessKeyId, secret: c.SecretAccessKey, token: c.SessionToken, until: Date.parse(c.Expiration) };
    })();
    signedIn.set(role, next);
    return next;
  }

  /** One call. `p`: the command's own options; a Buffer goes through a file */
  async function call(role, service, op, p = {}) {
    const who = await as(role);
    const args = [service, op], files = [];
    const file = () => { const f = join(dir, `f${++n}`); files.push(f); return f; };
    for (const [k, v] of Object.entries(p)) {
      if (Buffer.isBuffer(v)) { const f = file(); await writeFile(f, v); args.push(`--${k}`, k === "body" ? f : `fileb://${f}`); }
      else if (v === true) args.push(`--${k}`);
      else args.push(`--${k}`, typeof v === "string" ? v : JSON.stringify(v));
    }
    const to = op === "get-object" ? file() : null;
    if (to) args.push(to);
    try {
      const said = await aws(args, { AWS_ACCESS_KEY_ID: who.id, AWS_SECRET_ACCESS_KEY: who.secret, AWS_SESSION_TOKEN: who.token });
      return to ? { ...said, Body: await readFile(to) } : said;
    } finally {
      await Promise.all(files.map((f) => rm(f, { force: true })));
    }
  }
  /** Opens a file with a link made by the app's own code, `ageS` seconds ago. role null: no sign-in at all */
  async function open(role, name, version, type, ageS = 0) {
    const url = new URL(`https://${MAIN}.s3.${REGION}.amazonaws.com/${name}`);
    url.searchParams.set("versionId", version);
    let address = url.href;
    if (role) {
      const who = await as(role);
      url.searchParams.set("response-content-type", type);
      url.searchParams.set("X-Amz-Security-Token", who.token);
      address = await signedLink({ accessKeyId: who.id, secretAccessKey: who.secret, region: REGION }, url, 60, Date.now() - ageS * 1000);
    }
    const res = await fetch(address, { signal: AbortSignal.timeout(60_000) });
    const body = Buffer.from(await res.arrayBuffer());
    return res.ok ? { status: res.status, sha256: createHash("sha256").update(body).digest("hex") } : { status: res.status };
  }
  return { call, open, now: Date.now, wait: (ms) => new Promise((r) => setTimeout(r, ms)), close: () => rm(dir, { recursive: true, force: true }) };
}
