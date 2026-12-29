// Made-up rows for the customer tests (14). Tester-owned; names say E2E, addresses are @example.test, and the
// tax numbers follow the format with obviously invented letters.
import type { FakeRow } from "./postgrest";
import { STAFF, uid } from "./signed-in";

export const CUST = uid(14001);
export const ENT = uid(14101);
export const MAIN = uid(14201);
export const ALPHA = { id: uid(14301), code: "CUA", name: "E2E Alpha", active: true, sort: 1 };
export const BETA = { id: uid(14302), code: "CUB", name: "E2E Beta", active: true, sort: 2 };
export const SHUT = { id: uid(14303), code: "CUX", name: "E2E Shut", active: false, sort: 3 };
export const LOCATIONS = [ALPHA, BETA, SHUT] as unknown as FakeRow[];

/** A customer_overview row (every column): provisional, owned by STAFF, at Alpha */
export function customerRow(over: Partial<FakeRow> = {}): FakeRow {
  return {
    id: CUST, customer_no: null, name: "E2E Zeta Works", owner_id: STAFF.user_id, source_lead_id: null, closed_at: null, closed_by: null, closed_reason: null,
    created_by: STAFF.user_id, created_at: "2026-12-29T05:00:00+00:00", updated_at: "2026-12-29T05:00:00+00:00",
    state: "provisional", owner_name: STAFF.full_name, entity_id: ENT, company_type: null, legal_name: "", trade_name: "E2E Zeta Works",
    contact_id: MAIN, contact_name: "E2E Zeta Person", contact_mobile: "+91 91111 00001", contact_email: "zeta@example.test",
    location_ids: [ALPHA.id], location_names: [ALPHA.name], search_text: "E2E Zeta Works E2E Zeta Person +91 91111 00001 zeta@example.test",
    ...over,
  };
}

/** A legal_entities row: the main entity, with nothing filled in but the trade name */
export function entityRow(over: Partial<FakeRow> = {}): FakeRow {
  return {
    id: ENT, customer_id: CUST, is_main: true, company_type: null, legal_name: "", trade_name: "E2E Zeta Works", intended_form: null, proposed_name: "",
    registration_no: null, pan: null, gstin: null, udyam: null, registered_address: "", billing_same: true, billing_address: "",
    created_by: STAFF.user_id, created_at: "2026-12-29T05:00:00+00:00", updated_at: "2026-12-29T05:00:00+00:00", ...over,
  };
}

/** A customer_contacts row: the main contact */
export function contactRow(over: Partial<FakeRow> = {}): FakeRow {
  return {
    id: MAIN, customer_id: CUST, entity_id: null, name: "E2E Zeta Person", designation: "Director", mobile: "+91 91111 00001", whatsapp: "", email: "zeta@example.test",
    roles: ["spoc"], left_on: null, left_note: "", created_by: STAFF.user_id, created_at: "2026-12-29T05:00:00+00:00", updated_at: "2026-12-29T05:00:00+00:00", ...over,
  };
}

/** A document_overview row (every column): a GST certificate waiting for review, added by STAFF */
export function documentRow(n: number, over: Partial<FakeRow> = {}): FakeRow {
  return {
    id: uid(16000 + n), customer_id: CUST, entity_id: ENT, area: "company", kind: "gst", series_id: uid(16000 + n), version_no: 1, replaces: null, state: "review",
    file_name: `E2E file ${n}.pdf`, content_type: "application/pdf", size_bytes: 1_300_000, created_by: STAFF.user_id, created_at: "2026-12-29T05:00:00+00:00", added_by_name: STAFF.full_name,
    decided_at: null, decided_by_name: null, reject_reason: null, is_latest: true, ...over,
  };
}
