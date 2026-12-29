// The lead page's "Extensions" card (web/src/staff/leads/Extensions.tsx): spec 04 §3 (copy and the
// S-EXT-* states), AC-22 (unit: "Extended 2 times"), AC-23 (every request, newest first) and D8 (its
// heading is a focus target); plan step 4a, against the interface in step 4b. Tester-owned.
// Red until 4b: "./Extensions" doesn't exist (Failed to resolve import "./Extensions").
//
// The signed-in user comes through AuthCtx (D4, web/src/fixtures/signed-in.tsx). Rows are made up.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://extensions-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import { Extensions } from "./Extensions";
import type { ApprovalRow } from "../approvals/data";
import { fakePostgrest } from "../../fixtures/postgrest";
import { STAFF, STAFF_TWO, SUPER_A, approvalRow, decidedRow, leadRow, renderSignedIn, textOf } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

const rows = (...r: ReturnType<typeof approvalRow>[]) => r as unknown as ApprovalRow[];

function show(over: { extensionCount?: number; requests?: ApprovalRow[]; loading?: boolean; error?: unknown; onRetry?: () => void;
  lead?: ReturnType<typeof leadRow>; me?: typeof STAFF } = {}) {
  const onRetry = over.onRetry ?? vi.fn();
  // Any read the card makes (for example the settings) is answered by the fake, never the network
  const fake = fakePostgrest({ url: "https://extensions-fake.example.test", tables: { settings: [] } });
  vi.stubGlobal("fetch", fake.fetch);
  const view = renderSignedIn(
    <Extensions lead={over.lead ?? leadRow()} extensionCount={over.extensionCount ?? 0} requests={"requests" in over ? over.requests : []}
      loading={over.loading ?? false} error={over.error ?? null} onRetry={onRetry} />,
    { me: over.me ?? STAFF },
  );
  return { ...view, onRetry };
}

describe("heading and sub-line (spec §3, AC-22)", () => {
  it('the heading is an h2 "Extensions", focusable by script only (tabIndex -1, D8)', () => {
    show();
    const h = screen.getByRole("heading", { name: "Extensions", level: 2 });
    expect(h.getAttribute("tabindex")).toBe("-1");
  });
  it('0 approved → "No extensions yet"', () => {
    show({ extensionCount: 0 });
    expect(screen.getByText("No extensions yet")).toBeTruthy();
  });
  it('1 approved → "Extended once"', () => {
    show({ extensionCount: 1, requests: rows(decidedRow(1, "approved", "2026-11-05T06:00:00+00:00")) });
    expect(screen.getByText("Extended once")).toBeTruthy();
    expect(screen.queryByText("No extensions yet")).toBeNull();
  });
  it('2 approved → "Extended 2 times" (AC-22)', () => {
    show({ extensionCount: 2, requests: rows(
      decidedRow(2, "approved", "2026-12-02T06:00:00+00:00", { requested_at: "2026-12-01T05:00:00+00:00", extend_until: "2026-12-28" }),
      decidedRow(1, "approved", "2026-11-05T06:00:00+00:00", { requested_at: "2026-11-04T05:00:00+00:00", extend_until: "2026-11-30" }),
    ) });
    expect(screen.getByText("Extended 2 times")).toBeTruthy();
  });
});

describe("S-EXT-LIST: every request, newest first (AC-23)", () => {
  it("rows given oldest first are listed newest first, each with its status word", () => {
    const { container } = show({ extensionCount: 1, requests: rows(
      decidedRow(1, "rejected", "2026-11-03T06:00:00+00:00", { requested_at: "2026-11-02T05:00:00+00:00", reason: "E2E oldest ask on this lead" }),
      decidedRow(2, "approved", "2026-11-06T06:00:00+00:00", { requested_at: "2026-11-05T05:00:00+00:00", reason: "E2E middle ask on this lead" }),
      approvalRow(3, { requested_at: "2026-12-01T05:00:00+00:00", reason: "E2E newest ask on this lead" }),
    ) });
    const t = textOf(container);
    const newest = t.indexOf("E2E newest ask on this lead");
    const middle = t.indexOf("E2E middle ask on this lead");
    const oldest = t.indexOf("E2E oldest ask on this lead");
    expect(newest).toBeGreaterThan(-1);
    expect(middle).toBeGreaterThan(newest);
    expect(oldest).toBeGreaterThan(middle);
    expect(t).toContain("Waiting");
    expect(t).toContain("Approved");
    expect(t).toContain("Rejected");
    expect(t).toContain("Lead extension");
    expect(t).toContain("More time until 31 Dec 2026");
  });

  it("a waiting row shows \"Waiting {n working days}\", and the Overdue badge only when overdue", () => {
    const first = show({ requests: rows(approvalRow(1, { waiting_working_days: 2, overdue: false })) });
    expect(textOf(first.container)).toContain("Waiting 2 working days");
    expect(textOf(first.container)).not.toContain("Overdue");
    cleanup();
    const second = show({ requests: rows(approvalRow(1, { waiting_working_days: 5, overdue: true })) });
    expect(textOf(second.container)).toContain("Waiting 5 working days");
    expect(textOf(second.container)).toContain("Overdue");
  });

  it('"Withdraw" on a waiting row for the requester and for a super admin, not for another staff user', () => {
    const req = rows(approvalRow(1, { requested_by: STAFF.user_id }));
    show({ requests: req, me: STAFF });
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeTruthy();
    cleanup();
    show({ requests: req, me: SUPER_A });
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeTruthy();
    cleanup();
    show({ requests: req, me: STAFF_TWO });
    expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
  });

  it('a decided row has no "Withdraw"', () => {
    show({ requests: rows(decidedRow(1, "rejected", "2026-11-03T06:00:00+00:00")), me: SUPER_A });
    expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
  });
});

describe("states (spec §3)", () => {
  it('S-EXT-LOADING: "Loading requests…"', () => {
    const { container } = show({ loading: true, requests: undefined });
    expect(textOf(container)).toContain("Loading requests…");
    expect(textOf(container)).not.toContain("No extension requests yet.");
  });

  it("S-EXT-EMPTY on an open flagged lead: both lines", () => {
    const { container } = show({ requests: [], lead: leadRow({ close_or_extend: true, is_open: true }) });
    const t = textOf(container);
    expect(t).toContain("No extension requests yet.");
    expect(t).toContain("Ask for more time from the Close or extend note above.");
    expect(t).not.toContain("You can ask for more time when a lead is flagged Close or extend.");
  });

  it("S-EXT-EMPTY on an open lead that isn't flagged: the other second line", () => {
    const { container } = show({ requests: [], lead: leadRow({ close_or_extend: false, is_open: true }) });
    const t = textOf(container);
    expect(t).toContain("No extension requests yet.");
    expect(t).toContain("You can ask for more time when a lead is flagged Close or extend.");
    expect(t).not.toContain("Ask for more time from the Close or extend note above.");
  });

  it("S-EXT-EMPTY on a closed lead: the other second line", () => {
    const { container } = show({ requests: [], lead: leadRow({ stage: "lost", is_open: false, close_or_extend: false, closed_at: "2026-12-02T05:00:00+00:00" }) });
    const t = textOf(container);
    expect(t).toContain("No extension requests yet.");
    expect(t).toContain("You can ask for more time when a lead is flagged Close or extend.");
  });

  it('S-EXT-ERROR: "Couldn\'t load extension requests." and "Try again" calls onRetry once', () => {
    const { container, onRetry } = show({ requests: undefined, error: new Error("E2E read failed") });
    expect(textOf(container)).toContain("Couldn't load extension requests.");
    expect(screen.getByRole("heading", { name: "Extensions", level: 2 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
