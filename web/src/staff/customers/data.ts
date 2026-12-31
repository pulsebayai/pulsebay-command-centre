import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { must, rpc, supabase } from "../../shared/supabase";
import type { Lead, Stage } from "../leads/data";

export type CompanyType = "private_limited" | "public_limited" | "opc" | "llp" | "partnership" | "proprietorship" | "to_be_registered";
export type CustomerState = "closed" | "provisional" | "customer";
export type Role = "spoc" | "communications" | "finance" | "hr" | "signatory" | "promoter";

/** How far a GST registration at our address is (17) */
export type PondyGstStatus = "not_needed" | "to_apply" | "applied" | "obtained";

/** Every customer_overview column */
export type CustomerRow = {
  id: string; customer_no: string | null; name: string; owner_id: string; source_lead_id: string | null;
  closed_at: string | null; closed_by: string | null; closed_reason: string | null; created_by: string | null; created_at: string; updated_at: string;
  state: CustomerState; owner_name: string; entity_id: string | null; company_type: CompanyType | null; legal_name: string; trade_name: string;
  contact_id: string | null; contact_name: string | null; contact_mobile: string | null; contact_email: string | null;
  location_ids: string[]; location_names: string[]; search_text: string;
};
export type EntityRow = {
  id: string; customer_id: string; is_main: boolean; company_type: CompanyType | null; legal_name: string; trade_name: string;
  intended_form: CompanyType | null; proposed_name: string; registration_no: string | null; pan: string | null; gstin: string | null; udyam: string | null;
  registered_address: string; billing_same: boolean; billing_address: string; created_at: string;
  registration_checked_on: string | null; pondy_gst: PondyGstStatus; pondy_arn: string | null; pondy_gstin: string | null; pondy_checked_on: string | null;
};
export type ContactRow = {
  id: string; customer_id: string; entity_id: string | null; name: string; designation: string; mobile: string; whatsapp: string; email: string;
  roles: Role[]; left_on: string | null; left_note: string; created_at: string; signs_since: string | null;
};
export type CustomerMatch = { id: string; name: string; customer_no: string | null; owner_name: string; matched_on: string };

export const COMPANY_TYPES: { value: CompanyType; label: string }[] = [
  { value: "private_limited", label: "Private limited company" }, { value: "public_limited", label: "Public limited company" },
  { value: "opc", label: "One person company" }, { value: "llp", label: "LLP" }, { value: "partnership", label: "Partnership firm" },
  { value: "proprietorship", label: "Proprietorship" }, { value: "to_be_registered", label: "To be registered" },
];
export const typeLabel = (t: CompanyType | null) => COMPANY_TYPES.find((x) => x.value === t)?.label ?? "Not known yet";
export const ROLES: { value: Role; label: string }[] = [
  { value: "spoc", label: "Main contact" }, { value: "communications", label: "Communications" }, { value: "finance", label: "Finance" },
  { value: "hr", label: "HR" }, { value: "signatory", label: "Authorised signatory" },
  { value: "promoter", label: "Promoter" },
];
export const roleLabel = (r: Role) => ROLES.find((x) => x.value === r)?.label ?? r;

/** Query keys every customer action refreshes */
export const CUSTOMER_REFRESH = ["customers", "leads", "lead_activities", "proposals", "approvals"];

/** PostgREST's default max rows; the list is read in pages of this size */
const PAGE = 1000;
export const useCustomers = (enabled = true) => useQuery({
  queryKey: ["customers", "list"], enabled,
  queryFn: async () => {
    const rows: CustomerRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const page = must(await supabase.from("customer_overview").select("*").order("name", { ascending: true }).order("id", { ascending: true })
        .range(from, from + PAGE - 1)) as CustomerRow[];
      rows.push(...page);
      if (page.length < PAGE) return rows;
    }
  },
});

export type WonLead = Pick<Lead, "id" | "ref" | "contact_name" | "company" | "mobile" | "email" | "aggregator_ref" | "won_note" | "closed_at">;
/** Leads won before customer records existed, newest first */
export const useWonWithoutCustomer = () => useQuery({
  queryKey: ["customers", "missing"],
  queryFn: async () => must(await supabase.from("leads")
    .select("id,ref,contact_name,company,mobile,email,aggregator_ref,won_note,closed_at,lead_customers(lead_id)")
    .eq("stage", "won" satisfies Stage).is("lead_customers", null).order("closed_at", { ascending: false })) as unknown as WonLead[],
});

/** Open customers that look like this one, checked as you type. `failed` says that the check itself didn't work */
export function useCustomerMatches(args: { mobile?: string; whatsapp?: string; email?: string; companies?: string[]; pan?: string; gstin?: string; registration_no?: string; exclude?: string | null }, enabled = true) {
  const [state, setState] = useState<{ matches: CustomerMatch[]; failed: boolean }>({ matches: [], failed: false });
  const key = JSON.stringify(args);
  useEffect(() => {
    const a = JSON.parse(key) as typeof args;
    const none = () => setState((s) => (s.matches.length || s.failed ? { matches: [], failed: false } : s));
    const digits = (v?: string) => (v ?? "").replace(/\D/g, "").length >= 10;
    if (!enabled || !(digits(a.mobile) || digits(a.whatsapp) || a.email?.includes("@") || a.companies?.some((c) => c.trim().length >= 3) || a.pan || a.gstin || a.registration_no)) { none(); return; }
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const matches = await rpc<CustomerMatch[]>("find_duplicate_customers", { p_mobile: a.mobile ?? "", p_whatsapp: a.whatsapp ?? "", p_email: a.email ?? "",
          p_companies: a.companies ?? [], p_pan: a.pan || null, p_gstin: a.gstin || null, p_registration_no: a.registration_no || null, p_exclude: a.exclude ?? null });
        if (!stale) setState({ matches: matches ?? [], failed: false });
      } catch { if (!stale) setState({ matches: [], failed: true }); }
    }, 400);
    return () => { stale = true; clearTimeout(t); };
  }, [key, enabled]);
  return state;
}

/** The customer a lead belongs to, if any */
export type LeadCustomer = { how: "won_new" | "won_existing" | "expansion"; customer: Pick<CustomerRow, "id" | "name" | "customer_no" | "state"> };
export const useLeadCustomer = (leadId?: string, enabled = true) => useQuery({
  queryKey: ["customers", "of-lead", leadId], enabled: !!leadId && enabled,
  queryFn: async () => {
    const link = must(await supabase.from("lead_customers").select("customer_id,how").eq("lead_id", leadId!).maybeSingle()) as { customer_id: string; how: LeadCustomer["how"] } | null;
    if (!link) return null;
    const customer = must(await supabase.from("customer_overview").select("*").eq("id", link.customer_id).maybeSingle()) as CustomerRow | null;
    return customer ? { how: link.how, customer } as LeadCustomer : null;
  },
});

/** The record that this lead's undone win left closed. Winning the lead again as a new customer reopens it */
export const useClosedRecord = (leadId: string) => useQuery({
  queryKey: ["customers", "closed-of-lead", leadId],
  queryFn: async () => must(await supabase.from("customer_overview").select("*").eq("source_lead_id", leadId).eq("state", "closed").maybeSingle()) as CustomerRow | null,
});

export const useCustomer = (id: string) => useQuery({
  queryKey: ["customers", "one", id],
  queryFn: async () => must(await supabase.from("customer_overview").select("*").eq("id", id).maybeSingle()) as CustomerRow | null,
});
/** The main company first, then in the order they were added */
export const useCustomerEntities = (id: string) => useQuery({
  queryKey: ["customers", "entities", id],
  queryFn: async () => must(await supabase.from("legal_entities").select("*").eq("customer_id", id).order("is_main", { ascending: false }).order("created_at").order("id")) as EntityRow[],
});
export const useCustomerContacts = (id: string) => useQuery({
  queryKey: ["customers", "contacts", id],
  queryFn: async () => must(await supabase.from("customer_contacts").select("*").eq("customer_id", id).order("created_at").order("id")) as ContactRow[],
});
export type CustomerLead = Pick<Lead, "id" | "ref" | "contact_name" | "company" | "mobile" | "email" | "aggregator_ref" | "stage" | "kind" | "created_at" | "closed_at">;
/** Leads linked to the customer. `source` adds the lead a closed record came from, whose link went with the undo */
export const useCustomerLeads = (id: string, source: string | null) => useQuery({
  queryKey: ["customers", "leads", id, source],
  queryFn: async () => {
    const links = must(await supabase.from("lead_customers").select("lead_id").eq("customer_id", id)) as { lead_id: string }[];
    const ids = [...new Set([...links.map((l) => l.lead_id), ...(source ? [source] : [])])];
    if (!ids.length) return [];
    return must(await supabase.from("leads").select("id,ref,contact_name,company,mobile,email,aggregator_ref,stage,kind,created_at,closed_at")
      .in("id", ids).order("created_at", { ascending: false })) as CustomerLead[];
  },
});
export type CustomerEvent = { id: number; at: string; type: string; record_id: string | null; actor: string | null; data: Record<string, string | null> };
export const HISTORY_LIMIT = 200;
export const useCustomerEvents = (id: string) => useQuery({
  queryKey: ["customers", "events", id],
  queryFn: async () => must(await supabase.from("business_events").select("id,at,type,record_id,actor,data").eq("customer_id", id)
    .order("at", { ascending: false }).order("id", { ascending: false }).limit(HISTORY_LIMIT)) as CustomerEvent[],
});

export const entityName = (e: Pick<EntityRow, "legal_name" | "trade_name" | "proposed_name">) => e.legal_name || e.trade_name || e.proposed_name || "Unnamed company";
