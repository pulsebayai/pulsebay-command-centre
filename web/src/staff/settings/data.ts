import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { must, supabase } from "../../shared/supabase";
import { useToast } from "../../shared/ui";
import { useFresh } from "../auth/Reverify";

// ── Types (match the database) ─────────────────────────────────────────────
export type Location = {
  id: string; code: string; name: string; active: boolean; sort: number; address: string; maps_url: string | null;
  photos_url: string | null; manager_name: string; manager_phone: string; amenities: string[];
};
export type Service = {
  code: string; name: string; term: "long" | "short"; price_basis: PriceBasis; existing_clients_only: boolean;
  description: string; sort: number; active: boolean;
};
export type PriceBasis = "per_seat" | "per_cabin" | "per_desk" | "per_room" | "per_office" | "flat";
export type Unit = "month" | "hour" | "day" | "week";
export type Tariff = {
  id: string; service_code: string; location_id: string | null; unit: Unit; price_paise: number; gst_percent: number;
  deposit_kind: "none" | "months" | "fixed"; deposit_months: number | null; deposit_paise: number | null;
  notice_months: number | null; min_commitment_months: number; min_quantity: number; capacity_note: string;
  effective_from: string; effective_to: string | null; reason: string; created_at: string;
};
export type Entity = {
  id: string; code: string; legal_name: string; kind: EntityKind; gstin: string | null; pan: string | null; cin: string | null;
  address: string; bank_account_name: string | null; bank_name: string | null; bank_account_no: string | null; bank_ifsc: string | null;
  notes: string; details_confirmed_at: string | null; active: boolean;
};
export type EntityKind = "private_limited" | "llp" | "partnership" | "proprietorship" | "other";
export type BillingModel = {
  id: string; location_id: string; operating_entity_id: string; model: "pulsebay_billed" | "partner_billed";
  effective_from: string; effective_to: string | null; zoho_org_id: string | null; note: string; reason: string;
};
export type Landlord = { id: string; name: string; firm_name: string; phone: string; email: string; notes: string; active: boolean; location_ids: string[] };
export type RefItem = { list: "lead_source" | "lost_reason"; code: string; label: string; needs_detail: boolean; detail_hint: string; sort: number; active: boolean };
export type Aggregator = { id: string; name: string; kind: "aggregator" | "consultant"; contact_name: string; phone: string; email: string; notes: string; active: boolean };
export type Holiday = { day: string; name: string };

export const UNIT_LABEL: Record<Unit, string> = { month: "a month", hour: "an hour", day: "a day", week: "a week" };
export const BASIS_LABEL: Record<PriceBasis, string> = {
  per_seat: "per seat", per_cabin: "per cabin", per_desk: "per desk", per_room: "per room", per_office: "per office", flat: "flat",
};
export const KIND_LABEL: Record<EntityKind, string> = {
  private_limited: "Private limited company", llp: "LLP", partnership: "Partnership firm", proprietorship: "Proprietorship", other: "Other",
};
export const MODEL_LABEL = { pulsebay_billed: "Pulsebay-billed", partner_billed: "Partner-billed" } as const;

// ── Reads ──────────────────────────────────────────────────────────────────
const q = <T,>(key: string[], fn: () => Promise<T>) => ({ queryKey: key, queryFn: fn, staleTime: 60_000 });

export const useLocations = () => useQuery(q(["locations"], async () =>
  must(await supabase.from("locations").select("*").order("sort")) as Location[]));
export const useServices = () => useQuery(q(["services"], async () =>
  must(await supabase.from("services").select("*").order("sort")) as Service[]));
export const useTariffs = () => useQuery(q(["tariffs"], async () =>
  must(await supabase.from("tariffs").select("*").order("effective_from", { ascending: false })) as Tariff[]));
export const useEntities = () => useQuery(q(["entities"], async () =>
  must(await supabase.from("operating_entities").select("*").order("code")) as Entity[]));
export const useBilling = () => useQuery(q(["billing"], async () =>
  must(await supabase.from("location_billing_models").select("*").order("effective_from", { ascending: false })) as BillingModel[]));
export const useLandlords = () => useQuery(q(["landlords"], async () => {
  const [l, links] = await Promise.all([
    supabase.from("landlords").select("*").order("name"),
    supabase.from("landlord_locations").select("landlord_id,location_id"),
  ]);
  const ll = must(links) as { landlord_id: string; location_id: string }[];
  return (must(l) as Omit<Landlord, "location_ids">[]).map((x) => ({ ...x, location_ids: ll.filter((k) => k.landlord_id === x.id).map((k) => k.location_id) }));
}));
export const useRefItems = () => useQuery(q(["ref_items"], async () =>
  must(await supabase.from("ref_items").select("*").order("sort")) as RefItem[]));
export const useAggregators = () => useQuery(q(["aggregators"], async () =>
  must(await supabase.from("aggregators").select("*").order("name")) as Aggregator[]));
export const useHolidays = () => useQuery(q(["holidays"], async () =>
  must(await supabase.from("holidays").select("*").order("day")) as Holiday[]));
export const useSettings = () => useQuery(q(["settings"], async () => {
  const rows = must(await supabase.from("settings").select("key,value")) as { key: string; value: unknown }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
}));

// ── Writes ─────────────────────────────────────────────────────────────────
/** Run a database action: asks for a fresh authenticator code first when `fresh`, then refreshes `refresh` and the action list, and toasts.
 * The list is worked out from leads, proposals, approvals and settings, so any save can change it. */
export function useAction<A>(fn: (a: A) => Promise<unknown>, opts: { fresh?: boolean; refresh: string[]; done?: string; onDone?: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const ensureFresh = useFresh();
  const m = useMutation({
    mutationFn: async (a: A) => { if (opts.fresh) await ensureFresh(); return fn(a); },
    onSuccess: () => {
      [...opts.refresh, "actions"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      if (opts.done) toast(opts.done);
      opts.onDone?.();
    },
  });
  const error = m.error && m.error.message !== "Cancelled." ? m.error : null;
  return { ...m, error };
}

/** Tariffs that apply on a date */
export function inForce(t: { effective_from: string; effective_to: string | null }, day: string) {
  return t.effective_from <= day && (t.effective_to === null || t.effective_to >= day);
}
