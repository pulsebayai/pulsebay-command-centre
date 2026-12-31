// Lead flag banner, Home and nav before the approvals queue: spec 04 Test strategy,
// "Characterization before touching untested code" items 3, 4 and 5; plan step 3a.
// Tester-owned. Characterization of today's behaviour (expected green before and after 04).
//
// Two run-tagged leads are made with the staff token in beforeAll (company "E2E Test Co <run id>
// flag" / "… reply", no mobile or email, so leads.spec's duplicate check never sees them):
//   - "flag": four "no answer" calls, so lead_overview flags it "Close or extend";
//   - "reply": four "no answer" calls and then a "replied" call, so it is not flagged.
// The flag lead is closed as Lost in the UI by the last staff test (no approval step); afterAll
// closes whatever is still open with the staff token. Every write is a lead_activities row on a
// run-tagged lead, which the run-scope teardown accepts.
//
// It deliberately doesn't assert the banner's second sentence ("Super-admin extensions arrive with
// the approvals queue."), which 04 removes; only the heading and the start of the first line
// ("4 attempts without a reply."), which 04 keeps (spec A1, S-L-FLAG). Strings are copied from
// web/src/staff/{leads/LeadDetail,pages/Home,Layout}.tsx; text checks are exact.
import { expect, test, type Page } from "@playwright/test";
import { fixtureUsers } from "../fixtures/users";
import { authFile } from "../helpers/auth-files";
import { selectName } from "../helpers/field";
import { rest, rpcAs, savedAccessToken } from "../helpers/rest";
import { addDays, runCompany, runId, todayIST } from "../helpers/run-tag";
import { fixtureState, service } from "../helpers/service";
import { expectHome } from "../helpers/signin";

const T = {
  flagHeading: "Close or extend",
  /** The start of the banner's first line for a lead with four unanswered calls. */
  flagFirstLine: /^4 attempts without a reply\./,
  lost: "Lost",
  lostSheet: "Close as lost",
  lostReasonLabel: "Why",
  lostClosed: "Lead closed as lost",
  reopen: "Reopen",
  yourLeads: "Your leads",
  tileLabels: ["Overdue follow-ups", "Due today", "Close or extend", "My open leads"],
  coming: "Coming in the next releases",
  comingCards: ["Onboarding & KYC", "Agreements & deposits", "Subscriptions & dues"],
  staffNav: ["Home", "Leads", "Customers", "Enquiries", "Settings"],
  notFound: "Lead not found",
} as const;

const LOST_REASON = "plans_changed";
const NO_ANSWER_CALLS = 4;

type RunLead = { id: string; contact: string };
let flagLead: RunLead | null = null;
let replyLead: RunLead | null = null;
const theFlagLead = () => {
  if (!flagLead) throw new Error("No flag lead: beforeAll must pass first");
  return flagLead;
};
const theReplyLead = () => {
  if (!replyLead) throw new Error("No reply lead: beforeAll must pass first");
  return replyLead;
};

async function makeLead(token: string, suffix: string, contact: string): Promise<RunLead> {
  const id = await rpcAs<string>(token, "create_lead", {
    p: { kind: "new", contact_name: contact, company: runCompany(suffix), source: "website", next_followup: addDays(todayIST(), 1) },
    p_duplicates_checked: false,
  });
  for (let n = 1; n <= NO_ANSWER_CALLS; n++) {
    await rpcAs(token, "log_lead_activity", {
      p_lead: id, p_kind: "call", p_outcome: "no_answer", p_note: `E2E no answer ${n} ${runId()}`, p_next_followup: null,
    });
  }
  return { id, contact };
}

async function leadRow(id: string) {
  const res = await service().from("leads").select("id, stage").eq("id", id);
  expect(res.status, "the service read answers 200").toBe(200);
  return (res.data ?? [])[0] as { id: string; stage: string } | undefined;
}

test.beforeAll(async () => {
  const token = savedAccessToken("staff");
  flagLead = await makeLead(token, "flag", "E2E Flag Contact");
  replyLead = await makeLead(token, "reply", "E2E Reply Contact");
  await rpcAs(token, "log_lead_activity", {
    p_lead: replyLead.id, p_kind: "call", p_outcome: "replied", p_note: `E2E replied ${runId()}`, p_next_followup: null,
  });
});

test.afterAll(async () => {
  const token = savedAccessToken("staff");
  for (const l of [flagLead, replyLead]) {
    if (!l) continue;
    const row = await leadRow(l.id);
    if (row && row.stage !== "lost" && row.stage !== "won") {
      await rpcAs(token, "close_lead_lost", { p_lead: l.id, p_reason: LOST_REASON, p_detail: "", p_check_back: null });
    }
  }
});

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

async function openLead(page: Page, lead: RunLead): Promise<void> {
  await page.goto(`/leads/${lead.id}`);
  await expect(page.getByRole("heading", { level: 1, name: lead.contact, exact: true })).toBeVisible();
}

test.describe("staff", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ storageState: authFile("staff") });

  test("a lead with four unanswered calls shows the Close or extend banner", async ({ page }) => {
    // Precondition, through the staff token (HTTP 200 first): the view flags this lead.
    const res = await rest(savedAccessToken("staff"), `lead_overview?select=unanswered_attempts,close_or_extend&id=eq.${theFlagLead().id}`);
    expect(res.status, "lead_overview answers 200").toBe(200);
    expect(res.body).toEqual([{ unanswered_attempts: 4, close_or_extend: true }]);

    await openLead(page, theFlagLead());
    const main = page.getByRole("main");
    await expect(main.getByText(T.flagHeading, { exact: true })).toHaveCount(1);
    await expect(main.getByText(T.flagHeading, { exact: true })).toBeVisible();
    await expect(main.getByText(T.flagFirstLine)).toHaveCount(1);
    await expect(main.getByText(T.flagFirstLine)).toBeVisible();
  });

  test("a lead whose last call was answered shows no banner", async ({ page }) => {
    const res = await rest(savedAccessToken("staff"), `lead_overview?select=unanswered_attempts,close_or_extend&id=eq.${theReplyLead().id}`);
    expect(res.status, "lead_overview answers 200").toBe(200);
    expect(res.body).toEqual([{ unanswered_attempts: 0, close_or_extend: false }]);

    await openLead(page, theReplyLead());
    const main = page.getByRole("main");
    await expect(main.getByText(T.flagHeading, { exact: true })).toHaveCount(0);
    await expect(main.getByText(/attempts without a reply/)).toHaveCount(0);
  });

  test("Home's Your leads tiles keep their four labels, and Close or extend counts the flagged lead", async ({ page }) => {
    const staffId = (await fixtureState(fixtureUsers.staff.email)).userId;
    expect(staffId, "the staff fixture exists").not.toBeNull();
    const res = await rest(savedAccessToken("staff"),
      `lead_overview?select=id&owner_id=eq.${staffId}&is_open=is.true&close_or_extend=is.true`);
    expect(res.status, "lead_overview answers 200").toBe(200);
    const flagged = (res.body as { id: string }[]).map((r) => r.id);
    expect(flagged, "the run's flag lead is one of the staff user's flagged leads").toContain(theFlagLead().id);
    expect(flagged, "the run's reply lead is not flagged").not.toContain(theReplyLead().id);

    await page.goto("/");
    await expectHome(page);
    const card = page.getByRole("main").locator("section")
      .filter({ has: page.getByRole("heading", { level: 2, name: T.yourLeads, exact: true }) });
    await expect(card).toHaveCount(1);
    // Each tile is a number <p> followed by its label <p>; the labels keep their order.
    for (const label of T.tileLabels) {
      await expect(card.getByText(label, { exact: true }), `one "${label}" label`).toHaveCount(1);
      await expect(card.getByText(label, { exact: true }).locator("xpath=preceding-sibling::p[1]")).toHaveText(/^\d+$/);
    }
    const labels = (await card.locator("p").allTextContents()).filter((t) => !/^(\d+|–)$/.test(t));
    expect(labels).toEqual([...T.tileLabels]);
    await expect(card.getByText(T.flagHeading, { exact: true }).locator("xpath=preceding-sibling::p[1]"))
      .toHaveText(String(flagged.length));
  });

  test("Home keeps the three Coming in the next releases cards", async ({ page }) => {
    await page.goto("/");
    await expectHome(page);
    const heading = page.getByRole("heading", { level: 2, name: T.coming, exact: true });
    await expect(heading).toHaveCount(1);
    const grid = heading.locator("xpath=following-sibling::div[1]");
    await expect(grid.locator("xpath=./section")).toHaveCount(T.comingCards.length);
    await expect(grid.locator("xpath=./section/p[1]")).toHaveText([...T.comingCards]);
  });

  test("the staff nav is exactly Home, Leads, Customers, Enquiries, Settings", async ({ page }) => {
    await page.goto("/");
    await expectHome(page);
    // Accessible names, not raw text: "Home" also shows the viewer's action count, which its name leaves out (06a C7)
    const links = page.getByRole("navigation").getByRole("link");
    await expect(links).toHaveCount(T.staffNav.length);
    for (const [i, name] of T.staffNav.entries()) await expect(links.nth(i)).toHaveAccessibleName(name);
  });

  test("a flagged lead closes as Lost with a reason and no approval step", async ({ page }) => {
    await openLead(page, theFlagLead());
    await expect(page.getByRole("main").getByText(T.flagHeading, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: T.lost, exact: true }).click();
    const sheet = dialog(page, T.lostSheet);
    await expect(sheet).toBeVisible();
    await sheet.getByRole("combobox", { name: selectName(T.lostReasonLabel) }).selectOption(LOST_REASON);
    await sheet.getByRole("button", { name: T.lostSheet, exact: true }).click();

    await expect(page.getByText(T.lostClosed, { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: T.reopen, exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByText(T.flagHeading, { exact: true })).toHaveCount(0);
    expect(await leadRow(theFlagLead().id)).toEqual({ id: theFlagLead().id, stage: "lost" });
  });
});

test.describe("landlord", () => {
  test.use({ storageState: authFile("landlord") });

  test("a landlord on a lead's URL sees Lead not found", async ({ page }) => {
    // The lead exists (service read), so "not found" is the landlord's view, not a missing row.
    expect(await leadRow(theReplyLead().id), "the reply lead exists").toEqual({ id: theReplyLead().id, stage: "new" });
    await page.goto(`/leads/${theReplyLead().id}`);
    await expect(page.getByText(T.notFound, { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: theReplyLead().contact, exact: true })).toHaveCount(0);
  });
});
