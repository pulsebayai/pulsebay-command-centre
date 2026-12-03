// REST with a user's own token: spec 00-sdlc-foundations, FR-6 and "Characterization". Tester-owned.
// Node fetch with the anon key plus the signed-in user's access token, never the
// service key and never Playwright's `request` fixture. Every "0 rows" check
// asserts HTTP 200 first, so a refusal (401/403) can't pass as empty.
import { expect } from "@playwright/test";
import type { RoleKey } from "../fixtures/users";
import { readAuthFile } from "./auth-files";
import { anonKey, supabaseUrl } from "./env";

export type RestResult = { status: number; body: unknown };

/** The access token in a role's saved sign-in (web/e2e/.auth/<role>.json). */
export function savedAccessToken(role: RoleKey): string {
  const file = readAuthFile(role);
  for (const origin of file.origins ?? []) {
    for (const item of origin.localStorage ?? []) {
      if (/^sb-.+-auth-token$/.test(item.name)) {
        const token = (JSON.parse(item.value) as { access_token?: string }).access_token;
        if (token) return token;
      }
    }
  }
  throw new Error(`No Supabase session in the saved sign-in for ${role}`);
}

/** One REST call as the token's user. `path` starts after /rest/v1/. */
export async function rest(token: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<RestResult> {
  const res = await fetch(`${supabaseUrl()}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: anonKey(),
      Authorization: `Bearer ${token}`,
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* keep the text */
  }
  return { status: res.status, body };
}

/** Calls a database function as the token's user; throws with the database message on refusal. */
export async function rpcAs<T>(token: string, fn: string, args: Record<string, unknown>): Promise<T> {
  const res = await rest(token, `rpc/${fn}`, { method: "POST", body: args });
  if (res.status !== 200 && res.status !== 204) {
    throw new Error(`rpc ${fn} returned ${res.status}: ${JSON.stringify(res.body)}`);
  }
  return res.body as T;
}

/** The table reads 0 rows for this token: HTTP 200 first, then an empty array. */
export async function expectZeroRows(token: string, table: string): Promise<void> {
  const res = await rest(token, `${table}?select=*`);
  expect(res.status, `GET ${table} answers 200, not an auth error`).toBe(200);
  expect(res.body, `${table} returns 0 rows`).toEqual([]);
}
