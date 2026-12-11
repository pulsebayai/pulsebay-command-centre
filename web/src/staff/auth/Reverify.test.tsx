// "Confirm it's you" with the shared Sheet's `busy` (04 FR-5, AC-U3; plan step 1, decision D2).
// Tester-owned. Red until step 1b: today Escape and a backdrop click close the sheet while the
// code is being checked, and after a good code focus is left on <body>.
// The authenticator calls are mocked; the code check is held open so the "checking" state can be
// tested. The access token is a made-up unsigned JWT whose only claim is the authenticator time.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  listFactors: vi.fn(),
  challengeAndVerify: vi.fn(),
}));

vi.mock("../../shared/supabase", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../shared/supabase")>();
  return {
    ...real,
    supabase: {
      auth: {
        getSession: auth.getSession,
        mfa: { listFactors: auth.listFactors, challengeAndVerify: auth.challengeAndVerify },
      },
    },
  };
});

const { ReverifyProvider, useFresh } = await import("./Reverify");

/** A made-up access token whose authenticator code was entered `secondsAgo` seconds ago. */
function tokenWithCodeAge(secondsAgo: number): string {
  const payload = { amr: [{ method: "totp", timestamp: Math.floor(Date.now() / 1000) - secondsAgo }] };
  const b64 = btoa(JSON.stringify(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `e30.${b64}.e2e-unsigned`;
}

/** Resolves the held code check when called. */
let finishCheck: (value: { error: null }) => void = () => {};

beforeEach(() => {
  auth.getSession.mockResolvedValue({ data: { session: { access_token: tokenWithCodeAge(20 * 60) } } });
  auth.listFactors.mockResolvedValue({ data: { totp: [{ id: "e2e-factor", status: "verified" }] } });
  auth.challengeAndVerify.mockImplementation(() => new Promise((resolve) => { finishCheck = resolve; }));
});
afterEach(() => { cleanup(); document.body.style.overflow = ""; });

/** A page button that needs a fresh code, like "Approve" or "Invite". */
function Asker() {
  const ensureFresh = useFresh();
  const [result, setResult] = useState("not asked");
  return (
    <>
      <button type="button" onClick={() => ensureFresh().then(() => setResult("fresh"), (e: Error) => setResult(e.message))}>Approve</button>
      <p>Result: {result}</p>
    </>
  );
}

/** Opens "Confirm it's you" from the focused Approve button, enters a code and leaves the check pending. */
async function startChecking() {
  render(<ReverifyProvider><Asker /></ReverifyProvider>);
  const approve = screen.getByRole("button", { name: "Approve" });
  approve.focus();
  fireEvent.click(approve);
  const sheet = await screen.findByRole("dialog", { name: "Confirm it's you" });
  fireEvent.change(within(sheet).getByLabelText("6-digit code"), { target: { value: "123456" } });
  await act(async () => { fireEvent.click(within(sheet).getByRole("button", { name: "Confirm" })); });
  // Precondition: the code check has started and is still pending.
  if (auth.challengeAndVerify.mock.calls.length !== 1) throw new Error("the code check didn't start");
  return { approve, sheet };
}

const confirmOpen = () => screen.queryByRole("dialog", { name: "Confirm it's you" }) !== null;

describe("Confirm it's you while the code is being checked (busy)", () => {
  it("Escape doesn't close it", async () => {
    await startChecking();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(confirmOpen()).toBe(true);
  });

  it("a backdrop click doesn't close it", async () => {
    const { sheet } = await startChecking();
    const backdrop = Array.from(sheet.children).find((c) => !c.querySelector("h2"));
    if (!(backdrop instanceof HTMLElement)) throw new Error("no backdrop element in the dialog");
    fireEvent.click(backdrop);
    expect(confirmOpen()).toBe(true);
  });

  it("after a good code it closes and focus returns to the button that asked", async () => {
    const { approve } = await startChecking();
    await act(async () => { finishCheck({ error: null }); });
    await screen.findByText("Result: fresh");
    expect({ open: confirmOpen(), focusOnAsker: document.activeElement === approve }).toEqual({ open: false, focusOnAsker: true });
  });
});

// Plan step 3a (moved from 1a), decision D14: ensureFresh({ force: true }) always opens "Confirm it's
// you", even when the client thinks the code is recent (useDecide's retry after the database answers
// code_not_fresh). Red until 3b: ensureFresh takes no options, so it resolves without asking, and
// typecheck fails with "Expected 0 arguments".
function ForceAsker() {
  const ensureFresh = useFresh();
  const [result, setResult] = useState("not asked");
  const settle = (p: Promise<void>) => p.then(() => setResult("fresh"), (e: Error) => setResult(e.message));
  return (
    <>
      <button type="button" onClick={() => { setResult("asking"); settle(ensureFresh()); }}>Check</button>
      <button type="button" onClick={() => { setResult("asking"); settle(ensureFresh({ force: true })); }}>Approve again</button>
      <p>Result: {result}</p>
    </>
  );
}

describe("ensureFresh({ force: true }) (D14)", () => {
  it("force prompts even when the code is recent", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { access_token: tokenWithCodeAge(60) } } });
    render(<ReverifyProvider><ForceAsker /></ReverifyProvider>);

    // Precondition: without force, a code entered 1 minute ago is fresh enough, so nothing is asked.
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    await screen.findByText("Result: fresh");
    expect(confirmOpen()).toBe(false);

    // With force, "Confirm it's you" opens and the promise waits for the code.
    fireEvent.click(screen.getByRole("button", { name: "Approve again" }));
    await waitFor(() => expect(confirmOpen() || screen.queryByText("Result: fresh") !== null).toBe(true));
    expect({ open: confirmOpen(), result: screen.getByText(/^Result: /).textContent }).toEqual({ open: true, result: "Result: asking" });

    // A good code resolves it.
    const sheet = screen.getByRole("dialog", { name: "Confirm it's you" });
    fireEvent.change(within(sheet).getByLabelText("6-digit code"), { target: { value: "123456" } });
    await act(async () => { fireEvent.click(within(sheet).getByRole("button", { name: "Confirm" })); });
    await act(async () => { finishCheck({ error: null }); });
    await screen.findByText("Result: fresh");
    expect(confirmOpen()).toBe(false);
  });
});
