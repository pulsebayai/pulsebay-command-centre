// 08 AC-4 (today's answers, written before the code was split): the `admin` edge function's logic,
// from supabase/functions/admin/handle.ts, with a made-up database and a made-up service client.
// Nothing here touches a network. Names, emails and keys are made up.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIR = join(REPO, "supabase", "functions", "admin");
const load = async () => {
  assert.ok(existsSync(join(DIR, "handle.ts")), "supabase/functions/admin/handle.ts does not exist");
  return import(pathToFileURL(join(DIR, "handle.ts")).href);
};
const realFetch = globalThis.fetch;
const realError = console.error;
before(() => { globalThis.fetch = () => { throw new Error("a test tried to use the network"); }; console.error = () => {}; });
after(() => { globalThis.fetch = realFetch; console.error = realError; });

const EMAIL = "new.person@example.test";
const CREATE = { action: "create_account", invite_id: "00000000-0000-4000-8000-000000000001" };
const RESET = { action: "reset_authenticator", user_id: "00000000-0000-4000-8000-000000000002", reason: "Lost phone" };
const OK = { data: EMAIL, error: null, status: 200 };

/**
 * One call to the function. `db`: what the database answers the caller; `service`: how the secret
 * key's client answers. `secret` lists every use of the secret key, making its client included.
 */
async function run({ body = CREATE, raw, method = "POST", auth = "Bearer made-up.user.token", db = OK, service = {} } = {}) {
  const { handle } = await load();
  const asked = [];
  const secret = [];
  const use = (name, answer) => async (args) => { secret.push([name, args]); return answer; };
  const deps = {
    asCaller: (authorization) => ({ rpc: async (fn, args) => { asked.push({ authorization, fn, args }); if (db instanceof Error) throw db; return db; } }),
    service: () => {
      secret.push(["client made"]);
      return {
        rpc: async (fn, args) => { secret.push([`rpc ${fn}`, args]); return service.rpc ?? { error: null }; },
        auth: { admin: {
          createUser: use("createUser", service.createUser ?? { error: null }),
          mfa: {
            listFactors: use("listFactors", service.listFactors ?? { data: { factors: [{ id: "f1" }, { id: "f2" }] }, error: null }),
            deleteFactor: use("deleteFactor", service.deleteFactor ?? { error: null }),
          },
        } },
      };
    },
  };
  const headers = auth === null ? {} : { Authorization: auth };
  const init = method === "POST" ? { method, headers, body: raw ?? JSON.stringify(body) } : { method, headers };
  const res = await handle(new Request("https://admin.example.test/", init), deps);
  const text = await res.text();
  return { status: res.status, answer: text ? JSON.parse(text) : null, headers: res.headers, asked, secret };
}
const steps = (r) => r.secret.map(([name]) => name).filter((n) => n !== "client made");

describe("admin: today's answers (AC-4)", () => {
  test("OPTIONS: 200 with the browser headers; other methods: 405", async () => {
    const o = await run({ method: "OPTIONS", auth: null });
    assert.equal(o.status, 200);
    assert.equal(o.headers.get("access-control-allow-origin"), "*");
    assert.match(o.headers.get("access-control-allow-headers"), /authorization.*apikey/);
    const g = await run({ method: "GET" });
    assert.deepEqual([g.status, g.answer], [405, { error: "Use POST." }]);
  });

  test("create_account: asks the database as the caller, then creates the login with the email it gave", async () => {
    const r = await run();
    assert.deepEqual([r.status, r.answer], [200, { ok: true, email: EMAIL }]);
    assert.deepEqual(r.asked, [{ authorization: "Bearer made-up.user.token", fn: "check_invite_for_account", args: { p_invite: CREATE.invite_id } }]);
    assert.deepEqual(r.secret.filter(([n]) => n !== "client made"), [["createUser", { email: EMAIL, email_confirm: true }]]);
  });

  test("create_account: a login that already exists gets the invite applied", async () => {
    const r = await run({ service: { createUser: { error: { message: "User already registered" } } } });
    assert.deepEqual([r.status, r.answer], [200, { ok: true, email: EMAIL }]);
    assert.deepEqual(r.secret.at(-1), ["rpc apply_invite_for_existing", { p_email: EMAIL }]);
  });

  test("create_account: another failure is a 500 that says nothing about it", async () => {
    for (const service of [
      { createUser: { error: { message: "internal detail" } } },
      { createUser: { error: { message: "already registered" } }, rpc: { error: { message: "internal detail" } } },
    ]) {
      const r = await run({ service });
      assert.deepEqual([r.status, r.answer], [500, { error: "Something went wrong. Please try again." }]);
    }
  });

  test("reset_authenticator: the database checks the person and reason, then every factor is removed", async () => {
    const r = await run({ body: RESET });
    assert.deepEqual([r.status, r.answer], [200, { ok: true, email: EMAIL, removed: 2 }]);
    assert.deepEqual(r.asked.map(({ fn, args }) => [fn, args]), [["check_authenticator_reset", { p_user: RESET.user_id, p_reason: "Lost phone" }]]);
    assert.deepEqual(r.secret.filter(([n]) => n !== "client made"), [
      ["listFactors", { userId: RESET.user_id }],
      ["deleteFactor", { id: "f1", userId: RESET.user_id }],
      ["deleteFactor", { id: "f2", userId: RESET.user_id }],
    ]);
  });

  test("reset_authenticator: a missing reason reaches the database as empty text; a failed removal is a 500", async () => {
    const r = await run({ body: { ...RESET, reason: undefined } });
    assert.equal(r.asked[0].args.p_reason, "");
    for (const service of [{ listFactors: { data: null, error: { message: "x" } } }, { deleteFactor: { error: { message: "x" } } }]) {
      assert.equal((await run({ body: RESET, service })).status, 500);
    }
  });

  test("a body that isn't JSON, and an unknown action: 400", async () => {
    const bad = await run({ raw: "not json" });
    assert.deepEqual([bad.status, bad.answer], [400, { error: "Bad request." }]);
    const unknown = await run({ body: { action: "delete_everything" } });
    assert.deepEqual([unknown.status, unknown.answer, steps(unknown)], [400, { error: "Unknown action." }, []]);
  });

  test("the database's own refusal text reaches the caller with 403", async () => {
    const r = await run({ db: { data: null, error: { message: "Enter your authenticator code again to continue." }, status: 403 } });
    assert.deepEqual([r.status, r.answer], [403, { error: "Enter your authenticator code again to continue." }]);
  });
});

// 08 AC-3: Supabase's own sign-in check is off for this function (T3), so every caller reaches this
// code. A caller the database doesn't accept must be refused before the secret key is used at all:
// `secret` must stay empty, so not even its client is made. The database's answers are PostgREST's own.
describe("admin: refused before the secret key is used (AC-3)", () => {
  const no = (status, message, code) => ({ data: null, error: { message, code }, status });
  const EXPIRED = "Your session expired. Please sign in again.";
  const CASES = [
    ["an expired token", no(401, "JWT expired", "PGRST303"), 401, EXPIRED],
    ["a forged token", no(401, "No suitable key or wrong key type", "PGRST301"), 401, EXPIRED],
    ["nonsense for a token", no(401, "Expected 3 parts in JWT; got 1", "PGRST301"), 401, EXPIRED],
    ["a key in place of a sign-in", no(401, "permission denied for function check_invite_for_account", "42501"), 401, EXPIRED],
    ["a signed-in staff member who isn't a super admin", no(403, "Only a super admin can do this.", "42501"), 403, "Only a super admin can do this."],
    ["a super admin without a fresh code", no(403, "Enter your authenticator code again to continue.", "42501"), 403, "Enter your authenticator code again to continue."],
  ];
  for (const [who, db, status, error] of CASES) {
    for (const body of [CREATE, RESET]) {
      test(`${who}, ${body.action}: ${status}, and no use of the secret key`, async () => {
        const r = await run({ db, body });
        assert.deepEqual([r.status, r.answer, r.secret], [status, { error }, []]);
        assert.equal(r.asked.length, 1);
      });
    }
  }

  test("no sign-in, or one that isn't a bearer token: 401, and the database isn't asked either", async () => {
    for (const auth of [null, "", "Basic abc", "Bearer", "Bearer "]) {
      for (const body of [CREATE, RESET]) {
        const r = await run({ auth, body });
        assert.deepEqual([r.status, r.answer, r.asked, r.secret], [401, { error: "Sign in first." }, [], []], JSON.stringify(auth));
      }
    }
  });

  test("the database can't be reached, answers without an email, or gets an unknown action: no use of the secret key", async () => {
    for (const body of [CREATE, RESET]) {
      const down = await run({ db: new Error("down"), body });
      assert.deepEqual([down.status, down.secret], [500, []]);
      for (const data of [null, "", undefined]) {
        const empty = await run({ db: { data, error: null, status: 200 }, body });
        assert.deepEqual([empty.status, empty.secret], [500, []], `${body.action}: ${JSON.stringify(data)}`);
      }
    }
    assert.deepEqual((await run({ body: { action: "delete_everything" } })).secret, []);
    assert.deepEqual((await run({ raw: "null" })).secret, []);
    assert.equal((await run({ raw: "null" })).status, 400);
  });
});

describe("admin: which keys it uses (AC-2)", () => {
  const OLD = { SUPABASE_ANON_KEY: "old-anon", SUPABASE_SERVICE_ROLE_KEY: "old-service" };
  const NEW = { SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_made_up"}', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_made_up"}' };
  test("the new ones when they are there, with or without the old ones", async () => {
    const { apiKeys } = await load();
    assert.equal(typeof apiKeys, "function", "handle.ts has no apiKeys()");
    for (const env of [NEW, { ...OLD, ...NEW }]) {
      assert.deepEqual(apiKeys(env), { publishable: "sb_publishable_made_up", secret: "sb_secret_made_up" });
    }
  });
  test("each falls back on its own old key when the new one is missing, empty or unreadable", async () => {
    const { apiKeys } = await load();
    assert.equal(typeof apiKeys, "function", "handle.ts has no apiKeys()");
    for (const bad of [undefined, "", "{}", "null", "not json", '{"default":""}', '{"default":5}', '{"other":"sb_x"}']) {
      assert.deepEqual(apiKeys({ ...OLD, SUPABASE_PUBLISHABLE_KEYS: bad, SUPABASE_SECRET_KEYS: bad }), { publishable: "old-anon", secret: "old-service" }, String(bad));
      assert.deepEqual(apiKeys({ ...OLD, ...NEW, SUPABASE_PUBLISHABLE_KEYS: bad }), { publishable: "old-anon", secret: "sb_secret_made_up" }, String(bad));
      assert.deepEqual(apiKeys({ ...OLD, ...NEW, SUPABASE_SECRET_KEYS: bad }), { publishable: "sb_publishable_made_up", secret: "old-service" }, String(bad));
    }
  });
  test("index.ts gives the caller's client the publishable key and the caller's own sign-in, and only the service client the secret one", () => {
    const code = readFileSync(join(DIR, "index.ts"), "utf8").replace(/^\s*\/\/.*$/gm, "");
    assert.match(code, /asCaller: \(authorization\) => createClient\(url, keys\.publishable!, \{\s*global: \{ headers: \{ Authorization: authorization \} \}/);
    assert.match(code, /service: \(\) => createClient\(url, keys\.secret!,/);
    assert.equal(code.match(/keys\.secret/g).length, 1);
  });
});
