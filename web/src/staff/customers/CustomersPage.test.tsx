// The Customers page (14 FR-4, FR-6; AC-6, AC-14). Every row is made up; waits are on state.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://customers-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://customers-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import CustomersPage from "./CustomersPage";
import { ALPHA, BETA, customerRow, onboardingRow } from "../../fixtures/customers";
import { fakePostgrest, type FakeOptions, type FakeRow } from "../../fixtures/postgrest";
import { STAFF, STAFF_TWO, leadRow, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const MINE = customerRow();
const NUMBERED = customerRow({ id: uid(14002), name: "E2E Omega Labs", customer_no: "PBC-00042", state: "customer", owner_id: STAFF_TWO.user_id, owner_name: STAFF_TWO.full_name,
  legal_name: "E2E Omega Holdings Private Limited", trade_name: "Omegatrade", contact_name: "E2E Olga", contact_mobile: "9222200002", contact_email: "olga@example.test",
  location_ids: [ALPHA.id, BETA.id], location_names: [ALPHA.name, BETA.name], search_text: "E2E Omega Holdings Private Limited Omegatrade E2E Olga 9222200002 olga@example.test E2E Quiet Second 93333 00003 second@example.test" });
const CLOSED = customerRow({ id: uid(14003), name: "E2E Gone Ltd", state: "closed", closed_at: "2026-12-20T05:00:00+00:00", closed_by: STAFF.user_id, closed_reason: "E2E backed out", search_text: "gone" });

function page(customers: FakeRow[], more: Partial<FakeOptions> & { won?: FakeRow[]; onboarding?: FakeRow[] } = {}) {
  const fake = fakePostgrest({ url: SUPABASE_URL, tables: { customer_overview: customers, leads: more.won ?? [], customer_onboarding: more.onboarding ?? [] }, ...more });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<CustomersPage />, { me: STAFF, path: "/customers" });
  return fake;
}
const names = () => screen.queryAllByRole("link").filter((l) => l.getAttribute("href")?.startsWith("/customers/")).map((l) => within(l).getByRole("heading").textContent);
const view = (name: RegExp) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
const search = (v: string) => act(async () => { fireEvent.change(screen.getByRole("textbox", { name: "Search customers" }), { target: { value: v } }); });

describe("the list", () => {
  it("opens on Mine, with counts; All leaves out closed ones; Closed shows them with the reason", async () => {
    page([MINE, NUMBERED, CLOSED]);
    await waitFor(() => expect(names()).toEqual(["E2E Zeta Works"]));
    for (const n of ["Mine (1)", "All (2)", "Closed (1)"]) expect(screen.getByRole("button", { name: n })).toBeTruthy();
    await view(/^All/);
    expect(names()).toEqual(["E2E Omega Labs", "E2E Zeta Works"]);
    await view(/^Closed/);
    expect(names()).toEqual(["E2E Gone Ltd"]);
    expect(textOf(screen.getAllByRole("listitem")[0])).toContain("E2E backed out");
  });

  it("a row has the name, the legal name when it differs, the number or Provisional, locations, main contact and owner", async () => {
    page([MINE, NUMBERED]);
    await waitFor(() => expect(names().length).toBe(1));
    await view(/^All/);
    const [omega, zeta] = screen.getAllByRole("listitem").map(textOf);
    for (const t of ["E2E Omega Labs", "E2E Omega Holdings Private Limited", "PBC-00042", "E2E Alpha, E2E Beta", "E2E Olga", STAFF_TWO.full_name]) expect(omega).toContain(t);
    expect(omega).not.toContain("Provisional");
    for (const t of ["E2E Zeta Works", "Provisional", "E2E Alpha", "E2E Zeta Person", STAFF.full_name]) expect(zeta).toContain(t);
    expect(screen.getByRole("link", { name: /E2E Omega Labs/ }).getAttribute("href")).toBe(`/customers/${uid(14002)}`);
  });

  it.each([
    ["name", "omega lab"], ["legal name", "HOLDINGS"], ["trade name", "omegatrade"], ["main contact", "olga"], ["another contact", "quiet second"],
    ["mobile in another format", "+91 92222-00002"], ["another contact's mobile", "9333300003"], ["email", "olga@EXAMPLE"], ["number", "pbc-00042"],
  ])("search finds a customer by %s", async (_what, term) => {
    page([MINE, NUMBERED]);
    await waitFor(() => expect(names().length).toBe(1));
    await view(/^All/);
    await search(term);
    expect(names()).toEqual(["E2E Omega Labs"]);
  });

  it("nothing found, none yet, loading and a failed read", async () => {
    page([MINE]);
    expect(document.querySelector(".animate-spin")).toBeTruthy();
    await waitFor(() => expect(names().length).toBe(1));
    await search("nobody at all");
    expect(screen.getByText("No customers match")).toBeTruthy();
    cleanup();
    page([]);
    expect(await screen.findByText("No customers of yours yet")).toBeTruthy();
    expect(screen.getByText("A customer record is made when a lead is marked won.")).toBeTruthy();
    cleanup();
    page([], { fail: (r) => (r.path === "/rest/v1/customer_overview" ? { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E read failed" } } : undefined) });
    expect(await screen.findByText("Couldn't load customers.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText("No customers of yours yet")).toBeNull();
  });

  it("reads past PostgREST's 1,000-row limit", async () => {
    const fake = page(Array.from({ length: 1001 }, (_, i) => customerRow({ id: uid(20000 + i), name: `E2E Many ${String(i).padStart(4, "0")}` })));
    await waitFor(() => expect(screen.getByRole("button", { name: "Mine (1001)" })).toBeTruthy());
    expect(fake.requests.filter((r) => r.path === "/rest/v1/customer_overview").length).toBe(2);
  });
});

describe("won leads with no customer record (FR-4)", () => {
  const old = (n: number, over: FakeRow = {}) => ({ ...leadRow({ id: uid(5200 + n), ref: `LD-0520${n}`, contact_name: `E2E Old ${n}`, stage: "won", closed_at: `2026-12-1${n}T05:00:00+00:00` }), lead_customers: null, ...over }) as unknown as FakeRow;

  it("lists them above the customers, each opening its lead; linked and open ones aren't counted", async () => {
    page([MINE], { won: [old(1), old(2), old(3, { lead_customers: { lead_id: uid(5203) } }), old(4, { stage: "new" })] });
    const box = await screen.findByRole("region", { name: "2 won leads have no customer record yet" });
    expect(within(box).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual([`/leads/${uid(5202)}`, `/leads/${uid(5201)}`]);
    expect(textOf(box)).toContain("LD-05202");
  });

  it("one: singular; none: nothing", async () => {
    page([MINE], { won: [old(1)] });
    expect(await screen.findByRole("region", { name: "1 won lead has no customer record yet" })).toBeTruthy();
    cleanup();
    page([MINE]);
    await waitFor(() => expect(names().length).toBe(1));
    expect(screen.queryByRole("region")).toBeNull();
  });
});

describe("onboarding (17 FR-7)", () => {
  const states = [onboardingRow({ customer_id: MINE.id, state: "needs_correction" }), onboardingRow({ customer_id: NUMBERED.id, state: "verified_exceptions", registration_pending: true })];
  it("each row says how far it is, and a filter keeps one state", async () => {
    page([MINE, NUMBERED, CLOSED], { onboarding: states });
    await waitFor(() => expect(names()).toEqual(["E2E Zeta Works"]));
    await view(/^All/);
    await waitFor(() => expect(textOf(screen.getAllByRole("listitem")[1])).toContain("Needs correction"));
    expect(textOf(screen.getAllByRole("listitem")[0])).toContain("Verified with exceptions");
    expect(textOf(screen.getAllByRole("listitem")[0])).toContain("Registration pending");
    const pick = screen.getByRole("combobox", { name: "Onboarding" });
    await act(async () => { fireEvent.change(pick, { target: { value: "needs_correction" } }); });
    expect(names()).toEqual(["E2E Zeta Works"]);
    await act(async () => { fireEvent.change(pick, { target: { value: "ready" } }); });
    screen.getByText("No customers match");
    await view(/^Closed/);
    expect(screen.queryByRole("combobox", { name: "Onboarding" })).toBeNull();
    expect(names()).toEqual(["E2E Gone Ltd"]);
  });
  it("when the states can't be read, the list still shows, and says so", async () => {
    page([MINE], { fail: (r) => (r.path === "/rest/v1/customer_onboarding" ? { status: 500, body: { message: "E2E down" } } : undefined) });
    await waitFor(() => expect(names()).toEqual(["E2E Zeta Works"]));
    await screen.findByText("Couldn't load how far onboarding is.");
    expect(screen.queryByRole("combobox", { name: "Onboarding" })).toBeNull();
  });
});
