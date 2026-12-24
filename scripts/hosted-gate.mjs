#!/usr/bin/env node
// 00c FR-4 N1: the nightly's hosted-row gate. Node built-ins only.
//
// Usage (the regression workflow's last step, from the repo root):
//   node scripts/hosted-gate.mjs --file web/test-results/hosted-rows.json --expect 11
//
// Reads the file regression-summary.mjs writes with --hosted-json:
//   { "target": "<t>", "rows": [{ "name", "result", "detail" }, …] }
// Fails closed (exit 1), naming each offending row once, when:
//   - --file or --expect is missing, or --expect is not a positive integer;
//   - the file is missing or unreadable, or `rows` is not an array;
//   - there are not exactly <n> rows;
//   - any row's result is not exactly "pass".
// Otherwise it prints "Hosted-row gate: <n> of <n> rows passed" and exits 0.
// Every failure is reported as text, never as a crash.
import { readFileSync } from "node:fs";

const USAGE = "usage: node scripts/hosted-gate.mjs --file <path> --expect <n>";

function parseArgs(argv) {
  const opts = { file: null, expect: null, problems: [] };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag !== "--file" && flag !== "--expect") {
      opts.problems.push(`unknown argument ${JSON.stringify(flag)}`);
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) {
      opts.problems.push(`${flag} has no value`);
      continue;
    }
    i++;
    if (flag === "--file") opts.file = value;
    else opts.expect = value;
  }
  if (opts.file === null && !opts.problems.includes("--file has no value")) opts.problems.push("--file is missing");
  if (opts.expect === null) {
    if (!opts.problems.includes("--expect has no value")) opts.problems.push("--expect is missing");
  } else if (!/^[1-9][0-9]*$/.test(opts.expect)) {
    opts.problems.push(`--expect must be a positive integer, got ${JSON.stringify(opts.expect)}`);
  }
  return opts;
}

/** Returns the lines that explain why the gate fails, or [] when it passes. */
function check(file, expect) {
  let raw;
  try {
    raw = readFileSync(file, "utf8");
  } catch (e) {
    const why = e?.code === "ENOENT" ? "is missing" : `could not be read (${e?.code ?? "error"})`;
    return [`${file} ${why}, so no hosted row can be counted as passed.`];
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return [`${file} is not valid JSON, so no hosted row can be counted as passed.`];
  }
  if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.rows)) {
    return [`${file} has no "rows" array, so no hosted row can be counted as passed.`];
  }
  const lines = [];
  const rows = data.rows;
  if (rows.length !== expect) lines.push(`expected ${expect} hosted rows, found ${rows.length}.`);
  const named = new Set();
  rows.forEach((row, i) => {
    const result = row && typeof row === "object" ? row.result : undefined;
    if (result === "pass") return;
    const name = row && typeof row === "object" && typeof row.name === "string" && row.name !== "" ? row.name : `(row ${i + 1} has no name)`;
    if (named.has(name)) return;
    named.add(name);
    const shown = typeof result === "string" ? result : result === undefined ? "no result" : JSON.stringify(result);
    lines.push(`- ${name}: ${shown}`);
  });
  return lines;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.problems.length > 0) {
    console.error(`::error::Hosted-row gate failed: ${opts.problems.join("; ")}.`);
    console.error(USAGE);
    return 1;
  }
  const expect = Number(opts.expect);
  const lines = check(opts.file, expect);
  if (lines.length > 0) {
    console.error(`::error::Hosted-row gate failed (${opts.file}). A missing or failed hosted row fails the run:`);
    for (const l of lines) console.error(l);
    return 1;
  }
  console.log(`Hosted-row gate: ${expect} of ${expect} rows passed`);
  return 0;
}

try {
  process.exitCode = main();
} catch (e) {
  console.error(`::error::Hosted-row gate failed: ${e?.message ?? "unexpected error"}`);
  process.exitCode = 1;
}
