// Customers in a real browser: spec 14 AC-1, AC-2, AC-5, AC-6, AC-7, AC-8 and AC-14; plan 14 step 8. Tester-owned.
//
// Run-tagged leads ("E2E Test Co <run id> cust <label>") owned by the staff fixture. Set-up goes through the API with the
// staff token; what a test is about goes through the screens. Nothing can be deleted, so the customers stay, named after
// the run. Tax numbers follow the format with invented letters.
//
// Red on the app before 14: there is no "Customers" page, and "Mark won" asks only for a note.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { closeIfOpen, dialog, expectNoSideScroll, toast, type RunLead } from "../helpers/approvals";
import { makeRunLead, priceRows } from "../helpers/proposals";
import { rest, rpcAs, savedAccessToken } from "../helpers/rest";

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("staff") });

const LABELS = ["win", "undo", "old", "more"] as const;
const leads: Partial<Record<(typeof LABELS)[number], RunLead>> = {};
const lead = (k: (typeof LABELS)[number]) => { const l = leads[k]; if (!l) throw new Error("No lead: beforeAll must pass first"); return l; };
let place = { id: "", name: "" };
let customerId = "";

test.beforeAll(async () => {
  const [row] = await priceRows();
  const res = await rest(savedAccessToken("staff"), `locations?select=id,name&id=eq.${row.location_id}`);
  place = (res.body as typeof place[])[0];
  for (const k of LABELS) leads[k] = await makeRunLead(`cust ${k}`, `E2E Customer ${k}`, { location_id: row.location_id, service_codes: [row.service_code], seats: 4 });
});
test.afterAll(async () => { for (const l of Object.values(leads)) await closeIfOpen(l); });

const main = (page: Page) => page.getByRole("main");
const part = (page: Page, name: string) => main(page).getByRole("region", { name, exact: true });
const button = (scoped: Locator, name: string) => scoped.getByRole("button", { name, exact: true });
const h1 = (page: Page, name: string) => main(page).getByRole("heading", { level: 1, name, exact: true });
async function customerOf(l: RunLead): Promise<string> {
  const res = await rest(savedAccessToken("staff"), `lead_customers?select=customer_id&lead_id=eq.${l.id}`);
  const rows = res.body as { customer_id: string }[];
  expect(rows, "the lead has one customer").toHaveLength(1);
  return rows[0].customer_id;
}

test("winning a lead makes the customer, filled in from the lead; companies and contacts are kept on its page", async ({ page }) => {
  const l = lead("win");
  await page.goto(`/leads/${l.id}`);
  await button(main(page), "Won").click();
  const won = dialog(page, "Mark as won");
  await expect(won.getByRole("textbox", { name: /^Customer name/ })).toHaveValue(l.company);
  await expect(won.getByRole("textbox", { name: /^Main contact/ })).toHaveValue(l.contact);
  await expect(button(won, place.name)).toHaveAttribute("aria-pressed", "true");
  await won.getByRole("textbox", { name: /^What did they sign up for/ }).fill("E2E four desks");
  await button(won, "Mark won").click();
  await expect(toast(page, "Lead won")).toBeVisible();
  await main(page).getByRole("link", { name: l.company, exact: true }).click();

  customerId = await customerOf(l);
  await expect(page).toHaveURL(new RegExp(`/customers/${customerId}$`));
  await expect(h1(page, l.company)).toBeVisible();
  await expect(main(page)).toContainText("Provisional: the number is issued when their documents are verified");
  await expect(main(page)).toContainText(place.name);

  await button(part(page, "Companies"), `Edit ${l.company}`).click();
  const company = dialog(page, "Edit company");
  await company.getByRole("combobox", { name: /^Company type/ }).selectOption("llp");
  await company.getByRole("textbox", { name: /^Legal name/ }).fill(`${l.company} LLP`);
  await company.getByRole("textbox", { name: /^LLPIN/ }).fill("E2E");
  await button(company, "Save").click();
  await expect(company).toContainText("That LLPIN doesn't look right.");
  await company.getByRole("textbox", { name: /^LLPIN/ }).fill("");
  await button(company, "Save").click();
  await expect(part(page, "Companies")).toContainText(`${l.company} LLP`);

  await button(part(page, "Contacts"), "Add a contact").click();
  const add = dialog(page, "Add a contact");
  await add.getByRole("textbox", { name: /^Name/ }).fill("E2E Second Contact");
  await add.getByRole("checkbox", { name: "Authorised signatory" }).check();
  await button(add, "Add").click();
  await expect(part(page, "Contacts")).toContainText("E2E Second Contact");
  await button(part(page, "Contacts"), `${l.contact} left the company`).click();
  const left = dialog(page, `${l.contact} left the company`);
  await left.getByRole("combobox", { name: /^New main contact/ }).selectOption({ label: "E2E Second Contact" });
  await button(left, "Save").click();
  await expect(part(page, "Contacts").getByRole("heading", { name: "Left", exact: true })).toBeVisible();
  await expect(part(page, "Contacts").getByRole("listitem").first()).toContainText(/E2E Second Contact.*Main contact/s);
  await expect(part(page, "Leads")).toContainText(l.ref);
  await expect(part(page, "History")).toContainText(`${l.contact} left the company`);
  await expect(part(page, "History")).toContainText("Customer record created");
});

test("an existing client who wants more: the lead is linked, and winning it adds no customer", async ({ page }) => {
  const l = lead("more");
  await page.goto(`/leads/${l.id}`);
  await button(main(page), "Edit lead").click();
  const form = page.getByRole("dialog");
  await button(form, "Existing client wants more").click();
  await form.getByRole("textbox", { name: "Find the customer" }).fill(lead("win").company);
  await form.getByRole("listitem").getByRole("button").filter({ hasText: lead("win").company }).click();
  await button(form, "Save").click();
  await expect(main(page).getByRole("link", { name: lead("win").company, exact: true })).toHaveAttribute("href", `/customers/${customerId}`);

  await button(main(page), "Won").click();
  const won = dialog(page, "Mark as won");
  await expect(won).toContainText(`This is for ${lead("win").company}.`);
  await won.getByRole("textbox", { name: /^What did they sign up for/ }).fill("E2E two more desks");
  await button(won, "Mark won").click();
  await expect(toast(page, "Lead won")).toBeVisible();
  expect(await customerOf(l)).toBe(customerId);
  await page.goto(`/customers/${customerId}`);
  await expect(part(page, "Leads")).toContainText(l.ref);
});

test("a win that didn't go ahead closes the record; winning again opens the same one", async ({ page }) => {
  const l = lead("undo");
  await rpcAs(savedAccessToken("staff"), "win_lead", { p_lead: l.id, p_note: "E2E set-up", p_duplicates_checked: false,
    p_customer: { name: `${l.company} saved`, contact_name: l.contact, company_type: null, location_ids: [place.id] } });
  const id = await customerOf(l);
  await page.goto(`/leads/${l.id}`);
  await button(main(page), "This didn't go ahead").click();
  const undo = dialog(page, "Undo this win");
  await undo.getByRole("textbox", { name: /^Why/ }).fill("E2E backed out");
  await button(undo, "Undo the win").click();
  await expect(toast(page, "Win undone")).toBeVisible();
  await expect(button(main(page), "Won")).toBeVisible();

  await page.goto(`/customers/${id}`);
  await expect(main(page)).toContainText("E2E backed out");
  await expect(part(page, "Leads")).toContainText(l.ref);
  await expect(button(main(page), "Change owner")).toHaveCount(0);

  await part(page, "Leads").getByRole("link").click();
  await button(main(page), "Won").click();
  const won = dialog(page, "Mark as won");
  await expect(won).toContainText("This opens the earlier record again");
  await expect(won.getByRole("textbox", { name: /^Customer name/ })).toHaveValue(`${l.company} saved`);
  await won.getByRole("textbox", { name: /^What did they sign up for/ }).fill("E2E back after all");
  await button(won, "Mark won").click();
  await expect(toast(page, "Lead won")).toBeVisible();
  expect(await customerOf(l)).toBe(id);
});

test("a lead won before customer records existed is listed, and gets one through the same form", async ({ page }) => {
  const l = lead("old");
  await rpcAs(savedAccessToken("staff"), "mark_lead_won", { p_lead: l.id, p_note: "E2E won the old way" });
  await page.goto("/customers");
  const missing = main(page).getByRole("region", { name: /no customer record yet$/ });
  await expect(missing).toContainText(l.ref);
  await expect(missing, "a won lead that has its customer isn't listed").not.toContainText(lead("win").ref);
  await missing.getByRole("link").filter({ hasText: l.ref }).click();
  await button(main(page), "Create customer record").click();
  const sheet = dialog(page, "Create customer record");
  await button(sheet, "Create").click();
  await expect(toast(page, "Customer record created")).toBeVisible();
  await expect(main(page).getByRole("link", { name: l.company, exact: true })).toBeVisible();
  await page.goto("/customers");
  await main(page).getByRole("textbox", { name: "Search customers" }).fill(l.company);
  await expect(main(page).getByRole("heading", { level: 2, name: l.company, exact: true })).toBeVisible();
  await expect(main(page).getByText(l.ref)).toHaveCount(0);
});

for (const width of [390, 360]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 780 }, hasTouch: true });
    test("the list, the customer page and its forms fit", async ({ page }) => {
      await page.goto("/customers");
      await expect(h1(page, "Customers")).toBeVisible();
      await main(page).getByRole("textbox", { name: "Search customers" }).fill(lead("win").company);
      await expect(main(page).getByRole("heading", { level: 2 }).first()).toBeVisible();
      await expectNoSideScroll(page, "Customers");
      await page.goto(`/customers/${customerId}`);
      await expect(part(page, "Contacts")).toContainText("E2E Second Contact");
      await expect(part(page, "History")).toContainText("Customer record created");
      await expectNoSideScroll(page, "Customer page");
      for (const [where, open, title] of [["Companies", "Add a company", "Add a company"], ["Contacts", "Add a contact", "Add a contact"]]) {
        await button(part(page, where), open).click();
        const sheet = dialog(page, title);
        await expect(sheet).toBeVisible();
        expect(await sheet.evaluate((el) => Math.max(...[el, ...el.querySelectorAll("*")].map((x) => x.getBoundingClientRect().right))), `${title} fits`).toBeLessThanOrEqual(width);
        await button(sheet, "Cancel").click();
      }
    });
  });
}
