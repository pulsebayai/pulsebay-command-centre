// Made-up action list rows (06a) for component tests: action_items, action_summary, lead_first_contact and the
// first_contact_by_location report. Tester-owned. Dates are relative to India's today, so no test depends on the day.
import { addDays, todayIST } from "../shared/format";
import type { FakeRow } from "./postgrest";
import { STAFF, uid } from "./signed-in";

export const day = (n: number) => addDays(todayIST(), n);
export const LOCATIONS: FakeRow[] = [
  { id: uid(8901), code: "E2E1", name: "E2E Actions Centre", active: true, sort: 1 },
  { id: uid(8902), code: "E2E2", name: "E2E Actions Annexe", active: true, sort: 2 },
];

/** An action due `due` days from today (negative: overdue), owned by STAFF: an ordinary follow-up unless `over` says otherwise */
export function actionRow(n: number, due: number, over: FakeRow = {}): FakeRow {
  const lead = uid(8000 + n);
  const rule = String(over.rule ?? "follow_up");
  return {
    key: `${rule}:${lead}:${day(due)}`, rule, due_on: day(due), bucket: due < 0 ? "overdue" : due === 0 ? "today" : "week", escalated: false,
    lead_id: lead, lead_ref: `LD-08${String(n).padStart(3, "0")}`, lead_contact_name: `E2E Action Contact ${n}`, lead_company: `E2E Action Co ${n}`,
    location_ids: [], owner_id: STAFF.user_id, owner_name: STAFF.full_name, owner_active: true,
    proposal_id: null, proposal_ref: null, version_no: null, step_days: null, valid_until: null,
    customer_id: null, customer_name: null, item: null, n_items: null, ...over,
  };
}
/** A customer's action (17): no lead on it, a customer instead */
export function customerActionRow(n: number, due: number, over: FakeRow = {}): FakeRow {
  const customer = uid(8800 + n), rule = String(over.rule ?? "onboarding_idle");
  return actionRow(n, due, {
    key: `${rule}:${customer}:${day(due)}`, lead_id: null, lead_ref: null, lead_contact_name: null, lead_company: null,
    customer_id: customer, customer_name: `E2E Action Customer ${n}`, ...over, rule,
  });
}

/** What action_summary holds for these rows */
export function summaryOf(rows: FakeRow[]): FakeRow[] {
  const owners = [...new Set(rows.map((r) => r.owner_id))];
  return owners.map((id) => {
    const mine = rows.filter((r) => r.owner_id === id);
    const n = (b: string) => mine.filter((r) => r.bucket === b).length;
    return {
      owner_id: id, owner_name: mine[0].owner_name, owner_active: mine[0].owner_active, overdue: n("overdue"), today: n("today"), week: n("week"),
      escalated: mine.filter((r) => r.escalated).length, oldest_due_on: mine.map((r) => String(r.due_on)).sort()[0],
    };
  });
}
