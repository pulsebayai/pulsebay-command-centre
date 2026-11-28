import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { rpc } from "../../shared/supabase";
import { Badge, Button, Card, ErrorNote, Field, Input, Pills, Sheet, Spinner, Textarea, Toggle, cx } from "../../shared/ui";
import { useAction, useAggregators, useRefItems, type Aggregator, type RefItem } from "./data";

const LISTS: { list: RefItem["list"]; title: string; hint: string }[] = [
  { list: "lead_source", title: "Lead sources", hint: "Where a lead came from." },
  { list: "lost_reason", title: "Lost reasons", hint: "Why a lead didn't go ahead. Items that need details ask staff for them." },
];

export function ListsTab({ canEdit }: { canEdit: boolean }) {
  const items = useRefItems();
  const aggs = useAggregators();
  const [editing, setEditing] = useState<{ list: RefItem["list"]; item: RefItem | null } | null>(null);
  const [agg, setAgg] = useState<Aggregator | "new" | null>(null);
  if (items.isLoading || aggs.isLoading) return <Spinner />;
  const err = items.error ?? aggs.error;
  if (err) return <ErrorNote error={err} />;

  return (
    <div className="grid lg:grid-cols-3 gap-4 items-start">
      {LISTS.map((l) => (
        <Card key={l.list}>
          <div className="px-4 pt-3 pb-2 flex items-start gap-2">
            <div className="flex-1"><h2 className="font-semibold">{l.title}</h2><p className="text-xs text-ink-3">{l.hint}</p></div>
            {canEdit && <Button variant="quiet" className="h-8 px-1" onClick={() => setEditing({ list: l.list, item: null })}><Plus className="size-4" /> Add</Button>}
          </div>
          <ul className="divide-y divide-line border-t border-line">
            {items.data!.filter((i) => i.list === l.list).map((i) => (
              <li key={i.code} className={cx("px-4 py-2.5 flex items-center gap-2", !i.active && "opacity-50")}>
                <div className="flex-1 min-w-0">
                  <p className="text-[15px]">{i.label}</p>
                  {i.needs_detail && <p className="text-xs text-ink-3">Asks: {i.detail_hint}</p>}
                </div>
                {!i.active && <Badge>Hidden</Badge>}
                {canEdit && <button className="p-1.5 rounded-lg hover:bg-mist text-ink-2" aria-label={`Edit ${i.label}`} onClick={() => setEditing({ list: l.list, item: i })}><Pencil className="size-4" /></button>}
              </li>
            ))}
          </ul>
        </Card>
      ))}
      <Card>
        <div className="px-4 pt-3 pb-2 flex items-start gap-2">
          <div className="flex-1"><h2 className="font-semibold">Aggregators and consultants</h2><p className="text-xs text-ink-3">Picked on leads from these sources, with their reference ID.</p></div>
          {canEdit && <Button variant="quiet" className="h-8 px-1" onClick={() => setAgg("new")}><Plus className="size-4" /> Add</Button>}
        </div>
        <ul className="divide-y divide-line border-t border-line">
          {aggs.data!.map((a) => (
            <li key={a.id} className={cx("px-4 py-2.5 flex items-center gap-2", !a.active && "opacity-50")}>
              <div className="flex-1 min-w-0">
                <p className="text-[15px]">{a.name}</p>
                <p className="text-xs text-ink-3">{a.kind === "aggregator" ? "Aggregator" : "Property consultant"}{a.contact_name ? ` · ${a.contact_name}` : ""}</p>
              </div>
              {!a.active && <Badge>Hidden</Badge>}
              {canEdit && <button className="p-1.5 rounded-lg hover:bg-mist text-ink-2" aria-label={`Edit ${a.name}`} onClick={() => setAgg(a)}><Pencil className="size-4" /></button>}
            </li>
          ))}
        </ul>
      </Card>
      {editing && <ItemSheet list={editing.list} item={editing.item} onClose={() => setEditing(null)} />}
      {agg && <AggregatorSheet agg={agg === "new" ? null : agg} onClose={() => setAgg(null)} />}
    </div>
  );
}

function ItemSheet({ list, item, onClose }: { list: RefItem["list"]; item: RefItem | null; onClose: () => void }) {
  const [label, setLabel] = useState(item?.label ?? "");
  const [needs, setNeeds] = useState(item?.needs_detail ?? false);
  const [hint, setHint] = useState(item?.detail_hint ?? "");
  const [active, setActive] = useState(item?.active ?? true);
  const save = useAction(() => rpc("save_ref_item", { p_list: list, p_code: item?.code ?? null, p_label: label, p_needs_detail: needs, p_detail_hint: hint, p_active: active }),
    { refresh: ["ref_items"], done: "Saved", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title={item ? item.label : list === "lead_source" ? "Add a lead source" : "Add a lost reason"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={label.trim().length < 2} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Label"><Input value={label} onChange={(e) => setLabel(e.target.value)} autoFocus /></Field>
        <Toggle checked={needs} onChange={setNeeds} label="Ask for details" hint="For example “Other” needs remarks." />
        {needs && <Field label="What to ask"><Input value={hint} onChange={(e) => setHint(e.target.value)} placeholder="e.g. Which space?" /></Field>}
        {item && <Toggle checked={active} onChange={setActive} label="Show in the list" hint="Hiding keeps it on old leads." />}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function AggregatorSheet({ agg, onClose }: { agg: Aggregator | null; onClose: () => void }) {
  const [f, setF] = useState({ name: agg?.name ?? "", kind: agg?.kind ?? ("aggregator" as Aggregator["kind"]), contact_name: agg?.contact_name ?? "",
    phone: agg?.phone ?? "", email: agg?.email ?? "", notes: agg?.notes ?? "", active: agg?.active ?? true });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(() => rpc("save_aggregator", { p_id: agg?.id ?? null, p_name: f.name, p_kind: f.kind, p_contact_name: f.contact_name,
    p_phone: f.phone, p_email: f.email, p_notes: f.notes, p_active: f.active }), { refresh: ["aggregators"], done: "Saved", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title={agg ? agg.name : "Add an aggregator or consultant"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={f.name.trim().length < 2} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><Input value={f.name} onChange={set("name")} autoFocus /></Field>
        <Field label="Kind"><Pills options={[{ value: "aggregator", label: "Aggregator" }, { value: "consultant", label: "Property consultant" }]}
          value={f.kind} onChange={(v) => setF({ ...f, kind: v })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Contact person"><Input value={f.contact_name} onChange={set("contact_name")} /></Field>
          <Field label="Phone"><Input inputMode="tel" value={f.phone} onChange={set("phone")} /></Field>
        </div>
        <Field label="Email"><Input type="email" value={f.email} onChange={set("email")} /></Field>
        <Field label="Notes" hint="For example commission terms; reports on these come in Phase 2."><Textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
        {agg && <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Show in the list" />}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
