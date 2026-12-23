// E2E guard: spec 00-sdlc-foundations, FR-5 "Guard"; 00c FR-3.2 (targets). Tester-owned.
// Called first by the reset (and by every service-key helper), before any
// network call. With no target (00a's rule, kept for the existing callers' cases) it allows only:
//   - a Supabase URL whose host is exactly 127.0.0.1 or localhost (the local stack), or
//   - exactly https://jaqwsprupfztbsondmpc.supabase.co (dev) when CI is "true";
// With a target (every harness caller passes E2E_TARGET) the host must be that target's:
//   local   ⇔ 127.0.0.1 or localhost;
//   dev     ⇔ exactly https://jaqwsprupfztbsondmpc.supabase.co, with CI "true";
//   staging ⇔ exactly https://texcenwknwziuqgunmzr.supabase.co, with CI "true";
//   any other target (prod, smoke, "") is refused.
// Either way only fixture emails ending "@example.test" pass. Anything else throws, so the
// process exits non-zero.
//
// guardDeployed (00c FR-3.2, AC-1): with E2E_BASE_URL set, the deployed app (a Vercel
// Preview) must point at the target's Supabase origin and say the expected appEnv. Its host
// must pass isDeployedHostAllowed (staging: an https://*-pulsebay-ai.vercel.app host, this Vercel
// team's Previews only, Stage 5 N2; prod: exactly https://cc.pulsebay.in) before anything is
// fetched; then it GETs <base>/build-target.json
// (the app host only, never Supabase; redirects refused). Every refusal starts exactly
// "E2E guard refused: the deployed app points at ".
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
export const DEPLOYED_GUARD_MESSAGE = `${GUARD_MESSAGE}: the deployed app points at `;

const WEB_DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "dist");

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
const DEV_HOST = "jaqwsprupfztbsondmpc.supabase.co";
/** Staging's Supabase host (00c owner step A; not secret). scripts/row-counts.mjs holds the same one. */
const STAGING_HOST = "texcenwknwziuqgunmzr.supabase.co";
const PROD_APP_HOST = "cc.pulsebay.in";
/** A Preview of this Vercel team (00c FR-3.2, Stage 5 N2); find-preview.mjs and smoke.spec.ts hold the same rule. */
const PREVIEW_HOST = /^[a-z0-9][a-z0-9-]*-pulsebay-ai\.vercel\.app$/;
const FIXTURE_DOMAIN = "@example.test";

export type GuardOptions = {
  supabaseUrl: string;
  emails: string[];
  /** Defaults to process.env.CI, read at call time. */
  ci?: string;
  /** E2E_TARGET. Given, the host must be that target's (see the top of this file); omitted, 00a's rule. */
  target?: string;
};

function refuse(why: string): never {
  throw new Error(`${GUARD_MESSAGE}: ${why}`);
}

export function guard({ supabaseUrl, emails, ci = process.env.CI, target }: GuardOptions): void {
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
  const exact = (h: string) => host === h && url.protocol === "https:" && url.port === "";
  const dev = exact(DEV_HOST);
  const ciText = ci === undefined ? "unset" : JSON.stringify(ci);
  if (target === undefined) {
    if (!local && !dev) refuse(`host ${host} is not the local stack or dev`);
    if (dev && ci !== "true") refuse(`the dev host needs CI=true (CI is ${ciText})`);
  } else if (target === "local") {
    if (!local) refuse(`E2E_TARGET=local needs the local stack (127.0.0.1 or localhost), not host ${host}`);
  } else if (target === "dev" || target === "staging") {
    const want = target === "dev" ? DEV_HOST : STAGING_HOST;
    if (!exact(want)) refuse(`E2E_TARGET=${target} needs exactly https://${want}, not ${url.protocol}//${host}${url.port ? `:${url.port}` : ""}`);
    if (ci !== "true") refuse(`the ${target} host needs CI=true (CI is ${ciText})`);
  } else {
    refuse(`E2E_TARGET ${JSON.stringify(target)} writes to no Supabase project (only local, dev or staging)`);
  }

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

export type DeployedTarget = "staging" | "prod";

/**
 * Pure host rule for a deployed app (00c FR-3.2): https:, no user info, no port, no path,
 * query or fragment; staging: a host matching PREVIEW_HOST (*-pulsebay-ai.vercel.app); prod:
 * exactly cc.pulsebay.in.
 */
export function isDeployedHostAllowed(baseUrl: string, target: DeployedTarget): boolean {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return false;
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return false;
  const host = url.hostname.toLowerCase();
  return target === "prod" ? host === PROD_APP_HOST : PREVIEW_HOST.test(host);
}

export type GuardDeployedOptions = {
  /** E2E_BASE_URL: the deployed app. */
  baseUrl: string;
  /** The target, E2E_SUPABASE_URL (already passed by guard()). */
  supabaseUrl: string;
  /** The appEnv build-target.json must say. */
  expectAppEnv: string;
  target?: DeployedTarget;
  /** Test-only: replaces the host rule so guard.spec's 127.0.0.1 server can stand in for a Preview. */
  allowHost?: (baseUrl: string) => boolean;
};

function refuseDeployed(why: string): never {
  throw new Error(`${DEPLOYED_GUARD_MESSAGE}${why}`);
}

export async function guardDeployed({ baseUrl, supabaseUrl, expectAppEnv, target = "staging", allowHost }: GuardDeployedOptions): Promise<void> {
  const hostOk = allowHost ? allowHost(baseUrl) : isDeployedHostAllowed(baseUrl, target);
  if (!hostOk) {
    refuseDeployed(
      `an unchecked Supabase URL: E2E_BASE_URL ${JSON.stringify(baseUrl)} is not ${target === "prod" ? `https://${PROD_APP_HOST}` : "an https://*-pulsebay-ai.vercel.app Preview"}`,
    );
  }
  const file = new URL(`/${BUILD_TARGET_FILE}`, baseUrl).href;
  let res: Response;
  try {
    res = await fetch(file, { redirect: "error", cache: "no-store" });
  } catch (e) {
    refuseDeployed(`an unknown Supabase URL: GET ${file} failed (${e instanceof Error ? e.message : String(e)})`);
  }
  if (res.status !== 200) refuseDeployed(`an unknown Supabase URL: GET ${file} returned ${res.status}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(await res.text());
  } catch {
    refuseDeployed(`an unknown Supabase URL: ${file} is not JSON`);
  }
  const fields = parsed !== null && typeof parsed === "object" ? (parsed as { supabaseUrl?: unknown; appEnv?: unknown }) : {};
  if (typeof fields.supabaseUrl !== "string" || fields.supabaseUrl === "") refuseDeployed(`no Supabase URL: ${file} has no supabaseUrl`);
  const deployedOrigin = originOf(fields.supabaseUrl);
  if (!deployedOrigin) refuseDeployed(`${JSON.stringify(fields.supabaseUrl)}, which is not a URL (${file})`);
  const targetOrigin = originOf(supabaseUrl);
  if (!targetOrigin) refuseDeployed(`${deployedOrigin}, and the target ${JSON.stringify(supabaseUrl)} is not a URL`);
  if (deployedOrigin !== targetOrigin) refuseDeployed(`${deployedOrigin}, not the target ${targetOrigin} (${file})`);
  if (fields.appEnv !== expectAppEnv) {
    refuseDeployed(`${deployedOrigin} as appEnv ${fields.appEnv === undefined ? "(none)" : JSON.stringify(fields.appEnv)}, not ${JSON.stringify(expectAppEnv)} (${file})`);
  }
}
