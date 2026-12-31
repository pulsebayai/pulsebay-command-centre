// The text of every email: a payload made by the database in (email_payload() for the scheduled
// ones, 06b; email_approval_payload() and email_client_payload() for the instant ones, 06c), a
// subject, an HTML version and a plain-text version out. No network and no Deno calls, so the
// tests run it in Node.
//
// Only the fields named here are ever printed. Names are typed by people, so every value goes
// through esc() in HTML and through line() in both versions. Subjects hold counts
// and references only.
// The action wording repeats Home's (web/src/staff/actions/ActionList.tsx), because the mailer is
// deployed on its own; web/src/staff/actions/mail-wording.test.tsx compares the two. For the same
// reason a proposal repeats "Copy text" (web/src/staff/proposals/text.ts), and an approval repeats the
// Approvals page's effect (web/src/staff/approvals/effect.ts); proposals/mail-text.test.tsx compares those.

type Item = {
  rule: string; bucket: string; due_on: string; lead_id: string; lead_ref: string; contact: string; company: string;
  proposal_id: string | null; proposal_ref: string | null; version_no: number | null; step_days: number[] | null; valid_until: string | null;
  /** Only on a row about a customer (17), which has no lead */
  customer_id?: string; customer?: string; item?: string | null; n?: number | null;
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
  /** Documents that need attention (16). Absent while customer files are switched off */
  files?: number;
};
type Terms = {
  lines?: { service: string; location: string; per: string; period: string; quantity?: number; tariff_paise: number; requested_paise: number }[];
  deposit?: { tariff_paise: number; requested_paise: number; tariff_months?: number; requested_months?: number };
  notice?: { tariff_months: number; requested_months: number };
};
type Approval = {
  test?: boolean; name: string; hour: number; ref: string; type: string; person: string; reason: string;
  lead_id: string; lead_ref: string; contact: string; company: string;
  proposal_id: string | null; proposal_ref: string | null; version_no: number | null; extend_until: string | null;
  /** Only on an onboarding exception (17), which has no lead */
  customer_id?: string; customer?: string; customer_no?: string | null;
};
export type Asked = Approval & { kind: "approval_requested"; terms: Terms; items?: { item: string; due_on: string; responsible: string }[] };
export type Decided = Approval & { kind: "approval_decided"; decision: string; ready: boolean; /** decided by the person who asked, told to the other super admins */ own?: boolean };
export type Proposal = {
  kind: "proposal"; test?: boolean; note: string; ref: string; version_no: number; sent_on: string; valid_until: string; contact: string; company: string; person: string;
  deposit_paise: number; notice_months: number; term_months: number | null; availability_note: string; terms_text: string; monthly_paise: number; gst_paise: number; total_paise: number;
  lines: { service_name: string; location_id: string; location_name: string; per: string; quantity: number; price_paise: number; monthly_paise: number; gst_percent: number }[];
  locations: { id: string; name: string; address: string; amenities: string[]; maps_url: string | null; photos_url: string | null; billed_by: string }[] | null;
  reply_to: string[]; bounce_to: string;
};
type Price = {
  price_paise: number; gst_percent: number; deposit_kind: string; deposit_months: number | null; deposit_paise: number | null; notice_months: number | null;
  min_commitment_months: number; min_quantity: number;
};
export type PriceChange = {
  kind: "tariff_changed"; test?: boolean; change: string; name: string; hour: number; ref: string; person: string; reason: string; service: string; location: string | null;
  per: string; period: string; day: string; old: Price | null; new: Price | null;
};
export type FilesAlert = {
  kind: "files_alert"; test?: boolean; name: string; hour: number; ref: string; what: string; person?: string; n?: number;
  rows?: { customer: string; customer_id: string; kind: string; version: number; problem: string }[];
};
export type Payload = Digest | Summary | Asked | Decided | PriceChange | FilesAlert | Proposal;
export type Mail = { subject: string; html: string; text: string };

const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
/** Typed text on one line: control characters and line breaks become spaces */
// deno-lint-ignore no-control-regex
const line = (s: unknown) => String(s ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim();
/** Typed text that may have several lines */
const para = (s: unknown) => String(s ?? "").split(/\r\n|\n/).map(line).join("\n").trim();
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** 20 Dec 2026 */
const date = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })
  .format(new Date(`${iso}T00:00:00+05:30`));
/** ₹13,000, with paise only when there are any */
function rupees(paise: number): string {
  if (!Number.isFinite(paise)) throw new Error("not an amount");
  const r = paise / 100;
  return "₹" + r.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 });
}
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

function known(words: Record<string, string>, key: string): string {
  if (!Object.hasOwn(words, key)) throw new Error("unknown word");
  return words[key];
}

/** The items of the onboarding checklist, as the customer page says them (web/src/staff/customers/items.ts); mail-wording.test.tsx compares the two */
export const ITEMS: Record<string, string> = {
  company_type: "Company type", company_details: "Company details", incorporation: "Incorporation certificate", entity_pan: "Company PAN", proprietor_pan: "Proprietor's PAN",
  partnership_deed: "Partnership deed", signatory_id: "Signatory's ID", signing_authority: "Signing authority", address_proof: "Address proof", reference: "Local reference contact",
  gst: "GST certificate", udyam: "Udyam certificate",
};

function customerWording(i: Item): { title: string; detail?: string; to: string } {
  const to = `/customers/${id(i.customer_id!)}`;
  const item = () => known(ITEMS, String(i.item));
  switch (i.rule) {
    case "onboarding_idle": return { title: "Onboarding has stopped: ask for what is missing", to };
    case "papers_to_review": return { title: `Review ${plural(Number(i.n), "paper")}`, detail: "Waiting for any verifier", to };
    case "ready_to_verify": return { title: "Verify this customer and issue the number", detail: "Waiting for any verifier", to };
    case "exception_due": return { title: `Promised under an exception: ${item()}`, to };
    case "still_needed": return { title: `Still needed: ${item()}`, to };
    case "paper_expires": return { title: `Ask for a new one: ${item()}`, detail: "The one on file expires soon, or has expired", to };
    case "pondy_gst": return { title: "Check on the Pondicherry GST registration", to };
    case "registration_pending": return { title: "Check whether the company is registered now", to };
    default: throw new Error("unknown rule");
  }
}

/** What to do about one action, as Home says it, and where it opens */
export function wording(i: Item): { title: string; detail?: string; to: string } {
  if (i.customer_id) return customerWording(i);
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
      const who = i.customer_id ? line(i.customer) : `${[line(i.contact), line(i.company)].filter(Boolean).join(", ")} (${line(i.lead_ref)})`;
      blocks.push({ item: w.title, to: w.to, more: [w.detail, who, `Due ${date(i.due_on)}`].filter((s) => s !== undefined) });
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
    ...(p.files === undefined ? [] : [{ heading: "Customer files" }, { say: p.files ? needAttention(p.files) + "." : "Nothing is wrong with any customer file." }]),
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

// ── Approvals ──

const TYPES: Record<string, { subject: string; words: string }> = {
  lead_extension: { subject: "lead extension", words: "a lead extension" },
  price_exception: { subject: "price exception", words: "a price exception" },
  deposit_change: { subject: "deposit change", words: "a deposit change" },
  notice_change: { subject: "notice period", words: "a shorter notice period" },
  kyc_exception: { subject: "onboarding exception", words: "an onboarding exception" },
};

/** What a request would change, line by line */
export function effect(terms: Terms): { rows: { line1: string; line2: string }[]; overall?: string } {
  const pct = (t: number, r: number) => String(Math.round((Math.abs(t - r) / t) * 1000) / 10);
  const months = (n?: number) => (n == null ? "" : ` (${plural(n, "month")})`);
  const lines = terms.lines ?? [];
  const rows = lines.map((l) => {
    const t = l.tariff_paise, r = l.requested_paise, q = l.quantity ?? 1;
    const per = line(l.per), period = line(l.period), unit = `per ${per} a ${period}`;
    const [word, side] = r < t ? ["less", "below"] : ["more", "above"];
    return {
      line1: `${line(l.service)} at ${line(l.location)}: Tariff ${rupees(t)} ${unit} → Requested ${rupees(r)} ${unit}`,
      line2: r === t ? "At tariff" : `${rupees(Math.abs(t - r))} ${word} ${unit} · ${pct(t, r)}% ${side} tariff`
        + (q > 1 ? ` · ${rupees(Math.abs(t - r) * q)} ${word} a ${period} across ${plural(q, per)}` : ""),
    };
  });
  let overall: string | undefined;
  if (lines.length >= 2) {
    const total = lines.reduce((s, l) => s + l.tariff_paise * (l.quantity ?? 1), 0);
    const diff = total - lines.reduce((s, l) => s + l.requested_paise * (l.quantity ?? 1), 0);
    overall = diff === 0 ? "Overall: same as tariff"
      : `Overall: ${rupees(Math.abs(diff))} ${diff > 0 ? "less" : "more"} a ${line(lines[0].period)} than tariff (${pct(total, total - diff)}%)`;
  }
  if (terms.deposit) {
    const { tariff_paise: t, requested_paise: r, tariff_months, requested_months } = terms.deposit;
    rows.push({
      line1: `Deposit: Tariff ${rupees(t)}${months(tariff_months)} → Requested ${rupees(r)}${months(requested_months)}`,
      line2: `${rupees(Math.abs(t - r))} ${r < t ? "less" : "more"} than the tariff deposit`,
    });
  }
  if (terms.notice) {
    const { tariff_months: t, requested_months: r } = terms.notice;
    rows.push({ line1: `Notice: Tariff ${plural(t, "month")} → Requested ${plural(r, "month")}`, line2: `${plural(t - r, "month")} shorter than the tariff` });
  }
  return overall === undefined ? { rows } : { rows, overall };
}

/** "Example Person, Example Co (LD-00012)" */
const client = (p: Approval) => p.customer_id ? line(p.customer) : [[line(p.contact), line(p.company)].filter(Boolean).join(", "), p.lead_ref && `(${line(p.lead_ref)})`].filter(Boolean).join(" ");
const proposalName = (p: Approval) => `${line(p.proposal_ref)}, version ${Number(p.version_no)}`;

function askedBlocks(p: Asked): Block[] {
  if (p.type === "kyc_exception") {
    if (!p.items?.length) throw new Error("no items");
    return [
      { say: `${line(p.person)} asks you to approve ${TYPES[p.type].words}.` },
      { say: client(p) },
      { say: "The customer gets its number before these are checked:" },
      // The kind of paper only, never whose it is
      ...p.items.map((i): Block => ({ item: known(ITEMS, i.item), more: [`${line(i.responsible)}, by ${date(i.due_on)}`] })),
      { say: `Reason: “${line(p.reason)}”` },
      { link: "Open approvals", to: "/approvals", button: true },
    ];
  }
  const { rows, overall } = effect(p.terms);
  const prices = p.terms.lines?.length ?? 0;
  const item = (r: { line1: string; line2: string }): Block => ({ item: r.line1, more: [r.line2] });
  return [
    { say: `${line(p.person)} asks you to approve ${TYPES[p.type].words}.` },
    { say: [client(p), p.proposal_id && `Proposal ${proposalName(p)}`].filter(Boolean).join(" · ") },
    ...(p.extend_until ? [{ say: `More time until ${date(p.extend_until)}` }] : []),
    ...rows.slice(0, prices).map(item),
    ...(overall ? [{ say: overall }] : []),
    ...rows.slice(prices).map(item),
    { say: `Reason: “${line(p.reason)}”` },
    { link: "Open approvals", to: "/approvals", button: true },
  ];
}

function decidedBlocks(p: Decided): Block[] {
  const what = p.customer_id ? TYPES[p.type].words : p.proposal_id ? `proposal ${proposalName(p)}` : `more time until ${date(p.extend_until!)}`;
  return [
    { say: p.own ? `${line(p.person)} ${p.decision} their own request for ${what}. This is for your information.` : `${line(p.person)} ${p.decision} your request for ${what}.` },
    { say: client(p) },
    { say: `Reason: “${line(p.reason)}”` },
    ...(p.customer_id && p.decision === "approved" && p.customer_no ? [{ say: `Its customer number is ${line(p.customer_no)}.` }] : []),
    ...(p.ready && !p.own ? [{ say: "It’s ready to send." }] : []),
    p.customer_id ? { link: "Open the customer", to: `/customers/${id(p.customer_id)}`, button: true }
      : p.proposal_id ? { link: "Open the proposal", to: `/proposals/${id(p.proposal_id)}/versions/${Number(p.version_no)}`, button: true }
      : { link: "Open the lead", to: `/leads/${id(p.lead_id)}`, button: true },
  ];
}

function approvalSubject(p: Asked | Decided): string {
  if (!TYPES[p.type]) throw new Error("unknown type of approval");
  if (p.kind === "approval_decided" && p.decision !== "approved" && p.decision !== "rejected") throw new Error("unknown decision");
  const start = p.kind === "approval_requested" ? "Approval needed" : p.decision === "approved" ? "Approved" : "Rejected";
  const by = p.kind === "approval_decided" && p.own ? " by the person who asked" : "";
  return `${start}${by}: ${TYPES[p.type].subject} (${line(p.ref)})`;
}

// ── A proposal, to the client: no link to Command Centre and nothing from inside ──

const https = (url: unknown) => (/^https:\/\/[^\s"'<>]+$/i.test(String(url ?? "")) ? String(url) : null);

/** Paragraphs of lines, as "Copy text" has them. `look` only matters in HTML */
type Para = { look?: "place" | "list"; lines: string[] };

function clientParas(p: Proposal): Para[] {
  if (!p.lines?.length) throw new Error("no lines");
  const paras: Para[] = [{ lines: [line(p.contact) ? `Hello ${line(p.contact)},` : "Hello,"] }];
  if (para(p.note)) paras.push({ lines: para(p.note).split("\n") });
  paras.push({ lines: [`Thank you for your interest in Pulsebay. Here is our proposal for ${line(p.company) || "you"}.`] });
  paras.push({ lines: [`Proposal ${line(p.ref)}, version ${Number(p.version_no)} · ${date(p.sent_on)}`] });
  for (const place of new Set(p.lines.map((l) => l.location_id))) {
    const here = p.lines.filter((l) => l.location_id === place);
    const at = p.locations?.find((x) => x.id === place);
    // The database refuses to send without a firm; this is the last check (11)
    if (at && !line(at.billed_by)) throw new Error("no billing firm");
    const maps = https(at?.maps_url), photos = https(at?.photos_url);
    paras.push({ look: "place", lines: [
      line(at?.name) || line(here[0].location_name),
      ...(line(at?.address) ? [line(at?.address)] : []),
      ...(at?.amenities?.length ? [`Amenities: ${at.amenities.map(line).join(", ")}`] : []),
      ...(maps ? [`Map: ${maps}`] : []), ...(photos ? [`Photos: ${photos}`] : []),
      ...(at ? [`Billed by: ${line(at.billed_by)}`] : []),
    ] });
    paras.push({ look: "list", lines: here.map((l) =>
      `- ${line(l.service_name)}: ${plural(l.quantity, line(l.per))} at ${rupees(l.price_paise)} per ${line(l.per)} a month = ${rupees(l.monthly_paise)} a month`) });
  }
  const rates = new Set(p.lines.map((l) => Number(l.gst_percent)));
  paras.push({ lines: [
    `Monthly total: ${rupees(p.monthly_paise)} + GST ${rupees(p.gst_paise)}${rates.size === 1 ? ` at ${[...rates][0]}%` : ""} = ${rupees(p.total_paise)} a month`,
    `Security deposit: ${p.deposit_paise === 0 ? "None" : rupees(p.deposit_paise)}`,
    `Notice period: ${plural(Number(p.notice_months), "month")}`,
    ...(p.term_months == null ? [] : [`Minimum term: ${plural(Number(p.term_months), "month")}`]),
  ] });
  paras.push({ lines: [`Prices are valid until ${date(p.valid_until)}. Space is subject to availability on a first-come, first-served basis and is reserved only once the security deposit is received. A confirmation, purchase order or token payment doesn't reserve space.`] });
  paras.push({ lines: ["This proposal is not a binding offer. A contract needs a signed agreement."] });
  if (para(p.availability_note)) paras.push({ lines: `Availability: ${para(p.availability_note)}`.split("\n") });
  if (para(p.terms_text)) paras.push({ lines: `Terms: ${para(p.terms_text)}`.split("\n") });
  paras.push({ lines: [line(p.person), "Pulsebay"] });
  return paras;
}

const LINK = "color:#2C6299;text-decoration:underline";

// ── Price changes ──

const CHANGES: Record<string, { subject: string; words: string }> = {
  set: { subject: "Price changed", words: "changed a price" },
  ended: { subject: "Price ended", words: "ended a price" },
  cancelled: { subject: "Scheduled price cancelled", words: "cancelled a price that hadn’t started" },
};
const place = (p: PriceChange) => `${line(p.service)}, ${p.location ? line(p.location) : "All locations"}`;

/** The terms beside the price. All of them for a first price, otherwise only those that changed */
function termLines(old: Price | null, now: Price): string[] {
  const months = (n: number | null) => (n ? plural(Number(n), "month") : "none");
  const TERMS: [string, (v: Price) => string][] = [
    ["Deposit", (v) => (v.deposit_kind === "fixed" ? rupees(Number(v.deposit_paise)) : v.deposit_kind === "months" ? months(v.deposit_months) : "none")],
    ["Notice", (v) => months(v.notice_months)],
    ["Minimum commitment", (v) => months(v.min_commitment_months)],
    ["Minimum quantity", (v) => String(Number(v.min_quantity))],
    ["GST", (v) => `${Number(v.gst_percent)}%`],
  ];
  return TERMS.flatMap(([word, of]) => (!old ? [`${word}: ${of(now)}`] : of(old) === of(now) ? [] : [`${word}: ${of(old)} → ${of(now)}`]));
}

function priceBlocks(p: PriceChange): Block[] {
  const unit = `per ${line(p.per)} a ${line(p.period)}, before GST`;
  const amount = (v: Price) => `${rupees(v.price_paise)} ${unit}`;
  const was = p.old, now = p.new;
  let more: string[];
  if (p.change === "set" && now) {
    more = [!was ? `New price: ${amount(now)}` : was.price_paise === now.price_paise ? `${amount(now)} (no change)` : `${rupees(was.price_paise)} → ${amount(now)}`,
      `From ${date(p.day)}`, ...termLines(was, now), ...(was ? [] : ["There was no price before this one."])];
  } else if (p.change === "ended" && was) more = [amount(was), `Last day: ${date(p.day)}`];
  else if (p.change === "cancelled" && was) {
    more = [`Cancelled: ${amount(was)}, from ${date(p.day)}`, now ? `The price stays at ${amount(now)}.` : "No price takes its place."];
  } else throw new Error("unknown kind of price change");
  return [
    { say: `${line(p.person)} ${CHANGES[p.change].words}. This is for your information.` },
    { item: place(p), more },
    { say: `Reason: “${line(p.reason)}”` },
    { link: "Open tariffs", to: "/settings/tariffs", button: true },
  ];
}

// ── Files that need attention ──

const needAttention = (n: number) => plural(n, "document needs attention", "documents need attention");
/** As the customer page says them (web/src/staff/customers/documents-data.ts); mail-wording.test.tsx compares the two */
export const DOCUMENT_KINDS: Record<string, string> = {
  incorporation: "Incorporation certificate", entity_pan: "Company PAN", gst: "GST certificate", udyam: "Udyam certificate",
  signing_authority: "Signing authority", partnership_deed: "Partnership deed", company_other: "Other company paper",
  signatory_id: "Signatory's ID", address_proof: "Address proof", proprietor_pan: "Proprietor's PAN",
};
const PROBLEMS: Record<string, string> = {
  missing_main: "The file is missing from the store, or isn’t the one that was accepted. Nothing can be opened until it is back.",
  backup_missing: "Its backup copy is missing.",
  backup_different: "Its backup copy isn’t the same as the file.",
  backup_late: "It was accepted more than 24 hours ago, but it isn’t in the backup yet.",
  not_deleted: "It was turned down more than 4 hours ago, but the file isn’t deleted yet.",
  stuck: "It has been waiting for more than 4 hours for its scan or its copy.",
  unchecked: "The nightly check hasn’t looked at it for 2 days.",
};

function filesMail(p: FilesAlert): { subject: string; blocks: Block[] } {
  const quiet: Block = { say: "Super admins get this when something about customer files needs a look.", quiet: true };
  if (p.what === "opened_many") {
    return { subject: "Files: many documents opened in an hour", blocks: [
      { say: `${line(p.person)} opened 20 customer documents within an hour, and tried to open another. It was refused.` },
      { say: "On a customer’s page, each document shows who opened it, when and why." },
      { link: "Open customers", to: "/customers", button: true }, quiet] };
  }
  if (p.what !== "problems" || !p.rows?.length) throw new Error("unknown kind of file alert");
  const n = Number(p.n);
  return { subject: `Files: ${needAttention(n)}`, blocks: [
    ...p.rows.map((r): Block => ({ item: `${line(r.customer)}: ${known(DOCUMENT_KINDS, r.kind)}, version ${Number(r.version)}`, to: `/customers/${id(r.customer_id)}`, more: [known(PROBLEMS, r.problem)] })),
    ...(n > p.rows.length ? [{ say: `and ${n - p.rows.length} more` }] : []), quiet] };
}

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

function paraHtml({ look, lines }: Para): string {
  if (look === "list") return `<ul style="margin:0 0 16px;padding-left:20px">${lines.map((l) => `<li style="margin:0 0 4px">${esc(l.replace(/^- /, ""))}</li>`).join("\n")}</ul>`;
  const shown = lines.map((l, i) => {
    if (look === "place" && i === 0) return `<b>${esc(l)}</b>`;
    const link = look === "place" ? /^(Map|Photos): (https:.*)$/i.exec(l) : null;
    return link ? `${link[1]}: <a href="${esc(link[2])}" style="${LINK}">${esc(link[2])}</a>` : esc(l);
  });
  return `<p style="margin:0 0 ${look === "place" ? 8 : 16}px;overflow-wrap:anywhere">${shown.join("<br>\n")}</p>`;
}

function page(subject: string, inside: boolean, body: string): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#EDF3F9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EDF3F9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1E3A54"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px">
<tr><td style="background:#1E3A54;padding:16px 22px;border-radius:12px 12px 0 0"><span style="font-size:20px;color:#ffffff">pulse<b>bay</b></span>${inside ? ' <span style="font-size:13px;color:#D5E2EF">Command Centre</span>' : ""}</td></tr>
<tr><td style="padding:22px;font-size:15px;line-height:1.5">
${body}
</td></tr></table>
</td></tr></table>
</body></html>
`;
}

const TEST = "This is a test email.";
const greeting = (hour: number) => (hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");

function clientMail(p: Proposal): Mail {
  const paras = clientParas(p);
  if (p.test) paras.unshift({ lines: [TEST] });
  const subject = `${p.test ? "Test: " : ""}Proposal ${line(p.ref)} from Pulsebay`;
  return { subject, html: page(subject, false, paras.map(paraHtml).join("\n")), text: paras.map((x) => x.lines.join("\n")).join("\n\n") + "\n" };
}

function parts(p: Exclude<Payload, Proposal>): { subject: string; blocks: Block[]; hello: string } {
  switch (p.kind) {
    case "daily_digest": return { subject: digestSubject(p), blocks: digestBlocks(p), hello: greeting(0) };
    case "monday_summary": return { subject: summarySubject(p), blocks: summaryBlocks(p), hello: greeting(0) };
    case "approval_requested": return { subject: approvalSubject(p), blocks: askedBlocks(p), hello: greeting(p.hour) };
    case "approval_decided": return { subject: approvalSubject(p), blocks: decidedBlocks(p), hello: greeting(p.hour) };
    case "tariff_changed": {
      const blocks = priceBlocks(p);
      return { subject: `${CHANGES[p.change].subject}: ${place(p)}`, blocks, hello: greeting(p.hour) };
    }
    case "files_alert": return { ...filesMail(p), hello: greeting(p.hour) };
    default: throw new Error("unknown kind of email");
  }
}

/** Throws when the payload or the app's address isn't what it should be; the mailer records that as a failure. */
export function render(p: Payload, appUrl: unknown): Mail {
  if (p.kind === "proposal") return clientMail(p);
  const app = origin(appUrl);
  const { subject: about, blocks, hello: start } = parts(p);
  const hello = `${start}${line(p.name) ? ` ${line(p.name)}` : ""},`;
  if (p.test) blocks.unshift({ say: TEST });
  const subject = `${p.test ? "Test: " : ""}${about}`;
  const html = page(subject, true, `<p style="margin:0 0 12px">${esc(hello)}</p>\n${blocks.map((b) => toHtml(b, app)).join("\n")}`);
  const text = `${hello}\n\n${blocks.map((b) => toText(b, app)).join("\n")}\n`;
  return { subject, html, text };
}
