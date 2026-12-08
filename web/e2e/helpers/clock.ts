// Page clock: spec 00-sdlc-foundations, FR-5 "Idle sign-out" and "Fresh code". Tester-owned.
// Used only in the idle and fresh-code tests. installClock() comes before goto.
// TOTP codes and service reads use Node's real clock, never this one.
import type { Page } from "@playwright/test";

/** Mirrors IdleTimeout.tsx: the key the app stamps on activity. */
export const LAST_ACTIVE_KEY = "cc_last_active";

/** Idle on load: every document load starts with the last activity 61 minutes ago. */
export async function idleOnLoad(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    localStorage.setItem(key, String(Date.now() - 61 * 60 * 1000));
  }, LAST_ACTIVE_KEY);
}

/** Call before the first goto of a test that moves the clock. */
export async function installClock(page: Page): Promise<void> {
  await page.clock.install();
}

/** Idle while open: 61 minutes pass with no activity. */
export async function goIdle(page: Page): Promise<void> {
  // Playwright reads "mm:ss" only with minutes < 60, so 61 minutes is "01:01:00" (hh:mm:ss).
  await page.clock.fastForward("01:01:00");
}

/** Fresh-code rule: 11 minutes pass, so the next sensitive action asks "Confirm it's you". */
export async function makeCodeStale(page: Page): Promise<void> {
  await page.clock.fastForward("11:00");
}
