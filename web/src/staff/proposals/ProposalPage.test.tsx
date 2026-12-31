// The proposal page (ux §6; spec 05 State map rows "Page states (§6.4)" and, from step 5, the panels, the send
// panel and copy; plan 05 step 4a part 1, against step 4b). Tester-owned.
// Part 1 (step 4): S-P-LOADING, S-P-ERROR, S-P-NOT-FOUND (both forms), S-P-NOPERM-LANDLORD (checked before any
// read), the version picker, and a draft version rendering the editor. Red until 4b: ./ProposalPage doesn't exist.
// Part 2 (step 5, plan 05 step 5a, against step 5b): the read-only view (ux §6.1, incl. "Priced on the tariff from
// {date}" from one tariffs read, A-R1), every 05a status panel (§6.2), the closed-lead line, where "Make changes" and
// "Ask again" show (presence only: their sheets come in step 6), the send panel (§6.3: show/hide rule, S-SEND-BLOCKED
// 4 × 2, the valid-until field), copy (S-CT-COPIED, S-CT-FALLBACK, AC-U13), the reduced "Copy or print again" panel,
// AC-U7, the print link (Q-S1 = (c)), and accepted, declined and discarded versions as ux §15.1 (P-D4) says. Part 2
// uses fixtures/proposal-page.ts: Settings say 21 validity days and a sent version keeps its own plan days, so a
// fixed 30 or the setting's 2/5/10/20 in code shows up. Dates relative to today come from day(n).
//
// Rendered at /proposals/:id and /proposals/:id/versions/:n on the fake PostgREST with the made-up catalogue in
// fixtures/proposal-editor.ts. The signed-in user is STAFF unless a case says otherwise.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route, Routes, useLocation, useNavigate } from "react-router-dom";

const SUPABASE_URL = "https://proposal-page-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://proposal-page-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import ProposalPage from "./ProposalPage";
import type { Lead, Person } from "../leads/data";
import type { PriceListRow, ProposalLineRow, ProposalVersionRow } from "./data";
import { proposalText } from "./text";
import { fmtDate, fmtDateTime } from "../../shared/format";
import { fakePostgrest, type FakeAnswer, type FakeRequest, type FakeRow } from "../../fixtures/postgrest";
import { BOTH_SUPERS, LANDLORD, PEOPLE, STAFF, STAFF_TWO, SUPER_A, SUPER_B, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";
import {
  ED_LEAD, GARDEN, LOCATION_ROWS, P, REQ1, SERVICE_ROWS, SETTINGS_ROWS, T_DD_H, T_PC_H, V2, carriedPair, edDraft, edLead, edLine,
  priceList, tariffRows,
} from "../../fixtures/proposal-editor";
import {
  LOST_REASONS, NOTE, PAGE_SETTINGS, RICH_LOCATIONS, RICH_PROPOSAL_LOCATIONS, STORED_TERMS, acceptedVersion, acceptedWithLaterDraft, approvedFrozen,
  approvedReq, belowLine, closedReq, closedVersion, day, declinedVersion, discardedVersion, draftAtTariff, draftNeedsApproval,
  expiredVersion, lostLead, rejectedReq, rejectedVersion, repricedList, repricedTariffs, replacedAfterSent, replacedPair, sentVersion, voidedReq,
  voidedVersion, waitingReq, waitingVersion, withdrawnReq, withdrawnVersion,
} from "../../fixtures/proposal-page";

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
// 05b (approved by Sankar, 2026-12-24, P1-P4): the four cases that asserted 05b's controls absent now assert them present
describe("05b controls (were: 05a interim, absent)", () => {
  it('a draft shows "Save draft" and "Discard"', async () => {
    page();
    expect(await screen.findByRole("button", { name: "Save draft" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy();
  });

  it('S-P-SENT: "Accepted", "Declined" and "Make changes" in the "Sent" panel', async () => {
    open2({ versions: [sentVersion(day(-3), day(27))] });
    const a = await actions("Sent");
    expect(within(a).getByRole("button", { name: "Make changes" })).toBeTruthy();
    expect(within(a).getByRole("button", { name: "Accepted" })).toBeTruthy();
    expect(within(a).getByRole("button", { name: "Declined" })).toBeTruthy();
  });

  it('S-P-ACCEPTED: the "Accepted" panel, with "Mark won" as its only action, and the copy panel', async () => {
    open2({ versions: [acceptedVersion()] });
    const p = await panel("Accepted");
    await shows(p, ACCEPTED_BODY);
    expect(within(await actions("Accepted")).getAllByRole("button").map(textOf)).toEqual(["Mark won"]);
    expect(await screen.findByRole("heading", { name: "Copy or print again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy text" })).toBeTruthy();
  });

  it('S-P-DECLINED: the "Declined" panel, with "Make changes" as its only action, and the copy panel', async () => {
    open2({ versions: [declinedVersion()] });
    const p = await panel("Declined");
    await shows(p, DECLINED_BODY);
    expect(within(await actions("Declined")).getAllByRole("button").map(textOf)).toEqual(["Make changes"]);
    expect(await screen.findByRole("heading", { name: "Copy or print again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy text" })).toBeTruthy();
  });

  it('S-P-DISCARDED: the "Discarded" panel, with no action and no copy panel', async () => {
    open2({ versions: [discardedVersion()] });
    const p = await panel("Discarded");
    await shows(p, DISCARDED_BODY);
    expect(within(p).queryAllByRole("button")).toEqual([]);
    expect(screen.queryByRole("button", { name: "Make changes" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Copy or print again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy text" })).toBeNull();
  });
});

// =============================================================================================
// Part 2 (step 5): helpers
// =============================================================================================
afterEach(() => { delete (navigator as unknown as Record<string, unknown>).clipboard; });

type Tables = Record<string, FakeRow[]>;
type Opts2 = {
  versions: ProposalVersionRow[]; lines?: ProposalLineRow[]; requests?: FakeRow[]; me?: Person; lead?: Lead;
  prices?: PriceListRow[]; tariffs?: FakeRow[]; locations?: FakeRow[];
  rpc?: (fn: string, args: Record<string, unknown>, t: Tables) => FakeAnswer;
};

/** The proposal page on the fake PostgREST with the part-2 settings, locations and lost reasons */
function open2(o: Opts2, path = `/proposals/${P}`) {
  const tables: Tables = {
    lead_overview: asRows([o.lead ?? edLead()]), proposal_price_list: asRows(o.prices ?? priceList()), locations: o.locations ?? asRows(RICH_LOCATIONS),
    services: asRows(SERVICE_ROWS), tariffs: o.tariffs ?? asRows(tariffRows()), settings: asRows(PAGE_SETTINGS), staff_users: asRows(PEOPLE),
    proposal_version_overview: asRows(o.versions), proposal_lines: asRows(o.lines ?? [edLine()]),
    approval_overview: o.requests ?? [], proposals: asRows([{ id: P, ref: "PR-00041", lead_id: ED_LEAD }]),
    lead_activities: [], lead_extension_state: [], ref_items: asRows(LOST_REASONS), aggregators: [],
  };
  const rpc = o.rpc ?? (() => ({ status: 200, body: null }));
  const fake = fakePostgrest({ url: SUPABASE_URL, tables, rpc: (fn, a) => rpc(fn, (a ?? {}) as Record<string, unknown>, tables) });
  vi.stubGlobal("fetch", fake.fetch);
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
  return { ...view, fake, tables };
}

/** The Card (a <section>) holding the h2 `name`: a status panel, the send panel or a read-only section */
async function panel(name: string): Promise<HTMLElement> {
  const h = await screen.findByRole("heading", { level: 2, name });
  return (h.closest("section") ?? h.parentElement) as HTMLElement;
}
/** A status panel's actions: the group labelled by its heading (ux §6.2, AC-U1) */
async function actions(heading: string): Promise<HTMLElement> {
  await screen.findByRole("heading", { level: 2, name: heading });
  return screen.getByRole("group", { name: heading });
}
/** Waits until `el`'s text contains `text` (the panel's facts come from reads that may finish after its heading) */
const shows = (el: HTMLElement, text: string) => waitFor(() => expect(textOf(el)).toContain(text));
const rpcs = (fake: ReturnType<typeof fakePostgrest>) => fake.requests.filter((r) => r.path.startsWith("/rest/v1/rpc/"));
const noButton = (name: string) => expect(screen.queryByRole("button", { name })).toBeNull();
const noSendPanel = () => {
  expect(screen.queryByRole("heading", { name: "Send this version" })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Copy or print again" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Copy text" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Mark as sent" })).toBeNull();
};

/** The single control wrapped by the <label> whose caption (first element) is `caption` (AC-U1) */
function fieldBy(scope: HTMLElement, caption: string | RegExp): HTMLInputElement {
  const match = (t: string) => (typeof caption === "string" ? t === caption : caption.test(t));
  const labels = Array.from(scope.querySelectorAll("label")).filter((l) => l.firstElementChild && match(textOf(l.firstElementChild)));
  if (labels.length !== 1) throw new Error(`${labels.length} labels "${String(caption)}"`);
  const controls = labels[0].querySelectorAll<HTMLInputElement>("input, select, textarea");
  if (controls.length !== 1) throw new Error(`label "${String(caption)}" wraps ${controls.length} controls`);
  return controls[0];
}
const describedBy = (el: HTMLElement) => (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)
  .map((id) => { const d = document.getElementById(id); return d ? textOf(d) : ""; }).join(" ");
const change = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); fireEvent.blur(el); });
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });

/** The toast live region (shared/ui's ToastProvider) */
const toasts = () => Array.from(document.querySelectorAll('[aria-live="polite"]')).find((e) => e.className.includes("fixed"));

/** Exactly what the page should copy: proposalText() for this version, its lines and the page's valid-until date */
const clientText = (v: ProposalVersionRow, lines: ProposalLineRow[], validUntil: string) => proposalText({
  version: v, lines, contactName: v.lead_contact_name, company: v.lead_company, locations: RICH_PROPOSAL_LOCATIONS,
  preparerName: v.prepared_by_name ?? "", validUntil, datePrepared: v.created_at.slice(0, 10),
});
function stubClipboard(writeText?: (t: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { value: writeText ? { writeText } : undefined, configurable: true });
}

const REQ_AT = fmtDateTime("2026-12-18T05:00:00+00:00");
const DEC_AT = fmtDateTime("2026-12-19T06:30:00+00:00");
const CLOSED_LINE = "This lead is closed. Reopen it to work on this proposal.";
const ACCEPTED_BODY = `${STAFF.full_name} recorded on 21 Dec 2026: "E2E note: they liked the window desks". E2E Proposals Contact agreed to the prices and terms in this version. Space isn't reserved until the security deposit is received.`;
const DECLINED_BODY = `${STAFF.full_name} recorded on 21 Dec 2026: E2E Plans changed (E2E detail: moving to another city). "E2E note: maybe next year"`;
const DISCARDED_BODY = `${STAFF.full_name} discarded it on 21 Dec 2026: "E2E reason: the client went quiet". It was never sent.`;
const BANNED = ["reserved for you", "booked", "held for", "blocked for", "confirmed space", "your space"];

/** A two-line approved version: 6 hot desks at ₹3,500 (below) and a private cabin at tariff; the view's GST is a paisa above the lines' */
function twoLineApproved() {
  const v = approvedFrozen({ term_months: 12, monthly_paise: 3360000, tariff_monthly_paise: 3660000, gst_paise: 604801,
    total_paise: 3964801, deposit_paise: 6720000, tariff_deposit_paise: 6720000, line_count: 2 });
  const lines = [belowLine(), edLine({ id: uid(6455), position: 2, service_code: "E2E-PC", tariff_id: T_PC_H, service_name: "E2E Private Cabin",
    per: "cabin", quantity: 1, tariff_paise: 1260000, price_paise: 1260000, tariff_deposit_paise: 2520000, notice_months: 1,
    min_commitment_months: 12 })];
  // The cabin's tariff version is from 1 Oct 2026 (today's price list still says 1 Apr), so the date must come from tariffs
  const tariffs = asRows(tariffRows().map((t) => (t.id === T_PC_H ? { ...t, effective_from: "2026-10-01" } : t)));
  return { v, lines, tariffs };
}

// =============================================================================================
describe("read-only view (ux §6.1; A-R1; AC-U7)", () => {
  it('lines in words with their result, "Priced on the tariff from {date}" from one tariffs read, the sections, the stored terms, the view\'s money and "Prepared by"', async () => {
    const { v, lines, tariffs } = twoLineApproved();
    const { fake } = open2({ versions: [v], lines, tariffs, requests: [approvedReq()] });
    const offering = await panel("What you're offering");
    await waitFor(() => expect(textOf(offering)).toContain("Priced on the tariff from 1 Oct 2026"));
    const t = textOf(offering);
    expect(t).toContain("E2E Hot Desk at E2E Harbour Centre: 6 seats at ₹3,500 per seat a month = ₹21,000 a month");
    expect(t).toContain("₹500 below tariff per seat (12.5%)");
    expect(t).toContain("E2E Private Cabin at E2E Harbour Centre: 1 cabin at ₹12,600 per cabin a month = ₹12,600 a month");
    expect(t).toContain("At tariff");
    expect(t).toContain("Priced on the tariff from 1 Apr 2026");
    await settle();
    const reads = fake.to("tariffs");
    expect(reads.length).toBe(1);
    const ids = (reads[0].url.searchParams.get("id") ?? "").replace(/^in\.\(|\)$/g, "").split(",").sort();
    expect(ids).toEqual([lines[0].tariff_id, lines[1].tariff_id].sort());
    await shows(await panel("Deposit, notice and term"), "₹67,200");
    const avail = textOf(await panel("Availability note and terms"));
    expect(avail).toContain(NOTE);
    expect(avail).toContain(STORED_TERMS);
    await shows(await panel("Summary"), "Monthly total: ₹33,600 + GST ₹6,048.01 (18%) = ₹39,648.01 a month");
    expect(textOf(document.body)).toContain(`Prepared by ${STAFF.full_name} on 20 Dec 2026`);
    // Read-only: no builder
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Line 1" })).toBeNull();
    expect(document.querySelectorAll("input:not([type=date]), select, textarea").length).toBe(0);
  });

  it('AC-U7: one h1 "Proposal PR-00041"; the sections and panels are h2s; dates are <time> with a valid dateTime', async () => {
    const { v, lines, tariffs } = twoLineApproved();
    open2({ versions: [v], lines, tariffs, requests: [approvedReq()] });
    await panel("Send this version");
    await waitFor(() => expect(textOf(document.body)).toContain("Priced on the tariff from 1 Oct 2026"));
    expect(screen.getAllByRole("heading", { level: 1 }).map(textOf)).toEqual(["Proposal PR-00041"]);
    const h2 = screen.getAllByRole("heading", { level: 2 }).map(textOf);
    for (const name of ["Approved: ready to send", "Send this version", "What you're offering", "Deposit, notice and term",
      "Availability note and terms", "Summary"]) expect(h2).toContain(name);
    const times = Array.from(document.querySelectorAll("time"));
    for (const el of times) expect(Number.isNaN(Date.parse(el.getAttribute("dateTime") ?? ""))).toBe(false);
    const at = (text: string) => times.find((el) => textOf(el) === text);
    expect(at("1 Apr 2026")?.getAttribute("dateTime")).toBe("2026-04-01");
    expect(at("1 Oct 2026")?.getAttribute("dateTime")).toBe("2026-10-01");
    expect(at("20 Dec 2026")).toBeTruthy();
    expect(at(DEC_AT)).toBeTruthy();
  });
});

// =============================================================================================
describe("status panels (ux §6.2)", () => {
  it('S-P-DRAFT-AT-TARIFF: "Draft", its body, the builder, the send panel; no "Ask for approval", "Make changes" or "Ask again"', async () => {
    open2({ versions: [draftAtTariff()] });
    const p = await panel("Draft");
    await shows(p, "No approval needed. Save any changes, then copy or print it below and mark it sent.");
    expect(await screen.findByRole("button", { name: "Save draft" })).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 2, name: "Send this version" })).toBeTruthy();
    noButton("Ask for approval"); noButton("Make changes"); noButton("Ask again");
  });

  it('S-P-DRAFT-NEEDS-APPROVAL: "Draft: needs approval", the reason in words and {deciders}; "Ask for approval" in its group; no send panel', async () => {
    open2({ versions: [draftNeedsApproval()], lines: [belowLine()] });
    const p = await panel("Draft: needs approval");
    await shows(p, `E2E Hot Desk at E2E Harbour Centre is below tariff. ${BOTH_SUPERS} must approve it before it can be sent.`);
    expect(within(await actions("Draft: needs approval")).getByRole("button", { name: "Ask for approval" })).toBeTruthy();
    await screen.findByRole("group", { name: "Line 1" });
    noSendPanel();
    noButton("Make changes"); noButton("Ask again");
  });

  it('S-P-DRAFT-CARRIED: "Draft: approved" with version 1\'s approval by {decider} on {date}; the send panel; no "Ask for approval" or "Make changes"', async () => {
    const { v1, v2, lines } = carriedPair();
    open2({ versions: [v1, v2], lines, requests: [approvedReq()] });
    const p = await panel("Draft: approved");
    await shows(p, `Version 1's approval by ${SUPER_B.full_name} on 19 Dec 2026 still applies, because the prices, deposit, notice and term are the same. You can still edit this draft. Changing any of those means asking for approval again. Save any changes, then copy or print it below and mark it sent.`);
    expect(await screen.findByRole("heading", { level: 2, name: "Send this version" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Save draft" })).toBeTruthy();
    noButton("Ask for approval"); noButton("Make changes"); noButton("Ask again");
  });

  it("S-P-DRAFT-NEEDS-APPROVAL, a super admin (10 AC-8): they or the other one must approve it", async () => {
    open2({ me: SUPER_A, versions: [draftNeedsApproval()], lines: [belowLine()] });
    await shows(await panel("Draft: needs approval"), `You or ${SUPER_B.full_name} must approve it before it can be sent.`);
  });

  it('S-P-WAITING, the requester: who asked whom and when, the waiting text, the reason, "Withdraw request" and the note; no "Decide in Approvals"', async () => {
    open2({ versions: [waitingVersion()], lines: [belowLine()], requests: [waitingReq()] });
    const p = await panel("Waiting for approval");
    await shows(p, "To change it, withdraw the request first.");
    const t = textOf(p);
    expect(t).toContain(`${STAFF.full_name} asked ${BOTH_SUPERS} on ${REQ_AT}. Waiting 2 working days.`);
    expect(t).toContain('Reason: "E2E reason: a two-year commitment"');
    expect(t).toContain("To change it, withdraw the request first.");
    expect(t).not.toContain("It has waited longer than");
    expect(within(await actions("Waiting for approval")).getByRole("button", { name: "Withdraw request" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Decide in Approvals" })).toBeNull();
    noButton("Make changes"); noButton("Ask again");
    noSendPanel();
  });

  it('S-P-WAITING, other staff: no "Withdraw request" and no "Decide in Approvals"', async () => {
    open2({ me: STAFF_TWO, versions: [waitingVersion()], lines: [belowLine()], requests: [waitingReq()] });
    const p = await panel("Waiting for approval");
    await shows(p, `${STAFF.full_name} asked ${BOTH_SUPERS} on ${REQ_AT}. Waiting 2 working days.`);
    noButton("Withdraw request");
    expect(screen.queryByRole("link", { name: "Decide in Approvals" })).toBeNull();
  });

  it('S-P-WAITING, a super admin who didn\'t ask: "Withdraw request" and the quiet link "Decide in Approvals" to /approvals', async () => {
    open2({ me: SUPER_A, versions: [waitingVersion()], lines: [belowLine()], requests: [waitingReq()] });
    const group = await actions("Waiting for approval");
    expect(within(group).getByRole("button", { name: "Withdraw request" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Decide in Approvals" }).getAttribute("href")).toBe("/approvals");
    await shows(await panel("Waiting for approval"), `${STAFF.full_name} asked ${BOTH_SUPERS} on ${REQ_AT}.`);
  });

  it('S-P-WAITING, a super admin\'s own request (10 AC-8): who was told, "Withdraw request" and "Decide in Approvals"', async () => {
    const req = waitingReq({ requested_by: SUPER_A.user_id, requester_name: SUPER_A.full_name });
    open2({ me: SUPER_A, versions: [waitingVersion()], lines: [belowLine()], requests: [req] });
    await shows(await panel("Waiting for approval"), `${SUPER_A.full_name} asked ${SUPER_B.full_name} on ${REQ_AT}. Waiting 2 working days.`);
    expect(within(await actions("Waiting for approval")).getByRole("button", { name: "Withdraw request" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Decide in Approvals" }).getAttribute("href")).toBe("/approvals");
  });

  it('S-P-WAITING, overdue: the "Overdue" badge and "It has waited longer than {escalation setting} working days."', async () => {
    open2({ versions: [waitingVersion()], lines: [belowLine()], requests: [waitingReq({ waiting_working_days: 6, overdue: true })] });
    const p = await panel("Waiting for approval");
    await shows(p, "It has waited longer than 5 working days.");
    const t = textOf(p);
    expect(t).toContain("Waiting 6 working days.");
    expect(t).toContain("Overdue");
    expect(t).toContain("It has waited longer than 5 working days.");
  });

  it('S-P-APPROVED: "Approved: ready to send", by whom, when and why; "Make changes"; no "Ask again"', async () => {
    open2({ versions: [approvedFrozen()], lines: [belowLine()], requests: [approvedReq()] });
    const p = await panel("Approved: ready to send");
    await shows(p, `Approved by ${SUPER_B.full_name} on ${DEC_AT}: "E2E decision: fine for two years". Copy or print it below, send it yourself, then mark it sent.`);
    expect(within(await actions("Approved: ready to send")).getByRole("button", { name: "Make changes" })).toBeTruthy();
    noButton("Ask again");
  });

  it('S-P-REJECTED: who rejected it, when and why, then version {n+1}; "Make changes" and "Ask again"; no send panel', async () => {
    open2({ versions: [rejectedVersion()], lines: [belowLine()], requests: [rejectedReq()] });
    const p = await panel("Rejected");
    await shows(p, `${SUPER_B.full_name} rejected it on ${DEC_AT}: "E2E decision: too far below for one year". This version can't be sent. Make changes to start version 2, or ask again with more detail.`);
    const group = await actions("Rejected");
    expect(within(group).getByRole("button", { name: "Make changes" })).toBeTruthy();
    expect(within(group).getByRole("button", { name: "Ask again" })).toBeTruthy();
    noSendPanel();
  });

  it('S-P-WITHDRAWN: who withdrew it, when and why; "Ask again" and "Make changes"; no send panel', async () => {
    open2({ versions: [withdrawnVersion()], lines: [belowLine()], requests: [withdrawnReq()] });
    const p = await panel("Approval request withdrawn");
    await shows(p, `${STAFF.full_name} withdrew the request on ${DEC_AT}: "E2E withdraw: the client asked for a cabin instead". This version can't be sent unless you ask again.`);
    const group = await actions("Approval request withdrawn");
    expect(within(group).getByRole("button", { name: "Ask again" })).toBeTruthy();
    expect(within(group).getByRole("button", { name: "Make changes" })).toBeTruthy();
    noSendPanel();
  });

  it('S-P-NO-LONGER-NEEDED, lead still closed: "Request closed", the lead was lost on {date}; the closed-lead line; no actions', async () => {
    open2({ lead: lostLead(), versions: [closedVersion(false)], lines: [belowLine()], requests: [closedReq("lost")] });
    const p = await panel("Request closed");
    await shows(p, "The approval request closed without a decision because the lead was lost on 19 Dec 2026.");
    const t = textOf(p);
    expect(t).not.toContain("To send this version, ask for approval again or make changes.");
    expect(textOf(document.body)).toContain(CLOSED_LINE);
    noButton("Ask again"); noButton("Make changes");
    noSendPanel();
  });

  it('S-P-NO-LONGER-NEEDED, lead reopened: the extra sentence; "Ask again" and "Make changes"; no closed-lead line', async () => {
    open2({ versions: [closedVersion(true)], lines: [belowLine()], requests: [closedReq("won")] });
    const p = await panel("Request closed");
    await shows(p, "The approval request closed without a decision because the lead was won on 19 Dec 2026. To send this version, ask for approval again or make changes.");
    const group = await actions("Request closed");
    expect(within(group).getByRole("button", { name: "Ask again" })).toBeTruthy();
    expect(within(group).getByRole("button", { name: "Make changes" })).toBeTruthy();
    expect(textOf(document.body)).not.toContain(CLOSED_LINE);
    noSendPanel();
  });

  it('S-P-VOIDED: "Approval cancelled", who approved it and when, when and why it was cancelled, "(Approvals shows it as Voided.)"; "Ask again" and "Make changes"', async () => {
    open2({ versions: [voidedVersion()], lines: [belowLine()], requests: [voidedReq()] });
    const p = await panel("Approval cancelled");
    await shows(p, `${SUPER_B.full_name} approved it on ${DEC_AT}, but the approval was cancelled on ${fmtDateTime("2026-12-20T09:15:00+00:00")}: E2E void: the terms were changed. (Approvals shows it as Voided.) This version can't be sent. Ask again, or make changes to start version 2.`);
    const group = await actions("Approval cancelled");
    expect(within(group).getByRole("button", { name: "Ask again" })).toBeTruthy();
    expect(within(group).getByRole("button", { name: "Make changes" })).toBeTruthy();
    noSendPanel();
  });

  it('S-P-SENT: who sent it and when, valid until with days left, the space sentence, the version\'s own plan dates; "Make changes", no "Ask again" (AC-U12)', async () => {
    const on = day(-3);
    open2({ versions: [sentVersion(on, day(27))] });
    const p = await panel("Sent");
    await shows(p, "Planned follow-ups:");
    const t = textOf(p);
    expect(t).toContain(`${STAFF.full_name} marked it sent on ${fmtDate(on)}. Prices are valid until ${fmtDate(day(27))} (27 days left). Space isn't reserved: it stays subject to availability until the security deposit is received.`);
    expect(t).toContain(`Planned follow-ups: ${fmtDate(day(0))}, ${fmtDate(day(4))}, ${fmtDate(day(9))} and ${fmtDate(day(22))}.`);
    expect(within(await actions("Sent")).getByRole("button", { name: "Make changes" })).toBeTruthy();
    noButton("Ask again");
    const body = textOf(document.body).toLowerCase();
    for (const phrase of BANNED) expect(body).not.toContain(phrase);
  });

  it('S-P-EXPIRED: valid until {date}, no outcome, version {n+1} on today\'s tariff; "Make changes"', async () => {
    open2({ versions: [expiredVersion()] });
    const p = await panel("Expired");
    await shows(p, `The prices were valid until ${fmtDate(day(-10))}, and no outcome was recorded. To offer again, make changes: version 2 is checked against today's tariff.`);
    expect(within(await actions("Expired")).getByRole("button", { name: "Make changes" })).toBeTruthy();
    noButton("Ask again");
  });

  describe("S-P-REPLACED: each optional sentence alone; \"Open version 2\"; no \"Make changes\" or \"Ask again\" on an earlier version", () => {
    const OPENS = "This is an earlier version, kept as it was.";
    const cases: [string, () => Opts2, string | null][] = [
      ["never sent, no request", () => ({ versions: replacedPair() }), null],
      ["sent", () => ({ versions: replacedPair({ sent_at: "2026-12-10T05:00:00+00:00", sent_by: STAFF.user_id, sent_by_name: STAFF.full_name,
        sent_on: "2026-12-10", valid_until: "2026-12-31" }) }), "It was sent on 10 Dec 2026."],
      ["its approval carried over", () => ({
        versions: replacedPair({ request_id: REQ1, request_decision: "approved", applicable_approval_id: REQ1 },
          { status: "approved", carried_approval_id: REQ1, applicable_approval_id: REQ1 }),
        requests: [approvedReq()] }), "Its approval carried over to version 2."],
      ["its own approval cancelled", () => ({
        versions: replacedPair({ request_id: REQ1, request_decision: "approved" }), requests: [voidedReq()] }),
        "Its approval was cancelled on 20 Dec 2026: E2E void: the terms were changed."],
    ];
    const ALL = ["It was sent on", "Its approval carried over", "Its approval was cancelled on"];
    it.each(cases)("%s", async (_, opts, sentence) => {
      open2(opts(), `/proposals/${P}/versions/1`);
      const p = await panel("Replaced by version 2");
      await shows(p, sentence ? `${OPENS} ${sentence}` : OPENS);
      await settle();
      const t = textOf(p);
      for (const other of ALL) if (!sentence?.startsWith(other)) expect(t).not.toContain(other);
      expect(screen.getByRole("link", { name: "Open version 2" }).getAttribute("href")).toBe(`/proposals/${P}/versions/2`);
      noButton("Make changes"); noButton("Ask again");
      expect(screen.queryByRole("heading", { name: "Send this version" })).toBeNull();
    });
  });
});

// =============================================================================================
describe("on a closed lead (ux §6.2): every action except links is hidden, with the closed-lead line", () => {
  it("rejected: the panel and the line; no \"Make changes\" or \"Ask again\"", async () => {
    open2({ lead: lostLead(), versions: [rejectedVersion({ send_blocker: "lead_closed", lead_stage: "lost" })], lines: [belowLine()],
      requests: [rejectedReq()] });
    await shows(await panel("Rejected"), "This version can't be sent.");
    expect(textOf(document.body)).toContain(CLOSED_LINE);
    noButton("Make changes"); noButton("Ask again");
  });

  it('sent: the panel and the line; no "Make changes"', async () => {
    open2({ lead: lostLead(), versions: [sentVersion(day(-3), day(27), { lead_stage: "lost" })] });
    await shows(await panel("Sent"), "Prices are valid until");
    expect(textOf(document.body)).toContain(CLOSED_LINE);
    noButton("Make changes");
  });

  it('replaced: the line, and the link "Open version 2" stays', async () => {
    open2({ lead: lostLead(), versions: replacedPair({ lead_stage: "lost" }, { lead_stage: "lost" }) }, `/proposals/${P}/versions/1`);
    await panel("Replaced by version 2");
    expect(textOf(document.body)).toContain(CLOSED_LINE);
    expect(screen.getByRole("link", { name: "Open version 2" })).toBeTruthy();
  });
});

// =============================================================================================
describe("accepted, declined and discarded versions in 05a (ux §15.1; P-D4)", () => {
  it('S-P-ACCEPTED-INTERIM on an open lead: heading, body and "Mark the lead won when they sign up." (AC-U12)', async () => {
    open2({ versions: [acceptedVersion()] });
    const p = await panel("Accepted");
    await shows(p, `${ACCEPTED_BODY} Mark the lead won when they sign up.`);
    const t = textOf(p);
    expect(t.toLowerCase()).not.toMatch(new RegExp(BANNED.join("|")));
    expect(screen.getByRole("heading", { level: 2, name: "What you're offering" })).toBeTruthy();
  });

  it("S-P-ACCEPTED-INTERIM on a won lead: no \"Mark the lead won…\", and the closed-lead line", async () => {
    open2({ lead: lostLead({ stage: "won", lost_reason: null }), versions: [acceptedVersion({ lead_stage: "won" })] });
    const p = await panel("Accepted");
    await shows(p, ACCEPTED_BODY);
    const t = textOf(p);
    expect(t).not.toContain("Mark the lead won when they sign up.");
    expect(textOf(document.body)).toContain(CLOSED_LINE);
  });

  it("S-P-DECLINED-INTERIM: heading and body with the lost reason's label, the detail and the note", async () => {
    open2({ versions: [declinedVersion()] });
    await shows(await panel("Declined"), DECLINED_BODY);
    expect(screen.getByRole("heading", { level: 2, name: "What you're offering" })).toBeTruthy();
  });

  it("S-P-DECLINED-INTERIM on a closed lead: the closed-lead line", async () => {
    open2({ lead: lostLead(), versions: [declinedVersion({ lead_stage: "lost" })] });
    await shows(await panel("Declined"), DECLINED_BODY);
    expect(textOf(document.body)).toContain(CLOSED_LINE);
  });

  it("S-P-DISCARDED: with a reason, and without one", async () => {
    open2({ versions: [discardedVersion()] });
    await shows(await panel("Discarded"), DISCARDED_BODY);
    cleanup();
    open2({ versions: [discardedVersion({ discard_reason: null })] });
    await shows(await panel("Discarded"), `${STAFF.full_name} discarded it on 21 Dec 2026. It was never sent.`);
  });

  it("S-P-DISCARDED on a closed lead: the closed-lead line", async () => {
    open2({ lead: lostLead(), versions: [discardedVersion({ lead_stage: "lost" })] });
    await panel("Discarded");
    expect(textOf(document.body)).toContain(CLOSED_LINE);
  });

  it('the version pill reads "Version 2 · Accepted"', async () => {
    const [v1] = replacedPair({ sent_at: "2026-12-10T05:00:00+00:00", sent_on: "2026-12-10", valid_until: "2026-12-31" });
    const v2 = acceptedVersion({ id: V2, version_no: 2, current_version_no: 2, created_at: "2026-12-20T06:00:00+00:00" });
    open2({ versions: [v1, v2], lines: [edLine(), edLine({ id: uid(6456), version_id: V2 })] });
    await panel("Accepted");
    expect(within(screen.getByRole("group", { name: "Version" })).getAllByRole("button").map(textOf))
      .toEqual(["Version 2 · Accepted", "Version 1 · Replaced"]);
  });
});

// =============================================================================================
// Spec 05 T13 ("FR-1 amendment I1", plan 05 step 8c-fix): once version 1 is accepted, the current draft version 2 has
// send_blocker "accepted". Red by `npm run typecheck` (the fixture's "accepted" is not a SendBlocker) until data.ts
// gains it; the page itself needs no change in 05a (SendArea shows nothing for a blocker outside the line blockers).
describe("a later draft after an accepted version (T13)", () => {
  // P5 (approved by Sankar, 2026-12-24): 05b's panel replaces the "Draft" panel; the absences below are unchanged
  it('send_blocker "accepted": the "Version 1 was accepted" panel, and no "Send this version", "Mark as sent" or "Ask for approval"', async () => {
    open2({ versions: acceptedWithLaterDraft(), lines: [edLine(), edLine({ id: uid(6464), version_id: V2 })] });
    await shows(await panel("Version 1 was accepted"), "version 2 can't be changed or sent");
    noSendPanel();
    noButton("Ask for approval");
  });
});

// =============================================================================================
describe("send panel (ux §6.3)", () => {
  const DEFAULT = day(21);
  const ready: [string, () => Opts2][] = [
    ["S-P-DRAFT-AT-TARIFF", () => ({ versions: [draftAtTariff()] })],
    ["S-P-DRAFT-CARRIED", () => { const { v1, v2, lines } = carriedPair(); return { versions: [v1, v2], lines, requests: [approvedReq()] }; }],
    ["S-P-APPROVED", () => ({ versions: [approvedFrozen()], lines: [belowLine()], requests: [approvedReq()] })],
  ];

  it.each(ready)('%s: "Send this version" with "Prices valid until" (default today + the setting, min tomorrow, max today + 120, the hint), "Copy text", "Print or save as PDF" and "Mark as sent"', async (_, opts) => {
    const o = opts();
    open2(o);
    const p = await panel("Send this version");
    const date = fieldBy(p, "Prices valid until");
    expect(date.getAttribute("type")).toBe("date");
    expect(date.value).toBe(DEFAULT);
    expect(date.getAttribute("min")).toBe(day(1));
    expect(date.getAttribute("max")).toBe(day(120));
    await shows(p, "21 days from today by default. The client text uses this date.");
    expect(within(p).getByRole("button", { name: "Copy text" })).toBeTruthy();
    const version = o.versions.find((x) => x.is_current)!;
    const print = within(p).getByRole("link", { name: "Print or save as PDF" });
    expect(print.getAttribute("href")).toBe(`/proposals/${P}/versions/${version.version_no}/print?valid_until=${DEFAULT}`);
    expect(print.getAttribute("target")).toBe("_blank");
    expect(within(p).getByRole("button", { name: "Mark as sent" })).toBeTruthy();
    await shows(p, "Do this after you've sent it yourself.");
    expect(p.querySelector("ol")).toBeTruthy();
  });

  const never: [string, () => Opts2, string][] = [
    ["a draft that needs approval", () => ({ versions: [draftNeedsApproval()], lines: [belowLine()] }), "Draft: needs approval"],
    ["waiting", () => ({ versions: [waitingVersion()], lines: [belowLine()], requests: [waitingReq()] }), "Waiting for approval"],
    ["rejected", () => ({ versions: [rejectedVersion()], lines: [belowLine()], requests: [rejectedReq()] }), "Rejected"],
    ["withdrawn", () => ({ versions: [withdrawnVersion()], lines: [belowLine()], requests: [withdrawnReq()] }), "Approval request withdrawn"],
    ["closed", () => ({ versions: [closedVersion(true)], lines: [belowLine()], requests: [closedReq("won")] }), "Request closed"],
    ["voided", () => ({ versions: [voidedVersion()], lines: [belowLine()], requests: [voidedReq()] }), "Approval cancelled"],
    ["replaced before sending", () => ({ versions: replacedPair() }), "Replaced by version 2"],
    ["discarded", () => ({ versions: [discardedVersion()] }), "Discarded"],
  ];
  it.each(never)("never for %s (its panel shows instead)", async (_, opts, heading) => {
    const o = opts();
    open2(o, `/proposals/${P}/versions/1`);
    await panel(heading);
    await settle();
    noSendPanel();
    expect(screen.queryByRole("link", { name: "Print or save as PDF" })).toBeNull();
  });

  it.each([
    ["S-P-DRAFT-AT-TARIFF", () => ({ versions: [draftAtTariff()] })],
    ["S-P-DRAFT-CARRIED", () => { const { v1, v2, lines } = carriedPair(); return { versions: [v1, v2], lines, requests: [approvedReq()] }; }],
  ] as [string, () => Opts2][])('%s with unsaved changes: the whole panel is disabled, with "Save your changes first, so the client gets what\'s saved."', async (_, opts) => {
    open2(opts());
    let p = await panel("Send this version");
    const qty = fieldBy(screen.getByRole("group", { name: "Line 1" }), "Quantity");
    await change(qty, "7");
    await waitFor(() => expect(textOf(document.body)).toContain("Save your changes first, so the client gets what's saved."));
    p = await panel("Send this version");
    expect((within(p).getByRole("button", { name: "Copy text" }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(p).getByRole("button", { name: "Mark as sent" }) as HTMLButtonElement).disabled).toBe(true);
    expect(fieldBy(p, "Prices valid until").disabled).toBe(true);
    const print = within(p).queryByRole("link", { name: "Print or save as PDF" });
    if (print) expect(print.getAttribute("aria-disabled")).toBe("true");
  });

  it("S-ED-CARRY-LOST on the page: a save that drops the carry takes the send panel away and shows S-P-DRAFT-NEEDS-APPROVAL", async () => {
    const { v1, v2, lines } = carriedPair();
    const { fake } = open2({ versions: [v1, v2], lines, requests: [approvedReq()], rpc: (fn, _a, t) => {
      if (fn === "save_proposal_draft") {
        t.proposal_version_overview.splice(0, t.proposal_version_overview.length, ...asRows([v1, { ...v2, status: "draft",
          carried_approval_id: null, applicable_approval_id: null, needs_approval: true, send_blocker: "approval_needed",
          updated_at: "2026-12-21T07:00:00.000001+00:00" }]));
      }
      return { status: 200, body: null };
    } });
    await panel("Send this version");
    await change(fieldBy(screen.getByRole("group", { name: "Line 1" }), /^Price per seat a month/), "3000");
    await click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(rpcs(fake).filter((r) => r.path.endsWith("/save_proposal_draft")).length).toBe(1));
    expect(await screen.findByRole("heading", { level: 2, name: "Draft: needs approval" })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Send this version" })).toBeNull());
  });

  it.each([0, 121])("the valid-until date at today + %i is a field error: \"Pick a date between {tomorrow} and {max}.\"", async (n) => {
    open2({ versions: [approvedFrozen()], lines: [belowLine()], requests: [approvedReq()] });
    const p = await panel("Send this version");
    const date = fieldBy(p, "Prices valid until");
    await change(date, day(n));
    const msg = `Pick a date between ${fmtDate(day(1))} and ${fmtDate(day(120))}.`;
    await waitFor(() => expect(describedBy(date)).toContain(msg));
    expect(date.getAttribute("aria-invalid")).toBe("true");
  });

  it("the print link follows the picked date", async () => {
    open2({ versions: [approvedFrozen()], lines: [belowLine()], requests: [approvedReq()] });
    const p = await panel("Send this version");
    await change(fieldBy(p, "Prices valid until"), day(10));
    await waitFor(() => expect(within(p).getByRole("link", { name: "Print or save as PDF" }).getAttribute("href"))
      .toBe(`/proposals/${P}/versions/1/print?valid_until=${day(10)}`));
    expect(fieldBy(p, "Prices valid until").getAttribute("aria-invalid")).not.toBe("true");
  });

  describe("S-SEND-BLOCKED: \"Can't be sent yet\" instead of the panel (4 blockers × draft and frozen)", () => {
    const DRAFT = "Save the draft again to use today's tariff, or change the line.";
    const FROZEN = "Make changes to start version 2 on today's tariff.";
    const ddLine = edLine({ service_code: "E2E-DD", tariff_id: T_DD_H, service_name: "E2E Dedicated Desk", per: "desk", quantity: 3,
      tariff_paise: 550000, price_paise: 550000, deposit_months: null, tariff_deposit_paise: 3000000, notice_months: 1,
      min_commitment_months: 3, min_quantity: 5 });
    const pcLine = edLine({ service_code: "E2E-PC", tariff_id: T_PC_H, service_name: "E2E Private Cabin", per: "cabin", quantity: 1,
      tariff_paise: 1260000, price_paise: 1260000, tariff_deposit_paise: 2520000, notice_months: 1, min_commitment_months: 12 });
    const blockers: [string, Partial<Opts2>, Partial<ProposalVersionRow>, string][] = [
      ["tariff_changed", { lines: [edLine()], prices: repricedList(), tariffs: asRows(repricedTariffs()) }, {},
        "The tariff for E2E Hot Desk at E2E Harbour Centre changed on 15 Dec 2026."],
      ["line_not_offered", { lines: [edLine({ location_id: GARDEN, location_name: "E2E Garden Court" })] }, {},
        "E2E Hot Desk at E2E Garden Court isn't offered any more."],
      ["below_min_quantity", { lines: [ddLine] }, { monthly_paise: 1650000, tariff_monthly_paise: 1650000, gst_paise: 297000, total_paise: 1947000 },
        "The minimum for E2E Dedicated Desk is 5 desks."],
      ["below_min_term", { lines: [pcLine] }, { term_months: 6, monthly_paise: 1260000, tariff_monthly_paise: 1260000, gst_paise: 226800, total_paise: 1486800 },
        "The minimum term for E2E Private Cabin is 12 months."],
    ];
    const rows = blockers.flatMap(([code, opts, over, sentence]) => [
      { code, form: "draft", opts, over, sentence, own: DRAFT, other: FROZEN },
      { code, form: "frozen", opts, over, sentence, own: FROZEN, other: DRAFT },
    ]);
    it.each(rows)("$code, $form", async ({ code, form, opts, over, sentence, own, other }) => {
      const blocked = { ...over, send_blocker: code as ProposalVersionRow["send_blocker"] };
      const version = form === "draft" ? draftAtTariff(blocked)
        : approvedFrozen({ ...blocked, approval_type: null, approval_terms: {}, needs_approval: false });
      open2({ ...opts, versions: [version], requests: [approvedReq()] });
      const p = await panel("Can't be sent yet");
      await shows(p, `${sentence} ${own}`);
      const t = textOf(p);
      expect(t).not.toContain(other);
      expect(p.querySelector("svg")).toBeTruthy();
      expect(screen.queryByRole("heading", { name: "Send this version" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Copy text" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Mark as sent" })).toBeNull();
    });
  });
});

// =============================================================================================
describe("a location without a billing firm (11 AC-6)", () => {
  const none = () => asRows(RICH_LOCATIONS.map((l) => ({ ...l, location_billing_models: [] })));
  const WHY = "E2E Harbour Centre has no billing firm, so this proposal can't go to a client. A super admin can set it in Settings, Entities & billing.";
  it("ready to send: says why, and copy, print and send are off", async () => {
    open2({ versions: [approvedFrozen()], lines: [belowLine()], requests: [approvedReq()], locations: none() });
    const p = await panel("Send this version");
    expect(textOf(p)).toContain(WHY);
    for (const name of ["Copy text", "Mark as sent"]) expect((within(p).getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(p).getByText("Print or save as PDF").closest("a")!.getAttribute("aria-disabled")).toBe("true");
  });
  it("already sent: says why, with nothing to copy or print", async () => {
    open2({ versions: [sentVersion(day(-1), day(20))], lines: [belowLine()], locations: none() });
    const p = await panel("Copy or print again");
    expect(textOf(p)).toContain(WHY);
    expect(within(p).queryByRole("button", { name: "Copy text" })).toBeNull();
    expect(within(p).queryByRole("link", { name: "Print" })).toBeNull();
  });
  it("with a firm, it says nothing about it", async () => {
    open2({ versions: [approvedFrozen()], lines: [belowLine()], requests: [approvedReq()] });
    expect(textOf(await panel("Send this version"))).not.toContain("billing firm");
  });
});

// =============================================================================================
describe("copy text (S-CT-COPIED, S-CT-FALLBACK; AC-U13) and \"Copy or print again\"", () => {
  it('S-CT-COPIED, approved: the clipboard gets exactly proposalText() for the default date; the toast; no rpc call', async () => {
    const writeText = vi.fn(async (_t: string) => {});
    stubClipboard(writeText);
    const v = approvedFrozen();
    const lines = [belowLine()];
    const { fake } = open2({ versions: [v], lines, requests: [approvedReq()] });
    const p = await panel("Send this version");
    await click(within(p).getByRole("button", { name: "Copy text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(clientText(v, lines, day(21)));
    expect(await screen.findByText("Copied. Paste it into your email or WhatsApp, then mark it sent.")).toBeTruthy();
    await settle();
    expect(rpcs(fake)).toEqual([]);
  });

  it("S-CT-COPIED uses the date picked on the page", async () => {
    const writeText = vi.fn(async (_t: string) => {});
    stubClipboard(writeText);
    const v = approvedFrozen();
    const lines = [belowLine()];
    open2({ versions: [v], lines, requests: [approvedReq()] });
    const p = await panel("Send this version");
    await change(fieldBy(p, "Prices valid until"), day(10));
    await click(within(p).getByRole("button", { name: "Copy text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(clientText(v, lines, day(10)));
  });

  it("S-CT-COPIED, a saved draft at tariff: its saved version and lines", async () => {
    const writeText = vi.fn(async (_t: string) => {});
    stubClipboard(writeText);
    const v = draftAtTariff();
    open2({ versions: [v] });
    const p = await panel("Send this version");
    await click(within(p).getByRole("button", { name: "Copy text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(clientText(v, [edLine()], day(21)));
  });

  it('§10.1 on the page: no "Minimum term:", "Availability:" or "Terms:" line when they are empty; still exactly proposalText()', async () => {
    const writeText = vi.fn(async (_t: string) => {});
    stubClipboard(writeText);
    const v = approvedFrozen({ term_months: null, availability_note: "  ", terms_text: "" });
    const lines = [belowLine()];
    open2({ versions: [v], lines, requests: [approvedReq()] });
    await click(within(await panel("Send this version")).getByRole("button", { name: "Copy text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0][0];
    expect(text).toBe(clientText(v, lines, day(21)));
    for (const label of ["Minimum term:", "Availability:", "Terms:"]) expect(text).not.toContain(label);
    expect(text).toContain("Security deposit: ₹42,000");
  });

  it.each([
    ["sent", () => sentVersion(day(-3), day(27))],
    ["expired", () => expiredVersion()],
  ] as [string, () => ProposalVersionRow][])('%s: the reduced "Copy or print again" panel, with "Copy text" (the stored date) and "Print", and no date field', async (_, make) => {
    const writeText = vi.fn(async (_t: string) => {});
    stubClipboard(writeText);
    const v = make();
    const { fake } = open2({ versions: [v] });
    const p = await panel("Copy or print again");
    expect(p.querySelector("input")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Send this version" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark as sent" })).toBeNull();
    expect(within(p).getByRole("link", { name: "Print" }).getAttribute("href")).toMatch(new RegExp(`^/proposals/${P}/versions/1/print`));
    await click(within(p).getByRole("button", { name: "Copy text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(clientText(v, [edLine()], v.valid_until!));
    expect(writeText.mock.calls[0][0]).toContain(`Prices are valid until ${fmtDate(v.valid_until)}.`);
    await settle();
    expect(rpcs(fake)).toEqual([]);
  });

  it.each([
    ["navigator.clipboard is missing", () => stubClipboard(undefined)],
    ["writeText rejects", () => stubClipboard(vi.fn(async () => { throw new Error("E2E clipboard blocked"); }))],
  ] as [string, () => void][])('S-CT-FALLBACK when %s: "Copy the text" with the whole text in "Proposal text", selected; "Done" closes it; no toast', async (_, stub) => {
    stub();
    const v = approvedFrozen();
    const lines = [belowLine()];
    const { fake } = open2({ versions: [v], lines, requests: [approvedReq()] });
    await click(within(await panel("Send this version")).getByRole("button", { name: "Copy text" }));
    const sheet = await screen.findByRole("dialog", { name: "Copy the text" });
    const box = within(sheet).getByLabelText("Proposal text") as HTMLTextAreaElement;
    const expected = clientText(v, lines, day(21));
    expect(box.tagName).toBe("TEXTAREA");
    expect(box.value).toBe(expected);
    expect(box.readOnly).toBe(true);
    expect(box.rows).toBe(14);
    await waitFor(() => { expect(box.selectionStart).toBe(0); expect(box.selectionEnd).toBe(expected.length); });
    expect(textOf(sheet)).toContain("Select all and copy it (Ctrl+C, or press and hold on a phone).");
    expect(textOf(toasts() ?? document.createElement("div"))).toBe("");
    await click(within(sheet).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Copy the text" })).toBeNull());
    expect(textOf(document.body)).not.toContain("Copied.");
    expect(rpcs(fake)).toEqual([]);
  });
});

// =============================================================================================
// The designer's 2026-12-22 closed-lead decision (ux §6.2 "On a closed lead", §6.3; commit 5a33a0a; plan step 5 group).
// Copying and printing change nothing, so sent and expired versions keep the reduced panel on a closed lead; the full
// "Send this version" panel stays hidden, so an unsent version can't be sent. Red until 5b.
describe('on a closed lead (ux §6.2, designer 2026-12-22): "Copy or print again" stays; "Send this version" stays hidden', () => {
  const LOST = { lead_stage: "lost", send_blocker: "lead_closed" } as const;
  it.each([
    ["sent", () => sentVersion(day(-3), day(27), LOST)],
    ["expired", () => expiredVersion(LOST)],
  ] as [string, () => ProposalVersionRow][])('%s on a lost lead: the closed-lead line and the reduced panel with "Copy text" (the stored date) and "Print"; no "Send this version", "Mark as sent" or date field', async (_, make) => {
    const writeText = vi.fn(async (_t: string) => {});
    stubClipboard(writeText);
    const v = make();
    const { fake } = open2({ lead: lostLead(), versions: [v] });
    const p = await panel("Copy or print again");
    await waitFor(() => expect(textOf(document.body)).toContain(CLOSED_LINE));
    expect(p.querySelector("input")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Send this version" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark as sent" })).toBeNull();
    noButton("Make changes");
    expect(within(p).getByRole("link", { name: "Print" }).getAttribute("href")).toMatch(new RegExp(`^/proposals/${P}/versions/1/print`));
    await click(within(p).getByRole("button", { name: "Copy text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(clientText(v, [edLine()], v.valid_until!));
    await settle();
    expect(rpcs(fake)).toEqual([]);
  });

  // Changed 2026-12-22 (tester, extra scope after 6a) to the designer's S-P-UNSENT-LEAD-CLOSED (ux §6.2, e1652be): the
  // version's own "Approved: ready to send" panel and the closed-lead line gave way to the "This lead is closed" panel
  // with its exact body; the absences below are unchanged.
  it("an approved version, never sent, on a lost lead: the \"This lead is closed\" panel (S-P-UNSENT-LEAD-CLOSED); no send panel, no copy panel and no print link", async () => {
    open2({ lead: lostLead(), versions: [approvedFrozen(LOST)], lines: [belowLine()], requests: [approvedReq()] });
    await shows(await panel("This lead is closed"), "Version 1 was never sent, so it can't be sent or changed while the lead is closed. Reopen the lead to work on this proposal.");
    expect(screen.queryByRole("heading", { name: "Approved: ready to send" })).toBeNull();
    await settle();
    noSendPanel();
    expect(screen.queryByRole("link", { name: "Print or save as PDF" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Print" })).toBeNull();
  });
});

// =============================================================================================
// The designer's builder-5b and verifier-5c decisions (ux "Changes 2026-12-22", "Builder 5b and verifier 5c points",
// commit e1652be; extra scope after step 6a). Red until the builder follows them.
// =============================================================================================
const UNSENT_CLOSED = (n: number) => `Version ${n} was never sent, so it can't be sent or changed while the lead is closed. Reopen the lead to work on this proposal.`;
const LOST_V = { lead_stage: "lost", send_blocker: "lead_closed" } as const;

describe("S-P-UNSENT-LEAD-CLOSED (ux §6.2, designer 2026-12-22 point 1): a never-sent version on a closed lead", () => {
  const cases: [string, () => Opts2, number, string][] = [
    ["a draft at tariff", () => ({ lead: lostLead(), versions: [draftAtTariff(LOST_V)] }), 1, "Draft"],
    ["a draft that needs approval", () => ({ lead: lostLead(), versions: [draftNeedsApproval(LOST_V)], lines: [belowLine()] }), 1, "Draft: needs approval"],
    ["a carried draft", () => {
      const { v1, v2, lines } = carriedPair();
      return { lead: lostLead(), versions: [{ ...v1, lead_stage: "lost" as const, send_blocker: "lead_closed" as const }, { ...v2, ...LOST_V }], lines, requests: [approvedReq()] };
    }, 2, "Draft: approved"],
    ["a frozen approved version", () => ({ lead: lostLead(), versions: [approvedFrozen(LOST_V)], lines: [belowLine()], requests: [approvedReq()] }), 1, "Approved: ready to send"],
  ];

  it.each(cases)('%s: the read-only view with the "This lead is closed" panel and its exact body; no actions, no send or copy panel, no builder', async (_, opts, n, own) => {
    open2(opts());
    const p = await panel("This lead is closed");
    await shows(p, UNSENT_CLOSED(n));
    expect(await screen.findByRole("heading", { level: 2, name: "What you're offering" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 }).map(textOf)).toEqual(["Proposal PR-00041"]);
    await settle();
    expect(within(p).queryAllByRole("button")).toEqual([]);
    expect(screen.queryByRole("group", { name: "This lead is closed" })).toBeNull();
    expect(screen.queryByRole("heading", { level: 2, name: own })).toBeNull();
    noSendPanel();
    expect(screen.queryByRole("link", { name: "Print or save as PDF" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Print" })).toBeNull();
    // Not the builder, and not the builder's empty S-ED-LEAD-CLOSED page
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Line 1" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Draft actions" })).toBeNull();
    expect(textOf(document.body)).not.toContain("Reopen the lead to make or change a proposal.");
    expect(document.querySelectorAll("input, select, textarea").length).toBe(0);
    for (const b of ["Ask for approval", "Ask again", "Make changes", "Mark as sent", "Withdraw request"]) noButton(b);
  });

  it('the back link goes to the lead, and the version picker still opens another version (a carried draft, version 2)', async () => {
    const { v1, v2, lines } = carriedPair();
    open2({ lead: lostLead(), versions: [{ ...v1, lead_stage: "lost" }, { ...v2, ...LOST_V }], lines, requests: [approvedReq()] });
    await panel("This lead is closed");
    expect(screen.getByRole("link", { name: /E2E Proposals Contact$/ }).getAttribute("href")).toBe(`/leads/${ED_LEAD}`);
    const pills = within(screen.getByRole("group", { name: "Version" })).getAllByRole("button");
    expect(pills.map(textOf)).toEqual(["Version 2 · Approved", "Version 1 · Replaced"]);
    await click(pills[1]);
    await waitFor(() => expect(where()).toBe(`/proposals/${P}/versions/1`));
    expect(await screen.findByRole("heading", { level: 2, name: "Replaced by version 2" })).toBeTruthy();
  });
});

describe('"Availability note and terms" wording (ux §6.1, designer 2026-12-22 point 2)', () => {
  const section = () => panel("Availability note and terms");
  const SENT_TERMS = `Standard terms (as sent to the client): ${STORED_TERMS}`;
  const SAVED_TERMS = `Standard terms (saved with this version): ${STORED_TERMS}`;

  const never: [string, () => Opts2][] = [
    ["approved", () => ({ versions: [approvedFrozen()], lines: [belowLine()], requests: [approvedReq()] })],
    ["waiting", () => ({ versions: [waitingVersion()], lines: [belowLine()], requests: [waitingReq()] })],
    ["rejected", () => ({ versions: [rejectedVersion()], lines: [belowLine()], requests: [rejectedReq()] })],
    ["withdrawn", () => ({ versions: [withdrawnVersion()], lines: [belowLine()], requests: [withdrawnReq()] })],
    ["request closed", () => ({ versions: [closedVersion(true)], lines: [belowLine()], requests: [closedReq("lost")] })],
    ["voided", () => ({ versions: [voidedVersion()], lines: [belowLine()], requests: [voidedReq()] })],
    ["discarded", () => ({ versions: [discardedVersion()] })],
    ["replaced before sending", () => ({ versions: replacedPair() })],
    ["a draft on a closed lead (S-P-UNSENT-LEAD-CLOSED)", () => ({ lead: lostLead(), versions: [draftAtTariff(LOST_V)] })],
  ];
  it.each(never)('never sent, %s: "Availability note: {note}" and "Standard terms (saved with this version): {terms}"', async (_, opts) => {
    open2(opts(), `/proposals/${P}/versions/1`);
    const s = await section();
    await shows(s, SAVED_TERMS);
    expect(textOf(s)).toContain(`Availability note: ${NOTE}`);
    expect(textOf(s)).not.toContain("as sent to the client");
  });

  // Characterization: the "as sent" label is today's wording for every version, so these pass before the change; they
  // lock it for the sent family while the never-sent label changes
  const sentFamily: [string, () => Opts2][] = [
    ["sent", () => ({ versions: [sentVersion(day(-3), day(18))] })],
    ["accepted", () => ({ versions: [acceptedVersion()] })],
    ["declined", () => ({ versions: [declinedVersion()] })],
    ["expired", () => ({ versions: [expiredVersion()] })],
    ["replaced after sending", () => ({ versions: replacedAfterSent(), lines: [edLine(), edLine({ id: uid(6457), version_id: V2 })] })],
  ];
  it.each(sentFamily)('sent, %s: "Standard terms (as sent to the client): {terms}" (characterization)', async (_, opts) => {
    open2(opts(), `/proposals/${P}/versions/1`);
    const s = await section();
    await shows(s, SENT_TERMS);
    expect(textOf(s)).toContain(`Availability note: ${NOTE}`);
    expect(textOf(s)).not.toContain("saved with this version");
  });

  it('empty or only spaces: "No availability note." and "No standard terms." (sent and never sent), with no labels left over (characterization: today\'s wording)', async () => {
    open2({ versions: [approvedFrozen({ availability_note: "   ", terms_text: " " })], lines: [belowLine()], requests: [approvedReq()] });
    let s = await section();
    await shows(s, "No standard terms.");
    expect(textOf(s)).toContain("No availability note.");
    expect(textOf(s)).not.toMatch(/Availability note:|Standard terms \(/);
    cleanup();
    open2({ versions: [sentVersion(day(-3), day(18), { availability_note: "", terms_text: "" })] });
    s = await section();
    await shows(s, "No standard terms.");
    expect(textOf(s)).toContain("No availability note.");
    expect(textOf(s)).not.toMatch(/Availability note:|Standard terms \(/);
  });

  it("line breaks in the note and the terms are kept (a <br>, or the text with its newline in a whitespace-pre element)", async () => {
    const note = "E2E line one\nE2E line two";
    const terms = "E2E terms one\nE2E terms two";
    open2({ versions: [sentVersion(day(-3), day(18), { availability_note: note, terms_text: terms })] });
    const s = await section();
    await shows(s, "E2E terms two");
    const kept = (text: string) => {
      const [a, b] = text.split("\n");
      if (new RegExp(`${a}\\s*<br\\s*/?>\\s*${b}`).test(s.innerHTML)) return true;
      const holders = Array.from(s.querySelectorAll("*")).filter((el) => (el.textContent ?? "").includes(text));
      return holders.some((el) => { for (let e: Element | null = el; e && e !== s.parentElement; e = e.parentElement) if (/(^|\s)whitespace-pre(-line|-wrap)?(\s|$)/.test(e.getAttribute("class") ?? "")) return true; return false; });
    };
    expect(kept(note)).toBe(true);
    expect(kept(terms)).toBe(true);
  });
});

describe('a version replaced after it was sent (ux §6.3, designer 2026-12-22 point 3): "Copy or print again" with the earlier-version line', () => {
  const LINE = "This is an earlier version. Version 2 replaced it, so check this is the one the client needs.";
  const lines = () => [edLine(), edLine({ id: uid(6457), version_id: V2 })];

  it.each([
    ["on an open lead", () => ({ versions: replacedAfterSent(), lines: lines() })],
    ["on a lost lead", () => ({ lead: lostLead(), versions: replacedAfterSent(LOST_V, LOST_V), lines: lines() })],
  ] as [string, () => Opts2][])('%s: the panel with the line under its heading, "Copy text" with the stored date and "Print"; no date field and no "Send this version"', async (_, opts) => {
    const writeText = vi.fn(async (_t: string) => {});
    stubClipboard(writeText);
    const o = opts();
    const { fake } = open2(o, `/proposals/${P}/versions/1`);
    const p = await panel("Copy or print again");
    await shows(p, LINE);
    expect(await screen.findByRole("heading", { level: 2, name: "Replaced by version 2" })).toBeTruthy();
    expect(p.querySelector("input")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Send this version" })).toBeNull();
    noButton("Mark as sent"); noButton("Make changes");
    expect(within(p).getByRole("link", { name: "Print" }).getAttribute("href")).toMatch(new RegExp(`^/proposals/${P}/versions/1/print`));
    const v1 = o.versions[0];
    await click(within(p).getByRole("button", { name: "Copy text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(clientText(v1, [edLine()], v1.valid_until!));
    await settle();
    expect(rpcs(fake)).toEqual([]);
  });

  it("a version replaced before it was sent still gets no panel and no line", async () => {
    // Paired with a presence that is red before the change: the replaced-after-sent panel on the same page type
    open2({ versions: replacedAfterSent(), lines: lines() }, `/proposals/${P}/versions/1`);
    await panel("Copy or print again");
    cleanup();
    open2({ versions: replacedPair(), lines: lines() }, `/proposals/${P}/versions/1`);
    await panel("Replaced by version 2");
    await settle();
    noSendPanel();
    expect(textOf(document.body)).not.toContain("This is an earlier version. Version 2 replaced it");
  });
});

// =============================================================================================
// Plan 05 step 7a, the orchestrator's additions after step 6c (2026-12-22). Tester-owned.
// (1) Mutation 7 at 6c (the closed-lead line also under "This lead is closed") survived: this absence check pins it.
//     Characterization of 6b's code (green on HEAD); red only if the line is repeated.
// (2) "Save and ask for approval" on a new proposal (ux §4.6): the editor saves, then navigates to /proposals/{id} with
//     { ask: true } in the navigation state. The ask sheet opens exactly once there, and not again after a re-render
//     or after going back to the page from another one (the history entry keeps its state). The harness stands in
//     for the editor's navigate: "E2E save" navigates exactly as it does.
// =============================================================================================
describe("S-P-UNSENT-LEAD-CLOSED: the closed-lead line isn't repeated under the panel (7a; 6c mutation 7)", () => {
  const cases: [string, () => Opts2][] = [
    ["a draft at tariff", () => ({ lead: lostLead(), versions: [draftAtTariff(LOST_V)] })],
    ["a draft that needs approval", () => ({ lead: lostLead(), versions: [draftNeedsApproval(LOST_V)], lines: [belowLine()] })],
    ["a frozen approved version", () => ({ lead: lostLead(), versions: [approvedFrozen(LOST_V)], lines: [belowLine()], requests: [approvedReq()] })],
  ];
  it.each(cases)('%s: "This lead is closed" with its body, and "This lead is closed. Reopen it to work on this proposal." nowhere on the page', async (_, opts) => {
    open2(opts());
    const p = await panel("This lead is closed");
    await shows(p, UNSENT_CLOSED(1));
    await settle();
    expect(textOf(document.body)).not.toContain(CLOSED_LINE);
  });
});

describe('"Save and ask for approval" on a new proposal: the page opens the ask sheet once from { ask: true } (ux §4.6; 7a)', () => {
  function Harness() {
    const navigate = useNavigate();
    return (
      <>
        <button type="button" onClick={() => navigate(`/proposals/${P}`, { state: { focus: "h1", ask: true } })}>E2E save</button>
        <button type="button" onClick={() => navigate(-1)}>E2E back</button>
      </>
    );
  }

  function openAsk() {
    const tables: Tables = {
      lead_overview: asRows([edLead()]), proposal_price_list: asRows(priceList()), locations: asRows(RICH_LOCATIONS),
      services: asRows(SERVICE_ROWS), tariffs: asRows(tariffRows()), settings: asRows(PAGE_SETTINGS), staff_users: asRows(PEOPLE),
      proposal_version_overview: asRows([draftNeedsApproval()]), proposal_lines: asRows([belowLine()]),
      approval_overview: [], proposals: asRows([{ id: P, ref: "PR-00041", lead_id: ED_LEAD }]),
      lead_activities: [], lead_extension_state: [], ref_items: asRows(LOST_REASONS), aggregators: [],
    };
    const fake = fakePostgrest({ url: SUPABASE_URL, tables, rpc: () => ({ status: 200, body: null }) });
    vi.stubGlobal("fetch", fake.fetch);
    const view = renderSignedIn(
      <>
        <Routes>
          <Route path="/start" element={<p>E2E start</p>} />
          <Route path="/leads/:id" element={<p>E2E lead page</p>} />
          <Route path="/proposals/:id" element={<ProposalPage />} />
          <Route path="/proposals/:id/versions/:n" element={<ProposalPage />} />
        </Routes>
        <Harness />
        <Where />
      </>,
      { me: STAFF, path: "/start" },
    );
    return { ...view, fake };
  }
  const askSheets = () => screen.queryAllByRole("dialog", { name: "Ask for approval" });

  it("opens exactly once on arrival; Cancel closes it; a re-render (the versions read again) doesn't open it again", async () => {
    const { fake, client } = openAsk();
    await click(screen.getByRole("button", { name: "E2E save" }));
    await waitFor(() => expect(where()).toBe(`/proposals/${P}`));
    expect(await screen.findByRole("dialog", { name: "Ask for approval" })).toBeTruthy();
    await settle();
    expect(askSheets()).toHaveLength(1);
    expect(rpcs(fake), "nothing is asked until the user sends").toEqual([]);
    await click(within(askSheets()[0]).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(askSheets()).toHaveLength(0));
    expect(await screen.findByRole("heading", { level: 2, name: "Draft: needs approval" })).toBeTruthy();
    const reads = fake.to("proposal_version_overview").length;
    await act(async () => { await client.invalidateQueries({ queryKey: ["proposals"] }); });
    await waitFor(() => expect(fake.to("proposal_version_overview").length).toBeGreaterThan(reads));
    await settle();
    expect(askSheets()).toHaveLength(0);
    expect(rpcs(fake)).toEqual([]);
  });

  it("doesn't open again after going to the lead page and back (the history entry still holds { ask: true })", async () => {
    const { fake } = openAsk();
    await click(screen.getByRole("button", { name: "E2E save" }));
    expect(await screen.findByRole("dialog", { name: "Ask for approval" })).toBeTruthy();
    await click(within(askSheets()[0]).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(askSheets()).toHaveLength(0));
    await click(screen.getByRole("link", { name: /E2E Proposals Contact$/ }));
    await waitFor(() => expect(where()).toBe(`/leads/${ED_LEAD}`));
    await click(screen.getByRole("button", { name: "E2E back" }));
    await waitFor(() => expect(where()).toBe(`/proposals/${P}`));
    expect(await screen.findByRole("heading", { level: 2, name: "Draft: needs approval" })).toBeTruthy();
    await settle();
    expect(askSheets()).toHaveLength(0);
    expect(rpcs(fake)).toEqual([]);
  });
});
