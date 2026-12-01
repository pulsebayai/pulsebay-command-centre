import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRightCircle, Pencil, Plus } from "lucide-react";
import { rpc } from "../../shared/supabase";
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, PageTitle, Pills, Select, Sheet, Spinner, Textarea } from "../../shared/ui";
import { addDays, fmtDate, todayIST } from "../../shared/format";
import { useAction, useLocations, useRefItems, useServices } from "../settings/data";
import { useMe } from "../auth/AuthContext";
import { owners, usePeople, useEnquiries, type Enquiry } from "./data";

type View = "open" | "booked" | "not_booked" | "all";
const OUTCOME = { open: "Open", booked: "Booked", not_booked: "Not booked" } as const;

export default function EnquiriesPage() {
  const enquiries = useEnquiries();
  const services = useServices();
  const locations = useLocations();
  const [view, setView] = useState<View>("open");
  const [editing, setEditing] = useState<Enquiry | "new" | null>(null);
  const [converting, setConverting] = useState<Enquiry | null>(null);
  const setOutcome = useAction((a: { e: Enquiry; outcome: Enquiry["outcome"] }) => rpc("save_enquiry", { p_id: a.e.id, p: { ...a.e, outcome: a.outcome } }),
    { refresh: ["enquiries"], done: "Saved" });
  const rows = useMemo(() => (enquiries.data ?? []).filter((e) => view === "all" || e.outcome === view), [enquiries.data, view]);
  const svc = (c: string | null) => services.data?.find((s) => s.code === c)?.name ?? "";
  const loc = (id: string | null) => locations.data?.find((l) => l.id === id)?.name ?? "";

  return (
    <>
      <PageTitle title="Short-term enquiries" sub="Day passes, meeting rooms and temporary bookings. Bookings themselves are made in Hub."
        action={<Button onClick={() => setEditing("new")}><Plus className="size-4" /> New enquiry</Button>} />
      <Pills className="mb-4" value={view} onChange={setView} options={[
        { value: "open", label: "Open" }, { value: "booked", label: "Booked" }, { value: "not_booked", label: "Not booked" }, { value: "all", label: "All" }]} />
      {enquiries.isLoading ? <Spinner /> : enquiries.error ? <ErrorNote error={enquiries.error} /> : rows.length === 0 ? (
        <Card><Empty title="No enquiries here" /></Card>
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {rows.map((e) => (
              <li key={e.id} className="px-4 py-3 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-52">
                  <p className="font-medium">{e.name || e.mobile || e.email}{e.company && <span className="text-ink-3 font-normal"> · {e.company}</span>}</p>
                  <p className="text-xs text-ink-3">{[svc(e.service_code), loc(e.location_id), e.on_date && fmtDate(e.on_date), e.headcount && `${e.headcount} people`, e.mobile]
                    .filter(Boolean).join(" · ")}</p>
                </div>
                <Badge tone={e.outcome === "booked" ? "green" : e.outcome === "not_booked" ? "grey" : "amber"}>{OUTCOME[e.outcome]}</Badge>
                {e.outcome === "open" && <>
                  <Button variant="outline" className="h-9" onClick={() => setOutcome.mutate({ e, outcome: "booked" })}>Booked</Button>
                  <Button variant="ghost" className="h-9" onClick={() => setOutcome.mutate({ e, outcome: "not_booked" })}>Not booked</Button>
                </>}
                {e.lead_id ? <Link to={`/leads/${e.lead_id}`} className="text-sm text-pulse">View lead</Link>
                  : <Button variant="quiet" className="h-9 px-1" onClick={() => setConverting(e)}><ArrowRightCircle className="size-4" /> Make a lead</Button>}
                <button className="p-2 rounded-lg hover:bg-mist text-ink-2" aria-label="Edit enquiry" onClick={() => setEditing(e)}><Pencil className="size-4" /></button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <ErrorNote error={setOutcome.error} />
      {editing && <EnquirySheet enquiry={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {converting && <ConvertSheet enquiry={converting} onClose={() => setConverting(null)} />}
    </>
  );
}

function EnquirySheet({ enquiry, onClose }: { enquiry: Enquiry | null; onClose: () => void }) {
  const services = useServices();
  const locations = useLocations();
  const sources = useRefItems();
  const [f, setF] = useState({
    name: enquiry?.name ?? "", mobile: enquiry?.mobile ?? "", email: enquiry?.email ?? "", company: enquiry?.company ?? "",
    service_code: enquiry?.service_code ?? "", on_date: enquiry?.on_date ?? todayIST(), location_id: enquiry?.location_id ?? "",
    headcount: enquiry?.headcount ? String(enquiry.headcount) : "", source: enquiry?.source ?? "", note: enquiry?.note ?? "",
    outcome: enquiry?.outcome ?? ("open" as Enquiry["outcome"]),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(() => rpc("save_enquiry", { p_id: enquiry?.id ?? null, p: f }), { refresh: ["enquiries"], done: "Enquiry saved", onDone: onClose });
  const ok = !!(f.name.trim() || f.mobile.trim() || f.email.trim());
  return (
    <Sheet open onClose={onClose} title={enquiry ? "Edit enquiry" : "New short-term enquiry"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={!ok} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name"><Input value={f.name} onChange={set("name")} autoFocus /></Field>
          <Field label="Mobile"><Input inputMode="tel" value={f.mobile} onChange={set("mobile")} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Email"><Input type="email" value={f.email} onChange={set("email")} /></Field>
          <Field label="Company (optional)"><Input value={f.company} onChange={set("company")} /></Field>
        </div>
        <Field label="Looking for"><Select value={f.service_code} onChange={set("service_code")}>
          <option value="">Not sure yet</option>
          {(services.data ?? []).filter((s) => s.active).sort((a, b) => (a.term === b.term ? 0 : a.term === "short" ? -1 : 1))
            .map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </Select></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Date"><Input type="date" value={f.on_date} onChange={set("on_date")} /></Field>
          <Field label="Location"><Select value={f.location_id} onChange={set("location_id")}>
            <option value="">Any</option>
            {(locations.data ?? []).filter((l) => l.active).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select></Field>
          <Field label="People"><Input inputMode="numeric" value={f.headcount} onChange={(e) => setF({ ...f, headcount: e.target.value.replace(/\D/g, "") })} /></Field>
        </div>
        <Field label="Source"><Select value={f.source} onChange={set("source")}>
          <option value="">—</option>
          {(sources.data ?? []).filter((s) => s.list === "lead_source" && s.active).map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
        </Select></Field>
        <Field label="Note"><Textarea rows={2} value={f.note} onChange={set("note")} /></Field>
        {enquiry && <Field label="Outcome"><Pills value={f.outcome} onChange={(v) => setF({ ...f, outcome: v })}
          options={(Object.keys(OUTCOME) as Enquiry["outcome"][]).map((o) => ({ value: o, label: OUTCOME[o] }))} /></Field>}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function ConvertSheet({ enquiry, onClose }: { enquiry: Enquiry; onClose: () => void }) {
  const me = useMe();
  const people = usePeople();
  const nav = useNavigate();
  const [owner, setOwner] = useState(me.user_id);
  const [date, setDate] = useState(addDays(todayIST(), 1));
  const [force, setForce] = useState(false);
  const save = useAction(() => rpc<string>("enquiry_to_lead", { p_id: enquiry.id, p_owner: owner, p_next_followup: date, p_duplicates_checked: force }),
    { refresh: ["enquiries", "leads"], done: "Lead added" });
  const dupError = save.error?.message.includes("already have");
  return (
    <Sheet open onClose={onClose} title="Make a long-term lead"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button busy={save.isPending} disabled={!date || (dupError && !force)} onClick={() => save.mutate(undefined, { onSuccess: (id) => { onClose(); nav(`/leads/${id}`); } })}>Make lead</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">The contact details and source carry over. Add what they need on the lead.</p>
        <Field label="Owner"><Select value={owner} onChange={(e) => setOwner(e.target.value)}>
          {owners(people.data).map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name || p.email}</option>)}
        </Select></Field>
        <Field label="Next follow-up"><Input type="date" min={todayIST()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
        {dupError && <label className="flex items-start gap-2 text-sm cursor-pointer">
          <input type="checkbox" className="mt-1" checked={force} onChange={(e) => setForce(e.target.checked)} />
          <span>I've checked Leads. This is a different enquiry, so add it anyway.</span>
        </label>}
      </div>
    </Sheet>
  );
}
