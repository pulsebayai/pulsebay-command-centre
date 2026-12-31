// The csp project's read rule: spec 00c FR-6.7, Test strategy "Read rule as built" (tightened
// 2026-12-23 after verifier 7b). Project `guards`: Node only, no browser, no network. Tester-owned.
// csp/csp.spec.ts runs only on staging, so this is where the rule is proven on every PR.
import { expect, test } from "@playwright/test";
import { classifySupabaseRequest } from "../csp/read-rule";

/** Made-up ref. */
const ORIGIN = "https://abcdefghijklmnopqrst.supabase.co";
const at = (p: string) => `${ORIGIN}${p}`;

test.describe("csp read rule (classifySupabaseRequest)", () => {
  const allowed: Array<[string, string]> = [
    ["POST", "/rest/v1/rpc/whoami"],
    ["POST", "/rest/v1/rpc/first_contact_by_location"],
    ["POST", "/rest/v1/rpc/email_health"],
    ["POST", "/rest/v1/rpc/files_available"],
    ["POST", "/auth/v1/token?grant_type=refresh_token"],
    ["GET", "/rest/v1/lead_overview?select=id&order=id.asc&limit=1"],
    ["HEAD", "/rest/v1/approval_overview?select=id"],
    ["GET", "/auth/v1/user"],
  ];
  for (const [method, p] of allowed) {
    test(`allowed: ${method} ${p}`, () => {
      expect(classifySupabaseRequest(method, at(p), ORIGIN)).toEqual({
        onOrigin: true,
        rest: p.startsWith("/rest/v1/"),
        flagged: false,
        line: `${method} ${p}`,
      });
    });
  }

  const flagged: Array<[string, string]> = [
    ["POST", "/auth/v1/logout"],
    ["PUT", "/auth/v1/user"],
    ["POST", "/rest/v1/rpc/save_x"],
    ["GET", "/functions/v1/admin"],
    ["OPTIONS", "/functions/v1/admin"],
    ["POST", "/functions/v1/admin"],
    ["PATCH", "/rest/v1/leads?id=eq.1"],
    ["DELETE", "/rest/v1/leads?id=eq.1"],
    ["POST", "/auth/v1/token?grant_type=password"],
    ["POST", "/auth/v1/token?grant_type=refresh_token&x=1"],
    ["POST", "/rest/v1/rpc/whoami_x"],
    ["PUT", "/rest/v1/rpc/whoami"],
    ["POST", "/rest/v1/rpc/first_contact_by_location_x"],
    ["POST", "/rest/v1/rpc/first_contact_by_location?x=1"],
    ["PUT", "/rest/v1/rpc/first_contact_by_location"],
    ["POST", "/rest/v1/rpc/email_health_x"],
    ["PUT", "/rest/v1/rpc/email_health"],
    ["POST", "/rest/v1/rpc/files_available_x"],
    ["PUT", "/rest/v1/rpc/files_available"],
    ["POST", "/rest/v1/rpc/set_files_mode"],
    ["POST", "/rest/v1/rpc/send_test_email"],
    ["POST", "/auth/v1/factors/abc/verify"],
  ];
  for (const [method, p] of flagged) {
    test(`flagged: ${method} ${p}`, () => {
      expect(classifySupabaseRequest(method, at(p), ORIGIN)).toEqual({
        onOrigin: true,
        rest: p.startsWith("/rest/v1/"),
        flagged: true,
        line: `${method} ${p}`,
      });
    });
  }

  test("ignored: another origin, even a write", () => {
    expect(classifySupabaseRequest("POST", "https://zyxwvutsrqponmlkjihg.supabase.co/rest/v1/rpc/save_x", ORIGIN)).toEqual({
      onOrigin: false,
      rest: false,
      flagged: false,
      line: "POST /rest/v1/rpc/save_x",
    });
    expect(classifySupabaseRequest("POST", "https://staging.example.test/leads", ORIGIN).onOrigin).toBe(false);
  });
});
