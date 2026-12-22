// The proposal page (ux §6; spec 05 State map rows "Page states (§6.4)" and, from step 5, the panels, the send
// panel and copy; plan 05 step 4a part 1, against step 4b). Tester-owned.
// Part 1 (step 4): S-P-LOADING, S-P-ERROR, S-P-NOT-FOUND (both forms), S-P-NOPERM-LANDLORD (checked before any
// read), the version picker, and a draft version rendering the editor. Red until 4b: ./ProposalPage doesn't exist.
// Part 2 (step 5) adds the read-only view, the status panels, the send panel and copy.
//
// Rendered at /proposals/:id and /proposals/:id/versions/:n on the fake PostgREST with the made-up catalogue in
// fixtures/proposal-editor.ts. The signed-in user is STAFF unless a case says otherwise.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route, Routes, useLocation } from "react-router-dom";

const SUPABASE_URL = "https://proposal-page-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://proposal-page-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "dummy-anon-key-for-test");
});

import ProposalPage from "./ProposalPage";
import type { Person } from "../leads/data";
import type { ProposalLineRow, ProposalVersionRow } from "./data";
import { fakePostgrest, type FakeAnswer, type FakeRequest, type FakeRow } from "../../fixtures/postgrest";
import { LANDLORD, PEOPLE, STAFF, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";
import {
  ED_LEAD, LOCATION_ROWS, P, SERVICE_ROWS, SETTINGS_ROWS, V2, edDraft, edLead, edLine, priceList, tariffRows,
} from "../../fixtures/proposal-editor";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

const asRows = (r: object[]) => r as unknown as FakeRow[];

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}
const where = () => screen.getByTestId("where").textContent;

type Opts = { me?: Person; versions?: ProposalVersionRow[]; lines?: ProposalLineRow[];
  fail?: (req: FakeRequest) => FakeAnswer | undefined; hang?: (url: URL) => boolean };

function page(o: Opts = {}, path = `/proposals/${P}`) {
  const tables: Record<string, FakeRow[]> = {
    lead_overview: asRows([edLead()]), proposal_price_list: asRows(priceList()), locations: asRows(LOCATION_ROWS),
    services: asRows(SERVICE_ROWS), tariffs: asRows(tariffRows()), settings: asRows(SETTINGS_ROWS), staff_users: asRows(PEOPLE),
    proposal_version_overview: asRows(o.versions ?? [edDraft()]), proposal_lines: asRows(o.lines ?? [edLine()]),
    approval_overview: [], proposals: asRows([{ id: P, ref: "PR-00041", lead_id: ED_LEAD }]),
    lead_activities: [], lead_extension_state: [], ref_items: [], aggregators: [],
  };
  const fake = fakePostgrest({ url: SUPABASE_URL, tables, fail: o.fail, rpc: () => ({ status: 200, body: null }) });
  const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (o.hang?.(url)) return new Promise<Response>(() => {});
    return fake.fetch(input, init);
  };
  vi.stubGlobal("fetch", fetch);
  const view = renderSignedIn(
    <>
      <Routes>
        <Route path="/proposals/:id" element={<ProposalPage />} />
        <Route path="/proposals/:id/versions/:n" element={<ProposalPage />} />
      </Routes>
      <Where />
    </>,
    { me: o.me ?? STAFF, path },
  );
  return { ...view, fake };
}

/** Lets pending requests finish (two macrotask turns; no wall-clock wait). */
async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const proposalReads = (fake: ReturnType<typeof fakePostgrest>) => fake.requests.filter((r) => r.path.startsWith("/rest/v1/proposal"));
const fail500 = { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E read failed" } };

/** Version 2 (draft, current) and version 1 (replaced) of PR-00041 */
function twoVersions() {
  const v1 = edDraft({ status: "replaced", frozen_at: "2026-12-19T05:00:00+00:00", current_version_no: 2, is_current: false });
  const v2 = edDraft({ id: V2, version_no: 2, current_version_no: 2, created_at: "2026-12-20T06:00:00+00:00" });
  return { versions: [v1, v2], lines: [edLine(), edLine({ id: uid(6462), version_id: V2 })] };
}

// ---------------------------------------------------------------------------------------------
describe("page states (ux §6.4; AC-U9)", () => {
  it('S-P-LOADING: "Loading proposal…"', async () => {
    page({ hang: (url) => url.pathname.endsWith("/proposal_version_overview") });
    expect(await screen.findByText("Loading proposal…")).toBeTruthy();
  });

  it('S-P-ERROR: "Couldn\'t load the proposal." with "Try again", which reads again and shows the proposal', async () => {
    let failed = 0;
    const { fake } = page({ fail: (req) => (req.path.endsWith("/proposal_version_overview") && failed++ === 0 ? fail500 : undefined) });
    expect(await screen.findByText("Couldn't load the proposal.")).toBeTruthy();
    const before = fake.to("proposal_version_overview").length;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("heading", { level: 1, name: "Proposal PR-00041" })).toBeTruthy();
    expect(fake.to("proposal_version_overview").length).toBeGreaterThan(before);
  });

  it('S-P-NOT-FOUND: "Proposal not found" with "Back to leads"', async () => {
    page({ versions: [], lines: [] });
    expect(await screen.findByText("Proposal not found")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to leads" }).getAttribute("href")).toBe("/leads");
  });

  it('S-P-NOT-FOUND, bad version: "Version 5 of PR-00041 doesn\'t exist." with "Open the latest version", which opens it', async () => {
    page({}, `/proposals/${P}/versions/5`);
    await waitFor(() => expect(textOf(document.body)).toContain("Version 5 of PR-00041 doesn't exist."));
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "Open the latest version" })); });
    await waitFor(() => expect(where()).not.toBe(`/proposals/${P}/versions/5`));
    expect(await screen.findByRole("heading", { level: 1, name: "Proposal PR-00041" })).toBeTruthy();
    expect(textOf(document.body)).not.toContain("doesn't exist");
  });

  it.each([`/proposals/${P}`, `/proposals/${P}/versions/1`])(
    'S-P-NOPERM-LANDLORD on %s: "Proposal", "Proposals are for the Pulsebay team", "Go to Home"; no spinner and no proposal read', async (path) => {
      const { fake, container } = page({ me: LANDLORD }, path);
      expect(await screen.findByRole("heading", { level: 1, name: "Proposal" })).toBeTruthy();
      expect(screen.getByText("Proposals are for the Pulsebay team")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/");
      await settle();
      expect(container.querySelectorAll(".animate-spin").length).toBe(0);
      expect(textOf(document.body)).not.toContain("Loading proposal…");
      expect(proposalReads(fake)).toEqual([]);
    });
});

// ---------------------------------------------------------------------------------------------
describe("a draft version (ux §4, §6)", () => {
  it('renders the editor: one h1 "Proposal PR-00041", the builder sections and "Save draft"', async () => {
    page();
    expect(await screen.findByRole("heading", { level: 1, name: "Proposal PR-00041" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 }).length).toBe(1);
    expect(await screen.findByRole("group", { name: "Line 1" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "What you're offering" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Summary" })).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Draft actions" })).getByRole("button", { name: "Save draft" })).toBeTruthy();
  });

  it("a proposal with one version has no version picker", async () => {
    page();
    await screen.findByRole("group", { name: "Line 1" });
    expect(screen.queryByRole("group", { name: "Version" })).toBeNull();
  });

  it('version picker: a "Version" group of pills, latest first and chosen; picking one opens its URL and focuses the h1 (AC-U3)', async () => {
    page(twoVersions());
    const picker = await screen.findByRole("group", { name: "Version" });
    const pills = within(picker).getAllByRole("button");
    expect(pills.map(textOf)).toEqual(["Version 2 · Draft", "Version 1 · Replaced"]);
    expect(pills[0].getAttribute("aria-pressed")).toBe("true");
    expect(pills[1].getAttribute("aria-pressed")).toBe("false");
    expect(await screen.findByRole("group", { name: "Line 1" })).toBeTruthy();
    await act(async () => { fireEvent.click(pills[1]); });
    await waitFor(() => expect(where()).toBe(`/proposals/${P}/versions/1`));
    const h1 = screen.getByRole("heading", { level: 1, name: "Proposal PR-00041" });
    await waitFor(() => expect(document.activeElement).toBe(h1));
  });
});

// ---------------------------------------------------------------------------------------------
describe("05a interim: 05b controls absent", () => {
  it('a draft shows "Save draft" and no "Discard"', async () => {
    page();
    expect(await screen.findByRole("button", { name: "Save draft" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
  });
});
