// Helpers for the proposal journeys: spec 05 Test strategy, "Detail: e2e", and decision 1 (T7, the spec-local
// proposal scope); plan 05 step 7a. Tester-owned.
//
// - Leads: run-tagged ("E2E Test Co <run id> <suffix>"), made with the staff token through create_lead (never the
//   service key). makeRunLead takes an optional requirement (one location, its services, seats) so the builder
//   fills its default lines from it.
// - Reads of the proposal objects use a user's own token (HTTP 200 first). The service client has no access to
//   them (T7), so it is never used for them.
// - Prices are never hard-coded: priceRows() is the staff token's proposal_price_list, and pickJourneyRows()
//   chooses one location with a per-seat row (the below-tariff line) and a second row to use.
// - Settings (follow-up plan days, validity days) are read with the staff token; nothing assumes "day 2".
// - proposalScope() (decision 1): start() reads the newest proposals.created_at visible to the staff token;
//   check() reads every proposal created after it and asserts each one is on a lead this spec file made. One
//   worker and one lane per target mean nothing else creates proposals in between. A spec that crashes before its
//   afterAll leaves that run's proposals unchecked (accepted residual; written in each spec header).
import { expect } from "@playwright/test";
import { rest, rpcAs, savedAccessToken } from "./rest";
import { addDays, runCompany, todayIST } from "./run-tag";
import type { RunLead } from "./approvals";

export type PriceRow = {
  location_id: string; location_code: string; location_name: string; location_sort: number;
  service_code: string; service_name: string; service_sort: number; per: string; tariff_id: string;
  price_paise: number; gst_percent: number; deposit_kind: string; deposit_months: number | null; deposit_paise: number | null;
  notice_months: number; min_commitment_months: number; min_quantity: number;
};

export type Requirement = { location_id: string; service_codes: string[]; seats: number };

/** {SPACE LINE} (ux §0, D-3: all three sentences), with the valid-until date as the screen prints it */
export const spaceLine = (validUntilText: string) =>
  `Prices are valid until ${validUntilText}. Space is subject to availability on a first-come, first-served basis and is reserved only once the security deposit is received. A confirmation, purchase order or token payment doesn't reserve space.`;

/** Percentage difference, one decimal place, no trailing ".0" (as the app's LineResult and C4 lines) */
export const pct = (tariff: number, price: number) => String(Math.round((Math.abs(tariff - price) / tariff) * 1000) / 10);

/** A plain run-tagged lead owned by the staff fixture, made with the staff token; optionally with a requirement. */
export async function makeRunLead(suffix: string, contact: string, req?: Requirement, nextFollowup = addDays(todayIST(), 1)): Promise<RunLead> {
  const token = savedAccessToken("staff");
  const company = runCompany(suffix);
  const id = await rpcAs<string>(token, "create_lead", {
    p: {
      kind: "new", contact_name: contact, company, source: "website", next_followup: nextFollowup,
      ...(req ? { location_ids: [req.location_id], service_codes: req.service_codes, seats: req.seats } : {}),
    },
    p_duplicates_checked: false,
  });
  const res = await rest(token, `lead_overview?select=ref,stage&id=eq.${id}`);
  expect(res.status, "lead_overview answers 200").toBe(200);
  const rows = res.body as { ref: string; stage: string }[];
  expect(rows, "the new run lead is readable and new").toEqual([{ ref: expect.stringMatching(/^LD-\d+$/), stage: "new" }]);
  return { id, ref: rows[0].ref, contact, company };
}

/** Today's long-term prices (proposal_price_list) as the staff token reads them, HTTP 200 first. */
export async function priceRows(): Promise<PriceRow[]> {
  const res = await rest(savedAccessToken("staff"), "proposal_price_list?select=*&order=location_sort,service_sort");
  expect(res.status, "proposal_price_list answers 200 to the staff token").toBe(200);
  const rows = (res.body as PriceRow[]).map((r) => ({ ...r, price_paise: Number(r.price_paise), min_quantity: Number(r.min_quantity) }));
  expect(rows.length, "the price list has rows to quote from").toBeGreaterThan(0);
  return rows;
}

export const JOURNEY_SEATS = 6;

/**
 * One location with two usable rows: line 1 per seat, at least ₹1,000 (so tariff − ₹500 is a price) and a minimum
 * of at most JOURNEY_SEATS; line 2 another service there whose default quantity meets its minimum.
 */
export function pickJourneyRows(rows: PriceRow[]): { line1: PriceRow; line2: PriceRow } {
  for (const r1 of rows) {
    if (r1.per !== "seat" || r1.price_paise < 100000 || r1.min_quantity > JOURNEY_SEATS) continue;
    const r2 = rows.find((r) => r.location_id === r1.location_id && r.service_code !== r1.service_code
      && (r.per === "seat" ? r.min_quantity <= JOURNEY_SEATS : true) && r.min_quantity + 1 <= 2000);
    if (r2) return { line1: r1, line2: r2 };
  }
  throw new Error("No location has a per-seat price of ₹1,000 or more and a second long-term price: check the tariffs");
}

/** The builder's default quantity for a row on a lead with JOURNEY_SEATS seats (per-seat: the seats, else the minimum) */
export const defaultQuantity = (r: PriceRow) => (r.per === "seat" ? JOURNEY_SEATS : r.min_quantity);

async function setting(key: string): Promise<unknown> {
  const res = await rest(savedAccessToken("staff"), `settings?select=value&key=eq.${key}`);
  expect(res.status, `settings (${key}) answers 200 to the staff token`).toBe(200);
  const rows = res.body as { value: unknown }[];
  return rows.length ? rows[0].value : null;
}

/** followup_days_after_proposal, sorted (the database sorts them too); [2, 5, 10, 20] when unset */
export async function followupDays(): Promise<number[]> {
  const v = await setting("followup_days_after_proposal");
  const days = Array.isArray(v) ? v.map(Number).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b) : [];
  return days.length ? days : [2, 5, 10, 20];
}

/** proposal_validity_days; 30 when unset */
export async function validityDays(): Promise<number> {
  const v = await setting("proposal_validity_days");
  return v === null || v === undefined || v === "" ? 30 : Number(v);
}

/** A version of a proposal from proposal_version_overview, read with the staff token. */
export async function versionRow(proposalId: string, n: number): Promise<{ id: string; status: string; send_blocker: string | null; ref: string }> {
  const res = await rest(savedAccessToken("staff"),
    `proposal_version_overview?select=id,status,send_blocker,ref&proposal_id=eq.${proposalId}&version_no=eq.${n}`);
  expect(res.status, "proposal_version_overview answers 200 to the staff token").toBe(200);
  const rows = res.body as { id: string; status: string; send_blocker: string | null; ref: string }[];
  expect(rows, `version ${n} of the proposal is readable`).toHaveLength(1);
  return rows[0];
}

/** The proposal's ref (PR-…), read with the staff token. */
export async function proposalRef(proposalId: string): Promise<string> {
  const res = await rest(savedAccessToken("staff"), `proposals?select=ref&id=eq.${proposalId}`);
  expect(res.status, "proposals answers 200 to the staff token").toBe(200);
  const rows = res.body as { ref: string }[];
  expect(rows, "the staff token reads the proposal").toEqual([{ ref: expect.stringMatching(/^PR-\d{5,}$/) }]);
  return rows[0].ref;
}

/** True when createDraftAs can quote the row on any environment: its default quantity meets the row's minimum. */
export const draftableRow = (r: PriceRow) => defaultQuantity(r) >= r.min_quantity;

/**
 * A draft at tariff (one line) on a run lead, created with the staff token (set-up only; journeys use the UI). The
 * term is the row's minimum commitment (none when it has no minimum), so create_proposal's below_min_term rule
 * (FR-1) is met whatever the environment's tariffs say.
 */
export async function createDraftAs(lead: RunLead, row: PriceRow): Promise<string> {
  const minTerm = Number(row.min_commitment_months) || 0;
  return rpcAs<string>(savedAccessToken("staff"), "create_proposal", {
    p_lead: lead.id,
    p: {
      lines: [{ service_code: row.service_code, location_id: row.location_id, quantity: defaultQuantity(row), price_paise: null, tariff_id: row.tariff_id }],
      deposit_paise: null, notice_months: null, term_months: minTerm > 0 ? minTerm : null, availability_note: "",
    },
  });
}

/** Decision 1 (T7): the spec-local proposal scope check, without a service_role grant. */
export function proposalScope() {
  let watermark: string | null | undefined;
  const leads = new Set<string>();
  return {
    /** beforeAll: the newest proposal visible to the staff token (null when there is none) */
    async start(): Promise<void> {
      const res = await rest(savedAccessToken("staff"), "proposals?select=created_at&order=created_at.desc&limit=1");
      expect(res.status, "proposals answers 200 to the staff token (scope watermark)").toBe(200);
      const rows = res.body as { created_at: string }[];
      watermark = rows.length ? rows[0].created_at : null;
    },
    /** A lead this spec made; its proposals are in scope */
    track(lead: RunLead | null): void { if (lead) leads.add(lead.id); },
    /** afterAll: every proposal created since start() is on one of this spec's leads */
    async check(): Promise<void> {
      if (watermark === undefined) return; // start() never ran: nothing of this spec's to check
      const filter = watermark === null ? "" : `&created_at=gt.${encodeURIComponent(watermark)}`;
      const res = await rest(savedAccessToken("staff"), `proposals?select=id,ref,lead_id${filter}`);
      expect(res.status, "proposals answers 200 to the staff token (scope check)").toBe(200);
      const outside = (res.body as { id: string; ref: string; lead_id: string }[]).filter((p) => !leads.has(p.lead_id));
      expect(outside, "every proposal created during this spec is on one of its run leads").toEqual([]);
    },
  };
}
