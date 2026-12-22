// Run scope: spec 00-sdlc-foundations, Test strategy row 8 "Run scope" and FR-5
// (guard, fixtures, E2E_RUN_ID). Tester-owned. Wired as `globalTeardown` in
// playwright.config.ts. Read-only: it never inserts, updates or deletes.
//
// Run start comes from the database, not the runner clock. fixtures.setup.ts calls
// recordRunStart() after guard() and before the reset: it reads, per table, the
// latest creation time already stored (a watermark taken from the database's own
// now() values) and writes them, with the run id and Supabase URL, to
// test-results/e2e/run-scope.json. A row created after that read has a later
// creation time than its table's watermark, whatever the runner's clock says.
//
// The teardown then reads every row created after the watermark in staff_users,
// staff_invites, leads, lead_activities (`at`) and tariffs. Each must be:
//   staff_users      a fixture user (users.ts email);
//   staff_invites    for a fixture email, or for an @example.test email and sent by a fixture user;
//   leads            run-tagged: company "E2E Test Co <run id>" or starting "E2E Test Co <run id> ";
//                    or a speed lead (spec 00b FR-6 "Run scope", helpers/speed.ts isSpeedLead):
//                    company exactly ^E2E Speed Co \d{4}$, owner the speed fixture, created
//                    by a fixture user;
//   lead_activities  on a run-tagged lead or a speed lead;
//   tariffs          created by a fixture user.
// Anything else fails the run, naming each row (table, id, identifying field).
//
// It does nothing, and makes no network call, when it must not run:
//   - E2E_TARGET is not local, dev or staging (smoke, prod, unset);
//   - on local only: this run recorded no run start (the fixtures project didn't run or
//     was refused by a guard, e.g. `--project=guards`, `--project=smoke`, or guard.spec's
//     child `--project=fixtures` runs), or the recorded run start belongs to another run
//     id or another Supabase URL.
// On dev and staging (spec 00b FR-3 "Run scope on dev", AC-3; 00c FR-3.3, the same rule) a
// missing or foreign record is an error, not a skip: it throws "Run scope: skipped on dev (…)", still with no network call.
// runScopeDecision() is that decision as a pure function.
// Otherwise guard() runs before any network call, and the service key stays in Node.
//
// End-of-run re-hash (spec 00b, AC-8 bullet 2): fixtures.setup.ts stores the protected
// snapshot in the run-start record as digests only (non-fixture staff_users count and
// sha256, the bootstrap list's count and sha256); after the row check the teardown takes
// the snapshot again and compares (fixtures/reset.ts assertProtectedDigestUnchanged), so
// "unchanged by any run" covers the whole run, not only the reset.
// Privacy: the record and these logs go into the evidence (30 days), so they carry no
// real address: no bootstrap list, and offender lines show a non-.test email only as a
// short sha256.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SupabaseClient } from "@supabase/supabase-js";
import { guard } from "./guard";
import { isHostedTarget } from "../helpers/env";
import { createHash } from "node:crypto";
import { assertProtectedDigestUnchanged, makeServiceClient, protectedDigest, type ProtectedDigest, type ProtectedState } from "./reset";
import { fixtureEmails, fixtureUsers } from "./users";
import { runId } from "../helpers/run-tag";
import { protectedSnapshot } from "../helpers/service";
import { isSpeedLead, speedActivityInScope, type SpeedLeadRow, type SpeedScope } from "../helpers/speed";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const RUN_SCOPE_FILE = path.join(webDir, "test-results", "e2e", "run-scope.json");

const FIXTURE_DOMAIN = "@example.test";
const PAGE = 1000;

/** Each checked table and the column that holds its creation time. */
export const SCOPED_TABLES = {
  staff_users: "created_at",
  staff_invites: "created_at",
  leads: "created_at",
  lead_activities: "at",
  tariffs: "created_at",
} as const;
export type ScopedTable = keyof typeof SCOPED_TABLES;

export type RunStart = {
  runId: string;
  supabaseUrl: string;
  /** Per table: the latest creation time before the reset, as the database returned it (null: the table was empty). */
  watermarks: Record<ScopedTable, string | null>;
  /** The protected snapshot at run start as digests (spec 00b AC-8), re-hashed by the teardown. */
  protected?: ProtectedDigest;
};

const tables = Object.keys(SCOPED_TABLES) as ScopedTable[];

/**
 * Called by fixtures.setup.ts after guard() and before the reset. Reads the
 * database's own latest creation time per table and writes run-scope.json.
 * The timestamps are kept as the database's strings, so no precision is lost.
 */
export async function recordRunStart(db: SupabaseClient, supabaseUrl: string, atStart?: ProtectedState, recordPath: string = RUN_SCOPE_FILE): Promise<RunStart> {
  const watermarks = {} as Record<ScopedTable, string | null>;
  for (const table of tables) {
    const col = SCOPED_TABLES[table];
    const { data, error } = await db.from(table).select(col).order(col, { ascending: false }).limit(1);
    if (error) throw new Error(`Run scope: reading the latest ${table}.${col} failed: ${error.message}`);
    const row = (data ?? [])[0] as Record<string, unknown> | undefined;
    watermarks[table] = row ? String(row[col]) : null;
  }
  const start: RunStart = { runId: runId(), supabaseUrl, watermarks };
  // Digests only: the file goes into the evidence, so no address is written.
  if (atStart) start.protected = protectedDigest(atStart);
  mkdirSync(path.dirname(recordPath), { recursive: true });
  writeFileSync(recordPath, JSON.stringify(start, null, 2) + "\n");
  return start;
}

function readRunStart(recordPath: string = RUN_SCOPE_FILE): RunStart | null {
  let text: string;
  try {
    text = readFileSync(recordPath, "utf8");
  } catch {
    return null;
  }
  const parsed = JSON.parse(text) as RunStart;
  if (!parsed || typeof parsed.runId !== "string" || typeof parsed.supabaseUrl !== "string" || !parsed.watermarks) {
    throw new Error(`Run scope: ${recordPath} is not a run-start record`);
  }
  return parsed;
}

/** Rows created after the table's watermark (all rows if it was empty), every page. */
async function createdSince(db: SupabaseClient, table: ScopedTable, columns: string, watermark: string | null): Promise<Record<string, unknown>[]> {
  const col = SCOPED_TABLES[table];
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = db.from(table).select(columns);
    if (watermark !== null) q = q.gt(col, watermark);
    const { data, error } = await q.order(col, { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw new Error(`Run scope: reading new ${table} rows failed: ${error.message}`);
    const page = (data ?? []) as unknown as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

export function isRunTagged(company: unknown, id: string): boolean {
  const tag = `E2E Test Co ${id}`;
  return typeof company === "string" && (company === tag || company.startsWith(`${tag} `));
}

const q = (v: unknown) => JSON.stringify(v ?? null);

/** An email for an offender line: .test addresses as they are, any other as a short sha256. */
function qEmail(v: unknown): string {
  const e = String(v ?? "").toLowerCase();
  if (e.endsWith(".test")) return q(v);
  return `"<not .test, sha256 ${createHash("sha256").update(e).digest("hex").slice(0, 12)}>"`;
}

/** Every row created since run start that isn't fixture or run-tagged, one line each. */
export async function findOffenders(db: SupabaseClient, start: RunStart): Promise<{ offenders: string[]; checked: number }> {
  const id = start.runId;
  const emails = new Set(fixtureEmails());
  const offenders: string[] = [];
  let checked = 0;

  // Fixture user ids (every fixture that has a staff_users row now).
  const fx = await db.from("staff_users").select("user_id, email").in("email", [...emails]);
  if (fx.error) throw new Error(`Run scope: reading the fixture users failed: ${fx.error.message}`);
  const fixtureIds = new Set((fx.data ?? []).map((r) => String(r.user_id)));
  // Spec 00b FR-6: speed leads pass when owned by the speed fixture and created by a fixture.
  const speedRow = (fx.data ?? []).find((r) => String(r.email).toLowerCase() === fixtureUsers.speed.email);
  const speedScope: SpeedScope = { speedOwnerId: speedRow ? String(speedRow.user_id) : null, fixtureUserIds: fixtureIds };

  const users = await createdSince(db, "staff_users", "user_id, email, created_at", start.watermarks.staff_users);
  checked += users.length;
  for (const r of users) {
    if (!emails.has(String(r.email).toLowerCase())) offenders.push(`staff_users user_id=${r.user_id} email=${qEmail(r.email)}`);
  }

  const invites = await createdSince(db, "staff_invites", "id, email, invited_by, created_at", start.watermarks.staff_invites);
  checked += invites.length;
  for (const r of invites) {
    const email = String(r.email).toLowerCase();
    const ok = emails.has(email) || (email.endsWith(FIXTURE_DOMAIN) && fixtureIds.has(String(r.invited_by)));
    if (!ok) offenders.push(`staff_invites id=${r.id} email=${qEmail(r.email)}`);
  }

  const leads = await createdSince(db, "leads", "id, ref, company, owner_id, created_by, created_at", start.watermarks.leads);
  checked += leads.length;
  for (const r of leads) {
    const lead: SpeedLeadRow = { company: r.company, owner_id: r.owner_id, created_by: r.created_by };
    if (!isRunTagged(r.company, id) && !isSpeedLead(lead, speedScope)) offenders.push(`leads id=${r.id} ref=${q(r.ref)} company=${q(r.company)}`);
  }

  const acts = await createdSince(db, "lead_activities", "id, lead_id, kind, at", start.watermarks.lead_activities);
  checked += acts.length;
  const leadIds = [...new Set(acts.map((a) => String(a.lead_id)))];
  const leadById = new Map<string, { ref: unknown; company: unknown; owner_id: unknown; created_by: unknown }>();
  for (let i = 0; i < leadIds.length; i += 100) {
    const res = await db.from("leads").select("id, ref, company, owner_id, created_by").in("id", leadIds.slice(i, i + 100));
    if (res.error) throw new Error(`Run scope: reading the leads of new lead_activities failed: ${res.error.message}`);
    for (const l of res.data ?? []) leadById.set(String(l.id), { ref: l.ref, company: l.company, owner_id: l.owner_id, created_by: l.created_by });
  }
  for (const r of acts) {
    const lead = leadById.get(String(r.lead_id));
    if (!lead || (!isRunTagged(lead.company, id) && !speedActivityInScope(lead, speedScope))) {
      offenders.push(`lead_activities id=${r.id} kind=${q(r.kind)} lead=${q(lead?.ref ?? r.lead_id)} company=${q(lead?.company)}`);
    }
  }

  const tariffs = await createdSince(db, "tariffs", "id, service_code, reason, created_by, created_at", start.watermarks.tariffs);
  checked += tariffs.length;
  for (const r of tariffs) {
    if (!fixtureIds.has(String(r.created_by))) {
      offenders.push(`tariffs id=${r.id} service_code=${q(r.service_code)} reason=${q(r.reason)}`);
    }
  }

  return { offenders, checked };
}

export const DEV_SKIP_MESSAGE = "Run scope: skipped on dev (the fixtures project recorded no run start for this run)";
export const NO_RECORD_SKIP_MESSAGE = "Run scope: skipped (the fixtures project recorded no run start for this run)";

export type RunScopeDecision = { run: true } | { run: false; message: string };

/**
 * Pure: whether the teardown checks rows. Throws DEV_SKIP_MESSAGE on dev or staging when the record
 * is missing or belongs to another run id or Supabase URL; elsewhere returns today's skip line.
 */
export function runScopeDecision(target: string | undefined, start: RunStart | null, id: string, supabaseUrl: string): RunScopeDecision {
  if (target !== "local" && !isHostedTarget(target)) {
    return { run: false, message: `Run scope: skipped (E2E_TARGET is ${target === undefined ? "unset" : JSON.stringify(target)}, not local, dev or staging)` };
  }
  if (!start || start.runId !== id || start.supabaseUrl !== supabaseUrl) {
    if (isHostedTarget(target)) throw new Error(DEV_SKIP_MESSAGE);
    return { run: false, message: NO_RECORD_SKIP_MESSAGE };
  }
  return { run: true };
}

/** Playwright calls this with its config (no recordPath); guard.spec passes a temp record path. */
export default async function runScopeTeardown(opts?: { recordPath?: string }): Promise<void> {
  const target = process.env.E2E_TARGET;
  const url = (process.env.E2E_SUPABASE_URL ?? "").replace(/\/+$/, "");
  const id = runId();
  const start = target === "local" || isHostedTarget(target) ? readRunStart(opts?.recordPath ?? RUN_SCOPE_FILE) : null;
  const decision = runScopeDecision(target, start, id, url);
  if (!decision.run) {
    console.log(decision.message);
    return;
  }
  if (!start) throw new Error("Run scope: unreachable (no run-start record after the decision)");

  // Guard first: no client, no fetch before this line.
  guard({ supabaseUrl: url, emails: fixtureEmails(), target });
  const key = process.env.E2E_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Run scope: missing E2E_SERVICE_ROLE_KEY");
  const db = makeServiceClient(url, key);

  const { offenders, checked } = await findOffenders(db, start);
  const failures: string[] = [];
  if (offenders.length > 0) {
    failures.push(
      `Run scope: ${offenders.length} row(s) created since run start are not fixture or run-tagged (run id ${id}):\n` +
        offenders.map((o) => `  ${o}`).join("\n"),
    );
  } else {
    console.log(`Run scope: ok, ${checked} row(s) created since run start, all fixture or run-tagged (run id ${id})`);
  }

  // End-of-run re-hash (AC-8): the protected rows are what they were at run start.
  if (!start.protected) {
    failures.push(`Run scope: ${opts?.recordPath ?? RUN_SCOPE_FILE} has no protected snapshot, so the end-of-run re-hash can't run`);
  } else {
    const now = await protectedSnapshot(db);
    try {
      assertProtectedDigestUnchanged(start.protected, now);
      console.log(`Protected rows: unchanged since run start (${now.staffUsersCount} non-fixture staff_users row(s), sha256 ${now.staffUsersHash}; bootstrap list kept)`);
    } catch (e) {
      failures.push(e instanceof Error ? e.message : String(e));
    }
  }
  if (failures.length > 0) throw new Error(failures.join("\n"));
}
