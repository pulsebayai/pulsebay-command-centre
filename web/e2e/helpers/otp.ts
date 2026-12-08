// Email codes: spec 00-sdlc-foundations, FR-5 "Email codes". Tester-owned.
// - The code comes from service-role auth.admin.generateLink({ type: "magiclink" })
//   in Node (data.properties.email_otp); generateLink sends no email.
// - page.route("**/auth/v1/otp*") answers 200 {} so no email is ever sent to a
//   .test address. It counts its hits, and a request listener counts every
//   /auth/v1/otp request, so a sign-in that reached GoTrue un-intercepted fails.
// - Only the "unknown email refused" test runs without the route.
import type { Page } from "@playwright/test";
import { service } from "./service";

export const OTP_ROUTE = "**/auth/v1/otp*";

export function isOtpRequest(url: string): boolean {
  try {
    return new URL(url).pathname.endsWith("/auth/v1/otp");
  } catch {
    return false;
  }
}

export type OtpIntercept = {
  /** Requests answered by the route (never reached GoTrue). */
  routed: () => number;
  /** Every /auth/v1/otp request the page made. */
  seen: () => number;
};

/** Install before the first goto. */
export async function interceptOtp(page: Page): Promise<OtpIntercept> {
  let routed = 0;
  let seen = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && isOtpRequest(r.url())) seen++;
  });
  await page.route(OTP_ROUTE, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    routed++;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: "{}",
    });
  });
  return { routed: () => routed, seen: () => seen };
}

/** The current email code for a fixture user (Node, service key). Each call replaces the last code. */
export async function emailCode(email: string): Promise<string> {
  const { data, error } = await service().auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw new Error(`generateLink for ${email} failed: ${error.message}`);
  const code = data.properties?.email_otp;
  if (!code) throw new Error(`generateLink for ${email} returned no email_otp`);
  return code;
}
