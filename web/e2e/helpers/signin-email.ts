// Email-code sign-in for any fixture email (the invitee has no role key): spec
// 00-sdlc-foundations, FR-5 "Email codes", FR-6 team.spec step 4. Tester-owned.
// Same path as signInWithEmailCode in signin.ts: the /auth/v1/otp request is
// answered by the route (no email to a .test address), then the code from
// generateLink is entered. Ends wherever the app goes after the email code.
import { expect, type Page } from "@playwright/test";
import { fixtureEmails } from "../fixtures/users";
import { emailCode, interceptOtp } from "./otp";
import { TEXT } from "./signin";

export async function signInWithEmailCodeAs(page: Page, email: string): Promise<void> {
  if (!fixtureEmails().includes(email)) throw new Error(`${email} is not a fixture user`);
  const otp = await interceptOtp(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: TEXT.signInHeading, exact: true })).toBeVisible();
  await page.getByLabel(TEXT.emailLabel, { exact: true }).fill(email);
  await page.getByRole("button", { name: TEXT.sendCode, exact: true }).click();
  await expect(page.getByRole("heading", { name: TEXT.checkEmailHeading, exact: true })).toBeVisible();
  expect(otp.routed(), "the email-code request was answered by the route").toBe(1);
  expect(otp.seen(), "no email-code request reached GoTrue").toBe(otp.routed());

  await page.getByLabel(TEXT.emailCodeLabel, { exact: true }).fill(await emailCode(email));
  const verified = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/auth/v1/verify"));
  await page.getByRole("button", { name: TEXT.continue, exact: true }).click();
  const res = await verified;
  if (!res.ok()) throw new Error(`Email code refused for ${email}: POST /auth/v1/verify returned ${res.status()} ${await res.text()}`);
}
