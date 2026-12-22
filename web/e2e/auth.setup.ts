// Project `auth` (after `fixtures`): spec 00-sdlc-foundations, FR-5 "Authenticator".
// Tester-owned. For each role fixture (the reset removed every factor):
// email code (intercepted) -> "Set up your authenticator" -> "Can't scan? Type
// a key instead" -> read the <code> secret -> enter a TOTP code -> Home.
// The storageState and the secret go to web/e2e/.auth/<role>.json (gitignored).
//
// If Supabase refuses to enrol the authenticator (TOTP enrolment off on the
// local stack), the test fails with the MFA enrol error from POST /auth/v1/factors.
//
// 00c step 7a (AC check gap 2, FR-6.1 `img-src data:`): on every target the QR code
// (Supabase's data: URI) must have loaded (naturalWidth > 0). With
// E2E_EXPECT_VERCEL_HEADERS=1 (a deployed Preview with the real CSP header) the CSP violation
// listener of smoke/csp-listener.ts is installed with page.addInitScript before the first page
// opens, so it covers the enrol screen's document, and the set-up fails if that document
// recorded any securitypolicyviolation event or any console message containing
// "Content Security Policy" by the time the QR code has loaded.
import { expect, test as setup, type Page } from "@playwright/test";
import { fixtureUsers, roleKeys, type RoleKey } from "./fixtures/users";
import { writeAuthFile } from "./helpers/auth-files";
import { TEXT, expectHome, signInWithEmailCode } from "./helpers/signin";
import { nextTotp, type TotpState } from "./helpers/totp";
import { installCspListener, readCspViolations } from "./smoke/csp-listener";

/** Authenticator.tsx: the QR code image. */
const QR_SELECTOR = 'img[alt="QR code for your authenticator app"]';
const expectVercelHeaders = process.env.E2E_EXPECT_VERCEL_HEADERS === "1";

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
    const cspConsole: string[] = [];
    if (expectVercelHeaders) await installCspListener(page, cspConsole);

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
    const qr = page.locator(QR_SELECTOR);
    await expect(qr, "the QR code is shown on the enrol screen").toBeVisible();
    await expect.poll(() => qr.evaluate((img: HTMLImageElement) => img.complete), { message: "the QR code image has finished loading" }).toBe(true);
    if (expectVercelHeaders) {
      expect(await readCspViolations(page), "enrol screen: no securitypolicyviolation events (window.__cspViolations)").toEqual([]);
      expect(cspConsole, 'enrol screen: no console message containing "Content Security Policy"').toEqual([]);
    }
    expect(await qr.evaluate((img: HTMLImageElement) => img.naturalWidth), "the QR code loaded (naturalWidth > 0)").toBeGreaterThan(0);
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
