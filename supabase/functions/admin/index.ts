// Pulsebay Command Centre — admin
// Account actions that need Supabase's service key, which never reaches the browser:
//   {"action":"create_account","invite_id":"…"}  create the login for an invite (public sign-ups are off)
//   {"action":"reset_authenticator","user_id":"…","reason":"…"} remove someone's authenticator so they set it up again
//
// Every call is first checked in the database with the caller's own session (super admin, authenticator
// code entered in the last 10 minutes), so this function adds no permissions of its own.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return reply(401, { error: "Sign in first." });

  const url = Deno.env.get("SUPABASE_URL")!;
  // The caller's own session: the database decides whether they may do this.
  const asCaller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const service = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  let body: Record<string, string>;
  try { body = await req.json(); } catch { return reply(400, { error: "Bad request." }); }

  try {
    if (body.action === "create_account") {
      const { data: email, error } = await asCaller.rpc("check_invite_for_account", { p_invite: body.invite_id });
      if (error) return reply(403, { error: error.message });

      const created = await service.auth.admin.createUser({ email, email_confirm: true });
      if (created.error) {
        // The login already exists (for example, someone who signed in before being invited)
        if (!/already|registered|exists/i.test(created.error.message)) throw created.error;
        const applied = await service.rpc("apply_invite_for_existing", { p_email: email });
        if (applied.error) throw applied.error;
      }
      return reply(200, { ok: true, email });
    }

    if (body.action === "reset_authenticator") {
      const { data: email, error } = await asCaller.rpc("check_authenticator_reset", { p_user: body.user_id, p_reason: body.reason ?? "" });
      if (error) return reply(403, { error: error.message });
      const factors = await service.auth.admin.mfa.listFactors({ userId: body.user_id });
      if (factors.error) throw factors.error;
      for (const f of factors.data.factors) {
        const del = await service.auth.admin.mfa.deleteFactor({ id: f.id, userId: body.user_id });
        if (del.error) throw del.error;
      }
      // Their next sign-in asks them to set up the authenticator again. A session already open
      // keeps working only until it next refreshes (within the hour).
      return reply(200, { ok: true, email, removed: factors.data.factors.length });
    }

    return reply(400, { error: "Unknown action." });
  } catch (e) {
    console.error(e);
    return reply(500, { error: "Something went wrong. Please try again." });
  }
});
