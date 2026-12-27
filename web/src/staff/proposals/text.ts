import { fmtDate, plural, rupees } from "../../shared/format";
import type { ProposalLineRow, ProposalLocation, ProposalVersionRow } from "./data";

/** {SPACE LINE} (ux §0, D-3): fixed wording, never a setting */
export const spaceLine = (validUntilText: string) =>
  `Prices are valid until ${validUntilText}. Space is subject to availability on a first-come, first-served basis and is reserved only once the security deposit is received. A confirmation, purchase order or token payment doesn't reserve space.`;

const months = (n: number) => plural(Number(n), "month");

/**
 * The client copy text (ux §10.1). Pure. `validUntil` and `datePrepared` are ISO dates (YYYY-MM-DD) used for an
 * unsent version; a sent version prints its own sent_on and valid_until. Money is the view's and the lines' paise.
 */
export function proposalText(i: { version: ProposalVersionRow; lines: ProposalLineRow[]; contactName: string | null;
  company: string | null; locations: ProposalLocation[]; preparerName: string; validUntil: string; datePrepared: string }): string {
  const v = i.version;
  const sent = v.sent_at !== null && v.sent_on !== null;
  const prepared = sent ? v.sent_on! : i.datePrepared;
  const validUntil = sent && v.valid_until ? v.valid_until : i.validUntil;
  const blocks: string[][] = [];

  blocks.push([i.contactName ? `Hello ${i.contactName},` : "Hello,"]);
  blocks.push([`Thank you for your interest in Pulsebay. Here is our proposal for ${i.company || "you"}.`]);
  blocks.push([`Proposal ${v.ref}, version ${v.version_no} · ${fmtDate(prepared)}`]);

  // One block per location, in the order of its first line; lines in position order
  const lines = [...i.lines].sort((a, b) => a.position - b.position);
  const order: string[] = [];
  for (const l of lines) if (!order.includes(l.location_id)) order.push(l.location_id);
  for (const id of order) {
    const here = lines.filter((l) => l.location_id === id);
    const loc = i.locations.find((x) => x.id === id);
    const head = [loc?.name || here[0].location_name];
    if (loc?.address) head.push(loc.address);
    if (loc?.amenities?.length) head.push(`Amenities: ${loc.amenities.join(", ")}`);
    if (loc?.maps_url) head.push(`Map: ${loc.maps_url}`);
    if (loc?.photos_url) head.push(`Photos: ${loc.photos_url}`);
    blocks.push(head);
    blocks.push(here.map((l) =>
      `- ${l.service_name}: ${plural(l.quantity, l.per)} at ${rupees(l.price_paise)} per ${l.per} a month = ${rupees(l.monthly_paise)} a month`));
  }

  const rates = new Set(lines.map((l) => Number(l.gst_percent)));
  const rate = rates.size === 1 ? ` at ${[...rates][0]}%` : "";
  const money = [
    `Monthly total: ${rupees(Number(v.monthly_paise))} + GST ${rupees(Number(v.gst_paise))}${rate} = ${rupees(Number(v.total_paise))} a month`,
    `Security deposit: ${Number(v.deposit_paise) === 0 ? "None" : rupees(Number(v.deposit_paise))}`,
    `Notice period: ${months(v.notice_months)}`,
  ];
  if (v.term_months != null) money.push(`Minimum term: ${months(v.term_months)}`);
  blocks.push(money);

  blocks.push([spaceLine(fmtDate(validUntil))]);
  if (v.availability_note.trim()) blocks.push([`Availability: ${v.availability_note}`]);
  if (v.terms_text.trim()) blocks.push([`Terms: ${v.terms_text}`]);
  blocks.push([i.preparerName, "Pulsebay"]);

  return blocks.map((b) => b.join("\n")).join("\n\n") + "\n";
}

/** What the client gets by email: the copy text, with the sender's note after the greeting. The mailer writes the same (06c) */
export function emailText(copy: string, note: string): string {
  const own = note.trim();
  return own ? copy.replace("\n\n", () => `\n\n${own}\n\n`) : copy;
}
