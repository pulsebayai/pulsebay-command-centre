import { plural, rupees } from "../../shared/format";
import type { ChecklistItem } from "../customers/items";

/** One priced line of a request's terms (paise; `per` is the unit, `period` the billing period) */
export type PriceLine = { service: string; location: string; per: string; period: string; quantity?: number;
  tariff_paise: number; requested_paise: number };
/** A request's commercial terms (spec FR-1 `terms`) */
export type ApprovalTerms = { lines?: PriceLine[];
  deposit?: { tariff_paise: number; requested_paise: number; tariff_months?: number; requested_months?: number };
  notice?: { tariff_months: number; requested_months: number };
  items?: ExceptionItem[] };

/** One item of an onboarding exception (17) */
export type ExceptionItem = { entity_id: string; contact_id: string | null; item: ChecklistItem; reason: string; responsible_id: string; due_on: string };

/** Percentage difference, one decimal place, no trailing ".0" */
const pct = (t: number, r: number) => String(Math.round((Math.abs(t - r) / t) * 1000) / 10);
const months = (n?: number) => (n == null ? "" : ` (${plural(n, "month")})`);

/** The designer's C4 lines (spec FR-3): each price line, then the deposit, then the notice. The arrow is a plain "→". */
export function commercialEffect(terms: ApprovalTerms): { rows: { line1: string; line2: string }[]; overall?: string } {
  const rows: { line1: string; line2: string }[] = [];
  const lines = terms.lines ?? [];
  for (const l of lines) {
    const t = l.tariff_paise, r = l.requested_paise, q = l.quantity ?? 1;
    const unit = `per ${l.per} a ${l.period}`;
    const line1 = `${l.service} at ${l.location}: Tariff ${rupees(t)} ${unit} → Requested ${rupees(r)} ${unit}`;
    let line2 = "At tariff";
    if (r !== t) {
      const [word, side] = r < t ? ["less", "below"] : ["more", "above"];
      line2 = `${rupees(Math.abs(t - r))} ${word} ${unit} · ${pct(t, r)}% ${side} tariff`;
      if (q > 1) line2 += ` · ${rupees(Math.abs(t - r) * q)} ${word} a ${l.period} across ${plural(q, l.per)}`;
    }
    rows.push({ line1, line2 });
  }
  let overall: string | undefined;
  if (lines.length >= 2) {
    const diff = lines.reduce((s, l) => s + (l.tariff_paise - l.requested_paise) * (l.quantity ?? 1), 0);
    const total = lines.reduce((s, l) => s + l.tariff_paise * (l.quantity ?? 1), 0);
    overall = diff === 0 ? "Overall: same as tariff"
      : `Overall: ${rupees(Math.abs(diff))} ${diff >= 0 ? "less" : "more"} a ${lines[0].period} than tariff (${pct(total, total - diff)}%)`;
  }
  if (terms.deposit) {
    const d = terms.deposit;
    rows.push({
      line1: `Deposit: Tariff ${rupees(d.tariff_paise)}${months(d.tariff_months)} → Requested ${rupees(d.requested_paise)}${months(d.requested_months)}`,
      line2: `${rupees(Math.abs(d.tariff_paise - d.requested_paise))} ${d.requested_paise < d.tariff_paise ? "less" : "more"} than the tariff deposit`,
    });
  }
  if (terms.notice) {
    const n = terms.notice;
    rows.push({
      line1: `Notice: Tariff ${plural(n.tariff_months, "month")} → Requested ${plural(n.requested_months, "month")}`,
      line2: `${plural(n.tariff_months - n.requested_months, "month")} shorter than the tariff`,
    });
  }
  return overall === undefined ? { rows } : { rows, overall };
}
