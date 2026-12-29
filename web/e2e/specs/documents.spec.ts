// Customer documents in a real browser: spec 16 AC-1, AC-3 to AC-9, AC-13, AC-17; plan 16 step 6. Tester-owned.
//
// Only on the local stack: the real `files` function talks to a small stand-in for Amazon S3 (tests/tools/fixtures/fake-s3.mjs),
// which playwright.config.ts starts. A file with MADE-UP VIRUS in it is "infected". Hosted runs get rows of their own against the
// real test bucket (plan 16 step 12). Every file here is a few made-up bytes.
// Files can be turned on only for a hosted project, so the screen is refused here, and the test then turns them on with a made-up
// project address. The timed jobs call that address, which doesn't exist.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { closeIfOpen, dialog, expectAllTouchTargets, expectNoSideScroll, toast, type RunLead } from "../helpers/approvals";
import { e2eTarget } from "../helpers/env";
import { makeRunLead, priceRows } from "../helpers/proposals";
import { expectZeroRows, rest, rpcAs, savedAccessToken } from "../helpers/rest";
import { pageAccessToken, signInFresh } from "../helpers/signin";

test.describe.configure({ mode: "serial" });
test.skip(e2eTarget() !== "local", "needs the stand-in S3, which only the local stack has");

let lead: RunLead | null = null;
let customer = "";
const pdf = (words: string) => ({ name: `E2E ${words}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.7 E2E SPECIMEN ${words}`) });

test.beforeAll(async () => {
  const [row] = await priceRows();
  lead = await makeRunLead("cust docs", "E2E Documents");
  const staff = savedAccessToken("staff");
  await rpcAs(staff, "win_lead", { p_lead: lead.id, p_note: "E2E set-up", p_duplicates_checked: false,
    p_customer: { name: lead.company, contact_name: lead.contact, company_type: "private_limited", location_ids: [row.location_id] } });
  const res = await rest(staff, `lead_customers?select=customer_id&lead_id=eq.${lead.id}`);
  customer = (res.body as { customer_id: string }[])[0].customer_id;
});
test.afterAll(async () => { await closeIfOpen(lead); });

const card = (page: Page) => page.getByRole("main").getByRole("region", { name: "Documents", exact: true });
const button = (scoped: Locator, name: string) => scoped.getByRole("button", { name, exact: true });
async function add(page: Page, kind: string, file: ReturnType<typeof pdf>) {
  await button(card(page), "Add a document").click();
  const sheet = dialog(page, "Add a document");
  await sheet.getByRole("combobox", { name: /^What is it/ }).selectOption({ label: kind });
  await sheet.getByLabel(/^File/).setInputFiles(file);
  await button(sheet, "Add").click();
  await expect(sheet).toBeHidden();
}
const item = (page: Page, kind: string) => card(page).getByRole("listitem").filter({ hasText: kind });

test("off: the customer page says so; only a hosted project can have files", async ({ page }) => {
  await signInFresh(page, "super");
  await page.goto(`/customers/${customer}`);
  await expect(card(page)).toContainText("Documents can't be added yet.");
  await expect(card(page).getByRole("button")).toHaveCount(0);

  await page.goto("/settings/customer-files");
  await button(page.getByRole("main"), "Turn on").click();
  const sheet = dialog(page, "Turn on customer files");
  await sheet.getByRole("textbox", { name: /^Reason/ }).fill("E2E switch");
  await button(sheet, "Turn on").click();
  await expect(sheet).toContainText("Files can only be kept by a hosted Supabase project.");
  await rpcAs(await pageAccessToken(page), "set_files_mode", { p_mode: "test", p_project_url: "https://aaaaaaaaaaaaaaaaaaaa.supabase.co", p_reason: "E2E local run" });
  await page.reload();
  await expect(button(page.getByRole("main"), "Turn off")).toBeVisible();
});

test.describe("staff", () => {
  test.use({ storageState: authFile("staff") });
  test("a file is uploaded, scanned, and waits for review; one with a virus is refused", async ({ page }) => {
    await page.goto(`/customers/${customer}`);
    await add(page, "GST certificate", pdf("first"));
    await expect(item(page, "GST certificate")).toContainText("Waiting for review", { timeout: 20_000 });
    await expect(item(page, "GST certificate")).toContainText("E2E first.pdf");
    await add(page, "Udyam certificate", pdf("MADE-UP VIRUS"));
    await expect(item(page, "Udyam certificate")).toContainText("Not accepted: a virus was found", { timeout: 20_000 });
    await expect(card(page)).toContainText("Only a KYC verifier or a super admin can open and review documents.");
    await expect(card(page).getByRole("button", { name: /^(Open|Accept|Reject|Who)/ })).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoSideScroll(page, "the customer page with documents");
    await button(card(page), "Add a document").click();
    const sheet = dialog(page, "Add a document");
    await expectNoSideScroll(page, "the Add a document sheet");
    await expectAllTouchTargets(page, sheet, "the Add a document sheet", ["Add", "Cancel", "Close"]);
  });
});

test("a super admin opens, accepts and rejects; what was opened is recorded", async ({ page, context }) => {
  await signInFresh(page, "super");
  await page.goto(`/customers/${customer}`);
  await button(card(page), "Open GST certificate").click();
  const open = dialog(page, "Open: GST certificate");
  await button(open, "Verification").click();
  const tab = context.waitForEvent("page");
  const [asked] = await Promise.all([page.waitForResponse((r) => r.url().endsWith("/functions/v1/files") && r.request().postData()?.includes('"open"') === true), button(open, "Open").click()]);
  await tab;
  const { url } = await asked.json() as { url: string };
  expect(new URL(url).searchParams.get("X-Amz-Expires"), "the link lasts a minute").toBe("60");
  const file = await fetch(url);
  expect(await file.text()).toBe(pdf("first").buffer.toString());
  expect(file.headers.get("content-type")).toBe("application/pdf");
  await expect(open).toBeHidden();

  await button(card(page), "Accept GST certificate").click();
  await button(dialog(page, "Accept: GST certificate"), "Accept").click();
  await expect(toast(page, "Document accepted")).toBeVisible();
  await expect(item(page, "GST certificate").getByText("Accepted", { exact: true })).toBeVisible({ timeout: 20_000 });

  await button(card(page), "Add a new version of GST certificate").click();
  const next = dialog(page, "New version: GST certificate");
  await next.getByLabel(/^File/).setInputFiles(pdf("second"));
  await button(next, "Add").click();
  await expect(next).toBeHidden();
  await item(page, "GST certificate").getByText("Other versions (1)").click();
  await expect(item(page, "GST certificate")).toContainText("Waiting for review", { timeout: 20_000 });
  await button(card(page), "Reject version 2 of GST certificate").click();
  const no = dialog(page, "Reject: GST certificate");
  await no.getByRole("textbox", { name: /^Reason/ }).fill("E2E page 2 is missing");
  await button(no, "Reject").click();
  await expect(item(page, "GST certificate")).toContainText("E2E page 2 is missing");

  await button(card(page), "Who opened GST certificate").click();
  await expect(dialog(page, "Who opened: GST certificate, version 1")).toContainText("E2E Super opened it");
  await button(dialog(page, "Who opened: GST certificate, version 1"), "Close").click();
  await expect(page.getByRole("main").getByRole("region", { name: "History" })).toContainText("Document rejected: GST certificate, version 2");
});

test("a landlord gets no document, staff no record of who opened one, and nobody the S3 details", async () => {
  for (const t of ["documents", "document_overview", "document_access"]) await expectZeroRows(savedAccessToken("landlord"), t);
  await expectZeroRows(savedAccessToken("staff"), "document_access");
  for (const who of ["super", "staff", "landlord"] as const) expect((await rest(savedAccessToken(who), "document_files?select=*")).status, `${who} on document_files`).toBe(403);
  const res = await fetch(`${process.env.E2E_SUPABASE_URL}/functions/v1/files`, { method: "POST", headers: { apikey: process.env.E2E_ANON_KEY!, Authorization: `Bearer ${savedAccessToken("landlord")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "start", customer, entity: customer, kind: "gst", replaces: null, file_name: "x.pdf", type: "application/pdf", size: 9 }) });
  expect(res.status, "a landlord can't start an upload").toBeGreaterThanOrEqual(400);
  expect(res.status).toBeLessThan(500);
});
