import { useState } from "react";
import { Button, ErrorNote, Field, Input, Sheet } from "../../shared/ui";
import { rpc } from "../../shared/supabase";
import { useAction } from "../settings/data";
import { CUSTOMER_REFRESH } from "./data";
import type { ReferenceRow, useReferences } from "./onboarding-data";

/** The people who know the client, under their item on the checklist */
export function References({ read, onEdit }: { read: ReturnType<typeof useReferences>; onEdit: (r: ReferenceRow) => void }) {
  if (read.error) return <p className="mt-1 flex flex-wrap items-center gap-x-3"><span>Couldn't load the references.</span><Button variant="quiet" className="h-9" onClick={() => { void read.refetch(); }}>Try again</Button></p>;
  return (
    <div className="mt-1 space-y-1">{(read.data ?? []).map((r) => (
      <p key={r.id} className="flex flex-wrap items-center gap-x-3 break-words">
        <span>{r.name}</span><span className="text-ink-3">{r.relation}</span><a className="text-pulse" href={`tel:${r.mobile.replace(/[^\d+]/g, "")}`}>{r.mobile}</a>
        <Button variant="quiet" className="h-9" aria-label={`Edit reference ${r.name}`} onClick={() => onEdit(r)}>Edit</Button>
      </p>
    ))}</div>
  );
}

export function ReferenceSheet({ customer, reference, onClose }: { customer: string; reference: ReferenceRow | null; onClose: () => void }) {
  const [f, setF] = useState({ name: reference?.name ?? "", relation: reference?.relation ?? "", mobile: reference?.mobile ?? "" });
  const save = useAction(() => rpc("save_customer_reference", { p_id: reference?.id ?? null, p_customer: customer, p: f }), { refresh: CUSTOMER_REFRESH, done: reference ? "Reference saved" : "Reference added", onDone: onClose });
  const text = (k: keyof typeof f, label: string, type?: string) => <Field label={label}><Input type={type} maxLength={200} value={f[k]} onChange={(e) => setF((o) => ({ ...o, [k]: e.target.value }))} /></Field>;
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title={reference ? "Edit the reference" : "Add a local reference"} footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={!f.name.trim() || f.relation.trim().length < 2 || !f.mobile.trim()} onClick={() => save.mutate(undefined)}>{reference ? "Save" : "Add"}</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">Someone in the area who knows the client. Only the Pulsebay team sees this.</p>
        {text("name", "Name")}{text("relation", "How they know the client")}{text("mobile", "Mobile", "tel")}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
