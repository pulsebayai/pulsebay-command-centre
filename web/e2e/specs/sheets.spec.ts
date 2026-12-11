// The shared Sheet in a real browser: spec 04 FR-5, AC-U3; plan step 1a (decisions D1–D3).
// Tester-owned. Red until step 1b. Every existing caller keeps its code unchanged; these
// tests drive the existing sheets (Team, Prices, Leads, Settings) and "Confirm it's you"
// stacked over a form, and check focus in, the Tab trap, focus return and stack-aware
// Escape. team.spec, prices.spec and leads.spec stay unedited.
//
// Nothing is saved: every sheet ends with Escape or Cancel, and the stacked cases check
// with the service key that no invite or price was written. The one lead ("Log a
// contact") is run-tagged ("E2E Test Co <run id> sheets"), made with the staff token and
// closed as Lost in afterAll. Strings are copied from web/src/staff/{pages/Team,
// settings/Tariffs,settings/Locations,leads/LeadsPage,leads/LeadForm,leads/LeadDetail,
// auth/Reverify}.tsx and shared/ui.tsx; text checks are exact. No TOTP code is entered.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { installClock, makeCodeStale } from "../helpers/clock";
import { rpcAs, savedAccessToken } from "../helpers/rest";
import { addDays, runCompany, runId, todayIST } from "../helpers/run-tag";
import { service } from "../helpers/service";

const T = {
  close: "Close",
  cancel: "Cancel",
  confirmSheet: "Confirm it's you",
  codeLabel: "6-digit code",
  teamTitle: "Team",
  invite: "Invite",
  inviteSheet: "Invite someone",
  settingsTitle: "Settings",
  changePrice: "Change price",
  priceSheet: "Price for Dedicated workstation",
  serviceName: "Dedicated workstation",
  saveNewPrice: "Save new price",
  addLocation: "Add location",
  locationSheet: "Add a location",
  leadsTitle: "Leads",
  newLead: "New lead",
  logContact: "Log a contact",
} as const;

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

/** Press Tab (or Shift+Tab) with focus on `from`. */
async function tabFrom(page: Page, from: Locator, shift = false): Promise<void> {
  await from.focus();
  await expect(from).toBeFocused();
  await page.keyboard.press(shift ? "Shift+Tab" : "Tab");
}

test.describe("super admin's sheets", () => {
  test.use({ storageState: authFile("super") });

  test("Team, Invite someone: focus moves in, Tab is trapped, Escape returns focus to Invite", async ({ page }) => {
    await page.goto("/team");
    await expect(page.getByRole("heading", { level: 1, name: T.teamTitle, exact: true })).toBeVisible();
    await page.getByRole("button", { name: T.invite, exact: true }).click();
    const sheet = dialog(page, T.inviteSheet);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel(/^Full name$/)).toBeFocused();

    await sheet.getByLabel(/^Full name$/).fill("E2E Sheets Person");
    await sheet.getByLabel(/^Email/).fill(`e2e-sheets-${runId()}@example.test`);
    const send = sheet.getByRole("button", { name: T.invite, exact: true });
    await expect(send).toBeEnabled();
    await tabFrom(page, send);
    await expect(sheet.getByRole("button", { name: T.close, exact: true }), "Tab on the last button goes to the first (×)").toBeFocused();

    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole("button", { name: T.invite, exact: true }), "focus is back on the page's Invite button").toBeFocused();
  });

  test("Confirm it's you over the invite: Escape closes only Confirm it's you, the form keeps its entries, nothing is invited", async ({ page }) => {
    const email = `e2e-sheets-stack-${runId()}@example.test`;
    await installClock(page);
    await page.goto("/team");
    await expect(page.getByRole("heading", { level: 1, name: T.teamTitle, exact: true })).toBeVisible();
    await page.getByRole("button", { name: T.invite, exact: true }).click();
    const sheet = dialog(page, T.inviteSheet);
    await sheet.getByLabel(/^Full name$/).fill("E2E Sheets Stack");
    await sheet.getByLabel(/^Email/).fill(email);

    await makeCodeStale(page);
    const send = sheet.getByRole("button", { name: T.invite, exact: true });
    await send.click();
    const confirm = dialog(page, T.confirmSheet);
    await expect(confirm).toBeVisible();
    await expect(confirm.getByLabel(T.codeLabel, { exact: true })).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    await expect(sheet, "the invite sheet is still open").toBeVisible();
    await expect(sheet.getByLabel(/^Email/)).toHaveValue(email);
    await expect(send, "focus is back on the sheet's Invite button").toBeFocused();

    await sheet.getByRole("button", { name: T.cancel, exact: true }).click();
    await expect(sheet).toHaveCount(0);
    const invites = await service().from("staff_invites").select("id").eq("email", email);
    expect(invites.status, "the service read answers 200").toBe(200);
    expect(invites.data, "no invite was created").toEqual([]);
  });

  test("Confirm it's you over the price sheet: focus moves in, Escape closes only Confirm it's you, nothing is saved", async ({ page }) => {
    const startsOn = addDays(todayIST(), 3650);
    const reason = `E2E sheets price ${runId()}`;
    await installClock(page);
    await page.goto("/settings/tariffs");
    await expect(page.getByRole("heading", { level: 1, name: T.settingsTitle, exact: true })).toBeVisible();
    const row = page.getByRole("main").getByRole("listitem").filter({ has: page.getByText(T.serviceName, { exact: true }) });
    await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: T.changePrice, exact: true }).click();
    const sheet = dialog(page, T.priceSheet);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel(/^Applies to/), "the first field is focused (D1)").toBeFocused();

    await sheet.getByLabel(/^Price per/).fill("4321");
    await sheet.getByLabel(/^Starts on/).fill(startsOn);
    await sheet.getByLabel(/^Reason/).fill(reason);
    await makeCodeStale(page);
    const save = sheet.getByRole("button", { name: T.saveNewPrice, exact: true });
    await save.click();
    const confirm = dialog(page, T.confirmSheet);
    await expect(confirm).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    await expect(sheet, "the price sheet is still open").toBeVisible();
    await expect(sheet.getByLabel(/^Reason/)).toHaveValue(reason);
    await expect(save, "focus is back on Save new price").toBeFocused();

    await sheet.getByRole("button", { name: T.cancel, exact: true }).click();
    await expect(sheet).toHaveCount(0);
    const added = await service().from("tariffs").select("id").eq("reason", reason);
    expect(added.status, "the service read answers 200").toBe(200);
    expect(added.data, "no price was saved").toEqual([]);
  });

  test("Settings, Add a location: focus moves to Short code, Escape returns focus to Add location", async ({ page }) => {
    await page.goto("/settings/locations");
    await expect(page.getByRole("heading", { level: 1, name: T.settingsTitle, exact: true })).toBeVisible();
    await page.getByRole("button", { name: T.addLocation, exact: true }).click();
    const sheet = dialog(page, T.locationSheet);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel(/^Short code/), "the first field is focused (D1)").toBeFocused();

    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole("button", { name: T.addLocation, exact: true })).toBeFocused();
  });
});

test.describe("staff user's sheets", () => {
  test.use({ storageState: authFile("staff") });
  // Not serial: each test stands alone, so one red test doesn't hide the others. After a
  // failure the worker restarts; afterAll closes that worker's lead and beforeAll makes a new one.

  const company = runCompany("sheets");
  const contact = "E2E Sheets Contact";
  let leadId: string | null = null;

  test.beforeAll(async () => {
    leadId = await rpcAs<string>(savedAccessToken("staff"), "create_lead", {
      p: { kind: "new", contact_name: contact, company, source: "website", next_followup: addDays(todayIST(), 1) },
      p_duplicates_checked: false,
    });
  });

  test.afterAll(async () => {
    if (leadId) await rpcAs(savedAccessToken("staff"), "close_lead_lost", { p_lead: leadId, p_reason: "plans_changed", p_detail: "", p_check_back: null });
  });

  test("Leads, New lead: focus moves in, Escape returns focus to New lead", async ({ page }) => {
    await page.goto("/leads");
    await expect(page.getByRole("heading", { level: 1, name: T.leadsTitle, exact: true })).toBeVisible();
    await page.getByRole("button", { name: T.newLead, exact: true }).click();
    const sheet = dialog(page, T.newLead);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel(/^Name$/)).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole("button", { name: T.newLead, exact: true })).toBeFocused();
  });

  test("Log a contact: focus moves to Note, Shift+Tab is trapped, Escape closes it with nothing logged", async ({ page }) => {
    const activities = async () => {
      const res = await service().from("lead_activities").select("id").eq("lead_id", leadId!);
      expect(res.status, "the service read answers 200").toBe(200);
      return (res.data ?? []).length;
    };
    const before = await activities();
    await page.goto(`/leads/${leadId}`);
    await expect(page.getByRole("heading", { level: 1, name: contact, exact: true })).toBeVisible();
    await page.getByRole("button", { name: T.logContact, exact: true }).click();
    const sheet = dialog(page, T.logContact);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel(/^Note$/), "the first field is focused (D1)").toBeFocused();

    await tabFrom(page, sheet.getByRole("button", { name: T.close, exact: true }), true);
    await expect(sheet.getByRole("button", { name: T.cancel, exact: true }), "Shift+Tab on × goes to the last enabled button").toBeFocused();

    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole("button", { name: T.logContact, exact: true })).toBeFocused();
    expect(await activities(), "nothing was logged").toBe(before);
  });

  test.describe("at 390 × 844", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test("Leads, New lead: on a narrow screen the sheet's heading is focused, not the first field", async ({ page }) => {
      await page.goto("/leads");
      await expect(page.getByRole("heading", { level: 1, name: T.leadsTitle, exact: true })).toBeVisible();
      await page.getByRole("button", { name: T.newLead, exact: true }).click();
      const sheet = dialog(page, T.newLead);
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole("heading", { level: 2, name: T.newLead, exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
    });
  });
});
