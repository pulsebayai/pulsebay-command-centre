// The warning on Home when today's emails didn't go out (web/src/staff/pages/EmailWarning.tsx): 06b AC-21.
// When it applies is decided in the database (tests/emails.sql); here, what is shown and to whom. Tester-owned; made up.
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://warning-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://warning-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { HomePage } from "./Home";
import type { Person } from "../leads/data";
import { fakePostgrest, type FakeAnswer } from "../../fixtures/postgrest";
import { LANDLORD, STAFF, SUPER_A, renderSignedIn, textOf } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const TEXT = "Some of today's emails didn't go out";
/** `leads`: the leads read waits for it */
async function home(me: Person, health: FakeAnswer, leads: Promise<void> = Promise.resolve()) {
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { lead_overview: [], approval_overview: [], action_items: [], action_summary: [], locations: [], settings: [] },
    rpc: (fn) => (fn === "email_health" ? health : { status: 200, body: [] }),
  });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input instanceof Request ? input.url : input).includes("/lead_overview")) await leads;
    return fake.fetch(input, init);
  });
  renderSignedIn(<HomePage />, { me });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return () => fake.requests.filter((r) => r.path.endsWith("/email_health")).length;
}
const answer = (warning: boolean): FakeAnswer => ({ status: 200, body: { on: true, warning, last_run_at: null } });

describe("AC-21: the warning", () => {
  it("shows to a super admin above the action list, with a link to the tab", async () => {
    await home(SUPER_A, answer(true));
    const alert = await screen.findByText(new RegExp(TEXT));
    expect(screen.getByRole("link", { name: "See which ones" }).getAttribute("href")).toBe("/settings/emails");
    const firstCard = Array.from(document.querySelectorAll("h2"))[0];
    expect(alert.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("all well: nothing", async () => {
    const asked = await home(SUPER_A, answer(false));
    await waitFor(() => expect(asked()).toBe(1));
    expect(textOf(document.body)).not.toContain(TEXT);
  });
  it("the check itself failed: nothing is claimed either way", async () => {
    const asked = await home(SUPER_A, { status: 500, body: { message: "E2E broken" } });
    await waitFor(() => expect(asked()).toBe(1));
    expect(textOf(document.body)).not.toMatch(/email/i);
  });
  it("is asked for only after the page's own data, so it never slows Home down", async () => {
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    const asked = await home(SUPER_A, answer(true), held);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(asked()).toBe(0);
    await act(async () => { release(); });
    await screen.findByText(new RegExp(TEXT));
    expect(asked()).toBe(1);
  });
  it.each([["staff", STAFF], ["a landlord", LANDLORD]])("%s: neither shown nor asked", async (_, me) => {
    const asked = await home(me, answer(true));
    expect(asked()).toBe(0);
    expect(textOf(document.body)).not.toContain(TEXT);
  });
});
