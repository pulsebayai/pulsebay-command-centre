// 06c FR-4: a proposal email repeats "Copy text", and an approval email repeats the Approvals page's effect, because
// the mailer is deployed on its own. Tester-owned. Both are made from the same made-up cases and must match.
import { describe, expect, it } from "vitest";
import { type ApprovalTerms, commercialEffect } from "../approvals/effect";
import { effect, render } from "../../../../supabase/functions/mailer/render";
import { emailText, proposalText } from "./text";
import { belowLine, draftAtTariff, sentVersion, RICH_PROPOSAL_LOCATIONS } from "../../fixtures/proposal-page";
import type { ProposalLineRow, ProposalVersionRow } from "./data";

/** What the database's email_client_payload() makes of a sent version; it gives the lines in order */
function payloadOf(v: ProposalVersionRow, lines: ProposalLineRow[], contact: string | null, company: string | null, note = "") {
  return {
    kind: "proposal" as const, note, ref: v.ref, version_no: v.version_no, sent_on: v.sent_on!, valid_until: v.valid_until!, contact: contact ?? "", company: company ?? "", person: "E2E Preparer",
    deposit_paise: v.deposit_paise, notice_months: v.notice_months, term_months: v.term_months, availability_note: v.availability_note, terms_text: v.terms_text,
    monthly_paise: v.monthly_paise, gst_paise: v.gst_paise, total_paise: v.total_paise, lines: [...lines].sort((a, b) => a.position - b.position), locations: RICH_PROPOSAL_LOCATIONS.map(({ location_billing_models: b, ...l }) => ({ ...l, billed_by: b[0].operating_entities!.legal_name })), reply_to: ["hello@pulsebay.in"], bounce_to: "hello@pulsebay.in",
  };
}
const second = belowLine({ id: "second", position: 2, service_name: "E2E Other", quantity: 1, gst_percent: 5 });
const CASES: [string, Partial<ProposalVersionRow>, ProposalLineRow[], string | null, string | null][] = [
  ["one line, everything filled in", { term_months: 11 }, [belowLine()], "Example Person", "Example Co"],
  ["no contact, company, note, terms or minimum term", { availability_note: "", terms_text: "", term_months: null }, [belowLine()], null, null],
  ["one month's notice, a term of one month, no deposit", { notice_months: 1, term_months: 1, deposit_paise: 0 }, [belowLine()], "Example Person", null],
  ["two lines with two GST rates, given out of order", { notice_months: 1.5, gst_paise: 802801, total_paise: 5262801 }, [second, belowLine()], "Example Person", "Example Co"],
  ["a location that isn't in the list", {}, [belowLine({ location_id: "elsewhere", location_name: "E2E Elsewhere" })], "Example Person", "Example Co"],
  ["terms over several lines", { terms_text: "First.\nSecond." }, [belowLine()], "Example Person", "Example Co"],
];

describe("a proposal email says what Copy text says", () => {
  it.each(CASES)("%s", (_, over, lines, contact, company) => {
    const v = sentVersion("2026-12-25", "2027-01-24", over);
    const copy = proposalText({ version: v, lines, contactName: contact, company, locations: RICH_PROPOSAL_LOCATIONS, preparerName: "E2E Preparer", validUntil: "2000-01-01", datePrepared: "2000-01-01" });
    expect(render(payloadOf(v, lines, contact, company), null).text).toBe(copy);
    const note = "Good to meet you.\nSee you soon.";
    expect(render(payloadOf(v, lines, contact, company, note), null).text).toBe(emailText(copy, note));
  });
  it("without a note, the email's text is the copy text", () => {
    const copy = proposalText({ version: draftAtTariff(), lines: [belowLine()], contactName: "A", company: "B", locations: [], preparerName: "C", validUntil: "2027-01-20", datePrepared: "2026-12-20" });
    expect(emailText(copy, "  ")).toBe(copy);
    expect(emailText(copy, " Hi ")).toBe(copy.replace("Hello A,\n\n", "Hello A,\n\nHi\n\n"));
  });
});

const line = (o = {}) => ({ service: "E2E Seat", location: "E2E Centre", per: "seat", period: "month", quantity: 12, tariff_paise: 400000, requested_paise: 350000, ...o });
const TERMS: [string, ApprovalTerms][] = [
  ["one line below", { lines: [line()] }],
  ["one unit, with paise", { lines: [line({ quantity: undefined, requested_paise: 349950 })] }],
  ["one below, one at tariff and one above", { lines: [line(), line({ requested_paise: 400000 }), line({ quantity: 3, requested_paise: 450000 })] }],
  ["more overall", { lines: [line({ quantity: 1 }), line({ requested_paise: 500000 })] }],
  ["the same overall", { lines: [line({ quantity: 1 }), line({ quantity: 1, requested_paise: 450000 })] }],
  ["a deposit, lower, with months", { deposit: { tariff_paise: 800000, requested_paise: 400000, tariff_months: 2, requested_months: 1 } }],
  ["a deposit, higher", { deposit: { tariff_paise: 800000, requested_paise: 900000 } }],
  ["notice", { notice: { tariff_months: 2, requested_months: 0.5 } }],
  ["everything", { lines: [line()], deposit: { tariff_paise: 800000, requested_paise: 0 }, notice: { tariff_months: 2, requested_months: 1 } }],
  ["nothing", {}],
];
describe("an approval email says what the Approvals page says", () => {
  it.each(TERMS)("%s", (_, terms) => {
    expect(effect(terms)).toEqual(commercialEffect(terms));
  });
});
