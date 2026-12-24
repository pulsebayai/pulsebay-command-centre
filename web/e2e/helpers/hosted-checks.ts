// Hosted-only check helpers: spec 00b FR-5 (incl. "Settled at 7b"), FR-8 row names, Test
// strategy "AC-5 in detail". Pure: no network, no clock, no fs. The interface is fixed by
// guards/hosted-checks.spec.ts; hosted/hosted.spec.ts calls it. Tester-owned.
//
// Every check returns { pass, message }: on pass the message is the row's detail annotation,
// on failure the reason. The status is always checked before the body, so a refusal can
// never pass as a good body or as "0 rows". A value in a message renders as `missing` when
// absent, else JSON.stringify(value).

export type Recorded = { status: number; body: unknown };
export type CheckResult = { pass: boolean; message: string };
export type RlsInput = { anon: Recorded; landlord: Partial<Record<string, Recorded>>; staff: Recorded };

/**
 * 00c FR-3.7: the SMTP row sends a real sign-in email, so it runs only against dev or staging
 * (each has its own regression account); anything else throws exactly this message.
 */
export function assertSmtpTarget(target: string | undefined): void {
  if (target !== "dev" && target !== "staging") throw new Error("SMTP check runs only against dev or staging");
}

/** The six FR-8 hosted row names, in FR-8 order (hosted/hosted.spec.ts titles). */
export const HOSTED_ROW_TITLES = [
  "Hosted: public sign-up off",
  "Hosted: email code on",
  "Hosted: authenticator (TOTP) on",
  "Hosted: admin function deployed",
  "Hosted: RLS with real tokens",
  "Hosted: SMTP sign-in email accepted",
] as const;

/** The seven tables the landlord token must read as 0 rows, in FR-5 order. */
export const RLS_LANDLORD_TABLES = [
  "leads",
  "lead_overview",
  "lead_activities",
  "short_term_enquiries",
  "settings",
  "staff_invites",
  "audit_events",
] as const;

const ok = (message: string): CheckResult => ({ pass: true, message });
const bad = (message: string): CheckResult => ({ pass: false, message });

function render(value: unknown): string {
  return value === undefined ? "missing" : JSON.stringify(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** The settings response's status and shape; null when it is a 200 JSON object. */
function settingsProblem(settings: Recorded): string | null {
  if (settings.status !== 200) return `GET /auth/v1/settings answered ${settings.status}, expected 200`;
  if (!isObject(settings.body)) return "GET /auth/v1/settings answered 200 but the body is not a JSON object";
  return null;
}

/** Hosted: public sign-up off. GET /auth/v1/settings: 200, a JSON object, disable_signup === true. */
export function checkSignupOff(settings: Recorded): CheckResult {
  const problem = settingsProblem(settings);
  if (problem) return bad(problem);
  const value = (settings.body as Record<string, unknown>).disable_signup;
  if (value !== true) return bad(`public sign-up is not off: disable_signup is ${render(value)}`);
  return ok("disable_signup is true");
}

/** Hosted: email code on. Same response: 200, a JSON object, external.email === true. */
export function checkEmailCodeOn(settings: Recorded): CheckResult {
  const problem = settingsProblem(settings);
  if (problem) return bad(problem);
  const external = (settings.body as Record<string, unknown>).external;
  const value = isObject(external) ? external.email : undefined;
  if (value !== true) return bad(`email code sign-in is not on: external.email is ${render(value)}`);
  return ok("external.email is true");
}

/** The JWT payload as an object, or null when the token is not header.payload.signature with a JSON-object payload. */
function jwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] === "" || parts[1] === "") return null;
  if (!/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;
  try {
    const payload: unknown = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return isObject(payload) ? payload : null;
  } catch {
    return null;
  }
}

/** Hosted: authenticator (TOTP) on. The saved staff token: aal === "aal2" first, then an amr entry with method "totp". */
export function checkTotpToken(accessToken: string): CheckResult {
  const claims = jwtPayload(accessToken);
  if (!claims) return bad("the saved token is not a JWT");
  if (claims.aal !== "aal2") return bad(`the saved token is not two-step: aal is ${render(claims.aal)}, expected "aal2"`);
  const methods = Array.isArray(claims.amr) ? claims.amr.map((e: unknown) => (isObject(e) ? e.method : e)) : [];
  if (!methods.includes("totp")) return bad(`the saved token has no totp sign-in: amr methods are ${JSON.stringify(methods)}`);
  return ok(`aal is "aal2" and amr methods are ${JSON.stringify(methods)}`);
}

/** Hosted: admin function deployed. OPTIONS /functions/v1/<name> 200 first, then POST with only the anon key 401. */
export function checkAdminDeployed(input: { name: string; options: Recorded; post: Recorded }): CheckResult {
  const fn = `/functions/v1/${input.name}`;
  if (input.options.status !== 200) return bad(`OPTIONS ${fn} answered ${input.options.status}, expected 200`);
  if (input.post.status !== 401) return bad(`POST ${fn} with only the anon key answered ${input.post.status}, expected 401`);
  return ok(`OPTIONS ${fn} answered 200; POST with only the anon key answered 401`);
}

/**
 * Hosted: RLS with real tokens. Anon: GET leads 401 or 403 with code "42501" (strict, spec
 * FR-5 "Settled at 7b"); landlord: each RLS_LANDLORD_TABLES entry 200 then []; staff: GET
 * leads 200 then at least 1 row. Every problem is reported, anon, landlord tables in
 * RLS_LANDLORD_TABLES order, staff, joined with "; ".
 */
export function checkRls(input: RlsInput): CheckResult {
  const problems: string[] = [];
  const passed: string[] = [];

  const anon = input.anon;
  if (anon.status === 401 || anon.status === 403) {
    const code = isObject(anon.body) ? anon.body.code : undefined;
    if (code === "42501") passed.push(`anon refused with ${anon.status} (code "42501")`);
    else problems.push(`anon key alone: GET leads answered ${anon.status} with code ${render(code)}, expected code "42501"`);
  } else {
    const rows = Array.isArray(anon.body) ? ` (${count(anon.body.length, "row")})` : "";
    problems.push(`anon key alone: GET leads answered ${anon.status}${rows}, expected 401 or 403`);
  }

  let landlordOk = true;
  for (const table of RLS_LANDLORD_TABLES) {
    const r = input.landlord[table];
    let problem: string | null = null;
    if (r === undefined) problem = `landlord: no response for ${table}`;
    else if (r.status !== 200) problem = `landlord: GET ${table} answered ${r.status}, expected 200`;
    else if (!Array.isArray(r.body)) problem = `landlord: GET ${table} answered 200 but the body is not a JSON array`;
    else if (r.body.length > 0) problem = `landlord: ${table} returned ${count(r.body.length, "row")}, expected 0`;
    if (problem) {
      landlordOk = false;
      problems.push(problem);
    }
  }
  if (landlordOk) passed.push(`landlord read 0 rows from ${RLS_LANDLORD_TABLES.length} tables`);

  const staff = input.staff;
  if (staff.status !== 200) problems.push(`staff: GET leads answered ${staff.status}, expected 200`);
  else if (!Array.isArray(staff.body)) problems.push("staff: GET leads answered 200 but the body is not a JSON array");
  else if (staff.body.length === 0) problems.push("staff: leads returned 0 rows, expected at least 1 (positive control)");
  else passed.push(`staff read ${count(staff.body.length, "lead")}`);

  return problems.length > 0 ? bad(problems.join("; ")) : ok(passed.join("; "));
}

/** Hosted: SMTP sign-in email accepted. POST /auth/v1/otp: 200 (body not read on 200); else GoTrue's msg (else message) appended. */
export function checkOtpAccepted(otp: Recorded): CheckResult {
  if (otp.status === 200) return ok("POST /auth/v1/otp answered 200");
  let reason = "";
  if (isObject(otp.body)) {
    const text = typeof otp.body.msg === "string" ? otp.body.msg : typeof otp.body.message === "string" ? otp.body.message : "";
    if (text) reason = `: ${text}`;
  }
  return bad(`POST /auth/v1/otp answered ${otp.status}, expected 200${reason}`);
}
