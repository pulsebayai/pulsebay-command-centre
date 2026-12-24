#!/usr/bin/env node
// 06b: deploys this branch's edge functions to dev, and only to dev. Run by
// .github/workflows/deploy-dev-functions.yml; not meant for a laptop. Node built-ins only.
//
// Usage: DEV_FUNCTIONS_TOKEN=... node scripts/deploy-dev-functions.mjs [--apply]
//   without --apply: lists the functions dev has and changes nothing;
//   with --apply: lists them, deploys every function in supabase/functions, then checks that
//   each is active. It never deletes one.
//
// Dev's ref is fixed here and the token must be one that is limited to chosen projects. The
// token is never printed.
import { isLimitedToken, readFunctionList, repoFunctions, runCli } from "./hosted-migrations.mjs";

const DEV_REF = "jaqwsprupfztbsondmpc";
const NAME = "DEV_FUNCTIONS_TOKEN";
const HELP = 'README.md, "Deploying edge functions to dev from GitHub", says what goes in it.';

function stop(message, changed = "Nothing was changed.") {
  console.log(`::error::${message} ${changed}`);
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.some((a) => a !== "--apply")) stop("Unknown argument. The only one is --apply.");
const apply = args.includes("--apply");

const { [NAME]: value = "", ...cleanEnv } = process.env;
const token = value.trim();
if (!token) stop(`${NAME} is not set. Add it on GitHub under Settings → Secrets and variables → Actions → New repository secret. ${HELP}`);
if (!isLimitedToken(token)) stop(`${NAME} is not a token limited to one project. ${HELP}`);

const functionsCli = (...cliArgs) => {
  const r = runCli(["functions", ...cliArgs], { hide: [token], env: { ...cleanEnv, SUPABASE_ACCESS_TOKEN: token } });
  if (!r.ok) console.log(r.safe);
  return r;
};
const devFunctions = () => readFunctionList(functionsCli("list", `--remote=${DEV_REF}`));

const wanted = repoFunctions();
if (wanted.length === 0) stop("No edge function was found in supabase/functions.");

const before = devFunctions();
if (!before) stop("Could not read dev's edge functions.");
console.log("Edge functions (nothing is changed by this list):");
for (const f of wanted) console.log(`  ${f}: ${before.has(f) ? `on dev (version ${before.get(f).version})` : "not on dev yet"}`);
for (const f of before.keys()) if (!wanted.includes(f)) console.log(`  ${f}: on dev but not in this branch; left alone`);

if (!apply) {
  console.log('\nPreview only. To deploy them, run this workflow again with "apply" ticked.');
  process.exit(0);
}

console.log(`\nDeploying ${wanted.join(", ")}:`);
const deployed = functionsCli("deploy", ...wanted, `--remote=${DEV_REF}`, "--use-api", "--yes");
if (!deployed.ok) stop("Deploying the edge functions failed.", "Some functions may have been deployed.");
console.log(deployed.safe);

const now = devFunctions();
const missing = wanted.filter((f) => now?.get(f)?.status !== "ACTIVE");
if (missing.length) stop(`After the deploy, these edge functions are not running on dev, or the check failed: ${missing.join(", ")}.`, "The deploy was sent.");
console.log("\nDev has every function in this branch.");
