// 06a: the action list card on Home (AC-12, AC-13, AC-18, AC-19) and "Your leads" when its read fails (AC-18).
// Tester-owned. The whole Home page renders on the fake PostgREST; every person and row is made up.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://actions-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://actions-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { HomePage } from "../pages/Home";
import type { Person } from "../leads/data";
import { fmtDate } from "../../shared/format";
import { LOCATIONS, actionRow, customerActionRow, day, summaryOf } from "../../fixtures/actions";
import { fakePostgrest, type FakeRow } from "../../fixtures/postgrest";
import { LANDLORD, STAFF, STAFF_TWO, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const DOWN = { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E read failure" } };
function home(items: FakeRow[], o: { me?: Person; down?: () => string[]; hang?: string } = {}) {
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { lead_overview: [], approval_overview: [], action_items: items, action_summary: summaryOf(items), locations: LOCATIONS, settings: [] },
    rpc: () => ({ status: 200, body: [] }),
    fail: (r) => (o.down?.().some((t) => r.path.endsWith(`/${t}`)) ? DOWN : undefined),
  });
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    (o.hang && String(input instanceof Request ? input.url : input).includes(`/${o.hang}`) ? new Promise<Response>(() => {}) : fake.fetch(input, init)));
  renderSignedIn(<HomePage />, { me: o.me ?? STAFF });
  return fake;
}
function card(title: string): HTMLElement {
  return screen.getByRole("heading", { level: 2, name: title }).closest("section") as HTMLElement;
}
const list = () => card("Action list");
const rows = () => Array.from(list().querySelectorAll("li"));
const shows = (n: number) => waitFor(() => expect(rows().length).toBe(n));
const button = (name: string | RegExp) => within(list()).getByRole("button", { name });
const press = (name: string | RegExp) => act(async () => { fireEvent.click(button(name)); });
const tabs = () => within(within(list()).getByRole("group", { name: "When it's due" })).getAllByRole("button");
const chosen = () => tabs().filter((b) => b.getAttribute("aria-pressed") === "true").map(textOf);

describe("the first tab that has rows, with counts (AC-12)", () => {
  it("overdue first, when there is any; each tab shows its count", async () => {
    home([actionRow(1, -2), actionRow(2, 0), actionRow(3, 0), actionRow(4, 3)]);
    await shows(1);
    expect(tabs().map(textOf)).toEqual(["Overdue 1", "Today 2", "This week 1"]);
    expect(chosen()).toEqual(["Overdue 1"]);
  });
  it("then today, then this week", async () => {
    home([actionRow(2, 0), actionRow(4, 3)]);
    await shows(1);
    expect(chosen()).toEqual(["Today 1"]);
    cleanup();
    home([actionRow(4, 3)]);
    await shows(1);
    expect(chosen()).toEqual(["This week 1"]);
  });
  it("nothing at all: Today, and each tab says so in its own words", async () => {
    home([]);
    await waitFor(() => expect(textOf(list())).toContain("Nothing due today."));
    expect(chosen()).toEqual(["Today 0"]);
    await press(/^Overdue/);
    await waitFor(() => expect(textOf(list())).toContain("Nothing overdue."));
    await press(/^This week/);
    await waitFor(() => expect(textOf(list())).toContain("Nothing else due in the next 6 days."));
  });
  it("only the viewer's own rows, until Everyone is chosen", async () => {
    home([actionRow(1, -1), actionRow(2, -1, { owner_id: STAFF_TWO.user_id, owner_name: STAFF_TWO.full_name })]);
    await shows(1);
    expect(textOf(rows()[0])).toContain("E2E Action Contact 1");
    expect(textOf(rows()[0])).not.toContain(STAFF.full_name);
  });
});

describe("Everyone (AC-13)", () => {
  it("shows all owners' rows with their names, says who is no longer active, and the counts follow", async () => {
    home([actionRow(1, -1), actionRow(2, -3, { owner_id: STAFF_TWO.user_id, owner_name: STAFF_TWO.full_name, owner_active: false }), actionRow(3, 0, { owner_id: STAFF_TWO.user_id })]);
    await shows(1);
    await press("Everyone");
    await shows(2);
    expect(tabs().map(textOf)).toEqual(["Overdue 2", "Today 1", "This week 0"]);
    expect(button("Everyone").getAttribute("aria-pressed")).toBe("true");
    expect(textOf(rows()[0])).toContain(`${STAFF_TWO.full_name} (no longer active)`);
    expect(textOf(rows()[1])).toContain(STAFF.full_name);
    expect(textOf(rows()[1])).not.toContain("no longer active");
    await press("Mine");
    await shows(1);
  });
});

describe("what a row says and opens (ux, Row texts)", () => {
  const P = uid(8700);
  const prop = (n: number, due: number, over: FakeRow) => actionRow(n, due, { proposal_id: P, proposal_ref: "PR-00088", version_no: 2, valid_until: day(9), ...over });
  const cases: [string, FakeRow, string[], string][] = [
    ["first contact", actionRow(1, -1, { rule: "first_contact" }), ["Make first contact", "Leads"], `/leads/${uid(8001)}`],
    ["a plan step", prop(2, -1, { rule: "proposal_followup", step_days: [5] }), ["Follow up on proposal PR-00088", `Day 5 · Valid until ${fmtDate(day(9))}`, "Proposals"], `/leads/${uid(8002)}`],
    ["missed plan steps", prop(3, -1, { rule: "proposal_followup", step_days: [2, 5, 10] }), ["Day 2, 5 and 10 ·"], `/leads/${uid(8003)}`],
    ["an expired proposal", prop(4, -1, { rule: "proposal_expired", valid_until: day(-2) }), ["Proposal PR-00088 has expired", "Send a new version, or close the lead", "Proposals"], `/proposals/${P}/versions/2`],
    ["a proposal expiring soon", prop(5, 3, { rule: "proposal_expired", valid_until: day(2) }), [`Proposal PR-00088 expires on ${fmtDate(day(2))}`], `/proposals/${P}/versions/2`],
    ["close or extend", actionRow(6, -1, { rule: "close_or_extend" }), ["Close this lead, or ask for more time", "Leads"], `/leads/${uid(8006)}`],
    ["check back", actionRow(7, -1, { rule: "check_back" }), ["Check back with this lost lead"], `/leads/${uid(8007)}`],
    ["a follow-up", actionRow(8, -1), ["Follow up", "No location yet"], `/leads/${uid(8008)}`],
  ];
  for (const [name, row, texts, href] of cases) {
    it(name, async () => {
      home([row]);
      await shows(1);
      const link = within(rows()[0]).getByRole("link");
      for (const t of [...texts, String(row.lead_contact_name), String(row.lead_company), String(row.lead_ref)]) expect(textOf(link)).toContain(t);
      expect(link.getAttribute("href")).toBe(href);
    });
  }
  it("the due date reads \"Overdue · {date}\", \"Today\" or the date; the locations are named", async () => {
    home([actionRow(1, -1, { location_ids: [uid(8901), uid(8902)] }), actionRow(2, 0), actionRow(3, 2)]);
    await shows(1);
    await waitFor(() => expect(textOf(rows()[0])).toContain("E2E Actions Centre, E2E Actions Annexe"));
    expect(textOf(rows()[0])).toContain(`Overdue · ${fmtDate(day(-1))}`);
    await press(/^Today/);
    await waitFor(() => expect(textOf(rows()[0])).toContain("E2E Action Contact 2"));
    expect(within(rows()[0]).getByText("Today")).toBeTruthy();
    await press(/^This week/);
    await waitFor(() => expect(textOf(rows()[0])).toContain(fmtDate(day(2))));
  });
  it("no <p> holds exactly one of the labels the nightly speed check counts", async () => {
    home([actionRow(6, -1, { rule: "close_or_extend" })]);
    await shows(1);
    for (const label of ["Overdue follow-ups", "Due today", "Close or extend"]) {
      expect(Array.from(list().querySelectorAll("p")).filter((p) => textOf(p) === label), label).toEqual([]);
    }
  });
});

describe("a customer's actions (17 FR-10)", () => {
  const cases: [string, FakeRow, string[]][] = [
    ["onboarding that stopped", {}, ["Onboarding has stopped: ask for what is missing"]],
    ["one paper to review", { rule: "papers_to_review", n_items: 1 }, ["Review 1 paper", "Waiting for any verifier"]],
    ["more papers", { rule: "papers_to_review", n_items: 4 }, ["Review 4 papers"]],
    ["ready", { rule: "ready_to_verify" }, ["Verify this customer and issue the number", "Waiting for any verifier"]],
    ["an exception", { rule: "exception_due", item: "signatory_id" }, ["Promised under an exception: Signatory's ID"]],
    ["still needed", { rule: "still_needed", item: "entity_pan" }, ["Still needed: Company PAN"]],
    ["a paper that expires", { rule: "paper_expires", item: "signatory_id" }, ["Ask for a new one: Signatory's ID", "The one on file expires soon, or has expired"]],
    ["Pondicherry GST", { rule: "pondy_gst" }, ["Check on the Pondicherry GST registration"]],
    ["registration", { rule: "registration_pending" }, ["Check whether the company is registered now"]],
  ];
  it.each(cases)("%s", async (_, over, texts) => {
    const row = customerActionRow(1, -1, over);
    home([row]);
    await shows(1);
    const link = within(rows()[0]).getByRole("link");
    for (const t of [...texts, "E2E Action Customer 1", "Customers"]) expect(textOf(link)).toContain(t);
    expect(link.getAttribute("href")).toBe(`/customers/${row.customer_id}`);
  });
});

describe("order and length (AC-12)", () => {
  it("earliest due first; 50 at a time, and \"Show more\" adds the rest without emptying the list", async () => {
    home(Array.from({ length: 60 }, (_, i) => actionRow(i + 1, -(i + 1))));
    await shows(50);
    expect(textOf(rows()[0])).toContain("E2E Action Contact 60");
    await press("Show more");
    expect(rows().length).toBeGreaterThanOrEqual(50);
    await shows(60);
    expect(textOf(rows()[59])).toContain("E2E Action Contact 1,");
    expect(within(list()).queryByRole("button", { name: "Show more" })).toBeNull();
  });
  it("stops at 500 and says so, because the server returns at most 1,000 rows and would cut the list silently", async () => {
    home(Array.from({ length: 520 }, (_, i) => actionRow(i + 1, -1)));
    await shows(50);
    // By text, not by role: a role lookup works out the name of every row's link, which is slow with 500 of them
    for (let n = 100; n <= 500; n += 50) {
      await act(async () => { fireEvent.click(within(list()).getByText("Show more", { selector: "button" })); });
      await shows(n);
    }
    expect(within(list()).queryByRole("button", { name: "Show more" })).toBeNull();
    expect(textOf(list())).toContain("Showing the first 500, earliest due first.");
  }, 20_000); // draws up to 500 rows ten times: about 2 s alone, over the usual 5 s limit on a busy machine
  it("exactly 50: no \"Show more\"", async () => {
    home(Array.from({ length: 50 }, (_, i) => actionRow(i + 1, -1)));
    await shows(50);
    expect(within(list()).queryByRole("button", { name: "Show more" })).toBeNull();
  });
});

describe("loading and failure (AC-18)", () => {
  it("loading: says so, and the counts show \"–\", read out as loading", async () => {
    home([actionRow(1, -1)], { hang: "action_summary" });
    await waitFor(() => expect(textOf(list())).toContain("Loading your actions…"));
    expect(textOf(tabs()[0])).toContain("–");
    expect(rows()).toEqual([]);
  });
  it("the list can't be read: an error with \"Try again\", never \"Nothing overdue.\"", async () => {
    let down = ["action_items"];
    home([actionRow(1, -1)], { down: () => down });
    await waitFor(() => expect(textOf(list())).toContain("Couldn't load your actions."));
    expect(textOf(list())).not.toContain("Nothing");
    down = [];
    await press("Try again");
    await shows(1);
    expect(textOf(list())).not.toContain("Couldn't load");
  });
  it("only the counts can't be read: the rows still show, and the tabs drop their numbers", async () => {
    home([actionRow(1, -1)], { down: () => ["action_summary"] });
    await shows(1);
    expect(tabs().map(textOf)).toEqual(["Overdue", "Today", "This week"]);
  });
  it("\"Your leads\" can't be read: an error with \"Try again\", not zeros", async () => {
    let down = ["lead_overview"];
    home([], { down: () => down });
    await waitFor(() => expect(textOf(card("Your leads"))).toContain("Couldn't load your leads."));
    expect(textOf(card("Your leads"))).not.toMatch(/\d/);
    down = [];
    await act(async () => { fireEvent.click(within(card("Your leads")).getByRole("button", { name: "Try again" })); });
    await waitFor(() => expect(textOf(card("Your leads"))).toContain("My open leads"));
  });
});

describe("keyboard and access (AC-11, AC-19)", () => {
  it("focus stays on the tab that was chosen", async () => {
    home([actionRow(1, -1), actionRow(2, 0)]);
    await shows(1);
    button(/^Today/).focus();
    await press(/^Today/);
    await waitFor(() => expect(textOf(rows()[0])).toContain("E2E Action Contact 2"));
    expect(document.activeElement).toBe(button(/^Today/));
  });
  it("a landlord has no action list, and nothing reads it", async () => {
    const fake = home([actionRow(1, -1)], { me: LANDLORD });
    await screen.findByRole("heading", { level: 2, name: "Coming in the next releases" });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryByRole("heading", { name: "Action list" })).toBeNull();
    expect([...fake.to("action_items"), ...fake.to("action_summary")]).toEqual([]);
  });
});
