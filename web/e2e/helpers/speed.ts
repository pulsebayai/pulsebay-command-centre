// Speed helpers: spec 00b FR-6 ("Data, created once", "Run scope", "Measurement"), FR-8 (the two
// "Speed: …" row names). Tester-owned. The interface is fixed in guards/speed.spec.ts's header;
// that file is the test for this one.
//
// Every export is pure: no network, no clock, no fs. Callers: speed/speed-data.setup.ts
// (speedCompany, speedNumber, missingNumbers, speedFollowup), hosted/speed.spec.ts (SPEED_ROW_TITLES,
// listVerdict, which uses checkComplete, and speedResult) and fixtures/run-scope.teardown.ts (isSpeedLead,
// speedActivityInScope).

/** FR-8: the two speed row names, in FR-8 order (leads list, then Home). */
export const SPEED_ROW_TITLES = ["Speed: leads list under 3 s", "Speed: Home under 3 s"] as const;

/** A row passes when its median is strictly below this. */
export const SPEED_LIMIT_MS = 3000;

/** Speed leads 0001…2000. */
export const SPEED_LEAD_COUNT = 2000;

/** FR-6 run scope: the exact company of a speed lead (case and spacing as written). */
const SPEED_COMPANY = /^E2E Speed Co (\d{4})$/;

/** 1840 → "1,840"; 123456 → "123,456" (groups of three, whatever the locale). */
function grouped(n: number): string {
  const sign = n < 0 ? "-" : "";
  return sign + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** The middle value of a sorted copy; the input is not reordered. */
export function median(values: readonly number[]): number {
  if (values.length === 0) throw new Error("median of no values");
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export type SpeedResult = { pass: boolean; medianMs: number; detail: string; message: string };

/**
 * One speed row from its loads' in-page readings (load order). Each reading is rounded to a
 * whole millisecond first; the median, the detail and the decision all use the rounded values.
 */
export function speedResult({ timesMs, rows, limitMs = SPEED_LIMIT_MS }: { timesMs: readonly number[]; rows: number; limitMs?: number }): SpeedResult {
  const rounded = timesMs.map((t) => Math.round(t));
  const medianMs = median(rounded);
  const detail = `median ${grouped(medianMs)} ms (${rounded.map(grouped).join(" / ")}); ${grouped(rows)} ${rows === 1 ? "row" : "rows"}`;
  const pass = medianMs < limitMs;
  return { pass, medianMs, detail, message: pass ? detail : `${detail}; not under ${grouped(limitMs)} ms` };
}

export type ListPage = { status: number; rows: number };
export type Completeness = { pass: boolean; rows: number; message: string };

/**
 * Completeness of one load's lead_overview responses (FR-10 paging), judged before the ready
 * wait: every page HTTP 200 (checked first), and the summed rows equal `expected`.
 */
export function checkComplete(pages: readonly ListPage[], expected: number): Completeness {
  if (pages.length === 0) return { pass: false, rows: 0, message: "no lead_overview response" };
  const bad = pages.findIndex((p) => p.status !== 200);
  if (bad >= 0) return { pass: false, rows: 0, message: `lead_overview page ${bad + 1} answered HTTP ${pages[bad].status}` };
  const rows = pages.reduce((sum, p) => sum + p.rows, 0);
  if (rows < expected) return { pass: false, rows, message: `list truncated: ${rows} of ${expected} rows` };
  if (rows > expected) return { pass: false, rows, message: `list has ${rows} rows, more than the ${expected} counted` };
  return { pass: true, rows, message: `${rows} of ${expected} rows` };
}

/** PostgREST's max rows and the app's list page size (FR-10). */
const LIST_PAGE = 1000;

export type OffsetPage = { offset: number; status: number; rows: number };
export type ListVerdict = { settled: false } | { settled: true; pass: boolean; rows: number; message: string };

/**
 * FR-6 completeness in offset order, not arrival order (AC-10). `sent`: offsets of the load's list
 * requests so far; `answered`: one { offset, status, rows } per response, in arrival order;
 * `appSettled`: the in-page __speedSettled fallback fired. Contract: guards/speed.spec.ts header.
 * Neither input array is reordered.
 */
export function listVerdict({ sent, answered, expected, appSettled = false }: { sent: readonly number[]; answered: readonly OffsetPage[]; expected: number; appSettled?: boolean }): ListVerdict {
  const byOffset = [...answered].sort((a, b) => a.offset - b.offset);
  const ends = (p: OffsetPage) => p.status !== 200 || p.rows < LIST_PAGE;
  const k = byOffset.find(ends)?.offset;
  let counted: OffsetPage[] | null = null;
  if (k !== undefined && sent.filter((o) => o < k).every((o) => answered.some((a) => a.offset === o))) {
    // (a) the first ending page in offset order, with every page sent below it answered
    counted = byOffset.filter((p) => p.offset <= k);
  } else if (appSettled) {
    // (b) the app finished: the answered pages consecutive from 0, up to the first ending page
    counted = [];
    for (let o = 0; ; o += LIST_PAGE) {
      const p = byOffset.find((a) => a.offset === o);
      if (!p) break;
      counted.push(p);
      if (ends(p)) break;
    }
  }
  if (counted === null) return { settled: false };
  if (counted.some((p, i) => p.offset !== i * LIST_PAGE)) {
    const rows = counted.filter((p) => p.status === 200).reduce((sum, p) => sum + p.rows, 0);
    return { settled: true, pass: false, rows, message: `list truncated: ${rows} of ${expected} rows` };
  }
  return { settled: true, ...checkComplete(counted, expected) };
}

/** `E2E Speed Co <n, 4 digits>`. */
export function speedCompany(n: number): string {
  return `E2E Speed Co ${String(n).padStart(4, "0")}`;
}

/** n when company is exactly speedCompany(n) with 1 ≤ n ≤ total; otherwise null. */
export function speedNumber(company: unknown, total: number = SPEED_LEAD_COUNT): number | null {
  const m = typeof company === "string" ? SPEED_COMPANY.exec(company) : null;
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= total ? n : null;
}

/** The numbers 1…total, ascending, that have no lead whose company is exactly speedCompany(n). */
export function missingNumbers(companies: readonly string[], total: number = SPEED_LEAD_COUNT): number[] {
  const present = new Set<number>();
  for (const c of companies) {
    const n = speedNumber(c, total);
    if (n !== null) present.add(n);
  }
  const out: number[] = [];
  for (let n = 1; n <= total; n++) if (!present.has(n)) out.push(n);
  return out;
}

/** FR-6 step 2: a speed lead's first follow-up is today (India) + (n mod 60) days. */
export function speedFollowup(todayIso: string, n: number): string {
  const d = new Date(`${todayIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (n % 60));
  return d.toISOString().slice(0, 10);
}

export type SpeedLeadRow = { company: unknown; owner_id: unknown; created_by: unknown };
export type SpeedScope = { speedOwnerId: string | null; fixtureUserIds: ReadonlySet<string> };

/**
 * FR-6 "Run scope": company exactly ^E2E Speed Co \d{4}$, owned by the speed fixture, created by
 * a fixture user. Nothing passes when the speed fixture has no row (speedOwnerId null).
 */
export function isSpeedLead(lead: SpeedLeadRow, ctx: SpeedScope): boolean {
  if (ctx.speedOwnerId === null) return false;
  if (typeof lead.company !== "string" || !SPEED_COMPANY.test(lead.company)) return false;
  if (lead.owner_id !== ctx.speedOwnerId) return false;
  return typeof lead.created_by === "string" && ctx.fixtureUserIds.has(lead.created_by);
}

/** A lead_activities row passes when its lead was found and is a speed lead. */
export function speedActivityInScope(lead: SpeedLeadRow | undefined, ctx: SpeedScope): boolean {
  return lead !== undefined && isSpeedLead(lead, ctx);
}
