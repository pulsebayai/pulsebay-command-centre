// E2E guard: spec 00-sdlc-foundations, FR-5 "Guard". Tester-owned.
// Called first by the reset (and by every service-key helper), before any
// network call. It allows only:
//   - a Supabase URL whose host is exactly 127.0.0.1 or localhost (the local stack), or
//   - exactly https://jaqwsprupfztbsondmpc.supabase.co (dev) when CI is "true";
// and only fixture emails ending "@example.test". Anything else throws, so the
// process exits non-zero.
//
// guardBuild (spec 00b FR-3 N3, AC-3): the built app must point at the same Supabase
// origin as E2E_SUPABASE_URL. fixtures.setup.ts calls it right after guard() and before
// recordRunStart(). It reads <distDir>/build-target.json (written by `vite build`) and
// nothing else: file reads only, no network. Every refusal starts exactly
// "E2E guard refused: the built app points at ".
//
// buildDistDir(): web/dist, except that the test-only override E2E_DIST_DIR is honoured
// when E2E_TARGET=local and CI and GITHUB_ACTIONS are both unset (or empty), i.e. only in
// guard.spec's local child runs. In GitHub Actions (CI=true, GITHUB_ACTIONS=true) and on
// dev it is always web/dist, the build the preview serves. No workflow sets it
// (tests/hooks/repo-config.test.mjs).
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const GUARD_MESSAGE = "E2E guard refused";
export const BUILD_GUARD_MESSAGE = `${GUARD_MESSAGE}: the built app points at `;
export const BUILD_TARGET_FILE = "build-target.json";

const WEB_DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "dist");

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
const DEV_HOST = "jaqwsprupfztbsondmpc.supabase.co";
const FIXTURE_DOMAIN = "@example.test";

export type GuardOptions = {
  supabaseUrl: string;
  emails: string[];
  /** Defaults to process.env.CI, read at call time. */
  ci?: string;
};

function refuse(why: string): never {
  throw new Error(`${GUARD_MESSAGE}: ${why}`);
}

export function guard({ supabaseUrl, emails, ci = process.env.CI }: GuardOptions): void {
  let url: URL;
  try {
    url = new URL(supabaseUrl);
  } catch {
    refuse("the Supabase URL is not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") refuse(`protocol ${url.protocol} is not allowed`);
  if (url.username !== "" || url.password !== "") refuse("the Supabase URL must not carry user info");

  const host = url.hostname.toLowerCase();
  const local = LOCAL_HOSTS.has(host);
  const dev = host === DEV_HOST && url.protocol === "https:" && url.port === "";
  if (!local && !dev) refuse(`host ${host} is not the local stack or dev`);
  if (dev && ci !== "true") refuse(`the dev host needs CI=true (CI is ${ci === undefined ? "unset" : JSON.stringify(ci)})`);

  if (!Array.isArray(emails) || emails.length === 0) refuse("no fixture emails given");
  for (const email of emails) {
    const e = typeof email === "string" ? email : "";
    const at = e.indexOf("@");
    const ok = e === e.trim().toLowerCase() && at > 0 && e.indexOf("@", at + 1) === -1 && e.endsWith(FIXTURE_DOMAIN);
    if (!ok) refuse(`fixture email ${JSON.stringify(e)} does not end ${FIXTURE_DOMAIN}`);
  }
}

export type BuildEnv = Partial<Record<"E2E_DIST_DIR" | "E2E_TARGET" | "CI" | "GITHUB_ACTIONS", string>>;

/** The built app's folder: web/dist, or E2E_DIST_DIR only on a local, non-CI run. */
export function buildDistDir(env: BuildEnv = process.env): string {
  const override = env.E2E_DIST_DIR;
  if (override && env.E2E_TARGET === "local" && !env.CI && !env.GITHUB_ACTIONS) return path.resolve(override);
  return WEB_DIST;
}

export type GuardBuildOptions = {
  /** The target, E2E_SUPABASE_URL (already passed by guard()). */
  supabaseUrl: string;
  /** Folder holding build-target.json; fixtures.setup.ts passes buildDistDir(). */
  distDir: string;
};

function refuseBuild(why: string): never {
  throw new Error(`${BUILD_GUARD_MESSAGE}${why}`);
}

function originOf(raw: string): string | null {
  try {
    const o = new URL(raw).origin;
    return o === "null" ? null : o;
  } catch {
    return null;
  }
}

export function guardBuild({ supabaseUrl, distDir }: GuardBuildOptions): void {
  if (process.env.E2E_BASE_URL) {
    refuseBuild(`an unchecked Supabase URL: E2E_BASE_URL is set (${JSON.stringify(process.env.E2E_BASE_URL)}); remote app targets come in 00c`);
  }
  const file = path.join(distDir, BUILD_TARGET_FILE);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    refuseBuild(`an unknown Supabase URL: ${file} is missing (build the app first)`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    refuseBuild(`an unknown Supabase URL: ${file} is not JSON`);
  }
  const built = parsed !== null && typeof parsed === "object" ? (parsed as { supabaseUrl?: unknown }).supabaseUrl : undefined;
  if (typeof built !== "string" || built === "") {
    refuseBuild(`no Supabase URL: ${file} has no supabaseUrl (the build had no VITE_SUPABASE_URL)`);
  }
  const builtOrigin = originOf(built);
  if (!builtOrigin) refuseBuild(`${JSON.stringify(built)}, which is not a URL (${file})`);
  const targetOrigin = originOf(supabaseUrl);
  if (!targetOrigin) refuseBuild(`${builtOrigin}, and the target ${JSON.stringify(supabaseUrl)} is not a URL`);
  if (builtOrigin !== targetOrigin) refuseBuild(`${builtOrigin}, not the target ${targetOrigin} (${file})`);
}
