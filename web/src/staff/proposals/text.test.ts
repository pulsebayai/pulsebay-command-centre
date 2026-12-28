// Client copy text (web/src/staff/proposals/text.ts): spec 05 FR-4, AC-U10, AC-U12, ux §10.1 and §0
// ({SPACE LINE}, D-3 answered: all three sentences); plan 05 step 2a, against the interface in step 2c.
// Tester-owned. Red until 2c: "./text" doesn't exist.
//
// proposalText() is pure: the test passes everything in. Dates go in as ISO dates (YYYY-MM-DD), as the
// printable page's ?valid_until= and the view's sent_on and valid_until are, and print with fmtDate
// ("20 Jan 2027", India calendar). A sent version prints its own sent_on and valid_until; an unsent one
// the dates passed in. Money is the view's and the lines' paise through rupees(). Every name, address,
// URL and amount is made up (web/src/fixtures/proposals.ts). The output may end with one "\n"; nothing
// else is trimmed.
import { describe, expect, it } from "vitest";
import {
  LOCATIONS, VERSION_GST_PAISE, firm, lineRow, threeLines, versionRow,
} from "../../fixtures/proposals";
import type { ProposalLineRow, ProposalLocation, ProposalVersionRow } from "./data";
import { OFFER_LINE, billedBy, proposalText, spaceLine } from "./text";

const SPACE = "Prices are valid until 20 Jan 2027. Space is subject to availability on a first-come, first-served basis and is reserved only once the security deposit is received. A confirmation, purchase order or token payment doesn't reserve space.";

type Input = Parameters<typeof proposalText>[0];
function input(over: Partial<Input> = {}): Input {
  return {
    version: versionRow(), lines: threeLines(), contactName: "E2E Proposal Contact", company: "E2E Proposal Test Co",
    locations: LOCATIONS, preparerName: "E2E Proposals Staff", validUntil: "2027-01-20", datePrepared: "2026-12-21",
    ...over,
  };
}
const out = (over: Partial<Input> = {}) => proposalText(input(over)).replace(/\n$/, "");
const v = (over: Partial<ProposalVersionRow>) => versionRow(over);
const loc = (i: number, over: Partial<ProposalLocation>) => LOCATIONS.map((l, j) => (j === i ? { ...l, ...over } : l));
const lineList = (text: string) => text.split("\n");

/** Sankar's wording, 2026-12-28 (11) */
const OFFER = "This proposal is not a binding offer. A contract needs a signed agreement.";
const FULL = [
  "Hello E2E Proposal Contact,",
  "",
  "Thank you for your interest in Pulsebay. Here is our proposal for E2E Proposal Test Co.",
  "",
  "Proposal PR-00012, version 2 · 21 Dec 2026",
  "",
  "E2E Harbour Centre",
  "12 Example Street, Testville 600001",
  "Amenities: Air conditioning, High-speed internet, Pantry",
  "Map: https://maps.example.test/harbour",
  "Photos: https://photos.example.test/harbour",
  "Billed by: E2E Firm One",
  "",
  "- E2E Hot Desk: 6 seats at ₹3,500 per seat a month = ₹21,000 a month",
  "- E2E Private Cabin: 1 cabin at ₹12,600 per cabin a month = ₹12,600 a month",
  "",
  "E2E Lakeside Centre",
  "34 Sample Road, Testville 600002",
  "Amenities: Parking, Pantry",
  "Map: https://maps.example.test/lakeside",
  "Photos: https://photos.example.test/lakeside",
  "Billed by: E2E Firm Two",
  "",
  "- E2E Dedicated Desk: 2 desks at ₹5,500 per desk a month = ₹11,000 a month",
  "",
  "Monthly total: ₹44,600 + GST ₹8,028.01 at 18% = ₹52,628.01 a month",
  "Security deposit: ₹89,200",
  "Notice period: 2 months",
  "Minimum term: 11 months",
  "",
  SPACE,
  "",
  OFFER,
  "",
  "Availability: Two cabins face the garden.",
  "",
  "Terms: E2E standard terms: billing is monthly in advance.",
  "",
  "E2E Proposals Staff",
  "Pulsebay",
].join("\n");

describe("spaceLine() ({SPACE LINE}, D-3: all three sentences)", () => {
  it("is the fixed text with the date filled in", () => {
    expect(spaceLine("20 Jan 2027")).toBe(SPACE);
  });
});

describe("proposalText(): the whole text (ux §10.1)", () => {
  it("two locations, three lines (one below tariff), a contact, a company and a preparer: exactly the template", () => {
    expect(out()).toBe(FULL);
  });

  it("money comes from the view: GST and the total are the view's, one paisa above the sum of the lines' GST", () => {
    const naive = threeLines().reduce((s, l) => s + l.gst_paise, 0);
    expect(VERSION_GST_PAISE - naive).toBe(1);
    expect(out()).toContain("Monthly total: ₹44,600 + GST ₹8,028.01 at 18% = ₹52,628.01 a month");
    expect(out()).not.toContain("₹8,028 ");
    expect(out()).not.toContain("₹52,628 ");
  });
});

describe("proposalText(): one case per rule (ux §10.1)", () => {
  it('"Hello," when there is no contact name', () => {
    expect(lineList(out({ contactName: null }))[0]).toBe("Hello,");
    expect(lineList(out({ contactName: "" }))[0]).toBe("Hello,");
  });

  it('"for you" when there is no company', () => {
    expect(lineList(out({ company: null }))[2]).toBe("Thank you for your interest in Pulsebay. Here is our proposal for you.");
    expect(lineList(out({ company: "" }))[2]).toBe("Thank you for your interest in Pulsebay. Here is our proposal for you.");
  });

  it("address, amenities, map and photos are each left out when empty (no empty labels)", () => {
    const t = out({ locations: loc(0, { address: "", amenities: [], maps_url: null, photos_url: null }) });
    expect(t).toContain("\n\nE2E Harbour Centre\nBilled by: E2E Firm One\n\n- E2E Hot Desk: 6 seats");
    expect(t).toContain("E2E Lakeside Centre\n34 Sample Road, Testville 600002\nAmenities: Parking, Pantry\nMap: https://maps.example.test/lakeside\nPhotos: https://photos.example.test/lakeside\n");
    for (const l of lineList(t)) expect(l).not.toMatch(/^(Amenities|Map|Photos|Availability|Terms):\s*$/);
  });

  it("each detail is left out on its own", () => {
    expect(out({ locations: loc(0, { address: "" }) })).toContain("E2E Harbour Centre\nAmenities: Air conditioning");
    expect(out({ locations: loc(0, { amenities: [] }) })).toContain("12 Example Street, Testville 600001\nMap: https://maps.example.test/harbour");
    expect(out({ locations: loc(0, { maps_url: null }) })).toContain("Amenities: Air conditioning, High-speed internet, Pantry\nPhotos: https://photos.example.test/harbour");
    expect(out({ locations: loc(0, { photos_url: null }) })).toContain("Map: https://maps.example.test/harbour\nBilled by: E2E Firm One\n\n- E2E Hot Desk");
  });

  it('no "Availability:" line when the note is empty, and no doubled blank line', () => {
    const t = out({ version: v({ availability_note: "" }) });
    expect(t).not.toContain("Availability:");
    expect(t).toContain(`${SPACE}\n\n${OFFER}\n\nTerms: E2E standard terms: billing is monthly in advance.`);
    expect(t).not.toContain("\n\n\n");
  });

  it('"Security deposit: None" at ₹0', () => {
    expect(out({ version: v({ deposit_paise: 0 }) })).toContain("\nSecurity deposit: None\n");
  });

  it('months print as "1 month", "2 months" and "1.5 months"', () => {
    expect(out({ version: v({ notice_months: 1 }) })).toContain("\nNotice period: 1 month\n");
    expect(out({ version: v({ notice_months: 2 }) })).toContain("\nNotice period: 2 months\n");
    expect(out({ version: v({ notice_months: 1.5 }) })).toContain("\nNotice period: 1.5 months\n");
    expect(out({ version: v({ term_months: 1 }) })).toContain("\nMinimum term: 1 month\n");
  });

  it("the minimum term is the offered term, not the tariff's minimum", () => {
    const t = out({ version: v({ term_months: 11, min_term_months: 6 }) });
    expect(t).toContain("\nMinimum term: 11 months\n");
    expect(t).not.toContain("6 months");
  });

  it("the GST rate shows only when every line shares it", () => {
    const lines: ProposalLineRow[] = threeLines();
    lines[2] = lineRow({ ...lines[2], gst_percent: 12, gst_paise: 132000 });
    expect(out({ lines })).toContain("\nMonthly total: ₹44,600 + GST ₹8,028.01 = ₹52,628.01 a month\n");
  });

  it("{date prepared} is the created date (India) for a draft and for an approved version", () => {
    // created_at 2026-12-20T20:00Z is 21 Dec 2026, 1:30 am in India
    expect(lineList(out({ version: v({ status: "draft", approval_type: null, approval_terms: {} }) }))[4]).toBe("Proposal PR-00012, version 2 · 21 Dec 2026");
    expect(lineList(out())[4]).toBe("Proposal PR-00012, version 2 · 21 Dec 2026");
  });

  it("a sent version prints its own sent date and valid-until date, not the ones passed in", () => {
    const sent = v({ status: "sent", sent_at: "2026-12-22T05:00:00+00:00", sent_by: "00000000-0000-4000-8000-000000009201",
      sent_by_name: "E2E Proposals Staff", sent_on: "2026-12-22", valid_until: "2027-01-21", followup_days: [2, 5, 10, 20],
      first_followup_on: "2026-12-24", approval_id: "00000000-0000-4000-8000-000000007201", latest_sent_version_no: 2 });
    const t = out({ version: sent, validUntil: "2027-01-20", datePrepared: "2026-12-21" });
    expect(lineList(t)[4]).toBe("Proposal PR-00012, version 2 · 22 Dec 2026");
    expect(t).toContain(spaceLine("21 Jan 2027"));
    expect(t).not.toContain("20 Jan 2027");
  });

  it("an unsent version uses the valid-until date passed in", () => {
    expect(out({ validUntil: "2027-02-05" })).toContain(spaceLine("5 Feb 2027"));
  });

  it("plain text: \\n line endings only, no emoji, and no *, #, ` or _ added", () => {
    const t = proposalText(input());
    expect(t).not.toContain("\r");
    expect(t).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(t).not.toMatch(/[*#`_]/);
  });
});

describe("proposalText(): not an offer, and who bills (11)", () => {
  // Harbour moved from Firm One to Firm Three on 22 Dec 2026
  const moved = loc(0, { location_billing_models: [firm("E2E Firm Three", "2026-12-22"), firm("E2E Firm One", "2026-04-01", "2026-12-21")] });
  const sentOn = (sent_on: string) => v({ status: "sent", sent_at: `${sent_on}T05:00:00+00:00`, sent_on, valid_until: "2027-01-21" });

  it("AC-4: with no note and no standard terms, both sentences and every firm are still there", () => {
    const t = out({ version: v({ terms_text: " ", availability_note: "" }) });
    expect(t).toContain(`${SPACE}\n\n${OFFER}\n\nE2E Proposals Staff`);
    expect(t.match(/^Billed by: .+$/gm)).toEqual(["Billed by: E2E Firm One", "Billed by: E2E Firm Two"]);
    expect(OFFER_LINE).toBe(OFFER);
  });

  it("standard terms over several lines keep every line, in order", () => {
    const lines = ["All prices are exclusive of GST.", 'The agreement with the firm named under "Billed by" applies.', "Prepared by E2E Firm One. Registered office: 1 Example Street, Testville. Email hello@example.test."];
    expect(out({ version: v({ terms_text: lines.join("\n") }) })).toContain(`\n\nTerms: ${lines.join("\n")}\n\nE2E Proposals Staff`);
  });

  it("AC-5: a version sent before a location moved to another firm names the old firm; one sent on the day of the move names the new one", () => {
    expect(out({ version: sentOn("2026-12-21"), locations: moved, billingDay: "2026-12-28" })).toContain("Billed by: E2E Firm One\n");
    expect(out({ version: sentOn("2026-12-22"), locations: moved })).toContain("Billed by: E2E Firm Three\n");
  });

  it("AC-5: an unsent version names the firm of the day it is copied, not of the day it was prepared", () => {
    expect(out({ locations: moved, datePrepared: "2026-12-20", billingDay: "2026-12-28" })).toContain("Billed by: E2E Firm Three\n");
  });

  it("AC-6: no firm before the first row, after the last one, without rows or without the location", () => {
    const l = (...rows: ReturnType<typeof firm>[]) => ({ ...LOCATIONS[0], location_billing_models: rows });
    expect(billedBy(l(firm("E2E X", "2026-12-29")), "2026-12-28")).toBeNull();
    expect(billedBy(l(firm("E2E X", "2026-04-01", "2026-12-27")), "2026-12-28")).toBeNull();
    expect(billedBy(l(firm("E2E X", "2026-04-01", "2026-12-28")), "2026-12-28")).toBe("E2E X");
    expect(billedBy(l(), "2026-12-28")).toBeNull();
    expect(billedBy(undefined, "2026-12-28")).toBeNull();
  });
});

describe("proposalText(): no internal facts (AC-U10)", () => {
  it("case 1: a below-tariff line, a request reason and a lead ref go in; none of them, nor the app's internal words, come out", () => {
    const reason = "E2E Reason Zebra Clause";
    const t = out({ version: v({ outcome_note: reason, outcome_detail: reason, discard_reason: reason }) });
    expect(t).toContain(SPACE);
    for (const word of ["tariff", "approval", "approved", "discount", "exception", "below"]) {
      expect(t.toLowerCase(), word).not.toContain(word);
    }
    expect(t).not.toContain(reason);
    expect(t).not.toContain("LD-04321");
    expect(t).not.toContain("₹4,000");
    expect(t).not.toContain("₹47,600");
  });

  it("case 2: a tariff word in the staff note prints unchanged", () => {
    const note = "E2E note: the tariff room faces the garden.";
    expect(out({ version: v({ availability_note: note }) })).toContain(`\nAvailability: ${note}\n`);
  });

  it("case 3: standard terms and amenities with internal words print unchanged", () => {
    const terms = "E2E terms: no discount after signing; approval of fit-outs in writing.";
    const t = out({ version: v({ terms_text: terms }), locations: loc(1, { amenities: ["Below-stairs storage"] }) });
    expect(t).toContain(`\nTerms: ${terms}`);
    expect(t).toContain("\nAmenities: Below-stairs storage\n");
  });
});

describe("proposalText(): no reservation wording (AC-U12, text part)", () => {
  const banned = ["reserved for you", "booked", "held for", "blocked for", "confirmed space", "your space"];

  it("with neutral free text: the space line is there and none of the reservation phrases", () => {
    const t = out().toLowerCase();
    expect(out()).toContain(SPACE);
    for (const phrase of banned) expect(t, phrase).not.toContain(phrase);
  });

  it('staff free text is printed as written, even with "booked" in it', () => {
    const note = "E2E note: the meeting room is booked most mornings.";
    expect(out({ version: v({ availability_note: note }) })).toContain(`\nAvailability: ${note}\n`);
  });
});
