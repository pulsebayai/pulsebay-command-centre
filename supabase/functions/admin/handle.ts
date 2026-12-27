// What the admin function does with one call. Its two clients are passed in, so the tests run it in
// Node: `asCaller` carries the caller's own session, `service` the secret key.

type Failure = { message: string } | null;
export type Caller = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Failure; status: number }> };
export type Service = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: Failure }>;
  auth: { admin: {
    createUser: (user: { email: string; email_confirm: boolean }) => Promise<{ error: Failure }>;
    mfa: {
      listFactors: (of: { userId: string }) => Promise<{ data: { factors: { id: string }[] } | null; error: Failure }>;
      deleteFactor: (factor: { id: string; userId: string }) => Promise<{ error: Failure }>;
    };
  } };
};
export type Deps = { asCaller: (authorization: string) => Caller; service: () => Service };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return reply(401, { error: "Sign in first." });

  let body: Record<string, string>;
  try { body = await req.json(); } catch { return reply(400, { error: "Bad request." }); }

  try {
    if (body.action === "create_account") {
      const { data, error } = await deps.asCaller(auth).rpc("check_invite_for_account", { p_invite: body.invite_id });
      if (error) return reply(403, { error: error.message });
      const email = data as string;

      const service = deps.service();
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
      const { data: email, error } = await deps.asCaller(auth).rpc("check_authenticator_reset", { p_user: body.user_id, p_reason: body.reason ?? "" });
      if (error) return reply(403, { error: error.message });

      const { mfa } = deps.service().auth.admin;
      const listed = await mfa.listFactors({ userId: body.user_id });
      if (listed.error) throw listed.error;
      const factors = listed.data?.factors ?? [];
      for (const f of factors) {
        const del = await mfa.deleteFactor({ id: f.id, userId: body.user_id });
        if (del.error) throw del.error;
      }
      // Their next sign-in asks them to set up the authenticator again. A session already open
      // keeps working only until it next refreshes (within the hour).
      return reply(200, { ok: true, email, removed: factors.length });
    }

    return reply(400, { error: "Unknown action." });
  } catch (e) {
    console.error(e);
    return reply(500, { error: "Something went wrong. Please try again." });
  }
}
