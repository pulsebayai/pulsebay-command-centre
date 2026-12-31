import { useQuery } from "@tanstack/react-query";
import { must, rpc, RpcError, supabase } from "../../shared/supabase";
import { useFresh } from "../auth/Reverify";
import type { Person, Stage } from "../leads/data";
import { useAction } from "../settings/data";
import type { ApprovalTerms } from "./effect";
export type { ExceptionItem } from "./effect";

export type ApprovalType = "lead_extension" | "price_exception" | "deposit_change" | "notice_change" | "kyc_exception";
export type ApprovalStatus = "waiting" | "approved" | "rejected" | "withdrawn" | "no_longer_needed" | "voided";
/** Every approval_overview column */
export type ApprovalRow = { id: string; ref: string; type: ApprovalType; lead_id: string | null;
  target_type: "lead" | "proposal_version" | "customer"; target_id: string; target_version: number | null; extend_until: string | null;
  terms: ApprovalTerms; reason: string; requested_by: string; requested_at: string;
  decision: "approved" | "rejected" | "withdrawn" | "no_longer_needed" | null; decision_reason: string | null;
  decided_by: string | null; decided_at: string | null; voided_at: string | null; void_reason: string | null;
  requester_name: string; decider_name: string | null; lead_ref: string | null; lead_contact_name: string | null;
  lead_company: string | null; lead_stage: Stage | null; lead_owner_id: string | null; lead_owner_name: string | null;
  status: ApprovalStatus; closed_because: "won" | "lost" | null; waiting_working_days: number | null; overdue: boolean;
  decision_working_days: number | null };

/** Query keys every approval action refreshes */
export const APPROVAL_REFRESH = ["approvals", "leads", "lead_activities", "lead_extension_state", "proposals", "customers"];

/** Client-only hint: the database refused the fresh code twice in a row (never sent by the database) */
export const CODE_NOT_FRESH_AGAIN = "code_not_fresh_again";

const overview = () => supabase.from("approval_overview");

export const useApprovalQueue = (enabled: boolean) => useQuery({
  queryKey: ["approvals", "queue"], enabled,
  queryFn: async () => must(await overview().select("*").eq("status", "waiting")
    .order("requested_at", { ascending: true })) as ApprovalRow[],
});

/** The last 50 decided requests, with no paging */
export const useApprovalHistory = (enabled: boolean) => useQuery({
  queryKey: ["approvals", "history"], enabled,
  queryFn: async () => must(await overview().select("*").neq("status", "waiting")
    .order("decided_at", { ascending: false }).order("id", { ascending: true }).limit(50)) as ApprovalRow[],
});

export const useLeadApprovals = (leadId?: string) => useQuery({
  queryKey: ["approvals", "lead", leadId], enabled: !!leadId,
  queryFn: async () => must(await overview().select("*").eq("lead_id", leadId!)
    .order("requested_at", { ascending: false })) as ApprovalRow[],
});

/** The viewer's waiting requests (oldest first), then those decided in the last 14 days (newest first); 5 at most (D6) */
export const useMyRequests = (userId: string, enabled: boolean) => useQuery({
  queryKey: ["approvals", "mine", userId], enabled,
  queryFn: async () => {
    const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
    const res = await overview().select("*", { count: "exact" }).eq("requested_by", userId)
      .or(`status.eq.waiting,decided_at.gte."${since}"`)
      .order("decided_at", { ascending: false, nullsFirst: true }).order("requested_at", { ascending: true })
      .limit(6);
    const rows = must(res) as ApprovalRow[];
    return { rows: rows.slice(0, 5), more: Math.max(0, (res.count ?? 0) - 5) };
  },
});

/** Waiting requests, the viewer's own included, and how many of them are overdue (super admins only) */
export const useWaitingForMe = (userId: string, isSuper: boolean) => useQuery({
  queryKey: ["approvals", "waiting-for-me", userId], enabled: isSuper,
  refetchInterval: 120_000, refetchOnWindowFocus: true,
  queryFn: async () => {
    const count = () => overview().select("id", { count: "exact", head: true }).eq("status", "waiting");
    const [waiting, overdue] = await Promise.all([count(), count().is("overdue", true)]);
    must(waiting); must(overdue);
    return { waiting: waiting.count ?? 0, overdue: overdue.count ?? 0 };
  },
});

export function useRequestExtension(opts: { done?: string; onDone?: () => void }) {
  return useAction<{ p_lead: string; p_until: string; p_reason: string }>(
    (a) => rpc("request_lead_extension", a), { ...opts, refresh: APPROVAL_REFRESH });
}

type Decide = { p_request: string; p_decision: "approved" | "rejected"; p_reason: string };
const stale = (e: unknown) => e instanceof RpcError && e.hint === "code_not_fresh";

/** Approve or reject with a fresh code. If the database still finds the code stale, ask once more and retry once (D14). */
export function useDecide(opts: { onDone?: () => void }) {
  const ensureFresh = useFresh();
  return useAction<Decide>(async (a) => {
    try {
      return await rpc("decide_approval", a);
    } catch (e) {
      if (!stale(e)) throw e;
    }
    await ensureFresh({ force: true });
    try {
      return await rpc("decide_approval", a);
    } catch (e) {
      if (!stale(e)) throw e;
      const button = a.p_decision === "approved" ? "Approve" : "Reject";
      throw new RpcError(`Your authenticator check expired. Press ${button} again to enter a new code.`, CODE_NOT_FRESH_AGAIN);
    }
  }, { fresh: true, refresh: APPROVAL_REFRESH, onDone: opts.onDone });
}

export function useWithdraw(opts: { done?: string; onDone?: () => void }) {
  return useAction<{ p_request: string; p_reason: string }>(
    (a) => rpc("withdraw_approval", a), { ...opts, refresh: APPROVAL_REFRESH });
}

/** Why a request closed by itself. A customer's says so itself; `closed_because` knows only leads (17) */
export const closedText = (r: ApprovalRow) => r.target_type !== "customer" ? `the lead was ${r.closed_because}`
  : r.decision_reason ? r.decision_reason.charAt(0).toLowerCase() + r.decision_reason.slice(1) : "it was closed";

/** The active super admins (D5): not `excludeId`, sorted by name, joined with " or " */
export function deciders(people: Person[] | undefined, excludeId: string | null): string {
  const names = (people ?? [])
    .filter((p) => p.role === "super_admin" && p.status === "active" && p.user_id !== excludeId)
    .map((p) => p.full_name || p.email)
    .sort((a, b) => a.localeCompare(b, "en"));
  return names.length ? names.join(" or ") : NO_OTHER;
}

const NO_OTHER = "the other super admin";

/** Who can decide a request the viewer raises (10): a super admin reads "you or {the others}", or just "you" ("You" to start a sentence) */
export function approvers(people: Person[] | undefined, viewer: { user_id: string; isSuper: boolean }, you: "you" | "You" = "you"): string {
  const others = deciders(people, viewer.user_id);
  if (!viewer.isSuper) return others;
  return others === NO_OTHER ? you : `${you} or ${others}`;
}

/** What a super admin reads after asking (10) */
export const SENT_OWN = "Request sent. You can decide it in Approvals.";
