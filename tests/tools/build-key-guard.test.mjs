// 08 AC-5: `vite build` stops when a secret key is put in one of the app's key settings, because
// everything in the app is public. The message names the setting and never shows the value. Real
// builds into temp folders, made-up keys only.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "web");
// Vite's own function, in a process of its own: the `vite` command allows one build at a time, and
// build-target.test.mjs uses it while this file runs.
const BUILD = 'import { build } from "vite"; await build({ logLevel: "error", build: { outDir: process.env.OUT_DIR, emptyOutDir: true } });';
const T = { timeout: 60_000 };
const PUBLISHABLE = "VITE_SUPABASE_PUBLISHABLE_KEY";
const OLD = "VITE_SUPABASE_ANON_KEY";
const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const jwt = (role) => [{ alg: "HS256", typ: "JWT" }, { iss: "made-up", role }].map((o) => Buffer.from(JSON.stringify(o)).toString("base64url")).join(".") + ".made-up-signature";
function build(vars) {
  const dir = mkdtempSync(join(tmpdir(), "key-guard-"));
  dirs.push(dir);
  const env = { ...process.env, VITE_SUPABASE_URL: "https://example.test", VITE_APP_ENV: "dev", [PUBLISHABLE]: "", [OLD]: "", ...vars, OUT_DIR: dir };
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", BUILD], { cwd: WEB, env, encoding: "utf8", timeout: 55_000 });
  return { status: r.status, text: r.stdout + r.stderr, wrote: existsSync(join(dir, "index.html")) };
}

describe("vite build: a secret key in a public setting (AC-5)", () => {
  for (const name of [PUBLISHABLE, OLD]) {
    for (const [kind, key] of [["an sb_secret_ key", "sb_secret_made_up_0000"], ["one with a space before it", " sb_secret_made_up_0000"], ["an old service_role key", jwt("service_role")]]) {
      test(`${name} holding ${kind}: the build fails, names the setting, hides the value and writes nothing`, T, () => {
        const r = build({ [name]: key });
        assert.notEqual(r.status, 0, "the build passed");
        assert.ok(r.text.includes(`${name} holds a secret key`), r.text);
        assert.ok(!r.text.includes(key.trim()), "the key was printed");
        assert.equal(r.wrote, false, "the build wrote the app");
      });
    }
  }
  test("a publishable key, an old anon key and a plain made-up value all build", T, () => {
    for (const vars of [{ [PUBLISHABLE]: "sb_publishable_made_up" }, { [OLD]: jwt("anon") }, { [OLD]: "guards-only-not-a-key" }]) {
      const r = build(vars);
      assert.equal(r.status, 0, r.text);
    }
  });
});
