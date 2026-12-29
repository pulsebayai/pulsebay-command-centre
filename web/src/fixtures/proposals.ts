// Made-up proposal rows for unit tests (spec 05 "Detail: unit tests", Seams; plan 05 step 2a).
// Tester-owned. Every name, address, URL and amount is made up; people use @example.test addresses.
// Type-only imports, so this file never changes why a red test fails to load.
//
// versionRow(): one proposal_version_overview row with every column (an approved, unsent version 2 of
// PR-00012, two locations, three lines, one below tariff). lineRow(): one proposal_lines row with every
// column. priceListRow(): one proposal_price_list row. LOCATIONS: the two locations' copy-text details.
// Totals follow the database (monthly_paise = price × quantity; gst_paise rounded per line), except
// VERSION_GST_PAISE, which is one paisa above the sum of the lines' GST on purpose: the copy text must
// print the view's money, never a client-side sum.
import type { PriceListRow, ProposalLineRow, ProposalLocation, ProposalVersionRow } from "../staff/proposals/data";

export const pid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const STAFF_ID = pid(9201);
export const SUPER_ID = pid(9202);
export const LEAD = pid(5201);
export const PROPOSAL = pid(6201);
export const VERSION = pid(6202);
export const HARBOUR = pid(3201);
export const LAKESIDE = pid(3202);
export const T_HOT = pid(4201);
export const T_CABIN = pid(4202);
export const T_DESK = pid(4203);
export const REQUEST = pid(7201);

/** A billing row of a location, as useProposalLocations returns it */
export const firm = (legal_name: string, effective_from = "2026-04-01", effective_to: string | null = null) =>
  ({ effective_from, effective_to, operating_entities: { legal_name } });

/** The two made-up locations, as useProposalLocations returns them */
export const LOCATIONS: ProposalLocation[] = [
  { id: HARBOUR, name: "E2E Harbour Centre", address: "12 Example Street, Testville 600001",
    amenities: ["Air conditioning", "High-speed internet", "Pantry"],
    maps_url: "https://maps.example.test/harbour", photos_url: "https://photos.example.test/harbour", location_billing_models: [firm("E2E Firm One")] },
  { id: LAKESIDE, name: "E2E Lakeside Centre", address: "34 Sample Road, Testville 600002",
    amenities: ["Parking", "Pantry"],
    maps_url: "https://maps.example.test/lakeside", photos_url: "https://photos.example.test/lakeside", location_billing_models: [firm("E2E Firm Two")] },
];

const gst = (monthly: number, pct: number) => Math.round((monthly * pct) / 100);

/** One proposal_lines row (every column). Defaults: line 1, 6 hot desks at Harbour, ₹3,500 against a ₹4,000 tariff. */
export function lineRow(over: Partial<ProposalLineRow> = {}): ProposalLineRow {
  const base = {
    id: pid(8201), version_id: VERSION, position: 1, service_code: "E2E-HD", location_id: HARBOUR, tariff_id: T_HOT,
    service_name: "E2E Hot Desk", location_name: "E2E Harbour Centre", per: "seat", period: "month",
    quantity: 6, tariff_paise: 400000, price_paise: 350000, gst_percent: 18, deposit_months: 2,
    tariff_deposit_paise: 4200000, notice_months: 2, min_commitment_months: 6, min_quantity: 1,
    ...over,
  };
  return {
    monthly_paise: base.price_paise * base.quantity,
    tariff_monthly_paise: base.tariff_paise * base.quantity,
    gst_paise: gst(base.price_paise * base.quantity, base.gst_percent),
    ...base,
    ...over,
  } as ProposalLineRow;
}

/** The fixture's three lines: two at Harbour (one below tariff), one at Lakeside */
export function threeLines(): ProposalLineRow[] {
  return [
    lineRow(),
    lineRow({ id: pid(8202), position: 2, service_code: "E2E-PC", tariff_id: T_CABIN, service_name: "E2E Private Cabin",
      per: "cabin", quantity: 1, tariff_paise: 1260000, price_paise: 1260000, tariff_deposit_paise: 2520000 }),
    lineRow({ id: pid(8203), position: 3, service_code: "E2E-DD", location_id: LAKESIDE, tariff_id: T_DESK,
      service_name: "E2E Dedicated Desk", location_name: "E2E Lakeside Centre", per: "desk", quantity: 2,
      tariff_paise: 550000, price_paise: 550000, tariff_deposit_paise: 2200000 }),
  ];
}

/** Σ monthly of threeLines(): ₹21,000 + ₹12,600 + ₹11,000 = ₹44,600 */
export const VERSION_MONTHLY_PAISE = 4460000;
/** Σ of the lines' GST is 802,800 paise (₹8,028); the view's figure is one paisa more */
export const VERSION_GST_PAISE = 802801;
export const VERSION_TOTAL_PAISE = VERSION_MONTHLY_PAISE + VERSION_GST_PAISE;

/** One proposal_version_overview row (every column): version 2 of PR-00012, approved, not sent yet */
export function versionRow(over: Partial<ProposalVersionRow> = {}): ProposalVersionRow {
  return {
    id: VERSION, proposal_id: PROPOSAL, ref: "PR-00012", lead_id: LEAD, version_no: 2,
    created_by: STAFF_ID, created_at: "2026-12-20T20:00:00+00:00", prepared_by_name: "E2E Proposals Staff",
    deposit_paise: 8920000, notice_months: 2, term_months: 11, availability_note: "Two cabins face the garden.",
    terms_text: "E2E standard terms: billing is monthly in advance.",
    tariff_deposit_paise: 8920000, tariff_notice_months: 2, min_term_months: 6,
    approval_type: "price_exception",
    approval_terms: { lines: [
      { service: "E2E Hot Desk", location: "E2E Harbour Centre", per: "seat", period: "month", quantity: 6, tariff_paise: 400000, requested_paise: 350000 },
      { service: "E2E Private Cabin", location: "E2E Harbour Centre", per: "cabin", period: "month", quantity: 1, tariff_paise: 1260000, requested_paise: 1260000 },
      { service: "E2E Dedicated Desk", location: "E2E Lakeside Centre", per: "desk", period: "month", quantity: 2, tariff_paise: 550000, requested_paise: 550000 },
    ] },
    carried_approval_id: null, updated_by: STAFF_ID, updated_by_name: "E2E Proposals Staff",
    updated_at: "2026-12-21T04:05:06.123456+00:00",
    frozen_at: "2026-12-21T04:10:00+00:00", sent_at: null, sent_by: null, sent_by_name: null, sent_on: null, valid_until: null,
    followup_days: null, first_followup_on: null, approval_id: null,
    outcome: null, outcome_at: null, outcome_by: null, outcome_by_name: null, outcome_reason: null, outcome_detail: null, outcome_note: null,
    discarded_at: null, discarded_by: null, discard_reason: null,
    line_count: 3, monthly_paise: VERSION_MONTHLY_PAISE, tariff_monthly_paise: 4760000, gst_paise: VERSION_GST_PAISE,
    total_paise: VERSION_TOTAL_PAISE,
    lead_ref: "LD-04321", lead_contact_name: "E2E Proposal Contact", lead_company: "E2E Proposal Test Co", lead_stage: "in_discussion",
    lead_owner_id: STAFF_ID,
    current_version_no: 2, is_current: true, latest_sent_version_no: null, later_sent_version_no: null,
    request_id: REQUEST, request_decision: "approved", applicable_approval_id: REQUEST, needs_approval: true,
    status: "approved", send_blocker: null,
    ...over,
  } as ProposalVersionRow;
}

/** One proposal_price_list row (every column): today's hot-desk price at Harbour */
export function priceListRow(over: Partial<PriceListRow> = {}): PriceListRow {
  return {
    location_id: HARBOUR, location_code: "E2E-HB", location_name: "E2E Harbour Centre", location_sort: 1,
    service_code: "E2E-HD", service_name: "E2E Hot Desk", service_sort: 1, per: "seat",
    tariff_id: T_HOT, location_price: false, price_paise: 400000, gst_percent: 18, deposit_kind: "months",
    deposit_months: 2, deposit_paise: null, notice_months: 2, min_commitment_months: 6, min_quantity: 1,
    capacity_note: "E2E note: up to 40 seats", effective_from: "2026-04-01", effective_to: null,
    ...over,
  } as PriceListRow;
}
