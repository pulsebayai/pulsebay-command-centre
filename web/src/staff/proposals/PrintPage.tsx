import { useEffect, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import { addDays, fmtDate, plural, rupees, todayIST } from "../../shared/format";
import { Button, Empty, ErrorNote, Spinner } from "../../shared/ui";
import { useMe } from "../auth/AuthContext";
import { useSettings } from "../settings/data";
import { useProposal, useProposalLines, useProposalLocations, type ProposalLineRow, type ProposalLocation, type ProposalVersionRow } from "./data";
import { NoProposalAccess } from "./ProposalEditor";
import { OFFER_LINE, billedBy, noFirmText, spaceLine } from "./text";

const VALIDITY_CEILING = 120;
const NOT_READY = "Only a version that's ready to send, or already sent, can be printed.";
const PRINTED = new Set(["sent", "accepted", "declined", "expired"]);

const num = (v: unknown, fallback: number) => { const n = Number(v); return v !== null && v !== "" && Number.isFinite(n) ? n : fallback; };
/** The India calendar date of a timestamp (YYYY-MM-DD) */
const istDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));
const months = (n: number) => plural(Number(n), "month");

/**
 * Why a never-sent version can't be printed (ux §10.2 S-PR-NOT-READY): the first matching row of the table, or null
 * when it can be printed. A version that was sent (sent, accepted, declined, expired) always prints its stored date.
 */
function notReadyEnding(v: ProposalVersionRow): string | null {
  if (PRINTED.has(v.status) || (v.sent_at !== null && v.status !== "discarded")) return null;
  if (v.status === "replaced") return "Open the latest version.";
  if (v.status === "discarded") return "It was discarded, so it was never sent.";
  if (v.lead_stage === "won" || v.lead_stage === "lost" || v.send_blocker === "lead_closed") {
    return "This lead is closed. Reopen it to work on this proposal.";
  }
  if (v.status === "draft" && v.needs_approval) return "Get approval first.";
  if (v.status === "waiting") return "It's waiting for approval.";
  if (v.status === "rejected") return "Its approval was rejected. The proposal page says what to do next.";
  if (v.status === "withdrawn") return "Its approval request was withdrawn. The proposal page says what to do next.";
  if (v.status === "closed") return "Its approval request closed when the lead was won or lost. The proposal page says what to do next.";
  if (v.status === "voided") return "Its approval was cancelled. The proposal page says what to do next.";
  if (v.send_blocker !== null) return "It can't be sent yet. The proposal page says what to do next.";
  return null;
}

/** `/proposals/:id/versions/:n/print` (ux §10.2): signed in, no app navigation. Landlords are refused before any read. */
export default function PrintPage() {
  const me = useMe();
  return (
    <main className="mx-auto max-w-3xl bg-white px-4 py-6 text-ink print:max-w-none print:p-0">
      {me.isLandlord ? <NoProposalAccess /> : <PrintView />}
    </main>
  );
}

function PrintView() {
  const { id, n } = useParams();
  const versions = useProposal(id);
  if (versions.isPending) return <Spinner label="Loading proposal…" />;
  if (versions.isError) return (
    <div className="space-y-3">
      <ErrorNote error="Couldn't load the proposal." />
      <Button variant="outline" onClick={() => { void versions.refetch(); }}>Try again</Button>
    </div>
  );
  const v = versions.data.find((x) => String(x.version_no) === n);
  if (!v) return <Empty title="Proposal not found" />;
  const back = `/proposals/${v.proposal_id}/versions/${v.version_no}`;
  const ending = notReadyEnding(v);
  if (ending) return <NotPrintable back={back} why={`${NOT_READY} ${ending}`} />;
  return <Printable version={v} back={back} />;
}

function NotPrintable({ back, why }: { back: string; why: string }) {
  return (
    <Empty title="This version can't be printed"
      action={<Link to={back} className="inline-flex items-center gap-1 h-11 px-3 text-pulse hover:underline"><ArrowLeft className="size-4" aria-hidden="true" />Back to proposal</Link>}>
      {why}
    </Empty>
  );
}

function Printable({ version: v, back }: { version: ProposalVersionRow; back: string }) {
  const [params] = useSearchParams();
  const settings = useSettings();
  const lines = useProposalLines(v.id);
  const ids = [...new Set((lines.data ?? []).map((l) => l.location_id))].sort();
  const locations = useProposalLocations(ids);
  const company = v.lead_company || v.lead_contact_name || "";

  useEffect(() => {
    const before = document.title;
    document.title = `Proposal ${v.ref} v${v.version_no} – ${company}`;
    return () => { document.title = before; };
  }, [v.ref, v.version_no, company]);

  const failed = (lines.isError && !lines.data) || (locations.isError && !locations.data) || (settings.isError && !settings.data);
  if (failed) return (
    <div className="space-y-3">
      <ErrorNote error="Couldn't load the proposal." />
      <Button variant="outline" onClick={() => { void lines.refetch(); void locations.refetch(); void settings.refetch(); }}>Try again</Button>
    </div>
  );
  if (!lines.data || !settings.data || (ids.length > 0 && !locations.data)) return <Spinner label="Loading proposal…" />;

  // A sent version prints its stored date; an unsent one the link's date, else today + the validity days (S-PR-BAD-DATE)
  const sent = v.sent_at !== null && v.sent_on !== null;
  const today = todayIST();
  const billingDay = sent ? v.sent_on! : today;
  const noFirm = noFirmText(lines.data, locations.data ?? [], billingDay);
  if (noFirm) return <NotPrintable back={back} why={noFirm} />;
  let validUntil: string;
  let badDate = false;
  if (sent && v.valid_until) validUntil = v.valid_until;
  else {
    const asked = params.get("valid_until") ?? "";
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked >= addDays(today, 1) && asked <= addDays(today, VALIDITY_CEILING);
    validUntil = ok ? asked : addDays(today, num(settings.data.proposal_validity_days, 30));
    badDate = !ok;
  }
  const prepared = sent ? v.sent_on! : istDate(v.created_at);
  const closed = v.lead_stage === "won" || v.lead_stage === "lost";

  return (
    <div className="space-y-6">
      <div className="print:hidden space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to={back} className="inline-flex items-center gap-1 h-11 text-pulse hover:underline">
            <ArrowLeft className="size-4" aria-hidden="true" />Back to proposal
          </Link>
          <Button onClick={() => window.print()}><Printer className="size-4" aria-hidden="true" />Print or save as PDF</Button>
        </div>
        {v.status === "expired" && v.valid_until && (
          <p className="rounded-xl bg-mist px-3 py-2 text-sm">
            {closed ? `This version expired on ${fmtDate(v.valid_until)}.`
              : `This version expired on ${fmtDate(v.valid_until)}. To send it again, make changes and send a new version.`}
          </p>
        )}
        {/* S-PR-REPLACED-NOTE: a version replaced after it was sent (designer 2026-12-22) */}
        {v.status === "replaced" && sent && (
          <p className="rounded-xl bg-mist px-3 py-2 text-sm">{`This is an earlier version. Version ${v.current_version_no} replaced it.`}</p>
        )}
        {badDate && (
          <p className="rounded-xl bg-mist px-3 py-2 text-sm">
            {`The valid-until date was missing or out of range, so ${fmtDate(validUntil)} is used. Go back to change it.`}
          </p>
        )}
      </div>

      <ProposalContent version={v} lines={lines.data} locations={locations.data ?? []} validUntil={validUntil} prepared={prepared} billingDay={billingDay} />
    </div>
  );
}

function ProposalContent({ version: v, lines, locations, validUntil, prepared, billingDay }: {
  version: ProposalVersionRow; lines: ProposalLineRow[]; locations: ProposalLocation[]; validUntil: string; prepared: string;
  /** The day that decides the billing firm: the sent date, or today */ billingDay: string;
}) {
  const sorted = [...lines].sort((a, b) => a.position - b.position);
  const order: string[] = [];
  for (const l of sorted) if (!order.includes(l.location_id)) order.push(l.location_id);
  const rates = new Set(sorted.map((l) => Number(l.gst_percent)));
  const rate = rates.size === 1 ? ` at ${[...rates][0]}%` : "";
  const summary: [string, ReactNode][] = [
    ["Monthly total", rupees(Number(v.monthly_paise))],
    [`GST${rate}`, rupees(Number(v.gst_paise))],
    ["Total a month incl. GST", rupees(Number(v.total_paise))],
    ["Security deposit", Number(v.deposit_paise) === 0 ? "None" : rupees(Number(v.deposit_paise))],
    ["Notice period", months(v.notice_months)],
  ];
  if (v.term_months != null) summary.push(["Minimum term", months(v.term_months)]);

  return (
    <article className="space-y-6 text-[15px] leading-relaxed">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-ink pb-3">
        <p className="font-display text-2xl font-bold">Pulsebay</p>
        <div className="text-right text-sm">
          <p>Proposal {v.ref} · version {v.version_no}</p>
          <p><time dateTime={prepared}>{fmtDate(prepared)}</time></p>
        </div>
      </header>

      <p>For {[v.lead_contact_name, v.lead_company].filter(Boolean).join(", ")}</p>

      {order.map((id) => {
        const here = sorted.filter((l) => l.location_id === id);
        const loc = locations.find((x) => x.id === id);
        return (
          <section key={id} className="space-y-2 break-inside-avoid">
            <h2 className="text-lg font-semibold">{loc?.name || here[0].location_name}</h2>
            {loc?.address && <p>{loc.address}</p>}
            {loc?.amenities?.length ? <p>Amenities: {loc.amenities.join(", ")}</p> : null}
            {loc?.maps_url && <p className="break-all">Map: <a href={loc.maps_url} className="underline">{loc.maps_url}</a></p>}
            {loc?.photos_url && <p className="break-all">Photos: <a href={loc.photos_url} className="underline">{loc.photos_url}</a></p>}
            <p>Billed by: {billedBy(loc, billingDay)}</p>
            <table className="w-full border-collapse text-left text-sm">
              <thead className="max-sm:hidden">
                <tr className="border-b border-ink">
                  <th scope="col" className="py-1 pr-2 font-semibold">Service</th>
                  <th scope="col" className="py-1 pr-2 font-semibold">Quantity</th>
                  <th scope="col" className="py-1 pr-2 font-semibold">Price a month (excl. GST)</th>
                  <th scope="col" className="py-1 font-semibold">Amount a month</th>
                </tr>
              </thead>
              <tbody>
                {here.map((l) => (
                  <tr key={l.id} className="border-b border-line max-sm:block max-sm:py-2">
                    <td className="py-1 pr-2 max-sm:block" data-label="Service">{l.service_name}</td>
                    <td className="py-1 pr-2 max-sm:block" data-label="Quantity">{plural(l.quantity, l.per)}</td>
                    <td className="py-1 pr-2 max-sm:block" data-label="Price a month (excl. GST)">{rupees(Number(l.price_paise))} per {l.per}</td>
                    <td className="py-1 max-sm:block" data-label="Amount a month">{rupees(Number(l.price_paise) * l.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}

      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 break-inside-avoid">
        {summary.map(([k, val]) => (
          <div key={k} className="contents">
            <dt className="font-medium">{k}</dt>
            <dd>{val}</dd>
          </div>
        ))}
      </dl>

      <div className="border-2 border-ink rounded-lg p-3 space-y-2">
        <p>{spaceLine(fmtDate(validUntil))}</p>
        <p>{OFFER_LINE}</p>
      </div>

      {v.availability_note.trim() && (
        <section className="space-y-1">
          <h3 className="font-semibold">Availability</h3>
          <p className="whitespace-pre-line">{v.availability_note}</p>
        </section>
      )}
      {v.terms_text.trim() && (
        <section className="space-y-1">
          <h3 className="font-semibold">Terms</h3>
          <p className="whitespace-pre-line">{v.terms_text}</p>
        </section>
      )}

      <footer className="border-t border-line pt-3 text-sm">Prepared by {v.prepared_by_name ?? ""} · Pulsebay</footer>
    </article>
  );
}
