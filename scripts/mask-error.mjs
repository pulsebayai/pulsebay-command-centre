#!/usr/bin/env node
// 00c FR-4 N3: masks hosted psql error text before it is written to <target>.error.txt.
// stdin to stdout. Never fails: exit 0 always, and on any internal error (including a failed
// read of stdin) it prints only "<error text withheld>". Node built-ins only.
//
// Usage (the regression workflow's parity step, from the repo root):
//   node scripts/mask-error.mjs < "$tmp.err" > web/test-results/parity/<target>.error.txt
//
// Rules, in this order (over-masking is accepted; leaking is not):
//   1. URLs postgres://, postgresql://, http:// and https:// → <url removed>;
//   2. libpq key=value strings: password= (and sslpassword=) value, bare or single-quoted
//      → <removed>; host= value → <host>; hostaddr= value → <ip>;
//   3. parity_reader.<20 lowercase letters or digits> → parity_reader.<ref>;
//   4. host names ending .supabase.co, .supabase.com or .amazonaws.com, and any
//      server at "<…>" quoted host → <host>;
//   5. IPv6 (hex groups joined by ":" that contain "::" or have exactly 8 groups, including the
//      IPv4-mapped ::ffff:a.b.c.d form and upper-case hex; brackets and a port are kept), then
//      IPv4 → <ip>. Clock times such as 20:30:00 stay unchanged;
//   6. a remaining 20-character lowercase token at the start of a line or after a space, a
//      quote, ".", "@" and similar separators → <ref>.
//
// Test-only interface: `maskError(text)` returns the masked string, and "<error text withheld>"
// for a non-string. Importing the module runs nothing; stdin is read only when run as a script.
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

const WITHHELD = "<error text withheld>";

const URL_RE = /\b(?:postgres(?:ql)?|https?):\/\/\S*/gi;
const PASSWORD_RE = /\b(ssl)?password(\s*=\s*)(?:'(?:[^'\\]|\\.)*'?|\S*)/gi;
const HOSTADDR_RE = /\bhostaddr\s*=\s*(?:'[^']*'?|\S*)/gi;
const HOST_KV_RE = /\bhost\s*=\s*(?:'[^']*'?|\S*)/gi;
const PARITY_REF_RE = /\bparity_reader\.[a-z0-9]{20}(?![a-z0-9])/gi;
const SERVER_AT_RE = /\bserver at "[^"\n]*"/gi;
const HOST_RE = /[\w.-]*\.(?:supabase\.com|supabase\.co|amazonaws\.com)(?![\w-])/gi;
// A candidate IPv6 run: hex digits, colons and dots, not glued to a word on either side.
const IPV6_CANDIDATE_RE = /(?<![\w:.])[0-9a-f:.]*:[0-9a-f:.]*(?![\w:])/gi;
const IPV4_RE = /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?!\w|\.\d)/g;
const REF_RE = /(^|[\s.@"'`=/(\[:,])[a-z0-9]{20}(?![A-Za-z0-9_])/gm;

/** True when `s` is an IPv6 address by FR-4 N3's rule: contains "::" or has exactly 8 groups. */
function isIpv6(candidate) {
  let s = candidate.replace(/\.+$/, "");
  if (!/[0-9a-f]/i.test(s)) return false;
  // An embedded IPv4 tail (::ffff:192.0.2.1) counts as two groups.
  s = s.replace(/(?:^|(?<=:))(?:\d{1,3}\.){3}\d{1,3}$/, "0:0");
  if (s.includes(".")) return false;
  const groups = s.split(":");
  if (s.includes("::")) {
    if (s.indexOf("::") !== s.lastIndexOf("::")) return false;
    const filled = groups.filter((g) => g !== "");
    return filled.length <= 7 && filled.every((g) => /^[0-9a-f]{1,4}$/i.test(g));
  }
  return groups.length === 8 && groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g));
}

function maskIpv6(text) {
  return text.replace(IPV6_CANDIDATE_RE, (m) => {
    const trail = /\.+$/.exec(m)?.[0] ?? "";
    return isIpv6(m) ? `<ip>${trail}` : m;
  });
}

/** Masks hosts, IPs, refs, URLs and passwords in `text`. A non-string gives "<error text withheld>". */
export function maskError(text) {
  if (typeof text !== "string") return WITHHELD;
  try {
    let s = text;
    s = s.replace(URL_RE, "<url removed>");
    s = s.replace(PASSWORD_RE, (_m, ssl) => `${ssl ?? ""}password=<removed>`);
    s = s.replace(HOSTADDR_RE, "hostaddr=<ip>");
    s = s.replace(HOST_KV_RE, "host=<host>");
    s = s.replace(PARITY_REF_RE, "parity_reader.<ref>");
    s = s.replace(SERVER_AT_RE, 'server at "<host>"');
    s = s.replace(HOST_RE, "<host>");
    s = maskIpv6(s);
    s = s.replace(IPV4_RE, "<ip>");
    s = s.replace(REF_RE, "$1<ref>");
    return s;
  } catch {
    return WITHHELD;
  }
}

function runCli() {
  let done = false;
  const finish = (out) => {
    if (done) return;
    done = true;
    try {
      process.stdout.write(out);
    } catch {
      // Nothing more can be said safely.
    }
    process.exitCode = 0;
  };
  const chunks = [];
  try {
    process.stdin.on("data", (c) => chunks.push(typeof c === "string" ? Buffer.from(c) : c));
    process.stdin.on("end", () => {
      let out;
      try {
        out = maskError(Buffer.concat(chunks).toString("utf8"));
      } catch {
        out = WITHHELD;
      }
      finish(out);
    });
    process.stdin.on("error", () => finish(`${WITHHELD}\n`));
  } catch {
    finish(`${WITHHELD}\n`);
  }
}

function isEntry() {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isEntry()) {
  process.on("uncaughtException", () => {
    try { process.stdout.write(`${WITHHELD}\n`); } catch { /* nothing */ }
    process.exit(0);
  });
  runCli();
}
