// 06b AC-7 to AC-11, AC-20: the text of the scheduled emails, from supabase/functions/mailer/render.ts.
// Pure text in, text out: nothing here touches a network. Every person, company and ref is made up.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "supabase", "functions", "mailer", "render.ts");
const APP = "https://cc.example.test";
const render = async (payload, app = APP) => {
  assert.ok(existsSync(FILE), "supabase/functions/mailer/render.ts does not exist");
  return (await import(pathToFileURL(FILE).href)).render(payload, app);
};
const LEAD = "00000000-0000-4000-8000-000000000001";
const PROPOSAL = "00000000-0000-4000-8000-000000000002";
const row = (o = {}) => ({
  rule: "follow_up", bucket: "overdue", due_on: "2026-12-20", lead_id: LEAD, lead_ref: "LD-00012", contact: "Example Person", company: "Example Co",
  proposal_id: null, proposal_ref: null, version_no: null, step_days: null, valid_until: null, ...o,
});
const digest = (o = {}) => ({
  kind: "daily_digest", name: "Asha", day: "2026-12-24", overdue: { n: 0, rows: [] }, today: { n: 0, rows: [] }, week: 0, approvals: null, ...o,
});
const part = (n, o = {}) => ({ n, rows: Array.from({ length: Math.min(n, 15) }, (_, i) => row({ lead_ref: `LD-${String(i + 1).padStart(5, "0")}`, ...o })) });
const summary = (o = {}) => ({
  kind: "monday_summary", name: "Sankar", day: "2026-12-28", weekly: false, late_days: 3,
  late: [{ owner: "Asha Example", active: true, n: 5, oldest: "2026-12-02" }, { owner: "Ravi Example", active: false, n: 2, oldest: "2026-12-10" }],
  first_contact: { in_time: 8, counted: 10 }, approvals: { n: 3, oldest_days: 5 }, failed_emails: 2, ...o,
});
/** The HTML as a reader sees it: tags dropped, entities read, spaces collapsed */
const seen = (html) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ")
  .replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const flat = (text) => text.replace(/\s+/g, " ");
/** A fact is in both versions */
const says = (mail, fact) => {
  assert.ok(seen(mail.html).includes(fact), `HTML lacks "${fact}":\n${seen(mail.html)}`);
  assert.ok(flat(mail.text).includes(fact), `text lacks "${fact}":\n${mail.text}`);
};

describe("mailer render: the daily digest (AC-7, AC-8)", () => {
  test("subjects hold the counts, whichever parts there are", async () => {
    const subject = async (o) => (await render(digest(o))).subject;
    assert.equal(await subject({ overdue: part(3), today: part(2) }), "3 overdue, 2 due today");
    assert.equal(await subject({ overdue: part(1) }), "1 overdue");
    assert.equal(await subject({ today: part(1) }), "1 due today");
    assert.equal(await subject({ approvals: 2 }), "2 approvals waiting");
    assert.equal(await subject({ approvals: 1 }), "1 approval waiting");
    assert.equal(await subject({ overdue: part(1), approvals: 4 }), "1 overdue");
    assert.equal(await subject({}), "Nothing due today");
  });

  test("greeting, both parts with their counts, each row's action, client, ref and due date, and the week line", async () => {
    const m = await render(digest({
      overdue: { n: 1, rows: [row({ rule: "first_contact" })] },
      today: { n: 1, rows: [row({ bucket: "today", due_on: "2026-12-24", contact: "Second Person", company: "", lead_ref: "LD-00013" })] }, week: 4,
    }));
    for (const f of ["Good morning Asha,", "Overdue (1)", "Make first contact", "Example Person, Example Co (LD-00012)", "Due 20 Dec 2026",
      "Due today (1)", "Second Person (LD-00013)", "4 more are due in the next 6 days."]) says(m, f);
  });

  test("every rule has its own words and link", async () => {
    const p = { proposal_id: PROPOSAL, proposal_ref: "PR-00004", version_no: 2, valid_until: "2026-12-19" };
    const cases = [
      [row({ rule: "first_contact" }), "Make first contact", `/leads/${LEAD}`],
      [row({ rule: "proposal_followup", ...p, step_days: [2, 5, 10], valid_until: "2027-01-10" }), "Follow up on proposal PR-00004", `/leads/${LEAD}`],
      [row({ rule: "proposal_expired", ...p }), "Proposal PR-00004 has expired", `/proposals/${PROPOSAL}/versions/2`],
      [row({ rule: "close_or_extend" }), "Close this lead, or ask for more time", `/leads/${LEAD}`],
      [row({ rule: "check_back" }), "Check back with this lost lead", `/leads/${LEAD}`],
      [row({ rule: "follow_up" }), "Follow up", `/leads/${LEAD}`],
    ];
    for (const [r, title, path] of cases) {
      const m = await render(digest({ overdue: { n: 1, rows: [r] } }));
      says(m, title);
      assert.ok(m.html.includes(`href="${APP}${path}"`), `${r.rule}: no link to ${path}`);
      assert.ok(m.text.includes(`${APP}${path}`), `${r.rule}: no address in the text`);
    }
    const plan = await render(digest({ overdue: { n: 1, rows: [cases[1][0]] } }));
    says(plan, "Day 2, 5 and 10 · Valid until 10 Jan 2027");
    says(await render(digest({ overdue: { n: 1, rows: [cases[2][0]] } })), "Send a new version, or close the lead");
  });

  test("more than 15 in a part: 15 rows, then the true number left", async () => {
    const m = await render(digest({ overdue: part(40), today: part(15) }));
    says(m, "Overdue (40)");
    says(m, "and 25 more");
    assert.equal(m.text.match(/more$/gm)?.length, 1, "only the longer part says how many more");
    assert.equal(m.html.match(/LD-\d{5}/g).length, 30);
  });

  test("the approvals line only when there are some, linked to Approvals", async () => {
    const m = await render(digest({ approvals: 2 }));
    says(m, "2 approvals are waiting for you");
    assert.ok(m.html.includes(`href="${APP}/approvals"`));
    says(await render(digest({ approvals: 1 })), "1 approval is waiting for you");
    for (const approvals of [0, null]) assert.doesNotMatch((await render(digest({ overdue: part(1), approvals }))).text, /approval/);
  });

  test("one more, and none, in the week", async () => {
    says(await render(digest({ overdue: part(1), week: 1 })), "1 more is due in the next 6 days.");
    assert.doesNotMatch((await render(digest({ overdue: part(1) }))).text, /next 6 days/);
  });

  test("the footer says why it came, and there is a link to the action list", async () => {
    const m = await render(digest({ today: part(1) }));
    says(m, "You get this on working days when something is due.");
    says(m, "Open your action list");
    assert.ok(m.html.includes(`href="${APP}/"`));
  });
});

describe("mailer render: the Monday summary (AC-9)", () => {
  test("subject: how many are late, or nothing; Weekly when Monday was a holiday", async () => {
    const subject = async (o) => (await render(summary(o))).subject;
    assert.equal(await subject(), "Monday summary: 7 items late");
    assert.equal(await subject({ late: [{ owner: "A", active: true, n: 1, oldest: "2026-12-02" }] }), "Monday summary: 1 item late");
    assert.equal(await subject({ late: [] }), "Monday summary: nothing late");
    assert.equal(await subject({ weekly: true }), "Weekly summary: 7 items late");
  });

  test("the four parts, in order, with their figures", async () => {
    const m = await render(summary());
    for (const f of ["More than 3 working days late", "Asha Example: 5, oldest due 2 Dec 2026", "Ravi Example (no longer active): 2, oldest due 10 Dec 2026",
      "80% in time (8 of 10)", "2 late or missed", "3 waiting. The oldest has waited 5 working days.", "2 failed or weren't confirmed in the last 7 days."]) says(m, f);
    const at = ["working days late", "First contact", "Approvals", "Scheduled emails"].map((h) => m.text.indexOf(h));
    assert.deepEqual(at, [...at].sort((a, b) => a - b));
    assert.ok(at.every((i) => i >= 0));
    assert.ok(m.html.includes(`href="${APP}/approvals"`) && m.html.includes(`href="${APP}/"`));
  });

  test("all well: each part says so", async () => {
    const m = await render(summary({ late: [], late_days: 1, first_contact: { in_time: 0, counted: 0 }, approvals: { n: 0, oldest_days: null }, failed_emails: 0 }));
    for (const f of ["Nothing is more than 1 working day late.", "– in time", "None waiting.", "None failed in the last 7 days."]) says(m, f);
    assert.doesNotMatch(m.text, /NaN|null|undefined/);
  });

  test("one of each reads properly", async () => {
    const m = await render(summary({ approvals: { n: 1, oldest_days: 0 }, failed_emails: 1 }));
    says(m, "1 waiting. It came in today.");
    says(m, "1 failed or wasn't confirmed in the last 7 days.");
  });
});

describe("mailer render: safe text and privacy (AC-10, AC-11)", () => {
  test("names people typed show exactly as typed, and can't add markup, links or lines", async () => {
    const contact = '<b>A & B</b> "x" \'y\'';
    const m = await render(digest({ name: "<i>Z</i>", overdue: { n: 1, rows: [row({ contact, company: "Two\r\nLines\tCo", lead_ref: "LD-00012" })] } }));
    says(m, contact);
    says(m, "Good morning <i>Z</i>,");
    assert.ok(!m.html.includes("<b>A & B</b>") && !m.html.includes("<i>Z</i>"));
    assert.ok(m.text.includes("Two Lines Co"), "a line break in a name stays on its line");
    const s = await render(summary({ late: [{ owner: "<script>x</script>", active: true, n: 1, oldest: "2026-12-02" }] }));
    says(s, "<script>x</script>: 1");
    assert.ok(!s.html.includes("<script"));
  });

  test("the subject never holds a name, and has no line break", async () => {
    for (const p of [digest({ overdue: part(2) }), summary()]) {
      const { subject } = await render(p);
      assert.doesNotMatch(subject, /Example|Asha|Ravi|Sankar|LD-|\n|\r/);
    }
  });

  test("a field that shouldn't be there is never printed", async () => {
    const extra = { mobile: "98765 00000", email: "client@example.test", budget_paise: 1300000, note: "private note", reason: "private reason" };
    const d = await render({ ...digest({ overdue: { n: 1, rows: [row(extra)] } }), ...extra });
    const s = await render({ ...summary(), ...extra });
    for (const m of [d, s]) for (const v of Object.values(extra)) assert.ok(!`${m.subject}${m.html}${m.text}`.includes(String(v)), `printed ${v}`);
  });

  test("no images, scripts or outside addresses; every link goes to the app", async () => {
    for (const p of [digest({ overdue: part(2), approvals: 1 }), summary()]) {
      const { html } = await render(p);
      assert.doesNotMatch(html, /<img|<script|url\(|@import/);
      for (const [, href] of html.matchAll(/href="([^"]*)"/g)) assert.ok(href.startsWith(`${APP}/`), href);
    }
  });

  test("an app address that isn't a plain https origin is refused", async () => {
    for (const bad of ["", null, "http://cc.example.test", "javascript:alert(1)", 'https://x.example.test/"><b>', "https://u:p@x.example.test"]) {
      await assert.rejects(async () => render(digest({ overdue: part(1) }), bad), /app address/, String(bad));
    }
    const m = await render(digest({ overdue: part(1) }), `${APP}/`);
    assert.ok(!m.html.includes(`${APP}//`));
  });

  test("a laptop's own address is accepted, as dev uses one; nothing that only looks like it is", async () => {
    for (const app of ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost"]) {
      const { html, text } = await render(digest({ overdue: part(1) }), app);
      assert.ok(html.includes(`href="${app}/leads/`), app);
      assert.ok(text.includes(`${app}/leads/`), app);
    }
    for (const bad of ["http://localhost.example.test", "http://localhost:5173.example.test", "http://localhost@x.example.test", "http://localhost:", "http://127.0.0.2:5173", 'http://localhost:5173/"><b>']) {
      await assert.rejects(async () => render(digest({ overdue: part(1) }), bad), /app address/, bad);
    }
  });

  test("an id that isn't an id is refused", async () => {
    await assert.rejects(async () => render(digest({ overdue: { n: 1, rows: [row({ lead_id: 'x" onclick="' })] } })), /id/);
  });
});

describe("mailer render: a test email (AC-20)", () => {
  test("says Test in the subject and in the email, and reads like the real one", async () => {
    const d = await render({ ...digest({ overdue: part(1) }), test: true });
    assert.equal(d.subject, "Test: 1 overdue");
    says(d, "This is a test email.");
    assert.equal((await render({ ...summary(), test: true })).subject, "Test: Monday summary: 7 items late");
    assert.doesNotMatch((await render(digest({ overdue: part(1) }))).text, /test email/);
  });
  test("an empty test digest says so", async () => {
    says(await render({ ...digest(), test: true }), "Nothing is overdue or due today.");
  });
  test("an unknown kind is refused", async () => {
    await assert.rejects(async () => render({ kind: "other" }), /kind/);
  });
});
