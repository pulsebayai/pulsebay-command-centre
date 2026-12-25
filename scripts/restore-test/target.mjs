// 09: decides whether an address may be used for the restore test, before anything connects.
// Only the one project set as the drill project is accepted. Dev, staging and production are
// refused even if one of them is set there by mistake. Node built-ins only.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readPoolerAddress } from "../hosted-migrations.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// Dev and staging. The two files below add to these: the projects Claude's commands may reach, and
// the ones the live app talks to, which production joins before its first release.
const KNOWN = ["jaqwsprupfztbsondmpc", "texcenwknwziuqgunmzr"];

/** Every project that is not for drills, or null when either file can't be read or names none. */
function knownRefs(root) {
  try {
    const allowed = readFileSync(join(root, ".claude", "hooks", "allowed-supabase-refs"), "utf8").match(/^[a-z]{20}$/gm);
    const live = [...readFileSync(join(root, "web", "vercel.json"), "utf8").matchAll(/\/\/([a-z]{20})\.supabase\.co/g)].map((m) => m[1]);
    return allowed && live.length ? new Set([...KNOWN, ...allowed, ...live]) : null;
  } catch {
    return null;
  }
}

/**
 * Checks `value` (DRILL_DB_URL) for the drill project `ref`. Returns { ok: true, url, hide, pg },
 * where `pg` is the address as libpq variables and `hide` the strings to keep out of any output,
 * or { ok: false, reason }. The reason shows nothing of the address.
 */
export function readTarget({ value, ref, root = ROOT }) {
  const no = (reason) => ({ ok: false, reason: `${reason} Nothing was run.` });
  if (typeof ref !== "string" || !/^[a-z]{20}$/.test(ref)) return no("No drill project is set (DRILL_REF in scripts/restore-test.mjs).");
  const known = knownRefs(root);
  if (!known) return no("The known projects could not be read, so the target can't be checked.");
  if (known.has(ref)) return no("DRILL_REF is dev, staging or production, not a drill project.");
  const text = (value ?? "").trim();
  if (!text) return no("DRILL_DB_URL is not set. sdlc/releases/restore-runbook.md says what goes in it.");
  const address = readPoolerAddress(text, ref);
  if (!address) return no("DRILL_DB_URL is not the drill project's Session pooler address. sdlc/releases/restore-runbook.md says where to copy it.");
  const decoded = address.hide[2];
  const { hostname, port } = new URL(address.url);
  return {
    ok: true, ...address,
    pg: { PGHOST: hostname, PGPORT: port, PGUSER: `postgres.${ref}`, PGPASSWORD: decoded, PGDATABASE: "postgres", PGSSLMODE: "require" },
  };
}
