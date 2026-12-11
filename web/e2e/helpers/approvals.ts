// Helpers for the approvals journeys: spec 04 Test strategy, "Detail: e2e journeys", and plan
// step 6a (D10, D11, F1). Tester-owned.
//
// - Leads: run-tagged ("E2E Test Co <run id> <suffix>"), made with the staff token and flagged
//   "Close or extend" by four "no answer" calls (rpcAs, never the service key). The owner is the
//   staff fixture unless another fixture user is named.
// - Reads of the approval objects use the staff token (HTTP 200 first). The service client has no
//   access to them (spec T6), so it is used only for staff_users ({deciders}) and lead stages.
// - Dates: database-built text (lead-history notes, refusal messages) uses Postgres' month
//   abbreviations ("Sep"), so it is built here with pgDateText / pgTimeText. Screen-built text uses
//   the app's own format, worked out in the page's browser (pageFmtDate in page-format.ts and
//   pageFmtDateTime below), never the page clock.
// - {deciders} is screen copy only: the active super admins, full name else email, sorted with
//   localeCompare(…, "en") as web/src/staff/approvals/data.ts deciders() does, joined with " or ".
// - superTotp() wraps roleTotp("super") and records how long the TOTP window rule waited, as a
//   "totp" annotation in seconds, so step 6c can count the waits against the F1 budget.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fixtureUsers } from "../fixtures/users";
import { roleTotp } from "./auth-files";
import { rest, rpcAs, savedAccessToken } from "./rest";
import { addDays, runCompany, runId, todayIST } from "./run-tag";
import { fixtureState, service } from "./service";

export const NO_ANSWER_CALLS = 4;
export const LOST_REASON = "plans_changed";

export type RunLead = { id: string; ref: string; contact: string; company: string };

export type ApprovalView = {
  id: string; status: string; requested_by: string; requested_at: string; extend_until: string | null;
  decision_reason: string | null; decider_name: string | null; decided_at: string | null; requester_name: string;
};

export const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
export const toast = (page: Page, text: string) => page.getByText(text, { exact: true });

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A fixture user's id (service read of auth users). */
export async function userId(role: "super" | "staff" | "landlord"): Promise<string> {
  const id = (await fixtureState(fixtureUsers[role].email)).userId;
  if (!id) throw new Error(`The ${role} fixture has no account: the fixtures project must pass first`);
  return id;
}

/** {deciders}: active super admins other than `excludeId`, full name else email, sorted, joined with " or ". */
export async function decidersText(excludeId: string | null): Promise<string> {
  const res = await service().from("staff_users").select("user_id, full_name, email, role, status")
    .eq("role", "super_admin").eq("status", "active");
  expect(res.status, "the service read of staff_users answers 200").toBe(200);
  const names = (res.data ?? [])
    .filter((p) => p.user_id !== excludeId)
    .map((p) => (p.full_name as string) || (p.email as string))
    .sort((a, b) => a.localeCompare(b, "en"));
  return names.length ? names.join(" or ") : "the other super admin";
}

/** A run-tagged lead flagged "Close or extend" by four unanswered calls, made with the staff token. */
export async function makeFlaggedLead(suffix: string, contact: string, ownerId?: string): Promise<RunLead> {
  const token = savedAccessToken("staff");
  const company = runCompany(suffix);
  const id = await rpcAs<string>(token, "create_lead", {
    p: { kind: "new", contact_name: contact, company, source: "website", next_followup: addDays(todayIST(), 1),
      ...(ownerId ? { owner_id: ownerId } : {}) },
    p_duplicates_checked: false,
  });
  for (let n = 1; n <= NO_ANSWER_CALLS; n++) {
    await rpcAs(token, "log_lead_activity", {
      p_lead: id, p_kind: "call", p_outcome: "no_answer", p_note: `E2E no answer ${n} ${runId()}`, p_next_followup: null,
    });
  }
  const res = await rest(token, `lead_overview?select=ref,close_or_extend,unanswered_attempts&id=eq.${id}`);
  expect(res.status, "lead_overview answers 200").toBe(200);
  const rows = res.body as { ref: string; close_or_extend: boolean; unanswered_attempts: number }[];
  expect(rows, "the new lead is flagged Close or extend by four unanswered calls").toEqual([
    { ref: expect.stringMatching(/^LD-\d+$/), close_or_extend: true, unanswered_attempts: NO_ANSWER_CALLS },
  ]);
  return { id, ref: rows[0].ref, contact, company };
}

/** close_or_extend_silent_days (the Ask window), read with the staff token; 30 when unset. */
export async function silentDays(): Promise<number> {
  const res = await rest(savedAccessToken("staff"), "settings?select=value&key=eq.close_or_extend_silent_days");
  expect(res.status, "settings answers 200 to the staff token").toBe(200);
  const rows = res.body as { value: unknown }[];
  return rows.length ? Number(rows[0].value) : 30;
}

/** Closes the lead as lost with the staff token if it is still open (afterAll clean-up). */
export async function closeIfOpen(lead: RunLead | null): Promise<void> {
  if (!lead) return;
  const res = await service().from("leads").select("stage").eq("id", lead.id);
  expect(res.status, "the service read of leads answers 200").toBe(200);
  const stage = (res.data ?? [])[0]?.stage as string | undefined;
  if (stage && stage !== "lost" && stage !== "won") {
    await rpcAs(savedAccessToken("staff"), "close_lead_lost", { p_lead: lead.id, p_reason: LOST_REASON, p_detail: "", p_check_back: null });
  }
}

/** Asks for more time through the API as `role` (set-up only; the journeys ask in the UI). */
export async function askAs(role: "super" | "staff", lead: RunLead, until: string, reason: string): Promise<string> {
  return rpcAs<string>(savedAccessToken(role), "request_lead_extension", { p_lead: lead.id, p_until: until, p_reason: reason });
}

/** The lead's requests from approval_overview, newest first, read with the staff token. */
export async function leadRequests(lead: RunLead): Promise<ApprovalView[]> {
  const res = await rest(savedAccessToken("staff"),
    `approval_overview?select=id,status,requested_by,requested_at,extend_until,decision_reason,decider_name,decided_at,requester_name&lead_id=eq.${lead.id}&order=requested_at.desc`);
  expect(res.status, "approval_overview answers 200 to the staff token").toBe(200);
  return res.body as ApprovalView[];
}

/** AC-18: waiting requests not raised by E2E Super, counted with the staff token (HTTP 200 first). */
export async function waitingNotBy(superId: string): Promise<number> {
  const res = await rest(savedAccessToken("staff"), `approval_overview?select=id&status=eq.waiting&requested_by=neq.${superId}`);
  expect(res.status, "approval_overview answers 200 to the staff token").toBe(200);
  return (res.body as unknown[]).length;
}

/** The nav item's accessible name for n requests waiting (spec §6). */
export const approvalsNavName = (n: number) => (n > 0 ? `Approvals, ${n} waiting` : "Approvals");

export const navApprovals = (page: Page) =>
  page.getByRole("navigation").getByRole("link", { name: /^Approvals(, \d+ waiting)?$/ });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Postgres ist_date_text: "5 Sep 2026" for 2026-09-05. */
export function pgDateText(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Postgres ist_time_text: "5 Sep 2026, 4:10 pm" for a timestamp, in India time. */
export function pgTimeText(ts: string): string {
  const t = new Date(Date.parse(ts) + 330 * 60_000);
  const h = t.getUTCHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const mm = String(t.getUTCMinutes()).padStart(2, "0");
  return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}, ${h12}:${mm} ${h < 12 ? "am" : "pm"}`;
}

/** "28 Nov 2026, 2:30 pm" as the app's fmtDateTime prints it, in the page's browser. */
export function pageFmtDateTime(page: Page, iso: string): Promise<string> {
  return page.evaluate((v) => new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
  }).format(new Date(v)), iso);
}

/** The super admin's next authenticator code; records the window-rule wait in seconds (F1 budget). */
export async function superTotp(): Promise<string> {
  const started = Date.now();
  const code = await roleTotp("super");
  const waited = (Date.now() - started) / 1000;
  test.info().annotations.push({ type: "totp", description: waited.toFixed(1) });
  return code;
}

/** The waiting card on /approvals whose heading ends with this lead's ref. */
export function waitingCard(page: Page, lead: RunLead): Locator {
  return page.getByRole("main").locator("section")
    .filter({ has: page.getByRole("heading", { level: 2, name: new RegExp(` ${escapeRe(lead.ref)}$`) }) });
}

export function cardHeading(page: Page, lead: RunLead): Locator {
  return headingByRef(page, lead.ref);
}

function headingByRef(page: Page, ref: string): Locator {
  return page.getByRole("main").getByRole("heading", { level: 2, name: new RegExp(` ${escapeRe(ref)}$`) });
}

/** The card's actions: the group labelled by the card's heading (AC-U1). */
export function cardActions(page: Page, lead: RunLead): Locator {
  return waitingCard(page, lead).getByRole("group", { name: new RegExp(` ${escapeRe(lead.ref)}$`) });
}

/**
 * D8 / AC-U3, read before a card leaves Waiting: the heading that should get focus afterwards. The
 * card now at the leaving card's index, else the last card, else the page's h1 "Approvals".
 */
export async function focusAfterLeaving(page: Page, lead: RunLead): Promise<Locator> {
  const names = await page.getByRole("main").getByRole("heading", { level: 2 }).allInnerTexts();
  const refs = names.map((n) => /(LD-\d+)\s*$/.exec(n)?.[1] ?? "");
  const mine = refs.indexOf(lead.ref);
  expect(mine, `the card for ${lead.ref} is in the Waiting list`).toBeGreaterThanOrEqual(0);
  const rest = refs.filter((_, i) => i !== mine);
  const next = rest[mine] ?? rest[rest.length - 1];
  return next ? headingByRef(page, next) : page.getByRole("main").getByRole("heading", { level: 1, name: "Approvals", exact: true });
}

/** The Decided list's row for this lead's ref. */
export function decidedRow(page: Page, lead: RunLead): Locator {
  return page.getByRole("main").getByRole("listitem").filter({ hasText: lead.ref });
}

/** The number shown above a tile label inside the Home card headed `card`. */
export function homeTile(page: Page, card: string, label: string): Locator {
  return page.getByRole("main").locator("section")
    .filter({ has: page.getByRole("heading", { level: 2, name: card, exact: true }) })
    .getByText(label, { exact: true }).locator("xpath=preceding-sibling::p[1]");
}

/** Home's "Close or extend" tile as a number, once it has loaded. */
export async function closeOrExtendCount(page: Page): Promise<number> {
  const tile = homeTile(page, "Your leads", "Close or extend");
  await expect(tile).toHaveText(/^\d+$/);
  return Number(await tile.innerText());
}

/** AC-U9: the page has no horizontal scroll. */
export async function expectNoSideScroll(page: Page, what: string): Promise<void> {
  // scrollWidth − innerWidth: 0 or less means nothing sticks out sideways.
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    { message: `${what}: document scrollWidth is within the viewport width (no horizontal scroll)` })
    .toBeLessThanOrEqual(0);
}

/** AC-U9: a button is at least 44 px tall and inside the viewport's width (no zoom needed). */
export async function expectTouchTarget(page: Page, button: Locator, what: string): Promise<void> {
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  expect(box, `${what} has a box`).not.toBeNull();
  const width = page.viewportSize()?.width ?? 0;
  expect(box!.height, `${what} is at least 44 px tall`).toBeGreaterThanOrEqual(44);
  expect(box!.x, `${what} starts inside the viewport`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${what} ends inside the ${width} px viewport`).toBeLessThanOrEqual(width);
}

/**
 * AC-U9 (Stage 5, finding I1): every visible button-like control inside `scope` (buttons, including
 * aria-pressed pills, and radios, tabs and switches, whatever role a control is given) is at least 44 px
 * tall and inside the viewport. `expected` names must be visible among them first, so the check can't
 * pass on an empty or wrong scope. Returns the labels checked, for the failure messages.
 */
export async function expectAllTouchTargets(page: Page, scope: Locator, what: string, expected: (string | RegExp)[]): Promise<string[]> {
  const controls = scope.getByRole("button").or(scope.getByRole("radio")).or(scope.getByRole("tab")).or(scope.getByRole("switch"));
  for (const name of expected) {
    const named = scope.getByRole("button", { name, exact: true }).or(scope.getByRole("radio", { name, exact: true }))
      .or(scope.getByRole("tab", { name, exact: true }));
    await expect(named.first(), `${what}: "${String(name)}" is shown`).toBeVisible();
  }
  const labels: string[] = [];
  const n = await controls.count();
  for (let i = 0; i < n; i++) {
    const c = controls.nth(i);
    if (!(await c.isVisible())) continue;
    const label = (await c.getAttribute("aria-label")) ?? (await c.innerText()).trim();
    labels.push(label);
    await expectTouchTarget(page, c, `${what}: "${label}"`);
  }
  expect(labels.length, `${what}: at least the ${expected.length} expected control(s) were checked`).toBeGreaterThanOrEqual(expected.length);
  return labels;
}

/** Presses Tab until `target` has focus (keyboard only), failing after `max` presses. */
export async function tabTo(page: Page, target: Locator, max = 200): Promise<void> {
  await expect(target).toBeVisible();
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target, `reached with Tab within ${max} presses`).toBeFocused();
}
