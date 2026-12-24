// Proposal outcomes in a real browser: spec 05b AC-2, AC-3, AC-5, AC-8, AC-10, AC-11 and AC-15's phone sizes; plan 05b
// step 7.
//
// Five tests, each with its own proposal, on three run-tagged leads ("E2E Test Co <run id> outcomes <label>") owned by
// the staff fixture. Set-up goes through the API with the staff token (create_proposal at tariff on a price-list row,
// with that row's minimum term, then mark_proposal_sent), so it holds on any environment's tariffs; every outcome is
// recorded through the screens. The Won sheet is opened and cancelled, never saved. afterAll closes the leads as lost,
// then runs proposalScope().check(). Residual (accepted, as 05): a run that crashes before its afterAll leaves its
// proposals unchecked.
//
// Red on main's app: each test fails at its first "Accepted", "Declined" or "Discard" button, which isn't there.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { pageFmtDate } from "../helpers/page-format";
import { rpcAs, savedAccessToken } from "../helpers/rest";
import { addDays, todayIST } from "../helpers/run-tag";
import {
  LOST_REASON, closeIfOpen, dialog, expectAllTouchTargets, expectNoSideScroll, expectTouchTarget, toast, type RunLead,
} from "../helpers/approvals";
import { createDraftAs, draftableRow, makeRunLead, priceRows, proposalRef, proposalScope, versionRow, type PriceRow } from "../helpers/proposals";

test.use({ storageState: authFile("staff") });

const NOT_RESERVED = "Space isn't reserved until the security deposit is received.";
const scope = proposalScope();
const leads: Record<"accept" | "outcomes" | "later", RunLead | null> = { accept: null, outcomes: null, later: null };
const lead = (k: keyof typeof leads) => { const l = leads[k]; if (!l) throw new Error("No lead: beforeAll must pass first"); return l; };
let row: PriceRow | null = null;

test.beforeAll(async () => {
  await scope.start();
  const found = (await priceRows()).find(draftableRow);
  expect(found, "the price list has a row createDraftAs can quote").toBeTruthy();
  row = found!;
  for (const k of Object.keys(leads) as (keyof typeof leads)[]) {
    leads[k] = await makeRunLead(`outcomes ${k}`, `E2E Outcomes ${k}`);
    scope.track(leads[k]);
  }
});

test.afterAll(async () => {
  for (const l of Object.values(leads)) await closeIfOpen(l);
  await scope.check();
});

const draftOn = (k: keyof typeof leads) => createDraftAs(lead(k), row!);
/** A proposal whose version 1 is marked sent (set-up, staff token) */
async function sentOn(k: keyof typeof leads): Promise<string> {
  const id = await draftOn(k);
  await rpcAs(savedAccessToken("staff"), "mark_proposal_sent",
    { p_version: (await versionRow(id, 1)).id, p_valid_until: addDays(todayIST(), 20), p_note: "E2E outcomes set-up" });
  return id;
}

const main = (page: Page) => page.getByRole("main");
const h2 = (scoped: Page | Locator, name: string) => scoped.getByRole("heading", { level: 2, name, exact: true });
const actions = (page: Page, name: string) => main(page).getByRole("group", { name, exact: true });
const button = (scoped: Locator, name: string) => scoped.getByRole("button", { name, exact: true });

/** Opens the Accepted sheet from S-P-SENT, checks it, and records the outcome */
async function accept(page: Page, note: string): Promise<void> {
  await button(actions(page, "Sent"), "Accepted").click();
  const sheet = dialog(page, "Mark as accepted");
  await expect(sheet).toContainText("This doesn't reserve any space. Space is reserved only once the security deposit is received.");
  await expect(button(sheet, "Mark as accepted")).toBeDisabled();
  await sheet.getByLabel("What did they agree to?", { exact: true }).fill(note);
  await button(sheet, "Mark as accepted").click();
  await expect(toast(page, "Marked as accepted. Mark the lead won when they sign up.")).toBeVisible();
  await expect(h2(main(page), "Accepted")).toBeFocused();
}

test("accepted: the panel, then the lead's strip, whose \"Mark won\" opens the Won sheet (cancelled)", async ({ page }) => {
  const id = await sentOn("accept");
  const ref = await proposalRef(id);
  await page.goto(`/proposals/${id}`);
  await accept(page, "E2E agreed on a call");
  await expect(main(page)).toContainText(NOT_RESERVED);
  await expect(button(actions(page, "Accepted"), "Mark won")).toBeVisible();
  await expect(button(main(page), "Copy text")).toBeVisible();
  expect((await versionRow(id, 1)).status).toBe("accepted");

  const l = lead("accept");
  await page.goto(`/leads/${l.id}`);
  await expect(h2(main(page), `Proposal ${ref} accepted`)).toBeVisible();
  await expect(main(page)).toContainText(
    `${l.contact} agreed to the prices and terms in version 1 on ${await pageFmtDate(page, todayIST())}. ${NOT_RESERVED} Mark the lead won when they sign up.`);
  await button(main(page), "Mark won").click();
  const won = dialog(page, "Mark as won");
  await expect(won).toBeVisible();
  await button(won, "Cancel").click();
  await expect(won).toBeHidden();
  await expect(h2(main(page), `Proposal ${ref} accepted`)).toBeVisible();
});

test("declined: a reason and a note; the lead stays open and \"Make changes\" is offered", async ({ page }) => {
  const id = await sentOn("outcomes");
  await page.goto(`/proposals/${id}`);
  await button(actions(page, "Sent"), "Declined").click();
  const sheet = dialog(page, "Mark as declined");
  await expect(sheet).toContainText("Pick a reason.");
  await sheet.getByRole("combobox", { name: "Why", exact: true }).selectOption(LOST_REASON);
  await expect(button(sheet, "Mark as declined")).toBeDisabled();
  await sheet.getByLabel("Note", { exact: true }).fill("E2E they picked another place");
  await button(sheet, "Mark as declined").click();
  await expect(toast(page, "Marked as declined. The lead stays open.")).toBeVisible();
  await expect(h2(main(page), "Declined")).toBeFocused();
  await expect(button(actions(page, "Declined"), "Make changes")).toBeVisible();
  expect((await versionRow(id, 1)).status).toBe("declined");
});

test("discard: a draft that was never sent, from the builder", async ({ page }) => {
  const id = await draftOn("outcomes");
  const ref = await proposalRef(id);
  await page.goto(`/proposals/${id}`);
  await button(actions(page, "Draft actions"), "Discard").click();
  const sheet = dialog(page, "Discard proposal");
  await expect(sheet).toContainText(`Proposal ${ref} won't be sent. It stays on the lead as Discarded and can't be brought back.`);
  await button(sheet, "Discard").click();
  await expect(toast(page, "Proposal discarded")).toBeVisible();
  await expect(h2(main(page), "Discarded")).toBeVisible();
  await expect(button(main(page), "Save draft")).toHaveCount(0);
  expect((await versionRow(id, 1)).status).toBe("discarded");
});

test("accepted with a later draft: version 2 can't be sent; discarding it opens version 1", async ({ page }) => {
  const id = await sentOn("later");
  await rpcAs(savedAccessToken("staff"), "start_proposal_version", { p_proposal: id });
  await page.goto(`/proposals/${id}/versions/1`);
  await accept(page, "E2E agreed to version 1 by email");

  await page.goto(`/proposals/${id}/versions/2`);
  await expect(h2(main(page), "Version 1 was accepted")).toBeVisible();
  await expect(main(page)).toContainText("Accepted is final for this proposal, so version 2 can't be changed or sent.");
  await expect(button(main(page), "Save draft")).toHaveCount(0);
  await expect(button(main(page), "Mark as sent")).toHaveCount(0);
  await button(actions(page, "Version 1 was accepted"), "Discard").click();
  const sheet = dialog(page, "Discard version 2");
  await expect(sheet).toContainText("Version 2 won't be sent. Version 1 stays as the one the client has.");
  await button(sheet, "Discard").click();
  await expect(toast(page, "Version 2 discarded")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/proposals/${id}/versions/1$`));
  await expect(h2(main(page), "Accepted")).toBeVisible();
  expect((await versionRow(id, 2)).status).toBe("discarded");
});

test.describe("at 390 × 844", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the three sheets fit: no side scroll, controls at least 44 px tall (all cancelled)", async ({ page }) => {
    const sent = await sentOn("outcomes");
    const draft = await draftOn("outcomes");
    const check = async (opener: Locator, title: string, buttons: string[], cancel: string) => {
      await expectTouchTarget(page, opener, `the button that opens "${title}"`);
      await opener.click();
      const sheet = dialog(page, title);
      await expect(sheet).toBeVisible();
      await expectNoSideScroll(page, `"${title}"`);
      await expectAllTouchTargets(page, sheet, `"${title}"`, buttons);
      await button(sheet, cancel).click();
      await expect(sheet).toBeHidden();
    };
    await page.goto(`/proposals/${sent}`);
    await expect(h2(main(page), "Sent")).toBeVisible();
    await expectNoSideScroll(page, "the sent proposal");
    await check(button(actions(page, "Sent"), "Accepted"), "Mark as accepted", ["Mark as accepted", "Cancel", "Close"], "Cancel");
    await check(button(actions(page, "Sent"), "Declined"), "Mark as declined", ["Mark as declined", "Cancel", "Close"], "Cancel");
    await page.goto(`/proposals/${draft}`);
    await check(button(actions(page, "Draft actions"), "Discard"), "Discard proposal", ["Discard", "Keep it", "Close"], "Keep it");
  });
});
