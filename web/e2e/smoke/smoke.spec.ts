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
//   - E2E_BASE_URL set (00c FR-3.5): a GET of <base>/build-target.json (Node fetch, the app
//     host only, redirects refused), once per worker and before any page opens: a worker
//     fixture, so `--list` makes no request. E2E_SUPABASE_URL and VITE_SUPABASE_URL are not
//     read. If E2E_EXPECT_APP_ENV is set, the file's appEnv must equal it.
// Origin includes the port, so the local stack (127.0.0.1:54321) is told apart from
// vite preview (127.0.0.1:4173). The self-test records the origin it watches as the
// annotation "supabase-origin".
//
// Under E2E_TARGET=prod (00c FR-3.5, AC-4), at load and with no request (smoke doesn't import
// fixtures/guard.ts, so it holds its own copy of the rule): a non-empty E2E_SERVICE_ROLE_KEY is
// refused; E2E_BASE_URL must be https: with host exactly cc.pulsebay.in or matching the FR-3.2
// Preview rule, *-pulsebay-ai.vercel.app (the rehearsal runs prod rules against a Preview; Stage 5
// N2), no user info and no port; and
// E2E_EXPECT_APP_ENV must be production or staging.
//
// Headers and CSP (00c FR-6.4-6.6, AC-3; plan step 6a):
//   - test 5 runs only with E2E_EXPECT_VERCEL_HEADERS=1 (the skip the spec names): Node fetch
//     (not Playwright `request`) of /, /leads and /build-target.json on the base URL, status 200
//     first, then checkSecurityHeaders (smoke/headers.ts) returns [] for each, with the phase
//     "report-only" when E2E_CSP_REPORT_ONLY=1, else "enforced"; /build-target.json's
//     content-type contains application/json (FR-5: a real file is served before the rewrite).
//   - the CSP violation listener (smoke/csp-listener.ts, installed by the harness on every smoke
//     test before the page opens) records each securitypolicyviolation event as
//     { violatedDirective, blockedURI, disposition } in window.__cspViolations, and every console
//     message containing "Content Security Policy" in the `cspConsole` fixture. Each test fails
//     at teardown if either holds anything. With no CSP (runner builds) both stay empty.
//   - the permanent self-test routes two pages on the base origin (fulfilled by page.route, no
//     network), FR-6.1's policy once as Content-Security-Policy-Report-Only and once as
//     Content-Security-Policy, each with one inline <script>, and expects exactly one script-src
//     (or script-src-elem) event with blockedURI "inline" and disposition report / enforce, plus
//     one console line; then clears both records.
// Strings are copied from web/index.html, web/src/staff/auth/SignIn.tsx and
// web/src/portal/Portal.tsx.
import { readFileSync } from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import { installCspListener, readCspViolations } from "./csp-listener";
import { checkSecurityHeaders } from "./headers";

const TEXT = {
  rootDiv: '<div id="root"></div>',
  signInHeading: "Sign in",
  sendCode: "Email me a code",
  portalHeading: "Welcome to Pulsebay",
} as const;

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const BUILD_REFUSED = "E2E guard refused: the built app points at ";
const DEPLOYED_REFUSED = "E2E guard refused: the deployed app points at ";
const PROD_KEY_REFUSED = "E2E guard refused: E2E_TARGET=prod must not carry a service key";
const PROD_HOST_REFUSED = "E2E guard refused: under E2E_TARGET=prod, smoke runs only against https://cc.pulsebay.in or an https://*-pulsebay-ai.vercel.app Preview";
/** fixtures/guard.ts's PREVIEW_HOST (smoke stays self-contained, so it holds its own copy). */
const PREVIEW_HOST = /^[a-z0-9][a-z0-9-]*-pulsebay-ai\.vercel\.app$/;
const PROD_APP_ENV_REFUSED = "E2E guard refused: under E2E_TARGET=prod, smoke needs E2E_EXPECT_APP_ENV=production or staging";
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

/** Under E2E_TARGET=prod: the load-time rules. Pure; no request. */
function checkProdRules(): void {
  if (process.env.E2E_TARGET !== "prod") return;
  if (process.env.E2E_SERVICE_ROLE_KEY) throw new Error(PROD_KEY_REFUSED);
  const raw = process.env.E2E_BASE_URL ?? "";
  let ok = false;
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    ok = u.protocol === "https:" && u.username === "" && u.password === "" && u.port === "" && (host === "cc.pulsebay.in" || PREVIEW_HOST.test(host));
  } catch {
    ok = false;
  }
  if (!ok) throw new Error(`${PROD_HOST_REFUSED} (E2E_BASE_URL is ${raw ? JSON.stringify(raw) : "unset"})`);
  const appEnv = process.env.E2E_EXPECT_APP_ENV;
  if (appEnv !== "production" && appEnv !== "staging") {
    throw new Error(`${PROD_APP_ENV_REFUSED} (it is ${appEnv === undefined ? "unset" : JSON.stringify(appEnv)})`);
  }
}

checkProdRules();

/** With E2E_BASE_URL unset: the built app's origin, read at load (00b). */
const BUILT_ORIGIN = process.env.E2E_BASE_URL ? null : builtOrigin();

/** With E2E_BASE_URL set: the origin in <base>/build-target.json; refuses on any doubt. */
async function deployedOrigin(baseUrl: string): Promise<string> {
  const file = new URL("/build-target.json", baseUrl).href;
  let res: Response;
  try {
    res = await fetch(file, { redirect: "error", cache: "no-store" });
  } catch (e) {
    throw new Error(`${DEPLOYED_REFUSED}an unknown Supabase URL: GET ${file} failed (${e instanceof Error ? e.message : String(e)})`);
  }
  if (res.status !== 200) throw new Error(`${DEPLOYED_REFUSED}an unknown Supabase URL: GET ${file} returned ${res.status}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(await res.text());
  } catch {
    throw new Error(`${DEPLOYED_REFUSED}an unknown Supabase URL: ${file} is not JSON`);
  }
  const fields = parsed !== null && typeof parsed === "object" ? (parsed as { supabaseUrl?: unknown; appEnv?: unknown }) : {};
  if (typeof fields.supabaseUrl !== "string" || fields.supabaseUrl === "") {
    throw new Error(`${DEPLOYED_REFUSED}no Supabase URL: ${file} has no supabaseUrl`);
  }
  const origin = originOrNull(fields.supabaseUrl);
  if (!origin) throw new Error(`${DEPLOYED_REFUSED}${JSON.stringify(fields.supabaseUrl)}, which is not a URL (${file})`);
  const expectAppEnv = process.env.E2E_EXPECT_APP_ENV;
  if (expectAppEnv && fields.appEnv !== expectAppEnv) {
    throw new Error(
      `${DEPLOYED_REFUSED}${origin} as appEnv ${fields.appEnv === undefined ? "(none)" : JSON.stringify(fields.appEnv)}, not E2E_EXPECT_APP_ENV=${JSON.stringify(expectAppEnv)} (${file})`,
    );
  }
  return origin;
}

/** Records every write-method request from any page in the context to the Supabase host. */
function watchWrites(context: BrowserContext, supabaseOrigin: string): string[] {
  const writes: string[] = [];
  context.on("request", (req) => {
    let origin: string;
    try { origin = new URL(req.url()).origin; } catch { return; }
    if (origin === supabaseOrigin && WRITE_METHODS.has(req.method())) {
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

// `supabaseOrigin` is per worker: the built origin, or the deployed app's, read before any
// test's page opens. `supabaseWrites` is automatic: every test in this file gets the listener,
// and the test fails at teardown if anything was recorded.
// 00c FR-6.4: smoke/headers.ts (step 6a reached it through this function before it existed).
type CspPhase = "enforced" | "report-only";
type CheckSecurityHeaders = (headers: Headers | Record<string, string>, opts: { supabaseOrigin: string; csp: CspPhase }) => string[];
async function securityHeadersChecker(): Promise<{ checkSecurityHeaders: CheckSecurityHeaders }> {
  return { checkSecurityHeaders };
}

const test = base.extend<{ supabaseWrites: string[]; cspConsole: string[]; cspListener: void }, { supabaseOrigin: string }>({
  supabaseOrigin: [
    // Playwright needs the first argument destructured, even when no fixture is used.
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use(BUILT_ORIGIN ?? (await deployedOrigin(process.env.E2E_BASE_URL as string)));
    },
    { scope: "worker" },
  ],
  supabaseWrites: [
    async ({ context, supabaseOrigin }, use) => {
      const writes = watchWrites(context, supabaseOrigin);
      await use(writes);
      expect(writes, `smoke is read-only: no POST/PUT/PATCH/DELETE to ${supabaseOrigin}`).toEqual([]);
    },
    { auto: true },
  ],
  // 00c FR-6.6: console lines containing "Content Security Policy" (filled by the listener, 6c).
  cspConsole: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use([]);
    },
    { scope: "test" },
  ],
  // 00c FR-6.6: the violation listener on every smoke test, installed before the test's page
  // opens; the test fails at teardown on any recorded event or CSP console line. The self-test
  // clears both records after asserting them.
  cspListener: [
    async ({ page, cspConsole }, use) => {
      await installCspListener(page, cspConsole);
      await use();
      const events = await readCspViolations(page);
      expect(events, "no securitypolicyviolation events (window.__cspViolations)").toEqual([]);
      expect(cspConsole, 'no console message containing "Content Security Policy"').toEqual([]);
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

test("self-test: the write listener flags a routed POST to the Supabase host", async ({ page, supabaseWrites, supabaseOrigin }) => {
  // Permanent (Test strategy row 7). The POST is answered inside the browser by
  // page.route, so nothing reaches the Supabase host; the path names no real function.
  test.info().annotations.push({ type: "supabase-origin", description: supabaseOrigin });
  const target = `${supabaseOrigin}/rest/v1/rpc/smoke_write_listener_self_test`;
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

// 00c FR-6.5 (AC-3): only with E2E_EXPECT_VERCEL_HEADERS=1, the skip the spec names. Node fetch,
// not Playwright's `request` fixture.
test("5. security headers on /, /leads and /build-target.json", async ({ baseURL, supabaseOrigin }) => {
  test.skip(process.env.E2E_EXPECT_VERCEL_HEADERS !== "1", "FR-6.5: header checks run only with E2E_EXPECT_VERCEL_HEADERS=1");
  const csp: CspPhase = process.env.E2E_CSP_REPORT_ONLY === "1" ? "report-only" : "enforced";
  const { checkSecurityHeaders } = await securityHeadersChecker();
  for (const path of ["/", "/leads", "/build-target.json"]) {
    const res = await fetch(new URL(path, baseURL).href, { redirect: "error", cache: "no-store" });
    expect(res.status, `GET ${path}`).toBe(200);
    expect.soft(checkSecurityHeaders(res.headers, { supabaseOrigin, csp }), `security headers on ${path} (CSP ${csp})`).toEqual([]);
    if (path === "/build-target.json") {
      expect(res.headers.get("content-type") ?? "", "/build-target.json content-type").toContain("application/json");
    }
  }
});

// 00c FR-6.1 with the staging ref: the policy the self-test serves on its routed pages.
const SELF_TEST_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://texcenwknwziuqgunmzr.supabase.co; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'";

test("self-test: the CSP listener records an inline-script violation (report-only and enforced)", async ({ page, baseURL, cspConsole }) => {
  // Permanent (00c FR-6.6, Test strategy "Smoke listener"). Each page is answered inside the
  // browser by page.route; nothing reaches the app host for it.
  const cases = [
    { key: "Content-Security-Policy-Report-Only", disposition: "report" },
    { key: "Content-Security-Policy", disposition: "enforce" },
  ] as const;
  for (const { key, disposition } of cases) {
    const url = new URL(`/__smoke_csp_self_test/${disposition}`, baseURL).href;
    await page.route(url, (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html",
        headers: { [key]: SELF_TEST_POLICY },
        body: "<!doctype html><title>CSP self-test</title><script>window.__smokeInline = 1;</script>",
      }));
    await page.goto(url);
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const w = window as unknown as { __cspViolations?: Array<{ violatedDirective: string; blockedURI: string; disposition: string }> };
            if (w.__cspViolations === undefined) return "window.__cspViolations is undefined (no listener)";
            return w.__cspViolations.map((v) => ({
              directive: v.violatedDirective.replace(/^script-src-elem$/, "script-src"),
              blockedURI: v.blockedURI,
              disposition: v.disposition,
            }));
          }),
        { message: `${key}: exactly one inline-script event with disposition ${disposition}` },
      )
      .toEqual([{ directive: "script-src", blockedURI: "inline", disposition }]);
    await expect
      .poll(() => cspConsole.filter((t) => t.includes("Content Security Policy")).length, { message: `${key}: exactly one console line` })
      .toBe(1);
    expect(cspConsole.length, `${key}: nothing else in the console record`).toBe(1);
    // Clear both records so the listener's teardown check stays the guard for the rest.
    await page.evaluate(() => {
      (window as unknown as { __cspViolations?: unknown[] }).__cspViolations?.splice(0);
    });
    cspConsole.splice(0);
  }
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

// Spec 08 AC-7: the deployed app itself was built with the new key. A hosted regression can't see this while
// Supabase still accepts the old keys (staging runs 52237935207 and 52279128423). Both kinds of key are public,
// but only the kind is reported, never the value.
test("6. the app was built with Supabase's publishable key", async ({ page, baseURL }) => {
  const scripts: Promise<string>[] = [];
  page.on("response", (res) => {
    const url = new URL(res.url());
    if (url.origin === new URL(baseURL as string).origin && url.pathname.endsWith(".js")) scripts.push(res.text());
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: TEXT.sendCode, exact: true })).toBeVisible();
  const code = (await Promise.all(scripts)).join("\n");
  expect(
    { publishable: /\bsb_publishable_[\w-]+/.test(code), old: /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]+/.test(code) },
    "the kinds of Supabase key in the app's scripts",
  ).toEqual({ publishable: true, old: false });
});
