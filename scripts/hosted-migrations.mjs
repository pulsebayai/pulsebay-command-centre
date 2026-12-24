// Shared by push-dev-migrations.mjs, deploy-dev-functions.mjs and update-staging.mjs: checks a
// hosted project's database address or functions token, and runs the Supabase CLI. It names no
// project itself; each caller passes its own fixed ref. Node built-ins only.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { maskError } from "./mask-error.mjs";

/**
 * Checks that `value` is exactly the Session pooler address of project `ref`: user
 * postgres.<ref>, a Supabase pooler host, port 5432, database postgres, and no option but
 * sslmode=require. The pooler picks the project from the user name, so no other project can be
 * reached. Returns null, or { url, hide }: the address rebuilt from the checked parts, always
 * with sslmode=require, and the strings to remove from any output.
 */
export function readPoolerAddress(value, ref) {
  // The password may hold only characters that need no percent-encoding there, or valid %XX codes.
  const match = new RegExp(
    `^postgres(?:ql)?://postgres\\.${ref}:((?:[A-Za-z0-9._~!$&'()*+,;=-]|%[0-9A-Fa-f]{2})+)` +
      "@(aws-\\d+-[a-z0-9-]+\\.pooler\\.supabase\\.com):5432/postgres(?:\\?sslmode=require)?$",
  ).exec(value);
  if (!match) return null;
  const [, password, host] = match;
  const url = `postgresql://postgres.${ref}:${password}@${host}:5432/postgres?sslmode=require`;
  let decoded = password;
  try {
    decoded = decodeURIComponent(password);
  } catch {
    // Valid %XX codes that aren't UTF-8: only the typed form can be removed.
  }
  // Whole addresses first, so removing the password can't break one up and leave its host.
  return { url, hide: [url, password, decoded] };
}

/**
 * Runs the Supabase CLI, always asking for JSON: outside a coding agent it answers in text.
 * Returns { ok, answer, safe }: `answer` is the JSON object it printed, or null; `safe` is all
 * its output with the `hide` strings, hosts and addresses removed.
 */
export function runCli(args, { hide = [], env = process.env } = {}) {
  const r = spawnSync("supabase", [...args, "--output-format", "json"], {
    encoding: "utf8",
    env,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
  let text = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  for (const secret of hide) text = text.replaceAll(secret, "<removed>");
  let safe = maskError(text).trimEnd();
  if (r.error) safe += `\nThe Supabase CLI could not be started (${r.error.code}).`;
  return { ok: r.status === 0, answer: jsonObject(r.stdout ?? ""), safe };
}

/** The last line that is a JSON object, or null. */
function jsonObject(stdout) {
  for (const line of stdout.trim().split("\n").reverse()) {
    try {
      const data = JSON.parse(line);
      if (data && typeof data === "object" && !Array.isArray(data)) return data;
    } catch {
      // Not the JSON line.
    }
  }
  return null;
}

/** `supabase db push` with extra flags. Prints its masked output; returns { ok, upToDate, files }. */
export function pushMigrations({ url, hide }, flags, env) {
  const { ok, answer, safe } = runCli(["db", "push", `--remote=${url}`, "--skip-vault", ...flags], { hide, env });
  console.log(safe);
  const files = Array.isArray(answer?.migrations) ? answer.migrations.filter((f) => /^\d+_[\w-]+\.sql$/.test(f)) : [];
  return { ok, upToDate: answer?.upToDate === true, files };
}

const FUNCTIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase", "functions");

/** Supabase's limited tokens start with sbp_fc; an old one reaches every project of the account. */
export function isLimitedToken(token) {
  return /^sbp_fc[A-Za-z0-9_]{20,}$/.test(token);
}

/** The names of the edge functions in this commit, sorted. */
export function repoFunctions() {
  return readdirSync(FUNCTIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^[A-Za-z][\w-]*$/.test(d.name) && existsSync(join(FUNCTIONS_DIR, d.name, "index.ts")))
    .map((d) => d.name)
    .sort();
}

/** A project's functions, from `functions list`'s answer, as a Map of name → { status, version }; null when unreadable. */
export function readFunctionList({ ok, answer }) {
  if (!ok || !Array.isArray(answer?.functions)) return null;
  return new Map(answer.functions.map((f) => [String(f.slug), { status: String(f.status), version: Number(f.version) }]));
}
