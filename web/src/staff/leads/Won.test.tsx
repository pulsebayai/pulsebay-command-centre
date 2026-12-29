// Winning a lead with its customer, creating one later, and undoing a win (14 FR-1, FR-2, FR-4, FR-5; AC-1 to AC-3, AC-5, AC-6).
// Every row is made up; waits are on state.
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://won-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://won-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import LeadDetail from "./LeadDetail";
import type { Lead } from "./data";
import { addDays, todayIST } from "../../shared/format";
import { ALPHA, BETA, CUST, LOCATIONS, customerRow } from "../../fixtures/customers";
import { fakePostgrest, type FakeAnswer, type FakeRow } from "../../fixtures/postgrest";
import { LEAD_ID, PEOPLE, STAFF, leadRow, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

// The customer check runs 0.4 s after typing stops; a busy machine needs more than the usual 1 s to show it
configure({ asyncUtilTimeout: 4000 });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const NOTE = "What did they sign up for?";
const lead = (over: Partial<Lead> = {}) => leadRow({ contact_name: "E2E Zeta Person", company: "E2E Zeta Works", mobile: "+91 91111 00001", email: "zeta@example.test", location_ids: [ALPHA.id], close_or_extend: false, ...over });
const won = (over: Partial<Lead> = {}) => lead({ stage: "won", is_open: false, won_note: "E2E cabin for 6", next_followup: null, closed_at: "2026-12-20T05:00:00+00:00", ...over });
const MATCH = { id: CUST, name: "E2E Zeta Works", customer_no: "PBC-00042", owner_name: "E2E Owner", matched_on: "mobile, company" };
const ok = (body: unknown = null): FakeAnswer => ({ status: 200, body });
const refuse = (hint: string, message: string): FakeAnswer => ({ status: 400, body: { code: "42501", details: null, hint, message } });

type Opts = { lead: Lead; customers?: FakeRow[]; links?: FakeRow[]; accepted?: { at: string; locations: string[] }; matches?: unknown[] | FakeAnswer; save?: () => FakeAnswer };
function page(o: Opts) {
  const v = uid(6700);
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: {
      lead_overview: [o.lead as unknown as FakeRow], approval_overview: [], lead_extension_state: [], lead_activities: [], staff_users: PEOPLE as unknown as FakeRow[],
      settings: [], ref_items: [], services: [], locations: LOCATIONS, aggregators: [], proposals: [],
      proposal_version_overview: o.accepted ? [{ id: v, proposal_id: uid(6701), ref: "PR-00001", lead_id: LEAD_ID, version_no: 1, status: "accepted", outcome: "accepted", outcome_at: o.accepted.at, created_at: o.accepted.at }] : [],
      proposal_lines: (o.accepted?.locations ?? []).map((l, i) => ({ id: uid(6710 + i), version_id: v, position: i + 1, location_id: l })),
      customer_overview: o.customers ?? [], lead_customers: o.links ?? [],
    },
    rpc: (fn) => fn === "find_duplicate_customers" ? (Array.isArray(o.matches ?? []) ? ok(o.matches ?? []) : o.matches as FakeAnswer) : (o.save ?? ok)(),
  });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<LeadDetail />, { me: STAFF, route: "/leads/:id", path: `/leads/${LEAD_ID}` });
  return { fake, calls: (fn: string) => fake.requests.filter((r) => r.path === `/rest/v1/rpc/${fn}`).map((r) => r.body) };
}
/** Waits for a button to be ready first, as a person would: the form can't be saved while it is still loading */
const click = async (el: HTMLElement) => { await waitFor(() => expect((el as HTMLButtonElement).disabled ?? false).toBe(false)); await act(async () => { fireEvent.click(el); }); };
const type = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); });
async function sheet(button: string, title: string) {
  await click(await screen.findByRole("button", { name: button }));
  const s = within(screen.getByRole("dialog", { name: title }));
  return { s, box: (n: string | RegExp) => s.getByRole("textbox", { name: typeof n === "string" ? new RegExp("^" + n.replace(/[?()]/g, "\\$&")) : n }) as HTMLInputElement,
    btn: (n: string) => s.getByRole("button", { name: n }) as HTMLButtonElement, text: () => textOf(screen.getByRole("dialog", { name: title })) };
}
const pressed = (b: HTMLElement) => b.getAttribute("aria-pressed") === "true";

describe("Mark as won: a new customer", () => {
  it("is filled in from the lead; the note is all there is to type; one call saves it all", async () => {
    const { calls } = page({ lead: lead() });
    const w = await sheet("Won", "Mark as won");
    await waitFor(() => expect(pressed(w.btn("E2E Alpha"))).toBe(true));
    expect([pressed(w.btn("New customer")), w.box("Customer name").value, w.box("Main contact").value]).toEqual([true, "E2E Zeta Works", "E2E Zeta Person"]);
    expect((w.s.getByRole("combobox", { name: /^Company type/ }) as HTMLSelectElement).selectedOptions[0].textContent).toBe("Not known yet");
    expect(w.btn("Mark won").disabled).toBe(true);
    await type(w.box(NOTE), "E2E cabin for 6");
    await click(w.btn("Mark won"));
    await waitFor(() => expect(calls("win_lead")).toEqual([{ p_lead: LEAD_ID, p_note: "E2E cabin for 6", p_duplicates_checked: false,
      p_customer: { name: "E2E Zeta Works", contact_name: "E2E Zeta Person", company_type: null, location_ids: [ALPHA.id] } }]));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("without a company, the customer takes the contact's name", async () => {
    page({ lead: lead({ company: "" }) });
    const w = await sheet("Won", "Mark as won");
    expect(w.box("Customer name").value).toBe("E2E Zeta Person");
  });

  it("the accepted proposal's locations come before the lead's; what staff change is what is sent", async () => {
    const { calls } = page({ lead: lead(), accepted: { at: "2026-12-20T05:00:00+00:00", locations: [BETA.id, BETA.id] } });
    const w = await sheet("Won", "Mark as won");
    await waitFor(() => expect([pressed(w.btn("E2E Alpha")), pressed(w.btn("E2E Beta"))]).toEqual([false, true]));
    await type(w.box(NOTE), "E2E desks");
    await click(w.btn("E2E Alpha"));
    await type(w.box("Customer name"), "E2E Zeta Labs");
    await type(w.s.getByRole("combobox", { name: /^Company type/ }), "llp");
    await click(w.btn("Mark won"));
    await waitFor(() => expect((calls("win_lead")[0] as { p_customer: unknown }).p_customer)
      .toEqual({ name: "E2E Zeta Labs", contact_name: "E2E Zeta Person", company_type: "llp", location_ids: [BETA.id, ALPHA.id] }));
  });

  it.each([["name", "Customer name"], ["main contact", "Main contact"]])("needs a %s", async (_w, label) => {
    page({ lead: lead() });
    const w = await sheet("Won", "Mark as won");
    await type(w.box(NOTE), "E2E desks");
    await waitFor(() => expect(w.btn("Mark won").disabled).toBe(false));
    await type(w.box(label), " ");
    expect(w.btn("Mark won").disabled).toBe(true);
  });

  it("needs a location", async () => {
    page({ lead: lead({ location_ids: [] }) });
    const w = await sheet("Won", "Mark as won");
    await type(w.box(NOTE), "E2E desks");
    expect(w.btn("Mark won").disabled).toBe(true);
    await click(await w.s.findByRole("button", { name: "E2E Beta" }));
    await waitFor(() => expect(w.btn("Mark won").disabled).toBe(false));
  });
});

it("can't be saved while what is already known is still loading", async () => {
  page({ lead: lead() });
  const base = globalThis.fetch;
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  vi.stubGlobal("fetch", (async (...a: Parameters<typeof fetch>) => {
    if (String(a[0] instanceof Request ? a[0].url : a[0]).includes("source_lead_id=eq.")) await held;
    return base(...a);
  }) as typeof fetch);
  const w = await sheet("Won", "Mark as won");
  await type(w.box(NOTE), "E2E desks");
  expect(w.btn("Mark won").disabled).toBe(true);
  await act(async () => { release(); });
  await waitFor(() => expect(w.btn("Mark won").disabled).toBe(false));
});

describe("Mark as won: already a customer? (AC-3)", () => {
  it("a match blocks until it is ticked as a different customer", async () => {
    const { calls } = page({ lead: lead(), matches: [MATCH] });
    const w = await sheet("Won", "Mark as won");
    await type(w.box(NOTE), "E2E desks");
    await w.s.findByText("We may already have this customer");
    expect(w.text()).toContain("PBC-00042");
    expect(w.text()).toContain("same mobile, company");
    expect(w.btn("Mark won").disabled).toBe(true);
    await click(w.s.getByRole("checkbox", { name: "I've checked. This is a different customer." }));
    await click(w.btn("Mark won"));
    await waitFor(() => expect(calls("win_lead")[0]).toMatchObject({ p_duplicates_checked: true, p_customer: { name: "E2E Zeta Works" } }));
    expect(calls("find_duplicate_customers")[0]).toMatchObject({ p_mobile: "+91 91111 00001", p_email: "zeta@example.test", p_companies: ["E2E Zeta Works", "E2E Zeta Works"] });
  });

  it("or used: only that customer is sent", async () => {
    const { calls } = page({ lead: lead(), matches: [MATCH], customers: [customerRow()] });
    const w = await sheet("Won", "Mark as won");
    await type(w.box(NOTE), "E2E desks");
    await w.s.findByText("We may already have this customer");
    await click(w.btn("Use E2E Zeta Works"));
    expect(pressed(w.btn("Existing customer"))).toBe(true);
    await click(w.btn("Mark won"));
    await waitFor(() => expect(calls("win_lead")).toEqual([{ p_lead: LEAD_ID, p_note: "E2E desks", p_customer: { customer_id: CUST }, p_duplicates_checked: false }]));
  });

  it("when the check itself fails, the database's refusal brings up the tick", async () => {
    let n = 0;
    const { calls } = page({ lead: lead(), matches: { status: 500, body: { message: "E2E down" } }, save: () => (n++ ? ok() : refuse("customer_duplicate", "This looks like a customer we already have. Check the matches first.")) });
    const w = await sheet("Won", "Mark as won");
    await type(w.box(NOTE), "E2E desks");
    await click(w.btn("Mark won"));
    await w.s.findByText("This looks like a customer we already have. Check the matches first.");
    expect(w.btn("Mark won").disabled).toBe(true);
    await click(w.s.getByRole("checkbox", { name: "I've checked. This is a different customer." }));
    await click(w.btn("Mark won"));
    await waitFor(() => expect(calls("win_lead")[1]).toMatchObject({ p_duplicates_checked: true }));
  });

  it("an existing customer can be searched for; a closed one isn't offered", async () => {
    const { calls } = page({ lead: lead(), customers: [customerRow(), customerRow({ id: uid(14009), name: "E2E Zeta Closed", state: "closed" })] });
    const w = await sheet("Won", "Mark as won");
    await type(w.box(NOTE), "E2E desks");
    await click(w.btn("Existing customer"));
    expect(w.btn("Mark won").disabled).toBe(true);
    await type(w.s.getByRole("textbox", { name: "Find the customer" }), "zeta");
    await click(await w.s.findByRole("button", { name: /^E2E Zeta Works/ }));
    expect(w.s.queryByRole("button", { name: /Closed/ })).toBeNull();
    await click(w.btn("Mark won"));
    await waitFor(() => expect(calls("win_lead")[0]).toMatchObject({ p_customer: { customer_id: CUST } }));
  });
});

describe("Mark as won: an expansion lead (AC-2)", () => {
  it("linked to a customer: shows who, asks nothing", async () => {
    const { calls } = page({ lead: lead({ kind: "expansion", existing_client: "E2E Zeta Works" }), customers: [customerRow()], links: [{ lead_id: LEAD_ID, customer_id: CUST, how: "expansion" }] });
    const w = await sheet("Won", "Mark as won");
    await w.s.findByText(/This is for/);
    expect(w.s.queryByRole("button", { name: "New customer" })).toBeNull();
    await type(w.box(NOTE), "E2E two more cabins");
    await click(w.btn("Mark won"));
    await waitFor(() => expect(calls("win_lead")).toEqual([{ p_lead: LEAD_ID, p_note: "E2E two more cabins", p_customer: { customer_id: CUST }, p_duplicates_checked: false }]));
  });
});

describe("winning again after an undo (AC-5)", () => {
  const closed = customerRow({ state: "closed", source_lead_id: LEAD_ID, closed_at: "2026-12-22T05:00:00+00:00", closed_reason: "E2E backed out", name: "E2E Zeta Saved", contact_name: "E2E Saved Person", company_type: "llp", location_ids: [BETA.id] });
  it("starts from the closed record, with its locations", async () => {
    const { calls } = page({ lead: lead(), customers: [closed], accepted: { at: "2026-12-20T05:00:00+00:00", locations: [ALPHA.id] } });
    const w = await sheet("Won", "Mark as won");
    await w.s.findByText("This opens the earlier record again, with everything typed in before.");
    await type(w.box(NOTE), "E2E desks");
    await click(w.btn("Mark won"));
    await waitFor(() => expect((calls("win_lead")[0] as { p_customer: unknown }).p_customer).toEqual({ name: "E2E Zeta Saved", contact_name: "E2E Saved Person", company_type: "llp", location_ids: [BETA.id] }));
  });
  it("but with those of a proposal accepted after the undo", async () => {
    page({ lead: lead(), customers: [closed], accepted: { at: "2026-12-23T05:00:00+00:00", locations: [ALPHA.id] } });
    const w = await sheet("Won", "Mark as won");
    await w.s.findByText(/This opens the earlier record again/);
    await waitFor(() => expect([pressed(w.btn("E2E Alpha")), pressed(w.btn("E2E Beta"))]).toEqual([true, false]));
  });
});

describe("a won lead", () => {
  it("links to its customer", async () => {
    page({ lead: won(), customers: [customerRow()], links: [{ lead_id: LEAD_ID, customer_id: CUST, how: "won_new" }] });
    const link = await screen.findByRole("link", { name: "E2E Zeta Works" });
    expect(link.getAttribute("href")).toBe(`/customers/${CUST}`);
    expect(screen.queryByRole("button", { name: "Create customer record" })).toBeNull();
  });

  it("without one: \"Create customer record\" runs the same form (AC-6)", async () => {
    const { calls } = page({ lead: won() });
    const w = await sheet("Create customer record", "Create customer record");
    expect(w.s.queryByRole("textbox", { name: new RegExp(NOTE.replace("?", "\\?")) })).toBeNull();
    await waitFor(() => expect(pressed(w.btn("E2E Alpha"))).toBe(true));
    await click(w.btn("Create"));
    await waitFor(() => expect(calls("create_customer_for_won_lead")).toEqual([{ p_lead: LEAD_ID, p_duplicates_checked: false,
      p_customer: { name: "E2E Zeta Works", contact_name: "E2E Zeta Person", company_type: null, location_ids: [ALPHA.id] } }]));
  });

  it("\"This didn't go ahead\" needs a reason and a date, and says what happens (AC-5)", async () => {
    const { calls } = page({ lead: won(), customers: [customerRow()], links: [{ lead_id: LEAD_ID, customer_id: CUST, how: "won_new" }] });
    const w = await sheet("This didn't go ahead", "Undo this win");
    expect(w.text()).toContain("The lead goes back to In discussion");
    expect(w.btn("Undo the win").disabled).toBe(true);
    await type(w.box("Why"), "E2E backed out");
    await type(w.s.getByLabelText(/^Next follow-up/), addDays(todayIST(), 3));
    await click(w.btn("Undo the win"));
    await waitFor(() => expect(calls("undo_won_lead")).toEqual([{ p_lead: LEAD_ID, p_reason: "E2E backed out", p_next_followup: addDays(todayIST(), 3) }]));
  });

  it("a refusal shows the database's text", async () => {
    page({ lead: won(), save: () => refuse("customer_has_number", "E2E Zeta Works has the customer number PBC-00042, so this win can't be undone.") });
    const w = await sheet("This didn't go ahead", "Undo this win");
    await type(w.box("Why"), "E2E backed out");
    await click(w.btn("Undo the win"));
    await w.s.findByText(/PBC-00042, so this win can't be undone/);
  });
});
