// The three hosted email rows' judgements (06b AC-22, AC-23; 06c AC-26). Tester-owned. Pure: hosted/emails.spec.ts makes the calls.
import type { CheckResult, Recorded } from "./hosted-checks";

export const EMAIL_ROW_TITLES = ["Hosted: email job ran", "Hosted: test email accepted by SES",
  "Hosted: sample proposal accepted by SES"] as const;
/** The job runs every 5 minutes, at every hour (06c T2), so an hour without a run means it has stopped */
export const JOB_MAX_HOURS = 1;
export const SEND_WAIT_SECONDS = 90;
/** Amazon's own test mailboxes: accepted, never delivered to a person */
export const SES_TEST_DOMAIN = "@simulator.amazonses.com";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const ok = (message: string): CheckResult => ({ pass: true, message });
const bad = (message: string): CheckResult => ({ pass: false, message });

/** email_health as the super fixture: when the 5-minute job last finished */
export function checkJobRan(health: Recorded, now: number): CheckResult {
  if (health.status !== 200 || !isObject(health.body)) return bad(`email_health answered ${health.status}, expected 200 with an object`);
  const last = health.body.last_run_at;
  if (last === null) return bad("the email job has never run here (it runs every 5 minutes, so after a first install it needs that long)");
  const at = typeof last === "string" ? Date.parse(last) : NaN;
  if (Number.isNaN(at)) return bad("email_health gave no readable last_run_at");
  const hours = (now - at) / 3_600_000;
  if (hours > JOB_MAX_HOURS) return bad(`the email job last ran ${hours.toFixed(1)} hours ago, more than ${JOB_MAX_HOURS}`);
  return ok(`the email job last ran ${Math.max(0, hours).toFixed(1)} hours ago`);
}

export type SentRow = { status: string; reason: string | null; to_email: string };
export const isFinished = (r: SentRow | undefined) => r !== undefined && r.status !== "queued" && r.status !== "sending";

/** The record of the test to Amazon's mailbox. The mailer sends it only after AWS has refused the two sends of AC-23 */
export function checkTestSent(row: SentRow | undefined, appUrl?: unknown, sample: "digest" | "proposal" = "digest"): CheckResult {
  if (!row) return bad("the test email has no record");
  if (!row.to_email.endsWith(SES_TEST_DOMAIN)) return bad("the test email wasn't addressed to Amazon's test mailbox");
  if (row.status === "sent" && sample === "proposal") return ok("SES accepted a sample proposal, with its reply and bounce addresses");
  if (row.status === "sent") return ok("the key was refused another sender and an outside address, then SES accepted the test email");
  if (!isFinished(row)) return bad(`still "${row.status}" after ${SEND_WAIT_SECONDS} seconds: is the mailer function deployed?`);
  if (row.reason === "policy_open") return bad("policy_open: the AWS key could send from another address, or to an outside one");
  if (row.reason === "no_ses_key") return bad("no_ses_key: SES_ACCESS_KEY_ID and SES_SECRET_ACCESS_KEY aren't set for this project's functions");
  if (row.reason === "bad_content") return bad(`bad_content: the email couldn't be put together; the app_url setting is ${JSON.stringify(appUrl ?? null)}`);
  if (sample === "proposal" && row.status === "failed" && row.reason !== "too_late") {
    return bad(`the sample proposal ended as "failed" (${row.reason ?? "no reason"}): is hello@pulsebay.in, which gets the bounces, verified in Amazon SES?`);
  }
  return bad(`the test email ended as "${row.status}" (${row.reason ?? "no reason"})`);
}
