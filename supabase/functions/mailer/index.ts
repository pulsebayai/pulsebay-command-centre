// Pulsebay Command Centre — mailer
// Sends the emails waiting in email_outbox (06b). Only the database's own job starts it, with a
// secret that the database made and checks itself, so this function decides nothing about who
// gets an email. Browsers never call it. What it does is in send.ts; the wording is in render.ts.
//
// SUPABASE_URL and the database key are provided by Supabase. SES_ACCESS_KEY_ID and
// SES_SECRET_ACCESS_KEY are set by the owner under Edge Functions → Secrets.
import { AwsClient } from "npm:aws4fetch@1.0.20";
import { dbKey, handle } from "./send.ts";

Deno.serve((req: Request) => {
  const env = Deno.env.toObject();
  const key = dbKey(env);
  const accessKeyId = env.SES_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.SES_SECRET_ACCESS_KEY?.trim();
  // Its own retries are off: a repeat could send an email twice
  const aws = accessKeyId && secretAccessKey
    ? new AwsClient({ accessKeyId, secretAccessKey, service: "ses", region: "ap-south-1", retries: 0 })
    : null;
  return handle(req, {
    db: (fn, args) => {
      if (!key) throw new Error("no database key");
      return fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { ...key, "Content-Type": "application/json" },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(10_000),
      });
    },
    ses: aws && ((url, init) => aws.fetch(url, init)),
    now: Date.now,
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
    log: console.log,
  });
});
