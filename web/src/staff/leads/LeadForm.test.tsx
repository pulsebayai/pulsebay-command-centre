// The lead form and customers (14 FR-2, FR-3; AC-3, AC-13). Every row is made up; waits are on state.
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://leadform-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://leadform-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { LeadForm } from "./LeadForm";
import type { Lead } from "./data";
import { CUST, LOCATIONS, customerRow } from "../../fixtures/customers";
import { fakePostgrest, type FakeAnswer, type FakeRow } from "../../fixtures/postgrest";
import { LEAD_ID, PEOPLE, STAFF, leadRow, renderSignedIn, uid } from "../../fixtures/signed-in";

// The customer check runs 0.4 s after typing stops; a busy machine needs more than the usual 1 s to show it
configure({ asyncUtilTimeout: 4000 });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const OTHER = uid(14005);
const MATCH = { id: CUST, name: "E2E Zeta Works", customer_no: null, owner_name: "E2E Owner", matched_on: "mobile" };
function form(o: { lead?: Lead; links?: FakeRow[]; matches?: unknown[]; failLinks?: boolean } = {}) {
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { ref_items: [{ id: uid(1), list: "lead_source", code: "website", label: "Website", active: true, needs_detail: false, detail_hint: "", sort: 1 }], aggregators: [], services: [],
      locations: LOCATIONS, staff_users: PEOPLE as unknown as FakeRow[], lead_customers: o.links ?? [],
      customer_overview: [customerRow(), customerRow({ id: OTHER, name: "E2E Omega Labs", search_text: "omega" })] },
    fail: (r) => (o.failLinks && r.path === "/rest/v1/lead_customers" ? { status: 500, body: { message: "E2E down" } } : undefined),
    rpc: (fn): FakeAnswer => ({ status: 200, body: fn === "find_duplicate_customers" ? o.matches ?? [] : fn === "find_duplicate_leads" ? [] : LEAD_ID }),
  });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<LeadForm lead={o.lead ?? null} onClose={() => {}} />, { me: STAFF });
  const s = within(screen.getByRole("dialog"));
  return { s, fake, sent: (fn: string) => fake.requests.filter((r) => r.path === `/rest/v1/rpc/${fn}`).map((r) => r.body as Record<string, unknown>) };
}
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const type = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); });
type S = ReturnType<typeof form>["s"];
async function fill(s: S) {
  await type(s.getByRole("textbox", { name: "Name" }), "E2E New Person");
  await waitFor(() => expect(s.getByRole("option", { name: "Website" })).toBeTruthy());
  await type(s.getByRole("combobox", { name: "Where did it come from?" }), "website");
}
const btn = (s: S, name: string | RegExp) => s.getByRole("button", { name }) as HTMLButtonElement;

describe("a new lead", () => {
  it("a new enquiry says nothing about a customer (AC-13)", async () => {
    const { s, sent } = form();
    await fill(s);
    await click(btn(s, "Add lead"));
    await waitFor(() => expect(sent("create_lead").length).toBe(1));
    expect(sent("create_lead")[0].p).not.toHaveProperty("customer_id");
  });

  it("an existing client is picked from the customers", async () => {
    const { s, sent } = form();
    await fill(s);
    await click(btn(s, "Existing client wants more"));
    expect(btn(s, "Add lead").disabled).toBe(true);
    await type(s.getByRole("textbox", { name: "Find the customer" }), "omega");
    await click(await s.findByRole("button", { name: /^E2E Omega Labs/ }));
    await click(btn(s, "Add lead"));
    await waitFor(() => expect(sent("create_lead")[0]?.p).toMatchObject({ kind: "expansion", customer_id: OTHER, existing_client: "E2E Omega Labs" }));
  });

  it("or typed in when they aren't in Command Centre yet", async () => {
    const { s, sent } = form();
    await fill(s);
    await click(btn(s, "Existing client wants more"));
    await click(btn(s, "They aren't in the list"));
    await type(s.getByRole("textbox", { name: /^Which client/ }), "E2E Someone");
    await click(btn(s, "Add lead"));
    await waitFor(() => expect(sent("create_lead")[0]?.p).toMatchObject({ kind: "expansion", customer_id: null, existing_client: "E2E Someone" }));
  });

  it("someone who is already a customer: \"It's for this customer\" makes it an expansion for them", async () => {
    const { s, sent } = form({ matches: [MATCH] });
    await fill(s);
    await type(s.getByRole("textbox", { name: "Mobile" }), "9111100001");
    await s.findByText("They may already be a customer");
    expect(btn(s, "Add lead").disabled).toBe(true);
    await click(btn(s, "It's for E2E Zeta Works"));
    expect(btn(s, "Existing client wants more").getAttribute("aria-pressed")).toBe("true");
    await click(btn(s, "Add lead"));
    await waitFor(() => expect(sent("create_lead")[0]?.p).toMatchObject({ kind: "expansion", customer_id: CUST }));
    expect(sent("find_duplicate_customers").at(-1)).toMatchObject({ p_mobile: "9111100001" });
  });

  it("or ticked as a different enquiry", async () => {
    const { s, sent } = form({ matches: [MATCH] });
    await fill(s);
    await type(s.getByRole("textbox", { name: "Mobile" }), "9111100001");
    await click(await s.findByRole("checkbox", { name: /different enquiry/ }));
    await click(btn(s, "Add lead"));
    await waitFor(() => expect(sent("create_lead")[0]).toMatchObject({ p_duplicates_checked: true, p: { kind: "new" } }));
  });
});

describe("editing an expansion lead", () => {
  const lead = leadRow({ kind: "expansion", existing_client: "E2E Zeta Works" });
  it("shows the linked customer, which can be changed", async () => {
    const { s, sent } = form({ lead, links: [{ lead_id: LEAD_ID, customer_id: CUST, how: "expansion" }] });
    await s.findByText("E2E Zeta Works");
    await waitFor(() => expect(s.getByRole("option", { name: "Website" })).toBeTruthy());
    await click(btn(s, "Change customer"));
    await type(s.getByRole("textbox", { name: "Find the customer" }), "omega");
    await click(await s.findByRole("button", { name: /^E2E Omega Labs/ }));
    await click(btn(s, "Save"));
    await waitFor(() => expect(sent("update_lead")[0]?.p).toMatchObject({ customer_id: OTHER }));
  });

  it("a typed-in client stays typed in", async () => {
    const { s, sent } = form({ lead: { ...lead, existing_client: "E2E Typed" } });
    await waitFor(() => expect((s.getByRole("textbox", { name: /^Which client/ }) as HTMLInputElement).value).toBe("E2E Typed"));
    await click(btn(s, "Save"));
    await waitFor(() => expect(sent("update_lead")[0]?.p).toMatchObject({ customer_id: null, existing_client: "E2E Typed" }));
  });

  it("when the link can't be read, saving leaves it alone", async () => {
    const { s, sent } = form({ lead, failLinks: true });
    await s.findByText("Couldn't load which customer this is for. Saving won't change it.");
    await click(btn(s, "Save"));
    await waitFor(() => expect(sent("update_lead").length).toBe(1));
    expect(sent("update_lead")[0].p).not.toHaveProperty("customer_id");
  });

  it("back to New enquiry: says that the link goes (AC-13)", async () => {
    const { s, sent } = form({ lead, links: [{ lead_id: LEAD_ID, customer_id: CUST, how: "expansion" }] });
    await s.findByText("E2E Zeta Works");
    await click(btn(s, "New enquiry"));
    expect(s.getByText("This lead will no longer be linked to E2E Zeta Works.")).toBeTruthy();
    await click(btn(s, "Save"));
    await waitFor(() => expect(sent("update_lead")[0]?.p).toMatchObject({ kind: "new" }));
  });

  it("on a won lead the link stays, so nothing says that it goes (AC-13)", async () => {
    const { s } = form({ lead: { ...lead, stage: "won", is_open: false }, links: [{ lead_id: LEAD_ID, customer_id: CUST, how: "expansion" }] });
    await s.findByText("E2E Zeta Works");
    await click(btn(s, "New enquiry"));
    expect(s.queryByText(/will no longer be linked/)).toBeNull();
  });
});
