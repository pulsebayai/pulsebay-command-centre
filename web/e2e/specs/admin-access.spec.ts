// 08 AC-3 against the running function: Supabase's own sign-in check is off for `admin`, so each
// refusal below is the function's and the database's. Node fetch, the publishable key and saved
// sign-ins only; never the service key, and nothing is written. Tester-owned.
import { expect, test } from "@playwright/test";
import { anonKey, supabaseUrl } from "../helpers/env";
import { savedAccessToken } from "../helpers/rest";

const NOBODY = "00000000-0000-4000-8000-000000000001";
const BODIES = [
  { action: "create_account", invite_id: NOBODY },
  { action: "reset_authenticator", user_id: NOBODY, reason: "E2E refusal check" },
];

async function admin(body: unknown, bearer?: string) {
  const res = await fetch(`${supabaseUrl()}/functions/v1/admin`, {
    method: "POST",
    headers: { apikey: anonKey(), "Content-Type": "application/json", ...(bearer === undefined ? {} : { Authorization: `Bearer ${bearer}` }) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as unknown };
}

/** The same person and claims, with the signature's first characters changed. */
function forged(token: string): string {
  const [head, claims, signature] = token.split(".");
  return [head, claims, (signature.startsWith("AAAA") ? "BBBB" : "AAAA") + signature.slice(4)].join(".");
}

const EXPIRED = { status: 401, body: { error: "Your session expired. Please sign in again." } };

for (const body of BODIES) {
  test(`admin ${body.action}: no sign-in, a key, nonsense and a forged super admin token are refused with 401`, async () => {
    expect(await admin(body)).toEqual({ status: 401, body: { error: "Sign in first." } });
    expect(await admin(body, anonKey())).toEqual(EXPIRED);
    expect(await admin(body, "x")).toEqual(EXPIRED);
    expect(await admin(body, forged(savedAccessToken("super")))).toEqual(EXPIRED);
  });

  test(`admin ${body.action}: signed-in staff and landlords are refused with 403`, async () => {
    for (const role of ["staff", "landlord"] as const) {
      expect(await admin(body, savedAccessToken(role)), role).toEqual({ status: 403, body: { error: "Only a super admin can do this." } });
    }
  });
}
