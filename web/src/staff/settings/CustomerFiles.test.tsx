// 16 FR-7: the switch for customer files, in Settings. Made-up data only.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://files-switch-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://files-switch-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import SettingsPage from "./SettingsPage";
import { fakePostgrest } from "../../fixtures/postgrest";
import { STAFF, SUPER_A, renderSignedIn } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function page(mode: string | null, me = SUPER_A, down = false) {
  const fake = fakePostgrest({ url: SUPABASE_URL, tables: { settings: mode ? [{ key: "files_mode", value: mode }] : [], tariffs: [], services: [], locations: [] },
    fail: (r) => (down && r.path === "/rest/v1/settings" ? { status: 500, body: { message: "E2E down" } } : undefined), rpc: () => ({ status: 200, body: null }) });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<SettingsPage />, { me, path: "/settings/customer-files", route: "/settings/:tab" });
  return () => fake.requests.filter((r) => r.path === "/rest/v1/rpc/set_files_mode").map((r) => r.body);
}
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });

describe("the customer files switch", () => {
  it.each([[null, "Turn on", "test"], ["off", "Turn on", "test"], ["test", "Turn off", "off"], ["on", "Turn off", "off"]])("%s: offers %s, with a reason", async (mode, verb, to) => {
    const sent = page(mode);
    await click(await screen.findByRole("button", { name: verb }));
    const s = within(screen.getByRole("dialog"));
    const go = s.getByRole("button", { name: verb }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    await act(async () => { fireEvent.change(s.getByRole("textbox", { name: /^Reason/ }), { target: { value: "E2E trial" } }); });
    await click(go);
    await waitFor(() => expect(sent()).toEqual([{ p_mode: to, p_project_url: SUPABASE_URL, p_reason: "E2E trial" }]));
  });
  it("says what off means", async () => { page("off"); await screen.findByText(/Nobody can add or open a customer's documents/); });
  it("a failed read offers no switch", async () => {
    page("off", SUPER_A, true);
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByRole("button", { name: /^Turn/ })).toBeNull();
  });
  it("staff have no such tab", async () => {
    page("test", STAFF);
    await screen.findByRole("navigation");
    expect(screen.queryByRole("link", { name: "Customer files" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Turn off" })).toBeNull();
  });
});
