// Settings → Follow-ups & holidays (web/src/staff/settings/Followups.tsx). Tester-owned; made-up values.
// Characterization first (green before 06a's change): the rules load, a change needs a reason, and staff can't edit.
// Then 06a FR-4's two texts (red until its build commit).
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://followups-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://followups-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { FollowupsTab } from "./Followups";
import { addDays, fmtDate, todayIST } from "../../shared/format";
import { fakePostgrest, type FakeRow } from "../../fixtures/postgrest";
import { STAFF, SUPER_A, renderSignedIn, textOf } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function tab(canEdit: boolean, holidays: FakeRow[] = []) {
  const calls: unknown[] = [];
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { holidays, settings: [{ key: "followup_days_after_proposal", value: [2, 5, 10, 20] }, { key: "first_contact_working_days", value: 1 }, { key: "escalation_working_days", value: 3 }] },
    rpc: (fn, args) => { calls.push([fn, args]); return { status: 200, body: null }; },
  });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<FollowupsTab canEdit={canEdit} />, { me: canEdit ? SUPER_A : STAFF });
  await screen.findByRole("heading", { name: "Follow-up rules" });
  return calls;
}
const box = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;

describe("characterization: rules and holidays", () => {
  it("shows the saved values; staff can read but not change them", async () => {
    await tab(false);
    expect(box(/^Follow up after a proposal on days/).value).toBe("2, 5, 10, 20");
    expect(box(/^First contact within/).value).toBe("1");
    expect(box(/^First contact within/).closest("fieldset")!.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Add holiday" })).toBeNull();
  });
  it("a change needs a reason, then saves only what changed", async () => {
    const calls = await tab(true);
    await act(async () => { fireEvent.change(box(/^First contact within/), { target: { value: "2" } }); });
    const save = screen.getByRole("button", { name: "Save 1 change" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await act(async () => { fireEvent.change(box(/^Reason for the change/), { target: { value: "E2E reason" } }); });
    await act(async () => { fireEvent.click(save); });
    await waitFor(() => expect(calls).toEqual([["set_setting", { p_key: "first_contact_working_days", p_value: 2, p_reason: "E2E reason" }]]));
  });
  it("lists coming holidays and counts past ones", async () => {
    await tab(true, [{ day: addDays(todayIST(), 9), name: "E2E Coming Holiday" }, { day: "2020-01-15", name: "E2E Past Holiday" }]);
    const card = (await screen.findByText("E2E Coming Holiday")).closest("section")!;
    expect(textOf(card)).toContain(fmtDate(addDays(todayIST(), 9)));
    expect(textOf(card)).toContain("1 past holiday kept for history.");
    expect(within(card as HTMLElement).queryByText("E2E Past Holiday")).toBeNull();
  });
});

describe("06a FR-4: what a change does", () => {
  it("rules apply straight away, and a sent proposal keeps its days", async () => {
    await tab(true);
    expect(textOf(document.body)).toContain("Changes apply straight away. A sent proposal keeps the follow-up days it was sent with.");
    expect(textOf(document.body)).not.toContain("next check");
  });
  it("no holidays: why to add them", async () => {
    await tab(true);
    await waitFor(() => expect(textOf(document.body)).toContain("Add the year's public holidays so working-day counts skip them."));
  });
});

it("17 FR-10: the day counts for onboarding can be changed", async () => {
  const calls = await tab(true);
  for (const label of [/^Onboarding idle after/, /^Still needed after the number/, /^Ask for a new paper/, /^Check on a registration/]) expect(box(label)).toBeTruthy();
  await act(async () => { fireEvent.change(box(/^Still needed after the number/), { target: { value: "20" } }); });
  await act(async () => { fireEvent.change(box(/^Reason for the change/), { target: { value: "E2E sooner" } }); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save 1 change" })); });
  await waitFor(() => expect(calls).toEqual([["set_setting", { p_key: "still_needed_days", p_value: 20, p_reason: "E2E sooner" }]]));
});
