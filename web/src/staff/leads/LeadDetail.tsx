import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft, Building2, CalendarClock, Check, Mail, MapPin, MessageCircle, Pencil, Phone, RotateCcw, Trophy, UserRound, X,
} from "lucide-react";
import { rpc } from "../../shared/supabase";
import { Avatar, Badge, Button, Card, Empty, ErrorNote, Field, Input, Pills, Select, Sheet, Spinner, Textarea, cx, useToast } from "../../shared/ui";
import { addDays, fmtDate, fmtDateTime, rupees, todayIST } from "../../shared/format";
import { useAction, useAggregators, useLocations, useRefItems, useServices } from "../settings/data";
import {
  KIND_LABEL, OUTCOME_LABEL, STAGE_LABEL, STAGE_TONE, leadTitle, owners, personName, useActivities, useLead, useLeadExtension, usePeople,
  whatsappLink, type Activity, type Lead, type Stage,
} from "./data";
import { useLeadApprovals, type ApprovalRow } from "../approvals/data";
import { AcceptedStrip } from "../proposals/AcceptedStrip";
import { useProposalRefs } from "../proposals/data";
import { ProposalsCard } from "../proposals/ProposalsCard";
import { LeadFlag } from "./LeadFlag";
import { Extensions } from "./Extensions";
import { LeadForm } from "./LeadForm";
import { FollowupDate } from "./LeadsPage";
import { CreateCustomerSheet, useCustomerChoice } from "../customers/CustomerChoice";
import { CUSTOMER_REFRESH, useLeadCustomer } from "../customers/data";

type Panel = "log" | "followup" | "owner" | "stage" | "lost" | "won" | "reopen" | "checkback" | "edit" | "undo" | "customer" | null;
const REFRESH = ["leads", "lead_activities", "approvals", "lead_extension_state", "proposals"];
/** The Extensions card and the flag banner show extension requests only (05 ux §3) */
const isExtension = (r: ApprovalRow) => r.type === "lead_extension";
/** Waiting approval requests on the lead's proposals, oldest first (05 ux §3, Won and Lost sheets) */
export const waitingProposalRequests = (rs: ApprovalRow[] | undefined) =>
  (rs ?? []).filter((r) => r.target_type === "proposal_version" && r.status === "waiting")
    .sort((a, b) => Date.parse(a.requested_at) - Date.parse(b.requested_at));

export default function LeadDetail() {
  const { id } = useParams();
  const lead = useLead(id);
  const acts = useActivities(id);
  const people = usePeople();
  const ext = useLeadExtension(id);
  const reqs = useLeadApprovals(id);
  const customer = useLeadCustomer(id, lead.data?.stage === "won" || lead.data?.kind === "expansion");
  const [panel, setPanel] = useState<Panel>(null);
  const [logKind, setLogKind] = useState<Activity["kind"]>("call");
  const toast = useToast();
  const quickLog = useAction((a: { kind: "whatsapp" | "email"; note: string }) =>
    rpc("log_lead_activity", { p_lead: id, p_kind: a.kind, p_outcome: null, p_note: a.note, p_next_followup: null }), { refresh: REFRESH });

  if (lead.isLoading) return <Spinner />;
  if (lead.error) return <ErrorNote error={lead.error} />;
  const l = lead.data;
  if (!l) return <Empty title="Lead not found" action={<Link to="/leads" className="text-pulse">Back to leads</Link>} />;
  const open = l.is_open;
  const extRequests = reqs.data?.filter(isExtension);
  const proposalWaiting = waitingProposalRequests(reqs.data);
  const wa = l.whatsapp || l.mobile;

  const openWhatsApp = () => {
    window.open(whatsappLink(wa), "_blank", "noopener");
    quickLog.mutate({ kind: "whatsapp", note: "Opened WhatsApp from Command Centre" }, { onSuccess: () => toast("WhatsApp attempt logged. Add how it went when they reply.") });
  };
  const openEmail = () => {
    window.location.href = `mailto:${l.email}`;
    quickLog.mutate({ kind: "email", note: "Opened email from Command Centre" }, { onSuccess: () => toast("Email attempt logged") });
  };
  const startLog = (k: Activity["kind"]) => { setLogKind(k); setPanel("log"); };

  return (
    <>
      <Link to="/leads" className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink mb-3"><ArrowLeft className="size-4" /> Leads</Link>
      <div className="flex flex-wrap items-start gap-3 mb-4">
        <div className="flex-1 min-w-60">
          <h1 className="text-2xl font-semibold">{leadTitle(l)}</h1>
          <p className="text-sm text-ink-3 mt-0.5">{[l.designation, l.company].filter(Boolean).join(", ")}{(l.designation || l.company) ? " · " : ""}{l.ref}
            {l.kind === "expansion" && <> · Expansion for {customer.data
              ? <Link to={`/customers/${customer.data.customer.id}`} className="text-pulse font-medium">{customer.data.customer.name}</Link> : <b className="text-ink-2">{l.existing_client}</b>}</>}</p>
        </div>
        <Badge tone={STAGE_TONE[l.stage]}>{STAGE_LABEL[l.stage]}</Badge>
      </div>

      <StageTrack stage={l.stage} />

      <AcceptedStrip lead={l} onMarkWon={() => setPanel("won")} />

      <LeadFlag lead={l} ext={ext.data} requests={extRequests} people={people.data} />

      <div className="grid lg:grid-cols-[1fr_22rem] gap-4 mt-4 items-start">
        <div className="space-y-4 min-w-0">
          {open && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => startLog("call")}><Phone className="size-4" /> Log a contact</Button>
              <Button variant="outline" onClick={() => setPanel("stage")}>Change stage</Button>
              <Button variant="go" onClick={() => setPanel("won")}><Trophy className="size-4" /> Won</Button>
              <Button variant="outline" onClick={() => setPanel("lost")}><X className="size-4" /> Lost</Button>
            </div>
          )}
          {l.stage === "lost" && (
            <Card className="p-4 flex flex-wrap items-center gap-3">
              <div className="flex-1 text-sm">
                <p><b>Lost:</b> <LostReason lead={l} /></p>
                {l.check_back_on && <p className="text-ink-3">Check back on {fmtDate(l.check_back_on)}</p>}
              </div>
              <Button variant="outline" onClick={() => setPanel("checkback")}><CalendarClock className="size-4" /> {l.check_back_on ? "Change check-back" : "Set a check-back"}</Button>
              <Button variant="outline" onClick={() => setPanel("reopen")}><RotateCcw className="size-4" /> Reopen</Button>
            </Card>
          )}
          {l.stage === "won" && (
            <Card className="p-4 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-52 text-sm">
                <p><b>Won:</b> {l.won_note}</p>
                {customer.data ? (l.kind === "expansion" ? null : <p className="text-ink-3 mt-1">Customer: <Link to={`/customers/${customer.data.customer.id}`} className="text-pulse font-medium">{customer.data.customer.name}</Link></p>)
                  : customer.isError ? <p className="text-ink-3 mt-1">Couldn't load the customer record. Refresh the page to try again.</p>
                  : customer.isSuccess && <p className="text-ink-3 mt-1">No customer record yet.</p>}
              </div>
              {customer.isSuccess && !customer.data && <Button onClick={() => setPanel("customer")}>Create customer record</Button>}
              <Button variant="outline" onClick={() => setPanel("undo")}><RotateCcw className="size-4" /> This didn't go ahead</Button>
            </Card>
          )}

          <ProposalsCard lead={l} />

          <Card>
            <div className="px-4 pt-3 pb-2 flex items-center">
              <h2 className="font-semibold flex-1">History</h2>
              {open && <Button variant="quiet" className="h-8 px-1" onClick={() => startLog("note")}>Add a note</Button>}
            </div>
            {acts.isLoading ? <Spinner /> : <Timeline acts={acts.data ?? []} people={people.data} />}
          </Card>
        </div>

        <div className="space-y-4">
          {open && (
            <Card className="p-4">
              <div className="flex items-start gap-3">
                <CalendarClock className="size-5 text-pulse mt-0.5" />
                <div className="flex-1">
                  <p className="text-xs text-ink-3">Next follow-up</p>
                  <p className="text-[15px]"><FollowupDate lead={l} /></p>
                </div>
                <Button variant="quiet" className="h-8 px-0" onClick={() => setPanel("followup")}>Change</Button>
              </div>
            </Card>
          )}
          <Card className="p-4">
            <div className="flex items-start gap-3">
              <UserRound className="size-5 text-pulse mt-0.5" />
              <div className="flex-1"><p className="text-xs text-ink-3">Owner</p><p className="text-[15px]">{l.owner_name || "—"}</p></div>
              <Button variant="quiet" className="h-8 px-0" onClick={() => setPanel("owner")}>Change</Button>
            </div>
          </Card>
          <Extensions lead={l} extensionCount={ext.data?.extension_count ?? 0} requests={extRequests} loading={reqs.isLoading}
            error={reqs.error} onRetry={() => { void reqs.refetch(); }} />
          <Card className="p-4 space-y-3">
            <div className="flex items-center"><h2 className="font-semibold flex-1">Contact</h2>
              <button className="p-1.5 rounded-lg hover:bg-mist text-ink-2" aria-label="Edit lead" onClick={() => setPanel("edit")}><Pencil className="size-4" /></button></div>
            <dl className="text-sm space-y-1.5">
              {l.mobile && <div><dt className="text-ink-3 text-xs">Mobile</dt><dd>{l.mobile}</dd></div>}
              {l.whatsapp && l.whatsapp !== l.mobile && <div><dt className="text-ink-3 text-xs">WhatsApp</dt><dd>{l.whatsapp}</dd></div>}
              {l.email && <div><dt className="text-ink-3 text-xs">Email</dt><dd className="break-all">{l.email}</dd></div>}
              {!l.mobile && !l.email && <p className="text-ink-3">No phone or email yet.</p>}
            </dl>
            {open && (
              <div className="flex flex-wrap gap-2">
                {l.mobile && <a href={`tel:${l.mobile.replace(/[^\d+]/g, "")}`} onClick={() => startLog("call")}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-line text-sm font-medium hover:bg-mist"><Phone className="size-4" /> Call</a>}
                {wa && <button onClick={openWhatsApp} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-line text-sm font-medium hover:bg-mist">
                  <MessageCircle className="size-4 text-leaf-dark" /> WhatsApp</button>}
                {l.email && <button onClick={openEmail} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-line text-sm font-medium hover:bg-mist">
                  <Mail className="size-4" /> Email</button>}
              </div>
            )}
            {open && wa && <p className="text-xs text-ink-3">WhatsApp and email open your app and log an attempt. Log the reply when it comes.</p>}
          </Card>
          <Requirement lead={l} />
        </div>
      </div>

      {panel === "edit" && <LeadForm lead={l} onClose={() => setPanel(null)} />}
      {panel === "log" && <LogSheet lead={l} kind={logKind} onClose={() => setPanel(null)} />}
      {panel === "followup" && <FollowupSheet lead={l} onClose={() => setPanel(null)} />}
      {panel === "owner" && <OwnerSheet lead={l} onClose={() => setPanel(null)} />}
      {panel === "stage" && <StageSheet lead={l} onClose={() => setPanel(null)} />}
      {panel === "lost" && <LostSheet lead={l} onClose={() => setPanel(null)} requestWaiting={!!ext.data?.extension_waiting} proposalRequests={proposalWaiting} approvalsFailed={reqs.isError} />}
      {panel === "won" && <WonSheet lead={l} onClose={() => setPanel(null)} requestWaiting={!!ext.data?.extension_waiting} proposalRequests={proposalWaiting} approvalsFailed={reqs.isError} />}
      {panel === "customer" && <CreateCustomerSheet lead={l} onClose={() => setPanel(null)} />}
      {panel === "undo" && <UndoSheet lead={l} onClose={() => setPanel(null)} />}
      {panel === "reopen" && <ReopenSheet lead={l} onClose={() => setPanel(null)} />}
      {panel === "checkback" && <CheckBackSheet lead={l} onClose={() => setPanel(null)} />}
    </>
  );
}

function StageTrack({ stage }: { stage: Stage }) {
  const steps: Stage[] = ["new", "requirement_understood", "proposal_sent", "in_discussion"];
  const idx = steps.indexOf(stage);
  const closed = stage === "won" || stage === "lost";
  return (
    <ol className="flex items-center gap-1 overflow-x-auto no-scrollbar">
      {[...steps, closed ? stage : "won"].map((s, i) => {
        const done = closed ? i < steps.length || s === stage : i < idx;
        const current = s === stage;
        return (
          <li key={s} className="flex items-center gap-1 shrink-0">
            <span className={cx("inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium whitespace-nowrap",
              current ? (stage === "lost" ? "bg-alert text-white" : stage === "won" ? "bg-leaf text-ink" : "bg-ink text-white")
                : done ? "bg-[#E3EEF8] text-pulse-dark" : "bg-white border border-line text-ink-3")}>
              {done && !current && <Check className="size-3" />}{i === steps.length && !closed ? "Won / Lost" : STAGE_LABEL[s]}
            </span>
            {i < steps.length && <span className="w-3 h-px bg-line" />}
          </li>
        );
      })}
    </ol>
  );
}

function LostReason({ lead }: { lead: Lead }) {
  const items = useRefItems();
  const r = items.data?.find((i) => i.list === "lost_reason" && i.code === lead.lost_reason);
  return <>{r?.label ?? lead.lost_reason}{lead.lost_detail && ` (${lead.lost_detail})`}</>;
}

function Requirement({ lead }: { lead: Lead }) {
  const services = useServices();
  const locations = useLocations();
  const sources = useRefItems();
  const aggs = useAggregators();
  const svc = lead.service_codes.map((c) => services.data?.find((s) => s.code === c)?.name ?? c);
  const locs = lead.location_ids.map((id) => locations.data?.find((x) => x.id === id)?.name ?? "?");
  const source = sources.data?.find((s) => s.list === "lead_source" && s.code === lead.source)?.label ?? lead.source;
  const agg = aggs.data?.find((a) => a.id === lead.aggregator_id)?.name;
  const rows: [string, React.ReactNode][] = [
    ["Source", <>{source}{agg ? ` · ${agg}` : ""}{lead.aggregator_ref ? ` · ref ${lead.aggregator_ref}` : ""}{lead.source_detail ? ` · ${lead.source_detail}` : ""}</>],
    ["Services", svc.join(", ")], ["Seats", lead.seats ?? ""], ["Locations", locs.join(", ")],
    ["Move-in", fmtDate(lead.move_in)], ["Duration", lead.duration_months ? `${lead.duration_months} months` : ""],
    ["Budget", lead.budget_paise ? `${rupees(lead.budget_paise)} a month` : ""],
  ];
  return (
    <Card className="p-4">
      <h2 className="font-semibold mb-2 flex items-center gap-2"><Building2 className="size-4 text-pulse" /> Requirement</h2>
      <dl className="text-sm grid grid-cols-[5.5rem_1fr] gap-y-1.5">
        {rows.filter(([, v]) => v !== "" && v !== null).map(([k, v]) => <div key={k} className="contents"><dt className="text-ink-3">{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {lead.notes && <p className="text-sm mt-3 whitespace-pre-wrap text-ink-2">{lead.notes}</p>}
      {locs.length > 0 && <p className="text-xs text-ink-3 mt-3 flex items-center gap-1"><MapPin className="size-3" /> Location details and photos fill in on proposals.</p>}
    </Card>
  );
}

function Timeline({ acts, people }: { acts: Activity[]; people?: ReturnType<typeof usePeople>["data"] }) {
  if (!acts.length) return <p className="px-4 pb-4 text-sm text-ink-3">No contact yet. The first call or message should happen within one working day.</p>;
  return (
    <ul className="divide-y divide-line border-t border-line">
      {acts.map((a) => (
        <li key={a.id} className="px-4 py-3 flex gap-3">
          <Avatar name={personName(people, a.by_user)} size={28} side={a.kind === "update" ? "system" : "pulsebay"} />
          <div className="flex-1 min-w-0 text-sm">
            <p className="flex flex-wrap items-center gap-x-2">
              <span className="font-medium">{a.kind === "update" ? "Update" : KIND_LABEL[a.kind]}</span>
              {a.outcome && <Badge tone={a.outcome === "reached" || a.outcome === "replied" ? "green" : a.outcome === "no_answer" ? "red" : "amber"}>{OUTCOME_LABEL[a.outcome]}</Badge>}
              <span className="text-ink-3 text-xs">{personName(people, a.by_user)} · {fmtDateTime(a.at)}</span>
            </p>
            {a.note && <p className="text-ink-2 whitespace-pre-wrap mt-0.5">{a.note}</p>}
            {a.next_followup && <p className="text-xs text-ink-3 mt-0.5">Next follow-up set to {fmtDate(a.next_followup)}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

// ── Panels ─────────────────────────────────────────────────────────────────
const nextDefault = (l: Lead) => (l.next_followup && l.next_followup > todayIST() ? l.next_followup : addDays(todayIST(), 1));

function LogSheet({ lead, kind: initialKind, onClose }: { lead: Lead; kind: Activity["kind"]; onClose: () => void }) {
  const [kind, setKind] = useState<Activity["kind"]>(initialKind);
  const [outcome, setOutcome] = useState<Activity["outcome"]>(null);
  const [note, setNote] = useState("");
  const [next, setNext] = useState(addDays(todayIST(), 2));
  const contact = kind === "call" || kind === "whatsapp" || kind === "email";
  const save = useAction(() => rpc("log_lead_activity", { p_lead: lead.id, p_kind: kind, p_outcome: contact ? outcome : null, p_note: note,
    p_next_followup: lead.is_open ? next : null }), { refresh: REFRESH, done: "Logged", onDone: onClose });
  const blocked = (kind === "call" && !outcome) || (kind === "note" && note.trim().length < 2) || (lead.is_open && !next);
  return (
    <Sheet open onClose={onClose} title={kind === "note" ? "Add a note" : "Log a contact"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={blocked} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="What happened">
          <Pills value={kind} onChange={(v) => { setKind(v); setOutcome(null); }} options={(["call", "whatsapp", "email", "meeting", "site_visit", "note"] as const)
            .map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
        </Field>
        {contact && <Field label="Outcome" hint={kind === "call" ? "Required for a call." : "Optional."}>
          <Pills value={outcome} onChange={(v) => setOutcome(v)} options={(Object.keys(OUTCOME_LABEL) as NonNullable<Activity["outcome"]>[])
            .map((o) => ({ value: o, label: OUTCOME_LABEL[o] }))} />
        </Field>}
        <Field label="Note"><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === "site_visit" ? "Who came, what they liked" : "What was said"} /></Field>
        {lead.is_open && <Field label="Next follow-up" hint="Every open lead needs one.">
          <Input type="date" min={todayIST()} value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function FollowupSheet({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const [date, setDate] = useState(nextDefault(lead));
  const [note, setNote] = useState("");
  const save = useAction(() => rpc("set_lead_followup", { p_lead: lead.id, p_date: date, p_note: note }), { refresh: REFRESH, done: "Follow-up moved", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title="Next follow-up"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={!date} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Date"><Input type="date" min={todayIST()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Why (optional)"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. They're travelling this week" /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function OwnerSheet({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const people = usePeople();
  const [owner, setOwner] = useState(lead.owner_id);
  const [note, setNote] = useState("");
  const save = useAction(() => rpc("set_lead_owner", { p_lead: lead.id, p_owner: owner, p_note: note }), { refresh: REFRESH, done: "Owner changed", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title="Change owner"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={owner === lead.owner_id} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Owner"><Select value={owner} onChange={(e) => setOwner(e.target.value)}>
          {owners(people.data).map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name || p.email}</option>)}
        </Select></Field>
        <Field label="Note (optional)"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. ECR leads go to Nivetha" /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function StageSheet({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const choices = (["new", "requirement_understood", "in_discussion"] as const).filter((s) => s !== lead.stage);
  const [stage, setStage] = useState<Stage>(choices[0]);
  const [note, setNote] = useState("");
  const save = useAction(() => rpc("set_lead_stage", { p_lead: lead.id, p_stage: stage, p_note: note }), { refresh: REFRESH, done: "Stage changed", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title="Change stage"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Move to"><Pills value={stage} onChange={setStage} options={choices.map((s) => ({ value: s, label: STAGE_LABEL[s] }))} /></Field>
        <p className="text-xs text-ink-3">"Proposal sent" is set when you mark a proposal sent. Use Won or Lost to close a lead.</p>
        <Field label="Note (optional)"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

const WAITING_LINE = "The waiting request for more time will close as no longer needed.";

/**
 * One line per waiting proposal approval request, beside 04's WAITING_LINE (05 ux §3); a line waits for its ref.
 * Never dropped silently: version-only wording if the refs read fails (S-WON-LOST-NOREF), a general line if the
 * approvals read fails (S-WON-LOST-NOAPPROVALS).
 */
function ProposalWaitingLines({ requests, approvalsFailed }: { requests: ApprovalRow[]; approvalsFailed: boolean }) {
  const refs = useProposalRefs([...new Set(requests.map((r) => r.target_id))].sort());
  const line = (text: string) => <p className="text-sm text-ink-3">{text}</p>;
  if (approvalsFailed) return line("Any waiting approval request for a proposal on this lead will close as no longer needed.");
  if (refs.isError && requests.length) return line(requests.length === 1
    ? `The waiting approval request for version ${requests[0].target_version} of a proposal on this lead will close as no longer needed.`
    : `The ${requests.length} waiting approval requests for proposals on this lead will close as no longer needed.`);
  return <>{requests.map((r) => {
    const ref = refs.data?.find((x) => x.id === r.target_id)?.ref;
    return ref ? <p key={r.id} className="text-sm text-ink-3">The waiting approval request for proposal {ref}, version {r.target_version} will close as no longer needed.</p> : null;
  })}</>;
}

export function LostSheet({ lead, onClose, requestWaiting, proposalRequests = [], approvalsFailed = false }: {
  lead: Lead; onClose: () => void; requestWaiting: boolean; proposalRequests?: ApprovalRow[]; approvalsFailed?: boolean;
}) {
  const items = useRefItems();
  const reasons = (items.data ?? []).filter((i) => i.list === "lost_reason" && i.active);
  const [reason, setReason] = useState("");
  const [detail, setDetail] = useState("");
  const [checkBack, setCheckBack] = useState("");
  const r = reasons.find((x) => x.code === reason);
  const save = useAction(() => rpc("close_lead_lost", { p_lead: lead.id, p_reason: reason, p_detail: detail, p_check_back: checkBack || null }),
    { refresh: REFRESH, done: "Lead closed as lost", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title="Close as lost"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant="danger" busy={save.isPending} disabled={!r || (r.needs_detail && detail.trim().length < 2)} onClick={() => save.mutate(undefined)}>Close as lost</Button></>}>
      <div className="space-y-4">
        {requestWaiting && <p className="text-sm text-ink-3">{WAITING_LINE}</p>}
        <ProposalWaitingLines requests={proposalRequests} approvalsFailed={approvalsFailed} />
        <Field label="Why"><Select value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="" disabled>Pick a reason</option>
          {reasons.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}
        </Select></Field>
        {r?.needs_detail && <Field label={r.detail_hint}><Input value={detail} onChange={(e) => setDetail(e.target.value)} autoFocus /></Field>}
        <Field label="Check back on (optional)" hint="The lead comes back to your list on this date.">
          <Input type="date" min={addDays(todayIST(), 1)} value={checkBack} onChange={(e) => setCheckBack(e.target.value)} />
        </Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

export function WonSheet({ lead, onClose, requestWaiting, proposalRequests = [], approvalsFailed = false }: {
  lead: Lead; onClose: () => void; requestWaiting: boolean; proposalRequests?: ApprovalRow[]; approvalsFailed?: boolean;
}) {
  const [note, setNote] = useState("");
  const save = useAction((a: { payload: object; checked: boolean }) => rpc("win_lead", { p_lead: lead.id, p_note: note, p_customer: a.payload, p_duplicates_checked: a.checked }),
    { refresh: [...REFRESH, "customers"], done: "Lead won", onDone: onClose });
  const choice = useCustomerChoice(lead, save.error);
  return (
    <Sheet open onClose={onClose} title="Mark as won"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="go" busy={save.isPending} disabled={note.trim().length < 3 || !choice.ready} onClick={() => save.mutate(choice)}>Mark won</Button></>}>
      <div className="space-y-4">
        {requestWaiting && <p className="text-sm text-ink-3">{WAITING_LINE}</p>}
        <ProposalWaitingLines requests={proposalRequests} approvalsFailed={approvalsFailed} />
        <Field label="What did they sign up for?"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 4-seater cabin at ECR from 1 Jan, 11 months" /></Field>
        {choice.fields}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

/** The win was a mistake, or the client backed out before starting. Any staff member, with a reason (14 FR-5) */
function UndoSheet({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(addDays(todayIST(), 1));
  const save = useAction(() => rpc("undo_won_lead", { p_lead: lead.id, p_reason: reason, p_next_followup: date }), { refresh: CUSTOMER_REFRESH, done: "Win undone", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title="Undo this win"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="danger" busy={save.isPending} disabled={reason.trim().length < 3 || !date} onClick={() => save.mutate(undefined)}>Undo the win</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">The lead goes back to In discussion. If this win made a new customer record, it is closed, not deleted, and winning the lead again opens it. An accepted proposal stays accepted.</p>
        <Field label="Why" hint="Kept in the history."><Textarea rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. They backed out before paying the deposit" /></Field>
        <Field label="Next follow-up"><Input type="date" min={todayIST()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function ReopenSheet({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const [date, setDate] = useState(addDays(todayIST(), 1));
  const [note, setNote] = useState("");
  const save = useAction(() => rpc("reopen_lead", { p_lead: lead.id, p_next_followup: date, p_note: note }), { refresh: REFRESH, done: "Lead reopened", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title="Reopen lead"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={!date} onClick={() => save.mutate(undefined)}>Reopen</Button></>}>
      <div className="space-y-4">
        <Field label="Next follow-up"><Input type="date" min={todayIST()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Why (optional)"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. They called back" /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

/** A lost lead that still isn't ready: a new check-back date, or none. History keeps the note */
function CheckBackSheet({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const had = lead.check_back_on;
  const [stop, setStop] = useState(false);
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const save = useAction(() => rpc("set_lead_check_back", { p_lead: lead.id, p_date: stop ? null : date, p_note: note }),
    { refresh: REFRESH, done: stop ? "Check-back removed" : "Check-back set", onDone: onClose });
  const blocked = note.trim().length < 3 || (!stop && (date <= todayIST() || date === had));
  return (
    <Sheet open onClose={onClose} title={had ? "Change check-back" : "Set a check-back"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={blocked} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        {had && <p className="text-sm text-ink-3">Now set for {fmtDate(had)}.</p>}
        {had && <Field label="What next">
          <Pills value={stop ? "stop" : "date"} onChange={(v) => setStop(v === "stop")} options={[{ value: "date", label: "A new date" }, { value: "stop", label: "No more check-backs" }]} />
        </Field>}
        {!stop && <Field label="Check back on"><Input type="date" min={addDays(todayIST(), 1)} value={date} onChange={(e) => setDate(e.target.value)} /></Field>}
        <Field label="What happened" hint="Kept in the lead's history.">
          <Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Budget moved to April" />
        </Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
