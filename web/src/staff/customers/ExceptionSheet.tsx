import { useState } from "react";
import { Button, ErrorNote, Field, Input, Select, Sheet } from "../../shared/ui";
import { addDays, fmtDate, todayIST } from "../../shared/format";
import { rpc } from "../../shared/supabase";
import { SENT_OWN } from "../approvals/data";
import { useMe } from "../auth/AuthContext";
import { owners, usePeople } from "../leads/data";
import { useAction } from "../settings/data";
import { CUSTOMER_REFRESH, entityName, type ContactRow, type CustomerRow, type EntityRow } from "./data";
import { itemName, type ChecklistRow } from "./onboarding-data";

/** The database's own limit (FR-6) */
const MOST_DAYS = 90;
const dayOk = (d: string) => d >= todayIST() && d <= addDays(todayIST(), MOST_DAYS);

/** FR-6: every open item, each with a reason, who gets it and by when. A super admin decides */
export function ExceptionSheet({ c, rows, contacts, entities, onClose }: { c: CustomerRow; rows: ChecklistRow[]; contacts: ContactRow[]; entities: EntityRow[]; onClose: () => void }) {
  const me = useMe();
  const people = usePeople();
  const team = owners(people.data);
  // The list as it was when the sheet opened: if it changes meanwhile, the database says so
  const [items] = useState(rows);
  const [f, setF] = useState(() => items.map(() => ({ reason: "", who: "", day: "" })));
  const set = (n: number, v: Partial<(typeof f)[number]>) => setF((o) => o.map((x, i) => (i === n ? { ...x, ...v } : x)));
  const save = useAction(() => rpc("request_kyc_exceptions", { p_customer: c.id, p_items: items.map((r, n) => ({ entity_id: r.entity_id, contact_id: r.contact_id, item: r.item, reason: f[n].reason.trim(), responsible_id: f[n].who, due_on: f[n].day })) }),
    { refresh: CUSTOMER_REFRESH, done: me.isSuper ? SENT_OWN : "Sent for approval", onDone: onClose });
  const ready = f.every((x) => x.reason.trim().length >= 3 && x.who && dayOk(x.day));
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title="Ask for an exception" footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={!ready} onClick={() => save.mutate(undefined)}>Send for approval</Button>
    </>}>
      <div className="space-y-5">
        <p className="text-sm text-ink-2">If a super admin approves, the customer gets its number now, and each item below must still come by its date.</p>
        {items.map((r, n) => (
          <fieldset key={`${r.entity_id}/${r.item}/${r.contact_id}`} className="space-y-3 rounded-xl border border-line p-3">
            <legend className="px-1 text-sm font-semibold">{itemName(r, contacts)}{entities.length > 1 && `, ${entityName(entities.find((e) => e.id === r.entity_id)!)}`}</legend>
            <Field label="Reason" hint="Why it can't come first. Don't write ID or account numbers here."><Input value={f[n].reason} maxLength={1000} onChange={(e) => set(n, { reason: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Who gets it"><Select value={f[n].who} onChange={(e) => set(n, { who: e.target.value })}>
                <option value="">Pick someone</option>{team.map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name || p.email}</option>)}
              </Select></Field>
              <Field label="By when" error={f[n].day && !dayOk(f[n].day) ? `Pick a date between today and ${fmtDate(addDays(todayIST(), MOST_DAYS))}.` : null}>
                <Input type="date" min={todayIST()} max={addDays(todayIST(), MOST_DAYS)} value={f[n].day} onChange={(e) => set(n, { day: e.target.value })} /></Field>
            </div>
          </fieldset>
        ))}
        <ErrorNote error={save.error ?? people.error} />
      </div>
    </Sheet>
  );
}

/** A super admin gives an exception another date (FR-6) */
export function MoveDateSheet({ r, name, onClose }: { r: ChecklistRow; name: string; onClose: () => void }) {
  const [day, setDay] = useState("");
  const [reason, setReason] = useState("");
  const save = useAction(() => rpc("move_exception_date", { p_exception: r.exception_id, p_due_on: day, p_reason: reason.trim() }), { refresh: CUSTOMER_REFRESH, done: "Date changed", onDone: onClose });
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title={`New date: ${name}`} footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={!dayOk(day) || day === r.exception_due_on || reason.trim().length < 3} onClick={() => save.mutate(undefined)}>Save</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">It is due on {fmtDate(r.exception_due_on)} now.</p>
        <Field label="New date" hint={`At most ${MOST_DAYS} days from today.`}><Input type="date" min={todayIST()} max={addDays(todayIST(), MOST_DAYS)} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label="Reason"><Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
