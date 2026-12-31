// Onboarding and verification in a real browser: spec 17 AC-5a, AC-13, AC-15, AC-17; plan 17 step 10. Tester-owned.
//
// Two customers. The first sends every paper, and a super admin checks them and issues its number. The second gets its number
// through an approved exception. The staff fixture isn't a KYC verifier, so it adds papers and can't open or check one.
// Local stack only, with the stand-in for Amazon S3 (see documents.spec.ts, which also turns files on). Every file is a few made-up
// bytes marked as a specimen; nothing here is, or looks like, a real identity document or number.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { closeIfOpen, dialog, expectAllTouchTargets, expectNoSideScroll, toast, type RunLead } from "../helpers/approvals";
import { e2eTarget } from "../helpers/env";
import { makeRunLead, priceRows } from "../helpers/proposals";
import { expectZeroRows, rest, rpcAs, savedAccessToken } from "../helpers/rest";
import { addDays, todayIST } from "../helpers/run-tag";
import { pageAccessToken, signInFresh } from "../helpers/signin";

test.describe.configure({ mode: "serial" });
test.skip(e2eTarget() !== "local", "needs the stand-in S3, which only the local stack has");

type Made = { lead: RunLead; customer: string; entity: string; signer: string };
let first: Made, second: Made;
const pdf = (words: string) => ({ name: `E2E ${words}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.7 SPECIMEN, NOT A REAL DOCUMENT ${words}`) });
const get = async <T>(path: string) => { const r = await rest(savedAccessToken("staff"), path); expect(r.status, path).toBe(200); return r.body as T[]; };

async function made(suffix: string, contact: string, type: string): Promise<Made> {
  const staff = savedAccessToken("staff");
  const [row] = await priceRows();
  const lead = await makeRunLead(suffix, contact);
  await rpcAs(staff, "win_lead", { p_lead: lead.id, p_note: "E2E set-up", p_duplicates_checked: false,
    p_customer: { name: lead.company, contact_name: lead.contact, company_type: type, location_ids: [row.location_id] } });
  const customer = (await get<{ customer_id: string }>(`lead_customers?select=customer_id&lead_id=eq.${lead.id}`))[0].customer_id;
  const entity = (await get<{ id: string }>(`legal_entities?select=id&customer_id=eq.${customer}`))[0].id;
  const signer = `${contact} Signer`;
  await rpcAs(staff, "save_customer_contact", { p_id: null, p_customer: customer, p: { name: signer, email: `signer-${lead.ref.toLowerCase()}@example.test`, roles: ["signatory"], entity_id: entity } });
  return { lead, customer, entity, signer };
}
test.beforeAll(async () => {
  first = await made("onb papers", "E2E Papers", "proprietorship");
  second = await made("onb exception", "E2E Exception", "private_limited");
});
test.afterAll(async () => { for (const m of [first, second]) await closeIfOpen(m?.lead ?? null); });

const main = (page: Page) => page.getByRole("main");
const card = (page: Page) => main(page).getByRole("region", { name: "Onboarding", exact: true });
const papers = (page: Page) => main(page).getByRole("region", { name: "Documents", exact: true });
const button = (scope: Locator, name: string) => scope.getByRole("button", { name, exact: true });
const open = async (page: Page, m: Made) => { await page.goto(`/customers/${m.customer}`); await expect(card(page).getByRole("listitem").first()).toBeVisible(); };

test("files are on, for made-up documents", async ({ page }) => {
  const [mode] = await get<{ value: unknown }>("settings?select=value&key=eq.files_mode");
  if (JSON.stringify(mode?.value).includes("test")) return;
  await signInFresh(page, "super");
  await rpcAs(await pageAccessToken(page), "set_files_mode", { p_mode: "test", p_project_url: "https://aaaaaaaaaaaaaaaaaaaa.supabase.co", p_reason: "E2E local run" });
});

test.describe("staff", () => {
  test.use({ storageState: authFile("staff") });

  test("fill in the details, add each paper, and can't check them", async ({ page }) => {
    await open(page, first);
    await expect(card(page)).toContainText("Not started");
    await expect(card(page).getByRole("button", { name: /not applicable|^Verify/ }), "only for verifiers").toHaveCount(0);

    await button(card(page), "Fill in Company details").click();
    const details = page.getByRole("dialog");
    await details.getByLabel(/^(Legal|Business|Registered) name|^Name/).first().fill(first.lead.company);
    await details.getByLabel(/^Registered address/).fill("1 Made-up Street, Example Town 000000");
    await button(details, "Save").click();
    await expect(details).toBeHidden();
    await expect(card(page).getByRole("listitem").filter({ hasText: "Company details" })).toContainText("Filled in");

    await button(card(page), "Add Proprietor's PAN").click();
    const pan = page.getByRole("dialog");
    await expect(pan.getByRole("combobox", { name: /^Whose is it/ }).locator("option:checked"), "the only signatory is picked").toHaveText(first.signer);
    await pan.getByLabel(/^File/).setInputFiles(pdf("pan"));
    await pan.getByRole("checkbox", { name: `${first.signer} gave this to us for this purpose.` }).check();
    await button(pan, "Add").click();
    await expect(pan).toBeHidden();

    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoSideScroll(page, "the customer page with the checklist");
    await button(card(page), `Add Signatory's ID of ${first.signer}`).click();
    const id = dialog(page, `Add: Signatory's ID of ${first.signer}`);
    await id.getByLabel(/^File/).setInputFiles(pdf("masked id"));
    await id.getByRole("checkbox", { name: /gave this to us/ }).check();
    await expect(button(id, "Add"), "which ID is it?").toBeDisabled();
    await button(id, "Masked Aadhaar").click();
    await expect(button(id, "Add"), "is it masked?").toBeDisabled();
    await id.getByRole("checkbox", { name: "This copy is masked: only the last 4 digits show." }).check();
    await expectNoSideScroll(page, "the sheet for a person's paper");
    await expectAllTouchTargets(page, id, "the sheet for a person's paper", ["Add", "Cancel", "Close"]);
    await button(id, "Add").click();
    await expect(id).toBeHidden();

    await expect(papers(page).getByText("Waiting for review")).toHaveCount(2, { timeout: 30_000 });
    await expect(card(page)).toContainText("Under verification", { timeout: 20_000 });
    await expect(papers(page).getByRole("button", { name: /^(Open|Accept|Reject|Who)/ }), "not a KYC verifier").toHaveCount(0);
  });

  test("ask for an exception, every open item with a reason, a person and a date", async ({ page }) => {
    await open(page, second);
    await button(card(page), "Ask for an exception").click();
    const sheet = dialog(page, "Ask for an exception");
    const items = sheet.getByRole("group");
    const due = addDays(todayIST(), 14);
    const n = await items.count();
    expect(n, "details, certificate, PAN, ID and signing authority").toBe(5);
    for (let i = 0; i < n; i++) {
      await items.nth(i).getByLabel(/^Reason/).fill(`E2E reason ${i + 1}`);
      await items.nth(i).getByRole("combobox", { name: /^Who gets it/ }).selectOption({ index: 1 });
      await items.nth(i).getByLabel(/^By when/).fill(due);
    }
    await button(sheet, "Send for approval").click();
    await expect(sheet).toBeHidden();
    await expect(card(page)).toContainText("It waits for a super admin.");
    expect((await get<{ customer_no: string | null }>(`customers?select=customer_no&id=eq.${second.customer}`))[0].customer_no, "no number yet").toBeNull();
  });
});

test("a super admin checks the papers and issues the number, then approves the exception", async ({ page }) => {
  await signInFresh(page, "super");
  await open(page, first);
  await button(papers(page), "Accept Proprietor's PAN of " + first.signer).click();
  const pan = page.getByRole("dialog");
  await expect(button(pan, "Accept")).toBeDisabled();
  await pan.getByRole("checkbox", { name: `The name on it matches ${first.signer}.` }).check();
  await button(pan, "Accept").click();
  await expect(pan).toBeHidden();
  await button(papers(page), "Accept Signatory's ID of " + first.signer).click();
  const id = page.getByRole("dialog");
  await id.getByRole("checkbox", { name: /^The name on it matches/ }).check();
  await expect(button(id, "Accept"), "is it masked?").toBeDisabled();
  await id.getByRole("checkbox", { name: "I checked that only the last 4 digits show." }).check();
  await button(id, "Accept").click();
  await expect(id).toBeHidden();

  await expect(card(page)).toContainText("Ready to verify", { timeout: 30_000 });
  await button(card(page), "Verify and issue the number").click();
  const verify = dialog(page, `Verify ${first.lead.company}`);
  await button(verify, "Verify and issue the number").click();
  await expect(verify).toBeHidden();
  await expect(card(page)).toContainText("Verified by E2E Super");
  const number = (await get<{ customer_no: string }>(`customers?select=customer_no&id=eq.${first.customer}`))[0].customer_no;
  expect(number).toMatch(/^PBC-\d{5}$/);
  await expect(main(page)).toContainText(number);

  // FR-4b: it shows the full number after all. The file goes, the item is open again, and the number stays
  await button(papers(page), "Remove Signatory's ID of " + first.signer).click();
  const remove = page.getByRole("dialog");
  await remove.getByRole("checkbox", { name: "It shows a full Aadhaar number." }).check();
  await remove.getByLabel(/^Reason/).fill("E2E seen after accepting");
  await button(remove, "Remove").click();
  await expect(remove).toBeHidden();
  await expect(papers(page)).toContainText("It shows a full Aadhaar number. E2E seen after accepting");
  await expect(card(page).getByRole("listitem").filter({ hasText: "Signatory's ID" })).toContainText("Rejected");
  await expect(main(page)).toContainText(number);

  await page.goto("/approvals");
  const request = main(page).locator("section").filter({ has: page.getByRole("link", { name: second.lead.company, exact: true }) });
  await expect(request).toContainText("Incorporation certificate");
  await expect(request).toContainText(`Signatory's ID of ${second.signer}`);
  await button(request, "Approve").click();
  const sheet = dialog(page, "Approve request");
  await sheet.getByRole("textbox").fill("E2E the papers are on their way");
  await button(sheet, "Approve").click();
  await expect(toast(page, `Approved. ${second.lead.company} has its customer number now.`)).toBeVisible();
  const next = (await get<{ customer_no: string }>(`customers?select=customer_no&id=eq.${second.customer}`))[0].customer_no;
  expect(Number(next.slice(4)), "the next number, with no gap").toBe(Number(number.slice(4)) + 1);

  await open(page, second);
  await expect(card(page)).toContainText("Verified with exceptions");
  await page.goto("/customers");
  await main(page).getByRole("button", { name: /^All/ }).click();
  await main(page).getByRole("combobox", { name: "Onboarding", exact: true }).selectOption({ label: "Verified with exceptions" });
  await expect(main(page)).toContainText(second.lead.company);
  await expect(main(page)).not.toContainText(first.lead.company);
});

test("a landlord reads nothing about onboarding, and staff can't verify or approve through the API", async () => {
  for (const t of ["customer_checklist", "customer_onboarding", "customer_references", "customer_verifications", "kyc_exceptions", "checklist_marks"]) await expectZeroRows(savedAccessToken("landlord"), t);
  for (const [who, fn, args] of [
    ["staff", "verify_customer", { p_customer: second.customer }], ["landlord", "verify_customer", { p_customer: second.customer }],
    ["landlord", "request_kyc_exceptions", { p_customer: second.customer, p_items: [] }], ["staff", "set_onboarding_policy", { p_address_proof: "never", p_reference: "never", p_reason: "E2E" }],
  ] as const) {
    const res = await rest(savedAccessToken(who), `rpc/${fn}`, { method: "POST", body: args });
    expect(res.status, `${who}: ${fn}`).toBeGreaterThanOrEqual(400);
    expect(res.status, `${who}: ${fn}`).toBeLessThan(500);
  }
});
