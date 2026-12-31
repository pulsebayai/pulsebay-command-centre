// The lead page after a proposal is accepted (feature 05b; spec 05b AC-10 card line, AC-11, AC-14; 05's ux §3
// S-L-ACCEPTED, with decision B1). Rendered as the lead page on the fake PostgREST. All data is made up.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://accepted-strip-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://accepted-strip-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import LeadDetail from "../leads/LeadDetail";
import type { Lead } from "../leads/data";
import type { ProposalVersionRow } from "./data";
import { fakePostgrest, type FakeAnswer, type FakeRequest, type FakeRow } from "../../fixtures/postgrest";
import { PEOPLE, STAFF, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";
import { ED_LEAD, P, REQ1, V1, V2, approvedV1Request, edLead, edLine } from "../../fixtures/proposal-editor";
import { acceptedVersion, acceptedWithLaterDraft, declinedVersion, lostLead, sentVersion, waitingReq } from "../../fixtures/proposal-page";
import { fmtDate } from "../../shared/format";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

const asRows = (r: object[]) => r as unknown as FakeRow[];
const PB = uid(6460);
const VB = uid(6461);
const ACCEPTED_AT = "2026-12-21T09:00:00+00:00";
const NOT_RESERVED = "Space isn't reserved until the security deposit is received.";
const BANNED = ["reserved for you", "booked", "held for", "blocked for", "confirmed space", "your space"];
const body = (n: number, at = ACCEPTED_AT, contact = "E2E Proposals Contact") =>
  `${contact} agreed to the prices and terms in version ${n} on ${fmtDate(at)}. ${NOT_RESERVED} Mark the lead won when they sign up.`;
/** The lead's second proposal, PR-00042 */
const second = (v: ProposalVersionRow, over: Partial<ProposalVersionRow> = {}): ProposalVersionRow =>
  ({ ...v, id: VB, proposal_id: PB, ref: "PR-00042", ...over });

function page(o: { versions: ProposalVersionRow[]; lead?: Lead; requests?: FakeRow[]; hang?: (url: URL) => boolean;
  fail?: (req: FakeRequest) => FakeAnswer | undefined }) {
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: {
      lead_overview: asRows([o.lead ?? edLead()]), approval_overview: o.requests ?? [], lead_extension_state: [], lead_activities: [],
      staff_users: asRows(PEOPLE), settings: [], ref_items: [], services: [], locations: [], aggregators: [],
      proposal_version_overview: asRows(o.versions),
      proposal_lines: asRows(o.versions.map((v, i) => edLine({ id: uid(6480 + i), version_id: v.id }))),
      proposals: asRows([{ id: P, ref: "PR-00041", lead_id: ED_LEAD }, { id: PB, ref: "PR-00042", lead_id: ED_LEAD }]),
    },
    fail: o.fail,
    rpc: () => ({ status: 200, body: null }),
  });
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return o.hang?.(url) ? new Promise<Response>(() => {}) : fake.fetch(input, init);
  });
  renderSignedIn(<LeadDetail />, { me: STAFF, route: "/leads/:id", path: `/leads/${ED_LEAD}` });
  return fake;
}
const settle = async () => { for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const strips = () => screen.queryAllByRole("heading", { level: 2, name: /^Proposal PR-\d+ accepted$/ });
async function strip(ref: string) {
  const h = await screen.findByRole("heading", { level: 2, name: `Proposal ${ref} accepted` });
  return h.parentElement!.parentElement!;
}
const proposalsCard = async () => (await screen.findByRole("heading", { level: 2, name: "Proposals" })).closest("section")!;

describe("S-L-ACCEPTED strip (AC-11)", () => {
  it("names the proposal, the contact, the version and the date, above the Proposals card, with no reservation wording", async () => {
    page({ versions: [acceptedVersion()] });
    const s = await strip("PR-00041");
    expect(textOf(s)).toContain(body(1));
    for (const b of BANNED) expect(textOf(s).toLowerCase()).not.toContain(b);
    expect(s.compareDocumentPosition(await proposalsCard()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('"Mark won" opens the lead\'s Won sheet, with a line per waiting proposal request', async () => {
    page({ versions: [acceptedVersion()], requests: [waitingReq({ target_version: 2 })] });
    await act(async () => { fireEvent.click(within(await strip("PR-00041")).getByRole("button", { name: "Mark won" })); });
    const sheet = screen.getByRole("dialog", { name: "Mark as won" });
    await waitFor(() => expect(textOf(sheet)).toContain("The waiting approval request for proposal PR-00041, version 2 will close as no longer needed."));
  });

  it("a lead without a contact name uses the company", async () => {
    page({ lead: edLead({ contact_name: "" }), versions: [acceptedVersion()] });
    expect(textOf(await strip("PR-00041"))).toContain(body(1, ACCEPTED_AT, "E2E Proposals Test Co"));
  });

  it("B1: stays when another proposal is declined later", async () => {
    page({ versions: [acceptedVersion(), second(declinedVersion(), { outcome_at: "2026-12-23T09:00:00+00:00" })] });
    await strip("PR-00041");
    expect(strips()).toHaveLength(1);
  });

  it("B1: two accepted proposals give one strip, for the one accepted last", async () => {
    page({ versions: [second(acceptedVersion(), { outcome_at: "2026-12-22T09:00:00+00:00" }), acceptedVersion()] });
    expect(textOf(await strip("PR-00042"))).toContain(body(1, "2026-12-22T09:00:00+00:00"));
    expect(strips()).toHaveLength(1);
  });

  it("stays, naming the accepted version, while an unsent later version exists", async () => {
    page({ versions: acceptedWithLaterDraft() });
    expect(textOf(await strip("PR-00041"))).toContain(body(1));
  });

  it("absent on a won or lost lead, and with nothing accepted", async () => {
    for (const lead of [lostLead(), lostLead({ stage: "won", lost_reason: null })]) {
      page({ lead, versions: [acceptedVersion({ lead_stage: lead.stage })] });
      await proposalsCard(); await settle();
      expect(strips()).toHaveLength(0);
      cleanup();
    }
    page({ versions: [declinedVersion(), second(sentVersion("2026-12-20", "2099-01-20"))] });
    await proposalsCard(); await settle();
    expect(strips()).toHaveLength(0);
  });

  it("absent while the proposals load, and when they fail", async () => {
    page({ versions: [acceptedVersion()], hang: (u) => u.pathname.endsWith("/proposal_version_overview") });
    await waitFor(async () => expect(textOf(await proposalsCard())).toContain("Loading proposals…"));
    expect(strips()).toHaveLength(0);
    cleanup();
    page({ versions: [acceptedVersion()], fail: (r) => (r.path.endsWith("/proposal_version_overview")
      ? { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E read failure" } } : undefined) });
    await waitFor(async () => expect(textOf(await proposalsCard())).toContain("Couldn't load proposals."));
    expect(strips()).toHaveLength(0);
  });
});

describe("the Proposals card's row for a later version of an accepted proposal (AC-10)", () => {
  const LINE = "Version 1 was accepted, so version 2 can't be sent.";

  it("a draft: the line replaces the draft line, and the client's accepted version still shows", async () => {
    page({ versions: acceptedWithLaterDraft() });
    const c = await proposalsCard();
    await waitFor(() => expect(textOf(c)).toContain(LINE));
    expect(textOf(c)).not.toContain("last saved");
    expect(textOf(c)).toContain(`accepted on ${fmtDate(ACCEPTED_AT)}`);
  });

  it('an approved one: the badge says "Approved" and nothing says "Ready to send"', async () => {
    const [v1, v2] = acceptedWithLaterDraft();
    page({ versions: [v1, { ...v2, id: V2, status: "approved", frozen_at: "2026-12-20T05:00:00+00:00", request_id: REQ1,
      request_decision: "approved", applicable_approval_id: REQ1 }], requests: [approvedV1Request()] });
    const c = await proposalsCard();
    await waitFor(() => expect(textOf(c)).toContain(LINE));
    expect(textOf(c)).toContain("Approved");
    expect(textOf(c)).not.toContain("Ready to send");
  });
});

// V1 is version 1's id in the shared fixtures; the strip must name the accepted version, not the current one
it("fixture check: the accepted version is version 1", () => {
  const [v1, v2] = acceptedWithLaterDraft();
  expect([v1.id, v1.status, v2.status, v2.send_blocker]).toEqual([V1, "accepted", "draft", "accepted"]);
});
