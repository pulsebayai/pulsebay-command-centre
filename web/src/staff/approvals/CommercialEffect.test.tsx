// The commercial-effect block (web/src/staff/approvals/CommercialEffect.tsx): spec 04 AC-21, AC-U2 and
// UX §4 C4; plan step 5a, against step 5b's interface `CommercialEffect({ terms })`. Tester-owned.
// Red until 5b: Failed to resolve import "./CommercialEffect".
//
// Two readings of the same block:
//   - visible text: .sr-only nodes removed (what a sighted user reads; the "→" stays);
//   - spoken text: aria-hidden nodes removed (what a screen reader reads; "changed to" in place of "→").
// The visible lines must equal commercialEffect()'s lines (FR-3, already exact in effect.test.ts), and
// nothing else may be shown. The zero-net "Overall" copy is deferred to 05 (Sankar, 2026-12-10), so no
// case here nets to zero. Made-up services, locations and round paise amounts only.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CommercialEffect } from "./CommercialEffect";
import { commercialEffect, type ApprovalTerms, type PriceLine } from "./effect";

afterEach(() => { cleanup(); });

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
function visible(el: Element) { const c = el.cloneNode(true) as Element; c.querySelectorAll(".sr-only").forEach((n) => n.remove()); return norm(c.textContent ?? ""); }
function spoken(el: Element) { const c = el.cloneNode(true) as Element; c.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove()); return norm(c.textContent ?? ""); }

/** Elements (inside `root`) whose text, read with `read`, is exactly `line` */
const holding = (root: Element, line: string, read: (el: Element) => string) =>
  Array.from(root.querySelectorAll("*")).filter((el) => read(el) === line);

/** Every text node containing "→" */
function arrows(root: Element): Text[] {
  const out: Text[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if ((n.textContent ?? "").includes("→")) out.push(n as Text);
  return out;
}

const hotDesk = (over: Partial<PriceLine> = {}): PriceLine => ({
  service: "E2E Hot Desk", location: "E2E Centre", per: "seat", period: "month",
  tariff_paise: 400000, requested_paise: 350000, ...over,
});

const CASES: [string, ApprovalTerms][] = [
  ["S-CE-PRICE-ONE (6 seats)", { lines: [hotDesk({ quantity: 6 })] }],
  ["S-CE-DEPOSIT-LOWER", { deposit: { tariff_paise: 2400000, requested_paise: 1200000, tariff_months: 2, requested_months: 1 } }],
  ["S-CE-DEPOSIT-HIGHER", { deposit: { tariff_paise: 2400000, requested_paise: 3000000 } }],
  ["S-CE-NOTICE", { notice: { tariff_months: 2, requested_months: 1 } }],
  ["S-CE-PRICE-MANY (three lines, one at tariff, then Overall)", { lines: [
    hotDesk({ quantity: 6 }),
    { service: "E2E Meeting Pod", location: "E2E Centre", per: "pod", period: "month", tariff_paise: 500000, requested_paise: 350000 },
    { service: "E2E Private Cabin", location: "E2E Centre", per: "cabin", period: "month", quantity: 2, tariff_paise: 1260000, requested_paise: 1260000 },
  ] }],
];

describe("CommercialEffect renders C4 (AC-21)", () => {
  for (const [name, terms] of CASES) {
    describe(name, () => {
      const effect = commercialEffect(terms);
      const lines = [...effect.rows.flatMap((r) => [r.line1, r.line2]), ...(effect.overall ? [effect.overall] : [])];

      it("the visible text is FR-3's lines, in order, and nothing else", () => {
        const { container } = render(<CommercialEffect terms={terms} />);
        expect(visible(container).replace(/\s+/g, "")).toBe(lines.join("").replace(/\s+/g, ""));
        let last: Element | null = null;
        for (const line of lines) {
          const found = holding(container, line, visible);
          expect(found.length, `an element reads exactly "${line}"`).toBeGreaterThan(0);
          // in order: each line comes after the one before it
          if (last) expect(last.compareDocumentPosition(found[0]) & Node.DOCUMENT_POSITION_FOLLOWING, line).toBeTruthy();
          last = found[0];
        }
      });

      it("every \"→\" is inside an aria-hidden element, one per row", () => {
        const { container } = render(<CommercialEffect terms={terms} />);
        const found = arrows(container);
        expect(found.length).toBe(effect.rows.length);
        for (const t of found) expect(t.parentElement?.closest('[aria-hidden="true"]')).not.toBeNull();
      });

      it("the spoken text says \"changed to\" in place of each arrow, and has no arrow", () => {
        const { container } = render(<CommercialEffect terms={terms} />);
        const said = spoken(container);
        expect(said).not.toContain("→");
        for (const r of effect.rows) {
          const line1 = r.line1.replace(" → ", " changed to ");
          expect(holding(container, line1, spoken).length, `an element is read as "${line1}"`).toBeGreaterThan(0);
          expect(said).toContain(r.line2);
        }
        if (effect.overall) expect(said).toContain(effect.overall);
      });
    });
  }

  it("the differences are words, seen and heard: \"less\", \"below tariff\", \"more\", \"shorter\" (AC-U2)", () => {
    const words: [ApprovalTerms, string[]][] = [
      [CASES[0][1], ["less", "below tariff"]],
      [CASES[1][1], ["less than the tariff deposit"]],
      [CASES[2][1], ["more than the tariff deposit"]],
      [CASES[3][1], ["shorter than the tariff"]],
      [CASES[4][1], ["At tariff", "Overall: ₹4,500 less a month than tariff (8.3%)"]],
    ];
    for (const [terms, expected] of words) {
      const { container, unmount } = render(<CommercialEffect terms={terms} />);
      for (const w of expected) {
        expect(visible(container), w).toContain(w);
        expect(spoken(container), w).toContain(w);
      }
      unmount();
    }
  });

  it("a deposit and a notice together: one row each, deposit first", () => {
    const terms: ApprovalTerms = {
      notice: { tariff_months: 3, requested_months: 1 },
      deposit: { tariff_paise: 2400000, requested_paise: 1200000, tariff_months: 2, requested_months: 1 },
    };
    const { container } = render(<CommercialEffect terms={terms} />);
    expect(visible(container).replace(/\s+/g, "")).toBe(
      ("Deposit: Tariff ₹24,000 (2 months) → Requested ₹12,000 (1 month)" + "₹12,000 less than the tariff deposit"
        + "Notice: Tariff 3 months → Requested 1 month" + "2 months shorter than the tariff").replace(/\s+/g, ""));
    expect(arrows(container).length).toBe(2);
  });
});
