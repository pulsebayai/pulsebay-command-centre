// E2E harness config: spec 00-sdlc-foundations, FR-5 "Config" and "Serving",
// timeouts from the Test strategy's flake controls. Tester-owned.
//
// Projects:
//   guards                     guard.ts / reset.ts refusals and guards/*.spec.ts helper cases; Node only, no browser, no dependencies
//   fixtures -> auth -> e2e    reset (Node, service key) -> authenticator set-up -> journeys (specs/**)
//   smoke                      read-only checks; no dependencies, no service key
//   auth -> speed-data         dev only (00b FR-6): speed/speed-data.setup.ts, Node only; creates the
//                              2,000 speed leads with the staff fixture's saved token (resumable)
//   auth, speed-data -> hosted dev only (00b FR-4, FR-5, FR-6, FR-8): hosted/*.spec.ts; the parity
//                              rows read E2E_PARITY_DIR, written by regression.yml's parity step;
//                              the speed rows (hosted/speed.spec.ts) load the app in Chromium as
//                              the staff fixture. Depends on `auth` (FR-5: the TOTP and RLS rows
//                              read the saved sign-ins) and `speed-data` (FR-6), so a failed set-up
//                              skips every hosted row, which FR-8 counts as failed
//
// E2E_TARGET (local | dev) is read by the fixtures and specs. It decides here only whether
// the `speed-data` and `hosted` projects exist and the globalTimeout (E2E_TARGET=dev: 25
// minutes, for the first speed-data run; otherwise 12). Every other project is always defined
// so `--project=<name>` works on any target; the guard refuses any Supabase host other than
// the local stack or dev with CI=true.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";
import { runId } from "./helpers/run-tag";

const e2eDir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(e2eDir, "..");
const fromWeb = (p: string) => path.resolve(webDir, p);

const PREVIEW_URL = "http://127.0.0.1:4173";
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
const isDev = process.env.E2E_TARGET === "dev";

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
  globalTimeout: (isDev ? 25 : 12) * 60_000,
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
  projects: [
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
    // Speed data and hosted checks run only against dev (tests/tools/playwright-projects.test.mjs).
    ...(isDev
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
  ],
  // Serving: with E2E_BASE_URL unset, preview the already-built app (CI builds
  // it first with VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY and VITE_APP_ENV=dev).
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
        cwd: webDir,
        url: PREVIEW_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
});
