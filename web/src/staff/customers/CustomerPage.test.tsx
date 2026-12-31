// The customer page: header, legal entities, contacts, leads and history (14 FR-7, FR-8; AC-2, AC-8 to AC-10, AC-14).
// Every row is made up; the tax numbers follow the format with invented letters. Waits are on state.
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://customer-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://customer-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import CustomerPage from "./CustomerPage";
import { todayIST } from "../../shared/format";
import { ALPHA, BETA, CUST, ENT, LOCATIONS, MAIN, NO_ONBOARDING, contactRow, customerRow, entityRow } from "../../fixtures/customers";
import { fakePostgrest, type FakeAnswer, type FakeRow } from "../../fixtures/postgrest";
import { LEAD_ID, PEOPLE, STAFF, SUPER_A, leadRow, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

// The customer check runs 0.4 s after typing stops; a busy machine needs more than the usual 1 s to show it
configure({ asyncUtilTimeout: 4000 });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ENT2 = uid(14102), FIN = uid(14202), GONE = uid(14203);
const PAN = "ZZZZZ0000Z", GSTIN = "34ZZZZZ0000Z1Z5", CIN = "U00000PY2020PTC000000";
type Opts = { customer?: FakeRow | null; entities?: FakeRow[]; contacts?: FakeRow[]; links?: FakeRow[]; leads?: FakeRow[]; events?: FakeRow[]; matches?: unknown[]; save?: () => FakeAnswer; fail?: string };
function page(o: Opts = {}) {
  const down = { broken: o.fail };
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { customer_overview: o.customer === null ? [] : [o.customer ?? customerRow()], legal_entities: o.entities ?? [entityRow()], customer_contacts: o.contacts ?? [contactRow()],
      lead_customers: o.links ?? [], leads: o.leads ?? [], business_events: o.events ?? [], staff_users: PEOPLE as unknown as FakeRow[], locations: LOCATIONS, document_overview: [], settings: [], ...NO_ONBOARDING },
    fail: (r) => (r.path === `/rest/v1/${down.broken}` ? { status: 500, body: { message: "E2E down" } } : undefined),
    rpc: (fn): FakeAnswer => (fn === "find_duplicate_customers" ? { status: 200, body: o.matches ?? [] } : (o.save ?? (() => ({ status: 200, body: null })))()),
  });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<CustomerPage />, { me: STAFF, route: "/customers/:id", path: `/customers/${CUST}` });
  return { down, sent: (fn: string) => fake.requests.filter((r) => r.path === `/rest/v1/rpc/${fn}`).map((r) => r.body as Record<string, unknown>) };
}
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const type = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); });
const region = async (name: string) => within(await screen.findByRole("region", { name }));
/** Opens a sheet and finds its fields by the start of their label */
async function sheet(button: HTMLElement, title: string) {
  await click(button);
  const s = within(screen.getByRole("dialog", { name: title }));
  const start = (l: string) => new RegExp("^" + l.replace(/[()?]/g, "\\$&"));
  return { s, box: (l: string) => s.getByRole("textbox", { name: start(l) }) as HTMLInputElement, pick: (l: string) => s.getByRole("combobox", { name: start(l) }) as HTMLSelectElement,
    btn: (n: string) => s.getByRole("button", { name: n }) as HTMLButtonElement, tick: (n: string | RegExp) => s.getByRole("checkbox", { name: n }) as HTMLInputElement, text: () => textOf(screen.getByRole("dialog", { name: title })) };
}

describe("the header", () => {
  it("shows the name, the provisional number, owner and locations", async () => {
    page();
    await screen.findByRole("heading", { name: "E2E Zeta Works" });
    screen.getByText("Provisional: the number is issued when their documents are verified");
    const text = textOf(document.body);
    expect(text).toContain(STAFF.full_name);
    expect(text).toContain("E2E Alpha");
  });
  it("shows the number once there is one", async () => {
    page({ customer: customerRow({ customer_no: "PBC-00042", state: "customer" }) });
    await screen.findByText("PBC-00042");
    expect(screen.queryByText(/Provisional/)).toBeNull();
  });
  it("name and locations can be changed; the last location stays", async () => {
    const { sent } = page();
    const w = await sheet(await screen.findByRole("button", { name: "Change name or locations" }), "Change name or locations");
    await click(await w.s.findByRole("button", { name: "E2E Alpha" }));
    expect(w.btn("Save").disabled).toBe(true);
    await click(w.btn("E2E Beta"));
    await type(w.box("Customer name"), "E2E Zeta Labs");
    await click(w.btn("Save"));
    await waitFor(() => expect(sent("save_customer")).toEqual([{ p_customer: CUST, p: { name: "E2E Zeta Labs", location_ids: [BETA.id] } }]));
  });
  it("the owner can be changed", async () => {
    const { sent } = page();
    const w = await sheet(await screen.findByRole("button", { name: "Change owner" }), "Change owner");
    await w.s.findByRole("option", { name: SUPER_A.full_name });
    expect(w.btn("Save").disabled).toBe(true);
    await type(w.pick("Owner"), SUPER_A.user_id);
    await click(w.btn("Save"));
    await waitFor(() => expect(sent("set_customer_owner")).toEqual([{ p_customer: CUST, p_owner: SUPER_A.user_id, p_note: "" }]));
  });
  it("a closed customer says why, links to its lead and offers no changes", async () => {
    page({ customer: customerRow({ state: "closed", closed_at: "2026-12-22T05:00:00+00:00", closed_reason: "E2E backed out", source_lead_id: LEAD_ID }), leads: [leadRow({ stage: "in_discussion" }) as unknown as FakeRow] });
    await screen.findByText(/E2E backed out/);
    const leads = await region("Leads");
    expect((await leads.findByRole("link")).getAttribute("href")).toBe(`/leads/${LEAD_ID}`);
    for (const n of [/^Change/, /^Edit/, /^Add/, /Left the company/]) expect(screen.queryByRole("button", { name: n })).toBeNull();
  });
  it("not found", async () => { page({ customer: null }); await screen.findByText("Customer not found"); });
  it("a failed read says so, and can be tried again", async () => {
    const { down } = page({ fail: "customer_overview" });
    await screen.findByText("Couldn't load this customer.");
    down.broken = undefined;
    await click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { name: "E2E Zeta Works" });
  });
  it.each([["legal_entities", "Couldn't load the companies."], ["customer_contacts", "Couldn't load the contacts."], ["lead_customers", "Couldn't load the leads."], ["business_events", "Couldn't load the history."]])("a failed read of %s spoils only its own part", async (table, text) => {
    page({ fail: table });
    await screen.findByText(text);
    screen.getByRole("heading", { name: "E2E Zeta Works" });
  });
});

describe("companies", () => {
  it("shows what is filled in, and what is still missing", async () => {
    page({ entities: [entityRow({ company_type: "private_limited", legal_name: "E2E Zeta Works Pvt Ltd", registration_no: CIN })] });
    const r = await region("Companies");
    await r.findByText("E2E Zeta Works Pvt Ltd");
    r.getByText("Private limited company"); r.getByText(CIN);
    expect(r.getAllByText("Not added").length).toBeGreaterThan(0);
  });
  it("to be registered: the three numbers read \"After registration\", never missing", async () => {
    page({ entities: [entityRow({ company_type: "to_be_registered", intended_form: "llp", proposed_name: "E2E Zeta Futures", udyam: "UDYAM-ZZ-00-0000000", registered_address: "E2E Street" })] });
    const r = await region("Companies");
    await r.findByText("To be registered as: LLP");
    r.getByText("E2E Zeta Futures");
    expect(r.getAllByText("After registration").length).toBe(3);
    expect(r.queryByText("Not added")).toBeNull();
  });
  it("a first legal name needs no reason", async () => {
    const { sent } = page();
    const w = await sheet(await (await region("Companies")).findByRole("button", { name: "Edit E2E Zeta Works" }), "Edit company");
    await type(w.pick("Company type"), "private_limited");
    await type(w.box("Legal name"), "E2E Zeta Works Pvt Ltd");
    await type(w.box("CIN"), CIN);
    await type(w.box("PAN"), PAN);
    await type(w.box("GSTIN"), GSTIN);
    expect(w.s.queryByRole("textbox", { name: /^Reason/ })).toBeNull();
    await click(w.btn("Save"));
    await waitFor(() => expect(sent("save_legal_entity")).toEqual([{ p_id: ENT, p_customer: CUST, p_reason: "", p_duplicates_checked: false,
      p: { company_type: "private_limited", legal_name: "E2E Zeta Works Pvt Ltd", trade_name: "E2E Zeta Works", intended_form: null, proposed_name: "", registration_no: CIN, pan: PAN, gstin: GSTIN, udyam: "",
        registered_address: "", billing_same: true, billing_address: "" } }]));
  });
  it.each([["Legal name", "E2E Other Ltd"], ["CIN", ""], ["PAN", "ZZZZZ0001Z"], ["GSTIN", ""]])("changing a filled-in %s asks for a reason (AC-10)", async (label, value) => {
    const { sent } = page({ entities: [entityRow({ company_type: "private_limited", legal_name: "E2E Zeta Pvt Ltd", registration_no: CIN, pan: PAN, gstin: GSTIN })] });
    const w = await sheet(await (await region("Companies")).findByRole("button", { name: "Edit E2E Zeta Pvt Ltd" }), "Edit company");
    await type(w.box(label), value);
    expect(w.btn("Save").disabled).toBe(true);
    await type(w.box("Reason for the change"), "E2E typed wrong");
    await click(w.btn("Save"));
    await waitFor(() => expect(sent("save_legal_entity")[0]).toMatchObject({ p_reason: "E2E typed wrong" }));
  });
  it("to be registered asks what it will be, and hides the numbers", async () => {
    const { sent } = page({ entities: [entityRow({ company_type: "llp", registration_no: null, pan: null })] });
    const w = await sheet(await (await region("Companies")).findByRole("button", { name: /^Edit/ }), "Edit company");
    expect(w.box("LLPIN")).toBeTruthy();
    await type(w.pick("Company type"), "to_be_registered");
    for (const l of [/^PAN/, /^GSTIN/, /^LLPIN/, /^CIN/]) expect(w.s.queryByRole("textbox", { name: l })).toBeNull();
    expect(w.btn("Save").disabled).toBe(true);
    await type(w.pick("What it will be"), "private_limited");
    await type(w.box("Proposed name"), "E2E Zeta Futures");
    await click(w.btn("Save"));
    await waitFor(() => expect(sent("save_legal_entity")[0]?.p).toMatchObject({ company_type: "to_be_registered", intended_form: "private_limited", proposed_name: "E2E Zeta Futures", registration_no: "", pan: "", gstin: "" }));
  });
  it("a proprietorship isn't asked for a PAN, and none is sent (AC-9)", async () => {
    const { sent } = page();
    const w = await sheet(await (await region("Companies")).findByRole("button", { name: /^Edit/ }), "Edit company");
    await type(w.box("PAN"), PAN);
    await type(w.pick("Company type"), "proprietorship");
    expect(w.s.queryByRole("textbox", { name: /^PAN/ })).toBeNull();
    expect(w.text()).toContain("collected with their documents");
    await click(w.btn("Save"));
    await waitFor(() => expect(sent("save_legal_entity")[0]?.p).toMatchObject({ pan: "" }));
  });
  it("a billing address of its own", async () => {
    const { sent } = page();
    const w = await sheet(await (await region("Companies")).findByRole("button", { name: /^Edit/ }), "Edit company");
    await type(w.box("Registered address"), "E2E Street 1");
    await click(w.tick("Billing address is the same"));
    await type(w.box("Billing address"), "E2E Street 2");
    await click(w.btn("Save"));
    await waitFor(() => expect(sent("save_legal_entity")[0]?.p).toMatchObject({ registered_address: "E2E Street 1", billing_same: false, billing_address: "E2E Street 2" }));
  });
  it("the database's format refusal is shown", async () => {
    page({ save: () => ({ status: 400, body: { code: "42501", details: null, hint: "pan_format", message: "That PAN doesn't look right. It is five letters, four digits and a letter." } }) });
    const w = await sheet(await (await region("Companies")).findByRole("button", { name: /^Edit/ }), "Edit company");
    await type(w.box("PAN"), "E2E");
    await click(w.btn("Save"));
    await w.s.findByText(/That PAN doesn't look right/);
  });
  it("another customer with the same number must be ticked", async () => {
    const { sent } = page({ matches: [{ id: uid(14009), name: "E2E Omega", customer_no: null, owner_name: "E2E Owner", matched_on: "PAN" }] });
    const w = await sheet(await (await region("Companies")).findByRole("button", { name: /^Edit/ }), "Edit company");
    await type(w.box("PAN"), PAN);
    await w.s.findByText("E2E Omega");
    expect(w.btn("Save").disabled).toBe(true);
    await click(w.tick(/different customer/));
    await click(w.btn("Save"));
    await waitFor(() => expect(sent("save_legal_entity")[0]).toMatchObject({ p_duplicates_checked: true }));
    expect(sent("find_duplicate_customers").at(-1)).toMatchObject({ p_pan: PAN, p_companies: [], p_exclude: CUST });
  });
  it("another company can be added, and made the main one", async () => {
    const { sent } = page({ entities: [entityRow(), entityRow({ id: ENT2, is_main: false, legal_name: "E2E Zeta Two LLP", trade_name: "" })] });
    const r = await region("Companies");
    await click(await r.findByRole("button", { name: "Make E2E Zeta Two LLP the main company" }));
    await waitFor(() => expect(sent("set_main_entity")).toEqual([{ p_entity: ENT2 }]));
    const w = await sheet(r.getByRole("button", { name: "Add a company" }), "Add a company");
    expect(w.btn("Add").disabled).toBe(true);
    await type(w.box("Legal name"), "E2E Zeta Three");
    await click(w.btn("Add"));
    await waitFor(() => expect(sent("save_legal_entity")[0]).toMatchObject({ p_id: null, p_customer: CUST, p: { legal_name: "E2E Zeta Three", company_type: null } }));
  });
});

describe("contacts", () => {
  const two = [contactRow(), contactRow({ id: FIN, name: "E2E Finance Person", roles: ["finance"], mobile: "", email: "" })];
  it("added with roles; giving away the main role is said beforehand", async () => {
    const { sent } = page();
    const w = await sheet(await (await region("Contacts")).findByRole("button", { name: "Add a contact" }), "Add a contact");
    await type(w.box("Name"), "E2E New Contact");
    expect(w.btn("Add").disabled).toBe(true);
    await click(w.tick("Finance"));
    await click(w.tick("Main contact"));
    expect(w.text()).toContain("This moves the role from E2E Zeta Person");
    await click(w.btn("Add"));
    await waitFor(() => expect(sent("save_customer_contact")).toEqual([{ p_id: null, p_customer: CUST,
      p: { name: "E2E New Contact", designation: "", mobile: "", whatsapp: "", email: "", roles: ["spoc", "finance"], entity_id: null } }]));
  });
  it("a signatory signs for one of the companies; the only one is picked", async () => {
    const { sent } = page();
    const w = await sheet(await (await region("Contacts")).findByRole("button", { name: "Edit E2E Zeta Person" }), "Edit contact");
    expect(w.tick(/^Main contact/).disabled).toBe(true);
    await click(w.tick("Authorised signatory"));
    expect(w.pick("Signs for").value).toBe(ENT);
    await click(w.btn("Save"));
    await waitFor(() => expect(sent("save_customer_contact")[0]).toMatchObject({ p_id: MAIN, p: { roles: ["spoc", "signatory"], entity_id: ENT } }));
  });
  it("with two companies, it has to be picked", async () => {
    page({ entities: [entityRow(), entityRow({ id: ENT2, is_main: false, legal_name: "E2E Zeta Two LLP" })] });
    const w = await sheet(await (await region("Contacts")).findByRole("button", { name: "Edit E2E Zeta Person" }), "Edit contact");
    await click(w.tick("Authorised signatory"));
    expect(w.btn("Save").disabled).toBe(true);
    await type(w.pick("Signs for"), ENT2);
    expect(w.btn("Save").disabled).toBe(false);
  });
  it("the main contact left: someone takes over (AC-7, AC-8)", async () => {
    const { sent } = page({ contacts: [...two, contactRow({ id: GONE, name: "E2E Gone", roles: ["hr"], left_on: "2026-12-01" })] });
    const w = await sheet(await (await region("Contacts")).findByRole("button", { name: "E2E Zeta Person left the company" }), "E2E Zeta Person left the company");
    const day = w.s.getByLabelText(/^When/) as HTMLInputElement;
    expect([day.value, day.max]).toEqual([todayIST(), todayIST()]);
    expect(w.btn("Save").disabled).toBe(true);
    expect([...w.pick("New main contact").options].map((o) => o.textContent)).toEqual(["Pick someone", "E2E Finance Person"]);
    await type(w.pick("New main contact"), FIN);
    await click(w.btn("Save"));
    await waitFor(() => expect(sent("contact_left")).toEqual([{ p_contact: MAIN, p_left_on: todayIST(), p_note: "", p_new_main: FIN }]));
  });
  it("the only contact can't leave before another is added", async () => {
    page();
    const w = await sheet(await (await region("Contacts")).findByRole("button", { name: "E2E Zeta Person left the company" }), "E2E Zeta Person left the company");
    expect(w.text()).toContain("Add another contact first");
    expect(w.btn("Save").disabled).toBe(true);
  });
  it("someone else left: nobody has to take over", async () => {
    const { sent } = page({ contacts: two });
    const w = await sheet(await (await region("Contacts")).findByRole("button", { name: "E2E Finance Person left the company" }), "E2E Finance Person left the company");
    expect(w.s.queryByRole("combobox")).toBeNull();
    await click(w.btn("Save"));
    await waitFor(() => expect(sent("contact_left")[0]).toMatchObject({ p_contact: FIN, p_new_main: null }));
  });
  it("who left is listed apart, can't be edited, and can come back", async () => {
    const { sent } = page({ contacts: [contactRow(), contactRow({ id: GONE, name: "E2E Gone", roles: ["hr"], left_on: "2026-12-01", left_note: "E2E new job" })] });
    const r = await region("Contacts");
    await r.findByText(/Left on 1 Dec 2026/);
    expect(r.queryByRole("button", { name: "Edit E2E Gone" })).toBeNull();
    await click(r.getByRole("button", { name: "E2E Gone still works there" }));
    await waitFor(() => expect(sent("contact_still_here")).toEqual([{ p_contact: GONE }]));
  });
});

describe("leads and history", () => {
  it("lists the leads that belong to it (AC-2)", async () => {
    page({ links: [{ lead_id: LEAD_ID, customer_id: CUST, how: "expansion" }], leads: [leadRow({ stage: "won", closed_at: "2026-12-20T05:00:00+00:00", contact_name: "E2E Zeta Person" }) as unknown as FakeRow] });
    const link = await (await region("Leads")).findByRole("link");
    expect(link.getAttribute("href")).toBe(`/leads/${LEAD_ID}`);
    expect(textOf(link)).toMatch(/E2E Zeta Person.*Won.*20 Dec 2026/);
  });
  it("tells the history, newest first, with names", async () => {
    const ev = (id: number, type: string, record: string, data: object, day: string): FakeRow => ({ id, type, customer_id: CUST, record_type: "x", record_id: record, actor: STAFF.user_id, data, at: `2026-12-${day}T05:00:00+00:00` });
    page({ contacts: [contactRow(), contactRow({ id: FIN, name: "E2E Finance Person", roles: ["signatory"], entity_id: ENT, left_on: "2026-12-26" })], events: [
      ev(1, "CUSTOMER_CREATED", CUST, {}, "20"), ev(2, "SIGNATORY_ADDED", FIN, { entity_id: ENT }, "21"), ev(3, "CUSTOMER_OWNER_CHANGED", CUST, { from: STAFF.user_id, to: SUPER_A.user_id }, "22"),
      ev(4, "CONTACT_LEFT", FIN, { left_on: "2026-12-26" }, "26"), ev(5, "SOMETHING_NEW", CUST, {}, "27")] });
    const r = await region("History");
    await waitFor(() => expect(r.getAllByRole("listitem").map((li) => textOf(li).split(" · ")[0])).toEqual([
      "Something new", "E2E Finance Person left the company", `Owner changed to ${SUPER_A.full_name}`, "E2E Finance Person signs for E2E Zeta Works", "Customer record created"]));
  });
});

it("the location list keeps a closed location that the customer still has", async () => {
  page({ customer: customerRow({ location_ids: [ALPHA.id, uid(14303)], location_names: ["E2E Alpha", "E2E Shut"] }) });
  const w = await sheet(await screen.findByRole("button", { name: "Change name or locations" }), "Change name or locations");
  expect((await w.s.findByRole("button", { name: "E2E Shut" })).getAttribute("aria-pressed")).toBe("true");
});
