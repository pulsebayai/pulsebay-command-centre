// Bug reproductions for web/src/shared/ui.tsx (00 FR-7, AC-6).
// - Scroll lock: two sheets open on top of each other ("Confirm it's you" over a form) must
//   leave the page scrollable once both close, whatever order they close in (fixed in 58ef958).
// - Option rows: a <label> passes clicks to its first control, so a Field holding Pills must be
//   a labelled group, not a <label> (fixed in f0ef533).
// Every case runs as a plain render and inside <StrictMode>. One assertion per `it`.
import { StrictMode, useState, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Field, Input, Pills, Sheet } from "./ui";

const MODES: { name: string; wrap: (ui: ReactNode) => ReactNode }[] = [
  { name: "plain render", wrap: (ui) => ui },
  { name: "StrictMode", wrap: (ui) => <StrictMode>{ui}</StrictMode> },
];

// Vitest globals are off, so Testing Library can't register its own cleanup.
beforeEach(() => { document.body.style.overflow = ""; });
afterEach(() => { cleanup(); document.body.style.overflow = ""; });

// ── Harness: copies the real call sites ─────────────────────────────────────
// The form is mounted only while open, with an inline onClose (LeadsPage → LeadForm).
function LeadFormSheet({ onClose }: { onClose: () => void }) {
  return <Sheet open onClose={onClose} title="New lead"><p>Lead details</p></Sheet>;
}

// The confirm sheet is always mounted with a toggled `open`, after the page's content
// (ReverifyProvider renders it after its children).
function TwoSheets() {
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAdding(true)}>Add lead</button>
      <button type="button" onClick={() => setConfirming(true)}>Ask for the code</button>
      <button type="button" onClick={() => { setConfirming(false); setAdding(false); }}>Save</button>
      {adding && <LeadFormSheet onClose={() => setAdding(false)} />}
      <Sheet open={confirming} onClose={() => setConfirming(false)} title="Confirm it's you">
        <p>Enter the 6-digit code</p>
      </Sheet>
    </>
  );
}

function openBoth(wrap: (ui: ReactNode) => ReactNode) {
  render(wrap(<TwoSheets />));
  fireEvent.click(screen.getByRole("button", { name: "Add lead" }));
  fireEvent.click(screen.getByRole("button", { name: "Ask for the code" }));
}

function closeSheet(title: string) {
  fireEvent.click(within(screen.getByRole("dialog", { name: title })).getByRole("button", { name: "Close" }));
}

const OUTER = "New lead";
const INNER = "Confirm it's you";

// Team.tsx's role picker: a Field with a hint around a row of Pills.
const ROLE_OPTIONS: { value: "staff" | "landlord"; label: string }[] = [
  { value: "staff", label: "Pulsebay staff" },
  { value: "landlord", label: "Landlord" },
];

for (const { name, wrap } of MODES) {
  describe(`Sheet scroll lock (${name})`, () => {
    it("two open sheets lock page scrolling", () => {
      openBoth(wrap);
      expect(document.body.style.overflow).toBe("hidden");
    });

    it("outer first: closing the form, then the confirm sheet, unlocks the page", () => {
      openBoth(wrap);
      closeSheet(OUTER);
      closeSheet(INNER);
      expect(document.body.style.overflow).toBe("");
    });

    it("inner first: closing the confirm sheet, then the form, unlocks the page (characterization)", () => {
      openBoth(wrap);
      closeSheet(INNER);
      closeSheet(OUTER);
      expect(document.body.style.overflow).toBe("");
    });

    it("both in one act(): closing both sheets in one update unlocks the page", () => {
      openBoth(wrap);
      act(() => { screen.getByRole("button", { name: "Save" }).click(); });
      expect(document.body.style.overflow).toBe("");
    });
  });

  describe(`Field option rows (${name})`, () => {
    it("Field + Pills: a click on the label text calls no onChange", () => {
      const onChange = vi.fn();
      render(wrap(
        <Field label="Role" hint="Sees what's due and pending for their locations only. Never sees KYC files.">
          <Pills options={ROLE_OPTIONS} value="landlord" onChange={onChange} />
        </Field>,
      ));
      fireEvent.click(screen.getByText("Role"));
      expect(onChange).not.toHaveBeenCalled();
    });

    it("Field + Pills: renders role=group named by aria-labelledby", () => {
      render(wrap(
        <Field label="Role"><Pills options={ROLE_OPTIONS} value="landlord" onChange={() => {}} /></Field>,
      ));
      expect(screen.queryByRole("group", { name: "Role" })).not.toBeNull();
    });

    it("Field + Input stays a <label>", () => {
      render(wrap(<Field label="Full name"><Input value="" onChange={() => {}} /></Field>));
      expect(screen.getByRole("textbox", { name: "Full name" }).parentElement?.tagName).toBe("LABEL");
    });
  });
}
