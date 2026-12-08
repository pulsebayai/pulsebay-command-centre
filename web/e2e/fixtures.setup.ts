// Project `fixtures`: spec 00-sdlc-foundations, FR-5 "Reset" and Test strategy
// row 8 "Before/after". Node only (no browser). Tester-owned.
//
// 1. guard() before any network call (refuses any host but the local stack, or
//    dev with CI=true, and any fixture email not ending @example.test).
// 1b. Record run start from the database (per-table latest creation time) for the
//     run-scope teardown (fixtures/run-scope.teardown.ts); read-only.
// 2. Snapshot every non-fixture staff_users row and the bootstrap_super_admins list.
// 3. Reset the fixture users (fixtures/reset.ts, steps 1-5).
// 4. Snapshot again: the non-fixture rows are identical, and the bootstrap list
//    keeps every existing entry in order (the reset may only append the super fixture).
// 5. The fixtures are in their reset state.
import { expect, test as setup } from "@playwright/test";
import { guard } from "./fixtures/guard";
import { resetFixtures } from "./fixtures/reset";
import { recordRunStart } from "./fixtures/run-scope.teardown";
import { fixtureEmails, fixtureUsers, roleKeys } from "./fixtures/users";
import { e2eTarget, serviceRoleKey, supabaseUrl } from "./helpers/env";
import { fixtureState, protectedSnapshot, service } from "./helpers/service";

setup("reset the fixture users; nothing else changes", async () => {
  e2eTarget();
  const url = supabaseUrl();
  guard({ supabaseUrl: url, emails: fixtureEmails() });
  await recordRunStart(service(), url);

  const before = await protectedSnapshot(service());
  await resetFixtures({ supabaseUrl: url, serviceRoleKey: serviceRoleKey() });
  const after = await protectedSnapshot(service());

  expect(after.staffUsersCount, "non-fixture staff_users row count").toBe(before.staffUsersCount);
  expect(after.staffUsersHash, "non-fixture staff_users rows (sha256)").toBe(before.staffUsersHash);
  expect(after.bootstrap.slice(0, before.bootstrap.length), "existing bootstrap_super_admins entries").toEqual(before.bootstrap);
  const added = after.bootstrap.slice(before.bootstrap.length);
  expect(added.every((e) => e === fixtureUsers.super.email), "only the super fixture may be appended").toBe(true);
  expect(after.bootstrap, "the super fixture is on the bootstrap list").toContain(fixtureUsers.super.email);

  for (const key of roleKeys) {
    const u = fixtureUsers[key];
    const s = await fixtureState(u.email);
    expect(s.userId, `${u.email} has an auth user`).not.toBeNull();
    expect(s.row, `${u.email} staff_users row`).toEqual({ role: u.role, status: "active", kyc_verifier: false, full_name: u.fullName });
    expect(s.locationCodes, `${u.email} locations`).toEqual([...u.locationCodes].sort());
    expect(s.factorCount, `${u.email} MFA factors`).toBe(0);
  }
  const invitee = await fixtureState(fixtureUsers.invitee.email);
  expect(invitee.userId, "the invitee has no auth user").toBeNull();
  expect(invitee.openInvites, "the invitee has no open invite").toBe(0);
});
