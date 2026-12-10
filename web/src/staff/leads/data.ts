import { useQuery } from "@tanstack/react-query";
import { must, supabase } from "../../shared/supabase";

export type Stage = "new" | "requirement_understood" | "proposal_sent" | "in_discussion" | "won" | "lost";
export type Lead = {
  id: string; ref: string; kind: "new" | "expansion"; existing_client: string;
  contact_name: string; designation: string; company: string; mobile: string; whatsapp: string; email: string;
  source: string; source_detail: string; aggregator_id: string | null; aggregator_ref: string;
  service_codes: string[]; seats: number | null; location_ids: string[]; move_in: string | null; duration_months: number | null;
  budget_paise: number | null; notes: string; availability_note: string;
  owner_id: string; owner_name: string; stage: Stage; stage_changed_at: string; next_followup: string | null;
  lost_reason: string | null; lost_detail: string; check_back_on: string | null; closed_at: string | null; won_note: string;
  created_at: string; updated_at: string;
  last_attempt_at: string | null; last_reply_at: string | null; attempts: number; unanswered_attempts: number; silent_days: number;
  is_open: boolean; followup_state: "overdue" | "today" | "later" | null; close_or_extend: boolean;
};
export type Activity = {
  id: string; lead_id: string; kind: "call" | "whatsapp" | "email" | "meeting" | "site_visit" | "note" | "update";
  outcome: "reached" | "no_answer" | "call_back" | "replied" | null; note: string; at: string; by_user: string | null; next_followup: string | null;
};
export type Person = { user_id: string; full_name: string; email: string; role: "super_admin" | "staff" | "landlord"; status: "active" | "disabled" };
export type Enquiry = {
  id: string; name: string; mobile: string; email: string; company: string; service_code: string | null; on_date: string | null;
  location_id: string | null; headcount: number | null; source: string | null; outcome: "open" | "booked" | "not_booked";
  note: string; lead_id: string | null; created_by: string | null; created_at: string;
};
export type Duplicate = { id: string; ref: string; contact_name: string; company: string; stage: Stage; owner_name: string; matched_on: string };

export const STAGE_LABEL: Record<Stage, string> = {
  new: "New", requirement_understood: "Requirement understood", proposal_sent: "Proposal sent",
  in_discussion: "In discussion", won: "Won", lost: "Lost",
};
export const STAGE_TONE: Record<Stage, "grey" | "blue" | "green" | "amber" | "red"> = {
  new: "grey", requirement_understood: "blue", proposal_sent: "blue", in_discussion: "amber", won: "green", lost: "red",
};
export const OPEN_STAGES: Stage[] = ["new", "requirement_understood", "proposal_sent", "in_discussion"];
export const KIND_LABEL: Record<Activity["kind"], string> = {
  call: "Call", whatsapp: "WhatsApp", email: "Email", meeting: "Meeting", site_visit: "Site visit", note: "Note", update: "Update",
};
export const OUTCOME_LABEL: Record<NonNullable<Activity["outcome"]>, string> = {
  reached: "Reached", no_answer: "No answer", call_back: "Call back later", replied: "Replied",
};

export const leadTitle = (l: Pick<Lead, "contact_name" | "company" | "mobile" | "email" | "aggregator_ref" | "ref">) =>
  l.contact_name || l.company || l.mobile || l.email || (l.aggregator_ref ? `Ref ${l.aggregator_ref}` : l.ref);

/** wa.me wants digits with the country code; Indian 10-digit numbers get 91 */
export function whatsappLink(num: string) {
  const d = num.replace(/\D/g, "").replace(/^0+/, "");
  return `https://wa.me/${d.length === 10 ? "91" + d : d}`;
}

/** PostgREST's default max rows; useLeads reads lead_overview in pages of this size (FR-10) */
const LEADS_PAGE = 1000;
/** Pages sent together per batch (FR-10) */
const LEADS_BATCH = 3;
/** The list columns useLeads reads (FR-10); the lead page (useLead) still reads every column */
const LEADS_COLUMNS = "id,ref,kind,contact_name,company,mobile,whatsapp,email,aggregator_ref,source,owner_id,owner_name,stage,next_followup,closed_at,is_open,followup_state,close_or_extend";
export type LeadRow = Pick<Lead,
  "id" | "ref" | "kind" | "contact_name" | "company" | "mobile" | "whatsapp" | "email" | "aggregator_ref" | "source" |
  "owner_id" | "owner_name" | "stage" | "next_followup" | "closed_at" | "is_open" | "followup_state" | "close_or_extend">;
const leadsPage = (from: number) => supabase.from("lead_overview").select(LEADS_COLUMNS)
  .order("next_followup", { ascending: true, nullsFirst: false }).order("id", { ascending: true })
  .range(from, from + LEADS_PAGE - 1);
export const useLeads = () => useQuery({
  queryKey: ["leads"],
  queryFn: async () => {
    const rows: LeadRow[] = [];
    let done = false;
    for (let from = 0; !done; from += LEADS_BATCH * LEADS_PAGE) {
      // Send the batch's pages together, then walk the answers in offset order
      const starts = Array.from({ length: LEADS_BATCH }, (_, i) => from + i * LEADS_PAGE);
      const results = await Promise.allSettled(starts.map((s) => leadsPage(s)));
      for (const r of results) {
        if (r.status === "rejected") throw r.reason;
        const page = must(r.value) as LeadRow[];
        rows.push(...page);
        // The first short page in offset order ends the read; later pages are ignored
        if (page.length < LEADS_PAGE) { done = true; break; }
      }
    }
    // A lead re-dated between two page requests can appear twice; keep its first occurrence
    const seen = new Set<string>();
    return rows.filter((l) => !seen.has(l.id) && !!seen.add(l.id));
  },
});
export const useLead = (id?: string) => useQuery({
  queryKey: ["leads", id],
  enabled: !!id,
  queryFn: async () => must(await supabase.from("lead_overview").select("*").eq("id", id!).maybeSingle()) as Lead | null,
});
/** A lead's extension state (lead_extension_state); no row means not extended, 0, nothing waiting */
export type LeadExtension = { lead_id: string; extended_until: string | null; extended_at: string | null;
  extension_active: boolean; extension_count: number; extension_waiting: boolean };
export const useLeadExtension = (id?: string) => useQuery({ queryKey: ["lead_extension_state", id], enabled: !!id,
  queryFn: async () => must(await supabase.from("lead_extension_state").select("*").eq("lead_id", id!).maybeSingle()) as LeadExtension | null });
export const useActivities = (id?: string) => useQuery({
  queryKey: ["lead_activities", id],
  enabled: !!id,
  queryFn: async () => must(await supabase.from("lead_activities").select("*").eq("lead_id", id!).order("at", { ascending: false })) as Activity[],
});
export const usePeople = () => useQuery({
  queryKey: ["people"], staleTime: 5 * 60_000,
  queryFn: async () => must(await supabase.from("staff_users").select("user_id,full_name,email,role,status").order("full_name")) as Person[],
});
export const useEnquiries = () => useQuery({
  queryKey: ["enquiries"],
  queryFn: async () => must(await supabase.from("short_term_enquiries").select("*").order("created_at", { ascending: false })) as Enquiry[],
});

/** Owners: active Pulsebay staff and super admins */
export const owners = (people?: Person[]) => (people ?? []).filter((p) => p.status === "active" && p.role !== "landlord");
export const personName = (people: Person[] | undefined, id: string | null) => {
  const p = people?.find((x) => x.user_id === id);
  return p ? p.full_name || p.email : "System";
};
