// 08 AC-4 (today's answers, written before the code was split): the `admin` edge function's logic,
// from supabase/functions/admin/handle.ts, with a made-up database and a made-up service client.
// Nothing here touches a network. Names, emails and keys are made up.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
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
