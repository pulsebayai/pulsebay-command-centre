// E2E guard: spec 00-sdlc-foundations, FR-5 "Guard". Tester-owned.
// Called first by the reset (and by every service-key helper), before any
// network call. It allows only:
//   - a Supabase URL whose host is exactly 127.0.0.1 or localhost (the local stack), or
//   - exactly https://jaqwsprupfztbsondmpc.supabase.co (dev) when CI is "true";
// and only fixture emails ending "@example.test". Anything else throws, so the
// process exits non-zero.

export const GUARD_MESSAGE = "E2E guard refused";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
const DEV_HOST = "jaqwsprupfztbsondmpc.supabase.co";
const FIXTURE_DOMAIN = "@example.test";

export type GuardOptions = {
  supabaseUrl: string;
  emails: string[];
  /** Defaults to process.env.CI, read at call time. */
  ci?: string;
};

function refuse(why: string): never {
  throw new Error(`${GUARD_MESSAGE}: ${why}`);
}

export function guard({ supabaseUrl, emails, ci = process.env.CI }: GuardOptions): void {
  let url: URL;
  try {
    url = new URL(supabaseUrl);
  } catch {
    refuse("the Supabase URL is not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") refuse(`protocol ${url.protocol} is not allowed`);
  if (url.username !== "" || url.password !== "") refuse("the Supabase URL must not carry user info");

  const host = url.hostname.toLowerCase();
  const local = LOCAL_HOSTS.has(host);
  const dev = host === DEV_HOST && url.protocol === "https:" && url.port === "";
  if (!local && !dev) refuse(`host ${host} is not the local stack or dev`);
  if (dev && ci !== "true") refuse(`the dev host needs CI=true (CI is ${ci === undefined ? "unset" : JSON.stringify(ci)})`);

  if (!Array.isArray(emails) || emails.length === 0) refuse("no fixture emails given");
  for (const email of emails) {
    const e = typeof email === "string" ? email : "";
    const at = e.indexOf("@");
    const ok = e === e.trim().toLowerCase() && at > 0 && e.indexOf("@", at + 1) === -1 && e.endsWith(FIXTURE_DOMAIN);
    if (!ok) refuse(`fixture email ${JSON.stringify(e)} does not end ${FIXTURE_DOMAIN}`);
  }
}
