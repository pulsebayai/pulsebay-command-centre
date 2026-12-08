// Lead rules: spec 00-sdlc-foundations, FR-6 "leads.spec", AC-5(d),
// "Characterization: Leads". Tester-owned. Characterization of today's behaviour
// (expected green). Signed in as E2E Staff (saved sign-in).
//
// Serial: one run-tagged lead (company "E2E Test Co <run id>", mobile "+91 98…",
// email "lead-<id>@example.test") is created, checked, given a call attempt and
// closed as Lost, so the next run's duplicate check never sees it. Strings are
// copied from web/src/staff/leads/{LeadsPage,LeadForm,LeadDetail,data}.tsx;
// text checks are exact. No clock: nothing here needs a fresh code.
import { expect, test, type Page } from "@playwright/test";
import { fixtureUsers } from "../fixtures/users";
import { authFile } from "../helpers/auth-files";
import { selectName } from "../helpers/field";
import { pageFmtDate } from "../helpers/page-format";
import { rest } from "../helpers/rest";
import { addDays, runCompany, runEmail, runId, runMobile, todayIST } from "../helpers/run-tag";
import { fixtureState, service } from "../helpers/service";
import { pageAccessToken } from "../helpers/signin";

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("staff") });

const T = {
  leadsTitle: "Leads",
  newLead: "New lead",
  addLead: "Add lead",
  cancel: "Cancel",
  leadAdded: "Lead added",
  sourceLabel: "Where did it come from?",
  sourceWebsite: "Website",
  dupHeading: "We may already have this lead",
  dupConfirm: "I've checked these. This is a different enquiry, so add it anyway.",
  logContact: "Log a contact",
  outcomeNoAnswer: "No answer",
  kindCall: "Call",
  save: "Save",
  logged: "Logged",
  history: "History",
  owner: "Owner",
  nextFollowup: "Next follow-up",
  lost: "Lost",
  lostSheet: "Close as lost",
  lostReasonLabel: "Why",
  lostClosed: "Lead closed as lost",
  stageNew: "New",
  stageReq: "Requirement understood",
  stageProposal: "Proposal sent",
  stageDiscussion: "In discussion",
  stageOpenEnd: "Won / Lost",
  reopen: "Reopen",
  update: "Update",
} as const;

const SOURCE_WEBSITE_CODE = "website";
const LOST_REASON = { code: "plans_changed", label: "Plans changed or not looking now" } as const;
const contact = "E2E Lead Contact";
const company = runCompany();
const mobile = runMobile();
const email = runEmail();
const callNote = `E2E call attempt ${runId()}`;

/** Set by the first test; the later ones work on this lead. */
let lead: { id: string; ref: string; followup: string } | null = null;
const theLead = () => {
  if (!lead) throw new Error("No lead: the first test must pass first");
  return lead;
};

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const card = (page: Page, heading: string) =>
  page.getByRole("main").locator("section").filter({ has: page.getByText(heading, { exact: true }) });

async function openLeads(page: Page): Promise<void> {
  await page.goto("/leads");
  await expect(page.getByRole("heading", { level: 1, name: T.leadsTitle, exact: true })).toBeVisible();
}

async function openLead(page: Page): Promise<void> {
  await page.goto(`/leads/${theLead().id}`);
  await expect(page.getByRole("heading", { level: 1, name: contact, exact: true })).toBeVisible();
}

async function leadsWithMobile() {
  const res = await service().from("leads").select("id, ref, owner_id, next_followup, stage, company, email").eq("mobile", mobile);
  expect(res.status, "the service read answers 200").toBe(200);
  return res.data ?? [];
}

test("a lead can't be added without a next follow-up; with one it is added", async ({ page }) => {
  const followup = addDays(todayIST(), 2);
  await openLeads(page);
  await page.getByRole("button", { name: T.newLead, exact: true }).click();
  const sheet = dialog(page, T.newLead);
  await expect(sheet).toBeVisible();
  await sheet.getByLabel(/^Name$/).fill(contact);
  await sheet.getByLabel(/^Company/).fill(company);
  await sheet.getByLabel(/^Mobile$/).fill(mobile);
  await sheet.getByLabel(/^Email$/).fill(email);
  // A drop-down's name is its label plus the chosen option (helpers/field.ts).
  const source = sheet.getByRole("combobox", { name: selectName(T.sourceLabel) });
  await source.selectOption({ label: T.sourceWebsite });
  await expect(source).toHaveValue(SOURCE_WEBSITE_CODE);
  const add = sheet.getByRole("button", { name: T.addLead, exact: true });

  const next = sheet.getByLabel(/^Next follow-up/);
  await next.fill("");
  await expect(add).toBeDisabled();
  await next.fill(followup);
  await expect(add).toBeEnabled();
  await add.click();

  await expect(page.getByText(T.leadAdded, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/leads\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const rows = await leadsWithMobile();
  expect(rows, "exactly one lead with the run's mobile").toHaveLength(1);
  expect(rows[0].id).toBe(id);
  lead = { id, ref: rows[0].ref as string, followup };
});

test("the saved lead has an LD- reference, owner E2E Staff and the follow-up date", async ({ page }) => {
  const { ref, followup } = theLead();
  expect(ref).toMatch(/^LD-\d{5,}$/);
  await openLead(page);
  await expect(page.getByRole("main").getByText(`${company} · ${ref}`, { exact: true })).toBeVisible();
  // Current stage (owner-approved 2026-12-03, replaces a blind .first()). The app
  // marks the stage track's current step by colour only (no aria-current), so two
  // non-styling checks pin it: (1) the header row (the h1's row) holds exactly one
  // "New" -- the stage badge, STAGE_LABEL[l.stage]; (2) the stage track (the list
  // ending "Won / Lost") has the five steps in order and no check icon, and
  // LeadDetail.tsx StageTrack draws a check on every done step, so zero checks
  // means nothing is past "New" and the lead is open.
  const main = page.getByRole("main");
  const header = main.getByRole("heading", { level: 1, name: contact, exact: true }).locator("xpath=../..");
  await expect(header.getByText(T.stageNew, { exact: true })).toHaveCount(1);
  await expect(header.getByText(T.stageNew, { exact: true })).toBeVisible();
  const track = main.getByRole("list").filter({ has: page.getByText(T.stageOpenEnd, { exact: true }) });
  await expect(track).toHaveCount(1);
  await expect(track.getByRole("listitem")).toHaveText([T.stageNew, T.stageReq, T.stageProposal, T.stageDiscussion, T.stageOpenEnd]);
  await expect(track.locator("svg")).toHaveCount(0);
  await expect(card(page, T.owner).getByText(fixtureUsers.staff.fullName, { exact: true })).toBeVisible();
  await expect(card(page, T.nextFollowup).getByText(await pageFmtDate(page, followup), { exact: true })).toBeVisible();

  const staffId = (await fixtureState(fixtureUsers.staff.email)).userId;
  const [row] = await leadsWithMobile();
  expect(row).toEqual(expect.objectContaining({ owner_id: staffId, next_followup: followup, stage: "new", company, email }));
});

test("a second lead with the same mobile shows the duplicate warning naming the first; cancelled", async ({ page }) => {
  const { ref } = theLead();
  await openLeads(page);
  await page.getByRole("button", { name: T.newLead, exact: true }).click();
  const sheet = dialog(page, T.newLead);
  await expect(sheet).toBeVisible();
  await sheet.getByLabel(/^Name$/).fill("E2E Second Contact");
  await sheet.getByLabel(/^Mobile$/).fill(mobile);

  await expect(sheet.getByText(T.dupHeading, { exact: true })).toBeVisible();
  const match = sheet.getByRole("listitem").filter({ has: page.getByRole("link", { name: ref, exact: true }) });
  await expect(match).toHaveCount(1);
  await expect(match).toHaveText(`${ref} ${contact}, ${company} · New · ${fixtureUsers.staff.fullName} (same mobile)`);
  await expect(sheet.getByText(T.dupConfirm, { exact: true })).toBeVisible();
  await expect(sheet.getByRole("button", { name: T.addLead, exact: true })).toBeDisabled();

  await sheet.getByRole("button", { name: T.cancel, exact: true }).click();
  await expect(dialog(page, T.newLead)).toHaveCount(0);
  expect(await leadsWithMobile(), "still exactly one lead with the run's mobile").toHaveLength(1);
});

test("a logged call attempt shows in the history", async ({ page }) => {
  await openLead(page);
  await page.getByRole("button", { name: T.logContact, exact: true }).click();
  const sheet = dialog(page, T.logContact);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: T.kindCall, exact: true })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: T.outcomeNoAnswer, exact: true }).click();
  await sheet.getByLabel(/^Note$/).fill(callNote);
  await sheet.getByRole("button", { name: T.save, exact: true }).click();
  await expect(page.getByText(T.logged, { exact: true })).toBeVisible();
  await expect(dialog(page, T.logContact)).toHaveCount(0);

  const entry = card(page, T.history).getByRole("listitem").filter({ has: page.getByText(callNote, { exact: true }) });
  await expect(entry).toHaveCount(1);
  await expect(entry.getByText(T.kindCall, { exact: true })).toBeVisible();
  await expect(entry.getByText(T.outcomeNoAnswer, { exact: true })).toBeVisible();
});

test("the staff token can neither delete nor update a lead activity, and the row stays", async ({ page }) => {
  const read = async () => {
    const res = await service().from("lead_activities").select("*").eq("lead_id", theLead().id).eq("note", callNote);
    expect(res.status, "the service read answers 200").toBe(200);
    return res.data ?? [];
  };
  const before = await read();
  expect(before, "the call attempt from the previous test").toHaveLength(1);
  const activityId = before[0].id as string;

  await page.goto("/");
  const token = await pageAccessToken(page);
  const del = await rest(token, `lead_activities?id=eq.${activityId}`, { method: "DELETE" });
  expect(del.status, "DELETE is refused").toBe(403);
  expect(del.body).toEqual(expect.objectContaining({ code: "42501" }));
  const upd = await rest(token, `lead_activities?id=eq.${activityId}`, { method: "PATCH", body: { note: "E2E changed note" } });
  expect(upd.status, "PATCH is refused").toBe(403);
  expect(upd.body).toEqual(expect.objectContaining({ code: "42501" }));

  expect(await read(), "the activity row is unchanged").toEqual(before);
});

test("the lead is then marked Lost", async ({ page }) => {
  await openLead(page);
  await page.getByRole("button", { name: T.lost, exact: true }).click();
  const sheet = dialog(page, T.lostSheet);
  await expect(sheet).toBeVisible();
  const why = sheet.getByRole("combobox", { name: selectName(T.lostReasonLabel) });
  await why.selectOption(LOST_REASON.code);
  await expect(why.locator("option:checked")).toHaveText(LOST_REASON.label);
  await sheet.getByRole("button", { name: T.lostSheet, exact: true }).click();
  await expect(page.getByText(T.lostClosed, { exact: true })).toBeVisible();
  await expect(dialog(page, T.lostSheet)).toHaveCount(0);
  // The text is shown twice (LeadDetail.tsx): the Lost status card ("<b>Lost:</b> <reason>",
  // with Reopen) and the history entry close_lead_lost writes (kind "update", note "Lost: <reason>").
  const lostLine = `Lost: ${LOST_REASON.label}`;
  const statusCard = page.getByRole("main").locator("section")
    .filter({ has: page.getByRole("button", { name: T.reopen, exact: true }) });
  await expect(statusCard).toHaveCount(1);
  await expect(statusCard.getByText(lostLine, { exact: true })).toBeVisible();
  const lostEntry = card(page, T.history).getByRole("listitem").filter({ has: page.getByText(lostLine, { exact: true }) });
  await expect(lostEntry).toHaveCount(1);
  await expect(lostEntry.getByText(T.update, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: T.logContact, exact: true })).toHaveCount(0);

  const [row] = await leadsWithMobile();
  expect(row).toEqual(expect.objectContaining({ id: theLead().id, stage: "lost", next_followup: null }));
});
