// Security headers and CSP checker: spec 00c FR-6.4 (AC-3 "planted header sets … refused by the
// pure checker in the guards project on every PR"), Test strategy "FR-5 and FR-6", plan step 6a.
// Project `guards`: Node only, no browser, no network. Tester-owned.
//
// Interface fixed here for web/e2e/smoke/headers.ts (written in 6c):
//   checkSecurityHeaders(headers, { supabaseOrigin, csp }): string[]
//     headers: a fetch `Headers` or a plain { name: value } record; names match in any case.
//     csp: "enforced" (expects Content-Security-Policy) or "report-only" (expects
//       Content-Security-Policy-Report-Only).
//     Returns [] when everything holds, else one line per problem, in this order:
//       1. the five headers, in FR-6.4's order, each exactly one of
//            `<Name>: missing, expected "<value>"`
//            `<Name>: got "<actual>", expected "<value>"`
//          (<Name> is FR-6.4's spelling; quoted values are JSON strings);
//       2. the CSP header for the phase (<Key> is the expected key, <Other> the other one):
//            `<Key>: missing`                                   neither header is present
//            `<Key>: missing (<Other> is set instead)`          only the other header is present
//            `<Other>: must not be set alongside <Key>`         both are present (then <Key> is checked)
//       3. then, for <Key>'s value, one line per directive problem:
//            exact directives (default-src, object-src, base-uri, frame-ancestors 'none';
//            script-src, style-src 'self'):
//              `<Key>: <directive> is missing, expected "<value>"`
//              `<Key>: <directive> is "<actual>", expected "<value>"`
//            connect-src: `<Key>: connect-src is missing "'self'"` and/or
//              `<Key>: connect-src is missing "<supabaseOrigin>"`, plus one
//              `<Key>: connect-src allows "<source>"` for every source that is not 'self',
//              supabaseOrigin or https://<20 lower-case letters>.supabase.co;
//            every other directive: one `<Key>: <directive> allows "<source>"` for each
//              'unsafe-inline', 'unsafe-eval', http:, https: or any source containing *.
//     The five values are hard-coded in headers.ts (it never reads vercel.json), and headers.ts
//     imports nothing from helpers/ or fixtures/ (smoke stays self-contained).
//   web/e2e/smoke/csp-listener.ts (the listener smoke and, from 7a, csp and auth.setup install):
//     imports nothing from helpers/ or fixtures/.
//
// The module is loaded with a computed-path dynamic import, so that before 6c this file still
// typechecks and each case fails on its own ("Cannot find module").
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

type CspPhase = "enforced" | "report-only";
type Check = (headers: Headers | Record<string, string>, opts: { supabaseOrigin: string; csp: CspPhase }) => string[];

const MODULE = "../smoke/headers.ts";
async function checker(): Promise<Check> {
  const mod = (await import(MODULE)) as { checkSecurityHeaders: Check };
  return mod.checkSecurityHeaders;
}

const e2eDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VERCEL_JSON = path.resolve(e2eDir, "..", "vercel.json");

const ENFORCED = "Content-Security-Policy";
const REPORT_ONLY = "Content-Security-Policy-Report-Only";
const STAGING_ORIGIN = "https://texcenwknwziuqgunmzr.supabase.co";
/** Made-up ref for the planted sets. */
const ORIGIN = "https://abcdefghijklmnopqrst.supabase.co";

const FIVE: ReadonlyArray<readonly [string, string]> = [
  ["X-Content-Type-Options", "nosniff"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["X-Frame-Options", "DENY"],
  ["Strict-Transport-Security", "max-age=63072000; includeSubDomains"],
  ["Permissions-Policy", "camera=(), microphone=(), geolocation=()"],
];
const WRONG: Record<string, string> = {
  "X-Content-Type-Options": "sniff",
  "Referrer-Policy": "unsafe-url",
  "X-Frame-Options": "SAMEORIGIN",
  "Strict-Transport-Security": "max-age=300",
  "Permissions-Policy": "camera=*",
};

/** FR-6.1's policy, directives in FR-6.1's order, with the given Supabase origin. */
const policy = (origin: string) =>
  `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' ${origin}; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'`;
const POLICY = policy(ORIGIN);

/** Replaces (or, with null, removes) one directive of a policy. */
function withDirective(p: string, name: string, value: string | null): string {
  const parts = p.split(";").map((s) => s.trim());
  const i = parts.findIndex((s) => s.split(/\s+/)[0] === name);
  if (i < 0) throw new Error(`test setup: ${name} not in the policy`);
  if (value === null) parts.splice(i, 1);
  else parts[i] = `${name} ${value}`;
  return parts.join("; ");
}

function good(cspKey: string = ENFORCED, cspValue: string = POLICY): Record<string, string> {
  return { ...Object.fromEntries(FIVE), [cspKey]: cspValue };
}

const run = async (headers: Headers | Record<string, string>, csp: CspPhase = "enforced", supabaseOrigin = ORIGIN) =>
  (await checker())(headers, { supabaseOrigin, csp });

test.describe("checkSecurityHeaders: passing sets", () => {
  test("the passing set copied from web/vercel.json (the five headers and its one CSP, phase from its key) returns []", async () => {
    const config = JSON.parse(readFileSync(VERCEL_JSON, "utf8")) as { headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }> };
    const block = (config.headers ?? []).find((b) => b.source === "/(.*)");
    const entries = block?.headers ?? [];
    const cspEntries = entries.filter((h) => [ENFORCED, REPORT_ONLY].includes(h.key));
    expect.soft(cspEntries.map((h) => h.key), "web/vercel.json has exactly one CSP header to copy").toHaveLength(1);
    const copied = Object.fromEntries(entries.map((h) => [h.key, h.value]));
    const phase: CspPhase = cspEntries[0]?.key === REPORT_ONLY ? "report-only" : "enforced";
    expect(await run(copied, phase, STAGING_ORIGIN)).toEqual([]);
  });

  test("the FR-6.1 set returns [] under either phase, with the CSP under that phase's key", async () => {
    expect(await run(good(ENFORCED), "enforced")).toEqual([]);
    expect(await run(good(REPORT_ONLY), "report-only")).toEqual([]);
  });

  test("header names match in any case (lower, upper, and a fetch Headers object)", async () => {
    const set = good();
    const lower = Object.fromEntries(Object.entries(set).map(([k, v]) => [k.toLowerCase(), v]));
    const upper = Object.fromEntries(Object.entries(set).map(([k, v]) => [k.toUpperCase(), v]));
    expect(await run(lower)).toEqual([]);
    expect(await run(upper)).toEqual([]);
    expect(await run(new Headers(set))).toEqual([]);
  });

  test("connect-src may also list another https://<20 letters>.supabase.co host", async () => {
    const p = withDirective(POLICY, "connect-src", `'self' ${ORIGIN} https://zyxwvutsrqponmlkjihg.supabase.co`);
    expect(await run(good(ENFORCED, p))).toEqual([]);
  });
  test("16: connect-src may also list the two buckets, by their exact names", async () => {
    const p = withDirective(POLICY, "connect-src", `'self' ${ORIGIN} https://pulsebay-cc-files.s3.ap-south-1.amazonaws.com https://pulsebay-cc-files-test.s3.ap-south-1.amazonaws.com`);
    expect(await run(good(ENFORCED, p))).toEqual([]);
  });
});

test.describe("checkSecurityHeaders: planted sets, each refused with exactly one line", () => {
  for (const [name, value] of FIVE) {
    test(`${name} missing`, async () => {
      const set = good();
      delete set[name];
      expect(await run(set)).toEqual([`${name}: missing, expected ${JSON.stringify(value)}`]);
    });
    test(`${name} with a wrong value`, async () => {
      const set = { ...good(), [name]: WRONG[name] };
      expect(await run(set)).toEqual([`${name}: got ${JSON.stringify(WRONG[name])}, expected ${JSON.stringify(value)}`]);
    });
  }

  const directivePlants: Array<{ name: string; policy: string; line: string }> = [
    { name: "'unsafe-inline' in script-src", policy: withDirective(POLICY, "script-src", "'self' 'unsafe-inline'"), line: `${ENFORCED}: script-src is "'self' 'unsafe-inline'", expected "'self'"` },
    { name: "'unsafe-eval' in script-src", policy: withDirective(POLICY, "script-src", "'self' 'unsafe-eval'"), line: `${ENFORCED}: script-src is "'self' 'unsafe-eval'", expected "'self'"` },
    { name: "* in connect-src", policy: withDirective(POLICY, "connect-src", `'self' ${ORIGIN} *`), line: `${ENFORCED}: connect-src allows "*"` },
    { name: "https: in connect-src", policy: withDirective(POLICY, "connect-src", `'self' ${ORIGIN} https:`), line: `${ENFORCED}: connect-src allows "https:"` },
    { name: "http://127.0.0.1:54321 in connect-src", policy: withDirective(POLICY, "connect-src", `'self' ${ORIGIN} http://127.0.0.1:54321`), line: `${ENFORCED}: connect-src allows "http://127.0.0.1:54321"` },
    { name: "https://evil.example.test in connect-src", policy: withDirective(POLICY, "connect-src", `'self' ${ORIGIN} https://evil.example.test`), line: `${ENFORCED}: connect-src allows "https://evil.example.test"` },
    { name: "another bucket in connect-src", policy: withDirective(POLICY, "connect-src", `'self' ${ORIGIN} https://pulsebay-cc-files-x.s3.ap-south-1.amazonaws.com`), line: `${ENFORCED}: connect-src allows "https://pulsebay-cc-files-x.s3.ap-south-1.amazonaws.com"` },
    { name: "a 19-letter supabase.co host in connect-src", policy: withDirective(POLICY, "connect-src", `'self' ${ORIGIN} https://abcdefghijklmnopqrs.supabase.co`), line: `${ENFORCED}: connect-src allows "https://abcdefghijklmnopqrs.supabase.co"` },
    { name: "the app's Supabase origin missing from connect-src", policy: withDirective(POLICY, "connect-src", "'self'"), line: `${ENFORCED}: connect-src is missing "${ORIGIN}"` },
    { name: "'self' missing from connect-src", policy: withDirective(POLICY, "connect-src", ORIGIN), line: `${ENFORCED}: connect-src is missing "'self'"` },
    { name: "default-src 'self'", policy: withDirective(POLICY, "default-src", "'self'"), line: `${ENFORCED}: default-src is "'self'", expected "'none'"` },
    { name: "object-src missing", policy: withDirective(POLICY, "object-src", null), line: `${ENFORCED}: object-src is missing, expected "'none'"` },
    { name: "base-uri missing", policy: withDirective(POLICY, "base-uri", null), line: `${ENFORCED}: base-uri is missing, expected "'none'"` },
    { name: "frame-ancestors missing", policy: withDirective(POLICY, "frame-ancestors", null), line: `${ENFORCED}: frame-ancestors is missing, expected "'none'"` },
    { name: "https: in img-src (no scheme source anywhere)", policy: withDirective(POLICY, "img-src", "'self' data: https:"), line: `${ENFORCED}: img-src allows "https:"` },
  ];
  for (const plant of directivePlants) {
    test(plant.name, async () => {
      expect(await run(good(ENFORCED, plant.policy))).toEqual([plant.line]);
    });
  }

  test("report-only present when enforced is expected", async () => {
    expect(await run(good(REPORT_ONLY), "enforced")).toEqual([`${ENFORCED}: missing (${REPORT_ONLY} is set instead)`]);
  });

  test("enforced present when report-only is expected", async () => {
    expect(await run(good(ENFORCED), "report-only")).toEqual([`${REPORT_ONLY}: missing (${ENFORCED} is set instead)`]);
  });

  test("both CSP headers present", async () => {
    const both = { ...good(ENFORCED), [REPORT_ONLY]: POLICY };
    expect(await run(both, "enforced")).toEqual([`${REPORT_ONLY}: must not be set alongside ${ENFORCED}`]);
    expect(await run(both, "report-only")).toEqual([`${ENFORCED}: must not be set alongside ${REPORT_ONLY}`]);
  });

  test("no CSP header at all", async () => {
    const none = Object.fromEntries(FIVE);
    expect(await run(none, "enforced")).toEqual([`${ENFORCED}: missing`]);
    expect(await run(none, "report-only")).toEqual([`${REPORT_ONLY}: missing`]);
  });
});

// Step 7.0a (verifier 6b's unplanted FR-6.4 cases; orchestrator 6b follow-up). Characterization:
// they pass against today's checker and pin what FR-6.4 already requires.
test.describe("checkSecurityHeaders: characterization (passes today), FR-6.4 cases 6b left unplanted, each refused with exactly one line", () => {
  const plants: Array<{ name: string; policy: string; line: string }> = [
    { name: "a wrong style-src ('self' plus another host)", policy: withDirective(POLICY, "style-src", "'self' https://cdn.example.test"), line: `${ENFORCED}: style-src is "'self' https://cdn.example.test", expected "'self'"` },
    { name: "an http: scheme source (in font-src)", policy: withDirective(POLICY, "font-src", "'self' http:"), line: `${ENFORCED}: font-src allows "http:"` },
    { name: "'unsafe-inline' outside script-src (in img-src)", policy: withDirective(POLICY, "img-src", "'self' data: 'unsafe-inline'"), line: `${ENFORCED}: img-src allows "'unsafe-inline'"` },
  ];
  for (const plant of plants) {
    test(plant.name, async () => {
      expect(await run(good(ENFORCED, plant.policy))).toEqual([plant.line]);
    });
  }
});

test.describe("checkSecurityHeaders: a response with no security headers (vite preview; plan 6e's negative control)", () => {
  test("returns the five missing-header lines in order, then the CSP line", async () => {
    const expected = FIVE.map(([n, v]) => `${n}: missing, expected ${JSON.stringify(v)}`);
    expect(await run({ "content-type": "text/html" }, "enforced")).toEqual([...expected, `${ENFORCED}: missing`]);
    expect(await run(new Headers(), "report-only")).toEqual([...expected, `${REPORT_ONLY}: missing`]);
  });
});

test.describe("smoke stays self-contained (static reads)", () => {
  const importsOf = (rel: string) => {
    const text = readFileSync(path.join(e2eDir, rel), "utf8");
    return [...text.matchAll(/^\s*import\s[^;]*?from\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gm)].map((m) => m[1] ?? m[2] ?? m[3]);
  };
  const forbidden = (specs: string[]) => specs.filter((s) => /(^|\/)(helpers|fixtures)(\/|$)/.test(s));

  test("smoke/headers.ts imports nothing from helpers/ or fixtures/, nor node:fs, and its code never names vercel.json", () => {
    const text = readFileSync(path.join(e2eDir, "smoke", "headers.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split(/\r?\n/)
      .filter((l) => !l.trim().startsWith("//"))
      .join("\n");
    const specs = importsOf(path.join("smoke", "headers.ts"));
    expect(forbidden(specs)).toEqual([]);
    expect(specs.filter((s) => s === "fs" || s === "node:fs" || s === "fs/promises" || s === "node:fs/promises")).toEqual([]);
    expect(text.includes("vercel.json")).toBe(false);
  });

  test("smoke/csp-listener.ts imports nothing from helpers/ or fixtures/", () => {
    expect(forbidden(importsOf(path.join("smoke", "csp-listener.ts")))).toEqual([]);
  });

  test("characterization (passes today): smoke/smoke.spec.ts imports nothing from helpers/ or fixtures/", () => {
    expect(forbidden(importsOf(path.join("smoke", "smoke.spec.ts")))).toEqual([]);
  });
});
