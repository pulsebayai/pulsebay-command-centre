// What an authenticator event reloads (AuthContext). Tester-owned.
// A code that finishes sign-in changes what the database lets the browser read, so everything on the
// page reloads. A fresh code entered later, for a sensitive action, doesn't: only the action's own
// save checks it. Reloading then put every read on the page ahead of the save (dev runs 51720953127
// and 51748666964: rejecting an approval took over 10 seconds).
// Supabase is mocked; tokens are made up and unsigned.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Emit = (event: string, session: unknown) => void;
const auth = vi.hoisted(() => ({
  session: null as unknown, emit: (() => {}) as (event: string, session: unknown) => void,
  calls: [] as string[], verify: (() => {}) as () => void,
}));

vi.mock("../../shared/supabase", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../shared/supabase")>();
  return {
    ...real,
    rpc: async (fn: string) => { auth.calls.push(fn); return fn === "whoami" ? { known: false } : null; },
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: auth.session } }),
        onAuthStateChange: (cb: Emit) => { auth.emit = cb; return { data: { subscription: { unsubscribe: () => {} } } }; },
        mfa: {
          listFactors: async () => ({ data: { totp: [{ id: "e2e-factor", status: "verified" }] } }),
          challengeAndVerify: async () => { auth.verify(); return { error: null }; },
        },
      },
    },
  };
});

const { AuthProvider, useAuth } = await import("./AuthContext");
const { ReverifyProvider } = await import("./Reverify");
const { useAction } = await import("../settings/data");
const { ToastProvider } = await import("../../shared/ui");

const USER = "00000000-0000-4000-8000-000000009101";
const OTHER = "00000000-0000-4000-8000-000000009102";

/** A made-up session: its sign-in level, and how long ago its authenticator code was entered */
function session(aal: "aal1" | "aal2", codeAge = 0, id = USER) {
  const amr = aal === "aal2" ? [{ method: "totp", timestamp: Math.floor(Date.now() / 1000) - codeAge }] : [];
  const b64 = btoa(JSON.stringify({ sub: id, aal, amr })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { access_token: `e30.${b64}.e2e-unsigned`, user: { id } };
}

const STALE = 20 * 60;

/** A page with one read, and a sensitive save that refreshes it */
function Page() {
  const { session: s } = useAuth();
  const read = useQuery({ queryKey: ["page"], queryFn: async () => { auth.calls.push("read"); return 1; } });
  const save = useAction(async () => { auth.calls.push("save"); }, { fresh: true, refresh: ["page"], done: "Saved" });
  return <>
    <p>{s && read.data ? "Ready" : "Loading"}</p>
    <button type="button" onClick={() => save.mutate(undefined)}>Reject</button>
  </>;
}

async function openPage(start: unknown) {
  auth.session = start;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 20_000 } } });
  render(
    <QueryClientProvider client={client}><ToastProvider><AuthProvider><ReverifyProvider><Page /></ReverifyProvider></AuthProvider></ToastProvider></QueryClientProvider>,
  );
  await screen.findByText("Ready");
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect([...auth.calls].sort(), "precondition: each read ran once").toEqual(["read", "whoami"]);
  auth.calls.length = 0;
}

/** Sends the event, and gives any reload it causes time to start */
const send = (event: string, s: unknown) => act(async () => { auth.emit(event, s); await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => { auth.calls.length = 0; auth.verify = () => {}; });
afterEach(cleanup);

describe("an authenticator code reloads the page's data only when it changes what can be read", () => {
  it("the code that finishes sign-in reloads everything", async () => {
    await openPage(session("aal1"));
    await send("MFA_CHALLENGE_VERIFIED", session("aal2"));
    expect([...auth.calls].sort()).toEqual(["read", "whoami"]);
  });

  it("a fresh code in a session that already passed the second step reloads nothing", async () => {
    await openPage(session("aal2", STALE));
    await send("MFA_CHALLENGE_VERIFIED", session("aal2"));
    expect(auth.calls).toEqual([]);
  });

  it("a second fresh code reloads nothing either", async () => {
    await openPage(session("aal2", STALE));
    await send("MFA_CHALLENGE_VERIFIED", session("aal2", 700));
    await send("MFA_CHALLENGE_VERIFIED", session("aal2"));
    expect(auth.calls).toEqual([]);
  });

  it("a code for another person's session reloads everything", async () => {
    await openPage(session("aal2", STALE));
    await send("MFA_CHALLENGE_VERIFIED", session("aal2", 0, OTHER));
    expect(auth.calls).toContain("read");
    expect(auth.calls).toContain("whoami");
  });

  it("signing in reloads everything", async () => {
    await openPage(session("aal2"));
    await send("SIGNED_IN", session("aal2"));
    expect([...auth.calls].sort()).toEqual(["read", "whoami"]);
  });

  it("a sensitive save goes out first after the code, and the page reloads once it has saved", async () => {
    await openPage(session("aal2", STALE));
    auth.verify = () => { auth.session = session("aal2"); auth.emit("MFA_CHALLENGE_VERIFIED", auth.session); };
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    const sheet = await screen.findByRole("dialog", { name: "Confirm it's you" });
    fireEvent.change(within(sheet).getByLabelText("6-digit code"), { target: { value: "123456" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Confirm" }));
    await screen.findByText("Saved");
    await waitFor(() => expect(auth.calls).toContain("read"));
    expect(auth.calls).toEqual(["save", "read"]);
  });
});
