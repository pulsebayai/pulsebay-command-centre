// The proposal page's sheets (ux §5 "Ask for approval", §7.1 "Mark as sent", §7.5 "Make changes", §7.6 "Withdraw
// request"; spec 05 AC map rows "Ask sheet (§5)", "Mark as sent (§7.1)", "Make changes (§7.5)", "Withdraw (§7.6)",
// U1, U3, U5, U8, AC-16 on screen; plan 05 step 6a, against step 6b). Tester-owned.
//
// Red until 6b: `./sheets` exports only CopyFallbackSheet (5b), so the direct renders below get `undefined` and the
// page buttons ("Ask for approval", "Ask again", "Mark as sent", "Make changes", "Withdraw request") open nothing.
// A-R2: 04's APPROVAL_REFRESH has no "proposals" key, so a withdraw leaves the version read stale.
//
// Props the direct renders use (the builder may add props, but only optional ones):
//   <AskProposalSheet version={ProposalVersionRow} onClose={() => void} />
//   <MarkSentSheet version={ProposalVersionRow} validUntil={"YYYY-MM-DD"} onClose={() => void} />
//   <MakeChangesSheet version={ProposalVersionRow} onClose={() => void} />
// Like 04's WithdrawSheet, each is mounted only while open (no `open` prop) and reads what else it needs itself
// (people for {deciders}, Settings for the plan days, the lead for its next follow-up).
//
// AC-16: every coded refusal is stubbed with message text unlike any screen copy (stub()), so a sheet must pick its
// state from `hint` and show the database's own text; parsing or replacing the text fails. Each coded case checks:
// the stub text inside role="alert", the footer is exactly "Close", and the proposal is read again (after the rpc).
// Each uncoded case checks the sheet's own generic text outside any role="alert", with the footer unchanged.
//
// Settings here: 21 validity days and follow-up days 3, 6, 11 and 21 (not the default 2/5/10/20), so plan days fixed
// in code show up. Dates relative to today come from day(n). Rendered on the fake PostgREST with the made-up
// catalogue; the signed-in user is STAFF unless a case says otherwise.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { Route, Routes, useLocation } from "react-router-dom";

const SUPABASE_URL = "https://proposal-sheets-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://proposal-sheets-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import ProposalPage from "./ProposalPage";
import { AskProposalSheet, MakeChangesSheet, MarkSentSheet } from "./sheets";
import { WithdrawSheet } from "../approvals/WithdrawSheet";
import { APPROVAL_REFRESH, type ApprovalRow } from "../approvals/data";
import type { Lead, Person } from "../leads/data";
import type { PriceListRow, ProposalLineRow, ProposalVersionRow } from "./data";
import { fmtDate } from "../../shared/format";
import { fakePostgrest, type FakeAnswer, type FakeRow } from "../../fixtures/postgrest";
import { BOTH_SUPERS, PEOPLE, STAFF, SUPER_A, SUPER_B, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";
import { ED_LEAD, LOCATION_ROWS, P, REQ1, SERVICE_ROWS, V1, V2, edLead, edLine, priceList, tariffRows } from "../../fixtures/proposal-editor";
import {
  LOST_REASONS, PAGE_SETTINGS, approvedFrozen, approvedReq, belowLine, closedReq, closedVersion, day, declinedVersion,
  draftAtTariff, draftNeedsApproval, expiredVersion, rejectedReq, rejectedVersion, repricedList, sentVersion, voidedReq,
  voidedVersion, waitingReq, waitingVersion, withdrawnReq, withdrawnVersion,
} from "../../fixtures/proposal-page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

type Tables = Record<string, FakeRow[]>;
type Rpc = (fn: string, args: Record<string, unknown>, t: Tables) => FakeAnswer | Promise<FakeAnswer>;
const asRows = (r: object[]) => r as unknown as FakeRow[];
const ok = (body: unknown = null): FakeAnswer => ({ status: 200, body });
const refuse = (message: string, hint: string): FakeAnswer => ({ status: 400, body: { code: "P0001", details: null, hint, message } });
const uncoded: FakeAnswer = { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E unexpected failure" } };
/** A coded refusal's message: unlike every screen string, so only `hint` can pick the state (AC-16) */
const stub = (code: string) => `E2E database text for ${code}, shown exactly as the database wrote it`;

const FOLLOWUP = [3, 6, 11, 21];
const SETTINGS = PAGE_SETTINGS.map((s) => (s.key === "followup_days_after_proposal" ? { ...s, value: FOLLOWUP } : s));

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}
const where = () => screen.getByTestId("where").textContent;

type Opts = {
  versions: ProposalVersionRow[]; lines?: ProposalLineRow[]; requests?: FakeRow[]; me?: Person; lead?: Lead;
  prices?: PriceListRow[]; rpc?: Rpc; ui?: ReactElement;
};

/** The proposal page (or `ui`, plus the page when `ui` is a sheet) on the fake PostgREST */
function open(o: Opts, path = `/proposals/${P}`) {
  const tables: Tables = {
    lead_overview: asRows([o.lead ?? edLead()]), proposal_price_list: asRows(o.prices ?? priceList()), locations: asRows(LOCATION_ROWS),
    services: asRows(SERVICE_ROWS), tariffs: asRows(tariffRows()), settings: asRows(SETTINGS), staff_users: asRows(PEOPLE),
    proposal_version_overview: asRows(o.versions), proposal_lines: asRows(o.lines ?? [edLine()]),
    approval_overview: o.requests ?? [], proposals: asRows([{ id: P, ref: "PR-00041", lead_id: ED_LEAD }]),
    lead_activities: [], lead_extension_state: [], ref_items: asRows(LOST_REASONS), aggregators: [],
  };
  const rpc = o.rpc ?? (() => ok());
  const fake = fakePostgrest({ url: SUPABASE_URL, tables, rpc: (fn, a) => rpc(fn, (a ?? {}) as Record<string, unknown>, tables) });
  vi.stubGlobal("fetch", fake.fetch);
  const view = renderSignedIn(
    <>
      <Routes>
        <Route path="/proposals/:id" element={<ProposalPage />} />
        <Route path="/proposals/:id/versions/:n" element={<ProposalPage />} />
        <Route path="/sheet/:id" element={o.ui ?? <p>no sheet</p>} />
      </Routes>
      <Where />
    </>,
    { me: o.me ?? STAFF, path: o.ui ? `/sheet/${P}` : path },
  );
  return { ...view, fake, tables };
}

/** Lets pending requests finish (two macrotask turns; no wall-clock wait). */
async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

type Fake = ReturnType<typeof fakePostgrest>;
const rpcCalls = (fake: Fake, fn: string) => fake.requests.filter((r) => r.path === `/rest/v1/rpc/${fn}`);
const bodyOf = (fake: Fake, fn: string, i = 0) => rpcCalls(fake, fn)[i].body as Record<string, unknown>;
/** Reads of `table` made after the first call to `fn` */
function readsAfter(fake: Fake, fn: string, table = "proposal_version_overview"): number {
  const at = fake.requests.findIndex((r) => r.path === `/rest/v1/rpc/${fn}`);
  if (at < 0) return -1;
  return fake.requests.slice(at + 1).filter((r) => r.path === `/rest/v1/${table}`).length;
}

/** The toast live region (shared/ui's ToastProvider); a toast's text, not a badge or pill with the same words */
const toastRegion = () => Array.from(document.querySelectorAll('[aria-live="polite"]')).find((e) => e.className.includes("fixed")) as HTMLElement;
const toast = (text: string) => within(toastRegion()).findByText(text);
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const change = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); });
/** The status panel's action group (named by its heading, ux §6.2) */
async function actions(heading: string): Promise<HTMLElement> {
  await screen.findByRole("heading", { level: 2, name: heading });
  return screen.getByRole("group", { name: heading });
}
/** Presses `button` in the status panel `heading`, then returns the dialog `title` it opens */
async function openFrom(heading: string, button: string, title: string): Promise<HTMLElement> {
  await click(within(await actions(heading)).getByRole("button", { name: button }));
  return screen.findByRole("dialog", { name: title });
}
/** Presses "Mark as sent" in the "Send this version" panel and returns the sheet */
async function openMarkSent(): Promise<HTMLElement> {
  const h = await screen.findByRole("heading", { level: 2, name: "Send this version" });
  const panel = (h.closest("section") ?? h.parentElement) as HTMLElement;
  await click(within(panel).getByRole("button", { name: "Mark as sent" }));
  return screen.findByRole("dialog", { name: "Mark as sent" });
}
/** Footer and body buttons with visible text (the sheet's icon-only × is left out) */
const textButtons = (sheet: HTMLElement) => within(sheet).queryAllByRole("button").map(textOf).filter(Boolean);
const button = (sheet: HTMLElement, name: string) =>
  within(sheet).getAllByRole("button").find((b) => textOf(b) === name) ?? (() => { throw new Error(`no button "${name}" in the sheet`); })();

/** The single control wrapped by the <label> whose caption (first element) is `caption` (AC-U1) */
function fieldBy<T extends HTMLElement = HTMLInputElement>(scope: HTMLElement, caption: string): T {
  const labels = Array.from(scope.querySelectorAll("label")).filter((l) => l.firstElementChild && textOf(l.firstElementChild) === caption);
  if (labels.length !== 1) throw new Error(`${labels.length} labels "${caption}"`);
  const controls = labels[0].querySelectorAll<HTMLElement>("input, select, textarea");
  if (controls.length !== 1) throw new Error(`label "${caption}" wraps ${controls.length} controls`);
  return controls[0] as T;
}

/** A coded refusal on screen: the stub text in role="alert", footer "Close", nothing generic */
async function codedShown(sheet: HTMLElement, code: string, generic: string) {
  const alert = await within(sheet).findByRole("alert");
  expect(textOf(alert)).toContain(stub(code));
  expect(textButtons(sheet)).toEqual(["Close"]);
  expect(textOf(sheet)).not.toContain(generic);
}
/** After a coded refusal: "Close" closes the sheet, and the proposal has been read again since the rpc */
async function closeAndRefetched(sheet: HTMLElement, fake: Fake, fn: string) {
  await click(button(sheet, "Close"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(readsAfter(fake, fn)).toBeGreaterThanOrEqual(1));
}

// The C4 block for fixtures/proposal-page.ts's BELOW_TERMS (04's commercialEffect output)
const C4_LINE2 = "₹500 less per seat a month · 12.5% below tariff · ₹3,000 less a month across 6 seats";
const ASK_GENERIC = "Couldn't send the request. Check your connection and try again.";
const MS_GENERIC = "Couldn't mark it sent. Check your connection and try again.";
const MC_GENERIC = "Couldn't start a new version. Try again.";

// =============================================================================================
describe("direct renders (the sheets exist and take the documented props)", () => {
  it("AskProposalSheet: the title, the intro with {deciders}, and \"Cancel\" calls onClose", async () => {
    const onClose = vi.fn();
    const v = draftNeedsApproval();
    open({ versions: [v], lines: [belowLine()], ui: <AskProposalSheet version={v} onClose={onClose} /> });
    const sheet = await screen.findByRole("dialog", { name: "Ask for approval" });
    await waitFor(() => expect(textOf(sheet)).toContain(`${BOTH_SUPERS} will decide. Until then this version can't be changed or sent. You can keep working the lead as normal.`));
    await click(button(sheet, "Cancel"));
    expect(onClose).toHaveBeenCalled();
  });

  it("MarkSentSheet: the title, the text with the contact, \"Prices valid until\" from the validUntil prop, and \"Cancel\" calls onClose", async () => {
    const onClose = vi.fn();
    const v = approvedFrozen();
    open({ versions: [v], lines: [belowLine()], requests: [approvedReq()], ui: <MarkSentSheet version={v} validUntil={day(30)} onClose={onClose} /> });
    const sheet = await screen.findByRole("dialog", { name: "Mark as sent" });
    expect(textOf(sheet)).toContain("Do this once you've sent version 1 to E2E Proposals Contact yourself, by email, WhatsApp or on paper.");
    expect(textOf(sheet)).toContain(`Prices valid until ${fmtDate(day(30))}`);
    await click(button(sheet, "Cancel"));
    expect(onClose).toHaveBeenCalled();
  });

  it("MakeChangesSheet, declined (05a has no page button for it, ux §15.1): \"Start version 2\" and the declined text", async () => {
    const onClose = vi.fn();
    const v = declinedVersion();
    open({ versions: [v], ui: <MakeChangesSheet version={v} onClose={onClose} /> });
    const sheet = await screen.findByRole("dialog", { name: "Start version 2" });
    expect(textOf(sheet)).toContain("Version 1 stays declined. Version 2 starts as a draft copy for a revised offer, checked against today's tariff.");
    expect(textOf(sheet)).not.toContain("Its approval carries over");
    expect(textButtons(sheet)).toEqual(["Cancel", "Start version 2"]);
    await click(button(sheet, "Cancel"));
    expect(onClose).toHaveBeenCalled();
  });
});

// =============================================================================================
describe("Ask for approval (ux §5)", () => {
  const needs = (o: Partial<Opts> = {}) => open({ versions: [draftNeedsApproval()], lines: [belowLine()], ...o });

  it('S-ASKP-IDLE: the intro, "Proposal PR-00041, version 1", the C4 block, "This is what {deciders} will see.", the reason field and its hint', async () => {
    needs();
    const sheet = await openFrom("Draft: needs approval", "Ask for approval", "Ask for approval");
    await waitFor(() => expect(textOf(sheet)).toContain(`${BOTH_SUPERS} will decide.`));
    const t = textOf(sheet);
    expect(t).toContain(`${BOTH_SUPERS} will decide. Until then this version can't be changed or sent. You can keep working the lead as normal.`);
    expect(t).not.toContain("You can't approve your own request");
    expect(t).toContain("Proposal PR-00041, version 1");
    expect(t).toContain("Tariff ₹4,000 per seat a month");
    expect(t).toContain("Requested ₹3,500 per seat a month");
    expect(t).toContain(C4_LINE2);
    expect(t).toContain(`This is what ${BOTH_SUPERS} will see.`);
    const box = fieldBy<HTMLTextAreaElement>(sheet, "Why it's worth it");
    expect(box.tagName).toBe("TEXTAREA");
    expect(box.rows).toBe(3);
    expect(box.value).toBe("");
    expect(box.placeholder).toBe("e.g. 12 seats for 11 months; they have an offer from another space at ₹3,400 a seat");
    expect(textOf(box.closest("label")!)).toContain(`Required. ${BOTH_SUPERS} see this when they decide.`);
    expect(textButtons(sheet)).toEqual(["Cancel", "Send for approval"]);
  });

  it("a super-admin requester (10 AC-8): they or the other one can decide, and the toast points to Approvals", async () => {
    needs({ me: SUPER_A });
    const sheet = await openFrom("Draft: needs approval", "Ask for approval", "Ask for approval");
    await waitFor(() => expect(textOf(sheet)).toContain(
      `You or ${SUPER_B.full_name} can decide it in Approvals. Until then this version can't be changed or sent. You can keep working the lead as normal.`));
    expect(textOf(sheet)).not.toContain("You can't approve your own request");
    expect(textOf(sheet)).toContain("This is what the request will show.");
    expect(textOf(sheet)).toContain("Required. It is kept with the request.");
    await change(fieldBy(sheet, "Why it's worth it"), "E2E reason: a two-year commitment");
    await click(button(sheet, "Send for approval"));
    expect(await toast("Request sent. You can decide it in Approvals.")).toBeTruthy();
  });

  it('AC-U8: "Send for approval" stays disabled under 10 characters, with "Add a reason of at least 10 characters to send."; 10 characters enable it', async () => {
    needs();
    const sheet = await openFrom("Draft: needs approval", "Ask for approval", "Ask for approval");
    const send = button(sheet, "Send for approval") as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(textOf(sheet)).toContain("Add a reason of at least 10 characters to send.");
    await change(fieldBy(sheet, "Why it's worth it"), "123456789");
    expect((button(sheet, "Send for approval") as HTMLButtonElement).disabled).toBe(true);
    await change(fieldBy(sheet, "Why it's worth it"), "1234567890");
    expect((button(sheet, "Send for approval") as HTMLButtonElement).disabled).toBe(false);
  });

  it("S-ASKP-SENDING: the button is busy and the reason read-only", async () => {
    needs({ rpc: () => new Promise<FakeAnswer>(() => {}) });
    const sheet = await openFrom("Draft: needs approval", "Ask for approval", "Ask for approval");
    await change(fieldBy(sheet, "Why it's worth it"), "E2E reason: a two-year commitment");
    await click(button(sheet, "Send for approval"));
    await waitFor(() => expect((button(sheet, "Send for approval") as HTMLButtonElement).disabled).toBe(true));
    expect(fieldBy<HTMLTextAreaElement>(sheet, "Why it's worth it").readOnly).toBe(true);
  });

  it('S-ASKP-SUCCESS: request_proposal_approval with the version and reason; the sheet closes; toast "Sent to {deciders} for approval"; the page shows "Waiting for approval"', async () => {
    const { fake } = needs({
      rpc: (fn, _a, t) => {
        if (fn !== "request_proposal_approval") return ok();
        Object.assign(t.proposal_version_overview[0], waitingVersion());
        t.approval_overview.push(waitingReq());
        return ok(REQ1);
      },
    });
    const sheet = await openFrom("Draft: needs approval", "Ask for approval", "Ask for approval");
    await change(fieldBy(sheet, "Why it's worth it"), "E2E reason: a two-year commitment");
    await click(button(sheet, "Send for approval"));
    await waitFor(() => expect(rpcCalls(fake, "request_proposal_approval").length).toBe(1));
    expect(bodyOf(fake, "request_proposal_approval")).toEqual({ p_version: V1, p_reason: "E2E reason: a two-year commitment" });
    expect(await toast(`Sent to ${BOTH_SUPERS} for approval`)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ask for approval" })).toBeNull());
    expect(await screen.findByRole("heading", { level: 2, name: "Waiting for approval" })).toBeTruthy();
  });

  it.each([
    ["rejected", () => ({ versions: [rejectedVersion()], requests: [rejectedReq()] }), "Rejected"],
    ["withdrawn", () => ({ versions: [withdrawnVersion()], requests: [withdrawnReq()] }), "Approval request withdrawn"],
    ["closed, lead reopened", () => ({ versions: [closedVersion(true)], requests: [closedReq("lost")] }), "Request closed"],
    ["voided", () => ({ versions: [voidedVersion()], requests: [voidedReq()] }), "Approval cancelled"],
  ])('"Ask again" (%s) opens "Ask for approval" with the reason box empty', async (_s, data, heading) => {
    open({ lines: [belowLine()], ...data() });
    const sheet = await openFrom(heading, "Ask again", "Ask for approval");
    expect(fieldBy<HTMLTextAreaElement>(sheet, "Why it's worth it").value).toBe("");
    await waitFor(() => expect(textOf(sheet)).toContain(C4_LINE2));
  });

  it.each([
    "approval_waiting_exists", "approval_not_needed", "already_approved", "already_sent", "version_not_current", "proposal_discarded",
    "tariff_changed", "line_not_offered", "below_min_quantity", "below_min_term", "lead_closed",
  ])('S-ASKP-ERROR %s (AC-16, AC-U5): the database text in role="alert", footer "Close", the page read again', async (code) => {
    const { fake } = needs({ rpc: (fn) => (fn === "request_proposal_approval" ? refuse(stub(code), code) : ok()) });
    const sheet = await openFrom("Draft: needs approval", "Ask for approval", "Ask for approval");
    await change(fieldBy(sheet, "Why it's worth it"), "E2E reason: a two-year commitment");
    await click(button(sheet, "Send for approval"));
    await codedShown(sheet, code, ASK_GENERIC);
    await closeAndRefetched(sheet, fake, "request_proposal_approval");
  });

  it('S-ASKP-ERROR, no code: "Couldn\'t send the request. Check your connection and try again." outside role="alert"; the reason kept; footer unchanged', async () => {
    needs({ rpc: (fn) => (fn === "request_proposal_approval" ? uncoded : ok()) });
    const sheet = await openFrom("Draft: needs approval", "Ask for approval", "Ask for approval");
    await change(fieldBy(sheet, "Why it's worth it"), "E2E reason: a two-year commitment");
    await click(button(sheet, "Send for approval"));
    const note = await within(sheet).findByText(ASK_GENERIC);
    expect(note.closest('[role="alert"]')).toBeNull();
    expect(textOf(sheet)).not.toContain("E2E unexpected failure");
    expect(fieldBy<HTMLTextAreaElement>(sheet, "Why it's worth it").value).toBe("E2E reason: a two-year commitment");
    expect(textButtons(sheet)).toEqual(["Cancel", "Send for approval"]);
  });

  it('Cancel after "Save and ask for approval" keeps the saved draft: toast "Draft saved", the sheet closes, "Draft: needs approval" with "Ask for approval"; nothing asked', async () => {
    const { fake } = needs({
      rpc: (fn, _a, t) => {
        if (fn === "save_proposal_draft") t.proposal_version_overview[0].updated_at = "2026-12-21T05:00:00.000001+00:00";
        return ok();
      },
    });
    const group = await screen.findByRole("group", { name: "Draft actions" });
    await waitFor(() => expect(textOf(document.body)).toMatch(/Monthly total: ₹[1-9]/));
    await click(within(group).getByRole("button", { name: "Save and ask for approval" }));
    const sheet = await screen.findByRole("dialog", { name: "Ask for approval" });
    expect(await toast("Draft saved")).toBeTruthy();
    await click(button(sheet, "Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ask for approval" })).toBeNull());
    expect(within(await actions("Draft: needs approval")).getByRole("button", { name: "Ask for approval" })).toBeTruthy();
    expect(rpcCalls(fake, "save_proposal_draft").length).toBe(1);
    expect(rpcCalls(fake, "request_proposal_approval").length).toBe(0);
  });
});

// =============================================================================================
describe("Mark as sent (ux §7.1)", () => {
  const HOW = ["Email", "WhatsApp", "On paper", "Other"];
  const howGroup = (sheet: HTMLElement) => within(sheet).getByRole("group", { name: "How did you send it?" });
  const choose = (sheet: HTMLElement, how: string) => click(within(howGroup(sheet)).getByRole("button", { name: how }));

  const approved = (o: Partial<Opts> = {}) => open({ versions: [approvedFrozen()], lines: [belowLine()], requests: [approvedReq()], ...o });
  const plan = FOLLOWUP.map((d) => fmtDate(day(d)));
  const PLAN_TEXT = `Follow-ups are planned for ${plan[0]}, ${plan[1]}, ${plan[2]} and ${plan[3]}.`;

  it('the text, the summary (ref and version, "{monthly} a month + GST", the panel\'s date), "What happens next" from the settings and the lead\'s follow-up; "Note (optional)"; the footer', async () => {
    approved();
    const sheet = await openMarkSent();
    await waitFor(() => expect(textOf(sheet)).toContain(PLAN_TEXT));
    const t = textOf(sheet);
    expect(t).toContain("Do this once you've sent version 1 to E2E Proposals Contact yourself, by email, WhatsApp or on paper.");
    expect(t).toContain("Proposal PR-00041, version 1");
    expect(t).toContain("₹21,000 a month + GST");
    expect(t).toContain(`Prices valid until ${fmtDate(day(21))}`);
    const list = within(sheet).getAllByRole("listitem").map(textOf);
    expect(list).toContain("The lead moves to Proposal sent.");
    expect(list).toContain(`${PLAN_TEXT} The next follow-up changes from 5 Jan 2099 to ${plan[0]}.`);
    expect(list).toContain("Version 1 can't be changed after this. Any change starts version 2.");
    expect(t).not.toContain("is replaced, and its follow-up plan stops.");
    const note = fieldBy(sheet, "Note (optional)");
    expect(note.tagName).toBe("INPUT");
    expect(note.getAttribute("placeholder")).toBe("e.g. Sent by email to the founder; they'll reply after Monday's meeting");
    expect(textButtons(sheet)).toEqual([...HOW, "Cancel", "Mark as sent"]);
  });

  it('a lead with no next follow-up: "The next follow-up changes to {d+first}." (no "from")', async () => {
    approved({ lead: edLead({ next_followup: null }) });
    const sheet = await openMarkSent();
    await waitFor(() => expect(textOf(sheet)).toContain(PLAN_TEXT));
    expect(within(sheet).getAllByRole("listitem").map(textOf)).toContain(`${PLAN_TEXT} The next follow-up changes to ${plan[0]}.`);
    expect(textOf(sheet)).not.toContain("changes from");
  });

  it('an earlier version was sent: "Version 1 is replaced, and its follow-up plan stops." (sending version 2, a draft at tariff)', async () => {
    const v1 = sentVersion(day(-5), day(16), { is_current: false, current_version_no: 2 });
    const v2 = draftAtTariff({ id: V2, version_no: 2, current_version_no: 2, latest_sent_version_no: 1, created_at: "2026-12-21T06:00:00+00:00" });
    open({ versions: [v1, v2], lines: [edLine(), edLine({ id: uid(6470), version_id: V2 })] });
    const sheet = await openMarkSent();
    await waitFor(() => expect(textOf(sheet)).toContain("Version 1 is replaced, and its follow-up plan stops."));
    expect(textOf(sheet)).toContain("Do this once you've sent version 2 to E2E Proposals Contact yourself");
    expect(textOf(sheet)).toContain("Version 2 can't be changed after this. Any change starts version 3.");
  });

  it("the date picked in the panel reaches the sheet and the rpc", async () => {
    const { fake } = approved();
    await screen.findByRole("heading", { level: 2, name: "Send this version" });
    await change(fieldBy(document.body, "Prices valid until"), day(30));
    const sheet = await openMarkSent();
    expect(textOf(sheet)).toContain(`Prices valid until ${fmtDate(day(30))}`);
    await choose(sheet, "Email");
    await click(button(sheet, "Mark as sent"));
    await waitFor(() => expect(rpcCalls(fake, "record_proposal_sent").length).toBe(1));
    expect(bodyOf(fake, "record_proposal_sent").p_valid_until).toBe(day(30));
  });

  it("S-MS-SAVING: the sheet's \"Mark as sent\" is busy", async () => {
    approved({ rpc: () => new Promise<FakeAnswer>(() => {}) });
    const sheet = await openMarkSent();
    await choose(sheet, "Email");
    await click(button(sheet, "Mark as sent"));
    await waitFor(() => expect((button(sheet, "Mark as sent") as HTMLButtonElement).disabled).toBe(true));
    expect(button(sheet, "Mark as sent").querySelector(".animate-spin")).toBeTruthy();
  });

  it('S-MS-SUCCESS: record_proposal_sent with the version, date and note; toast "Marked as sent. Next follow-up {d+first}."; the page shows "Sent"; focus on its heading (AC-U3)', async () => {
    const { fake } = approved({
      rpc: (fn, a, t) => {
        if (fn !== "record_proposal_sent") return ok();
        Object.assign(t.proposal_version_overview[0], sentVersion(day(0), String(a.p_valid_until), { followup_days: FOLLOWUP }));
        return ok();
      },
    });
    const sheet = await openMarkSent();
    await change(fieldBy(sheet, "Note (optional)"), "E2E note: sent by email to the founder");
    await choose(sheet, "Email");
    await click(button(sheet, "Mark as sent"));
    await waitFor(() => expect(rpcCalls(fake, "record_proposal_sent").length).toBe(1));
    expect(bodyOf(fake, "record_proposal_sent")).toEqual({ p_version: V1, p_valid_until: day(21), p_how: "email", p_note: "E2E note: sent by email to the founder" });
    expect(await toast(`Marked as sent. Next follow-up ${plan[0]}.`)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Mark as sent" })).toBeNull());
    const h = await screen.findByRole("heading", { level: 2, name: "Sent" });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Sent" })));
    expect(h).toBeTruthy();
  });

  it.each(["approval_needed", "approval_waiting_exists", "already_sent", "lead_closed", "version_not_current", "proposal_discarded"])(
    'S-MS-ERROR %s (AC-16, AC-U5): the database text in role="alert", footer "Close", the page read again', async (code) => {
      const { fake } = approved({ rpc: (fn) => (fn === "record_proposal_sent" ? refuse(stub(code), code) : ok()) });
      const sheet = await openMarkSent();
      await choose(sheet, "Email");
      await click(button(sheet, "Mark as sent"));
      await codedShown(sheet, code, MS_GENERIC);
      await closeAndRefetched(sheet, fake, "record_proposal_sent");
    });

  it('S-MS-ERROR date_out_of_range: the database text in role="alert", footer "Close", and the panel\'s date reset to today + the setting', async () => {
    const { fake } = approved({ rpc: (fn) => (fn === "record_proposal_sent" ? refuse(stub("date_out_of_range"), "date_out_of_range") : ok()) });
    await screen.findByRole("heading", { level: 2, name: "Send this version" });
    await change(fieldBy(document.body, "Prices valid until"), day(30));
    const sheet = await openMarkSent();
    await choose(sheet, "Email");
    await click(button(sheet, "Mark as sent"));
    await codedShown(sheet, "date_out_of_range", MS_GENERIC);
    expect(bodyOf(fake, "record_proposal_sent").p_valid_until).toBe(day(30));
    await closeAndRefetched(sheet, fake, "record_proposal_sent");
    await waitFor(() => expect(fieldBy(document.body, "Prices valid until").value).toBe(day(21)));
  });

  it.each(["tariff_changed", "line_not_offered", "below_min_quantity", "below_min_term"])(
    'S-MS-ERROR %s: the database text in role="alert", footer "Close"; after the reread the page shows S-SEND-BLOCKED ("Can\'t be sent yet")', async (code) => {
      const { fake } = approved({
        rpc: (fn, _a, t) => {
          if (fn !== "record_proposal_sent") return ok();
          t.proposal_version_overview[0].send_blocker = code;
          if (code === "tariff_changed") t.proposal_price_list.splice(0, t.proposal_price_list.length, ...asRows(repricedList()));
          if (code === "line_not_offered") t.proposal_price_list.splice(0, 1);
          if (code === "below_min_quantity") t.proposal_lines[0].min_quantity = 8;
          if (code === "below_min_term") t.proposal_lines[0].min_commitment_months = 24;
          return refuse(stub(code), code);
        },
      });
      const sheet = await openMarkSent();
      await choose(sheet, "Email");
      await click(button(sheet, "Mark as sent"));
      await codedShown(sheet, code, MS_GENERIC);
      await closeAndRefetched(sheet, fake, "record_proposal_sent");
      expect(await screen.findByRole("heading", { level: 2, name: "Can't be sent yet" })).toBeTruthy();
      expect(screen.queryByRole("heading", { level: 2, name: "Send this version" })).toBeNull();
    });

  it('S-MS-ERROR, no code: "Couldn\'t mark it sent. Check your connection and try again." outside role="alert"; footer unchanged', async () => {
    approved({ rpc: (fn) => (fn === "record_proposal_sent" ? uncoded : ok()) });
    const sheet = await openMarkSent();
    await choose(sheet, "Email");
    await click(button(sheet, "Mark as sent"));
    const note = await within(sheet).findByText(MS_GENERIC);
    expect(note.closest('[role="alert"]')).toBeNull();
    expect(textOf(sheet)).not.toContain("E2E unexpected failure");
    expect(textButtons(sheet)).toEqual([...HOW, "Cancel", "Mark as sent"]);
  });

  it('06c AC-17: "How did you send it?" is a labelled group with nothing chosen, and "Mark as sent" waits for a choice', async () => {
    const { fake } = approved();
    const sheet = await openMarkSent();
    expect(within(howGroup(sheet)).getAllByRole("button").map(textOf)).toEqual(HOW);
    expect(within(howGroup(sheet)).queryAllByRole("button", { pressed: true })).toEqual([]);
    expect((button(sheet, "Mark as sent") as HTMLButtonElement).disabled).toBe(true);
    expect(textOf(sheet)).toContain("Choose how you sent it to mark it sent.");
    await click(button(sheet, "Mark as sent"));
    expect(rpcCalls(fake, "record_proposal_sent").length).toBe(0);
    await choose(sheet, "On paper");
    expect(within(howGroup(sheet)).getAllByRole("button", { pressed: true }).map(textOf)).toEqual(["On paper"]);
    expect((button(sheet, "Mark as sent") as HTMLButtonElement).disabled).toBe(false);
    expect(textOf(sheet)).not.toContain("Choose how you sent it");
  });

  it.each([["Email", "email"], ["WhatsApp", "whatsapp"], ["On paper", "paper"], ["Other", "other"]])('06c AC-17: "%s" is recorded as %s', async (label, how) => {
    const { fake } = approved();
    const sheet = await openMarkSent();
    await choose(sheet, label);
    await click(button(sheet, "Mark as sent"));
    await waitFor(() => expect(rpcCalls(fake, "record_proposal_sent").length).toBe(1));
    expect(bodyOf(fake, "record_proposal_sent").p_how).toBe(how);
  });
});

// =============================================================================================
describe("Make changes (ux §7.5)", () => {
  const SENT_TEXT = "Version 1 stays exactly as sent. Version 2 starts as a draft copy, checked against today's tariff. When you mark it sent, the lead's follow-up plan starts again.";
  const APPROVED_TEXT = "Version 1 won't be sent. Version 2 starts as a draft copy, checked against today's tariff.";
  const AS_IT_WAS = "Version 1 stays as it was. Version 2 starts as a draft copy, checked against today's tariff.";
  const CARRY = "Its approval carries over while the prices, deposit, notice and term stay the same. Change any of them and it needs approval again.";
  const CANCELLED = "If it needs approval again, version 1's approval is cancelled.";
  const sent = () => sentVersion(day(-3), day(18));

  it('approved, not sent: "Start version 2", the approved text, the carry sentence and "If it needs approval again, version 1\'s approval is cancelled."; the footer', async () => {
    open({ versions: [approvedFrozen()], lines: [belowLine()], requests: [approvedReq()] });
    const sheet = await openFrom("Approved: ready to send", "Make changes", "Start version 2");
    expect(textOf(sheet)).toContain(`${APPROVED_TEXT} ${CARRY} ${CANCELLED}`);
    expect(textButtons(sheet)).toEqual(["Cancel", "Start version 2"]);
  });

  it("sent at tariff: the sent text, with no carry sentence", async () => {
    open({ versions: [sent()] });
    const sheet = await openFrom("Sent", "Make changes", "Start version 2");
    expect(textOf(sheet)).toContain(SENT_TEXT);
    expect(textOf(sheet)).not.toContain("Its approval carries over");
    expect(textOf(sheet)).not.toContain(CANCELLED);
  });

  it('sent under an approval: the sent text and the carry sentence, without "… approval is cancelled."', async () => {
    const v = sentVersion(day(-3), day(18), { approval_type: "price_exception", needs_approval: true, request_id: REQ1,
      request_decision: "approved", applicable_approval_id: REQ1, approval_id: REQ1, monthly_paise: 2100000 });
    open({ versions: [v], lines: [belowLine()], requests: [approvedReq()] });
    const sheet = await openFrom("Sent", "Make changes", "Start version 2");
    expect(textOf(sheet)).toContain(`${SENT_TEXT} ${CARRY}`);
    expect(textOf(sheet)).not.toContain(CANCELLED);
  });

  it("expired: the sent text", async () => {
    open({ versions: [expiredVersion()] });
    const sheet = await openFrom("Expired", "Make changes", "Start version 2");
    expect(textOf(sheet)).toContain(SENT_TEXT);
  });

  it.each([
    ["rejected", () => ({ versions: [rejectedVersion()], requests: [rejectedReq()] }), "Rejected"],
    ["withdrawn", () => ({ versions: [withdrawnVersion()], requests: [withdrawnReq()] }), "Approval request withdrawn"],
    ["closed, lead reopened", () => ({ versions: [closedVersion(true)], requests: [closedReq("lost")] }), "Request closed"],
    ["voided", () => ({ versions: [voidedVersion()], requests: [voidedReq()] }), "Approval cancelled"],
  ])('%s: "Version 1 stays as it was. …", with no carry sentence', async (_s, data, heading) => {
    open({ lines: [belowLine()], ...data() });
    const sheet = await openFrom(heading, "Make changes", "Start version 2");
    expect(textOf(sheet)).toContain(AS_IT_WAS);
    expect(textOf(sheet)).not.toContain("Its approval carries over");
  });

  it('S-MC-SUCCESS: start_proposal_version with the proposal; the new draft\'s URL; toast "Version 2 started as a draft"; focus on the h1 (AC-U3)', async () => {
    const { fake } = open({
      versions: [sent()],
      rpc: (fn, _a, t) => {
        if (fn !== "start_proposal_version") return ok();
        Object.assign(t.proposal_version_overview[0], { current_version_no: 2, is_current: false });
        t.proposal_version_overview.push(asRows([draftAtTariff({ id: V2, version_no: 2, current_version_no: 2, latest_sent_version_no: 1,
          created_at: "2026-12-22T06:00:00+00:00" })])[0]);
        t.proposal_lines.push(asRows([edLine({ id: uid(6480), version_id: V2 })])[0]);
        return ok(V2);
      },
    });
    const sheet = await openFrom("Sent", "Make changes", "Start version 2");
    await click(button(sheet, "Start version 2"));
    await waitFor(() => expect(rpcCalls(fake, "start_proposal_version").length).toBe(1));
    expect(bodyOf(fake, "start_proposal_version")).toEqual({ p_proposal: P });
    expect(await toast("Version 2 started as a draft")).toBeTruthy();
    await waitFor(() => expect(where()).toBe(`/proposals/${P}/versions/2`));
    const h1 = await screen.findByRole("heading", { level: 1, name: "Proposal PR-00041" });
    await waitFor(() => expect(document.activeElement).toBe(h1));
  });

  it('S-MC-EXISTS (draft_exists): the database text in role="alert"; footer "Open version 2" · "Close"; "Open version 2" opens it', async () => {
    open({ versions: [sent()], rpc: (fn) => (fn === "start_proposal_version" ? refuse(stub("draft_exists"), "draft_exists") : ok()) },
      `/proposals/${P}/versions/1`);
    const sheet = await openFrom("Sent", "Make changes", "Start version 2");
    await click(button(sheet, "Start version 2"));
    const alert = await within(sheet).findByRole("alert");
    expect(textOf(alert)).toContain(stub("draft_exists"));
    expect(textButtons(sheet)).toEqual(["Open version 2", "Close"]);
    expect(textOf(sheet)).not.toContain(MC_GENERIC);
    await click(button(sheet, "Open version 2"));
    await waitFor(() => expect(where()).toBe(`/proposals/${P}/versions/2`));
  });

  it.each(["proposal_accepted", "proposal_discarded", "approval_waiting_exists", "lead_closed"])(
    'S-MC-ERROR %s (AC-16, AC-U5): the database text in role="alert", footer "Close", the page read again', async (code) => {
      const { fake } = open({ versions: [sent()], rpc: (fn) => (fn === "start_proposal_version" ? refuse(stub(code), code) : ok()) });
      const sheet = await openFrom("Sent", "Make changes", "Start version 2");
      await click(button(sheet, "Start version 2"));
      await codedShown(sheet, code, MC_GENERIC);
      expect(textOf(sheet)).not.toContain("Start a new proposal from the lead instead.");
      await closeAndRefetched(sheet, fake, "start_proposal_version");
    });

  it('S-MC-ERROR line_not_offered: the database text in role="alert", plus the added sentence "Start a new proposal from the lead instead."; footer "Close"', async () => {
    const { fake } = open({ versions: [sent()], rpc: (fn) => (fn === "start_proposal_version" ? refuse(stub("line_not_offered"), "line_not_offered") : ok()) });
    const sheet = await openFrom("Sent", "Make changes", "Start version 2");
    await click(button(sheet, "Start version 2"));
    await codedShown(sheet, "line_not_offered", MC_GENERIC);
    expect(textOf(sheet)).toContain("Start a new proposal from the lead instead.");
    await closeAndRefetched(sheet, fake, "start_proposal_version");
  });

  it('S-MC-ERROR, no code: "Couldn\'t start a new version. Try again." outside role="alert"; footer unchanged', async () => {
    open({ versions: [sent()], rpc: (fn) => (fn === "start_proposal_version" ? uncoded : ok()) });
    const sheet = await openFrom("Sent", "Make changes", "Start version 2");
    await click(button(sheet, "Start version 2"));
    const note = await within(sheet).findByText(MC_GENERIC);
    expect(note.closest('[role="alert"]')).toBeNull();
    expect(textOf(sheet)).not.toContain("E2E unexpected failure");
    expect(textButtons(sheet)).toEqual(["Cancel", "Start version 2"]);
  });
});

// =============================================================================================
describe("Withdraw request from the proposal page (ux §7.6; A-R2)", () => {
  const withdrawRpc: Rpc = (fn, _a, t) => {
    if (fn !== "withdraw_approval") return ok();
    Object.assign(t.proposal_version_overview[0], withdrawnVersion());
    Object.assign(t.approval_overview[0], withdrawnReq());
    return ok();
  };

  it("A-R2 (1): 04's APPROVAL_REFRESH includes \"proposals\"", () => {
    expect(APPROVAL_REFRESH).toContain("proposals");
  });

  it("A-R2 (2): after 04's withdraw_approval the version (proposal_version_overview) is read again", async () => {
    const req = waitingReq() as unknown as ApprovalRow;
    // The page and 04's sheet share one query client, as when the sheet opens from the page
    const shared = open({ versions: [waitingVersion()], lines: [belowLine()], requests: [waitingReq()], rpc: withdrawRpc,
      ui: <><ProposalPage /><WithdrawSheet request={req} onClose={() => {}} /></> });
    const sheet = await screen.findByRole("dialog", { name: "Withdraw request" });
    await screen.findByRole("heading", { level: 2, name: "Waiting for approval" });
    await change(fieldBy<HTMLTextAreaElement>(sheet, "Why you're withdrawing"), "E2E withdraw: the client asked for a cabin instead");
    await click(button(sheet, "Withdraw request"));
    await waitFor(() => expect(rpcCalls(shared.fake, "withdraw_approval").length).toBe(1));
    expect(await toast("Request withdrawn")).toBeTruthy();
    await settle();
    expect(readsAfter(shared.fake, "withdraw_approval")).toBeGreaterThanOrEqual(1);
  });

  it('S-WD-SUCCESS: "Withdraw request" opens 04\'s sheet with the N7 text; toast "Request withdrawn"; the page shows "Approval request withdrawn"; focus on its heading (AC-U3)', async () => {
    const { fake } = open({ versions: [waitingVersion()], lines: [belowLine()], requests: [waitingReq()], rpc: withdrawRpc });
    const sheet = await openFrom("Waiting for approval", "Withdraw request", "Withdraw request");
    await waitFor(() => expect(textOf(sheet)).toContain("The request to approve proposal PR-00041, version 1 closes without a decision. This version can't be sent unless you ask again or make changes."));
    await change(fieldBy<HTMLTextAreaElement>(sheet, "Why you're withdrawing"), "E2E withdraw: the client asked for a cabin instead");
    await click(button(sheet, "Withdraw request"));
    await waitFor(() => expect(rpcCalls(fake, "withdraw_approval").length).toBe(1));
    expect(bodyOf(fake, "withdraw_approval")).toEqual({ p_request: REQ1, p_reason: "E2E withdraw: the client asked for a cabin instead" });
    expect(await toast("Request withdrawn")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Withdraw request" })).toBeNull());
    await screen.findByRole("heading", { level: 2, name: "Approval request withdrawn" });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Approval request withdrawn" })));
  });
});
