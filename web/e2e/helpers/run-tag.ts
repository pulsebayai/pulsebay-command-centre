// Run tag and India dates for the journeys: spec 00-sdlc-foundations, FR-5 "Run tag", and
// spec 00b FR-3 N2a (one id per attempt). Tester-owned.
// E2E_RUN_ID is "<GITHUB_RUN_ID>-<GITHUB_RUN_ATTEMPT>" in CI (attempt "1" when unset or
// empty), or local-<epoch>. An E2E_RUN_ID already set wins. Every row a journey creates
// carries it: company "E2E Test Co <id>", mobile "+91 98<last 8 digits of id>",
// email "lead-<id>@example.test". The mobile is never dialled; the app sends no SMS.
// A lead whose company must not match the leads.spec duplicate check gets a
// suffix after the tag ("E2E Test Co <id> landlord"), so it still starts with the tag.

/** The run's ID, fixed for this process on first use. */
export function runId(): string {
  if (!process.env.E2E_RUN_ID) {
    const ghRun = process.env.GITHUB_RUN_ID;
    process.env.E2E_RUN_ID = ghRun ? `${ghRun}-${process.env.GITHUB_RUN_ATTEMPT || "1"}` : `local-${Date.now()}`;
  }
  return process.env.E2E_RUN_ID;
}

export function runCompany(suffix?: string): string {
  return `E2E Test Co ${runId()}${suffix ? ` ${suffix}` : ""}`;
}

export function runMobile(): string {
  const digits = runId().replace(/\D/g, "");
  return `+91 98${digits.slice(-8).padStart(8, "0")}`;
}

export function runEmail(): string {
  return `lead-${runId()}@example.test`;
}

/** Today in India as YYYY-MM-DD, on Node's real clock (mirrors web/src/shared/format.ts). */
export function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
