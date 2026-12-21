// Commercial-effect text (web/src/staff/approvals/effect.ts): spec 04 FR-3, AC-15, designer C4
// (S-CE-* states); plan step 3a. Tester-owned. Red until 3b: "./effect" doesn't exist.
// Pure function, exact toEqual on { rows, overall } with the plain "→" (the component adds the
// aria-hidden arrow and "changed to"; that is AC-21). Amounts in paise through rupees(); percentages
// rounded to one decimal place without a trailing ".0". Made-up services and locations only.
import { describe, expect, it } from "vitest";
import { commercialEffect, type PriceLine } from "./effect";

const hotDesk = (over: Partial<PriceLine> = {}): PriceLine => ({
  service: "E2E Hot Desk", location: "E2E Centre", per: "seat", period: "month",
  tariff_paise: 400000, requested_paise: 350000, ...over,
});

describe("commercialEffect() (AC-15)", () => {
  it("S-CE-PRICE-ONE: one line below tariff for 6 seats; no overall line", () => {
    expect(commercialEffect({ lines: [hotDesk({ quantity: 6 })] })).toEqual({
      rows: [{
        line1: "E2E Hot Desk at E2E Centre: Tariff ₹4,000 per seat a month → Requested ₹3,500 per seat a month",
        line2: "₹500 less per seat a month · 12.5% below tariff · ₹3,000 less a month across 6 seats",
      }],
    });
  });

  it("one seat (no quantity): no \"across\" part", () => {
    expect(commercialEffect({ lines: [hotDesk()] })).toEqual({
      rows: [{
        line1: "E2E Hot Desk at E2E Centre: Tariff ₹4,000 per seat a month → Requested ₹3,500 per seat a month",
        line2: "₹500 less per seat a month · 12.5% below tariff",
      }],
    });
  });

  it("S-CE-PRICE-MANY: three lines, one at tariff, then Overall (8.3%)", () => {
    expect(commercialEffect({
      lines: [
        hotDesk({ quantity: 6 }),
        { service: "E2E Meeting Pod", location: "E2E Centre", per: "pod", period: "month", tariff_paise: 500000, requested_paise: 350000 },
        { service: "E2E Private Cabin", location: "E2E Centre", per: "cabin", period: "month", quantity: 2, tariff_paise: 1260000, requested_paise: 1260000 },
      ],
    })).toEqual({
      rows: [
        {
          line1: "E2E Hot Desk at E2E Centre: Tariff ₹4,000 per seat a month → Requested ₹3,500 per seat a month",
          line2: "₹500 less per seat a month · 12.5% below tariff · ₹3,000 less a month across 6 seats",
        },
        {
          line1: "E2E Meeting Pod at E2E Centre: Tariff ₹5,000 per pod a month → Requested ₹3,500 per pod a month",
          line2: "₹1,500 less per pod a month · 30% below tariff",
        },
        {
          line1: "E2E Private Cabin at E2E Centre: Tariff ₹12,600 per cabin a month → Requested ₹12,600 per cabin a month",
          line2: "At tariff",
        },
      ],
      overall: "Overall: ₹4,500 less a month than tariff (8.3%)",
    });
  });

  it("one line above tariff for 3 seats: \"more\" and \"above tariff\"; 13% has no \".0\"", () => {
    expect(commercialEffect({ lines: [hotDesk({ quantity: 3, tariff_paise: 300000, requested_paise: 339000 })] })).toEqual({
      rows: [{
        line1: "E2E Hot Desk at E2E Centre: Tariff ₹3,000 per seat a month → Requested ₹3,390 per seat a month",
        line2: "₹390 more per seat a month · 13% above tariff · ₹1,170 more a month across 3 seats",
      }],
    });
  });

  it("two lines above tariff overall: the Overall line says \"more\"", () => {
    expect(commercialEffect({
      lines: [
        hotDesk({ tariff_paise: 1000000, requested_paise: 870000 }),
        { service: "E2E Meeting Pod", location: "E2E Centre", per: "pod", period: "month", tariff_paise: 1000000, requested_paise: 1200000 },
      ],
    })).toEqual({
      rows: [
        {
          line1: "E2E Hot Desk at E2E Centre: Tariff ₹10,000 per seat a month → Requested ₹8,700 per seat a month",
          line2: "₹1,300 less per seat a month · 13% below tariff",
        },
        {
          line1: "E2E Meeting Pod at E2E Centre: Tariff ₹10,000 per pod a month → Requested ₹12,000 per pod a month",
          line2: "₹2,000 more per pod a month · 20% above tariff",
        },
      ],
      overall: "Overall: ₹700 more a month than tariff (3.5%)",
    });
  });

  it("S-CE-DEPOSIT-LOWER: with months", () => {
    expect(commercialEffect({ deposit: { tariff_paise: 2400000, requested_paise: 1200000, tariff_months: 2, requested_months: 1 } })).toEqual({
      rows: [{
        line1: "Deposit: Tariff ₹24,000 (2 months) → Requested ₹12,000 (1 month)",
        line2: "₹12,000 less than the tariff deposit",
      }],
    });
  });

  it("S-CE-DEPOSIT-HIGHER: without months", () => {
    expect(commercialEffect({ deposit: { tariff_paise: 2400000, requested_paise: 3000000 } })).toEqual({
      rows: [{
        line1: "Deposit: Tariff ₹24,000 → Requested ₹30,000",
        line2: "₹6,000 more than the tariff deposit",
      }],
    });
  });

  it("S-CE-NOTICE: a shorter notice, in months", () => {
    expect(commercialEffect({ notice: { tariff_months: 2, requested_months: 1 } })).toEqual({
      rows: [{ line1: "Notice: Tariff 2 months → Requested 1 month", line2: "1 month shorter than the tariff" }],
    });
  });

  it("rows in order: each price line, then the deposit, then the notice", () => {
    expect(commercialEffect({
      notice: { tariff_months: 3, requested_months: 1 },
      deposit: { tariff_paise: 2400000, requested_paise: 1200000, tariff_months: 2, requested_months: 1 },
      lines: [hotDesk({ quantity: 6 })],
    })).toEqual({
      rows: [
        {
          line1: "E2E Hot Desk at E2E Centre: Tariff ₹4,000 per seat a month → Requested ₹3,500 per seat a month",
          line2: "₹500 less per seat a month · 12.5% below tariff · ₹3,000 less a month across 6 seats",
        },
        { line1: "Deposit: Tariff ₹24,000 (2 months) → Requested ₹12,000 (1 month)", line2: "₹12,000 less than the tariff deposit" },
        { line1: "Notice: Tariff 3 months → Requested 1 month", line2: "2 months shorter than the tariff" },
      ],
    });
  });
});

// 05 FR-3 (spec 05 AC-15, ux §9.2; plan 05 step 2a). Tester-owned; the cases above are unchanged.
// Characterization first: a net of ₹1 keeps 04's wording (green before and after 05's change).
const desk = (over: Partial<PriceLine> = {}): PriceLine => ({
  service: "E2E Dedicated Desk", location: "E2E Centre", per: "desk", period: "month",
  tariff_paise: 300000, requested_paise: 349900, ...over,
});

describe("commercialEffect(): the Overall line near zero (05 FR-3)", () => {
  it("a net of ₹1 keeps 04's wording", () => {
    expect(commercialEffect({ lines: [hotDesk({ quantity: 1 }), desk({ quantity: 1 })] })).toEqual({
      rows: [
        {
          line1: "E2E Hot Desk at E2E Centre: Tariff ₹4,000 per seat a month → Requested ₹3,500 per seat a month",
          line2: "₹500 less per seat a month · 12.5% below tariff",
        },
        {
          line1: "E2E Dedicated Desk at E2E Centre: Tariff ₹3,000 per desk a month → Requested ₹3,499 per desk a month",
          line2: "₹499 more per desk a month · 16.6% above tariff",
        },
      ],
      overall: "Overall: ₹1 less a month than tariff (0%)",
    });
  });
});

// New behaviour (red until 05 step 2c): two or more lines whose Σ (tariff − requested) × quantity is 0
// read "Overall: same as tariff" (S-CE-PRICE-NET-ZERO). Each line's own rows are 04's, unchanged.
describe("commercialEffect(): S-CE-PRICE-NET-ZERO (05 FR-3, AC-15)", () => {
  it("equal quantities: ₹500 below on one line and ₹500 above on the other give \"Overall: same as tariff\"", () => {
    expect(commercialEffect({ lines: [hotDesk(), desk({ requested_paise: 350000 })] })).toEqual({
      rows: [
        {
          line1: "E2E Hot Desk at E2E Centre: Tariff ₹4,000 per seat a month → Requested ₹3,500 per seat a month",
          line2: "₹500 less per seat a month · 12.5% below tariff",
        },
        {
          line1: "E2E Dedicated Desk at E2E Centre: Tariff ₹3,000 per desk a month → Requested ₹3,500 per desk a month",
          line2: "₹500 more per desk a month · 16.7% above tariff",
        },
      ],
      overall: "Overall: same as tariff",
    });
  });

  it("unequal quantities: 2 seats ₹500 below and 1 cabin ₹1,000 above net to zero", () => {
    expect(commercialEffect({
      lines: [
        hotDesk({ quantity: 2 }),
        { service: "E2E Private Cabin", location: "E2E Centre", per: "cabin", period: "month", quantity: 1, tariff_paise: 1200000, requested_paise: 1300000 },
      ],
    })).toEqual({
      rows: [
        {
          line1: "E2E Hot Desk at E2E Centre: Tariff ₹4,000 per seat a month → Requested ₹3,500 per seat a month",
          line2: "₹500 less per seat a month · 12.5% below tariff · ₹1,000 less a month across 2 seats",
        },
        {
          line1: "E2E Private Cabin at E2E Centre: Tariff ₹12,000 per cabin a month → Requested ₹13,000 per cabin a month",
          line2: "₹1,000 more per cabin a month · 8.3% above tariff",
        },
      ],
      overall: "Overall: same as tariff",
    });
  });
});
