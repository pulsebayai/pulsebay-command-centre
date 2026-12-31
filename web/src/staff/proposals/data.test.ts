// Proposals data layer (web/src/staff/proposals/data.ts): spec 05 FR-2, plan 05 step 2a against the
// interfaces in step 2c (incl. A-R1 useProposalTariffs). Tester-owned. Red until 2c: "./data" doesn't exist.
//
// The fake PostgREST (web/src/fixtures/postgrest.ts) stubs globalThis.fetch and honours filters, order and
// select lists, so each case checks the request a hook sends and the rows it returns. Supabase URL and key
// are dummy values from vi.stubEnv, set before data.ts is imported. Mutations go through useAction (04's
// settings/data.ts); the fresh-code and toast contexts use their defaults. Every row is made up.
//
// Totals: proposal_version_overview's line_count, monthly_paise, tariff_monthly_paise, gst_paise and
// total_paise are sums (numeric or bigint in Postgres). Whether PostgREST sends them as JSON numbers or
// strings, the hooks return numbers (verifier's note, 1d).
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fakePostgrest, type FakeAnswer, type FakeRequest, type FakeRow } from "../../fixtures/postgrest";
import {
  HARBOUR, LAKESIDE, LEAD, PROPOSAL, T_CABIN, T_DESK, T_HOT, VERSION, LOCATIONS, lineRow, pid, priceListRow, versionRow,
} from "../../fixtures/proposals";

const SUPABASE_URL = "https://proposals-fake.example.test";
const ANON_KEY = "dummy-anon-key-for-test";

let data: typeof import("./data");

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", ANON_KEY);
  data = await import("./data");
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const row = (r: object) => r as unknown as FakeRow;

function setup(tables: Record<string, FakeRow[]>, rpc?: (fn: string, args: unknown, req: FakeRequest) => FakeAnswer) {
  const fake = fakePostgrest({ url: SUPABASE_URL, tables, rpc });
  vi.stubGlobal("fetch", fake.fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return { fake, client, wrapper };
}

/** Lets any request a hook would send start (two macrotask turns; no wall-clock wait). */
async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

const params = (r: FakeRequest, without: string[] = []) =>
  Object.fromEntries(r.params.filter(([k]) => !without.includes(k)));
const cached = (client: QueryClient, key: unknown[]) => client.getQueryCache().find({ queryKey: key, exact: true });

// Two proposals on one lead. PR-00011 (older) has versions 1 and 2; PR-00012 has version 1, created between them.
const P_OLD = pid(6301);
const P_NEW = pid(6302);
const overviewRows = () => [
  row(versionRow({ id: pid(6313), proposal_id: P_NEW, ref: "PR-00012", version_no: 1, created_at: "2026-12-05T05:00:00+00:00" })),
  row(versionRow({ id: pid(6312), proposal_id: P_OLD, ref: "PR-00011", version_no: 2, created_at: "2026-12-10T05:00:00+00:00" })),
  row(versionRow({ id: pid(6311), proposal_id: P_OLD, ref: "PR-00011", version_no: 1, created_at: "2026-12-01T05:00:00+00:00" })),
  row(versionRow({ id: pid(6399), lead_id: pid(5299), proposal_id: pid(6399), ref: "PR-00099", version_no: 1 })),
];

// ---------------------------------------------------------------------------------------------
describe("useLeadProposals (FR-2)", () => {
  it("one read of proposal_version_overview by lead_id; every version, by proposal (oldest first), then version_no", async () => {
    const { fake, client, wrapper } = setup({ proposal_version_overview: overviewRows() });
    const { result } = renderHook(() => data.useLeadProposals(LEAD), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fake.requests.map((r) => [r.method, r.path])).toEqual([["GET", "/rest/v1/proposal_version_overview"]]);
    expect(params(fake.requests[0], ["order"])).toEqual({ select: "*", lead_id: `eq.${LEAD}` });
    expect(result.current.data!.map((v) => v.id)).toEqual([pid(6311), pid(6312), pid(6313)]);
    expect(cached(client, ["proposals", "lead", LEAD])).toBeDefined();
  });

  it("no lead id: no request", async () => {
    const { fake, wrapper } = setup({ proposal_version_overview: overviewRows() });
    const { result } = renderHook(() => data.useLeadProposals(undefined), { wrapper });
    await settle();
    expect({ requests: fake.requests.length, fetchStatus: result.current.fetchStatus }).toEqual({ requests: 0, fetchStatus: "idle" });
  });

  it("totals sent as strings come back as numbers", async () => {
    const r = { ...row(versionRow()), line_count: "3", monthly_paise: "4460000", tariff_monthly_paise: "4760000",
      gst_paise: "802801", total_paise: "5262801" };
    const { wrapper } = setup({ proposal_version_overview: [r] });
    const { result } = renderHook(() => data.useLeadProposals(LEAD), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const v = result.current.data![0];
    expect([v.line_count, v.monthly_paise, v.tariff_monthly_paise, v.gst_paise, v.total_paise])
      .toEqual([3, 4460000, 4760000, 802801, 5262801]);
  });

  it("totals sent as numbers stay the same numbers", async () => {
    const { wrapper } = setup({ proposal_version_overview: [row(versionRow())] });
    const { result } = renderHook(() => data.useLeadProposals(LEAD), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const v = result.current.data![0];
    expect([v.line_count, v.monthly_paise, v.tariff_monthly_paise, v.gst_paise, v.total_paise])
      .toEqual([3, 4460000, 4760000, 802801, 5262801]);
  });
});

describe("useProposal (FR-2)", () => {
  it("one read of proposal_version_overview by proposal_id; versions by version_no; numbers for totals", async () => {
    const rows = overviewRows();
    (rows[1] as Record<string, unknown>).total_paise = "5262801";
    const { fake, client, wrapper } = setup({ proposal_version_overview: rows });
    const { result } = renderHook(() => data.useProposal(P_OLD), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fake.requests.map((r) => [r.method, r.path])).toEqual([["GET", "/rest/v1/proposal_version_overview"]]);
    expect(params(fake.requests[0], ["order"])).toEqual({ select: "*", proposal_id: `eq.${P_OLD}` });
    expect(result.current.data!.map((v) => v.version_no)).toEqual([1, 2]);
    expect(result.current.data![1].total_paise).toBe(5262801);
    expect(cached(client, ["proposals", "versions", P_OLD])).toBeDefined();
  });
});

describe("useProposalLines (FR-2)", () => {
  it("one read of proposal_lines by version_id, ordered by position", async () => {
    const lines = [lineRow({ id: pid(8212), position: 2 }), lineRow({ id: pid(8211), position: 1 }),
      lineRow({ id: pid(8299), version_id: pid(6299) })].map(row);
    const { fake, client, wrapper } = setup({ proposal_lines: lines });
    const { result } = renderHook(() => data.useProposalLines(VERSION), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fake.requests.map((r) => [r.method, r.path])).toEqual([["GET", "/rest/v1/proposal_lines"]]);
    expect(params(fake.requests[0])).toEqual({ select: "*", version_id: `eq.${VERSION}`, order: "position.asc" });
    expect(result.current.data!.map((l) => l.id)).toEqual([pid(8211), pid(8212)]);
    expect(cached(client, ["proposals", "lines", VERSION])).toBeDefined();
  });
});

describe("usePriceList (FR-2)", () => {
  it("one read of proposal_price_list by location_sort, then service_sort", async () => {
    const rows = [
      priceListRow({ location_id: LAKESIDE, location_sort: 2, service_sort: 1 }),
      priceListRow({ service_code: "E2E-PC", service_sort: 2, tariff_id: T_CABIN }),
      priceListRow(),
    ].map(row);
    const { fake, client, wrapper } = setup({ proposal_price_list: rows });
    const { result } = renderHook(() => data.usePriceList(true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fake.requests.map((r) => [r.method, r.path])).toEqual([["GET", "/rest/v1/proposal_price_list"]]);
    expect(params(fake.requests[0])).toEqual({ select: "*", order: "location_sort.asc,service_sort.asc" });
    expect(result.current.data!.map((p) => [p.location_sort, p.service_sort])).toEqual([[1, 1], [1, 2], [2, 1]]);
    expect(cached(client, ["proposals", "price-list"])).toBeDefined();
  });

  it("not enabled: no request", async () => {
    const { fake, wrapper } = setup({ proposal_price_list: [row(priceListRow())] });
    renderHook(() => data.usePriceList(false), { wrapper });
    await settle();
    expect(fake.requests).toHaveLength(0);
  });
});

describe("useProposalRefs (FR-2, T9)", () => {
  const rows = [{ id: P_OLD, ref: "PR-00011" }, { id: P_NEW, ref: "PR-00012" }, { id: pid(6399), ref: "PR-00099" }];

  it("one read of proposals?id=in.(…)&select=id,ref", async () => {
    const { fake, client, wrapper } = setup({ proposals: rows });
    const { result } = renderHook(() => data.useProposalRefs([P_OLD, P_NEW]), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fake.requests.map((r) => [r.method, r.path])).toEqual([["GET", "/rest/v1/proposals"]]);
    expect(params(fake.requests[0])).toEqual({ id: `in.(${P_OLD},${P_NEW})`, select: "id,ref" });
    expect(result.current.data).toEqual([{ id: P_OLD, ref: "PR-00011" }, { id: P_NEW, ref: "PR-00012" }]);
    expect(cached(client, ["proposals", "refs", P_OLD, P_NEW])).toBeDefined();
  });

  it("an empty list: no request", async () => {
    const { fake, wrapper } = setup({ proposals: rows });
    renderHook(() => data.useProposalRefs([]), { wrapper });
    await settle();
    expect(fake.requests).toHaveLength(0);
  });
});

describe("useProposalLocations (FR-2)", () => {
  it("reads only id, name, address, amenities, maps_url, photos_url and the billing firm's name and dates: never manager_name or manager_phone", async () => {
    const rows = LOCATIONS.map((l) => row({ ...l, code: "E2E-X", manager_name: "E2E Manager", manager_phone: "+91 90000 00000", active: true }));
    const { fake, client, wrapper } = setup({ locations: rows });
    const { result } = renderHook(() => data.useProposalLocations([HARBOUR, LAKESIDE]), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fake.requests.map((r) => [r.method, r.path])).toEqual([["GET", "/rest/v1/locations"]]);
    expect(params(fake.requests[0], ["order"])).toEqual({ id: `in.(${HARBOUR},${LAKESIDE})`, select: "id,name,address,amenities,maps_url,photos_url,location_billing_models(effective_from,effective_to,operating_entities(legal_name))" });
    expect(fake.requests[0].url.href).not.toMatch(/manager|gstin|pan\b|bank/);
    expect(result.current.data).toEqual(LOCATIONS);
    expect(cached(client, ["proposals", "locations", HARBOUR, LAKESIDE])).toBeDefined();
  });
});

describe("useProposalTariffs (FR-2, A-R1)", () => {
  const rows = [
    { id: T_HOT, effective_from: "2026-04-01", capacity_note: "E2E note: up to 40 seats", price_paise: 400000 },
    { id: T_DESK, effective_from: "2026-06-01", capacity_note: "", price_paise: 550000 },
    { id: T_CABIN, effective_from: "2026-04-01", capacity_note: "", price_paise: 1260000 },
  ];

  it("one read of tariffs?id=in.(…)&select=id,effective_from,capacity_note", async () => {
    const { fake, client, wrapper } = setup({ tariffs: rows });
    const { result } = renderHook(() => data.useProposalTariffs([T_HOT, T_DESK]), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fake.requests.map((r) => [r.method, r.path])).toEqual([["GET", "/rest/v1/tariffs"]]);
    expect(params(fake.requests[0])).toEqual({ id: `in.(${T_HOT},${T_DESK})`, select: "id,effective_from,capacity_note" });
    expect(result.current.data).toEqual([
      { id: T_HOT, effective_from: "2026-04-01", capacity_note: "E2E note: up to 40 seats" },
      { id: T_DESK, effective_from: "2026-06-01", capacity_note: "" },
    ]);
    expect(cached(client, ["proposals", "tariffs", T_HOT, T_DESK])).toBeDefined();
  });

  it("an empty list: no request", async () => {
    const { fake, wrapper } = setup({ tariffs: rows });
    renderHook(() => data.useProposalTariffs([]), { wrapper });
    await settle();
    expect(fake.requests).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------
describe("mutations: rpc names, exact args, PROPOSAL_REFRESH (FR-2)", () => {
  const SEEN_AT = "2026-12-21T04:05:06.123456+00:00";
  const draft = {
    lines: [
      { service_code: "E2E-HD", location_id: HARBOUR, quantity: 6, price_paise: 350000, tariff_id: T_HOT },
      { service_code: "E2E-PC", location_id: HARBOUR, quantity: 1, price_paise: null, tariff_id: T_CABIN },
      { service_code: "E2E-DD", location_id: LAKESIDE, quantity: 2, price_paise: null, tariff_id: T_DESK },
    ],
    deposit_paise: null, notice_months: null, term_months: 11, availability_note: "Two cabins face the garden.",
  };

  it("PROPOSAL_REFRESH is exactly proposals, approvals, leads and lead_activities", () => {
    expect(data.PROPOSAL_REFRESH).toEqual(["proposals", "approvals", "leads", "lead_activities"]);
  });

  type Case = { name: string; fn: string; run: (d: typeof data) => () => { mutateAsync: (a: never) => Promise<unknown> };
    args: Record<string, unknown>; answer: unknown };
  const cases: Case[] = [
    { name: "useCreateProposal", fn: "create_proposal", run: (d) => () => d.useCreateProposal({}) as never,
      args: { p_lead: LEAD, p: draft }, answer: PROPOSAL },
    { name: "useSaveProposalDraft", fn: "save_proposal_draft", run: (d) => () => d.useSaveProposalDraft({}) as never,
      args: { p_version: VERSION, p: draft, p_seen_at: SEEN_AT }, answer: null },
    { name: "useStartProposalVersion", fn: "start_proposal_version", run: (d) => () => d.useStartProposalVersion({}) as never,
      args: { p_proposal: PROPOSAL }, answer: pid(6203) },
    { name: "useRequestProposalApproval", fn: "request_proposal_approval", run: (d) => () => d.useRequestProposalApproval({}) as never,
      args: { p_version: VERSION, p_reason: "E2E reason: a two-year term" }, answer: pid(7202) },
    { name: "useMarkProposalSent", fn: "record_proposal_sent", run: (d) => () => d.useMarkProposalSent({}) as never,
      args: { p_version: VERSION, p_valid_until: "2027-01-20", p_how: "email", p_note: "E2E note: sent by email" }, answer: null },
  ];

  for (const c of cases) {
    it(`${c.name}: one POST /rest/v1/rpc/${c.fn} with exactly its args; success refreshes PROPOSAL_REFRESH only`, async () => {
      const { fake, client, wrapper } = setup({}, () => ({ status: 200, body: c.answer }));
      for (const k of [["proposals", "lead", LEAD], ["approvals", "queue"], ["leads", "list"], ["lead_activities", LEAD], ["settings"]]) {
        client.setQueryData(k, []);
      }
      const { result } = renderHook(c.run(data), { wrapper });
      let got: unknown;
      await act(async () => { got = await result.current.mutateAsync(c.args as never); });
      expect(fake.requests.map((r) => [r.method, r.path])).toEqual([["POST", `/rest/v1/rpc/${c.fn}`]]);
      expect(fake.requests[0].body).toEqual(c.args);
      if (c.answer !== null) expect(got).toBe(c.answer);
      const state = (k: unknown[]) => client.getQueryState(k)?.isInvalidated;
      expect([state(["proposals", "lead", LEAD]), state(["approvals", "queue"]), state(["leads", "list"]),
        state(["lead_activities", LEAD]), state(["settings"])]).toEqual([true, true, true, true, false]);
    });
  }

  it("save_proposal_draft sends p_seen_at byte for byte (microseconds and offset kept)", async () => {
    const { fake, wrapper } = setup({}, () => ({ status: 200, body: null }));
    const { result } = renderHook(() => data.useSaveProposalDraft({}), { wrapper });
    await act(async () => { await result.current.mutateAsync({ p_version: VERSION, p: draft, p_seen_at: SEEN_AT } as never); });
    expect((fake.requests[0].body as { p_seen_at: unknown }).p_seen_at).toBe(SEEN_AT);
  });

  it("at-tariff lines send price_paise: null (not left out) and every line its tariff_id", async () => {
    const { fake, wrapper } = setup({}, () => ({ status: 200, body: PROPOSAL }));
    const { result } = renderHook(() => data.useCreateProposal({}), { wrapper });
    await act(async () => { await result.current.mutateAsync({ p_lead: LEAD, p: draft } as never); });
    const lines = (fake.requests[0].body as { p: typeof draft }).p.lines;
    expect(lines.map((l) => Object.prototype.hasOwnProperty.call(l, "price_paise") && l.price_paise)).toEqual([350000, null, null]);
    expect(lines.map((l) => l.tariff_id)).toEqual([T_HOT, T_CABIN, T_DESK]);
  });
});
