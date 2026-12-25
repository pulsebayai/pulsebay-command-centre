// What the mailer does with one call (06b): take one waiting email at a time from the database,
// send it through Amazon SES once, and record what happened. The database, Amazon and the clock
// are passed in, so the tests run it in Node and never send anything.
//
// An email whose fate isn't known is recorded as "unsure" and never sent again (spec T2): SES
// can't recognise a repeat. The log holds record ids and result codes only.
import { type Payload, render } from "./render.ts";

const SES_URL = "https://email.ap-south-1.amazonaws.com/v2/email/outbound-emails";
const FROM = "Pulsebay <hi@mail.pulsebay.in>";
const REPLY_TO = "hello@pulsebay.in";
const SIMULATOR = "success@simulator.amazonses.com";
const MOST = 20;
/** No new email is started after this; Supabase stops a call at 150 seconds */
const TAKE_FOR_MS = 90_000;
const SES_TIMEOUT_MS = 10_000;

export type Deps = {
  /** Calls a database function; only claim_emails and finish_email are used */
  db: (fn: "claim_emails" | "finish_email", args: Record<string, unknown>) => Promise<Response>;
  /** A signed request to Amazon, or null when the SES key isn't set */
  ses: ((url: string, init: RequestInit) => Promise<Response>) | null;
  now: () => number;
  wait: (ms: number) => Promise<void>;
  log: (line: string) => void;
};
type Email = { id: string; kind: string; to_email: string; payload: Payload & { probe?: boolean }; app_url: string };
/** Where answers and bounces go. Without a bounce address, Amazon uses the sender's */
type Back = { replyTo: string[]; bounceTo?: string };
type Result = { result: "sent" | "retry" | "failed" | "unsure"; code: string | null; sesId?: string | null };

/** The key for this project's own database: the new kind goes on `apikey` alone, the old one also as a bearer token */
export function dbKey(env: Record<string, string | undefined>): Record<string, string> | null {
  try {
    const key = JSON.parse(env.SUPABASE_SECRET_KEYS || "{}").default;
    if (typeof key === "string" && key) return { apikey: key };
  } catch {
    // Not set, or not readable: use the old key.
  }
  const old = env.SUPABASE_SERVICE_ROLE_KEY;
  return old ? { apikey: old, Authorization: `Bearer ${old}` } : null;
}

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Busy, paused, or something in the set-up to put right: worth another try later */
const LATER = new Set(["SendingPausedException", "AccountSuspendedException", "MailFromDomainNotVerifiedException", "LimitExceededException"]);

/** Amazon's name for the error, never its message, which can quote an address */
async function errorCode(res: Response): Promise<string> {
  let name = res.headers.get("x-amzn-errortype") ?? "";
  const body = await res.text().catch(() => "");
  if (!name) {
    try { name = String(JSON.parse(body).__type ?? ""); } catch { /* not JSON */ }
  }
  name = name.split(":")[0].split("#").pop() ?? "";
  return /^[A-Za-z0-9_]{1,60}$/.test(name) ? name : `http_${res.status}`;
}

async function ask(ses: NonNullable<Deps["ses"]>, from: string, to: string, mail: { subject: string; html: string; text: string },
  back: Back = { replyTo: [REPLY_TO] }): Promise<Result & { status: number }> {
  let res: Response;
  try {
    res = await ses(SES_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(SES_TIMEOUT_MS),
      body: JSON.stringify({
        FromEmailAddress: from,
        Destination: { ToAddresses: [to] },
        ReplyToAddresses: back.replyTo,
        FeedbackForwardingEmailAddress: back.bounceTo,
        Content: { Simple: {
          Subject: { Data: mail.subject, Charset: "UTF-8" },
          Body: { Html: { Data: mail.html, Charset: "UTF-8" }, Text: { Data: mail.text, Charset: "UTF-8" } },
        } },
      }),
    });
  } catch {
    return { result: "unsure", code: "no_answer", status: 0 };
  }
  const { status } = res;
  if (res.ok) {
    const sesId = await res.json().then((b) => (typeof b?.MessageId === "string" ? b.MessageId : null), () => null);
    return { result: "sent", code: null, sesId, status };
  }
  const code = await errorCode(res);
  if (status === 429 || status === 503 || status === 403 || LATER.has(code)) return { result: "retry", code, status };
  return { result: status >= 400 && status < 500 ? "failed" : "unsure", code, status };
}

/**
 * Two sends the key's AWS policy must refuse (AC-23): null when it refused both. An accepted send means the policy is
 * open. Any other answer, such as a wrong key, proves nothing about it, so the reason names that answer.
 */
async function lockProblem(ses: NonNullable<Deps["ses"]>): Promise<string | null> {
  const check = { subject: "Policy check", html: "<p>Policy check</p>", text: "Policy check" };
  for (const [from, to] of [["Pulsebay <policy-check@mail.pulsebay.in>", SIMULATOR], [FROM, "nobody@example.com"]]) {
    const r = await ask(ses, from, to, check);
    if (r.result === "sent") return "policy_open";
    if (r.status !== 403 || !r.code?.startsWith("AccessDenied")) return `unproven_${r.code}`.slice(0, 60);
  }
  return null;
}

const isAddress = (a: unknown) => typeof a === "string" && /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$/.test(a);

/** A client's answer goes to the person who sent the proposal too, so a proposal brings its own addresses */
function backOf(p: Payload): Back {
  if (p.kind !== "proposal") return { replyTo: [REPLY_TO] };
  if (!Array.isArray(p.reply_to) || !p.reply_to.length || ![...p.reply_to, p.bounce_to].every(isAddress)) throw new Error("no address for replies or bounces");
  return { replyTo: p.reply_to, bounceTo: p.bounce_to };
}

async function send(e: Email, ses: Deps["ses"]): Promise<Result> {
  let mail, back;
  try {
    mail = render(e.payload, e.app_url);
    back = backOf(e.payload);
  } catch {
    return { result: "failed", code: "bad_content" };
  }
  if (!ses) return { result: "retry", code: "no_ses_key" };
  // Only the hosted check's own email, which goes to Amazon's test mailbox, ever runs the two extra sends
  if (e.kind === "test" && e.payload.probe && e.to_email === SIMULATOR) {
    const problem = await lockProblem(ses);
    if (problem) return { result: "failed", code: problem };
  }
  return ask(ses, FROM, e.to_email, mail, back);
}

export async function handle(req: Request, { db, ses, now, wait, log }: Deps): Promise<Response> {
  if (req.method !== "POST") return reply(405, { error: "Use POST." });
  const p_secret = req.headers.get("x-mailer-secret");
  if (!p_secret) return reply(401, { error: "Not allowed." });

  /** The result is what stops a repeat, so it is worth a few tries */
  const record = async (e: Email, r: Result): Promise<boolean> => {
    for (let i = 0; i < 4; i++) {
      if (i) await wait(500 * i);
      try {
        const res = await db("finish_email", { p_secret, p_id: e.id, p_result: r.result, p_code: r.code, p_ses_id: r.sesId ?? null });
        if (res.ok) return true;
      } catch {
        // Try again.
      }
    }
    return false;
  };

  const started = now();
  let done = 0;
  while (done < MOST && now() - started < TAKE_FOR_MS) {
    let batch: Email[];
    try {
      const res = await db("claim_emails", { p_secret, p_limit: 1 });
      if (!res.ok) {
        const refused = await res.json().then((b) => b?.code === "28000", () => false);
        return refused ? reply(401, { error: "Not allowed." }) : reply(500, { error: "The queue couldn't be read.", done });
      }
      batch = await res.json();
    } catch {
      return reply(500, { error: "The queue couldn't be read.", done });
    }
    if (!batch.length) break;
    for (const e of batch) {
      const r = await send(e, ses);
      log([e.id, r.result, r.code].filter(Boolean).join(" "));
      // Left as "sending", it becomes "not confirmed" after 10 minutes and isn't sent again
      if (!(await record(e, r))) return reply(500, { error: "A result couldn't be recorded.", done });
      done++;
    }
  }
  return reply(200, { done });
}
