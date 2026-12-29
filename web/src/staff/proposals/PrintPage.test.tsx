// The printable page (ux §10.2; spec 05 State map row "Printable page (§10.2)", in 05a since Q-S1 = (c); plan 05
// step 5a, against step 5b). Tester-owned. Red until 5b: ./PrintPage doesn't exist.
//
// Rendered at /proposals/:id/versions/:n/print?valid_until=… on the fake PostgREST with the made-up catalogue in
// fixtures/proposal-editor.ts and the states in fixtures/proposal-page.ts (Settings: 21 validity days, so a fixed 30
// shows up). The content is proposalText()'s facts (ux §10: one pure function for both), the {SPACE LINE} in a
// bordered box, full map and photo links, and the same "no empty labels" rule as §10.1. The toolbar and the notes
// are screen-only (inside an element with Tailwind's `print:hidden`). The signed-in user is STAFF unless a case
// says otherwise. Every name, amount and URL is made up.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";

const SUPABASE_URL = "https://print-page-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://print-page-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import PrintPage from "./PrintPage";
import type { Lead, Person } from "../leads/data";
import type { ProposalLineRow, ProposalVersionRow } from "./data";
import { spaceLine } from "./text";
import { fmtDate } from "../../shared/format";
import { fakePostgrest, type FakeAnswer, type FakeRequest, type FakeRow } from "../../fixtures/postgrest";
import { LANDLORD, PEOPLE, STAFF, renderSignedIn, textOf } from "../../fixtures/signed-in";
import { ED_LEAD, P, SERVICE_ROWS, carriedPair, edLead, edLine, priceList, tariffRows } from "../../fixtures/proposal-editor";
import {
  NOTE, PAGE_SETTINGS, RICH_LOCATIONS, STORED_TERMS, acceptedVersion, approvedFrozen, belowLine, closedVersion, day,
  declinedVersion, discardedVersion, draftAtTariff, draftNeedsApproval, expiredVersion, lostLead, rejectedVersion, replacedAfterSent, replacedPair,
  sentVersion, voidedVersion, waitingVersion, withdrawnVersion,
} from "../../fixtures/proposal-page";
import { firm } from "../../fixtures/proposals";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.title = ""; });

const asRows = (r: object[]) => r as unknown as FakeRow[];
const fail500 = { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E read failed" } };

type Opts = { me?: Person; lead?: Lead; versions?: ProposalVersionRow[]; lines?: ProposalLineRow[]; locations?: FakeRow[];
  fail?: (req: FakeRequest) => FakeAnswer | undefined; hang?: (url: URL) => boolean };

function print(o: Opts, query = "", n = 1) {
  const tables: Record<string, FakeRow[]> = {
    lead_overview: asRows([o.lead ?? edLead()]), proposal_price_list: asRows(priceList()), locations: o.locations ?? asRows(RICH_LOCATIONS),
    services: asRows(SERVICE_ROWS), tariffs: asRows(tariffRows()), settings: asRows(PAGE_SETTINGS), staff_users: asRows(PEOPLE),
    proposal_version_overview: asRows(o.versions ?? [approvedFrozen()]), proposal_lines: asRows(o.lines ?? [belowLine()]),
    approval_overview: [], proposals: asRows([{ id: P, ref: "PR-00041", lead_id: ED_LEAD }]),
    lead_activities: [], lead_extension_state: [], ref_items: [], aggregators: [],
  };
  const fake = fakePostgrest({ url: SUPABASE_URL, tables, fail: o.fail });
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (o.hang?.(url)) return new Promise<Response>(() => {});
    return fake.fetch(input, init);
  });
  const view = renderSignedIn(
    <Routes>
      <Route path="/proposals/:id/versions/:n/print" element={<PrintPage />} />
      <Route path="/proposals/:id/versions/:n" element={<p>E2E proposal page</p>} />
    </Routes>,
    { me: o.me ?? STAFF, path: `/proposals/${P}/versions/${n}/print${query}` },
  );
  return { ...view, fake };
}

/** Lets pending requests finish (two macrotask turns; no wall-clock wait). */
async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const proposalReads = (fake: ReturnType<typeof fakePostgrest>) => fake.requests.filter((r) => r.path.startsWith("/rest/v1/proposal"));
const body = () => textOf(document.body);
/** Waits for the printed content (the {SPACE LINE} box) */
const ready = () => screen.findByText((_, el) => !!el && /^Prices are valid until /.test(textOf(el)) && !Array.from(el.children).some((c) => /^Prices are valid until /.test(textOf(c))));
/** True when `el` or an ancestor is hidden in print (Tailwind `print:hidden`) */
const screenOnly = (el: Element | null) => { for (let e = el; e; e = e.parentElement) if (/(^|\s)print:hidden(\s|$)/.test(e.getAttribute("class") ?? "")) return true; return false; };

// ---------------------------------------------------------------------------------------------
describe("printable page states (ux §10.2)", () => {
  it('S-PR-LOADING: "Loading proposal…"', async () => {
    print({ hang: (url) => url.pathname.endsWith("/proposal_version_overview") }, `?valid_until=${day(10)}`);
    expect(await screen.findByText("Loading proposal…")).toBeTruthy();
  });

  it('S-PR-ERROR: "Couldn\'t load the proposal." with "Try again", which reads again', async () => {
    let failed = 0;
    const { fake } = print({ fail: (req) => (req.path.endsWith("/proposal_version_overview") && failed++ === 0 ? fail500 : undefined) }, `?valid_until=${day(10)}`);
    expect(await screen.findByText("Couldn't load the proposal.")).toBeTruthy();
    const before = fake.to("proposal_version_overview").length;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await ready();
    expect(fake.to("proposal_version_overview").length).toBeGreaterThan(before);
  });

  it('S-PR-NOT-FOUND: "Proposal not found" for a missing proposal and for a missing version', async () => {
    print({ versions: [], lines: [] });
    expect(await screen.findByText("Proposal not found")).toBeTruthy();
    cleanup();
    print({}, "", 5);
    expect(await screen.findByText("Proposal not found")).toBeTruthy();
  });

  it('S-PR-NOPERM-LANDLORD: "Proposal", "Proposals are for the Pulsebay team", "Go to Home"; no spinner and no proposal read', async () => {
    const { fake, container } = print({ me: LANDLORD }, `?valid_until=${day(10)}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Proposal" })).toBeTruthy();
    expect(screen.getByText("Proposals are for the Pulsebay team")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/");
    await settle();
    expect(container.querySelectorAll(".animate-spin").length).toBe(0);
    expect(proposalReads(fake)).toEqual([]);
  });

  const NOT_READY = "Only a version that's ready to send, or already sent, can be printed.";
  const notReady: [string, () => Opts, string | null][] = [
    ["a draft that needs approval", () => ({ versions: [draftNeedsApproval()] }), "Get approval first."],
    ["waiting", () => ({ versions: [waitingVersion()] }), null],
    ["rejected", () => ({ versions: [rejectedVersion()] }), null],
    ["withdrawn", () => ({ versions: [withdrawnVersion()] }), null],
    ["closed", () => ({ versions: [closedVersion(false)] }), null],
    ["voided", () => ({ versions: [voidedVersion()] }), null],
    ["discarded", () => ({ versions: [discardedVersion()] }), null],
    ["replaced before sending", () => ({ versions: replacedPair() }), "Open the latest version."],
    ["never sent, with a send blocker (tariff_changed)", () => ({ versions: [draftAtTariff({ send_blocker: "tariff_changed" })], lines: [edLine()] }), null],
  ];
  it.each(notReady)('S-PR-NOT-READY for %s: "This version can\'t be printed", why, and "Back to proposal"; no content', async (_, opts, tail) => {
    print(opts(), `?valid_until=${day(10)}`);
    expect(await screen.findByText("This version can't be printed")).toBeTruthy();
    expect(body()).toContain(tail ? `${NOT_READY} ${tail}` : NOT_READY);
    expect(screen.getByRole("link", { name: /Back to proposal$/ }).getAttribute("href")).toMatch(new RegExp(`^/proposals/${P}`));
    await settle();
    expect(body()).not.toContain("Prices are valid until");
    expect(screen.queryByRole("button", { name: "Print or save as PDF" })).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe("S-PR-READY (ux §10.2; AC-U7)", () => {
  it("an approved version: the header, the location with full links, the table, the summary, the bordered {SPACE LINE}, availability, terms and footer", async () => {
    print({}, `?valid_until=${day(10)}`);
    const space = await ready();
    expect(textOf(space)).toBe(spaceLine(fmtDate(day(10))));
    expect(screenOnly(space)).toBe(false);
    const box = [space, space.parentElement].some((e) => /(^|\s)border(\s|-|$)/.test(e?.getAttribute("class") ?? ""));
    expect(box).toBe(true);
    const t = body();
    // 11 AC-2: not an offer, and who bills
    const offer = screen.getByText("This proposal is not a binding offer. A contract needs a signed agreement.");
    expect(offer.parentElement).toBe(space.parentElement);
    expect(screenOnly(offer) || screenOnly(screen.getByText("Billed by: E2E Firm One"))).toBe(false);
    expect(t).toContain("Pulsebay");
    expect(t).toContain("Proposal PR-00041 · version 1");
    expect(t).toContain("20 Dec 2026");
    expect(t).toContain("For E2E Proposals Contact, E2E Proposals Test Co");
    expect(screen.getByRole("heading", { level: 2, name: "E2E Harbour Centre" })).toBeTruthy();
    expect(t).toContain("1 Example Street, Testville 600001");
    expect(t).toContain("Amenities: E2E Air conditioning, E2E Pantry");
    expect(t).toContain("https://maps.example.test/e2e-harbour");
    expect(t).toContain("https://photos.example.test/e2e-harbour");
    const table = screen.getByRole("table");
    const heads = within(table).getAllByRole("columnheader");
    expect(heads.map(textOf)).toEqual(["Service", "Quantity", "Price a month (excl. GST)", "Amount a month"]);
    for (const th of heads) expect(th.getAttribute("scope")).toBe("col");
    const row = within(table).getAllByRole("row").find((r) => textOf(r).includes("E2E Hot Desk"))!;
    expect(textOf(row)).toContain("₹3,500");
    expect(textOf(row)).toContain("₹21,000");
    for (const fact of ["Monthly total", "₹21,000", "GST at 18%", "₹3,780", "Total a month incl. GST", "₹24,780",
      "Security deposit", "₹42,000", "Notice period", "2 months", "Minimum term", "11 months"]) expect(t).toContain(fact);
    expect(screen.getByText(/^Availability:?$/)).toBeTruthy();
    expect(t).toContain(NOTE);
    expect(screen.getByText(/^Terms:?$/)).toBeTruthy();
    expect(t).toContain(STORED_TERMS);
    expect(t).toContain(`Prepared by ${STAFF.full_name} · Pulsebay`);
    // Nothing internal (ux §10): no tariff price, no approval words (the made-up preparer's name has "Approvals" in it)
    const added = t.split(STAFF.full_name).join("").toLowerCase();
    for (const word of ["tariff", "approval", "approved", "discount", "exception", "below"]) expect(added).not.toContain(word);
    expect(t).not.toContain("₹4,000");
    expect(t).not.toContain("LD-06401");
  });

  it('document.title is "Proposal {ref} v{n} – {company}", or the contact name without a company', async () => {
    print({}, `?valid_until=${day(10)}`);
    await ready();
    await waitFor(() => expect(document.title).toBe("Proposal PR-00041 v1 – E2E Proposals Test Co"));
    cleanup();
    print({ versions: [approvedFrozen({ lead_company: null })] }, `?valid_until=${day(10)}`);
    await ready();
    await waitFor(() => expect(document.title).toBe("Proposal PR-00041 v1 – E2E Proposals Contact"));
  });

  it('the screen-only toolbar: "Back to proposal" and "Print or save as PDF", which calls window.print once', async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    print({}, `?valid_until=${day(10)}`);
    await ready();
    const button = screen.getByRole("button", { name: "Print or save as PDF" });
    const back = screen.getByRole("link", { name: /Back to proposal$/ });
    expect(back.getAttribute("href")).toMatch(new RegExp(`^/proposals/${P}`));
    expect(screenOnly(button)).toBe(true);
    expect(screenOnly(back)).toBe(true);
    await act(async () => { fireEvent.click(button); });
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it("a draft at tariff with no send blocker prints with the date from the link", async () => {
    print({ versions: [draftAtTariff()], lines: [edLine()] }, `?valid_until=${day(14)}`);
    expect(textOf(await ready())).toBe(spaceLine(fmtDate(day(14))));
    expect(body()).toContain("₹24,000");
  });

  it("a sent version prints its stored valid-until date and ignores ?valid_until, with no bad-date note", async () => {
    print({ versions: [sentVersion(day(-3), day(27))], lines: [edLine()] }, `?valid_until=${day(5)}`);
    expect(textOf(await ready())).toBe(spaceLine(fmtDate(day(27))));
    expect(body()).not.toContain("The valid-until date was missing or out of range");
    expect(body()).toContain(fmtDate(day(-3)));
  });

  it('S-PR-EXPIRED-NOTE: "This version expired on {date}. To send it again, make changes and send a new version." on screen only', async () => {
    const v = expiredVersion();
    print({ versions: [v], lines: [edLine()] });
    await ready();
    const note = await screen.findByText(`This version expired on ${fmtDate(v.valid_until)}. To send it again, make changes and send a new version.`);
    expect(screenOnly(note)).toBe(true);
    expect(textOf(await ready())).toBe(spaceLine(fmtDate(v.valid_until)));
  });

  it.each([
    ["missing", ""],
    ["today (out of range)", `?valid_until=${day(0)}`],
    ["past the 120-day ceiling", `?valid_until=${day(121)}`],
  ])("S-PR-BAD-DATE, %s: falls back to today + the setting, with the screen-only note", async (_, query) => {
    print({}, query);
    expect(textOf(await ready())).toBe(spaceLine(fmtDate(day(21))));
    const note = await screen.findByText(`The valid-until date was missing or out of range, so ${fmtDate(day(21))} is used. Go back to change it.`);
    expect(screenOnly(note)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
describe("the billing firm (11)", () => {
  const rows = (...billing: ReturnType<typeof firm>[]) => asRows(RICH_LOCATIONS.map((l) => ({ ...l, location_billing_models: billing })));
  it("AC-5: a sent version names the firm of the day it was sent; an unsent one names today's", async () => {
    const locations = rows(firm("E2E New Firm", day(0)), firm("E2E Old Firm", "2026-04-01", day(-1)));
    print({ locations, versions: [sentVersion(day(-1), day(20))] });
    expect(await screen.findByText("Billed by: E2E Old Firm")).toBeTruthy();
    cleanup();
    print({ locations }, `?valid_until=${day(10)}`);
    expect(await screen.findByText("Billed by: E2E New Firm")).toBeTruthy();
  });
  it("standard terms over several lines print on their own lines", async () => {
    const terms = ["All prices are exclusive of GST.", 'The agreement with the firm named under "Billed by" applies.', "Prepared by E2E Firm One. Registered office: 1 Example Street, Testville. Email hello@example.test."].join("\n");
    print({ versions: [approvedFrozen({ terms_text: terms })] }, `?valid_until=${day(10)}`);
    await ready();
    const p = screen.getByText((_, el) => el?.tagName === "P" && el.textContent === terms);
    expect(p.className).toContain("whitespace-pre-line");
  });
  it("AC-6: with no firm, nothing to print, why, and the way back", async () => {
    print({ locations: rows(firm("E2E Later Firm", day(1))) }, `?valid_until=${day(10)}`);
    expect(await screen.findByText("This version can't be printed")).toBeTruthy();
    expect(body()).toContain("E2E Harbour Centre has no billing firm, so this proposal can't go to a client. A super admin can set it in Settings, Entities & billing.");
    expect(screen.getByRole("link", { name: /Back to proposal$/ })).toBeTruthy();
    expect(body()).not.toContain("Prices are valid until");
    expect(screen.queryByRole("button", { name: "Print or save as PDF" })).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe('"No empty labels" (ux §10.1, §10.2; designer 2026-12-21, confirmed 2026-12-22)', () => {
  it('no "Minimum term" row when term_months is null, and no "Availability" or "Terms" when blank', async () => {
    print({ versions: [approvedFrozen({ term_months: null, availability_note: "   ", terms_text: "" })] }, `?valid_until=${day(10)}`);
    await ready();
    const t = body();
    expect(t).toContain("Security deposit");
    expect(t).not.toContain("Minimum term");
    expect(screen.queryByText(/^Availability:?$/)).toBeNull();
    expect(screen.queryByText(/^Terms:?$/)).toBeNull();
    expect(t).not.toContain("None");
  });

  it('a location without amenities, map or photos leaves those lines out; "Security deposit" shows "None" at ₹0', async () => {
    const plain = asRows(RICH_LOCATIONS.map((l) => ({ ...l, amenities: [], maps_url: null, photos_url: null })));
    print({ locations: plain, versions: [approvedFrozen({ deposit_paise: 0 })] }, `?valid_until=${day(10)}`);
    await ready();
    const t = body();
    expect(t).not.toContain("Amenities");
    expect(t).not.toContain("https://");
    expect(t).toContain("1 Example Street, Testville 600001");
    expect(t).toMatch(/Security deposit:? ?None/);
  });
});

// ---------------------------------------------------------------------------------------------
// The designer's 2026-12-22 print decisions (ux §10.2, commit 5a33a0a; plan step 5 group). Red until 5b.
// On a closed lead the view gives every version send_blocker "lead_closed" and lead_overview the closed lead, so the
// fixtures set both (and lead_stage on the version) the way the database would.
const LOST = { lead_stage: "lost", send_blocker: "lead_closed" } as const;
const WON = { lead_stage: "won", send_blocker: "lead_closed" } as const;
const wonLead = () => lostLead({ stage: "won", lost_reason: null });

describe("S-PR-NOT-READY endings (ux §10.2 table, designer 2026-12-22): the first matching row wins, exactly one ending", () => {
  const NOT_READY = "Only a version that's ready to send, or already sent, can be printed.";
  const E = {
    replaced: "Open the latest version.",
    discarded: "It was discarded, so it was never sent.",
    leadClosed: "This lead is closed. Reopen it to work on this proposal.",
    needsApproval: "Get approval first.",
    waiting: "It's waiting for approval.",
    rejected: "Its approval was rejected. The proposal page says what to do next.",
    withdrawn: "Its approval request was withdrawn. The proposal page says what to do next.",
    closed: "Its approval request closed when the lead was won or lost. The proposal page says what to do next.",
    voided: "Its approval was cancelled. The proposal page says what to do next.",
    blocked: "It can't be sent yet. The proposal page says what to do next.",
  };
  const carried = (over: Partial<ProposalVersionRow> = {}): Opts => {
    const { v1, v2, lines } = carriedPair();
    return { versions: [v1, { ...v2, ...over }], lines };
  };
  // [case, opts, ending, version number]
  const rows: [string, () => Opts, string, number][] = [
    ["row 1: replaced, never sent", () => ({ versions: replacedPair() }), E.replaced, 1],
    ["row 1 before row 3: replaced, never sent, on a lost lead", () => ({ lead: lostLead(), versions: replacedPair(LOST, LOST) }), E.replaced, 1],
    ["row 2: discarded", () => ({ versions: [discardedVersion()], lines: [edLine()] }), E.discarded, 1],
    ["row 2 before row 3: discarded, on a lost lead", () => ({ lead: lostLead(), versions: [discardedVersion(LOST)], lines: [edLine()] }), E.discarded, 1],
    ["row 3: a draft at tariff on a lost lead", () => ({ lead: lostLead(), versions: [draftAtTariff(LOST)], lines: [edLine()] }), E.leadClosed, 1],
    ["row 3: an approved version, never sent, on a won lead", () => ({ lead: wonLead(), versions: [approvedFrozen(WON)] }), E.leadClosed, 1],
    ["row 3: a carried draft on a won lead", () => ({ lead: wonLead(), ...carried(WON) }), E.leadClosed, 2],
    ["row 3 before row 4: a draft that needs approval, on a lost lead", () => ({ lead: lostLead(), versions: [draftNeedsApproval(LOST)] }), E.leadClosed, 1],
    ["row 3 before row 8: a closed request, the lead still lost", () => ({ lead: lostLead(), versions: [closedVersion(false)] }), E.leadClosed, 1],
    ["row 4: a draft that needs approval", () => ({ versions: [draftNeedsApproval()] }), E.needsApproval, 1],
    ["row 5: waiting", () => ({ versions: [waitingVersion()] }), E.waiting, 1],
    ["row 6: rejected", () => ({ versions: [rejectedVersion()] }), E.rejected, 1],
    ["row 7: withdrawn", () => ({ versions: [withdrawnVersion()] }), E.withdrawn, 1],
    ["row 8: closed, the lead since reopened", () => ({ versions: [closedVersion(true)] }), E.closed, 1],
    ["row 9: voided", () => ({ versions: [voidedVersion()] }), E.voided, 1],
    ["row 10: a draft at tariff with tariff_changed", () => ({ versions: [draftAtTariff({ send_blocker: "tariff_changed" })], lines: [edLine()] }), E.blocked, 1],
    ["row 10: an approved version with line_not_offered", () => ({ versions: [approvedFrozen({ send_blocker: "line_not_offered" })] }), E.blocked, 1],
    ["row 10: a carried draft with below_min_quantity", () => carried({ send_blocker: "below_min_quantity" }), E.blocked, 2],
    ["row 10: a draft at tariff with below_min_term", () => ({ versions: [draftAtTariff({ send_blocker: "below_min_term" })], lines: [edLine()] }), E.blocked, 1],
  ];
  it.each(rows)('%s: the body is exactly "Only a version … can be printed. {ending}", and no other ending shows', async (_, opts, ending, n) => {
    print(opts(), `?valid_until=${day(10)}`, n);
    expect(await screen.findByText("This version can't be printed")).toBeTruthy();
    const full = `${NOT_READY} ${ending}`;
    // The deepest element holding both parts is the body paragraph, and it holds nothing else
    const holders = Array.from(document.body.querySelectorAll("*")).filter((el) => textOf(el).includes(NOT_READY) && textOf(el).includes(ending));
    const deepest = holders.filter((el) => !holders.some((o) => o !== el && el.contains(o)));
    expect(deepest.map(textOf)).toEqual([full]);
    for (const other of Object.values(E)) if (other !== ending) expect(body()).not.toContain(other);
    expect(screen.getByRole("link", { name: /Back to proposal$/ }).getAttribute("href")).toMatch(new RegExp(`^/proposals/${P}`));
    await settle();
    expect(body()).not.toContain("Prices are valid until");
    expect(screen.queryByRole("button", { name: "Print or save as PDF" })).toBeNull();
  });
});

describe("on a closed lead (ux §10.2, designer 2026-12-22): sent, accepted, declined and expired versions still print", () => {
  const cases: [string, () => { lead: Lead; v: ProposalVersionRow }][] = [
    ["sent, on a lost lead", () => ({ lead: lostLead(), v: sentVersion(day(-3), day(27), LOST) })],
    ["accepted, on a won lead", () => ({ lead: wonLead(), v: acceptedVersion(WON) })],
    ["declined, on a lost lead", () => ({ lead: lostLead(), v: declinedVersion(LOST) })],
    ["expired, on a lost lead", () => ({ lead: lostLead(), v: expiredVersion(LOST) })],
  ];
  it.each(cases)("%s: S-PR-READY with its stored valid-until date, ignoring ?valid_until", async (_, make) => {
    const { lead, v } = make();
    print({ lead, versions: [v], lines: [edLine()] }, `?valid_until=${day(5)}`);
    expect(textOf(await ready())).toBe(spaceLine(fmtDate(v.valid_until)));
    expect(screen.getByRole("button", { name: "Print or save as PDF" })).toBeTruthy();
    expect(body()).not.toContain("This version can't be printed");
    expect(body()).not.toContain("This lead is closed.");
  });

  it('S-PR-EXPIRED-NOTE on a closed lead shows only its first sentence: "This version expired on {date}."', async () => {
    const v = expiredVersion(LOST);
    print({ lead: lostLead(), versions: [v], lines: [edLine()] });
    await ready();
    const note = await screen.findByText(`This version expired on ${fmtDate(v.valid_until)}.`);
    expect(textOf(note)).toBe(`This version expired on ${fmtDate(v.valid_until)}.`);
    expect(screenOnly(note)).toBe(true);
    expect(body()).not.toContain("To send it again, make changes and send a new version.");
  });
});

// ---------------------------------------------------------------------------------------------
// S-PR-REPLACED-NOTE (ux §10.2, designer 2026-12-22 point 3, commit e1652be; extra scope after step 6a). Red until the
// builder adds it: a version replaced after it was sent prints its stored date with a screen-only note.
describe("S-PR-REPLACED-NOTE: a version replaced after it was sent", () => {
  const NOTE_TEXT = "This is an earlier version. Version 2 replaced it.";
  const LOST_V = { lead_stage: "lost", send_blocker: "lead_closed" } as const;
  it.each([
    ["on an open lead", () => ({ versions: replacedAfterSent() })],
    ["on a lost lead", () => ({ lead: lostLead(), versions: replacedAfterSent(LOST_V, LOST_V) })],
  ] as [string, () => Opts][])('%s: S-PR-READY with the stored date (the query ignored) and "This is an earlier version. Version 2 replaced it." on screen only', async (_, opts) => {
    const o = opts();
    print({ ...o, lines: [edLine()] }, `?valid_until=${day(30)}`);
    const box = await ready();
    expect(textOf(box)).toBe(spaceLine(fmtDate(o.versions![0].valid_until)));
    const note = await screen.findByText(NOTE_TEXT);
    expect(textOf(note)).toBe(NOTE_TEXT);
    expect(screenOnly(note)).toBe(true);
    expect(body()).not.toContain("This version expired on");
    expect(body()).not.toContain("Only a version that's ready to send");
  });
});
