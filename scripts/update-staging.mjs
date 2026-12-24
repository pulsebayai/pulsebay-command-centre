#!/usr/bin/env node
// Brings staging's Supabase project up to this commit of main: database migrations, then edge
// functions. Run by .github/workflows/update-staging.yml, which only Sankar starts; not meant
// for a laptop. Node built-ins only.
//
// Usage: STAGING_MIGRATIONS_DB_URL=... STAGING_FUNCTIONS_TOKEN=... node scripts/update-staging.mjs [--apply]
//   without --apply: lists the migrations staging is missing and the functions it has, and
//   changes nothing;
//   with --apply: lists them, runs the migrations and checks that none is left, deploys every
//   function in supabase/functions, and checks that each is active. It never deletes one.
//
// Before anything connects: the branch must be main, the address must be exactly staging's
// Session pooler address (hosted-migrations.mjs) and the token one that is limited to chosen
// projects. Staging's ref is fixed here, so no other project, production included, can be
// reached. Each command gets only its own secret, and no secret is printed.
import { appendFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pushMigrations, readPoolerAddress, runCli } from "./hosted-migrations.mjs";

const STAGING_REF = "texcenwknwziuqgunmzr";
const DB_NAME = "STAGING_MIGRATIONS_DB_URL";
const TOKEN_NAME = "STAGING_FUNCTIONS_TOKEN";
const HELP = 'README.md, "Updating staging from GitHub", says what goes in it.';
const FUNCTIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase", "functions");

/** Writes the plain-English result on the run's page (GitHub's job summary). */
function page(title, ...lines) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${title}\n\n${lines.join("\n")}\n`);
}

function stop(message, changed = "Nothing was changed.") {
  console.log(`::error::${message} ${changed}`);
  page("Staging update failed", message, "", `**${changed}**`, "", "Send Claude the link to this page. You don't need to copy anything from it.");
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.some((a) => a !== "--apply")) stop("Unknown argument. The only one is --apply.");
const apply = args.includes("--apply");

if (process.env.GITHUB_REF !== "refs/heads/main") {
  stop('Staging is updated only from main. Run the workflow again and leave "Use workflow from" on main.');
}

const dbValue = (process.env[DB_NAME] ?? "").trim();
const token = (process.env[TOKEN_NAME] ?? "").trim();
for (const [name, value] of [[DB_NAME, dbValue], [TOKEN_NAME, token]]) {
  if (!value) stop(`${name} is not set. Add it on GitHub under Settings → Secrets and variables → Actions → New repository secret. ${HELP}`);
}
const address = readPoolerAddress(dbValue, STAGING_REF);
if (!address) {
  stop(`${DB_NAME} is not staging's Session pooler address. It must have the user postgres.${STAGING_REF}, port 5432 and the real password (special characters percent-encoded). ${HELP}`);
}
// Supabase's limited tokens start with sbp_fc; an old one reaches every project of the account.
if (!/^sbp_fc[A-Za-z0-9_]{20,}$/.test(token)) {
  stop(`${TOKEN_NAME} is not a token limited to one project. ${HELP}`);
}

const { [DB_NAME]: _db, [TOKEN_NAME]: _token, ...cleanEnv } = process.env;
const hide = [...address.hide, token];
const push = (...flags) => pushMigrations({ url: address.url, hide }, flags, cleanEnv);
const functionsCli = (...cliArgs) => {
  const r = runCli(["functions", ...cliArgs], { hide, env: { ...cleanEnv, SUPABASE_ACCESS_TOKEN: token } });
  if (!r.ok) console.log(r.safe);
  return r;
};

/** Staging's functions as a Map of name → { status, version }, or null when they can't be read. */
function stagingFunctions() {
  const { ok, answer } = functionsCli("list", `--remote=${STAGING_REF}`);
  if (!ok || !Array.isArray(answer?.functions)) return null;
  return new Map(answer.functions.map((f) => [String(f.slug), { status: String(f.status), version: Number(f.version) }]));
}

const wanted = readdirSync(FUNCTIONS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && /^[A-Za-z][\w-]*$/.test(d.name) && existsSync(join(FUNCTIONS_DIR, d.name, "index.ts")))
  .map((d) => d.name)
  .sort();
if (wanted.length === 0) stop("No edge function was found in supabase/functions.");

console.log("Migrations staging is missing (nothing is changed by this list):");
const waiting = push("--dry-run");
if (!waiting.ok) stop("Could not read staging's migration history.");

const before = stagingFunctions();
if (!before) stop("Could not read staging's edge functions.");
const functionLines = wanted.map((f) => `${f}: ${before.has(f) ? `on staging (version ${before.get(f).version})` : "not on staging yet"}`);
for (const f of before.keys()) if (!wanted.includes(f)) functionLines.push(`${f}: on staging but not in this commit; left alone`);
console.log(`\nEdge functions:\n${functionLines.map((l) => `  ${l}`).join("\n")}`);

const n = waiting.files.length;
const files = waiting.files.map((f) => `- \`${f}\``);

if (!apply) {
  console.log('\nPreview only. To apply this, run the workflow again with "apply" ticked.');
  page(
    "Staging: list only",
    "**Nothing was changed.** This is what an update would do.",
    "",
    waiting.upToDate ? "No database change is waiting." : n === 1 ? "1 database change is waiting:" : `${n || "Some"} database changes are waiting:`,
    ...files,
    "",
    "Edge functions (the small programs that run on Supabase). An update sends the ones in this version:",
    ...functionLines.map((l) => `- ${l}`),
    "",
    "**Next:** to update staging, run it again with the box ticked.",
  );
  process.exit(0);
}

console.log("\nRunning the migrations on staging:");
if (!push("--yes").ok) {
  stop("A database migration failed. Each one is all or nothing, so the failed one left nothing behind.", "Any migration listed before it was applied. No function was deployed.");
}
console.log("\nChecking that none is left:");
const left = push("--dry-run");
if (!left.ok || !left.upToDate) stop("Migrations are still waiting on staging, or the check failed.", "Some migrations may have been applied. No function was deployed.");

console.log(`\nDeploying ${wanted.join(", ")}:`);
const deployed = functionsCli("deploy", ...wanted, `--remote=${STAGING_REF}`, "--use-api", "--yes");
if (!deployed.ok) stop("Deploying the edge functions failed.", "The migrations were applied. Some functions may have been deployed.");
console.log(deployed.safe);

const now = stagingFunctions();
const missing = wanted.filter((f) => now?.get(f)?.status !== "ACTIVE");
if (missing.length) stop(`After the deploy, these edge functions are not running on staging, or the check failed: ${missing.join(", ")}.`, "The migrations were applied and the deploy was sent.");

console.log("\nStaging has every migration and function in this commit.");
page(
  "Staging is up to date",
  n ? "Database changes applied:" : "No database change was waiting.",
  ...files,
  "",
  `Edge functions deployed: ${wanted.join(", ")}.`,
  "",
  "**Next:** tell Claude that staging is updated. Claude then starts the staging test run.",
);
