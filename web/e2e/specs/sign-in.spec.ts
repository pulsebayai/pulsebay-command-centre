// Two-step sign-in: spec 00-sdlc-foundations, FR-6 "sign-in.spec / session.spec",
// AC-5(a), "Characterization: Sign-in and session". Tester-owned.
// Serial within the file. Every sign-in except the unknown-email one goes
// through the intercepted /auth/v1/otp route (helpers/otp.ts).
import { expect, test } from "@playwright/test";
import { fixtureUsers } from "../fixtures/users";
import { roleSecret, roleTotp } from "../helpers/auth-files";
import { anonKey, supabaseUrl } from "../helpers/env";
import { isOtpRequest } from "../helpers/otp";
import { TEXT, expectHome, jwtClaims, pageAccessToken, signInWithEmailCode } from "../helpers/signin";
import { wrongTotp } from "../helpers/totp";

test.describe.configure({ mode: "serial" });

test("an unknown email is refused and gets no code", async ({ page }) => {
  // The only sign-in that reaches GoTrue: it refuses before sending anything.
  const refused = page.waitForResponse((r) => r.request().method() === "POST" && isOtpRequest(r.url()));
  await page.goto("/");
  await page.getByLabel(TEXT.emailLabel, { exact: true }).fill("nobody@example.test");
  await page.getByRole("button", { name: TEXT.sendCode, exact: true }).click();
  const res = await refused;
  expect(res.status(), "GoTrue refused the unknown email").toBeGreaterThanOrEqual(400);
  await expect(page.getByText(TEXT.unknownEmail, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: TEXT.signInHeading, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: TEXT.checkEmailHeading, exact: true })).toHaveCount(0);
});

test("after the email code alone: no nav, and staff_users reads 0 rows with the aal1 token", async ({ page }) => {
  await signInWithEmailCode(page, "super");
  await expect(page.getByRole("heading", { name: TEXT.verifyHeading, exact: true })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Home", exact: true })).toHaveCount(0);

  const token = await pageAccessToken(page);
  expect(jwtClaims(token).aal, "the token is from the email code only").toBe("aal1");
  const res = await fetch(`${supabaseUrl()}/rest/v1/staff_users?select=user_id`, {
    headers: { apikey: anonKey(), Authorization: `Bearer ${token}` },
  });
  expect(res.status, "REST answers 200, not an auth error").toBe(200);
  expect(await res.json()).toEqual([]);
});

test("super signs in fresh: email code, wrong authenticator code shows the error, right code reaches Home", async ({ page }) => {
  await signInWithEmailCode(page, "super");
  await expect(page.getByRole("heading", { name: TEXT.verifyHeading, exact: true })).toBeVisible();

  const codeBox = page.getByLabel(TEXT.totpLabel, { exact: true });
  await codeBox.fill(wrongTotp(roleSecret("super")));
  await page.getByRole("button", { name: TEXT.continue, exact: true }).click();
  await expect(page.getByText(TEXT.wrongTotp, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: TEXT.verifyHeading, exact: true })).toBeVisible();

  await codeBox.fill(await roleTotp("super"));
  await page.getByRole("button", { name: TEXT.continue, exact: true }).click();
  await expectHome(page);
  await expect(page.getByRole("banner").getByText(fixtureUsers.super.fullName, { exact: true })).toBeVisible();
});
