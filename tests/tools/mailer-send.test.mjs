// 06b AC-14, AC-16, AC-17, AC-23: the mailer, from supabase/functions/mailer/send.ts, with a made-up
// database and a made-up Amazon SES. Nothing here touches a network: the global fetch throws.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIR = join(REPO, "supabase", "functions", "mailer");
const load = async () => {
  assert.ok(existsSync(join(DIR, "send.ts")), "supabase/functions/mailer/send.ts does not exist");
  return import(pathToFileURL(join(DIR, "send.ts")).href);
};
const realFetch = globalThis.fetch;
before(() => { globalThis.fetch = () => { throw new Error("a test tried to use the network"); }; });
after(() => { globalThis.fetch = realFetch; });

const SECRET = "made-up-mailer-secret";
const SIMULATOR = "success@simulator.amazonses.com";
const payload = (o = {}) => ({
  kind: "daily_digest", name: "Asha", day: "2026-12-24", week: 0, approvals: null, today: { n: 0, rows: [] },
  overdue: { n: 1, rows: [{
    rule: "follow_up", bucket: "overdue", due_on: "2026-12-20", lead_id: "00000000-0000-4000-8000-000000000001", lead_ref: "LD-00012",
    contact: "Secret Client", company: "Secret Co", proposal_id: null, proposal_ref: null, version_no: null, step_days: null, valid_until: null,
  }] }, ...o,
});
const email = (n, o = {}) => ({ id: `id-${n}`, kind: "daily_digest", to_email: `person${n}@pulsebay.in`, payload: payload(), app_url: "https://cc.example.test", ...o });
const json = (status, body, headers = {}) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
const OK = () => json(200, { MessageId: "ses-1" });
const DENIED = () => json(403, { message: "User is not authorized" }, { "x-amzn-errortype": "AccessDeniedException:http://internal.amazon.example/" });

/** Runs one call to the mailer. `queue`: the emails waiting; `ses`: how Amazon answers, by call number and request. */
async function run({ queue = [], ses = OK, secret = SECRET, method = "POST", key = { id: "AKIAMADEUP", secret: "made-up" }, claim, finish, clock } = {}) {
  const { handle } = await load();
  const waiting = [...queue];
  const log = { sent: [], finished: [], claims: 0, lines: [] };
  const db = async (fn, args) => {
    if (fn === "claim_emails") {
      log.claims++;
      assert.deepEqual(Object.keys(args).sort(), ["p_limit", "p_secret"]);
      if (claim) return claim(args);
      if (args.p_secret !== SECRET) return json(403, { code: "28000", message: "no", hint: null, details: null });
      return json(200, waiting.splice(0, args.p_limit));
    }
    assert.equal(fn, "finish_email");
    log.finished.push(args);
    return finish ? finish(log.finished.length) : json(200, "null");
  };
  const amazon = key && (async (url, init) => { log.sent.push({ url, init, body: JSON.parse(init.body) }); return ses(log.sent.length, log.sent.at(-1)); });
  const headers = secret === null ? {} : { "x-mailer-secret": secret };
  const res = await handle(new Request("https://mailer.example.test/", { method, headers }),
    { db, ses: amazon, now: clock ?? (() => 0), wait: async () => {}, log: (l) => log.lines.push(l) });
  return { ...log, status: res.status, answer: await res.json() };
}
const result = ({ finished }) => finished.map((f) => [f.p_id, f.p_result, f.p_code]);

describe("mailer: only the job can start it (AC-16)", () => {
  test("no secret: 401, and the database isn't even asked", async () => {
    const r = await run({ secret: null, queue: [email(1)] });
    assert.deepEqual([r.status, r.claims, r.sent.length], [401, 0, 0]);
  });
  test("the wrong secret: 401, nothing is sent or recorded", async () => {
    const r = await run({ secret: "wrong", queue: [email(1)] });
    assert.deepEqual([r.status, r.sent.length, r.finished.length], [401, 0, 0]);
  });
  test("only POST", async () => { assert.equal((await run({ method: "GET" })).status, 405); });
  test("a database that fails: 500, nothing is sent", async () => {
    for (const claim of [() => json(500, "oops"), () => { throw new Error("down"); }]) {
      const r = await run({ claim });
      assert.deepEqual([r.status, r.sent.length], [500, 0]);
    }
  });
});

describe("mailer: what is sent", () => {
  test("one SES v2 request per email: from, to, reply-to, subject and both versions", async () => {
    const r = await run({ queue: [email(1)] });
    assert.equal(r.status, 200);
    assert.equal(r.sent.length, 1);
    const { url, init, body } = r.sent[0];
    assert.equal(url, "https://email.ap-south-1.amazonaws.com/v2/email/outbound-emails");
    assert.equal(init.method, "POST");
    assert.ok(init.signal instanceof AbortSignal, "no time limit");
    assert.equal(body.FromEmailAddress, "Pulsebay <hi@mail.pulsebay.in>");
    assert.deepEqual(body.Destination, { ToAddresses: ["person1@pulsebay.in"] });
    assert.deepEqual(body.ReplyToAddresses, ["hello@pulsebay.in"]);
    assert.equal(body.Content.Simple.Subject.Data, "1 overdue");
    assert.match(body.Content.Simple.Body.Html.Data, /Secret Client/);
    assert.match(body.Content.Simple.Body.Text.Data, /Secret Client/);
    assert.deepEqual(result(r), [["id-1", "sent", null]]);
    assert.equal(r.finished[0].p_ses_id, "ses-1");
    assert.equal(r.finished[0].p_secret, SECRET);
  });
  test("it goes on until nothing is waiting, one at a time, and at most 20 in a call", async () => {
    assert.equal((await run({ queue: [1, 2, 3].map((n) => email(n)) })).sent.length, 3);
    const many = await run({ queue: Array.from({ length: 25 }, (_, i) => email(i)) });
    assert.equal(many.sent.length, 20);
    assert.equal(many.finished.length, 20);
  });
  test("after 90 seconds it takes no more, and finishes the one it has", async () => {
    let t = 0;
    const r = await run({ queue: [1, 2, 3, 4].map((n) => email(n)), clock: () => t, ses: () => { t += 50_000; return OK(); } });
    assert.equal(r.sent.length, 2);
    assert.equal(r.finished.length, 2);
  });
  test("an email that can't be written is failed, not sent, and the next one still goes", async () => {
    const r = await run({ queue: [email(1, { app_url: null }), email(2)] });
    assert.equal(r.sent.length, 1);
    assert.deepEqual(result(r), [["id-1", "failed", "bad_content"], ["id-2", "sent", null]]);
  });
});

describe("mailer: Amazon's answers (AC-14)", () => {
  const type = (t) => ({ "x-amzn-errortype": t });
  const cases = [
    ["too many requests", () => json(429, {}, type("TooManyRequestsException")), "retry", "TooManyRequestsException"],
    ["unavailable", () => json(503, "busy"), "retry", "http_503"],
    ["not allowed (a wrong key or policy)", DENIED, "retry", "AccessDeniedException"],
    ["sending is paused", () => json(400, {}, type("SendingPausedException")), "retry", "SendingPausedException"],
    ["the domain isn't verified", () => json(400, {}, type("MailFromDomainNotVerifiedException")), "retry", "MailFromDomainNotVerifiedException"],
    ["the message is refused", () => json(400, {}, type("MessageRejected")), "failed", "MessageRejected"],
    ["another 4xx", () => json(404, { __type: "com.amazonaws.ses#NotFoundException" }), "failed", "NotFoundException"],
    ["a server error", () => json(500, {}, type("InternalFailure")), "unsure", "InternalFailure"],
    ["a bad gateway", () => json(502, "<html>"), "unsure", "http_502"],
    ["no answer", () => { throw new TypeError("connection reset"); }, "unsure", "no_answer"],
    ["no answer in 10 seconds", () => { throw new DOMException("timed out", "TimeoutError"); }, "unsure", "no_answer"],
    ["accepted, but the answer can't be read", () => json(200, "not json"), "sent", null],
  ];
  for (const [name, ses, want, code] of cases) {
    test(`${name}: ${want}, asked once only`, async () => {
      const r = await run({ queue: [email(1)], ses });
      assert.equal(r.sent.length, 1, "it asked Amazon more than once");
      assert.deepEqual(result(r), [["id-1", want, code]]);
    });
  }
  test("no SES key: waits for another try, and Amazon isn't asked", async () => {
    const r = await run({ queue: [email(1)], key: null });
    assert.equal(r.sent.length, 0);
    assert.deepEqual(result(r), [["id-1", "retry", "no_ses_key"]]);
  });
  test("codes are short and plain, whatever Amazon says", async () => {
    const r = await run({ queue: [email(1)], ses: () => json(400, {}, type(`Bad person1@pulsebay.in ${"x".repeat(200)}`)) });
    assert.match(r.finished[0].p_code, /^[A-Za-z0-9_]{1,60}$/);
    assert.ok(!r.finished[0].p_code.includes("person1@"));
  });
  test("recording the result is tried again when the database stumbles, but the email isn't sent again", async () => {
    const r = await run({ queue: [email(1)], finish: (n) => { if (n === 1) throw new Error("down"); return n === 2 ? json(500, "x") : json(200, "null"); } });
    assert.equal(r.finished.length, 3);
    assert.equal(r.sent.length, 1);
    const never = await run({ queue: [email(1), email(2)], finish: () => json(500, "x") });
    assert.equal(never.sent.length, 1, "it went on although results can't be recorded");
    assert.equal(never.status, 500);
  });
});

describe("mailer: the AWS lock check (AC-23)", () => {
  const probe = (o) => email(1, { kind: "test", to_email: SIMULATOR, payload: payload({ test: true, probe: true }), ...o });
  const to = (s) => [s.body.FromEmailAddress, s.body.Destination.ToAddresses[0]];
  const refused = (from, address) => address === "nobody@example.com" || !from.includes("<hi@mail.pulsebay.in>");

  test("two sends AWS must refuse come first, then the accepted one", async () => {
    const r = await run({ queue: [probe()], ses: (_, s) => (refused(...to(s)) ? DENIED() : OK()) });
    assert.deepEqual(r.sent.map(to), [
      ["Pulsebay <policy-check@mail.pulsebay.in>", SIMULATOR],
      ["Pulsebay <hi@mail.pulsebay.in>", "nobody@example.com"],
      ["Pulsebay <hi@mail.pulsebay.in>", SIMULATOR]]);
    assert.deepEqual(result(r), [["id-1", "sent", null]]);
    for (const s of r.sent.slice(0, 2)) assert.ok(!JSON.stringify(s.body).includes("Secret"), "a client's name in a check that should be refused");
  });
  // The key is too open only when AWS accepts a send; any other answer is named, because each needs a different fix (C9)
  const other = {
    accepted: [OK, "policy_open"],
    "refused for another reason": [() => json(400, {}, { "x-amzn-errortype": "MessageRejected" }), "unproven_MessageRejected"],
    "a wrong key": [() => json(403, {}, { "x-amzn-errortype": "InvalidClientTokenId" }), "unproven_InvalidClientTokenId"],
    "no answer": [() => { throw new Error("x"); }, "unproven_no_answer"],
    "a very long name": [() => json(403, {}, { "x-amzn-errortype": "E".repeat(60) }), `unproven_${"E".repeat(51)}`],
  };
  for (const [name, [answer, reason]] of Object.entries(other)) for (const which of [1, 2]) {
    test(`check ${which} ${name}: failed as ${reason.slice(0, 40)}, and nothing more is sent`, async () => {
      const r = await run({ queue: [probe()], ses: (n) => (n === which ? answer() : DENIED()) });
      assert.equal(r.sent.length, which);
      assert.deepEqual(result(r), [["id-1", "failed", reason]]);
    });
  }
  test("never for a person's email, even if the content asks for it", async () => {
    for (const e of [email(1), email(1, { kind: "test", payload: payload({ test: true }) }), email(1, { payload: payload({ probe: true }) }), probe({ to_email: "person1@pulsebay.in" })]) {
      const r = await run({ queue: [e] });
      assert.equal(r.sent.length, 1);
      assert.deepEqual(r.sent[0].body.Destination.ToAddresses, [e.to_email]);
    }
  });
});

describe("mailer: its log and its answer hold no content (AC-17)", () => {
  test("record ids and result codes only", async () => {
    const r = await run({ queue: [email(1), email(2)], ses: (n) => (n === 1 ? OK() : json(400, { message: "Secret Client person2@pulsebay.in" }, { "x-amzn-errortype": "MessageRejected" })) });
    assert.deepEqual(r.lines, ["id-1 sent", "id-2 failed MessageRejected"]);
    assert.deepEqual(r.answer, { done: 2 });
  });
});

describe("mailer: index.ts and its settings", () => {
  const read = (f) => { assert.ok(existsSync(f), `${f} does not exist`); return readFileSync(f, "utf8"); };
  test("aws4fetch is an exact version with its own retries off, in Mumbai", () => {
    const code = read(join(DIR, "index.ts"));
    assert.match(code, /from "npm:aws4fetch@\d+\.\d+\.\d+"/);
    assert.match(code, /retries: 0\b/);
    assert.match(code, /region: "ap-south-1"/);
    assert.doesNotMatch(code, /Access-Control/, "no browser may call it");
  });
  test("config.toml: Supabase's own sign-in check is off for both functions, which check for themselves (08 T3)", () => {
    const toml = read(join(REPO, "supabase", "config.toml"));
    assert.match(toml, /\[functions\.mailer\]\n(#.*\n)*verify_jwt = false/);
    assert.match(toml, /\[functions\.admin\]\n(#.*\n)*verify_jwt = false/);
  });
});

describe("mailer: which key it uses for its own database", () => {
  test("the new secret key when there is one, on apikey alone; else the old service_role key", async () => {
    const { dbKey } = await load();
    assert.deepEqual(dbKey({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_made_up"}', SUPABASE_SERVICE_ROLE_KEY: "old" }), { apikey: "sb_secret_made_up" });
    for (const keys of [undefined, "", "{}", "not json", '{"default":""}']) {
      assert.deepEqual(dbKey({ SUPABASE_SECRET_KEYS: keys, SUPABASE_SERVICE_ROLE_KEY: "old" }), { apikey: "old", Authorization: "Bearer old" });
    }
    assert.equal(dbKey({}), null);
  });
});

describe("mailer: a proposal to a client (06c AC-12, F5)", () => {
  const proposal = (o = {}) => ({
    kind: "proposal", note: "", ref: "PR-00012", version_no: 1, sent_on: "2026-12-25", valid_until: "2027-01-24", contact: "Secret Client", company: "Secret Co", person: "Asha Example",
    deposit_paise: 0, notice_months: 1, term_months: null, availability_note: "", terms_text: "", monthly_paise: 100000, gst_paise: 18000, total_paise: 118000,
    lines: [{ service_name: "Seat", location_id: "a", location_name: "Example Location", per: "seat", quantity: 1, price_paise: 100000, monthly_paise: 100000, gst_percent: 18 }], locations: null,
    reply_to: ["asha@pulsebay.in", "hello@pulsebay.in"], bounce_to: "bounces@pulsebay.in", ...o,
  });
  const mail = (o) => email(1, { kind: "proposal", to_email: "client@client-co.in", payload: proposal(o), app_url: null });

  test("replies go to the sender and the shared inbox, bounces to the bounce address, and it is still from Pulsebay", async () => {
    const r = await run({ queue: [mail()] });
    assert.deepEqual(result(r), [["id-1", "sent", null]]);
    const { body } = r.sent[0];
    assert.equal(body.FromEmailAddress, "Pulsebay <hi@mail.pulsebay.in>");
    assert.deepEqual(body.Destination, { ToAddresses: ["client@client-co.in"] });
    assert.deepEqual(body.ReplyToAddresses, ["asha@pulsebay.in", "hello@pulsebay.in"]);
    assert.equal(body.FeedbackForwardingEmailAddress, "bounces@pulsebay.in");
  });
  test("no other kind sets a bounce address or takes a reply address from its content", async () => {
    const r = await run({ queue: [email(1, { payload: payload({ reply_to: ["x@x.in"], bounce_to: "x@x.in" }) })] });
    assert.deepEqual(r.sent[0].body.ReplyToAddresses, ["hello@pulsebay.in"]);
    assert.ok(!("FeedbackForwardingEmailAddress" in r.sent[0].body));
  });
  test("wrong reply or bounce addresses: failed, not sent", async () => {
    for (const o of [{ reply_to: [] }, { reply_to: null }, { reply_to: ["a@b.in\r\nBcc: x@x.in"] }, { bounce_to: "" }, { bounce_to: null }, { bounce_to: "hello" }]) {
      const r = await run({ queue: [mail(o)] });
      assert.deepEqual([r.sent.length, ...result(r)], [0, ["id-1", "failed", "bad_content"]], JSON.stringify(o));
    }
  });
  test("the hosted check's sample proposal carries both addresses to Amazon, after the policy check", async () => {
    const r = await run({ queue: [email(1, { kind: "test", to_email: SIMULATOR, payload: proposal({ test: true, probe: true }) })], ses: (n) => (n <= 2 ? DENIED() : OK()) });
    assert.equal(r.sent.length, 3);
    assert.equal(r.sent[2].body.FeedbackForwardingEmailAddress, "bounces@pulsebay.in");
    assert.deepEqual(result(r), [["id-1", "sent", null]]);
  });
  test("the log has no address, name or note", async () => {
    const r = await run({ queue: [mail({ note: "Secret note" })] });
    assert.ok(!/@|Secret/.test(r.lines.join("\n")), r.lines.join("\n"));
  });
});
