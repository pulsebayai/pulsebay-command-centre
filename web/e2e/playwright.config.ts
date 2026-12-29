// E2E harness config: spec 00-sdlc-foundations, FR-5 "Config" and "Serving",
// timeouts from the Test strategy's flake controls. Tester-owned.
//
// Projects:
//   guards                     guard.ts / reset.ts refusals and guards/*.spec.ts helper cases; Node only, no browser, no dependencies
//   fixtures -> auth -> e2e    reset (Node, service key) -> authenticator set-up -> journeys (specs/**)
//   smoke                      read-only checks; no dependencies, no service key
//   auth -> speed-data         dev and staging only (00b FR-6; 00c FR-3.4): speed/speed-data.setup.ts, Node only; creates the
//                              2,000 speed leads with the staff fixture's saved token (resumable)
//   auth, speed-data -> hosted dev and staging only (00b FR-4, FR-5, FR-6, FR-8; 00c FR-3.4): hosted/*.spec.ts; the parity
//                              rows read E2E_PARITY_DIR, written by regression.yml's parity step;
//                              the speed rows (hosted/speed.spec.ts) load the app in Chromium as
//                              the staff fixture. Depends on `auth` (FR-5: the TOTP and RLS rows
//                              read the saved sign-ins) and `speed-data` (FR-6), so a failed set-up
//                              skips every hosted row, which FR-8 counts as failed
//   auth -> csp                staging with E2E_EXPECT_VERCEL_HEADERS=1 only (00c FR-6.7, step 7a): csp/csp.spec.ts,
//                              read-only; the listener self-check under the deployed header, then every
//                              staff route as super and staff and `/` as landlord, failing on any CSP event
//
// E2E_TARGET (local | dev | staging | prod) is read by the fixtures and specs. Here it decides
// (00c FR-3.4):
//   - prod: only the `smoke` project exists, there is no webServer, and a remote E2E_BASE_URL is
//     required ("E2E_TARGET=prod needs E2E_BASE_URL"), so nothing that writes can be selected;
//   - dev and staging: the `speed-data` and `hosted` projects exist, and globalTimeout is 25
//     minutes (the first speed-data run); otherwise it is 12;
//   - staging with E2E_EXPECT_VERCEL_HEADERS=1 (a deployed Preview with Vercel's headers): also
//     the `csp` project; never on dev, local or prod;
//   - a remote E2E_BASE_URL (any host but 127.0.0.1 or localhost) only with staging or prod.
// Otherwise every project is always defined so `--project=<name>` works on any target; the guard
// pairs each target with its own Supabase host.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";
import { runId } from "./helpers/run-tag";

const e2eDir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(e2eDir, "..");
const fromWeb = (p: string) => path.resolve(webDir, p);

const PREVIEW_URL = "http://127.0.0.1:4173";
const target = process.env.E2E_TARGET;
const remoteBase = (() => {
  const raw = process.env.E2E_BASE_URL;
  if (!raw) return false;
  try {
    return !["127.0.0.1", "localhost"].includes(new URL(raw).hostname.toLowerCase());
  } catch {
    return true;
  }
})();
if (target === "prod" && !process.env.E2E_BASE_URL) throw new Error("E2E_TARGET=prod needs E2E_BASE_URL");
if (remoteBase && target !== "staging" && target !== "prod") {
  throw new Error(
    `E2E_BASE_URL ${JSON.stringify(process.env.E2E_BASE_URL)} is a remote app: only E2E_TARGET=staging or prod may use one (E2E_TARGET is ${target === undefined ? "unset" : JSON.stringify(target)})`,
  );
}
const isProd = target === "prod";
const baseURL = process.env.E2E_BASE_URL || PREVIEW_URL;
const chromePath = process.env.E2E_CHROME_PATH;

const chromium = {
  ...devices["Desktop Chrome"],
  viewport: { width: 1280, height: 800 },
  ...(chromePath ? { launchOptions: { executablePath: chromePath } } : {}),
};

const SETUP_TIMEOUT = 90_000;
/** speed-data's first run creates 2,000 leads and 2,000 activities (FR-7: about 5–10 minutes). */
const SPEED_DATA_TIMEOUT = 15 * 60_000;
const isHosted = target === "dev" || target === "staging";
/** 00c FR-6.7: the `csp` project needs Vercel's real headers, so only staging's deployed Preview. */
const hasCsp = target === "staging" && process.env.E2E_EXPECT_VERCEL_HEADERS === "1";

// Fix E2E_RUN_ID (<GITHUB_RUN_ID>-<attempt>, or local-<epoch>) once in the runner process, so
// the workers inherit it and the run-scope teardown checks the same run tag.
runId();

export default defineConfig({
  testDir: e2eDir,
  outputDir: fromWeb("test-results/e2e/artifacts"),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  globalTimeout: (isHosted ? 25 : 12) * 60_000,
  // Test strategy row 8 "Run scope": rows created since run start must be fixture or run-tagged.
  globalTeardown: path.join(e2eDir, "fixtures", "run-scope.teardown.ts"),
  expect: { timeout: 10_000 },
  reporter: [
    ["list"],
    ["junit", { outputFile: fromWeb("test-results/e2e/junit.xml") }],
    ["json", { outputFile: fromWeb("test-results/e2e/results.json") }],
    ["html", { outputFolder: fromWeb("playwright-report"), open: "never" }],
  ],
  use: {
    baseURL,
    trace: "retain-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 15_000,
  },
  projects: isProd
    ? [
        {
          name: "smoke",
          testMatch: /[\\/]e2e[\\/]smoke[\\/].+\.spec\.ts$/,
          use: chromium,
        },
      ]
    : [
    {
      name: "guards",
      // fixtures/guard.spec.ts plus the Node-only helper cases in guards/*.spec.ts (00b Test strategy).
      testMatch: /[\\/]e2e[\\/](fixtures[\\/]guard|guards[\\/][^\\/]+)\.spec\.ts$/,
    },
    {
      name: "fixtures",
      testMatch: /[\\/]e2e[\\/]fixtures\.setup\.ts$/,
      timeout: SETUP_TIMEOUT,
    },
    {
      name: "auth",
      testMatch: /[\\/]e2e[\\/]auth\.setup\.ts$/,
      dependencies: ["fixtures"],
      timeout: SETUP_TIMEOUT,
      use: chromium,
    },
    {
      name: "e2e",
      testMatch: /[\\/]e2e[\\/]specs[\\/].+\.spec\.ts$/,
      dependencies: ["auth"],
      use: chromium,
    },
    {
      name: "smoke",
      testMatch: /[\\/]e2e[\\/]smoke[\\/].+\.spec\.ts$/,
      use: chromium,
    },
    // Speed data and hosted checks run only against dev and staging (tests/tools/playwright-projects.test.mjs).
    ...(isHosted
      ? [
          {
            name: "speed-data",
            testMatch: /[\\/]e2e[\\/]speed[\\/]speed-data\.setup\.ts$/,
            dependencies: ["auth"],
            timeout: SPEED_DATA_TIMEOUT,
          },
          {
            name: "hosted",
            testMatch: /[\\/]e2e[\\/]hosted[\\/].+\.spec\.ts$/,
            dependencies: ["auth", "speed-data"],
            use: chromium,
          },
        ]
      : []),
    // The CSP route checks run only on staging with E2E_EXPECT_VERCEL_HEADERS=1 (tests/tools/playwright-projects.test.mjs).
    ...(hasCsp
      ? [
          {
            name: "csp",
            testMatch: /[\\/]e2e[\\/]csp[\\/].+\.spec\.ts$/,
            dependencies: ["auth"],
            use: chromium,
          },
        ]
      : []),
  ],
  // Serving: with E2E_BASE_URL unset, preview the already-built app (CI builds
  // it first with VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and VITE_APP_ENV=dev). prod always
  // has E2E_BASE_URL (thrown above), so never a webServer.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: "npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
          cwd: webDir,
          url: PREVIEW_URL,
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
        },
        // 16: the stand-in for Amazon S3 that the local stack's files function uses (tests/tools/fixtures/files.env)
        ...(target === "local" ? [{ command: "node tests/tools/fixtures/fake-s3.mjs 4174", cwd: path.resolve(webDir, ".."), port: 4174, reuseExistingServer: !process.env.CI, timeout: 20_000 }] : []),
      ],
});
