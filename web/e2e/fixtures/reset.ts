// Fixture reset: spec 00-sdlc-foundations, FR-5 "Reset" steps 1-5. Tester-owned.
// Runs in Node (the `fixtures` project) with supabase-js and the service key.
// The service key never goes through Playwright's `request` fixture, a browser
// or a trace. guard() runs first, before any network call.
//
// It touches only: the bootstrap list (append only), the five fixture auth
// users and their staff_users / staff_invites / staff_user_locations rows, and
// the MFA factors of the three role fixtures and the speed fixture. The invitee
// is the only thing deleted. The speed fixture (spec 00b FR-6, "E2E Speed Owner",
// staff, no locations) is created and aligned like the staff fixture: invite, then
// createUser. It never signs in.
import { createHash } from "node:crypto";
import { expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { guard } from "./guard";
import { fixtureEmails, fixtureUsers, type FixtureUser, type FixtureUsers } from "./users";

export type ResetOptions = {
  supabaseUrl: string;
  serviceRoleKey: string;
  /** Defaults to process.env.CI (through guard). */
  ci?: string;
  users?: FixtureUsers;
  /** E2E_TARGET, passed on to guard() (00c FR-3.2); omitted, guard() applies 00a's rule. */
  target?: string;
};

type Db = SupabaseClient;
type StaffRow = { user_id: string; email: string; full_name: string; role: string; kyc_verifier: boolean; status: string };

export const BOOTSTRAP_KEY = "bootstrap_super_admins";

/** A Node-only service-role client. Callers must have run guard() first. */
export function makeServiceClient(supabaseUrl: string, serviceRoleKey: string): Db {
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function fail(what: string, error: { message: string } | null | undefined): never {
  throw new Error(`Reset: ${what} failed: ${error?.message ?? "no data"}`);
}

export async function resetFixtures({ supabaseUrl, serviceRoleKey, ci, users = fixtureUsers, target }: ResetOptions): Promise<void> {
  // Guard first: no client, no fetch before this line.
  guard({ supabaseUrl, emails: fixtureEmails(users), ci, target });
  const db = makeServiceClient(supabaseUrl, serviceRoleKey);

  // 1. The super fixture is on the bootstrap list (append only; write only on change).
  await ensureBootstrap(db, users.super.email);

  const locationIds = await locationIdsByCode(db, [users.super, users.staff, users.landlord, users.speed].flatMap((u) => u.locationCodes));
  const authIds = await authUserIds(db, fixtureEmails(users));

  // 2-3. The role fixtures and the speed fixture exist with the role, status, KYC flag, name
  // and locations at reset.
  const superId = await ensureFixture(db, users.super, authIds.get(users.super.email), null, locationIds);
  for (const u of [users.staff, users.landlord, users.speed]) {
    await ensureFixture(db, u, authIds.get(u.email), superId, locationIds);
  }

  // 4. No MFA factors on the three role fixtures (auth.setup enrols them again) or on the
  // speed fixture (it never signs in, so this only keeps it that way).
  for (const u of [users.super, users.staff, users.landlord, users.speed]) {
    const id = await authUserId(db, u.email);
    if (!id) throw new Error(`Reset: ${u.email} has no auth user after the reset`);
    await deleteFactors(db, id, u.email);
  }

  // 5. The invitee has no account and no open invite.
  const inviteeId = authIds.get(users.invitee.email);
  if (inviteeId) {
    const { error } = await db.auth.admin.deleteUser(inviteeId);
    if (error) fail(`deleting the auth user ${users.invitee.email}`, error);
  }
  await revokeOpenInvites(db, users.invitee.email);
}

// ── Step 1 ────────────────────────────────────────────────────────────────
export async function readBootstrap(db: Db): Promise<string[]> {
  const { data, error } = await db.from("settings").select("value").eq("key", BOOTSTRAP_KEY).maybeSingle();
  if (error) fail(`reading settings.${BOOTSTRAP_KEY}`, error);
  if (!data) throw new Error(`Reset: settings.${BOOTSTRAP_KEY} is missing (seed.sql adds it)`);
  const value: unknown = data.value;
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
    throw new Error(`Reset: settings.${BOOTSTRAP_KEY} is not a list of emails`);
  }
  return value as string[];
}

async function ensureBootstrap(db: Db, email: string): Promise<void> {
  const list = await readBootstrap(db);
  if (list.some((e) => e.toLowerCase() === email)) return;
  const { error } = await db.from("settings").update({ value: [...list, email] }).eq("key", BOOTSTRAP_KEY);
  if (error) fail(`appending ${email} to settings.${BOOTSTRAP_KEY}`, error);
}

// ── Lookups ───────────────────────────────────────────────────────────────
async function locationIdsByCode(db: Db, codes: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (codes.length === 0) return map;
  const { data, error } = await db.from("locations").select("id, code").in("code", codes);
  if (error) fail("reading locations", error);
  for (const r of data ?? []) map.set(r.code as string, r.id as string);
  for (const c of codes) if (!map.has(c)) throw new Error(`Reset: location ${c} not found (seed.sql adds it)`);
  return map;
}

/** Auth user ids for the given emails (lower-case), paging through every auth user. */
export async function authUserIds(db: Db, emails: string[]): Promise<Map<string, string>> {
  const wanted = new Set(emails.map((e) => e.toLowerCase()));
  const found = new Map<string, string>();
  const perPage = 1000;
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage });
    if (error) fail("listing auth users", error);
    for (const u of data.users) {
      const e = (u.email ?? "").toLowerCase();
      if (wanted.has(e)) found.set(e, u.id);
    }
    if (data.users.length < perPage) break;
  }
  return found;
}

async function authUserId(db: Db, email: string): Promise<string | undefined> {
  return (await authUserIds(db, [email])).get(email);
}

async function staffRow(db: Db, userId: string): Promise<StaffRow | null> {
  const { data, error } = await db.from("staff_users")
    .select("user_id, email, full_name, role, kyc_verifier, status").eq("user_id", userId).maybeSingle();
  if (error) fail("reading staff_users", error);
  return (data as StaffRow | null) ?? null;
}

// ── Steps 2-3 ─────────────────────────────────────────────────────────────
async function revokeOpenInvites(db: Db, email: string): Promise<void> {
  const { error } = await db.from("staff_invites").update({ revoked_at: new Date().toISOString() })
    .eq("email", email).is("accepted_at", null).is("revoked_at", null);
  if (error) fail(`revoking open invites for ${email}`, error);
}

async function createInvite(db: Db, u: FixtureUser, invitedBy: string, locationIds: Map<string, string>): Promise<void> {
  if (u.role !== "staff" && u.role !== "landlord") throw new Error(`Reset: no invite for role ${u.role}`);
  await revokeOpenInvites(db, u.email);
  const { error } = await db.from("staff_invites").insert({
    email: u.email,
    full_name: u.fullName,
    role: u.role,
    kyc_verifier: false,
    location_ids: u.role === "landlord" ? u.locationCodes.map((c) => locationIds.get(c)) : [],
    invited_by: invitedBy,
  });
  if (error) fail(`inviting ${u.email}`, error);
}

async function createAuthUser(db: Db, email: string): Promise<string> {
  // createUser sends no email.
  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
  if (error || !data.user) fail(`creating the auth user ${email}`, error);
  return data.user.id;
}

/** Steps 2 and 3 for one role fixture; returns its user id. */
async function ensureFixture(db: Db, u: FixtureUser, existingId: string | undefined, superId: string | null,
  locationIds: Map<string, string>): Promise<string> {
  const isSuper = u.role === "super_admin";
  if (!isSuper && !superId) throw new Error("Reset: the super fixture must exist before the others");
  let id = existingId;

  if (!id) {
    // 2. Missing auth user: invite (staff, landlord), then create; the auth trigger makes staff_users.
    if (isSuper) await revokeOpenInvites(db, u.email); // so the trigger takes the bootstrap path
    else await createInvite(db, u, superId as string, locationIds);
    id = await createAuthUser(db, u.email);
  }

  let row = await staffRow(db, id);
  if (!row) {
    // 3. Auth user without a staff_users row.
    if (isSuper) {
      // No lead can reference a missing row, so delete and recreate through the bootstrap path.
      const { error } = await db.auth.admin.deleteUser(id);
      if (error) fail(`deleting the auth user ${u.email}`, error);
      await revokeOpenInvites(db, u.email);
      id = await createAuthUser(db, u.email);
    } else {
      await createInvite(db, u, superId as string, locationIds);
      const { data, error } = await db.rpc("apply_invite_for_existing", { p_email: u.email });
      if (error) fail(`apply_invite_for_existing(${u.email})`, error);
      if (data !== true) throw new Error(`Reset: apply_invite_for_existing(${u.email}) returned ${JSON.stringify(data)}`);
    }
    row = await staffRow(db, id);
    if (!row) throw new Error(`Reset: ${u.email} has no staff_users row after it was created`);
  }

  // 3. Align the row (write only on change, so the audit log isn't flooded).
  const want = { role: u.role as string, status: "active", kyc_verifier: false, full_name: u.fullName };
  if (row.role !== want.role || row.status !== want.status || row.kyc_verifier !== want.kyc_verifier || row.full_name !== want.full_name) {
    const { error } = await db.from("staff_users").update({ ...want, updated_at: new Date().toISOString() }).eq("user_id", id);
    if (error) fail(`aligning staff_users for ${u.email}`, error);
  }
  await alignLocations(db, id, u, locationIds);
  return id;
}

async function alignLocations(db: Db, userId: string, u: FixtureUser, locationIds: Map<string, string>): Promise<void> {
  const want = new Set(u.locationCodes.map((c) => locationIds.get(c) as string));
  const { data, error } = await db.from("staff_user_locations").select("location_id").eq("user_id", userId);
  if (error) fail(`reading staff_user_locations for ${u.email}`, error);
  const have = new Set((data ?? []).map((r) => r.location_id as string));
  const extra = [...have].filter((l) => !want.has(l));
  const missing = [...want].filter((l) => !have.has(l));
  if (extra.length) {
    const del = await db.from("staff_user_locations").delete().eq("user_id", userId).in("location_id", extra);
    if (del.error) fail(`removing locations from ${u.email}`, del.error);
  }
  if (missing.length) {
    const ins = await db.from("staff_user_locations").insert(missing.map((location_id) => ({ user_id: userId, location_id })));
    if (ins.error) fail(`linking locations to ${u.email}`, ins.error);
  }
}

// ── Step 4 ────────────────────────────────────────────────────────────────
async function deleteFactors(db: Db, userId: string, email: string): Promise<void> {
  const { data, error } = await db.auth.admin.mfa.listFactors({ userId });
  if (error) fail(`listing MFA factors of ${email}`, error);
  for (const f of data.factors) {
    const del = await db.auth.admin.mfa.deleteFactor({ id: f.id, userId });
    if (del.error) fail(`deleting an MFA factor of ${email}`, del.error);
  }
}

// ── End-of-run re-hash (spec 00b, AC-8 bullet 2; Test strategy "AC-8 in detail") ──
/** The protected snapshot fields (helpers/service.ts ProtectedSnapshot). */
export type ProtectedState = { staffUsersHash: string; staffUsersCount: number; bootstrap: string[] };

/**
 * Pure. The protected rows at run start (stored in the run-start record) against now
 * (re-hashed by the run-scope teardown). Returns when the non-fixture staff_users count
 * and hash are the same and the bootstrap list keeps every entry at start, in order,
 * with only the super fixture appended. Otherwise throws one line per problem.
 */
export function assertProtectedUnchanged(atStart: ProtectedState, now: ProtectedState, users: FixtureUsers = fixtureUsers): void {
  const problems: string[] = [];
  if (atStart.staffUsersCount !== now.staffUsersCount || atStart.staffUsersHash !== now.staffUsersHash) {
    problems.push(
      `staff_users (non-fixture): ${atStart.staffUsersCount} row(s) sha256 ${atStart.staffUsersHash} at run start, ` +
        `now ${now.staffUsersCount} row(s) sha256 ${now.staffUsersHash}`,
    );
  }
  const kept = now.bootstrap.length >= atStart.bootstrap.length && atStart.bootstrap.every((e, i) => now.bootstrap[i] === e);
  const added = now.bootstrap.slice(atStart.bootstrap.length);
  if (!kept || !added.every((e) => e === users.super.email)) {
    problems.push(`settings.${BOOTSTRAP_KEY}: ${JSON.stringify(atStart.bootstrap)} at run start, now ${JSON.stringify(now.bootstrap)}`);
  }
  if (problems.length > 0) {
    throw new Error(`Protected rows changed during the run:\n${problems.map((p) => `  ${p}`).join("\n")}`);
  }
}

// ── Digests for the run-start record (privacy: the record goes into the evidence) ──
/** What the run-start record stores: counts and sha256 digests, never an address. */
export type ProtectedDigest = { staffUsersHash: string; staffUsersCount: number; bootstrapHash: string; bootstrapCount: number };

/** sha256 of the JSON of the list in order (a reordered list gives another digest). */
function listDigest(list: readonly string[]): string {
  return createHash("sha256").update(JSON.stringify(list)).digest("hex");
}

export function protectedDigest(s: ProtectedState): ProtectedDigest {
  return { staffUsersHash: s.staffUsersHash, staffUsersCount: s.staffUsersCount, bootstrapHash: listDigest(s.bootstrap), bootstrapCount: s.bootstrap.length };
}

/**
 * Pure. As assertProtectedUnchanged, but against the stored digest: the first
 * bootstrapCount entries now must hash to bootstrapHash and anything after them must be
 * the super fixture. Messages carry counts and hashes only, never an address.
 */
export function assertProtectedDigestUnchanged(atStart: ProtectedDigest, now: ProtectedState, users: FixtureUsers = fixtureUsers): void {
  const problems: string[] = [];
  if (atStart.staffUsersCount !== now.staffUsersCount || atStart.staffUsersHash !== now.staffUsersHash) {
    problems.push(
      `staff_users (non-fixture): ${atStart.staffUsersCount} row(s) sha256 ${atStart.staffUsersHash} at run start, ` +
        `now ${now.staffUsersCount} row(s) sha256 ${now.staffUsersHash}`,
    );
  }
  const kept = now.bootstrap.length >= atStart.bootstrapCount && listDigest(now.bootstrap.slice(0, atStart.bootstrapCount)) === atStart.bootstrapHash;
  const added = now.bootstrap.slice(atStart.bootstrapCount);
  if (!kept || !added.every((e) => e === users.super.email)) {
    problems.push(
      `settings.${BOOTSTRAP_KEY}: ${atStart.bootstrapCount} entry(ies) sha256 ${atStart.bootstrapHash} at run start, ` +
        `now ${now.bootstrap.length} entry(ies) sha256 ${listDigest(now.bootstrap)}`,
    );
  }
  if (problems.length > 0) {
    throw new Error(`Protected rows changed during the run:\n${problems.map((p) => `  ${p}`).join("\n")}`);
  }
}

// ── The reset checks on the bootstrap list (fixtures.setup.ts), 00b S4a privacy ──
// The 00a shapes (toEqual of the list prefix, toContain of the super fixture) printed the
// whole list, real super-admin addresses included, on failure. These compare a sha256 of
// the list in order and a boolean, so a failure prints hashes and true/false only. They are
// exactly as strict: JSON of a string list is one-to-one, and includes() is toContain's
// array test (guard.spec.ts runs both shapes on the same inputs).

/** The first before.length entries of after equal before, in order. */
export function expectBootstrapEntriesKept(before: readonly string[], after: readonly string[]): void {
  expect(listDigest(after.slice(0, before.length)), "existing bootstrap_super_admins entries (sha256 of the list in order)").toBe(listDigest(before));
}

/** superEmail is an entry of after. */
export function expectSuperOnBootstrap(after: readonly string[], superEmail: string): void {
  expect(after.includes(superEmail), "the super fixture is on the bootstrap list").toBe(true);
}
