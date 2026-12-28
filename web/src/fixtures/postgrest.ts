// A small fake PostgREST for unit tests (spec 04 Test strategy, "fake PostgREST"; plan step 3,
// `web/src/fixtures/**`). Tester-owned; made-up data only. Stub it with
// `vi.stubGlobal("fetch", fake.fetch)` after `vi.stubEnv("VITE_SUPABASE_URL", url)`.
//
// It answers GET and HEAD on /rest/v1/<table> for the tables it is given, and POST on
// /rest/v1/rpc/<fn> through `rpc`. For reads it honours:
//   - filters col=op.value with eq, neq, gt, gte, lt, lte, is (null | true | false) and in.(a,b);
//     several filters on one column all apply;
//   - col=cs.{a,b} (an array column holds every value) and col=eq.{} (an empty array);
//   - or=(col.op.value,…) with the same operators (values may be double-quoted);
//   - order=col.asc|desc[.nullsfirst|nullslast],… (Postgres defaults: asc → nulls last,
//     desc → nulls first), applied left to right; rows tied on every key keep the table's order;
//   - limit and offset;
//   - select=* or a column list, where a column can be a renamed text value inside a JSON one (alias:column->>key),
//     or an embedded table (name(columns)), answered with the row's own `name` value as it is;
//   - Prefer: count=exact → Content-Range "<from>-<to>/<total>" (or "*/<total>"), where total is
//     the filtered count before limit and offset;
//   - HEAD → no body, the same headers.
// Values that look like ISO dates or timestamps are compared as instants, so "2026-12-09T09:00:00+00:00"
// and "2026-12-09T09:00:00.000Z" are equal. An unknown table answers 404 with PostgREST's
// relation-not-found body; an unsupported filter answers 400, so a test can't pass by accident.
// Every request is recorded (method, path, params as sorted [key, value] pairs, headers, body).

export type FakeRow = Record<string, unknown>;
export type FakeRequest = {
  method: string;
  path: string;
  url: URL;
  /** search params as [key, value] pairs, sorted, duplicates kept */
  params: [string, string][];
  headers: Headers;
  body: unknown;
};
export type FakeAnswer = { status: number; body: unknown };
export type FakeOptions = {
  /** the Supabase URL stubbed into VITE_SUPABASE_URL */
  url: string;
  /** rows per table or view name */
  tables?: Record<string, FakeRow[]>;
  /** answers POST /rest/v1/rpc/<fn> */
  rpc?: (fn: string, args: unknown, req: FakeRequest) => FakeAnswer | Promise<FakeAnswer>;
  /** answers a read instead of the table (for example a PostgREST error); undefined → normal answer */
  fail?: (req: FakeRequest) => FakeAnswer | undefined;
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}, head = false) =>
  new Response(head ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

class Unsupported extends Error {}

const ISO = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}(:?\d{2})?)?)?$/;

/** Compares a row value with a filter value given as text, as Postgres would for that type. */
function compare(rowValue: unknown, text: string): number {
  if (typeof rowValue === "number") return rowValue - Number(text);
  if (typeof rowValue === "boolean") return Number(rowValue) - Number(text === "true");
  const s = String(rowValue);
  if (ISO.test(s) && ISO.test(text)) {
    const a = Date.parse(s.length === 10 ? s + "T00:00:00Z" : s);
    const b = Date.parse(text.length === 10 ? text + "T00:00:00Z" : text);
    return a - b;
  }
  return s < text ? -1 : s > text ? 1 : 0;
}

const unquote = (v: string) => (v.length >= 2 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v);

/** One condition: `op.value` applied to a row's column. */
function test(row: FakeRow, col: string, opValue: string): boolean {
  const dot = opValue.indexOf(".");
  if (dot < 0) throw new Unsupported(`fake PostgREST: bad filter ${col}=${opValue}`);
  const op = opValue.slice(0, dot);
  const value = unquote(opValue.slice(dot + 1));
  const v = row[col];
  const isNull = v === null || v === undefined;
  if (Array.isArray(v) || op === "cs") {
    if (!Array.isArray(v) || !/^\{.*\}$/.test(value) || !(op === "cs" || value === "{}" && op === "eq")) throw new Unsupported(`fake PostgREST: unsupported array filter ${col}=${opValue}`);
    return op === "eq" ? v.length === 0 : value.slice(1, -1).split(",").map(unquote).filter(Boolean).every((x) => v.map(String).includes(x));
  }
  switch (op) {
    case "is":
      if (value === "null") return isNull;
      if (value === "true") return v === true;
      if (value === "false") return v === false;
      throw new Unsupported(`fake PostgREST: unsupported is.${value}`);
    case "in": {
      const list = value.replace(/^\(|\)$/g, "").split(",").map(unquote);
      return !isNull && list.some((x) => compare(v, x) === 0);
    }
    case "eq": return !isNull && compare(v, value) === 0;
    case "neq": return !isNull && compare(v, value) !== 0;
    case "gt": return !isNull && compare(v, value) > 0;
    case "gte": return !isNull && compare(v, value) >= 0;
    case "lt": return !isNull && compare(v, value) < 0;
    case "lte": return !isNull && compare(v, value) <= 0;
    default: throw new Unsupported(`fake PostgREST: unsupported operator ${op} on ${col}`);
  }
}

/** Splits "a.eq.1,b.gte.\"x,y\"" on commas outside double quotes. */
function splitOr(inner: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (const ch of inner) {
    if (ch === '"') quoted = !quoted;
    if (ch === "," && !quoted) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function orMatches(row: FakeRow, value: string): boolean {
  if (!value.startsWith("(") || !value.endsWith(")")) throw new Unsupported(`fake PostgREST: bad or=${value}`);
  return splitOr(value.slice(1, -1)).some((part) => {
    const dot = part.indexOf(".");
    if (dot < 0) throw new Unsupported(`fake PostgREST: bad or part ${part}`);
    return test(row, part.slice(0, dot), part.slice(dot + 1));
  });
}

type OrderKey = { col: string; desc: boolean; nullsFirst: boolean };
function parseOrder(param: string | null): OrderKey[] {
  if (!param) return [];
  return param.split(",").map((part) => {
    const [col, dir = "asc", nulls] = part.split(".");
    if (!["asc", "desc"].includes(dir) || (nulls && !["nullsfirst", "nullslast"].includes(nulls))) {
      throw new Unsupported(`fake PostgREST: bad order ${part}`);
    }
    const desc = dir === "desc";
    return { col, desc, nullsFirst: nulls ? nulls === "nullsfirst" : desc };
  });
}

function sortRows(rows: FakeRow[], keys: OrderKey[]): FakeRow[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      for (const k of keys) {
        const x = a.r[k.col];
        const y = b.r[k.col];
        const xn = x === null || x === undefined;
        const yn = y === null || y === undefined;
        if (xn && yn) continue;
        if (xn) return k.nullsFirst ? -1 : 1;
        if (yn) return k.nullsFirst ? 1 : -1;
        const c = compare(x, String(y));
        if (c !== 0) return k.desc ? -Math.sign(c) : Math.sign(c);
      }
      return a.i - b.i;
    })
    .map((x) => x.r);
}

/** The entries of a select list: split at commas outside brackets */
function columns(select: string): string[] {
  const out = [""];
  let depth = 0;
  for (const c of select) {
    if (c === "," && depth === 0) { out.push(""); continue; }
    if (c === "(") depth++; else if (c === ")") depth--;
    out[out.length - 1] += c;
  }
  return out;
}

/** One entry of a select list: [the name in the answer, its value] */
function picked(row: FakeRow, column: string): [string, unknown] {
  const json = /^(\w+):(\w+)->>(\w+)$/.exec(column);
  if (!json) { const name = column.replace(/\(.*$/, ""); return [name, row[name]]; }
  const value = (row[json[2]] as Record<string, unknown> | null | undefined)?.[json[3]];
  return [json[1], value === undefined || value === null ? null : String(value)];
}

const RESERVED = new Set(["select", "order", "limit", "offset", "or"]);

export function fakePostgrest(opts: FakeOptions) {
  const origin = new URL(opts.url).origin;
  const requests: FakeRequest[] = [];

  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    let body: unknown = null;
    if (init?.body) {
      try { body = JSON.parse(String(init.body)); } catch { body = String(init.body); }
    }
    const params = [...url.searchParams.entries()].sort((a, b) => (a[0] + "=" + a[1] < b[0] + "=" + b[1] ? -1 : 1));
    const req: FakeRequest = { method, path: url.pathname, url, params, headers, body };
    requests.push(req);
    // Let other requests start, as a real server would answer later.
    await new Promise((r) => setTimeout(r, 0));

    if (url.origin !== origin || !url.pathname.startsWith("/rest/v1/")) {
      return json(404, { message: `fake PostgREST: no route ${url.pathname}` });
    }
    const name = url.pathname.slice("/rest/v1/".length);
    if (name.startsWith("rpc/")) {
      if (method !== "POST" || !opts.rpc) return json(404, { code: "PGRST202", details: null, hint: null, message: `fake PostgREST: no function ${name}` });
      const a = await opts.rpc(name.slice(4), body, req);
      return json(a.status, a.body);
    }
    if (method !== "GET" && method !== "HEAD") return json(405, { message: `fake PostgREST: ${method} not supported` });
    const head = method === "HEAD";
    const failed = opts.fail?.(req);
    if (failed) return json(failed.status, failed.body, {}, head);
    const table = opts.tables?.[name];
    if (!table) {
      return json(404, { code: "42P01", details: null, hint: null, message: `relation "public.${name}" does not exist` }, {}, head);
    }
    try {
      let rows = table.filter((row) => {
        for (const [key, value] of url.searchParams.entries()) {
          if (RESERVED.has(key)) continue;
          if (!test(row, key, value)) return false;
        }
        const or = url.searchParams.getAll("or");
        return or.every((v) => orMatches(row, v));
      });
      rows = sortRows(rows, parseOrder(url.searchParams.get("order")));
      const total = rows.length;
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : Infinity;
      const page = rows.slice(offset, offset + limit);
      const select = url.searchParams.get("select") ?? "*";
      const out = select === "*" ? page : page.map((r) => Object.fromEntries(columns(select).map((c) => picked(r, c))));
      const counted = /count=exact/.test(headers.get("prefer") ?? "");
      const range = page.length ? `${offset}-${offset + page.length - 1}` : "*";
      return json(200, out, { "content-range": `${range}/${counted ? total : "*"}` }, head);
    } catch (e) {
      if (e instanceof Unsupported) return json(400, { code: "PGRST100", details: null, hint: null, message: e.message }, {}, head);
      throw e;
    }
  };

  /** Requests to one table or view (path /rest/v1/<name>). */
  const to = (name: string) => requests.filter((r) => r.path === `/rest/v1/${name}`);
  return { fetch, requests, to };
}
