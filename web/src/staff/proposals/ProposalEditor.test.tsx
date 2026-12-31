// The builder (ux §4; spec 05 State map rows "Builder lines (§4.2)" and "Builder summary and page (§4.3–§4.7)";
// AC-U1, U3, U4, U5, U8, U11 and the AC-U12 hint; plan 05 step 4a, against step 4b). Tester-owned.
// Red until 4b: ./ProposalEditor, ./NewProposalPage and ./ProposalPage don't exist, so the file fails to load.
// Left for later steps: "Save and ask for approval" and the ask sheet (step 6), "Discard" (05b).
// Step 4d (red until the 4d build): the designer's 2026-12-22 decisions (ux "Changes 2026-12-22"): S-DEP-BAD, S-NOTICE-BAD,
// S-TERM-BAD (empty allowed), the tariff re-read after S-ED-TARIFF-CHANGED, S-ED-LINE-REFUSED, the carried sub, and S-ED-LEAVE on
// "Cancel", the version pills and beforeunload.
//
// How it runs: on the fake PostgREST with the made-up catalogue in fixtures/proposal-editor.ts. A new proposal
// renders ProposalEditor at /leads/:id/proposals/new (its first save navigates to ProposalPage at
// /proposals/:id); a saved draft renders ProposalPage, which reads the version and passes it to the editor, so a
// save's refetch reaches the screen. The signed-in user is STAFF, so {deciders} is both super admins.
// Live previews (line results, totals, the approval line) are asserted as typed; field errors after a save
// attempt, so the checks hold whether the builder shows them live or on save. Money in the editor is a preview
// only; the server's paise are proven in tests/proposals.sql (step 1).
//
// Fixture simplification (S-ED-NOT-CURRENT): after the refusal the fake keeps the edited version's status
// "draft" while its current_version_no becomes 2, because the screen reads the status from the view and does no
// status maths; the case checks only that the page learns {m} from a reread, never from the message.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { Route, Routes, useLocation } from "react-router-dom";

const SUPABASE_URL = "https://proposal-editor-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://proposal-editor-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { ProposalEditor } from "./ProposalEditor";
import NewProposalPage from "./NewProposalPage";
import ProposalPage from "./ProposalPage";
import type { Lead, Person } from "../leads/data";
import type { PriceListRow, ProposalLineRow, ProposalVersionRow } from "./data";
import { fakePostgrest, type FakeAnswer, type FakeRequest, type FakeRow } from "../../fixtures/postgrest";
import { BOTH_SUPERS, LANDLORD, PEOPLE, STAFF, SUPER_A, SUPER_B, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";
import {
  ED_LEAD, HARBOUR, LAKESIDE, LOCATION_ROWS, NEW_P, NEW_V, P, SEEN_AT, SERVICE_ROWS, SETTINGS_ROWS, T_HD_H, T_PC_H, TERMS,
  V1, V2, approvedV1Request, carriedPair, edDraft, edLead, edLine, priceList, tariffRows,
} from "../../fixtures/proposal-editor";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

type Tables = Record<string, FakeRow[]>;
type Rpc = (fn: string, args: Record<string, unknown>, tables: Tables) => FakeAnswer | Promise<FakeAnswer>;
const ok: Rpc = () => ({ status: 200, body: null });
const refuse = (message: string, hint: string | null): FakeAnswer => ({ status: 400, body: { code: "P0001", details: null, hint, message } });
const asRows = (r: object[]) => r as unknown as FakeRow[];

const SPACE_PREVIEW = "Prices are valid until the valid-until date you pick when sending. Space is subject to availability on a first-come, first-served basis and is reserved only once the security deposit is received. A confirmation, purchase order or token payment doesn't reserve space.";
const NOTE_HINT = "Shown to the client exactly as written. Don't promise to hold space here: the line about availability and the security deposit is added for you.";
const NO_APPROVAL = "No approval needed. Everything is at tariff or above.";
const NEEDS = `Needs approval from ${BOTH_SUPERS} before it can be sent:`;
// Field errors from the designer's 2026-12-22 pass (ux §4.3)
const DEP_BAD = "Enter a deposit of ₹0 or more.";
const NOTICE_BAD = "Enter a notice period of 0 to 24 months, in whole or half months.";
const TERM_BAD = "Enter a minimum term of 1 to 120 whole months.";

/** Shows the router's current path, so a test can see where a navigation went */
function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}
const where = () => screen.getByTestId("where").textContent;

type Opts = {
  me?: Person; lead?: Lead; versions?: ProposalVersionRow[]; lines?: ProposalLineRow[]; prices?: PriceListRow[];
  requests?: FakeRow[]; rpc?: Rpc; fail?: (req: FakeRequest) => FakeAnswer | undefined; hang?: (url: URL) => boolean;
};

function backend(o: Opts) {
  const lead = o.lead ?? edLead();
  const tables: Tables = {
    lead_overview: asRows([lead]), proposal_price_list: asRows(o.prices ?? priceList()), locations: asRows(LOCATION_ROWS),
    services: asRows(SERVICE_ROWS), tariffs: asRows(tariffRows()), settings: asRows(SETTINGS_ROWS), staff_users: asRows(PEOPLE),
    proposal_version_overview: asRows(o.versions ?? []), proposal_lines: asRows(o.lines ?? []),
    approval_overview: o.requests ?? [], proposals: asRows([{ id: P, ref: "PR-00041", lead_id: ED_LEAD }]),
    lead_activities: [], lead_extension_state: [], ref_items: [], aggregators: [],
  };
  const rpc = o.rpc ?? ok;
  const fake = fakePostgrest({
    url: SUPABASE_URL, tables, fail: o.fail,
    rpc: (fn, args) => rpc(fn, (args ?? {}) as Record<string, unknown>, tables),
  });
  const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (o.hang?.(url)) return new Promise<Response>(() => {});
    return fake.fetch(input, init);
  };
  vi.stubGlobal("fetch", fetch);
  return { fake, tables, lead };
}

const routes = (newPage: ReactElement) => (
  <>
    <Routes>
      <Route path="/leads/:id/proposals/new" element={newPage} />
      <Route path="/proposals/:id" element={<ProposalPage />} />
      <Route path="/proposals/:id/versions/:n" element={<ProposalPage />} />
      <Route path="/leads/:id" element={<p>E2E lead page</p>} />
    </Routes>
    <Where />
  </>
);

/** A new proposal: ProposalEditor without a version, for the given lead */
function renderNew(o: Opts = {}) {
  const b = backend(o);
  const view = renderSignedIn(routes(<ProposalEditor lead={b.lead} />), { me: o.me ?? STAFF, path: `/leads/${b.lead.id}/proposals/new` });
  return { ...b, ...view };
}
/** The new-proposal route as the app mounts it (NewProposalPage reads the lead itself) */
function renderNewPage(o: Opts = {}) {
  const b = backend(o);
  const view = renderSignedIn(routes(<NewProposalPage />), { me: o.me ?? STAFF, path: `/leads/${b.lead.id}/proposals/new` });
  return { ...b, ...view };
}
/** A saved draft on the proposal page (default: version 1 of PR-00041, at tariff) */
function renderSaved(o: Opts = {}, path = `/proposals/${P}`) {
  const b = backend({ versions: [edDraft()], lines: [edLine()], ...o });
  const view = renderSignedIn(routes(<NewProposalPage />), { me: o.me ?? STAFF, path });
  return { ...b, ...view };
}

/** Lets pending requests finish (two macrotask turns; no wall-clock wait). */
async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

const rpcCalls = (fake: ReturnType<typeof fakePostgrest>, fn?: string) =>
  fake.requests.filter((r) => (fn ? r.path === `/rest/v1/rpc/${fn}` : r.path.startsWith("/rest/v1/rpc/")));
const bodyOf = (r: FakeRequest) => r.body as Record<string, unknown> & { p: { lines: Record<string, unknown>[] } & Record<string, unknown> };

/** AC-U1: the single control wrapped by the <label> whose caption (first element) is `caption`; null if none. */
function fieldIn(scope: HTMLElement, caption: string | RegExp): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  const match = (t: string) => (typeof caption === "string" ? t === caption : caption.test(t));
  const labels = Array.from(scope.querySelectorAll("label")).filter((l) => l.firstElementChild && match(textOf(l.firstElementChild)));
  if (labels.length > 1) throw new Error(`more than one label "${String(caption)}"`);
  if (!labels.length) return null;
  const controls = labels[0].querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea");
  if (controls.length !== 1) throw new Error(`label "${String(caption)}" wraps ${controls.length} controls`);
  return controls[0];
}
function field<T extends HTMLElement = HTMLInputElement>(scope: HTMLElement, caption: string | RegExp): T {
  const f = fieldIn(scope, caption);
  if (!f) throw new Error(`no field labelled "${String(caption)}"`);
  return f as unknown as T;
}
const labelText = (el: HTMLElement) => textOf(el.closest("label") ?? el);

const line = (i: number) => screen.getByRole("group", { name: `Line ${i}` });
const lines = () => screen.queryAllByRole("group", { name: /^Line \d+$/ });
const location = (i: number) => field<HTMLSelectElement>(line(i), "Location");
const service = (i: number) => field<HTMLSelectElement>(line(i), "Service");
const quantity = (i: number) => field(line(i), "Quantity");
const price = (i: number) => field(line(i), /^Price per \w+ a month \(₹\)$/);
const deposit = () => field(document.body, "Security deposit (₹)");
const notice = () => field(document.body, "Notice period (months)");
const term = () => field(document.body, "Minimum term (months)");
const note = () => field<HTMLTextAreaElement>(document.body, "Availability note (optional)");
const picked = (s: HTMLSelectElement) => textOf(s.selectedOptions[0] ?? s);

const type = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); });
/** Picks the option whose text is `text` */
async function choose(s: HTMLSelectElement, text: string) {
  const opt = Array.from(s.options).find((o) => textOf(o) === text);
  if (!opt) throw new Error(`no option "${text}" in [${Array.from(s.options).map((o) => textOf(o)).join(" | ")}]`);
  await act(async () => { fireEvent.change(s, { target: { value: opt.value } }); });
}
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
const save = () => press("Save draft");

/** The section under the h2 `name` (its Card, or the heading's parent) */
function region(name: string): HTMLElement {
  const h = screen.getByRole("heading", { level: 2, name });
  return (h.closest("section") ?? h.parentElement) as HTMLElement;
}
/** Waits until the editor has priced its lines: line 1 is on screen and the summary's monthly total isn't ₹0 */
const priced = () => waitFor(() => {
  expect(screen.getByRole("group", { name: "Line 1" })).toBeTruthy();
  expect(textOf(document.body)).toMatch(/Monthly total: ₹[1-9]/);
});
/** The summary's approval line: the aria-live="polite" node that holds `text` */
async function liveNode(text: string) {
  const el = await screen.findByText((_, node) => !!node && node.getAttribute("aria-live") === "polite" && textOf(node).includes(text));
  return el as HTMLElement;
}
const describedText = (el: HTMLElement) => (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)
  .map((id) => { const d = document.getElementById(id); return d ? textOf(d) : ""; }).join(" ");

// ---------------------------------------------------------------------------------------------
describe("page header, sections and labels (ux §4.1–§4.4; AC-U1, AC-U7)", () => {
  it('new proposal: h1 "New proposal", the sub, the back link, the intro and the new-proposal note; "Cancel" and "Save draft" in "Draft actions"', async () => {
    renderNewPage();
    expect(await screen.findByRole("heading", { level: 1, name: "New proposal" })).toBeTruthy();
    await priced();
    const body = textOf(document.body);
    expect(body).toContain("For E2E Proposals Contact · E2E Proposals Test Co · LD-06401");
    expect(screen.getByRole("link", { name: /E2E Proposals Contact$/ }).getAttribute("href")).toBe(`/leads/${ED_LEAD}`);
    expect(body).toContain("Each line starts at today's tariff for that location. Prices are per month and exclude GST.");
    expect(body).toContain("Lines are filled in from the lead's requirement. Change anything before saving.");
    const actions = screen.getByRole("group", { name: "Draft actions" });
    expect(within(actions).getByRole("button", { name: "Save draft" })).toBeTruthy();
    expect(within(actions).getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it('the sub leaves out the company when the lead has none: "For E2E Proposals Contact · LD-06401"', async () => {
    renderNew({ lead: edLead({ company: "" }) });
    await priced();
    expect(textOf(document.body)).toContain("For E2E Proposals Contact · LD-06401");
    expect(textOf(document.body)).not.toContain("For E2E Proposals Contact · ·");
  });

  it("AC-U7: one h1; the four sections are h2s in order; each line is an h3; every date is a <time> with a valid dateTime", async () => {
    const { container } = renderNew({ lead: edLead({ service_codes: ["E2E-HD", "E2E-PC"] }) });
    await priced();
    expect(screen.getAllByRole("heading", { level: 1 }).map(textOf)).toEqual(["New proposal"]);
    expect(screen.getAllByRole("heading", { level: 2 }).map(textOf))
      .toEqual(["What you're offering", "Deposit, notice and term", "Availability note and terms", "Summary"]);
    expect(screen.getAllByRole("heading", { level: 3 }).map(textOf)).toEqual(["Line 1", "Line 2"]);
    const times = Array.from(container.querySelectorAll("time"));
    expect(times.map(textOf)).toContain("1 Apr 2026");
    for (const t of times) expect(Number.isNaN(Date.parse(t.getAttribute("dateTime") ?? ""))).toBe(false);
  });

  it("AC-U1: each of the eight editor labels wraps exactly one control; each line is a group named by its heading", async () => {
    renderNew();
    await priced();
    const l1 = line(1);
    for (const caption of ["Location", "Service", "Quantity", "Price per seat a month (₹)"]) expect(fieldIn(l1, caption)).not.toBeNull();
    for (const caption of ["Security deposit (₹)", "Notice period (months)", "Minimum term (months)", "Availability note (optional)"]) {
      expect(fieldIn(document.body, caption)).not.toBeNull();
    }
    expect(location(1).tagName).toBe("SELECT");
    expect(service(1).tagName).toBe("SELECT");
    expect(note().tagName).toBe("TEXTAREA");
    for (const l of Array.from(document.querySelectorAll("label"))) expect(l.querySelectorAll("input, select, textarea").length).toBe(1);
    await press("Add a line");
    expect(lines().map((g) => g.getAttribute("aria-labelledby") ? textOf(document.getElementById(g.getAttribute("aria-labelledby")!)!) : ""))
      .toEqual(["Line 1", "Line 2"]);
    expect(fieldIn(line(2), "Location")).not.toBeNull();
    expect(fieldIn(line(2), "Location")).not.toBe(fieldIn(line(1), "Location"));
  });

  it('AC-U6 (unit part): quantity and term open a numeric keyboard, price, deposit and notice a decimal one; the quantity hint is the unit ("Seats")', async () => {
    renderNew();
    await priced();
    expect(quantity(1).getAttribute("inputmode")).toBe("numeric");
    expect(price(1).getAttribute("inputmode")).toBe("decimal");
    expect(deposit().getAttribute("inputmode")).toBe("decimal");
    expect(notice().getAttribute("inputmode")).toBe("decimal");
    expect(term().getAttribute("inputmode")).toBe("numeric");
    expect(labelText(quantity(1))).toContain("Seats");
  });

  it('"Availability note (optional)": placeholder, the AC-U12 hint exactly, the "{n} of 500" counter; "What the client also sees" shows the {SPACE LINE} preview and the standard terms', async () => {
    renderNew();
    await priced();
    const n = note();
    expect(n.getAttribute("placeholder")).toBe("e.g. 6 seats free on the first floor from 1 February");
    expect(labelText(n)).toContain(NOTE_HINT);
    const notes = region("Availability note and terms");
    expect(textOf(notes)).toContain("0 of 500");
    await type(n, "E2E note");
    expect(textOf(notes)).toContain("8 of 500");
    expect(textOf(notes)).toContain(SPACE_PREVIEW);
    expect(textOf(notes)).toContain("This proposal is not a binding offer. A contract needs a signed agreement.");
    await waitFor(() => expect(textOf(notes)).toContain(`Standard terms (from Settings): ${TERMS}`));
    // Terms over several lines keep their lines (11)
    expect(within(notes).getByText(/^Standard terms \(from Settings\)/).className).toContain("whitespace-pre-line");
    // The preview is text, not a form control
    expect(fieldIn(document.body, "What the client also sees")).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe("lines (ux §4.2)", () => {
  it("default lines: one per lead location × long-term service with a tariff, in the lead's location order; per-seat quantity is the lead's seats", async () => {
    renderNew({ lead: edLead({ location_ids: [LAKESIDE, HARBOUR], service_codes: ["E2E-HD"] }) });
    await priced();
    expect(lines().length).toBe(2);
    expect([picked(location(1)), picked(service(1)), quantity(1).value]).toEqual(["E2E Lakeside Centre", "E2E Hot Desk", "6"]);
    expect([picked(location(2)), picked(service(2)), quantity(2).value]).toEqual(["E2E Harbour Centre", "E2E Hot Desk", "6"]);
    expect(textOf(line(1))).toContain("₹27,000 a month");
    expect(textOf(line(2))).toContain("₹24,000 a month");
  });

  it("default lines skip a service without a tariff there and a short-term service; other units default to the tariff minimum", async () => {
    renderNew({ lead: edLead({ service_codes: ["E2E-DAY", "E2E-PC", "E2E-MS", "E2E-DD"] }) });
    await priced();
    expect(lines().length).toBe(2);
    expect([picked(service(1)), quantity(1).value]).toEqual(["E2E Private Cabin", "1"]);
    expect([picked(service(2)), quantity(2).value]).toEqual(["E2E Dedicated Desk", "5"]);
    expect(labelText(quantity(2))).toContain("Desks");
    expect(fieldIn(line(1), "Price per cabin a month (₹)")).not.toBeNull();
  });

  it('a lead with no locations gets one empty line: "Pick a location" first and disabled; Service disabled with "Pick a location first." (AC-U8)', async () => {
    renderNew({ lead: edLead({ location_ids: [], service_codes: [] }) });
    await screen.findByRole("group", { name: "Line 1" });
    expect(lines().length).toBe(1);
    const loc = location(1);
    expect(Array.from(loc.options).map((o) => textOf(o))).toEqual(["Pick a location", "E2E Harbour Centre", "E2E Lakeside Centre", "E2E Garden Court"]);
    expect(loc.options[0].disabled).toBe(true);
    expect(service(1).disabled).toBe(true);
    expect(labelText(service(1))).toContain("Pick a location first.");
  });

  it("Service lists only the location's long-term services with a current tariff", async () => {
    renderNew({ lead: edLead({ location_ids: [], service_codes: [] }) });
    await screen.findByRole("group", { name: "Line 1" });
    await choose(location(1), "E2E Harbour Centre");
    const names = Array.from(service(1).options).filter((o) => !o.disabled).map((o) => textOf(o));
    expect(names).toEqual(["E2E Hot Desk", "E2E Private Cabin", "E2E Dedicated Desk"]);
    await choose(location(1), "E2E Lakeside Centre");
    expect(Array.from(service(1).options).filter((o) => !o.disabled).map((o) => textOf(o))).toEqual(["E2E Hot Desk", "E2E Meeting Suite"]);
  });

  it("S-LN-NO-SERVICES: a location without long-term prices says so under Service", async () => {
    renderNew({ lead: edLead({ location_ids: [], service_codes: [] }) });
    await screen.findByRole("group", { name: "Line 1" });
    await choose(location(1), "E2E Garden Court");
    expect(textOf(line(1))).toContain("E2E Garden Court has no long-term prices yet. Ask a super admin to add them under Settings → Tariffs.");
  });

  it("the tariff line: price, unit, date, minimum quantity and minimum term", async () => {
    renderNew({ lead: edLead({ service_codes: ["E2E-DD"] }) });
    await priced();
    expect(textOf(line(1))).toContain("Tariff: ₹5,500 per desk a month, from 1 Apr 2026 · Minimum 5 desks · Minimum term 3 months");
  });

  it("the tariff line carries the capacity note", async () => {
    renderNew();
    await priced();
    const t = textOf(line(1));
    expect(t).toContain("Tariff: ₹4,000 per seat a month, from 1 Apr 2026");
    expect(t).toContain("Minimum term 6 months");
    expect(t).toContain("E2E note: up to 40 seats");
  });

  it('S-LN-AT-TARIFF: "At tariff" and the line total', async () => {
    renderNew();
    await priced();
    expect(textOf(line(1))).toContain("At tariff");
    expect(textOf(line(1))).toContain("₹24,000 a month");
  });

  it('S-LN-BELOW: "₹500 below tariff per seat (12.5%). Needs approval." and "₹21,000 a month"', async () => {
    renderNew();
    await priced();
    await type(price(1), "3500");
    expect(textOf(line(1))).toContain("₹500 below tariff per seat (12.5%). Needs approval.");
    expect(textOf(line(1))).toContain("₹21,000 a month");
  });

  it('S-LN-ABOVE: "₹500 above tariff per seat", no approval needed', async () => {
    renderNew();
    await priced();
    await type(price(1), "4500");
    expect(textOf(line(1))).toContain("₹500 above tariff per seat");
    expect(textOf(line(1))).toContain("₹27,000 a month");
    expect(textOf(line(1))).not.toContain("Needs approval");
  });

  it("S-LN-BELOW-MIN-QTY blocks saving: \"The minimum for E2E Dedicated Desk is 5 desks. A super admin can change the minimum in Settings → Tariffs.\"", async () => {
    const { fake } = renderNew({ lead: edLead({ service_codes: ["E2E-DD"] }) });
    await priced();
    await type(quantity(1), "3");
    await save();
    expect(textOf(line(1))).toContain("The minimum for E2E Dedicated Desk is 5 desks. A super admin can change the minimum in Settings → Tariffs.");
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
  });

  it.each(["abc", "0"])('S-LN-NO-PRICE: price "%s" shows "Enter a price above ₹0." and blocks saving', async (value) => {
    const { fake } = renderNew();
    await priced();
    await type(price(1), value);
    await save();
    expect(textOf(line(1))).toContain("Enter a price above ₹0.");
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
  });

  it.each(["0", "2001", "1.5"])('S-LN-BAD-QTY: quantity "%s" shows "Enter a whole number from 1 to 2,000." and blocks saving', async (value) => {
    const { fake } = renderNew();
    await priced();
    await type(quantity(1), value);
    await save();
    expect(textOf(line(1))).toContain("Enter a whole number from 1 to 2,000.");
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
  });

  it("S-LN-DUPLICATE: the same service at the same location on line 2 is an error on line 2's Service and blocks saving", async () => {
    const { fake } = renderNew();
    await priced();
    await press("Add a line");
    await choose(location(2), "E2E Harbour Centre");
    await choose(service(2), "E2E Hot Desk");
    await save();
    expect(textOf(line(2))).toContain("E2E Hot Desk at E2E Harbour Centre is already on line 1. Change the quantity there instead.");
    expect(service(2).getAttribute("aria-invalid")).toBe("true");
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
  });

  it('S-LN-INCOMPLETE: a line without a location or service shows "Pick a location and a service." and blocks saving', async () => {
    const { fake } = renderNew();
    await priced();
    await press("Add a line");
    await save();
    expect(textOf(line(2))).toContain("Pick a location and a service.");
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
  });

  it("S-LN-NOT-OFFERED: a saved line that isn't offered any more blocks saving until it is removed", async () => {
    const gone = edLine({ id: uid(6459), position: 2, service_code: "E2E-PC", location_id: LAKESIDE, tariff_id: uid(6419),
      service_name: "E2E Private Cabin", location_name: "E2E Lakeside Centre", per: "cabin", quantity: 1,
      tariff_paise: 1300000, price_paise: 1300000, tariff_deposit_paise: 2600000 });
    const { fake } = renderSaved({ lines: [edLine(), gone] });
    await screen.findByRole("group", { name: "Line 2" });
    await waitFor(() => expect(textOf(line(2))).toContain("E2E Private Cabin at E2E Lakeside Centre isn't offered any more. Remove this line."));
    await save();
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
    await press("Remove line 2");
    await save();
    await waitFor(() => expect(rpcCalls(fake, "save_proposal_draft").length).toBe(1));
    expect(bodyOf(rpcCalls(fake, "save_proposal_draft")[0]).p.lines)
      .toEqual([{ service_code: "E2E-HD", location_id: HARBOUR, quantity: 6, price_paise: null, tariff_id: T_HD_H }]);
  });

  it('"Remove line {i}" is hidden with one line; removing gives the toast "Line {i} removed" and moves focus to the next heading, else the previous (AC-U3)', async () => {
    renderNew({ lead: edLead({ service_codes: ["E2E-HD", "E2E-PC", "E2E-DD"] }) });
    await priced();
    expect(lines().length).toBe(3);
    await press("Remove line 2");
    expect(await screen.findByText("Line 2 removed")).toBeTruthy();
    expect(lines().length).toBe(2);
    expect(picked(service(2))).toBe("E2E Dedicated Desk");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 3, name: "Line 2" }));
    await press("Remove line 2");
    expect(lines().length).toBe(1);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 3, name: "Line 1" }));
    expect(screen.queryByRole("button", { name: "Remove line 1" })).toBeNull();
  });

  it('"Add a line" adds an empty line and moves focus to its "Location" (AC-U3)', async () => {
    renderNew();
    await priced();
    await press("Add a line");
    expect(lines().length).toBe(2);
    expect(document.activeElement).toBe(location(2));
  });

  it('20-line cap: "Add a line" is disabled at 20 lines with "A proposal can have up to 20 lines. Make a separate proposal for more." (AC-U8)', async () => {
    renderNew();
    await priced();
    for (let i = 1; i < 20; i++) await press("Add a line");
    expect(lines().length).toBe(20);
    expect((screen.getByRole("button", { name: "Add a line" }) as HTMLButtonElement).disabled).toBe(true);
    expect(textOf(document.body)).toContain("A proposal can have up to 20 lines. Make a separate proposal for more.");
  });
});

// ---------------------------------------------------------------------------------------------
describe("deposit, notice and term (ux §4.3)", () => {
  it("defaults and hints: the tariff deposit (2 months of the offered rent), the longest notice, the term from the lead's duration", async () => {
    renderNew();
    await priced();
    expect(labelText(deposit())).toContain("Tariff deposit: ₹48,000 (2 months' rent)");
    expect(labelText(notice())).toContain("Tariff: 2 months");
    expect(labelText(term())).toContain("The shortest commitment the client signs up for. The tariff minimum is 6 months.");
    expect(term().value).toBe("11");
  });

  it("the deposit follows the lines until the user types in it (D-1: months of the offered rent)", async () => {
    renderNew();
    await priced();
    await type(price(1), "3500");
    expect(labelText(deposit())).toContain("Tariff deposit: ₹42,000 (2 months' rent)");
    const dn = textOf(region("Deposit, notice and term"));
    expect(dn).not.toContain("less than the tariff deposit");
    expect(textOf(region("Summary"))).toContain("Security deposit: ₹42,000");
  });

  it('a lower deposit: "₹12,000 less than the tariff deposit. Needs approval."; "Use the tariff deposit" puts it back and then hides', async () => {
    renderNew();
    await priced();
    expect(screen.queryByRole("button", { name: "Use the tariff deposit" })).toBeNull();
    await type(deposit(), "36,000");
    expect(textOf(region("Deposit, notice and term"))).toContain("₹12,000 less than the tariff deposit. Needs approval.");
    await press("Use the tariff deposit");
    expect(textOf(region("Deposit, notice and term"))).not.toContain("less than the tariff deposit");
    expect(screen.queryByRole("button", { name: "Use the tariff deposit" })).toBeNull();
    expect(textOf(region("Summary"))).toContain("Security deposit: ₹48,000");
  });

  it('a higher deposit: "₹12,000 more than the tariff deposit. Needs approval."', async () => {
    renderNew();
    await priced();
    await type(deposit(), "60000");
    expect(textOf(region("Deposit, notice and term"))).toContain("₹12,000 more than the tariff deposit. Needs approval.");
    expect(screen.getByRole("button", { name: "Use the tariff deposit" })).toBeTruthy();
  });

  it('notice: shorter "1 month shorter than the tariff. Needs approval."; longer "1 month longer than the tariff." with no approval', async () => {
    renderNew();
    await priced();
    await type(notice(), "1");
    expect(textOf(region("Deposit, notice and term"))).toContain("1 month shorter than the tariff. Needs approval.");
    await type(notice(), "3");
    const dn = textOf(region("Deposit, notice and term"));
    expect(dn).toContain("1 month longer than the tariff.");
    expect(dn).not.toContain("longer than the tariff. Needs approval.");
    expect(dn).not.toContain("shorter than the tariff");
  });

  it('a term below the tariff minimum is a field error that blocks saving: "The minimum term for E2E Hot Desk is 6 months."', async () => {
    const { fake } = renderNew();
    await priced();
    await type(term(), "3");
    await save();
    expect(textOf(region("Deposit, notice and term"))).toContain("The minimum term for E2E Hot Desk is 6 months.");
    expect(term().getAttribute("aria-invalid")).toBe("true");
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
  });

  it('"Tariff deposit: none" when the lines have no deposit in the tariff', async () => {
    renderNew({ lead: edLead({ location_ids: [LAKESIDE], service_codes: ["E2E-MS"], seats: null, duration_months: null }) });
    await priced();
    expect(labelText(deposit())).toContain("Tariff deposit: none");
  });
});

// ---------------------------------------------------------------------------------------------
describe("summary and the approval line (ux §4.5; AC-U5)", () => {
  it('the summary: "Monthly total: ₹24,000 + GST ₹4,320 (18%) = ₹28,320 a month", deposit, notice and term', async () => {
    renderNew();
    await priced();
    const s = textOf(region("Summary"));
    expect(s).toContain("Monthly total: ₹24,000 + GST ₹4,320 (18%) = ₹28,320 a month");
    expect(s).toContain("Security deposit: ₹48,000");
    expect(s).toContain("Notice: 2 months");
    expect(s).toContain("Minimum term: 11 months");
  });

  it("the GST rate shows only when every line shares one: 18% and 12% give no rate; a deposit mixing months and none has no \"rent\" bracket", async () => {
    renderNew({ lead: edLead({ location_ids: [LAKESIDE], service_codes: ["E2E-HD", "E2E-MS"] }) });
    await priced();
    expect(textOf(region("Summary"))).toContain("Monthly total: ₹47,000 + GST ₹7,260 = ₹54,260 a month");
    expect(labelText(deposit())).toContain("Tariff deposit: ₹54,000");
    expect(labelText(deposit())).not.toContain("rent");
  });

  it("S-ED-NO-APPROVAL at tariff; S-ED-NEEDS-APPROVAL for one line below (one-line form); the live node's text changes only when needed flips", async () => {
    renderNew();
    await priced();
    const live = await liveNode(NO_APPROVAL);
    expect(textOf(live)).toContain(NO_APPROVAL);
    await type(price(1), "3500");
    await waitFor(() => expect(textOf(live)).toContain(NEEDS));
    expect(within(live).getAllByRole("listitem").map(textOf)).toEqual(["E2E Hot Desk at E2E Harbour Centre is below tariff"]);
    const needed = textOf(live);
    await type(price(1), "3000");
    expect(textOf(live)).toBe(needed);
    await type(price(1), "4000");
    await waitFor(() => expect(textOf(live)).toContain(NO_APPROVAL));
    expect(textOf(live)).not.toContain("Needs approval");
  });

  it("S-ED-NEEDS-APPROVAL, a super admin (10 AC-8): \"from you or {the other one}\"", async () => {
    renderNew({ me: SUPER_A });
    await priced();
    await type(price(1), "3500");
    await liveNode(`Needs approval from you or ${SUPER_B.full_name} before it can be sent:`);
  });

  it('S-ED-NEEDS-APPROVAL, n-line form with every reason in words: "2 lines below tariff", "a higher deposit", "a shorter notice period"', async () => {
    renderNew({ lead: edLead({ service_codes: ["E2E-HD", "E2E-PC"] }) });
    await priced();
    await type(price(1), "3500");
    await type(price(2), "12000");
    expect(labelText(deposit())).toContain("Tariff deposit: ₹66,000 (2 months' rent)");
    await type(deposit(), "70000");
    await type(notice(), "1");
    const live = await liveNode(NEEDS);
    expect(within(live).getAllByRole("listitem").map(textOf)).toEqual(["2 lines below tariff", "a higher deposit", "a shorter notice period"]);
  });

  it('"a lower deposit" is its own reason', async () => {
    renderNew();
    await priced();
    await type(deposit(), "36000");
    const live = await liveNode(NEEDS);
    expect(within(live).getAllByRole("listitem").map(textOf)).toEqual(["a lower deposit"]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("money input (AC-U11)", () => {
  it.each([["3500", 350000], ["3,500", 350000], ["₹3,500", 350000], ["₹3,500.50", 350050]])(
    'price "%s" saves price_paise %d', async (value, paise) => {
      const { fake } = renderNew({ rpc: () => new Promise<FakeAnswer>(() => {}) });
      await priced();
      await type(price(1), value);
      await save();
      await waitFor(() => expect(rpcCalls(fake, "create_proposal").length).toBe(1));
      expect(bodyOf(rpcCalls(fake, "create_proposal")[0]).p.lines[0].price_paise).toBe(paise);
    });

  it('"₹3,500.50" shows its paise ("₹499.50 below …", "₹21,003 a month"); whole rupees never show paise', async () => {
    renderNew();
    await priced();
    await type(price(1), "₹3,500.50");
    expect(textOf(line(1))).toContain("₹499.50 below tariff per seat (12.5%). Needs approval.");
    expect(textOf(line(1))).toContain("₹21,003 a month");
    await type(price(1), "3500");
    expect(textOf(line(1))).toContain("₹500 below tariff per seat (12.5%). Needs approval.");
    expect(textOf(document.body)).not.toMatch(/₹[\d,]+\.00\b/);
  });

  it.each([["₹30,000", 3000000], ["0", 0]])('deposit "%s" saves deposit_paise %d (₹0 allowed)', async (value, paise) => {
    const { fake } = renderNew({ rpc: () => new Promise<FakeAnswer>(() => {}) });
    await priced();
    await type(deposit(), value);
    await save();
    await waitFor(() => expect(rpcCalls(fake, "create_proposal").length).toBe(1));
    expect(bodyOf(rpcCalls(fake, "create_proposal")[0]).p.deposit_paise).toBe(paise);
  });

  // 4d: the description was left loose in 4a until the designer gave the text; S-DEP-BAD (ux §4.3, 2026-12-22) pins it
  it('a deposit of "abc" is a field error (aria-invalid, described) and blocks saving: S-DEP-BAD "Enter a deposit of ₹0 or more."', async () => {
    const { fake } = renderNew();
    await priced();
    await type(deposit(), "abc");
    await save();
    expect(deposit().getAttribute("aria-invalid")).toBe("true");
    expect(describedText(deposit())).not.toBe("");
    expect(describedText(deposit())).toContain(DEP_BAD);
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
  });

  it.each([["empty", ""], ["below ₹0", "-500"]])('S-DEP-BAD: a deposit that is %s shows "Enter a deposit of ₹0 or more." and blocks saving', async (_what, value) => {
    const { fake } = renderNew();
    await priced();
    await type(deposit(), value);
    await save();
    expect(deposit().getAttribute("aria-invalid")).toBe("true");
    expect(describedText(deposit())).toContain(DEP_BAD);
    expect(textOf(region("Deposit, notice and term"))).toContain(DEP_BAD);
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("notice and term field errors (ux §4.3, designer 2026-12-22: S-NOTICE-BAD, S-TERM-BAD)", () => {
  it.each([["empty", ""], ["not a number", "abc"], ["below 0", "-1"], ["above 24", "25"], ["not a whole or half month", "1.3"]])(
    'S-NOTICE-BAD: a notice period that is %s ("%s") shows the error and blocks saving', async (_what, value) => {
      const { fake } = renderNew();
      await priced();
      await type(notice(), value);
      await save();
      expect(notice().getAttribute("aria-invalid")).toBe("true");
      expect(describedText(notice())).toContain(NOTICE_BAD);
      expect(textOf(region("Deposit, notice and term"))).toContain(NOTICE_BAD);
      await settle();
      expect(rpcCalls(fake)).toEqual([]);
    });

  it.each(["abc", "0", "6.5"])('S-TERM-BAD: a minimum term of "%s" shows "Enter a minimum term of 1 to 120 whole months." (not the tariff-minimum error) and blocks saving', async (value) => {
    const { fake } = renderNew();
    await priced();
    await type(term(), value);
    await save();
    expect(term().getAttribute("aria-invalid")).toBe("true");
    expect(describedText(term())).toContain(TERM_BAD);
    const dn = textOf(region("Deposit, notice and term"));
    expect(dn).toContain(TERM_BAD);
    expect(dn).not.toContain("The minimum term for E2E Hot Desk is 6 months.");
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
  });

  it("an empty minimum term is allowed: no term error, and the save sends term_months null", async () => {
    const { fake } = renderNew({ rpc: () => new Promise<FakeAnswer>(() => {}) });
    await priced();
    await type(term(), "");
    await save();
    // The field checks first, so a refusal names the error it found; then the save itself
    const dn = textOf(region("Deposit, notice and term"));
    expect(dn).not.toContain(TERM_BAD);
    expect(dn).not.toContain("The minimum term for E2E Hot Desk is 6 months.");
    expect(term().getAttribute("aria-invalid")).not.toBe("true");
    await waitFor(() => expect(rpcCalls(fake, "create_proposal").length).toBe(1));
    expect(bodyOf(rpcCalls(fake, "create_proposal")[0]).p.term_months).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe("saving with errors, keyboard and field errors (AC-U3, AC-U4, AC-U5, AC-U8)", () => {
  it('"Fix the 2 highlighted fields to save." with the buttons still enabled; focus goes to the first field in error', async () => {
    const { fake } = renderNew();
    await priced();
    await type(quantity(1), "0");
    await type(price(1), "abc");
    await save();
    expect(textOf(document.body)).toContain("Fix the 2 highlighted fields to save.");
    expect((screen.getByRole("button", { name: "Save draft" }) as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(quantity(1));
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
  });

  it("a field error sets aria-invalid and aria-describedby pointing at the error text", async () => {
    renderNew();
    await priced();
    await type(price(1), "abc");
    await save();
    expect(price(1).getAttribute("aria-invalid")).toBe("true");
    expect(describedText(price(1))).toContain("Enter a price above ₹0.");
    expect(quantity(1).getAttribute("aria-invalid")).not.toBe("true");
  });

  it("Enter in a single-line field doesn't save (no rpc, no implicit form submit); Enter in the note isn't blocked", async () => {
    const { fake } = renderNew();
    await priced();
    const q = quantity(1);
    await act(async () => {
      fireEvent.keyDown(q, { key: "Enter", code: "Enter" });
      fireEvent.keyPress(q, { key: "Enter", code: "Enter", charCode: 13 });
      fireEvent.keyUp(q, { key: "Enter", code: "Enter" });
      if (q.form) fireEvent.submit(q.form);
    });
    expect(fireEvent.keyDown(note(), { key: "Enter", code: "Enter" })).toBe(true);
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
    expect(where()).toBe(`/leads/${ED_LEAD}/proposals/new`);
  });
});

// ---------------------------------------------------------------------------------------------
describe("saving a new proposal (ux §4.6, §4.7)", () => {
  /** create_proposal answers NEW_P and the fake then serves version 1 of PR-00042 */
  const created: Rpc = (fn, _args, tables) => {
    if (fn !== "create_proposal") return ok(fn, _args, tables);
    tables.proposal_version_overview.push(asRows([edDraft({ id: NEW_V, proposal_id: NEW_P, ref: "PR-00042" })])[0]);
    tables.proposal_lines.push(asRows([edLine({ id: uid(6460), version_id: NEW_V })])[0]);
    tables.proposals.push({ id: NEW_P, ref: "PR-00042", lead_id: ED_LEAD });
    return { status: 200, body: NEW_P };
  };

  it("first save: create_proposal with the lead and the lines (at tariff: price_paise null, each tariff_id); toast \"Draft saved as PR-00042\"; the URL becomes the proposal's and focus goes to its h1", async () => {
    const { fake } = renderNew({ rpc: created });
    await priced();
    await save();
    await waitFor(() => expect(rpcCalls(fake, "create_proposal").length).toBe(1));
    const body = bodyOf(rpcCalls(fake, "create_proposal")[0]);
    expect(body.p_lead).toBe(ED_LEAD);
    expect(body.p.lines).toEqual([{ service_code: "E2E-HD", location_id: HARBOUR, quantity: 6, price_paise: null, tariff_id: T_HD_H }]);
    expect(body.p.term_months).toBe(11);
    expect(body.p.availability_note).toBe("");
    expect(await screen.findByText("Draft saved as PR-00042")).toBeTruthy();
    await waitFor(() => expect(where()).toBe(`/proposals/${NEW_P}`));
    const h1 = await screen.findByRole("heading", { level: 1, name: "Proposal PR-00042" });
    await waitFor(() => expect(document.activeElement).toBe(h1));
  });

  it("S-ED-SAVING: the pressed button is busy and the fields are read-only while saving", async () => {
    renderNew({ rpc: () => new Promise<FakeAnswer>(() => {}) });
    await priced();
    await save();
    await waitFor(() => expect((screen.getByRole("button", { name: "Save draft" }) as HTMLButtonElement).disabled).toBe(true));
    for (const el of [quantity(1), price(1), deposit(), notice(), term(), note()]) {
      expect(el.readOnly || el.disabled).toBe(true);
    }
    expect(location(1).disabled).toBe(true);
  });

  it('"Cancel" on a new proposal returns to the lead', async () => {
    renderNew();
    await priced();
    await press("Cancel");
    await waitFor(() => expect(where()).toBe(`/leads/${ED_LEAD}`));
  });

  it("S-ED-LEAD-CLOSED on save (lead_closed): the database text shows and nothing navigates", async () => {
    const msg = "This lead was closed, so the proposal can't be sent. Reopen the lead first.";
    renderNew({ rpc: () => refuse(msg, "lead_closed") });
    await priced();
    await save();
    expect(await screen.findByText(msg)).toBeTruthy();
    expect(where()).toBe(`/leads/${ED_LEAD}/proposals/new`);
  });

  it('S-ED-SAVE-ERROR (no code): "Couldn\'t save the draft. Check your connection and try again." as an ordinary note (no role="alert"); entries stay as typed', async () => {
    renderNew({ rpc: () => ({ status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E unexpected failure" } }) });
    await priced();
    await type(price(1), "3,700");
    await save();
    const t = await screen.findByText("Couldn't save the draft. Check your connection and try again.");
    expect(t.closest('[role="alert"]')).toBeNull();
    expect(price(1).value).toBe("3,700");
  });
});

// ---------------------------------------------------------------------------------------------
describe("new-proposal route states (ux §4.7; AC-U9)", () => {
  it("S-ED-NOPERM-LANDLORD: \"Proposal\", \"Proposals are for the Pulsebay team\", \"Go to Home\"; no spinner and no lead or proposal read", async () => {
    const { fake, container } = renderNewPage({ me: LANDLORD });
    expect(await screen.findByRole("heading", { level: 1, name: "Proposal" })).toBeTruthy();
    expect(screen.getByText("Proposals are for the Pulsebay team")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/");
    await settle();
    expect(container.querySelectorAll(".animate-spin").length).toBe(0);
    expect(fake.requests.filter((r) => r.path.startsWith("/rest/v1/proposal") || r.path === "/rest/v1/lead_overview")).toEqual([]);
  });

  it('S-ED-LEAD-CLOSED: "This lead is closed", "Reopen the lead to make or change a proposal." and "Back to the lead"', async () => {
    renderNewPage({ lead: edLead({ stage: "won", is_open: false, closed_at: "2026-12-19T05:00:00+00:00" }) });
    expect(await screen.findByText("This lead is closed")).toBeTruthy();
    expect(textOf(document.body)).toContain("Reopen the lead to make or change a proposal.");
    expect(screen.getByRole("link", { name: "Back to the lead" }).getAttribute("href")).toBe(`/leads/${ED_LEAD}`);
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
  });

  it('S-ED-NO-LOCATIONS: "No prices to quote from" with "Ask a super admin to add long-term prices under Settings → Tariffs."', async () => {
    renderNewPage({ prices: [] });
    expect(await screen.findByText("No prices to quote from")).toBeTruthy();
    expect(textOf(document.body)).toContain("Ask a super admin to add long-term prices under Settings → Tariffs.");
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe("a saved draft (ux §4.6, §4.7)", () => {
  it("loads the saved lines and values; no new-proposal note and no \"Cancel\"; the sub has the badge and \"Version 1\"", async () => {
    renderSaved();
    expect(await screen.findByRole("heading", { level: 1, name: "Proposal PR-00041" })).toBeTruthy();
    await priced();
    expect([picked(location(1)), picked(service(1)), quantity(1).value]).toEqual(["E2E Harbour Centre", "E2E Hot Desk", "6"]);
    expect(note().value).toBe("E2E note: two desks by the window.");
    expect(term().value).toBe("11");
    const body = textOf(document.body);
    expect(body).toContain("For E2E Proposals Contact · E2E Proposals Test Co · LD-06401");
    expect(body).toContain("Version 1");
    expect(body).toContain("Draft");
    expect(body).not.toContain("Lines are filled in from the lead's requirement.");
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it('S-ED-SAVED: save_proposal_draft with the version, the lines and p_seen_at exactly as loaded; toast "Draft saved"', async () => {
    const { fake } = renderSaved();
    await priced();
    await save();
    await waitFor(() => expect(rpcCalls(fake, "save_proposal_draft").length).toBe(1));
    const body = bodyOf(rpcCalls(fake, "save_proposal_draft")[0]);
    expect(body.p_version).toBe(V1);
    expect(body.p_seen_at).toBe(SEEN_AT);
    expect(body.p.lines).toEqual([{ service_code: "E2E-HD", location_id: HARBOUR, quantity: 6, price_paise: null, tariff_id: T_HD_H }]);
    expect(body.p.term_months).toBe(11);
    expect(body.p.availability_note).toBe("E2E note: two desks by the window.");
    expect(await screen.findByText("Draft saved")).toBeTruthy();
    expect(rpcCalls(fake, "create_proposal")).toEqual([]);
  });

  it("S-ED-DRAFT-CHANGED (draft_changed): the database text in role=\"alert\"; \"See the latest\" rereads, shows the other save, and the next save sends its updated_at back byte for byte", async () => {
    const msg = "E2E Approvals Staff Two saved changes to this draft at 21 Dec 2026, 10:30 am. Your changes weren't saved. See the latest, then make your changes again.";
    const LATER = "2026-12-21T05:00:00.654321+00:00";
    let n = 0;
    const { fake } = renderSaved({
      rpc: (fn, _a, t) => {
        if (fn !== "save_proposal_draft") return ok(fn, _a, t);
        if (n++ > 0) return ok(fn, _a, t);
        t.proposal_version_overview.splice(0, 1, asRows([edDraft({ updated_at: LATER, availability_note: "E2E note: changed by someone else." })])[0]);
        return refuse(msg, "draft_changed");
      },
    });
    await priced();
    await type(note(), "E2E note: my own change.");
    await save();
    const alert = await screen.findByRole("alert");
    expect(textOf(alert)).toContain(msg);
    expect(bodyOf(rpcCalls(fake, "save_proposal_draft")[0]).p_seen_at).toBe(SEEN_AT);
    const reads = fake.to("proposal_version_overview").length;
    await press("See the latest");
    await waitFor(() => expect(note().value).toBe("E2E note: changed by someone else."));
    expect(fake.to("proposal_version_overview").length).toBeGreaterThan(reads);
    await save();
    await waitFor(() => expect(rpcCalls(fake, "save_proposal_draft").length).toBe(2));
    expect(bodyOf(rpcCalls(fake, "save_proposal_draft")[1]).p_seen_at).toBe(LATER);
  });

  it.each([
    ["asked for approval", "E2E Approvals Staff Two already asked for approval of this version at 21 Dec 2026, 10:30 am, so it can't be changed. Your changes weren't saved."],
    ["marked as sent", "E2E Approvals Staff Two already marked this version as sent at 21 Dec 2026, 10:30 am, so it can't be changed. Your changes weren't saved."],
  ])('S-ED-NOT-DRAFT (version_not_draft, %s): the database text in role="alert" and "See the latest", which rereads', async (_form, msg) => {
    const { fake } = renderSaved({ rpc: (fn, a, t) => (fn === "save_proposal_draft" ? refuse(msg, "version_not_draft") : ok(fn, a, t)) });
    await priced();
    await save();
    const alert = await screen.findByRole("alert");
    expect(textOf(alert)).toContain(msg);
    const reads = fake.to("proposal_version_overview").length;
    await press("See the latest");
    await waitFor(() => expect(fake.to("proposal_version_overview").length).toBeGreaterThan(reads));
  });

  it('S-ED-DISCARDED (proposal_discarded): the database text and "Your changes weren\'t saved." in role="alert", with "See the latest"', async () => {
    const msg = "This version was discarded, so it can't be changed.";
    const { fake } = renderSaved({ rpc: (fn, a, t) => (fn === "save_proposal_draft" ? refuse(msg, "proposal_discarded") : ok(fn, a, t)) });
    await priced();
    await save();
    const alert = await screen.findByRole("alert");
    expect(textOf(alert)).toContain(msg);
    expect(textOf(alert)).toContain("Your changes weren't saved.");
    const reads = fake.to("proposal_version_overview").length;
    await press("See the latest");
    await waitFor(() => expect(fake.to("proposal_version_overview").length).toBeGreaterThan(reads));
  });

  it('S-ED-NOT-CURRENT (version_not_current): the database text in role="alert" and "Open version 2" (from a reread, not the message), which opens it', async () => {
    const msg = "Version 2 is newer, so this version can't be changed.";
    renderSaved({
      rpc: (fn, a, t) => {
        if (fn !== "save_proposal_draft") return ok(fn, a, t);
        t.proposal_version_overview.splice(0, t.proposal_version_overview.length, ...asRows([
          edDraft({ current_version_no: 2, is_current: false }),
          edDraft({ id: V2, version_no: 2, current_version_no: 2, created_at: "2026-12-21T06:00:00+00:00" }),
        ]));
        t.proposal_lines.push(asRows([edLine({ id: uid(6461), version_id: V2 })])[0]);
        return refuse(msg, "version_not_current");
      },
    }, `/proposals/${P}/versions/1`);
    await priced();
    await save();
    const alert = await screen.findByRole("alert");
    expect(textOf(alert)).toContain(msg);
    const open = await screen.findByText((_, el) => !!el && /^(BUTTON|A)$/.test(el.tagName) && textOf(el) === "Open version 2");
    await act(async () => { fireEvent.click(open); });
    await waitFor(() => expect(where()).toBe(`/proposals/${P}/versions/2`));
  });

  it('S-ED-TARIFF-CHANGED (tariff_changed): a role="alert" note with the database text', async () => {
    const msg = "The tariff for E2E Hot Desk at E2E Harbour Centre changed on 22 Dec 2026. See the latest prices before saving.";
    renderSaved({ rpc: (fn, a, t) => (fn === "save_proposal_draft" ? refuse(msg, "tariff_changed") : ok(fn, a, t)) });
    await priced();
    await save();
    const alert = await screen.findByRole("alert");
    expect(textOf(alert)).toContain(msg);
  });

  it("S-ED-TARIFF-CHANGED, then (designer 2026-12-22): today's tariff is read again by itself, the tariff line shows the new price, the alert stays, and a typed price keeps its typed value", async () => {
    const msg = "The tariff for E2E Hot Desk at E2E Harbour Centre changed on 22 Dec 2026. See the latest prices before saving.";
    const { fake } = renderSaved({
      rpc: (fn, a, t) => {
        if (fn !== "save_proposal_draft") return ok(fn, a, t);
        // The Hot Desk tariff at Harbour moved to ₹4,200 from 22 Dec 2026 since the draft was priced
        t.proposal_price_list.splice(0, 1, { ...t.proposal_price_list[0], price_paise: 420000, effective_from: "2026-12-22" });
        return refuse(msg, "tariff_changed");
      },
    });
    await priced();
    await type(price(1), "3,700");
    const before = fake.to("proposal_price_list").length;
    await save();
    const alert = await screen.findByRole("alert");
    expect(textOf(alert)).toContain(msg);
    // No "See the latest" press: the screen re-reads the tariff after the refusal
    await waitFor(() => expect(fake.to("proposal_price_list").length).toBeGreaterThan(before));
    await waitFor(() => expect(textOf(line(1))).toContain("Tariff: ₹4,200 per seat a month, from 22 Dec 2026"));
    expect(textOf(screen.getByRole("alert"))).toContain(msg);
    expect(price(1).value).toBe("3,700");
    expect(rpcCalls(fake, "save_proposal_draft").length).toBe(1);
  });

  it("S-ED-TARIFF-CHANGED, then (designer 2026-12-22; orchestrator note for 8c): after the re-read a line that was at tariff follows today's price and a line with a typed price keeps it; the next save says so", async () => {
    const msg = "The tariff for E2E Hot Desk at E2E Harbour Centre changed on 22 Dec 2026. See the latest prices before saving.";
    const T_HD_H_NEW = uid(6416);
    const T_PC_H_NEW = uid(6417);
    let refused = false;
    const { fake } = renderSaved({
      // Line 1: 6 Hot Desk seats at tariff (₹4,000). Line 2: 1 Private Cabin at a typed ₹12,000 (tariff ₹12,600). Term 12 (the cabin's minimum)
      versions: [edDraft({ term_months: 12 })],
      lines: [edLine(), edLine({ id: uid(6454), position: 2, service_code: "E2E-PC", tariff_id: T_PC_H, service_name: "E2E Private Cabin",
        per: "cabin", quantity: 1, tariff_paise: 1260000, price_paise: 1200000, notice_months: 1, min_commitment_months: 12 })],
      rpc: (fn, a, t) => {
        if (fn !== "save_proposal_draft" || refused) return ok(fn, a, t);
        refused = true;
        // Both Harbour tariffs moved on 22 Dec 2026 since the draft was priced: Hot Desk ₹4,200, Private Cabin ₹13,000
        const pl = t.proposal_price_list;
        pl.splice(0, 2, { ...pl[0], tariff_id: T_HD_H_NEW, price_paise: 420000, effective_from: "2026-12-22" },
          { ...pl[1], tariff_id: T_PC_H_NEW, price_paise: 1300000, effective_from: "2026-12-22" });
        return refuse(msg, "tariff_changed");
      },
    });
    await priced();
    expect(textOf(line(1))).toContain("At tariff");
    expect(textOf(line(2))).toContain("₹600 below tariff per cabin (4.8%). Needs approval.");
    await save();
    expect(textOf(await screen.findByRole("alert"))).toContain(msg);
    await waitFor(() => expect(textOf(line(2))).toContain("Tariff: ₹13,000 per cabin a month, from 22 Dec 2026"));
    expect(textOf(line(1))).toContain("Tariff: ₹4,200 per seat a month, from 22 Dec 2026");
    // Line 1 was at tariff, so it follows today's price; line 2's typed ₹12,000 stays and is now ₹1,000 below
    expect(textOf(line(1))).toContain("At tariff");
    expect(textOf(line(1))).not.toContain("below tariff");
    expect(textOf(line(2))).toContain("₹1,000 below tariff per cabin (7.7%). Needs approval.");
    expect(textOf(document.body)).toMatch(/Monthly total: ₹37,200\b/);
    await save();
    await waitFor(() => expect(rpcCalls(fake, "save_proposal_draft").length).toBe(2));
    const body = bodyOf(rpcCalls(fake, "save_proposal_draft")[1]);
    expect(body.p.lines).toEqual([
      { service_code: "E2E-HD", location_id: HARBOUR, quantity: 6, price_paise: null, tariff_id: T_HD_H_NEW },
      { service_code: "E2E-PC", location_id: HARBOUR, quantity: 1, price_paise: 1200000, tariff_id: T_PC_H_NEW },
    ]);
    expect(body.p_seen_at).toBe(SEEN_AT);
  });

  it.each([
    ["below_min_quantity", "The minimum for E2E Hot Desk at E2E Harbour Centre is 8 seats."],
    ["below_min_term", "The minimum term for E2E Hot Desk at E2E Harbour Centre is 12 months."],
    ["line_not_offered", "E2E Hot Desk at E2E Harbour Centre isn't offered any more. Remove this line."],
  ])('S-ED-LINE-REFUSED (%s; designer 2026-12-22): the database text only, in the single role="alert" note at the top of "What you\'re offering", not on a line; no "See the latest"; entries stay as typed', async (code, msg) => {
    const { fake } = renderSaved({ rpc: (fn, a, t) => (fn === "save_proposal_draft" ? refuse(msg, code) : ok(fn, a, t)) });
    await priced();
    await type(quantity(1), "7");
    await save();
    const alert = await screen.findByRole("alert");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(textOf(alert)).toBe(msg);
    expect(region("What you're offering").contains(alert)).toBe(true);
    expect(line(1).contains(alert)).toBe(false);
    expect(textOf(line(1))).not.toContain(msg);
    expect(within(alert).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "See the latest" })).toBeNull();
    expect(quantity(1).value).toBe("7");
    expect(rpcCalls(fake, "save_proposal_draft").length).toBe(1);
  });

  it("S-ED-LEAVE: in-app navigation with unsaved changes asks \"Leave without saving?\"; \"Stay\" keeps the entries, \"Leave\" goes", async () => {
    renderSaved();
    await priced();
    await type(quantity(1), "7");
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: /E2E Proposals Contact$/ })); });
    const sheet = await screen.findByRole("dialog", { name: "Leave without saving?" });
    expect(textOf(sheet)).toContain("Your changes to this draft will be lost.");
    await act(async () => { fireEvent.click(within(sheet).getByRole("button", { name: "Stay" })); });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(quantity(1).value).toBe("7");
    expect(where()).toBe(`/proposals/${P}`);
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: /E2E Proposals Contact$/ })); });
    const again = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await act(async () => { fireEvent.click(within(again).getByRole("button", { name: "Leave" })); });
    await waitFor(() => expect(where()).toBe(`/leads/${ED_LEAD}`));
  });

  it("without unsaved changes the back link goes straight to the lead", async () => {
    renderSaved();
    await priced();
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: /E2E Proposals Contact$/ })); });
    await waitFor(() => expect(where()).toBe(`/leads/${ED_LEAD}`));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it('S-ED-LOADING: "Loading proposal…" while the version\'s lines load', async () => {
    renderSaved({ hang: (url) => url.pathname.endsWith("/proposal_lines") });
    expect(await screen.findByText("Loading proposal…")).toBeTruthy();
  });

  it('S-ED-ERROR: "Couldn\'t load the proposal." when the lines read fails; "Try again" reads again and shows the editor', async () => {
    let failed = 0;
    const { fake } = renderSaved({ fail: (req) => (req.path.endsWith("/proposal_lines") && failed++ === 0
      ? { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E read failed" } } : undefined) });
    expect(await screen.findByText("Couldn't load the proposal.")).toBeTruthy();
    const before = fake.to("proposal_lines").length;
    await press("Try again");
    await priced();
    expect(fake.to("proposal_lines").length).toBeGreaterThan(before);
  });

  it('S-ED-TARIFF-LOADING: "Loading today\'s tariff…" with every field read-only and no save', async () => {
    const { fake } = renderSaved({ hang: (url) => url.pathname.endsWith("/proposal_price_list") });
    expect(await screen.findByText("Loading today's tariff…")).toBeTruthy();
    for (const el of Array.from(document.querySelectorAll<HTMLInputElement>("input, select, textarea"))) {
      expect(el.readOnly || el.disabled).toBe(true);
    }
    const saveBtn = screen.queryByRole("button", { name: "Save draft" });
    if (saveBtn) await act(async () => { fireEvent.click(saveBtn); });
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
  });

  it('S-ED-TARIFF-ERROR: "Couldn\'t load today\'s tariff, so prices can\'t be filled in." with "Try again"; saving is off until it loads', async () => {
    let failed = 0;
    const { fake } = renderSaved({ fail: (req) => (req.path.endsWith("/proposal_price_list") && failed++ === 0
      ? { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E prices failed" } } : undefined) });
    expect(await screen.findByText("Couldn't load today's tariff, so prices can't be filled in.")).toBeTruthy();
    const saveBtn = screen.queryByRole("button", { name: "Save draft" });
    if (saveBtn) await act(async () => { fireEvent.click(saveBtn); });
    await settle();
    expect(rpcCalls(fake)).toEqual([]);
    const before = fake.to("proposal_price_list").length;
    await press("Try again");
    await priced();
    expect(fake.to("proposal_price_list").length).toBeGreaterThan(before);
  });
});

// ---------------------------------------------------------------------------------------------
describe("a draft carrying version 1's approval (ux §4.5, §4.7; D-B)", () => {
  const CARRIED = `Approved: version 1's approval by E2E Approvals Super B still applies, because the prices, deposit, notice and term are the same. Changing any of them means asking ${BOTH_SUPERS} again.`;
  function carried(rpc?: Rpc, me?: Person) {
    const { v1, v2, lines: ls } = carriedPair();
    return renderSaved({ versions: [v1, v2], lines: ls, requests: [approvedV1Request()], rpc, me });
  }

  it("a super admin (10 AC-8): \"asking for approval again\"", async () => {
    carried(undefined, SUPER_A);
    await priced();
    expect(textOf(await liveNode("Approved: version 1's approval"))).toContain("Changing any of them means asking for approval again.");
  });

  it('S-ED-APPROVAL-CARRIED: the summary line exactly, no reasons list; "Save draft" and no "Save and ask for approval"; the sub says "Approved"', async () => {
    carried();
    await priced();
    const live = await liveNode("Approved: version 1's approval");
    expect(textOf(live)).toBe(CARRIED);
    expect(within(live).queryAllByRole("listitem")).toEqual([]);
    expect(screen.getByRole("button", { name: "Save draft" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save and ask for approval" })).toBeNull();
    expect(textOf(document.body)).toContain("Version 2");
    expect(textOf(document.body)).toContain("Approved");
  });

  it('the carried draft\'s sub shows the existing badge, "Approved · Ready to send", then "Version 2" (ux §4.1, designer 2026-12-22), never a bare "Approved"', async () => {
    carried();
    await priced();
    // One element holds exactly the badge and "Version 2"; separators and spacing are the badge's own (as status.test.tsx checks VersionBadge)
    const strip = (el: Element) => textOf(el).replace(/[\s·–-]/g, "");
    const subs = Array.from(document.body.querySelectorAll("*")).filter((el) => strip(el).endsWith("Version2") && strip(el).length <= "ApprovedReadytosendVersion2".length);
    expect(subs.map(strip)).toContain("ApprovedReadytosendVersion2");
    expect(subs.map(strip)).not.toContain("ApprovedVersion2");
  });

  it("the carried line stays as it is while there are unsaved edits (the server decides on save)", async () => {
    carried();
    await priced();
    const live = await liveNode("Approved: version 1's approval");
    await type(price(1), "3000");
    await type(deposit(), "10000");
    expect(textOf(live)).toBe(CARRIED);
  });

  it("S-ED-CARRY-LOST: a save that drops the carry (rows before and after compared) gives the toast and the summary then needs approval", async () => {
    const { fake } = carried((fn, a, t) => {
      if (fn !== "save_proposal_draft") return ok(fn, a, t);
      const { v1, v2 } = carriedPair();
      t.proposal_version_overview.splice(0, t.proposal_version_overview.length, ...asRows([v1, { ...v2, status: "draft",
        carried_approval_id: null, applicable_approval_id: null, needs_approval: true, updated_at: "2026-12-21T07:00:00.000001+00:00" }]));
      return ok(fn, a, t);
    });
    await priced();
    await type(price(1), "3000");
    await save();
    await waitFor(() => expect(rpcCalls(fake, "save_proposal_draft").length).toBe(1));
    expect(await screen.findByText("Draft saved. Version 1's approval no longer applies, so this version needs approval before it can be sent.")).toBeTruthy();
    await liveNode(NEEDS);
    expect(textOf(document.body)).not.toContain("still applies");
  });

  it('S-ED-CARRY-LOST, at tariff: the plain "Draft saved" toast, and the carried line goes', async () => {
    const { fake } = carried((fn, a, t) => {
      if (fn !== "save_proposal_draft") return ok(fn, a, t);
      const { v1, v2 } = carriedPair();
      t.proposal_version_overview.splice(0, t.proposal_version_overview.length, ...asRows([v1, { ...v2, status: "draft",
        carried_approval_id: null, applicable_approval_id: null, needs_approval: false, approval_type: null,
        updated_at: "2026-12-21T07:00:00.000001+00:00" }]));
      return ok(fn, a, t);
    });
    await priced();
    await type(price(1), "4000");
    await save();
    await waitFor(() => expect(rpcCalls(fake, "save_proposal_draft").length).toBe(1));
    expect(await screen.findByText("Draft saved")).toBeTruthy();
    expect(screen.queryByText(/approval no longer applies/)).toBeNull();
    await waitFor(() => expect(textOf(document.body)).not.toContain("still applies"));
  });
});

// ---------------------------------------------------------------------------------------------
describe('S-ED-LEAVE on "Cancel", the version pills and reload (ux §4.6, §4.7; designer 2026-12-22)', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  /** Version 2 (draft, current) and version 1 (replaced) of PR-00041 */
  function twoVersions() {
    const v1 = edDraft({ status: "replaced", frozen_at: "2026-12-19T05:00:00+00:00", current_version_no: 2, is_current: false });
    const v2 = edDraft({ id: V2, version_no: 2, current_version_no: 2, created_at: "2026-12-20T06:00:00+00:00" });
    return { versions: [v1, v2], lines: [edLine(), edLine({ id: uid(6463), version_id: V2 })] };
  }
  const pill = (name: string) => within(screen.getByRole("group", { name: "Version" })).getByRole("button", { name });
  const leaveSheet = async () => {
    const sheet = await screen.findByRole("dialog", { name: "Leave without saving?" });
    expect(textOf(sheet)).toContain("Your changes to this draft will be lost.");
    expect(within(sheet).getByRole("button", { name: "Stay" })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Leave" })).toBeTruthy();
    return sheet;
  };
  const inSheet = (sheet: HTMLElement, name: "Stay" | "Leave") =>
    act(async () => { fireEvent.click(within(sheet).getByRole("button", { name })); });

  it('"Cancel" on a new proposal with unsaved changes asks first; "Stay" keeps the entries, "Leave" goes to the lead', async () => {
    renderNew();
    await priced();
    await type(quantity(1), "7");
    await press("Cancel");
    const sheet = await leaveSheet();
    expect(where()).toBe(`/leads/${ED_LEAD}/proposals/new`);
    await inSheet(sheet, "Stay");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(quantity(1).value).toBe("7");
    expect(where()).toBe(`/leads/${ED_LEAD}/proposals/new`);
    await press("Cancel");
    await inSheet(await leaveSheet(), "Leave");
    await waitFor(() => expect(where()).toBe(`/leads/${ED_LEAD}`));
  });

  it('"Cancel" with nothing changed leaves at once, with no sheet', async () => {
    renderNew();
    await priced();
    await press("Cancel");
    await waitFor(() => expect(where()).toBe(`/leads/${ED_LEAD}`));
    expect(screen.queryByRole("dialog", { name: "Leave without saving?" })).toBeNull();
  });

  it('a version pill with unsaved changes asks first; "Stay" keeps the entries, "Leave" opens the chosen version', async () => {
    renderSaved(twoVersions());
    await priced();
    await type(quantity(1), "7");
    await act(async () => { fireEvent.click(pill("Version 1 · Replaced")); });
    const sheet = await leaveSheet();
    expect(where()).toBe(`/proposals/${P}`);
    await inSheet(sheet, "Stay");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(quantity(1).value).toBe("7");
    expect(where()).toBe(`/proposals/${P}`);
    await act(async () => { fireEvent.click(pill("Version 1 · Replaced")); });
    await inSheet(await leaveSheet(), "Leave");
    await waitFor(() => expect(where()).toBe(`/proposals/${P}/versions/1`));
  });

  it("a version pill with nothing changed opens the version at once, with no sheet", async () => {
    renderSaved(twoVersions());
    await priced();
    await act(async () => { fireEvent.click(pill("Version 1 · Replaced")); });
    await waitFor(() => expect(where()).toBe(`/proposals/${P}/versions/1`));
    expect(screen.queryByRole("dialog", { name: "Leave without saving?" })).toBeNull();
  });

  /**
   * Reload or tab close uses the browser's own prompt: a `beforeunload` listener on window, added only while there
   * are unsaved changes and removed once there are none. Counted from window.addEventListener/removeEventListener;
   * a dispatched event must be cancelled (preventDefault, or returnValue set to "") only while it is added.
   */
  it("a beforeunload handler is registered only while there are unsaved changes", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const live = () => {
      const added = add.mock.calls.filter((c) => c[0] === "beforeunload").map((c) => c[1]);
      const removed = remove.mock.calls.filter((c) => c[0] === "beforeunload").map((c) => c[1]);
      return added.filter((l) => {
        const n = added.filter((x) => x === l).length - removed.filter((x) => x === l).length;
        return n > 0;
      }).length;
    };
    const unload = () => {
      const ev = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    renderSaved();
    await priced();
    expect(live()).toBe(0);
    expect(unload()).toBe(false);
    await type(quantity(1), "7");
    await waitFor(() => expect(live()).toBeGreaterThan(0));
    expect(unload()).toBe(true);
    // Back to what is saved: nothing unsaved, so the handler goes
    await type(quantity(1), "6");
    await waitFor(() => expect(live()).toBe(0));
    expect(unload()).toBe(false);
  });
});

/**
 * S-ED-LEAVE after the tariff re-read (ux §4.7 S-ED-LEAVE "What counts as an unsaved change", designer 2026-12-22,
 * verifier 4c point a; plan step 5 group). Red until the 5b build: today the re-read that moves an at-tariff line to
 * today's price counts as an unsaved change. The re-read alone is not one (a fresh open would show the same price),
 * so with nothing typed neither the sheet nor the beforeunload prompt appears; anything typed, before or after the
 * refused save, still asks (the re-read never clears it).
 */
describe("S-ED-LEAVE after the tariff re-read (ux §4.7, designer 2026-12-22 point a)", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  const MSG = "The tariff for E2E Hot Desk at E2E Harbour Centre changed on 22 Dec 2026. See the latest prices before saving.";
  /** Version 2 (draft, current, one Hot Desk line at tariff) and version 1 (replaced); the first save is refused with
   *  tariff_changed after the Hot Desk tariff at Harbour moved to ₹4,200 from 22 Dec 2026 */
  function refusedOnce(): Opts {
    const v1 = edDraft({ status: "replaced", frozen_at: "2026-12-19T05:00:00+00:00", current_version_no: 2, is_current: false });
    const v2 = edDraft({ id: V2, version_no: 2, current_version_no: 2, created_at: "2026-12-20T06:00:00+00:00" });
    let refused = false;
    return {
      versions: [v1, v2], lines: [edLine(), edLine({ id: uid(6463), version_id: V2 })],
      rpc: (fn, a, t) => {
        if (fn !== "save_proposal_draft" || refused) return ok(fn, a, t);
        refused = true;
        t.proposal_price_list.splice(0, 1, { ...t.proposal_price_list[0], tariff_id: uid(6418), price_paise: 420000, effective_from: "2026-12-22" });
        return refuse(MSG, "tariff_changed");
      },
    };
  }
  /** Saves once, sees the refusal, and waits until the re-read moved the at-tariff line to ₹4,200 */
  async function saveAndReread() {
    await save();
    expect(textOf(await screen.findByRole("alert"))).toContain(MSG);
    await waitFor(() => expect(textOf(line(1))).toContain("Tariff: ₹4,200 per seat a month, from 22 Dec 2026"));
    await settle();
  }
  const pill = (name: string) => within(screen.getByRole("group", { name: "Version" })).getByRole("button", { name });
  const back = () => act(async () => { fireEvent.click(screen.getByRole("link", { name: /E2E Proposals Contact$/ })); });
  function watchUnload() {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const live = () => {
      const added = add.mock.calls.filter((c) => c[0] === "beforeunload").map((c) => c[1]);
      const removed = remove.mock.calls.filter((c) => c[0] === "beforeunload").map((c) => c[1]);
      return added.filter((l) => added.filter((x) => x === l).length - removed.filter((x) => x === l).length > 0).length;
    };
    const unload = () => {
      const ev = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    return { live, unload };
  }

  it("nothing typed: after the re-read the at-tariff line shows today's price, no beforeunload handler is registered, and a version pill opens the version with no sheet", async () => {
    const { live, unload } = watchUnload();
    renderSaved(refusedOnce());
    await priced();
    await saveAndReread();
    expect(textOf(line(1))).toContain("At tariff");
    expect(textOf(document.body)).toMatch(/Monthly total: ₹25,200\b/);
    expect(live()).toBe(0);
    expect(unload()).toBe(false);
    await act(async () => { fireEvent.click(pill("Version 1 · Replaced")); });
    await waitFor(() => expect(where()).toBe(`/proposals/${P}/versions/1`));
    expect(screen.queryByRole("dialog", { name: "Leave without saving?" })).toBeNull();
  });

  it("nothing typed: after the re-read the back link goes straight to the lead, with no sheet", async () => {
    renderSaved(refusedOnce());
    await priced();
    await saveAndReread();
    await back();
    await waitFor(() => expect(where()).toBe(`/leads/${ED_LEAD}`));
    expect(screen.queryByRole("dialog", { name: "Leave without saving?" })).toBeNull();
  });

  it("a change typed before the refused save still asks after the re-read (the re-read never clears it)", async () => {
    const { live, unload } = watchUnload();
    renderSaved(refusedOnce());
    await priced();
    await type(quantity(1), "7");
    await saveAndReread();
    expect(quantity(1).value).toBe("7");
    expect(live()).toBeGreaterThan(0);
    expect(unload()).toBe(true);
    await back();
    const sheet = await screen.findByRole("dialog", { name: "Leave without saving?" });
    expect(textOf(sheet)).toContain("Your changes to this draft will be lost.");
    expect(where()).toBe(`/proposals/${P}`);
  });

  it("a change typed after the re-read asks", async () => {
    const { live, unload } = watchUnload();
    renderSaved(refusedOnce());
    await priced();
    await saveAndReread();
    await type(quantity(1), "7");
    await waitFor(() => expect(live()).toBeGreaterThan(0));
    expect(unload()).toBe(true);
    await act(async () => { fireEvent.click(pill("Version 1 · Replaced")); });
    const sheet = await screen.findByRole("dialog", { name: "Leave without saving?" });
    expect(textOf(sheet)).toContain("Your changes to this draft will be lost.");
    expect(where()).toBe(`/proposals/${P}`);
  });
});

/**
 * "Save and ask for approval" (ux §4.6; plan 05 step 6a, against 6b). Red until 6b: the button doesn't exist.
 * Shown only in S-ED-NEEDS-APPROVAL (never at tariff, never in S-ED-APPROVAL-CARRIED); it saves, and only once the
 * save succeeds opens §5 "Ask for approval". The save's answer moves the version's updated_at, as the database does,
 * so the sheet must survive the editor starting again from the saved row.
 */
describe('"Save and ask for approval" (ux §4.6, step 6)', () => {
  const SAVE_AND_ASK = "Save and ask for approval";
  const actionsGroup = () => screen.getByRole("group", { name: "Draft actions" });
  const below = () => edDraft({ approval_type: "price_exception", needs_approval: true, send_blocker: "approval_needed",
    monthly_paise: 2100000, approval_terms: { lines: [{ service: "E2E Hot Desk", location: "E2E Harbour Centre", per: "seat",
      period: "month", quantity: 6, tariff_paise: 400000, requested_paise: 350000 }] } });
  const belowLine1 = () => edLine({ price_paise: 350000 });
  const bump: Rpc = (fn, a, t) => {
    if (fn === "save_proposal_draft") t.proposal_version_overview[0].updated_at = "2026-12-21T05:00:00.000001+00:00";
    return ok(fn, a, t);
  };

  it("shown only in S-ED-NEEDS-APPROVAL: absent at tariff, primary in \"Draft actions\" once a price is below tariff, gone again at tariff; absent on a carried draft", async () => {
    renderNew();
    await priced();
    expect(within(actionsGroup()).queryByRole("button", { name: SAVE_AND_ASK })).toBeNull();
    await type(price(1), "3,500");
    expect(await within(actionsGroup()).findByRole("button", { name: SAVE_AND_ASK })).toBeTruthy();
    await type(price(1), "4,000");
    await waitFor(() => expect(within(actionsGroup()).queryByRole("button", { name: SAVE_AND_ASK })).toBeNull());
    cleanup();
    const { v1, v2, lines: carried } = carriedPair();
    renderSaved({ versions: [v1, v2], lines: carried, requests: [approvedV1Request()] });
    await priced();
    expect(within(actionsGroup()).getByRole("button", { name: "Save draft" })).toBeTruthy();
    expect(within(actionsGroup()).queryByRole("button", { name: SAVE_AND_ASK })).toBeNull();
  });

  it('saves first (save_proposal_draft once, no sheet yet), then opens "Ask for approval"; nothing is asked until the user sends', async () => {
    const dialogAtSave: (HTMLElement | null)[] = [];
    const { fake } = renderSaved({
      versions: [below()], lines: [belowLine1()],
      rpc: (fn, a, t) => { if (fn === "save_proposal_draft") dialogAtSave.push(screen.queryByRole("dialog", { name: "Ask for approval" })); return bump(fn, a, t); },
    });
    await priced();
    await press(SAVE_AND_ASK);
    const sheet = await screen.findByRole("dialog", { name: "Ask for approval" });
    expect(rpcCalls(fake, "save_proposal_draft").length).toBe(1);
    expect(dialogAtSave).toEqual([null]);
    expect(textOf(sheet)).toContain(`${BOTH_SUPERS} will decide.`);
    expect(rpcCalls(fake, "request_proposal_approval").length).toBe(0);
  });

  it("a refused save opens no sheet; the next successful one does", async () => {
    let first = true;
    const { fake } = renderSaved({
      versions: [below()], lines: [belowLine1()],
      rpc: (fn, a, t) => {
        if (fn === "save_proposal_draft" && first) { first = false; return { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E unexpected failure" } }; }
        return bump(fn, a, t);
      },
    });
    await priced();
    await press(SAVE_AND_ASK);
    expect(await screen.findByText("Couldn't save the draft. Check your connection and try again.")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Ask for approval" })).toBeNull();
    await press(SAVE_AND_ASK);
    expect(await screen.findByRole("dialog", { name: "Ask for approval" })).toBeTruthy();
    expect(rpcCalls(fake, "save_proposal_draft").length).toBe(2);
  });
});
