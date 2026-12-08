// Versioned prices: spec 00-sdlc-foundations, FR-6 "prices.spec", AC-5(a)(c),
// "Characterization: Prices". Tester-owned. Characterization of today's behaviour
// (expected green).
//
// The super admin schedules an all-locations monthly price for Dedicated workstation
// starting today + 3650 days, then cancels it. Both actions ask "Confirm it's you":
// the page clock is moved +11 min before the first, and stays ahead, so the second
// asks again (FR-5 "Fresh code"). The current version must be identical in every
// column before and after. Strings are copied from web/src/staff/settings/
// {SettingsPage,Tariffs}.tsx and staff/auth/Reverify.tsx; text checks are exact.
//
// Leftover clean-up (spec 00b FR-3 N2b; added lines only, no assertion changed): before
// `before` is read, the scheduled all-locations monthly versions (effective_from > today)
// are read with the service key and classified (helpers/scheduled-prices.ts). Any row
// that is not a fixture user's "E2E scheduled price …" fails the test, naming its id,
// start date and reason; a real scheduled price is never cancelled. Each leftover from
// an earlier failed attempt is cancelled through the UI, latest first (History → reason
// "E2E cleanup <run id>" → "Cancel this scheduled price" → code), in its own browser
// context with its own page clock, so the journey below starts exactly as before.
// The Scheduled row is also checked by this run's reason.
import { expect, test, type Page } from "@playwright/test";
import { authFile, roleTotp } from "../helpers/auth-files";
import { installClock, makeCodeStale } from "../helpers/clock";
import { pageFmtDate, pageRupees } from "../helpers/page-format";
import { addDays, runId, todayIST } from "../helpers/run-tag";
import { service } from "../helpers/service";
import { classifyScheduled, type ScheduledRow } from "../helpers/scheduled-prices";
import { fixtureEmails } from "../fixtures/users";

test.describe.configure({ mode: "serial" });

const SERVICE = { code: "dedicated_workstation", name: "Dedicated workstation" } as const;
const T = {
  settingsTitle: "Settings",
  superSub: "Prices, locations, billing and the lists the team works from.",
  staffSub: "You can view these. Only Sankar or Raja can change them.",
  changePrice: "Change price",
  history: "History",
  addService: "Add service",
  editService: "Edit service",
  priceSheet: `Price for ${SERVICE.name}`,
  historySheet: `${SERVICE.name}: price history`,
  allLocations: "All locations",
  saveNewPrice: "Save new price",
  priceSaved: "Price saved",
  current: "Current",
  scheduled: "Scheduled",
  cancelScheduled: "Cancel this scheduled price",
  cancelled: "Scheduled price cancelled",
  confirmSheet: "Confirm it's you",
  codeLabel: "6-digit code",
  confirm: "Confirm",
} as const;

const NEW_PRICE_RUPEES = 4321;
const scheduleReason = `E2E scheduled price ${runId()}`;
const cancelReason = `E2E cancel scheduled price ${runId()}`;

type TariffRow = Record<string, unknown> & { id: string; price_paise: number; effective_from: string };

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const serviceRow = (page: Page) =>
  page.getByRole("main").getByRole("listitem").filter({ has: page.getByText(SERVICE.name, { exact: true }) });

/** The all-locations monthly version in force today, every column. */
async function currentVersion(): Promise<TariffRow> {
  const today = todayIST();
  const res = await service().from("tariffs").select("*")
    .eq("service_code", SERVICE.code).is("location_id", null).eq("unit", "month")
    .lte("effective_from", today).or(`effective_to.is.null,effective_to.gte.${today}`);
  expect(res.status, "the service read answers 200").toBe(200);
  expect(res.data, `exactly one current all-locations monthly price for ${SERVICE.code}`).toHaveLength(1);
  return res.data![0] as TariffRow;
}

const cleanupReason = `E2E cleanup ${runId()}`;

/** The scheduled all-locations monthly versions (effective_from > today), classified. */
async function scheduledVersions(): Promise<ReturnType<typeof classifyScheduled>> {
  const rows = await service().from("tariffs").select("id, effective_from, reason, created_by")
    .eq("service_code", SERVICE.code).is("location_id", null).eq("unit", "month")
    .gt("effective_from", todayIST()).order("effective_from", { ascending: false });
  expect(rows.status, "the service read answers 200").toBe(200);
  const fx = await service().from("staff_users").select("user_id").in("email", fixtureEmails());
  expect(fx.status, "the service read answers 200").toBe(200);
  return classifyScheduled((rows.data ?? []) as ScheduledRow[], new Set((fx.data ?? []).map((r) => String(r.user_id))));
}

/** N2b: cancels one leftover scheduled version through the UI, in a fresh context and page clock. */
async function cancelLeftover(page: Page, leftover: ScheduledRow): Promise<void> {
  const browser = page.context().browser();
  if (!browser) throw new Error("N2b clean-up: the page has no browser to open a clean-up context");
  const projectUse = test.info().project.use;
  const context = await browser.newContext({ storageState: authFile("super"), baseURL: projectUse.baseURL, viewport: projectUse.viewport });
  try {
    const p = await context.newPage();
    await installClock(p);
    await p.goto("/settings/tariffs");
    await expect(p.getByRole("heading", { level: 1, name: T.settingsTitle, exact: true })).toBeVisible();
    const row = serviceRow(p);
    await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: T.history, exact: true }).click();
    const history = dialog(p, T.historySheet);
    await expect(history).toBeVisible();
    const target = history.getByRole("listitem")
      .filter({ has: p.getByText(T.allLocations, { exact: true }) })
      .filter({ has: p.getByText(T.scheduled, { exact: true }) })
      .filter({ hasText: `${await pageFmtDate(p, leftover.effective_from)} – no end date · ${leftover.reason}` });
    await expect(target).toHaveCount(1);
    await history.getByLabel(/^Reason \(for ending or cancelling\)/).fill(cleanupReason);
    await makeCodeStale(p);
    await target.getByRole("button", { name: T.cancelScheduled, exact: true }).click();
    await confirmWithCode(p);
    await expect(p.getByText(T.cancelled, { exact: true })).toBeVisible();
    await expect(target).toHaveCount(0);
  } finally {
    await context.close();
  }
  const gone = await service().from("tariffs").select("id").eq("id", leftover.id);
  expect(gone.status, "the service read answers 200").toBe(200);
  expect(gone.data, `the leftover scheduled version ${leftover.id} is gone`).toEqual([]);
}

async function confirmWithCode(page: Page): Promise<void> {
  const confirm = dialog(page, T.confirmSheet);
  await expect(confirm).toBeVisible();
  await confirm.getByLabel(T.codeLabel, { exact: true }).fill(await roleTotp("super"));
  await confirm.getByRole("button", { name: T.confirm, exact: true }).click();
  await expect(dialog(page, T.confirmSheet)).toHaveCount(0);
}

test.describe("saved super sign-in", () => {
  test.use({ storageState: authFile("super") });

  test("scheduling a price 10 years ahead and cancelling it both ask for the code; the current version is unchanged", async ({ page }) => {
    // N2b: foreign scheduled versions fail here; leftovers are cancelled, latest first.
    const found = await scheduledVersions();
    expect(found.foreign, "scheduled versions that are not this suite's leftovers (never cancelled)").toEqual([]);
    if (found.leftovers.length > 0) test.setTimeout(test.info().timeout + found.leftovers.length * 60_000);
    for (const leftover of found.leftovers) await cancelLeftover(page, leftover);
    expect(await scheduledVersions(), "no scheduled version left before the journey").toEqual({ leftovers: [], foreign: [] });

    const before = await currentVersion();
    const startsOn = addDays(todayIST(), 3650);

    await installClock(page);
    await page.goto("/settings/tariffs");
    await expect(page.getByRole("heading", { level: 1, name: T.settingsTitle, exact: true })).toBeVisible();
    await expect(page.getByText(T.superSub, { exact: true })).toBeVisible();
    const row = serviceRow(page);
    await expect(row).toHaveCount(1);

    // Schedule
    await row.getByRole("button", { name: T.changePrice, exact: true }).click();
    const sheet = dialog(page, T.priceSheet);
    await expect(sheet).toBeVisible();
    const appliesTo = sheet.getByLabel(/^Applies to/);
    await expect(appliesTo).toHaveValue("");
    await expect(appliesTo.locator("option:checked")).toHaveText(T.allLocations);
    await sheet.getByLabel(/^Price per/).fill(String(NEW_PRICE_RUPEES));
    await sheet.getByLabel(/^Starts on/).fill(startsOn);
    await sheet.getByLabel(/^Reason/).fill(scheduleReason);

    await makeCodeStale(page);
    await sheet.getByRole("button", { name: T.saveNewPrice, exact: true }).click();
    await confirmWithCode(page);
    await expect(page.getByText(T.priceSaved, { exact: true })).toBeVisible();
    await expect(dialog(page, T.priceSheet)).toHaveCount(0);

    const added = await service().from("tariffs").select("id, price_paise, reason, effective_to")
      .eq("service_code", SERVICE.code).is("location_id", null).eq("unit", "month").eq("effective_from", startsOn);
    expect(added.status, "the service read answers 200").toBe(200);
    expect(added.data).toEqual([expect.objectContaining({ price_paise: NEW_PRICE_RUPEES * 100, reason: scheduleReason, effective_to: null })]);

    // History: the current version still there, the new one Scheduled
    const currentPrice = `${await pageRupees(page, before.price_paise)}/month`;
    const newPrice = `${await pageRupees(page, NEW_PRICE_RUPEES * 100)}/month`;
    await row.getByRole("button", { name: T.history, exact: true }).click();
    const history = dialog(page, T.historySheet);
    await expect(history).toBeVisible();
    const versions = history.getByRole("listitem");
    const allLocations = versions.filter({ has: page.getByText(T.allLocations, { exact: true }) });
    const scheduledRow = allLocations.filter({ has: page.getByText(T.scheduled, { exact: true }) });
    const currentRow = allLocations.filter({ has: page.getByText(T.current, { exact: true }) });
    await expect(scheduledRow).toHaveCount(1);
    await expect(scheduledRow.filter({ hasText: scheduleReason }), "the Scheduled row is this run's").toHaveCount(1);
    await expect(scheduledRow.getByText(newPrice, { exact: true })).toBeVisible();
    await expect(scheduledRow).toContainText(`${await pageFmtDate(page, startsOn)} – no end date · ${scheduleReason}`);
    await expect(currentRow).toHaveCount(1);
    await expect(currentRow.getByText(currentPrice, { exact: true })).toBeVisible();
    await expect(currentRow).toContainText(`${await pageFmtDate(page, before.effective_from)} – ${await pageFmtDate(page, addDays(startsOn, -1))}`);

    // Cancel, with a reason; the clock is still ahead, so the code is asked again
    await history.getByLabel(/^Reason \(for ending or cancelling\)/).fill(cancelReason);
    await scheduledRow.getByRole("button", { name: T.cancelScheduled, exact: true }).click();
    await confirmWithCode(page);
    await expect(page.getByText(T.cancelled, { exact: true })).toBeVisible();
    await expect(scheduledRow).toHaveCount(0);
    await expect(currentRow).toHaveCount(1);
    await expect(currentRow).toContainText(`${await pageFmtDate(page, before.effective_from)} – no end date`);

    const gone = await service().from("tariffs").select("id").eq("id", (added.data![0] as { id: string }).id);
    expect(gone.status, "the service read answers 200").toBe(200);
    expect(gone.data, "the cancelled version is gone").toEqual([]);
    expect(await currentVersion(), "the current version is identical in every column").toEqual(before);
  });
});

test.describe("saved staff sign-in", () => {
  test.use({ storageState: authFile("staff") });

  test("staff see that only Sankar or Raja can change prices, and no change buttons", async ({ page }) => {
    await page.goto("/settings/tariffs");
    await expect(page.getByRole("heading", { level: 1, name: T.settingsTitle, exact: true })).toBeVisible();
    await expect(page.getByText(T.staffSub, { exact: true })).toBeVisible();
    const row = serviceRow(page);
    await expect(row).toHaveCount(1);
    await expect(row.getByRole("button", { name: T.history, exact: true })).toBeVisible();
    const main = page.getByRole("main");
    await expect(main.getByRole("button", { name: T.changePrice, exact: true })).toHaveCount(0);
    await expect(main.getByRole("button", { name: T.addService, exact: true })).toHaveCount(0);
    await expect(main.getByRole("button", { name: T.editService, exact: true })).toHaveCount(0);
  });
});
