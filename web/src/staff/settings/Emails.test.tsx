// Settings → Emails (web/src/staff/settings/Emails.tsx): 06b AC-18 to AC-20 and the spec's "Emails tab states".
// Tester-owned; every person, address and record is made up, and nothing is sent.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://emails-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://emails-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { EmailsTab } from "./Emails";
import { FreshCtx } from "../auth/Reverify";
import { addDays, fmtDate, todayIST } from "../../shared/format";
import { fakePostgrest, type FakeAnswer, type FakeRow } from "../../fixtures/postgrest";
import { PEOPLE, STAFF, SUPER_A, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
/** A made-up record of today's digest to STAFF. The content column is there so a test can prove it is never asked for */
const record = (n: number, over: FakeRow = {}): FakeRow => ({
  id: uid(8000 + n), kind: "daily_digest", for_day: todayIST(), user_id: STAFF.user_id, to_email: STAFF.email, status: "sent", reason: null,
  attempts: 1, created_at: minutesAgo(30), finished_at: minutesAgo(29), payload: null, ...over,
});

type Options = { on?: boolean; rows?: FakeRow[]; rpc?: (fn: string) => FakeAnswer | undefined; broken?: () => boolean; fresh?: () => Promise<void>; settings?: Record<string, unknown> };
async function tab({ on = true, rows = [], rpc, broken, fresh = async () => {}, settings }: Options = {}) {
  const calls: [string, unknown][] = [];
  const health = { on, warning: false, last_run_at: null };
  const stored = Object.entries(settings ?? {}).map(([key, value]) => ({ key, value }) as FakeRow);
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { email_outbox: rows, staff_users: PEOPLE as unknown as FakeRow[], ...(settings && { settings: stored }) },
    rpc: (fn, args) => {
      if (fn !== "email_health") calls.push([fn, args]);
      const answer = rpc?.(fn);
      if (answer) return answer;
      if (fn === "set_instant_emails") {
        const a = args as { p_what: string; p_value: string };
        const key = a.p_what === "approvals" ? "approval_emails_on" : "proposal_emails";
        stored.find((r) => r.key === key)!.value = a.p_what === "approvals" ? a.p_value === "on" : a.p_value;
      }
      if (fn === "set_emails_on") health.on = (args as { p_on: boolean }).p_on;
      return { status: 200, body: fn === "email_health" ? { ...health } : null };
    },
    fail: (req) => (broken?.() && req.path.endsWith("/email_outbox") ? { status: 500, body: { message: "E2E broken" } } : undefined),
  });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<FreshCtx.Provider value={fresh}><EmailsTab /></FreshCtx.Provider>, { me: SUPER_A });
  await screen.findByRole("button", { name: /^Turn (on|off)$/ });
  await waitFor(() => expect(textOf(document.body)).not.toContain("Loading the emails…"));
  return { calls, fake };
}
const click = (name: string | RegExp, inside: HTMLElement = document.body) => act(async () => { fireEvent.click(within(inside).getByRole("button", { name })); });
const items = async (n: number) => { await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(n)); return screen.getAllByRole("listitem").map(textOf); };

describe("AC-18: what was sent", () => {
  it("lists the last 14 days, newest first, with the day, person, email, result and time", async () => {
    const { fake } = await tab({ rows: [
      record(1, { for_day: addDays(todayIST(), -13), kind: "monday_summary", user_id: SUPER_A.user_id, to_email: SUPER_A.email, finished_at: "2026-12-14T03:31:00+00:00" }),
      record(2, { for_day: addDays(todayIST(), -14) }),
      record(3),
    ] });
    const [first, last] = await items(2);
    expect(first).toContain(fmtDate(todayIST()));
    expect(first).toContain(STAFF.full_name);
    expect(first).toContain("Daily digest");
    expect(first).toContain("Sent");
    expect(last).toContain(fmtDate(addDays(todayIST(), -13)));
    expect(last).toContain(SUPER_A.full_name);
    expect(last).toContain("Monday summary");
    expect(last).toContain("9:01 am");
    // The content may name leads: the browser never asks for it
    const read = fake.requests.filter((r) => r.path.endsWith("/email_outbox"));
    expect(read.length).toBeGreaterThan(0);
    for (const r of read) expect(r.url.searchParams.get("select")).not.toMatch(/\*|payload/);
  });
  it.each([
    [{ status: "queued", finished_at: null, attempts: 0 }, "Waiting to send"],
    [{ status: "queued", finished_at: null, attempts: 2, reason: "TooManyRequestsException" }, "Waiting to try again"],
    [{ status: "sending", finished_at: null }, "Sending"],
    [{ status: "skipped", reason: "nothing_due" }, "Not sent: nothing due"],
    [{ status: "skipped", reason: "not_allowed" }, "Not sent: this address isn't on the allowed list"],
    [{ status: "skipped", reason: "test_address" }, "Not sent: this is a made-up address"],
    [{ status: "skipped", reason: "inactive" }, "Not sent: this person no longer has access"],
    [{ status: "failed", reason: "MessageRejected" }, "Failed: Amazon SES refused it (MessageRejected)"],
    [{ status: "failed", reason: "too_late" }, "Failed: too late in the day"],
    [{ status: "failed", reason: "bad_content" }, "Failed: the email couldn't be put together"],
    [{ status: "failed", reason: "content_error" }, "Failed: the email couldn't be put together"],
    [{ status: "failed", reason: "no_ses_key" }, "Failed: the Amazon key isn't set up"],
    [{ status: "failed", reason: "policy_open" }, "Failed: the Amazon key allows more than it should"],
    [{ status: "unsure", reason: "no_result" }, "Not confirmed: it may or may not have arrived"],
  ])("%o reads as words", async (over, words) => {
    await tab({ rows: [record(1, over)] });
    expect((await items(1))[0]).toContain(words);
  });
  it.each([
    [{ status: "queued", finished_at: null, attempts: 0, created_at: minutesAgo(11) }, "Failed: it didn't go within 10 minutes"],
    [{ status: "queued", finished_at: null, attempts: 0, created_at: minutesAgo(9) }, "Waiting to send"],
    [{ status: "failed", reason: "too_late" }, "Failed: it didn't go within 10 minutes"],
    [{ status: "sending", finished_at: null, created_at: minutesAgo(11) }, "Not confirmed: it may or may not have arrived"],
  ])("AC-20: a test email %o is worked out from the time, as no job runs in the afternoon", async (over, words) => {
    await tab({ on: false, rows: [record(1, { kind: "test", ...over })] });
    const [row] = await items(1);
    expect(row).toContain("Test email");
    expect(row).toContain(words);
  });
  it("shows the address when the person is no longer known", async () => {
    await tab({ rows: [record(1, { user_id: null, to_email: "em-gone@example.test" })] });
    expect((await items(1))[0]).toContain("em-gone@example.test");
  });
  it("no records yet: says when the first go", async () => {
    await tab();
    expect(textOf(document.body)).toContain("No emails yet. The first go out at 9:00 am on the next working day.");
  });
  it("no records and switched off: does not promise any", async () => {
    await tab({ on: false });
    expect(textOf(document.body)).toContain("Scheduled emails are off. Nobody gets the daily digest or the Monday summary.");
    expect(textOf(document.body)).toContain("No emails yet.");
    expect(textOf(document.body)).not.toContain("The first go out");
  });
  it("a failed read says so, and can be tried again", async () => {
    let broken = true;
    await tab({ broken: () => broken, rows: [record(1)] });
    await waitFor(() => expect(textOf(document.body)).toContain("Couldn't load the emails."));
    broken = false;
    await click("Try again");
    await items(1);
  });
});

describe("AC-19: the switch", () => {
  it("turning on needs a reason and a fresh code, and names this project", async () => {
    const fresh = vi.fn(async () => {});
    const { calls } = await tab({ on: false, fresh });
    await click("Turn on");
    const sheet = screen.getByRole("dialog", { name: "Turn on scheduled emails" });
    const confirm = within(sheet).getByRole("button", { name: "Turn on" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await act(async () => { fireEvent.change(within(sheet).getByLabelText(/^Reason/), { target: { value: "E2E reason" } }); });
    await click("Turn on", sheet);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([["set_emails_on", { p_on: true, p_project_url: SUPABASE_URL, p_reason: "E2E reason" }]]);
    await waitFor(() => expect(textOf(document.body)).toContain("Scheduled emails are on."));
  });
  it("turning off says what happens to emails still waiting", async () => {
    const { calls } = await tab({ on: true });
    await click("Turn off");
    const sheet = screen.getByRole("dialog", { name: "Turn off scheduled emails" });
    expect(textOf(sheet)).toContain("Any still waiting today are held");
    await act(async () => { fireEvent.change(within(sheet).getByLabelText(/^Reason/), { target: { value: "E2E reason" } }); });
    await click("Turn off", sheet);
    await waitFor(() => expect(calls).toEqual([["set_emails_on", { p_on: false, p_project_url: SUPABASE_URL, p_reason: "E2E reason" }]]));
  });
  it("a refusal stays on the sheet, in the database's words", async () => {
    await tab({ on: false, rpc: (fn) => (fn === "set_emails_on" ? { status: 403, body: { code: "42501", message: "Emails can only be sent from a hosted Supabase project." } } : undefined) });
    await click("Turn on");
    const sheet = screen.getByRole("dialog");
    await act(async () => { fireEvent.change(within(sheet).getByLabelText(/^Reason/), { target: { value: "E2E reason" } }); });
    await click("Turn on", sheet);
    await waitFor(() => expect(textOf(screen.getByRole("dialog"))).toContain("Emails can only be sent from a hosted Supabase project."));
  });
});

describe("AC-20: a test email", () => {
  it("sends the chosen email to the caller only, with the switch off, and without a fresh code", async () => {
    const fresh = vi.fn(async () => {});
    const { calls } = await tab({ on: false, fresh });
    expect(textOf(document.body)).toContain(`It goes to ${SUPER_A.email} only`);
    await click("Monday summary");
    await click("Send me a test email");
    await waitFor(() => expect(calls).toEqual([["send_test_email", { p_kind: "monday_summary", p_project_url: SUPABASE_URL }]]));
    expect(fresh).not.toHaveBeenCalled();
  });
  it("a refusal says why", async () => {
    await tab({ rpc: (fn) => (fn === "send_test_email" ? { status: 403, body: { code: "42501", hint: "too_many_tests", message: "You've sent 20 test emails today. Try again tomorrow." } } : undefined) });
    await click("Send me a test email");
    await waitFor(() => expect(textOf(document.body)).toContain("You've sent 20 test emails today. Try again tomorrow."));
  });
});

// ── 06c: approval emails and proposal emails ──
const SWITCHES = { approval_emails_on: false, proposal_emails: "off" };
/** The Card holding the h2 `name` */
async function card(name: string): Promise<HTMLElement> {
  const h = await screen.findByRole("heading", { level: 2, name });
  return h.closest("section") as HTMLElement;
}
const reason = (sheet: HTMLElement, text = "E2E reason") => act(async () => { fireEvent.change(within(sheet).getByLabelText(/^Reason/), { target: { value: text } }); });

describe("06c AC-22: the approval emails switch", () => {
  it("turning on needs a reason and a fresh code, and names this project", async () => {
    const fresh = vi.fn(async () => {});
    const { calls } = await tab({ settings: SWITCHES, fresh });
    const c = await card("Approval emails");
    expect(textOf(c)).toContain("Approval emails are off. Requests still show on Approvals.");
    await click("Turn on approval emails", c);
    const sheet = screen.getByRole("dialog", { name: "Turn on approval emails" });
    expect((within(sheet).getByRole("button", { name: "Turn on" }) as HTMLButtonElement).disabled).toBe(true);
    await reason(sheet);
    await click("Turn on", sheet);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([["set_instant_emails", { p_what: "approvals", p_value: "on", p_project_url: SUPABASE_URL, p_reason: "E2E reason" }]]);
    await waitFor(() => expect(textOf(c)).toContain("Approval emails are on."));
  });
  it("turning off", async () => {
    const { calls } = await tab({ settings: { ...SWITCHES, approval_emails_on: true } });
    await click("Turn off approval emails", await card("Approval emails"));
    const sheet = screen.getByRole("dialog", { name: "Turn off approval emails" });
    await reason(sheet);
    await click("Turn off", sheet);
    await waitFor(() => expect(calls).toEqual([["set_instant_emails", { p_what: "approvals", p_value: "off", p_project_url: SUPABASE_URL, p_reason: "E2E reason" }]]));
  });
  it("a refusal stays on the sheet, in the database's words", async () => {
    await tab({ settings: SWITCHES, rpc: (fn) => (fn === "set_instant_emails" ? { status: 403, body: { code: "42501", message: "Emails can only be sent from a hosted Supabase project." } } : undefined) });
    await click("Turn on approval emails");
    const sheet = screen.getByRole("dialog");
    await reason(sheet);
    await click("Turn on", sheet);
    await waitFor(() => expect(textOf(screen.getByRole("dialog"))).toContain("Emails can only be sent from a hosted Supabase project."));
  });
});

describe("16: alerts about customer files", () => {
  it("the approval emails card says that they follow the same switch", async () => {
    await tab({ settings: { ...SWITCHES, approval_emails_on: true } });
    expect(textOf(await card("Approval emails"))).toContain("Alerts about customer files follow this switch too.");
  });
  it("an alert shows as one, and fails after 3 hours like the others", async () => {
    await tab({ settings: SWITCHES, rows: [record(1, { kind: "files_alert", counts: { ref: "Files" }, user_id: SUPER_A.user_id, to_email: SUPER_A.email, status: "failed", reason: "too_late" })] });
    const [row] = await items(1);
    expect(row).toContain("File alert");
    expect(row).toContain("Failed: it didn't go within 3 hours");
  });
});

describe("15 T3: the approval emails switch also covers price changes", () => {
  it.each([true, false])("the card says so, and that turning it off stops both (on: %s)", async (on) => {
    await tab({ settings: { ...SWITCHES, approval_emails_on: on } });
    expect(textOf(await card("Approval emails"))).toContain("This switch covers price changes too: the other super admins are told when someone changes a price in Settings. Turning it off stops both.");
  });
  it("the sheet says so again before it is turned off", async () => {
    await tab({ settings: { ...SWITCHES, approval_emails_on: true } });
    await click("Turn off approval emails", await card("Approval emails"));
    expect(textOf(screen.getByRole("dialog"))).toContain("This stops the emails about price changes too.");
  });
  it("a price change shows as one, with its service, and fails after 3 hours like the others", async () => {
    await tab({ settings: SWITCHES, rows: [record(1, { kind: "tariff_changed", counts: { ref: "Custom space" }, user_id: SUPER_A.user_id, to_email: SUPER_A.email, status: "failed", reason: "too_late" })] });
    const [row] = await items(1);
    expect(row).toContain("Price change, Custom space");
    expect(row).toContain("Failed: it didn't go within 3 hours");
  });
});

describe("06c AC-22: proposal emails to clients", () => {
  it.each([["off", "Off. Nobody can send a proposal from here."], ["team", "Pulsebay addresses only. Proposals can be sent to Pulsebay's own addresses, to try it out."],
    ["clients", "Clients. Anyone on the team can email a ready proposal to a client."]])("%s reads as words", async (value, words) => {
    await tab({ settings: { ...SWITCHES, proposal_emails: value } });
    expect(textOf(await card("Proposal emails to clients"))).toContain(words);
  });
  it("moving to Clients says what it allows; it needs another choice, a reason and a fresh code", async () => {
    const fresh = vi.fn(async () => {});
    const { calls } = await tab({ settings: SWITCHES, fresh });
    await click("Change proposal emails");
    const sheet = screen.getByRole("dialog", { name: "Change proposal emails" });
    const save = () => within(sheet).getByRole("button", { name: "Save" }) as HTMLButtonElement;
    const choices = within(sheet).getByRole("group", { name: "Who can be emailed" });
    expect(within(choices).getAllByRole("button").map(textOf)).toEqual(["Off", "Pulsebay addresses only", "Clients"]);
    expect(within(choices).getByRole("button", { pressed: true }).textContent).toBe("Off");
    await reason(sheet);
    expect(save().disabled).toBe(true);
    expect(textOf(sheet)).not.toContain("Anyone on the team can then email");
    await click("Clients", choices);
    expect(textOf(sheet)).toContain("Anyone on the team can then email a ready proposal to a client.");
    await reason(sheet, "");
    expect(save().disabled).toBe(true);
    await reason(sheet);
    await click("Save", sheet);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([["set_instant_emails", { p_what: "proposals", p_value: "clients", p_project_url: SUPABASE_URL, p_reason: "E2E reason" }]]);
    await waitFor(async () => expect(textOf(await card("Proposal emails to clients"))).toContain("Clients. Anyone on the team"));
  });
  it("a failed read claims nothing about either switch, and can be tried again", async () => {
    await tab();
    expect(await screen.findByText("Couldn't check the approval and proposal emails.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /approval emails|proposal emails/ })).toBeNull();
  });
});

describe("06c AC-23: the three new test emails", () => {
  it.each([["Approval needed", "approval_requested"], ["Approval decided", "approval_decided"], ["Proposal", "proposal"], ["Price change", "tariff_changed"]])("%s goes to the caller, with every switch off", async (label, kind) => {
    const { calls } = await tab({ on: false, settings: SWITCHES });
    const c = await card("Test email");
    await click(label, c);
    expect(textOf(c)).toContain("Made-up content");
    await click("Send me a test email", c);
    await waitFor(() => expect(calls).toEqual([["send_test_email", { p_kind: kind, p_project_url: SUPABASE_URL }]]));
  });
});

describe("06c AC-24: the records of instant emails", () => {
  it("an approval shows its reference; a proposal shows the client's address, its reference and who sent it", async () => {
    const { fake } = await tab({ settings: SWITCHES, rows: [
      record(1, { kind: "approval_requested", counts: { ref: "AP-00012" }, user_id: SUPER_A.user_id, to_email: SUPER_A.email, created_at: minutesAgo(1) }),
      record(2, { kind: "approval_decided", counts: { ref: "AP-00011" }, created_at: minutesAgo(2) }),
      record(3, { kind: "proposal", counts: { ref: "PR-00041" }, to_email: "client@example.test", created_at: minutesAgo(3) }),
    ] });
    const [asked, decided, proposal] = await items(3);
    expect(asked).toContain(SUPER_A.full_name);
    expect(asked).toContain("Approval needed, AP-00012");
    expect(decided).toContain("Approval decided, AP-00011");
    expect(proposal).toContain("client@example.test");
    expect(proposal).toContain(`Proposal PR-00041, sent by ${STAFF.full_name}`);
    // The reference is kept beside the content, which is still never asked for
    for (const r of fake.requests.filter((x) => x.path.endsWith("/email_outbox"))) {
      expect(r.url.searchParams.get("select")).toContain("ref:counts->>ref");
      expect(r.url.searchParams.get("select")).not.toMatch(/\*|payload/);
    }
  });
  it.each([
    [{ kind: "approval_requested", status: "skipped", reason: "no_longer_waiting" }, "Not sent: the request was no longer waiting"],
    [{ kind: "proposal", status: "skipped", reason: "overtaken" }, "Not sent: the proposal was out of date by then"],
    [{ kind: "proposal", status: "failed", reason: "too_late" }, "Failed: it didn't go within 3 hours"],
  ])("%o reads as words", async (over, words) => {
    await tab({ settings: SWITCHES, rows: [record(1, over)] });
    expect((await items(1))[0]).toContain(words);
  });
});
