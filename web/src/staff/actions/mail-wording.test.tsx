// 06b: the daily digest repeats Home's words for each action, because the mailer is deployed on its own.
// Tester-owned. Each rule is rendered on Home and by the mailer; the words and the page they open must match.
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://wording-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { DOCUMENT_KINDS, ITEMS, wording } from "../../../../supabase/functions/mailer/render";
import { KINDS } from "../customers/documents-data";
import { ITEM_LABEL } from "../customers/items";
import { ActionList } from "./ActionList";
import { LOCATIONS, actionRow, customerActionRow, day, summaryOf } from "../../fixtures/actions";
import { fakePostgrest, type FakeRow } from "../../fixtures/postgrest";
import { STAFF, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const PROPOSAL = { proposal_id: uid(8950), proposal_ref: "PR-08950", version_no: 2 };
const CASES: [string, number, FakeRow][] = [
  ["first_contact", -1, {}],
  ["proposal_followup, one day", -1, { rule: "proposal_followup", ...PROPOSAL, step_days: [2], valid_until: day(9) }],
  ["proposal_followup, three days", 0, { rule: "proposal_followup", ...PROPOSAL, step_days: [2, 5, 10], valid_until: day(9) }],
  ["proposal_expired, overdue", -2, { rule: "proposal_expired", ...PROPOSAL, valid_until: day(-3) }],
  ["proposal_expired, this week", 3, { rule: "proposal_expired", ...PROPOSAL, valid_until: day(2) }],
  ["close_or_extend", 0, {}],
  ["check_back", -4, {}],
  ["follow_up", -1, {}],
];

describe("the digest and Home say the same thing for every rule", () => {
  it.each(CASES)("%s", async (name, due, over) => {
    const row = actionRow(1, due, { rule: name.split(",")[0], ...over });
    const fake = fakePostgrest({
      url: "https://wording-fake.example.test",
      tables: { action_items: [row], action_summary: summaryOf([row]), locations: LOCATIONS, settings: [] },
      rpc: () => ({ status: 200, body: [] }),
    });
    vi.stubGlobal("fetch", fake.fetch);
    renderSignedIn(<ActionList userId={STAFF.user_id} whose={{ kind: "mine" }} onWhose={() => {}} />, { me: STAFF });
    const link = await waitFor(() => screen.getByRole("link"));
    const mail = wording({ ...row, contact: row.lead_contact_name, company: row.lead_company } as unknown as Parameters<typeof wording>[0]);
    const lines = Array.from(link.querySelectorAll("span > span")).map((s) => textOf(s as HTMLElement));
    expect(lines[0]).toBe(mail.title);
    if (mail.detail) expect(lines[1]).toBe(mail.detail);
    else expect(lines[1]).toContain(String(row.lead_contact_name));
    expect(link.getAttribute("href")).toBe(mail.to);
  });
});

/** 17: every rule about a customer, and every item it can name */
const CUSTOMER_CASES: [string, FakeRow][] = [
  ["onboarding_idle", {}], ["papers_to_review", { n_items: 1 }], ["papers_to_review", { n_items: 3 }], ["ready_to_verify", {}], ["pondy_gst", {}], ["registration_pending", {}],
  ...["exception_due", "still_needed", "paper_expires"].flatMap((rule) => Object.keys(ITEM_LABEL).map((item): [string, FakeRow] => [rule, { item }])),
];
describe("17: and the same thing for every rule about a customer", () => {
  it("title, detail, customer and the page it opens", async () => {
    const rows = CUSTOMER_CASES.map(([rule, over], n) => customerActionRow(n, -1, { ...over, rule }));
    const fake = fakePostgrest({
      url: "https://wording-fake.example.test",
      tables: { action_items: rows, action_summary: summaryOf(rows), locations: LOCATIONS, settings: [] }, rpc: () => ({ status: 200, body: [] }),
    });
    vi.stubGlobal("fetch", fake.fetch);
    renderSignedIn(<ActionList userId={STAFF.user_id} whose={{ kind: "mine" }} onWhose={() => {}} />, { me: STAFF });
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(rows.length));
    const links = screen.getAllByRole("link"), titles = new Set<string>();
    for (const row of rows) {
      const link = links.find((l) => l.getAttribute("href") === `/customers/${row.customer_id}`)!;
      const mail = wording({ ...row, customer: row.customer_name, n: row.n_items } as unknown as Parameters<typeof wording>[0]);
      const lines = Array.from(link.querySelectorAll("span > span")).map((s) => textOf(s as HTMLElement));
      expect(lines[0], String(row.rule)).toBe(mail.title);
      if (mail.detail) expect(lines[1]).toBe(mail.detail);
      expect(textOf(link)).toContain(String(row.customer_name));
      expect(textOf(link)).toContain("Customers");
      expect(textOf(link)).not.toMatch(/null|undefined|LD-/);
      expect(mail.to).toBe(`/customers/${row.customer_id}`);
      titles.add(mail.title);
    }
    expect(titles.size).toBe(rows.length);
  });
});

it("17: an email names each item of the checklist as the customer page does", () => {
  expect(ITEMS).toEqual(ITEM_LABEL);
});

it("16: a file alert names each kind of document as the customer page does", () => {
  expect(DOCUMENT_KINDS).toEqual(Object.fromEntries(KINDS.map((k) => [k.value, k.label])));
});
