// The csp project's read rule (spec 00c FR-6.7, Test strategy "Read rule as built"). Pure, no
// imports, so the guards project proves it on every PR (guards/csp-read-rule.spec.ts) and
// csp/csp.spec.ts applies it on staging. Tester-owned.
//
// For a request on the Supabase origin:
//   - anything under /functions/v1 is flagged, whatever the method;
//   - GET and HEAD (HEAD: the approvals badge count) are reads;
//   - any other method is flagged, except exactly
//       POST /rest/v1/rpc/whoami                          (a `stable` read on every page; supabase-js
//                                                           sends RPCs as POST)
//       POST /rest/v1/rpc/first_contact_by_location       (06a: a `stable` read on a super admin's
//                                                           Home; Postgres refuses a write in it)
//       POST /rest/v1/rpc/email_health                    (06b C8: a `stable` read for super admins, on Home and
//                                                           Settings → Emails; Postgres refuses a write in it)
//       POST /rest/v1/rpc/files_available                 (16: a `stable` read on a customer's page; Postgres refuses
//                                                           a write in it)
//       POST /auth/v1/token?grant_type=refresh_token      (supabase-js refreshing the saved session)
//   - `rest` is true for every request under /rest/v1 (the "at least one per test" rule).
// Requests on any other origin are ignored.

export type ReadRuleVerdict = { onOrigin: boolean; rest: boolean; flagged: boolean; line: string };

const READ_METHODS = new Set(["GET", "HEAD"]);

/** `METHOD /path?query` pairs allowed although not GET or HEAD. Matched on path and query exactly. */
const ALLOWED_NON_READS = new Set([
  "POST /rest/v1/rpc/whoami",
  "POST /rest/v1/rpc/first_contact_by_location",
  "POST /rest/v1/rpc/email_health",
  "POST /rest/v1/rpc/files_available",
  "POST /auth/v1/token?grant_type=refresh_token",
]);

export function classifySupabaseRequest(method: string, url: string, supabaseOrigin: string): ReadRuleVerdict {
  let u: URL;
  try { u = new URL(url); } catch { return { onOrigin: false, rest: false, flagged: false, line: `${method} ${url}` }; }
  const line = `${method} ${u.pathname}${u.search}`;
  if (u.origin !== supabaseOrigin) return { onOrigin: false, rest: false, flagged: false, line };
  const rest = u.pathname.startsWith("/rest/v1/");
  if (u.pathname === "/functions/v1" || u.pathname.startsWith("/functions/v1/")) return { onOrigin: true, rest, flagged: true, line };
  const flagged = !READ_METHODS.has(method) && !ALLOWED_NON_READS.has(line);
  return { onOrigin: true, rest, flagged, line };
}
