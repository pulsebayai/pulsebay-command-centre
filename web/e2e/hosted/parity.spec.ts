// Hosted parity rows: spec 00b FR-4 ("Comparison", "Detail annotations"), FR-8 (the three
// parity row names), Test strategy "AC-4 in detail". Project `hosted` (E2E_TARGET=dev or
// staging; 00c FR-3.6: the target's own manifest files and wording).
// Node only: no browser, no network. Tester-owned.
//
// Reads the files regression.yml's parity step writes into E2E_PARITY_DIR (default
// test-results/parity, relative to web/): files.txt, reference.txt, and <target>.txt or
// <target>.error.txt. helpers/parity.ts compares them. Each test's title is exactly its FR-8 row
// name, and it sets one `detail` annotation (FR-4) on pass and on fail, except on missing,
// empty or error input, where the summary falls back to the error's first line (the reason).
// The full difference list, and row 3's informational platform-default lines, are attached
// as evidence.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { e2eTarget } from "../helpers/env";
import { compareParity, readParityInputs, ROW_TITLES, type ParityRow } from "../helpers/parity";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const parityDir = path.resolve(webDir, process.env.E2E_PARITY_DIR || "test-results/parity");
const target = e2eTarget();

function evidence(row: ParityRow): string {
  const out = [row.message];
  if (row.differences.length > 0) out.push("", `All differences (${row.differences.length}):`, ...row.differences.map((d) => `- ${d}`));
  if (row.informational.length > 0) {
    out.push("", `Platform defaults, informational (${row.informational.length}):`, ...row.informational.map((d) => `- ${d}`));
  }
  return out.join("\n") + "\n";
}

ROW_TITLES.forEach((title, i) => {
  test(title, async () => {
    const testInfo = test.info();
    const row = compareParity(readParityInputs(parityDir, target), target).rows[i];
    expect(row.title).toBe(title);
    if (row.detail !== null) testInfo.annotations.push({ type: "detail", description: row.detail });
    await testInfo.attach(`parity-row-${i + 1}.txt`, { body: evidence(row), contentType: "text/plain" });
    // A plain Error: its first line (the FR-8 fallback when detail is null) is the reason.
    if (!row.pass) throw new Error(row.message);
  });
});
