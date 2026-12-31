import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Building2, Pencil, Plus } from "lucide-react";
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Select, Sheet, Spinner } from "../../shared/ui";
import { fmtDate, fmtDateTime } from "../../shared/format";
import { LocationPicker } from "../../shared/LocationPicker";
import { rpc } from "../../shared/supabase";
import { useAction, useLocations } from "../settings/data";
import { STAGE_LABEL, leadTitle, owners, personName, usePeople } from "../leads/data";
import { Checklist } from "./Checklist";
import { ContactSheet, LeftSheet } from "./ContactSheets";
import { CustomerNumber } from "./CustomersPage";
import { Documents } from "./Documents";
import { kindLabel, type DocumentKind } from "./documents-data";
import { ITEM_LABEL, type ChecklistItem } from "./items";
import { notVerifiedYet, useChecklist, useOnboarding } from "./onboarding-data";
import { Waiting } from "./PondyGst";
import { EntitySheet, regNoLabel } from "./EntitySheet";
import {
  CUSTOMER_REFRESH, HISTORY_LIMIT, entityName, roleLabel, typeLabel, useCustomer, useCustomerContacts, useCustomerEntities, useCustomerEvents, useCustomerLeads,
  type ContactRow, type CustomerEvent, type CustomerRow, type EntityRow,
} from "./data";

type Panel = "edit" | "owner" | { entity: EntityRow | null } | { contact: ContactRow | null; signsFor?: EntityRow } | { left: ContactRow } | null;

export default function CustomerPage() {
  const { id = "" } = useParams();
  const customer = useCustomer(id);
  const back = <Link to="/customers" className="inline-flex items-center gap-1 text-sm text-ink-3 mb-3 hover:text-ink"><ArrowLeft className="size-4" /> Customers</Link>;
  if (customer.isLoading) return <Spinner />;
  if (customer.error) return <>{back}<Card className="p-4 space-y-3">
    <p className="font-medium">Couldn't load this customer.</p><ErrorNote error={customer.error} />
    <Button variant="outline" onClick={() => { void customer.refetch(); }}>Try again</Button>
  </Card></>;
  if (!customer.data) return <>{back}<Card><Empty title="Customer not found">It may have been opened from an old link.</Empty></Card></>;
  return <>{back}<Record key={id} c={customer.data} /></>;
}

function Record({ c }: { c: CustomerRow }) {
  const [panel, setPanel] = useState<Panel>(null);
  const entities = useCustomerEntities(c.id);
  const contacts = useCustomerContacts(c.id);
  const close = () => setPanel(null);
  const open = c.state !== "closed";
  return (
    <>
      <div className="flex flex-wrap items-start gap-3 mb-5">
        <div className="flex-1 min-w-0 basis-64">
          <h1 className="text-2xl font-semibold break-words">{c.name}</h1>
          <p className="text-sm mt-1.5">{c.state === "provisional" ? <span className="text-amber font-medium">Provisional: the number is issued when their documents are verified</span> : <CustomerNumber customer={c} />}</p>
          <p className="text-sm text-ink-3 mt-1.5">Owner: <b className="text-ink-2">{c.owner_name}</b> · {c.location_names.join(", ")}</p>
          {!open && <p className="text-sm text-ink-2 mt-1.5">Closed on {fmtDate(c.closed_at)}: {c.closed_reason}. Winning the lead again opens this record.</p>}
        </div>
        {open && <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setPanel("edit")}>Change name or locations</Button>
          <Button variant="outline" onClick={() => setPanel("owner")}>Change owner</Button>
        </div>}
      </div>
      <div className="grid gap-4 grid-cols-1 lg:grid-cols-2 items-start">
        {open && <div className="lg:col-span-2"><Checklist c={c} entities={entities.data ?? []} contacts={contacts.data ?? []} onEntity={(entity) => setPanel({ entity })} onSignatory={(signsFor) => setPanel({ contact: null, signsFor })} /></div>}
        <Companies c={c} read={entities} open={open} onEdit={(entity) => setPanel({ entity })} />
        <Contacts c={c} read={contacts} entities={entities.data ?? []} open={open} onEdit={(contact) => setPanel({ contact })} onLeft={(left) => setPanel({ left })} />
        <Documents c={c} entities={entities.data ?? []} contacts={contacts.data ?? []} open={open} />
        <Leads c={c} />
        <History c={c} entities={entities.data ?? []} contacts={contacts.data ?? []} />
      </div>
      {panel === "edit" && <EditSheet c={c} onClose={close} />}
      {panel === "owner" && <OwnerSheet c={c} onClose={close} />}
      {panel && typeof panel === "object" && "entity" in panel && <EntitySheet customerId={c.id} entity={panel.entity} onClose={close} />}
      {panel && typeof panel === "object" && "contact" in panel && <ContactSheet customerId={c.id} contact={panel.contact} signsFor={panel.signsFor} contacts={contacts.data ?? []} entities={entities.data ?? []} onClose={close} />}
      {panel && typeof panel === "object" && "left" in panel && <LeftSheet contact={panel.left} contacts={contacts.data ?? []} onClose={close} />}
    </>
  );
}

export type Read = { isLoading: boolean; error: unknown; refetch: () => unknown };
/** One part of the page. A failed read spoils only its own part */
export function Part({ title, failed, read, action, children }: { title: string; failed: string; read: Read; action?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <section aria-label={title}>
        <div className="flex items-center gap-3 px-4 min-h-14"><h2 className="font-semibold flex-1">{title}</h2>{!read.error && !read.isLoading && action}</div>
        <div className="border-t border-line">
          {read.isLoading ? <Spinner /> : read.error ? <div className="p-4 space-y-3"><p className="text-sm font-medium">{failed}</p><Button variant="outline" onClick={() => { void read.refetch(); }}>Try again</Button></div> : children}
        </div>
      </section>
    </Card>
  );
}

function Companies({ c, read, open, onEdit }: { c: CustomerRow; read: ReturnType<typeof useCustomerEntities>; open: boolean; onEdit: (e: EntityRow | null) => void }) {
  const makeMain = useAction((id: string) => rpc("set_main_entity", { p_entity: id }), { refresh: CUSTOMER_REFRESH, done: "Main company changed" });
  return (
    <Part title="Companies" failed="Couldn't load the companies." read={read}
      action={open && <Button variant="quiet" onClick={() => onEdit(null)}><Plus className="size-4" /> Add a company</Button>}>
      {makeMain.error && <div className="p-4"><ErrorNote error={makeMain.error} /></div>}
      <ul className="divide-y divide-line">
        {(read.data ?? []).map((e) => {
          const name = entityName(e);
          return (
            <li key={e.id} className="p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <Building2 className="size-4 text-ink-3" />
                <p className="font-medium break-words">{name}</p>
                {e.is_main && (read.data ?? []).length > 1 && <Badge tone="blue">Main company</Badge>}
                {open && <span className="ml-auto flex flex-wrap gap-2">
                  {!e.is_main && <Button variant="quiet" className="h-9" busy={makeMain.isPending} aria-label={`Make ${name} the main company`} onClick={() => makeMain.mutate(e.id)}>Make main</Button>}
                  <Button variant="quiet" className="h-9" aria-label={`Edit ${name}`} onClick={() => onEdit(e)}><Pencil className="size-4" /> Edit</Button>
                </span>}
              </div>
              <dl className="grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1">{entityLines(e, name).map(([k, v]) => (
                <div key={k} className="contents"><dt className="text-ink-3">{k}</dt><dd className={v === NOT_ADDED || v === LATER ? "text-ink-3" : "break-words min-w-0 whitespace-pre-wrap"}>{v}</dd></div>
              ))}</dl>
              <Waiting e={e} many={(read.data ?? []).length > 1} open={open} />
            </li>
          );
        })}
      </ul>
      {read.data?.length === 0 && <p className="p-4 text-sm text-ink-3">No company on {c.name}.</p>}
    </Part>
  );
}

const NOT_ADDED = "Not added", LATER = "After registration";
/** What a company's card says: what is filled in, what is missing, and what can't exist yet */
function entityLines(e: EntityRow, title: string): [string, string][] {
  const future = e.company_type === "to_be_registered";
  const number = (v: string | null) => v ?? (future ? LATER : NOT_ADDED);
  const lines: [string, string | false][] = [
    ["Type", future ? `To be registered as: ${typeLabel(e.intended_form)}` : typeLabel(e.company_type)],
    ["Proposed name", future && (e.proposed_name || NOT_ADDED)],
    ["Legal name", e.legal_name ? e.legal_name !== title && e.legal_name : !future && NOT_ADDED],
    ["Trade name", !!e.trade_name && e.trade_name !== title && e.trade_name],
    [regNoLabel(e.company_type), number(e.registration_no)],
    ["PAN", e.company_type === "proprietorship" ? "Collected with their documents" : number(e.pan)],
    ["GSTIN", number(e.gstin)],
    ["Udyam", e.udyam ?? NOT_ADDED],
    ["Registered address", e.registered_address || NOT_ADDED],
    ["Billing address", !e.billing_same && (e.billing_address || NOT_ADDED)],
  ];
  return lines.filter((l): l is [string, string] => !!l[1]);
}

function Contacts({ c, read, entities, open, onEdit, onLeft }: { c: CustomerRow; read: ReturnType<typeof useCustomerContacts>; entities: EntityRow[]; open: boolean; onEdit: (c: ContactRow | null) => void; onLeft: (c: ContactRow) => void }) {
  const back = useAction((id: string) => rpc("contact_still_here", { p_contact: id }), { refresh: CUSTOMER_REFRESH, done: "Contact is back" });
  const checklist = useChecklist(c.id), onboarding = useOnboarding(c.id);
  const all = read.data ?? [];
  const here = all.filter((p) => !p.left_on).sort((a, b) => Number(b.roles.includes("spoc")) - Number(a.roles.includes("spoc")));
  const left = all.filter((p) => p.left_on);
  const signsFor = (p: ContactRow) => entities.length > 1 && p.entity_id ? entities.find((e) => e.id === p.entity_id) : undefined;
  return (
    <Part title="Contacts" failed="Couldn't load the contacts." read={read}
      action={open && <Button variant="quiet" onClick={() => onEdit(null)}><Plus className="size-4" /> Add a contact</Button>}>
      <ul className="divide-y divide-line">
        {here.map((p) => {
          const company = signsFor(p);
          return (
            <li key={p.id} className="p-4 text-sm space-y-1.5">
              <p className="flex flex-wrap items-center gap-2"><span className="font-medium">{p.name}</span>{p.designation && <span className="text-ink-3">{p.designation}</span>}</p>
              <p className="flex flex-wrap gap-1.5">{p.roles.map((r) => <Badge key={r} tone={r === "spoc" ? "blue" : "grey"}>{roleLabel(r)}{(r === "signatory" || r === "promoter") && company ? `: ${entityName(company)}` : ""}</Badge>)}{notVerifiedYet(p, checklist.data ?? [], onboarding.data?.verified_at) && <Badge tone="amber">Not verified yet</Badge>}</p>
              <p className="flex flex-wrap gap-x-4 gap-y-1 break-all">
                {p.mobile && <a className="text-pulse" href={`tel:${p.mobile.replace(/[^\d+]/g, "")}`}>{p.mobile}</a>}
                {p.whatsapp && <span>WhatsApp {p.whatsapp}</span>}
                {p.email && <a className="text-pulse" href={`mailto:${p.email}`}>{p.email}</a>}
                {!p.mobile && !p.whatsapp && !p.email && <span className="text-ink-3">No phone number or email</span>}
              </p>
              {open && <p className="flex flex-wrap -ml-4">
                <Button variant="quiet" className="h-9" aria-label={`Edit ${p.name}`} onClick={() => onEdit(p)}>Edit</Button>
                <Button variant="quiet" className="h-9" aria-label={`${p.name} left the company`} onClick={() => onLeft(p)}>Left the company</Button>
              </p>}
            </li>
          );
        })}
      </ul>
      {here.length === 0 && <p className="p-4 text-sm text-ink-3">No contacts.</p>}
      {left.length > 0 && <div className="border-t border-line p-4 text-sm">
        <h3 className="font-medium text-ink-3 mb-2">Left</h3>
        {back.error && <ErrorNote error={back.error} />}
        <ul className="space-y-2">{left.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-3">
            <span>{p.name}</span><span className="text-ink-3">Left on {fmtDate(p.left_on)}{p.left_note && `: ${p.left_note}`}</span>
            {open && <Button variant="quiet" className="h-9 px-0" busy={back.isPending} aria-label={`${p.name} still works there`} onClick={() => back.mutate(p.id)}>Still works there</Button>}
          </li>
        ))}</ul>
      </div>}
    </Part>
  );
}

function Leads({ c }: { c: CustomerRow }) {
  const leads = useCustomerLeads(c.id, c.state === "closed" ? c.source_lead_id : null);
  return (
    <Part title="Leads" failed="Couldn't load the leads." read={leads}>
      {leads.data?.length === 0 ? <p className="p-4 text-sm text-ink-3">No leads are linked to this customer.</p> : (
        <ul className="divide-y divide-line">{(leads.data ?? []).map((l) => (
          <li key={l.id}><Link to={`/leads/${l.id}`} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm hover:bg-mist/60">
            <span className="font-medium">{leadTitle(l)}</span><span className="text-ink-3">{l.ref}{l.kind === "expansion" && " · expansion"}</span>
            <span className="ml-auto flex items-center gap-2"><Badge tone={l.stage === "won" ? "green" : "grey"}>{STAGE_LABEL[l.stage]}</Badge><span className="text-ink-3">{fmtDate(l.closed_at ?? l.created_at)}</span></span>
          </Link></li>
        ))}</ul>
      )}
    </Part>
  );
}

function History({ c, entities, contacts }: { c: CustomerRow; entities: EntityRow[]; contacts: ContactRow[] }) {
  const events = useCustomerEvents(c.id);
  const people = usePeople();
  const contact = (id: string | null) => contacts.find((p) => p.id === id)?.name ?? "A contact";
  const company = (id: string | null) => { const e = entities.find((x) => x.id === id); return e ? entityName(e) : "a company"; };
  const text = (e: CustomerEvent) => {
    switch (e.type) {
      case "CUSTOMER_CREATED": return "Customer record created";
      case "CUSTOMER_CLOSED": return "Closed: the win was undone";
      case "CUSTOMER_REOPENED": return "Opened again: the lead was won";
      case "CUSTOMER_OWNER_CHANGED": return `Owner changed to ${personName(people.data, e.data.to)}`;
      case "LEAD_LINKED": return e.data.how === "expansion" ? "Expansion lead linked" : "Won lead linked";
      case "ENTITY_ADDED": return `Company added: ${company(e.record_id)}`;
      case "SIGNATORY_ADDED": return `${contact(e.record_id)} signs for ${company(e.data.entity_id)}`;
      case "CONTACT_LEFT": return `${contact(e.record_id)} left the company`;
      case "CONTACT_BACK": return `${contact(e.record_id)} still works there`;
      case "DOCUMENT_ADDED": return `Document added: ${kindLabel(e.data.kind as DocumentKind)}, version ${e.data.version}`;
      case "DOCUMENT_ACCEPTED": return `Document accepted: ${kindLabel(e.data.kind as DocumentKind)}, version ${e.data.version}`;
      case "DOCUMENT_REJECTED": return `Document rejected: ${kindLabel(e.data.kind as DocumentKind)}, version ${e.data.version}`;
      case "DOCUMENT_REMOVED": return `Accepted document removed: ${kindLabel(e.data.kind as DocumentKind)}, version ${e.data.version}`;
      case "DOCUMENT_INFECTED": return `A virus was found in a file: ${kindLabel(e.data.kind as DocumentKind)}, version ${e.data.version}`;
      case "DOCUMENT_UNREADABLE": return `A file couldn't be read: ${kindLabel(e.data.kind as DocumentKind)}, version ${e.data.version}`;
      case "CUSTOMER_VERIFIED": return `Verified${e.data.with_exceptions ? " with exceptions" : ""}: the number ${e.data.customer_no} was issued`;
      case "CHECKLIST_MARKED": return `${e.data.mark === "asked_for" ? "Asked for" : "Marked as not applicable"}: ${ITEM_LABEL[e.data.item as ChecklistItem]}`;
      case "CHECKLIST_MARK_UNDONE": return `${e.data.mark === "asked_for" ? "No longer asked for" : "No longer marked as not applicable"}: ${ITEM_LABEL[e.data.item as ChecklistItem]}`;
      case "APPROVAL_APPROVED": return "The exception was approved";
      case "APPROVAL_REJECTED": return "The exception was rejected";
      case "APPROVAL_CLOSED": return "The request for an exception was closed";
      // A later feature's event shows readably before this list learns it
      default: { const t = e.type.toLowerCase().replaceAll("_", " "); return t.charAt(0).toUpperCase() + t.slice(1); }
    }
  };
  return (
    <Part title="History" failed="Couldn't load the history." read={events}>
      {events.data?.length === 0 ? <p className="p-4 text-sm text-ink-3">Nothing yet.</p> : (
        <ul className="divide-y divide-line max-h-96 overflow-y-auto">{(events.data ?? []).map((e) => (
          <li key={e.id} className="px-4 py-2.5 text-sm">{text(e)}<span className="text-ink-3"> · {personName(people.data, e.actor)} · {fmtDateTime(e.at)}</span></li>
        ))}</ul>
      )}
      {events.data?.length === HISTORY_LIMIT && <p className="px-4 py-2 text-xs text-ink-3 border-t border-line">Only the latest {HISTORY_LIMIT} are shown.</p>}
    </Part>
  );
}

function EditSheet({ c, onClose }: { c: CustomerRow; onClose: () => void }) {
  const locations = useLocations();
  const [name, setName] = useState(c.name);
  const [locs, setLocs] = useState(c.location_ids);
  const save = useAction(() => rpc("save_customer", { p_customer: c.id, p: { name: name.trim(), location_ids: locs } }), { refresh: CUSTOMER_REFRESH, done: "Customer saved", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title="Change name or locations"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={name.trim().length < 2 || !locs.length} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Customer name" hint="What the team calls them. A company's legal name is changed under Companies."><Input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Locations" hint="At least one."><LocationPicker locations={locations.data ?? []} value={locs} onChange={setLocs} /></Field>
        <ErrorNote error={save.error ?? locations.error} />
      </div>
    </Sheet>
  );
}

function OwnerSheet({ c, onClose }: { c: CustomerRow; onClose: () => void }) {
  const people = usePeople();
  const [owner, setOwner] = useState(c.owner_id);
  const [note, setNote] = useState("");
  const save = useAction(() => rpc("set_customer_owner", { p_customer: c.id, p_owner: owner, p_note: note }), { refresh: CUSTOMER_REFRESH, done: "Owner changed", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title="Change owner"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={owner === c.owner_id} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Owner"><Select value={owner} onChange={(e) => setOwner(e.target.value)}>
          {owners(people.data).map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name || p.email}</option>)}
        </Select></Field>
        <Field label="Note (optional)"><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorNote error={save.error ?? people.error} />
      </div>
    </Sheet>
  );
}
