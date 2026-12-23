// Proposals: who sees and does what. Spec 05 AC-12 and AC-U9 (the "proposals-access.spec.ts" line of "Detail: e2e");
// plan 05 step 7a. Tester-owned.
//
// One run-tagged lead ("E2E Test Co <run id> proposals access"), owned by the staff fixture, gets one draft at tariff
// made with the staff token in beforeAll (create_proposal; at the landlord fixture's location, ECR, when it has a
// price, so the landlord is linked to the proposal's location; the term is the row's minimum commitment, so the set-up
// is valid on any environment's tariffs, e.g. dev's 12-month Registration desk). afterAll closes the lead as lost with the staff token,
// then runs proposalScope().check() (spec decision 1, T7): every proposal created since this file's beforeAll is on
// this file's lead. Residual (accepted): a run that crashes before its afterAll leaves that window unchecked.
//
// Expected red on the step-3 head (no proposal routes): the three landlord route cases fail on
// getByRole("heading", { level: 1, name: "Proposal", exact: true }) (Home renders instead). The security cases
// (landlord REST HTTP 200 [] from the five relations with the staff read non-vacuous, and rpc/create_proposal refused
// for the landlord) and "Lead not found" are expected green there: their red was proved in step 1 (proposals.sql §12),
// and "Lead not found" is a characterization.
import { expect, test, type Page } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { expectZeroRows, rest, savedAccessToken } from "../helpers/rest";
import { closeIfOpen, type RunLead } from "../helpers/approvals";
import { createDraftAs, draftableRow, makeRunLead, priceRows, proposalScope } from "../helpers/proposals";

const T = {
  title: "Proposal",
  refused: "Proposals are for the Pulsebay team",
  goHome: "Go to Home",
  createRefused: "Only the Pulsebay team can prepare proposals.",
  notFound: "Lead not found",
} as const;

const RELATIONS = ["proposals", "proposal_versions", "proposal_lines", "proposal_version_overview", "proposal_price_list"] as const;

const scope = proposalScope();
let lead: RunLead | null = null;
let proposalId: string | null = null;
const theLead = () => { if (!lead) throw new Error("No lead: beforeAll must pass first"); return lead; };
const theProposal = () => { if (!proposalId) throw new Error("No proposal: beforeAll must pass first"); return proposalId; };

test.beforeAll(async () => {
  await scope.start();
  const rows = (await priceRows()).filter(draftableRow);
  expect(rows.length, "the price list has a row createDraftAs can quote").toBeGreaterThan(0);
  const row = rows.find((r) => r.location_code === "ECR") ?? rows[0];
  lead = await makeRunLead("proposals access", "E2E Proposals Access");
  scope.track(lead);
  proposalId = await createDraftAs(lead, row);
});

test.afterAll(async () => {
  await closeIfOpen(lead);
  await scope.check();
});

/** The staff token's proposals on this run's lead (HTTP 200 first) */
async function staffProposalIds(): Promise<string[]> {
  const res = await rest(savedAccessToken("staff"), `proposals?select=id&lead_id=eq.${theLead().id}`);
  expect(res.status, "proposals answers 200 to the staff token").toBe(200);
  return (res.body as { id: string }[]).map((r) => r.id);
}

test.describe("landlord", () => {
  test.use({ storageState: authFile("landlord") });

  const routes: [string, () => string][] = [
    ["/proposals/{id}", () => `/proposals/${theProposal()}`],
    ["/proposals/{id}/versions/1", () => `/proposals/${theProposal()}/versions/1`],
    ["/leads/{id}/proposals/new", () => `/leads/${theLead().id}/proposals/new`],
  ];
  for (const [name, path] of routes) {
    test(`on ${name}: "Proposal", "${T.refused}", "${T.goHome}"; no spinner and no request to any proposal relation`, async ({ page }) => {
      const reads = watchProposalReads(page);
      await page.goto(path());
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1, name: T.title, exact: true })).toBeVisible();
      await expect(main.getByText(T.refused, { exact: true })).toBeVisible();
      await expect(main.getByRole("link", { name: T.goHome, exact: true })).toHaveAttribute("href", "/");
      await expect(main.locator(".animate-spin")).toHaveCount(0);
      expect(reads, "the refusal is decided from the role, before any proposal read").toEqual([]);
    });
  }

  test("REST with the landlord token returns 0 rows from the five proposal relations, while the staff token reads the proposal", async () => {
    expect(await staffProposalIds(), "the staff token reads the proposal (non-vacuity)").toEqual([theProposal()]);
    const landlord = savedAccessToken("landlord");
    for (const rel of RELATIONS) await expectZeroRows(landlord, rel);
  });

  test("rpc/create_proposal with the landlord token is refused, and nothing is added", async () => {
    const before = await staffProposalIds();
    const res = await rest(savedAccessToken("landlord"), "rpc/create_proposal", {
      method: "POST",
      body: { p_lead: theLead().id, p: { lines: [], deposit_paise: null, notice_months: null, term_months: null, availability_note: "" } },
    });
    expect(res.status, "the database refuses with 42501 (HTTP 403)").toBe(403);
    expect((res.body as { message?: string }).message).toBe(T.createRefused);
    expect(await staffProposalIds(), "the staff token reads the same proposals as before").toEqual(before);
  });

  test("a landlord on the lead's URL still sees Lead not found", async ({ page }) => {
    await page.goto(`/leads/${theLead().id}`);
    await expect(page.getByText(T.notFound, { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: theLead().contact, exact: true })).toHaveCount(0);
  });
});

/** Records every request from the page to a proposal* relation (REST, not rpc) */
function watchProposalReads(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (req) => {
    let pathname = "";
    try { pathname = new URL(req.url()).pathname; } catch { return; }
    if (/^\/rest\/v1\/proposal/.test(pathname)) seen.push(`${req.method()} ${pathname}`);
  });
  return seen;
}
