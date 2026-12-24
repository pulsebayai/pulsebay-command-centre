// Migration parity comparator: spec 00b FR-4 ("Comparison", "Platform defaults", "Detail
// annotations"). Pure apart from readParityInputs (which only reads local files): no network,
// no clock. The interface is fixed by guards/parity.spec.ts; hosted/parity.spec.ts calls it.
// Tester-owned.
//
// Inputs, written by regression.yml's parity step into web/test-results/parity/:
//   files.txt      one migration version per line (supabase/migrations/<version>_*.sql)
//   reference.txt  tests/parity/manifest.sql on the throwaway local reference stack
//   dev.txt        the same manifest on dev (only when psql on dev exited 0)
//   dev.error.txt  present only when the dev side failed (empty secret or psql error)
// 00c FR-3.6: on staging the target side is staging.txt / staging.error.txt, and every message
// that names the environment uses the target's name. With "dev" (the default) the files and the
// text are byte-identical to 00b's (guards/parity.spec.ts); guards/parity-target.spec.ts covers
// the target. The target side still lands in the `dev` and `devError` fields.
import { readFileSync } from "node:fs";
import path from "node:path";

export const ROW_TITLES = [
  "Parity: every migration applied",
  "Parity: no unrecorded objects",
  "Parity: grants match the migrations",
] as const;

export type ParityInputs = { files: string | null; reference: string | null; dev: string | null; devError: string | null };
export type ParityRow = {
  title: string;
  pass: boolean;
  /** FR-4 detail annotation; null on missing, empty or error input. */
  detail: string | null;
  differences: string[];
  /** Row 3 only: platform-default differences, never counted in pass/fail. */
  informational: string[];
  message: string;
};
export type ParityResult = { rows: ParityRow[] };

const MAX_LISTED = 20;
const URL_PATTERN = /postgres(?:ql)?:\/\/[^\s"']*/gi;

function readOrNull(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT" || (e as NodeJS.ErrnoException).code === "ENOTDIR") return null;
    throw e;
  }
}

/** Reads the four parity files verbatim (the target's own two only); a missing file (or folder) gives null. */
export function readParityInputs(dir: string, target = "dev"): ParityInputs {
  return {
    files: readOrNull(path.join(dir, "files.txt")),
    reference: readOrNull(path.join(dir, "reference.txt")),
    dev: readOrNull(path.join(dir, `${target}.txt`)),
    devError: readOrNull(path.join(dir, `${target}.error.txt`)),
  };
}

/** "\r\n" and "\n" end a line; empty lines are ignored; nothing else is trimmed. */
function lines(text: string): string[] {
  return text.split(/\r?\n/).filter((l) => l !== "");
}

function firstWord(line: string): string {
  const i = line.indexOf(" ");
  return i === -1 ? line : line.slice(0, i);
}

type Section = "migration" | "object" | "grant" | "platform";

function section(line: string): Section {
  const w = firstWord(line);
  if (w === "migration") return "migration";
  if (w === "grant" || w === "default") return "grant";
  if (w === "platform-default") return "platform";
  return "object";
}

function counts(items: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) m.set(it, (m.get(it) ?? 0) + 1);
  return m;
}

type Diff = { item: string; reason: string };

/** Multiset difference: one entry per extra copy on either side. */
function diff(expected: string[], actual: string[], missingReason: string, extraReason: string): Diff[] {
  const want = counts(expected);
  const got = counts(actual);
  const out: Diff[] = [];
  for (const [item, n] of want) {
    for (let i = (got.get(item) ?? 0); i < n; i++) out.push({ item, reason: missingReason });
  }
  for (const [item, n] of got) {
    for (let i = (want.get(item) ?? 0); i < n; i++) out.push({ item, reason: extraReason });
  }
  out.sort((a, b) => (a.item < b.item ? -1 : a.item > b.item ? 1 : 0));
  return out;
}

const fmt = (d: Diff) => `${d.item} (${d.reason})`;
const plural = (n: number, noun: string) => `${n} ${n === 1 ? noun : noun + "s"}`;

function message(detail: string, differences: string[]): string {
  if (differences.length === 0) return detail;
  const out = [detail, ...differences.slice(0, MAX_LISTED).map((d) => `- ${d}`)];
  if (differences.length > MAX_LISTED) out.push(`(${MAX_LISTED} of ${differences.length} differences listed)`);
  return out.join("\n");
}

function row(index: number, detail: string, differences: string[], informational: string[] = []): ParityRow {
  return {
    title: ROW_TITLES[index],
    pass: differences.length === 0,
    detail,
    differences,
    informational,
    message: message(detail, differences),
  };
}

function inputProblems(inputs: ParityInputs, t: string): string[] {
  const problems: string[] = [];
  const check = (name: string, text: string | null) => {
    if (text === null) problems.push(`${name} is missing`);
    else if (lines(text).length === 0) problems.push(`${name} is empty`);
  };
  check("files.txt", inputs.files);
  check("reference.txt", inputs.reference);
  if (inputs.devError !== null) {
    const err = inputs.devError.replace(URL_PATTERN, "<url removed>").trim();
    problems.push(`${t} manifest failed: ${err === "" ? `${t}.error.txt is empty` : err}`);
  } else {
    check(`${t}.txt`, inputs.dev);
  }
  return problems;
}

/** The three FR-8 parity rows. Pure: no network, no clock, no file system. */
export function compareParity(inputs: ParityInputs, target = "dev"): ParityResult {
  const t = target;
  const problems = inputProblems(inputs, t);
  if (problems.length > 0) {
    const msg = problems.join("\n");
    return {
      rows: ROW_TITLES.map((title) => ({ title, pass: false, detail: null, differences: [], informational: [], message: msg })),
    };
  }

  const files = lines(inputs.files!);
  const reference = lines(inputs.reference!);
  const dev = lines(inputs.dev!);
  const pick = (ls: string[], s: Section) => ls.filter((l) => section(l) === s);

  // Row 1: the target's migration versions against files.txt (the reference's own are not compared).
  const devVersions = pick(dev, "migration").map((l) => l.slice("migration ".length));
  const d1 = diff(files, devVersions, `not applied on ${t}`, `applied on ${t} but has no file`);
  const notApplied = d1.filter((d) => d.reason === `not applied on ${t}`).length;
  const applied = files.length - notApplied;
  const detail1 = `${applied} of ${plural(files.length, "migration")}`;

  // Row 2: object lines.
  const refObjects = pick(reference, "object");
  const d2 = diff(refObjects, pick(dev, "object"), `missing on ${t}`, `on ${t} only`);
  const detail2 = `${plural(d2.length, "difference")} in ${plural(refObjects.length, "line")}`;

  // Row 3: grant and default lines; platform-default lines only as an informational count.
  const refGrants = pick(reference, "grant");
  const d3 = diff(refGrants, pick(dev, "grant"), `missing on ${t}`, `on ${t} only`);
  const dp = diff(pick(reference, "platform"), pick(dev, "platform"), `missing on ${t}`, `on ${t} only`);
  let detail3 = `${plural(d3.length, "difference")} in ${plural(refGrants.length, "line")}`;
  if (dp.length > 0) detail3 += `; platform defaults: ${plural(dp.length, "difference")} (informational)`;

  return {
    rows: [
      row(0, detail1, d1.map(fmt)),
      row(1, detail2, d2.map(fmt)),
      row(2, detail3, d3.map(fmt), dp.map(fmt)),
    ],
  };
}
