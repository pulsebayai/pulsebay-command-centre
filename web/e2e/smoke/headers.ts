// Security headers and CSP checker: spec 00c FR-6.4 (AC-3). Tester-owned harness.
// Pure: no network, no file reads. The five values are hard-coded here on purpose, so deleting a
// header from the deployed config fails the check. Imports nothing (smoke stays self-contained).
// The exact problem lines are fixed by web/e2e/guards/headers.spec.ts.

export type CspPhase = "enforced" | "report-only";

const FIVE: ReadonlyArray<readonly [string, string]> = [
  ["X-Content-Type-Options", "nosniff"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["X-Frame-Options", "DENY"],
  ["Strict-Transport-Security", "max-age=63072000; includeSubDomains"],
  ["Permissions-Policy", "camera=(), microphone=(), geolocation=()"],
];

const ENFORCED = "Content-Security-Policy";
const REPORT_ONLY = "Content-Security-Policy-Report-Only";

/** Directives whose value must be exactly this source list. */
const EXACT: ReadonlyArray<readonly [string, string]> = [
  ["default-src", "'none'"],
  ["script-src", "'self'"],
  ["style-src", "'self'"],
  ["object-src", "'none'"],
  ["base-uri", "'none'"],
  ["frame-ancestors", "'none'"],
];

const SUPABASE_HOST = /^https:\/\/[a-z]{20}\.supabase\.co$/;
/** 16 T10: the buckets that a browser uploads to. Exactly these */
const BUCKETS = ["pulsebay-cc-files", "pulsebay-cc-files-test"].map((b) => `https://${b}.s3.ap-south-1.amazonaws.com`);
const q = (s: string) => JSON.stringify(s);

function lowerMap(headers: Headers | Record<string, string>): Map<string, string> {
  const m = new Map<string, string>();
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    headers.forEach((v, k) => m.set(k.toLowerCase(), v));
  } else {
    for (const [k, v] of Object.entries(headers)) m.set(k.toLowerCase(), v);
  }
  return m;
}

function parsePolicy(value: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of value.split(";")) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const name = tokens[0].toLowerCase();
    if (!out.has(name)) out.set(name, tokens.slice(1));
  }
  return out;
}

const forbiddenAnywhere = (src: string) => {
  const s = src.toLowerCase();
  return s === "'unsafe-inline'" || s === "'unsafe-eval'" || s === "http:" || s === "https:" || s.includes("*");
};

export function checkSecurityHeaders(
  headers: Headers | Record<string, string>,
  opts: { supabaseOrigin: string; csp: CspPhase },
): string[] {
  const h = lowerMap(headers);
  const problems: string[] = [];

  for (const [name, want] of FIVE) {
    const got = h.get(name.toLowerCase());
    if (got === undefined) problems.push(`${name}: missing, expected ${q(want)}`);
    else if (got !== want) problems.push(`${name}: got ${q(got)}, expected ${q(want)}`);
  }

  const key = opts.csp === "enforced" ? ENFORCED : REPORT_ONLY;
  const other = opts.csp === "enforced" ? REPORT_ONLY : ENFORCED;
  const value = h.get(key.toLowerCase());
  const otherSet = h.has(other.toLowerCase());
  if (value === undefined) {
    problems.push(otherSet ? `${key}: missing (${other} is set instead)` : `${key}: missing`);
    return problems;
  }
  if (otherSet) problems.push(`${other}: must not be set alongside ${key}`);

  const policy = parsePolicy(value);
  const exactNames = new Set(EXACT.map(([n]) => n));
  for (const [dir, want] of EXACT) {
    const got = policy.get(dir);
    if (got === undefined) problems.push(`${key}: ${dir} is missing, expected ${q(want)}`);
    else if (got.join(" ") !== want) problems.push(`${key}: ${dir} is ${q(got.join(" "))}, expected ${q(want)}`);
  }

  const connect = policy.get("connect-src");
  const connectWant = `'self' ${opts.supabaseOrigin}`;
  if (connect === undefined) {
    problems.push(`${key}: connect-src is missing, expected ${q(connectWant)}`);
  } else {
    if (!connect.includes("'self'")) problems.push(`${key}: connect-src is missing ${q("'self'")}`);
    if (!connect.includes(opts.supabaseOrigin)) problems.push(`${key}: connect-src is missing ${q(opts.supabaseOrigin)}`);
    for (const src of connect) {
      if (src === "'self'" || src === opts.supabaseOrigin || SUPABASE_HOST.test(src) || BUCKETS.includes(src)) continue;
      problems.push(`${key}: connect-src allows ${q(src)}`);
    }
  }

  for (const [dir, sources] of policy) {
    if (exactNames.has(dir) || dir === "connect-src") continue;
    for (const src of sources) if (forbiddenAnywhere(src)) problems.push(`${key}: ${dir} allows ${q(src)}`);
  }
  return problems;
}
