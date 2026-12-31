// Settings → Audit log (15 part C: C-1 to C-5). Super admins only. Made-up rows; waits are on state.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://audit-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://audit-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { AuditLogTab } from "./AuditLog";
import { RECORDS } from "./audit-data";
import listed from "../../../../tests/audit-log.sql?raw";
import { ALPHA, BETA, LOCATIONS } from "../../fixtures/customers";
import { fakePostgrest, type FakeRow } from "../../fixtures/postgrest";
import { PEOPLE, STAFF, SUPER_A, SUPER_B, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

let next = 1;
const row = (over: Partial<FakeRow>): FakeRow => ({ id: next++, at: "2026-12-20T05:00:00+00:00", actor: SUPER_A.user_id, action: "update", entity: "leads", entity_id: uid(1), before: null, after: null, reason: null, ip: null, correlation_id: null, ...over });
const PRICE = { id: uid(7), service_code: "cabin", location_id: ALPHA.id, unit: "month", price_paise: 1300000, gst_percent: 18, effective_from: "2026-12-20", effective_to: null, notice_months: 1, created_at: "2026-12-20T05:00:00+00:00", created_by: SUPER_A.user_id };

function open(rows: FakeRow[], o: { broken?: boolean } = {}) {
  const state = { broken: o.broken ?? false };
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { audit_events: rows, staff_users: PEOPLE as unknown as FakeRow[], locations: LOCATIONS, services: [{ code: "cabin", name: "Private cabin", sort: 1, active: true }] },
    fail: (r) => (state.broken && r.path === "/rest/v1/audit_events" ? { status: 500, body: { message: "E2E down" } } : undefined),
    rpc: () => ({ status: 200, body: null }),
  });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<AuditLogTab />, { me: SUPER_A });
  return { fake, rows, state };
}
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const type = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); });
const lines = async () => (await screen.findAllByRole("button", { expanded: false })).map(textOf);
/** Opens the only row and returns its fields as [name, text] */
async function fields(): Promise<[string, string][]> {
  await click(await screen.findByRole("button", { expanded: false }));
  const box = screen.getByRole("button", { expanded: true }).closest("li")!;
  return within(box).getAllByRole("term").map((dt) => [textOf(dt), textOf(dt.nextElementSibling as HTMLElement)]);
}

it("every audited table has a plain name, and no name is left over (C-2)", () => {
  const tables = /-- audited:\s*'([^']+)'/.exec(listed)![1].split(" ");
  expect(Object.keys(RECORDS).sort()).toEqual([...tables].sort());
});

describe("a row (C-1, C-3)", () => {
  it("says who did what to which record, when, and why; newest first", async () => {
    open([
      row({ action: "insert", entity: "tariffs", after: PRICE, reason: "E2E new year prices" }),
      row({ entity: "leads", actor: STAFF.user_id, before: { ref: "LD-00007", stage: "new" }, after: { ref: "LD-00007", stage: "won" }, at: "2026-12-21T19:00:00+00:00" }),
      row({ action: "authenticator_reset", entity: "staff_users", entity_id: STAFF.user_id, reason: "E2E lost phone" }),
      row({ action: "delete", entity: "holidays", actor: null, before: { day: "2027-01-01", name: "E2E New Year" } }),
    ]);
    const l = await lines();
    expect(l).toHaveLength(4);
    expect(l[0]).toMatch(/Removed a holiday.*E2E New Year.*System/);
    expect(l[1]).toMatch(new RegExp(`Reset an authenticator.*${STAFF.full_name}.*${SUPER_A.full_name}.*E2E lost phone`));
    expect(l[2]).toMatch(new RegExp(`Changed a lead.*LD-00007.*${STAFF.full_name}.*22 Dec 2026`)); // 00:30 in India
    await waitFor(async () => expect((await lines())[3]).toMatch(/Added a price.*Private cabin, E2E Alpha.*E2E new year prices/));
  });

  it("a change shows only what changed, before and after, in plain words", async () => {
    open([row({ entity: "tariffs", before: PRICE, after: { ...PRICE, price_paise: 1450050, effective_to: "2027-01-31", location_id: BETA.id, updated_at: "2026-12-21T05:00:00+00:00" } })]);
    await screen.findByText(/Private cabin/);
    expect(await fields()).toEqual([
      ["Location", "Before: E2E AlphaAfter: E2E Beta"], ["Price", "Before: ₹13,000After: ₹14,500.50"], ["Effective to", "Before: NothingAfter: 31 Jan 2027"]]);
  });

  it("an added record shows its filled-in fields; ids become names", async () => {
    open([row({ action: "insert", entity: "customers", after: { id: uid(5), name: "E2E Zeta", customer_no: null, owner_id: STAFF.user_id, closed_at: null, created_at: "2026-12-20T05:00:00+00:00", updated_at: "2026-12-20T05:00:00+00:00" } })]);
    await screen.findByText(/E2E Zeta/);
    expect(await fields()).toEqual([["Name", "E2E Zeta"], ["Owner", STAFF.full_name]]);
  });

  it("lists, yes and no, and stored lists of values are readable", async () => {
    open([row({ entity: "customer_contacts", before: { name: "E2E Person", roles: ["spoc"], active: true, entity_id: null }, after: { name: "E2E Person", roles: ["spoc", "finance"], active: false, entity_id: uid(77) } })]);
    expect(await fields()).toEqual([["Roles", "Before: Main contactAfter: Main contact, Finance"], ["Active", "Before: YesAfter: No"], ["Legal entity", `Before: NothingAfter: Record ${uid(77)}`]]);
  });

  it("a setting is named; its value is shown as saved", async () => {
    open([row({ entity: "settings", entity_id: "followup_days_after_proposal", before: { key: "followup_days_after_proposal", value: [2, 5] }, after: { key: "followup_days_after_proposal", value: [2, 5, 10] } })]);
    expect((await lines())[0]).toContain("Changed a setting");
    expect((await lines())[0]).toContain("Followup days after proposal");
    expect(await fields()).toEqual([["Value", "Before: 2, 5After: 2, 5, 10"]]);
  });

  it("nothing to show says so", async () => {
    open([row({ action: "authenticator_reset", entity: "staff_users", entity_id: STAFF.user_id })]);
    await click(await screen.findByRole("button", { expanded: false }));
    screen.getByText("No field was changed.");
  });
});

describe("filters (C-1)", () => {
  const rows = () => [
    row({ entity: "leads", after: { ref: "LD-1" }, action: "insert", at: "2026-12-01T05:00:00+00:00" }),
    row({ entity: "tariffs", after: PRICE, action: "insert", actor: SUPER_B.user_id, at: "2026-12-10T18:29:00+00:00" }),  // 23:59 on the 10th in India
    row({ entity: "holidays", after: { name: "E2E Day" }, action: "insert", actor: null, at: "2026-12-10T18:31:00+00:00" }),  // 00:01 on the 11th
  ];
  it("by person, the system included", async () => {
    open(rows());
    await screen.findByRole("option", { name: SUPER_B.full_name });
    await type(screen.getByRole("combobox", { name: "Who" }), SUPER_B.user_id);
    await waitFor(async () => expect((await lines()).map((l) => l.slice(0, 13))).toEqual(["Added a price"]));
    await type(screen.getByRole("combobox", { name: "Who" }), "system");
    await waitFor(async () => expect((await lines())[0]).toContain("Added a holiday"));
  });
  it("by kind of record", async () => {
    open(rows());
    await lines();
    await type(screen.getByRole("combobox", { name: "What" }), "leads");
    await waitFor(async () => expect((await lines())[0]).toContain("Added a lead"));
    expect(await lines()).toHaveLength(1);
  });
  it("by day, counted in India", async () => {
    open(rows());
    await lines();
    await type(screen.getByLabelText("From"), "2026-12-10");
    await type(screen.getByLabelText("To"), "2026-12-10");
    await waitFor(async () => expect((await lines()).map((l) => l.slice(0, 13))).toEqual(["Added a price"]));
  });
  it("nothing matches: says so, and the filters can be cleared", async () => {
    open(rows());
    await lines();
    await type(screen.getByRole("combobox", { name: "What" }), "landlords");
    await screen.findByText("Nothing matches these filters");
    await click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(async () => expect(await lines()).toHaveLength(3));
  });
});

it("shows 50 at a time; rows added meanwhile are neither skipped nor shown twice (C-4)", async () => {
  const many = Array.from({ length: 70 }, (_, i) => row({ entity: "holidays", action: "insert", after: { name: `E2E Day ${i}.` } }));
  const { rows } = open(many);
  expect(await lines()).toHaveLength(50);
  rows.push(row({ entity: "holidays", action: "insert", after: { name: "E2E Late." } }));
  await click(screen.getByRole("button", { name: "Show more" }));
  await waitFor(async () => expect(await lines()).toHaveLength(70));
  const names = (await lines()).map((l) => /E2E Day \d+\./.exec(l)![0]);
  expect(new Set(names).size).toBe(70);
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
});

describe("states (C-5)", () => {
  it("empty", async () => { open([]); await screen.findByText("Nothing recorded yet"); });
  it("a failed read says so, and can be tried again", async () => {
    const { state } = open([row({ after: { ref: "LD-1" }, action: "insert" })], { broken: true });
    await screen.findByText("Couldn't load the audit log.");
    state.broken = false;
    await click(screen.getByRole("button", { name: "Try again" }));
    expect(await lines()).toHaveLength(1);
  });
});
