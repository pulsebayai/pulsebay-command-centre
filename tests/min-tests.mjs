#!/usr/bin/env node
// Stage 5 nit N9: a floor on how many tests a JUnit file says ran, so an empty or shrunken
// glob can't pass quietly (node --test exits 0 when it finds no files).
//   node tests/min-tests.mjs --junit <junit.xml> --min <n>     (path relative to the current folder)
// Counts every <testcase> however deeply the suites nest, except one with a <skipped> child.
// Exit 0 when count >= n; 1 when the file is missing, unreadable or below the floor; 2 on bad usage.
// The floor is only ever raised, never lowered. No dependencies.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function usage(msg) {
  process.stderr.write(`min-tests: ${msg}\nusage: node tests/min-tests.mjs --junit <junit.xml> --min <n>\n`);
  process.exit(2);
}

let junit = null;
let min = null;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--junit") junit = args[++i] ?? usage("--junit needs a path");
  else if (a === "--min") {
    const v = args[++i] ?? usage("--min needs a number");
    if (!/^\d+$/.test(v) || Number(v) < 1) usage(`--min must be a whole number of at least 1, got "${v}"`);
    min = Number(v);
  } else usage(`unknown argument "${a}"`);
}
if (junit === null) usage("--junit is required");
if (min === null) usage("--min is required");

let xml;
try {
  xml = readFileSync(resolve(junit), "utf8");
} catch (e) {
  process.stderr.write(`min-tests: cannot read ${junit} (${e.code ?? e.message}); counted as 0 tests, floor ${min}\n`);
  process.exit(1);
}

const re = /<testcase\b(?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*(?:\/>|>([\s\S]*?)<\/testcase\s*>)/g;
let count = 0;
for (const m of xml.matchAll(re)) if (!/<skipped\b/.test(m[1] ?? "")) count++;

if (count < min) {
  process.stderr.write(`min-tests: only ${count} tests ran in ${junit}; the floor is ${min}\n`);
  process.exit(1);
}
process.stdout.write(`min-tests: ${count} tests ran in ${junit} (floor ${min})\n`);
