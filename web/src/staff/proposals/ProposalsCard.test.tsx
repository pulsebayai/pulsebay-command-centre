// The lead page's "Proposals" card and the lead-page changes around it (ux §3; spec 05 AC map "Lead page
// card (§3)"; plan 05 step 3a, against step 3b). Tester-owned. Red until 3b: the lead page has no
// "Proposals" heading yet, the Won and Lost sheets have no proposal line, and the Extensions card and flag
// banner still take every request on the lead.
//
// Rendered as the whole lead page (LeadDetail at /leads/:id) on the fake PostgREST, so this file imports no
// new module. The card's facts come from the view (status, totals, dates) and from the lead's requests in
// approval_overview (who decided, when, why); line 2's location names from the version's proposal_lines.
// Dates relative to today are built from todayIST(). The signed-in user is STAFF, so {deciders} is both super
// admins. Every person and row is made up.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://proposals-card-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://proposals-card-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import LeadDetail from "../leads/LeadDetail";
import type { Lead } from "../leads/data";
import type { ProposalVersionRow } from "./data";
import { addDays, fmtDate, fmtDateTime, todayIST } from "../../shared/format";
import { fakePostgrest, type FakeAnswer, type FakeRequest, type FakeRow } from "../../fixtures/postgrest";
import { threeLines, versionRow } from "../../fixtures/proposals";
import {
  BOTH_SUPERS, LEAD_ID, PEOPLE, STAFF, SUPER_A, SUPER_B, approvalRow, decidedRow, leadRow, renderSignedIn, textOf, uid,
} from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

const P = uid(6501);
const P2 = uid(6502);
const V1 = uid(6511);
const V2 = uid(6512);
const REQ = uid(6521);
const TODAY = todayIST();
const LINE2 = "E2E Harbour Centre, E2E Lakeside Centre · ₹44,600 a month + GST";
const SPACE_REMINDER = "Space isn't reserved until the security deposit is received.";

const asRows = (r: object[]) => r as unknown as FakeRow[];
/** An open lead, not flagged (no banner), owned by STAFF */
const openLead = (over: Partial<Lead> = {}) => leadRow({ close_or_extend: false, unanswered_attempts: 0, ...over });

/** A version of proposal PR-00031 (P) on the lead; default: version 1, a draft at tariff, current */
function ver(over: Partial<ProposalVersionRow> = {}): ProposalVersionRow {
  return versionRow({
    id: V1, proposal_id: P, ref: "PR-00031", lead_id: LEAD_ID, version_no: 1, current_version_no: 1, is_current: true,
    created_by: STAFF.user_id, prepared_by_name: STAFF.full_name, updated_by: STAFF.user_id, updated_by_name: STAFF.full_name,
    created_at: "2026-12-14T05:00:00+00:00", updated_at: "2026-12-15T06:40:00+00:00",
    status: "draft", send_blocker: null, approval_type: null, approval_terms: {}, needs_approval: false, frozen_at: null,
    request_id: null, request_decision: null, applicable_approval_id: null, carried_approval_id: null,
    latest_sent_version_no: null, later_sent_version_no: null,
    ...over,
  });
}
/** Version 1, sent on `sentOn`, valid until `validUntil` */
const sent = (sentOn: string, validUntil: string, over: Partial<ProposalVersionRow> = {}) => ver({
  status: "sent", frozen_at: `${sentOn}T05:00:00+00:00`, sent_at: `${sentOn}T05:00:00+00:00`, sent_by: STAFF.user_id,
  sent_by_name: STAFF.full_name, sent_on: sentOn, valid_until: validUntil, followup_days: [2, 5, 10, 20],
  first_followup_on: addDays(sentOn, 2), latest_sent_version_no: 1, ...over,
});
/** A request on version `n` of P, by STAFF (approval_overview row) */
const proposalRequest = (over: Partial<FakeRow> = {}, n = 1) => approvalRow(21, {
  id: REQ, type: "price_exception", extend_until: null, target_type: "proposal_version", target_id: P, target_version: n,
  terms: {}, reason: "E2E reason: a two-year term", requested_at: "2026-12-15T07:00:00+00:00", ...over,
});
/** A decided request on version 1 of P: proposalRequest() with decidedRow()'s decision fields (decider SUPER_B,
 *  decision time `at`) laid over it, so the request's own null decision fields don't overwrite them; `over` last */
function decidedProposal(status: Parameters<typeof decidedRow>[1], at: string, over: Partial<FakeRow> = {}) {
  const d = decidedRow(21, status, at);
  return proposalRequest({
    decision: d.decision, status: d.status, decided_by: d.decided_by, decided_at: d.decided_at, decision_reason: d.decision_reason,
    decider_name: d.decider_name, waiting_working_days: d.waiting_working_days, decision_working_days: d.decision_working_days, ...over,
  });
}
/** The lines of a version: two at Harbour, one at Lakeside (line 2's location names) */
const linesOf = (versionId: string) => threeLines().map((l, i) => ({ ...l, id: uid(6600 + i + (versionId === V2 ? 10 : 0)), version_id: versionId }));

const LOST_REASONS = [{ list: "lost_reason", code: "plans_changed", label: "E2E Plans changed", needs_detail: false, detail_hint: "", sort: 1, active: true }];

function page(opts: { me?: typeof STAFF; lead?: Lead; versions?: ProposalVersionRow[]; requests?: FakeRow[]; ext?: FakeRow[];
  fail?: (req: FakeRequest) => FakeAnswer | undefined; hang?: (url: URL) => boolean }) {
  const versions = opts.versions ?? [];
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: {
      lead_overview: asRows([opts.lead ?? openLead()]), approval_overview: opts.requests ?? [], lead_extension_state: opts.ext ?? [],
      lead_activities: [], staff_users: asRows(PEOPLE), settings: [], ref_items: asRows(LOST_REASONS), services: [], locations: [],
      aggregators: [],
      proposal_version_overview: asRows(versions),
      proposal_lines: asRows([...new Set(versions.map((v) => v.id))].flatMap(linesOf)),
      proposals: asRows([{ id: P, ref: "PR-00031", lead_id: LEAD_ID }, { id: P2, ref: "PR-00032", lead_id: LEAD_ID }]),
    },
    fail: opts.fail,
    rpc: () => ({ status: 200, body: null }),
  });
  const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (opts.hang?.(url)) return new Promise<Response>(() => {});
    return fake.fetch(input, init);
  };
  vi.stubGlobal("fetch", fetch);
  renderSignedIn(<LeadDetail />, { me: opts.me ?? STAFF, route: "/leads/:id", path: `/leads/${LEAD_ID}` });
  return fake;
}

/** The card: the <section> holding the h2 "Proposals" */
async function card() {
  const h = await screen.findByRole("heading", { name: "Proposals", level: 2 });
  const section = h.closest("section");
  if (!section) throw new Error('the "Proposals" heading is not inside a Card');
  return section as HTMLElement;
}
/** Waits until the card shows `text`, then returns the card's text */
async function cardShows(text: string) {
  const c = await card();
  await waitFor(() => expect(textOf(c)).toContain(text));
  return textOf(c);
}
const toProposals = (fake: ReturnType<typeof fakePostgrest>) => fake.to("proposal_version_overview");

// ---------------------------------------------------------------------------------------------
describe("card states (ux §3)", () => {
  it('S-LP-LOADING: "Loading proposals…"', async () => {
    page({ hang: (url) => url.pathname.endsWith("/proposal_version_overview") });
    const c = await card();
    await waitFor(() => expect(textOf(c)).toContain("Loading proposals…"));
  });

  it('S-LP-ERROR: "Couldn\'t load proposals." and "Try again", which reads again; the rest of the page still works', async () => {
    let failed = 0;
    const fake = page({ fail: (req) => (req.path.endsWith("/proposal_version_overview") && failed++ === 0
      ? { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E read failed" } } : undefined) });
    const c = await card();
    await waitFor(() => expect(textOf(c)).toContain("Couldn't load proposals."));
    expect(screen.getByRole("heading", { name: "History", level: 2 })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change stage" })).toBeTruthy();
    const before = toProposals(fake).length;
    await act(async () => { fireEvent.click(within(c).getByRole("button", { name: "Try again" })); });
    await waitFor(() => expect(toProposals(fake).length).toBeGreaterThan(before));
    await waitFor(() => expect(textOf(c)).toContain("No proposals yet."));
  });

  it("S-LP-EMPTY-OPEN, a super admin (10 AC-8): below tariff needs approval from them or the other one", async () => {
    page({ me: SUPER_A });
    expect(await cardShows("Build one from today's tariff with New proposal.")).toContain(`Anything below tariff needs approval from you or ${SUPER_B.full_name} first.`);
  });

  it('S-LP-EMPTY-OPEN: "No proposals yet", the line with {deciders}, and "New proposal" to /leads/{id}/proposals/new', async () => {
    page({});
    const t = await cardShows("Build one from today's tariff with New proposal.");
    expect(t).toContain("No proposals yet.");
    expect(t).toContain(`Build one from today's tariff with New proposal. Anything below tariff goes to ${BOTH_SUPERS} for approval first.`);
    const c = await card();
    expect(within(c).getByRole("link", { name: "New proposal" }).getAttribute("href")).toBe(`/leads/${LEAD_ID}/proposals/new`);
  });

  it('S-LP-EMPTY-CLOSED: "No proposals yet." and "Proposals can be made while a lead is open."; no "New proposal"', async () => {
    page({ lead: openLead({ stage: "lost", is_open: false, lost_reason: "plans_changed", closed_at: "2026-12-10T05:00:00+00:00", next_followup: null }) });
    const t = await cardShows("Proposals can be made while a lead is open.");
    expect(t).toContain("No proposals yet.");
    expect(within(await card()).queryByRole("link", { name: "New proposal" })).toBeNull();
    expect(within(await card()).queryByRole("button", { name: "New proposal" })).toBeNull();
  });

  it("S-LP-CLOSED-LEAD: rows as usual, the closed line, no \"New proposal\"", async () => {
    page({ lead: openLead({ stage: "won", is_open: false, won_note: "E2E signed up", closed_at: "2026-12-16T05:00:00+00:00", next_followup: null }),
      versions: [sent("2026-12-10", "2027-01-09")] });
    const t = await cardShows("This lead is closed. Reopen it to work on proposals.");
    expect(t).toContain("PR-00031 · Version 1");
    expect(within(await card()).queryByRole("link", { name: "New proposal" })).toBeNull();
    expect(within(await card()).queryByRole("button", { name: "New proposal" })).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe("S-LP-LIST: one row per proposal; line 3 by the latest version's status (ux §3)", () => {
  async function row(versions: ProposalVersionRow[], line3: string, requests: FakeRow[] = [], badge?: string) {
    page({ versions, requests });
    const t = await cardShows(line3);
    const c = await card();
    expect(t).toContain(LINE2);
    const link = within(c).getByRole("link", { name: "PR-00031 · Version " + versions[versions.length - 1].version_no });
    expect(link.getAttribute("href")).toBe(`/proposals/${P}`);
    if (badge) expect(t).toContain(badge);
    return { t, c };
  }

  it('header: "1 proposal" with one proposal, "2 proposals" with two (a discarded one counts)', async () => {
    page({ versions: [ver(), ver({ id: V2, proposal_id: P2, ref: "PR-00032", status: "discarded", discarded_at: "2026-12-12T05:00:00+00:00",
      discarded_by: STAFF.user_id, is_current: false })] });
    await cardShows("2 proposals");
  });

  it('draft at tariff: "Draft by {preparer} · last saved {date-time}"', async () => {
    const { t } = await row([ver()], `Draft by ${STAFF.full_name} · last saved ${fmtDateTime("2026-12-15T06:40:00+00:00")}`, [], "Draft");
    expect(t).not.toContain("Needs approval");
  });

  it('draft needing approval: "… · Needs approval before sending"', async () => {
    await row([ver({ approval_type: "price_exception", needs_approval: true, send_blocker: "approval_needed",
      approval_terms: { lines: [{ service: "E2E Hot Desk", location: "E2E Harbour Centre", per: "seat", period: "month", quantity: 6, tariff_paise: 400000, requested_paise: 350000 }] } })],
    `Draft by ${STAFF.full_name} · last saved ${fmtDateTime("2026-12-15T06:40:00+00:00")} · Needs approval before sending`);
  });

  it('waiting: "Asked {deciders} on {date} · Waiting 2 working days", with "Overdue" when overdue', async () => {
    const { t } = await row([ver({ status: "waiting", frozen_at: "2026-12-15T07:00:00+00:00", approval_type: "price_exception", needs_approval: true,
      request_id: REQ, send_blocker: "waiting" })],
    `Asked ${BOTH_SUPERS} on ${fmtDate("2026-12-15T07:00:00+00:00")} · Waiting 2 working days`,
    [proposalRequest({ waiting_working_days: 2, overdue: true })], "Waiting for approval");
    expect(t).toContain("Overdue");
  });

  it('approved: "Approved by {decider} on {date} · Ready to send"', async () => {
    await row([ver({ status: "approved", frozen_at: "2026-12-15T07:00:00+00:00", approval_type: "price_exception", needs_approval: true,
      request_id: REQ, request_decision: "approved", applicable_approval_id: REQ })],
    `Approved by ${SUPER_B.full_name} on ${fmtDate("2026-12-16T09:00:00+00:00")} · Ready to send`,
    [decidedProposal("approved", "2026-12-16T09:00:00+00:00")]);
  });

  it("approved, on a draft carrying version 1's approval: \"Draft by … · Version 1's approval still applies · Ready to send\"", async () => {
    await row([
      ver({ status: "replaced", is_current: false, current_version_no: 2, frozen_at: "2026-12-15T07:00:00+00:00", request_id: REQ, request_decision: "approved" }),
      ver({ id: V2, version_no: 2, current_version_no: 2, status: "approved", approval_type: "price_exception", needs_approval: true,
        carried_approval_id: REQ, applicable_approval_id: REQ, updated_at: "2026-12-17T08:15:00+00:00" }),
    ], `Draft by ${STAFF.full_name} · last saved ${fmtDateTime("2026-12-17T08:15:00+00:00")} · Version 1's approval still applies · Ready to send`,
    [decidedProposal("approved", "2026-12-16T09:00:00+00:00")]);
  });

  it('rejected: "Rejected by {decider} on {date}: "{decision reason}""', async () => {
    await row([ver({ status: "rejected", frozen_at: "2026-12-15T07:00:00+00:00", approval_type: "price_exception", needs_approval: true,
      request_id: REQ, request_decision: "rejected", send_blocker: "approval_needed" })],
    `Rejected by ${SUPER_B.full_name} on ${fmtDate("2026-12-16T09:00:00+00:00")}: "E2E too far below tariff"`,
    [decidedProposal("rejected", "2026-12-16T09:00:00+00:00", { decision_reason: "E2E too far below tariff" })]);
  });

  it('withdrawn: "Request withdrawn on {date}"', async () => {
    await row([ver({ status: "withdrawn", frozen_at: "2026-12-15T07:00:00+00:00", approval_type: "price_exception", needs_approval: true,
      request_id: REQ, request_decision: "withdrawn", send_blocker: "approval_needed" })],
    `Request withdrawn on ${fmtDate("2026-12-16T09:00:00+00:00")}`,
    [decidedProposal("withdrawn", "2026-12-16T09:00:00+00:00", {
      decided_by: STAFF.user_id, decider_name: STAFF.full_name })], "Request withdrawn");
  });

  it('closed: "Request closed on {date}: the lead was lost"', async () => {
    page({ lead: openLead({ stage: "lost", is_open: false, lost_reason: "plans_changed", closed_at: "2026-12-16T09:00:00+00:00", next_followup: null }),
      versions: [ver({ status: "closed", frozen_at: "2026-12-15T07:00:00+00:00", approval_type: "price_exception", needs_approval: true,
        request_id: REQ, request_decision: "no_longer_needed", send_blocker: "lead_closed" })],
      requests: [decidedProposal("no_longer_needed", "2026-12-16T09:00:00+00:00", {
        decided_by: null, decider_name: null, closed_because: "lost" })] });
    const t = await cardShows(`Request closed on ${fmtDate("2026-12-16T09:00:00+00:00")}: the lead was lost`);
    expect(t).toContain("Request closed");
  });

  it('voided: "Approval cancelled on {date}: {void reason}"', async () => {
    await row([ver({ status: "voided", frozen_at: "2026-12-15T07:00:00+00:00", approval_type: "price_exception", needs_approval: true,
      request_id: REQ, request_decision: "approved", send_blocker: "approval_needed" })],
    `Approval cancelled on ${fmtDate("2026-12-17T10:00:00+00:00")}: E2E void: fixture only`,
    [decidedRow(21, "approved", "2026-12-16T09:00:00+00:00", { ...proposalRequest(), status: "voided", decision: "approved",
      voided_at: "2026-12-17T10:00:00+00:00", void_reason: "E2E void: fixture only" })], "Approval cancelled");
  });

  it('sent: "Sent {date} by {name} · Valid until {date} (10 days left)"', async () => {
    const on = addDays(TODAY, -2), until = addDays(TODAY, 10);
    await row([sent(on, until)], `Sent ${fmtDate(on)} by ${STAFF.full_name} · Valid until ${fmtDate(until)} (10 days left)`, [], "Sent");
  });

  it('sent, one day left: "(1 day left)"', async () => {
    const on = addDays(TODAY, -2), until = addDays(TODAY, 1);
    await row([sent(on, until)], `Sent ${fmtDate(on)} by ${STAFF.full_name} · Valid until ${fmtDate(until)} (1 day left)`);
  });

  it('sent, last day: "Valid until today"', async () => {
    const on = addDays(TODAY, -2);
    const { t } = await row([sent(on, TODAY)], `Sent ${fmtDate(on)} by ${STAFF.full_name} · Valid until today`);
    expect(t).not.toContain("days left");
    expect(t).not.toContain("0 day");
  });

  it('accepted: "Accepted on {date}. Space isn\'t reserved until the security deposit is received."', async () => {
    await row([sent("2026-12-10", addDays(TODAY, 20), { status: "accepted", outcome: "accepted", outcome_at: "2026-12-12T05:00:00+00:00",
      outcome_by: STAFF.user_id, outcome_by_name: STAFF.full_name, outcome_note: "E2E they agreed on a call" })],
    `Accepted on ${fmtDate("2026-12-12T05:00:00+00:00")}. ${SPACE_REMINDER}`, [], "Accepted");
  });

  it('declined: "Declined on {date}: {lost reason label}"', async () => {
    await row([sent("2026-12-10", addDays(TODAY, 20), { status: "declined", outcome: "declined", outcome_at: "2026-12-12T05:00:00+00:00",
      outcome_by: STAFF.user_id, outcome_by_name: STAFF.full_name, outcome_reason: "plans_changed", outcome_note: "E2E they chose to wait" })],
    `Declined on ${fmtDate("2026-12-12T05:00:00+00:00")}: E2E Plans changed`, [], "Declined");
  });

  it('expired: "Expired on {valid until}. Make changes to send a new version."', async () => {
    await row([sent("2026-11-20", "2026-12-10", { status: "expired" })],
      `Expired on ${fmtDate("2026-12-10")}. Make changes to send a new version.`, [], "Expired");
  });

  it('discarded: "Discarded on {date}"', async () => {
    await row([ver({ status: "discarded", discarded_at: "2026-12-16T05:00:00+00:00", discarded_by: STAFF.user_id, is_current: false })],
      `Discarded on ${fmtDate("2026-12-16T05:00:00+00:00")}`, [], "Discarded");
  });
});

// ---------------------------------------------------------------------------------------------
describe('S-LP-LIST: "Client has version {m}" under a later unsent version (ux §3)', () => {
  const draftV2 = (over: Partial<ProposalVersionRow> = {}) => ver({ id: V2, version_no: 2, current_version_no: 2, latest_sent_version_no: 1,
    updated_at: "2026-12-17T08:15:00+00:00", ...over });
  const replacedV1 = (validUntil: string, over: Partial<ProposalVersionRow> = {}) =>
    sent("2026-12-10", validUntil, { is_current: false, current_version_no: 2, ...over });

  it('a sent version 1 still valid: "Client has version 1: sent {date}, valid until {date}"', async () => {
    const until = addDays(TODAY, 20);
    page({ versions: [replacedV1(until), draftV2()] });
    await cardShows(`Client has version 1: sent ${fmtDate("2026-12-10")}, valid until ${fmtDate(until)}`);
  });

  it('an expired version 1: "Client has version 1: sent {date}, expired on {date}"', async () => {
    page({ versions: [replacedV1("2026-12-15", { status: "expired" }), draftV2()] });
    await cardShows(`Client has version 1: sent ${fmtDate("2026-12-10")}, expired on ${fmtDate("2026-12-15")}`);
  });

  it('an accepted version 1: "Client has version 1: sent {date}, accepted on {date}"', async () => {
    page({ versions: [replacedV1(addDays(TODAY, 20), { status: "accepted", outcome: "accepted", outcome_at: "2026-12-12T05:00:00+00:00",
      outcome_by: STAFF.user_id, outcome_by_name: STAFF.full_name, outcome_note: "E2E they agreed on a call" }), draftV2()] });
    await cardShows(`Client has version 1: sent ${fmtDate("2026-12-10")}, accepted on ${fmtDate("2026-12-12T05:00:00+00:00")}`);
  });

  it("also under a closed and under a voided latest version", async () => {
    const until = addDays(TODAY, 20);
    page({ versions: [replacedV1(until), draftV2({ status: "voided", frozen_at: "2026-12-17T09:00:00+00:00", approval_type: "price_exception",
      needs_approval: true, request_id: REQ, request_decision: "approved", send_blocker: "approval_needed" })],
    requests: [decidedRow(21, "approved", "2026-12-17T10:00:00+00:00", { ...proposalRequest({}, 2), status: "voided", decision: "approved",
      voided_at: "2026-12-18T10:00:00+00:00", void_reason: "E2E void: fixture only" })] });
    await cardShows(`Client has version 1: sent ${fmtDate("2026-12-10")}, valid until ${fmtDate(until)}`);
    cleanup();
    page({ lead: openLead({ stage: "won", is_open: false, won_note: "E2E signed up", closed_at: "2026-12-18T09:00:00+00:00", next_followup: null }),
      versions: [replacedV1(until), draftV2({ status: "closed", frozen_at: "2026-12-17T09:00:00+00:00", approval_type: "price_exception",
        needs_approval: true, request_id: REQ, request_decision: "no_longer_needed", send_blocker: "lead_closed" })],
      requests: [decidedRow(21, "no_longer_needed", "2026-12-18T09:00:00+00:00", { ...proposalRequest({}, 2), status: "no_longer_needed",
        decision: "no_longer_needed", decided_by: null, decider_name: null, closed_because: "won" })] });
    await cardShows(`Client has version 1: sent ${fmtDate("2026-12-10")}, valid until ${fmtDate(until)}`);
  });

  it("not under a sent latest version (the row already says it)", async () => {
    page({ versions: [sent("2026-12-10", addDays(TODAY, 20))] });
    const t = await cardShows("PR-00031 · Version 1");
    expect(t).not.toContain("Client has version");
  });
});

// ---------------------------------------------------------------------------------------------
describe("05b controls (P6, approved 2026-12-24)", () => {
  it("an accepted proposal on an open lead: the card's accepted row, the S-L-ACCEPTED strip and \"Mark won\"", async () => {
    page({ versions: [sent("2026-12-10", addDays(TODAY, 20), { status: "accepted", outcome: "accepted", outcome_at: "2026-12-12T05:00:00+00:00",
      outcome_by: STAFF.user_id, outcome_by_name: STAFF.full_name, outcome_note: "E2E they agreed on a call" })] });
    await waitFor(() => expect(textOf(document.body)).toContain(`Accepted on ${fmtDate("2026-12-12T05:00:00+00:00")}. ${SPACE_REMINDER}`));
    expect(screen.getByText("Proposal PR-00031 accepted")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mark won" })).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------
describe("Won and Lost sheets: one line per waiting proposal request (ux §3)", () => {
  const LINE1 = "The waiting approval request for proposal PR-00031, version 1 will close as no longer needed.";
  const LINE2_REQ = "The waiting approval request for proposal PR-00032, version 2 will close as no longer needed.";
  const EXT_LINE = "The waiting request for more time will close as no longer needed.";
  const waitingProposal = proposalRequest({ status: "waiting" });
  const waitingProposal2 = approvalRow(22, { id: uid(6522), type: "deposit_change", extend_until: null, target_type: "proposal_version",
    target_id: P2, target_version: 2, terms: {}, requested_at: "2026-12-16T07:00:00+00:00" });

  async function sheet(button: "Won" | "Lost", requests: FakeRow[], ext: FakeRow[] = []) {
    page({ versions: [ver()], requests, ext });
    const open = await screen.findByRole("button", { name: button });
    await act(async () => { fireEvent.click(open); });
    return screen.getByRole("dialog", { name: button === "Won" ? "Mark as won" : "Close as lost" });
  }

  for (const button of ["Won", "Lost"] as const) {
    it(`${button}: one line per waiting proposal request`, async () => {
      const s = await sheet(button, [waitingProposal, waitingProposal2]);
      await waitFor(() => expect(textOf(s)).toContain(LINE1));
      expect(textOf(s)).toContain(LINE2_REQ);
      expect(textOf(s)).not.toContain(EXT_LINE);
    });

    it(`${button}: beside 04's extension line, which stays as it is`, async () => {
      const s = await sheet(button, [waitingProposal, approvalRow(23, { id: uid(6523) })],
        [{ lead_id: LEAD_ID, extended_until: null, extended_at: null, extension_active: false, extension_count: 0, extension_waiting: true }]);
      await waitFor(() => expect(textOf(s)).toContain(LINE1));
      expect(textOf(s)).toContain(EXT_LINE);
    });
  }
});

// ---------------------------------------------------------------------------------------------
describe("Won and Lost sheets: fallbacks when a read fails (ux §3, designer 2026-12-22)", () => {
  const NOREF_ONE = "The waiting approval request for version 1 of a proposal on this lead will close as no longer needed.";
  const NOREF_MANY = "The 2 waiting approval requests for proposals on this lead will close as no longer needed.";
  const NOAPPROVALS = "Any waiting approval request for a proposal on this lead will close as no longer needed.";
  const LINE1 = "The waiting approval request for proposal PR-00031, version 1 will close as no longer needed.";
  const waitingProposal = proposalRequest({ status: "waiting" });
  const waitingProposal2 = approvalRow(22, { id: uid(6522), type: "deposit_change", extend_until: null, target_type: "proposal_version",
    target_id: P2, target_version: 2, terms: {}, requested_at: "2026-12-16T07:00:00+00:00" });
  const fail500: FakeAnswer = { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E read failed" } };
  const refsFail = (req: FakeRequest) => (req.path === "/rest/v1/proposals" ? fail500 : undefined);
  const approvalsFail = (req: FakeRequest) => (req.path === "/rest/v1/approval_overview" ? fail500 : undefined);

  async function sheet(button: "Won" | "Lost", o: { requests?: FakeRow[]; fail?: (req: FakeRequest) => FakeAnswer | undefined }) {
    // The Won form (14) needs a location: this lead has one
    const fake = page({ lead: { ...openLead(), location_ids: [uid(6599)] }, versions: [ver()], requests: o.requests ?? [], fail: o.fail });
    const open = await screen.findByRole("button", { name: button });
    await act(async () => { fireEvent.click(open); });
    return { fake, s: screen.getByRole("dialog", { name: button === "Won" ? "Mark as won" : "Close as lost" }) };
  }
  /** Fills the sheet and presses its main button; the rpc must go out whatever the reads did */
  async function finish(button: "Won" | "Lost", s: HTMLElement, fake: ReturnType<typeof fakePostgrest>) {
    if (button === "Won") {
      await act(async () => { fireEvent.change(within(s).getByRole("textbox", { name: /^What did they sign up for/ }), { target: { value: "E2E 6 seats at Harbour" } }); });
      await act(async () => { fireEvent.click(within(s).getByRole("button", { name: "Mark won" })); });
      await waitFor(() => expect(fake.requests.filter((r) => r.path === "/rest/v1/rpc/win_lead").length).toBe(1));
    } else {
      const select = within(s).getByRole("combobox") as HTMLSelectElement;
      await waitFor(() => expect(Array.from(select.options).some((o) => o.value === "plans_changed")).toBe(true));
      await act(async () => { fireEvent.change(select, { target: { value: "plans_changed" } }); });
      await act(async () => { fireEvent.click(within(s).getByRole("button", { name: "Close as lost" })); });
      await waitFor(() => expect(fake.requests.filter((r) => r.path === "/rest/v1/rpc/close_lead_lost").length).toBe(1));
    }
  }

  for (const button of ["Won", "Lost"] as const) {
    it(`${button}: S-WON-LOST-NOREF, one waiting request: the version-only line; marking still goes through`, async () => {
      const { fake, s } = await sheet(button, { requests: [waitingProposal], fail: refsFail });
      await waitFor(() => expect(textOf(s)).toContain(NOREF_ONE));
      expect(textOf(s)).not.toContain(LINE1);
      expect(textOf(s)).not.toContain(NOAPPROVALS);
      await finish(button, s, fake);
    });

    it(`${button}: S-WON-LOST-NOREF, two waiting requests: one line with the count`, async () => {
      const { fake, s } = await sheet(button, { requests: [waitingProposal, waitingProposal2], fail: refsFail });
      await waitFor(() => expect(textOf(s)).toContain(NOREF_MANY));
      expect(textOf(s)).not.toContain(NOREF_ONE);
      expect(textOf(s)).not.toContain("for version 2 of a proposal");
      expect(textOf(s).split("will close as no longer needed.").length - 1).toBe(1);
      await finish(button, s, fake);
    });

    it(`${button}: S-WON-LOST-NOAPPROVALS: the general line when the approvals read fails; marking still goes through`, async () => {
      const { fake, s } = await sheet(button, { fail: approvalsFail });
      await waitFor(() => expect(textOf(s)).toContain(NOAPPROVALS));
      expect(textOf(s)).not.toContain(NOREF_ONE);
      await finish(button, s, fake);
    });
  }
});

// ---------------------------------------------------------------------------------------------
describe("the Extensions card and the flag banner show extension requests only (ux §3)", () => {
  const waitingProposal = proposalRequest({ status: "waiting", lead_contact_name: "E2E Flag Contact" });

  it("the Extensions card lists the extension request, not the proposal request", async () => {
    page({ versions: [ver()], requests: [waitingProposal, decidedRow(24, "approved", "2026-12-05T05:00:00+00:00", { id: uid(6524) })] });
    const ext = (await screen.findByRole("heading", { name: "Extensions", level: 2 })).closest("section") as HTMLElement;
    await waitFor(() => expect(textOf(ext)).toContain("E2E decision 24"));
    expect(textOf(ext)).not.toContain("Price exception");
    expect(textOf(ext)).not.toContain("E2E reason: a two-year term");
  });

  it("a flagged lead with only a waiting proposal request: the banner offers \"Ask for more time\", not a waiting extension", async () => {
    page({ lead: leadRow({ attempts: 4, unanswered_attempts: 4 }), versions: [ver()], requests: [waitingProposal] });
    await screen.findByRole("button", { name: "Ask for more time" });
    expect(textOf(document.body)).not.toContain("for more time until");
    expect(screen.queryByRole("button", { name: "Withdraw request" })).toBeNull();
  });
});
