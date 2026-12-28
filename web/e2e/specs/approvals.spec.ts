// Approvals queue in a real browser: spec 04 AC-17 (end to end, desktop and phone), AC-3, AC-5,
// AC-6, AC-8, AC-9, AC-18, AC-20, AC-23 (states seen in the journey) and AC-U3, AC-U4, AC-U6,
// AC-U9; plan step 6a (D8, D10, D11, F1). Tester-owned.
//
// Each describe makes its own run-tagged lead ("E2E Test Co <run id> <suffix>") with the staff
// token, flags it with four "no answer" calls, and closes it as lost with the staff token in
// afterAll (a waiting request then closes as "no longer needed"). Cards and rows are found by this
// run's lead ref, and counts are asserted against a staff-token REST count or as deltas, so
// leftovers from a crashed run on dev don't matter.
//
// Fresh codes (D11, F1). A saved sign-in's code age depends on when the auth project ran, so a
// decision is never left to it: the super admin's page installs the clock before its first goto,
// and before the first decision the page clock moves +11 minutes, so "Confirm it's you" opens
// for certain. One code (superTotp, its own 30-second window) is entered. Later decisions in
// the same describe run in a new context made from that context's storage (the fresh session)
// on the real clock, so they need no second code. Budget: 1 code per viewport journey, 1 in the
// keyboard reject, 1 when a super admin approves their own request, and 1 in "already decided in another tab" (page B decides with the keyboard
// reject's fresh session; page A passes "Confirm it's you"). superTotp records each code's
// window-rule wait as a "totp" annotation (seconds).
//
// AC-U9 at 390 × 844 (Stage 5, finding I1): every visible button on the listed phone surfaces is at
// least 44 px tall (expectAllTouchTargets): /approvals (filter and cards), the decision sheets with their ×
// and "Confirm it's you", the ask and withdraw sheets, each flag-banner state the journey reaches, the
// Extensions card's Withdraw, and "Try again" on both Home cards, /approvals and the Extensions card
// (their error states, forced by answering approval_overview with a 500 in page.route). Desktop sizes
// are not constrained. Red until the builder's I1 change.
//
// Expected red on the step-3 head: no "Ask for more time" on the lead page, and /approvals falls
// through to Home (no h1 "Approvals"). Strings are the spec's copy (UX §2 A1–A4, §4 C1–C3, §5,
// §6); database-built text (history notes, refusals) is built with pgDateText / pgTimeText.
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { fixtureUsers } from "../fixtures/users";
import { authFile } from "../helpers/auth-files";
import { installClock, makeCodeStale } from "../helpers/clock";
import { pageFmtDate } from "../helpers/page-format";
import { addDays, todayIST } from "../helpers/run-tag";
import { expectHome } from "../helpers/signin";
import {
  approvalsNavName, askAs, cardActions, cardHeading, closeIfOpen, closeOrExtendCount, decidedRow, decidersText, dialog,
  expectAllTouchTargets, expectNoSideScroll, expectTouchTarget, focusAfterLeaving, homeTile, leadRequests, makeFlaggedLead, navApprovals,
  pageFmtDateTime, pgDateText, pgTimeText, silentDays, superTotp, tabTo, toast, userId, waitingCard, waitingCount,
  type RunLead,
} from "../helpers/approvals";

const T = {
  flagHeading: "Close or extend",
  firstLine: "4 attempts without a reply.",
  ask: "Ask for more time",
  askAgain: "Ask again",
  askSheet: "Ask for more time",
  untilLabel: "Keep it open until",
  whyLabel: "Why it's worth keeping",
  send: "Send request",
  withdrawRequest: "Withdraw request",
  withdrawSheet: "Withdraw request",
  withdrawLabel: "Why you're withdrawing",
  withdrawn: "Request withdrawn",
  decideLink: "Decide in Approvals",
  title: "Approvals",
  approve: "Approve",
  reject: "Reject",
  withdraw: "Withdraw",
  approveSheet: "Approve request",
  rejectSheet: "Reject request",
  approveLabel: "Reason for approving",
  rejectLabel: "Reason for rejecting",
  cancel: "Cancel",
  close: "Close",
  confirmSheet: "Confirm it's you",
  codeLabel: "6-digit code",
  confirm: "Confirm",
  decided: "Decided",
  extensions: "Extensions",
  extendedOnce: "Extended once",
  waitingToday: "Waiting since today",
  approvalsCard: "Approvals",
  waitingTile: "Waiting for your approval",
  type: "Lead extension",
  keepIt: "Keep it",
  tryAgain: "Try again",
} as const;

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

const staffName = fixtureUsers.staff.fullName;
const superName = fixtureUsers.super.fullName;

async function openLead(page: Page, lead: RunLead): Promise<void> {
  await page.goto(`/leads/${lead.id}`);
  await expect(page.getByRole("heading", { level: 1, name: lead.contact, exact: true })).toBeVisible();
}

async function openQueue(page: Page): Promise<void> {
  await page.goto("/approvals");
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: T.title, exact: true })).toBeVisible();
}

/** The flag banner (A1): its heading's container, which also holds the banner's text and actions. */
const flagBanner = (page: Page) =>
  page.getByRole("main").getByRole("heading", { name: T.flagHeading, exact: true }).locator("..");

/** The lead page's Extensions card (§3). */
const extensionsCard = (page: Page) =>
  page.getByRole("main").locator("section").filter({ has: page.getByRole("heading", { name: T.extensions, exact: true }) });

/** The banner's text line (A1), matched exactly inside the page's main area. */
const line = (page: Page, text: string) => page.getByRole("main").getByText(text, { exact: true });

/** S-L-FLAG for a lead the viewer can ask on (A1, first row). */
async function expectFlagState(page: Page, deciders: string): Promise<void> {
  const main = page.getByRole("main");
  await expect(main.getByText(T.flagHeading, { exact: true })).toBeVisible();
  await expect(line(page, `${T.firstLine} Close it as lost with a reason, or ask ${deciders} for more time if there's a real chance.`)).toBeVisible();
  await expect(main.getByRole("button", { name: T.ask, exact: true })).toBeVisible();
}

/** Ask in the UI (A3): date and reason, "Send request", the toast. */
async function askInUi(page: Page, until: string, reason: string, deciders: string, button: string = T.ask,
  check?: (sheet: Locator) => Promise<unknown>): Promise<void> {
  await page.getByRole("main").getByRole("button", { name: button, exact: true }).click();
  const sheet = dialog(page, T.askSheet);
  await expect(sheet).toBeVisible();
  await sheet.getByLabel(new RegExp(`^${T.untilLabel}`)).fill(until);
  await sheet.getByLabel(new RegExp(`^${T.whyLabel}`)).fill(reason);
  if (check) await check(sheet);
  await sheet.getByRole("button", { name: T.send, exact: true }).click();
  await expect(toast(page, `Request sent to ${deciders}`)).toBeVisible();
  await expect(dialog(page, T.askSheet)).toHaveCount(0);
}

/** S-L-WAITING for the staff requester (A1): the line, "Withdraw request", no "Decide in Approvals". */
async function expectWaitingState(page: Page, deciders: string, until: string): Promise<void> {
  const main = page.getByRole("main");
  await expect(main.getByText(T.flagHeading, { exact: true })).toBeVisible();
  const text = `${T.firstLine} ${staffName} asked ${deciders} for more time until ${await pageFmtDate(page, until)} on ${await pageFmtDate(page, todayIST())}. ${T.waitingToday}.`;
  await expect(line(page, text)).toBeVisible();
  await expect(main.getByRole("button", { name: T.withdrawRequest, exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: T.decideLink, exact: true })).toHaveCount(0);
}

type Size = { label: string; viewport: { width: number; height: number }; phone: boolean };

/** AC-17: the six journey steps at one size, sharing one lead and two signed-in contexts. */
function journey(size: Size): void {
  test.describe(`journey at ${size.viewport.width} × ${size.viewport.height}`, () => {
    test.describe.configure({ mode: "serial" });

    let lead: RunLead | null = null;
    let staffCtx: BrowserContext | null = null;
    let superCtx: BrowserContext | null = null;
    let staffPage: Page | null = null;
    let superPage: Page | null = null;
    let tileBefore = -1;
    // Inside the Ask window whatever close_or_extend_silent_days is (5 to 180): set in beforeAll.
    let days1 = 0;
    let until1 = "";
    let until2 = "";
    const reason1 = `E2E ${size.label}: they are waiting for their board's budget sign-off`;
    const reject = `E2E ${size.label}: no reply for weeks; close it with a check-back date`;
    const reason2 = `E2E ${size.label}: board meeting is fixed for next week, worth one more try`;
    const approve = `E2E ${size.label}: the board date is real`;

    const theLead = () => {
      if (!lead) throw new Error("No lead: beforeAll must pass first");
      return lead;
    };
    const ctxOptions = (baseURL: string | undefined, storageState: string | Awaited<ReturnType<BrowserContext["storageState"]>>) =>
      ({ baseURL, storageState, viewport: size.viewport, hasTouch: size.phone });

    async function staff(browser: Browser, baseURL: string | undefined): Promise<Page> {
      if (!staffPage) {
        staffCtx = await browser.newContext(ctxOptions(baseURL, authFile("staff")));
        staffPage = await staffCtx.newPage();
      }
      return staffPage;
    }

    async function superAdmin(browser: Browser, baseURL: string | undefined): Promise<Page> {
      if (!superPage) {
        superCtx = await browser.newContext(ctxOptions(baseURL, authFile("super")));
        superPage = await superCtx.newPage();
        await installClock(superPage);
      }
      return superPage;
    }

    test.beforeAll(async () => {
      const max = await silentDays();
      days1 = Math.min(7, max - 1);
      until1 = addDays(todayIST(), days1);
      until2 = addDays(todayIST(), max);
      lead = await makeFlaggedLead(`approvals ${size.label}`, `E2E Approvals ${size.label === "desktop" ? "Desktop" : "Phone"}`);
    });

    test.afterAll(async () => {
      await staffCtx?.close();
      await superCtx?.close();
      await closeIfOpen(lead);
    });

    test("1. the staff user sees S-L-FLAG and asks for more time; the banner shows S-L-WAITING", async ({ browser, baseURL }) => {
      const page = await staff(browser, baseURL);
      const deciders = await decidersText(await userId("staff"));
      await page.goto("/");
      await expectHome(page);
      tileBefore = await closeOrExtendCount(page);
      expect(tileBefore, "the run's flagged lead is counted").toBeGreaterThanOrEqual(1);
      if (size.phone) await expectNoSideScroll(page, "Home (staff)");

      await openLead(page, theLead());
      await expectFlagState(page, deciders);
      await expect(page.getByRole("main").getByText("No extensions yet", { exact: true })).toBeVisible();
      if (size.phone) await expectNoSideScroll(page, "the lead page with the flag banner");
      if (size.phone) await expectAllTouchTargets(page, flagBanner(page), "the S-L-FLAG banner", [T.ask]);
      await askInUi(page, until1, reason1, deciders, T.ask, size.phone
        ? (sheet) => expectAllTouchTargets(page, sheet, "the Ask for more time sheet", [T.send, T.cancel, T.close])
        : undefined);
      await expectWaitingState(page, deciders, until1);
      if (size.phone) {
        await expectAllTouchTargets(page, flagBanner(page), "the S-L-WAITING banner", [T.withdrawRequest]);
        await expectAllTouchTargets(page, extensionsCard(page), "the Extensions card with a waiting request", [T.withdraw]);
        // The withdraw sheet, opened from the banner and left with "Keep it" (nothing is written).
        await flagBanner(page).getByRole("button", { name: T.withdrawRequest, exact: true }).click();
        const withdrawSheet = dialog(page, T.withdrawSheet);
        await expect(withdrawSheet).toBeVisible();
        await expectAllTouchTargets(page, withdrawSheet, "the Withdraw request sheet", [T.withdrawRequest, T.keepIt, T.close]);
        await withdrawSheet.getByRole("button", { name: T.keepIt, exact: true }).click();
        await expect(dialog(page, T.withdrawSheet)).toHaveCount(0);
        await expectWaitingState(page, deciders, until1);
      }
      // The database's history note (Postgres month names).
      await expect(line(page, `Asked for more time until ${pgDateText(until1)}: ${reason1}`)).toBeVisible();
      expect((await leadRequests(theLead())).map((r) => ({ status: r.status, extend_until: r.extend_until })))
        .toEqual([{ status: "waiting", extend_until: until1 }]);
    });

    test("2. the super admin rejects it on /approvals with a fresh code and a reason", async ({ browser, baseURL }) => {
      const page = await superAdmin(browser, baseURL);
      const n = await waitingCount();
      expect(n, "the staff request is waiting for the super admin").toBeGreaterThanOrEqual(1);
      await openQueue(page);
      await expect(navApprovals(page), "AC-18: the nav count is the staff token's REST count").toHaveAccessibleName(approvalsNavName(n));

      const card = waitingCard(page, theLead());
      await expect(card).toHaveCount(1);
      await expect(cardHeading(page, theLead())).toContainText(T.type);
      await expect(card.getByRole("link", { name: `${theLead().contact} · ${theLead().company}`, exact: true }))
        .toHaveAttribute("href", `/leads/${theLead().id}`);
      await expect(card.getByText(`More time until ${await pageFmtDate(page, until1)} (${days1} ${days1 === 1 ? "day" : "days"} from today)`, { exact: true })).toBeVisible();
      await expect(card.getByText(reason1, { exact: true })).toBeVisible();
      await expect(card.getByText(`Asked by ${staffName} (lead owner)`, { exact: true })).toBeVisible();
      const sent = (await leadRequests(theLead()))[0].requested_at;
      await expect(card.getByText(`Sent ${await pageFmtDateTime(page, sent)} · ${T.waitingToday}`, { exact: true })).toBeVisible();
      const actions = cardActions(page, theLead());
      await expect(actions.getByRole("button", { name: T.approve, exact: true })).toBeEnabled();
      await expect(actions.getByRole("button", { name: T.reject, exact: true })).toBeEnabled();
      if (size.phone) {
        await expectNoSideScroll(page, "/approvals");
        await expectTouchTarget(page, actions.getByRole("button", { name: T.approve, exact: true }), "the card's Approve");
        await expectTouchTarget(page, actions.getByRole("button", { name: T.reject, exact: true }), "the card's Reject");
        await expectAllTouchTargets(page, page.getByRole("main"), "/approvals (filter and cards)",
          [/^Waiting \(\d+\)$/, T.decided, T.approve, T.reject]);
      }

      await actions.getByRole("button", { name: T.reject, exact: true }).click();
      const sheet = dialog(page, T.rejectSheet);
      await expect(sheet).toBeVisible();
      await sheet.getByLabel(new RegExp(`^${T.rejectLabel}`)).fill(reject);
      if (size.phone) {
        await expectNoSideScroll(page, "the open Reject request sheet");
        await expectTouchTarget(page, sheet.getByRole("button", { name: T.reject, exact: true }), "the sheet's Reject");
        await expectTouchTarget(page, sheet.getByRole("button", { name: T.cancel, exact: true }), "the sheet's Cancel");
        await expectAllTouchTargets(page, sheet, "the Reject request sheet", [T.reject, T.cancel, T.close]);
      }

      await makeCodeStale(page);
      await sheet.getByRole("button", { name: T.reject, exact: true }).click();
      const confirm = dialog(page, T.confirmSheet);
      await expect(confirm, "AC-7 screen: Confirm it's you opens on top of the decision sheet").toBeVisible();
      await expect(sheet, "the decision sheet stays open underneath").toBeVisible();
      await expect(sheet.getByLabel(new RegExp(`^${T.rejectLabel}`)), "the reason is kept").toHaveValue(reject);
      if (size.phone) await expectAllTouchTargets(page, confirm, "the Confirm it's you sheet", [T.confirm, T.cancel, T.close]);
      await confirm.getByLabel(T.codeLabel, { exact: true }).fill(await superTotp());
      await confirm.getByRole("button", { name: T.confirm, exact: true }).click();

      await expect(toast(page, `Rejected. ${staffName} will see your reason on the lead.`)).toBeVisible();
      await expect(dialog(page, T.confirmSheet)).toHaveCount(0);
      await expect(dialog(page, T.rejectSheet)).toHaveCount(0);
      await expect(waitingCard(page, theLead()), "the card leaves Waiting").toHaveCount(0);
      await expect(navApprovals(page), "the nav count drops by one").toHaveAccessibleName(approvalsNavName(n - 1));

      await page.getByRole("button", { name: T.decided, exact: true }).click();
      const row = decidedRow(page, theLead());
      await expect(row).toHaveCount(1);
      await expect(row.getByText("Rejected", { exact: true })).toBeVisible();
      await expect(row).toContainText(`Rejected by ${superName} · `);
      await expect(row.getByText(reject, { exact: true })).toBeVisible();
      expect((await leadRequests(theLead())).map((r) => ({ status: r.status, decision_reason: r.decision_reason, decider_name: r.decider_name })))
        .toEqual([{ status: "rejected", decision_reason: reject, decider_name: superName }]);

      // The fresh session carries on in a new context on the real clock (one code per journey, F1).
      const fresh = await superCtx!.storageState();
      await superCtx!.close();
      superCtx = await browser.newContext(ctxOptions(baseURL, fresh));
      superPage = await superCtx.newPage();
    });

    test("3. the staff user sees the rejection and its reason on the lead page (S-L-FLAG-AFTER-REJECT)", async ({ browser, baseURL }) => {
      const page = await staff(browser, baseURL);
      await openLead(page, theLead());
      await expect(page.getByRole("main").getByText(T.flagHeading, { exact: true })).toBeVisible();
      await expect(line(page, `${T.firstLine} Your last request was rejected by ${superName} on ${await pageFmtDate(page, todayIST())}: "${reject}"`)).toBeVisible();
      await expect(page.getByRole("main").getByRole("button", { name: T.askAgain, exact: true })).toBeVisible();
      if (size.phone) await expectAllTouchTargets(page, flagBanner(page), "the S-L-FLAG-AFTER-REJECT banner", [T.askAgain]);
      await expect(line(page, `Extension request rejected by ${superName}: ${reject}`)).toBeVisible();
    });

    test("4. the staff user asks again", async ({ browser, baseURL }) => {
      const page = await staff(browser, baseURL);
      const deciders = await decidersText(await userId("staff"));
      await askInUi(page, until2, reason2, deciders, T.askAgain, size.phone
        ? (sheet) => expectAllTouchTargets(page, sheet, "the Ask for more time sheet (asking again)", [T.send, T.cancel, T.close])
        : undefined);
      await expectWaitingState(page, deciders, until2);
      if (size.phone) await expectAllTouchTargets(page, flagBanner(page), "the S-L-WAITING banner (second request)", [T.withdrawRequest]);
      expect((await leadRequests(theLead())).map((r) => r.status)).toEqual(["waiting", "rejected"]);
    });

    test("5. the super admin approves the second request (no second code)", async ({ browser, baseURL }) => {
      const page = await superAdmin(browser, baseURL);
      const n = await waitingCount();
      await openQueue(page);
      await expect(navApprovals(page)).toHaveAccessibleName(approvalsNavName(n));
      const card = waitingCard(page, theLead());
      await expect(card).toHaveCount(1);
      await card.getByRole("button", { name: T.approve, exact: true }).click();
      const sheet = dialog(page, T.approveSheet);
      await expect(sheet).toBeVisible();
      await sheet.getByLabel(new RegExp(`^${T.approveLabel}`)).fill(approve);
      if (size.phone) {
        await expectNoSideScroll(page, "the open Approve request sheet");
        await expectAllTouchTargets(page, sheet, "the Approve request sheet", [T.approve, T.cancel, T.close]);
      }
      await sheet.getByRole("button", { name: T.approve, exact: true }).click();

      await expect(toast(page, `Approved. ${theLead().contact} isn't flagged until ${await pageFmtDate(page, until2)}.`)).toBeVisible();
      await expect(dialog(page, T.confirmSheet), "the code from step 2 is still fresh").toHaveCount(0);
      await expect(dialog(page, T.approveSheet)).toHaveCount(0);
      await expect(waitingCard(page, theLead())).toHaveCount(0);
      await expect(navApprovals(page)).toHaveAccessibleName(approvalsNavName(n - 1));
      if (size.phone) {
        await page.goto("/");
        await expectHome(page);
        await expect(homeTile(page, T.approvalsCard, T.waitingTile)).toHaveText(String(n - 1));
        await expectNoSideScroll(page, "Home (super admin, Approvals and My requests cards)");
      }
    });

    test("6. Close or extend clears on the lead page (S-L-EXTENDED) and in Home's count", async ({ browser, baseURL }) => {
      const page = await staff(browser, baseURL);
      await openLead(page, theLead());
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { name: `Extended until ${await pageFmtDate(page, until2)}`, exact: true })).toBeVisible();
      const today = await pageFmtDate(page, todayIST());
      await expect(line(page, `Approved by ${superName} on ${today}: "${approve}". The lead isn't flagged until then. Unanswered attempts are counted again from ${today}.`)).toBeVisible();
      await expect(main.getByText(T.flagHeading, { exact: true }), "no flag banner").toHaveCount(0);
      await expect(main.getByText(T.extendedOnce, { exact: true })).toBeVisible();
      await expect(line(page, `Extension until ${pgDateText(until2)} approved by ${superName}: ${approve}`)).toBeVisible();
      if (size.phone) await expectNoSideScroll(page, "the lead page with the Extended strip and the Extensions card");

      await page.goto("/");
      await expectHome(page);
      await expect(homeTile(page, "Your leads", T.flagHeading), "Home's Close or extend drops by exactly 1").toHaveText(String(tileBefore - 1));
    });
  });
}

journey({ label: "desktop", viewport: DESKTOP, phone: false });

test.describe("withdraw from the lead page (AC-9)", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ storageState: authFile("staff") });

  let lead: RunLead | null = null;
  const until = addDays(todayIST(), 3);
  const ask = "E2E withdraw: they asked us to wait for their lease decision";
  const why = "E2E withdraw: they replied, so the lead isn't silent";
  test.beforeAll(async () => {
    lead = await makeFlaggedLead("approvals withdraw", "E2E Approvals Withdraw");
    await askAs("staff", lead, until, ask);
  });
  test.afterAll(async () => {
    await closeIfOpen(lead);
  });

  test("the staff user withdraws from the banner; the banner returns to S-L-FLAG and the request shows Withdrawn", async ({ page }) => {
    const deciders = await decidersText(await userId("staff"));
    await openLead(page, lead!);
    await expectWaitingState(page, deciders, until);
    await page.getByRole("main").getByRole("button", { name: T.withdrawRequest, exact: true }).click();
    const sheet = dialog(page, T.withdrawSheet);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText(`The request for more time until ${await pageFmtDate(page, until)} closes without a decision. You can ask again later.`, { exact: true })).toBeVisible();
    await sheet.getByLabel(new RegExp(`^${T.withdrawLabel}`)).fill(why);
    await sheet.getByRole("button", { name: T.withdrawRequest, exact: true }).click();

    await expect(toast(page, T.withdrawn)).toBeVisible();
    await expect(dialog(page, T.withdrawSheet)).toHaveCount(0);
    await expectFlagState(page, deciders);
    await expect(page.getByRole("main").getByRole("heading", { name: T.flagHeading, exact: true }), "D8: focus goes to the banner heading").toBeFocused();
    const ext = page.getByRole("main").locator("section").filter({ has: page.getByRole("heading", { name: T.extensions, exact: true }) });
    await expect(ext.getByText("Withdrawn", { exact: true })).toBeVisible();
    await expect(ext).toContainText(`Withdrawn by ${staffName} · `);
    await expect(line(page, `Extension request withdrawn: ${why}`)).toBeVisible();
    expect((await leadRequests(lead!)).map((r) => ({ status: r.status, decision_reason: r.decision_reason })))
      .toEqual([{ status: "withdrawn", decision_reason: why }]);
  });
});

journey({ label: "phone", viewport: PHONE, phone: true });

// AC-U9 (Stage 5, I1): "Try again" in the error states, at 390 × 844. approval_overview is answered
// with a 500 in page.route (nothing reaches the database), so Home's Approvals and My requests cards,
// /approvals and the lead page's Extensions card show their load errors.
test.describe("phone error states: Try again is at least 44 px tall (AC-U9)", () => {
  test.use({ storageState: authFile("super"), viewport: PHONE, hasTouch: true });

  let lead: RunLead | null = null;
  test.beforeAll(async () => {
    lead = await makeFlaggedLead("approvals errors", "E2E Approvals Errors");
  });
  test.afterAll(async () => {
    await closeIfOpen(lead);
  });

  test("Home's Approvals and My requests cards, /approvals and the Extensions card", async ({ page }) => {
    await page.route("**/rest/v1/approval_overview**", (route) => route.fulfill({
      status: 500, contentType: "application/json",
      body: JSON.stringify({ code: "XX000", details: null, hint: null, message: "E2E: approval_overview is unavailable" }),
    }));
    const main = page.getByRole("main");
    const card = (heading: string) => main.locator("section").filter({ has: page.getByRole("heading", { name: heading, exact: true }) });

    await page.goto("/");
    await expectHome(page);
    await expect(card(T.approvalsCard).getByText("Couldn't load approvals.", { exact: true })).toBeVisible();
    await expectAllTouchTargets(page, card(T.approvalsCard), "Home's Approvals card (load error)", [T.tryAgain]);
    await expect(card("My requests").getByText("Couldn't load your requests.", { exact: true })).toBeVisible();
    await expectAllTouchTargets(page, card("My requests"), "Home's My requests card (load error)", [T.tryAgain]);
    await expectNoSideScroll(page, "Home with both cards in their load errors");

    await openQueue(page);
    await expect(main.getByText("Couldn't load approvals.", { exact: true })).toBeVisible();
    await expectAllTouchTargets(page, main, "/approvals (load error)", [/^Waiting \(\d+\)$/, T.decided, T.tryAgain]);

    await openLead(page, lead!);
    await expect(extensionsCard(page).getByText("Couldn't load extension requests.", { exact: true })).toBeVisible();
    await expectAllTouchTargets(page, extensionsCard(page), "the Extensions card (load error)", [T.tryAgain]);
  });
});

test.describe("a super admin's own request (10 AC-6, AC-8)", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ storageState: authFile("super") });

  let lead: RunLead | null = null;
  const until = addDays(todayIST(), 4);
  const ask = "E2E own request: their founder is back from travel next week";
  const why = "E2E own request: not needed after all";
  const approve = "E2E own request: my own call, the date is real";
  test.beforeAll(async () => {
    lead = await makeFlaggedLead("approvals own", "E2E Approvals Own", await userId("super"));
  });
  test.afterAll(async () => {
    await closeIfOpen(lead);
  });

  async function askForOwn(page: Page): Promise<void> {
    await openLead(page, lead!);
    await page.getByRole("main").getByRole("button", { name: T.ask, exact: true }).click();
    const askSheet = dialog(page, T.askSheet);
    // "you or {the other}", or "you" when E2E Super is the only active super admin
    await expect(askSheet.getByText(/^You( or .+)? can decide it in Approvals\. Until then the lead stays flagged, and you can keep working it as normal\.$/)).toBeVisible();
    await askSheet.getByLabel(new RegExp(`^${T.untilLabel}`)).fill(until);
    await askSheet.getByLabel(new RegExp(`^${T.whyLabel}`)).fill(ask);
    await askSheet.getByRole("button", { name: T.send, exact: true }).click();
    await expect(toast(page, "Request sent. You can decide it in Approvals.")).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: T.decideLink, exact: true })).toBeVisible();
  }

  test("it is counted, shows S-Q-OWN with Approve and Reject, and is withdrawn from the card", async ({ page }) => {
    const n = await waitingCount();
    await askForOwn(page);
    expect(await waitingCount(), "the REST count of waiting requests goes up by one").toBe(n + 1);

    await page.goto("/");
    await expectHome(page);
    await expect(navApprovals(page)).toHaveAccessibleName(approvalsNavName(n + 1));
    await expect(homeTile(page, T.approvalsCard, T.waitingTile)).toHaveText(String(n + 1));

    await openQueue(page);
    await expect(navApprovals(page)).toHaveAccessibleName(approvalsNavName(n + 1));
    const card = waitingCard(page, lead!);
    await expect(card).toHaveCount(1);
    await expect(card.getByText("This is your request. You can decide it yourself.", { exact: true })).toBeVisible();
    await expect(card.getByText(`Asked by ${superName} (lead owner)`, { exact: true })).toBeVisible();
    const actions = cardActions(page, lead!);
    await expect(actions.getByRole("button", { name: T.withdraw, exact: true })).toBeVisible();
    await expect(actions.getByRole("button", { name: T.approve, exact: true })).toBeEnabled();
    await expect(actions.getByRole("button", { name: T.reject, exact: true })).toBeEnabled();

    // D8: focus after the card leaves is the next card's heading, else the last card's, else the h1.
    const target = await focusAfterLeaving(page, lead!);

    await actions.getByRole("button", { name: T.withdraw, exact: true }).click();
    const sheet = dialog(page, T.withdrawSheet);
    await sheet.getByLabel(new RegExp(`^${T.withdrawLabel}`)).fill(why);
    await sheet.getByRole("button", { name: T.withdrawRequest, exact: true }).click();
    await expect(toast(page, T.withdrawn)).toBeVisible();
    await expect(waitingCard(page, lead!)).toHaveCount(0);
    await expect(target, "D8: focus goes to the next card's heading, or the page heading").toBeFocused();
    await expect(navApprovals(page)).toHaveAccessibleName(approvalsNavName(n));
    expect((await leadRequests(lead!)).map((r) => r.status)).toEqual(["withdrawn"]);
  });

  test("asked again, they approve it themselves with a fresh code and a reason, and the lead is extended", async ({ page }) => {
    await installClock(page);
    await askForOwn(page);
    await page.getByRole("main").getByRole("link", { name: T.decideLink, exact: true }).click();
    await expect(waitingCard(page, lead!)).toHaveCount(1);
    await cardActions(page, lead!).getByRole("button", { name: T.approve, exact: true }).click();
    const sheet = dialog(page, T.approveSheet);
    await sheet.getByLabel(new RegExp(`^${T.approveLabel}`)).fill(approve);
    await makeCodeStale(page);
    await sheet.getByRole("button", { name: T.approve, exact: true }).click();
    const confirm = dialog(page, T.confirmSheet);
    await expect(confirm, "their own request needs a fresh code too").toBeVisible();
    await confirm.getByLabel(T.codeLabel, { exact: true }).fill(await superTotp());
    await confirm.getByRole("button", { name: T.confirm, exact: true }).click();
    await expect(toast(page, `Approved. ${lead!.contact} isn't flagged until ${await pageFmtDate(page, until)}.`)).toBeVisible();
    await expect(waitingCard(page, lead!)).toHaveCount(0);

    const newest = (await leadRequests(lead!))[0];
    expect({ status: newest.status, reason: newest.decision_reason, asked: newest.requester_name, decided: newest.decider_name })
      .toEqual({ status: "approved", reason: approve, asked: superName, decided: superName });
    await openLead(page, lead!);
    await expect(page.getByRole("main").getByRole("heading", { name: `Extended until ${await pageFmtDate(page, until)}`, exact: true })).toBeVisible();
    await expect(line(page, `Extension until ${pgDateText(until)} approved by ${superName}: ${approve}`)).toBeVisible();
  });
});

// One describe, so the code entered in the keyboard reject keeps page B of "already decided"
// fresh (F1: one code there, for page A's "Confirm it's you").
test.describe("keyboard only (AC-U3, AC-U4), then already decided in another tab (AC-8 screen)", () => {
  test.describe.configure({ mode: "serial" });

  let lead: RunLead | null = null;
  let twoTabs: RunLead | null = null;
  let until = "";
  let fresh: Awaited<ReturnType<BrowserContext["storageState"]>> | null = null;
  const ask = "E2E keyboard: they are comparing two offers this month";
  test.beforeAll(async () => {
    until = addDays(todayIST(), await silentDays());
    lead = await makeFlaggedLead("approvals keyboard", "E2E Approvals Keyboard");
    twoTabs = await makeFlaggedLead("approvals two tabs", "E2E Approvals Two Tabs");
    await askAs("staff", twoTabs, addDays(todayIST(), 5), "E2E two tabs: they want a second site visit");
  });
  test.afterAll(async () => {
    await closeIfOpen(lead);
    await closeIfOpen(twoTabs);
  });

  test.describe("staff", () => {
    test.use({ storageState: authFile("staff") });

    test("a whole ask with the keyboard; focus then goes to the banner heading", async ({ page }) => {
      const deciders = await decidersText(await userId("staff"));
      await openLead(page, lead!);
      await tabTo(page, page.getByRole("main").getByRole("button", { name: T.ask, exact: true }));
      await page.keyboard.press("Enter");
      const sheet = dialog(page, T.askSheet);
      await expect(sheet).toBeVisible();
      const date = sheet.getByLabel(new RegExp(`^${T.untilLabel}`));
      await expect(date, "AC-U3: the date is focused on a wide screen").toBeFocused();
      await expect(date, "the default is the latest allowed date").toHaveValue(until);
      await tabTo(page, sheet.getByLabel(new RegExp(`^${T.whyLabel}`)));
      await page.keyboard.type(ask);
      await tabTo(page, sheet.getByRole("button", { name: T.send, exact: true }));
      await page.keyboard.press("Enter");

      await expect(toast(page, `Request sent to ${deciders}`)).toBeVisible();
      await expect(dialog(page, T.askSheet)).toHaveCount(0);
      await expectWaitingState(page, deciders, until);
      await expect(page.getByRole("main").getByRole("heading", { name: T.flagHeading, exact: true }), "D8: focus goes to the banner heading").toBeFocused();
    });
  });

  test.describe("super admin", () => {
    test.use({ storageState: authFile("super") });

    test("a whole reject with the keyboard: Escape in Confirm it's you returns to Reject, then focus moves on; the filter switches", async ({ page }) => {
      const reject = "E2E keyboard: no reply since the visit";
      await installClock(page);
      await openQueue(page);
      await expect(cardHeading(page, lead!)).toHaveCount(1);
      const target = await focusAfterLeaving(page, lead!);

      const card = waitingCard(page, lead!);
      await tabTo(page, card.getByRole("link", { name: `${lead!.contact} · ${lead!.company}`, exact: true }));
      await tabTo(page, cardActions(page, lead!).getByRole("button", { name: T.reject, exact: true }));
      await page.keyboard.press("Enter");
      const sheet = dialog(page, T.rejectSheet);
      await expect(sheet).toBeVisible();
      const reason = sheet.getByLabel(new RegExp(`^${T.rejectLabel}`));
      await expect(reason, "AC-U3: the reason is focused on a wide screen").toBeFocused();
      await page.keyboard.type(reject);
      await page.keyboard.press("Enter");
      await page.keyboard.type("Second line");
      await expect(reason, "AC-U4: Enter adds a new line and doesn't submit").toHaveValue(`${reject}\nSecond line`);
      await expect(sheet).toBeVisible();

      await makeCodeStale(page);
      const button = sheet.getByRole("button", { name: T.reject, exact: true });
      await tabTo(page, button);
      await page.keyboard.press("Enter");
      const confirm = dialog(page, T.confirmSheet);
      await expect(confirm).toBeVisible();
      await expect(confirm.getByLabel(T.codeLabel, { exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(confirm).toHaveCount(0);
      await expect(sheet, "S-DEC-CODE-CANCELLED: the decision sheet stays").toBeVisible();
      await expect(reason).toHaveValue(`${reject}\nSecond line`);
      await expect(button, "AC-U3: focus is back on the sheet's Reject").toBeFocused();

      await page.keyboard.press("Enter");
      await expect(confirm).toBeVisible();
      await expect(confirm.getByLabel(T.codeLabel, { exact: true })).toBeFocused();
      await page.keyboard.type(await superTotp());
      await page.keyboard.press("Enter");
      await expect(toast(page, `Rejected. ${staffName} will see your reason on the lead.`)).toBeVisible();
      await expect(dialog(page, T.rejectSheet)).toHaveCount(0);
      await expect(waitingCard(page, lead!)).toHaveCount(0);
      await expect(target, "AC-U3: focus goes to the next card's heading, or the page heading").toBeFocused();

      const decided = page.getByRole("button", { name: T.decided, exact: true });
      await tabTo(page, decided);
      await page.keyboard.press("Enter");
      await expect(decided).toHaveAttribute("aria-pressed", "true");
      await expect(decidedRow(page, lead!).getByText("Rejected", { exact: true })).toBeVisible();
      const waiting = page.getByRole("button", { name: /^Waiting \(\d+\)$/ });
      await tabTo(page, waiting);
      await page.keyboard.press("Enter");
      await expect(waiting).toHaveAttribute("aria-pressed", "true");
      await expect(decided).toHaveAttribute("aria-pressed", "false");
      expect((await leadRequests(lead!)).map((r) => ({ status: r.status, decision_reason: r.decision_reason })))
        .toEqual([{ status: "rejected", decision_reason: `${reject}\nSecond line` }]);
      fresh = await page.context().storageState();
    });

    test("already decided in another tab: page A submits after page B approved, and S-DEC-ALREADY-DECIDED names the decider, the time and the reason", async ({ browser, baseURL }) => {
      if (!fresh) throw new Error("No fresh session: the keyboard reject must pass first");
      const reasonA = "E2E two tabs: page A's reason";
      const reasonB = "E2E two tabs: page B got there first";
      // Both pages share the sign-in. B runs on the real clock with the session made fresh by the
      // keyboard reject's code, so it decides without a prompt; A's clock is 11 minutes ahead, so A
      // passes "Confirm it's you" with its own code (D11).
      const ctxA = await browser.newContext({ baseURL, storageState: fresh, viewport: DESKTOP });
      const ctxB = await browser.newContext({ baseURL, storageState: fresh, viewport: DESKTOP });
      try {
        const pageA = await ctxA.newPage();
        const pageB = await ctxB.newPage();
        await installClock(pageA);
        await openQueue(pageA);
        await openQueue(pageB);

        await cardActions(pageA, twoTabs!).getByRole("button", { name: T.approve, exact: true }).click();
        const sheetA = dialog(pageA, T.approveSheet);
        await sheetA.getByLabel(new RegExp(`^${T.approveLabel}`)).fill(reasonA);

        await cardActions(pageB, twoTabs!).getByRole("button", { name: T.approve, exact: true }).click();
        const sheetB = dialog(pageB, T.approveSheet);
        await sheetB.getByLabel(new RegExp(`^${T.approveLabel}`)).fill(reasonB);
        await sheetB.getByRole("button", { name: T.approve, exact: true }).click();
        await expect(toast(pageB, `Approved. ${twoTabs!.contact} isn't flagged until ${await pageFmtDate(pageB, addDays(todayIST(), 5))}.`)).toBeVisible();
        await expect(dialog(pageB, T.confirmSheet), "page B's code is still fresh").toHaveCount(0);
        await expect(dialog(pageB, T.approveSheet)).toHaveCount(0);
        const decided = (await leadRequests(twoTabs!))[0];
        expect({ status: decided.status, decision_reason: decided.decision_reason }).toEqual({ status: "approved", decision_reason: reasonB });

        await makeCodeStale(pageA);
        await sheetA.getByRole("button", { name: T.approve, exact: true }).click();
        const confirmA = dialog(pageA, T.confirmSheet);
        await expect(confirmA).toBeVisible();
        await confirmA.getByLabel(T.codeLabel, { exact: true }).fill(await superTotp());
        await confirmA.getByRole("button", { name: T.confirm, exact: true }).click();
        await expect(dialog(pageA, T.confirmSheet)).toHaveCount(0);
        const alert = sheetA.getByRole("alert");
        await expect(alert).toHaveText(`${superName} already approved this request at ${pgTimeText(decided.decided_at!)}: "${reasonB}". Nothing was changed.`);
        // The footer's "Close" (the × button is also named "Close", but has no text).
        const footerClose = sheetA.getByRole("button", { name: T.close, exact: true }).filter({ hasText: /^Close$/ });
        await expect(footerClose).toBeVisible();
        await expect(sheetA.getByRole("button", { name: T.approve, exact: true })).toHaveCount(0);

        await footerClose.click();
        await expect(dialog(pageA, T.approveSheet)).toHaveCount(0);
        await expect(waitingCard(pageA, twoTabs!)).toHaveCount(0);
        await pageA.getByRole("button", { name: T.decided, exact: true }).click();
        const row = decidedRow(pageA, twoTabs!);
        await expect(row.getByText("Approved", { exact: true })).toBeVisible();
        await expect(row.getByText(reasonB, { exact: true })).toBeVisible();
        expect((await leadRequests(twoTabs!)).map((r) => ({ status: r.status, decision_reason: r.decision_reason })))
          .toEqual([{ status: "approved", decision_reason: reasonB }]);
      } finally {
        await ctxA.close();
        await ctxB.close();
      }
    });
  });
});
