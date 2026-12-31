import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Badge, Button, ErrorNote, Field, Input, Select, Sheet } from "../../shared/ui";
import { fmtDate, plural, todayIST } from "../../shared/format";
import { rpc } from "../../shared/supabase";
import { useMe } from "../auth/AuthContext";
import { WithdrawSheet } from "../approvals/WithdrawSheet";
import type { ApprovalRow } from "../approvals/data";
import { personName, usePeople } from "../leads/data";
import { useAction, useSettings } from "../settings/data";
import { Part } from "./CustomerPage";
import { AddSheet, inOrder } from "./Documents";
import { ExceptionSheet, MoveDateSheet } from "./ExceptionSheet";
import { References, ReferenceSheet } from "./References";
import { VerifySheet } from "./VerifySheet";
import { CUSTOMER_REFRESH, entityName, type ContactRow, type CustomerRow, type EntityRow } from "./data";
import { filesMode, useDocuments, type DocumentKind, type DocumentRow } from "./documents-data";
import { ITEM_LABEL, type ChecklistItem } from "./items";
import { STATES, itemName, statusOf, useChecklist, useCustomerRequests, useOnboarding, useReferences, type ChecklistRow, type ReferenceRow } from "./onboarding-data";

type Panel = { add: ChecklistRow; replaces: DocumentRow | null } | { na: ChecklistRow } | { ask: string; items: ChecklistItem[] } | { reference: ReferenceRow | null } | { move: ChecklistRow }
  | { withdraw: ApprovalRow } | "desk" | "verify" | "exception" | null;
/** Items that are a paper: the checklist names them as the documents do */
const NOT_PAPERS: ChecklistItem[] = ["company_type", "company_details", "reference"];
const isPaper = (i: ChecklistItem) => !NOT_PAPERS.includes(i);

/** The Onboarding card (17): what each company must send, how far it is, and the way to its customer number */
export function Checklist({ c, entities, contacts, onEntity, onSignatory }: {
  c: CustomerRow; entities: EntityRow[]; contacts: ContactRow[]; onEntity: (e: EntityRow) => void; onSignatory: (entity: EntityRow) => void;
}) {
  const me = useMe();
  const list = useChecklist(c.id), onboarding = useOnboarding(c.id), requests = useCustomerRequests(c.id), references = useReferences(c.id);
  const settings = useSettings(), docs = useDocuments(c.id), people = usePeople();
  const [panel, setPanel] = useState<Panel>(null);
  const close = () => setPanel(null);
  const undo = useAction((mark: string) => rpc("undo_checklist_mark", { p_mark: mark }), { refresh: CUSTOMER_REFRESH, done: "Undone" });
  const verifier = me.isSuper || me.kyc_verifier;
  const files = filesMode(settings.data) !== "off";
  const o = onboarding.data, rows = list.data ?? [];
  const state = STATES.find((s) => s.value === o?.state);
  const open = rows.filter((r) => r.is_open);
  const waiting = requests.data?.find((r) => r.status === "waiting");
  const last = requests.data?.[0];
  const typeMissing = rows.some((r) => r.item === "company_type");
  // An ID row without a person: nobody has been named to sign yet
  const nobody = rows.some((r) => r.item === "signatory_id" && !r.contact_id);
  const read = { isLoading: list.isLoading || onboarding.isLoading || requests.isLoading, error: list.error ?? onboarding.error ?? requests.error,
    refetch: () => Promise.all([list.refetch(), onboarding.refetch(), requests.refetch()]) };

  const add = (r: ChecklistRow) => {
    const of = inOrder((docs.data ?? []).filter((d) => d.kind === r.item && d.entity_id === r.entity_id && (!r.contact_id || d.contact_id === r.contact_id)));
    // A new version of the one there is. Where any signatory's will do, it may be someone else's, so it starts afresh
    setPanel({ add: r, replaces: r.contact_id || !["address_proof", "proprietor_pan"].includes(r.item) ? of[0] ?? null : null });
  };
  const item = (r: ChecklistRow) => {
    const name = itemName(r, contacts), entity = entities.find((e) => e.id === r.entity_id), status = statusOf(r);
    const late = !!r.exception_due_on && r.exception_due_on < todayIST();
    const missing = r.item === "signatory_id" && !r.contact_id;
    const wanted = ["pending", "rejected", "expired"].includes(r.status);
    return (
      <li key={`${r.item}/${r.contact_id}`} className="px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{ITEM_LABEL[r.item]}</span>
          {r.contact_id && <span className="text-ink-2">{contacts.find((p) => p.id === r.contact_id)?.name}</span>}
          <Badge tone={status.tone}>{status.label}</Badge>
          {r.need === "optional" && status.label !== "Optional" && <Badge>Optional</Badge>}
          {r.numbered && r.is_open && !r.exception_id && <Badge tone="amber">Still needed</Badge>}
          {late && <Badge tone="red"><AlertTriangle className="size-3 mr-1" aria-hidden="true" />Overdue</Badge>}
        </div>
        {r.reason && <p className="text-ink-2 mt-1 break-words">{r.reason}</p>}
        {r.asked_id && <p className="text-ink-3 mt-1 break-words">Asked for: {r.asked_reason}</p>}
        {missing && <p className="text-ink-3 mt-1">Nobody named yet</p>}
        {r.expires_on && <p className="text-ink-3 mt-1">{r.status === "expired" ? "Expired on" : "Valid until"} {fmtDate(r.expires_on)}</p>}
        {r.exception_id && <p className="text-ink-2 mt-1 break-words">Exception until {fmtDate(r.exception_due_on)}, {personName(people.data, r.responsible_id)}: {r.exception_reason}</p>}
        {r.item === "reference" && <References read={references} onEdit={(reference) => setPanel({ reference })} />}
        <p className="flex flex-wrap -ml-4">
          {(r.item === "company_type" || r.item === "company_details") && r.is_open && entity && <Button variant="quiet" className="h-9" aria-label={`Fill in ${name}`} onClick={() => onEntity(entity)}>Fill in</Button>}
          {missing && entity && <Button variant="quiet" className="h-9" onClick={() => onSignatory(entity)}>Add a signatory</Button>}
          {isPaper(r.item) && !missing && files && wanted && <Button variant="quiet" className="h-9" aria-label={`Add ${name}`} disabled={docs.isPending} onClick={() => add(r)}>Add</Button>}
          {r.item === "reference" && r.is_open && <Button variant="quiet" className="h-9" aria-label={`Add ${name}`} onClick={() => setPanel({ reference: null })}>Add</Button>}
          {verifier && r.is_open && !missing && r.item !== "company_type" && r.item !== "company_details" && <Button variant="quiet" className="h-9" aria-label={`Mark ${name} as not applicable`} onClick={() => setPanel({ na: r })}>Not applicable</Button>}
          {verifier && r.na_id && r.status === "not_applicable" && !r.numbered && <Button variant="quiet" className="h-9" busy={undo.isPending} aria-label={`Undo not applicable: ${name}`} onClick={() => undo.mutate(r.na_id!)}>Undo</Button>}
          {r.asked_id && !r.numbered && <Button variant="quiet" className="h-9" busy={undo.isPending} aria-label={`Stop asking for ${name}`} onClick={() => undo.mutate(r.asked_id!)}>Stop asking</Button>}
          {me.isSuper && r.exception_id && <Button variant="quiet" className="h-9" aria-label={`Give ${name} a new date`} onClick={() => setPanel({ move: r })}>New date</Button>}
        </p>
      </li>
    );
  };
  const lists = entities.map((e) => {
    const own = rows.filter((r) => r.entity_id === e.id);
    const more = (["address_proof", "reference"] as const).filter((i) => !own.some((r) => r.item === i));
    return own.length > 0 && (
      <div key={e.id} className="border-t border-line first:border-t-0">
        {entities.length > 1 && <h3 className="px-4 pt-4 text-sm font-semibold break-words">{entityName(e)}</h3>}
        <ul className="divide-y divide-line">{own.map(item)}</ul>
        {e.company_type && more.length > 0 && <div className="px-4 pb-2"><Button variant="quiet" className="h-9 -ml-4" aria-label={entities.length > 1 ? `Ask for one more item from ${entityName(e)}` : undefined} onClick={() => setPanel({ ask: e.id, items: more })}>Ask for one more item</Button></div>}
      </div>
    );
  });

  return (
    <Part title="Onboarding" failed="Couldn't load the checklist." read={read}
      action={<span className="flex flex-wrap justify-end gap-1.5">{o?.registration_pending && <Badge tone="blue">Registration pending</Badge>}{state && <Badge tone={state.tone}>{state.label}</Badge>}</span>}>
      <div className="p-4 space-y-3 text-sm border-b border-line">
        {o?.verified_at && <p>Verified by {o.verified_by_name} on {fmtDate(o.verified_at)}.</p>}
        {!o?.verified_at && open.length > 0 && <p className="text-ink-2">{plural(open.length, "item is", "items are")} still open. The customer number is issued when all of them are done.</p>}
        {typeMissing && <p className="font-medium">Set the company type first.</p>}
        {o && <p className="flex flex-wrap items-center gap-x-3"><span className="text-ink-2">{o.registration_desk ? "Taking a registration desk." : "Not taking a registration desk."}</span>
          <Button variant="quiet" className="h-9" aria-label="Change registration desk" onClick={() => setPanel("desk")}>Change</Button></p>}
        {waiting && <div>
          <p className="text-ink-2">{waiting.requester_name} asked for an exception on {fmtDate(waiting.requested_at)}. It waits for a super admin.</p>
          <Button variant="quiet" className="h-9 -ml-4" onClick={() => setPanel({ withdraw: waiting })}>Withdraw the request</Button>
        </div>}
        {!waiting && !o?.verified_at && last?.status === "rejected" && <p className="text-ink-2 break-words">{last.decider_name} rejected an exception on {fmtDate(last.decided_at)}: {last.decision_reason}</p>}
        {o?.state === "ready" && !verifier && <p className="text-ink-2">Waiting for a KYC verifier or a super admin to verify this customer.</p>}
        <ErrorNote error={undo.error} />
        {!o?.verified_at && <p className="flex flex-wrap gap-2 empty:hidden">
          {o?.state === "ready" && verifier && <Button variant="go" onClick={() => setPanel("verify")}>Verify and issue the number</Button>}
          {open.length > 0 && !waiting && !typeMissing && !nobody && <Button variant="outline" onClick={() => setPanel("exception")}>Ask for an exception</Button>}
        </p>}
      </div>
      {o?.verified_at && open.length === 0
        ? <details><summary className="cursor-pointer px-4 min-h-11 flex items-center text-sm text-pulse">Show the checklist</summary>{lists}</details>
        : lists}
      {panel === "desk" && o && <DeskSheet c={c} desk={o.registration_desk} onClose={close} />}
      {panel === "verify" && <VerifySheet c={c} rows={rows} onClose={close} />}
      {panel === "exception" && <ExceptionSheet c={c} rows={open} contacts={contacts} entities={entities} onClose={close} />}
      {panel && typeof panel === "object" && <>
        {"add" in panel && <AddSheet c={c} entities={entities} contacts={contacts} replaces={panel.replaces} wanted={{ kind: panel.add.item as DocumentKind, entity: panel.add.entity_id, contact: panel.add.contact_id }} onClose={close} />}
        {"na" in panel && <NotApplicableSheet r={panel.na} name={itemName(panel.na, contacts)} onClose={close} />}
        {"ask" in panel && <AskSheet entity={panel.ask} items={panel.items} onClose={close} />}
        {"reference" in panel && <ReferenceSheet customer={c.id} reference={panel.reference} onClose={close} />}
        {"move" in panel && <MoveDateSheet r={panel.move} name={itemName(panel.move, contacts)} onClose={close} />}
        {"withdraw" in panel && <WithdrawSheet request={panel.withdraw} onClose={close} />}
      </>}
    </Part>
  );
}

function NotApplicableSheet({ r, name, onClose }: { r: ChecklistRow; name: string; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const save = useAction(() => rpc("mark_checklist_item", { p_entity: r.entity_id, p_contact: r.contact_id, p_item: r.item, p_mark: "not_applicable", p_reason: reason.trim() }),
    { fresh: true, refresh: CUSTOMER_REFRESH, done: "Marked as not applicable", onDone: onClose });
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title={`Not applicable: ${name}`} footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate(undefined)}>Mark as not applicable</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">This counts as done, so the customer can get a number without it. It can be undone until then.</p>
        <Field label="Reason" hint="Kept with the checklist. Don't write ID or account numbers here."><Input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function AskSheet({ entity, items, onClose }: { entity: string; items: ChecklistItem[]; onClose: () => void }) {
  const [item, setItem] = useState(items[0]);
  const [reason, setReason] = useState("");
  const save = useAction(() => rpc("mark_checklist_item", { p_entity: entity, p_contact: null, p_item: item, p_mark: "asked_for", p_reason: reason.trim() }), { refresh: CUSTOMER_REFRESH, done: "Added to the checklist", onDone: onClose });
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title="Ask for one more item" footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate(undefined)}>Ask for it</Button>
    </>}>
      <div className="space-y-4">
        <Field label="What do you need?"><Select value={item} onChange={(e) => setItem(e.target.value as ChecklistItem)}>{items.map((i) => <option key={i} value={i}>{ITEM_LABEL[i]}</option>)}</Select></Field>
        <Field label="Reason"><Input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function DeskSheet({ c, desk, onClose }: { c: CustomerRow; desk: boolean; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const save = useAction(() => rpc("set_registration_desk", { p_customer: c.id, p_desk: !desk, p_reason: reason.trim() }), { refresh: CUSTOMER_REFRESH, done: "Saved", onDone: onClose });
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title="Registration desk" footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate(undefined)}>{desk ? "They aren't taking one" : "They are taking one"}</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">{desk ? "This customer is taking a registration desk." : "This customer isn't taking a registration desk."} It comes from the accepted proposal unless someone changes it here. It decides whether an extra address proof and a local reference are asked for.</p>
        <Field label="Reason"><Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
