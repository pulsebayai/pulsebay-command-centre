// 06a: super admins' "Overdue by owner" (AC-15) and "First contact by location" (AC-16) on Home. Tester-owned; made-up rows.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://super-cards-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://super-cards-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { HomePage } from "../pages/Home";
import type { Person } from "../leads/data";
import { fmtDate } from "../../shared/format";
import { LOCATIONS, actionRow, day, summaryOf } from "../../fixtures/actions";
import { fakePostgrest, type FakeRow } from "../../fixtures/postgrest";
import { STAFF, STAFF_TWO, SUPER_A, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const DOWN = { status: 500, body: { code: "XX000", details: null, hint: null, message: "E2E read failure" } };
type Opts = { me?: Person; report?: FakeRow[]; leads?: FakeRow[]; days?: number; down?: () => string[] };
function home(items: FakeRow[], o: Opts = {}) {
  const calls: unknown[] = [];
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { lead_overview: [], approval_overview: [], action_items: items, action_summary: summaryOf(items), lead_first_contact: o.leads ?? [], locations: LOCATIONS,
      settings: o.days === undefined ? [] : [{ key: "escalation_working_days", value: o.days }] },
    rpc: (fn, args) => { calls.push([fn, args]); return o.down?.().includes(fn) ? DOWN : { status: 200, body: o.report ?? [] }; },
    fail: (r) => (o.down?.().some((t) => r.path.endsWith(`/${t}`)) ? DOWN : undefined),
  });
  vi.stubGlobal("fetch", fake.fetch);
  renderSignedIn(<HomePage />, { me: o.me ?? SUPER_A });
  return { ...fake, calls };
}
const card = (title: string) => screen.getByRole("heading", { level: 2, name: title }).closest("section") as HTMLElement;
const lines = (title: string) => Array.from(card(title).querySelectorAll("li"));

const two = { owner_id: STAFF_TWO.user_id, owner_name: STAFF_TWO.full_name };
const late = { escalated: true };

describe("Overdue by owner (AC-15)", () => {
  const ROWS = [actionRow(1, -9, late), actionRow(2, -8, { ...late, ...two }), actionRow(3, -12, { ...late, ...two, owner_active: false }), actionRow(4, -1, { ...two, owner_active: false }), actionRow(5, 0)];

  it("one line per owner with late items: name, number late and the oldest date, most first", async () => {
    home(ROWS.map((r) => (r.owner_id === STAFF_TWO.user_id ? { ...r, owner_active: false } : r)));
    await waitFor(() => expect(lines("Overdue by owner").map(textOf)).toEqual([
      `${STAFF_TWO.full_name} (no longer active) 2 late Oldest ${fmtDate(day(-12))}`,
      `${STAFF.full_name} 1 late Oldest ${fmtDate(day(-9))}`,
    ]));
  });

  it("choosing an owner shows their overdue rows in the action list; Mine goes back", async () => {
    home(ROWS);
    await waitFor(() => expect(lines("Overdue by owner").length).toBe(2));
    await act(async () => { fireEvent.click(within(lines("Overdue by owner")[0]).getByRole("button")); });
    await waitFor(() => expect(lines("Action list").length).toBe(3));
    const list = within(card("Action list"));
    expect(list.getByRole("button", { name: STAFF_TWO.full_name }).getAttribute("aria-pressed")).toBe("true");
    expect(list.getByRole("button", { name: /^Overdue/ }).getAttribute("aria-pressed")).toBe("true");
    for (const li of lines("Action list")) expect(textOf(li)).toContain(STAFF_TWO.full_name);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Action list" }));
    // Choosing the same person again, from another tab, goes back to their overdue rows
    await act(async () => { fireEvent.click(list.getByRole("button", { name: /^Today/ })); });
    await waitFor(() => expect(textOf(card("Action list"))).toContain("Nothing due today."));
    await act(async () => { fireEvent.click(within(lines("Overdue by owner")[0]).getByRole("button")); });
    await waitFor(() => expect(lines("Action list").length).toBe(3));
    await act(async () => { fireEvent.click(list.getByRole("button", { name: "Mine" })); });
    await waitFor(() => expect(textOf(card("Action list"))).toContain("Nothing due today."));
    expect(list.queryByRole("button", { name: STAFF_TWO.full_name })).toBeNull();
  });

  it("empty: says so with the number of days from Settings", async () => {
    home([actionRow(1, -1)], { days: 5 });
    await waitFor(() => expect(textOf(card("Overdue by owner"))).toContain("Nothing is more than 5 working days late."));
  });
  it("can't be read: an error with \"Try again\", never the empty text", async () => {
    let down = ["action_summary"];
    home([actionRow(1, -9, late)], { down: () => down });
    await waitFor(() => expect(textOf(card("Overdue by owner"))).toContain("Couldn't load overdue work."));
    expect(textOf(card("Overdue by owner"))).not.toContain("Nothing is");
    down = [];
    await act(async () => { fireEvent.click(within(card("Overdue by owner")).getByRole("button", { name: "Try again" })); });
    await waitFor(() => expect(lines("Overdue by owner").length).toBe(1));
  });
});

describe("First contact by location (AC-16)", () => {
  const line = (loc: string | null, n: number[], median: number | null, total = false) =>
    ({ is_total: total, location_id: loc, in_time: n[0], late: n[1], missed: n[2], pending: n[3], median_hours: median });
  const REPORT = [line(null, [1, 0, 0, 0], 0.4), line(uid(8902), [0, 0, 0, 2], null), line(uid(8901), [2, 1, 0, 0], 34), line(null, [3, 1, 1, 2], 18, true)];
  const TITLE = "First contact by location";

  it("a total, then each location in its usual order, then no location; the last 30 days", async () => {
    const { calls } = home([], { report: REPORT });
    await waitFor(() => expect(lines(TITLE).length).toBe(4));
    await waitFor(() => expect(lines(TITLE).map(textOf)).toEqual([
      "All leads 60% in time (3 of 5) Median 18 hours · 2 waiting 2 late or missed",
      "E2E Actions Centre 67% in time (2 of 3) Median 34 hours 1 late or missed",
      "E2E Actions Annexe – in time Median – · 2 waiting",
      "No location given 100% in time (1 of 1) Median under an hour",
    ]));
    expect(calls.filter((c) => (c as unknown[])[0] === "first_contact_by_location")).toEqual([["first_contact_by_location", { p_days: 30 }]]);
    expect(textOf(card(TITLE))).toContain("Leads added in the last 30 days");
  });

  it("\"late or missed\" opens those leads: that location's, in the last 30 days, linked", async () => {
    const lead = (n: number, state: string, loc: string[], added = -5): FakeRow => ({ lead_id: uid(8600 + n), lead_ref: `LD-0860${n}`, lead_contact_name: `E2E First Contact ${n}`, lead_company: `E2E First Co ${n}`,
      owner_id: STAFF.user_id, location_ids: loc, created_at: `${day(added)}T05:00:00+00:00`, created_on: day(added), due_on: day(added + 1),
      first_contact_at: state === "late" ? `${day(-1)}T05:00:00+00:00` : null, state });
    home([], { report: REPORT, leads: [lead(1, "late", [uid(8901)]), lead(2, "missed", [uid(8902)]), lead(3, "in_time", [uid(8901)]), lead(4, "late", [uid(8901)], -30), lead(5, "late", [uid(8901)], -29)] });
    await waitFor(() => expect(lines(TITLE).length).toBe(4));
    const open = within(lines(TITLE)[1]).getByRole("button", { name: /1 late or missed/ });
    expect(open.getAttribute("aria-expanded")).toBe("false");
    await act(async () => { fireEvent.click(open); });
    await waitFor(() => expect(within(card(TITLE)).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([`/leads/${uid(8601)}`, `/leads/${uid(8605)}`]));
    expect(open.getAttribute("aria-expanded")).toBe("true");
    expect(textOf(card(TITLE))).toContain(`Due ${fmtDate(day(-4))}, contacted ${fmtDate(day(-1))}`);
    await act(async () => { fireEvent.click(within(lines(TITLE)[0]).getByRole("button", { name: /2 late or missed/ })); });
    await waitFor(() => expect(within(card(TITLE)).getAllByRole("link").length).toBe(3));
    expect(textOf(card(TITLE))).toContain(`Due ${fmtDate(day(-4))}, not contacted yet`);
  });

  it("no leads at all: says so, never 0%", async () => {
    home([], { report: [] });
    await waitFor(() => expect(textOf(card(TITLE))).toContain("No leads were added in the last 30 days."));
    expect(textOf(card(TITLE))).not.toContain("%");
  });
  it("can't be read: an error with \"Try again\"", async () => {
    let down = ["first_contact_by_location"];
    home([], { report: REPORT, down: () => down });
    await waitFor(() => expect(textOf(card(TITLE))).toContain("Couldn't load first contacts."));
    down = [];
    await act(async () => { fireEvent.click(within(card(TITLE)).getByRole("button", { name: "Try again" })); });
    await waitFor(() => expect(lines(TITLE).length).toBe(4));
  });
  it("staff have neither card, and nothing asks for the report", async () => {
    const { calls } = home([actionRow(1, -9, late)], { me: STAFF });
    await waitFor(() => expect(lines("Action list").length).toBe(1));
    expect(screen.queryByRole("heading", { name: "Overdue by owner" })).toBeNull();
    expect(screen.queryByRole("heading", { name: TITLE })).toBeNull();
    expect(calls).toEqual([]);
  });
});
