import { useInfiniteQuery } from "@tanstack/react-query";
import { must, supabase } from "../../shared/supabase";
import { addDays, fmtDate, fmtDateTime, rupees } from "../../shared/format";
import { roleLabel, type Role } from "../customers/data";

export type Values = Record<string, unknown>;
export type AuditRow = { id: number; at: string; actor: string | null; action: string; entity: string; entity_id: string | null; before: Values | null; after: Values | null; reason: string | null };
export type AuditFilters = { who: string; what: string; from: string; to: string };
export const SYSTEM = "system";
export const PAGE = 50;

/** Every audited table, in words: "a price". tests/audit-log.sql holds the database's own list, and a test compares them */
export const RECORDS: Record<string, string> = {
  aggregators: "an aggregator or consultant", approval_requests: "an approval request", checklist_marks: "a mark on a checklist", customer_contacts: "a customer's contact", customer_locations: "a customer's location",
  customer_onboarding_facts: "a customer's registration desk", customer_references: "a customer's reference", customer_verifications: "a customer's verification", customers: "a customer", documents: "a customer's document", holidays: "a holiday", kyc_exceptions: "an onboarding exception", landlord_locations: "a landlord's location", landlords: "a landlord", lead_customers: "a lead's customer", leads: "a lead",
  legal_entities: "a customer's company", location_billing_models: "a location's billing", locations: "a location", onboarding_policies: "the onboarding policy", operating_entities: "a billing firm",
  proposal_lines: "a proposal line", proposal_versions: "a proposal version", proposals: "a proposal", ref_items: "a lead list item", services: "a service", settings: "a setting",
  short_term_enquiries: "a short-term enquiry", staff_invites: "an invite", staff_user_locations: "a person's location", staff_users: "a team member", tariffs: "a price",
};

/** Newest first, by id: a row added while someone reads moves nothing. The database gives the log to super admins only */
export const useAuditLog = (f: AuditFilters) => useInfiniteQuery({
  queryKey: ["audit", f], staleTime: 0, initialPageParam: null as number | null,
  queryFn: async ({ pageParam }) => {
    let q = supabase.from("audit_events").select("id,at,actor,action,entity,entity_id,before,after,reason");
    if (f.who) q = f.who === SYSTEM ? q.is("actor", null) : q.eq("actor", f.who);
    if (f.what) q = q.eq("entity", f.what);
    if (f.from) q = q.gte("at", `${f.from}T00:00:00+05:30`);
    if (f.to) q = q.lt("at", `${addDays(f.to, 1)}T00:00:00+05:30`);
    if (pageParam !== null) q = q.lt("id", pageParam);
    return must(await q.order("id", { ascending: false }).limit(PAGE)) as AuditRow[];
  },
  getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].id : undefined),
});

/** Names for the ids the app knows */
export type Names = { person: (id: string) => string | undefined; location: (id: string) => string | undefined; service: (code: string) => string | undefined };

const words = (s: string) => { const t = s.replaceAll("_", " ").trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const LABELS: Record<string, string> = {
  pan: "PAN", cin: "CIN", gstin: "GSTIN", kyc_verifier: "KYC verifier", whatsapp: "WhatsApp", entity_id: "Legal entity", registration_no: "Registration number", location_ids: "Locations",
  service_codes: "Services", tariff_id: "Price list entry", bank_account_no: "Bank account number", bank_ifsc: "IFSC", customer_no: "Customer number", maps_url: "Map link", photos_url: "Photos link", zoho_org_id: "Zoho organisation",
};
export const fieldLabel = (k: string) => LABELS[k] ?? words(k.replace(/_(paise|id|code)$/, ""));

const NOTHING = "Nothing";
const PERSON = /(_by|^owner_id|^user_id)$/;
export function valueText(field: string, v: unknown, names: Names): string {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return NOTHING;
  if (Array.isArray(v)) return v.map((x) => valueText(field, x, names)).join(", ");
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "object") return JSON.stringify(v);
  if (field.endsWith("_paise")) return rupees(Number(v));
  if (field.endsWith("_percent")) return `${String(v)}%`;
  const s = String(v);
  if (PERSON.test(field)) return names.person(s) ?? `Record ${s}`;
  if (/^location_ids?$/.test(field)) return names.location(s) ?? `Record ${s}`;
  if (/^service_codes?$/.test(field)) return names.service(s) ?? s;
  if (field === "roles") return roleLabel(s as Role);
  if (field.endsWith("_id") && /^[0-9a-f-]{36}$/.test(s)) return `Record ${s}`;
  if (/^\d{4}-\d{2}-\d{2}T[\d:.+Z-]+$/.test(s)) return fmtDateTime(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return fmtDate(s);
  return s;
}

/** The record's own id and who or when it was written: the row's first line already says it */
const ALWAYS_HIDDEN = new Set(["id", "updated_at", "updated_by"]);
const HIDDEN_WHEN_WHOLE = new Set([...ALWAYS_HIDDEN, "created_at", "created_by"]);
export type FieldLine = { field: string; before?: string; after?: string; value?: string };
/** A change: only what changed. An added or removed record: what was filled in */
export function fieldLines(r: AuditRow, names: Names): FieldLine[] {
  if (r.before && r.after) {
    const { before, after } = r;
    return [...new Set([...Object.keys(after), ...Object.keys(before)])]
      .filter((k) => !ALWAYS_HIDDEN.has(k) && JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null))
      .map((k) => ({ field: fieldLabel(k), before: valueText(k, before[k], names), after: valueText(k, after[k], names) }));
  }
  return Object.entries(r.after ?? r.before ?? {}).filter(([k]) => !HIDDEN_WHEN_WHOLE.has(k))
    .map(([k, v]) => ({ field: fieldLabel(k), value: valueText(k, v, names) })).filter((l) => l.value !== NOTHING);
}

export function actionText(r: AuditRow): string {
  const what = RECORDS[r.entity] ?? words(r.entity).toLowerCase();
  switch (r.action) {
    case "insert": return `Added ${what}`;
    case "update": return `Changed ${what}`;
    case "delete": return `Removed ${what}`;
    case "authenticator_reset": return "Reset an authenticator";
    case "location_added": return "Gave a person a location";
    case "location_removed": return "Took a location from a person";
    default: return `${words(r.action)}: ${what}`;
  }
}

/** Which record: its reference or name, as the team would say it */
export function recordText(r: AuditRow, names: Names): string {
  const v = { ...r.before, ...r.after };
  const t = (k: string) => (typeof v[k] === "string" || typeof v[k] === "number" ? String(v[k]) : "");
  const location = t("location_id") && valueText("location_id", v.location_id, names);
  switch (r.entity) {
    case "tariffs": return [valueText("service_code", v.service_code, names), location || "all locations"].join(", ");
    case "staff_users": return [t("full_name") || t("email") || (r.entity_id && names.person(r.entity_id)) || "", location].filter(Boolean).join(", ");
    case "settings": return words(t("key") || r.entity_id || "");
    case "proposal_versions": return `version ${t("version_no")}`;
    case "proposal_lines": return [t("service_name"), t("location_name")].filter(Boolean).join(", ");
    default: return ["ref", "name", "full_name", "legal_name", "trade_name", "label", "company", "contact_name", "email"].map(t).find(Boolean) ?? (location || "");
  }
}
