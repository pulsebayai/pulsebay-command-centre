// Authenticator codes: spec 00-sdlc-foundations, FR-5 "Authenticator". Tester-owned.
// otpauth with SHA1, 6 digits, 30 s, on Node's real clock (never the page clock).
//
// Window rule: if fewer than 3 s are left in the current 30 s window, or the
// code would equal the last one used for this secret, wait for the next
// window. This wait (at most 33 s) is the one sleep allowed in web/e2e.
import * as OTPAuth from "otpauth";

const PERIOD_MS = 30_000;
const MIN_LEFT_MS = 3_000;

export type TotpState = { secret: string; lastCounter?: number; lastCode?: string };

function totp(secret: string) {
  return new OTPAuth.TOTP({ algorithm: "SHA1", digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) });
}

export function codeAtCounter(secret: string, counter: number): string {
  return totp(secret).generate({ timestamp: counter * PERIOD_MS });
}

/** The TOTP window-rule wait (see header); the only sleep allowed in web/e2e. */
function waitForWindow(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A code that is valid now and not the last one used; updates state. */
export async function nextTotp(state: TotpState): Promise<string> {
  for (;;) {
    const now = Date.now();
    const counter = Math.floor(now / PERIOD_MS);
    const left = (counter + 1) * PERIOD_MS - now;
    const code = codeAtCounter(state.secret, counter);
    const reused = (state.lastCounter !== undefined && counter <= state.lastCounter) || code === state.lastCode;
    if (left >= MIN_LEFT_MS && !reused) {
      state.lastCounter = counter;
      state.lastCode = code;
      return code;
    }
    await waitForWindow(left + 50);
  }
}

/** A 6-digit code that matches none of the windows around now, so it is always refused. */
export function wrongTotp(secret: string): string {
  const counter = Math.floor(Date.now() / PERIOD_MS);
  const near = new Set([-2, -1, 0, 1, 2].map((d) => codeAtCounter(secret, counter + d)));
  for (let n = 0; ; n++) {
    const candidate = String(n).padStart(6, "0");
    if (!near.has(candidate)) return candidate;
  }
}
