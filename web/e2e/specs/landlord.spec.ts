// Landlord visibility: spec 00-sdlc-foundations, FR-6 "landlord.spec", AC-5(e),
// "Characterization: Landlord". Tester-owned. Characterization of today's behaviour
// (expected green). Signed in as E2E Landlord (ECR, saved sign-in).
//
// beforeAll creates one run-tagged lead with the staff token (create_lead), so the
// landlord's empty Leads list means something; afterAll closes it as Lost. Its
// company is "E2E Test Co <run id> landlord" and it has no mobile or email, so it
// never matches leads.spec's duplicate check. Strings are copied from
// web/src/staff/{Layout,leads/LeadsPage,settings/SettingsPage,pages/Team}.tsx.
import { expect, test } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { expectZeroRows, rpcAs, savedAccessToken } from "../helpers/rest";
import { addDays, runCompany, todayIST } from "../helpers/run-tag";
import { service } from "../helpers/service";
import { expectHome, pageAccessToken } from "../helpers/signin";

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("landlord") });

const T = {
  leadsTitle: "Leads",
  noOpenLeads: "No open leads of yours",
  allOpenZero: "All open (0)",
  nothingYet: "Nothing here yet",
  settingsRefused: "Settings are for the Pulsebay team",
  teamRefused: "Only super admins can manage the team",
} as const;

/** Tables a landlord must read 0 rows from (FR-6). */
const HIDDEN_TABLES = ["leads", "lead_overview", "lead_activities", "short_term_enquiries", "settings", "staff_invites", "audit_events"] as const;

const company = runCompany("landlord");
let leadId: string | null = null;

test.beforeAll(async () => {
  leadId = await rpcAs<string>(savedAccessToken("staff"), "create_lead", {
    p: { kind: "new", contact_name: "E2E Landlord Check", company, source: "website", next_followup: addDays(todayIST(), 1) },
    p_duplicates_checked: false,
  });
});

test.afterAll(async () => {
  if (leadId) await rpcAs(savedAccessToken("staff"), "close_lead_lost", { p_lead: leadId, p_reason: "plans_changed", p_detail: "", p_check_back: null });
});

test("the nav is Home only", async ({ page }) => {
  await page.goto("/");
  await expectHome(page);
  const links = page.getByRole("navigation").getByRole("link");
  await expect(links).toHaveCount(1);
  await expect(links).toHaveText(["Home"]);
});

test("/leads is empty while the service read finds the lead", async ({ page }) => {
  const res = await service().from("leads").select("id, company").eq("id", leadId!);
  expect(res.status, "the service read answers 200").toBe(200);
  expect(res.data, "the lead made in beforeAll exists").toEqual([{ id: leadId, company }]);

  await page.goto("/leads");
  await expect(page.getByRole("heading", { level: 1, name: T.leadsTitle, exact: true })).toBeVisible();
  await expect(page.getByText(T.noOpenLeads, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: T.allOpenZero, exact: true }).click();
  await expect(page.getByText(T.nothingYet, { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: new RegExp(company) })).toHaveCount(0);
});

test("Settings and Team are refused", async ({ page }) => {
  await page.goto("/settings/tariffs");
  await expect(page.getByText(T.settingsRefused, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Settings", exact: true })).toHaveCount(0);
  await page.goto("/team");
  await expect(page.getByText(T.teamRefused, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Team", exact: true })).toHaveCount(0);
});

test("REST with the landlord token returns 0 rows from leads, settings, invites and audit tables", async ({ page }) => {
  await page.goto("/");
  await expectHome(page);
  const token = await pageAccessToken(page);
  for (const table of HIDDEN_TABLES) await expectZeroRows(token, table);
});

// KYC arrives in R1b: add the landlord KYC refusal (files and verification views) here.
