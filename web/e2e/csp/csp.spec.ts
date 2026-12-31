// Project `csp` (after `auth`): spec 00c FR-6.7, AC-3 (staging part), Test strategy "FR-5 and
// FR-6 Headers and CSP" (`csp/csp.spec.ts`), plan step 7a. Tester-owned.
//
// Defined only when E2E_TARGET=staging and E2E_EXPECT_VERCEL_HEADERS=1 (playwright.config.ts), so
// it always runs against a deployed Preview with Vercel's real headers. Read-only: it writes
// nothing, signs in with nothing new (the saved super, staff and landlord sign-ins of auth.setup),
// and never uses the service key or Playwright's `request` fixture.
//
// Every test runs with:
//   - the CSP violation listener of smoke/csp-listener.ts (the code smoke's permanent self-test
//     proves on every PR), installed before the page opens. After each page the test asserts the
//     document recorded no securitypolicyviolation event, and at teardown no console message
//     containing "Content Security Policy" was seen;
//   - a read-only watcher on the whole Supabase origin (rule in csp/read-rule.ts, proven by
//     guards/csp-read-rule.spec.ts): every request must be a GET or HEAD (HEAD: the approvals
//     badge count), except exactly POST /rest/v1/rpc/whoami (a `stable` read the app makes on
//     every page; supabase-js sends RPCs as POST), POST /rest/v1/rpc/first_contact_by_location (a
//     `stable` read on a super admin's Home), POST /rest/v1/rpc/email_health (a `stable` read on a
//     super admin's Home and Emails tab) and POST /auth/v1/token?grant_type=refresh_token
//     (the session refresh); anything under /functions/v1 is flagged whatever the method. It must
//     also see at least one /rest/v1 request, so it can't pass by watching the wrong origin.
//
// The first test is the self-check (spec Risks, "Report-only header and the browser"): on `/`
// under the deployed header it appends one inline <script> setting window.__cspProbe = 1 and
// expects exactly one script-src (or script-src-elem) event with blockedURI "inline", disposition
// "report" when E2E_CSP_REPORT_ONLY=1 and "enforce" otherwise; window.__cspProbe is 1 in
// report-only and undefined when enforced, which proves the phase from the browser's side. Then
// it clears the records. A silent listener fails it, so it fails the project.
//
// Then, as super and as staff: /, /leads, the first lead's page (if any lead is visible to the
// role), /customers and the first customer's page, /enquiries, /approvals, /team, /settings and each settings tab link. As landlord: / only.
// Strings are copied from web/src/staff/{pages/Home,leads/LeadsPage,leads/EnquiriesPage,
// approvals/ApprovalsPage,pages/Team,settings/SettingsPage}.tsx.
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import type { RoleKey } from "../fixtures/users";
import { authFile } from "../helpers/auth-files";
import { supabaseUrl } from "../helpers/env";
import { rest, savedAccessToken } from "../helpers/rest";
import { expectHome } from "../helpers/signin";
import { installCspListener, readCspViolations, type CspViolation } from "../smoke/csp-listener";
import { classifySupabaseRequest } from "./read-rule";

const REPORT_ONLY = process.env.E2E_CSP_REPORT_ONLY === "1";
const DISPOSITION = REPORT_ONLY ? "report" : "enforce";

const SELF_CHECK_TITLE = "self-check: the deployed CSP header fires one inline-script event in the listener";

const T = {
  leads: "Leads",
  customers: "Customers",
  enquiries: "Short-term enquiries",
  approvals: "Approvals",
  team: "Team",
  teamRefused: "Only super admins can manage the team",
  settings: "Settings",
} as const;

/** SettingsPage.tsx TABS, in order. "Emails" (06b AC-18) and "Audit log" (15 C-1) are for super admins only. */
const SETTINGS_TABS = ["tariffs", "locations", "billing", "lists", "follow-ups", "landlords"].map((s) => `/settings/${s}`);
const tabsFor = (role: string) => (role === "super" ? [...SETTINGS_TABS, "/settings/emails", "/settings/audit-log"] : SETTINGS_TABS);

type RestWatch = { seen: string[]; writes: string[] };

/** Records the app's requests to the Supabase origin; `writes` holds what csp/read-rule.ts flags. */
function watchRest(context: BrowserContext, origin: string): RestWatch {
  const watch: RestWatch = { seen: [], writes: [] };
  context.on("request", (req) => {
    const v = classifySupabaseRequest(req.method(), req.url(), origin);
    if (!v.onOrigin) return;
    if (v.rest) watch.seen.push(v.line);
    if (v.flagged) watch.writes.push(v.line);
  });
  return watch;
}

const test = base.extend<{ cspConsole: string[]; restWatch: RestWatch; cspListener: void }>({
  cspConsole: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use([]);
    },
    { scope: "test" },
  ],
  restWatch: [
    async ({ context }, use) => {
      const origin = new URL(supabaseUrl()).origin;
      const watch = watchRest(context, origin);
      await use(watch);
      expect(watch.writes, `csp is read-only: only GET/HEAD (plus POST /rest/v1/rpc/whoami, POST /rest/v1/rpc/first_contact_by_location, POST /rest/v1/rpc/email_health and POST /auth/v1/token?grant_type=refresh_token) and nothing under /functions/v1 on ${origin}`).toEqual([]);
      expect(watch.seen.length, `the read-only watcher saw the app's /rest/v1 requests on ${origin}`).toBeGreaterThan(0);
    },
    { auto: true },
  ],
  cspListener: [
    async ({ page, cspConsole }, use) => {
      await installCspListener(page, cspConsole);
      await use();
      expect(await readCspViolations(page), "no securitypolicyviolation events (window.__cspViolations)").toEqual([]);
      expect(cspConsole, 'no console message containing "Content Security Policy"').toEqual([]);
    },
    { auto: true },
  ],
});

/** The current document's events, with script-src-elem read as script-src. */
async function normalisedEvents(page: Page): Promise<Array<{ directive: string; blockedURI: string; disposition: string }> | string> {
  return page.evaluate(() => {
    const w = window as unknown as { __cspViolations?: CspViolation[] };
    if (w.__cspViolations === undefined) return "window.__cspViolations is undefined (no listener)";
    return w.__cspViolations.map((v) => ({
      directive: v.violatedDirective.replace(/^script-src-elem$/, "script-src"),
      blockedURI: v.blockedURI,
      disposition: v.disposition,
    }));
  });
}

/** After a page has rendered and the network is quiet: its document recorded no CSP event. */
async function expectNoCspEvents(page: Page, where: string): Promise<void> {
  await page.waitForLoadState("networkidle");
  expect(await readCspViolations(page), `no securitypolicyviolation events on ${where}`).toEqual([]);
}

async function open(page: Page, path: string, ready: (page: Page) => Promise<void>): Promise<void> {
  const res = await page.goto(path);
  expect(res, `navigation response for ${path}`).not.toBeNull();
  expect(res!.status(), `GET ${path}`).toBe(200);
  await ready(page);
  await expectNoCspEvents(page, path);
}

const h1 = (name: string) => async (page: Page) => {
  await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
};

test.describe("self-check", () => {
  test.use({ storageState: authFile("super") });

  test(SELF_CHECK_TITLE, async ({ page, cspConsole }) => {
    await page.goto("/");
    await expectHome(page);
    await expectNoCspEvents(page, "/ before the probe");
    expect(cspConsole, "no CSP console line before the probe").toEqual([]);

    await page.evaluate(() => {
      const s = document.createElement("script");
      s.textContent = "window.__cspProbe = 1;";
      document.body.appendChild(s);
    });
    await expect
      .poll(() => normalisedEvents(page), { message: `exactly one inline-script event with disposition ${DISPOSITION} (E2E_CSP_REPORT_ONLY=${REPORT_ONLY ? "1" : "unset"})` })
      .toEqual([{ directive: "script-src", blockedURI: "inline", disposition: DISPOSITION }]);
    const probe = await page.evaluate(() => (window as unknown as { __cspProbe?: unknown }).__cspProbe);
    expect(probe, REPORT_ONLY ? "report-only: the inline probe ran" : "enforced: the inline probe was blocked").toBe(REPORT_ONLY ? 1 : undefined);
    await expect
      .poll(() => cspConsole.length, { message: "exactly one console line for the probe" })
      .toBe(1);

    // Clear both records so the listener's teardown check stays the guard.
    await page.evaluate(() => {
      (window as unknown as { __cspViolations?: unknown[] }).__cspViolations?.splice(0);
    });
    cspConsole.splice(0);
  });
});

for (const role of ["super", "staff"] as const satisfies readonly RoleKey[]) {
  test.describe(`as ${role}`, () => {
    test.use({ storageState: authFile(role) });

    test(`${role}: / (Home)`, async ({ page }) => {
      await open(page, "/", expectHome);
    });

    test(`${role}: /leads`, async ({ page }) => {
      await open(page, "/leads", h1(T.leads));
    });

    test(`${role}: the first lead's page, if any`, async ({ page }) => {
      const res = await rest(savedAccessToken(role), "lead_overview?select=id&order=id.asc&limit=1");
      expect(res.status, `GET lead_overview as ${role}`).toBe(200);
      const rows = res.body as Array<{ id: string }>;
      if (rows.length === 0) {
        // FR-6.7 "the first lead's page if any": still load a page so the record means something.
        test.info().annotations.push({ type: "no-lead", description: `no lead visible to ${role}; opened /leads instead` });
        await open(page, "/leads", h1(T.leads));
        return;
      }
      await open(page, `/leads/${rows[0].id}`, async (p) => {
        await expect(p.getByRole("heading", { level: 1 })).toBeVisible();
      });
    });

    test(`${role}: /customers and the first customer's page, if any`, async ({ page }) => {
      await open(page, "/customers", h1(T.customers));
      const res = await rest(savedAccessToken(role), "customer_overview?select=id&order=id.asc&limit=1");
      expect(res.status, `GET customer_overview as ${role}`).toBe(200);
      const [first] = res.body as Array<{ id: string }>;
      if (first) await open(page, `/customers/${first.id}`, async (p) => { await expect(p.getByRole("heading", { level: 1 })).toBeVisible(); });
    });

    test(`${role}: /enquiries`, async ({ page }) => {
      await open(page, "/enquiries", h1(T.enquiries));
    });

    test(`${role}: /approvals`, async ({ page }) => {
      await open(page, "/approvals", h1(T.approvals));
    });

    test(`${role}: /team`, async ({ page }) => {
      await open(page, "/team", role === "super"
        ? h1(T.team)
        : async (p) => { await expect(p.getByText(T.teamRefused, { exact: true })).toBeVisible(); });
    });

    test(`${role}: /settings and each settings tab link`, async ({ page }) => {
      await open(page, "/settings", h1(T.settings));
      await expect(page).toHaveURL(new URL(SETTINGS_TABS[0], page.url()).href);
      const hrefs = await page
        .getByRole("main")
        .getByRole("link")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? "").filter((h) => h.startsWith("/settings/")));
      expect(hrefs, "the settings tab links").toEqual(tabsFor(role));
      for (const href of hrefs) {
        await open(page, href, h1(T.settings));
        await expect(page).toHaveURL(new URL(href, page.url()).href);
      }
    });
  });
}

test.describe("as landlord", () => {
  test.use({ storageState: authFile("landlord") });

  test("landlord: / (Home)", async ({ page }) => {
    await open(page, "/", expectHome);
  });
});
