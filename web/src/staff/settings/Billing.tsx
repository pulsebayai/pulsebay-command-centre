import { useState } from "react";
import { BadgeCheck, Building2, Pencil, Plus } from "lucide-react";
import { rpc } from "../../shared/supabase";
import { Badge, Button, Card, ErrorNote, Field, Input, Pills, Select, Sheet, Spinner, Textarea } from "../../shared/ui";
import { addDays, fmtDate, todayIST } from "../../shared/format";
import {
  KIND_LABEL, MODEL_LABEL, inForce, useAction, useBilling, useEntities, useLocations,
  type BillingModel, type Entity, type EntityKind, type Location,
} from "./data";

const last4 = (s?: string | null) => (s ? `•••• ${s.slice(-4)}` : "");

export function BillingTab({ canEdit }: { canEdit: boolean }) {
  const entities = useEntities();
  const billing = useBilling();
  const locations = useLocations();
  const [editing, setEditing] = useState<Entity | "new" | null>(null);
  const [changing, setChanging] = useState<Location | null>(null);
  const [cancelling, setCancelling] = useState<BillingModel | null>(null);
  const [confirming, setConfirming] = useState<Entity | null>(null);
  const today = todayIST();

  if (entities.isLoading || billing.isLoading || locations.isLoading) return <Spinner />;
  const err = entities.error ?? billing.error ?? locations.error;
  if (err) return <ErrorNote error={err} />;
  const ents = entities.data!;
  const entName = (id: string) => ents.find((e) => e.id === id)?.legal_name ?? "?";

  return (
    <div className="space-y-6">
      <section>
        <div className="flex items-end justify-between gap-3 mb-2">
          <div>
            <h2 className="font-semibold">Operating entities</h2>
            <p className="text-xs text-ink-3">Who signs agreements and raises invoices. Legal and bank details must be confirmed before a location can be switched to an entity.</p>
          </div>
          {canEdit && <Button variant="outline" onClick={() => setEditing("new")}><Plus className="size-4" /> Add entity</Button>}
        </div>
        <div className="grid md:grid-cols-3 gap-3">
          {ents.map((e) => (
            <Card key={e.id} className="p-4">
              <div className="flex items-start gap-2">
                <Building2 className="size-5 text-pulse mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold leading-snug">{e.legal_name}</p>
                  <p className="text-xs text-ink-3">{KIND_LABEL[e.kind]} · {e.code}</p>
                </div>
                {canEdit && <button className="p-1.5 rounded-lg hover:bg-mist text-ink-2" aria-label={`Edit ${e.legal_name}`} onClick={() => setEditing(e)}><Pencil className="size-4" /></button>}
              </div>
              <dl className="mt-3 text-sm grid grid-cols-[4.5rem_1fr] gap-y-1">
                <dt className="text-ink-3">GSTIN</dt><dd>{e.gstin ?? <span className="text-amber">Missing</span>}</dd>
                <dt className="text-ink-3">PAN</dt><dd>{e.pan ?? <span className="text-amber">Missing</span>}</dd>
                <dt className="text-ink-3">Bank</dt><dd>{e.bank_name ? `${e.bank_name} ${last4(e.bank_account_no)}` : <span className="text-amber">Missing</span>}</dd>
              </dl>
              <div className="mt-3 flex items-center gap-2">
                {e.details_confirmed_at
                  ? <Badge tone="green">Confirmed {fmtDate(e.details_confirmed_at)}</Badge>
                  : <Badge tone="amber">Not confirmed</Badge>}
                {canEdit && !e.details_confirmed_at && <Button variant="quiet" className="h-7 px-1 text-sm" onClick={() => setConfirming(e)}><BadgeCheck className="size-4" /> Confirm</Button>}
              </div>
            </Card>
          ))}
        </div>
      </section>

      <section>
        <h2 className="font-semibold">Billing by location</h2>
        <p className="text-xs text-ink-3 mb-2">Each subscription keeps the entity and model it was signed under. A change applies to new subscriptions from the date you pick.</p>
        <Card>
          <ul className="divide-y divide-line">
            {locations.data!.filter((l) => l.active).map((l) => {
              const rows = billing.data!.filter((b) => b.location_id === l.id);
              const now = rows.find((b) => inForce(b, today));
              const next = rows.filter((b) => b.effective_from > today).sort((a, b) => a.effective_from.localeCompare(b.effective_from));
              return (
                <li key={l.id} className="px-4 py-3 flex flex-wrap items-center gap-3">
                  <div className="w-44 font-medium">{l.name}</div>
                  <div className="flex-1 min-w-56 text-sm">
                    {now ? <>
                      <span className="font-medium">{entName(now.operating_entity_id)}</span>
                      <span className="text-ink-3"> · {MODEL_LABEL[now.model]} since {fmtDate(now.effective_from)}{now.zoho_org_id ? ` · Zoho ${now.zoho_org_id}` : ""}</span>
                    </> : <span className="text-amber">Not set</span>}
                    {next.map((b) => (
                      <div key={b.id} className="mt-1 flex items-center gap-2">
                        <Badge tone="amber">From {fmtDate(b.effective_from)}: {entName(b.operating_entity_id)}, {MODEL_LABEL[b.model].toLowerCase()}</Badge>
                        {canEdit && <Button variant="quiet" className="h-6 px-0 text-xs" onClick={() => setCancelling(b)}>Cancel</Button>}
                      </div>
                    ))}
                  </div>
                  {canEdit && <Button variant="outline" className="h-9" onClick={() => setChanging(l)}>Change</Button>}
                </li>
              );
            })}
          </ul>
        </Card>
      </section>

      {editing && <EntitySheet entity={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {confirming && <ConfirmEntitySheet entity={confirming} onClose={() => setConfirming(null)} />}
      {changing && <BillingSheet location={changing} entities={ents} current={billing.data!.find((b) => b.location_id === changing.id && inForce(b, today))} onClose={() => setChanging(null)} />}
      {cancelling && <CancelBillingSheet model={cancelling} label={`${entName(cancelling.operating_entity_id)} from ${fmtDate(cancelling.effective_from)}`} onClose={() => setCancelling(null)} />}
    </div>
  );
}

function EntitySheet({ entity, onClose }: { entity: Entity | null; onClose: () => void }) {
  const [f, setF] = useState({
    code: "", legal_name: entity?.legal_name ?? "", kind: entity?.kind ?? ("private_limited" as EntityKind),
    gstin: entity?.gstin ?? "", pan: entity?.pan ?? "", cin: entity?.cin ?? "", address: entity?.address ?? "",
    bank_account_name: entity?.bank_account_name ?? "", bank_name: entity?.bank_name ?? "",
    bank_account_no: entity?.bank_account_no ?? "", bank_ifsc: entity?.bank_ifsc ?? "", notes: entity?.notes ?? "",
  });
  const [reason, setReason] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(() => rpc("save_operating_entity", {
    p_id: entity?.id ?? null, p_code: f.code, p_legal_name: f.legal_name, p_kind: f.kind, p_gstin: f.gstin, p_pan: f.pan,
    p_cin: f.cin, p_address: f.address, p_bank_account_name: f.bank_account_name, p_bank_name: f.bank_name,
    p_bank_account_no: f.bank_account_no, p_bank_ifsc: f.bank_ifsc, p_notes: f.notes, p_reason: reason,
  }), { fresh: true, refresh: ["entities"], done: "Entity saved", onDone: onClose });

  return (
    <Sheet open onClose={onClose} title={entity ? entity.legal_name : "Add an operating entity"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button busy={save.isPending} disabled={f.legal_name.trim().length < 2 || reason.trim().length < 3 || (!entity && f.code.length < 2)} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        {!entity && <Field label="Short code" hint="2–8 capital letters or digits, like PBPL.">
          <Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) })} />
        </Field>}
        <Field label="Legal name"><Input value={f.legal_name} onChange={set("legal_name")} /></Field>
        <Field label="Type"><Select value={f.kind} onChange={set("kind")}>
          {(Object.keys(KIND_LABEL) as EntityKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </Select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="GSTIN"><Input value={f.gstin} onChange={set("gstin")} placeholder="34AAACP1234A1Z5" /></Field>
          <Field label="PAN"><Input value={f.pan} onChange={set("pan")} placeholder="AAACP1234A" /></Field>
        </div>
        <Field label="CIN or LLPIN" hint="Leave blank for a partnership firm or proprietorship."><Input value={f.cin} onChange={set("cin")} /></Field>
        <Field label="Registered address"><Textarea rows={2} value={f.address} onChange={set("address")} /></Field>
        <p className="text-sm font-medium text-ink-2 pt-1">Bank account for client payments</p>
        <Field label="Account name"><Input value={f.bank_account_name} onChange={set("bank_account_name")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Bank"><Input value={f.bank_name} onChange={set("bank_name")} /></Field>
          <Field label="IFSC"><Input value={f.bank_ifsc} onChange={set("bank_ifsc")} placeholder="HDFC0001234" /></Field>
        </div>
        <Field label="Account number"><Input inputMode="numeric" value={f.bank_account_no} onChange={set("bank_account_no")} /></Field>
        <Field label="Notes"><Input value={f.notes} onChange={set("notes")} /></Field>
        <Field label="Reason" hint="Changing legal or bank details means they must be confirmed again."><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Details from the CA" /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function ConfirmEntitySheet({ entity, onClose }: { entity: Entity; onClose: () => void }) {
  const [note, setNote] = useState("");
  const confirm = useAction(() => rpc("confirm_operating_entity", { p_id: entity.id, p_note: note }),
    { fresh: true, refresh: ["entities"], done: "Entity confirmed", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title={`Confirm ${entity.legal_name}`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="go" busy={confirm.isPending} onClick={() => confirm.mutate(undefined)}>Confirm details</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">Confirm only after legal and finance have checked the name, GSTIN, PAN, address and bank account below. They will print on agreements and invoices.</p>
        <dl className="text-sm grid grid-cols-[7rem_1fr] gap-y-1 bg-mist rounded-xl p-3">
          <dt className="text-ink-3">Legal name</dt><dd>{entity.legal_name}</dd>
          <dt className="text-ink-3">GSTIN</dt><dd>{entity.gstin}</dd>
          <dt className="text-ink-3">PAN</dt><dd>{entity.pan}</dd>
          <dt className="text-ink-3">Address</dt><dd>{entity.address}</dd>
          <dt className="text-ink-3">Bank</dt><dd>{entity.bank_name} · {entity.bank_account_no} · {entity.bank_ifsc}</dd>
        </dl>
        <Field label="Who checked it"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Checked with CA on 28 Nov" /></Field>
        <ErrorNote error={confirm.error} />
      </div>
    </Sheet>
  );
}

function BillingSheet({ location, entities, current, onClose }: { location: Location; entities: Entity[]; current?: BillingModel; onClose: () => void }) {
  const [entity, setEntity] = useState(current?.operating_entity_id ?? "");
  const [model, setModel] = useState<BillingModel["model"]>(current?.model ?? "pulsebay_billed");
  const [from, setFrom] = useState(addDays(todayIST(), 1));
  const [zoho, setZoho] = useState(current?.zoho_org_id ?? "");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const picked = entities.find((e) => e.id === entity);
  const save = useAction(() => rpc("set_billing_model", {
    p_location: location.id, p_entity: entity, p_model: model, p_from: from, p_zoho_org_id: zoho, p_note: note, p_reason: reason,
  }), { fresh: true, refresh: ["billing"], done: "Billing change saved", onDone: onClose });

  return (
    <Sheet open onClose={onClose} title={`Billing for ${location.name}`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button busy={save.isPending} disabled={!picked?.details_confirmed_at || reason.trim().length < 3 || !from} onClick={() => save.mutate(undefined)}>Save change</Button></>}>
      <div className="space-y-4">
        <Field label="Billing entity">
          <Select value={entity} onChange={(e) => setEntity(e.target.value)}>
            <option value="" disabled>Pick an entity</option>
            {entities.filter((e) => e.active).map((e) => <option key={e.id} value={e.id} disabled={!e.details_confirmed_at}>
              {e.legal_name}{e.details_confirmed_at ? "" : " (details not confirmed)"}</option>)}
          </Select>
        </Field>
        <Field label="Model" hint={model === "partner_billed" ? "The partner signs and invoices the customer, then pays Pulsebay its commission." : "Pulsebay signs and invoices the customer, then pays the partner its share."}>
          <Pills options={[{ value: "pulsebay_billed", label: "Pulsebay-billed" }, { value: "partner_billed", label: "Partner-billed" }]} value={model} onChange={setModel} />
        </Field>
        <Field label="Starts on" hint="Existing subscriptions keep their current entity and model."><Input type="date" min={todayIST()} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Zoho Books organisation ID" hint="Optional for now; Zoho sync comes later."><Input value={zoho} onChange={(e) => setZoho(e.target.value)} /></Field>
        <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Legal and finance signed off" /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function CancelBillingSheet({ model, label, onClose }: { model: BillingModel; label: string; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const cancel = useAction(() => rpc("cancel_scheduled_billing_model", { p_id: model.id, p_reason: reason }),
    { fresh: true, refresh: ["billing"], done: "Scheduled change cancelled", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title="Cancel the scheduled change"
      footer={<><Button variant="outline" onClick={onClose}>Keep it</Button>
        <Button variant="danger" busy={cancel.isPending} disabled={reason.trim().length < 3} onClick={() => cancel.mutate(undefined)}>Cancel change</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">{label}. The current set-up carries on with no end date.</p>
        <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorNote error={cancel.error} />
      </div>
    </Sheet>
  );
}
