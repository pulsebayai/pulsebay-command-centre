// The action list in a real browser: spec 06a AC-1, AC-5, AC-6, AC-12, AC-13, AC-14, AC-17 and AC-19; plan 06a step 7.
//
// Four tests, each on its own run-tagged lead ("E2E Test Co <run id> actions <label>") owned by the staff fixture and
// made through the API. They look only for their own lead's rows, because dev holds thousands of others. afterAll
// closes what is still open. Every write is on a run-tagged lead, which the run-scope teardown accepts.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fixtureUsers } from "../fixtures/users";
import { authFile } from "../helpers/auth-files";
import { rpcAs, savedAccessToken } from "../helpers/rest";
import { addDays, runId, todayIST } from "../helpers/run-tag";
import { fixtureState, service } from "../helpers/service";
import { expectHome } from "../helpers/signin";
import { LOST_REASON, closeIfOpen, dialog, expectAllTouchTargets, expectNoSideScroll, expectTouchTarget, toast, type RunLead } from "../helpers/approvals";
import { makeRunLead } from "../helpers/proposals";

type Tab = "Overdue" | "Today" | "This week";
const TABS: Tab[] = ["Overdue", "Today", "This week"];
const leads: RunLead[] = [];
async function newLead(label: string): Promise<RunLead> {
  // The list reaches 6 days ahead, so a follow-up 14 days out never shows beside the first contact, whatever the day,
  // the holidays or the first-contact setting. With tomorrow's date both show on a Saturday or the day before a holiday.
  const l = await makeRunLead(`actions ${label}`, `E2E Actions ${label}`, undefined, addDays(todayIST(), 14));
  leads.push(l);
  return l;
}
test.afterAll(async () => { for (const l of leads) await closeIfOpen(l); });

const asStaff = <T = void>(fn: string, args: Record<string, unknown>) => rpcAs<T>(savedAccessToken("staff"), fn, args);
const card = (page: Page): Locator => page.getByRole("main").locator("section")
  .filter({ has: page.getByRole("heading", { level: 2, name: "Action list", exact: true }) });
const tab = (page: Page, name: Tab) => card(page).getByRole("group", { name: "When it's due" }).getByRole("button", { name: new RegExp(`^${name} \\d+$`) });
const rowsFor = (page: Page, l: RunLead) => card(page).getByRole("listitem").filter({ hasText: l.ref });

async function openHome(page: Page): Promise<void> {
  await page.goto("/");
  await expectHome(page);
}
/** Chooses a tab and loads all of it: "Show more" until it is gone */
async function wholeTab(page: Page, name: Tab): Promise<void> {
  await tab(page, name).click();
  await expect(tab(page, name)).toHaveAttribute("aria-pressed", "true");
  const more = card(page).getByRole("button", { name: "Show more", exact: true });
  const settled = card(page).getByRole("listitem").or(card(page).getByText(/^Nothing /));
  await expect(settled.first()).toBeVisible();
  for (let shown = await card(page).getByRole("listitem").count(); await more.count(); shown = await card(page).getByRole("listitem").count()) {
    await more.click();
    await expect.poll(() => card(page).getByRole("listitem").count(), { message: "Show more adds rows" }).toBeGreaterThan(shown);
  }
}

test.describe("staff", () => {
  test.use({ storageState: authFile("staff") });

  test("a new lead asks for a first contact; a logged call turns it into the next follow-up, counted on Home", async ({ page }) => {
    const lead = await newLead("first");
    await openHome(page);
    await wholeTab(page, "This week");
    // Due the next working day, so always one to a few days ahead
    await expect(rowsFor(page, lead)).toHaveCount(1);
    await expect(rowsFor(page, lead)).toContainText("Make first contact");
    await rowsFor(page, lead).getByRole("link").click();
    await expect(page.getByRole("heading", { level: 1, name: lead.contact, exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Log a contact", exact: true }).click();
    const sheet = dialog(page, "Log a contact");
    await sheet.getByRole("button", { name: "No answer", exact: true }).click();
    await sheet.getByLabel("Next follow-up").fill(todayIST());
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(toast(page, "Logged")).toBeVisible();

    await page.getByRole("navigation").getByRole("link", { name: "Home", exact: true }).click();
    await expectHome(page);
    await expect(page.getByRole("navigation").getByRole("link", { name: "Home", exact: true })).toHaveAccessibleDescription(/^\d+ actions? due$/);
    await wholeTab(page, "Today");
    await expect(rowsFor(page, lead)).toHaveCount(1);
    await expect(rowsFor(page, lead)).toContainText("Follow up");
    await wholeTab(page, "This week");
    await expect(rowsFor(page, lead)).toHaveCount(0);
  });

  test("a lost lead comes back on its check-back date; a later date takes it off the list and history keeps the note", async ({ page }) => {
    const lead = await newLead("checkback");
    await asStaff("close_lead_lost", { p_lead: lead.id, p_reason: LOST_REASON, p_detail: "", p_check_back: addDays(todayIST(), 2) });
    await openHome(page);
    await wholeTab(page, "This week");
    await expect(rowsFor(page, lead)).toContainText("Check back with this lost lead");
    await rowsFor(page, lead).getByRole("link").click();

    await page.getByRole("button", { name: "Change check-back", exact: true }).click();
    const sheet = dialog(page, "Change check-back");
    const save = sheet.getByRole("button", { name: "Save", exact: true });
    await sheet.getByLabel("Check back on", { exact: true }).fill(addDays(todayIST(), 30));
    await expect(save).toBeDisabled();
    const note = `E2E budget moved ${runId()}`;
    await sheet.getByLabel(/^What happened/).fill(note);
    await save.click();
    await expect(toast(page, "Check-back set")).toBeVisible();
    await expect(page.getByRole("main").getByText(new RegExp(`^Check back on .*: ${note}$`))).toBeVisible();
    const res = await service().from("leads").select("check_back_on, stage").eq("id", lead.id);
    expect(res.data, "the lead's own row").toEqual([{ check_back_on: addDays(todayIST(), 30), stage: "lost" }]);

    await openHome(page);
    await wholeTab(page, "This week");
    await expect(rowsFor(page, lead)).toHaveCount(0);
  });

  test("on a phone: no side scroll, and every control and row is at least 44 px tall", async ({ page }) => {
    const lead = await newLead("phone");
    await page.setViewportSize({ width: 390, height: 844 });
    await openHome(page);
    for (const name of TABS) {
      await tab(page, name).click();
      await expect(card(page).getByRole("listitem").or(card(page).getByText(/^Nothing /)).first()).toBeVisible();
      await expectNoSideScroll(page, `Home, ${name}`);
    }
    await expectAllTouchTargets(page, card(page), "the action list", ["Mine", "Everyone", /^Overdue/, /^Today/, /^This week/]);
    await wholeTab(page, "This week");
    await expectTouchTarget(page, rowsFor(page, lead).getByRole("link"), "the lead's row");
  });
});

test.describe("super admin", () => {
  test.use({ storageState: authFile("super") });

  test("Everyone shows another person's action with their name; Mine doesn't", async ({ page }) => {
    const lead = await newLead("everyone");
    const staff = await fixtureState(fixtureUsers.staff.email);
    const owner = await service().from("staff_users").select("full_name").eq("user_id", staff.userId!).single();
    await openHome(page);
    await expect(page.getByRole("heading", { level: 2, name: "Overdue by owner", exact: true })).toBeVisible();
    await wholeTab(page, "This week");
    await expect(rowsFor(page, lead)).toHaveCount(0);
    await card(page).getByRole("button", { name: "Everyone", exact: true }).click();
    await wholeTab(page, "This week");
    await expect(rowsFor(page, lead)).toHaveCount(1);
    await expect(rowsFor(page, lead)).toContainText(owner.data!.full_name as string);
  });
});
