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

// 08 T5: everything in the app is public, so a build stops if a key setting holds a secret key:
// a new one (sb_secret_…) or an old one whose role is service_role. The value is never shown.
function noSecretKey(): Plugin {
  const isSecret = (value: string) => {
    if (value.includes("sb_secret_")) return true;
    try {
      return JSON.parse(Buffer.from(value.split(".")[1] ?? "", "base64url").toString()).role === "service_role";
    } catch {
      return false; // Not an old-style key
    }
  };
  return {
    name: "pulsebay-no-secret-key",
    apply: "build",
    configResolved({ env }) {
      for (const name of ["VITE_SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_ANON_KEY"]) {
        if (isSecret(env[name] ?? "")) throw new Error(`${name} holds a secret key. Anyone who opens the app could read it. Use the publishable key, and replace the secret one in Supabase if it was saved here.`);
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), buildTarget(), noSecretKey()],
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
