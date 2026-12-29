// The staff app's navigation (web/src/staff/Layout.tsx): spec 04 AC-18, AC-24, AC-U6 and UX §6; the Test
// strategy's characterization item 5; plan step 5a. Tester-owned.
// The second block is red until 5b: the super admin's nav has no "Approvals" item and no count today
// (expected [..., "Enquiries", "Approvals", "Settings", "Team"], found 5 links).
//
// The first describe block is characterization: green on today's Layout (before step 5b) and it must stay
// green after it. Staff and landlord nav lists are exact and in order, neither reads approvals, and the
// header still shows the signed-in person, their role and "Sign out". The super admin's nav changes in
// 04, so it isn't characterized here.
//
// Link names are read with Testing Library's role queries, so they are real accessible names (an
// aria-label wins over the visible text). Every person and row is made up; waits are on state.
import { useQuery } from "@tanstack/react-query";
import { act, cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://layout-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://layout-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { Layout } from "./Layout";
import type { Person } from "./leads/data";
import { actionRow, summaryOf } from "../fixtures/actions";
import { fakePostgrest, type FakeRow } from "../fixtures/postgrest";
import { LANDLORD, STAFF, STAFF_TWO, SUPER_A, SUPER_B, approvalRow, decidedRow, renderSignedIn, textOf } from "../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function layout(me: Person, approvals: FakeRow[] = []) {
  const fake = fakePostgrest({ url: SUPABASE_URL, tables: { approval_overview: approvals } });
  vi.stubGlobal("fetch", fake.fetch);
  const view = renderSignedIn(<Layout />, { me, path: "/", route: "/" });
  return { ...view, fake };
}

/** Lets pending requests finish (two macrotask turns; no wall-clock wait). */
async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

/** The nav's links are exactly `names` (accessible names), in this order, with these hrefs */
function expectNav(names: string[], hrefs: string[]) {
  const nav = screen.getByRole("navigation");
  const links = within(nav).getAllByRole("link");
  expect(links.length, `nav links: ${links.map(textOf).join(", ")}`).toBe(names.length);
  names.forEach((name, i) => {
    expect(within(nav).getByRole("link", { name }), `link ${i + 1} is "${name}"`).toBe(links[i]);
  });
  expect(links.map((l) => l.getAttribute("href"))).toEqual(hrefs);
}

// ---------------------------------------------------------------------------------------------
describe("characterization: today's nav for staff and landlords (green before and after step 5b)", () => {
  it("staff: exactly Home, Leads, Customers, Enquiries, Settings; nothing reads approvals", async () => {
    const { fake } = layout(STAFF);
    await settle();
    expectNav(["Home", "Leads", "Customers", "Enquiries", "Settings"], ["/", "/leads", "/customers", "/enquiries", "/settings"]);
    expect(fake.to("approval_overview").length).toBe(0);
  });

  it("landlord: exactly Home; nothing reads approvals", async () => {
    const { fake } = layout(LANDLORD);
    await settle();
    expectNav(["Home"], ["/"]);
    expect(fake.to("approval_overview").length).toBe(0);
  });

  it("the header shows the person's name and role, and a \"Sign out\" button", async () => {
    layout(STAFF);
    await settle();
    const header = screen.getByRole("banner");
    expect(textOf(header)).toContain(STAFF.full_name);
    expect(textOf(header)).toContain("Pulsebay staff");
    expect(within(header).getByRole("button", { name: "Sign out" })).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------
// Red until 5b. The count is useWaitingForMe's: every waiting request, the viewer's own included (10 AC-6).
describe("super admin: \"Approvals\" with its count (AC-18, AC-24, AC-U6, UX §6)", () => {
  /** 3 waiting from others (1 overdue), 1 of the viewer's own waiting, 2 decided */
  const ROWS = [
    approvalRow(1, { requested_by: STAFF.user_id }),
    approvalRow(2, { requested_by: STAFF_TWO.user_id, overdue: true, waiting_working_days: 6 }),
    approvalRow(3, { requested_by: SUPER_B.user_id, requester_name: SUPER_B.full_name }),
    approvalRow(4, { requested_by: SUPER_A.user_id, requester_name: SUPER_A.full_name }),
    decidedRow(5, "approved", "2026-12-05T06:00:00+00:00"),
    decidedRow(6, "rejected", "2026-12-06T06:00:00+00:00"),
  ];
  const SUPER_HREFS = ["/", "/leads", "/customers", "/enquiries", "/approvals", "/settings", "/team"];

  it("4 waiting, my own included (10 AC-6): Home, Leads, Customers, Enquiries, \"Approvals, 4 waiting\", Settings, Team; the pill shows 4 next to the label", async () => {
    layout(SUPER_A, ROWS);
    const nav = screen.getByRole("navigation");
    const link = await within(nav).findByRole("link", { name: "Approvals, 4 waiting" });
    expectNav(["Home", "Leads", "Customers", "Enquiries", "Approvals, 4 waiting", "Settings", "Team"], SUPER_HREFS);
    // The visible text is the label then the number; the number itself is hidden from screen readers
    expect(textOf(link).replace(/\s+/g, "")).toBe("Approvals4");
    const pill = Array.from(link.querySelectorAll("*")).filter((el) => el.children.length === 0 && textOf(el) === "4");
    expect(pill.length).toBe(1);
    expect(pill[0].closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("nothing waiting: the item is \"Approvals\" with no pill", async () => {
    const { fake } = layout(SUPER_A, [ROWS[4]]);
    await within(screen.getByRole("navigation")).findByRole("link", { name: "Approvals" });
    await vi.waitFor(() => expect(fake.to("approval_overview").length).toBeGreaterThan(0));
    await settle();
    await settle();
    expectNav(["Home", "Leads", "Customers", "Enquiries", "Approvals", "Settings", "Team"], SUPER_HREFS);
    const link = within(screen.getByRole("navigation")).getByRole("link", { name: "Approvals" });
    expect(textOf(link)).toBe("Approvals");
    expect(link.getAttribute("aria-label") ?? "Approvals").toBe("Approvals");
    expect(link.querySelector('[aria-hidden="true"]:not(svg)')).toBeNull();
  });

  it("the count asks for every waiting request, whoever raised it, as head counts only", async () => {
    const { fake } = layout(SUPER_A, ROWS);
    await within(screen.getByRole("navigation")).findByRole("link", { name: "Approvals, 4 waiting" });
    const reads = fake.to("approval_overview");
    expect(reads.length).toBeGreaterThan(0);
    for (const r of reads) {
      expect(r.method).toBe("HEAD");
      expect(r.params).toContainEqual(["status", "eq.waiting"]);
      expect(r.params.map(([k]) => k)).not.toContain("requested_by");
    }
  });
});

// ---------------------------------------------------------------------------------------------
// 06a AC-14: "Home" shows how many of the viewer's own actions are overdue or due today.
describe("the count on Home (06a AC-14)", () => {
  function withActions(me: Person, items: FakeRow[], down = false) {
    const fake = fakePostgrest({ url: SUPABASE_URL, tables: { approval_overview: [], action_summary: summaryOf(items) },
      fail: (r) => (down && r.path.endsWith("/action_summary") ? { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E down" } } : undefined) });
    vi.stubGlobal("fetch", fake.fetch);
    renderSignedIn(<Layout />, { me, path: "/", route: "/" });
    return fake;
  }
  const homeLink = () => within(screen.getByRole("navigation")).getByRole("link", { name: "Home" });
  const describedBy = () => { const id = homeLink().getAttribute("aria-describedby"); return id ? textOf(document.getElementById(id)!) : null; };

  it("overdue plus today, the viewer's own only; the link's name stays \"Home\" and its description says the number", async () => {
    withActions(STAFF, [actionRow(1, -2), actionRow(2, -1), actionRow(3, 0), actionRow(4, 3), actionRow(5, -1, { owner_id: STAFF_TWO.user_id })]);
    await vi.waitFor(() => expect(textOf(homeLink()).replace(/\s+/g, "")).toBe("Home3"));
    expect(describedBy()).toBe("3 actions due");
    expectNav(["Home", "Leads", "Customers", "Enquiries", "Settings"], ["/", "/leads", "/customers", "/enquiries", "/settings"]);
  });
  it("one: \"1 action due\"", async () => {
    withActions(STAFF, [actionRow(1, 0)]);
    await vi.waitFor(() => expect(describedBy()).toBe("1 action due"));
  });
  for (const [name, items, down] of [["only later work", [actionRow(4, 3)], false], ["a failed read", [actionRow(1, -1)], true]] as const) {
    it(`${name}: no pill and no description`, async () => {
      const fake = withActions(STAFF, [...items], down);
      await vi.waitFor(() => expect(fake.to("action_summary").length).toBeGreaterThan(0));
      await settle();
      expect(textOf(homeLink())).toBe("Home");
      expect(describedBy()).toBeNull();
    });
  }
  it("the page's own data loads first: the count is read only once that has finished", async () => {
    const fake = fakePostgrest({ url: SUPABASE_URL, tables: { action_summary: summaryOf([actionRow(1, -1)]) } });
    vi.stubGlobal("fetch", fake.fetch);
    let finish = () => {};
    const slow = new Promise<string>((r) => { finish = () => r("loaded"); });
    function PageData() { return <p>{useQuery({ queryKey: ["e2e-page"], queryFn: () => slow }).data ?? "loading"}</p>; }
    renderSignedIn(<><PageData /><Layout /></>, { me: STAFF, path: "/", route: "/" });
    await settle();
    expect(screen.getByText("loading")).toBeTruthy();
    expect(fake.to("action_summary")).toEqual([]);
    await act(async () => { finish(); });
    await vi.waitFor(() => expect(textOf(homeLink()).replace(/\s+/g, "")).toBe("Home1"));
  });
  it("a landlord: nothing is read", async () => {
    const fake = withActions(LANDLORD, [actionRow(1, -1)]);
    await settle();
    expect(fake.to("action_summary")).toEqual([]);
    expect(textOf(homeLink())).toBe("Home");
  });
});
