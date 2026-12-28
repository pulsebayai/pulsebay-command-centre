// What the admin function does with one call. Its two clients are passed in, so the tests run it in
// Node: `asCaller` carries the caller's own session, `service` the secret key.
//
// Supabase's own sign-in check is off for this function (config.toml), so anyone can reach this
// code. `service()` is called only after the database has accepted the caller.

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
/** What the database answered the caller; its status is PostgREST's */
type Checked = Awaited<ReturnType<Caller["rpc"]>>;
export type Deps = { asCaller: (authorization: string) => Caller; service: () => Service };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

/** This project's keys: the new kind when Supabase provides it, else the old one */
export function apiKeys(env: Record<string, string | undefined>): { publishable?: string; secret?: string } {
  const newKey = (list: string | undefined) => {
    try {
      const key = JSON.parse(list || "{}")?.default;
      return typeof key === "string" && key ? key : undefined;
    } catch {
      return undefined; // Not readable: use the old key.
    }
  };
  return {
    publishable: newKey(env.SUPABASE_PUBLISHABLE_KEYS) ?? env.SUPABASE_ANON_KEY,
    secret: newKey(env.SUPABASE_SECRET_KEYS) ?? env.SUPABASE_SERVICE_ROLE_KEY,
  };
}

/** The refusal to send, or null when the database accepted the caller and gave the person's email */
function refusal({ data, error, status }: Checked): Response | null {
  // 401: the sign-in is missing, expired or not genuine. Its text is technical, so it isn't passed on.
  if (error && status === 401) return reply(401, { error: "Your session expired. Please sign in again." });
  if (error) return reply(403, { error: error.message });
  if (typeof data !== "string" || !data) throw new Error("the database accepted the call but gave no email");
  return null;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return reply(401, { error: "Sign in first." });

  let body: Record<string, string>;
  try { body = (await req.json()) ?? {}; } catch { return reply(400, { error: "Bad request." }); }

  try {
    if (body.action === "create_account") {
      const checked = await deps.asCaller(auth).rpc("check_invite_for_account", { p_invite: body.invite_id });
      const refused = refusal(checked);
      if (refused) return refused;
      const email = checked.data as string;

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
      const checked = await deps.asCaller(auth).rpc("check_authenticator_reset", { p_user: body.user_id, p_reason: body.reason ?? "" });
      const refused = refusal(checked);
      if (refused) return refused;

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
      return reply(200, { ok: true, email: checked.data, removed: factors.length });
    }

    return reply(400, { error: "Unknown action." });
  } catch (e) {
    console.error(e);
    return reply(500, { error: "Something went wrong. Please try again." });
  }
}
