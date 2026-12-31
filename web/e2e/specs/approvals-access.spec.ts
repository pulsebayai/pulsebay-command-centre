// Approvals: who sees and does what. Spec 04 AC-12, AC-24, AC-U10 and the Test strategy's
// "Access and roles" journey; plan step 6a (D10). Tester-owned.
//
// One run-tagged lead ("E2E Test Co <run id> access"), owned by the staff fixture and flagged by
// four "no answer" calls, gets one waiting request asked with the staff token in beforeAll.
// afterAll closes the lead as lost with the staff token, which closes the request as
// "no longer needed". Every write is a lead_activities note on this run's lead (run scope).
//
// Expected red on the step-3 head (migration and data layer, no screens): /approvals falls
// through to Home (no h1 "Approvals"), and the super admin's nav has no "Approvals". The
// security cases (staff decide refused, landlord REST 200 [] on the three relations, landlord
// ask refused) are expected green there: their red was proved in step 2 (approvals.sql §7, §12).
// Strings are the spec's copy (UX §4 C2, §6; FR-1 messages); text checks are exact.
import { expect, test, type Page } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { expectZeroRows, rest, savedAccessToken } from "../helpers/rest";
import { addDays, todayIST } from "../helpers/run-tag";
import { expectHome } from "../helpers/signin";
import {
  approvalsNavName, askAs, closeIfOpen, leadRequests, makeFlaggedLead, waitingCount, type RunLead,
} from "../helpers/approvals";

const T = {
  title: "Approvals",
  staffRefused: "Only super admins decide approvals",
  staffRefusedBody: "You can ask for more time on a flagged lead, or for approval of a proposal, from the lead's page. Follow your requests under My requests on Home.",
  landlordRefused: "Approvals are for the Pulsebay team",
  goHome: "Go to Home",
  decideRefused: "Only a super admin can approve or reject requests.",
  askRefused: "Only the Pulsebay team can ask for more time.",
  notFound: "Lead not found",
  staffNav: ["Home", "Leads", "Customers", "Enquiries", "Settings"],
  landlordNav: ["Home"],
} as const;

const RELATIONS = ["approval_requests", "approval_overview", "lead_extension_state"] as const;

let lead: RunLead | null = null;
let requestId: string | null = null;
const theLead = () => {
  if (!lead) throw new Error("No lead: beforeAll must pass first");
  return lead;
};
const theRequest = () => {
  if (!requestId) throw new Error("No request: beforeAll must pass first");
  return requestId;
};

test.beforeAll(async () => {
  lead = await makeFlaggedLead("access", "E2E Access Contact");
  requestId = await askAs("staff", lead, addDays(todayIST(), 5), "E2E access check: waiting on their budget call");
});

test.afterAll(async () => {
  await closeIfOpen(lead);
});

/** The nav links' accessible names, in order. */
async function expectNav(page: Page, names: string[]): Promise<void> {
  const links = page.getByRole("navigation").getByRole("link");
  await expect(links).toHaveCount(names.length);
  for (const [i, name] of names.entries()) await expect(links.nth(i)).toHaveAccessibleName(name);
}

/** The refusal screen: the page title, the refusal, "Go to Home", and no spinner left (AC-U10). */
async function expectRefusal(page: Page, title: string): Promise<void> {
  await page.goto("/approvals");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: T.title, exact: true })).toBeVisible();
  await expect(main.getByText(title, { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: T.goHome, exact: true })).toHaveAttribute("href", "/");
  await expect(main.locator(".animate-spin")).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Reject", exact: true })).toHaveCount(0);
}

test.describe("super admin", () => {
  test.use({ storageState: authFile("super") });

  test("the nav is Home, Leads, Customers, Enquiries, Approvals (with the waiting count), Settings, Team", async ({ page }) => {
    const n = await waitingCount();
    expect(n, "the staff request from beforeAll is waiting for the super admin").toBeGreaterThanOrEqual(1);
    await page.goto("/");
    await expectHome(page);
    await expectNav(page, ["Home", "Leads", "Customers", "Enquiries", approvalsNavName(n), "Settings", "Team"]);
  });
});

test.describe("staff", () => {
  test.use({ storageState: authFile("staff") });

  test("the nav has no Approvals, and /approvals shows the staff refusal", async ({ page }) => {
    await page.goto("/");
    await expectHome(page);
    await expectNav(page, [...T.staffNav]);
    await expectRefusal(page, T.staffRefused);
    await expect(page.getByRole("main").getByText(T.staffRefusedBody, { exact: true })).toBeVisible();
  });

  test("rpc/decide_approval with the staff token is refused, and the request is still waiting", async () => {
    const res = await rest(savedAccessToken("staff"), "rpc/decide_approval", {
      method: "POST", body: { p_request: theRequest(), p_decision: "approved", p_reason: "E2E staff tries to approve" },
    });
    expect(res.status, "the database refuses with 42501 (HTTP 403)").toBe(403);
    expect((res.body as { message?: string }).message).toBe(T.decideRefused);
    const rows = await leadRequests(theLead());
    expect(rows.map((r) => ({ id: r.id, status: r.status }))).toEqual([{ id: theRequest(), status: "waiting" }]);
  });
});

test.describe("landlord", () => {
  test.use({ storageState: authFile("landlord") });

  test("the nav is Home only, and /approvals shows the landlord refusal", async ({ page }) => {
    await page.goto("/");
    await expectHome(page);
    await expectNav(page, [...T.landlordNav]);
    await expectRefusal(page, T.landlordRefused);
  });

  test("REST with the landlord token returns 0 rows from the three approval relations, while the staff token reads the request", async () => {
    const staff = await rest(savedAccessToken("staff"), `approval_requests?select=id&id=eq.${theRequest()}`);
    expect(staff.status, "approval_requests answers 200 to the staff token").toBe(200);
    expect(staff.body, "the staff token reads the request").toEqual([{ id: theRequest() }]);
    const landlord = savedAccessToken("landlord");
    for (const rel of RELATIONS) await expectZeroRows(landlord, rel);
  });

  test("the landlord's ask is refused and nothing is added", async () => {
    const before = await leadRequests(theLead());
    const res = await rest(savedAccessToken("landlord"), "rpc/request_lead_extension", {
      method: "POST", body: { p_lead: theLead().id, p_until: addDays(todayIST(), 5), p_reason: "E2E landlord tries to ask for time" },
    });
    expect(res.status, "the database refuses with 42501 (HTTP 403)").toBe(403);
    expect((res.body as { message?: string }).message).toBe(T.askRefused);
    expect(await leadRequests(theLead()), "the staff token reads the same requests as before").toEqual(before);
  });

  test("a landlord on the lead's URL still sees Lead not found", async ({ page }) => {
    await page.goto(`/leads/${theLead().id}`);
    await expect(page.getByText(T.notFound, { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: theLead().contact, exact: true })).toHaveCount(0);
  });
});
