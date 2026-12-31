// 17 FR-3: the onboarding policy, in Settings (AC-4, AC-15). Made-up data only.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://onboarding-policy-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://onboarding-policy-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import SettingsPage from "./SettingsPage";
import { fakePostgrest, type FakeRow } from "../../fixtures/postgrest";
import { PEOPLE, STAFF, SUPER_A, SUPER_B, renderSignedIn, textOf } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const POLICIES: FakeRow[] = [
  { version: 1, address_proof: "registration_desk", reference: "registration_desk", reason: "Came with the release", created_by: null, created_at: "2026-12-29T05:00:00+00:00" },
  { version: 2, address_proof: "always", reference: "never", reason: "E2E stricter", created_by: SUPER_B.user_id, created_at: "2026-12-30T05:00:00+00:00" },
];
function page(me = SUPER_A, down = false) {
  const fake = fakePostgrest({ url: SUPABASE_URL, tables: { onboarding_policies: POLICIES, staff_users: PEOPLE as unknown as FakeRow[], settings: [], tariffs: [], services: [], locations: [] },
    fail: (r) => (down && r.path === "/rest/v1/onboarding_policies" ? { status: 500, body: { message: "E2E down" } } : undefined), rpc: () => ({ status: 200, body: 3 }) });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<SettingsPage />, { me, path: "/settings/onboarding", route: "/settings/:tab" });
  return () => fake.requests.filter((r) => r.path === "/rest/v1/rpc/set_onboarding_policy").map((r) => r.body);
}
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const group = async (name: string) => within(await screen.findByRole("group", { name }));

describe("the onboarding policy", () => {
  it("shows what applies now, and who changed it when and why", async () => {
    page();
    expect((await group("Extra address proof")).getByRole("button", { name: "Always" }).getAttribute("aria-pressed")).toBe("true");
    expect((await group("Local reference contact")).getByRole("button", { name: "Never" }).getAttribute("aria-pressed")).toBe("true");
    screen.getByText(/customers who have no number yet/);
    const history = screen.getAllByRole("listitem").map(textOf);
    await waitFor(() => expect(textOf(screen.getAllByRole("listitem")[0])).toContain(SUPER_B.full_name));
    expect(history[0]).toContain("E2E stricter");
    expect(history[1]).toContain("Came with the release");
  });
  it("a change needs a reason, and sends both choices", async () => {
    const sent = page();
    const g = await group("Local reference contact");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await click(g.getByRole("button", { name: "Registration desk only" }));
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { fireEvent.change(screen.getByRole("textbox", { name: /^Reason/ }), { target: { value: "E2E softer" } }); });
    await click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent()).toEqual([{ p_address_proof: "always", p_reference: "registration_desk", p_reason: "E2E softer" }]));
  });
  it("a failed read offers no choice", async () => {
    page(SUPER_A, true);
    await screen.findByText("Couldn't load the onboarding policy.");
    screen.getByRole("button", { name: "Try again" });
    expect(screen.queryByRole("group")).toBeNull();
  });
  it("staff have no such tab", async () => {
    page(STAFF);
    await screen.findByRole("navigation");
    expect(screen.queryByRole("link", { name: "Onboarding" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Extra address proof" })).toBeNull();
  });
});
