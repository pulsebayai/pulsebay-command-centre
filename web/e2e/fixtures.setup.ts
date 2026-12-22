// Project `fixtures`: spec 00-sdlc-foundations, FR-5 "Reset" and Test strategy
// row 8 "Before/after". Node only (no browser). Tester-owned.
//
// 1. guard() before any network call, with E2E_TARGET (00c FR-3.2: local ⇔ the local stack,
//    dev or staging ⇔ that project's host with CI=true; any fixture email not ending
//    @example.test refused).
// 1a. With E2E_BASE_URL unset, guardBuild() (spec 00b FR-3 N3): the built app (build-target.json
//     in web/dist) points at the same Supabase origin; file reads only. With E2E_BASE_URL set
//     (staging's Preview), guardDeployed() (00c FR-3.2): the Preview's /build-target.json names
//     the same origin and appEnv = the target; its only request goes to the app host.
// 1b. Record run start from the database (per-table latest creation time) for the
//     run-scope teardown (fixtures/run-scope.teardown.ts); read-only. The record also
//     holds the step-2 snapshot as digests only (the non-fixture staff_users count and
//     sha256, the bootstrap list's count and sha256; no address), which the teardown
//     compares at the end of the run (spec 00b AC-8).
// 2. Snapshot every non-fixture staff_users row and the bootstrap_super_admins list.
//    On E2E_TARGET=dev or staging, the hosted checks' sign-in account (spec 00b FR-5) must
//    be among the non-fixture rows, so the hash covers it.
// 3. Reset the fixture users (fixtures/reset.ts, steps 1-5).
// 4. Snapshot again: the non-fixture rows are identical, and the bootstrap list
//    keeps every existing entry in order (the reset may only append the super fixture).
//    The list checks compare a sha256 and booleans, so a failure prints no address.
// 5. The fixtures are in their reset state (the role fixtures, the speed fixture of spec 00b
//    FR-6, and the invitee).
import { expect, test as setup } from "@playwright/test";
import { buildDistDir, guard, guardBuild, guardDeployed } from "./fixtures/guard";
import { expectBootstrapEntriesKept, expectSuperOnBootstrap, resetFixtures } from "./fixtures/reset";
import { recordRunStart } from "./fixtures/run-scope.teardown";
import { fixtureEmails, fixtureUsers, roleKeys } from "./fixtures/users";
import { e2eTarget, isHostedTarget, serviceRoleKey, supabaseUrl } from "./helpers/env";
import { fixtureState, protectedSnapshot, service } from "./helpers/service";

// Spec 00b FR-5 / AC-8: the one real address, a non-fixture staff_users row on dev and staging.
const REGRESSION_ACCOUNT = "regression@pulsebay.in";

setup("reset the fixture users; nothing else changes", async () => {
  const target = e2eTarget();
  const url = supabaseUrl();
  guard({ supabaseUrl: url, emails: fixtureEmails(), target });
  if (process.env.E2E_BASE_URL) {
    await guardDeployed({ baseUrl: process.env.E2E_BASE_URL, supabaseUrl: url, expectAppEnv: target, target: "staging" });
  } else {
    guardBuild({ supabaseUrl: url, distDir: buildDistDir() });
  }

  const before = await protectedSnapshot(service());
  if (isHostedTarget(target)) {
    // A boolean with a label that names no address, so neither this account nor the other
    // staff emails reach the report or the evidence.
    expect(before.nonFixtureEmails.includes(REGRESSION_ACCOUNT), `the hosted-checks sign-in account is a non-fixture staff_users row on ${target}`).toBe(true);
  }
  await recordRunStart(service(), url, before);

  await resetFixtures({ supabaseUrl: url, serviceRoleKey: serviceRoleKey(), target });
  const after = await protectedSnapshot(service());

  expect(after.staffUsersCount, "non-fixture staff_users row count").toBe(before.staffUsersCount);
  expect(after.staffUsersHash, "non-fixture staff_users rows (sha256)").toBe(before.staffUsersHash);
  expectBootstrapEntriesKept(before.bootstrap, after.bootstrap);
  const added = after.bootstrap.slice(before.bootstrap.length);
  expect(added.every((e) => e === fixtureUsers.super.email), "only the super fixture may be appended").toBe(true);
  expectSuperOnBootstrap(after.bootstrap, fixtureUsers.super.email);

  for (const key of roleKeys) {
    const u = fixtureUsers[key];
    const s = await fixtureState(u.email);
    expect(s.userId, `${u.email} has an auth user`).not.toBeNull();
    expect(s.row, `${u.email} staff_users row`).toEqual({ role: u.role, status: "active", kyc_verifier: false, full_name: u.fullName });
    expect(s.locationCodes, `${u.email} locations`).toEqual([...u.locationCodes].sort());
    expect(s.factorCount, `${u.email} MFA factors`).toBe(0);
  }
  // Spec 00b FR-6: the speed fixture, staff with no locations, never signed in.
  const speed = fixtureUsers.speed;
  const sp = await fixtureState(speed.email);
  expect(sp.userId, `${speed.email} has an auth user`).not.toBeNull();
  expect(sp.row, `${speed.email} staff_users row`).toEqual({ role: "staff", status: "active", kyc_verifier: false, full_name: "E2E Speed Owner" });
  expect(sp.locationCodes, `${speed.email} locations`).toEqual([]);
  expect(sp.factorCount, `${speed.email} MFA factors`).toBe(0);
  const invitee = await fixtureState(fixtureUsers.invitee.email);
  expect(invitee.userId, "the invitee has no auth user").toBeNull();
  expect(invitee.openInvites, "the invitee has no open invite").toBe(0);
});
