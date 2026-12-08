// Leftover scheduled prices: spec 00b FR-3 N2b, Test strategy "AC-2 and N2 in detail".
// Project `guards`: Node only, no browser, no network. Tester-owned.
//
// Interface fixed here for helpers/scheduled-prices.ts (written in S3c), used by
// specs/prices.spec.ts before it reads `before`:
//   classifyScheduled(rows, fixtureIds): { leftovers: ScheduledRow[]; foreign: string[] }
//     rows: the all-locations monthly dedicated_workstation versions with effective_from > today.
//     leftover: created_by is a fixture user id AND reason starts "E2E scheduled price ".
//               Returned latest effective_from first (prices.spec cancels them in that order).
//     foreign:  every other row (a fixture creator with any other reason, or a non-fixture
//               creator), one line each, exactly
//               `tariffs id=<id> effective_from=<date> reason=<JSON reason>`, in input order.
//               prices.spec fails on any foreign row; a real scheduled price is never cancelled.
//     Pure: no network, no clock; the input is not mutated.
//
// The module is loaded with a dynamic import so that, before S3c, this file still
// typechecks and each case fails on the missing module rather than the whole file.
import { expect, test } from "@playwright/test";

type ScheduledRow = { id: string; effective_from: string; reason: string | null; created_by: string | null };
type Classified = { leftovers: ScheduledRow[]; foreign: string[] };
type Classify = (rows: ScheduledRow[], fixtureIds: Set<string> | string[]) => Classified;

const MODULE = "../helpers/scheduled-prices.ts";

async function classifyScheduled(rows: ScheduledRow[], fixtureIds: Set<string>): Promise<Classified> {
  const mod = (await import(MODULE)) as { classifyScheduled: Classify };
  return mod.classifyScheduled(rows, fixtureIds);
}

const SUPER = "00000000-0000-4000-8000-0000000000a1";
const STAFF = "00000000-0000-4000-8000-0000000000a2";
const OTHER = "00000000-0000-4000-8000-0000000000b9";
const FIXTURES = new Set([SUPER, STAFF]);

const row = (id: string, effective_from: string, reason: string | null, created_by: string | null): ScheduledRow =>
  ({ id, effective_from, reason, created_by });

test.describe("classifyScheduled (N2b)", () => {
  test("empty input: nothing to cancel and nothing foreign", async () => {
    expect(await classifyScheduled([], FIXTURES)).toEqual({ leftovers: [], foreign: [] });
  });

  test("a fixture user's \"E2E scheduled price <run id>\" version is a leftover", async () => {
    const r = row("t-1", "2026-12-20", "E2E scheduled price 47472725995-1", SUPER);
    expect(await classifyScheduled([r], FIXTURES)).toEqual({ leftovers: [r], foreign: [] });
  });

  test("leftovers come out latest effective_from first", async () => {
    const a = row("t-a", "2026-12-15", "E2E scheduled price 111-1", SUPER);
    const b = row("t-b", "2027-01-10", "E2E scheduled price 222-1", STAFF);
    const c = row("t-c", "2026-12-31", "E2E scheduled price 333-2", SUPER);
    const input = [a, b, c];
    const out = await classifyScheduled(input, FIXTURES);
    expect(out.leftovers.map((x) => x.id)).toEqual(["t-b", "t-c", "t-a"]);
    expect(out.foreign).toEqual([]);
    expect(input.map((x) => x.id), "the input is not reordered").toEqual(["t-a", "t-b", "t-c"]);
  });

  test("a fixture user's version with another reason is foreign, named exactly", async () => {
    const r = row("t-2", "2026-12-21", "New rate from January", SUPER);
    expect(await classifyScheduled([r], FIXTURES)).toEqual({
      leftovers: [],
      foreign: ['tariffs id=t-2 effective_from=2026-12-21 reason="New rate from January"'],
    });
  });

  test("the prefix must match exactly: \"E2E scheduled price\" with no trailing space is foreign", async () => {
    const r = row("t-3", "2026-12-22", "E2E scheduled price", SUPER);
    expect(await classifyScheduled([r], FIXTURES)).toEqual({
      leftovers: [],
      foreign: ['tariffs id=t-3 effective_from=2026-12-22 reason="E2E scheduled price"'],
    });
  });

  test("a fixture user's version with no reason is foreign", async () => {
    const r = row("t-4", "2026-12-23", null, STAFF);
    expect(await classifyScheduled([r], FIXTURES)).toEqual({
      leftovers: [],
      foreign: ["tariffs id=t-4 effective_from=2026-12-23 reason=null"],
    });
  });

  test("a non-fixture user's version is foreign even with the E2E reason", async () => {
    const r = row("t-5", "2026-12-24", "E2E scheduled price 47472725995-1", OTHER);
    expect(await classifyScheduled([r], FIXTURES)).toEqual({
      leftovers: [],
      foreign: ['tariffs id=t-5 effective_from=2026-12-24 reason="E2E scheduled price 47472725995-1"'],
    });
  });

  test("a version with no creator is foreign", async () => {
    const r = row("t-6", "2026-12-25", "E2E scheduled price 47472725995-1", null);
    expect(await classifyScheduled([r], FIXTURES)).toEqual({
      leftovers: [],
      foreign: ['tariffs id=t-6 effective_from=2026-12-25 reason="E2E scheduled price 47472725995-1"'],
    });
  });

  test("a mix: leftovers latest first, foreign rows in input order", async () => {
    const real = row("t-real", "2027-02-01", "Website price change", OTHER);
    const old = row("t-old", "2026-12-18", "E2E scheduled price 100-1", SUPER);
    const newer = row("t-new", "2026-12-19", "E2E scheduled price 100-2", SUPER);
    const odd = row("t-odd", "2026-12-17", "E2E cleanup 100-2", STAFF);
    const out = await classifyScheduled([real, old, newer, odd], FIXTURES);
    expect(out.leftovers.map((x) => x.id)).toEqual(["t-new", "t-old"]);
    expect(out.foreign).toEqual([
      'tariffs id=t-real effective_from=2027-02-01 reason="Website price change"',
      'tariffs id=t-odd effective_from=2026-12-17 reason="E2E cleanup 100-2"',
    ]);
  });
});
