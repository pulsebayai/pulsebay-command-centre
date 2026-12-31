import { useQuery } from "@tanstack/react-query";
import { must, supabase } from "../../shared/supabase";
import type { ApprovalRow } from "../approvals/data";
import { ITEM_LABEL, type ChecklistItem } from "./items";
import type { ContactRow } from "./data";

export type ItemStatus = "pending" | "uploaded" | "verified" | "rejected" | "expired" | "not_applicable" | "after_registration";
/** Every customer_checklist column: one item of one company, worked out by the database */
export type ChecklistRow = {
  customer_id: string; entity_id: string; contact_id: string | null; position: number; item: ChecklistItem; need: "required" | "optional" | "after"; status: ItemStatus; since: string;
  reason: string | null; na_id: string | null; asked_id: string | null; asked_reason: string | null; document_id: string | null; expires_on: string | null;
  exception_id: string | null; exception_reason: string | null; responsible_id: string | null; exception_due_on: string | null; approval_id: string | null; numbered: boolean; is_open: boolean;
};
export type OnboardingState = "not_started" | "in_progress" | "under_verification" | "needs_correction" | "ready" | "verified" | "verified_exceptions";
/** Every customer_onboarding column: one row per open customer */
export type OnboardingRow = {
  customer_id: string; state: OnboardingState; registration_pending: boolean; registration_desk: boolean; open_items: number; open_exceptions: number; to_review: number;
  changed_at: string; verified_at: string | null; verified_by_name: string | null; approval_id: string | null;
};
export type ReferenceRow = { id: string; customer_id: string; name: string; relation: string; mobile: string };
export type PolicyWhen = "registration_desk" | "always" | "never";
export type PolicyRow = { version: number; address_proof: PolicyWhen; reference: PolicyWhen; reason: string; created_by: string | null; created_at: string };

type Tone = "grey" | "blue" | "green" | "amber" | "red";
export const STATES: { value: OnboardingState; label: string; tone: Tone }[] = [
  { value: "not_started", label: "Not started", tone: "grey" }, { value: "in_progress", label: "In progress", tone: "blue" }, { value: "under_verification", label: "Under verification", tone: "amber" },
  { value: "needs_correction", label: "Needs correction", tone: "red" }, { value: "ready", label: "Ready to verify", tone: "amber" }, { value: "verified", label: "Verified", tone: "green" },
  { value: "verified_exceptions", label: "Verified with exceptions", tone: "amber" },
];
const STATUS: Record<ItemStatus, { label: string; tone: Tone }> = {
  pending: { label: "Pending", tone: "grey" }, uploaded: { label: "Uploaded", tone: "amber" }, verified: { label: "Verified", tone: "green" }, rejected: { label: "Rejected", tone: "red" },
  expired: { label: "Expired", tone: "red" }, not_applicable: { label: "Not applicable", tone: "grey" }, after_registration: { label: "After registration", tone: "grey" },
};
/** How far an item is. Something typed in is filled in, not verified; nothing sent for an optional paper is no news */
export function statusOf(r: ChecklistRow): { label: string; tone: Tone } {
  if (r.status === "verified" && (r.item === "company_details" || r.item === "reference")) return { label: "Filled in", tone: "green" };
  return r.status === "pending" && r.need === "optional" ? { label: "Optional", tone: "grey" } : STATUS[r.status];
}
/** "Signatory's ID of Example Person" */
export const itemName = (r: Pick<ChecklistRow, "item" | "contact_id">, contacts: ContactRow[]) => {
  const who = r.contact_id && contacts.find((p) => p.id === r.contact_id)?.name;
  return ITEM_LABEL[r.item] + (who ? ` of ${who}` : "");
};

export const useChecklist = (customer: string) => useQuery({
  queryKey: ["customers", "checklist", customer],
  queryFn: async () => must(await supabase.from("customer_checklist").select("*").eq("customer_id", customer).order("position").order("contact_id")) as ChecklistRow[],
});
export const useOnboarding = (customer: string) => useQuery({
  queryKey: ["customers", "onboarding", customer],
  queryFn: async () => must(await supabase.from("customer_onboarding").select("*").eq("customer_id", customer).maybeSingle()) as OnboardingRow | null,
});
/** PostgREST's default max rows; the list is read in pages of this size */
const PAGE = 1000;
export type StateRow = Pick<OnboardingRow, "customer_id" | "state" | "registration_pending">;
/** How far each open customer is, by customer */
export const useOnboardingStates = () => useQuery({
  queryKey: ["customers", "onboarding-states"],
  queryFn: async () => {
    const rows: Record<string, StateRow> = {};
    for (let from = 0; ; from += PAGE) {
      const page = must(await supabase.from("customer_onboarding").select("customer_id,state,registration_pending").order("customer_id").range(from, from + PAGE - 1)) as StateRow[];
      for (const r of page) rows[r.customer_id] = r;
      if (page.length < PAGE) return rows;
    }
  },
});
export const useReferences = (customer: string) => useQuery({
  queryKey: ["customers", "references", customer],
  queryFn: async () => must(await supabase.from("customer_references").select("id,customer_id,name,relation,mobile").eq("customer_id", customer).order("created_at").order("id")) as ReferenceRow[],
});
/** The customer's requests for an exception, newest first */
export const useCustomerRequests = (customer: string) => useQuery({
  queryKey: ["approvals", "customer", customer],
  queryFn: async () => must(await supabase.from("approval_overview").select("*").eq("type", "kyc_exception").eq("target_id", customer).order("requested_at", { ascending: false })) as ApprovalRow[],
});
/** Every version of the policy, the newest first */
export const usePolicies = () => useQuery({
  queryKey: ["onboarding_policies"],
  queryFn: async () => must(await supabase.from("onboarding_policies").select("*").order("version", { ascending: false })) as PolicyRow[],
});

/** A new signatory after the number isn't verified until their ID and a signing authority from after they were added are (FR-8) */
export function notVerifiedYet(p: ContactRow, rows: ChecklistRow[], verifiedAt: string | null | undefined): boolean {
  if (!verifiedAt || p.left_on || !p.entity_id) return false;
  const added = !!p.signs_since && Date.parse(p.signs_since) > Date.parse(verifiedAt);
  return rows.some((r) => r.is_open && r.status !== "expired" && r.entity_id === p.entity_id
    && (r.item === "signatory_id" ? r.contact_id === p.id && added : r.item === "signing_authority" && added));
}
