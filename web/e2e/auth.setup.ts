// Project `auth` (after `fixtures`): spec 00-sdlc-foundations, FR-5 "Authenticator".
// Tester-owned. For each role fixture (the reset removed every factor):
// email code (intercepted) -> "Set up your authenticator" -> "Can't scan? Type
// a key instead" -> read the <code> secret -> enter a TOTP code -> Home.
// The storageState and the secret go to web/e2e/.auth/<role>.json (gitignored).
//
// If Supabase refuses to enrol the authenticator (TOTP enrolment off on the
// local stack), the test fails with the MFA enrol error from POST /auth/v1/factors.
import { expect, test as setup, type Page } from "@playwright/test";
import { fixtureUsers, roleKeys, type RoleKey } from "./fixtures/users";
import { writeAuthFile } from "./helpers/auth-files";
import { TEXT, expectHome, signInWithEmailCode } from "./helpers/signin";
import { nextTotp, type TotpState } from "./helpers/totp";

const isEnrol = (url: string, method: string) => {
  try {
    return method === "POST" && new URL(url).pathname.endsWith("/auth/v1/factors");
  } catch {
    return false;
  }
};

async function pageText(page: Page): Promise<string> {
  const t = await page.locator("body").innerText().catch(() => "");
  return t.replace(/\s+/g, " ").trim().slice(0, 500);
}

for (const role of roleKeys) {
  setup(`authenticator set-up for ${role}`, async ({ page }) => {
    const { email } = fixtureUsers[role as RoleKey];

    // The enrol request starts as soon as the email code is accepted.
    const enrol = page.waitForResponse((r) => isEnrol(r.url(), r.request().method()), { timeout: 20_000 }).catch(() => null);
    await signInWithEmailCode(page, role);
    const res = await enrol;
    if (!res) {
      throw new Error(`No authenticator set-up request (POST /auth/v1/factors) after the email code for ${email}. The page shows: ${await pageText(page)}`);
    }
    if (!res.ok()) {
      // An error body carries no secret; a success body does and is never printed.
      throw new Error(`MFA enrol refused for ${email}: POST /auth/v1/factors returned ${res.status()} ${await res.text()}`);
    }

    await expect(page.getByRole("heading", { name: TEXT.setupHeading, exact: true })).toBeVisible();
    await page.getByRole("button", { name: TEXT.showKey, exact: true }).click();
    const secret = (await page.locator("code").innerText()).trim();
    expect(secret, "the authenticator key is base32").toMatch(/^[A-Z2-7]+=*$/);

    const totp: TotpState = { secret };
    await page.getByLabel(TEXT.totpLabel, { exact: true }).fill(await nextTotp(totp));
    await page.getByRole("button", { name: TEXT.turnOn, exact: true }).click();
    await expectHome(page);

    const state = await page.context().storageState();
    writeAuthFile(role, { ...state, secret, lastTotpCounter: totp.lastCounter, lastTotpCode: totp.lastCode });
  });
}
