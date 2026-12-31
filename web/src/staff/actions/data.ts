import { useEffect, useState } from "react";
import { keepPreviousData, useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { must, rpc, supabase } from "../../shared/supabase";
import { addDays, todayIST } from "../../shared/format";
import type { ChecklistItem } from "../customers/items";

export type Bucket = "overdue" | "today" | "week";
export type Rule = "first_contact" | "proposal_followup" | "proposal_expired" | "close_or_extend" | "check_back" | "follow_up" | CustomerRule;
/** The rules about a customer (17). Their rows have a customer and no lead */
export type CustomerRule = "onboarding_idle" | "papers_to_review" | "ready_to_verify" | "exception_due" | "still_needed" | "paper_expires" | "pondy_gst" | "registration_pending";
/** Every action_items column */
export type ActionItem = {
  key: string; rule: Rule; due_on: string; bucket: Bucket; escalated: boolean;
  lead_id: string | null; lead_ref: string | null; lead_contact_name: string | null; lead_company: string | null; location_ids: string[];
  owner_id: string; owner_name: string; owner_active: boolean;
  customer_id: string | null; customer_name: string | null; item: ChecklistItem | null; n_items: number | null;
  proposal_id: string | null; proposal_ref: string | null; version_no: number | null; step_days: number[] | null; valid_until: string | null;
};
/** Every action_summary column: one row per owner with anything due */
export type ActionCounts = {
  owner_id: string; owner_name: string; owner_active: boolean;
  overdue: number; today: number; week: number; escalated: number; oldest_due_on: string;
};
/** One first_contact_by_location row: the total, or one location (null: no location given) */
export type FirstContactLine = {
  is_total: boolean; location_id: string | null; in_time: number; late: number; missed: number; pending: number; median_hours: number | null;
};
export type LateFirstContact = {
  lead_id: string; lead_ref: string; lead_contact_name: string; lead_company: string; created_at: string; due_on: string;
  first_contact_at: string | null; state: "late" | "missed";
};
export const REPORT_DAYS = 30;
export const LATE_LIMIT = 50;

/** The list changes with the clock and with other people's work, so every read here refreshes itself. useAction refreshes them after a save. */
const LIVE = { staleTime: 0, refetchInterval: 120_000, refetchOnWindowFocus: true } as const;

/** Shared by the tabs, the menu count and "Overdue by owner", so the three always agree */
export const useActionSummary = (enabled: boolean) => useQuery({
  queryKey: ["actions", "summary"], enabled, ...LIVE,
  queryFn: async () => must(await supabase.from("action_summary").select("*")) as ActionCounts[],
});

const pageReads = { predicate: (q: { queryKey: readonly unknown[] }) => q.queryKey[0] !== "actions" };
/** True once the page's own data has loaded, and from then on. The menu count waits for it: worked out from every lead,
 * the counts cost the database about as much as a page of the leads list, and would slow that list down */
export function usePageLoaded() {
  const qc = useQueryClient();
  const reading = useIsFetching(pageReads);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { if (qc.isFetching(pageReads) === 0) setLoaded(true); }, [qc, reading]);
  return loaded;
}

/** The first `limit` rows of one tab, earliest due first, and whether there are more. `owner` null: everyone's */
export const useActionItems = (owner: string | null, bucket: Bucket, limit: number, enabled: boolean) => useQuery({
  queryKey: ["actions", "items", owner, bucket, limit], enabled, ...LIVE,
  // "Show more" keeps the rows on screen while it loads; another tab or owner starts empty
  placeholderData: (previous, query) => (query?.queryKey[2] === owner && query.queryKey[3] === bucket ? keepPreviousData(previous) : undefined),
  queryFn: async () => {
    let q = supabase.from("action_items").select("*").eq("bucket", bucket);
    if (owner) q = q.eq("owner_id", owner);
    const rows = must(await q.order("due_on").order("key").limit(limit + 1)) as ActionItem[];
    return { rows: rows.slice(0, limit), more: rows.length > limit };
  },
});

/** Leads added in the last 30 days (super admins only: the database refuses everyone else) */
export const useFirstContact = () => useQuery({
  queryKey: ["actions", "first-contact"],
  queryFn: () => rpc<FirstContactLine[]>("first_contact_by_location", { p_days: REPORT_DAYS }),
});

/** The leads behind "late or missed", newest first. `location`: an id, null for no location given, undefined for all */
export const useLateFirstContacts = (location: string | null | undefined) => useQuery({
  queryKey: ["actions", "late-first-contacts", location ?? String(location)],
  queryFn: async () => {
    let q = supabase.from("lead_first_contact").select("lead_id,lead_ref,lead_contact_name,lead_company,created_at,due_on,first_contact_at,state")
      .in("state", ["late", "missed"]).gt("created_on", addDays(todayIST(), -REPORT_DAYS));
    if (location) q = q.contains("location_ids", [location]);
    else if (location === null) q = q.eq("location_ids", "{}");
    return must(await q.order("created_at", { ascending: false }).order("lead_id").limit(LATE_LIMIT + 1)) as LateFirstContact[];
  },
});

export const ownerLabel = (o: { owner_name: string; owner_active: boolean }) => o.owner_name + (o.owner_active ? "" : " (no longer active)");
