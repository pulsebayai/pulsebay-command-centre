// Pulsebay Command Centre — files
// Customer documents (16): the upload form, the virus scan's result, opening, accepting, rejecting, and the timed
// checks. The browser sends {"action":"start" | "status" | "open" | "accept" | "reject", …} with the person's session;
// the database's own job sends "sweep" and "nightly" with a secret that the database made and checks itself.
// What it does is in handle.ts; how it talks to Amazon S3 is in s3.ts.
//
// SUPABASE_URL and the keys are provided by Supabase. The FILES_… settings are set by the owner under
// Edge Functions → Secrets. Without them the function changes nothing.
import { handle } from "./handle.ts";
import { apiKeys, filesConfig, s3Client } from "./s3.ts";

Deno.serve((req: Request) => {
  const env = Deno.env.toObject();
  const keys = apiKeys(env), config = filesConfig(env);
  const rpc = (fn: string, args: Record<string, unknown>, headers: Record<string, string>) => fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10_000),
  });
  return handle(req, {
    asCaller: (authorization, fn, args) => rpc(fn, args, { apikey: keys.publishable ?? "", Authorization: authorization }),
    service: (fn, args) => {
      if (!keys.secret) throw new Error("no database key");
      return rpc(fn, args, { apikey: keys.secret });
    },
    s3: config && s3Client(config, fetch, Date.now),
    now: Date.now,
    log: console.log,
  });
});
