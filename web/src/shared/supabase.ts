import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

if (!url || !key) console.error("Missing VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY — see web/.env.example");

export const supabase = createClient(url ?? "http://localhost", key ?? "missing", {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

/** This environment's Supabase project. The database's email job is given it, since a database can't know its own address */
export const SUPABASE_URL = url;

/** dev | staging | production */
export const APP_ENV = (import.meta.env.VITE_APP_ENV as string) || "dev";

/** A database function's refusal: the readable message, plus the code the database put in `hint`. */
export class RpcError extends Error {
  hint?: string;
  constructor(message: string, hint?: string) { super(message); this.name = "RpcError"; this.hint = hint; }
}

/** Call a database function and throw a readable error. */
export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args ?? {});
  // A coded refusal (hint set) carries the database's own readable text; keep it as written.
  if (error) throw new RpcError(error.hint ? error.message : friendly(error.message), error.hint || undefined);
  return data as T;
}

/** Call an edge function. Its own message, and code if it gave one, are in the response body */
async function edge<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    let msg = error.message, code: string | undefined;
    try { if (ctx) { const said = await ctx.json(); msg = said.error ?? msg; code = said.code; } } catch { /* keep the generic message */ }
    if (code) throw new RpcError(msg, code);
    throw new Error(friendly(msg));
  }
  return data as T;
}
export const admin = <T = unknown>(body: Record<string, unknown>) => edge<T>("admin", body);
/** Customer documents (16) */
export const files = <T = unknown>(body: { action: "start" | "status" | "open" | "accept" | "reject" | "undo" } & Record<string, unknown>) => edge<T>("files", body);

export function friendly(msg: string): string {
  if (/JWT expired|invalid JWT|session.*(missing|expired)/i.test(msg)) return "Your session expired. Please sign in again.";
  if (/row-level security|permission denied/i.test(msg)) return "You don't have access to do that.";
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return "No connection. Check your internet and try again.";
  return msg;
}

/** Throw on Supabase errors for plain table queries. */
export function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(friendly(res.error.message));
  return res.data as T;
}

/** The current access token's claims (no network call). */
export function claims(accessToken?: string | null): Record<string, unknown> | null {
  if (!accessToken) return null;
  try {
    const part = accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(escape(atob(part))));
  } catch { return null; }
}

/** Seconds since the authenticator code was last entered in this session, or null. */
export function secondsSinceCode(accessToken?: string | null): number | null {
  const amr = claims(accessToken)?.amr as { method: string; timestamp: number }[] | undefined;
  const totp = amr?.filter((a) => a.method === "totp").map((a) => a.timestamp);
  if (!totp?.length) return null;
  return Math.floor(Date.now() / 1000) - Math.max(...totp);
}
