// rpc() in web/src/shared/supabase.ts: spec 04 Test strategy, "Characterization before touching
// untested code" item 1; plan step 3a. Tester-owned.
// Characterization (green today, and kept after FR-2): rpc() returns the function's data, and on a
// PostgREST error throws an Error whose message is friendly(error.message).
// The fake PostgREST stubs globalThis.fetch and answers POST /rest/v1/rpc/<fn> only. Supabase URL
// and key are dummy values from vi.stubEnv, set before supabase.ts is imported. No session is
// stored, so no auth request is made.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://rpc-fake.example.test";
const ANON_KEY = "dummy-anon-key-for-test";

type Answer = { status: number; body: unknown } | { throws: Error };
type Call = { fn: string; method: string; body: unknown };

function fakeRpc(answer: Answer) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const fn = url.pathname.replace(/^\/rest\/v1\/rpc\//, "");
    calls.push({ fn, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.origin !== SUPABASE_URL || !url.pathname.startsWith("/rest/v1/rpc/")) {
      return new Response(JSON.stringify({ message: `fake PostgREST: no route ${url.pathname}` }), { status: 404, headers: { "content-type": "application/json" } });
    }
    if ("throws" in answer) throw answer.throws;
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, calls };
}

/** A PostgREST error body, as it answers a refused or failed function call. */
const pgError = (message: string, code: string, hint: string | null = null) => ({ code, details: null, hint, message });

/** The error rpc() rejects with (fails the test if it resolves). */
async function rejection(p: Promise<unknown>): Promise<Error & { hint?: unknown }> {
  try {
    await p;
  } catch (e) {
    return e as Error & { hint?: unknown };
  }
  throw new Error("rpc() resolved; expected it to reject");
}

let mod: typeof import("./supabase");

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", ANON_KEY);
  mod = await import("./supabase");
});

afterEach(() => { vi.unstubAllGlobals(); });

describe("rpc() (characterization)", () => {
  it("returns the function's data and posts the arguments to /rest/v1/rpc/<fn>", async () => {
    const fake = fakeRpc({ status: 200, body: { ok: true, ref: "AP-00001" } });
    await expect(mod.rpc("e2e_fn", { p_lead: "00000000-0000-4000-8000-000000000001" })).resolves.toEqual({ ok: true, ref: "AP-00001" });
    expect(fake.calls).toEqual([{ fn: "e2e_fn", method: "POST", body: { p_lead: "00000000-0000-4000-8000-000000000001" } }]);
  });

  it("\"JWT expired\" becomes \"Your session expired. Please sign in again.\"", async () => {
    fakeRpc({ status: 401, body: pgError("JWT expired", "PGRST301") });
    const e = await rejection(mod.rpc("e2e_fn"));
    expect({ isError: e instanceof Error, message: e.message }).toEqual({ isError: true, message: "Your session expired. Please sign in again." });
  });

  it("\"permission denied for table x\" becomes \"You don't have access to do that.\"", async () => {
    fakeRpc({ status: 403, body: pgError("permission denied for table x", "42501") });
    const e = await rejection(mod.rpc("e2e_fn"));
    expect({ isError: e instanceof Error, message: e.message }).toEqual({ isError: true, message: "You don't have access to do that." });
  });

  it("a failed fetch becomes \"No connection. Check your internet and try again.\"", async () => {
    fakeRpc({ throws: new TypeError("Failed to fetch") });
    const e = await rejection(mod.rpc("e2e_fn"));
    expect({ isError: e instanceof Error, message: e.message }).toEqual({ isError: true, message: "No connection. Check your internet and try again." });
  });

  it("any other message passes through unchanged", async () => {
    fakeRpc({ status: 400, body: pgError("Pick a date between tomorrow and 9 Jan 2027.", "P0001") });
    const e = await rejection(mod.rpc("e2e_fn"));
    expect({ isError: e instanceof Error, message: e.message }).toEqual({ isError: true, message: "Pick a date between tomorrow and 9 Jan 2027." });
  });
});
