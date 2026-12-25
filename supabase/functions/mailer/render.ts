// The text of the scheduled emails (06b): a payload made by the database's email_payload() in, a
// subject, an HTML version and a plain-text version out. No network and no Deno calls, so the
// tests run it in Node.
//
// Only the fields named here are ever printed. Names are typed by people, so every value goes
// through esc() in HTML and through line() in both versions. Subjects hold counts only.
// The action wording repeats Home's (web/src/staff/actions/ActionList.tsx), because the mailer is
// deployed on its own; web/src/staff/actions/mail-wording.test.tsx compares the two.

type Item = {
  rule: string; bucket: string; due_on: string; lead_id: string; lead_ref: string; contact: string; company: string;
  proposal_id: string | null; proposal_ref: string | null; version_no: number | null; step_days: number[] | null; valid_until: string | null;
};
type Part = { n: number; rows: Item[] };
export type Digest = {
  kind: "daily_digest"; test?: boolean; name: string; day: string; overdue: Part; today: Part; week: number; approvals: number | null;
};
export type Summary = {
  kind: "monday_summary"; test?: boolean; name: string; day: string; weekly: boolean; late_days: number;
  late: { owner: string; active: boolean; n: number; oldest: string }[];
  first_contact: { in_time: number; counted: number };
  approvals: { n: number; oldest_days: number | null };
  failed_emails: number;
};
export type Payload = Digest | Summary;
export type Mail = { subject: string; html: string; text: string };

const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
/** Typed text on one line: control characters and line breaks become spaces */
// deno-lint-ignore no-control-regex
const line = (s: unknown) => String(s ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim();
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** 20 Dec 2026 */
const date = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })
  .format(new Date(`${iso}T00:00:00+05:30`));
/** "2", "2 and 5", "2, 5 and 10" */
const listOf = (days: number[]) => (days.length < 2 ? days.join("") : `${days.slice(0, -1).join(", ")} and ${days[days.length - 1]}`);

function id(value: string | null): string {
  if (!/^[0-9a-f-]{36}$/i.test(value ?? "")) throw new Error("not an id");
  return value as string;
}

/** Where the links go: an https address, or this computer's own, which dev uses */
function origin(app: unknown): string {
  const o = String(app ?? "").replace(/\/$/, "");
  if (!/^(https:\/\/[a-z0-9.-]+|http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?)$/i.test(o)) throw new Error("the app address is missing or wrong");
  return o;
}

/** What to do about one action, as Home says it, and where it opens */
export function wording(i: Item): { title: string; detail?: string; to: string } {
  const lead = `/leads/${id(i.lead_id)}`;
  const ref = line(i.proposal_ref);
  switch (i.rule) {
    case "first_contact": return { title: "Make first contact", to: lead };
    case "proposal_followup":
      return { title: `Follow up on proposal ${ref}`, detail: `Day ${listOf((i.step_days ?? []).map(Number))} · Valid until ${date(i.valid_until!)}`, to: lead };
    case "proposal_expired":
      return {
        title: i.bucket === "week" ? `Proposal ${ref} expires on ${date(i.valid_until!)}` : `Proposal ${ref} has expired`,
        detail: "Send a new version, or close the lead", to: `/proposals/${id(i.proposal_id)}/versions/${Number(i.version_no)}`,
      };
    case "close_or_extend": return { title: "Close this lead, or ask for more time", to: lead };
    case "check_back": return { title: "Check back with this lost lead", to: lead };
    default: return { title: "Follow up", to: lead };
  }
}

/** One paragraph or list entry, written once and printed in both versions */
type Block =
  | { heading: string }
  | { say: string; quiet?: boolean }
  | { link: string; to: string; button?: boolean }
  | { item: string; to?: string; more: string[] };

function digestBlocks(p: Digest): Block[] {
  const blocks: Block[] = [];
  for (const [title, part] of [["Overdue", p.overdue], ["Due today", p.today]] as const) {
    if (!part.n) continue;
    blocks.push({ heading: `${title} (${part.n})` });
    for (const i of part.rows) {
      const w = wording(i);
      const who = [line(i.contact), line(i.company)].filter(Boolean).join(", ");
      blocks.push({ item: w.title, to: w.to, more: [w.detail, `${who} (${line(i.lead_ref)})`, `Due ${date(i.due_on)}`].filter((s) => s !== undefined) });
    }
    if (part.n > part.rows.length) blocks.push({ say: `and ${part.n - part.rows.length} more` });
  }
  if (!p.overdue.n && !p.today.n) blocks.push({ say: "Nothing is overdue or due today." });
  if (p.approvals) blocks.push({ link: `${plural(p.approvals, "approval is", "approvals are")} waiting for you`, to: "/approvals" });
  if (p.week) blocks.push({ say: `${plural(p.week, "more is", "more are")} due in the next 6 days.` });
  blocks.push({ link: "Open your action list", to: "/", button: true });
  blocks.push({ say: "You get this on working days when something is due.", quiet: true });
  return blocks;
}

function summaryBlocks(p: Summary): Block[] {
  const days = plural(p.late_days, "working day");
  const { in_time, counted } = p.first_contact;
  const { n, oldest_days } = p.approvals;
  const waited = !oldest_days ? "came in today" : `has waited ${plural(oldest_days, "working day")}`;
  return [
    { heading: `More than ${days} late` },
    ...(p.late.length
      ? p.late.map((o): Block => ({ item: `${line(o.owner)}${o.active ? "" : " (no longer active)"}: ${o.n}, oldest due ${date(o.oldest)}`, more: [] }))
      : [{ say: `Nothing is more than ${days} late.` }]),
    { link: "See who is late", to: "/" },
    { heading: "First contact, leads added in the last 30 days" },
    { say: counted ? `${Math.round((100 * in_time) / counted)}% in time (${in_time} of ${counted})` : "– in time" },
    ...(counted > in_time ? [{ say: `${counted - in_time} late or missed` }] : []),
    { link: "See first contacts by location", to: "/" },
    { heading: "Approvals" },
    { say: n === 0 ? "None waiting." : `${n} waiting. ${n === 1 ? "It" : "The oldest"} ${waited}.` },
    { link: "Open approvals", to: "/approvals" },
    { heading: "Scheduled emails" },
    { say: p.failed_emails === 0 ? "None failed in the last 7 days."
      : `${plural(p.failed_emails, "failed or wasn't confirmed", "failed or weren't confirmed")} in the last 7 days.` },
    { say: "Super admins get this on the first working day of each week.", quiet: true },
  ];
}

function digestSubject(p: Digest): string {
  const due = [p.overdue.n && `${p.overdue.n} overdue`, p.today.n && `${p.today.n} due today`].filter(Boolean).join(", ");
  return due || (p.approvals ? `${plural(p.approvals, "approval")} waiting` : "Nothing due today");
}

function summarySubject(p: Summary): string {
  const late = p.late.reduce((n, o) => n + o.n, 0);
  return `${p.weekly ? "Weekly" : "Monday"} summary: ${late ? `${plural(late, "item")} late` : "nothing late"}`;
}

const LINK = "color:#2C6299;text-decoration:underline";

function toHtml(b: Block, app: string): string {
  if ("heading" in b) return `<h2 style="margin:24px 0 8px;font-size:16px;color:#1E3A54">${esc(b.heading)}</h2>`;
  if ("say" in b) return `<p style="margin:0 0 8px${b.quiet ? ";color:#4A5F73;font-size:13px" : ""}">${esc(b.say)}</p>`;
  if ("link" in b) {
    return b.button
      ? `<p style="margin:24px 0"><a href="${esc(app + b.to)}" style="display:inline-block;background:#2C6299;color:#ffffff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:600">${esc(b.link)}</a></p>`
      : `<p style="margin:0 0 8px"><a href="${esc(app + b.to)}" style="${LINK}">${esc(b.link)}</a></p>`;
  }
  const title = b.to ? `<a href="${esc(app + b.to)}" style="${LINK};font-weight:600">${esc(b.item)}</a>` : esc(b.item);
  return `<p style="margin:0 0 12px;overflow-wrap:anywhere">${[title, ...b.more.map(esc)].join("<br>\n")}</p>`;
}

function toText(b: Block, app: string): string {
  if ("heading" in b) return `\n${b.heading}\n${"-".repeat(b.heading.length)}`;
  if ("say" in b) return b.quiet ? `\n${b.say}` : b.say;
  if ("link" in b) return `${b.link}: ${app}${b.to}`;
  return [`* ${b.item}`, ...b.more.map((m) => `  ${m}`), ...(b.to ? [`  ${app}${b.to}`] : [])].join("\n");
}

/** Throws when the payload or the app's address isn't what it should be; the mailer records that as a failure. */
export function render(p: Payload, appUrl: unknown): Mail {
  const app = origin(appUrl);
  if (p.kind !== "daily_digest" && p.kind !== "monday_summary") throw new Error("unknown kind of email");
  const blocks = p.kind === "daily_digest" ? digestBlocks(p) : summaryBlocks(p);
  const hello = `Good morning${line(p.name) ? ` ${line(p.name)}` : ""},`;
  if (p.test) blocks.unshift({ say: "This is a test email." });
  const subject = `${p.test ? "Test: " : ""}${p.kind === "daily_digest" ? digestSubject(p) : summarySubject(p)}`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#EDF3F9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EDF3F9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1E3A54"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px">
<tr><td style="background:#1E3A54;padding:16px 22px;border-radius:12px 12px 0 0"><span style="font-size:20px;color:#ffffff">pulse<b>bay</b></span> <span style="font-size:13px;color:#D5E2EF">Command Centre</span></td></tr>
<tr><td style="padding:22px;font-size:15px;line-height:1.5">
<p style="margin:0 0 12px">${esc(hello)}</p>
${blocks.map((b) => toHtml(b, app)).join("\n")}
</td></tr></table>
</td></tr></table>
</body></html>
`;
  const text = `${hello}\n\n${blocks.map((b) => toText(b, app)).join("\n")}\n`;
  return { subject, html, text };
}
