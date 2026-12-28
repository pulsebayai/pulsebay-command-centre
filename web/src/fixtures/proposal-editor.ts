// A made-up catalogue, lead and saved drafts for the builder page tests (spec 05 State map "Builder lines (§4.2)",
// "Builder summary and page (§4.3–§4.7)", "Page states (§6.4)"; plan 05 step 4a). Tester-owned. Every name, amount
// and address is made up; people come from signed-in.tsx (@example.test). It imports only types from app code (and
// the existing fixtures), so it never changes why a red test fails to load.
//
// The catalogue (as proposal_price_list serves it, today's tariff):
//   E2E Harbour Centre (sort 1)  E2E Hot Desk       ₹4,000 per seat,  18% GST, 2 months' deposit, notice 2, min term 6, min 1
//                                E2E Private Cabin  ₹12,600 per cabin, 18% GST, 2 months' deposit, notice 1, min term 12, min 1
//                                E2E Dedicated Desk ₹5,500 per desk,  18% GST, ₹10,000 fixed per desk, notice 1, min term 3, min 5
//   E2E Lakeside Centre (sort 2) E2E Hot Desk       ₹4,500 per seat,  18% GST, 2 months' deposit, notice 2, min term 6, min 1
//                                E2E Meeting Suite  ₹20,000 per office, 12% GST, no deposit, notice 1, min term 1, min 1
//   E2E Garden Court (sort 3)    active, no long-term prices (S-LN-NO-SERVICES)
//   E2E Old Mill (sort 4)        inactive, never listed
// The lead: E2E Proposals Contact of E2E Proposals Test Co (LD-06401), 6 seats of E2E Hot Desk at Harbour for 11 months.
import type { Lead } from "../staff/leads/data";
import type { Location, Service } from "../staff/settings/data";
import type { PriceListRow, ProposalLineRow, ProposalLocation, ProposalVersionRow } from "../staff/proposals/data";
import { lineRow, versionRow } from "./proposals";
import { STAFF, SUPER_B, approvalRow, leadRow, uid } from "./signed-in";

export const ED_LEAD = uid(6400);
export const HARBOUR = uid(6401);
export const LAKESIDE = uid(6402);
export const GARDEN = uid(6403);
export const OLD_MILL = uid(6404);
export const T_HD_H = uid(6411);
export const T_PC_H = uid(6412);
export const T_DD_H = uid(6413);
export const T_HD_L = uid(6414);
export const T_MS_L = uid(6415);
export const P = uid(6421);
export const NEW_P = uid(6422);
export const V1 = uid(6431);
export const V2 = uid(6432);
export const NEW_V = uid(6433);
export const REQ1 = uid(6441);

/** Version updated_at as PostgREST returns it: microseconds and offset, sent back byte for byte (p_seen_at) */
export const SEEN_AT = "2026-12-21T04:05:06.123456+00:00";

type BilledLocation = Location & Pick<ProposalLocation, "location_billing_models">;
const location = (id: string, code: string, name: string, sort: number, active = true): BilledLocation => ({
  id, code, name, active, sort, address: `${sort} Example Street, Testville 60000${sort}`, maps_url: null, photos_url: null,
  manager_name: "", manager_phone: "", amenities: [],
  location_billing_models: [{ effective_from: "2026-04-01", effective_to: null, operating_entities: { legal_name: "E2E Firm One" } }],
});
export const LOCATION_ROWS: BilledLocation[] = [
  location(HARBOUR, "E2E-HB", "E2E Harbour Centre", 1),
  location(LAKESIDE, "E2E-LS", "E2E Lakeside Centre", 2),
  location(GARDEN, "E2E-GC", "E2E Garden Court", 3),
  location(OLD_MILL, "E2E-OM", "E2E Old Mill", 4, false),
];

const service = (code: string, name: string, sort: number, price_basis: Service["price_basis"], term: Service["term"] = "long"): Service => ({
  code, name, term, price_basis, existing_clients_only: false, description: "", sort, active: true,
});
export const SERVICE_ROWS: Service[] = [
  service("E2E-HD", "E2E Hot Desk", 1, "per_seat"),
  service("E2E-PC", "E2E Private Cabin", 2, "per_cabin"),
  service("E2E-DD", "E2E Dedicated Desk", 3, "per_desk"),
  service("E2E-MS", "E2E Meeting Suite", 4, "per_office"),
  service("E2E-DAY", "E2E Day Pass", 5, "per_seat", "short"),
];

function price(over: Partial<PriceListRow>): PriceListRow {
  return {
    location_id: HARBOUR, location_code: "E2E-HB", location_name: "E2E Harbour Centre", location_sort: 1,
    service_code: "E2E-HD", service_name: "E2E Hot Desk", service_sort: 1, per: "seat",
    tariff_id: T_HD_H, location_price: false, price_paise: 400000, gst_percent: 18, deposit_kind: "months",
    deposit_months: 2, deposit_paise: null, notice_months: 2, min_commitment_months: 6, min_quantity: 1,
    capacity_note: "E2E note: up to 40 seats", effective_from: "2026-04-01", effective_to: null,
    ...over,
  };
}
/** Today's prices, ordered by location_sort then service_sort (as usePriceList asks) */
export function priceList(): PriceListRow[] {
  return [
    price({}),
    price({ service_code: "E2E-PC", service_name: "E2E Private Cabin", service_sort: 2, per: "cabin", tariff_id: T_PC_H,
      price_paise: 1260000, notice_months: 1, min_commitment_months: 12, capacity_note: "" }),
    price({ service_code: "E2E-DD", service_name: "E2E Dedicated Desk", service_sort: 3, per: "desk", tariff_id: T_DD_H,
      price_paise: 550000, deposit_kind: "fixed", deposit_months: null, deposit_paise: 1000000, notice_months: 1,
      min_commitment_months: 3, min_quantity: 5, capacity_note: "" }),
    price({ location_id: LAKESIDE, location_code: "E2E-LS", location_name: "E2E Lakeside Centre", location_sort: 2,
      tariff_id: T_HD_L, location_price: true, price_paise: 450000, capacity_note: "" }),
    price({ location_id: LAKESIDE, location_code: "E2E-LS", location_name: "E2E Lakeside Centre", location_sort: 2,
      service_code: "E2E-MS", service_name: "E2E Meeting Suite", service_sort: 4, per: "office", tariff_id: T_MS_L,
      price_paise: 2000000, gst_percent: 12, deposit_kind: "none", deposit_months: null, deposit_paise: null,
      notice_months: 1, min_commitment_months: 1, capacity_note: "" }),
  ];
}

/** The tariffs table rows behind the price list (id, date, note), for reads by tariff_id */
export const tariffRows = () => priceList().map((r) => ({
  id: r.tariff_id, service_code: r.service_code, location_id: r.location_price ? r.location_id : null, unit: "month",
  price_paise: r.price_paise, gst_percent: r.gst_percent, deposit_kind: r.deposit_kind, deposit_months: r.deposit_months,
  deposit_paise: r.deposit_paise, notice_months: r.notice_months, min_commitment_months: r.min_commitment_months,
  min_quantity: r.min_quantity, capacity_note: r.capacity_note, effective_from: r.effective_from, effective_to: null,
  reason: "E2E tariff", created_at: "2026-03-20T05:00:00+00:00",
}));

export const TERMS = "E2E standard terms: billing is monthly in advance.";
export const SETTINGS_ROWS = [
  { key: "proposal_terms", value: TERMS },
  { key: "proposal_validity_days", value: 30 },
  { key: "followup_days_after_proposal", value: [2, 5, 10, 20] },
];

/** The open lead (lead_overview row, every column): 6 seats of E2E Hot Desk at Harbour for 11 months, owned by STAFF */
export function edLead(over: Partial<Lead> = {}): Lead {
  return leadRow({
    id: ED_LEAD, ref: "LD-06401", contact_name: "E2E Proposals Contact", company: "E2E Proposals Test Co",
    email: "proposals-contact@example.test", service_codes: ["E2E-HD"], seats: 6, location_ids: [HARBOUR],
    duration_months: 11, availability_note: "", close_or_extend: false, unanswered_attempts: 0, attempts: 1,
    owner_id: STAFF.user_id, owner_name: STAFF.full_name, stage: "requirement_understood",
    ...over,
  });
}

/** Line 1 of a saved draft: 6 E2E Hot Desk seats at Harbour, at tariff (₹4,000) */
export function edLine(over: Partial<ProposalLineRow> = {}): ProposalLineRow {
  return lineRow({
    id: uid(6451), version_id: V1, position: 1, service_code: "E2E-HD", location_id: HARBOUR, tariff_id: T_HD_H,
    service_name: "E2E Hot Desk", location_name: "E2E Harbour Centre", per: "seat", quantity: 6,
    tariff_paise: 400000, price_paise: 400000, gst_percent: 18, deposit_months: 2, tariff_deposit_paise: 4800000,
    notice_months: 2, min_commitment_months: 6, min_quantity: 1,
    ...over,
  });
}

/** Version 1 of PR-00041 on the lead: a saved draft at tariff, current, nothing asked */
export function edDraft(over: Partial<ProposalVersionRow> = {}): ProposalVersionRow {
  return versionRow({
    id: V1, proposal_id: P, ref: "PR-00041", lead_id: ED_LEAD, version_no: 1, current_version_no: 1, is_current: true,
    created_by: STAFF.user_id, prepared_by_name: STAFF.full_name, updated_by: STAFF.user_id, updated_by_name: STAFF.full_name,
    created_at: "2026-12-20T05:00:00+00:00", updated_at: SEEN_AT,
    deposit_paise: 4800000, notice_months: 2, term_months: 11, availability_note: "E2E note: two desks by the window.",
    terms_text: TERMS, tariff_deposit_paise: 4800000, tariff_notice_months: 2, min_term_months: 6,
    status: "draft", send_blocker: null, approval_type: null, approval_terms: {}, needs_approval: false, frozen_at: null,
    request_id: null, request_decision: null, applicable_approval_id: null, carried_approval_id: null,
    latest_sent_version_no: null, later_sent_version_no: null,
    line_count: 1, monthly_paise: 2400000, tariff_monthly_paise: 2400000, gst_paise: 432000, total_paise: 2832000,
    lead_ref: "LD-06401", lead_contact_name: "E2E Proposals Contact", lead_company: "E2E Proposals Test Co",
    lead_stage: "requirement_understood", lead_owner_id: STAFF.user_id,
    ...over,
  });
}

/** Version 1's price-exception request, approved by SUPER_B (approval_overview row) */
export function approvedV1Request() {
  return approvalRow(41, {
    id: REQ1, type: "price_exception", lead_id: ED_LEAD, target_type: "proposal_version", target_id: P, target_version: 1,
    extend_until: null, terms: {}, reason: "E2E reason: a two-year commitment", requested_at: "2026-12-18T05:00:00+00:00",
    decision: "approved", status: "approved", decided_by: SUPER_B.user_id, decider_name: SUPER_B.full_name,
    decided_at: "2026-12-19T06:30:00+00:00", decision_reason: "E2E decision: fine for two years",
    lead_ref: "LD-06401", lead_contact_name: "E2E Proposals Contact", lead_company: "E2E Proposals Test Co",
    waiting_working_days: null, decision_working_days: 1,
  });
}

/** Version 2, a draft carrying version 1's approval (status approved, unfrozen; D-B), 6 seats at ₹3,500.
 *  Version 1 is replaced (sent nothing; its approval carried over). */
export function carriedPair(): { v1: ProposalVersionRow; v2: ProposalVersionRow; lines: ProposalLineRow[] } {
  const below = { approval_type: "price_exception" as const, needs_approval: true, monthly_paise: 2100000,
    tariff_monthly_paise: 2400000, gst_paise: 378000, total_paise: 2478000, deposit_paise: 4200000, tariff_deposit_paise: 4200000 };
  const v1 = edDraft({ ...below, status: "replaced", frozen_at: "2026-12-18T05:00:00+00:00", current_version_no: 2,
    is_current: false, request_id: REQ1, request_decision: "approved", applicable_approval_id: REQ1 });
  const v2 = edDraft({ ...below, id: V2, version_no: 2, current_version_no: 2, status: "approved",
    carried_approval_id: REQ1, applicable_approval_id: REQ1, created_at: "2026-12-20T06:00:00+00:00" });
  const lines = [edLine({ id: uid(6452), version_id: V2, price_paise: 350000 }), edLine({ id: uid(6453), version_id: V1, price_paise: 350000 })];
  return { v1, v2, lines };
}
