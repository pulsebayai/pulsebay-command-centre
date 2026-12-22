#!/usr/bin/env node
// 00c FR-2: find the Vercel Preview URL for a commit from GitHub's deployments API.
// Node built-ins and global fetch only.
//
// Usage (the regression workflow's "Find the Preview" step):
//   node scripts/find-preview.mjs --repo <owner/name> --sha <40-hex>
//        [--timeout <s>=900] [--interval <s>=15] [--out <file>]
// Reads GH_TOKEN (and GITHUB_OUTPUT when set). Every request goes to https://api.github.com with
// "Authorization: Bearer <token>" and "Accept: application/vnd.github+json"; URLs are built here
// from the repo and the deployment id, never taken from a response body.
//
// Loop until the timeout: list the deployments for the SHA (per_page=100); keep those whose
// environment matches /^Preview\b/ (never /^Production\b/); read each one's newest status (by
// created_at). Outcomes:
//   - success with an https: environment_url whose host ends .vercel.app → print it, write
//     --out, append url=<value> to $GITHUB_OUTPUT, exit 0;
//   - failure or error → exit 1, "Vercel's Preview build for <sha7> failed (state <s>): ...";
//   - nothing yet → keep polling; at the timeout exit 1, "No Preview deployment for <sha7> ...".
// A 401, 403 or 404 from GitHub exits 1 at once. The token is never printed: output holds only
// deployment ids, environments, states and the final URL.
//
// Test-only interface: run(argv, { env, fetch, sleep, now, stdout, stderr }) → exit code.
// Importing the module runs nothing.
import { appendFileSync, realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const API = "https://api.github.com";
const USAGE = "usage: node scripts/find-preview.mjs --repo <owner/name> --sha <40-hex> [--timeout <s>] [--interval <s>] [--out <file>]";
const FATAL_STATUSES = new Set([401, 403, 404]);

function parseArgs(argv) {
  const opts = { repo: null, sha: null, timeout: "900", interval: "15", out: null };
  const problems = [];
  const flags = { "--repo": "repo", "--sha": "sha", "--timeout": "timeout", "--interval": "interval", "--out": "out" };
  for (let i = 0; i < argv.length; i++) {
    const key = flags[argv[i]];
    if (!key) {
      problems.push(`unknown argument ${JSON.stringify(String(argv[i]).slice(0, 60))}`);
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) {
      problems.push(`${argv[i]} has no value`);
      continue;
    }
    opts[key] = value;
    i++;
  }
  if (!opts.repo) problems.push("--repo is required");
  else if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(opts.repo)) problems.push("--repo must be <owner/name>");
  if (!opts.sha) problems.push("--sha is required");
  else if (!/^[0-9a-f]{40}$/i.test(opts.sha)) problems.push("--sha must be 40 hex characters");
  for (const k of ["timeout", "interval"]) {
    if (!/^[1-9][0-9]*$/.test(opts[k])) problems.push(`--${k} must be a positive whole number of seconds`);
  }
  return { opts, problems };
}

// https: and a host ending .vercel.app (a subdomain of vercel.app, nothing after it).
function goodPreviewUrl(raw) {
  if (typeof raw !== "string" || raw === "") return false;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  return u.protocol === "https:" && !u.username && !u.password && u.port === "" && u.hostname.endsWith(".vercel.app");
}

function newestStatus(statuses) {
  let best = null;
  for (const s of statuses) {
    if (!s || typeof s !== "object") continue;
    const t = Date.parse(s.created_at);
    const time = Number.isNaN(t) ? -Infinity : t;
    if (!best || time > best.time || (time === best.time && Number(s.id) > Number(best.s.id))) best = { s, time };
  }
  return best ? best.s : null;
}

class GitHubError extends Error {
  constructor(status, what) {
    super(`GitHub answered ${status} for ${what}`);
    this.status = status;
  }
}

export async function run(argv, { env, fetch, sleep, now, stdout, stderr }) {
  const say = (s) => stdout.write(`${s}\n`);
  const warn = (s) => stderr.write(`${s}\n`);
  const { opts, problems } = parseArgs(argv);
  const token = env?.GH_TOKEN;
  if (!token) problems.push("GH_TOKEN is not set");
  if (problems.length > 0) {
    warn(`find-preview: ${problems.join("; ")}.`);
    warn(USAGE);
    return 1;
  }
  const sha = opts.sha.toLowerCase();
  const sha7 = sha.slice(0, 7);
  const timeoutMs = Number(opts.timeout) * 1000;
  const intervalMs = Number(opts.interval) * 1000;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const [owner, name] = opts.repo.split("/");
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;

  async function getJson(path, what) {
    const url = `${API}${path}`;
    if (new URL(url).origin !== API) throw new Error("refusing a request off api.github.com");
    const res = await fetch(url, { method: "GET", headers });
    if (!res.ok) throw new GitHubError(res.status, what);
    return res.json();
  }

  const deadline = now() + timeoutMs;
  for (;;) {
    let outcome = null;
    try {
      const list = await getJson(`${repoPath}/deployments?sha=${sha}&per_page=100`, `the deployments of ${sha7}`);
      const previews = (Array.isArray(list) ? list : [])
        .filter((d) => d && typeof d.environment === "string" && /^Preview\b/.test(d.environment) && !/^Production\b/.test(d.environment))
        .filter((d) => Number.isSafeInteger(d.id) && d.id > 0)
        .sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
      if (previews.length === 0) say(`No Preview deployment for ${sha7} yet.`);
      for (const d of previews) {
        const statuses = await getJson(`${repoPath}/deployments/${d.id}/statuses?per_page=100`, `deployment ${d.id}'s statuses`);
        const s = newestStatus(Array.isArray(statuses) ? statuses : []);
        const state = s && typeof s.state === "string" ? s.state : "none";
        say(`Deployment ${d.id} (${d.environment}): ${state}`);
        if (state === "success") {
          if (goodPreviewUrl(s.environment_url)) {
            outcome = { ok: true, url: s.environment_url };
            break;
          }
          say(`Deployment ${d.id}: its URL is not an https: *.vercel.app address; ignored.`);
        } else if (state === "failure" || state === "error") {
          outcome = { ok: false, state };
          break;
        }
      }
    } catch (e) {
      if (e instanceof GitHubError && FATAL_STATUSES.has(e.status)) {
        warn(`find-preview: ${e.message}; stopping (check the token and the job's deployments: read permission).`);
        return 1;
      }
      warn(`find-preview: ${e instanceof GitHubError ? e.message : "a request to GitHub failed"}; trying again.`);
    }

    if (outcome?.ok) {
      say(outcome.url);
      if (opts.out) writeFileSync(opts.out, `${outcome.url}\n`);
      if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `url=${outcome.url}\n`);
      return 0;
    }
    if (outcome) {
      warn(`Vercel's Preview build for ${sha7} failed (state ${outcome.state}): see the deployment on Vercel`);
      return 1;
    }
    const left = deadline - now();
    if (left <= 0) {
      const minutes = Number((timeoutMs / 60000).toFixed(1));
      warn(`No Preview deployment for ${sha7} after ${minutes} minutes. Is Vercel connected (owner step D)?`);
      return 1;
    }
    await sleep(Math.min(intervalMs, left));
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
  try {
    process.exitCode = await run(process.argv.slice(2), {
      env: process.env,
      fetch: globalThis.fetch,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      now: Date.now,
      stdout: process.stdout,
      stderr: process.stderr,
    });
  } catch {
    process.stderr.write("find-preview: unexpected error.\n");
    process.exitCode = 1;
  }
}
