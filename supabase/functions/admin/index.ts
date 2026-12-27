// Pulsebay Command Centre — admin
// Account actions that need Supabase's secret key, which never reaches the browser:
//   {"action":"create_account","invite_id":"…"}  create the login for an invite (public sign-ups are off)
//   {"action":"reset_authenticator","user_id":"…","reason":"…"} remove someone's authenticator so they set it up again
//
// Every call is first checked in the database with the caller's own session (super admin, authenticator
// code entered in the last 10 minutes), so this function adds no permissions of its own.
// What it does is in handle.ts.
// SUPABASE_URL and the keys are provided by Supabase.

import { createClient } from "npm:@supabase/supabase-js@2";
import { apiKeys, handle } from "./handle.ts";

Deno.serve((req: Request) => {
  const env = Deno.env.toObject();
  const url = env.SUPABASE_URL;
  const keys = apiKeys(env);
  return handle(req, {
    // The caller's own session: the database decides whether they may do this.
    asCaller: (authorization) => createClient(url, keys.publishable!, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    }),
    service: () => createClient(url, keys.secret!, { auth: { persistSession: false } }),
  });
});
