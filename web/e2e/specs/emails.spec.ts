// Settings → Emails in a real browser: 06b AC-18 to AC-20, 06c AC-22 and AC-25. It never turns any email switch on (C6): it opens the sheet and
// cancels. The test email is refused, because the fixtures have made-up addresses (and a local stack has no mailer).
import { expect, test } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { e2eTarget, isHostedTarget, supabaseUrl } from "../helpers/env";
import { expectZeroRows, rest, savedAccessToken } from "../helpers/rest";
import { dialog, expectAllTouchTargets, expectNoSideScroll } from "../helpers/approvals";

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

  test("06c: approval emails and proposal emails are off, and each asks for a reason first", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings/emails");
    await expect(page.getByText("Approval emails are off. Requests still show on Approvals.", { exact: true })).toBeVisible();
    await expect(page.getByText("Off. Nobody can send a proposal from here.", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Turn on approval emails", exact: true }).click();
    const approvals = dialog(page, "Turn on approval emails");
    await expect(approvals.getByRole("button", { name: "Turn on", exact: true })).toBeDisabled();
    await approvals.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(approvals).toBeHidden();

    await page.getByRole("button", { name: "Change proposal emails", exact: true }).click();
    const proposals = dialog(page, "Change proposal emails");
    await proposals.getByRole("button", { name: "Clients", exact: true }).click();
    await expect(proposals.getByText(/^Anyone on the team can then email a ready proposal to a client\./)).toBeVisible();
    await expect(proposals.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await expectAllTouchTargets(page, proposals, "the Change proposal emails sheet", ["Off", "Pulsebay addresses only", "Clients", "Save", "Cancel", "Close"]);
    await expectNoSideScroll(page, "the Change proposal emails sheet");
    await proposals.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(proposals).toBeHidden();
  });
});

test.describe("staff", () => {
  test.use({ storageState: authFile("staff") });

  test("staff have no Emails tab, and the database refuses them other records, the switch and the test", async ({ page }) => {
    await page.goto("/settings/emails");
    await expect(page).toHaveURL(/\/settings\/tariffs$/);
    await expect(page.getByRole("main").getByRole("link", { name: "Landlords", exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Emails", exact: true })).toHaveCount(0);

    const token = savedAccessToken("staff");
    // 06c AC-25: staff read the records of proposal emails and no others. A bounce test leaves such records, and they are kept for good
    const others = "email_outbox?select=kind&kind=neq.proposal";
    if (isHostedTarget(e2eTarget())) {
      // Every hosted run sends test emails, so there are other records to hide; a local stack has none. A project's very first run would stop here
      const all = await rest(savedAccessToken("super"), `${others}&limit=1`);
      expect(all.body, "a super admin reads an email record of another kind, so the next check can't pass on an empty table").toHaveLength(1);
    }
    const other = await rest(token, others);
    expect(other.status, "GET email_outbox answers 200, not an auth error").toBe(200);
    expect(other.body, "email records of any other kind").toEqual([]);
    const kinds = ((await rest(token, "email_outbox?select=kind")).body as { kind: string }[]).map((r) => r.kind);
    expect(kinds.filter((k) => k !== "proposal"), "the kinds of email record that staff read").toEqual([]);
    const url = new URL(supabaseUrl()).origin;
    for (const [fn, body] of [
      ["email_health", {}],
      ["send_test_email", { p_kind: "daily_digest", p_project_url: url }],
      ["claim_emails", { p_secret: "made-up", p_limit: 1 }],
      ["emails_tick", {}],
    ] as const) expect((await rest(token, `rpc/${fn}`, { method: "POST", body })).status, fn).toBe(403);
  });
});

// 06c AC-25: with the switch off nobody can send, whatever they call, and a landlord can read and do nothing
const NOBODY = "00000000-0000-4000-8000-000000000000";
const SEND = { p_version: NOBODY, p_valid_until: "2099-01-01", p_to_seen: "someone@example.test", p_note: "" };
const AGAIN = { p_version: NOBODY, p_to_seen: "someone@example.test", p_note: "" };

test("06c: staff are refused emails_off by both ways of emailing a proposal", async () => {
  const token = savedAccessToken("staff");
  for (const [fn, body] of [["email_proposal", SEND], ["email_proposal_again", AGAIN]] as const) {
    const res = await rest(token, `rpc/${fn}`, { method: "POST", body });
    expect(res.status, fn).toBeGreaterThanOrEqual(400);
    expect((res.body as { hint?: string }).hint, fn).toBe("emails_off");
  }
});

test("06c: a landlord reads no send records and can't send", async () => {
  const token = savedAccessToken("landlord");
  await expectZeroRows(token, "email_outbox");
  await expectZeroRows(token, "proposal_email_state");
  for (const [fn, body] of [["email_proposal", SEND], ["email_proposal_again", AGAIN], ["record_proposal_sent", { p_version: NOBODY, p_valid_until: "2099-01-01", p_how: "email", p_note: "" }]] as const) {
    const res = await rest(token, `rpc/${fn}`, { method: "POST", body });
    expect(res.status, fn).toBe(403);
    expect((res.body as { hint?: string | null }).hint ?? null, fn).toBeNull();
  }
});
