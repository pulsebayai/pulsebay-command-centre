// 00c AC-5 N8 / FR-4 N8 (c): both background `supabase start` steps retry once on
// "address already in use" (run 48763545314 attempt 1: port 54324 was taken).
// If the first start exits non-zero and its log contains "address already in use", the step
// runs `supabase stop --no-backup` and starts again, writing both attempts to the log. The
// exit file holds the last attempt's code.
//
// How: the real background-start `run:` text is extracted from each workflow (the step whose
// run calls `supabase start` and writes "$RUNNER_TEMP/supabase-start.exit"), and run under bash
// as GitHub does (`bash --noprofile --norc -eo pipefail`), with `wait` appended so the
// background subshell finishes before the case reads the files. A stub `supabase` first on
// PATH records each call and plays a scripted list of start outcomes. No Docker, no network.
//
// Red before step 1b: there is no retry, so "address already in use" gives one start call
// (expected 2) and no stop. "Another error" and "first start succeeds" pass today: they are
// characterization (labelled in their titles), not red proof. If the block can't be found the
// extractor fails with "background-start block not found in <file>", never a silent pass.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const T = { timeout: 20_000 };
const WORKFLOWS = [".github/workflows/regression.yml", ".github/workflows/ci.yml"];
const ADDR = "failed to bind host port 0.0.0.0:54324/tcp: address already in use";

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

const indentOf = (l) => /^\s*/.exec(l)[0].length;
const isBlankOrComment = (l) => l.trim() === "" || l.trim().startsWith("#");

/** Every step block (its lines) under any `steps:` key in the file. */
function stepBlocks(lines) {
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*steps:\s*$/.test(lines[i])) continue;
    let j = i + 1;
    while (j < lines.length && isBlankOrComment(lines[j])) j++;
    if (j >= lines.length || !/^\s*- /.test(lines[j])) continue;
    const d = indentOf(lines[j]);
    let cur = null;
    for (; j < lines.length; j++) {
      const l = lines[j];
      if (l.trim() === "") { if (cur) cur.push(l); continue; }
      // A comment at or left of the step indent sits between steps; deeper ones belong to the block.
      if (l.trim().startsWith("#") && indentOf(l) <= d) continue;
      const ind = indentOf(l);
      if (ind < d || (ind === d && !/^\s*- /.test(l))) break;
      if (ind === d) { if (cur) blocks.push(cur); cur = [l]; } else cur.push(l);
    }
    if (cur) blocks.push(cur);
    i = j - 1;
  }
  return blocks;
}

/** The dedented text of a step's `run: |` block, or null. */
function runText(block) {
  const at = block.findIndex((l) => /^\s*(?:-\s+)?run:\s*\|[-+]?\s*$/.test(l));
  if (at < 0) return null;
  const base = indentOf(block[at].replace(/^(\s*)-\s+/, "$1  "));
  const body = [];
  for (let i = at + 1; i < block.length; i++) {
    const l = block[i];
    if (l.trim() !== "" && indentOf(l) <= base) break;
    body.push(l);
  }
  while (body.length && body[body.length - 1].trim() === "") body.pop();
  const min = Math.min(...body.filter((l) => l.trim() !== "").map(indentOf));
  return body.map((l) => l.slice(min)).join("\n") + "\n";
}

// A line that runs `supabase start` as a command (not "supabase start exited" in a message),
// and a redirect into the exit file the wait step reads.
const STARTS = /(^|[;&|(]|\bthen|\bdo)\s*supabase start(\s|$)/m;
const WRITES_EXIT = />>?\s*"\$RUNNER_TEMP\/supabase-start\.exit"/;

/** The background-start run script of a workflow (its text; `file` names it in the error). */
function backgroundStartIn(text, file) {
  const lines = text.split(/\r?\n/);
  const found = stepBlocks(lines)
    .map(runText)
    .filter((t) => t !== null && STARTS.test(t) && WRITES_EXIT.test(t));
  if (found.length !== 1) throw new Error(`background-start block not found in ${file} (found ${found.length} steps that run supabase start and write "$RUNNER_TEMP/supabase-start.exit")`);
  return found[0];
}
const backgroundStart = (file) => backgroundStartIn(readFileSync(join(REPO, file), "utf8"), file);

// The stub: each call appends its arguments to $STUB_CALLS. `start` takes the next outcome
// from $STUB_OUTCOMES (comma-separated `<kind>:<code>`; kind addr, other or ok), prints a
// matching line and exits with that code. `stop` prints a line and exits 0.
const STUB = `#!/bin/bash
printf '%s\\n' "$*" >> "$STUB_CALLS"
case "$1" in
  start)
    n=$(grep -c '^start' "$STUB_CALLS")
    outcome=$(printf '%s' "$STUB_OUTCOMES" | cut -d, -f"$n")
    kind=\${outcome%%:*}
    code=\${outcome##*:}
    if [ -z "$outcome" ]; then echo "stub: no outcome scripted for start call $n" >&2; exit 99; fi
    case "$kind" in
      addr) echo "Error response from daemon: ${ADDR} (attempt $n)" ;;
      other) echo "Error: some other start failure, made up (attempt $n)" ;;
      ok) echo "Started supabase local development setup (attempt $n)." ;;
    esac
    exit "$code" ;;
  stop)
    echo "Stopped supabase local development setup."
    exit 0 ;;
  *)
    echo "stub: unexpected supabase $*" >&2
    exit 98 ;;
esac
`;

/** Runs the extracted block with the stub; returns the calls, the log and the exit file. */
function runBlock(file, outcomes) {
  const script = backgroundStart(file);
  const root = mkdtempSync(join(tmpdir(), "start-retry-"));
  temps.push(root);
  const bin = join(root, "bin");
  const runnerTemp = join(root, "runner-temp");
  mkdirSync(bin);
  mkdirSync(runnerTemp);
  writeFileSync(join(bin, "supabase"), STUB);
  chmodSync(join(bin, "supabase"), 0o755);
  const calls = join(root, "calls.txt");
  writeFileSync(calls, "");
  const step = join(root, "step.sh");
  writeFileSync(step, `${script}wait\n`);
  const r = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", step], {
    cwd: root,
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: root, LANG: "C.UTF-8", RUNNER_TEMP: runnerTemp, STUB_CALLS: calls, STUB_OUTCOMES: outcomes },
    encoding: "utf8",
    timeout: 15_000,
  });
  const read = (f) => (existsSync(join(runnerTemp, f)) ? readFileSync(join(runnerTemp, f), "utf8") : null);
  return {
    status: r.status,
    output: `${r.stdout ?? ""}${r.stderr ?? ""}`,
    calls: readFileSync(calls, "utf8").split("\n").filter(Boolean),
    log: read("supabase-start.log"),
    exit: read("supabase-start.exit"),
  };
}

const starts = (r) => r.calls.filter((c) => c.startsWith("start"));
const stops = (r) => r.calls.filter((c) => c.startsWith("stop"));

describe("start-retry: the extractor", () => {
  for (const file of WORKFLOWS) {
    test(`${file}: exactly one background-start block, writing the log and exit file the wait step reads`, T, () => {
      const s = backgroundStart(file);
      assert.match(s, /"\$RUNNER_TEMP\/supabase-start\.log"/, "the log file");
      assert.match(s, /"\$RUNNER_TEMP\/supabase-start\.exit"/, "the exit file");
      assert.match(s, /&\s*$/m, "it runs in the background");
    });
  }

  test("the extractor fails loudly on a workflow without the block", T, () => {
    const text = "jobs:\n  a:\n    steps:\n      - run: |\n          echo hi\n      - name: Start\n        run: |\n          supabase start\n";
    assert.throws(() => backgroundStartIn(text, "no-block.yml"), /^Error: background-start block not found in no-block\.yml/);
  });
});

for (const file of WORKFLOWS) {
  describe(`start-retry: ${file}`, () => {
    test('first start fails with "address already in use" → supabase stop --no-backup, then a second start; both attempts in the log; exit file 0', T, () => {
      const r = runBlock(file, "addr:1,ok:0");
      assert.equal(r.status, 0, r.output);
      assert.equal(starts(r).length, 2, `expected 2 start calls, got ${starts(r).length}: ${JSON.stringify(r.calls)}`);
      assert.deepEqual(stops(r), ["stop --no-backup"], `one "supabase stop --no-backup" between the starts: ${JSON.stringify(r.calls)}`);
      assert.deepEqual(r.calls.map((c) => c.split(" ")[0]), ["start", "stop", "start"], "start, stop, start in that order");
      assert.equal(starts(r)[1], starts(r)[0], "the second start has the same arguments as the first");
      assert.ok(r.log !== null, "the log is written");
      const a = r.log.indexOf(`${ADDR} (attempt 1)`);
      const b = r.log.indexOf("Started supabase local development setup (attempt 2).");
      assert.ok(a >= 0 && b > a, `both attempts in the log, in order:\n${r.log}`);
      assert.equal(r.exit?.trim(), "0", `exit file: ${JSON.stringify(r.exit)}`);
    });

    test('both starts fail with "address already in use" → two starts only, exit file holds the second code', T, () => {
      const r = runBlock(file, "addr:1,addr:7,ok:0");
      assert.equal(r.status, 0, r.output);
      assert.equal(starts(r).length, 2, `expected 2 start calls, got ${starts(r).length}: ${JSON.stringify(r.calls)}`);
      assert.equal(stops(r).length, 1, `one stop: ${JSON.stringify(r.calls)}`);
      assert.equal(r.exit?.trim(), "7", `the exit file holds the last attempt's code, got ${JSON.stringify(r.exit)}`);
      assert.ok(r.log.includes(`${ADDR} (attempt 1)`) && r.log.includes(`${ADDR} (attempt 2)`), `both attempts in the log:\n${r.log}`);
    });

    test("characterization (passes today, guards the builder): first start fails with another error → no retry, exit file holds that code", T, () => {
      const r = runBlock(file, "other:5,ok:0");
      assert.equal(r.status, 0, r.output);
      assert.equal(starts(r).length, 1, `one start call: ${JSON.stringify(r.calls)}`);
      assert.equal(stops(r).length, 0, `no stop: ${JSON.stringify(r.calls)}`);
      assert.equal(r.exit?.trim(), "5", `exit file: ${JSON.stringify(r.exit)}`);
      assert.ok(r.log.includes("some other start failure"), r.log);
    });

    test("characterization (passes today, guards the builder): first start succeeds → one start, no stop, exit file 0", T, () => {
      const r = runBlock(file, "ok:0,ok:0");
      assert.equal(r.status, 0, r.output);
      assert.equal(starts(r).length, 1, `one start call: ${JSON.stringify(r.calls)}`);
      assert.equal(stops(r).length, 0, `no stop: ${JSON.stringify(r.calls)}`);
      assert.equal(r.exit?.trim(), "0", `exit file: ${JSON.stringify(r.exit)}`);
    });
  });
}
