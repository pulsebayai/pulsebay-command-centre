// Scheduled emails on dev and staging: 06b AC-22 and AC-23, 06c AC-26. Project `hosted`; Node fetch only, as the super fixture, never
// the service key. No email reaches a person: the one accepted send goes to Amazon's own test mailbox, and the mailer first
// tries two sends that AWS must refuse. Every email switch stays off (C6). helpers/email-checks.ts judges; tester-owned.
import { test } from "@playwright/test";
import { supabaseUrl } from "../helpers/env";
import { EMAIL_ROW_TITLES, SEND_WAIT_SECONDS, checkJobRan, checkTestSent, isFinished, type SentRow } from "../helpers/email-checks";
import type { CheckResult } from "../helpers/hosted-checks";
import { rest, rpcAs, savedAccessToken } from "../helpers/rest";

const [JOB_RAN, TEST_ACCEPTED, PROPOSAL_ACCEPTED] = EMAIL_ROW_TITLES;

function report(result: CheckResult): void {
  test.info().annotations.push({ type: "detail", description: result.message });
  if (!result.pass) throw new Error(result.message);
}

test(JOB_RAN, async () => {
  report(checkJobRan(await rest(savedAccessToken("super"), "rpc/email_health", { method: "POST", body: {} }), Date.now()));
});

/** Asks for a test to Amazon's mailbox, waits for its record to finish, and judges it */
async function sendTest(kind: "daily_digest" | "proposal"): Promise<CheckResult> {
  const token = savedAccessToken("super");
  const id = await rpcAs<string>(token, "send_test_email", { p_kind: kind, p_project_url: new URL(supabaseUrl()).origin, p_simulator: true });
  const read = async () => ((await rest(token, `email_outbox?select=status,reason,to_email&id=eq.${id}`)).body as SentRow[])[0];
  const end = Date.now() + SEND_WAIT_SECONDS * 1000;
  let row = await read();
  while (!isFinished(row) && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 2_000));
    row = await read();
  }
  const appUrl = row?.reason === "bad_content" ? ((await rest(token, "settings?select=value&key=eq.app_url")).body as { value: unknown }[])[0]?.value : undefined;
  return checkTestSent(row, appUrl, kind === "proposal" ? "proposal" : "digest");
}

test(TEST_ACCEPTED, async () => {
  test.setTimeout((SEND_WAIT_SECONDS + 30) * 1000);
  report(await sendTest("daily_digest"));
});

// The only row that uses a bounce address other than the sender's, which Amazon accepts only when it is verified
test(PROPOSAL_ACCEPTED, async () => {
  test.setTimeout((SEND_WAIT_SECONDS + 30) * 1000);
  report(await sendTest("proposal"));
});
