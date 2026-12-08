// Expected display strings, formatted in the page's own browser: spec 00-sdlc-foundations,
// FR-6. Tester-owned. Mirrors fmtDate and rupees in web/src/shared/format.ts, but runs
// in the browser so its ICU data (month names, Indian digit grouping) is the one the
// app uses. Never reads the page clock.
import type { Page } from "@playwright/test";

/** "5 Dec 2026" for a YYYY-MM-DD India date. */
export function pageFmtDate(page: Page, iso: string): Promise<string> {
  return page.evaluate((d) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })
    .format(new Date(d + "T00:00:00+05:30")), iso);
}

/** "₹4,000" for 400000 paise. */
export function pageRupees(page: Page, paise: number): Promise<string> {
  return page.evaluate((p) => {
    const r = p / 100;
    return "₹" + r.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 });
  }, paise);
}
