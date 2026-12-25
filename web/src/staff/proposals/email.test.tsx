// How a proposal went out, and "Send by email", on the proposal page (spec 06c AC-7, AC-8, AC-10, AC-13, AC-14, AC-17).
// Tester-owned. Every name, address and note is made up. Refusals are told apart by the database's hint, so each one
// here has a message that no screen contains.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";

const SUPABASE_URL = "https://proposal-email-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://proposal-email-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "dummy-anon-key-for-test");
});

import ProposalPage from "./ProposalPage";
import type { Lead } from "../leads/data";
import type { ProposalLineRow, ProposalVersionRow } from "./data";
import { fakePostgrest, type FakeAnswer, type FakeRow } from "../../fixtures/postgrest";
import { PEOPLE, STAFF, renderSignedIn, textOf } from "../../fixtures/signed-in";
import { ED_LEAD, P, SERVICE_ROWS, V1, edLead, edLine, priceList, tariffRows } from "../../fixtures/proposal-editor";
import { LOST_REASONS, PAGE_SETTINGS, RICH_LOCATIONS, day, sentVersion } from "../../fixtures/proposal-page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

type Tables = Record<string, FakeRow[]>;
type Rpc = (fn: string, args: Record<string, unknown>, t: Tables) => FakeAnswer | Promise<FakeAnswer>;
const asRows = (r: object[]) => r as unknown as FakeRow[];
const ok = (body: unknown = null): FakeAnswer => ({ status: 200, body });

/** A proposal_email_state row: version 1, marked sent by hand, never emailed from the app */
const stateRow = (over: FakeRow = {}): FakeRow => ({
  id: V1, proposal_id: P, ref: "PR-00041", version_no: 1, sent_how: null, emails: 0, to_email: null, sender_id: null, sender_name: null,
  status: null, reason: null, queued_at: null, finished_at: null, can_email_again: true, problem: false, ...over,
});

type Opts = { version: ProposalVersionRow; state?: FakeRow[]; lines?: ProposalLineRow[]; lead?: Lead; emails?: string; rpc?: Rpc };

/** The proposal page on the fake PostgREST; `emails` is the proposal switch (left out: off, as before the release) */
function open(o: Opts) {
  const tables: Tables = {
    lead_overview: asRows([o.lead ?? edLead()]), proposal_price_list: asRows(priceList()), locations: asRows(RICH_LOCATIONS),
    services: asRows(SERVICE_ROWS), tariffs: asRows(tariffRows()), staff_users: asRows(PEOPLE),
    settings: asRows([...PAGE_SETTINGS, ...(o.emails ? [{ key: "proposal_emails", value: o.emails }] : [])]),
    proposal_version_overview: asRows([o.version]), proposal_lines: asRows(o.lines ?? [edLine()]), proposal_email_state: o.state ?? [],
    approval_overview: [], proposals: asRows([{ id: P, ref: "PR-00041", lead_id: ED_LEAD }]),
    lead_activities: [], lead_extension_state: [], ref_items: asRows(LOST_REASONS), aggregators: [],
  };
  const rpc = o.rpc ?? (() => ok());
  const fake = fakePostgrest({ url: SUPABASE_URL, tables, rpc: (fn, a) => rpc(fn, (a ?? {}) as Record<string, unknown>, tables) });
  vi.stubGlobal("fetch", fake.fetch);
  const view = renderSignedIn(<Routes><Route path="/proposals/:id" element={<ProposalPage />} /></Routes>, { me: STAFF, path: `/proposals/${P}` });
  return { ...view, fake, tables };
}

/** The Card holding the h2 `name` */
async function card(name: string): Promise<HTMLElement> {
  const h = await screen.findByRole("heading", { level: 2, name });
  return (h.closest("section") ?? h.parentElement) as HTMLElement;
}

// =============================================================================================
describe("how it was sent (AC-17)", () => {
  it.each([["email", "Sent by email"], ["whatsapp", "Sent by WhatsApp"], ["paper", "Sent on paper"], ["other", "Sent another way"]])(
    '%s: the Sent panel says "%s"', async (how, words) => {
      open({ version: sentVersion(day(-1), day(20)), state: [stateRow({ sent_how: how })] });
      expect(await within(await card("Sent")).findByText(words)).toBeTruthy();
    });

  it("a version sent before this release shows nothing extra", async () => {
    const { fake } = open({ version: sentVersion(day(-1), day(20)), state: [stateRow()] });
    const c = await card("Sent");
    await waitFor(() => expect(fake.requests.some((r) => r.path === "/rest/v1/proposal_email_state")).toBe(true));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(textOf(c)).not.toMatch(/Sent (by|on|another)/);
  });
});
