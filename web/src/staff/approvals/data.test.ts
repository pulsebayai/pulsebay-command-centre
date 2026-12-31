// Approvals read hooks and deciders() (web/src/staff/approvals/data.ts): spec 04 FR-2, AC-18 (hooks)
// and decisions D5, D6; plan step 3a, against the interfaces in step 3b. Tester-owned.
// Red until 3b: "./data" doesn't exist.
//
// The fake PostgREST (web/src/fixtures/postgrest.ts) stubs globalThis.fetch and honours filters,
// or=(…), order, limit and Prefer: count=exact, so each case checks both the request a hook sends
// and the rows it returns. Supabase URL and key are dummy values from vi.stubEnv, set before data.ts
// is imported. Every row is made up; people are "E2E Approvals …" with @example.test addresses.
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fakePostgrest, type FakeRequest, type FakeRow } from "../../fixtures/postgrest";
import type { Person } from "../leads/data";

const SUPABASE_URL = "https://approvals-fake.example.test";
const ANON_KEY = "dummy-anon-key-for-test";

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = uid(9001);
const OTHER = uid(9002);
const LEAD = uid(5001);
const OTHER_LEAD = uid(5002);

let data: typeof import("./data");

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", ANON_KEY);
  data = await import("./data");
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

/** A made-up approval_overview row; every column of ApprovalRow. */
function request(n: number, over: Partial<FakeRow> = {}): FakeRow {
  return {
    id: uid(n), ref: `AP-${String(n).padStart(5, "0")}`, type: "lead_extension", lead_id: LEAD,
    target_type: "lead", target_id: LEAD, target_version: null, extend_until: "2026-12-31",
    terms: {}, reason: `E2E reason ${n}`, requested_by: ME, requested_at: "2026-12-01T05:00:00+00:00",
    decision: null, decision_reason: null, decided_by: null, decided_at: null, voided_at: null, void_reason: null,
    requester_name: "E2E Approvals Staff", decider_name: null, lead_ref: "LD-05001", lead_contact_name: "E2E Contact",
    lead_company: "E2E Test Co", lead_stage: "new", lead_owner_id: ME, lead_owner_name: "E2E Approvals Staff",
    status: "waiting", closed_because: null, waiting_working_days: 2, overdue: false, decision_working_days: null,
    ...over,
  };
}
/** A decided row: decision, status, who and when. */
const decided = (n: number, status: "approved" | "rejected" | "withdrawn" | "no_longer_needed", decidedAt: string, over: Partial<FakeRow> = {}) =>
  request(n, { decision: status, status, decided_by: OTHER, decided_at: decidedAt, decision_reason: `E2E decision ${n}`,
    decider_name: "E2E Approvals Super B", waiting_working_days: null, decision_working_days: 1, ...over });

function setup(rows: FakeRow[], fail?: (req: FakeRequest) => { status: number; body: unknown } | undefined) {
  const fake = fakePostgrest({ url: SUPABASE_URL, tables: { approval_overview: rows }, fail });
  vi.stubGlobal("fetch", fake.fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return { fake, client, wrapper };
}

/** Lets any request a hook would send start (two macrotask turns; no wall-clock wait). */
async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

const ids = (rows: { id: string }[] | undefined) => (rows ?? []).map((r) => r.id);
const sortedParams = (reqs: FakeRequest[]) => reqs.map((r) => JSON.stringify(r.params)).sort();
const p = (entries: Record<string, string>) => JSON.stringify(Object.entries(entries).sort((a, b) => (a[0] + "=" + a[1] < b[0] + "=" + b[1] ? -1 : 1)));

// ---------------------------------------------------------------------------------------------
describe("useWaitingForMe (AC-18)", () => {
  const rows = [
    request(1, { requested_by: OTHER }),
    request(2, { requested_by: OTHER, overdue: true }),
    request(3, { requested_by: OTHER }),
    request(4, { requested_by: ME, overdue: true }), // the viewer's own: counted too, since a super admin can decide it (10 AC-6)
    decided(5, "approved", "2026-12-09T09:00:00+00:00", { requested_by: OTHER }),
    decided(6, "rejected", "2026-12-08T09:00:00+00:00", { requested_by: OTHER, overdue: false }),
  ];

  it("a super admin: exactly two head counts on approval_overview, own requests included, giving waiting 4 and overdue 2", async () => {
    const { fake, wrapper } = setup(rows);
    const { result } = renderHook(() => data.useWaitingForMe(ME, true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ waiting: 4, overdue: 2 });

    expect(fake.requests).toHaveLength(2);
    expect(fake.requests.map((r) => [r.method, r.path])).toEqual([["HEAD", "/rest/v1/approval_overview"], ["HEAD", "/rest/v1/approval_overview"]]);
    for (const r of fake.requests) expect(r.headers.get("prefer") ?? "").toMatch(/count=exact/);
    expect(sortedParams(fake.requests)).toEqual([
      p({ select: "id", status: "eq.waiting" }),
      p({ select: "id", status: "eq.waiting", overdue: "is.true" }),
    ].sort());
  });

  it("is keyed [\"approvals\", \"waiting-for-me\", userId] and refetches every 2 minutes and on window focus", async () => {
    const { client, wrapper } = setup(rows);
    const { result } = renderHook(() => data.useWaitingForMe(ME, true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const q = client.getQueryCache().find({ queryKey: ["approvals", "waiting-for-me", ME], exact: true });
    expect(q, "the query is in the cache under its key").toBeDefined();
    const o = q!.options as { refetchInterval?: unknown; refetchOnWindowFocus?: unknown };
    expect({ refetchInterval: o.refetchInterval, refetchOnWindowFocus: o.refetchOnWindowFocus }).toEqual({ refetchInterval: 120_000, refetchOnWindowFocus: true });
  });

  it("staff and landlords (not super): no request at all", async () => {
    const { fake, wrapper } = setup(rows);
    const { result } = renderHook(() => data.useWaitingForMe(ME, false), { wrapper });
    await settle();
    expect({ requests: fake.requests.length, fetchStatus: result.current.fetchStatus }).toEqual({ requests: 0, fetchStatus: "idle" });
  });
});

// ---------------------------------------------------------------------------------------------
describe("useMyRequests (AC-18, D6)", () => {
  // Now: 10 Dec 2026, 12:00 IST. 14 days before: 26 Nov 2026 06:30 UTC.
  const NOW = "2026-12-10T06:30:00.000Z";
  const CUT = "2026-11-26T06:30:00.000Z";
  const fixTime = () => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(NOW)); };

  it("waiting oldest first, then decided in the last 14 days newest first; older and other people's rows are left out", async () => {
    fixTime();
    const { wrapper } = setup([
      decided(11, "approved", "2026-12-09T09:00:00+00:00", { requested_at: "2026-12-01T05:00:00+00:00" }),
      request(12, { requested_at: "2026-12-08T05:00:00+00:00" }),
      decided(13, "withdrawn", "2026-11-27T09:00:00+00:00", { decided_by: ME }), // 13 days ago: in
      decided(14, "approved", "2026-11-25T06:00:00+00:00"),                       // 15 days ago: out
      request(15, { requested_at: "2026-11-20T05:00:00+00:00" }),
      decided(16, "rejected", "2026-12-03T09:00:00+00:00"),
      request(17, { requested_by: OTHER, requested_at: "2026-11-01T05:00:00+00:00" }),
      decided(18, "approved", "2026-12-09T10:00:00+00:00", { requested_by: OTHER }),
    ]);
    const { result } = renderHook(() => data.useMyRequests(ME, true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect({ rows: ids(result.current.data?.rows), more: result.current.data?.more })
      .toEqual({ rows: [uid(15), uid(12), uid(11), uid(16), uid(13)], more: 0 });
  });

  it("sends one request: requested_by, the 14-day or-filter, the order, 6 rows and an exact count", async () => {
    fixTime();
    const { fake, wrapper } = setup([request(21)]);
    const { result } = renderHook(() => data.useMyRequests(ME, true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fake.requests).toHaveLength(1);
    const [r] = fake.requests;
    expect([r.method, r.path]).toEqual(["GET", "/rest/v1/approval_overview"]);
    expect(r.headers.get("prefer") ?? "").toMatch(/count=exact/);
    expect(JSON.stringify(r.params)).toEqual(p({
      select: "*", requested_by: `eq.${ME}`, or: `(status.eq.waiting,decided_at.gte."${CUT}")`,
      order: "decided_at.desc.nullsfirst,requested_at.asc", limit: "6",
    }));
  });

  it("at most 5 rows, and more is the rest of the count", async () => {
    fixTime();
    const { wrapper } = setup([
      request(31, { requested_at: "2026-12-02T05:00:00+00:00" }),
      request(32, { requested_at: "2026-12-01T05:00:00+00:00" }),
      request(33, { requested_at: "2026-12-03T05:00:00+00:00" }),
      decided(34, "approved", "2026-12-09T09:00:00+00:00"),
      decided(35, "rejected", "2026-12-08T09:00:00+00:00"),
      decided(36, "withdrawn", "2026-12-07T09:00:00+00:00"),
      decided(37, "no_longer_needed", "2026-12-06T09:00:00+00:00", { closed_because: "won" }),
      decided(38, "approved", "2026-12-05T09:00:00+00:00"),
    ]);
    const { result } = renderHook(() => data.useMyRequests(ME, true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect({ rows: ids(result.current.data?.rows), more: result.current.data?.more })
      .toEqual({ rows: [uid(32), uid(31), uid(33), uid(34), uid(35)], more: 3 });
  });

  it("is keyed [\"approvals\", \"mine\", userId] and sends nothing when not enabled", async () => {
    fixTime();
    const on = setup([request(41)]);
    const { result } = renderHook(() => data.useMyRequests(ME, true), { wrapper: on.wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(on.client.getQueryCache().find({ queryKey: ["approvals", "mine", ME], exact: true }), "the query's key").toBeDefined();

    const off = setup([request(42)]);
    const disabled = renderHook(() => data.useMyRequests(ME, false), { wrapper: off.wrapper });
    await settle();
    expect({ requests: off.fake.requests.length, fetchStatus: disabled.result.current.fetchStatus }).toEqual({ requests: 0, fetchStatus: "idle" });
  });
});

// ---------------------------------------------------------------------------------------------
describe("useApprovalQueue (FR-2)", () => {
  it("reads waiting requests, oldest first, under [\"approvals\", \"queue\"]", async () => {
    const { fake, client, wrapper } = setup([
      request(51, { requested_at: "2026-12-05T05:00:00+00:00", requested_by: OTHER }),
      decided(52, "approved", "2026-12-09T09:00:00+00:00", { requested_at: "2026-11-01T05:00:00+00:00" }),
      request(53, { requested_at: "2026-12-01T05:00:00+00:00" }),
      request(54, { requested_at: "2026-12-03T05:00:00+00:00", lead_id: OTHER_LEAD }),
    ]);
    const { result } = renderHook(() => data.useApprovalQueue(true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(ids(result.current.data)).toEqual([uid(53), uid(54), uid(51)]);
    expect(fake.requests.map((r) => [r.method, r.path, JSON.stringify(r.params)]))
      .toEqual([["GET", "/rest/v1/approval_overview", p({ select: "*", status: "eq.waiting", order: "requested_at.asc" })]]);
    expect(client.getQueryCache().find({ queryKey: ["approvals", "queue"], exact: true }), "the query's key").toBeDefined();
  });

  it("sends nothing when not enabled", async () => {
    const { fake, wrapper } = setup([request(55)]);
    const { result } = renderHook(() => data.useApprovalQueue(false), { wrapper });
    await settle();
    expect({ requests: fake.requests.length, fetchStatus: result.current.fetchStatus }).toEqual({ requests: 0, fetchStatus: "idle" });
  });

  it("a refused read fails the query with the friendly message (must())", async () => {
    const { wrapper } = setup([request(56)], () => ({ status: 403, body: { code: "42501", details: null, hint: null, message: "permission denied for view approval_overview" } }));
    const { result } = renderHook(() => data.useApprovalQueue(true), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect((result.current.error as Error).message).toBe("You don't have access to do that.");
  });
});

// ---------------------------------------------------------------------------------------------
describe("useApprovalHistory (FR-2, trim b)", () => {
  it("reads the last 50 decided requests, newest decision first, ties by id, under [\"approvals\", \"history\"]", async () => {
    const { fake, client, wrapper } = setup([
      decided(63, "rejected", "2026-12-08T09:00:00+00:00"),
      request(60),
      decided(62, "approved", "2026-12-09T09:00:00+00:00"),
      decided(61, "withdrawn", "2026-12-08T09:00:00+00:00"),
      decided(64, "no_longer_needed", "2026-12-01T09:00:00+00:00", { closed_because: "lost" }),
    ]);
    const { result } = renderHook(() => data.useApprovalHistory(true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(ids(result.current.data)).toEqual([uid(62), uid(61), uid(63), uid(64)]);
    expect(fake.requests.map((r) => [r.method, r.path, JSON.stringify(r.params)])).toEqual([[
      "GET", "/rest/v1/approval_overview",
      p({ select: "*", status: "neq.waiting", order: "decided_at.desc,id.asc", limit: "50" }),
    ]]);
    expect(fake.requests[0].url.searchParams.has("offset"), "no offset (no paging)").toBe(false);
    expect(client.getQueryCache().find({ queryKey: ["approvals", "history"], exact: true }), "the query's key").toBeDefined();
  });

  it("sends nothing when not enabled", async () => {
    const { fake, wrapper } = setup([decided(65, "approved", "2026-12-09T09:00:00+00:00")]);
    const { result } = renderHook(() => data.useApprovalHistory(false), { wrapper });
    await settle();
    expect({ requests: fake.requests.length, fetchStatus: result.current.fetchStatus }).toEqual({ requests: 0, fetchStatus: "idle" });
  });
});

// ---------------------------------------------------------------------------------------------
describe("useLeadApprovals (FR-2)", () => {
  it("reads one lead's requests, newest first, under [\"approvals\", \"lead\", leadId]", async () => {
    const { fake, client, wrapper } = setup([
      decided(71, "rejected", "2026-12-02T09:00:00+00:00", { requested_at: "2026-12-01T05:00:00+00:00" }),
      request(72, { requested_at: "2026-12-08T05:00:00+00:00" }),
      request(73, { requested_at: "2026-12-09T05:00:00+00:00", lead_id: OTHER_LEAD, target_id: OTHER_LEAD }),
      decided(74, "approved", "2026-12-05T09:00:00+00:00", { requested_at: "2026-12-04T05:00:00+00:00" }),
    ]);
    const { result } = renderHook(() => data.useLeadApprovals(LEAD), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(ids(result.current.data)).toEqual([uid(72), uid(74), uid(71)]);
    expect(fake.requests.map((r) => [r.method, r.path, JSON.stringify(r.params)]))
      .toEqual([["GET", "/rest/v1/approval_overview", p({ select: "*", lead_id: `eq.${LEAD}`, order: "requested_at.desc" })]]);
    expect(client.getQueryCache().find({ queryKey: ["approvals", "lead", LEAD], exact: true }), "the query's key").toBeDefined();
  });

  it("sends nothing without a lead id", async () => {
    const { fake, wrapper } = setup([request(75)]);
    const { result } = renderHook(() => data.useLeadApprovals(undefined), { wrapper });
    await settle();
    expect({ requests: fake.requests.length, fetchStatus: result.current.fetchStatus }).toEqual({ requests: 0, fetchStatus: "idle" });
  });
});

// ---------------------------------------------------------------------------------------------
describe("deciders() (D5)", () => {
  const person = (n: number, full_name: string, role: Person["role"], status: Person["status"] = "active"): Person =>
    ({ user_id: uid(n), full_name, email: `ap-person-${n}@example.test`, role, status });
  const SUPER_A = person(1, "E2E Approvals Super A", "super_admin");
  const ZOYA = person(2, "E2E Zoya Super", "super_admin");
  const ASHA = person(3, "e2e asha super", "super_admin");
  const NO_NAME = person(4, "", "super_admin");
  const people: Person[] = [
    ZOYA, SUPER_A, person(5, "E2E Disabled Super", "super_admin", "disabled"), ASHA,
    person(6, "E2E Approvals Staff", "staff"), NO_NAME, person(7, "E2E Approvals Landlord", "landlord"),
  ];

  it("active super admins other than the excluded one, name else email, sorted with localeCompare(…, \"en\"), joined with \" or \"", () => {
    expect(data.deciders(people, SUPER_A.user_id)).toBe("ap-person-4@example.test or e2e asha super or E2E Zoya Super");
  });

  it("with no one excluded, every active super admin", () => {
    expect(data.deciders(people, null)).toBe("ap-person-4@example.test or E2E Approvals Super A or e2e asha super or E2E Zoya Super");
  });

  it("one other super admin: just that name", () => {
    expect(data.deciders([SUPER_A, ZOYA], SUPER_A.user_id)).toBe("E2E Zoya Super");
  });

  it("no other active super admin, or no people yet: \"the other super admin\"", () => {
    expect([
      data.deciders([SUPER_A, person(5, "E2E Disabled Super", "super_admin", "disabled")], SUPER_A.user_id),
      data.deciders([], null),
      data.deciders(undefined, SUPER_A.user_id),
    ]).toEqual(["the other super admin", "the other super admin", "the other super admin"]);
  });

  it("approvers(): a super admin reads \"you\" first, others the plain names; \"you\" alone when nobody else can (10 AC-8)", () => {
    const viewer = (p: Person) => ({ user_id: p.user_id, isSuper: p.role === "super_admin" });
    const staff = person(6, "E2E Approvals Staff", "staff");
    expect(data.approvers([SUPER_A, ZOYA, staff], viewer(SUPER_A))).toBe("you or E2E Zoya Super");
    expect(data.approvers([SUPER_A, ZOYA, staff], viewer(staff))).toBe("E2E Approvals Super A or E2E Zoya Super");
    expect(data.approvers([SUPER_A, person(5, "E2E Disabled Super", "super_admin", "disabled")], viewer(SUPER_A))).toBe("you");
    expect(data.approvers(undefined, viewer(staff))).toBe("the other super admin");
  });
});
