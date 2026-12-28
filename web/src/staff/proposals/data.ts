import { useQuery } from "@tanstack/react-query";
import { must, rpc, supabase } from "../../shared/supabase";
import type { ApprovalTerms } from "../approvals/effect";
import type { Stage } from "../leads/data";
import { useAction } from "../settings/data";

/** The 13 version statuses, worked out by proposal_version_overview (ux §0.1) */
export type ProposalStatus = "draft" | "waiting" | "approved" | "rejected" | "withdrawn" | "closed" | "voided"
  | "sent" | "expired" | "accepted" | "declined" | "replaced" | "discarded";
/** Why a version can't be sent yet (proposal_version_overview.send_blocker) */
export type SendBlocker = "lead_closed" | "discarded" | "sent" | "not_current" | "waiting" | "line_not_offered"
  | "tariff_changed" | "below_min_quantity" | "below_min_term" | "approval_needed" | "accepted";

/** Every proposal_version_overview column */
export type ProposalVersionRow = { id: string; proposal_id: string; ref: string; lead_id: string; version_no: number;
  created_by: string; created_at: string; prepared_by_name: string | null;
  deposit_paise: number; notice_months: number; term_months: number | null; availability_note: string; terms_text: string;
  tariff_deposit_paise: number; tariff_notice_months: number; min_term_months: number;
  approval_type: "price_exception" | "deposit_change" | "notice_change" | null; approval_terms: ApprovalTerms;
  carried_approval_id: string | null; updated_by: string | null; updated_by_name: string | null; updated_at: string;
  frozen_at: string | null; sent_at: string | null; sent_by: string | null; sent_by_name: string | null;
  sent_on: string | null; valid_until: string | null; followup_days: number[] | null; first_followup_on: string | null;
  approval_id: string | null;
  outcome: "accepted" | "declined" | null; outcome_at: string | null; outcome_by: string | null; outcome_by_name: string | null;
  outcome_reason: string | null; outcome_detail: string | null; outcome_note: string | null;
  discarded_at: string | null; discarded_by: string | null; discard_reason: string | null;
  line_count: number; monthly_paise: number; tariff_monthly_paise: number; gst_paise: number; total_paise: number;
  lead_ref: string; lead_contact_name: string | null; lead_company: string | null; lead_stage: Stage; lead_owner_id: string;
  current_version_no: number; is_current: boolean; latest_sent_version_no: number | null; later_sent_version_no: number | null;
  request_id: string | null; request_decision: "approved" | "rejected" | "withdrawn" | "no_longer_needed" | null;
  applicable_approval_id: string | null; needs_approval: boolean;
  status: ProposalStatus; send_blocker: SendBlocker | null };

/** Every proposal_lines column */
export type ProposalLineRow = { id: string; version_id: string; position: number; service_code: string; location_id: string;
  tariff_id: string; service_name: string; location_name: string; per: string; period: string; quantity: number;
  tariff_paise: number; price_paise: number; gst_percent: number; deposit_months: number | null; tariff_deposit_paise: number;
  notice_months: number; min_commitment_months: number; min_quantity: number;
  monthly_paise: number; tariff_monthly_paise: number; gst_paise: number };

/** Every proposal_price_list column (today's tariff for each long-term service at each open location) */
export type PriceListRow = { location_id: string; location_code: string; location_name: string; location_sort: number;
  service_code: string; service_name: string; service_sort: number; per: string; tariff_id: string; location_price: boolean;
  price_paise: number; gst_percent: number; deposit_kind: string; deposit_months: number | null; deposit_paise: number | null;
  notice_months: number; min_commitment_months: number; min_quantity: number; capacity_note: string;
  effective_from: string; effective_to: string | null };

/** A location's client-facing details (never the manager's name or phone), and which firm bills there from when to when */
export type ProposalLocation = { id: string; name: string; address: string; amenities: string[]; maps_url: string | null; photos_url: string | null;
  location_billing_models: { effective_from: string; effective_to: string | null; operating_entities: { legal_name: string } | null }[] };

/** A tariff version's date and capacity note, for a saved version's lines (A-R1) */
export type ProposalTariff = { id: string; effective_from: string; capacity_note: string };

/** The draft a builder sends (create_proposal and save_proposal_draft's `p`) */
export type ProposalDraft = {
  lines: { service_code: string; location_id: string; quantity: number; price_paise: number | null; tariff_id: string }[];
  deposit_paise: number | null; notice_months: number | null; term_months: number | null; availability_note: string;
};

/** Query keys every proposal action refreshes */
export const PROPOSAL_REFRESH = ["proposals", "approvals", "leads", "lead_activities"];

const TOTALS = ["line_count", "monthly_paise", "tariff_monthly_paise", "gst_paise", "total_paise"] as const;

/** The view's sums are numeric in Postgres; PostgREST may send them as strings */
function numbers(r: ProposalVersionRow): ProposalVersionRow {
  const out = { ...r };
  for (const k of TOTALS) out[k] = Number(r[k]);
  return out;
}

const overview = () => supabase.from("proposal_version_overview");

/** Every version of the lead's proposals: by proposal (oldest first), then version_no */
export const useLeadProposals = (leadId?: string) => useQuery({
  queryKey: ["proposals", "lead", leadId], enabled: !!leadId,
  queryFn: async () => {
    const rows = (must(await overview().select("*").eq("lead_id", leadId!).order("version_no", { ascending: true })) as ProposalVersionRow[])
      .map(numbers);
    const first = new Map<string, string>();
    for (const r of rows) {
      const seen = first.get(r.proposal_id);
      if (seen === undefined || r.created_at < seen) first.set(r.proposal_id, r.created_at);
    }
    const created = (r: ProposalVersionRow) => new Date(first.get(r.proposal_id)!).getTime();
    return rows.sort((a, b) => created(a) - created(b) || a.ref.localeCompare(b.ref) || a.version_no - b.version_no);
  },
});

/** One proposal's versions, by version_no */
export const useProposal = (proposalId?: string) => useQuery({
  queryKey: ["proposals", "versions", proposalId], enabled: !!proposalId,
  queryFn: async () => (must(await overview().select("*").eq("proposal_id", proposalId!)
    .order("version_no", { ascending: true })) as ProposalVersionRow[]).map(numbers),
});

/** A version's lines, by position */
export const useProposalLines = (versionId?: string) => useQuery({
  queryKey: ["proposals", "lines", versionId], enabled: !!versionId,
  queryFn: async () => must(await supabase.from("proposal_lines").select("*").eq("version_id", versionId!)
    .order("position", { ascending: true })) as ProposalLineRow[],
});

/** Today's prices for the builder */
export const usePriceList = (enabled: boolean) => useQuery({
  queryKey: ["proposals", "price-list"], enabled,
  queryFn: async () => must(await supabase.from("proposal_price_list").select("*")
    .order("location_sort", { ascending: true }).order("service_sort", { ascending: true })) as PriceListRow[],
});

/** Proposal refs for 04's approval cards and Home rows (T9) */
export const useProposalRefs = (ids: string[]) => useQuery({
  queryKey: ["proposals", "refs", ...ids], enabled: ids.length > 0,
  queryFn: async () => must(await supabase.from("proposals").select("id,ref").in("id", ids)) as { id: string; ref: string }[],
});

export type ProposalVersionState = Pick<ProposalVersionRow, "proposal_id" | "version_no" | "ref" | "status" | "send_blocker">;

/** Ref and state of every version of the given proposals, for Home's "My requests" rows (05b AC-12) */
export const useProposalVersionStates = (proposalIds: string[]) => useQuery({
  queryKey: ["proposals", "states", ...proposalIds], enabled: proposalIds.length > 0,
  queryFn: async () => must(await overview().select("proposal_id,version_no,ref,status,send_blocker")
    .in("proposal_id", proposalIds)) as ProposalVersionState[],
});

/** Location details for the copy text and the printable page */
export const useProposalLocations = (ids: string[]) => useQuery({
  queryKey: ["proposals", "locations", ...ids], enabled: ids.length > 0,
  queryFn: async () => must(await supabase.from("locations").select("id,name,address,amenities,maps_url,photos_url,location_billing_models(effective_from,effective_to,operating_entities(legal_name))")
    .in("id", ids)) as unknown as ProposalLocation[],
});

/** The tariff versions a saved version's lines were priced on (A-R1) */
export const useProposalTariffs = (ids: string[]) => useQuery({
  queryKey: ["proposals", "tariffs", ...ids], enabled: ids.length > 0,
  queryFn: async () => must(await supabase.from("tariffs").select("id,effective_from,capacity_note")
    .in("id", ids)) as ProposalTariff[],
});

/** How a sent version went out ("app" is Command Centre's own email), and its last email */
export type ProposalEmailState = {
  id: string; proposal_id: string; ref: string; version_no: number; sent_how: SentHow | "app" | null; emails: number;
  to_email: string | null; sender_id: string | null; sender_name: string | null;
  status: "queued" | "sending" | "sent" | "failed" | "unsure" | "skipped" | null; reason: string | null;
  queued_at: string | null; finished_at: string | null; can_email_again: boolean; problem: boolean;
};

export const onItsWay = (s?: ProposalEmailState | null) => s?.status === "queued" || s?.status === "sending";

/** Asks again every few seconds while an email is on its way, and less often once it has waited two minutes (a retry) */
export const useProposalEmailState = (v: Pick<ProposalVersionRow, "id" | "sent_at">) => useQuery({
  queryKey: ["proposals", "email-state", v.id], enabled: !!v.sent_at,
  refetchInterval: (q) => {
    const s = q.state.data;
    if (!s?.queued_at || !onItsWay(s)) return false;
    return Date.now() - Date.parse(s.queued_at) < 120_000 ? 3_000 : 30_000;
  },
  queryFn: async () => (must(await supabase.from("proposal_email_state").select("*").eq("id", v.id)) as ProposalEmailState[])[0] ?? null,
});

/** The proposals this person emailed that may not have arrived and can still be emailed again, newest first */
export const useProposalEmailProblems = (userId: string, enabled: boolean) => useQuery({
  queryKey: ["proposals", "email-problems", userId], enabled, staleTime: 0, refetchInterval: 120_000, refetchOnWindowFocus: true,
  queryFn: async () => must(await supabase.from("proposal_email_state").select("*").eq("sender_id", userId).eq("problem", true)
    .order("queued_at", { ascending: false }).limit(20)) as ProposalEmailState[],
});

type Opts = { done?: string; onDone?: () => void };

export function useCreateProposal(opts: Opts) {
  return useAction<{ p_lead: string; p: ProposalDraft }>(
    (a) => rpc<string>("create_proposal", a), { ...opts, refresh: PROPOSAL_REFRESH });
}

/** `p_seen_at` is the updated_at the editor loaded, sent back unchanged */
export function useSaveProposalDraft(opts: Opts) {
  return useAction<{ p_version: string; p: ProposalDraft; p_seen_at: string }>(
    (a) => rpc("save_proposal_draft", a), { ...opts, refresh: PROPOSAL_REFRESH });
}

export function useStartProposalVersion(opts: Opts) {
  return useAction<{ p_proposal: string }>(
    (a) => rpc<string>("start_proposal_version", a), { ...opts, refresh: PROPOSAL_REFRESH });
}

export function useRequestProposalApproval(opts: Opts) {
  return useAction<{ p_version: string; p_reason: string }>(
    (a) => rpc<string>("request_proposal_approval", a), { ...opts, refresh: PROPOSAL_REFRESH });
}

/** How a version that staff sent themselves went out */
export type SentHow = "email" | "whatsapp" | "paper" | "other";

export function useMarkProposalSent(opts: Opts) {
  return useAction<{ p_version: string; p_valid_until: string; p_how: SentHow; p_note: string }>(
    (a) => rpc("record_proposal_sent", a), { ...opts, refresh: PROPOSAL_REFRESH });
}

/** Emails the saved version to the lead's address and marks it sent, in one step. `p_to_seen` is only compared with the lead's address */
export function useEmailProposal(opts: Opts) {
  return useAction<{ p_version: string; p_valid_until: string; p_to_seen: string; p_note: string }>(
    (a) => rpc("email_proposal", a), { ...opts, refresh: PROPOSAL_REFRESH });
}

/** Emails a version that was already sent. Its sent date and follow-ups don't change */
export function useEmailProposalAgain(opts: Opts) {
  return useAction<{ p_version: string; p_to_seen: string; p_note: string }>(
    (a) => rpc("email_proposal_again", a), { ...opts, refresh: PROPOSAL_REFRESH });
}

/** Accepted, or declined with a lost reason (and its detail, when the reason needs one). Written once. */
export function useRecordProposalOutcome(opts: Opts) {
  return useAction<{ p_version: string; p_outcome: "accepted" | "declined"; p_reason: string | null; p_detail: string | null; p_note: string }>(
    (a) => rpc("record_proposal_outcome", a), { ...opts, refresh: PROPOSAL_REFRESH });
}

/** Discards every unsent version after the latest sent one, or the whole proposal if nothing was ever sent */
export function useDiscardProposalVersion(opts: Opts) {
  return useAction<{ p_version: string; p_reason: string }>(
    (a) => rpc("discard_proposal_version", a), { ...opts, refresh: PROPOSAL_REFRESH });
}
