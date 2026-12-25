// The hosted email rows' judgements (06b AC-22, AC-23; 06c AC-26) and C6: no test turns any email switch on. Project `guards`:
// no browser, no network, no credentials. Tester-owned; every answer is made up.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { EMAIL_ROW_TITLES, SES_TEST_DOMAIN, checkJobRan, checkTestSent } from "../helpers/email-checks";

const NOW = Date.parse("2027-03-09T20:30:00Z");
const health = (last_run_at: unknown, status = 200) => ({ status, body: { on: false, warning: false, last_run_at } });
const row = (status: string, reason: string | null = null, to_email = `success${SES_TEST_DOMAIN}`) => ({ status, reason, to_email });

test("the three row names", () => {
  expect([...EMAIL_ROW_TITLES]).toEqual(["Hosted: email job ran", "Hosted: test email accepted by SES", "Hosted: sample proposal accepted by SES"]);
});

test.describe("checkJobRan", () => {
  test("ran five minutes ago: passes", () => {
    expect(checkJobRan(health("2027-03-09T20:25:00+00:00"), NOW)).toEqual({ pass: true, message: "the email job last ran 0.1 hours ago" });
  });
  for (const [label, answer] of [
    ["only this morning, as before 06c", health("2027-03-09T06:55:00+00:00")],
    ["never", health(null)],
    ["not a time", health("soon")],
    ["missing", health(undefined)],
    ["refused", health("2027-03-09T20:25:00+00:00", 403)],
    ["not an object", { status: 200, body: [] }],
  ] as const) test(`${label}: fails`, () => { expect(checkJobRan(answer, NOW).pass).toBe(false); });
  test("one hour is the limit", () => {
    expect(checkJobRan(health("2027-03-09T19:30:00+00:00"), NOW).pass).toBe(true);
    expect(checkJobRan(health("2027-03-09T19:29:00+00:00"), NOW).pass).toBe(false);
  });
});

test.describe("checkTestSent", () => {
  test("sent: passes", () => { expect(checkTestSent(row("sent")).pass).toBe(true); });
  for (const [label, answer, words] of [
    ["no record", undefined, "no record"],
    ["still waiting", row("queued"), "is the mailer function deployed?"],
    ["still sending", row("sending"), "is the mailer function deployed?"],
    ["the key allows too much", row("failed", "policy_open"), "policy_open"],
    ["no key", row("failed", "no_ses_key"), "SES_ACCESS_KEY_ID"],
    ["refused", row("failed", "MessageRejected"), "MessageRejected"],
    ["not confirmed", row("unsure", "no_answer"), "no_answer"],
    ["sent to someone else", row("sent", null, "someone@example.test"), "Amazon's test mailbox"],
  ] as const) test(`${label}: fails, saying so`, () => {
    const r = checkTestSent(answer);
    expect(r.pass).toBe(false);
    expect(r.message).toContain(words);
  });
});

test("an email that couldn't be put together: names the app's address, the first thing to check", () => {
  const r = checkTestSent(row("failed", "bad_content"), "http://localhost:5173");
  expect(r.pass).toBe(false);
  expect(r.message).toContain('the app_url setting is "http://localhost:5173"');
  expect(checkTestSent(row("failed", "bad_content")).message).toContain("the app_url setting is null");
});

test.describe("the sample proposal", () => {
  test("sent: passes, naming what it proves", () => {
    expect(checkTestSent(row("sent"), undefined, "proposal")).toEqual({ pass: true, message: "SES accepted a sample proposal, with its reply and bounce addresses" });
  });
  test("refused by Amazon: names the bounce address, the first thing to check", () => {
    const r = checkTestSent(row("failed", "MessageRejected"), undefined, "proposal");
    expect(r.pass).toBe(false);
    expect(r.message).toContain("MessageRejected");
    expect(r.message).toContain("is hello@pulsebay.in, which gets the bounces, verified in Amazon SES?");
  });
  test("a key that allows too much is still said first", () => {
    expect(checkTestSent(row("failed", "policy_open"), undefined, "proposal").message).toContain("policy_open");
  });
});

test("C6: nothing under e2e turns an email switch on, or writes those settings", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && !f.endsWith("email-checks.spec.ts"));
  expect(files.length).toBeGreaterThan(30);
  const hits = files.filter((f) => /set_emails_on["'`]|set_instant_emails|(emails_on|proposal_emails)["'`]\s*[,}]/.test(readFileSync(path.join(root, f), "utf8")));
  expect(hits).toEqual([]);
});
