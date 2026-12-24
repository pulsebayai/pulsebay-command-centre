// Hosted-only checks: spec 00b FR-5 (incl. "Settled at 7b"), FR-8 (the six "Hosted: …" row
// names), Test strategy "AC-5 in detail". Project `hosted` (E2E_TARGET=dev only; depends on
// `auth`, so a failed sign-in set-up skips every row here and FR-8 counts each as failed).
// Node `fetch` only: no browser, never Playwright's `request` fixture, never the service key.
// Tester-owned.
//
// Each test's title is its FR-8 row name (HOSTED_ROW_TITLES). helpers/hosted-checks.ts judges
// the responses; each test pushes one `detail` annotation with the helper's whole message, on
// pass and on fail, then throws on fail (as hosted/parity.spec.ts). A network error before
// the helper runs is left to throw, and FR-8 falls back to its first line.
//
// Tokens come from the saved sign-ins (helpers/auth-files.ts readAuthFile, via
// helpers/rest.ts savedAccessToken) and are never logged or put in a message.
import { test } from "@playwright/test";
import { anonKey, supabaseUrl } from "../helpers/env";
import {
  assertSmtpTarget,
  checkAdminDeployed,
  checkEmailCodeOn,
  checkOtpAccepted,
  checkRls,
  checkSignupOff,
  checkTotpToken,
  HOSTED_ROW_TITLES,
  RLS_LANDLORD_TABLES,
  type CheckResult,
  type Recorded,
} from "../helpers/hosted-checks";
import { savedAccessToken } from "../helpers/rest";

/** The edge function the admin row calls. */
const ADMIN_FUNCTION = "admin";
/** The Pulsebay-owned alias the SMTP row sends one sign-in code to (FR-5; dev only, never a fixture). */
const OTP_EMAIL = "regression@pulsebay.in";

const [SIGNUP_OFF, EMAIL_CODE_ON, TOTP_ON, ADMIN_DEPLOYED, RLS_REAL_TOKENS, SMTP_ACCEPTED] = HOSTED_ROW_TITLES;

/**
 * One call to the hosted project with the anon key as `apikey`, plus a user token only when
 * given. Never sends the anon key as a bearer. The body is parsed as JSON when possible,
 * else kept as text.
 */
async function call(
  method: "GET" | "POST" | "OPTIONS",
  path: string,
  opts: { token?: string; json?: unknown } = {},
): Promise<Recorded> {
  const headers: Record<string, string> = { apikey: anonKey() };
  if (opts.token !== undefined) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.json !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${supabaseUrl()}${path}`, {
    method,
    headers,
    body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* keep the text */
  }
  return { status: res.status, body };
}

/** FR-5 "Settled at 7b": one `detail` annotation with the whole message, pass or fail; then fail the test. */
function report(result: CheckResult): void {
  test.info().annotations.push({ type: "detail", description: result.message });
  if (!result.pass) throw new Error(result.message);
}

test(SIGNUP_OFF, async () => {
  report(checkSignupOff(await call("GET", "/auth/v1/settings")));
});

test(EMAIL_CODE_ON, async () => {
  report(checkEmailCodeOn(await call("GET", "/auth/v1/settings")));
});

test(TOTP_ON, async () => {
  report(checkTotpToken(savedAccessToken("staff")));
});

test(ADMIN_DEPLOYED, async () => {
  const fn = `/functions/v1/${ADMIN_FUNCTION}`;
  const options = await call("OPTIONS", fn);
  // apikey only, no Authorization: a legacy anon key is itself a valid JWT, so sending it as
  // a bearer would pass verify_jwt and test the function's own check instead.
  const post = await call("POST", fn, { json: {} });
  report(checkAdminDeployed({ name: ADMIN_FUNCTION, options, post }));
});

test(RLS_REAL_TOKENS, async () => {
  // Anon: apikey only, no user token.
  const anon = await call("GET", "/rest/v1/leads?select=id&limit=1");
  const landlordToken = savedAccessToken("landlord");
  const landlord: Partial<Record<string, Recorded>> = {};
  for (const table of RLS_LANDLORD_TABLES) {
    landlord[table] = await call("GET", `/rest/v1/${table}?select=*&limit=1`, { token: landlordToken });
  }
  const staff = await call("GET", "/rest/v1/leads?select=id&limit=5", { token: savedAccessToken("staff") });
  report(checkRls({ anon, landlord, staff }));
});

test(SMTP_ACCEPTED, async () => {
  assertSmtpTarget(process.env.E2E_TARGET);
  // Belt and braces (00c FR-3.7): the hosted project exists only on dev and staging, and only
  // they have OTP_EMAIL's account.
  report(checkOtpAccepted(await call("POST", "/auth/v1/otp", { json: { email: OTP_EMAIL, create_user: false } })));
});
