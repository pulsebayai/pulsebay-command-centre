// Leftover scheduled prices: spec 00b FR-3 N2b, Test strategy "AC-2 and N2 in detail".
// Tester-owned. Pure: no network, no clock; the input is not mutated.
//
// prices.spec.ts reads (service key) the all-locations monthly dedicated_workstation
// versions with effective_from > today, and passes them here with the fixture users' ids:
//   leftover: created_by is a fixture user AND reason starts "E2E scheduled price "
//             (an earlier failed attempt's scheduled price). prices.spec cancels these
//             through the UI, latest effective_from first.
//   foreign:  every other row, one line each in input order, exactly
//             `tariffs id=<id> effective_from=<date> reason=<JSON reason>`.
//             prices.spec fails on any foreign row; a real scheduled price is never cancelled.

export type ScheduledRow = { id: string; effective_from: string; reason: string | null; created_by: string | null };
export type Classified = { leftovers: ScheduledRow[]; foreign: string[] };

export const LEFTOVER_REASON_PREFIX = "E2E scheduled price ";

export function classifyScheduled(rows: readonly ScheduledRow[], fixtureIds: ReadonlySet<string> | readonly string[]): Classified {
  const ids = new Set<string>(fixtureIds);
  const leftovers: ScheduledRow[] = [];
  const foreign: string[] = [];
  for (const r of rows) {
    const byFixture = r.created_by !== null && ids.has(String(r.created_by));
    const e2eReason = typeof r.reason === "string" && r.reason.startsWith(LEFTOVER_REASON_PREFIX);
    if (byFixture && e2eReason) leftovers.push(r);
    else foreign.push(`tariffs id=${r.id} effective_from=${r.effective_from} reason=${JSON.stringify(r.reason ?? null)}`);
  }
  // Latest first; ISO dates compare as strings. Stable for equal dates (input order kept).
  leftovers.sort((a, b) => (a.effective_from < b.effective_from ? 1 : a.effective_from > b.effective_from ? -1 : 0));
  return { leftovers, foreign };
}
