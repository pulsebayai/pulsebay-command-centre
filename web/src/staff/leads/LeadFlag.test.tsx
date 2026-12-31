// The lead page's flag banner, extended strip, "Ask for more time" and "Withdraw request" sheets
// (web/src/staff/leads/LeadFlag.tsx, approvals/WithdrawSheet.tsx), the Won and Lost sheets' extra line
// (LeadDetail.tsx) and D8's lead-page focus: spec 04 AC-1/AC-5/AC-9 (screens), AC-23, AC-U1, AC-U4
// (Enter adds a newline), AC-U5, AC-U8 and UX §2 A1–A4, §3; plan step 4a, against step 4b's interfaces
// and decisions D7 (state order) and D8. Tester-owned.
// Red until 4b: "./LeadFlag" doesn't exist (Failed to resolve import "./LeadFlag"); once it does,
// the Won and Lost cases fail with "WonSheet is not exported" / "LostSheet is not exported".
//
// The signed-in user comes through AuthCtx (D4; web/src/fixtures/signed-in.tsx). Settings, RPCs and
// (for the D8 page cases) every table the lead page reads come from the fake PostgREST
// (web/src/fixtures/postgrest.ts). The settings are deliberately not the defaults (3 attempts,
// 25 silent days, 5 escalation working days), so a literal 4, 30 or 3 in the screen shows up here.
// Every person and row is made up; waits are on state only.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://leadflag-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://leadflag-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { LeadFlag } from "./LeadFlag";
import LeadDetail, * as leadDetailModule from "./LeadDetail";
import type { Lead, LeadExtension } from "./data";
import type { ApprovalRow } from "../approvals/data";
import { addDays, fmtDate, todayIST } from "../../shared/format";
import { fakePostgrest, type FakeAnswer, type FakeRow } from "../../fixtures/postgrest";
import {
  BOTH_SUPERS, LEAD_ID, PEOPLE, STAFF, STAFF_TWO, SUPER_A, SUPER_B, approvalRow, decidedRow, leadRow, renderSignedIn, textOf,
} from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

const OLD_SENTENCE = "Super-admin extensions arrive with the approvals queue.";
const SETTINGS = [
  { key: "close_or_extend_attempts", value: 3 },
  { key: "close_or_extend_silent_days", value: 25 },
  { key: "escalation_working_days", value: 5 },
];
const MAX = () => addDays(todayIST(), 25);
/** Flagged by 3 unanswered attempts: "3 attempts without a reply" with the setting, "No reply for 12 days" with a literal 4 */
const flagged = (over: Partial<Lead> = {}) => leadRow({ attempts: 3, unanswered_attempts: 3, ...over });

type Rpc = (fn: string, args: unknown) => FakeAnswer | Promise<FakeAnswer>;
const refuse = (message: string, hint: string | null): FakeAnswer => ({ status: 400, body: { code: "P0001", details: null, hint, message } });

function ext(over: Partial<LeadExtension> = {}): LeadExtension {
  return { lead_id: LEAD_ID, extended_until: null, extended_at: null, extension_active: false, extension_count: 0, extension_waiting: false, ...over };
}
const rows = (...r: FakeRow[]) => r as unknown as ApprovalRow[];

/** Renders LeadFlag alone with the given props, the fake's settings and RPC answers. */
function flag(opts: { lead?: Lead; ext?: LeadExtension | null; requests?: ApprovalRow[]; me?: typeof STAFF;
  settings?: FakeRow[]; rpc?: Rpc }) {
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { settings: opts.settings ?? SETTINGS },
    rpc: opts.rpc ?? (() => ({ status: 200, body: null })),
  });
  vi.stubGlobal("fetch", fake.fetch);
  const view = renderSignedIn(
    <LeadFlag lead={opts.lead ?? flagged()} ext={"ext" in opts ? opts.ext : null} requests={"requests" in opts ? opts.requests : []} people={PEOPLE} />,
    { me: opts.me ?? STAFF },
  );
  return { ...view, fake, text: () => textOf(view.container) };
}

/** Lets pending requests finish (two macrotask turns; no wall-clock wait). */
async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

/** Waits for the settings to reach the screen: the first line uses close_or_extend_attempts = 3. */
const settingsShown = (text: () => string) => waitFor(() => expect(text()).toContain("3 attempts without a reply."));

const rpcCalls = (fake: ReturnType<typeof fakePostgrest>, fn: string) => fake.requests.filter((r) => r.path === `/rest/v1/rpc/${fn}`);
/** AC-U1: the single control wrapped by the Field <label> whose caption is exactly `caption` (null if none). The label's
 *  full text also holds the hint, so getByLabelText's exact match can't be used. */
function fieldIn(scope: HTMLElement, caption: string): HTMLInputElement | HTMLTextAreaElement | null {
  const labels = Array.from(scope.querySelectorAll("label")).filter((l) => l.firstElementChild && textOf(l.firstElementChild) === caption);
  if (labels.length > 1) throw new Error(`more than one label "${caption}"`);
  if (!labels.length) return null;
  const controls = labels[0].querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, select, textarea");
  if (controls.length !== 1) throw new Error(`label "${caption}" wraps ${controls.length} controls`);
  return controls[0];
}
const field = (scope: HTMLElement, caption: string) => {
  const f = fieldIn(scope, caption);
  if (!f) throw new Error(`no field labelled "${caption}"`);
  return f;
};
const textButton = (scope: HTMLElement, label: string) =>
  within(scope).queryAllByRole("button").filter((b) => textOf(b) === label);

// ---------------------------------------------------------------------------------------------
describe("banner states (AC-23, A1, A2; D7 order)", () => {
  it("S-L-FLAG: first line from the attempts setting, the ask line with {deciders}, and \"Ask for more time\"", async () => {
    const { text } = flag({});
    await settingsShown(text);
    expect(text()).toContain("Close or extend");
    expect(text()).toContain(`Close it as lost with a reason, or ask ${BOTH_SUPERS} for more time if there's a real chance.`);
    expect(screen.getByRole("button", { name: "Ask for more time" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Withdraw request" })).toBeNull();
    expect(text()).not.toContain(OLD_SENTENCE);
  });

  it("S-L-FLAG by silence: \"No reply for {n} days.\" when unanswered attempts are under the setting", async () => {
    const { text } = flag({ lead: leadRow({ unanswered_attempts: 2, silent_days: 32 }) });
    await waitFor(() => expect(text()).toContain("No reply for 32 days."));
    expect(text()).not.toContain("attempts without a reply");
    expect(text()).not.toContain(OLD_SENTENCE);
  });

  it("the settings' defaults (4 attempts) apply when the settings have no rows", async () => {
    const { text } = flag({ settings: [], lead: leadRow({ unanswered_attempts: 3, silent_days: 31 }) });
    await settle();
    await waitFor(() => expect(text()).toContain("No reply for 31 days."));
    cleanup();
    const second = flag({ settings: [], lead: leadRow({ unanswered_attempts: 4 }) });
    await settle();
    await waitFor(() => expect(second.text()).toContain("4 attempts without a reply."));
  });

  it("S-L-FLAG-AFTER-REJECT, the viewer's own request: \"Your last request was rejected by …\" and \"Ask again\"", async () => {
    const { text } = flag({ me: STAFF, requests: rows(
      decidedRow(1, "rejected", "2026-12-05T06:00:00+00:00", { requested_by: STAFF.user_id, decision_reason: "E2E not enough interest yet" }),
    ) });
    await settingsShown(text);
    expect(text()).toContain(`Your last request was rejected by ${SUPER_B.full_name} on 5 Dec 2026: "E2E not enough interest yet"`);
    expect(screen.getByRole("button", { name: "Ask again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask for more time" })).toBeNull();
    expect(text()).not.toContain(OLD_SENTENCE);
  });

  it("S-L-FLAG-AFTER-REJECT, someone else's request: \"The last request, from {requester}, was rejected by …\"", async () => {
    const { text } = flag({ me: STAFF_TWO, requests: rows(
      decidedRow(1, "rejected", "2026-12-05T06:00:00+00:00", { requested_by: STAFF.user_id, decision_reason: "E2E not enough interest yet" }),
    ) });
    await settingsShown(text);
    expect(text()).toContain(`The last request, from ${STAFF.full_name}, was rejected by ${SUPER_B.full_name} on 5 Dec 2026: "E2E not enough interest yet"`);
    expect(text()).not.toContain("Your last request");
    expect(screen.getByRole("button", { name: "Ask again" })).toBeTruthy();
  });

  it("a newer rejection wins over an older extension (D7: step 4 before step 5)", async () => {
    const { text } = flag({ ext: ext({ extension_count: 1, extended_until: "2026-11-20" }), requests: rows(
      decidedRow(2, "rejected", "2026-12-05T06:00:00+00:00", { requested_at: "2026-12-04T05:00:00+00:00", decision_reason: "E2E second ask refused" }),
      decidedRow(1, "approved", "2026-11-02T06:00:00+00:00", { requested_at: "2026-11-01T05:00:00+00:00", extend_until: "2026-11-20" }),
    ) });
    await settingsShown(text);
    expect(text()).toContain(`Your last request was rejected by ${SUPER_B.full_name} on 5 Dec 2026: "E2E second ask refused"`);
    expect(text()).not.toContain("has ended");
  });

  it("S-L-FLAG-AFTER-EXTENSION: exactly \"The extension until {end date} has ended …\" (no first line) and \"Ask for more time\"", async () => {
    const { text } = flag({ ext: ext({ extension_count: 1, extended_until: "2026-11-30", extended_at: "2026-11-02T06:00:00+00:00" }), requests: rows(
      decidedRow(1, "approved", "2026-11-02T06:00:00+00:00", { extend_until: "2026-11-30" }),
    ) });
    // Spec A1 (line 1003), Sankar's decision 2026-12-10: this state's body is only the A1 text, with no first line.
    const A1 = "The extension until 30 Nov 2026 has ended and there's still no reply. Close it as lost, or ask for more time again.";
    await waitFor(() => expect(text()).toContain(A1));
    // The banner body: the banner's text without its heading and its action buttons
    const heading = screen.getByText("Close or extend");
    const banner = heading.parentElement!.cloneNode(true) as HTMLElement;
    banner.querySelectorAll("h1, h2, h3, h4, button").forEach((n) => n.remove());
    expect(textOf(banner)).toBe(A1);
    expect(textOf(heading.parentElement!)).not.toContain("attempts without a reply");
    expect(textOf(heading.parentElement!)).not.toContain("No reply for");
    expect(screen.getByRole("button", { name: "Ask for more time" })).toBeTruthy();
    expect(text()).not.toContain(OLD_SENTENCE);
    // This body has no settings-driven text any more, so the settings are proved through the Ask sheet it
    // opens: its range comes from close_or_extend_silent_days (25 here, not the default 30).
    fireEvent.click(screen.getByRole("button", { name: "Ask for more time" }));
    const sheet = await screen.findByRole("dialog", { name: "Ask for more time" });
    await waitFor(() => expect(textOf(sheet)).toContain(`Up to 25 days from today (latest ${fmtDate(MAX())}).`));
  });

  describe("S-L-WAITING", () => {
    const waiting = (over: Partial<FakeRow> = {}) => rows(approvalRow(1, { extend_until: "2026-12-31", requested_at: "2026-12-01T05:00:00+00:00",
      waiting_working_days: 2, ...over }));

    it("the requester (staff): the waiting line with {deciders}, \"Withdraw request\", no \"Decide in Approvals\", no Overdue", async () => {
      const { text } = flag({ me: STAFF, requests: waiting(), ext: ext({ extension_waiting: true }) });
      await settingsShown(text);
      expect(text()).toContain(`${STAFF.full_name} asked ${BOTH_SUPERS} for more time until 31 Dec 2026 on 1 Dec 2026. Waiting 2 working days.`);
      expect(screen.getByRole("button", { name: "Withdraw request" })).toBeTruthy();
      expect(screen.queryByRole("link", { name: "Decide in Approvals" })).toBeNull();
      expect(text()).not.toContain("Overdue");
      expect(text()).not.toContain("It has waited longer than");
      expect(screen.queryByRole("button", { name: "Ask for more time" })).toBeNull();
      expect(text()).not.toContain(OLD_SENTENCE);
    });

    it("another staff user: neither \"Withdraw request\" nor \"Decide in Approvals\"", async () => {
      const { text } = flag({ me: STAFF_TWO, requests: waiting(), ext: ext({ extension_waiting: true }) });
      await settingsShown(text);
      expect(text()).toContain(`${STAFF.full_name} asked ${BOTH_SUPERS} for more time until 31 Dec 2026 on 1 Dec 2026.`);
      expect(screen.queryByRole("button", { name: "Withdraw request" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Decide in Approvals" })).toBeNull();
    });

    it("a super admin on someone else's request: \"Withdraw request\" and \"Decide in Approvals\" linking to /approvals", async () => {
      const { text } = flag({ me: SUPER_A, requests: waiting(), ext: ext({ extension_waiting: true }) });
      await settingsShown(text);
      expect(screen.getByRole("button", { name: "Withdraw request" })).toBeTruthy();
      expect(screen.getByRole("link", { name: "Decide in Approvals" }).getAttribute("href")).toBe("/approvals");
    });

    it("a super admin's own request (10 AC-8): who was told, \"Withdraw request\" and \"Decide in Approvals\"", async () => {
      const { text } = flag({ me: SUPER_A, requests: waiting({ requested_by: SUPER_A.user_id, requester_name: SUPER_A.full_name }),
        ext: ext({ extension_waiting: true }) });
      await settingsShown(text);
      expect(text()).toContain(`${SUPER_A.full_name} asked ${SUPER_B.full_name} for more time until 31 Dec 2026 on 1 Dec 2026. Waiting 2 working days.`);
      expect(screen.getByRole("button", { name: "Withdraw request" })).toBeTruthy();
      expect(screen.getByRole("link", { name: "Decide in Approvals" }).getAttribute("href")).toBe("/approvals");
    });

    it("overdue: the Overdue badge and \"It has waited longer than {escalation setting} working days.\"", async () => {
      const { text } = flag({ requests: waiting({ waiting_working_days: 6, overdue: true }), ext: ext({ extension_waiting: true }) });
      await settingsShown(text);
      expect(text()).toContain("Waiting 6 working days.");
      expect(text()).toContain("Overdue");
      expect(text()).toContain("It has waited longer than 5 working days.");
    });
  });

  it("S-L-EXTENDED: the info strip from the approved request matching extended_until; no flag, no actions", async () => {
    const { text, container } = flag({ lead: leadRow({ close_or_extend: false, unanswered_attempts: 0 }),
      ext: ext({ extension_active: true, extension_count: 2, extended_until: "2026-12-28", extended_at: "2026-12-02T06:00:00+00:00" }),
      requests: rows(
        decidedRow(2, "approved", "2026-12-02T06:00:00+00:00", { extend_until: "2026-12-28", decision_reason: "E2E board meets on 20 Dec" }),
        decidedRow(1, "approved", "2026-11-02T06:00:00+00:00", { extend_until: "2026-11-25", decided_by: SUPER_A.user_id,
          decider_name: SUPER_A.full_name, decision_reason: "E2E first extension" }),
      ) });
    await settle();
    await waitFor(() => expect(text()).toContain("Extended until 28 Dec 2026"));
    expect(text()).toContain(`Approved by ${SUPER_B.full_name} on 2 Dec 2026: "E2E board meets on 20 Dec". The lead isn't flagged until then. Unanswered attempts are counted again from 2 Dec 2026.`);
    expect(text()).not.toContain("E2E first extension");
    expect(text()).not.toContain("Close or extend");
    expect(container.querySelectorAll("button, a").length).toBe(0);
    expect(text()).not.toContain(OLD_SENTENCE);
  });

  it("no banner: open, not flagged, not extended", async () => {
    const { container } = flag({ lead: leadRow({ close_or_extend: false, unanswered_attempts: 0 }), ext: ext(), requests: [] });
    await settle();
    expect(textOf(container)).toBe("");
  });

  it("no banner: a closed lead, even with the flag column set (D7 step 1)", async () => {
    const { container } = flag({ lead: leadRow({ stage: "lost", is_open: false, closed_at: "2026-12-02T05:00:00+00:00" }), ext: ext(), requests: [] });
    await settle();
    expect(textOf(container)).toBe("");
  });

  it("no banner: a waiting request on a lead that is no longer flagged (D7 step 8)", async () => {
    const { container } = flag({ lead: leadRow({ close_or_extend: false, unanswered_attempts: 0 }), ext: ext({ extension_waiting: true }),
      requests: rows(approvalRow(1)) });
    await settle();
    expect(textOf(container)).toBe("");
  });

  it("requests still loading on a flagged lead: the heading and first line only, no actions (D7 step 2)", async () => {
    const { text, container } = flag({ ext: undefined, requests: undefined });
    await settingsShown(text);
    expect(text()).toContain("Close or extend");
    expect(container.querySelectorAll("button, a").length).toBe(0);
    expect(text()).not.toContain("for more time");
    cleanup();
    const second = flag({ ext: ext(), requests: undefined });
    await settingsShown(second.text);
    expect(second.container.querySelectorAll("button, a").length).toBe(0);
  });

  it("requests still loading on a lead that isn't flagged: nothing (D7 step 2)", async () => {
    const { container } = flag({ lead: leadRow({ close_or_extend: false }), ext: undefined, requests: undefined });
    await settle();
    expect(textOf(container)).toBe("");
  });
});

// ---------------------------------------------------------------------------------------------
describe("\"Ask for more time\" sheet (A3; AC-1 screen, AC-U1, AC-U4, AC-U5, AC-U8)", () => {
  async function openAsk(opts: Parameters<typeof flag>[0] = {}) {
    const view = flag(opts);
    await settingsShown(view.text);
    fireEvent.click(screen.getByRole("button", { name: "Ask for more time" }));
    const sheet = await screen.findByRole("dialog", { name: "Ask for more time" });
    const date = field(sheet, "Keep it open until") as HTMLInputElement;
    const reason = field(sheet, "Why it's worth keeping") as HTMLTextAreaElement;
    const send = () => within(sheet).queryByRole("button", { name: "Send request" }) as HTMLButtonElement | null;
    return { ...view, sheet, date, reason, send };
  }

  it("staff: the intro, both labelled fields with their hints, the date range and default from the settings", async () => {
    const { sheet, date, reason } = await openAsk({ me: STAFF });
    const t = textOf(sheet);
    expect(t).toContain(`${BOTH_SUPERS} will decide. Until then the lead stays flagged, and you can keep working it as normal.`);
    expect(t).not.toContain("You can't approve your own request");
    expect(date.tagName).toBe("INPUT");
    expect(date.type).toBe("date");
    expect(date.min).toBe(addDays(todayIST(), 1));
    expect(date.max).toBe(MAX());
    expect(date.value).toBe(MAX());
    expect(t).toContain(`Up to 25 days from today (latest ${fmtDate(MAX())}). Pick an earlier date if you expect an answer sooner.`);
    expect(reason.tagName).toBe("TEXTAREA");
    expect(reason.rows).toBe(3);
    expect(reason.placeholder).toBe("e.g. They're waiting for budget sign-off at their board meeting on 20 Dec");
    expect(t).toContain(`Required. ${BOTH_SUPERS} see this when they decide.`);
    // AC-U1: no <label> wraps more than one control
    for (const label of Array.from(sheet.querySelectorAll("label"))) {
      expect(label.querySelectorAll("input, select, textarea, button").length).toBeLessThanOrEqual(1);
    }
    expect(within(sheet).getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("a super admin (10 AC-8): they or the other one can decide, and the toast points to Approvals", async () => {
    const { sheet, reason, send, text } = await openAsk({ me: SUPER_A, rpc: () => ({ status: 200, body: "00000000-0000-4000-8000-000000007999" }) });
    expect(text()).toContain("Close it as lost with a reason, or ask for more time if there's a real chance.");
    const t = textOf(sheet);
    expect(t).toContain(`You or ${SUPER_B.full_name} can decide it in Approvals. Until then the lead stays flagged, and you can keep working it as normal.`);
    expect(t).not.toContain("You can't approve your own request");
    expect(t).toContain("Required. It is kept with the request.");
    fireEvent.change(reason, { target: { value: "E2E they meet on Friday" } });
    await act(async () => { fireEvent.click(send()!); });
    await waitFor(() => expect(textOf(document.body)).toContain("Request sent. You can decide it in Approvals."));
  });

  it("\"Send request\" stays disabled, with the visible hint, until the reason has 10 characters (AC-U8)", async () => {
    const { sheet, reason, send } = await openAsk();
    expect(send()!.disabled).toBe(true);
    expect(textOf(sheet)).toContain("Add a reason of at least 10 characters to send.");
    fireEvent.change(reason, { target: { value: "E2E 6789" } }); // 8 characters
    expect(send()!.disabled).toBe(true);
    fireEvent.change(reason, { target: { value: "  E2E 6789  " } }); // 8 once trimmed
    expect(send()!.disabled).toBe(true);
    fireEvent.change(reason, { target: { value: "E2E 678901" } }); // 10 characters
    expect(send()!.disabled).toBe(false);
    expect(textOf(sheet)).not.toContain("Add a reason of at least 10 characters to send.");
  });

  it("\"Send request\" is disabled without a valid date", async () => {
    const { date, reason, send } = await openAsk();
    fireEvent.change(reason, { target: { value: "E2E a reason long enough" } });
    fireEvent.change(date, { target: { value: "" } });
    expect(send()!.disabled).toBe(true);
  });

  it("Enter in the reason adds a new line and doesn't send (AC-U4)", async () => {
    const { fake, reason, send } = await openAsk();
    fireEvent.change(reason, { target: { value: "E2E line one is here" } });
    fireEvent.keyDown(reason, { key: "Enter", code: "Enter" });
    fireEvent.keyPress(reason, { key: "Enter", code: "Enter", charCode: 13 });
    fireEvent.change(reason, { target: { value: "E2E line one is here\nline two" } });
    await settle();
    expect(rpcCalls(fake, "request_lead_extension").length).toBe(0);
    expect(screen.getByRole("dialog", { name: "Ask for more time" })).toBeTruthy();
    expect(reason.value).toBe("E2E line one is here\nline two");
    await act(async () => { fireEvent.click(send()!); });
    await waitFor(() => expect(rpcCalls(fake, "request_lead_extension").length).toBe(1));
    expect(rpcCalls(fake, "request_lead_extension")[0].body).toEqual({ p_lead: LEAD_ID, p_until: MAX(), p_reason: "E2E line one is here\nline two" });
  });

  it("S-ASK-SENDING: both fields read-only and \"Send request\" busy while the request is on its way", async () => {
    let answer: (a: FakeAnswer) => void = () => {};
    const { date, reason, send } = await openAsk({ rpc: () => new Promise<FakeAnswer>((r) => { answer = r; }) });
    fireEvent.change(reason, { target: { value: "E2E they meet on Friday" } });
    await act(async () => { fireEvent.click(send()!); });
    await waitFor(() => expect(reason.readOnly).toBe(true));
    expect(date.readOnly).toBe(true);
    expect(send()!.disabled).toBe(true);
    await act(async () => { answer({ status: 200, body: "00000000-0000-4000-8000-000000007999" }); });
  });

  it("S-ASK-SUCCESS: sends the lead, date and reason, closes, and toasts \"Request sent to {deciders}\"", async () => {
    const { fake, date, reason, send } = await openAsk({ rpc: () => ({ status: 200, body: "00000000-0000-4000-8000-000000007999" }) });
    const until = addDays(todayIST(), 7);
    fireEvent.change(date, { target: { value: until } });
    fireEvent.change(reason, { target: { value: "E2E they meet on Friday" } });
    await act(async () => { fireEvent.click(send()!); });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ask for more time" })).toBeNull());
    expect(rpcCalls(fake, "request_lead_extension").map((r) => r.body)).toEqual([{ p_lead: LEAD_ID, p_until: until, p_reason: "E2E they meet on Friday" }]);
    await waitFor(() => expect(textOf(document.body)).toContain(`Request sent to ${BOTH_SUPERS}`));
  });

  describe("S-ASK-ERROR: the database's message in role=\"alert\", entries kept (AC-U5)", () => {
    const cases: [string, () => string, boolean][] = [
      ["approval_waiting_exists", () => `${STAFF_TWO.full_name} already asked for more time on this lead. Withdraw that request first if it needs changing.`, true],
      ["lead_not_flagged", () => "This lead isn't flagged any more, so it doesn't need more time.", false],
      ["lead_closed", () => "This lead was closed, so it can't be extended.", false],
      ["date_out_of_range", () => `Pick a date between tomorrow and ${fmtDate(MAX())}.`, false],
    ];
    for (const [hint, message, closeOnly] of cases) {
      it(`${hint}${closeOnly ? ", and the footer becomes \"Close\"" : ""}`, async () => {
        const { sheet, date, reason, send } = await openAsk({ rpc: () => refuse(message(), hint) });
        fireEvent.change(reason, { target: { value: "E2E they meet on Friday" } });
        await act(async () => { fireEvent.click(send()!); });
        const alert = await within(sheet).findByRole("alert");
        expect(textOf(alert)).toContain(message());
        expect(screen.getByRole("dialog", { name: "Ask for more time" })).toBe(sheet);
        expect(reason.value).toBe("E2E they meet on Friday");
        expect(date.value).toBe(MAX());
        if (closeOnly) {
          expect(send()).toBeNull();
          expect(textButton(sheet, "Close").length).toBe(1);
        } else {
          expect(send()).not.toBeNull();
        }
      });
    }

    it("approval_waiting_exists: \"Close\" closes the sheet and refreshes the approvals", async () => {
      const { sheet, reason, send, client } = await openAsk({ rpc: () => refuse(`${STAFF_TWO.full_name} already asked for more time on this lead. Withdraw that request first if it needs changing.`, "approval_waiting_exists") });
      const spy = vi.spyOn(client, "invalidateQueries");
      fireEvent.change(reason, { target: { value: "E2E they meet on Friday" } });
      await act(async () => { fireEvent.click(send()!); });
      await within(sheet).findByRole("alert");
      await act(async () => { fireEvent.click(textButton(sheet, "Close")[0]); });
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ask for more time" })).toBeNull());
      const keys = spy.mock.calls.map((c) => (c[0] as { queryKey?: unknown[] } | undefined)?.queryKey?.[0]);
      expect(keys).toContain("approvals");
      expect(keys).toContain("lead_extension_state");
    });

    it("no hint: \"Couldn't send the request. Check your connection and try again.\" and the server's message", async () => {
      const { sheet, reason, send } = await openAsk({ rpc: () => refuse("E2E something unexpected happened", null) });
      fireEvent.change(reason, { target: { value: "E2E they meet on Friday" } });
      await act(async () => { fireEvent.click(send()!); });
      await waitFor(() => expect(textOf(sheet)).toContain("Couldn't send the request. Check your connection and try again."));
      expect(textOf(sheet)).toContain("E2E something unexpected happened");
      expect(reason.value).toBe("E2E they meet on Friday");
      expect(send()).not.toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------------------------
describe("\"Withdraw request\" sheet from the banner (A4; AC-9 screen, AC-U1, AC-U5)", () => {
  async function openWithdraw(rpc: Rpc) {
    const view = flag({ me: STAFF, requests: rows(approvalRow(1, { extend_until: "2026-12-31" })), ext: ext({ extension_waiting: true }), rpc });
    await settingsShown(view.text);
    fireEvent.click(screen.getByRole("button", { name: "Withdraw request" }));
    const sheet = await screen.findByRole("dialog", { name: "Withdraw request" });
    return { ...view, sheet };
  }

  it("the text, the labelled field, \"Keep it\" and \"Withdraw request\"; the request id and reason are sent", async () => {
    const { sheet, fake } = await openWithdraw(() => ({ status: 200, body: null }));
    expect(textOf(sheet)).toContain("The request for more time until 31 Dec 2026 closes without a decision. You can ask again later.");
    const box = field(sheet, "Why you're withdrawing") as HTMLTextAreaElement;
    expect(box.tagName).toBe("TEXTAREA");
    expect(within(sheet).getByRole("button", { name: "Keep it" })).toBeTruthy();
    const confirm = within(sheet).getByRole("button", { name: "Withdraw request" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(box, { target: { value: "E2" } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(box, { target: { value: "E2E they replied" } });
    expect(confirm.disabled).toBe(false);
    await act(async () => { fireEvent.click(confirm); });
    await waitFor(() => expect(rpcCalls(fake, "withdraw_approval").length).toBe(1));
    expect(rpcCalls(fake, "withdraw_approval")[0].body).toEqual({ p_request: approvalRow(1).id, p_reason: "E2E they replied" });
    await waitFor(() => expect(textOf(document.body)).toContain("Request withdrawn"));
  });

  it("S-WD-ALREADY-DECIDED: the database's message in role=\"alert\" in place of the field; the footer becomes \"Close\"", async () => {
    const message = `${SUPER_B.full_name} already approved this request at 3 Dec 2026, 4:10 pm, so it can't be withdrawn.`;
    const { sheet } = await openWithdraw(() => refuse(message, "approval_already_decided"));
    fireEvent.change(field(sheet, "Why you're withdrawing"), { target: { value: "E2E they replied" } });
    await act(async () => { fireEvent.click(within(sheet).getByRole("button", { name: "Withdraw request" })); });
    const alert = await within(sheet).findByRole("alert");
    expect(textOf(alert)).toContain(message);
    expect(fieldIn(sheet, "Why you're withdrawing")).toBeNull();
    expect(within(sheet).queryByRole("button", { name: "Withdraw request" })).toBeNull();
    expect(textButton(sheet, "Close").length).toBe(1);
  });

  it("S-WD-ERROR: any other error says \"Couldn't withdraw the request. Try again.\"", async () => {
    const { sheet } = await openWithdraw(() => refuse("E2E something unexpected happened", null));
    fireEvent.change(field(sheet, "Why you're withdrawing"), { target: { value: "E2E they replied" } });
    await act(async () => { fireEvent.click(within(sheet).getByRole("button", { name: "Withdraw request" })); });
    await waitFor(() => expect(textOf(sheet)).toContain("Couldn't withdraw the request. Try again."));
    expect(field(sheet, "Why you're withdrawing")).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------
describe("Won and Lost sheets: the extra line only while a request is waiting (AC-23, S-L-NOLONGER)", () => {
  const LINE = "The waiting request for more time will close as no longer needed.";
  const exported = <T,>(x: T | undefined, name: string): T => { if (!x) throw new Error(`${name} is not exported`); return x; };

  function sheet(which: "WonSheet" | "LostSheet", requestWaiting: boolean) {
    const Sheet = exported(which === "WonSheet" ? leadDetailModule.WonSheet : leadDetailModule.LostSheet, which);
    const fake = fakePostgrest({ url: SUPABASE_URL, tables: { ref_items: [], settings: SETTINGS } });
    vi.stubGlobal("fetch", fake.fetch);
    renderSignedIn(<Sheet lead={leadRow()} onClose={() => {}} requestWaiting={requestWaiting} />, { me: STAFF });
  }

  it("WonSheet with a waiting request shows the line", () => {
    sheet("WonSheet", true);
    expect(textOf(screen.getByRole("dialog", { name: "Mark as won" }))).toContain(LINE);
  });
  it("WonSheet without one doesn't", () => {
    sheet("WonSheet", false);
    expect(textOf(screen.getByRole("dialog", { name: "Mark as won" }))).not.toContain(LINE);
  });
  it("LostSheet with a waiting request shows the line", () => {
    sheet("LostSheet", true);
    expect(textOf(screen.getByRole("dialog", { name: "Close as lost" }))).toContain(LINE);
  });
  it("LostSheet without one doesn't", () => {
    sheet("LostSheet", false);
    expect(textOf(screen.getByRole("dialog", { name: "Close as lost" }))).not.toContain(LINE);
  });
});

// ---------------------------------------------------------------------------------------------
// D8 on the lead page: after a successful Ask or Withdraw, focus goes to the banner heading
// "Close or extend" when the banner is still shown, else to the Extensions heading. Rendered as the
// whole lead page (LeadDetail at /leads/:id) on the fake, whose RPCs change the tables the way the
// database would, so the refetch decides which target exists.
describe("focus after a successful Ask or Withdraw (D8, lead page)", () => {
  function page(opts: { lead: Lead; requests: FakeRow[]; ext: LeadExtension | null; rpc: (fn: string, t: { lead: Lead[]; requests: FakeRow[]; ext: FakeRow[] }) => FakeAnswer }) {
    const t = { lead: [opts.lead], requests: opts.requests, ext: (opts.ext ? [opts.ext] : []) as FakeRow[] };
    const fake = fakePostgrest({
      url: SUPABASE_URL,
      tables: {
        lead_overview: t.lead as unknown as FakeRow[], approval_overview: t.requests, lead_extension_state: t.ext,
        lead_activities: [], staff_users: PEOPLE as unknown as FakeRow[], settings: SETTINGS,
        ref_items: [], services: [], locations: [], aggregators: [],
      },
      rpc: (fn) => opts.rpc(fn, t),
    });
    vi.stubGlobal("fetch", fake.fetch);
    renderSignedIn(<LeadDetail />, { me: STAFF, route: "/leads/:id", path: `/leads/${LEAD_ID}` });
    return fake;
  }
  const bannerHeading = () => {
    const h = screen.getByText("Close or extend");
    expect(h.getAttribute("tabindex")).toBe("-1");
    return h;
  };
  const extensionsHeading = () => screen.getByRole("heading", { name: "Extensions", level: 2 });

  const asked = (t: { requests: FakeRow[]; ext: FakeRow[] }) => {
    t.requests.push(approvalRow(9, { requested_at: new Date().toISOString(), waiting_working_days: 0 }));
    t.ext.splice(0, t.ext.length, ext({ extension_waiting: true }) as unknown as FakeRow);
  };

  async function ask() {
    fireEvent.click(await screen.findByRole("button", { name: "Ask for more time" }));
    const sheet = await screen.findByRole("dialog", { name: "Ask for more time" });
    fireEvent.change(field(sheet, "Why it's worth keeping"), { target: { value: "E2E they meet on Friday" } });
    await act(async () => { fireEvent.click(within(sheet).getByRole("button", { name: "Send request" })); });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ask for more time" })).toBeNull());
  }

  it("Ask, the lead still flagged (S-L-WAITING): focus on the banner heading", async () => {
    page({ lead: flagged(), requests: [], ext: null, rpc: (fn, t) => {
      if (fn !== "request_lead_extension") return refuse(`E2E unexpected ${fn}`, null);
      asked(t);
      return { status: 200, body: approvalRow(9).id };
    } });
    await ask();
    await screen.findByRole("button", { name: "Withdraw request" });
    await waitFor(() => expect(document.activeElement).toBe(bannerHeading()));
  });

  it("Ask, the lead no longer flagged after the refresh: focus on the Extensions heading", async () => {
    page({ lead: flagged(), requests: [], ext: null, rpc: (fn, t) => {
      if (fn !== "request_lead_extension") return refuse(`E2E unexpected ${fn}`, null);
      asked(t);
      t.lead[0] = flagged({ close_or_extend: false, unanswered_attempts: 0, last_reply_at: new Date().toISOString() });
      return { status: 200, body: approvalRow(9).id };
    } });
    await ask();
    await waitFor(() => expect(screen.queryByText("Close or extend")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(extensionsHeading()));
  });

  const withdrawn = (t: { requests: FakeRow[]; ext: FakeRow[] }) => {
    t.requests[0] = decidedRow(1, "withdrawn", new Date().toISOString(), { decided_by: STAFF.user_id, decider_name: STAFF.full_name, decision_reason: "E2E they replied" });
    t.ext.splice(0, t.ext.length, ext() as unknown as FakeRow);
  };
  async function confirmWithdraw() {
    const sheet = await screen.findByRole("dialog", { name: "Withdraw request" });
    fireEvent.change(field(sheet, "Why you're withdrawing"), { target: { value: "E2E they replied" } });
    await act(async () => { fireEvent.click(within(sheet).getByRole("button", { name: "Withdraw request" })); });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Withdraw request" })).toBeNull());
  }

  it("Withdraw from the banner, the lead still flagged (back to S-L-FLAG): focus on the banner heading", async () => {
    page({ lead: flagged(), requests: [approvalRow(1)], ext: ext({ extension_waiting: true }), rpc: (fn, t) => {
      if (fn !== "withdraw_approval") return refuse(`E2E unexpected ${fn}`, null);
      withdrawn(t);
      return { status: 200, body: null };
    } });
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw request" }));
    await confirmWithdraw();
    await screen.findByRole("button", { name: "Ask for more time" });
    await waitFor(() => expect(document.activeElement).toBe(bannerHeading()));
  });

  it("Withdraw from the Extensions card on a lead that isn't flagged (no banner): focus on the Extensions heading", async () => {
    page({ lead: leadRow({ close_or_extend: false, unanswered_attempts: 0 }), requests: [approvalRow(1)], ext: ext({ extension_waiting: true }), rpc: (fn, t) => {
      if (fn !== "withdraw_approval") return refuse(`E2E unexpected ${fn}`, null);
      withdrawn(t);
      return { status: 200, body: null };
    } });
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw" }));
    await confirmWithdraw();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull());
    expect(screen.queryByText("Close or extend")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(extensionsHeading()));
  });
});
