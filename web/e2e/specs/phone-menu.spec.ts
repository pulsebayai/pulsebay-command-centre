// The top menu on a phone, a tablet and a laptop (roadmap 13, built in 15). Until now the phone tests opened each page by its address, so
// nobody saw that the menu itself was cut off after "Home". Here every page is reached through the menu.
//
// A link counts as reachable only if it can be seen and tapped where it already is: its whole box is inside the
// screen, it is at least 44 px tall (below 1280 px, where people tap), and the point in its middle belongs to it. Nothing is scrolled first, because
// a hidden sideways scroll was the fault. A tablet held upright (768 px) had the same fault. Read-only.
import { expect, test, type Page } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { expectNoSideScroll } from "../helpers/approvals";
import { expectHome } from "../helpers/signin";

const PAGES = {
  Home: null, Leads: "Leads", Customers: "Customers", Enquiries: "Short-term enquiries", Approvals: "Approvals", Settings: "Settings", Team: "Team",
} as const;
type Item = keyof typeof PAGES;
const STAFF: Item[] = ["Home", "Leads", "Customers", "Enquiries", "Settings"];
const SUPER: Item[] = ["Home", "Leads", "Customers", "Enquiries", "Approvals", "Settings", "Team"];

const link = (page: Page, name: Item) =>
  page.getByRole("navigation").getByRole("link", { name: name === "Approvals" ? /^Approvals(, \d+ waiting)?$/ : name, exact: true });

async function expectReachable(page: Page, name: Item): Promise<void> {
  const l = link(page, name);
  await expect(l).toBeVisible();
  const seen = await l.evaluate((el) => {
    const b = el.getBoundingClientRect();
    const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    return { left: b.left, right: b.right, height: b.height, width: document.documentElement.clientWidth, onTop: !!hit && el.contains(hit) };
  });
  expect(seen.left, `${name} starts inside the screen`).toBeGreaterThanOrEqual(0);
  expect(seen.right, `${name} ends inside the ${seen.width} px screen`).toBeLessThanOrEqual(seen.width);
  expect(seen.onTop, `a tap in the middle of ${name} reaches it`).toBe(true);
  if (seen.width < 1280) expect(seen.height, `${name} is at least 44 px tall`).toBeGreaterThanOrEqual(44);
}

for (const [who, items] of [["super", SUPER], ["staff", STAFF], ["landlord", ["Home"]]] as [("super" | "staff" | "landlord"), Item[]][]) {
  for (const width of [390, 360, 768, 1024, 1280]) {
    test.describe(`${who} at ${width} px`, () => {
      test.use({ storageState: authFile(who), viewport: { width, height: 780 }, hasTouch: true });

      test("every menu item can be seen and tapped, and opens its page", async ({ page }) => {
        await page.goto("/");
        await expectHome(page);
        await expect(page.getByRole("navigation").getByRole("link")).toHaveCount(items.length);
        for (const name of items) await expectReachable(page, name);
        await expectNoSideScroll(page, `Home as ${who}`);
        for (const name of [...items].reverse()) {
          await link(page, name).tap();
          await expect(link(page, name)).toHaveAttribute("aria-current", "page");
          const title = PAGES[name];
          if (title) await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
          else await expectHome(page);
        }
      });
    });
  }
}
