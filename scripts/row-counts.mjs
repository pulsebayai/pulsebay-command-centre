#!/usr/bin/env node
// 00c FR-7: row counts before and after the prod-rules rehearsal, to prove it wrote nothing.
// Node built-ins and global fetch only.
//
// Usage:
//   node scripts/row-counts.mjs snapshot --out <file>     (reads E2E_SUPABASE_URL, E2E_SERVICE_ROLE_KEY)
//   node scripts/row-counts.mjs compare <before> <after>
//
// snapshot refuses, with no request, unless E2E_SUPABASE_URL is exactly the staging project
// (https: only, no port) or a local stack on 127.0.0.1 / localhost. Dev, prod and every other
// host are refused; hosts are compared with new URL(u).hostname exactly, and a URL with a user,
// a path, a query or a fragment is refused. For each table below it sends
// HEAD /rest/v1/<t>?select=* with "Prefer: count=exact", checks the status is 200 or 206, then
// reads the total from Content-Range. For auth users it sends
// GET /auth/v1/admin/users?page=1&per_page=1, checks for 200, and reads the total from the
// X-Total-Count header only (no fallback to the body). It writes { <table>: <count> } (10 keys).
// The service key goes as `apikey` and as a Bearer token on every request (REST and auth): with a
// legacy JWT key the local gateway does not add the Bearer, and PostgREST then treats the call as
// `anon` (step 3d F1). It is never printed.
//
// compare exits 1 on any difference, printing "<table>: <before> → <after>"; otherwise it prints
// "Row counts: 0 rows created or removed (<n> tables)".
//
// Test-only interface: run(argv, { env, fetch, sleep, now, stdout, stderr }) → exit code (uses
// env, fetch, stdout, stderr). Importing the module runs nothing.
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// The staging project (owner step A, 2026-12-21). Not secret. Must equal guard.ts's constant.
export const STAGING_SUPABASE_URL = "https://texcenwknwziuqgunmzr.supabase.co";
const STAGING_HOST = new URL(STAGING_SUPABASE_URL).hostname;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

// Every table the hosted service_role can read (20261208000007), in this order.
const TABLES = ["staff_users", "staff_invites", "staff_user_locations", "settings", "locations", "leads", "lead_activities", "tariffs", "audit_events"];
const AUTH_KEY = "auth.users";
const USAGE = "usage: node scripts/row-counts.mjs snapshot --out <file> | compare <before> <after>";

// The origin to call, or null when the URL is not allowed.
export function allowedOrigin(raw) {
  if (typeof raw !== "string" || raw === "") return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.username || u.password || u.search || u.hash) return null;
  if (u.pathname !== "/" && u.pathname !== "") return null;
  if (u.hostname === STAGING_HOST) {
    return u.protocol === "https:" && u.port === "" ? u.origin : null;
  }
  if (LOCAL_HOSTS.has(u.hostname)) {
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  }
  return null;
}

class CountError extends Error {}

async function snapshot(out, { env, fetch, stdout }) {
  const origin = allowedOrigin(env.E2E_SUPABASE_URL);
  if (!env.E2E_SUPABASE_URL) throw new CountError("E2E_SUPABASE_URL is not set");
  if (!origin) {
    throw new CountError("E2E_SUPABASE_URL is not the staging project or a local stack (127.0.0.1 or localhost); refusing to count rows anywhere else, dev and prod included");
  }
  const key = env.E2E_SERVICE_ROLE_KEY;
  if (!key) throw new CountError("E2E_SERVICE_ROLE_KEY is not set");

  const call = async (url, init, what) => {
    try {
      return await fetch(url, init);
    } catch {
      throw new CountError(`${what}: the request to ${origin} failed`);
    }
  };

  const counts = {};
  for (const t of TABLES) {
    const res = await call(`${origin}/rest/v1/${t}?select=*`, { method: "HEAD", headers: { apikey: key, Authorization: `Bearer ${key}`, Prefer: "count=exact" } }, t);
    if (res.status !== 200 && res.status !== 206) throw new CountError(`${t}: status ${res.status}, expected 200 or 206`);
    const range = res.headers.get("content-range");
    const m = typeof range === "string" ? range.trim().match(/^(?:\d+-\d+|\*)\/(\d+)$/) : null;
    if (!m) throw new CountError(`${t}: no total in Content-Range (${range === null ? "header missing" : JSON.stringify(range.slice(0, 40))})`);
    counts[t] = Number(m[1]);
  }

  const res = await call(
    `${origin}/auth/v1/admin/users?page=1&per_page=1`,
    { method: "GET", headers: { apikey: key, Authorization: `Bearer ${key}` } },
    "auth users",
  );
  try { await res.body?.cancel(); } catch { /* nothing to read */ }
  if (res.status !== 200) throw new CountError(`auth users: status ${res.status}, expected 200`);
  const total = res.headers.get("x-total-count");
  if (total === null || !/^\d+$/.test(total.trim())) {
    throw new CountError(`auth users: the X-Total-Count header is ${total === null ? "missing" : `not a number (${JSON.stringify(total.slice(0, 20))})`}`);
  }
  counts[AUTH_KEY] = Number(total.trim());

  writeFileSync(out, `${JSON.stringify(counts, null, 2)}\n`);
  stdout.write(`Row counts snapshot (${Object.keys(counts).length} tables) written to ${out}\n`);
  for (const [k, v] of Object.entries(counts)) stdout.write(`  ${k}: ${v}\n`);
}

function readCounts(file) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new CountError(`cannot read row counts from ${file}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new CountError(`${file} does not hold a { table: count } object`);
  for (const [k, v] of Object.entries(data)) {
    if (!Number.isSafeInteger(v) || v < 0) throw new CountError(`${file}: ${k} is not a count`);
  }
  return data;
}

function compare(beforeFile, afterFile, { stdout, stderr }) {
  const before = readCounts(beforeFile);
  const after = readCounts(afterFile);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const diffs = [];
  for (const k of keys) {
    if (!(k in before)) diffs.push(`${k}: missing from ${beforeFile}`);
    else if (!(k in after)) diffs.push(`${k}: missing from ${afterFile}`);
    else if (before[k] !== after[k]) diffs.push(`${k}: ${before[k]} → ${after[k]}`);
  }
  if (diffs.length === 0) {
    stdout.write(`Row counts: 0 rows created or removed (${keys.length} tables)\n`);
    return 0;
  }
  for (const d of diffs) stdout.write(`${d}\n`);
  stderr.write(`Row counts changed: ${diffs.length} difference(s) between ${beforeFile} and ${afterFile}.\n`);
  return 1;
}

export async function run(argv, { env, fetch, stdout, stderr }) {
  const [command, ...rest] = argv;
  try {
    if (command === "snapshot") {
      if (rest.length !== 2 || rest[0] !== "--out" || !rest[1] || rest[1].startsWith("--")) throw new CountError("snapshot needs --out <file>");
      await snapshot(rest[1], { env: env ?? {}, fetch, stdout });
      return 0;
    }
    if (command === "compare") {
      if (rest.length !== 2) throw new CountError("compare needs <before> <after>");
      return compare(rest[0], rest[1], { stdout, stderr });
    }
    throw new CountError(command === undefined ? "no command" : `unknown command ${JSON.stringify(String(command).slice(0, 40))}`);
  } catch (e) {
    stderr.write(`row-counts: ${e instanceof CountError ? e.message : "unexpected error"}.\n`);
    if (!(e instanceof CountError) || /^(no command|unknown|snapshot needs|compare needs)/.test(e.message)) stderr.write(`${USAGE}\n`);
    return 1;
  }
}

function isEntry() {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isEntry()) {
  process.exitCode = await run(process.argv.slice(2), {
    env: process.env,
    fetch: globalThis.fetch,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: Date.now,
    stdout: process.stdout,
    stderr: process.stderr,
  });
}
