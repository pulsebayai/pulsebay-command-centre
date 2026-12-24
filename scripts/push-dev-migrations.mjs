#!/usr/bin/env node
// 06a: applies the repo's waiting migrations to dev, and only to dev. Run by
// .github/workflows/migrate-dev.yml; not meant for a laptop. Node built-ins only.
//
// Usage: DEV_MIGRATIONS_DB_URL=... node scripts/push-dev-migrations.mjs [--apply]
//   without --apply: lists the migrations dev is missing and changes nothing;
//   with --apply: lists them, applies them, then checks that none is left.
//
// The address must be exactly dev's Session pooler address: user postgres.<dev ref>, a Supabase
// pooler host, port 5432, database postgres, and no option but sslmode=require. The pooler picks
// the project from the user name, so no other project can be reached. The CLI gets an address
// rebuilt from the checked parts, always with sslmode=require. Nothing of the address is
// printed: the CLI's output has the password removed and goes through mask-error.mjs.
import { spawnSync } from "node:child_process";
import { maskError } from "./mask-error.mjs";

const DEV_REF = "jaqwsprupfztbsondmpc";
const NAME = "DEV_MIGRATIONS_DB_URL";
// The password may hold only characters that need no percent-encoding there, or valid %XX codes.
const DEV_URL_RE = new RegExp(
  `^postgres(?:ql)?://postgres\\.${DEV_REF}:((?:[A-Za-z0-9._~!$&'()*+,;=-]|%[0-9A-Fa-f]{2})+)` +
    "@(aws-\\d+-[a-z0-9-]+\\.pooler\\.supabase\\.com):5432/postgres(?:\\?sslmode=require)?$",
);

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
const match = DEV_URL_RE.exec(value);
if (!match) {
  stop(
    `${NAME} is not dev's Session pooler address, so nothing was run. It must have the user postgres.${DEV_REF}, port 5432 and the real password ` +
      '(special characters percent-encoded). README.md, "Applying migrations to dev from GitHub", says where to copy it.',
  );
}
const [, password, host] = match;
const url = `postgresql://postgres.${DEV_REF}:${password}@${host}:5432/postgres?sslmode=require`;

let decoded = password;
try {
  decoded = decodeURIComponent(password);
} catch {
  // Valid %XX codes that aren't UTF-8: only the typed form can be removed.
}

/** Runs `supabase db push` with extra flags, prints its masked output, and returns { ok, text }. */
function push(...flags) {
  const r = spawnSync("supabase", ["db", "push", `--remote=${url}`, "--skip-vault", ...flags], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
  const text = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  // Whole addresses first, so removing the password can't break one up and leave its host.
  const safe = maskError(text.replaceAll(url, "<url removed>").replaceAll(password, "<removed>").replaceAll(decoded, "<removed>"));
  console.log(safe.trimEnd());
  if (r.error) console.log(`The Supabase CLI could not be started (${r.error.code}).`);
  return { ok: r.status === 0, text };
}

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
if (!left.ok || !/"upToDate"\s*:\s*true/.test(left.text)) stop("Migrations are still waiting on dev, or the check failed. See the list above.");
console.log("Dev has every migration in this branch.");
