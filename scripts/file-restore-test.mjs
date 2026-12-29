#!/usr/bin/env node
// 16 and 09: the file restore test. Run by .github/workflows/file-restore-test.yml; not meant for a laptop.
// It works on the two drill buckets with made-up files, never on dev's, staging's or production's: the names are fixed in
// file-restore-test/aws.mjs, and the roles it signs in as have no rights anywhere else (infra/aws).
import { appendFileSync } from "node:fs";
import { connect } from "./file-restore-test/aws.mjs";
import { makeFiles } from "./file-restore-test/files.mjs";
import { runDrill } from "./file-restore-test/steps.mjs";

function stop(message) {
  console.log(`::error::${message}`);
  process.exit(1);
}
const { DRILL_MAIN_ACCOUNT: mainAccount = "", DRILL_BACKUP_ACCOUNT: backupAccount = "", ACTIONS_ID_TOKEN_REQUEST_URL: ask, ACTIONS_ID_TOKEN_REQUEST_TOKEN: pass, GITHUB_RUN_ID = "local", GITHUB_RUN_ATTEMPT = "1", GITHUB_STEP_SUMMARY: page } = process.env;
if (![mainAccount, backupAccount].every((a) => /^\d{12}$/.test(a))) stop("DRILL_MAIN_ACCOUNT and DRILL_BACKUP_ACCOUNT must each hold an AWS account number of 12 digits.");
if (mainAccount === backupAccount) stop("Both secrets name the same AWS account. The backup has to be in another one.");
if (!ask || !pass) stop("This runs only in its GitHub workflow, which signs in to AWS without a stored key.");

const identity = async () => {
  const res = await fetch(`${ask}&audience=sts.amazonaws.com`, { headers: { Authorization: `Bearer ${pass}` }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error("GitHub gave no identity");
  return (await res.json()).value;
};
let cloud, rows;
try {
  cloud = await connect({ mainAccount, backupAccount, identity });
  rows = await runDrill({ cloud, files: makeFiles(`run-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}`) });
} catch (e) {
  // Its words could hold an account number or a link, so only its kind is shown
  stop(`It broke off before the first check: ${e?.code ?? e?.name ?? "error"}.`);
} finally {
  await cloud?.close();
}
const table = ["| # | Check | Result | Detail |", "|---|---|---|---|", ...rows.map((r) => `| ${r.id} | ${r.what} | ${r.ok ? "pass" : "FAIL"} | ${r.detail} |`)].join("\n");
console.log(table);
if (page) appendFileSync(page, `## File restore test\n\n${table}\n`);
if (!rows.every((r) => r.ok)) stop("The file restore test failed. See the table above.");
console.log("\nThe file restore test passed.");
