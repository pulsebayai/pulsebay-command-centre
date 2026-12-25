// Settings → Emails in a real browser: 06b AC-18 to AC-20. It never turns scheduled emails on (C6): it opens the sheet and
// cancels. The test email is refused, because the fixtures have made-up addresses (and a local stack has no mailer).
import { expect, test } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { supabaseUrl } from "../helpers/env";
import { expectZeroRows, rest, savedAccessToken } from "../helpers/rest";
import { dialog, expectNoSideScroll } from "../helpers/approvals";

test.describe("super admin", () => {
  test.use({ storageState: authFile("super") });

  test("Emails: the switch asks for a reason, a test to a made-up address is refused, and it fits a phone", async ({ page }) => {
    await page.goto("/settings/tariffs");
    await page.getByRole("main").getByRole("link", { name: "Emails", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Scheduled emails", exact: true })).toBeVisible();
    await expect(page.getByText("Scheduled emails are off. Nobody gets the daily digest or the Monday summary.", { exact: true })).toBeVisible();

    const turnOn = page.getByRole("button", { name: "Turn on", exact: true });
    await turnOn.click();
    const sheet = dialog(page, "Turn on scheduled emails");
    await expect(sheet.getByRole("button", { name: "Turn on", exact: true })).toBeDisabled();
    await sheet.getByLabel("Reason").fill("E2E never confirmed");
    await expect(sheet.getByRole("button", { name: "Turn on", exact: true })).toBeEnabled();
    await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(turnOn).toBeFocused();

    await page.getByRole("button", { name: "Send me a test email", exact: true }).click();
    await expect(page.getByText(/^(Your account has a made-up address, so nothing can be sent to it|Emails can only be sent from a hosted Supabase project)\.$/)).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoSideScroll(page, "Settings, Emails");
  });
});

test.describe("staff", () => {
  test.use({ storageState: authFile("staff") });

  test("staff have no Emails tab, and the database refuses them the records, the switch and the test", async ({ page }) => {
    await page.goto("/settings/emails");
    await expect(page).toHaveURL(/\/settings\/tariffs$/);
    await expect(page.getByRole("main").getByRole("link", { name: "Landlords", exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Emails", exact: true })).toHaveCount(0);

    const token = savedAccessToken("staff");
    await expectZeroRows(token, "email_outbox");
    const url = new URL(supabaseUrl()).origin;
    for (const [fn, body] of [
      ["email_health", {}],
      ["send_test_email", { p_kind: "daily_digest", p_project_url: url }],
      ["claim_emails", { p_secret: "made-up", p_limit: 1 }],
      ["emails_tick", {}],
    ] as const) expect((await rest(token, `rpc/${fn}`, { method: "POST", body })).status, fn).toBe(403);
  });
});
