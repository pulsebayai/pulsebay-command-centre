// Made-up versions and approval requests for the proposal page's read-only view, status panels, send panel and
// copy, and for the printable page (spec 05 State map rows "Proposal page panels (§6.2)", "05a interim (ux §15)",
// "Send panel (§6.3)", "Printable page (§10.2)"; plan 05 step 5a). Tester-owned. Every name, amount, note and URL
// is made up; people come from signed-in.tsx (@example.test). Built on fixtures/proposal-editor.ts (PR-00041 on
// LD-06401, the same catalogue). It imports only types from app code, so it never changes why a red test fails.
//
// Each builder returns version 1 of PR-00041 (current, the lead open) in one state, with the matching
// send_blocker, as proposal_version_overview would work it out. Requests are approval_overview rows for REQ1.
// Dates relative to today come from `day(n)` (today in India + n days), worked out here without app code.
import type { Lead } from "../staff/leads/data";
import type { ProposalLineRow, ProposalLocation, ProposalVersionRow } from "../staff/proposals/data";
import { HARBOUR, LOCATION_ROWS, REQ1, V2, edDraft, edLead, edLine, approvedV1Request, priceList, tariffRows } from "./proposal-editor";
import { STAFF, uid } from "./signed-in";
import type { FakeRow } from "./postgrest";

/** Today in India (YYYY-MM-DD) plus `n` days; independent of the app's own date helpers */
export function day(n = 0): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const d = new Date(today + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The stored standard terms on the versions here: not the Settings text, so the page must show what was stored */
export const STORED_TERMS = "E2E stored terms: billing is quarterly in advance.";
export const NOTE = "E2E note: two desks by the window.";

/** Settings for the page: 21 validity days (not 30), so a fixed 30 in code shows up; escalation after 5 working days */
export const PAGE_SETTINGS = [
  { key: "proposal_terms", value: "E2E standard terms: billing is monthly in advance." },
  { key: "proposal_validity_days", value: 21 },
  { key: "followup_days_after_proposal", value: [2, 5, 10, 20] },
  { key: "escalation_working_days", value: 5 },
];

export const LOST_REASONS = [{ list: "lost_reason", code: "plans_changed", label: "E2E Plans changed", needs_detail: false, detail_hint: "", sort: 1, active: true }];

/** Harbour with made-up amenities and full links (the copy text and the printable page print them) */
export const RICH_LOCATIONS = LOCATION_ROWS.map((l) => (l.id === HARBOUR ? {
  ...l, amenities: ["E2E Air conditioning", "E2E Pantry"],
  maps_url: "https://maps.example.test/e2e-harbour", photos_url: "https://photos.example.test/e2e-harbour",
} : l));
/** RICH_LOCATIONS as useProposalLocations returns them */
export const RICH_PROPOSAL_LOCATIONS: ProposalLocation[] = RICH_LOCATIONS.map((l) => ({
  id: l.id, name: l.name, address: l.address, amenities: l.amenities, maps_url: l.maps_url, photos_url: l.photos_url, location_billing_models: l.location_billing_models,
}));

/** The price exception on the versions below: 6 E2E Hot Desk seats at ₹3,500 against ₹4,000 */
export const BELOW_TERMS = { lines: [
  { service: "E2E Hot Desk", location: "E2E Harbour Centre", per: "seat", period: "month", quantity: 6, tariff_paise: 400000, requested_paise: 350000 },
] };
const BELOW = {
  approval_type: "price_exception" as const, approval_terms: BELOW_TERMS, needs_approval: true,
  monthly_paise: 2100000, tariff_monthly_paise: 2400000, gst_paise: 378000, total_paise: 2478000,
  deposit_paise: 4200000, tariff_deposit_paise: 4200000,
};

/** Line 1 at ₹3,500 (below the ₹4,000 tariff) */
export const belowLine = (over: Partial<ProposalLineRow> = {}) => edLine({ price_paise: 350000, tariff_deposit_paise: 4200000, ...over });

/** Version 1 with the made-up note and the stored terms */
const v = (over: Partial<ProposalVersionRow>) => edDraft({ availability_note: NOTE, terms_text: STORED_TERMS, ...over });

/** A draft at tariff, nothing to approve (S-P-DRAFT-AT-TARIFF) */
export const draftAtTariff = (over: Partial<ProposalVersionRow> = {}) => v(over);

/** A draft below tariff, not asked yet (S-P-DRAFT-NEEDS-APPROVAL) */
export const draftNeedsApproval = (over: Partial<ProposalVersionRow> = {}) =>
  v({ ...BELOW, send_blocker: "approval_needed", ...over });

/** Approved and frozen, not sent (S-P-APPROVED) */
export const approvedFrozen = (over: Partial<ProposalVersionRow> = {}) => v({
  ...BELOW, status: "approved", frozen_at: "2026-12-18T05:00:00+00:00", request_id: REQ1, request_decision: "approved",
  applicable_approval_id: REQ1, ...over,
});

/** Waiting for a decision (S-P-WAITING) */
export const waitingVersion = (over: Partial<ProposalVersionRow> = {}) => v({
  ...BELOW, status: "waiting", send_blocker: "waiting", frozen_at: "2026-12-18T05:00:00+00:00", request_id: REQ1, ...over,
});

/** Rejected (S-P-REJECTED) */
export const rejectedVersion = (over: Partial<ProposalVersionRow> = {}) => v({
  ...BELOW, status: "rejected", send_blocker: "approval_needed", frozen_at: "2026-12-18T05:00:00+00:00", request_id: REQ1,
  request_decision: "rejected", ...over,
});

/** The request withdrawn (S-P-WITHDRAWN) */
export const withdrawnVersion = (over: Partial<ProposalVersionRow> = {}) => v({
  ...BELOW, status: "withdrawn", send_blocker: "approval_needed", frozen_at: "2026-12-18T05:00:00+00:00", request_id: REQ1,
  request_decision: "withdrawn", ...over,
});

/** The request closed because the lead was lost (S-P-NO-LONGER-NEEDED); `reopened` = the lead is open again */
export const closedVersion = (reopened: boolean, over: Partial<ProposalVersionRow> = {}) => v({
  ...BELOW, status: "closed", send_blocker: reopened ? "approval_needed" : "lead_closed", frozen_at: "2026-12-18T05:00:00+00:00",
  request_id: REQ1, request_decision: "no_longer_needed", lead_stage: reopened ? "in_discussion" : "lost", ...over,
});

/** Its own approval cancelled before sending (S-P-VOIDED; fixture-only in 05a) */
export const voidedVersion = (over: Partial<ProposalVersionRow> = {}) => v({
  ...BELOW, status: "voided", send_blocker: "approval_needed", frozen_at: "2026-12-18T05:00:00+00:00", request_id: REQ1,
  request_decision: "approved", applicable_approval_id: null, ...over,
});

/** Sent at tariff on `sentOn`, valid until `validUntil`; its plan days are its own (3, 7, 12, 25), not the setting's */
export const sentVersion = (sentOn: string, validUntil: string, over: Partial<ProposalVersionRow> = {}) => v({
  status: "sent", send_blocker: "sent", frozen_at: `${sentOn}T05:00:00+00:00`, sent_at: `${sentOn}T05:00:00+00:00`,
  sent_by: STAFF.user_id, sent_by_name: STAFF.full_name, sent_on: sentOn, valid_until: validUntil,
  followup_days: [3, 7, 12, 25], latest_sent_version_no: 1, ...over,
});

/** Sent, then past its valid-until date with no outcome (S-P-EXPIRED) */
export const expiredVersion = (over: Partial<ProposalVersionRow> = {}) =>
  sentVersion(day(-40), day(-10), { status: "expired", ...over });

/** Accepted on 21 Dec 2026 (S-P-ACCEPTED-INTERIM; fixture-only in 05a) */
export const acceptedVersion = (over: Partial<ProposalVersionRow> = {}) => sentVersion(day(-10), day(20), {
  status: "accepted", outcome: "accepted", outcome_at: "2026-12-21T09:00:00+00:00", outcome_by: STAFF.user_id,
  outcome_by_name: STAFF.full_name, outcome_note: "E2E note: they liked the window desks", ...over,
});

/** Declined on 21 Dec 2026, "E2E Plans changed" with a detail (S-P-DECLINED-INTERIM; fixture-only in 05a) */
export const declinedVersion = (over: Partial<ProposalVersionRow> = {}) => sentVersion(day(-10), day(20), {
  status: "declined", outcome: "declined", outcome_at: "2026-12-21T09:00:00+00:00", outcome_by: STAFF.user_id,
  outcome_by_name: STAFF.full_name, outcome_reason: "plans_changed", outcome_detail: "E2E detail: moving to another city",
  outcome_note: "E2E note: maybe next year", ...over,
});

/** Discarded on 21 Dec 2026 by STAFF (S-P-DISCARDED) */
export const discardedVersion = (over: Partial<ProposalVersionRow> = {}) => v({
  status: "discarded", send_blocker: "discarded", frozen_at: "2026-12-21T09:00:00+00:00", discarded_at: "2026-12-21T09:00:00+00:00",
  discarded_by: STAFF.user_id, discard_reason: "E2E reason: the client went quiet", ...over,
});

/** Version 1 replaced by version 2 (a draft, current) (S-P-REPLACED); `v1` overrides version 1 */
export function replacedPair(v1: Partial<ProposalVersionRow> = {}, v2: Partial<ProposalVersionRow> = {}) {
  return [
    v({ status: "replaced", send_blocker: "not_current", frozen_at: "2026-12-19T05:00:00+00:00", current_version_no: 2,
      is_current: false, ...v1 }),
    v({ id: V2, version_no: 2, current_version_no: 2, created_at: "2026-12-20T06:00:00+00:00", ...v2 }),
  ];
}

// ── approval_overview rows for REQ1 (version 1's price exception, asked by STAFF on 18 Dec 2026, 10:30 am) ──
const REQUESTED = { requested_by: STAFF.user_id, requester_name: STAFF.full_name, requested_at: "2026-12-18T05:00:00+00:00" };
export const DECIDED_AT = "2026-12-19T06:30:00+00:00";

export const approvedReq = (over: Partial<FakeRow> = {}): FakeRow => ({ ...approvedV1Request(), terms: BELOW_TERMS, ...REQUESTED, ...over });

export const waitingReq = (over: Partial<FakeRow> = {}): FakeRow => approvedReq({
  decision: null, status: "waiting", decided_by: null, decider_name: null, decided_at: null, decision_reason: null,
  waiting_working_days: 2, overdue: false, decision_working_days: null, ...over,
});

export const rejectedReq = (over: Partial<FakeRow> = {}): FakeRow => approvedReq({
  decision: "rejected", status: "rejected", decision_reason: "E2E decision: too far below for one year", ...over,
});

export const withdrawnReq = (over: Partial<FakeRow> = {}): FakeRow => approvedReq({
  decision: "withdrawn", status: "withdrawn", decided_by: STAFF.user_id, decider_name: STAFF.full_name,
  decision_reason: "E2E withdraw: the client asked for a cabin instead", ...over,
});

export const closedReq = (because: "won" | "lost", over: Partial<FakeRow> = {}): FakeRow => approvedReq({
  decision: "no_longer_needed", status: "no_longer_needed", decided_by: null, decider_name: null,
  decision_reason: because === "won" ? "The lead was won" : "The lead was lost", closed_because: because, ...over,
});

export const voidedReq = (over: Partial<FakeRow> = {}): FakeRow => approvedReq({
  status: "voided", voided_at: "2026-12-20T09:15:00+00:00", void_reason: "E2E void: the terms were changed", ...over,
});

/** The lead, lost on 20 Dec 2026 (closed) */
export const lostLead = (over: Partial<Lead> = {}) => edLead({
  stage: "lost", is_open: false, lost_reason: "plans_changed", closed_at: "2026-12-20T05:00:00+00:00", next_followup: null, ...over,
});

// ── S-SEND-BLOCKED: today's tariff (proposal_price_list) and the lines that trip each blocker ──
export const T_HD_H_NEW = uid(6416);
/** Hot Desk at Harbour re-priced: today's tariff is a new version from 15 Dec 2026 */
export const repricedList = () => priceList().map((r) => (r.tariff_id === priceList()[0].tariff_id
  ? { ...r, tariff_id: T_HD_H_NEW, price_paise: 420000, effective_from: "2026-12-15" } : r));
export const repricedTariffs = () => [
  ...tariffRows(),
  { ...tariffRows()[0], id: T_HD_H_NEW, price_paise: 420000, effective_from: "2026-12-15" },
];

/** Version 1 sent on day(-10) (valid until day(11)), then replaced by version 2, a draft, current (S-P-REPLACED after
 *  sending; designer 2026-12-22 point 3). `v1` and `v2` override each version. */
export function replacedAfterSent(v1: Partial<ProposalVersionRow> = {}, v2: Partial<ProposalVersionRow> = {}) {
  return replacedPair({
    sent_at: `${day(-10)}T05:00:00+00:00`, sent_by: STAFF.user_id, sent_by_name: STAFF.full_name, sent_on: day(-10),
    valid_until: day(11), followup_days: [3, 7, 12, 25], latest_sent_version_no: 1, ...v1,
  }, { latest_sent_version_no: 1, ...v2 });
}

/** Version 1 sent on day(-10) and then accepted while version 2, a draft at tariff, is current (spec 05 T13, "FR-1
 *  amendment I1"): the view gives version 1 `accepted/sent` and version 2 `draft/accepted`. Version 2 can't be saved,
 *  asked for or sent; only discarded. Red by `npm run typecheck` until SendBlocker gains "accepted". */
export function acceptedWithLaterDraft() {
  return replacedAfterSent({
    status: "accepted", send_blocker: "sent", outcome: "accepted", outcome_at: "2026-12-21T09:00:00+00:00", outcome_by: STAFF.user_id,
    outcome_by_name: STAFF.full_name, outcome_note: "E2E note: they liked the window desks",
  }, { send_blocker: "accepted" });
}
