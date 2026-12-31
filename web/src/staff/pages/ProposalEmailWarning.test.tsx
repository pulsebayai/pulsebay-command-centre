// The sender's warning on Home when a proposal email didn't go (web/src/staff/pages/ProposalEmailWarning.tsx): 06c AC-16.
// When it applies is decided in the database (`problem` in proposal_email_state, tests/instant-emails.sql); here, what
// is shown and to whom. Tester-owned; every name and reference is made up.
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://proposal-warning-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://proposal-warning-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { HomePage } from "./Home";
import type { Person } from "../leads/data";
import { fakePostgrest, type FakeRow } from "../../fixtures/postgrest";
import { LANDLORD, STAFF, STAFF_TWO, SUPER_A, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const row = (n: number, over: FakeRow = {}): FakeRow => ({
  id: uid(8100 + n), proposal_id: uid(8200 + n), ref: `PR-0004${n}`, version_no: 2, sent_how: "app", emails: 1, to_email: `client-${n}@example.test`,
  sender_id: STAFF.user_id, sender_name: STAFF.full_name, status: "failed", reason: "too_late", queued_at: `2026-12-24T0${n}:00:00+00:00`,
  finished_at: `2026-12-24T0${n}:05:00+00:00`, can_email_again: true, problem: true, ...over,
});
async function home(me: Person, rows: FakeRow[], o: { fail?: boolean; leads?: Promise<void> } = {}) {
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { lead_overview: [], approval_overview: [], action_items: [], action_summary: [], locations: [], settings: [], proposal_email_state: rows },
    rpc: () => ({ status: 200, body: [] }),
    fail: (r) => (o.fail && r.path.endsWith("/proposal_email_state") ? { status: 500, body: { message: "E2E broken" } } : undefined),
  });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input instanceof Request ? input.url : input).includes("/lead_overview")) await (o.leads ?? Promise.resolve());
    return fake.fetch(input, init);
  });
  renderSignedIn(<HomePage />, { me });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return () => fake.requests.filter((r) => r.path.endsWith("/proposal_email_state")).length;
}
const page = () => textOf(document.body);

describe("AC-16: a proposal email that didn't go", () => {
  it.each([["staff", STAFF], ["a super admin", SUPER_A]])("%s who sent it sees which one, above the action list, with a link to that version", async (_, me) => {
    await home(me, [row(1, { sender_id: me.user_id })]);
    const link = await screen.findByRole("link", { name: "Open proposal PR-00041" });
    expect(link.getAttribute("href")).toBe(`/proposals/${uid(8201)}/versions/2`);
    expect(page()).toContain("Proposal PR-00041 didn't reach Amazon.");
    expect(link.compareDocumentPosition(document.querySelectorAll("h2")[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.closest('[role="status"]')).toBeTruthy();
  });
  it("one that wasn't confirmed isn't called failed", async () => {
    await home(STAFF, [row(1, { status: "unsure", reason: "no_result" })]);
    await screen.findByRole("link", { name: "Open proposal PR-00041" });
    expect(page()).toContain("Proposal PR-00041 may not have reached Amazon.");
  });
  it("one that was stopped before it went says so", async () => {
    await home(STAFF, [row(1, { status: "skipped", reason: "not_allowed" })]);
    await screen.findByRole("link", { name: "Open proposal PR-00041" });
    expect(page()).toContain("Proposal PR-00041 wasn't emailed.");
  });
  it("several: the newest first", async () => {
    await home(STAFF, [row(1), row(3), row(2)]);
    await screen.findByRole("link", { name: "Open proposal PR-00043" });
    expect(screen.getAllByRole("link", { name: /^Open proposal/ }).map(textOf)).toEqual(["Open proposal PR-00043", "Open proposal PR-00042", "Open proposal PR-00041"]);
  });
  it("nothing for someone else's, or for one the database no longer calls a problem", async () => {
    const asked = await home(STAFF, [row(1, { sender_id: STAFF_TWO.user_id }), row(2, { problem: false })]);
    await waitFor(() => expect(asked()).toBe(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(page()).not.toMatch(/PR-0004/);
  });
  it("the check itself failed: nothing is claimed", async () => {
    const asked = await home(STAFF, [row(1)], { fail: true });
    await waitFor(() => expect(asked()).toBe(1));
    expect(page()).not.toMatch(/PR-0004|email/i);
  });
  it("is asked for only after the page's own data", async () => {
    let release = () => {};
    const asked = await home(STAFF, [row(1)], { leads: new Promise<void>((r) => { release = r; }) });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(asked()).toBe(0);
    await act(async () => { release(); });
    await screen.findByRole("link", { name: "Open proposal PR-00041" });
  });
  it("a landlord: neither shown nor asked", async () => {
    const asked = await home(LANDLORD, [row(1, { sender_id: LANDLORD.user_id })]);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(asked()).toBe(0);
    expect(page()).not.toMatch(/PR-0004/);
  });
});
