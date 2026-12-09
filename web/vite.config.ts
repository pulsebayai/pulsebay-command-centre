import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// FR-3 N3 (00b): on `vite build`, write build-target.json at the top of the outDir with the
// origin of VITE_SUPABASE_URL ("" when unset or unparsable) and VITE_APP_ENV ("dev" when unset
// or empty). Origin only: no path, no query, no key. Never throws.
function buildTarget(): Plugin {
  let env: Record<string, string> = {};
  return {
    name: "pulsebay-build-target",
    apply: "build",
    configResolved(config) {
      env = config.env;
    },
    generateBundle() {
      let supabaseUrl = "";
      try {
        const origin = new URL(env.VITE_SUPABASE_URL ?? "").origin;
        if (origin && origin !== "null") supabaseUrl = origin;
      } catch {
        supabaseUrl = "";
      }
      const appEnv = env.VITE_APP_ENV || "dev";
      this.emitFile({
        type: "asset",
        fileName: "build-target.json",
        source: JSON.stringify({ supabaseUrl, appEnv }) + "\n",
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), buildTarget()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("@supabase")) return "supabase";
          if (id.includes("node_modules")) return "vendor";
        },
      },
    },
  },
});
