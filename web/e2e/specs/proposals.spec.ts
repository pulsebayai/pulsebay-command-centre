// Proposals end to end in a real browser: spec 05 AC-18 (the journey, run twice), with AC-U4 (one whole ask by
// keyboard), AC-U6 (phone checks), and S-LP-EMPTY-OPEN, S-LN-BELOW, S-ED-NEEDS-APPROVAL, S-P-WAITING, S-P-APPROVED,
// S-CT-COPIED, S-P-SENT, S-MC-SUCCESS, S-P-DRAFT-CARRIED and S-ED-CARRY-LOST seen on screen; plan 05 step 7a
// (Q-S1 = (c): the printable page in step 6; the orchestrator's 7a addition: "Save and ask for approval" on a new
// proposal). Tester-owned.
//
// Two journeys, each a test.describe.serial on its own run-tagged lead ("E2E Test Co <run id> proposals <label>"),
// made with the staff token and carrying a requirement (one location, two services, 6 seats) so the builder fills two
// lines from it. Prices come from the staff token's price list (pickJourneyRows), never hard-coded:
//   A "desk-staff": staff at 1280 × 800, super admin at 390 × 844; step 2 saves with "Save draft" (as the spec).
//   B "phone-staff": staff at 390 × 844, super admin at 1280 × 800; step 2 saves with "Save and ask for approval":
//     the ask sheet opens exactly once, Cancel keeps the draft, and going back to the page from the lead (browser
//     Back) doesn't open it again. Steps 3 and 4 then run as in A, so both journeys ask by keyboard (AC-U4).
// The phone side adds AC-U6's checks on what it sees: no side scroll, controls at least 44 px tall, inputmode.
//
// Clean-up: every describe's afterAll closes its lead as lost with the staff token (a waiting request then closes as
// no longer needed), then runs proposalScope().check() (spec decision 1, T7): every proposal created since this
// file's beforeAll is on one of this file's leads. Proposals can't be deleted, so run-tagged ones stay on dev.
// Residual (accepted): a run that crashes before its afterAll leaves that window unchecked.
//
// Fresh codes (04's F1): one code per journey. The super admin's page installs the clock before its first goto and
// moves it +11 minutes just before the decision, so "Confirm it's you" opens for certain; superTotp() records the
// window-rule wait as a "totp" annotation (seconds).
//
// Dates: database-built text (the lead-history note, refusals) uses pgDateText; screen text uses pageFmtDate in the
// page's browser. Settings (validity days, follow-up plan days) are read with the staff token.
//
// Expected red on the step-3 head (data layer, Proposals card, approvals line; no proposal routes): step 1 passes;
// step 2 fails at `expect(page).toHaveURL(/\/leads\/[0-9a-f-]+\/proposals\/new$/)` (the unknown route falls through
// to Home), and describe.serial leaves steps 3–8 of that journey not run.
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { fixtureUsers } from "../fixtures/users";
import { authFile } from "../helpers/auth-files";
import { installClock, makeCodeStale } from "../helpers/clock";
import { pageFmtDate, pageRupees } from "../helpers/page-format";
import { rest, savedAccessToken } from "../helpers/rest";
import { addDays, todayIST } from "../helpers/run-tag";
import {
  closeIfOpen, decidersText, dialog, expectAllTouchTargets, expectNoSideScroll, expectTouchTarget, pgDateText, superTotp, tabTo,
  toast, userId, waitingCard, type RunLead,
} from "../helpers/approvals";
import {
  defaultQuantity, followupDays, makeRunLead, pct, pickJourneyRows, priceRows, proposalRef, proposalScope, spaceLine,
  validityDays, versionRow, JOURNEY_SEATS, type PriceRow,
} from "../helpers/proposals";

const T = {
  proposals: "Proposals",
  emptyLine: "No proposals yet.",
  newProposal: "New proposal",
  saveDraft: "Save draft",
  saveAndAsk: "Save and ask for approval",
  draftActions: "Draft actions",
  useTariffDeposit: "Use the tariff deposit",
  depositLabel: "Security deposit (₹)",
  quantity: "Quantity",
  service: "Service",
  needsApproval: "Draft: needs approval",
  askForApproval: "Ask for approval",
  askSheet: "Ask for approval",
  whyLabel: "Why it's worth it",
  sendForApproval: "Send for approval",
  waiting: "Waiting for approval",
  approveSheet: "Approve request",
  approveLabel: "Reason for approving",
  approve: "Approve",
  confirmSheet: "Confirm it's you",
  codeLabel: "6-digit code",
  confirm: "Confirm",
  approvedReady: "Approved: ready to send",
  sendThis: "Send this version",
  validUntilLabel: "Prices valid until",
  copyText: "Copy text",
  copied: "Copied. Paste it into your email or WhatsApp, then mark it sent.",
  print: "Print or save as PDF",
  markSent: "Mark as sent",
  markSheet: "Mark as sent",
  how: "How did you send it?",
  sentHow: "Sent by WhatsApp",
  sent: "Sent",
  makeChanges: "Make changes",
  startV2: "Start version 2",
  started: "Version 2 started as a draft",
  draftApproved: "Draft: approved",
  approvedBadge: "Approved",
  carryLost: "Draft saved. Version 1's approval no longer applies, so this version needs approval before it can be sent.",
  tryAgain: "Try again",
  loadError: "Couldn't load the proposal.",
  cancel: "Cancel",
  close: "Close",
  stageProposal: "Proposal sent",
  stageOpenEnd: "Won / Lost",
  nextFollowup: "Next follow-up",
  version: "Version",
} as const;

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const staffName = fixtureUsers.staff.fullName;

type Size = { width: number; height: number };
type Journey = { label: string; contact: string; staff: Size; superSize: Size; saveAndAsk: boolean };

const isPhone = (s: Size) => s.width === PHONE.width;
const main = (page: Page) => page.getByRole("main");
const h2 = (page: Page, name: string) => main(page).getByRole("heading", { level: 2, name, exact: true });
/** A Card (<section>) holding the h2 `name` */
const card = (page: Page, name: string) =>
  main(page).locator("section").filter({ has: page.getByRole("heading", { level: 2, name, exact: true }) });
const lineGroup = (page: Page, n: number) => main(page).getByRole("group", { name: `Line ${n}`, exact: true });

const scope = proposalScope();

test.beforeAll(async () => {
  await scope.start();
});

function journey(j: Journey): void {
  test.describe(`journey ${j.label}: staff at ${j.staff.width} × ${j.staff.height}, super admin at ${j.superSize.width} × ${j.superSize.height}`, () => {
    test.describe.configure({ mode: "serial" });

    let lead: RunLead | null = null;
    let line1: PriceRow | null = null;
    let line2: PriceRow | null = null;
    let proposalId = "";
    let ref = "";
    let validUntil = "";
    let firstDay = 0;
    let staffCtx: BrowserContext | null = null;
    let superCtx: BrowserContext | null = null;
    let staffPage: Page | null = null;
    let superPage: Page | null = null;
    const staffPhone = isPhone(j.staff);
    const superPhone = isPhone(j.superSize);
    const askReason = `E2E ${j.label}: six seats for a year, and they have a cheaper offer nearby`;
    const approveReason = `E2E ${j.label}: a year's commitment is worth ₹500 a seat`;

    const theLead = () => { if (!lead) throw new Error("No lead: beforeAll must pass first"); return lead; };
    const rows = () => { if (!line1 || !line2) throw new Error("No price rows: beforeAll must pass first"); return { l1: line1, l2: line2 }; };
    const offered = () => rows().l1.price_paise - 50000;

    async function staff(browser: Browser, baseURL: string | undefined): Promise<Page> {
      if (!staffPage) {
        staffCtx = await browser.newContext({ baseURL, storageState: authFile("staff"), viewport: j.staff, hasTouch: staffPhone });
        staffPage = await staffCtx.newPage();
      }
      return staffPage;
    }
    async function superAdmin(browser: Browser, baseURL: string | undefined): Promise<Page> {
      if (!superPage) {
        superCtx = await browser.newContext({ baseURL, storageState: authFile("super"), viewport: j.superSize, hasTouch: superPhone });
        superPage = await superCtx.newPage();
        await installClock(superPage);
      }
      return superPage;
    }
    async function openLead(page: Page): Promise<void> {
      await page.goto(`/leads/${theLead().id}`);
      await expect(main(page).getByRole("heading", { level: 1, name: theLead().contact, exact: true })).toBeVisible();
    }
    async function openProposal(page: Page, path = `/proposals/${proposalId}`): Promise<void> {
      await page.goto(path);
      await expect(main(page).getByRole("heading", { level: 1, name: `Proposal ${ref}`, exact: true })).toBeVisible();
    }

    test.beforeAll(async () => {
      const picked = pickJourneyRows(await priceRows());
      line1 = picked.line1;
      line2 = picked.line2;
      validUntil = addDays(todayIST(), await validityDays());
      firstDay = (await followupDays())[0];
      lead = await makeRunLead(`proposals ${j.label}`, j.contact,
        { location_id: line1.location_id, service_codes: [line1.service_code, line2.service_code], seats: JOURNEY_SEATS });
      scope.track(lead);
    });

    test.afterAll(async () => {
      await staffCtx?.close();
      await superCtx?.close();
      await closeIfOpen(lead);
      await scope.check();
    });

    test("1. the staff user sees S-LP-EMPTY-OPEN on the lead page, with \"New proposal\"", async ({ browser, baseURL }) => {
      const page = await staff(browser, baseURL);
      const deciders = await decidersText(await userId("staff"));
      await openLead(page);
      const c = card(page, T.proposals);
      await expect(c.getByText(T.emptyLine, { exact: true })).toBeVisible();
      await expect(c.getByText(`Build one from today's tariff with New proposal. Anything below tariff goes to ${deciders} for approval first.`, { exact: true })).toBeVisible();
      const link = c.getByRole("link", { name: T.newProposal, exact: true });
      await expect(link).toHaveAttribute("href", `/leads/${theLead().id}/proposals/new`);
      if (staffPhone) {
        await expectNoSideScroll(page, "the lead page with the Proposals card");
        await expectTouchTarget(page, link, "the card's New proposal");
      }
    });

    test(`2. two lines at one location, line 1 ₹500 below tariff (S-LN-BELOW, S-ED-NEEDS-APPROVAL); ${j.saveAndAsk ? "\"Save and ask for approval\" opens the ask sheet once" : "\"Save draft\""}`, async ({ browser, baseURL }) => {
      const page = await staff(browser, baseURL);
      const { l1, l2 } = rows();
      const deciders = await decidersText(await userId("staff"));
      await card(page, T.proposals).getByRole("link", { name: T.newProposal, exact: true }).click();
      await expect(page).toHaveURL(/\/leads\/[0-9a-f-]+\/proposals\/new$/);
      await expect(main(page).getByRole("heading", { level: 1, name: T.newProposal, exact: true })).toBeVisible();

      // The default lines, from the lead's requirement, in its order
      await expect(lineGroup(page, 1).getByLabel(T.service, { exact: true })).toHaveValue(l1.service_code);
      await expect(lineGroup(page, 2).getByLabel(T.service, { exact: true })).toHaveValue(l2.service_code);
      await expect(lineGroup(page, 1).getByLabel(T.quantity, { exact: true })).toHaveValue(String(defaultQuantity(l1)));
      await expect(lineGroup(page, 2).getByLabel(T.quantity, { exact: true })).toHaveValue(String(defaultQuantity(l2)));
      await expect(lineGroup(page, 3)).toHaveCount(0);

      const price = lineGroup(page, 1).getByLabel(`Price per ${l1.per} a month (₹)`, { exact: true });
      await price.fill(String(offered() / 100));
      await expect(lineGroup(page, 1)).toContainText(
        `${await pageRupees(page, 50000)} below tariff per ${l1.per} (${pct(l1.price_paise, offered())}%). Needs approval.`);
      const summary = card(page, "Summary");
      await expect(summary.getByText(`Needs approval from ${deciders} before it can be sent:`, { exact: true })).toBeVisible();
      await expect(summary.getByRole("listitem")).toHaveText([`${l1.service_name} at ${l1.location_name} is below tariff`]);

      if (staffPhone) {
        await expectNoSideScroll(page, "the builder");
        await expect(lineGroup(page, 1).getByLabel(T.quantity, { exact: true })).toHaveAttribute("inputmode", "numeric");
        await expect(price).toHaveAttribute("inputmode", "decimal");
        await expectTouchTarget(page, main(page).getByRole("button", { name: "Remove line 1", exact: true }), "Remove line 1");
        // "Use the tariff deposit" appears for a changed deposit; pressing it puts the tariff deposit back
        const deposit = main(page).getByLabel(T.depositLabel, { exact: true });
        const tariffDeposit = await deposit.inputValue();
        await deposit.fill("1");
        const useTariff = main(page).getByRole("button", { name: T.useTariffDeposit, exact: true });
        await expectTouchTarget(page, useTariff, "Use the tariff deposit");
        await useTariff.click();
        await expect(deposit).toHaveValue(tariffDeposit);
        await expect(useTariff).toHaveCount(0);
        await expectAllTouchTargets(page, main(page).getByRole("group", { name: T.draftActions, exact: true }), "the builder's draft actions",
          [T.cancel, T.saveDraft, T.saveAndAsk]);
      }

      await main(page).getByRole("button", { name: j.saveAndAsk ? T.saveAndAsk : T.saveDraft, exact: true }).click();
      await expect(page.getByText(/^Draft saved as PR-\d{5,}$/)).toBeVisible();
      await expect(page).toHaveURL(/\/proposals\/[0-9a-f-]{36}$/);
      proposalId = new URL(page.url()).pathname.split("/").pop()!;
      ref = await proposalRef(proposalId);
      await expect(toast(page, `Draft saved as ${ref}`)).toBeVisible();
      await expect(main(page).getByRole("heading", { level: 1, name: `Proposal ${ref}`, exact: true })).toBeVisible();

      if (j.saveAndAsk) {
        // The orchestrator's 7a addition: the sheet opens exactly once, after the save
        const sheet = dialog(page, T.askSheet);
        await expect(sheet).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(1);
        // Step 7 fix round: keyboard focus moves into the sheet when it opens (today it stays on the page's h1)
        await expect.poll(
          () => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')),
          { message: "focus is inside the ask sheet after it opens" },
        ).toBe(true);
        expect((await versionRow(proposalId, 1)).status, "nothing is asked until the user sends").toBe("draft");
        await sheet.getByRole("button", { name: T.cancel, exact: true }).click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(h2(page, T.needsApproval)).toBeVisible();
        // Back on the page from the lead (browser Back): the draft is there, and the sheet doesn't open again
        await main(page).getByRole("link", { name: theLead().contact, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`/leads/${theLead().id}$`));
        await expect(main(page).getByRole("heading", { level: 1, name: theLead().contact, exact: true })).toBeVisible();
        await page.goBack();
        await expect(page).toHaveURL(new RegExp(`/proposals/${proposalId}$`));
        await expect(h2(page, T.needsApproval)).toBeVisible();
        await expect(page.getByRole("dialog"), "the ask sheet doesn't open again after going back").toHaveCount(0);
        // Nor after a reload (the browser keeps the history entry's state across it)
        await page.reload();
        await expect(h2(page, T.needsApproval)).toBeVisible();
        await expect(page.getByRole("dialog"), "the ask sheet doesn't open again after a reload").toHaveCount(0);
        expect((await versionRow(proposalId, 1)).status).toBe("draft");
      }
    });

    test("3. no \"Send this version\" panel and no \"Mark as sent\"; rpc/mark_proposal_sent with the staff token is refused approval_needed", async ({ browser, baseURL }) => {
      const page = await staff(browser, baseURL);
      const deciders = await decidersText(await userId("staff"));
      await openProposal(page);
      await expect(h2(page, T.needsApproval)).toBeVisible();
      await expect(h2(page, T.sendThis)).toHaveCount(0);
      await expect(main(page).getByRole("button", { name: T.markSent, exact: true })).toHaveCount(0);

      const v1 = await versionRow(proposalId, 1);
      expect({ status: v1.status, send_blocker: v1.send_blocker }).toEqual({ status: "draft", send_blocker: "approval_needed" });
      const res = await rest(savedAccessToken("staff"), "rpc/mark_proposal_sent", {
        method: "POST", body: { p_version: v1.id, p_valid_until: validUntil, p_note: "" },
      });
      expect(res.status, "the database refuses with 42501 (HTTP 403)").toBe(403);
      expect(res.body).toEqual(expect.objectContaining({
        hint: "approval_needed",
        message: `This version needs an approval before it can be sent. ${deciders} haven't approved it, or the approval was cancelled.`,
      }));
      expect((await versionRow(proposalId, 1)).status, "nothing was sent").toBe("draft");

      if (staffPhone) {
        await expectNoSideScroll(page, "the proposal page (draft needing approval)");
        await expectAllTouchTargets(page, main(page).getByRole("group", { name: T.needsApproval, exact: true }), "the status panel", [T.askForApproval]);
        // "Try again" on S-P-ERROR (the version read answered with a 500 inside the browser)
        await page.route("**/rest/v1/proposal_version_overview**", (route) => route.fulfill({
          status: 500, contentType: "application/json",
          body: JSON.stringify({ code: "XX000", details: null, hint: null, message: "E2E: proposal_version_overview is unavailable" }),
        }));
        await page.goto(`/proposals/${proposalId}`);
        await expect(main(page).getByText(T.loadError, { exact: true })).toBeVisible();
        const retry = main(page).getByRole("button", { name: T.tryAgain, exact: true });
        await expectTouchTarget(page, retry, "Try again on the proposal page");
        await page.unroute("**/rest/v1/proposal_version_overview**");
        await retry.click();
        await expect(h2(page, T.needsApproval)).toBeVisible();
      }
    });

    test("4. \"Ask for approval\" by keyboard only (AC-U4): toast \"Sent to {deciders} for approval\"; S-P-WAITING", async ({ browser, baseURL }) => {
      const page = await staff(browser, baseURL);
      const deciders = await decidersText(await userId("staff"));
      await openProposal(page);
      const ask = main(page).getByRole("group", { name: T.needsApproval, exact: true }).getByRole("button", { name: T.askForApproval, exact: true });
      await tabTo(page, ask);
      await page.keyboard.press("Enter");
      const sheet = dialog(page, T.askSheet);
      await expect(sheet).toBeVisible();
      await expect(sheet.getByText(`Proposal ${ref}, version 1`, { exact: true })).toBeVisible();
      if (staffPhone) {
        await expectNoSideScroll(page, "the Ask for approval sheet");
        await expectAllTouchTargets(page, sheet, "the Ask for approval sheet", [T.sendForApproval, T.cancel, T.close]);
      }
      await tabTo(page, sheet.getByLabel(new RegExp(`^${T.whyLabel}`)));
      await page.keyboard.type(askReason);
      await tabTo(page, sheet.getByRole("button", { name: T.sendForApproval, exact: true }));
      await page.keyboard.press("Enter");
      await expect(toast(page, `Sent to ${deciders} for approval`)).toBeVisible();
      await expect(dialog(page, T.askSheet)).toHaveCount(0);
      await expect(h2(page, T.waiting)).toBeVisible();
      expect((await versionRow(proposalId, 1)).status).toBe("waiting");
    });

    test("5. the super admin approves on /approvals: the proposal line and the C4 line; a fresh code; the toast", async ({ browser, baseURL }) => {
      const page = await superAdmin(browser, baseURL);
      const { l1 } = rows();
      const q = defaultQuantity(l1);
      await page.goto("/approvals");
      await expect(main(page).getByRole("heading", { level: 1, name: "Approvals", exact: true })).toBeVisible();
      const c = waitingCard(page, theLead());
      await expect(c).toHaveCount(1);
      await expect(c.getByRole("link", { name: `Proposal ${ref}, version 1`, exact: true }))
        .toHaveAttribute("href", `/proposals/${proposalId}/versions/1`);
      const unit = `per ${l1.per} a month`;
      const c4 = `${await pageRupees(page, 50000)} less ${unit} · ${pct(l1.price_paise, offered())}% below tariff`
        + (q > 1 ? ` · ${await pageRupees(page, 50000 * q)} less a month across ${q} ${l1.per}s` : "");
      await expect(c.getByText(c4, { exact: true })).toBeVisible();
      await expect(c.getByText(askReason, { exact: true })).toBeVisible();
      const approve = c.getByRole("button", { name: T.approve, exact: true });
      if (superPhone) {
        await expectNoSideScroll(page, "/approvals with the proposal card");
        await expectTouchTarget(page, approve, "the card's Approve");
      }

      await approve.click();
      const sheet = dialog(page, T.approveSheet);
      await expect(sheet).toBeVisible();
      await sheet.getByLabel(new RegExp(`^${T.approveLabel}`)).fill(approveReason);
      if (superPhone) await expectNoSideScroll(page, "the open Approve request sheet");
      await makeCodeStale(page);
      await sheet.getByRole("button", { name: T.approve, exact: true }).click();
      const confirm = dialog(page, T.confirmSheet);
      await expect(confirm).toBeVisible();
      await confirm.getByLabel(T.codeLabel, { exact: true }).fill(await superTotp());
      await confirm.getByRole("button", { name: T.confirm, exact: true }).click();
      await expect(toast(page, `Approved. ${staffName} can now send proposal ${ref}, version 1.`)).toBeVisible();
      await expect(dialog(page, T.confirmSheet)).toHaveCount(0);
      await expect(waitingCard(page, theLead()), "the card leaves Waiting").toHaveCount(0);
      expect((await versionRow(proposalId, 1)).status).toBe("approved");
    });

    test("6. S-P-APPROVED; the date defaults to today + the validity days; \"Copy text\" (S-CT-COPIED) and the printable page carry the {SPACE LINE}", async ({ browser, baseURL }) => {
      const page = await staff(browser, baseURL);
      const { l1 } = rows();
      await openProposal(page);
      await expect(h2(page, T.approvedReady)).toBeVisible();
      const panel = card(page, T.sendThis);
      await expect(panel).toHaveCount(1);
      await expect(panel.getByLabel(new RegExp(`^${T.validUntilLabel}`))).toHaveValue(validUntil);
      if (staffPhone) {
        await expectNoSideScroll(page, "the proposal page (approved, send panel)");
        await expectAllTouchTargets(page, panel, "the send panel", [T.copyText, T.markSent]);
      }

      await staffCtx!.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(page.url()).origin });
      await panel.getByRole("button", { name: T.copyText, exact: true }).click();
      await expect(toast(page, T.copied)).toBeVisible();
      const text = await page.evaluate(() => navigator.clipboard.readText());
      const until = await pageFmtDate(page, validUntil);
      expect(text).toContain(spaceLine(until));
      // 11: not an offer, and who bills
      expect(text).toContain("\n\nThis proposal is not a binding offer. A contract needs a signed agreement.\n\n");
      expect(text).toMatch(/^Billed by: \S.+$/m);
      expect(text).toContain(`- ${l1.service_name}: ${defaultQuantity(l1)} ${l1.per}s at ${await pageRupees(page, offered())} per ${l1.per} a month`);
      expect(text).not.toContain("tariff");
      const tariffPrice = await pageRupees(page, l1.price_paise);
      // Line 1's tariff price never reaches the client (another line may cost the same amount, so it is matched per unit)
      expect(text, "line 1's tariff price is never in the client text").not.toContain(`at ${tariffPrice} per ${l1.per}`);

      // Q-S1 = (c): the printable page opens in a new tab with the {SPACE LINE} box for the picked date
      const [print] = await Promise.all([
        staffCtx!.waitForEvent("page"),
        panel.getByRole("link", { name: T.print, exact: true }).click(),
      ]);
      await expect(print).toHaveURL(new RegExp(`/proposals/${proposalId}/versions/1/print\\?valid_until=${validUntil}$`));
      await expect(print.getByText(spaceLine(until), { exact: true })).toBeVisible();
      await expect(print.getByText("This proposal is not a binding offer. A contract needs a signed agreement.", { exact: true })).toBeVisible();
      await expect(print.getByText(/^Billed by: \S/).first()).toBeVisible();
      await print.close();
    });

    test("7. \"Mark as sent\": the toast, S-P-SENT, and on the lead page the stage, the next follow-up and the History note", async ({ browser, baseURL }) => {
      const page = await staff(browser, baseURL);
      const next = addDays(todayIST(), firstDay);
      await openProposal(page);
      await expect(card(page, T.sendThis).getByRole("button", { name: T.markSent, exact: true })).toBeVisible();
      // 06c AC-7: proposal emails are off here, so the page offers none
      await expect(card(page, T.sendThis).getByRole("button", { name: "Send by email", exact: true })).toHaveCount(0);
      await card(page, T.sendThis).getByRole("button", { name: T.markSent, exact: true }).click();
      const sheet = dialog(page, T.markSheet);
      await expect(sheet).toBeVisible();
      if (staffPhone) {
        await expectNoSideScroll(page, "the Mark as sent sheet");
        await expectAllTouchTargets(page, sheet, "the Mark as sent sheet", ["Email", "WhatsApp", "On paper", "Other", T.markSent, T.cancel, T.close]);
      }
      // 06c AC-17: a choice comes first, and the page then says how it went
      await expect(sheet.getByRole("button", { name: T.markSent, exact: true })).toBeDisabled();
      await sheet.getByRole("group", { name: T.how, exact: true }).getByRole("button", { name: "WhatsApp", exact: true }).click();
      await sheet.getByRole("button", { name: T.markSent, exact: true }).click();
      await expect(toast(page, `Marked as sent. Next follow-up ${await pageFmtDate(page, next)}.`)).toBeVisible();
      await expect(dialog(page, T.markSheet)).toHaveCount(0);
      await expect(h2(page, T.sent)).toBeVisible();
      await expect(card(page, T.sent).getByText(T.sentHow, { exact: true })).toBeVisible();
      expect((await versionRow(proposalId, 1)).status).toBe("sent");

      await openLead(page);
      const header = main(page).getByRole("heading", { level: 1, name: theLead().contact, exact: true }).locator("xpath=../..");
      await expect(header.getByText(T.stageProposal, { exact: true })).toHaveCount(1);
      // The track marks done steps with a check: New and Requirement understood, so "Proposal sent" is current
      const track = main(page).getByRole("list").filter({ has: page.getByText(T.stageOpenEnd, { exact: true }) });
      await expect(track).toHaveCount(1);
      await expect(track.locator("svg")).toHaveCount(2);
      await expect(main(page).locator("section").filter({ has: page.getByText(T.nextFollowup, { exact: true }) })
        .getByText(await pageFmtDate(page, next), { exact: true })).toBeVisible();
      await expect(main(page).getByText(
        `Proposal ${ref}, version 1 marked sent. Valid until ${pgDateText(validUntil)}. Next follow-up ${pgDateText(next)}.`, { exact: true })).toBeVisible();
    });

    test("8. \"Make changes\" starts version 2, which carries version 1's approval (D-2); a quantity change loses it (S-ED-CARRY-LOST)", async ({ browser, baseURL }) => {
      const page = await staff(browser, baseURL);
      const { l2 } = rows();
      await openProposal(page);
      await expect(h2(page, T.sent)).toBeVisible();
      const make = main(page).getByRole("group", { name: T.sent, exact: true }).getByRole("button", { name: T.makeChanges, exact: true });
      if (staffPhone) await expectTouchTarget(page, make, "Make changes");
      await make.click();
      const sheet = dialog(page, T.startV2);
      await expect(sheet).toBeVisible();
      if (staffPhone) {
        await expectNoSideScroll(page, "the Start version 2 sheet");
        await expectAllTouchTargets(page, sheet, "the Start version 2 sheet", [T.startV2, T.cancel, T.close]);
      }
      await sheet.getByRole("button", { name: T.startV2, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/proposals/${proposalId}/versions/2$`));
      await expect(main(page).getByRole("heading", { level: 1, name: `Proposal ${ref}`, exact: true })).toBeFocused();
      await expect(toast(page, T.started)).toBeVisible();
      await expect(main(page).getByText(T.approvedBadge, { exact: true })).toBeVisible();
      await expect(h2(page, T.draftApproved)).toBeVisible();
      await expect(h2(page, T.sendThis)).toBeVisible();
      expect((await versionRow(proposalId, 2)).status).toBe("approved");
      if (staffPhone) {
        await expectNoSideScroll(page, "version 2 (carried draft)");
        await expectAllTouchTargets(page, main(page).getByRole("group", { name: T.version, exact: true }), "the version pills",
          [/^Version 2 · /, /^Version 1 · /]);
      }

      const qty = lineGroup(page, 2).getByLabel(T.quantity, { exact: true });
      await qty.fill(String(defaultQuantity(l2) + 1));
      await main(page).getByRole("group", { name: T.draftActions, exact: true }).getByRole("button", { name: T.saveDraft, exact: true }).click();
      await expect(toast(page, T.carryLost)).toBeVisible();
      await expect(h2(page, T.needsApproval)).toBeVisible();
      expect((await versionRow(proposalId, 2)).status).toBe("draft");
    });
  });
}

journey({ label: "desk-staff", contact: "E2E Proposals Desk", staff: DESKTOP, superSize: PHONE, saveAndAsk: false });
journey({ label: "phone-staff", contact: "E2E Proposals Phone", staff: PHONE, superSize: DESKTOP, saveAndAsk: true });

