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
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "dummy-anon-key-for-test");
});

import LeadDetail from "./LeadDetail";
import type { Lead, Stage } from "./data";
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
