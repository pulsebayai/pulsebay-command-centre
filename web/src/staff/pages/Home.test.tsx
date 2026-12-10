// Home (web/src/staff/pages/Home.tsx): spec 04 AC-18, AC-24, AC-U6, UX §5 H1–H3, and the Test strategy's
// characterization item 4 (with hosted/speed.spec.ts's Home constraint); plan step 5a. Tester-owned.
//
// The first describe block is characterization: green on today's Home (before step 5b) and it must stay
// green after it. The "Your leads" tiles keep their four labels, counts and order; exactly one <p> holds
// each of "Overdue follow-ups", "Due today" and "Close or extend", each with a numeric previous sibling
// (the speed spec's readiness check); the "Coming in the next releases" cards are unchanged; a landlord
// sees neither the leads card nor anything that reads approvals.
//
// The signed-in user comes through AuthCtx (D4; web/src/fixtures/signed-in.tsx); every table comes from
// the fake PostgREST (web/src/fixtures/postgrest.ts). Every person and row is made up; waits are on state.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://home-fake.example.test";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://home-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "dummy-anon-key-for-test");
});

import { HomePage } from "./Home";
import type { Lead, Person } from "../leads/data";
import { fakePostgrest, type FakeAnswer, type FakeRequest, type FakeRow } from "../../fixtures/postgrest";
import { LANDLORD, STAFF, STAFF_TWO, SUPER_A, leadRow, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const LEADS_LABELS = ["Overdue follow-ups", "Due today", "Close or extend", "My open leads"];
const COMING = ["Proposals", "Action list", "Onboarding & KYC", "Agreements & deposits", "Subscriptions & dues"];

/** Made-up leads: for `owner`, 2 overdue, 1 due today, 1 flagged (of 5 open), plus a closed one and another owner's */
function leadsFor(owner: Person): Lead[] {
  const mine = (n: number, over: Partial<Lead>) => leadRow({
    id: uid(6100 + n), ref: `LD-061${String(n).padStart(2, "0")}`, owner_id: owner.user_id, owner_name: owner.full_name,
    close_or_extend: false, followup_state: "later", ...over,
  });
  return [
    mine(1, { followup_state: "overdue" }),
    mine(2, { followup_state: "overdue" }),
    mine(3, { followup_state: "today" }),
    mine(4, { close_or_extend: true }),
    mine(5, {}),
    mine(6, { is_open: false, stage: "lost", followup_state: "overdue", close_or_extend: true }),
    mine(7, { owner_id: STAFF_TWO.user_id, owner_name: STAFF_TWO.full_name, followup_state: "overdue", close_or_extend: true }),
  ];
}

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
function home(opts: { me: Person; leads?: Lead[]; approvals?: FakeRow[]; fail?: (req: FakeRequest) => FakeAnswer | undefined;
  hang?: (method: string, url: URL) => boolean }) {
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { lead_overview: (opts.leads ?? leadsFor(opts.me)) as unknown as FakeRow[], approval_overview: opts.approvals ?? [] },
    fail: opts.fail,
  });
  const fetch: Fetch = (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    // A request that never answers (loading states); still recorded by the fake's own list below
    if (opts.hang?.(method, url)) { fake.requests.push({ method, path: url.pathname, url, params: [], headers: new Headers(init?.headers), body: null }); return new Promise<Response>(() => {}); }
    return fake.fetch(input, init);
  };
  vi.stubGlobal("fetch", fetch);
  const view = renderSignedIn(<HomePage />, { me: opts.me });
  return { ...view, fake };
}

/** Lets pending requests finish (two macrotask turns; no wall-clock wait). */
async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

/** The h2 texts on the page, in document order */
const h2s = () => Array.from(document.querySelectorAll("h2")).map(textOf);
/** The Card (<section>) whose h2 is exactly `title` */
function card(title: string): HTMLElement {
  const h = Array.from(document.querySelectorAll("h2")).filter((x) => textOf(x) === title);
  if (h.length !== 1) throw new Error(`expected one h2 "${title}", found ${h.length}`);
  const s = h[0].closest("section");
  if (!s) throw new Error(`h2 "${title}" is not inside a card`);
  return s as HTMLElement;
}
/** Every <p> on the page whose text is exactly `label` */
const ps = (label: string) => Array.from(document.querySelectorAll("p")).filter((p) => textOf(p) === label);
/** A tile: the number shown just before the label (the "Your leads" tile style) */
function tileNumber(scope: HTMLElement, label: string): HTMLElement {
  const labels = Array.from(scope.querySelectorAll("p, span, div")).filter((el) => el.children.length === 0 && textOf(el) === label);
  if (labels.length !== 1) throw new Error(`expected one tile label "${label}", found ${labels.length}`);
  const n = labels[0].previousElementSibling as HTMLElement | null;
  if (!n) throw new Error(`tile "${label}" has no number before its label`);
  return n;
}
// ---------------------------------------------------------------------------------------------
describe("characterization: today's Home (green before and after step 5b)", () => {
  for (const who of [STAFF, SUPER_A]) {
    it(`${who.role}: "Your leads" keeps its four tiles, labels in order, counting only the viewer's open leads`, async () => {
      home({ me: who });
      const leads = await waitFor(() => {
        const c = card("Your leads");
        expect(textOf(tileNumber(c, "My open leads"))).toBe("5");
        return c;
      });
      const labels = Array.from(leads.querySelectorAll("p")).map(textOf).filter((t) => LEADS_LABELS.includes(t));
      expect(labels).toEqual(LEADS_LABELS);
      expect(LEADS_LABELS.map((l) => textOf(tileNumber(leads, l)))).toEqual(["2", "1", "1", "5"]);
      const link = within(leads).getByRole("link", { name: /Open leads/ });
      expect(link.getAttribute("href")).toBe("/leads");
    });
  }

  it("exactly one <p> holds each of the speed spec's three labels, each with a numeric previous sibling", async () => {
    home({ me: SUPER_A });
    await waitFor(() => expect(textOf(tileNumber(card("Your leads"), "My open leads"))).toBe("5"));
    for (const label of ["Overdue follow-ups", "Due today", "Close or extend"]) {
      const found = ps(label);
      expect(found.length, label).toBe(1);
      expect(textOf(found[0].previousElementSibling!), label).toMatch(/^\d+$/);
    }
  });

  it("\"Coming in the next releases\" keeps its five cards, in order, each \"Coming soon\"", async () => {
    home({ me: STAFF });
    await settle();
    expect(h2s()).toContain("Coming in the next releases");
    const titles = Array.from(document.querySelectorAll("p")).map(textOf).filter((t) => COMING.includes(t));
    expect(titles).toEqual(COMING);
    for (const t of COMING) {
      const section = ps(t)[0].closest("section")!;
      expect(textOf(section)).toContain("Coming soon");
    }
  });

  it("landlord: only \"Coming in the next releases\"; nothing reads leads or approvals", async () => {
    const { fake } = home({ me: LANDLORD });
    await settle();
    await settle();
    expect(h2s()).toEqual(["Coming in the next releases"]);
    expect(fake.to("lead_overview").length).toBe(0);
    expect(fake.to("approval_overview").length).toBe(0);
    expect(screen.queryByText("Your leads")).toBeNull();
  });
});
