// Hosted speed rows: spec 00b FR-6 "Measurement", FR-8 (the two "Speed: …" row names), NFR-02,
// Test strategy "AC-6 in detail". Project `hosted` (E2E_TARGET=dev only; depends on `auth` and
// `speed-data`, so the 2,000 speed leads exist and a failed set-up skips both rows, which FR-8
// counts as failed). Staff fixture's saved sign-in; Chromium. Tester-owned.
//
// Each test does 3 loads of its page, each in a new page, with no clock install. Per load:
//   1. Completeness first. Listeners record every GET rest/v1/lead_overview list request when
//      it is sent (its `offset`, missing = 0) and its response, keyed by that offset (FR-10
//      paging in parallel batches; FR-6 as amended for AC-10). The load waits until
//      helpers/speed.ts listVerdict says the list is settled in OFFSET order (the first short
//      or non-200 page in offset order, with every page sent below it answered), so a short
//      page that arrives before a full one can't end it early; or, as a fallback, until the app
//      has finished loading the list (so a list that ends on a full page, such as an un-paged
//      list capped at 1,000 rows, fails as "list truncated", never as a timeout). listVerdict
//      then judges the counted pages against the service count of all leads; a failure ends
//      the test at once with its message (`list truncated: <n> of <m> rows`).
//   2. Then the timer. An init script, added before navigation, checks the ready condition on
//      every animation frame and stores performance.now() (milliseconds from navigation
//      start) at the first frame where it holds; the test waits for that value. Because the
//      reading is taken in the page from the start, waiting on the responses first does not
//      change it.
//      Ready for /leads: the "All open (<N>)" control shows N = the service count of open
//      leads. Ready for Home: the overdue, today and flagged tiles show digits (not "–").
// helpers/speed.ts speedResult judges the 3 readings (median strictly under 3,000 ms). Each
// test pushes one `detail` annotation with the helper's whole message, on pass and on fail,
// then throws on fail (as hosted.spec.ts and parity.spec.ts).
//
// Counts are read with the service key in Node (`leads`, granted to service_role by
// migration 20261208000007); the key never reaches the browser or a trace.
import { expect, test, type BrowserContext, type Page, type Request } from "@playwright/test";
import { authFile } from "../helpers/auth-files";
import { service } from "../helpers/service";
import { listVerdict, SPEED_ROW_TITLES, speedResult, type ListVerdict, type OffsetPage } from "../helpers/speed";

const [LEADS_LIST, HOME] = SPEED_ROW_TITLES;

const LOADS = 3;
/** Per-load cap on each wait; a load that takes this long is far over the 3 s limit anyway. */
const WAIT_MS = 30_000;
/** Open stages, as public.is_open_stage(). */
const OPEN_STAGES = ["new", "requirement_understood", "proposal_sent", "in_discussion"];

test.use({ storageState: authFile("staff") });

async function countLeads(openOnly: boolean): Promise<number> {
  let q = service().from("leads").select("id", { count: "exact", head: true });
  if (openOnly) q = q.in("stage", OPEN_STAGES);
  const { count, error } = await q;
  if (error) throw new Error(`Speed: counting ${openOnly ? "open " : ""}leads failed: ${error.message}`);
  if (count === null) throw new Error(`Speed: counting ${openOnly ? "open " : ""}leads returned no count`);
  return count;
}

type Ready = { kind: "leads"; open: number } | { kind: "home" };

/**
 * Runs in the page before any of its scripts (addInitScript). Checks the ready condition on
 * every animation frame and stores performance.now() at the first frame where it holds.
 * Also stores whether the app has finished loading the list (the completeness fallback).
 */
function watchReady(ready: Ready): void {
  const w = window as unknown as { __speedReadyAt?: number; __speedSettled?: boolean };
  const text = (el: Element | null | undefined) => (el?.textContent ?? "").trim();
  const isReady = (): boolean => {
    if (ready.kind === "leads") {
      return [...document.querySelectorAll("button")].some((b) => text(b) === `All open (${ready.open})`);
    }
    const labels = ["Overdue follow-ups", "Due today", "Close or extend"];
    const tiles = [...document.querySelectorAll("p")].filter((p) => labels.includes(text(p)));
    return tiles.length === labels.length && tiles.every((p) => /^\d+$/.test(text(p.previousElementSibling)));
  };
  const isSettled = (): boolean => {
    if (ready.kind === "home") {
      const labels = ["Overdue follow-ups", "Due today", "Close or extend"];
      const tiles = [...document.querySelectorAll("p")].filter((p) => labels.includes(text(p)));
      return tiles.length === labels.length && tiles.every((p) => text(p.previousElementSibling) !== "–");
    }
    const pills = [...document.querySelectorAll("button")].some((b) => /^All open \(\d+\)$/.test(text(b)));
    return pills && document.querySelector(".animate-spin") === null;
  };
  const frame = () => {
    if (w.__speedReadyAt === undefined && isReady()) w.__speedReadyAt = performance.now();
    if (!w.__speedSettled && isSettled()) w.__speedSettled = true;
    if (w.__speedReadyAt === undefined || !w.__speedSettled) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** A GET of the lead_overview list (not a single lead by id). */
function isListRequest(req: Request): boolean {
  if (req.method() !== "GET") return false;
  const url = new URL(req.url());
  return url.pathname.endsWith("/rest/v1/lead_overview") && !url.searchParams.has("id");
}

/** The list page's offset parameter; a missing offset counts as 0 (FR-6). */
function listOffset(req: Request): number {
  return Number(new URL(req.url()).searchParams.get("offset") ?? 0);
}

/**
 * Records the load's lead_overview list requests as they are sent and their responses by
 * offset, from navigation on. `settled` resolves once listVerdict says the list is settled in
 * offset order; `verdict(appSettled)` waits for every response body being read, then judges.
 */
function collectList(page: Page, expected: number): { settled: Promise<void>; verdict: (appSettled: boolean) => Promise<ListVerdict> } {
  const sent: number[] = [];
  const answered: OffsetPage[] = [];
  const reading: Promise<void>[] = [];
  let resolveSettled: () => void = () => {};
  const settled = new Promise<void>((r) => (resolveSettled = r));
  page.on("request", (req) => {
    if (isListRequest(req)) sent.push(listOffset(req));
  });
  page.on("response", (res) => {
    if (!isListRequest(res.request())) return;
    reading.push((async () => {
      const status = res.status();
      let rows = 0;
      if (status === 200) {
        const body: unknown = await res.json().catch(() => null);
        rows = Array.isArray(body) ? body.length : 0;
      }
      answered.push({ offset: listOffset(res.request()), status, rows });
      if (listVerdict({ sent, answered, expected }).settled) resolveSettled();
    })());
  });
  return {
    settled,
    verdict: async (appSettled) => {
      await Promise.all(reading);
      return listVerdict({ sent, answered, expected, appSettled });
    },
  };
}

/** One load: completeness first (throws its message on failure), then the in-page reading. */
async function oneLoad(context: BrowserContext, path: string, ready: Ready, expected: number): Promise<number> {
  const page = await context.newPage();
  try {
    const list = collectList(page, expected);
    await page.addInitScript(watchReady, ready);
    await page.goto(path);

    // 1. Completeness: settled in offset order (the first short or refused page in offset order,
    //    every lower page answered), or the app done loading the list.
    const appSettled = await Promise.race([
      list.settled.then(() => false),
      page.waitForFunction(() => (window as unknown as { __speedSettled?: boolean }).__speedSettled === true, undefined, { polling: "raf", timeout: WAIT_MS }).then(() => true),
    ]);
    const complete = await list.verdict(appSettled);
    if (!complete.settled) throw new SpeedFailure("lead_overview list did not settle");
    if (!complete.pass) throw new SpeedFailure(complete.message);

    // 2. The timer, read in the page.
    const handle = await page.waitForFunction(() => (window as unknown as { __speedReadyAt?: number }).__speedReadyAt, undefined, {
      polling: "raf",
      timeout: WAIT_MS,
    });
    const ms = (await handle.jsonValue()) as number;
    expect(typeof ms, "performance.now() reading").toBe("number");
    return ms;
  } finally {
    await page.close();
  }
}

/** A row failure whose message is the FR-8 detail. */
class SpeedFailure extends Error {}

async function speedRow(context: BrowserContext, path: string, ready: (open: number) => Ready): Promise<void> {
  const testInfo = test.info();
  testInfo.setTimeout(LOADS * 2 * WAIT_MS + 30_000);
  const expected = await countLeads(false);
  const open = await countLeads(true);
  const timesMs: number[] = [];
  for (let i = 0; i < LOADS; i++) {
    try {
      timesMs.push(await oneLoad(context, path, ready(open), expected));
    } catch (e) {
      if (e instanceof SpeedFailure) testInfo.annotations.push({ type: "detail", description: e.message });
      throw e instanceof SpeedFailure ? new Error(e.message) : e;
    }
  }
  const result = speedResult({ timesMs, rows: expected });
  testInfo.annotations.push({ type: "detail", description: result.message });
  if (!result.pass) throw new Error(result.message);
}

test(LEADS_LIST, async ({ context }) => {
  await speedRow(context, "/leads", (open) => ({ kind: "leads", open }));
});

test(HOME, async ({ context }) => {
  await speedRow(context, "/", () => ({ kind: "home" }));
});
