// How a proposal went out, and "Send by email", on the proposal page (spec 06c AC-7, AC-8, AC-10, AC-13, AC-14, AC-17).
// Tester-owned. Every name, address and note is made up. Refusals are told apart by the database's hint, so each one
// here has a message that no screen contains.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";

const SUPABASE_URL = "https://proposal-email-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://proposal-email-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "dummy-anon-key-for-test");
});

import ProposalPage from "./ProposalPage";
import type { Lead } from "../leads/data";
import type { ProposalLineRow, ProposalVersionRow } from "./data";
import { emailText, proposalText } from "./text";
import { fmtDate } from "../../shared/format";
import { fakePostgrest, type FakeAnswer, type FakeRow } from "../../fixtures/postgrest";
import { PEOPLE, STAFF, renderSignedIn, textOf } from "../../fixtures/signed-in";
import { ED_LEAD, P, SERVICE_ROWS, V1, edLead, edLine, priceList, tariffRows } from "../../fixtures/proposal-editor";
import { LOST_REASONS, PAGE_SETTINGS, RICH_LOCATIONS, RICH_PROPOSAL_LOCATIONS, day, draftAtTariff, sentVersion, waitingVersion } from "../../fixtures/proposal-page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });
// A toast clears itself after 3 seconds; the page must still exist then, whichever test showed the last one
afterAll(() => new Promise((r) => setTimeout(r, 3_100)));

type Tables = Record<string, FakeRow[]>;
type Rpc = (fn: string, args: Record<string, unknown>, t: Tables) => FakeAnswer | Promise<FakeAnswer>;
const asRows = (r: object[]) => r as unknown as FakeRow[];
const refuse = (message: string, hint: string): FakeAnswer => ({ status: 400, body: { code: "P0001", details: null, hint, message } });
const ok = (body: unknown = null): FakeAnswer => ({ status: 200, body });

/** A proposal_email_state row: version 1, marked sent by hand, never emailed from the app */
const stateRow = (over: FakeRow = {}): FakeRow => ({
  id: V1, proposal_id: P, ref: "PR-00041", version_no: 1, sent_how: null, emails: 0, to_email: null, sender_id: null, sender_name: null,
  status: null, reason: null, queued_at: null, finished_at: null, can_email_again: true, problem: false, ...over,
});

type Opts = { version: ProposalVersionRow; state?: FakeRow[]; lines?: ProposalLineRow[]; lead?: Lead; emails?: string; rpc?: Rpc };

/** The proposal page on the fake PostgREST; `emails` is the proposal switch (left out: off, as before the release) */
function open(o: Opts) {
  const tables: Tables = {
    lead_overview: asRows([o.lead ?? edLead()]), proposal_price_list: asRows(priceList()), locations: asRows(RICH_LOCATIONS),
    services: asRows(SERVICE_ROWS), tariffs: asRows(tariffRows()), staff_users: asRows(PEOPLE),
    settings: asRows([...PAGE_SETTINGS, ...(o.emails ? [{ key: "proposal_emails", value: o.emails }] : [])]),
    proposal_version_overview: asRows([o.version]), proposal_lines: asRows(o.lines ?? [edLine()]), proposal_email_state: o.state ?? [],
    approval_overview: [], proposals: asRows([{ id: P, ref: "PR-00041", lead_id: ED_LEAD }]),
    lead_activities: [], lead_extension_state: [], ref_items: asRows(LOST_REASONS), aggregators: [],
  };
  const rpc = o.rpc ?? (() => ok());
  const fake = fakePostgrest({ url: SUPABASE_URL, tables, rpc: (fn, a) => rpc(fn, (a ?? {}) as Record<string, unknown>, tables) });
  vi.stubGlobal("fetch", fake.fetch);
  const view = renderSignedIn(<Routes><Route path="/proposals/:id" element={<ProposalPage />} /></Routes>, { me: STAFF, path: `/proposals/${P}` });
  return { ...view, fake, tables };
}

/** The Card holding the h2 `name` */
async function card(name: string): Promise<HTMLElement> {
  const h = await screen.findByRole("heading", { level: 2, name });
  return (h.closest("section") ?? h.parentElement) as HTMLElement;
}

const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const change = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); });
type Fake = ReturnType<typeof fakePostgrest>;
const calls = (fake: Fake, fn: string) => fake.requests.filter((r) => r.path === `/rest/v1/rpc/${fn}`).map((r) => r.body);
const button = (scope: HTMLElement, name: string) => within(scope).getByRole("button", { name }) as HTMLButtonElement;
const TO = "proposals-contact@example.test";
const NEW_TO = "new-address@example.test";
/** The sheet's own buttons with words (not its ×) */
const footer = (sheet: HTMLElement) => within(sheet).getAllByRole("button").map(textOf).filter(Boolean);
const preview = (sheet: HTMLElement) => (within(sheet).getByRole("region", { name: "What the client gets" })).textContent;
const toastText = (text: string) => screen.findByText(text);

// =============================================================================================
describe("how it was sent (AC-17)", () => {
  it.each([["email", "Sent by email"], ["whatsapp", "Sent by WhatsApp"], ["paper", "Sent on paper"], ["other", "Sent another way"]])(
    '%s: the Sent panel says "%s"', async (how, words) => {
      open({ version: sentVersion(day(-1), day(20)), state: [stateRow({ sent_how: how })] });
      expect(await within(await card("Sent")).findByText(words)).toBeTruthy();
    });

  it("a version sent before this release shows nothing extra", async () => {
    const { fake } = open({ version: sentVersion(day(-1), day(20)), state: [stateRow()] });
    const c = await card("Sent");
    await waitFor(() => expect(fake.requests.some((r) => r.path === "/rest/v1/proposal_email_state")).toBe(true));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(textOf(c)).not.toMatch(/Sent (by|on|another)/);
  });
});

// =============================================================================================
describe('"Send by email" on a version that is ready (AC-7)', () => {
  it.each(["team", "clients"])('switch at %s: it comes first, before "Copy text", and "Mark as sent" stays', async (emails) => {
    open({ version: draftAtTariff(), emails });
    const c = await card("Send this version");
    await within(c).findByRole("button", { name: "Send by email" });
    expect(within(c).getAllByRole("button").map(textOf)).toEqual(["Send by email", "Copy text", "Mark as sent"]);
    expect(button(c, "Send by email").disabled).toBe(false);
  });

  it.each([undefined, "off"])("switch %s: the panel is as before", async (emails) => {
    open({ version: draftAtTariff(), emails });
    const c = await card("Send this version");
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(within(c).getAllByRole("button").map(textOf)).toEqual(["Copy text", "Mark as sent"]);
    expect(textOf(c)).not.toContain("client's email");
  });

  it("a lead without an email: what to do instead, with a link to the lead", async () => {
    open({ version: draftAtTariff(), emails: "clients", lead: edLead({ email: " " }) });
    const c = await card("Send this version");
    await waitFor(() => expect(textOf(c)).toContain("Add the client's email to the lead to send it from here."));
    expect(within(c).getByRole("link", { name: "Add the client's email" }).getAttribute("href")).toBe(`/leads/${ED_LEAD}`);
    expect(within(c).queryByRole("button", { name: "Send by email" })).toBeNull();
  });

  it("a date out of range, or unsaved changes: it can't be pressed", async () => {
    open({ version: draftAtTariff(), emails: "clients" });
    const c = await card("Send this version");
    await within(c).findByRole("button", { name: "Send by email" });
    await change(within(c).getByLabelText("Prices valid until"), day(400));
    expect(button(c, "Send by email").disabled).toBe(true);
    await change(within(c).getByLabelText("Prices valid until"), day(10));
    expect(button(c, "Send by email").disabled).toBe(false);
    await change(screen.getByLabelText(/^Availability note/), "E2E changed note");
    await waitFor(() => expect(textOf(c)).toContain("Save your changes first"));
    expect(button(c, "Send by email").disabled).toBe(true);
  });

  it("a version waiting for approval has no way to send it", async () => {
    open({ version: waitingVersion(), emails: "clients" });
    await screen.findByRole("heading", { level: 1 });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryByRole("button", { name: "Send by email" })).toBeNull();
  });
});

// =============================================================================================
describe("the sheet (AC-8, AC-10)", () => {
  async function openSheet(o: Partial<Opts> = {}) {
    const view = open({ version: draftAtTariff(), emails: "clients", ...o });
    const c = await card("Send this version");
    await click(await within(c).findByRole("button", { name: "Send by email" }));
    return { ...view, sheet: await screen.findByRole("dialog", { name: "Send by email" }) };
  }
  /** What the database builds: the version as it is once sent today */
  const asSent = (note: string, over: Partial<ProposalVersionRow> = {}) => emailText(proposalText({
    version: draftAtTariff(over), lines: [edLine()], contactName: draftAtTariff().lead_contact_name, company: draftAtTariff().lead_company,
    locations: RICH_PROPOSAL_LOCATIONS, preparerName: draftAtTariff().prepared_by_name ?? "", validUntil: day(21), datePrepared: day(0),
  }), note);

  it("shows the address with a link to the lead, the date, the whole text and what happens next", async () => {
    const { sheet } = await openSheet();
    await waitFor(() => expect(footer(sheet)).toEqual(["Cancel", `Send to ${TO}`]));
    const t = textOf(sheet);
    expect(t).toContain(TO);
    expect(within(sheet).getByRole("link", { name: "Change it on the lead" }).getAttribute("href")).toBe(`/leads/${ED_LEAD}`);
    expect(within(sheet).queryAllByRole("textbox").length).toBe(1);
    expect(t).toContain(`Prices valid until ${fmtDate(day(21))}`);
    expect(preview(sheet)).toBe(asSent(""));
    expect(preview(sheet)).toContain(`Proposal PR-00041, version 1 · ${fmtDate(day(0))}`);
    expect(t).toContain("The lead moves to Proposal sent.");
    expect(t).toContain(`Follow-ups are planned for ${fmtDate(day(2))}, ${fmtDate(day(5))}, ${fmtDate(day(10))} and ${fmtDate(day(20))}.`);
    expect(t).toContain("Version 1 can't be changed after this. Any change starts version 2.");
  });

  it("the note goes after the greeting, and stops at 500 characters", async () => {
    const { sheet } = await openSheet();
    const note = within(sheet).getByLabelText(/^Note to the client \(optional\)/) as HTMLTextAreaElement;
    expect(note.maxLength).toBe(500);
    await change(note, "  E2E note: good to meet you today.  ");
    expect(preview(sheet)).toBe(asSent("E2E note: good to meet you today."));
  });

  it("sends once: the address seen is passed along, then the toast, the Sent panel and focus on its heading", async () => {
    const { sheet, fake } = await openSheet({
      rpc: (fn, a, t) => {
        if (fn !== "email_proposal") return ok();
        Object.assign(t.proposal_version_overview[0], sentVersion(day(0), String(a.p_valid_until)));
        t.proposal_email_state.push(stateRow({ sent_how: "app", emails: 1, to_email: TO, status: "queued", queued_at: new Date().toISOString(), can_email_again: false }));
        return ok();
      },
    });
    await change(within(sheet).getByLabelText(/^Note to the client/), "E2E note");
    await click(await within(sheet).findByRole("button", { name: `Send to ${TO}` }));
    await waitFor(() => expect(calls(fake, "email_proposal")).toEqual([{ p_version: V1, p_valid_until: day(21), p_to_seen: TO, p_note: "E2E note" }]));
    expect(await toastText(`On its way to ${TO}. Next follow-up ${fmtDate(day(2))}.`)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Sent" })));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls(fake, "record_proposal_sent")).toEqual([]);
    const c = await card("Sent");
    await waitFor(() => expect(textOf(c)).toContain(`Emailed to ${TO}`));
    expect(textOf(c)).toContain("Sending…");
  });

  it("while it sends, the button is busy and the sheet can't be closed", async () => {
    const { sheet } = await openSheet({ rpc: () => new Promise<FakeAnswer>(() => {}) });
    await click(await within(sheet).findByRole("button", { name: `Send to ${TO}` }));
    await waitFor(() => expect(button(sheet, `Send to ${TO}`).disabled).toBe(true));
    expect(button(sheet, "Close").disabled).toBe(true);
  });

  it.each(["emails_off", "no_client_email", "test_address", "not_allowed", "approval_needed", "already_sent", "lead_closed", "tariff_changed"])(
    'refused %s: the database\'s words, only "Close", and the page is read again', async (code) => {
      const words = `E2E database text for ${code}`;
      const { sheet, fake } = await openSheet({ rpc: (fn) => (fn === "email_proposal" ? refuse(words, code) : ok()) });
      await click(await within(sheet).findByRole("button", { name: `Send to ${TO}` }));
      expect(textOf(await within(sheet).findByRole("alert"))).toContain(words);
      expect(footer(sheet)).toEqual(["Close"]);
      const before = fake.requests.filter((r) => r.path === "/rest/v1/proposal_version_overview").length;
      await click(within(sheet).getAllByRole("button").find((b) => textOf(b) === "Close")!);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(fake.requests.filter((r) => r.path === "/rest/v1/proposal_version_overview").length).toBeGreaterThan(before));
    });

  it("refused date_out_of_range: the panel's date goes back to its default", async () => {
    open({ version: draftAtTariff(), emails: "clients", rpc: (fn) => (fn === "email_proposal" ? refuse("E2E date text", "date_out_of_range") : ok()) });
    const c = await card("Send this version");
    await change(within(c).getByLabelText("Prices valid until"), day(30));
    await click(await within(c).findByRole("button", { name: "Send by email" }));
    const sheet = await screen.findByRole("dialog", { name: "Send by email" });
    await click(await within(sheet).findByRole("button", { name: `Send to ${TO}` }));
    await within(sheet).findByText("E2E date text");
    await click(within(sheet).getAllByRole("button").find((b) => textOf(b) === "Close")!);
    await waitFor(async () => expect((within(await card("Send this version")).getByLabelText("Prices valid until") as HTMLInputElement).value).toBe(day(21)));
  });

  it("refused client_email_changed: the sheet shows the new address, and only a second press sends to it", async () => {
    let n = 0;
    const { sheet, fake } = await openSheet({
      rpc: (fn, _a, t) => {
        if (fn !== "email_proposal" || n++ > 0) return ok();
        t.lead_overview[0].email = NEW_TO;
        return refuse("E2E the address changed", "client_email_changed");
      },
    });
    await click(await within(sheet).findByRole("button", { name: `Send to ${TO}` }));
    expect(textOf(await within(sheet).findByRole("alert"))).toContain("E2E the address changed");
    await waitFor(() => expect(footer(sheet)).toEqual(["Cancel", `Send to ${NEW_TO}`]));
    expect(calls(fake, "email_proposal").length).toBe(1);
    await click(button(sheet, `Send to ${NEW_TO}`));
    await waitFor(() => expect(calls(fake, "email_proposal").map((b) => (b as FakeRow).p_to_seen)).toEqual([TO, NEW_TO]));
  });

  it("no clear answer from the database: nothing invites a second press", async () => {
    const { sheet } = await openSheet({ rpc: () => ({ status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E unexpected failure" } }) });
    await click(await within(sheet).findByRole("button", { name: `Send to ${TO}` }));
    expect(await within(sheet).findByText("Couldn't tell whether it was sent. Close this and check the proposal before trying again.")).toBeTruthy();
    expect(footer(sheet)).toEqual(["Close"]);
    expect(textOf(sheet)).not.toContain("E2E unexpected failure");
  });
});

// =============================================================================================
describe("what happened to it (AC-13)", () => {
  const app = (over: FakeRow) => stateRow({ sent_how: "app", emails: 1, to_email: TO, sender_id: STAFF.user_id, sender_name: STAFF.full_name,
    queued_at: "2026-12-24T09:29:00+00:00", can_email_again: false, ...over });
  const show = (over: FakeRow, emails = "clients") => open({ version: sentVersion(day(-1), day(20)), emails, state: [app(over)] });

  it.each([
    ["queued", { status: "queued" }, "Sending…"],
    ["sending", { status: "sending" }, "Sending…"],
    ["accepted", { status: "sent", finished_at: "2026-12-24T09:30:00+00:00" }, "Accepted 24 Dec 2026, 3:00 pm"],
    ["too late", { status: "failed", reason: "too_late" }, "Failed: it didn't go within 3 hours"],
    ["refused by Amazon", { status: "failed", reason: "MessageRejected" }, "Failed: Amazon SES refused it (MessageRejected)"],
    ["not confirmed", { status: "unsure" }, "Not confirmed: it may or may not have arrived"],
    ["overtaken", { status: "skipped", reason: "overtaken" }, "Not sent: the lead, the client's answer or a newer version changed first"],
    ["not allowed", { status: "skipped", reason: "not_allowed" }, "Not sent: this address isn't on the allowed list"],
  ])("%s", async (_, over, words) => {
    show(over);
    const c = await card("Sent");
    const line = await within(c).findByRole("status");
    expect(textOf(line)).toContain(`Emailed to ${TO}`);
    expect(textOf(line).replace(/\u202f/g, " ")).toContain(words);
  });

  it("updates by itself while it waits", async () => {
    const { tables } = show({ status: "queued", queued_at: new Date().toISOString() });
    const c = await card("Sent");
    await waitFor(() => expect(textOf(c)).toContain("Sending…"));
    tables.proposal_email_state[0] = app({ status: "sent", finished_at: "2026-12-24T09:30:00+00:00" });
    await waitFor(() => expect(textOf(c)).toContain("Accepted"), { timeout: 5_000 });
  }, 8_000);

  it("the check fails: it says so and offers to try again; with the switch off it says nothing", async () => {
    const broken = open({ version: sentVersion(day(-1), day(20)), emails: "clients" });
    delete broken.tables.proposal_email_state;
    expect(await within(await card("Sent")).findByText("Couldn't check whether this was emailed.")).toBeTruthy();
    broken.tables.proposal_email_state = asRows([app({ status: "sent", finished_at: "2026-12-24T09:30:00+00:00" })]);
    await click(button(await card("Sent"), "Try again"));
    await waitFor(async () => expect(textOf(await card("Sent"))).toContain("Accepted"));
  });
});

// =============================================================================================
describe('"Email it again" (AC-14)', () => {
  const again = (over: FakeRow, o: Partial<Opts> = {}) => open({
    version: sentVersion(day(-3), day(18)), emails: "clients",
    state: [stateRow({ sent_how: "app", emails: 1, to_email: TO, status: "failed", reason: "too_late", ...over })], ...o });
  async function openAgain() {
    await click(await within(await card("Sent")).findByRole("button", { name: "Email it again" }));
    return screen.findByRole("dialog", { name: "Email it again" });
  }
  const TWICE = "The client may get it twice.";

  it("on its way: the button is there but can't be pressed", async () => {
    again({ status: "sending", reason: null, can_email_again: false });
    const c = await card("Sent");
    expect((await within(c).findByRole("button", { name: "Email it again" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([
    ["the database says it can't go again", { can_email_again: false }, "clients"],
    ["the switch is off", {}, "off"],
  ])("%s: no button", async (_, over, emails) => {
    again(over, { emails });
    const c = await card("Sent");
    await waitFor(() => expect(textOf(c)).toContain("Failed"));
    expect(within(c).queryByRole("button", { name: "Email it again" })).toBeNull();
  });

  it("a version that staff sent themselves can be emailed too, and no email is claimed", async () => {
    again({ sent_how: "whatsapp", emails: 0, to_email: null, status: null, reason: null });
    const c = await card("Sent");
    expect(await within(c).findByRole("button", { name: "Email it to the client" })).toBeTruthy();
    expect(textOf(c)).toContain("Sent by WhatsApp");
    expect(textOf(c)).not.toContain("Emailed to");
  });

  it.each([["sent", null, true], ["unsure", null, true], ["failed", "too_late", false], ["skipped", "not_allowed", false]])(
    "after %s (%s), the warning about two copies: %s", async (status, reason, warned) => {
      again({ status, reason });
      const sheet = await openAgain();
      expect(textOf(sheet).includes(TWICE)).toBe(warned);
    });

  it("sends the same version: the sent date and follow-ups stay, and only the address seen and the note are passed", async () => {
    const { fake } = again({});
    const sheet = await openAgain();
    await waitFor(() => expect(footer(sheet)).toEqual(["Cancel", `Send to ${TO}`]));
    expect(textOf(sheet)).toContain("The sent date and the follow-ups stay as they are.");
    expect(textOf(sheet)).not.toContain("The lead moves to Proposal sent.");
    expect(preview(sheet)).toContain(`Proposal PR-00041, version 1 · ${fmtDate(day(-3))}`);
    expect(preview(sheet)).toContain(`Prices are valid until ${fmtDate(day(18))}.`);
    await change(within(sheet).getByLabelText(/^Note to the client/), "E2E again");
    await click(button(sheet, `Send to ${TO}`));
    await waitFor(() => expect(calls(fake, "email_proposal_again")).toEqual([{ p_version: V1, p_to_seen: TO, p_note: "E2E again" }]));
    expect(calls(fake, "email_proposal")).toEqual([]);
    expect(await toastText(`On its way to ${TO}.`)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Sent" })));
  });

  it("a lead without an email: what to do instead", async () => {
    again({}, { lead: edLead({ email: "" }) });
    const c = await card("Sent");
    await waitFor(() => expect(textOf(c)).toContain("Add the client's email to the lead to send it from here."));
    expect(within(c).queryByRole("button", { name: "Email it again" })).toBeNull();
  });
});
