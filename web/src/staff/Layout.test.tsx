// The staff app's navigation (web/src/staff/Layout.tsx): spec 04 AC-18, AC-24, AC-U6 and UX §6; the Test
// strategy's characterization item 5; plan step 5a. Tester-owned.
//
// The first describe block is characterization: green on today's Layout (before step 5b) and it must stay
// green after it. Staff and landlord nav lists are exact and in order, neither reads approvals, and the
// header still shows the signed-in person, their role and "Sign out". The super admin's nav changes in
// 04, so it isn't characterized here.
//
// Link names are read with Testing Library's role queries, so they are real accessible names (an
// aria-label wins over the visible text). Every person and row is made up; waits are on state.
import { act, cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://layout-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://layout-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "dummy-anon-key-for-test");
});

import { Layout } from "./Layout";
import type { Person } from "./leads/data";
import { fakePostgrest, type FakeRow } from "../fixtures/postgrest";
import { LANDLORD, STAFF, renderSignedIn, textOf } from "../fixtures/signed-in";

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
  it("staff: exactly Home, Leads, Enquiries, Settings; nothing reads approvals", async () => {
    const { fake } = layout(STAFF);
    await settle();
    expectNav(["Home", "Leads", "Enquiries", "Settings"], ["/", "/leads", "/enquiries", "/settings"]);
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
