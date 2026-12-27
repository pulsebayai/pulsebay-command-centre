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

// ── Sheet characterization (04 FR-5, step 1a; green on the Sheet as it was before FR-5) ──
// What every existing caller relies on and FR-5 must keep. Focus and the Escape-closes-both
// behaviour are deliberately not locked in here: FR-5 changes them (next block).

/** The backdrop: the dialog's child that doesn't hold the title. */
function backdropOf(dialog: HTMLElement): HTMLElement {
  const el = Array.from(dialog.children).find((c) => !c.querySelector("h2"));
  if (!(el instanceof HTMLElement)) throw new Error("no backdrop element in the dialog");
  return el;
}

const buttonNames = (el: HTMLElement) => within(el).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);

for (const { name, wrap } of MODES) {
  describe(`Sheet (characterization) (${name})`, () => {
    it("is a dialog with aria-modal, named by its title", () => {
      render(wrap(<Sheet open onClose={() => {}} title="Edit location"><p>Body</p></Sheet>));
      expect(screen.getByRole("dialog", { name: "Edit location" }).getAttribute("aria-modal")).toBe("true");
    });

    it("shows the title as an h2", () => {
      render(wrap(<Sheet open onClose={() => {}} title="Edit location"><p>Body</p></Sheet>));
      expect(within(screen.getByRole("dialog")).getByRole("heading", { level: 2 }).textContent).toBe("Edit location");
    });

    it("the Close button calls onClose once", () => {
      const onClose = vi.fn();
      render(wrap(<Sheet open onClose={onClose} title="Edit location"><p>Body</p></Sheet>));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("a backdrop click calls onClose once", () => {
      const onClose = vi.fn();
      render(wrap(<Sheet open onClose={onClose} title="Edit location"><p>Body</p></Sheet>));
      fireEvent.click(backdropOf(screen.getByRole("dialog")));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("Escape with one sheet open calls onClose once", () => {
      const onClose = vi.fn();
      render(wrap(<Sheet open onClose={onClose} title="Edit location"><p>Body</p></Sheet>));
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("renders the footer only when one is given", () => {
      const withFooter = render(wrap(
        <Sheet open onClose={() => {}} title="With footer" footer={<button type="button">Save</button>}><p>Body</p></Sheet>,
      ));
      const a = buttonNames(screen.getByRole("dialog", { name: "With footer" }));
      withFooter.unmount();
      render(wrap(<Sheet open onClose={() => {}} title="No footer"><p>Body</p></Sheet>));
      const b = buttonNames(screen.getByRole("dialog", { name: "No footer" }));
      expect([a, b]).toEqual([["Close", "Save"], ["Close"]]);
    });

    it("open={false} renders nothing", () => {
      render(wrap(<Sheet open={false} onClose={() => {}} title="Edit location"><p>Body</p></Sheet>));
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });
}

// ── Sheet focus and stack (04 FR-5, AC-U3; plan decisions D1–D3) ─────────────
// Red until step 1b. Wide or narrow comes from window.matchMedia("(min-width: 768px)")
// (D1; jsdom has no matchMedia, which counts as wide). jsdom doesn't move focus on Tab
// by itself, so the trap cases press Tab only where the sheet must step in (the last
// or first focusable element). Each focus-return case first puts focus inside the sheet,
// so a sheet that never moves focus can't pass it by leaving focus on the opener.

function stubScreen(wide: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true, writable: true,
    value: (query: string) => ({
      matches: query === "(min-width: 768px)" ? wide : false, media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}
function unstubScreen() {
  delete (window as { matchMedia?: unknown }).matchMedia;
}

const press = (key: string, shiftKey = false) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, shiftKey });

/** An opener button and a sheet with two fields and a footer button. Busy and returnFocus pass through. */
function OpenerAndSheet({ busy, returnFocus }: { busy?: boolean; returnFocus?: { current: HTMLElement | null } | (() => void) }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Edit location" busy={busy} returnFocus={returnFocus}
        footer={<button type="button">Save</button>}>
        <input aria-label="Name" />
        <input aria-label="Address" />
      </Sheet>
    </>
  );
}
function openWithOpener() {
  const opener = screen.getByRole("button", { name: "Open" });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

/** A form sheet whose "Send" opens "Confirm it's you" on top (Team → Reverify). */
function StackedSheets({ onOuterClose, onInnerClose }: { onOuterClose?: () => void; onInnerClose?: () => void }) {
  const [outer, setOuter] = useState(false);
  const [inner, setInner] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOuter(true)}>Invite</button>
      <Sheet open={outer} onClose={onOuterClose ?? (() => setOuter(false))} title="Invite someone"
        footer={<button type="button" onClick={() => setInner(true)}>Send</button>}>
        <input aria-label="Email" />
      </Sheet>
      <Sheet open={inner} onClose={onInnerClose ?? (() => setInner(false))} title="Confirm it's you"
        footer={<button type="button" onClick={() => setInner(false)}>Cancel</button>}>
        <input aria-label="6-digit code" />
      </Sheet>
    </>
  );
}
function openStack() {
  fireEvent.click(screen.getByRole("button", { name: "Invite" }));
  const send = screen.getByRole("button", { name: "Send" });
  send.focus();
  fireEvent.click(send);
  return send;
}

/** A save starting and ending on a button. jsdom keeps focus on a disabled button; a browser moves it to <body>. */
async function turnBusyThenReady(button: HTMLElement, meanwhile: () => void) {
  await act(async () => { button.setAttribute("disabled", ""); });
  button.blur();
  meanwhile();
  await act(async () => { button.removeAttribute("disabled"); });
}

/** A list item whose button opens a sheet; confirming removes the item (the queue card after a decision). */
function GoneOpener({ fallback }: { fallback: "ref" | "function" }) {
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const [targetRef] = useState<{ current: HTMLElement | null }>(() => ({ current: null }));
  const returnFocus = fallback === "ref" ? targetRef : () => targetRef.current?.focus();
  return (
    <>
      <h1 tabIndex={-1} ref={(el) => { targetRef.current = el; }}>Approvals</h1>
      {!gone && <button type="button" onClick={() => setOpen(true)}>Decide</button>}
      <Sheet open={open} onClose={() => setOpen(false)} title="Approve request" returnFocus={returnFocus}
        footer={<button type="button" onClick={() => { setGone(true); setOpen(false); }}>Approve</button>}>
        <input aria-label="Reason for approving" />
      </Sheet>
    </>
  );
}

for (const { name, wrap } of MODES) {
  describe(`Sheet focus and stack (FR-5) (${name})`, () => {
    afterEach(unstubScreen);

    it("1. wide screen: opening moves focus to the first field", () => {
      stubScreen(true);
      render(wrap(<OpenerAndSheet />));
      openWithOpener();
      expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    });

    it("2. narrow screen: opening moves focus to the heading, which has tabIndex -1", () => {
      stubScreen(false);
      render(wrap(<OpenerAndSheet />));
      openWithOpener();
      const heading = within(screen.getByRole("dialog")).getByRole("heading", { level: 2 });
      expect({ focused: document.activeElement === heading, tabindex: heading.getAttribute("tabindex") }).toEqual({ focused: true, tabindex: "-1" });
    });

    it("3. Tab on the last element goes to the first, Shift+Tab on the first to the last, in the top sheet of two", () => {
      render(wrap(<OpenerAndSheet />));
      openWithOpener();
      const dialog = screen.getByRole("dialog", { name: "Edit location" });
      const close = within(dialog).getByRole("button", { name: "Close" });
      const save = within(dialog).getByRole("button", { name: "Save" });
      save.focus(); press("Tab");
      const afterTab = document.activeElement;
      close.focus(); press("Tab", true);
      const afterShiftTab = document.activeElement;
      cleanup();
      render(wrap(<StackedSheets />));
      openStack();
      const top = screen.getByRole("dialog", { name: "Confirm it's you" });
      within(top).getByRole("button", { name: "Cancel" }).focus(); press("Tab");
      const topAfterTab = document.activeElement;
      expect([afterTab === close, afterShiftTab === save, topAfterTab === within(top).getByRole("button", { name: "Close" })])
        .toEqual([true, true, true]);
    });

    it("4. Escape with two sheets open calls only the top sheet's onClose", () => {
      const outer = vi.fn();
      const inner = vi.fn();
      render(wrap(<StackedSheets onOuterClose={outer} onInnerClose={inner} />));
      openStack();
      press("Escape");
      expect([outer.mock.calls.length, inner.mock.calls.length]).toEqual([0, 1]);
    });

    it("5. the first Escape closes only the top sheet, keeping the form's typed value; a second Escape closes the form", () => {
      render(wrap(<StackedSheets />));
      fireEvent.click(screen.getByRole("button", { name: "Invite" }));
      fireEvent.change(screen.getByLabelText("Email"), { target: { value: "e2e-sheet@example.test" } });
      const send = screen.getByRole("button", { name: "Send" });
      send.focus();
      fireEvent.click(send);
      press("Escape");
      const first = {
        confirmOpen: screen.queryByRole("dialog", { name: "Confirm it's you" }) !== null,
        formOpen: screen.queryByRole("dialog", { name: "Invite someone" }) !== null,
        email: (screen.queryByLabelText("Email") as HTMLInputElement | null)?.value ?? null,
      };
      press("Escape");
      const formOpenAfterSecond = screen.queryByRole("dialog", { name: "Invite someone" }) !== null;
      expect({ first, formOpenAfterSecond }).toEqual({
        first: { confirmOpen: false, formOpen: true, email: "e2e-sheet@example.test" }, formOpenAfterSecond: false,
      });
    });

    it("6. closing returns focus to the opener", () => {
      render(wrap(<OpenerAndSheet />));
      const opener = openWithOpener();
      screen.getByLabelText("Address").focus();
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
      expect(document.activeElement).toBe(opener);
    });

    it("7. when the opener is gone, focus goes to returnFocus given as a ref", () => {
      render(wrap(<GoneOpener fallback="ref" />));
      const decide = screen.getByRole("button", { name: "Decide" });
      decide.focus();
      fireEvent.click(decide);
      screen.getByLabelText("Reason for approving").focus();
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Approvals" }));
    });

    it("8. when the opener is gone, returnFocus given as a function is called", () => {
      render(wrap(<GoneOpener fallback="function" />));
      const decide = screen.getByRole("button", { name: "Decide" });
      decide.focus();
      fireEvent.click(decide);
      screen.getByLabelText("Reason for approving").focus();
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Approvals" }));
    });

    it("9. busy: Escape doesn't call onClose", () => {
      const onClose = vi.fn();
      render(wrap(<Sheet open onClose={onClose} title="Edit location" busy><input aria-label="Name" /></Sheet>));
      press("Escape");
      expect(onClose).not.toHaveBeenCalled();
    });

    it("10. busy: a backdrop click doesn't call onClose", () => {
      const onClose = vi.fn();
      render(wrap(<Sheet open onClose={onClose} title="Edit location" busy><input aria-label="Name" /></Sheet>));
      fireEvent.click(backdropOf(screen.getByRole("dialog")));
      expect(onClose).not.toHaveBeenCalled();
    });

    it("11. busy: the Close (×) button is disabled (D2)", () => {
      render(wrap(<Sheet open onClose={() => {}} title="Edit location" busy><input aria-label="Name" /></Sheet>));
      expect((within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }) as HTMLButtonElement).disabled).toBe(true);
    });

    it("12. Escape is ignored while busy and closes again once busy is false", () => {
      const onClose = vi.fn();
      const view = render(wrap(<Sheet open onClose={onClose} title="Edit location" busy><input aria-label="Name" /></Sheet>));
      press("Escape");
      const whileBusy = onClose.mock.calls.length;
      view.rerender(wrap(<Sheet open onClose={onClose} title="Edit location" busy={false}><input aria-label="Name" /></Sheet>));
      press("Escape");
      expect([whileBusy, onClose.mock.calls.length]).toEqual([0, 1]);
    });

    it("13. closing \"Confirm it's you\" returns focus to the form's button that opened it", () => {
      render(wrap(<StackedSheets />));
      const send = openStack();
      screen.getByLabelText("6-digit code").focus();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(document.activeElement).toBe(send);
    });

    // CI run 52053039321: Escape came before the form's button had turned busy. Focus went back to the
    // button, which was then disabled for a moment, and the browser moved focus to <body>.
    it("14. the button turns busy just after focus came back to it: focus returns once it is enabled", async () => {
      render(wrap(<StackedSheets />));
      const send = openStack();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await turnBusyThenReady(send, () => {});
      expect(document.activeElement).toBe(send);
    });

    it("15. as 14, but the person has moved on to a field: focus stays there", async () => {
      render(wrap(<StackedSheets />));
      const send = openStack();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      const email = screen.getByLabelText("Email");
      await turnBusyThenReady(send, () => email.focus());
      expect(document.activeElement).toBe(email);
    });
  });
}
