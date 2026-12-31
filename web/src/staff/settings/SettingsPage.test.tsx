// Settings' tabs (web/src/staff/settings/SettingsPage.tsx). Tester-owned; made-up people.
// Characterization first (green before 06b's change): which tabs there are, for whom, and where a wrong address goes.
// Then 06b AC-18: "Emails", for super admins only (red until its build commit).
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://settings-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://settings-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import SettingsPage from "./SettingsPage";
import type { Person } from "../leads/data";
import { fakePostgrest } from "../../fixtures/postgrest";
import { LANDLORD, STAFF, SUPER_A, renderSignedIn, textOf } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const SIX = ["Tariffs", "Locations", "Entities & billing", "Lead lists", "Follow-ups & holidays", "Landlords"];

function open(me: Person, path: string) {
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { services: [], tariffs: [], locations: [], holidays: [], settings: [], landlords: [], landlord_locations: [], staff_users: [], email_outbox: [], audit_events: [] },
    rpc: () => ({ status: 200, body: { on: false, warning: false, last_run_at: null } }),
  });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<SettingsPage />, { me, path, route: "/settings/:tab" });
  return fake;
}
const tabs = () => within(screen.getByRole("navigation")).getAllByRole("link").map(textOf);
const current = () => within(screen.getByRole("navigation")).getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page").map(textOf);

describe("characterization: the tabs", () => {
  it("staff see the six tabs, and are told who can change them", async () => {
    open(STAFF, "/settings/follow-ups");
    expect(tabs()).toEqual(SIX);
    expect(current()).toEqual(["Follow-ups & holidays"]);
    expect(textOf(document.body)).toContain("You can view these. Only Sankar or Raja can change them.");
    await screen.findByRole("heading", { name: "Follow-up rules" });
  });
  it("an unknown tab opens Tariffs", async () => {
    open(STAFF, "/settings/nothing-here");
    await waitFor(() => expect(current()).toEqual(["Tariffs"]));
  });
  it("a landlord sees no settings", () => {
    open(LANDLORD, "/settings/tariffs");
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(textOf(document.body)).toContain("Settings are for the Pulsebay team");
  });
});

describe("06b AC-18: Emails, for super admins only", () => {
  it("a super admin sees it, and can open it", async () => {
    open(SUPER_A, "/settings/emails");
    expect(tabs()).toEqual([...SIX, "Onboarding", "Customer files", "Emails", "Audit log"]);
    expect(current()).toEqual(["Emails"]);
    await screen.findByRole("heading", { name: "Scheduled emails" });
  });
  it("staff who type the address get Tariffs, and nothing about emails is read", async () => {
    const fake = open(STAFF, "/settings/emails");
    await waitFor(() => expect(current()).toEqual(["Tariffs"]));
    expect(tabs()).toEqual(SIX);
    expect(fake.requests.filter((r) => /email/.test(r.path))).toEqual([]);
  });
});

describe("15 C-1: Audit log, for super admins only", () => {
  it("a super admin can open it", async () => {
    const fake = open(SUPER_A, "/settings/audit-log");
    expect(current()).toEqual(["Audit log"]);
    await waitFor(() => expect(fake.requests.some((r) => r.path === "/rest/v1/audit_events")).toBe(true));
  });
  it("staff who type the address get Tariffs, and the log isn't read", async () => {
    const fake = open(STAFF, "/settings/audit-log");
    await waitFor(() => expect(current()).toEqual(["Tariffs"]));
    expect(fake.requests.filter((r) => /audit/.test(r.path))).toEqual([]);
  });
});
