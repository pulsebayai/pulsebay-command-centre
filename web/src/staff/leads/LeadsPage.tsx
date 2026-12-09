import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Flag, Plus, Search } from "lucide-react";
import { Badge, Button, Card, Empty, ErrorNote, Input, PageTitle, Pills, Spinner, cx } from "../../shared/ui";
import { fmtDate } from "../../shared/format";
import { useRefItems } from "../settings/data";
import { useMe } from "../auth/AuthContext";
import { STAGE_LABEL, STAGE_TONE, leadTitle, useLeads, type LeadRow } from "./data";
import { LeadForm } from "./LeadForm";

type View = "mine" | "open" | "won" | "lost";

export function FollowupDate({ lead }: { lead: LeadRow }) {
  if (!lead.is_open) return null;
  const tone = lead.followup_state === "overdue" ? "text-alert font-semibold" : lead.followup_state === "today" ? "text-amber font-semibold" : "text-ink-2";
  return <span className={tone}>{lead.followup_state === "overdue" ? "Overdue · " : lead.followup_state === "today" ? "Today · " : ""}{fmtDate(lead.next_followup)}</span>;
}

export default function LeadsPage() {
  const me = useMe();
  const leads = useLeads();
  const sources = useRefItems();
  const [view, setView] = useState<View>("mine");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);

  const rows = useMemo(() => {
    const all = leads.data ?? [];
    const term = q.trim().toLowerCase();
    const digits = term.replace(/\D/g, "");
    return all
      .filter((l) => view === "mine" ? l.is_open && l.owner_id === me.user_id : view === "open" ? l.is_open : l.stage === view)
      .filter((l) => !term || [l.ref, l.contact_name, l.company, l.email, l.aggregator_ref].some((v) => v.toLowerCase().includes(term))
        || (digits.length >= 4 && (l.mobile.replace(/\D/g, "").includes(digits) || l.whatsapp.replace(/\D/g, "").includes(digits))))
      .sort((a, b) => view === "won" || view === "lost"
        ? (b.closed_at ?? "").localeCompare(a.closed_at ?? "")
        : (a.next_followup ?? "").localeCompare(b.next_followup ?? ""));
  }, [leads.data, view, q, me.user_id]);

  const count = (v: View) => (leads.data ?? []).filter((l) => v === "mine" ? l.is_open && l.owner_id === me.user_id : v === "open" ? l.is_open : l.stage === v).length;
  const sourceLabel = (c: string) => sources.data?.find((s) => s.list === "lead_source" && s.code === c)?.label ?? c;

  return (
    <>
      <PageTitle title="Leads" sub="Long-term enquiries, from first contact to won or lost."
        action={<Button onClick={() => setAdding(true)}><Plus className="size-4" /> New lead</Button>} />
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Pills value={view} onChange={setView} options={[
          { value: "mine", label: `My open (${count("mine")})` }, { value: "open", label: `All open (${count("open")})` },
          { value: "won", label: `Won (${count("won")})` }, { value: "lost", label: `Lost (${count("lost")})` },
        ]} />
        <div className="relative flex-1 min-w-48 max-w-sm ml-auto">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, company, mobile, email, LD-…" className="pl-9" aria-label="Search leads" />
        </div>
      </div>

      {leads.isLoading ? <Spinner /> : leads.error ? <ErrorNote error={leads.error} /> : rows.length === 0 ? (
        <Card><Empty title={q ? "No leads match" : view === "mine" ? "No open leads of yours" : "Nothing here yet"}
          action={!q && view !== "won" && view !== "lost" ? <Button variant="outline" onClick={() => setAdding(true)}>Add a lead</Button> : undefined} /></Card>
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {rows.map((l) => (
              <li key={l.id}>
                <Link to={`/leads/${l.id}`} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1 hover:bg-mist/60">
                  <div className="flex-1 min-w-52">
                    <p className="font-medium">{leadTitle(l)}{l.contact_name && l.company && <span className="text-ink-3 font-normal"> · {l.company}</span>}</p>
                    <p className="text-xs text-ink-3">{l.ref} · {sourceLabel(l.source)}{l.kind === "expansion" ? " · Expansion" : ""}{view !== "mine" ? ` · ${l.owner_name}` : ""}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {l.close_or_extend && <Badge tone="red"><Flag className="size-3 mr-1" /> Close or extend</Badge>}
                    <Badge tone={STAGE_TONE[l.stage]}>{STAGE_LABEL[l.stage]}</Badge>
                  </div>
                  <div className={cx("w-36 text-sm text-right")}>
                    {l.is_open ? <FollowupDate lead={l} /> : <span className="text-ink-3">{fmtDate(l.closed_at)}</span>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {adding && <LeadForm lead={null} onClose={() => setAdding(false)} />}
    </>
  );
}
