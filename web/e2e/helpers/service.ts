// Service reads for the e2e harness: spec 00-sdlc-foundations, FR-5. Tester-owned.
// Node only: supabase-js with the service key, created only after guard().
// Never Playwright's `request` fixture (traces record it).
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { guard } from "../fixtures/guard";
import { authUserIds, makeServiceClient, readBootstrap } from "../fixtures/reset";
import { fixtureEmails } from "../fixtures/users";
import { e2eTarget, serviceRoleKey, supabaseUrl } from "./env";

let client: SupabaseClient | null = null;

/** The guarded service-role client for the configured target. */
export function service(): SupabaseClient {
  if (client) return client;
  const target = e2eTarget();
  const url = supabaseUrl();
  guard({ supabaseUrl: url, emails: fixtureEmails(), target });
  client = makeServiceClient(url, serviceRoleKey());
  return client;
}

export function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export type ProtectedSnapshot = {
  /** Non-fixture staff_users rows, every column, ordered by user_id. */
  staffUsersHash: string;
  staffUsersCount: number;
  /** settings.bootstrap_super_admins, in order. */
  bootstrap: string[];
  /** The non-fixture staff_users emails, lower-case, sorted (spec 00b: the dev setup checks
   * regression@pulsebay.in is among them). Kept in memory only; never written to the record. */
  nonFixtureEmails: string[];
};

/** What the reset must never change: every non-fixture staff_users row and the bootstrap list. */
export async function protectedSnapshot(db: SupabaseClient = service()): Promise<ProtectedSnapshot> {
  const fixtures = new Set(fixtureEmails());
  const rows: Record<string, unknown>[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await db.from("staff_users").select("*").order("user_id").range(from, from + size - 1);
    if (error) throw new Error(`Snapshot: reading staff_users failed: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < size) break;
  }
  const others = rows.filter((r) => !fixtures.has(String(r.email).toLowerCase()));
  return {
    staffUsersHash: sha256(others),
    staffUsersCount: others.length,
    bootstrap: await readBootstrap(db),
    nonFixtureEmails: others.map((r) => String(r.email).toLowerCase()).sort(),
  };
}

export type FixtureState = {
  userId: string | null;
  row: { role: string; status: string; kyc_verifier: boolean; full_name: string } | null;
  locationCodes: string[];
  factorCount: number;
  openInvites: number;
};

/** The state of one fixture user, read with the service key. */
export async function fixtureState(email: string, db: SupabaseClient = service()): Promise<FixtureState> {
  const userId = (await authUserIds(db, [email])).get(email) ?? null;
  const inv = await db.from("staff_invites").select("id").eq("email", email).is("accepted_at", null).is("revoked_at", null);
  if (inv.error) throw new Error(`Reading staff_invites failed: ${inv.error.message}`);
  if (!userId) return { userId, row: null, locationCodes: [], factorCount: 0, openInvites: inv.data.length };

  const row = await db.from("staff_users").select("role, status, kyc_verifier, full_name").eq("user_id", userId).maybeSingle();
  if (row.error) throw new Error(`Reading staff_users failed: ${row.error.message}`);
  const locs = await db.from("staff_user_locations").select("locations(code)").eq("user_id", userId);
  if (locs.error) throw new Error(`Reading staff_user_locations failed: ${locs.error.message}`);
  const factors = await db.auth.admin.mfa.listFactors({ userId });
  if (factors.error) throw new Error(`Listing MFA factors failed: ${factors.error.message}`);

  const locationCodes = (locs.data as unknown as { locations: { code: string } | null }[])
    .map((l) => l.locations?.code ?? "?").sort();
  return { userId, row: row.data, locationCodes, factorCount: factors.data.factors.length, openInvites: inv.data.length };
}
