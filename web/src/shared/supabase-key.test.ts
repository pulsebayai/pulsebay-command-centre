// 08 AC-1 and 15 D-1: which key the app sends. Only the new setting counts; without it, old setting or
// not, the console names the setting that is missing. Made-up values; fetch is a stand-in.
import { afterEach, describe, expect, it, vi } from "vitest";

const URL_ = "https://key-fake.example.test";
const NEW = "sb_publishable_made_up";
const OLD = "dummy-anon-key-for-test";

/** Loads supabase.ts with these settings, makes one call, and returns the key it sent and what it logged. */
async function keySent(publishable: string | undefined, anon: string | undefined) {
  vi.resetModules();
  vi.stubEnv("VITE_SUPABASE_URL", URL_);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", publishable);
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", anon);
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  let sent: string | null = null;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    sent = new Request(input, init).headers.get("apikey");
    return new Response("null", { status: 200, headers: { "content-type": "application/json" } });
  });
  const { rpc } = await import("./supabase");
  await rpc("e2e_fn");
  return { sent, logged: logged.mock.calls.map((c) => c.join(" ")) };
}

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the key the app sends (AC-1)", () => {
  it("the publishable key when both are set", async () => {
    expect(await keySent(NEW, OLD)).toEqual({ sent: NEW, logged: [] });
  });
  it("the publishable key when it is the only one", async () => {
    expect(await keySent(NEW, undefined)).toEqual({ sent: NEW, logged: [] });
  });
  it("never the old key, even when it is the only one: the console names the new setting", async () => {
    const { sent, logged } = await keySent(undefined, OLD);
    expect(sent).not.toBe(OLD);
    expect(logged).toEqual(["Missing VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY — see web/.env.example"]);
  });
  it("neither: the console names the new setting", async () => {
    const { logged } = await keySent(undefined, undefined);
    expect(logged).toEqual(["Missing VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY — see web/.env.example"]);
  });
});
