// The super-admin queue (web/src/staff/approvals/ApprovalsPage.tsx, default export): spec 04 AC-6/AC-7
// screens, AC-13 on screen, AC-20, AC-U1, AC-U3 (D8 focus after a decision), AC-U4 (Enter), AC-U5, AC-U7,
// AC-U8, AC-U10 and UX §4 C1–C3; plan step 5a, against step 5b and decisions D8, D9, D14. Tester-owned.
// Red until 5b: Failed to resolve import "./ApprovalsPage".
//
// The signed-in user comes through AuthCtx and the fresh-code check through FreshCtx (D4), here a spy
// that resolves at once unless a case says otherwise; useAction calls it with no argument before every
// decision, and useDecide calls it once more with { force: true } after a code_not_fresh refusal (D14).
// Reads and RPCs go to the fake PostgREST. Unless a case says so, the fake's RPCs leave the tables as
// they are, so a card that disappears after a decision was hidden by the page itself in the update that
// closed the sheet (D8), not by a refetch. Every person and row is made up; waits are on state only.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://approvals-page-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://approvals-page-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import ApprovalsPage from "./ApprovalsPage";
import { FreshCtx, type EnsureFresh } from "../auth/Reverify";
import type { Person } from "../leads/data";
import { addDays, fmtDate, fmtDateTime, todayIST } from "../../shared/format";
import { fakePostgrest, type FakeAnswer, type FakeRequest, type FakeRow } from "../../fixtures/postgrest";
import {
  LANDLORD, PEOPLE, STAFF, STAFF_TWO, SUPER_A, SUPER_B, approvalRow, decidedRow, renderSignedIn, textOf, uid,
} from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

type Rpc = (fn: string, args: unknown) => FakeAnswer | Promise<FakeAnswer>;
const refuse = (message: string, hint: string | null): FakeAnswer => ({ status: 400, body: { code: "P0001", details: null, hint, message } });
const ok: Rpc = () => ({ status: 200, body: null });

const SUB = "Requests that need a super admin's decision. Either of you can decide, your own requests included.";
const TYPE_WORDS = /Lead extension|Price exception|Deposit change|Notice period/;

/** A made-up waiting extension on its own lead (LD-063nn, "E2E Queue Contact nn") */
function queued(n: number, over: Partial<FakeRow> = {}): FakeRow {
  return approvalRow(n, {
    lead_id: uid(6300 + n), target_id: uid(6300 + n), lead_ref: `LD-063${String(n).padStart(2, "0")}`,
    lead_contact_name: `E2E Queue Contact ${n}`, lead_company: `E2E Queue Co ${n}`,
    requested_at: `2026-12-0${Math.min(n, 9)}T04:30:00+00:00`, extend_until: addDays(todayIST(), 10), ...over,
  });
}
const R = (r: FakeRow) => ({ id: String(r.id), ref: String(r.lead_ref), title: String(r.lead_contact_name) });

function page(opts: { me?: Person; rows?: FakeRow[]; rpc?: Rpc; fresh?: EnsureFresh;
  fail?: (req: FakeRequest) => FakeAnswer | undefined; hang?: (req: { method: string; url: URL }) => boolean }) {
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { approval_overview: opts.rows ?? [], staff_users: PEOPLE as unknown as FakeRow[], settings: [] },
    rpc: opts.rpc ?? ok, fail: opts.fail,
  });
  const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    if (opts.hang?.({ method, url })) return new Promise<Response>(() => {});
    return fake.fetch(input, init);
  };
  vi.stubGlobal("fetch", fetch);
  const fresh = vi.fn<EnsureFresh>(opts.fresh ?? (async () => {}));
  const view = renderSignedIn(<FreshCtx.Provider value={fresh}><ApprovalsPage /></FreshCtx.Provider>, { me: opts.me ?? SUPER_A, path: "/approvals" });
  return { ...view, fake, fresh };
}

/** Lets pending requests finish (two macrotask turns; no wall-clock wait). */
async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

const rpcCalls = (fake: ReturnType<typeof fakePostgrest>, fn: string) => fake.requests.filter((r) => r.path === `/rest/v1/rpc/${fn}`);
const outsideDialogs = (el: Element) => !el.closest('[role="dialog"]');

/** The waiting cards in page order: each card's h2 (naming the type) and its Card <section> */
function cards() {
  return screen.queryAllByRole("heading", { level: 2 })
    .filter((h) => outsideDialogs(h) && TYPE_WORDS.test(textOf(h)))
    .map((heading) => {
      const card = heading.closest("section");
      if (!card) throw new Error(`card heading "${textOf(heading)}" is not inside a Card`);
      return { heading: heading as HTMLElement, card: card as HTMLElement };
    });
}
/** The card for a lead ref (exactly one) */
function cardFor(ref: string) {
  const found = cards().filter((c) => textOf(c.heading).includes(ref));
  if (found.length !== 1) throw new Error(`expected one card for ${ref}, found ${found.length}`);
  return found[0];
}
/** The card's action group: role="group" labelled by the card's heading (AC-U1) */
function actions(c: { heading: HTMLElement; card: HTMLElement }) {
  const groups = Array.from(c.card.querySelectorAll<HTMLElement>('[role="group"]'))
    .filter((g) => !!c.heading.id && g.getAttribute("aria-labelledby") === c.heading.id);
  if (groups.length !== 1) throw new Error(`expected one action group labelled by the heading of ${textOf(c.heading)}, found ${groups.length}`);
  return groups[0];
}
const textButtons = (scope: HTMLElement, label: string) => within(scope).queryAllByRole("button").filter((b) => textOf(b) === label);
/** Clicks like a browser: the button takes focus first (the Sheet remembers it as the opener) */
function press(button: HTMLElement) { button.focus(); fireEvent.click(button); }

/** AC-U1: the single control wrapped by the Field <label> whose caption is exactly `caption` (null if none) */
function fieldIn(scope: HTMLElement, caption: string): HTMLTextAreaElement | null {
  const labels = Array.from(scope.querySelectorAll("label")).filter((l) => l.firstElementChild && textOf(l.firstElementChild) === caption);
  if (labels.length > 1) throw new Error(`more than one label "${caption}"`);
  if (!labels.length) return null;
  const controls = labels[0].querySelectorAll<HTMLTextAreaElement>("input, select, textarea");
  if (controls.length !== 1) throw new Error(`label "${caption}" wraps ${controls.length} controls`);
  return controls[0];
}
const field = (scope: HTMLElement, caption: string) => {
  const f = fieldIn(scope, caption);
  if (!f) throw new Error(`no field labelled "${caption}"`);
  return f;
};

/** Opens Approve or Reject on the card for `ref`; returns the sheet, its reason box and its submit button */
async function openDecision(ref: string, decision: "Approve" | "Reject") {
  const c = await waitFor(() => cardFor(ref));
  press(within(actions(c)).getByRole("button", { name: decision }));
  const sheet = await screen.findByRole("dialog", { name: `${decision} request` });
  const reason = field(sheet, decision === "Approve" ? "Reason for approving" : "Reason for rejecting");
  const submit = () => textButtons(sheet, decision)[0] as HTMLButtonElement | undefined;
  return { card: c, sheet, reason, submit };
}
async function decide(ref: string, decision: "Approve" | "Reject", reason = "E2E budget sign-off is real") {
  const d = await openDecision(ref, decision);
  fireEvent.change(d.reason, { target: { value: reason } });
  await act(async () => { fireEvent.click(d.submit()!); });
  return d;
}

// ---------------------------------------------------------------------------------------------
describe("who sees the queue (AC-24, AC-U10)", () => {
  it("S-Q-NOPERM-STAFF: the refusal and \"Go to Home\"; no spinner and nothing read", async () => {
    const { fake, container } = page({ me: STAFF, rows: [queued(1)] });
    await screen.findByText("Only super admins decide approvals");
    expect(textOf(container)).toContain("You can ask for more time on a flagged lead, or for approval of a proposal, from the lead's page. Follow your requests under My requests on Home.");
    expect(screen.getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/");
    await settle();
    expect(container.querySelectorAll(".animate-spin").length).toBe(0);
    expect(fake.to("approval_overview")).toEqual([]);
    expect(cards()).toEqual([]);
  });

  it("S-Q-NOPERM-LANDLORD: \"Approvals are for the Pulsebay team\" and \"Go to Home\"; no spinner and nothing read", async () => {
    const { fake, container } = page({ me: LANDLORD, rows: [queued(1)] });
    await screen.findByText("Approvals are for the Pulsebay team");
    expect(screen.getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/");
    await settle();
    expect(container.querySelectorAll(".animate-spin").length).toBe(0);
    expect(fake.to("approval_overview")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("page structure and states (AC-20, AC-U1, AC-U7, C1, C2)", () => {
  it("one h1 \"Approvals\" with the sub; the \"Show\" filter is a labelled group of \"Waiting ({n})\" and \"Decided\", Waiting pressed", async () => {
    page({ rows: [queued(1), queued(2), queued(3)] });
    await waitFor(() => expect(cards().length).toBe(3));
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s.map(textOf)).toEqual(["Approvals"]);
    expect(textOf(document.body)).toContain(SUB);
    const show = screen.getByRole("group", { name: "Show" });
    const waiting = within(show).getByRole("button", { name: "Waiting (3)" });
    const decided = within(show).getByRole("button", { name: "Decided" });
    expect(waiting.getAttribute("aria-pressed")).toBe("true");
    expect(decided.getAttribute("aria-pressed")).toBe("false");
  });

  it("S-Q-LOADING: \"Loading approvals…\"", async () => {
    page({ rows: [queued(1)], hang: ({ method, url }) => method === "GET" && url.pathname.endsWith("/approval_overview") });
    await screen.findByText("Loading approvals…");
    expect(cards()).toEqual([]);
  });

  it("S-Q-ERROR: \"Couldn't load approvals.\" and an outline \"Try again\" that reads the queue again", async () => {
    let broken = true;
    const { fake } = page({ rows: [queued(1)],
      fail: (r) => (broken && r.path.endsWith("/approval_overview") ? { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E queue is down" } } : undefined) });
    await screen.findByText("Couldn't load approvals.");
    const before = fake.to("approval_overview").length;
    broken = false;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await waitFor(() => expect(cards().length).toBe(1));
    expect(fake.to("approval_overview").length).toBeGreaterThan(before);
    expect(screen.queryByText("Couldn't load approvals.")).toBeNull();
  });

  it("S-Q-EMPTY-WAITING: \"Nothing waiting for a decision\" with its body, and \"Waiting (0)\"", async () => {
    page({ rows: [decidedRow(1, "approved", "2026-12-05T06:00:00+00:00")] });
    await screen.findByText("Nothing waiting for a decision");
    expect(textOf(document.body)).toContain("New requests from the team show up here, oldest first.");
    expect(within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: "Waiting (0)" })).toBeTruthy();
    expect(cards()).toEqual([]);
  });

  it("only the viewer's own requests wait: their cards, with no \"Nothing waiting\" note (10 AC-8)", async () => {
    const own = queued(1, { requested_by: SUPER_A.user_id, requester_name: SUPER_A.full_name });
    page({ rows: [own] });
    await waitFor(() => expect(cardFor(R(own).ref)).toBeTruthy());
    await settle();
    expect(textOf(document.body)).not.toContain("Nothing waiting");
    expect(within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: "Waiting (1)" })).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------
describe("waiting cards (AC-20, AC-6 and AC-13 on screen, AC-U7, AC-U8, C1)", () => {
  const today = todayIST();
  const SAME = queued(1, { requested_by: STAFF.user_id, requester_name: STAFF.full_name, lead_owner_id: STAFF.user_id, lead_owner_name: STAFF.full_name, waiting_working_days: 2 });
  const OTHER = queued(2, { requested_by: STAFF_TWO.user_id, requester_name: STAFF_TWO.full_name, lead_owner_id: STAFF.user_id, lead_owner_name: STAFF.full_name,
    extend_until: addDays(today, 1), waiting_working_days: 1 });
  const LATE = queued(3, { waiting_working_days: 5, overdue: true });
  const NEW = queued(4, { requested_at: "2026-12-09T05:00:00+00:00", waiting_working_days: 0 });

  it("oldest first (requested_at ascending), whatever order the rows arrive in", async () => {
    page({ rows: [LATE, SAME, NEW, OTHER] });
    await waitFor(() => expect(cards().length).toBe(4));
    expect(cards().map((c) => textOf(c.heading).match(/LD-\d+/)?.[0])).toEqual([R(SAME).ref, R(OTHER).ref, R(LATE).ref, R(NEW).ref]);
  });

  it("the heading: the type label and the lead title linked to /leads/{id}, with its ref", async () => {
    page({ rows: [SAME] });
    const c = await waitFor(() => cardFor(R(SAME).ref));
    const h = textOf(c.heading);
    expect(h).toContain("Lead extension");
    expect(h).toContain("E2E Queue Contact 1");
    expect(h).toContain("E2E Queue Co 1");
    const link = within(c.heading).getByRole("link");
    expect(link.getAttribute("href")).toBe(`/leads/${String(SAME.lead_id)}`);
    expect(textOf(link)).toContain("E2E Queue Contact 1");
  });

  it("what is asked, the reason, the people line and the waiting line; same-person form \"(lead owner)\"", async () => {
    page({ rows: [SAME, OTHER] });
    await waitFor(() => expect(cards().length).toBe(2));
    const same = textOf(cardFor(R(SAME).ref).card);
    expect(same).toContain(`More time until ${fmtDate(String(SAME.extend_until))} (10 days from today)`);
    expect(same).toContain(String(SAME.reason));
    expect(same).toContain(`Asked by ${STAFF.full_name} (lead owner)`);
    expect(same).not.toContain("Lead owner");
    expect(same).toContain(`Sent ${fmtDateTime(String(SAME.requested_at))} · Waiting 2 working days`);
    const other = textOf(cardFor(R(OTHER).ref).card);
    expect(other).toContain(`More time until ${fmtDate(String(OTHER.extend_until))} (1 day from today)`);
    expect(other).toContain(`Asked by ${STAFF_TWO.full_name} · Lead owner ${STAFF.full_name}`);
    expect(other).toContain(`Sent ${fmtDateTime(String(OTHER.requested_at))} · Waiting 1 working day`);
  });

  it("\"Waiting since today\" on day 0", async () => {
    page({ rows: [NEW] });
    const c = await waitFor(() => cardFor(R(NEW).ref));
    expect(textOf(c.card)).toContain(`Sent ${fmtDateTime(String(NEW.requested_at))} · Waiting since today`);
  });

  it("overdue: the \"Overdue\" badge and the line ends \"— overdue\"; not on cards that aren't overdue", async () => {
    page({ rows: [SAME, LATE] });
    await waitFor(() => expect(cards().length).toBe(2));
    const late = cardFor(R(LATE).ref).card;
    expect(textOf(late)).toMatch(/Waiting 5 working days.*— overdue/);
    const badge = within(late).getAllByText("Overdue");
    expect(badge.length).toBe(1);
    expect(badge[0].querySelector("svg")).not.toBeNull();
    expect(textOf(cardFor(R(SAME).ref).card).toLowerCase()).not.toContain("overdue");
  });

  it("others' requests: Approve, Reject and Withdraw in a group labelled by the card heading (AC-U1)", async () => {
    page({ rows: [SAME] });
    const c = await waitFor(() => cardFor(R(SAME).ref));
    const g = actions(c);
    expect(textButtons(g, "Approve").length).toBe(1);
    expect(textButtons(g, "Reject").length).toBe(1);
    expect(textButtons(g, "Withdraw").length).toBe(1);
    expect((textButtons(g, "Approve")[0] as HTMLButtonElement).disabled).toBe(false);
  });

  it("S-Q-OWN (10 AC-8): the note that they can decide it, with Approve, Reject and Withdraw", async () => {
    const own = queued(5, { requested_by: SUPER_A.user_id, requester_name: SUPER_A.full_name });
    page({ rows: [SAME, own] });
    await waitFor(() => expect(textOf(cardFor(R(own).ref).card)).toContain("This is your request. You can decide it yourself."));
    const g = actions(cardFor(R(own).ref));
    expect(within(g).getAllByRole("button").map(textOf)).toEqual(["Approve", "Reject", "Withdraw"]);
    expect((textButtons(g, "Approve")[0] as HTMLButtonElement).disabled).toBe(false);
    expect(textOf(cardFor(R(SAME).ref).card)).not.toContain("This is your request.");
  });

  it("their own request whose date has passed: Approve disabled, and \"you can ask again\" (10 AC-8)", async () => {
    const own = queued(6, { requested_by: SUPER_A.user_id, requester_name: SUPER_A.full_name, extend_until: today });
    page({ rows: [own] });
    await waitFor(() => expect(textOf(cardFor(R(own).ref).card)).toContain(
      `The date asked for (${fmtDate(today)}) has passed, so approving it would change nothing. Reject it with a reason; you can ask again.`));
    const g = actions(cardFor(R(own).ref));
    expect((textButtons(g, "Approve")[0] as HTMLButtonElement).disabled).toBe(true);
    expect((textButtons(g, "Reject")[0] as HTMLButtonElement).disabled).toBe(false);
  });

  for (const [label, until] of [["today", today], ["yesterday", addDays(today, -1)]] as const) {
    it(`S-Q-DATE-PASSED (${label}): Approve disabled with the note; Reject still works; no "days from today" (D9)`, async () => {
      const passed = queued(6, { extend_until: until });
      page({ rows: [passed] });
      const note = `The date asked for (${fmtDate(until)}) has passed, so approving it would change nothing. Reject it with a reason; ${STAFF.full_name} can ask again.`;
      await waitFor(() => expect(textOf(cardFor(R(passed).ref).card)).toContain(note));
      const c = cardFor(R(passed).ref);
      expect((textButtons(actions(c), "Approve")[0] as HTMLButtonElement).disabled).toBe(true);
      expect((textButtons(actions(c), "Reject")[0] as HTMLButtonElement).disabled).toBe(false);
      expect(textOf(c.card)).toContain(`More time until ${fmtDate(until)}`);
      expect(textOf(c.card)).not.toMatch(/days? from today/);
    });
  }

  it("a price exception shows the commercial effect (C4) instead of \"More time until\"", async () => {
    const price = queued(7, {
      type: "price_exception", extend_until: null, target_type: "proposal_version", target_version: 1,
      terms: { lines: [{ service: "E2E Hot Desk", location: "E2E Centre", per: "seat", period: "month", quantity: 6, tariff_paise: 400000, requested_paise: 350000 }] },
    });
    page({ rows: [price] });
    const c = await waitFor(() => cardFor(R(price).ref));
    expect(textOf(c.heading)).toContain("Price exception");
    expect(textOf(c.card)).toContain("₹500 less per seat a month · 12.5% below tariff · ₹3,000 less a month across 6 seats");
    expect(textOf(c.card)).not.toContain("More time until");
  });

  it("dates are in <time dateTime=…> (AC-U7): the sent date-time and the date asked for", async () => {
    page({ rows: [SAME] });
    const c = await waitFor(() => cardFor(R(SAME).ref));
    const times = Array.from(c.card.querySelectorAll("time"));
    for (const t of times) expect(Number.isNaN(Date.parse(t.getAttribute("datetime") ?? "")), t.outerHTML).toBe(false);
    const sent = times.filter((t) => Date.parse(t.getAttribute("datetime")!) === Date.parse(String(SAME.requested_at)));
    expect(sent.map(textOf)).toContain(fmtDateTime(String(SAME.requested_at)));
    const until = times.filter((t) => (t.getAttribute("datetime") ?? "").slice(0, 10) === String(SAME.extend_until));
    expect(until.map(textOf)).toContain(fmtDate(String(SAME.extend_until)));
  });

  it("trim c: a card says nothing about why the lead is flagged or earlier extensions", async () => {
    page({ rows: [SAME, LATE] });
    await waitFor(() => expect(cards().length).toBe(2));
    for (const c of cards()) {
      const t = textOf(c.card);
      for (const absent of ["attempts without a reply", "No reply for", "Extended", "extensions before"]) expect(t, absent).not.toContain(absent);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe("Decided (AC-20, C1)", () => {
  const D_APPROVED = decidedRow(11, "approved", "2026-12-08T06:00:00+00:00", { lead_ref: "LD-06311", lead_contact_name: "E2E Decided Contact 11", decision_working_days: 2 });
  const D_REJECTED = decidedRow(12, "rejected", "2026-12-07T06:00:00+00:00", { lead_ref: "LD-06312", lead_contact_name: "E2E Decided Contact 12", decision_working_days: 1 });
  const D_WITHDRAWN = decidedRow(13, "withdrawn", "2026-12-06T06:00:00+00:00", { lead_ref: "LD-06313", lead_contact_name: "E2E Decided Contact 13",
    decided_by: STAFF.user_id, decider_name: STAFF.full_name, decision_working_days: 3 });
  const D_WON = decidedRow(14, "no_longer_needed", "2026-12-05T06:00:00+00:00", { lead_ref: "LD-06314", lead_contact_name: "E2E Decided Contact 14",
    decided_by: null, decider_name: null, closed_because: "won", decision_working_days: 1 });

  async function showDecided(rows: FakeRow[]) {
    const view = page({ rows });
    const decided = await waitFor(() => within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: "Decided" }));
    await act(async () => { fireEvent.click(decided); });
    return view;
  }

  it("asks for the last 50, newest decision first, with no offset and no \"Show more\"", async () => {
    const { fake } = await showDecided([D_WON, D_APPROVED, queued(1), D_WITHDRAWN, D_REJECTED]);
    await waitFor(() => expect(textOf(document.body)).toContain("E2E decision 11"));
    const history = fake.to("approval_overview").filter((r) => r.params.some(([k, v]) => k === "status" && v === "neq.waiting"));
    expect(history.length).toBeGreaterThan(0);
    for (const r of history) {
      expect(r.params).toContainEqual(["limit", "50"]);
      expect(r.params).toContainEqual(["order", "decided_at.desc,id.asc"]);
      expect(r.params.map(([k]) => k)).not.toContain("offset");
    }
    expect(screen.queryByRole("button", { name: /show more/i })).toBeNull();
    expect(within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: "Decided" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("each row: status, type, lead link, requester and sent date, who acted and when, the reason, \"Decided after …\"; no actions", async () => {
    await showDecided([D_WON, D_APPROVED, D_WITHDRAWN, D_REJECTED]);
    await waitFor(() => expect(textOf(document.body)).toContain("E2E decision 14"));
    const t = textOf(document.body);
    // newest decision first
    const at = (s: string) => t.indexOf(s);
    expect(at("E2E decision 11")).toBeLessThan(at("E2E decision 12"));
    expect(at("E2E decision 12")).toBeLessThan(at("E2E decision 13"));
    expect(at("E2E decision 13")).toBeLessThan(at("E2E decision 14"));
    expect(t).toContain(`Asked by ${STAFF.full_name} · ${fmtDate(String(D_APPROVED.requested_at))}`);
    expect(t).toContain(`Approved by ${SUPER_B.full_name} · ${fmtDateTime(String(D_APPROVED.decided_at))}`);
    expect(t).toContain(`Rejected by ${SUPER_B.full_name} · ${fmtDateTime(String(D_REJECTED.decided_at))}`);
    expect(t).toContain(`Withdrawn by ${STAFF.full_name} · ${fmtDateTime(String(D_WITHDRAWN.decided_at))}`);
    expect(t).toContain("No longer needed: the lead was won");
    expect(t).toContain("Decided after 2 working days");
    expect(t).toContain("Decided after 1 working day");
    expect(t).toContain("Decided after 3 working days");
    for (const word of ["Approved", "Rejected", "Withdrawn", "No longer needed"]) {
      expect(screen.getAllByText(word).filter(outsideDialogs).length, word).toBe(1);
    }
    expect(screen.getAllByText("Lead extension").length).toBeGreaterThanOrEqual(4);
    const links = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).toContain(`/leads/${String(D_APPROVED.lead_id)}`);
    for (const label of ["Approve", "Reject", "Withdraw"]) expect(textButtons(document.body, label), label).toEqual([]);
    expect(cards()).toEqual([]);
  });

  it("S-Q-EMPTY-DECIDED: \"No decisions yet\" with its body", async () => {
    await showDecided([queued(1)]);
    await screen.findByText("No decisions yet");
    expect(textOf(document.body)).toContain("Approved, rejected and withdrawn requests are kept here.");
  });
});

// ---------------------------------------------------------------------------------------------
describe("decision sheet (C3; AC-U1, AC-U4, AC-U8)", () => {
  const ROW = queued(1, { reason: "E2E they are waiting for budget sign-off", lead_company: "" });

  it("Approve: title, summary, the labelled reason with hint and placeholder, Cancel and Approve", async () => {
    page({ rows: [ROW] });
    const { sheet, reason } = await openDecision(R(ROW).ref, "Approve");
    const t = textOf(sheet);
    expect(t).toContain("Lead extension");
    expect(t).toContain("E2E Queue Contact 1");
    expect(t).toContain(R(ROW).ref);
    expect(t).toContain(`More time until ${fmtDate(String(ROW.extend_until))}`);
    expect(t).toContain(`Asked by ${STAFF.full_name}`);
    expect(t).toContain('"E2E they are waiting for budget sign-off"');
    expect(reason.tagName).toBe("TEXTAREA");
    expect(reason.placeholder).toBe("e.g. Budget sign-off is real; worth two more weeks");
    expect(t).toContain("Shown on the lead and kept in the audit log.");
    for (const label of Array.from(sheet.querySelectorAll("label"))) {
      expect(label.querySelectorAll("input, select, textarea, button").length).toBeLessThanOrEqual(1);
    }
    expect(textButtons(sheet, "Cancel").length).toBe(1);
    expect(textButtons(sheet, "Approve").length).toBe(1);
  });

  it("Reject: the reason's label, hint naming the requester, placeholder, and the Reject button", async () => {
    page({ rows: [ROW] });
    const { sheet, reason } = await openDecision(R(ROW).ref, "Reject");
    expect(reason.placeholder).toBe("e.g. No reply in 6 weeks; close it and set a check-back date");
    expect(textOf(sheet)).toContain(`${STAFF.full_name} sees this on the lead page.`);
    expect(textButtons(sheet, "Reject").length).toBe(1);
  });

  for (const decision of ["Approve", "Reject"] as const) {
    it(`${decision} stays disabled, with "Add a reason to ${decision.toLowerCase()}." shown, until the reason has 3 characters (AC-U8)`, async () => {
      page({ rows: [ROW] });
      const { sheet, reason, submit } = await openDecision(R(ROW).ref, decision);
      const hint = `Add a reason to ${decision.toLowerCase()}.`;
      expect(submit()!.disabled).toBe(true);
      expect(textOf(sheet)).toContain(hint);
      fireEvent.change(reason, { target: { value: "ok" } });
      expect(submit()!.disabled).toBe(true);
      fireEvent.change(reason, { target: { value: "  ok  " } });
      expect(submit()!.disabled).toBe(true);
      fireEvent.change(reason, { target: { value: "ok!" } });
      expect(submit()!.disabled).toBe(false);
      expect(textOf(sheet)).not.toContain(hint);
    });
  }

  it("Enter in the reason adds a new line and sends nothing (AC-U4)", async () => {
    const { fake } = page({ rows: [ROW] });
    const { reason, submit } = await openDecision(R(ROW).ref, "Approve");
    fireEvent.change(reason, { target: { value: "E2E line one" } });
    fireEvent.keyDown(reason, { key: "Enter", code: "Enter" });
    fireEvent.keyPress(reason, { key: "Enter", code: "Enter", charCode: 13 });
    fireEvent.change(reason, { target: { value: "E2E line one\nline two" } });
    await settle();
    expect(rpcCalls(fake, "decide_approval")).toEqual([]);
    expect(screen.getByRole("dialog", { name: "Approve request" })).toBeTruthy();
    await act(async () => { fireEvent.click(submit()!); });
    await waitFor(() => expect(rpcCalls(fake, "decide_approval").length).toBe(1));
    expect(rpcCalls(fake, "decide_approval")[0].body).toEqual({ p_request: R(ROW).id, p_decision: "approved", p_reason: "E2E line one\nline two" });
  });

  it("Cancel closes the sheet, keeps the card, and focus goes back to the card's Approve", async () => {
    page({ rows: [ROW] });
    const { sheet, card } = await openDecision(R(ROW).ref, "Approve");
    fireEvent.click(textButtons(sheet, "Cancel")[0]);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Approve request" })).toBeNull());
    expect(cardFor(R(ROW).ref).card).toBe(card.card);
    expect(document.activeElement).toBe(textButtons(actions(card), "Approve")[0]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("decision outcomes (C3 S-DEC-*; AC-6, AC-7, AC-8 on screen; AC-U5; D14)", () => {
  const ROW = queued(1, { reason: "E2E they are waiting for budget sign-off", lead_company: "" });
  const NEXT = queued(2);

  it("S-DEC-SUCCESS approve: fresh check, the request sent, the sheet closes, the card leaves Waiting, the toast", async () => {
    const { fake, fresh } = page({ rows: [ROW, NEXT] });
    await decide(R(ROW).ref, "Approve", "E2E budget sign-off is real");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Approve request" })).toBeNull());
    expect(rpcCalls(fake, "decide_approval").map((r) => r.body)).toEqual([{ p_request: R(ROW).id, p_decision: "approved", p_reason: "E2E budget sign-off is real" }]);
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(fresh.mock.calls[0][0]?.force).toBeFalsy();
    expect(cards().map((c) => textOf(c.heading).match(/LD-\d+/)?.[0])).toEqual([R(NEXT).ref]);
    await waitFor(() => expect(textOf(document.body)).toContain(`Approved. E2E Queue Contact 1 isn't flagged until ${fmtDate(String(ROW.extend_until))}.`));
  });

  it("S-DEC-SUCCESS reject: p_decision rejected and \"Rejected. {requester} will see your reason on the lead.\"", async () => {
    const { fake } = page({ rows: [ROW, NEXT] });
    await decide(R(ROW).ref, "Reject", "E2E no reply in six weeks");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Reject request" })).toBeNull());
    expect(rpcCalls(fake, "decide_approval").map((r) => r.body)).toEqual([{ p_request: R(ROW).id, p_decision: "rejected", p_reason: "E2E no reply in six weeks" }]);
    expect(cards().length).toBe(1);
    await waitFor(() => expect(textOf(document.body)).toContain(`Rejected. ${STAFF.full_name} will see your reason on the lead.`));
  });

  it("their own request (10 AC-8): approved and rejected like any other, in words that speak to them", async () => {
    const own = queued(3, { requested_by: SUPER_A.user_id, requester_name: SUPER_A.full_name });
    const second = queued(4, { requested_by: SUPER_A.user_id, requester_name: SUPER_A.full_name });
    const { fake } = page({ rows: [own, second] });
    await decide(R(own).ref, "Approve", "E2E my own call");
    await waitFor(() => expect(textOf(document.body)).toContain(`Approved. E2E Queue Contact 3 isn't flagged until ${fmtDate(String(own.extend_until))}.`));
    const { sheet } = await openDecision(R(second).ref, "Reject");
    expect(textOf(sheet)).toContain("Shown on the lead and kept in the audit log.");
    expect(textOf(sheet)).not.toContain("sees this on");
    fireEvent.click(textButtons(sheet, "Cancel")[0]);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Reject request" })).toBeNull());
    await decide(R(second).ref, "Reject", "E2E not worth it");
    await waitFor(() => expect(textOf(document.body)).toContain("Rejected. Your reason is kept on the lead."));
    expect(rpcCalls(fake, "decide_approval").map((r) => r.body)).toEqual([
      { p_request: R(own).id, p_decision: "approved", p_reason: "E2E my own call" },
      { p_request: R(second).id, p_decision: "rejected", p_reason: "E2E not worth it" }]);
  });

  it("S-DEC-SAVING: the reason is read-only and the button busy while the decision is on its way", async () => {
    let answer: (a: FakeAnswer) => void = () => {};
    page({ rows: [ROW], rpc: () => new Promise<FakeAnswer>((r) => { answer = r; }) });
    const { reason, submit } = await decide(R(ROW).ref, "Approve");
    await waitFor(() => expect(reason.readOnly).toBe(true));
    expect(submit()!.disabled).toBe(true);
    await act(async () => { answer({ status: 200, body: null }); });
  });

  const final: [string, string, string, boolean][] = [
    ["S-DEC-ALREADY-DECIDED", "approval_already_decided",
      `${SUPER_B.full_name} already approved this request at 9 Dec 2026, 4:10 pm: "E2E worth two more weeks". Nothing was changed.`, true],
    ["S-DEC-ALREADY-CLOSED (withdrawn)", "approval_already_closed",
      `This request was withdrawn by ${STAFF.full_name} at 9 Dec 2026, 4:10 pm. Nothing was changed.`, true],
    ["S-DEC-ALREADY-CLOSED (no longer needed)", "approval_already_closed",
      "This request closed because the lead was won. Nothing was changed.", true],
  ];
  for (const [state, hint, message, leaves] of final) {
    it(`${state}: the server's message in role="alert" in place of the field, without taking focus; footer "Close"`, async () => {
      page({ rows: [ROW, NEXT], rpc: () => refuse(message, hint) });
      const { sheet } = await decide(R(ROW).ref, "Approve");
      const alert = await within(sheet).findByRole("alert");
      expect(textOf(alert)).toContain(message);
      expect(alert.contains(document.activeElement)).toBe(false);
      expect(fieldIn(sheet, "Reason for approving")).toBeNull();
      expect(textButtons(sheet, "Approve")).toEqual([]);
      expect(textButtons(sheet, "Cancel")).toEqual([]);
      expect(textButtons(sheet, "Close").length).toBe(1);
    });

    it(`${state}: "Close" refreshes the approvals and closes; the card ${leaves ? "leaves Waiting" : "stays"}`, async () => {
      const view = page({ rows: [ROW, NEXT], rpc: () => refuse(message, hint) });
      const spy = vi.spyOn(view.client, "invalidateQueries");
      const { sheet } = await decide(R(ROW).ref, "Approve");
      await within(sheet).findByRole("alert");
      await act(async () => { fireEvent.click(textButtons(sheet, "Close")[0]); });
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Approve request" })).toBeNull());
      const keys = spy.mock.calls.map((c) => (c[0] as { queryKey?: unknown[] } | undefined)?.queryKey?.[0]);
      expect(keys).toContain("approvals");
      await settle();
      const refs = cards().map((c) => textOf(c.heading).match(/LD-\d+/)?.[0]);
      expect(refs).toEqual(leaves ? [R(NEXT).ref] : [R(ROW).ref, R(NEXT).ref]);
    });
  }

  it("S-DEC-STALE-CODE: code_not_fresh forces one new code and retries once; a second refusal shows the expiry text, reason kept", async () => {
    const { fake, fresh } = page({ rows: [ROW], rpc: () => refuse("Enter your authenticator code again to continue.", "code_not_fresh") });
    const { sheet, reason, submit } = await decide(R(ROW).ref, "Approve", "E2E budget sign-off is real");
    await waitFor(() => expect(textOf(sheet)).toContain("Your authenticator check expired. Press Approve again to enter a new code."));
    expect(rpcCalls(fake, "decide_approval").length).toBe(2);
    expect(fresh.mock.calls.filter((c) => c[0]?.force === true).length).toBe(1);
    expect(fresh.mock.calls.filter((c) => c[0]?.force === true)[0][0]).toEqual({ force: true });
    expect(fresh).toHaveBeenCalledTimes(2);
    expect(reason.value).toBe("E2E budget sign-off is real");
    expect(submit()).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Approve request" })).toBe(sheet);
  });

  it("S-DEC-STALE-CODE on Reject: \"Press Reject again\"", async () => {
    page({ rows: [ROW], rpc: () => refuse("Enter your authenticator code again to continue.", "code_not_fresh") });
    const { sheet } = await decide(R(ROW).ref, "Reject", "E2E no reply in six weeks");
    await waitFor(() => expect(textOf(sheet)).toContain("Your authenticator check expired. Press Reject again to enter a new code."));
  });

  it("S-DEC-STALE-CODE, then the new code works: saved once more, the sheet closes", async () => {
    let n = 0;
    const { fake, fresh } = page({ rows: [ROW, NEXT], rpc: () => (n++ === 0 ? refuse("Enter your authenticator code again to continue.", "code_not_fresh") : { status: 200, body: null }) });
    await decide(R(ROW).ref, "Approve");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Approve request" })).toBeNull());
    expect(rpcCalls(fake, "decide_approval").length).toBe(2);
    expect(fresh.mock.calls.filter((c) => c[0]?.force === true).length).toBe(1);
    expect(cards().length).toBe(1);
  });

  it("S-DEC-CODE-CANCELLED: cancelling \"Confirm it's you\" leaves the sheet open, reason kept, no error, nothing sent", async () => {
    const { fake } = page({ rows: [ROW], fresh: async () => { throw new Error("Cancelled."); } });
    const { sheet, reason, submit } = await decide(R(ROW).ref, "Approve", "E2E budget sign-off is real");
    await waitFor(() => expect(submit()!.disabled).toBe(false));
    await settle();
    expect(rpcCalls(fake, "decide_approval")).toEqual([]);
    expect(reason.value).toBe("E2E budget sign-off is real");
    expect(within(sheet).queryByRole("alert")).toBeNull();
    expect(textOf(sheet)).not.toContain("Cancelled.");
    expect(textOf(sheet)).not.toContain("Couldn't save the decision.");
  });

  it("any other refusal: the server's message, reason kept, Approve still there", async () => {
    const message = `The date asked for (${fmtDate(String(ROW.extend_until))}) has passed, so approving it would change nothing. Reject it with a reason; ${STAFF.full_name} can ask again.`;
    page({ rows: [ROW], rpc: () => refuse(message, "date_passed") });
    const { sheet, reason, submit } = await decide(R(ROW).ref, "Approve");
    await waitFor(() => expect(textOf(sheet)).toContain(message));
    expect(reason.value).toBe("E2E budget sign-off is real");
    expect(submit()).toBeTruthy();
  });

  it("S-DEC-ERROR (no hint): \"Couldn't save the decision. Check your connection and try again.\", reason kept", async () => {
    page({ rows: [ROW], rpc: () => refuse("E2E something unexpected happened", null) });
    const { sheet, reason, submit } = await decide(R(ROW).ref, "Approve");
    await waitFor(() => expect(textOf(sheet)).toContain("Couldn't save the decision. Check your connection and try again."));
    expect(reason.value).toBe("E2E budget sign-off is real");
    expect(submit()).toBeTruthy();
    expect(cards().length).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------
describe("focus after a decision or withdraw (AC-U3, D8)", () => {
  const A = queued(1), B = queued(2), C = queued(3);
  const heading = (row: FakeRow) => cardFor(R(row).ref).heading;

  it("deciding the middle card: focus on the card now at its place (the next one)", async () => {
    page({ rows: [A, B, C] });
    await decide(R(B).ref, "Approve");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(heading(C)));
    expect(cards().length).toBe(2);
  });

  it("deciding the last card: focus on the last waiting card", async () => {
    page({ rows: [A, B, C] });
    await decide(R(C).ref, "Reject", "E2E no reply in six weeks");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(heading(B)));
  });

  it("deciding the only card: focus on the page's h1 \"Approvals\"", async () => {
    page({ rows: [A] });
    await decide(R(A).ref, "Approve");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Approvals" })));
    expect(cards()).toEqual([]);
  });

  it("closing S-DEC-ALREADY-DECIDED: the card leaves and focus goes to the next card", async () => {
    page({ rows: [A, B], rpc: () => refuse(`${SUPER_B.full_name} already rejected this request at 9 Dec 2026, 4:10 pm: "E2E no". Nothing was changed.`, "approval_already_decided") });
    const { sheet } = await decide(R(A).ref, "Approve");
    await within(sheet).findByRole("alert");
    await act(async () => { fireEvent.click(textButtons(sheet, "Close")[0]); });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(heading(B)));
  });

  it("Withdraw from a card: the A4 sheet, the request withdrawn, the card leaves, focus on the next card, the toast", async () => {
    const { fake } = page({ rows: [A, B] });
    const a = await waitFor(() => cardFor(R(A).ref));
    press(textButtons(actions(a), "Withdraw")[0]);
    const sheet = await screen.findByRole("dialog", { name: "Withdraw request" });
    fireEvent.change(field(sheet, "Why you're withdrawing"), { target: { value: "E2E they replied" } });
    await act(async () => { fireEvent.click(within(sheet).getByRole("button", { name: "Withdraw request" })); });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(rpcCalls(fake, "withdraw_approval").map((r) => r.body)).toEqual([{ p_request: R(A).id, p_reason: "E2E they replied" }]);
    await waitFor(() => expect(document.activeElement).toBe(heading(B)));
    expect(cards().length).toBe(1);
    await waitFor(() => expect(textOf(document.body)).toContain("Request withdrawn"));
  });
});

// ---------------------------------------------------------------------------------------------
// 05 (spec 05 AC map "Approvals queue (§9)", ux §9.1–§9.4; plan 05 step 3a, against step 3b). Tester-owned.
// Red until 3b. Requests on proposal versions: the target is the proposal (target_id) and its version
// (target_version); the ref comes from one proposals read per page. The cases above are unchanged (P9 only).
describe("proposal requests (05)", () => {
  const P1 = uid(6531);
  const P2 = uid(6532);
  const LINES = [
    { service: "E2E Hot Desk", location: "E2E Centre", per: "seat", period: "month", quantity: 6, tariff_paise: 400000, requested_paise: 350000 },
    { service: "E2E Private Cabin", location: "E2E Centre", per: "cabin", period: "month", quantity: 1, tariff_paise: 1260000, requested_paise: 1260000 },
  ];
  const onProposal = (n: number, proposal: string, version: number, over: Partial<FakeRow> = {}) => queued(n, {
    type: "price_exception", extend_until: null, target_type: "proposal_version", target_id: proposal, target_version: version,
    terms: { lines: LINES }, ...over,
  });
  const W1 = onProposal(31, P1, 1);
  const W2 = onProposal(32, P2, 2, { type: "deposit_change", terms: { deposit: { tariff_paise: 2400000, requested_paise: 1200000 } } });
  const LINK1 = "Proposal PR-00031, version 1";

  function proposalsPage(rows: FakeRow[], rpc: Rpc = ok) {
    const fake = fakePostgrest({
      url: SUPABASE_URL,
      tables: {
        approval_overview: rows, staff_users: PEOPLE as unknown as FakeRow[], settings: [],
        proposals: [{ id: P1, ref: "PR-00031", lead_id: uid(6331) }, { id: P2, ref: "PR-00032", lead_id: uid(6332) }],
      },
      rpc,
    });
    vi.stubGlobal("fetch", fake.fetch);
    const fresh = vi.fn<EnsureFresh>(async () => {});
    renderSignedIn(<FreshCtx.Provider value={fresh}><ApprovalsPage /></FreshCtx.Provider>, { me: SUPER_A, path: "/approvals" });
    return fake;
  }
  async function showDecided(rows: FakeRow[]) {
    proposalsPage(rows);
    const decided = await waitFor(() => within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: "Decided" }));
    await act(async () => { fireEvent.click(decided); });
  }

  it("one proposals?id=in.(…)&select=id,ref read for the page's proposal requests", async () => {
    const fake = proposalsPage([W1, W2, queued(1)]);
    await waitFor(() => expect(cards().length).toBe(3));
    await settle();
    expect(fake.to("proposals").length).toBe(1);
    const params = Object.fromEntries(fake.to("proposals")[0].params);
    expect(params.select).toBe("id,ref");
    expect(String(params.id).replace(/^in\.\((.*)\)$/, "$1").split(",").sort()).toEqual([P1, P2].sort());
  });

  it('the card: "Proposal {ref}, version {n}" under the heading, linked to /proposals/{id}/versions/{n}', async () => {
    proposalsPage([W1, W2]);
    const c = await waitFor(() => cardFor(R(W1).ref));
    const link = await within(c.card).findByRole("link", { name: LINK1 });
    expect(link.getAttribute("href")).toBe(`/proposals/${P1}/versions/1`);
    expect(c.heading.contains(link)).toBe(false);
    const c2 = cardFor(R(W2).ref);
    expect(within(c2.card).getByRole("link", { name: "Proposal PR-00032, version 2" }).getAttribute("href")).toBe(`/proposals/${P2}/versions/2`);
  });

  it("the decision sheet's summary carries the same line", async () => {
    proposalsPage([W1]);
    const { sheet } = await openDecision(R(W1).ref, "Approve");
    expect((await within(sheet).findByRole("link", { name: LINK1 })).getAttribute("href")).toBe(`/proposals/${P1}/versions/1`);
  });

  it("a Decided row carries the same line", async () => {
    await showDecided([decidedRow(33, "approved", "2026-12-08T06:00:00+00:00", { type: "price_exception", extend_until: null,
      target_type: "proposal_version", target_id: P1, target_version: 1, terms: { lines: LINES } })]);
    expect((await screen.findByRole("link", { name: LINK1 })).getAttribute("href")).toBe(`/proposals/${P1}/versions/1`);
  });

  it("C4 for a combined request: every price row, the Overall line, the deposit row, then the notice row", async () => {
    const combined = onProposal(34, P1, 1, { terms: { lines: LINES,
      deposit: { tariff_paise: 2400000, requested_paise: 1200000 }, notice: { tariff_months: 2, requested_months: 1 } } });
    proposalsPage([combined]);
    const c = await waitFor(() => cardFor(R(combined).ref));
    const t = textOf(c.card);
    const at = (s: string) => { const i = t.indexOf(s); expect(i, s).toBeGreaterThanOrEqual(0); return i; };
    const order = [at("E2E Hot Desk at E2E Centre"), at("E2E Private Cabin at E2E Centre"), at("Overall: ₹3,000 less a month than tariff"),
      at("Deposit: Tariff ₹24,000"), at("Notice: Tariff 2 months")];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("§9.3 Approve: the placeholder for a commercial request, the hint unchanged, and the toast naming the proposal", async () => {
    proposalsPage([W1]);
    const { sheet, reason } = await openDecision(R(W1).ref, "Approve");
    expect(reason.placeholder).toBe("e.g. 12 seats for 11 months is worth the discount");
    expect(textOf(sheet)).toContain("Shown on the lead and kept in the audit log.");
    fireEvent.change(reason, { target: { value: "E2E worth it for two years" } });
    await act(async () => { fireEvent.click(textButtons(sheet, "Approve")[0]); });
    await waitFor(() => expect(textOf(document.body)).toContain(`Approved. ${STAFF.full_name} can now send proposal PR-00031, version 1.`));
  });

  it("a super admin's own proposal request (10 AC-8): \"You can now send\", and a rejection keeps the reason on the proposal", async () => {
    const own = { requested_by: SUPER_A.user_id, requester_name: SUPER_A.full_name };
    proposalsPage([{ ...W1, ...own }]);
    await screen.findByRole("link", { name: LINK1 });
    await decide(R(W1).ref, "Approve", "E2E my own call");
    await waitFor(() => expect(textOf(document.body)).toContain("Approved. You can now send proposal PR-00031, version 1."));
    cleanup();
    proposalsPage([{ ...W1, ...own }]);
    await decide(R(W1).ref, "Reject", "E2E not worth it");
    await waitFor(() => expect(textOf(document.body)).toContain("Rejected. Your reason is kept on the proposal."));
  });

  it("§9.3 Reject: the placeholder, the hint naming the proposal, and the toast", async () => {
    proposalsPage([W1]);
    const { sheet, reason } = await openDecision(R(W1).ref, "Reject");
    expect(reason.placeholder).toBe("e.g. Too far below tariff; offer ₹3,800 a seat instead");
    expect(textOf(sheet)).toContain(`${STAFF.full_name} sees this on the proposal and the lead.`);
    fireEvent.change(reason, { target: { value: "E2E too far below tariff" } });
    await act(async () => { fireEvent.click(textButtons(sheet, "Reject")[0]); });
    await waitFor(() => expect(textOf(document.body)).toContain(`Rejected. ${STAFF.full_name} will see your reason on the proposal.`));
  });

  it('§9.4 a voided approval in Decided: "Voided", the proposal line, "Approved by … · {date-time}", the reason, then "Voided {date-time}: {void reason}"', async () => {
    const voided = decidedRow(35, "approved", "2026-12-03T09:00:00+00:00", { status: "voided", type: "price_exception", extend_until: null,
      target_type: "proposal_version", target_id: P1, target_version: 1, terms: { lines: LINES }, decision_reason: "E2E worth it",
      voided_at: "2026-12-03T10:40:00+00:00", void_reason: "Version 2 changed the prices or terms" });
    await showDecided([voided]);
    await waitFor(() => expect(textOf(document.body)).toContain("E2E worth it"));
    const t = textOf(document.body);
    const approved = `Approved by ${SUPER_B.full_name} · ${fmtDateTime("2026-12-03T09:00:00+00:00")}`;
    const voidLine = `Voided ${fmtDateTime("2026-12-03T10:40:00+00:00")}: Version 2 changed the prices or terms`;
    expect(t).toContain(voidLine);
    expect(t).toContain(approved);
    expect(screen.getByRole("link", { name: LINK1 }).getAttribute("href")).toBe(`/proposals/${P1}/versions/1`);
    expect(t.indexOf(approved)).toBeLessThan(t.indexOf("E2E worth it"));
    expect(t.indexOf("E2E worth it")).toBeLessThan(t.indexOf(voidLine));
    expect(screen.getAllByText("Voided").filter(outsideDialogs).length).toBe(1);
  });
});

describe("an onboarding exception (17 FR-6)", () => {
  const C = uid(14001), ENT = uid(14101), K = uid(14201);
  const row = (over: Partial<FakeRow> = {}) => approvalRow(1, { type: "kyc_exception", lead_id: null, lead_ref: null, lead_contact_name: null, lead_company: null, lead_stage: null, lead_owner_id: null, lead_owner_name: null, target_type: "customer", target_id: C, extend_until: null,
    reason: "E2E on its way", terms: { items: [{ entity_id: ENT, contact_id: K, item: "signatory_id", reason: "E2E lost it", responsible_id: STAFF_TWO.user_id, due_on: "2027-01-20" }, { entity_id: ENT, contact_id: null, item: "entity_pan", reason: "E2E applied", responsible_id: STAFF.user_id, due_on: "2027-01-25" }] }, ...over });
  const open = (rows: FakeRow[], rpc: Rpc = ok, fail = "") => {
    const fake = fakePostgrest({ url: SUPABASE_URL, rpc, fail: (r) => (r.path === `/rest/v1/${fail}` ? { status: 500, body: { message: "E2E down" } } : undefined),
      tables: { approval_overview: rows, staff_users: PEOPLE as unknown as FakeRow[], settings: [], customers: [{ id: C, name: "E2E Zeta Works", customer_no: null }], customer_contacts: [{ id: K, name: "E2E Zeta Person" }],
        legal_entities: [{ id: ENT, legal_name: "E2E Zeta Private Limited", trade_name: "", proposed_name: "" }] } });
    vi.stubGlobal("fetch", fake.fetch);
    renderSignedIn(<FreshCtx.Provider value={async () => {}}><ApprovalsPage /></FreshCtx.Provider>, { me: SUPER_A, path: "/approvals" });
    return fake;
  };
  const shown = async () => (await screen.findByRole("heading", { name: /Onboarding exception/ })).closest("section") as HTMLElement;

  it("names the customer, and each missing item with its reason, person and date", async () => {
    open([row()]);
    const c = await shown();
    await waitFor(() => expect(within(c).getByRole("link", { name: "E2E Zeta Works" }).getAttribute("href")).toBe(`/customers/${C}`));
    await waitFor(() => expect(within(c).getAllByRole("listitem").map(textOf)).toEqual([
      `Signatory's ID of E2E Zeta PersonE2E lost it${STAFF_TWO.full_name}, by ${fmtDate("2027-01-20")}`, `Company PANE2E applied${STAFF.full_name}, by ${fmtDate("2027-01-25")}`]));
    expect(textOf(c)).toContain("Approving gives this customer its number before these are checked.");
    expect(textOf(c), "each item has its own reason, so they aren't repeated together").not.toContain("E2E on its way");
    expect(textOf(c)).not.toMatch(/tariff|undefined|null/i);
  });
  it("approving says what it does, and a changed checklist is refused in the database's words", async () => {
    const fake = open([row()], () => refuse("The checklist has changed. Ask for a new exception.", "checklist_changed"));
    await waitFor(async () => within(await shown()).getByRole("link", { name: "E2E Zeta Works" }));
    fireEvent.click(within(await shown()).getByRole("button", { name: "Approve" }));
    const d = within(screen.getByRole("dialog"));
    d.getByText("E2E Zeta Works"); d.getByText(/gives this customer its number/);
    fireEvent.change(d.getByRole("textbox", { name: /^Reason/ }), { target: { value: "E2E fine" } });
    fireEvent.click(d.getByRole("button", { name: "Approve" }));
    await d.findByText("The checklist has changed. Ask for a new exception.");
    expect(rpcCalls(fake, "decide_approval").map((r) => r.body)).toEqual([{ p_request: uid(7001), p_decision: "approved", p_reason: "E2E fine" }]);
  });
  it("approved and rejected each say what happens next", async () => {
    for (const [button, words] of [["Approve", "Approved. E2E Zeta Works has its customer number now."], ["Reject", `Rejected. ${STAFF.full_name} will see your reason on the customer.`]]) {
      open([row()]);
      await waitFor(async () => within(await shown()).getByRole("link", { name: "E2E Zeta Works" }));
      fireEvent.click(within(await shown()).getByRole("button", { name: button }));
      const d = within(screen.getByRole("dialog"));
      fireEvent.change(d.getByRole("textbox", { name: /^Reason/ }), { target: { value: "E2E reason" } });
      fireEvent.click(d.getByRole("button", { name: button }));
      await screen.findByText(words);
      cleanup();
    }
  });
  it("a closed one says why, never about a lead", async () => {
    open([decidedRow(2, "no_longer_needed", "2026-12-30T05:00:00+00:00", { ...row(), id: uid(7002), decision: "no_longer_needed", status: "no_longer_needed", decision_reason: "The customer was closed", closed_because: "lost" })]);
    fireEvent.click(await screen.findByRole("button", { name: "Decided" }));
    const li = (await screen.findByText(/No longer needed: the customer was closed/)).closest("li") as HTMLElement;
    expect(textOf(li)).not.toContain("the lead");
    await waitFor(() => within(li).getByRole("link", { name: "E2E Zeta Works" }));
  });
  it("when the names can't be read it can still be decided", async () => {
    open([row()], ok, "customers");
    const c = await shown();
    await waitFor(() => expect(within(c).getByRole("link", { name: "Open the customer" }).getAttribute("href")).toBe(`/customers/${C}`));
    within(c).getByRole("button", { name: "Approve" });
  });
});
