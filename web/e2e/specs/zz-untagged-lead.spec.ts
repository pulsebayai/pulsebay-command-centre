// PROOF BRANCH ONLY (chore/00-docs-skip-proof): S12 run C, never merged.
// Spec 00-sdlc-foundations, Test strategy row 8 "Run scope" (step 10c non-vacuity).
// Tester-owned.
//
// Signed in as E2E Staff (saved sign-in), this spec creates exactly one lead that
// carries NO run tag: company "Untagged Proof Co", made-up mobile "+91 97000 00001"
// (the run tag uses "+91 98…"), no email. The spec itself passes. The run-scope
// teardown (fixtures/run-scope.teardown.ts) must then name it:
//   Run scope: 1 row(s) … leads id=<uuid> ref="LD-…" company="Untagged Proof Co"
// so Playwright exits 1 and the `e2e` job and `all-green` fail. If run C is green,
// the teardown is vacuous.
//
// Duplicate check: find_duplicate_leads matches open or won leads on mobile, email
// or company. No other spec uses a "+91 97" mobile or this company, and there is no
// email, so on CI's fresh stack nothing can match. The first assertion proves it
// (HTTP 200, 0 rows) so a rerun on a reused local stack fails clearly instead.
import { expect, test, type Page } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { selectName } from "../helpers/field";
import { addDays, todayIST } from "../helpers/run-tag";
import { service } from "../helpers/service";

test.use({ storageState: authFile("staff") });

const T = {
  leadsTitle: "Leads",
  newLead: "New lead",
  addLead: "Add lead",
  leadAdded: "Lead added",
  sourceLabel: "Where did it come from?",
  sourceWebsite: "Website",
  dupHeading: "We may already have this lead",
} as const;

const SOURCE_WEBSITE_CODE = "website";
const contact = "Proof Contact";
const company = "Untagged Proof Co";
const mobile = "+91 97000 00001";

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

async function openLeadsWith(column: "mobile" | "company", value: string) {
  const res = await service().from("leads").select("id, ref, stage, company, mobile").eq(column, value).neq("stage", "lost");
  expect(res.status, "the service read answers 200").toBe(200);
  return res.data ?? [];
}

test("an untagged lead is added (run C: the run-scope teardown must name it)", async ({ page }) => {
  expect(await openLeadsWith("mobile", mobile), "no open lead has the proof mobile yet").toHaveLength(0);
  expect(await openLeadsWith("company", company), "no open lead has the proof company yet").toHaveLength(0);

  await page.goto("/leads");
  await expect(page.getByRole("heading", { level: 1, name: T.leadsTitle, exact: true })).toBeVisible();
  await page.getByRole("button", { name: T.newLead, exact: true }).click();
  const sheet = dialog(page, T.newLead);
  await expect(sheet).toBeVisible();
  await sheet.getByLabel(/^Name$/).fill(contact);
  await sheet.getByLabel(/^Company/).fill(company);
  await sheet.getByLabel(/^Mobile$/).fill(mobile);
  const source = sheet.getByRole("combobox", { name: selectName(T.sourceLabel) });
  await source.selectOption({ label: T.sourceWebsite });
  await expect(source).toHaveValue(SOURCE_WEBSITE_CODE);
  await sheet.getByLabel(/^Next follow-up/).fill(addDays(todayIST(), 2));

  const add = sheet.getByRole("button", { name: T.addLead, exact: true });
  await expect(add).toBeEnabled();
  await add.click();

  await expect(page.getByText(T.leadAdded, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/leads\/[0-9a-f-]{36}$/);
  await expect(sheet.getByText(T.dupHeading, { exact: true })).toHaveCount(0);
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const rows = await openLeadsWith("mobile", mobile);
  expect(rows, "exactly one lead with the proof mobile").toHaveLength(1);
  expect(rows[0]).toEqual(expect.objectContaining({ id, company, stage: "new" }));
});
