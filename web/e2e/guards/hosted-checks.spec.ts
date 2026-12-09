// Hosted-only check helpers: spec 00b FR-5, Test strategy "AC-5 in detail". Project `guards`:
// Node only, no browser, no network. Tester-owned.
//
// Recorded responses in fixtures/hosted/*.json are synthetic and hand-written: no real key,
// token, project ref or URL, and only @example.test addresses. Response files are
// { status, body } (the shape of helpers/rest.ts RestResult); claims-*.json are made-up JWT
// payloads, wrapped here in an unsigned token (alg "none", empty signature).
//
// Interface fixed here for helpers/hosted-checks.ts (written in S7c; hosted/hosted.spec.ts
// calls it). Every check is pure (no network, no clock, no fs) and returns
// { pass, message }: on pass the message is the row's detail annotation, on failure the
// reason. The status is always checked before the body, so a refusal can never pass as a
// good body or as "0 rows".
//   HOSTED_ROW_TITLES: the six FR-8 "Hosted: …" row names, in FR-8 order.
//   RLS_LANDLORD_TABLES: the seven tables the landlord token must read as 0 rows, in FR-5 order.
//   checkSignupOff(settings)     GET /auth/v1/settings: 200, a JSON object, disable_signup === true.
//   checkEmailCodeOn(settings)   same response: 200, a JSON object, external.email === true.
//   checkTotpToken(accessToken)  the saved staff token: payload aal === "aal2" (checked first),
//                                then an amr entry with method "totp".
//   checkAdminDeployed({ name, options, post })
//                                OPTIONS /functions/v1/<name> 200 (checked first), then POST with
//                                only the anon key 401.
//   checkRls({ anon, landlord, staff })
//                                anon: GET leads is 401 or 403 with code "42501"; landlord: one
//                                response per RLS_LANDLORD_TABLES entry, each 200 then []; staff:
//                                GET leads 200 then at least 1 row. Every problem is reported, in
//                                the order anon, landlord tables in RLS_LANDLORD_TABLES order,
//                                staff, joined with "; ".
//   checkOtpAccepted(otp)        POST /auth/v1/otp: 200 (the body is not read on 200). On another
//                                status the body's `msg` (else `message`) is appended after ": ".
//   Rendering of a value in a message: a missing value is `missing`, anything else is
//   JSON.stringify(value). Counts are plain integers; "row"/"lead" are singular at exactly 1.
//
// The module is loaded with a dynamic import so that, before S7c, this file still typechecks
// and each case fails on the missing module rather than the whole file.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

type Recorded = { status: number; body: unknown };
type CheckResult = { pass: boolean; message: string };
type RlsInput = { anon: Recorded; landlord: Partial<Record<string, Recorded>>; staff: Recorded };
type HostedChecks = {
  HOSTED_ROW_TITLES: readonly string[];
  RLS_LANDLORD_TABLES: readonly string[];
  checkSignupOff: (settings: Recorded) => CheckResult;
  checkEmailCodeOn: (settings: Recorded) => CheckResult;
  checkTotpToken: (accessToken: string) => CheckResult;
  checkAdminDeployed: (input: { name: string; options: Recorded; post: Recorded }) => CheckResult;
  checkRls: (input: RlsInput) => CheckResult;
  checkOtpAccepted: (otp: Recorded) => CheckResult;
};

const MODULE = "../helpers/hosted-checks.ts";

async function hosted(): Promise<HostedChecks> {
  return (await import(MODULE)) as HostedChecks;
}

const fixturesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "hosted");

function recorded(name: string): Recorded {
  return JSON.parse(readFileSync(path.join(fixturesDir, `${name}.json`), "utf8")) as Recorded;
}

function claims(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(fixturesDir, `${name}.json`), "utf8")) as Record<string, unknown>;
}

const b64url = (s: string) => Buffer.from(s, "utf8").toString("base64url");

/** An unsigned, made-up token: header.payload. with an empty signature. */
function unsignedToken(payload: Record<string, unknown>): string {
  return `${b64url(JSON.stringify({ alg: "none", typ: "JWT" }))}.${b64url(JSON.stringify(payload))}.`;
}

const pass = (message: string): CheckResult => ({ pass: true, message });
const fail = (message: string): CheckResult => ({ pass: false, message });

const TITLES = [
  "Hosted: public sign-up off",
  "Hosted: email code on",
  "Hosted: authenticator (TOTP) on",
  "Hosted: admin function deployed",
  "Hosted: RLS with real tokens",
  "Hosted: SMTP sign-in email accepted",
];

const LANDLORD_TABLES = [
  "leads",
  "lead_overview",
  "lead_activities",
  "short_term_enquiries",
  "settings",
  "staff_invites",
  "audit_events",
];

test.describe("hosted-checks interface", () => {
  test("HOSTED_ROW_TITLES are the six FR-8 hosted rows, in FR-8 order", async () => {
    expect([...(await hosted()).HOSTED_ROW_TITLES]).toEqual(TITLES);
  });

  test("RLS_LANDLORD_TABLES are the seven FR-5 tables, in FR-5 order", async () => {
    expect([...(await hosted()).RLS_LANDLORD_TABLES]).toEqual(LANDLORD_TABLES);
  });
});

test.describe("checkSignupOff (Hosted: public sign-up off)", () => {
  test("settings-ok: passes", async () => {
    expect((await hosted()).checkSignupOff(recorded("settings-ok"))).toEqual(pass("disable_signup is true"));
  });

  test("settings-signup-on: fails, naming the value", async () => {
    expect((await hosted()).checkSignupOff(recorded("settings-signup-on"))).toEqual(
      fail("public sign-up is not off: disable_signup is false"),
    );
  });

  test("settings-401: fails on the status", async () => {
    expect((await hosted()).checkSignupOff(recorded("settings-401"))).toEqual(
      fail("GET /auth/v1/settings answered 401, expected 200"),
    );
  });

  test("status before body: a 401 carrying a good body still fails on the status", async () => {
    const r = { status: 401, body: recorded("settings-ok").body };
    expect((await hosted()).checkSignupOff(r)).toEqual(fail("GET /auth/v1/settings answered 401, expected 200"));
  });

  test("a 200 whose body is not a JSON object fails", async () => {
    expect((await hosted()).checkSignupOff({ status: 200, body: "<html>Service unavailable</html>" })).toEqual(
      fail("GET /auth/v1/settings answered 200 but the body is not a JSON object"),
    );
  });

  test("disable_signup missing fails as missing", async () => {
    const body = { ...(recorded("settings-ok").body as Record<string, unknown>) };
    delete body.disable_signup;
    expect((await hosted()).checkSignupOff({ status: 200, body })).toEqual(
      fail("public sign-up is not off: disable_signup is missing"),
    );
  });

  test("disable_signup must be the boolean true, not the string \"true\"", async () => {
    const body = { ...(recorded("settings-ok").body as Record<string, unknown>), disable_signup: "true" };
    expect((await hosted()).checkSignupOff({ status: 200, body })).toEqual(
      fail('public sign-up is not off: disable_signup is "true"'),
    );
  });

  test("the email setting does not affect the sign-up check (settings-email-off passes it)", async () => {
    expect((await hosted()).checkSignupOff(recorded("settings-email-off"))).toEqual(pass("disable_signup is true"));
  });
});

test.describe("checkEmailCodeOn (Hosted: email code on)", () => {
  test("settings-ok: passes", async () => {
    expect((await hosted()).checkEmailCodeOn(recorded("settings-ok"))).toEqual(pass("external.email is true"));
  });

  test("settings-email-off: fails, naming the value", async () => {
    expect((await hosted()).checkEmailCodeOn(recorded("settings-email-off"))).toEqual(
      fail("email code sign-in is not on: external.email is false"),
    );
  });

  test("settings-401: fails on the status", async () => {
    expect((await hosted()).checkEmailCodeOn(recorded("settings-401"))).toEqual(
      fail("GET /auth/v1/settings answered 401, expected 200"),
    );
  });

  test("status before body: a 503 carrying a good body still fails on the status", async () => {
    const r = { status: 503, body: recorded("settings-ok").body };
    expect((await hosted()).checkEmailCodeOn(r)).toEqual(fail("GET /auth/v1/settings answered 503, expected 200"));
  });

  test("a 200 whose body is not a JSON object fails", async () => {
    expect((await hosted()).checkEmailCodeOn({ status: 200, body: null })).toEqual(
      fail("GET /auth/v1/settings answered 200 but the body is not a JSON object"),
    );
  });

  test("external missing fails as external.email missing", async () => {
    const body = { ...(recorded("settings-ok").body as Record<string, unknown>) };
    delete body.external;
    expect((await hosted()).checkEmailCodeOn({ status: 200, body })).toEqual(
      fail("email code sign-in is not on: external.email is missing"),
    );
  });

  test("the sign-up setting does not affect the email check (settings-signup-on passes it)", async () => {
    expect((await hosted()).checkEmailCodeOn(recorded("settings-signup-on"))).toEqual(pass("external.email is true"));
  });
});

test.describe("checkTotpToken (Hosted: authenticator (TOTP) on)", () => {
  test("claims-aal2-totp: passes", async () => {
    expect((await hosted()).checkTotpToken(unsignedToken(claims("claims-aal2-totp")))).toEqual(
      pass('aal is "aal2" and amr methods are ["otp","totp"]'),
    );
  });

  test("claims-aal1: fails on aal", async () => {
    expect((await hosted()).checkTotpToken(unsignedToken(claims("claims-aal1")))).toEqual(
      fail('the saved token is not two-step: aal is "aal1", expected "aal2"'),
    );
  });

  test("claims-aal2-no-totp: fails on amr, naming the methods", async () => {
    expect((await hosted()).checkTotpToken(unsignedToken(claims("claims-aal2-no-totp")))).toEqual(
      fail('the saved token has no totp sign-in: amr methods are ["otp"]'),
    );
  });

  test("aal is checked before amr: aal1 with a totp entry still fails on aal", async () => {
    const c = { ...claims("claims-aal2-totp"), aal: "aal1" };
    expect((await hosted()).checkTotpToken(unsignedToken(c))).toEqual(
      fail('the saved token is not two-step: aal is "aal1", expected "aal2"'),
    );
  });

  test("aal missing fails as missing", async () => {
    const c = { ...claims("claims-aal2-totp") };
    delete c.aal;
    expect((await hosted()).checkTotpToken(unsignedToken(c))).toEqual(
      fail('the saved token is not two-step: aal is missing, expected "aal2"'),
    );
  });

  test("amr missing fails with no methods", async () => {
    const c = { ...claims("claims-aal2-totp") };
    delete c.amr;
    expect((await hosted()).checkTotpToken(unsignedToken(c))).toEqual(
      fail("the saved token has no totp sign-in: amr methods are []"),
    );
  });

  test("a token that is not a JWT fails", async () => {
    expect((await hosted()).checkTotpToken("not-a-jwt")).toEqual(fail("the saved token is not a JWT"));
  });

  test("a token whose payload is not JSON fails as not a JWT", async () => {
    const token = `${b64url('{"alg":"none"}')}.${b64url("not json")}.`;
    expect((await hosted()).checkTotpToken(token)).toEqual(fail("the saved token is not a JWT"));
  });

  test("a base64url payload (with - and _) is decoded", async () => {
    // "?>" and "~~~" in a value give "/" "+" in base64, so "_" and "-" in base64url.
    const c = { ...claims("claims-aal2-totp"), note: "??>>~~~" };
    const token = unsignedToken(c);
    expect(token.split(".")[1], "the payload uses base64url characters").toMatch(/[-_]/);
    expect((await hosted()).checkTotpToken(token)).toEqual(pass('aal is "aal2" and amr methods are ["otp","totp"]'));
  });
});

test.describe("checkAdminDeployed (Hosted: admin function deployed)", () => {
  test("OPTIONS 200 and POST 401: passes", async () => {
    const r = (await hosted()).checkAdminDeployed({
      name: "admin",
      options: recorded("admin-options-200"),
      post: recorded("admin-post-401"),
    });
    expect(r).toEqual(pass("OPTIONS /functions/v1/admin answered 200; POST with only the anon key answered 401"));
  });

  test("OPTIONS 404 and POST 200: fails on the OPTIONS status first", async () => {
    const r = (await hosted()).checkAdminDeployed({
      name: "admin",
      options: recorded("admin-options-404"),
      post: recorded("admin-post-200"),
    });
    expect(r).toEqual(fail("OPTIONS /functions/v1/admin answered 404, expected 200"));
  });

  test("OPTIONS 404 and POST 401: fails on the OPTIONS status", async () => {
    const r = (await hosted()).checkAdminDeployed({
      name: "admin",
      options: recorded("admin-options-404"),
      post: recorded("admin-post-401"),
    });
    expect(r).toEqual(fail("OPTIONS /functions/v1/admin answered 404, expected 200"));
  });

  test("OPTIONS 200 and POST 200 (verify_jwt off): fails on the POST status", async () => {
    const r = (await hosted()).checkAdminDeployed({
      name: "admin",
      options: recorded("admin-options-200"),
      post: recorded("admin-post-200"),
    });
    expect(r).toEqual(fail("POST /functions/v1/admin with only the anon key answered 200, expected 401"));
  });

  test("the message names the function called (P1 plant name)", async () => {
    const r = (await hosted()).checkAdminDeployed({
      name: "admin-parity-proof-missing",
      options: recorded("admin-options-404"),
      post: recorded("admin-post-401"),
    });
    expect(r).toEqual(fail("OPTIONS /functions/v1/admin-parity-proof-missing answered 404, expected 200"));
  });
});

function goodLandlord(): Partial<Record<string, Recorded>> {
  return Object.fromEntries(LANDLORD_TABLES.map((t) => [t, recorded("rls-landlord-200-empty")]));
}

function goodRls(): RlsInput {
  return { anon: recorded("rls-anon-401"), landlord: goodLandlord(), staff: recorded("rls-staff-200-rows") };
}

const RLS_PASS = 'anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 3 leads';

test.describe("checkRls (Hosted: RLS with real tokens)", () => {
  test("anon 401, landlord 200 [] on all seven tables, staff 200 with 3 leads: passes", async () => {
    expect((await hosted()).checkRls(goodRls())).toEqual(pass(RLS_PASS));
  });

  test("anon 403 with code 42501 also passes", async () => {
    const input = { ...goodRls(), anon: { status: 403, body: recorded("rls-anon-401").body } };
    expect((await hosted()).checkRls(input)).toEqual(
      pass('anon refused with 403 (code "42501"); landlord read 0 rows from 7 tables; staff read 3 leads'),
    );
  });

  test("staff with exactly 1 lead passes, singular", async () => {
    const one = recorded("rls-staff-200-rows");
    const input = { ...goodRls(), staff: { status: 200, body: (one.body as unknown[]).slice(0, 1) } };
    expect((await hosted()).checkRls(input)).toEqual(
      pass('anon refused with 401 (code "42501"); landlord read 0 rows from 7 tables; staff read 1 lead'),
    );
  });

  test("anon 200 with rows: fails, naming the status and the row count", async () => {
    const input = { ...goodRls(), anon: recorded("rls-anon-200-rows") };
    expect((await hosted()).checkRls(input)).toEqual(
      fail("anon key alone: GET leads answered 200 (2 rows), expected 401 or 403"),
    );
  });

  test("anon 200 with [] also fails (the anon key must be refused, not filtered)", async () => {
    const input = { ...goodRls(), anon: { status: 200, body: [] } };
    expect((await hosted()).checkRls(input)).toEqual(
      fail("anon key alone: GET leads answered 200 (0 rows), expected 401 or 403"),
    );
  });

  test("anon 401 with another code fails on the code", async () => {
    const input = { ...goodRls(), anon: recorded("rls-landlord-401") };
    expect((await hosted()).checkRls(input)).toEqual(
      fail('anon key alone: GET leads answered 401 with code "PGRST301", expected code "42501"'),
    );
  });

  test("anon 401 with no code fails, code missing", async () => {
    const input = { ...goodRls(), anon: { status: 401, body: { message: "Invalid API key" } } };
    expect((await hosted()).checkRls(input)).toEqual(
      fail('anon key alone: GET leads answered 401 with code missing, expected code "42501"'),
    );
  });

  test("landlord leads with 1 row: fails, naming the table and the count", async () => {
    const input = goodRls();
    input.landlord.leads = recorded("rls-landlord-200-one-row");
    expect((await hosted()).checkRls(input)).toEqual(fail("landlord: leads returned 1 row, expected 0"));
  });

  test("landlord 401 fails on the status (200 is asserted before 0 rows)", async () => {
    const input = goodRls();
    input.landlord.settings = recorded("rls-landlord-401");
    expect((await hosted()).checkRls(input)).toEqual(fail("landlord: GET settings answered 401, expected 200"));
  });

  test("status before body: a landlord 401 whose body is [] still fails on the status", async () => {
    const input = goodRls();
    input.landlord.audit_events = { status: 401, body: [] };
    expect((await hosted()).checkRls(input)).toEqual(fail("landlord: GET audit_events answered 401, expected 200"));
  });

  test("a landlord 200 whose body is not a JSON array fails", async () => {
    const input = goodRls();
    input.landlord.staff_invites = { status: 200, body: { message: "unexpected" } };
    expect((await hosted()).checkRls(input)).toEqual(
      fail("landlord: GET staff_invites answered 200 but the body is not a JSON array"),
    );
  });

  test("a landlord table with no recorded response fails", async () => {
    const input = goodRls();
    delete input.landlord.lead_activities;
    expect((await hosted()).checkRls(input)).toEqual(fail("landlord: no response for lead_activities"));
  });

  test("staff 200 [] (positive control): fails", async () => {
    const input = { ...goodRls(), staff: recorded("rls-staff-200-empty") };
    expect((await hosted()).checkRls(input)).toEqual(
      fail("staff: leads returned 0 rows, expected at least 1 (positive control)"),
    );
  });

  test("staff 401 fails on the status", async () => {
    const input = { ...goodRls(), staff: { status: 401, body: [] } };
    expect((await hosted()).checkRls(input)).toEqual(fail("staff: GET leads answered 401, expected 200"));
  });

  test("a staff 200 whose body is not a JSON array fails", async () => {
    const input = { ...goodRls(), staff: { status: 200, body: "oops" } };
    expect((await hosted()).checkRls(input)).toEqual(
      fail("staff: GET leads answered 200 but the body is not a JSON array"),
    );
  });

  test("every problem is reported, in order anon, landlord tables (FR-5 order), staff", async () => {
    const input: RlsInput = {
      anon: recorded("rls-anon-200-rows"),
      landlord: goodLandlord(),
      staff: recorded("rls-staff-200-empty"),
    };
    // Set out of order: the helper reports in RLS_LANDLORD_TABLES order, not input order.
    input.landlord.audit_events = recorded("rls-landlord-401");
    input.landlord.leads = recorded("rls-landlord-200-one-row");
    expect((await hosted()).checkRls(input)).toEqual(
      fail(
        [
          "anon key alone: GET leads answered 200 (2 rows), expected 401 or 403",
          "landlord: leads returned 1 row, expected 0",
          "landlord: GET audit_events answered 401, expected 200",
          "staff: leads returned 0 rows, expected at least 1 (positive control)",
        ].join("; "),
      ),
    );
  });
});

test.describe("checkOtpAccepted (Hosted: SMTP sign-in email accepted)", () => {
  test("otp-200: passes", async () => {
    expect((await hosted()).checkOtpAccepted(recorded("otp-200"))).toEqual(pass("POST /auth/v1/otp answered 200"));
  });

  test("otp-422 (no account): fails, with GoTrue's msg", async () => {
    expect((await hosted()).checkOtpAccepted(recorded("otp-422"))).toEqual(
      fail("POST /auth/v1/otp answered 422, expected 200: Signups not allowed for otp"),
    );
  });

  test("otp-429 (rate limit): fails, with GoTrue's msg", async () => {
    expect((await hosted()).checkOtpAccepted(recorded("otp-429"))).toEqual(
      fail("POST /auth/v1/otp answered 429, expected 200: email rate limit exceeded"),
    );
  });

  test("otp-500 (SMTP send failed): fails, with GoTrue's msg", async () => {
    expect((await hosted()).checkOtpAccepted(recorded("otp-500"))).toEqual(
      fail("POST /auth/v1/otp answered 500, expected 200: Error sending magic link email"),
    );
  });

  test("a body with `message` instead of `msg` uses it", async () => {
    expect((await hosted()).checkOtpAccepted({ status: 400, body: { message: "Bad request" } })).toEqual(
      fail("POST /auth/v1/otp answered 400, expected 200: Bad request"),
    );
  });

  test("a body with neither has no suffix", async () => {
    expect((await hosted()).checkOtpAccepted({ status: 502, body: "<html>Bad gateway</html>" })).toEqual(
      fail("POST /auth/v1/otp answered 502, expected 200"),
    );
  });
});
