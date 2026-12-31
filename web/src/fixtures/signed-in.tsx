// Signed-in rendering and made-up rows for component tests (spec 04 Test strategy; plan step 4a,
// decision D4: the signed-in user comes through the exported AuthCtx, no new provider component).
// Tester-owned; made-up data only ("E2E Approvals …" people, @example.test addresses).
//
// Import it only after VITE_SUPABASE_URL is stubbed (the app's Supabase client reads it when
// shared/supabase.ts is first imported): the test files do `vi.stubEnv` inside `vi.hoisted`.
//
// renderSignedIn(ui, { me, path, route }) wraps `ui` in a fresh QueryClient (no retries), the
// app's ToastProvider, AuthCtx.Provider with `me`, and a MemoryRouter. With `route`, `ui` is the
// element for that route pattern (for example "/leads/:id") and `path` is the URL opened.
import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthCtx, type AuthValue, type Me } from "../staff/auth/AuthContext";
import type { Lead, Person } from "../staff/leads/data";
import { ToastProvider } from "../shared/ui";
import type { FakeRow } from "./postgrest";

export const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** The made-up team. Names sort as Super A < Super B (deciders() sorts by name). */
export const SUPER_A: Person = { user_id: uid(9101), full_name: "E2E Approvals Super A", email: "ap-super-a@example.test", role: "super_admin", status: "active" };
export const SUPER_B: Person = { user_id: uid(9102), full_name: "E2E Approvals Super B", email: "ap-super-b@example.test", role: "super_admin", status: "active" };
export const STAFF: Person = { user_id: uid(9103), full_name: "E2E Approvals Staff", email: "ap-staff@example.test", role: "staff", status: "active" };
export const STAFF_TWO: Person = { user_id: uid(9104), full_name: "E2E Approvals Staff Two", email: "ap-staff-two@example.test", role: "staff", status: "active" };
export const LANDLORD: Person = { user_id: uid(9105), full_name: "E2E Approvals Landlord", email: "ap-landlord@example.test", role: "landlord", status: "active" };
export const DISABLED_SUPER: Person = { user_id: uid(9106), full_name: "E2E Approvals Disabled", email: "ap-disabled@example.test", role: "super_admin", status: "disabled" };
export const PEOPLE: Person[] = [SUPER_A, SUPER_B, STAFF, STAFF_TWO, LANDLORD, DISABLED_SUPER];

/** "E2E Approvals Super A or E2E Approvals Super B": what a staff user's {deciders} reads */
export const BOTH_SUPERS = `${SUPER_A.full_name} or ${SUPER_B.full_name}`;

/** whoami for a person: signed in, two steps done */
export const meFor = (p: Person): Me => ({
  known: true, user_id: p.user_id, email: p.email, full_name: p.full_name, role: p.role, kyc_verifier: false,
  status: p.status, aal2: true, location_ids: [],
});

export const LEAD_ID = uid(5101);

/** A made-up open lead_overview row (every Lead column), flagged Close or extend by 4 unanswered attempts */
export function leadRow(over: Partial<Lead> = {}): Lead {
  return {
    id: LEAD_ID, ref: "LD-05101", kind: "new", existing_client: "",
    contact_name: "E2E Flag Contact", designation: "", company: "E2E Flag Test Co", mobile: "", whatsapp: "", email: "flag-contact@example.test",
    source: "website", source_detail: "", aggregator_id: null, aggregator_ref: "",
    service_codes: [], seats: null, location_ids: [], move_in: null, duration_months: null,
    budget_paise: null, notes: "", availability_note: "",
    owner_id: STAFF.user_id, owner_name: STAFF.full_name, stage: "in_discussion", stage_changed_at: "2026-11-01T05:00:00+00:00",
    next_followup: "2099-01-05", lost_reason: null, lost_detail: "", check_back_on: null, closed_at: null, won_note: "",
    created_at: "2026-11-01T05:00:00+00:00", updated_at: "2026-11-20T05:00:00+00:00",
    last_attempt_at: "2026-11-20T05:00:00+00:00", last_reply_at: null, attempts: 4, unanswered_attempts: 4, silent_days: 12,
    is_open: true, followup_state: "later", close_or_extend: true,
    ...over,
  };
}

/** A made-up approval_overview row (every ApprovalRow column): a waiting lead extension asked by STAFF */
export function approvalRow(n: number, over: Partial<FakeRow> = {}): FakeRow {
  return {
    id: uid(7000 + n), ref: `AP-${String(n).padStart(5, "0")}`, type: "lead_extension", lead_id: LEAD_ID,
    target_type: "lead", target_id: LEAD_ID, target_version: null, extend_until: "2026-12-31",
    terms: {}, reason: `E2E reason ${n}: they are waiting for budget sign-off`, requested_by: STAFF.user_id,
    requested_at: "2026-12-01T05:00:00+00:00",
    decision: null, decision_reason: null, decided_by: null, decided_at: null, voided_at: null, void_reason: null,
    requester_name: STAFF.full_name, decider_name: null, lead_ref: "LD-05101", lead_contact_name: "E2E Flag Contact",
    lead_company: "E2E Flag Test Co", lead_stage: "in_discussion", lead_owner_id: STAFF.user_id, lead_owner_name: STAFF.full_name,
    status: "waiting", closed_because: null, waiting_working_days: 2, overdue: false, decision_working_days: null,
    ...over,
  };
}

/** A decided row: decision, status, decider (SUPER_B by default) and time */
export function decidedRow(n: number, status: "approved" | "rejected" | "withdrawn" | "no_longer_needed", decidedAt: string, over: Partial<FakeRow> = {}): FakeRow {
  return approvalRow(n, {
    decision: status, status, decided_by: SUPER_B.user_id, decided_at: decidedAt, decision_reason: `E2E decision ${n}`,
    decider_name: SUPER_B.full_name, waiting_working_days: null, decision_working_days: 1, ...over,
  });
}

export function renderSignedIn(ui: ReactElement, opts: { me: Person; /** staff marked as a KYC verifier */ verifier?: boolean; path?: string; route?: string; client?: QueryClient }) {
  const client = opts.client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const auth: AuthValue = {
    session: null, loading: false, me: { ...meFor(opts.me), kyc_verifier: !!opts.verifier } as Me, meLoading: false,
    refresh: async () => {}, signOut: async () => {},
  };
  const body = opts.route ? <Routes><Route path={opts.route} element={ui} /></Routes> : ui;
  const result = render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AuthCtx.Provider value={auth}>
          <MemoryRouter initialEntries={[opts.path ?? "/"]}>{body}</MemoryRouter>
        </AuthCtx.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...result, client };
}

/** The visible text of `el` with runs of white space (including narrow no-break spaces) as one space */
export const textOf = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
