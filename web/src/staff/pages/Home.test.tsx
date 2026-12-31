// Home (web/src/staff/pages/Home.tsx): spec 04 AC-18, AC-24, AC-U6, UX §5 H1–H3, and the Test strategy's
// characterization item 4 (with hosted/speed.spec.ts's Home constraint); plan step 5a. Tester-owned.
//
// The first describe block is characterization: green on today's Home (before step 5b) and it must stay
// green after it. The "Your leads" tiles keep their four labels, counts and order; exactly one <p> holds
// each of "Overdue follow-ups", "Due today" and "Close or extend", each with a numeric previous sibling
// (the speed spec's readiness check); the "Coming in the next releases" cards are unchanged; a landlord
// sees neither the leads card nor anything that reads approvals.
//
// The other blocks are red until 5b: there is no "Approvals" card (H1) and no "My requests" card (H2)
// today (expected the h2 list [..., "Approvals", "My requests", ...]; "expected one h2 \"Approvals\", found 0").
//
// The signed-in user comes through AuthCtx (D4; web/src/fixtures/signed-in.tsx); every table comes from
// the fake PostgREST (web/src/fixtures/postgrest.ts). Every person and row is made up; waits are on state.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://home-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://home-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { HomePage } from "./Home";
import type { Lead, Person } from "../leads/data";
import { fakePostgrest, type FakeAnswer, type FakeRequest, type FakeRow } from "../../fixtures/postgrest";
import { LANDLORD, STAFF, STAFF_TWO, SUPER_A, SUPER_B, approvalRow, decidedRow, leadRow, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";
import { fmtDate } from "../../shared/format";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const LEADS_LABELS = ["Overdue follow-ups", "Due today", "Close or extend", "My open leads"];
const COMING = ["Onboarding & KYC", "Agreements & deposits", "Subscriptions & dues"];

/** Made-up leads: for `owner`, 2 overdue, 1 due today, 1 flagged (of 5 open), plus a closed one and another owner's */
function leadsFor(owner: Person): Lead[] {
  const mine = (n: number, over: Partial<Lead>) => leadRow({
    id: uid(6100 + n), ref: `LD-061${String(n).padStart(2, "0")}`, owner_id: owner.user_id, owner_name: owner.full_name,
    close_or_extend: false, followup_state: "later", ...over,
  });
  return [
    mine(1, { followup_state: "overdue" }),
    mine(2, { followup_state: "overdue" }),
    mine(3, { followup_state: "today" }),
    mine(4, { close_or_extend: true }),
    mine(5, {}),
    mine(6, { is_open: false, stage: "lost", followup_state: "overdue", close_or_extend: true }),
    mine(7, { owner_id: STAFF_TWO.user_id, owner_name: STAFF_TWO.full_name, followup_state: "overdue", close_or_extend: true }),
  ];
}

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
function home(opts: { me: Person; leads?: Lead[]; approvals?: FakeRow[]; customers?: FakeRow[]; fail?: (req: FakeRequest) => FakeAnswer | undefined;
  hang?: (method: string, url: URL) => boolean }) {
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { lead_overview: (opts.leads ?? leadsFor(opts.me)) as unknown as FakeRow[], approval_overview: opts.approvals ?? [], action_items: [], action_summary: [], locations: [], settings: [], customers: opts.customers ?? [] },
    rpc: () => ({ status: 200, body: [] }),
    fail: opts.fail,
  });
  const fetch: Fetch = (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    // A request that never answers (loading states); still recorded by the fake's own list below
    if (opts.hang?.(method, url)) { fake.requests.push({ method, path: url.pathname, url, params: [], headers: new Headers(init?.headers), body: null }); return new Promise<Response>(() => {}); }
    return fake.fetch(input, init);
  };
  vi.stubGlobal("fetch", fetch);
  const view = renderSignedIn(<HomePage />, { me: opts.me });
  return { ...view, fake };
}

/** Lets pending requests finish (two macrotask turns; no wall-clock wait). */
async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

/** The h2 texts on the page, in document order */
const h2s = () => Array.from(document.querySelectorAll("h2")).map(textOf);
/** The Card (<section>) whose h2 is exactly `title` */
function card(title: string): HTMLElement {
  const h = Array.from(document.querySelectorAll("h2")).filter((x) => textOf(x) === title);
  if (h.length !== 1) throw new Error(`expected one h2 "${title}", found ${h.length}`);
  const s = h[0].closest("section");
  if (!s) throw new Error(`h2 "${title}" is not inside a card`);
  return s as HTMLElement;
}
/** Every <p> on the page whose text is exactly `label` */
const ps = (label: string) => Array.from(document.querySelectorAll("p")).filter((p) => textOf(p) === label);
/** A tile: the number shown just before the label (the "Your leads" tile style) */
function tileNumber(scope: HTMLElement, label: string): HTMLElement {
  const labels = Array.from(scope.querySelectorAll("p, span, div")).filter((el) => el.children.length === 0 && textOf(el) === label);
  if (labels.length !== 1) throw new Error(`expected one tile label "${label}", found ${labels.length}`);
  const n = labels[0].previousElementSibling as HTMLElement | null;
  if (!n) throw new Error(`tile "${label}" has no number before its label`);
  return n;
}
/** What a sighted user reads: .sr-only nodes removed */
function visible(el: Element) { const c = el.cloneNode(true) as Element; c.querySelectorAll(".sr-only").forEach((n) => n.remove()); return textOf(c); }
/** What a screen reader reads: aria-hidden nodes removed */
function spoken(el: Element) { const c = el.cloneNode(true) as Element; c.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove()); return textOf(c); }


// ---------------------------------------------------------------------------------------------
describe("characterization: today's Home (green before and after step 5b)", () => {
  for (const who of [STAFF, SUPER_A]) {
    it(`${who.role}: "Your leads" keeps its four tiles, labels in order, counting only the viewer's open leads`, async () => {
      home({ me: who });
      const leads = await waitFor(() => {
        const c = card("Your leads");
        expect(textOf(tileNumber(c, "My open leads"))).toBe("5");
        return c;
      });
      const labels = Array.from(leads.querySelectorAll("p")).map(textOf).filter((t) => LEADS_LABELS.includes(t));
      expect(labels).toEqual(LEADS_LABELS);
      expect(LEADS_LABELS.map((l) => textOf(tileNumber(leads, l)))).toEqual(["2", "1", "1", "5"]);
      const link = within(leads).getByRole("link", { name: /Open leads/ });
      expect(link.getAttribute("href")).toBe("/leads");
    });
  }

  it("exactly one <p> holds each of the speed spec's three labels, each with a numeric previous sibling", async () => {
    home({ me: SUPER_A });
    await waitFor(() => expect(textOf(tileNumber(card("Your leads"), "My open leads"))).toBe("5"));
    for (const label of ["Overdue follow-ups", "Due today", "Close or extend"]) {
      const found = ps(label);
      expect(found.length, label).toBe(1);
      expect(textOf(found[0].previousElementSibling!), label).toMatch(/^\d+$/);
    }
  });

  it("\"Coming in the next releases\" keeps its three cards, in order, each \"Coming soon\"", async () => {
    home({ me: STAFF });
    await settle();
    expect(h2s()).toContain("Coming in the next releases");
    const titles = Array.from(document.querySelectorAll("p")).map(textOf).filter((t) => COMING.includes(t));
    expect(titles).toEqual(COMING);
    expect(ps("Proposals")).toHaveLength(0);
    expect(textOf(card("Action list"))).not.toContain("Coming soon"); // 06a: a real card now
    for (const t of COMING) {
      const section = ps(t)[0].closest("section")!;
      expect(textOf(section)).toContain("Coming soon");
    }
  });

  it("landlord: only \"Coming in the next releases\"; nothing reads leads or approvals", async () => {
    const { fake } = home({ me: LANDLORD });
    await settle();
    await settle();
    expect(h2s()).toEqual(["Coming in the next releases"]);
    expect(fake.to("lead_overview").length).toBe(0);
    expect(fake.to("approval_overview").length).toBe(0);
    expect(screen.queryByText("Your leads")).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Red until 5b.
describe("card order per role (AC-24, UX §5)", () => {
  it("super admin: Action list, Overdue by owner, Your leads, Approvals, My requests, First contact by location, then Coming in the next releases", async () => {
    home({ me: SUPER_A });
    await waitFor(() => expect(h2s()).toEqual(["Action list", "Overdue by owner", "Your leads", "Approvals", "My requests",
      "First contact by location", "Coming in the next releases"]));
  });

  it("staff: Action list, Your leads, My requests, then Coming; no Approvals card and no waiting-for-me counts", async () => {
    const { fake } = home({ me: STAFF });
    await waitFor(() => expect(h2s()).toEqual(["Action list", "Your leads", "My requests", "Coming in the next releases"]));
    await settle();
    expect(fake.to("approval_overview").filter((r) => r.method === "HEAD")).toEqual([]);
    expect(screen.queryByText("Waiting for your approval")).toBeNull();
  });
});

/** Waiting requests for SUPER_A to decide: 3 from others (1 overdue), plus SUPER_A's own overdue one */
const FOR_SUPER_A = [
  approvalRow(1, { requested_by: STAFF.user_id }),
  approvalRow(2, { requested_by: STAFF_TWO.user_id, requester_name: STAFF_TWO.full_name, overdue: true, waiting_working_days: 6 }),
  approvalRow(3, { requested_by: SUPER_B.user_id, requester_name: SUPER_B.full_name }),
  approvalRow(4, { requested_by: SUPER_A.user_id, requester_name: SUPER_A.full_name, overdue: true, waiting_working_days: 7 }),
  decidedRow(5, "approved", "2026-12-05T06:00:00+00:00"),
];

describe("H1 \"Approvals\" card (super admins; AC-18, AC-U6)", () => {
  it("tiles read \"4 Waiting for your approval\" and \"2 Overdue\" (own requests included, 10 AC-6); red numbers; \"Open approvals\" links to /approvals", async () => {
    home({ me: SUPER_A, approvals: FOR_SUPER_A });
    const c = await waitFor(() => {
      const el = card("Approvals");
      expect(textOf(tileNumber(el, "Waiting for your approval"))).toBe("4");
      return el;
    });
    expect(textOf(tileNumber(c, "Overdue"))).toBe("2");
    expect(tileNumber(c, "Waiting for your approval").className).toContain("text-alert");
    expect(tileNumber(c, "Overdue").className).toContain("text-alert");
    expect(textOf(c)).not.toContain("Nothing waiting for you.");
    const link = within(c).getByRole("link", { name: /^Open approvals/ });
    expect(link.getAttribute("href")).toBe("/approvals");
    // The speed spec's readiness check still finds exactly one <p> for each "Your leads" label
    await waitFor(() => expect(textOf(tileNumber(card("Your leads"), "My open leads"))).toBe("5"));
    for (const label of ["Overdue follow-ups", "Due today", "Close or extend"]) expect(ps(label).length, label).toBe(1);
  });

  it("S-H-APPROVALS-EMPTY: both tiles 0, not red, and \"Nothing waiting for you.\"", async () => {
    home({ me: SUPER_A, approvals: [FOR_SUPER_A[4]] });
    const c = await waitFor(() => {
      const el = card("Approvals");
      expect(textOf(el)).toContain("Nothing waiting for you.");
      return el;
    });
    expect(textOf(tileNumber(c, "Waiting for your approval"))).toBe("0");
    expect(textOf(tileNumber(c, "Overdue"))).toBe("0");
    expect(tileNumber(c, "Waiting for your approval").className).not.toContain("text-alert");
    expect(tileNumber(c, "Overdue").className).not.toContain("text-alert");
  });

  it("S-H-APPROVALS-LOADING: each number shows \"–\", read out as \"Loading\"", async () => {
    home({ me: SUPER_A, approvals: FOR_SUPER_A, hang: (m, u) => m === "HEAD" && u.pathname.endsWith("/approval_overview") });
    const c = await waitFor(() => card("Approvals"));
    for (const label of ["Waiting for your approval", "Overdue"]) {
      const n = tileNumber(c, label);
      expect(visible(n), label).toBe("–");
      expect(spoken(n), label).toBe("Loading");
    }
  });

  it("S-H-APPROVALS-ERROR: \"Couldn't load approvals.\" in place of the tiles; \"Try again\" reads the counts again", async () => {
    let broken = true;
    const { fake } = home({ me: SUPER_A, approvals: FOR_SUPER_A,
      fail: (r) => (broken && r.method === "HEAD" ? { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E counts are down" } } : undefined) });
    const c = await waitFor(() => {
      const el = card("Approvals");
      expect(textOf(el)).toContain("Couldn't load approvals.");
      return el;
    });
    expect(within(c).queryByText("Waiting for your approval")).toBeNull();
    const before = fake.to("approval_overview").filter((r) => r.method === "HEAD").length;
    broken = false;
    await act(async () => { within(c).getByRole("button", { name: "Try again" }).click(); });
    await waitFor(() => expect(textOf(tileNumber(card("Approvals"), "Waiting for your approval"))).toBe("4"));
    expect(fake.to("approval_overview").filter((r) => r.method === "HEAD").length).toBeGreaterThan(before);
    expect(textOf(card("Approvals"))).not.toContain("Couldn't load approvals.");
  });
});

// ---------------------------------------------------------------------------------------------
describe("H2 \"My requests\" card (AC-18, UX §5 H2)", () => {
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const lead = (n: number) => ({ lead_id: uid(6200 + n), target_id: uid(6200 + n), lead_ref: `LD-062${String(n).padStart(2, "0")}`,
    lead_contact_name: `E2E Mine Contact ${n}`, lead_company: `E2E Mine Co ${n}` });
  const mine = { requested_by: STAFF.user_id, requester_name: STAFF.full_name };
  const W_OLD = approvalRow(11, { ...mine, ...lead(1), requested_at: ago(9), extend_until: "2027-01-15", waiting_working_days: 2 });
  const W_NEW = approvalRow(12, { ...mine, ...lead(2), requested_at: ago(6), extend_until: "2027-01-20", waiting_working_days: 5, overdue: true });
  const APPROVED = decidedRow(13, "approved", ago(1), { ...mine, ...lead(3), extend_until: "2027-01-10", requested_at: ago(8) });
  const REJECTED = decidedRow(14, "rejected", ago(3), { ...mine, ...lead(4), requested_at: ago(10), decision_reason: "E2E no reply in six weeks" });
  const WITHDRAWN = decidedRow(15, "withdrawn", ago(5), { ...mine, ...lead(5), requested_at: ago(12), decided_by: STAFF.user_id, decider_name: STAFF.full_name });
  const LOST = decidedRow(16, "no_longer_needed", ago(2), { ...mine, ...lead(6), requested_at: ago(7), decided_by: null, decider_name: null, closed_because: "lost" });
  const OLD = decidedRow(17, "approved", ago(15), { ...mine, ...lead(7), requested_at: ago(20) });
  const OTHERS = approvalRow(18, { requested_by: STAFF_TWO.user_id, requester_name: STAFF_TWO.full_name, ...lead(8) });
  const href = (r: FakeRow) => `/leads/${String(r.lead_id)}`;
  const leadLinks = (c: HTMLElement) => within(c).queryAllByRole("link").map((a) => a.getAttribute("href")).filter((h) => h?.startsWith("/leads/"));

  it("waiting oldest first, then decided newest first, 5 rows at most, each linking to its lead with its title and ref", async () => {
    home({ me: STAFF, approvals: [REJECTED, OTHERS, APPROVED, W_NEW, OLD, WITHDRAWN, W_OLD] });
    const c = await waitFor(() => {
      const el = card("My requests");
      expect(leadLinks(el).length).toBe(5);
      return el;
    });
    expect(leadLinks(c)).toEqual([href(W_OLD), href(W_NEW), href(APPROVED), href(REJECTED), href(WITHDRAWN)]);
    const t = textOf(c);
    for (const n of [1, 2, 3, 4, 5]) {
      expect(t).toContain(`E2E Mine Contact ${n}`);
      expect(t).toContain(`LD-062${String(n).padStart(2, "0")}`);
    }
    expect(t).not.toContain("E2E Mine Contact 7"); // decided 15 days ago
    expect(t).not.toContain("E2E Mine Contact 8"); // someone else's
    expect(t).not.toMatch(/\d+ more\./);
  });

  it("row texts: waiting, overdue, approved, rejected and withdrawn, each with its status word", async () => {
    home({ me: STAFF, approvals: [W_OLD, W_NEW, APPROVED, REJECTED, WITHDRAWN] });
    const c = await waitFor(() => {
      const el = card("My requests");
      expect(leadLinks(el).length).toBe(5);
      return el;
    });
    const t = textOf(c);
    expect(t).toContain("More time until 15 Jan 2027 · Waiting 2 working days");
    expect(t).toContain("More time until 20 Jan 2027 · Waiting 5 working days");
    expect(t).toContain(`Approved by ${SUPER_B.full_name} · ${fmtDate(String(APPROVED.decided_at))}. Extended until 10 Jan 2027.`);
    expect(t).toContain(`Rejected by ${SUPER_B.full_name} · ${fmtDate(String(REJECTED.decided_at))}: "E2E no reply in six weeks"`);
    expect(t).toContain(`Withdrawn · ${fmtDate(String(WITHDRAWN.decided_at))}`);
    expect(within(c).getAllByText("Waiting").length).toBe(2);
    expect(within(c).getAllByText("Overdue").length).toBe(1); // only the overdue waiting row
    expect(within(c).getAllByText("Approved").length).toBe(1);
    expect(within(c).getAllByText("Rejected").length).toBe(1);
    expect(within(c).getAllByText("Withdrawn").length).toBe(1);
  });

  it("no longer needed: \"No longer needed: the lead was lost\"", async () => {
    home({ me: STAFF, approvals: [LOST] });
    await waitFor(() => expect(textOf(card("My requests"))).toContain("No longer needed: the lead was lost"));
    expect(within(card("My requests")).getAllByText("No longer needed").length).toBe(1);
  });

  it("more than 5: \"{n} more. Open each lead to see its requests.\"", async () => {
    const extra = [1, 2].map((n) => decidedRow(30 + n, "rejected", ago(4 + n), { ...mine, ...lead(10 + n), requested_at: ago(13) }));
    home({ me: STAFF, approvals: [W_OLD, W_NEW, APPROVED, REJECTED, WITHDRAWN, LOST, ...extra] });
    await waitFor(() => expect(textOf(card("My requests"))).toContain("3 more. Open each lead to see its requests."));
    expect(leadLinks(card("My requests")).length).toBe(5);
  });

  it("S-H-MINE-EMPTY: \"You have no requests waiting or decided in the last 14 days.\"", async () => {
    home({ me: STAFF, approvals: [OLD, OTHERS] });
    await waitFor(() => expect(textOf(card("My requests"))).toContain("You have no requests waiting or decided in the last 14 days."));
    expect(leadLinks(card("My requests"))).toEqual([]);
  });

  it("S-H-MINE-LOADING: \"Loading your requests…\"", async () => {
    home({ me: STAFF, approvals: [W_OLD], hang: (m, u) => m === "GET" && u.pathname.endsWith("/approval_overview") });
    await waitFor(() => expect(textOf(card("My requests"))).toContain("Loading your requests…"));
  });

  it("S-H-MINE-ERROR: \"Couldn't load your requests.\" and \"Try again\" reads them again", async () => {
    let broken = true;
    home({ me: STAFF, approvals: [W_OLD],
      fail: (r) => (broken && r.method === "GET" && r.path.endsWith("/approval_overview") ? { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E requests are down" } } : undefined) });
    const c = await waitFor(() => {
      const el = card("My requests");
      expect(textOf(el)).toContain("Couldn't load your requests.");
      return el;
    });
    broken = false;
    await act(async () => { within(c).getByRole("button", { name: "Try again" }).click(); });
    await waitFor(() => expect(leadLinks(card("My requests"))).toEqual([href(W_OLD)]));
    expect(textOf(card("My requests"))).not.toContain("Couldn't load your requests.");
  });

  it("a super admin's own requests show here too", async () => {
    const own = approvalRow(19, { requested_by: SUPER_A.user_id, requester_name: SUPER_A.full_name, ...lead(9) });
    home({ me: SUPER_A, approvals: [own, ...FOR_SUPER_A.slice(0, 3)] });
    await waitFor(() => expect(leadLinks(card("My requests"))).toEqual([href(own)]));
  });
});

// ---------------------------------------------------------------------------------------------
// Feature 05b (spec 05b AC-12, decision B2; 05's ux §9.5): a proposal request's second line names the proposal and
// version, linked. Own set-up, because these rows also read proposal_version_overview.
describe("H2 rows for proposal requests (05b AC-12)", () => {
  const PROP = uid(6701);
  const at = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  const request = (n: number, over: Partial<FakeRow> = {}) => approvalRow(n, {
    type: "price_exception", extend_until: null, target_type: "proposal_version", target_id: PROP, target_version: n, ...over });
  const decided = (n: number, status: Parameters<typeof decidedRow>[1], over: Partial<FakeRow> = {}) =>
    decidedRow(n, status, at(1), { type: "price_exception", extend_until: null, target_type: "proposal_version", target_id: PROP, target_version: n, ...over });
  const version = (n: number, over: Partial<FakeRow> = {}): FakeRow =>
    ({ id: uid(6710 + n), proposal_id: PROP, ref: "PR-00077", version_no: n, status: "approved", send_blocker: null, ...over });

  function rows(o: { approvals: FakeRow[]; versions?: FakeRow[]; fail?: boolean; hang?: boolean }) {
    const fake = fakePostgrest({
      url: SUPABASE_URL, tables: { lead_overview: [], approval_overview: o.approvals, proposal_version_overview: o.versions ?? [] },
      fail: (r) => (o.fail && r.path.endsWith("/proposal_version_overview")
        ? { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E read failure" } } : undefined),
    });
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      return o.hang && url.includes("/proposal_version_overview") ? new Promise<Response>(() => {}) : fake.fetch(input, init);
    });
    renderSignedIn(<HomePage />, { me: STAFF });
    return fake;
  }
  const items = () => Array.from(card("My requests").querySelectorAll("li"));
  const second = (li: Element) => textOf(li.querySelector("p")!);
  const shows = (texts: string[]) => waitFor(() => expect(items().map(second)).toEqual(texts));

  it("waiting, approved, rejected, withdrawn and voided, each naming the proposal and version", async () => {
    const day = fmtDate(at(1));
    rows({
      approvals: [
        request(1), decided(2, "approved", { decided_at: at(1) }), decided(3, "rejected", { decided_at: at(1.001) }),
        decided(4, "withdrawn", { decided_at: at(1.002) }),
        decided(5, "approved", { decided_at: at(4), status: "voided", voided_at: at(2), void_reason: "E2E changed" }),
      ],
      versions: [1, 2, 3, 4, 5].map((n) => version(n)),
    });
    await shows([
      "Proposal PR-00077, version 1 · Waiting 2 working days",
      `Proposal PR-00077, version 2 approved by ${SUPER_B.full_name} · ${day}. Ready to send.`,
      `Proposal PR-00077, version 3 rejected by ${SUPER_B.full_name} · ${fmtDate(at(1.001))}: "E2E decision 3"`,
      `Proposal PR-00077, version 4 · Withdrawn · ${fmtDate(at(1.002))}`,
      `Proposal PR-00077, version 5 · Approval voided · ${fmtDate(at(2))}`,
    ]);
  });

  it("the row links to its lead first, then to that version", async () => {
    rows({ approvals: [request(2)], versions: [version(2)] });
    await shows(["Proposal PR-00077, version 2 · Waiting 2 working days"]);
    expect(within(items()[0]).getAllByRole("link").map((a) => [textOf(a), a.getAttribute("href")])).toEqual([
      ["E2E Flag Contact LD-05101", `/leads/${approvalRow(1).lead_id}`],
      ["Proposal PR-00077, version 2", `/proposals/${PROP}/versions/2`],
    ]);
  });

  it("B2: approved, but no \"Ready to send.\" once the version was sent, or can't be sent", async () => {
    rows({
      approvals: [decided(1, "approved", { decided_at: at(1) }), decided(2, "approved", { decided_at: at(1.001) })],
      versions: [version(1, { status: "sent", send_blocker: "sent" }), version(2, { send_blocker: "accepted" })],
    });
    await shows([1, 2].map((n) => `Proposal PR-00077, version ${n} approved by ${SUPER_B.full_name} · ${fmtDate(at(n === 1 ? 1 : 1.001))}.`));
  });

  it("no longer needed: unchanged", async () => {
    rows({ approvals: [decided(1, "no_longer_needed", { decided_by: null, decider_name: null, closed_because: "won" })], versions: [version(1)] });
    await shows(["No longer needed: the lead was won"]);
  });

  for (const state of ["fail", "hang"] as const) {
    it(`the proposal read ${state === "fail" ? "failed" : "is still loading"}: "version {n} of a proposal", still linked, no "Ready to send."`, async () => {
      rows({ approvals: [request(1), decided(2, "approved")], versions: [version(1), version(2)], [state]: true });
      await shows([
        "Version 1 of a proposal · Waiting 2 working days",
        `Version 2 of a proposal approved by ${SUPER_B.full_name} · ${fmtDate(at(1))}.`,
      ]);
      expect(within(items()[1]).getByRole("link", { name: "Version 2 of a proposal" }).getAttribute("href")).toBe(`/proposals/${PROP}/versions/2`);
    });
  }

  it("extension rows are unchanged, and with none of the viewer's requests about proposals the proposals aren't read", async () => {
    const fake = rows({ approvals: [approvalRow(1)] });
    await shows([`More time until ${fmtDate("2026-12-31")} · Waiting 2 working days`]);
    await settle();
    expect(fake.requests.filter((r) => r.path.endsWith("/proposal_version_overview"))).toEqual([]);
  });
});

it("17: my request for an onboarding exception names the customer and opens it", async () => {
  const C = uid(14001), o = { type: "kyc_exception", lead_id: null, lead_ref: null, lead_contact_name: null, lead_company: null, target_type: "customer", target_id: C, extend_until: null };
  home({ me: STAFF, approvals: [approvalRow(1, o), decidedRow(2, "approved", new Date().toISOString(), o), decidedRow(3, "no_longer_needed", new Date().toISOString(), { ...o, closed_because: "lost", decision_reason: "The customer was closed" })],
    customers: [{ id: C, name: "E2E Zeta Works", customer_no: "PBC-00007" }] });
  await waitFor(() => {
    const links = within(card("My requests")).getAllByRole("link", { name: "E2E Zeta Works" });
    expect(links.map((l) => l.getAttribute("href"))).toEqual(Array(3).fill(`/customers/${C}`));
  });
  const text = textOf(card("My requests"));
  expect(text).toContain("Onboarding exception · Waiting 2 working days");
  expect(text).toContain(`Onboarding exception approved by ${SUPER_B.full_name}`);
  expect(text).toContain("Onboarding exception no longer needed: the customer was closed");
  expect(text).not.toContain("the lead was");
});
