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

// AC-19 (spec 04 FR-2; plan step 3a): red until 3b. rpc() throws an RpcError (an Error) whose message
// is the database text unchanged and whose hint is the refusal code from the PostgREST error. The
// refusals are raised with errcode 42501 (HTTP 403) and the code in the hint. Names, dates and
// reasons in the texts are made up.
const CODED: [hint: string, message: string][] = [
  ["lead_closed", "This lead was closed, so it can't be extended."],
  ["approval_waiting_exists", "E2E Approvals Staff already asked for more time on this lead. Withdraw that request first if it needs changing."],
  ["lead_not_flagged", "This lead isn't flagged any more, so it doesn't need more time."],
  ["date_out_of_range", "Pick a date between tomorrow and 9 Jan 2027."],
  ["approval_self", "You can't decide your own request. E2E Approvals Super B decides it."],
  ["code_not_fresh", "Enter your authenticator code again to continue."],
  ["date_passed", "The date asked for (9 Dec 2026) has passed, so approving it would change nothing. Reject it with a reason; E2E Approvals Staff can ask again."],
  ["approval_already_decided", "E2E Approvals Super B already approved this request at 10 Dec 2026, 2:30 pm: \"Worth one more month.\". Nothing was changed."],
  ["approval_already_closed", "This request was withdrawn by E2E Approvals Staff at 10 Dec 2026, 2:30 pm. Nothing was changed."],
];

describe("rpc() refusal codes reach the screen (AC-19)", () => {
  it.each(CODED)("hint %s: an RpcError with the code as hint and the database text as message", async (hint, message) => {
    fakeRpc({ status: 403, body: pgError(message, "42501", hint) });
    const e = await rejection(mod.rpc("e2e_fn", { p_reason: "E2E reason" }));
    expect(e.hint).toBe(hint);
    const { RpcError } = mod as unknown as { RpcError?: new (...a: unknown[]) => Error };
    expect({
      isError: e instanceof Error,
      isRpcError: typeof RpcError === "function" && e instanceof RpcError,
      message: e.message,
      hint: e.hint,
    }).toEqual({ isError: true, isRpcError: true, message, hint });
  });

  it("no hint: still an RpcError, with hint undefined", async () => {
    fakeRpc({ status: 400, body: pgError("Add a reason of at least 10 characters to send.", "P0001", null) });
    const e = await rejection(mod.rpc("e2e_fn"));
    const { RpcError } = mod as unknown as { RpcError?: new (...a: unknown[]) => Error };
    expect({
      isRpcError: typeof RpcError === "function" && e instanceof RpcError,
      message: e.message,
      hasHint: "hint" in e && e.hint !== undefined,
    }).toEqual({ isRpcError: true, message: "Add a reason of at least 10 characters to send.", hasHint: false });
  });
});

// Stage 5 finding N3 (spec 04 FR-2, AC-19; orchestrator triage 2026-12-11): red until the builder's fix.
// A coded refusal (a hint is set) carries a decider's or requester's free-text reason. When that reason
// happens to contain words friendly() maps ("permission denied", "JWT expired", "Failed to fetch"), rpc()
// must keep the database text, because the hint says it is a deliberate refusal. Errors with no hint keep
// the friendly mapping (the characterization cases above). Names, dates and reasons are made up.
const CODED_WITH_TRIGGER_WORDS: [words: string, hint: string, message: string][] = [
  ["permission denied", "approval_already_decided", "E2E Approvals Super B already approved this request at 10 Dec 2026, 2:30 pm: \"Client said permission denied by their board, then agreed.\". Nothing was changed."],
  ["JWT expired", "approval_already_decided", "E2E Approvals Super A already rejected this request at 10 Dec 2026, 2:30 pm: \"Their JWT expired note is not a reason.\". Nothing was changed."],
  ["Failed to fetch", "approval_already_decided", "E2E Approvals Super B already approved this request at 10 Dec 2026, 2:30 pm: \"Failed to fetch the client for the visit, so one more week.\". Nothing was changed."],
];

describe("rpc() keeps the database text when a refusal code is set (N3)", () => {
  it.each(CODED_WITH_TRIGGER_WORDS)("a reason containing \"%s\" (hint %s): the message is the database text, not a friendly() replacement", async (_words, hint, message) => {
    fakeRpc({ status: 403, body: pgError(message, "42501", hint) });
    const e = await rejection(mod.rpc("decide_approval", { p_reason: "E2E reason" }));
    expect({ isError: e instanceof Error, message: e.message, hint: e.hint }).toEqual({ isError: true, message, hint });
  });

  it("no hint: \"permission denied for function decide_approval\" still becomes \"You don't have access to do that.\"", async () => {
    fakeRpc({ status: 403, body: pgError("permission denied for function decide_approval", "42501", null) });
    const e = await rejection(mod.rpc("decide_approval"));
    expect({ message: e.message, hint: e.hint }).toEqual({ message: "You don't have access to do that.", hint: undefined });
  });
});
