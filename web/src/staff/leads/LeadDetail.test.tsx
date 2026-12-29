// The lead page's "Change stage" sheet (web/src/staff/leads/LeadDetail.tsx, StageSheet): spec 05 AC map
// "Lead page card (§3)" (the StageSheet helper), ux §3 "Other lead-page copy changes"; plan 05 step 3a.
// Tester-owned.
//
// Characterization first (green before 05's change): the stages the sheet offers. "Proposal sent" is never
// one of them; it is set only by marking a proposal sent. Then (red until 3b) the helper sentence.
// The whole lead page (LeadDetail at /leads/:id) renders on the fake PostgREST, with the proposal reads
// present and empty. Every person and row is made up.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://lead-detail-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://lead-detail-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import LeadDetail from "./LeadDetail";
import type { Lead, Stage } from "./data";
import { addDays, todayIST } from "../../shared/format";
import { fakePostgrest, type FakeRow } from "../../fixtures/postgrest";
import { LEAD_ID, PEOPLE, STAFF, leadRow, renderSignedIn, textOf } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

function page(lead: Lead) {
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: {
      lead_overview: [lead as unknown as FakeRow], approval_overview: [], lead_extension_state: [], lead_activities: [],
      staff_users: PEOPLE as unknown as FakeRow[], settings: [], ref_items: [], services: [], locations: [], aggregators: [],
      proposal_version_overview: [], proposals: [],
    },
  });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<LeadDetail />, { me: STAFF, route: "/leads/:id", path: `/leads/${LEAD_ID}` });
  return fake;
}

async function openStageSheet(stage: Stage) {
  page(leadRow({ stage, close_or_extend: false, unanswered_attempts: 0 }));
  const button = await screen.findByRole("button", { name: "Change stage" });
  await act(async () => { fireEvent.click(button); });
  return screen.getByRole("dialog", { name: "Change stage" });
}
const offered = (sheet: HTMLElement) => within(within(sheet).getByRole("group", { name: "Move to" })).getAllByRole("button").map(textOf);

describe("Change stage: the offered stages (characterization)", () => {
  const cases: [Stage, string[]][] = [
    ["new", ["Requirement understood", "In discussion"]],
    ["requirement_understood", ["New", "In discussion"]],
    ["proposal_sent", ["New", "Requirement understood", "In discussion"]],
    ["in_discussion", ["New", "Requirement understood"]],
  ];
  for (const [stage, want] of cases) {
    it(`from ${stage}: exactly ${want.join(", ")}; never "Proposal sent"`, async () => {
      const sheet = await openStageSheet(stage);
      await waitFor(() => expect(offered(sheet)).toEqual(want));
      expect(offered(sheet)).not.toContain("Proposal sent");
    });
  }
});

describe("Change stage: the helper sentence (ux §3; red until 3b)", () => {
  it('"Proposal sent" is set when you mark a proposal sent; no "(coming next)"', async () => {
    const sheet = await openStageSheet("in_discussion");
    expect(textOf(sheet)).toContain('"Proposal sent" is set when you mark a proposal sent. Use Won or Lost to close a lead.');
    expect(textOf(sheet)).not.toContain("coming next");
  });
});

// ---------------------------------------------------------------------------------------------
// 06a AC-17: a lost lead's check-back date can be changed, set or removed, each with a note.
describe("Change check-back (06a AC-17)", () => {
  const day = (n: number) => addDays(todayIST(), n);
  async function lost(checkBack: string | null, refuse?: string) {
    const calls: unknown[] = [];
    const lead = leadRow({ stage: "lost", is_open: false, close_or_extend: false, lost_reason: "price", check_back_on: checkBack });
    const fake = fakePostgrest({
      url: SUPABASE_URL,
      tables: { lead_overview: [lead as unknown as FakeRow], approval_overview: [], lead_extension_state: [], lead_activities: [], staff_users: PEOPLE as unknown as FakeRow[],
        settings: [], ref_items: [], services: [], locations: [], aggregators: [], proposal_version_overview: [], proposals: [] },
      rpc: (fn, args) => { calls.push([fn, args]); return refuse ? { status: 400, body: { code: "P0001", details: null, hint: null, message: refuse } } : { status: 200, body: null }; },
    });
    vi.stubGlobal("fetch", fake.fetch);
    const { client } = renderSignedIn(<LeadDetail />, { me: STAFF, route: "/leads/:id", path: `/leads/${LEAD_ID}` });
    const refreshed = vi.spyOn(client, "invalidateQueries");
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: checkBack ? "Change check-back" : "Set a check-back" })); });
    const sheet = within(screen.getByRole("dialog", { name: checkBack ? "Change check-back" : "Set a check-back" }));
    return { sheet, calls, refreshed, save: () => sheet.getByRole("button", { name: "Save" }) as HTMLButtonElement };
  }
  const type = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); });

  it("a new date and a note are both needed; saving sends them and refreshes the action list", async () => {
    const { sheet, calls, refreshed, save } = await lost(day(-1));
    expect(save().disabled).toBe(true);
    await type(sheet.getByLabelText("Check back on"), day(20));
    expect(save().disabled).toBe(true);
    await type(sheet.getByLabelText(/^What happened/), "ab");
    expect(save().disabled).toBe(true);
    await type(sheet.getByLabelText(/^What happened/), "Budget moved to April");
    await act(async () => { fireEvent.click(save()); });
    await waitFor(() => expect(calls).toEqual([["set_lead_check_back", { p_lead: LEAD_ID, p_date: day(20), p_note: "Budget moved to April" }]]));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(refreshed).toHaveBeenCalledWith({ queryKey: ["actions"] });
  });
  it("today, a past date and the date it already has can't be saved", async () => {
    const { sheet, save } = await lost(day(5));
    await type(sheet.getByLabelText(/^What happened/), "Not ready yet");
    for (const d of [day(0), day(-3), day(5), ""]) { await type(sheet.getByLabelText("Check back on"), d); expect(save().disabled, d).toBe(true); }
    await type(sheet.getByLabelText("Check back on"), day(1));
    expect(save().disabled).toBe(false);
  });
  it("\"No more check-backs\" removes the date, with a note", async () => {
    const { sheet, calls, save } = await lost(day(3));
    await act(async () => { fireEvent.click(sheet.getByRole("button", { name: "No more check-backs" })); });
    expect(sheet.queryByLabelText("Check back on")).toBeNull();
    await type(sheet.getByLabelText(/^What happened/), "They signed elsewhere");
    await act(async () => { fireEvent.click(save()); });
    await waitFor(() => expect(calls).toEqual([["set_lead_check_back", { p_lead: LEAD_ID, p_date: null, p_note: "They signed elsewhere" }]]));
  });
  it("no date yet: \"Set a check-back\", with nothing to remove", async () => {
    const { sheet } = await lost(null);
    expect(sheet.queryByRole("button", { name: "No more check-backs" })).toBeNull();
  });
  it("a refusal shows in the sheet, which stays open", async () => {
    const { sheet, save } = await lost(day(3), "Only a lost lead has a check-back date.");
    await type(sheet.getByLabelText("Check back on"), day(20));
    await type(sheet.getByLabelText(/^What happened/), "Not ready yet");
    await act(async () => { fireEvent.click(save()); });
    await waitFor(() => expect(textOf(screen.getByRole("dialog"))).toContain("Only a lost lead has a check-back date."));
  });
  it("an open lead has no check-back button", async () => {
    page(leadRow({ stage: "in_discussion" }));
    await screen.findByRole("button", { name: "Change stage" });
    expect(screen.queryByRole("button", { name: /check-back/ })).toBeNull();
  });
});
