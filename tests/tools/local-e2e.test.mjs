// 00c AC-6 / FR-8: scripts/local-e2e.sh and `npm run test:e2e:local`, the whole e2e suite on the
// workstation in one command, against a throwaway local Supabase stack started from a scratch
// copy of supabase/ (never touching supabase/.temp, which pins dev's service versions).
//
// Two kinds of case:
//   - static: read the script text (comments left out) and web/package.json;
//   - stubbed runs (hermetic): copy the script into a temp tree with scripts/,
//     supabase/config.toml, supabase/.temp/project-ref (made-up ref) and web/, put stub docker,
//     supabase and npm first on PATH, set TMPDIR to a temp folder, and run
//     `bash <tree>/scripts/local-e2e.sh` from an unrelated folder. This needs the script to find
//     the root from its own path (gap 5). The stubs log every call to $STUB_LOG.
// The real proof is Proof L1 on the workstation (verifier, step 3d).
//
// Red before step 3c: scripts/local-e2e.sh does not exist (each static and stubbed case reads or
// copies it inside the case: ENOENT), and web/package.json has no test:e2e:local.
// Made-up values only: the ref abcdefghijklmnopqrst, canary key strings.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const SCRIPT = join(REPO, "scripts", "local-e2e.sh");
const T = { timeout: 15_000 };

const REF = "abcdefghijklmnopqrst";
const API_URL = "http://127.0.0.1:54321";
const ANON = "anon-canary-0000000000";
const SERVICE = "service-canary-0000000000";
// Step 3d F2: what the real `supabase start` prints (its status, keys included). Made-up canaries.
const START_SECRET = "secret-key-canary-0000000000";
const START_PUBLISHABLE = "publishable-key-canary-0000000000";
const START_JWT_SECRET = "jwt-secret-canary-0000000000";
const START_CANARIES = { ANON_KEY: ANON, SERVICE_ROLE_KEY: SERVICE, SECRET_KEY: START_SECRET, PUBLISHABLE_KEY: START_PUBLISHABLE, JWT_SECRET: START_JWT_SECRET };
const CI_X = "studio,imgproxy,storage-api,realtime,logflare,vector,supavisor,postgres-meta";

const temps = [];
const groups = [];
after(() => {
  for (const pid of groups) { try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ } }
  for (const t of temps) rmSync(t, { recursive: true, force: true });
});
const scratch = (p = "local-e2e-") => {
  const d = mkdtempSync(join(tmpdir(), p));
  temps.push(d);
  return d;
};

// ---------- static ----------

// The script's lines with comments left out (whole-line comments and trailing " # …" comments
// outside quotes; the shebang is kept as line 1's text but never matched as a command).
function code() {
  const text = readFileSync(SCRIPT, "utf8");
  return text.split("\n").map((line, i) => {
    if (i === 0 && line.startsWith("#!")) return "";
    if (line.trim().startsWith("#")) return "";
    let out = "";
    let q = null;
    for (let j = 0; j < line.length; j++) {
      const c = line[j];
      if (q) { if (c === q) q = null; out += c; continue; }
      if (c === "'" || c === '"') { q = c; out += c; continue; }
      if (c === "#" && (j === 0 || /\s/.test(line[j - 1]))) break;
      out += c;
    }
    return out;
  });
}

// `supabase` in command position: start of a line, or after ; & | ( $( or a shell keyword, with
// optional VAR=value prefixes. Not `.../supabase`, `supabase/`, `supabase_…` or an argument.
const SUPABASE_CALL = /(?:^|[;&|(]|\$\(|\b(?:then|do|else|if|while|until|!|exec|time)\s)\s*(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*supabase(?=\s|$)/;
const supabaseCalls = () => code().filter((l) => SUPABASE_CALL.test(l));

// Lines that name supabase/.temp (directly, or through a variable assigned from it) for anything
// other than a read-only use: the checksum reads, file tests, find or ls, a message, or the copy
// exclusion.
function tempNamer(lines) {
  const vars = new Set();
  for (const l of lines) {
    const m = l.match(/^\s*(?:local\s+|readonly\s+|declare\s+\S*\s*)?([A-Za-z_][A-Za-z0-9_]*)=.*\.temp\b/);
    if (m) vars.add(m[1]);
  }
  return (l) => /\.temp\b/.test(l) || [...vars].some((v) => new RegExp(`\\$\\{?${v}\\b`).test(l));
}
function tempViolations(lines) {
  const names = tempNamer(lines);
  const WRITE = /(?:^|[\s;&|(])(?:rm|mv|cp|touch|mkdir|ln|chmod|chown|truncate|tee|install|dd)\s|>\s*\S|sed\s+-i|--workdir/;
  const ok = (l) => {
    if (/^\s*(?:local\s+|readonly\s+|declare\s+\S*\s*)?[A-Za-z_][A-Za-z0-9_]*=/.test(l) && !WRITE.test(l.replace(/^[^=]*=/, ""))) return true;
    if (/--exclude/.test(l)) return true;
    if (WRITE.test(l.replace(/>\s*\/dev\/null|2>&1|>&2/g, ""))) return false;
    return /sha256sum|\[\[?\s+-[defrs]\s|\btest\s+-[defrs]\s|\bfind\s|\bls\s|^\s*(?:echo|printf)\s/.test(l);
  };
  return lines.filter((l) => names(l) && !ok(l));
}

describe("local-e2e: static", () => {
  test("runs under set -euo pipefail", T, () => {
    assert.ok(code().some((l) => /^\s*set\s+-euo\s+pipefail\s*$/.test(l)), "no `set -euo pipefail` line");
  });

  test("never turns on xtrace (set -x would print the keys)", T, () => {
    const bad = code().filter((l) => /\bset\s+-[a-z]*x|\bset\s+-o\s+xtrace|bash\s+-x/.test(l));
    assert.deepEqual(bad, []);
  });

  test("finds the repo root from its own path, never from git or the current folder", T, () => {
    const lines = code();
    assert.ok(lines.some((l) => /dirname\s+"?\$(?:0|\{BASH_SOURCE\[0\]\})"?/.test(l)), "no root from dirname \"$0\" (or ${BASH_SOURCE[0]})");
    assert.deepEqual(lines.filter((l) => /git\s+rev-parse|\$PWD|\$\(pwd\)\/supabase/.test(l)), []);
  });

  test("the trap covers EXIT, INT and TERM, and the stop is `supabase --workdir \"$scratch\" stop --no-backup`", T, () => {
    const lines = code();
    const signals = new Set();
    for (const l of lines) {
      const m = l.match(/^\s*trap\s+(?:'[^']*'|"[^"]*"|\S+)\s+(.+)$/);
      if (m) for (const s of m[1].trim().split(/\s+/)) signals.add(s.replace(/^SIG/, ""));
    }
    for (const s of ["EXIT", "INT", "TERM"]) assert.ok(signals.has(s), `no trap on ${s} (found: ${[...signals].join(", ") || "none"})`);
    assert.ok(lines.some((l) => l.includes('supabase --workdir "$scratch" stop --no-backup')), 'no `supabase --workdir "$scratch" stop --no-backup`');
  });

  test("every supabase call except the version check carries --workdir \"$scratch\" (start, db reset, status and stop among them)", T, () => {
    const calls = supabaseCalls();
    const bad = calls.filter((l) => !/supabase\s+--version\b/.test(l) && !/supabase\s+--workdir\s+"\$scratch"\s/.test(l));
    assert.deepEqual(bad, [], "supabase calls without --workdir \"$scratch\"");
    for (const sub of [/\sstart\s/, /\sdb\s+reset\s+--local\b/, /\sstatus\s+-o\s+json\b/, /\sstop\s+--no-backup\b/]) {
      assert.ok(calls.some((l) => sub.test(l + " ")), `no supabase call matching ${sub}`);
    }
  });

  test("the start's -x list equals ci.yml's", T, () => {
    const ci = readFileSync(join(REPO, ".github", "workflows", "ci.yml"), "utf8");
    const ciLists = [...new Set([...ci.matchAll(/supabase start -x (\S+)/g)].map((m) => m[1]))];
    assert.deepEqual(ciLists, [CI_X], "ci.yml's start list changed: update CI_X with it");
    const starts = supabaseCalls().filter((l) => /\sstart\s/.test(l));
    assert.ok(starts.length > 0, "no supabase start");
    for (const l of starts) {
      const m = l.match(/\s-x\s+(\S+)/);
      assert.ok(m, `start without -x: ${l}`);
      assert.deepEqual(m[1].replace(/["']/g, "").split(",").sort(), CI_X.split(",").sort(), l);
    }
  });

  // A message line (echo or printf with no redirect into a file) may name supabase/.temp, so the
  // checksum blocks can be labelled; any write redirect on it still fails.
  test("supabase/.temp is named only in the checksum reads, read-only tests, messages and the copy exclusion", T, () => {
    const lines = code();
    assert.deepEqual(tempViolations(lines), []);
    const names = tempNamer(lines);
    assert.ok(lines.some((l) => names(l) && /sha256sum/.test(l)), "no sha256sum of supabase/.temp");
    assert.ok(lines.some((l) => /--exclude/.test(l) && /\.temp\b/.test(l)), "no copy exclusion of .temp");
  });

  test("self-check (passes today, not red proof): the .temp detector flags planted writes and allows reads and messages", T, () => {
    for (const planted of [
      'echo leaked > "$root/supabase/.temp/project-ref"',
      'rm -rf "$root/supabase/.temp"',
      'cp a.txt supabase/.temp/b.txt',
      'supabase --workdir "$root/supabase/.temp" start',
      'printf "x" >> "$temp_dir/project-ref"',
      'touch "$temp_dir/x"',
    ]) {
      assert.deepEqual(tempViolations(['temp_dir="$root/supabase/.temp"', planted]), [planted], planted);
    }
    const allowed = [
      'temp_dir="$root/supabase/.temp"',
      'find "$temp_dir" -type f -print0 | sort -z | xargs -0 -r sha256sum',
      'if [ -d "$temp_dir" ]; then',
      'echo "supabase/.temp checksums before:"',
      'echo "local-e2e: supabase/.temp checksums differ" >&2',
      'rsync -a --exclude .temp "$root/supabase" "$scratch/"',
    ];
    assert.deepEqual(tempViolations(allowed), []);
  });

  test("no key value is echoed (no echo or printf of a *_KEY variable)", T, () => {
    const bad = code().filter((l) => /\b(?:echo|printf)\b/.test(l) && /\$\{?[A-Z_]*KEY\b/.test(l));
    assert.deepEqual(bad, []);
  });

  test("web/package.json has test:e2e:local, and it runs scripts/local-e2e.sh", T, () => {
    const pkg = JSON.parse(readFileSync(join(REPO, "web", "package.json"), "utf8"));
    const s = pkg.scripts?.["test:e2e:local"];
    assert.equal(typeof s, "string", "web/package.json has no test:e2e:local script");
    assert.match(s, /(?:^|\s|\/)\.\.\/scripts\/local-e2e\.sh\b/);
  });
});

// ---------- stubbed runs ----------

const STUB_DOCKER = `#!/usr/bin/env bash
printf 'docker|%s\\n' "$*" >> "$STUB_LOG"
case "$1" in
  info) if [ "\${STUB_DOCKER_INFO:-ok}" != ok ]; then echo "Cannot connect to the Docker daemon (stub)" >&2; exit 1; fi; echo "Server Version: 27.0.0 (stub)";;
  ps)
    case " $* " in
      *" -a "*|*" --all "*) if [ -n "\${STUB_DOCKER_PS_ALL:-}" ]; then echo "$STUB_DOCKER_PS_ALL" | tr ',' '\\n'; fi;;
      *) if [ -n "\${STUB_DOCKER_PS:-}" ]; then echo "$STUB_DOCKER_PS"; fi;;
    esac;;
  volume) if [ "\${2:-}" = ls ] && [ -n "\${STUB_DOCKER_VOLUMES:-}" ]; then echo "$STUB_DOCKER_VOLUMES" | tr ',' '\\n'; fi;;
esac
exit 0
`;

const STUB_SUPABASE = `#!/usr/bin/env bash
wd=""; prev=""
for a in "$@"; do
  if [ "$prev" = "--workdir" ]; then wd="$a"; fi
  case "$a" in --workdir=*) wd="\${a#--workdir=}";; esac
  prev="$a"
done
printf 'supabase|%s|%s\\n' "$wd" "$*" >> "$STUB_LOG"
printf 'supabase-cwd|%s|%s\\n' "$PWD" "$*" >> "$STUB_LOG"
case " $* " in
  *" --version "*) echo "\${STUB_SUPABASE_VERSION:-3.5.0}"; exit 0;;
  *" start "*)
    echo "startcfg-begin|" >> "$STUB_LOG"
    if [ -f "$wd/supabase/config.toml" ]; then
      while IFS= read -r line || [ -n "$line" ]; do printf 'startcfg|%s\\n' "$line" >> "$STUB_LOG"; done < "$wd/supabase/config.toml"
    fi
    echo "startcfg-end|" >> "$STUB_LOG"
    if [ "\${STUB_START_KEYS:-}" = 1 ] || [ "\${STUB_START_FAIL:-}" = 1 ]; then
      echo "Started supabase local development setup. (stub)"
      echo '{"API_URL":"${API_URL}","ANON_KEY":"${ANON}","SERVICE_ROLE_KEY":"${SERVICE}","SECRET_KEY":"${START_SECRET}","PUBLISHABLE_KEY":"${START_PUBLISHABLE}","JWT_SECRET":"${START_JWT_SECRET}"}'
      echo "        anon key: ${ANON}"
      echo "service_role key: ${SERVICE}"
      echo "      Secret key: ${START_SECRET}"
      echo " Publishable key: ${START_PUBLISHABLE}"
      echo "      JWT secret: ${START_JWT_SECRET}"
      if [ "\${STUB_START_FAIL:-}" = 1 ]; then echo "failed to start: a service is unhealthy (stub)" >&2; exit 1; fi
      exit 0
    fi
    if [ -f "$wd/supabase/config.toml" ]; then echo "start-config|yes" >> "$STUB_LOG"; else echo "start-config|no" >> "$STUB_LOG"; fi
    if [ -e "$wd/supabase/.temp" ]; then echo "start-temp|yes" >> "$STUB_LOG"; else echo "start-temp|no" >> "$STUB_LOG"; fi
    if [ "\${STUB_LEAK:-}" = 1 ]; then echo "leakedrefleakedrefxx" > "$STUB_ROOT/supabase/.temp/project-ref"; fi
    echo "Started supabase local development setup. (stub)"; exit 0;;
  *" status "*)
    echo '{"API_URL":"${API_URL}","ANON_KEY":"${ANON}","SERVICE_ROLE_KEY":"${SERVICE}","PUBLISHABLE_KEY":"${START_PUBLISHABLE}","SECRET_KEY":"${START_SECRET}","DB_URL":"postgresql://postgres:postgres@127.0.0.1:54322/postgres"}'
    exit 0;;
esac
exit 0
`;

const STUB_NPM = `#!/usr/bin/env bash
anon=no; svc=no
if [ "\${VITE_SUPABASE_PUBLISHABLE_KEY:-}" = "${START_PUBLISHABLE}" ] || [ "\${E2E_ANON_KEY:-}" = "${START_PUBLISHABLE}" ]; then anon=yes; fi
if [ "\${E2E_SERVICE_ROLE_KEY:-}" = "${START_SECRET}" ]; then svc=yes; fi
printf 'npm|%s|%s|E2E_TARGET=%s|VITE_APP_ENV=%s|VITE_SUPABASE_URL=%s|E2E_SUPABASE_URL=%s|anon=%s|svc=%s\\n' \\
  "$PWD" "$*" "\${E2E_TARGET:-}" "\${VITE_APP_ENV:-}" "\${VITE_SUPABASE_URL:-}" "\${E2E_SUPABASE_URL:-}" "$anon" "$svc" >> "$STUB_LOG"
case " $* " in
  *" test:e2e "*)
    if [ "\${STUB_NPM_FAIL:-}" = 1 ]; then echo "1 failed (stub)" >&2; exit 1; fi
    if [ "\${STUB_NPM_HANG:-}" = 1 ]; then echo "STUB-NPM-STARTED"; exec sleep 30; fi
    echo "42 passed (stub)";;
esac
exit 0
`;

// The hermetic tree's config.toml: project_id plus more lines (7.0a), so "only the project_id line
// changes in the scratch copy" is checkable.
const TREE_CONFIG = 'project_id = "pulsebay-command-centre"\n\n[db]\nmajor_version = 17\n';

// A temp tree with the script, a stub bin folder, a TMPDIR and an unrelated working folder.
function tree() {
  const base = scratch();
  const root = join(base, "repo");
  mkdirSync(join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "supabase", ".temp"), { recursive: true });
  mkdirSync(join(root, "supabase", "migrations"), { recursive: true });
  mkdirSync(join(root, "web"), { recursive: true });
  copyFileSync(SCRIPT, join(root, "scripts", "local-e2e.sh"));
  writeFileSync(join(root, "supabase", "config.toml"), TREE_CONFIG);
  writeFileSync(join(root, "supabase", "migrations", "20260101000000_example.sql"), "select 1;\n");
  writeFileSync(join(root, "supabase", ".temp", "project-ref"), `${REF}\n`);
  writeFileSync(join(root, "web", "package.json"), '{ "name": "stub-web", "private": true }\n');
  const bin = join(base, "bin");
  mkdirSync(bin);
  for (const [name, body] of [["docker", STUB_DOCKER], ["supabase", STUB_SUPABASE], ["npm", STUB_NPM]]) {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  const tmp = join(base, "tmp");
  mkdirSync(tmp);
  const elsewhere = join(base, "elsewhere");
  mkdirSync(elsewhere);
  const log = join(base, "stub.log");
  writeFileSync(log, "");
  return { base, root, bin, tmp, elsewhere, log };
}

function envFor(t, extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(E2E_|VITE_|SUPABASE_|STUB_|GITHUB_|CI$)/.test(k)) continue;
    env[k] = v;
  }
  return { ...env, PATH: `${t.bin}:${process.env.PATH}`, TMPDIR: t.tmp, STUB_LOG: t.log, STUB_ROOT: t.root, ...extra };
}

function parseLog(t) {
  const rows = readFileSync(t.log, "utf8").split("\n").filter(Boolean).map((l) => l.split("|"));
  const supabase = rows.filter((r) => r[0] === "supabase").map(([, wd, args]) => ({ wd, args }));
  const npm = rows.filter((r) => r[0] === "npm").map(([, cwd, args, ...kv]) => ({ cwd, args, ...Object.fromEntries(kv.map((x) => x.split(/=(.*)/s).slice(0, 2))) }));
  const flags = Object.fromEntries(rows.filter((r) => r[0].startsWith("start-")).map((r) => [r[0], r[1]]));
  return { rows, supabase, npm, flags };
}

function runSync(t, extra = {}, args = []) {
  const r = spawnSync("bash", [join(t.root, "scripts", "local-e2e.sh"), ...args], { cwd: t.elsewhere, env: envFor(t, extra), encoding: "utf8", timeout: 12_000 });
  return { status: r.status, signal: r.signal, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr, error: r.error };
}

const sha = (s) => createHash("sha256").update(s).digest("hex");
const REF_SHA = sha(`${REF}\n`);
const count = (hay, needle) => hay.split(needle).length - 1;

function scratchOf(log) {
  const wds = [...new Set(log.supabase.filter((c) => !/--version/.test(c.args)).map((c) => c.wd))];
  assert.equal(wds.length, 1, `expected one scratch --workdir, got: ${JSON.stringify(wds)}`);
  return wds[0];
}

function assertCleanedUp(t, log) {
  const wd = scratchOf(log);
  assert.ok(log.supabase.some((c) => /\bstop\b/.test(c.args) && /--no-backup/.test(c.args)), "no supabase stop --no-backup");
  assert.equal(existsSync(wd), false, `the scratch folder ${wd} is still there`);
}

describe("local-e2e: stubbed runs", () => {
  test("happy path from an unrelated folder: exit 0; every supabase call's --workdir is the scratch folder; the scratch copy has config.toml and no .temp; checksums printed twice and equal; scratch gone", T, () => {
    const t = tree();
    const r = runSync(t, {}, ["--project=guards"]);
    assert.equal(r.status, 0, r.all);
    const log = parseLog(t);
    const wd = scratchOf(log);
    assert.ok(wd.startsWith(t.tmp + "/"), `--workdir ${wd} is not a mktemp folder under TMPDIR`);
    assert.ok(!wd.startsWith(t.root), `--workdir ${wd} is inside the repo`);
    for (const c of log.supabase) {
      if (/--version/.test(c.args)) continue;
      assert.equal(c.wd, wd, `supabase ${c.args}`);
    }
    for (const sub of [/\bstart\b/, /\bdb reset\b.*--local/, /\bstatus\b/, /\bstop\b.*--no-backup/]) {
      assert.ok(log.supabase.some((c) => sub.test(c.args)), `no supabase call matching ${sub}`);
    }
    assert.equal(log.flags["start-config"], "yes", "the scratch folder has no supabase/config.toml at start");
    assert.equal(log.flags["start-temp"], "no", "the scratch copy has supabase/.temp");
    assert.ok(count(r.all, REF_SHA) >= 2, `the .temp checksum ${REF_SHA} is not printed before and after:\n${r.all}`);
    assert.equal(readFileSync(join(t.root, "supabase", ".temp", "project-ref"), "utf8"), `${REF}\n`);
    assertCleanedUp(t, log);
  });

  test("happy path: builds with the local stack's URL and VITE_APP_ENV=dev, then runs test:e2e as local with the extra arguments; keys never printed", T, () => {
    const t = tree();
    const r = runSync(t, {}, ["--project=guards"]);
    assert.equal(r.status, 0, r.all);
    const { npm } = parseLog(t);
    const build = npm.find((c) => /\brun build\b/.test(c.args));
    const e2e = npm.find((c) => /\brun test:e2e\b/.test(c.args));
    assert.ok(build, `no npm run build:\n${JSON.stringify(npm)}`);
    assert.ok(e2e, `no npm run test:e2e:\n${JSON.stringify(npm)}`);
    assert.ok(npm.indexOf(build) < npm.indexOf(e2e), "build ran after test:e2e");
    assert.equal(build.cwd, join(t.root, "web"));
    assert.equal(build.VITE_SUPABASE_URL, API_URL);
    assert.equal(build.VITE_APP_ENV, "dev");
    assert.equal(build.anon, "yes", "VITE_SUPABASE_PUBLISHABLE_KEY is not the stack's publishable key");
    assert.equal(e2e.cwd, join(t.root, "web"));
    assert.equal(e2e.E2E_TARGET, "local");
    assert.equal(e2e.E2E_SUPABASE_URL, API_URL);
    assert.equal(e2e.svc, "yes", "E2E_SERVICE_ROLE_KEY is not the stack's secret key");
    assert.equal(e2e.anon, "yes", "E2E_ANON_KEY is not the stack's publishable key");
    assert.match(e2e.args, /test:e2e -- --project=guards$/);
    assert.deepEqual(printedCanaries(r.all), [], "key values printed");
    for (const name of ["E2E_SUPABASE_URL", "E2E_SERVICE_ROLE_KEY"]) assert.ok(r.all.includes(name), `the env var name ${name} is not printed`);
  });

  test("happy path: says at the end that web/dist now holds a local-stack build (after the e2e run's output)", T, () => {
    const t = tree();
    const r = runSync(t, {}, ["--project=guards"]);
    assert.equal(r.status, 0, r.all);
    const ran = r.out.indexOf("42 passed (stub)");
    assert.ok(ran >= 0, `the stub e2e output is missing:\n${r.out}`);
    assert.match(r.out.slice(ran), /web\/dist/, `no web/dist note after the e2e run:\n${r.out}`);
  });

  test("stub npm test:e2e fails: non-zero exit; stop --no-backup still called; scratch gone", T, () => {
    const t = tree();
    const r = runSync(t, { STUB_NPM_FAIL: "1" });
    assert.notEqual(r.status, 0, r.all);
    assertCleanedUp(t, parseLog(t));
  });

  test("SIGINT to the process group during the stub npm: non-zero exit; stop --no-backup still called; scratch gone", T, async () => {
    const t = tree();
    const child = spawn("bash", [join(t.root, "scripts", "local-e2e.sh")], { cwd: t.elsewhere, env: envFor(t, { STUB_NPM_HANG: "1" }), detached: true, stdio: ["ignore", "pipe", "pipe"] });
    groups.push(child.pid);
    let all = "";
    let sent = false;
    const done = new Promise((resolve) => child.on("close", (status, signal) => resolve({ status, signal })));
    const onData = (d) => {
      all += String(d);
      if (!sent && all.includes("STUB-NPM-STARTED")) { sent = true; process.kill(-child.pid, "SIGINT"); }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    const { status, signal } = await done;
    assert.ok(sent, `the stub npm never started:\n${all}`);
    assert.ok(status !== 0 || signal !== null, `exit ${status}, signal ${signal}:\n${all}`);
    assertCleanedUp(t, parseLog(t));
  });

  test("a stub supabase start that writes into <root>/supabase/.temp (the planted leak): non-zero exit naming the checksum difference; stop called; scratch gone", T, () => {
    const t = tree();
    const r = runSync(t, { STUB_LEAK: "1" });
    assert.notEqual(r.status, 0, r.all);
    assert.match(r.all, /checksum/i);
    assert.match(r.all, /differ|changed|mismatch/i);
    assert.ok(r.all.includes(sha("leakedrefleakedrefxx\n")), `the changed checksum is not printed:\n${r.all}`);
    assertCleanedUp(t, parseLog(t));
  });

  for (const [name, extra] of [
    ["supabase --version prints 3.4.0", { STUB_SUPABASE_VERSION: "3.4.0" }],
    ["docker info fails", { STUB_DOCKER_INFO: "fail" }],
    ["docker ps lists supabase_db_pulsebay-command-centre", { STUB_DOCKER_PS: "supabase_db_pulsebay-command-centre" }],
  ]) {
    test(`${name}: refuses before any start (non-zero exit, no start, .temp untouched)`, T, () => {
      const t = tree();
      const r = runSync(t, extra);
      assert.notEqual(r.status, 0, r.all);
      const log = parseLog(t);
      assert.ok(log.rows.length > 0, "no stub was called at all");
      assert.deepEqual(log.supabase.filter((c) => /\bstart\b/.test(c.args)), [], "supabase start was called");
      assert.deepEqual(log.npm, [], "npm was called");
      assert.equal(readFileSync(join(t.root, "supabase", ".temp", "project-ref"), "utf8"), `${REF}\n`);
      assert.ok(r.err.length + r.out.length > 0, "no message");
    });
  }
});

// ---------- step 3d findings (tester, 2026-12-22) ----------
// F2 (FR-8 step 7, keys never printed): Proof L1 showed the real `supabase --workdir "$scratch"
// start` printing the stack's status, keys included, straight into the run's output. The stub
// start does the same when STUB_START_KEYS=1 (or STUB_START_FAIL=1, which then exits 1). No key
// value may reach stdout or stderr, on success or on a failed start; a failed start still exits
// non-zero, stops the stack and removes the scratch folder.
// Red before the fix: start's stdout passes straight through, so every canary is printed.
// Version check ([Likely] item): `npm run test:e2e:local` runs the script from web/, and the real
// CLI run with a project above its working folder writes supabase/.temp/cli-latest. The
// `supabase --version` call must run neither with a --workdir inside the repo nor, without one,
// from a folder inside the repo. Red before the fix: it runs from web/ with no --workdir.

function runSyncIn(t, cwd, extra = {}, args = []) {
  const r = spawnSync("bash", [join(t.root, "scripts", "local-e2e.sh"), ...args], { cwd, env: envFor(t, extra), encoding: "utf8", timeout: 12_000 });
  return { status: r.status, signal: r.signal, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr, error: r.error };
}

function printedCanaries(text) {
  return Object.entries(START_CANARIES).filter(([, v]) => text.includes(v)).map(([k]) => k);
}

describe("local-e2e: step 3d findings", () => {
  test("F2: a supabase start that prints the status with keys: exit 0, no key value (ANON_KEY, SERVICE_ROLE_KEY, SECRET_KEY, PUBLISHABLE_KEY, JWT_SECRET) in stdout or stderr; the keys still reach the build and the e2e run (separate red check)", T, () => {
    const t = tree();
    const r = runSync(t, { STUB_START_KEYS: "1" }, ["--project=guards"]);
    assert.equal(r.status, 0, r.all);
    assert.deepEqual(printedCanaries(r.out), [], "key values printed on stdout");
    assert.deepEqual(printedCanaries(r.err), [], "key values printed on stderr");
    const { npm } = parseLog(t);
    const build = npm.find((c) => /\brun build\b/.test(c.args));
    const e2e = npm.find((c) => /\brun test:e2e\b/.test(c.args));
    assert.ok(build && e2e, `build or test:e2e missing:\n${JSON.stringify(npm)}`);
    assert.equal(build.anon, "yes", "VITE_SUPABASE_PUBLISHABLE_KEY is not the stack's publishable key");
    assert.equal(e2e.svc, "yes", "E2E_SERVICE_ROLE_KEY is not the stack's secret key");
    assertCleanedUp(t, parseLog(t));
  });

  test("F2: a supabase start that prints the keys and then fails: non-zero exit, no key value in stdout or stderr (any start output shown is masked), no npm, stop --no-backup called, scratch gone (separate red check)", T, () => {
    const t = tree();
    const r = runSync(t, { STUB_START_FAIL: "1" });
    assert.notEqual(r.status, 0, r.all);
    assert.deepEqual(printedCanaries(r.out), [], "key values printed on stdout");
    assert.deepEqual(printedCanaries(r.err), [], "key values printed on stderr");
    const log = parseLog(t);
    assert.deepEqual(log.npm, [], "npm ran after a failed start");
    assertCleanedUp(t, log);
  });

  test("version check: run from web/ (as npm runs it), supabase --version runs with neither a --workdir nor a working folder inside the repo", T, () => {
    const t = tree();
    const r = runSyncIn(t, join(t.root, "web"));
    assert.equal(r.status, 0, r.all);
    const rows = readFileSync(t.log, "utf8").split("\n").filter(Boolean).map((l) => l.split("|"));
    const versions = rows.filter((x) => x[0] === "supabase" && /--version/.test(x[2]));
    const cwds = rows.filter((x) => x[0] === "supabase-cwd" && /--version/.test(x[2]));
    assert.equal(versions.length, 1, `expected one supabase --version call:\n${JSON.stringify(rows)}`);
    assert.equal(cwds.length, 1);
    const [, wd] = versions[0];
    const [, cwd] = cwds[0];
    const inRepo = (p) => p === t.root || p.startsWith(t.root + "/");
    if (wd) assert.ok(!inRepo(wd), `supabase --version ran with --workdir ${wd}, inside the repo`);
    else assert.ok(!inRepo(cwd), `supabase --version ran from ${cwd}, inside the repo, with no --workdir`);
    assert.equal(readFileSync(join(t.root, "supabase", ".temp", "project-ref"), "utf8"), `${REF}\n`);
  });
});

// ---------- step 7.0a: scratch project_id (tester, 2026-12-23; spec FR-8 steps 2(b) and 4a) ----------
// 6e found that the scratch stack shared its container and volume names with every other stack of
// this repo (`supabase_*_pulsebay-command-centre`), so the trap's `stop --no-backup` deleted a
// stopped stack's kept volumes. From 7.0c the script rewrites project_id in the scratch copy only
// to `pulsebay-cc-local-e2e`, and refuses (before anything is copied or started) if any container,
// running or stopped, or any volume already carries that name.
// The stub docker answers `ps -a` from STUB_DOCKER_PS_ALL and `volume ls` from STUB_DOCKER_VOLUMES
// (comma-separated, one name per line); plain `ps` still answers from STUB_DOCKER_PS only. The stub
// supabase copies <workdir>/supabase/config.toml into the log at every start (startcfg rows).
// Red before 7.0c:
//   - the scratch-config cases: start sees `project_id = "pulsebay-command-centre"`;
//   - the three refusal (b) cases: the script starts anyway (supabase start is called);
//   - static: the script never names pulsebay-cc-local-e2e, nor the scratch config.toml.
// Pass today and guard the change (characterization, not red proof): the repo config unchanged
// cases, the two "not refused" cases, the unchanged (a) message, and the root-config write detector
// with its self-check.

const SCRATCH_PROJECT = "pulsebay-cc-local-e2e";
const SCRATCH_ID_LINE = `project_id = "${SCRATCH_PROJECT}"`;
const CLEANUP = "docker ps -a --format '{{.Names}}' | grep -E '^supabase_.*_pulsebay-cc-local-e2e$' | xargs -r docker rm -f; docker volume ls --format '{{.Name}}' | grep -E '^supabase_.*_pulsebay-cc-local-e2e$' | xargs -r docker volume rm";
const refusalB = (name) =>
  `local-e2e: a scratch stack named ${SCRATCH_PROJECT} already exists (${name}). Another local-e2e run may be in progress; if none is, remove the leftovers with: ${CLEANUP}`;
const REFUSAL_A = "local-e2e: a local Supabase stack for this project is already running (supabase_db_pulsebay-command-centre). Stop it first; this script will not touch it.";

// The config.toml each start saw, in log order: [{ at, lines }], `at` being the index of the start's
// supabase row in log.rows.
function startConfigs(log) {
  const out = [];
  let cur = null;
  log.rows.forEach((r, i) => {
    if (r[0] === "startcfg-begin") {
      let at = -1;
      for (let j = i - 1; j >= 0; j--) if (log.rows[j][0] === "supabase") { at = j; break; }
      cur = { at, lines: [] };
    } else if (r[0] === "startcfg" && cur) cur.lines.push(r.slice(1).join("|"));
    else if (r[0] === "startcfg-end" && cur) { out.push(cur); cur = null; }
  });
  return out;
}

// Lines that write to the repo's supabase/config.toml: any line naming config.toml (or a variable
// assigned from a path naming it) that is not under $scratch, with a write command or redirect.
function rootConfigWrites(lines) {
  const vars = new Set();
  const scratchy = (l) => /\$\{?scratch\b/.test(l);
  for (const l of lines) {
    const m = l.match(/^\s*(?:local\s+|readonly\s+|declare\s+\S*\s*)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m && /config\.toml/.test(m[2]) && !scratchy(m[2])) vars.add(m[1]);
  }
  const names = (l) => (/config\.toml/.test(l) && !scratchy(l)) || [...vars].some((v) => new RegExp(`\\$\\{?${v}\\b`).test(l));
  const WRITE = /sed\s+(?:-[A-Za-z]*\s+)*-i|(?:^|[\s;&|(])(?:tee|cp|mv|rm|truncate|install|dd|perl\s+-[A-Za-z]*i)\s|>\s*\S/;
  return lines.filter((l) => names(l) && WRITE.test(l.replace(/>\s*\/dev\/null|2>&1|>&2/g, "")));
}

describe("local-e2e: 7.0a scratch project_id (static)", () => {
  test("the script names the scratch project pulsebay-cc-local-e2e (outside comments)", T, () => {
    assert.ok(code().some((l) => l.includes(SCRATCH_PROJECT)), "the script never names pulsebay-cc-local-e2e");
  });

  test("the project_id rewrite targets the scratch config.toml and comes before the supabase start", T, () => {
    const lines = code();
    const rewrite = lines.findIndex((l) => /\$\{?scratch\}?\/supabase\/config\.toml/.test(l));
    const start = lines.findIndex((l) => SUPABASE_CALL.test(l) && /\sstart\s/.test(l));
    assert.ok(rewrite >= 0, 'no line names "$scratch/supabase/config.toml"');
    assert.ok(start >= 0, "no supabase start");
    assert.ok(rewrite < start, `the scratch config.toml is first named on line ${rewrite + 1}, after the start on line ${start + 1}`);
  });

  test("characterization (passes today): no line writes to $root/supabase/config.toml (no sed -i, tee, cp, mv or > naming it)", T, () => {
    assert.deepEqual(rootConfigWrites(code()), []);
  });

  test("self-check (passes today, not red proof): the root-config write detector flags planted writes and allows scratch writes and reads", T, () => {
    for (const planted of [
      `sed -i 's/^project_id = .*/${SCRATCH_ID_LINE}/' "$root/supabase/config.toml"`,
      `echo '${SCRATCH_ID_LINE}' > "$root/supabase/config.toml"`,
      `printf '%s\\n' "$x" | tee "$root/supabase/config.toml"`,
      `cp "$tmpcfg" "$root/supabase/config.toml"`,
      `sed -i -e 's/a/b/' supabase/config.toml`,
    ]) {
      assert.deepEqual(rootConfigWrites([planted]), [planted], planted);
    }
    assert.deepEqual(rootConfigWrites(['cfg="$root/supabase/config.toml"', 'sed -i "s/a/b/" "$cfg"']), ['sed -i "s/a/b/" "$cfg"']);
    const allowed = [
      `sed -i 's/^project_id = .*/${SCRATCH_ID_LINE}/' "$scratch/supabase/config.toml"`,
      'cfg="$scratch/supabase/config.toml"',
      'sed -i "s/a/b/" "$cfg"',
      'grep -c "^project_id" "$scratch/supabase/config.toml"',
      'grep -q "^project_id" "$root/supabase/config.toml"',
    ];
    assert.deepEqual(rootConfigWrites(allowed), []);
  });

  test("characterization (passes today): the repo's supabase/config.toml still holds project_id = \"pulsebay-command-centre\" (CI and Sankar's checkout use it)", T, () => {
    const ids = readFileSync(join(REPO, "supabase", "config.toml"), "utf8").split("\n").filter((l) => /^project_id\b/.test(l));
    assert.deepEqual(ids, ['project_id = "pulsebay-command-centre"']);
  });
});

describe("local-e2e: 7.0a scratch project_id (stubbed runs)", () => {
  test("happy path: the config.toml start sees has exactly one project_id line, project_id = \"pulsebay-cc-local-e2e\", and every other line byte-identical to the tree's", T, () => {
    const t = tree();
    const r = runSync(t, {}, ["--project=guards"]);
    assert.equal(r.status, 0, r.all);
    const log = parseLog(t);
    const wd = scratchOf(log);
    assert.ok(wd.startsWith(t.tmp + "/"), `--workdir ${wd} is not a mktemp folder under TMPDIR`);
    const cfgs = startConfigs(log);
    assert.equal(cfgs.length, 1, `expected one start with a config copy, got ${cfgs.length}`);
    const { lines } = cfgs[0];
    const ids = lines.filter((l) => /^project_id/.test(l));
    assert.deepEqual(ids, [SCRATCH_ID_LINE], `start saw: ${JSON.stringify(ids)}`);
    const want = TREE_CONFIG.replace(/\n$/, "").split("\n");
    assert.equal(lines.length, want.length, `start saw ${lines.length} lines, the tree has ${want.length}:\n${JSON.stringify(lines)}`);
    want.forEach((w, i) => {
      if (/^project_id/.test(w)) return;
      assert.equal(lines[i], w, `line ${i + 1} differs`);
    });
  });

  test("characterization (passes today): after the run, <root>/supabase/config.toml is byte-identical (same sha256) and still holds project_id = \"pulsebay-command-centre\"", T, () => {
    const t = tree();
    const cfg = join(t.root, "supabase", "config.toml");
    const before = sha(readFileSync(cfg));
    const r = runSync(t, {}, ["--project=guards"]);
    assert.equal(r.status, 0, r.all);
    assert.equal(sha(readFileSync(cfg)), before, "the repo's config.toml changed");
    assert.ok(readFileSync(cfg, "utf8").split("\n").includes('project_id = "pulsebay-command-centre"'));
  });

  test("ordering: the config copy is taken at start (right after the start call), and no start ever saw pulsebay-command-centre", T, () => {
    const t = tree();
    const r = runSync(t, {}, ["--project=guards"]);
    assert.equal(r.status, 0, r.all);
    const log = parseLog(t);
    const starts = log.rows.map((row, i) => [row, i]).filter(([row]) => row[0] === "supabase" && /\bstart\b/.test(row[2]));
    const cfgs = startConfigs(log);
    assert.equal(cfgs.length, starts.length, `${starts.length} start call(s), ${cfgs.length} config copies`);
    cfgs.forEach((c, k) => assert.equal(c.at, starts[k][1], `config copy ${k + 1} is not taken at start ${k + 1}`));
    const seen = cfgs.flatMap((c) => c.lines).filter((l) => l.includes("pulsebay-command-centre"));
    assert.deepEqual(seen, [], "a start saw pulsebay-command-centre");
  });

  for (const [name, extra, first] of [
    ["a stopped container supabase_db_pulsebay-cc-local-e2e (docker ps -a)", { STUB_DOCKER_PS_ALL: "supabase_db_pulsebay-cc-local-e2e" }, "supabase_db_pulsebay-cc-local-e2e"],
    ["a kept volume supabase_db_pulsebay-cc-local-e2e (docker volume ls)", { STUB_DOCKER_VOLUMES: "supabase_db_pulsebay-cc-local-e2e" }, "supabase_db_pulsebay-cc-local-e2e"],
    ["a container supabase_kong_pulsebay-cc-local-e2e and a volume supabase_db_pulsebay-cc-local-e2e (containers named first)", { STUB_DOCKER_PS_ALL: "supabase_kong_pulsebay-cc-local-e2e", STUB_DOCKER_VOLUMES: "supabase_db_pulsebay-cc-local-e2e" }, "supabase_kong_pulsebay-cc-local-e2e"],
  ]) {
    test(`refusal (b), ${name}: refuses before anything is copied or started, naming ${first}, with the cleanup command (separate red check)`, T, () => {
      const t = tree();
      const r = runSync(t, extra);
      const log = parseLog(t);
      assert.deepEqual(log.supabase.filter((c) => /\bstart\b/.test(c.args)).map((c) => c.args), [], "the script started anyway: supabase start was called");
      assert.notEqual(r.status, 0, r.all);
      assert.deepEqual(log.supabase.filter((c) => /\bstop\b/.test(c.args)).map((c) => c.args), [], "supabase stop was called");
      assert.deepEqual(log.npm, [], "npm was called");
      assert.ok(r.err.includes(refusalB(first)), `stderr lacks the exact refusal:\n${refusalB(first)}\ngot:\n${r.err}`);
      assert.ok(r.err.includes("xargs -r docker rm -f") && r.err.includes("xargs -r docker volume rm"));
      assert.equal(readFileSync(join(t.root, "supabase", ".temp", "project-ref"), "utf8"), `${REF}\n`);
      assert.deepEqual(readdirSync(t.tmp), [], "a scratch folder was left in TMPDIR");
      assert.deepEqual(log.rows.filter((x) => x[0] === "docker" && /^(?:rm|volume rm)\b/.test(x[1])), [], "the script removed something itself");
    });
  }

  for (const [name, extra] of [
    ["a stopped (not running) container supabase_db_pulsebay-command-centre", { STUB_DOCKER_PS_ALL: "supabase_db_pulsebay-command-centre" }],
    ["kept volumes supabase_db_pulsebay-command-centre and supabase_edge_runtime_pulsebay-command-centre (the 6e situation)", { STUB_DOCKER_VOLUMES: "supabase_db_pulsebay-command-centre,supabase_edge_runtime_pulsebay-command-centre" }],
  ]) {
    test(`characterization (passes today), not refused: ${name}: exit 0, stop --no-backup once with the scratch --workdir, no docker rm or volume rm`, T, () => {
      const t = tree();
      const r = runSync(t, extra, ["--project=guards"]);
      assert.equal(r.status, 0, r.all);
      const log = parseLog(t);
      const wd = scratchOf(log);
      const stops = log.supabase.filter((c) => /\bstop\b/.test(c.args));
      assert.equal(stops.length, 1, `expected one stop, got ${JSON.stringify(stops)}`);
      assert.match(stops[0].args, /--no-backup/);
      assert.equal(stops[0].wd, wd);
      assert.ok(wd.startsWith(t.tmp + "/"), `stop's --workdir ${wd} is not the scratch folder`);
      assert.deepEqual(log.rows.filter((x) => x[0] === "docker" && /^(?:rm|volume rm)\b/.test(x[1])), [], "docker rm or docker volume rm was called");
    });
  }

  test("characterization (passes today): the (a) refusal for a running supabase_db_pulsebay-command-centre keeps its exact message", T, () => {
    const t = tree();
    const r = runSync(t, { STUB_DOCKER_PS: "supabase_db_pulsebay-command-centre" });
    assert.notEqual(r.status, 0, r.all);
    assert.equal(r.err.trim(), REFUSAL_A);
  });
});

// ---------- step 7.0e: 4a refusal and the trap window (tester, 2026-12-23; spec FR-8 steps 4 and 4a) ----------
// 7.0d's verifier found that the EXIT trap is armed (with $scratch set) before the tar copy and the
// 4a project_id rewrite. If the copy or the `sed -i` fails, `set -e` ends the script and the trap
// runs `supabase --workdir "$scratch" stop --no-backup` on a copy whose config.toml may still say
// project_id = "pulsebay-command-centre": the stop would then remove this repo's own stack's
// containers (and, with --no-backup, its volumes). FR-8 4a: every stop the trap runs carries the
// scratch name. From 7.0f the trap's stop runs only once 4a has passed; the scratch folder is still
// removed.
// Stub mechanisms, matching how the script calls them (bare names, so the first on PATH wins):
//   - `tar`: the script pipes `tar -C "$root" --exclude=.temp -cf - supabase | tar -C "$scratch" -xf -`
//     under pipefail. STUB_TAR_FAIL=extract makes the extracting tar run the real tar (the copy is
//     made in full, config.toml still naming pulsebay-command-centre) and then exit 2;
//     STUB_TAR_FAIL=create makes the creating tar write a real archive and then exit 2.
//   - `sed`: the script calls `sed -i "s/^project_id…/" "$scratch_config"` as a plain command.
//     STUB_SED_FAIL=1 makes any `sed -i` print an error and exit 4 without touching the file; any
//     other sed call goes to the real sed.
// Both stubs log `tar|…` / `sed|…` rows, so each case also proves its failure point was reached.
// Red before 7.0f: the three trap-window cases (the log shows `stop --no-backup` with the scratch
// --workdir). Pass today (characterization, not red proof): the two 4a refusal cases (no project_id
// line, two project_id lines), since 7.0c's refusal already forgets $scratch before refusing.

const REFUSAL_4A = "local-e2e: could not set project_id in the scratch config.toml.";
const which = (name) => spawnSync("bash", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim();
const REAL_TAR = which("tar");
const REAL_SED = which("sed");

const STUB_TAR = `#!/usr/bin/env bash
mode=other
for a in "$@"; do case "$a" in -cf|-c|--create) mode=create;; -xf|-x|--extract) mode=extract;; esac; done
printf 'tar|%s|%s\\n' "$mode" "$*" >> "$STUB_LOG"
"${REAL_TAR}" "$@"
rc=$?
if [ "\${STUB_TAR_FAIL:-}" = "$mode" ]; then echo "tar: write error (stub)" >&2; exit 2; fi
exit $rc
`;

const STUB_SED = `#!/usr/bin/env bash
inplace=no
for a in "$@"; do case "$a" in -i|-i*|--in-place*) inplace=yes;; esac; done
printf 'sed|%s|%s\\n' "$inplace" "$*" >> "$STUB_LOG"
if [ "$inplace" = yes ] && [ "\${STUB_SED_FAIL:-}" = 1 ]; then echo "sed: couldn't open temporary file (stub)" >&2; exit 4; fi
exec "${REAL_SED}" "$@"
`;

// tree() plus the tar and sed stubs (pass-through unless a STUB_*_FAIL is set).
function trapTree() {
  const t = tree();
  for (const [name, body] of [["tar", STUB_TAR], ["sed", STUB_SED]]) {
    writeFileSync(join(t.bin, name), body);
    chmodSync(join(t.bin, name), 0o755);
  }
  return t;
}

describe("local-e2e: 7.0e 4a refusal (stubbed runs)", () => {
  for (const [name, config] of [
    ["no project_id line", '[api]\nport = 54321\n\n[db]\nmajor_version = 17\n'],
    ["two project_id lines", 'project_id = "pulsebay-command-centre"\n\n[db]\nmajor_version = 17\nproject_id = "pulsebay-command-centre"\n'],
  ]) {
    test(`characterization (passes today): config.toml with ${name}: exit 1 with the exact 4a refusal, no start, no stop, no npm, no scratch folder left, .temp and the repo config.toml untouched`, T, () => {
      const t = tree();
      const cfg = join(t.root, "supabase", "config.toml");
      writeFileSync(cfg, config);
      const r = runSync(t);
      const log = parseLog(t);
      assert.equal(r.status, 1, r.all);
      assert.ok(r.err.split("\n").includes(REFUSAL_4A), `stderr lacks the exact line:\n${REFUSAL_4A}\ngot:\n${r.err}`);
      assert.deepEqual(log.supabase.filter((c) => /\bstart\b/.test(c.args)).map((c) => c.args), [], "supabase start was called");
      assert.deepEqual(log.supabase.filter((c) => /\bstop\b/.test(c.args)).map((c) => c.args), [], "supabase stop was called");
      assert.deepEqual(log.npm, [], "npm was called");
      assert.deepEqual(readdirSync(t.tmp), [], "a scratch folder was left in TMPDIR");
      assert.equal(readFileSync(join(t.root, "supabase", ".temp", "project-ref"), "utf8"), `${REF}\n`);
      assert.equal(readFileSync(cfg, "utf8"), config, "the repo's config.toml changed");
    });
  }
});

describe("local-e2e: 7.0e trap window (stubbed runs)", () => {
  for (const [name, extra, reached] of [
    ["the extracting tar fails after writing the whole copy (STUB_TAR_FAIL=extract)", { STUB_TAR_FAIL: "extract" }, (rows) => rows.some((x) => x[0] === "tar" && x[1] === "extract")],
    ["the creating tar fails after writing its archive (STUB_TAR_FAIL=create)", { STUB_TAR_FAIL: "create" }, (rows) => rows.some((x) => x[0] === "tar" && x[1] === "create")],
    ["the 4a `sed -i` fails (STUB_SED_FAIL=1)", { STUB_SED_FAIL: "1" }, (rows) => rows.some((x) => x[0] === "sed" && x[1] === "yes")],
  ]) {
    test(`${name}: non-zero exit, no supabase stop (the copy may still be named pulsebay-command-centre), no start, no npm, no scratch folder left, .temp untouched (separate red check)`, T, () => {
      const t = trapTree();
      const r = runSync(t, extra);
      const log = parseLog(t);
      assert.ok(reached(log.rows), `the stubbed failure point was not reached; log:\n${readFileSync(t.log, "utf8")}`);
      assert.deepEqual(log.supabase.filter((c) => /\bstop\b/.test(c.args)).map((c) => `${c.wd} ${c.args}`), [], "the trap ran supabase stop on a scratch copy that 4a had not renamed");
      assert.notEqual(r.status, 0, r.all);
      assert.deepEqual(log.supabase.filter((c) => /\bstart\b/.test(c.args)).map((c) => c.args), [], "supabase start was called");
      assert.deepEqual(log.npm, [], "npm was called");
      assert.deepEqual(readdirSync(t.tmp), [], "a scratch folder was left in TMPDIR");
      assert.equal(readFileSync(join(t.root, "supabase", ".temp", "project-ref"), "utf8"), `${REF}\n`);
    });
  }

  test("characterization (passes today): with the tar and sed stubs on PATH and no failure set, the happy path still exits 0 with one stop carrying the scratch --workdir (the stubs are transparent)", T, () => {
    const t = trapTree();
    const r = runSync(t, {}, ["--project=guards"]);
    assert.equal(r.status, 0, r.all);
    const log = parseLog(t);
    const wd = scratchOf(log);
    const stops = log.supabase.filter((c) => /\bstop\b/.test(c.args));
    assert.equal(stops.length, 1, JSON.stringify(stops));
    assert.equal(stops[0].wd, wd);
    assert.ok(log.rows.some((x) => x[0] === "tar") && log.rows.some((x) => x[0] === "sed" && x[1] === "yes"), "the tar and sed stubs were not used");
    assert.deepEqual(readdirSync(t.tmp), [], "a scratch folder was left in TMPDIR");
  });
});
