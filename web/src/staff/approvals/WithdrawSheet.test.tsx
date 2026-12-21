// "Withdraw request" sheet (web/src/staff/approvals/WithdrawSheet.tsx): spec 05 AC map "Withdraw (§7.6)",
// ux §7.6 (N7); plan 05 step 3a. Tester-owned.
//
// Characterization first (green before 05's change): the extension copy, which 05 must keep. LeadFlag.test.tsx
// pins the extension text and the field label, not the placeholder or the footer, so all five are pinned here.
// Then N7 (red until 3b): the text and placeholder for the three commercial request types. The sheet is
// rendered alone; nothing is read until the request is sent. Every row is made up.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://withdraw-sheet-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "dummy-anon-key-for-test");
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WithdrawSheet } from "./WithdrawSheet";
import type { ApprovalRow } from "./data";
import { approvalRow, textOf } from "../../fixtures/signed-in";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

function open(row: ApprovalRow) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><WithdrawSheet request={row} onClose={() => {}} /></QueryClientProvider>);
  return screen.getByRole("dialog", { name: "Withdraw request" });
}

/** The single control wrapped by the Field <label> whose caption is exactly `caption` */
function field(scope: HTMLElement, caption: string): HTMLTextAreaElement {
  const labels = Array.from(scope.querySelectorAll("label")).filter((l) => l.firstElementChild && textOf(l.firstElementChild) === caption);
  if (labels.length !== 1) throw new Error(`expected one label "${caption}", found ${labels.length}`);
  const controls = labels[0].querySelectorAll<HTMLTextAreaElement>("input, select, textarea");
  if (controls.length !== 1) throw new Error(`label "${caption}" wraps ${controls.length} controls`);
  return controls[0];
}
/** Buttons with visible text (the icon-only "Close" is left out) */
const textButtons = (sheet: HTMLElement) => within(sheet).queryAllByRole("button").map(textOf).filter(Boolean);

describe("the extension copy, unchanged (characterization)", () => {
  it("title, text, label, placeholder and footer", () => {
    const sheet = open(approvalRow(1, { extend_until: "2026-12-31" }) as unknown as ApprovalRow);
    expect(textOf(sheet)).toContain("The request for more time until 31 Dec 2026 closes without a decision. You can ask again later.");
    const box = field(sheet, "Why you're withdrawing");
    expect(box.tagName).toBe("TEXTAREA");
    expect(box.placeholder).toBe("e.g. They replied, so the lead isn't silent any more");
    expect(textButtons(sheet)).toEqual(["Keep it", "Withdraw request"]);
  });
});
