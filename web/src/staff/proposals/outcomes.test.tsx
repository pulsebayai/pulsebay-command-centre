// Proposal outcomes (feature 05b; spec 05b AC-1 to AC-10, AC-13 to AC-15; 05's ux §6.2, §7.2-§7.5). Rendered as the
// proposal page on the fake PostgREST, so every case goes through the page's own buttons. The lead page's strip and
// card line are in AcceptedStrip.test.tsx; Home's rows in Home.test.tsx.
//
// Coded refusals are stubbed with text unlike any screen copy, so a sheet must pick its state from `hint` and show the
// database's own words. All data is made up.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route, Routes, useLocation } from "react-router-dom";

const SUPABASE_URL = "https://proposal-outcomes-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://proposal-outcomes-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import ProposalPage from "./ProposalPage";
import type { Lead, Person } from "../leads/data";
import type { ProposalLineRow, ProposalVersionRow } from "./data";
import { fakePostgrest, type FakeAnswer, type FakeRow } from "../../fixtures/postgrest";
import { PEOPLE, STAFF, STAFF_TWO, SUPER_A, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";
import {
  ED_LEAD, HARBOUR, LAKESIDE, LOCATION_ROWS, P, REQ1, SERVICE_ROWS, T_HD_H, T_HD_L, V1, V2, carriedPair, edLead, edLine, priceList, tariffRows,
} from "../../fixtures/proposal-editor";
import {
  LOST_REASONS, PAGE_SETTINGS, acceptedVersion, acceptedWithLaterDraft, approvedFrozen, approvedReq, belowLine, closedReq,
  closedVersion, day, declinedVersion, discardedVersion, draftAtTariff, draftNeedsApproval, expiredVersion, lostLead,
  rejectedReq, rejectedVersion, replacedAfterSent, sentVersion, voidedReq, voidedVersion, waitingReq, waitingVersion,
  withdrawnReq, withdrawnVersion,
} from "../../fixtures/proposal-page";
import { fmtDate } from "../../shared/format";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

type Tables = Record<string, FakeRow[]>;
type Rpc = (fn: string, args: Record<string, unknown>, t: Tables) => FakeAnswer | Promise<FakeAnswer>;
const asRows = (r: object[]) => r as unknown as FakeRow[];
const ok = (body: unknown = null): FakeAnswer => ({ status: 200, body });
const stub = (code: string) => `E2E database text for ${code}, shown exactly as written`;
const refuse = (code: string): FakeAnswer => ({ status: 400, body: { code: "P0001", details: null, hint: code, message: stub(code) } });
const uncoded: FakeAnswer = { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E unexpected failure" } };

/** plans_changed (no detail), a reason that needs one, and an inactive reason that must not be offered */
const REASONS = [
  ...LOST_REASONS,
  { list: "lost_reason", code: "e2e_other", label: "E2E Something else", needs_detail: true, detail_hint: "What was it?", sort: 2, active: true },
  { list: "lost_reason", code: "e2e_old", label: "E2E Old reason", needs_detail: false, detail_hint: "", sort: 3, active: false },
];
const OUTCOME = "record_proposal_outcome";
const DISCARD = "discard_proposal_version";
const REMINDER = "This doesn't reserve any space. Space is reserved only once the security deposit is received.";
const BANNED = ["reserved for you", "booked", "held for", "blocked for", "confirmed space", "your space"];

function Where() { return <output data-testid="where">{useLocation().pathname}</output>; }
const where = () => screen.getByTestId("where").textContent;

type Opts = { versions: ProposalVersionRow[]; lines?: ProposalLineRow[]; requests?: FakeRow[]; me?: Person; lead?: Lead; rpc?: Rpc;
  /** Reads whose URL holds this text answer 500 */
  failRead?: string };

function open(o: Opts, path = `/proposals/${P}`) {
  const tables: Tables = {
    lead_overview: asRows([o.lead ?? edLead()]), proposal_price_list: asRows(priceList()), locations: asRows(LOCATION_ROWS),
    services: asRows(SERVICE_ROWS), tariffs: asRows(tariffRows()), settings: asRows(PAGE_SETTINGS), staff_users: asRows(PEOPLE),
    proposal_version_overview: asRows(o.versions),
    proposal_lines: asRows(o.lines ?? o.versions.map((v, i) => edLine({ id: uid(6480 + i), version_id: v.id }))),
    approval_overview: o.requests ?? [], proposals: asRows([{ id: P, ref: "PR-00041", lead_id: ED_LEAD }]),
    lead_activities: [], lead_extension_state: [], ref_items: asRows(REASONS), aggregators: [],
  };
  const rpc = o.rpc ?? (() => ok());
  const fake = fakePostgrest({ url: SUPABASE_URL, tables, fail: (r) => (o.failRead && r.url.href.includes(o.failRead) ? uncoded : undefined), rpc: (fn, a) => rpc(fn, (a ?? {}) as Record<string, unknown>, tables) });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(
    <>
      <Routes>
        <Route path="/proposals/:id" element={<ProposalPage />} />
        <Route path="/proposals/:id/versions/:n" element={<ProposalPage />} />
      </Routes>
      <Where />
    </>,
    { me: o.me ?? STAFF, path },
  );
  return { fake, tables };
}
type Fake = ReturnType<typeof open>["fake"];

async function settle() {
  for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const calls = (fake: Fake, fn: string) => fake.requests.filter((r) => r.path === `/rest/v1/rpc/${fn}`);
function readsAfter(fake: Fake, fn: string) {
  const at = fake.requests.findIndex((r) => r.path === `/rest/v1/rpc/${fn}`);
  return at < 0 ? -1 : fake.requests.slice(at + 1).filter((r) => r.path === "/rest/v1/proposal_version_overview").length;
}
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const change = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); });
const heading = (name: string) => screen.findByRole("heading", { level: 2, name });
async function panel(name: string) { const h = await heading(name); return (h.closest("section") ?? h.parentElement) as HTMLElement; }
async function actions(name: string) { await heading(name); return screen.getByRole("group", { name }); }
const names = (el: HTMLElement) => within(el).queryAllByRole("button").map(textOf);
const noButton = (name: string) => expect(screen.queryByRole("button", { name })).toBeNull();
const toastRegion = () => Array.from(document.querySelectorAll('[aria-live="polite"]')).find((e) => e.className.includes("fixed")) as HTMLElement;
const toast = (text: string) => within(toastRegion()).findByText(text);
const textButtons = (sheet: HTMLElement) => names(sheet).filter(Boolean);
const button = (scope: HTMLElement, name: string) => within(scope).getByRole("button", { name }) as HTMLButtonElement;
function field<T extends HTMLElement = HTMLInputElement>(scope: HTMLElement, caption: string): T {
  const labels = Array.from(scope.querySelectorAll("label")).filter((l) => l.firstElementChild && textOf(l.firstElementChild) === caption);
  if (labels.length !== 1) throw new Error(`${labels.length} labels "${caption}"`);
  const controls = labels[0].querySelectorAll<HTMLElement>("input, select, textarea");
  if (controls.length !== 1) throw new Error(`label "${caption}" wraps ${controls.length} controls`);
  return controls[0] as T;
}
async function openFrom(h: string, name: string, title: string) {
  await click(button(await actions(h), name));
  return screen.findByRole("dialog", { name: title });
}
const sent = (over: Partial<ProposalVersionRow> = {}) => sentVersion(day(-3), day(27), over);
const LOST = { lead_stage: "lost", send_blocker: "lead_closed" } as const;

/** The database's effect of an outcome on version 1 */
const recordOutcome: Rpc = (fn, a, t) => {
  if (fn !== OUTCOME) return ok();
  const v = t.proposal_version_overview.find((r) => r.id === a.p_version)!;
  Object.assign(v, { status: a.p_outcome, outcome: a.p_outcome, outcome_at: "2026-12-24T05:00:00+00:00", outcome_by: STAFF.user_id,
    outcome_by_name: STAFF.full_name, outcome_reason: a.p_reason, outcome_detail: a.p_detail, outcome_note: a.p_note, lead_stage: "in_discussion" });
  return ok();
};

/** A refusal: the database text in role="alert", only "Close", and the proposal read again after it */
async function refusedThenReread(sheet: HTMLElement, fake: Fake, fn: string, code: string) {
  expect(textOf(await within(sheet).findByRole("alert"))).toContain(stub(code));
  expect(textButtons(sheet)).toEqual(["Close"]);
  await click(within(sheet).getAllByRole("button").find((b) => textOf(b) === "Close")!);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(readsAfter(fake, fn)).toBeGreaterThanOrEqual(1));
}

// =============================================================================================
describe("who sees Accepted and Declined (AC-1)", () => {
  it('a sent version: "Accepted", "Declined", then "Make changes"', async () => {
    open({ versions: [sent()] });
    expect(names(await actions("Sent"))).toEqual(["Accepted", "Declined", "Make changes"]);
  });

  it("a sent version with a later draft (not current): both show, without \"Make changes\"", async () => {
    open({ versions: replacedAfterSent({ status: "sent", send_blocker: "sent" }) }, `/proposals/${P}/versions/1`);
    expect(names(await actions("Sent"))).toEqual(["Accepted", "Declined"]);
  });

  it.each([
    ["expired", () => ({ versions: [expiredVersion()] }), "Expired"],
    ["replaced by a sent version", () => ({ versions: replacedAfterSent({ latest_sent_version_no: 2 },
      { status: "sent", latest_sent_version_no: 2, sent_at: `${day(-1)}T05:00:00+00:00`, sent_on: day(-1), valid_until: day(20) }) }), "Replaced by version 2"],
    ["accepted", () => ({ versions: [acceptedVersion()] }), "Accepted"],
    ["declined", () => ({ versions: [declinedVersion()] }), "Declined"],
    ["sent, on a closed lead", () => ({ lead: lostLead(), versions: [sent(LOST)] }), "Sent"],
  ] as [string, () => Opts, string][])("not for a version that is %s", async (_, opts, h) => {
    open(opts(), `/proposals/${P}/versions/1`);
    await heading(h);
    await settle();
    noButton("Accepted");
    noButton("Declined");
  });
});

// =============================================================================================
describe("Mark as accepted (AC-2, ux §7.2)", () => {
  const openIt = () => openFrom("Sent", "Accepted", "Mark as accepted");

  it("the text, the reminder, the next step, and a labelled note; disabled with \"Add a note to save.\" until 3 characters after trimming", async () => {
    open({ versions: [sent()] });
    const s = await openIt();
    const t = textOf(s);
    expect(t).toContain("Record that E2E Proposals Contact agreed to the prices and terms in version 1.");
    expect(t).toContain(REMINDER);
    expect(t).toContain("The lead moves to In discussion. Mark it won when they sign up.");
    expect(t).not.toContain("can't be sent after this");
    expect(textButtons(s)).toEqual(["Cancel", "Mark as accepted"]);
    const note = field<HTMLTextAreaElement>(s, "What did they agree to?");
    expect(note.tagName).toBe("TEXTAREA");
    expect(note.maxLength).toBe(1000);
    for (const short of ["", "  ab  "]) {
      await change(note, short);
      expect(button(s, "Mark as accepted").disabled).toBe(true);
      expect(textOf(s)).toContain("Add a note to save.");
    }
    await change(note, "yes");
    expect(button(s, "Mark as accepted").disabled).toBe(false);
    expect(textOf(s)).not.toContain("Add a note to save.");
  });

  it("saves once with the note; the toast, the Accepted panel, and focus on its heading (AC-15)", async () => {
    const { fake } = open({ versions: [sent()], rpc: recordOutcome });
    const s = await openIt();
    await change(field(s, "What did they agree to?"), "E2E agreed on a call");
    await click(button(s, "Mark as accepted"));
    await toast("Marked as accepted. Mark the lead won when they sign up.");
    const h = await heading("Accepted");
    await waitFor(() => expect(document.activeElement).toBe(h));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls(fake, OUTCOME).map((r) => r.body)).toEqual([
      { p_version: V1, p_outcome: "accepted", p_reason: null, p_detail: null, p_note: "E2E agreed on a call" }]);
  });

  it("with a later version, says that version can't be sent afterwards", async () => {
    open({ versions: replacedAfterSent({ status: "sent", send_blocker: "sent" }) }, `/proposals/${P}/versions/1`);
    expect(textOf(await openIt())).toContain("Version 2 can't be sent after this. You can discard it.");
  });

  it("\"Cancel\" writes nothing", async () => {
    const { fake } = open({ versions: [sent()] });
    await click(button(await openIt(), "Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls(fake, OUTCOME)).toEqual([]);
  });

  it("no reservation wording from the app in the sheet or the panel; a typed \"booked\" is shown as written (AC-14)", async () => {
    open({ versions: [sent()] });
    const s = textOf(await openIt()).toLowerCase();
    for (const w of BANNED) expect(s).not.toContain(w);
    cleanup();
    open({ versions: [acceptedVersion({ outcome_note: "E2E they booked a visit" })] });
    await waitFor(async () => expect(textOf(await panel("Accepted"))).toContain('"E2E they booked a visit"'));
    expect(textOf(await panel("Accepted"))).toContain("Space isn't reserved until the security deposit is received.");
  });
});

// =============================================================================================
describe("Mark as declined (AC-3, ux §7.3)", () => {
  const openIt = async () => {
    const s = await openFrom("Sent", "Declined", "Mark as declined");
    await waitFor(() => expect(field<HTMLSelectElement>(s, "Why").options.length).toBeGreaterThan(1));
    return s;
  };

  it("the text, only the active reasons, and hints that name what is missing", async () => {
    open({ versions: [sent()] });
    const s = await openIt();
    expect(textOf(s)).toContain("Record that E2E Proposals Contact said no to version 1. The lead moves to In discussion and stays open; close it as lost if it's over.");
    const why = field<HTMLSelectElement>(s, "Why");
    expect(Array.from(why.options).map((o) => o.text)).toEqual(["Pick a reason", "E2E Plans changed", "E2E Something else"]);
    expect(why.options[0].disabled).toBe(true);
    const save = () => button(s, "Mark as declined");
    const hint = (x: string) => { expect(save().disabled).toBe(true); expect(within(s).getByText(x)).toBeTruthy(); };
    hint("Pick a reason.");
    await change(why, "e2e_other");
    hint("Add the detail.");
    await change(field(s, "What was it?"), "x");
    hint("Add the detail.");
    await change(field(s, "What was it?"), "E2E a detail");
    hint("Add a note.");
    await change(field(s, "Note"), "E2E a note");
    expect(save().disabled).toBe(false);
  });

  it("saves the reason, detail and note once; the toast, the Declined panel and focus", async () => {
    const { fake } = open({ versions: [sent()], rpc: recordOutcome });
    const s = await openIt();
    await change(field(s, "Why"), "e2e_other");
    await change(field(s, "What was it?"), "E2E a detail");
    await change(field(s, "Note"), "E2E a note");
    await click(button(s, "Mark as declined"));
    await toast("Marked as declined. The lead stays open.");
    const h = await heading("Declined");
    await waitFor(() => expect(document.activeElement).toBe(h));
    expect(calls(fake, OUTCOME).map((r) => r.body)).toEqual([
      { p_version: V1, p_outcome: "declined", p_reason: "e2e_other", p_detail: "E2E a detail", p_note: "E2E a note" }]);
  });

  it("a detail typed for one reason isn't sent with a reason that has none", async () => {
    const { fake } = open({ versions: [sent()], rpc: recordOutcome });
    const s = await openIt();
    await change(field(s, "Why"), "e2e_other");
    await change(field(s, "What was it?"), "E2E a detail");
    await change(field(s, "Why"), "plans_changed");
    await change(field(s, "Note"), "E2E a note");
    await click(button(s, "Mark as declined"));
    await waitFor(() => expect(calls(fake, OUTCOME).length).toBe(1));
    expect(calls(fake, OUTCOME)[0].body).toMatchObject({ p_reason: "plans_changed", p_detail: null });
  });
});

// =============================================================================================
describe("outcome refusals (AC-4)", () => {
  const sheets = [
    ["Accepted", "Mark as accepted", async (s: HTMLElement) => { await change(field(s, "What did they agree to?"), "E2E typed note"); }, "What did they agree to?"],
    ["Declined", "Mark as declined", async (s: HTMLElement) => {
      await waitFor(() => expect(field<HTMLSelectElement>(s, "Why").options.length).toBeGreaterThan(1));
      await change(field(s, "Why"), "plans_changed");
      await change(field(s, "Note"), "E2E typed note");
    }, "Note"],
  ] as const;

  describe.each(sheets)("%s", (opener, title, fill, noteLabel) => {
    it.each(["proposal_expired", "outcome_recorded", "version_not_current", "not_sent", "lead_closed"])("%s: the database text, \"Close\", read again", async (code) => {
      const { fake } = open({ versions: [sent()], rpc: () => refuse(code) });
      const s = await openFrom("Sent", opener, title);
      await fill(s);
      await click(button(s, title));
      await refusedThenReread(s, fake, OUTCOME, code);
    });

    it("no code: the generic text outside role=\"alert\", with the footer and the note kept", async () => {
      open({ versions: [sent()], rpc: () => uncoded });
      const s = await openFrom("Sent", opener, title);
      await fill(s);
      await click(button(s, title));
      await within(s).findByText("Couldn't save. Check your connection and try again.");
      expect(within(s).queryByRole("alert")).toBeNull();
      expect(textButtons(s)).toEqual(["Cancel", title]);
      expect(field(s, noteLabel).value).toBe("E2E typed note");
    });
  });
});

// =============================================================================================
describe("after an outcome (AC-5, AC-6, AC-7)", () => {
  it("accepted: \"Mark won\" opens the lead's own sheet; saving calls win_lead with the customer's details and the page shows the closed lead", async () => {
    const { fake } = open({ versions: [acceptedVersion()], rpc: (fn, _a, t) => {
      if (fn === "win_lead") {
        Object.assign(t.proposal_version_overview[0], { lead_stage: "won" });
        Object.assign(t.lead_overview[0], { stage: "won", is_open: false });
      }
      return ok();
    } });
    const s = await openFrom("Accepted", "Mark won", "Mark as won");
    await change(field(s, "What did they sign up for?"), "E2E six desks from January");
    await waitFor(() => expect((button(s, "Mark won") as HTMLButtonElement).disabled).toBe(false));
    await click(button(s, "Mark won"));
    await waitFor(() => expect(calls(fake, "win_lead").map((r) => r.body)).toEqual([{ p_lead: ED_LEAD, p_note: "E2E six desks from January",
      p_customer: { name: "E2E Proposals Test Co", contact_name: "E2E Proposals Contact", company_type: null, location_ids: [HARBOUR] }, p_duplicates_checked: false }]));
    await waitFor(() => expect(textOf(document.body)).toContain("This lead is closed. Reopen it to work on this proposal."));
    noButton("Mark won");
  });

  it("accepted, with a request waiting on the lead: the Won sheet has the lead page's line", async () => {
    open({ versions: [acceptedVersion()], requests: [waitingReq({ target_version: 2 })] });
    const s = await openFrom("Accepted", "Mark won", "Mark as won");
    await waitFor(() => expect(textOf(s)).toContain("The waiting approval request for proposal PR-00041, version 2 will close as no longer needed."));
  });

  it("accepted, on a won lead: no \"Mark won\"", async () => {
    open({ lead: lostLead({ stage: "won", lost_reason: null }), versions: [acceptedVersion({ lead_stage: "won", send_blocker: "lead_closed" })] });
    await heading("Accepted");
    await settle();
    noButton("Mark won");
  });

  it("declined: \"Make changes\" starts version 2; not on a closed lead, nor once version 2 exists", async () => {
    open({ versions: [declinedVersion()] });
    const s = await openFrom("Declined", "Make changes", "Start version 2");
    expect(textOf(s)).toContain("Version 1 stays declined.");
    cleanup();
    open({ lead: lostLead(), versions: [declinedVersion(LOST)] });
    await heading("Declined"); await settle(); noButton("Make changes");
    cleanup();
    open({ versions: replacedAfterSent({ ...declinedVersion(), is_current: false, current_version_no: 2 }) }, `/proposals/${P}/versions/1`);
    await heading("Declined"); await settle(); noButton("Make changes");
  });

  it.each([
    ["accepted, open", () => ({ versions: [acceptedVersion()] })],
    ["declined, open", () => ({ versions: [declinedVersion()] })],
    ["accepted, won", () => ({ lead: lostLead({ stage: "won", lost_reason: null }), versions: [acceptedVersion({ lead_stage: "won" })] })],
    ["declined, lost", () => ({ lead: lostLead(), versions: [declinedVersion({ lead_stage: "lost" })] })],
  ] as [string, () => Opts][])("%s lead: \"Copy or print again\"", async (_, opts) => {
    open(opts());
    const p = await panel("Copy or print again");
    expect(button(p, "Copy text")).toBeTruthy();
    expect(within(p).getByRole("link", { name: "Print" }).getAttribute("href")).toBe(`/proposals/${P}/versions/1/print`);
  });
});

// =============================================================================================
describe("Discard (AC-8, AC-9, ux §7.4)", () => {
  const WHOLE = "Proposal PR-00041 won't be sent. It stays on the lead as Discarded and can't be brought back.";
  const CANCELLED = "Its approval is cancelled.";
  /** The database's effect: every unsent version after the latest sent one */
  const discardAll: Rpc = (fn, a, t) => {
    if (fn !== DISCARD) return ok();
    const rows = t.proposal_version_overview;
    for (const r of rows) if (!r.sent_at) Object.assign(r, { status: "discarded", send_blocker: "discarded", is_current: false,
      discarded_at: "2026-12-24T05:00:00+00:00", discarded_by: STAFF.user_id, discard_reason: a.p_reason || null });
    const s = rows.find((r) => r.sent_at);
    if (s) for (const r of rows) Object.assign(r, { current_version_no: s.version_no, is_current: r.id === s.id });
    return ok();
  };

  it("a saved draft: in \"Draft actions\"; the whole proposal's text; the reason is sent; S-P-DISCARDED with focus", async () => {
    const { fake } = open({ versions: [draftAtTariff()], rpc: discardAll });
    const group = await screen.findByRole("group", { name: "Draft actions" });
    await click(button(group, "Discard"));
    const s = await screen.findByRole("dialog", { name: "Discard proposal" });
    expect(textOf(s)).toContain(WHOLE);
    expect(textOf(s)).not.toContain(CANCELLED);
    expect(textButtons(s)).toEqual(["Keep it", "Discard"]);
    expect(field(s, "Why (optional)").maxLength).toBe(1000);
    await change(field(s, "Why (optional)"), "E2E they went quiet");
    await click(button(s, "Discard"));
    await toast("Proposal discarded");
    const h = await heading("Discarded");
    await waitFor(() => expect(document.activeElement).toBe(h));
    expect(calls(fake, DISCARD).map((r) => r.body)).toEqual([{ p_version: V1, p_reason: "E2E they went quiet" }]);
  });

  it.each([
    ["approved", () => ({ versions: [approvedFrozen()], lines: [belowLine()], requests: [approvedReq()] }), "Approved: ready to send", true],
    ["rejected", () => ({ versions: [rejectedVersion()], lines: [belowLine()], requests: [rejectedReq()] }), "Rejected", false],
    ["withdrawn", () => ({ versions: [withdrawnVersion()], lines: [belowLine()], requests: [withdrawnReq()] }), "Approval request withdrawn", false],
    ["request closed, lead reopened", () => ({ versions: [closedVersion(true)], lines: [belowLine()], requests: [closedReq("lost")] }), "Request closed", false],
    ["voided", () => ({ versions: [voidedVersion()], lines: [belowLine()], requests: [voidedReq()] }), "Approval cancelled", false],
  ] as [string, () => Opts, string, boolean][])("%s: \"Discard\" is last in the status panel", async (_, opts, h, approval) => {
    open(opts());
    const g = await actions(h);
    expect(names(g).at(-1)).toBe("Discard");
    await click(button(g, "Discard"));
    const s = await screen.findByRole("dialog", { name: "Discard proposal" });
    expect(textOf(s)).toContain(WHOLE);
    expect(textOf(s).includes(CANCELLED)).toBe(approval);
  });

  it("a later draft: its own title and text, then the page opens version 1 with focus on the h1", async () => {
    const { fake } = open({ versions: replacedAfterSent({ status: "sent", send_blocker: "sent" }), rpc: discardAll }, `/proposals/${P}/versions/2`);
    await click(button(await screen.findByRole("group", { name: "Draft actions" }), "Discard"));
    const s = await screen.findByRole("dialog", { name: "Discard version 2" });
    expect(textOf(s)).toContain("Version 2 won't be sent. Version 1 stays as the one the client has.");
    expect(textOf(s)).not.toContain("is discarded too");
    await click(button(s, "Discard"));
    await toast("Version 2 discarded");
    await waitFor(() => expect(where()).toBe(`/proposals/${P}/versions/1`));
    await heading("Sent");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));
    expect(calls(fake, DISCARD).map((r) => r.body)).toEqual([{ p_version: V2, p_reason: "" }]);
  });

  it("two unsent versions after the sent one: both go", async () => {
    const [v1, v2] = replacedAfterSent({ status: "sent", send_blocker: "sent", current_version_no: 3 },
      { status: "replaced", send_blocker: "not_current", is_current: false, current_version_no: 3, frozen_at: "2026-12-20T06:00:00+00:00" });
    const v3 = draftAtTariff({ id: uid(6499), version_no: 3, current_version_no: 3, latest_sent_version_no: 1 });
    open({ versions: [v1, v2, v3] });
    await click(button(await screen.findByRole("group", { name: "Draft actions" }), "Discard"));
    expect(textOf(await screen.findByRole("dialog", { name: "Discard version 3" })))
      .toContain("Every unsent version after version 1 is discarded too.");
  });

  it("a carried draft: the approval line only when that approval didn't send the earlier version (AC-9)", async () => {
    const pair = carriedPair();
    const used = { sent_at: `${day(-5)}T05:00:00+00:00`, sent_on: day(-5), valid_until: day(20), latest_sent_version_no: 1 };
    for (const [approval, shown] of [[REQ1, false], [uid(6498), true]] as [string, boolean][]) {
      open({ versions: [{ ...pair.v1, ...used, status: "sent", approval_id: approval }, { ...pair.v2, applicable_approval_id: REQ1, latest_sent_version_no: 1 }],
        lines: pair.lines, requests: [approvedReq()] });
      await click(button(await screen.findByRole("group", { name: "Draft actions" }), "Discard"));
      expect(textOf(await screen.findByRole("dialog", { name: "Discard version 2" })).includes(CANCELLED)).toBe(shown);
      cleanup();
    }
  });

  it.each([
    ["waiting", () => ({ versions: [waitingVersion()], lines: [belowLine()], requests: [waitingReq()] }), "Waiting for approval"],
    ["sent", () => ({ versions: [sent()] }), "Sent"],
    ["discarded", () => ({ versions: [discardedVersion()] }), "Discarded"],
    ["a draft on a closed lead", () => ({ lead: lostLead(), versions: [draftAtTariff(LOST)] }), "This lead is closed"],
    ["rejected on a closed lead", () => ({ lead: lostLead(), versions: [rejectedVersion(LOST)], lines: [belowLine()], requests: [rejectedReq()] }), "Rejected"],
  ] as [string, () => Opts, string][])("not offered: %s", async (_, opts, h) => {
    open(opts());
    await heading(h);
    await settle();
    noButton("Discard");
  });

  it.each(["approval_waiting_exists", "already_sent", "version_not_current", "proposal_discarded", "lead_closed"])("refused %s: the database text, \"Close\", read again", async (code) => {
    const { fake } = open({ versions: [draftNeedsApproval()], lines: [belowLine()], rpc: () => refuse(code) });
    await click(button(await screen.findByRole("group", { name: "Draft actions" }), "Discard"));
    const s = await screen.findByRole("dialog", { name: "Discard proposal" });
    await click(button(s, "Discard"));
    await refusedThenReread(s, fake, DISCARD, code);
  });

  it("no code: \"Couldn't discard it. Try again.\", footer unchanged", async () => {
    open({ versions: [draftAtTariff()], rpc: () => uncoded });
    await click(button(await screen.findByRole("group", { name: "Draft actions" }), "Discard"));
    const s = await screen.findByRole("dialog", { name: "Discard proposal" });
    await click(button(s, "Discard"));
    await within(s).findByText("Couldn't discard it. Try again.");
    expect(within(s).queryByRole("alert")).toBeNull();
    expect(textButtons(s)).toEqual(["Keep it", "Discard"]);
  });
});

// =============================================================================================
describe("a later version of an accepted proposal (AC-10, S-P-ACCEPTED-LATER)", () => {
  const BODY = "Accepted is final for this proposal, so version 2 can't be changed or sent. For a changed deal, start a new proposal from the lead.";
  const later = (v2: ProposalVersionRow) => {
    const [v1] = acceptedWithLaterDraft();
    return [v1, { ...v2, id: V2, version_no: 2, current_version_no: 2, latest_sent_version_no: 1, send_blocker: "accepted" as const }];
  };

  it.each([
    ["draft at tariff", () => ({ versions: acceptedWithLaterDraft() })],
    ["draft needing approval", () => ({ versions: later(draftNeedsApproval()) })],
    ["approved", () => ({ versions: later(approvedFrozen()), requests: [approvedReq({ target_version: 2 })] })],
    ["rejected", () => ({ versions: later(rejectedVersion()), requests: [rejectedReq({ target_version: 2 })] })],
  ] as [string, () => Opts][])("%s: read-only, the panel, and only \"Discard\"", async (_, opts) => {
    open(opts());
    const p = await panel("Version 1 was accepted");
    expect(textOf(p)).toContain(BODY);
    expect(names(p)).toEqual(["Discard"]);
    await settle();
    expect(screen.queryByRole("group", { name: "Draft actions" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Send this version" })).toBeNull();
    expect(screen.queryByText("Ready to send")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "What you're offering" })).toBeTruthy();
  });

  it("waiting: \"Withdraw request\" for the requester and super admins, and the note; nothing for other staff", async () => {
    const opts = (me: Person) => ({ me, versions: later(waitingVersion()), requests: [waitingReq({ target_version: 2 })] });
    for (const me of [STAFF, SUPER_A]) {
      open(opts(me));
      const p = await panel("Version 1 was accepted");
      expect(names(p)).toEqual(["Withdraw request"]);
      expect(textOf(p)).toContain("To discard it, withdraw the request first.");
      expect(textOf(p)).not.toContain("To change it");
      cleanup();
    }
    open(opts(STAFF_TWO));
    expect(names(await panel("Version 1 was accepted"))).toEqual([]);
  });

  it("on a closed lead the closed-lead panel wins", async () => {
    const [v1, v2] = acceptedWithLaterDraft();
    open({ lead: lostLead(), versions: [{ ...v1, lead_stage: "lost" }, { ...v2, ...LOST }] });
    await heading("This lead is closed");
    expect(screen.queryByRole("heading", { name: "Version 1 was accepted" })).toBeNull();
  });
});

// =============================================================================================
describe("S-ED-REPRICED: the changed-tariff note on a new version's draft (AC-13)", () => {
  const OLD_H = uid(6471);
  const OLD_L = uid(6472);
  const MADE = "2026-12-23T05:00:00+00:00";
  const CLOSING = "Lines that were at tariff now show today's price; check the others before saving.";
  const hot = (over: Partial<ProposalLineRow>) => edLine({ price_paise: 380000, tariff_paise: 380000, ...over });
  const lake = (over: Partial<ProposalLineRow>) => edLine({ position: 2, location_id: LAKESIDE, location_name: "E2E Lakeside Centre", ...over });
  /** Version 1 (sent, or as given) priced on old tariffs; version 2 as "Make changes" made it, never saved */
  const pair = (v2: Partial<ProposalVersionRow> = {}, v1: Partial<ProposalVersionRow> = {}) => {
    const [a, b] = replacedAfterSent();
    return [{ ...a, ...v1 }, { ...b, created_at: MADE, updated_at: MADE, ...v2 }];
  };
  const LINES = [hot({ id: uid(6481), version_id: V1, tariff_id: OLD_H }), edLine({ id: uid(6482), version_id: V2, tariff_id: T_HD_H })];
  const editor = async () => (await heading("What you're offering")).closest("section") as HTMLElement;
  const note = (s: HTMLElement) => within(s).queryByRole("status");

  it("one changed tariff: the service, the location and the new tariff's date, then what to check", async () => {
    open({ versions: pair(), lines: LINES });
    const s = await editor();
    await waitFor(() => expect(note(s)).not.toBeNull());
    expect(textOf(note(s)!)).toBe(`The tariff for E2E Hot Desk at E2E Harbour Centre changed on ${fmtDate("2026-04-01")}. ${CLOSING}`);
    expect(s.querySelector("h2")!.nextElementSibling).toBe(note(s));
  });

  it("two changed tariffs: one sentence each, the closing sentence once", async () => {
    open({ versions: pair(), lines: [...LINES,
      lake({ id: uid(6483), version_id: V1, tariff_id: OLD_L }), lake({ id: uid(6484), version_id: V2, tariff_id: T_HD_L })] });
    const s = await editor();
    await waitFor(() => expect(note(s)).not.toBeNull());
    const at = (loc: string) => `The tariff for E2E Hot Desk at ${loc} changed on ${fmtDate("2026-04-01")}.`;
    expect(textOf(note(s)!)).toBe(`${at("E2E Harbour Centre")} ${at("E2E Lakeside Centre")} ${CLOSING}`);
  });

  it("compares with the highest lower version that wasn't discarded", async () => {
    const V3 = uid(6473);
    const [v1, v2] = pair();
    const rows = [{ ...v1, current_version_no: 3 },
      { ...v2, status: "discarded" as const, discarded_at: MADE, is_current: false, current_version_no: 3 },
      { ...v2, id: V3, version_no: 3, current_version_no: 3 }];
    // Version 2 was already on today's tariff, so comparing with it would show nothing
    open({ versions: rows, lines: [...LINES, edLine({ id: uid(6485), version_id: V3, tariff_id: T_HD_H })] });
    const s = await editor();
    await waitFor(() => expect(note(s)).not.toBeNull());
  });

  it("no note: same tariffs, a draft already saved, or version 1", async () => {
    const same = [{ ...LINES[0], tariff_id: T_HD_H }, LINES[1]];
    for (const o of [
      { versions: pair(), lines: same },
      { versions: pair({ updated_at: "2026-12-23T06:00:00+00:00" }), lines: LINES },
      { versions: [draftAtTariff({ created_at: MADE, updated_at: MADE })], lines: [LINES[0]] },
    ]) {
      open(o);
      const s = await editor(); await settle();
      expect(note(s)).toBeNull();
      cleanup();
    }
  });

  it("either extra read fails: no note, and the builder works", async () => {
    for (const bad of [`/proposal_lines?select=*&version_id=eq.${V1}`, "/tariffs?"]) {
      open({ versions: pair(), lines: LINES, failRead: bad });
      const s = await editor(); await settle();
      expect(note(s)).toBeNull();
      expect(screen.getByRole("button", { name: "Save draft" })).toBeTruthy();
      cleanup();
    }
  });
});
