// Sign-in steps for the journeys: spec 00-sdlc-foundations, FR-5/FR-6. Tester-owned.
// Strings and labels are copied from web/src/staff/auth/{SignIn,Authenticator}.tsx
// and web/src/main.tsx; text checks are exact.
import { expect, type Page } from "@playwright/test";
import type { RoleKey } from "../fixtures/users";
import { fixtureUsers } from "../fixtures/users";
import { roleTotp } from "./auth-files";
import { emailCode, interceptOtp, type OtpIntercept } from "./otp";

export const TEXT = {
  signInHeading: "Sign in",
  emailLabel: "Work email",
  sendCode: "Email me a code",
  checkEmailHeading: "Check your email",
  emailCodeLabel: "Code from the email",
  continue: "Continue",
  unknownEmail: "This email doesn't have a Command Centre account. Ask Sankar or Raja to invite you.",
  setupHeading: "Set up your authenticator",
  showKey: "Can't scan? Type a key instead",
  totpLabel: "6-digit code from the app",
  turnOn: "Turn on and continue",
  verifyHeading: "Enter your authenticator code",
  wrongTotp: "That code didn't match. Codes change every 30 seconds — enter the one showing now.",
  idleSignedOut: "You were signed out after an hour without activity.",
  /** Home's page title for the fixture names ("E2E <Role>"). */
  homeTitle: "Welcome, E2E",
} as const;

const path = (url: string) => {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
};

/** Home is showing: the page title and the nav. */
export async function expectHome(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1, name: TEXT.homeTitle, exact: true })).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Home", exact: true })).toBeVisible();
}

/**
 * Opens the app, asks for an email code (intercepted) and enters it.
 * Afterwards the page shows the authenticator step. Install nothing else on
 * the page before calling this, apart from the clock.
 */
export async function signInWithEmailCode(page: Page, role: RoleKey): Promise<OtpIntercept> {
  const { email } = fixtureUsers[role];
  const otp = await interceptOtp(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: TEXT.signInHeading, exact: true })).toBeVisible();
  await page.getByLabel(TEXT.emailLabel, { exact: true }).fill(email);
  await page.getByRole("button", { name: TEXT.sendCode, exact: true }).click();
  await expect(page.getByRole("heading", { name: TEXT.checkEmailHeading, exact: true })).toBeVisible();
  expect(otp.routed(), "the email-code request was answered by the route").toBe(1);
  expect(otp.seen(), "no email-code request reached GoTrue").toBe(otp.routed());

  const code = await emailCode(email);
  await page.getByLabel(TEXT.emailCodeLabel, { exact: true }).fill(code);
  const verified = page.waitForResponse((r) => r.request().method() === "POST" && path(r.url()).endsWith("/auth/v1/verify"));
  await page.getByRole("button", { name: TEXT.continue, exact: true }).click();
  const res = await verified;
  if (!res.ok()) {
    // Error bodies carry no token; success bodies do and are never printed.
    throw new Error(`Email code refused for ${email}: POST /auth/v1/verify returned ${res.status()} ${await res.text()}`);
  }
  return otp;
}

/** Full fresh sign-in for a role whose authenticator auth.setup.ts already set up. Ends on Home. */
export async function signInFresh(page: Page, role: RoleKey): Promise<void> {
  await signInWithEmailCode(page, role);
  await expect(page.getByRole("heading", { name: TEXT.verifyHeading, exact: true })).toBeVisible();
  await page.getByLabel(TEXT.totpLabel, { exact: true }).fill(await roleTotp(role));
  await page.getByRole("button", { name: TEXT.continue, exact: true }).click();
  await expectHome(page);
}

/** The access token the page holds (supabase-js stores it under sb-<ref>-auth-token). */
export async function pageAccessToken(page: Page): Promise<string> {
  const token = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? "";
      if (/^sb-.+-auth-token$/.test(k)) {
        try {
          return (JSON.parse(localStorage.getItem(k) ?? "{}") as { access_token?: string }).access_token ?? null;
        } catch {
          return null;
        }
      }
    }
    return null;
  });
  if (!token) throw new Error("No Supabase session found in the page's localStorage");
  return token;
}

export function jwtClaims(token: string): Record<string, unknown> {
  const part = token.split(".")[1] ?? "";
  return JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")) as Record<string, unknown>;
}
