import { useQuery } from "@tanstack/react-query";
import { must, rpc, supabase } from "../../shared/supabase";
import { addDays, todayIST } from "../../shared/format";

export type EmailKind = "daily_digest" | "monday_summary" | "approval_requested" | "approval_decided" | "proposal" | "tariff_changed" | "files_alert" | "test";
/** One email_outbox row, without its content: that can name leads, and nothing here shows it. `ref`: an approval's or a proposal's, or a price change's service */
export type EmailRecord = {
  id: string; kind: EmailKind; ref: string | null; for_day: string; user_id: string | null; to_email: string;
  status: "queued" | "sending" | "sent" | "failed" | "unsure" | "skipped";
  reason: string | null; attempts: number; created_at: string; finished_at: string | null;
};
export type EmailHealth = { on: boolean; warning: boolean; last_run_at: string | null };

export const DAYS = 14;
/** Under PostgREST's 1,000-row cap, which would cut the list without saying so */
export const MOST = 900;
const TEST_MINUTES = 10;
const unfinished = (r: EmailRecord) => r.status === "queued" || r.status === "sending";
const stale = (r: Pick<EmailRecord, "created_at">, now: number) => now - Date.parse(r.created_at) > TEST_MINUTES * 60_000;

/** Super admins only: the database refuses everyone else */
export const useEmailHealth = (enabled = true) => useQuery({
  queryKey: ["emails", "health"], enabled, staleTime: 0, refetchInterval: 120_000, refetchOnWindowFocus: true,
  queryFn: () => rpc<EmailHealth>("email_health"),
});

/** The last 14 days, newest first. Asks again every few seconds while a test email is on its way */
export const useEmailRecords = () => useQuery({
  queryKey: ["emails", "records"], staleTime: 0, refetchOnWindowFocus: true,
  refetchInterval: (q) => ((q.state.data ?? []).some((r) => r.kind === "test" && unfinished(r) && !stale(r, Date.now())) ? 3_000 : 60_000),
  queryFn: async () => must(await supabase.from("email_outbox")
    .select("id,kind,ref:counts->>ref,for_day,user_id,to_email,status,reason,attempts,created_at,finished_at")
    .gte("for_day", addDays(todayIST(), 1 - DAYS))
    .order("for_day", { ascending: false }).order("created_at", { ascending: false }).order("id").limit(MOST)) as EmailRecord[],
});

export type Tone = "green" | "grey" | "amber" | "red";
const UNSURE: [string, Tone] = ["Not confirmed: it may or may not have arrived", "amber"];
const SKIPPED: Record<string, string> = {
  nothing_due: "nothing due", not_allowed: "this address isn't on the allowed list", test_address: "this is a made-up address",
  inactive: "this person no longer has access", no_longer_waiting: "the request was no longer waiting",
  overtaken: "the proposal was out of date by then",
};
const FAILED: Record<string, string> = {
  bad_content: "the email couldn't be put together", content_error: "the email couldn't be put together",
  no_ses_key: "the Amazon key isn't set up", policy_open: "the Amazon key allows more than it should",
};

const INSTANT: EmailKind[] = ["approval_requested", "approval_decided", "proposal", "tariff_changed", "files_alert"];

/** What happened, in words. A test's 10 minutes are counted here, because the job that closes emails doesn't run in the afternoon */
export function resultText(r: Pick<EmailRecord, "kind" | "status" | "reason" | "attempts" | "created_at">, now: number): [string, Tone] {
  const test = r.kind === "test";
  const late = test ? "Failed: it didn't go within 10 minutes"
    : INSTANT.includes(r.kind) ? "Failed: it didn't go within 3 hours" : "Failed: too late in the day";
  switch (r.status) {
    case "sent": return ["Sent", "green"];
    case "queued":
      if (test && stale(r, now)) return [late, "red"];
      return [r.attempts > 0 ? "Waiting to try again" : "Waiting to send", "grey"];
    case "sending": return test && stale(r, now) ? UNSURE : ["Sending", "grey"];
    case "skipped": return [`Not sent: ${SKIPPED[r.reason ?? ""] ?? r.reason}`, "grey"];
    case "unsure": return UNSURE;
    case "failed":
      if (r.reason === "too_late") return [late, "red"];
      return [`Failed: ${FAILED[r.reason ?? ""] ?? `Amazon SES refused it (${r.reason})`}`, "red"];
  }
}
