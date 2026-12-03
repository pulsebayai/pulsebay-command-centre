// Team management and audit: spec 00-sdlc-foundations, FR-6 "team.spec" steps 1–5,
// AC-5(a)(b), "Characterization: Team". Tester-owned. Characterization of today's
// behaviour (expected green). Run B (S12, old ui.tsx) must turn steps 1 and 3 red.
//
// Serial: step 1 invites the invitee (deleted again by the next reset), steps 2 and
// 4 change them. Strings are copied from web/src/staff/pages/Team.tsx,
// staff/auth/Reverify.tsx, main.tsx and Layout.tsx; text checks are exact.
// Sensitive actions on a saved sign-in move the page clock +11 min first (FR-5
// "Fresh code"); the "no prompt" steps sign in fresh with no clock. Nothing here
// signs out, so the saved sign-ins in e2e/.auth stay usable.
import { expect, test, type Page } from "@playwright/test";
import { fixtureUsers } from "../fixtures/users";
import { authFile, roleSecret, roleTotp } from "../helpers/auth-files";
import { installClock, makeCodeStale } from "../helpers/clock";
import { runId } from "../helpers/run-tag";
import { fixtureState, service } from "../helpers/service";
import { signInFresh } from "../helpers/signin";
import { signInWithEmailCodeAs } from "../helpers/signin-email";
import { wrongTotp } from "../helpers/totp";

test.describe.configure({ mode: "serial" });

const T = {
  teamTitle: "Team",
  invite: "Invite",
  inviteSheet: "Invite someone",
  cancel: "Cancel",
  confirmSheet: "Confirm it's you",
  codeLabel: "6-digit code",
  confirm: "Confirm",
  wrongCode: "That code didn't match. Enter the one showing now.",
  roleLabel: "Role",
  staffOption: "Pulsebay staff",
  landlordOption: "Landlord",
  saveChanges: "Save changes",
  saved: "Saved",
  turnOff: "Turn off access",
  turnedOff: "Access turned off",
  accessOff: "Access off",
  accessOffTitle: "Your access is turned off",
  accessOffText: "Ask Sankar or Raja if you think this is a mistake.",
  superOnly: "Only super admins can manage the team",
} as const;

const invitee = fixtureUsers.invitee;
const renamed = "E2E Invitee Renamed";
const renameReason = `E2E rename ${runId()}`;
const accessReason = `E2E access off ${runId()}`;

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const toast = (page: Page, text: string) => page.getByText(text, { exact: true });
const personRow = (page: Page, email: string) =>
  page.getByRole("main").getByRole("listitem").filter({ has: page.getByText(email, { exact: true }) });

async function openTeam(page: Page): Promise<void> {
  await page.goto("/team");
  await expect(page.getByRole("heading", { level: 1, name: T.teamTitle, exact: true })).toBeVisible();
}

async function inviteeUserId(): Promise<string> {
  const id = (await fixtureState(invitee.email)).userId;
  if (!id) throw new Error("The invitee has no account: step 1 must pass first");
  return id;
}

test.describe("saved super sign-in", () => {
  test.use({ storageState: authFile("super") });

  test("step 1: inviting after 11 minutes asks for the code; a wrong code shows the error, the right one invites; the page scrolls again", async ({ page }) => {
    await installClock(page);
    await openTeam(page);
    await page.getByRole("button", { name: T.invite, exact: true }).click();
    const sheet = dialog(page, T.inviteSheet);
    await expect(sheet).toBeVisible();
    await sheet.getByLabel(/^Full name$/).fill(invitee.fullName);
    await sheet.getByLabel(/^Email/).fill(invitee.email);
    await expect(sheet.getByRole("button", { name: T.staffOption, exact: true })).toHaveAttribute("aria-pressed", "true");

    await makeCodeStale(page);
    await sheet.getByRole("button", { name: T.invite, exact: true }).click();
    const confirm = dialog(page, T.confirmSheet);
    await expect(confirm).toBeVisible();
    await expect(confirm.getByRole("heading", { name: T.confirmSheet, exact: true })).toBeVisible();

    await confirm.getByLabel(T.codeLabel, { exact: true }).fill(wrongTotp(roleSecret("super")));
    await confirm.getByRole("button", { name: T.confirm, exact: true }).click();
    await expect(confirm.getByText(T.wrongCode, { exact: true })).toBeVisible();

    await confirm.getByLabel(T.codeLabel, { exact: true }).fill(await roleTotp("super"));
    await confirm.getByRole("button", { name: T.confirm, exact: true }).click();
    await expect(toast(page, `E2E can now sign in at this address with ${invitee.email}`)).toBeVisible();
    await expect(dialog(page, T.confirmSheet)).toHaveCount(0);
    await expect(dialog(page, T.inviteSheet)).toHaveCount(0);
    await expect(personRow(page, invitee.email)).toHaveCount(1);

    // The scroll-lock journey: with both sheets closed the page is unlocked and scrolls.
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("");
    await page.setViewportSize({ width: 1280, height: 300 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight), {
      message: "the Team page is taller than the viewport, so the scroll check means something",
    }).toBe(true);
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.move(640, 150);
    await page.mouse.wheel(0, 400);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);

    await expect.poll(async () => (await fixtureState(invitee.email)).row).toEqual({
      role: "staff", status: "active", kyc_verifier: false, full_name: invitee.fullName,
    });
  });
});

test("step 2: after a fresh sign-in, renaming the invitee with a reason needs no code and is in the audit log", async ({ page }) => {
  await signInFresh(page, "super");
  await openTeam(page);
  await page.getByRole("button", { name: `Change ${invitee.fullName}`, exact: true }).click();
  const sheet = dialog(page, invitee.fullName);
  await expect(sheet).toBeVisible();
  await sheet.getByLabel(/^Full name$/).fill(renamed);
  await sheet.getByLabel(/^Reason/).fill(renameReason);
  await sheet.getByRole("button", { name: T.saveChanges, exact: true }).click();

  // fresh() would wait on "Confirm it's you" before saving, so "Saved" means no prompt.
  await expect(toast(page, T.saved)).toBeVisible();
  await expect(dialog(page, T.confirmSheet)).toHaveCount(0);
  await expect(dialog(page, invitee.fullName)).toHaveCount(0);
  await expect(personRow(page, invitee.email).getByText(renamed, { exact: true })).toBeVisible();

  const userId = await inviteeUserId();
  await expect.poll(async () => {
    const res = await service().from("audit_events").select("action, entity, entity_id, reason, after")
      .eq("entity", "staff_users").eq("entity_id", userId).eq("reason", renameReason);
    if (res.error) throw new Error(`Reading audit_events failed: ${res.error.message}`);
    return res.data.map((r) => ({ action: r.action, reason: r.reason, full_name: (r.after as { full_name?: string } | null)?.full_name }));
  }, { message: "an audit_events row for the rename carries the reason" }).toContainEqual({ action: "update", reason: renameReason, full_name: renamed });
});

test.describe("saved super sign-in", () => {
  test.use({ storageState: authFile("super") });

  test("step 3: in the Invite sheet, clicking the Role label keeps Landlord pressed; Cancel saves nothing", async ({ page }) => {
    const unsaved = "e2e-option-row@example.test";
    await openTeam(page);
    await page.getByRole("button", { name: T.invite, exact: true }).click();
    const sheet = dialog(page, T.inviteSheet);
    await expect(sheet).toBeVisible();
    await sheet.getByLabel(/^Full name$/).fill("E2E Option Row");
    await sheet.getByLabel(/^Email/).fill(unsaved);

    const landlord = sheet.getByRole("button", { name: T.landlordOption, exact: true });
    const staff = sheet.getByRole("button", { name: T.staffOption, exact: true });
    await landlord.click();
    await expect(landlord).toHaveAttribute("aria-pressed", "true");
    await sheet.getByText(T.roleLabel, { exact: true }).click();
    await expect(landlord).toHaveAttribute("aria-pressed", "true");
    await expect(staff).toHaveAttribute("aria-pressed", "false");

    await sheet.getByRole("button", { name: T.cancel, exact: true }).click();
    await expect(dialog(page, T.inviteSheet)).toHaveCount(0);
    const res = await service().from("staff_invites").select("id").eq("email", unsaved);
    expect(res.status, "the service read answers 200").toBe(200);
    expect(res.data, "no invite was saved").toEqual([]);
  });
});

test("step 4: turning off the invitee's access with a reason shows Access off, and their sign-in is refused", async ({ page, browser, baseURL }) => {
  await signInFresh(page, "super");
  await openTeam(page);
  await page.getByRole("button", { name: `Change ${renamed}`, exact: true }).click();
  const sheet = dialog(page, renamed);
  await expect(sheet).toBeVisible();
  await sheet.getByLabel(/^Reason/).fill(accessReason);
  await sheet.getByRole("button", { name: T.turnOff, exact: true }).click();
  await expect(toast(page, T.turnedOff)).toBeVisible();
  await expect(dialog(page, T.confirmSheet)).toHaveCount(0);
  await expect(dialog(page, renamed)).toHaveCount(0);
  await expect(personRow(page, invitee.email).getByText(T.accessOff, { exact: true })).toBeVisible();
  await expect.poll(async () => (await fixtureState(invitee.email)).row?.status).toBe("disabled");

  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    await signInWithEmailCodeAs(other, invitee.email);
    await expect(other.getByText(T.accessOffTitle, { exact: true })).toBeVisible();
    await expect(other.getByText(T.accessOffText, { exact: true })).toBeVisible();
    await expect(other.getByRole("navigation")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test.describe("saved super sign-in", () => {
  test.use({ storageState: authFile("super") });

  test("step 5a: the super admin's own row has no edit button", async ({ page }) => {
    await openTeam(page);
    await expect(personRow(page, fixtureUsers.super.email)).toHaveCount(1);
    await expect(page.getByRole("button", { name: `Change ${fixtureUsers.staff.fullName}`, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: `Change ${fixtureUsers.super.fullName}`, exact: true })).toHaveCount(0);
    await expect(personRow(page, fixtureUsers.super.email).getByRole("button")).toHaveCount(0);
  });
});

test.describe("saved staff sign-in", () => {
  test.use({ storageState: authFile("staff") });

  test("step 5b: staff see no Team link, and /team is refused", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation");
    await expect(nav.getByRole("link", { name: "Leads", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Team", exact: true })).toHaveCount(0);
    await openRefused(page);
  });
});

async function openRefused(page: Page): Promise<void> {
  await page.goto("/team");
  await expect(page.getByText(T.superOnly, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: T.invite, exact: true })).toHaveCount(0);
}
