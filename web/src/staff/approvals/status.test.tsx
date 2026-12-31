// Status and overdue badges, type labels and the working-day text (web/src/staff/approvals/status.tsx):
// spec 04 AC-U2 (no colour-only meaning: every status shows its word and an icon) and the §0 tables;
// plan step 4a, against the interfaces in step 4b. Tester-owned.
// Red until 4b: "./status" doesn't exist (Failed to resolve import "./status").
//
// Icons are checked as an <svg> inside the badge, never by lucide name (step 4b allows the current
// lucide name for the same glyph).
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OverdueBadge, StatusBadge, TimeText, TYPE_LABEL, decidedAfterText, waitingText } from "./status";
import type { ApprovalStatus } from "./data";

afterEach(cleanup);

const text = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();

describe("StatusBadge: the word and an icon for every status (AC-U2, spec §0)", () => {
  const words: [ApprovalStatus, string][] = [
    ["waiting", "Waiting"],
    ["approved", "Approved"],
    ["rejected", "Rejected"],
    ["withdrawn", "Withdrawn"],
    ["no_longer_needed", "No longer needed"],
    ["voided", "Voided"],
  ];
  for (const [status, word] of words) {
    it(`${status} reads "${word}" and has an icon`, () => {
      const { container } = render(<StatusBadge status={status} />);
      expect(text(container)).toBe(word);
      expect(container.querySelector("svg")).not.toBeNull();
    });
  }
});

describe("OverdueBadge (AC-U2)", () => {
  it('reads "Overdue" and has an icon', () => {
    const { container } = render(<OverdueBadge />);
    expect(text(container)).toBe("Overdue");
    expect(container.querySelector("svg")).not.toBeNull();
  });
});

describe("TYPE_LABEL (spec §0 Request types)", () => {
  it("names the five request types", () => {
    expect(TYPE_LABEL).toEqual({
      lead_extension: "Lead extension",
      price_exception: "Price exception",
      deposit_change: "Deposit change",
      notice_change: "Notice period",
      kyc_exception: "Onboarding exception",
    });
  });
});

describe("waitingText", () => {
  it('0 → "Waiting since today"', () => expect(waitingText(0)).toBe("Waiting since today"));
  it('1 → "Waiting 1 working day"', () => expect(waitingText(1)).toBe("Waiting 1 working day"));
  it('2 → "Waiting 2 working days"', () => expect(waitingText(2)).toBe("Waiting 2 working days"));
  it('7 → "Waiting 7 working days"', () => expect(waitingText(7)).toBe("Waiting 7 working days"));
});

describe("decidedAfterText", () => {
  it('0 → "Decided after 0 working days"', () => expect(decidedAfterText(0)).toBe("Decided after 0 working days"));
  it('1 → "Decided after 1 working day"', () => expect(decidedAfterText(1)).toBe("Decided after 1 working day"));
  it('4 → "Decided after 4 working days"', () => expect(decidedAfterText(4)).toBe("Decided after 4 working days"));
});

describe("TimeText (AC-U7: dates and times in <time dateTime=…>)", () => {
  it("a date: <time> with the ISO value and fmtDate text", () => {
    const { container } = render(<TimeText iso="2026-12-31" />);
    const t = container.querySelector("time");
    expect(t).not.toBeNull();
    expect(t!.getAttribute("datetime")).toBe("2026-12-31");
    expect(text(t!)).toBe("31 Dec 2026");
  });
  it("withTime: <time> with the ISO value and fmtDateTime text (India time)", () => {
    const { container } = render(<TimeText iso="2026-12-03T10:40:00+00:00" withTime />);
    const t = container.querySelector("time");
    expect(t).not.toBeNull();
    expect(t!.getAttribute("datetime")).toBe("2026-12-03T10:40:00+00:00");
    expect(text(t!)).toBe("3 Dec 2026, 4:10 pm");
  });
});
