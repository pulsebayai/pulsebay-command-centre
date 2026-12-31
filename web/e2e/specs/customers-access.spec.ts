// Who can reach customers: spec 14 FR-9, AC-11 and AC-12, with real tokens. Tester-owned.
// One customer made by the staff fixture shows that the landlord's empty answers mean something.
// Red before 14: the relations and functions don't exist, so every read answers 404.
import { expect, test } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { makeRunLead, priceRows } from "../helpers/proposals";
import { expectZeroRows, rest, rpcAs, savedAccessToken } from "../helpers/rest";

const RELATIONS = ["customers", "customer_locations", "legal_entities", "customer_contacts", "lead_customers", "customer_overview"] as const;
const NOBODY = "00000000-0000-4000-8000-000000000000";
let customer = "", name = "";

test.beforeAll(async () => {
  const [row] = await priceRows();
  const l = await makeRunLead("cust access", "E2E Customer access");
  name = l.company;
  await rpcAs(savedAccessToken("staff"), "win_lead", { p_lead: l.id, p_note: "E2E set-up", p_duplicates_checked: false,
    p_customer: { name, contact_name: l.contact, company_type: null, location_ids: [row.location_id] } });
  const res = await rest(savedAccessToken("staff"), `lead_customers?select=customer_id&lead_id=eq.${l.id}`);
  customer = (res.body as { customer_id: string }[])[0].customer_id;
});

for (const relation of RELATIONS) {
  test(`${relation}: staff read it, a landlord gets no row`, async () => {
    const col = relation === "customers" || relation === "customer_overview" ? "id" : "customer_id";
    const mine = await rest(savedAccessToken("staff"), `${relation}?select=*&${col}=eq.${customer}`);
    expect(mine.status).toBe(200);
    expect((mine.body as unknown[]).length, "the staff token sees the row").toBeGreaterThan(0);
    await expectZeroRows(savedAccessToken("landlord"), relation);
  });
}

test("a landlord is refused by the functions", async () => {
  const calls: [string, Record<string, unknown>][] = [
    ["win_lead", { p_lead: NOBODY, p_note: "E2E", p_customer: {}, p_duplicates_checked: true }], ["create_customer_for_won_lead", { p_lead: NOBODY, p_customer: {}, p_duplicates_checked: true }],
    ["undo_won_lead", { p_lead: NOBODY, p_reason: "E2E", p_next_followup: "2099-01-01" }], ["save_customer", { p_customer: customer, p: { name: "E2E taken" } }],
    ["save_customer_contact", { p_id: null, p_customer: customer, p: { name: "E2E taken", roles: ["spoc"] } }],
    ["save_legal_entity", { p_id: null, p_customer: customer, p: { legal_name: "E2E taken" }, p_reason: "", p_duplicates_checked: true }],
  ];
  for (const [fn, args] of calls) {
    const res = await rest(savedAccessToken("landlord"), `rpc/${fn}`, { method: "POST", body: args });
    expect(res.status, `${fn} refuses a landlord`).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(res.body), `${fn} says why`).toContain("Only the Pulsebay team can");
  }
});

test("staff can't write past the functions, nor set a customer number", async () => {
  const token = savedAccessToken("staff");
  for (const [method, body] of [["PATCH", { customer_no: "PBC-99999" }], ["DELETE", undefined]] as const) {
    const res = await rest(token, `customers?id=eq.${customer}`, { method, body });
    expect(res.status, `${method} on customers is refused`).toBe(403);
  }
  const after = await rest(token, `customers?select=name,customer_no&id=eq.${customer}`);
  expect(after.body).toEqual([{ name, customer_no: null }]);
});

test.describe("the landlord's screens", () => {
  test.use({ storageState: authFile("landlord") });
  test("neither address shows a customer", async ({ page }) => {
    await page.goto("/customers");
    const main = page.getByRole("main");
    await expect(main).toContainText("No customers of yours yet");
    await expect(main).toContainText("All (0)");
    await page.goto(`/customers/${customer}`);
    await expect(main).toContainText("Customer not found");
    await expect(main).not.toContainText(name);
  });
});
