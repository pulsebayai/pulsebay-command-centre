import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button, Card, Empty, ErrorNote, Field, Input, Select, Spinner, cx } from "../../shared/ui";
import { fmtDateTime } from "../../shared/format";
import { usePeople } from "../leads/data";
import { useLocations, useServices } from "./data";
import { RECORDS, SYSTEM, actionText, fieldLines, recordText, useAuditLog, type AuditFilters, type AuditRow, type Names } from "./audit-data";

const NO_FILTERS: AuditFilters = { who: "", what: "", from: "", to: "" };
/** "a customer's company" → "Customer's company", for the drop-down */
const KINDS = Object.entries(RECORDS).map(([value, text]) => { const t = text.replace(/^an? /, ""); return { value, label: t.charAt(0).toUpperCase() + t.slice(1) }; })
  .sort((a, b) => a.label.localeCompare(b.label));

/** Super admins only (SettingsPage doesn't offer the tab to anyone else, and the database gives them no row). Read-only */
export function AuditLogTab() {
  const [f, setF] = useState(NO_FILTERS);
  const set = (k: keyof AuditFilters, v: string) => setF((o) => ({ ...o, [k]: v }));
  const log = useAuditLog(f);
  const people = usePeople(), locations = useLocations(), services = useServices();
  const names: Names = {
    person: (id) => { const p = people.data?.find((x) => x.user_id === id); return p && (p.full_name || p.email); },
    location: (id) => locations.data?.find((x) => x.id === id)?.name,
    service: (code) => services.data?.find((x) => x.code === code)?.name,
  };
  const filtered = Object.values(f).some(Boolean);
  const rows = log.data?.pages.flat() ?? [];
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">Every change to prices, people, leads, customers and settings, with who made it and why. Nothing here can be changed or deleted.</p>
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Field label="Who"><Select value={f.who} onChange={(e) => set("who", e.target.value)}>
          <option value="">Everyone</option>
          {(people.data ?? []).map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name || p.email}</option>)}
          <option value={SYSTEM}>System</option>
        </Select></Field>
        <Field label="What"><Select value={f.what} onChange={(e) => set("what", e.target.value)}>
          <option value="">Everything</option>
          {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </Select></Field>
        <Field label="From"><Input type="date" value={f.from} max={f.to || undefined} onChange={(e) => set("from", e.target.value)} /></Field>
        <Field label="To"><Input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set("to", e.target.value)} /></Field>
      </div>
      {filtered && <Button variant="outline" onClick={() => setF(NO_FILTERS)}>Clear filters</Button>}
      {log.isPending ? <Spinner /> : !log.data ? (
        <Card className="p-4 space-y-3">
          <p className="font-medium">Couldn't load the audit log.</p>
          <ErrorNote error={log.error} />
          <Button variant="outline" onClick={() => void log.refetch()}>Try again</Button>
        </Card>
      ) : rows.length === 0 ? <Card><Empty title={filtered ? "Nothing matches these filters" : "Nothing recorded yet"} /></Card> : (
        <Card><ul className="divide-y divide-line">{rows.map((r) => <Line key={r.id} r={r} names={names} />)}</ul></Card>
      )}
      {log.isFetchNextPageError && <ErrorNote error="Couldn't load more. Try again." />}
      {log.hasNextPage && <Button variant="outline" busy={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>Show more</Button>}
    </div>
  );
}

function Line({ r, names }: { r: AuditRow; names: Names }) {
  const [open, setOpen] = useState(false);
  const which = recordText(r, names);
  const lines = open ? fieldLines(r, names) : [];
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="w-full text-left px-4 py-3 flex items-start gap-3 text-sm hover:bg-mist/60">
        <span className="flex-1 min-w-0 break-words">
          <span className="block"><span className="font-medium">{actionText(r)}</span>{which && `: ${which}`}</span>
          <span className="block text-ink-3">{r.actor ? names.person(r.actor) ?? "Someone no longer listed" : "System"} · {fmtDateTime(r.at)}</span>
          {r.reason && <span className="block text-ink-2">Reason: {r.reason}</span>}
        </span>
        <ChevronDown className={cx("size-4 mt-0.5 text-ink-3 shrink-0", open && "rotate-180")} aria-hidden />
      </button>
      {open && (lines.length === 0 ? <p className="px-4 pb-3 text-sm text-ink-3">No field was changed.</p> : (
        <dl className="px-4 pb-4 text-sm grid grid-cols-[minmax(6rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-2">{lines.map((l) => (
          <div key={l.field} className="contents">
            <dt className="text-ink-3">{l.field}</dt>
            <dd className="break-words whitespace-pre-wrap">{l.value ?? <><span className="block text-ink-3">Before: {l.before}</span><span className="block">After: {l.after}</span></>}</dd>
          </div>
        ))}</dl>
      ))}
    </li>
  );
}
