// Smoke suite: spec 00-sdlc-foundations, FR-8 and Test strategy row 7 (AC-7). Tester-owned.
//
// Read-only and safe for any URL, prod included (00b): signed-out pages only, no
// sign-in, no fixtures, no service key, no Playwright `request` fixture. Every test
// runs under a listener that fails it on any POST, PUT, PATCH or DELETE sent to the
// Supabase host; the permanent self-test at the bottom proves the listener works.
//
// Self-contained on purpose: it imports nothing from helpers/ or fixtures/, so it
// never loads code that reads the service key (node:fs, node:path and node:url only).
//
// Supabase host (spec 00b FR-3 N3, AC-3), worked out at load time, before any page opens:
//   - E2E_BASE_URL unset (the preview of web/dist): the origin in the built app's
//     build-target.json, written by `vite build`. A missing or unreadable file, or one
//     with no URL, refuses. If E2E_SUPABASE_URL is also set and its origin differs, smoke
//     refuses: "E2E guard refused: the built app points at <built>, not <target> …".
//     The folder is web/dist; the test-only E2E_DIST_DIR is honoured only when
//     E2E_TARGET=local and CI and GITHUB_ACTIONS are unset (guard.spec's child run),
//     the same rule as fixtures/guard.ts buildDistDir().
//   - E2E_BASE_URL set: today's fallback, origin of E2E_SUPABASE_URL, else of
//     VITE_SUPABASE_URL (00c replaces it with a GET of <base>/build-target.json).
// Origin includes the port, so the local stack (127.0.0.1:54321) is told apart from
// vite preview (127.0.0.1:4173).
//
// Headers: none checked. FR-8 has no header item and spec "Risks" says "No CSP, so
// smoke checks no headers in 00a"; the vercel.json header check is 00b
// (E2E_EXPECT_VERCEL_HEADERS). Strings are copied from web/index.html,
// web/src/staff/auth/SignIn.tsx and web/src/portal/Portal.tsx.
import { readFileSync } from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";

const TEXT = {
  rootDiv: '<div id="root"></div>',
  signInHeading: "Sign in",
  sendCode: "Email me a code",
  portalHeading: "Welcome to Pulsebay",
} as const;

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const BUILD_REFUSED = "E2E guard refused: the built app points at ";
const WEB_DIST = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), "..", "..", "dist");

/** web/dist, or E2E_DIST_DIR on a local, non-CI run only (mirrors fixtures/guard.ts buildDistDir). */
function distDir(): string {
  const env = process.env;
  if (env.E2E_DIST_DIR && env.E2E_TARGET === "local" && !env.CI && !env.GITHUB_ACTIONS) return nodePath.resolve(env.E2E_DIST_DIR);
  return WEB_DIST;
}

function originOrNull(raw: string): string | null {
  try {
    const o = new URL(raw).origin;
    return o === "null" ? null : o;
  } catch {
    return null;
  }
}

/** The origin the built app talks to, from build-target.json; refuses on any doubt. */
function builtOrigin(): string {
  const file = nodePath.join(distDir(), "build-target.json");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error(`${BUILD_REFUSED}an unknown Supabase URL: ${file} is missing (build the app first)`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${BUILD_REFUSED}an unknown Supabase URL: ${file} is not JSON`);
  }
  const built = parsed !== null && typeof parsed === "object" ? (parsed as { supabaseUrl?: unknown }).supabaseUrl : undefined;
  if (typeof built !== "string" || built === "") {
    throw new Error(`${BUILD_REFUSED}no Supabase URL: ${file} has no supabaseUrl (the build had no VITE_SUPABASE_URL)`);
  }
  const origin = originOrNull(built);
  if (!origin) throw new Error(`${BUILD_REFUSED}${JSON.stringify(built)}, which is not a URL (${file})`);
  const target = process.env.E2E_SUPABASE_URL;
  if (target) {
    const targetOrigin = originOrNull(target);
    if (targetOrigin !== origin) {
      throw new Error(`${BUILD_REFUSED}${origin}, not the target ${targetOrigin ?? JSON.stringify(target)} (E2E_SUPABASE_URL; ${file})`);
    }
  }
  return origin;
}

function supabaseOrigin(): string {
  if (!process.env.E2E_BASE_URL) return builtOrigin();
  const raw = process.env.E2E_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  if (!raw) {
    throw new Error("Smoke needs the Supabase URL the app was built with, to watch it for writes: set E2E_SUPABASE_URL (or VITE_SUPABASE_URL)");
  }
  return new URL(raw).origin;
}

const SUPABASE_ORIGIN = supabaseOrigin();

/** Records every write-method request from any page in the context to the Supabase host. */
function watchWrites(context: BrowserContext): string[] {
  const writes: string[] = [];
  context.on("request", (req) => {
    let origin: string;
    try { origin = new URL(req.url()).origin; } catch { return; }
    if (origin === SUPABASE_ORIGIN && WRITE_METHODS.has(req.method())) {
      writes.push(`${req.method()} ${req.url()}`);
    }
  });
  return writes;
}

/** Records console errors and uncaught page errors. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(`console: ${msg.text()}`); });
  page.on("pageerror", (err) => { errors.push(`pageerror: ${err.message}`); });
  return errors;
}

// `supabaseWrites` is automatic: every test in this file gets the listener, and
// the test fails at teardown if anything was recorded.
const test = base.extend<{ supabaseWrites: string[] }>({
  supabaseWrites: [
    async ({ context }, use) => {
      const writes = watchWrites(context);
      await use(writes);
      expect(writes, `smoke is read-only: no POST/PUT/PATCH/DELETE to ${SUPABASE_ORIGIN}`).toEqual([]);
    },
    { auto: true },
  ],
});

test("1. / returns 200 with the root element", async ({ page }) => {
  const res = await page.goto("/");
  expect(res, "navigation response for /").not.toBeNull();
  expect(res!.status()).toBe(200);
  expect(await res!.text()).toContain(TEXT.rootDiv);
});

test("2. signed out, / shows the sign-in heading and \"Email me a code\"", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: TEXT.signInHeading, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: TEXT.sendCode, exact: true })).toBeVisible();
});

for (const path of ["/", "/leads"]) {
  test(`3. no console errors or page errors on ${path}`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(path);
    await expect(page).toHaveURL(new URL(path, page.url()).href);
    // Signed out, every staff path renders the sign-in form; once it is visible the
    // app has booted, read the stored session and rendered.
    await expect(page.getByRole("button", { name: TEXT.sendCode, exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("4. /portal shows \"Welcome to Pulsebay\"", async ({ page }) => {
  // FR-8's only skip: a production build serves the portal on onboard.pulsebay.in only,
  // so /portal on prod is the staff app.
  test.skip(process.env.E2E_TARGET === "prod", "FR-8: /portal is not served on prod (E2E_TARGET=prod)");
  await page.goto("/portal");
  await expect(page.getByRole("heading", { name: TEXT.portalHeading, exact: true })).toBeVisible();
});

test("self-test: the write listener flags a routed POST to the Supabase host", async ({ page, supabaseWrites }) => {
  // Permanent (Test strategy row 7). The POST is answered inside the browser by
  // page.route, so nothing reaches the Supabase host; the path names no real function.
  const target = `${SUPABASE_ORIGIN}/rest/v1/rpc/smoke_write_listener_self_test`;
  await page.route(target, (route) =>
    route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: TEXT.sendCode, exact: true })).toBeVisible();
  expect(supabaseWrites).toEqual([]);

  // text/plain and no custom headers: a simple request, so no CORS preflight.
  const status = await page.evaluate(async (url) => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "text/plain" }, body: "smoke self-test" });
    return r.status;
  }, target);
  expect(status, "the routed POST was answered by page.route").toBe(204);

  // The listener must have flagged exactly this request. Drain it afterwards so the
  // fixture's teardown check (the same array) stays the read-only guard for the rest.
  await expect.poll(() => supabaseWrites.length).toBe(1);
  expect(supabaseWrites.splice(0)).toEqual([`POST ${target}`]);
});

// Spec 04 E6 (plan step 6a): the read-only check for the new route. Signed out, /approvals renders
// the sign-in form; the write listener above (auto fixture) still fails the test on any write.
test("3b. no console errors or page errors on /approvals", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/approvals");
  await expect(page).toHaveURL(new URL("/approvals", page.url()).href);
  await expect(page.getByRole("button", { name: TEXT.sendCode, exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

// Spec 05 P6 (plan 05 step 7a): the read-only check for the proposal route. Signed out, /proposals/{zero uuid}
// renders the sign-in form; the write listener above (auto fixture) still fails the test on any write. It passes
// on the step-3 head by design (a regression guard, not a red test).
test("3c. no console errors or page errors on /proposals/00000000-0000-0000-0000-000000000000", async ({ page }) => {
  const path = "/proposals/00000000-0000-0000-0000-000000000000";
  const errors = watchErrors(page);
  await page.goto(path);
  await expect(page).toHaveURL(new URL(path, page.url()).href);
  await expect(page.getByRole("button", { name: TEXT.sendCode, exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
