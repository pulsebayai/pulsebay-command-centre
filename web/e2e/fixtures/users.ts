// Fixture users: spec 00-sdlc-foundations, FR-5 "Fixture users". Tester-owned.
// Made-up names, @example.test emails only (the guard refuses anything else).
// Only the invitee is ever deleted; team.spec (S8) invites them.
// The speed fixture (spec 00b FR-6, D6) owns the 2,000 speed leads on dev. It never signs in
// (no MFA factor, no saved sign-in), so it is not in roleKeys; it is here so the guard, the
// reset and the run-scope fixture rules cover it.

export type FixtureKey = "super" | "staff" | "landlord" | "invitee" | "speed";
export type RoleKey = "super" | "staff" | "landlord";
export type FixtureRole = "super_admin" | "staff" | "landlord";

export type FixtureUser = {
  email: string;
  fullName: string;
  /** Role at reset; null for the invitee, who has no account after the reset. */
  role: FixtureRole | null;
  /** Location codes linked at reset (landlords only). */
  locationCodes: string[];
};

export type FixtureUsers = Record<FixtureKey, FixtureUser>;

export const fixtureUsers: FixtureUsers = {
  super: { email: "e2e-super@example.test", fullName: "E2E Super", role: "super_admin", locationCodes: [] },
  staff: { email: "e2e-staff@example.test", fullName: "E2E Staff", role: "staff", locationCodes: [] },
  landlord: { email: "e2e-landlord@example.test", fullName: "E2E Landlord", role: "landlord", locationCodes: ["ECR"] },
  invitee: { email: "e2e-invitee@example.test", fullName: "E2E Invitee", role: null, locationCodes: [] },
  speed: { email: "e2e-speed@example.test", fullName: "E2E Speed Owner", role: "staff", locationCodes: [] },
};

export const roleKeys: RoleKey[] = ["super", "staff", "landlord"];

export function fixtureEmails(users: FixtureUsers = fixtureUsers): string[] {
  return (Object.keys(users) as FixtureKey[]).map((k) => users[k].email);
}
