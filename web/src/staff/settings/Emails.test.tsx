// Settings → Emails (web/src/staff/settings/Emails.tsx): 06b AC-18 to AC-20 and the spec's "Emails tab states".
// Tester-owned; every person, address and record is made up, and nothing is sent.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://emails-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://emails-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "dummy-anon-key-for-test");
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

type Options = { on?: boolean; rows?: FakeRow[]; rpc?: (fn: string) => FakeAnswer | undefined; broken?: () => boolean; fresh?: () => Promise<void> };
async function tab({ on = true, rows = [], rpc, broken, fresh = async () => {} }: Options = {}) {
  const calls: [string, unknown][] = [];
  const health = { on, warning: false, last_run_at: null };
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { email_outbox: rows, staff_users: PEOPLE as unknown as FakeRow[] },
    rpc: (fn, args) => {
      if (fn !== "email_health") calls.push([fn, args]);
      const answer = rpc?.(fn);
      if (answer) return answer;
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
