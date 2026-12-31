import { useState } from "react";
import { Button, ErrorNote, Field, Input, Select, Sheet } from "../../shared/ui";
import { todayIST } from "../../shared/format";
import { rpc } from "../../shared/supabase";
import { useAction } from "../settings/data";
import { CUSTOMER_REFRESH, ROLES, entityName, type ContactRow, type EntityRow, type Role } from "./data";

/** Add or change a contact (14 FR-8). One person can hold several roles, so nobody is typed twice */
/** `signsFor`: a new contact who signs for this company */
export function ContactSheet({ customerId, contact, contacts, entities, signsFor, onClose }: { signsFor?: EntityRow | null; customerId: string; contact: ContactRow | null; contacts: ContactRow[]; entities: EntityRow[]; onClose: () => void }) {
  const [f, setF] = useState({ name: contact?.name ?? "", designation: contact?.designation ?? "", mobile: contact?.mobile ?? "", whatsapp: contact?.whatsapp ?? "", email: contact?.email ?? "" });
  const [roles, setRoles] = useState<Role[]>(contact?.roles ?? (signsFor ? [signsFor.company_type === "to_be_registered" ? "promoter" : "signatory"] : []));
  const [entity, setEntity] = useState(contact?.entity_id ?? signsFor?.id ?? (entities.length === 1 ? entities[0].id : ""));
  const text = (k: keyof typeof f, label: string, type?: string) => (
    <Field label={label}><Input type={type} maxLength={200} value={f[k]} onChange={(e) => setF((o) => ({ ...o, [k]: e.target.value }))} /></Field>
  );
  const main = contacts.find((c) => !c.left_on && c.roles.includes("spoc"));
  const isMain = !!contact && main?.id === contact.id;
  const promotes = roles.includes("promoter"), signs = promotes || roles.includes("signatory");
  const future = entities.filter((e) => e.company_type === "to_be_registered");
  // Only a company that is still to be registered has promoters
  const picked = promotes && !future.some((e) => e.id === entity) ? (future.length === 1 ? future[0].id : "") : entity;
  const offered = ROLES.filter((r) => r.value !== "promoter" || future.length > 0 || roles.includes("promoter"));
  const toggle = (r: Role) => setRoles((cur) => ROLES.map((x) => x.value).filter((x) => (x === r ? !cur.includes(x) : cur.includes(x))));
  const save = useAction(() => rpc("save_customer_contact", { p_id: contact?.id ?? null, p_customer: customerId, p: { ...f, roles, entity_id: signs ? picked : null } }),
    { refresh: CUSTOMER_REFRESH, done: contact ? "Contact saved" : "Contact added", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title={contact ? "Edit contact" : "Add a contact"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button busy={save.isPending} disabled={!f.name.trim() || !roles.length || (signs && !picked)} onClick={() => save.mutate(undefined)}>{contact ? "Save" : "Add"}</Button></>}>
      <div className="space-y-4">
        {text("name", "Name")}
        {text("designation", "Designation")}
        {text("mobile", "Mobile", "tel")}
        {text("whatsapp", "WhatsApp (if different)", "tel")}
        {text("email", "Email", "email")}
        <Field label="Roles" hint="Pick at least one.">
          <div className="space-y-2">
            {offered.map((r) => (
              <label key={r.value} className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" checked={roles.includes(r.value)} disabled={r.value === "spoc" && isMain} onChange={() => toggle(r.value)} /> {r.label}
              </label>
            ))}
          </div>
        </Field>
        {isMain && <p className="text-sm text-ink-3">To change the main contact, give that role to someone else.</p>}
        {!isMain && main && roles.includes("spoc") && <p className="text-sm text-ink-2">This moves the role from {main.name}.</p>}
        {signs && <Field label="Signs for"><Select value={picked} onChange={(e) => setEntity(e.target.value)}>
          <option value="">Pick a company</option>
          {(promotes ? future : entities).map((e) => <option key={e.id} value={e.id}>{entityName(e)}</option>)}
        </Select></Field>}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

export function LeftSheet({ contact, contacts, onClose }: { contact: ContactRow; contacts: ContactRow[]; onClose: () => void }) {
  const [day, setDay] = useState(todayIST());
  const [note, setNote] = useState("");
  const [next, setNext] = useState("");
  const isMain = contact.roles.includes("spoc");
  const others = contacts.filter((c) => !c.left_on && c.id !== contact.id);
  const save = useAction(() => rpc("contact_left", { p_contact: contact.id, p_left_on: day, p_note: note, p_new_main: isMain ? next : null }), { refresh: CUSTOMER_REFRESH, done: "Contact marked as left", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title={`${contact.name} left the company`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={!day || day > todayIST() || (isMain && !next)} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="When did they leave?"><Input type="date" max={todayIST()} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        {isMain && (others.length === 0
          ? <p className="text-sm text-ink-2">{contact.name} is the only contact. Add another contact first, so that someone can take over.</p>
          : <Field label="New main contact"><Select value={next} onChange={(e) => setNext(e.target.value)}>
            <option value="">Pick someone</option>
            {others.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select></Field>)}
        <Field label="Note (optional)"><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
