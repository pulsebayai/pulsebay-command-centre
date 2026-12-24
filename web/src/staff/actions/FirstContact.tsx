import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, ErrorNote, Spinner } from "../../shared/ui";
import { fmtDate, plural } from "../../shared/format";
import { useLocations } from "../settings/data";
import { LATE_LIMIT, REPORT_DAYS, useFirstContact, useLateFirstContacts, type FirstContactLine } from "./data";

const keyOf = (f: FirstContactLine) => (f.is_total ? "total" : f.location_id ?? "none");
const median = (h: number | null) => (h === null ? "–" : h < 1 ? "under an hour" : h < 48 ? plural(Math.round(h), "hour") : plural(Math.round(h / 24), "day"));

/** Super admins: how fast new leads are first contacted, in total and by location (PRD M2) */
export function FirstContact() {
  const report = useFirstContact();
  const locations = useLocations();
  const [open, setOpen] = useState<string | null>(null);
  const listId = useId();
  // Total first, then the locations in their usual order, then leads with no location
  const place = (f: FirstContactLine) => {
    if (f.is_total) return -1;
    const at = (locations.data ?? []).findIndex((l) => l.id === f.location_id);
    return f.location_id === null ? Number.MAX_SAFE_INTEGER : at < 0 ? Number.MAX_SAFE_INTEGER - 1 : at;
  };
  const nameOf = (f: FirstContactLine) => (f.is_total ? "All leads" : f.location_id === null ? "No location given"
    : locations.data?.find((l) => l.id === f.location_id)?.name ?? "Unknown location");
  const lines = [...(report.data ?? [])].sort((a, b) => place(a) - place(b));
  const chosen = lines.find((f) => keyOf(f) === open);

  let body;
  if (report.isPending || locations.isPending) body = <Spinner label="Loading first contacts…" />;
  else if (report.isError) body = (
    <div className="space-y-2">
      <ErrorNote error="Couldn't load first contacts." />
      <Button variant="quiet" className="h-11 md:h-9" onClick={() => void report.refetch()}>Try again</Button>
    </div>
  );
  else if (!lines.length) body = <p className="text-sm text-ink-3">No leads were added in the last {REPORT_DAYS} days.</p>;
  else body = (
    <>
      <p className="text-xs text-ink-3 mb-1">Leads added in the last {REPORT_DAYS} days. A lead with two locations counts in both.</p>
      <ul className="divide-y divide-line">
        {lines.map((f) => {
          const counted = f.in_time + f.late + f.missed;
          const behind = f.late + f.missed;
          return (
            <li key={keyOf(f)} className="py-2 min-h-11 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="w-full md:w-48 font-medium">{nameOf(f)}</span>{" "}
              <span>{counted ? `${Math.round((100 * f.in_time) / counted)}% in time (${f.in_time} of ${counted})` : "– in time"}</span>{" "}
              <span className="flex-1 text-ink-3">Median {median(f.median_hours)}{f.pending > 0 && ` · ${f.pending} waiting`}</span>{" "}
              {behind > 0 && (
                <Button variant="quiet" className="h-11 md:h-9 px-0" aria-expanded={open === keyOf(f)} aria-controls={open === keyOf(f) ? listId : undefined}
                  onClick={() => setOpen(open === keyOf(f) ? null : keyOf(f))}>{behind} late or missed</Button>
              )}
            </li>
          );
        })}
      </ul>
      {chosen && <LateLeads id={listId} title={nameOf(chosen)} location={chosen.is_total ? undefined : chosen.location_id} />}
    </>
  );
  return <Card className="p-4 mt-4"><h2 className="font-semibold mb-2">First contact by location</h2>{body}</Card>;
}

function LateLeads({ id, title, location }: { id: string; title: string; location: string | null | undefined }) {
  const late = useLateFirstContacts(location);
  return (
    <div id={id} className="mt-3 border-t border-line pt-3 text-sm">
      <h3 className="font-medium mb-1">Late or missed: {title}</h3>
      {late.isPending ? <Spinner label="Loading leads…" /> : late.isError ? (
        <div className="space-y-2">
          <ErrorNote error="Couldn't load these leads." />
          <Button variant="quiet" className="h-11 md:h-9" onClick={() => void late.refetch()}>Try again</Button>
        </div>
      ) : (
        <>
          {late.data.slice(0, LATE_LIMIT).map((l) => (
            <Link key={l.lead_id} to={`/leads/${l.lead_id}`} className="flex flex-wrap items-center gap-x-3 min-h-11 md:min-h-9 rounded-lg hover:bg-mist">
              <span className="font-medium text-pulse">{l.lead_contact_name || l.lead_company} <span className="text-ink-3 font-normal">{l.lead_ref}</span></span>{" "}
              <span className="text-ink-2">Due {fmtDate(l.due_on)}, {l.first_contact_at ? `contacted ${fmtDate(l.first_contact_at)}` : "not contacted yet"}</span>
            </Link>
          ))}
          {late.data.length > LATE_LIMIT && <p className="text-ink-3 mt-1">Showing the latest {LATE_LIMIT}.</p>}
        </>
      )}
    </div>
  );
}
