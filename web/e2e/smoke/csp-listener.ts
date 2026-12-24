// CSP violation listener: spec 00c FR-6.6 (AC-3). Tester-owned harness. Imports nothing.
// Used by smoke (every test) and, from step 7a, by csp/csp.spec.ts and auth.setup.ts's enrol
// screen. Install `recordCspViolations` with page.addInitScript before the page opens: it runs
// in the browser before any page script, so every securitypolicyviolation of the document is
// recorded in window.__cspViolations as { violatedDirective, blockedURI, disposition }.
// Console messages containing CSP_CONSOLE_TEXT are the Node-side fallback (isCspConsoleText).
import type { Page } from "@playwright/test";

export type CspViolation = { violatedDirective: string; blockedURI: string; disposition: string };

export const CSP_CONSOLE_TEXT = "Content Security Policy";

/** Browser-side: pass to page.addInitScript. Self-contained (it is serialised). */
export function recordCspViolations(): void {
  const w = window as unknown as { __cspViolations?: CspViolation[] };
  if (w.__cspViolations) return;
  const record: CspViolation[] = [];
  w.__cspViolations = record;
  document.addEventListener("securitypolicyviolation", (e) => {
    record.push({ violatedDirective: e.violatedDirective, blockedURI: e.blockedURI, disposition: e.disposition });
  });
}

export const isCspConsoleText = (text: string): boolean => text.includes(CSP_CONSOLE_TEXT);

/** Installs the listener on a page and collects CSP console lines into `consoleLines`. */
export async function installCspListener(page: Page, consoleLines: string[]): Promise<void> {
  await page.addInitScript(recordCspViolations);
  page.on("console", (msg) => {
    const text = msg.text();
    if (isCspConsoleText(text)) consoleLines.push(`${msg.type()}: ${text}`);
  });
}

/** The current document's recorded events ([] if the page is closed or has no record). */
export async function readCspViolations(page: Page): Promise<CspViolation[]> {
  if (page.isClosed()) return [];
  try {
    return await page.evaluate(() => (window as unknown as { __cspViolations?: CspViolation[] }).__cspViolations?.slice() ?? []);
  } catch {
    return [];
  }
}
