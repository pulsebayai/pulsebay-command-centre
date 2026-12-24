#!/usr/bin/env node
// 06a: applies the repo's waiting migrations to dev, and only to dev. Run by
// .github/workflows/migrate-dev.yml; not meant for a laptop. Node built-ins only.
//
// Usage: DEV_MIGRATIONS_DB_URL=... node scripts/push-dev-migrations.mjs [--apply]
//   without --apply: lists the migrations dev is missing and changes nothing;
//   with --apply: lists them, applies them, then checks that none is left.
//
// The address must be exactly dev's Session pooler address, so no other project can be reached
// (the rule is in hosted-migrations.mjs). Nothing of the address is printed.
import { pushMigrations, readPoolerAddress } from "./hosted-migrations.mjs";

const DEV_REF = "jaqwsprupfztbsondmpc";
const NAME = "DEV_MIGRATIONS_DB_URL";

function stop(message) {
  console.log(`::error::${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.some((a) => a !== "--apply")) stop("Unknown argument. The only one is --apply.");
const apply = args.includes("--apply");

const value = (process.env[NAME] ?? "").trim();
if (!value) {
  stop(
    `${NAME} is not set, so nothing was run. Add it on GitHub under Settings → Secrets and variables → Actions → New repository secret. ` +
      'README.md, "Applying migrations to dev from GitHub", says what goes in it.',
  );
}
const address = readPoolerAddress(value, DEV_REF);
if (!address) {
  stop(
    `${NAME} is not dev's Session pooler address, so nothing was run. It must have the user postgres.${DEV_REF}, port 5432 and the real password ` +
      '(special characters percent-encoded). README.md, "Applying migrations to dev from GitHub", says where to copy it.',
  );
}
const push = (...flags) => pushMigrations(address, flags);

console.log("Migrations dev is missing (nothing is changed by this list):");
if (!push("--dry-run").ok) stop("Could not read dev's migration history. Nothing was changed.");

if (!apply) {
  console.log('Preview only. To apply them, run this workflow again with "apply" ticked.');
  process.exit(0);
}

console.log("\nApplying them to dev:");
if (!push("--yes").ok) stop("A migration failed. Each file is one transaction, so the failed one left nothing behind; any listed before it were applied.");

console.log("\nChecking that none is left:");
const left = push("--dry-run");
if (!left.ok || !left.upToDate) stop("Migrations are still waiting on dev, or the check failed. See the list above.");
console.log("Dev has every migration in this branch.");
