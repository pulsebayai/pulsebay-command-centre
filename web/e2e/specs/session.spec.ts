// Idle sign-out (60 minutes): spec 00-sdlc-foundations, FR-5 "Idle sign-out",
// FR-6 "sign-in.spec / session.spec", AC-5(a). Tester-owned.
// Each test signs in fresh, so its sign-out (which ends that session on the
// server) never touches the saved sign-ins in e2e/.auth.
import { expect, test } from "@playwright/test";
import { goIdle, idleOnLoad, installClock } from "../helpers/clock";
import { TEXT, signInFresh } from "../helpers/signin";

test.describe.configure({ mode: "serial" });

test("idle on load: a session last active 61 minutes ago is signed out", async ({ page }) => {
  await signInFresh(page, "staff");
  await idleOnLoad(page);
  await page.reload();
  await expect(page.getByText(TEXT.idleSignedOut, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: TEXT.signInHeading, exact: true })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
});

test("idle while open: 61 minutes without activity signs out", async ({ page }) => {
  await installClock(page);
  await signInFresh(page, "landlord");
  await goIdle(page);
  await expect(page.getByText(TEXT.idleSignedOut, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: TEXT.signInHeading, exact: true })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
});
