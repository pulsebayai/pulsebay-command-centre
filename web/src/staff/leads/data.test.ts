// Characterization of useLeads (web/src/staff/leads/data.ts), 00b plan S1a, before FR-10 changes it.
// Spec "AC-6 in detail": locked today, and kept after the paging change:
//   - it reads lead_overview with select=*;
//   - rows come back ordered by next_followup ascending, nulls last;
//   - a PostgREST error rejects the query with the error's message (as must() does today);
//   - the query key is ["leads"] (Home and the leads page share the cache).
// The FR-10 paging cases (S8a) follow on the same fake: red until useLeads pages (S8c).
//
// The fake PostgREST stubs globalThis.fetch. It:
//   - honours select=* (other selects project the listed columns), offset/limit and the Range header;
//   - honours a multi-key order (col.asc|desc[.nullsfirst|nullslast], keys applied left to right;
//     Postgres defaults: asc → nulls last, desc → nulls first);
//   - returns at most MAX_ROWS (1,000) rows per response, like the default "Max rows", and [] (HTTP 200)
//     for an offset at or past the end;
//   - shuffles tied rows: rows equal on every key of the requested order come back in a deterministic
//     permutation seeded by the request number, as Postgres may (no order → every row ties);
//   - records each request's URL and headers and the most requests in flight at once.
// Supabase URL and key are dummy values from vi.stubEnv, set before data.ts is imported.
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://leads-fake.example.test";
const ANON_KEY = "dummy-anon-key-for-test";
const MAX_ROWS = 1000;

type Row = { id: string; next_followup: string | null; [k: string]: unknown };
type Recorded = { url: URL; headers: Headers };
type FakeOptions = {
  rows: Row[];
  /** answer request number n (1-based, lead_overview requests only) with a PostgREST error */
  failOn?: { request: number; status: number; body: { code: string; message: string; details: string | null; hint: string | null } };
  /** called before answering request number n, so a test can move rows between requests */
  beforeRequest?: (n: number, rows: Row[]) => void;
};

/** mulberry32: small seeded PRNG, so the shuffles are the same on every run */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type OrderKey = { col: string; desc: boolean; nullsFirst: boolean };
function parseOrder(param: string | null): OrderKey[] {
  if (!param) return [];
  return param.split(",").map((part) => {
    const [col, dir = "asc", nulls] = part.split(".");
    const desc = dir === "desc";
    return { col, desc, nullsFirst: nulls ? nulls === "nullsfirst" : desc };
  });
}

function compareBy(keys: OrderKey[]) {
  return (a: Row, b: Row) => {
    for (const k of keys) {
      const x = a[k.col] as string | number | null | undefined;
      const y = b[k.col] as string | number | null | undefined;
      const xn = x === null || x === undefined;
      const yn = y === null || y === undefined;
      if (xn && yn) continue;
      if (xn) return k.nullsFirst ? -1 : 1;
      if (yn) return k.nullsFirst ? 1 : -1;
      if (x === y) continue;
      const c = (x as string | number) < (y as string | number) ? -1 : 1;
      return k.desc ? -c : c;
    }
    return 0;
  };
}

function fakePostgrest({ rows, failOn, beforeRequest }: FakeOptions) {
  const data = rows.map((r) => ({ ...r }));
  const requests: Recorded[] = [];
  const all: Recorded[] = [];
  /** rows in each lead_overview 200 response, by request (null for an error response) */
  const responseRows: (number | null)[] = [];
  let inFlight = 0;
  let maxInFlight = 0;

  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    all.push({ url, headers });
    if (url.origin !== SUPABASE_URL || url.pathname !== "/rest/v1/lead_overview") {
      return new Response(JSON.stringify({ message: `fake PostgREST: no route ${url.pathname}` }), { status: 404, headers: { "content-type": "application/json" } });
    }
    requests.push({ url, headers });
    const n = requests.length;
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await new Promise((r) => setTimeout(r, 0)); // let any concurrent request start
      beforeRequest?.(n, data);
      if (failOn && failOn.request === n) {
        responseRows[n - 1] = null;
        return new Response(JSON.stringify(failOn.body), { status: failOn.status, headers: { "content-type": "application/json" } });
      }
      const keys = parseOrder(url.searchParams.get("order"));
      const cmp = compareBy(keys);
      const sorted = [...data].sort(cmp);
      // Shuffle each run of tied rows with a permutation seeded by the request number.
      const rand = prng(n * 7919);
      for (let i = 0; i < sorted.length; ) {
        let j = i + 1;
        while (j < sorted.length && cmp(sorted[i], sorted[j]) === 0) j++;
        for (let k = j - 1; k > i; k--) {
          const s = i + Math.floor(rand() * (k - i + 1));
          [sorted[k], sorted[s]] = [sorted[s], sorted[k]];
        }
        i = j;
      }
      let offset = Number(url.searchParams.get("offset") ?? 0);
      let limit = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : Infinity;
      const range = headers.get("range")?.match(/^(\d+)-(\d+)$/);
      if (range && !url.searchParams.has("offset") && !url.searchParams.has("limit")) {
        offset = Number(range[1]);
        limit = Number(range[2]) - offset + 1;
      }
      const page = sorted.slice(offset, offset + Math.min(limit, MAX_ROWS));
      const select = url.searchParams.get("select") ?? "*";
      const body = select === "*" ? page : page.map((r) => Object.fromEntries(select.split(",").map((c) => [c, r[c]])));
      responseRows[n - 1] = body.length;
      const end = page.length ? `${offset}-${offset + page.length - 1}` : "*";
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", "content-range": `${end}/*` } });
    } finally {
      inFlight--;
    }
  });
  return { fetch, requests, all, responseRows, maxInFlight: () => maxInFlight };
}

/** Made-up rows; only the fields the tests read. */
function lead(i: number, next_followup: string | null): Row {
  return { id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, ref: `LD-${String(i).padStart(5, "0")}`, contact_name: `E2E Contact ${i}`, company: `E2E Test Co ${i}`, next_followup };
}

let useLeads: typeof import("./data").useLeads;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", ANON_KEY);
  ({ useLeads } = await import("./data"));
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setup(opts: FakeOptions) {
  const fake = fakePostgrest(opts);
  vi.stubGlobal("fetch", fake.fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const hook = renderHook(() => useLeads(), { wrapper });
  return { fake, client, hook };
}

// Scrambled input order, a tie on 2026-12-10 and two leads with no follow-up date.
const ROWS: Row[] = [
  lead(1, "2026-12-12"),
  lead(2, null),
  lead(3, "2026-12-09"),
  lead(4, "2026-12-10"),
  lead(5, null),
  lead(6, "2026-12-15"),
  lead(7, "2026-12-10"),
  lead(8, "2026-12-01"),
];
const EXPECTED_DATES = ["2026-12-01", "2026-12-09", "2026-12-10", "2026-12-10", "2026-12-12", "2026-12-15", null, null];

describe("useLeads (characterization, today's data.ts)", () => {
  it("reads lead_overview with select=*", async () => {
    const { fake, hook } = setup({ rows: ROWS });
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(fake.requests.length).toBeGreaterThan(0);
    expect(fake.requests.map((r) => `${r.url.origin}${r.url.pathname}?select=${r.url.searchParams.get("select")}`))
      .toEqual(fake.requests.map(() => `${SUPABASE_URL}/rest/v1/lead_overview?select=*`));
  });

  it("returns every row ordered by next_followup ascending, nulls last", async () => {
    const { hook } = setup({ rows: ROWS });
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(hook.result.current.data!.map((r) => r.next_followup)).toEqual(EXPECTED_DATES);
  });

  it("rejects with the PostgREST error's message", async () => {
    const { hook } = setup({
      rows: ROWS,
      failOn: { request: 1, status: 500, body: { code: "57014", message: "canceling statement due to statement timeout", details: null, hint: null } },
    });
    await waitFor(() => expect(hook.result.current.isError).toBe(true));
    expect(hook.result.current.error?.message).toBe("canceling statement due to statement timeout");
  });

  it("uses the query key [\"leads\"]", async () => {
    const { client, hook } = setup({ rows: ROWS });
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(client.getQueryCache().findAll().map((q) => q.queryKey)).toEqual([["leads"]]);
  });
});

// ---------------------------------------------------------------------------------------------------
// FR-10 paging (00b plan S8a; spec "AC-6 in detail", "Then the bug reproduction"). Red until S8c.
// Each page: order=next_followup.asc.nullslast,id.asc, offset/limit (page size 1,000), one after
// another from 0, stop after the first page with fewer than 1,000 rows (incl. 0), no count request,
// any page's error rejects with its message, rows de-duplicated by id keeping the first occurrence.
// ---------------------------------------------------------------------------------------------------
const FR10_ORDER = "next_followup.asc.nullslast,id.asc";
const PAGE = "1000";

/** Made-up rows in a scrambled input order (so id order is not input order). */
function scrambled(rows: Row[], seed: number): Row[] {
  const out = [...rows];
  const rand = prng(seed);
  for (let k = out.length - 1; k > 0; k--) {
    const s = Math.floor(rand() * (k + 1));
    [out[k], out[s]] = [out[s], out[k]];
  }
  return out;
}

/** A date n days after 2026-01-01, as YYYY-MM-DD. */
function day(n: number): string {
  return new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
}

/** count rows: the first `ties` share 2026-12-15, the next `nulls` have no date, the rest spread over 700 days. */
function manyLeads(count: number, ties = 0, nulls = 0): Row[] {
  const rows: Row[] = [];
  for (let i = 1; i <= count; i++) {
    if (i <= ties) rows.push(lead(i, "2026-12-15"));
    else if (i <= ties + nulls) rows.push(lead(i, null));
    else rows.push(lead(i, day((i * 37) % 700)));
  }
  return scrambled(rows, count);
}

/** FR-10's order, worked out independently of the fake: next_followup asc, nulls last, then id asc. */
function fr10Ids(rows: Row[]): string[] {
  return [...rows].sort((a, b) => {
    if (a.next_followup !== b.next_followup) {
      if (a.next_followup === null) return 1;
      if (b.next_followup === null) return -1;
      return a.next_followup < b.next_followup ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }).map((r) => r.id);
}

const offsetOf = (r: Recorded) => r.url.searchParams.get("offset") ?? "0";

async function settled(hook: ReturnType<typeof setup>["hook"]) {
  await waitFor(() => expect(hook.result.current.isPending).toBe(false), { timeout: 5000 });
}

describe("useLeads paging (FR-10)", () => {
  it("2,014 rows with 300 ties and 14 nulls: returns all, each id once, in next_followup then id order", async () => {
    const rows = manyLeads(2014, 300, 14);
    const { hook } = setup({ rows });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    const ids = hook.result.current.data!.map((r) => r.id);
    expect(ids.length).toBe(2014);
    expect(new Set(ids).size).toBe(2014);
    expect(ids).toEqual(fr10Ids(rows));
  });

  it("exactly 2,000 rows: 3 requests at offsets 0, 1000, 2000, the last returns [] and the loop stops", async () => {
    const rows = manyLeads(2000);
    const { fake, hook } = setup({ rows });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(hook.result.current.data!.length).toBe(2000);
    expect(fake.requests.length).toBe(3);
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000"]);
    expect(fake.responseRows).toEqual([1000, 1000, 0]);
  });

  it("999 rows: exactly 1 request", async () => {
    const rows = manyLeads(999);
    const { fake, hook } = setup({ rows });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(fake.requests.length).toBe(1);
    expect(hook.result.current.data!.length).toBe(999);
  });

  it("0 rows: exactly 1 request and []", async () => {
    const { fake, hook } = setup({ rows: [] });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(fake.requests.length).toBe(1);
    expect(hook.result.current.data).toEqual([]);
  });

  it("every request carries order=next_followup.asc.nullslast,id.asc and limit=1000", async () => {
    const { fake, hook } = setup({ rows: manyLeads(2014, 300, 14) });
    await settled(hook);
    expect(fake.requests.length).toBeGreaterThan(0);
    expect(fake.requests.map((r) => `order=${r.url.searchParams.get("order")}&limit=${r.url.searchParams.get("limit")}`))
      .toEqual(fake.requests.map(() => `order=${FR10_ORDER}&limit=${PAGE}`));
  });

  it("no request asks for a count (no Prefer: count=…)", async () => {
    const { fake, hook } = setup({ rows: manyLeads(2014, 300, 14) });
    await settled(hook);
    expect(fake.requests.length).toBeGreaterThan(0);
    expect(fake.requests.map((r) => r.headers.get("prefer") ?? "").filter((p) => /count=/.test(p))).toEqual([]);
  });

  it("pages are sequential: at most 1 request in flight", async () => {
    const { fake, hook } = setup({ rows: manyLeads(2014, 300, 14) });
    await settled(hook);
    expect(fake.requests.length).toBeGreaterThan(0);
    expect(fake.maxInFlight()).toBe(1);
  });

  it("an error on the second page rejects with that error's message", async () => {
    const { hook } = setup({
      rows: manyLeads(2014, 300, 14),
      failOn: { request: 2, status: 500, body: { code: "57014", message: "canceling statement due to statement timeout (page 2)", details: null, hint: null } },
    });
    await settled(hook);
    expect(hook.result.current.status).toBe("error");
    expect(hook.result.current.error?.message).toBe("canceling statement due to statement timeout (page 2)");
  });

  it("a lead moved between two page requests appears once, first occurrence kept", async () => {
    // 1,500 rows, no ties or nulls. The first lead in order (2026-01-01) is re-dated to the last date
    // just before page 2 is served, so it is on page 1 and again on page 2.
    const rows = manyLeads(1500);
    const firstId = fr10Ids(rows)[0];
    const firstDate = rows.find((r) => r.id === firstId)!.next_followup;
    expect(firstDate).toBe("2026-01-01");
    const { fake, hook } = setup({
      rows,
      beforeRequest: (n, data) => { if (n === 2) data.find((r) => r.id === firstId)!.next_followup = "2027-12-31"; },
    });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(fake.requests.length).toBe(2);
    const data = hook.result.current.data!;
    expect(data.filter((r) => r.id === firstId).map((r) => r.next_followup)).toEqual(["2026-01-01"]);
    expect(new Set(data.map((r) => r.id)).size).toBe(data.length);
  });
});
