// 08 AC-6: no workflow or script reads one of Supabase's old keys, and CI hands the local stack's
// new ones to the build and the browser tests. (regression.yml's own rules are in repo-config.)
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const files = (dir, re) => readdirSync(join(REPO, dir)).filter((f) => re.test(f)).map((f) => join(dir, f));
// The harness keeps its own two names, E2E_ANON_KEY and E2E_SERVICE_ROLE_KEY (spec T6)
const old = (text) => text.replace(/\bE2E_(ANON|SERVICE_ROLE)_KEY\b/g, "").match(/\w*(ANON_KEY|SERVICE_ROLE_KEY)\b/g) ?? [];

describe("the new key names (AC-6)", () => {
  test("no workflow or script names an old key", () => {
    const all = [...files(".github/workflows", /\.yml$/), ...files("scripts", /\.(mjs|sh)$/)];
    assert.ok(all.length > 10, `only ${all.length} files found`);
    const found = Object.fromEntries(all.map((f) => [f, old(readFileSync(join(REPO, f), "utf8"))]).filter(([, names]) => names.length));
    assert.deepEqual(found, {});
  });
  test("nor does the app or an edge function (15 D-1); the build's guard still refuses a secret in the old setting", () => {
    const code = [...files("web/src/shared", /^(?!.*\.test\.).*\.tsx?$/), ...files("supabase/functions/admin", /\.ts$/), ...files("supabase/functions/mailer", /\.ts$/)];
    assert.ok(code.length >= 6, `only ${code.length} files found`);
    assert.deepEqual(Object.fromEntries(code.map((f) => [f, old(readFileSync(join(REPO, f), "utf8"))]).filter(([, names]) => names.length)), {});
    assert.match(readFileSync(join(REPO, "web/vite.config.ts"), "utf8"), /\["VITE_SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_ANON_KEY"\]/);
  });
  test("ci.yml: the build gets the publishable key, the browser tests both, and both are masked", () => {
    const ci = readFileSync(join(REPO, ".github/workflows/ci.yml"), "utf8");
    assert.match(ci, /for k in API_URL PUBLISHABLE_KEY SECRET_KEY; do/);
    assert.match(ci, /echo "::add-mask::\$publishable"\n\s*echo "::add-mask::\$secret"/);
    assert.match(ci, /VITE_SUPABASE_PUBLISHABLE_KEY: \$\{\{ steps\.keys\.outputs\.publishable_key \}\}/);
    assert.match(ci, /E2E_ANON_KEY: \$\{\{ steps\.keys\.outputs\.publishable_key \}\}/);
    assert.match(ci, /E2E_SERVICE_ROLE_KEY: \$\{\{ steps\.keys\.outputs\.secret_key \}\}/);
    assert.equal(ci.match(/outputs\.secret_key/g).length, 1, "the secret key goes to one step only");
  });
});
