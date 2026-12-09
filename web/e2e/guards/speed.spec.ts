// Speed helpers: spec 00b FR-6 ("Data, created once", "Run scope", "Measurement"), Test
// strategy "AC-6 in detail" (guards/speed.spec.ts). Project `guards`: Node only, no browser,
// no network. Tester-owned.
//
// Interface fixed here for helpers/speed.ts (written in S9c; speed/speed-data.setup.ts,
// hosted/speed.spec.ts and fixtures/run-scope.teardown.ts call it). Every export is pure:
// no network, no clock, no fs.
//   SPEED_ROW_TITLES   the two FR-8 "Speed: …" row names, in FR-8 order.
//   SPEED_LIMIT_MS     3000. A row passes when its median is strictly below the limit.
//   SPEED_LEAD_COUNT   2000 (speed leads 0001…2000).
//   median(values)     the middle value of a sorted copy (odd counts; 3 loads in practice);
//                      the input is not reordered. No values throws "median of no values".
//   speedResult({ timesMs, rows, limitMs? }) → { pass, medianMs, detail, message }
//     timesMs are the loads' in-page performance.now() readings, in load order. Each is
//     rounded to a whole millisecond (Math.round) first; the median, the detail and the pass
//     decision all use the rounded values, so what the detail shows is what was judged.
//     limitMs defaults to SPEED_LIMIT_MS (the P1 proof branch passes 1).
//     detail: `median <m> ms (<t1> / <t2> / <t3>); <rows> rows`, times in load order (not
//       sorted), every number grouped with "," every three digits (1,840; 123,456), and
//       "row" singular at exactly 1.
//     pass: medianMs < limitMs.
//     message: the detail on pass; on failure `<detail>; not under <limit> ms` (limit grouped
//       the same way), so a failing row names its median.
//   checkComplete(pages, expected) → { pass, rows, message }
//     pages: one { status, rows } per rest/v1/lead_overview response of one load, in order
//     (FR-10 paging: every page up to and including the short or empty page). expected: the
//     service count of all leads. Statuses are checked before any row is counted. Messages
//     use plain integers (no grouping):
//       no pages            fail `no lead_overview response`
//       a page not 200      fail `lead_overview page <i> answered HTTP <status>` (first such
//                           page, 1-based)
//       sum < expected      fail `list truncated: <sum> of <expected> rows`
//       sum > expected      fail `list has <sum> rows, more than the <expected> counted`
//       sum === expected    pass `<sum> of <expected> rows`
//     rows: the summed rows of the 200 pages.
//   speedCompany(n)    `E2E Speed Co <n, 4 digits, zero-padded>`.
//   missingNumbers(companies, total = SPEED_LEAD_COUNT) → number[]
//     The numbers 1…total, ascending, with no lead whose company is exactly speedCompany(n).
//     Any other company is ignored (not ^E2E Speed Co \d{4}$, 0000, or above total);
//     duplicates count once. The speed-data step creates exactly these.
//   isSpeedLead(lead, ctx) → boolean (the run-scope speed-lead rule, FR-6 "Run scope")
//     lead: { company, owner_id, created_by } as read from `leads`.
//     ctx: { speedOwnerId: string | null; fixtureUserIds: ReadonlySet<string> }.
//     True only when company matches ^E2E Speed Co \d{4}$ exactly (case and spacing as
//     written), owner_id is speedOwnerId (never when speedOwnerId is null), and created_by
//     is one of fixtureUserIds.
//   speedActivityInScope(lead | undefined, ctx) → boolean
//     A lead_activities row passes when its lead was found and isSpeedLead(lead, ctx).
//
// The module is loaded with a dynamic import so that, before S9c, this file still
// typechecks and each case fails on the missing module rather than the whole file.
import { expect, test } from "@playwright/test";

type SpeedResult = { pass: boolean; medianMs: number; detail: string; message: string };
type Page = { status: number; rows: number };
type Completeness = { pass: boolean; rows: number; message: string };
type LeadRow = { company: unknown; owner_id: unknown; created_by: unknown };
type ScopeCtx = { speedOwnerId: string | null; fixtureUserIds: ReadonlySet<string> };
type SpeedModule = {
  SPEED_ROW_TITLES: readonly string[];
  SPEED_LIMIT_MS: number;
  SPEED_LEAD_COUNT: number;
  median: (values: readonly number[]) => number;
  speedResult: (input: { timesMs: readonly number[]; rows: number; limitMs?: number }) => SpeedResult;
  checkComplete: (pages: readonly Page[], expected: number) => Completeness;
  speedCompany: (n: number) => string;
  missingNumbers: (companies: readonly string[], total?: number) => number[];
  isSpeedLead: (lead: LeadRow, ctx: ScopeCtx) => boolean;
  speedActivityInScope: (lead: LeadRow | undefined, ctx: ScopeCtx) => boolean;
};

const MODULE = "../helpers/speed.ts";

async function speed(): Promise<SpeedModule> {
  return (await import(MODULE)) as SpeedModule;
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const co = (n: string) => `E2E Speed Co ${n}`;

test.describe("speed interface", () => {
  test("SPEED_ROW_TITLES are the two FR-8 speed rows, in FR-8 order", async () => {
    expect([...(await speed()).SPEED_ROW_TITLES]).toEqual(["Speed: leads list under 3 s", "Speed: Home under 3 s"]);
  });

  test("SPEED_LIMIT_MS is 3000 and SPEED_LEAD_COUNT is 2000", async () => {
    const m = await speed();
    expect(m.SPEED_LIMIT_MS).toBe(3000);
    expect(m.SPEED_LEAD_COUNT).toBe(2000);
  });
});

test.describe("median", () => {
  test("median([1790, 2100, 1840]) is 1840", async () => {
    expect((await speed()).median([1790, 2100, 1840])).toBe(1840);
  });

  test("takes the middle value, not the mean", async () => {
    const { median } = await speed();
    expect(median([100, 2999, 9000])).toBe(2999);
    expect(median([2999, 3000, 5000])).toBe(3000);
    expect(median([5])).toBe(5);
  });

  test("does not reorder its input", async () => {
    const times = [1790, 2100, 1840];
    (await speed()).median(times);
    expect(times).toEqual([1790, 2100, 1840]);
  });

  test("no values throws", async () => {
    const { median } = await speed();
    expect(() => median([])).toThrow("median of no values");
  });
});

test.describe("speedResult (Speed rows: median strictly under 3,000 ms)", () => {
  test("the FR-6 example: exact detail, times in load order, passes", async () => {
    expect((await speed()).speedResult({ timesMs: [1790, 2100, 1840], rows: 2014 })).toEqual({
      pass: true,
      medianMs: 1840,
      detail: "median 1,840 ms (1,790 / 2,100 / 1,840); 2,014 rows",
      message: "median 1,840 ms (1,790 / 2,100 / 1,840); 2,014 rows",
    });
  });

  test("in-page readings are rounded to whole milliseconds before the median and the detail", async () => {
    const r = (await speed()).speedResult({ timesMs: [1790.4, 2100.2, 1839.6], rows: 2014 });
    expect(r.medianMs).toBe(1840);
    expect(r.detail).toBe("median 1,840 ms (1,790 / 2,100 / 1,840); 2,014 rows");
    expect(r.pass).toBe(true);
  });

  test("a median of 2,999 ms passes", async () => {
    const r = (await speed()).speedResult({ timesMs: [2999, 2999, 2999], rows: 2000 });
    expect(r.pass).toBe(true);
    expect(r.message).toBe("median 2,999 ms (2,999 / 2,999 / 2,999); 2,000 rows");
  });

  test("a median of exactly 3,000 ms fails (strictly under), naming the median", async () => {
    expect((await speed()).speedResult({ timesMs: [3000, 3000, 3000], rows: 2000 })).toEqual({
      pass: false,
      medianMs: 3000,
      detail: "median 3,000 ms (3,000 / 3,000 / 3,000); 2,000 rows",
      message: "median 3,000 ms (3,000 / 3,000 / 3,000); 2,000 rows; not under 3,000 ms",
    });
  });

  test("2,999.6 ms rounds to 3,000 and fails: the judged value is the one shown", async () => {
    const r = (await speed()).speedResult({ timesMs: [2999.6, 2999.6, 2999.6], rows: 2000 });
    expect(r.medianMs).toBe(3000);
    expect(r.pass).toBe(false);
  });

  test("the median decides, not the slowest or the mean", async () => {
    const { speedResult } = await speed();
    expect(speedResult({ timesMs: [100, 2999, 9000], rows: 2000 }).pass).toBe(true);
    expect(speedResult({ timesMs: [5000, 3000, 10], rows: 2000 }).pass).toBe(false);
  });

  test("the P1 limit of 1 ms fails a fast load, naming its median", async () => {
    const r = (await speed()).speedResult({ timesMs: [1790, 2100, 1840], rows: 2014, limitMs: 1 });
    expect(r.pass).toBe(false);
    expect(r.message).toBe("median 1,840 ms (1,790 / 2,100 / 1,840); 2,014 rows; not under 1 ms");
  });

  test("numbers are grouped every three digits; 1 row is singular", async () => {
    const { speedResult } = await speed();
    expect(speedResult({ timesMs: [12345, 999, 1000], rows: 123456 }).detail).toBe(
      "median 1,000 ms (12,345 / 999 / 1,000); 123,456 rows",
    );
    expect(speedResult({ timesMs: [10, 20, 30], rows: 1 }).detail).toBe("median 20 ms (10 / 20 / 30); 1 row");
  });
});

test.describe("checkComplete (completeness before the ready wait)", () => {
  test("pages summing to the service count pass", async () => {
    expect((await speed()).checkComplete([{ status: 200, rows: 1000 }, { status: 200, rows: 1000 }, { status: 200, rows: 14 }], 2014)).toEqual({
      pass: true,
      rows: 2014,
      message: "2014 of 2014 rows",
    });
  });

  test("a list capped at 1,000 rows fails with the exact truncation message", async () => {
    expect((await speed()).checkComplete([{ status: 200, rows: 1000 }], 2014)).toEqual({
      pass: false,
      rows: 1000,
      message: "list truncated: 1000 of 2014 rows",
    });
  });

  test("more rows than the service count fails", async () => {
    const r = (await speed()).checkComplete([{ status: 200, rows: 1000 }, { status: 200, rows: 1000 }, { status: 200, rows: 15 }], 2014);
    expect(r.pass).toBe(false);
    expect(r.message).toBe("list has 2015 rows, more than the 2014 counted");
  });

  test("a page that is not HTTP 200 fails before any row is counted, naming the page", async () => {
    const r = (await speed()).checkComplete([{ status: 200, rows: 1000 }, { status: 500, rows: 1014 }], 2014);
    expect(r.pass).toBe(false);
    expect(r.message).toBe("lead_overview page 2 answered HTTP 500");
  });

  test("a 206 page is not 200", async () => {
    const r = (await speed()).checkComplete([{ status: 206, rows: 2014 }], 2014);
    expect(r.pass).toBe(false);
    expect(r.message).toBe("lead_overview page 1 answered HTTP 206");
  });

  test("no response fails", async () => {
    const r = (await speed()).checkComplete([], 2014);
    expect(r.pass).toBe(false);
    expect(r.message).toBe("no lead_overview response");
  });

  test("an empty list with a service count of 0 passes", async () => {
    expect((await speed()).checkComplete([{ status: 200, rows: 0 }], 0)).toEqual({ pass: true, rows: 0, message: "0 of 0 rows" });
  });
});

test.describe("speedCompany and missingNumbers (resumable speed data)", () => {
  test("speedCompany pads to four digits", async () => {
    const { speedCompany } = await speed();
    expect(speedCompany(1)).toBe("E2E Speed Co 0001");
    expect(speedCompany(60)).toBe("E2E Speed Co 0060");
    expect(speedCompany(2000)).toBe("E2E Speed Co 2000");
  });

  test("no existing speed leads: 1…2000 are missing", async () => {
    const { missingNumbers, speedCompany } = await speed();
    const missing = missingNumbers([]);
    expect(missing).toEqual(range(1, 2000));
    expect(speedCompany(missing[0])).toBe("E2E Speed Co 0001");
    expect(speedCompany(missing[missing.length - 1])).toBe("E2E Speed Co 2000");
  });

  test("all 2000 present (in any order): none missing", async () => {
    const { missingNumbers, speedCompany } = await speed();
    expect(missingNumbers(range(1, 2000).reverse().map(speedCompany))).toEqual([]);
  });

  test("gaps are found, ascending; duplicates count once", async () => {
    const { missingNumbers, speedCompany } = await speed();
    const present = range(1, 2000).filter((n) => n !== 7 && n !== 1500 && n !== 2000).map(speedCompany);
    present.push(speedCompany(1), speedCompany(1));
    expect(missingNumbers(present)).toEqual([7, 1500, 2000]);
  });

  test("near misses are not speed leads", async () => {
    const { missingNumbers } = await speed();
    const near = [co("1"), co("02000"), co("0000"), co("2001"), `${co("0001")} `, ` ${co("0001")}`, "e2e speed co 0001", "E2E Speed Co  0001", "E2E Test Co 0001"];
    expect(missingNumbers(near)).toEqual(range(1, 2000));
  });

  test("a smaller total limits the range", async () => {
    const { missingNumbers } = await speed();
    expect(missingNumbers([co("0002")], 3)).toEqual([1, 3]);
  });
});

test.describe("isSpeedLead and speedActivityInScope (run-scope speed-lead rule)", () => {
  const SPEED = "00000000-0000-4000-8000-0000000005ed";
  const STAFF = "00000000-0000-4000-8000-0000000057af";
  const OTHER = "00000000-0000-4000-8000-0000000000ff";
  const ctx: ScopeCtx = { speedOwnerId: SPEED, fixtureUserIds: new Set([STAFF, SPEED]) };
  const lead = (over: Partial<LeadRow> = {}): LeadRow => ({ company: co("0001"), owner_id: SPEED, created_by: STAFF, ...over });

  test("speed company, speed owner, fixture creator: passes", async () => {
    const { isSpeedLead } = await speed();
    expect(isSpeedLead(lead(), ctx)).toBe(true);
    expect(isSpeedLead(lead({ company: co("2000") }), ctx)).toBe(true);
    expect(isSpeedLead(lead({ company: co("9999") }), ctx)).toBe(true);
  });

  test("wrong owner fails", async () => {
    const { isSpeedLead } = await speed();
    expect(isSpeedLead(lead({ owner_id: STAFF }), ctx)).toBe(false);
    expect(isSpeedLead(lead({ owner_id: OTHER }), ctx)).toBe(false);
  });

  test("a non-fixture creator fails, as does no creator", async () => {
    const { isSpeedLead } = await speed();
    expect(isSpeedLead(lead({ created_by: OTHER }), ctx)).toBe(false);
    expect(isSpeedLead(lead({ created_by: null }), ctx)).toBe(false);
  });

  test("3- or 5-digit numbers and other near misses fail", async () => {
    const { isSpeedLead } = await speed();
    for (const company of [co("001"), co("00001"), co("1"), `${co("0001")} `, `${co("0001")}\n`, "e2e speed co 0001", "E2E Speed Co 00a1", "E2E Test Co 0001", "", null]) {
      expect(isSpeedLead(lead({ company }), ctx), JSON.stringify(company)).toBe(false);
    }
  });

  test("no speed fixture (null owner id) passes nothing", async () => {
    const { isSpeedLead } = await speed();
    expect(isSpeedLead(lead({ owner_id: null }), { speedOwnerId: null, fixtureUserIds: ctx.fixtureUserIds })).toBe(false);
  });

  test("a lead_activities row passes only with its lead", async () => {
    const { speedActivityInScope } = await speed();
    expect(speedActivityInScope(lead(), ctx)).toBe(true);
    expect(speedActivityInScope(undefined, ctx)).toBe(false);
    expect(speedActivityInScope(lead({ owner_id: OTHER }), ctx)).toBe(false);
    expect(speedActivityInScope(lead({ company: co("001") }), ctx)).toBe(false);
  });
});
