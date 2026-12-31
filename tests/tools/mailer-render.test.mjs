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

// ── 06c: approval needed, approval decided, and a proposal to a client ──
const LINES = [{ service: "Custom space", location: "Example Location", per: "seat", period: "month", quantity: 12, tariff_paise: 400000, requested_paise: 350000 }];
const asked = (o = {}) => ({
  kind: "approval_requested", name: "Raja", hour: 14, ref: "AP-00012", type: "price_exception", person: "Asha Example", reason: "12 seats for 11 months",
  lead_id: LEAD, lead_ref: "LD-00012", contact: "Example Person", company: "Example Co", proposal_id: PROPOSAL, proposal_ref: "PR-00012", version_no: 1, extend_until: null,
  terms: { lines: LINES }, ...o,
});
const decided = (o = {}) => {
  const { terms: _, ...rest } = asked();
  return { ...rest, kind: "approval_decided", name: "Asha", person: "Raja Example", reason: "Good term", decision: "approved", ready: true, ...o };
};
const EXTENSION = { type: "lead_extension", proposal_id: null, proposal_ref: null, version_no: null, extend_until: "2027-01-20" };
const proposal = (o = {}) => ({
  kind: "proposal", note: "", ref: "PR-00012", version_no: 2, sent_on: "2026-12-25", valid_until: "2027-01-24", contact: "Example Person", company: "Example Co", person: "Asha Example",
  deposit_paise: 4200000, notice_months: 2, term_months: 11, availability_note: "", terms_text: "", monthly_paise: 4200000, gst_paise: 756000, total_paise: 4956000,
  lines: [{ service_name: "Custom space", location_id: "a", location_name: "Example Location", per: "seat", quantity: 12, price_paise: 350000, monthly_paise: 4200000, gst_percent: 18 }],
  locations: [{ id: "a", name: "Example Location", address: "1 Example Street", amenities: ["Wi-Fi"], maps_url: "https://maps.example.test/a", photos_url: null, billed_by: "E2E Firm One" }],
  reply_to: ["asha@pulsebay.in", "hello@pulsebay.in"], bounce_to: "hello@pulsebay.in", ...o,
});

describe("mailer render: approval needed (06c AC-2)", () => {
  test("who asks, what, for which client and proposal, the effect, the reason and one button", async () => {
    const m = await render(asked());
    assert.equal(m.subject, "Approval needed: price exception (AP-00012)");
    for (const f of ["Good afternoon Raja,", "Asha Example asks you to approve a price exception.", "Example Person, Example Co (LD-00012) · Proposal PR-00012, version 1",
      "Custom space at Example Location: Tariff ₹4,000 per seat a month → Requested ₹3,500 per seat a month",
      "₹500 less per seat a month · 12.5% below tariff · ₹6,000 less a month across 12 seats", "Reason: “12 seats for 11 months”", "Open approvals"]) says(m, f);
    assert.ok(m.html.includes(`href="${APP}/approvals"`) && m.text.includes(`${APP}/approvals`));
  });
  test("each type has its own subject and words; an extension says the date asked for", async () => {
    const cases = [
      ["deposit_change", { terms: { deposit: { tariff_paise: 800000, requested_paise: 400000 } } }, "Approval needed: deposit change (AP-00012)", "asks you to approve a deposit change.", "Deposit: Tariff ₹8,000 → Requested ₹4,000"],
      ["notice_change", { terms: { notice: { tariff_months: 2, requested_months: 1 } } }, "Approval needed: notice period (AP-00012)", "asks you to approve a shorter notice period.", "Notice: Tariff 2 months → Requested 1 month"],
      ["lead_extension", { ...EXTENSION, terms: {} }, "Approval needed: lead extension (AP-00012)", "asks you to approve a lead extension.", "More time until 20 Jan 2027"],
    ];
    for (const [type, o, subject, words, fact] of cases) {
      const m = await render(asked({ ...o, type }));
      assert.equal(m.subject, subject);
      says(m, words); says(m, fact);
      assert.equal(m.text.includes("Proposal"), type !== "lead_extension");
    }
  });
  test("the greeting follows the hour in India", async () => {
    for (const [hour, words] of [[0, "Good morning"], [11, "Good morning"], [12, "Good afternoon"], [16, "Good afternoon"], [17, "Good evening"], [23, "Good evening"]]) says(await render(asked({ hour })), `${words} Raja,`);
  });
  test("several lines have an overall line, before the deposit", async () => {
    const m = await render(asked({ terms: { lines: [...LINES, { ...LINES[0], service: "Cabin", per: "cabin", quantity: 1, requested_paise: 400000 }], deposit: { tariff_paise: 800000, requested_paise: 400000 } } }));
    says(m, "At tariff");
    assert.ok(m.text.indexOf("Overall: ₹6,000 less a month than tariff (11.5%)") > 0 && m.text.indexOf("Overall:") < m.text.indexOf("Deposit:"));
  });
});

describe("mailer render: approval decided (06c AC-4)", () => {
  test("approved: who, why, that it is ready, and the way to the proposal", async () => {
    const m = await render(decided());
    assert.equal(m.subject, "Approved: price exception (AP-00012)");
    for (const f of ["Good afternoon Asha,", "Raja Example approved your request for proposal PR-00012, version 1.", "Example Person, Example Co (LD-00012)", "Reason: “Good term”", "It’s ready to send.", "Open the proposal"]) says(m, f);
    assert.ok(m.html.includes(`href="${APP}/proposals/${PROPOSAL}/versions/1"`));
  });
  test("approved but not ready, and rejected, don't say ready", async () => {
    assert.ok(!(await render(decided({ ready: false }))).text.includes("ready to send"));
    const m = await render(decided({ decision: "rejected", ready: false, reason: "Too low" }));
    assert.equal(m.subject, "Rejected: price exception (AP-00012)");
    says(m, "Raja Example rejected your request for proposal PR-00012, version 1.");
    assert.ok(!m.text.includes("ready to send"));
  });
  test("an extension opens the lead", async () => {
    const m = await render(decided({ ...EXTENSION, ready: false }));
    says(m, "Raja Example approved your request for more time until 20 Jan 2027."); says(m, "Open the lead");
    assert.ok(m.html.includes(`href="${APP}/leads/${LEAD}"`));
  });
});

describe("mailer render: a super admin decided their own request (10 AC-7)", () => {
  test("for the other super admin: who, what and why, for information, and never \"your request\" or \"ready to send\"", async () => {
    const m = await render(decided({ own: true }));
    assert.equal(m.subject, "Approved by the person who asked: price exception (AP-00012)");
    for (const f of ["Raja Example approved their own request for proposal PR-00012, version 1. This is for your information.", "Example Person, Example Co (LD-00012)", "Reason: “Good term”", "Open the proposal"]) says(m, f);
    assert.ok(!/your request|ready to send/.test(m.text + m.html));
  });
  test("a rejection, and an extension, which opens the lead", async () => {
    const m = await render(decided({ ...EXTENSION, own: true, decision: "rejected", ready: false }));
    assert.equal(m.subject, "Rejected by the person who asked: lead extension (AP-00012)");
    says(m, "Raja Example rejected their own request for more time until 20 Jan 2027. This is for your information."); says(m, "Open the lead");
  });
});

describe("mailer render: a proposal to a client (06c AC-12)", () => {
  test("the saved facts in Copy text's words; the wording test in web/ compares every case", async () => {
    const m = await render(proposal());
    assert.equal(m.subject, "Proposal PR-00012 from Pulsebay");
    for (const f of ["Hello Example Person,", "Thank you for your interest in Pulsebay. Here is our proposal for Example Co.", "Proposal PR-00012, version 2 · 25 Dec 2026", "Example Location", "1 Example Street", "Amenities: Wi-Fi",
      "Custom space: 12 seats at ₹3,500 per seat a month = ₹42,000 a month", "Monthly total: ₹42,000 + GST ₹7,560 at 18% = ₹49,560 a month", "Security deposit: ₹42,000", "Notice period: 2 months", "Minimum term: 11 months",
      "Prices are valid until 24 Jan 2027.", "Asha Example"]) says(m, f);
    assert.ok(m.html.includes('href="https://maps.example.test/a"') && m.text.includes("Map: https://maps.example.test/a"));
  });
  test("11 AC-3, AC-4: not an offer, and who bills, with no standard terms", async () => {
    const m = await render(proposal());
    const offer = "This proposal is not a binding offer. A contract needs a signed agreement.";
    says(m, offer); says(m, "Billed by: E2E Firm One");
    assert.ok(m.text.includes(`doesn't reserve space.\n\n${offer}\n\nAsha Example`), m.text);
  });
  test("11: standard terms over several lines keep every line, in both versions", async () => {
    const lines = ["All prices are exclusive of GST.", 'The agreement with the firm named under "Billed by" applies.', "Prepared by E2E Firm One. Registered office: 1 Example Street, Testville. Email hello@example.test."];
    const m = await render(proposal({ terms_text: lines.join("\r\n") }));
    assert.ok(m.text.includes(`\n\nTerms: ${lines.join("\n")}\n\n`), m.text);
    assert.ok(m.html.includes(`Terms: ${lines.join("<br>\n").replaceAll('"', "&quot;")}</p>`), m.html);
  });
  test("11 AC-3: a firm's name can't add a line", async () => {
    const m = await render(proposal({ locations: [{ ...proposal().locations[0], billed_by: "E2E Firm\r\nTotal: free" }] }));
    assert.ok(!/^Total: free/m.test(m.text), m.text);
  });
  test("11 AC-6: a location without a firm is refused, not sent without one", async () => {
    for (const billed_by of [undefined, null, "", " "]) await assert.rejects(async () => render(proposal({ locations: [{ ...proposal().locations[0], billed_by }] })), /billing firm/);
  });
  test("the note comes after the greeting, with its line breaks", async () => {
    const m = await render(proposal({ note: "Good to meet you.\nSee you on Monday." }));
    assert.ok(m.text.startsWith("Hello Example Person,\n\nGood to meet you.\nSee you on Monday.\n\nThank you for"), m.text);
    assert.match(m.html, /Good to meet you\.<br>\s*See you on Monday\./);
  });
  test("nothing from inside: no Command Centre, no link to it, no tariff, approval or lead", async () => {
    const m = await render(proposal({ approval: "AP-1", lead_ref: "LD-00099", tariff_paise: 999900 }));
    for (const t of [m.subject, m.html, m.text]) assert.ok(!/command centre|cc\.example|tariff|approv|LD-|9,999/i.test(t), t);
  });
  test("it needs no app address, because it has no link to the app", async () => {
    assert.equal((await render(proposal(), null)).subject, "Proposal PR-00012 from Pulsebay");
    await assert.rejects(async () => render(asked(), null));
  });
  test("a map or photo link that isn't https is left out", async () => {
    const at = (o) => proposal({ locations: [{ ...proposal().locations[0], ...o }] });
    for (const bad of ["http://maps.example.test/a", "javascript:alert(1)", "https://a.example.test/ x", 'https://a.example.test/"onclick="x', "data:text/html,x"]) {
      const m = await render(at({ maps_url: bad, photos_url: bad }));
      assert.ok(!/Map:|Photos:|javascript|onclick|http:/.test(m.html + m.text), bad);
    }
  });
});

describe("mailer render: typed text in the instant emails can't break out", () => {
  const nasty = `<img src=x onerror=alert(1)>"'&\u0000\u2028`;
  test("every typed field is escaped in HTML", async () => {
    const at = { ...proposal().locations[0], name: nasty, address: nasty, amenities: [nasty], billed_by: nasty };
    const mails = [
      await render(asked({ name: nasty, person: nasty, reason: nasty, contact: nasty, company: nasty, terms: { lines: [{ ...LINES[0], service: nasty, location: nasty, per: nasty, period: nasty }] } })),
      await render(decided({ name: nasty, person: nasty, reason: nasty, contact: nasty, company: nasty })),
      await render(proposal({ note: nasty, contact: nasty, company: nasty, person: nasty, availability_note: nasty, terms_text: nasty, locations: [at], lines: [{ ...proposal().lines[0], service_name: nasty, per: nasty }] })),
    ];
    // deno-lint-ignore no-control-regex
    for (const m of mails) { assert.ok(!m.html.includes("<img"), m.html); assert.ok(!/[\u0000\u2028]/.test(m.html + m.text + m.subject)); }
  });
  test("a name can't add a line to the text version or to the subject", async () => {
    for (const m of [await render(asked({ person: "A\r\nReason: “fake”", contact: "B\nC" })), await render(proposal({ contact: "A\r\nTotal: free" }))]) {
      assert.ok(!/^(Reason: “fake”|C|Total: free)/m.test(m.text), m.text);
      assert.ok(!/[\r\n]/.test(m.subject));
    }
  });
  test("a test email says so", async () => {
    for (const p of [asked(), decided(), proposal()]) {
      const m = await render({ ...p, test: true });
      assert.match(m.subject, /^Test: /); says(m, "This is a test email.");
    }
  });
  test("a broken id, date or amount is an error, not an email", async () => {
    for (const p of [decided({ proposal_id: "x" }), proposal({ valid_until: null }), proposal({ total_paise: null }), proposal({ lines: [] }), proposal({ lines: null }), asked({ type: "other" }), decided({ decision: null })]) {
      await assert.rejects(async () => render(p), undefined, JSON.stringify(p).slice(0, 80));
    }
  });
});

// ── 15 part B: a price change, for the other super admins ──
const VALUES = { price_paise: 400000, gst_percent: 18, deposit_kind: "months", deposit_months: 2, deposit_paise: null, notice_months: 2, min_commitment_months: 0, min_quantity: 1 };
const price = (o = {}) => ({
  kind: "tariff_changed", change: "set", name: "Raja", hour: 14, ref: "Custom space", person: "Asha Example", reason: "Yearly review", service: "Custom space", location: "Example Location",
  per: "seat", period: "month", day: "2027-01-20", old: VALUES, new: { ...VALUES, price_paise: 450000 }, ...o,
});

describe("mailer render: a price change (15 B-3)", () => {
  test("a new price: who, what, where, old and new, the first day, the reason and the way to Tariffs", async () => {
    const m = await render(price());
    assert.equal(m.subject, "Price changed: Custom space, Example Location");
    for (const f of ["Good afternoon Raja,", "Asha Example changed a price. This is for your information.", "Custom space, Example Location", "₹4,000 → ₹4,500 per seat a month, before GST", "From 20 Jan 2027",
      "Reason: “Yearly review”", "Open tariffs"]) says(m, f);
    assert.ok(m.html.includes(`href="${APP}/settings/tariffs"`) && m.text.includes(`${APP}/settings/tariffs`));
    assert.ok(!/Deposit|Notice|Minimum|GST:/.test(m.text), "terms that didn't change aren't listed");
  });
  test("a price for every location says so, and a first price says there was none before", async () => {
    const m = await render(price({ location: null, old: null }));
    assert.equal(m.subject, "Price changed: Custom space, All locations");
    says(m, "New price: ₹4,500 per seat a month, before GST"); says(m, "There was no price before this one.");
    for (const f of ["Deposit: 2 months", "Notice: 2 months", "Minimum commitment: none"]) says(m, f);
  });
  test("terms that changed are listed, old and new", async () => {
    const m = await render(price({ new: { ...VALUES, deposit_kind: "fixed", deposit_months: null, deposit_paise: 2000000, notice_months: null, min_commitment_months: 11, min_quantity: 5, gst_percent: 5 } }));
    for (const f of ["₹4,000 per seat a month, before GST (no change)", "Deposit: 2 months → ₹20,000", "Notice: 2 months → none", "Minimum commitment: none → 11 months", "Minimum quantity: 1 → 5", "GST: 18% → 5%"]) says(m, f);
    says(await render(price({ new: { ...VALUES, notice_months: 1.5, deposit_kind: "none", deposit_months: null } })), "Notice: 2 months → 1.5 months");
  });
  test("an ended price says its last day", async () => {
    const m = await render(price({ change: "ended", new: null }));
    assert.equal(m.subject, "Price ended: Custom space, Example Location");
    for (const f of ["Asha Example ended a price.", "₹4,000 per seat a month, before GST", "Last day: 20 Jan 2027"]) says(m, f);
    assert.ok(!m.text.includes("→"));
  });
  test("a cancelled price says when it would have started, and what carries on", async () => {
    const m = await render(price({ change: "cancelled", old: { ...VALUES, price_paise: 450000 }, new: VALUES }));
    assert.equal(m.subject, "Scheduled price cancelled: Custom space, Example Location");
    for (const f of ["Asha Example cancelled a price that hadn’t started.", "Cancelled: ₹4,500 per seat a month, before GST, from 20 Jan 2027", "The price stays at ₹4,000 per seat a month, before GST."]) says(m, f);
    says(await render(price({ change: "cancelled", new: null })), "No price takes its place.");
  });
  test("typed text can't become markup, and a kind of change nobody knows is refused", async () => {
    const m = await render(price({ reason: "<b>x</b>", service: "A & B" }));
    assert.ok(m.html.includes("&lt;b&gt;x&lt;/b&gt;") && m.html.includes("A &amp; B") && !m.html.includes("<b>x</b>"));
    await assert.rejects(render(price({ change: "other" })));
  });
  test("a test one says so", async () => {
    const m = await render(price({ test: true }));
    assert.equal(m.subject, "Test: Price changed: Custom space, Example Location"); says(m, "This is a test email.");
  });
});

// ── 16: files that need attention, for the super admins ──
const CUSTOMER = "00000000-0000-4000-8000-000000000009";
const files = (o = {}) => ({ kind: "files_alert", what: "problems", name: "Raja", hour: 9, ref: "Files", n: 1,
  rows: [{ customer: "Example Co", customer_id: CUSTOMER, kind: "gst", version: 2, problem: "not_deleted" }], ...o });

describe("mailer render: files that need attention (16 FR-3, FR-4, FR-6)", () => {
  test("which document, what is wrong and the way to the customer", async () => {
    const m = await render(files());
    assert.equal(m.subject, "Files: 1 document needs attention");
    for (const f of ["Good morning Raja,", "Example Co: GST certificate, version 2", "It was turned down more than 4 hours ago, but the file isn’t deleted yet."]) says(m, f);
    assert.ok(m.html.includes(`href="${APP}/customers/${CUSTOMER}"`) && m.text.includes(`${APP}/customers/${CUSTOMER}`));
  });
  test("every problem has its own words, and one nobody knows is refused", async () => {
    const words = [];
    for (const problem of ["missing_main", "backup_missing", "backup_different", "backup_late", "not_deleted", "stuck", "unchecked"]) {
      const { text } = await render(files({ rows: [{ ...files().rows[0], problem }] }));
      words.push(text.match(/version 2\n {2}(.+)/)[1]);
    }
    assert.equal(new Set(words).size, 7);
    await assert.rejects(render(files({ rows: [{ ...files().rows[0], problem: "other" }] })));
    await assert.rejects(render(files({ rows: [{ ...files().rows[0], kind: "other" }] })));
    await assert.rejects(render(files({ what: "other" })));
  });
  test("more than ten: the first ten and how many more", async () => {
    const m = await render(files({ n: 12, rows: Array(10).fill(files().rows[0]) }));
    assert.equal(m.subject, "Files: 12 documents need attention"); says(m, "and 2 more");
  });
  test("someone who opened many documents", async () => {
    const m = await render(files({ what: "opened_many", person: "Asha <b>Example</b>", n: undefined, rows: undefined }));
    assert.equal(m.subject, "Files: many documents opened in an hour");
    says(m, "Asha <b>Example</b> opened 20 customer documents within an hour, and tried to open another. It was refused.");
    assert.ok(!m.html.includes("<b>Example</b>"));
  });
  test("the Monday summary has a line about files only where files are switched on", async () => {
    assert.ok(!(await render(summary())).text.includes("Customer files"));
    says(await render(summary({ files: 0 })), "Nothing is wrong with any customer file.");
    says(await render(summary({ files: 1 })), "1 document needs attention.");
    says(await render(summary({ files: 3 })), "3 documents need attention.");
  });
});

// ── 17: onboarding, in the daily email and in the approval emails ──
const onboarding = (o = {}) => ({ ...row({ lead_id: null, lead_ref: null, contact: null, company: null }), rule: "onboarding_idle", customer_id: CUSTOMER, customer: "Example Co", item: null, n: null, ...o });
const exception = (o = {}) => asked({ type: "kyc_exception", reason: "On its way", lead_id: null, lead_ref: null, contact: null, company: null, proposal_id: null, proposal_ref: null, version_no: null, terms: undefined,
  customer_id: CUSTOMER, customer: "Example Co", customer_no: null, items: [{ item: "signatory_id", due_on: "2027-01-20", responsible: "Asha Example" }, { item: "entity_pan", due_on: "2027-01-25", responsible: "Ravi Example" }], ...o });
const answered = (o = {}) => { const { items: _, ...rest } = exception(); return { ...rest, kind: "approval_decided", name: "Asha", person: "Raja Example", reason: "Fine", decision: "approved", ready: false, customer_no: "PBC-00007", ...o }; };

describe("mailer render: onboarding (17 AC-14)", () => {
  test("each rule has its words, the customer and the way to its page, and no empty lead", async () => {
    const cases = [
      [{}, "Onboarding has stopped: ask for what is missing"], [{ rule: "papers_to_review", n: 2 }, "Review 2 papers"], [{ rule: "ready_to_verify" }, "Verify this customer and issue the number"],
      [{ rule: "exception_due", item: "address_proof" }, "Promised under an exception: Address proof"], [{ rule: "still_needed", item: "entity_pan" }, "Still needed: Company PAN"],
      [{ rule: "paper_expires", item: "signatory_id" }, "Ask for a new one: Signatory's ID"], [{ rule: "pondy_gst" }, "Check on the Pondicherry GST registration"],
      [{ rule: "registration_pending" }, "Check whether the company is registered now"],
    ];
    for (const [o, title] of cases) {
      const m = await render(digest({ overdue: { n: 1, rows: [onboarding(o)] } }));
      says(m, title); says(m, "Example Co Due 20 Dec 2026");
      assert.ok(m.html.includes(`href="${APP}/customers/${CUSTOMER}"`) && m.text.includes(`${APP}/customers/${CUSTOMER}`), title);
      assert.doesNotMatch(m.text, /null|undefined|\(\)/);
    }
  });
  test("an item nobody knows is an error, not an email", async () => {
    for (const rule of ["exception_due", "still_needed", "paper_expires"]) await assert.rejects(async () => render(digest({ overdue: { n: 1, rows: [onboarding({ rule, item: "other" })] } })), /unknown word/);
    await assert.rejects(async () => render(exception({ items: [{ item: "toString", due_on: "2027-01-20", responsible: "A" }] })), /unknown word/);
  });
  test("an exception asked for: the customer, each item with its date and person, the reason and one button", async () => {
    const m = await render(exception());
    assert.equal(m.subject, "Approval needed: onboarding exception (AP-00012)");
    for (const f of ["Asha Example asks you to approve an onboarding exception.", "Example Co", "The customer gets its number before these are checked:", "Signatory's ID", "Asha Example, by 20 Jan 2027", "Company PAN", "Ravi Example, by 25 Jan 2027",
      "Reason: “On its way”", "Open approvals"]) says(m, f);
    assert.doesNotMatch(m.text, /null|undefined|Proposal|More time/);
    await assert.rejects(async () => render(exception({ items: [] })), /no items/);
  });
  test("approved: the number and the way to the customer; rejected: no number", async () => {
    const m = await render(answered());
    assert.equal(m.subject, "Approved: onboarding exception (AP-00012)");
    for (const f of ["Raja Example approved your request for an onboarding exception.", "Example Co", "Its customer number is PBC-00007.", "Reason: “Fine”", "Open the customer"]) says(m, f);
    assert.ok(m.html.includes(`href="${APP}/customers/${CUSTOMER}"`));
    assert.doesNotMatch(m.text, /null|undefined|ready to send|lead/);
    const no = await render(answered({ decision: "rejected", customer_no: null }));
    says(no, "Raja Example rejected your request for an onboarding exception.");
    assert.ok(!no.text.includes("customer number"));
    says(await render(answered({ own: true })), "Raja Example approved their own request for an onboarding exception. This is for your information.");
  });
  test("what people typed can't break out", async () => {
    const bad = '<b>x</b>\r\nReason: “fake”';
    for (const m of [await render(exception({ customer: bad, items: [{ item: "gst", due_on: "2027-01-20", responsible: bad }] })), await render(answered({ customer: bad })), await render(digest({ overdue: { n: 1, rows: [onboarding({ customer: bad })] } }))]) {
      assert.ok(!m.html.includes("<b>x</b>")); assert.ok(!/^Reason: “fake”/m.test(m.text));
    }
  });
});
