// Characterization of today's web/vite.config.ts build (00b plan S1b), before FR-3 N3 adds the
// build-target.json plugin. Locked today, and kept after the plugin lands:
//   - `vite build` exits 0;
//   - the output has index.html, exactly one assets/supabase-*.js and one assets/vendor-*.js chunk
//     (manualChunks), both referenced from index.html;
//   - the VITE_SUPABASE_URL value given is inlined in a JS asset;
//   - the anon key value appears nowhere except a JS asset.
// The N3 build-target.json cases (S3) are added later and reuse this one build.
// `vite build` runs once, into a temp --outDir, with dummy values only. 60 s timeout: the one
// exception to the 10 s rule in tests/{hooks,tools} (spec Test strategy, AC-3).
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "..", "..", "web");
const VITE = join(WEB, "node_modules", "vite", "bin", "vite.js");
const T = { timeout: 60_000 };

const SUPABASE_URL = "https://example.test/rest/v1?x=1";
const ANON_KEY = "dummy-anon-key-for-test";

let out;
let build;

/** Every file under dir, as forward-slash paths relative to dir. */
function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files.push(...walk(p).map((f) => `${name}/${f}`));
    else files.push(name);
  }
  return files;
}

before(() => {
  out = mkdtempSync(join(tmpdir(), "build-target-"));
  const env = { ...process.env, VITE_SUPABASE_URL: SUPABASE_URL, VITE_SUPABASE_ANON_KEY: ANON_KEY };
  delete env.VITE_APP_ENV;
  build = spawnSync(process.execPath, [VITE, "build", "--outDir", out, "--emptyOutDir", "--logLevel", "error"], {
    cwd: WEB, env, encoding: "utf8", timeout: 55_000,
  });
});

after(() => { if (out) rmSync(out, { recursive: true, force: true }); });

describe("vite build (characterization, today's vite.config.ts)", () => {
  test("the build exits 0", T, () => {
    assert.equal(build.status, 0, `vite build failed:\n${build.stdout}\n${build.stderr}`);
  });

  test("the output has index.html, one supabase-*.js and one vendor-*.js chunk, both referenced from index.html", T, () => {
    assert.ok(existsSync(join(out, "index.html")), "index.html is missing");
    const assets = existsSync(join(out, "assets")) ? readdirSync(join(out, "assets")) : [];
    const supabase = assets.filter((f) => /^supabase-[\w-]+\.js$/.test(f));
    const vendor = assets.filter((f) => /^vendor-[\w-]+\.js$/.test(f));
    assert.equal(supabase.length, 1, `supabase chunks: ${JSON.stringify(supabase)}`);
    assert.equal(vendor.length, 1, `vendor chunks: ${JSON.stringify(vendor)}`);
    const html = readFileSync(join(out, "index.html"), "utf8");
    assert.ok(html.includes(`/assets/${supabase[0]}"`), `index.html does not reference assets/${supabase[0]}`);
    assert.ok(html.includes(`/assets/${vendor[0]}"`), `index.html does not reference assets/${vendor[0]}`);
  });

  test("the VITE_SUPABASE_URL value given is inlined in a JS asset", T, () => {
    const holders = walk(out).filter((f) => readFileSync(join(out, f), "latin1").includes(SUPABASE_URL));
    assert.ok(holders.some((f) => /^assets\/[^/]+\.js$/.test(f)), `no JS asset holds ${SUPABASE_URL}; found in ${JSON.stringify(holders)}`);
  });

  test("the anon key value appears nowhere except a JS asset", T, () => {
    const holders = walk(out).filter((f) => readFileSync(join(out, f), "latin1").includes(ANON_KEY));
    assert.ok(holders.length > 0, "the anon key is in no file at all (the build did not inline it)");
    assert.deepEqual(holders.filter((f) => !/^assets\/[^/]+\.js$/.test(f)), [], "the anon key is in a file that is not a JS asset");
  });
});
