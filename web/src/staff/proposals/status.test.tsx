// Version badges and line results (web/src/staff/proposals/status.tsx): spec 05 AC-U2 (no colour-only
// meaning), ux §0.1 (13 version statuses) and §4.2 / §6.1 (line results); plan 05 step 2a, against the
// interface in step 2c. Tester-owned. Red until 2c: "./status" doesn't exist.
//
// Icons are checked as an <svg> inside the element, never by lucide name (step 2c allows the current
// lucide name for the same glyph). Amounts go in as paise.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ProposalStatus } from "./data";
import { LineResult, VersionBadge } from "./status";

afterEach(cleanup);

const text = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();

describe("VersionBadge: the word and an icon for each of the 13 statuses (AC-U2, ux §0.1)", () => {
  const words: [ProposalStatus, string][] = [
    ["draft", "Draft"],
    ["waiting", "Waiting for approval"],
    ["rejected", "Rejected"],
    ["withdrawn", "Request withdrawn"],
    ["closed", "Request closed"],
    ["voided", "Approval cancelled"],
    ["sent", "Sent"],
    ["accepted", "Accepted"],
    ["declined", "Declined"],
    ["expired", "Expired"],
    ["replaced", "Replaced"],
    ["discarded", "Discarded"],
  ];
  for (const [status, word] of words) {
    it(`${status} reads "${word}" and has an icon`, () => {
      const { container } = render(<VersionBadge status={status} />);
      expect(text(container)).toBe(word);
      expect(container.querySelector("svg")).not.toBeNull();
    });
  }

  it('approved reads "Approved" with the sub-text "Ready to send", and has an icon', () => {
    const { container } = render(<VersionBadge status="approved" />);
    const t = text(container);
    expect(t.startsWith("Approved")).toBe(true);
    expect(t).toContain("Ready to send");
    expect(t.replace(/[\s·–-]/g, "")).toBe("ApprovedReadytosend");
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("all 13 statuses are covered, and no two share a word", () => {
    const all = [...words.map(([, w]) => w), "Approved"];
    expect(all).toHaveLength(13);
    expect(new Set(all).size).toBe(13);
  });
});

describe("LineResult: words and an icon for each line result (AC-U2, ux §4.2, §6.1)", () => {
  it('at tariff reads "At tariff"', () => {
    const { container } = render(<LineResult tariff={400000} price={400000} per="seat" />);
    expect(text(container)).toBe("At tariff");
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it('below tariff reads "₹500 below tariff per seat (12.5%)"', () => {
    const { container } = render(<LineResult tariff={400000} price={350000} per="seat" />);
    expect(text(container)).toContain("₹500 below tariff per seat (12.5%)");
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it('above tariff reads "₹500 above tariff per cabin"', () => {
    const { container } = render(<LineResult tariff={400000} price={450000} per="cabin" />);
    expect(text(container)).toContain("₹500 above tariff per cabin");
    expect(text(container)).not.toContain("below");
    expect(container.querySelector("svg")).not.toBeNull();
  });
});
