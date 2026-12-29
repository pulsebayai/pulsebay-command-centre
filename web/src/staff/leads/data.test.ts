// Characterization of useLeads (web/src/staff/leads/data.ts), 00b plan S1a, before FR-10 changes it.
// Spec "AC-6 in detail": locked today, and kept after the paging change:
//   - it reads lead_overview with select=* (rewritten at 9l, AC-10: exactly FR-10's 18 columns, in
//     FR-10's order; useLead, the lead page, still reads select=*);
//   - rows come back ordered by next_followup ascending, nulls last;
//   - a PostgREST error rejects the query with the error's message (as must() does today);
//   - the query key is ["leads"] (Home and the leads page share the cache).
// The FR-10 paging cases (S8a) follow on the same fake: red until useLeads pages (S8c).
// 9l (AC-10, FR-10 as amended 2026-12-09, Sankar's second speed improvement): the sequential cases
// are rewritten to the batch contract (pages of 1,000 three at a time, offsets 3b·1000 … +2000; the
// next batch only after all three answered and only if all three were full; walk in offset order;
// lowest-offset error wins; the first short page in offset order ends the read), equally strict.
//
// The fake PostgREST stubs globalThis.fetch. It:
//   - honours select=* (other selects project the listed columns), offset/limit and the Range header;
//   - honours a multi-key order (col.asc|desc[.nullsfirst|nullslast], keys applied left to right;
//     Postgres defaults: asc → nulls last, desc → nulls first);
//   - returns at most MAX_ROWS (1,000) rows per response, like the default "Max rows", and [] (HTTP 200)
//     for an offset at or past the end;
//   - shuffles tied rows: rows equal on every key of the requested order come back in a deterministic
//     permutation seeded by the request number, as Postgres may (no order → every row ties);
//   - records each request's URL and headers and the most requests in flight at once;
//   - (9l) can answer chosen offsets with a PostgREST error (failAt) or a replacement body (pageAt),
//     can hold a response for extra macrotask ticks per offset (ticksAt: a deterministic arrival
//     order, no wall-clock waits), and records the order responses were answered in (answered),
//     the offsets already answered when each request arrived (answeredBefore) and the ids served
//     in each response (responseIds).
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
type PgError = { code: string; message: string; details: string | null; hint: string | null };
type FakeOptions = {
  rows: Row[];
  /** answer request number n (1-based, lead_overview requests only) with a PostgREST error */
  failOn?: { request: number; status: number; body: PgError };
  /** answer the request at this offset with a PostgREST error */
  failAt?: Record<number, { status: number; body: PgError }>;
  /** answer the request at this offset with exactly these rows (as stored, then projected) */
  pageAt?: Record<number, Row[]>;
  /** extra macrotask ticks to hold the response at this offset (default 0) */
  ticksAt?: (offset: number) => number;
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

function fakePostgrest({ rows, failOn, failAt, pageAt, ticksAt, beforeRequest }: FakeOptions) {
  const data = rows.map((r) => ({ ...r }));
  const requests: Recorded[] = [];
  const all: Recorded[] = [];
  /** rows in each lead_overview 200 response, by request (null for an error response) */
  const responseRows: (number | null)[] = [];
  /** ids in each lead_overview 200 response, by request (null for an error response) */
  const responseIds: (string[] | null)[] = [];
  /** offsets of lead_overview requests, in the order they were answered */
  const answered: number[] = [];
  /** for each request (by request number), the offsets already answered when it arrived, ascending */
  const answeredBefore: number[][] = [];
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
    const reqOffset = Number(url.searchParams.get("offset") ?? 0);
    answeredBefore[n - 1] = [...answered].sort((a, b) => a - b);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await new Promise((r) => setTimeout(r, 0)); // let any concurrent request start
      for (let t = ticksAt?.(reqOffset) ?? 0; t > 0; t--) await new Promise((r) => setTimeout(r, 0));
      beforeRequest?.(n, data);
      const fail = failOn && failOn.request === n ? failOn : failAt?.[reqOffset];
      if (fail) {
        responseRows[n - 1] = null;
        responseIds[n - 1] = null;
        return new Response(JSON.stringify(fail.body), { status: fail.status, headers: { "content-type": "application/json" } });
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
      const page = pageAt?.[offset] ?? sorted.slice(offset, offset + Math.min(limit, MAX_ROWS));
      const select = url.searchParams.get("select") ?? "*";
      const body = select === "*" ? page : page.map((r) => Object.fromEntries(select.split(",").map((c) => [c, r[c]])));
      responseRows[n - 1] = body.length;
      responseIds[n - 1] = page.map((r) => r.id);
      const end = page.length ? `${offset}-${offset + page.length - 1}` : "*";
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", "content-range": `${end}/*` } });
    } finally {
      inFlight--;
      answered.push(reqOffset);
    }
  });
  return { fetch, requests, all, responseRows, responseIds, answered, answeredBefore, maxInFlight: () => maxInFlight };
}

/** Made-up rows; only the fields the tests read. */
function lead(i: number, next_followup: string | null): Row {
  return { id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, ref: `LD-${String(i).padStart(5, "0")}`, contact_name: `E2E Contact ${i}`, company: `E2E Test Co ${i}`, next_followup };
}

let useLeads: typeof import("./data").useLeads;
let useLead: typeof import("./data").useLead;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", ANON_KEY);
  ({ useLeads, useLead } = await import("./data"));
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

/** FR-10 (amended 2026-12-09, AC-10): the 18 list columns, exactly, in this order, no spaces. */
const LEADS_COLUMNS = "id,ref,kind,contact_name,company,mobile,whatsapp,email,aggregator_ref,source,owner_id,owner_name,stage,next_followup,closed_at,is_open,followup_state,close_or_extend";

describe("useLeads (characterization, today's data.ts)", () => {
  // 9l: was "reads lead_overview with select=*" (S1a); FR-10 as amended selects exactly 18 columns.
  it("reads lead_overview with exactly FR-10's 18 columns, in FR-10's order", async () => {
    const { fake, hook } = setup({ rows: ROWS });
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(fake.requests.length).toBeGreaterThan(0);
    expect(LEADS_COLUMNS.split(",").length).toBe(18);
    expect(fake.requests.map((r) => `${r.url.origin}${r.url.pathname}?select=${r.url.searchParams.get("select")}`))
      .toEqual(fake.requests.map(() => `${SUPABASE_URL}/rest/v1/lead_overview?select=${LEADS_COLUMNS}`));
  });

  it("useLead (the lead page) still reads lead_overview with select=*", async () => {
    const id = ROWS[0].id;
    const fake = fakePostgrest({ rows: ROWS });
    vi.stubGlobal("fetch", fake.fetch);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
    const hook = renderHook(() => useLead(id), { wrapper });
    await waitFor(() => expect(hook.result.current.isPending).toBe(false));
    expect(fake.requests.map((r) => `${r.url.pathname}?select=${r.url.searchParams.get("select")}&id=${r.url.searchParams.get("id")}`))
      .toEqual([`/rest/v1/lead_overview?select=*&id=eq.${id}`]);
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
// 9l (AC-10): "one after another" becomes batches of three in parallel (see the file header).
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

  // 9l: was "999 rows: exactly 1 request"; AC-10's table: 999 → 3.
  it("999 rows: exactly 3 requests, at offsets 0, 1000, 2000, sent together; returns 999", async () => {
    const rows = manyLeads(999);
    const { fake, hook } = setup({ rows });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(fake.requests.length).toBe(3);
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000"]);
    expect(fake.answeredBefore).toEqual([[], [], []]);
    expect(fake.maxInFlight()).toBe(3);
    expect(hook.result.current.data!.length).toBe(999);
    expect(hook.result.current.data!.map((r) => r.id)).toEqual(fr10Ids(rows));
  });

  // 9l: was "0 rows: exactly 1 request and []"; AC-10's table: 0 → 3.
  it("0 rows: exactly 3 requests and []", async () => {
    const { fake, hook } = setup({ rows: [] });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(fake.requests.length).toBe(3);
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000"]);
    expect(hook.result.current.data).toEqual([]);
  });

  it("3,000 rows: exactly 6 requests (offsets 0…5000), all 3,000 rows", async () => {
    const rows = manyLeads(3000, 300, 14);
    const { fake, hook } = setup({ rows });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(fake.requests.length).toBe(6);
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000", "3000", "4000", "5000"]);
    expect(fake.responseRows).toEqual([1000, 1000, 1000, 0, 0, 0]);
    expect(hook.result.current.data!.map((r) => r.id)).toEqual(fr10Ids(rows));
  });

  it("3,001 rows: exactly 6 requests, all 3,001 rows", async () => {
    const rows = manyLeads(3001, 300, 14);
    const { fake, hook } = setup({ rows });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(fake.requests.length).toBe(6);
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000", "3000", "4000", "5000"]);
    expect(fake.responseRows).toEqual([1000, 1000, 1000, 1, 0, 0]);
    expect(hook.result.current.data!.map((r) => r.id)).toEqual(fr10Ids(rows));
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

  // 9l: was "pages are sequential: at most 1 request in flight"; FR-10 as amended: batches of 3.
  it("pages go in batches of 3: at most 3 in flight; the batch at offsets 3000–5000 starts only after all of 0–2000 have answered", async () => {
    const { fake, hook } = setup({ rows: manyLeads(3500, 300, 14) });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(fake.maxInFlight()).toBe(3);
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000", "3000", "4000", "5000"]);
    expect(fake.answeredBefore).toEqual([[], [], [], [0, 1000, 2000], [0, 1000, 2000], [0, 1000, 2000]]);
  });

  it("arrival order doesn't matter: a batch answered in reverse (short page 2000 first) gives the same rows in the same order", async () => {
    const rows = manyLeads(2014, 300, 14);
    // offset 2000 (14 rows) answers first, then 1000, then 0
    const { fake, hook } = setup({ rows, ticksAt: (o) => (o === 0 ? 4 : o === 1000 ? 2 : 0) });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(fake.answered).toEqual([2000, 1000, 0]);
    const ids = hook.result.current.data!.map((r) => r.id);
    expect(ids.length).toBe(2014);
    expect(ids).toEqual(fr10Ids(rows));
  });

  it("stop rule: offset 1000 short (10 rows) ends the read; offset 2000's rows are ignored; no fourth request", async () => {
    const rows = manyLeads(1010);
    // rows a later page would hold if leads were inserted mid-load (made-up, never in `rows`)
    const late = [9001, 9002, 9003, 9004, 9005].map((i) => lead(i, "2027-12-31"));
    // 9m: offset 2000 (5 rows) answers before the short page 1000, so stopping at the first short
    // page to arrive (instead of in offset order) would append offset 2000's rows
    const { fake, hook } = setup({ rows, pageAt: { 2000: late }, ticksAt: (o) => (o === 1000 ? 2 : 0) });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000"]);
    expect(fake.answered).toEqual([0, 2000, 1000]);
    expect(fake.responseRows).toEqual([1000, 10, 5]);
    const ids = hook.result.current.data!.map((r) => r.id);
    expect(ids.length).toBe(1010);
    expect(ids).toEqual(fr10Ids(rows));
  });

  it("an error on the middle page of a batch rejects with that page's message, even when the other two succeed; no later batch", async () => {
    const { fake, hook } = setup({
      rows: manyLeads(3500, 300, 14),
      failAt: { 1000: { status: 500, body: { code: "57014", message: "canceling statement due to statement timeout (offset 1000)", details: null, hint: null } } },
    });
    await settled(hook);
    expect(hook.result.current.status).toBe("error");
    expect(hook.result.current.error?.message).toBe("canceling statement due to statement timeout (offset 1000)");
    expect(hook.result.current.data).toBeUndefined();
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000"]);
    expect(fake.responseRows).toEqual([1000, null, 1000]);
  });

  it("errors at offsets 1000 and 2000 in one batch: rejects with offset 1000's message (lowest offset)", async () => {
    const { fake, hook } = setup({
      rows: manyLeads(3500, 300, 14),
      // offset 2000's error answers first, so arrival order would pick the wrong message
      ticksAt: (o) => (o === 1000 ? 2 : 0),
      failAt: {
        1000: { status: 500, body: { code: "57014", message: "canceling statement due to statement timeout (offset 1000)", details: null, hint: null } },
        2000: { status: 500, body: { code: "53300", message: "too many connections for role (offset 2000)", details: null, hint: null } },
      },
    });
    await settled(hook);
    expect(hook.result.current.status).toBe("error");
    expect(hook.result.current.error?.message).toBe("canceling statement due to statement timeout (offset 1000)");
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000"]);
    expect(fake.answered).toEqual([0, 2000, 1000]);
  });

  it("an error at offset 2000 past a short page at 1000 is not reported: resolves with pages 0–1000", async () => {
    const rows = manyLeads(1010);
    const { fake, hook } = setup({
      rows,
      failAt: { 2000: { status: 500, body: { code: "57014", message: "canceling statement due to statement timeout (offset 2000)", details: null, hint: null } } },
    });
    await settled(hook);
    expect(hook.result.current.status).toBe("success");
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000"]);
    expect(fake.responseRows).toEqual([1000, 10, null]);
    expect(hook.result.current.data!.map((r) => r.id)).toEqual(fr10Ids(rows));
  });

  it("no partial result: an error at offset 0 while 1000 and 2000 succeed rejects with no data", async () => {
    const { fake, hook } = setup({
      rows: manyLeads(2014, 300, 14),
      failAt: { 0: { status: 500, body: { code: "57014", message: "canceling statement due to statement timeout (offset 0)", details: null, hint: null } } },
    });
    await settled(hook);
    expect(hook.result.current.status).toBe("error");
    expect(hook.result.current.error?.message).toBe("canceling statement due to statement timeout (offset 0)");
    expect(hook.result.current.data).toBeUndefined();
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000"]);
    expect(fake.responseRows).toEqual([null, 1000, 14]);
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
    // 9l: the batch sends offset 2000 with the first batch, so 3 requests (was 2); the fake now also
    // proves the lead really was served twice.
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
    expect(fake.requests.length).toBe(3);
    expect(fake.requests.map(offsetOf)).toEqual(["0", "1000", "2000"]);
    expect(fake.responseRows).toEqual([1000, 500, 0]);
    expect(fake.responseIds.map((ids) => (ids ?? []).filter((id) => id === firstId).length)).toEqual([1, 1, 0]);
    const data = hook.result.current.data!;
    expect(data.filter((r) => r.id === firstId).map((r) => r.next_followup)).toEqual(["2026-01-01"]);
    expect(new Set(data.map((r) => r.id)).size).toBe(data.length);
  });
});
