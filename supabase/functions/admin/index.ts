// Pulsebay Command Centre — admin
// Account actions that need Supabase's service key, which never reaches the browser:
//   {"action":"create_account","invite_id":"…"}  create the login for an invite (public sign-ups are off)
//   {"action":"reset_authenticator","user_id":"…","reason":"…"} remove someone's authenticator so they set it up again
//
// Every call is first checked in the database with the caller's own session (super admin, authenticator
// code entered in the last 10 minutes), so this function adds no permissions of its own.
// What it does is in handle.ts.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from "npm:@supabase/supabase-js@2";
import { handle } from "./handle.ts";

Deno.serve((req: Request) => {
  const url = Deno.env.get("SUPABASE_URL")!;
  return handle(req, {
    // The caller's own session: the database decides whether they may do this.
    asCaller: (authorization) => createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    }),
    service: () => createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } }),
  });
});
