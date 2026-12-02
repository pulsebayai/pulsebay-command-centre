// Saved sign-ins: spec 00-sdlc-foundations, FR-5 "Authenticator". Tester-owned.
// web/e2e/.auth/<role>.json (gitignored) holds the Playwright storageState
// (cookies, origins) plus the authenticator secret and the last code used, so
// the TOTP window rule holds across projects and worker processes.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserContext } from "@playwright/test";
import type { RoleKey } from "../fixtures/users";
import { nextTotp, type TotpState } from "./totp";

const authDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".auth");

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
export type AuthFile = StorageState & { secret: string; lastTotpCounter?: number; lastTotpCode?: string };

/** Path of a role's saved sign-in; usable as Playwright `storageState`. */
export function authFile(role: RoleKey): string {
  return path.join(authDir, `${role}.json`);
}

export function readAuthFile(role: RoleKey): AuthFile {
  let raw: string;
  try {
    raw = readFileSync(authFile(role), "utf8");
  } catch {
    throw new Error(`No saved sign-in for ${role} at ${authFile(role)}: the auth project (auth.setup.ts) must pass first`);
  }
  return JSON.parse(raw) as AuthFile;
}

export function writeAuthFile(role: RoleKey, data: AuthFile): void {
  mkdirSync(authDir, { recursive: true });
  writeFileSync(authFile(role), JSON.stringify(data, null, 2));
}

/** The role's next authenticator code under the window rule; records it as used. */
export async function roleTotp(role: RoleKey): Promise<string> {
  const file = readAuthFile(role);
  const state: TotpState = { secret: file.secret, lastCounter: file.lastTotpCounter, lastCode: file.lastTotpCode };
  const code = await nextTotp(state);
  writeAuthFile(role, { ...readAuthFile(role), lastTotpCounter: state.lastCounter, lastTotpCode: state.lastCode });
  return code;
}

export function roleSecret(role: RoleKey): string {
  return readAuthFile(role).secret;
}
