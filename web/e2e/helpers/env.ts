// E2E environment: spec 00-sdlc-foundations, "API / interfaces" (E2E environment). Tester-owned.
// Read in Node only. The service key is never logged, put in a VITE_* variable,
// sent to a browser or passed through Playwright's `request` fixture.

export type E2ETarget = "local" | "dev";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}: the fixtures, auth and e2e projects need E2E_TARGET, E2E_SUPABASE_URL, E2E_ANON_KEY and E2E_SERVICE_ROLE_KEY`);
  return v;
}

/** local | dev. Anything else means smoke only, so the data-writing projects refuse to run. */
export function e2eTarget(): E2ETarget {
  const t = process.env.E2E_TARGET;
  if (t !== "local" && t !== "dev") {
    throw new Error(`E2E_TARGET is ${t === undefined ? "unset" : JSON.stringify(t)}: the fixtures, auth and e2e projects run only with E2E_TARGET=local or dev (anything else is smoke only)`);
  }
  return t;
}

export function supabaseUrl(): string {
  return need("E2E_SUPABASE_URL").replace(/\/+$/, "");
}

export function anonKey(): string {
  return need("E2E_ANON_KEY");
}

/** Node only. */
export function serviceRoleKey(): string {
  return need("E2E_SERVICE_ROLE_KEY");
}
