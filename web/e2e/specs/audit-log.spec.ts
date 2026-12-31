// Settings → Audit log in a real browser: spec 15 C-1, C-3 and C-5. Tester-owned.
// One run-tagged lead is made and then changed with the staff token, so the log holds two rows of this run. Read-only on screen.
// Red before 15: there is no "Audit log" tab, and its address opens Tariffs.
import { expect, test, type Page } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { closeIfOpen, expectNoSideScroll, type RunLead } from "../helpers/approvals";
import { makeRunLead } from "../helpers/proposals";
import { expectZeroRows, rpcAs, savedAccessToken } from "../helpers/rest";
import { addDays, todayIST } from "../helpers/run-tag";

let lead: RunLead | null = null;
test.beforeAll(async () => {
  lead = await makeRunLead("audit", "E2E Audit Contact");
  await rpcAs(savedAccessToken("staff"), "log_lead_activity", { p_lead: lead.id, p_kind: "call", p_outcome: "reached", p_note: "E2E audit check", p_next_followup: addDays(todayIST(), 4) });
});
test.afterAll(async () => { await closeIfOpen(lead); });

const main = (page: Page) => page.getByRole("main");
const rowsOf = (page: Page, text: string) => main(page).getByRole("listitem").filter({ hasText: text });

for (const [name, width] of [["a computer", 1280], ["a phone", 390]] as const) {
  test.describe(`super admin on ${name}`, () => {
    test.use({ storageState: authFile("super"), viewport: { width, height: 800 } });
    test("finds a change by kind and day, and reads what was before and after", async ({ page }) => {
      await page.goto("/settings/tariffs");
      await main(page).getByRole("link", { name: "Audit log", exact: true }).click();
      await main(page).getByRole("combobox", { name: "What" }).selectOption({ label: "Lead" });
      await main(page).getByLabel("From", { exact: true }).fill(todayIST());
      const changed = rowsOf(page, `Changed a lead: ${lead!.ref}`).first();
      await expect(changed).toContainText("E2E Staff");
      await changed.getByRole("button").focus();
      await page.keyboard.press("Enter");
      await expect(changed).toContainText(/Next followup\s*Before: .*After: /s);
      await expect(rowsOf(page, `Added a lead: ${lead!.ref}`)).toHaveCount(1);
      await expectNoSideScroll(page, "Audit log");
    });
  });
}

for (const role of ["staff", "landlord"] as const) {
  test.describe(role, () => {
    test.use({ storageState: authFile(role) });
    test("no tab, no page, and the database returns no row", async ({ page }) => {
      await expectZeroRows(savedAccessToken(role), "audit_events");
      await page.goto("/settings/audit-log");
      if (role === "staff") await expect(page).toHaveURL(/\/settings\/tariffs$/);
      else await expect(main(page)).toContainText("Settings are for the Pulsebay team");
      await expect(page.getByText("Audit log", { exact: true })).toHaveCount(0);
    });
  });
}
